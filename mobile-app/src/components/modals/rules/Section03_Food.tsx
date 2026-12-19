// Section 3 — Food Orbs & Star Chips
// Native port of venom-arena-client/src/components/modals/rules/Section03_Food.tsx

import React from 'react';
import { Section, InfoCard, Bullets, S, P, Lead } from './_helpers';

export function Section03_Food() {
  return (
    <Section title="3. FOOD ORBS & STAR CHIPS" accent="text-amber-400">
      <Lead>Two types of collectibles exist on the arena floor:</Lead>
      <InfoCard title="🟢 Food Orbs (3 sizes)" accent="text-emerald-300">
        <Bullets
          gap={2}
          items={[
            <>
              <S>Small:</S> 1 point, green glow (93% chance — very common)
            </>,
            <>
              <S>Medium:</S> 3 points, blue glow (4% chance)
            </>,
            <>
              <S>Large:</S> 5 points, pink glow (3% chance — rare)
            </>,
          ]}
        />
        <P>
          Eating food increases score and body length. Length growth is logarithmic in your score — early food grows you fast, later food adds length more gradually. ALL snakes eat food orbs. Food orbs do NOT affect carried chips.
        </P>
      </InfoCard>
      <InfoCard title="💀 Death Food Orbs (Body Drop)" accent="text-rose-300">
        <Bullets
          gap={2}
          items={[
            <>
              When any snake (bot or player) dies from <S>collision</S>, their body transforms into food orbs <S>scattered along the body path</S>.
            </>,
            <>
              Total food value = the dead snake's <S>entire score</S>, guaranteed — nothing is lost.
            </>,
            <>
              The corpse drops up to <S>500 orb slots</S> (capped by body length): roughly <S>40% large, 30% medium, 30% small</S>, shuffled along the body. Each orb's point value is <S>stacked</S> so the orbs always sum to the full score.
            </>,
            <>Bigger kills pay better: a long high-score corpse drops more slots carrying more value per orb — cutting off a giant is worth the effort.</>,
            <>
              <S>ALL snakes</S> (players + bots) can eat death food → increases score/size only.
            </>,
            <>
              <S>Wall death:</S> NO food orbs drop (score is destroyed to prevent edge farming), but carried chips <S>DO</S> drop as stars along the body trail.
            </>,
            <>
              Death food orbs are <S>completely separate from stars</S> — food affects score/size, stars affect carried chips.
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="Star Chips (Chip Fragments from Death)" accent="text-amber-300">
        <Bullets
          gap={2}
          items={[
            <>
              A player enters the arena with their <S>Arena Entry chips</S>. During the match, collecting stars from dead opponents increases their <S>carried chips</S> (Arena Entry + star value collected). This total is shown above the player's head.
            </>,
            <>
              <S>Carried Chips</S> = Arena Entry chips + collected star value. Food orbs and boost do NOT affect carried chips — they only affect score and size.
            </>,
            <>
              When a <S>real player dies</S>, their carried chips transform into exactly <S>10 stars</S> dropped <S>along the dead player's body trail</S> (same positions as their body segments).
            </>,
            <>
              Star values use a <S>no-decimal system</S>: Stars 1–9 each get <S>⌊carried chips ÷ 10⌋</S>. Star 10 gets the <S>remainder</S> (guaranteeing the exact total is preserved).
            </>,
            <>
              <S>Example 1:</S> 275c → 9 stars of <S>27c</S> + 1 star of <S>32c</S> = 275c total ✓
            </>,
            <>
              <S>Example 2:</S> 11c → 9 stars of <S>1c</S> + 1 star of <S>2c</S> = 11c total ✓
            </>,
            <>
              <S>Example 3:</S> 7c → 9 stars of <S>0c</S> (not spawned) + 1 star of <S>7c</S> = 7c total ✓
            </>,
            <>
              Each star's <S>visual size</S> matches the dead player's body width (thicker snake = bigger stars).
            </>,
            <>
              Only <S>real players</S> can collect stars. Bots cannot see, touch, or collect stars.
            </>,
            <>
              Collecting a star adds its chip value to your <S>carried chips</S> (not score).
            </>,
            <>
              Bots <S>never</S> drop stars on death — they vanish cleanly.
            </>,
          ]}
        />
      </InfoCard>
    </Section>
  );
}
