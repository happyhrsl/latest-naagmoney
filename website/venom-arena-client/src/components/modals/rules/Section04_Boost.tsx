/* Section 4 — Boost Mechanic */
'use client';

import { Zap } from 'lucide-react';
import { Section, InfoCard } from './_helpers';

export function Section04_Boost() {
  return (
    <Section icon={<Zap className="w-4 h-4" />} title="4. BOOST MECHANIC" accent="text-info">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <InfoCard title="How Boost Works" accent="text-info">
          <ul className="list-disc pl-4 space-y-0.5">
            <li>Hold Space / Left-click / Boost button</li>
            <li>Speed: 3.0 → 6.0 (nearly 2x faster)</li>
            <li>~12 times per second, tail drops a <strong>food orb</strong> (continuous trail)</li>
            <li>Snake <strong>shrinks</strong> as it burns score</li>
            <li>Available from score 1 — boost safely right after spawning</li>
            <li><strong>Costs score:</strong> boosting burns earned mass faster than eating grows it</li>
          </ul>
        </InfoCard>
        <InfoCard title="Strategy Tips" accent="text-rose-300">
          <ul className="list-disc pl-4 space-y-0.5">
            <li>Use to cut off rivals or escape danger</li>
            <li>Boosting burns earned mass faster than eating grows it</li>
            <li>Dropped food orbs can be collected by anyone</li>
            <li>In head-on crashes a boosting snake wins — but only against snakes worth <strong>at most 4×</strong> your score (you must hold at least 25% of their score)</li>
            <li>Never boost into the red boundary — it kills instantly</li>
          </ul>
        </InfoCard>
      </div>
    </Section>
  );
}
