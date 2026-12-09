'use client';

import { Ban } from 'lucide-react';
import { SubHeading, Bullet, Note } from './_helpers';

export function SectionPlayerManagement() {
  return (
    <div className="space-y-1">
      <SubHeading>Viewing &amp; Searching Players</SubHeading>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          The <strong className="text-slate-200">Players</strong> tab supports search by <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">name</code> or <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">userTag</code>.
        </Bullet>
        <Bullet>
          Search is debounced at 300ms to reduce API load.
        </Bullet>
        <Bullet>
          A toggle/filter is available to show <strong className="text-slate-200">banned players only</strong>.
        </Bullet>
        <Bullet>
          Clicking a player opens a detail panel with full stats, cosmetics, social links, and history.
        </Bullet>
      </ul>

      <SubHeading>Banning Players</SubHeading>
      <div className="flex items-center gap-1.5 mb-2">
        <Ban className="h-3.5 w-3.5 text-rose-400" />
        <span className="text-[11px] text-slate-500">Bans are permanent and enforced at the auth middleware level.</span>
      </div>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          Open the player detail → click the <strong className="text-rose-400">Ban</strong> button.
        </Bullet>
        <Bullet>
          Bans are <strong className="text-slate-200">permanent</strong> — there is no expiry system.
        </Bullet>
        <Bullet>
          <strong className="text-rose-400">Cannot ban admins.</strong> The API will reject the request.
        </Bullet>
        <Bullet>
          Banned players are blocked at the auth middleware level and cannot access any game endpoint.
        </Bullet>
        <Bullet>
          To unban, use the <strong className="text-emerald-400">Unban</strong> button on the player detail (visible only for banned players).
        </Bullet>
      </ul>

      <SubHeading>Chip Adjustment</SubHeading>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          Open the player detail → locate the chip adjustment section (<code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">POST /api/admin/modify-chips</code> with the player tag + amount).
        </Bullet>
        <Bullet>
          Enter a numeric amount, then click <strong className="text-emerald-400">Add</strong> or <strong className="text-rose-400">Remove</strong>.
        </Bullet>
        <Bullet>
          Positive values <strong className="text-emerald-400">add</strong> chips; negative values <strong className="text-rose-400">remove</strong> chips.
        </Bullet>
        <Bullet>
          Chip balance is <strong className="text-slate-200">clamped at 0</strong> — it will never go negative from an adjustment.
        </Bullet>
        <Bullet>
          All chip operations are wrapped in database transactions and logged.
        </Bullet>
      </ul>

      <SubHeading>Email Verification (Players tab)</SubHeading>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          Unverified registered accounts show a <strong className="text-emerald-400">Verify Email</strong> control in the Players tab row actions (<code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">POST /api/admin/verify-email</code>).
        </Bullet>
        <Bullet>
          Use it when a player completed registration but never received (or lost access to) the verification mail. It only marks the email verified — the <strong className="text-emerald-400">+850 bonus is NOT granted by this action</strong>; it flows through the normal verification path once the flag is set, so the player can still complete it legitimately.
        </Bullet>
      </ul>

      <SubHeading>Audit Trail (Audit tab)</SubHeading>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          Every admin action (chips, bans, pass grants/revokes, ticket adjustments, cyber/claims fixes, clan actions, wallet resets…) is written to the audit log — read it in the admin panel&apos;s <strong className="text-slate-200">Audit</strong> tab (<code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">GET /api/admin/audit-logs</code>), newest first. Start every dispute investigation here: it shows who did what, to whom, and the previous → new values.
        </Bullet>
      </ul>

      <SubHeading>Ad-Free Pass &amp; Tickets Support (player detail → Pass &amp; Tickets)</SubHeading>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          Inside a player&apos;s detail panel, the <strong className="text-reward">Pass &amp; Tickets</strong> card shows their live entitlement state: <strong className="text-slate-200">Ad-Free Pass</strong> (time left), <strong className="text-slate-200">Ad Window</strong> (the 10-minute ad-unlock window), and <strong className="text-slate-200">Tickets</strong> balance — plus their pass-order history (store, SKU, duration, tickets granted) and ticket ledger (every ± ticket with reason).
        </Bullet>
        <Bullet>
          <strong className="text-emerald-400">Grant</strong> (<code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">grant_pass</code>): pick any SKU from the pass matrix (5d → 1y) and grant it — time stacks on top of any existing expiry and the bundled tickets are credited, exactly like a real purchase. Store is recorded as <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">admin</code>.
        </Bullet>
        <Bullet>
          <strong className="text-rose-400">Revoke</strong> (<code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">revoke_pass</code>, two-step confirm): clears <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">adFreeUntil</code> immediately. Tickets are NOT removed and order history is preserved (grant history stays queryable).
        </Bullet>
        <Bullet>
          <strong className="text-reward">± Tickets</strong> (<code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">set_tickets</code>): enter a non-zero integer delta (e.g. <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">+10</code> / <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">-5</code>). Every adjustment writes a ledger row (<code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">admin_grant</code> / <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">admin_revoke</code>).
        </Bullet>
        <Bullet>
          <strong className="text-slate-200">Clear window</strong> (<code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">clear_ad_unlock</code>): resets a stuck 10-minute ad-unlock window (only visible while a window is active).
        </Bullet>
        <Bullet>
          All four actions are <strong className="text-rose-300">audit-logged</strong> with previous → new values. Purchase disputes: cross-check the pass orders in the <strong className="text-slate-200">Economy tab → Pass Orders</strong> view.
        </Bullet>
      </ul>

      <SubHeading>Referral support (player detail → Referral card)</SubHeading>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          Every player dossier shows a <strong className="text-emerald-300">Referral card</strong> (only when the player has a code): their <strong className="text-slate-200">referral code</strong>, who brought <em>them</em> in (<strong className="text-slate-200">Referred by</strong> — with the referrer&apos;s tag, payout status and <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">N/5</code> match progress), and their full <strong className="text-slate-200">Referred players</strong> list (tag, status, <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">N/5</code> matches, and the <strong className="text-emerald-400">+2,500c</strong> payout once claimed).
        </Bullet>
        <Bullet>
          Use it for <strong className="text-amber-300">&quot;my referral never paid out&quot;</strong> tickets: the payout fires automatically on the referred player&apos;s <strong className="text-slate-200">5th match</strong> — if their row shows fewer than 5 matches, the player simply hasn&apos;t crossed the threshold yet. Codes can only be attached <strong className="text-slate-200">during registration</strong> (the API rejects post-registration attachments) — missing codes cannot be added retroactively.
        </Bullet>
      </ul>

      <Note>
        Chip adjustments bypass the normal economy flow. Use sparingly and always document the reason in your admin notes.
      </Note>
    </div>
  );
}