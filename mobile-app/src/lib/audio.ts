// ============================================================================
// audio.ts — SFX + music + intro sting, TWO engines behind one facade
// ============================================================================
// WHY THIS FILE LOOKS LIKE THIS (root cause of every reported intro/music
// bug — "tried 4+ times, still broken"):
//
// The app used to play ALL audio through expo-audio. On native that is the
// right transport, but on the WEB expo-audio creates HTMLAudioElement
// instances — and the website deliberately NEVER does that. Three concrete
// failures came from that single difference:
//
//  1. MEDIA NOTIFICATION ("Now Playing" card in the tab / OS): long-running
//     HTMLAudioElements (73-min theme, 16s sting) trigger Chrome/Android's
//     media session. The site's audio.ts header states the fix: WebAudio
//     BufferSourceNodes only → "no 'Now Playing' notification on any
//     platform".
//
//  2. NO DUCKING ON iOS: Apple ignores programmatic HTMLMediaElement.volume
//     writes (reserved for the physical buttons — expo-audio even logs a
//     console warning when you try). duckMusic() was therefore a NO-OP on
//     iPhones, the theme kept playing at 100% and drowned the intro sting.
//     Desktop/Android ducked fine — which is exactly why the user saw
//     "sometimes it works, sometimes only the theme music". WebAudio
//     GainNodes are software-side and DO work on iOS.
//
//  3. FLAKY STING START: expo-audio's web player swallows media.play()
//     rejections internally (emits a status event instead of throwing), so
//     autoplay-block detection needed "is it actually playing?" probes and
//     player-recreate hacks that raced against browser gesture rules
//     (pointerdown vs touchend vs click). The website's engine needs none
//     of that: playIntroAudio() returns a definitive boolean — AudioContext
//     resume inside the gesture either succeeds or it does not.
//
// FIX: on web, run the WEBSITE'S EXACT ENGINE (1:1 port of
// venom-arena-client/src/lib/audio.ts): chunked BufferSource theme player
// with GainNode ducking (0.4 → 0.12 ramp), procedural oscillator SFX,
// noise-based boost, and a pre-decoded one-shot intro sting. Zero
// HTMLAudioElements → no media notification, iOS ducking works, unlock is
// deterministic.
//
// NATIVE keeps expo-audio (no browser autoplay policy, volume control
// works, no MediaSession is configured → no OS media notification).
// ============================================================================

import { AppState, Platform } from 'react-native';
import { getSettings, subscribeSettings } from '@/lib/settings';
import { storage } from '@/lib/storage';
import { API_BASE_URL } from '@/config/env';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';

const IS_WEB = Platform.OS === 'web';

export type SfxName = 'click' | 'eat' | 'kill' | 'death' | 'cash';

// ─────────────────────────────────────────────────────────────────────────────
// WEB ENGINE — 1:1 port of venom-arena-client/src/lib/audio.ts (WebAudio).
// No HTMLAudioElement anywhere → no media notification, iOS-safe ducking.
// ─────────────────────────────────────────────────────────────────────────────

const MUSIC_SRC = '/audio/theme.mp3';
const CHUNK_SIZE = 256 * 1024; // 256KB — the site's mobile-tuned chunk size
const MUSIC_VOLUME = 0.4;
const MUSIC_DUCK_VOLUME = 0.12;
const MUSIC_POSITION_KEY = 'naagmoney_music_position';
// EXACT RESUME (v2): stores {c: chunk index, o: offset INSIDE the chunk,
// p: absolute seconds}. The legacy seconds-only key forced the resume math
// to map seconds → chunks with a 128 kbps ESTIMATE, which could land a chunk
// off (audible jump), and its ">= 95% of track" guess DELETED the saved
// position whenever the real listening position was deep into the 73-minute
// theme — the "music sometimes starts over instead of continuing" bug.
// v2 resume is byte-exact and positions are NEVER deleted.
const MUSIC_POSITION_V2_KEY = 'naagmoney_music_position_v2';
const MUSIC_SIZE_KEY = 'naagmoney_music_size';
const MUSIC_POSITION_SAVE_INTERVAL = 15000;

// S8 (2026-12-06 iPhone audit — site port): full-body stream mode tuning.
// The web engine (used on Platform.OS === 'web', i.e. the app's browser
// build — including iOS WKWebView) fetches theme chunks with a Range header.
// WebKit on iPhone answers those with HTTP 200 + the FULL 67MB body, which
// the old code fed straight into decodeAudioData (a 73-minute decode that
// fails/OOMs on phones) AND cached before decoding — one such response
// poisoned that chunk forever. S8 mirrors the site's fix: detect the
// Range-stripping engine from response headers, stream the file ONCE into
// a preallocated buffer (bytes playable progressively), slice every future
// chunk from memory, and never touch Range again this session.
const FULL_BODY_STREAM_WAIT_MS = 240000;
const STREAM_POLL_MS = 200;

let ctx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let sfxBus: GainNode | null = null;
let webInitialized = false;
let lastClickAt = 0;
let lastEatAt = 0;
let lastKillAt = 0;

function ensureCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    try {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      masterGain = ctx.createGain();
      masterGain.gain.value = 0.9;
      masterGain.connect(ctx.destination);
      sfxBus = ctx.createGain();
      sfxBus.gain.value = 1.0;
      sfxBus.connect(masterGain);
    } catch {
      return null;
    }
  }
  return ctx;
}

// ── Web music state ──────────────────────────────────────────────────────────

let musicGainNode: GainNode | null = null;
let musicCurrentSrc: AudioBufferSourceNode | null = null;
let musicCurrentChunk = 0;
let musicStartTime = 0;
let musicStartOffset = 0;

let musicWanted = false;
let musicDucked = false;
let webMusicAllowed = false;
let webMusicOverride = false;
let musicStarting = false;

let musicFileLength = 0;
// S8 full-body stream state (see the constants block above):
let musicFullBody: ArrayBuffer | null = null; // preallocated buffer, fills progressively
let musicRangeIgnored = false; // engine proven to answer Range fetches with 200 + full body
let musicFullBodyStream: Promise<boolean> | null = null; // single-flight full download
let musicStreamLen = 0; // leading bytes of musicFullBody currently valid
let musicChunks: AudioBuffer[] = [];
let musicChunkBytes: (ArrayBuffer | null)[] = [];
let chunkDurations: number[] = [];
let musicPositionSaveTimer: ReturnType<typeof setInterval> | null = null;
// Generation token for cancelling in-progress startMusicNode/playChunk
// (site "FIX RACE B": stopMusicNode increments it to cancel async starts).
let musicStartGen = 0;

async function fetchMusicFileSize(): Promise<number> {
  if (musicFileLength > 0) return musicFileLength;
  const cached = storage.getItem(MUSIC_SIZE_KEY);
  if (cached) {
    const len = parseInt(cached, 10);
    if (len > 0) {
      musicFileLength = len;
      return musicFileLength;
    }
  }
  try {
    const resp = await fetch(`${API_BASE_URL}${MUSIC_SRC}`, { method: 'HEAD' });
    const len = parseInt(resp.headers.get('content-length') || '0', 10);
    if (len > 0) {
      musicFileLength = len;
      storage.setItem(MUSIC_SIZE_KEY, String(len));
      return musicFileLength;
    }
  } catch {
    /* fall through */
  }
  try {
    const resp = await fetch(`${API_BASE_URL}${MUSIC_SRC}`, { headers: { Range: 'bytes=0-0' } });
    const cr = resp.headers.get('content-range') || '';
    const match = cr.match(/\/(\d+)/);
    if (match) {
      const len = parseInt(match[1], 10);
      if (len > 0) {
        musicFileLength = len;
        storage.setItem(MUSIC_SIZE_KEY, String(len));
        try { void resp.body?.cancel(); } catch {
          /* harmless */
        }
        return musicFileLength;
      }
    }
    // S8d: a Range-stripping engine (iPhone WebKit) answers this 1-byte
    // request with 200 + the FULL 67MB body and NO content-range header.
    // The old code fell through with size 0 (music could never start) while
    // the body kept downloading. Read the size from content-length instead
    // and cancel the body immediately — the file arrives via the S8 stream.
    if (resp.status === 200) {
      const cl = parseInt(resp.headers.get('content-length') || '0', 10);
      try {
        void resp.body?.cancel();
      } catch {
        /* harmless */
      }
      if (cl > 0) {
        musicFileLength = cl;
        storage.setItem(MUSIC_SIZE_KEY, String(cl));
        return musicFileLength;
      }
    }
    try {
      void resp.body?.cancel();
    } catch {
      /* harmless */
    }
  } catch {
    /* give up */
  }
  return 0;
}

/** S8: single-flight streaming download of the WHOLE theme file into a
 *  preallocated buffer (no Range header — honest engines never call this;
 *  only a proven Range-stripping engine reaches full-body mode). Bytes
 *  become playable progressively: musicStreamLen grows as the reader
 *  delivers, so chunk 0 can start after the first ~256KB. Resolves true
 *  when the buffer is complete; on failure state resets so a later attempt
 *  re-streams from byte 0 into the same buffer (same content — idempotent).
 *  No short timeout: this replaces the old read-whole-67MB-body path. */
function fetchMusicFullBody(): Promise<boolean> {
  if (musicFileLength > 0 && musicFullBody && musicStreamLen >= musicFileLength) {
    return Promise.resolve(true);
  }
  if (musicFullBodyStream) return musicFullBodyStream;
  musicFullBodyStream = (async () => {
    try {
      const totalLen = musicFileLength || (await fetchMusicFileSize());
      if (totalLen === 0) return false;
      if (!musicFullBody) musicFullBody = new ArrayBuffer(totalLen);
      const u8 = new Uint8Array(musicFullBody);
      musicStreamLen = 0;
      const resp = await fetch(`${API_BASE_URL}${MUSIC_SRC}`);
      if (!resp.ok) {
        try {
          void resp.body?.cancel();
        } catch {
          /* harmless */
        }
        return false;
      }
      const reader = resp.body?.getReader();
      if (!reader) {
        const body = await resp.arrayBuffer();
        if (body.byteLength !== totalLen) return false;
        u8.set(new Uint8Array(body));
        musicStreamLen = totalLen;
        return true;
      }
      for (;;) {
        const { done, value } = await reader.read();
        if (value && value.byteLength > 0) {
          const room = Math.max(0, totalLen - musicStreamLen);
          const n = Math.min(value.byteLength, room);
          if (n > 0) u8.set(value.subarray(0, n), musicStreamLen);
          musicStreamLen += n;
        }
        if (done) break;
      }
      return musicStreamLen >= totalLen;
    } catch {
      return false;
    } finally {
      musicFullBodyStream = null;
    }
  })();
  return musicFullBodyStream;
}

/** S8: resolve once the streaming buffer holds this chunk's full byte range.
 *  Polls musicStreamLen; bounded by FULL_BODY_STREAM_WAIT_MS so a dead
 *  network can never wedge the chain. If the stream itself fails, resolves
 *  null immediately (fail fast — no point polling a dead download). */
function waitForStreamBytes(chunkIndex: number, expectedLen: number, stream: Promise<boolean>): Promise<ArrayBuffer | null> {
  return new Promise((resolve) => {
    const start = chunkIndex * CHUNK_SIZE;
    const need = start + expectedLen;
    const deadline = Date.now() + FULL_BODY_STREAM_WAIT_MS;
    let settled = false;
    const finish = (v: ArrayBuffer | null) => {
      if (settled) return;
      settled = true;
      resolve(v);
    };
    const poll = () => {
      if (settled) return;
      if (musicFullBody && musicStreamLen >= need) {
        finish(musicFullBody.slice(start, start + expectedLen));
        return;
      }
      if (Date.now() > deadline) {
        finish(null);
        return;
      }
      setTimeout(poll, STREAM_POLL_MS);
    };
    void stream.then((ok) => {
      if (settled) return;
      if (!ok) {
        finish(null); // stream failed — the next gesture/watchdog retry re-streams
        return;
      }
      if (musicFullBody && musicStreamLen >= need) {
        finish(musicFullBody.slice(start, start + expectedLen));
      }
    });
    poll();
  });
}

async function loadChunk(chunkIndex: number): Promise<AudioBuffer | null> {
  if (musicChunks[chunkIndex]) return musicChunks[chunkIndex];
  const c = ensureCtx();
  if (!c) return null;

  const totalLen = musicFileLength || (await fetchMusicFileSize());
  if (totalLen === 0) return null;
  const start = chunkIndex * CHUNK_SIZE;
  if (start >= totalLen) return null; // past EOF (bad size cache) — caller wraps to chunk 0
  const end = Math.min(start + CHUNK_SIZE - 1, totalLen - 1);
  const expectedLen = end - start + 1;
  const isLastChunk = end === totalLen - 1;

  // Cached bytes are only trusted when their length matches the requested
  // range (site FIX M3: a truncated/poisoned response is dropped and
  // re-fetched instead of failing decode FOREVER).
  let arr: ArrayBuffer | null = musicChunkBytes[chunkIndex] ?? null;
  if (arr && !isLastChunk && arr.byteLength !== expectedLen) arr = null;

  if (!arr && musicFullBody && musicStreamLen >= end + 1) {
    // S8: full body already in memory (streaming buffer with this chunk's
    // bytes valid, or a legacy retained 200 body) — slice locally, zero
    // network.
    arr = musicFullBody.slice(start, end + 1);
  }

  if (!arr && musicRangeIgnored) {
    // S8: this engine ignores Range headers (proven once — iPhone WebKit).
    // Stream the whole file ONCE (single-flight) and wait for this chunk's
    // bytes; every future chunk of the session is sliced from that buffer
    // with zero network.
    const stream = fetchMusicFullBody();
    arr = await waitForStreamBytes(chunkIndex, expectedLen, stream);
    if (!arr) return null;
  }

  if (!arr) {
    try {
      const resp = await fetch(`${API_BASE_URL}${MUSIC_SRC}`, {
        headers: { Range: `bytes=${start}-${end}` },
      });
      if (!resp.ok && resp.status !== 206) return null;
      // S8a: inspect the HEADERS before touching the body. A 200 whose
      // content-length equals the WHOLE file means the engine ignored the
      // Range header (iPhone WebKit) and a 67MB body is incoming — reading
      // it here and handing it to decodeAudioData is the old fatal behavior
      // (73-minute decode that fails/OOMs on phones, plus a poisoned byte
      // cache). Cancel that response and switch to full-body stream mode.
      if (resp.status === 200 && musicFileLength > 0) {
        const cl = parseInt(resp.headers.get('content-length') || '0', 10);
        if (cl === musicFileLength) {
          musicRangeIgnored = true; // permanent for this session
          try {
            void resp.body?.cancel();
          } catch {
            /* harmless */
          }
          const stream = fetchMusicFullBody();
          arr = await waitForStreamBytes(chunkIndex, expectedLen, stream);
        }
      }
      if (!arr) {
        const body = await resp.arrayBuffer();
        if (resp.status === 200 && body.byteLength === totalLen) {
          // Legacy S7 path: engine returned the full body but content-length
          // was not usable for the header check — retain it (every future
          // chunk is served from memory) and slice the requested range.
          musicFullBody = body;
          musicStreamLen = body.byteLength;
          musicRangeIgnored = true;
          arr = body.slice(start, end + 1);
        } else {
          arr = body;
        }
      }
    } catch {
      return null;
    }
  }
  if (!arr) return null;

  if (c.state === 'suspended') {
    try {
      await c.resume();
    } catch {
      /* try anyway */
    }
  }

  // FIX (site M3 port): cache bytes ONLY after a successful decode — one
  // truncated/corrupt response must not poison this chunk forever.
  try {
    const buf = await c.decodeAudioData(arr.slice(0));
    musicChunks[chunkIndex] = buf;
    chunkDurations[chunkIndex] = buf.duration;
    musicChunkBytes[chunkIndex] = arr;
    return buf;
  } catch {
    return null;
  }
}

function getMusicPosition(): number {
  const c = ensureCtx();
  if (!c) return 0;
  // GUARD: once the source node is gone (stopped), musicStartTime/chunk
  // counters are stale — computing from them yields a HUGE bogus position
  // (ctx.currentTime counts from context creation). Callers that save the
  // position after a stop would then overwrite the good saved value with
  // garbage. Not playing → nothing to report (saveMusicPosition skips 0).
  if (!musicCurrentSrc) return 0;
  const elapsedInChunk = c.currentTime - musicStartTime;
  let cumDuration = 0;
  for (let i = 0; i < musicCurrentChunk; i++) {
    cumDuration += chunkDurations[i] || 0;
  }
  return cumDuration + musicStartOffset + elapsedInChunk;
}

function saveMusicPosition(): void {
  try {
    const c = ensureCtx();
    if (!c || !musicCurrentSrc) return; // not playing — nothing exact to save
    const elapsedInChunk = c.currentTime - musicStartTime;
    const pos = getMusicPosition();
    if (pos > 0) {
      // Legacy seconds key (kept in sync for any old reader).
      storage.setItem(MUSIC_POSITION_KEY, String(pos));
      // v2 exact pair — resume continues from THIS chunk at THIS offset.
      storage.setItem(
        MUSIC_POSITION_V2_KEY,
        JSON.stringify({
          c: musicCurrentChunk,
          o: musicStartOffset + elapsedInChunk,
          p: pos,
        }),
      );
    }
  } catch {
    /* harmless */
  }
}

function playChunk(chunkIndex: number, offsetSeconds = 0): void {
  const c = ensureCtx();
  if (!c || !musicGainNode) {
    musicStarting = false;
    return;
  }
  const myGen = musicStartGen; // cancel check after the async gap

  loadChunk(chunkIndex).then((buf) => {
    if (myGen !== musicStartGen) return;
    if (!buf || !musicWanted) {
      musicStarting = false;
      return;
    }
    if (musicCurrentSrc) {
      try {
        musicCurrentSrc.stop();
      } catch {
        /* already stopped */
      }
      try {
        musicCurrentSrc.disconnect();
      } catch {
        /* harmless */
      }
    }

    const src = c.createBufferSource();
    src.buffer = buf;
    src.connect(musicGainNode!);
    musicCurrentSrc = src;
    musicStarting = false;
    musicCurrentChunk = chunkIndex;
    musicStartTime = c.currentTime;
    musicStartOffset = offsetSeconds;

    const totalLen = musicFileLength;
    const maxChunk = totalLen > 0 ? Math.ceil(totalLen / CHUNK_SIZE) : 1;
    const nextChunk = chunkIndex + 1 >= maxChunk ? 0 : chunkIndex + 1;
    if (!musicChunks[nextChunk]) void loadChunk(nextChunk);

    // Evict old chunks (keep current + next + chunk 0) — site memory guard.
    const evictChunk = chunkIndex - 2;
    if (evictChunk >= 0 && evictChunk !== 0) {
      musicChunks[evictChunk] = undefined as unknown as AudioBuffer;
      musicChunkBytes[evictChunk] = null;
    }
    for (let i = 1; i < chunkIndex - 1; i++) {
      musicChunks[i] = undefined as unknown as AudioBuffer;
      musicChunkBytes[i] = null;
    }

    src.onended = () => {
      try {
        src.disconnect();
      } catch {
        /* harmless */
      }
      if (musicCurrentSrc === src) {
        musicCurrentSrc = null;
        if (musicWanted) playChunk(nextChunk, 0);
      }
    };

    src.start(0, offsetSeconds);

    // Persist immediately at every chunk start (crash / tab-close loses at
    // most this chunk, never the whole position).
    saveMusicPosition();

    if (musicPositionSaveTimer) clearInterval(musicPositionSaveTimer);
    musicPositionSaveTimer = setInterval(saveMusicPosition, MUSIC_POSITION_SAVE_INTERVAL);
  }).catch(() => {
    musicStarting = false;
  });
}

async function startMusicNode(): Promise<void> {
  const c = ensureCtx();
  if (!c || !masterGain) return;
  if (musicCurrentSrc) return; // already playing
  if (musicStarting) return; // already starting

  musicStarting = true;
  const myGen = ++musicStartGen;

  if (!musicGainNode) {
    musicGainNode = c.createGain();
    musicGainNode.gain.value = musicDucked ? MUSIC_DUCK_VOLUME : MUSIC_VOLUME;
    musicGainNode.connect(masterGain);
  }

  await fetchMusicFileSize();
  if (myGen !== musicStartGen) {
    musicStarting = false;
    return;
  }

  let startChunk = 0;
  let startOffset = 0;
  let savedPosSec = 0;
  try {
    const totalChunks = musicFileLength > 0 ? Math.ceil(musicFileLength / CHUNK_SIZE) : 0;
    const v2raw = storage.getItem(MUSIC_POSITION_V2_KEY);
    if (v2raw) {
      // EXACT RESUME (v2) — no estimates, nothing deleted. See the key's
      // comment block for the "starts over" bug this replaces.
      const v2 = JSON.parse(v2raw) as { c?: number; o?: number; p?: number };
      const c2 = typeof v2.c === 'number' ? v2.c : -1;
      const o2 = typeof v2.o === 'number' ? v2.o : -1;
      if (
        c2 >= 0 && o2 >= 0 &&
        (totalChunks === 0 || c2 < totalChunks)
      ) {
        startChunk = c2;
        startOffset = o2;
        savedPosSec = typeof v2.p === 'number' && v2.p > 0 ? v2.p : 0;
      }
    } else {
      // Legacy seconds-only save (pre-v2 installs): estimate mapping, but the
      // position is NEVER deleted anymore — a deep position starts from the
      // FINAL chunk and the real onended wrap loops naturally within seconds.
      const saved = storage.getItem(MUSIC_POSITION_KEY);
      if (saved) {
        savedPosSec = parseFloat(saved);
        if (savedPosSec > 0 && musicFileLength > 0) {
          const estTotalDuration = (musicFileLength * 8) / 128000;
          const estChunkDuration = estTotalDuration / totalChunks;
          if (savedPosSec >= estTotalDuration) {
            startChunk = Math.max(0, totalChunks - 1);
            startOffset = 0;
          } else {
            startChunk = Math.min(Math.floor(savedPosSec / estChunkDuration), totalChunks - 1);
            startOffset = Math.max(0, savedPosSec - startChunk * estChunkDuration);
          }
        }
      }
    }
  } catch {
    /* storage not available */
  }

  const chunksToLoad = startChunk === 0 ? [0] : [0, startChunk];
  try {
    const loadPromise = Promise.all(chunksToLoad.map((idx) => loadChunk(idx)));
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('chunk load timeout')), 10000),
    );
    await Promise.race([loadPromise, timeoutPromise]);
    if (myGen !== musicStartGen) {
      musicStarting = false;
      return;
    }
    if (musicWanted && !musicCurrentSrc) {
      // Clamp against the REAL chunk duration once it is known (guards
      // corrupt/stale saves from starting a chunk at its very end — the
      // source would end instantly and the wrap would "restart" the theme).
      const startDur = chunkDurations[startChunk];
      if (startDur && (startOffset < 0 || startOffset >= startDur * 0.98)) {
        startOffset = 0;
      }
      if (startChunk > 0 && chunkDurations[startChunk] && savedPosSec > 0) {
        let cumDur = 0;
        for (let i = 0; i < startChunk; i++) cumDur += chunkDurations[i] || 0;
        const exact = savedPosSec - cumDur;
        if (exact >= 0 && exact <= chunkDurations[startChunk]) startOffset = exact;
      }
      playChunk(startChunk, startOffset);
    } else {
      musicStarting = false;
    }
  } catch {
    musicStarting = false;
  }
}

function stopMusicNode(): void {
  musicStartGen++;
  if (musicPositionSaveTimer) {
    clearInterval(musicPositionSaveTimer);
    musicPositionSaveTimer = null;
  }
  saveMusicPosition();
  if (musicCurrentSrc) {
    try {
      musicCurrentSrc.stop();
    } catch {
      /* already stopped */
    }
    try {
      musicCurrentSrc.disconnect();
    } catch {
      /* harmless */
    }
    musicCurrentSrc = null;
  }
  musicStartTime = 0;
  musicStartOffset = 0;
}

function webStartMusic(): void {
  musicWanted = true;
  const c = ensureCtx();
  if (c && c.state === 'suspended') {
    c.resume()
      .then(() => {
        void startMusicNode();
      })
      .catch(() => undefined);
  } else {
    void startMusicNode();
  }
}

function webStopMusic(): void {
  musicWanted = false;
  stopMusicNode();
}

function webSyncMusic(): void {
  if ((webMusicAllowed || webMusicOverride) && getSettings().music) webStartMusic();
  else webStopMusic();
}

function webSetMusicAllowed(allowed: boolean): void {
  webMusicAllowed = allowed;
  if (allowed) {
    // Start ATTEMPT right away. On a fresh page load (e.g. the Google OAuth
    // return reloads the whole document) the AudioContext is suspended until
    // the first gesture — the resume inside webStartMusic then fails silently
    // and the global first-gesture listener (webUnlockAudio) starts the theme
    // on the first tap. Browsers with audio activation / MEI start instantly.
    webStartMusic();
    return;
  }
  if (!webMusicOverride) webStopMusic();
}

function webSetMusicOverride(override: boolean): void {
  webMusicOverride = override;
  if (!override && !webMusicAllowed) webStopMusic();
}

function webDuckMusic(): void {
  musicDucked = true;
  if (musicGainNode && ctx) {
    // GainNode ramp — WORKS on iOS Safari (element volume does not).
    musicGainNode.gain.linearRampToValueAtTime(MUSIC_DUCK_VOLUME, ctx.currentTime + 0.3);
  }
}

function webUnduckMusic(): void {
  musicDucked = false;
  if (musicGainNode && ctx) {
    musicGainNode.gain.linearRampToValueAtTime(MUSIC_VOLUME, ctx.currentTime + 0.3);
  }
}

function webPreloadMusic(): void {
  if (musicFileLength === 0) {
    void fetchMusicFileSize().then(() => {
      void loadChunk(0);
    });
  }
}

function webUnlockAudio(): void {
  if (typeof window === 'undefined') return;
  const c = ensureCtx();
  if (!c) return;
  if (c.state === 'suspended') {
    c.resume()
      .then(() => {
        webSyncMusic();
        void tryDecodeIntroEarly();
      })
      .catch(() => undefined);
    return;
  }
  webSyncMusic();
  void tryDecodeIntroEarly();
}

// ── Web SFX (procedural — the site's oscillator envelopes) ───────────────────

function blip(
  freqFrom: number,
  freqTo: number,
  dur: number,
  peak: number,
  type: OscillatorType,
  when = 0,
): void {
  if (!ctx || !sfxBus) return;
  const t = ctx.currentTime + when;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqFrom, t);
  if (freqTo !== freqFrom) osc.frequency.exponentialRampToValueAtTime(Math.max(freqTo, 1), t + dur);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(g);
  g.connect(sfxBus);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

function webPlaySfx(kind: SfxName): void {
  if (!ctx || !sfxBus) return;
  if (!getSettings().sound) return;
  const now = ctx.currentTime;
  switch (kind) {
    case 'click': {
      if (now - lastClickAt < 0.05) return;
      lastClickAt = now;
      blip(800, 600, 0.05, 0.04, 'square');
      break;
    }
    case 'eat': {
      if (now - lastEatAt < 0.03) return;
      lastEatAt = now;
      blip(400 + Math.random() * 200, 600 + Math.random() * 200, 0.08, 0.05, 'sine');
      break;
    }
    case 'kill': {
      if (now - lastKillAt < 0.1) return;
      lastKillAt = now;
      blip(200, 50, 0.3, 0.08, 'sawtooth');
      blip(400, 100, 0.2, 0.06, 'square', 0.05);
      break;
    }
    case 'death': {
      blip(300, 50, 0.5, 0.1, 'sawtooth');
      blip(150, 30, 0.6, 0.08, 'triangle', 0.1);
      break;
    }
    case 'cash': {
      blip(600, 900, 0.1, 0.06, 'sine');
      blip(900, 1200, 0.15, 0.05, 'sine', 0.08);
      blip(1200, 1500, 0.2, 0.04, 'sine', 0.16);
      break;
    }
  }
}

// ── Web boost (filtered noise loop — the site's "air cutting" whoosh) ────────

let boostNoiseSrc: AudioBufferSourceNode | null = null;
let boostFilter: BiquadFilterNode | null = null;
let boostGain: GainNode | null = null;
let boostNoiseBuf: AudioBuffer | null = null;

function getBoostNoiseBuf(): AudioBuffer | null {
  if (!ctx) return null;
  if (boostNoiseBuf) return boostNoiseBuf;
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  boostNoiseBuf = buf;
  return buf;
}

function webSetBoostActive(active: boolean): void {
  if (!ctx || !sfxBus) return;
  if (active && !boostNoiseSrc) {
    if (!getSettings().sound) return;
    try {
      const buf = getBoostNoiseBuf();
      if (!buf) return;
      boostNoiseSrc = ctx.createBufferSource();
      boostNoiseSrc.buffer = buf;
      boostNoiseSrc.loop = true;
      boostFilter = ctx.createBiquadFilter();
      boostFilter.type = 'bandpass';
      boostFilter.Q.value = 1.2;
      boostGain = ctx.createGain();
      const now = ctx.currentTime;
      boostFilter.frequency.setValueAtTime(600, now);
      boostFilter.frequency.linearRampToValueAtTime(1800, now + 1.2);
      boostGain.gain.setValueAtTime(0.0, now);
      boostGain.gain.linearRampToValueAtTime(0.06, now + 0.15);
      boostNoiseSrc.connect(boostFilter);
      boostFilter.connect(boostGain);
      boostGain.connect(sfxBus);
      boostNoiseSrc.start();
    } catch {
      /* harmless */
    }
  } else if (!active && boostNoiseSrc) {
    try {
      boostNoiseSrc.stop();
      boostNoiseSrc.disconnect();
      boostFilter?.disconnect();
      boostGain?.disconnect();
    } catch {
      /* harmless */
    }
    boostNoiseSrc = null;
    boostFilter = null;
    boostGain = null;
  }
}

// ── Web intro sting (pre-decoded one-shot BufferSource — site parity) ────────
// Bundled asset: on web, Metro resolves the require to a same-origin URL.

let introArrayBuffer: ArrayBuffer | null = null;
let introBuffer: AudioBuffer | null = null;
let introSrcNode: AudioBufferSourceNode | null = null;
let introFetchPromise: Promise<ArrayBuffer | null> | null = null;
let introAssetMissing = false;

// eslint-disable-next-line @typescript-eslint/no-require-imports
const WEB_INTRO_SRC = require('../../assets/intro-audio.mp3') as string;

async function fetchIntroArrayBuffer(): Promise<ArrayBuffer | null> {
  if (introArrayBuffer) return introArrayBuffer;
  if (introAssetMissing) return null;
  if (introFetchPromise) return introFetchPromise;
  introFetchPromise = (async () => {
    try {
      const resp = await fetch(WEB_INTRO_SRC);
      if (resp.status === 404) {
        introAssetMissing = true;
        return null;
      }
      if (!resp.ok) return null;
      const arr = await resp.arrayBuffer();
      introArrayBuffer = arr;
      return arr;
    } catch {
      return null;
    } finally {
      introFetchPromise = null;
    }
  })();
  return introFetchPromise;
}

function webPreloadIntroAudio(): void {
  if (introArrayBuffer || introAssetMissing || introFetchPromise) return;
  void fetchIntroArrayBuffer();
}

// Decode the sting EARLY (as soon as the context runs) so the first synced
// start has no decode gap — the sting joins the video within milliseconds
// of the frame watcher firing instead of one decode later.
async function tryDecodeIntroEarly(): Promise<void> {
  const c = ensureCtx();
  if (!c || c.state !== 'running' || introBuffer || introAssetMissing) return;
  const arr = await fetchIntroArrayBuffer();
  if (!arr) return;
  try {
    introBuffer = await c.decodeAudioData(arr.slice(0));
  } catch {
    /* lazy decode on first play */
  }
}

async function webPlayIntroAudio(offsetSeconds = 0): Promise<boolean> {
  const c = ensureCtx();
  if (!c || !masterGain) return false;
  // CRITICAL (site comment): resume the context FIRST — inside the user
  // gesture. decodeAudioData on a suspended context can hang; a rejected
  // resume means the browser blocked autoplay → return false → the caller
  // shows the "Unmute & Enter Game" overlay. Deterministic, no probes.
  if (c.state === 'suspended') {
    try {
      await c.resume();
    } catch {
      /* ignore */
    }
  }
  if (c.state !== 'running') return false;
  if (introSrcNode) return true; // already playing
  if (introAssetMissing) return false;

  let buf = introBuffer;
  if (!buf) {
    const arr = await fetchIntroArrayBuffer();
    if (!arr) return false;
    try {
      buf = await c.decodeAudioData(arr.slice(0));
      introBuffer = buf;
    } catch {
      return false;
    }
  }
  if (introSrcNode) return true; // re-check after the async gap
  const offset = Math.max(0, Math.min(offsetSeconds, buf.duration - 0.05));
  try {
    const src = c.createBufferSource();
    src.buffer = buf;
    src.connect(masterGain);
    src.start(0, offset);
    src.onended = () => {
      try {
        src.disconnect();
      } catch {
        /* harmless */
      }
      if (introSrcNode === src) introSrcNode = null;
    };
    introSrcNode = src;
    return true;
  } catch {
    return false;
  }
}

function webStopIntroAudio(): void {
  if (introSrcNode) {
    try {
      introSrcNode.stop();
    } catch {
      /* already stopped */
    }
    try {
      introSrcNode.disconnect();
    } catch {
      /* harmless */
    }
    introSrcNode = null;
  }
}

function webStopMusicForAccountSwitch(): void {
  // USER REQUIREMENT (application, overrides the website's behavior):
  // sign-out / account switch must NOT reset the theme. The old sequence
  // (stop → DELETE the saved position → re-sync) made the theme "start over
  // for a few seconds" and left the login screen silent — the exact bug the
  // user kept reporting. The app now keeps the music playing across account
  // changes and keeps the saved position, so the login-screen sound toggle
  // (and the next sign-in) continues from where the lobby left off.
  // AuthProvider.logout() also no longer clears the music override — the
  // signed-out screen keeps the theme, exactly like the pre-sign-in screen.
  saveMusicPosition();
}

function webOnSettingsChanged(): void {
  webSyncMusic();
  if (!getSettings().sound) webSetBoostActive(false);
}

async function webInitAudioMode(): Promise<void> {
  if (webInitialized || typeof window === 'undefined') return;
  webInitialized = true;
  webPreloadMusic();
  webPreloadIntroAudio();

  // Unlock on ANY first gesture (site parity — App.tsx registers its own
  // redundant listeners; unlockAudio is idempotent).
  const opts: AddEventListenerOptions = { passive: true };
  window.addEventListener('pointerdown', webUnlockAudio, opts);
  window.addEventListener('mousedown', webUnlockAudio, opts);
  window.addEventListener('touchstart', webUnlockAudio, opts);
  window.addEventListener('keydown', webUnlockAudio, opts);

  // Click SFX on interactive elements (site parity).
  document.addEventListener(
    'pointerdown',
    (e) => {
      const el = (e.target as Element | null)?.closest?.('button, a, [role="button"]');
      if (!el) return;
      if (el.hasAttribute('data-no-sfx')) return;
      webPlaySfx('click');
    },
    { passive: true },
  );

  // Tab switch: stop the music node (saves position); restart on return.
  // Do NOT set musicWanted=false — the site documented that as the
  // "music doesn't come back" bug.
  document.addEventListener('visibilitychange', () => {
    const c = ensureCtx();
    if (!c) return;
    if (document.hidden) {
      webSetBoostActive(false);
      webStopIntroAudio();
      stopMusicNode();
      try {
        c.suspend();
      } catch {
        /* harmless */
      }
    } else {
      try {
        c.resume().catch(() => undefined);
      } catch {
        /* harmless */
      }
      if (musicWanted && !musicCurrentSrc) {
        setTimeout(() => {
          if (musicWanted && !musicCurrentSrc) webSyncMusic();
        }, 200);
      }
    }
  });

  // Page unload (auth redirects, tab close): stop + save position.
  window.addEventListener('pagehide', () => {
    webSetBoostActive(false);
    stopMusicNode();
    webStopIntroAudio();
  });
}

// Verification/telemetry handle (web only, tiny): lets a test assert the
// real audio state instead of trusting that "it should work".
function webDebugState(): Record<string, unknown> {
  return {
    ctxState: ctx?.state ?? 'none',
    musicPlaying: !!musicCurrentSrc,
    musicDucked,
    musicVolume: musicGainNode ? musicGainNode.gain.value : null,
    musicWanted,
    override: webMusicOverride,
    allowed: webMusicAllowed,
    introPlaying: !!introSrcNode,
    introBufferReady: !!introBuffer,
  };
}
if (IS_WEB && typeof window !== 'undefined') {
  (window as unknown as { __nmAudio?: unknown }).__nmAudio = { debug: webDebugState };
}

// ─────────────────────────────────────────────────────────────────────────────
// NATIVE ENGINE — expo-audio (no browser autoplay policy; volume writes work;
// no MediaSession configured → no OS media notification).
// ─────────────────────────────────────────────────────────────────────────────

// Static requires of bundled wav assets (Metro resolves require → asset)
const SFX_SRC = {
  click: require('../../assets/sfx/click.wav'),
  eat: require('../../assets/sfx/eat.wav'),
  kill: require('../../assets/sfx/kill.wav'),
  death: require('../../assets/sfx/death.wav'),
  cash: require('../../assets/sfx/cash.wav'),
} as const;

const NATIVE_MUSIC_SRC = '/audio/theme.mp3';
const NATIVE_MUSIC_VOLUME = 0.4;
const NATIVE_MUSIC_DUCK_VOLUME = 0.12;
const NATIVE_MUSIC_URL_KEY = 'naagmoney_music_position';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const NATIVE_INTRO_SRC = require('../../assets/intro-audio.mp3');

let sfxPlayers: Partial<Record<SfxName, AudioPlayer>> = {};
let boostPlayer: AudioPlayer | null = null;
let boostActive = false;
let musicPlayer: AudioPlayer | null = null;
let natAudioUnlocked = false;
let natMusicAllowed = false;
// Web parity: during the intro the user isn't logged in yet (musicAllowed
// false, no gesture), but the theme should still play ducked behind the
// intro video. musicOverride bypasses audioUnlocked/musicAllowed for that
// window (kept on after the intro until logout).
let natMusicOverride = false;
// Duck ARMED BEFORE the music player exists (IntroScreen calls duckMusic()
// before the theme starts) — the player is then CREATED at the duck volume
// so the theme never blips at full volume behind the intro sting.
let natDuckWanted = false;
let natThrottles: Record<string, number> = {};
let introPlayer: AudioPlayer | null = null;
let musicPosTimer: ReturnType<typeof setInterval> | null = null;
/** Native AppState subscription (music resume fix — see natInitAudioMode). */
let appStateSub: { remove: () => void } | null = null;

function natInitAudioMode(): void {
  void (async () => {
    try {
      await setAudioModeAsync({
        playsInSilentMode: true,
        shouldPlayInBackground: false, // music stops when app backgrounds (web parity)
        interruptionMode: 'doNotMix',
      });
    } catch (e) {
      console.warn('[audio] setAudioModeAsync failed:', e);
    }
  })();

  // 2026-12-03 MUSIC RESUME FIX (owner: "close and open after hours →
  // restarts from the start"): three native app-state hooks —
  //   background/inactive → flush the REAL position NOW (the App.tsx global
  //     flush was calling the WEB saver — a no-op on native — and the 15s
  //     timer kept overwriting the stored position with 0 once the OS stopped
  //     the audio session);
  //   active → re-sync: if the player was stopped by the OS, natSyncMusic
  //     resumes playback (process alive) or re-creates it at the saved
  //     position (fresh session);
  //   the 5s interval save + the pos>0 guard make a kill-at-any-moment safe.
  if (appStateSub) appStateSub.remove();
  appStateSub = AppState.addEventListener('change', (s) => {
    if (s === 'background' || s === 'inactive') {
      natSaveMusicPosition();
    } else if (s === 'active') {
      void natSyncMusic();
    }
  });
}

/** Called on first user gesture — resumes the playback context. */
function natUnlockAudio(): void {
  natAudioUnlocked = true;
  void natSyncMusic();
}

function natSetMusicAllowed(allowed: boolean): void {
  natMusicAllowed = allowed;
  void natSyncMusic();
}

function natSetMusicOverride(override: boolean): void {
  natMusicOverride = override;
  void natSyncMusic();
}

function natStartMusic(): void {
  void natSyncMusic();
}

function ensureSfx(name: SfxName): AudioPlayer | null {
  try {
    let p = sfxPlayers[name];
    if (!p) {
      p = createAudioPlayer(SFX_SRC[name]);
      p.volume = 0.6;
      sfxPlayers[name] = p;
    }
    return p;
  } catch {
    return null;
  }
}

function natPlaySfx(name: SfxName, throttleMs = 60): void {
  if (!getSettings().sound) return;
  const now = Date.now();
  if (natThrottles[name] && now - natThrottles[name] < throttleMs) return;
  natThrottles[name] = now;
  const p = ensureSfx(name);
  if (!p) return;
  try {
    p.seekTo(0);
    void p.play();
  } catch {
    /* player busy — throttle protects us */
  }
}

function natSetBoostActive(active: boolean): void {
  if (active === boostActive) return;
  boostActive = active;
  try {
    if (active) {
      if (!getSettings().sound) return;
      if (!boostPlayer) {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        boostPlayer = createAudioPlayer(require('../../assets/sfx/boost.wav'));
        boostPlayer.volume = 0.35;
        boostPlayer.loop = true;
      }
      boostPlayer.seekTo(0);
      void boostPlayer.play();
    } else if (boostPlayer) {
      void boostPlayer.pause();
    }
  } catch {
    /* ignore */
  }
}

function natSaveMusicPosition(): void {
  try {
    if (musicPlayer) {
      const pos = musicPlayer.currentTime;
      // NEVER-GO-BACKWARDS GUARD (2026-12-03 music resume fix): when the app
      // is backgrounded with shouldPlayInBackground=false the OS can STOP the
      // audio session — a stopped player's currentTime reads 0. The 15s
      // position timer keeps firing in background, so it used to OVERWRITE
      // the good saved position with '0'. After Android killed the process
      // (the owner's "opened back after a few hours" case) the cold-boot
      // restore then read 0 and the theme restarted from the top. Only a
      // REAL listening position may land in storage.
      if (typeof pos === 'number' && isFinite(pos) && pos > 0) {
        storage.setItem(NATIVE_MUSIC_URL_KEY, String(Math.floor(pos)));
      }
    }
  } catch {
    /* ignore */
  }
}

async function natSyncMusic(): Promise<void> {
  // Web parity: (musicAllowed || musicOverride) && settings.music — the
  // override lets the theme start behind the intro; without it the normal
  // (audioUnlocked && musicAllowed) gate applies, unchanged.
  const want =
    (natAudioUnlocked && natMusicAllowed && getSettings().music) ||
    (natMusicOverride && getSettings().music);
  if (want) {
    try {
      if (!musicPlayer) {
        musicPlayer = createAudioPlayer(`${API_BASE_URL}${NATIVE_MUSIC_SRC}`);
        // Duck armed before creation → start ducked (intro-behind-sting).
        musicPlayer.volume = natDuckWanted ? NATIVE_MUSIC_DUCK_VOLUME : NATIVE_MUSIC_VOLUME;
        musicPlayer.loop = true;
        // RESUME FIX: seeking a STREAMED player before its source has loaded
        // is silently dropped (ExoPlayer/AVPlayer only accept seeks once the
        // media is ready), so wait for playbackStatusUpdate isLoaded, then
        // seek to the persisted position (resetting to 0 when at the very
        // end) and only then start playback.
        //
        // 2026-12-03 HARDENING: the seek is now VERIFIED (currentTime must
        // land within 90% of the target) and retried up to 3x with a buffer
        // pause between tries — ExoPlayer can reject the very first seek
        // while the stream is still opening its HTTP range. The saved
        // position is NEVER deleted on failure — the next sync retries it.
        // Only a REAL near-end position (≥95% of duration) restarts at 0.
        const saved = Number(storage.getItem(NATIVE_MUSIC_URL_KEY) ?? '0');
        const resumePos = isFinite(saved) && saved > 0 ? saved : 0;
        const resumeSub = musicPlayer.addListener('playbackStatusUpdate', (status) => {
          if (!status.isLoaded) return;
          resumeSub.remove();
          void (async () => {
            try {
              let target = resumePos;
              if (target > 0 && status.duration > 0 && target >= status.duration * 0.95) {
                target = 0; // near the end — restart from the top (web parity)
                storage.removeItem(NATIVE_MUSIC_URL_KEY);
              }
              if (target > 0 && musicPlayer) {
                // Verified seek + bounded retry (silent drop protection).
                for (let attempt = 0; attempt < 3; attempt++) {
                  try {
                    await musicPlayer.seekTo(target);
                    await new Promise((r) => setTimeout(r, attempt === 0 ? 120 : 600));
                    const at = musicPlayer.currentTime;
                    if (typeof at === 'number' && isFinite(at) && at >= target * 0.9) break;
                  } catch {
                    await new Promise((r) => setTimeout(r, 600));
                  }
                }
              }
            } catch {
              /* fall through — start from wherever the player landed */
            }
            try {
              if (musicPlayer && !musicPlayer.playing) void musicPlayer.play();
            } catch {
              /* ignore */
            }
          })();
        });
        void resumeSub;
        if (!musicPosTimer) {
          // 5s cadence (was 15s): the position survives even a fast
          // background→kill without relying on the background flush.
          musicPosTimer = setInterval(natSaveMusicPosition, 5000);
        }
      } else if (!musicPlayer.playing) {
        void musicPlayer.play();
      }
    } catch (e) {
      console.warn('[audio] music start failed:', e);
    }
  } else if (musicPlayer) {
    try {
      natSaveMusicPosition();
      void musicPlayer.pause();
    } catch {
      /* ignore */
    }
  }
}

function natDuckMusic(): void {
  natDuckWanted = true;
  if (musicPlayer) {
    try {
      musicPlayer.volume = NATIVE_MUSIC_DUCK_VOLUME;
    } catch {
      /* ignore */
    }
  }
}
function natUnduckMusic(): void {
  natDuckWanted = false;
  if (musicPlayer) {
    try {
      musicPlayer.volume = NATIVE_MUSIC_VOLUME;
    } catch {
      /* ignore */
    }
  }
}

function natStopMusicForAccountSwitch(): void {
  // USER REQUIREMENT — continuity across sign-out / account switch (see the
  // web twin above): do NOT pause/release the player, do NOT delete the
  // saved position. Just flush the current position so the next session
  // resumes where the user actually was.
  natSaveMusicPosition();
}

function natOnSettingsChanged(): void {
  void natSyncMusic();
}

// Native intro sting — bundled mp3 player (auto-plays without a gesture).
function natPreloadIntroAudio(): void {
  /* bundled asset — nothing to pre-fetch */
}

async function natPlayIntroAudio(offsetSeconds = 0): Promise<boolean> {
  try {
    if (introPlayer) {
      try {
        if (introPlayer.playing) return true; // already playing
        introPlayer.release();
      } catch {
        /* ignore */
      }
      introPlayer = null;
    }
    const p = createAudioPlayer(NATIVE_INTRO_SRC);
    introPlayer = p;
    try {
      const d = p.duration;
      const off = d > 0 ? Math.max(0, Math.min(offsetSeconds, d - 0.05)) : 0;
      await p.seekTo(off);
    } catch {
      /* seek dropped — start from 0 */
    }
    void p.play();
    return true;
  } catch {
    return false;
  }
}

function natStopIntroAudio(): void {
  try {
    if (introPlayer) {
      introPlayer.pause();
      introPlayer.release();
    }
  } catch {
    /* ignore */
  }
  introPlayer = null;
}

// INTRO SYNC FIX (2026-12-03): drift-correction primitives. The sting is a
// separate audio player while the picture is a separate (silent) video —
// between reading the video position and the player actually sounding, the
// video keeps advancing, and any decoder hiccup shifts the two apart
// permanently (the "slight mismatch in intro video and audio" report).
// The intro screen polls these every ~250ms and re-seeks the sting to the
// video position when they drift apart — the transport lock step.

/** Current playback position of the native intro sting (null if not loaded). */
function natGetIntroAudioTime(): number | null {
  try {
    if (!introPlayer) return null;
    const t = introPlayer.currentTime;
    return typeof t === 'number' && t >= 0 ? t : null;
  } catch {
    return null;
  }
}

/** Re-seek the native intro sting to the video position (clamped to length). */
function natSeekIntroAudio(seconds: number): void {
  try {
    if (!introPlayer) return;
    const d = introPlayer.duration;
    const t = d > 0 ? Math.max(0, Math.min(seconds, d - 0.05)) : Math.max(0, seconds);
    void introPlayer.seekTo(t);
  } catch {
    /* ignore */
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// FACADE — one public API, dispatched per platform. The settings subscription
// lives here so exactly ONE engine reacts to settings changes.
// ─────────────────────────────────────────────────────────────────────────────

subscribeSettings(() => {
  if (IS_WEB) webOnSettingsChanged();
  else natOnSettingsChanged();
});

export function initAudioMode(): Promise<void> {
  if (IS_WEB) return webInitAudioMode();
  natInitAudioMode();
  return Promise.resolve();
}

export function unlockAudio(): void {
  if (IS_WEB) webUnlockAudio();
  else natUnlockAudio();
}

export function setMusicAllowed(allowed: boolean): void {
  if (IS_WEB) webSetMusicAllowed(allowed);
  else natSetMusicAllowed(allowed);
}

export function setMusicOverride(override: boolean): void {
  if (IS_WEB) webSetMusicOverride(override);
  else natSetMusicOverride(override);
}

/** Start the theme now (intro path parity with the site's startMusic()). */
export function startMusic(): void {
  if (IS_WEB) webStartMusic();
  else natStartMusic();
}

export function duckMusic(): void {
  if (IS_WEB) webDuckMusic();
  else natDuckMusic();
}

export function unduckMusic(): void {
  if (IS_WEB) webUnduckMusic();
  else natUnduckMusic();
}

export function stopMusicForAccountSwitch(): void {
  if (IS_WEB) webStopMusicForAccountSwitch();
  else natStopMusicForAccountSwitch();
}

/** Save the theme position immediately (app backgrounding). */
export function flushMusicPosition(): void {
  if (IS_WEB) saveMusicPosition();
  else natSaveMusicPosition();
}

export function playSfx(name: SfxName, throttleMs = 60): void {
  if (IS_WEB) webPlaySfx(name);
  else natPlaySfx(name, throttleMs);
}

export function setBoostActive(active: boolean): void {
  if (IS_WEB) webSetBoostActive(active);
  else natSetBoostActive(active);
}

/** Pre-fetch/decode the intro sting so the first gesture plays it instantly. */
export function preloadIntroAudio(): void {
  if (IS_WEB) webPreloadIntroAudio();
  else natPreloadIntroAudio();
}

/**
 * Play the intro sting synced to the intro video (offset = video currentTime).
 * Resolves to a DEFINITIVE boolean: false means the browser blocked audio
 * (autoplay policy) → the caller shows the "Unmute & Enter Game" overlay.
 * No probes, no retries, no swallowed rejections — the flake the user kept
 * hitting is structurally gone.
 */
export function playIntroAudio(offsetSeconds = 0): Promise<boolean> {
  return IS_WEB ? webPlayIntroAudio(offsetSeconds) : natPlayIntroAudio(offsetSeconds);
}

/** Stop the intro sting (intro ended/skipped/tab hidden). */
export function stopIntroAudio(): void {
  if (IS_WEB) webStopIntroAudio();
  else natStopIntroAudio();
}

/** Current native intro-sting position (null on web — WebAudio starts are
 *  sample-accurate there, no drift correction needed). */
export function getIntroAudioTime(): number | null {
  return IS_WEB ? null : natGetIntroAudioTime();
}

/** Re-seek the native intro sting (no-op on web). */
export function seekIntroAudio(seconds: number): void {
  if (!IS_WEB) natSeekIntroAudio(seconds);
}
