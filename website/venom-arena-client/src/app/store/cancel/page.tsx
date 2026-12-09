// NaagMoney — Stripe Checkout cancel page (web/PWA).
//
// The user clicked "Back" / closed the Stripe Checkout page before completing
// the payment. No charge, no credit — just send them back to the lobby with
// a clear "you can try again" message. Matches the styling of /store/success
// and the rest of the app (slate-950 bg, gold accents).

import Link from 'next/link';
import { SupportEmailLink } from '@/components/support-email-link';
import { XCircle, Home } from 'lucide-react';

export const metadata = {
  title: 'Purchase cancelled — NaagMoney',
  description: 'Your purchase was cancelled. You can try again anytime.',
  robots: { index: false, follow: false },
};

export default function StoreCancelPage() {
  return (
    <main
      role="main"
      aria-busy="false"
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
        className="flex h-[72px] w-[72px] items-center justify-center rounded-[22px] border border-rose-500/35 bg-gradient-to-br from-rose-500/15 to-amber-400/5 shadow-[0_0_22px_rgba(244,63,94,0.18)]"
      >
        <XCircle className="h-9 w-9 text-rose-400" />
      </div>

      {/* Wordmark */}
      <div className="flex flex-col items-center gap-1">
        <h1 className="bg-gradient-to-r from-amber-200 via-amber-500 to-emerald-400 bg-clip-text text-2xl font-black uppercase tracking-[0.04em] text-transparent sm:text-3xl">
          NaagMoney
        </h1>
        <p className="text-[11px] font-semibold uppercase tracking-[0.34em] text-slate-400">
          Checkout Cancelled
        </p>
      </div>

      {/* Status pill */}
      <div
        role="status"
        aria-live="polite"
        className="inline-flex items-center gap-2 rounded-full border border-slate-600/40 bg-slate-700/30 px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-slate-300"
      >
        <span aria-hidden className="h-[7px] w-[7px] rounded-full bg-slate-500" />
        No charge · You can try again anytime
      </div>

      <p className="max-w-[460px] text-[15px] font-semibold leading-snug text-slate-100 sm:text-base">
        Your purchase was cancelled before any payment was processed. No charge
        was made, and no pass or tickets were added to your account. You can
        head back to the lobby and try again whenever you&rsquo;re ready.
      </p>

      <Link
        href="/"
        className="inline-flex w-full max-w-[360px] items-center justify-center gap-2 rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-600 px-5 py-3.5 text-sm font-extrabold uppercase tracking-[0.05em] text-white shadow-[0_8px_22px_rgba(16,185,129,0.30)] transition active:scale-[0.97]"
      >
        <Home className="h-4 w-4" aria-hidden />
        Back to Lobby
      </Link>

      <p className="max-w-[520px] text-[11px] leading-relaxed text-slate-500">
        Only ad-free Time Passes are sold for real money. Chips and Virtual
        Tickets are never sold for real money — they&rsquo;re earned through
        gameplay and free rewarded ads. Need help?{' '}
        <SupportEmailLink className="border-b border-dotted border-emerald-300/40 text-emerald-300 hover:text-emerald-200" />
      </p>
    </main>
  );
}
