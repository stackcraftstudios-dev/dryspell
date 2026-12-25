import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { formatCurrency, formatRelativeDays } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ScoreSparkline } from "@/components/clients/sparkline";
import { DraftCard } from "@/components/clients/draft-card";
import type {
  ClientRow,
  ContactRow,
  DraftRow,
  InvoiceRow,
  SignalEventRow,
} from "@/lib/types/database";

export const dynamic = "force-dynamic";

export default async function ClientDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: clientData } = await supabase
    .from("clients")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!clientData) notFound();
  const client = clientData as ClientRow;

  const [{ data: scores }, { data: events }, { data: contacts }, { data: invoices }, { data: drafts }] =
    await Promise.all([
      supabase
        .from("health_scores")
        .select("score, computed_at")
        .eq("client_id", id)
        .eq("user_id", user.id)
        .order("computed_at", { ascending: false })
        .limit(90),
      supabase
        .from("signal_events")
        .select("*")
        .eq("client_id", id)
        .eq("user_id", user.id)
        .order("detected_at", { ascending: false })
        .limit(30),
      supabase
        .from("contacts")
        .select("*")
        .eq("client_id", id)
        .eq("user_id", user.id)
        .order("inbound_count_90d", { ascending: false }),
      supabase
        .from("invoices")
        .select("*")
        .eq("client_id", id)
        .eq("user_id", user.id)
        .order("due_at", { ascending: false }),
      supabase
        .from("drafts")
        .select("*")
        .eq("client_id", id)
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(1),
    ]);

  const rag = client.rag ?? "green";
  const badgeVariant = rag === "red" ? "red" : rag === "yellow" ? "yellow" : "green";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link
            href="/board"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to board
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">{client.name}</h1>
            <Badge variant={badgeVariant} className="capitalize">
              {rag}
            </Badge>
            {client.slipping && <Badge variant="red">slipping</Badge>}
          </div>
          <p className="text-sm text-muted-foreground">
            {client.primary_domain} · Last inbound {formatRelativeDays(client.last_inbound_at)}
          </p>
        </div>

        <Card className="px-5 py-3 text-center">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Health score</p>
          <p className="text-3xl font-semibold tabular-nums">{client.health_score ?? "—"}</p>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <Card>
            <CardHeader>
              <CardTitle>90-day health trend</CardTitle>
              <CardDescription>
                Baseline reply time: {client.baseline_reply_hours ?? "—"}h · Baseline volume:{" "}
                {client.baseline_inbound_per_30d ?? "—"}/30d
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ScoreSparkline points={(scores ?? []) as Array<{ score: number; computed_at: string }>} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Evidence timeline</CardTitle>
              <CardDescription>
                Exact numbers and booleans recorded from email metadata. Message bodies are never
                stored.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {(events ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">No warning or alarm events yet.</p>
              ) : (
                ((events ?? []) as SignalEventRow[]).map((ev) => (
                  <div key={ev.id} className="rounded-md border border-border p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Badge
                          variant={
                            ev.severity === "alarm"
                              ? "red"
                              : ev.severity === "warn"
                              ? "yellow"
                              : "secondary"
                          }
                        >
                          {ev.severity}
                        </Badge>
                        <span className="text-sm font-medium capitalize">
                          {ev.signal_type.replace("_", " ")}
                        </span>
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {new Date(ev.detected_at).toLocaleDateString()}
                      </span>
                    </div>
                    <pre className="mt-2 overflow-x-auto rounded bg-secondary/70 p-2.5 font-mono text-xs text-foreground">
                      {JSON.stringify(ev.evidence, null, 2)}
                    </pre>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6 lg:col-span-5">
          <DraftCard
            clientId={client.id}
            initialDraft={((drafts ?? [])[0] as DraftRow | undefined) ?? null}
            defaultKind={rag === "red" ? "reengagement" : "checkin"}
          />

          <Card>
            <CardHeader>
              <CardTitle>Contact roster</CardTitle>
              <CardDescription>Primary champion is ranked by 90-day inbound count.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {(contacts ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">No contacts synced yet.</p>
              ) : (
                ((contacts ?? []) as ContactRow[]).map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">
                        {c.display_name ?? c.email}{" "}
                        {c.is_primary && <Badge variant="secondary">Primary</Badge>}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">{c.email}</p>
                    </div>
                    <div className="shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                      <div>{c.inbound_count_90d} in 90d</div>
                      <div>{formatRelativeDays(c.last_inbound_at)}</div>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>Invoices</CardTitle>
                <Link href="/invoices" className="text-xs text-muted-foreground underline">
                  Manage
                </Link>
              </div>
            </CardHeader>
            <CardContent>
              {(invoices ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No invoices tracked (S4 excluded and renormalized).
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-muted-foreground">
                        <th className="py-2 font-medium">Amount</th>
                        <th className="py-2 font-medium">Due</th>
                        <th className="py-2 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {((invoices ?? []) as InvoiceRow[]).map((inv) => (
                        <tr key={inv.id} className="border-b border-border/60 last:border-none">
                          <td className="py-2 tabular-nums">
                            {formatCurrency(inv.amount_cents, inv.currency)}
                          </td>
                          <td className="py-2 tabular-nums">{inv.due_at}</td>
                          <td className="py-2">
                            {inv.paid_at ? (
                              <Badge variant="green">Paid {inv.paid_at}</Badge>
                            ) : (
                              <Badge variant="yellow">Open</Badge>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
