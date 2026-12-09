// Section 7 — Map & Safe Spawning
// Native port of venom-arena-client/src/components/modals/rules/Section07_Map.tsx

import React from 'react';
import { Section, InfoCard, Bullets, S } from './_helpers';

export function Section07_Map() {
  return (
    <Section title="7. MAP & SAFE SPAWNING" accent="text-emerald-400">
      <InfoCard title="Online Map" accent="text-emerald-300">
        <Bullets
          gap={2}
          items={[
            <>Circular arena (29,000px radius) shared by every tier</>,
            <>
              Boundary <S>breathes</S>: shrinks/grows by up to ~8% of the radius on a 60-second cycle (30s in, 30s out) — watch the edge!
            </>,
            <>Outside boundary = instant death</>,
          ]}
        />
      </InfoCard>
      <InfoCard title="Offline Map" accent="text-amber-300">
        <Bullets
          gap={2}
          items={[
            <>
              Circular arena — size depends on the practice tier: <S>Easy 29,000px</S>, <S>Medium 20,000px</S>, <S>Hard 14,000px</S> radius
            </>,
            <>
              Boundary <S>breathes</S> exactly like online (~8% on a 60-second cycle) — <S>touching the edge kills you</S>, so watch it while practicing!
            </>,
            <>Hard is 4× denser than Easy — smaller map, scarcer food, more aggressive bots</>,
          ]}
        />
      </InfoCard>
      <InfoCard title="Safe Spawning" accent="text-info">
        <Bullets
          gap={2}
          items={[
            <>
              <S>Online:</S> at least 600px from every snake's head, with extra body-aware checks so you never materialize inside a coil
            </>,
            <>
              <S>Offline:</S> 400px from every snake
            </>,
            <>Spawn zone sits well inside the boundary (within ~85% of the map radius)</>,
            <>
              <S>2s spawn protection</S> (invulnerable)
            </>,
          ]}
        />
      </InfoCard>
    </Section>
  );
}
