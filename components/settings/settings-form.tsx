"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Download, Trash2 } from "lucide-react";
import { DEFAULT_SIGNAL_WEIGHTS, type ProfileRow, type SignalWeights } from "@/lib/types/database";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/form-controls";

const WEIGHT_LABELS: Array<{ key: keyof SignalWeights; label: string }> = [
  { key: "reply_latency", label: "Reply latency (S1)" },
  { key: "champion_loss", label: "Champion continuity (S2)" },
  { key: "engagement_drop", label: "Engagement drop (S3)" },
  { key: "payment_delay", label: "Payment behavior (S4)" },
  { key: "risk_language", label: "Risk language (S5)" },
];

export function SettingsForm({ profile }: { profile: ProfileRow }) {
  const router = useRouter();
  const [fullName, setFullName] = React.useState(profile.full_name ?? "");
  const [timezone, setTimezone] = React.useState(profile.timezone ?? "UTC");
  const [digestDay, setDigestDay] = React.useState(profile.digest_day ?? "monday");
  const [digestHour, setDigestHour] = React.useState(profile.digest_hour ?? 8);
  const [contentAnalysis, setContentAnalysis] = React.useState(
    profile.content_analysis_enabled ?? true
  );
  const [llmConsent, setLlmConsent] = React.useState(profile.llm_consent ?? true);
  const [weights, setWeights] = React.useState<SignalWeights>(
    profile.signal_weights ?? DEFAULT_SIGNAL_WEIGHTS
  );
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState(false);

  const weightTotal =
    weights.reply_latency +
    weights.champion_loss +
    weights.engagement_drop +
    weights.payment_delay +
    weights.risk_language;

  async function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        full_name: fullName,
        timezone,
        digest_day: digestDay,
        digest_hour: Number(digestHour),
        content_analysis_enabled: contentAnalysis,
        llm_consent: llmConsent,
        signal_weights: weights,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      setNotice("Could not save settings.");
      return;
    }
    const data = (await res.json()) as { profile: ProfileRow };
    setWeights(data.profile.signal_weights);
    setNotice("Settings saved. Signal weights normalized to sum to 100.");
    router.refresh();
  }

  async function handleDeleteAll() {
    setBusy(true);
    const res = await fetch("/api/settings/delete", { method: "POST" });
    setBusy(false);
    if (res.ok) {
      router.push("/");
      router.refresh();
    } else {
      setNotice("Could not delete data. Please try again.");
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Digest schedule, signal weights, privacy controls, export, and full data deletion.
        </p>
      </div>

      {notice && (
        <p className="rounded-md border border-border bg-card px-4 py-2.5 text-sm">{notice}</p>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Digest schedule</CardTitle>
            <CardDescription>Choose when your weekly client weather report is prepared.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <Label htmlFor="full-name">Full name</Label>
              <Input
                id="full-name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="timezone">Timezone</Label>
              <Input
                id="timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                placeholder="America/New_York"
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="digest-day">Day</Label>
              <Select
                id="digest-day"
                value={digestDay}
                onChange={(e) => setDigestDay(e.target.value as ProfileRow["digest_day"])}
                className="mt-1"
              >
                {["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map(
                  (d) => (
                    <option key={d} value={d}>
                      {d.charAt(0).toUpperCase() + d.slice(1)}
                    </option>
                  )
                )}
              </Select>
            </div>
            <div>
              <Label htmlFor="digest-hour">Hour (0–23)</Label>
              <Input
                id="digest-hour"
                type="number"
                min={0}
                max={23}
                value={digestHour}
                onChange={(e) => setDigestHour(Number(e.target.value))}
                className="mt-1"
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Signal weights</CardTitle>
            <CardDescription>
              Adjust relative priority. Current total: {weightTotal} (auto-normalized to 100 on
              save).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {WEIGHT_LABELS.map(({ key, label }) => (
              <div key={key} className="grid items-center gap-2 sm:grid-cols-12">
                <Label htmlFor={`w-${key}`} className="sm:col-span-4">
                  {label}
                </Label>
                <input
                  id={`w-${key}`}
                  type="range"
                  min={0}
                  max={60}
                  value={weights[key]}
                  onChange={(e) =>
                    setWeights((prev) => ({ ...prev, [key]: Number(e.target.value) }))
                  }
                  className="sm:col-span-6"
                />
                <span className="text-right text-sm font-medium tabular-nums sm:col-span-2">
                  {weights[key]}%
                </span>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Privacy controls</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={contentAnalysis}
                onChange={(e) => setContentAnalysis(e.target.checked)}
                className="mt-1"
              />
              <span>
                <strong className="block font-medium">Transient content analysis (S5)</strong>
                <span className="text-xs text-muted-foreground">
                  Allow server-side risk-phrase classification on inbound subject + snippet during
                  sync. Only boolean flags are stored; text is discarded immediately and never
                  logged.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={llmConsent}
                onChange={(e) => setLlmConsent(e.target.checked)}
                className="mt-1"
              />
              <span>
                <strong className="block font-medium">LLM-assisted draft generation</strong>
                <span className="text-xs text-muted-foreground">
                  Use Anthropic API (zero-retention API) with numeric evidence only to write weekly
                  check-in drafts. When off, Dryspell uses calm local templates.
                </span>
              </span>
            </label>
          </CardContent>
        </Card>

        <Button type="submit" disabled={busy}>
          Save settings
        </Button>
      </form>

      <Card>
        <CardHeader>
          <CardTitle>Export your data</CardTitle>
          <CardDescription>Encrypted OAuth tokens are never included in exports.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          <a
            href="/api/settings/export?format=json"
            className="inline-flex h-9 items-center gap-2 rounded-md border border-input bg-card px-4 text-sm font-medium hover:bg-accent"
          >
            <Download className="h-4 w-4" />
            Export JSON
          </a>
          <a
            href="/api/settings/export?format=csv"
            className="inline-flex h-9 items-center gap-2 rounded-md border border-input bg-card px-4 text-sm font-medium hover:bg-accent"
          >
            <Download className="h-4 w-4" />
            Export Clients CSV
          </a>
        </CardContent>
      </Card>

      <Card className="border-red-200">
        <CardHeader>
          <CardTitle className="text-red-900">Delete all my data</CardTitle>
          <CardDescription>
            Hard-deletes your Gmail integration and encrypted tokens (crypto-shred), clients,
            contacts, signal events, health scores, invoices, and drafts. This cannot be undone.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!confirmDelete ? (
            <Button variant="destructive" onClick={() => setConfirmDelete(true)}>
              <Trash2 className="h-4 w-4" />
              Delete all my data
            </Button>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="destructive" disabled={busy} onClick={handleDeleteAll}>
                Confirm permanent deletion
              </Button>
              <Button variant="outline" onClick={() => setConfirmDelete(false)}>
                Cancel
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
