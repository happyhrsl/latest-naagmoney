// ============================================================================
// Atlas-based Snake Renderer + Fallback Renderer — SHARED — used by both offline and online modes.
// ============================================================================

import type { Camera, Snake, Viewport } from '@/lib/snake/types';
import { SEGMENT_SPACING, SPAWN_PROTECTION_MS, LEGENDARY_GLOW_SIZE, lerpAngle } from '@/lib/snake/config';
import { computeCamTransform, w2sX, w2sY } from '@/lib/snake/camera';
import type { SkinAtlasManager } from '@/lib/snake/atlas';
import { LEGENDARY_EMITTER_CONFIG } from '@/lib/snake/atlas';
import { isMultiColorSkin, getSegmentColor, getSkinAsset } from '@/lib/snake/skin-registry';
import { renderEquippedCosmetics, readEquippedCosmetics, type EquippedCosmetics } from '@/lib/snake/face-cosmetics';
import { drawSegmentShape, readCustomSkinState, getSkinVisualProps, getPresetVisualProps, resolveShapeStyle, computeTaperRadius, setSpriteDpr, lightenHex, darkenHex } from '../panels/cosmetics/cosmetics-utils';
import { isCustomDBSkin, getCustomSkinSegments, getSegmentColorForSnake } from '@/lib/snake/skin-registry';
import type { CustomSkinState } from '@/components/panels/cosmetics/cosmetics-types';
import type { CustomSegment } from '@/components/panels/cosmetics/cosmetics-types';
import { getDemoSkin } from '@/lib/snake/demo-skins';
import type { DemoSkinDef } from '@/lib/snake/demo-skins';
import {
  drawDemoSnakeWorld,
  createDemoFxState,
  demoRadiiArray,
} from '@/lib/snake/demo-renderer';
import type { DemoFxState } from '@/lib/snake/demo-renderer';
import { clamp } from '@/lib/math-utils';

// ─── Per-frame skin prop & lighten caches (avoid repeated Map.get per bot) ──
// ─── RIGID-HEAD FIX state ───
// RIGID-HEAD (see the junction-facing block inside the renderers below):
// the head sprite faces the exact vector from the first DRAWN body segment
// to the head. No temporal smoothing is applied anywhere — a per-frame
// filter's lag scales with the simulation/snapshot rate, which made OFFLINE
// heads (60Hz sim) visibly rotate during turns while ONLINE (slower feed)
// looked attached. Measured with scripts/head-lag-probe.ts: 6-20° deviation
// before, 0.0° now, identical in both modes.

const _multiColorCache = new Map<string, boolean>();
// PERF: reused per-frame color-groups Map (avoids 30k allocations/sec at 500 snakes × 60fps)
const _colorGroupsScratch = new Map<string, number[]>();

// ── Spawn shield: V3 (owner 2026-11-28) — 6 seconds, REAL PLAYERS ONLY. ──
// Must be clearly visible: big pulsing bubble + shrinking countdown ring,
// FULL brightness for the first 4.5s then a 1.5s fade (the old 2s shield
// faded from the first frame and was effectively invisible). Bots never
// draw a shield (owner: "only real player has the shield, not bots").
function drawSpawnShieldCanvas(
  ctx: CanvasRenderingContext2D,
  hx: number, hy: number, headR: number, zoom: number,
  spawnAge: number, time: number,
): void {
  if (spawnAge < 0 || spawnAge >= SPAWN_PROTECTION_MS) return;
  const FADE_START = SPAWN_PROTECTION_MS * 0.75;
  const t = spawnAge / SPAWN_PROTECTION_MS;
  const alpha = spawnAge < FADE_START ? 1 : Math.max(0, 1 - (spawnAge - FADE_START) / (SPAWN_PROTECTION_MS - FADE_START));
  const shieldR = headR * (3.0 + 0.4 * Math.sin(time * 0.006));
  const rot = time * 0.003;
  const sides = 6;
  ctx.save();
  // glow disc under the bubble — readable on any arena background
  ctx.globalAlpha = alpha * 0.10;
  ctx.fillStyle = '#00e5ff';
  ctx.beginPath();
  ctx.arc(hx, hy, shieldR * 1.15, 0, Math.PI * 2);
  ctx.fill();
  // outer hexagon
  ctx.globalAlpha = alpha * 0.9;
  ctx.strokeStyle = '#00e5ff';
  ctx.lineWidth = 3.5 * zoom;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i <= sides; i++) {
    const a = rot + (i / sides) * Math.PI * 2;
    const px = hx + Math.cos(a) * shieldR;
    const py = hy + Math.sin(a) * shieldR;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.globalAlpha = alpha * 0.22;
  ctx.fillStyle = '#00e5ff';
  ctx.fill();
  // inner counter-rotating hexagon
  ctx.globalAlpha = alpha * 0.55;
  ctx.strokeStyle = '#80f0ff';
  ctx.lineWidth = 2 * zoom;
  const shieldR2 = shieldR * 0.75;
  ctx.beginPath();
  for (let i = 0; i <= sides; i++) {
    const a = -rot * 1.5 + (i / sides) * Math.PI * 2 + 0.5;
    const px = hx + Math.cos(a) * shieldR2;
    const py = hy + Math.sin(a) * shieldR2;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.stroke();
  // countdown ring — full circle at spawn, shrinks to zero at 6s
  const remain = 1 - t;
  if (remain > 0.02) {
    const ringR = shieldR * 1.35;
    ctx.globalAlpha = alpha * 0.85;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3 * zoom;
    ctx.beginPath();
    ctx.arc(hx, hy, ringR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * remain);
    ctx.stroke();
    ctx.globalAlpha = alpha * 0.25;
    ctx.strokeStyle = '#00e5ff';
    ctx.lineWidth = 6 * zoom;
    ctx.beginPath();
    ctx.arc(hx, hy, ringR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * remain);
    ctx.stroke();
  }
  ctx.restore();
}

/** FIX H2 + Tier-2: Interpolated head angle for rendering.
 *  snake.angle only updates on physics ticks (offline) or snapshots (online).
 *  Rotating the head sprite directly to snake.angle makes the head SNAP by the
 *  full per-tick turn (up to ~5.7° while boosting) while its position glides
 *  smoothly — the classic "head tilt/snap when turning" artifact.
 *  Pairing snake.prevAngle (already tracked per tick/snapshot) with the render
 *  alpha gives a continuous rotation on every frame.
 *  Tier-2: prefer renderPrevAngle (saved ONCE PER RENDER FRAME by the game
 *  loops). moveSnake overwrites prevAngle per tick, so with 2+ ticks per frame
 *  the prevAngle lerp spanned only the LAST tick's turn — rotation lagged the
 *  position at low FPS. renderPrevAngle spans the whole frame, matching the
 *  camera/position interpolation span exactly.
 *  alpha >= 1 (bots today, or missing data) → raw angle, zero behavior change. */
function computeRenderAngle(snake: Snake, alpha: number): number {
  if (alpha >= 1) return snake.angle;
  const prev = snake.renderPrevAngle ?? snake.prevAngle;
  if (!Number.isFinite(prev)) return snake.angle;
  return lerpAngle(prev, snake.angle, alpha);
}
const _patternVisCache = new Map<string, ReturnType<typeof getSkinVisualProps>>();
const _presetVisCache = new Map<string, ReturnType<typeof getPresetVisualProps>>();
const _lightenCache = new Map<string, string>(); // LRU-capped (audit fix 2026-09-14)

function cachedIsMultiColor(skinId: string): boolean {
  let v = _multiColorCache.get(skinId);
  if (v === undefined) { v = isMultiColorSkin(skinId); _multiColorCache.set(skinId, v); }
  return v;
}
function cachedGetSkinVisualProps(skinId: string) {
  let v = _patternVisCache.get(skinId);
  if (v === undefined) { v = getSkinVisualProps(skinId); _patternVisCache.set(skinId, v); }
  return v;
}
function cachedGetPresetVisualProps(skinId: string) {
  let v = _presetVisCache.get(skinId);
  if (v === undefined) { v = getPresetVisualProps(skinId); _presetVisCache.set(skinId, v); }
  return v;
}
function cachedLighten(color: string, amt: number): string {
  const key = color + '|' + amt;
  let v = _lightenCache.get(key);
  if (!v) {
    v = lightenHex(color, amt);
    // LRU cap — prevents unbounded growth from custom-skin color picks
    if (_lightenCache.size >= 256) {
      const oldest = _lightenCache.keys().next().value;
      if (oldest) _lightenCache.delete(oldest);
    }
    _lightenCache.set(key, v);
  }
  return v;
}

// ─── Constants ─────────────────────────────────────────────────────────────

/** P7: Compute body draw step based on current radius and zoom.
 *  Ensures segments overlap for solid continuous look at any size/zoom.
 *  At low zoom, divides by min(zoom,1) to draw more segments (prevents dotted lines).
 *  Viewport culling limits actual draw count so the extra segments are cheap.
 *  EXPORTED for scripts/invisible-tail-audit.ts (drawn==hitbox invariant test). */
export function bodyDrawStep(bodyRadius: number, zoom: number = 1): number {
  const base = Math.max(bodyRadius * 1.3, 4);
  return base / Math.min(zoom, 1);
}

/** Smoothed visual segment count per snake (prevents score-driven jitter).
 * Keyed by snake.id. Lerps toward target at ~10% per frame.
 * FIX #13: Pruned every frame to prevent unbounded growth from bot respawns. */
const _smoothSegs = new Map<string, number>();
const _SMOOTH_SEGS_MAX = 1100; // 500 bots + player + margin

/** FIX (online bot jitter): Smoothed render offset per snake (prevents the
 * 20Hz body-shape vibration from path rebuilds during turns). The path is
 * rebuilt every 50ms in online mode → the body shape "swings" at 20Hz. By
 * smoothing the renderOff (the head-interpolation offset applied to the whole
 * snake), the body transitions smoothly instead of jumping at the snapshot rate.
 * Only applied to bots (isBot=true) — the player's own snake needs raw
 * responsiveness. Factor 0.2/frame = ~95% converge in 15 frames (250ms). */
const _smoothOffsets = new Map<string, { x: number; y: number }>();

/** Clean up smoothed offset entries for a snake. */
function clearSmoothedOffset(snakeId: string): void {
  _smoothOffsets.delete(snakeId);
}

/** Clear ALL smoothed offset entries (called from clearAllSmoothedSegs). */
function clearAllSmoothedOffsets(): void {
  _smoothOffsets.clear();
}

/** Clean up smoothed segment + offset entries for a snake. */
export function clearSmoothedSegs(snakeId: string): void {
  _smoothSegs.delete(snakeId);
  clearSmoothedOffset(snakeId);
}

/** Clear ALL smoothed segment + offset entries (e.g. on new game or disconnect). */
export function clearAllSmoothedSegs(): void {
  _smoothSegs.clear();
  clearAllSmoothedOffsets();
}

/** Get smoothed maxSegs — lerps toward raw target, returns rounded int.
 *  PHANTOM-DEATH FIX (RC2, 2026-12-01) "the invisible tail after meals":
 *  the rawMaxSegs target tracks the SERVER hitbox length (cachedBodyLength ×
 *  SEGMENT_SPACING — the exact arc collision.ts walks). The old code lerped
 *  BOTH directions at 10%/frame, so when a snake ate and its score jumped
 *  (e.g. a corpse: 5K → 12K in one tick), the server hitbox extended backward
 *  INSTANTLY while the drawn body needed ~0.4-1s to catch up — up to a few
 *  hundred px of REAL hitbox body rendered as EMPTY space behind the drawn
 *  tail. Crossing that strip looked completely clear and killed the player.
 *  Fix: GROWTH snaps immediately (the path buffer already holds the true
 *  trail, so drawing it is always possible and honest); only SHRINKING keeps
 *  the 10%/frame lerp — shrink lag leaves the drawn body slightly LONGER
 *  than the hitbox for a few frames, which is the safe direction (visible
 *  body where the hitbox already left), and it absorbs boost-burn jitter. */
function getSmoothedMaxSegs(snakeId: string, rawMaxSegs: number): number {
  const prev = _smoothSegs.get(snakeId);
  if (prev === undefined) {
    _smoothSegs.set(snakeId, rawMaxSegs);
    return rawMaxSegs;
  }
  if (rawMaxSegs > prev) {
    // Body grew (ate food) — snap to the true hitbox length immediately.
    _smoothSegs.set(snakeId, rawMaxSegs);
    return rawMaxSegs;
  }
  // Lerp at 10% per frame only while shrinking — takes ~23 frames (0.38s)
  // to converge 90%, keeping boost-burn shrink visually smooth.
  const smoothed = prev + (rawMaxSegs - prev) * 0.1;
  _smoothSegs.set(snakeId, smoothed);
  return Math.round(smoothed);
}

// ─── T53: killer-highlight body-walk mirror ──────────────────────────────────
// The elimination-screen killer halo must be PIXEL-GLUED to the visible body.
// Root cause of the "line extension from the tail" (growing with snake size
// and boost): the halo used to be drawn from an INDEPENDENT arc-walk over the
// raw snapshot path — no interp/extrap offset, no smoothed segment count, no
// culling — while the body is drawn as a fixed-step walk shifted by the
// interpolation offset. Any difference (draw-step slack, snapshot offset,
// boost-stretched buffer, culled killer) showed up as a red needle past the
// tail or a floating red line off-screen. The renderers now stamp the frame
// they drew a snake's body; the halo replays the IDENTICAL walk read-only, so
// divergence is impossible BY CONSTRUCTION.
const _bodyWalkFrame = new Map<string, number>();

/** Per-snake record that its body walk was drawn this render frame. */
function stampBodyWalkFrame(snakeId: string): void {
  if (_bodyWalkFrame.size > _SMOOTH_SEGS_MAX) _bodyWalkFrame.clear();
  _bodyWalkFrame.set(snakeId, _frameCounter);
}

interface BodyWalkMirror {
  count: number;
  /** Screen-space points INCLUDING the render offset — exactly what the
   *  body renderer drew this frame. Head-to-tail order. */
  sxs: Float64Array;
  sys: Float64Array;
  offX: number;
  offY: number;
  headSX: number;
  headSY: number;
}

const _mirrorBuf = {
  sxs: new Float64Array(64),
  sys: new Float64Array(64),
  count: 0,
  offX: 0,
  offY: 0,
  headSX: 0,
  headSY: 0,
};

/**
 * T53: Read-only replay of the EXACT body walk one of the renderers used for
 * this snake THIS render frame (renderSnakeFallback / renderSnakeAtlas must
 * have drawn it — they own the smoothing state). Returns null when the body
 * was not drawn this frame (culled / off-screen / too short) so halo effects
 * can skip cleanly instead of drawing a floating line.
 *
 * Reads (never mutates) the smoothing maps: the values are the POST-lerp ones
 * the renderer just used this frame, so the replayed walk is numerically
 * identical to the drawn body.
 */
export function computeBodyWalkMirror(
  snake: Snake,
  camera: Camera,
  viewport: Viewport,
  alpha: number,
): BodyWalkMirror | null {
  if (_bodyWalkFrame.get(snake.id) !== _frameCounter) return null;
  const smSegs = _smoothSegs.get(snake.id);
  if (smSegs === undefined) return null;
  const maxSegs = Math.round(smSegs);
  if (maxSegs < 2 || snake.path.length < 2) return null;
  if (!Number.isFinite(snake.path.headX) || !Number.isFinite(snake.path.headY)) return null;
  if (!Number.isFinite(camera.x) || !Number.isFinite(camera.y)) return null;

  const zoom = camera.zoom;
  const step = bodyDrawStep(snake.bodyRadius, zoom);
  const cw = viewport.width;
  const ch = viewport.height;
  // INVISIBLE-TAIL FIX (2026-12-02): replay the walk WITHOUT the old
  // vpDiag+500 truncation so the killer halo covers the same arc the
  // renderer draws after the walk-limit removal.
  const walked = walkPathFixedStep(snake.path, step, maxSegs, snake.angle);
  if (walked.count < 2) return null;

  // Read-only replay of the render offset (formula mirrors renderSnakeFallback
  // / renderSnakeAtlas exactly; for bots the POST-lerp value the body used is
  // already in _smoothOffsets — read it, never advance it here).
  const safePrevX = Number.isFinite(snake.prevHeadX) ? snake.prevHeadX : snake.path.headX;
  const safePrevY = Number.isFinite(snake.prevHeadY) ? snake.prevHeadY : snake.path.headY;
  const interpX = safePrevX + (snake.path.headX - safePrevX) * alpha;
  const interpY = safePrevY + (snake.path.headY - safePrevY) * alpha;
  let offX = (interpX - snake.path.headX) * zoom + (snake.extrapX || 0) * zoom;
  let offY = (interpY - snake.path.headY) * zoom + (snake.extrapY || 0) * zoom;
  if (snake.isBot && Number.isFinite(offX) && Number.isFinite(offY)) {
    const prev = _smoothOffsets.get(snake.id);
    if (prev !== undefined) { offX = prev.x; offY = prev.y; }
  }
  if (!Number.isFinite(offX)) offX = 0;
  if (!Number.isFinite(offY)) offY = 0;

  const ct = computeCamTransform(camera, cw, ch);
  if (_mirrorBuf.sxs.length < walked.count) {
    _mirrorBuf.sxs = new Float64Array(walked.count);
    _mirrorBuf.sys = new Float64Array(walked.count);
  }
  for (let i = 0; i < walked.count; i++) {
    _mirrorBuf.sxs[i] = w2sX(walked.xs[i], ct) + offX;
    _mirrorBuf.sys[i] = w2sY(walked.ys[i], ct) + offY;
  }
  _mirrorBuf.count = walked.count;
  _mirrorBuf.offX = offX;
  _mirrorBuf.offY = offY;
  _mirrorBuf.headSX = w2sX(snake.path.headX, ct) + offX;
  _mirrorBuf.headSY = w2sY(snake.path.headY, ct) + offY;
  return _mirrorBuf;
}

// ─── Per-frame caches (avoid localStorage reads every snake) ───────────────

let _frameEquipped: { data: EquippedCosmetics | null; frame: number } | null = null;
let _frameCustomSkin: { data: CustomSkinState | null; frame: number } | null = null;
let _frameCounter = 0;

// ─── Pre-rendered gradient circle cache ────────────────────────────────────
// Key: "color|r|dpr" → OffscreenCanvas with 3D gradient circle.
// Avoids creating 700+ createRadialGradient objects per frame for bot segments.
// drawImage from cached canvas is a GPU-accelerated blit — orders of magnitude
// faster than gradient creation + fill.

const _circleCache = new Map<string, OffscreenCanvas | HTMLCanvasElement>();
const _CIRCLE_CACHE_MAX = 64;

function getCachedGradientCircle(color: string, r: number, dpr: number): OffscreenCanvas | HTMLCanvasElement {
  // Guard: r must be finite and positive for createRadialGradient
  if (!Number.isFinite(r) || r <= 0) r = 3;
  if (!Number.isFinite(dpr) || dpr <= 0) dpr = 1;
  const key = `${color}|${Math.round(r)}|${dpr}`;
  const cached = _circleCache.get(key);
  if (cached) return cached;

  const diameter = Math.ceil(r * 2 * dpr) + 2;
  const oc = typeof OffscreenCanvas !== 'undefined'
    ? new OffscreenCanvas(diameter, diameter)
    : document.createElement('canvas');
  if (!(oc instanceof OffscreenCanvas)) { (oc as HTMLCanvasElement).width = diameter; (oc as HTMLCanvasElement).height = diameter; }

  const cx = oc.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  const half = diameter / (2 * dpr);
  cx.scale(dpr, dpr);

  // 3D radial gradient
  const grad = cx.createRadialGradient(
    half - r * 0.3, half - r * 0.3, r * 0.1,
    half, half, r,
  );
  grad.addColorStop(0, lightenHex(color, 0.3));
  grad.addColorStop(0.5, color);
  grad.addColorStop(1, darkenHex(color, 0.3));
  cx.fillStyle = grad;
  cx.beginPath();
  cx.arc(half, half, r, 0, Math.PI * 2);
  cx.fill();

  // Evict old entries if cache is full
  if (_circleCache.size >= _CIRCLE_CACHE_MAX) {
    const firstKey = _circleCache.keys().next().value;
    if (firstKey !== undefined) _circleCache.delete(firstKey);
  }
  _circleCache.set(key, oc);
  return oc;
}

// ─── Pre-rendered boost glow sprite cache (classic .io-style per-segment glow) ──
// Soft radial gradient circle drawn behind each segment when boosting.
// Replaces the old line-stroke aura which looked like ugly straight lines.
const _boostGlowCache = new Map<string, OffscreenCanvas | HTMLCanvasElement>();
const _BOOST_GLOW_CACHE_MAX = 64;

function getCachedBoostGlow(color: string, r: number, dpr: number): OffscreenCanvas | HTMLCanvasElement {
  if (!Number.isFinite(r) || r <= 0) r = 3;
  if (!Number.isFinite(dpr) || dpr <= 0) dpr = 1;
  const key = `${color}|${Math.round(r)}|${dpr}`;
  const cached = _boostGlowCache.get(key);
  if (cached) return cached;

  const glowR = r * 2.5;
  const diameter = Math.ceil(glowR * 2 * dpr) + 4;
  const oc = typeof OffscreenCanvas !== 'undefined'
    ? new OffscreenCanvas(diameter, diameter)
    : document.createElement('canvas');
  if (!(oc instanceof OffscreenCanvas)) {
    (oc as HTMLCanvasElement).width = diameter;
    (oc as HTMLCanvasElement).height = diameter;
  }
  const cx = oc.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  const center = diameter / (2 * dpr);
  cx.scale(dpr, dpr);

  const glowColor = lightenHex(color, 0.4);
  const n = parseInt(glowColor.replace('#', ''), 16);
  const gr = (n >> 16) & 0xff;
  const gg = (n >> 8) & 0xff;
  const gb = n & 0xff;

  const grad = cx.createRadialGradient(center, center, r * 0.5, center, center, glowR);
  grad.addColorStop(0, `rgba(${gr},${gg},${gb},0.5)`);
  grad.addColorStop(0.4, `rgba(${gr},${gg},${gb},0.25)`);
  grad.addColorStop(0.7, `rgba(${gr},${gg},${gb},0.08)`);
  grad.addColorStop(1, `rgba(${gr},${gg},${gb},0)`);
  cx.fillStyle = grad;
  cx.beginPath();
  cx.arc(center, center, glowR, 0, Math.PI * 2);
  cx.fill();

  if (_boostGlowCache.size >= _BOOST_GLOW_CACHE_MAX) {
    const firstKey = _boostGlowCache.keys().next().value;
    if (firstKey !== undefined) _boostGlowCache.delete(firstKey);
  }
  _boostGlowCache.set(key, oc);
  return oc;
}

/** Get device pixel ratio (cached per frame) */
let _cachedDpr = 1;
function setCachedDpr(dpr: number): void { _cachedDpr = dpr; }
/** Call once at the start of each render frame to invalidate caches. */
function beginRenderFrame(): void {
  _frameCounter++;
  // Clear per-frame skin prop caches (repopulated on first access each frame)
  _multiColorCache.clear();
  _patternVisCache.clear();
  _presetVisCache.clear();
  // NOTE: _lightenCache is NOT cleared — same colors recur across bots,
  // and the cache caps at ~100 unique entries.
  // FIX #13: Prune _smoothSegs to prevent unbounded Map growth
  if (_smoothSegs.size > _SMOOTH_SEGS_MAX) {
    let toRemove = _smoothSegs.size - _SMOOTH_SEGS_MAX;
    for (const key of _smoothSegs.keys()) {
      if (toRemove-- <= 0) break;
      _smoothSegs.delete(key);
    }
  }
}

/** Set DPR for both gradient circle cache and glow sprite cache. */
export function beginRenderFrameWithDpr(dpr: number): void {
  setCachedDpr(dpr);
  setSpriteDpr(dpr);
  beginRenderFrame();
}

/** Cached readEquippedCosmetics — reads localStorage at most once per frame. */
function getCachedEquipped(): EquippedCosmetics | null {
  if (_frameEquipped && _frameEquipped.frame === _frameCounter) return _frameEquipped.data;
  const data = readEquippedCosmetics();
  _frameEquipped = { data, frame: _frameCounter };
  return data;
}

/** Cached readCustomSkinState — reads localStorage at most once per frame. */
function getCachedCustomSkinState(): CustomSkinState | null {
  if (_frameCustomSkin && _frameCustomSkin.frame === _frameCounter) return _frameCustomSkin.data;
  const data = readCustomSkinState();
  _frameCustomSkin = { data, frame: _frameCounter };
  return data;
}

/** Cached player-tag read — reads localStorage at most once per frame.
 *  FIX LAG (regression from commit f4576d7): the old code called
 *  localStorage.getItem + JSON.parse PER SNAKE PER FRAME (~2100 synchronous
 *  I/O calls/sec) → ~15+ ms/frame wasted. The result is identical for all
 *  snakes in a frame, so cache it once. */
let _framePlayerTag: { frame: number; tag: string | null } = { frame: -1, tag: null };
function getCachedPlayerTag(): string | null {
  if (_framePlayerTag.frame === _frameCounter) return _framePlayerTag.tag;
  let tag: string | null = null;
  try {
    const cached = localStorage.getItem('va_player_cache');
    tag = cached ? (JSON.parse(cached)?.userTag ?? null) : null;
  } catch { tag = null; }
  _framePlayerTag = { frame: _frameCounter, tag };
  return tag;
}

// ─── Particle type (render-side) ────────────────────────────────────────────

interface RenderParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  radius: number;
  color: string;
}

/** Per-snake live particle pool */
const particlePools: Map<string, RenderParticle[]> = new Map();
// Legendary snake ids seen in the last pruning window (see legendary block) —
// lets us delete pools for snakes that no longer exist.
const renderedLegendaryIds: Set<string> = new Set();

/** Per-snake smoothed pupil state for lerp-based eye tracking */
const pupilSmoothMap: Map<string, { shiftX: number; shiftY: number; prevAngle: number; angleReady: boolean; smoothAngle: number; prevSmoothAngle: number }> = new Map();

// ─── Demo-registry skins (faithful demo renderer) ───────────────────────────
// The 12 JSON-defined skins from the demo site render through the ported
// demo pipeline (demo-renderer.ts) — the atlas stamp path can only produce
// static approximations of their animated patterns/glow/trails.

const demoFxStates = new Map<string, DemoFxState>();
const renderedDemoIds = new Set<string>();
let _demoDtFrame = -1;
let _demoLastMs = 0;
let _demoDt = 0.016;

/** Real frame dt for the demo particle sims (frame-guarded, clamped). */
function demoFrameDt(time: number): number {
  if (_frameCounter !== _demoDtFrame) {
    let dt = _demoLastMs ? (time - _demoLastMs) / 1000 : 0.016;
    _demoLastMs = time;
    _demoDtFrame = _frameCounter;
    if (dt > 0.05) dt = 0.05;
    if (dt < 0.001) dt = 0.001;
    _demoDt = dt;
  }
  return _demoDt;
}

/**
 * Shared demo-skin draw used by BOTH the atlas path (player) and the
 * fallback path (remote real players). Builds the demo spine in world
 * coords ([head, walked...]), runs trail + pattern + glow + head + extras,
 * then redraws the game UX overlays the demo take-over replaces
 * (steering pointer + name label).
 */
function drawDemoSnakeCommon(
  ctx: CanvasRenderingContext2D,
  snake: Snake,
  demoSkin: DemoSkinDef,
  walked: WalkResult,
  headSX: number,
  headSY: number,
  segRadius: number,
  zoom: number,
  ox: number,
  oy: number,
  time: number,
  headVisible: boolean,
  renderAngle: number,
): void {
  const MAX_DEMO_PTS = 420;
  const n = Math.min(walked.count + 1, MAX_DEMO_PTS);
  const segs: { x: number; y: number }[] = new Array(n);
  segs[0] = { x: snake.path.headX, y: snake.path.headY };
  for (let i = 1; i < n; i++) {
    segs[i] = { x: walked.xs[i - 1], y: walked.ys[i - 1] };
  }
  const radii = demoRadiiArray(segs.length, snake.bodyRadius);

  let fx = demoFxStates.get(snake.id);
  if (!fx) {
    fx = createDemoFxState(220);
    demoFxStates.set(snake.id, fx);
  }
  drawDemoSnakeWorld(ctx, demoSkin, fx, segs, radii, time / 1000, demoFrameDt(time), zoom, ox, oy, true, snake.boosting);
  renderedDemoIds.add(snake.id);

  // Prune trail states of snakes that no longer exist (same cadence as the legendary pools)
  if ((_frameCounter & 127) === 0 && demoFxStates.size > 0) {
    for (const pid of demoFxStates.keys()) {
      if (!renderedDemoIds.has(pid)) demoFxStates.delete(pid);
    }
    renderedDemoIds.clear();
  }

  if (!headVisible) return;

  // RESPONSIVE EYES (2026-09-14 fix): premium/demo skins were drawing static
  // eyes inside drawHead (demo-renderer.ts). Free preset skins get responsive
  // eyes that track the mouse, blink, and dilate on boost — and the user
  // reported premium skins looked different. Overlay drawResponsiveEyes on
  // top of the demo head so premium skins get the same living eyes as free
  // skins. The responsive eyes (white + black pupil) cover the static demo
  // eyes at the same head center position.
  const headDrawR = segRadius * 1.05;
  drawResponsiveEyes(ctx, headSX, headSY, renderAngle, snake.targetAngle, headDrawR, snake.boosting, snake.id, time);

  // Steering pointer + name label (same rules as the atlas head section)
  const headDrawSize = segRadius * 2 * 1.05;
  if (snake.isPlayer) {
    drawDirectionPointer(ctx, snake.id, headSX, headSY, renderAngle, snake.targetAngle, headDrawSize / 2, snake.boosting);
  }
  if (segRadius > 3) {
    let nameAlpha = snake.isPlayer ? 0.9 : 0.5;
    if (snake.isPlayer) {
      const elapsed = time - snake.spawnTime;
      if (elapsed > 3000) {
        nameAlpha = Math.max(0, 0.9 * (1 - (elapsed - 3000) / 1000));
      }
    }
    if (nameAlpha > 0.01) {
      ctx.fillStyle = `rgba(255, 255, 255, ${nameAlpha})`;
      ctx.font = `${Math.max(10, 12 * zoom)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const nameX = Math.round(headSX);
      const nameY = Math.round(headSY - headDrawSize / 2 - 8 * zoom);
      ctx.fillText(snake.name, nameX, nameY);
    }
  }
}

// ─── Path Walker ────────────────────────────────────────────────────────────

/**
 * Walk along a PathBuffer at a fixed pixel step, collecting positions + directions.
 * Returns arrays of {x, y, angle} for each drawn segment.
 * Capped at `maxSegs` segments so body length stays constant regardless of speed.
 */
interface WalkResult {
  xs: Float64Array;
  ys: Float64Array;
  angles: Float64Array;
  count: number;
}

// Reusable walker state (avoids GC pressure)
const _walker = {
  pIdx: 0,
  pFrac: 0,
  pSegLen: 0,
  pSegDx: 0,
  pSegDy: 0,
  prevDx: 0,
  prevDy: 0,
};

// ─── Bot Walk Cache (REMOVED) ────────────────────────────────────────────
// Bot walk cache was eliminated: caching walked positions for 2 frames caused
// visible head-body separation because the head is rendered at a fresh position
// each frame while cached body positions were 1-2 ticks stale. The walk function
// already uses a shared _walker state + pre-allocated _walkResult buffer, so
// the per-frame walk cost is minimal (~1-2ms for 13 visible bots).

/** EXPORTED for scripts/invisible-tail-audit.ts (drawn==hitbox invariant test). */
export function walkPathFixedStep(
  path: { getX: (i: number) => number; getY: (i: number) => number; length: number; headX: number; headY: number },
  step: number,
  maxSegs: number,
  headAngle: number,
  maxWorldDist?: number,
): WalkResult {
  const pathLen = path.length;
  const w = _walker;

  // Pre-allocate result arrays
  let xs = _walkResult.xs;
  let ys = _walkResult.ys;
  let angles = _walkResult.angles;
  if (xs.length < maxSegs) {
    xs = new Float64Array(maxSegs);
    ys = new Float64Array(maxSegs);
    angles = new Float64Array(maxSegs);
    _walkResult.xs = xs;
    _walkResult.ys = ys;
    _walkResult.angles = angles;
  }

  if (pathLen < 2) {
    _walkResult.count = 0;
    return _walkResult;
  }

  const headX = path.headX;
  const headY = path.headY;
  // P2: If maxWorldDist is set, stop walking once cumulative distance exceeds it.
  // This prevents walking 10,000+ path points for long snakes when only ~200
  // segments could possibly be visible on screen.
  const hasDistLimit = maxWorldDist !== undefined && maxWorldDist > 0;
  let cumDist = 0;

  // Initialize walker at head (path[0] → path[1])
  w.pIdx = 0;
  w.pFrac = 0;
  w.pSegDx = path.getX(1) - headX;
  w.pSegDy = path.getY(1) - headY;
  w.pSegLen = Math.sqrt(w.pSegDx * w.pSegDx + w.pSegDy * w.pSegDy);
  // Initial direction (from head toward path[1])
  w.prevDx = w.pSegLen > 0.01 ? w.pSegDx / w.pSegLen : Math.cos(headAngle);
  w.prevDy = w.pSegLen > 0.01 ? w.pSegDy / w.pSegLen : Math.sin(headAngle);

  let count = 0;

  for (let s = 1; s <= maxSegs; s++) {
    let toWalk = step;
    let reachedEnd = false;

    while (toWalk > 0.01) {
      if (w.pSegLen < 0.01) {
        w.pIdx++;
        w.pFrac = 0;
        if (w.pIdx + 1 < pathLen) {
          const sx = path.getX(w.pIdx);
          const sy = path.getY(w.pIdx);
          w.pSegDx = path.getX(w.pIdx + 1) - sx;
          w.pSegDy = path.getY(w.pIdx + 1) - sy;
          w.pSegLen = Math.sqrt(w.pSegDx * w.pSegDx + w.pSegDy * w.pSegDy);
        } else {
          w.pSegLen = 0;
          reachedEnd = true;
          break;
        }
        continue;
      }

      const avail = w.pSegLen * (1 - w.pFrac);
      if (avail <= 0.01) {
        // Save direction before advancing
        if (w.pSegLen > 0.01) {
          w.prevDx = w.pSegDx / w.pSegLen;
          w.prevDy = w.pSegDy / w.pSegLen;
        }
        w.pIdx++;
        w.pFrac = 0;
        if (w.pIdx + 1 < pathLen) {
          const sx = path.getX(w.pIdx);
          const sy = path.getY(w.pIdx);
          w.pSegDx = path.getX(w.pIdx + 1) - sx;
          w.pSegDy = path.getY(w.pIdx + 1) - sy;
          w.pSegLen = Math.sqrt(w.pSegDx * w.pSegDx + w.pSegDy * w.pSegDy);
        } else {
          w.pSegLen = 0;
          reachedEnd = true;
          break;
        }
        continue;
      }

      if (avail <= toWalk) {
        toWalk -= avail;
        // Save direction before advancing
        if (w.pSegLen > 0.01) {
          w.prevDx = w.pSegDx / w.pSegLen;
          w.prevDy = w.pSegDy / w.pSegLen;
        }
        w.pIdx++;
        w.pFrac = 0;
        if (w.pIdx + 1 < pathLen) {
          const sx = path.getX(w.pIdx);
          const sy = path.getY(w.pIdx);
          w.pSegDx = path.getX(w.pIdx + 1) - sx;
          w.pSegDy = path.getY(w.pIdx + 1) - sy;
          w.pSegLen = Math.sqrt(w.pSegDx * w.pSegDx + w.pSegDy * w.pSegDy);
        } else {
          w.pSegLen = 0;
          reachedEnd = true;
          break;
        }
      } else {
        w.pFrac += toWalk / w.pSegLen;
        toWalk = 0;
      }
    }

    // Compute position
    let wx: number, wy: number;
    if (reachedEnd && w.pIdx < pathLen) {
      wx = path.getX(Math.min(w.pIdx, pathLen - 1));
      wy = path.getY(Math.min(w.pIdx, pathLen - 1));
    } else if (w.pSegLen > 0.01) {
      const sx = path.getX(w.pIdx);
      const sy = path.getY(w.pIdx);
      wx = sx + w.pSegDx * w.pFrac;
      wy = sy + w.pSegDy * w.pFrac;
    } else {
      wx = path.getX(Math.min(w.pIdx, pathLen - 1));
      wy = path.getY(Math.min(w.pIdx, pathLen - 1));
    }

    // Compute angle (direction of travel at this point)
    let segAngle: number;
    if (w.pSegLen > 0.01) {
      segAngle = Math.atan2(w.pSegDy, w.pSegDx);
    } else {
      segAngle = Math.atan2(w.prevDy, w.prevDx);
    }

    xs[count] = wx;
    ys[count] = wy;
    angles[count] = segAngle;
    count++;

    // P2: Early exit for viewport-culled walking.
    // Once we've walked far enough that no more segments could be visible,
    // stop. The first segment (head) is at cumDist=0.
    if (hasDistLimit) {
      cumDist += step;
      if (cumDist > maxWorldDist!) break;
    }

    if (reachedEnd) break;
  }

  _walkResult.count = count;
  return _walkResult;
}

// Reusable walk result
const _walkResult: WalkResult = { xs: new Float64Array(64), ys: new Float64Array(64), angles: new Float64Array(64), count: 0 };

// ─── Head facing: fixed-lookback probe ──────────────────────────────────────
/** Direction of the last HEAD_LOOKBACK_PX of traveled path.
 *  The previous scheme (head − walked[0]) spanned one full DRAW step, which in
 *  world units is 1.3×bodyRadius/min(zoom,1) — up to 100+px on large snakes.
 *  Against the 16.7px turn radius that chord wrapped up to 192° of curvature,
 *  so the head sprite swung wildly during turns and read as "head rotating"
 *  (measured: scripts/junction-probe.ts). A fixed 5px lookback keeps the
 *  deviation ≤ 8.6° at ANY size. The offline path and the online rebuilt path
 *  share the same ~3px point spacing, so behavior is IDENTICAL in both modes. */
const HEAD_LOOKBACK_PX = 5;
function computeHeadFacingFromPath(
  path: { getX: (i: number) => number; getY: (i: number) => number; length: number; headX: number; headY: number },
  fallback: number,
): number {
  const hx = path.headX;
  const hy = path.headY;
  let acc = 0;
  let px = hx, py = hy;
  const n = Math.min(path.length, 8); // ~2 points needed at 3px spacing; 8 = safe
  for (let i = 1; i < n; i++) {
    const qx = path.getX(i);
    const qy = path.getY(i);
    const dx = qx - px, dy = qy - py;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d > 0.001 && acc + d >= HEAD_LOOKBACK_PX) {
      const t = (HEAD_LOOKBACK_PX - acc) / d;
      const prX = px + dx * t;
      const prY = py + dy * t;
      const fx = hx - prX, fy = hy - prY;
      const fl = Math.sqrt(fx * fx + fy * fy);
      return fl > 0.001 ? Math.atan2(fy, fx) : fallback;
    }
    acc += d;
    px = qx; py = qy;
  }
  return fallback;
}

// ─── Main atlas renderer ────────────────────────────────────────────────────

export function renderSnakeAtlas(
  ctx: CanvasRenderingContext2D,
  snake: Snake,
  camera: Camera,
  viewport: Viewport,
  atlasManager: SkinAtlasManager,
  time: number,
  mouseScreenX?: number,
  mouseScreenY?: number,
  _snap?: boolean, // Tier-2: REMOVED — snapping retired by world-to-screen unify (kept for call-site compat)
  alpha: number = 1.0,
  selfId?: string,
): void {
  // FIX MULTI-1: self-specific visuals (steering pointer, local cosmetics,
  // own-name fade) apply ONLY to THIS device's snake. Online callers pass
  // the authoritative self id; offline callers omit it and the isPlayer
  // flag remains the signal (single local player → exactly one real snake).
  const isSelf = selfId === undefined ? snake.isPlayer : snake.id === selfId;
  const effectivePath = snake.path;

  // 2026-09-12: the 12 demo-registry skins take the FAITHFUL demo renderer
  // (below, after the spine walk) — both the atlas stamps and the shape
  // fallback only approximate these procedural skins.
  const demoSkin = getDemoSkin(snake.skinId);

  // Skins with custom segments (presets equipped via localStorage or
  // custom-lab-skin) must use the fallback renderer which supports
  // per-segment shape / taper / glow.  The atlas path draws uniform
  // circle sprites and would lose those features.
  const customState = getCachedCustomSkinState();
  const hasCustomSegments =
    customState?.useCustomSkin === true &&
    customState.currentSkin === snake.skinId &&
    (customState.customSkinSegments?.length ?? 0) > 0;

  // Pattern-based skins (neon, rainbow, metallic, etc.) need shape-aware rendering
  const patternVisuals = cachedGetSkinVisualProps(snake.skinId);

  // Preset skins (preset-fish, preset-lion, etc.) need shape-aware rendering too
  const presetVisuals = !patternVisuals ? cachedGetPresetVisualProps(snake.skinId) : null;

  if (!demoSkin && (snake.skinId === 'custom-lab-skin' || hasCustomSegments || patternVisuals || presetVisuals)) {
    renderSnakeFallback(ctx, snake, camera, viewport, time, mouseScreenX, mouseScreenY, undefined, alpha); // Tier-2: snap retired
    return;
  }

  let atlas = atlasManager.getAtlas(snake.skinId);
  if (!atlas && !demoSkin) {
    renderSnakeFallback(ctx, snake, camera, viewport, time, mouseScreenX, mouseScreenY, undefined, alpha); // Tier-2: snap retired
    return;
  }
  if (!atlas) {
    // Demo skin without a cached atlas: build it once so the atlas-typed code
    // below stays sound (the demo branch returns before using it).
    atlasManager.buildAtlas(getSkinAsset(snake.skinId));
    atlas = atlasManager.getAtlas(snake.skinId);
    if (!atlas) return;
  }

  const pathLen = effectivePath.length;
  if (pathLen < 2) return;

  // FIX H2: continuous head rotation for this frame (see computeRenderAngle)
  const renderAngle = computeRenderAngle(snake, alpha);

  const headWx = effectivePath.headX;
  const headWy = effectivePath.headY;

  // Guard against non-finite values (can happen with online mode interpolation)
  if (!Number.isFinite(headWx) || !Number.isFinite(headWy)) return;
  if (!Number.isFinite(camera.x) || !Number.isFinite(camera.y)) return;

  const zoom = camera.zoom;

  // ── Calculate logical body length using cached value (avoids Math.log per frame) ──
  const logicalLen = snake.cachedBodyLength;
  const visualLen = logicalLen * SEGMENT_SPACING;
  const step = bodyDrawStep(snake.bodyRadius, zoom);
  const rawMaxSegs = Math.ceil(visualLen / step);
  const maxSegs = getSmoothedMaxSegs(snake.id, rawMaxSegs);

  // Culling
  const cullMargin = visualLen + 100;
  if (headWx < viewport.left - cullMargin || headWx > viewport.right + cullMargin) return;
  if (headWy < viewport.top - cullMargin || headWy > viewport.bottom + cullMargin) return;
  const cw = viewport.width;
  const ch = viewport.height;
  const camZoomX = cw / 2;
  const camZoomY = ch / 2;
  const segRadius = snake.bodyRadius * zoom;

  // P3 FIX #10: Non-linear head scale — large snakes have proportionally smaller heads
  // Small snakes: 15% bigger head, large snakes: ~5% bigger head
  const headScale = cachedIsMultiColor(snake.skinId)
    ? 1.0
    : 1.15 - 0.1 * Math.log2(1 + snake.score / 1000);
  const clampedHeadScale = Math.max(1.0, Math.min(1.15, headScale));

  // FIX 1: Render-time interpolation offset.
  // Shifts the entire snake to match the camera's interpolated head position,
  // eliminating the camera/body desync that causes visible jitter.
  // Guard: prevHeadX/Y can be NaN in online mode (RemoteSnakeManager adapters)
  // — fall back to no interpolation (offset = 0) rather than propagating NaN.
  const safePrevX = Number.isFinite(snake.prevHeadX) ? snake.prevHeadX : snake.path.headX;
  const safePrevY = Number.isFinite(snake.prevHeadY) ? snake.prevHeadY : snake.path.headY;
  const interpHeadX = safePrevX + (snake.path.headX - safePrevX) * alpha;
  const interpHeadY = safePrevY + (snake.path.headY - safePrevY) * alpha;
  const safeInterpX = Number.isFinite(interpHeadX) ? interpHeadX : snake.path.headX;
  const safeInterpY = Number.isFinite(interpHeadY) ? interpHeadY : snake.path.headY;
  const rawRenderOffX = (safeInterpX - snake.path.headX) * zoom + (snake.extrapX || 0) * zoom;
  const rawRenderOffY = (safeInterpY - snake.path.headY) * zoom + (snake.extrapY || 0) * zoom;
  // REVERTED to working state: _smoothOffsets is bots-only. In offline mode,
  // extrapX is undefined → the smoothing condition fails → no lag on offline
  // snakes. Extending it to all snakes broke offline (added 250ms lag).
  let renderOffX = rawRenderOffX;
  let renderOffY = rawRenderOffY;
  if (snake.isBot && Number.isFinite(rawRenderOffX) && Number.isFinite(rawRenderOffY)) {
    const prevOff = _smoothOffsets.get(snake.id);
    if (prevOff === undefined) {
      _smoothOffsets.set(snake.id, { x: rawRenderOffX, y: rawRenderOffY });
    } else {
      const smX = prevOff.x + (rawRenderOffX - prevOff.x) * 0.2;
      const smY = prevOff.y + (rawRenderOffY - prevOff.y) * 0.2;
      _smoothOffsets.set(snake.id, { x: smX, y: smY });
      renderOffX = smX;
      renderOffY = smY;
    }
  }
  // Prune (same pattern as _smoothSegs).
  if (_smoothOffsets.size > _SMOOTH_SEGS_MAX) _smoothOffsets.clear();
  // Zero-allocation world-to-screen: compute transform once, inline per coordinate
  const ct = computeCamTransform(camera, cw, ch);

  const vl = viewport.left - 40;
  const vr = viewport.right + 40;
  const vt = viewport.top - 40;
  const vb = viewport.bottom + 40;

  // ── Head visibility & screen pos (needed by spawn shield + head rendering) ──
  const headVisible = headWx >= vl && headWx <= vr && headWy >= vt && headWy <= vb;
  const headSX = w2sX(headWx, ct) + renderOffX;
  const headSY = w2sY(headWy, ct) + renderOffY;
  const atlasHeadR = segRadius * clampedHeadScale;

  // ── Spawn shield: V3 — REAL PLAYERS ONLY, visible for the whole 6s ──
  const spawnAge = time - snake.spawnTime;
  if (spawnAge < SPAWN_PROTECTION_MS && headVisible && !snake.isBot) {
    drawSpawnShieldCanvas(ctx, headSX, headSY, atlasHeadR, zoom, spawnAge, time);
    ctx.globalAlpha = 0.5 + 0.5 * (spawnAge / SPAWN_PROTECTION_MS);
  }

  const isEpic = !demoSkin && atlas.rarity === 'epic';
  const isLegendary = !demoSkin && atlas.rarity === 'legendary';
  const animation = snake.rarity === 'epic' || snake.rarity === 'legendary'
    ? getAnimationForSkin(snake.skinId)
    : undefined;

  // ── Legendary: emit and update particles ──
  if (isLegendary) {
    const pool = particlePools.get(snake.id) ?? [];
    const emitted = atlasManager.emitParticles(
      snake.path, snake.angle, time, LEGENDARY_EMITTER_CONFIG,
    );
    // HARDENING (2026-09-05): loop-push instead of spread — `pool.push(...emitted)`
    // throws RangeError "Maximum call stack size exceeded" when `emitted` is large.
    for (let e = 0; e < emitted.length; e++) pool.push(emitted[e]);
    // HARD cap on live particles per snake (legendary config: 30/s, 0.8s life
    // → steady state ≈ 24; 240 gives a 10x safety margin).
    if (pool.length > 240) pool.splice(0, pool.length - 240);
    const updated = atlasManager.updateParticles(pool, 1 / 60);
    particlePools.set(snake.id, updated);
    // Prune pools of snakes that are gone (map is keyed by snake id and never
    // cleaned — a long session with many legendary snakes leaked entries).
    if ((_frameCounter & 127) === 0 && particlePools.size > 0) {
      for (const pid of particlePools.keys()) {
        if (!renderedLegendaryIds.has(pid)) particlePools.delete(pid);
      }
      renderedLegendaryIds.clear();
    }
    renderedLegendaryIds.add(snake.id);
  }

  // ── Walk path at dynamic step (based on radius), capped to maxSegs ──
  // INVISIBLE-TAIL FIX (2026-12-02, root cause A): the old P2 walk limit
  // (screenDiag/zoom + 500 world px) truncated the DRAWN body while
  // collision.ts walks the FULL visualLen hitbox. Big snakes (ranked bots
  // 50K-100K score → 1528-1776px bodies) on small screens left 150-860px of
  // real, lethal body UNDRAWN behind the visible tail tip — the classic
  // "it died hitting nothing / the tail was 400-800px away" report. The walk
  // is already bounded by maxSegs (visualLen/step ≈ 120-250 segments, ~1-2ms
  // for 13 bots), so the limit saved nothing and only broke the
  // drawn==hitbox invariant. No distance limit from here on.
  const walked = walkPathFixedStep(effectivePath, step, maxSegs, snake.angle);
  // T53: stamp that this snake's body walk was drawn this frame (the killer
  // highlight halo replays it read-only via computeBodyWalkMirror).
  stampBodyWalkFrame(snake.id);

  // ── RIGID-HEAD: fixed-lookback facing (identical offline / online) ──
  // Direction of the last 5px of path. The previous chord (head − walked[0])
  // spanned a full draw step (1.3×radius/zoom world px — 100+px on big snakes)
  // and swung up to 192° on the 16.7px turn radius. See computeHeadFacingFromPath.
  const headFacing = walked.count >= 1
    ? computeHeadFacingFromPath(effectivePath, renderAngle)
    : renderAngle;

  // ── DEMO REGISTRY SKINS: faithful procedural demo renderer ──
  // Replaces boost glow / spine stroke / sprite loop / head entirely — the
  // demo pipeline draws its own always-on glow, body, pattern, head and
  // extras, and spawns the skin's real trail particles. Pointer + name are
  // redrawn inside the helper so gameplay UX is unchanged.
  if (demoSkin) {
    // BOOST GLOW for premium/demo skins — fix (2026-09-14):
    // Was missing because the early return skipped the boost-glow block.
    // Also uses demoSkin.glow.color (bright accent) instead of snake.color
    // (dark base) so the glow is actually visible — premium skins have dark
    // base colors that produce a near-invisible glow with snake.color.
    if (snake.boosting && walked.count > 0) {
      const boostColor = demoSkin.glow?.color || snake.headColor || snake.color;
      const boostGlow = getCachedBoostGlow(boostColor, segRadius, _cachedDpr);
      const glowR = segRadius * 2.5;
      const pulse = 0.6 + 0.2 * Math.sin(time * 0.008);
      ctx.save();
      ctx.globalAlpha = pulse;
      for (let i = walked.count - 1; i >= 0; i--) {
        const wx = walked.xs[i];
        const wy = walked.ys[i];
        if (wx < vl || wx > vr || wy < vt || wy > vb) continue;
        const sx = w2sX(wx, ct) + renderOffX;
        const sy = w2sY(wy, ct) + renderOffY;
        ctx.drawImage(boostGlow, sx - glowR, sy - glowR, glowR * 2, glowR * 2);
      }
      ctx.restore();
    }
    const ox = camZoomX + renderOffX - camera.x * zoom;
    const oy = camZoomY + renderOffY - camera.y * zoom;
    drawDemoSnakeCommon(ctx, snake, demoSkin, walked, headSX, headSY, segRadius, zoom, ox, oy, time, headVisible, renderAngle);
    return;
  }

  // ── BOOST GLOW: Per-segment soft glow (classic .io style) ──
  if (snake.boosting && walked.count > 0) {
    const boostGlow = getCachedBoostGlow(snake.color, segRadius, _cachedDpr);
    const glowR = segRadius * 2.5;
    const pulse = 0.6 + 0.2 * Math.sin(time * 0.008);
    ctx.save();
    ctx.globalAlpha = pulse;
    for (let i = walked.count - 1; i >= 0; i--) {
      const wx = walked.xs[i];
      const wy = walked.ys[i];
      if (wx < vl || wx > vr || wy < vt || wy > vb) continue;
      const sx = w2sX(wx, ct) + renderOffX;
      const sy = w2sY(wy, ct) + renderOffY;
      ctx.drawImage(boostGlow, sx - glowR, sy - glowR, glowR * 2, glowR * 2);
    }
    ctx.restore();
  }

  // ── Body spine: thick line along the body path ensures visual continuity.
  //  Drawn BEFORE individual segment sprites so any gaps between circles are
  //  filled by this continuous sausage-link base. Uses the body color at
  //  reduced opacity so it blends under the detailed segment sprites.
  if (walked.count > 0) {
    ctx.save();
    ctx.strokeStyle = snake.color;
    ctx.lineWidth = segRadius * 1.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    // JUNCTION FIX: start the spine AT THE HEAD so the head-to-first-segment
    // junction is always filled. Previously the spine stopped at walked[0]; at
    // low zoom the head/segment circles stopped overlapping and a visible gap
    // opened between head and body that grew as the snake grew (measured:
    // scripts/junction-probe.ts — GAP 1.1px @300K score, 3.9px @1M).
    ctx.moveTo(headSX, headSY);
    for (let i = 0; i < walked.count; i++) {
      const sx = (walked.xs[i] - camera.x) * zoom + camZoomX + renderOffX;
      const sy = (walked.ys[i] - camera.y) * zoom + camZoomY + renderOffY;
      ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    ctx.restore();
  }

  // ── Draw body segments (tail → head for proper layering) ──
  // PERF FIX: Replace per-segment save/translate/rotate/restore with setTransform.
  // save/restore pushes/pops entire canvas state (~1μs each × 200 segments = 200μs).
  // setTransform just sets 6 numbers directly (~0.1μs each). Also inlines
  // worldToScreen math to avoid 200 object allocations per frame.
  const drawSize = segRadius * 2;
  const halfDraw = drawSize / 2;
  const bodyLen = atlas.body.length;
  // FIX: Epic/legendary per-segment glow ONLY while boosting (was always-on)
  const hasEpicEffect = isEpic && animation && snake.boosting;

  // ── Boost glow halo (slither.io style) ──────────────────────────────
  // Drawn BEFORE body stamps so it appears behind them. Uses additive blend
  // for a bright shimmer. Pulses at ~12Hz. Only for the player's own snake
  // (snake.boosting is authoritative for self).
  if (snake.boosting && isSelf) {
    const pulse = 0.7 + 0.3 * Math.sin(time / 80);
    const glowR = segRadius * (1.8 + pulse * 0.3);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = `rgba(34, 211, 238, ${0.18 * pulse})`;
    ctx.beginPath();
    for (let i = walked.count - 1; i >= 0; i--) {
      const wx = walked.xs[i];
      const wy = walked.ys[i];
      if (wx < vl || wx > vr || wy < vt || wy > vb) continue;
      const sx = (wx - camera.x) * zoom + camZoomX + renderOffX;
      const sy = (wy - camera.y) * zoom + camZoomY + renderOffY;
      ctx.moveTo(sx + glowR, sy);
      ctx.arc(sx, sy, glowR, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.restore();
  }

  for (let i = walked.count - 1; i >= 0; i--) {
    const wx = walked.xs[i];
    const wy = walked.ys[i];
    if (wx < vl || wx > vr || wy < vt || wy > vb) continue;

    // Inline worldToScreen + renderOffset (avoids object allocation)
    const sx = (wx - camera.x) * zoom + camZoomX + renderOffX;
    const sy = (wy - camera.y) * zoom + camZoomY + renderOffY;
    const segAngle = walked.angles[i];

    const bodyIdx = i % bodyLen;
    const region = atlas.body[bodyIdx];

    if (hasEpicEffect) {
      // Epic/legendary effects need save/restore for globalAlpha changes
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(segAngle);
      atlasManager.applyEpicEffect(ctx, animation, time, 0, 0, drawSize, snake.color);
      ctx.drawImage(atlas.canvas, region.x, region.y, region.width, region.height, -halfDraw, -halfDraw, drawSize, drawSize);
      atlasManager.resetEpicEffect(ctx);
      ctx.restore();
    } else {
      // Standard skin: use setTransform (much faster than save/translate/rotate/restore)
      const cosA = Math.cos(segAngle);
      const sinA = Math.sin(segAngle);
      ctx.setTransform(cosA * _cachedDpr, sinA * _cachedDpr, -sinA * _cachedDpr, cosA * _cachedDpr, sx * _cachedDpr, sy * _cachedDpr);
      ctx.drawImage(atlas.canvas, region.x, region.y, region.width, region.height, -halfDraw, -halfDraw, drawSize, drawSize);
    }
  }
  // Reset transform to base DPR scale after setTransform usage
  ctx.setTransform(_cachedDpr, 0, 0, _cachedDpr, 0, 0);

  // ── Body border (slither.io style darker outline) ───────────────────
  // Stroke a thin darker ring around every body segment so the snake has a
  // visible rim against any background (including same-color collisions and
  // dark arena backgrounds). Drawn after the body stamps so it sits on top
  // of the sprite edges.
  {
    const borderW = Math.max(0.8, segRadius * 0.13);
    ctx.strokeStyle = darkenHex(snake.color, 0.4);
    ctx.lineWidth = borderW;
    ctx.beginPath();
    for (let i = walked.count - 1; i >= 0; i--) {
      const wx = walked.xs[i];
      const wy = walked.ys[i];
      if (wx < vl || wx > vr || wy < vt || wy > vb) continue;
      const sx = (wx - camera.x) * zoom + camZoomX + renderOffX;
      const sy = (wy - camera.y) * zoom + camZoomY + renderOffY;
      ctx.moveTo(sx + segRadius, sy);
      ctx.arc(sx, sy, segRadius, 0, Math.PI * 2);
    }
    ctx.stroke();
  }

  // ── Head ──
  if (headVisible) {
    const hsx = headSX;
    const hsy = headSY;
    const headDrawSize = segRadius * 2 * 1.05;

    // ── Boost head glow (slither.io style shimmer) ────────────────────
    // Pulsing cyan glow around the head when boosting. Additive blend for
    // a bright shimmer. Only for the player's own snake.
    if (snake.boosting && isSelf && Number.isFinite(hsx) && Number.isFinite(hsy)) {
      const pulse = 0.7 + 0.3 * Math.sin(time / 80);
      const glowR = (headDrawSize / 2) * (2.5 + pulse * 0.5);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const headGlow = ctx.createRadialGradient(hsx, hsy, 0, hsx, hsy, glowR);
      headGlow.addColorStop(0, `rgba(34, 211, 238, ${0.5 * pulse})`);
      headGlow.addColorStop(0.4, `rgba(34, 211, 238, ${0.2 * pulse})`);
      headGlow.addColorStop(1, 'rgba(34, 211, 238, 0)');
      ctx.fillStyle = headGlow;
      ctx.beginPath();
      ctx.arc(hsx, hsy, glowR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Legendary glow underlay — only while boosting (was always-on)
    if (isLegendary && snake.boosting && Number.isFinite(hsx) && Number.isFinite(hsy) && headDrawSize > 0) {
      const glowR = headDrawSize / 2 + LEGENDARY_GLOW_SIZE * zoom;
      if (glowR <= 0) return;
      const intensity = 0.25 + 0.15 * Math.sin(time * 3);
      ctx.save();
      ctx.globalAlpha = intensity;
      const glowGrad = ctx.createRadialGradient(hsx, hsy, headDrawSize / 4, hsx, hsy, glowR);
      glowGrad.addColorStop(0, snake.headColor);
      glowGrad.addColorStop(0.5, 'rgba(251,191,36,0.15)');
      glowGrad.addColorStop(1, 'rgba(251,191,36,0)');
      ctx.fillStyle = glowGrad;
      ctx.beginPath();
      ctx.arc(hsx, hsy, glowR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // ── Spawn shield: V3 — REAL PLAYERS ONLY, visible for the whole 6s ──
    const spawnAge2 = time - snake.spawnTime;
    if (spawnAge2 < SPAWN_PROTECTION_MS && !snake.isBot) {
      drawSpawnShieldCanvas(ctx, hsx, hsy, atlasHeadR, zoom, spawnAge2, time);
      ctx.globalAlpha = 0.5 + 0.5 * (spawnAge2 / SPAWN_PROTECTION_MS);
    }

    ctx.save();
    ctx.translate(hsx, hsy);
    // RIGID-HEAD: rotate to the junction-derived facing (always aligned with
    // the visible body) — no temporal filter, zero lag, no pivot.
    ctx.rotate(headFacing);

    if (isLegendary && animation && snake.boosting) {
      atlasManager.applyEpicEffect(ctx, animation, time, 0, 0, headDrawSize, snake.headColor);
    }

    ctx.drawImage(
      atlas.canvas,
      atlas.head.x, atlas.head.y, atlas.head.width, atlas.head.height,
      -headDrawSize / 2, -headDrawSize / 2, headDrawSize, headDrawSize,
    );

    atlasManager.resetEpicEffect(ctx);
    ctx.restore();

    // Screen-space 3D shading overlay — fixed light from upper-left.
    // Drawn AFTER ctx.restore() so it does NOT rotate with the head.
    // This fixes the tilt illusion where the baked gradient rotated with
    // the head, making it look like the head banked the wrong way when turning.
    const headR = headDrawSize / 2;
    ctx.save();
    ctx.beginPath();
    ctx.arc(hsx, hsy, headR, 0, Math.PI * 2);
    ctx.clip();
    if (Number.isFinite(hsx) && Number.isFinite(hsy) && Number.isFinite(headR) && headR > 0) {
    const headShade = ctx.createRadialGradient(
      hsx - headR * 0.3, hsy - headR * 0.3, headR * 0.05,
      hsx + headR * 0.1, hsy + headR * 0.1, headR * 1.05,
    );
    headShade.addColorStop(0, 'rgba(255,255,255,0.30)');
    headShade.addColorStop(0.45, 'rgba(255,255,255,0.05)');
    headShade.addColorStop(0.55, 'rgba(0,0,0,0)');
    headShade.addColorStop(1, 'rgba(0,0,0,0.28)');
    ctx.fillStyle = headShade;
    ctx.fillRect(hsx - headR, hsy - headR, headDrawSize, headDrawSize);
    } // end finite guard
    ctx.restore();

    // Direction pointer — self only, shows where snake is steering (arrow replaces mouse cursor)
    if (isSelf) {
      drawDirectionPointer(ctx, snake.id, hsx, hsy, renderAngle, snake.targetAngle, headDrawSize / 2, snake.boosting);
    }

    // Ultra-responsive eyes — track raw mouse position relative to head
    // Skip if a custom eye cosmetic is equipped (it draws its own eyes).
    const equipped = getCachedEquipped();
    const hasCustomEyes = isSelf && !!equipped?.eyes && equipped?.eyes !== 'none';
    if (!hasCustomEyes) {
      // Eye sockets ride WITH the head (neck facing); pupils still track the
      // mouse via targetAngle inside drawResponsiveEyes.
      drawResponsiveEyes(ctx, hsx, hsy, headFacing, snake.targetAngle, headDrawSize / 2, snake.boosting, snake.id, time);
    }

    // Equipped face cosmetics (custom eyes draw here, others like hat/mouth always draw)
    if (isSelf) {
      renderEquippedCosmetics(ctx, { hx: hsx, hy: hsy, hr: headDrawSize / 2, angle: headFacing, time, boosting: snake.boosting, mouseScreenX, mouseScreenY });
    }

    // Head glow pulse when boosting
    if (snake.boosting && segRadius > 3) {
      if (Number.isFinite(hsx) && Number.isFinite(hsy) && Number.isFinite(headDrawSize) && headDrawSize > 0) {
        ctx.save();
        ctx.globalAlpha = 0.45 + 0.2 * Math.sin(time * 0.01);
        const hGlowR = headDrawSize * 2.2;
        const hGlow = ctx.createRadialGradient(hsx, hsy, headDrawSize / 3, hsx, hsy, hGlowR);
        hGlow.addColorStop(0, cachedLighten(snake.headColor || snake.color, 0.5));
        hGlow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = hGlow;
        ctx.beginPath();
        ctx.arc(hsx, hsy, hGlowR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Name label — round to integer pixels to prevent sub-pixel text jitter.
    // Own name: visible for 3s after spawn, then fades out over 1s.
    // Other names: always visible.
    if (segRadius > 3) {
      let nameAlpha = isSelf ? 0.9 : 0.5;
      if (isSelf) {
        const elapsed = time - snake.spawnTime;
        if (elapsed > 3000) {
          nameAlpha = Math.max(0, 0.9 * (1 - (elapsed - 3000) / 1000));
        }
      }
      if (nameAlpha > 0.01) {
        ctx.fillStyle = `rgba(255, 255, 255, ${nameAlpha})`;
        ctx.font = `${Math.max(10, 12 * zoom)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        const nameX = Math.round(hsx);
        const nameY = Math.round(hsy - headDrawSize / 2 - 8 * zoom);
        ctx.fillText(snake.name, nameX, nameY);
      }
    }

  }

  // ── Render particles for legendary snakes ──
  if (isLegendary) {
    const pool = particlePools.get(snake.id);
    if (pool) {
      for (const p of pool) {
        if (p.x < vl || p.x > vr || p.y < vt || p.y > vb) continue;
        const px = w2sX(p.x, ct) + renderOffX;
        const py = w2sY(p.y, ct) + renderOffY;
        const alpha = clamp(p.life / p.maxLife, 0, 1);
        const pr = p.radius * zoom;
        ctx.globalAlpha = alpha * 0.8;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }

  ctx.globalAlpha = 1;
}

// ─── Fallback renderer (simple circles, fixed-spacing) ─────────────────────

export function renderSnakeFallback(
  ctx: CanvasRenderingContext2D,
  snake: Snake,
  camera: Camera,
  viewport: Viewport,
  now: number,
  mouseScreenX?: number,
  mouseScreenY?: number,
  _snap?: boolean, // Tier-2: REMOVED — snapping retired by world-to-screen unify (kept for call-site compat)
  alpha: number = 1.0,
  lodFar?: number,
  selfId?: string,
): void {
  // P8: LOD — far bots skip eyes, name, direction pointer, shield
  const isFar = lodFar === 1;
  // FIX MULTI-1: see renderSnakeAtlas — self-specific visuals gate on the
  // exact self id when the caller knows it (online multi-human arenas).
  const isSelf = selfId === undefined ? snake.isPlayer : snake.id === selfId;
  // 2026-09-12: demo-registry skins take the faithful demo renderer below.
  const demoSkin = getDemoSkin(snake.skinId);
  const path = snake.path;
  const pathLen = path.length;
  if (pathLen < 2) return;

  // FIX H2: continuous head angle (drives pointer/eyes; fallback heads are
  // flat circles with no rotation, so no rotate() needed here)
  const renderAngle = computeRenderAngle(snake, alpha);

  // Guard against non-finite values (online mode)
  const headWorldX = path.headX;
  const headWorldY = path.headY;
  if (!Number.isFinite(headWorldX) || !Number.isFinite(headWorldY)) return;
  if (!Number.isFinite(camera.x) || !Number.isFinite(camera.y)) return;

  const zoom = camera.zoom;

  // Read custom skin state once (may contain segments for presets or custom-lab-skin)
  const customState = getCachedCustomSkinState();

  // ── Calculate logical body length using cached value (avoids Math.log per frame) ──
  const logicalLen = snake.cachedBodyLength;
  const visualLen = logicalLen * SEGMENT_SPACING;
  const step = bodyDrawStep(snake.bodyRadius, zoom);
  const rawMaxSegs = Math.ceil(visualLen / step);
  const maxSegs = getSmoothedMaxSegs(snake.id, rawMaxSegs);

  // No inner cull here — the CALLER (GameCanvas) already handles culling
  // with a body-aware margin. A second cull here with a different margin
  // caused the double-cull bug: outer cull passed the bot through but
  // inner cull rejected it, making bots invisible.

  const cw = viewport.width;
  const ch = viewport.height;
  const segRadius = snake.bodyRadius * zoom;

  // ── Viewport bounds (used by FAR LOD and body culling) ──
  const vl = viewport.left - 20;
  const vr = viewport.right + 20;
  const vt = viewport.top - 20;
  const vb = viewport.bottom + 20;

  // ── FAR LOD: eyes/name/shield skip only — body is ALWAYS rendered ──
  // Removed single-dot early return: invisible bodies caused unexplained deaths.
  // Far bots still skip eyes, name, shield, and direction pointer for performance.

  // FIX 1: Render-time interpolation offset
  // Guard: prevHeadX/Y can be NaN in online mode — fall back to no interpolation
  const safePrevX = Number.isFinite(snake.prevHeadX) ? snake.prevHeadX : snake.path.headX;
  const safePrevY = Number.isFinite(snake.prevHeadY) ? snake.prevHeadY : snake.path.headY;
  const interpHeadX = safePrevX + (snake.path.headX - safePrevX) * alpha;
  const interpHeadY = safePrevY + (snake.path.headY - safePrevY) * alpha;
  const safeInterpX = Number.isFinite(interpHeadX) ? interpHeadX : snake.path.headX;
  const safeInterpY = Number.isFinite(interpHeadY) ? interpHeadY : snake.path.headY;
  const renderOffX = (safeInterpX - snake.path.headX) * zoom + (snake.extrapX || 0) * zoom;
  const renderOffY = (safeInterpY - snake.path.headY) * zoom + (snake.extrapY || 0) * zoom;
  // Tier-2 (world-to-screen unify): ALWAYS use the exact float transform.
  // The old code snapped bots/food to integer pixels while the player and
  // camera were exact — bots/food stepped in whole-pixel quanta against the
  // smoothly-gliding player (visible shimmer at low zoom). One transform
  // family everywhere = everything moves in the same sub-pixel space.
  const ct = computeCamTransform(camera, cw, ch);
  const toSX = w2sX;
  const toSY = w2sY;

  const headSX = toSX(headWorldX, ct) + renderOffX;
  const headSY = toSY(headWorldY, ct) + renderOffY;
  const headVisible = headWorldX >= vl && headWorldX <= vr && headWorldY >= vt && headWorldY <= vb;

  // ── Spawn shield: V3 — REAL PLAYERS ONLY, visible for the whole 6s ──
  // P8: Skip shield for far LOD; V3: never for bots.
  const spawnAge = now - snake.spawnTime;
  if (spawnAge < SPAWN_PROTECTION_MS && headVisible && !isFar && !snake.isBot) {
    drawSpawnShieldCanvas(ctx, headSX, headSY, segRadius, zoom, spawnAge, now);
    ctx.globalAlpha = 0.5 + 0.5 * (spawnAge / SPAWN_PROTECTION_MS);
  }

  // ── Walk path at dynamic step (based on radius), capped to maxSegs ──
  // Bot walk cache: reuse walked world positions every BOT_WALK_CACHE_INTERVAL frames.
  // INVISIBLE-TAIL FIX (2026-12-02, root cause A): the old P2 walk limit
  // (screenDiag/zoom + 500) truncated the drawn body at the viewport
  // diagonal while collision.ts checks the FULL visualLen hitbox — long
  // snakes rendered a short tail with an invisible lethal remainder. The
  // walk is already bounded by maxSegs (≈120-250 segments); the limit only
  // broke the drawn==hitbox invariant. No distance limit from here on.
  // All snakes (player + bots) walk every frame — no caching.
  // Bot walk cache was removed to eliminate head-body separation bug.
  const walked = walkPathFixedStep(path, step, maxSegs, snake.angle);
  // T53: stamp that this snake's body walk was drawn this frame (the killer
  // highlight halo replays it read-only via computeBodyWalkMirror).
  stampBodyWalkFrame(snake.id);

  // ── RIGID-HEAD (fallback path / bots): same fixed-lookback facing as the
  // atlas renderer — direction of the last 5px of path, identical offline and
  // online at any snake size (the old walked[0] chord swung up to 192° on big
  // snakes; see computeHeadFacingFromPath + scripts/junction-probe.ts).
  // Eye sockets pivot rigidly with the body; pupils still track the mouse.
  const headFacingFb = walked.count >= 1
    ? computeHeadFacingFromPath(path, renderAngle)
    : renderAngle;

  // ── DEMO REGISTRY SKINS (fallback path — remote real players): faithful
  // demo renderer, identical to the atlas-path branch above.
  if (demoSkin) {
    // BOOST GLOW for premium/demo skins — fix (2026-09-14): use bright accent
    // color (demoSkin.glow.color) instead of dark snake.color for visibility.
    if (snake.boosting && walked.count > 0) {
      const boostColor = demoSkin.glow?.color || snake.headColor || snake.color;
      const boostGlow = getCachedBoostGlow(boostColor, segRadius, _cachedDpr);
      const glowR = segRadius * 2.5;
      const pulse = 0.6 + 0.2 * Math.sin(now * 0.008);
      ctx.save();
      ctx.globalAlpha = pulse;
      for (let i = walked.count - 1; i >= 0; i--) {
        const wx = walked.xs[i];
        const wy = walked.ys[i];
        if (wx < vl || wx > vr || wy < vt || wy > vb) continue;
        const sx = toSX(wx, ct) + renderOffX;
        const sy = toSY(wy, ct) + renderOffY;
        ctx.drawImage(boostGlow, sx - glowR, sy - glowR, glowR * 2, glowR * 2);
      }
      ctx.restore();
    }
    const ox = cw / 2 + renderOffX - camera.x * zoom;
    const oy = ch / 2 + renderOffY - camera.y * zoom;
    drawDemoSnakeCommon(ctx, snake, demoSkin, walked, headSX, headSY, segRadius, zoom, ox, oy, now, headVisible, renderAngle);
    return;
  }

  // ── BOOST GLOW: Per-segment soft glow (classic .io style) ──
  if (snake.boosting && walked.count > 0) {
    const boostGlow = getCachedBoostGlow(snake.color, segRadius, _cachedDpr);
    const glowR = segRadius * 2.5;
    const pulse = 0.6 + 0.2 * Math.sin(now * 0.008);
    ctx.save();
    ctx.globalAlpha = pulse;
    for (let i = walked.count - 1; i >= 0; i--) {
      const wx = walked.xs[i];
      const wy = walked.ys[i];
      if (wx < vl || wx > vr || wy < vt || wy > vb) continue;
      const sx = toSX(wx, ct) + renderOffX;
      const sy = toSY(wy, ct) + renderOffY;
      ctx.drawImage(boostGlow, sx - glowR, sy - glowR, glowR * 2, glowR * 2);
    }
    ctx.restore();
  }

  // ── Body spine: thick line ensures visual continuity between segments ──
  //  Drawn BEFORE individual segment circles so any tiny gaps are filled.
  if (walked.count > 0) {
    ctx.save();
    ctx.strokeStyle = snake.color;
    ctx.lineWidth = segRadius * 1.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    // JUNCTION FIX (fallback): spine starts AT THE HEAD — same fix as the
    // atlas renderer so the head junction is filled at every size/zoom.
    ctx.moveTo(headSX, headSY);
    for (let i = 0; i < walked.count; i++) {
      ctx.lineTo(toSX(walked.xs[i], ct) + renderOffX, toSY(walked.ys[i], ct) + renderOffY);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Draw body circles (tail → head for proper layering)
  // Multi-color skins alternate colors per segment
  const multiColor = cachedIsMultiColor(snake.skinId);

  // Check for custom segments (presets, custom-lab-skin, or custom DB skins) with shapes/taper/glow
  let customSegments: CustomSegment[] | null = null;
  // FIX MULTI-CUSTOM: gate on isSelf so REMOTE custom-lab-skin snakes don't
  // pick up the LOCAL player's customState segments (every remote snake was
  // rendering with the local player's colors because skinId matched).
  // FIX CROSS-ACCOUNT: also verify ownerTag matches the current player —
  // prevents stale localStorage from another account (e.g., Admin) bleeding
  // into the current player's snake.
  const cachedPlayerTag = getCachedPlayerTag();
  const ownerMatches = !customState?.ownerTag || !cachedPlayerTag || customState.ownerTag === cachedPlayerTag;
  if (isSelf && ownerMatches && customState?.useCustomSkin === true &&
      customState.currentSkin === snake.skinId &&
      (customState.customSkinSegments?.length ?? 0) > 0) {
    // LOCAL player: use the customState segments directly (from equipped skin)
    customSegments = customState.customSkinSegments;
  } else {
    // REMOTE players: look up by snakeId (unique per player).
    // FIX: previously used skinId as cache key, but ALL lab skins share
    // skinId='custom-lab-skin', so the last joiner overwrote everyone's
    // cached data. Now uses snakeId as the cache key (set in handleCustomSkin).
    customSegments = getCustomSkinSegments(snake.id);
  }

  // Check for pattern-based visual props (manufactured skins with neon/rainbow/etc.)
  const patternVis = cachedGetSkinVisualProps(snake.skinId);

  // Check for preset-based visual props (preset-fish, preset-lion, etc.)
  // This lets bots and players with preset skins render with proper shapes/taper/glow
  const presetVis = !patternVis ? cachedGetPresetVisualProps(snake.skinId) : null;

  // No drop shadow — shadowBlur on every segment was causing massive
  // frame drops (650+ blurred fills/frame). The 3D gradient already
  // provides depth without the performance cost.

  if (customSegments) {
    // Detect stale first-segment override: if index 0 has a different sizeScale
    // than the rest (uniform body), normalize it to match.
    let segs = customSegments;
    if (segs.length > 1 && Math.abs(segs[0].sizeScale - segs[1].sizeScale) > 0.05) {
      // Check if the rest are roughly uniform
      let restUniform = true;
      const ref = segs[1].sizeScale;
      for (let k = 2; k < segs.length; k++) {
        if (Math.abs(segs[k].sizeScale - ref) > 0.1) { restUniform = false; break; }
      }
      if (restUniform) {
        segs = segs.map((s, idx) => idx === 0 ? { ...s, sizeScale: ref } : s);
      }
    }
    // Custom lab skin: draw shapes with taper and glow
    for (let i = walked.count - 1; i >= 0; i--) {
      const wx = walked.xs[i];
      const wy = walked.ys[i];
      if (wx < vl || wx > vr || wy < vt || wy > vb) continue;
      const sx = toSX(wx, ct) + renderOffX;
      const sy = toSY(wy, ct) + renderOffY;
      const seg = segs[i % segs.length];
      const taperedR = segRadius * seg.sizeScale;
      const segAngle = walked.angles[i];
      // FIX: Custom lab skin glow ONLY while boosting (was always-on)
      const segGlow = seg.glow && snake.boosting;
      drawSegmentShape(ctx, sx, sy, taperedR, segAngle, seg.shape, seg.color, segGlow);
    }
  } else if (patternVis) {
    // Pattern-based skin: draw with shapes, taper, and glow from the shared mapping
    const pColors = patternVis.colors;
    const pBodyStyle = patternVis.bodyStyle;
    const pTaper = patternVis.taperStyle;
    // FIX: Per-segment glow ONLY renders while boosting (was always-on, causing
    // 600-900 extra drawImage/frame for nearby bots = major lag + visual bug)
    const pGlow = patternVis.glow && snake.boosting;
    for (let i = walked.count - 1; i >= 0; i--) {
      const wx = walked.xs[i];
      const wy = walked.ys[i];
      if (wx < vl || wx > vr || wy < vt || wy > vb) continue;
      const sx = toSX(wx, ct) + renderOffX;
      const sy = toSY(wy, ct) + renderOffY;
      const segAngle = walked.angles[i];
      const segColor = pColors[i % pColors.length] ?? snake.color;
      const segShape = resolveShapeStyle(pBodyStyle, i);
      const taperedR = segRadius * computeTaperRadius(i, walked.count, pTaper);
      drawSegmentShape(ctx, sx, sy, taperedR, segAngle, segShape, segColor, pGlow);
    }
  } else if (presetVis) {
    // Preset skin (preset-fish, preset-lion, etc.): same rendering as pattern-based
    const pColors = presetVis.colors;
    const pBodyStyle = presetVis.bodyStyle;
    const pTaper = presetVis.taperStyle;
    // FIX: Per-segment glow ONLY renders while boosting (was always-on, causing
    // 600-900 extra drawImage/frame for nearby bots = major lag + visual bug)
    const pGlow = presetVis.glow && snake.boosting;
    for (let i = walked.count - 1; i >= 0; i--) {
      const wx = walked.xs[i];
      const wy = walked.ys[i];
      if (wx < vl || wx > vr || wy < vt || wy > vb) continue;
      const sx = toSX(wx, ct) + renderOffX;
      const sy = toSY(wy, ct) + renderOffY;
      const segAngle = walked.angles[i];
      const segColor = pColors[i % pColors.length] ?? snake.color;
      const segShape = resolveShapeStyle(pBodyStyle, i);
      const taperedR = segRadius * computeTaperRadius(i, walked.count, pTaper);
      drawSegmentShape(ctx, sx, sy, taperedR, segAngle, segShape, segColor, pGlow);
    }
  } else if (multiColor) {
    // Per-segment color: batch circles by color to minimize fillStyle changes.
    // Groups segments by their color, then draws each group as a single path.
    _colorGroupsScratch.clear();
    const colorGroups = _colorGroupsScratch;
    for (let i = walked.count - 1; i >= 0; i--) {
      const wx = walked.xs[i];
      const wy = walked.ys[i];
      if (wx < vl || wx > vr || wy < vt || wy > vb) continue;
      const sx = toSX(wx, ct) + renderOffX;
      const sy = toSY(wy, ct) + renderOffY;
      // FIX MULTI-CUSTOM: use snake.id (per-snake cache key) not skinId
      const segColor = getSegmentColorForSnake(snake.skinId, snake.id, i) ?? snake.color;
      let group = colorGroups.get(segColor);
      if (!group) { group = []; colorGroups.set(segColor, group); }
      group.push(sx, sy);
    }
    for (const [color, coords] of colorGroups) {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let j = 0; j < coords.length; j += 2) {
        const sx = coords[j]; const sy = coords[j + 1];
        ctx.moveTo(sx + segRadius, sy);
        ctx.arc(sx, sy, segRadius, 0, Math.PI * 2);
      }
      ctx.fill();
    }
  } else {
    // BATCHED FLAT CIRCLES — 1 fill() call instead of 200+ drawImage calls.
    // This is the #1 performance optimization: eliminates per-segment OffscreenCanvas
    // lookup and GPU blit overhead. For bots (non-player), flat circles look clean
    // and the 3D gradient is not perceptible at small sizes anyway.
    //
    // SLITHER.IO BORDER + BOOST GLOW (2026-10-07):
    // Two passes: (1) fill the body circles, (2) stroke a darker outline so every
    // segment has a visible rim against any background (including same-color
    // collisions between snakes). When boosting, draw a glow halo behind the
    // body first (radial gradient, additive blend) so the boost state is
    // visually obvious — matches the slither.io boost shimmer.

    // ── Boost glow halo (drawn first, behind body) ──────────────────────
    // Only for the player's own snake (snake.boosting is authoritative for
    // self; bots rarely boost and the glow would be wasted on them).
    if (snake.boosting && isSelf) {
      const glowR = segRadius * 1.6;
      const glowGrad = ctx.createRadialGradient(
        headSX, headSY, 0, headSX, headSY, glowR * 4
      );
      glowGrad.addColorStop(0, 'rgba(34, 211, 238, 0.35)'); // cyan glow
      glowGrad.addColorStop(0.5, 'rgba(34, 211, 238, 0.12)');
      glowGrad.addColorStop(1, 'rgba(34, 211, 238, 0)');
      ctx.save();
      ctx.globalCompositeOperation = 'lighter'; // additive blend for glow
      ctx.fillStyle = glowGrad;
      ctx.beginPath();
      for (let i = walked.count - 1; i >= 0; i--) {
        const wx = walked.xs[i];
        const wy = walked.ys[i];
        if (wx < vl || wx > vr || wy < vt || wy > vb) continue;
        const sx = toSX(wx, ct) + renderOffX;
        const sy = toSY(wy, ct) + renderOffY;
        ctx.moveTo(sx + glowR, sy);
        ctx.arc(sx, sy, glowR, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.restore();
    }

    // ── Body fill ───────────────────────────────────────────────────────
    ctx.fillStyle = snake.color;
    ctx.beginPath();
    for (let i = walked.count - 1; i >= 0; i--) {
      const wx = walked.xs[i];
      const wy = walked.ys[i];
      if (wx < vl || wx > vr || wy < vt || wy > vb) continue;
      const sx = toSX(wx, ct) + renderOffX;
      const sy = toSY(wy, ct) + renderOffY;
      ctx.moveTo(sx + segRadius, sy);
      ctx.arc(sx, sy, segRadius, 0, Math.PI * 2);
    }
    ctx.fill();

    // ── Body border (darker outline — slither.io style) ────────────────
    // Stroke the SAME path with a darkened version of the body color so every
    // segment has a visible rim against any background (including same-color
    // snake collisions and dark arena backgrounds). The border is thin (~15%
    // of segment radius) so it doesn't dominate the look.
    ctx.strokeStyle = darkenHex(snake.color, 0.35);
    ctx.lineWidth = Math.max(0.8, segRadius * 0.15);
    ctx.beginPath();
    for (let i = walked.count - 1; i >= 0; i--) {
      const wx = walked.xs[i];
      const wy = walked.ys[i];
      if (wx < vl || wx > vr || wy < vt || wy > vb) continue;
      const sx = toSX(wx, ct) + renderOffX;
      const sy = toSY(wy, ct) + renderOffY;
      ctx.moveTo(sx + segRadius, sy);
      ctx.arc(sx, sy, segRadius, 0, Math.PI * 2);
    }
    ctx.stroke();
  }

  // ── Head ──
  // Detect uniform taper: head matches body size when everything is uniform
  let isUniformTaper = false;
  if (customSegments) {
    isUniformTaper = customSegments.every((s) => Math.abs(s.sizeScale - 1.0) < 0.01);
  } else if (patternVis) {
    isUniformTaper = patternVis.taperStyle === 'uniform';
  } else if (presetVis) {
    isUniformTaper = presetVis.taperStyle === 'uniform';
  }
  const headScale = isUniformTaper ? 1.0 : 1.05;
  const headRadius = segRadius * headScale;
  if (headVisible) {
    // For pattern/preset skins, use the primary color for the head
    const visProps = patternVis || presetVis;
    let effectiveHeadColor = visProps ? (visProps.colors[0] ?? snake.headColor) : snake.headColor;
    if (snake.skinId === "custom-lab-skin" || (snake.skinId && snake.skinId.startsWith("custom-"))) {
      const customHeadColor = getSegmentColorForSnake(snake.skinId, snake.id, 0);
      if (customHeadColor) effectiveHeadColor = customHeadColor;
    }

    // ── Boost head glow (slither.io style shimmer) ─────────────────────
    // When boosting, draw a pulsing cyan glow around the head so the boost
    // state is immediately visible. Uses additive blend for a bright shimmer.
    if (snake.boosting && isSelf) {
      const pulse = 0.7 + 0.3 * Math.sin(Date.now() / 80); // ~12Hz pulse
      const glowR = headRadius * (2.2 + pulse * 0.4);
      const headGlow = ctx.createRadialGradient(headSX, headSY, 0, headSX, headSY, glowR);
      headGlow.addColorStop(0, `rgba(34, 211, 238, ${0.5 * pulse})`);
      headGlow.addColorStop(0.4, `rgba(34, 211, 238, ${0.2 * pulse})`);
      headGlow.addColorStop(1, 'rgba(34, 211, 238, 0)');
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = headGlow;
      ctx.beginPath();
      ctx.arc(headSX, headSY, glowR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Flat head circle — much cheaper than drawImage for bots.
    // Gradient only for pattern/preset skins (rare for bots).
    if (visProps) {
      const headCircle = getCachedGradientCircle(effectiveHeadColor, headRadius, _cachedDpr);
      ctx.drawImage(headCircle, headSX - headRadius, headSY - headRadius, headRadius * 2, headRadius * 2);
    } else {
      ctx.fillStyle = effectiveHeadColor;
      ctx.beginPath();
      ctx.arc(headSX, headSY, headRadius, 0, Math.PI * 2);
      ctx.fill();
      // Head border (matches body border for consistency)
      ctx.strokeStyle = darkenHex(snake.color, 0.35);
      ctx.lineWidth = Math.max(0.8, headRadius * 0.12);
      ctx.stroke();
    }

    // Direction pointer — self only, not bots/remote players
    if (isSelf) {
      drawDirectionPointer(ctx, snake.id, headSX, headSY, renderAngle, snake.targetAngle, headRadius, snake.boosting);
    }

    // Responsive eyes — P8: skip for far LOD bots
    // Skip if a custom eye cosmetic is equipped (it draws its own eyes).
    // isSelf guard (FIX MULTI-1): cosmetics are LOCAL to this device — the old
    // isPlayer guard leaked this device's hat/eyes onto the OTHER real
    // player's snake in multi-human arenas.
    if (!isFar) {
      const eq2 = getCachedEquipped();
      const hasCustomEyes2 = isSelf && !!eq2?.eyes && eq2?.eyes !== 'none';
      if (!hasCustomEyes2) {
        // RIGID-HEAD: sockets ride with the body (neck facing), pupils still
        // track the mouse via targetAngle inside drawResponsiveEyes.
        drawResponsiveEyes(ctx, headSX, headSY, headFacingFb, snake.targetAngle, headRadius, snake.boosting, snake.id, now);
      }

      // Equipped face cosmetics (custom eyes draw here, others like hat/mouth always draw)
      if (isSelf) {
        renderEquippedCosmetics(ctx, { hx: headSX, hy: headSY, hr: headRadius, angle: headFacingFb, time: now, boosting: snake.boosting, mouseScreenX, mouseScreenY });
      }
    }

    // Name — P8: skip for far LOD bots
    if (!isFar && segRadius > 3) {
      let nameAlpha = isSelf ? 0.9 : 0.5;
      if (isSelf) {
        const elapsed = now - snake.spawnTime;
        if (elapsed > 3000) {
          nameAlpha = Math.max(0, 0.9 * (1 - (elapsed - 3000) / 1000));
        }
      }
      if (nameAlpha > 0.01) {
        ctx.fillStyle = `rgba(255, 255, 255, ${nameAlpha})`;
        ctx.font = `${Math.max(10, 12 * zoom)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        const nameX = Math.round(headSX);
        const nameY = Math.round(headSY - headRadius - 8 * zoom);
        ctx.fillText(snake.name, nameX, nameY);
      }
    }

  }

  ctx.globalAlpha = 1;
}

// ─── Direction Pointer (player-only steering arrow) ──────────────────
// Replaces the mouse cursor — shows where the player is steering.
// Visible curved line + arrowhead, stretches forward when boosting.

function drawDirectionPointer(
  ctx: CanvasRenderingContext2D,
  snakeId: string,
  hx: number,
  hy: number,
  faceAngle: number,
  steerAngle: number,
  headRadius: number,
  boosting: boolean,
): void {
  // How much the steering deviates from current facing
  let steerDiff = steerAngle - faceAngle;
  while (steerDiff > Math.PI) steerDiff -= 2 * Math.PI;
  while (steerDiff < -Math.PI) steerDiff += 2 * Math.PI;

  const absDiff = Math.abs(steerDiff);

  // Boost slightly stretches the arrow forward
  const boostStretch = boosting ? 1.15 : 1.0;

  // Line length: 6× head radius, scales up to 8× for big snakes, ×1.15 when boosting
  const sizeScale = Math.min(1.4, 1.0 + (headRadius - 6) * 0.015);
  const lineLen = headRadius * 6.0 * sizeScale * boostStretch;
  const startDist = headRadius * 1.5;
  const endDist = startDist + lineLen;

  // Start point: in front of the head
  const sx = hx + Math.cos(faceAngle) * startDist;
  const sy = hy + Math.sin(faceAngle) * startDist;

  // Tip points in the steer direction (clamped to 60° off face)
  const maxDeflection = Math.PI / 3;
  const clampedDiff = Math.max(-maxDeflection, Math.min(maxDeflection, steerDiff));
  const tipAngle = faceAngle + clampedDiff;
  const ex = hx + Math.cos(tipAngle) * endDist;
  const ey = hy + Math.sin(tipAngle) * endDist;

  // Midpoint — blend between face and steer direction
  const midDist = startDist + lineLen * 0.5;
  const midAngle = faceAngle + clampedDiff * 0.4;
  const mx = hx + Math.cos(midAngle) * midDist;
  const my = hy + Math.sin(midAngle) * midDist;

  // Opacity: subtle when straight, brighter when turning, brightest when boosting
  const turnIntensity = Math.min(absDiff / 0.6, 1.0);
  const alpha = boosting ? 0.8 : 0.3 + 0.4 * turnIntensity;
  const lineW = boosting ? 2.5 : 1.8;

  // Direction line — hidden (arrowhead only)
  ctx.strokeStyle = `rgba(255, 255, 255, 0)`;
  ctx.lineWidth = lineW;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.quadraticCurveTo(mx, my, ex, ey);
  ctx.stroke();

  // Arrowhead at the tip — bigger
  const arrowLen = headRadius * 1.3 * sizeScale * boostStretch;
  const arrowHalfAngle = 0.4;
  const arrowAlpha = Math.min(alpha * 1.2, 0.9);

  ctx.fillStyle = `rgba(255, 255, 255, ${arrowAlpha})`;
  ctx.beginPath();
  ctx.moveTo(ex, ey);
  ctx.lineTo(
    ex - Math.cos(tipAngle - arrowHalfAngle) * arrowLen,
    ey - Math.sin(tipAngle - arrowHalfAngle) * arrowLen,
  );
  ctx.lineTo(
    ex - Math.cos(tipAngle + arrowHalfAngle) * arrowLen,
    ey - Math.sin(tipAngle + arrowHalfAngle) * arrowLen,
  );
  ctx.closePath();
  ctx.fill();
}

// ─── Responsive Eyes ────────────────────────────────────────────────────────

/** Frame-delta clock for the eye smoothing (advanced once per render frame —
 *  every snake of the same frame passes the same `time`, so the first eye of
 *  the frame measures the real dt and the rest reuse it). */
let _eyeClockLastTime = 0;
let _eyeClockDt = 1 / 60;

export function drawResponsiveEyes(
  ctx: CanvasRenderingContext2D,
  hx: number,
  hy: number,
  moveAngle: number,
  targetAngle: number,
  headRadius: number,
  boosting: boolean,
  snakeId: string,
  time?: number,
): void {
  // Eye positioning — on the face of the snake
  const eyeOffset = headRadius * 0.42;
  const eyeRadius = headRadius * 0.38;
  let pupilRadius = eyeRadius * 0.52;
  const maxShift = eyeRadius * 0.85;

  // ── FRAME-RATE-INDEPENDENT SMOOTHING (2026-12-04) ──
  // Every lerp below was tuned for 60fps. On slower devices (low-end Android
  // app offline) the same per-frame factor converges ~2x slower in wall time,
  // which read as "eyes lag / keep pointing the old way when I turn". Convert
  // each per-frame factor to the real frame delta: k_dt = 1-(1-k)^(dt·60).
  // At exactly 60fps every value is bit-identical to the old behavior.
  let dtF = 1;
  if (time && Number.isFinite(time)) {
    if (time !== _eyeClockLastTime) {
      const dt = (time - _eyeClockLastTime) / 1000;
      _eyeClockDt = dt > 0 && Number.isFinite(dt) ? Math.max(1 / 240, Math.min(0.05, dt)) : 1 / 60;
      _eyeClockLastTime = time;
    }
    dtF = _eyeClockDt * 60;
  }
  const kSmooth = 1 - Math.pow(1 - 0.35, dtF);
  const kShiftOut = 1 - Math.pow(1 - 0.18, dtF);
  const kShiftBack = 1 - Math.pow(1 - 0.06, dtF);
  const dampFactor = Math.pow(0.97, dtF);

  // ── SMOOTHING STATE (per-snake, keyed by snake ID) ──
  let smooth = pupilSmoothMap.get(snakeId);
  if (!smooth) {
    smooth = { shiftX: 0, shiftY: 0, prevAngle: moveAngle, angleReady: false, smoothAngle: moveAngle, prevSmoothAngle: moveAngle };
    pupilSmoothMap.set(snakeId, smooth);
  }

  // FIX 3: Per-frame smoothed angle — eliminates tick-only angle jumps.
  // snake.angle only updates on physics ticks; this lerp gives a continuous
  // angle every render frame so the eyes don't freeze between ticks.
  let angDiff = moveAngle - smooth.smoothAngle;
  while (angDiff > Math.PI) angDiff -= 2 * Math.PI;
  while (angDiff < -Math.PI) angDiff += 2 * Math.PI;
  smooth.smoothAngle += angDiff * kSmooth;
  const smoothMoveAngle = smooth.smoothAngle;
  const perpAngle = smoothMoveAngle + Math.PI / 2;
  const eyeForward = headRadius * 0.32;
  // FIX #16: Prune stale entries without array allocation.
  // Iterate and delete first entries until under limit.
  if (pupilSmoothMap.size > 50) {
    let toRemove = pupilSmoothMap.size - 30;
    for (const key of pupilSmoothMap.keys()) {
      if (toRemove-- <= 0) break;
      pupilSmoothMap.delete(key);
    }
  }

  // ── BLINK SYSTEM ──
  // 6 blinks per minute = 1 blink every 10000ms, with ±1000ms randomness
  // Use snakeId for a stable seed (head position changes every frame!)
  let idHash = 0;
  for (let i = 0; i < snakeId.length; i++) idHash = ((idHash << 5) - idHash + snakeId.charCodeAt(i)) | 0;
  const blinkSeed = Math.abs(idHash) % 1000;
  const blinkCycle = 9000 + (blinkSeed % 2000); // 9000-11000ms
  const blinkDuration = 120; // snappy blink
  const blinkPhase = time ? (time + blinkSeed * 3) % blinkCycle : 99999;
  const isBlinking = blinkPhase < blinkDuration;

  // ── BOOST: dilated pupils only — visual effects applied in drawing loop below ──
  if (boosting) {
    pupilRadius = eyeRadius * 0.6;
  }

  // ── PUPIL TRACKING: circular, works for both normal and boost ──
  // Direction: where the snake is steering (full 360°, not just left/right)
  // Magnitude: combo of steering delta + angular velocity for sustained shift
  let angVel = 0;
  if (smooth.angleReady) {
    angVel = smoothMoveAngle - smooth.prevSmoothAngle;
    while (angVel > Math.PI) angVel -= 2 * Math.PI;
    while (angVel < -Math.PI) angVel += 2 * Math.PI;
  }
  smooth.prevSmoothAngle = smoothMoveAngle;
  smooth.angleReady = true;

  // Steering delta for circular DIRECTION (use smoothed angle)
  let deltaAngle = targetAngle - smoothMoveAngle;
  while (deltaAngle > Math.PI) deltaAngle -= 2 * Math.PI;
  while (deltaAngle < -Math.PI) deltaAngle += 2 * Math.PI;
  const absDelta = Math.abs(deltaAngle);
  const absVel = Math.abs(angVel);

  // Look direction: use the full target direction (circular!), default to forward when idle
  const lookDir = absDelta < 0.06
    ? smoothMoveAngle    // idle → look forward
    : targetAngle;      // steering → look toward where we're going

  // Magnitude: combine steering delta with angular velocity
  // Angular velocity keeps the shift alive during sustained turns
  // Threshold 0.060 calibrated for BASE_TURN_RATE=0.120 (half the max rate
  // gives ~50% contribution at moderate turns — responsive without saturation).
  const angVelContrib = Math.min(1, absVel / 0.060);
  const deltaContrib = Math.min(1, absDelta / (Math.PI / 2.5));
  const combinedMag = Math.min(1, Math.max(deltaContrib, angVelContrib * 0.75));

  // Deadzone: don't shift for tiny inputs
  const DEADZONE = 0.08;
  const shiftRatio = combinedMag < DEADZONE ? 0
    : Math.min(1, (combinedMag - DEADZONE) / (1 - DEADZONE));
  const pupilShift = maxShift * shiftRatio;

  // Target offset in world space (circular — any angle!)
  const targetShiftX = Math.cos(lookDir) * pupilShift;
  const targetShiftY = Math.sin(lookDir) * pupilShift;

  // ── ASYMMETRIC LERP: fast out, slow return ──
  // Snappier than before to compensate for heavier steering inertia —
  // the eyes should be the responsive counterpoint to the heavy body.
  // Moving outward (toward target): snappy 0.18
  // Returning to center: moderate 0.06
  const targetDist = Math.sqrt(targetShiftX * targetShiftX + targetShiftY * targetShiftY);
  const currentDist = Math.sqrt(smooth.shiftX * smooth.shiftX + smooth.shiftY * smooth.shiftY);
  const isReturning = targetDist < currentDist;
  const LERP_OUT = kShiftOut;
  const LERP_BACK = kShiftBack;
  const lerpSpeed = isReturning ? LERP_BACK : LERP_OUT;
  smooth.shiftX += (targetShiftX - smooth.shiftX) * lerpSpeed;
  smooth.shiftY += (targetShiftY - smooth.shiftY) * lerpSpeed;

  // Tiny damping to prevent drift: gently pull toward zero when very close
  if (shiftRatio === 0 && currentDist > 0.05) {
    smooth.shiftX *= dampFactor;
    smooth.shiftY *= dampFactor;
  }

  for (const side of [-1, 1]) {
    const ex = hx + Math.cos(smoothMoveAngle) * eyeForward + Math.cos(perpAngle) * eyeOffset * side;
    const ey = hy + Math.sin(smoothMoveAngle) * eyeForward + Math.sin(perpAngle) * eyeOffset * side;

    if (isBlinking) {
      // ── BLINK: thin eyelid arcs (top + bottom) closing inward ──
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 1;
      ctx.lineCap = 'round';
      // Top eyelid arc
      ctx.beginPath();
      ctx.arc(ex, ey, eyeRadius * 0.75, smoothMoveAngle - 0.35, smoothMoveAngle + 0.35);
      ctx.stroke();
      // Bottom eyelid arc (slightly offset)
      ctx.beginPath();
      ctx.arc(ex, ey, eyeRadius * 0.75, smoothMoveAngle + Math.PI - 0.35, smoothMoveAngle + Math.PI + 0.35);
      ctx.stroke();
      continue;
    }

    // Eye white with border
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(ex, ey, eyeRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Pupil — smoothly shifted via lerp
    const px = ex + smooth.shiftX;
    const py = ey + smooth.shiftY;

    ctx.fillStyle = boosting ? '#cc1111' : '#111111';
    ctx.beginPath();
    ctx.arc(px, py, pupilRadius, 0, Math.PI * 2);
    ctx.fill();

    // Tiny highlight for life-like look
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.beginPath();
    ctx.arc(px - pupilRadius * 0.3, py - pupilRadius * 0.35, pupilRadius * 0.3, 0, Math.PI * 2);
    ctx.fill();

    // Boost: pulsing red glow ring
    if (boosting) {
      ctx.save();
      ctx.globalAlpha = 0.3 + 0.2 * Math.sin((time ?? Date.now()) * 0.01);
      ctx.strokeStyle = '#ff4444';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(ex, ey, eyeRadius + 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
}

// ─── Helpers ────────────────────────────────────────────────────────────────

// `clamp` is imported from @/lib/math-utils (canonical) — shared with src/lib/snake/atlas.ts.

function getAnimationForSkin(skinId: string): string {
  // Built-in atlas skins with known animations
  const map: Record<string, string> = {
    'skin-neon-pink': 'pulse',
    'skin-arctic': 'flow',
    'skin-lava-core': 'lava',
    'skin-cyber-phantom': 'cyberpulse',
    'skin-gold': 'glow',
    'skin-crimson': 'glow',
    'skin-neonglow': 'pulse',
    'skin-rainbow': 'flow',
  };
  return map[skinId] ?? 'none';
}

export function cleanupSnakeParticles(snakeId: string): void {
  particlePools.delete(snakeId);
  pupilSmoothMap.delete(snakeId);
}
