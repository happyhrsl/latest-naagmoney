'use client';

// ============================================================================
// /oauth-native — OAuth return landing for the NATIVE app (Google/Facebook)
// ============================================================================
// The OAuth callback 302s here with a one-time exchange code instead of a
// session cookie (the cookie would land in the OS browser jar, not the
// app's). This page immediately forwards to the naagmoney:// deep link so
// the OS hands the code back to the app (AuthScreen exchanges it at
// POST /api/auth/native-exchange). If the deep link can't open (app not
// installed / browser blocked the scheme), this page stays visible with a
// clear message instead of a dead white screen.

import { useEffect, useState } from 'react';

type Phase =
  | { kind: 'loading' }
  | { kind: 'ok' }
  | { kind: 'error'; message: string }
  | { kind: 'idle' };

export default function OAuthNativePage() {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const error = params.get('error');
    if (code) {
      setPhase({ kind: 'ok' });
      // Forward the one-time code to the app via the deep link. replace()
      // so the code never lingers in the browser history.
      window.location.replace(
        `naagmoney://oauth-exchange?code=${encodeURIComponent(code)}`,
      );
    } else if (error) {
      setPhase({
        kind: 'error',
        message:
          error === 'account_banned'
            ? 'This account has been banned for violating fair-play rules.'
            : error === 'email_unverified'
              ? 'Your Google email is not verified — use a verified Google account.'
              : error === 'account_already_linked'
                ? 'This email is already linked to a different sign-in method.'
                : 'Google sign-in could not be completed. Please try again.',
      });
    } else {
      setPhase({ kind: 'idle' });
    }
  }, []);

  return (
    <main
      style={{
        minHeight: '100vh',
        background: 'linear-gradient(180deg, #1a0f00 0%, #0f0700 100%)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      <div
        style={{
          maxWidth: 420,
          width: '100%',
          background: 'rgba(0,0,0,0.6)',
          border: '1px solid rgba(245,158,11,0.25)',
          borderRadius: 16,
          padding: 28,
          textAlign: 'center',
        }}
      >
        <div style={{ fontSize: 28, fontWeight: 900, color: '#f59e0b', letterSpacing: 2 }}>
          NAAGMONEY
        </div>
        {phase.kind === 'ok' || phase.kind === 'loading' ? (
          <>
            <p style={{ color: '#fde68a', marginTop: 16, fontSize: 15, fontWeight: 600 }}>
              Login successful — returning to the app…
            </p>
            <p style={{ color: 'rgba(255,255,255,0.6)', marginTop: 8, fontSize: 13 }}>
              If nothing happens, open the NaagMoney app manually.
            </p>
            <a
              href="naagmoney://oauth-exchange"
              style={{
                display: 'inline-block',
                marginTop: 16,
                background: '#f59e0b',
                color: '#1a1206',
                fontWeight: 800,
                fontSize: 13,
                padding: '10px 22px',
                borderRadius: 999,
                textDecoration: 'none',
              }}
            >
              Open NaagMoney
            </a>
          </>
        ) : phase.kind === 'error' ? (
          <>
            <p style={{ color: '#f87171', marginTop: 16, fontSize: 15, fontWeight: 600 }}>
              Sign-in failed
            </p>
            <p style={{ color: 'rgba(255,255,255,0.75)', marginTop: 8, fontSize: 13 }}>
              {phase.message}
            </p>
            <p style={{ color: 'rgba(255,255,255,0.5)', marginTop: 12, fontSize: 12 }}>
              Close this page and try again from the app.
            </p>
          </>
        ) : (
          <p style={{ color: 'rgba(255,255,255,0.75)', marginTop: 16, fontSize: 14 }}>
            Return to the NaagMoney app to continue.
          </p>
        )}
      </div>
    </main>
  );
}
