import type { SignalEvaluation } from "@/lib/signals/latency";

export interface StoredRiskFlagEvent {
  detectedAt: string;
  mentions_budget: boolean;
  mentions_pause: boolean;
  mentions_winding_down: boolean;
  tone_negative: number;
}

export interface RiskLanguageInput {
  enabled: boolean;
  events: StoredRiskFlagEvent[];
  now?: Date;
}

/**
 * S5 — Risk language (default weight 10)
 *   - Disabled → neutral (null, excluded from weighting and renormalized)
 *   - Weighted booleans in trailing 30d:
 *       mentions_pause / mentions_winding_down: 1.0
 *       mentions_budget: 0.7
 *       tone_negative >= 0.5: 0.5
 *   - Any alarm-flagged event (>= 1.0) → 0; warn (>= 0.5) → 50; none → 100
 */
export function evaluateRiskLanguage(input: RiskLanguageInput): SignalEvaluation {
  if (!input.enabled) {
    return {
      score: null,
      severity: "info",
      summary: "Content analysis off",
      evidence: { enabled: false },
    };
  }

  const now = input.now ?? new Date();
  const cutoffMs = now.getTime() - 30 * 24 * 60 * 60 * 1000;

  let maxWeight = 0;
  let budgetCount = 0;
  let pauseCount = 0;
  let windDownCount = 0;
  let maxNegTone = 0;

  for (const ev of input.events) {
    const ms = new Date(ev.detectedAt).getTime();
    if (Number.isNaN(ms) || ms < cutoffMs) continue;

    if (ev.mentions_pause) {
      pauseCount += 1;
      maxWeight = Math.max(maxWeight, 1.0);
    }
    if (ev.mentions_winding_down) {
      windDownCount += 1;
      maxWeight = Math.max(maxWeight, 1.0);
    }
    if (ev.mentions_budget) {
      budgetCount += 1;
      maxWeight = Math.max(maxWeight, 0.7);
    }
    if (ev.tone_negative >= 0.5) {
      maxWeight = Math.max(maxWeight, 0.5);
    }
    maxNegTone = Math.max(maxNegTone, ev.tone_negative);
  }

  if (maxWeight >= 1.0) {
    return {
      score: 0,
      severity: "alarm",
      summary: pauseCount > 0 ? "Pause language flagged" : "Wind-down language flagged",
      evidence: {
        mentions_pause: pauseCount > 0,
        mentions_winding_down: windDownCount > 0,
        mentions_budget: budgetCount > 0,
        max_tone_negative: Math.round(maxNegTone * 100) / 100,
      },
    };
  }

  if (maxWeight >= 0.5) {
    return {
      score: 50,
      severity: "warn",
      summary: budgetCount > 0 ? "Budget language flagged" : "Cautious tone flagged",
      evidence: {
        mentions_pause: false,
        mentions_winding_down: false,
        mentions_budget: budgetCount > 0,
        max_tone_negative: Math.round(maxNegTone * 100) / 100,
      },
    };
  }

  return {
    score: 100,
    severity: "info",
    summary: "No risk phrases flagged",
    evidence: {
      mentions_pause: false,
      mentions_winding_down: false,
      mentions_budget: false,
      max_tone_negative: Math.round(maxNegTone * 100) / 100,
    },
  };
}
