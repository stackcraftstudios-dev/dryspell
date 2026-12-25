import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { DraftKind, DraftTone, SignalEvidence, SignalType } from "@/lib/types/database";
import { logger } from "@/lib/logger";

export const DigestClientOutputSchema = z.object({
  id: z.string(),
  narrative: z.string().max(420),
  action: z.string().max(240),
  draft_type: z.enum(["reengagement", "checkin", "none"]),
  draft_body: z.string().max(900),
});

export const WeeklyDigestResponseSchema = z.object({
  clients: z.array(DigestClientOutputSchema),
});

export type DigestClientOutput = z.infer<typeof DigestClientOutputSchema>;

export interface ClientDigestContext {
  id: string;
  name: string;
  primaryContactEmail: string | null;
  score: number;
  rag: "green" | "yellow" | "red";
  drop14d: number | null;
  topEvidence: Array<{
    signal_type: SignalType;
    severity: string;
    evidence: SignalEvidence;
  }>;
}

function stripExclamations(text: string): string {
  return text.replace(/!+/g, ".");
}

function summarizeEvidenceInline(ev: ClientDigestContext["topEvidence"]): string {
  const first = ev[0];
  if (!first) return "our usual communication pace changed recently";
  const e = first.evidence;
  if (first.signal_type === "reply_latency") {
    const ratio = e.ratio;
    if (typeof ratio === "number") return `our typical reply pace slowed to ${ratio}x baseline`;
    if (typeof e.unanswered_days === "number") return `an email has been waiting ${Math.round(e.unanswered_days)} days`;
  }
  if (first.signal_type === "champion_loss" && typeof e.primary_silent_days === "number") {
    return `it has been ${e.primary_silent_days} days since we last connected directly`;
  }
  if (first.signal_type === "engagement_drop" && typeof e.inbound_last_30d === "number") {
    return `message volume shifted to ${e.inbound_last_30d} emails over the last 30 days`;
  }
  if (first.signal_type === "payment_delay" && typeof e.max_overdue_days === "number") {
    return `an open invoice is ${e.max_overdue_days} days past due`;
  }
  if (first.signal_type === "risk_language") {
    if (e.mentions_pause) return "you mentioned potentially pausing upcoming work";
    if (e.mentions_winding_down) return "you mentioned wrapping up the engagement";
    if (e.mentions_budget) return "budget priorities came up recently";
  }
  return "our recent email cadence shifted";
}

function greetingName(email: string | null): string {
  if (!email) return "there";
  const local = email.split("@")[0] ?? "";
  const first = local.split(/[._-]/)[0] ?? "";
  if (!first) return "there";
  return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
}

function nextThursdayLabel(now = new Date()): string {
  const target = new Date(now);
  const daysUntil = (4 - target.getDay() + 7) % 7 || 7;
  target.setDate(target.getDate() + daysUntil);
  return target.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
}

/**
 * Deterministic calm template fallback for a single client draft.
 * Zero exclamation marks, one specific ask, one date, cites only provided evidence.
 */
export function buildFallbackDraft(params: {
  client: ClientDigestContext;
  kind: DraftKind;
  tone: DraftTone;
  senderName?: string;
  now?: Date;
}): string {
  const name = greetingName(params.client.primaryContactEmail);
  const reason = summarizeEvidenceInline(params.client.topEvidence);
  const dateLabel = nextThursdayLabel(params.now);
  const signOff = params.senderName?.trim() || "Best";

  if (params.tone === "short") {
    return stripExclamations(
      `Hi ${name},\n\nI noticed ${reason}. Are you free for a 15-minute check-in on ${dateLabel} to confirm priorities for the next month?\n\n${signOff}`
    );
  }

  if (params.tone === "firm") {
    return stripExclamations(
      `Hi ${name},\n\nLooking at our account activity, ${reason}. Before I lock next month's schedule, I need clarity on whether we are continuing at the current scope.\n\nPlease confirm a 20-minute slot on ${dateLabel} to review status and open items.\n\n${signOff}`
    );
  }

  // friendly (default calm)
  const opener =
    params.kind === "reengagement"
      ? `I noticed ${reason}, and I want to make sure our work still matches what your team needs.`
      : `I noticed ${reason}, so I wanted to check in early before anything slips.`;

  return stripExclamations(
    `Hi ${name},\n\n${opener}\n\nWould you have 15 minutes on ${dateLabel} to align on priorities and next steps?\n\n${signOff}`
  );
}

export function buildFallbackDigestOutput(
  clients: ClientDigestContext[],
  senderName?: string
): DigestClientOutput[] {
  return clients.map((client) => {
    const reason = summarizeEvidenceInline(client.topEvidence);
    const kind: DraftKind = client.rag === "red" ? "reengagement" : "checkin";
    const draftType = client.rag === "green" ? "none" : kind;
    const trendNote =
      client.drop14d !== null && client.drop14d >= 10
        ? ` Score dropped ${client.drop14d} points in 14 days.`
        : "";

    return {
      id: client.id,
      narrative: stripExclamations(
        `${client.name} scored ${client.score}/100 (${client.rag}).${trendNote} Main signal: ${reason}.`
      ),
      action:
        client.rag === "green"
          ? "No action needed this week."
          : `Review evidence and send the proposed ${kind === "reengagement" ? "re-engagement" : "check-in"} note.`,
      draft_type: draftType,
      draft_body:
        draftType === "none"
          ? ""
          : buildFallbackDraft({ client, kind, tone: "friendly", senderName }),
    };
  });
}

const DIGEST_SYSTEM_PROMPT = [
  "You are Dryspell's weekly client weather writer.",
  "Write in plain, calm, professional English.",
  "Never use exclamation marks.",
  "Never invent facts, project names, or numbers. Cite only the provided evidence.",
  "Each draft email must include one specific ask and one proposed date.",
  "Respond ONLY with strict JSON matching: {\"clients\":[{\"id\":\"uuid\",\"narrative\":\"<=60 words\",\"action\":\"one specific next step\",\"draft_type\":\"reengagement|checkin|none\",\"draft_body\":\"<=120 words\"}]}",
].join(" ");

export async function generateWeeklyDigestCopy(
  clients: ClientDigestContext[],
  senderName?: string
): Promise<{ clients: DigestClientOutput[]; usedFallback: boolean }> {
  if (clients.length === 0) {
    return { clients: [], usedFallback: false };
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return { clients: buildFallbackDigestOutput(clients, senderName), usedFallback: true };
  }

  try {
    const anthropic = new Anthropic({ apiKey });
    const response = await anthropic.messages.create({
      model: process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-20250514",
      max_tokens: 1800,
      temperature: 0.2,
      system: DIGEST_SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: JSON.stringify({ clients }),
        },
      ],
    });

    const textBlock = response.content.find((b) => b.type === "text");
    if (!textBlock || textBlock.type !== "text") {
      return { clients: buildFallbackDigestOutput(clients, senderName), usedFallback: true };
    }

    const match = /\{[\s\S]*\}/.exec(textBlock.text);
    if (!match) {
      return { clients: buildFallbackDigestOutput(clients, senderName), usedFallback: true };
    }

    const parsed = WeeklyDigestResponseSchema.safeParse(JSON.parse(match[0]));
    if (!parsed.success) {
      logger.warn("digest_llm_validation_failed", { issueCount: parsed.error.issues.length });
      return { clients: buildFallbackDigestOutput(clients, senderName), usedFallback: true };
    }

    const sanitized = parsed.data.clients.map((c) => ({
      ...c,
      narrative: stripExclamations(c.narrative),
      action: stripExclamations(c.action),
      draft_body: stripExclamations(c.draft_body),
    }));

    return { clients: sanitized, usedFallback: false };
  } catch (err) {
    logger.warn("digest_llm_fallback", {
      errorName: err instanceof Error ? err.name : "unknown",
    });
    return { clients: buildFallbackDigestOutput(clients, senderName), usedFallback: true };
  }
}

export async function generateSingleDraft(params: {
  client: ClientDigestContext;
  kind: DraftKind;
  tone: DraftTone;
  senderName?: string;
}): Promise<{ body: string; usedFallback: boolean }> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return { body: buildFallbackDraft(params), usedFallback: true };
  }

  try {
    const anthropic = new Anthropic({ apiKey });
    const response = await anthropic.messages.create({
      model: process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-20250514",
      max_tokens: 400,
      temperature: 0.3,
      system:
        `Write one concise client ${params.kind} email in a ${params.tone} tone. ` +
        "Plain, calm English. No exclamation marks. Never invent facts; cite only the provided evidence. " +
        "Include one specific ask and one proposed date. Respond ONLY with JSON: {\"body\":\"...\"}.",
      messages: [
        {
          role: "user",
          content: JSON.stringify({
            client: params.client,
            senderName: params.senderName ?? "Me",
            proposedDate: nextThursdayLabel(),
          }),
        },
      ],
    });

    const textBlock = response.content.find((b) => b.type === "text");
    if (!textBlock || textBlock.type !== "text") {
      return { body: buildFallbackDraft(params), usedFallback: true };
    }

    const match = /\{[\s\S]*\}/.exec(textBlock.text);
    if (!match) {
      return { body: buildFallbackDraft(params), usedFallback: true };
    }

    const schema = z.object({ body: z.string().min(10).max(1200) });
    const parsed = schema.safeParse(JSON.parse(match[0]));
    if (!parsed.success) {
      return { body: buildFallbackDraft(params), usedFallback: true };
    }

    return { body: stripExclamations(parsed.data.body), usedFallback: false };
  } catch (err) {
    logger.warn("single_draft_llm_fallback", {
      errorName: err instanceof Error ? err.name : "unknown",
    });
    return { body: buildFallbackDraft(params), usedFallback: true };
  }
}
