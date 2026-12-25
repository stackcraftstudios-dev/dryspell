// Supabase Edge Function: score-clients
// Scheduled daily at 06:00 UTC via pg_cron.
// Calls the secured server-side scoring endpoint with CRON_SECRET.

const APP_URL = Deno.env.get("APP_URL") ?? "http://localhost:3000";
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405 });
  }

  if (!CRON_SECRET) {
    return new Response(JSON.stringify({ error: "CRON_SECRET not set" }), { status: 500 });
  }

  const res = await fetch(`${APP_URL}/api/cron/score-clients`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${CRON_SECRET}`,
      "Content-Type": "application/json",
    },
  });

  const text = await res.text();
  return new Response(text, {
    status: res.status,
    headers: { "Content-Type": "application/json" },
  });
});
