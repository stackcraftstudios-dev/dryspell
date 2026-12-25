import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isValidCsrfOrigin } from "@/lib/security/csrf";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { syncUserGmail } from "@/lib/gmail/sync-service";
import { scoreAllUserClients } from "@/lib/signals/service";

export async function POST(request: NextRequest) {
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

  const rl = await checkRateLimit(`gmail_sync:${user.id}`, 10, 300);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Too many sync requests" }, { status: 429 });
  }

  const syncResult = await syncUserGmail(user.id);
  const scoreSummary =
    syncResult.status === "completed" ? await scoreAllUserClients(user.id, user.email) : null;

  return NextResponse.json({
    sync: syncResult,
    scoring: scoreSummary,
  });
}
