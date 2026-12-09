'use client';

import { useEffect, useState, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { Loader2, CheckCircle2, XCircle } from 'lucide-react';

// NaagMoney email verification landing page.
// The send-verification email contains a link to /verify-email?token=TOKEN.
// This page reads the token, POSTs it to /api/auth/verify-email, and shows
// a success (chip bonus granted) or error state, then redirects to the
// dashboard. Split into a wrapper + inner component so useSearchParams()
// can be wrapped in Suspense (Next.js 15 requirement for static export).

function VerifyEmailInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const token = searchParams.get('token');
  const [status, setStatus] = useState<'loading' | 'success' | 'error' | 'expired'>('loading');
  const [message, setMessage] = useState('');
  const [bonus, setBonus] = useState<number | null>(null);

  useEffect(() => {
    if (!token) {
      setStatus('error');
      setMessage('No verification token found. Check the link in your email.');
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/auth/verify-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });
        const data = await res.json();
        if (cancelled) return;
        if (res.ok && data.verified) {
          setStatus('success');
          setBonus(data.bonusGranted ? data.bonusAmount ?? null : null);
          setMessage(data.bonusGranted
            ? 'Email verified! Your chip bonus has been added to your account.'
            : 'Email verified successfully.');
          // Redirect to the dashboard after 3s
          setTimeout(() => router.push('/'), 3000);
        } else if (res.status === 410) {
          setStatus('expired');
          setMessage(data.error || 'Token expired. Please request a new one.');
        } else {
          setStatus('error');
          setMessage(data.error || 'Verification failed.');
        }
      } catch {
        if (!cancelled) {
          setStatus('error');
          setMessage('Network error. Try again.');
        }
      }
    })();
    return () => { cancelled = true; };
  }, [token, router]);

  return (
    <div className="min-h-dvh flex items-center justify-center px-4 bg-[#0a0a0f]">
      <div className="w-full max-w-sm bg-[#111118] border border-[#1e1e2e] rounded-2xl p-8 flex flex-col items-center gap-4 text-center">
        <h1 className="text-xl font-bold text-[#fbbf24] tracking-tight">NaagMoney</h1>
        <p className="text-[11px] text-slate-500 font-semibold tracking-widest uppercase">Email Verification</p>

        {status === 'loading' && (
          <>
            <Loader2 className="w-10 h-10 text-amber-400 animate-spin" />
            <p className="text-sm text-slate-400">Verifying your email…</p>
          </>
        )}

        {status === 'success' && (
          <>
            <CheckCircle2 className="w-12 h-12 text-green-400" />
            <p className="text-sm text-green-300 font-semibold">Verified!</p>
            <p className="text-sm text-slate-400">{message}</p>
            {bonus !== null && (
              <div className="w-full bg-green-500/10 border border-green-500/20 rounded-lg p-3 mt-1">
                <span className="text-xs text-green-400/70 font-mono uppercase">Bonus</span>
                <div className="text-lg font-bold text-green-400 font-mono">+{bonus.toLocaleString()}c</div>
              </div>
            )}
            <p className="text-[11px] text-slate-500 mt-2">Redirecting to the dashboard…</p>
          </>
        )}

        {status === 'expired' && (
          <>
            <XCircle className="w-12 h-12 text-amber-400" />
            <p className="text-sm text-amber-300 font-semibold">Link Expired</p>
            <p className="text-sm text-slate-400">{message}</p>
            <a href="/" className="text-xs text-amber-400 hover:text-amber-300 underline mt-2">Back to NaagMoney</a>
          </>
        )}

        {status === 'error' && (
          <>
            <XCircle className="w-12 h-12 text-red-400" />
            <p className="text-sm text-red-300 font-semibold">Verification Failed</p>
            <p className="text-sm text-slate-400">{message}</p>
            <a href="/" className="text-xs text-amber-400 hover:text-amber-300 underline mt-2">Back to NaagMoney</a>
          </>
        )}
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={
      <div className="min-h-dvh flex items-center justify-center bg-[#0a0a0f]">
        <Loader2 className="w-8 h-8 text-amber-400 animate-spin" />
      </div>
    }>
      <VerifyEmailInner />
    </Suspense>
  );
}
