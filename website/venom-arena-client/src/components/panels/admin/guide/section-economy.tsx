'use client';

import { Crown, Gift, ShieldCheck, Ticket } from 'lucide-react';
import { SubHeading, Bullet, Note, TwoColumnTable } from './_helpers';
import { PASS_PLANS, formatUsd } from '@/lib/pass-catalog';

export function SectionEconomyOverview() {
  return (
    <div className="space-y-1">
      <SubHeading>Chip Faucets (Inflows)</SubHeading>
      <TwoColumnTable
        rows={[
          { label: 'Daily Claim', value: 'Base amount once per day, scales with streak', note: 'streak freeze available' },
          { label: 'Hourly Claim', value: 'Smaller amount, available every hour', note: 'reduced vs daily' },
          { label: 'Video Reward', value: '50c per watched ad in Claims → Bonus tab', note: '12/day cap — 600c max/day' },
          { label: 'Match Extracts', value: 'Chips extracted from arena to bank', note: 'varies by performance' },
          { label: 'Promo Codes', value: 'One-time redemption via code entry', note: 'single use per code per player' },
          { label: 'Referrals', value: '2,500c to BOTH players once the referred player completes 5 matches', note: 'code entry at registration only' },
        ]}
      />

      <SubHeading>Chip Drains (Outflows)</SubHeading>
      <TwoColumnTable
        rows={[
          { label: 'Match Arena Entry', value: 'Entry fee deducted before match starts', note: 'primary drain' },
          { label: 'Cosmetics', value: 'Skins purchased in the Shop & Lab', note: 'NOT counted as losses' },
          { label: 'Elite Cyber Pass', value: '100,000c one-time purchase to unlock elite track', note: 'server-validated, persistent', icon: <Crown className="h-3 w-3 text-amber-400" /> },
          { label: 'Gifts', value: 'Chips spent sending gifts to other players', note: 'sender loses, receiver gains', icon: <Gift className="h-3 w-3 text-pink-400" /> },
          { label: 'Clan Deposits', value: 'Player-initiated deposits to clan treasury', note: 'withdrawable + payouts exist' },
        ]}
      />

      <SubHeading>Season Pass (Cyber Pass)</SubHeading>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          <strong className="text-slate-200">Fully server-enforced.</strong> DB fields: <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">hasElitePass</code>, <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">passXp</code>, <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">passXpToday</code>/<code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">passXpDate</code> (daily cap), <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">passClaimedFree</code>, <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">passClaimedElite</code>.
        </Bullet>
        <Bullet>
          <strong className="text-emerald-400">20 tiers tied to Pass XP</strong> (NOT player levels) — Tier 1 = 0, Tier 20 = 55,000 total Pass XP. Pass XP = 50% of match XP, capped at 1,500/day (UTC); daily challenge claims add +25 (same cap). Every tier unlocks a free + elite skin; 7 tiers per track also pay a chip bonus.
        </Bullet>
        <Bullet>
          <strong className="text-amber-400">Elite unlock:</strong> <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">POST /api/season-pass/unlock-elite</code> — deducts 100K chips atomically.
        </Bullet>
        <Bullet>
          <strong className="text-info">Claim:</strong> <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">POST /api/season-pass/claim</code> — validates Pass XP, track, prevents double-claim, adds cosmetic to <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">unlockedSkins</code>.
        </Bullet>
        <Bullet>
          <strong className="text-gold-bright">Cyber Pass support tools (Economy tab):</strong> search a player tag to load their pass dossier (elite status, tier, Pass XP, daily cap, claimed tiers). Actions — <strong className="text-amber-300">Comp Elite Pass</strong> (<code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">cyber_grant_elite</code>, no chip cost), <strong className="text-slate-200">Set Pass XP</strong> (<code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">cyber_set_xp</code>, absolute 0–1,000,000), <strong className="text-rose-300">Unclaim tier</strong> (<code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">cyber_unclaim</code>, re-opens a claim; already-granted chips/cosmetics are NOT clawed back). All three are audit-logged.
        </Bullet>
        <Bullet>
          <strong className="text-gold">40 pass-exclusive cosmetics</strong> (20 free + 20 elite) defined in <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">game-config.ts</code> — never available in the regular Shop.
        </Bullet>
        <Bullet>
          Pass cosmetic purchases do <strong className="text-emerald-400">NOT count as losses</strong> (same rule as regular cosmetics).
        </Bullet>
      </ul>

      <SubHeading>Daily Claims support (Economy tab → player dossier)</SubHeading>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          <strong className="text-emerald-400">Same dossier lookup as Cyber Pass.</strong> Search a player tag and scroll to the <strong className="text-slate-200">Daily Claims support</strong> card: live readout of their streak, last daily claim day, freezes held, last hourly claim, plus their 5 most recent daily claims (day · streak · reward).
        </Bullet>
        <Bullet>
          <strong className="text-amber-400">Set streak</strong> (<code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">claims_set_streak</code>, absolute 0–365): repairs a wrongly-broken streak. Affects the next claim&apos;s cycle position and milestone timing; chips are NOT touched. Setting to 0 is how you force-reset an abuser&apos;s streak.
        </Bullet>
        <Bullet>
          <strong className="text-amber-400">Set claim day</strong> (<code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">claims_set_last_daily</code>): <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">YYYY-MM-DD</code> (UTC date), <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">today</code>, or <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">clear</code>. Use it to un-stick a claim (e.g. set to yesterday so the player can claim today) or to mark today as claimed after a payout dispute.
        </Bullet>
        <Bullet>
          <strong className="text-amber-400">Set freezes</strong> (<code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">claims_set_freezes</code>, 0–3): grants or removes Streak Freezes without charging the 500c price.
        </Bullet>
        <Bullet>
          All three actions are <strong className="text-rose-300">audit-logged</strong> with previous → new values. Never hand-edit streak fields in the DB.
        </Bullet>
      </ul>

      <SubHeading>Cosmetic Purchase Ledger (Economy tab → Cosmetics)</SubHeading>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          Read-only view of the <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">Purchase</code> table — every shop skin buy (chips spent), Elite Pass unlock (100,000c), and season-pass claim (cosmetics / chip rewards) is written here automatically by the buy flows.
        </Bullet>
        <Bullet>
          Filter by <strong className="text-slate-200">player tag</strong> or <strong className="text-slate-200">type</strong> (Shop Skin / Elite Pass / Pass Cosmetic / Pass Chips). A lifetime per-type breakdown shows row counts and net chips spent vs granted.
        </Bullet>
        <Bullet>
          Negative amounts (red) = chips spent by the player; positive (green) = chips granted via pass rewards; “—” = cosmetic claim with no chip movement. Use it for dispute checks instead of querying the DB by hand.
        </Bullet>
        <Bullet>
          Real-money orders are NOT here — Ad-Free <strong className="text-slate-200">Pass Orders</strong> + the <strong className="text-slate-200">Ticket Ledger</strong> live in this tab (below). This ledger covers chip-denominated purchases only.
        </Bullet>
      </ul>

      {/* anchor target: guide-adfree (Contents pill in the Guide jumps here) */}
      <div id="guide-adfree" className="scroll-mt-2">
        <SubHeading>Go Ad-Free station (player-facing product spec)</SubHeading>
      </div>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          <strong className="text-emerald-400">Where:</strong> Lobby HQ → <strong className="text-slate-200">Go Ad-Free</strong> station (“Ad-Free Pass &amp; Tickets”). Two tabs — <strong className="text-slate-200">Ad-Free Passes</strong> (the USD matrix below) and <strong className="text-slate-200">Referrals</strong> (2,500c to BOTH players once the referred account completes 5 matches — see <em>Player Management → Referral support</em>).
        </Bullet>
        <Bullet>
          <strong className="text-emerald-400">What a pass does:</strong> one-time entitlement that removes <strong className="text-slate-200">every ad</strong> for its duration — the player skips the pre-join ad gate entirely (free players watch 1 ad per 10-minute join window, <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">JOIN_AD_WINDOW_MS</code>). Ads exist ONLY at the join gate, never mid-game.
        </Bullet>
        <Bullet>
          <strong className="text-reward">Virtual Tickets:</strong> each pass bundles tickets upfront (never expire). 1 ticket = 1 completely free entry — no Arena Entry, no ad — to <strong className="text-amber-300">Jade Corridor</strong> (<code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">tier-8</code>, 1,000c Arena Entry arena), redeemed via <strong className="text-slate-200">Join with Ticket</strong> on the arena join screen. A ticket is effectively a 1,000c value grant — support ± adjustments are ledgered.
        </Bullet>
        <Bullet>
          <strong className="text-amber-400">Stacking rule:</strong> a purchase while a pass is active EXTENDS the current expiry (<code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">max(now, expiry) + duration</code>) — days never overlap or waste. Tickets are credited in the same transaction with a <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">pass_grant</code> TicketLedger row. Passes/tickets survive the January 1 wallet reset (only banked chips reset).
        </Bullet>
        <Bullet>
          <strong className="text-rose-300">Purchases are final &amp; non-refundable</strong> (PASS_LEGAL_TEXT shown at checkout; forfeited on account closure or cheating ban). Buying happens ONLY in the mobile app via Google Play / App Store IAP; the web panel shows the balances and a “buy in app” notice. Receipts are verified server-side (<code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">POST /api/store/verify-pass</code>) and credited idempotently — a replayed store token re-resolves to the original PassOrder and grants nothing twice.
        </Bullet>
      </ul>
      <div className="mt-3 lg:mt-1 overflow-x-auto rounded-lg border border-slate-800/80">
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-slate-800/80 bg-slate-900/80">
              <th className="px-3 lg:px-1.5 py-2 lg:py-1 text-[10px] lg:text-[11px] font-mono uppercase tracking-widest text-slate-500">SKU</th>
              <th className="px-3 lg:px-1.5 py-2 lg:py-1 text-[10px] lg:text-[11px] font-mono uppercase tracking-widest text-slate-500">Ad-Free</th>
              <th className="px-3 lg:px-1.5 py-2 lg:py-1 text-[10px] lg:text-[11px] font-mono uppercase tracking-widest text-slate-500">USD</th>
              <th className="px-3 lg:px-1.5 py-2 lg:py-1 text-[10px] lg:text-[11px] font-mono uppercase tracking-widest text-slate-500">Tickets</th>
            </tr>
          </thead>
          <tbody>
            {PASS_PLANS.map((plan) => (
              <tr key={plan.id} className="border-b border-slate-800/40 last:border-0">
                <td className="px-3 lg:px-1.5 py-2 lg:py-1 text-[11px] font-mono text-slate-300">{plan.id}</td>
                <td className="px-3 lg:px-1.5 py-2 lg:py-1 text-[11px] text-slate-400">{plan.label} ({plan.durationDays}d)</td>
                <td className="px-3 lg:px-1.5 py-2 lg:py-1 text-[11px] font-bold text-emerald-400">{formatUsd(plan.priceUsd)}</td>
                <td className="px-3 lg:px-1.5 py-2 lg:py-1 text-[11px] text-reward">+{plan.tickets}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[10px] lg:text-[11px] text-slate-600 mt-1.5 flex items-center gap-1.5">
        <ShieldCheck className="h-3 w-3 text-emerald-500" /> Rendered live from <code className="font-mono">src/lib/pass-catalog.ts</code> (PASS_PLANS) — the player Rules (“🛡️ Ad-Free Pass &amp; Tickets” standalone section) mirror this matrix in words. <Ticket className="h-3 w-3 text-reward" />
      </p>

      <SubHeading>Pass Orders &amp; Ticket Ledger (Economy tab)</SubHeading>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          Two read-only views of the global Ad-Free monetization tables, newest first, 50/page. <strong className="text-slate-200">Pass Orders</strong> lists every Time Pass credit — real Google Play / App Store purchases <em>and</em> admin grants (store badge shows <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">admin</code>). <strong className="text-slate-200">Ticket Ledger</strong> lists every ± ticket movement with its reason (purchase bundle, match redemption, admin grant/revoke).
        </Bullet>
        <Bullet>
          Pass Orders filters: <strong className="text-slate-200">store</strong> (play / appstore / admin), <strong className="text-slate-200">SKU</strong> (pass-5d → pass-1y), and <strong className="text-slate-200">player tag</strong>. Each row shows the SKU + duration, USD price, tickets granted upfront, and the resulting ad-free expiry countdown.
        </Bullet>
        <Bullet>
          Purchase-dispute flow: find the order here → verify the credited duration + tickets match the receipt → fix with the player&apos;s <strong className="text-slate-200">Pass &amp; Tickets</strong> card (Player detail), which is audit-logged.
        </Bullet>
      </ul>

      <SubHeading>Force Wallet Reset (Economy tab — DANGEROUS)</SubHeading>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          The red <strong className="text-rose-300">Force wallet reset</strong> card zeroes <strong className="text-slate-200">EVERY player&apos;s bankedChips immediately</strong> — the same effect as the January 1 New Year reset (stats, level, cosmetics, Ad-Free passes and tickets are kept). Use only for an emergency mid-season economy restart, not for individual refunds (use Chip Adjustment for that).
        </Bullet>
        <Bullet>
          Double-gated: the button stays disabled unless the server is started with <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">ADMIN_FORCE_WALLET_RESET=1</code>, and clicking it opens a confirm step before <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">force_wallet_reset</code> fires. The Economy tab also shows the scheduled-reset status (<code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">RESET DUE on next authenticated request</code> / flag off). The action is audit-logged (<code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">force_wallet_reset</code>) with the number of players reset.
        </Bullet>
      </ul>

      <SubHeading>Important Economy Rules</SubHeading>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          <strong className="text-slate-200">All economy operations are server-authoritative.</strong> The client sends an intent; the server validates, computes, and commits in a database transaction.
        </Bullet>
        <Bullet>
          <strong className="text-emerald-400">Cosmetic purchases do NOT count as losses.</strong> They are tracked separately and do not affect <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">totalLost</code>.
        </Bullet>
        <Bullet>
          <strong className="text-amber-400">Gifts received DO increment totalEarned.</strong> The receiver's <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">totalEarned</code> is increased by the gift amount.
        </Bullet>
      </ul>

      <Note>
        Never modify economy values directly in the database — always use the admin API endpoints to ensure transactional integrity and audit trails.
      </Note>
    </div>
  );
}