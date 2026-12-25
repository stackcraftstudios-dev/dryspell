"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDownRight, ArrowUpRight, Plus, RefreshCw, Mail, CheckCircle2, X } from "lucide-react";
import type { ClientRow, ClientSuggestionRow, RagStatus, SignalEventRow } from "@/lib/types/database";
import { formatRelativeDays } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/form-controls";

export interface BoardClientItem extends ClientRow {
  topEvent?: SignalEventRow | null;
  trendDelta14d: number | null;
}

function evidenceChipLabel(event?: SignalEventRow | null): string | null {
  if (!event) return null;
  const ev = event.evidence;
  if (event.signal_type === "reply_latency") {
    if (typeof ev.ratio === "number") return `reply time ${ev.ratio}x slower`;
    if (typeof ev.unanswered_days === "number") return `unanswered ${Math.round(ev.unanswered_days)}d`;
  }
  if (event.signal_type === "champion_loss") {
    if (typeof ev.primary_silent_days === "number") return `champion silent ${ev.primary_silent_days}d`;
    if (typeof ev.new_cc_threads === "number") return `new CC on ${ev.new_cc_threads} threads`;
    return "champion changed";
  }
  if (event.signal_type === "engagement_drop") {
    if (typeof ev.ratio === "number") return `volume down ${Math.round((1 - ev.ratio) * 100)}%`;
    return "engagement dropped";
  }
  if (event.signal_type === "payment_delay") {
    if (typeof ev.max_overdue_days === "number") return `invoice ${ev.max_overdue_days}d overdue`;
    return "payment slowing";
  }
  if (event.signal_type === "risk_language") {
    if (ev.mentions_pause) return "pause mentioned";
    if (ev.mentions_winding_down) return "wind-down mentioned";
    if (ev.mentions_budget) return "budget mentioned";
    return "cautious tone";
  }
  return event.signal_type.replace("_", " ");
}

const COLUMN_META: Array<{
  rag: RagStatus;
  title: string;
  description: string;
  accentClass: string;
  badgeVariant: "red" | "yellow" | "green";
}> = [
  {
    rag: "red",
    title: "Red",
    description: "Score under 50 or escalated drop",
    accentClass: "border-t-red-600",
    badgeVariant: "red",
  },
  {
    rag: "yellow",
    title: "Yellow",
    description: "Score 50 to 74, watch closely",
    accentClass: "border-t-amber-500",
    badgeVariant: "yellow",
  },
  {
    rag: "green",
    title: "Green",
    description: "Score 75 or above, steady",
    accentClass: "border-t-emerald-600",
    badgeVariant: "green",
  },
];

export function ClientBoard({
  clients,
  suggestions,
  gmailConnected,
}: {
  clients: BoardClientItem[];
  suggestions: ClientSuggestionRow[];
  gmailConnected: boolean;
}) {
  const router = useRouter();
  const [showAddForm, setShowAddForm] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const [newDomain, setNewDomain] = React.useState("");
  const [newEmail, setNewEmail] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);

  async function handleAddClient(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setStatusMessage(null);
    const res = await fetch("/api/clients", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newName,
        primary_domain: newDomain,
        primary_contact_email: newEmail || null,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      setStatusMessage(err.error ?? "Could not add client.");
      return;
    }
    setNewName("");
    setNewDomain("");
    setNewEmail("");
    setShowAddForm(false);
    router.refresh();
  }

  async function handleSuggestion(id: string, action: "confirm" | "dismiss") {
    setBusy(true);
    await fetch("/api/clients/suggestions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action }),
    });
    setBusy(false);
    router.refresh();
  }

  async function handleRunDigest() {
    setBusy(true);
    setStatusMessage(null);
    const res = await fetch("/api/digest/run", { method: "POST" });
    setBusy(false);
    if (!res.ok) {
      setStatusMessage("Unable to run digest right now.");
      return;
    }
    const data = (await res.json()) as { previewOnly?: boolean; clientCount?: number };
    setStatusMessage(
      data.previewOnly
        ? `Digest generated for ${data.clientCount ?? 0} clients (Resend key not set, drafts saved to client pages).`
        : `Digest sent for ${data.clientCount ?? 0} clients and drafts saved.`
    );
    router.refresh();
  }

  if (clients.length === 0 && suggestions.length === 0) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Client Weather Board</h1>
            <p className="text-sm text-muted-foreground">
              Every Monday, active clients are grouped into Red, Yellow, and Green.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => setShowAddForm((v) => !v)}>
            <Plus className="h-4 w-4" />
            Add client manually
          </Button>
        </div>

        {showAddForm && (
          <Card>
            <CardContent className="p-5">
              <form onSubmit={handleAddClient} className="grid gap-3 sm:grid-cols-4">
                <div>
                  <Label htmlFor="cname">Client name</Label>
                  <Input
                    id="cname"
                    required
                    placeholder="Acme Corp"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="cdomain">Primary domain</Label>
                  <Input
                    id="cdomain"
                    required
                    placeholder="acme.com"
                    value={newDomain}
                    onChange={(e) => setNewDomain(e.target.value)}
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="cemail">Primary contact (optional)</Label>
                  <Input
                    id="cemail"
                    type="email"
                    placeholder="pat@acme.com"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    className="mt-1"
                  />
                </div>
                <div className="flex items-end">
                  <Button type="submit" disabled={busy} className="w-full">
                    Save client
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        <Card className="border-dashed">
          <CardHeader>
            <CardTitle>60-second setup checklist</CardTitle>
            <CardDescription>
              Follow these steps to see your first client weather report.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-start justify-between gap-4 rounded-md border border-border p-4">
              <div className="flex items-start gap-3">
                <CheckCircle2
                  className={
                    gmailConnected ? "mt-0.5 h-5 w-5 text-emerald-700" : "mt-0.5 h-5 w-5 text-stone-300"
                  }
                />
                <div>
                  <p className="text-sm font-medium">1. Connect Gmail (read-only metadata)</p>
                  <p className="text-xs text-muted-foreground">
                    We read timestamps and domains only. Message bodies are never stored.
                  </p>
                </div>
              </div>
              <Link
                href="/inbox-connect"
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-stone-800"
              >
                <Mail className="h-3.5 w-3.5" />
                {gmailConnected ? "Manage" : "Connect"}
              </Link>
            </div>
            <div className="flex items-start gap-3 rounded-md border border-border p-4">
              <CheckCircle2 className="mt-0.5 h-5 w-5 text-stone-300" />
              <div>
                <p className="text-sm font-medium">2. Confirm detected client domains</p>
                <p className="text-xs text-muted-foreground">
                  Domains seen in 2 or more emails over 30 days appear here for your approval.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3 rounded-md border border-border p-4">
              <CheckCircle2 className="mt-0.5 h-5 w-5 text-stone-300" />
              <div>
                <p className="text-sm font-medium">3. Optionally add invoices</p>
                <p className="text-xs text-muted-foreground">
                  Import a Google Sheet or add manual invoices to include payment timing in scores.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Client Weather Board</h1>
          <p className="text-sm text-muted-foreground">
            Sorted by risk. Every score links to its underlying numbers.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setShowAddForm((v) => !v)}>
            <Plus className="h-4 w-4" />
            Add client
          </Button>
          <Button size="sm" onClick={handleRunDigest} disabled={busy || clients.length === 0}>
            <RefreshCw className="h-4 w-4" />
            Run weekly digest
          </Button>
        </div>
      </div>

      {statusMessage && (
        <p className="rounded-md border border-border bg-card px-4 py-2.5 text-sm text-foreground">
          {statusMessage}
        </p>
      )}

      {showAddForm && (
        <Card>
          <CardContent className="p-5">
            <form onSubmit={handleAddClient} className="grid gap-3 sm:grid-cols-4">
              <div>
                <Label htmlFor="cname2">Client name</Label>
                <Input
                  id="cname2"
                  required
                  placeholder="Acme Corp"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="mt-1"
                />
              </div>
              <div>
                <Label htmlFor="cdomain2">Primary domain</Label>
                <Input
                  id="cdomain2"
                  required
                  placeholder="acme.com"
                  value={newDomain}
                  onChange={(e) => setNewDomain(e.target.value)}
                  className="mt-1"
                />
              </div>
              <div>
                <Label htmlFor="cemail2">Primary contact</Label>
                <Input
                  id="cemail2"
                  type="email"
                  placeholder="pat@acme.com"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="mt-1"
                />
              </div>
              <div className="flex items-end">
                <Button type="submit" disabled={busy} className="w-full">
                  Save client
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {suggestions.length > 0 && (
        <Card className="border-amber-200 bg-amber-50/40">
          <CardContent className="p-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-amber-900">
              Pending client suggestions ({suggestions.length})
            </p>
            <div className="space-y-2">
              {suggestions.map((s) => (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-card px-3 py-2"
                >
                  <div className="text-sm">
                    <span className="font-medium">{s.domain}</span>
                    <span className="ml-2 text-xs text-muted-foreground">
                      {s.message_count_30d} emails in 30d
                      {s.sample_contact_email ? ` · ${s.sample_contact_email}` : ""}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() => handleSuggestion(s.id, "confirm")}
                    >
                      Track client
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      aria-label={`Dismiss ${s.domain}`}
                      onClick={() => handleSuggestion(s.id, "dismiss")}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-5 md:grid-cols-3">
        {COLUMN_META.map((col) => {
          const items = clients
            .filter((c) => (c.rag ?? "green") === col.rag)
            .sort((a, b) => (a.health_score ?? 100) - (b.health_score ?? 100));

          return (
            <section
              key={col.rag}
              aria-label={`${col.title} clients column`}
              className={`rounded-lg border border-t-4 border-border bg-card/60 p-4 ${col.accentClass}`}
            >
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold">{col.title}</h2>
                  <p className="text-xs text-muted-foreground">{col.description}</p>
                </div>
                <Badge variant={col.badgeVariant} className="tabular-nums">
                  {items.length}
                </Badge>
              </div>

              <div className="space-y-3">
                {items.length === 0 ? (
                  <p className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                    No clients in {col.title.toLowerCase()}.
                  </p>
                ) : (
                  items.map((client) => {
                    const chip = evidenceChipLabel(client.topEvent);
                    const delta = client.trendDelta14d;
                    return (
                      <Link
                        key={client.id}
                        href={`/clients/${client.id}`}
                        className="block rounded-md border border-border bg-card p-3.5 transition-shadow hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-foreground">
                              {client.name}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {client.primary_domain}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <span className="text-sm font-semibold tabular-nums">
                              {client.health_score ?? "—"}
                            </span>
                            {delta !== null && delta !== 0 && (
                              <span
                                aria-label={
                                  delta > 0 ? `Up ${delta} points in 14 days` : `Down ${Math.abs(delta)} points in 14 days`
                                }
                                className={
                                  delta > 0
                                    ? "inline-flex items-center text-xs text-emerald-700"
                                    : "inline-flex items-center text-xs text-red-700"
                                }
                              >
                                {delta > 0 ? (
                                  <ArrowUpRight className="h-3.5 w-3.5" />
                                ) : (
                                  <ArrowDownRight className="h-3.5 w-3.5" />
                                )}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-1.5">
                          {chip && (
                            <span className="rounded bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground">
                              {chip}
                            </span>
                          )}
                          {client.slipping && (
                            <span className="rounded bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-800">
                              slipping
                            </span>
                          )}
                        </div>

                        <p className="mt-2.5 text-[11px] text-muted-foreground">
                          Last inbound: {formatRelativeDays(client.last_inbound_at)}
                        </p>
                      </Link>
                    );
                  })
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
