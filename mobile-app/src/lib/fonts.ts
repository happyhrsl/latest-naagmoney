// ============================================================================
// fonts.ts — Geist Sans + Geist Mono (web parity: next/font loads Geist for
// ALL UI text and Geist Mono for HUD/numbers — web src/app/layout.tsx:9-17)
// ============================================================================
// The @expo-google-fonts packages ship one TTF per weight; each TTF must be
// registered under its own family name, so RN `fontWeight` alone cannot pick
// the right cut. The sansFamily()/monoFamily() helpers resolve a CSS-style
// fontWeight (the values the web uses) to the matching loaded family so the
// rendered weights match naagmoney.com exactly.

import { useFonts } from '@expo-google-fonts/geist';
import { useFonts as useMonoFonts } from '@expo-google-fonts/geist-mono';
import {
  Geist_400Regular,
  Geist_500Medium,
  Geist_600SemiBold,
  Geist_700Bold,
  Geist_800ExtraBold,
  Geist_900Black,
} from '@expo-google-fonts/geist';
import {
  GeistMono_400Regular,
  GeistMono_500Medium,
  GeistMono_700Bold,
  GeistMono_800ExtraBold,
  GeistMono_900Black,
} from '@expo-google-fonts/geist-mono';

/** Default UI typeface — Geist Sans regular (web --font-geist-sans). */
export const SANS = 'Geist_400Regular';

/** HUD / numeric typeface — Geist Mono regular (web --font-geist-mono). */
export const MONO = 'GeistMono_400Regular';

const SANS_WEIGHT_MAP: Record<string, string> = {
  '100': SANS,
  '200': SANS,
  '300': SANS,
  '400': SANS,
  normal: SANS,
  '500': 'Geist_500Medium',
  '600': 'Geist_600SemiBold',
  '700': 'Geist_700Bold',
  bold: 'Geist_700Bold',
  // Web uses font-black (900) on hero/stat titles — render the real cuts,
  // not a Bold 700 downgrade.
  '800': 'Geist_800ExtraBold',
  '900': 'Geist_900Black',
};

const MONO_WEIGHT_MAP: Record<string, string> = {
  '100': MONO,
  '200': MONO,
  '300': MONO,
  '400': MONO,
  normal: MONO,
  '500': 'GeistMono_500Medium',
  '600': 'GeistMono_700Bold',
  '700': 'GeistMono_700Bold',
  bold: 'GeistMono_700Bold',
  // HOF audit 2026-11-25 (light+dark): the web loads Geist Mono as a VARIABLE
  // font, so fw800/900 render the real ExtraBold/Black cuts (stat values,
  // summary values, chips-needed). The TTF package ships those cuts — load
  // them instead of the Bold-700 downgrade.
  '800': 'GeistMono_800ExtraBold',
  '900': 'GeistMono_900Black',
};

/** Resolve a CSS fontWeight (RN TextStyle value) to the loaded Geist family. */
export function sansFamily(weight?: string | number | null): string {
  if (weight == null) return SANS;
  return SANS_WEIGHT_MAP[String(weight)] ?? SANS;
}

/** Resolve a CSS fontWeight to the loaded Geist Mono family. */
export function monoFamily(weight?: string | number | null): string {
  if (weight == null) return MONO;
  return MONO_WEIGHT_MAP[String(weight)] ?? MONO;
}

/**
 * Load every Geist cut the shell uses. Call ONCE in App.tsx before rendering
 * Root; until it resolves, text falls back to the system typeface, so the
 * app shows the boot Loading view first.
 *
 * Robustness: if the font files fail to load (rare — corrupted bundle), we
 * still flip `loaded` so the app boots with system fonts instead of hanging
 * on the boot screen forever.
 */
export function useLoadFonts(): { loaded: boolean } {
  const [sansLoaded, sansError] = useFonts({
    Geist_400Regular,
    Geist_500Medium,
    Geist_600SemiBold,
    Geist_700Bold,
    Geist_800ExtraBold,
    Geist_900Black,
  });
  const [monoLoaded, monoError] = useMonoFonts({
    GeistMono_400Regular,
    GeistMono_500Medium,
    GeistMono_700Bold,
    GeistMono_800ExtraBold,
    GeistMono_900Black,
  });
  const failed = sansError != null || monoError != null;
  return { loaded: failed || (sansLoaded && monoLoaded) };
}
