// ============================================================================
// immersive.ts — v1.0.4: nav-bar hiding DISABLED, launch path = v1.0.2
// ============================================================================
// FIELD REPORT (2026-12-02): v1.0.3 installed but NEVER OPENED on the test
// phone; v1.0.2 (identical except the changes below) opened fine.
//
// ROOT-CAUSE ANALYSIS (evidence-based, see tool-results
// apk-v103-launch-crash-and-v104-fix-2026-12-02.md):
//   Every other v1.0.3 change runs later (shop open / match start): the
//   leaderboard geometry fix, preview visibility gating, spine re-requests —
//   none execute at boot. The ONLY new code on the launch path was
//   expo-navigation-bar:
//     • its native NavigationBarReactActivityLifecycleListener.onCreate()
//       runs BEFORE the JS engine starts (registered via autolinking the
//       moment the module entered the build), and
//     • the JS effect called setVisibilityAsync(false) during the first
//       React pass.
//   Both were new in v1.0.3. Conclusion: the navigation-bar module was the
//   launch-crash suspect; it is now REMOVED from package.json / app.json
//   plugins / lockfiles, so autolinking compiles nothing of it and its boot
//   listener cannot exist in the APK.
//
//   This file is intentionally a NO-OP now (no require of the removed
//   package — Metro resolves require() statically, a guarded require of a
//   missing package would fail the bundle). If nav-bar hiding is ever
//   re-introduced: re-add the package, verify the app OPENS on the test
//   phone first, and only then defer the hide past the boot window with
//   full sync+async guards.
//
// STATUS BAR (the user's actual complaint: "shows date/time/network … it
// overlaps the gameplay"): still hidden app-wide via react-native
// <StatusBar hidden={true}> in App.tsx — present and safe since v1.0.2,
// which opened fine on the same phone. Bottom nav bar stays visible until
// the native cause of the v1.0.3 crash is confirmed on-device.

import { useEffect } from 'react';
import { Platform } from 'react-native';

export function useImmersiveMode(): void {
  useEffect(() => {
    // v1.0.4: intentional no-op on all platforms. See header.
    if (Platform.OS !== 'android') return;
    return;
  }, []);
}
