// Section 1 — Controls
// Native port of venom-arena-client/src/components/modals/rules/Section01_Controls.tsx

import React from 'react';
import { Section, InfoCard, P } from './_helpers';

export function Section01_Controls() {
  return (
    <Section title="1. CONTROLS" accent="text-info">
      <InfoCard title="🖱️ Mouse / Touch" accent="text-info">
        <P>Move cursor to steer. Left-click or hold for Boost. On mobile, drag the joystick — push far for boost.</P>
      </InfoCard>
      <InfoCard title="⌨️ Keyboard" accent="text-amber-300">
        <P>WASD or Arrow Keys to steer. Hold Space/Shift for Boost. Hold E for Extract.</P>
      </InfoCard>
    </Section>
  );
}
