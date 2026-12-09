// scripts/inject-admob-ids.mjs
//
// P1-SIWA-ADMOBIDS audit fix (risk #12 from AUDIT-STORE-LEGAL):
//   The native manifests ship Google's well-known TEST AdMob App IDs —
//   `ca-app-pub-3940256099942544~1458002511` (iOS Info.plist) and
//   `ca-app-pub-3940256099942544~3347511713` (Android AndroidManifest.xml).
//   AdMob will REFUSE to serve real ads in a release build that ships the test
//   IDs. The @capacitor-community/admob JS plugin's `AdMob.initialize()` does
//   NOT accept an `appId` parameter — the App ID is read from the native
//   manifest at build time. There is no JS-layer override.
//
// This script runs as a PRE-step to `mobile:sync` / `mobile:sync:ios` /
// `mobile:sync:all` (see package.json). It patches the native manifests IN
// PLACE using the operator's env-driven production App IDs:
//   NEXT_PUBLIC_ADMOB_APP_ID_IOS       → ios/App/App/Info.plist GADApplicationIdentifier
//   NEXT_PUBLIC_ADMOB_APP_ID_ANDROID   → android/app/src/main/AndroidManifest.xml
//                                        <meta-data android:name="com.google.android.gms.ads.APPLICATION_ID">
//
// Idempotent:
//   • If the env vars are unset, the script is a no-op (the test IDs stay in
//     place — dev still works). The `mobile-preflight.sh` LAUNCH-13 check
//     catches the un-replaced test IDs if `NEXT_PUBLIC_ADMOB_ENABLED=true`.
//   • If the env vars are set but the manifests already contain those exact
//     values, the script is a no-op (no churn in git status).
//   • If the env vars are set and the manifests contain the test IDs (or any
//     other value), the script replaces them with the env value.
//
// This is the SAME pattern used by `scripts/inject-sw-version.mjs` (the
// `prebuild` hook that stamps the service worker version) — a small, focused
// Node script that mutates committed files based on env. The native files are
// never RECOMMITTED automatically — the operator reviews the diff before
// committing (or treats them as build artifacts and lets .gitattributes handle
// them).
//
// Usage:
//   NEXT_PUBLIC_ADMOB_APP_ID_IOS=ca-app-pub-XXX~YYY \
//   NEXT_PUBLIC_ADMOB_APP_ID_ANDROID=ca-app-pub-XXX~ZZZ \
//   node scripts/inject-admob-ids.mjs
//
// Exit codes:
//   0 — success (no-op OR patch applied)
//   1 — file not found / malformed XML / missing env on the wrong platform
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

const IOS_PLIST = resolve(ROOT, 'ios/App/App/Info.plist');
const ANDROID_MANIFEST = resolve(ROOT, 'android/app/src/main/AndroidManifest.xml');

// Google's well-known TEST App IDs (matched verbatim in the manifests).
const TEST_APP_ID_IOS = 'ca-app-pub-3940256099942544~1458002511';
const TEST_APP_ID_ANDROID = 'ca-app-pub-3940256099942544~3347511713';

// `bun` does NOT auto-load .env for arbitrary scripts. Read .env.local +
// .env manually so the operator can run `node scripts/inject-admob-ids.mjs`
// without having to inline the env on the command line. process.env values
// already set (e.g. via CI) take precedence — the .env files only fill in
// the gaps.
function loadDotenv() {
  for (const file of ['.env.local', '.env']) {
    const p = resolve(ROOT, file);
    if (!existsSync(p)) continue;
    const text = readFileSync(p, 'utf8');
    for (const raw of text.split('\n')) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq < 0) continue;
      const key = line.slice(0, eq).trim();
      // Strip surrounding quotes if present.
      let val = line.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!(key in process.env)) process.env[key] = val;
    }
  }
}

loadDotenv();

const iosId = process.env.NEXT_PUBLIC_ADMOB_APP_ID_IOS?.trim();
const androidId = process.env.NEXT_PUBLIC_ADMOB_APP_ID_ANDROID?.trim();

let patched = 0;
const errors = [];

function patchIosPlist() {
  if (!existsSync(IOS_PLIST)) {
    errors.push(`iOS Info.plist not found at ${IOS_PLIST}`);
    return;
  }
  if (!iosId) {
    console.log(
      '[inject-admob-ids] NEXT_PUBLIC_ADMOB_APP_ID_IOS unset — leaving the ' +
        `TEST App ID (${TEST_APP_ID_IOS}) in Info.plist (dev fallback).`,
    );
    return;
  }
  if (iosId === TEST_APP_ID_IOS) {
    console.log(
      '[inject-admob-ids] iOS env var equals the TEST App ID — refusing to ' +
        'patch the manifest with a test ID. Unset the env to keep the dev ' +
        'fallback, OR set a real production AdMob App ID.',
    );
    return;
  }
  // AdMob App IDs use the `~` separator (ca-app-pub-XXX~YYY). Reject any value
  // that looks like an ad UNIT ID (uses `/` instead).
  if (!/ca-app-pub-\d+~\d+/.test(iosId)) {
    errors.push(
      `iOS App ID "${iosId}" does not match the AdMob App ID pattern ` +
        '(ca-app-pub-XXXXXXXX~YYYYYYYY). Did you paste an ad UNIT ID by ' +
        'mistake? Ad unit IDs use a "/" separator; App IDs use "~".',
    );
    return;
  }
  const before = readFileSync(IOS_PLIST, 'utf8');
  // Replace the value inside <key>GADApplicationIdentifier</key> <string>…</string>
  // The plist uses an <key> immediately followed by <string> pattern — match
  // exactly that and substitute the inner string.
  const keyOpen = '<key>GADApplicationIdentifier</key>';
  const keyIdx = before.indexOf(keyOpen);
  if (keyIdx < 0) {
    errors.push(
      `Info.plist is missing the <key>GADApplicationIdentifier</key> entry — ` +
        'expected it next to the AdMob identifier. Has the plist structure ' +
        'changed?',
    );
    return;
  }
  const stringOpenIdx = before.indexOf('<string>', keyIdx + keyOpen.length);
  if (stringOpenIdx < 0) {
    errors.push(
      'Info.plist has GADApplicationIdentifier key but no <string> value ' +
        'immediately after it.',
    );
    return;
  }
  const stringCloseIdx = before.indexOf('</string>', stringOpenIdx);
  if (stringCloseIdx < 0) {
    errors.push('Info.plist GADApplicationIdentifier <string> tag is not closed.');
    return;
  }
  const currentValue = before.slice(stringOpenIdx + '<string>'.length, stringCloseIdx);
  if (currentValue === iosId) {
    console.log('[inject-admob-ids] iOS Info.plist already has the env App ID — no change.');
    return;
  }
  const after =
    before.slice(0, stringOpenIdx + '<string>'.length) +
    iosId +
    before.slice(stringCloseIdx);
  writeFileSync(IOS_PLIST, after, 'utf8');
  patched++;
  console.log(
    `[inject-admob-ids] iOS Info.plist GADApplicationIdentifier: ` +
      `${currentValue} → ${iosId}`,
  );
}

function patchAndroidManifest() {
  if (!existsSync(ANDROID_MANIFEST)) {
    errors.push(`AndroidManifest.xml not found at ${ANDROID_MANIFEST}`);
    return;
  }
  if (!androidId) {
    console.log(
      '[inject-admob-ids] NEXT_PUBLIC_ADMOB_APP_ID_ANDROID unset — leaving ' +
        `the TEST App ID (${TEST_APP_ID_ANDROID}) in AndroidManifest.xml (dev fallback).`,
    );
    return;
  }
  if (androidId === TEST_APP_ID_ANDROID) {
    console.log(
      '[inject-admob-ids] Android env var equals the TEST App ID — refusing ' +
        'to patch the manifest with a test ID.',
    );
    return;
  }
  if (!/ca-app-pub-\d+~\d+/.test(androidId)) {
    errors.push(
      `Android App ID "${androidId}" does not match the AdMob App ID pattern ` +
        '(ca-app-pub-XXXXXXXX~YYYYYYYY).',
    );
    return;
  }
  const before = readFileSync(ANDROID_MANIFEST, 'utf8');
  // The Android manifest entry is:
  //   <meta-data
  //       android:name="com.google.android.gms.ads.APPLICATION_ID"
  //       android:value="..." />
  // Match the android:value attribute that follows the APPLICATION_ID meta-data.
  const nameAttr = 'android:name="com.google.android.gms.ads.APPLICATION_ID"';
  const nameIdx = before.indexOf(nameAttr);
  if (nameIdx < 0) {
    errors.push(
      'AndroidManifest.xml is missing the ' +
        'com.google.android.gms.ads.APPLICATION_ID <meta-data> entry.',
    );
    return;
  }
  // Find the android:value="..." attribute on the same <meta-data> element.
  // Search forward for the next android:value="...".
  const valueAttrStart = before.indexOf('android:value="', nameIdx);
  if (valueAttrStart < 0) {
    errors.push('AndroidManifest.xml APPLICATION_ID meta-data has no android:value.');
    return;
  }
  const valueOpenQuote = valueAttrStart + 'android:value="'.length;
  const valueCloseQuote = before.indexOf('"', valueOpenQuote);
  if (valueCloseQuote < 0) {
    errors.push('AndroidManifest.xml APPLICATION_ID android:value attribute is not closed.');
    return;
  }
  const currentValue = before.slice(valueOpenQuote, valueCloseQuote);
  if (currentValue === androidId) {
    console.log('[inject-admob-ids] Android manifest already has the env App ID — no change.');
    return;
  }
  const after =
    before.slice(0, valueOpenQuote) + androidId + before.slice(valueCloseQuote);
  writeFileSync(ANDROID_MANIFEST, after, 'utf8');
  patched++;
  console.log(
    `[inject-admob-ids] Android AndroidManifest.xml APPLICATION_ID: ` +
      `${currentValue} → ${androidId}`,
  );
}

console.log('── inject-admob-ids ──');
patchIosPlist();
patchAndroidManifest();

if (errors.length > 0) {
  console.error('✗ inject-admob-ids FAILED:');
  for (const e of errors) console.error('  • ' + e);
  process.exit(1);
}
if (patched === 0) {
  console.log('✓ inject-admob-ids: no manifest changes (env unset OR already patched).');
} else {
  console.log(`✓ inject-admob-ids: patched ${patched} native manifest(s).`);
}
