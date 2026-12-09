// Section 19 — Cyber Pass (Season Pass)
// Native port of venom-arena-client/src/components/modals/rules/Section19_CyberPass.tsx

import React from 'react';
import { Section, InfoCard, Bullets, S, P } from './_helpers';

export function Section19_CyberPass() {
  return (
    <Section title="19. CYBER PASS (SEASON PASS)" accent="text-info">
      <InfoCard title="🏆 What Is the Cyber Pass?" accent="text-info">
        <P>
          The <S>Cyber Pass</S> is a progression-based reward track with <S>20 tiers</S> of rewards. You earn <S>Pass XP</S> by playing online matches (50% of match XP, up to 1,500 Pass XP per day) and new tiers unlock automatically as Pass XP accumulates.
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              Each tier requires a specific amount of <S>Pass XP</S> (growing per tier — see the progress bar in the Cyber Pass tab)
            </>,
            <>
              Every tier has a <S>Free reward</S> + an <S>Elite reward</S>
            </>,
            <>
              Rewards are <S>chips and exclusive snake skins</S> (from 200c up to 10,000c per tier on the two tracks)
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="⚡ How Do I Earn XP?" accent="text-emerald-300">
        <P>
          XP is earned from <S>all online match outcomes</S>:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Extract safely</S> = XP earned (amount scales with chips extracted + kills)
            </>,
            <>
              <S>Die / collide</S> = XP still earned based on score and kills before death
            </>,
            <>
              <S>Offline Practice</S> earns nothing — practice matches award 0 chips and 0 XP, so no Pass XP either. Only online arenas award Pass XP.
            </>,
            <>
              Complete <S>daily challenges</S> for bonus XP (+25 per challenge — counts toward your level AND your Pass XP, sharing the daily Pass cap)
            </>,
            <>
              Your Pass XP increases with every online match (50% of match XP, capped at 1,500/day)
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="💰 Free vs Elite Track" accent="text-amber-300">
        <P>Two parallel reward tracks at every tier:</P>
        <Bullets
          gap={2}
          items={[
            <>
              <S tone="text-emerald-300">Free Track:</S> Available to all players. Claim anytime you reach the tier's level requirement.
            </>,
            <>
              <S tone="text-amber-300">Elite Track:</S> Requires the <S>Elite Cyber Pass</S> (100,000c one-time purchase). Gives premium cosmetics at every tier.
            </>,
            <>
              Elite cosmetics are <S>exclusive</S> — never sold in the Shop.
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title="🎁 Claiming Rewards" accent="text-info">
        <P>
          Rewards must be <S>manually claimed</S> from the Pass tab:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              Once your <S>Pass XP</S> meets a tier's requirement, the <S>Claim</S> button activates
            </>,
            <>
              Claiming adds the cosmetic to your <S>inventory</S> (unlockedSkins — server-persisted)
            </>,
            <>
              After claiming, equip it in <S>Shop & Lab</S> like any other cosmetic
            </>,
            <>
              If you are still wearing the default starter skin, your first claimed pass skin is <S>auto-equipped</S> instantly
            </>,
            <>
              Each reward can only be claimed <S>once</S> (server-enforced, no double-claim)
            </>,
            <>
              <S>Claim All</S> buttons let you batch-claim all unclaimed rewards at once
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="👑 Unlocking Elite" accent="text-yellow-300">
        <P>To unlock the Elite track:</P>
        <Bullets
          gap={2}
          items={[
            <>
              Open the <S>Season Pass tab</S> — from the Lobby Stations grid or the desktop tab strip (labelled "Pass"), or <S>All Stations</S> on mobile
            </>,
            <>
              Click <S>"Unlock Elite (1,00,000c)"</S>
            </>,
            <>
              100,000 chips are deducted <S>server-side</S>
            </>,
            <>Elite is permanent for the season — no subscription</>,
            <>
              All previously-locked elite tiers become claimable immediately (if your Pass XP qualifies)
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title="🎭 Reward Types" accent="text-pink-300">
        <P>
          All 40 pass rewards are <S>exclusive snake skins + chip bonuses</S>:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Free track:</S> an exclusive skin at EVERY tier, plus chip bonuses (200c at Tier 3 up to 3,000c at Tiers 18–20)
            </>,
            <>
              <S>Elite track:</S> a premium skin at every tier, plus bigger chip bonuses (500c up to 10,000c)
            </>,
            <>Example skins: Ember Worm, Jade Scales, Chrome King (free) · Cyber Serpent God, Dragon Scale, Genesis Crown (elite)</>,
          ]}
        />
      </InfoCard>
      <InfoCard title="📊 Current Season: Genesis" accent="text-emerald-300">
        <P>
          Season 1 — <S>Genesis</S>:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              20 tiers on a Pass-XP ladder — Tier 1 is free (0 Pass XP), Tier 20 needs <S>55,000 Pass XP</S> total
            </>,
            <>
              Free track: an <S>exclusive skin at every tier</S> + chip bonuses at 7 tiers (200c at Tier 3 up to 3,000c at Tier 20)
            </>,
            <>
              Elite track: a premium skin at every tier + bigger chip bonuses (500c up to 10,000c)
            </>,
            <>
              Elite cost: <S>100,000 chips</S> (one-time)
            </>,
            <>
              All rewards are <S>pass-exclusive</S> — not available anywhere else
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="💡 Tips" accent="text-info">
        <Bullets
          gap={2}
          items={[
            <>Every match counts — you earn XP whether you extract or die</>,
            <>Higher arena tiers give more chips per extraction = more XP</>,
            <>
              Complete <S>daily challenges</S> for bonus XP
            </>,
            <>Free track rewards are still valuable — don't skip them!</>,
            <>
              Elite is best value if you play regularly — there is <S>no level requirement</S>, just the 100,000c price
            </>,
          ]}
        />
      </InfoCard>
    </Section>
  );
}
