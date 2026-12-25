# Google Cloud & OAuth Setup

1. Create a new Google Cloud project (e.g. `dryspell-prod`).
2. Enable **Gmail API** (and **Google Sheets API** if using incremental M4 Sheets linking).
3. Configure **OAuth consent screen**:
   - User Type: **External**.
   - During development/testing, add yourself and beta testers under **Test users** (unverified apps are capped at 100 test users).
   - Scopes:
     - Initial connect: `https://www.googleapis.com/auth/gmail.readonly` only.
     - Optional M4 Sheets connect: `https://www.googleapis.com/auth/spreadsheets.readonly` (requested incrementally).
4. Create **OAuth 2.0 Client ID** (Web application):
   - Authorized redirect URIs:
     - Local: `http://localhost:3000/api/auth/google/callback`
     - Production: `https://<your-vercel-domain>/api/auth/google/callback`
5. Add `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` to `.env.local` (local) and Vercel environment variables (production).
6. For public launch beyond 100 users: submit Google's OAuth App Verification for restricted `gmail.readonly` scope, including a CASA Tier 2 assessment and a link to your hosted privacy policy matching `docs/PRIVACY.md`.
