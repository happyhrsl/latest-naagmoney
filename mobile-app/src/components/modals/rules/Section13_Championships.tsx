// Section 13 — Annual Championships
// Native port of venom-arena-client/src/components/modals/rules/Section13_Championships.tsx

import React from 'react';
import { Section, InfoCard, Bullets, S, P, RuleTable, TC } from './_helpers';

// Prize table — the web uses raw hex inline styles; kept identical.
const PRIZE_COLORS = {
  first: '#fbbf24',
  top10: '#a1a1aa',
  r1150: '#cd7f32',
  r51100: '#64748b',
} as const;

export function Section13_Championships() {
  return (
    <Section title="13. ANNUAL CHAMPIONSHIPS" accent="text-amber-400">
      <InfoCard title="🏆 What is the Annual Championship?" accent="text-amber-300">
        <P>
          The <S>Annual Championship</S> is a year-long competitive event. Unlike the lobby leaderboard (which ranks lifetime <S>banked chips</S> and refreshes every 30 minutes — see Section 12), championship standings persist across the entire calendar year and culminate in the <S>Jan 1st season close</S>.
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              Runs from <S>Jan 1 to Dec 31</S> each year
            </>,
            <>
              <S>What counts:</S> your <S>banked wallet chips</S> at year-end decide the final ranking — "Max chips at year-end decides rank!"
            </>,
            <>Top finishers earn prizes and Hall of Fame induction</>,
            <>Results are archived and viewable in perpetuity</>,
          ]}
        />
      </InfoCard>

      <InfoCard title="📋 Tracked Server-Side" accent="text-info">
        <P>Championship registration is handled entirely through the database — one click, free entry:</P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Free registration:</S> Click <S>Register</S> on the Championships tab — everyone can enter (guests and registered players alike)
            </>,
            <>
              <S>Not automatic:</S> Until you register, your online matches do NOT count toward the standings — registering takes 2 seconds, do it early!
            </>,
            <>
              <S>Persistent:</S> Your registration status, match count, and standings are stored server-side in the database
            </>,
            <>
              <S>One account per player:</S> Your VM-XXXXXX tag is your single championship identity
            </>,
            <>
              <S>Fair play:</S> Banned accounts cannot register, and banned players are excluded from the standings
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title="💰 Jan 1st Payout & Hall of Fame Tiers" accent="text-yellow-300">
        <P>
          After <S>January 1st</S> of each year, final standings are locked and the top 100 registered players are paid their prizes and inducted into the Hall of Fame:
        </P>
        <RuleTable
          columns={['Rank', 'Prize Tier', 'Prize', 'Also Includes']}
          widths={[0.8, 1.8, 1.4, 2.4]}
          rows={[
            [
              <TC key="r" c={PRIZE_COLORS.first} bold>
                #1
              </TC>,
              <TC key="t" c={PRIZE_COLORS.first}>
                👑 Global 1st Place
              </TC>,
              <TC key="p" dim>
                5,000,000c
              </TC>,
              <TC key="i" dim>
                Crown title, exclusive champion rewards + HOF inscription
              </TC>,
            ],
            [
              <TC key="r" c={PRIZE_COLORS.top10} bold>
                #2–10
              </TC>,
              <TC key="t" c={PRIZE_COLORS.top10}>
                🥈 Global Top 10
              </TC>,
              <TC key="p" dim>
                2,500,000c each
              </TC>,
              <TC key="i" dim>
                Crown title, exclusive rewards + HOF inscription
              </TC>,
            ],
            [
              <TC key="r" c={PRIZE_COLORS.r1150} bold>
                #11–50
              </TC>,
              <TC key="t" c={PRIZE_COLORS.r1150}>
                🥉 Global Ranks 11–50
              </TC>,
              <TC key="p" dim>
                1,000,000c each
              </TC>,
              <TC key="i" dim>
                Crown title, exclusive rewards + HOF inscription
              </TC>,
            ],
            [
              <TC key="r" c={PRIZE_COLORS.r51100} bold>
                #51–100
              </TC>,
              <TC key="t" c={PRIZE_COLORS.r51100}>
                🛡️ Global Ranks 51–100
              </TC>,
              <TC key="p" dim>
                250,000c each
              </TC>,
              <TC key="i" dim>
                Crown title, exclusive rewards + HOF inscription
              </TC>,
            ],
          ]}
        />
        <P note>
          Every top-100 finisher gets a permanent Hall of Fame inscription and the crown title shown on the prize cards. Prizes are paid once, based on the <S>global</S> ranking (see scopes below).
        </P>
      </InfoCard>

      <InfoCard title="📊 My Championship Summary" accent="text-emerald-300">
        <P>A personal dashboard card shows your championship progress at a glance:</P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Projected Rank:</S> Your live position — top 100 = <S>HOF Eligible</S>
            </>,
            <>
              <S>Projected Prize:</S> The prize tier your current rank would earn
            </>,
            <>
              <S>Avg Chips / Game:</S> Your efficiency (banked chips ÷ games played)
            </>,
            <>
              <S>▲ Player Ahead / ▼ Player Behind:</S> The exact chip gap to the players around you in the standings
            </>,
            <>
              <S>Matches Limit Progress:</S> X / 10,000 games played, with escalating warnings as you approach the cap
            </>,
            <>
              <S>Competing Wallet Chips:</S> The balance that decides your final rank — max chips at year-end wins!
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title="⚠️ Match Cap Warnings (9K / 9.5K / 9.9K)" accent="text-red-400">
        <P>
          The championship tracks your ranked matches against an <S>annual 10,000-match cap</S>, with escalating warnings as you approach it:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>9,000 matches:</S> Yellow warning — approaching the annual cap
            </>,
            <>
              <S>9,500 matches:</S> Orange warning — near the annual cap
            </>,
            <>
              <S>9,900 matches:</S> Red warning — final 100 matches before the counter fills
            </>,
            <>
              <S>10,000 matches:</S> Hard cap — the server stops counting further matches toward your championship tally
            </>,
          ]}
        />
        {/* Web :95 — cap note is text-amber-400/80 (RU3), not amber-300. */}
        <P tone="text-amber-400/80">
          Your final RANK is always decided by your banked chips at year-end. The cap keeps the event about quality over quantity — make each match count!
        </P>
      </InfoCard>

      <InfoCard title="🌍 Standings Scopes & Clan Rankings" accent="text-info">
        <P>
          Championship standings support <S>4 scope tabs</S>. Everyone is ranked on the same <S>global ladder by banked chips</S> — the Rank column always shows your <S>global rank</S>; the Regional and National tabs simply filter which players are listed:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>GLOBAL</S> — All registered players worldwide, ranked by banked chips, with a top-3 podium when 3+ contenders are registered
            </>,
            <>
              <S>REGIONAL</S> — Registered players in one world region (8 regions — same grouping as the lobby leaderboard)
            </>,
            <>
              <S>NATIONAL</S> — Registered players from one country (dropdown with all 197 supported countries)
            </>,
            <>
              <S>CLAN</S> — Clan leaderboard: sums the <S>banked chips of all registered clan members</S> into a clan total and ranks clans. Shows each clan's member count, average chips per member, and top member
            </>,
          ]}
        />
        <P>Rank filters (#1, 2–10, 11–50, 51–100) slice the list by global prize bracket. Ties are broken by higher level, then earlier join date.</P>
        <P>
          <S>View any contender's profile:</S> on desktop, click a standings row or a podium card to open that player's profile; on mobile, expand a row and tap <S>Profile</S>. In the CLAN view, each clan's top member has a <S>Profile</S> button too. From the profile you can add friends, follow, or set rivals without leaving the championship.
        </P>
      </InfoCard>

      <InfoCard title="🔍 Find Me in Championship" accent="text-info">
        <P>
          The <S>Find Me</S> button works on the Global, Regional, and National tabs:
        </P>
        <Bullets
          gap={2}
          items={[
            <>If your row is in the current list, the page <S>scrolls to you</S> and highlights it</>,
            <>
              If you're not visible (e.g., you're outside the top 100, or filtered out), a <S>summary card</S> appears showing your <S>global rank</S>, banked chips, projected prize, and games played — this works even when you're ranked beyond the visible top 100
            </>,
            <>
              The standings list shows the <S>top 100</S> by global rank; your summary card always reflects your true global position
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title="📜 Past Archives & Championship vs. Lobby Leaderboard" accent="text-amber-300">
        <P>
          <S>Archives:</S> Once the first championship year completes, a collapsible <S>Past Championship Archives</S> section appears on the Championships tab. Each archived year shows its winner (name, country, winning chips), top clan, total participants, payout status, and the finalization date — frozen forever.
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Payouts Complete</S> — confirms the year's prizes were paid and inductions locked
            </>,
            <>The section stays hidden until the first year is archived (nothing to show before that)</>,
          ]}
        />
        <P>
          <S>Championship vs. Lobby Leaderboard:</S> The lobby leaderboard is <S>database-backed</S> — it ranks lifetime <S>banked chips</S> and refreshes every 30 minutes (or instantly via the Refresh button — see Section 12). The championship is <S>annual-based</S> — only <S>registered</S> players count, and the final ranking is taken at the Jan 1 close. A player can be #1 on the lobby board but #50 in the championship (or vice versa).
        </P>
      </InfoCard>
    </Section>
  );
}
