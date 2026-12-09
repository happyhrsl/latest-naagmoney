'use client';

/**
 * NaagMoney — Intro Video Component (reusable)
 *
 * Shows the intro video overlay with "Unmute & Enter Game" button.
 * Used by:
 * - AuthGate (logged-out users: intro → login form)
 * - page.tsx (logged-in users: intro → dashboard)
 *
 * Props:
 * - onComplete: () => void  → called when intro ends, is skipped, or errors
 *
 * The video (intro.mp4) has its audio track STRIPPED (ffmpeg -an) so the
 * <video> element doesn't trigger Chrome's "Now Playing" notification.
 * All sound comes from /audio/intro-audio.mp3 via Web Audio API.
 */

import { useEffect, useRef, useState } from 'react';
import {
  preloadIntroAudio,
  playIntroAudio,
  stopIntroAudio,
  unlockAudio,
  startMusic,
  duckMusic,
  setMusicOverride,
} from '@/lib/audio';
import { getSettings } from '@/lib/settings';

interface IntroVideoProps {
  onComplete: () => void;
}

export function IntroVideo({ onComplete }: IntroVideoProps) {
  const introVideoRef = useRef<HTMLVideoElement>(null);
  const introSkippedRef = useRef(false);
  // In PWA/App: sound auto-plays (no "Unmute" button needed).
  // On web: button shows (autoplay policy requires user gesture).
  const [introSoundOn, setIntroSoundOn] = useState(() => {
    if (typeof window === 'undefined') return false;
    const isPWA = window.matchMedia('(display-mode: fullscreen)').matches ||
                  window.matchMedia('(display-mode: standalone)').matches ||
                  window.matchMedia('(display-mode: minimal-ui)').matches;
    const isCapacitor = 'Capacitor' in window &&
      (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
    return isPWA || isCapacitor; // PWA/App → sound on immediately (no button)
  });
  const [canSkip, setCanSkip] = useState(false);

  // Preload the intro audio buffer on mount so playback is instant on gesture
  useEffect(() => {
    preloadIntroAudio();
  }, []);

  // Auto-start intro audio on ALL platforms (PWA, native, and web).
  // Chrome allows autoplay if the user has interacted with the domain
  // before. If blocked, playIntroAudio returns false → button shows.
  useEffect(() => {
    // Set musicOverride BEFORE playIntroAudio so syncMusic() (called by
    // unlockAudio on any click) can start music even if playIntroAudio fails.
    setMusicOverride(true);
    let cancelled = false;
    const raf = requestAnimationFrame(() => {
      const offset = introVideoRef.current?.currentTime ?? 0;
      playIntroAudio(offset).then((started) => {
        if (!cancelled && started) {
          if (introSkippedRef.current) {
            stopIntroAudio();
            return;
          }
          setIntroSoundOn(true);
          if (getSettings().music) {
            startMusic();
            duckMusic();
          }
        }
      });
    });
    return () => { cancelled = true; cancelAnimationFrame(raf); };
  }, []);

  // Stop intro audio when tab hidden / app backgrounded.
  // NOTE: Do NOT call stopMusic() here — that sets musicWanted=false, which
  // prevents music from restarting when the tab returns. The audio.ts
  // visibilitychange handler (in initAudio) already handles music stop/restart.
  useEffect(() => {
    const onVis = () => { if (document.hidden) stopIntroAudio(); };
    const onHide = () => stopIntroAudio();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onHide);
    };
  }, []);

  // Video autoplay: explicitly trigger v.play() on mount + buffer events.
  // Also retry play after a short delay if the first attempt fails (fixes
  // the "blank screen on first load" issue — the video isn't buffered yet
  // when v.play() is first called).
  useEffect(() => {
    const v = introVideoRef.current;
    if (!v) return;
    v.muted = true;
    v.defaultMuted = true;
    v.preload = 'auto';
    const startPlay = () => {
      const p = v.play();
      if (p !== undefined) {
        p.catch(() => {
          // Retry after 500ms — video may not be buffered yet on first load
          setTimeout(() => { v.play().catch(() => {}); }, 500);
        });
      }
    };
    startPlay();
    v.addEventListener('canplay', startPlay, { once: true });
    v.addEventListener('loadeddata', startPlay, { once: true });
    // Extra retry after 1s in case the above events don't fire
    const retryTimer = setTimeout(startPlay, 1000);
    return () => {
      v.removeEventListener('canplay', startPlay);
      v.removeEventListener('loadeddata', startPlay);
      clearTimeout(retryTimer);
    };
  }, []);

  // Skip button: enable after 2s + fallback if video fails after 22s
  // (was 15s for the old 9s video; now 22s for the new 16s video + 6s buffer)
  useEffect(() => {
    const skipTimer = setTimeout(() => setCanSkip(true), 2000);
    const fallback = setTimeout(() => {
      const v = introVideoRef.current;
      if (v && v.readyState < 2 && !introSkippedRef.current) handleEnd();
    }, 22000);
    return () => { clearTimeout(skipTimer); clearTimeout(fallback); };
  }, []);

  const handleEnd = () => {
    if (introSkippedRef.current) return;
    introSkippedRef.current = true;
    stopIntroAudio();
    // DO NOT clear musicOverride — keep music playing after intro ends.
    // musicOverride stays true until logout (setMusicAllowed(false) in
    // page.tsx also calls setMusicOverride(false)).
    const v = introVideoRef.current;
    if (v) {
      v.pause();
      v.currentTime = 0;
    }
    // Resume AudioContext + sync music to user's setting
    unlockAudio();
    onComplete();
  };

  const handleSkip = () => {
    handleEnd();
  };

  const handleUnmuteAndStart = () => {
    setIntroSoundOn(true);
    unlockAudio();
    setMusicOverride(true);
    const v = introVideoRef.current;
    const offset = v?.currentTime ?? 0;
    // Start music AFTER playIntroAudio resolves (context is definitely running)
    playIntroAudio(offset).then((started) => {
      if (started && getSettings().music) {
        startMusic();
        duckMusic();
      }
    });
  };

  return (
    <div
      onClick={handleUnmuteAndStart}
      className="fixed inset-0 z-[9999] bg-black flex items-center justify-center overflow-hidden cursor-pointer select-none"
    >
      <video
        ref={introVideoRef}
        src="/intro.mp4"
        autoPlay
        muted
        playsInline
        preload="auto"
        onEnded={handleEnd}
        onError={handleEnd}
        className="w-full h-full object-contain"
      />

      {/* "Unmute & Enter Game" button */}
      {!introSoundOn && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/40 backdrop-blur-[2px] transition-all duration-300">
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleUnmuteAndStart();
            }}
            className="group relative flex items-center gap-3 px-7 py-3.5 sm:px-9 sm:py-4 rounded-full bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-600 text-slate-950 font-black text-sm sm:text-base tracking-wider uppercase shadow-[0_0_35px_rgba(245,158,11,0.6)] hover:shadow-[0_0_55px_rgba(245,158,11,0.9)] hover:scale-105 active:scale-95 transition-all duration-300 pointer-events-auto border-2 border-yellow-300"
          >
            <span className="text-xl sm:text-2xl animate-bounce">🔊</span>
            <span className="drop-shadow-sm font-sans">Unmute &amp; Enter Game</span>
          </button>
          <p className="mt-3.5 text-xs sm:text-sm text-yellow-200/90 font-mono tracking-widest uppercase animate-pulse">
            Tap anywhere to play with sound
          </p>
        </div>
      )}

      {/* Skip button */}
      {canSkip && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            handleSkip();
          }}
          className="absolute bottom-6 right-6 bg-black/75 hover:bg-black/95 backdrop-blur-md border border-white/20 hover:border-yellow-400/50 rounded-full px-5 py-2.5 text-white/90 hover:text-white text-sm font-mono pointer-events-auto transition-all shadow-xl"
        >
          Skip ✕
        </button>
      )}
    </div>
  );
}
