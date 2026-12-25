import {
  DEFAULT_SIGNAL_WEIGHTS,
  type RagStatus,
  type ScoreComponentDetail,
  type SignalEvidence,
  type SignalSeverity,
  type SignalType,
  type SignalWeights,
} from "@/lib/types/database";
import { evaluateReplyLatency, type ReplyLatencyInput } from "@/lib/signals/latency";
import { evaluateChampionContinuity, type ChampionInput } from "@/lib/signals/champion";
import { evaluateEngagementDrop, type EngagementInput } from "@/lib/signals/engagement";
import { evaluatePaymentBehavior, type PaymentInput } from "@/lib/signals/payment";
import { evaluateRiskLanguage, type RiskLanguageInput } from "@/lib/signals/risk-language";

export const NEW_CLIENT_FLOOR_DAYS = 30;
export const NEW_CLIENT_MIN_SCORE = 65;

export interface ClientScoringInput {
  clientAgeDays: number;
  score14DaysAgo: number | null;
  weights?: Partial<SignalWeights>;
  latency: ReplyLatencyInput;
  champion: ChampionInput;
  engagement: EngagementInput;
  payment: PaymentInput;
  riskLanguage: RiskLanguageInput;
}

export interface SignalEventCandidate {
  signal_type: SignalType;
  severity: SignalSeverity;
  evidence: SignalEvidence;
}

export interface ClientScoringResult {
  score: number;
  rag: RagStatus;
  slipping: boolean;
  drop14d: number | null;
  newClientFloorApplied: boolean;
  components: Record<SignalType, ScoreComponentDetail>;
  signalEvents: SignalEventCandidate[];
  nextBaselineReplyHours: number | null;
  nextBaselineInboundPer30d: number | null;
  primaryContactEmail: string | null;
}

export function normalizeWeights(weights?: Partial<SignalWeights>): SignalWeights {
  const merged: SignalWeights = {
    reply_latency: Math.max(0, weights?.reply_latency ?? DEFAULT_SIGNAL_WEIGHTS.reply_latency),
    champion_loss: Math.max(0, weights?.champion_loss ?? DEFAULT_SIGNAL_WEIGHTS.champion_loss),
    engagement_drop: Math.max(0, weights?.engagement_drop ?? DEFAULT_SIGNAL_WEIGHTS.engagement_drop),
    payment_delay: Math.max(0, weights?.payment_delay ?? DEFAULT_SIGNAL_WEIGHTS.payment_delay),
    risk_language: Math.max(0, weights?.risk_language ?? DEFAULT_SIGNAL_WEIGHTS.risk_language),
  };

  const sum = Object.values(merged).reduce((acc, n) => acc + n, 0);
  if (sum <= 0) return { ...DEFAULT_SIGNAL_WEIGHTS };
  return merged;
}

export function scoreToRag(score: number): RagStatus {
  if (score >= 75) return "green";
  if (score >= 50) return "yellow";
  return "red";
}

function escalateOneTier(rag: RagStatus, score: number): RagStatus {
  // Floor: green never auto-escalates from a drop while still >= 75 (flagged as "slipping" instead)
  if (rag === "green" && score >= 75) return "green";
  if (rag === "green") return "yellow";
  if (rag === "yellow") return "red";
  return "red";
}

/**
 * Pure composite scorer across all 5 behavioral signals.
 * - Neutral components (score === null) are excluded and remaining weights are renormalized.
 * - New clients (<30 days) receive a floor of 65 so sparse early history isn't penalized.
 * - A >=15-point drop over 14 days sets slipping=true and escalates yellow -> red.
 * - Every active signal with score < 70 emits a signal_events candidate with concrete numbers.
 */
export function scoreClient(input: ClientScoringInput): ClientScoringResult {
  const weights = normalizeWeights(input.weights);

  const latencyRes = evaluateReplyLatency(input.latency);
  const championRes = evaluateChampionContinuity(input.champion);
  const engagementRes = evaluateEngagementDrop(input.engagement);
  const paymentRes = evaluatePaymentBehavior(input.payment);
  const riskRes = evaluateRiskLanguage(input.riskLanguage);

  const rawMap: Record<
    SignalType,
    { score: number | null; severity: SignalSeverity; summary: string; evidence: SignalEvidence; weight: number }
  > = {
    reply_latency: { ...latencyRes, weight: weights.reply_latency },
    champion_loss: { ...championRes, weight: weights.champion_loss },
    engagement_drop: { ...engagementRes, weight: weights.engagement_drop },
    payment_delay: { ...paymentRes, weight: weights.payment_delay },
    risk_language: { ...riskRes, weight: weights.risk_language },
  };

  const activeWeightSum = (Object.keys(rawMap) as SignalType[]).reduce((sum, key) => {
    const entry = rawMap[key];
    return entry.score !== null ? sum + entry.weight : sum;
  }, 0);

  let weightedScore = 0;
  const components = {} as Record<SignalType, ScoreComponentDetail>;
  const signalEvents: SignalEventCandidate[] = [];

  for (const signal of Object.keys(rawMap) as SignalType[]) {
    const entry = rawMap[signal];
    const effectiveWeight =
      entry.score !== null && activeWeightSum > 0
        ? Math.round((entry.weight / activeWeightSum) * 1000) / 10
        : 0;

    if (entry.score !== null && activeWeightSum > 0) {
      weightedScore += entry.score * (entry.weight / activeWeightSum);
    }

    components[signal] = {
      signal,
      score: entry.score,
      weight: entry.weight,
      effectiveWeight,
      severity: entry.severity,
      summary: entry.summary,
      evidence: entry.evidence,
    };

    if (entry.score !== null && entry.score < 70) {
      signalEvents.push({
        signal_type: signal,
        severity: entry.score === 0 || entry.score <= 20 ? "alarm" : "warn",
        evidence: entry.evidence,
      });
    }
  }

  let finalScore = activeWeightSum > 0 ? Math.round(weightedScore) : 80;
  let newClientFloorApplied = false;

  if (input.clientAgeDays < NEW_CLIENT_FLOOR_DAYS && finalScore < NEW_CLIENT_MIN_SCORE) {
    finalScore = NEW_CLIENT_MIN_SCORE;
    newClientFloorApplied = true;
  }

  finalScore = Math.max(0, Math.min(100, finalScore));

  const drop14d =
    input.score14DaysAgo !== null ? input.score14DaysAgo - finalScore : null;
  const slipping = drop14d !== null && drop14d >= 15;

  const baseRag = scoreToRag(finalScore);
  const rag = slipping ? escalateOneTier(baseRag, finalScore) : baseRag;

  return {
    score: finalScore,
    rag,
    slipping,
    drop14d,
    newClientFloorApplied,
    components,
    signalEvents,
    nextBaselineReplyHours: latencyRes.nextBaseline ?? null,
    nextBaselineInboundPer30d: engagementRes.nextBaseline ?? null,
    primaryContactEmail: championRes.primaryContactEmail,
  };
}
