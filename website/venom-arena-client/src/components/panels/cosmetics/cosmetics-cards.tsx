import { Check, Crown, Lock, Sparkles } from 'lucide-react';
import type { Skin } from '@/lib/game-config';
import type { SkinPreset } from './cosmetics-types';
import { GameSnakePreview } from './game-snake-preview';
import { DemoSkinPreview } from './demo-skin-preview';
import { getSkinVisualProps } from './cosmetics-utils';
import { getDemoSkin } from '@/lib/snake/demo-skins';

// ---------------------------------------------------------------------------
// Badges
// ---------------------------------------------------------------------------
function ActiveBadge({ accent }: { accent: 'gold' | 'emerald' }) {
  const accentClass =
    accent === 'emerald'
      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
      : 'bg-gold/15 text-gold-bright border-gold/30';
  return (
    <span
      className={`absolute top-1.5 right-1.5 lg:top-1 lg:right-1 ${accentClass} border text-[11px] lg:text-[11px] font-bold px-2 py-0.5 lg:px-1.5 lg:py-0.5 rounded-full uppercase flex items-center gap-1 leading-none z-10`
    }
    >
      <Check className="w-2 h-2 lg:w-3 lg:h-3" /> Active
    </span>
  );
}

function LockedBadge() {
  return (
    <span className="absolute top-1.5 right-1.5 lg:top-1 lg:right-1 bg-amber-500/10 text-amber-400 border border-amber-500/20 text-[11px] lg:text-[11px] font-bold px-2 py-0.5 lg:px-1.5 lg:py-0.5 rounded-full flex items-center gap-1 leading-none z-10">
      <Lock className="w-2 h-2 lg:w-3 lg:h-3 text-amber-400" /> Locked
    </span>
  );
}

// ---------------------------------------------------------------------------
// PresetCard — shows the FULL preset visual (multi-color, shape, taper, glow)
// ---------------------------------------------------------------------------
export function PresetCard({
  preset,
  active,
  onClick,
  onMouseEnter,
}: {
  preset: SkinPreset;
  active: boolean;
  onClick: () => void;
  onMouseEnter?: () => void;
}) {
  return (
    <div
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      className={`p-3 lg:p-1.5 bg-slate-950 rounded-2xl border transition-all duration-300 cursor-pointer group hover:bg-slate-900 flex flex-col justify-between relative select-none ${
        active
          ? 'border-gold shadow-lg shadow-gold-dark/60 ring-1 ring-gold/25 translate-y-[-2px]'
          : 'border-slate-800 hover:border-slate-700 hover:translate-y-[-2px]'
      }`}
    >
      {active && <ActiveBadge accent="gold" />}

      <div>
        <div className="h-[80px] bg-slate-900/45 rounded-xl border border-slate-800/40 mb-2.5 lg:mb-1 overflow-hidden">
          <GameSnakePreview
            colors={preset.colors}
            bodyStyle={preset.shape}
            taperStyle={preset.taper}
            glow={false}
            width={320}
            height={80}
            segments={18}
            speed={1.2}
            scale={0.8}
            economy
          />
        </div>

        <div className="flex items-center gap-1 mb-0.5 justify-center">
          <h3 className="text-[11px] font-bold text-white tracking-tight group-hover:text-gold transition-colors leading-tight">
            {preset.name}
          </h3>
        </div>

        <p className="text-[11px] text-slate-500 text-center leading-snug lg:leading-tight mb-2.5 lg:mb-1 px-1">
          {preset.description}
        </p>
      </div>

      <button
        type="button"
        tabIndex={-1}
        className={`w-full py-1.5 lg:py-1 rounded-lg text-center text-[11px] lg:text-[11px] font-bold transition-all uppercase pointer-events-none ${
          active
            ? 'bg-bronze-dark/40 text-gold-bright border border-gold/20'
            : 'bg-slate-900 text-slate-300 group-hover:bg-primary group-hover:text-primary-foreground'
        }`}
      >
        {active ? 'Equipped' : 'Equip Skin'}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// SkinCard (premium manufactured skins) — derive visual variety from pattern
// ---------------------------------------------------------------------------

/** Map SkinPattern → visual props for the card preview (uses shared source of truth) */
function getSkinVisuals(item: Skin) {
  // Use shared function if the skin has a pattern
  const vis = getSkinVisualProps(item.id);
  if (vis) return vis;

  // No pattern → simple solid colors, smooth body
  const colors = [item.color];
  if (item.secondaryColor) colors.push(item.secondaryColor);
  return { colors, bodyStyle: 'smooth' as const, taperStyle: 'natural' as const, glow: false };
}

export function SkinCard({
  item,
  unlocked,
  active,
  canAfford,
  isPassSkin = false,
  onClick,
  equipLabel,
  accent,
  onMouseEnter,
}: {
  item: Skin;
  unlocked: boolean;
  active: boolean;
  canAfford: boolean;
  /** Pass-exclusive skin: cannot be purchased, only claimed from season pass. */
  isPassSkin?: boolean;
  onClick: () => void;
  equipLabel: string;
  accent: 'gold' | 'emerald';
  onMouseEnter?: () => void;
}) {
  // 2026-09-12: the 12 demo-registry skins render with the FAITHFUL demo
  // preview (live sim + ported demo renderer) — the generic GameSnakePreview
  // can only approximate these procedural skins, which is exactly the
  // "looks different from the demo" mismatch reported by the user.
  const demoDef = getDemoSkin(item.id);
  const vis = getSkinVisuals(item);
  const tierBadge = demoDef ? (
    <span
      className={`absolute top-1.5 left-1.5 lg:top-1 lg:left-1 border text-[11px] lg:text-[11px] font-bold px-2 py-0.5 lg:px-1.5 lg:py-0.5 rounded-full uppercase flex items-center gap-1 leading-none z-10 ${
        demoDef.tier === 'Legendary'
          ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
          : 'bg-bronze/15 text-bronze border-bronze/30'
      }`}
    >
      {demoDef.tier}
    </span>
  ) : null;

  return (
    <div
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      className={`p-3 lg:p-1.5 bg-slate-950 rounded-2xl border transition-all duration-300 cursor-pointer group hover:bg-slate-900 flex flex-col justify-between relative select-none ${
        active
          ? accent === 'emerald'
            ? 'border-emerald-500 shadow-lg shadow-emerald-950/60 ring-1 ring-emerald-500/25 translate-y-[-2px]'
            : 'border-gold shadow-lg shadow-gold-dark/60 ring-1 ring-gold/25 translate-y-[-2px]'
          : 'border-slate-800 hover:border-slate-700 hover:translate-y-[-2px]'
      }`}
    >
      {active ? (
        <ActiveBadge accent={accent} />
      ) : (
        !unlocked && <LockedBadge />
      )}
      {tierBadge}

      <div>
        <div className="h-[80px] bg-slate-900/45 rounded-xl border border-slate-800/40 mb-2.5 lg:mb-1 overflow-hidden">
          {demoDef ? (
            <DemoSkinPreview skin={demoDef} />
          ) : (
            <GameSnakePreview
              colors={vis.colors}
              bodyStyle={vis.bodyStyle}
              taperStyle={vis.taperStyle}
              glow={false}
              width={320}
              height={80}
              segments={18}
              speed={1.2}
              scale={0.8}
              economy
            />
          )}
        </div>

        <div className="flex items-center gap-1 mb-0.5 justify-center">
          <h3 className="text-[11px] font-bold text-white tracking-tight group-hover:text-gold transition-colors leading-tight">
            {item.name}
          </h3>
        </div>

        <p className="text-[11px] text-slate-500 text-center leading-snug lg:leading-tight mb-2.5 lg:mb-1 px-1">
          {item.description}
        </p>
      </div>

      {active ? (
        <button
          type="button"
          tabIndex={-1}
          className={`w-full py-1.5 lg:py-1 rounded-lg text-center text-[11px] lg:text-[11px] font-bold pointer-events-none uppercase ${
            accent === 'emerald'
              ? 'bg-emerald-950/40 text-emerald-400 border border-emerald-500/20'
              : 'bg-bronze-dark/40 text-gold-bright border border-gold/20'
          }`}
        >
          Equipped
        </button>
      ) : unlocked ? (
        <button
          type="button"
          tabIndex={-1}
          className="w-full py-1.5 lg:py-1 rounded-lg text-center text-[11px] lg:text-[11px] font-bold pointer-events-none uppercase bg-slate-900 text-slate-300 group-hover:bg-primary group-hover:text-primary-foreground"
        >
          {equipLabel}
        </button>
      ) : isPassSkin ? (
        <button
          type="button"
          tabIndex={-1}
          className="w-full py-1.5 lg:py-1 rounded-lg text-center text-[11px] lg:text-[11px] font-bold flex items-center justify-center gap-1 pointer-events-none bg-bronze/10 text-bronze border border-bronze/30 cursor-not-allowed"
        >
          <Crown className="w-2.5 h-2.5 lg:w-3 lg:h-3" /> Claim from Pass
        </button>
      ) : (
        <button
          type="button"
          tabIndex={-1}
          className={`w-full py-1.5 lg:py-1 rounded-lg text-center text-[11px] lg:text-[11px] font-bold flex items-center justify-center gap-1 pointer-events-none ${
            canAfford
              ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20 group-hover:bg-amber-500 group-hover:text-slate-950 font-black'
              : 'bg-slate-900/40 text-slate-500 cursor-not-allowed'
          }`}
        >
          <Sparkles className="w-2.5 h-2.5 lg:w-3 lg:h-3 animate-pulse" /> Unlock ({item.cost}{' '}
          Chips)
        </button>
      )}
    </div>
  );
}
