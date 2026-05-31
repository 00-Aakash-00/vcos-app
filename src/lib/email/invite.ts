import { Resend } from "resend";
import type { FundRole } from "@/lib/funds/types";
import { ROLE_LABELS } from "@/lib/funds/types";

interface InviteEmailOpts {
  to: string;
  token: string;
  fundName: string;
  role: FundRole;
  inviterEmail: string;
}

// Sends the invitation email via Resend. Failures are logged, not thrown: the
// invite row + copyable link still work even if email delivery fails.
export async function sendInviteEmail(opts: InviteEmailOpts): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from) {
    console.warn("[invite] Resend not configured; skipping email delivery");
    return;
  }

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const link = `${siteUrl}/invite/${opts.token}`;
  const roleLabel = ROLE_LABELS[opts.role];
  const resend = new Resend(apiKey);

  try {
    await resend.emails.send({
      from,
      to: opts.to,
      subject: `You've been invited to ${opts.fundName} on VCOS`,
      text: `${opts.inviterEmail} invited you to join ${opts.fundName} on VCOS as a ${roleLabel}.\n\nAccept your invitation:\n${link}\n\nThis link expires in 7 days.`,
      html: inviteHtml({ ...opts, link, roleLabel }),
    });
  } catch (err) {
    console.error("[invite] Resend send failed", err);
  }
}

function inviteHtml(opts: InviteEmailOpts & { link: string; roleLabel: string }): string {
  // On-brand transactional email: warm off-white surface, ink text, mono labels,
  // sharp corners, dashed divider, single black CTA. No glow, no gradients.
  return `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#f8f7f3;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8f7f3;padding:40px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#f8f7f3;border:1px dashed rgba(0,0,0,0.25);">
            <tr>
              <td style="padding:32px 32px 0 32px;">
                <div style="font-family:ui-monospace,Menlo,monospace;font-size:10px;letter-spacing:0.25em;text-transform:uppercase;color:rgba(0,0,0,0.45);">VCOS / Invitation</div>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px 0 32px;">
                <h1 style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:24px;line-height:1.15;letter-spacing:-0.02em;color:#000;font-weight:600;">
                  You've been invited to ${escapeHtml(opts.fundName)}
                </h1>
                <p style="margin:16px 0 0 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:rgba(0,0,0,0.7);">
                  ${escapeHtml(opts.inviterEmail)} invited you to join <strong style="color:#000;">${escapeHtml(opts.fundName)}</strong> on VCOS as a <strong style="color:#000;">${escapeHtml(opts.roleLabel)}</strong>.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:24px 32px 0 32px;">
                <a href="${opts.link}" style="display:inline-block;background:#000;color:#fff;text-decoration:none;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;font-weight:500;padding:0 20px;height:44px;line-height:44px;border-radius:6px;">
                  Accept invitation
                </a>
              </td>
            </tr>
            <tr>
              <td style="padding:24px 32px 0 32px;">
                <div style="border-top:1px dashed rgba(0,0,0,0.25);"></div>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px 32px 32px;">
                <p style="margin:0;font-family:ui-monospace,Menlo,monospace;font-size:11px;line-height:1.5;color:rgba(0,0,0,0.45);">
                  This link expires in 7 days. If the button doesn't work, paste this URL into your browser:<br/>
                  <span style="color:rgba(0,0,0,0.7);word-break:break-all;">${opts.link}</span>
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
