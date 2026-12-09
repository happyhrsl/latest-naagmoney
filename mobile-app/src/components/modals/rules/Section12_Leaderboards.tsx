// Section 12 — Lobby Leaderboards
// Native port of venom-arena-client/src/components/modals/rules/Section12_Leaderboards.tsx

import React from 'react';
import { Section, InfoCard, Bullets, NumList, S, P, RuleTable, TC } from './_helpers';

// Milestone badge table — the web uses raw hex inline styles; kept identical.
const BADGE_COLORS = {
  rookie: '#64748b',
  bronze: '#b45309',
  silver: '#cbd5e1',
  gold: '#f59e0b',
  platinum: '#22d3ee',
  diamond: '#06b6d4',
  omega: '#fbbf24',
} as const;

export function Section12_Leaderboards() {
  return (
    <Section title="12. LOBBY LEADERBOARDS" accent="text-amber-400">
      <InfoCard title="What is the Lobby Leaderboard?" accent="text-amber-300">
        <P>
          The lobby houses <S>5 tabs</S> of official tournament leaderboards, all <S>database-backed and live</S> — they auto-refresh every 30 minutes, or update instantly via the Refresh button. Your rank reflects your lifetime <S>banked chips</S> across all matches. Each tab has a description box explaining what it shows.
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>World Cup Summit</S> — #1 player per country (top 100)
            </>,
            <>
              <S>Global Rankings</S> — All players worldwide, 1-to-N
            </>,
            <>
              <S>National Rankings</S> — Players from one country (top 100)
            </>,
            <>
              <S>Regional Rankings</S> — Players from one of 8 world regions (top 100)
            </>,
            <>
              <S>Milestone Tiers</S> — Players holding each Milestone Badge (top 100 per tier)
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title="Find Me — Per-Tab Rank Lookup" accent="text-amber-300">
        <P>
          Each tab has its own <S>Find Me</S> button (color-matched to the tab). Click it to see your rank in that specific view:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>If you're visible</S> on the current list: the page auto-scrolls to your "YOU" row and highlights it with a glow.
            </>,
            <>
              <S>If you're not visible</S> (e.g., wrong country/region/tier): a <S>Rank Summary Card</S> appears showing your Global Rank, National Rank, Regional Rank, chips, level, current milestone badge, clan, and milestone history. Press the <S>✕</S> to hide it; switching tabs hides it too, and Find Me brings it back.
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title="⚔️ Tie-Breaking Rules — What Happens When Chips Are Equal?" accent="text-amber-300">
        <P>
          When two or more players have the <S>exact same banked chips</S>, the system uses a 3-step tie-break to decide who ranks higher. This is shown as a <S>visible badge</S> on the tied player's row so everyone understands why:
        </P>
        <NumList
          gap={2}
          items={[
            <>
              <S>Most banked chips wins</S> — Primary sort (everyone already knows this).
            </>,
            <>
              <S>Higher level wins</S> — If chips are tied, the player with the higher level ranks first. The tied player below gets a <S tone="text-amber-400">⚔ Lower Lv</S> badge.
            </>,
            <>
              <S>Earlier join date wins (Veteran Advantage)</S> — If both chips AND level are tied, the player who joined the game earlier ranks first. The tied player below gets a <S>🕐 Joined Later</S> badge.
            </>,
          ]}
        />
        <P note>Every tab shows "Tie-break: chips → level → join date" as a reminder. Hover over any tie-break badge for the full explanation.</P>
      </InfoCard>

      <InfoCard title="🏆 Summit — World Cup (Top 100 Country Champions)" accent="text-amber-300">
        <P>
          Shows the <S>#1 ranked player from each country</S>, sorted by banked chips. Only one champion per nation — like the Olympics.
        </P>
        <Bullets
          gap={2}
          items={[
            <>Columns: Rank, Move, Country Champion (name + tag), Clan Tag, Nation (flag + name), Chips, Status</>,
            <>
              <S>Move column:</S> Shows rank movement (up/down/unchanged) compared to the previous refresh
            </>,
            <>
              <S>HOF badge (🏆):</S> Players in the Hall of Fame get a gold Award icon next to their name
            </>,
            <>
              <S>Status column:</S> Championship prize tier (e.g. "👑 World Champion" for #1, "🥈 Elite 10" for #2-10). Shown as a compact pill on desktop — hover it for the full title; the mobile expanded row shows the full text.
            </>,
            <>Tie-break applies: if two country champions have equal chips, higher level wins, then earlier join date.</>,
            <>
              Shows <S>top 100</S> country champions.
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title="🌐 Global Rankings (1-to-N — All Players Worldwide)" accent="text-info">
        <P>
          The main leaderboard — <S>all ranked players worldwide</S>, sorted by banked chips. Fetches the <S>top 1000</S> players maximum. This is the only tab that shows beyond the top 100 limit.
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Top 3 Podium</S>: A visual podium (2nd / 1st / 3rd layout) appears above the list when real data is available and 3+ players are ranked.
            </>,
            <>Columns: Rank, Move, Player (flag + name + tag), Clan Tag, Milestone Tier Badge, Chips, Status</>,
            <>
              <S>Move column:</S> Shows rank movement (up/down/unchanged) since last refresh
            </>,
            <>
              <S>HOF badge (🏆):</S> Players in the Hall of Fame get a gold Award icon next to their name
            </>,
            <>
              <S>Status column:</S> Championship prize tier for top 100 players
            </>,
            <>Tie-break badges appear on tied rows (see tie-break rules above).</>,
            <>
              Your row is highlighted with a <S>"YOU" badge</S> if visible.
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title="📍 National Rankings (Top 100 Per Country)" accent="text-info">
        <P>
          Choose from <S>197 supported countries</S> via dropdown. Shows the top 100 players from that country.
        </P>
        <Bullets
          gap={2}
          items={[
            <>Columns: Rank, Move, Challenger (name + tag), Clan Tag, Level, Chips, Status</>,
            <>
              <S>Move column:</S> Shows rank movement (up/down/unchanged) since last refresh
            </>,
            <>
              <S>HOF badge (🏆):</S> Players in the Hall of Fame get a gold Award icon next to their name
            </>,
            <>
              <S>Status column:</S> Championship prize tier for top 100 players
            </>,
            <>Defaults to your registered country. Switch anytime.</>,
            <>Tie-break applies: badges appear on tied rows.</>,
          ]}
        />
      </InfoCard>

      <InfoCard title="🌎 Regional Rankings (Top 100 Per Region)" accent="text-pink-300">
        <P>
          Players grouped by <S>world region</S> (8 regions covering all 197 countries). Click a region button to filter:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              🌏 <S>APAC</S> — East & Southeast Asia (China, Japan, Korea, Taiwan, Singapore, Thailand, Vietnam, Philippines, Indonesia, Malaysia, and more)
            </>,
            <>
              🇮🇳 <S>South Asia</S> — India, Pakistan, Bangladesh, Sri Lanka, Nepal, Bhutan, Maldives, Afghanistan
            </>,
            <>
              🌍 <S>Middle East & Africa</S> — All Arab states, Israel, Iran, Turkey & the entire African continent (71 countries)
            </>,
            <>
              🌎 <S>North America</S> — United States, Canada, Mexico, Central America & Caribbean
            </>,
            <>
              🌎 <S>South America</S> — Brazil, Argentina, Colombia, Chile, Peru, and more
            </>,
            <>
              🌍 <S>Europe</S> — UK, Germany, France, Italy, Spain, and 40+ more European nations
            </>,
            <>
              🌏 <S>CIS & Central Asia</S> — Russia, Kazakhstan, Uzbekistan, Kyrgyzstan, Tajikistan, Turkmenistan
            </>,
            <>
              🏝️ <S>Oceania</S> — Australia, New Zealand, and Pacific islands
            </>,
          ]}
        />
        <P>
          Columns: Rank, Move, Player (name + tag), Clan Tag, Country (flag + name), Chips, Status. <S>HOF badge (🏆)</S> appears next to Hall of Fame players' names. <S>Status column</S> shows championship prize tier for top 100. Shows top 100 per region.
        </P>
      </InfoCard>

      <InfoCard title="🏅 Milestone Badge System — What Are These Badges?" accent="text-yellow-300">
        <P>
          Every player is assigned a <S>Milestone Badge</S> based on their <S>lifetime banked chips</S>. This badge appears beside your name on the Global View leaderboard, in your "Your Rank" summary card, and in the Player Inspector.
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              Badges <S>automatically upgrade</S> when your banked chips cross a threshold — no action needed.
            </>,
            <>
              Badges <S>can downgrade</S> if your banked chips fall below a tier's requirement (e.g., by buying into arenas and dying without extracting).
            </>,
            <>Your tier is always calculated from your <S>current banked chip balance</S> in real-time.</>,
            <>
              Only <S>extracted chips</S> count — carried chips lost in-arena do NOT contribute.
            </>,
          ]}
        />
        <RuleTable
          columns={['Badge', 'Tier Name', 'Min. Banked Chips', 'Description']}
          widths={[1.1, 1.6, 1.4, 2.6]}
          rows={[
            [
              <TC key="b" c={BADGE_COLORS.rookie} bold>
                🛡️ Rookie
              </TC>,
              <TC key="t" c={BADGE_COLORS.rookie}>
                Rookie
              </TC>,
              <TC key="m" dim>
                0 — 99,999
              </TC>,
              <TC key="d" dim>
                Starting tier for all new players. Just getting started!
              </TC>,
            ],
            [
              <TC key="b" c={BADGE_COLORS.bronze} bold>
                🥉 Bronze
              </TC>,
              <TC key="t" c={BADGE_COLORS.bronze}>
                Bronze Elite
              </TC>,
              <TC key="m" dim>
                100K+ (1 Lakh)
              </TC>,
              <TC key="d" dim>
                First milestone. Proven arena survival skills.
              </TC>,
            ],
            [
              <TC key="b" c={BADGE_COLORS.silver} bold>
                🥈 Silver
              </TC>,
              <TC key="t" c={BADGE_COLORS.silver}>
                Silver Commander
              </TC>,
              <TC key="m" dim>
                500K+ (5 Lakhs)
              </TC>,
              <TC key="d" dim>
                Consistent extractor with strategic awareness.
              </TC>,
            ],
            [
              <TC key="b" c={BADGE_COLORS.gold} bold>
                🥇 Gold
              </TC>,
              <TC key="t" c={BADGE_COLORS.gold}>
                Gold Apex Vanguard
              </TC>,
              <TC key="m" dim>
                1M+ (10 Lakhs)
              </TC>,
              <TC key="d" dim>
                Elite player — top-tier extraction machine.
              </TC>,
            ],
            [
              <TC key="b" c={BADGE_COLORS.platinum} bold>
                💎 Platinum
              </TC>,
              <TC key="t" c={BADGE_COLORS.platinum}>
                Platinum Sovereign
              </TC>,
              <TC key="m" dim>
                2.5M+ (25 Lakhs)
              </TC>,
              <TC key="d" dim>
                Arena dominator — feared by rivals.
              </TC>,
            ],
            [
              <TC key="b" c={BADGE_COLORS.diamond} bold>
                🔮 Diamond
              </TC>,
              <TC key="t" c={BADGE_COLORS.diamond}>
                Diamond Warlord
              </TC>,
              <TC key="m" dim>
                5M+ (50 Lakhs)
              </TC>,
              <TC key="d" dim>
                Legendary status — a true warlord of the arena.
              </TC>,
            ],
            [
              <TC key="b" c={BADGE_COLORS.omega} bold>
                👑 Omega
              </TC>,
              <TC key="t" c={BADGE_COLORS.omega}>
                Omega Legend
              </TC>,
              <TC key="m" dim>
                10M+ (1 Crore)
              </TC>,
              <TC key="d" dim>
                The pinnacle. Ultimate NaagMoney arena champion.
              </TC>,
            ],
          ]}
        />
      </InfoCard>

      <InfoCard title="🏅 Milestone Tier Ranks — Filter by Achievement Level" accent="text-yellow-300">
        <P>
          Filter by milestone tier using the badge buttons. Each board lists players whose <S>current badge</S> is that tier — badges are exclusive (a player holds exactly one), so boards never overlap:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              ⭐ <S>All Tiers</S> — Every ranked player (top 100)
            </>,
            <>
              🛡️ <S>Rookie</S> — Badge holders below 100K banked chips
            </>,
            <>
              🥉 <S>Bronze Elite</S> — Badge holders from 100K up to 500K
            </>,
            <>
              🥈 <S>Silver Commander</S> — Badge holders from 500K up to 1M
            </>,
            <>
              🥇 <S>Gold Apex Vanguard</S> — Badge holders from 1M up to 2.5M
            </>,
            <>
              💎 <S>Platinum Sovereign</S> — Badge holders from 2.5M up to 5M
            </>,
            <>
              🔮 <S>Diamond Warlord</S> — Badge holders from 5M up to 10M
            </>,
            <>
              👑 <S>Omega Legend</S> — Badge holders at 10M and beyond
            </>,
          ]}
        />
        <P>
          Columns: Rank, Move, Player (name + tag), Clan Tag, Country (flag + name), Chips. <S>No Status column</S> on this tab. <S>HOF badge (🏆)</S> appears next to Hall of Fame players' names. The #1 player in each non-Rookie tier board gets a "👑 FIRST" badge. Shows top 100 per tier.
        </P>
      </InfoCard>

      <InfoCard title="📊 Milestone History — Your Achievement Timeline" accent="text-amber-300">
        <P>
          The <S>Find Me</S> rank summary card shows your personal milestone journey:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Timeline entries</S> — Each achieved milestone shows: badge icon, tier name, the chips you had when you reached it, and the <S>exact date + time (UTC)</S> you achieved it.
            </>,
            <>Only tiers you have actually reached are listed — the card stays clean while you're still climbing.</>,
          ]}
        />
        <P>Milestones are recorded automatically the moment your banked chips cross a tier threshold.</P>
      </InfoCard>

      <InfoCard title="🏆 Championship Prize Badges on Rows" accent="text-yellow-300">
        <P>
          On Summit, Global, National, and Regional tabs, players in the top 100 earn a <S>Championship Prize badge</S> in the Status column based on their rank:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Rank #1</S> — "👑 World Champion" (gold)
            </>,
            <>
              <S>Rank #2-10</S> — "🥈 Elite 10" (silver)
            </>,
            <>
              <S>Rank #11-50</S> — "🥉 Masters 50" (bronze)
            </>,
            <>
              <S>Rank #51-100</S> — "🛡️ Qualifier 100" (slate)
            </>,
          ]}
        />
        <P>
          These badges <S>mirror the Annual Championship prize tiers</S> (see Section 13) so you can see at a glance which prize bracket a rank falls in. The championship itself is open to <S>everyone</S> — registration is free and never automatic — and the real prizes (5M / 2.5M / 1M / 250K chips) go to the top 100 of the <S>registered</S> championship standings at the Jan 1 close, not to these lobby-board badges. The <S>Tiers tab does not show</S> Status badges.
        </P>
      </InfoCard>

      <InfoCard title="🔍 Search & Player Inspector" accent="text-info">
        <P>
          <S>Search:</S> A search box at the top lets you filter the visible list in real-time. Type a player name, VM tag (VM-XXXXXX), or clan tag to find specific players.
        </P>
        <P>
          <S>Player Inspector:</S> On desktop, click any row to open the full profile inspector — name, country, chips, level, clan, milestone badge, and their rank in the view you clicked from (global, national, or regional chip). On mobile, tap a row to expand a quick detail strip (country, clan, level, prize tier); tap again to collapse.
        </P>
      </InfoCard>

      <InfoCard title="Empty Boards" accent="text-slate-300">
        <P>
          If no real players qualify for a view yet (e.g., no players from a specific country, or no one has reached a tier), the tab simply shows an <S>empty state</S> — no fake filler rows. The moment real players qualify, they appear here automatically.
        </P>
      </InfoCard>

      <InfoCard title="Auto-Refresh" accent="text-emerald-300">
        <P>
          Leaderboards auto-refresh every 30 minutes. Click the <S>Refresh</S> button to fetch the latest data immediately. "Last sync" timestamp shows when data was last fetched.
        </P>
      </InfoCard>

      <InfoCard title="📺 Live Ticker Bar" accent="text-rose-300">
        <P>
          Just under the Leaderboard header, a small <S>Live Ticker</S> bar shows <S>real platform activity</S> — live aggregate stats straight from the server, refreshed every 30 seconds: matches played today, extractions, chips banked, eliminations, and total registered agents.
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              Messages come from the live stats endpoint — they reflect <S>actual platform activity</S>, not fabricated hype
            </>,
            <>Only visible when real activity data exists (hidden on a fresh/empty server)</>,
          ]}
        />
      </InfoCard>
    </Section>
  );
}
