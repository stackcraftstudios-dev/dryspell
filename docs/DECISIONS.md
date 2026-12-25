# Decisions Log

| Date | Decision | Rationale |
| --- | --- | --- |
| 2026-12-24 | Provisioned Supabase project `dryspell` (`jrrmviplymoamxylllgh`) in `eu-west-1` (free tier). | Selected by project owner during M0 setup. |
| 2026-12-24 | `content_analysis_enabled` defaults to `true` with clear disclosure on `/inbox-connect` and toggle in `/settings`. | Explicitly chosen by owner (follows Section 5). Text is never persisted or logged; only booleans + confidence score are stored. |
| 2026-12-24 | Google OAuth requests `gmail.readonly` only at initial connect; `spreadsheets.readonly` is requested incrementally in M4 when the user clicks "Connect Sheets". | Preserves minimal initial Gmail permissions while enabling Sheets import when desired. |
| 2026-12-24 | Enforced Postgres column-level privilege revocation on `gmail_integrations.refresh_token` and `access_token` for `anon`/`authenticated` roles. | Defense in depth so encrypted tokens are inaccessible even to authenticated client-side queries. |
| 2026-12-24 | Used Tailwind CSS v3.4 with system sans/mono fonts instead of external CDN fonts. | Prevents preview/build breakage and satisfies Section 8 zero external font dependency rule. |
| 2026-12-24 | Added `processed_messages` table (metadata ledger without body/subject/snippet) for strict Gmail sync idempotency and accurate 14d/30d/90d rolling metrics. | Required so re-running sync never double-counts and rolling reply latency/volume windows remain exact. |
