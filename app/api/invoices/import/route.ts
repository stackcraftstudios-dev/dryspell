import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { isValidCsrfOrigin } from "@/lib/security/csrf";
import { checkRateLimit } from "@/lib/security/rate-limit";
import {
  normalizeIsoDate,
  parseAmountToCents,
  parseCsv,
  toGoogleSheetCsvUrl,
} from "@/lib/invoices/csv";
import { scoreSingleClientInDb } from "@/lib/signals/service";

const ImportSchema = z.object({
  sheetUrl: z.string().trim().optional(),
  csvText: z.string().optional(),
  sourceRefPrefix: z.string().trim().max(80).default("sheet"),
  columnMap: z.object({
    client: z.string().min(1),
    amount: z.string().min(1),
    issued_at: z.string().optional(),
    due_at: z.string().min(1),
    paid_at: z.string().optional(),
    currency: z.string().optional(),
  }),
});

export async function POST(request: NextRequest) {
  if (!isValidCsrfOrigin(request)) {
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rl = await checkRateLimit(`invoice_import:${user.id}`, 10, 300);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const parsed = ImportSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid import request", details: parsed.error.flatten() }, { status: 400 });
  }

  let csvRaw = parsed.data.csvText ?? "";
  let sheetId = parsed.data.sourceRefPrefix;

  if (!csvRaw && parsed.data.sheetUrl) {
    const converted = toGoogleSheetCsvUrl(parsed.data.sheetUrl);
    if (!converted) {
      return NextResponse.json(
        { error: "Please provide a valid Google Sheets URL or paste CSV data." },
        { status: 400 }
      );
    }
    sheetId = converted.spreadsheetId;
    try {
      const res = await fetch(converted.csvUrl, { cache: "no-store" });
      if (!res.ok) {
        return NextResponse.json(
          { error: "Could not fetch the Google Sheet. Ensure it is shared as link-viewable or paste CSV rows." },
          { status: 400 }
        );
      }
      csvRaw = await res.text();
    } catch {
      return NextResponse.json(
        { error: "Unable to reach Google Sheets right now. Try uploading or pasting CSV directly." },
        { status: 502 }
      );
    }
  }

  if (!csvRaw.trim()) {
    return NextResponse.json({ error: "No CSV rows provided" }, { status: 400 });
  }

  const { headers, rows } = parseCsv(csvRaw);
  const idx = (colName?: string) =>
    colName ? headers.findIndex((h) => h.toLowerCase() === colName.toLowerCase()) : -1;

  const clientIdx = idx(parsed.data.columnMap.client);
  const amountIdx = idx(parsed.data.columnMap.amount);
  const dueIdx = idx(parsed.data.columnMap.due_at);
  const issuedIdx = idx(parsed.data.columnMap.issued_at);
  const paidIdx = idx(parsed.data.columnMap.paid_at);
  const currencyIdx = idx(parsed.data.columnMap.currency);

  if (clientIdx === -1 || amountIdx === -1 || dueIdx === -1) {
    return NextResponse.json(
      { error: "Mapped client, amount, or due date column was not found in CSV headers." },
      { status: 400 }
    );
  }

  const { data: clients } = await supabase
    .from("clients")
    .select("id, name, primary_domain")
    .eq("user_id", user.id);

  const clientLookup = (value: string): string | null => {
    const v = value.trim().toLowerCase();
    for (const c of clients ?? []) {
      if (
        String(c.name).toLowerCase() === v ||
        String(c.primary_domain).toLowerCase() === v ||
        v.includes(String(c.primary_domain).toLowerCase())
      ) {
        return String(c.id);
      }
    }
    return null;
  };

  let importedCount = 0;
  let skippedCount = 0;
  const affectedClientIds = new Set<string>();

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;

    const clientVal = row[clientIdx] ?? "";
    const clientId = clientLookup(clientVal);
    const amountCents = parseAmountToCents(row[amountIdx] ?? "");
    const dueAt = normalizeIsoDate(row[dueIdx] ?? "");
    const issuedAt = (issuedIdx >= 0 ? normalizeIsoDate(row[issuedIdx] ?? "") : null) ?? dueAt;
    const paidAt = paidIdx >= 0 ? normalizeIsoDate(row[paidIdx] ?? "") : null;
    const currency = (currencyIdx >= 0 ? row[currencyIdx] : null)?.trim().toUpperCase() || "USD";

    if (!clientId || amountCents === null || !dueAt || !issuedAt) {
      skippedCount += 1;
      continue;
    }

    const externalRowRef = `${sheetId}:row:${i + 2}`;
    const { error } = await supabase.from("invoices").upsert(
      {
        user_id: user.id,
        client_id: clientId,
        amount_cents: amountCents,
        currency,
        issued_at: issuedAt,
        due_at: dueAt,
        paid_at: paidAt,
        source: "sheets",
        external_row_ref: externalRowRef,
      },
      { onConflict: "user_id,external_row_ref" }
    );

    if (error) {
      skippedCount += 1;
      continue;
    }
    importedCount += 1;
    affectedClientIds.add(clientId);
  }

  // Re-score affected clients immediately so S4 changes scores right away
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
    for (const cid of affectedClientIds) {
      await scoreSingleClientInDb({
        userId: user.id,
        clientId: cid,
        userEmail: user.email,
      });
    }
  }

  await supabase.from("audit_log").insert({
    user_id: user.id,
    action: "invoices_import_sheets",
    metadata: { importedCount, skippedCount, affectedClients: affectedClientIds.size },
  });

  return NextResponse.json({
    importedCount,
    skippedCount,
    rescoredClients: affectedClientIds.size,
  });
}
