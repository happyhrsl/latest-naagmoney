// ============================================================================
// NeonSkinCard.tsx — Neon Serpents Collection card (native port)
// ============================================================================
// 1:1 port of the web NeonSkinCard (venom-arena-client
// src/components/panels/cosmetics/cosmetics-cards.tsx:115-197):
//   • category tag chip top-left (cyan) — Character / catalog cat / Animated
//     / Neon (web tagLabel logic, exact);
//   • gold Active badge top-right when equipped;
//   • live neon skin preview (web GameSnakePreview skinId={skin.id} w320 h80
//     segments=20 speed=1.2 scale=0.8 economy) through the neon pipeline:
//     ShopSnakePreview auto-routes ns-* / nsx-* ids to S2's
//     drawNeonSkinPreviewToSurface (native) / drawNeonSkinPreviewToCanvas
//     (web export). The platform-resolved ShopSnakePreview import makes a
//     separate .web variant of this card unnecessary.
//   • swatch dot (web paints the CSS linear-gradient swatch; RN cannot paint
//     CSS gradients and the live preview is the parity surface, so the chip
//     shows the gradient's first parsed color — swatchChipColor below);
//   • "Neon Serpents Collection" caption + EQUIPPED / EQUIP SKIN button
//     visuals (the outer Pressable owns the tap, like the web pointer-events-
//     none button inside the clickable card).
//
// LAZY PREVIEW (893 skins): previews mount only for the paged 48 cards and
// skip ALL drawing while off-screen (trackPreviewVisibility viewport gate —
// web IntersectionObserver parity).

import React, { useEffect, useMemo, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/AppText';
import { ShopSnakePreview } from '@/components/ShopSnakePreview';
import { trackPreviewVisibility } from '@/components/preview-visibility';
import { getThemeMode, useStyles } from '@/components/ui';
import type { NeonSkinDef } from '@/lib/game/neon-serpents';
import Svg, { Path } from 'react-native-svg';

// Rendered Tailwind v4 tokens (same values ShopPanel uses for the card set).
const C = {
  cyan300: '#67E8F9',
  gold: '#A58100',
  goldBright: '#B49200',
  slate300: '#CAD5E2',
  slate500: '#62748E',
  slate800: '#1D293D',
  slate900: '#0F172B',
  slate950: '#020618',
  lInk: '#0F172A',
  lInk2: '#1E293B',
  lIvory: '#FEF8EE',
  lWhite: '#FFFFFF',
  lAmberBc: '#FDE68A',
};

/** Web lucide Check at w-2 (8px) inside the Active badge. */
function CheckIcon({ size = 8, color }: { size?: number; color: string }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={3}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Path d="M20 6 9 17l-5-5" />
    </Svg>
  );
}

/**
 * Native swatch chip color. The web swatch is a CSS `linear-gradient(135deg,…)`
 * string (or a plain color) — RN cannot paint CSS gradients and the live
 * preview is the parity surface, so the 10px chip shows the gradient's first
 * parsed color and falls back to the skin's first ramp color.
 */
function swatchChipColor(skin: NeonSkinDef): string {
  const fallback = skin.c[0] ?? '#4ade80';
  const sw = typeof skin.swatch === 'string' ? skin.swatch : '';
  if (sw.startsWith('#')) return sw;
  const match = sw.match(/#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})/g);
  return match?.[0] ?? fallback;
}

export function NeonSkinCard({
  skin,
  active,
  busy,
  cost = 0,
  owned = true,
  onPress,
}: {
  skin: NeonSkinDef;
  active: boolean;
  /** Equip request in flight (native guard — web has no busy state here). */
  busy?: boolean;
  /** Chip price (NEON_ECONOMY); 0 = free. */
  cost?: number;
  /** Whether the player already owns this neon skin (free skins are owned). */
  owned?: boolean;
  onPress: () => void;
}) {
  const styles = useStyles(makeStyles);
  // LAZY PREVIEW: viewport gate — the 80px preview box is measured against
  // the window every 300ms; the preview loop skips every frame while
  // off-screen (preview-visibility.ts, web IntersectionObserver parity).
  const hostRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const visEntry = useMemo(() => trackPreviewVisibility(hostRef), []);
  useEffect(() => () => visEntry.unregister(), [visEntry]);

  // Web tagLabel (cosmetics-cards.tsx:124-130) — exact priority chain.
  const tagLabel = skin.face
    ? 'Character'
    : skin.cat
      ? skin.cat
      : skin.anim || (Array.isArray(skin.fx) && skin.fx.length > 0)
        ? 'Animated'
        : 'Neon';
  const swatch = swatchChipColor(skin);

  return (
    <Pressable
      style={({ pressed }) => [
        styles.card,
        active && styles.cardActive,
        pressed && styles.pressed,
      ]}
      onPress={onPress}
      disabled={busy === true || active}
    >
      {/* Active badge (top-right) — web cosmetics-cards.tsx:149 */}
      {active ? (
        <View style={styles.activeBadge} pointerEvents="none">
          <CheckIcon size={8} color={C.goldBright} />
          <Text style={styles.activeBadgeText}>Active</Text>
        </View>
      ) : (
        // Category tag chip (top-left) — web cosmetics-cards.tsx:150-154.
        // Web renders the label under a CSS `uppercase` class.
        <View style={styles.tagBadge} pointerEvents="none">
          <Text style={styles.tagBadgeText}>{tagLabel.toUpperCase()}</Text>
        </View>
      )}

      {/* Live neon preview (web GameSnakePreview skinId w320 h80 seg20
          speed1.2 scale0.8 economy) — the neon pipeline draws the economy
          background itself, exactly like the web card canvas. */}
      <View ref={hostRef} style={styles.previewBox}>
        <View style={[styles.previewCanvasWrap, { height: 80 }]}>
          <ShopSnakePreview
            colors={skin.c}
            seed={skin.id}
            segments={20}
            speed={1.2}
            scale={0.8}
            economy={true}
            visEntry={visEntry.handle}
          />
        </View>
      </View>

      {/* Name row — swatch dot + name (web cosmetics-cards.tsx:169-177) */}
      <View style={styles.nameRow}>
        <View style={[styles.swatchDot, { backgroundColor: swatch }]} />
        <Text style={styles.cardName} numberOfLines={1}>
          {skin.name}
        </Text>
      </View>

      <Text style={styles.cardDesc}>Neon Serpents Collection</Text>

      {/* Button visuals only — the outer Pressable owns the tap (web
          pointer-events-none button inside the clickable card). */}
      <View style={styles.cardBtnWrap} pointerEvents="none">
        {active ? (
          <View style={[styles.cardBtnBox, styles.cardBtnEquipped]}>
            <Text style={styles.cardBtnTextEquipped}>EQUIPPED</Text>
          </View>
        ) : !owned && cost > 0 ? (
          <View style={[styles.cardBtnBox, styles.cardBtnIdle]}>
            <Text style={styles.cardBtnTextIdle}>
              {busy ? '…' : `UNLOCK (${cost.toLocaleString()})`}
            </Text>
          </View>
        ) : (
          <View style={[styles.cardBtnBox, styles.cardBtnIdle]}>
            <Text style={styles.cardBtnTextIdle}>{busy ? '…' : 'EQUIP SKIN'}</Text>
          </View>
        )}
      </View>
    </Pressable>
  );
}

function makeStyles() {
  const light = getThemeMode() === 'light';
  return StyleSheet.create({
    pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
    // Web card: p-3 rounded-2xl bg-slate-950 border-slate-800 (relative)
    card: {
      alignSelf: 'stretch',
      backgroundColor: light ? C.lIvory : C.slate950,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: light ? C.lAmberBc : C.slate800,
      padding: 12,
      alignItems: 'center',
      position: 'relative',
    },
    // Web active: border-gold shadow-lg(gold-dark/60) ring-1(gold/25) -translate-y-0.5
    cardActive: {
      borderColor: light ? '#FCD34D' : C.gold,
      transform: [{ translateY: -2 }],
      boxShadow: '0 10px 15px -3px rgba(119,89,13,0.6), 0 0 0 1px rgba(165,129,0,0.25)',
    },
    // Web ActiveBadge (gold accent): bg-gold/15 text-gold-bright border-gold/30
    activeBadge: {
      position: 'absolute',
      top: 6,
      right: 6,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: 999,
      borderWidth: 1,
      backgroundColor: light ? '#FEF3C7' : 'rgba(165, 129, 0, 0.15)',
      borderColor: light ? '#FCD34D' : 'rgba(165, 129, 0, 0.3)',
      zIndex: 10,
    },
    activeBadgeText: {
      color: light ? '#92400E' : C.goldBright,
      fontSize: 11,
      lineHeight: 11,
      fontWeight: '700',
      letterSpacing: 0.5,
    },
    // Web tag chip: bg-cyan-500/15 text-cyan-300 border-cyan-500/30 text-[10px]
    tagBadge: {
      position: 'absolute',
      top: 6,
      left: 6,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 999,
      borderWidth: 1,
      backgroundColor: 'rgba(6, 182, 212, 0.15)',
      borderColor: 'rgba(6, 182, 212, 0.3)',
      zIndex: 10,
    },
    tagBadgeText: {
      color: C.cyan300,
      fontSize: 10,
      lineHeight: 10,
      fontWeight: '700',
      letterSpacing: 0.5,
    },
    // Web preview box: h-[80px] bg-slate-900/45 rounded-xl border-slate-800/40 mb-2.5
    previewBox: {
      alignSelf: 'stretch',
      height: 80,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: light ? C.lAmberBc : 'rgba(40,40,46,0.4)',
      backgroundColor: light ? C.lWhite : 'rgba(24,22,32,0.45)',
      overflow: 'hidden',
      marginBottom: 10,
    },
    // Canvas fills the padding box horizontally, full box height (web canvas
    // crops under the border — LivePreviewBox wrap parity).
    previewCanvasWrap: { position: 'absolute', top: 0, left: 0, right: 0 },
    // Web name row: flex items-center gap-1.5 mb-0.5 justify-center
    nameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      alignSelf: 'stretch',
      marginBottom: 2,
    },
    // Web swatch dot: w-2.5 h-2.5 rounded-full border border-white/20
    swatchDot: {
      width: 10,
      height: 10,
      borderRadius: 5,
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.2)',
      flexShrink: 0,
    },
    cardName: {
      color: light ? C.lInk : '#FFFFFF',
      fontSize: 11,
      lineHeight: 13.75,
      letterSpacing: -0.275,
      fontWeight: '700',
      textAlign: 'center',
      flexShrink: 1,
    },
    // Web: text-[11px] text-slate-500 text-center leading-snug mb-2.5 px-1
    cardDesc: {
      color: light ? C.lInk2 : C.slate500,
      fontSize: 11,
      lineHeight: 15.125,
      fontWeight: light ? '700' : '400',
      textAlign: 'center',
      paddingHorizontal: 4,
      marginTop: 2,
      marginBottom: 10,
    },
    cardBtnWrap: { alignSelf: 'stretch' },
    cardBtnBox: {
      alignSelf: 'stretch',
      paddingVertical: 6,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      flexDirection: 'row',
      gap: 4,
    },
    // Web equipped button: bg-bronze-dark/40 text-gold-bright border-gold/20
    cardBtnEquipped: {
      backgroundColor: light ? '#FEF3C7' : 'rgba(57,40,17,0.4)',
      borderColor: light ? '#FCD34D' : 'rgba(164,128,4,0.2)',
      borderWidth: 1,
    },
    cardBtnTextEquipped: {
      color: light ? '#92400E' : C.goldBright,
      fontSize: 11,
      lineHeight: 16.5,
      fontWeight: '700',
    },
    // Web idle button: bg-slate-900 text-slate-300
    cardBtnIdle: { backgroundColor: light ? C.lWhite : C.slate900 },
    cardBtnTextIdle: {
      color: light ? C.lInk2 : C.slate300,
      fontSize: 11,
      lineHeight: 16.5,
      fontWeight: '700',
    },
  });
}
