import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { sendEmail } from '@/lib/email';
import { randomBytes, createHash } from 'crypto';

// In-memory rate limiting: email -> { count, firstAt }
const forgotAttempts = new Map<string, { count: number; firstAt: number }>();
const MAX_ATTEMPTS = 3;
const WINDOW_MS = 60 * 60 * 1000; // 1 hour

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body.email || '').toLowerCase().trim();

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'A valid email address is required.' }, { status: 400 });
    }

    // Rate limiting
    const now = Date.now();
    const attempt = forgotAttempts.get(email);
    if (attempt) {
      if (now - attempt.firstAt > WINDOW_MS) {
        forgotAttempts.delete(email);
      } else if (attempt.count >= MAX_ATTEMPTS) {
        const remainingMin = Math.ceil((WINDOW_MS - (now - attempt.firstAt)) / 60000);
        return NextResponse.json(
          { error: `Too many attempts. Try again in ${remainingMin} minute(s).` },
          { status: 429 },
        );
      }
    }

    // Find the player by email
    const player = await db.player.findUnique({ where: { email } });

    // Always return the same generic message regardless of whether the email
    // exists — prevents email enumeration attacks
    const genericResponse = NextResponse.json({
      ok: true,
      message: 'If an account with that email exists, a password reset link has been sent.',
    });

    if (!player) {
      // Email doesn't exist — silently return success (don't reveal)
      return genericResponse;
    }

    // Increment attempt counter
    const existing = forgotAttempts.get(email);
    if (existing && now - existing.firstAt <= WINDOW_MS) {
      existing.count++;
    } else {
      forgotAttempts.set(email, { count: 1, firstAt: now });
    }

    // Generate a secure random token
    const token = randomBytes(32).toString('hex');
    const expires = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes

    // SECOND-AUDIT #10: store only a SHA-256 HASH of the reset token. A DB
    // leak used to yield live takeover links; with the hash, the raw token
    // exists only in the email. Same model as password hashing.
    const tokenHash = createHash('sha256').update(token).digest('hex');

    // Save token to player
    await db.player.update({
      where: { id: player.id },
      data: {
        passwordResetToken: tokenHash,
        passwordResetExpires: expires,
      },
    });

    // Send the reset email
    const resetUrl = `https://naagmoney.com/reset-password?token=${token}`;
    const html = passwordResetEmailHtml({
      playerName: player.name,
      resetUrl,
    });

    await sendEmail({
      to: email,
      subject: 'Reset your NaagMoney password',
      html,
      from: 'NaagMoney <support@naagmoney.com>',
    });

    return genericResponse;
  } catch (e) {
    console.error('[forgot-password/send] error', e);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}

function passwordResetEmailHtml(params: { playerName: string; resetUrl: string }): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Reset your password — NaagMoney</title>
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
              <p style="margin:0 0 16px 0;font-size:15px;color:#cbd5e1;">You requested a password reset. Click the button below to set a new password:</p>
              <table width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0;">
                <tr>
                  <td align="center">
                    <a href="${params.resetUrl}" style="display:inline-block;padding:14px 32px;background:#fbbf24;color:#0a0a0f;font-weight:700;font-size:14px;text-decoration:none;border-radius:10px;letter-spacing:0.3px;">Reset my password</a>
                  </td>
                </tr>
              </table>
              <p style="margin:24px 0 0 0;font-size:13px;color:#64748b;">Or paste this link into your browser:</p>
              <p style="margin:0 0 24px 0;font-size:12px;color:#475569;word-break:break-all;font-family:monospace;">${params.resetUrl}</p>
              <p style="margin:0;font-size:13px;color:#64748b;border-top:1px solid #1e1e2e;padding-top:20px;">This link expires in 30 minutes. If you didn't request a password reset, you can safely ignore this email.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
