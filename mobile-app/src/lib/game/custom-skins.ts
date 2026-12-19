// ============================================================================
// custom-skins.ts — Genetic Lab custom skin registry (native port)
// ============================================================================
// The web keeps a runtime cache of remote custom skins (OP_CUSTOM_SKIN /
// OP_MY_SKIN payloads) keyed by snake id, plus the local player's skin state
// in localStorage('venom_custom_skin_state'). Both are mirrored here.
// The renderer reads segment data through getCustomSkinData().

import { storage } from '@/lib/storage';

export interface CustomSkinSegment {
  color: string;
  /** Full web SegShape vocabulary (cosmetics-types.ts:38) — the Skia
   *  renderer draws all 8 shapes (star/hexagon/triangle/ring included). */
  shape:
    | 'smooth'
    | 'circle'
    | 'square'
    | 'diamond'
    | 'spike'
    | 'star'
    | 'hexagon'
    | 'triangle'
    | 'ring';
  glow: boolean;
  sizeScale?: number;
}

export interface CustomSkinData {
  colors: string[];
  segments: CustomSkinSegment[];
  bodyStyle: string;
  taperStyle: string;
  glow: boolean;
}

// Runtime cache — snakeId → skin data. Pruned (alive-ids sweep) on death /
// match-end / every 200 snapshots; FULLY cleared only on disconnect /
// SESSION_TAKEN_OVER / account-switch.
const cache = new Map<string, CustomSkinData>();

export function registerCustomSkinData(
  snakeId: string,
  _skinId: string,
  data: {
    colors?: string[];
    segments?: CustomSkinSegment[];
    bodyStyle?: string;
    taperStyle?: string;
    glow?: boolean;
  },
): void {
  try {
    const segments =
      data.segments && data.segments.length > 0
        ? data.segments.map((s) => ({
            color: s.color,
            shape: (s.shape || 'smooth') as CustomSkinSegment['shape'],
            glow: !!s.glow,
            sizeScale: s.sizeScale ?? 1.0,
          }))
        : data.colors
          ? // D8 (web game-socket.ts:934-941): legacy colors-only payloads (older
            // clients send colors + bodyStyle/taperStyle, no segments) are
            // regenerated through the web's generateCustomSegments so the
            // spike/diamond/square shapes, taper sizeScale and glow survive
            // instead of collapsing to a flat 'smooth' strip.
            generateCustomSegments(
              data.colors,
              data.bodyStyle ?? 'smooth',
              data.taperStyle ?? 'natural',
              !!data.glow,
            )
          : [];
    if (segments.length === 0) return;
    cache.set(snakeId, {
      colors: data.colors ?? segments.map((s) => s.color),
      segments,
      bodyStyle: data.bodyStyle ?? 'smooth',
      taperStyle: data.taperStyle ?? 'natural',
      glow: !!data.glow,
    });
  } catch (e) {
    console.warn('[custom-skins] register failed:', e);
  }
}

export function getCustomSkinData(snakeId: string): CustomSkinData | null {
  return cache.get(snakeId) ?? null;
}

export function hasCustomSkinData(snakeId: string): boolean {
  return cache.has(snakeId);
}

/** Clear the runtime cache (disconnect / SESSION_TAKEN_OVER / account-switch). */
export function clearCustomSkinCache(): void {
  cache.clear();
}

/**
 * Remove stale cache entries for snakes no longer in the snapshot (web parity:
 * skin-registry.ts pruneCustomSkinCache). Called on death/match-end and every
 * ~200 snapshots with the set of ALIVE snake ids — keeps alive remote players'
 * skins (OP_MY_SKIN is join-time only, they never re-broadcast) while dropping
 * dead/respawned ones. Deleting during Map iteration is safe in JS.
 */
export function pruneCustomSkinCache(aliveIds: Set<string>): void {
  for (const key of cache.keys()) {
    if (!aliveIds.has(key)) {
      cache.delete(key);
    }
  }
}

export function removeCustomSkinData(snakeId: string): void {
  cache.delete(snakeId);
}

// ─── Web parity: resolveShapeStyle + generateCustomSegments ─────────────────
// 1:1 port of the web client's cosmetics-utils.ts (resolveShapeStyle /
// generateCustomSegments) — the single source of truth for regenerating full
// segment lists from colors + bodyStyle + taperStyle + glow.
// Native adaptation: the Skia renderer (snake-render-core.ts) supports the
// FULL web shape vocabulary, so every web body style renders 1:1.

/** Segment shapes per body style — web-exact resolveShapeStyle
 *  (cosmetics-utils.ts:16-34): dragon→spike, armored→square, crystal→diamond,
 *  obsidian→spike, basilisk→diamond, stellar→star, fortress→hexagon,
 *  stingray→triangle, phantom→ring, smooth→circle. */
export function resolveShapeStyle(shapeStyle: string, index: number): CustomSkinSegment['shape'] {
  if (shapeStyle === 'dragon') return index % 2 === 1 ? 'spike' : 'smooth';
  if (shapeStyle === 'armored') return index % 2 === 1 ? 'square' : 'smooth';
  if (shapeStyle === 'crystal') return index % 2 === 1 ? 'diamond' : 'smooth';
  if (shapeStyle === 'obsidian') return 'spike';
  if (shapeStyle === 'basilisk') return 'diamond';
  if (shapeStyle === 'stellar') return index % 2 === 1 ? 'star' : 'smooth';
  if (shapeStyle === 'fortress') return 'hexagon';
  if (shapeStyle === 'stingray') return 'triangle';
  if (shapeStyle === 'phantom') return 'ring';
  return 'smooth'; // smooth or default
}

/** Regenerate the full segment list (web cosmetics-utils.ts:39-73, 16 nodes). */
export function generateCustomSegments(
  colors: string[],
  shapeStyle: string,
  taperStyle: string,
  glowEnabled: boolean,
): CustomSkinSegment[] {
  if (colors.length === 0) return [];
  const result: CustomSkinSegment[] = [];
  const totalNodes = 16;

  for (let i = 0; i < totalNodes; i++) {
    const color = colors[i % colors.length];
    const shape = resolveShapeStyle(shapeStyle, i);

    let sizeScale = 1.0;
    if (taperStyle === 'uniform') {
      sizeScale = 1.0;
    } else if (taperStyle === 'natural') {
      sizeScale = Math.max(0.65, 1.25 - (i / totalNodes) * 0.55);
    } else if (taperStyle === 'wave') {
      sizeScale = 1.0 + Math.sin(i * 0.95) * 0.22;
    } else if (taperStyle === 'heavy') {
      sizeScale = Math.max(0.55, 1.35 - (i / totalNodes) * 0.8);
    }

    result.push({
      color,
      shape,
      glow: glowEnabled,
      sizeScale: Number(sizeScale.toFixed(2)),
    });
  }

  return result;
}

// ─── Local player's custom skin state (Genetic Lab) ─────────────────────────
// Data shape mirrors the web's CustomSkinState (cosmetics-types.ts:938-946):
// { useCustomSkin, currentSkin, customSkinSegments, ownerTag? }.

export interface LocalCustomSkinState {
  useCustomSkin: boolean;
  currentSkin: string;
  customSkinSegments: Array<{
    color: string;
    shape: string;
    glow: boolean;
    sizeScale?: number;
  }>;
  /** Web parity: which account the skin belongs to (cross-account guard). */
  ownerTag?: string;
}

// getPlayerSkinAsset resolves the SELF snake from this state every frame —
// memoize the parse on raw-string identity so per-frame reads stay cheap.
let _stateCacheValid = false;
let _stateCacheRaw: string | null = null;
let _stateCacheVal: LocalCustomSkinState | null = null;

export function loadLocalCustomSkinState(): LocalCustomSkinState | null {
  const raw = storage.getItem('venom_custom_skin_state');
  if (!_stateCacheValid || raw !== _stateCacheRaw) {
    _stateCacheValid = true;
    _stateCacheRaw = raw;
    if (!raw) {
      _stateCacheVal = null;
    } else {
      try {
        _stateCacheVal = JSON.parse(raw) as LocalCustomSkinState;
      } catch {
        _stateCacheVal = null;
      }
    }
  }
  return _stateCacheVal;
}

export function saveLocalCustomSkinState(state: LocalCustomSkinState): void {
  try {
    // FIX CROSS-ACCOUNT (web writeCustomSkinState parity): stamp the current
    // player's userTag so the renderer can verify the skin belongs to this
    // account (prevents cross-account skin bleed).
    const cached = storage.getItem('va_player_cache');
    if (cached) {
      try {
        const player = JSON.parse(cached) as { userTag?: string };
        if (player?.userTag) {
          state.ownerTag = player.userTag;
        }
      } catch {}
    }
    storage.setItem('venom_custom_skin_state', JSON.stringify(state));
  } catch {
    /* ignore quota errors */
  }
}

export function clearLocalCustomSkinState(): void {
  _stateCacheValid = false;
  storage.removeItem('venom_custom_skin_state');
}
