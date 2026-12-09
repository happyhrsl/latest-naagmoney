// Section 5 — Collision Rules
// Native port of venom-arena-client/src/components/modals/rules/Section05_Collision.tsx

import React from 'react';
import { Section, InfoCard, Bullets, S, P } from './_helpers';

export function Section05_Collision() {
  return (
    <Section title="5. COLLISION RULES" accent="text-rose-400">
      <InfoCard title="Head-to-Body Collision" accent="text-rose-300">
        <P>
          If your head hits another snake's body, <S>YOU die</S>. Your body transforms into food orbs spread along your body path, and if you had carried chips, <S>10 stars</S> drop along your body trail.
          <S>Every body segment is lethal</S> — there is no "neck" immunity. If two snakes hit each other's bodies at the same time, whichever head <S>crossed a body first</S> in that instant dies — a perfectly simultaneous crossing (practically impossible) eliminates both.
        </P>
      </InfoCard>
      <InfoCard title="Head-on Collision (Head vs Head)" accent="text-amber-300">
        <Bullets
          gap={2}
          items={[
            <>
              <S>Exactly one snake boosting:</S> the booster survives — but only if its score is at least <S>25%</S> of the opponent's score (head-on boost gate). Below that, the higher score wins
            </>,
            <>
              <S>Neither or both boosting:</S> the <S>higher score wins</S>, the smaller score dies
            </>,
            <>
              <S>Equal score:</S> exactly <S>one</S> snake dies and one survives — the engine never eliminates both (a deterministic internal tiebreaker picks the survivor)
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="Map Boundary (Online Only)" accent="text-emerald-300">
        <Bullets
          gap={2}
          items={[
            <>
              Going outside the circular map = <S>instant death</S>. The boundary <S>breathes</S> — it slowly shrinks and grows by up to ~8% of the arena radius on a 60-second cycle (30s in, 30s out).
            </>,
            <>
              <S>Food Orbs:</S> NONE — score is completely destroyed (prevents edge farming).
            </>,
            <>
              <S>Stars:</S> YES — if a player with carried chips hits the wall, their <S>10 stars</S> drop along their body trail. Other players can collect them.
            </>,
            <>
              <S>Player loses everything:</S> Both score and carried chips are gone.
            </>,
            <>
              <S>Bot wall death:</S> Vanish cleanly — 0 food, 0 stars (bots never carry chips).
            </>,
          ]}
        />
      </InfoCard>
    </Section>
  );
}
