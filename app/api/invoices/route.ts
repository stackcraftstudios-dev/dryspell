import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { isValidCsrfOrigin } from "@/lib/security/csrf";
import { scoreSingleClientInDb } from "@/lib/signals/service";

const CreateInvoiceSchema = z.object({
  client_id: z.string().uuid(),
  amount_cents: z.number().int().min(0),
  currency: z.string().trim().min(3).max(3).default("USD"),
  issued_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  due_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  paid_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

const MarkPaidSchema = z.object({
  id: z.string().uuid(),
  paid_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
});

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("invoices")
    .select("*, clients(name, primary_domain)")
    .eq("user_id", user.id)
    .order("due_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ invoices: data ?? [] });
}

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

  const parsed = CreateInvoiceSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid invoice", details: parsed.error.flatten() }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("invoices")
    .insert({
      user_id: user.id,
      client_id: parsed.data.client_id,
      amount_cents: parsed.data.amount_cents,
      currency: parsed.data.currency.toUpperCase(),
      issued_at: parsed.data.issued_at,
      due_at: parsed.data.due_at,
      paid_at: parsed.data.paid_at ?? null,
      source: "manual",
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  // Re-score affected client so S4 payment signal updates immediately
  const scored = process.env.SUPABASE_SERVICE_ROLE_KEY
    ? await scoreSingleClientInDb({
        userId: user.id,
        clientId: parsed.data.client_id,
        userEmail: user.email,
      })
    : null;

  return NextResponse.json({ invoice: data, score: scored?.result.score ?? null }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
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

  const parsed = MarkPaidSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update" }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("invoices")
    .update({ paid_at: parsed.data.paid_at })
    .eq("id", parsed.data.id)
    .eq("user_id", user.id)
    .select()
    .maybeSingle();

  if (error || !data) {
    return NextResponse.json({ error: error?.message ?? "Not found" }, { status: error ? 500 : 404 });
  }

  if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
    await scoreSingleClientInDb({
      userId: user.id,
      clientId: String(data.client_id),
      userEmail: user.email,
    });
  }

  return NextResponse.json({ invoice: data });
}
