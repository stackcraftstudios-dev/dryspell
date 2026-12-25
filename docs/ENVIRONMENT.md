# Environment Variables

Copy `.env.example` to `.env.local` for local development. Never commit `.env` or `.env.local`.

| Variable | Scope | Description |
| --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | Browser + Server | Base URL (e.g. `http://localhost:3000` or your Vercel domain). |
| `NEXT_PUBLIC_SUPABASE_URL` | Browser + Server | Supabase project URL. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser + Server | Supabase anon/publishable key (safe under RLS). |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only | Privileged key for token vault, cron runs, and hard deletion. Never prefix with `NEXT_PUBLIC_`. |
| `GOOGLE_CLIENT_ID` | Server only | Google Cloud OAuth 2.0 Client ID. |
| `GOOGLE_CLIENT_SECRET` | Server only | Google Cloud OAuth 2.0 Client Secret. |
| `GOOGLE_REDIRECT_URI` | Server only | Must match Google Cloud Console (`/api/auth/google/callback`). |
| `TOKEN_ENCRYPTION_KEY` | Server only | 32-byte base64 (or 64-char hex) key for AES-256-GCM encryption of OAuth tokens. |
| `OAUTH_STATE_SECRET` | Server only | Random secret for HMAC-signing OAuth state cookies. |
| `ANTHROPIC_API_KEY` | Server only | Anthropic API key for drafts, narratives, and transient risk classification. Falls back to deterministic templates if absent. |
| `ANTHROPIC_MODEL` | Server only | Defaults to `claude-sonnet-4-20250514`. |
| `RESEND_API_KEY` | Server only | Resend API key for weekly digest and slipping alerts. Preview-only mode if absent. |
| `RESEND_FROM_EMAIL` | Server only | Verified sender address in Resend. |
| `CRON_SECRET` | Server only | Bearer token authenticating `/api/cron/score-clients` calls. |
| `SENTRY_DSN` | Optional | Error monitoring DSN. Safe structured JSON console logs are used when empty. |

Generate `TOKEN_ENCRYPTION_KEY`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```
