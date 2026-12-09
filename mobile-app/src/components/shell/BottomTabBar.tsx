// ============================================================================
// BottomTabBar.tsx — 1:1 port of the web layout/bottom-tab-bar.tsx
// ============================================================================
// 5 tabs with the web's exact labels + lucide icons:
//   Home (LayoutDashboard) · Play (Swords) · Ad-Free (ShieldCheck) ·
//   Championship (Crown) · More (LayoutGrid).
// Active state = gold text + 24×2 top indicator bar + icon glow (the web's
// drop-shadow-[0_0_8px_rgba(212,175,55,0.6)]), h-14, dark translucent bg with
// backdrop blur feel (slate-950/95 + border-t slate-800/80).

import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from '@/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme, useStyles } from '@/components/ui';
import {
  LayoutDashboardIcon,
  SwordsIcon,
  ShieldCheckIcon,
  CrownIcon,
  LayoutGridIcon,
  type IconProps,
} from '@/lib/icons';

// Web TabIds the bar navigates to — identical strings to (home)/page.tsx.
export type BottomTabTarget = 'dashboard' | 'arena' | 'store' | 'championships';

interface BottomTabBarProps {
  activeTab: string;
  onTabChange: (tabId: string) => void;
  onMoreOpen: () => void;
}

const TABS = [
  { id: 'home', tabId: 'dashboard', Icon: LayoutDashboardIcon, label: 'Home' },
  { id: 'play', tabId: 'arena', Icon: SwordsIcon, label: 'Play' },
  { id: 'ad-free', tabId: 'store', Icon: ShieldCheckIcon, label: 'Ad-Free' },
  { id: 'championship', tabId: 'championships', Icon: CrownIcon, label: 'Championship' },
  { id: 'more', tabId: null, Icon: LayoutGridIcon, label: 'More' },
] as const satisfies ReadonlyArray<{
  id: string;
  tabId: BottomTabTarget | null;
  Icon: (p: IconProps) => React.JSX.Element;
  label: string;
}>;

const PRIMARY_TABS = new Set(['dashboard', 'arena', 'store', 'championships']);

function getActiveBottomTab(activeTab: string): string {
  if (PRIMARY_TABS.has(activeTab)) {
    const map: Record<string, string> = { dashboard: 'home', arena: 'play', store: 'ad-free', championships: 'championship' };
    return map[activeTab] ?? 'more';
  }
  return 'more';
}

// Web colors (dark): bg-slate-950/95, border-t slate-800/80, active
// text-primary, idle text-slate-500. U4: light mode re-skins ALL of it
// (globals.css 186-213/362-405: slate-950 → #fef8ee, slate borders →
// #fde68a, slate-500 text → #1e293b) — routed through theme tokens so the
// bar follows the user's theme like html.light does on the web.

export function BottomTabBar({ activeTab, onTabChange, onMoreOpen }: BottomTabBarProps) {
  const styles = useStyles(makeStyles); // theme-reactive stylesheet + re-render on light/dark flips
  const insets = useSafeAreaInsets();
  const active = getActiveBottomTab(activeTab);

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: theme.barBg,
          borderTopColor: theme.barBorder,
        },
        { paddingBottom: insets.bottom },
      ]}
    >
      <View style={styles.row}>
        {TABS.map(({ id, tabId, Icon, label }) => {
          const isActive = active === id;
          return (
            <Pressable
              key={id}
              onPress={() => {
                if (tabId) onTabChange(tabId);
                else onMoreOpen();
              }}
              style={styles.tabBtn}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={label}
            >
              {isActive && <View style={styles.indicator} />}
              <View style={[styles.iconWrap, isActive && styles.iconGlow]}>
                <Icon size={20} color={isActive ? theme.primary : theme.idleText} />
              </View>
              <Text style={[styles.label, { color: isActive ? theme.primary : theme.idleText }]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

// Theme-reactive stylesheet: module-scope StyleSheet.create bakes import-time
// (dark) token values forever (the indicator's theme.primary broke direct
// light launches) — makeStyles + useStyles rebuilds on theme flip.
function makeStyles() {
  return StyleSheet.create({
  // h-14 = 56px content row (safe-area padding is added below it). bg/border
  // are injected at render time from theme tokens (light-mode re-skin, U4).
  bar: {
    borderTopWidth: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    height: 56,
  },
  tabBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  indicator: {
    position: 'absolute',
    top: 0,
    alignSelf: 'center',
    width: 24,
    height: 2,
    borderRadius: 999,
    backgroundColor: theme.primary,
  },
  iconWrap: {},
  // Web (bottom-tab-bar.tsx:51): `filter: drop-shadow(0 0 8px rgba(212,175,55,0.6))`
  // on the SVG glyph itself — a soft icon-shaped aura. The old RN shadow props
  // rendered as a CSS box-shadow on the 20×20 wrapper RECTANGLE, painting a
  // bright square halo (the "glow too bright, doesn't match PWA" report).
  // RNW 0.21 has no `filter` style support, so the box glow is tuned down to
  // the glyph aura's perceived intensity, and the color is the web's FIXED
  // rgba(212,175,55) in BOTH themes (html.light re-skins only the icon color,
  // never this glow). RN 0.88 native renders boxShadow on the New Architecture.
  iconGlow: {
    boxShadow: '0 0 4px rgba(212,175,55,0.30), 0 0 9px rgba(212,175,55,0.14)',
  },
  label: { fontSize: 10, fontWeight: '600' },
  });
}

export default BottomTabBar;
