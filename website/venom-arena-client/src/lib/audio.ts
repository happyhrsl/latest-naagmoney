// VA-AUDIO: SFX engine (procedural WebAudio) + music (chunked theme track).
//
// Design:
//  - SFX are synthesized with oscillators — no asset files, no decode
//    overhead, no GC churn.
//  - Theme music uses a chunked AudioBufferSourceNode player (no
//    HTMLAudioElement = no "Now Playing" notification on any platform).
//  - Music loops forever (73 min → restart from chunk 0).
//  - Position persists in localStorage across page reloads (Google auth).
//  - Tab switch: ctx.suspend/resume (node stays alive, no reload).
//  - syncMusic is called ONCE on first gesture, never again.
//
// 2026-12-02 MOBILE MUSIC AUDIT FIXES (user report: "no theme music on
// mobile Chrome; plays a few seconds then stops, repeatedly; desktop OK"):
//  FIX M1 — Music was stuck at 12% volume FOREVER after the intro: the
//           auth-gate comment claimed "unduckMusic() is called by
//           stopIntroAudio()" but it never was — unduckMusic had ZERO
//           callers in the codebase. After the intro ended, the theme kept
//           playing ducked to 12% (≈ -18dB), which on a phone speaker reads
//           as "no theme music". stopIntroAudio() now unducks, so any intro
//           end path (natural end, skip, tab-hide) restores full volume.
//  FIX M2 — The chunk chain had ZERO retries: playChunk() fires loadChunk()
//           when the current chunk ends; on any fetch/decode failure it just
//           gave up silently (musicStarting=false, return) and the music was
//           DEAD until the next tap. On a phone network this fires constantly
//           (256KB Range fetch every ~16s). loadChunk() now retries with
//           backoff + fetch/decode timeouts, and a 2s watchdog (initAudio)
//           restarts the chain if it ever dies silently again.
//  FIX M3 — Poisoned byte cache: fetched bytes were cached BEFORE decoding,
//           so one truncated response made that chunk fail FOREVER (every
//           retry replayed the same garbage bytes → deterministic decode
//           failure → music dead at the same spot every time, only
//           "recovering" after a page reload). Now: byte length is
//           validated, decode failures DROP the cached bytes so the next
//           attempt re-fetches fresh ones.
//  FIX M4 — startMusicNode mutex deadlock: stopMusicNode() during an
//           in-flight start (any tab-hide on mobile) bumped the generation
//           token and the in-flight playChunk bailed WITHOUT resetting
//           musicStarting — startMusicNode then early-returned forever
//           (`if (musicStarting) return`) and music was dead for the rest
//           of the session. stopMusicNode() now clears the mutex, and the
//           watchdog clears a stale one after 40s.
//  FIX M5 — Position drift: the periodic save timer kept running while the
//           chain was dead, and getMusicPosition() adds raw elapsed time —
//           so every silent second inflated the saved position. It is now
//           clamped to the current chunk's real duration, so a restart
//           retries the failed chunk instead of skipping ahead blindly.
//  FIX M6 — Position restore used an ESTIMATED chunk duration (assumed
//           128kbps CBR) to locate the resume chunk — wrong chunk/offset on
//           reload. Real chunk durations are now persisted to localStorage
//           as they are decoded and used for exact restore.
//  FIX M7 — Two chunks pre-loaded ahead (was one) to ride out short mobile
//           network stalls; startMusic() no longer aborts when the autoplay-
//           policy resume() rejects (nodes are scheduled on the suspended
//           context and begin the moment any later resume succeeds).
//
// 2026-12-03 iPhone AUDIT FIXES (user report: "music sometimes plays, sometimes
//  not, plays a few seconds then stops suddenly — worst on iPhone Safari and
//  Chrome"). Chrome/Android were largely healed by M1-M7; Safari/iOS has four
//  holes those fixes do not cover:
//  FIX S1 — iOS Safari exposes a NON-STANDARD AudioContext state 'interrupted'
//           (Siri, phone call, app switch, control center). Every check in
//           this file compared `state === 'suspended'`, so an interrupted
//           context was NEVER resumed — silence until page reload, and even
//           taps didn't fix it (unlockAudio missed the state too). All state
//           checks now use `!== 'running'`, which covers 'suspended' AND
//           'interrupted' on every browser.
//  FIX S2 — A source scheduled on a non-running context is SILENT and its
//           clock is frozen, so onended never fires and musicCurrentSrc stays
//           set forever — blocking startMusicNode (`if (musicCurrentSrc)
//           return`), the watchdog (`if (musicCurrentSrc) return`) AND taps
//           (unlockAudio → syncMusic → startMusic → early return). The
//           watchdog now detects "source exists but context is not running
//           while the page is visible" and forces a resume attempt every
//           cycle, so the frozen source plays the instant the context is
//           resumed (by the watchdog or by any tap via unlockAudio).
//  FIX S3 — Safari's decodeAudioData is STRICTER than Chrome's on partial
//           MP3 data (every 256KB Range chunk cuts mid-frame). One chunk that
//           Safari cannot decode turned into an ENDLESS LOOP: watchdog
//           restarts the chain at the saved position → lands on the same
//           dead chunk → fails → watchdog → repeat = "plays a few seconds
//           then stops, over and over". After 2 consecutive failures of the
//           SAME chunk index, the chain now SKIPS FORWARD to the next chunk
//           (wrapping to 0 past EOF) instead of retrying the dead one forever.
//  FIX S4 — decodeAudioData on a suspended/interrupted context can HANG
//           (Safari) — the comment on playIntroAudio already knew this. The
//           chunk decode path now SKIPS the decode attempt entirely while the
//           context is not running (after one resume attempt), keeps the
//           fetched bytes cached, and does NOT count it as a chunk failure —
//           the watchdog retries when the context is running again.
//
// 2026-12-06 iPhone AUDIT FIX S8 (user report after S5/S6/S7 shipped:
//  "music ALWAYS stops after 12-15 sec — never solved"). Symptom decoded:
//  the only sound an iPhone user hears at page open is the 16.8s intro
//  clip (or chunk 0 when the HTTP cache is warm); the THEME itself can
//  never survive its first chunk transition, because of the fetch path:
//  WebKit on iPhone (Safari AND Chrome-iOS — both are Apple's engine)
//  does not honor the Range header on fetch(): every 256KB chunk request
//  arrives as HTTP 200 with the FULL 67MB body. The chunk player's 8s
//  fetch timeout then ABORTS that download mid-flight (67MB needs 10-60s
//  on a phone network), so EVERY chunk load after the first fails — the
//  watchdog can only retry the same doomed fetch forever. Music = one
//  short stretch, then permanent silence. The S7 "retain the full body"
//  heal only helped when the 67MB landed inside the 8s window — it never
//  does on a phone, which is why the bug survived every previous fix.
//  FIX S8a — DETECT the Range-stripping engine from the response HEADERS
//           (status 200 + content-length == whole file) BEFORE reading the
//           body; cancel that doomed response and switch the session to
//           FULL-BODY STREAM MODE.
//  FIX S8b — FULL-BODY STREAM MODE: one single-flight fetch of the whole
//           file with NO short timeout, read as a stream into a
//           preallocated buffer whose bytes become playable PROGRESSIVELY
//           (chunk 0 starts after the first ~256KB ≈ 1-3s, not after the
//           full 67MB). Every future chunk is sliced from that buffer —
//           ZERO further network for the rest of the session, so the
//           chain can never die on a fetch again.
//  FIX S8c — waitForStreamBytes: if the play chain ever reaches a chunk
//           whose bytes have not streamed in yet, it WAITS (poll, bounded)
//           instead of failing — the stream (~1-2s per 256KB) runs many
//           chunks ahead of the 16.4s play clock, so this only blocks on a
//           badly stalled link.
//  FIX S8d — fetchMusicFileSize's Range fallback now reads the file size
//           from a 200's content-length (and cancels the body) instead of
//           downloading 67MB and finding no content-range header.
//  FIX S8e — the inline music-preload script no longer downloads a full
//           67MB body into a buffer the player would discard; it sets the
//           flag so the player streams once, from page boot.
//  NOTE — honest engines (desktop Chrome/Firefox/Safari-macOS, Android
//  Chrome: real 206 slices) NEVER enter full-body mode. Their code path
//  is byte-for-byte identical to before this fix.
//
// 2026-12-06 iPhone FIX S10 (user report after S9 shipped: "music still stops
//  at ~15-16 sec — exactly when the first 256KB chunk finishes playing"):
//  S8's full-body STREAM still runs through fetch() + decodeAudioData(). On
//  iPhone the stream stalls after its first ~256KB (WebKit kills long
//  fetch() streams under memory/JS pressure) → chunk 1 never decodes →
//  the music dies exactly at the chunk boundary, every time. fetch()-based
//  delivery of a 67MB file is unfixable on iOS — so on iPhone we stop
//  delivering bytes through JavaScript ENTIRELY and hand the file to
//  CoreMedia, which streams it natively:
//  FIX S10a — ELEMENT BACKEND: when the engine is proven Range-stripping
//           (musicRangeIgnored — boot script proof, header proof, or the
//           iOS WebKit UA as the deterministic fallback), the theme plays
//           from ONE reusable HTMLAudioElement (src=/audio/theme.mp3,
//           preload='metadata', loop, playsinline). iOS CoreMedia answers
//           <audio> with real 206 byte-range requests and near-zero JS
//           memory — the exact thing fetch() cannot do on iOS.
//  FIX S10b — ISOLATION: honest engines never flip musicRangeIgnored, so
//           the Desktop/Android 256KB Range chunk engine is untouched.
//           Every element branch is guarded by musicRangeIgnored (false on
//           desktop/Android) and el.pause() no-ops on the null element.
//  FIX S10c — FEATURE PARITY on the element path:
//           • exact position resume — el.currentTime restores the saved
//             timestamp (MUSIC_POSITION_KEY, same key the chunk engine
//             uses), saved by the same 15s interval + pagehide /
//             visibilitychange handlers;
//           • mute — el.muted syncs with the music setting (iOS ignores
//             programmatic volume; el.volume stays a best-effort fallback);
//           • intro hold — duckMusic() PAUSES the element during the
//             16.8s intro (volume ramps don't work on iOS), unduckMusic()
//             resumes it the instant the intro ends or is skipped;
//           • gesture unlock — el.play() is called inside unlockAudio()
//             (muted silent prime when the intro still holds) so the
//             element is unlocked for the whole session;
//           • 2s watchdog — retries el.play() when wanted+visible+paused
//             and LOGS el.error instead of swallowing it;
//           • no createMediaElementSource — the element never routes
//             through the WebAudio graph (silence/volume bugs on iOS).

import { getSettings, subscribeSettings } from './settings';

// ─── Constants ──────────────────────────────────────────────────────────────

const MUSIC_SRC = '/audio/theme.mp3';
const CHUNK_SIZE = 256 * 1024; // 256KB — halved from 512KB to reduce mobile memory pressure (each decoded chunk is ~1MB PCM instead of ~2MB; decode ~175ms instead of ~350ms)
const MUSIC_VOLUME = 0.40;
const MUSIC_DUCK_VOLUME = 0.12;
const MUSIC_POSITION_KEY = 'naagmoney_music_position';
const MUSIC_SIZE_KEY = 'naagmoney_music_size';
const MUSIC_POSITION_SAVE_INTERVAL = 15000; // 15 seconds — reduced from 5s to cut localStorage write overhead (each setItem is synchronous main-thread I/O)
const MUSIC_CHUNKDURS_KEY = 'naagmoney_music_chunkdurs'; // FIX M6: real per-chunk durations for exact position restore

// FIX M2/M3: chunk fetch + decode resilience tuning.
const CHUNK_FETCH_TIMEOUT_MS = 8000; // per attempt (mobile networks can stall long)
const CHUNK_FETCH_ATTEMPTS = 3; // 1 initial + 2 retries inside loadChunk
const CHUNK_RETRY_DELAY_MS = 300; // backoff base (doubles per retry)
const DECODE_TIMEOUT_MS = 8000; // decodeAudioData can hang on a wedged context — never wait forever
// FIX M4: a stuck musicStarting mutex is cleared by the watchdog after this
// long (worst-case legit chain: 3×8s fetch + 8s decode + margin).
const STARTING_STALE_MS = 40000;
// FIX M2: watchdog poll — heals every silent-death path within ~2s.
const WATCHDOG_INTERVAL_MS = 2000;

// FIX S8 (2026-12-06 iPhone audit): full-body stream mode tuning. The stream
// fills at ~1-2s per 256KB on a phone while each chunk PLAYS for ~16.4s, so
// the chain is normally far ahead — the wait budget only matters on a badly
// stalled link, and the stale-mutex window only while the buffer is filling.
const FULL_BODY_STREAM_WAIT_MS = 240000;
const FULL_BODY_STALE_MS = 120000;
const STREAM_POLL_MS = 200;

// ─── AudioContext + Master Bus ──────────────────────────────────────────────

let ctx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let sfxBus: GainNode | null = null;
let initialized = false;

// Throttles
let lastClickAt = 0;
let lastEatAt = 0;
let lastKillAt = 0;

function ensureCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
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

// ─── Small async helpers ────────────────────────────────────────────────────

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** fetch() with a hard timeout — a stalled mobile request must never wedge
 *  the chunk chain (the old code had NO timeout on Range fetches). */
async function fetchWithTimeout(url: string, init: { headers: Record<string, string> }, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** decodeAudioData with a hard timeout (FIX M2: a hung decode on a wedged
 *  context used to stall the chain forever — playChunk's caller had a 10s
 *  race only on the STARTUP path, the onended chain had none). */
function decodeWithTimeout(c: AudioContext, buf: ArrayBuffer, timeoutMs: number): Promise<AudioBuffer> {
  return new Promise<AudioBuffer>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('decodeAudioData timeout'));
      }
    }, timeoutMs);
    c.decodeAudioData(buf).then(
      (decoded) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(decoded);
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error('decodeAudioData failed'));
      },
    );
  });
}

// ─── Music State ────────────────────────────────────────────────────────────

let musicGainNode: GainNode | null = null;
let musicCurrentSrc: AudioBufferSourceNode | null = null;
let musicCurrentChunk = 0;
let musicStartTime = 0;
let musicStartOffset = 0;

let musicWanted = false;
let musicDucked = false;
let musicAllowed = false;
let musicOverride = false;
let musicStarting = false;
let musicStartingAt = 0; // FIX M4: watchdog clears the mutex when stale

let musicFileLength = 0;
// FIX S7 (2026-12-06 iPhone audit): when a WebKit engine strips/ignores the
// Range header on fetch(), every 256KB chunk request arrives as a 200 with
// the FULL 67MB body. The old code sliced correctly but RE-DOWNLOADED the
// whole file for EVERY chunk transition — the music played one chunk
// (~16s) and then sat in silence for the length of a full-file mobile
// download before the next chunk, over and over ("music stops after a few
// sec" on iPhone Safari/Chrome; Android/desktop send honest 206 responses
// and never hit this path). We now RETAIN the full body the first time it
// appears and serve every future chunk from memory: one download, then the
// chain is network-free forever.
let musicFullBody: ArrayBuffer | null = null;
// FIX S8: full-body stream mode state (see the header block). musicStreamLen
// is how many leading bytes of musicFullBody are VALID right now — the
// buffer is preallocated to the full file size and fills progressively, so a
// chunk can start playing while the download is still running.
let musicRangeIgnored = false; // engine proven to answer Range fetches with 200 + full body (iPhone WebKit)
let musicFullBodyStream: Promise<boolean> | null = null; // single-flight full download
let musicStreamLen = 0;
let musicChunks: AudioBuffer[] = []; // eslint-disable-line prefer-const -- element writes only
let musicChunkBytes: (ArrayBuffer | null)[] = []; // eslint-disable-line prefer-const -- element writes only
let chunkDurations: number[] = []; // eslint-disable-line prefer-const -- element writes only
let chunkDurationsLoaded = false; // FIX M6: persisted durations read once per session
let musicPositionSaveTimer: ReturnType<typeof setInterval> | null = null;

// ─── Music File Size ────────────────────────────────────────────────────────

async function fetchMusicFileSize(): Promise<number> {
  if (musicFileLength > 0) return musicFileLength;
  // Try localStorage cache first (instant)
  try {
    const cached = localStorage.getItem(MUSIC_SIZE_KEY);
    if (cached) {
      const len = parseInt(cached, 10);
      if (len > 0) {
        musicFileLength = len;
        return musicFileLength;
      }
    }
  } catch { /* fall through */ }
  // HEAD request
  try {
    const resp = await fetch(MUSIC_SRC, { method: 'HEAD' });
    const len = parseInt(resp.headers.get('content-length') || '0', 10);
    if (len > 0) {
      musicFileLength = len;
      try { localStorage.setItem(MUSIC_SIZE_KEY, String(len)); } catch { /* harmless */ }
      return musicFileLength;
    }
  } catch { /* fall through */ }
  // Range GET fallback
  try {
    const resp = await fetch(MUSIC_SRC, { headers: { 'Range': 'bytes=0-0' } });
    const cr = resp.headers.get('content-range') || '';
    const match = cr.match(/\/(\d+)/);
    if (match) {
      const len = parseInt(match[1], 10);
      if (len > 0) {
        musicFileLength = len;
        try { localStorage.setItem(MUSIC_SIZE_KEY, String(len)); } catch { /* harmless */ }
        try { void resp.body?.cancel(); } catch { /* harmless */ }
        return musicFileLength;
      }
    }
    // FIX S8d: a Range-stripping engine (iPhone WebKit) answers this 1-byte
    // request with 200 + the FULL 67MB body and NO content-range header.
    // The old code fell through with size 0 (music could never start) while
    // the body kept downloading. Read the size from content-length instead
    // and cancel the body immediately — the file arrives via the S8 stream.
    if (resp.status === 200) {
      const cl = parseInt(resp.headers.get('content-length') || '0', 10);
      try { void resp.body?.cancel(); } catch { /* harmless */ }
      if (cl > 0) {
        musicFileLength = cl;
        try { localStorage.setItem(MUSIC_SIZE_KEY, String(cl)); } catch { /* harmless */ }
        return musicFileLength;
      }
    }
    try { void resp.body?.cancel(); } catch { /* harmless */ }
  } catch { /* give up */ }
  return 0;
}

// ─── Chunk Durations (FIX M6: persist real durations for exact restore) ─────

function persistChunkDurations(): void {
  try {
    // Sparse array (null = not decoded yet this device) — ~2KB for 269 chunks.
    const sparse: (number | null)[] = chunkDurations.map((d) => (typeof d === 'number' && d > 0 ? d : null));
    if (!sparse.some((d) => d !== null)) return;
    localStorage.setItem(MUSIC_CHUNKDURS_KEY, JSON.stringify(sparse));
  } catch { /* private mode / full — estimation fallback stays correct */ }
}

function loadPersistedChunkDurations(): void {
  if (chunkDurationsLoaded) return;
  chunkDurationsLoaded = true;
  try {
    const raw = localStorage.getItem(MUSIC_CHUNKDURS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return;
    for (let i = 0; i < parsed.length; i++) {
      const v = parsed[i];
      if (typeof v === 'number' && v > 0 && !(chunkDurations[i] > 0)) {
        chunkDurations[i] = v;
      }
    }
  } catch { /* corrupt entry — in-memory durations + estimate still work */ }
}

/** Cumulative duration of chunks [0, i) using real durations where known,
 *  per-chunk estimate where not (128kbps CBR ⇒ ~16.4s per 256KB chunk). */
function cumDurationBefore(i: number, totalChunks: number): number {
  let sum = 0;
  for (let k = 0; k < i && k < totalChunks; k++) {
    sum += chunkDurations[k] || (musicFileLength > 0 ? (musicFileLength * 8) / 128000 / totalChunks : 0);
  }
  return sum;
}

/** FIX S8: single-flight streaming download of the WHOLE theme file into a
 *  preallocated buffer (no Range header — honest engines never call this;
 *  only a proven Range-stripping engine reaches full-body mode). Bytes
 *  become playable progressively: musicStreamLen grows as the reader
 *  delivers, so chunk 0 can start after the first ~256KB. Resolves true
 *  when the buffer is complete; on failure the state is left so a later
 *  attempt re-streams from byte 0 into the same buffer (same content —
 *  idempotent). No short timeout: this replaces the old 8s-abort path that
 *  killed every iPhone session mid-download. */
function fetchMusicFullBody(): Promise<boolean> {
  if (musicFileLength > 0 && musicFullBody && musicStreamLen >= musicFileLength) {
    return Promise.resolve(true);
  }
  if (musicFullBodyStream) return musicFullBodyStream;
  musicFullBodyStream = (async () => {
    try {
      const totalLen = musicFileLength || await fetchMusicFileSize();
      if (totalLen === 0) return false;
      if (!musicFullBody) musicFullBody = new ArrayBuffer(totalLen);
      const u8 = new Uint8Array(musicFullBody);
      musicStreamLen = 0;
      const resp = await fetch(MUSIC_SRC);
      if (!resp.ok) {
        try { void resp.body?.cancel(); } catch { /* harmless */ }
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

/** FIX S8: resolve once the streaming buffer holds this chunk's full byte
 *  range. Polls musicStreamLen; bounded by FULL_BODY_STREAM_WAIT_MS so a
 *  dead network can never wedge the chain — it fails like any other load
 *  and the watchdog drives the retry. If the stream itself fails, resolves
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
        finish(null); // stream failed — the watchdog restarts with a fresh stream
        return;
      }
      if (musicFullBody && musicStreamLen >= need) {
        finish(musicFullBody.slice(start, start + expectedLen));
      }
    });
    poll();
  });
}

// ─── Chunk Loading ──────────────────────────────────────────────────────────

async function loadChunk(chunkIndex: number): Promise<AudioBuffer | null> {
  ctxBlockedChunks.delete(chunkIndex);
  if (musicChunks[chunkIndex]) return musicChunks[chunkIndex];
  const c = ensureCtx();
  if (!c) return null;

  // FIX S8e: adopt the boot-time flag set by the inline music-preload script
  // (it saw a 200 answer a Range request — the engine strips Range headers).
  if (!musicRangeIgnored && typeof window !== 'undefined') {
    if ((window as { __naagMusicRangeIgnored?: boolean }).__naagMusicRangeIgnored) {
      musicRangeIgnored = true;
    }
  }

  const totalLen = musicFileLength || await fetchMusicFileSize();
  if (totalLen === 0) return null;
  const start = chunkIndex * CHUNK_SIZE;
  if (start >= totalLen) return null; // past EOF (bad size cache) — caller falls back to chunk 0 on loop
  const end = Math.min(start + CHUNK_SIZE - 1, totalLen - 1);
  const expectedLen = end - start + 1;
  const isLastChunk = end === totalLen - 1;

  // Get bytes — check window.__naagMusicChunk0 first (pre-fetched by layout.tsx
  // inline script before React mounts), then cached bytes, then the full-body
  // buffer, then fetch.
  // FIX M3: cached bytes are only trusted when their length matches the
  // requested range — a truncated (poisoned) response is dropped and
  // re-fetched instead of failing decode FOREVER.
  let arr: ArrayBuffer | null = musicChunkBytes[chunkIndex] ?? null;
  if (arr && !isLastChunk && arr.byteLength !== expectedLen) arr = null;
  if (!arr && chunkIndex === 0 && typeof window !== 'undefined') {
    const preloaded = (window as { __naagMusicChunk0?: ArrayBuffer }).__naagMusicChunk0;
    if (preloaded && (isLastChunk || preloaded.byteLength === expectedLen)) {
      arr = preloaded;
      musicChunkBytes[0] = arr;
      (window as { __naagMusicChunk0?: ArrayBuffer }).__naagMusicChunk0 = undefined;
    }
  }

  if (!arr && musicFullBody && musicStreamLen >= end + 1) {
    // FIX S7/S8: the full body is already in memory (streaming buffer with
    // this chunk's bytes valid — or a legacy retained 200 body). Slice
    // locally; zero network.
    arr = musicFullBody.slice(start, end + 1);
  }

  if (!arr && musicRangeIgnored) {
    // FIX S8b/c: this engine ignores Range headers (proven once — iPhone
    // WebKit). Stream the whole file ONCE (single-flight) and wait for this
    // chunk's bytes; every future chunk of the session is sliced from that
    // buffer with zero network. No per-chunk fetches, no 8s aborts — the
    // old fatal path cannot recur.
    const stream = fetchMusicFullBody();
    arr = await waitForStreamBytes(chunkIndex, expectedLen, stream);
    if (!arr) return null;
    musicChunkBytes[chunkIndex] = arr;
  }

  if (!arr) {
    // FIX M2: bounded retries with backoff. One failed Range fetch (mobile
    // network hiccup) used to return null → playChunk gave up → SILENCE.
    for (let attempt = 0; attempt < CHUNK_FETCH_ATTEMPTS; attempt++) {
      try {
        const resp = await fetchWithTimeout(MUSIC_SRC, { headers: { 'Range': `bytes=${start}-${end}` } }, CHUNK_FETCH_TIMEOUT_MS);
        if (!resp.ok && resp.status !== 206) return null;
        // FIX S8a: inspect the HEADERS before touching the body. A 200 whose
        // content-length equals the WHOLE file means the engine ignored the
        // Range header (iPhone WebKit) and a 67MB body is incoming — reading
        // it under the 8s timeout is exactly the fatal old behavior (abort
        // mid-download → every subsequent chunk load fails → "music stops
        // after 12-15 sec" forever). Cancel that response, flip the session
        // to full-body stream mode, and wait for this chunk's bytes there.
        if (resp.status === 200 && musicFileLength > 0) {
          const cl = parseInt(resp.headers.get('content-length') || '0', 10);
          if (cl === musicFileLength) {
            musicRangeIgnored = true; // permanent for this session
            try { void resp.body?.cancel(); } catch { /* harmless */ }
            const stream = fetchMusicFullBody();
            arr = await waitForStreamBytes(chunkIndex, expectedLen, stream);
            if (!arr) return null;
            musicChunkBytes[chunkIndex] = arr;
            break;
          }
        }
        const body = await resp.arrayBuffer();
        if (resp.status === 200 && body.byteLength === totalLen) {
          // Server ignored the Range header (full 200 body) but content-length
          // was not usable for the header check — legacy FIX S7 path: RETAIN
          // the full body (every future chunk is served from memory) and slice
          // the requested range ourselves.
          musicFullBody = body;
          musicStreamLen = body.byteLength;
          musicRangeIgnored = true;
          arr = body.slice(start, end + 1);
        } else {
          arr = body;
        }
        if (isLastChunk || arr.byteLength === expectedLen) break;
        // Truncated response — drop and retry (FIX M3).
        arr = null;
      } catch { /* abort/timeout/network — retry */ }
      if (attempt < CHUNK_FETCH_ATTEMPTS - 1) {
        await sleep(CHUNK_RETRY_DELAY_MS * Math.pow(2, attempt));
      }
    }
    if (!arr) return null;
    musicChunkBytes[chunkIndex] = arr;
  }

  // Decode (requires running context — FIX S4: on Safari, decodeAudioData on
  // a suspended/interrupted context can HANG; one resume attempt, then skip
  // the decode entirely while blocked. The fetched bytes stay cached and this
  // is NOT counted as a chunk failure — the watchdog retries when the context
  // runs again (FIX S3 counters must not poison a healthy chunk here).
  if (c.state !== 'running') {
    try { await c.resume(); } catch { /* Safari 'interrupted' needs a gesture */ }
  }
  if (c.state !== 'running') {
    ctxBlockedChunks.add(chunkIndex); // FIX S4: blocked ≠ broken — keep bytes, don't count a failure
    return null;
  }

  try {
    const buf = await decodeWithTimeout(c, arr.slice(0), DECODE_TIMEOUT_MS);
    musicChunks[chunkIndex] = buf;
    chunkDurations[chunkIndex] = buf.duration;
    persistChunkDurations();
    return buf;
  } catch {
    // FIX M3: decode failed — the cached bytes are unusable (truncated /
    // corrupt / wedged context). Drop them so the next attempt FETCHES FRESH
    // bytes instead of deterministically replaying the same garbage forever.
    musicChunkBytes[chunkIndex] = null;
    if (chunkIndex === 0 && typeof window !== 'undefined') {
      (window as { __naagMusicChunk0?: ArrayBuffer }).__naagMusicChunk0 = undefined;
    }
    return null;
  }
}

// ─── FIX S10: iPhone element backend (musicRangeIgnored engines only) ──────

let musicEl: HTMLAudioElement | null = null; // single reusable <audio> — created once per page

/** FIX S10b: deterministic iOS WebKit detection (Safari AND Chrome-iOS — both
 *  are WebKit). iPadOS 13+ in desktop mode reports a Mac UA but keeps
 *  maxTouchPoints > 1. Desktop/Android UAs never match, so adopting this in
 *  preloadMusic() can never touch their chunk path. */
function isIOSWebKit(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/i.test(ua)
    || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1);
}

/** The element's mute mirrors the music setting (the global mute state).
 *  iOS ignores programmatic volume — mute + pause/resume are the only
 *  reliable controls there. */
function shouldMuteMusicEl(): boolean {
  return !getSettings().music;
}

/** FIX S10: LOG element errors — the old engine swallowed every failure
 *  silently, which is exactly why this bug survived five fix rounds. */
function logMusicElError(where: string, err: unknown): void {
  try {
    let detail: string;
    if (err && typeof err === 'object' && 'code' in err) {
      const me = err as MediaError;
      detail = `MediaError code=${me.code} — ${me.message || 'no message'}`;
    } else if (err instanceof Error) {
      detail = err.message;
    } else {
      detail = String(err);
    }
    console.warn(`[audio] music element (${where}): ${detail}`);
  } catch { /* logging must never throw */ }
}

/** FIX S10a: create the ONE reusable element. Never appended to the DOM
 *  (background playback needs no DOM node), never routed through
 *  createMediaElementSource (iOS WebKit silences/breaks that). */
function ensureMusicEl(): HTMLAudioElement | null {
  if (typeof document === 'undefined') return null;
  if (!musicEl) {
    try {
      musicEl = document.createElement('audio');
      musicEl.src = MUSIC_SRC;
      musicEl.preload = 'metadata'; // header only — CoreMedia streams the body itself via 206s
      musicEl.loop = true; // the 73-min file loops natively; onended never fires
      musicEl.setAttribute('playsinline', ''); // required on iOS to stay in-page
      try { musicEl.volume = MUSIC_VOLUME; } catch { /* iOS: volume is read-only — best-effort for engines that honor it */ }
      musicEl.muted = shouldMuteMusicEl();
      musicEl.addEventListener('error', () => {
        logMusicElError('element', musicEl?.error ?? null);
      });
    } catch {
      return null;
    }
  }
  return musicEl;
}

/** Bounded wait for loadedmetadata so the position seek can clamp against
 *  the REAL duration (preload='metadata' usually has it ready instantly). */
function waitForMusicElMetadata(el: HTMLAudioElement, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    if (el.readyState >= 1) { resolve(true); return; }
    let settled = false;
    const onMeta = () => finish(true);
    const onErr = () => finish(false);
    const timer = setTimeout(() => finish(false), timeoutMs);
    const cleanup = () => {
      el.removeEventListener('loadedmetadata', onMeta);
      el.removeEventListener('error', onErr);
      clearTimeout(timer);
    };
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(ok);
    };
    el.addEventListener('loadedmetadata', onMeta, { once: true });
    el.addEventListener('error', onErr, { once: true });
  });
}

/** Same 15s cadence the chunk engine uses — saveMusicPosition() writes
 *  el.currentTime (see getMusicPosition's element branch). */
function startMusicElSaveTimer(): void {
  stopPositionSaveTimer();
  musicPositionSaveTimer = setInterval(saveMusicPosition, MUSIC_POSITION_SAVE_INTERVAL);
}

/** FIX S10c: the element start/resume path. Handles: metadata wait, exact
 *  position restore, mute sync, play() with logged errors, save timer. */
async function startMusicElement(): Promise<void> {
  if (!musicWanted || typeof document === 'undefined') return;
  if (!getSettings().music) return;
  if (document.hidden) return; // tab hidden — visibilitychange restarts on visible
  if (introSrcNode) return; // intro hold — unduckMusic() resumes when it ends/skips
  const el = ensureMusicEl();
  if (!el) return;
  if (!el.paused) {
    // Already playing — sync mute + make sure the save timer runs. Nothing else to do.
    try { el.muted = shouldMuteMusicEl(); } catch { /* harmless */ }
    startMusicElSaveTimer();
    return;
  }
  if (musicStarting && Date.now() - musicStartingAt < STARTING_STALE_MS) return;
  musicStarting = true;
  musicStartingAt = Date.now();
  const myGen = musicStartGen; // FIX RACE B: stopMusicNode cancels an in-flight start
  try {
    if (el.readyState < 1) {
      await waitForMusicElMetadata(el, CHUNK_FETCH_TIMEOUT_MS);
      if (myGen !== musicStartGen) { musicStarting = false; return; }
      if (!musicWanted) { musicStarting = false; return; }
    }
    // Exact position restore (same MUSIC_POSITION_KEY the chunk engine uses).
    // Applied only on a FRESH element (currentTime 0 — after page load or a
    // watchdog el.load()): pause/resume cycles keep el.currentTime at the
    // paused spot already, and every pause path saves it first.
    try {
      const saved = parseFloat(localStorage.getItem(MUSIC_POSITION_KEY) || '0') || 0;
      if (saved > 0 && el.currentTime < 0.05) {
        const dur = el.duration;
        if (typeof dur === 'number' && dur > 0 && saved >= dur * 0.95) {
          // Near the end — start from the top (same rule as the chunk engine).
          try { localStorage.removeItem(MUSIC_POSITION_KEY); } catch { /* harmless */ }
        } else {
          try { el.currentTime = saved; } catch { /* seek before data — starts at 0 */ }
        }
      }
    } catch { /* localStorage unavailable — start from 0 */ }
    try { el.muted = shouldMuteMusicEl(); } catch { /* harmless */ }
    try { el.volume = MUSIC_VOLUME; } catch { /* iOS: read-only — best-effort */ }
    await el.play();
    if (myGen !== musicStartGen) { try { el.pause(); } catch { /* harmless */ } musicStarting = false; return; }
    musicStarting = false;
    startMusicElSaveTimer();
  } catch (err) {
    musicStarting = false;
    logMusicElError('startMusicElement', err);
    if (el.error) logMusicElError('startMusicElement:element', el.error);
  }
}

/** FIX S10c: gesture unlock for the element. MUST run inside the gesture
 *  task (unlockAudio) — iOS drops the gesture token across async awaits,
 *  so startMusicElement()'s play() alone can be rejected on first start.
 *  One silent muted play() PRIMES the element: every later programmatic
 *  play() (watchdog retries, intro-end resume, tab-visible resume) then
 *  works without a gesture. While the intro holds, the prime stays silent
 *  and playback starts when unduckMusic() fires. */
function unlockMusicEl(): void {
  if (!musicWanted) return;
  if (!getSettings().music) return;
  const el = ensureMusicEl();
  if (!el) return;
  if (!el.paused) {
    try { el.muted = shouldMuteMusicEl(); } catch { /* harmless */ }
    return;
  }
  const holdForIntro = introSrcNode !== null || musicDucked;
  try { el.muted = true; } catch { /* harmless */ } // the prime is always silent
  const p = el.play();
  if (p && typeof p.then === 'function') {
    p.then(() => {
      try { el.pause(); } catch { /* harmless */ }
      try { el.muted = shouldMuteMusicEl(); } catch { /* harmless */ }
      if (!holdForIntro) void startMusicElement(); // element is unlocked — real start works now
    }, (err) => {
      logMusicElError('unlockMusicEl', err);
      try { el.muted = shouldMuteMusicEl(); } catch { /* harmless */ }
    });
  } else {
    // Engine without promise play() — start directly (already unlocked by the call).
    if (!holdForIntro) void startMusicElement();
  }
}

/** FIX S10: element watchdog body. All buffer-chain heals below key off the
 *  AudioContext clock, which the element path never uses. */
function musicWatchdogTickElement(): void {
  if (musicCurrentSrc) return; // legacy S8 buffer chain still alive — leave it to the buffer heals
  const el = musicEl;
  if (!el) return;
  if (el.error) {
    logMusicElError('watchdog', el.error);
    try { el.load(); } catch { /* harmless */ } // reset the source; next tick retries play from the saved position
    return;
  }
  if (introSrcNode) return; // intro hold is intentional — never fight it
  if (!getSettings().music) return;
  if (musicStarting && Date.now() - musicStartingAt < STARTING_STALE_MS) return;
  if (!el.paused) return;
  // musicWanted + visible + enabled + no intro + not starting → the element
  // SHOULD be playing. Retry play(); startMusicElement logs any rejection.
  void startMusicElement();
}

// ─── Position Tracking ──────────────────────────────────────────────────────

function getMusicPosition(): number {
  // FIX S10: the element's currentTime IS the file position (loop keeps it
  // inside [0, duration)). 0 while never-started → saveMusicPosition skips
  // the write and the persisted position survives a fresh page.
  if (musicRangeIgnored) {
    if (musicEl && musicEl.currentTime > 0 && !Number.isNaN(musicEl.currentTime)) {
      return musicEl.currentTime;
    }
    return 0;
  }
  const c = ensureCtx();
  if (!c) return 0;
  let elapsedInChunk = c.currentTime - musicStartTime;
  // FIX M5: clamp to the current chunk's real duration. While the chain is
  // DEAD (failed chunk load) ctx.currentTime keeps advancing and the old
  // code saved an ever-growing position — restarts then landed PAST the
  // failed chunk and drifted forward with every silent second.
  const curDur = chunkDurations[musicCurrentChunk];
  if (typeof curDur === 'number' && curDur > 0 && elapsedInChunk > curDur) {
    elapsedInChunk = curDur;
  }
  let cumDuration = 0;
  for (let i = 0; i < musicCurrentChunk; i++) {
    cumDuration += chunkDurations[i] || 0;
  }
  return cumDuration + musicStartOffset + elapsedInChunk;
}

function saveMusicPosition(): void {
  try {
    const pos = getMusicPosition();
    if (pos > 0) localStorage.setItem(MUSIC_POSITION_KEY, String(pos));
  } catch { /* harmless */ }
}

function stopPositionSaveTimer(): void {
  if (musicPositionSaveTimer) {
    clearInterval(musicPositionSaveTimer);
    musicPositionSaveTimer = null;
  }
}

// ─── Play Chunk ─────────────────────────────────────────────────────────────

// FIX S3: consecutive-failure bookkeeping per chunk index. Safari's stricter
// decoder can reject the same chunk FOREVER (partial MP3 data); without a
// skip-forward the watchdog re-lands on the dead chunk in an endless loop.
let lastFailedChunk = -1;
let lastChunkFailCount = 0;
// FIX S4: chunks whose last load bailed because the CONTEXT was not running
// (bytes kept cached). Such a bail is NOT a chunk failure — it must not
// advance the S3 skip counter, or a blocked context would skip healthy
// chunks one by one while waiting for resume. Per-chunk Set (a module flag
// would race with the in-flight preload-ahead loads of OTHER chunks).
const ctxBlockedChunks = new Set<number>();

function playChunk(chunkIndex: number, offsetSeconds = 0): void {
  const c = ensureCtx();
  if (!c || !musicGainNode) { musicStarting = false; return; }

  // FIX RACE B: capture generation token — if stopMusicNode fires while
  // loadChunk is in flight, musicStartGen increments → this callback bails.
  const myGen = musicStartGen;
  // FIX M2: mark the chain busy so the watchdog doesn't stomp an in-flight
  // chunk transition with a competing restart.
  musicStarting = true;
  musicStartingAt = Date.now();

  loadChunk(chunkIndex).then((buf) => {
    // FIX RACE B: check generation token after async gap
    if (myGen !== musicStartGen) {
      musicStarting = false;
      return; // cancelled by stopMusicNode
    }
    if (!buf || !musicWanted) {
      stopPositionSaveTimer();
      saveMusicPosition();
      musicStarting = false;
      // FIX S3: a real chunk failure (fetch/decode) with music still wanted →
      // count consecutive failures of the SAME chunk index; after 2, SKIP
      // FORWARD instead of letting the watchdog re-land on the dead chunk
      // forever (Safari's strict decoder rejects partial MP3 data Chrome
      // accepts — the endless "plays a few seconds, stops, repeats" loop).
      // FIX S4: a load that bailed because the CONTEXT is blocked is not a
      // failure — the bytes stay cached and the watchdog retries after resume.
      if (buf === null && musicWanted && !ctxBlockedChunks.has(chunkIndex)) {
        if (chunkIndex === lastFailedChunk) lastChunkFailCount++;
        else { lastFailedChunk = chunkIndex; lastChunkFailCount = 1; }
        if (lastChunkFailCount >= 2) {
          const totalLen = musicFileLength;
          const maxChunk = totalLen > 0 ? Math.ceil(totalLen / CHUNK_SIZE) : 1;
          const nextIdx = chunkIndex + 1 >= maxChunk ? 0 : chunkIndex + 1;
          lastFailedChunk = -1;
          lastChunkFailCount = 0;
          playChunk(nextIdx, 0);
        }
      }
      return;
    }
    // FIX S3: success — reset the consecutive-failure bookkeeping.
    lastFailedChunk = -1;
    lastChunkFailCount = 0;
    // Stop any existing source
    if (musicCurrentSrc) {
      try { musicCurrentSrc.stop(); } catch { /* already stopped */ }
      try { musicCurrentSrc.disconnect(); } catch { /* harmless */ }
    }

    const src = c.createBufferSource();
    src.buffer = buf;
    src.connect(musicGainNode!);
    musicCurrentSrc = src;
    musicStarting = false;
    musicCurrentChunk = chunkIndex;
    musicStartTime = c.currentTime;
    musicStartOffset = offsetSeconds;

    // Pre-load the NEXT TWO chunks (FIX M7: was one — two cover ~32s of
    // mobile network stalls before playback is ever at risk).
    const totalLen = musicFileLength;
    const maxChunk = totalLen > 0 ? Math.ceil(totalLen / CHUNK_SIZE) : 1;
    const nextChunk = chunkIndex + 1 >= maxChunk ? 0 : chunkIndex + 1;
    if (!musicChunks[nextChunk]) {
      void loadChunk(nextChunk);
    }
    const nextChunk2 = nextChunk + 1 >= maxChunk ? 0 : nextChunk + 1;
    if (nextChunk2 !== chunkIndex && !musicChunks[nextChunk2]) {
      void loadChunk(nextChunk2);
    }

    // Evict old chunks (keep current + next + chunk 0)
    const evictChunk = chunkIndex - 2;
    if (evictChunk >= 0 && evictChunk !== 0) {
      musicChunks[evictChunk] = undefined as unknown as AudioBuffer;
      musicChunkBytes[evictChunk] = null;
    }
    for (let i = 1; i < chunkIndex - 1; i++) {
      musicChunks[i] = undefined as unknown as AudioBuffer;
      musicChunkBytes[i] = null;
    }

    // When this chunk ends, play the next one
    src.onended = () => {
      try { src.disconnect(); } catch { /* harmless */ }
      if (musicCurrentSrc === src) {
        musicCurrentSrc = null;
        if (musicWanted) {
          playChunk(nextChunk, 0);
        }
      }
    };

    src.start(0, offsetSeconds);

    // Start auto-save timer
    stopPositionSaveTimer();
    musicPositionSaveTimer = setInterval(saveMusicPosition, MUSIC_POSITION_SAVE_INTERVAL);
  }).catch(() => {
    stopPositionSaveTimer();
    saveMusicPosition();
    musicStarting = false;
  });
}

// ─── Start / Stop Music ─────────────────────────────────────────────────────

async function startMusicNode(): Promise<void> {
  // FIX S10: iPhone element backend — routed BEFORE any AudioContext
  // requirement (the element path must not depend on WebAudio). A live
  // legacy S8 buffer chain (mid-session flag flip on a non-iOS
  // Range-stripping engine) is left alone — its own chain continues.
  if (musicRangeIgnored) {
    if (musicCurrentSrc) return;
    await startMusicElement();
    return;
  }
  const c = ensureCtx();
  if (!c || !masterGain) return;
  if (musicCurrentSrc) return; // already playing
  if (musicStarting) return; // already starting

  musicStarting = true;
  musicStartingAt = Date.now();
  // FIX RACE B: capture generation token for cancellation
  const myGen = ++musicStartGen;

  if (!musicGainNode) {
    musicGainNode = c.createGain();
    musicGainNode.gain.value = musicDucked ? MUSIC_DUCK_VOLUME : MUSIC_VOLUME;
    musicGainNode.connect(masterGain);
  }

  await fetchMusicFileSize();
  // FIX RACE B: check after first await
  if (myGen !== musicStartGen) { musicStarting = false; return; }

  // FIX M6: use REAL persisted chunk durations for an exact restore.
  loadPersistedChunkDurations();

  // Read saved position
  let startChunk = 0;
  let startOffset = 0;
  let savedPosSec = 0;
  try {
    const saved = localStorage.getItem(MUSIC_POSITION_KEY);
    if (saved) {
      savedPosSec = parseFloat(saved);
      if (savedPosSec > 0 && musicFileLength > 0) {
        const totalChunks = Math.ceil(musicFileLength / CHUNK_SIZE);
        const estChunkDuration = (musicFileLength * 8) / 128000 / totalChunks;
        const estTotalDuration = estChunkDuration * totalChunks;
        // If near end, start from 0
        if (savedPosSec >= estTotalDuration * 0.95) {
          savedPosSec = 0;
          try { localStorage.removeItem(MUSIC_POSITION_KEY); } catch { /* harmless */ }
        } else {
          // Locate via real durations where known (estimate per unknown chunk)
          startChunk = 0;
          while (
            startChunk < totalChunks - 1 &&
            savedPosSec >= cumDurationBefore(startChunk + 1, totalChunks)
          ) {
            startChunk++;
          }
          startOffset = savedPosSec - cumDurationBefore(startChunk, totalChunks);
          if (startOffset < 0) startOffset = 0;
        }
      }
    }
  } catch { /* localStorage not available */ }

  // Load start chunk (+ chunk 0 if different, but chunk 0 is always needed for loop)
  const chunksToLoad = startChunk === 0 ? [0] : [0, startChunk];
  try {
    // 10s timeout — if chunk loading hangs, give up so future startMusic can retry
    const loadPromise = Promise.all(chunksToLoad.map(idx => loadChunk(idx)));
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('chunk load timeout')), 10000)
    );
    await Promise.race([loadPromise, timeoutPromise]);
    // FIX RACE B: check after second await
    if (myGen !== musicStartGen) { musicStarting = false; return; }
    if (musicWanted && !musicCurrentSrc) {
      // Recalculate offset using real durations where known.
      // FIX S8f (2026-12-06, found by the S8 verification harness): the old
      // recalc summed chunkDurations[i] || 0 for chunks 0..startChunk-1 —
      // but ONLY chunks 0 and startChunk are loaded here, so every UNLOADED
      // middle chunk contributed 0 and cumDur came out far too small →
      // startOffset landed past the chunk's end → the guard below reset it
      // to 0 → every mid-file resume silently snapped to the chunk start
      // (position restore lost its exact spot on EVERY platform; on iPhone
      // it also made the S5 expected-end math start from a wrong offset).
      // cumDurationBefore() already handles unknown chunks with the
      // per-chunk 128kbps estimate — use it, and clamp against the chunk's
      // real-or-estimated duration.
      if (startChunk > 0 && savedPosSec > 0 && musicFileLength > 0) {
        const totalChunks = Math.ceil(musicFileLength / CHUNK_SIZE);
        const cumDur = cumDurationBefore(startChunk, totalChunks);
        let recalculated = savedPosSec - cumDur;
        const durHere = chunkDurations[startChunk]
          || (musicFileLength * 8) / 128000 / totalChunks;
        if (!(recalculated >= 0) || (durHere > 0 && recalculated >= durHere)) {
          recalculated = 0;
        }
        startOffset = recalculated;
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
  musicStartGen++; // FIX RACE B: cancel any in-progress startMusicNode/playChunk
  // FIX M4: clear the start mutex — the cancelled in-flight start can no
  // longer reset it itself, and leaving it set deadlocked EVERY future
  // startMusicNode (`if (musicStarting) return`) until page reload. Any
  // tab-hide on mobile hit this.
  musicStarting = false;
  stopPositionSaveTimer();
  saveMusicPosition();
  if (musicCurrentSrc) {
    try { musicCurrentSrc.stop(); } catch { /* already stopped */ }
    try { musicCurrentSrc.disconnect(); } catch { /* harmless */ }
    musicCurrentSrc = null;
  }
  // FIX S10: element backend — pause the <audio> cleanly on tab hide, music
  // toggle off or page hide. saveMusicPosition() above already wrote its
  // currentTime. The element stays alive and reusable for the next start.
  if (musicEl) {
    try { musicEl.pause(); } catch { /* harmless */ }
  }
  // FIX RACE F: reset timing state so getMusicPosition doesn't drift after stop
  musicStartTime = 0;
  musicStartOffset = 0;
}

// Generation token for cancelling in-progress startMusicNode + playChunk.
// FIX RACE B: NOW ACTUALLY USED — captured in startMusicNode + playChunk,
// checked after every await. stopMusicNode increments it to cancel.
let musicStartGen = 0;

export function startMusic(): void {
  musicWanted = true;
  const c = ensureCtx();
  if (c && c.state !== 'running') {
    // FIX M7 + FIX S1: resume() can reject without a fresh user gesture
    // (autoplay policy), and iOS Safari's non-standard 'interrupted' state
    // (Siri / app switch / call) also needs a resume — the old
    // `=== 'suspended'` check missed it entirely. The chain is scheduled
    // either way; sources on a non-running context begin the instant ANY
    // later resume() succeeds.
    c.resume().then(() => { void startMusicNode(); }).catch(() => { void startMusicNode(); });
  } else {
    void startMusicNode();
  }
}

export function stopMusic(): void {
  musicWanted = false;
  stopMusicNode();
}

export function syncMusic(): void {
  if ((musicAllowed || musicOverride) && getSettings().music) startMusic();
  else stopMusic();
}

export function setMusicAllowed(allowed: boolean): void {
  musicAllowed = allowed;
  if (!allowed && !musicOverride) stopMusic();
}

export function setMusicOverride(override: boolean): void {
  musicOverride = override;
  if (!override && !musicAllowed) stopMusic();
}

export function duckMusic(): void {
  musicDucked = true;
  // FIX S10: iOS ignores programmatic volume, so the intro "duck" is a HOLD
  // — pause the element for the 16.8s intro. unduckMusic() resumes it the
  // instant the intro ends or is skipped (never full-volume overlap).
  if (musicRangeIgnored) {
    try { musicEl?.pause(); } catch { /* harmless */ }
    return;
  }
  if (musicGainNode && ctx) {
    musicGainNode.gain.linearRampToValueAtTime(MUSIC_DUCK_VOLUME, ctx.currentTime + 0.3);
  }
}

export function unduckMusic(): void {
  musicDucked = false;
  // FIX S10: intro ended / skipped — resume the element immediately (it was
  // paused by duckMusic's intro hold). Guards: nothing to do when music
  // isn't wanted, the tab is hidden (visibilitychange resumes), or the user
  // turned music off during the intro. The element is already gesture-
  // unlocked by unlockMusicEl's silent prime, so this play() is allowed.
  if (musicRangeIgnored) {
    if (musicWanted && typeof document !== 'undefined' && !document.hidden && getSettings().music) {
      void startMusicElement();
    }
    return;
  }
  if (musicGainNode && ctx) {
    musicGainNode.gain.linearRampToValueAtTime(MUSIC_VOLUME, ctx.currentTime + 0.3);
  }
}

// ─── Preload ────────────────────────────────────────────────────────────────

export function preloadMusic(): void {
  // FIX S8e: adopt the boot-time flag from the inline preload script before
  // deciding what to warm.
  if (typeof window !== 'undefined' && (window as { __naagMusicRangeIgnored?: boolean }).__naagMusicRangeIgnored) {
    musicRangeIgnored = true;
  }
  // FIX S10b: the iOS WebKit UA is the deterministic fallback proof — the
  // boot script's proof needs a cached file size, which a FIRST visit does
  // not have yet. Desktop/Android UAs never match isIOSWebKit(), so this
  // cannot touch their chunk path.
  if (!musicRangeIgnored && isIOSWebKit()) {
    musicRangeIgnored = true;
  }
  if (musicRangeIgnored) {
    // FIX S10a: element backend — warm ONLY the metadata header.
    // preload='metadata' lets CoreMedia open the file with real 206
    // byte-range requests; startMusicElement() plays it with near-zero JS
    // memory. NO fetch(), NO 67MB stream, NO decodeAudioData — the whole
    // class of "chain dies at the first chunk boundary" failures is gone.
    ensureMusicEl();
    return;
  }
  if (musicFileLength === 0) {
    void fetchMusicFileSize().then(() => {
      // Pre-fetch chunk 0 bytes (no decode yet)
      void loadChunk(0);
    });
  } else {
    void loadChunk(0);
  }
}

// ─── Unlock Audio ───────────────────────────────────────────────────────────

export function unlockAudio(): void {
  if (typeof window === 'undefined') return;
  // FIX S10c: element unlock MUST happen inside this gesture task — iOS
  // drops the gesture token across the async awaits below, so a play()
  // issued only after them is rejected on first start. When the intro
  // still holds, the call is a silent muted prime (unlock for the whole
  // session) instead of an audible start.
  if (musicRangeIgnored) unlockMusicEl();
  const c = ensureCtx();
  if (!c) return;

  // FIX S1: `!== 'running'` also covers iOS Safari's non-standard
  // 'interrupted' state (Siri / call / app switch) — the old
  // `=== 'suspended'` check never resumed an interrupted context, so on
  // iPhone even a tap couldn't bring the music back after an interruption.
  if (c.state !== 'running') {
    c.resume().then(() => {
      syncMusic();
    }, () => {
      syncMusic(); // FIX S2: keep the chain scheduled even when resume rejects
    });
    return;
  }
  syncMusic();
}

// ─── Init Audio (called once on login) ──────────────────────────────────────

// FIX S6: watchdog stall bookkeeping (see the heal in musicWatchdogTick).
let _watchLastClock = -1;
let _watchStallTicks = 0;

// FIX M2 watchdog: music is chunk-chained (a 256KB network fetch every
// ~16s) and every failure path used to end in SILENCE with no retry —
// which on mobile networks fired constantly ("plays a few seconds then
// stops"). Every 2s: if music is wanted + the page is visible + no source
// is playing and none is starting → revive the chain. This heals chunk
// fetch/decode failures, cancelled races, wedged decodes and stale
// mutexes without ever fighting an intentional stop (musicWanted=false).
// Body lives in musicWatchdogTick() so tests can drive ticks with a
// controlled clock (same pattern as bot-ai's __SPAWN_TRACE hook).
function musicWatchdogTick(): void {
  if (typeof document === 'undefined' || document.hidden) return;
  if (!musicWanted) return;
  // FIX S10: element backend heal — retry el.play() when the element is
  // paused while music is wanted and the page is visible, and LOG el.error
  // (never swallow it). All heals below key off the AudioContext clock,
  // which the element path does not use.
  if (musicRangeIgnored) {
    musicWatchdogTickElement();
    return;
  }
  const cNow = ctx;
  if (!cNow) return;
  if (musicCurrentSrc) {
    // FIX S2: a source scheduled on a non-running context (iOS Safari
    // 'interrupted' after Siri/app-switch — or suspended) is SILENT and
    // its onended never fires (frozen clock), so it blocks startMusicNode,
    // the tap path and this watchdog forever. While the page is VISIBLE,
    // "source exists + context not running" is always this anomaly →
    // force a resume attempt every cycle; the frozen source begins the
    // instant the context runs again (watchdog resume or any tap via
    // unlockAudio).
    if (cNow.state !== 'running') {
      try { cNow.resume().catch(() => undefined); } catch { /* harmless */ }
    } else {
      // FIX S5 (2026-12-05 iPhone audit): ZOMBIE-SOURCE HEAL. WebKit can
      // end an AudioBufferSourceNode WITHOUT ever firing its `ended` event
      // (documented WebKit bug family — bug 173332 for media elements, the
      // same "events lost after an interruption" family for buffer
      // sources). When that happens the finished/dead source node stays
      // in musicCurrentSrc FOREVER: this watchdog returned early above,
      // the tap path returned (startMusic: `if (musicCurrentSrc) return`),
      // startMusicNode returned (`if (musicCurrentSrc) return`) — the
      // music was dead for the rest of the session even though the
      // context reports 'running'. iPhone symptom: "music plays a few
      // seconds then stops" (an interruption banner / app switch / Siri
      // blip killed the source mid-chunk and the chain never advanced).
      // Detection is provably safe on every platform: during HEALTHY
      // playback onended fires within milliseconds of the chunk's real
      // end and nulls musicCurrentSrc, so a source whose expected end
      // time is >1s in the PAST while the clock runs can only be this
      // zombie (the 1s margin also rides out slow main-thread onended
      // dispatch; a late-but-real onended self-guards via
      // `musicCurrentSrc === src` and cannot double-start the chain).
      const curDur = chunkDurations[musicCurrentChunk]
        || (musicFileLength > 0
          ? (musicFileLength * 8) / 128000 / Math.max(1, Math.ceil(musicFileLength / CHUNK_SIZE))
          : 0);
      // FIX S8g: the old `musicStartTime > 0` guard skipped the heal when a
      // source started at EXACTLY ctx.currentTime === 0 (first source right
      // after context creation — reproducible; found by the S8 harness).
      // Inside `if (musicCurrentSrc)` the start time is always valid
      // (playChunk sets it; stopMusicNode nulls the source when it resets
      // the time), so the guard is unnecessary — drop it.
      if (curDur > 0) {
        const expectedEnd = musicStartTime + Math.max(0, curDur - musicStartOffset);
        if (cNow.currentTime > expectedEnd + 1) {
          try { musicCurrentSrc.stop(); } catch { /* already stopped */ }
          try { musicCurrentSrc.disconnect(); } catch { /* harmless */ }
          musicCurrentSrc = null;
          const totalLen = musicFileLength;
          const maxChunk = totalLen > 0 ? Math.ceil(totalLen / CHUNK_SIZE) : 1;
          const nextIdx = musicCurrentChunk + 1 >= maxChunk ? 0 : musicCurrentChunk + 1;
          playChunk(nextIdx, 0); // advance the chain — the dead chunk is over
        }
      }
      // FIX S6 (2026-12-06 iPhone audit): STALLED-CLOCK heal. WebKit can
      // leave an AudioContext reporting state 'running' with a FROZEN
      // hardware clock after an interruption (the audio thread is dead but
      // the state string was never updated). A frozen clock means the S5
      // expected-end check can never pass (currentTime never advances past
      // it) — the zombie source above would sit forever. Detection is
      // provably safe on every healthy engine: ctx.currentTime is the
      // hardware clock and ALWAYS advances while the context is running,
      // source or no source — two identical watchdog readings (≈4s) can only
      // be this anomaly. Heal: stop the zombie source and restart the
      // current chunk after a resume attempt (a resumed context restarts the
      // clock; a still-dead one keeps the chain armed for the next tap —
      // unlockAudio — instead of a silent stuck node).
      if (cNow.currentTime === _watchLastClock) {
        _watchStallTicks++;
        if (_watchStallTicks >= 2 && musicCurrentSrc) {
          try { musicCurrentSrc.stop(); } catch { /* already stopped */ }
          try { musicCurrentSrc.disconnect(); } catch { /* harmless */ }
          musicCurrentSrc = null;
          _watchStallTicks = 0;
          _watchLastClock = -1;
          const stuckChunk = musicCurrentChunk;
          const stuckOffset = 0;
          try { cNow.resume().catch(() => undefined); } catch { /* harmless */ }
          playChunk(stuckChunk, stuckOffset); // restart the current chunk — nothing was lost (the clock never advanced)
        }
      } else {
        _watchStallTicks = 0;
        _watchLastClock = cNow.currentTime;
      }
    }
    return;
  }
  if (musicStarting) {
    // FIX M4 belt-and-braces: clear a mutex stuck longer than the worst
    // legitimate chain (3×8s fetch + 8s decode + margin).
    // FIX S8: while the one-time full-body stream is filling (a slow phone
    // link can need minutes for 67MB) or the chain is waiting for stream
    // bytes, the in-flight start is HEALTHY — give it the bigger window
    // instead of clearing the mutex and churning restarts every 40s.
    const streamPending = musicRangeIgnored
      && (!musicFullBody || (musicFileLength > 0 && musicStreamLen < musicFileLength));
    if (Date.now() - musicStartingAt < (streamPending ? FULL_BODY_STALE_MS : STARTING_STALE_MS)) return;
    musicStarting = false;
  }
  syncMusic();
}

export function initAudio(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  preloadMusic();
  preloadIntroAudio();

  // Register gesture listeners — unlockAudio is a no-op after first call
  window.addEventListener('pointerdown', unlockAudio, { passive: true });
  window.addEventListener('mousedown', unlockAudio, { passive: true });
  window.addEventListener('touchstart', unlockAudio, { passive: true });
  window.addEventListener('keydown', unlockAudio, { passive: true });

  // Click SFX
  document.addEventListener(
    'pointerdown',
    (e) => {
      const el = (e.target as Element | null)?.closest?.('button, a, [role="button"]');
      if (!el) return;
      if (el.hasAttribute('data-no-sfx')) return;
      playSfx('click');
    },
    { passive: true },
  );

  // FIX M2 watchdog (body in musicWatchdogTick above — S5 zombie heal lives
  // there too). Test hook follows the bot-ai __SPAWN_TRACE pattern so the
  // verification harness can drive ticks with a controlled clock; production
  // never reads it.
  (globalThis as { __MUSIC_WATCHDOG_TICK?: () => void }).__MUSIC_WATCHDOG_TICK = musicWatchdogTick;
  setInterval(musicWatchdogTick, WATCHDOG_INTERVAL_MS);

  // Tab switch: suspend/resume context (don't destroy music node)
  // The browser suspends the AudioContext when the tab is hidden on most
  // browsers, but some don't. We explicitly suspend to ensure music stops.
  // On return, we resume — the existing music node continues from where
  // it left off (no reload, no chunk loading, no timeout).
  document.addEventListener('visibilitychange', () => {
    const c = ensureCtx();
    if (!c) return;
    if (document.hidden) {
      // Tab hidden: stop boost SFX, STOP the music source (c.suspend() alone
      // doesn't stop playback on desktop Chrome — background tabs keep the
      // AudioContext running, so music continued. stopMusicNode stops the
      // source + saves position for resume on return).
      setBoostActive(false);
      stopIntroAudio();
      stopMusicNode();
      try { c.suspend(); } catch { /* harmless */ }
    } else {
      // Tab visible: resume context (music continues from same position)
      try {
        c.resume().catch(() => undefined);
      } catch { /* harmless */ }
      // If the music source ended while suspended (onended may have fired),
      // restart it. Use a small delay to let context fully resume.
      if (musicWanted && !musicCurrentSrc) {
        setTimeout(() => {
          if (musicWanted && !musicCurrentSrc) syncMusic();
        }, 200);
      }
    }
  });

  // Page unload (Google auth, tab close): stop + save position
  // FIX RACE F: removed duplicate saveMusicPosition — stopMusicNode already
  // saves. The duplicate saved a DRIFTED position (musicStartTime was stale
  // after visibilitychange already called stopMusicNode, so ctx.currentTime
  // kept advancing → saved position was original + time-since-stop).
  window.addEventListener('pagehide', () => {
    setBoostActive(false);
    stopMusicNode(); // saves position + resets timing state
    stopIntroAudio();
  });

  // Settings subscription
  subscribeSettings(() => {
    syncMusic();
    if (!getSettings().sound) setBoostActive(false);
  });
}

// ─── SFX (procedural — oscillators, no asset files) ─────────────────────────

function blip(freqFrom: number, freqTo: number, dur: number, peak: number, type: OscillatorType, when = 0): void {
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

export function playSfx(kind: 'click' | 'eat' | 'kill' | 'death' | 'cash' | 'boost'): void {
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
    case 'boost': {
      // Continuous boost handled by setBoostActive
      break;
    }
  }
}

// ─── Boost SFX (continuous "air cutting / speed whoosh") ──────────────────────
// Replaces the old 80Hz sawtooth drone with filtered white noise: a looped
// noise buffer through a bandpass filter whose center frequency rises
// (600→1800Hz) while active, plus a subtle volume swell — feels like
// accelerating through air. Edge-triggered (same start/stop contract).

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

export function setBoostActive(active: boolean): void {
  if (!ctx || !sfxBus) return;
  if (active && !boostNoiseSrc) {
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
    } catch { /* harmless */ }
  } else if (!active && boostNoiseSrc) {
    try {
      boostNoiseSrc.stop();
      boostNoiseSrc.disconnect();
      boostFilter?.disconnect();
      boostGain?.disconnect();
    } catch { /* harmless */ }
    boostNoiseSrc = null;
    boostFilter = null;
    boostGain = null;
  }
}

// ─── Intro Audio (16s clip — one-shot AudioBufferSourceNode) ────────────────

let introBuffer: AudioBuffer | null = null;
let introArrayBuffer: ArrayBuffer | null = null;
let introSrcNode: AudioBufferSourceNode | null = null;
let introFetchPromise: Promise<ArrayBuffer | null> | null = null;
let introAssetMissing = false;

const INTRO_SRC = '/audio/intro-audio.mp3';

async function fetchIntroArrayBuffer(): Promise<ArrayBuffer | null> {
  if (introArrayBuffer) return introArrayBuffer;
  if (introAssetMissing) return null;
  if (introFetchPromise) return introFetchPromise;
  introFetchPromise = (async () => {
    try {
      const resp = await fetch(INTRO_SRC);
      if (resp.status === 404) { introAssetMissing = true; return null; }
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

export function preloadIntroAudio(): void {
  if (introArrayBuffer || introAssetMissing || introFetchPromise) return;
  void fetchIntroArrayBuffer();
}

export async function playIntroAudio(offsetSeconds = 0): Promise<boolean> {
  const c = ensureCtx();
  if (!c || !masterGain) return false;
  // CRITICAL: resume the context FIRST (within the user gesture).
  // decodeAudioData on a suspended/interrupted context can HANG (FIX S1:
  // `!== 'running'` also covers iOS Safari's 'interrupted' state).
  if (c.state !== 'running') {
    try { await c.resume(); } catch { /* ignore */ }
  }
  if (c.state !== 'running') return false;
  if (introSrcNode) return true; // already playing
  if (introAssetMissing) return false;

  let buf = introBuffer;
  if (!buf) {
    const arr = await fetchIntroArrayBuffer();
    if (!arr) return false;
    try {
      const arrCopy = arr.slice(0);
      buf = await c.decodeAudioData(arrCopy);
      introBuffer = buf;
    } catch {
      return false;
    }
  }
  if (introSrcNode) return true; // re-check after async
  const offset = Math.max(0, Math.min(offsetSeconds, buf.duration - 0.05));
  try {
    const src = c.createBufferSource();
    src.buffer = buf;
    src.connect(masterGain);
    src.start(0, offset);
    introSrcNode = src;
    return true;
  } catch {
    return false;
  }
}

export function stopIntroAudio(): void {
  if (introSrcNode) {
    try { introSrcNode.stop(); } catch { /* harmless */ }
    try { introSrcNode.disconnect(); } catch { /* harmless */ }
    introSrcNode = null;
  }
  // FIX M1: unduck when the intro audio ends. The auth-gate comment claimed
  // "unduckMusic() is called by stopIntroAudio()" — but unduckMusic had ZERO
  // callers, so the theme music stayed at 12% volume FOREVER after the intro
  // (≈ inaudible on phone speakers → "there is no theme music"). Any future
  // intro start re-ducks explicitly via duckMusic().
  unduckMusic();
}
