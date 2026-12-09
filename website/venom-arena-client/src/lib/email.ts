// NAAGMONEY-EMAIL: transactional email via Resend.
//
// Resend (https://resend.com) — simple HTTP API, 3,000 emails/month free.
// The operator sets RESEND_API_KEY in .env (see .env.example). When the key
// is missing, sendEmail returns { ok: false, reason: 'not-configured' } so
// callers can degrade gracefully (e.g. the send-verification route falls
// back to the old no-op behavior instead of crashing).
//
// From address: the operator must verify their domain in Resend's dashboard
// (DNS SPF/DKIM records). Until verified, Resend only allows sending FROM
// 'onboarding@resend.dev' — fine for testing, not for production.

import { Resend } from 'resend';

let client: Resend | null = null;

function getClient(): Resend | null {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return null;
  if (!client) client = new Resend(apiKey);
  return client;
}

export interface SendEmailResult {
  ok: boolean;
  messageId?: string;
  reason?: string;
}

/**
 * Send a transactional email. Returns { ok: false, reason: 'not-configured' }
 * if RESEND_API_KEY is not set — callers should handle this gracefully.
 *
 * The `from` address defaults to the configured FROM address or
 * 'onboarding@resend.dev' (Resend's sandbox sender — works without domain
 * verification, but lands in the Promotions tab in Gmail).
 */
export async function sendEmail(params: {
  to: string;
  subject: string;
  html: string;
  from?: string;
}): Promise<SendEmailResult> {
  const c = getClient();
  if (!c) return { ok: false, reason: 'not-configured' };

  const from = params.from || process.env.EMAIL_FROM || 'NaagMoney <onboarding@resend.dev>';

  try {
    const { data, error } = await c.emails.send({
      from,
      to: params.to,
      subject: params.subject,
      html: params.html,
    });
    if (error) {
      return { ok: false, reason: error.message };
    }
    return { ok: true, messageId: data?.id };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : 'unknown error' };
  }
}

/**
 * Build the HTML body for the email-verification email. Includes the
 * verification link + a note about the chip bonus for verifying.
 */
export function verificationEmailHtml(params: {
  verifyUrl: string;
  playerName: string;
}): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Verify your email — NaagMoney</title>
</head>
<body style="margin:0;padding:0;background:#0a0a0f;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#e2e8f0;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#0a0a0f;padding:24px 0;">
    <tr>
      <td align="center">
        <table width="480" cellpadding="0" cellspacing="0" style="background:#111118;border:1px solid #33334d;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:32px 32px 8px 32px;text-align:center;">
              <h1 style="margin:0 0 8px 0;font-size:22px;font-weight:800;color:#fbbf24;letter-spacing:-0.5px;">NaagMoney</h1>
              <p style="margin:0;font-size:12px;color:#64748b;font-weight:600;letter-spacing:1px;text-transform:uppercase;">Harvest. Hunt. Playoff.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 32px 32px 32px;">
              <p style="margin:0 0 16px 0;font-size:15px;color:#cbd5e1;">Hi ${params.playerName},</p>
              <p style="margin:0 0 16px 0;font-size:15px;color:#cbd5e1;">Verify your email to secure your account and claim your <strong style="color:#fbbf24;">+850 chip bonus</strong>.</p>
              <table width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0;">
                <tr>
                  <td align="center">
                    <a href="${params.verifyUrl}" style="display:inline-block;padding:14px 32px;background:#fbbf24;color:#0a0a0f;font-weight:700;font-size:14px;text-decoration:none;border-radius:10px;letter-spacing:0.3px;">Verify my email</a>
                  </td>
                </tr>
              </table>
              <p style="margin:24px 0 0 0;font-size:13px;color:#64748b;">Or paste this link into your browser:</p>
              <p style="margin:0 0 24px 0;font-size:12px;color:#475569;word-break:break-all;font-family:monospace;">${params.verifyUrl}</p>
              <p style="margin:0;font-size:13px;color:#64748b;border-top:1px solid #1e1e2e;padding-top:20px;">This link expires in 24 hours. If you didn't create a NaagMoney account, you can safely ignore this email.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
