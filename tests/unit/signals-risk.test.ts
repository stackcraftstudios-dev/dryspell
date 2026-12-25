import { describe, expect, it } from "vitest";
import { evaluateRiskLanguage } from "@/lib/signals/risk-language";

const NOW = new Date("2026-12-24T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

describe("S5 — risk language", () => {
  it("returns neutral when content analysis is disabled", () => {
    const res = evaluateRiskLanguage({
      enabled: false,
      events: [{ detectedAt: daysAgo(1), mentions_budget: false, mentions_pause: true, mentions_winding_down: false, tone_negative: 0.9 }],
      now: NOW,
    });
    expect(res.score).toBeNull();
  });

  it("scores 100 when no risk flags are in trailing 30d", () => {
    const res = evaluateRiskLanguage({
      enabled: true,
      events: [{ detectedAt: daysAgo(45), mentions_budget: false, mentions_pause: true, mentions_winding_down: false, tone_negative: 0.9 }],
      now: NOW,
    });
    expect(res.score).toBe(100);
  });

  it("scores 50 (warn) on budget flag or negative tone >= 0.5", () => {
    const resBudget = evaluateRiskLanguage({
      enabled: true,
      events: [{ detectedAt: daysAgo(5), mentions_budget: true, mentions_pause: false, mentions_winding_down: false, tone_negative: 0.1 }],
      now: NOW,
    });
    expect(resBudget.score).toBe(50);
    expect(resBudget.severity).toBe("warn");

    const resTone = evaluateRiskLanguage({
      enabled: true,
      events: [{ detectedAt: daysAgo(5), mentions_budget: false, mentions_pause: false, mentions_winding_down: false, tone_negative: 0.65 }],
      now: NOW,
    });
    expect(resTone.score).toBe(50);
  });

  it("scores 0 (alarm) on pause or winding down", () => {
    const res = evaluateRiskLanguage({
      enabled: true,
      events: [{ detectedAt: daysAgo(2), mentions_budget: false, mentions_pause: false, mentions_winding_down: true, tone_negative: 0.2 }],
      now: NOW,
    });
    expect(res.score).toBe(0);
    expect(res.severity).toBe("alarm");
  });
});
