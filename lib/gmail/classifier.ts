import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { logger } from "@/lib/logger";

export const RiskClassificationSchema = z.object({
  mentions_budget: z.boolean(),
  mentions_pause: z.boolean(),
  mentions_winding_down: z.boolean(),
  tone_negative: z.number().min(0).max(1),
});

export type RiskClassification = z.infer<typeof RiskClassificationSchema>;

export const NEUTRAL_RISK_CLASSIFICATION: RiskClassification = {
  mentions_budget: false,
  mentions_pause: false,
  mentions_winding_down: false,
  tone_negative: 0,
};

const BUDGET_PATTERNS = [
  /\bbudget\b/i,
  /\breduce spend\b/i,
  /\bcut(ting)? costs?\b/i,
  /\bpricing\b/i,
  /\btoo expensive\b/i,
  /\bretainer\b/i,
];

const PAUSE_PATTERNS = [
  /\bpaus(e|ing)\b/i,
  /\bon hold\b/i,
  /\bstep back\b/i,
  /\bhold off\b/i,
  /\bfreez(e|ing)\b/i,
];

const WINDING_DOWN_PATTERNS = [
  /\bwind(ing)? down\b/i,
  /\bnot renew(ing)?\b/i,
  /\bcancel(ing|lation)?\b/i,
  /\bend(ing)? (the )?(contract|engagement|retainer)\b/i,
  /\bmoving in-?house\b/i,
  /\btransition(ing)? (away|out)\b/i,
  /\bwrapping up\b/i,
];

const NEGATIVE_PATTERNS = [
  /\bdisappoint(ed|ing)\b/i,
  /\bfrustrat(ed|ing)\b/i,
  /\bconcern(ed|s)?\b/i,
  /\bmiss(ed)? deadline\b/i,
  /\bunhappy\b/i,
  /\bdelay(s|ed)?\b/i,
  /\bissue(s)?\b/i,
];

/**
 * Deterministic fallback classifier returning ONLY booleans + confidence.
 * Never retains or logs input text.
 */
export function classifyRiskHeuristic(transientSubject: string, transientSnippet: string): RiskClassification {
  const combined = `${transientSubject} ${transientSnippet}`;
  const mentionsBudget = BUDGET_PATTERNS.some((rx) => rx.test(combined));
  const mentionsPause = PAUSE_PATTERNS.some((rx) => rx.test(combined));
  const mentionsWindingDown = WINDING_DOWN_PATTERNS.some((rx) => rx.test(combined));
  const negHits = NEGATIVE_PATTERNS.filter((rx) => rx.test(combined)).length;
  const toneNegative = Math.min(1, Math.round(negHits * 0.35 * 100) / 100);

  return {
    mentions_budget: mentionsBudget,
    mentions_pause: mentionsPause,
    mentions_winding_down: mentionsWindingDown,
    tone_negative: toneNegative,
  };
}

export function hasAnyRiskFlag(result: RiskClassification): boolean {
  return (
    result.mentions_budget ||
    result.mentions_pause ||
    result.mentions_winding_down ||
    result.tone_negative >= 0.5
  );
}

/**
 * Classifies transient subject + snippet in server memory ONLY.
 * Returns strictly booleans + tone_negative score (0..1).
 * The input text is discarded immediately upon return and is NEVER persisted or logged.
 */
export async function classifyRiskTransient(
  transientSubject: string,
  transientSnippet: string
): Promise<RiskClassification> {
  if (!transientSubject.trim() && !transientSnippet.trim()) {
    return NEUTRAL_RISK_CLASSIFICATION;
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return classifyRiskHeuristic(transientSubject, transientSnippet);
  }

  try {
    const client = new Anthropic({ apiKey });
    const response = await client.messages.create({
      model: process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-20250514",
      max_tokens: 150,
      temperature: 0,
      system:
        "You classify a client email subject and snippet for churn risk signals. " +
        "Respond with ONLY a JSON object with keys: " +
        "mentions_budget (boolean), mentions_pause (boolean), mentions_winding_down (boolean), tone_negative (number 0 to 1). " +
        "Never quote or repeat any words from the input.",
      messages: [
        {
          role: "user",
          content: `Classify:\n${transientSubject.slice(0, 300)}\n${transientSnippet.slice(0, 400)}`,
        },
      ],
    });

    const textBlock = response.content.find((b) => b.type === "text");
    if (!textBlock || textBlock.type !== "text") {
      return classifyRiskHeuristic(transientSubject, transientSnippet);
    }

    const jsonMatch = /\{[\s\S]*\}/.exec(textBlock.text);
    if (!jsonMatch) {
      return classifyRiskHeuristic(transientSubject, transientSnippet);
    }

    const parsed = RiskClassificationSchema.safeParse(JSON.parse(jsonMatch[0]));
    if (!parsed.success) {
      return classifyRiskHeuristic(transientSubject, transientSnippet);
    }
    return parsed.data;
  } catch (err) {
    // Log error type only — never log email input
    logger.warn("risk_classifier_fallback", {
      errorName: err instanceof Error ? err.name : "unknown",
    });
    return classifyRiskHeuristic(transientSubject, transientSnippet);
  }
}
