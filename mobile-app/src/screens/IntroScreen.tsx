// ============================================================================
// IntroScreen.tsx — cold-start intro video (web intro-video.tsx port, v4)
// APP-FIRST DESIGN — decided with the product owner (see session log):
//
//   EXPECTED BEHAVIOR (the spec this file implements):
//    1. User opens the app → the intro video starts playing IMMEDIATELY
//       (muted picture; the sound is a separate track, see below).
//    2. The intro sting starts AT THE SAME MOMENT, synced to the video (v4:
//       the sting is deferred until the video is actually rendering frames —
//       see the SYNC RULE below).
//    3. The theme music starts BEHIND the sting, ducked to 12% volume, and
//       ramps back to 40% when the sting/intro ends.
//    4. NO GATES, on any platform: there is no "Unmute & Enter Game" button,
//       no "ENTER GAME" screen and no "tap anywhere to play the sound"
//       caption. The previous builds rendered the WEBSITE's browser-gate UX
//       (intro-video.tsx lines 194-210) — wrong for an app.
//    5. After the intro ends (or Skip after 2s) the login/dashboard flow
//       continues automatically — no skip required to move on.
//
//   v4 CHANGES (user-reported: "hard refresh loads the intro slowly" +
//   "intro sound does not align with the intro video"):
//
//    A. HARD-REFRESH SLOW LOAD → Cache-API source. The bundled 3.5 MB mp4
//       was fetched over HTTP every time; a hard refresh bypasses the HTTP
//       cache and re-downloaded it on EVERY visit. The video is now served
//       from the browser's Cache API storage (caches.open('naagmoney-intro-
//       v1')), which a hard refresh does NOT clear: first visit downloads
//       once, every later visit — including hard refreshes — plays from
//       local storage instantly. Native keeps the bundled asset (no change).
//
//    B. SOUND/PICTURE DESYNC → the sting now starts on the FIRST REAL FRAME.
//       v3 called playIntroAudio(player.currentTime) on mount; on a cold
//       load the video was still buffering at 0:00, so the sting started
//       from 0 while the picture only appeared seconds later — sound ahead
//       of video. SYNC RULE (v4): if the video has not actually rendered
//       (currentTime < 0.05 and no frame has advanced yet), startSound()
//       DEFERS; a 250 ms watcher fires it the moment frames really advance,
//       using the video's exact currentTime as the sting offset. Result:
//       sound and picture always start together, on every network speed.
//
//   WHY v2 FAILED (root cause, 4+ attempts):
//    - The web port NEVER called player.play() on mount. The website's
//      intro-video.tsx explicitly calls v.play() + retries (lines 102-127);
//      the ported component only set muted/loop. Result: the video sat
//      frozen on frame 1, playToEnd never fired, the 22s fallback never
//      fired (readyToPlay DID set readyRef), and the only way forward was
//      the Skip button → "no video intro showing / login only after skip".
//    - Previous attempts (4dcfebe, 8912ce9) ported the WEBSITE's gate UX
//      instead of the app behavior, so the gate kept reappearing.
//
//   AUDIO TRANSPORT (unchanged from v2 — it was already correct):
//    - intro.mp4 carries NO audio track (ffmpeg -an, website parity) — sound
//      comes from the pre-decoded WebAudio sting (web) / bundled expo-audio
//      player (native). The muted <video> never triggers a "Now Playing"
//      media notification; WebAudio BufferSources never do either.
//    - Native (iOS/Android app): no autoplay policy exists → sting + theme
//      start directly on open, zero gestures, zero buttons.
//    - Web preview: Chrome allows MUTED video autoplay (always) and allows
//      unmuted audio after the user has interacted with the origin (MEI /
//      any click). If sound is blocked on a fresh browser we do NOT show
//      any gate — an INVISIBLE one-shot gesture listener starts the sting
//      (synced to the video position) + ducked theme on the first tap/press
//      anywhere, which Chrome always permits. No gate UI is ever rendered.
//
//  LATE-TAP GUARD: if sound starts after ~80% of the video, picture + sting
//  restart from 0 — the sting's last 3 seconds are near-silent (measured
//  -30..-37 dB), so a synced tail would sound like "no intro sound".
// ============================================================================

import React, { useEffect, useRef, useState } from 'react';
import {
  AppState,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/components/AppText';
import { monoFamily } from '@/lib/fonts';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useVideoPlayer, VideoView } from 'expo-video';
import {
  duckMusic,
  getIntroAudioTime,
  initAudioMode,
  playIntroAudio,
  preloadIntroAudio,
  seekIntroAudio,
  setMusicOverride,
  startMusic,
  stopIntroAudio,
  unduckMusic,
  unlockAudio,
} from '@/lib/audio';
import { getSettings } from '@/lib/settings';

// Static require of the bundled asset (Metro resolves require → asset; the
// video carries no audio track — same as the web's ffmpeg -an intro.mp4)
const INTRO_VIDEO_SRC = require('../../assets/intro.mp4');

// v4A: browser Cache-API bucket for the intro video. A hard refresh bypasses
// the HTTP cache but NOT Cache-API storage — after the first visit the mp4
// plays from a local blob on every load, hard refresh included.
const INTRO_CACHE_NAME = 'naagmoney-intro-v1';

// Web timings (intro-video.tsx): skip after 2s; complete if the video never
// reaches readyToPlay within 22s ("16s video + 6s buffer").
const SKIP_DELAY_MS = 2000;

// HARD-COMPLETION SAFETY NET (the "intro then blank forever" report): expo-video's
// playToEnd event is not guaranteed on every browser — a video that plays to its
// end but never fires the event leaves the user on a black VideoView forever,
// and a video that STALLS mid-play (slow network / backgrounded tab) never fires
// it either. The watcher below now completes the intro when:
//   1. currentTime reaches the last ~0.35s of the track (missed playToEnd),
//   2. playback has not advanced for INTRO_STALL_MS while it should be playing
//      (mid-play stall recovery),
//   3. the intro has been mounted for INTRO_HARD_DEADLINE_MS no matter what
//      (absolute belt — the intro can never trap the app again).
const INTRO_STALL_MS = 6000;
const INTRO_HARD_DEADLINE_MS = 45000;
// Web: was 22s ("16s video + 6s buffer") when the mp4 came over the network
// every load. Now the video plays from the Cache-API blob after the first
// visit (v4A) — 3.4MB local. A video that isn't readyToPlay within 8s is
// effectively dead (slow-network worst case still covers 2-3x); completing
// early beats a long black screen (the "intro then blank" report).
const VIDEO_LOAD_FALLBACK_MS = 8000;

// INTRO SYNC FIX (2026-12-03): transport-lock for sting + picture (NATIVE
// only — web starts the sting with a sample-accurate WebAudio offset).
// On native the sting is a separate audio player: between reading the video
// position and the player actually sounding, the video keeps advancing, so
// the sting landed a constant ~0.2-0.4s behind the picture and NEVER caught
// up (the "slight mismatch in intro video and audio" report). While the
// sting sounds, a small watcher re-seeks it to the video's exact position
// whenever they drift apart — and it runs right after the sting starts so
// the initial seek+start latency is corrected within one tick.
const INTRO_SYNC_CHECK_MS = 250;
const INTRO_SYNC_DRIFT_SEC = 0.12;
// 80% of the 16s video: past this point the sting tail is near-silent, so a
// late sound start restarts picture + sound from 0 instead of playing the tail.
const LATE_TAP_RESTART_AT_SEC = 12.8;

// ── v4A: resolve the video source BEFORE creating the player ────────────────
// Web: cache-hit → blob URL (instant, survives hard refresh); miss → fetch
// once, store in the cache, play from the blob; any failure → the plain
// bundled URL (previous behavior). Native: the bundled asset, immediately.
// While the lookup runs (~tens of ms on a hit) a plain black screen shows —
// the intro is black anyway, so nothing visibly changes.
function useIntroVideoSource(): string | number | null {
  const [src, setSrc] = useState<string | number | null>(() =>
    Platform.OS === 'web' ? null : INTRO_VIDEO_SRC,
  );

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let alive = true;
    // Hard deadline: never hold the intro hostage to the cache lookup.
    const deadline = setTimeout(
      () => setSrc((cur) => cur ?? (INTRO_VIDEO_SRC as string)),
      1500,
    );
    void (async () => {
      try {
        const url = INTRO_VIDEO_SRC as string;
        if (typeof caches !== 'undefined') {
          const cache = await caches.open(INTRO_CACHE_NAME);
          let resp = await cache.match(url);
          if (!resp) {
            const net = await fetch(url);
            if (net.ok) {
              void cache.put(url, net.clone()).catch(() => undefined);
              resp = net;
            }
          }
          if (alive && resp && resp.ok) {
            const blob = await resp.blob();
            if (alive && blob.size > 0) {
              setSrc(URL.createObjectURL(blob));
              return;
            }
          }
        }
      } catch {
        /* fall through to the plain URL */
      }
      if (alive) setSrc(INTRO_VIDEO_SRC as string);
    })();
    return () => {
      alive = false;
      clearTimeout(deadline);
    };
  }, []);

  return src;
}

export function IntroScreen({ onComplete }: { onComplete: () => void }) {
  const source = useIntroVideoSource();
  if (source === null) {
    // Source resolving (web cache lookup, <1.5 s by deadline) — paint black.
    return <View style={styles.fill} />;
  }
  return <IntroStage key="intro-stage" source={source} onComplete={onComplete} />;
}

function IntroStage({
  source,
  onComplete,
}: {
  source: string | number;
  onComplete: () => void;
}) {
  const [canSkip, setCanSkip] = useState(false);
  const insets = useSafeAreaInsets();
  // Mirrors web introSkippedRef — guards double completion (end after skip).
  const doneRef = useRef(false);
  // Mirrors web readyState >= 2 — the 22s fallback only fires when the video
  // never became playable.
  const readyRef = useRef(false);
  // Whether the sting is confirmed sounding (auto-played, or started by the
  // invisible first-gesture fallback). Ref, not state — no gate UI exists
  // anymore, nothing renders from it.
  const soundStartedRef = useRef(false);
  // v4B SYNC RULE state: whether the video has actually rendered a frame
  // (currentTime advanced past 0.1s) and whether a start attempt is deferred
  // until that happens.
  const advancedRef = useRef(false);
  const soundPendingRef = useRef(false);
  // Autoplay-policy gate: once a sound attempt resolves "blocked", stop the
  // 4 Hz retry storm until the next REAL user gesture (each blocked attempt
  // logs a browser warning and burns main-thread time on weak devices).
  const soundBlockedRef = useRef(false);
  // Hard-completion watchdog state: last observed video time + when it last
  // advanced (stall detection) and the mount timestamp (absolute deadline).
  const lastVideoTimeRef = useRef(0);
  const lastAdvanceAtRef = useRef(0);
  const mountedAtRef = useRef(0);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const player = useVideoPlayer(source, (p) => {
    // Web: v.muted = true (video is silent; audio comes from the sting).
    // A muted <video> never triggers the media notification (web parity).
    p.muted = true;
    p.loop = false;
  });

  // INTRO SYNC FIX (2026-12-03): transport-lock watcher — keeps the sting
  // locked to the video's exact position (native only). See the header
  // comment at INTRO_SYNC_CHECK_MS.
  const driftTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopDriftCorrection = () => {
    if (driftTimerRef.current) {
      clearInterval(driftTimerRef.current);
      driftTimerRef.current = null;
    }
  };
  const startDriftCorrection = () => {
    if (driftTimerRef.current || doneRef.current) return;
    // Immediate FIRST correction: the sting just started slightly behind the
    // picture (watcher poll + seekTo + player start latency) — pull it to the
    // video position right now instead of waiting one full interval.
    const correctOnce = () => {
      if (doneRef.current) {
        stopDriftCorrection();
        return;
      }
      let vt = -1;
      try {
        vt = player.currentTime ?? -1;
      } catch {
        vt = -1;
      }
      const at = getIntroAudioTime();
      if (vt < 0 || at === null) return;
      if (Math.abs(at - vt) > INTRO_SYNC_DRIFT_SEC) seekIntroAudio(vt);
    };
    correctOnce();
    driftTimerRef.current = setInterval(correctOnce, INTRO_SYNC_CHECK_MS);
  };

  const finish = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    stopDriftCorrection();
    // Web handleIntroEnd: stopIntroAudio() → pause video → unlockAudio().
    stopIntroAudio();
    try {
      player.pause();
    } catch {
      /* ignore */
    }
    // The sting is over → restore full theme volume (the site forgot this
    // ramp; the app does it so the lobby/login music is audible again).
    unduckMusic();
    // Web parity: keeps the theme flowing if the context is already running
    // (idempotent when sound never started — resume fails without a gesture).
    unlockAudio();
    onCompleteRef.current();
  };

  // Shared sound start — used by the mount-time autoplay attempt, the frame
  // watcher, AND the invisible first-gesture fallback. Idempotent via
  // soundStartedRef.
  const startSound = () => {
    if (doneRef.current || soundStartedRef.current) return;
    let offset = 0;
    try {
      offset = player.currentTime ?? 0;
    } catch {
      offset = 0;
    }
    // v4B SYNC RULE: the sting must never run ahead of the picture. If the
    // video has not actually rendered its first frames yet, defer — the
    // watcher below fires startSound() on the first real frame, so sound and
    // video start together even when the file is still loading.
    if (offset < 0.05 && !advancedRef.current) {
      soundPendingRef.current = true;
      return;
    }
    soundPendingRef.current = false;
    // Arm the duck BEFORE the theme starts so the music gain node (web) /
    // player volume (native) is created AT the duck volume — removes the
    // brief full-volume blip the site had.
    if (getSettings().music) duckMusic();
    unlockAudio();
    setMusicOverride(true);
    // LATE-TAP GUARD (see header): past 80% the sting tail is silent —
    // restart picture + sting from 0 so the user always gets the full intro.
    if (offset > LATE_TAP_RESTART_AT_SEC) {
      offset = 0;
      try {
        player.currentTime = 0;
      } catch {
        /* ignore */
      }
    }
    try {
      if (!player.playing) void player.play();
    } catch {
      /* ignore */
    }
    void playIntroAudio(offset).then((started) => {
      if (doneRef.current) {
        stopIntroAudio();
        return;
      }
      if (started) {
        soundStartedRef.current = true;
        soundBlockedRef.current = false;
        // INTRO SYNC FIX: lock the sting to the picture from the moment it
        // sounds (native only — web needs no correction, see audio.ts).
        if (Platform.OS !== 'web') startDriftCorrection();
        // Web: startMusic() + duckMusic() AFTER playIntroAudio resolves —
        // the context is definitely running here.
        if (getSettings().music) {
          startMusic();
          duckMusic();
        }
      } else {
        // Autoplay-policy blocked. STOP the 4 Hz retry storm here — every
        // blocked attempt logs a browser AudioContext warning and burns
        // main-thread time on weak devices. The next REAL gesture clears
        // the gate and retries once.
        soundBlockedRef.current = true;
      }
      // Not started (web, no qualifying gesture yet): stay SILENT and show
      // nothing — the invisible gesture listener below retries on the next
      // tap/press/keypress. Chrome permits sound inside any real gesture.
    });
  };

  // ── Start sequence (web intro-video.tsx mount effect parity) ──────────────
  // Preload the sting, arm the music override, then TRY to auto-play the
  // sting straight away. If the video has not rendered yet, startSound only
  // DEFERS (v4B) — the watcher starts it exactly when the picture starts.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      // AuthProvider boots initAudioMode() in parallel; await it here so the
      // audio session/mode is ready (native) and the web gesture listeners
      // are registered before we attempt playback.
      await initAudioMode();
      if (cancelled) return;
      preloadIntroAudio(); // fetch+bytes now → decode happens on first play
      startSound();
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── FRAME WATCHER (v4B) ───────────────────────────────────────────────────
  // Fires the deferred sting on the first REAL frame (currentTime advancing),
  // using the video's exact position as the sting offset. Retry of a
  // blocked-sound start is GATED on soundBlockedRef (cleared by the
  // first-gesture listener) — no more 4 Hz AudioContext warning spam.
  // ALSO the hard-completion watchdog: completes the intro on missed
  // playToEnd, mid-play stalls, and an absolute deadline. The intro can
  // never trap the app on a black screen again.
  useEffect(() => {
    mountedAtRef.current = Date.now();
    lastAdvanceAtRef.current = Date.now();
    // Absolute belt: whatever happens below, the intro can never trap the app.
    const deadline = setTimeout(() => {
      if (!doneRef.current) finish();
    }, INTRO_HARD_DEADLINE_MS);
    const id = setInterval(() => {
      if (doneRef.current) {
        clearInterval(id);
        clearTimeout(deadline);
        return;
      }
      let t = 0;
      let playing = false;
      let dur = 0;
      try {
        t = player.currentTime ?? 0;
        playing = player.playing;
        dur = (player.duration as number | undefined) ?? 0;
      } catch {
        /* ignore */
      }
      if (t > 0.1) advancedRef.current = true;

      // (1) missed playToEnd: the picture reached the end of the track.
      if (dur > 1 && t >= dur - 0.35) {
        finish();
        return;
      }

      // (2) mid-play stall recovery: frames rendered before, and the position
      // has not advanced for a while. Covers BOTH a paused player (playing
      // flag false) and a buffering freeze (flag true, frames frozen).
      // Completing beats a wedged black intro.
      const now = Date.now();
      if (t > lastVideoTimeRef.current + 0.05) {
        lastVideoTimeRef.current = t;
        lastAdvanceAtRef.current = now;
      }
      if (readyRef.current && advancedRef.current && dur > 1 && t < dur - 1) {
        const frozenFor = now - lastAdvanceAtRef.current;
        if (
          (!playing && frozenFor > INTRO_STALL_MS) ||
          (playing && frozenFor > INTRO_STALL_MS * 2)
        ) {
          finish();
          return;
        }
      }

      if (
        !soundStartedRef.current &&
        !soundBlockedRef.current &&
        advancedRef.current &&
        (playing || t > 0.5)
      ) {
        startSound();
      }
    }, 250);
    return () => {
      clearInterval(id);
      clearTimeout(deadline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player]);

  // ── VIDEO AUTOPLAY (THE v2 ROOT-CAUSE FIX) ────────────────────────────────
  // The website calls v.play() on mount and retries on canplay/loadeddata
  // + a 1s timer ("fixes the blank screen on first load"). The old port
  // never played the video at all — it sat frozen on frame 1, playToEnd
  // never fired and login was reachable only via Skip. Muted autoplay is
  // always allowed by Chrome (and there is no policy at all on native).
  useEffect(() => {
    const tryPlay = () => {
      if (doneRef.current) return;
      try {
        if (!player.playing) void player.play();
      } catch {
        /* not ready yet — retries below cover it */
      }
    };
    tryPlay();
    const retry1 = setTimeout(tryPlay, 500);
    const retry2 = setTimeout(tryPlay, 1500);
    return () => {
      clearTimeout(retry1);
      clearTimeout(retry2);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player]);

  // Video events: end → complete (web onEnded); error → complete (web
  // onError); readyToPlay arms the 22s fallback check + one more play() try.
  useEffect(() => {
    const subs = [
      player.addListener('playToEnd', () => finish()),
      player.addListener('statusChange', (payload) => {
        if (payload.status === 'readyToPlay') {
          readyRef.current = true;
          try {
            if (!player.playing && !doneRef.current) void player.play();
          } catch {
            /* ignore */
          }
        }
        if (payload.status === 'error') finish();
      }),
    ];
    return () => subs.forEach((s) => s.remove());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player]);

  // ── INVISIBLE FIRST-GESTURE FALLBACK (web only) ───────────────────────────
  // When the browser blocked the autoplay attempt, the FIRST tap/press/key
  // anywhere starts the sting (synced to the video position) + the ducked
  // theme. No overlay, no button, no caption — the app must never show an
  // "unmute"/"enter game"/"tap anywhere" gate. Listeners clean up as soon
  // as the intro finishes; on native this effect is a no-op.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const opts: AddEventListenerOptions = { passive: true };
    const onGesture = () => {
      if (doneRef.current || soundStartedRef.current) return;
      // A real gesture unblocks audio — clear the retry gate and try once.
      soundBlockedRef.current = false;
      startSound();
    };
    window.addEventListener('pointerdown', onGesture, opts);
    window.addEventListener('touchstart', onGesture, opts);
    window.addEventListener('keydown', onGesture, opts);
    return () => {
      window.removeEventListener('pointerdown', onGesture, opts);
      window.removeEventListener('touchstart', onGesture, opts);
      window.removeEventListener('keydown', onGesture, opts);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Skip after 2s + complete if the video never got ready after 22s (web).
  useEffect(() => {
    const skipTimer = setTimeout(() => setCanSkip(true), SKIP_DELAY_MS);
    const fallback = setTimeout(() => {
      if (!readyRef.current && !doneRef.current) finish();
    }, VIDEO_LOAD_FALLBACK_MS);
    return () => {
      clearTimeout(skipTimer);
      clearTimeout(fallback);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Stop the intro sting when the app backgrounds (web visibilitychange
  // parity — AppState maps to visibilitychange on web; the theme keeps its
  // own lifecycle via the audio engine's handlers).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background' || s === 'inactive') {
        if (!doneRef.current) stopIntroAudio();
      }
    });
    return () => sub.remove();
  }, []);

  // Release the sting if the screen unmounts without finishing.
  useEffect(() => {
    return () => {
      stopDriftCorrection();
      stopIntroAudio();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={styles.fill}>
      {/* Full-screen black overlay + video (web: fixed inset-0 bg-black,
          object-contain). Starts playing via the autoplay effect above. */}
      <View style={StyleSheet.absoluteFill}>
        <VideoView
          player={player}
          style={styles.video}
          contentFit="contain"
          nativeControls={false}
          allowsPictureInPicture={false}
        />
      </View>

      {/* NO GATE UI — v2's "Unmute & Enter Game" backdrop is deliberately
          gone (app-first decision). Sound starts directly on native; on the
          web preview it starts on the first interaction anywhere. */}

      {/* Skip button (web: bottom-6 right-6, black/75 pill, "Skip ✕", mono).
          Appears after 2s; the intro also auto-completes at video end. */}
      {canSkip ? (
        <Pressable
          onPress={finish}
          accessibilityLabel="Skip intro"
          style={({ pressed }) => [
            styles.skipBtn,
            { bottom: insets.bottom + 24 },
            pressed && { opacity: 0.7 },
          ]}
        >
          <Text style={styles.skipText}>Skip ✕</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#000' },
  video: { flex: 1 },
  skipBtn: {
    position: 'absolute',
    right: 24,
    backgroundColor: 'rgba(0,0,0,0.75)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    borderRadius: 999,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  skipText: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 14,
    letterSpacing: 0,
    fontFamily: monoFamily('500'),
  },
});
