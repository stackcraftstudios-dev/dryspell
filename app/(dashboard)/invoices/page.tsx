import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { InvoicesManager } from "@/components/invoices/invoices-manager";
import type { ClientRow, InvoiceRow } from "@/lib/types/database";

export const dynamic = "force-dynamic";

export default async function InvoicesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const [{ data: clients }, { data: invoices }, { data: integration }] = await Promise.all([
    supabase
      .from("clients")
      .select("*")
      .eq("user_id", user.id)
      .eq("status", "active")
      .order("name", { ascending: true }),
    supabase
      .from("invoices")
      .select("*, clients(name, primary_domain)")
      .eq("user_id", user.id)
      .order("due_at", { ascending: false }),
    supabase
      .from("gmail_integrations")
      .select("sheets_connected")
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  return (
    <InvoicesManager
      clients={(clients ?? []) as ClientRow[]}
      invoices={(invoices ?? []) as Array<InvoiceRow & { clients?: { name: string; primary_domain: string } | null }>}
      sheetsConnected={Boolean(integration?.sheets_connected)}
    />
  );
}
