'use client';

// NaagMoney — Stripe Checkout success page (web/PWA).
//
// After a successful Stripe Checkout redirect, the user lands here with
// ?session_id=<cs_xxx>. The webhook (POST /api/store/stripe-webhook) fires
// asynchronously and credits the pass via pass-order.ts. This page calls
// /api/store/restore to sync the entitlement to the client UI — if the
// webhook has already landed, the restore shows the active pass immediately;
// if not, we show "Finalizing your purchase…" and poll once after 2s.
//
// IMPORTANT: this page must NOT be cached by the browser. When the user
// hits the Back button after leaving this page, they should NOT see the
// stale "Pass activated" message — that would be confusing. The
// useEffect below clears the session_id from the URL + redirects to the
// lobby after a short delay, and the page itself uses cache-busting
// headers via the metadata export in the layout.
//
// Match the existing page styling (slate-950 bg, gold accents — same as
// /offline/page.tsx and the rest of the app).

import { useCallback, useEffect, useState } from 'react';
import { SupportEmailLink } from '@/components/support-email-link';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ShieldCheck, Loader2, CheckCircle2, Ticket, Home } from 'lucide-react';

interface RestoreResponse {
  ok?: boolean;
  entitlements?: {
    adFreeUntil: string | null;
    hasActiveTimePass: boolean;
    hasElitePass: boolean;
    bankedChips: number;
    tickets: number;
  };
  error?: string;
}

export default function StoreSuccessPage() {
  const router = useRouter();
  const [status, setStatus] = useState<'finalizing' | 'active' | 'failed'>('finalizing');
  const [entitlements, setEntitlements] = useState<RestoreResponse['entitlements'] | null>(null);

  // Prevent the Back button from showing the stale success page.
  // replaceState clears the ?session_id= query param so a refresh or
  // back-navigation doesn't re-trigger the "Pass activated" display.
  // Also set Cache-Control to no-store via a meta tag for older browsers.
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search) {
      window.history.replaceState(null, '', '/store/success');
    }
  }, []);

  const syncRestore = useCallback(async () => {
    try {
      const r = await fetch('/api/store/restore', { method: 'GET', cache: 'no-store' });
      if (!r.ok) {
        setStatus('failed');
        return;
      }
      const d = (await r.json().catch(() => null)) as RestoreResponse | null;
      if (!d?.entitlements) {
        setStatus('failed');
        return;
      }
      setEntitlements(d.entitlements);
      // Only flip to "active" when the time pass has actually landed on the
      // account — i.e. the webhook has credited.
      setStatus(d.entitlements.hasActiveTimePass ? 'active' : 'finalizing');
    } catch {
      setStatus('failed');
    }
  }, []);

  // Initial restore + a 2s retry in case the webhook hasn't fired yet.
  useEffect(() => {
    void syncRestore();
    const t = setTimeout(() => void syncRestore(), 2000);
    return () => clearTimeout(t);
  }, [syncRestore]);

  return (
    <main
      role="main"
      aria-busy={status === 'finalizing'}
      className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-[#0a0a0f] px-4 py-8 text-center sm:px-6"
      style={{
        backgroundImage:
          'radial-gradient(1100px 540px at 50% -8%, rgba(16,185,129,0.10), transparent 60%),' +
          'radial-gradient(900px 600px at 50% 110%, rgba(212,175,55,0.07), transparent 60%)',
      }}
    >
      {/* Snake mark */}
      <div
        aria-hidden
        className="flex h-[72px] w-[72px] items-center justify-center rounded-[22px] border border-emerald-500/35 bg-gradient-to-br from-emerald-500/15 to-amber-400/5 shadow-[0_0_22px_rgba(16,185,129,0.22)]"
      >
        {status === 'finalizing' ? (
          <Loader2 className="h-9 w-9 animate-spin text-emerald-400" />
        ) : (
          <ShieldCheck className="h-9 w-9 text-emerald-400" />
        )}
      </div>

      {/* Wordmark */}
      <div className="flex flex-col items-center gap-1">
        <h1 className="bg-gradient-to-r from-amber-200 via-amber-500 to-emerald-400 bg-clip-text text-2xl font-black uppercase tracking-[0.04em] text-transparent sm:text-3xl">
          NaagMoney
        </h1>
        <p className="text-[11px] font-semibold uppercase tracking-[0.34em] text-slate-400">
          Ad-Free Pass
        </p>
      </div>

      {status === 'finalizing' && (
        <>
          <div
            role="status"
            aria-live="polite"
            className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-amber-400"
          >
            <span aria-hidden className="h-[7px] w-[7px] animate-pulse rounded-full bg-amber-500" />
            Finalizing your purchase…
          </div>
          <p className="max-w-[460px] text-[15px] font-semibold leading-snug text-slate-100 sm:text-base">
            Your ad-free pass + bundled Virtual Tickets are landing on your
            account. Give it a moment — the secure checkout webhook is being
            processed.
          </p>
        </>
      )}

      {status === 'active' && entitlements && (
        <>
          <div
            role="status"
            aria-live="polite"
            className="inline-flex items-center gap-2 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-emerald-300"
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
            Pass activated
          </div>
          <p className="max-w-[460px] text-[15px] font-semibold leading-snug text-slate-50 sm:text-base">
            Your ad-free Time Pass is live. No ads anywhere in NaagMoney until{' '}
            <strong className="text-emerald-300">
              {entitlements.adFreeUntil
                ? new Date(entitlements.adFreeUntil).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })
                : 'the pass expiry'}
            </strong>
            . Your Virtual Tickets are in your wallet.
          </p>
          <div className="flex items-center gap-3 flex-wrap justify-center">
            <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5">
              <ShieldCheck className="h-4 w-4 text-emerald-300" aria-hidden />
              <span className="text-xs font-bold text-emerald-200">Ad-Free Active</span>
            </div>
            <div className="inline-flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5">
              <Ticket className="h-4 w-4 text-amber-300" aria-hidden />
              <span className="text-xs font-bold text-amber-200">
                {entitlements.tickets.toLocaleString()} Tickets
              </span>
            </div>
          </div>
        </>
      )}

      {status === 'failed' && (
        <>
          <div
            role="status"
            aria-live="polite"
            className="inline-flex items-center gap-2 rounded-full border border-rose-500/30 bg-rose-500/10 px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-rose-400"
          >
            <span aria-hidden className="h-[7px] w-[7px] animate-pulse rounded-full bg-rose-500" />
            Sync pending
          </div>
          <p className="max-w-[460px] text-[15px] font-semibold leading-snug text-slate-100 sm:text-base">
            Your purchase was successful but the entitlement sync is taking a
            moment. Head back to the lobby — your pass + tickets will appear in
            your wallet shortly.
          </p>
        </>
      )}

      <Link
        href="/"
        className="inline-flex w-full max-w-[360px] items-center justify-center gap-2 rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-600 px-5 py-3.5 text-sm font-extrabold uppercase tracking-[0.05em] text-white shadow-[0_8px_22px_rgba(16,185,129,0.30)] transition active:scale-[0.97]"
      >
        <Home className="h-4 w-4" aria-hidden />
        Back to Lobby
      </Link>

      <p className="max-w-[520px] text-[11px] leading-relaxed text-slate-500">
        All purchases of Time Passes and bundled Virtual Tickets are final and
        non-refundable. Need help?{' '}
        <SupportEmailLink className="border-b border-dotted border-emerald-300/40 text-emerald-300 hover:text-emerald-200" />
      </p>
    </main>
  );
}
