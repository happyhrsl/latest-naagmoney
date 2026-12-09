// ============================================================================
// BootLoading.tsx — session-boot loading screen (web (home)/page.tsx:609-621)
// ============================================================================
// Web renders a brown vertical gradient + /login-logo-transparent-sm.webp at
// h-16 (64px) with a gold drop-shadow + a spinning loader + "Loading…" while
// the session bootstraps. Native shows the exact same screen for both boot
// gates (App.tsx auth-loading + HomeScreen player-profile fetch).

import React from 'react';
import { View, Image, ActivityIndicator, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from '@/components/AppText';
import { sansFamily } from '@/lib/fonts';

// Web gradient (page.tsx:611): 180deg, #1a0f00 0% → #2a1a05 20% → #3d2710 40%
// → #2a1a05 60% → #1a0f00 80% → #0f0700 100%.
const GRADIENT_STOPS = ['#1a0f00', '#2a1a05', '#3d2710', '#2a1a05', '#1a0f00', '#0f0700'] as const;
const GRADIENT_LOCATIONS = [0, 0.2, 0.4, 0.6, 0.8, 1] as const;

// /login-logo-transparent-sm.webp is 480×320 — rendered h-16 w-auto (64×96).
const BOOT_LOGO_ASPECT = 480 / 320;

// Web auth-gate.tsx:126-132 — the session-boot skeleton label is
// "Loading arena…" (the generic "Loading…" default was a parity gap).
export function BootLoading({ label = 'Loading arena…' }: { label?: string }) {
  return (
    <LinearGradient
      colors={GRADIENT_STOPS}
      locations={GRADIENT_LOCATIONS}
      style={styles.fill}
    >
      <Image
        source={require('../../assets/login-logo-transparent-sm.webp')}
        style={styles.logo}
        resizeMode="contain"
        accessibilityLabel="NaagMoney"
      />
      <View style={styles.row}>
        <ActivityIndicator size="small" color="#FACC15" />
        <Text style={styles.label}>{label}</Text>
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  // h-16 md:h-24 w-auto object-contain mb-6 + gold drop-shadow (30px glow).
  logo: {
    height: 64,
    aspectRatio: BOOT_LOGO_ASPECT,
    resizeMode: 'contain',
    marginBottom: 24,
    shadowColor: '#FFD24A',
    shadowOpacity: 0.5,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 0 },
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // Loader2 w-5 h-5 text-yellow-400 + text-sm text-amber-200
  label: { color: '#FDE68A', fontSize: 14, fontFamily: sansFamily('400') },
});

export default BootLoading;
