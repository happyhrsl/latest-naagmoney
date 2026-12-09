// ============================================================================
// BonusTab.tsx — native port of web rewards/bonus-tab.tsx
// ============================================================================
// Promotional Codes card: POST /api/player/promo-reward { code } → { reward }.
// Codes are distributed through official channels only — deliberately NOT
// printed in the UI (same policy as the web). Chips-ads are retired on the web;
// only promo codes remain in this tab.
//
// CLAIMS AUDIT 2026-11-25 (live 390×844): Gift icon 16 amber-400 (replaces the
// 🎁 emoji), input h-30 radius-10 mono, Redeem CTA radius 10 pv-6 ph-12 h-28.5,
// redeem feedback via the sonner-parity toast (web notify parity).

import React, { useState } from 'react';
import { View, TextInput, StyleSheet } from 'react-native';
import { Text } from '@/components/AppText';
import { apiJson } from '@/lib/api';
import { theme, GradientCTA, toast, getThemeMode, useStyles } from '@/components/ui';
import { monoFamily } from '@/lib/fonts';
import { fmtChipsIndian } from '@/lib/format-chips';
import { haptic } from '@/lib/haptics';
import { playSfx } from '@/lib/audio';
import { useAuth } from '@/state/AuthProvider';
import { GiftIcon } from '@/lib/icons';

export function BonusTab() {
  const styles = useStyles(makeStyles);
  const { refresh } = useAuth();
  const [promoCode, setPromoCode] = useState('');
  const [promoBusy, setPromoBusy] = useState(false);

  const handlePromo = async () => {
    const code = promoCode.trim().toUpperCase();
    if (!code || promoBusy) return;
    setPromoBusy(true);
    playSfx('click');
    try {
      const res = await apiJson<Record<string, unknown>>('/api/player/promo-reward', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
      haptic('cash');
      playSfx('cash');
      const reward = typeof res['reward'] === 'number' ? res['reward'] : Number(res['reward']) || 0;
      // web parity: notify(`Promo Code redeemed: …`, 'success') → sonner toast
      toast.success(`Promo Code redeemed: +${fmtChipsIndian(Math.floor(reward))} CHIPS credited!`);
      setPromoCode('');
      void refresh();
    } catch (e) {
      // Server rejections carry the web's exact copy via ApiError.message
      // ('Invalid or expired promo code.', 'You already redeemed this promo
      // code.', 'Promo code is required.'); network failures map to the web's
      // catch copy.
      const m = (e as Error).message ?? '';
      if (m.startsWith('Request failed')) toast.error('Invalid or expired promo code.');
      else if (m.includes('Network request failed')) toast.error('Network error redeeming promo code.');
      else toast.error(m || 'Invalid or expired promo code.');
    } finally {
      setPromoBusy(false);
    }
  };

  return (
    <View style={{ gap: 10 }}>
      <View style={styles.card}>
        <View style={styles.titleRow}>
          {/* web: Gift w-4 h-4 text-amber-400 */}
          <GiftIcon size={16} color="#FBBF24" />
          <Text style={styles.titleText}>Promotional Codes</Text>
        </View>
        <Text style={styles.bodyText}>
          Got a promo code from an official NaagMoney event or creator? Redeem it here for instant bonus
          chips. Codes are limited-time — follow our official channels for drops.
        </Text>
        <View style={styles.inputRow}>
          <TextInput
            style={styles.input}
            value={promoCode}
            onChangeText={setPromoCode}
            placeholder="Enter Code"
            placeholderTextColor={theme.mutedForeground}
            autoCapitalize="characters"
            autoCorrect={false}
            editable={!promoBusy}
            onSubmitEditing={() => void handlePromo()}
          />
          <GradientCTA
            label={promoBusy ? '…' : 'Redeem'}
            onPress={() => void handlePromo()}
            disabled={promoBusy || !promoCode.trim()}
            colors={['#F59E0B', '#F59E0B'] // bg-amber-500 NOT remapped in light (live probe)
            }
            textColor={getThemeMode() === 'light' ? '#0F172A' : '#020617'}
            radius={10}
            fontSize={11}
            fontWeight="700"
            style={[styles.redeemBtn, promoBusy && styles.redeemBusy]}
          />
        </View>
      </View>
    </View>
  );
}

function makeStyles() {
  return StyleSheet.create({
  // web: p-2.5 rounded-2xl border-slate-800 bg-slate-950/60
  card: {
    backgroundColor: getThemeMode() === 'light' ? '#FEF8EE' : 'rgba(2,6,23,0.6)',
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 16,
    padding: 10,
    gap: 8,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  titleText: { color: theme.foreground, fontSize: 12, lineHeight: 16, fontWeight: '700' },
  // web body: text-[11px] text-slate-400 mb-3 (gap 8 + mb 4 = 12 before the input row)
  bodyText: { color: theme.mutedForeground, fontSize: 11, lineHeight: 16.5, marginBottom: 4, fontWeight: getThemeMode() === 'light' ? '700' : '400' },
  inputRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  // web input: bg-slate-950 border-slate-800 rounded-lg px-2.5 py-1.5 text-[11px] mono uppercase (h 30.5)
  input: {
    flex: 1,
    backgroundColor: theme.cardAlt,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 30,
    color: theme.foreground,
    fontSize: 11,
    fontFamily: monoFamily('400'),
    textTransform: 'uppercase',
  },
  // web Redeem: px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 (h 28.5)
  redeemBtn: {
    minHeight: 28.5, // web: py-6 + lh 16.5 = 28.5 (claims audit 2026-11-25)
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderWidth: 0,
  },
  // web disabled:opacity-50
  redeemBusy: { opacity: 0.5 },
  });
}

export default BonusTab;
