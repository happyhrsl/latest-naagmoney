import type { Metadata } from 'next';
import { PageNav } from '@/components/layout/page-nav';

export const metadata: Metadata = {
  title: 'Fair Play — NaagMoney',
  description: 'NaagMoney is 100% free-to-play with virtual chips only. No real money, no gambling, no crypto, no payouts. Learn about our fair play policies and fair play policies and anti-cheat measures.',
  alternates: { canonical: 'https://naagmoney.com/fair-play' },
  openGraph: {
    title: 'Fair Play — NaagMoney',
    description: 'NaagMoney is 100% free-to-play. Virtual chips only — no real money, no gambling, no crypto.',
    url: 'https://naagmoney.com/fair-play',
    type: 'website',
  },
};

export default function FairPlayPage() {
  return (
    <main className="min-h-screen bg-[#0f0700] text-slate-100 px-4 py-12 sm:py-20">
      <PageNav />
      <div className="max-w-3xl mx-auto">
        <h1 className="text-3xl sm:text-4xl font-bold text-[#fbbf24] mb-6">
          Fair Play
        </h1>

        <div className="bg-emerald-950/30 border border-emerald-800 rounded-lg p-6 mb-8">
          <p className="text-lg text-[#fcd34d] font-semibold">
            NaagMoney is 100% free-to-play. All chips are virtual and have NO real-world value.
            There is no real money, no gambling, no cryptocurrency, and no payouts of any kind.
          </p>
        </div>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold text-white mb-3">Virtual Chips Only</h2>
          <p className="text-slate-300 leading-relaxed mb-4">
            All chips in NaagMoney are purely virtual currency used for in-game progression.
            They cannot be purchased with real money, sold for real money, or exchanged for
            any real-world goods or services. Chips exist solely to track your in-game
            progress and determine which arena tiers you can access.
          </p>
          <p className="text-slate-300 leading-relaxed">
            New players receive a starting balance of free virtual chips. Additional chips
            are earned through gameplay (eating food, collecting star chips, extracting
            from matches) and through daily rewards, hourly bonuses, and season pass rewards.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold text-white mb-3">No Gambling</h2>
          <p className="text-slate-300 leading-relaxed mb-4">
            NaagMoney is not a gambling platform. The Arena Entry (the virtual points you pay to enter a
            match) and commission mechanics are game design elements that create risk-reward tension — they
            are not betting or wagering mechanisms. The commission (20% with 4+ players, 0% with fewer) is
            burned (removed from circulation) to maintain economic balance, not collected as house revenue.
          </p>
          <p className="text-slate-300 leading-relaxed">
            There are no odds, no betting, no jackpots, and no random number generators
            that determine outcomes. Match outcomes are determined entirely by player skill
            (steering, cut-offs, extraction timing) and the game&apos;s deterministic physics
            simulation.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold text-white mb-3">No Real-Money Transactions</h2>
          <p className="text-slate-300 leading-relaxed mb-4">
            NaagMoney does not sell chips for real money. The only optional purchases are:
          </p>
          <ul className="list-disc list-inside text-slate-300 space-y-2 mb-4">
            <li><strong className="text-[#fbbf24]">Time Passes</strong> — remove ads for a duration (5 days to 1 year) and include bonus Virtual Tickets (free arena entries). These are convenience items, not gameplay advantages.</li>
            <li><strong className="text-[#fbbf24]">Cosmetics</strong> — purely visual skins, trails, and animations. They do not affect gameplay, hitboxes, or collision.</li>
          </ul>
          <p className="text-slate-300 leading-relaxed">
            None of these purchases provide a competitive advantage. The game is fully
            playable and competitive without any purchase.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold text-white mb-3">Anti-Cheat & Fair Competition</h2>
          <p className="text-slate-300 leading-relaxed mb-4">
            NaagMoney uses server-authoritative physics. All snake movement, collision, and
            food collection are validated on the server — not the client. This means players
            cannot modify their client to gain unfair advantages (speed hacks, collision
            bypasses, auto-eat, etc.).
          </p>
          <p className="text-slate-300 leading-relaxed">
            Players caught using third-party tools, exploits, or bots are permanently banned.
            Reports can be submitted through the in-game report system or via our contact page.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold text-white mb-3">Healthy Play Habits</h2>
          <p className="text-slate-300 leading-relaxed mb-4">
            While NaagMoney involves no real money, we encourage healthy play habits. The
            game is designed for casual entertainment — sessions typically last 5-15 minutes.
            We recommend taking breaks between sessions and not playing for extended periods.
          </p>
          <p className="text-slate-300 leading-relaxed">
            If you feel that your gaming habits are affecting your daily life, we encourage
            you to take a break and reach out to your local health authority or a trusted
            person in your support network. You can also{' '}
            <a href="/contact" className="text-[#fbbf24] hover:underline">contact our support team</a>{' '}
            if you would like us to temporarily disable your account.
          </p>
        </section>

        <section className="mb-8">
          <h2 className="text-2xl font-semibold text-white mb-3">Yearly Chip Reset</h2>
          <p className="text-slate-300 leading-relaxed">
            On January 1st of each year, all player chip wallets reset to zero for the New
            Year Championship season. This ensures all players start fresh each year and
            prevents chip inflation. Your level, stats, cosmetics, Time Passes, and Virtual
            Tickets are NOT affected by the reset.
          </p>
        </section>
      </div>
    </main>
  );
}
