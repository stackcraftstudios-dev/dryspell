import { NextRequest } from "next/server";

/**
 * Verifies Origin / Referer on state-changing API requests to protect against CSRF.
 * Allows same-origin requests and server-to-server calls without Origin (e.g., cron with Authorization header).
 */
export function isValidCsrfOrigin(request: NextRequest): boolean {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return true;
  }

  const origin = request.headers.get("origin");
  if (!origin) {
    // Allow non-browser requests authenticated by bearer token / cron secret
    const hasAuth = Boolean(request.headers.get("authorization"));
    const fetchSite = request.headers.get("sec-fetch-site");
    if (hasAuth) return true;
    return fetchSite === null || fetchSite === "same-origin";
  }

  const allowedOrigins = new Set<string>();
  const requestHost = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const requestProto = request.headers.get("x-forwarded-proto") ?? "http";
  if (requestHost) {
    allowedOrigins.add(`${requestProto}://${requestHost}`);
    allowedOrigins.add(`https://${requestHost}`);
    allowedOrigins.add(`http://${requestHost}`);
  }
  if (process.env.NEXT_PUBLIC_APP_URL) {
    try {
      allowedOrigins.add(new URL(process.env.NEXT_PUBLIC_APP_URL).origin);
    } catch {
      // ignore malformed env
    }
  }

  try {
    const parsedOrigin = new URL(origin).origin;
    return allowedOrigins.has(parsedOrigin);
  } catch {
    return false;
  }
}
