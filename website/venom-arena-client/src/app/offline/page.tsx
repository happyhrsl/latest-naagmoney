// NaagMoney — Next.js offline route (P1-APPLE-43-47, Part A).
//
// The Capacitor native bundle ships public/offline.html (the bundled
// fallback shown when server.url is unreachable). The web build serves
// THIS page from /offline via the service worker's navigation-fallback
// chain (see public/sw.js → PRECACHE includes '/offline').
//
// Both pages render the SAME branded content so the app presents a
// consistent, non-blank offline shell everywhere — Apple 4.3/4.7
// compliance: the app has meaningful standalone value (game summary +
// how-to-play preview + retry) even when the live matchmaking server
// is unreachable.
//
// Server component on purpose — no data, no hooks, no client JS, so it
// renders in any environment and precaches into the SW shell cache.
import Link from 'next/link';
import { SupportEmailLink } from '@/components/support-email-link';
import { RefreshCw, WifiOff, ShieldCheck, Gamepad2 } from 'lucide-react';

export const metadata = {
  title: 'Offline — NaagMoney',
  description: 'NaagMoney is offline. Reconnect to continue.',
  robots: { index: false, follow: false },
};

export default function OfflinePage() {
  return (
    <main
      role="main"
      aria-busy="false"
      className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-[#0a0a0f] px-4 py-8 text-center sm:px-6"
      style={{
        // Match the radial glow from public/offline.html so the two pages
        // are visually identical (the SW fallback hands a navigator from
        // the React route to this exact look).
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
        <WifiOff className="h-9 w-9 text-emerald-400" />
      </div>

      {/* Wordmark */}
      <div className="flex flex-col items-center gap-1">
        <h1 className="bg-gradient-to-r from-amber-200 via-amber-500 to-emerald-400 bg-clip-text text-2xl font-black uppercase tracking-[0.04em] text-transparent sm:text-3xl">
          NaagMoney
        </h1>
        <p className="text-[11px] font-semibold uppercase tracking-[0.34em] text-slate-400">
          Championship Multiplayer
        </p>
      </div>

      {/* Status pill */}
      <div
        role="status"
        aria-live="polite"
        className="inline-flex items-center gap-2 rounded-full border border-red-500/30 bg-red-500/10 px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-red-400"
      >
        <span aria-hidden className="h-[7px] w-[7px] animate-pulse rounded-full bg-red-500" />
        You&rsquo;re offline · Reconnect to continue
      </div>

      <p className="max-w-[460px] text-[15px] font-semibold leading-snug text-slate-50 sm:text-base">
        Live matchmaking needs an active connection. Your banked chips are
        safe &mdash; reconnect to slide back into the arena.
      </p>

      {/* Retry button — reloads the route, which re-fetches from the live
          origin; if still offline the SW fallback hands back this page. */}
      <Link
        href="/"
        className="inline-flex w-full max-w-[360px] items-center justify-center gap-2 rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-600 px-5 py-3.5 text-sm font-extrabold uppercase tracking-[0.05em] text-white shadow-[0_8px_22px_rgba(16,185,129,0.30)] transition active:scale-[0.97]"
      >
        <RefreshCw className="h-4 w-4" aria-hidden />
        Retry Connection
      </Link>

      {/* Two-up: what the game is + how to play. Provides standalone value
          offline (Apple 4.3/4.7). */}
      <div className="mt-2 grid w-full max-w-[720px] grid-cols-1 gap-3 text-left sm:grid-cols-2">
        {/* What is NaagMoney */}
        <section className="rounded-2xl border border-slate-700/55 bg-slate-900/70 p-4">
          <div className="mb-2.5 flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.08em] text-emerald-300">
            <ShieldCheck className="h-4 w-4 text-emerald-300" aria-hidden />
            What is NaagMoney?
          </div>
          <p className="text-[13px] font-medium leading-snug text-slate-200">
            A real-time multiplayer snake battle arena &mdash; classic .io-style
            PvP with championships, cosmetics, and a season pass.
          </p>
          <p className="mt-2 text-[12.5px] leading-[1.55] text-slate-300">
            Pick a tier, <span className="font-bold text-amber-200">enter</span> with chips,
            harvest food orbs and the star-chips dropped by fallen snakes, and{' '}
            <span className="font-bold text-amber-200">extract</span> to bank your haul
            before someone cuts you off. 30 arena tiers scale the stakes from 10 chips to
            a billion. Every online arena runs 500 live snakes &mdash; real players slot
            in on top of AI that respawns to keep the floor full.
          </p>
        </section>

        {/* How to play (rules preview) */}
        <section className="rounded-2xl border border-slate-700/55 bg-slate-900/70 p-4">
          <div className="mb-2.5 flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.08em] text-amber-400">
            <Gamepad2 className="h-4 w-4 text-amber-400" aria-hidden />
            How to Play (preview)
          </div>
          <ul className="flex flex-col gap-1.5 text-[12.5px] leading-[1.55] text-slate-300">
            <li className="flex gap-2">
              <span aria-hidden className="text-emerald-400">▸</span>
              <span>
                <span className="font-bold text-amber-200">Steer:</span> move the cursor / drag
                the joystick (mobile) / WASD or arrows.
              </span>
            </li>
            <li className="flex gap-2">
              <span aria-hidden className="text-emerald-400">▸</span>
              <span>
                <span className="font-bold text-amber-200">Boost:</span> hold the on-screen
                button, a second finger, Space, or left-click. Costs mass.
              </span>
            </li>
            <li className="flex gap-2">
              <span aria-hidden className="text-emerald-400">▸</span>
              <span>
                <span className="font-bold text-amber-200">Extract:</span> hold the EXTRACT
                button or E / right-click for 3s. Steer and the ring resets.
              </span>
            </li>
            <li className="flex gap-2">
              <span aria-hidden className="text-emerald-400">▸</span>
              <span>
                <span className="font-bold text-amber-200">Objective:</span> grow long, collect
                star-chips, and bank before a bigger snake cuts you off.
              </span>
            </li>
            <li className="flex gap-2">
              <span aria-hidden className="text-emerald-400">▸</span>
              <span>
                <span className="font-bold text-amber-200">Boundary:</span> the circular map edge
                is lethal &mdash; boosting into it kills instantly.
              </span>
            </li>
          </ul>
          <p className="mt-2 text-[11px] text-slate-500">
            Full rules are available in the in-game Rules panel once you&rsquo;re online.
          </p>
        </section>
      </div>

      <div aria-hidden className="h-px w-3/5 max-w-[360px] bg-gradient-to-r from-transparent via-emerald-500/45 to-transparent" />

      <p className="max-w-[520px] text-[11px] leading-relaxed text-slate-500">
        Banked chips and championship progress are stored server-side and are
        unaffected by this outage. Need help?{' '}
        <SupportEmailLink className="border-b border-dotted border-emerald-300/40 text-emerald-300 hover:text-emerald-200" />
      </p>
    </main>
  );
}
