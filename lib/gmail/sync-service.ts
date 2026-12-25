import { google } from "googleapis";
import { createAdminClient } from "@/lib/supabase/admin";
import { decryptToken } from "@/lib/gmail/crypto";
import { createOAuth2Client, refreshAccessToken } from "@/lib/gmail/oauth";
import { runGmailSyncEngine, type GmailClientAdapter, type RawGmailMessage } from "@/lib/gmail/sync";
import { sendEmail, buildRevokedEmail } from "@/lib/email/resend";
import { logger } from "@/lib/logger";

export interface SyncServiceResult {
  status: "completed" | "revoked" | "quota_exceeded" | "error" | "not_connected";
  processedNewCount: number;
  skippedDuplicateCount: number;
  suggestionsCreated: number;
  riskEventsDetected: number;
  errorCode: string | null;
}

export async function syncUserGmail(userId: string): Promise<SyncServiceResult> {
  const admin = createAdminClient();

  const { data: integration, error: intError } = await admin
    .from("gmail_integrations")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();

  if (intError || !integration) {
    return {
      status: "not_connected",
      processedNewCount: 0,
      skippedDuplicateCount: 0,
      suggestionsCreated: 0,
      riskEventsDetected: 0,
      errorCode: "NOT_CONNECTED",
    };
  }

  if (integration.status === "revoked") {
    return {
      status: "revoked",
      processedNewCount: 0,
      skippedDuplicateCount: 0,
      suggestionsCreated: 0,
      riskEventsDetected: 0,
      errorCode: "TOKEN_REVOKED",
    };
  }

  const now = new Date();
  let dailyCount = integration.daily_sync_count ?? 0;
  const resetAt = integration.daily_sync_reset_at ? new Date(integration.daily_sync_reset_at) : now;
  if (now.getTime() - resetAt.getTime() > 24 * 60 * 60 * 1000) {
    dailyCount = 0;
    await admin
      .from("gmail_integrations")
      .update({ daily_sync_count: 0, daily_sync_reset_at: now.toISOString() })
      .eq("id", integration.id);
  }

  const { data: profile } = await admin
    .from("profiles")
    .select("content_analysis_enabled")
    .eq("id", userId)
    .maybeSingle();
  const contentAnalysisEnabled = profile?.content_analysis_enabled ?? true;

  const { data: clients } = await admin
    .from("clients")
    .select("id, primary_domain")
    .eq("user_id", userId)
    .eq("status", "active");
  const domainToClientId = new Map<string, string>();
  for (const c of clients ?? []) {
    domainToClientId.set(String(c.primary_domain).toLowerCase(), String(c.id));
  }

  const { data: existingMsgs } = await admin
    .from("processed_messages")
    .select("gmail_message_id")
    .eq("user_id", userId);
  const existingMessageIds = new Set<string>(
    (existingMsgs ?? []).map((m) => String(m.gmail_message_id))
  );

  // Build real Google OAuth client with silent refresh
  const oauth2Client = createOAuth2Client();
  const refreshPlain = decryptToken(String(integration.refresh_token));
  let accessPlain: string | undefined;
  if (integration.access_token) {
    try {
      accessPlain = decryptToken(String(integration.access_token));
    } catch {
      accessPlain = undefined;
    }
  }
  oauth2Client.setCredentials({
    refresh_token: refreshPlain,
    access_token: accessPlain,
  });
  const gmail = google.gmail({ version: "v1", auth: oauth2Client });

  const adapter: GmailClientAdapter = {
    async listMessageIds({ query, pageToken }) {
      const res = await gmail.users.messages.list({
        userId: "me",
        q: query,
        pageToken,
        maxResults: 100,
      });
      const ids = (res.data.messages ?? [])
        .map((m) => m.id)
        .filter((id): id is string => Boolean(id));
      const profileRes = !pageToken ? await gmail.users.getProfile({ userId: "me" }) : null;
      return {
        ids,
        nextPageToken: res.data.nextPageToken ?? undefined,
        historyId: profileRes?.data.historyId ?? undefined,
      };
    },
    async getMessageMetadata(id, includeTransientSnippet): Promise<RawGmailMessage> {
      const res = await gmail.users.messages.get({
        userId: "me",
        id,
        format: "metadata",
        metadataHeaders: ["From", "To", "Cc", "Auto-Submitted", "List-Unsubscribe", ...(includeTransientSnippet ? ["Subject"] : [])],
      });
      const headers = res.data.payload?.headers ?? [];
      const subjectHeader = includeTransientSnippet
        ? headers.find((h) => h.name?.toLowerCase() === "subject")?.value ?? undefined
        : undefined;
      return {
        id: res.data.id ?? id,
        threadId: res.data.threadId ?? id,
        internalDate: res.data.internalDate ?? String(Date.now()),
        headers: headers.filter((h) => h.name?.toLowerCase() !== "subject"),
        transientSubject: subjectHeader,
        transientSnippet: includeTransientSnippet ? res.data.snippet ?? undefined : undefined,
      };
    },
    async refreshAuth() {
      const refreshed = await refreshAccessToken(String(integration.refresh_token));
      oauth2Client.setCredentials({
        refresh_token: refreshPlain,
        access_token: refreshed.accessToken,
      });
      await admin
        .from("gmail_integrations")
        .update({
          access_token: refreshed.encryptedAccessToken,
          token_expires_at: refreshed.expiresAtIso,
        })
        .eq("id", integration.id);
    },
  };

  const outcome = await runGmailSyncEngine({
    adapter,
    userEmail: String(integration.gmail_address),
    existingMessageIds,
    existingClientDomains: new Set(domainToClientId.keys()),
    contentAnalysisEnabled,
    previousCursor: integration.sync_cursor ? String(integration.sync_cursor) : null,
    dailySyncCount: dailyCount,
    now,
  });

  if (outcome.status === "revoked") {
    await admin
      .from("gmail_integrations")
      .update({ status: "revoked", last_error_code: "TOKEN_REVOKED" })
      .eq("id", integration.id);
    await admin.from("audit_log").insert({
      user_id: userId,
      action: "gmail_sync_revoked",
      metadata: { errorCode: "TOKEN_REVOKED" },
    });
    const emailContent = buildRevokedEmail(String(integration.gmail_address));
    await sendEmail({
      to: String(integration.gmail_address),
      subject: emailContent.subject,
      html: emailContent.html,
    });
    return {
      status: "revoked",
      processedNewCount: 0,
      skippedDuplicateCount: outcome.skippedDuplicateCount,
      suggestionsCreated: 0,
      riskEventsDetected: 0,
      errorCode: "TOKEN_REVOKED",
    };
  }

  // Persist idempotent metadata rows (zero bodies, zero subjects)
  for (const row of outcome.metadataRows) {
    const recipientDomain = row.to[0]?.domain ?? row.from.domain;
    const matchedClientId =
      row.direction === "inbound"
        ? domainToClientId.get(row.from.domain) ?? null
        : domainToClientId.get(recipientDomain) ?? null;

    await admin.from("processed_messages").upsert(
      {
        user_id: userId,
        client_id: matchedClientId,
        gmail_message_id: row.gmailMessageId,
        thread_id: row.threadId,
        direction: row.direction,
        sender_email: row.from.email,
        sender_domain: row.from.domain,
        internal_date: row.internalDateIso,
        reply_gap_hours: outcome.replyGapsByMessageId[row.gmailMessageId] ?? null,
        is_cc_only: row.isCcOnly,
      },
      { onConflict: "user_id,gmail_message_id", ignoreDuplicates: true }
    );

    if (matchedClientId && row.direction === "inbound") {
      const msgTime = new Date(row.internalDateIso).getTime();
      const ageDays = (now.getTime() - msgTime) / (1000 * 60 * 60 * 24);
      const { data: existingContact } = await admin
        .from("contacts")
        .select("id, inbound_count_90d, inbound_count_30d, inbound_count_prev_30d, last_inbound_at")
        .eq("client_id", matchedClientId)
        .eq("email", row.from.email)
        .maybeSingle();

      if (existingContact) {
        const latestIso =
          !existingContact.last_inbound_at ||
          msgTime > new Date(String(existingContact.last_inbound_at)).getTime()
            ? row.internalDateIso
            : String(existingContact.last_inbound_at);
        await admin
          .from("contacts")
          .update({
            last_inbound_at: latestIso,
            inbound_count_90d: (existingContact.inbound_count_90d ?? 0) + (ageDays <= 90 ? 1 : 0),
            inbound_count_30d: (existingContact.inbound_count_30d ?? 0) + (ageDays <= 30 ? 1 : 0),
            inbound_count_prev_30d:
              (existingContact.inbound_count_prev_30d ?? 0) + (ageDays > 30 && ageDays <= 60 ? 1 : 0),
          })
          .eq("id", existingContact.id);
      } else {
        await admin.from("contacts").insert({
          user_id: userId,
          client_id: matchedClientId,
          email: row.from.email,
          display_name: row.from.name,
          is_primary: false,
          last_inbound_at: row.internalDateIso,
          inbound_count_90d: ageDays <= 90 ? 1 : 0,
          inbound_count_30d: ageDays <= 30 ? 1 : 0,
          inbound_count_prev_30d: ageDays > 30 && ageDays <= 60 ? 1 : 0,
          first_seen_at: row.internalDateIso,
          cc_thread_count: row.isCcOnly ? 1 : 0,
        });
      }
    }
  }

  // Upsert pending client suggestions (never silently create active clients)
  let suggestionsCreated = 0;
  for (const s of outcome.suggestions) {
    const { error: sugErr } = await admin.from("client_suggestions").upsert(
      {
        user_id: userId,
        domain: s.domain,
        sample_contact_email: s.sampleContactEmail,
        sample_contact_name: s.sampleContactName,
        message_count_30d: s.messageCount30d,
      },
      { onConflict: "user_id,domain" }
    );
    if (!sugErr) suggestionsCreated += 1;
  }

  // Persist boolean-only risk events (no text)
  for (const re of outcome.riskEvents) {
    const clientId = domainToClientId.get(re.clientDomain);
    if (!clientId) continue;
    const isAlarm = re.flags.mentions_pause || re.flags.mentions_winding_down;
    await admin.from("signal_events").insert({
      user_id: userId,
      client_id: clientId,
      signal_type: "risk_language",
      severity: isAlarm ? "alarm" : "warn",
      evidence: re.flags,
      detected_at: re.detectedAt,
    });
  }

  await admin
    .from("gmail_integrations")
    .update({
      sync_cursor: outcome.newCursor,
      last_synced_at: now.toISOString(),
      daily_sync_count: dailyCount + 1,
      status: outcome.status === "completed" ? "connected" : integration.status,
      last_error_code: outcome.errorCode,
    })
    .eq("id", integration.id);

  await admin.from("audit_log").insert({
    user_id: userId,
    action: "gmail_sync",
    metadata: {
      status: outcome.status,
      fetchedCount: outcome.fetchedCount,
      processedNewCount: outcome.processedNewCount,
      skippedDuplicateCount: outcome.skippedDuplicateCount,
      suggestionsCreated,
      riskEventsDetected: outcome.riskEvents.length,
    },
  });

  logger.info("gmail_sync_finished", {
    userId,
    status: outcome.status,
    processedNewCount: outcome.processedNewCount,
    suggestionsCreated,
  });

  return {
    status: outcome.status,
    processedNewCount: outcome.processedNewCount,
    skippedDuplicateCount: outcome.skippedDuplicateCount,
    suggestionsCreated,
    riskEventsDetected: outcome.riskEvents.length,
    errorCode: outcome.errorCode,
  };
}
