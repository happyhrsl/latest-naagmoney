// Section 4 — Boost Mechanic
// Native port of venom-arena-client/src/components/modals/rules/Section04_Boost.tsx

import React from 'react';
import { Section, InfoCard, Bullets, S } from './_helpers';

export function Section04_Boost() {
  return (
    <Section title="4. BOOST MECHANIC" accent="text-info">
      <InfoCard title="How Boost Works" accent="text-info">
        <Bullets
          gap={2}
          items={[
            <>Hold Space / Left-click / Boost button</>,
            <>Speed: 3.0 → 6.0 (nearly 2x faster)</>,
            <>
              ~12 times per second, tail drops a <S>food orb</S> (continuous trail)
            </>,
            <>
              Snake <S>shrinks</S> as it burns score
            </>,
            <>Available from score 1 — boost safely right after spawning</>,
            <>
              <S>Costs score:</S> boosting burns earned mass faster than eating grows it
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="Strategy Tips" accent="text-rose-300">
        <Bullets
          gap={2}
          items={[
            <>Use to cut off rivals or escape danger</>,
            <>Boosting burns earned mass faster than eating grows it</>,
            <>Dropped food orbs can be collected by anyone</>,
            <>
              In head-on crashes a boosting snake wins — but only against snakes worth <S>at most 4×</S> your score (you must hold at least 25% of their score)
            </>,
            <>Never boost into the red boundary — it kills instantly</>,
          ]}
        />
      </InfoCard>
    </Section>
  );
}
