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

const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === 'web' && WEB_STUBBED_MODULES.has(moduleName)) {
    return { filePath: stubPath, type: 'sourceFile' };
  }
  if (defaultResolveRequest) {
    return defaultResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
