// ============================================================================
// Spatial Hash — High-performance grid-based spatial hash.
//
// Key optimizations:
//   1. Numeric cell keys (no string concatenation on insert)
//   2. Flat typed arrays per cell (no Set/Map per cell)
//   3. Count-based clear (no Map.clear() → no GC)
//   4. Pre-allocated entity pool in query() — ZERO object allocations after warmup
//   5. Fast clear() — only resets counts, no Map.delete iteration
//   6. O(1) swap-remove in remove() — no array shifting
//   7. Incremental insert/remove for static entities (food) — eliminates periodic rebuilds
// ============================================================================

import { SPATIAL_CELL_SIZE } from './config';

/** An entity stored in the spatial hash */
export interface SpatialEntity {
  x: number;
  y: number;
  radius: number;
  id: number | string;
  segIdx?: number;
}

/** Internal flat storage per cell */
interface Cell {
  xs: Float64Array;
  ys: Float64Array;
  rs: Float32Array;
  segIdxs: Int32Array;
  ids: (number | string)[];
  count: number;
}

const INITIAL_CELL_CAPACITY = 8;
const GRID_HALF = 72;
const GRID_SPAN = GRID_HALF * 2; // 144x144 = 20,736 slots (covers +-7200px at cellSize=100)

export class SpatialHash {
  private cellSize: number;
  private cellMap: Map<number, Cell>;
  private _flatGrid: (Cell | undefined)[];
  private invCellSize: number;

  // Pre-allocated query result buffer + entity object pool.
  // The pool grows to the max query result size on first use, then never allocates.
  // The buffer reuses the same array object — callers get SpatialEntity[] as before.
  private _queryBuf: SpatialEntity[] = [];
  private _entityPool: SpatialEntity[] = [];
  private _activeCells: Cell[] = [];

  constructor(cellSize: number = SPATIAL_CELL_SIZE) {
    this.cellSize = cellSize;
    this.invCellSize = 1 / cellSize;
    this.cellMap = new Map();
    this._flatGrid = new Array(GRID_SPAN * GRID_SPAN);
  }

  /** Encode 2D cell coords into a single number for out-of-grid fallback */
  private toCellKey(cx: number, cy: number): number {
    return ((cy + 32768) << 16) | ((cx + 32768) & 0xFFFF);
  }

  private getCell(cx: number, cy: number): Cell | undefined {
    const gx = cx + GRID_HALF;
    const gy = cy + GRID_HALF;
    if (gx >= 0 && gx < GRID_SPAN && gy >= 0 && gy < GRID_SPAN) {
      return this._flatGrid[gy * GRID_SPAN + gx];
    }
    return this.cellMap.get(this.toCellKey(cx, cy));
  }

  private getOrCreateCell(cx: number, cy: number): Cell {
    const gx = cx + GRID_HALF;
    const gy = cy + GRID_HALF;
    if (gx >= 0 && gx < GRID_SPAN && gy >= 0 && gy < GRID_SPAN) {
      const idx = gy * GRID_SPAN + gx;
      let cell = this._flatGrid[idx];
      if (!cell) {
        cell = {
          xs: new Float64Array(INITIAL_CELL_CAPACITY),
          ys: new Float64Array(INITIAL_CELL_CAPACITY),
          rs: new Float32Array(INITIAL_CELL_CAPACITY),
          segIdxs: new Int32Array(INITIAL_CELL_CAPACITY),
          ids: [],
          count: 0,
        };
        this._flatGrid[idx] = cell;
      }
      return cell;
    }
    const key = this.toCellKey(cx, cy);
    let cell = this.cellMap.get(key);
    if (!cell) {
      cell = {
        xs: new Float64Array(INITIAL_CELL_CAPACITY),
        ys: new Float64Array(INITIAL_CELL_CAPACITY),
        rs: new Float32Array(INITIAL_CELL_CAPACITY),
        segIdxs: new Int32Array(INITIAL_CELL_CAPACITY),
        ids: [],
        count: 0,
      };
      this.cellMap.set(key, cell);
    }
    return cell;
  }

  /** Insert an entity into the hash */
  insert(entity: SpatialEntity): void {
    const inv = this.invCellSize;
    const r = entity.radius;
    const minCx = Math.floor((entity.x - r) * inv);
    const maxCx = Math.floor((entity.x + r) * inv);
    const minCy = Math.floor((entity.y - r) * inv);
    const maxCy = Math.floor((entity.y + r) * inv);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const cell = this.getOrCreateCell(cx, cy);
        const c = cell.count;
        if (c === 0) {
          this._activeCells.push(cell);
        }
        if (c >= cell.xs.length) {
          const newLen = cell.xs.length * 2;
          const newXS = new Float64Array(newLen);
          const newYS = new Float64Array(newLen);
          const newRS = new Float32Array(newLen);
          const newSIs = new Int32Array(newLen);
          newXS.set(cell.xs);
          newYS.set(cell.ys);
          newRS.set(cell.rs);
          newSIs.set(cell.segIdxs);
          cell.xs = newXS;
          cell.ys = newYS;
          cell.rs = newRS;
          cell.segIdxs = newSIs;
        }
        cell.xs[c] = entity.x;
        cell.ys[c] = entity.y;
        cell.rs[c] = entity.radius;
        cell.segIdxs[c] = entity.segIdx ?? -1;
        cell.ids[c] = entity.id;
        cell.count = c + 1;
      }
    }
  }

  /** Fast single-point insert (zero nested cell loop) for bodyHash segments */
  insertPoint(x: number, y: number, id: number | string, segIdx: number, radius = 0): void {
    const inv = this.invCellSize;
    const cx = Math.floor(x * inv);
    const cy = Math.floor(y * inv);
    const cell = this.getOrCreateCell(cx, cy);
    const c = cell.count;
    if (c === 0) this._activeCells.push(cell);
    if (c >= cell.xs.length) {
      const newLen = cell.xs.length * 2;
      const newXS = new Float64Array(newLen);
      const newYS = new Float64Array(newLen);
      const newRS = new Float32Array(newLen);
      const newSIs = new Int32Array(newLen);
      newXS.set(cell.xs);
      newYS.set(cell.ys);
      newRS.set(cell.rs);
      newSIs.set(cell.segIdxs);
      cell.xs = newXS;
      cell.ys = newYS;
      cell.rs = newRS;
      cell.segIdxs = newSIs;
    }
    cell.xs[c] = x;
    cell.ys[c] = y;
    cell.rs[c] = radius;
    cell.segIdxs[c] = segIdx;
    cell.ids[c] = id;
    cell.count = c + 1;
  }

  /** Zero-copy foreign-body proximity probe returning true on the first matching segment */
  hasForeignBody(
    x: number,
    y: number,
    queryR: number,
    selfId: string,
    selfR: number,
    pad: number,
    getOtherRadius: (id: string) => number,
  ): boolean {
    const inv = this.invCellSize;
    const minCx = Math.floor((x - queryR) * inv);
    const maxCx = Math.floor((x + queryR) * inv);
    const minCy = Math.floor((y - queryR) * inv);
    const maxCy = Math.floor((y + queryR) * inv);
    const queryRSq = queryR * queryR;
    const selfTerm = selfR * 0.5 + 4 + pad;

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const cell = this.getCell(cx, cy);
        if (!cell) continue;
        const cCount = cell.count;
        const xs = cell.xs;
        const ys = cell.ys;
        const rs = cell.rs;
        const ids = cell.ids;
        for (let i = 0; i < cCount; i++) {
          const eid = ids[i] as string;
          if (eid === selfId) continue;
          const dx = xs[i] - x;
          const dy = ys[i] - y;
          const dSq = dx * dx + dy * dy;
          if (dSq > queryRSq) continue;
          const otherR = rs[i] > 0 ? rs[i] : getOtherRadius(eid);
          const hitR = otherR * 0.75 + selfTerm;
          if (dSq < hitR * hitR) return true;
        }
      }
    }
    return false;
  }

  /** Query all entities within a given radius of a point.
   *  Uses pre-allocated entity pool — ZERO object allocations after warmup.
   *  Results are valid only until the next query() call on this instance. */
  query(x: number, y: number, radius: number): SpatialEntity[] {
    const inv = this.invCellSize;
    const minCx = Math.floor((x - radius) * inv);
    const maxCx = Math.floor((x + radius) * inv);
    const minCy = Math.floor((y - radius) * inv);
    const maxCy = Math.floor((y + radius) * inv);

    let count = 0;
    const buf = this._queryBuf;
    const pool = this._entityPool;

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const cell = this.getCell(cx, cy);
        if (!cell) continue;

        const cCount = cell.count;
        for (let i = 0; i < cCount; i++) {
          const dx = cell.xs[i] - x;
          const dy = cell.ys[i] - y;
          const threshold = radius + cell.rs[i];
          if (dx * dx + dy * dy <= threshold * threshold) {
            if (count < pool.length) {
              const e = pool[count];
              e.x = cell.xs[i]; e.y = cell.ys[i];
              e.radius = cell.rs[i]; e.id = cell.ids[i];
              e.segIdx = cell.segIdxs[i];
            } else {
              pool.push({ x: cell.xs[i], y: cell.ys[i], radius: cell.rs[i], id: cell.ids[i], segIdx: cell.segIdxs[i] });
            }
            count++;
          }
        }
      }
    }

    buf.length = count;
    for (let i = 0; i < count; i++) buf[i] = pool[i];
    return buf;
  }

  /** Pooled spatial query excluding entities with `excludeId` before writing pool entries. */
  queryForeign(x: number, y: number, radius: number, excludeId: number | string): SpatialEntity[] {
    const inv = this.invCellSize;
    const minCx = Math.floor((x - radius) * inv);
    const maxCx = Math.floor((x + radius) * inv);
    const minCy = Math.floor((y - radius) * inv);
    const maxCy = Math.floor((y + radius) * inv);

    let count = 0;
    const buf = this._queryBuf;
    const pool = this._entityPool;

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const cell = this.getCell(cx, cy);
        if (!cell) continue;

        const cCount = cell.count;
        const ids = cell.ids;
        const xs = cell.xs;
        const ys = cell.ys;
        const rs = cell.rs;
        const segIdxs = cell.segIdxs;
        for (let i = 0; i < cCount; i++) {
          const eid = ids[i];
          if (eid === excludeId) continue;
          const dx = xs[i] - x;
          const dy = ys[i] - y;
          const threshold = radius + rs[i];
          if (dx * dx + dy * dy <= threshold * threshold) {
            if (count < pool.length) {
              const e = pool[count];
              e.x = xs[i]; e.y = ys[i];
              e.radius = rs[i]; e.id = eid;
              e.segIdx = segIdxs[i];
            } else {
              pool.push({ x: xs[i], y: ys[i], radius: rs[i], id: eid, segIdx: segIdxs[i] });
            }
            count++;
          }
        }
      }
    }

    buf.length = count;
    for (let i = 0; i < count; i++) buf[i] = pool[i];
    return buf;
  }

  private _bestFoodOut = { found: false, x: 0, y: 0 };

  /** Zero-copy best food orb search reading cell typed arrays directly. */
  findBestFoodTarget(x: number, y: number, reach: number, cosA: number, sinA: number): { found: boolean; x: number; y: number } {
    const inv = this.invCellSize;
    const minCx = Math.floor((x - reach) * inv);
    const maxCx = Math.floor((x + reach) * inv);
    const minCy = Math.floor((y - reach) * inv);
    const maxCy = Math.floor((y + reach) * inv);
    const reachSq = reach * reach;

    let bestScore = 0;
    let bx = x;
    let by = y;
    let found = false;

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const cell = this.getCell(cx, cy);
        if (!cell) continue;
        const cCount = cell.count;
        const xs = cell.xs;
        const ys = cell.ys;
        const rs = cell.rs;
        for (let i = 0; i < cCount; i++) {
          const fx = xs[i];
          const fy = ys[i];
          const dx = fx - x;
          const dy = fy - y;
          const dSq = dx * dx + dy * dy;
          if (dSq > reachSq) continue;
          const r = rs[i];
          const val = r > 7.5 ? 5 : r > 6.2 ? 3 : 1;
          const dot = dx * cosA + dy * sinA;
          const rear = (dot < 0 && dot * dot > 0.1045 * dSq) ? 0.3 : 1.0;
          const vp = (val + 1) * rear;
          const sc = (vp * vp) / (dSq + 900);
          if (sc > bestScore) {
            bestScore = sc;
            bx = fx;
            by = fy;
            found = true;
          }
        }
      }
    }

    const out = this._bestFoodOut;
    out.found = found;
    out.x = bx;
    out.y = by;
    return out;
  }

  /** Clear all entities — O(populated cells) via _activeCells tracking. */
  clear(): void {
    const active = this._activeCells;
    for (let i = 0; i < active.length; i++) {
      active[i].count = 0;
    }
    active.length = 0;
  }

  /** Rebuild the hash from scratch with a new set of entities */
  rebuild(entities: SpatialEntity[]): void {
    this.clear();
    for (let i = 0; i < entities.length; i++) {
      this.insert(entities[i]);
    }
  }

  /** Remove an entity by its position and ID using O(1) swap-remove.
   *  Works for static entities (food) that don't move — recomputes cell coords
   *  from the entity's current x/y/radius to find which cells it occupies.
   *  For a food pellet (radius 1.5-3, cell size 100), this spans exactly 1 cell → O(1).
   */
  remove(entity: SpatialEntity): void {
    const inv = this.invCellSize;
    const r = entity.radius;
    const minCx = Math.floor((entity.x - r) * inv);
    const maxCx = Math.floor((entity.x + r) * inv);
    const minCy = Math.floor((entity.y - r) * inv);
    const maxCy = Math.floor((entity.y + r) * inv);
    const id = entity.id;

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const cell = this.getCell(cx, cy);
        if (!cell) continue;
        const c = cell.count;
        for (let i = 0; i < c; i++) {
          if (cell.ids[i] === id) {
            const last = c - 1;
            if (i !== last) {
              cell.xs[i] = cell.xs[last];
              cell.ys[i] = cell.ys[last];
              cell.rs[i] = cell.rs[last];
              cell.segIdxs[i] = cell.segIdxs[last];
              cell.ids[i] = cell.ids[last];
            }
            cell.count = last;
            break;
          }
        }
      }
    }
  }

  /** Update an entity's position: remove from old cells, insert into new cells.
   *  More efficient than remove+insert for entities that rarely move.
   *  NOT used for food (static), but provided for future use with moving entities. */
  update(oldEntity: SpatialEntity, newEntity: SpatialEntity): void {
    this.remove(oldEntity);
    this.insert(newEntity);
  }
}
