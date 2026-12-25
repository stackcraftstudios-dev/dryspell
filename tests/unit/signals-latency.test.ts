import { describe, expect, it } from "vitest";
import { computeEwma, evaluateReplyLatency, median } from "@/lib/signals/latency";

describe("S1 — reply latency", () => {
  it("computes median for odd and even arrays", () => {
    expect(median([])).toBe(0);
    expect(median([10, 2, 6])).toBe(6);
    expect(median([10, 2, 6, 4])).toBe(5);
  });

  it("seeds EWMA with median when fewer than 5 samples", () => {
    expect(computeEwma([2, 4, 12], 0.2)).toBe(4);
  });

  it("computes EWMA with alpha=0.2 for >=5 samples", () => {
    const val = computeEwma([5, 5, 5, 5, 10], 0.2);
    expect(val).toBe(6);
  });

  it("returns neutral when no 14d samples exist", () => {
    const res = evaluateReplyLatency({
      replyGaps90dHours: [],
      replyGaps14dHours: [],
      storedBaselineHours: null,
      oldestUnansweredDays: null,
    });
    expect(res.score).toBeNull();
    expect(res.severity).toBe("info");
  });

  it("scores 100 when ratio <= 1.5", () => {
    const res = evaluateReplyLatency({
      replyGaps90dHours: [4, 5, 6, 5, 4],
      replyGaps14dHours: [6],
      storedBaselineHours: 5,
      oldestUnansweredDays: 1,
    });
    expect(res.score).toBe(100);
    expect(res.evidence.ratio).toBe(1.2);
  });

  it("scores 60 when 1.5 < ratio <= 3", () => {
    const res = evaluateReplyLatency({
      replyGaps90dHours: [5, 5, 5, 5, 5],
      replyGaps14dHours: [12],
      storedBaselineHours: 5,
      oldestUnansweredDays: null,
    });
    expect(res.score).toBe(60);
    expect(res.severity).toBe("warn");
  });

  it("scores 20 when ratio > 3", () => {
    const res = evaluateReplyLatency({
      replyGaps90dHours: [6, 6, 6, 6, 6],
      replyGaps14dHours: [41.5],
      storedBaselineHours: 6.2,
      oldestUnansweredDays: null,
    });
    expect(res.score).toBe(20);
    expect(res.severity).toBe("alarm");
    expect(res.evidence.ratio).toBeCloseTo(6.69, 1);
  });

  it("scores 0 when any inbound is unanswered > 7 days", () => {
    const res = evaluateReplyLatency({
      replyGaps90dHours: [6, 6, 6, 6, 6],
      replyGaps14dHours: [6],
      storedBaselineHours: 6,
      oldestUnansweredDays: 9,
    });
    expect(res.score).toBe(0);
    expect(res.severity).toBe("alarm");
  });
});
