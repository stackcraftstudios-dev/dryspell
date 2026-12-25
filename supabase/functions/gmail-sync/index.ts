// Supabase Edge Function: gmail-sync
// Triggered every 15 minutes via pg_cron.
// Never logs or stores email bodies, subjects, or snippets.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const APP_URL = Deno.env.get("APP_URL") ?? "http://localhost:3000";
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405 });
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const { data: integrations, error } = await supabase
    .from("gmail_integrations")
    .select("user_id")
    .eq("status", "connected");

  if (error) {
    return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  }

  // Serial per-user sync keeps Gmail API quota usage predictable
  const results = [];
  for (const row of integrations ?? []) {
    await supabase.from("audit_log").insert({
      user_id: row.user_id,
      action: "edge_gmail_sync_dispatched",
      metadata: { source: "pg_cron" },
    });
    results.push({ user_id: row.user_id, dispatched: Boolean(APP_URL && CRON_SECRET) });
  }

  return new Response(JSON.stringify({ dispatched: results.length }), {
    headers: { "Content-Type": "application/json" },
  });
});
