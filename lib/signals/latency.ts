import type { SignalEvidence, SignalSeverity } from "@/lib/types/database";

export interface ReplyLatencyInput {
  /** Reply gaps (hours) in chronological order over trailing 90 days */
  replyGaps90dHours: number[];
  /** Reply gaps (hours) over trailing 14 days */
  replyGaps14dHours: number[];
  /** Existing stored EWMA baseline if available */
  storedBaselineHours: number | null;
  /** Oldest currently unanswered inbound message age in days (null if all answered) */
  oldestUnansweredDays: number | null;
}

export interface SignalEvaluation {
  score: number | null; // null = neutral (exclude & renormalize)
  severity: SignalSeverity;
  summary: string;
  evidence: SignalEvidence;
  nextBaseline?: number | null;
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    const left = sorted[mid - 1] ?? 0;
    const right = sorted[mid] ?? 0;
    return (left + right) / 2;
  }
  return sorted[mid] ?? 0;
}

export function computeEwma(samples: number[], alpha = 0.2, seed?: number | null): number | null {
  if (samples.length === 0) return seed ?? null;
  if (samples.length < 5 && seed == null) {
    return round2(median(samples));
  }
  let value = seed ?? samples[0] ?? 0;
  const startIdx = seed == null ? 1 : 0;
  for (let i = startIdx; i < samples.length; i++) {
    const sample = samples[i];
    if (sample === undefined) continue;
    value = alpha * sample + (1 - alpha) * value;
  }
  return round2(value);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * S1 — Reply latency (default weight 30)
 *   - Unanswered inbound > 7 days → 0
 *   - Ratio = current14d / max(baseline, 1)
 *     <= 1.5 → 100; <= 3 → 60; > 3 → 20
 */
export function evaluateReplyLatency(input: ReplyLatencyInput): SignalEvaluation {
  const baseline =
    input.storedBaselineHours ??
    computeEwma(input.replyGaps90dHours, 0.2);

  if (input.oldestUnansweredDays !== null && input.oldestUnansweredDays > 7) {
    const current = input.replyGaps14dHours.length > 0 ? round2(median(input.replyGaps14dHours)) : null;
    return {
      score: 0,
      severity: "alarm",
      summary: `Inbound unanswered ${Math.round(input.oldestUnansweredDays)}d`,
      evidence: {
        baseline_reply_hours: baseline,
        current_14d_hours: current,
        unanswered_days: round2(input.oldestUnansweredDays),
        sample_count_90d: input.replyGaps90dHours.length,
      },
      nextBaseline: baseline,
    };
  }

  if (input.replyGaps14dHours.length === 0 || baseline === null) {
    return {
      score: null,
      severity: "info",
      summary: "Insufficient reply samples",
      evidence: {
        baseline_reply_hours: baseline,
        sample_count_14d: input.replyGaps14dHours.length,
        sample_count_90d: input.replyGaps90dHours.length,
      },
      nextBaseline: baseline,
    };
  }

  const current14d = round2(median(input.replyGaps14dHours));
  const denom = Math.max(baseline, 1);
  const ratio = round2(current14d / denom);

  let score = 100;
  let severity: SignalSeverity = "info";
  let summary = `Reply pace steady (${current14d}h median)`;

  if (ratio > 3) {
    score = 20;
    severity = "alarm";
    summary = `Reply time ${ratio}x slower`;
  } else if (ratio > 1.5) {
    score = 60;
    severity = "warn";
    summary = `Reply time ${ratio}x slower`;
  }

  const updatedBaseline = computeEwma(input.replyGaps90dHours, 0.2, input.storedBaselineHours);

  return {
    score,
    severity,
    summary,
    evidence: {
      baseline_reply_hours: baseline,
      current_14d_hours: current14d,
      ratio,
      sample_count_14d: input.replyGaps14dHours.length,
    },
    nextBaseline: updatedBaseline,
  };
}
