import { describe, expect, it } from "vitest";
import { normalizeWeights, scoreClient, scoreToRag } from "@/lib/signals/scorer";

const NOW = new Date("2026-12-24T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

describe("composite scorer", () => {
  it("maps RAG thresholds correctly", () => {
    expect(scoreToRag(75)).toBe("green");
    expect(scoreToRag(74)).toBe("yellow");
    expect(scoreToRag(50)).toBe("yellow");
    expect(scoreToRag(49)).toBe("red");
  });

  it("falls back to default weights if all zero", () => {
    const w = normalizeWeights({
      reply_latency: 0,
      champion_loss: 0,
      engagement_drop: 0,
      payment_delay: 0,
      risk_language: 0,
    });
    expect(w.reply_latency).toBe(30);
  });

  it("renormalizes weights when invoices and content analysis are neutral", () => {
    const res = scoreClient({
      clientAgeDays: 90,
      score14DaysAgo: 100,
      latency: {
        replyGaps90dHours: [4, 4, 4, 4, 4],
        replyGaps14dHours: [4],
        storedBaselineHours: 4,
        oldestUnansweredDays: null,
      },
      champion: {
        now: NOW,
        contacts: [{ email: "a@acme.com", inboundCount90d: 10, lastInboundAt: daysAgo(1), firstSeenAt: daysAgo(90), ccThreadCount: 0 }],
      },
      engagement: {
        inboundLast30d: 10,
        inboundPrior30d: 10,
        baselineInboundPer30d: 10,
        daysSinceLastInbound: 1,
      },
      payment: { invoices: [], now: NOW },
      riskLanguage: { enabled: false, events: [], now: NOW },
    });

    expect(res.score).toBe(100);
    expect(res.rag).toBe("green");
    expect(res.components.payment_delay.effectiveWeight).toBe(0);
    expect(res.components.risk_language.effectiveWeight).toBe(0);
    expect(res.components.reply_latency.effectiveWeight).toBeCloseTo(42.9, 1);
  });

  it("applies new-client floor of 65 when clientAgeDays < 30", () => {
    const res = scoreClient({
      clientAgeDays: 10,
      score14DaysAgo: null,
      latency: {
        replyGaps90dHours: [5, 5, 5, 5, 5],
        replyGaps14dHours: [30],
        storedBaselineHours: 5,
        oldestUnansweredDays: 10,
      },
      champion: {
        now: NOW,
        contacts: [{ email: "a@new.com", inboundCount90d: 3, lastInboundAt: daysAgo(22), firstSeenAt: daysAgo(25), ccThreadCount: 0 }],
      },
      engagement: { inboundLast30d: 0, inboundPrior30d: 8, baselineInboundPer30d: 8, daysSinceLastInbound: 22 },
      payment: { invoices: [{ issuedAt: "2026-11-01", dueAt: "2026-11-30", paidAt: null, amountCents: 100000 }], now: NOW },
      riskLanguage: { enabled: true, events: [{ detectedAt: daysAgo(1), mentions_budget: false, mentions_pause: true, mentions_winding_down: false, tone_negative: 0.8 }], now: NOW },
    });

    expect(res.newClientFloorApplied).toBe(true);
    expect(res.score).toBe(65);
    expect(res.rag).toBe("yellow");
    expect(res.signalEvents.length).toBeGreaterThanOrEqual(3);
  });

  it("auto-escalates yellow to red on >=15pt 14-day drop and keeps green floor while flagging slipping", () => {
    const escalated = scoreClient({
      clientAgeDays: 90,
      score14DaysAgo: 88,
      latency: {
        replyGaps90dHours: [5, 5, 5, 5, 5],
        replyGaps14dHours: [12], // 60
        storedBaselineHours: 5,
        oldestUnansweredDays: null,
      },
      champion: {
        now: NOW,
        contacts: [
          { email: "maya@x.com", inboundCount90d: 20, lastInboundAt: daysAgo(16), firstSeenAt: daysAgo(90), ccThreadCount: 0 },
          { email: "other@x.com", inboundCount90d: 4, lastInboundAt: daysAgo(2), firstSeenAt: daysAgo(10), ccThreadCount: 0 },
        ],
      },
      engagement: { inboundLast30d: 10, inboundPrior30d: 16, baselineInboundPer30d: 16, daysSinceLastInbound: 3 }, // 60
      payment: { invoices: [], now: NOW },
      riskLanguage: { enabled: false, events: [], now: NOW },
    });

    expect(escalated.score).toBeLessThan(75);
    expect(escalated.score).toBeGreaterThanOrEqual(50);
    expect(escalated.slipping).toBe(true);
    expect(escalated.rag).toBe("red");

    const greenSlipping = scoreClient({
      clientAgeDays: 90,
      score14DaysAgo: 100,
      latency: {
        replyGaps90dHours: [5, 5, 5, 5, 5],
        replyGaps14dHours: [12], // 60 (weight 30)
        storedBaselineHours: 5,
        oldestUnansweredDays: null,
      },
      champion: {
        now: NOW,
        contacts: [{ email: "maya@x.com", inboundCount90d: 20, lastInboundAt: daysAgo(1), firstSeenAt: daysAgo(90), ccThreadCount: 0 }],
      },
      engagement: { inboundLast30d: 10, inboundPrior30d: 10, baselineInboundPer30d: 10, daysSinceLastInbound: 1 },
      payment: { invoices: [], now: NOW },
      riskLanguage: { enabled: false, events: [], now: NOW },
    });

    expect(greenSlipping.score).toBeGreaterThanOrEqual(75);
    expect(greenSlipping.slipping).toBe(true);
    expect(greenSlipping.rag).toBe("green");
  });
});
