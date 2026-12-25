# Privacy Notice (Plain Language)

Dryspell is designed to detect when a client relationship is cooling off using as little data as possible.

## What Dryspell Reads
- Email **metadata** via Google's read-only Gmail scope (`gmail.readonly`): sender/recipient addresses, domains, thread IDs, timestamps, and reply timing.
- If **content analysis** is enabled (you can turn it off anytime in Settings): inbound subject and snippet text are passed transiently in server memory to classify four risk flags (`mentions_budget`, `mentions_pause`, `mentions_winding_down`, `tone_negative`). The text is discarded immediately after classification.
- Invoices you manually enter or import from Google Sheets.

## What Dryspell Stores
- Your account profile, digest schedule, and signal weights.
- AES-256-GCM encrypted Google OAuth tokens (never readable by client browsers).
- Client records, contacts, message counts, reply gaps, boolean risk flags, numeric health scores, invoices, draft emails, and audit log events.

## What Dryspell Never Stores
- Email message bodies or HTML content.
- Subject lines or message snippets (including in server logs).
- File attachments.
- Training copies of your data (Anthropic API calls are server-side and zero-retention).

## Subprocessors
- **Google** (Gmail metadata API and optional Sheets read access)
- **Supabase** (Postgres database, Auth, Row Level Security, Edge Functions)
- **Resend** (weekly digest and slipping alert emails)
- **Anthropic** (server-side draft writing and transient risk classification)

## Export and Deletion
You can export all stored data (excluding encrypted tokens) as JSON or CSV from **Settings**. Clicking **Delete all my data** hard-deletes integrations, encrypted tokens, clients, signal events, scores, invoices, and drafts immediately.
