// Section — Ad-Free Pass & Virtual Tickets (standalone; extracted from Modes)
// Native port of venom-arena-client/src/components/modals/rules/Section02_AdFree.tsx

import React from 'react';
import { InfoCard, Bullets, S, RuleTable, TC } from './_helpers';
import { theme } from '@/components/ui';

const PASS_MATRIX: Array<{ name: string; adFree: string; price: string; tickets: string; highlight: string; nameTone?: string }> = [
  { name: 'Starter Shield', adFree: '5 Days', price: '$1.19', tickets: '+10', highlight: 'Pocket-change entry' },
  { name: 'Vacation Pass', adFree: '15 Days', price: '$2.99', tickets: '+30', highlight: 'Covers a trip' },
  { name: 'The Standard', adFree: '30 Days', price: '$5.99', tickets: '+70', highlight: 'Full month' },
  { name: 'Best Seller', adFree: '3 Months', price: '$11.99', tickets: '+160', highlight: 'A whole season', nameTone: 'text-pink-300' },
  { name: 'Semi-Annual Elite', adFree: '6 Months', price: '$19.99', tickets: '+320', highlight: 'Half a year' },
  { name: 'Ultimate Value', adFree: '1 Year', price: '$34.99', tickets: '+700', highlight: 'Set and forget' },
];

export function Section02_AdFree() {
  return (
    <>
      <InfoCard title="🛡️ Ad-Free Pass & Virtual Tickets — Go Ad-Free Station (Full Plan Matrix)" accent="text-emerald-300">
        <Bullets
          items={[
            <>
              <S>What it does:</S> a one-time <S>Time Pass</S> removes every ad for its duration — the pre-join gate is skipped entirely (straight in, every join). Open the <S>Ad-Free Pass & Tickets</S> station from the Lobby HQ dashboard.
            </>,
            <>
              <S>Where to buy:</S> inside the <S>NaagMoney mobile app</S> via <S>Google Play / App Store billing</S> — open the <S>Go Ad-Free</S> station, pick a pass and confirm the store checkout. Sign in with the same account and your pass + tickets appear everywhere instantly.
            </>,
            <>
              <S>Time stacks:</S> buying another pass while one is active <S>extends</S> your ad-free date — it never overlaps or wastes days.
            </>,
            <>
              <S>Virtual Tickets:</S> every pass bundles tickets upfront (never expire). Each ticket is <S>one completely free entry</S> — no Arena Entry, no ad — to <S>Jade Corridor</S> (the 1,000-chip online arena). Redeem on the arena join screen via <S>Join with Ticket</S>.
            </>,
            <>
              <S>January 1 safe:</S> passes and tickets are never touched by the New Year wallet reset — only banked chips reset.
            </>,
            <>
              <S>Refund policy:</S> all pass and ticket purchases are final and non-refundable (forfeited if the account is closed or banned for cheating).
            </>,
          ]}
        />
        <RuleTable
          columns={['Pass', 'Ad-Free', 'Price', 'Tickets', 'Highlight']}
          widths={[1.5, 1.0, 0.9, 0.9, 1.4]}
          rows={PASS_MATRIX.map((p) => [
            <TC key="p" bold c={p.nameTone === 'text-pink-300' ? theme.danger : undefined}>
              {p.name}
            </TC>,
            <TC key="a">{p.adFree}</TC>,
            <TC key="pr">{p.price}</TC>,
            <TC key="t" c={theme.goldBright}>
              {p.tickets}
            </TC>,
            <TC key="h">{p.highlight}</TC>,
          ])}
        />
      </InfoCard>
    </>
  );
}
