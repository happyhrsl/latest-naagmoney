// Section 2 — Online vs Offline + Arena Tiers
// Native port of venom-arena-client/src/components/modals/rules/Section02_Modes.tsx

import React from 'react';
import { Section, InfoCard, Bullets, ToneCard, S, RuleTable, TC, fmtShort } from './_helpers';
import { ARENA_TIERS, PRACTICE_TIERS } from '@/lib/game-config';
import { theme } from '@/components/ui';

export function Section02_Modes() {
  return (
    <>
      <Section title="2. ONLINE MULTIPLAYER VS. OFFLINE PRACTICE" accent="text-emerald-400">
        <ToneCard tone="gold" title="Online Arena (High Stakes)">
          <Bullets
            items={[
              <>
                <S>Chip Arena Entry:</S> Deducts Arena Entry from your banked chips into carried match chips.
              </>,
              <>
                <S>Real Players:</S> Live PvP with real opponents and leaderboard rankings.
              </>,
              <>
                <S>Graduated Commission:</S> 0% if ≤3 real players, 20% if ≥4. Extract anytime.
              </>,
              <>
                <S>Full Death Penalty:</S> On death, your carried chips transform into 10 stars dropped along your body trail for others to collect.
              </>,
              <>
                <S>Star Chips:</S> Golden stars dropped when real players die. Each star = player's carried chips ÷ 10. Collect to increase your carried chips.
              </>,
              <>
                <S>XP:</S> Earned on extraction AND on death (score ×5 + kills ×50, scaled by arena multiplier). Chips are only banked on extraction.
              </>,
              <>
                <S>Map:</S> Circular boundary that breathes. Stay inside!
              </>,
              <>
                <S>Bots:</S> Every online arena spawns exactly <S>500 AI bots</S> that harvest food, dodge and fight — they respawn to keep the arena full. Real players join on top. Bots never drop or collect stars.
              </>,
            ]}
          />
        </ToneCard>

        <ToneCard tone="amber" title="Offline Practice (Risk-Free)">
          <Bullets
            items={[
              <>
                <S>100% FREE:</S> Zero chip cost. No Arena Entry, no ad gate.
              </>,
              <>
                <S>AI Bots:</S> Up to 500 bots of varied sizes — auto-scaled to your device (weaker phones get ~350, desktops the full crowd) so practice stays smooth everywhere.
              </>,
              <>
                <S>No Chips / Stars / XP:</S> Score-only (body length). Nothing touches your banked chips — win or die, your balance never changes.
              </>,
              <>
                <S>Bounded Map:</S> A circular arena that breathes like online — Easy 29,000px, Medium 20,000px, Hard 14,000px radius. Touching the edge kills you (bots avoid it).
              </>,
              <>
                <S>Difficulty Scales:</S> Bigger arenas and fleeing bots on Easy; tiny dense maps with food scarcity and bot hunters that boost freely on Hard.
              </>,
              <>
                <S>In-Game List:</S> Top-right score leaderboard (top 10, you highlighted in green, crown for #1) plus your per-arena <S>Best Ever</S> high score.
              </>,
              <>
                <S>Ideal for Warmups:</S> Practice without pressure — extract or exit anytime.
              </>,
            ]}
          />
        </ToneCard>

        <InfoCard title="🏆 Arena Leaderboard: Online vs Offline" accent="text-yellow-300">
          <ToneCard tone="gold" title="Online Arena Leaderboard (top-right)">
            <Bullets
              gap={2}
              items={[
                <>
                  <S>Top 10</S> live entries, refreshed from the server
                </>,
                <>
                  <S>Toggle:</S> <S>Chips</S> (default, sorted by carried chips) or <S>Score</S> (sorted by body length — #1 gets a 👑 crown)
                </>,
                <>
                  <S>Your entry:</S> Highlighted in green
                </>,
                <>
                  <S>Empty state:</S> "No chip holders yet" (Chips view) / "Waiting..." (Score view)
                </>,
                <>Your exact rank among all alive snakes is always shown below the minimap ("Rank X / Y")</>,
              ]}
            />
          </ToneCard>
          <ToneCard tone="amber" title="Offline Practice (score list)">
            <Bullets
              gap={2}
              items={[
                <>
                  <S>Score list (top 10)</S> top-right — sorted by body length, refreshed ~every 0.5s, crown for #1, your entry in green
                </>,
                <>
                  <S>Best Ever</S> card above it — your all-time practice high score for that arena (saved per arena on this device)
                </>,
                <>
                  <S>Rank X / Y</S> below the minimap compares your score with every alive snake
                </>,
                <>
                  <S>Score</S> (body length) shown bottom-center; <S>Kills</S> bottom-right
                </>,
                <>No chips, XP (or Pass XP), stars or country flags in practice</>,
              ]}
            />
          </ToneCard>
        </InfoCard>
      </Section>

      {/* ================================================================= */}
      {/* THE PLAY PANEL (BATTLE GATE) UI */}
      {/* ================================================================= */}
      <InfoCard title="🎮 The Play Panel (Battle Gate) — How It Works" accent="text-info">
        <Bullets
          items={[
            <>
              <S>Mode Toggle:</S> Online (gold) vs Offline (amber) at the top — switching resets to the first tier of that mode.
            </>,
            <>
              <S>Difficulty Filters:</S> All (30) · Beginner · Medium · High Stakes · Extreme · Legendary — six tiers in each group. Tapping a filter jumps to that group's first tier.
            </>,
            <>
              <S>Jump to Highest Affordable:</S> A quick link that selects the richest arena your banked chips can currently cover.
            </>,
            <>
              <S>Live Online Counts:</S> Each online tier shows real players right now out of the 500-slot arena cap (em dash before the count loads). It excludes the 500 AI bots.
            </>,
            <>
              <S>Unaffordable Tiers:</S> Arena Entry turns red when your bank can't cover it, the button reads <S>STAKE AMOUNT EXCEEDS BANK</S>, and entering shows an insufficient-chips warning.
            </>,
            <>
              <S>Detail Card:</S> Desktop shows a sticky detail card (stake, extraction, bot population, live players, XP multiplier); mobile expands the same details inline when you tap a tier.
            </>,
            <>
              <S>Online Join:</S> BUY IN ARENA deducts the Arena Entry from your banked chips into carried match chips — after the pre-join ad gate (one rewarded ad unlocks 10 minutes of entries; Ad-Free Pass holders and Jade Corridor Virtual Tickets skip it entirely, see the <S>Ad-Free Pass & Virtual Tickets</S> section below).
            </>,
            <>
              <S>Offline Join:</S> START PRACTICE MODE (FREE) drops you straight in — no gate, no ad, no cost.
            </>,
          ]}
        />
      </InfoCard>

      {/* ================================================================= */}
      {/* ARENA TIERS REFERENCE TABLE */}
      {/* ================================================================= */}
      <InfoCard title="⚔️ Arena Tiers — 30 Competitive Tiers (10c → 1B)" accent="text-info">
        <RuleTable
          columns={['#', 'Tier', 'Arena Entry', 'Bots', 'XP Multi', 'Difficulty']}
          widths={[0.7, 1.8, 1.5, 0.7, 0.9, 1.4]}
          rows={ARENA_TIERS.map((tier, i) => [
            <TC key="n" c={tier.accentColor} bold>
              {`#${i + 1}`}
            </TC>,
            <TC key="t" c={tier.accentColor} bold>
              {tier.name}
            </TC>,
            <TC key="b">{fmtShort(tier.buyIn)}</TC>,
            <TC key="bots">{tier.botsCount}</TC>,
            <TC key="xp" c={theme.info}>
              {`x${tier.rewardMultiplier}`}
            </TC>,
            <TC key="d">{tier.difficulty}</TC>,
          ])}
        />
      </InfoCard>

      {/* AD-FREE PASS & VIRTUAL TICKETS now live in their own standalone section */}
      {/* (see Section02_AdFree.tsx — TOC anchor id: rules-adfree) */}

      <InfoCard title="🎯 Practice Tiers (3 Free Tiers — Up to 500 Bots Each, Device-Scaled)" accent="text-amber-300">
        <RuleTable
          columns={['Tier', 'Arena Entry', 'Bots', 'XP Multi', 'Difficulty']}
          widths={[1.8, 1.0, 0.8, 1.0, 1.3]}
          rows={PRACTICE_TIERS.map((tier) => [
            <TC key="t" c={tier.accentColor} bold>
              {tier.name}
            </TC>,
            <TC key="b" c={theme.goldBright}>
              FREE
            </TC>,
            <TC key="bots">{tier.botsCount}</TC>,
            <TC key="xp" dim>
              {`x${tier.rewardMultiplier}`}
            </TC>,
            <TC key="d">{tier.difficulty}</TC>,
          ])}
        />
      </InfoCard>
    </>
  );
}
