// Supabase Edge Function: draft-email
// Never sends email. Returns human-approved draft generation instructions.

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405 });
  }

  return new Response(
    JSON.stringify({
      status: "ok",
      message: "Draft generation is handled server-side via /api/drafts/generate. No emails are ever sent automatically.",
    }),
    { headers: { "Content-Type": "application/json" } }
  );
});
