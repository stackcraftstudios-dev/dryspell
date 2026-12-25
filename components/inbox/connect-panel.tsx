"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Mail, RefreshCw, ShieldCheck, Ban } from "lucide-react";
import type { GmailIntegrationPublicRow } from "@/lib/types/database";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function ConnectPanel({
  integration,
  oauthConfigured,
  queryError,
  justConnected,
  contentAnalysisEnabled,
}: {
  integration: GmailIntegrationPublicRow | null;
  oauthConfigured: boolean;
  queryError?: string;
  justConnected?: boolean;
  contentAnalysisEnabled: boolean;
}) {
  const router = useRouter();
  const [syncing, setSyncing] = React.useState(false);
  const [syncResult, setSyncResult] = React.useState<string | null>(null);

  async function handleSyncNow() {
    setSyncing(true);
    setSyncResult(null);
    const res = await fetch("/api/gmail/sync", { method: "POST" });
    setSyncing(false);
    if (!res.ok) {
      setSyncResult("Sync failed. Verify your Gmail connection and try again.");
      return;
    }
    const data = (await res.json()) as {
      sync?: { status?: string; processedNewCount?: number; suggestionsCreated?: number };
    };
    setSyncResult(
      `Sync ${data.sync?.status ?? "done"}: ${data.sync?.processedNewCount ?? 0} new messages processed, ${data.sync?.suggestionsCreated ?? 0} client suggestions found.`
    );
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Gmail connection</h1>
        <p className="text-sm text-muted-foreground">
          Read-only metadata access via Google OAuth 2.0 with PKCE. Tokens are encrypted at rest
          using AES-256-GCM.
        </p>
      </div>

      {queryError && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          {queryError === "google_oauth_not_configured"
            ? "Google OAuth environment variables are not configured yet. Follow docs/GOOGLE_SETUP.md to add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET."
            : `Connection error: ${queryError.replaceAll("_", " ")}.`}
        </div>
      )}

      {justConnected && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
          Gmail connected. Run your first metadata sync below to detect active client domains.
        </div>
      )}

      <div className="grid gap-5 md:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-700" />
              <CardTitle className="text-sm">What Dryspell reads</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li>• Message timestamps, thread IDs, and reply intervals</li>
              <li>• From, To, and Cc email addresses and domains</li>
              <li>• Scope: gmail.readonly only (cannot send or modify email)</li>
              <li>
                • Optional content analysis (currently{" "}
                <strong className="text-foreground">
                  {contentAnalysisEnabled ? "ON" : "OFF"}
                </strong>
                ): transiently passes inbound subject + snippet to classify budget, pause, or
                winding-down risk flags, stores booleans only, and discards text immediately.
              </li>
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Ban className="h-5 w-5 text-red-700" />
              <CardTitle className="text-sm">What is never stored</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li>• Email message bodies or HTML content</li>
              <li>• Subject lines or snippet text (including in logs)</li>
              <li>• File attachments</li>
              <li>• Plaintext Google OAuth tokens</li>
            </ul>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Connection status</CardTitle>
              <CardDescription>
                {integration
                  ? `Connected account: ${integration.gmail_address}`
                  : "No Gmail account connected yet."}
              </CardDescription>
            </div>
            {integration && (
              <Badge
                variant={
                  integration.status === "connected"
                    ? "green"
                    : integration.status === "revoked"
                    ? "red"
                    : "yellow"
                }
              >
                {integration.status}
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <a
              href="/api/auth/google/connect"
              className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-stone-800"
            >
              <Mail className="h-4 w-4" />
              {integration ? "Reconnect Gmail" : "Connect Gmail"}
            </a>

            {integration && integration.status === "connected" && (
              <Button variant="outline" disabled={syncing} onClick={handleSyncNow}>
                <RefreshCw className={syncing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
                {syncing ? "Syncing metadata..." : "Run sync now"}
              </Button>
            )}
          </div>

          {!oauthConfigured && (
            <p className="text-xs text-muted-foreground">
              Setup note: add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to enable live OAuth. See{" "}
              <code className="rounded bg-secondary px-1 py-0.5 font-mono">docs/GOOGLE_SETUP.md</code>.
            </p>
          )}

          {integration?.last_synced_at && (
            <p className="text-xs text-muted-foreground">
              Last synced: {new Date(integration.last_synced_at).toLocaleString()} · Daily quota
              used: {integration.daily_sync_count}/96
            </p>
          )}

          {syncResult && (
            <p className="rounded-md border border-border bg-secondary/60 px-3 py-2 text-xs text-foreground">
              {syncResult}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
