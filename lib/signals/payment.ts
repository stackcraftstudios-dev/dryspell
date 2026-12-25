import type { SignalEvaluation } from "@/lib/signals/latency";

export interface PaymentInvoiceInput {
  issuedAt: string;
  dueAt: string;
  paidAt: string | null;
  amountCents: number;
}

export interface PaymentInput {
  invoices: PaymentInvoiceInput[];
  now?: Date;
}

function diffCalendarDays(laterIso: string, earlierIso: string): number {
  const later = new Date(laterIso).getTime();
  const earlier = new Date(earlierIso).getTime();
  return Math.round((later - earlier) / (1000 * 60 * 60 * 24));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * S4 — Payment behavior (default weight 20)
 *   - No invoices → neutral (null, excluded from weighting and renormalized)
 *   - Any open invoice overdue >15 days → 0
 *   - Avg days-to-pay of last 3 paid is >= +50% slower than baseline (or open invoice overdue 1-15d) → 50
 *   - Else → 100
 */
export function evaluatePaymentBehavior(input: PaymentInput): SignalEvaluation {
  if (input.invoices.length === 0) {
    return {
      score: null,
      severity: "info",
      summary: "No invoices tracked",
      evidence: { invoice_count: 0 },
    };
  }

  const nowIso = (input.now ?? new Date()).toISOString().slice(0, 10);
  const openOverdueDays: number[] = [];

  for (const inv of input.invoices) {
    if (!inv.paidAt) {
      const overdue = diffCalendarDays(nowIso, inv.dueAt);
      if (overdue > 0) openOverdueDays.push(overdue);
    }
  }

  const maxOverdue = openOverdueDays.length > 0 ? Math.max(...openOverdueDays) : 0;

  const paid = input.invoices
    .filter((i): i is PaymentInvoiceInput & { paidAt: string } => Boolean(i.paidAt))
    .sort((a, b) => new Date(b.paidAt).getTime() - new Date(a.paidAt).getTime());

  const paidDaysToPay = paid.map((i) => Math.max(0, diffCalendarDays(i.paidAt, i.issuedAt)));
  const last3Avg =
    paidDaysToPay.length > 0
      ? round2(paidDaysToPay.slice(0, 3).reduce((s, d) => s + d, 0) / Math.min(3, paidDaysToPay.length))
      : null;
  const olderSamples = paidDaysToPay.slice(3);
  const baselineDays =
    olderSamples.length > 0
      ? round2(olderSamples.reduce((s, d) => s + d, 0) / olderSamples.length)
      : last3Avg;

  if (maxOverdue > 15) {
    return {
      score: 0,
      severity: "alarm",
      summary: `Invoice ${maxOverdue}d overdue`,
      evidence: {
        overdue_count: openOverdueDays.length,
        max_overdue_days: maxOverdue,
        recent_avg_days_to_pay: last3Avg,
        baseline_days_to_pay: baselineDays,
      },
    };
  }

  const slowed50Pct =
    last3Avg !== null &&
    baselineDays !== null &&
    baselineDays > 0 &&
    olderSamples.length > 0 &&
    last3Avg >= baselineDays * 1.5;

  if (slowed50Pct) {
    const increasePct = Math.round(((last3Avg - baselineDays) / baselineDays) * 100);
    return {
      score: 50,
      severity: "warn",
      summary: `Paying ${increasePct}% slower`,
      evidence: {
        recent_avg_days_to_pay: last3Avg,
        baseline_days_to_pay: baselineDays,
        slowdown_pct: increasePct,
        overdue_count: openOverdueDays.length,
      },
    };
  }

  if (maxOverdue > 0) {
    return {
      score: 50,
      severity: "warn",
      summary: `Invoice ${maxOverdue}d past due`,
      evidence: {
        overdue_count: openOverdueDays.length,
        max_overdue_days: maxOverdue,
        recent_avg_days_to_pay: last3Avg,
        baseline_days_to_pay: baselineDays,
      },
    };
  }

  return {
    score: 100,
    severity: "info",
    summary: "Payments on time",
    evidence: {
      invoice_count: input.invoices.length,
      overdue_count: 0,
      recent_avg_days_to_pay: last3Avg,
      baseline_days_to_pay: baselineDays,
    },
  };
}
