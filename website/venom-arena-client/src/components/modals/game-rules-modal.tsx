'use client';

import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  BookOpen,
  ChevronDown,
  List,
} from 'lucide-react';
import { Section00_Accounts } from './rules/Section00_Accounts';
import { Section01_Controls } from './rules/Section01_Controls';
import { Section02_Modes } from './rules/Section02_Modes';
import { Section02_AdFree } from './rules/Section02_AdFree';
import { Section03_Food } from './rules/Section03_Food';
import { Section04_Boost } from './rules/Section04_Boost';
import { Section05_Collision } from './rules/Section05_Collision';
import { Section06_BotAI } from './rules/Section06_BotAI';
import { Section07_Map } from './rules/Section07_Map';
import { Section08_Extraction } from './rules/Section08_Extraction';
import { Section09_HUD } from './rules/Section09_HUD';
import { Section10_Challenges } from './rules/Section10_Challenges';
import { Section11_Death } from './rules/Section11_Death';
import { Section12_Leaderboards } from './rules/Section12_Leaderboards';
import { Section13_Championships } from './rules/Section13_Championships';
import { Section14_HOF } from './rules/Section14_HOF';
import { Section15_Syndicates } from './rules/Section15_Syndicates';
import { Section16_Profile } from './rules/Section16_Profile';
import { Section17_ShopLab } from './rules/Section17_ShopLab';
import { Section18_Social } from './rules/Section18_Social';
import { Section19_CyberPass } from './rules/Section19_CyberPass';
import { Section20_Highlights } from './rules/Section20_Highlights';
import { Section21_FAQ } from './rules/Section21_FAQ';

interface GameRulesModalProps {
  isOpen: boolean;
  onClose: () => void;
}

// Clickable table of contents — every rules section gets a wrapper id below,
// so players can jump straight to a topic (e.g. Ad-Free Pass & Tickets)
// instead of scrolling blind through all 22 sections.
const RULES_TOC: { id: string; label: string }[] = [
  { id: 'rules-sec-0', label: '0 · Accounts & Referrals' },
  { id: 'rules-sec-1', label: '1 · Controls' },
  { id: 'rules-sec-2', label: '2 · Modes & Arena Tiers' },
  { id: 'rules-adfree', label: '🛡️ Ad-Free Pass & Tickets' },
  { id: 'rules-sec-3', label: '3 · Food' },
  { id: 'rules-sec-4', label: '4 · Boost' },
  { id: 'rules-sec-5', label: '5 · Collision' },
  { id: 'rules-sec-6', label: '6 · Bot AI' },
  { id: 'rules-sec-7', label: '7 · Map' },
  { id: 'rules-sec-8', label: '8 · Extraction' },
  { id: 'rules-sec-9', label: '9 · HUD' },
  { id: 'rules-sec-10', label: '10 · Challenges' },
  { id: 'rules-sec-11', label: '11 · Death & Stars' },
  { id: 'rules-sec-12', label: '12 · Leaderboards' },
  { id: 'rules-sec-13', label: '13 · Championships' },
  { id: 'rules-sec-14', label: '14 · Hall of Fame' },
  { id: 'rules-sec-15', label: '15 · Syndicates' },
  { id: 'rules-sec-16', label: '16 · Profile' },
  { id: 'rules-sec-17', label: '17 · Shop & Lab' },
  { id: 'rules-sec-18', label: '18 · Social' },
  { id: 'rules-sec-19', label: '19 · Cyber Pass' },
  { id: 'rules-sec-20', label: '20 · Highlights' },
  { id: 'rules-sec-21', label: '21 · FAQ' },
];

// Collapsible rule sections — rendered as dropdowns (one open at a time) so
// players tap a topic and read exactly that, instead of scrolling for miles.
const RULE_SECTIONS: { id: string; label: string; Component: React.ComponentType }[] = [
  { id: 'rules-sec-0', label: '0 · Accounts & Referrals', Component: Section00_Accounts },
  { id: 'rules-sec-1', label: '1 · Controls', Component: Section01_Controls },
  { id: 'rules-sec-2', label: '2 · Modes & Arena Tiers', Component: Section02_Modes },
  { id: 'rules-adfree', label: '🛡️ Ad-Free Pass & Tickets', Component: Section02_AdFree },
  { id: 'rules-sec-3', label: '3 · Food', Component: Section03_Food },
  { id: 'rules-sec-4', label: '4 · Boost', Component: Section04_Boost },
  { id: 'rules-sec-5', label: '5 · Collision', Component: Section05_Collision },
  { id: 'rules-sec-6', label: '6 · Bot AI', Component: Section06_BotAI },
  { id: 'rules-sec-7', label: '7 · Map', Component: Section07_Map },
  { id: 'rules-sec-8', label: '8 · Extraction', Component: Section08_Extraction },
  { id: 'rules-sec-9', label: '9 · HUD', Component: Section09_HUD },
  { id: 'rules-sec-10', label: '10 · Challenges', Component: Section10_Challenges },
  { id: 'rules-sec-11', label: '11 · Death & Stars', Component: Section11_Death },
  { id: 'rules-sec-12', label: '12 · Leaderboards', Component: Section12_Leaderboards },
  { id: 'rules-sec-13', label: '13 · Championships', Component: Section13_Championships },
  { id: 'rules-sec-14', label: '14 · Hall of Fame', Component: Section14_HOF },
  { id: 'rules-sec-15', label: '15 · Syndicates', Component: Section15_Syndicates },
  { id: 'rules-sec-16', label: '16 · Profile', Component: Section16_Profile },
  { id: 'rules-sec-17', label: '17 · Shop & Lab', Component: Section17_ShopLab },
  { id: 'rules-sec-18', label: '18 · Social', Component: Section18_Social },
  { id: 'rules-sec-19', label: '19 · Cyber Pass', Component: Section19_CyberPass },
  { id: 'rules-sec-20', label: '20 · Highlights', Component: Section20_Highlights },
  { id: 'rules-sec-21', label: '21 · FAQ', Component: Section21_FAQ },
];

function RulesSection({ id, label, open, onToggle, children }: {
  id: string;
  label: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div id={id} className="scroll-mt-4 shrink-0 rounded-xl border border-slate-800/70 bg-slate-900/40 overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-2 px-4 py-3 text-left hover:bg-slate-800/40 transition-colors cursor-pointer"
      >
        <span className="text-xs font-black text-white tracking-tight">{label}</span>
        <ChevronDown className={`w-4 h-4 shrink-0 text-emerald-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-3 pb-3 pt-1 border-t border-slate-800/50">
          {children}
        </div>
      )}
    </div>
  );
}

function RulesContents({ onJump }: { onJump: (id: string) => void }) {
  return (
    <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 shrink-0">
      <span className="text-[10px] text-slate-400 font-mono font-bold tracking-widest block uppercase mb-2 flex items-center gap-1.5">
        <List className="w-3 h-3 text-emerald-400" /> Contents — tap to jump
      </span>
      <div className="flex flex-wrap gap-1.5">
        {RULES_TOC.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onJump(t.id)}
            className={`px-2.5 py-1 rounded-full text-[10px] font-bold border transition cursor-pointer ${
              t.id === 'rules-adfree'
                ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/20'
                : 'bg-slate-950/60 border-slate-700/70 text-slate-300 hover:text-white hover:border-emerald-500/40'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function GameRulesModal({ isOpen, onClose }: GameRulesModalProps) {
  // Single-open accordion: expanding one section collapses the previous one.
  const [openSection, setOpenSection] = useState<string | null>(null);

  const scrollToEl = (el: HTMLElement) => {
    // Jump instantly and verify. Smooth scrolling across the section list races
    // with the accordion content mounting (the scroll gets interrupted and lands
    // thousands of pixels short), so we scroll instantly and re-check once the
    // layout has fully settled — correcting if the landing is off.
    const apply = () => {
      const container = el.closest<HTMLElement>('.va-scroll');
      if (!container) {
        el.scrollIntoView({ block: 'start' });
        return;
      }
      const cRect = container.getBoundingClientRect();
      const eRect = el.getBoundingClientRect();
      const target = container.scrollTop + (eRect.top - cRect.top) - 12;
      container.scrollTo({ top: Math.max(0, target), behavior: 'auto' });
    };
    apply();
    window.setTimeout(() => {
      const container = el.closest<HTMLElement>('.va-scroll');
      if (!container || !el.isConnected) return;
      const cRect = container.getBoundingClientRect();
      const eRect = el.getBoundingClientRect();
      if (Math.abs(eRect.top - (cRect.top + 12)) > 48) apply();
    }, 260);
    // Arrival feedback — flash the card so the jump is visible.
    el.classList.remove('rules-jump-flash');
    void el.offsetWidth; // restart animation on rapid repeat clicks
    el.classList.add('rules-jump-flash');
    window.setTimeout(() => el.classList.remove('rules-jump-flash'), 1800);
  };

  // TOC jump: open the target section (collapsing the previous one), then
  // scroll to it once it has rendered. Bounded retry for mount timing.
  // Every TOC id is a section wrapper id (incl. 'rules-adfree').
  const jumpTo = (id: string) => {
    setOpenSection(id);
    const tryScroll = (tries = 8) => {
      const el = document.getElementById(id);
      if (el) {
        scrollToEl(el);
        return;
      }
      if (tries > 0) window.setTimeout(() => tryScroll(tries - 1), 100);
    };
    requestAnimationFrame(() => requestAnimationFrame(() => tryScroll()));
  };

  const toggleSection = (id: string) => {
    setOpenSection((prev) => (prev === id ? null : id));
  };

  return (
    <Dialog open={isOpen} onOpenChange={(o) => !o && onClose()}>
      <DialogContent aria-describedby={undefined} className="bg-slate-950 border-slate-800 text-slate-200 max-w-3xl max-h-[88vh] p-0 overflow-hidden">
        <DialogHeader className="p-5 border-b border-slate-800/80 bg-slate-900/50 flex flex-row items-center justify-between space-y-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <DialogTitle className="text-base sm:text-lg font-black text-white tracking-tight">
                NAAGMONEY — OFFICIAL GUIDE &amp; RULES
              </DialogTitle>
            </div>
          </div>
        </DialogHeader>

        <div className="px-6 py-5 flex flex-col gap-4 overflow-y-auto va-scroll max-h-[calc(88vh-130px)]">
          {/* HERO — the intro question, content directly below */}
          <div className="p-4 rounded-2xl bg-gradient-to-r from-slate-900 to-emerald-950/50 border border-emerald-500/20 relative overflow-hidden shrink-0">
            <div className="absolute top-0 right-0 w-48 h-48 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
            <h3 className="text-base sm:text-lg font-black text-white">What is NaagMoney?</h3>
            <p className="text-xs text-slate-300 font-sans mt-2 leading-relaxed">
              NaagMoney is a global, year-long championship built around multiplayer snake battles played for virtual chips.
            </p>
            <p className="text-xs text-slate-300 font-sans mt-2 leading-relaxed">
              Buy into an arena, harvest chips from rival snakes, and extract alive to bank your haul — only banked
              chips count. When the season ends on December 31, the player with the highest banked balance is crowned
              World NaagMoney Champion, taking chip prizes, exclusive cosmetics and a permanent place in the Hall of Fame.
            </p>
            <p className="text-xs text-slate-300 font-sans mt-2 leading-relaxed">
              All year long, climb the live global, country and region leaderboards, claim daily rewards, level up the
              Season Pass, and lead Syndicates into clan wars. Add friends, follow top players, track your rivals, and
              showcase your best runs on Highlights.
            </p>
          </div>

          <RulesContents onJump={jumpTo} />

          {RULE_SECTIONS.map(({ id, label, Component }) => (
            <RulesSection
              key={id}
              id={id}
              label={label}
              open={openSection === id}
              onToggle={() => toggleSection(id)}
            >
              <Component />
            </RulesSection>
          ))}

          {/* FOOTER */}
          <div className="text-center text-[10px] font-mono text-slate-500 uppercase tracking-widest pt-2 border-t border-slate-800/60 shrink-0">
            Play responsibly · Chips have no real-world value · Stores-safe edition
          </div>
        </div>

        <div className="p-4 border-t border-slate-800/80 bg-slate-900/50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl transition cursor-pointer shadow-lg shadow-emerald-600/30"
          >
            Understood &amp; Ready to Play
          </button>
        </div>

        <style jsx global>{`
          @keyframes rules-jump-flash-kf {
            0% {
              box-shadow: 0 0 0 2px rgba(16, 185, 129, 0.95), 0 0 28px rgba(16, 185, 129, 0.5);
            }
            100% {
              box-shadow: 0 0 0 2px rgba(16, 185, 129, 0);
            }
          }
          .rules-jump-flash {
            animation: rules-jump-flash-kf 1.8s ease-out 1;
            border-radius: 12px;
          }
        `}</style>
      </DialogContent>
    </Dialog>
  );
}

