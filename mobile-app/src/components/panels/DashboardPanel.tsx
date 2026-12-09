// ============================================================================
// DashboardPanel.tsx — the web's MOBILE dashboard, ported 1:1
// ============================================================================
// Composition mirrors (home)/page.tsx:886-973 (the "md:hidden" mobile block):
//   avatar bubble (gold→bronze gradient) + name + LVL + XP bar → tagline →
//   4-stat grid (Streak/Matches/Extracts/Best) → gold "⚔ CHOOSE YOUR ARENA"
//   CTA (Swords icon) → last-match banner → compact Tactical Challenges.
// The native-only TELEMETRY / QUICK LINKS / LOBBY STATIONS / ENTITLEMENT
// panels are DELETED (they don't exist on the web's phone layout).
// Challenge fetch/claim logic + verbatim claim toast copy carried over;
// feedback moved to the sonner-parity toast host (web uses sonner).
// `lastResult` is optional — the web passes the same shape from its game
// exit handler; when absent the banner simply doesn't render.
//
// STN-14 UI-parity patch (2026-11-24):
//  • CTA icon order — SwordsIcon (16, primaryForeground) BEFORE the label,
//    matching web page.tsx:945 `<Swords /> CHOOSE YOUR ARENA`.
//  • Light-mode stat colors (web text-amber-600/emerald-600 dark:text-…):
//    Streak + Best → #D97706 light, Extracts → #059669 light.
//  • Streak header right slot renders SparklesIcon 12 theme.primary when the
//    multiplier is idle (web page.tsx:1179 else-branch).
//  • XP line is a single template string (no JSX-induced double space).
//  • "Loading challenges…" label is text-[10px] with the primary spinner.
//  • Dark hardcoded surfaces tokenized: rgba(2,6,23,*) → theme.cardAlt,
//    #1E293B borders → theme.border, white heads → theme.foreground,
//    #D4AF37 fills → theme.primary (web bg-primary light :908/:943).

import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  Pressable,
  Image,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/components/AppText';
import { LinearGradient } from 'expo-linear-gradient';
import { apiJson } from '@/lib/api';
import { storage } from '@/lib/storage';
import { getThemeMode, theme, toast, Loading, useStyles } from '@/components/ui';
import { monoFamily } from '@/lib/fonts';
import { xpForLevel } from '@/lib/game-config';
import { useAuth } from '@/state/AuthProvider';
import { haptic } from '@/lib/haptics';
import { playSfx } from '@/lib/audio';
import {
  AwardIcon,
  SparklesIcon,
  ListTodoIcon,
  SunriseIcon,
  StarIcon,
  SwordsIcon,
} from '@/lib/icons';

// Subset of HomeScreen TabId — every id here maps to a real native tab.
export type DashboardTab =
  | 'arena'
  | 'leaderboard'
  | 'store'
  | 'rewards'
  | 'shop'
  | 'profile'
  | 'championships'
  | 'halloffame'
  | 'clans'
  | 'seasonpass'
  | 'clips'
  | 'social';

// Web MatchResult shape (page.tsx lastResult banner).
export interface LastMatchResult {
  outcome: 'extract' | 'eliminated';
  arenaName: string;
  chipsExtracted: number;
  kills: number;
  xpGained: number;
}

// Web page.tsx Mission interface (dashboard challenges).
interface Mission {
  id: string;
  type: 'daily' | 'weekly';
  title: string;
  description: string;
  reward: number;
  target: number;
  current: number;
  completed: boolean;
  claimed: boolean;
  periodStart: string;
}

// Fixed-in-both-modes gradient/semantic fills from the web mobile dashboard
// (no dark: prefix on the web → theme-independent). Text/border/surface colors
// are theme tokens so light mode follows the website automatically.
const EMERALD_400 = theme.emerald400;
const EMERALD_500 = theme.emerald500;
const TEAL_500 = '#14B8A6';
const EMERALD_600 = '#059669';
const ORANGE_500 = '#F97316';

export function DashboardPanel({
  onNavigate,
  lastResult,
}: {
  onNavigate: (tab: DashboardTab) => void;
  lastResult?: LastMatchResult;
}) {
  const styles = useStyles(makeStyles);
  const { player, refresh } = useAuth();

  // Tactical challenges (web dashboard parity)
  const [missions, setMissions] = useState<Mission[]>([]);
  const [challengesLoading, setChallengesLoading] = useState(false);
  const [challengeStreak, setChallengeStreak] = useState(0);
  const [streakMultiplier, setStreakMultiplier] = useState(1);
  const [challengeTier, setChallengeTier] = useState('');

  const fetchChallenges = useCallback(async () => {
    setChallengesLoading(true);
    try {
      const data = await apiJson<Record<string, unknown>>('/api/player/challenges');
      setMissions(Array.isArray(data['challenges']) ? (data['challenges'] as Mission[]) : []);
      setChallengeStreak(typeof data['streak'] === 'number' ? data['streak'] : 0);
      setStreakMultiplier(typeof data['streakMultiplier'] === 'number' ? data['streakMultiplier'] : 1);
      setChallengeTier(typeof data['tier'] === 'string' ? data['tier'] : '');
      // Persist for the next mount — the dashboard paints the list instantly
      // from cache instead of showing the "Loading challenges…" spinner every
      // time the user signs in / returns to the tab.
      storage.setItem('va_challenges_cache_v1', JSON.stringify(data));
    } catch {
      /* non-critical (web parity) */
    } finally {
      setChallengesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!player) return;
    // Stale-while-revalidate: paint the last fetched challenges IMMEDIATELY
    // (no spinner), then refresh in the background. Cache is per-device (the
    // payload is account-scoped server-side; on account switch the first
    // background refresh corrects any mismatch within one round-trip).
    const cachedRaw = storage.getItem('va_challenges_cache_v1');
    if (cachedRaw) {
      try {
        const data = JSON.parse(cachedRaw) as Record<string, unknown>;
        setMissions(Array.isArray(data['challenges']) ? (data['challenges'] as Mission[]) : []);
        setChallengeStreak(typeof data['streak'] === 'number' ? data['streak'] : 0);
        setStreakMultiplier(typeof data['streakMultiplier'] === 'number' ? data['streakMultiplier'] : 1);
        setChallengeTier(typeof data['tier'] === 'string' ? data['tier'] : '');
      } catch {
        /* corrupt cache — ignore, live fetch will repopulate */
      }
    }
    void fetchChallenges();
  }, [player, fetchChallenges]);

  // Spec STN-01 §6: the <ListTodo> header icon carries Tailwind `animate-pulse`
  // (opacity 1 → 0.5 → 1 over ~2s, linear) — replicated with the RN Animated
  // API as a self-looping sequence (opacity is fully native-drivable).
  const pulseOpacity = React.useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseOpacity, {
          toValue: 0.5,
          duration: 1000,
          easing: Easing.linear,
          useNativeDriver: Platform.OS !== 'web',
        }),
        Animated.timing(pulseOpacity, {
          toValue: 1,
          duration: 1000,
          easing: Easing.linear,
          useNativeDriver: Platform.OS !== 'web',
        }),
      ]),
    );
    pulse.start();
    return () => pulse.stop();
  }, [pulseOpacity]);

  // Web claimMission: optimistic claimed flip → POST → labeled reward toast →
  // instant bankedChips update → refresh + refetch. Revert on any failure.
  const claimMission = useCallback(
    async (mission: Mission) => {
      if (!mission.completed || mission.claimed) return;
      setMissions((prev) => prev.map((m) => (m.id === mission.id ? { ...m, claimed: true } : m)));
      try {
        const claimData = await apiJson<Record<string, unknown>>('/api/player/challenges', {
          method: 'POST',
          body: JSON.stringify({ challengeId: mission.id }),
        });
        const reward = typeof claimData['reward'] === 'number' ? claimData['reward'] : 0;
        const xpMsg = claimData['xpGained'] ? ` (+${claimData['xpGained']} XP)` : '';
        const passMsg = claimData['passXpGained'] ? ` (+${claimData['passXpGained']} Pass XP)` : '';
        const bonusMsg =
          typeof claimData['bonusReward'] === 'number' && (claimData['bonusReward'] as number) > 0
            ? ` (includes ${claimData['bonusReward']}c streak bonus ×${claimData['streakMultiplier']})`
            : '';
        toast.success(`Challenge claimed: +${reward} chips${xpMsg}${passMsg}${bonusMsg}!`);
        haptic('cash');
        playSfx('cash');
        void refresh();
        void fetchChallenges();
      } catch (e) {
        setMissions((prev) => prev.map((m) => (m.id === mission.id ? { ...m, claimed: false } : m)));
        toast.error((e as Error).message || 'Failed to claim reward.');
      }
    },
    [refresh, fetchChallenges],
  );

  if (!player) return <Loading label="Loading operator profile" />;

  const nav = (tab: DashboardTab) => {
    playSfx('click');
    haptic('tickOn');
    onNavigate(tab);
  };

  // XP progress (web page.tsx — identical formulas over xpForLevel)
  const xpThisLevel = xpForLevel(player.level);
  const xpNextLevel = xpForLevel(player.level + 1);
  const xpIntoLevel = Math.max(0, player.xp - xpThisLevel);
  const xpSpan = Math.max(1, xpNextLevel - xpThisLevel);
  const xpPercent = Math.min(100, Math.floor((xpIntoLevel / xpSpan) * 100));

  // Avatar bubble content: remote/avatar image → emoji → Award icon (web).
  const avatar = player.avatar;
  const avatarIsImage = !!avatar && (avatar.startsWith('data:') || avatar.startsWith('http'));
  const avatarIsEmoji = !!avatar && !avatarIsImage;

  const dailies = missions.filter((m) => m.type === 'daily');
  const weeklies = missions.filter((m) => m.type === 'weekly');

  // Theme-aware colors (LIVE-DOM verified 2026-11-24 — html.light FORCES these
// values regardless of the Tailwind -600 steps):
//   Streak   `text-amber-600 dark:text-amber-400`  → light #B45309 ([class*="text-amber-"])
//   Extracts `text-emerald-600 dark:text-emerald-400` → light #047857
//   Best     `text-amber-600 dark:text-reward`     → light #B45309
// Dark values are the plain Tailwind classes (= theme tokens). The light
// stat labels / LVL / XP% / tagline are `text-slate-700 dark:text-slate-400`
// → #334155 light / #94A3B8 dark (NOT the mutedForeground token — the web's
// light .text-slate-400 rule does not match the dark: prefixed variant).
  const light = getThemeMode() === 'light';
  const streakColor = theme.amber400; // #FBBF24 dark / #B45309 light
  const extractsColor = theme.emerald400; // #34D399 dark / #047857 light
  const bestColor = light ? '#B45309' : theme.reward; // amber-600 override / text-reward
  const mutedText = light ? '#334155' : '#94A3B8'; // text-slate-700 dark:text-slate-400
  // Quick-stat cards: dark bg-slate-900/60 + border-slate-800/80 (= theme.card/border);
  // light: [class*="bg-slate-900"] → white + #fde68a + warm shadow (web page.tsx:922).
  const statCardStyle = light ? [styles.statCard, styles.statCardLight] : styles.statCard;

  return (
    <View style={styles.wrap}>
      {/* ── Welcome + XP bar (web page.tsx:891-911). Avatar gradient is
          from-gold (--gold #B45309 light / #D4AF37 dark) — NOT --primary. ── */}
      <View style={styles.welcomeRow}>
        <View style={styles.avatarShadow}>
          <LinearGradient
            colors={[theme.gold, theme.bronze]}
            start={{ x: 0, y: 1 }}
            end={{ x: 1, y: 0 }}
            style={styles.avatarBubble}
          >
            {avatarIsImage ? (
              <Image source={{ uri: avatar }} style={styles.avatarImage} />
            ) : avatarIsEmoji ? (
              <Text style={styles.avatarEmoji}>{avatar}</Text>
            ) : (
              // html.light .text-white → #0f172a — the Award glyph goes DARK in light mode.
              <AwardIcon size={20} color={light ? '#0F172A' : '#FFFFFF'} />
            )}
          </LinearGradient>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={styles.nameRow}>
            <Text style={[styles.playerName, { color: theme.foreground }]} numberOfLines={1}>
              {player.name}
            </Text>
            <Text style={[styles.lvlText, { color: mutedText }]}>LVL {player.level}</Text>
          </View>
          <View style={styles.xpRow}>
            {/* bg-slate-200 dark:bg-slate-900 … — LIGHT: [class*="bg-slate-900"]
                (matches the dark: variant string) → #ffffff + #fde68a border
                (live rgb(255,255,255)/rgb(253,230,138)); NOT #e2e8f0. */}
            <View style={[styles.xpTrack, light ? { backgroundColor: '#FFFFFF', borderColor: '#FDE68A' } : null]}>
              <View style={[styles.xpFill, { width: `${xpPercent}%` }]} />
            </View>
            <Text style={[styles.xpPct, { color: mutedText }]}>{xpPercent}%</Text>
          </View>
        </View>
      </View>

      {/* ── Championship tagline (web page.tsx:914-916 — verbatim copy) ── */}
      <Text style={[styles.tagline, { color: mutedText }]}>
        Buy in with chips · collect from fallen snakes · extract to bank. Highest banked chips wins
        the Global Championship.
      </Text>

      {/* ── Quick stats row (web page.tsx:919-941) ── */}
      <View style={styles.statGrid}>
        <View style={statCardStyle}>
          <Text style={[styles.statLabel, { color: mutedText }]}>Streak</Text>
          <Text style={[styles.statValue, { color: streakColor }]}>{player.dailyStreak ?? 0}d</Text>
        </View>
        <View style={statCardStyle}>
          <Text style={[styles.statLabel, { color: mutedText }]}>Matches</Text>
          <Text style={[styles.statValue, { color: theme.foreground }]}>
            {(player.lifetimeExtracts || 0) + (player.lifetimeDeaths || 0)}
          </Text>
        </View>
        <View style={statCardStyle}>
          <Text style={[styles.statLabel, { color: mutedText }]}>Extracts</Text>
          <Text style={[styles.statValue, { color: extractsColor }]}>{player.lifetimeExtracts || 0}</Text>
        </View>
        <View style={statCardStyle}>
          <Text style={[styles.statLabel, { color: mutedText }]}>Best</Text>
          <Text style={[styles.statValue, { color: bestColor }]}>
            {(player.biggestExtract || 0).toLocaleString()}
          </Text>
        </View>
      </View>

      {/* ── Quick Play CTA (web page.tsx:941-946 — Swords icon BEFORE label).
          rounded-xl = 14px, py-2.5 + text-xs/16 line → 38px tall (live).
          LIGHT (html.light button.bg-primary): border #d97706, weight 800,
          shadow 0 2px 6px rgba(180,83,9,0.2). DARK: shadow-lg gold-dark/40. ── */}
      <Pressable
        onPress={() => nav('arena')}
        style={({ pressed }) => [styles.cta, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel="Choose your arena"
      >
        <SwordsIcon size={16} color={theme.primaryForeground} />
        <Text style={styles.ctaText}>CHOOSE YOUR ARENA</Text>
      </Pressable>

      {/* ── Last match banner (web page.tsx:956-968) ── */}
      {lastResult && (
        <View style={styles.lastMatch}>
          <Text style={styles.lastMatchEmoji}>{lastResult.outcome === 'extract' ? '🏆' : '💀'}</Text>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.lastMatchTitle} numberOfLines={1}>
              {lastResult.outcome === 'extract' ? 'Extracted' : 'Eliminated'} · {lastResult.arenaName}
            </Text>
            {/* D4: single template string — a JSX line break here renders as a
                double space ("+ 5 XP") which the web never shows. */}
            <Text style={styles.lastMatchSub}>
              {`${lastResult.chipsExtracted.toLocaleString()}c · ${lastResult.kills} kills · +${lastResult.xpGained} XP`}
            </Text>
          </View>
        </View>
      )}

      {/* ── Tactical Challenges — compact (web DashboardChallenges compact).
          Web: header row, then content wrapper flex-col gap-2 (8px between
          daily/weekly groups); groups themselves are gap-0 (cards touch). ── */}
      <View style={styles.challenges}>
        <View style={styles.challengesHeader}>
          <View style={styles.challengesHeadLeft}>
            <Animated.View style={{ opacity: pulseOpacity }}>
              <ListTodoIcon size={12} color={theme.primary} />
            </Animated.View>
            <Text style={styles.challengesTitle}>Tactical Challenges</Text>
            {challengeTier ? (
              <View
                style={[
                  styles.tierChip,
                  // LIGHT: html.light remaps the /15 tints to SOLID fills
                  // (globals.css:481-513). operative (bg-info/15) has no rule.
                  light
                    ? challengeTier === 'elite'
                      ? { backgroundColor: '#FEF2F2', borderColor: '#FCA5A5' }
                      : challengeTier === 'veteran'
                        ? { backgroundColor: '#FEF3C7', borderColor: '#FCD34D' }
                        : challengeTier === 'operative'
                          ? { backgroundColor: 'rgba(100,116,139,0.15)', borderColor: 'rgba(100,116,139,0.2)' }
                          : { backgroundColor: '#ECFDF5', borderColor: '#6EE7B7' }
                    : challengeTier === 'elite'
                      ? { backgroundColor: 'rgba(239,68,68,0.15)', borderColor: 'rgba(239,68,68,0.2)' }
                      : challengeTier === 'veteran'
                        ? { backgroundColor: 'rgba(245,158,11,0.15)', borderColor: 'rgba(245,158,11,0.2)' }
                        : challengeTier === 'operative'
                          ? { backgroundColor: 'rgba(100,116,139,0.15)', borderColor: 'rgba(100,116,139,0.2)' }
                          : { backgroundColor: 'rgba(16,185,129,0.15)', borderColor: 'rgba(16,185,129,0.2)' },
                ]}
              >
                <Text
                  style={{
                    fontSize: 9,
                    fontWeight: light && challengeTier === 'elite' ? '800' : '700',
                    textTransform: 'uppercase',
                    color:
                      challengeTier === 'elite'
                        ? theme.red400
                        : challengeTier === 'veteran'
                          ? theme.amber400 // web text-amber-400
                          : challengeTier === 'operative'
                            ? light
                              ? '#0369A1' // html.light .text-info → #0369a1
                              : theme.info
                            : theme.emerald400,
                  }}
                >
                  {challengeTier}
                </Text>
              </View>
            ) : null}
          </View>
          {/* D3 (web page.tsx:1176-1180): the header right slot is the streak
              line ONLY while the multiplier is active — otherwise the web
              renders a Sparkles glyph there. Never leave the slot empty. */}
          {streakMultiplier > 1 ? (
            <Text style={[styles.streakLine, { color: theme.amber400 }]}>
              🔥 {challengeStreak}d streak ×{streakMultiplier}
            </Text>
          ) : (
            <SparklesIcon size={12} color={theme.primary} />
          )}
        </View>

        {challengesLoading && missions.length === 0 ? (
          <TabLoading label="Loading challenges…" />
        ) : missions.length === 0 ? (
          <Text style={styles.noChallenges}>No challenges available right now.</Text>
        ) : (
          <View style={{ gap: 8 }}>
            {dailies.length > 0 && (
              <View>
                <View style={styles.groupRow}>
                  <SunriseIcon size={10} color={theme.amber400} />
                  <Text style={[styles.groupLabelDaily, { color: theme.amber400 }]}>Daily ({dailies.length})</Text>
                </View>
                {dailies.map((m) => (
                  <ChallengeCard key={m.id} mission={m} onClaim={(mm) => void claimMission(mm)} />
                ))}
              </View>
            )}
            {weeklies.length > 0 && (
              <View style={[styles.weeklyGroup, dailies.length > 0 && styles.weeklyGroupDivider]}>
                <View style={styles.groupRow}>
                  <StarIcon size={10} color={theme.gold} />
                  <Text style={[styles.groupLabelWeekly, { color: theme.gold }]}>Weekly ({weeklies.length})</Text>
                </View>
                {weeklies.map((m) => (
                  <ChallengeCard key={m.id} mission={m} onClaim={(mm) => void claimMission(mm)} />
                ))}
              </View>
            )}
          </View>
        )}
      </View>
    </View>
  );
}

// ── Compact challenge loading row (web page.tsx:1184-1188) ───────────────────
// D6: the compact dashboard loader is `text-[10px] text-slate-400` with the
// PRIMARY spinner (Loader2 w-4 h-4 = 16px) — not the shared 13px Loading shell.
function TabLoading({ label }: { label: string }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.loadingRow}>
      <ActivityIndicator size={16} color={theme.primary} />
      <Text style={styles.loadingText}>{label}</Text>
    </View>
  );
}

// ── ChallengeCard (web page.tsx ChallengeCard mobile/card form) ──────────────
function ChallengeCard({ mission, onClaim }: { mission: Mission; onClaim: (m: Mission) => void }) {
  const styles = useStyles(makeStyles);
  const percent = Math.min(100, Math.floor((mission.current / mission.target) * 100));
  const isWeekly = mission.type === 'weekly';
  const canClaim = mission.completed && !mission.claimed;

  return (
    <View style={[styles.card, isWeekly ? { borderColor: 'rgba(212,175,55,0.2)' } : null]}>
      <View style={{ gap: 2 }}>
        <Text style={styles.cardTitle}>{mission.title}</Text>
        <Text style={styles.cardDesc}>{mission.description}</Text>
      </View>
      <View style={styles.progressRow}>
        <Text style={styles.progressLabel}>PROGRESS:</Text>
        <Text style={styles.progressValue}>
          {mission.current} / {mission.target} ({percent}%)
        </Text>
      </View>
      <View style={styles.barTrack}>
        {mission.claimed ? (
          <View style={[styles.barFill, { width: `${percent}%`, backgroundColor: EMERALD_600 }]} />
        ) : (
          <LinearGradient
            style={[styles.barFill, { width: `${percent}%` }]}
            colors={
              mission.completed
                ? [EMERALD_400, TEAL_500]
                : isWeekly
                  ? [theme.gold, theme.bronze] // web from-gold to-bronze
                  : ['#F59E0B', ORANGE_500]
            }
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
          />
        )}
      </View>
      <View style={styles.footerRow}>
        <Text style={styles.reward}>+{mission.reward} CHIPS</Text>
        <Pressable
          onPress={() => onClaim(mission)}
          disabled={!canClaim}
          accessibilityLabel={mission.claimed ? 'Claimed' : 'Claim challenge reward'}
          style={({ pressed }) => [
            styles.claimBtn,
            mission.completed && !mission.claimed && styles.claimBtnReady,
            pressed && styles.cardPressed,
          ]}
        >
          {mission.completed && !mission.claimed ? (
            <LinearGradient
              colors={[EMERALD_500, TEAL_500]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          <Text
            style={[
              styles.claimBtnText,
              mission.claimed && styles.claimBtnTextClaimed,
              mission.completed && !mission.claimed && styles.claimBtnTextReady,
            ]}
          >
            {mission.claimed ? 'Claimed ✓' : 'Claim'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

// ── Styles — theme-reactive factory (useStyles rebuilds on light/dark flip).
// Radii per the live site's @theme scale: rounded-lg 10 · rounded-md 8 ·
// rounded-xl 14 (globals.css --radius 0.625rem). LIVE-DOM verified 2026-11-24:
// stat cards / challenge cards 10px, CTA 14px, claim button 8px & 21px tall.
function makeStyles() {
  const light = getThemeMode() === 'light';
  return StyleSheet.create({
    // ── Welcome + XP ──
    wrap: { gap: 10 },
    welcomeRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    // shadow-lg = 0 10px 15px -3px rgba(0,0,0,0.1) (web avatar bubble).
    avatarShadow: {
      borderRadius: 14,
      shadowColor: '#000',
      shadowOpacity: 0.1,
      shadowRadius: 15,
      shadowOffset: { width: 0, height: 10 },
      elevation: 3,
    },
    // w-10 h-10 rounded-xl (=14px) gradient from-gold to-bronze, border gold-dark/20
    // (--gold-dark #9A7B2E dark / #78350F light).
    avatarBubble: {
      width: 40,
      height: 40,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: light ? 'rgba(120,53,15,0.2)' : 'rgba(154,123,46,0.2)',
      overflow: 'hidden',
    },
    avatarImage: { width: 40, height: 40, borderRadius: 14 },
    avatarEmoji: { fontSize: 16 },
    nameRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    playerName: { color: theme.foreground, fontSize: 12, fontWeight: '700', flexShrink: 1 },
    lvlText: { fontSize: 10, fontWeight: '700', marginLeft: 8, fontFamily: monoFamily('700') },
    xpRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
    xpTrack: {
      flex: 1,
      height: 6,
      backgroundColor: theme.slate900, // dark bg-slate-900 track (light override at render)
      borderRadius: 999,
      borderWidth: 1,
      borderColor: theme.border, // dark:border-slate-800
      overflow: 'hidden',
    },
    xpFill: { height: '100%', backgroundColor: theme.primary, borderRadius: 999 }, // web bg-primary fill
    xpPct: { fontSize: 9, fontWeight: '700', fontFamily: monoFamily('700') },
    tagline: {
      fontSize: 10,
      lineHeight: 14,
      fontFamily: monoFamily('400'),
    },
    statGrid: { flexDirection: 'row', gap: 8 },
    statCard: {
      flex: 1,
      backgroundColor: theme.card, // dark = exact bg-slate-900/60 rgba
      borderWidth: 1,
      // dark:border-slate-800/80 (web page.tsx:922) — light override below.
      borderColor: 'rgba(30,41,59,0.8)',
      borderRadius: 10, // rounded-lg = 10px (live)
      paddingHorizontal: 8,
      paddingVertical: 6,
      alignItems: 'center',
      gap: 1,
      // shadow-sm (0 1px 3px + 0 1px 2px -1px rgba(0,0,0,0.1))
      shadowColor: '#000',
      shadowOpacity: 0.1,
      shadowRadius: 3,
      shadowOffset: { width: 0, height: 1 },
      elevation: 1,
    },
    // LIGHT: [class*="bg-slate-900"] → white bg + #fde68a border + warm shadow
    // (live: rgba(180,83,9,0.08) 0 2px 6px -1px + rgba(180,83,9,0.05) 0 1px 3px).
    statCardLight: {
      backgroundColor: '#FFFFFF',
      borderColor: '#FDE68A',
      shadowColor: '#B45309',
      shadowOpacity: 0.08,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 2 },
      elevation: 1,
    },
    statLabel: { fontSize: 9, fontWeight: '700', textTransform: 'uppercase' },
    statValue: { fontSize: 12, fontWeight: '700', fontFamily: monoFamily('700') },
    // rounded-xl = 14px; py-2.5 + text-xs/16 → 38px (live rect h=38, no minHeight).
    // DARK: border-gold-dark #9A7B2E + shadow-lg gold-dark/40.
    // LIGHT (html.light button.bg-primary): border #d97706, weight 800,
    // shadow 0 2px 6px rgba(180,83,9,0.2).
    cta: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingVertical: 10,
      borderRadius: 14,
      backgroundColor: theme.primary, // web bg-primary
      borderWidth: 1,
      borderColor: light ? '#D97706' : theme.goldDark,
      // Web shadow-lg shadow-gold-dark/40 EXACT two-layer (page.tsx:943):
      // 0 10px 15px -3px + 0 4px 6px -4px at gold-dark/40. The old single-layer
      // RN shadow (0 10px 15px, no -3px spread) extended the glow ~3px further
      // on every side — the "button glow too bright, doesn't match PWA" report.
      // Light keeps html.light button.bg-primary's 0 2px 6px rgba(180,83,9,0.2).
      ...(light
        ? {
            boxShadow: '0 2px 6px rgba(180,83,9,0.2)',
          }
        : {
            boxShadow: '0 10px 15px -3px rgba(154,123,46,0.4), 0 4px 6px -4px rgba(154,123,46,0.4)',
          }),
    },
    ctaText: { color: theme.primaryForeground, fontSize: 12, lineHeight: 16, fontWeight: light ? '800' : '700' },
    lastMatch: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 10, // rounded-lg = 10px (live)
      borderWidth: 1,
      borderColor: theme.border, // border-slate-800 (dark #1E293B / light #FDE68A)
      backgroundColor: theme.cardAlt, // bg-slate-950/80 (dark #020617 / light #FEF8EE)
    },
    lastMatchEmoji: { fontSize: 14 },
    lastMatchTitle: { color: theme.foreground, fontSize: 11, fontWeight: '700' }, // text-white → token
    // text-[10px] text-slate-500 — light forces weight 700 (html.light rule).
    lastMatchSub: { color: theme.slate500, fontSize: 10, fontWeight: light ? '700' : '400' },
    // Compact section: header → content wrapper gap lives on the content View
    // (web flex-col gap-2); the section itself has NO gap (live padding 0 4px header).
    challenges: { paddingTop: 2 },
    challengesHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
    challengesHeadLeft: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
    challengesTitle: {
      color: theme.foreground, // text-white → token (D5)
      fontSize: 10,
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: 0.5, // tracking-wider
    },
    // text-[9px] px-1 py-0 rounded font-bold uppercase — py-0 = 0 (web).
    tierChip: {
      borderWidth: 1,
      borderRadius: 4,
      paddingHorizontal: 4,
      paddingVertical: 0,
    },
    streakLine: { fontSize: 10, fontWeight: '700', flexShrink: 0, fontFamily: monoFamily('700') },
    // text-[10px] text-slate-500 font-sans — light forces weight 700.
    noChallenges: { color: theme.slate500, fontSize: 10, textAlign: 'center', paddingVertical: 12, fontWeight: light ? '700' : '400' },
    groupRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    groupLabelDaily: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1 },
    groupLabelWeekly: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1 },
    weeklyGroup: {},
    // Web: weekly header border-t border-slate-800 pt-1.5 mt-0.5; the outer
    // gap-2 (8px, on the content View) + mt-0.5 = 10px above the divider.
    weeklyGroupDivider: { borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 6, marginTop: 2 },
    pressed: { opacity: 0.9, transform: [{ scale: 0.98 }] },

    // ── Compact loading row (D6 — web text-[10px] + primary spinner) ──
    loadingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12 },
    loadingText: { color: theme.mutedForeground, fontSize: 10, fontWeight: light ? '700' : '400' },

    // ── ChallengeCard (web page.tsx:1298-1320 card form) ──
    card: {
      backgroundColor: theme.cardAlt, // bg-slate-950/90 (dark #020617 / light #FEF8EE — live)
      borderRadius: 10, // rounded-lg = 10px (live)
      borderWidth: 1,
      borderColor: theme.border, // border-slate-800 (dark #1E293B / light #FDE68A)
      padding: 6,
      gap: 4,
    },
    cardTitle: { color: theme.foreground, fontSize: 10, fontWeight: '700', lineHeight: 14 }, // text-white → token
    // text-slate-400 — light forces weight 700 (html.light .text-slate-400).
    cardDesc: { color: theme.slate400, fontSize: 10, lineHeight: 15, fontWeight: light ? '700' : '400' },
    progressRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    progressLabel: { color: theme.slate500, fontSize: 10, fontFamily: monoFamily('400'), fontWeight: light ? '700' : '400' },
    progressValue: { color: theme.slate500, fontSize: 10, fontFamily: monoFamily('400'), fontWeight: light ? '700' : '400' },
    barTrack: {
      height: 4,
      // .rounded-full.bg-slate-900 light exception → #e2e8f0 + #cbd5e1 (live);
      // dark stays slate-900 with border-slate-800/60 (live oklab(0.279/0.6)).
      backgroundColor: light ? '#E2E8F0' : theme.slate900,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: light ? '#CBD5E1' : 'rgba(30,41,59,0.6)',
      overflow: 'hidden',
    },
    barFill: { height: '100%', borderRadius: 999 },
    footerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingTop: 4,
      borderTopWidth: 1,
      // border-slate-900/40 = rgba(15,23,42,0.4) dark; light [class*="border-slate-900"]
      // → #fde68a (live rgb(253,230,138)).
      borderTopColor: light ? '#FDE68A' : 'rgba(15,23,42,0.4)',
    },
    reward: { color: theme.emerald400, fontSize: 10, fontWeight: '700', fontFamily: monoFamily('700') }, // text-emerald-400
    claimBtn: {
      // Web :1317: px-1.5 py-0.5 rounded-md(=8px) text-[10px] → 21px tall, no
      // min sizes (live rect 42×21). bg-slate-900 → dark #0F172A / light #FFFFFF.
      borderRadius: 8,
      paddingHorizontal: 6,
      paddingVertical: 2,
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: theme.slate900,
      borderWidth: 1,
      borderColor: theme.border, // border-slate-800 (dark #1E293B / light #FDE68A)
      overflow: 'hidden',
    },
    // Ready = emerald gradient fill + text-slate-950 + shadow-emerald-950/20.
    claimBtnReady: {
      borderWidth: 0,
      shadowColor: '#020617',
      shadowOpacity: 0.2,
      shadowRadius: 2,
      shadowOffset: { width: 0, height: 1 },
      elevation: 1,
    },
    claimBtnText: { color: theme.slate500, fontSize: 10, fontWeight: '700' }, // text-slate-500 (bold both modes)
    // Claimed state is text-slate-600 on the web (page.tsx:1268); light forces w600.
    claimBtnTextClaimed: { color: theme.slate600, fontWeight: light ? '600' : '700' },
    // text-slate-950: dark #020617; light → #0f172a (html.light .text-slate-950).
    claimBtnTextReady: { color: light ? '#0F172A' : '#020617' },
    cardPressed: { opacity: 0.85 },
  });
}

export default DashboardPanel;
