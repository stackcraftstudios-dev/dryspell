import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { isValidCsrfOrigin } from "@/lib/security/csrf";

const UpdateDraftSchema = z.object({
  status: z.enum(["approved", "dismissed", "proposed"]),
  body: z.string().trim().min(1).max(2000).optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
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

  const { id } = await context.params;
  const parsed = UpdateDraftSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid draft update" }, { status: 400 });
  }

  const updateFields: Record<string, string> = { status: parsed.data.status };
  if (parsed.data.body) {
    updateFields.body = parsed.data.body;
  }

  const { data, error } = await supabase
    .from("drafts")
    .update(updateFields)
    .eq("id", id)
    .eq("user_id", user.id)
    .select()
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: "Draft not found" }, { status: 404 });
  }

  await supabase.from("audit_log").insert({
    user_id: user.id,
    action: `draft_${parsed.data.status}`,
    metadata: { draftId: id, clientId: data.client_id },
  });

  return NextResponse.json({ draft: data });
}
