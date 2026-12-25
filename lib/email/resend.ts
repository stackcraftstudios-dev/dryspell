import { Resend } from "resend";
import { logger } from "@/lib/logger";

export interface SendEmailResult {
  sent: boolean;
  providerId: string | null;
  previewOnly: boolean;
}

export async function sendEmail(params: {
  to: string;
  subject: string;
  html: string;
}): Promise<SendEmailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    logger.info("email_preview_only", {
      subjectLength: params.subject.length,
      recipientDomain: params.to.split("@")[1] ?? "unknown",
    });
    return { sent: false, providerId: null, previewOnly: true };
  }

  try {
    const resend = new Resend(apiKey);
    const from = process.env.RESEND_FROM_EMAIL ?? "Dryspell <reports@example.com>";
    const result = await resend.emails.send({
      from,
      to: [params.to],
      subject: params.subject,
      html: params.html,
    });

    if (result.error) {
      logger.warn("resend_send_failed", { errorName: result.error.name });
      return { sent: false, providerId: null, previewOnly: false };
    }

    return { sent: true, providerId: result.data?.id ?? null, previewOnly: false };
  } catch (err) {
    logger.error("resend_send_exception", {
      errorName: err instanceof Error ? err.name : "unknown",
    });
    return { sent: false, providerId: null, previewOnly: false };
  }
}

export function buildRevokedEmail(gmailAddress: string): { subject: string; html: string } {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  return {
    subject: "Dryspell lost read access to your Gmail",
    html: `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#fafaf9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1c1917;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e7e5e4;border-radius:8px;padding:24px;">
      <h1 style="font-size:19px;margin:0 0 10px;font-weight:600;">Gmail access was revoked</h1>
      <p style="font-size:14px;color:#44403c;line-height:1.5;margin:0 0 16px;">
        Dryspell could no longer sync metadata for ${gmailAddress}. If you revoked access on purpose, no action is needed. To resume weekly reports, reconnect your inbox.
      </p>
      <a href="${appUrl}/inbox-connect" style="display:inline-block;background:#1c1917;color:#fafaf9;padding:9px 16px;border-radius:6px;text-decoration:none;font-size:13px;">
        Reconnect Gmail
      </a>
    </div>
  </body>
</html>`,
  };
}
