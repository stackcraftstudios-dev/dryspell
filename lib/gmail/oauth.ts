import crypto from "crypto";
import { google } from "googleapis";
import { decryptToken, encryptToken } from "@/lib/gmail/crypto";
import { logger } from "@/lib/logger";

export const GMAIL_READONLY_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
export const SHEETS_READONLY_SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";

export interface PkcePair {
  verifier: string;
  challenge: string;
}

export function generatePkcePair(): PkcePair {
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function generateOAuthState(): string {
  const nonce = crypto.randomBytes(16).toString("hex");
  const secret = process.env.OAUTH_STATE_SECRET ?? "dev-only-state-secret";
  const sig = crypto.createHmac("sha256", secret).update(nonce).digest("hex").slice(0, 24);
  return `${nonce}.${sig}`;
}

export function verifyOAuthState(state: string | null, cookieState: string | null): boolean {
  if (!state || !cookieState) return false;
  const a = Buffer.from(state);
  const b = Buffer.from(cookieState);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export function createOAuth2Client(redirectUri?: string) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const resolvedRedirect =
    redirectUri ??
    process.env.GOOGLE_REDIRECT_URI ??
    `${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}/api/auth/google/callback`;

  if (!clientId || !clientSecret) {
    throw new Error("Google OAuth credentials are not configured");
  }

  return new google.auth.OAuth2(clientId, clientSecret, resolvedRedirect);
}

export function buildGmailAuthUrl(params: {
  state: string;
  codeChallenge: string;
  redirectUri?: string;
  includeSheetsScope?: boolean;
}): string {
  const oauth2Client = createOAuth2Client(params.redirectUri);
  const scopes = params.includeSheetsScope
    ? [GMAIL_READONLY_SCOPE, SHEETS_READONLY_SCOPE]
    : [GMAIL_READONLY_SCOPE];

  return oauth2Client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: true,
    scope: scopes,
    state: params.state,
    code_challenge: params.codeChallenge,
    // googleapis expects code_challenge_method as any-free enum string
    code_challenge_method: "S256" as never,
  });
}

export async function exchangeCodeForTokens(params: {
  code: string;
  codeVerifier: string;
  redirectUri?: string;
}): Promise<{
  encryptedRefreshToken: string;
  encryptedAccessToken: string | null;
  expiresAtIso: string | null;
  grantedScopes: string[];
  gmailAddress: string;
}> {
  const oauth2Client = createOAuth2Client(params.redirectUri);
  const { tokens } = await oauth2Client.getToken({
    code: params.code,
    codeVerifier: params.codeVerifier,
  });

  if (!tokens.refresh_token) {
    throw new Error("Google did not return a refresh token. Re-consent with prompt=consent.");
  }

  oauth2Client.setCredentials(tokens);
  const gmail = google.gmail({ version: "v1", auth: oauth2Client });
  const profile = await gmail.users.getProfile({ userId: "me" });
  const gmailAddress = profile.data.emailAddress;
  if (!gmailAddress) {
    throw new Error("Unable to read Gmail address from Google profile");
  }

  const grantedScopes = tokens.scope
    ? tokens.scope.split(/\s+/).filter(Boolean)
    : [GMAIL_READONLY_SCOPE];

  return {
    encryptedRefreshToken: encryptToken(tokens.refresh_token),
    encryptedAccessToken: tokens.access_token ? encryptToken(tokens.access_token) : null,
    expiresAtIso: tokens.expiry_date ? new Date(tokens.expiry_date).toISOString() : null,
    grantedScopes,
    gmailAddress,
  };
}

export interface RefreshResult {
  accessToken: string;
  encryptedAccessToken: string;
  expiresAtIso: string | null;
}

export async function refreshAccessToken(encryptedRefreshToken: string): Promise<RefreshResult> {
  const oauth2Client = createOAuth2Client();
  const refreshToken = decryptToken(encryptedRefreshToken);
  oauth2Client.setCredentials({ refresh_token: refreshToken });

  const { credentials } = await oauth2Client.refreshAccessToken();
  if (!credentials.access_token) {
    throw new Error("Silent token refresh returned no access token");
  }

  logger.info("gmail_token_refreshed", {
    hasExpiry: Boolean(credentials.expiry_date),
  });

  return {
    accessToken: credentials.access_token,
    encryptedAccessToken: encryptToken(credentials.access_token),
    expiresAtIso: credentials.expiry_date ? new Date(credentials.expiry_date).toISOString() : null,
  };
}

export function isRevocationError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: number; status?: number; message?: string; response?: { status?: number; data?: { error?: string } } };
  const status = e.code ?? e.status ?? e.response?.status;
  const errorStr = e.response?.data?.error ?? e.message ?? "";
  return (
    status === 403 ||
    /invalid_grant|revoked|insufficient permission|token has been expired or revoked/i.test(errorStr)
  );
}
