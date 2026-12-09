// ============================================================================
// types.ts — shared game types (1:1 with the web client's snake/types.ts)
// ============================================================================

export type SkinRarity =
  | 'common'
  | 'uncommon'
  | 'rare'
  | 'epic'
  | 'legendary'
  | 'mythic'
  | 'divine';

export interface FoodOrb {
  id: number;
  x: number;
  y: number;
  size: 'small' | 'medium' | 'large';
  value: number;
  radius: number;
  color: string;
  glowColor: string;
  magnetized: boolean;
}

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface Viewport {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface Snake {
  id: string;
  name: string;
  path: import('./pool').PathBuffer;
  angle: number;
  prevAngle: number;
  renderPrevAngle: number;
  speed: number;
  score: number;
  carriedChips: number;
  boosting: boolean;
  alive: boolean;
  isBot: boolean;
  isPlayer: boolean;
  spawnTime: number;
  color: string;
  headColor: string;
  lastBoostDrop: number;
  targetAngle: number;
  bodyRadius: number;
  cachedBodyLength: number;
  cachedBodyScore: number;
  cachedVisualTailIdx: number;
  prevHeadX: number;
  prevHeadY: number;
  smoothBrakeFactor: number;
  skinId: string;
  rarity: SkinRarity;
  /** Remote-only: render-time extrapolation offset (world px). */
  extrapY?: number;
  extrapX?: number;
  /** Remote-only: arc distance of the latest snapshot step. */
  snapDist?: number;
}

export interface ArenaConfigLike {
  id?: string;
  name?: string;
  mapHalf?: number;
  isPractice?: boolean;
  [key: string]: unknown;
}

export interface GameState {
  snakes: Map<string, Snake>;
  foods: FoodOrb[];
  player: Snake | null;
  nextFoodId: number;
  showControls: boolean;
  tickCount: number;
  botsEnabled: boolean;
  arenaConfig: ArenaConfigLike;
  boundaryRadius: number;
}
