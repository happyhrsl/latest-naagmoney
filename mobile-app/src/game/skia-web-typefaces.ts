// ============================================================================
// skia-web-typefaces.ts — WEB-ONLY Skia typefaces for the game renderers.
// ============================================================================
// ROOT CAUSE (user-visible for weeks): on the web build,
// `Skia.FontMgr.System()` (CanvasKit system font manager) is EMPTY —
// matchFamilyStyle('monospace'/'sans-serif') returns null, and
// Skia.Font(undefined, size) renders NO GLYPHS. Every Skia-drawn text surface
// was therefore invisible in the browser preview: minimap zoom number, Rank
// pill, CARRIED CHIPS box, star-chip labels, snake name labels, the
// EXTRACTING X% ring label, EXTract %, etc. (React DOM text was fine — only
// Skia canvas text broke).
//
// Fix: fetch the SAME Geist/GeistMono TTFs expo-font already loads for the
// React UI and build SkTypefaces from their bytes
// (Skia.Typeface.MakeFreeTypeFaceFromData). Native keeps the system FontMgr
// path untouched (this module is a no-op there).
//
// loadRendererFonts() reads getWebTypeface() first; useGameLoop /
// OfflineGameScreen re-run loadRendererFonts() once onSkiaTypefacesReady
// fires so fonts built during boot (before the fetch resolved) rebuild.
// ============================================================================

import { Platform } from 'react-native';
import { Skia, type SkTypeface } from '@shopify/react-native-skia';
import { Asset } from 'expo-asset';
import { Geist_400Regular, Geist_700Bold } from '@expo-google-fonts/geist';
import {
  GeistMono_400Regular,
  GeistMono_700Bold,
} from '@expo-google-fonts/geist-mono';

export type SkiaTypefaceKind = 'mono' | 'monoBold' | 'sans' | 'sansBold';

const loaded = new Map<SkiaTypefaceKind, SkTypeface>();
let loadPromise: Promise<void> | null = null;
let ready = false;

const readyListeners = new Set<() => void>();

/** Fires once when the web typefaces finish loading (no-op on native). */
export function onSkiaTypefacesReady(fn: () => void): () => void {
  if (ready) {
    fn();
    return () => {};
  }
  readyListeners.add(fn);
  return () => readyListeners.delete(fn);
}

function assetUri(mod: unknown): string {
  if (typeof mod === 'string') return mod;
  const anyMod = mod as { uri?: string; __packager_asset?: boolean } | number;
  if (typeof anyMod === 'number') {
    return Asset.fromModule(anyMod).uri;
  }
  if (anyMod && typeof anyMod.uri === 'string') return anyMod.uri;
  return Asset.fromModule(mod as number).uri;
}

async function loadKind(kind: SkiaTypefaceKind, mod: unknown): Promise<void> {
  try {
    const uri = assetUri(mod);
    const res = await fetch(uri);
    const buf = await res.arrayBuffer();
    const data = Skia.Data.fromBytes(new Uint8Array(buf));
    const tf = Skia.Typeface.MakeFreeTypeFaceFromData(data);
    if (tf) loaded.set(kind, tf);
  } catch (e) {
    console.warn(`[skia-web-typefaces] failed to load ${kind}:`, e);
  }
}

/** Fetch + build all four Skia typefaces on web (no-op on native). */
export function ensureSkiaTypefaces(): Promise<void> {
  if (Platform.OS !== 'web') return Promise.resolve();
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    await Promise.all([
      loadKind('mono', GeistMono_400Regular),
      loadKind('monoBold', GeistMono_700Bold),
      loadKind('sans', Geist_400Regular),
      loadKind('sansBold', Geist_700Bold),
    ]);
    ready = true;
    for (const fn of Array.from(readyListeners)) {
      try {
        fn();
      } catch {
        /* listener errors never break loading */
      }
    }
    readyListeners.clear();
  })();
  return loadPromise;
}

/** Loaded web typeface for the given kind (undefined until ready / native). */
export function getWebTypeface(kind: SkiaTypefaceKind): SkTypeface | undefined {
  return loaded.get(kind);
}

/** True once the web typeface fetch has completed (always true on native). */
export function skiaTypefacesReady(): boolean {
  return Platform.OS !== 'web' ? true : ready;
}
