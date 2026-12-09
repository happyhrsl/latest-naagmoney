'use client';

import type { LucideIcon } from 'lucide-react';

interface PanelTabBtnProps {
  active: boolean;
  onClick: () => void;
  icon: LucideIcon;
  label: string;
  /** Tailwind color name without slash — e.g. 'violet', 'amber', 'emerald', 'indigo', 'yellow'. Default: 'indigo' */
  color?: string;
  /** Optional counter badge (rose pill) — e.g. pending friend requests. Hidden when 0/undefined. */
  badge?: number;
}

// Tailwind color palette: {color}-300 for text, {color}-500 for bg/border
const COLOR_MAP: Record<string, { text: string; base: string }> = {
  red:     { text: '#fca5a5', base: '#ef4444' },
  orange:  { text: '#fdba74', base: '#f97316' },
  amber:   { text: '#fcd34d', base: '#f59e0b' },
  yellow:  { text: '#fde047', base: '#eab308' },
  lime:    { text: '#bef264', base: '#84cc16' },
  green:   { text: '#86efac', base: '#22c55e' },
  emerald: { text: '#6ee7b7', base: '#10b981' },
  teal:    { text: '#5eead4', base: '#14b8a6' },
  cyan:    { text: '#A37D4D', base: '#7A5F3A' },
  sky:     { text: '#E8C547', base: '#D4AF37' },
  blue:    { text: '#94A3B8', base: '#64748B' },
  indigo:  { text: '#E8C547', base: '#D4AF37' },
  violet:  { text: '#A37D4D', base: '#7A5F3A' },
  purple:  { text: '#A37D4D', base: '#7A5F3A' },
  fuchsia: { text: '#f0abfc', base: '#d946ef' },
  pink:    { text: '#f9a8d4', base: '#ec4899' },
  rose:    { text: '#fda4af', base: '#f43f5e' },
};

/**
 * Shared panel tab button used across all panel components.
 * Replaces inline TabBtn / HoFTabBtn / SubTabBtn / ClanTabBtn.
 */
export function PanelTabBtn({
  active,
  onClick,
  icon: Icon,
  label,
  color = 'indigo',
  badge,
}: PanelTabBtnProps) {
  const c = COLOR_MAP[color] ?? COLOR_MAP.indigo;

  return (
    <button
      type="button"
      onClick={onClick}
      data-active={active ? 'true' : 'false'}
      className={
        'va-panel-tab-btn flex items-center gap-1 sm:gap-1.5 px-2 py-1 sm:px-3 sm:py-1.5 rounded-lg text-[10px] sm:text-xs font-bold transition border whitespace-nowrap ' +
        (active
          ? ''
          : 'text-slate-500 hover:text-slate-300 border-transparent')
      }
      style={
        active
          ? {
              backgroundColor: c.base + '33',   /* ~20% opacity */
              borderColor: c.base + '66',        /* ~40% opacity */
              color: c.text,
              borderWidth: '1px',
            }
          : undefined
      }
    >
      <Icon className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
      {label}
      {typeof badge === 'number' && badge > 0 && (
        <span className="min-w-[14px] h-3.5 px-0.5 sm:min-w-[16px] sm:h-4 sm:px-1 rounded-full bg-rose-500 text-white text-[8px] sm:text-[9px] font-bold flex items-center justify-center" title={`${badge} pending`}>
          {badge > 99 ? '99+' : badge}
        </span>
      )}
    </button>
  );
}
