"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, RefreshCw, X } from "lucide-react";
import type { DraftRow, DraftTone } from "@/lib/types/database";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/form-controls";

const TONES: Array<{ value: DraftTone; label: string }> = [
  { value: "friendly", label: "Friendly" },
  { value: "firm", label: "Firm" },
  { value: "short", label: "Short" },
];

export function DraftCard({
  clientId,
  initialDraft,
  defaultKind,
}: {
  clientId: string;
  initialDraft: DraftRow | null;
  defaultKind: "reengagement" | "checkin";
}) {
  const router = useRouter();
  const [draft, setDraft] = React.useState<DraftRow | null>(initialDraft);
  const [body, setBody] = React.useState(initialDraft?.body ?? "");
  const [tone, setTone] = React.useState<DraftTone>(initialDraft?.tone ?? "friendly");
  const [busy, setBusy] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);

  async function handleGenerate(nextTone: DraftTone) {
    setBusy(true);
    setNotice(null);
    const res = await fetch("/api/drafts/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId, tone: nextTone, kind: defaultKind }),
    });
    setBusy(false);
    if (!res.ok) {
      setNotice("Could not generate a draft right now.");
      return;
    }
    const data = (await res.json()) as { draft: DraftRow; usedFallback?: boolean };
    setDraft(data.draft);
    setBody(data.draft.body);
    setTone(nextTone);
    setNotice(
      data.usedFallback
        ? "Draft prepared from calm template (Anthropic key not configured)."
        : "Fresh draft saved for your review."
    );
    router.refresh();
  }

  async function handleStatus(status: "approved" | "dismissed") {
    if (!draft) return;
    setBusy(true);
    setNotice(null);
    const res = await fetch(`/api/drafts/${draft.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, body }),
    });
    setBusy(false);
    if (!res.ok) {
      setNotice("Could not update draft.");
      return;
    }
    const data = (await res.json()) as { draft: DraftRow };
    setDraft(data.draft);
    setNotice(
      status === "approved"
        ? "Draft approved. Copy it into Gmail whenever you are ready — Dryspell never sends email automatically."
        : "Draft dismissed."
    );
    router.refresh();
  }

  async function handleCopy() {
    await navigator.clipboard.writeText(body);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Proposed email draft</CardTitle>
            <CardDescription>
              Human approval required. Nothing is ever sent automatically.
            </CardDescription>
          </div>
          {draft && (
            <Badge
              variant={
                draft.status === "approved"
                  ? "green"
                  : draft.status === "dismissed"
                  ? "secondary"
                  : "yellow"
              }
            >
              {draft.status}
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Tone:</span>
          {TONES.map((t) => (
            <Button
              key={t.value}
              size="sm"
              variant={tone === t.value ? "default" : "outline"}
              disabled={busy}
              onClick={() => handleGenerate(t.value)}
            >
              {t.label}
            </Button>
          ))}
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => handleGenerate(tone)}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Regenerate
          </Button>
        </div>

        {draft ? (
          <>
            <Textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={8}
              aria-label="Draft email body"
              className="font-normal leading-relaxed"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" disabled={busy} onClick={() => handleStatus("approved")}>
                  <Check className="h-4 w-4" />
                  Approve draft
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => handleStatus("dismissed")}
                >
                  <X className="h-4 w-4" />
                  Dismiss
                </Button>
              </div>
              <Button size="sm" variant="secondary" onClick={handleCopy}>
                <Copy className="h-3.5 w-3.5" />
                {copied ? "Copied" : "Copy to clipboard"}
              </Button>
            </div>
          </>
        ) : (
          <div className="rounded-md border border-dashed border-border p-5 text-center">
            <p className="text-sm text-muted-foreground">No draft yet for this client.</p>
            <Button size="sm" className="mt-3" disabled={busy} onClick={() => handleGenerate("friendly")}>
              Generate calm check-in draft
            </Button>
          </div>
        )}

        {notice && (
          <p className="rounded-md border border-border bg-secondary/50 px-3 py-2 text-xs text-foreground">
            {notice}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
