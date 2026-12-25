import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { isValidCsrfOrigin } from "@/lib/security/csrf";
import { checkRateLimit } from "@/lib/security/rate-limit";

const ActionSchema = z.object({
  id: z.string().uuid(),
  action: z.enum(["confirm", "dismiss"]),
  clientName: z.string().trim().min(1).max(120).optional(),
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

  const rl = await checkRateLimit(`suggestions:${user.id}`, 40, 60);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const parsed = ActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const { data: suggestion, error: findErr } = await supabase
    .from("client_suggestions")
    .select("*")
    .eq("id", parsed.data.id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (findErr || !suggestion) {
    return NextResponse.json({ error: "Suggestion not found" }, { status: 404 });
  }

  if (parsed.data.action === "dismiss") {
    await supabase
      .from("client_suggestions")
      .update({ status: "dismissed" })
      .eq("id", suggestion.id)
      .eq("user_id", user.id);
    return NextResponse.json({ status: "dismissed" });
  }

  const defaultName =
    parsed.data.clientName ??
    String(suggestion.domain)
      .split(".")[0]
      ?.replace(/[-_]/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase()) ??
    String(suggestion.domain);

  const { data: client, error: createErr } = await supabase
    .from("clients")
    .upsert(
      {
        user_id: user.id,
        name: defaultName,
        primary_domain: String(suggestion.domain),
        primary_contact_email: suggestion.sample_contact_email ?? null,
        status: "active",
      },
      { onConflict: "user_id,primary_domain" }
    )
    .select()
    .single();

  if (createErr) {
    return NextResponse.json({ error: createErr.message }, { status: 400 });
  }

  await supabase
    .from("client_suggestions")
    .update({ status: "confirmed" })
    .eq("id", suggestion.id)
    .eq("user_id", user.id);

  return NextResponse.json({ status: "confirmed", client });
}
