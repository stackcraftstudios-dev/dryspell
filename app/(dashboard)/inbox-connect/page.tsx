import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isGoogleOAuthConfigured } from "@/lib/gmail/oauth";
import { ConnectPanel } from "@/components/inbox/connect-panel";
import type { GmailIntegrationPublicRow } from "@/lib/types/database";

export const dynamic = "force-dynamic";

export default async function InboxConnectPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; connected?: string }>;
}) {
  const params = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const [{ data: integration }, { data: profile }] = await Promise.all([
    supabase
      .from("gmail_integrations")
      .select(
        "id, user_id, gmail_address, token_expires_at, sync_cursor, last_synced_at, status, scopes, daily_sync_count, daily_sync_reset_at, sheets_connected, last_error_code, created_at, updated_at"
      )
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("profiles")
      .select("content_analysis_enabled")
      .eq("id", user.id)
      .maybeSingle(),
  ]);

  return (
    <ConnectPanel
      integration={(integration as GmailIntegrationPublicRow | null) ?? null}
      oauthConfigured={isGoogleOAuthConfigured()}
      queryError={params.error}
      justConnected={params.connected === "1"}
      contentAnalysisEnabled={profile?.content_analysis_enabled ?? true}
    />
  );
}
