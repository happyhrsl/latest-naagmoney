'use client';

/**
 * NaagMoney — Landing Page (v7 — text INSIDE images, pop-up stars)
 *
 * USER FEEDBACK FIXES (v7):
 * - "add images wherever necessary on every information" → EVERY section
 *   now has a background image (Story, Free Forever, FAQ all got images).
 * - "text is inside images not above and below images" → every section
 *   is a FULL-BLEED background image with text overlaid ON TOP (centered,
 *   with dark gradient overlay for readability). No more image-above-text
 *   or image-beside-text layouts.
 * - "no golden stars animation that pop up for few sec then disappear" →
 *   changed from constant twinkle to BURST effect: stars appear, sparkle
 *   for 3s, fade out for 5s, then repeat. Creates magical pop-up feel.
 */

import { useEffect, useRef, useState } from 'react';
import { SupportEmailLink } from '@/components/support-email-link';
import {
  Swords, Coins, LogOut, Dna, Crown, ShieldCheck, Sparkles,
  ChevronDown, Play, HelpCircle, Mail, Star, Trophy, Users,
} from 'lucide-react';

interface LandingPageProps {
  onPlay: () => void;
}

export function LandingPage({ onPlay }: LandingPageProps) {
  const [visibleSections, setVisibleSections] = useState<Set<number>>(new Set());
  const observerRef = useRef<IntersectionObserver | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) return;
    observerRef.current = new IntersectionObserver(
      (entries) => {
        setVisibleSections((prev) => {
          const next = new Set(prev);
          for (const entry of entries) {
            if (entry.isIntersecting) {
              const idx = Number((entry.target as HTMLElement).dataset.idx);
              next.add(idx);
            }
          }
          return next;
        });
      },
      { threshold: 0.08, rootMargin: '0px 0px -40px 0px' }
    );
    const sections = document.querySelectorAll('[data-idx]');
    sections.forEach((s) => observerRef.current?.observe(s));
    return () => observerRef.current?.disconnect();
  }, []);

  const fadeClass = (idx: number) =>
    `transition-all duration-700 ease-out ${
      visibleSections.has(idx) ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6'
    }`;

  return (
    <div className="min-h-dvh text-amber-100 relative"
      style={{ background: 'linear-gradient(180deg, #1a0f00 0%, #2a1a05 20%, #3d2710 40%, #2a1a05 60%, #1a0f00 80%, #0f0700 100%)', overflowX: 'clip' }}
    >
      {/* ===== GOLDEN STARS — random spawn across ALL sections, click to BURST ===== */}
      <GoldenStars />

      <style>{`
        @keyframes star-pop {
          0% { opacity: 0; transform: scale(0) rotate(0deg); }
          10% { opacity: 1; transform: scale(1.4) rotate(72deg); }
          20% { opacity: 1; transform: scale(1) rotate(144deg); }
          85% { opacity: 0.9; transform: scale(1) rotate(288deg); }
          100% { opacity: 0; transform: scale(0.3) rotate(360deg); }
        }
        @keyframes particle-fly {
          0% { opacity: 1; transform: translate(0, 0) scale(1); }
          100% { opacity: 0; transform: translate(var(--dx), var(--dy)) scale(0.2); }
        }
        .star-shape {
          clip-path: polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%);
        }
      `}</style>

      {/* ===== STICKY NAV ===== */}
      <nav className="sticky top-0 z-50 backdrop-blur-lg border-b border-amber-500/40"
        style={{ background: 'rgba(26, 15, 0, 0.9)' }}
      >
        <div className="max-w-6xl mx-auto flex items-center justify-between px-4 py-2.5">
          <div className="flex items-center gap-1.5 md:gap-2 cursor-pointer group" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
            <div className="w-8 h-8 md:w-9 md:h-9 rounded-lg overflow-hidden flex items-center justify-center shadow-md shadow-gold-dark/40 border border-gold-dark/30 group-hover:scale-105 transition duration-200 shrink-0">
              <img src="/icons/icon-192.png?v=2" alt="NaagMoney" className="w-full h-full object-cover" />
            </div>
            <img src="/dashboard-logo.jpeg?v=2" alt="NaagMoney" className="h-[34px] md:h-[42px] w-auto max-w-[180px] md:max-w-[260px] object-contain drop-shadow" />
          </div>
          <div className="hidden md:flex items-center gap-6 text-sm font-medium text-amber-200">
            <a href="#story" className="hover:text-yellow-300 transition-colors">Story</a>
            <a href="#how-to-play" className="hover:text-yellow-300 transition-colors">How to Play</a>
            <a href="#genetic-lab" className="hover:text-yellow-300 transition-colors">Customize</a>
            <a href="#championship" className="hover:text-yellow-300 transition-colors">Championship</a>
            <a href="#faq" className="hover:text-yellow-300 transition-colors">FAQ</a>
          </div>
          <button
            onClick={onPlay}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-amber-400 to-yellow-600 text-amber-950 text-xs font-bold shadow-lg shadow-amber-500/40 hover:scale-105 transition-all"
          >
            <Play className="w-3 h-3 fill-current" />
            Play Now
          </button>
        </div>
      </nav>

      <div className="relative z-10">
        {/* ===================== SECTION 1: HERO (text inside hero-arena image) ===================== */}
        <section
          data-idx={0}
          className={`relative min-h-[calc(100dvh-56px)] flex items-center justify-center px-4 py-16 overflow-hidden ${fadeClass(0)}`}
        >
          <div className="absolute inset-0 z-0">
            <img src="/landing/hero-arena.png" alt="" className="w-full h-full object-cover object-top" />
            <div className="absolute inset-0" style={{ background: 'linear-gradient(to bottom, rgba(26,15,0,0.7) 0%, rgba(26,15,0,0.5) 50%, rgba(15,7,0,0.92) 100%)' }} />
          </div>
          {/* 3-column layout: LEFT logo | CENTER headline+Play | RIGHT logo */}
          <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-6 max-w-7xl mx-auto w-full px-4">
            {/* LEFT logo — bigger, vertically centered with the text */}
            <picture className="hidden md:block flex-shrink-0 w-[280px] lg:w-[340px]">
              <source srcSet="/login-logo-transparent.webp?v=10" type="image/webp" />
              <img src="/login-logo-transparent.png?v=10" alt="NaagMoney — golden cobra emblem" width={768} height={512} loading="eager" fetchPriority="high" className="w-full h-auto object-contain drop-shadow-[0_0_50px_rgba(255,210,74,0.7)]" />
            </picture>

            {/* CENTER: headline + subhead + Play button */}
            <div className="flex flex-col items-center text-center flex-1 max-w-2xl">
              <h1 className="font-serif text-2xl md:text-4xl font-bold text-amber-100 mb-3 leading-tight drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">
                Where Legends Coil and
                <br />
                <span className="bg-gradient-to-r from-yellow-200 via-amber-300 to-yellow-500 bg-clip-text text-transparent">
                  Crowns Are Forged
                </span>
              </h1>
              <p className="text-sm md:text-base text-amber-100 mb-8 max-w-xl drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]">
                A free multiplayer snake battle arena. Hunt virtual chips. Extract alive. Crown the champion.
              </p>
              <button
                onClick={onPlay}
                className="inline-flex items-center gap-2 px-7 py-3.5 rounded-full bg-gradient-to-r from-amber-400 to-yellow-600 text-amber-950 font-bold text-sm shadow-[0_0_40px_rgba(255,210,74,0.6)] hover:scale-105 transition-all active:scale-95"
              >
                <Play className="w-4 h-4 fill-current" />
                Play Now
              </button>
              <p className="text-xs text-amber-100 mt-3 drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]">
                Already have an account?{' '}
                <button onClick={onPlay} className="text-yellow-300 font-semibold hover:underline">Sign in</button>
              </p>
            </div>

            {/* RIGHT logo — mirror of left, bigger */}
            <picture className="hidden md:block flex-shrink-0 w-[280px] lg:w-[340px]">
              <source srcSet="/login-logo-transparent.webp?v=10" type="image/webp" />
              <img src="/login-logo-transparent.png?v=10" alt="NaagMoney — golden cobra emblem" width={768} height={512} loading="eager" fetchPriority="high" className="w-full h-auto object-contain drop-shadow-[0_0_50px_rgba(255,210,74,0.7)]" />
            </picture>

            {/* MOBILE: single centered logo (hidden on desktop since the side logos only show on md+) */}
            <picture className="md:hidden w-full max-w-[280px]">
              <source srcSet="/login-logo-transparent.webp?v=10" type="image/webp" />
              <img src="/login-logo-transparent.png?v=10" alt="NaagMoney — golden cobra emblem" width={768} height={512} loading="eager" fetchPriority="high" className="w-full h-auto object-contain drop-shadow-[0_0_50px_rgba(255,210,74,0.7)]" />
            </picture>
          </div>
          <a href="#story" className="absolute bottom-4 left-1/2 -translate-x-1/2 text-amber-200 hover:text-yellow-300 transition-colors animate-bounce z-10" aria-label="Scroll to story">
            <ChevronDown className="w-6 h-6" />
          </a>
        </section>

        {/* ===================== SECTION 2: STORY (text inside story-scene image) ===================== */}
        <section
          id="story"
          data-idx={1}
          className={`relative min-h-[80dvh] flex items-center justify-center px-4 py-16 overflow-hidden ${fadeClass(1)}`}
        >
          <div className="absolute inset-0 z-0">
            <img src="/landing/legend-cobra.png" alt="" className="w-full h-full object-cover" />
            <div className="absolute inset-0" style={{ background: 'linear-gradient(135deg, rgba(45,30,10,0.92) 0%, rgba(26,15,0,0.88) 50%, rgba(60,40,15,0.9) 100%)' }} />
          </div>
          <div className="relative z-10 max-w-5xl mx-auto w-full px-4">
            <div className="text-center mb-6">
              <Sparkles className="w-8 h-8 text-yellow-400 mx-auto mb-2" />
              <h2 className="font-serif text-xl md:text-3xl font-bold text-yellow-300 mb-1 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">
                The Legend of NaagMoney
              </h2>
              <div className="w-12 h-0.5 bg-amber-400 mx-auto" />
            </div>
            <div className="font-serif text-amber-50 text-xs md:text-sm leading-relaxed grid md:grid-cols-2 gap-6 drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">
              <div>
                <h3 className="font-serif text-base md:text-lg font-bold text-yellow-400 mb-1 flex items-center gap-2">
                  <Star className="w-4 h-4 fill-yellow-400" /> The Origin
                </h3>
                <p>
                  Long before the first coin was minted, there existed a serpent of pure gold — the <span className="text-yellow-300 font-semibold">Naag</span>. It coiled at the heart of an ancient digital realm known as <span className="text-yellow-300 font-semibold">NaagLoka</span>. The Naag hungered for the sacred <span className="text-yellow-300 font-semibold">NaagMoney chips</span> — crystallized fortune scattered across the arena like fallen stars. Serpent warriors were bound by an eternal code: <span className="text-yellow-300 font-semibold">Harvest. Hunt. Survive.</span>
                </p>
              </div>
              <div>
                <h3 className="font-serif text-base md:text-lg font-bold text-yellow-400 mb-1 flex items-center gap-2">
                  <Trophy className="w-4 h-4 fill-yellow-400" /> The Championship
                </h3>
                <p>
                  The Naag judged only the banked. Every year, the gates open for the <span className="text-yellow-300 font-semibold">World NaagMoney Championship</span> — a year-long trial. Rules: harvest chips from rivals, hunt the weak, extract alive to bank your haul. When the season ends on <span className="text-yellow-300 font-semibold">December 31</span>, the warrior with the highest banked balance is crowned <span className="text-yellow-300 font-bold">World NaagMoney Champion</span> — eternal glory in the Hall of Fame. The arena resets. The legend does not.
                </p>
              </div>
              <div>
                <h3 className="font-serif text-base md:text-lg font-bold text-yellow-400 mb-1 flex items-center gap-2">
                  <Swords className="w-4 h-4" /> The Arena
                </h3>
                <p>
                  <span className="text-yellow-300 font-semibold">30 tiers</span> span the realm — from scrap-strewn alleys where beginners crawl, to <span className="text-yellow-300 font-semibold">The Singularity</span>, where one billion chips change hands in a single match. Each tier is deadlier than the last.
                </p>
              </div>
              <div>
                <h3 className="font-serif text-base md:text-lg font-bold text-yellow-400 mb-1 flex items-center gap-2">
                  <Users className="w-4 h-4" /> The Syndicates
                </h3>
                <p>
                  No warrior survives alone. <span className="text-yellow-300 font-semibold">Syndicates</span> — clans of hunters — pool chips, wage clan wars, dominate territories. Loyalty is rewarded; betrayal is fatal.
                </p>
              </div>
              <div>
                <h3 className="font-serif text-base md:text-lg font-bold text-yellow-400 mb-1 flex items-center gap-2">
                  <Dna className="w-4 h-4" /> The Genetic Lab
                </h3>
                <p>
                  The <span className="text-yellow-300 font-semibold">Genetic Pattern Lab</span> lets warriors engineer custom DNA — colors, body shapes, taper physics. <span className="text-yellow-300 font-semibold">Your skin is your signature. Your signature is your legend.</span>
                </p>
              </div>
              <div className="md:col-span-2">
                <h3 className="font-serif text-base md:text-lg font-bold text-yellow-400 mb-1 flex items-center gap-2">
                  <Crown className="w-4 h-4 fill-yellow-400" /> Your Journey Begins
                </h3>
                <p className="max-w-3xl mx-auto">
                  The legends of old have faded. The crown awaits its new bearer. You enter NaagLoka with <span className="text-yellow-300 font-semibold">150 starter chips</span> and your instincts. Hunt food orbs. Harvest rivals. Boost. Extract alive. Die — and your chips go to the snake that killed you. <span className="text-yellow-300 font-semibold">Risk versus reward</span> — that is the heart of NaagMoney.
                </p>
                <p className="text-center text-yellow-300 font-bold text-sm md:text-base pt-3">
                  Will you become the next World NaagMoney Champion?<br />Or will you be just another corpse in the arena?
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* ===================== SECTION 3: THREE LAWS (3 cards, each with image bg + text overlay) ===================== */}
        <section
          id="how-to-play"
          data-idx={2}
          className={`relative px-4 py-16 overflow-hidden ${fadeClass(2)}`}
        >
          <div className="absolute inset-0 z-0">
            <img src="/landing/arena-overhead.png" alt="" className="w-full h-full object-cover opacity-30" />
            <div className="absolute inset-0" style={{ background: 'linear-gradient(to bottom, rgba(26,15,0,0.85), rgba(45,30,10,0.9))' }} />
          </div>
          <div className="relative z-10 max-w-5xl mx-auto">
            <div className="text-center mb-8">
              <h2 className="font-serif text-xl md:text-3xl font-bold text-yellow-300 mb-1 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">
                Three Laws of the Arena
              </h2>
              <p className="text-amber-100 text-xs md:text-sm drop-shadow">Every match is a dance of risk and reward.</p>
              <div className="w-12 h-0.5 bg-amber-400 mx-auto mt-2" />
            </div>
            <div className="grid md:grid-cols-3 gap-4">
              {/* Card 1 — text inside chips-stars image (golden coin shower with star symbols) */}
              <div className="relative rounded-2xl overflow-hidden border border-amber-500/40 min-h-[280px] flex items-end">
                <img src="/landing/chips-stars.png" alt="" className="absolute inset-0 w-full h-full object-cover" />
                <div className="absolute inset-0" style={{ background: 'linear-gradient(to top, rgba(26,15,0,0.95) 30%, rgba(26,15,0,0.4) 70%, transparent 100%)' }} />
                <div className="relative z-10 p-4 text-center w-full">
                  <div className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-amber-400 text-amber-950 font-bold text-base mb-2">1</div>
                  <Coins className="w-5 h-5 text-yellow-400 mx-auto mb-1.5" />
                  <h3 className="font-serif text-sm font-bold text-amber-100 mb-1">Harvest Chips</h3>
                  <p className="text-amber-100 text-[11px] leading-relaxed">
                    enter with your virtual chips. Hunt food orbs to grow. Every rival you fell drops their chips.
                  </p>
                </div>
              </div>
              {/* Card 2 — text inside battle-scene image */}
              <div className="relative rounded-2xl overflow-hidden border border-amber-500/40 min-h-[280px] flex items-end">
                <img src="/landing/battle-scene.png" alt="" className="absolute inset-0 w-full h-full object-cover" />
                <div className="absolute inset-0" style={{ background: 'linear-gradient(to top, rgba(26,15,0,0.95) 30%, rgba(26,15,0,0.4) 70%, transparent 100%)' }} />
                <div className="relative z-10 p-4 text-center w-full">
                  <div className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-amber-400 text-amber-950 font-bold text-base mb-2">2</div>
                  <Swords className="w-5 h-5 text-yellow-400 mx-auto mb-1.5" />
                  <h3 className="font-serif text-sm font-bold text-amber-100 mb-1">Hunt Rivals</h3>
                  <p className="text-amber-100 text-[11px] leading-relaxed">
                    Slither, boost, ambush. Hunt the weak and the slow. Mind your tail — one brush and your chips scatter.
                  </p>
                </div>
              </div>
              {/* Card 3 — text inside arena-overhead image */}
              <div className="relative rounded-2xl overflow-hidden border border-amber-500/40 min-h-[280px] flex items-end">
                <img src="/landing/arena-overhead.png" alt="" className="absolute inset-0 w-full h-full object-cover" />
                <div className="absolute inset-0" style={{ background: 'linear-gradient(to top, rgba(26,15,0,0.95) 30%, rgba(26,15,0,0.4) 70%, transparent 100%)' }} />
                <div className="relative z-10 p-4 text-center w-full">
                  <div className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-amber-400 text-amber-950 font-bold text-base mb-2">3</div>
                  <LogOut className="w-5 h-5 text-yellow-400 mx-auto mb-1.5" />
                  <h3 className="font-serif text-sm font-bold text-amber-100 mb-1">Extract Alive</h3>
                  <p className="text-amber-100 text-[11px] leading-relaxed">
                    Reach the extract zone. Only banked chips count. Die — and everything feeds the snake that killed you.
                  </p>
                </div>
              </div>
            </div>
            <div className="text-center mt-8">
              <button
                onClick={onPlay}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-gradient-to-r from-amber-400 to-yellow-600 text-amber-950 font-bold text-sm shadow-lg hover:scale-105 transition-transform"
              >
                <Play className="w-4 h-4 fill-current" />
                Enter the Arena
              </button>
            </div>
          </div>
        </section>

        {/* ===================== SECTION 4: GENETIC LAB (text inside genetic-lab image) ===================== */}
        <section
          id="genetic-lab"
          data-idx={3}
          className={`relative min-h-[60dvh] flex items-center justify-center px-4 py-16 overflow-hidden ${fadeClass(3)}`}
        >
          <div className="absolute inset-0 z-0">
            <img src="/landing/genetic-lab.png" alt="" className="w-full h-full object-cover object-top" />
            <div className="absolute inset-0" style={{ background: 'linear-gradient(135deg, rgba(45,20,80,0.88) 0%, rgba(26,15,0,0.85) 50%, rgba(60,40,15,0.85) 100%)' }} />
          </div>
          <div className="relative z-10 max-w-5xl text-center w-full px-4">
            <Dna className="w-10 h-10 text-purple-300 mx-auto mb-3" />
            <h2 className="font-serif text-lg md:text-2xl font-bold text-amber-100 mb-2 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">The Genetic Lab</h2>
            <p className="text-purple-200 mb-4 text-xs md:text-sm">Forge a serpent no rival has ever worn.</p>
            <p className="font-serif text-amber-50 text-xs md:text-sm leading-relaxed mb-4 drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">
              In the depths of NaagLoka, the <span className="text-yellow-300 font-semibold">Genetic Pattern Lab</span> lets warriors engineer custom DNA — unique colors, body shapes, taper physics. Every segment, from hood to tail, accepts its own glow.
            </p>
            <p className="font-serif text-amber-50 text-xs md:text-sm leading-relaxed mb-5 drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">
              Deploy your pattern, and every rival sees the serpent you forged. <span className="text-yellow-300 font-semibold">Your skin is your signature. Your signature is your legend.</span>
            </p>
            <div className="inline-grid grid-cols-8 gap-2 max-w-xs">
              {['#FFD24A', '#E09A18', '#DC2626', '#10B981', '#3B82F6', '#A855F7', '#EC4899', '#F59E0B'].map((color, i) => (
                <div key={i} className="w-7 h-7 rounded-full shadow-lg hover:scale-110 transition-transform border-2 border-amber-200/40"
                  style={{ backgroundColor: color, boxShadow: `0 0 12px ${color}` }} />
              ))}
            </div>
          </div>
        </section>

        {/* ===================== SECTION 5: CHAMPIONSHIP (text inside championship-trophy image) ===================== */}
        <section
          id="championship"
          data-idx={4}
          className={`relative min-h-[60dvh] flex items-center justify-center px-4 py-16 overflow-hidden ${fadeClass(4)}`}
        >
          <div className="absolute inset-0 z-0">
            <img src="/landing/championship-trophy.png" alt="" className="w-full h-full object-cover" />
            <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse at center, rgba(26,15,0,0.75) 0%, rgba(15,7,0,0.92) 100%)' }} />
          </div>
          <div className="relative z-10 max-w-5xl text-center w-full px-4">
            <Crown className="w-10 h-10 text-yellow-400 mx-auto mb-3" />
            <h2 className="font-serif text-lg md:text-2xl font-bold text-amber-100 mb-2 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">The Eternal Championship</h2>
            <p className="text-yellow-300 mb-5 text-xs md:text-sm italic">One year. One crown. One champion.</p>
            <div className="font-serif text-amber-50 text-xs md:text-sm leading-relaxed space-y-4 drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">
              <p>
                Every year, the gates of NaagLoka open for the World NaagMoney Championship. When the season ends on <span className="text-yellow-300 font-bold">December 31</span>, the warrior with the highest banked balance is crowned <span className="text-yellow-300 font-bold">World NaagMoney Champion</span>.
              </p>
              <p>
                Eternal glory in the Hall of Fame. Exclusive cosmetics. The right to call yourself the apex predator of NaagLoka. The arena resets. The legend does not.
              </p>
            </div>
            <div className="mt-6 inline-flex flex-wrap justify-center gap-3">
              <div className="px-4 py-2 rounded-full border border-amber-400/50 bg-amber-500/15 backdrop-blur">
                <span className="text-yellow-300 font-bold text-lg">30</span>
                <span className="text-amber-200 text-xs ml-1.5">Arena Tiers</span>
              </div>
              <div className="px-4 py-2 rounded-full border border-amber-400/50 bg-amber-500/15 backdrop-blur">
                <span className="text-yellow-300 font-bold text-lg">∞</span>
                <span className="text-amber-200 text-xs ml-1.5">Matches</span>
              </div>
              <div className="px-4 py-2 rounded-full border border-amber-400/50 bg-amber-500/15 backdrop-blur">
                <span className="text-yellow-300 font-bold text-lg">1</span>
                <span className="text-amber-200 text-xs ml-1.5">Crown</span>
              </div>
            </div>
          </div>
        </section>

        {/* ===================== SECTION 6: FREE FOREVER (text inside free-gift image) ===================== */}
        <section
          data-idx={5}
          className={`relative min-h-[60dvh] flex items-center justify-center px-4 py-16 overflow-hidden ${fadeClass(5)}`}
        >
          <div className="absolute inset-0 z-0">
            <img src="/landing/free-gift.png" alt="" className="w-full h-full object-cover object-top" />
            <div className="absolute inset-0" style={{ background: 'linear-gradient(135deg, rgba(6,95,70,0.88) 0%, rgba(26,15,0,0.85) 50%, rgba(60,40,15,0.85) 100%)' }} />
          </div>
          <div className="relative z-10 max-w-5xl text-center w-full px-4">
            <ShieldCheck className="w-10 h-10 text-emerald-300 mx-auto mb-3" />
            <h2 className="font-serif text-lg md:text-2xl font-bold text-amber-100 mb-2 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">Free Forever</h2>
            <p className="text-emerald-300 mb-5 text-xs md:text-sm">No real money. No gambling. No crypto. Ever.</p>
            <div className="flex flex-wrap justify-center gap-2 mb-5">
              <div className="px-4 py-2 rounded-full bg-emerald-500/25 border border-emerald-400/60 text-emerald-200 font-bold text-xs flex items-center gap-1.5 backdrop-blur">
                <ShieldCheck className="w-3.5 h-3.5" /> 100% Free-to-Play
              </div>
              <div className="px-4 py-2 rounded-full bg-amber-500/25 border border-amber-400/60 text-yellow-200 font-bold text-xs flex items-center gap-1.5 backdrop-blur">
                <Coins className="w-3.5 h-3.5" /> Virtual Chips Only
              </div>
              <div className="px-4 py-2 rounded-full bg-red-500/25 border border-red-400/60 text-red-200 font-bold text-xs flex items-center gap-1.5 backdrop-blur">
                <ShieldCheck className="w-3.5 h-3.5" /> No Gambling · No Crypto
              </div>
            </div>
            <p className="font-serif text-amber-50 text-xs md:text-sm leading-relaxed drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">
              NaagMoney is, and will always remain, <span className="text-emerald-300 font-bold">100% free to play</span>. Virtual chips have no real-world value, cannot be withdrawn, cannot be exchanged for cash. No gambling. No cryptocurrency. No NFT. New players receive <span className="text-yellow-300 font-semibold">150 starter chips</span>. The crown is never paywalled.
            </p>
          </div>
        </section>

        {/* ===================== SECTION 7: FAQ (text inside wise-serpent image) ===================== */}
        <section
          id="faq"
          data-idx={6}
          className={`relative min-h-[60dvh] flex items-center justify-center px-4 py-16 overflow-hidden ${fadeClass(6)}`}
        >
          <div className="absolute inset-0 z-0">
            <img src="/landing/wise-serpent.png" alt="" className="w-full h-full object-cover" />
            <div className="absolute inset-0" style={{ background: 'linear-gradient(135deg, rgba(45,30,10,0.92) 0%, rgba(26,15,0,0.9) 100%)' }} />
          </div>
          <div className="relative z-10 max-w-4xl w-full px-4">
            <div className="text-center mb-6">
              <HelpCircle className="w-8 h-8 text-yellow-400 mx-auto mb-2" />
              <h2 className="font-serif text-lg md:text-2xl font-bold text-yellow-300 mb-1 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">Questions Answered</h2>
              <p className="text-amber-100 text-xs md:text-sm drop-shadow">What every new warrior asks.</p>
            </div>
            <div className="space-y-2.5">
              {FAQS.map((faq, i) => (
                <FaqItem key={i} {...faq} />
              ))}
            </div>
          </div>
        </section>

        {/* ===================== SECTION 8: FINAL CTA + FOOTER (text inside hero-arena image) ===================== */}
        <section
          data-idx={7}
          className={`relative px-4 pt-16 md:pt-24 pb-8 overflow-hidden ${fadeClass(7)}`}
        >
          <div className="absolute inset-0 z-0">
            <img src="/landing/hero-arena.png" alt="" className="w-full h-full object-cover object-top" />
            <div className="absolute inset-0" style={{ background: 'linear-gradient(to bottom, rgba(26,15,0,0.88) 0%, rgba(15,7,0,0.95) 100%)' }} />
          </div>
          <div className="relative z-10">
            {/* 3-column layout: LEFT logo | CENTER headline+Play | RIGHT logo */}
            <div className="max-w-7xl mx-auto mb-16 w-full px-4">
              <div className="flex flex-col md:flex-row items-center justify-between gap-6">
                {/* LEFT logo — bigger */}
                <picture className="hidden md:block flex-shrink-0 w-[200px] lg:w-[260px]">
                  <source srcSet="/login-logo-transparent.webp?v=10" type="image/webp" />
                  <img src="/login-logo-transparent.png?v=10" alt="NaagMoney" width={768} height={512} loading="lazy" className="w-full h-auto object-contain drop-shadow-[0_0_30px_rgba(255,210,74,0.5)]" />
                </picture>

                {/* CENTER: headline + Play button */}
                <div className="flex flex-col items-center text-center flex-1 max-w-2xl">
                  <h2 className="font-serif text-lg md:text-2xl font-bold text-amber-100 mb-3 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">The Arena Is Open</h2>
                  <p className="text-amber-100 mb-6 text-xs md:text-sm drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]">
                    The Naag is watching. Your serpent awaits. The crown is unclaimed.
                  </p>
                  <button
                    onClick={onPlay}
                    className="inline-flex items-center gap-2 px-8 py-3.5 rounded-full bg-gradient-to-r from-amber-400 to-yellow-600 text-amber-950 font-bold text-sm shadow-[0_0_40px_rgba(255,210,74,0.5)] hover:scale-105 transition-all active:scale-95"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    Play Now — Free
                  </button>
                </div>

                {/* RIGHT logo — mirror of left */}
                <picture className="hidden md:block flex-shrink-0 w-[200px] lg:w-[260px]">
                  <source srcSet="/login-logo-transparent.webp?v=10" type="image/webp" />
                  <img src="/login-logo-transparent.png?v=10" alt="NaagMoney" width={768} height={512} loading="lazy" className="w-full h-auto object-contain drop-shadow-[0_0_30px_rgba(255,210,74,0.5)]" />
                </picture>

                {/* MOBILE: single centered logo */}
                <picture className="md:hidden w-full max-w-[200px]">
                  <source srcSet="/login-logo-transparent.webp?v=10" type="image/webp" />
                  <img src="/login-logo-transparent.png?v=10" alt="NaagMoney" width={768} height={512} loading="lazy" className="w-full h-auto object-contain drop-shadow-[0_0_30px_rgba(255,210,74,0.5)]" />
                </picture>
              </div>
            </div>
            <div className="max-w-5xl mx-auto border-t border-amber-500/20 pt-8">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-6 text-xs mb-6">
                <div>
                  <h4 className="font-bold text-yellow-400 mb-2">NaagMoney</h4>
                  <p className="text-amber-200/70 leading-relaxed text-[11px]">
                    Free multiplayer snake battle arena. Hunt, harvest, extract virtual chips. Crown the champion.
                  </p>
                </div>
                <div>
                  <h4 className="font-bold text-yellow-400 mb-2">Game</h4>
                  <ul className="space-y-1.5 text-amber-200">
                    <li><a href="#story" className="hover:text-yellow-300 transition-colors">The Legend</a></li>
                    <li><a href="#how-to-play" className="hover:text-yellow-300 transition-colors">How to Play</a></li>
                    <li><a href="#genetic-lab" className="hover:text-yellow-300 transition-colors">Genetic Lab</a></li>
                    <li><a href="#faq" className="hover:text-yellow-300 transition-colors">FAQ</a></li>
                    <li><a href="/blog" className="hover:text-yellow-300 transition-colors">Game Guides &amp; Strategy</a></li>
                  </ul>
                </div>
                <div>
                  <h4 className="font-bold text-yellow-400 mb-2">Legal</h4>
                  <ul className="space-y-1.5 text-amber-200">
                    <li><a href="/privacy" className="hover:text-yellow-300 transition-colors">Privacy Policy</a></li>
                    <li><a href="/terms" className="hover:text-yellow-300 transition-colors">Terms of Service</a></li>
                    <li><a href="/cancellation" className="hover:text-yellow-300 transition-colors">Cancellation & Refunds</a></li>
                    <li><a href="/contact" className="hover:text-yellow-300 transition-colors">Contact Support</a></li>
                  </ul>
                </div>
                <div>
                  <h4 className="font-bold text-yellow-400 mb-2">Connect</h4>
                  <ul className="space-y-1.5 text-amber-200">
                    <li className="flex items-center gap-1.5">
                      <Mail className="w-3 h-3" />
                      <SupportEmailLink className="hover:text-yellow-300 transition-colors" />
                    </li>
                    <li><a href="/about" className="hover:text-yellow-300 transition-colors">About</a></li>
                  </ul>
                </div>
              </div>
              <div className="border-t border-amber-500/10 pt-4 text-center text-[10px] text-amber-200/60">
                <p>© {new Date().getFullYear()} NaagMoney. All rights reserved. Virtual chips have no real-world monetary value.</p>
                <p className="mt-1">100% free-to-play · No real money · No gambling · No cryptocurrency</p>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

function FaqItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border border-amber-500/30 rounded-xl overflow-hidden backdrop-blur" style={{ background: 'rgba(26, 15, 0, 0.7)' }}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between p-3 text-left hover:bg-amber-500/10 transition-colors"
      >
        <span className="font-serif text-yellow-200 font-semibold text-xs md:text-sm">{q}</span>
        <ChevronDown className={`w-4 h-4 text-yellow-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-3 pb-3 text-amber-50 text-[11px] md:text-xs leading-relaxed">
          {a}
        </div>
      )}
    </div>
  );
}

// ===== GOLDEN STARS COMPONENT =====
// Spawns golden stars at RANDOM positions across the FULL document height
// (not just viewport). Each star pops up for 3s then disappears. New stars
// spawn continuously to maintain ~15 visible. CLICK a star → it BURSTS
// into 8-12 golden particles that fly outward + fade.
function GoldenStars() {
  const [stars, setStars] = useState<StarInstance[]>([]);
  const [bursts, setBursts] = useState<BurstInstance[]>([]);
  const idCounter = useRef(0);

  // PERF FIX (Chrome "setInterval handler took 300-700ms" + "Forced reflow"
  // violations): the old loop read document.documentElement.scrollHeight on
  // EVERY 300ms tick (forced layout reflow) and kept ~66 stars mounted
  // (5 per 300ms x 4s life), re-rendering 3.3 React updates/second.
  // Now: height is cached and refreshed by a ResizeObserver (fires AFTER
  // layout — zero forced reflow), spawn rate tuned to ~16 alive stars
  // (2 per 500ms x 4s), and spawning pauses while the tab is hidden.
  useEffect(() => {
    let docHeight = Math.max(document.documentElement.scrollHeight, window.innerHeight);
    const ro = new ResizeObserver(() => {
      docHeight = Math.max(document.documentElement.scrollHeight, window.innerHeight);
    });
    ro.observe(document.documentElement);

    let hidden = document.hidden;
    const onVisibility = () => {
      hidden = document.hidden;
    };
    document.addEventListener('visibilitychange', onVisibility);

    const spawn = () => {
      if (hidden) return;
      const newStars: StarInstance[] = Array.from({ length: 2 }, () => ({
        id: idCounter.current++,
        x: Math.random() * 100, // vw
        y: Math.random() * docHeight, // px from top of document
        size: 12 + Math.random() * 12, // 12-24px
      }));
      setStars((prev) => [...prev, ...newStars]);
      // Auto-remove after 4s (longer visible lifespan)
      const idsToRemove = newStars.map((s) => s.id);
      setTimeout(() => {
        setStars((prev) => prev.filter((s) => !idsToRemove.includes(s.id)));
      }, 4000);
    };
    // Fill the screen on load
    for (let i = 0; i < 6; i++) setTimeout(spawn, i * 100);
    const interval = setInterval(spawn, 500);
    return () => {
      clearInterval(interval);
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Click handler — create a burst at the star's position
  const handleStarClick = (star: StarInstance) => {
    // Remove the clicked star
    setStars((prev) => prev.filter((s) => s.id !== star.id));
    // Create 10 particles flying outward in random directions
    const particleCount = 10;
    const burst: BurstInstance = {
      id: idCounter.current++,
      x: star.x, // vw
      y: star.y, // px
      particles: Array.from({ length: particleCount }, (_, i) => {
        const angle = (i / particleCount) * Math.PI * 2 + Math.random() * 0.4;
        const distance = 40 + Math.random() * 50; // 40-90px
        return {
          dx: Math.cos(angle) * distance,
          dy: Math.sin(angle) * distance,
          size: 4 + Math.random() * 4, // 4-8px (bigger particles)
        };
      }),
    };
    setBursts((prev) => [...prev, burst]);
    // Remove burst after particles finish flying (700ms)
    setTimeout(() => {
      setBursts((prev) => prev.filter((b) => b.id !== burst.id));
    }, 700);
  };

  return (
    <div className="absolute inset-0 pointer-events-none" style={{ zIndex: 20 }}>
      {/* Stars — clickable, star-shaped, golden glow */}
      {stars.map((star) => (
        <button
          key={star.id}
          onClick={(e) => {
            e.stopPropagation();
            handleStarClick(star);
          }}
          className="absolute pointer-events-auto cursor-pointer star-shape hover:scale-125 transition-transform"
          style={{
            left: `${star.x}vw`,
            top: `${star.y}px`,
            width: `${star.size}px`,
            height: `${star.size}px`,
            background: 'radial-gradient(circle, #FFF6D0 0%, #FFD24A 40%, #E09A18 100%)',
            boxShadow: `0 0 ${star.size}px rgba(255, 210, 74, 1), 0 0 ${star.size * 2}px rgba(255, 210, 74, 0.7), 0 0 ${star.size * 4}px rgba(255, 210, 74, 0.3)`,
            animation: `star-pop 4s ease-out forwards`,
            border: 'none',
            padding: 0,
            marginLeft: `-${star.size / 2}px`,
            marginTop: `-${star.size / 2}px`,
          }}
          aria-label="Pop the golden star"
        />
      ))}
      {/* Burst particles */}
      {bursts.map((burst) => (
        <div
          key={burst.id}
          className="absolute pointer-events-none"
          style={{ left: `${burst.x}vw`, top: `${burst.y}px`, zIndex: 21 }}
        >
          {burst.particles.map((p, i) => (
            <div
              key={i}
              className="absolute rounded-full bg-yellow-300"
              style={
                {
                  width: `${p.size}px`,
                  height: `${p.size}px`,
                  boxShadow: `0 0 ${p.size * 3}px rgba(255, 210, 74, 1)`,
                  animation: `particle-fly 0.7s ease-out forwards`,
                  '--dx': `${p.dx}px`,
                  '--dy': `${p.dy}px`,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      ))}
    </div>
  );
}

interface StarInstance {
  id: number;
  x: number; // vw
  y: number; // px from top of document
  size: number; // px
}

interface BurstInstance {
  id: number;
  x: number; // vw
  y: number; // px
  particles: { dx: number; dy: number; size: number }[];
}

const FAQS: { q: string; a: string }[] = [
  {
    q: 'Is NaagMoney really free?',
    a: 'Yes — 100% free to play, forever. There are no paywalls, no premium arenas, no pay-to-win mechanics. The only optional purchase is an Ad-Free Time Pass that removes reward ads. Every player can reach the crown without spending a single rupee, dollar, or euro.',
  },
  {
    q: 'Is NaagMoney gambling?',
    a: 'No. The "chips" in NaagMoney are purely virtual — they have no real-world monetary value, cannot be withdrawn, cannot be exchanged for cash, and exist only as an in-game scorekeeping currency. There is no real-money wagering, no betting, no odds, no house edge. You are playing a skill-based arena game, not a casino.',
  },
  {
    q: 'Do I need to download anything?',
    a: 'No. NaagMoney runs entirely in your web browser at naagmoney.com. It works on desktop, mobile, and tablet. Just open the URL, click Play Now, and you are in the arena within seconds. An Android app is also available for players who prefer a native install.',
  },
  {
    q: 'How do I win?',
    a: 'You win individual matches by extracting alive with more chips than you started with. You win the Global Championship by banking more chips across the entire season than any other player. Skill, patience, and persistence — not luck — decide the champion.',
  },
  {
    q: 'What are virtual chips?',
    a: 'Virtual chips are NaagMoney\'s in-game currency. You use them to enter arenas, you harvest them from rival snakes you defeat, and you bank them by extracting alive. They are a scorekeeping mechanic, not a real-world currency. They have no cash value and cannot be withdrawn.',
  },
  {
    q: 'Can I play with my friends?',
    a: 'Yes. You can add friends, send them virtual chips as gifts, form clans (Syndicates), declare clan wars, and share match clips. The Global Championship is a free-for-all — but clan rivalries make every match personal.',
  },
  {
    q: 'Is NaagMoney available on mobile?',
    a: 'Yes. The web version is fully mobile-optimized — it works in any modern mobile browser with touch controls (virtual joystick + boost/extract buttons). An Android app is also available on Google Play. An iOS app is planned for a future release.',
  },
  {
    q: 'How long is a championship season?',
    a: 'A Global Championship season runs for one full year, ending on December 31. Every match you play during that year contributes to your banked chip total. When the season ends, the player with the highest banked total is crowned the World NaagMoney Champion. The arena then resets and a new season begins.',
  },
];
