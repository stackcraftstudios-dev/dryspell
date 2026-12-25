import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ClientBoard, type BoardClientItem } from "@/components/board/client-board";
import type { ClientRow, ClientSuggestionRow, SignalEventRow } from "@/lib/types/database";

export const dynamic = "force-dynamic";

export default async function BoardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const [{ data: clients }, { data: events }, { data: suggestions }, { data: integration }, { data: scores }] =
    await Promise.all([
      supabase
        .from("clients")
        .select("*")
        .eq("user_id", user.id)
        .eq("status", "active")
        .order("health_score", { ascending: true, nullsFirst: false }),
      supabase
        .from("signal_events")
        .select("*")
        .eq("user_id", user.id)
        .order("detected_at", { ascending: false })
        .limit(100),
      supabase
        .from("client_suggestions")
        .select("*")
        .eq("user_id", user.id)
        .eq("status", "pending")
        .order("message_count_30d", { ascending: false }),
      supabase
        .from("gmail_integrations")
        .select("id, status")
        .eq("user_id", user.id)
        .maybeSingle(),
      supabase
        .from("health_scores")
        .select("client_id, score, computed_at")
        .eq("user_id", user.id)
        .order("computed_at", { ascending: false })
        .limit(200),
    ]);

  const topEventByClient = new Map<string, SignalEventRow>();
  for (const ev of (events ?? []) as SignalEventRow[]) {
    if (!topEventByClient.has(ev.client_id)) {
      topEventByClient.set(ev.client_id, ev);
    }
  }

  const d14Ms = Date.now() - 14 * 24 * 60 * 60 * 1000;
  const oldScoreByClient = new Map<string, number>();
  for (const row of scores ?? []) {
    const ms = new Date(String(row.computed_at)).getTime();
    if (ms <= d14Ms && !oldScoreByClient.has(String(row.client_id))) {
      oldScoreByClient.set(String(row.client_id), Number(row.score));
    }
  }

  const items: BoardClientItem[] = ((clients ?? []) as ClientRow[]).map((client) => {
    const oldScore = oldScoreByClient.get(client.id);
    const delta =
      oldScore !== undefined && typeof client.health_score === "number"
        ? client.health_score - oldScore
        : null;
    return {
      ...client,
      topEvent: topEventByClient.get(client.id) ?? null,
      trendDelta14d: delta,
    };
  });

  return (
    <ClientBoard
      clients={items}
      suggestions={(suggestions ?? []) as ClientSuggestionRow[]}
      gmailConnected={integration?.status === "connected"}
    />
  );
}
