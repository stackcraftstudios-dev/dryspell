import { describe, expect, it } from "vitest";
import { evaluateEngagementDrop } from "@/lib/signals/engagement";

describe("S3 — engagement drop", () => {
  it("returns neutral when there is no history", () => {
    const res = evaluateEngagementDrop({
      inboundLast30d: 0,
      inboundPrior30d: 0,
      baselineInboundPer30d: null,
      daysSinceLastInbound: null,
    });
    expect(res.score).toBeNull();
  });

  it("scores 100 when ratio >= 0.75", () => {
    const res = evaluateEngagementDrop({
      inboundLast30d: 16,
      inboundPrior30d: 18,
      baselineInboundPer30d: 18,
      daysSinceLastInbound: 2,
    });
    expect(res.score).toBe(100);
    expect(res.nextBaseline).toBeCloseTo(17.6, 1);
  });

  it("scores 60 when 0.5 <= ratio < 0.75", () => {
    const res = evaluateEngagementDrop({
      inboundLast30d: 10,
      inboundPrior30d: 16,
      baselineInboundPer30d: 16,
      daysSinceLastInbound: 3,
    });
    expect(res.score).toBe(60);
    expect(res.severity).toBe("warn");
  });

  it("scores 20 when ratio < 0.5", () => {
    const res = evaluateEngagementDrop({
      inboundLast30d: 3,
      inboundPrior30d: 12,
      baselineInboundPer30d: 14,
      daysSinceLastInbound: 9,
    });
    expect(res.score).toBe(20);
    expect(res.severity).toBe("alarm");
  });

  it("scores 0 when previously weekly-active client is silent >= 21 days", () => {
    const res = evaluateEngagementDrop({
      inboundLast30d: 0,
      inboundPrior30d: 10,
      baselineInboundPer30d: 12,
      daysSinceLastInbound: 25,
    });
    expect(res.score).toBe(0);
    expect(res.severity).toBe("alarm");
  });
});
