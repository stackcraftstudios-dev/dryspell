// Supabase Edge Function: weekly-digest
// Checks users whose configured digest_day & digest_hour match the current hour in their timezone.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405 });
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const { data: profiles, error } = await supabase
    .from("profiles")
    .select("id, timezone, digest_day, digest_hour");

  if (error) {
    return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  }

  const now = new Date();
  const matched: string[] = [];

  for (const p of profiles ?? []) {
    try {
      const weekday = new Intl.DateTimeFormat("en-US", {
        weekday: "long",
        timeZone: p.timezone || "UTC",
      })
        .format(now)
        .toLowerCase();
      const hour = Number(
        new Intl.DateTimeFormat("en-US", {
          hour: "numeric",
          hour12: false,
          timeZone: p.timezone || "UTC",
        }).format(now)
      );

      if (weekday === p.digest_day && hour === p.digest_hour) {
        matched.push(p.id);
      }
    } catch {
      // Skip invalid timezone values safely
    }
  }

  return new Response(JSON.stringify({ matchedUsers: matched.length }), {
    headers: { "Content-Type": "application/json" },
  });
});
