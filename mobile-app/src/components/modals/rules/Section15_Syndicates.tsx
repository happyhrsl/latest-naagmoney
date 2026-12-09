// Section 15 — Syndicates (Clan System)
// Native port of venom-arena-client/src/components/modals/rules/Section15_Syndicates.tsx

import React from 'react';
import { View } from 'react-native';
import { Section, InfoCard, Bullets, NumList, MiniTile, S, P } from './_helpers';

export function Section15_Syndicates() {
  return (
    <Section title="15. SYNDICATES (CLAN SYSTEM)" accent="text-amber-400">
      <InfoCard title="🛡️ What Are Syndicates?" accent="text-amber-300">
        <P>
          Syndicates (clans) are player-formed teams. Team up with allies, pool chips into a shared Treasury, complete weekly challenges together, and climb the clan level system.
        </P>
        <Bullets
          gap={2}
          items={[
            <>Create your own syndicate, browse and send a <S>join request</S> to existing ones, or get invited directly by a member</>,
            <>
              Each syndicate has a unique <S>3-5 character tag</S> (uppercase letters/numbers, e.g. VNM, APEX)
            </>,
            <>Clan level unlocks powerful perks for all members</>,
          ]}
        />
      </InfoCard>
      <InfoCard title="⚔️ Clan Roles" accent="text-amber-300">
        <Bullets
          gap={2}
          items={[
            <>
              <S tone="text-amber-300">Leader</S> — Full control: promote, demote, kick, edit settings, disband, claim challenges
            </>,
            <>
              <S tone="text-bronze">Co-Leader</S> — Can kick Vipers, claim challenges. Max 2 per clan
            </>,
            <>
              <S tone="text-slate-300">Viper</S> — Standard member. Can deposit, chat, leave freely
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="💰 Clan Treasury" accent="text-emerald-300">
        <Bullets
          gap={2}
          items={[
            <>Members deposit chips from their personal bank into the Treasury</>,
            <>Quick-deposit buttons: 10%, 25%, 50%, or MAX of your chips</>,
            <>Max 1,000,000c per deposit</>,
            <>
              <S tone="text-rose-300">Withdraw</S> — You can withdraw chips you deposited (up to what you put in). Enter amount and click Withdraw. Leaving the clan forfeits unwithdrawn deposits.
            </>,
            <>
              <S tone="text-amber-300">Payout</S> — Leader/Co-Leader can distribute chips from the treasury to any member. Uses the same input field as deposit/withdraw.
            </>,
            <>Treasury grows via deposits and challenge reward claims</>,
            <>
              Deposits also grant <S>5% XP</S> to your clan
            </>,
            <>
              Treasury chips are spent in the <S>Clan Shop</S> and <S>Clan Wars</S> (see below)
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title="⭐ Clan XP & Leveling" accent="text-emerald-300">
        <Bullets
          gap={2}
          items={[
            <>
              Clans start at <S>Level 1</S> (0 XP)
            </>,
            <>
              Level-up requires <S>Level × 1,000 XP</S> (e.g. Lv2 = 2,000 XP)
            </>,
            <>XP sources: deposits (5%), challenge claims (10% of reward)</>,
            <>Level-ups are logged in the Activity Log</>,
          ]}
        />
      </InfoCard>
      <InfoCard title="🏆 Weekly Challenges" accent="text-amber-300">
        <P>
          Four challenges reset every <S>Monday UTC</S>. Scaled by clan level:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Treasury Target</S> — Deposit a total of X chips (scales: Level × 2,000 target, Level × 1,000 reward)
            </>,
            <>
              <S>Recruitment Drive</S> — Recruit X new members (scales: min(Level, 5) target)
            </>,
            <>
              <S>Syndicate Comms</S> — Send X chat messages (scales: Level × 5 + 15 target)
            </>,
            <>
              <S>Deposit Streak</S> — Make X total deposits as a clan (any member, any amount; scales: Level × 2 + 8 target, Level × 500 + 2,000 reward)
            </>,
            <>
              Leader/Co-Leader can <S>Claim</S> completed challenges — rewards go to the <S>Clan Treasury</S> as chips + 10% XP bonus
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="📊 Clan Management" accent="text-info">
        <Bullets
          gap={2}
          items={[
            <>
              <S>Settings</S> — Leader can edit name, description, emblem
            </>,
            <>
              <S>Transfer Leadership</S> — Pass leadership to a Co-Leader
            </>,
            <>
              <S>Disband</S> — Permanently dissolve the syndicate (Leader only)
            </>,
            <>
              <S>Activity Log</S> — Full history of joins, leaves, deposits, withdrawals, payouts, promotions, kicks, challenges, level-ups, shop purchases
            </>,
            <>
              <S>Stats</S> — Aggregate combat stats across all members
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="🛒 Clan Shop" accent="text-info">
        <P>
          The <S>Leader</S> can spend treasury chips on permanent perks. Visible on the Overview tab:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Member Expansion</S> (15,000c) — +5 max member slots. Repeatable. Default is 30 members.
            </>,
            <>
              <S>XP Windfall</S> (8,000c) — Instantly grants Level × 500 XP. Repeatable.
            </>,
            <>
              <S>War Shield</S> (5,000c) — 7-day peace mode. No other clan can declare war on you while active. Can be purchased again 7 days after purchase (once the shield expires).
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="⚔️ Clan Wars — How It Works" accent="text-rose-300">
        <P>
          <S>No separate clan arenas needed.</S> Members play <S>normal matches</S> as usual — their <S>real-player kills</S> (bot eliminations don't count) automatically count toward the war score.
        </P>
        <NumList
          gap={2}
          items={[
            <>
              <S>Declare:</S> Leader picks a target clan, enters a wager (min 1,000c). Both clans' treasuries are <S>deducted immediately</S> (escrow). Total pot = wager × 2.
            </>,
            <>
              <S>Fight:</S> ALL members of BOTH clans play their <S>normal matches</S>. Every <S>real-player kill</S> (bot eliminations don't count) automatically adds to their clan's war score. No special mode or lobby needed.
            </>,
            <>
              <S>Score:</S> War tab shows live score bars (e.g. KILL: 32/50 vs APEX: 28/50). Scores update after each member finishes a match.
            </>,
            <>
              <S>Win:</S> First clan to reach <S>50 kills</S> wins the <S>entire pot</S>. War ends automatically — chips are added to the winner's treasury.
            </>,
          ]}
        />
        <P note>
          <S>Rules:</S> One active war per clan. Can't declare on a clan that already has a war. Can't declare on a clan with an active War Shield. Both clans must have enough treasury for the wager.
        </P>
      </InfoCard>

      <InfoCard title="🗺️ Perks Roadmap" accent="text-amber-300">
        <P>
          Your syndicate earns XP via deposits and challenge claims. Leveling up is a badge of honor shown on the Perks Roadmap in your clan panel:
        </P>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <MiniTile tone="amber" accent="text-amber-400" title="LVL 1" lines={['Base — 30 member slots']} style={{ width: '47%', flexGrow: 1 }} />
          <MiniTile title="LVL 2" lines={['Treasury Target reward: 2,000c']} style={{ width: '47%', flexGrow: 1 }} />
          <MiniTile title="LVL 3" lines={['Syndicate Comms: 30 messages']} style={{ width: '47%', flexGrow: 1 }} />
          <MiniTile title="LVL 5" lines={['XP Windfall grants 2,500 XP']} style={{ width: '47%', flexGrow: 1 }} />
          <MiniTile title="LVL 10" lines={['Treasury Target: 20,000c / 10,000c reward']} style={{ width: '47%', flexGrow: 1 }} />
        </View>
        <P note>
          Syndicates start with 30 member slots. The Leader can buy Member Expansion from the Clan Shop to add +5 slots per purchase. XP requirements increase per level (Level × 1,000 XP). Higher levels = harder challenges with bigger rewards.
        </P>
      </InfoCard>

      <InfoCard title="💬 Syndicate Chat" accent="text-emerald-300">
        <Bullets
          gap={2}
          items={[
            <>Real-time chat feed for all clan members (shows <S>last 50 messages</S>)</>,
            <>
              <S>2-second cooldown</S> between messages to prevent spam
            </>,
            <>
              Max <S>300 characters</S> per message
            </>,
            <>
              Chat messages count toward the <S>Syndicate Comms</S> weekly challenge
            </>,
            <>Each message shows sender name, rank badge, and timestamp</>,
          ]}
        />
      </InfoCard>
      <InfoCard title="🔍 Top Members & Roster" accent="text-amber-300">
        <Bullets
          gap={2}
          items={[
            <>Overview shows the <S>top 3 richest members</S> by personal chip balance</>,
            <>
              Members have <S>online/offline status</S> indicators (green/gray dot)
            </>,
            <>Full member roster with rank badges, levels, chips, and management actions</>,
            <>
              Clan display shows <S>dynamic max members</S> (starts at 30, can be increased via Clan Shop)
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="📨 Invitations" accent="text-info">
        <Bullets
          gap={2}
          items={[
            <>
              <S>Every member</S> can invite — Leaders, Co-Leaders, and regular Vipers alike — by opening the Member Roster on the Overview tab and clicking <S>Invite Player</S>
            </>,
            <>
              <S>Two ways to find a player:</S> start typing their <S>name</S> and tap a live search result, or paste their <S>VM tag</S> (e.g. VM-abc123) if you know it — both work in the same invite box
            </>,
            <>
              Invited players get a rose badge on the dashboard <S>Syndicates</S> tile; invites appear at the top of <S>My Clan</S> with <S>Accept</S> / <S>Decline</S> buttons
            </>,
            <>
              Accepting an invite joins instantly (you must be clanless and the syndicate must have space); invite joins count toward <S>Recruitment Drive</S> like normal joins
            </>,
            <>Invites are free — one pending invite per clan per player, max 30 pending per clan</>,
          ]}
        />
      </InfoCard>
      <InfoCard title="📨 Join Requests (Leader Approval)" accent="text-rose-300">
        <Bullets
          gap={2}
          items={[
            <>
              Joining through <S>Browse Clans</S> sends a <S>join request</S> — membership is <S>not</S> instant; the clan's <S>Leader or Co-Leader</S> must accept or reject it
            </>,
            <>
              Leaders see pending requests in the <S>Join Requests</S> card on the Overview tab (with Accept / Reject) plus a rose badge on the dashboard Syndicates tile and a pulsing dot on the Overview sub-tab
            </>,
            <>
              Approved players join as <S>Vipers</S> and count toward <S>Recruitment Drive</S>; if the clan fills up before you approve, the accept fails with <S>“Your syndicate is now full”</S> — decline stale requests or expand slots via the Clan Shop
            </>,
            <>
              You can <S>cancel your own request</S> anytime from Browse Clans (tap the <S>Requested</S> button); joining any clan another way automatically declines your other pending requests and invites
            </>,
            <>Requests are free — one pending request per clan per player, max 30 pending per clan</>,
          ]}
        />
      </InfoCard>
    </Section>
  );
}
