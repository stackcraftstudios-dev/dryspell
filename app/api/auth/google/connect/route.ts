import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  buildGmailAuthUrl,
  generateOAuthState,
  generatePkcePair,
  isGoogleOAuthConfigured,
} from "@/lib/gmail/oauth";

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const scopeParam = request.nextUrl.searchParams.get("scope");
  const includeSheetsScope = scopeParam === "sheets";

  if (!isGoogleOAuthConfigured()) {
    const dest = new URL(includeSheetsScope ? "/invoices" : "/inbox-connect", request.url);
    dest.searchParams.set("error", "google_oauth_not_configured");
    return NextResponse.redirect(dest);
  }

  const state = generateOAuthState();
  const { verifier, challenge } = generatePkcePair();

  const authUrl = buildGmailAuthUrl({
    state,
    codeChallenge: challenge,
    includeSheetsScope,
  });

  const response = NextResponse.redirect(authUrl);
  const cookieOpts = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    maxAge: 600,
    path: "/",
  };
  response.cookies.set("dryspell_oauth_state", state, cookieOpts);
  response.cookies.set("dryspell_pkce_verifier", verifier, cookieOpts);
  response.cookies.set("dryspell_oauth_mode", includeSheetsScope ? "sheets" : "gmail", cookieOpts);
  return response;
}
