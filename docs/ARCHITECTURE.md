# Dryspell Architecture

## Layers
- **Frontend & API**: Next.js 15 (App Router), TypeScript (strict, zero `any`), Tailwind CSS, shadcn-style UI primitives.
- **Database, Auth & Cron**: Supabase Postgres (13 tables, RLS enabled on every table), Supabase Auth (magic link + Google), Edge Functions (`gmail-sync`, `score-clients`, `weekly-digest`, `draft-email`).
- **Token Vault**: AES-256-GCM encryption in `lib/gmail/crypto.ts`. Postgres column-level privileges explicitly revoke `SELECT`/`INSERT`/`UPDATE` on `refresh_token` and `access_token` from `anon` and `authenticated` roles.
- **Signals Engine**: Pure deterministic functions in `lib/signals/` (S1–S5 + composite scorer with weight renormalization, new-client floor, and 14-day drop escalation).
- **LLM & Email**: Anthropic API server-side only (`lib/llm/drafts.ts`) with strict Zod JSON validation and calm template fallbacks. Resend HTML delivery (`lib/email/resend.ts`).

## Security Boundaries
1. No Google tokens or LLM API keys ever reach browser bundles.
2. No email bodies, subjects, or attachments are persisted anywhere (verified by schema query).
3. Transient risk classification discards subject/snippet immediately upon returning booleans.
4. State-changing routes verify Origin/Referer CSRF checks and apply DB-backed rate limiting.

## Phase 2 (Not Built in MVP)
- Stripe Checkout + webhooks (Free: 3 clients; Pro $12/mo: unlimited + content analysis + Sheets sync; Agency $39/mo: team seats).
- "Open in Gmail" compose deep-link flow with prefilled draft body.
- Slack alerts for Red client transitions.
- Multi-user agency workspaces and team seats.
