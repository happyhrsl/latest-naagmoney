'use client';

import { SubHeading, Bullet } from './_helpers';

export function SectionClanGovernance() {
  return (
    <div className="space-y-1">
      <SubHeading>Viewing Clans</SubHeading>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          The <strong className="text-slate-200">Clans</strong> tab lists all clans with member counts, levels, XP progress, and treasury balances.
        </Bullet>
        <Bullet>
          Click a clan to see its detail panel — includes emblem, description, stats, and creation date.
        </Bullet>
      </ul>

      <SubHeading>Clan Treasury Operations</SubHeading>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          <strong className="text-slate-200">Deposit</strong> — Members move chips from personal bank to treasury. Quick-deposit buttons (10%, 25%, 50%, MAX). Max 1,000,000c per transaction.
        </Bullet>
        <Bullet>
          <strong className="text-emerald-400">Withdraw</strong> — Members can withdraw up to what they personally deposited. Leaving the clan forfeits unwithdrawn deposits.
        </Bullet>
        <Bullet>
          <strong className="text-amber-400">Payout</strong> — Leader/Co-Leader distributes treasury chips to any member. Uses the same amount input, then clicks the payout icon on the member row.
        </Bullet>
        <Bullet>
          <strong className="text-gold">Clan Shop</strong> — Leader spends treasury on perks: Member Expansion (+5 slots, 15,000c), XP Windfall (Level×500 XP, 8,000c), War Shield (7-day peace mode, 5,000c).
        </Bullet>
      </ul>

      <SubHeading>Clan Wars</SubHeading>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          <strong className="text-slate-200">No separate arenas.</strong> Members play normal matches — kills automatically count toward their clan's war score.
        </Bullet>
        <Bullet>
          Leader declares war with a wager (min 1,000c). Both treasuries deducted immediately (escrow). Total pot = wager × 2.
        </Bullet>
        <Bullet>
          First clan to <strong className="text-rose-400">50 kills</strong> wins the pot. War ends automatically.
        </Bullet>
        <Bullet>
          Protections: one active war per clan, War Shield blocks declarations (7 days), both clans must have sufficient treasury.
        </Bullet>
      </ul>

      <SubHeading>Clan Roles &amp; Hierarchy</SubHeading>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          <strong className="text-amber-400">Leader</strong> — one per clan. Full control over clan settings, promotions, and member management.
        </Bullet>
        <Bullet>
          <strong className="text-slate-200">Co-Leader</strong> — maximum <strong className="text-white">2 per clan</strong>. Can manage members but cannot demote the leader.
        </Bullet>
        <Bullet>
          <strong className="text-slate-300">Member</strong> — standard membership. Can deposit chips and participate in clan activities.
        </Bullet>
      </ul>

      <SubHeading>Admin Clan Actions (Clans tab / POST /api/admin/clans)</SubHeading>
      <ul className="space-y-1.5 ml-1">
        <Bullet>
          <strong className="text-rose-300">Disband</strong> — force-dissolves a clan. Active wars are cancelled first with escrowed wagers refunded: the opponent clan gets its treasury share back, this clan&apos;s share goes to its Leader. Audit-logged (<code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">clan_disband</code>).
        </Bullet>
        <Bullet>
          <strong className="text-slate-200">Edit / stat fixes</strong> — rename or edit clan fields, and set <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">setLevel</code>, <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">setXp</code>, <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">setChips</code> (treasury), <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">setTotalDep</code> (total deposits) directly. All audit-logged with previous → new values.
        </Bullet>
        <Bullet>
          <strong className="text-slate-200">Members management</strong> — list members, <strong className="text-rose-300">Kick</strong> (remove a specific member), and <strong className="text-emerald-300">Promote</strong> (change a member&apos;s clan role). Use for leaderless/abandoned clans and member disputes.
        </Bullet>
        <Bullet>
          Every action goes through <code className="text-[11px] font-mono text-slate-300 bg-slate-800 px-1 rounded">POST /api/admin/clans</code> from the admin <strong className="text-slate-200">Clans</strong> tab (Edit modal, Disband confirm, Kick / Promote buttons) — never hand-edit clan tables in the DB.
        </Bullet>
      </ul>
    </div>
  );
}