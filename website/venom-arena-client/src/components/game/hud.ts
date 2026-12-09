import type { GameState, Camera, Viewport, FoodOrb } from '@/lib/snake/types';
import type { MinimapDot } from '@/lib/game-socket';
import { drawFood } from './renderer';
import {
  getActiveBackgroundTheme,
  drawBackgroundBase,
  drawBackgroundPattern,
  type BackgroundTheme,
} from '@/lib/snake/backgrounds';
import { cleanupSnakeParticles, clearSmoothedSegs } from './render-snake-atlas';
import { getSafeInsets } from './safe-area';

// ─── Constants ─────────────────────────────────────────────────────────────

const MAP_SIZE = 120;
const MAP_PAD = 12;
const DANGER_RANGE_SQ = 2000 * 2000;

// Minimap zoom: 3 levels — click the zoom button to cycle
// Owner 2026-12-04 round 3: "in minimap full map selection does not fit
// properly in minimap box" — FULL is now the WHOLE arena fitted inside the
// panel (zoom fraction 1.0 × mapHalf, view center pinned to the map origin
// so the boundary circle is centered and never clipped; the pulsing ring at
// boundaryR = mapHalf × (1−8% pulse) always fits inside the 6px padding).
// CLOSE centers on the player, WIDE shifts the view center toward the player
// when needed so the player dot can never leave the panel.
const ZOOM_LABELS = ['CLOSE', 'WIDE', 'FULL'] as const;
const ZOOM_RADII = [0.12, 0.3, 1.0] as const; // fraction of mapHalf
const ZOOM_LERP = 0.12; // smooth transition speed per frame
const LABEL_FADE_MS = 1500; // label visible duration

// ─── Minimap Zoom State (module-level, persists across frames) ─────────────

let minimapZoomLevel = 0; // 0=CLOSE (default), 1=WIDE, 2=FULL
let minimapCurrentRadius = 0.12; // animated fraction of mapHalf (starts at CLOSE)
let minimapLabelTime = 0;
let minimapLabelText = 'CLOSE';

/**
 * Minimap top-left origin, shifted into the notch-safe area (T4-M5).
 * Shared by the renderer AND the click hit-test so they can never drift
 * apart on devices with nonzero insets.
 * Exported so the JSX overlay (that blocks mouse-down → boost) can match
 * the minimap position exactly.
 */
export function minimapOrigin(): { x: number; y: number } {
  const inset = getSafeInsets();
  return { x: MAP_PAD + inset.left, y: MAP_PAD + inset.top };
}

/** Minimap size (square). Exported for the JSX overlay. */
export const MINIMAP_SIZE = MAP_SIZE;

/** Reset minimap zoom when starting a new game */
export function resetMinimapZoom(): void {
  minimapZoomLevel = 0; // CLOSE by default
  minimapCurrentRadius = 0.12;
  minimapLabelTime = 0;
  minimapLabelText = 'CLOSE';
}

/** Check if a canvas click hits the minimap zoom button. Returns true if consumed.
 *  The VISUAL button is 18px (drawn in drawMinimapTopLeft); the HIT area is
 *  expanded to 44px (Apple HIG minimum) so it's finger-friendly on mobile
 *  without making the on-canvas icon oversized. */
export function handleMinimapClick(canvasX: number, canvasY: number): boolean {
  const mm = minimapOrigin();
  const mx = mm.x;
  const my = mm.y;
  // Visual button: 18px circle at bottom-right of minimap
  const btnSize = 18;
  const btnCx = mx + MAP_SIZE - btnSize / 2 - 3;
  const btnCy = my + MAP_SIZE - btnSize / 2 - 3;
  // Hit area: 44px (finger-friendly), same center as the visual.
  const HIT_SIZE = 44;
  const dx = canvasX - btnCx;
  const dy = canvasY - btnCy;
  if (dx * dx + dy * dy <= (HIT_SIZE / 2) * (HIT_SIZE / 2)) {
    minimapZoomLevel = (minimapZoomLevel + 1) % 3;
    minimapLabelTime = performance.now();
    minimapLabelText = ZOOM_LABELS[minimapZoomLevel];
    return true;
  }
  return false;
}

// ============================================================================
// Cleanup dead snake particles
// ============================================================================

export function cleanupDeadSnakeParticles(snakeId: string): void {
  cleanupSnakeParticles(snakeId);
  clearSmoothedSegs(snakeId);
}

// ============================================================================
// Render background (grid, food)
// ============================================================================

export function renderBackground(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  camera: Camera,
  viewport: Viewport,
  _fps: number,
  _now: number,
  // FIX G2: pre-culled food list (offline mode queries the spatial hash).
  // When omitted (online mode), falls back to the snapshot's food array,
  // which the server already viewport-filters.
  foodsOverride?: FoodOrb[],
): void {
  const { width, height } = viewport;

  // Equipped background theme (module-level; Classic Dark renders the
  // original #0a0a0f + 6% white grid pixel-identically).
  const theme = getActiveBackgroundTheme();

  // Base (solid or cached gradient)
  drawBackgroundBase(ctx, theme, width, height);

  // Pattern (grid / pinstripe / dunes / dots / hex / stars — world-locked)
  drawBackgroundPattern(ctx, theme, camera, viewport);

  // Food — darker appearance on light backgrounds so it is clearly identifiable
  const isLightBg = theme.category === 'light';
  drawFood(ctx, foodsOverride ?? state.foods, camera, viewport, isLightBg);

  // Arena boundary wall — glowing ring at map edge, tinted by theme
  drawArenaBoundary(ctx, state, camera, viewport, theme);

}

// ============================================================================
// Render HUD (minimap top-left, score bottom-center, kills bottom-right)
// ============================================================================

export function renderHUD(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  camera: Camera,
  viewport: Viewport,
  _fps: number,
  _now: number,
  kills: number,
  _highScore: number,
  minimapDots?: MinimapDot[],
  buyIn?: number,
  carriedChips?: number,
  stars?: { x: number; y: number; value: number }[],
): void {
  if (!state.player) return;
  const cw = viewport.width;
  const ch = viewport.height;
  // T4-M5: keep HUD elements clear of notch / home indicator (0 on desktop)
  const inset = getSafeInsets();
  const mm = minimapOrigin();

  // ── Minimap: top-left (use minimapDots for online, state.snakes for offline) ──
  drawMinimapTopLeft(ctx, state, mm, minimapDots, stars);

  // ── Rank below minimap ──
  // In online mode, use minimapDots for total count (state.snakes only has visible ones)
  // FIX O13: server minimap dots INCLUDE the player (all alive snakes are
  // pushed) — the old `length + 1` counted yourself twice ("Rank 5 / 1001").
  // Bot dot scores are u16-clamped at 65535 in the encoder; clamp self score
  // for the comparison so big-self doesn't inflate rank vs clamped bots.
  const aliveSnakes = minimapDots ? minimapDots.length : state.snakes.size;
  let rank = 1;
  if (minimapDots) {
    const myScore = Math.min(state.player.score, 65535);
    for (let i = 0; i < minimapDots.length; i++) {
      if (minimapDots[i].score > myScore) rank++;
    }
  } else {
    for (const [, s] of state.snakes) {
      if (s.alive && s.score > state.player.score) rank++;
    }
  }
  const rankY = mm.y + MAP_SIZE + 6;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
  ctx.beginPath();
  ctx.roundRect(mm.x, rankY, MAP_SIZE, 24, 6);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '9px monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(`Rank ${rank} / ${aliveSnakes}`, mm.x + MAP_SIZE / 2, rankY + 12);

  // ── Carried Chips: below rank (online mode only) ──
  if (buyIn !== undefined && carriedChips !== undefined) {
    const starsCollected = Math.max(0, carriedChips - buyIn);
    const chipY = rankY + 24 + 4;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
    ctx.beginPath();
    ctx.roundRect(mm.x, chipY, MAP_SIZE, 36, 6);
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = '8px monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('CARRIED CHIPS', mm.x + MAP_SIZE / 2, chipY + 4);

    ctx.font = 'bold 11px monospace';
    ctx.fillStyle = '#fbbf24';
    ctx.fillText(carriedChips.toLocaleString() + 'c', mm.x + MAP_SIZE / 2, chipY + 16);

    ctx.font = '7px monospace';
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`${buyIn} Arena Entry + ${starsCollected.toLocaleString()} stars`, mm.x + MAP_SIZE / 2, chipY + 34);
  }

  // ── Score: bottom-center ──
  // FIX #4: use a larger minimum bottom offset (max(inset.bottom, 28px)) so
  // the score box clears the Android gesture nav bar (where safe-area-inset
  // is 0 on Android). 44px base + 28px min = at least 72px from the bottom.
  const scoreVal = Math.floor(state.player.score);
  const scoreText = `Score ${scoreVal.toLocaleString()}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.font = 'bold 10px monospace';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  const tw = ctx.measureText(scoreText).width;
  const boxW = Math.max(tw + 28, 120);
  const scoreBottom = ch - 44 - Math.max(inset.bottom, 28);
  ctx.beginPath();
  ctx.roundRect(cw / 2 - boxW / 2, scoreBottom, boxW, 32, 8);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillText(scoreText, cw / 2, scoreBottom + 26);

  // ── Kills: bottom-right ──
  // FIX #4: same larger minimum bottom offset so kills clears the nav bar.
  const krPad = 12 + inset.right;
  const krBottom = 12 + Math.max(inset.bottom, 28);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
  ctx.beginPath();
  ctx.roundRect(cw - krPad - 100, ch - krBottom - 34, 100, 28, 6);
  ctx.fill();
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.font = '9px monospace';
  ctx.fillStyle = '#a0a0a0';
  ctx.fillText('Kills', cw - krPad - 52, ch - krBottom - 20);
  ctx.fillStyle = '#f87171';
  ctx.font = 'bold 10px monospace';
  ctx.fillText(String(kills), cw - krPad - 10, ch - krBottom - 20);
}

// ============================================================================
// Minimap: top-left with 4-level zoom
// ============================================================================

function drawMinimapTopLeft(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  mm: { x: number; y: number },
  minimapDots?: MinimapDot[],
  stars?: { x: number; y: number; value: number }[],
): void {
  const size = MAP_SIZE;
  const mx = mm.x;
  const my = mm.y;
  const player = state.player;
  const mapHalf = state.arenaConfig.mapHalf;
  const boundaryR = state.boundaryRadius;

  // ── Smooth zoom animation ──
  const targetRadius = ZOOM_RADII[minimapZoomLevel];
  minimapCurrentRadius += (targetRadius - minimapCurrentRadius) * ZOOM_LERP;
  // Snap if close enough
  if (Math.abs(minimapCurrentRadius - targetRadius) < 0.002) {
    minimapCurrentRadius = targetRadius;
  }

  const isPlayerCentered = minimapZoomLevel === 0; // CLOSE centers on player
  // FULL: the whole arena fitted in the panel — center on the map origin so
  // the boundary circle is never clipped by the box (owner round 3).
  const isFullMap = minimapZoomLevel === 2;

  // Visible world radius in pixels at current zoom
  const visibleWorldRadius = mapHalf * minimapCurrentRadius;
  // Scale: pixels per world-unit. Use a consistent 6px padding so the map
  // content fits the 120px square with even margins.
  const MINIMAP_PADDING = 6;
  const scale = (size / 2 - MINIMAP_PADDING) / visibleWorldRadius;

  // Center of the minimap view in world coordinates.
  // FULL pins to the map origin (the whole arena fits, so the player dot is
  // always inside). CLOSE centers on the player. WIDE centers on the map but
  // the view center is CLAMPED into a window around the player (with the
  // tight zoom radius the player dot could fall off the panel at the arena
  // rim — the clamp shifts the view toward the player only when needed).
  let viewCenterX = 0;
  let viewCenterY = 0;
  if (isFullMap) {
    viewCenterX = 0;
    viewCenterY = 0;
  } else if (isPlayerCentered && player && player.alive) {
    viewCenterX = player.path.headX;
    viewCenterY = player.path.headY;
  } else if (player && player.alive) {
    // Keep the player dot inside the view with a 20% edge margin:
    // allowed center range = [px - vr + m, px + vr - m]; stay at map origin
    // (0) whenever that lies inside the range.
    const m = visibleWorldRadius * 0.2;
    const loX = player.path.headX - visibleWorldRadius + m;
    const hiX = player.path.headX + visibleWorldRadius - m;
    viewCenterX = Math.max(loX, Math.min(0, hiX));
    const loY = player.path.headY - visibleWorldRadius + m;
    const hiY = player.path.headY + visibleWorldRadius - m;
    viewCenterY = Math.max(loY, Math.min(0, hiY));
  }

  // Screen center of minimap
  const cx = mx + size / 2;
  const cy = my + size / 2;

  // Convert world→minimap screen coordinates
  const toMiniX = (wx: number) => cx + (wx - viewCenterX) * scale;
  const toMiniY = (wy: number) => cy + (wy - viewCenterY) * scale;

  // ── Light Frosted Glass Background ──
  // Glow border when zoomed in (not full map)
  const zoomGlow = minimapCurrentRadius < 0.95 ? (1 - minimapCurrentRadius) * 0.5 : 0;
  if (zoomGlow > 0) {
    ctx.strokeStyle = `rgba(59, 130, 246, ${zoomGlow.toFixed(2)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(mx - 1, my - 1, size + 2, size + 2, 7);
    ctx.stroke();
  }

  // Soft, calm, non-glaring light frosted background (toned down brightness)
  ctx.fillStyle = 'rgba(160, 175, 195, 0.45)';
  ctx.beginPath();
  ctx.roundRect(mx, my, size, size, 6);
  ctx.fill();

  // Clip to minimap area
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(mx, my, size, size, 6);
  ctx.clip();

  // ── Boundary circle (always vivid high-contrast danger red) ──
  const shrinkPct = 1 - boundaryR / mapHalf;
  const bAlpha = Math.min(0.75 + shrinkPct * 0.25, 1.0);

  // Outer red danger glow
  ctx.strokeStyle = `rgba(239, 68, 68, ${(bAlpha * 0.45).toFixed(2)})`;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(toMiniX(0), toMiniY(0), boundaryR * scale, 0, Math.PI * 2);
  ctx.stroke();

  // Core crisp red boundary ring
  ctx.strokeStyle = `rgba(239, 68, 68, ${bAlpha.toFixed(2)})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(toMiniX(0), toMiniY(0), boundaryR * scale, 0, Math.PI * 2);
  ctx.stroke();

  if (!player || !player.alive || player.path.length === 0) {
    ctx.restore();
    ctx.strokeStyle = 'rgba(71, 85, 105, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(mx, my, size, size, 6);
    ctx.stroke();
    return;
  }

  const playerX = player.path.headX;
  const playerY = player.path.headY;
  const playerScore = player.score;

  // ── Draw snakes (prefer minimapDots for full-map coverage in online mode) ──
  if (minimapDots && minimapDots.length > 0) {
    // Online mode: minimapDots contains ALL snakes across the full map
    for (let i = 0; i < minimapDots.length; i++) {
      const dot = minimapDots[i];
      if (dot.isBot) continue; // skip drawing bots here, draw them below in batch
      // Other players (non-bot) — rich gold dots
      const miniSx = toMiniX(dot.x);
      const miniSy = toMiniY(dot.y);
      if (miniSx < mx - 5 || miniSx > mx + size + 5 || miniSy < my - 5 || miniSy > my + size + 5) continue;
      ctx.fillStyle = '#d97706'; // rich amber gold
      ctx.fillRect(miniSx - 1.5, miniSy - 1.5, 3, 3);
    }
    // Batch-draw all bots as high-contrast slate dots on light background
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    for (let i = 0; i < minimapDots.length; i++) {
      const dot = minimapDots[i];
      if (!dot.isBot) continue;
      const miniSx = toMiniX(dot.x);
      const miniSy = toMiniY(dot.y);
      if (miniSx < mx - 5 || miniSx > mx + size + 5 || miniSy < my - 5 || miniSy > my + size + 5) continue;
      ctx.fillRect(miniSx - 1, miniSy - 1, 2, 2);
    }
  } else {
    // Offline mode: use state.snakes (all snakes available locally)
    for (const [, snake] of state.snakes) {
      if (!snake.alive || snake.isPlayer || snake.path.length === 0) continue;
      const sx = snake.path.headX;
      const sy = snake.path.headY;

      const miniSx = toMiniX(sx);
      const miniSy = toMiniY(sy);

      // Skip if outside minimap bounds (can happen when player-centered)
      if (miniSx < mx - 5 || miniSx > mx + size + 5 || miniSy < my - 5 || miniSy > my + size + 5) continue;

      // Danger: bigger snake within 2000px
      const dx = sx - playerX;
      const dy = sy - playerY;
      const isDanger = snake.score > playerScore && (dx * dx + dy * dy) < DANGER_RANGE_SQ;

      if (isDanger) {
        ctx.fillStyle = 'rgba(239, 68, 68, 0.35)';
        ctx.beginPath();
        ctx.arc(miniSx, miniSy, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = isDanger ? '#dc2626' : 'rgba(15, 23, 42, 0.85)';
      ctx.fillRect(miniSx - 1, miniSy - 1, 2, 2);
    }
  }

  // ── Player dot (vivid emerald green, larger) ──
  const px = toMiniX(playerX);
  const py = toMiniY(playerY);
  ctx.fillStyle = 'rgba(22, 163, 74, 0.28)';
  ctx.beginPath();
  ctx.arc(px, py, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#16a34a';
  ctx.beginPath();
  ctx.arc(px, py, 2.8, 0, Math.PI * 2);
  ctx.fill();

  // Direction line
  const dirLen = 7;
  ctx.strokeStyle = 'rgba(22, 163, 74, 0.85)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(px + Math.cos(player.angle) * dirLen, py + Math.sin(player.angle) * dirLen);
  ctx.stroke();

  // ── Star chips on minimap (golden 5-point stars, shown until collected) ──
  // Stars only exist after a real player dies (drops stars), and the server
  // viewport-streams them (only sends stars near each player). So a star
  // appears on the minimap only when (a) it exists and (b) you're near it.
  // Auto-disappears when any player collects it.
  if (stars && stars.length > 0) {
    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      if (s.value <= 0) continue;
      const sx = toMiniX(s.x);
      const sy = toMiniY(s.y);
      if (sx < mx - 5 || sx > mx + size + 5 || sy < my - 5 || sy > my + size + 5) continue;
      const r = 3;
      const ri = r * 0.45;
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const rad = k % 2 === 0 ? r : ri;
        const ang = (Math.PI / 5) * k - Math.PI / 2;
        const sx2 = sx + Math.cos(ang) * rad;
        const sy2 = sy + Math.sin(ang) * rad;
        if (k === 0) ctx.moveTo(sx2, sy2); else ctx.lineTo(sx2, sy2);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fef3c7';
      ctx.beginPath();
      ctx.arc(sx, sy, 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ── Zoom button (bottom-right corner of minimap) ──
  const btnSize = 18;
  const btnX = mx + size - btnSize - 3;
  const btnY = my + size - btnSize - 3;
  ctx.fillStyle = 'rgba(215, 225, 238, 0.85)';
  ctx.beginPath();
  ctx.arc(btnX + btnSize / 2, btnY + btnSize / 2, btnSize / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Magnifying glass icon (dark for contrast)
  const icCx = btnX + btnSize / 2 - 1;
  const icCy = btnY + btnSize / 2 - 1;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(icCx, icCy, 4, 0, Math.PI * 2);
  ctx.stroke();
  // Handle
  ctx.beginPath();
  ctx.moveTo(icCx + 2.8, icCy + 2.8);
  ctx.lineTo(icCx + 6, icCy + 6);
  ctx.stroke();

  // Zoom level number
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 7px sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText(String(minimapZoomLevel + 1), btnX + btnSize - 3, btnY + btnSize - 2);

  ctx.restore();

  // ── Zoom label (fades out) ──
  if (minimapLabelTime > 0) {
    const elapsed = performance.now() - minimapLabelTime;
    if (elapsed < LABEL_FADE_MS) {
      const alpha = 1 - elapsed / LABEL_FADE_MS;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = 'rgba(215, 225, 238, 0.95)';
      ctx.font = 'bold 10px monospace';
      const labelW = ctx.measureText(minimapLabelText).width + 16;
      const labelX = mx + (size - labelW) / 2;
      const labelY = my + size / 2 - 8;
      ctx.beginPath();
      ctx.roundRect(labelX, labelY, labelW, 20, 4);
      ctx.fill();
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.25)';
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(minimapLabelText, mx + size / 2, labelY + 10);
      ctx.restore();
    }
  }

  // Border (outside clip)
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(mx, my, size, size, 6);
  ctx.stroke();
}

// ============================================================================
// Arena boundary wall — glowing red ring visible in-game at map edge
// ============================================================================

// FIX (boundary speed): gentle lerp on the boundary's screen position.
// The camera's alpha interpolation creates acceleration (0.66→3.32px/frame).
// A 0.4 lerp damps this to near-constant speed with only ~5px lag — invisible
// on a 29,000px-radius arena. The collision is server-side (unaffected).
// The previous 2px/frame CAP was too aggressive (huge lag → collision mismatch).
let _bSmoothX = NaN;
let _bSmoothY = NaN;
const B_LERP = 0.4;

function drawArenaBoundary(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  camera: Camera,
  viewport: Viewport,
  theme: BackgroundTheme,
): void {
  const mapRadius = state.boundaryRadius;
  const zoom = camera.zoom;
  const cw = viewport.width;
  const ch = viewport.height;
  const targetSx = cw / 2 - camera.x * zoom;
  const targetSy = ch / 2 - camera.y * zoom;
  if (Number.isNaN(_bSmoothX)) {
    _bSmoothX = targetSx;
    _bSmoothY = targetSy;
  } else {
    _bSmoothX += (targetSx - _bSmoothX) * B_LERP;
    _bSmoothY += (targetSy - _bSmoothY) * B_LERP;
  }
  const sx = _bSmoothX;
  const sy = _bSmoothY;
  const screenRadius = mapRadius * zoom;

  // Cull: skip if the entire boundary is off-screen
  if (sx + screenRadius < -50 || sx - screenRadius > cw + 50 ||
      sy + screenRadius < -50 || sy - screenRadius > ch + 50) return;

  // Outer glow (thick, faint) — theme-tinted (Classic Dark keeps the red)
  ctx.strokeStyle = theme.boundaryStrokes[0];
  ctx.lineWidth = 60 * zoom;
  ctx.beginPath();
  ctx.arc(sx, sy, screenRadius, 0, Math.PI * 2);
  ctx.stroke();

  // Mid glow
  ctx.strokeStyle = theme.boundaryStrokes[1];
  ctx.lineWidth = 20 * zoom;
  ctx.beginPath();
  ctx.arc(sx, sy, screenRadius, 0, Math.PI * 2);
  ctx.stroke();

  // Core wall line (bright, thin)
  ctx.strokeStyle = theme.boundaryStrokes[2];
  ctx.lineWidth = 3 * zoom;
  ctx.beginPath();
  ctx.arc(sx, sy, screenRadius, 0, Math.PI * 2);
  ctx.stroke();
}
