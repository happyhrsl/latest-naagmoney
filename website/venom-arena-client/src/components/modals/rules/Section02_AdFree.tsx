/* Section — Ad-Free Pass & Virtual Tickets (standalone; extracted from Modes) */
'use client';

import { InfoCard } from './_helpers';

export function Section02_AdFree() {
  return (
    <>
      <InfoCard title="🛡️ Ad-Free Pass & Virtual Tickets — Go Ad-Free Station (Full Plan Matrix)" accent="text-emerald-300">
        <ul className="list-disc pl-4 space-y-1 text-slate-400 text-[11px] mt-1">
          <li><strong>What it does:</strong> a one-time <strong>Time Pass</strong> removes every ad for its duration — the pre-join gate is skipped entirely (straight in, every join). Open the <strong>Ad-Free Pass &amp; Tickets</strong> station from the Lobby HQ dashboard.</li>
          <li><strong>Where to buy:</strong> on the website via card checkout or inside the <strong>NaagMoney mobile app</strong> via Google Play / App Store billing. Sign in with the same account and your pass + tickets appear everywhere instantly.</li>
          <li><strong>Time stacks:</strong> buying another pass while one is active <strong>extends</strong> your ad-free date — it never overlaps or wastes days.</li>
          <li><strong>Virtual Tickets:</strong> every pass bundles tickets upfront (never expire). Each ticket is <strong>one completely free entry</strong> — no Arena Entry, no ad — to <strong>Jade Corridor</strong> (the 1,000-chip online arena). Redeem on the arena join screen via <strong>Join with Ticket</strong>.</li>
          <li><strong>January 1 safe:</strong> passes and tickets are never touched by the New Year wallet reset — only banked chips reset.</li>
          <li><strong>Refund policy:</strong> all pass and ticket purchases are final and non-refundable (forfeited if the account is closed or banned for cheating).</li>
        </ul>
        <div className="overflow-x-auto mt-2">
          <table className="w-full text-[10px] border-collapse">
            <thead>
              <tr className="text-slate-400 border-b border-slate-800">
                <th className="text-left py-1 pr-2">Pass</th>
                <th className="text-left py-1 pr-2">Ad-Free</th>
                <th className="text-left py-1 pr-2">Price</th>
                <th className="text-left py-1 pr-2">Tickets</th>
                <th className="text-left py-1">Highlight</th>
              </tr>
            </thead>
            <tbody className="text-slate-300">
              <tr className="border-b border-slate-900"><td className="py-1 pr-2 font-bold">Starter Shield</td><td className="py-1 pr-2">5 Days</td><td className="py-1 pr-2">$1.19</td><td className="py-1 pr-2 text-reward">+10</td><td className="py-1">Pocket-change entry</td></tr>
              <tr className="border-b border-slate-900"><td className="py-1 pr-2 font-bold">Vacation Pass</td><td className="py-1 pr-2">15 Days</td><td className="py-1 pr-2">$2.99</td><td className="py-1 pr-2 text-reward">+30</td><td className="py-1">Covers a trip</td></tr>
              <tr className="border-b border-slate-900"><td className="py-1 pr-2 font-bold">The Standard</td><td className="py-1 pr-2">30 Days</td><td className="py-1 pr-2">$5.99</td><td className="py-1 pr-2 text-reward">+70</td><td className="py-1">Full month</td></tr>
              <tr className="border-b border-slate-900"><td className="py-1 pr-2 font-bold text-pink-300">Best Seller</td><td className="py-1 pr-2">3 Months</td><td className="py-1 pr-2">$11.99</td><td className="py-1 pr-2 text-reward">+160</td><td className="py-1">A whole season</td></tr>
              <tr className="border-b border-slate-900"><td className="py-1 pr-2 font-bold">Semi-Annual Elite</td><td className="py-1 pr-2">6 Months</td><td className="py-1 pr-2">$19.99</td><td className="py-1 pr-2 text-reward">+320</td><td className="py-1">Half a year</td></tr>
              <tr><td className="py-1 pr-2 font-bold">Ultimate Value</td><td className="py-1 pr-2">1 Year</td><td className="py-1 pr-2">$34.99</td><td className="py-1 pr-2 text-reward">+700</td><td className="py-1">Set and forget</td></tr>
            </tbody>
          </table>
        </div>
      </InfoCard>
    </>
  );
}
