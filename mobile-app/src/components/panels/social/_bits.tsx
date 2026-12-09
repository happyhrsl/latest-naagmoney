// ============================================================================
// _bits.tsx — web-exact shared bits for the Social panel tabs.
// ============================================================================
// LIVE-DOM canvas-probed against naagmoney.com at 390x844 (2026-11-26):
//
// Radii (site @theme, globals.css:58-61 — --radius 0.625rem):
//   rounded 4 · rounded-md 8 · rounded-lg 10 · rounded-xl 14 · rounded-2xl 16
//
// Dark = Tailwind v4.1 oklch gamut-mapped through canvas getImageData:
//   amber-500 #FE9A00 · amber-600 #E17100 · amber-400 #FFB900 · amber-300 #FFD230
//   rose-300 #FFA1AD · rose-400 #FF637E · rose-500 #FF2056 · rose-600 #ED003E
//   emerald-300 #5EE9B5 · emerald-400 #00D492 · emerald-500 #00BC7D · emerald-600 #009966
//   orange-300 #FFB86A · slate-300 #CAD5E2 · slate-400 #90A1B9 · slate-500 #62748E
//   slate-600 #45556C · slate-700 #314158 · slate-800 #1D293D · slate-900 #0F172B
//   slate-950 #020618 · gold #A58100 · gold-bright #B49200 · bronze #5E4420
//   bronze-dark #382915 · info #47576D
//
// Light = html.light overrides (globals.css:128-177): ivory surfaces #FEF8EE,
// amber-200 borders #FDE68A, amber-500 CTA #F5A33E / border #D97706, ink #0F172A,
// bold slate text, amber active tab (#FEF3C7 / #F59E0B / #92400E).
// ============================================================================

import React, { useEffect, useRef, useState } from 'react';
import {
  Animated, Easing, Modal, Pressable, TextInput, View, StyleSheet,
  type StyleProp, type TextStyle, type ViewStyle,
} from 'react-native';
import { Text } from '@/components/AppText';
import { getThemeMode, useStyles } from '@/components/ui';
import { CheckIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from '@/lib/icons';
import { monoFamily } from '@/lib/fonts';

// ──── Tailwind v4.1 palette (canvas-probed on the live site, dark) ───────────

export const V4 = {
  amber300: '#FFD230',
  amber400: '#FFB900',
  amber500: '#FE9A00',
  amber600: '#E17100',
  rose300: '#FFA1AD',
  rose400: '#FF637E',
  rose500: '#FF2056',
  rose600: '#ED003E',
  emerald300: '#5EE9B5',
  emerald400: '#00D492',
  emerald500: '#00BC7D',
  emerald600: '#009966',
  orange300: '#FFB86A',
  slate300: '#CAD5E2',
  slate400: '#90A1B9',
  slate500: '#62748E',
  slate600: '#45556C',
  slate700: '#314158',
  slate800: '#1D293D',
  slate900: '#0F172B',
  slate950: '#020618',
  gold: '#A58100',
  goldBright: '#B49200',
  bronze: '#5E4420',
  bronzeDark: '#382915',
  info: '#47576D',
  white: '#FFFFFF',
} as const;

/** html.light overrides for the social panel (globals.css:128-177). */
export const L = {
  ink: '#0F172A', // text-white / text-slate-950 → #0f172a
  ink2: '#1E293B', // text-slate-300/500/800 → #1e293b
  slate600: '#475569', // text-slate-500/600 → #475569
  slate700: '#314158', // text-slate-700 → #314158
  gold: '#B45309', // text-amber-*/gold → #b45309
  amberBadgeText: '#92400E', // pending chip / active tab text
  amberBadgeBg: '#FEF3C7', // amber-100 pills
  amberBadgeBc: '#FCD34D', // amber-300 chip border
  activeBc: '#F59E0B', // amber-500 borders in light
  amberBc: '#FDE68A', // border-slate-800/700/900 → amber-200
  amber500: '#F5A33E', // bg-amber-500 CTA in light
  amber600: '#D97706', // border-amber-600 in light
  ivory: '#FEF8EE', // bg-slate-950 surfaces
  white: '#FFFFFF', // bg-white surfaces / card root
  slate50: '#F8FAFC', // bg-slate-50 (pagination navs, flag chips)
  slate200: '#E2E8F0', // bg-slate-200 (You pill)
  emeraldText: '#047857', // text-emerald-* in light
  emerald50: '#ECFDF5', // bg-emerald-100 pills
  emerald100Bc: '#6EE7B7', // border-emerald-300 pills
  emerald800: '#006045', // text-emerald-800 (Connected pill)
  redText: '#B91C1C', // text-rose-*/red-* bold
  roseSolid: '#BE191F', // bg-rose-600/10 → solid
  roseBcSolid: '#D21B30', // border-rose-500/30 → solid
  info: '#0369A1', // text-info light
  flagBc: '#FDE68A', // flag chip border light
} as const;

/** Web radii scale (globals.css @theme — --radius 0.625rem). */
export const R = { r4: 4, md: 8, lg: 10, xl: 14, xxl: 16 } as const;

// ──── SocialEmptyBox — web's boxed empty state (icon + title + hint) ─────────

/**
 * Web empty boxes (friends-tab.tsx:149 / rivals :864 / gifts :54 /
 * followers :34 / following :34): rounded-xl border border-slate-800
 * bg-slate-950/60 text-center, icon w-7/w-8 mx-auto mb-2, h4 title,
 * p hint mt-1. Friends box pads p-4 with text-xs title + text-[11px] hint;
 * the other tabs pad p-6 with text-sm title + text-xs hint.
 */
export function SocialEmptyBox({
  icon,
  title,
  hint,
  big,
}: {
  icon: React.ReactNode;
  title: string;
  hint: string;
  /** false = friends tab (pad 16, title 12, hint 11) · true = other tabs (pad 24, title 14, hint 12) */
  big?: boolean;
}) {
  const styles = useStyles(makeBitsStyles);
  const light = getThemeMode() === 'light';
  return (
    <View style={[styles.emptyBox, big ? styles.emptyPadBig : styles.emptyPadSmall, light ? styles.emptyBoxLight : styles.emptyBoxDark]}>
      <View style={styles.emptyIconWrap}>{icon}</View>
      <Text style={[big ? styles.emptyTitleBig : styles.emptyTitleSmall, light ? styles.emptyInk : styles.emptyFg]}>
        {title}
      </Text>
      <Text style={[big ? styles.emptyHintBig : styles.emptyHintSmall, light ? styles.emptyInkBold : styles.emptyHintDark]}>
        {hint}
      </Text>
    </View>
  );
}

// ──── MiniGhostButton — web's small icon+label ghost buttons ─────────────────

/**
 * The web's small action buttons (Accept/Decline/Connect/Follow Back/
 * Unfollow/Cancel/Gift/Block/Friend/Rival): px-2..3 py-1..1.5 rounded-lg
 * text-[10px] font-bold flex items-center gap-1 with a lucide icon at
 * w-3 h-3 (12px). The shared ui GhostButton can't carry an icon.
 */
export function MiniGhostButton({
  label,
  icon,
  onPress,
  disabled,
  style,
  textStyle,
  testIconStyle,
  uppercase,
}: {
  label: string;
  icon?: React.ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  testIconStyle?: StyleProp<ViewStyle>;
  uppercase?: boolean;
}) {
  const styles = useStyles(makeBitsStyles);
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.miniBtn,
        style,
        pressed && styles.pressed,
        disabled && styles.miniDisabled,
      ]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      {icon}
      <Text style={[styles.miniBtnText, textStyle, uppercase && styles.miniBtnUpper]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

// ──── PaginationStrip — web ui/pagination.tsx (Gmail-style) ──────────────────

/**
 * Web ui/pagination.tsx: flex-wrap justify-between px-4 py-2.5 border-t
 * border-slate-800/60 bg-slate-950/40 gap-3. Left = "No items"/"Showing X–Y
 * of Z" (font-mono text-[10px] slate-400) + "|" (slate-700) + "Per page"
 * (font-bold uppercase tracking-wider slate-500) + <select> (bg-slate-900
 * border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-white). Right =
 * prev/next chevron buttons (px-2.5 py-1 rounded-lg border-slate-700,
 * disabled:opacity-30) + "Page" + jump input (w-10 mono centered) + "of" +
 * total (mono white). Mobile wraps into two rows (gap-3).
 */
const PAGE_SIZES = [25, 50, 100, 250];

const fmt = (n: number): string => n.toLocaleString('en-US');

export function PaginationStrip({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}) {
  const styles = useStyles(makeBitsStyles);
  const light = getThemeMode() === 'light';
  const [pickerOpen, setPickerOpen] = useState(false);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startItem = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endItem = Math.min(safePage * pageSize, total);
  const [pageInput, setPageInput] = useState(String(safePage));
  useEffect(() => {
    setPageInput(String(safePage));
  }, [safePage]);

  function commitPageInput() {
    const n = parseInt(pageInput, 10);
    if (Number.isFinite(n) && n >= 1 && n <= totalPages) onPageChange(n);
    else setPageInput(String(safePage)); // reset to current page on invalid input
  }

  return (
    <View style={[styles.pagWrap, light ? styles.pagWrapLight : styles.pagWrapDark]}>
      <View style={styles.pagLeft}>
        <Text style={[styles.pagRange, light ? styles.pagRangeLight : styles.pagRangeDark]}>
          {total === 0 ? 'No items' : `Showing ${fmt(startItem)}–${fmt(endItem)} of ${fmt(total)}`}
        </Text>
        <Text style={[styles.pagSep, light ? styles.pagSepLight : styles.pagSepDark]}>|</Text>
        <View style={styles.pagLabelGroup}>
          <Text style={[styles.pagLabel, light ? styles.pagLabelLight : styles.pagLabelDark]}>Per page</Text>
          <Pressable
            onPress={() => setPickerOpen(true)}
            accessibilityLabel={`Rows per page: ${pageSize}`}
            style={({ pressed }) => [styles.pagSize, light ? styles.pagSizeLight : styles.pagSizeDark, pressed && styles.pressed]}
          >
            <Text style={[styles.pagSizeText, light ? styles.pagRangeLight : styles.pagSizeTextDark]}>{pageSize}</Text>
            <ChevronDownIcon size={10} color={light ? '#0F172A' : V4.slate400} />
          </Pressable>
        </View>
      </View>
      <View style={styles.pagRight}>
        <Pressable
          onPress={() => onPageChange(safePage - 1)}
          disabled={safePage <= 1}
          accessibilityLabel="Previous page"
          style={({ pressed }) => [
            styles.pagNav,
            light ? styles.pagNavLight : styles.pagNavDark,
            safePage <= 1 ? styles.pagDisabled : null,
            pressed && styles.pressed,
          ]}
        >
          <ChevronLeftIcon size={12} color={light ? L.ink2 : V4.slate300} />
        </Pressable>
        <View style={styles.pagPageRow}>
          <Text style={[styles.pagLabel, light ? styles.pagLabelLight : styles.pagLabelDark]}>Page</Text>
          <TextInput
            style={[styles.pagInput, light ? styles.pagInputLight : styles.pagInputDark]}
            value={pageInput}
            onChangeText={(t) => setPageInput(t.replace(/[^0-9]/g, ''))}
            onBlur={commitPageInput}
            onSubmitEditing={commitPageInput}
            keyboardType="number-pad"
            returnKeyType="done"
            accessibilityLabel="Jump to page"
          />
          <Text style={[styles.pagLabel, light ? styles.pagLabelLight : styles.pagLabelDark]}>of</Text>
          <Text style={[styles.pagRange, light ? styles.pagRangeLight : styles.pagRangeDark]}>{fmt(totalPages)}</Text>
        </View>
        <Pressable
          onPress={() => onPageChange(safePage + 1)}
          disabled={safePage >= totalPages}
          accessibilityLabel="Next page"
          style={({ pressed }) => [
            styles.pagNav,
            light ? styles.pagNavLight : styles.pagNavDark,
            safePage >= totalPages ? styles.pagDisabled : null,
            pressed && styles.pressed,
          ]}
        >
          <ChevronRightIcon size={12} color={light ? L.ink2 : V4.slate300} />
        </Pressable>
      </View>
      {/* Page-size <select> (web pagination.tsx:73-84) — Modal picker. */}
      <Modal visible={pickerOpen} transparent animationType="fade" onRequestClose={() => setPickerOpen(false)}>
        <Pressable style={styles.pagPickerBackdrop} onPress={() => setPickerOpen(false)}>
          <View style={[styles.pagPicker, light ? styles.pagPickerLight : styles.pagPickerDark]} onStartShouldSetResponder={() => true}>
            {PAGE_SIZES.map((opt) => (
              <Pressable
                key={opt}
                onPress={() => {
                  setPickerOpen(false);
                  if (opt !== pageSize) onPageSizeChange(opt);
                }}
                style={({ pressed }) => [styles.pagPickerRow, pressed && styles.pressed]}
                accessibilityLabel={`${opt} rows per page`}
              >
                <Text style={[styles.pagPickerText, light ? styles.pagRangeLight : styles.pagPickerTextDark]}>{opt} per page</Text>
                {opt === pageSize ? <CheckIcon size={12} color={light ? L.gold : V4.amber300} /> : null}
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

// ──── SkeletonCards — web _panel-primitives PanelSkeleton ────────────────────

/**
 * Web PanelSkeleton (friends/gifts/rivals loading): space-y-3 + N cards
 * h-24 w-full rounded-2xl border-slate-800/80 bg-slate-900/60 animate-pulse.
 * animate-pulse = Tailwind's opacity 1 → 0.5 keyframe (2s cubic-bezier(.4,0,.6,1)
 * infinite) — mirrored with an RN Animated loop.
 */
export function SkeletonCards({ count }: { count: number }) {
  const styles = useStyles(makeBitsStyles);
  const light = getThemeMode() === 'light';
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.5, duration: 1000, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 1000, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return (
    <View style={styles.skeletonWrap}>
      {Array.from({ length: count }).map((_, i) => (
        <Animated.View
          key={i}
          style={[styles.skeletonCard, light ? styles.skeletonCardLight : styles.skeletonCardDark, { opacity: pulse }]}
        />
      ))}
    </View>
  );
}

// ──── Styles ──────────────────────────────────────────────────────────────────

function makeBitsStyles() {
  const light = getThemeMode() === 'light';
  return StyleSheet.create({
  pressed: { opacity: 0.85 },
  // SkeletonCards — web PanelSkeleton (h-24 = 96, rounded-2xl)
  skeletonWrap: { gap: 12 }, // web space-y-3
  skeletonCard: {
    height: 96, // web h-24
    borderRadius: R.xxl, // web rounded-2xl = 16
    borderWidth: 1,
  },
  skeletonCardDark: { borderColor: 'rgba(29,41,61,0.8)', backgroundColor: 'rgba(15,23,43,0.6)' },
  skeletonCardLight: { borderColor: L.amberBc, backgroundColor: L.white },
  // SocialEmptyBox — web rounded-xl border-slate-800 bg-slate-950/60
  emptyBox: {
    borderRadius: R.xl, // web rounded-xl = 14
    borderWidth: 1,
    alignItems: 'center',
  },
  emptyBoxDark: { backgroundColor: 'rgba(2,6,24,0.6)', borderColor: V4.slate800 },
  emptyBoxLight: { backgroundColor: L.ivory, borderColor: L.amberBc },
  emptyPadSmall: { padding: 16 }, // web p-4 (friends tab)
  emptyPadBig: { padding: 24 }, // web p-6 (rivals/gifts/followers/following)
  emptyIconWrap: { marginBottom: 8 }, // web mb-2
  emptyTitleSmall: { fontSize: 12, fontWeight: '700', lineHeight: 16 }, // web text-xs font-bold
  emptyTitleBig: { fontSize: 14, fontWeight: '700', lineHeight: 20 }, // web text-sm font-bold
  emptyFg: { color: '#FFFFFF' },
  emptyInk: { color: L.ink },
  emptyHintSmall: { fontSize: 11, lineHeight: 16.5, marginTop: 4, textAlign: 'center' }, // web text-[11px] mt-1
  emptyHintBig: { fontSize: 12, lineHeight: 16, marginTop: 4, textAlign: 'center' }, // web text-xs mt-1
  emptyHintDark: { color: V4.slate400 },
  emptyInkBold: { color: L.ink, fontWeight: '700' },
  // MiniGhostButton — web px-2/3 py-1/1.5 rounded-lg text-[10px] font-bold
  miniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center', // RNW stretch would inflate the height inside items-center rows
    gap: 4, // web gap-1
    borderRadius: R.lg, // web rounded-lg = 10
    borderWidth: 1,
    borderColor: 'transparent',
    minHeight: 21, // web py-1 + lh 15 + border 2 (py-1.5 variants grow via style)
  },
  miniDisabled: { opacity: 0.55 },
  miniBtnText: { fontSize: 10, fontWeight: '700', lineHeight: 14.3, color: V4.slate300 }, // web text-[10px] font-bold
  miniBtnUpper: { textTransform: 'uppercase', letterSpacing: 0.5 },
  // PaginationStrip — web ui/pagination.tsx
  pagWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12, // web gap-3
    borderTopWidth: 1,
    paddingTop: 10, // web py-2.5
    paddingBottom: 10,
    paddingHorizontal: 16, // web px-4
  },
  pagWrapDark: { borderTopColor: 'rgba(29,41,61,0.6)', backgroundColor: 'rgba(2,6,24,0.4)' }, // border-slate-800/60 bg-slate-950/40
  pagWrapLight: { borderTopColor: L.amberBc, backgroundColor: L.ivory },
  pagLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  pagRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pagRange: {
    color: V4.slate400,
    fontSize: 10,
    lineHeight: 15,
    fontFamily: monoFamily('400'),
    fontVariant: ['tabular-nums'],
  }, // font-mono text-[10px] text-slate-400 (dark)
  pagRangeDark: { color: V4.slate400 },
  pagSepDark: { color: V4.slate700 },
  pagLabelDark: { color: V4.slate500 },
  pagSizeTextDark: { color: '#FFFFFF' },
  pagRangeLight: { color: L.ink, fontWeight: '700' }, // light → #0f172a fw700
  pagSep: { color: V4.slate700, fontSize: 10, lineHeight: 15 }, // text-slate-700
  pagSepLight: { color: V4.slate700 },
  pagLabel: {
    color: V4.slate500,
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5, // tracking-wider @10px = 0.5
    lineHeight: 15,
  }, // font-bold uppercase tracking-wider text-slate-500
  // web <label> wraps Per page + <select> with gap-1.5 (6px)
  pagLabelGroup: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pagLabelLight: { color: L.ink2 },
  pagSize: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minWidth: 53, // web <select> width (widest option + native arrow) = 53x21
    borderWidth: 1,
    borderRadius: R.r4, // web rounded = 4
    paddingHorizontal: 6, // px-1.5
    paddingVertical: 2, // py-0.5
  },
  pagSizeDark: { borderColor: V4.slate700, backgroundColor: V4.slate900 }, // border-slate-700 bg-slate-900
  pagSizeLight: { borderColor: L.amberBc, backgroundColor: L.white },
  pagSizeText: { color: '#FFFFFF', fontSize: 10, lineHeight: 15, fontFamily: monoFamily('400') }, // text-[10px] text-white font-mono
  pagNav: {
    borderWidth: 1,
    borderRadius: R.lg, // rounded-lg = 10
    paddingHorizontal: 10, // px-2.5
    paddingVertical: 4, // py-1
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  pagNavDark: { borderColor: V4.slate700 }, // border-slate-700
  pagNavLight: { borderColor: L.amberBc, backgroundColor: L.slate50 }, // light bg-slate-50
  pagDisabled: { opacity: 0.3 }, // disabled:opacity-30
  pagPageRow: { flexDirection: 'row', alignItems: 'center', gap: 6 }, // gap-1.5
  pagInput: {
    width: 40, // w-10
    borderWidth: 1,
    borderRadius: R.r4, // rounded = 4
    paddingHorizontal: 6, // px-1.5
    paddingVertical: 2, // py-0.5
    fontSize: 10,
    lineHeight: 15,
    fontFamily: monoFamily('400'),
    textAlign: 'center',
  },
  pagInputDark: { borderColor: V4.slate700, backgroundColor: V4.slate900, color: '#FFFFFF' },
  pagInputLight: { borderColor: L.amberBc, backgroundColor: L.white, color: L.ink, fontWeight: '700' },
  pagPickerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2,6,23,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  pagPicker: {
    borderWidth: 1,
    borderRadius: R.xl,
    overflow: 'hidden',
    minWidth: 180,
  },
  pagPickerDark: { backgroundColor: V4.slate900, borderColor: V4.slate800 },
  pagPickerLight: { backgroundColor: L.white, borderColor: L.amberBc },
  pagPickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  pagPickerText: { color: '#FFFFFF', fontSize: 12, lineHeight: 16 },
  pagPickerTextDark: { color: '#FFFFFF' },
  });
}
