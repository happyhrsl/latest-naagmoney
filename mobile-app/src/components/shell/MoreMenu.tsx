// ============================================================================
// MoreMenu.tsx — 1:1 port of the web layout/more-menu.tsx ("All Stations")
// ============================================================================
// Bottom sheet anchored ABOVE the tab bar (spec §03/§06: `absolute bottom-14`
// — the 56px tab bar stays visible behind the dimmed backdrop while the menu
// is open). 3-column grid of colored icon tiles, rose count badge on
// Syndicates for pending clan invites/join requests.
// Rendered as an IN-SHELL absolute overlay (not an RN <Modal>) so the tab bar
// below remains visible through the backdrop exactly like the website.
// Entrance = the spec's va-fade-in: 350ms ease-out fade + 6px rise.

import React, { useEffect, useRef } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/components/AppText';
import { theme, useStyles } from '@/components/ui';
import {
  XIcon,
  ShoppingBagIcon,
  UserIcon,
  GiftIcon,
  AwardIcon,
  ShieldIcon,
  SparklesIcon,
  FilmIcon,
  TrophyIcon,
  UsersIcon,
} from '@/lib/icons';

interface MoreMenuProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTab: (tabId: string) => void;
  isAdmin: boolean;
  clanInviteCount?: number;
}

interface MenuItem {
  tabId: string;
  Icon: (p: { size?: number; color?: string }) => React.JSX.Element;
  label: string;
  // Theme token key for the web tile color (text-[color] bg-[color]/10
  // border-[color]/20). Resolved through `theme` at render time so light mode
  // deepens the accents exactly like html.light does on the web (M1).
  colorKey: 'amber400' | 'orange400' | 'emerald400' | 'yellow400' | 'rose400' | 'pink400' | 'red400' | 'amber300';
  adminOnly?: boolean;
}

// Web more-menu.tsx :22-31 — text-amber-400 · text-orange-400 · text-emerald-400
// text-yellow-400 · text-rose-400 · text-pink-400 · text-red-400 · text-amber-300.
const ITEMS: MenuItem[] = [
  { tabId: 'shop', Icon: ShoppingBagIcon, label: 'Skins and Lab', colorKey: 'amber400' },
  { tabId: 'profile', Icon: UserIcon, label: 'Agent Profile', colorKey: 'orange400' },
  { tabId: 'rewards', Icon: GiftIcon, label: 'Claims', colorKey: 'emerald400' },
  { tabId: 'halloffame', Icon: AwardIcon, label: 'Hall of Fame', colorKey: 'yellow400' },
  { tabId: 'clans', Icon: ShieldIcon, label: 'Syndicates', colorKey: 'rose400' },
  { tabId: 'seasonpass', Icon: SparklesIcon, label: 'Season Pass', colorKey: 'pink400' },
  { tabId: 'clips', Icon: FilmIcon, label: 'Highlights', colorKey: 'red400' },
  { tabId: 'leaderboard', Icon: TrophyIcon, label: 'Ranks', colorKey: 'amber400' },
  { tabId: 'social', Icon: UsersIcon, label: 'Social', colorKey: 'amber300' },
  { tabId: 'admin', Icon: ShieldIcon, label: 'Admin', colorKey: 'red400', adminOnly: true },
];

const ROSE = '#F43F5E'; // bg-rose-500 badge

// TAB BAR HEIGHT (BottomTabBar h-14 = 56) — the sheet anchors above it, so
// while the menu is open the tab bar silhouette stays visible (spec §03).
const TAB_BAR_HEIGHT = 56;

export function MoreMenu({ isOpen, onClose, onSelectTab, isAdmin, clanInviteCount = 0 }: MoreMenuProps) {
  const styles = useStyles(makeStyles); // theme-reactive stylesheet + re-render on light/dark flips

  // va-fade-in (globals.css): 350ms ease-out fade + 6px rise on open.
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!isOpen) return;
    fade.setValue(0);
    Animated.timing(fade, {
      toValue: 1,
      duration: 350,
      easing: Easing.bezier(0, 0, 0.58, 1), // exact CSS ease-out curve
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [isOpen, fade]);

  // Android hardware Back closes the sheet (RN <Modal> used to do this for us).
  useEffect(() => {
    if (!isOpen || Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  // Filter out admin-only items for non-admins (web parity).
  const items = isAdmin ? ITEMS : ITEMS.filter((item) => !item.adminOnly);

  return (
    <View style={styles.root} pointerEvents="box-none">
      <Animated.View style={[styles.root, { opacity: fade }]} pointerEvents="box-none">
        {/* Backdrop — web: fixed inset-0 bg-black/60 backdrop-blur-sm */}
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close all stations menu" />

        {/* Bottom sheet — anchored FLUSH above the 56px tab bar row (web
            `bottom-14`, :46 — NOT insets.bottom + 56: the sheet overlaps the
            tab bar's safe-area padding exactly like the website). */}
        <Animated.View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.sheetBg,
              borderTopColor: theme.sheetBorder,
              bottom: TAB_BAR_HEIGHT,
              transform: [
                {
                  translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }),
                },
              ],
            },
          ]}
        >
          <View style={styles.header}>
            <Text style={[styles.title, { color: theme.sheetTitle }]}>All Stations</Text>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              style={[styles.closeBtn, { backgroundColor: theme.closeBg }]}
              accessibilityLabel="Close"
            >
              <XIcon size={14} color={theme.closeIcon} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.grid}
            showsVerticalScrollIndicator={false}
          >
            {items.map(({ tabId, Icon, label, colorKey }) => {
              // M1: resolve the tile accent through the live theme — dark keeps
              // the Tailwind hexes, light deepens them (amber/yellow/orange →
              // #B45309, rose/red → #B91C1C, pink → #BE185D, emerald → #047857).
              const color = theme[colorKey];
              return (
                <Pressable
                  key={tabId}
                  onPress={() => onSelectTab(tabId)}
                  style={({ pressed }) => [
                    styles.tile,
                    // Web more-menu.tsx: bg-X/10 border-X/20 per tile color.
                    { borderColor: hexAlpha(color, 0.2), backgroundColor: hexAlpha(color, 0.1) },
                    pressed && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                >
                  <Icon size={20} color={color} />
                  <Text style={[styles.tileLabel, { color }]} numberOfLines={2}>
                    {label}
                  </Text>
                  {tabId === 'clans' && clanInviteCount > 0 && (
                    <View style={styles.badge} accessibilityLabel={`${clanInviteCount} pending syndicate invite or join request${clanInviteCount === 1 ? '' : 's'}`}>
                      <Text style={styles.badgeText}>{clanInviteCount}</Text>
                    </View>
                  )}
                </Pressable>
              );
            })}
          </ScrollView>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

/** #RRGGBB → rgba(r,g,b,a) for the web's /10 background tints. */
function hexAlpha(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

// Theme-reactive stylesheet: module-scope StyleSheet.create bakes import-time
// (dark) token values forever — makeStyles + useStyles rebuilds on theme flip.
function makeStyles() {
  return StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    // bg-slate-900/98 + border-t slate-700 + rounded-t-2xl — colors injected
    // at render from theme.sheetBg / theme.sheetBorder (light-mode re-skin).
    borderTopWidth: 1,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 16,
    paddingTop: 16,
    // WEB-VIEWPORT FIX (kept from the Modal build): the sheet grows with its
    // content (5 rows of tiles ≈ 670px) — cap it, clip it, and scroll the
    // grid inside. 88% of the shell still leaves the tab bar visible below.
    maxHeight: '88%',
    overflow: 'hidden',
  },
  scroll: { flexGrow: 0 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  // text-xs font-bold text-slate-400 uppercase tracking-widest (tracking-widest
  // = 0.1em → 1.2px at 12px; color = theme)
  title: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  tile: {
    width: '31%',
    flexGrow: 1,
    aspectRatio: 1.35,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: 'rgba(255,255,255,0.03)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 12, // p-3
  },
  tileLabel: {
    fontSize: 10,
    fontWeight: '700',
    lineHeight: 12,
    textAlign: 'center',
  },
  badge: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 16,
    height: 16,
    borderRadius: 999,
    backgroundColor: ROSE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#FFFFFF', fontSize: 8, fontWeight: '700' },
  pressed: { transform: [{ scale: 0.95 }], opacity: 0.85 },
  });
}

export default MoreMenu;
