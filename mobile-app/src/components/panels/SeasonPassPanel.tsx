// ============================================================================
// SeasonPassPanel.tsx — Cyber Pass (Season 1 · Genesis): 20-tier reward track,
// elite unlock, free/elite claims + per-track claim-all, daily XP-cap meter.
// ============================================================================
// Native port of venom-arena-client panels/season-pass.tsx (the live web panel
// is the spec for structure, copy and tier rendering). Server routes are the
// spec for request/response shapes:
//   POST /api/season-pass/claim        body { tier, track: 'free' | 'elite' }
//   POST /api/season-pass/claim-all    body { track: 'free' | 'elite' }
//   POST /api/season-pass/unlock-elite no body
// Tier model = PASS_TIER_XP cumulative thresholds (20 tiers) with rewards from
// PASS_FREE/ELITE_COSMETICS + PASS_FREE/ELITE_CHIP_REWARDS in
// @/lib/game-config (identical copies to the server).
//
// Season-pass web-exact audit (2026-11-25, live DOM @390x844, dark AND light):
// the panel root is a FULL-BLEED card on the web (x=0, w=390, p-10px,
// rounded-2xl border-slate-800/80 bg-slate-900/60 shadow-md) — HomeScreen
// mounts it with panelContentFullBleed and the root View below draws the card
// chrome itself. All colors below are canvas-sampled from the live PWA
// (Tailwind v4 oklch palette ≠ classic hex): slate-800 #1D293D, slate-700
// #314158, slate-900 #0F172B, slate-950 #020618, slate-600 #45556C,
// slate-500 #62748E, slate-400 #90A1B9, slate-300 #CAD5E2, slate-200
// #E2E8F0, emerald-400 #00D492, emerald-300 #5EE9B5, amber-400 #FFB900,
// amber-300 #FFD230, amber-500 #FE9A00, pink-400 #FB64B6, rose/red-400
// #FF637E/#FF6467, gold #A58100, bronze #5E4420, bronze-dark #382915,
// info #47576D, primary-foreground #050506. Web line boxes come from the v4
// text-* scales (text-xs → 1.3333×fs, text-[11px] inherits body 1.5 → 16.5px)
// and are reproduced with explicit lineHeight values per style.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from '@/components/AppText';
import { apiJson } from '@/lib/api';
import {
  ELITE_PASS_COST,
  PASS_DAILY_XP_CAP,
  PASS_ELITE_CHIP_REWARDS,
  PASS_ELITE_COSMETICS,
  PASS_FREE_CHIP_REWARDS,
  PASS_FREE_COSMETICS,
  PASS_SEASON_NAME,
  PASS_SEASON_NUMBER,
  PASS_TIER_XP,
} from '@/lib/game-config';
import { GlowBlob, GradientCTA, Loading, MicroLabel, theme, toast, useStyles, getThemeMode } from '@/components/ui';
import { AwardIcon, CoinsIcon, CrownIcon, LockIcon, SparklesIcon, TrophyIcon, ZapIcon } from '@/lib/icons';
import { monoFamily } from '@/lib/fonts';
import { fmtChipsIndian } from '@/lib/format-chips';
import { useAuth } from '@/state/AuthProvider';
import { haptic } from '@/lib/haptics';
import { playSfx } from '@/lib/audio';

type Track = 'free' | 'elite';

interface ClaimCosmetic {
  id: string;
  name: string;
  type: string;
  emoji?: string;
}

interface ClaimResponse {
  cosmetic?: ClaimCosmetic | null;
  chipReward?: number;
}

interface ClaimAllResponse {
  claimed?: number[];
  chipsClaimed?: number;
}

const PASS_TIERS = PASS_TIER_XP.length; // 20 — server rejects tier > 20

/** Map a failed apiJson call to the web panel's toast copy. */
function requestError(e: unknown, fallback: string): string {
  const msg = (e as Error).message ?? '';
  if (msg.length === 0 || msg.includes('Network request failed')) return 'Network error. Try again.';
  return msg.startsWith('Request failed (') ? fallback : msg;
}

export function SeasonPassPanel() {
  const styles = useStyles(makeStyles);
  const { player, refresh } = useAuth();

  const [claiming, setClaiming] = useState<number | null>(null);
  const [claimingAll, setClaimingAll] = useState<Track | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const aliveRef = useRef(true);
  useEffect(() => () => { aliveRef.current = false; }, []);

  const hasElite = player?.hasElitePass ?? false;
  const passXp = typeof player?.passXp === 'number' ? player.passXp : 0;
  const bankedChips = player?.bankedChips ?? 0;

  const claimedFreeSet = useMemo(() => new Set(player?.passClaimedFree ?? []), [player?.passClaimedFree]);
  const claimedEliteSet = useMemo(() => new Set(player?.passClaimedElite ?? []), [player?.passClaimedElite]);

  // Daily cap is stored per UTC day (passXpDate). If the stored day is NOT
  // today, the counter is stale — the player hasn't earned Pass XP today, so
  // treat it as 0 instead of showing a false "Daily Cap Reached" until their
  // next match resets the field server-side. (Port of the web panel's logic.)
  const utcTodayStr = new Date().toISOString().slice(0, 10);
  const passXpToday = player?.passXpDate === utcTodayStr ? (player?.passXpToday ?? 0) : 0;

  // Current pass tier from passXp (highest PASS_TIER_XP threshold reached).
  const currentTier = useMemo(() => {
    for (let i = PASS_TIER_XP.length - 1; i >= 0; i--) {
      if (passXp >= PASS_TIER_XP[i]) return i + 1;
    }
    return 0;
  }, [passXp]);

  // XP progress toward the next tier (web-identical derivation).
  const currentTierXp = currentTier > 0 ? PASS_TIER_XP[currentTier - 1] : 0;
  const nextTierXp = currentTier < PASS_TIERS ? PASS_TIER_XP[currentTier] : PASS_TIER_XP[PASS_TIERS - 1];
  const xpInThisTier = passXp - currentTierXp;
  const xpNeeded = nextTierXp - currentTierXp;
  const xpPct = currentTier >= PASS_TIERS ? 100 : xpNeeded > 0 ? Math.min(100, Math.round((xpInThisTier / xpNeeded) * 100)) : 0;

  // Daily cap meter.
  const dailyRemaining = Math.max(0, PASS_DAILY_XP_CAP - passXpToday);
  const dailyPct = Math.min(100, Math.round((passXpToday / PASS_DAILY_XP_CAP) * 100));
  const isCapped = dailyRemaining <= 0;

  // Unclaimed counters (a tier counts when it has a cosmetic OR a chip reward).
  const unclaimedFree = useMemo(() => {
    let c = 0;
    for (let i = 0; i < PASS_TIERS; i++) {
      const tier = i + 1;
      if (passXp >= PASS_TIER_XP[i] && !claimedFreeSet.has(tier) && (PASS_FREE_COSMETICS[i] || PASS_FREE_CHIP_REWARDS[i] > 0)) c++;
    }
    return c;
  }, [passXp, claimedFreeSet]);

  const unclaimedElite = useMemo(() => {
    if (!hasElite) return 0;
    let c = 0;
    for (let i = 0; i < PASS_TIERS; i++) {
      const tier = i + 1;
      if (passXp >= PASS_TIER_XP[i] && !claimedEliteSet.has(tier) && (PASS_ELITE_COSMETICS[i] || PASS_ELITE_CHIP_REWARDS[i] > 0)) c++;
    }
    return c;
  }, [passXp, hasElite, claimedEliteSet]);

  if (!player) return <Loading label="LOADING SEASON PASS…" />;

  // ── POST /api/season-pass/claim { tier, track } ──
  const claim = async (tier: number, track: Track) => {
    if (claiming !== null || claimingAll !== null) return;
    setClaiming(tier);
    playSfx('click');
    haptic('tickOn');
    try {
      const data = await apiJson<ClaimResponse>('/api/season-pass/claim', {
        method: 'POST',
        body: JSON.stringify({ tier, track }),
      });
      const cosmetic = data.cosmetic ?? null;
      const chips = data.chipReward ?? 0;
      const parts: string[] = [];
      if (cosmetic) parts.push(`${cosmetic.emoji ?? ''} ${cosmetic.name}`);
      if (chips > 0) parts.push(`+${chips.toLocaleString()}c`);
      // sonner parity — the web fires this copy via toast()
      toast.success(`Claimed: ${parts.join(' + ')} — ${cosmetic ? 'equip it in Shop & Lab!' : 'chips banked!'}`);
      haptic('cash');
      playSfx('cash');
      await refresh();
    } catch (e) {
      toast.error(requestError(e, 'Failed to claim.'));
    } finally {
      if (aliveRef.current) setClaiming(null);
    }
  };

  // ── POST /api/season-pass/claim-all { track } — per-track, body required ──
  const claimAll = async (track: Track) => {
    if (claimingAll !== null || claiming !== null) return;
    setClaimingAll(track);
    playSfx('click');
    haptic('tickOn');
    try {
      const data = await apiJson<ClaimAllResponse>('/api/season-pass/claim-all', {
        method: 'POST',
        body: JSON.stringify({ track }),
      });
      const count = Array.isArray(data.claimed) ? data.claimed.length : 0;
      const chips = data.chipsClaimed ?? 0;
      const chipNote = chips > 0 ? ` (+${chips.toLocaleString()}c)` : '';
      toast.success(`Claimed ${count} reward${count !== 1 ? 's' : ''}${chipNote} — check Shop & Lab!`);
      haptic('cash');
      playSfx('cash');
      await refresh();
    } catch (e) {
      toast.error(requestError(e, 'Failed to claim.'));
    } finally {
      if (aliveRef.current) setClaimingAll(null);
    }
  };

  // ── POST /api/season-pass/unlock-elite (no body) ──
  const unlockElite = async () => {
    if (hasElite || unlocking) return;
    setUnlocking(true);
    playSfx('click');
    haptic('tickOn');
    try {
      await apiJson<Record<string, unknown>>('/api/season-pass/unlock-elite', { method: 'POST' });
      toast.success('Elite Cyber Pass UNLOCKED! Claim your premium rewards now. 👑');
      haptic('cash');
      playSfx('cash');
      await refresh();
    } catch (e) {
      toast.error(requestError(e, 'Failed to unlock.'));
    } finally {
      if (aliveRef.current) setUnlocking(false);
    }
  };

  return (
    <View style={styles.root}>
      {/* STN-10 decor: bg-gold/10 blob, -top-12 -right-12 w-64 h-64 (256px) */}
      <GlowBlob color={styles.glowColor} size={256} style={{ top: -48, right: -48 }} />

      {/* SEASON BANNER — ONE card (web): pills row · Cyber Pass heading ·
          sub-copy · nested elite card, on a bronze-dark→slate-900→emerald-950
          gradient (canvas-sampled stops #382915 / #0F172B / #002C22) */}
      <View style={styles.seasonBanner}>
        <LinearGradient
          colors={styles.bannerGradientColors}
          start={styles.gradientStart}
          end={styles.gradientEnd}
          style={styles.gradientUnderlay}
        />
        <View style={styles.bannerBody}>
          {/* web: pills row · heading · desc live in a space-y-2 (8px) sub-column;
              the banner's gap-2.5 (10px) separates it from the elite card */}
          <View style={styles.bannerLeft}>
          <View style={styles.bannerRow}>
            <View style={styles.seasonPill}>
              <Text style={styles.seasonPillText}>
                Season {PASS_SEASON_NUMBER} · {PASS_SEASON_NAME}
              </Text>
            </View>
            <View style={styles.tierCountRow}>
              <TrophyIcon size={12} color={styles.tierCountIconColor} />
              <Text style={styles.tierCount}>
                {currentTier}/{PASS_TIERS} Tiers
              </Text>
            </View>
            <Text style={styles.dailyStatus}>
              {isCapped ? 'Daily Cap Reached' : `${dailyRemaining.toLocaleString()} XP left today`}
            </Text>
          </View>
          <View style={styles.bannerHeadingRow}>
            <AwardIcon size={16} color={styles.bannerHeadingIconColor} />
            <Text style={styles.bannerHeading}>Cyber Pass</Text>
          </View>
          <Text style={styles.bannerDesc}>
            Play matches to earn Pass XP. Unlock cosmetics and chip rewards at each tier.{' '}
            {isCapped
              ? 'Daily cap reached — come back tomorrow!'
              : `Earn 50% of match XP as Pass XP (max ${PASS_DAILY_XP_CAP.toLocaleString()}/day).`}
          </Text>
          </View>

          {/* ELITE PASS CARD (nested inside the banner like the web) */}
          <View style={styles.eliteCard}>
            <View style={styles.splitRow}>
              <View style={styles.passStatusRow}>
                <SparklesIcon size={16} color={styles.sparklesColor} />
                <Text style={styles.passStatusLabel}>Pass Status</Text>
              </View>
              {hasElite ? (
                <Text style={styles.eliteActiveText}>👑 ELITE ACTIVE</Text>
              ) : (
                <Text style={styles.freePassText}>FREE PASS</Text>
              )}
            </View>
            {!hasElite ? (
              <View style={{ gap: 6 }}>
                <GradientCTA
                  label={unlocking ? 'Unlocking...' : `Unlock Elite (${fmtChipsIndian(ELITE_PASS_COST)}c)`}
                  disabled={unlocking || bankedChips < ELITE_PASS_COST}
                  busy={unlocking}
                  onPress={() => void unlockElite()}
                  colors={styles.unlockCtaColors}
                  textColor={styles.unlockCtaTextColor}
                  fontWeight={styles.unlockCtaWeight}
                  fontSize={12}
                  lineHeight={16}
                  radius={10}
                  disabledOpacity={0.5}
                  style={styles.unlockCta}
                  icon={<CrownIcon size={14} color={styles.unlockCtaIconColor} />}
                />
                {bankedChips < ELITE_PASS_COST ? (
                  <Text style={styles.needChips}>
                    Need {fmtChipsIndian(ELITE_PASS_COST - bankedChips)} more banked chips
                  </Text>
                ) : null}
              </View>
            ) : (
              <Text style={styles.eliteNote}>Premium rewards unlocked — claim them below</Text>
            )}
          </View>
        </View>
      </View>

      {/* PASS XP BAR (web: slate-950 card, tier → next meter + daily-cap mini meter) */}
      <View style={styles.xpPanel}>
        <View style={styles.splitRow}>
          <View style={styles.tierLabelRow}>
            {/* SP1 (web :242): Zap = text-pink-600 dark:text-pink-400 (#FB64B6) */}
            <ZapIcon size={16} color={styles.zapColor} />
            <Text style={styles.tierNow}>
              Tier {currentTier}{currentTier < PASS_TIERS ? ` → ${currentTier + 1}` : ''}
            </Text>
          </View>
          <Text style={styles.tierXp}>
            {currentTier >= PASS_TIERS ? 'MAX' : `${passXp.toLocaleString()} / ${nextTierXp.toLocaleString()} XP`}
          </Text>
        </View>
        <View style={styles.xpTrack}>
          <View style={[styles.xpFill, { width: `${xpPct}%` }]}>
            {/* gold→bronze fill (web: from-gold to-bronze = #A58100 → #5E4420) */}
            <LinearGradient
              colors={styles.xpGradientColors}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={styles.gradientUnderlay}
            />
          </View>
        </View>
        <View style={styles.splitRow}>
          <Text style={styles.metaText}>
            {currentTier >= PASS_TIERS
              ? 'All tiers unlocked!'
              : `${Math.max(0, nextTierXp - passXp).toLocaleString()} XP to next tier`}
          </Text>
          <Text style={[styles.metaText, isCapped ? styles.metaCapped : null]}>
            Today: {passXpToday.toLocaleString()}/{PASS_DAILY_XP_CAP.toLocaleString()}
            {isCapped ? ' (capped)' : ''}
          </Text>
        </View>
        <View style={styles.dailyTrack}>
          <View
            style={[
              styles.dailyFill,
              { width: `${dailyPct}%` },
              isCapped ? styles.dailyFillCapped : styles.dailyFillOk,
            ]}
          />
        </View>
      </View>

      {/* UNCLAIMED NOTIFICATION (web: counters + per-track Claim All) */}
      {unclaimedFree > 0 || unclaimedElite > 0 ? (
        <View style={styles.unclaimedPanel}>
          <Text style={styles.unclaimedText}>
            {[
              unclaimedFree > 0
                ? `${unclaimedFree} free reward${unclaimedFree > 1 ? 's' : ''} available!`
                : '',
              unclaimedElite > 0
                ? `${unclaimedElite} elite reward${unclaimedElite > 1 ? 's' : ''} available!`
                : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
          <View style={styles.claimAllRow}>
            {/* SP4 (web :278-299): each Claim All button renders ONLY when its
                track has ≥1 unclaimed reward (conditional render, not disabled). */}
            {unclaimedFree > 0 ? (
              <Pressable
                onPress={() => void claimAll('free')}
                disabled={claimingAll !== null}
                style={({ pressed }) => [
                  styles.claimAllBtn,
                  styles.claimAllFree,
                  claimingAll !== null && styles.btnDisabled,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.claimAllFreeText}>
                  {claimingAll === 'free' ? 'Claiming…' : 'Claim All Free'}
                </Text>
              </Pressable>
            ) : null}
            {unclaimedElite > 0 ? (
              <Pressable
                onPress={() => void claimAll('elite')}
                disabled={claimingAll !== null}
                style={({ pressed }) => [
                  styles.claimAllBtn,
                  styles.claimAllElite,
                  claimingAll !== null && styles.btnDisabled,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.claimAllEliteText}>
                  {claimingAll === 'elite' ? 'Claiming…' : 'Claim All Elite'}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* REWARD TIERS GRID — web has NO card around it (bare section on the
          panel bg): heading + pr-1 grid of 20 tier cards */}
      <View>
        <View style={styles.trackHeading}>
          <TrophyIcon size={16} color={styles.trackTrophyColor} />
          <MicroLabel style={styles.trackHeadingLabel}>Reward Track ({PASS_TIERS} Tiers)</MicroLabel>
        </View>
        <View style={styles.tierGrid}>
          {PASS_FREE_COSMETICS.map((freeCosmetic, i) => {
            const tier = i + 1;
            const eliteCosmetic = PASS_ELITE_COSMETICS[i];
            const requiredXp = PASS_TIER_XP[i];
            const freeChips = PASS_FREE_CHIP_REWARDS[i];
            const eliteChips = PASS_ELITE_CHIP_REWARDS[i];
            const isUnlocked = passXp >= requiredXp;
            const isFreeClaimed = claimedFreeSet.has(tier);
            const isEliteClaimed = claimedEliteSet.has(tier);
            const isClaimingThis = claiming === tier;

            return (
              <View key={tier} style={[styles.tierCard, !isUnlocked && styles.tierCardLocked]}>
                {/* TIER HEADER */}
                <View style={styles.tierHead}>
                  <Text style={styles.tierHeadLabel}>TIER {tier}</Text>
                  <Text style={styles.tierHeadXp}>{isUnlocked ? '✓' : `${requiredXp.toLocaleString()} XP`}</Text>
                </View>

                {/* FREE + ELITE side by side */}
                <View style={styles.trackRow}>
                  {/* FREE TRACK */}
                  <View style={styles.trackCol}>
                    <View style={styles.trackHead}>
                      <View style={styles.trackLabelRow}>
                        <CoinsIcon size={12} color={styles.trackFreeLabelColor} />
                        <Text style={styles.trackFreeLabel}>FREE</Text>
                      </View>
                      {isFreeClaimed ? <Text style={styles.ownedMark}>✓ OWNED</Text> : null}
                    </View>
                    {/* web: flex items-center gap-1.5 — emoji + name are two
                        spans with a 6px gap (NOT a literal space char) */}
                    <View style={styles.rewardNameRow}>
                      <Text style={styles.rewardEmojiFree}>{freeCosmetic?.emoji ?? '💰'}</Text>
                      <Text numberOfLines={2} style={styles.rewardNameFree}>
                        {freeCosmetic?.name ?? (freeChips > 0 ? `${freeChips.toLocaleString()} Chips` : '—')}
                      </Text>
                    </View>
                    <Text style={styles.rewardSub}>
                      {freeCosmetic && freeChips > 0
                        ? `skin + ${freeChips.toLocaleString()}c bonus`
                        : freeChips > 0
                          ? 'chips'
                          : freeCosmetic?.type ?? ''}
                    </Text>
                    <Pressable
                      onPress={() => void claim(tier, 'free')}
                      disabled={!isUnlocked || isFreeClaimed || isClaimingThis}
                      style={({ pressed }) => [
                        styles.claimBtn,
                        isFreeClaimed ? styles.btnOwned : isUnlocked ? styles.btnFree : styles.btnLocked,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text
                        style={[
                          styles.claimBtnText,
                          isFreeClaimed
                            ? styles.btnOwnedText
                            : isUnlocked
                              ? styles.btnFreeText
                              : styles.btnLockedText,
                        ]}
                      >
                        {isClaimingThis && !isFreeClaimed
                          ? '…'
                          : isFreeClaimed
                            ? 'Owned'
                            : isUnlocked
                              ? 'Claim'
                              : `Need ${requiredXp.toLocaleString()} XP`}
                      </Text>
                    </Pressable>
                  </View>

                  {/* ELITE TRACK */}
                  <View style={[styles.trackCol, hasElite ? styles.trackColElite : styles.trackColEliteLocked]}>
                    <View style={styles.trackHead}>
                      <View style={styles.trackLabelRow}>
                        <CrownIcon size={12} color={styles.trackEliteLabelColor} />
                        <Text style={styles.trackEliteLabel}>ELITE</Text>
                      </View>
                      {isEliteClaimed ? <Text style={styles.ownedMark}>✓ OWNED</Text> : null}
                    </View>
                    <View style={styles.rewardNameRow}>
                      <Text style={styles.rewardEmojiElite}>{eliteCosmetic?.emoji ?? '💰'}</Text>
                      <Text numberOfLines={2} style={styles.rewardNameElite}>
                        {eliteCosmetic?.name ?? (eliteChips > 0 ? `${eliteChips.toLocaleString()} Chips` : '—')}
                      </Text>
                    </View>
                    <Text style={styles.rewardSub}>
                      {eliteCosmetic && eliteChips > 0
                        ? `skin + ${eliteChips.toLocaleString()}c bonus`
                        : eliteChips > 0
                          ? 'chips'
                          : eliteCosmetic?.type ?? ''}
                    </Text>
                    <Pressable
                      onPress={() => void claim(tier, 'elite')}
                      disabled={!isUnlocked || isEliteClaimed || !hasElite || isClaimingThis}
                      style={({ pressed }) => [
                        styles.claimBtn,
                        isEliteClaimed
                          ? styles.btnOwned
                          : isUnlocked && hasElite
                            ? styles.btnElite
                            : styles.btnLocked,
                        pressed && styles.pressed,
                      ]}
                    >
                      {isClaimingThis && !isEliteClaimed && hasElite ? (
                        <Text style={styles.claimBtnText}>…</Text>
                      ) : isEliteClaimed ? (
                        <Text style={styles.btnOwnedText}>Owned</Text>
                      ) : !hasElite ? (
                        /* SP3 (web :395): lucide Lock + "Elite Required" — replaces 🔒 */
                        <View style={styles.lockedRow}>
                          <LockIcon size={10} color={styles.lockIconColor} />
                          <Text style={styles.btnLockedText}>Elite Required</Text>
                        </View>
                      ) : (
                        <Text
                          style={[
                            styles.claimBtnText,
                            isUnlocked ? styles.btnEliteText : styles.btnLockedText,
                          ]}
                        >
                          {isUnlocked ? 'Claim' : `Need ${requiredXp.toLocaleString()} XP`}
                        </Text>
                      )}
                    </Pressable>
                  </View>
                </View>
              </View>
            );
          })}
        </View>
      </View>

      {/* FOOTER — How Pass XP works (web copy verbatim; bare centered block
          with a border-t, NOT a card) */}
      <View style={styles.footerPanel}>
        <MicroLabel style={styles.footerLabel}>How Pass XP works</MicroLabel>
        <Text style={styles.footerText}>
          Match XP = (score × 5 + kills × 50) × arena reward multiplier — you earn it whether you extract or die.
        </Text>
        <Text style={styles.footerText}>
          50% of match XP becomes Pass XP (max {PASS_DAILY_XP_CAP.toLocaleString()}/day, resets at midnight UTC).
          Daily challenge claims add +25 Pass XP each (same daily cap).
        </Text>
        <Text style={styles.footerText}>
          Unlock tiers and claim cosmetics + chip rewards. Claimed cosmetics are added to your inventory and can be
          equipped in <Text style={styles.footerStrong}>Shop &amp; Lab</Text>.
        </Text>
      </View>
    </View>
  );
}

function makeStyles() {
  const light = getThemeMode() === 'light';
  const styles = StyleSheet.create({
  // ── Root — the FULL-BLEED web card itself (rounded-2xl border-slate-800/80
  //    bg-slate-900/60 p-2.5 shadow-md space-y-3 relative overflow-hidden).
  //    HomeScreen mounts this panel with panelContentFullBleed (pad 0).
  root: {
    gap: 12,
    overflow: 'hidden',
    borderRadius: 16,
    borderWidth: 1,
    // light web card = bg-white border-amber-200 (#FDE68A) + gold-tinted shadow
    borderColor: light ? '#FDE68A' : 'rgba(29,41,61,0.8)',
    backgroundColor: light ? '#FFFFFF' : 'rgba(15,23,43,0.6)',
    padding: 10,
    boxShadow: light
      ? 'rgba(180,83,9,0.08) 0px 2px 6px -1px, rgba(180,83,9,0.05) 0px 1px 3px 0px'
      : '0 4px 6px -1px rgba(0,0,0,0.1), 0 2px 4px -2px rgba(0,0,0,0.1)',
  },

  // Banner — ONE card (web: rounded-2xl border-gold/30, gradient bronze-dark →
  // slate-900 → emerald-950 as an OPAQUE LinearGradient underlay).
  seasonBanner: {
    borderRadius: 16,
    borderWidth: 1,
    // light web banner border = gold-bright #F5A33E (1px)
    borderColor: light ? '#F5A33E' : 'rgba(162,129,0,0.3)',
    overflow: 'hidden',
  },
  bannerBody: { padding: 10, gap: 10 },
  bannerLeft: { gap: 8 },
  gradientUnderlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  bannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  seasonPill: {
    // web bg-gold/20 border-gold/40 is THEME-INDEPENDENT (measured identical
    // in dark AND light: rgba(165,130,0,0.2) / rgba(165,130,0,0.4))
    backgroundColor: 'rgba(165,130,0,0.2)',
    borderWidth: 1,
    borderColor: 'rgba(165,130,0,0.4)',
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    alignSelf: 'flex-start',
  },
  // web: bg-gold/20 text-gold-bright border-gold/40 text-[11px] font-mono
  // font-bold px-2 py-0.5 rounded uppercase tracking-widest (11px × 1.5 = 16.5)
  seasonPillText: {
    color: light ? '#B45309' : '#B49200',
    fontSize: 11,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    letterSpacing: 1.1,
    lineHeight: 16.5,
    textTransform: 'uppercase',
    fontVariant: ['tabular-nums'],
  },
  tierCountRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tierCount: {
    color: light ? '#047857' : '#00D492',
    fontSize: 11,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    lineHeight: 16.5,
    fontVariant: ['tabular-nums'],
  },
  dailyStatus: {
    color: light ? '#0F172A' : '#90A1B9',
    fontSize: 11,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    lineHeight: 16.5,
    fontVariant: ['tabular-nums'],
  },
  bannerHeadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // web h2: text-base font-black text-white tracking-tight → lh 24, ls -0.4
  bannerHeading: {
    color: light ? '#0F172A' : '#FFFFFF',
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: -0.4,
    lineHeight: 24,
  },
  // web: text-xs text-slate-700 dark:text-slate-300 leading-relaxed font-medium
  // (12 × 1.625 = 19.5)
  bannerDesc: {
    color: light ? '#314158' : '#CAD5E2',
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 19.5,
  },

  // Shared rows
  splitRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },

  // Elite card (web: bg-slate-950/90 p-2.5 rounded-xl border-amber-500/40
  // space-y-1.5 — rounded-xl = 14px on the live scale)
  eliteCard: {
    borderRadius: 14,
    borderWidth: 1,
    // light web: border-amber-200 #FCD34D on bg #FEF8EE (warm ivory)
    borderColor: light ? '#FCD34D' : 'rgba(252,152,0,0.4)',
    backgroundColor: light ? '#FEF8EE' : 'rgba(2,6,24,0.9)',
    padding: 10,
    gap: 6,
  },
  // web: "Pass Status" = lucide Sparkles (16px amber-400) + text, gap-1
  passStatusRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  passStatusLabel: {
    color: light ? '#0F172A' : '#CAD5E2',
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 16,
  },
  eliteActiveText: {
    color: light ? '#B45309' : '#FFB900',
    fontSize: 11,
    fontWeight: '900',
    fontFamily: monoFamily('900'),
    lineHeight: 14.67,
    fontVariant: ['tabular-nums'],
  },
  freePassText: {
    color: light ? '#0F172A' : '#90A1B9',
    fontSize: 11,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    lineHeight: 14.67,
    fontVariant: ['tabular-nums'],
  },
  needChips: {
    color: light ? '#B91C1C' : '#FF637E',
    fontSize: 10,
    lineHeight: 15,
    textAlign: 'center',
    // web note is font-extrabold in light (measured fw 800), 400 in dark
    fontWeight: light ? '800' : '400',
    fontFamily: monoFamily(light ? '800' : '400'),
    fontVariant: ['tabular-nums'],
  },
  eliteNote: {
    color: light ? '#047857' : '#00D492',
    fontSize: 11,
    lineHeight: 16.5,
    textAlign: 'center',
    fontWeight: '700',
    fontFamily: monoFamily('700'),
  },

  // Unlock CTA (web: w-full py-2 bg-primary rounded-lg text-xs → dark: 32px
  // tall borderless bg #A58100 text #050506 fw 900; light: + border-amber-600
  // 1px #D97706 → 34px, bg #F5A33E, text #0F172A fw 800)
  unlockCta: {
    minHeight: 32,
    paddingVertical: 8,
    paddingHorizontal: 0,
    borderWidth: light ? 1 : 0,
    borderColor: light ? '#D97706' : 'transparent',
  },

  // XP meters (web: rounded-xl bg-white dark:bg-slate-950 p-2.5 space-y-2 →
  // radius 14, bg #020618, gap 8)
  xpPanel: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: light ? 'rgba(180,83,9,0.30)' : '#1D293D',
    backgroundColor: light ? '#FFFFFF' : '#020618',
    padding: 10,
    gap: 8,
  },
  tierLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  // web "Tier n" = text-slate-950 dark:text-white font-black (SANS, not mono!)
  // web label = font-black dark:font-black font-bold → light fw 700, dark 900
  tierNow: { color: light ? '#0F172A' : '#FFFFFF', fontSize: 12, fontWeight: light ? '700' : '900', lineHeight: 16 },
  tierXp: {
    color: light ? '#0F172A' : '#E2E8F0',
    fontSize: 12,
    fontWeight: light ? '700' : '900',
    fontFamily: monoFamily(light ? '700' : '900'),
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
  // web: h-3 rounded-full border border-slate-300 dark:border-slate-800 —
  // Tailwind preflight box-sizing:border-box → 12px TOTAL (10px + 2×1px)
  xpTrack: {
    height: 12,
    // light web: bg-white border-amber-200 #FDE68A
    backgroundColor: light ? '#FFFFFF' : '#0F172B',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: light ? '#FDE68A' : '#1D293D',
    overflow: 'hidden',
  },
  xpFill: { height: '100%', borderRadius: 999, overflow: 'hidden' },
  // web: text-[11px] font-mono (11 × 1.5 = 16.5)
  metaText: {
    color: light ? '#0F172A' : '#CAD5E2',
    fontSize: 11,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    lineHeight: 16.5,
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
  metaCapped: { color: light ? '#B91C1C' : '#FF6467', fontWeight: '900' },
  dailyTrack: {
    height: 4,
    backgroundColor: light ? '#FFFFFF' : '#0F172B',
    borderRadius: 999,
    overflow: 'hidden',
  },
  dailyFill: { height: '100%', borderRadius: 999 },
  // web: bg-amber-600 dark:bg-info → dark --info #47576D (canvas-sampled)
  // light web fill = #E17100 (lab(60.35 40.56 87.12) converted)
  dailyFillOk: { backgroundColor: light ? '#E17100' : '#47576D' },
  dailyFillCapped: { backgroundColor: light ? '#B91C1C' : '#FB2C36' },

  // Unclaimed banner (web: rounded-xl border-emerald-500/30 bg-emerald-950/20
  // p-2.5 gap-1.5 → radius 14, pad 10, gap 6)
  unclaimedPanel: {
    borderRadius: 14,
    borderWidth: 1,
    // light web: solid emerald-50 #ECFDF5 bg + emerald-200 #6EE7B7 border
    borderColor: light ? '#6EE7B7' : 'rgba(0,189,123,0.3)',
    backgroundColor: light ? '#ECFDF5' : 'rgba(0,45,35,0.2)',
    padding: 10,
    gap: 6,
  },
  unclaimedText: {
    color: light ? '#047857' : '#5EE9B5',
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 16,
  },
  claimAllRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  // web: px-2.5 py-0.5 rounded-lg text-[11px] → 20.5px tall (no minHeight)
  claimAllBtn: {
    borderRadius: 10,
    paddingVertical: 2,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // web bg-emerald-600 is THEME-INDEPENDENT (light measured #009966 too)
  claimAllFree: { backgroundColor: '#009966' }, // SP2 (web :283 bg-emerald-600)
  claimAllFreeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700', lineHeight: 16.5, textAlign: 'center' },
  // web bg-amber-500 text-slate-950 — theme-independent class (inferred from
  // the measured emerald/locked buttons; elite row hidden for free pass)
  claimAllElite: { backgroundColor: '#FE9A00' },
  claimAllEliteText: { color: '#020618', fontSize: 11, fontWeight: '700', lineHeight: 16.5, textAlign: 'center' },

  // Reward track — NO card on the web (bare section): heading + pr-1 grid
  trackHeading: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  // web h3: text-[11px] font-mono uppercase tracking-widest text-slate-500
  trackHeadingLabel: {
    fontSize: 11,
    lineHeight: 16.5,
    letterSpacing: 1.1,
    color: light ? '#1E293B' : '#62748E',
  },
  tierGrid: { gap: 8, paddingRight: 4 },

  // Tier card (web: p-2.5 rounded-2xl space-y-2; unlocked bg-slate-950
  // border-slate-700, locked bg-slate-950/60 border-slate-900 opacity-70)
  tierCard: {
    gap: 8,
    padding: 10,
    borderRadius: 16,
    borderWidth: 1,
    // light web: bg #FEF8EE + border-amber-200 #FDE68A (measured)
    borderColor: light ? '#FDE68A' : '#314158',
    backgroundColor: light ? '#FEF8EE' : '#020618',
  },
  tierCardLocked: {
    borderColor: light ? '#FDE68A' : '#0F172B',
    backgroundColor: light ? '#FEF8EE' : 'rgba(2,6,24,0.6)',
    opacity: 0.7,
  },
  // web head: border-b border-slate-900 pb-2 (16 text + 8 pad + 1 border = 25)
  tierHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: light ? '#FDE68A' : '#0F172B',
    paddingBottom: 8,
  },
  tierHeadLabel: {
    color: light ? '#B45309' : '#FFB900',
    fontSize: 12,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    lineHeight: 16,
  },
  tierHeadXp: {
    color: light ? '#1E293B' : '#62748E',
    fontSize: 11,
    // light web renders the XP requirement bold (measured fw 700), dark 400
    fontWeight: light ? '700' : '400',
    fontFamily: monoFamily(light ? '700' : '400'),
    lineHeight: 16.5,
    fontVariant: ['tabular-nums'],
  },
  trackRow: { flexDirection: 'row', gap: 8 },
  // web: p-2 rounded-xl space-y-1 → radius 14, pad 8, gap 4
  trackCol: {
    flex: 1,
    gap: 4,
    padding: 8,
    borderRadius: 14,
    borderWidth: 1,
    // light web reward tiles: bg white + border-amber-200 #FDE68A (measured)
    borderColor: light ? '#FDE68A' : '#1D293D',
    backgroundColor: light ? '#FFFFFF' : 'rgba(15,22,42,0.8)',
  },
  trackColElite: {
    borderColor: light ? '#FDE68A' : 'rgba(252,152,0,0.3)',
    backgroundColor: light ? '#FFFFFF' : 'rgba(70,25,0,0.2)',
  },
  // elite cell WITHOUT the pass (web: bg-slate-900/40 border-slate-800)
  trackColEliteLocked: {
    borderColor: light ? '#FDE68A' : '#1D293D',
    backgroundColor: light ? '#FFFFFF' : 'rgba(15,22,42,0.4)',
  },
  trackHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 },
  trackLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  trackFreeLabel: {
    color: light ? '#0F172A' : '#90A1B9',
    fontSize: 11,
    // light web FREE label is bold (measured fw 700), dark 400
    fontWeight: light ? '700' : '400',
    fontFamily: monoFamily(light ? '700' : '400'),
    lineHeight: 16.5,
  },
  trackEliteLabel: {
    color: light ? '#B45309' : '#FFB900',
    fontSize: 11,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    lineHeight: 16.5,
  },
  ownedMark: {
    color: light ? '#047857' : '#00D492',
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 16.5,
  },
  // web: flex items-center gap-1.5 → 6px gap between emoji and name spans;
  // emoji span inherits the row's bold weight + color (white / amber-300)
  rewardNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rewardEmojiFree: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: light ? '#0F172A' : '#FFFFFF' },
  rewardEmojiElite: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: light ? '#B45309' : '#FFD230' },
  rewardNameFree: {
    color: light ? '#0F172A' : '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 16,
    flexShrink: 1,
  },
  rewardNameElite: {
    color: light ? '#B45309' : '#FFD230',
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 16,
    flexShrink: 1,
  },
  rewardSub: {
    color: light ? '#1E293B' : '#62748E',
    fontSize: 11,
    fontWeight: light ? '700' : '400',
    fontFamily: monoFamily(light ? '700' : '400'),
    lineHeight: 16.5,
    fontVariant: ['tabular-nums'],
  },

  // Claim buttons (web mapping: claimed=slate-800/slate-500 · free=emerald-600
  // white · elite=amber-500/slate-950 · locked=slate-900/slate-600; rounded 4,
  // py-1 mt-1, text-[11px] → 24.5px tall)
  claimBtn: {
    borderRadius: 4,
    paddingVertical: 4,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  // web bg-emerald-600 theme-independent (light measured #009966)
  btnFree: { backgroundColor: '#009966' }, // SP2 (web :362 bg-emerald-600)
  btnFreeText: { color: '#FFFFFF' },
  btnElite: { backgroundColor: '#FE9A00' },
  btnEliteText: { color: '#020618' },
  // light web locked chip: bg white + text-slate-700 fw 600 (measured)
  btnLocked: { backgroundColor: light ? '#FFFFFF' : '#0F172B' },
  btnLockedText: { color: light ? '#334155' : '#45556C', fontSize: 11, fontWeight: light ? '600' : '700', lineHeight: 16.5, textAlign: 'center' },
  // SP3: Lock icon + label row inside the locked elite claim button (gap-0.5)
  lockedRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2 },
  // web claimed chip (bg-slate-800 text-slate-500) — theme-independent class
  btnOwned: { backgroundColor: '#1D293D' },
  btnOwnedText: { color: '#62748E', fontSize: 11, fontWeight: '700', lineHeight: 16.5, textAlign: 'center' },
  claimBtnText: { fontSize: 11, fontWeight: '700', lineHeight: 16.5, textAlign: 'center' },
  btnDisabled: { opacity: 0.5 },
  pressed: { opacity: 0.85 },

  // Footer (web: text-center text-[11px] text-slate-500 space-y-1 pt-1.5
  // border-t border-slate-800/60 — bare block, NOT a card)
  footerPanel: {
    gap: 4,
    borderTopWidth: 1,
    borderTopColor: light ? 'rgba(180,83,9,0.25)' : 'rgba(29,41,61,0.6)',
    paddingTop: 6,
  },
  // web footer heading: font-semibold in light (measured fw 600), 400 in dark
  footerLabel: { color: light ? '#334155' : '#45556C', textAlign: 'center', fontWeight: light ? '600' : '400' },
  footerText: {
    color: light ? '#1E293B' : '#62748E',
    fontSize: 11,
    lineHeight: 16.5,
    textAlign: 'center',
    // light web paragraphs render bold (measured fw 700 — causes the earlier
    // wraps); dark stays 400
    fontWeight: light ? '700' : '400',
  },
  footerStrong: { color: light ? '#0F172A' : '#90A1B9', fontWeight: '700' },
  });
  // Non-style constants (icon tints / gradient stops) ride along on the styles
  // object so a theme flip rebuilds them together with useStyles.
  return Object.assign(styles, {
    glowColor: light ? 'rgba(180,131,4,0.1)' : 'rgba(157,128,0,0.1)',
    // light web banner: 135deg white → #FFFDFA → amber-100 #FEF3C7 (measured);
    // dark banner: bronze-dark → slate-900 → emerald-950
    bannerGradientColors: (light ? ['#FFFFFF', '#FFFDFA', '#FEF3C7'] : ['#382915', '#0F172B', '#002C22']) as [string, string, ...string[]],
    gradientStart: light ? { x: 0, y: 0 } : { x: 0, y: 0.5 },
    gradientEnd: light ? { x: 1, y: 1 } : { x: 1, y: 0.5 },
    tierCountIconColor: light ? '#047857' : '#00D492',
    bannerHeadingIconColor: light ? '#0F172A' : '#FFFFFF',
    unlockCtaColors: (light ? ['#F5A33E', '#F5A33E'] : ['#A58100', '#A58100']) as [string, string, ...string[]],
    unlockCtaTextColor: light ? '#0F172A' : '#050506',
    unlockCtaIconColor: light ? '#0F172A' : '#050506',
    // web font-black dark:font-black font-bold on the CTA text
    unlockCtaWeight: (light ? '800' : '900') as '800' | '900',
    zapColor: light ? '#BE185D' : '#FB64B6',
    // light web fill: amber-700 #B45309 → bronze #5E4420 (lab-converted stop)
    xpGradientColors: (light ? ['#B45309', '#5E4420'] : ['#A58100', '#5E4420']) as [string, string, ...string[]],
    trackTrophyColor: light ? '#B45309' : '#FFB900',
    trackFreeLabelColor: light ? '#0F172A' : '#90A1B9',
    trackEliteLabelColor: light ? '#B45309' : '#FFB900',
    sparklesColor: light ? '#B45309' : '#FFB900',
    lockIconColor: light ? '#334155' : '#45556C',
  });
}

export default SeasonPassPanel;
