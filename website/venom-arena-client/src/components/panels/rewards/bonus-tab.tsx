'use client';

// BonusTab — free-rewards extras that used to live inside the Ad-Free panel
// (moved 2026-09-05: they are rewards, not store items).
//
// Card "Promotional Codes": redeem a code for bonus chips via
//   POST /api/player/promo-reward (server-validated, idempotent per user).
//   Note: codes are distributed through official channels only — they are
//   deliberately NOT printed in the UI anymore.
//
// Chips-ads (watch-ad-for-chips, 12/day cap) retired — only promo codes remain
// here. The pre-join ad gate (watch ad to unlock 10 min of joining) still
// exists in the join-gate modal, but no longer credits chips.

import { useState } from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import { notify, type ToastFn } from '../_panel-primitives';
import { Gift, Loader2 } from 'lucide-react';

interface BonusTabProps {
  onToast?: ToastFn;
}

export function BonusTab({ onToast }: BonusTabProps) {
  const { refresh } = useAuth();
  const [promoCode, setPromoCode] = useState('');
  const [promoBusy, setPromoBusy] = useState(false);

  async function handlePromo() {
    const code = promoCode.trim().toUpperCase();
    if (!code) return;
    setPromoBusy(true);
    try {
      const res = await fetch('/api/player/promo-reward', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; reward?: number; newBankedChips?: number };
      if (!res.ok) {
        notify(data?.error || 'Invalid or expired promo code.', 'error', onToast);
        return;
      }
      notify(`Promo Code redeemed: +${data.reward?.toLocaleString('en-IN')} CHIPS credited!`, 'success', onToast);
      setPromoCode('');
      void refresh();
    } catch {
      notify('Network error redeeming promo code.', 'error', onToast);
    } finally {
      setPromoBusy(false);
    }
  }

  return (
    <div className="relative grid grid-cols-1 gap-3 sm:gap-4">
      {/* Promo codes — codes are never printed here; distribute via official channels */}
      <div className="p-2.5 sm:p-4 rounded-2xl border border-slate-800 bg-slate-950/60">
        <h3 className="text-xs sm:text-sm font-bold text-white flex items-center gap-2 mb-2">
          <Gift className="w-4 h-4 text-amber-400" /> Promotional Codes
        </h3>
        <p className="text-[11px] text-slate-400 mb-3">
          Got a promo code from an official NaagMoney event or creator? Redeem it here for
          instant bonus chips. Codes are limited-time — follow our official channels for drops.
        </p>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={promoCode}
            onChange={(e) => setPromoCode(e.target.value)}
            placeholder="Enter Code"
            className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 sm:px-3 sm:py-2 text-[11px] sm:text-xs text-white font-mono uppercase focus:outline-none focus:border-amber-500/50"
          />
          <button
            type="button"
            onClick={handlePromo}
            disabled={promoBusy || !promoCode.trim()}
            className="px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] sm:text-xs font-bold transition disabled:opacity-50"
          >
            {promoBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Redeem'}
          </button>
        </div>
      </div>
    </div>
  );
}
