import { createAdminClient } from "@/lib/supabase/admin";
import { scoreClient, type ClientScoringResult } from "@/lib/signals/scorer";
import type { SignalWeights } from "@/lib/types/database";
import { sendEmail } from "@/lib/email/resend";
import { buildSlippingAlertEmail } from "@/lib/email/templates";
import { logger } from "@/lib/logger";

export interface ScoreRunSummary {
  scoredCount: number;
  alertsSent: number;
  results: Array<{ clientId: string; name: string; score: number; rag: string; slipping: boolean }>;
}

/**
 * Scores one active client using real Postgres rows and appends health_scores history.
 * Sends at most 1 slipping alert email per client every 7 days.
 */
export async function scoreSingleClientInDb(params: {
  userId: string;
  clientId: string;
  userEmail?: string | null;
  weights?: Partial<SignalWeights>;
  contentAnalysisEnabled?: boolean;
  now?: Date;
}): Promise<{ result: ClientScoringResult; alertSent: boolean } | null> {
  const admin = createAdminClient();
  const now = params.now ?? new Date();

  const { data: client, error: clientError } = await admin
    .from("clients")
    .select("*")
    .eq("id", params.clientId)
    .eq("user_id", params.userId)
    .maybeSingle();

  if (clientError || !client) return null;

  let weights = params.weights;
  let contentAnalysisEnabled = params.contentAnalysisEnabled;
  if (!weights || contentAnalysisEnabled === undefined) {
    const { data: profile } = await admin
      .from("profiles")
      .select("signal_weights, content_analysis_enabled")
      .eq("id", params.userId)
      .maybeSingle();
    weights = weights ?? (profile?.signal_weights as Partial<SignalWeights> | undefined);
    contentAnalysisEnabled = contentAnalysisEnabled ?? (profile?.content_analysis_enabled ?? true);
  }

  const d90 = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000).toISOString();
  const d30Ms = now.getTime() - 30 * 24 * 60 * 60 * 1000;
  const d60Ms = now.getTime() - 60 * 24 * 60 * 60 * 1000;
  const d14Ms = now.getTime() - 14 * 24 * 60 * 60 * 1000;

  const [{ data: msgs }, { data: contacts }, { data: invoices }, { data: riskRows }, { data: history }] =
    await Promise.all([
      admin
        .from("processed_messages")
        .select("direction, internal_date, reply_gap_hours, thread_id")
        .eq("user_id", params.userId)
        .eq("client_id", params.clientId)
        .gte("internal_date", d90)
        .order("internal_date", { ascending: true }),
      admin
        .from("contacts")
        .select("email, inbound_count_90d, last_inbound_at, first_seen_at, cc_thread_count")
        .eq("user_id", params.userId)
        .eq("client_id", params.clientId),
      admin
        .from("invoices")
        .select("issued_at, due_at, paid_at, amount_cents")
        .eq("user_id", params.userId)
        .eq("client_id", params.clientId),
      admin
        .from("signal_events")
        .select("evidence, detected_at")
        .eq("user_id", params.userId)
        .eq("client_id", params.clientId)
        .eq("signal_type", "risk_language")
        .gte("detected_at", new Date(d30Ms).toISOString()),
      admin
        .from("health_scores")
        .select("score, computed_at")
        .eq("user_id", params.userId)
        .eq("client_id", params.clientId)
        .lte("computed_at", new Date(d14Ms).toISOString())
        .order("computed_at", { ascending: false })
        .limit(1),
    ]);

  const replyGaps90d: number[] = [];
  const replyGaps14d: number[] = [];
  let inboundLast30d = 0;
  let inboundPrior30d = 0;
  let lastInboundMs: number | null = null;
  let lastOutboundByThread = new Map<string, number>();
  let earliestUnansweredMs: number | null = null;

  for (const m of msgs ?? []) {
    const ms = new Date(String(m.internal_date)).getTime();
    if (m.direction === "outbound") {
      lastOutboundByThread.set(String(m.thread_id), ms);
      if (typeof m.reply_gap_hours === "number") {
        replyGaps90d.push(m.reply_gap_hours);
        if (ms >= d14Ms) replyGaps14d.push(m.reply_gap_hours);
      }
    } else {
      if (ms >= d30Ms) inboundLast30d += 1;
      else if (ms >= d60Ms) inboundPrior30d += 1;
      if (lastInboundMs === null || ms > lastInboundMs) lastInboundMs = ms;
    }
  }

  for (const m of msgs ?? []) {
    if (m.direction !== "inbound") continue;
    const ms = new Date(String(m.internal_date)).getTime();
    const outMs = lastOutboundByThread.get(String(m.thread_id));
    if (outMs === undefined || outMs < ms) {
      if (earliestUnansweredMs === null || ms < earliestUnansweredMs) {
        earliestUnansweredMs = ms;
      }
    }
  }
  lastOutboundByThread = new Map();

  const oldestUnansweredDays =
    earliestUnansweredMs !== null
      ? Math.max(0, (now.getTime() - earliestUnansweredMs) / (1000 * 60 * 60 * 24))
      : null;

  const daysSinceLastInbound =
    lastInboundMs !== null
      ? Math.max(0, Math.floor((now.getTime() - lastInboundMs) / (1000 * 60 * 60 * 24)))
      : client.last_inbound_at
      ? Math.max(0, Math.floor((now.getTime() - new Date(String(client.last_inbound_at)).getTime()) / (1000 * 60 * 60 * 24)))
      : null;

  const clientAgeDays = Math.max(
    0,
    Math.floor((now.getTime() - new Date(String(client.created_at)).getTime()) / (1000 * 60 * 60 * 24))
  );

  const score14DaysAgo =
    history && history[0] && typeof history[0].score === "number" ? history[0].score : null;

  const parsedRiskEvents = (riskRows ?? []).map((r) => {
    const ev = (r.evidence ?? {}) as Record<string, unknown>;
    return {
      detectedAt: String(r.detected_at),
      mentions_budget: Boolean(ev.mentions_budget),
      mentions_pause: Boolean(ev.mentions_pause),
      mentions_winding_down: Boolean(ev.mentions_winding_down),
      tone_negative: typeof ev.tone_negative === "number" ? ev.tone_negative : 0,
    };
  });

  const result = scoreClient({
    clientAgeDays,
    score14DaysAgo,
    weights,
    latency: {
      replyGaps90dHours: replyGaps90d,
      replyGaps14dHours: replyGaps14d,
      storedBaselineHours:
        typeof client.baseline_reply_hours === "number" ? client.baseline_reply_hours : null,
      oldestUnansweredDays,
    },
    champion: {
      contacts: (contacts ?? []).map((c) => ({
        email: String(c.email),
        inboundCount90d: Number(c.inbound_count_90d ?? 0),
        lastInboundAt: c.last_inbound_at ? String(c.last_inbound_at) : null,
        firstSeenAt: String(c.first_seen_at),
        ccThreadCount: Number(c.cc_thread_count ?? 0),
      })),
      now,
    },
    engagement: {
      inboundLast30d,
      inboundPrior30d,
      baselineInboundPer30d:
        typeof client.baseline_inbound_per_30d === "number"
          ? client.baseline_inbound_per_30d
          : null,
      daysSinceLastInbound,
    },
    payment: {
      invoices: (invoices ?? []).map((inv) => ({
        issuedAt: String(inv.issued_at),
        dueAt: String(inv.due_at),
        paidAt: inv.paid_at ? String(inv.paid_at) : null,
        amountCents: Number(inv.amount_cents ?? 0),
      })),
      now,
    },
    riskLanguage: {
      enabled: Boolean(contentAnalysisEnabled),
      events: parsedRiskEvents,
      now,
    },
  });

  const previousRag = client.rag ? String(client.rag) : null;

  await admin
    .from("clients")
    .update({
      health_score: result.score,
      rag: result.rag,
      slipping: result.slipping,
      scored_at: now.toISOString(),
      baseline_reply_hours: result.nextBaselineReplyHours ?? client.baseline_reply_hours,
      baseline_inbound_per_30d: result.nextBaselineInboundPer30d ?? client.baseline_inbound_per_30d,
      primary_contact_email: result.primaryContactEmail ?? client.primary_contact_email,
      last_inbound_at:
        lastInboundMs !== null ? new Date(lastInboundMs).toISOString() : client.last_inbound_at,
    })
    .eq("id", params.clientId);

  await admin.from("health_scores").insert({
    user_id: params.userId,
    client_id: params.clientId,
    score: result.score,
    rag: result.rag,
    components: result.components,
    slipping: result.slipping,
    computed_at: now.toISOString(),
  });

  if (result.signalEvents.length > 0) {
    await admin.from("signal_events").insert(
      result.signalEvents
        .filter((e) => e.signal_type !== "risk_language") // risk_language events are written during sync
        .map((ev) => ({
          user_id: params.userId,
          client_id: params.clientId,
          signal_type: ev.signal_type,
          severity: ev.severity,
          evidence: ev.evidence,
          detected_at: now.toISOString(),
        }))
    );
  }

  // Immediate alert when crossing into red OR dropping a tier (max 1 per client per 7 days)
  const tierRank: Record<string, number> = { green: 2, yellow: 1, red: 0 };
  const droppedTier =
    previousRag !== null && (tierRank[result.rag] ?? 2) < (tierRank[previousRag] ?? 2);
  const crossedIntoRed = result.rag === "red" && previousRag !== "red";
  const lastAlertMs = client.last_alert_sent_at
    ? new Date(String(client.last_alert_sent_at)).getTime()
    : 0;
  const cooldownExpired = now.getTime() - lastAlertMs > 7 * 24 * 60 * 60 * 1000;

  let alertSent = false;
  if ((droppedTier || crossedIntoRed) && cooldownExpired && params.userEmail) {
    const worstComponent = Object.values(result.components)
      .filter((c) => c.score !== null)
      .sort((a, b) => (a.score ?? 100) - (b.score ?? 100))[0];
    const alertEmail = buildSlippingAlertEmail({
      clientName: String(client.name),
      clientId: String(client.id),
      previousRag: previousRag ?? "unscored",
      newRag: result.rag,
      score: result.score,
      summary: worstComponent?.summary ?? "Health score declined",
      appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
    });
    const sent = await sendEmail({
      to: params.userEmail,
      subject: alertEmail.subject,
      html: alertEmail.html,
    });
    if (sent.sent || sent.previewOnly) {
      await admin
        .from("clients")
        .update({ last_alert_sent_at: now.toISOString() })
        .eq("id", params.clientId);
      alertSent = sent.sent;
    }
  }

  return { result, alertSent };
}

export async function scoreAllUserClients(userId: string, userEmail?: string | null): Promise<ScoreRunSummary> {
  const admin = createAdminClient();
  const { data: clients } = await admin
    .from("clients")
    .select("id, name")
    .eq("user_id", userId)
    .eq("status", "active");

  const results: ScoreRunSummary["results"] = [];
  let alertsSent = 0;

  for (const c of clients ?? []) {
    const res = await scoreSingleClientInDb({
      userId,
      clientId: String(c.id),
      userEmail,
    });
    if (res) {
      results.push({
        clientId: String(c.id),
        name: String(c.name),
        score: res.result.score,
        rag: res.result.rag,
        slipping: res.result.slipping,
      });
      if (res.alertSent) alertsSent += 1;
    }
  }

  await admin.from("audit_log").insert({
    user_id: userId,
    action: "score_run",
    metadata: { scoredCount: results.length, alertsSent },
  });

  logger.info("score_run_complete", { userId, scoredCount: results.length, alertsSent });
  return { scoredCount: results.length, alertsSent, results };
}
