import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { isValidCsrfOrigin } from "@/lib/security/csrf";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { generateSingleDraft } from "@/lib/llm/drafts";
import type { SignalEvidence, SignalType } from "@/lib/types/database";

const GenerateSchema = z.object({
  clientId: z.string().uuid(),
  tone: z.enum(["friendly", "firm", "short"]).default("friendly"),
  kind: z.enum(["reengagement", "checkin"]).default("reengagement"),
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

  const rl = await checkRateLimit(`draft_gen:${user.id}`, 20, 60);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const parsed = GenerateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const [{ data: client }, { data: events }, { data: profile }] = await Promise.all([
    supabase
      .from("clients")
      .select("*")
      .eq("id", parsed.data.clientId)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("signal_events")
      .select("signal_type, severity, evidence")
      .eq("client_id", parsed.data.clientId)
      .eq("user_id", user.id)
      .order("detected_at", { ascending: false })
      .limit(3),
    supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
  ]);

  if (!client) {
    return NextResponse.json({ error: "Client not found" }, { status: 404 });
  }

  const topEvidence = (events ?? []).map((e) => ({
    signal_type: e.signal_type as SignalType,
    severity: String(e.severity),
    evidence: (e.evidence ?? {}) as SignalEvidence,
  }));

  const generated = await generateSingleDraft({
    client: {
      id: String(client.id),
      name: String(client.name),
      primaryContactEmail: client.primary_contact_email ? String(client.primary_contact_email) : null,
      score: typeof client.health_score === "number" ? client.health_score : 75,
      rag: (client.rag ?? "yellow") as "green" | "yellow" | "red",
      drop14d: null,
      topEvidence,
    },
    kind: parsed.data.kind,
    tone: parsed.data.tone,
    senderName: profile?.full_name ? String(profile.full_name) : undefined,
  });

  const { data: saved, error } = await supabase
    .from("drafts")
    .insert({
      user_id: user.id,
      client_id: client.id,
      kind: parsed.data.kind,
      tone: parsed.data.tone,
      body: generated.body,
      signal_type: topEvidence[0]?.signal_type ?? null,
      status: "proposed",
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  await supabase.from("audit_log").insert({
    user_id: user.id,
    action: "draft_generated",
    metadata: { clientId: client.id, tone: parsed.data.tone, usedFallback: generated.usedFallback },
  });

  return NextResponse.json({ draft: saved, usedFallback: generated.usedFallback }, { status: 201 });
}
