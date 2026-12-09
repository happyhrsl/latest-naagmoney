'use client';

import { useState, useEffect, useRef } from 'react';
import { CheckCircle2 } from 'lucide-react';
import {
  BACKGROUND_THEMES,
  drawBackgroundSample,
  type BackgroundTheme,
} from '@/lib/snake/backgrounds';

// ---------------------------------------------------------------------------
// Backgrounds — arena background theme picker (Identity Workshop tab row)
// All 58 themes are free and fully static (zero per-frame animation).
// Swatches render through the SAME painters as gameplay → true WYSIWYG.
// ---------------------------------------------------------------------------

interface BackgroundsSectionProps {
  activeBackground: string;
  onEquip: (backgroundId: string) => void;
}

function BackgroundSwatch({ theme }: { theme: BackgroundTheme }) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    // Draw once on mount — themes are fully static, no redraws needed.
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w === 0 || h === 0) return;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawBackgroundSample(ctx, theme, w, h);
  }, [theme]);

  return (
    <canvas
      ref={ref}
      className="w-full h-20 lg:h-14 rounded-lg block"
      style={{ backgroundColor: theme.base.colors[0] || '#0a0a0f' }}
    />
  );
}

export function BackgroundsSection({ activeBackground, onEquip }: BackgroundsSectionProps) {
  const [filter, setFilter] = useState<'all' | 'light' | 'dark' | 'vibrant'>('all');

  const counts = {
    all: BACKGROUND_THEMES.length,
    light: BACKGROUND_THEMES.filter((t) => t.category === 'light').length,
    dark: BACKGROUND_THEMES.filter((t) => t.category === 'dark').length,
    vibrant: BACKGROUND_THEMES.filter((t) => t.category === 'vibrant').length,
  };

  const visibleThemes =
    filter === 'all'
      ? BACKGROUND_THEMES
      : BACKGROUND_THEMES.filter((t) => t.category === filter);

  return (
    <div className="animate-fade-in">
      {/* Header note */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3 lg:mb-2">
        <div>
          <h3 className="text-sm lg:text-xs font-bold font-sans text-slate-100 flex items-center gap-2">
            Arena Backgrounds
            <span className="text-[10px] font-bold text-teal-400 bg-teal-500/10 border border-teal-500/30 rounded px-1.5 py-0.5">
              FREE · {BACKGROUND_THEMES.length}
            </span>
          </h3>
          <p className="text-xs lg:text-[11px] text-slate-400 font-sans mt-0.5">
            Fully static themes — zero performance cost. Tint the arena floor, boundary ring and minimap accent.
          </p>
        </div>
      </div>

      {/* Category filter tabs */}
      <div className="flex items-center gap-1.5 mb-3 overflow-x-auto pb-1 scrollbar-none">
        {(['all', 'light', 'dark', 'vibrant'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilter(tab)}
            className={`px-3 py-1 rounded-full text-xs font-semibold capitalize transition-all cursor-pointer ${
              filter === tab
                ? 'bg-teal-500 text-slate-950 font-bold shadow-sm'
                : 'bg-slate-800/80 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
          >
            {tab} ({counts[tab]})
          </button>
        ))}
      </div>

      {/* Theme grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-1 max-h-[60vh] overflow-y-auto pr-1">
        {visibleThemes.map((theme) => {
          const active = theme.id === activeBackground;
          return (
            <button
              key={theme.id}
              type="button"
              onClick={() => onEquip(theme.id)}
              className={`group relative text-left rounded-xl border p-2 lg:p-1 transition-all cursor-pointer ${
                active
                  ? 'border-teal-500 bg-teal-500/10 shadow-md ring-1 ring-teal-500/40'
                  : 'border-slate-800 bg-slate-900/60 hover:border-slate-600 hover:bg-slate-900'
              }`}
            >
              <div className="overflow-hidden rounded-lg border border-slate-950/60 shadow-inner">
                <BackgroundSwatch theme={theme} />
              </div>
              <div className="flex items-center justify-between mt-2 lg:mt-1 px-0.5">
                <span className="text-xs lg:text-[11px] font-bold font-sans text-slate-200 truncate">
                  {theme.name}
                </span>
                {active && (
                  <CheckCircle2 className="w-4 h-4 lg:w-3 lg:h-3 text-teal-400 shrink-0" />
                )}
              </div>
              {/* Accent chip — mirrors the theme's boundary/minimap tint */}
              <span
                className="absolute top-3 right-3 lg:top-2 lg:right-2 w-3.5 h-3.5 lg:w-2.5 lg:h-2.5 rounded-full border border-slate-950/60 shadow-sm"
                style={{ backgroundColor: `rgb(${theme.accentRgb})` }}
                title="Boundary ring tint"
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}
