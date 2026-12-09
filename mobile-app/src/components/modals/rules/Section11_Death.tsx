// Section 11 — Death & Replay
// Native port of venom-arena-client/src/components/modals/rules/Section11_Death.tsx

import React from 'react';
import { Section, InfoCard, Bullets, S } from './_helpers';

export function Section11_Death() {
  return (
    <Section title="11. DEATH & REPLAY" accent="text-rose-400">
      <InfoCard title="When You Die" accent="text-rose-300">
        <Bullets
          gap={2}
          items={[
            <>
              Body transforms to food orbs <S>spread along your body path</S>
            </>,
            <>Food values sum to exactly your total score</>,
            <>
              10 golden star chips drop <S>along your body trail</S> if you had carried chips
            </>,
            <>Anyone can collect your dropped food/stars</>,
            <>Killed by real player → View Profile / Add Friend / Add Rival buttons</>,
          ]}
        />
      </InfoCard>
      <InfoCard title="After Your Death" accent="text-info">
        <Bullets
          gap={2}
          items={[
            <>Your killer is highlighted in the elimination banner</>,
            <>View their profile, add them as a friend or track them as a rival</>,
            <>XP is still awarded for the run — only carried chips are lost</>,
            <>Disconnects: a 12s grace window lets you rejoin your snake</>,
          ]}
        />
      </InfoCard>
    </Section>
  );
}
