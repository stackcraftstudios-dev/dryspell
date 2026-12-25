import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { scoreAllUserClients } from "@/lib/signals/service";

export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("authorization");

  if (!secret || authHeader !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const { data: integrations } = await admin
    .from("gmail_integrations")
    .select("user_id, gmail_address")
    .eq("status", "connected");

  const summaries = [];
  for (const row of integrations ?? []) {
    const res = await scoreAllUserClients(String(row.user_id), String(row.gmail_address));
    summaries.push({ userId: row.user_id, scoredCount: res.scoredCount, alertsSent: res.alertsSent });
  }

  return NextResponse.json({ runs: summaries });
}
