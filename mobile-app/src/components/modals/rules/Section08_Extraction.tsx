// Section 8 — Extraction
// Native port of venom-arena-client/src/components/modals/rules/Section08_Extraction.tsx

import React from 'react';
import { Section, InfoCard, Bullets, S } from './_helpers';

export function Section08_Extraction() {
  return (
    <Section title="8. EXTRACTION" accent="text-amber-400">
      <InfoCard title="How to Extract" accent="text-amber-300">
        <Bullets
          gap={2}
          items={[
            <>
              Hold <S>E key</S> (or right-click) or the <S>EXTRACT</S> button
            </>,
            <>3-second progress — forward gliding is allowed</>,
            <>
              <S>Steering restarts progress to 0%</S> — glide straight, but a real course change (more than ≈7°, held briefly) resets the timer. Tiny input tremor is ignored.
            </>,
            <>
              A white-to-green <S>progress ring</S> appears around your snake head — <S>only visible to you</S>, other players cannot see it
            </>,
            <>
              Extract <S>anytime</S> — no minimum threshold
            </>,
            <>
              Extract <S>anywhere</S> — no zone restriction
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="Commission" accent="text-rose-300">
        <Bullets
          gap={2}
          items={[
            <>
              <S>≤3 real players:</S> 0% (keep 100%)
            </>,
            <>
              <S>≥4 real players:</S> 35% (keep 65%)
            </>,
            <>
              Your final commission and banked amount are shown on the <S>"You Banked"</S> result after extracting
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="Extraction UI Elements" accent="text-info">
        <Bullets
          gap={2}
          items={[
            <>
              <S>Progress ring:</S> The white-to-green ring around your head IS the progress bar — it fills over 3 seconds
            </>,
            <>
              <S>EXTRACT button:</S> Bottom-left amber button — hold to extract (keyboard hint: E / Right Click)
            </>,
            <>
              <S>BOOST button:</S> Bottom-left orange button above it — hold to boost (B / Left Click). Boost is available from score 1
            </>,
            <>Release or turn while extracting and the ring resets — just hold still and glide straight</>,
          ]}
        />
      </InfoCard>
    </Section>
  );
}
