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

// PHASE-2 batched sampler (zero-allocation): collects points at MANY arc
// targets in ONE linear path walk — O(pathLen + targets) instead of
// O(targets × pathLen). killSnake used to call pathPointAtArc PER ORB
// (≤500 orbs × ~800-point path ≈ 400K sqrt per corpse; a crowded-arena
// death wave = dozens of corpses in ONE tick ≈ 28M ops → the reported 4-5s
// freezes). Results identical to per-orb pathPointAtArc calls — verified by
// scripts/phase2-app-freeze-verify.ts. Kept in lockstep with
// NMVA/venom-arena-client/src/lib/snake/path-arc.ts.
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
