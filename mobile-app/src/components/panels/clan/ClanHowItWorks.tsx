// ============================================================================
// clan/ClanHowItWorks.tsx — native port of web clan/clan-how-it-works.tsx.
// New-player onboarding for the Syndicates system: a 4-step strip explaining
// the whole loop in plain language. Shown in the clanless "My Clan" view and
// at the top of Browse Clans (same placement as web).
//
// 2026-11-26 clans audit — rebuilt web-exact from the LIVE PWA DOM (390×844,
// dark + light canvas-verified):
//   card     = bg-card #111114 / light #FFFFFF, border-border #1D1D21 /
//              light #FCD34D, rounded-2xl (16), p-2.5 (10)
//   title    = h4 text-xs font-bold flex items-center gap-2 mb-1 — Shield
//              lucide SVG 16×16 text-bronze (#5E4420 both themes) + white /
//              light #0F172A (was: emoji 🛡️ + wrong slate-900/60 card)
//   sub      = text-[11px] text-slate-400 mb-2 — lh 16.5, dark fw400 #90A1B9,
//              light fw700 #0F172A (light bolds every slate-400 text)
//   steps    = grid 1-col gap-2 (8); tile p-2 rounded-xl (14) border+bg tint
//   tile ring: bronze rgba(94,68,32,.3)/(.1) both themes (bronze doesn't
//              remap in light); emerald-500 rgba(0,188,125,.3)/(.1) → light
//              #6EE7B7/#ECFDF5; amber-500 rgba(254,154,0,.3)/(.1) → light
//              #FCD34D/#FEF3C7; rose-500 rgba(255,32,86,.3)/(.1) → light
//              #FCA5A5/#FEF2F2  (canvas-verified v4 oklch bases)
//   step row = lucide icon 14×14 + text-[11px] font-bold lh 16.5 gap-1.5 mb-1
//              (was: emoji inside the text run); title colors bronze #5E4420,
//              emerald-300 #5EE9B5 (not #6EE7B7!), amber-300 #FFD230,
//              rose-300 #FFA1AD → light #047857 / #B45309 / #B91C1C fw800
//   body     = text-[10px] text-slate-400 leading-relaxed — lh 16.25 (16.3),
//              was lh 14
// ============================================================================

import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Text } from '@/components/AppText';
import { getThemeMode, useStyles } from '@/components/ui';
import { ShieldIcon, CoinsIcon, TargetIcon, SwordsIcon } from '@/lib/icons';
import { V4, L, R } from '../social/_bits';

// Tint rings mirror web clan-how-it-works.tsx STEPS exactly (canvas-verified
// rendered colors — the stale "#7A5F3A" CSS comments are NOT what ships).
const STEPS: Array<{
  Icon: typeof ShieldIcon;
  titleDark: string;
  titleLight: string;
  titleColor: string;
  titleColorLight: string;
  titleWeightLight: '700' | '800';
  ring: { border: string; bg: string };
  ringLight: { border: string; bg: string };
  body: string;
}> = [
  {
    Icon: ShieldIcon,
    titleDark: '1. Join or Form',
    titleLight: '1. Join or Form',
    titleColor: V4.bronze,
    titleColorLight: V4.bronze, // text-bronze is not remapped in light
    titleWeightLight: '700',
    ring: { border: 'rgba(94,68,32,0.3)', bg: 'rgba(94,68,32,0.1)' },
    ringLight: { border: 'rgba(94,68,32,0.3)', bg: 'rgba(94,68,32,0.1)' },
    body: 'Browse clans and tap Request to Join (a Leader must approve), accept an invite from a member, or form your own for free.',
  },
  {
    Icon: CoinsIcon,
    titleDark: '2. Pool Chips',
    titleLight: '2. Pool Chips',
    titleColor: V4.emerald300,
    titleColorLight: L.emeraldText,
    titleWeightLight: '700',
    ring: { border: 'rgba(0,188,125,0.3)', bg: 'rgba(0,188,125,0.1)' }, // emerald-500/30 ·10 (v4 #00BC7D)
    ringLight: { border: '#6EE7B7', bg: '#ECFDF5' }, // light: emerald-300 solid / emerald-50
    body: 'Deposit chips into the shared Treasury. Deposits give your clan 5% XP, and the Treasury funds perks, payouts and wars.',
  },
  {
    Icon: TargetIcon,
    titleDark: '3. Weekly Challenges',
    titleLight: '3. Weekly Challenges',
    titleColor: V4.amber300,
    titleColorLight: L.gold, // light text-amber-300 → #b45309
    titleWeightLight: '700',
    ring: { border: 'rgba(254,154,0,0.3)', bg: 'rgba(254,154,0,0.1)' }, // amber-500 (v4 #FE9A00)
    ringLight: { border: '#FCD34D', bg: '#FEF3C7' }, // light: amber-300 solid / amber-100
    body: '4 challenges reset every Monday (UTC): deposits, recruits, chat, streaks. Leader/Co-Leader claim chip rewards for the Treasury.',
  },
  {
    Icon: SwordsIcon,
    titleDark: '4. Clan Wars',
    titleLight: '4. Clan Wars',
    titleColor: V4.rose300,
    titleColorLight: L.redText, // light text-rose-300 → #b91c1c
    titleWeightLight: '800', // light renders this title fw800 (measured)
    ring: { border: 'rgba(255,32,86,0.3)', bg: 'rgba(255,32,86,0.1)' }, // rose-500 (v4 #FF2056)
    ringLight: { border: '#FCA5A5', bg: '#FEF2F2' }, // light: red-300 solid / red-50
    body: 'The Leader wagers Treasury chips on a rival clan. Both treasuries pay in instantly — first clan to 50 real-player kills takes the whole pot.',
  },
];

export function ClanHowItWorks() {
  const styles = useStyles(makeStyles);
  const light = getThemeMode() === 'light';
  return (
    <View style={[styles.wrap, light ? styles.wrapLight : styles.wrapDark]}>
      <View style={styles.titleRow}>
        <ShieldIcon size={16} color={V4.bronze} />
        <Text style={[styles.title, { color: light ? L.ink : V4.white }]}>How Syndicates Work</Text>
      </View>
      <Text style={[styles.sub, light ? styles.subLight : styles.subDark]}>
        Four steps — from lone Viper to a war-winning crew:
      </Text>
      <View style={styles.steps}>
        {STEPS.map((s) => {
          const ring = light ? s.ringLight : s.ring;
          return (
            <View key={s.titleDark} style={[styles.step, { borderColor: ring.border, backgroundColor: ring.bg }]}>
              <View style={styles.stepTitleRow}>
                <s.Icon size={14} color={light ? s.titleColorLight : s.titleColor} />
                <Text
                  style={[
                    styles.stepTitle,
                    { color: light ? s.titleColorLight : s.titleColor },
                    light && { fontWeight: s.titleWeightLight },
                  ]}
                >
                  {s.titleLight}
                </Text>
              </View>
              <Text style={[styles.stepBody, light ? styles.stepBodyLight : styles.stepBodyDark]}>{s.body}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function makeStyles() {
  return StyleSheet.create({
  wrap: {
    borderWidth: 1,
    borderRadius: R.xxl, // web rounded-2xl = 16
    padding: 10, // web p-2.5
  },
  wrapDark: { backgroundColor: '#111114', borderColor: '#1D1D21' }, // web bg-card border-border (canvas 2026-11-26)
  wrapLight: { backgroundColor: L.white, borderColor: '#FCD34D' }, // light --border = #fcd34d
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8, // web gap-2
    marginBottom: 4, // web mb-1
  },
  title: { fontSize: 12, lineHeight: 16, fontWeight: '700' }, // web text-xs font-bold
  sub: { fontSize: 11, lineHeight: 16.5, marginBottom: 8 }, // web text-[11px] mb-2
  subDark: { color: V4.slate400, fontWeight: '400' },
  subLight: { color: L.ink, fontWeight: '700' }, // light bolds slate-400
  steps: { gap: 8 }, // web grid gap-2
  step: {
    borderWidth: 1,
    borderRadius: R.xl, // web rounded-xl = 14
    padding: 8, // web p-2
  },
  stepTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6, // web gap-1.5
    marginBottom: 4, // web mb-1
  },
  stepTitle: { fontSize: 11, lineHeight: 16.5, fontWeight: '700' }, // web text-[11px] font-bold
  stepBody: { fontSize: 10, lineHeight: 16.3 }, // web text-[10px] leading-relaxed
  stepBodyDark: { color: V4.slate400, fontWeight: '400' },
  stepBodyLight: { color: L.ink, fontWeight: '700' }, // light bolds slate-400
  });
}

export default ClanHowItWorks;
