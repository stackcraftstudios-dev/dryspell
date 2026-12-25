import { describe, expect, it } from "vitest";
import { evaluateChampionContinuity, selectPrimaryContact } from "@/lib/signals/champion";

const NOW = new Date("2026-12-24T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

describe("S2 — champion continuity", () => {
  it("returns neutral when no contacts exist", () => {
    const res = evaluateChampionContinuity({ contacts: [], now: NOW });
    expect(res.score).toBeNull();
    expect(res.primaryContactEmail).toBeNull();
  });

  it("selects primary contact by inbound count then recency", () => {
    const primary = selectPrimaryContact([
      { email: "a@x.com", inboundCount90d: 10, lastInboundAt: daysAgo(5), firstSeenAt: daysAgo(90), ccThreadCount: 0 },
      { email: "b@x.com", inboundCount90d: 10, lastInboundAt: daysAgo(1), firstSeenAt: daysAgo(90), ccThreadCount: 0 },
    ]);
    expect(primary?.email).toBe("b@x.com");
  });

  it("scores 100 when champion is active", () => {
    const res = evaluateChampionContinuity({
      now: NOW,
      contacts: [
        { email: "maya@acme.com", inboundCount90d: 20, lastInboundAt: daysAgo(3), firstSeenAt: daysAgo(90), ccThreadCount: 0 },
      ],
    });
    expect(res.score).toBe(100);
    expect(res.primaryContactEmail).toBe("maya@acme.com");
  });

  it("scores 50 (warn) when champion silent 14-20d while another contact active", () => {
    const res = evaluateChampionContinuity({
      now: NOW,
      contacts: [
        { email: "maya@acme.com", inboundCount90d: 20, lastInboundAt: daysAgo(16), firstSeenAt: daysAgo(90), ccThreadCount: 0 },
        { email: "greg@acme.com", inboundCount90d: 4, lastInboundAt: daysAgo(2), firstSeenAt: daysAgo(20), ccThreadCount: 0 },
      ],
    });
    expect(res.score).toBe(50);
    expect(res.severity).toBe("warn");
  });

  it("scores 0 (alarm) when champion silent >=21d while another contact active", () => {
    const res = evaluateChampionContinuity({
      now: NOW,
      contacts: [
        { email: "maya@acme.com", inboundCount90d: 20, lastInboundAt: daysAgo(24), firstSeenAt: daysAgo(90), ccThreadCount: 0 },
        { email: "greg@acme.com", inboundCount90d: 4, lastInboundAt: daysAgo(2), firstSeenAt: daysAgo(10), ccThreadCount: 0 },
      ],
    });
    expect(res.score).toBe(0);
    expect(res.severity).toBe("alarm");
  });

  it("scores 0 (alarm) when a new participant answers in primary place", () => {
    const res = evaluateChampionContinuity({
      now: NOW,
      contacts: [
        { email: "maya@acme.com", inboundCount90d: 20, lastInboundAt: daysAgo(5), firstSeenAt: daysAgo(90), ccThreadCount: 0 },
        { email: "new@acme.com", inboundCount90d: 2, lastInboundAt: daysAgo(1), firstSeenAt: daysAgo(5), ccThreadCount: 0, answeredInPrimaryPlace: true },
      ],
    });
    expect(res.score).toBe(0);
    expect(res.evidence.reason).toBe("new_participant_answering");
  });

  it("scores 50 (warn) when a new participant is CC'd on >=2 threads", () => {
    const res = evaluateChampionContinuity({
      now: NOW,
      contacts: [
        { email: "maya@acme.com", inboundCount90d: 20, lastInboundAt: daysAgo(2), firstSeenAt: daysAgo(90), ccThreadCount: 0 },
        { email: "exec@acme.com", inboundCount90d: 0, lastInboundAt: null, firstSeenAt: daysAgo(10), ccThreadCount: 2 },
      ],
    });
    expect(res.score).toBe(50);
    expect(res.severity).toBe("warn");
  });
});
