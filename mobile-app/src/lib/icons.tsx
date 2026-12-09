// ============================================================================
// icons.tsx — inline SVG icon set (lucide-react parity for the native shell)
// ============================================================================
// The web shell renders lucide-react icons (bottom-tab-bar.tsx, more-menu.tsx,
// page.tsx header, auth-gate.tsx, settings-section.tsx). react-native-svg
// renders the SAME 24×24 / strokeWidth-2 / round-cap geometry here so the
// native shell matches the website pixel-for-pixel.
// Brand logos (Google / Facebook / Apple) copy the exact SVG paths the web
// auth-gate.tsx uses for its 3-column social grid.

import React from 'react';
import Svg, { Circle, Line, Path, Polygon, Polyline, Rect } from 'react-native-svg';
import type { StyleProp, ViewStyle } from 'react-native';

export interface IconProps {
  size?: number;
  /** Stroke color. Callers pass explicit colors (RN has no currentColor). */
  color?: string;
  strokeWidth?: number;
  /** Fill override — the web's `fill-amber-500` (header streak flame) needs it. */
  fill?: string;
  style?: StyleProp<ViewStyle>;
}

type IconNode = React.ReactElement;

const DEFAULT_COLOR = '#F5F5F0';

/** Wrap lucide geometry in a <Svg> with the shared 24×24 stroke defaults. */
function createIcon(node: (color: string) => IconNode, filledDots = false) {
  return function Icon({ size = 24, color = DEFAULT_COLOR, strokeWidth = 2, fill, style }: IconProps) {
    return (
      <Svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill={fill ?? (filledDots ? color : 'none')}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        style={style}
      >
        {node(color)}
      </Svg>
    );
  };
}

// ── Bottom tab bar (web layout/bottom-tab-bar.tsx) ──────────────────────────

export const LayoutDashboardIcon = createIcon(() => (
  <>
    <Rect width="7" height="9" x="3" y="3" rx="1" />
    <Rect width="7" height="5" x="14" y="3" rx="1" />
    <Rect width="7" height="9" x="14" y="12" rx="1" />
    <Rect width="7" height="5" x="3" y="16" rx="1" />
  </>
));

export const SwordsIcon = createIcon(() => (
  <>
    <Polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5" />
    <Line x1="13" x2="19" y1="19" y2="13" />
    <Line x1="16" x2="20" y1="16" y2="20" />
    <Line x1="19" x2="21" y1="21" y2="19" />
    <Polyline points="14.5 6.5 18 3 21 3 21 6 17.5 10" />
    <Line x1="5" x2="9" y1="14" y2="18" />
    <Line x1="7" x2="4" y1="17" y2="20" />
    <Line x1="3" x2="5" y1="19" y2="21" />
  </>
));

export const ShieldCheckIcon = createIcon(() => (
  <>
    <Path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
    <Path d="m9 12 2 2 4-4" />
  </>
));

export const CrownIcon = createIcon(() => (
  <>
    <Path d="M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.735H5.81a1 1 0 0 1-.957-.735L2.02 6.02a.5.5 0 0 1 .798-.52l4.276 3.664a1 1 0 0 0 1.516-.294z" />
    <Path d="M5 21h14" />
  </>
));

export const LayoutGridIcon = createIcon(() => (
  <>
    <Rect width="7" height="7" x="3" y="3" rx="1" />
    <Rect width="7" height="7" x="14" y="3" rx="1" />
    <Rect width="7" height="7" x="14" y="14" rx="1" />
    <Rect width="7" height="7" x="3" y="14" rx="1" />
  </>
));

// ── More menu (web layout/more-menu.tsx) ─────────────────────────────────────

export const XIcon = createIcon(() => (
  <>
    <Path d="M18 6 6 18" />
    <Path d="m6 6 12 12" />
  </>
));

export const ShoppingBagIcon = createIcon(() => (
  <>
    <Path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
    <Path d="M3 6h18" />
    <Path d="M16 10a4 4 0 0 1-8 0" />
  </>
));

export const UserIcon = createIcon(() => (
  <>
    <Path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
    <Circle cx="12" cy="7" r="4" />
  </>
));

export const GiftIcon = createIcon(() => (
  <>
    <Rect x="3" y="8" width="18" height="4" rx="1" />
    <Path d="M12 8v13" />
    <Path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
    <Path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5" />
  </>
));

export const TrophyIcon = createIcon(() => (
  <>
    <Path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
    <Path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
    <Path d="M4 22h16" />
    <Path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
    <Path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
    <Path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
  </>
));

export const AwardIcon = createIcon(() => (
  <>
    <Circle cx="12" cy="8" r="6" />
    <Path d="M15.477 12.89 16.5 21l-4.5-2.5L7.5 21l1.023-8.109" />
  </>
));

export const ShieldIcon = createIcon(() => (
  <Path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
));

export const SparklesIcon = createIcon(() => (
  <>
    <Path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
    <Path d="M20 3v4" />
    <Path d="M22 5h-4" />
  </>
));

export const FilmIcon = createIcon(() => (
  <>
    <Rect width="18" height="18" x="3" y="3" rx="2" />
    <Path d="M7 3v18" />
    <Path d="M3 7.5h4" />
    <Path d="M3 12h18" />
    <Path d="M3 16.5h4" />
    <Path d="M17 3v18" />
    <Path d="M17 7.5h4" />
    <Path d="M17 16.5h4" />
  </>
));

export const UsersIcon = createIcon(() => (
  <>
    <Path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <Circle cx="9" cy="7" r="4" />
    <Path d="M22 21v-2a4 4 0 0 0-3-3.87" />
    <Path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </>
));

// ── Header (web page.tsx:746-878) ────────────────────────────────────────────

export const CoinsIcon = createIcon(() => (
  <>
    <Circle cx="8" cy="8" r="6" />
    <Path d="M18.09 10.37A6 6 0 1 1 10.34 18" />
    <Path d="M7 6h1v4" />
    <Path d="m16.71 13.88.7.71-2.82 2.82" />
  </>
));

/** lucide `target` — concentric rings (web hof/my-hof-tab.tsx next-milestone icon). */
export const TargetIcon = createIcon(() => (
  <>
    <Circle cx="12" cy="12" r="10" />
    <Circle cx="12" cy="12" r="6" />
    <Circle cx="12" cy="12" r="2" />
  </>
));

export const TicketIcon = createIcon(() => (
  <>
    <Path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
    <Path d="M13 5v2" />
    <Path d="M13 17v2" />
    <Path d="M13 11v2" />
  </>
));

export const MoreHorizontalIcon = createIcon(
  () => (
    <>
      <Circle cx="12" cy="12" r="1" />
      <Circle cx="19" cy="12" r="1" />
      <Circle cx="5" cy="12" r="1" />
    </>
  ),
  true,
);

export const BookOpenIcon = createIcon(() => (
  <>
    <Path d="M12 7v14" />
    <Path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
  </>
));

export const SettingsIcon = createIcon(() => (
  <>
    <Path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.24a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.24a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.24a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.24a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
    <Circle cx="12" cy="12" r="3" />
  </>
));

export const LogOutIcon = createIcon(() => (
  <>
    <Path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <Polyline points="16 17 21 12 16 7" />
    <Line x1="21" x2="9" y1="12" y2="12" />
  </>
));

export const ChevronLeftIcon = createIcon(() => <Path d="m15 18-6-6 6-6" />);

export const SunIcon = createIcon(() => (
  <>
    <Circle cx="12" cy="12" r="4" />
    <Path d="M12 2v2" />
    <Path d="M12 20v2" />
    <Path d="m4.93 4.93 1.41 1.41" />
    <Path d="m17.66 17.66 1.41 1.41" />
    <Path d="M2 12h2" />
    <Path d="M20 12h2" />
    <Path d="m6.34 17.66-1.41 1.41" />
    <Path d="m19.07 4.93-1.41 1.41" />
  </>
));

export const MoonIcon = createIcon(() => <Path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />);

// ── Auth (web auth-gate.tsx) ─────────────────────────────────────────────────

export const LogInIcon = createIcon(() => (
  <>
    <Path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
    <Polyline points="10 17 15 12 10 7" />
    <Line x1="15" x2="3" y1="12" y2="12" />
  </>
));

export const UserPlusIcon = createIcon(() => (
  <>
    <Path d="M2 21a8 8 0 0 1 13.292-6" />
    <Circle cx="10" cy="8" r="5" />
    <Path d="M19 16v6" />
    <Path d="M22 19h-6" />
  </>
));

export const GhostIcon = createIcon(() => (
  <>
    <Path d="M9 10h.01" />
    <Path d="M15 10h.01" />
    <Path d="M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8Z" />
  </>
));

export const MailIcon = createIcon(() => (
  <>
    <Rect width="20" height="16" x="2" y="4" rx="2" />
    <Path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
  </>
));

export const KeyRoundIcon = createIcon(() => (
  <>
    <Path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z" />
    <Circle cx="16.5" cy="7.5" r=".5" fill={DEFAULT_COLOR} />
  </>
));

export const EyeIcon = createIcon(() => (
  <>
    <Path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
    <Circle cx="12" cy="12" r="3" />
  </>
));

export const EyeOffIcon = createIcon(() => (
  <>
    <Path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" />
    <Path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" />
    <Path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" />
    <Path d="m2 2 20 20" />
  </>
));

export const ZapIcon = createIcon(() => (
  <Path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z" />
));

// U9 — lucide CircleDot: outer ring r=10 (stroke) + inner r=1 (the 2px
// stroke on r=1 renders as the filled center dot, same as lucide-react).
// lucide Filter: funnel polygon
export const FilterIcon = createIcon(() => (
  <Path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z" />
));

// lucide Skull: jaw bar, nose triangle, skull dome arc + two eye dots
export const SkullIcon = createIcon(() => (
  <>
    <Path d="M8 20v2h8v-2" />
    <Path d="m12.5 17-.5-1-.5 1h1z" />
    <Path d="M16 20a2 2 0 0 0 1.56-3.25 8 8 0 1 0-11.12 0A2 2 0 0 0 8 20" />
    <Circle cx="9" cy="12" r="1" />
    <Circle cx="15" cy="12" r="1" />
  </>
));

export const CircleDotIcon = createIcon(() => (
  <>
    <Circle cx="12" cy="12" r="10" />
    <Circle cx="12" cy="12" r="1" />
  </>
));

// Web play buttons use <Play className="fill-current" /> (arena-selector :634/:766) —
// a SOLID triangle (white in dark, #0f172a in light). The stroke-only outline
// was nearly invisible at 12px on the amber gradients. filledDots=true → fill=color.
export const PlayIcon = createIcon(() => <Polygon points="6 3 20 12 6 21 6 3" />, true);

// ── Dashboard (web page.tsx DashboardChallenges + mobile hero) ───────────────

export const ListTodoIcon = createIcon(() => (
  <>
    <Rect x="3" y="5" width="6" height="6" rx="1" />
    <Path d="m3 17 2 2 4-4" />
    <Path d="M13 6h8" />
    <Path d="M13 12h8" />
    <Path d="M13 18h8" />
  </>
));

export const SunriseIcon = createIcon(() => (
  <>
    <Path d="M12 2v8" />
    <Path d="m4.93 10.93 1.41 1.41" />
    <Path d="M2 18h2" />
    <Path d="M20 18h2" />
    <Path d="m19.07 10.93-1.41 1.41" />
    <Path d="M22 22H2" />
    <Path d="m8 6 4-4 4 4" />
    <Path d="M16 18a4 4 0 0 0-8 0" />
  </>
));

export const StarIcon = createIcon(() => (
  <Path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2 2 0 0 0-.506 1.759l.862 5.102a.53.53 0 0 1-.771.56l-4.618-2.428a2 2 0 0 0-1.973 0L6.28 21.35a.53.53 0 0 1-.77-.56l.861-5.102a2 2 0 0 0-.506-1.759L2.23 10.294a.53.53 0 0 1 .294-.906l5.165-.755a2.123 2.123 0 0 0 1.597-1.16z" />
));

// ── Leaderboards tabs (web panels/leaderboards.tsx:689-695 — panel parity) ───

export const GlobeIcon = createIcon(() => (
  <>
    <Circle cx="12" cy="12" r="10" />
    <Path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" />
    <Path d="M2 12h20" />
  </>
));

export const MapPinIcon = createIcon(() => (
  <>
    <Path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" />
    <Circle cx="12" cy="10" r="3" />
  </>
));

export const MedalIcon = createIcon(() => (
  <>
    <Path d="M7.21 15 2.66 7.14a2 2 0 0 1 .13-2.2L4.4 2.6A2 2 0 0 1 6 2h12a2 2 0 0 1 1.6.8l1.6 2.34a2 2 0 0 1 .13 2.2L16.79 15" />
    <Path d="M11 12 5.12 2.2" />
    <Path d="m13 12 5.88-9.8" />
    <Path d="M8 7h8" />
    <Circle cx="12" cy="17" r="5" />
    <Path d="M12 18v-2h-.5" />
  </>
));

export const RefreshCwIcon = createIcon(() => (
  <>
    <Path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
    <Path d="M21 3v5h-5" />
    <Path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
    <Path d="M8 16H3v5" />
  </>
));

// ── Settings sections (web settings-section.tsx) ─────────────────────────────

export const BugIcon = createIcon(() => (
  <>
    <Path d="m8 2 1.88 1.88" />
    <Path d="M14.12 3.88 16 2" />
    <Path d="M9 7.13v-1a3.003 3.003 0 1 1 6 0v1" />
    <Path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6" />
    <Path d="M12 20v-9" />
    <Path d="M6.53 9C4.6 8.8 3 7.1 3 5" />
    <Path d="M6 13.12H3" />
    <Path d="M21 12h-3" />
    <Path d="M21 19h-3" />
    <Path d="M3 19h3" />
  </>
));

export const Volume2Icon = createIcon(() => (
  <>
    <Path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z" />
    <Path d="M16 9a5 5 0 0 1 0 6" />
    <Path d="M19.364 18.364a9 9 0 0 0 0-12.728" />
  </>
));

export const Gamepad2Icon = createIcon(() => (
  <>
    <Line x1="6" x2="10" y1="11" y2="11" />
    <Line x1="8" x2="8" y1="9" y2="13" />
    <Line x1="15" x2="15.01" y1="12" y2="12" />
    <Line x1="18" x2="18.01" y1="10" y2="10" />
    <Path d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z" />
  </>
));

export const SmartphoneIcon = createIcon(() => (
  <>
    <Rect width="14" height="20" x="5" y="2" rx="2" ry="2" />
    <Path d="M12 18h.01" />
  </>
));

export const RotateCwIcon = createIcon(() => (
  <>
    <Path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
    <Path d="M21 3v5h-5" />
  </>
));

export const Trash2Icon = createIcon(() => (
  <>
    <Path d="M3 6h18" />
    <Path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
    <Path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    <Line x1="10" x2="10" y1="11" y2="17" />
    <Line x1="14" x2="14" y1="11" y2="17" />
  </>
));

export const InfoIcon = createIcon(() => (
  <>
    <Circle cx="12" cy="12" r="10" />
    <Path d="M12 16v-4" />
    <Path d="M12 8h.01" />
  </>
));

export const CheckIcon = createIcon(() => <Path d="M20 6 9 17l-5-5" />);

export const CopyIcon = createIcon(() => (
  <>
    <Rect width="14" height="14" x="8" y="8" rx="2" />
    <Path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
  </>
));

// ── Brand logos (web auth-gate.tsx social grid — exact same SVG paths) ───────

export function GoogleLogo({ size = 14, style }: { size?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" style={style}>
      <Path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
        fill="#4285F4"
      />
      <Path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        fill="#34A853"
      />
      <Path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
        fill="#FBBC05"
      />
      <Path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        fill="#EA4335"
      />
    </Svg>
  );
}

export function FacebookLogo({ size = 14, style }: { size?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" style={style}>
      <Path
        fill="#1877F2"
        d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"
      />
    </Svg>
  );
}

export function AppleLogo({ size = 14, color = '#F5F5F0', style }: { size?: number; color?: string; style?: StyleProp<ViewStyle> }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" style={style}>
      <Path
        fill={color}
        d="M17.05 20.28c-.98.95-2.05.88-3.08.4-1.09-.5-2.08-.48-3.24 0-1.44.62-2.2.44-3.06-.4C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z"
      />
    </Svg>
  );
}

// ── Profile header icons (web player-profile.tsx lucide set) ────────────────
// lucide "edit-3"/Edit2 — web uses Edit2 for the Edit-Identity pencil.
export const Edit2Icon = createIcon(() => (
  <Path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
));

// lucide "circle-user-round" — Generate Profile Card button icon.
export const UserCircleIcon = createIcon(() => (
  <>
    <Path d="M18 20a6 6 0 0 0-12 0" />
    <Circle cx="12" cy="10" r="4" />
    <Circle cx="12" cy="12" r="10" />
  </>
));

// lucide "link" — referral code chip.
export const LinkIcon = createIcon(() => (
  <>
    <Path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <Path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </>
));

// lucide "calendar" — member-since row.
export const CalendarIcon = createIcon(() => (
  <>
    <Rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
    <Line x1="16" x2="16" y1="2" y2="6" />
    <Line x1="8" x2="8" y1="2" y2="6" />
    <Line x1="3" x2="21" y1="10" y2="10" />
  </>
));

// lucide "timer" — last-active row.
export const TimerIcon = createIcon(() => (
  <>
    <Line x1="10" x2="14" y1="2" y2="2" />
    <Line x1="12" x2="15" y1="14" y2="11" />
    <Circle cx="12" cy="14" r="8" />
  </>
));

// lucide "flag" — championships NATIONAL scope tab (web standings-table.tsx:420).
export const FlagIcon = createIcon(() => (
  <>
    <Path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
    <Line x1="4" x2="4" y1="22" y2="15" />
  </>
));

// lucide "lock" — Elite Required / Leader-only states.
export const LockIcon = createIcon(() => (
  <>
    <Rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
    <Path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </>
));

// lucide "inbox" — leaderboards empty state (web leaderboards.tsx:152).
export const InboxIcon = createIcon(() => (
  <>
    <Polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
    <Path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
  </>
));

// lucide "landmark" — profile Total Winnings stat card (web stat-card.tsx).
export const LandmarkIcon = createIcon(() => (
  <>
    <Line x1="3" x2="21" y1="22" y2="22" />
    <Line x1="6" x2="6" y1="18" y2="11" />
    <Line x1="10" x2="10" y1="18" y2="11" />
    <Line x1="14" x2="14" y1="18" y2="11" />
    <Line x1="18" x2="18" y1="18" y2="11" />
    <Polygon points="12 2 20 7 4 7" />
  </>
));

// lucide "gauge" — settings roadmap row.
export const GaugeIcon = createIcon(() => (
  <>
    <Path d="m12 14 4-4" />
    <Path d="M3.34 19a10 10 0 1 1 17.32 0" />
  </>
));

// lucide "music" — settings autoplay footnote.
export const MusicIcon = createIcon(() => (
  <>
    <Path d="M9 18V5l12-2v13" />
    <Circle cx="6" cy="18" r="3" />
    <Circle cx="18" cy="16" r="3" />
  </>
));

// ── Panel parity icons (PWA station spec — lucide geometry ports) ───────────

// lucide "backpack" — shop inventory tab.
export const BackpackIcon = createIcon(() => (
  <>
    <Path d="M4 10a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z" />
    <Path d="M9 6a4 4 0 0 1 8 0" />
    <Path d="M8 21v-5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v5" />
    <Path d="M8 10h8" />
  </>
));

// lucide "wallpaper" — shop backgrounds tab.
export const WallpaperIcon = createIcon(() => (
  <>
    <Rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
    <Path d="M3 15a18 18 0 0 0 18 0" />
    <Path d="m10 10 3-3 3 3" />
    <Circle cx="15" cy="15" r="0.5" />
  </>
));

// lucide "circle-check" (CheckCircle2) — equipped check / list checks.
export const CheckCircle2Icon = createIcon(() => (
  <>
    <Circle cx="12" cy="12" r="10" />
    <Path d="m9 12 2 2 4-4" />
  </>
));

// lucide "flame" — daily-streak claim CTA + tab icon.
export const FlameIcon = createIcon(() => (
  <Path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />
));

// lucide "snowflake" — streak freeze.
export const SnowflakeIcon = createIcon(() => (
  <>
    <Line x1="2" x2="22" y1="12" y2="12" />
    <Line x1="12" x2="12" y1="2" y2="22" />
    <Path d="m20 16-4-4 4-4" />
    <Path d="m4 8 4 4-4 4" />
    <Path d="m16 4-4 4-4-4" />
    <Path d="m8 20 4-4 4 4" />
  </>
));

// lucide "clock" — cooldown / pending states.
export const ClockIcon = createIcon(() => (
  <>
    <Circle cx="12" cy="12" r="10" />
    <Polyline points="12 6 12 12 16 14" />
  </>
));

// lucide "radio" — LIVE badge (pulsing waves).
export const RadioIcon = createIcon(() => (
  <>
    <Path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9" />
    <Path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5" />
    <Circle cx="12" cy="12" r="2" />
    <Path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5" />
    <Path d="M19.1 4.9C23 8.8 23 15.1 19.1 19.1" />
  </>
));

// lucide "thumbs-up" — clip votes.
export const ThumbsUpIcon = createIcon(() => (
  <>
    <Path d="M7 10v12" />
    <Path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8a2 2 0 0 1-1.92 1.44H4a2 2 0 0 1-2-2V12a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" />
  </>
));

// lucide "thumbs-down" — clip votes.
export const ThumbsDownIcon = createIcon(() => (
  <>
    <Path d="M17 14V2" />
    <Path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8a2 2 0 0 1 1.92-1.44h9.58a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z" />
  </>
));

// lucide "grid-3x3" — clips "View All" tile.
export const Grid3X3Icon = createIcon(() => (
  <>
    <Rect width="18" height="18" x="3" y="3" rx="2" />
    <Path d="M3 9h18" />
    <Path d="M3 15h18" />
    <Path d="M9 3v18" />
    <Path d="M15 3v18" />
  </>
));

// lucide "shield-alert" — store legal footnote.
export const ShieldAlertIcon = createIcon(() => (
  <>
    <Path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
    <Line x1="12" x2="12" y1="8" y2="12" />
    <Line x1="12" x2="12.01" y1="16" y2="16" />
  </>
));

// lucide "user-minus" — following tab icon.
export const UserMinusIcon = createIcon(() => (
  <>
    <Path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <Circle cx="9" cy="7" r="4" />
    <Line x1="22" x2="16" y1="11" y2="11" />
  </>
));

// lucide "youtube" — clips platform tab.
export const YoutubeIcon = createIcon(() => (
  <>
    <Path d="M2.5 17a24.12 24.12 0 0 1 0-10 2 2 0 0 1 1.4-1.4 49.56 49.56 0 0 1 16.2 0A2 2 0 0 1 21.5 7a24.12 24.12 0 0 1 0 10 2 2 0 0 1-1.4 1.4 49.55 49.55 0 0 1-16.2 0A2 2 0 0 1 2.5 17" />
    <Path d="m10 15 5-3-5-3z" />
  </>
));

// lucide "instagram" — clips platform tab.
export const InstagramIcon = createIcon(() => (
  <>
    <Rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
    <Path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
    <Line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
  </>
));

// lucide "ban" — blocked players.
export const BanIcon = createIcon(() => (
  <>
    <Circle cx="12" cy="12" r="10" />
    <Path d="m4.9 4.9 14.2 14.2" />
  </>
));

// lucide "chevron-down" / "chevron-up" / "chevron-right" — collapsibles.
export const ChevronDownIcon = createIcon(() => (
  <Path d="m6 9 6 6 6-6" />
));
export const ChevronUpIcon = createIcon(() => (
  <Path d="m18 15-6-6-6 6" />
));
export const ChevronRightIcon = createIcon(() => (
  <Path d="m9 18 6-6-6-6" />
));

// lucide "loader" (Loader2) — busy spinners.
export const LoaderIcon = createIcon(() => (
  <>
    <Line x1="12" x2="12" y1="2" y2="6" />
    <Line x1="12" x2="12" y1="18" y2="22" />
    <Line x1="4.93" x2="7.76" y1="4.93" y2="7.76" />
    <Line x1="16.24" x2="19.07" y1="16.24" y2="19.07" />
    <Line x1="2" x2="6" y1="12" y2="12" />
    <Line x1="18" x2="22" y1="12" y2="12" />
    <Line x1="4.93" x2="7.76" y1="19.07" y2="16.24" />
    <Line x1="16.24" x2="19.07" y1="7.76" y2="4.93" />
  </>
));

// lucide "search" — search inputs.
export const SearchIcon = createIcon(() => (
  <>
    <Circle cx="11" cy="11" r="8" />
    <Path d="m21 21-4.3-4.3" />
  </>
));

// lucide "history" — archives / history tabs.
export const HistoryIcon = createIcon(() => (
  <>
    <Path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <Path d="M3 3v5h5" />
    <Path d="M12 7v5l4 2" />
  </>
));

// lucide "credit-card" — store purchase CTA.
export const CreditCardIcon = createIcon(() => (
  <>
    <Rect width="20" height="14" x="2" y="5" rx="2" />
    <Line x1="2" x2="22" y1="10" y2="10" />
  </>
));

// lucide "external-link" — inspect-player buttons.
export const ExternalLinkIcon = createIcon(() => (
  <>
    <Path d="M15 3h6v6" />
    <Path d="M10 14 21 3" />
    <Path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
  </>
));

// lucide "crosshair" — rivals / find-me.
export const CrosshairIcon = createIcon(() => (
  <>
    <Circle cx="12" cy="12" r="10" />
    <Line x1="22" x2="18" y1="12" y2="12" />
    <Line x1="6" x2="2" y1="12" y2="12" />
    <Line x1="12" x2="12" y1="6" y2="2" />
    <Line x1="12" x2="12" y1="22" y2="18" />
  </>
));

// lucide "share-2" — invite share CTA.
export const Share2Icon = createIcon(() => (
  <>
    <Circle cx="18" cy="5" r="3" />
    <Circle cx="6" cy="12" r="3" />
    <Circle cx="18" cy="19" r="3" />
    <Line x1="8.59" x2="15.42" y1="13.51" y2="17.49" />
    <Line x1="15.41" x2="8.59" y1="6.51" y2="10.49" />
  </>
));

// lucide "send" — Gift +25c button (web friends-tab.tsx:198 Send icon).
export const SendIcon = createIcon(() => (
  <>
    <Path d="m22 2-7 20-4-9-9-4Z" />
    <Path d="M22 2 11 13" />
  </>
));

// lucide "trending-up" — clan stats tab.
export const TrendingUpIcon = createIcon(() => (
  <>
    <Polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
    <Polyline points="16 7 22 7 22 13" />
  </>
));

// lucide "scroll-text" — clan chronicle tab.
export const ScrollTextIcon = createIcon(() => (
  <>
    <Path d="M15 12h-5" />
    <Path d="M15 8h-5" />
    <Path d="M19 17V5a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2z" />
    <Path d="M19 17h-2a2 2 0 0 0-2 2" />
  </>
));

// lucide "plus" — share-clip CTA.
export const PlusIcon = createIcon(() => (
  <>
    <Path d="M5 12h14" />
    <Path d="M12 5v14" />
  </>
));

// lucide "activity" — championship hero badge.
export const ActivityIcon = createIcon(() => (
  <Polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
));

// lucide "alert-triangle" — danger zone (player-profile delete-account.tsx).
export const AlertTriangleIcon = createIcon(() => (
  <>
    <Path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
    <Path d="M12 9v4" />
    <Path d="M12 17h.01" />
  </>
));

// lucide "compass" — arena sector / extraction-rate icon (player-profile).
export const CompassIcon = createIcon(() => (
  <>
    <Circle cx="12" cy="12" r="10" />
    <Polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
  </>
));
