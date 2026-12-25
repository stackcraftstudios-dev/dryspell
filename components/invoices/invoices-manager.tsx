"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { FileSpreadsheet, Plus } from "lucide-react";
import type { ClientRow, InvoiceRow } from "@/lib/types/database";
import { formatCurrency } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";

interface InvoiceWithClient extends InvoiceRow {
  clients?: { name: string; primary_domain: string } | null;
}

export function InvoicesManager({
  clients,
  invoices,
  sheetsConnected,
}: {
  clients: ClientRow[];
  invoices: InvoiceWithClient[];
  sheetsConnected: boolean;
}) {
  const router = useRouter();
  const [clientId, setClientId] = React.useState(clients[0]?.id ?? "");
  const [amount, setAmount] = React.useState("2500");
  const [issuedAt, setIssuedAt] = React.useState(new Date().toISOString().slice(0, 10));
  const [dueAt, setDueAt] = React.useState(new Date().toISOString().slice(0, 10));
  const [paidAt, setPaidAt] = React.useState("");

  const [sheetUrl, setSheetUrl] = React.useState("");
  const [csvText, setCsvText] = React.useState("");
  const [colClient, setColClient] = React.useState("client");
  const [colAmount, setColAmount] = React.useState("amount");
  const [colIssued, setColIssued] = React.useState("issued_at");
  const [colDue, setColDue] = React.useState("due_at");
  const [colPaid, setColPaid] = React.useState("paid_at");

  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);

  async function handleAddInvoice(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!clientId) return;
    setBusy(true);
    setNotice(null);
    const amountCents = Math.round(Number.parseFloat(amount || "0") * 100);
    const res = await fetch("/api/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: clientId,
        amount_cents: amountCents,
        currency: "USD",
        issued_at: issuedAt,
        due_at: dueAt,
        paid_at: paidAt || null,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      setNotice("Could not save invoice.");
      return;
    }
    setNotice("Invoice saved and client score refreshed.");
    router.refresh();
  }

  async function handleMarkPaid(id: string) {
    setBusy(true);
    await fetch("/api/invoices", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, paid_at: new Date().toISOString().slice(0, 10) }),
    });
    setBusy(false);
    router.refresh();
  }

  async function handleImport(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    const res = await fetch("/api/invoices/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sheetUrl: sheetUrl || undefined,
        csvText: csvText || undefined,
        columnMap: {
          client: colClient,
          amount: colAmount,
          issued_at: colIssued || undefined,
          due_at: colDue,
          paid_at: colPaid || undefined,
        },
      }),
    });
    setBusy(false);
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      importedCount?: number;
      skippedCount?: number;
      rescoredClients?: number;
    };
    if (!res.ok) {
      setNotice(data.error ?? "Import failed.");
      return;
    }
    setNotice(
      `Imported ${data.importedCount ?? 0} rows (${data.skippedCount ?? 0} skipped) and re-scored ${data.rescoredClients ?? 0} clients.`
    );
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Invoices</h1>
        <p className="text-sm text-muted-foreground">
          Track issued, due, and paid dates to feed payment behavior (S4) into client scores.
        </p>
      </div>

      {notice && (
        <p className="rounded-md border border-border bg-card px-4 py-2.5 text-sm">{notice}</p>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Plus className="h-4 w-4" />
              Add manual invoice
            </CardTitle>
          </CardHeader>
          <CardContent>
            {clients.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Add at least one active client on the Board first.
              </p>
            ) : (
              <form onSubmit={handleAddInvoice} className="space-y-3">
                <div>
                  <Label htmlFor="inv-client">Client</Label>
                  <Select
                    id="inv-client"
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    className="mt-1"
                  >
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.primary_domain})
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label htmlFor="inv-amount">Amount (USD)</Label>
                    <Input
                      id="inv-amount"
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <Label htmlFor="inv-issued">Issued date</Label>
                    <Input
                      id="inv-issued"
                      type="date"
                      required
                      value={issuedAt}
                      onChange={(e) => setIssuedAt(e.target.value)}
                      className="mt-1"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label htmlFor="inv-due">Due date</Label>
                    <Input
                      id="inv-due"
                      type="date"
                      required
                      value={dueAt}
                      onChange={(e) => setDueAt(e.target.value)}
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <Label htmlFor="inv-paid">Paid date (optional)</Label>
                    <Input
                      id="inv-paid"
                      type="date"
                      value={paidAt}
                      onChange={(e) => setPaidAt(e.target.value)}
                      className="mt-1"
                    />
                  </div>
                </div>
                <Button type="submit" disabled={busy}>
                  Save invoice
                </Button>
              </form>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-start justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <FileSpreadsheet className="h-4 w-4" />
                  Import from Google Sheets / CSV
                </CardTitle>
                <CardDescription>
                  Upserts rows by spreadsheet row ID and re-scores matching clients immediately.
                </CardDescription>
              </div>
              <a
                href="/api/auth/google/connect?scope=sheets"
                className="shrink-0 rounded-md border border-input px-2.5 py-1 text-xs font-medium hover:bg-accent"
              >
                {sheetsConnected ? "Sheets linked" : "Connect Sheets"}
              </a>
            </div>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleImport} className="space-y-3">
              <div>
                <Label htmlFor="sheet-url">Google Sheet URL (link-viewable)</Label>
                <Input
                  id="sheet-url"
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                  value={sheetUrl}
                  onChange={(e) => setSheetUrl(e.target.value)}
                  className="mt-1"
                />
              </div>
              <div>
                <Label htmlFor="csv-text">Or paste CSV rows</Label>
                <Textarea
                  id="csv-text"
                  rows={3}
                  placeholder={"client,amount,issued_at,due_at,paid_at\nacme.com,4500,2026-11-01,2026-12-01,"}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  className="mt-1 font-mono text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                <div>
                  <Label className="text-[11px]">Client col</Label>
                  <Input value={colClient} onChange={(e) => setColClient(e.target.value)} className="mt-1 h-8 text-xs" />
                </div>
                <div>
                  <Label className="text-[11px]">Amount col</Label>
                  <Input value={colAmount} onChange={(e) => setColAmount(e.target.value)} className="mt-1 h-8 text-xs" />
                </div>
                <div>
                  <Label className="text-[11px]">Issued col</Label>
                  <Input value={colIssued} onChange={(e) => setColIssued(e.target.value)} className="mt-1 h-8 text-xs" />
                </div>
                <div>
                  <Label className="text-[11px]">Due col</Label>
                  <Input value={colDue} onChange={(e) => setColDue(e.target.value)} className="mt-1 h-8 text-xs" />
                </div>
                <div>
                  <Label className="text-[11px]">Paid col</Label>
                  <Input value={colPaid} onChange={(e) => setColPaid(e.target.value)} className="mt-1 h-8 text-xs" />
                </div>
              </div>
              <Button type="submit" variant="outline" disabled={busy}>
                Import and re-score
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Tracked invoices ({invoices.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {invoices.length === 0 ? (
            <p className="text-sm text-muted-foreground">No invoices recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">Client</th>
                    <th className="py-2 pr-4 font-medium">Amount</th>
                    <th className="py-2 pr-4 font-medium">Due</th>
                    <th className="py-2 pr-4 font-medium">Source</th>
                    <th className="py-2 pr-4 font-medium">Status</th>
                    <th className="py-2 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => (
                    <tr key={inv.id} className="border-b border-border/60 last:border-none">
                      <td className="py-2.5 pr-4 font-medium">
                        {inv.clients?.name ?? "Client"}
                      </td>
                      <td className="py-2.5 pr-4 tabular-nums">
                        {formatCurrency(inv.amount_cents, inv.currency)}
                      </td>
                      <td className="py-2.5 pr-4 tabular-nums">{inv.due_at}</td>
                      <td className="py-2.5 pr-4 text-xs capitalize text-muted-foreground">
                        {inv.source}
                      </td>
                      <td className="py-2.5 pr-4">
                        {inv.paid_at ? (
                          <Badge variant="green">Paid {inv.paid_at}</Badge>
                        ) : (
                          <Badge variant="yellow">Open</Badge>
                        )}
                      </td>
                      <td className="py-2.5 text-right">
                        {!inv.paid_at && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => handleMarkPaid(inv.id)}
                          >
                            Mark paid
                          </Button>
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
  );
}
