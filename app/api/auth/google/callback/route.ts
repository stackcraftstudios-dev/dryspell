import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  exchangeCodeForTokens,
  SHEETS_READONLY_SCOPE,
  verifyOAuthState,
} from "@/lib/gmail/oauth";
import { logger } from "@/lib/logger";

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const mode = request.cookies.get("dryspell_oauth_mode")?.value ?? "gmail";
  const redirectBase = mode === "sheets" ? "/invoices" : "/inbox-connect";

  if (!user) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const oauthError = request.nextUrl.searchParams.get("error");

  const cookieState = request.cookies.get("dryspell_oauth_state")?.value ?? null;
  const codeVerifier = request.cookies.get("dryspell_pkce_verifier")?.value ?? null;

  const clearCookies = (res: NextResponse) => {
    res.cookies.delete("dryspell_oauth_state");
    res.cookies.delete("dryspell_pkce_verifier");
    res.cookies.delete("dryspell_oauth_mode");
    return res;
  };

  if (oauthError) {
    const dest = new URL(redirectBase, request.url);
    dest.searchParams.set("error", "access_denied");
    return clearCookies(NextResponse.redirect(dest));
  }

  if (!code || !codeVerifier || !verifyOAuthState(state, cookieState)) {
    const dest = new URL(redirectBase, request.url);
    dest.searchParams.set("error", "invalid_oauth_state");
    return clearCookies(NextResponse.redirect(dest));
  }

  try {
    const result = await exchangeCodeForTokens({ code, codeVerifier });
    const admin = createAdminClient();
    const sheetsConnected = result.grantedScopes.includes(SHEETS_READONLY_SCOPE);

    const { error: upsertErr } = await admin.from("gmail_integrations").upsert(
      {
        user_id: user.id,
        gmail_address: result.gmailAddress,
        refresh_token: result.encryptedRefreshToken,
        access_token: result.encryptedAccessToken,
        token_expires_at: result.expiresAtIso,
        status: "connected",
        scopes: result.grantedScopes,
        sheets_connected: sheetsConnected,
        last_error_code: null,
      },
      { onConflict: "user_id" }
    );

    if (upsertErr) {
      throw new Error(upsertErr.message);
    }

    await admin.from("audit_log").insert({
      user_id: user.id,
      action: mode === "sheets" ? "sheets_connect" : "gmail_connect",
      metadata: {
        scopes: result.grantedScopes,
        sheetsConnected,
      },
    });

    const dest = new URL(redirectBase, request.url);
    dest.searchParams.set("connected", "1");
    return clearCookies(NextResponse.redirect(dest));
  } catch (err) {
    logger.error("google_oauth_callback_failed", {
      errorName: err instanceof Error ? err.name : "unknown",
    });
    const dest = new URL(redirectBase, request.url);
    dest.searchParams.set("error", "token_exchange_failed");
    return clearCookies(NextResponse.redirect(dest));
  }
}
