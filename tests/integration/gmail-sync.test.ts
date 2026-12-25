import { describe, expect, it, vi } from "vitest";
import { DAILY_SYNC_QUOTA, runGmailSyncEngine, type GmailClientAdapter, type RawGmailMessage } from "@/lib/gmail/sync";

const NOW = new Date("2026-12-24T12:00:00Z");
const hoursAgoMs = (h: number) => String(NOW.getTime() - h * 3_600_000);

function buildMockMessages(): RawGmailMessage[] {
  return [
    {
      id: "msg-1",
      threadId: "thr-1",
      internalDate: hoursAgoMs(48),
      headers: [
        { name: "From", value: "Maya Chen <maya@acme.io>" },
        { name: "To", value: "hannah@studio.com" },
      ],
      transientSubject: "Confidential subject line",
      transientSnippet: "Let us pause the retainer next month",
    },
    {
      id: "msg-2",
      threadId: "thr-1",
      internalDate: hoursAgoMs(42),
      headers: [
        { name: "From", value: "hannah@studio.com" },
        { name: "To", value: "maya@acme.io" },
      ],
    },
    {
      id: "msg-3",
      threadId: "thr-2",
      internalDate: hoursAgoMs(24),
      headers: [
        { name: "From", value: "Rachel <rachel@newprospect.co>" },
        { name: "To", value: "hannah@studio.com" },
      ],
    },
    {
      id: "msg-4",
      threadId: "thr-3",
      internalDate: hoursAgoMs(12),
      headers: [
        { name: "From", value: "Rachel <rachel@newprospect.co>" },
        { name: "To", value: "hannah@studio.com" },
      ],
    },
    {
      id: "msg-5",
      threadId: "thr-4",
      internalDate: hoursAgoMs(10),
      headers: [
        { name: "From", value: "friend@gmail.com" },
        { name: "To", value: "hannah@studio.com" },
      ],
    },
    {
      id: "msg-6",
      threadId: "thr-5",
      internalDate: hoursAgoMs(9),
      headers: [
        { name: "From", value: "friend@gmail.com" },
        { name: "To", value: "hannah@studio.com" },
      ],
    },
  ];
}

function makeAdapter(messages: RawGmailMessage[], overrides?: Partial<GmailClientAdapter>): GmailClientAdapter {
  const byId = new Map(messages.map((m) => [m.id, m]));
  return {
    async listMessageIds() {
      return { ids: messages.map((m) => m.id), historyId: "99123" };
    },
    async getMessageMetadata(id) {
      const m = byId.get(id);
      if (!m) throw new Error("Not found");
      return { ...m };
    },
    async refreshAuth() {},
    ...overrides,
  };
}

describe("gmail-sync integration (mocked Gmail API)", () => {
  it("extracts metadata only, calculates reply gaps, suggests new domains, and emits boolean risk flags", async () => {
    const adapter = makeAdapter(buildMockMessages());
    const outcome = await runGmailSyncEngine({
      adapter,
      userEmail: "hannah@studio.com",
      existingMessageIds: new Set(),
      existingClientDomains: new Set(["acme.io"]),
      contentAnalysisEnabled: true,
      previousCursor: "99000",
      dailySyncCount: 1,
      now: NOW,
    });

    expect(outcome.status).toBe("completed");
    expect(outcome.newCursor).toBe("99123");
    expect(outcome.processedNewCount).toBe(6);
    expect(outcome.replyGapsByMessageId["msg-2"]).toBe(6);

    // Suggests newprospect.co (2 msgs in 30d), ignores personal gmail.com
    expect(outcome.suggestions).toHaveLength(1);
    expect(outcome.suggestions[0]?.domain).toBe("newprospect.co");

    // Risk event stored as booleans only — zero subject/snippet/body
    expect(outcome.riskEvents).toHaveLength(1);
    expect(outcome.riskEvents[0]?.flags.mentions_pause).toBe(true);
    const serialized = JSON.stringify(outcome);
    expect(serialized).not.toContain("Confidential subject line");
    expect(serialized).not.toContain("pause the retainer");
  });

  it("is idempotent on re-run (skips already-processed message IDs)", async () => {
    const messages = buildMockMessages();
    const adapter = makeAdapter(messages);
    const outcome = await runGmailSyncEngine({
      adapter,
      userEmail: "hannah@studio.com",
      existingMessageIds: new Set(messages.map((m) => m.id)),
      existingClientDomains: new Set(["acme.io"]),
      contentAnalysisEnabled: true,
      previousCursor: "99123",
      dailySyncCount: 2,
      now: NOW,
    });

    expect(outcome.status).toBe("completed");
    expect(outcome.processedNewCount).toBe(0);
    expect(outcome.skippedDuplicateCount).toBe(6);
  });

  it("refreshes token silently once on 401 and continues", async () => {
    let calls = 0;
    const refreshAuth = vi.fn(async () => {});
    const adapter = makeAdapter(buildMockMessages(), {
      async listMessageIds() {
        calls += 1;
        if (calls === 1) throw { code: 401, message: "Unauthorized" };
        return { ids: ["msg-1"], historyId: "99200" };
      },
      refreshAuth,
    });

    const outcome = await runGmailSyncEngine({
      adapter,
      userEmail: "hannah@studio.com",
      existingMessageIds: new Set(),
      existingClientDomains: new Set(["acme.io"]),
      contentAnalysisEnabled: false,
      previousCursor: null,
      dailySyncCount: 0,
      now: NOW,
    });

    expect(refreshAuth).toHaveBeenCalledTimes(1);
    expect(outcome.status).toBe("completed");
    expect(outcome.newCursor).toBe("99200");
  });

  it("returns status='revoked' on 403 / invalid_grant", async () => {
    const adapter = makeAdapter([], {
      async listMessageIds() {
        throw { code: 403, message: "Token has been expired or revoked" };
      },
    });
    const outcome = await runGmailSyncEngine({
      adapter,
      userEmail: "hannah@studio.com",
      existingMessageIds: new Set(),
      existingClientDomains: new Set(),
      contentAnalysisEnabled: true,
      previousCursor: "100",
      dailySyncCount: 0,
      now: NOW,
    });
    expect(outcome.status).toBe("revoked");
    expect(outcome.errorCode).toBe("TOKEN_REVOKED");
  });

  it("retries with exponential backoff on 429 and guards daily quota", async () => {
    let listCalls = 0;
    const sleeps: number[] = [];
    const adapter = makeAdapter(buildMockMessages(), {
      async listMessageIds() {
        listCalls += 1;
        if (listCalls < 3) throw { code: 429, message: "Rate limit" };
        return { ids: [], historyId: "99300" };
      },
    });

    const ok = await runGmailSyncEngine({
      adapter,
      userEmail: "hannah@studio.com",
      existingMessageIds: new Set(),
      existingClientDomains: new Set(),
      contentAnalysisEnabled: true,
      previousCursor: null,
      dailySyncCount: 0,
      sleepFn: async (ms) => {
        sleeps.push(ms);
      },
    });
    expect(ok.status).toBe("completed");
    expect(sleeps).toEqual([200, 400]);

    const quota = await runGmailSyncEngine({
      adapter,
      userEmail: "hannah@studio.com",
      existingMessageIds: new Set(),
      existingClientDomains: new Set(),
      contentAnalysisEnabled: true,
      previousCursor: null,
      dailySyncCount: DAILY_SYNC_QUOTA,
    });
    expect(quota.status).toBe("quota_exceeded");
  });
});
