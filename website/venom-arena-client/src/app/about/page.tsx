import type { Metadata } from "next";
import { PageNav } from "@/components/layout/page-nav";

export const metadata: Metadata = {
  title: "About NaagMoney — Free Multiplayer Snake Battle Arena",
  description:
    "Learn about NaagMoney — a 100% free-to-play multiplayer snake battle arena. 30 tiers, real-time PvP, virtual chips only. No real money, no gambling, no crypto. Play in your browser or on mobile.",
  alternates: { canonical: "https://naagmoney.com/about" },
  openGraph: {
    title: "About NaagMoney — Free Multiplayer Snake Battle Arena",
    description:
      "Learn about NaagMoney — a 100% free-to-play multiplayer snake battle arena. 30 tiers, real-time PvP, virtual chips only.",
    url: "https://naagmoney.com/about",
    type: "website",
  },
};

export default function AboutPage() {
  return (
    <main className="min-h-screen bg-[#0f0700] text-slate-100 px-4 py-12 sm:py-20">
        <PageNav />
      <div className="max-w-3xl mx-auto">
        <h1 className="text-3xl sm:text-4xl font-bold text-[#fbbf24] mb-6">
          About NaagMoney
        </h1>

        <p className="text-slate-300 mb-6 leading-relaxed">
          <strong className="text-white">NaagMoney</strong> is a 100% free-to-play
          multiplayer snake battle arena inspired by classic .io games. Hunt, harvest,
          and extract <strong className="text-white">virtual chips</strong> across 30
          deadly tiers — from the beginner-friendly Scrap Alley to the legendary
          billion-chip arenas. No real money. No gambling. No crypto. Just casual
          snake fun.
        </p>

        <h2 className="text-2xl font-semibold text-white mt-10 mb-4">
          Who Makes NaagMoney
        </h2>
        <p className="text-slate-300 mb-4 leading-relaxed">
          NaagMoney is an independent, solo-developed project built and operated from
          Maharashtra, India. The game — including the real-time multiplayer engine,
          the arena tier system, the cosmetics studio, the clan wars, and this website —
          is designed, coded, and maintained by a single developer. There is no parent
          company, no outside investors, and no advertising agency behind it; the only
          monetization is the optional in-game <a href="/fair-play" className="text-[#fbbf24] underline">Time Pass</a>{' '}
          and the <a href="/cancellation" className="text-[#fbbf24] underline">virtual-chip cosmetics</a>{' '}
          store, both priced in real currency but granting only virtual, non-cashable items.
        </p>
        <p className="text-slate-300 mb-6 leading-relaxed">
          The operator is based in the Panvel / Mumbai region of Maharashtra, India. The
          game servers and primary database are hosted in India (Mumbai). For any matter
          related to the game — support, privacy, partnerships, or press — please reach
          out via the <a href="/contact" className="text-[#fbbf24] underline">Contact page</a>;
          the legal jurisdiction and dispute-resolution terms are set out in the{' '}
          <a href="/terms" className="text-[#fbbf24] underline">Terms of Service</a>{' '}
          (governed by the laws of the Republic of India, courts of Panvel / Mumbai,
          Maharashtra).
        </p>

        <h2 className="text-2xl font-semibold text-white mt-10 mb-4">
          Learn the Game
        </h2>
        <p className="text-slate-300 mb-4 leading-relaxed">
          New to NaagMoney? The <a href="/blog" className="text-[#fbbf24] underline">Game Guides &amp; Strategy</a>{' '}
          section has 17 original articles covering everything from your first match to
          elite-tier tactics. A few good places to start:
        </p>
        <ul className="list-disc list-inside text-slate-300 mb-6 space-y-1">
          <li><a href="/blog/how-to-play-naagmoney-beginner-guide" className="text-[#fbbf24] underline">How to Play NaagMoney — Complete Beginner&apos;s Guide</a></li>
          <li><a href="/blog/understanding-arena-tiers" className="text-[#fbbf24] underline">Understanding Arena Tiers: Which One Is Right for You?</a></li>
          <li><a href="/blog/extraction-timing-guide" className="text-[#fbbf24] underline">Extraction Timing: When to Bank Your Chips</a></li>
          <li><a href="/blog/pro-tips-surviving-snake-arena" className="text-[#fbbf24] underline">10 Pro Tips for Surviving in the Snake Arena</a></li>
        </ul>

        <h2 className="text-2xl font-semibold text-white mt-10 mb-4">
          How the Game Works
        </h2>
        <p className="text-slate-300 mb-4 leading-relaxed">
          You spawn as a small snake in a massive arena alongside up to 200 other
          players and AI bots. Your goal is simple: eat food orbs to grow longer,
          cut off other snakes to eliminate them, and extract your hard-earned chips
          before someone eliminates you. The longer you survive, the more virtual
          chips you bank.
        </p>
        <p className="text-slate-300 mb-6 leading-relaxed">
          Every match is a high-stakes extraction. Do you play it safe and extract
          early with a small haul, or risk it all for the legendary billion-chip
          tiers? The choice is yours.
        </p>

        <h2 className="text-2xl font-semibold text-white mt-10 mb-4">
          Game Features
        </h2>
        <ul className="list-disc list-inside text-slate-300 space-y-2 mb-6">
          <li><strong className="text-[#fbbf24]">30 Competitive Tiers:</strong> Arena Entries ranging from 10 to 1 billion virtual chips.</li>
          <li><strong className="text-[#fbbf24]">Real-Time Multiplayer:</strong> Server-authoritative 20Hz physics on a global fleet of regional servers.</li>
          <li><strong className="text-[#fbbf24]">Cosmetics Studio:</strong> 30+ skins, particle trails, custom death animations, and background themes.</li>
          <li><strong className="text-[#fbbf24]">Clan System:</strong> Create or join clans, manage a shared treasury, declare weekly wars, and climb the clan leaderboards.</li>
          <li><strong className="text-[#fbbf24]">Season Pass:</strong> A 50-tier progression system with parallel Free and Elite reward tracks.</li>
          <li><strong className="text-[#fbbf24]">Global Championships:</strong> Compete in yearly championships and get inducted into the Hall of Fame.</li>
        </ul>

        <h2 className="text-2xl font-semibold text-white mt-10 mb-4">
          Our &quot;No Real Money&quot; Promise
        </h2>
        <p className="text-slate-300 mb-4 leading-relaxed">
          We believe in pure, casual fun. The word &quot;Money&quot; in NaagMoney refers
          to <strong className="text-white">virtual chips</strong> — an in-game
          currency you earn by playing, winning, and extracting. Chips have
          <strong className="text-white"> NO real-world value</strong>, cannot be
          cashed out, and cannot be purchased with real money.
        </p>
        <p className="text-slate-300 mb-6 leading-relaxed">
          The only real-money purchase available is an optional{" "}
          <strong className="text-white">Ad-Free Time Pass</strong> (via Stripe on
          web or in-app purchase on mobile apps) which removes advertisements for a
          set duration. This is a standard, non-gambling cosmetic/convenience
          purchase fully compliant with Apple App Store and Google Play Store
          guidelines.
        </p>

        <h2 className="text-2xl font-semibold text-white mt-10 mb-4">
          Play Anywhere
        </h2>
        <p className="text-slate-300 mb-6 leading-relaxed">
          NaagMoney is built on a cross-platform engine. You can play directly in
          your web browser at{" "}
          <a href="https://naagmoney.com" className="text-[#fbbf24] underline">
            naagmoney.com
          </a>{" "}
          or download the native mobile apps (coming soon to the App Store and
          Google Play). Your account and chip balance sync seamlessly across all
          devices.
        </p>

        <h2 className="text-2xl font-semibold text-white mt-10 mb-4">
          Privacy &amp; Safety
        </h2>
        <p className="text-slate-300 mb-6 leading-relaxed">
          We take your privacy seriously. We do not sell your personal data. All
          passwords are hashed using industry-standard bcrypt. Authentication is
          secured with PKCE (RFC 7636) and dual-scope JWTs. For details, please
          review our{" "}
          <a href="/privacy" className="text-[#fbbf24] underline">
            Privacy Policy
          </a>{" "}
          and{" "}
          <a href="/terms" className="text-[#fbbf24] underline">
            Terms of Service
          </a>
          .
        </p>

        <div className="mt-12 pt-8 border-t border-[#3d2710] text-center">
          <a
            href="/"
            className="inline-block bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-3 px-8 rounded-lg transition-colors"
          >
            Play Now
          </a>
          <p className="text-slate-500 text-sm mt-4">&copy; 2026 NaagMoney. All Rights Reserved.</p>
        </div>
      </div>
    </main>
  );
}
