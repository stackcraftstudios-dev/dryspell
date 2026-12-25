import {
  classifyRiskTransient,
  hasAnyRiskFlag,
  type RiskClassification,
} from "@/lib/gmail/classifier";
import {
  computeReplyGapHours,
  extractMetadataOnly,
  findDomainSuggestions,
  type ExtractedMessageMetadata,
  type GmailHeader,
} from "@/lib/gmail/metadata";
import { isRevocationError } from "@/lib/gmail/oauth";
import { logger } from "@/lib/logger";

export const DAILY_SYNC_QUOTA = 96; // 1 sync / 15 min
export const MAX_RETRIES = 3;

export interface RawGmailMessage {
  id: string;
  threadId: string;
  internalDate: string;
  headers: GmailHeader[];
  // Transient only — used in memory if contentAnalysisEnabled, NEVER persisted or logged
  transientSubject?: string;
  transientSnippet?: string;
}

export interface GmailClientAdapter {
  listMessageIds(params: { query: string; pageToken?: string }): Promise<{
    ids: string[];
    nextPageToken?: string;
    historyId?: string;
  }>;
  getMessageMetadata(id: string, includeTransientSnippet: boolean): Promise<RawGmailMessage>;
  refreshAuth(): Promise<void>;
}

export interface SyncRiskEvent {
  clientDomain: string;
  detectedAt: string;
  flags: RiskClassification;
}

export interface SyncOutcome {
  status: "completed" | "revoked" | "quota_exceeded" | "error";
  fetchedCount: number;
  processedNewCount: number;
  skippedDuplicateCount: number;
  newCursor: string | null;
  metadataRows: ExtractedMessageMetadata[];
  replyGapsByMessageId: Record<string, number>;
  suggestions: Array<{
    domain: string;
    sampleContactEmail: string;
    sampleContactName: string | null;
    messageCount30d: number;
  }>;
  riskEvents: SyncRiskEvent[];
  errorCode: string | null;
}

function isRateLimitError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: number; status?: number; response?: { status?: number } };
  return (e.code ?? e.status ?? e.response?.status) === 429;
}

function isUnauthorizedError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: number; status?: number; response?: { status?: number } };
  return (e.code ?? e.status ?? e.response?.status) === 401;
}

async function withBackoff<T>(
  fn: () => Promise<T>,
  onUnauthorized: () => Promise<void>,
  sleepFn: (ms: number) => Promise<void>
): Promise<T> {
  let refreshedOnce = false;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (isUnauthorizedError(err) && !refreshedOnce) {
        refreshedOnce = true;
        await onUnauthorized();
        continue;
      }
      if (isRateLimitError(err) && attempt < MAX_RETRIES) {
        const delayMs = 200 * 2 ** attempt;
        await sleepFn(delayMs);
        continue;
      }
      throw err;
    }
  }
  throw new Error("Exhausted retry attempts");
}

/**
 * Pure-orchestration metadata sync engine.
 * Works identically against the real Gmail API adapter or mocked test fixtures.
 * Guarantees:
 *   - Idempotent: skips any gmailMessageId already in existingMessageIds
 *   - Zero persistence of subject/snippet/body
 *   - 401 → silent refresh once; 403/invalid_grant → status='revoked'
 *   - 429 → exponential backoff
 *   - Daily quota guard
 */
export async function runGmailSyncEngine(params: {
  adapter: GmailClientAdapter;
  userEmail: string;
  existingMessageIds: Set<string>;
  existingClientDomains: Set<string>;
  contentAnalysisEnabled: boolean;
  previousCursor: string | null;
  dailySyncCount: number;
  now?: Date;
  maxMessages?: number;
  sleepFn?: (ms: number) => Promise<void>;
  classifierFn?: (subject: string, snippet: string) => Promise<RiskClassification>;
}): Promise<SyncOutcome> {
  const sleepFn = params.sleepFn ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const classifierFn = params.classifierFn ?? classifyRiskTransient;
  const maxMessages = params.maxMessages ?? 200;

  if (params.dailySyncCount >= DAILY_SYNC_QUOTA) {
    return {
      status: "quota_exceeded",
      fetchedCount: 0,
      processedNewCount: 0,
      skippedDuplicateCount: 0,
      newCursor: params.previousCursor,
      metadataRows: [],
      replyGapsByMessageId: {},
      suggestions: [],
      riskEvents: [],
      errorCode: "DAILY_QUOTA_REACHED",
    };
  }

  let fetchedIds: string[] = [];
  let newCursor = params.previousCursor;

  try {
    let pageToken: string | undefined;
    do {
      const page = await withBackoff(
        () => params.adapter.listMessageIds({ query: "newer_than:60d", pageToken }),
        () => params.adapter.refreshAuth(),
        sleepFn
      );
      fetchedIds = fetchedIds.concat(page.ids);
      if (page.historyId) newCursor = page.historyId;
      pageToken = page.nextPageToken;
    } while (pageToken && fetchedIds.length < maxMessages);
  } catch (err) {
    if (isRevocationError(err)) {
      logger.warn("gmail_sync_revoked", { stage: "list" });
      return {
        status: "revoked",
        fetchedCount: 0,
        processedNewCount: 0,
        skippedDuplicateCount: 0,
        newCursor: params.previousCursor,
        metadataRows: [],
        replyGapsByMessageId: {},
        suggestions: [],
        riskEvents: [],
        errorCode: "TOKEN_REVOKED",
      };
    }
    return {
      status: "error",
      fetchedCount: 0,
      processedNewCount: 0,
      skippedDuplicateCount: 0,
      newCursor: params.previousCursor,
      metadataRows: [],
      replyGapsByMessageId: {},
      suggestions: [],
      riskEvents: [],
      errorCode: err instanceof Error ? err.name : "SYNC_LIST_ERROR",
    };
  }

  const metadataRows: ExtractedMessageMetadata[] = [];
  const riskEvents: SyncRiskEvent[] = [];
  let skippedDuplicateCount = 0;

  for (const id of fetchedIds.slice(0, maxMessages)) {
    if (params.existingMessageIds.has(id)) {
      skippedDuplicateCount += 1;
      continue;
    }

    try {
      const raw = await withBackoff(
        () => params.adapter.getMessageMetadata(id, params.contentAnalysisEnabled),
        () => params.adapter.refreshAuth(),
        sleepFn
      );

      const extracted = extractMetadataOnly({
        gmailMessageId: raw.id,
        threadId: raw.threadId,
        internalDateMs: raw.internalDate,
        headers: raw.headers,
        userEmail: params.userEmail,
      });

      if (!extracted || extracted.isAutoGenerated) {
        continue;
      }

      metadataRows.push(extracted);

      // Transient risk classification: input text discarded immediately after this call
      if (
        params.contentAnalysisEnabled &&
        extracted.direction === "inbound" &&
        params.existingClientDomains.has(extracted.from.domain) &&
        (raw.transientSubject || raw.transientSnippet)
      ) {
        const flags = await classifierFn(raw.transientSubject ?? "", raw.transientSnippet ?? "");
        if (hasAnyRiskFlag(flags)) {
          riskEvents.push({
            clientDomain: extracted.from.domain,
            detectedAt: extracted.internalDateIso,
            flags,
          });
        }
      }
      // Explicitly drop references to transient fields
      raw.transientSubject = undefined;
      raw.transientSnippet = undefined;
    } catch (err) {
      if (isRevocationError(err)) {
        logger.warn("gmail_sync_revoked", { stage: "get_message" });
        return {
          status: "revoked",
          fetchedCount: fetchedIds.length,
          processedNewCount: metadataRows.length,
          skippedDuplicateCount,
          newCursor: params.previousCursor,
          metadataRows,
          replyGapsByMessageId: {},
          suggestions: [],
          riskEvents,
          errorCode: "TOKEN_REVOKED",
        };
      }
      logger.warn("gmail_sync_message_skipped", {
        messageId: id,
        errorName: err instanceof Error ? err.name : "unknown",
      });
    }
  }

  // Compute reply gaps per thread (chronological)
  const byThread = new Map<string, ExtractedMessageMetadata[]>();
  for (const row of metadataRows) {
    const list = byThread.get(row.threadId) ?? [];
    list.push(row);
    byThread.set(row.threadId, list);
  }

  const replyGapsByMessageId: Record<string, number> = {};
  for (const threadMsgs of byThread.values()) {
    threadMsgs.sort((a, b) => new Date(a.internalDateIso).getTime() - new Date(b.internalDateIso).getTime());
    let pendingInboundIso: string | null = null;
    for (const msg of threadMsgs) {
      if (msg.direction === "inbound") {
        pendingInboundIso = msg.internalDateIso;
      } else if (msg.direction === "outbound" && pendingInboundIso) {
        const gap = computeReplyGapHours(pendingInboundIso, msg.internalDateIso);
        if (gap !== null) {
          replyGapsByMessageId[msg.gmailMessageId] = gap;
        }
        pendingInboundIso = null;
      }
    }
  }

  const suggestions = findDomainSuggestions({
    messages: metadataRows,
    existingDomains: params.existingClientDomains,
    userEmail: params.userEmail,
    now: params.now,
  });

  return {
    status: "completed",
    fetchedCount: fetchedIds.length,
    processedNewCount: metadataRows.length,
    skippedDuplicateCount,
    newCursor,
    metadataRows,
    replyGapsByMessageId,
    suggestions,
    riskEvents,
    errorCode: null,
  };
}
