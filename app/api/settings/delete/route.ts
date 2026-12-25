import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isValidCsrfOrigin } from "@/lib/security/csrf";

/**
 * GDPR-shaped hard deletion:
 * Removes Gmail tokens (crypto-shredded), integrations, clients, events, scores, drafts, invoices.
 * Records an anonymized audit log entry confirming deletion.
 */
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

  const admin = createAdminClient();
  const userId = user.id;

  // Hard delete across all user-owned tables
  await Promise.all([
    admin.from("gmail_integrations").delete().eq("user_id", userId),
    admin.from("drafts").delete().eq("user_id", userId),
    admin.from("health_scores").delete().eq("user_id", userId),
    admin.from("signal_events").delete().eq("user_id", userId),
    admin.from("processed_messages").delete().eq("user_id", userId),
    admin.from("thread_stats").delete().eq("user_id", userId),
    admin.from("contacts").delete().eq("user_id", userId),
    admin.from("invoices").delete().eq("user_id", userId),
    admin.from("client_suggestions").delete().eq("user_id", userId),
    admin.from("clients").delete().eq("user_id", userId),
  ]);

  await admin.from("audit_log").insert({
    user_id: null,
    action: "gdpr_delete_all_data",
    metadata: { deletedAt: new Date().toISOString() },
  });

  await supabase.auth.signOut();

  return NextResponse.json({ deleted: true });
}
