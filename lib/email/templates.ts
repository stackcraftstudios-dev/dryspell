import type { DigestClientOutput, ClientDigestContext } from "@/lib/llm/drafts";

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildWeeklyDigestEmail(params: {
  recipientName: string;
  appUrl: string;
  clients: ClientDigestContext[];
  outputs: DigestClientOutput[];
  unsubscribeUrl: string;
}): { subject: string; html: string } {
  const outputMap = new Map(params.outputs.map((o) => [o.id, o]));
  const red = params.clients.filter((c) => c.rag === "red");
  const yellow = params.clients.filter((c) => c.rag === "yellow");
  const green = params.clients.filter((c) => c.rag === "green");

  const topFocus = red[0] ?? yellow[0] ?? null;
  const topFocusOutput = topFocus ? outputMap.get(topFocus.id) : null;

  const renderGroup = (label: string, color: string, bg: string, items: ClientDigestContext[]) => {
    if (items.length === 0) return "";
    const rows = items
      .map((c) => {
        const out = outputMap.get(c.id);
        return `
          <tr>
            <td style="padding:14px 16px;border-bottom:1px solid #e7e5e4;">
              <div style="font-weight:600;color:#1c1917;font-size:15px;">
                ${escapeHtml(c.name)}
                <span style="float:right;color:${color};font-variant-numeric:tabular-nums;">${c.score}/100</span>
              </div>
              <p style="margin:6px 0 8px;color:#44403c;font-size:14px;line-height:1.45;">
                ${escapeHtml(out?.narrative ?? "Status updated.")}
              </p>
              <a href="${escapeHtml(`${params.appUrl}/clients/${c.id}`)}" style="color:#1c1917;font-size:13px;text-decoration:underline;">
                View evidence and draft
              </a>
            </td>
          </tr>`;
      })
      .join("");

    return `
      <div style="margin:20px 0;">
        <div style="background:${bg};color:${color};padding:8px 14px;border-radius:6px 6px 0 0;font-size:12px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;">
          ${escapeHtml(label)} (${items.length})
        </div>
        <table width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e7e5e4;border-top:none;border-radius:0 0 6px 6px;background:#ffffff;">
          ${rows}
        </table>
      </div>`;
  };

  const subject = `Client weather report: ${red.length} red, ${yellow.length} yellow, ${green.length} green`;

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#fafaf9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1c1917;">
    <div style="max-width:600px;margin:0 auto;">
      <p style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#78716c;margin:0 0 8px;">Dryspell Weekly Report</p>
      <h1 style="font-size:22px;margin:0 0 8px;font-weight:600;">Good morning, ${escapeHtml(params.recipientName)}.</h1>
      <p style="font-size:14px;color:#57534e;margin:0 0 20px;">Here is your weekly client health summary across ${params.clients.length} active clients.</p>

      <table width="100%" cellspacing="0" cellpadding="0" style="margin-bottom:20px;border:1px solid #e7e5e4;border-radius:8px;background:#ffffff;">
        <tr>
          <td style="padding:14px;text-align:center;border-right:1px solid #e7e5e4;">
            <div style="font-size:24px;font-weight:600;color:#991b1b;">${red.length}</div>
            <div style="font-size:12px;color:#78716c;">Red</div>
          </td>
          <td style="padding:14px;text-align:center;border-right:1px solid #e7e5e4;">
            <div style="font-size:24px;font-weight:600;color:#92400e;">${yellow.length}</div>
            <div style="font-size:12px;color:#78716c;">Yellow</div>
          </td>
          <td style="padding:14px;text-align:center;">
            <div style="font-size:24px;font-weight:600;color:#166534;">${green.length}</div>
            <div style="font-size:12px;color:#78716c;">Green</div>
          </td>
        </tr>
      </table>

      ${renderGroup("Red — Needs attention", "#991b1b", "#fef2f2", red)}
      ${renderGroup("Yellow — Watch closely", "#92400e", "#fffbeb", yellow)}
      ${
        green.length > 0
          ? `<div style="padding:14px 16px;border:1px solid #a7f3d0;background:#ecfdf5;border-radius:6px;margin:20px 0;font-size:14px;color:#166534;">
              <strong>Green (${green.length}):</strong> ${escapeHtml(green.map((g) => g.name).join(", "))} stayed steady this week.
            </div>`
          : ""
      }

      ${
        topFocus
          ? `<div style="padding:16px;border:1px solid #d6d3d1;background:#ffffff;border-radius:8px;margin:20px 0;">
              <div style="font-size:11px;letter-spacing:0.06em;text-transform:uppercase;color:#78716c;margin-bottom:6px;">One thing to do this week</div>
              <div style="font-size:15px;font-weight:600;margin-bottom:4px;">Check in with ${escapeHtml(topFocus.name)}</div>
              <p style="font-size:14px;color:#44403c;margin:0 0 12px;">${escapeHtml(topFocusOutput?.action ?? "Review the proposed draft and send it when ready.")}</p>
              <a href="${escapeHtml(`${params.appUrl}/clients/${topFocus.id}`)}" style="display:inline-block;background:#1c1917;color:#fafaf9;padding:8px 14px;border-radius:6px;text-decoration:none;font-size:13px;">Open client draft</a>
            </div>`
          : ""
      }

      <p style="font-size:12px;color:#78716c;margin-top:28px;line-height:1.5;">
        Nothing is ever sent automatically. Every draft waits for your review.<br />
        <a href="${escapeHtml(`${params.appUrl}/board`)}" style="color:#57534e;">Open dashboard</a> ·
        <a href="${escapeHtml(params.unsubscribeUrl)}" style="color:#57534e;">Manage digest schedule</a>
      </p>
    </div>
  </body>
</html>`;

  return { subject, html };
}

export function buildSlippingAlertEmail(params: {
  clientName: string;
  clientId: string;
  previousRag: string;
  newRag: string;
  score: number;
  summary: string;
  appUrl: string;
}): { subject: string; html: string } {
  const subject = `Client alert: ${params.clientName} moved to ${params.newRag}`;
  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#fafaf9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1c1917;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e7e5e4;border-radius:8px;padding:24px;">
      <p style="font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#991b1b;margin:0 0 8px;">Slipping Alert</p>
      <h1 style="font-size:20px;margin:0 0 10px;font-weight:600;">${escapeHtml(params.clientName)} dropped to ${params.score}/100</h1>
      <p style="font-size:14px;color:#44403c;line-height:1.5;margin:0 0 12px;">
        Status changed from ${escapeHtml(params.previousRag)} to ${escapeHtml(params.newRag)}. Primary signal: ${escapeHtml(params.summary)}.
      </p>
      <p style="font-size:13px;color:#78716c;margin:0 0 18px;">You will receive at most one alert per client every 7 days.</p>
      <a href="${escapeHtml(`${params.appUrl}/clients/${params.clientId}`)}" style="display:inline-block;background:#1c1917;color:#fafaf9;padding:9px 16px;border-radius:6px;text-decoration:none;font-size:13px;">
        View evidence
      </a>
    </div>
  </body>
</html>`;
  return { subject, html };
}
