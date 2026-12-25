import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { SettingsForm } from "@/components/settings/settings-form";
import { DEFAULT_SIGNAL_WEIGHTS, type ProfileRow } from "@/lib/types/database";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  const profile: ProfileRow = (data as ProfileRow | null) ?? {
    id: user.id,
    full_name: user.email?.split("@")[0] ?? "",
    timezone: "UTC",
    digest_day: "monday",
    digest_hour: 8,
    signal_weights: DEFAULT_SIGNAL_WEIGHTS,
    llm_consent: true,
    content_analysis_enabled: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  return <SettingsForm profile={profile} />;
}
