import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isValidCsrfOrigin } from "@/lib/security/csrf";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { generateWeeklyDigestCopy, type ClientDigestContext } from "@/lib/llm/drafts";
import { buildWeeklyDigestEmail } from "@/lib/email/templates";
import { sendEmail } from "@/lib/email/resend";
import type { SignalEvidence, SignalType } from "@/lib/types/database";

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

  const rl = await checkRateLimit(`digest_run:${user.id}`, 5, 300);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Too many digest runs" }, { status: 429 });
  }

  const [{ data: profile }, { data: clients }] = await Promise.all([
    supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
    supabase
      .from("clients")
      .select("*")
      .eq("user_id", user.id)
      .eq("status", "active")
      .order("health_score", { ascending: true, nullsFirst: false }),
  ]);

  const contexts: ClientDigestContext[] = [];
  for (const c of clients ?? []) {
    const { data: evs } = await supabase
      .from("signal_events")
      .select("signal_type, severity, evidence")
      .eq("user_id", user.id)
      .eq("client_id", c.id)
      .order("detected_at", { ascending: false })
      .limit(3);

    contexts.push({
      id: String(c.id),
      name: String(c.name),
      primaryContactEmail: c.primary_contact_email ? String(c.primary_contact_email) : null,
      score: typeof c.health_score === "number" ? c.health_score : 75,
      rag: (c.rag ?? "green") as "green" | "yellow" | "red",
      drop14d: null,
      topEvidence: (evs ?? []).map((e) => ({
        signal_type: e.signal_type as SignalType,
        severity: String(e.severity),
        evidence: (e.evidence ?? {}) as SignalEvidence,
      })),
    });
  }

  const recipientName = profile?.full_name ? String(profile.full_name) : "there";
  const generated = await generateWeeklyDigestCopy(contexts, recipientName);

  // Store proposed drafts (never send automatically)
  for (const out of generated.clients) {
    if (out.draft_type === "none" || !out.draft_body.trim()) continue;
    await supabase.from("drafts").insert({
      user_id: user.id,
      client_id: out.id,
      kind: out.draft_type,
      tone: "friendly",
      body: out.draft_body,
      status: "proposed",
    });
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const email = buildWeeklyDigestEmail({
    recipientName,
    appUrl,
    clients: contexts,
    outputs: generated.clients,
    unsubscribeUrl: `${appUrl}/settings`,
  });

  const sendResult = user.email
    ? await sendEmail({ to: user.email, subject: email.subject, html: email.html })
    : { sent: false, providerId: null, previewOnly: true };

  await supabase.from("audit_log").insert({
    user_id: user.id,
    action: "weekly_digest_run",
    metadata: {
      clientCount: contexts.length,
      usedFallback: generated.usedFallback,
      emailSent: sendResult.sent,
      previewOnly: sendResult.previewOnly,
    },
  });

  return NextResponse.json({
    subject: email.subject,
    clientCount: contexts.length,
    usedFallback: generated.usedFallback,
    emailSent: sendResult.sent,
    previewOnly: sendResult.previewOnly,
    outputs: generated.clients,
  });
}
