// ============================================================================
// JoinGateModal.tsx — the PRE-JOIN ad gate (the only ad surface in the game)
// ============================================================================
// Flow (server-authoritative SSV credit — the client can never mint chips):
//   GET /api/ads/gate → pass/ad-free | window | ticket | needs-ad decision
//   POST /api/ads/session { purpose:'join', platform:'android'|'ios' } → { nonce }
//   showRewardedAd(nonce) → poll GET /api/ads/session?nonce= until credited
//   → auto-PROCEED. Mock mode completes via POST /api/ads/mock-complete.
//
// FIX-7 (audit): /api/ads/gate serialises the Prisma Date fields via
// NextResponse.json as ISO 8601 STRINGS (adFreeUntil/adUnlockUntil), NOT epoch
// numbers as the shared AdsGate type in lib/ads.ts claims. The old
// `typeof === 'number' && > Date.now()` checks were NaN comparisons → always
// false → an ACTIVE ad window (watched <10 min ago) still demanded a new ad.
// Gate timestamps are now parsed via Date.parse with safe fallbacks (never
// NaN), the server flags (passActive/windowActive/needsAd) stay authoritative
// for decisions, and a 1s ticker drives the web-parity countdown
// ("free joins for m:ss"). Web join-gate-modal.tsx parity also added:
//   · Arena Entry affordability guard — the join button is HIDDEN entirely when
//     bankedChips < buyIn (web copy verbatim: "STAKE AMOUNT EXCEEDS BANK",
//     "Insufficient chips to enter this arena! Claim daily rewards or play
//     lower stakes to rebuild."), except the Jade Corridor ticket path
//     ("Join with Ticket (N) — free entry").
//   · "Online · Arena Entry Xc" header line under the arena name.
//   · post-ad auto-proceed only happens when the Arena Entry is coverable; with
//     insufficient chips the player stays in the gate (window now active).
// NOTE (ATT): the web flow calls requestAttIfNeeded() (@/lib/att) before the
// first rewarded ad on iOS. This app has NO ATT helper (verified: no lib/att,
// no AppTracking usage anywhere in src) — ads.ts only runs Google UMP consent.
// Per the task instructions the ATT prompt is intentionally skipped; ads.ts is
// outside the allowed file scope so the helper could not be added here.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, View, Modal, Pressable, StyleSheet } from 'react-native';
import { Text } from '@/components/AppText';
import { apiJson } from '@/lib/api';
import { theme, useStyles, MicroLabel, GoldButton, GhostButton, Loading } from '@/components/ui';
import { ShieldCheckIcon, TicketIcon } from '@/lib/icons';
import { showRewardedAd, useMockAds } from '@/lib/ads';
import { getArenaById, JADE_CORRIDOR_TIER_ID } from '@/lib/game-config';
import { useAuth } from '@/state/AuthProvider';
import { haptic } from '@/lib/haptics';
import { playSfx } from '@/lib/audio';

interface JoinGateModalProps {
  arenaId: string;
  useTicket?: boolean;
  visible: boolean;
  onClose: () => void;
  /** Called when the gate is cleared. useTicket=true when the player proceeds
   *  on a Virtual Ticket (server join must spend it) — web gate parity. */
  onProceed: (useTicket: boolean) => void;
  /** Optional CTA when an ad is required: jump to the Store (web parity). */
  onGoAdFree?: () => void;
}

type Phase = 'gate' | 'watching' | 'crediting';

// ── /api/ads/gate payload (web GateStatus parity) ────────────────────────────
// FIX-7: adFreeUntil/adUnlockUntil arrive as ISO strings ("2026-02-14T10:30:
// 00.000Z") or legacy epoch numbers — accepted as either, never assumed.
interface GatePayload {
  passActive?: boolean;
  adFreeUntil?: string | number | null;
  windowActive?: boolean;
  adUnlockUntil?: string | number | null;
  windowMs?: number;
  needsAd?: boolean;
  tickets?: number;
  ticketArenaId?: string | null;
  mockAds?: boolean;
  webAds?: boolean;
}

const POLL_ATTEMPTS = 20;
const POLL_INTERVAL_MS = 1200;

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** FIX-7: parse a gate timestamp that may be an ISO string or an epoch number.
 *  Returns epoch ms, or null when unusable — never NaN (NaN > Date.now() is
 *  always false, which is exactly the bug that re-demanded an ad inside an
 *  active window). */
function gateTimeToMs(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.length > 0) {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

/** m:ss countdown (web fmtRemaining parity). */
function fmtRemaining(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Feb 14, 09:30" — Hermes-safe (no Intl.toLocaleString dependency). */
function fmtExpiry(ms: number | null): string {
  if (ms === null) return '—';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '—';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${MONTHS_SHORT[d.getMonth()] ?? '—'} ${d.getDate()}, ${hh}:${mm}`;
}

export function JoinGateModal({ arenaId, useTicket, visible, onClose, onProceed, onGoAdFree }: JoinGateModalProps) {
  const styles = useStyles(makeStyles); // theme-reactive stylesheet (rebuilt on light/dark flips)
  const { player } = useAuth();
  const [gate, setGate] = useState<GatePayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('gate');
  const [reloadTick, setReloadTick] = useState(0);
  // Web parity (join-gate-modal.tsx mockProgress): 0..100 TEST AD playback bar
  // shown while the labeled simulated rewarded ad "plays" (no AdMob configured).
  const [mockProgress, setMockProgress] = useState(0);
  // Web parity: 1s ticker so the ad-window countdown stays live.
  const [nowTs, setNowTs] = useState(() => Date.now());

  const aliveRef = useRef(true);
  const visibleRef = useRef(false);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);
  useEffect(() => {
    visibleRef.current = visible;
  }, [visible]);

  // Load the gate every time the sheet becomes visible.
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    setNowTs(Date.now());
    setGate(null);
    setError(null);
    setPhase('gate');
    setLoading(true);
    apiJson<GatePayload>('/api/ads/gate')
      .then((g) => {
        if (!cancelled) setGate(g);
      })
      .catch((e) => {
        if (!cancelled) setError((e as Error).message || 'Failed to load the ad gate');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, reloadTick]);

  // Web parity: 1s countdown ticker while the sheet is open.
  useEffect(() => {
    if (!visible) return;
    const t = setInterval(() => setNowTs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [visible]);

  // Arena metadata — getArenaById strips ":REGION:shard" suffixes, so
  // "tier-8:EU" still resolves to Jade Corridor (web parity).
  const arena = getArenaById(arenaId);
  const isJade = arena?.id === JADE_CORRIDOR_TIER_ID;
  const buyIn = arena?.buyIn ?? 0;
  const bankedChips = typeof player?.bankedChips === 'number' ? player.bankedChips : 0;

  // ── FIX-7: gate decision flags + parsed timestamps ─────────────────────────
  const adFreeUntilMs = gate ? gateTimeToMs(gate.adFreeUntil) : null;
  const adUnlockUntilMs = gate ? gateTimeToMs(gate.adUnlockUntil) : null;
  // Server flags are authoritative (computed from the DB before serialisation);
  // the parsed timestamps are a defensive client re-check when a flag is
  // missing, and drive the countdown display.
  const adFreeActive =
    gate !== null &&
    (gate.passActive === true ||
      (gate.passActive == null && adFreeUntilMs !== null && adFreeUntilMs > nowTs));
  const windowActive =
    gate !== null &&
    (gate.windowActive === true ||
      (gate.windowActive == null && adUnlockUntilMs !== null && adUnlockUntilMs > nowTs));
  const windowRemainingMs =
    gate !== null && windowActive && adUnlockUntilMs !== null
      ? Math.max(0, adUnlockUntilMs - nowTs)
      : null;
  const windowRemainingLabel =
    windowRemainingMs !== null ? fmtRemaining(windowRemainingMs) : 'a short while';

  // Web parity: Jade Corridor ticket path — free entry (no buyIn, no ad),
  // keyed off the arena lookup so regional ids ("tier-8:EU") qualify too.
  const ticketOk = gate !== null && isJade && (gate.tickets ?? 0) > 0 && useTicket !== false;
  // Affordability guard (web parity): the Arena Entry join is offered only when
  // bankedChips >= buyIn (or a Jade ticket covers it).
  const canAfford = bankedChips >= buyIn;
  // proceed()/runAdFlow() read these synchronously (stable identities)
  const ticketOkRef = useRef(false);
  ticketOkRef.current = ticketOk;
  const affordRef = useRef(false);
  affordRef.current = canAfford || ticketOk;

  const proceed = useCallback(() => {
    playSfx('click');
    // Ticket-holder proceeds spend the Virtual Ticket (web gate parity)
    onProceed(ticketOkRef.current);
  }, [onProceed]);

  // Rewarded-ad flow — WEB PARITY (join-gate-modal.tsx runAdFlow):
  //  1. Mock mode (no AdMob configured / Expo Go): labeled TEST AD simulation
  //     (progress bar, ~3s) → POST /api/ads/mock-complete → gate refetch.
  //     The server 403s /api/ads/session for unconfigured clients, so the
  //     session call must NOT happen here (that dead-ended online joins —
  //     the game server then always answered JOIN with OP_ERROR 'ad_required').
  //  2. Real AdMob: session (platform android|ios) → showRewardedAd(nonce)
  //     → poll /api/ads/session?nonce= until the SSV callback credits it.
  const runAdFlow = useCallback(async () => {
    setError(null);
    if (useMockAds()) {
      // ── TEST AD simulation (web parity: ~3s amber progress bar) ──
      setPhase('watching');
      setMockProgress(0);
      for (let p = 0; p <= 100; p += 2) {
        setMockProgress(p);
        await sleep(60);
        if (!aliveRef.current || !visibleRef.current) return;
      }
      setPhase('crediting');
      setMockProgress(0);
      try {
        await apiJson('/api/ads/mock-complete', {
          method: 'POST',
          body: JSON.stringify({
            platform: Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web',
          }),
        });
      } catch {
        if (!aliveRef.current || !visibleRef.current) return;
        setPhase('gate');
        setError('Rewarded ad verification failed.');
        return;
      }
      if (!aliveRef.current || !visibleRef.current) return;
      // Gate refetch picks up the fresh 10-minute window (web fetchGate()).
      try {
        const g2 = await apiJson<GatePayload>('/api/ads/gate');
        if (!aliveRef.current || !visibleRef.current) return;
        setGate(g2);
      } catch {
        /* the reloadTick refetch below still runs */
      }
      haptic('cash');
      playSfx('cash');
      // Web parity (join-gate-modal.tsx): after the ad credit the modal STAYS
      // OPEN — the Join Arena button simply becomes enabled. No auto-proceed.
      setPhase('gate');
      setReloadTick((t) => t + 1);
      return;
    }
    setPhase('watching');
    try {
      const session = await apiJson<{ nonce?: string }>('/api/ads/session', {
        method: 'POST',
        body: JSON.stringify({ purpose: 'join', platform: Platform.OS === 'ios' ? 'ios' : 'android' }),
      });
      const nonce = typeof session?.nonce === 'string' ? session.nonce : '';
      if (!nonce) throw new Error('Ad session could not be started');
      const result = await showRewardedAd(nonce);
      if (!aliveRef.current || !visibleRef.current) return;
      if (result === 'failed') throw new Error('The ad failed to play — try again');
      setPhase('crediting');
      for (let attempt = 0; attempt < POLL_ATTEMPTS; attempt++) {
        await sleep(POLL_INTERVAL_MS);
        if (!aliveRef.current || !visibleRef.current) return;
        try {
          const st = await apiJson<{ credited?: boolean }>(
            `/api/ads/session?nonce=${encodeURIComponent(nonce)}`,
          );
          if (st?.credited === true) {
            if (!aliveRef.current || !visibleRef.current) return;
            haptic('cash');
            playSfx('cash');
            // Web parity: the modal stays open after credit — Join becomes
            // enabled via the refetched gate window. No auto-proceed.
            setPhase('gate');
            setReloadTick((t) => t + 1);
            return;
          }
        } catch {
          /* transient — keep polling */
        }
      }
      if (!aliveRef.current || !visibleRef.current) return;
      setPhase('gate');
      setError('Ad credit not confirmed yet — give the server a moment and try again.');
    } catch (e) {
      if (!aliveRef.current || !visibleRef.current) return;
      setPhase('gate');
      setError((e as Error).message || 'Ad flow failed');
    }
  }, [onProceed]);

  const busy = phase !== 'gate';

  const requestClose = () => {
    if (busy) return; // never strand the SSV credit mid-flow
    onClose();
  };

  const primary = (() => {
    if (!gate) return null;
    const adNeeded = !adFreeActive && !windowActive && gate.needsAd === true;
    // Web parity (join-gate-modal.tsx button tree):
    //  · Jade ticket wins when it is the only way in (can't afford, or no
    //    active window/pass) — free entry, never burns it needlessly.
    //  · While an ad is required the ONLY action is "Watch Ad to Unlock 10
    //    min" — Join Arena renders disabled with the web's explainer label.
    //    (The old native order offered a direct JOIN ARENA while needsAd was
    //    true, so the game server answered every join with 'ad_required' —
    //    that dead-end was the online-mode failure.)
    //  · With pass/window active (or no ad needed) an affordable Arena Entry shows
    //    the enabled JOIN ARENA.
    if (ticketOk && (!canAfford || (!adFreeActive && !windowActive))) {
      return { label: `JOIN WITH TICKET (${gate.tickets ?? 0}) — FREE ENTRY`, onPress: proceed };
    }
    if (adNeeded) {
      return { label: 'WATCH AD TO UNLOCK 10 MIN', onPress: () => void runAdFlow() };
    }
    if (canAfford) return { label: 'JOIN ARENA', onPress: proceed };
    // Web parity: no join button when the Arena Entry is unaffordable (hidden, not
    // merely disabled) — the player sees the insufficient-chips notice below.
    return null;
  })();

  // Web gate header: `Enter ${arena.name}` (fallback "Enter Arena") —
  // the bare arena name alone read like a label, not a call to action.
  const arenaName = arena ? `Enter ${arena.name}` : 'Enter Arena';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={requestClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={requestClose} />
        <View style={styles.card}>
          <Text style={styles.title}>{arenaName}</Text>
          {/* Web header parity: "Online · Arena Entry Xc" */}
          {arena ? (
            <Text style={styles.arenaMeta}>Online · Arena Entry {arena.buyIn.toLocaleString()}c</Text>
          ) : null}
          {loading ? <Loading label="CHECKING GATE…" /> : null}

          {!loading && !busy && error ? <Text style={styles.error}>{error}</Text> : null}

          {busy ? (
            <View style={{ gap: 10 }}>
              {phase === 'watching' ? (
                <>
                  {/* Web parity TEST AD screen: amber progress bar + countdown */}
                  <View style={styles.testAdFrame}>
                    <MicroLabel>TEST AD — REWARDED VIDEO</MicroLabel>
                    <View style={styles.testAdTrack}>
                      <View style={[styles.testAdFill, { width: `${mockProgress}%` }]} />
                    </View>
                    <Text style={styles.testAdMeta}>
                      {mockProgress < 100
                        ? `REWARDED AD — ${Math.max(1, Math.ceil((100 - mockProgress) / 33))}s`
                        : 'Reward earned!'}
                    </Text>
                  </View>
                  <Text style={styles.progress}>Unlocks a 10-minute free-join window…</Text>
                </>
              ) : (
                <>
                  <Loading />
                  <Text style={styles.progress}>Confirming credit with the server…</Text>
                </>
              )}
            </View>
          ) : null}

          {!loading && !busy && gate !== null ? (
            <>
              {adFreeActive ? (
                <View style={styles.stateBlock}>
                  <Text style={styles.headline}>No ads — you're covered</Text>
                  <Text style={styles.sub}>
                    Ad-Free Pass active until {fmtExpiry(adFreeUntilMs)} — no ads, straight in.
                  </Text>
                </View>
              ) : windowActive ? (
                <View style={styles.stateBlock}>
                  <Text style={styles.headline}>Ad window active — free joins for {windowRemainingLabel}</Text>
                  <Text style={styles.sub}>A previously watched ad unlocked this window.</Text>
                </View>
              ) : ticketOk ? (
                <View style={styles.stateBlock}>
                  <Text style={styles.headline}>Virtual Ticket available</Text>
                  <Text style={styles.sub}>
                    You hold {gate.tickets ?? 0} ticket{(gate.tickets ?? 0) === 1 ? '' : 's'} for this arena.
                  </Text>
                </View>
              ) : gate.needsAd === true ? (
                <View style={styles.needsAdBlock}>
                  <Text style={styles.needsAdText}>
                    Watch a short ad to unlock <Text style={{ fontWeight: '700', color: theme.slate100 }}>10 minutes</Text> of
                    arena entries. Ads only ever appear here — never during gameplay. Prefer zero ads? Go Ad-Free —
                    passes also include <Text style={{ fontWeight: '700', color: theme.info }}>free Jade Corridor tickets</Text>.
                  </Text>
                  {gate.mockAds === true ? <MicroLabel style={{ marginTop: 6 }}>DEV — MOCK AD FLOW</MicroLabel> : null}
                </View>
              ) : (
                <View style={styles.stateBlock}>
                  <Text style={styles.headline}>Gate clear</Text>
                  <Text style={styles.sub}>No ad is required right now.</Text>
                </View>
              )}

              {/* Web parity: join hidden when the Arena Entry exceeds the bank and
                  no Jade ticket covers it. Web copy verbatim. */}
              {!loading && !busy && primary === null ? (
                <View style={styles.insufficientBlock}>
                  <Text style={styles.insufficientTitle}>STAKE AMOUNT EXCEEDS BANK</Text>
                  <Text style={styles.insufficientText}>
                    Insufficient chips to enter this arena! Claim daily rewards or play lower stakes to rebuild.
                  </Text>
                  <Text style={styles.insufficientMeta}>
                    Bank {bankedChips.toLocaleString()}c · Arena Entry {buyIn.toLocaleString()}c
                  </Text>
                </View>
              ) : null}

              {/* Web button tree (join-gate-modal.tsx:406-455) — STACKED
                  full-width buttons, NO cancel row (the header X closes):
                  Watch Ad (gold) → Go Ad-Free (emerald outline) → Join Arena
                  (EMERALD bg) → Join with Ticket (amber outline). */}
              {gate.needsAd === true && !adFreeActive && !windowActive ? (
                <>
                  <GoldButton label="Watch Ad to Unlock 10 min" onPress={() => void runAdFlow()} />
                  {onGoAdFree ? (
                    <Pressable style={({ pressed }) => [styles.goAdFreeBtn, pressed && { opacity: 0.85 }]} onPress={onGoAdFree}>
                      <ShieldCheckIcon size={16} color={theme.emerald300} />
                      <Text style={styles.goAdFreeText}>Go Ad-Free — passes from $1.19 + free tickets</Text>
                    </Pressable>
                  ) : null}
                  {/* Web renders the Arena Entry Join button DISABLED with the
                      explainer label while the ad gate stands. */}
                  {canAfford ? (
                    <Pressable style={styles.joinDisabledBtn} disabled>
                      <Text style={styles.joinDisabledText}>Watch the ad to unlock joining</Text>
                    </Pressable>
                  ) : null}
                </>
              ) : (
                <>
                  {canAfford ? (
                    <Pressable style={({ pressed }) => [styles.joinBtn, pressed && { opacity: 0.9 }]} onPress={() => onProceed(false)}>
                      <Text style={styles.joinBtnText}>Join Arena</Text>
                    </Pressable>
                  ) : null}
                  {isJade && (gate.tickets ?? 0) > 0 ? (
                    <Pressable style={({ pressed }) => [styles.ticketBtn, pressed && { opacity: 0.9 }]} onPress={() => onProceed(true)}>
                      <TicketIcon size={16} color={theme.amber300} />
                      <Text style={styles.ticketBtnText}>
                        Join with Ticket ({gate.tickets ?? 0}) — free entry
                      </Text>
                    </Pressable>
                  ) : null}
                </>
              )}
            </>
          ) : null}

          {!loading && !busy && gate === null && error !== null ? (
            <View style={styles.btnRow}>
              <GhostButton label="CLOSE" onPress={onClose} style={{ flex: 1 }} />
              <GhostButton
                label="RETRY"
                onPress={() => setReloadTick((t) => t + 1)}
                style={{ flex: 1 }}
              />
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

// Theme-reactive stylesheet: module-scope StyleSheet.create bakes import-time
// (dark) token values forever — makeStyles + useStyles rebuilds on theme flip
// (JG1: hardcoded dark hexes/rgbas below are tokenized so light auto-flips).
function makeStyles() {
  return StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)', // bg-black/70
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16, // p-4
  },
  card: {
    width: '100%',
    backgroundColor: theme.slate900, // bg-slate-900 (light #ffffff)
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.slate700, // border-slate-700/60 (light #fde68a)
    padding: 20, // p-5
    gap: 10,
  },
  title: { color: theme.slate100, fontSize: 16, fontWeight: '700' }, // text-slate-100 (light #0f172a)
  arenaMeta: { color: theme.mutedForeground, fontSize: 12, marginTop: 2 }, // text-xs text-slate-400 mt-0.5
  legalSub: { color: theme.mutedForeground, fontSize: 11, lineHeight: 15 },
  headline: { color: theme.goldBright, fontWeight: '800', fontSize: 16 },
  sub: { color: theme.mutedForeground, fontSize: 12, lineHeight: 16 },
  stateBlock: {
    backgroundColor: theme.cardAlt,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 14,
    gap: 6,
  },
  insufficientBlock: {
    backgroundColor: 'rgba(239,68,68,0.08)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.30)',
    padding: 14,
    gap: 4,
  },
  insufficientTitle: { color: theme.danger, fontWeight: '800', fontSize: 13, letterSpacing: 0.5 },
  insufficientText: { color: theme.mutedForeground, fontSize: 12, lineHeight: 16 },
  insufficientMeta: { color: theme.foreground, fontSize: 11, fontWeight: '700' },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  error: { color: theme.danger, fontSize: 12 },
  progress: { color: theme.mutedForeground, fontSize: 12, textAlign: 'center' },
  // Web parity TEST AD simulation chrome (join-gate-modal.tsx mock screen)
  testAdFrame: {
    backgroundColor: theme.cardAlt,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 14,
    gap: 8,
    alignItems: 'center',
  },
  testAdTrack: {
    alignSelf: 'stretch',
    height: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)',
    overflow: 'hidden',
  },
  testAdFill: { height: '100%', backgroundColor: '#f59e0b' },
  testAdMeta: { color: theme.mutedForeground, fontSize: 11, fontWeight: '700' },

  // ── Web-stacked buttons (join-gate-modal.tsx:406-455) ──
  needsAdBlock: {
    backgroundColor: theme.border, // bg-slate-800/60 → rgba(30,41,59,x) semantic (light #fde68a)
    borderWidth: 1,
    borderColor: theme.slate700, // border-slate-700 (light #fde68a)
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  needsAdText: { color: theme.slate300, fontSize: 12, lineHeight: 17 }, // text-slate-300 (light #1e293b)
  goAdFreeBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.4)',
    backgroundColor: 'rgba(16,185,129,0.1)',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  goAdFreeText: { color: theme.emerald300, fontSize: 12, fontWeight: '700' }, // text-emerald-300 (light #047857)
  joinDisabledBtn: {
    width: '100%',
    alignItems: 'center',
    backgroundColor: '#10b981',
    opacity: 0.4,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  joinDisabledText: { color: theme.slate950, fontSize: 14, fontWeight: '700' }, // text-slate-950 on emerald-500
  joinBtn: {
    width: '100%',
    alignItems: 'center',
    backgroundColor: '#10b981',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  joinBtnText: { color: theme.slate950, fontSize: 14, fontWeight: '700' }, // text-slate-950 on emerald-500
  ticketBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: 'rgba(251,191,36,0.6)',
    backgroundColor: 'rgba(245,158,11,0.1)',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  ticketBtnText: { color: theme.amber300, fontSize: 14, fontWeight: '700' }, // text-amber-300 (light #B45309)
  });
}

export default JoinGateModal;
