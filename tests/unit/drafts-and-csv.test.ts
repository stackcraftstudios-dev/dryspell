import { describe, expect, it, vi } from "vitest";
import { buildFallbackDigestOutput, buildFallbackDraft } from "@/lib/llm/drafts";
import { normalizeIsoDate, parseAmountToCents, parseCsv, toGoogleSheetCsvUrl } from "@/lib/invoices/csv";
import { classifyRiskHeuristic } from "@/lib/gmail/classifier";
import { logger } from "@/lib/logger";

describe("calm fallback drafts, CSV import, classifier, and safe logger", () => {
  it("never emits exclamation marks in fallback digests or drafts", () => {
    const clients = [
      {
        id: "10000000-0000-0000-0000-000000000001",
        name: "Harbor Logistics",
        primaryContactEmail: "maya.chen@harbor.io",
        score: 30,
        rag: "red" as const,
        drop14d: 22,
        topEvidence: [
          {
            signal_type: "reply_latency" as const,
            severity: "alarm",
            evidence: { ratio: 6.7 },
          },
        ],
      },
    ];
    const outputs = buildFallbackDigestOutput(clients, "Hannah");
    expect(outputs[0]?.narrative).not.toContain("!");
    expect(outputs[0]?.draft_body).not.toContain("!");
    expect(outputs[0]?.draft_body).toContain("6.7x");

    const firm = buildFallbackDraft({ client: clients[0]!, kind: "reengagement", tone: "firm" });
    expect(firm).not.toContain("!");
  });

  it("parses CSV and converts Google Sheets URLs", () => {
    const { headers, rows } = parseCsv('client,amount,due_at\n"Acme, Inc.","$4,500",2026-12-01');
    expect(headers).toEqual(["client", "amount", "due_at"]);
    expect(rows[0]).toEqual(["Acme, Inc.", "$4,500", "2026-12-01"]);
    expect(parseAmountToCents("$4,500.50")).toBe(450050);
    expect(normalizeIsoDate("2026-12-01")).toBe("2026-12-01");

    const sheet = toGoogleSheetCsvUrl("https://docs.google.com/spreadsheets/d/abc123XYZ/edit#gid=42");
    expect(sheet?.spreadsheetId).toBe("abc123XYZ");
    expect(toGoogleSheetCsvUrl("https://evil.example.com/sheet")).toBeNull();
  });

  it("returns booleans only from heuristic risk classifier", () => {
    const res = classifyRiskHeuristic("Q1 Budget Review", "Thinking of pausing work and winding down next month.");
    expect(res.mentions_budget).toBe(true);
    expect(res.mentions_pause).toBe(true);
    expect(res.mentions_winding_down).toBe(true);
    expect(Object.keys(res).sort()).toEqual([
      "mentions_budget",
      "mentions_pause",
      "mentions_winding_down",
      "tone_negative",
    ]);
  });

  it("redacts sensitive keys in structured logger", () => {
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    logger.info("test_event", {
      ok: true,
      access_token: "secret-tok",
      subject: "Confidential Subject",
      snippet: "Private body text",
    });
    expect(spy).toHaveBeenCalledTimes(1);
    const logged = String(spy.mock.calls[0]?.[0]);
    expect(logged).not.toContain("secret-tok");
    expect(logged).not.toContain("Confidential Subject");
    expect(logged).not.toContain("Private body text");
    expect(logged).toContain("[redacted]");
    spy.mockRestore();
  });
});
