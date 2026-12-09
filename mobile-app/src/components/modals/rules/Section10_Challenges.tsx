// Section 10 — Tactical Challenges
// Native port of venom-arena-client/src/components/modals/rules/Section10_Challenges.tsx

import React from 'react';
import { View } from 'react-native';
import { Section, InfoCard, Bullets, ToneCard, MiniTile, S, P, Lead } from './_helpers';

export function Section10_Challenges() {
  return (
    <Section title="10. TACTICAL CHALLENGES" accent="text-emerald-400">
      <Lead>
        Tactical Challenges are daily and weekly missions that reward bonus chips for completing specific in-game objectives. View them in the right sidebar of the Lobby Headquarters. Challenges <S>scale with your level</S> — as you grow, missions get harder but pay more. Every claim also grants <S>+25 XP</S> toward your player level and Season Pass progress.
      </Lead>

      {/* Level Tiers */}
      <InfoCard title="Challenge Level Tiers" accent="text-emerald-300">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {/* Web :20-39 — Novice = bg-emerald-950/30 border-emerald-500/20
              (emeraldDeep tone; was gold — RU2). */}
          <MiniTile tone="emeraldDeep" accent="text-emerald-400" title="Novice" lines={['Level 1–5', '×1.0 reward']} style={{ width: '47%', flexGrow: 1 }} />
          <MiniTile tone="info" accent="text-info" title="Operative" lines={['Level 6–15', '×1.5 reward']} style={{ width: '47%', flexGrow: 1 }} />
          <MiniTile tone="amber" accent="text-amber-400" title="Veteran" lines={['Level 16–30', '×2.5 reward']} style={{ width: '47%', flexGrow: 1 }} />
          <MiniTile tone="red" accent="text-red-400" title="Elite" lines={['Level 31+', '×4.0 reward']} style={{ width: '47%', flexGrow: 1 }} />
        </View>
      </InfoCard>

      {/* Challenge Types — web :45: Daily = bg-emerald-950/20
          border-emerald-500/30 + text-emerald-300 header (RU2, was gold). */}
      <ToneCard tone="emerald" title="Daily Challenges (3 per day)">
        <Bullets
          items={[
            <>
              <S>3 new challenges</S> every day (UTC midnight reset)
            </>,
            <>
              Always <S>3 different categories</S> (no duplicates in same day)
            </>,
            <>
              <S>Anti-repeat:</S> yesterday's challenges are excluded
            </>,
            <>Objectives include: kills, extractions, star collection, score (body length), arena entries, survival time, and extraction streaks</>,
            <>Rewards scale with your level tier (×1.0 to ×4.0)</>,
          ]}
        />
      </ToneCard>

      <ToneCard tone="bronze" title="Weekly Challenges (2 per week)">
        <Bullets
          items={[
            <>
              <S>2 new challenges</S> every Monday (UTC weekly reset)
            </>,
            <>
              Always <S>2 different categories</S>
            </>,
            <>
              <S>Anti-repeat:</S> last week's challenges are excluded
            </>,
            <>Higher difficulty with bigger scaled rewards</>,
            <>Must claim before the week ends!</>,
          ]}
        />
      </ToneCard>

      {/* Streak Bonus */}
      <InfoCard title="🔥 Streak Bonus System" accent="text-amber-300">
        <P>
          Complete and claim <S>ALL daily challenges</S> for consecutive days to build a streak:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>3-day streak</S> → ×1.5 reward bonus on all challenge claims
            </>,
            <>
              <S>7-day streak</S> → ×2.0 reward bonus
            </>,
            <>
              <S>14-day streak</S> → ×3.0 reward bonus
            </>,
            <>Missing a day resets your streak to 0</>,
            <>Your current streak and multiplier are shown in the challenges panel header</>,
          ]}
        />
      </InfoCard>
    </Section>
  );
}
