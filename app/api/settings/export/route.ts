import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const format = request.nextUrl.searchParams.get("format") === "csv" ? "csv" : "json";

  const [profile, clients, contacts, signalEvents, invoices, healthScores, drafts, auditLog] =
    await Promise.all([
      supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
      supabase.from("clients").select("*").eq("user_id", user.id),
      supabase.from("contacts").select("*").eq("user_id", user.id),
      supabase.from("signal_events").select("*").eq("user_id", user.id),
      supabase.from("invoices").select("*").eq("user_id", user.id),
      supabase.from("health_scores").select("*").eq("user_id", user.id),
      supabase.from("drafts").select("*").eq("user_id", user.id),
      supabase.from("audit_log").select("*").eq("user_id", user.id),
    ]);

  await supabase.from("audit_log").insert({
    user_id: user.id,
    action: "data_export",
    metadata: { format },
  });

  if (format === "csv") {
    const header = "id,name,primary_domain,status,health_score,rag,slipping,last_inbound_at";
    const rows = (clients.data ?? []).map((c) =>
      [
        c.id,
        `"${String(c.name).replace(/"/g, '""')}"`,
        c.primary_domain,
        c.status,
        c.health_score ?? "",
        c.rag ?? "",
        c.slipping,
        c.last_inbound_at ?? "",
      ].join(",")
    );
    return new NextResponse([header, ...rows].join("\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="dryspell-clients-export.csv"',
      },
    });
  }

  const payload = {
    exported_at: new Date().toISOString(),
    profile: profile.data,
    clients: clients.data ?? [],
    contacts: contacts.data ?? [],
    signal_events: signalEvents.data ?? [],
    invoices: invoices.data ?? [],
    health_scores: healthScores.data ?? [],
    drafts: drafts.data ?? [],
    audit_log: auditLog.data ?? [],
  };

  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="dryspell-export.json"',
    },
  });
}
