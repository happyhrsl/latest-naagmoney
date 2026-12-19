const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);

// Game assets (intro video, music/SFX, logos, skins/audio bundles).
config.resolver.assetExts.push('mp3', 'mp4', 'webp');

// ---------------------------------------------------------------------------
// Web-export stubs: these packages contain native-only codegen modules that
// cannot be bundled for web. The app already Platform-guards every runtime
// use (ads.ts / iap.ts fall back to the mock/native-free flows on web), so on
// web we resolve them to an empty module instead of their real entry points.
// Native builds resolve normally — zero effect on the Android/iOS apps.
// ---------------------------------------------------------------------------
const WEB_STUBBED_MODULES = new Set(['react-native-google-mobile-ads', 'react-native-iap']);

const stubPath = path.resolve(__dirname, 'web-stubs/empty-module.js');

// ---------------------------------------------------------------------------
// WEB SKIA → CANVAS 2D SHIM: react-native-skia on web requires a WebGL
// context (CanvasKit) and hard-fails on browsers where WebGL is unavailable
// ("Could not create a WebGL context" → boot error boundary). The shim
// (src/lib/game/skia2d.ts) implements the repo's exact Skia API surface on a
// Canvas 2D rasterizer — browsers always ship a software fallback for 2D, so
// the preview renders EVERYWHERE, and performance matches the original
// website (which is Canvas 2D too). Native builds resolve the real Skia.
// ---------------------------------------------------------------------------
const skia2dPath = path.resolve(__dirname, 'src/lib/game/skia2d.ts');

const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === 'web' && WEB_STUBBED_MODULES.has(moduleName)) {
    return { filePath: stubPath, type: 'sourceFile' };
  }
  if (platform === 'web' && moduleName === '@shopify/react-native-skia') {
    return { filePath: skia2dPath, type: 'sourceFile' };
  }
  if (defaultResolveRequest) {
    return defaultResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
