import type { SignalEvaluation } from "@/lib/signals/latency";

export interface EngagementInput {
  inboundLast30d: number;
  inboundPrior30d: number;
  baselineInboundPer30d: number | null;
  daysSinceLastInbound: number | null;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * S3 — Engagement shrinkage (default weight 20)
 *   - Zero inbound in 21+ days on a previously weekly-active client (baseline or prior >=4/30d) → 0
 *   - Ratio < 0.5 → 20; < 0.75 → 60; else 100
 *   - Updates EWMA baseline (alpha = 0.2)
 */
export function evaluateEngagementDrop(input: EngagementInput): SignalEvaluation {
  const { inboundLast30d, inboundPrior30d, baselineInboundPer30d, daysSinceLastInbound } = input;

  if (inboundLast30d === 0 && inboundPrior30d === 0 && (baselineInboundPer30d === null || baselineInboundPer30d === 0)) {
    return {
      score: null,
      severity: "info",
      summary: "No inbound baseline yet",
      evidence: {
        inbound_last_30d: inboundLast30d,
        inbound_prior_30d: inboundPrior30d,
      },
      nextBaseline: null,
    };
  }

  const effectiveBaseline = baselineInboundPer30d ?? inboundPrior30d;
  const wasWeeklyActive = effectiveBaseline >= 4 || inboundPrior30d >= 4;

  const nextBaseline =
    baselineInboundPer30d === null
      ? round2(inboundLast30d)
      : round2(0.2 * inboundLast30d + 0.8 * baselineInboundPer30d);

  if (wasWeeklyActive && daysSinceLastInbound !== null && daysSinceLastInbound >= 21) {
    return {
      score: 0,
      severity: "alarm",
      summary: `Silent ${daysSinceLastInbound}d`,
      evidence: {
        inbound_last_30d: inboundLast30d,
        inbound_prior_30d: inboundPrior30d,
        baseline_inbound_per_30d: round2(effectiveBaseline),
        days_since_last_inbound: daysSinceLastInbound,
      },
      nextBaseline,
    };
  }

  const priorRatio = inboundPrior30d > 0 ? inboundLast30d / inboundPrior30d : 1;
  const baselineRatio = effectiveBaseline > 0 ? inboundLast30d / effectiveBaseline : 1;
  const ratio = round2(Math.min(priorRatio, baselineRatio));

  if (ratio < 0.5) {
    return {
      score: 20,
      severity: "alarm",
      summary: `Volume down ${Math.round((1 - ratio) * 100)}%`,
      evidence: {
        inbound_last_30d: inboundLast30d,
        inbound_prior_30d: inboundPrior30d,
        baseline_inbound_per_30d: round2(effectiveBaseline),
        ratio,
      },
      nextBaseline,
    };
  }

  if (ratio < 0.75) {
    return {
      score: 60,
      severity: "warn",
      summary: `Volume down ${Math.round((1 - ratio) * 100)}%`,
      evidence: {
        inbound_last_30d: inboundLast30d,
        inbound_prior_30d: inboundPrior30d,
        baseline_inbound_per_30d: round2(effectiveBaseline),
        ratio,
      },
      nextBaseline,
    };
  }

  return {
    score: 100,
    severity: "info",
    summary: "Engagement steady",
    evidence: {
      inbound_last_30d: inboundLast30d,
      inbound_prior_30d: inboundPrior30d,
      baseline_inbound_per_30d: round2(effectiveBaseline),
      ratio,
    },
    nextBaseline,
  };
}
