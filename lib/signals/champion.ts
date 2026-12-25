import type { SignalEvaluation } from "@/lib/signals/latency";

export interface ChampionContactInput {
  email: string;
  inboundCount90d: number;
  lastInboundAt: string | null;
  firstSeenAt: string;
  ccThreadCount: number;
  /** True if this contact replied in threads previously owned by the primary */
  answeredInPrimaryPlace?: boolean;
}

export interface ChampionInput {
  contacts: ChampionContactInput[];
  now?: Date;
}

function diffDays(iso: string | null, now: Date): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return null;
  return Math.max(0, Math.floor((now.getTime() - ms) / (1000 * 60 * 60 * 24)));
}

/**
 * Selects primary contact: inbound-heavyweight over trailing 90d, tie-break by most recent inbound.
 */
export function selectPrimaryContact(contacts: ChampionContactInput[]): ChampionContactInput | null {
  if (contacts.length === 0) return null;
  return [...contacts].sort((a, b) => {
    if (b.inboundCount90d !== a.inboundCount90d) {
      return b.inboundCount90d - a.inboundCount90d;
    }
    const aMs = a.lastInboundAt ? new Date(a.lastInboundAt).getTime() : 0;
    const bMs = b.lastInboundAt ? new Date(b.lastInboundAt).getTime() : 0;
    return bMs - aMs;
  })[0] ?? null;
}

/**
 * S2 — Champion continuity (default weight 20)
 *   - Alarm (0): primary silent >=21d while another contact active, OR new contact answering in primary's place.
 *   - Warn (50): primary silent >=14d while another contact active, OR new contact CC'd >=2 threads.
 *   - Healthy (100): otherwise.
 */
export function evaluateChampionContinuity(input: ChampionInput): SignalEvaluation & {
  primaryContactEmail: string | null;
} {
  const now = input.now ?? new Date();
  const primary = selectPrimaryContact(input.contacts);

  if (!primary) {
    return {
      score: null,
      severity: "info",
      summary: "No contacts yet",
      evidence: { contact_count: 0 },
      primaryContactEmail: null,
    };
  }

  const primarySilentDays = diffDays(primary.lastInboundAt, now);
  const others = input.contacts.filter((c) => c.email !== primary.email);

  const activeReplacement = others.find((c) => {
    const otherDays = diffDays(c.lastInboundAt, now);
    return otherDays !== null && otherDays < 14;
  });

  const directTakeover = others.find((c) => Boolean(c.answeredInPrimaryPlace));
  if (directTakeover) {
    return {
      score: 0,
      severity: "alarm",
      summary: "New contact replacing champion",
      evidence: {
        primary_contact: primary.email,
        primary_silent_days: primarySilentDays,
        replacement_contact: directTakeover.email,
        reason: "new_participant_answering",
      },
      primaryContactEmail: primary.email,
    };
  }

  if (primarySilentDays !== null && primarySilentDays >= 21 && activeReplacement) {
    return {
      score: 0,
      severity: "alarm",
      summary: `Champion silent ${primarySilentDays}d`,
      evidence: {
        primary_contact: primary.email,
        primary_silent_days: primarySilentDays,
        replacement_contact: activeReplacement.email,
      },
      primaryContactEmail: primary.email,
    };
  }

  if (primarySilentDays !== null && primarySilentDays >= 14 && activeReplacement) {
    return {
      score: 50,
      severity: "warn",
      summary: `Champion quiet ${primarySilentDays}d`,
      evidence: {
        primary_contact: primary.email,
        primary_silent_days: primarySilentDays,
        other_active_contact: activeReplacement.email,
      },
      primaryContactEmail: primary.email,
    };
  }

  const newCcContact = others.find((c) => {
    const ageDays = diffDays(c.firstSeenAt, now);
    return ageDays !== null && ageDays <= 30 && c.ccThreadCount >= 2;
  });

  if (newCcContact) {
    return {
      score: 50,
      severity: "warn",
      summary: `New contact CC'd on ${newCcContact.ccThreadCount} threads`,
      evidence: {
        primary_contact: primary.email,
        new_cc_contact: newCcContact.email,
        new_cc_threads: newCcContact.ccThreadCount,
      },
      primaryContactEmail: primary.email,
    };
  }

  return {
    score: 100,
    severity: "info",
    summary: "Primary contact active",
    evidence: {
      primary_contact: primary.email,
      primary_silent_days: primarySilentDays,
      contact_count: input.contacts.length,
    },
    primaryContactEmail: primary.email,
  };
}
