// ============================================================================
// PanelHeader.tsx — mobile sub-page header (web page.tsx:1069-1075 parity)
// ============================================================================
// "gold back chevron + uppercase station title + border-b above every panel":
//   <div className="md:hidden shrink-0 flex items-center gap-2.5 px-3 py-2
//        border-b border-slate-800/80 bg-slate-950/50">
//     <button …><ChevronLeft className="w-4 h-4 text-primary" /></button>
//     <span className="text-xs font-bold text-white tracking-wide uppercase">
//       {PANEL_TITLES[activeTab] || activeTab}
//     </span>
//   </div>
// PANEL_TITLES copies the web page.tsx:128 map verbatim.

import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from '@/components/AppText';
import { theme, useThemeVersion } from '@/components/ui';
import { ChevronLeftIcon } from '@/lib/icons';

export interface PanelHeaderProps {
  title: string;
  onBack: () => void;
}

export function PanelHeader({ title, onBack }: PanelHeaderProps) {
  useThemeVersion(); // re-render on light/dark switches (live token reads)
  return (
    <View
      style={[
        styles.header,
        {
          backgroundColor: theme.panelBg,
          borderBottomColor: theme.panelBorder,
        },
      ]}
    >
      <Pressable
        onPress={onBack}
        hitSlop={10}
        style={[styles.backBtn, { backgroundColor: theme.backBg, borderColor: theme.backBorder }]}
        accessibilityRole="button"
        accessibilityLabel="Back to lobby"
      >
        <ChevronLeftIcon size={16} color={theme.primary} />
      </Pressable>
      {/* theme.foreground re-read inline: module-scope styles bake the import-time
          value, so a light-mode switch would leave the title white on ivory. */}
      <Text style={[styles.title, { color: theme.foreground }]} numberOfLines={1}>
        {title}
      </Text>
    </View>
  );
}

// Web PANEL_TITLES (page.tsx:128-132) — verbatim.
export const PANEL_TITLES: Record<string, string> = {
  arena: 'Play Arena',
  shop: 'Skins and Lab',
  profile: 'Agent Profile',
  leaderboard: 'Global Standings',
  championships: 'Championships',
  halloffame: 'Hall of Fame',
  clans: 'Syndicates',
  seasonpass: 'Season Pass',
  clips: 'Highlights',
  rewards: 'Daily Claims',
  store: 'Ad-Free Pass',
  social: 'Friends & Social',
  admin: 'Admin Panel',
};

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 44,
    borderBottomWidth: 1,
    // bg-slate-950/50 + border-slate-800/80 — injected at render from
    // theme.panelBg / theme.panelBorder (light mode: #fef8ee / #fde68a).
  },
  backBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    // bg-slate-900 + border-slate-800 — theme.backBg / theme.backBorder
    // (dark #0F172A / #1E293B, light #FFFFFF / #FDE68A).
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // text-xs font-bold text-white tracking-wide uppercase (tracking-wide =
  // 0.025em → 0.3px at 12px)
  title: {
    color: theme.foreground,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
    flex: 1,
  },
});

export default PanelHeader;
