import { describe, expect, it } from "vitest";
import { evaluatePaymentBehavior } from "@/lib/signals/payment";

const NOW = new Date("2026-12-24T12:00:00Z");

describe("S4 — payment behavior", () => {
  it("returns neutral when no invoices exist", () => {
    const res = evaluatePaymentBehavior({ invoices: [], now: NOW });
    expect(res.score).toBeNull();
  });

  it("scores 100 when invoices are paid on time", () => {
    const res = evaluatePaymentBehavior({
      now: NOW,
      invoices: [
        { issuedAt: "2026-09-01", dueAt: "2026-09-30", paidAt: "2026-09-10", amountCents: 100000 },
        { issuedAt: "2026-10-01", dueAt: "2026-10-30", paidAt: "2026-10-12", amountCents: 100000 },
        { issuedAt: "2026-11-01", dueAt: "2026-11-30", paidAt: "2026-11-11", amountCents: 100000 },
      ],
    });
    expect(res.score).toBe(100);
  });

  it("scores 50 when open invoice is 1-15 days overdue", () => {
    const res = evaluatePaymentBehavior({
      now: NOW,
      invoices: [
        { issuedAt: "2026-11-15", dueAt: "2026-12-14", paidAt: null, amountCents: 250000 },
      ],
    });
    expect(res.score).toBe(50);
    expect(res.evidence.max_overdue_days).toBe(10);
  });

  it("scores 0 when any open invoice is >15 days overdue", () => {
    const res = evaluatePaymentBehavior({
      now: NOW,
      invoices: [
        { issuedAt: "2026-10-01", dueAt: "2026-11-29", paidAt: null, amountCents: 500000 },
      ],
    });
    expect(res.score).toBe(0);
    expect(res.severity).toBe("alarm");
    expect(res.evidence.max_overdue_days).toBe(25);
  });

  it("scores 50 when last 3 paid avg slows by >=50% vs baseline", () => {
    const res = evaluatePaymentBehavior({
      now: NOW,
      invoices: [
        // Older baseline: paid in 10 days
        { issuedAt: "2026-06-01", dueAt: "2026-06-30", paidAt: "2026-06-11", amountCents: 100000 },
        { issuedAt: "2026-07-01", dueAt: "2026-07-30", paidAt: "2026-07-11", amountCents: 100000 },
        // Recent 3: paid in 20 days (+100%)
        { issuedAt: "2026-09-01", dueAt: "2026-09-30", paidAt: "2026-09-21", amountCents: 100000 },
        { issuedAt: "2026-10-01", dueAt: "2026-10-30", paidAt: "2026-10-21", amountCents: 100000 },
        { issuedAt: "2026-11-01", dueAt: "2026-11-30", paidAt: "2026-11-21", amountCents: 100000 },
      ],
    });
    expect(res.score).toBe(50);
    expect(res.severity).toBe("warn");
  });
});
