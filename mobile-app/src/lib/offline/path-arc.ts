// ============================================================================
// Path arc-distance sampler — exact world position at N px of arc from head
// ============================================================================
// T52 BOOST-DROP / CORPSE-SCATTER FIX (user report: "when I boost, the food
// does not drop right after the tail — it drops far from the tail, and the
// bigger the snake, the farther the drop"; identical online and offline).
//
// ROOT CAUSE of the old behaviour: both moveSnake copies (game-server/index.ts
// and snake/engine.ts — kept in lockstep) indexed the drop position as a
// FRACTION OF PATH POINT COUNT (`0.8 × path.length`). The path buffer stores
// ONE POINT PER SERVER TICK, so under boost each point spans BOOST_SPEED (4px)
// of arc instead of BASE_SPEED (2px). The 0.8-index therefore sat far beyond
// the VISUAL tail, whose true arc distance is bodyLen × SEGMENT_SPACING of
// real pixel travel (the renderer and collision.ts getVisualTailIdx both walk
// actual pixel distance). Overshoot ≈ 4.8 × bodyLen px — it scales with body
// length, exactly matching "bigger snake → farther drop". The same index-based
// spread in killSnake scattered corpse orbs along the boost-stretched buffer,
// drawing a dotted loot line beyond the tail (and behind boosting killers in
// the elimination screen — the "line extension from the tail" report).
//
// This module walks REAL pixel distance along the polyline (renderer-
// equivalent), so "the tail" is always the actual visual tail regardless of
// boost state or buffer slack.

interface ArcPoint { x: number; y: number }

// Single-threaded scratch return — consume before the next call.
const _arcPoint: ArcPoint = { x: 0, y: 0 };

/**
 * Position at `targetArc` world-px of travel from the path head (index 0),
 * interpolated along the polyline. Clamps to the oldest path point when the
 * buffer is shorter than the requested arc (young snakes / short buffers).
 */
export function pathPointAtArc(
  path: { getX: (i: number) => number; getY: (i: number) => number; length: number },
  targetArc: number,
): ArcPoint {
  const n = path.length;
  if (n < 2 || targetArc <= 0) {
    _arcPoint.x = path.getX(0);
    _arcPoint.y = path.getY(0);
    return _arcPoint;
  }
  let acc = 0;
  for (let i = 0; i < n - 1; i++) {
    const ax = path.getX(i);
    const ay = path.getY(i);
    const bx = path.getX(i + 1);
    const by = path.getY(i + 1);
    const segLen = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
    if (acc + segLen >= targetArc && segLen > 0.0001) {
      const t = (targetArc - acc) / segLen;
      _arcPoint.x = ax + (bx - ax) * t;
      _arcPoint.y = ay + (by - ay) * t;
      return _arcPoint;
    }
    acc += segLen;
  }
  _arcPoint.x = path.getX(n - 1);
  _arcPoint.y = path.getY(n - 1);
  return _arcPoint;
}

/**
 * Walks real world arc length from head (index 0) along `path`:
 *  1. Computes the exact visual tail segment index (`acc > visualPx`, matching
 *     `getVisualTailIdx` in collision.ts) so callers can cache `_cachedTailMaxIdx`.
 *  2. Trims excess tail points only once buffer exceeds `keepEndIdx + 1 + slackPts`
 *     (or pops 1 excess point once beyond `keepEndIdx + 2`), matching Neon Serpents
 *     HTML's slack retention so inward-tightening coils never lose arc length.
 */
export function trimPathByArc(
  path: { getX: (i: number) => number; getY: (i: number) => number; trimTo: (n: number) => void; pop?: () => void; length: number },
  visualPx: number,
  slackPts = 100,
): number {
  const n = path.length;
  if (n < 2) return 0;
  const keepArc = visualPx + 60;
  let acc = 0;
  let visualMaxIdx = n - 2;
  let foundVisual = false;
  let keepEndIdx = -1;
  let prevX = path.getX(0);
  let prevY = path.getY(0);
  for (let i = 0; i < n - 1; i++) {
    const nx = path.getX(i + 1);
    const ny = path.getY(i + 1);
    const dx = nx - prevX;
    const dy = ny - prevY;
    acc += Math.sqrt(dx * dx + dy * dy);
    if (!foundVisual && acc > visualPx) {
      visualMaxIdx = i;
      foundVisual = true;
    }
    if (acc >= keepArc) {
      keepEndIdx = i + 1;
      break;
    }
    prevX = nx;
    prevY = ny;
  }
  if (keepEndIdx >= 0) {
    const maxAllowed = keepEndIdx + 1 + slackPts;
    if (n > maxAllowed) {
      path.trimTo(maxAllowed);
    }
  }
  const maxValid = Math.max(0, path.length - 2);
  return visualMaxIdx > maxValid ? maxValid : visualMaxIdx;
}

/**
 * Total arc length (world px) of the path from head to oldest point.
 * Diagnostic helper — not used in the hot path.
 */
function pathTotalArc(
  path: { getX: (i: number) => number; getY: (i: number) => number; length: number },
): number {
  const n = path.length;
  let acc = 0;
  for (let i = 0; i < n - 1; i++) {
    const dx = path.getX(i + 1) - path.getX(i);
    const dy = path.getY(i + 1) - path.getY(i);
    acc += Math.sqrt(dx * dx + dy * dy);
  }
  return acc;
}

const _COIL_PASSES_NORMAL = [0, 0.67] as const;
const _COIL_PASSES_BOOST = [0] as const;

/**
 * Dual-pass Neon Serpents inward coil tightening: pulls curved trail points
 * to the neighbor midpoint when local curvature radius drops below r * 0.6.
 * Boosting runs 1 full pass (wide coils); normal speed adds a second pass
 * over the front third behind the head so tight coils curl strongly inward.
 */
export function tightenPathCoils(
  path: {
    getX: (i: number) => number;
    getY: (i: number) => number;
    setX: (i: number, v: number) => void;
    setY: (i: number, v: number) => void;
    length: number;
  },
  bodyRadius: number,
  boosting: boolean,
  headGuard = 10,
  cachedTailMaxIdx?: number,
): void {
  const sPathLen = path.length;
  if (sPathLen <= headGuard + 2) return;
  const rmin = Math.max(3, bodyRadius * 0.6);
  const invFourRminSq = 1 / (4 * rmin * rmin);
  const maxBodyIdx = cachedTailMaxIdx !== undefined && cachedTailMaxIdx > headGuard && cachedTailMaxIdx + 6 < sPathLen - 2
    ? cachedTailMaxIdx + 6
    : sPathLen - 2;
  const activeCount = maxBodyIdx - headGuard + 1;
  if (activeCount <= 1) return;

  const passes = boosting ? _COIL_PASSES_BOOST : _COIL_PASSES_NORMAL;
  for (let p = 0; p < passes.length; p++) {
    const startIdx = Math.min(sPathLen - 2, Math.max(headGuard, maxBodyIdx - Math.floor(activeCount * passes[p])));
    let ox = path.getX(startIdx + 1);
    let oy = path.getY(startIdx + 1);
    for (let j = startIdx; j >= headGuard; j--) {
      const cx0 = path.getX(j);
      const cy0 = path.getY(j);
      const nx = path.getX(j - 1);
      const ny = path.getY(j - 1);
      const mx = (ox + nx) * 0.5 - cx0;
      const my = (oy + ny) * 0.5 - cy0;
      const hSq = mx * mx + my * my;
      if (hSq > 1e-12) {
        const sx = nx - ox;
        const sy = ny - oy;
        const d2 = (sx * sx + sy * sy) * 0.25;
        if (hSq < d2 * d2 * invFourRminSq) {
          path.setX(j, cx0 + mx);
          path.setY(j, cy0 + my);
        }
      }
      ox = cx0;
      oy = cy0;
    }
  }
}

// PHASE-2 batched sampler (zero-allocation): collects points at MANY arc
// targets in ONE linear path walk — O(pathLen + targets) instead of
// O(targets × pathLen).
// DEPRECATED: web removed this (killSnake now trims/scatters via
// trimPathByArc/tightenPathCoils). The engine port stops using it — kept
// temporarily so the not-yet-ported native engine.ts still compiles.
interface ArcPointBatch { x: number; y: number }
const _batchPoint: ArcPointBatch = { x: 0, y: 0 };

export function collectPathPointsAtArcs(
  path: { getX: (i: number) => number; getY: (i: number) => number; length: number; headX: number; headY: number },
  targets: Float64Array,
  count: number,
  out: Array<{ x: number; y: number }>,
): void {
  const n = path.length;
  let ti = 0;
  const headX = path.headX;
  const headY = path.headY;
  if (n < 2) {
    for (; ti < count; ti++) { out[ti].x = headX; out[ti].y = headY; }
    return;
  }
  while (ti < count && targets[ti] <= 0) { out[ti].x = headX; out[ti].y = headY; ti++; }
  let acc = 0;
  for (let i = 0; i < n - 1 && ti < count; i++) {
    const ax = path.getX(i);
    const ay = path.getY(i);
    const bx = path.getX(i + 1);
    const by = path.getY(i + 1);
    const dx = bx - ax;
    const dy = by - ay;
    const segLen = Math.sqrt(dx * dx + dy * dy);
    if (segLen > 0.0001) {
      const segEnd = acc + segLen;
      while (ti < count && targets[ti] <= segEnd) {
        const t = segLen > 0.0001 ? (targets[ti] - acc) / segLen : 0;
        _batchPoint.x = ax + dx * t;
        _batchPoint.y = ay + dy * t;
        out[ti].x = _batchPoint.x;
        out[ti].y = _batchPoint.y;
        ti++;
      }
      acc = segEnd;
    }
  }
  const tailX = path.getX(n - 1);
  const tailY = path.getY(n - 1);
  for (; ti < count; ti++) { out[ti].x = tailX; out[ti].y = tailY; }
}
