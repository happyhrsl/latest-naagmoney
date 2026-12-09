// Section 14 — Hall of Fame
// Native port of venom-arena-client/src/components/modals/rules/Section14_HOF.tsx

import React from 'react';
import { Section, InfoCard, Bullets, S, P, RuleTable, TC } from './_helpers';
import { theme } from '@/components/ui';

export function Section14_HOF() {
  return (
    <Section title="14. HALL OF FAME" accent="text-yellow-400">
      <InfoCard title="🏆 What is the Hall of Fame?" accent="text-yellow-300">
        <P>
          The <S>Hall of Fame (HOF)</S> is NaagMoney's <S>permanent shrine</S> celebrating legendary players. Every inductee's record is stored in the database and can <S>never be removed</S> — it is truly immortal.
        </P>
        <P>
          There are <S>two induction paths</S>:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Milestone Induction:</S> Reach lifetime banked chip thresholds (1 Lakh to 1 Crore)
            </>,
            <>
              <S>Championship Induction:</S> Finish in the top 100 of any Annual Championship
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title="⭐ Milestone Induction Path" accent="text-amber-300">
        <P>
          When your <S>total banked chips</S> cross a milestone threshold for the <S>first time</S>, you're automatically inducted into the HOF:
        </P>
        <RuleTable
          columns={['Threshold', 'Badge', 'Details']}
          widths={[1.3, 1.7, 2.2]}
          rows={[
            [
              <TC key="t" c={theme.warning} mono>
                1,00,000c
              </TC>,
              <TC key="b">🥉 Bronze Elite</TC>,
              <TC key="d" dim>
                First step to immortality
              </TC>,
            ],
            [
              <TC key="t" c={theme.foreground} mono>
                5,00,000c
              </TC>,
              <TC key="b">🥈 Silver Commander</TC>,
              <TC key="d" dim>
                Half a million club
              </TC>,
            ],
            [
              <TC key="t" c={theme.primary} mono>
                10,00,000c
              </TC>,
              <TC key="b">🥇 Gold Apex Vanguard</TC>,
              <TC key="d" dim>
                Millionaire status
              </TC>,
            ],
            [
              <TC key="t" c={theme.goldBright} mono>
                25,00,000c
              </TC>,
              <TC key="b">💎 Platinum Sovereign</TC>,
              <TC key="d" dim>
                Elite tier
              </TC>,
            ],
            [
              <TC key="t" c={theme.primary} mono>
                50,00,000c
              </TC>,
              <TC key="b">🔮 Diamond Warlord</TC>,
              <TC key="d" dim>
                Top 0.1% of players
              </TC>,
            ],
            [
              <TC key="t" c={theme.primary} mono>
                1,00,00,000c
              </TC>,
              <TC key="b">👑 Omega Immortal God</TC>,
              <TC key="d" dim>
                Legendary — 1 Crore+
              </TC>,
            ],
          ]}
        />
      </InfoCard>

      <InfoCard title="🏆 Championship Induction Path" accent="text-yellow-300">
        <P>
          When an Annual Championship season closes (<S>Jan 1st</S>), the <S>top 100 finishers</S> are automatically inducted with rank-based badges and titles:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>#1 (Crown):</S> 👑 Crown badge + "RANK 1: GRAND CHAMPION" title
            </>,
            <>
              <S>#2-10 (Silver):</S> 🥈 Silver badge + "TOP 10 LEGENDS" title
            </>,
            <>
              <S>#11-50 (Bronze):</S> 🥉 Bronze badge + "ELITE MASTERS" title
            </>,
            <>
              <S>#51-100 (Contender):</S> 🛡️ Contender badge + "CHAMPIONSHIP CONTENDERS" title
            </>,
          ]}
        />
        <P>
          Each championship year creates a <S>separate induction record</S> — a player can be inducted multiple times across different years. See Section 13 for the prize payouts that come with induction.
        </P>
      </InfoCard>

      <InfoCard title="🛡️ HOF Permanence Rules" accent="text-emerald-300">
        <P>
          HOF records are <S>immutable</S>:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              Milestone inductions are based on the <S>first time</S> you reach a tier — even if your chips later drop below, the HOF entry stays
            </>,
            <>
              Championship inductions are <S>finalized on Jan 1st</S> and locked permanently
            </>,
            <>There is no appeal, removal, or expiration of HOF records</>,
            <>
              HOF status is visible everywhere — a small 🏆 icon on <S>leaderboard rows</S>, your highest badge in the <S>player inspector</S>
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title="👤 Checking Your HOF Status" accent="text-info">
        <P>View your HOF profile in several places:</P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Hall of Fame tab</S> — Full profile with all inductions, next milestone goal, and live stats
            </>,
            <>
              <S>Player Inspector</S> — HOF badge shown at the top of the overview tab
            </>,
            <>
              <S>Leaderboard rows</S> — Small HOF icon (🏆) next to your name if inducted
            </>,
            <>
              <S>Championship podium</S> — HOF badge visible on top-3 contenders
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title="🏛️ Browsing the Wings" accent="text-amber-300">
        <P>
          The Hall of Fame tab has <S>three sub-tabs</S>:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>My HOF Profile</S> — your total inductions, current banked chips, your next milestone target, and every induction you hold
            </>,
            <>
              <S>Champions Wing</S> — browse championship inductees by year (year chips, current year marked), search by name, VM-tag, or clan, and click any row to open the player inspector. Each year reads in podium order (#1 first)
            </>,
            <>
              <S>Milestones Wing</S> — every milestone inductee listed in <S>induction order</S> (earliest achievers first — #1 in a tier filter is the first player ever to reach that tier), with tier filter chips showing per-tier counts, search, a <S>First!</S> pill on each tier's first achiever, and a <S>Find Me</S> button that scrolls to your row
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title="📊 HOF Statistics" accent="text-info">
        <P>The HOF tab shows aggregate stats for the entire server:</P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Total Inducted Players:</S> Count of unique players with at least one HOF entry
            </>,
            <>
              <S>Total Entries:</S> Sum of all inductions (one player can have multiple)
            </>,
            <>
              <S>Milestone / Championship Inductees:</S> Unique players on each induction path
            </>,
            <>
              <S>Per-Tier Counts:</S> How many inductees hold each milestone tier — shown in brackets on the tier filter chips in the Milestones Wing
            </>,
            <>
              <S>First Achievers:</S> The very first player to reach each milestone tier is marked with a "First!" pill in the Milestones Wing
            </>,
            <>
              <S>Championship Years:</S> Which years have inductees — shown as year filter chips in the Champions Wing
            </>,
          ]}
        />
      </InfoCard>
    </Section>
  );
}
