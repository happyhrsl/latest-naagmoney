'use client';

// Ad-Free — NaagMoney's pass & referrals hub (renamed from "The Vault",
// 2026-09-05: the real-money chip-pack store was retired and fully removed).
//
// Tab 1 "Ad-Free Passes": the Global USD One-Time Pass Matrix. Buying a pass
//   grants the ad-free entitlement (stacking time) + bundled Virtual Tickets
//   upfront. Real-money IAP via Google Play / App Store, verified server-side.
// Tab 2 "Referrals": share a referral code — both players earn chips once the
//   referred player completes REFERRAL_MATCH_THRESHOLD matches. Live status
//   list (pending → claimed) from /api/player/referral.
// (Promo code redemption + Daily Reward Ads moved to the Claims panel's
//   "Bonus" tab on 2026-09-05 — they are free rewards, not store items.)

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import {
  REFERRAL_REWARD,
  REFERRAL_MATCH_THRESHOLD,
} from '@/lib/game-config';
import { isNativeApp, nativeBillingAvailable, purchasePassAndVerify, IapError } from '@/lib/iap';
import { PASS_PLANS, PASS_LEGAL_TEXT, formatUsd, webPassPurchaseEnabled } from '@/lib/pass-catalog';
import {
  GlowBlob,
  MicroLabel,
  PanelSkeleton,
  NotSignedIn,
  notify,
  type ToastFn,
} from './_panel-primitives';
import {
  Coins,
  Loader2,
  Info,
  ShieldAlert,
  CreditCard,
  Users,
  Copy,
  Smartphone,
  ShieldCheck,
  Ticket,
  Crown,
  Check,
  RefreshCw,
} from 'lucide-react';

interface AdFreeProps {
  onToast?: ToastFn;
}

type AdFreeTab = 'passes' | 'refer';

export function AdFree({ onToast }: AdFreeProps) {
  const { player, loading, refresh } = useAuth();
  const [tab, setTab] = useState<AdFreeTab>('passes');
  const [busyId, setBusyId] = useState<string | null>(null);
  // Time Pass status (GET /api/store/verify-pass) — server truth for the
  // ad-free expiry and the ticket balance.
  const [passStatus, setPassStatus] = useState<{ passActive: boolean; adFreeUntil: string | null; tickets: number } | null>(null);
  // P2-FETCH-ERRORS: surface verify-pass fetch failures instead of leaving
  // passStatus=null silently (the wallet card would render blank/0 with no
  // indication the fetch failed). Cleared on a successful refetch.
  const [verifyError, setVerifyError] = useState<string | null>(null);

  // Fetch the Time-Pass status from the server. Used both for the mount-time
  // fetch and the Retry button — surfaces network / non-2xx / bad-JSON
  // failures to `verifyError` so the wallet card can render a retry prompt.
  // (P2-FETCH-ERRORS)
  const verifyPass = useCallback(async () => {
    if (!player) return;
    try {
      const r = await fetch('/api/store/verify-pass');
      if (!r.ok) { setVerifyError("Couldn't verify pass — Retry"); return; }
      const d = await r.json().catch(() => null) as
        { passActive?: boolean; adFreeUntil?: string | null; tickets?: number } | null;
      if (!d) { setVerifyError("Couldn't verify pass — Retry"); return; }
      setPassStatus({ passActive: d.passActive ?? false, adFreeUntil: d.adFreeUntil ?? null, tickets: d.tickets ?? 0 });
      setVerifyError(null);
    } catch {
      setVerifyError("Couldn't verify pass — Retry");
    }
  }, [player]);

  // Mount-time verify — kicked off whenever `player` resolves (the dep on
  // `verifyPass` re-fires whenever `player` changes inside its closure).
  // `player` is also listed explicitly so the linter can see the direct
  // dependency — it doesn't double-fire (verifyPass recreates + player
  // change collapse into one effect run per render). (P2-FETCH-ERRORS)
  useEffect(() => {
    if (!player) return;
    void verifyPass();
  }, [verifyPass, player]);

  if (loading) return <PanelSkeleton count={4} height="h-44" />;
  if (!player) return <NotSignedIn />;

  const inApp = isNativeApp() && nativeBillingAvailable();
  const currentPlayer = player;

  async function handleBuyPass(sku: string, productId: string) {
    if (!inApp) {
      // Web/PWA branch — Stripe Checkout (if the operator has enabled it).
      // Mirrors the server-authoritative native flow: this route creates a
      // Checkout Session, the frontend redirects to Stripe's hosted page,
      // Stripe POSTs to /api/store/stripe-webhook (signed), the server
      // credits via the SAME pass-order.ts path used by native IAP.
      //
      // When Stripe isn't configured, fall back to the legacy notice.
      if (!webPassPurchaseEnabled()) {
        notify(
          'Time Passes are purchased inside the NaagMoney Android/iOS app (Google Play / App Store billing).',
          'info',
          onToast,
        );
        return;
      }
      setBusyId(sku);
      try {
        const r = await fetch('/api/store/create-checkout-session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sku }),
        });
        if (!r.ok) {
          const d = (await r.json().catch(() => null)) as { error?: string } | null;
          notify(
            d?.error ?? 'Could not start checkout. Please try again.',
            'error',
            onToast,
          );
          return;
        }
        const d = (await r.json().catch(() => null)) as { url?: string; instant?: boolean; ticketsGranted?: number; adFreeUntil?: string } | null;
        if (!d?.url) {
          notify('Could not start checkout. Please try again.', 'error', onToast);
          return;
        }
        if (d.instant) {
          const plan = PASS_PLANS.find((p) => p.id === sku);
          notify(
            `Time Pass activated! Ad-free for ${plan?.label || 'pass'} + ${plan?.tickets ?? ''} Virtual Tickets added.`,
            'success',
            onToast,
          );
          await refresh();
          await verifyPass();
        }
        // Redirect to Stripe Checkout or /store/success
        window.location.assign(d.url);
      } catch {
        notify('Network error. Please try again.', 'error', onToast);
      } finally {
        setBusyId(null);
      }
      return;
    }
    setBusyId(sku);
    try {
      // Server verifies the store receipt and applies the entitlement
      // idempotently (stacking adFreeUntil + upfront tickets) — the server
      // response is the only source of truth.
      const result = await purchasePassAndVerify(sku, productId, currentPlayer.id);
      setPassStatus({
        passActive: true,
        adFreeUntil: result.adFreeUntil,
        tickets: result.tickets,
      });
      notify(
        result.alreadyCredited
          ? 'Pass already active on this account.'
          : `Time Pass activated! Ad-free for the pass duration + ${result.ticketsGranted} Virtual Tickets added.`,
        'success',
        onToast,
      );
      await refresh();
    } catch (e) {
      if (e instanceof IapError) {
        if (e.code !== 'PAYMENT_CANCELLED') notify(e.message, 'error', onToast);
      } else {
        notify('Network error. If you were charged, your pass activates automatically on next app start.', 'error', onToast);
      }
    } finally {
      setBusyId(null);
    }
  }

  const tabs: { id: AdFreeTab; label: string; icon: React.ReactNode }[] = [
    { id: 'passes', label: 'Ad-Free Passes', icon: <ShieldCheck className="w-3.5 h-3.5" /> },
    { id: 'refer', label: 'Referrals', icon: <Users className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="relative rounded-2xl border border-slate-800/80 bg-slate-900/60 shadow-md p-3 sm:p-5 overflow-hidden">
      <GlowBlob color="bg-emerald-500/10" className="-top-12 -right-12 w-56 h-56" />

      {/* Header — MOBILE-SPACING-FIX: tighter gaps on mobile (gap-2 mb-2 pb-2) to reduce vertical space waste; desktop keeps the original gap-3 mb-3 pb-3 */}
      <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2 pb-2 sm:gap-3 sm:mb-3 sm:pb-3 border-b border-slate-800">
        <div>
          <h2 className="text-base sm:text-lg font-sans font-black text-white tracking-tight flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 sm:w-5.5 sm:h-5.5 text-emerald-400" />
            Go Ad-Free
          </h2>
          <p className="text-[11px] sm:text-xs text-slate-400 mt-1 max-w-2xl flex items-center gap-1.5">
            <Info className="w-3 h-3 shrink-0" />
            One-time Time Passes remove every ad and bundle free Jade Corridor tickets. Or invite friends — you both earn chips. Ads never interrupt gameplay.
          </p>
        </div>
        {/* MOBILE-SPACING-FIX: badge row uses smaller padding on mobile (px-1.5 py-0.5) so 4-5 badges don't wrap to as many rows; desktop keeps px-3 py-1.5 */}
        <div className="flex items-center gap-1 sm:gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 px-1.5 py-0.5 sm:px-3 sm:py-1.5 rounded-lg sm:rounded-xl bg-amber-500/10 border border-amber-500/30 shrink-0">
            <Coins className="w-3 h-3 sm:w-4 sm:h-4 text-amber-400" />
            <div>
              <MicroLabel>Your Wallet</MicroLabel>
              <div className="font-mono font-bold text-amber-300 text-[11px] sm:text-sm">
                {player.bankedChips.toLocaleString('en-IN')}c
              </div>
            </div>
          </div>
          {passStatus?.passActive && (
            <div className="flex items-center gap-1.5 px-1.5 py-0.5 sm:px-3 sm:py-1.5 rounded-lg sm:rounded-xl bg-emerald-500/10 border border-emerald-500/30 shrink-0">
              <ShieldCheck className="w-3 h-3 sm:w-4 sm:h-4 text-emerald-400" />
              <div>
                <MicroLabel>Ad-Free Pass</MicroLabel>
                <div className="font-mono font-bold text-emerald-300 text-[11px] sm:text-sm">
                  until {passStatus.adFreeUntil ? new Date(passStatus.adFreeUntil).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—'}
                </div>
              </div>
            </div>
          )}
          {/* P2-FETCH-ERRORS: only surface the verify-pass error when no pass
              data has loaded yet — if passStatus is populated (an active pass
              was verified), the user already has their answer and a failed
              re-verify shouldn't overwrite the displayed wallet state. */}
          {verifyError && !passStatus && (
            <div className="flex items-center gap-1.5 px-1.5 py-0.5 sm:px-3 sm:py-1.5 rounded-lg sm:rounded-xl bg-rose-500/10 border border-rose-500/30 shrink-0">
              <ShieldAlert className="w-3 h-3 sm:w-4 sm:h-4 text-rose-400 shrink-0" />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void verifyPass()}
                  className="text-[11px] font-bold text-rose-300 hover:text-rose-200 transition flex items-center gap-1.5"
                  aria-label="Retry verifying your Time Pass status"
                >
                  <RefreshCw className="w-3 h-3" />
                  Couldn't verify pass — Retry
                </button>
              </div>
            </div>
          )}
          <div className="flex items-center gap-1.5 px-1.5 py-0.5 sm:px-3 sm:py-1.5 rounded-lg sm:rounded-xl bg-reward/10 border border-reward/30 shrink-0">
            <Ticket className="w-3 h-3 sm:w-4 sm:h-4 text-reward" />
            <div>
              <MicroLabel>Tickets</MicroLabel>
              <div className="font-mono font-bold text-reward text-[11px] sm:text-sm">
                {(passStatus?.tickets ?? 0).toLocaleString('en-IN')}
              </div>
            </div>
          </div>
          {/* Apple App Store Guideline 3.1.1: non-consumable IAP must have a
              Restore button. Time Passes grant a server-tracked ad-free
              entitlement (adFreeUntil) — this re-fetches it on reinstall /
              device switch without re-charging the user. */}
          <button
            onClick={async () => {
              try {
                const res = await fetch('/api/store/restore', { method: 'GET' });
                if (res.ok) {
                  const data = await res.json();
                  if (data.entitlements?.hasActiveTimePass) {
                    notify('Purchases restored — your Ad-Free Pass is active.', 'success');
                  } else {
                    notify('No active purchases to restore.', 'info');
                  }
                  // Refresh pass status so the UI reflects the restored state
                  setPassStatus((prev) => prev ? {
                    ...prev,
                    passActive: data.entitlements?.hasActiveTimePass ?? false,
                    adFreeUntil: data.entitlements?.adFreeUntil ?? null,
                    tickets: data.entitlements?.tickets ?? prev.tickets,
                  } : prev);
                } else {
                  notify('Could not restore purchases. Try again later.', 'error');
                }
              } catch {
                notify('Network error during restore.', 'error');
              }
            }}
            className="flex items-center gap-1 px-1.5 py-0.5 sm:px-3 sm:py-1.5 rounded-lg sm:rounded-xl bg-slate-700/40 border border-slate-600/40 hover:border-slate-500/60 transition text-[10px] sm:text-[11px] font-semibold text-slate-300 shrink-0"
            aria-label="Restore previous purchases"
          >
            <RefreshCw className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5" />
            Restore
          </button>
        </div>
      </div>

      {/* Ticket explainer — MOBILE-SPACING-FIX: tighter padding/gap on mobile */}
      <div className="relative mb-2 px-2.5 py-1.5 sm:mb-3 sm:px-3 sm:py-2 rounded-lg border border-info/30 bg-info/10 text-[10px] sm:text-[11px] text-info leading-snug flex items-start gap-2">
        <Ticket className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-reward shrink-0 mt-0.5" />
        <span><strong className="text-info">What are Tickets?</strong> Each ticket = one free entry (no Arena Entry, no ad) to the <strong className="text-info">Jade Corridor</strong> online arena — a 1,000-chip arena. Bundled with every Time Pass. Redeem at the arena join screen (Join with Ticket).</span>
      </div>

      {/* Tabs — MOBILE-SPACING-FIX: tighter gap on mobile */}
      <div className="relative flex items-center gap-2 mb-2 sm:mb-3 flex-wrap">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`flex items-center gap-1.5 px-2.5 py-1 sm:px-3.5 sm:py-2 rounded-lg sm:rounded-xl text-[10px] sm:text-xs font-bold transition-all border ${
              tab === t.id
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
            }`}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {/* ── Ad-Free Passes ─────────────────────────────────────────────── */}
      {tab === 'passes' && (
        <div className="relative">
          {!inApp && !webPassPurchaseEnabled() && (
            <div className="mb-2 p-2 sm:mb-3 sm:p-2.5 rounded-xl border border-info/30 bg-info/10 text-[11px] sm:text-xs text-info leading-relaxed flex items-start gap-2">
              <Smartphone className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-info shrink-0 mt-0.5" />
              <span>
                Time Passes are purchased via Google Play / App Store in-app billing inside the{' '}
                <strong>NaagMoney mobile app</strong>. Sign in with the same account and your pass + tickets
                appear here instantly.
              </span>
            </div>
          )}
          {!inApp && webPassPurchaseEnabled() && (
            <div className="mb-2 p-2 sm:mb-3 sm:p-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-[11px] sm:text-xs text-emerald-200 leading-relaxed flex items-start gap-2">
              <CreditCard className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-300 shrink-0 mt-0.5" />
              <span>
                <strong>Buy with card</strong> — secure checkout via Stripe. Your ad-free pass and bundled
                Virtual Tickets activate on this account instantly after the checkout completes. Apple App
                Store + Google Play users keep using the in-app billing flow inside the native app.
              </span>
            </div>
          )}

          {passStatus?.passActive && (
            <div className="mb-2 p-2 sm:mb-3 sm:p-2.5 rounded-xl border border-emerald-500/40 bg-emerald-950/20 text-[11px] sm:text-xs text-emerald-200 leading-relaxed flex items-start gap-2">
              <ShieldCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>
                <strong>Ad-Free Pass active</strong> — you see no ads anywhere until{' '}
                {passStatus.adFreeUntil ? new Date(passStatus.adFreeUntil).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'}.
                Buying another pass <strong>extends</strong> this date (time stacks) and adds its tickets immediately.
              </span>
            </div>
          )}

          {/* MOBILE-SPACING-FIX: tighter card gap on mobile */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-3">
            {PASS_PLANS.map((plan) => (
              <PassCard
                key={plan.id}
                sku={plan.id}
                label={plan.label}
                priceUsd={formatUsd(plan.priceUsd)}
                tickets={plan.tickets}
                hook={plan.hook}
                isBestSeller={plan.id === 'pass-3m'}
                busy={busyId === plan.id}
                onBuy={() => void handleBuyPass(plan.id, plan.productId)}
                buyCta={!inApp && webPassPurchaseEnabled() ? 'Buy with card' : 'Buy'}
              />
            ))}
          </div>

          <div className="mt-2 p-2 sm:mt-3 sm:p-2.5 rounded-xl border border-slate-800 bg-slate-950/60 text-[10px] text-slate-400 leading-relaxed flex items-start gap-2">
            <ShieldAlert className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-500 shrink-0 mt-0.5" />
            <span>{PASS_LEGAL_TEXT}</span>
          </div>

          <div className="mt-2 p-2 sm:mt-2.5 sm:p-2.5 rounded-xl border border-info/30 bg-info/10 text-[10px] text-info leading-relaxed flex items-start gap-2">
            <Ticket className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-reward shrink-0 mt-0.5" />
            <span>
              <strong>Virtual Tickets</strong> grant one completely free entry (no Arena Entry, no ad) to the{' '}
              <strong>Jade Corridor</strong> online arena each — a 1,000-chip arena. Redeem them from the arena join screen (Join with Ticket).
            </span>
          </div>
        </div>
      )}

      {/* ── Referrals ─────────────────────────────────────────────────── */}
      {tab === 'refer' && <ReferralTab onToast={onToast} />}
    </div>
  );
}

// ── Referrals ──────────────────────────────────────────────────────────
// Share a code → both players earn chips once the referred player completes
// REFERRAL_MATCH_THRESHOLD matches. Statuses mirror the backend Referral
// model: pending → claimed (nothing in between — a referral stays 'pending'
// until the 5th match pays both players). Guests see a register prompt (codes
// are issued to registered accounts only).

interface ReferralData {
  referralCode: string;
  hasReferrer: boolean;
  referrerName: string | null;
  referrerCode: string | null;
  referrals: Array<{ id: string; referredName: string; status: string; matchesPlayed: number; createdAt: string }>;
}

function ReferralTab({ onToast }: { onToast?: ToastFn }) {
  const { player } = useAuth();
  const [data, setData] = useState<ReferralData | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch('/api/player/referral')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: ReferralData | null) => {
        if (!cancelled) {
          setData(d);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [player?.id]);

  async function copyCode() {
    if (!data?.referralCode) return;
    try {
      await navigator.clipboard.writeText(data.referralCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      notify('Could not copy — please copy the code manually.', 'error', onToast);
    }
  }

  if (loading) return <PanelSkeleton count={2} height="h-28" />;

  if (!player?.email) {
    return (
      <div className="relative p-3 rounded-2xl border border-slate-800 bg-slate-950/60 text-center">
        <Users className="w-6 h-6 text-slate-500 mx-auto mb-2" />
        <h3 className="text-sm font-bold text-white mb-1">Referrals need a registered account</h3>
        <p className="text-[11px] text-slate-400 leading-relaxed max-w-md mx-auto">
          Create your free account from <strong className="text-slate-200">Agent Profile → Account</strong> to unlock
          your referral code. Invite a friend and you <strong className="text-emerald-400">both</strong> earn{' '}
          <strong className="text-emerald-400">{REFERRAL_REWARD.toLocaleString('en-IN')} chips</strong> once they
          complete <strong className="text-amber-400">{REFERRAL_MATCH_THRESHOLD} matches</strong>.
        </p>
      </div>
    );
  }

  return (
    <div className="relative grid grid-cols-1 md:grid-cols-2 gap-3">
      {/* How it works + your code */}
      <div className="p-3 rounded-2xl border border-slate-800 bg-slate-950/60">
        <h3 className="text-sm font-bold text-white flex items-center gap-2 mb-2">
          <Users className="w-4 h-4 text-emerald-400" /> Invite Friends — Both Earn
        </h3>
        <ul className="text-[11px] text-slate-400 space-y-1.5 leading-relaxed mb-3">
          <li className="flex items-start gap-1.5">
            <span className="text-emerald-400 mt-0.5 shrink-0 font-bold">1.</span>
            <span>Share your referral code — your friend enters it when they sign up.</span>
          </li>
          <li className="flex items-start gap-1.5">
            <span className="text-emerald-400 mt-0.5 shrink-0 font-bold">2.</span>
            <span>They play <strong className="text-amber-400">{REFERRAL_MATCH_THRESHOLD} matches</strong>.</span>
          </li>
          <li className="flex items-start gap-1.5">
            <span className="text-emerald-400 mt-0.5 shrink-0 font-bold">3.</span>
            <span>You <strong className="text-emerald-400">both</strong> get <strong className="text-emerald-400">{REFERRAL_REWARD.toLocaleString('en-IN')} chips</strong> automatically.</span>
          </li>
        </ul>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-mono text-sm font-bold text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 px-3 py-1.5 rounded-lg tracking-wider">
            {data?.referralCode ?? '———'}
          </span>
          <button
            type="button"
            onClick={copyCode}
            disabled={!data?.referralCode}
            className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-200 text-xs font-bold transition disabled:opacity-50 flex items-center gap-1.5"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied!' : 'Copy Code'}
          </button>
        </div>
        {data?.hasReferrer && data.referrerName && (
          <p className="text-[11px] text-slate-500 mt-3">
            Referred by <strong className="text-slate-300">{data.referrerName}</strong> ({data.referrerCode})
          </p>
        )}
      </div>

      {/* Referral status list */}
      <div className="p-3 rounded-2xl border border-slate-800 bg-slate-950/60">
        <h3 className="text-sm font-bold text-white flex items-center gap-2 mb-3">
          <Ticket className="w-4 h-4 text-reward" /> Referral Status ({data?.referrals.length ?? 0})
        </h3>
        {(data?.referrals.length ?? 0) > 0 ? (
          <div className="max-h-56 overflow-y-auto va-scroll space-y-1.5">
            {data!.referrals.map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded-lg bg-slate-950/40 border border-slate-900/40 px-3 py-2">
                <div className="min-w-0">
                  <span className="text-xs font-bold text-slate-200 block truncate">{r.referredName}</span>
                  <span className="text-[10px] text-slate-500 font-mono">{r.matchesPlayed}/{REFERRAL_MATCH_THRESHOLD} matches</span>
                </div>
                <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border shrink-0 ml-2 ${
                  r.status === 'claimed'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                    : r.status === 'active'
                      ? 'bg-amber-500/10 border-amber-500/30 text-amber-400'
                      : 'bg-slate-800 border-slate-700 text-slate-400'
                }`}>
                  {r.status === 'claimed' ? 'Claimed' : r.status === 'active' ? 'Active' : 'Pending'}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center py-6">
            <Copy className="w-5 h-5 text-slate-600 mx-auto mb-2" />
            <p className="text-[11px] text-slate-500">No referrals yet. Share your code to start earning!</p>
          </div>
        )}
      </div>
    </div>
  );
}

interface PassCardProps {
  sku: string; // kept for callers/tests; card body shows label + 'One-time purchase'
  label: string;
  priceUsd: string;
  tickets: number;
  hook: string;
  isBestSeller: boolean;
  busy: boolean;
  onBuy: () => void;
  // The CTA label — defaults to "Buy"; the web branch passes "Buy with card"
  // to make the Stripe Checkout path obvious vs the native in-app billing.
  buyCta?: string;
}

function PassCard({ label, priceUsd, tickets, hook, isBestSeller, busy, onBuy, buyCta = 'Buy' }: PassCardProps) {
  // MOBILE-SPACING-FIX: tighter card padding on mobile (p-2.5 vs p-3)
  return (
    <div
      className={`relative p-2.5 sm:p-3 rounded-2xl border bg-slate-950/90 flex flex-col justify-between transition-all duration-200 group ${
        isBestSeller
          ? 'border-pink-500/50 bg-gradient-to-b from-pink-950/20 to-slate-950 shadow-lg shadow-pink-950/20 hover:border-pink-400'
          : 'border-slate-800/80 hover:border-emerald-500/40 hover:-translate-y-0.5'
      }`}
    >
      {isBestSeller && (
        <span className="absolute top-2.5 right-2.5 bg-pink-500 text-slate-950 text-[9px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider flex items-center gap-1 leading-none animate-pulse">
          <Crown className="w-2.5 h-2.5" /> Best Seller
        </span>
      )}

      <div>
        <div className="flex items-center gap-2 mb-2">
          <span
            className="text-xl sm:text-2xl leading-none"
            aria-hidden
            role="img"
            style={{ filter: isBestSeller ? 'drop-shadow(0 0 8px rgba(236,72,153,0.6))' : 'drop-shadow(0 0 6px rgba(16,185,129,0.4))' }}
          >
            🛡️
          </span>
          <div className="min-w-0">
            <h3 className="text-xs sm:text-sm font-bold text-white font-sans tracking-tight truncate">No Ads · {label}</h3>
            <MicroLabel className="text-slate-500">One-time purchase</MicroLabel>
          </div>
        </div>
        <p className="text-[10px] text-slate-400 leading-relaxed mb-2 line-clamp-2">{hook}</p>
      </div>

      <div className="my-1.5 sm:my-2">
        <div className="flex items-baseline gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400" />
          <span className="text-lg sm:text-xl font-extrabold font-mono text-emerald-400 tabular-nums">{priceUsd}</span>
          <span className="text-[10px] text-slate-500">one-time</span>
        </div>
        <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-reward/10 border border-reward/30 text-reward">
            <Ticket className="w-2.5 h-2.5" /> +{tickets} Tickets
          </span>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
            <Check className="w-2.5 h-2.5" /> 0 Ads
          </span>
        </div>
      </div>

      <button
        type="button"
        onClick={onBuy}
        disabled={busy}
        className="w-full py-1.5 sm:py-2.5 text-[10px] sm:text-xs font-bold uppercase tracking-wider rounded-lg sm:rounded-xl transition-all flex items-center justify-center gap-1.5 disabled:opacity-50 bg-slate-900 group-hover:bg-emerald-600 group-hover:text-white text-slate-200 border border-slate-800 group-hover:border-emerald-500"
      >
        {busy ? (
          <Loader2 className="w-3 h-3 sm:w-3.5 sm:h-3.5 animate-spin" />
        ) : (
          <>
            <CreditCard className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5" /> {buyCta} · {priceUsd}
          </>
        )}
      </button>
    </div>
  );
}
