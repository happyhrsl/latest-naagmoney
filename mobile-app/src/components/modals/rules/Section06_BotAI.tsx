// Section 6 — Bot AI Behavior
// Native port of venom-arena-client/src/components/modals/rules/Section06_BotAI.tsx

import React from 'react';
import { Section, InfoCard, Bullets, S } from './_helpers';

export function Section06_BotAI() {
  return (
    <Section title="6. BOT AI BEHAVIOR" accent="text-info">
      <InfoCard title="Harvesting Mode" accent="text-info">
        <Bullets
          gap={2}
          items={[
            <>Seek nearest food orbs (and food clusters)</>,
            <>Dodge players (predictive — 25–45 ticks ahead)</>,
            <>Avoid body segments (120px range) and other snakes (300px range)</>,
            <>Turn away from map boundary</>,
            <>Boost defensively to escape threats; some bot types boost aggressively on higher tiers</>,
            <>Never collect stars (they can't even see them)</>,
          ]}
        />
      </InfoCard>
      <InfoCard title="Bots & the Wall (Online)" accent="text-rose-300">
        <Bullets
          gap={2}
          items={[
            <>
              Bots <S>always steer away</S> from the boundary — there is no scripted self-destruct
            </>,
            <>The breathing boundary can still catch a distracted bot mid-chase</>,
            <>
              <S>Bot wall death = vanish cleanly</S> (0 food, 0 stars)
            </>,
            <>
              Bots killed by collision <S>do</S> drop food orbs like any snake
            </>,
            <>Bots never carry chips, so they never drop stars</>,
          ]}
        />
      </InfoCard>
    </Section>
  );
}
