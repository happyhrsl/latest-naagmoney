// ============================================================================
// SHARED GAME CONFIG — single source of truth for both Next.js API routes,
// the Socket.IO game server mini-service, and the React client.
// ============================================================================

interface ArenaTier {
  id: string;
  name: string;
  buyIn: number;
  description: string;
  difficulty: 'Beginner' | 'Medium' | 'Hard' | 'High Stakes' | 'Extreme' | 'Legendary';
  color: string; // tailwind classes for badges/cards
  accentColor: string; // hex
  borderAccent: string; // hex
  botsCount: number;
  rewardMultiplier: number;
  isPractice?: boolean;
}

// ── 30 ONLINE COMPETITIVE TIERS ──────────────────────────────────────────
// Arena Entry: 10c → 1,000,000,000c (1 billion). Every tier targets up to 200 live entities (real players + bots) at runtime for launch-safe 20Hz simulation.
// Difficulty groups: Beginner (1-6) · Medium (7-12) · High Stakes (13-18) ·
//                     Extreme (19-24) · Legendary (25-30)

export const ARENA_TIERS: ArenaTier[] = [
  // ── BEGINNER (Tiers 1–6): 10c to 300c ──
  { id: 'tier-1',  name: 'Scrap Alley',      buyIn: 10,          description: 'The starting proving grounds. Low stakes, soft competition, perfect for learning the ropes.',            difficulty: 'Beginner',    color: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400', accentColor: '#10b981', borderAccent: '#059669', botsCount: 500, rewardMultiplier: 1.0 },
  { id: 'tier-2',  name: 'Rust Market',       buyIn: 20,          description: 'A scrappy underground market arena. Slightly tougher bots patrol the dimly lit corridors.',               difficulty: 'Beginner',    color: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400', accentColor: '#34d399', borderAccent: '#10b981', botsCount: 500, rewardMultiplier: 1.1 },
  { id: 'tier-3',  name: 'Copper Lane',        buyIn: 40,          description: 'Warm copper-lit corridors. Bots here move a bit faster — stay sharp.',                                difficulty: 'Beginner',    color: 'bg-emerald-400/10 border-emerald-400/30 text-emerald-300', accentColor: '#4ade80', borderAccent: '#22c55e', botsCount: 500, rewardMultiplier: 1.2 },
  { id: 'tier-4',  name: 'Neon Grid',          buyIn: 75,          description: 'A glowing synthwave arena where speed is key. Pulsing neon borders and quick bots.',                  difficulty: 'Beginner',    color: 'bg-cyan-500/10 border-cyan-500/30 text-cyan-400',     accentColor: '#06b6d4', borderAccent: '#0891b2', botsCount: 500, rewardMultiplier: 1.5 },
  { id: 'tier-5',  name: 'Iron District',     buyIn: 150,         description: 'Industrial zone with moderate competition and steady food flow. Iron walls glow faintly.',            difficulty: 'Beginner',    color: 'bg-cyan-500/10 border-cyan-500/30 text-cyan-400',     accentColor: '#22d3ee', borderAccent: '#06b6d4', botsCount: 500, rewardMultiplier: 1.8 },
  { id: 'tier-6',  name: 'Bronze Arena',       buyIn: 300,         description: 'The final beginner tier. Solid competition — prove yourself here before advancing to medium.',         difficulty: 'Beginner',    color: 'bg-teal-500/10 border-teal-500/30 text-teal-400',     accentColor: '#14b8a6', borderAccent: '#0d9488', botsCount: 500, rewardMultiplier: 2.0 },

  // ── MEDIUM (Tiers 7–12): 500c to 15,000c ──
  { id: 'tier-7',  name: 'Silver Strip',      buyIn: 500,         description: 'A polished medium-stakes corridor with balanced competition and reliable food spawns.',                 difficulty: 'Medium',      color: 'bg-amber-500/10 border-amber-500/30 text-amber-400',   accentColor: '#f59e0b', borderAccent: '#d97706', botsCount: 500, rewardMultiplier: 2.5 },
  { id: 'tier-8',  name: 'Jade Corridor',     buyIn: 1_000,       description: 'Lush and dangerous. Mid-tier hunters roam freely through the jade-colored passages.',                   difficulty: 'Medium',      color: 'bg-amber-500/10 border-amber-500/30 text-amber-400',   accentColor: '#fbbf24', borderAccent: '#f59e0b', botsCount: 500, rewardMultiplier: 3.0 },
  { id: 'tier-9',  name: 'Amber Crossing',    buyIn: 2_000,       description: 'A golden intersection where fortunes shift quickly. Watch for coordinated bot ambushes.',                 difficulty: 'Medium',      color: 'bg-amber-400/10 border-amber-400/30 text-amber-300',   accentColor: '#fcd34d', borderAccent: '#fbbf24', botsCount: 500, rewardMultiplier: 3.5 },
  { id: 'tier-10', name: 'Gold Quarter',      buyIn: 4_000,       description: 'Affluent territory with premium food density. Expect coordinated bot packs defending star chips.',        difficulty: 'Medium',      color: 'bg-orange-500/10 border-orange-500/30 text-orange-400', accentColor: '#f97316', borderAccent: '#ea580c', botsCount: 500, rewardMultiplier: 4.5 },
  { id: 'tier-11', name: 'Ruby Den',           buyIn: 7_500,       description: 'Deep red arena with aggressive predators and scarce food. Only the cunning survive here.',             difficulty: 'Medium',      color: 'bg-orange-500/10 border-orange-500/30 text-orange-400', accentColor: '#fb923c', borderAccent: '#f97316', botsCount: 500, rewardMultiplier: 5.5 },
  { id: 'tier-12', name: 'Sapphire Hall',     buyIn: 15_000,      description: 'Elegant but deadly. The gateway to high-stakes play — blue crystalline walls refract light.',             difficulty: 'Medium',      color: 'bg-rose-500/10 border-rose-500/30 text-rose-400',     accentColor: '#f43f5e', borderAccent: '#e11d48', botsCount: 500, rewardMultiplier: 7.0 },

  // ── HIGH STAKES (Tiers 13–18): 30,000c to 750,000c ──
  { id: 'tier-13', name: 'Viper Pit',          buyIn: 30_000,      description: 'The viper syndicate\'s den. Elite bot AI with predictive dodging starts here.',                         difficulty: 'High Stakes', color: 'bg-rose-500/10 border-rose-500/30 text-rose-400',     accentColor: '#fb7185', borderAccent: '#f43f5e', botsCount: 500, rewardMultiplier: 8.0 },
  { id: 'tier-14', name: 'Championship Hub',   buyIn: 50_000,      description: 'Championship qualifier grounds. Extraction commission is heavily contested by skilled bots.',              difficulty: 'High Stakes', color: 'bg-pink-500/10 border-pink-500/30 text-pink-400',     accentColor: '#ec4899', borderAccent: '#db2777', botsCount: 500, rewardMultiplier: 10.0 },
  { id: 'tier-15', name: 'Emerald Court',     buyIn: 100_000,     description: 'A hundred-thousand Arena Entry. Only serious operators enter this prestigious emerald arena.',               difficulty: 'High Stakes', color: 'bg-pink-500/10 border-pink-500/30 text-pink-400',     accentColor: '#f472b6', borderAccent: '#ec4899', botsCount: 500, rewardMultiplier: 12.0 },
  { id: 'tier-16', name: 'Diamond Nexus',      buyIn: 200_000,     description: 'Brilliant and ruthless. High-value star drops attract fierce competition from all sides.',               difficulty: 'High Stakes', color: 'bg-violet-500/10 border-violet-500/30 text-violet-400', accentColor: '#8b5cf6', borderAccent: '#7c3aed', botsCount: 500, rewardMultiplier: 15.0 },
  { id: 'tier-17', name: 'Apex Vault',         buyIn: 350_000,     description: 'Three hundred fifty thousand to enter. The apex of mid-tier competition — only veterans tread here.',      difficulty: 'High Stakes', color: 'bg-violet-500/10 border-violet-500/30 text-violet-400', accentColor: '#a78bfa', borderAccent: '#8b5cf6', botsCount: 500, rewardMultiplier: 18.0 },
  { id: 'tier-18', name: 'Obsidian Core',      buyIn: 750_000,     description: 'Dark and unforgiving obsidian arena. One wrong move costs hundreds of thousands — precision is key.',    difficulty: 'High Stakes', color: 'bg-purple-500/10 border-purple-500/30 text-purple-400', accentColor: '#a855f7', borderAccent: '#9333ea', botsCount: 500, rewardMultiplier: 22.0 },

  // ── EXTREME (Tiers 19–24): 1,500,000c to 40,000,000c ──
  { id: 'tier-19', name: 'Crimson Abyss',      buyIn: 1_500_000,   description: 'A bottomless crimson arena where only the strongest survive. Bots are relentless hunters.',             difficulty: 'Extreme',     color: 'bg-purple-500/10 border-purple-500/30 text-purple-400', accentColor: '#c084fc', borderAccent: '#a855f7', botsCount: 500, rewardMultiplier: 28.0 },
  { id: 'tier-20', name: 'Shadow Realm',       buyIn: 3_000_000,   description: 'Shrouded in darkness. Predators hunt by prediction — stay mobile or become prey.',                    difficulty: 'Extreme',     color: 'bg-red-500/10 border-red-500/30 text-red-400',       accentColor: '#ef4444', borderAccent: '#dc2626', botsCount: 500, rewardMultiplier: 32.0 },
  { id: 'tier-21', name: 'Void Station',       buyIn: 5_000_000,   description: 'An orbital arena floating in the void. Zero room for error at a five-million Arena Entry.',                  difficulty: 'Extreme',     color: 'bg-red-500/10 border-red-500/30 text-red-400',       accentColor: '#f87171', borderAccent: '#ef4444', botsCount: 500, rewardMultiplier: 38.0 },
  { id: 'tier-22', name: 'Phantom Reach',      buyIn: 10_000_000,  description: 'Ghost-like operators compete for massive chip pools. Bots use advanced flanking tactics.',             difficulty: 'Extreme',     color: 'bg-red-600/10 border-red-600/30 text-red-500',       accentColor: '#dc2626', borderAccent: '#b91c1c', botsCount: 500, rewardMultiplier: 45.0 },
  { id: 'tier-23', name: 'Inferno Gate',       buyIn: 20_000_000,  description: 'Twenty million at stake. The heat is unbearable — bots charge aggressively on sight.',                 difficulty: 'Extreme',     color: 'bg-rose-600/10 border-rose-600/30 text-rose-500',     accentColor: '#e11d48', borderAccent: '#be123c', botsCount: 500, rewardMultiplier: 52.0 },
  { id: 'tier-24', name: 'Tartarus Pit',       buyIn: 40_000_000,  description: 'The deepest pit before legendary territory. Forty million to enter — only the elite survive.',         difficulty: 'Extreme',     color: 'bg-rose-600/10 border-rose-600/30 text-rose-500',     accentColor: '#f43f5e', borderAccent: '#e11d48', botsCount: 500, rewardMultiplier: 60.0 },

  // ── LEGENDARY (Tiers 25–30): 75,000,000c to 1,000,000,000c ──
  { id: 'tier-25', name: 'NaagMoney Grand',         buyIn: 75_000_000,          description: 'The grand NaagMoney arena. Only the wealthiest operators dare challenge at this level.',                 difficulty: 'Legendary',   color: 'bg-amber-500/10 border-amber-500/30 text-amber-400',   accentColor: '#f59e0b', borderAccent: '#d97706', botsCount: 500, rewardMultiplier: 70.0 },
  { id: 'tier-26', name: 'Omega Station',       buyIn: 150_000_000,         description: 'A hundred fifty million to enter. The stakes defy comprehension — every second is worth thousands.',    difficulty: 'Legendary',   color: 'bg-orange-500/10 border-orange-500/30 text-orange-400', accentColor: '#f97316', borderAccent: '#ea580c', botsCount: 500, rewardMultiplier: 80.0 },
  { id: 'tier-27', name: 'Singularity Core',    buyIn: 300_000_000,         description: 'A gravitational singularity arena. Three hundred million at stake — nothing escapes its pull.',         difficulty: 'Legendary',   color: 'bg-red-500/10 border-red-500/30 text-red-400',       accentColor: '#ef4444', borderAccent: '#dc2626', botsCount: 500, rewardMultiplier: 90.0 },
  { id: 'tier-28', name: 'Eternity Vault',      buyIn: 500_000_000,         description: 'Time stands still in this vault. Five hundred million at play — patience or aggression?',             difficulty: 'Legendary',   color: 'bg-rose-600/10 border-rose-600/30 text-rose-500',   accentColor: '#e11d48', borderAccent: '#be123c', botsCount: 500, rewardMultiplier: 100.0 },
  { id: 'tier-29', name: 'Abyssal Throne',      buyIn: 750_000_000,         description: 'The throne of the abyss. Seven hundred fifty million to challenge the king of the arena.',          difficulty: 'Legendary',   color: 'bg-yellow-500/10 border-yellow-500/30 text-yellow-400', accentColor: '#eab308', borderAccent: '#ca8a04', botsCount: 500, rewardMultiplier: 120.0 },
  { id: 'tier-30', name: 'The Singularity',     buyIn: 1_000_000_000,       description: 'The ultimate arena. One billion chips. Mythical territory where fortunes are made and destroyed in an instant.', difficulty: 'Legendary', color: 'bg-yellow-400/10 border-yellow-400/30 text-yellow-300', accentColor: '#facc15', borderAccent: '#eab308', botsCount: 500, rewardMultiplier: 150.0 },
];

// ── 3 PRACTICE TIERS (all FREE, 0 XP) ──
// botsCount = 999 to match the real per-arena botMix sums in snake/config.ts
// (offline population is adaptive: device heuristic scales the mix down to
// 350/600 on phones/weak hardware — see resolveOfflineBotTarget).

export const PRACTICE_TIERS: ArenaTier[] = [
  {
    id: 'practice-easy',
    name: 'Easy Practice Arena',
    buyIn: 0,
    // (botsCount 999 = the ARENA_EASY botMix sum — displayed, not spawned here)
    description: 'A relaxed learning zone. Slow speeds, simple AI behavior, and forgiving competition.',
    difficulty: 'Beginner',
    color: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400',
    accentColor: '#10b981',
    borderAccent: '#059669',
    botsCount: 500,
    rewardMultiplier: 0.0,
    isPractice: true,
  },
  {
    id: 'practice-medium',
    name: 'Medium Practice Arena',
    buyIn: 0,
    description: 'Standard speed and balanced bot behavior. Moderate competition for warming up.',
    difficulty: 'Medium',
    color: 'bg-cyan-500/10 border-cyan-500/30 text-cyan-400',
    accentColor: '#06b6d4',
    borderAccent: '#0891b2',
    botsCount: 500,
    rewardMultiplier: 0.0,
    isPractice: true,
  },
  {
    id: 'practice-hard',
    name: 'Hard Practice Arena',
    buyIn: 0,
    description: 'Aggressive bot hunters. Dynamic speed, tight maneuvers, and heavy competition.',
    difficulty: 'Hard',
    color: 'bg-rose-500/10 border-rose-500/30 text-rose-400',
    accentColor: '#f43f5e',
    borderAccent: '#e11d48',
    botsCount: 500,
    rewardMultiplier: 0.0,
    isPractice: true,
  },
];

export const ALL_ARENAS: ArenaTier[] = [...ARENA_TIERS, ...PRACTICE_TIERS];

/** Strip the regional room suffix from an arena id: "tier-1:SA" -> "tier-1".
 *  Regional rooms are keyed "<tierId>:<REGION>" on the game server; the bare
 *  id always refers to the shared tier metadata (name, buyIn, bots, ...). */
function baseArenaIdOf(id: string): string {
  return id.includes(':') ? id.split(':')[0] : id;
}

export function getArenaById(id: string): ArenaTier | undefined {
  // Regional-suffix tolerant: "tier-1:NA" resolves to the tier-1 arena so UI
  // and APIs can pass regional room ids straight through without stripping.
  const base = baseArenaIdOf(id);
  return ALL_ARENAS.find((a) => a.id === base);
}

// ----------------------------------------------------------------------------
// Cosmetics
// ----------------------------------------------------------------------------
type CosmeticType = 'skin';
export type SkinPattern =
  | 'rainbow'
  | 'neon'
  | 'glow'
  | 'metallic'
  | 'pulse'
  | 'camo'
  | 'cyber'
  // 2026-09-12 premium restock — data-driven demo registry
  // (skins-demo.trackreels.workers.dev /api/skins, 12 concepts)
  | 'cracks'
  | 'facets'
  | 'circuit'
  | 'starfield'
  | 'sheen'
  | 'mottle'
  | 'rgbSplit'
  | 'interference'
  | 'edgeLight'
  | 'spots'
  | 'arcs'
  | 'ermine'
  | 'rings'
  | 'waves'
  | 'runes'
  | 'chevron'
  | 'scales'
  | 'bolt'
  // 2026-09-12 Set 3 — unique themed skins (same demo pipeline)
  | 'sirenStrobe'
  | 'chromaSpots'
  | 'honeycomb'
  | 'ladybug'
  | 'candyStripe'
  | 'melonFlesh'
  | 'bandage'
  | 'discoTiles'
  | 'hazard'
  | 'aurora'
  | 'sushiRoll'
  // 2026-09-14 Set 4 — 12 new premium skins, each with a new pattern renderer.
  | 'fireFlicker'
  | 'currentRings'
  | 'blackHole'
  | 'coronaRays'
  | 'hexGrid'
  | 'glyphRain'
  | 'helixCoil'
  | 'quantumDots'
  | 'barkRings'
  | 'crystalShards'
  | 'coralBranches'
  | 'emberVeins'
  // 2026-09-14 Set 5 — 12 concept-themed premium skins (police, ambulance, etc.).
  | 'lightbar'
  | 'medicCross'
  | 'fireHose'
  | 'biohazard'
  | 'lightningField'
  | 'teslaArcs'
  | 'lavaBlobs'
  | 'gemVein'
  | 'rivetPlate'
  | 'sandSwirl'
  | 'iceCliff'
  // Set 6 (2026-09-14): 4 new vehicle-themed premium skins
  | 'racingStripe'
  | 'portholes'
  | 'rotorBlades'
  | 'tankTreads';

export interface Skin {
  id: string;
  name: string;
  cost: number;
  type: CosmeticType;
  color: string;
  secondaryColor?: string;
  description: string;
  emoji?: string;
  pattern?: SkinPattern;
  /** Explicit rarity override. When omitted, rarity is derived from cost —
   *  which made every premium skin cost>1000 'legendary' and silently armed
   *  the legendary particle emitter (2026-09-05 online crash/lag). Set this
   *  field deliberately on any skin that must NOT auto-legendary. */
  rarity?: 'common' | 'rare' | 'epic' | 'legendary';
}

/**
 * LEGACY premium stock — REMOVED from the shop 2026-09-12 (user decision:
 * "remove all the skin only from premium skin inside shop and lab", replaced
 * by the 12-skin demo registry). Still registered/rendered so anyone who
 * already bought one keeps it equipped and working; not purchasable anymore.
 */
export const LEGACY_PREMIUM_COSMETICS: Skin[] = [
  // ----- Character-face skins — REMOVED 2026-09-14 (Task remove-cf-skins):
  // all 19 character-face skins (skin-cf-panda … skin-cf-pumpkin) and their
  // drawing code (character-faces.ts) were deleted. The array is intentionally
  // empty — kept as a stable export so legacy aliases / references elsewhere
  // don't break, but no character-face skins are registered anymore.
];


// ---------------------------------------------------------------------------
// PREMIUM SHOP STOCK (2026-09-12 restock) — the 12-skin JSON-defined demo
// registry (https://skins-demo.trackreels.workers.dev, GET /api/skins).
// Each skin is a small JSON definition (palette / pattern / glow / trail /
// death effect) rendered by ONE code path — the per-pattern atlas renderers
// in src/lib/snake/atlas.ts. Original registry snapshot:
// docs/skins-demo-registry.json. Trail/death flourishes map onto the existing
// hardened legendary emitter (240-particle cap) via rarity — no new particle
// systems (2026-09-05 crash hardening stays intact).
// ---------------------------------------------------------------------------
export const ALL_COSMETICS: Skin[] = [
  { id: 'skin-molten-core', name: 'Molten Core', cost: 2800, type: 'skin', color: '#2a1108', secondaryColor: '#ff5a12', description: 'Cracked basalt shell with lava running underneath. The cracks pulse as the snake moves.', emoji: '🌋', pattern: 'cracks', rarity: 'legendary' },
  { id: 'skin-deep-freeze', name: 'Deep Freeze', cost: 900, type: 'skin', color: '#4aa3d6', secondaryColor: '#eaf9ff', description: 'Glacial armor plating. Faceted ice that catches the light with every turn.', emoji: '❄️', pattern: 'facets', rarity: 'epic' },
  { id: 'skin-circuit-breaker', name: 'Circuit Breaker', cost: 1200, type: 'skin', color: '#161f26', secondaryColor: '#22ffd0', description: 'Live circuitry under smoked glass. Data pulses race down the spine.', emoji: '⚡', pattern: 'circuit', rarity: 'epic' },
  { id: 'skin-galaxy-drift', name: 'Galaxy Drift', cost: 3200, type: 'skin', color: '#150d34', secondaryColor: '#7a4cff', description: 'A pocket nebula in motion. Starfields and violet drift on deep space.', emoji: '🌌', pattern: 'starfield', rarity: 'legendary' },
  { id: 'skin-gold-foil', name: 'Gold Foil', cost: 1400, type: 'skin', color: '#f0c24a', secondaryColor: '#fff0b8', description: 'Beaten gold leaf, polished to a mirror sheen. Pure flex, zero subtlety.', emoji: '🪙', pattern: 'sheen', rarity: 'epic' },
  { id: 'skin-venom-drip', name: 'Venom Drip', cost: 1000, type: 'skin', color: '#8fd41a', secondaryColor: '#d8ff3c', description: 'Toxic mottling that looks one strike away from dripping. Handle with gloves.', emoji: '🧪', pattern: 'mottle', rarity: 'epic' },
  { id: 'skin-glitch', name: 'Glitch', cost: 2600, type: 'skin', color: '#1c2029', secondaryColor: '#e8ecf2', description: 'Reality rendering error. RGB split, dropped frames, unmistakable at any rank.', emoji: '📺', pattern: 'rgbSplit', rarity: 'legendary' },
  { id: 'skin-holo-prism', name: 'Holo Prism', cost: 3600, type: 'skin', color: '#bcd0f5', secondaryColor: '#ffffff', description: 'Interference bands from a reality prism. Iridescent, otherworldly, pristine.', emoji: '💎', pattern: 'interference', rarity: 'legendary' },
  { id: 'skin-obsidian', name: 'Obsidian', cost: 1300, type: 'skin', color: '#0a0710', secondaryColor: '#a24dff', description: 'Volcanic glass with a violet edge light. Swallows the arena around it.', emoji: '🖤', pattern: 'edgeLight', rarity: 'epic' },
  { id: 'skin-coral-reef', name: 'Coral Reef', cost: 900, type: 'skin', color: '#f2765a', secondaryColor: '#ff9e7a', description: 'Warm reef polka with bubble highlights. Friendliest thing in the arena.', emoji: '🐚', pattern: 'spots', rarity: 'epic' },
  { id: 'skin-plasma-arc', name: 'Plasma Arc', cost: 3000, type: 'skin', color: '#123a6b', secondaryColor: '#7fd4ff', description: 'Contained lightning between frost-blue plates. Hums at 50,000 volts.', emoji: '🌩️', pattern: 'arcs', rarity: 'legendary' },
  { id: 'skin-royal-serpent', name: 'Royal Serpent', cost: 4000, type: 'skin', color: '#efe0bd', secondaryColor: '#d8c391', description: 'Ermine-trimmed regalia for the top of the food chain. Worn by coronation only.', emoji: '👑', pattern: 'ermine', rarity: 'legendary' },
  // ── Set 2 (2026-09-12): 12 original skins — same registry format as Set 1,
  // rendered by the demo pipeline (live card sim + in-game world renderer).
  { id: 'skin-solar-eclipse', name: 'Solar Eclipse', cost: 4000, type: 'skin', color: '#171310', secondaryColor: '#ffb23d', description: 'Black glass banded by a burning corona. Its death is a solar flare.', emoji: '🌑', pattern: 'rings', rarity: 'legendary' },
  { id: 'skin-abyssal-leviathan', name: 'Abyssal Leviathan', cost: 3600, type: 'skin', color: '#071a2e', secondaryColor: '#2ec5ff', description: 'A deep-sea colossus in blue-black armor; its side-waves glow like plankton.', emoji: '🐋', pattern: 'waves', rarity: 'legendary' },
  { id: 'skin-chrono-warden', name: 'Chrono Warden', cost: 3400, type: 'skin', color: '#2e1f0a', secondaryColor: '#e8b04b', description: 'Bronze armor inscribed with glowing time-runes. Wears seconds like jewelry.', emoji: '⏳', pattern: 'runes', rarity: 'legendary' },
  { id: 'skin-neon-ronin', name: 'Neon Ronin', cost: 3200, type: 'skin', color: '#0b0812', secondaryColor: '#ff2d95', description: 'Blade-black steel with hot pink chevrons and a drawn aura-circle.', emoji: '🗡️', pattern: 'chevron', rarity: 'legendary' },
  { id: 'skin-blight-sovereign', name: 'Blight Sovereign', cost: 3000, type: 'skin', color: '#131a06', secondaryColor: '#a3e635', description: 'Royal rot: velvet black-green armor crowned with luminous spores.', emoji: '🍄', pattern: 'mottle', rarity: 'legendary' },
  { id: 'skin-frostfang-alpha', name: 'Frostfang Alpha', cost: 2800, type: 'skin', color: '#0c2036', secondaryColor: '#7fd4ff', description: 'Arctic predator plated in ice scales; its wake rattles like lake ice.', emoji: '🐺', pattern: 'scales', rarity: 'legendary' },
  { id: 'skin-acid-surge', name: 'Acid Surge', cost: 1400, type: 'skin', color: '#1a2e05', secondaryColor: '#bef264', description: 'Venom-lime lightning snaps along the hull and leaks charged mist.', emoji: '☣️', pattern: 'bolt', rarity: 'epic' },
  { id: 'skin-midnight-vanguard', name: 'Midnight Vanguard', cost: 1300, type: 'skin', color: '#0f1626', secondaryColor: '#e2e8f0', description: 'Night-ops navy with a single silver edge light. Silent by design.', emoji: '🛡️', pattern: 'edgeLight', rarity: 'epic' },
  { id: 'skin-rose-quartz', name: 'Rose Quartz', cost: 1200, type: 'skin', color: '#6b1f3c', secondaryColor: '#ff9ebb', description: 'Polished crystal in rose pink; petals come loose as it swims.', emoji: '💗', pattern: 'facets', rarity: 'epic' },
  { id: 'skin-venom-bloom', name: 'Venom Bloom', cost: 1100, type: 'skin', color: '#2e1065', secondaryColor: '#c084fc', description: 'A poisonous flower: violet armor, toxin polka, sweet killing perfume.', emoji: '🥀', pattern: 'spots', rarity: 'epic' },
  { id: 'skin-sakura-drift', name: 'Sakura Drift', cost: 1000, type: 'skin', color: '#a85c78', secondaryColor: '#ffd9e6', description: 'Pale spring pink with soft wave bands; petals storm loose on every turn.', emoji: '🌸', pattern: 'waves', rarity: 'epic' },
  { id: 'skin-dune-stalker', name: 'Dune Stalker', cost: 900, type: 'skin', color: '#4f3617', secondaryColor: '#dbb877', description: 'Sun-bleached sand armor with darker spots; sheds dust with every glide.', emoji: '🏜️', pattern: 'spots', rarity: 'epic' },
  // ── Set 3 (2026-09-12): 12 unique themed skins — police cruiser, color-
  // cycling chameleon, bee, ladybug, candy cane, watermelon, mummy, mirror
  // ball, camo, hazard tape, aurora, sushi. Same demo pipeline as Sets 1-2.
  { id: 'skin-swat-cruiser', name: 'S.W.A.T. Cruiser', cost: 2600, type: 'skin', color: '#181c22', secondaryColor: '#ff3b3b', description: 'Black-and-white pursuit livery with a red/blue lightbar strobing down the spine.', emoji: '🚓', pattern: 'sirenStrobe', rarity: 'legendary' },
  { id: 'skin-chroma-chameleon', name: 'Chroma Chameleon', cost: 4200, type: 'skin', color: '#38b000', secondaryColor: '#9ef01a', description: 'Its skin never decides: the whole body slowly cycles the entire color wheel.', emoji: '🦎', pattern: 'chromaSpots', rarity: 'legendary' },
  { id: 'skin-buzz-bomber', name: 'Buzz Bomber', cost: 1400, type: 'skin', color: '#17110a', secondaryColor: '#ffc93c', description: 'Hazard-yellow bee bands with a gold honeycomb, leaking sticky honey drips.', emoji: '🐝', pattern: 'honeycomb', rarity: 'epic' },
  { id: 'skin-lady-luck', name: 'Lady Luck', cost: 1200, type: 'skin', color: '#5c1620', secondaryColor: '#ff6b6b', description: 'Lucky ladybug shell: glossy red wings, split spine, and fortune-black dots.', emoji: '🐞', pattern: 'ladybug', rarity: 'epic' },
  { id: 'skin-candy-cane', name: 'Candy Cane', cost: 1000, type: 'skin', color: '#c02626', secondaryColor: '#ffffff', description: 'Hard candy shell with slanted peppermint bands and a sweet sugar sprinkle trail.', emoji: '🍬', pattern: 'candyStripe', rarity: 'epic' },
  { id: 'skin-melon-mash', name: 'Melon Mash', cost: 900, type: 'skin', color: '#a61e4d', secondaryColor: '#ff6b6b', description: 'A watermelon slice gliding through the lobby — seeds, rind and all.', emoji: '🍉', pattern: 'melonFlesh', rarity: 'epic' },
  { id: 'skin-royal-mummy', name: 'Royal Mummy', cost: 2400, type: 'skin', color: '#2e2a22', secondaryColor: '#e8e0d0', description: 'Tomb linens wrapped tight around old royalty, with a cursed gold amulet glint.', emoji: '⚰️', pattern: 'bandage', rarity: 'legendary' },
  { id: 'skin-disco-inferno', name: 'Disco Inferno', cost: 3400, type: 'skin', color: '#4a4a60', secondaryColor: '#f8f8ff', description: 'A living mirror ball: silver facets flash roaming colored spotlights. Shatters accordingly.', emoji: '🕺', pattern: 'discoTiles', rarity: 'legendary' },
  { id: 'skin-jungle-phantom', name: 'Jungle Phantom', cost: 1300, type: 'skin', color: '#232b12', secondaryColor: '#8a9a5b', description: 'Woodland camo printed on a ghost-quiet hull. You will not hear it coming.', emoji: '🎖️', pattern: 'camo', rarity: 'epic' },
  { id: 'skin-hazard-zone', name: 'Hazard Zone', cost: 1100, type: 'skin', color: '#151515', secondaryColor: '#ffb020', description: 'Industrial warning tape brought to life — black/amber bands and leaking machine oil.', emoji: '⚠️', pattern: 'hazard', rarity: 'epic' },
  { id: 'skin-aurora-veil', name: 'Aurora Veil', cost: 3800, type: 'skin', color: '#081426', secondaryColor: '#5fe3b8', description: 'Night-sky glass under northern lights — three luminous curtains flow down its back.', emoji: '🌠', pattern: 'aurora', rarity: 'legendary' },
  { id: 'skin-sushi-roll', name: 'Sushi Roll', cost: 800, type: 'skin', color: '#d8ceb4', secondaryColor: '#ff7f50', description: 'A giant maki roll on the move — nori rim, pressed rice, salmon heart. Wasabi optional.', emoji: '🍣', pattern: 'sushiRoll', rarity: 'epic' },
  // ── Set 4 (2026-09-14): 12 new Legendary premium skins — each with a
  // brand-new pattern renderer (see demo-renderer.ts Set 4 block). ──
  { id: 'skin-inferno-wraith', name: 'Inferno Wraith', cost: 3800, type: 'skin', color: '#3d0f02', secondaryColor: '#ff8c1a', description: 'Vertical flame tongues lick up the body — a serpent made of living fire that flickers with every turn.', emoji: '🔥', pattern: 'fireFlicker', rarity: 'legendary' },
  { id: 'skin-tidal-depths', name: 'Tidal Depths', cost: 3000, type: 'skin', color: '#082f49', secondaryColor: '#0ea5e9', description: 'Concentric water ripples expand outward from the spine — a deep-sea serpent carrying the ocean current on its back.', emoji: '🌊', pattern: 'currentRings', rarity: 'legendary' },
  { id: 'skin-void-halo', name: 'Void Halo', cost: 4400, type: 'skin', color: '#1e1b4b', secondaryColor: '#a855f7', description: 'A dark accretion disc swirls around a black-hole core — orbiting violet stars circle a gravitational well in serpent form.', emoji: '🕳️', pattern: 'blackHole', rarity: 'legendary' },
  { id: 'skin-solar-flare', name: 'Solar Flare', cost: 3600, type: 'skin', color: '#7c2d12', secondaryColor: '#fdba74', description: 'Radiating light spokes pulse outward from the spine — a captured solar prominence, a serpent of raw stellar fire.', emoji: '☀️', pattern: 'coronaRays', rarity: 'legendary' },
  { id: 'skin-hex-matrix', name: 'Hex Matrix', cost: 2800, type: 'skin', color: '#052e16', secondaryColor: '#22c55e', description: 'A tessellated hexagon mesh where random cells light up green — digital rain encoded into the body of a serpent.', emoji: '⬡', pattern: 'hexGrid', rarity: 'legendary' },
  { id: 'skin-code-stream', name: 'Code Stream', cost: 3000, type: 'skin', color: '#451a03', secondaryColor: '#fcd34d', description: 'Falling code glyphs cascade down every segment — a retro amber terminal compiled into serpent form, dripping with executable intent.', emoji: '💻', pattern: 'glyphRain', rarity: 'legendary' },
  { id: 'skin-plasma-coil', name: 'Plasma Coil', cost: 4200, type: 'skin', color: '#1e1b4b', secondaryColor: '#a855f7', description: 'A double-helix of two glowing strands spirals around the body — living plasma DNA, the serpent of bifurcated energy.', emoji: '🧬', pattern: 'helixCoil', rarity: 'legendary' },
  { id: 'skin-quantum-foam', name: 'Quantum Foam', cost: 2600, type: 'skin', color: '#1e1b4b', secondaryColor: '#818cf8', description: 'Tiny probability dots flicker in and out of existence across the body — a serpent of uncertainty, observed only in motion.', emoji: '⚛️', pattern: 'quantumDots', rarity: 'legendary' },
  { id: 'skin-mosswood-ancient', name: 'Mosswood Ancient', cost: 2400, type: 'skin', color: '#422006', secondaryColor: '#a16207', description: 'Concentric tree-ring growth rings run perpendicular to the spine — a serpent carved from ancient heartwood, slow and rooted.', emoji: '🌳', pattern: 'barkRings', rarity: 'legendary' },
  { id: 'skin-crystal-bloom', name: 'Crystal Bloom', cost: 3200, type: 'skin', color: '#064e3b', secondaryColor: '#34d399', description: 'Jagged crystalline facets grow outward from the spine, refracting light into prismatic flashes — a serpent of living gemstone.', emoji: '💎', pattern: 'crystalShards', rarity: 'legendary' },
  { id: 'skin-coral-cathedral', name: 'Coral Cathedral', cost: 2800, type: 'skin', color: '#450a0a', secondaryColor: '#f87171', description: 'Branching coral structures grow along the body with bioluminescent tips that pulse — a reef given predatory motion.', emoji: '🪸', pattern: 'coralBranches', rarity: 'legendary' },
  { id: 'skin-ashen-wraith', name: 'Ashen Wraith', cost: 3400, type: 'skin', color: '#1c1917', secondaryColor: '#f59e0b', description: 'Glowing molten veins branch beneath a charred surface — ash falls from a body that should have burned out long ago.', emoji: '🌋', pattern: 'emberVeins', rarity: 'legendary' },
  // ── Set 5 (2026-09-14): 12 concept-themed Legendary premium skins —
  // each embodies a real-world thing (police, ambulance, fire truck, etc.). ──
  { id: 'skin-police-cruiser', name: 'Police Cruiser', cost: 2600, type: 'skin', color: '#0f172a', secondaryColor: '#3b82f6', description: 'A serpent with a police lightbar — alternating red and blue strobe blocks flash down the spine. Pull over and extract.', emoji: '🚓', pattern: 'lightbar', rarity: 'legendary' },
  { id: 'skin-ambulance-rescue', name: 'Ambulance Rescue', cost: 2400, type: 'skin', color: '#f1f5f9', secondaryColor: '#dc2626', description: 'White body with red cross markings — a medic serpent rushing to extract the wounded. The plus signs pulse with urgency.', emoji: '🚑', pattern: 'medicCross', rarity: 'legendary' },
  { id: 'skin-fire-engine', name: 'Fire Engine', cost: 2800, type: 'skin', color: '#7f1d1d', secondaryColor: '#dc2626', description: 'Red fire truck with yellow-and-white checkered caution stripe — water hose trail leaves wet puddles behind.', emoji: '🚒', pattern: 'fireHose', rarity: 'legendary' },
  { id: 'skin-toxic-barrel', name: 'Toxic Barrel', cost: 2200, type: 'skin', color: '#422006', secondaryColor: '#84cc16', description: 'Yellow hazmat barrel with biohazard trefoil symbols — toxic green drips leak from every joint. Handle with extreme caution.', emoji: '☣️', pattern: 'biohazard', rarity: 'legendary' },
  { id: 'skin-lightning-storm', name: 'Lightning Storm', cost: 3200, type: 'skin', color: '#0f172a', secondaryColor: '#7dd3fc', description: 'Dark storm clouds with lightning bolts arcing across the body — a serpent of pure atmospheric fury, charged and crackling.', emoji: '⛈️', pattern: 'lightningField', rarity: 'legendary' },
  { id: 'skin-tesla-coil', name: 'Tesla Coil', cost: 3400, type: 'skin', color: '#451a03', secondaryColor: '#06b6d4', description: 'Copper coils with arcing electricity between them — a serpent of raw voltage, humming at 50,000 volts and ready to discharge.', emoji: '⚡', pattern: 'teslaArcs', rarity: 'legendary' },
  { id: 'skin-lava-lamp', name: 'Lava Lamp', cost: 2000, type: 'skin', color: '#1a0a00', secondaryColor: '#ff6b00', description: 'Retro 70s lava lamp — wax blobs rise and fall in a glass body, glowing orange and red in perpetual thermal motion.', emoji: '🏮', pattern: 'lavaBlobs', rarity: 'legendary' },
  { id: 'skin-diamond-mine', name: 'Diamond Mine', cost: 3000, type: 'skin', color: '#164e63', secondaryColor: '#67e8f9', description: 'Dark rock with embedded diamonds sparkling — a serpent carved from a gemstone vein, cold and valuable beyond measure.', emoji: '💎', pattern: 'gemVein', rarity: 'legendary' },
  { id: 'skin-battleship', name: 'Battleship', cost: 2600, type: 'skin', color: '#1e293b', secondaryColor: '#64748b', description: 'Naval gray hull with rivets and steel plating — a serpent of military steel, built to dominate every arena on the open sea.', emoji: '🚢', pattern: 'rivetPlate', rarity: 'legendary' },
  { id: 'skin-sandstorm', name: 'Sandstorm', cost: 2000, type: 'skin', color: '#92400e', secondaryColor: '#d4a373', description: 'Swirling tan and orange sand across the body — a desert given predatory motion, blinding and relentless in its advance.', emoji: '🌪️', pattern: 'sandSwirl', rarity: 'legendary' },
  { id: 'skin-glacier', name: 'Glacier', cost: 2400, type: 'skin', color: '#0c4a6e', secondaryColor: '#7dd3fc', description: 'Blue ice cliff with deep cracks and frost sparkles — a serpent of ancient ice, cold to the core and slow to melt.', emoji: '🧊', pattern: 'iceCliff', rarity: 'legendary' },
  // ── Set 6 (2026-09-14): 4 new vehicle-themed Legendary premium skins ──
  { id: 'skin-race-car', name: 'Race Car', cost: 2600, type: 'skin', color: '#991b1b', secondaryColor: '#ffffff', description: 'Racing red body with twin white racing stripes down the spine — a serpent built for the fast lane, pole to checkered flag.', emoji: '🏎️', pattern: 'racingStripe', rarity: 'legendary' },
  { id: 'skin-submarine', name: 'Submarine', cost: 2400, type: 'skin', color: '#a16207', secondaryColor: '#fde047', description: 'Yellow submarine hull with circular portholes glowing warm — a serpent of the deep, running silent and running deep.', emoji: '🚤', pattern: 'portholes', rarity: 'legendary' },
  { id: 'skin-helicopter', name: 'Helicopter', cost: 2800, type: 'skin', color: '#166534', secondaryColor: '#84cc16', description: 'Military green body with spinning rotor blades on top — a serpent that owns the airspace, rotor wash trailing behind.', emoji: '🚁', pattern: 'rotorBlades', rarity: 'legendary' },
  { id: 'skin-tank', name: 'Tank', cost: 3000, type: 'skin', color: '#365314', secondaryColor: '#84cc16', description: 'Olive drab armor plating with tread marks rolling along the body — a serpent of heavy armor, slow and unstoppable.', emoji: '🛡️', pattern: 'tankTreads', rarity: 'legendary' },
];

export function getCosmeticById(id: string): Skin | undefined {
  return (
    ALL_COSMETICS.find((c) => c.id === id) ??
    LEGACY_PREMIUM_COSMETICS.find((c) => c.id === id) ??
    PASS_FREE_COSMETICS.find((c) => c.id === id) ??
    PASS_ELITE_COSMETICS.find((c) => c.id === id)
  );
}

// ----------------------------------------------------------------------------
// NOTE: Physics constants (speed, turn rate, collision, boost, etc.) are now in
// src/lib/snake/config.ts as DEFAULT_SNAKE_CONFIG. The values below are only
// the ones still referenced by non-engine code.

// ----------------------------------------------------------------------------
// (FoodOrbSize/FoodOrbConfig removed — dead code after FOOD_ORB consts deletion)
// (FOOD_DENSITY_TARGET/FOOD_VISIBLE_RADIUS/FOOD_DESPAWN_RADIUS removed — dead
// code, never referenced; live food tuning lives in the engine + server)

// ----------------------------------------------------------------------------
// Dynamic Map Scaling (Online Mode)
// ----------------------------------------------------------------------------
// Legacy pre-Task 38 backstop (1000). The LIVE online arena population cap is
// ONLINE_ARENA_PLAYER_CAP = 500 in src/lib/snake/config.ts (alive real players
// + bots combined). Retained only for legacy reference — not used by the lobby.
const MAX_ARENA_PLAYERS = 1000;

// ----------------------------------------------------------------------------
// Bot Constants
// ----------------------------------------------------------------------------

// ----------------------------------------------------------------------------
// Daily rewards (7-day cycle, repeats) — original: [10,20,50,100,250,500,1000]
// ----------------------------------------------------------------------------
export const DAILY_REWARDS = [10, 20, 50, 100, 250, 500, 1000];

// (Real-money CHIP PACK store retired 2026-09 — catalog, routes, schema and
// UI removed. Chips-ads (watch-ad-for-chips, 12/day cap) also retired — only
// the pre-join ad gate remains. Chips are earned through gameplay only.)

// ── Pre-join ad gate (online arenas) ────────────────────────────────────────
// HARD RULE: ads exist at exactly ONE surface — the pre-join gate. They are
// never shown mid-gameplay (window expiry never interrupts a live match; the
// gate is only evaluated at join time). One watched ad unlocks a 10-minute
// window with unlimited arena joins; every join still pays its own buyIn.
export const JOIN_AD_WINDOW_MS = 10 * 60 * 1000;
// Virtual Tickets grant completely free entry (no buyIn, no ad) to this arena:
export const JADE_CORRIDOR_TIER_ID = 'tier-8'; // "Jade Corridor", 1,000-chip buyIn

// Hourly micro-claims
export const HOURLY_REWARD_MIN = 10;
export const HOURLY_REWARD_MAX = 150;

// Streak milestones
export const STREAK_MILESTONES: Record<number, { reward: number; title: string; emoji: string }> = {
  30:  { reward: 5_000, title: 'Iron Veteran', emoji: '🛡️' },
  60:  { reward: 15_000, title: 'Steel Sentinel', emoji: '⚔️' },
 90:  { reward: 50_000, title: 'Diamond Immortal', emoji: '👑' },
};

// Streak freeze
export const STREAK_FREEZE_COST = 500; // chips to buy one freeze
export const STREAK_FREEZE_MAX = 3; // max freezes a player can hold

// Referral
export const REFERRAL_REWARD = 2_500; // chips both players get when referred player completes 5 matches
export const REFERRAL_MATCH_THRESHOLD = 5; // matches the referred player must play

// Email verification
export const REGISTERED_STARTER_CHIPS = 150; // chips given on registration (before email verification)
export const EMAIL_VERIFY_BONUS = 850; // bonus chips after email verification (total = 1000)
export const REGISTERED_TOTAL_CHIPS = REGISTERED_STARTER_CHIPS + EMAIL_VERIFY_BONUS; // 1000

// Seasonal bonus days (UTC date strings → multiplier)
// In production, this would come from admin/game-config DB. Hardcoded for now.
// NOTE: keys carry a placeholder year (2026). Consumers MUST go through
// seasonalBonusFor() below, which matches the same holiday in ANY year —
// otherwise every bonus silently dies on Jan 1, 2027.
export const SEASONAL_BONUS_DAYS: Record<string, { multiplier: number; label: string }> = {
  '2026-01-01': { multiplier: 2, label: '🎆 New Year Double Rewards!' },
  '2026-01-26': { multiplier: 2, label: '🇮🇳 Republic Day 2× Bonus!' },
  '2026-02-14': { multiplier: 1.5, label: '💝 Valentine\'s 1.5× Love Bonus!' },
  '2026-08-15': { multiplier: 2, label: '🇮🇳 Independence Day 2× Bonus!' },
  '2026-10-02': { multiplier: 2, label: '🇮🇳 Gandhi Jayanti 2× Bonus!' },
  '2026-12-25': { multiplier: 2, label: '🎄 Christmas 2× Rewards!' },
};

// ── Year-proof helpers (Jan-1 automation fix — never hardcode a year again) ──

// The championship year follows the IST calendar (the player base's timezone),
// exactly like the wallet rollover (lib/year-rollover.ts currentIstYear).
// Compute per request — never cache at module scope (a long-running server
// would otherwise freeze the year it booted in).
export function championshipYear(now = Date.now()): number {
  return new Date(now + 5.5 * 60 * 60 * 1000).getUTCFullYear();
}

// Normalized 'MM-DD' view of SEASONAL_BONUS_DAYS so the same holiday repeats
// every year (2027 New Year bonus keeps working without code edits).
const SEASONAL_BONUS_BY_MONTH_DAY: Record<string, { multiplier: number; label: string }> =
  Object.fromEntries(
    Object.entries(SEASONAL_BONUS_DAYS).map(([iso, v]) => [iso.slice(5), v]),
  );

/** Year-agnostic seasonal bonus lookup. Pass a full ISO date ('YYYY-MM-DD'). */
export function seasonalBonusFor(isoDate: string): { multiplier: number; label: string } | null {
  return SEASONAL_BONUS_DAYS[isoDate] ?? SEASONAL_BONUS_BY_MONTH_DAY[isoDate.slice(5)] ?? null;
}

// Prize titles embed a placeholder year ('👑 2026 WORLD NAAGMONEY CHAMPION').
// Every code path that shows a title to a player must pass it through this
// helper so the displayed year always matches the real championship year.
export function yearizePrizeTitle(title: string, year: number): string {
  return title.replace(/2026/g, String(year));
}

// Level-based reward multiplier (same tiers as challenges)
export function levelRewardMultiplier(level: number): number {
  if (level <= 5) return 1.0;
  if (level <= 15) return 1.5;
  if (level <= 30) return 2.5;
  return 4.0;
}

// Promo codes
export const PROMO_CODES: Record<string, number> = {
  VENOM: 500,
  CHAMPION: 1000,
};

// ----------------------------------------------------------------------------
// Levels / XP — xpForLevel and levelFromXp are inverse functions.
// Level 1 requires 0 XP. Level N requires (N-1)*200 XP.
// ----------------------------------------------------------------------------
export function xpForLevel(level: number): number {
  return (level - 1) * 200;
}
export function levelFromXp(xp: number): number {
  return Math.max(1, Math.floor(xp / 200) + 1);
}

// ----------------------------------------------------------------------------
// Bot names & skins (server-only use, but defined here to avoid duplication)
// ----------------------------------------------------------------------------
export const BOT_NAMES = [
  'ViperStrike', 'NeonFang', 'CyberCobra', 'ToxicPython', 'ShadowAdder',
  'ChronoKrait', 'QuantumMamba', 'AeroBoa', 'SavageSerpent', 'GlitchViper',
  'ApexPredator', 'GhostScale', 'MatrixAsp', 'Synthetix', 'StaticFang',
  'VectorVenom', 'OmegaSlink', 'BetaByte', 'RattleTech', 'HoloHydra',
];

// ----------------------------------------------------------------------------
// Countries (197) — full ISO-3166-1 list
export const COUNTRIES = [
  { code: 'AF', name: 'Afghanistan', flag: '🇦🇫' },
  { code: 'AL', name: 'Albania', flag: '🇦🇱' },
  { code: 'DZ', name: 'Algeria', flag: '🇩🇿' },
  { code: 'AD', name: 'Andorra', flag: '🇦🇩' },
  { code: 'AO', name: 'Angola', flag: '🇦🇴' },
  { code: 'AG', name: 'Antigua and Barbuda', flag: '🇦🇬' },
  { code: 'AR', name: 'Argentina', flag: '🇦🇷' },
  { code: 'AM', name: 'Armenia', flag: '🇦🇲' },
  { code: 'AU', name: 'Australia', flag: '🇦🇺' },
  { code: 'AT', name: 'Austria', flag: '🇦🇹' },
  { code: 'AZ', name: 'Azerbaijan', flag: '🇦🇿' },
  { code: 'BS', name: 'Bahamas', flag: '🇧🇸' },
  { code: 'BH', name: 'Bahrain', flag: '🇧🇭' },
  { code: 'BD', name: 'Bangladesh', flag: '🇧🇩' },
  { code: 'BB', name: 'Barbados', flag: '🇧🇧' },
  { code: 'BY', name: 'Belarus', flag: '🇧🇾' },
  { code: 'BE', name: 'Belgium', flag: '🇧🇪' },
  { code: 'BZ', name: 'Belize', flag: '🇧🇿' },
  { code: 'BJ', name: 'Benin', flag: '🇧🇯' },
  { code: 'BT', name: 'Bhutan', flag: '🇧🇹' },
  { code: 'BO', name: 'Bolivia', flag: '🇧🇴' },
  { code: 'BA', name: 'Bosnia and Herzegovina', flag: '🇧🇦' },
  { code: 'BW', name: 'Botswana', flag: '🇧🇼' },
  { code: 'BR', name: 'Brazil', flag: '🇧🇷' },
  { code: 'BN', name: 'Brunei', flag: '🇧🇳' },
  { code: 'BG', name: 'Bulgaria', flag: '🇧🇬' },
  { code: 'BF', name: 'Burkina Faso', flag: '🇧🇫' },
  { code: 'BI', name: 'Burundi', flag: '🇧🇮' },
  { code: 'CV', name: 'Cabo Verde', flag: '🇨🇻' },
  { code: 'KH', name: 'Cambodia', flag: '🇰🇭' },
  { code: 'CM', name: 'Cameroon', flag: '🇨🇲' },
  { code: 'CA', name: 'Canada', flag: '🇨🇦' },
  { code: 'CF', name: 'Central African Republic', flag: '🇨🇫' },
  { code: 'TD', name: 'Chad', flag: '🇹🇩' },
  { code: 'CL', name: 'Chile', flag: '🇨🇱' },
  { code: 'CN', name: 'China', flag: '🇨🇳' },
  { code: 'CO', name: 'Colombia', flag: '🇨🇴' },
  { code: 'KM', name: 'Comoros', flag: '🇰🇲' },
  { code: 'CG', name: 'Congo', flag: '🇨🇬' },
  { code: 'CD', name: 'DR Congo', flag: '🇨🇩' },
  { code: 'CR', name: 'Costa Rica', flag: '🇨🇷' },
  { code: 'CI', name: 'Côte d\'Ivoire', flag: '🇨🇮' },
  { code: 'HR', name: 'Croatia', flag: '🇭🇷' },
  { code: 'CU', name: 'Cuba', flag: '🇨🇺' },
  { code: 'CY', name: 'Cyprus', flag: '🇨🇾' },
  { code: 'CZ', name: 'Czechia', flag: '🇨🇿' },
  { code: 'DK', name: 'Denmark', flag: '🇩🇰' },
  { code: 'DJ', name: 'Djibouti', flag: '🇩🇯' },
  { code: 'DM', name: 'Dominica', flag: '🇩🇲' },
  { code: 'DO', name: 'Dominican Republic', flag: '🇩🇴' },
  { code: 'EC', name: 'Ecuador', flag: '🇪🇨' },
  { code: 'EG', name: 'Egypt', flag: '🇪🇬' },
  { code: 'SV', name: 'El Salvador', flag: '🇸🇻' },
  { code: 'GQ', name: 'Equatorial Guinea', flag: '🇬🇶' },
  { code: 'ER', name: 'Eritrea', flag: '🇪🇷' },
  { code: 'EE', name: 'Estonia', flag: '🇪🇪' },
  { code: 'SZ', name: 'Eswatini', flag: '🇸🇿' },
  { code: 'ET', name: 'Ethiopia', flag: '🇪🇹' },
  { code: 'FJ', name: 'Fiji', flag: '🇫🇯' },
  { code: 'FI', name: 'Finland', flag: '🇫🇮' },
  { code: 'FR', name: 'France', flag: '🇫🇷' },
  { code: 'GA', name: 'Gabon', flag: '🇬🇦' },
  { code: 'GM', name: 'Gambia', flag: '🇬🇲' },
  { code: 'GE', name: 'Georgia', flag: '🇬🇪' },
  { code: 'DE', name: 'Germany', flag: '🇩🇪' },
  { code: 'GH', name: 'Ghana', flag: '🇬🇭' },
  { code: 'GR', name: 'Greece', flag: '🇬🇷' },
  { code: 'GD', name: 'Grenada', flag: '🇬🇩' },
  { code: 'GT', name: 'Guatemala', flag: '🇬🇹' },
  { code: 'GN', name: 'Guinea', flag: '🇬🇳' },
  { code: 'GW', name: 'Guinea-Bissau', flag: '🇬🇼' },
  { code: 'GY', name: 'Guyana', flag: '🇬🇾' },
  { code: 'HT', name: 'Haiti', flag: '🇭🇹' },
  { code: 'HN', name: 'Honduras', flag: '🇭🇳' },
  { code: 'HU', name: 'Hungary', flag: '🇭🇺' },
  { code: 'IS', name: 'Iceland', flag: '🇮🇸' },
  { code: 'IN', name: 'India', flag: '🇮🇳' },
  { code: 'ID', name: 'Indonesia', flag: '🇮🇩' },
  { code: 'IR', name: 'Iran', flag: '🇮🇷' },
  { code: 'IQ', name: 'Iraq', flag: '🇮🇶' },
  { code: 'IE', name: 'Ireland', flag: '🇮🇪' },
  { code: 'IL', name: 'Israel', flag: '🇮🇱' },
  { code: 'IT', name: 'Italy', flag: '🇮🇹' },
  { code: 'JM', name: 'Jamaica', flag: '🇯🇲' },
  { code: 'JP', name: 'Japan', flag: '🇯🇵' },
  { code: 'JO', name: 'Jordan', flag: '🇯🇴' },
  { code: 'KZ', name: 'Kazakhstan', flag: '🇰🇿' },
  { code: 'KE', name: 'Kenya', flag: '🇰🇪' },
  { code: 'KI', name: 'Kiribati', flag: '🇰🇮' },
  { code: 'XK', name: 'Kosovo', flag: '🇽🇰' },
  { code: 'KW', name: 'Kuwait', flag: '🇰🇼' },
  { code: 'KG', name: 'Kyrgyzstan', flag: '🇰🇬' },
  { code: 'LA', name: 'Laos', flag: '🇱🇦' },
  { code: 'LV', name: 'Latvia', flag: '🇱🇻' },
  { code: 'LB', name: 'Lebanon', flag: '🇱🇧' },
  { code: 'LS', name: 'Lesotho', flag: '🇱🇸' },
  { code: 'LR', name: 'Liberia', flag: '🇱🇷' },
  { code: 'LY', name: 'Libya', flag: '🇱🇾' },
  { code: 'LI', name: 'Liechtenstein', flag: '🇱🇮' },
  { code: 'LT', name: 'Lithuania', flag: '🇱🇹' },
  { code: 'LU', name: 'Luxembourg', flag: '🇱🇺' },
  { code: 'MG', name: 'Madagascar', flag: '🇲🇬' },
  { code: 'MW', name: 'Malawi', flag: '🇲🇼' },
  { code: 'MY', name: 'Malaysia', flag: '🇲🇾' },
  { code: 'MV', name: 'Maldives', flag: '🇲🇻' },
  { code: 'ML', name: 'Mali', flag: '🇲🇱' },
  { code: 'MT', name: 'Malta', flag: '🇲🇹' },
  { code: 'MH', name: 'Marshall Islands', flag: '🇲🇭' },
  { code: 'MR', name: 'Mauritania', flag: '🇲🇷' },
  { code: 'MU', name: 'Mauritius', flag: '🇲🇺' },
  { code: 'MX', name: 'Mexico', flag: '🇲🇽' },
  { code: 'FM', name: 'Micronesia', flag: '🇫🇲' },
  { code: 'MD', name: 'Moldova', flag: '🇲🇩' },
  { code: 'MC', name: 'Monaco', flag: '🇲🇨' },
  { code: 'MN', name: 'Mongolia', flag: '🇲🇳' },
  { code: 'ME', name: 'Montenegro', flag: '🇲🇪' },
  { code: 'MA', name: 'Morocco', flag: '🇲🇦' },
  { code: 'MZ', name: 'Mozambique', flag: '🇲🇿' },
  { code: 'MM', name: 'Myanmar', flag: '🇲🇲' },
  { code: 'NA', name: 'Namibia', flag: '🇳🇦' },
  { code: 'NR', name: 'Nauru', flag: '🇳🇷' },
  { code: 'NP', name: 'Nepal', flag: '🇳🇵' },
  { code: 'NL', name: 'Netherlands', flag: '🇳🇱' },
  { code: 'NZ', name: 'New Zealand', flag: '🇳🇿' },
  { code: 'NI', name: 'Nicaragua', flag: '🇳🇮' },
  { code: 'NE', name: 'Niger', flag: '🇳🇪' },
  { code: 'NG', name: 'Nigeria', flag: '🇳🇬' },
  { code: 'KP', name: 'North Korea', flag: '🇰🇵' },
  { code: 'MK', name: 'North Macedonia', flag: '🇲🇰' },
  { code: 'NO', name: 'Norway', flag: '🇳🇴' },
  { code: 'OM', name: 'Oman', flag: '🇴🇲' },
  { code: 'PK', name: 'Pakistan', flag: '🇵🇰' },
  { code: 'PW', name: 'Palau', flag: '🇵🇼' },
  { code: 'PS', name: 'Palestine', flag: '🇵🇸' },
  { code: 'PA', name: 'Panama', flag: '🇵🇦' },
  { code: 'PG', name: 'Papua New Guinea', flag: '🇵🇬' },
  { code: 'PY', name: 'Paraguay', flag: '🇵🇾' },
  { code: 'PE', name: 'Peru', flag: '🇵🇪' },
  { code: 'PH', name: 'Philippines', flag: '🇵🇭' },
  { code: 'PL', name: 'Poland', flag: '🇵🇱' },
  { code: 'PT', name: 'Portugal', flag: '🇵🇹' },
  { code: 'QA', name: 'Qatar', flag: '🇶🇦' },
  { code: 'RO', name: 'Romania', flag: '🇷🇴' },
  { code: 'RU', name: 'Russia', flag: '🇷🇺' },
  { code: 'RW', name: 'Rwanda', flag: '🇷🇼' },
  { code: 'KN', name: 'Saint Kitts and Nevis', flag: '🇰🇳' },
  { code: 'LC', name: 'Saint Lucia', flag: '🇱🇨' },
  { code: 'VC', name: 'Saint Vincent and the Grenadines', flag: '🇻🇨' },
  { code: 'WS', name: 'Samoa', flag: '🇼🇸' },
  { code: 'SM', name: 'San Marino', flag: '🇸🇲' },
  { code: 'ST', name: 'Sao Tome and Principe', flag: '🇸🇹' },
  { code: 'SA', name: 'Saudi Arabia', flag: '🇸🇦' },
  { code: 'SN', name: 'Senegal', flag: '🇸🇳' },
  { code: 'RS', name: 'Serbia', flag: '🇷🇸' },
  { code: 'SC', name: 'Seychelles', flag: '🇸🇨' },
  { code: 'SL', name: 'Sierra Leone', flag: '🇸🇱' },
  { code: 'SG', name: 'Singapore', flag: '🇸🇬' },
  { code: 'SK', name: 'Slovakia', flag: '🇸🇰' },
  { code: 'SI', name: 'Slovenia', flag: '🇸🇮' },
  { code: 'SB', name: 'Solomon Islands', flag: '🇸🇧' },
  { code: 'SO', name: 'Somalia', flag: '🇸🇴' },
  { code: 'ZA', name: 'South Africa', flag: '🇿🇦' },
  { code: 'KR', name: 'South Korea', flag: '🇰🇷' },
  { code: 'SS', name: 'South Sudan', flag: '🇸🇸' },
  { code: 'ES', name: 'Spain', flag: '🇪🇸' },
  { code: 'LK', name: 'Sri Lanka', flag: '🇱🇰' },
  { code: 'SD', name: 'Sudan', flag: '🇸🇩' },
  { code: 'SR', name: 'Suriname', flag: '🇸🇷' },
  { code: 'SE', name: 'Sweden', flag: '🇸🇪' },
  { code: 'CH', name: 'Switzerland', flag: '🇨🇭' },
  { code: 'SY', name: 'Syria', flag: '🇸🇾' },
  { code: 'TW', name: 'Taiwan', flag: '🇹🇼' },
  { code: 'TJ', name: 'Tajikistan', flag: '🇹🇯' },
  { code: 'TZ', name: 'Tanzania', flag: '🇹🇿' },
  { code: 'TH', name: 'Thailand', flag: '🇹🇭' },
  { code: 'TL', name: 'Timor-Leste', flag: '🇹🇱' },
  { code: 'TG', name: 'Togo', flag: '🇹🇬' },
  { code: 'TO', name: 'Tonga', flag: '🇹🇴' },
  { code: 'TT', name: 'Trinidad and Tobago', flag: '🇹🇹' },
  { code: 'TN', name: 'Tunisia', flag: '🇹🇳' },
  { code: 'TR', name: 'Turkey', flag: '🇹🇷' },
  { code: 'TM', name: 'Turkmenistan', flag: '🇹🇲' },
  { code: 'TV', name: 'Tuvalu', flag: '🇹🇻' },
  { code: 'UG', name: 'Uganda', flag: '🇺🇬' },
  { code: 'UA', name: 'Ukraine', flag: '🇺🇦' },
  { code: 'AE', name: 'United Arab Emirates', flag: '🇦🇪' },
  { code: 'GB', name: 'United Kingdom', flag: '🇬🇧' },
  { code: 'US', name: 'United States', flag: '🇺🇸' },
  { code: 'UY', name: 'Uruguay', flag: '🇺🇾' },
  { code: 'UZ', name: 'Uzbekistan', flag: '🇺🇿' },
  { code: 'VU', name: 'Vanuatu', flag: '🇻🇺' },
  { code: 'VA', name: 'Vatican City', flag: '🇻🇦' },
  { code: 'VE', name: 'Venezuela', flag: '🇻🇪' },
  { code: 'VN', name: 'Vietnam', flag: '🇻🇳' },
  { code: 'YE', name: 'Yemen', flag: '🇾🇪' },
  { code: 'ZM', name: 'Zambia', flag: '🇿🇲' },
  { code: 'ZW', name: 'Zimbabwe', flag: '🇿🇲' },
];

/**
 * Common alternative names, colloquialisms and historical spellings players
 * actually type when searching for their country. Keys are ISO-3166 alpha-2
 * codes; values are lowercase aliases matched alongside the official name.
 * The official ISO name is NOT the whole world: "United States" does not
 * contain "america", "United Kingdom" does not contain "england".
 */
const COUNTRY_ALIASES: Record<string, string[]> = {
  US: ['usa', 'u.s.a', 'us', 'u.s', 'america', 'united states of america', 'states', 'murica', 'unitedstates'],
  GB: ['uk', 'u.k', 'england', 'britain', 'great britain', 'united kingdom of great britain and northern ireland', 'scotland', 'wales', 'northern ireland'],
  AE: ['uae', 'u.a.e', 'emirates', 'dubai', 'abu dhabi'],
  NL: ['holland', 'the netherlands'],
  CI: ['ivory coast', 'cote divoire', 'cote d ivoire'],
  CZ: ['czech republic', 'czech'],
  SZ: ['swaziland'],
  MM: ['burma'],
  CV: ['cape verde'],
  TL: ['east timor', 'timor'],
  MK: ['macedonia'],
  CD: ['dr congo', 'drc', 'congo kinshasa', 'democratic republic of the congo', 'congo'],
  CG: ['congo brazzaville', 'republic of the congo', 'congo'],
  KR: ['korea', 'south korea', 'republic of korea', 'korea south'],
  KP: ['korea', 'north korea', 'dprk', 'korea north'],
  IN: ['bharat', 'hindustan', 'india'],
  RU: ['russian federation', 'russia'],
  VN: ['viet nam', 'vietnam'],
  IR: ['persia', 'iran'],
  TW: ['taiwan', 'chinese taipei'],
  LA: ['laos'],
  BR: ['brazil', 'brasil'],
  DE: ['germany', 'deutschland'],
  ES: ['spain', 'espana', 'españa'],
  MX: ['mexico', 'méjico'],
  PH: ['philippines', 'pilipinas'],
  CH: ['switzerland', 'swiss', 'suisse'],
  NZ: ['new zealand', 'aotearoa'],
  CN: ['china', 'prc', 'peoples republic of china'],
  SA: ['saudi', 'saudi arabia', 'ksa'],
  ZA: ['south africa', 'rsa'],
  TZ: ['tanzania'],
  NG: ['nigeria', 'naija'],
  PK: ['pakistan'],
  BD: ['bangladesh'],
  ID: ['indonesia'],
  EG: ['egypt', 'masr'],
  TR: ['turkey', 'turkiye', 'türkiye'],
  GR: ['greece', 'hellas'],
  JP: ['japan', 'nippon'],
};

export interface Country {
  code: string;
  name: string;
  flag: string;
}

/**
 * Ranked country search over official names, ISO codes and common aliases.
 * Ranking (best first): exact match > starts-with > word-boundary > substring;
 * ties keep alphabetical order. Returns ALL matches — never truncated.
 * An empty query returns the full alphabetical list.
 */
export function searchCountries(query: string): Country[] {
  const q = query.trim().toLowerCase();
  if (!q) return COUNTRIES;

  const scored: Array<{ c: Country; rank: number }> = [];
  for (const c of COUNTRIES) {
    const name = c.name.toLowerCase();
    const code = c.code.toLowerCase();
    const aliases = COUNTRY_ALIASES[c.code] ?? [];

    let rank = Infinity;
    const consider = (r: number) => { if (r < rank) rank = r; };

    // 0 — exact: official name, alias, or code
    if (name === q || code === q || aliases.includes(q)) consider(0);
    // 1 — starts with (official name or any alias)
    if (name.startsWith(q) || aliases.some((a) => a.startsWith(q)) || code.startsWith(q)) consider(1);
    // 2 — word-boundary match inside name/alias ("united states" for "states")
    if (
      new RegExp(`(^|\\s)${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(name) ||
      aliases.some((a) => new RegExp(`(^|\\s)${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(a))
    ) consider(2);
    // 3 — plain substring
    if (name.includes(q) || code.includes(q) || aliases.some((a) => a.includes(q))) consider(3);

    if (rank !== Infinity) scored.push({ c, rank });
  }

  scored.sort((a, b) => a.rank - b.rank || a.c.name.localeCompare(b.c.name));
  return scored.map((s) => s.c);
}

export function countryFlag(code: string): string {
  const c = COUNTRIES.find((x) => x.code === code);
  return c?.flag || '🏳️';
}
export function countryName(code: string): string {
  const c = COUNTRIES.find((x) => x.code === code);
  return c?.name || code;
}

// ----------------------------------------------------------------------------
// Regions (8) — covers all 197 countries for leaderboard grouping
// ----------------------------------------------------------------------------
export const REGION_MAP: Record<string, string> = {
  // ── APAC: East & Southeast Asia ─────────────────────────────────────
  CN: 'APAC', JP: 'APAC', KR: 'APAC', TW: 'APAC',
  KH: 'APAC', ID: 'APAC', LA: 'APAC', MY: 'APAC',
  MN: 'APAC', MM: 'APAC', PH: 'APAC', SG: 'APAC',
  TH: 'APAC', TL: 'APAC', VN: 'APAC', BN: 'APAC',
  KP: 'APAC',
  // ── SA: South Asia ─────────────────────────────────────────────────
  AF: 'SA', BD: 'SA', BT: 'SA', IN: 'SA',
  MV: 'SA', NP: 'SA', PK: 'SA', LK: 'SA',
  // ── MEA: Middle East & Africa ──────────────────────────────────────
  // Middle East
  AE: 'MEA', BH: 'MEA', EG: 'MEA', IL: 'MEA',
  IQ: 'MEA', JO: 'MEA', KW: 'MEA', LB: 'MEA',
  OM: 'MEA', PS: 'MEA', QA: 'MEA', SA: 'MEA',
  SY: 'MEA', YE: 'MEA', IR: 'MEA',
  // Caucasus
  AM: 'MEA', AZ: 'MEA', GE: 'MEA',
  // North Africa
  DZ: 'MEA', LY: 'MEA', MA: 'MEA', SD: 'MEA', SS: 'MEA', TN: 'MEA',
  // West Africa
  BF: 'MEA', BJ: 'MEA', CM: 'MEA', CV: 'MEA', GH: 'MEA', GN: 'MEA',
  GQ: 'MEA', GW: 'MEA', LR: 'MEA', ML: 'MEA', MR: 'MEA', NE: 'MEA',
  NG: 'MEA', SN: 'MEA', SL: 'MEA', TD: 'MEA', TG: 'MEA',
  // Central & East Africa
  BI: 'MEA', CF: 'MEA', CG: 'MEA', CD: 'MEA', CI: 'MEA', DJ: 'MEA',
  ER: 'MEA', ET: 'MEA', KE: 'MEA', KM: 'MEA', RW: 'MEA', SO: 'MEA',
  ST: 'MEA', TZ: 'MEA', UG: 'MEA',
  // Southern Africa
  AO: 'MEA', BW: 'MEA', GA: 'MEA', LS: 'MEA', MG: 'MEA', MW: 'MEA',
  MZ: 'MEA', MU: 'MEA', NA: 'MEA', SC: 'MEA', SZ: 'MEA', ZA: 'MEA',
  ZM: 'MEA', ZW: 'MEA', GM: 'MEA',
  // ── NA: North America + Central America + Caribbean ────────────────
  US: 'NA', CA: 'NA', MX: 'NA',
  GT: 'NA', BZ: 'NA', HN: 'NA', SV: 'NA', NI: 'NA',
  CR: 'NA', PA: 'NA',
  CU: 'NA', DO: 'NA', JM: 'NA', HT: 'NA', TT: 'NA',
  BB: 'NA', BS: 'NA', AG: 'NA', DM: 'NA', GD: 'NA',
  KN: 'NA', LC: 'NA', VC: 'NA',
  // ── SA_AM: South America ───────────────────────────────────────────
  BR: 'SA_AM', AR: 'SA_AM', CO: 'SA_AM', CL: 'SA_AM',
  PE: 'SA_AM', EC: 'SA_AM', VE: 'SA_AM', BO: 'SA_AM',
  UY: 'SA_AM', PY: 'SA_AM', GY: 'SA_AM', SR: 'SA_AM',
  // ── EU: Europe ────────────────────────────────────────────────────
  GB: 'EU', IE: 'EU', IS: 'EU', NO: 'EU', SE: 'EU', FI: 'EU',
  DK: 'EU', NL: 'EU', BE: 'EU', LU: 'EU', DE: 'EU', AT: 'EU',
  CH: 'EU', LI: 'EU', FR: 'EU', ES: 'EU', PT: 'EU', IT: 'EU',
  MT: 'EU', GR: 'EU', CY: 'EU', TR: 'EU',
  AL: 'EU', AD: 'EU', BY: 'EU', BA: 'EU', BG: 'EU', HR: 'EU',
  HU: 'EU', MD: 'EU', ME: 'EU', MK: 'EU', RO: 'EU', RS: 'EU',
  SK: 'EU', SI: 'EU', UA: 'EU', CZ: 'EU', PL: 'EU',
  EE: 'EU', LV: 'EU', LT: 'EU', MC: 'EU', SM: 'EU', VA: 'EU',
  XK: 'EU',
  // ── CIS: CIS & Central Asia ───────────────────────────────────────
  RU: 'CIS', KZ: 'CIS', UZ: 'CIS', KG: 'CIS', TJ: 'CIS', TM: 'CIS',
  // ── OC: Oceania ───────────────────────────────────────────────────
  AU: 'OC', NZ: 'OC', FJ: 'OC', PG: 'OC', SB: 'OC',
  VU: 'OC', TO: 'OC', TV: 'OC', KI: 'OC', NR: 'OC',
  PW: 'OC', FM: 'OC', WS: 'OC', MH: 'OC',
};

/** Valid region codes */
export const VALID_REGIONS = ['APAC', 'SA', 'MEA', 'NA', 'SA_AM', 'EU', 'CIS', 'OC'] as const;
type RegionCode = (typeof VALID_REGIONS)[number];

/** Region display info for UI */
export const REGIONS: Array<{ code: RegionCode; name: string; flag: string }> = [
  { code: 'APAC',  name: 'Asia-Pacific',      flag: '\u{1F30F}' },
  { code: 'SA',    name: 'South Asia',        flag: '\u{1F1F0}\u{1F1F5}' },
  { code: 'MEA',   name: 'Middle East & Africa', flag: '\u{1F30D}' },
  { code: 'NA',    name: 'North America',     flag: '\u{1F30E}' },
  { code: 'SA_AM', name: 'South America',     flag: '\u{1F30D}' },
  { code: 'EU',    name: 'Europe',            flag: '\u{1F30D}' },
  { code: 'CIS',   name: 'CIS & Central Asia', flag: '\u{1F30F}' },
  { code: 'OC',    name: 'Oceania',           flag: '\u{1F30D}' },
];

/** Region display names for responses */
export const REGION_NAMES: Record<string, string> = {
  APAC: 'Asia-Pacific',
  SA: 'South Asia',
  MEA: 'Middle East & Africa',
  NA: 'North America',
  SA_AM: 'South America',
  EU: 'Europe',
  CIS: 'CIS & Central Asia',
  OC: 'Oceania',
};

/** Get the region code for a given country code */
export function regionOf(countryCode: string): string {
  return REGION_MAP[countryCode] || 'EU';
}

// ----------------------------------------------------------------------------
// Regional Server Infrastructure — maps each region to its game server
// ----------------------------------------------------------------------------
// In production, each region runs in a separate data center (AWS/GCP region).
// In dev/sandbox, all map to localhost with different ports.
// Port 0 = use the default game server (3001) — for sandbox single-server mode.
//
// Production example:
//   APAC:  { host: 'ap-southeast-1.game.naagmoney.com', port: 443, tls: true }
//   SA:    { host: 'ap-south-1.game.naagmoney.com',     port: 443, tls: true }
//   EU:    { host: 'eu-west-1.game.naagmoney.com',      port: 443, tls: true }

interface RegionServer {
  host: string;
  port: number;
  tls: boolean;
}

/** Base URL for the default game-server health/stats probes.
 *  Dev: http://localhost:3001. Prod: set GAME_SERVER_URL=https://game.naagmoney.com */
export function gameServerBaseUrl(): string {
  return process.env.NEXT_PUBLIC_GAME_SERVER_URL || process.env.GAME_SERVER_URL || 'http://127.0.0.1:3001';
}

// Prod override: set GAME_SERVER_HOST to point all regions at a deployed host
// (TLS auto-enabled when GAME_SERVER_HOST is set). Per-region ports are kept
// for the dev multi-port layout; in prod, map them via your reverse proxy.
//
// DEV FALLBACK (2026-10-07): when GAME_SERVER_HOST is NOT set (dev mode), all
// regions route to the SAME single game server (127.0.0.1:3001). The old code
// returned per-region ports (3010-3017) even in dev, but only ONE process was
// running on :3001 — so NA players got "host:127.0.0.1 port:3013" and nothing
// was listening there. Now dev returns :3001 for everyone; prod (with
// GAME_SERVER_HOST set) returns the per-region ports as before.
const _GS_HOST = process.env.GAME_SERVER_HOST || '127.0.0.1';
const _GS_TLS = !!process.env.GAME_SERVER_HOST;
const _DEV_PORT = 3001; // single-process dev server

/** Regional server endpoints — host/tls overridable via GAME_SERVER_HOST env.
 *  In dev (no GAME_SERVER_HOST): all regions → 127.0.0.1:3001 (single process).
 *  In prod (GAME_SERVER_HOST set): each region → its own port on the public host. */
export const REGION_SERVERS: Record<RegionCode, RegionServer> = process.env.GAME_SERVER_HOST ? {
  APAC:  { host: _GS_HOST, port: 3010, tls: _GS_TLS },
  SA:    { host: _GS_HOST, port: 3011, tls: _GS_TLS },
  MEA:   { host: _GS_HOST, port: 3012, tls: _GS_TLS },
  NA:    { host: _GS_HOST, port: 3013, tls: _GS_TLS },
  SA_AM: { host: _GS_HOST, port: 3014, tls: _GS_TLS },
  EU:    { host: _GS_HOST, port: 3015, tls: _GS_TLS },
  CIS:   { host: _GS_HOST, port: 3016, tls: _GS_TLS },
  OC:    { host: _GS_HOST, port: 3017, tls: _GS_TLS },
} : {
  // Dev mode: single process on :3001 for ALL regions
  APAC:  { host: _GS_HOST, port: _DEV_PORT, tls: _GS_TLS },
  SA:    { host: _GS_HOST, port: _DEV_PORT, tls: _GS_TLS },
  MEA:   { host: _GS_HOST, port: _DEV_PORT, tls: _GS_TLS },
  NA:    { host: _GS_HOST, port: _DEV_PORT, tls: _GS_TLS },
  SA_AM: { host: _GS_HOST, port: _DEV_PORT, tls: _GS_TLS },
  EU:    { host: _GS_HOST, port: _DEV_PORT, tls: _GS_TLS },
  CIS:   { host: _GS_HOST, port: _DEV_PORT, tls: _GS_TLS },
  OC:    { host: _GS_HOST, port: _DEV_PORT, tls: _GS_TLS },
};

/** Get the game server config for a given region (first/only instance). */
export function getRegionServer(regionCode: string): RegionServer {
  const rs = REGION_SERVERS[regionCode as RegionCode];
  return rs || REGION_SERVERS.EU;
}

/**
 * Get ALL game-server instances for a region (for horizontal scaling).
 *
 * Default: one server per region (from REGION_SERVERS above).
 * To scale a region to multiple instances, set an env var:
 *   REGION_SERVERS_APAC=game1.naagmoney.com:443,game2.naagmoney.com:443,game3.naagmoney.com:443
 *   REGION_SERVERS_EU=eu1.game.gg:443,eu2.game.gg:443
 * TLS is auto-detected (port 443 → TLS on; otherwise uses the _GS_TLS flag).
 *
 * This lets you add more server instances per region WITHOUT code changes —
 * just set the env var + deploy more game-server instances. The routing
 * (region-server API) round-robins across all instances.
 */
export function getRegionServers(regionCode: string): RegionServer[] {
  // If unified NEXT_PUBLIC_GAME_SERVER_URL or NEXT_PUBLIC_WS_URL is set, route to it
  if (process.env.NEXT_PUBLIC_GAME_SERVER_URL || process.env.NEXT_PUBLIC_WS_URL) {
    try {
      const raw = process.env.NEXT_PUBLIC_GAME_SERVER_URL || process.env.NEXT_PUBLIC_WS_URL!.replace(/^ws/, 'http');
      const parsed = new URL(raw);
      const port = parseInt(parsed.port || (parsed.protocol === 'https:' ? '443' : '80'), 10);
      const tls = parsed.protocol === 'https:' || parsed.protocol === 'wss:';
      return [{ host: parsed.hostname, port, tls }];
    } catch {}
  }

  const code = (regionCode as RegionCode) in REGION_SERVERS ? regionCode as RegionCode : 'EU';
  const defaultServer = REGION_SERVERS[code];

  // Check for env-var override (multiple instances for horizontal scaling)
  const envKey = `REGION_SERVERS_${code}`;
  const envVal = process.env[envKey];
  if (envVal) {
    return envVal.split(',').map((entry) => {
      const [host, portStr] = entry.trim().split(':');
      const port = parseInt(portStr || '443', 10);
      return { host, port, tls: port === 443 || _GS_TLS };
    });
  }

  return [defaultServer];
}

// ----------------------------------------------------------------------------
// Milestone tiers (7) — used by Leaderboards + Hall of Fame
// ----------------------------------------------------------------------------
interface MilestoneTier {
  id: string;
  name: string;
  minChips: number;
  badge: string;
  color: string; // hex accent
}

export const MILESTONE_TIERS: MilestoneTier[] = [
  { id: 'all', name: 'All Milestone Tiers', minChips: 0, badge: '⭐ All Tiers', color: '#94a3b8' },
  { id: 'omega', name: 'Omega Legend (1 Crore / 10M+)', minChips: 10_000_000, badge: '👑 Omega', color: '#fbbf24' },
  { id: 'diamond', name: 'Diamond Warlord (50 Lakhs / 5M+)', minChips: 5_000_000, badge: '🔮 Diamond', color: '#06b6d4' },
  { id: 'platinum', name: 'Platinum Sovereign (25 Lakhs / 2.5M+)', minChips: 2_500_000, badge: '💎 Platinum', color: '#22d3ee' },
  { id: 'gold', name: 'Gold Apex Vanguard (10 Lakhs / 1M+)', minChips: 1_000_000, badge: '🥇 Gold', color: '#f59e0b' },
  { id: 'silver', name: 'Silver Commander (5 Lakhs / 500K+)', minChips: 500_000, badge: '🥈 Silver', color: '#cbd5e1' },
  { id: 'bronze', name: 'Bronze Elite (1 Lakh / 100K+)', minChips: 100_000, badge: '🥉 Bronze', color: '#b45309' },
  { id: 'rookie', name: 'Rookie (0 - 99K)', minChips: 0, badge: '🛡️ Rookie', color: '#64748b' },
];

export function milestoneTierForChips(chips: number): { name: string; badge: string; color: string } {
  for (const t of MILESTONE_TIERS) {
    if (t.id !== 'all' && chips >= t.minChips) {
      return { name: t.name, badge: t.badge, color: t.color };
    }
  }
  return { name: 'Rookie (0 - 99K)', badge: '🛡️ Rookie', color: '#64748b' };
}

// ----------------------------------------------------------------------------
// Hall of Fame — 6 milestone tiers (first achievers / achiever counts come
// live from the DB via /api/hof/stats — no static demo data here)
// ----------------------------------------------------------------------------
interface HallOfFameTier {
  id: string;
  name: string;
  chips: number;
  badge: string;
}

export const HALL_OF_FAME_TIERS: HallOfFameTier[] = [
  { id: 't-1lakh', name: '1 LAKH CHIPS MILESTONE', chips: 100_000, badge: '🥉 Bronze Elite' },
  { id: 't-5lakh', name: '5 LAKH CHIPS MILESTONE', chips: 500_000, badge: '🥈 Silver Commander' },
  { id: 't-10lakh', name: '10 LAKH CHIPS (1 MILLION) MILESTONE', chips: 1_000_000, badge: '🥇 Gold Apex Vanguard' },
  { id: 't-25lakh', name: '25 LAKH CHIPS MILESTONE', chips: 2_500_000, badge: '💎 Platinum Sovereign' },
  { id: 't-50lakh', name: '50 LAKH CHIPS MILESTONE', chips: 5_000_000, badge: '🔮 Diamond Warlord' },
  { id: 't-1crore', name: '1 CRORE CHIPS (10,000,000) LEGENDARY MILESTONE', chips: 10_000_000, badge: '👑 OMEGA IMMORTAL GOD' },
];

// ----------------------------------------------------------------------------
// Championships — prize tiers + 13 mock contenders
// ----------------------------------------------------------------------------
export interface ChampionshipPrize {
  category: string;
  title: string;
  badge: string;
  chipsReward: number;
  crownTitle: string;
  itemReward: string;
  hallOfFameInduction: boolean;
}

export const CHAMPIONSHIP_PRIZE_TIERS: ChampionshipPrize[] = [
  {
    category: 'RANK_1',
    title: '👑 RANK 1: GRAND CHAMPION',
    badge: '🥇 Global 1st Place',
    chipsReward: 5_000_000,
    crownTitle: '👑 2026 WORLD NAAGMONEY CHAMPION',
    itemReward: 'Mythic Golden Dragon Skin & World Crown',
    hallOfFameInduction: true,
  },
  {
    category: 'RANK_2_10',
    title: '🥈 RANKS 2–10: TOP 10 LEGENDS',
    badge: '🥈 Top 10 Legends',
    chipsReward: 2_500_000,
    crownTitle: '🥈 NAAGMONEY OVERLORD',
    itemReward: 'Platinum Armor Skin & Crown Effect',
    hallOfFameInduction: true,
  },
  {
    category: 'RANK_11_50',
    title: '🥉 RANKS 11–50: ELITE MASTERS',
    badge: '🥉 Ranks 11–50 Masters',
    chipsReward: 1_000_000,
    crownTitle: '🥉 ARENA ELITE MASTER',
    itemReward: 'Diamond Trail Effect & Master Crest',
    hallOfFameInduction: true,
  },
  {
    category: 'RANK_51_100',
    title: '🛡️ RANKS 51–100: CHAMPIONSHIP CONTENDERS',
    badge: '🛡️ Ranks 51–100 Contenders',
    chipsReward: 250_000,
    crownTitle: '🛡️ CHAMPIONSHIP CONTENDER',
    itemReward: '2,500 Season Pass XP & Contender Badge',
    hallOfFameInduction: true,
  },
];

// ----------------------------------------------------------------------------
// Season Pass — 20 free + 20 elite rewards
// ----------------------------------------------------------------------------

export const ELITE_PASS_COST = 100_000;

// ----------------------------------------------------------------------------
// Season Pass — XP-gated progression with mixed cosmetic + chip rewards
// ----------------------------------------------------------------------------

/** Maximum pass XP earnable per day (prevents binge completion) */
export const PASS_DAILY_XP_CAP = 1_500;

/** Fraction of match XP that converts to pass XP */
export const PASS_XP_MULTIPLIER = 0.5;

/** Cumulative pass XP required to unlock each tier (1-indexed, tier 1 = 0 = auto-unlocked) */
export const PASS_TIER_XP: number[] = [
  0,      // Tier 1:  auto-unlocked
  500,    // Tier 2
  1_200,  // Tier 3
  2_000,  // Tier 4
  3_000,  // Tier 5
  4_200,  // Tier 6
  5_500,  // Tier 7
  7_000,  // Tier 8
  8_800,  // Tier 9
  10_800, // Tier 10
  13_200, // Tier 11
  15_800, // Tier 12
  18_800, // Tier 13
  22_200, // Tier 14
  26_000, // Tier 15
  30_500, // Tier 16
  35_500, // Tier 17
  41_000, // Tier 18
  47_500, // Tier 19
  55_000, // Tier 20
];

/** Chip rewards for the Free track (0 = cosmetic-only tier). 1-indexed. */
export const PASS_FREE_CHIP_REWARDS: number[] = [
  0,     // T1
  0,     // T2
  200,   // T3
  0,     // T4
  0,     // T5
  400,   // T6
  0,     // T7
  0,     // T8
  0,     // T9
  800,   // T10
  0,     // T11
  1_000, // T12
  0,     // T13
  0,     // T14
  2_000, // T15
  0,     // T16
  0,     // T17
  3_000, // T18
  0,     // T19
  3_000, // T20
];

/** Chip rewards for the Elite track (0 = cosmetic-only tier). 1-indexed. */
export const PASS_ELITE_CHIP_REWARDS: number[] = [
  0,      // T1
  0,      // T2
  500,    // T3
  0,      // T4
  0,      // T5
  1_000,  // T6
  0,      // T7
  0,      // T8
  0,      // T9
  2_000,  // T10
  0,      // T11
  3_000,  // T12
  0,      // T13
  0,      // T14
  5_000,  // T15
  0,      // T16
  0,      // T17
  7_000,  // T18
  0,      // T19
  10_000, // T20
];

export const PASS_SEASON_NAME = 'Genesis';

/** Season index — shown as "Season 1 · Genesis" in the Pass banner (matches Rules S19). */
export const PASS_SEASON_NUMBER = 1;

/** Real equippable cosmetics for the Free track (20 tiers). */
export const PASS_FREE_COSMETICS: Skin[] = [
  // Tiers 1-5 — Skins
  { id: 'pass-f1-ember-worm',  name: 'Ember Worm',           cost: 0, type: 'skin',  color: '#ef4444', secondaryColor: '#991b1b', description: 'A smouldering vermilion skin radiating heat.', emoji: '🔥' },
  { id: 'pass-f2-frost-viper', name: 'Frost Viper',           cost: 0, type: 'skin',  color: '#67e8f9', secondaryColor: '#0e7490', description: 'Icy blue scales that shimmer like frozen venom.', emoji: '❄️', pattern: 'neon' },
  { id: 'pass-f3-moss-python', name: 'Moss Python',           cost: 0, type: 'skin',  color: '#22c55e', secondaryColor: '#14532d', description: 'Deep jungle camouflage with organic texture.', emoji: '🌿', pattern: 'camo' },
  { id: 'pass-f4-solar-coil',  name: 'Solar Coil',            cost: 0, type: 'skin',  color: '#fbbf24', secondaryColor: '#92400e', description: 'Sun-baked golden coils with radiant glow.', emoji: '☀️', pattern: 'glow' },
  { id: 'pass-f5-shadow-mamba', name: 'Shadow Mamba',         cost: 0, type: 'skin',  color: '#1e293b', secondaryColor: '#0f172a', description: 'Near-invisible dark matter scales.', emoji: '🌑', pattern: 'metallic' },
  // Tiers 6-10
  { id: 'pass-f6-ember-fury',  name: 'Ember Fury',            cost: 0, type: 'skin',  color: '#a855f7', secondaryColor: '#7c2d12', description: 'Blazing purple-to-amber inferno scales.', emoji: '💧', pattern: 'rainbow' },
  { id: 'pass-f7-blaze-viper', name: 'Blaze Viper',           cost: 0, type: 'skin',  color: '#f97316', secondaryColor: '#dc2626', description: 'Fiery orange and crimson dual-tone armor.', emoji: '🔥', pattern: 'pulse' },
  { id: 'pass-f8-phantom-wraith', name: 'Phantom Wraith',     cost: 0, type: 'skin',  color: '#6366f1', secondaryColor: '#1e293b', description: 'Ethereal indigo ghost scales with dark core.', emoji: '💀', pattern: 'glow' },
  { id: 'pass-f9-neon-fang',   name: 'Neon Fang',             cost: 0, type: 'skin',  color: '#06b6d4', secondaryColor: '#ec4899', description: 'Bifurcated neon cyber-stripe pattern.', emoji: '⚡', pattern: 'neon' },
  { id: 'pass-f10-jade-scales', name: 'Jade Scales',           cost: 0, type: 'skin',  color: '#10b981', secondaryColor: '#064e3b', description: 'Polished jade armor plating.', emoji: '💎', pattern: 'metallic' },
  // Tiers 11-15
  { id: 'pass-f11-clan-crest', name: 'Clan Crest',            cost: 0, type: 'skin',  color: '#f59e0b', secondaryColor: '#b45309', description: 'A golden crest pattern for true syndicate loyalists.', emoji: '🚩', pattern: 'metallic' },
  { id: 'pass-f12-inferno',    name: 'Inferno',               cost: 0, type: 'skin',  color: '#dc2626', secondaryColor: '#fbbf24', description: 'Raging fire gradient from tail to head.', emoji: '🌋', pattern: 'rainbow' },
  { id: 'pass-f13-stardust',   name: 'Stardust Scales',       cost: 0, type: 'skin',  color: '#eab308', secondaryColor: '#7c3aed', description: 'Twinkling gold and violet cosmic scales.', emoji: '✨', pattern: 'rainbow' },
  { id: 'pass-f14-void-reaper', name: 'Void Reaper',          cost: 0, type: 'skin',  color: '#0f172a', secondaryColor: '#334155', description: 'A black hole collapse effect in dark obsidian.', emoji: '🕳️', pattern: 'metallic' },
  { id: 'pass-f15-chrome-king', name: 'Chrome King',          cost: 0, type: 'skin',  color: '#94a3b8', secondaryColor: '#fbbf24', description: 'Silver-chrome body with gold crown accents.', emoji: '👑', pattern: 'metallic' },
  // Tiers 16-20
  { id: 'pass-f16-plasma-skin', name: 'Plasma Surge',          cost: 0, type: 'skin',  color: '#ec4899', secondaryColor: '#06b6d4', description: 'Electrified pink plasma flowing across segments.', emoji: '⚡', pattern: 'neon' },
  { id: 'pass-f17-pulse-skin',  name: 'Pulse Raptor',         cost: 0, type: 'skin',  color: '#8b5cf6', secondaryColor: '#06b6d4', description: 'Pulsing violet-to-cyan heartbeat pattern.', emoji: '💜', pattern: 'pulse' },
  { id: 'pass-f18-war-skin',    name: 'War Machine',            cost: 0, type: 'skin',  color: '#ef4444', secondaryColor: '#1e293b', description: 'A crimson battle-scarred armor for warriors.', emoji: '🏴', pattern: 'camo' },
  { id: 'pass-f19-rainbow-viper', name: 'Rainbow Viper',     cost: 0, type: 'skin',  color: '#ec4899', secondaryColor: '#3b82f6', description: 'Full spectrum flowing colour shift.', emoji: '🌈', pattern: 'rainbow' },
  { id: 'pass-f20-omega-skin', name: 'Omega Frame',            cost: 0, type: 'skin',  color: '#fbbf24', secondaryColor: '#059669', description: 'A legendary tri-colour skin for Genesis completion.', emoji: '🏆', pattern: 'cyber' },
];

/** Real equippable cosmetics for the Elite track (20 tiers). Elite pass exclusive. */
// NOTE: e2 keeps its historical id 'pass-e2-phantom-wraith' (claim/unlock data
// references it) but is display-named 'Wraith Sovereign' — its old name
// duplicated the free track's pass-f8 'Phantom Wraith'.
export const PASS_ELITE_COSMETICS: Skin[] = [
  // Tiers 1-5 — Premium Skins
  { id: 'pass-e1-cyber-serpent', name: 'Cyber Serpent God',  cost: 0, type: 'skin',  color: '#a855f7', secondaryColor: '#fbbf24', description: 'Royal purple with gold cyber-circuit overlay.', emoji: '👑', pattern: 'cyber' },
  { id: 'pass-e2-phantom-wraith', name: 'Wraith Sovereign',    cost: 0, type: 'skin',  color: '#1e293b', secondaryColor: '#6366f1', description: 'Ghostly translucent dark scales with indigo glow.', emoji: '👻', pattern: 'glow' },
  { id: 'pass-e3-magma-titan',  name: 'Magma Titan',          cost: 0, type: 'skin',  color: '#f97316', secondaryColor: '#dc2626', description: 'Volcanic lava flow between obsidian plates.', emoji: '🌋', pattern: 'pulse' },
  { id: 'pass-e4-arctic-king',  name: 'Arctic King',          cost: 0, type: 'skin',  color: '#e0f2fe', secondaryColor: '#0ea5e9', description: 'Frost king crown with icy crystalline body.', emoji: '🧊', pattern: 'neon' },
  { id: 'pass-e5-biohazard',    name: 'Biohazard Prime',      cost: 0, type: 'skin',  color: '#22c55e', secondaryColor: '#fbbf24', description: 'Radioactive green with hazard stripe accents.', emoji: '☢️', pattern: 'camo' },
  // Tiers 6-10
  { id: 'pass-e6-hypernova', name: 'Hypernova',              cost: 0, type: 'skin',  color: '#fbbf24', secondaryColor: '#f97316', description: 'Supernova-grade golden radiance scales.', emoji: '🌟', pattern: 'glow' },
  { id: 'pass-e7-dark-matter', name: 'Dark Matter',           cost: 0, type: 'skin',  color: '#0f172a', secondaryColor: '#334155', description: 'Absorbs light around it. Pure void energy.', emoji: '🕳️', pattern: 'metallic' },
  { id: 'pass-e8-apocalypse', name: 'Apocalypse',             cost: 0, type: 'skin',  color: '#ef4444', secondaryColor: '#fbbf24', description: 'Cataclysmic red explosion pattern with shockwave ring.', emoji: '💥', pattern: 'pulse' },
  { id: 'pass-e9-hologram-skin', name: 'Hologram Serpent',    cost: 0, type: 'skin',  color: '#06b6d4', secondaryColor: '#a855f7', description: 'Scanning-line holographic projection effect.', emoji: '🤖', pattern: 'cyber' },
  { id: 'pass-e10-royal-cobra', name: 'Royal Cobra',          cost: 0, type: 'skin',  color: '#fbbf24', secondaryColor: '#b45309', description: 'Solid gold cobra hood with jewelled eyes.', emoji: '🐍', pattern: 'metallic' },
  // Tiers 11-15
  { id: 'pass-e11-elite-standard', name: 'Elite Standard',    cost: 0, type: 'skin',  color: '#fbbf24', secondaryColor: '#f59e0b', description: 'A prestigious gold-embroidered elite skin.', emoji: '⚜️', pattern: 'metallic' },
  { id: 'pass-e12-dragon-scale', name: 'Dragon Scale',        cost: 0, type: 'skin',  color: '#dc2626', secondaryColor: '#1e293b', description: 'Ancient dragon armour with metallic sheen.', emoji: '🐉', pattern: 'metallic' },
  { id: 'pass-e13-galaxy', name: 'Galaxy Drift',             cost: 0, type: 'skin',  color: '#8b5cf6', secondaryColor: '#ec4899', description: 'Swirling galactic dust and nebula pattern.', emoji: '🌌', pattern: 'rainbow' },
  { id: 'pass-e14-soul-shatter', name: 'Soul Shatter',        cost: 0, type: 'skin',  color: '#a855f7', secondaryColor: '#1e293b', description: 'Purple soul fragment dispersal effect.', emoji: '🔮', pattern: 'glow' },
  { id: 'pass-e15-titanium-lord', name: 'Titanium Lord',      cost: 0, type: 'skin',  color: '#64748b', secondaryColor: '#fbbf24', description: 'Titanium exoskeleton with gold joint highlights.', emoji: '⚙️', pattern: 'metallic' },
  // Tiers 16-20 — Legendary Tier
  { id: 'pass-e16-aurora', name: 'Aurora Borealis',          cost: 0, type: 'skin',  color: '#10b981', secondaryColor: '#06b6d4', description: 'Northern lights ribbon across every segment.', emoji: '🌌', pattern: 'rainbow' },
  { id: 'pass-e17-neon-cyber',  name: 'Neon Cyber Overlord',  cost: 0, type: 'skin',  color: '#06b6d4', secondaryColor: '#ec4899', description: 'Full cyber-grid neon with pulsing data lines.', emoji: '📡', pattern: 'cyber' },
  { id: 'pass-e18-throne-skin', name: 'Throne Room',          cost: 0, type: 'skin',  color: '#fbbf24', secondaryColor: '#dc2626', description: 'Opulent golden throne room regal pattern.', emoji: '👑', pattern: 'metallic' },
  { id: 'pass-e19-prismatic',   name: 'Prismatic Void',       cost: 0, type: 'skin',  color: '#ec4899', secondaryColor: '#06b6d4', description: 'Prismatic light refraction across every segment.', emoji: '🌈', pattern: 'rainbow' },
  { id: 'pass-e20-genesis-crown', name: 'Genesis Crown',       cost: 0, type: 'skin',  color: '#fbbf24', secondaryColor: '#92400e', description: 'The ultimate Genesis Season completion skin.', emoji: '👑', pattern: 'cyber' },
];

// ----------------------------------------------------------------------------
// Player inspector — shared InspectedPlayer interface
// ----------------------------------------------------------------------------
export interface InspectedPlayer {
  name: string;
  userTag: string;
  country: string;
  flag: string;
  bankedChips: number;
  level: number;
  achievedAt?: string;
  globalRank?: number;
  countryRank?: number;
  regionalRank?: number;
  clanTag?: string;
  clanName?: string;
  // Career stats (optional — populated when available)
  lifetimeKills?: number;
  lifetimeDeaths?: number;
  lifetimeExtracts?: number;
  bestStreak?: number;
  biggestExtract?: number;
  totalEarned?: number;
  totalLost?: number;
  // Equipped cosmetics (optional — populated when available)
  currentSkin?: string;
  currentTrail?: string;
  currentDeath?: string;
  currentFlag?: string | null;
  currentBanner?: string | null;
}
