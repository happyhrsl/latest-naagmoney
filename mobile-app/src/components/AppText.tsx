// ============================================================================
// AppText.tsx — Geist-default Text (U1: the web sets Geist Sans as the global
// body typeface via next/font; RN has no CSS cascade, so every <Text> goes
// through this wrapper which injects the loaded Geist family as the FIRST
// style entry — any per-style fontFamily (e.g. Geist Mono HUD labels) still
// wins because later entries override earlier ones).
// ============================================================================

import React from 'react';
import { StyleSheet, Text as RNText, type TextProps, type TextStyle } from 'react-native';
import { sansFamily } from '@/lib/fonts';

export function Text({ style, ...rest }: TextProps) {
  const flat = StyleSheet.flatten(style) as TextStyle | undefined;
  // Per-style fontFamily override (mono HUD labels, inputs, …) always wins.
  if (flat && flat.fontFamily) {
    return <RNText style={style} {...rest} />;
  }
  // Resolve the Geist cut from the flattened fontWeight (keeps the web's
  // exact weights — 400/500/600/700 — without touching any style values).
  const family = sansFamily(flat?.fontWeight ?? null);
  return <RNText style={[{ fontFamily: family }, style]} {...rest} />;
}

export default Text;
