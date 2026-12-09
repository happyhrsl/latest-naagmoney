import { Platform } from 'react-native';
import { registerRootComponent } from 'expo';
import { installJsCrashHandler, showPendingCrashReport } from './src/lib/crash-report';

// Test-build crash evidence: install the JS global handler BEFORE anything
// else loads, so even boot-time exceptions are captured for the report shown
// on the next launch. No-op on web.
installJsCrashHandler();

// ---------------------------------------------------------------------------
// Web-only: @shopify/react-native-skia needs its CanvasKit wasm initialised
// before any Skia canvas mounts (native builds get Skia from the native
// module and skip this entirely). The wasm is self-hosted next to the bundle
// (no CDN dependency). Preview-only code path — zero effect on Android/iOS.
//
// RETRY: a transient wasm fetch failure would otherwise crash every Skia
// screen at mount (Skia bindings never initialise) — the game screens render
// a hard white page. Boot retries the load before registering the root.
// ---------------------------------------------------------------------------
const SKIA_BOOT_ATTEMPTS = 4;
const SKIA_BOOT_RETRY_MS = 1200;

// ---------------------------------------------------------------------------
// Web-only desktop presentation (the "still poor UI" fix):
// The app is a PHONE UI. Stretched edge-to-edge across a desktop browser
// (1280px+) every screen looks sparse and oversized — the exact "very poor
// UI/UX vs the website" feedback. On real phones (the actual product) the
// same UI fills the screen correctly. So on wide viewports we present the
// app in a centered phone-width column with an ambient backdrop — the
// standard pattern for mobile-first apps viewed on desktop (m.site,
// WhatsApp/Instagram web wrappers).
//
// The CSS ALSO contains RN-web Modal portals: Modals portal to body-level
// divs with position:fixed children; giving the portal div a transform makes
// it the CSS containing block, so sheets/modals stay inside the column
// instead of stretching across the whole monitor. pointer-events pass
// through outside the column. Zero effect below 560px (phones/tablets) and
// zero effect on native builds.
// ---------------------------------------------------------------------------
function injectDesktopPresentation(): void {
  if (Platform.OS !== 'web') return;
  const css = `
  @media (min-width: 560px) {
    body {
      background:
        radial-gradient(1100px 620px at 50% -8%, rgba(251,191,36,0.07) 0%, rgba(251,191,36,0) 60%),
        radial-gradient(900px 900px at 50% 115%, rgba(2,6,23,0.85) 0%, rgba(2,6,23,0) 55%),
        #04060c;
    }
    #root {
      max-width: 430px;
      margin: 0 auto;
      height: 100dvh;
      overflow: hidden;
      position: relative;
      transform: translateZ(0);
      border-radius: 18px;
      box-shadow:
        0 0 0 1px rgba(251,191,36,0.16),
        0 0 44px rgba(251,191,36,0.05),
        0 30px 90px rgba(0,0,0,0.6);
    }
    body > div:not(#root) {
      position: fixed;
      inset: 0;
      margin: 0 auto;
      max-width: 430px;
      transform: translateZ(0);
      pointer-events: none;
      border-radius: 18px;
      overflow: hidden;
    }
    body > div:not(#root) > * { pointer-events: auto; }
  }`;
  const style = document.createElement('style');
  style.id = 'nm-desktop-frame';
  style.textContent = css;
  document.head.appendChild(style);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function loadSkiaWebWithRetry(): Promise<boolean> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  // Skia 2.14 ships lib/commonjs only (no lib/module) — try both layouts so
  // the web preview export works regardless of the installed package layout.
  let LoadSkiaWeb: ((opts?: unknown) => Promise<void>) | undefined;
  try {
    ({ LoadSkiaWeb } = require('@shopify/react-native-skia/lib/module/web/LoadSkiaWeb'));
  } catch {
    ({ LoadSkiaWeb } = require('@shopify/react-native-skia/lib/commonjs/web/LoadSkiaWeb'));
  }
  for (let attempt = 1; attempt <= SKIA_BOOT_ATTEMPTS; attempt++) {
    try {
      // Neither require layout resolved → treat as a failed attempt (caught
      // below, retried, and ultimately reported by the `false` return).
      if (!LoadSkiaWeb) {
        throw new Error('LoadSkiaWeb not found in installed @shopify/react-native-skia layout');
      }
      await LoadSkiaWeb({
        locateFile: (file: string) => `/native-preview/canvaskit/${file}`,
      });
      return true;
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn(`[skia-web] CanvasKit load attempt ${attempt}/${SKIA_BOOT_ATTEMPTS} failed:`, e);
      if (attempt < SKIA_BOOT_ATTEMPTS) await sleep(SKIA_BOOT_RETRY_MS);
    }
  }
  return false;
}

async function boot(): Promise<void> {
  if (Platform.OS === 'web') {
    injectDesktopPresentation();
    await loadSkiaWebWithRetry();
  }
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { default: App } = require('./App');
  registerRootComponent(App);
  // Test-build: if the previous launch crashed (native or JS), surface the
  // saved report now so the tester can screenshot/copy it.
  void showPendingCrashReport();
}

void boot();
