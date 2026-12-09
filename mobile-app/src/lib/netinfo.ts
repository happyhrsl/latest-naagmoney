// ============================================================================
// netinfo.ts — configured NetInfo singleton
// ============================================================================
// WHY THIS EXISTS (bug found via the user's console log — 49 × "HEAD / 403"):
// @react-native-community/netinfo's WEB implementation probes connectivity
// with `HEAD /` and treats only HTTP 200 as reachable. Behind the sandbox
// preview gateway `HEAD /` answers 403, so isInternetReachable was reported
// false every 5s — the app wrongly ran its OFFLINE fast-path in the preview
// (no CSRF refresh, no online features) and spammed the console.
//
// On web we probe /api/auth/csrf instead: auth-exempt, always 200 JSON, and
// present on both the real site and the preview proxy. Native (iOS/Android)
// keeps the OS-level reachability check untouched.
//
// The 403 flood also never happened on the real site — but this config makes
// both environments behave identically and stops the 5s retry spam.

import { Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';

if (Platform.OS === 'web') {
  NetInfo.configure({
    reachabilityUrl: '/api/auth/csrf',
    reachabilityMethod: 'GET',
    reachabilityTest: (res) => Promise.resolve(res.status === 200),
    reachabilityRequestTimeout: 10_000,
    // Retry pacing: probe every 2min while online (was every 5s after a
    // single failed check — the console spam the user reported).
    reachabilityShortTimeout: 20_000,
    reachabilityLongTimeout: 120_000,
  });
}

export { NetInfo };
