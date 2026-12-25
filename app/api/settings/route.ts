import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { isValidCsrfOrigin } from "@/lib/security/csrf";

const UpdateSettingsSchema = z.object({
  full_name: z.string().trim().max(120).optional(),
  timezone: z.string().trim().min(1).max(60).optional(),
  digest_day: z
    .enum(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"])
    .optional(),
  digest_hour: z.number().int().min(0).max(23).optional(),
  llm_consent: z.boolean().optional(),
  content_analysis_enabled: z.boolean().optional(),
  signal_weights: z
    .object({
      reply_latency: z.number().min(0).max(100),
      champion_loss: z.number().min(0).max(100),
      engagement_drop: z.number().min(0).max(100),
      payment_delay: z.number().min(0).max(100),
      risk_language: z.number().min(0).max(100),
    })
    .optional(),
});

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

  const parsed = UpdateSettingsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid settings", details: parsed.error.flatten() }, { status: 400 });
  }

  const updates: Record<string, unknown> = { ...parsed.data };

  // Auto-normalize weights so they sum to 100
  if (parsed.data.signal_weights) {
    const w = parsed.data.signal_weights;
    const total =
      w.reply_latency + w.champion_loss + w.engagement_drop + w.payment_delay + w.risk_language;
    if (total > 0 && Math.abs(total - 100) > 0.01) {
      const normalized = {
        reply_latency: Math.round((w.reply_latency / total) * 100),
        champion_loss: Math.round((w.champion_loss / total) * 100),
        engagement_drop: Math.round((w.engagement_drop / total) * 100),
        payment_delay: Math.round((w.payment_delay / total) * 100),
        risk_language: 0,
      };
      normalized.risk_language =
        100 -
        (normalized.reply_latency +
          normalized.champion_loss +
          normalized.engagement_drop +
          normalized.payment_delay);
      updates.signal_weights = normalized;
    }
  }

  const { data, error } = await supabase
    .from("profiles")
    .update(updates)
    .eq("id", user.id)
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  await supabase.from("audit_log").insert({
    user_id: user.id,
    action: "settings_updated",
    metadata: { keys: Object.keys(parsed.data) },
  });

  return NextResponse.json({ profile: data });
}
