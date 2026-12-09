#!/usr/bin/env bash
# Venom Arena — mobile:sync preflight (audit LAUNCH-12 + LAUNCH-13 fixes).
#
# Run BEFORE `npm run mobile:sync` (or `cap sync`). Exits non-zero if the
# release build would be misconfigured. Safe to run in dev (warnings only).
#
# LAUNCH-12: release builds MUST point at an https:// CAPACITOR_SERVER_URL.
#   A cleartext http:// URL (or the default http://10.0.2.2:3000 emulator
#   fallback) will be rejected by Google Play / App Store and is insecure.
#
# LAUNCH-13: when NEXT_PUBLIC_ADMOB_ENABLED=true the Android/iOS manifests
#   must contain a REAL AdMob App ID — ca-app-pub-<digits>~<digits> with a
#   publisher that is neither Google's official test publisher
#   (3940256099942544) nor the repo's placeholder publisher
#   (1234567890123456789). The manifests ship a placeholder by default;
#   shipping it (or Google's test ID) in a release with ads enabled is a
#   Play/App Store policy violation and surfaces as "no fill" on the
#   rewarded-ad path at runtime.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

ERRORS=0
WARNINGS=0

echo "── Venom Arena mobile:sync preflight ──"

# ── LAUNCH-12: CAPACITOR_SERVER_URL must be https for release ───────────────
CSU="${CAPACITOR_SERVER_URL:-}"
if [ -z "$CSU" ]; then
  echo "⚠ LAUNCH-12: CAPACITOR_SERVER_URL is not set."
  echo "  → capacitor.config.ts will fall back to http://10.0.2.2:3000 (emulator)."
  echo "  → This is fine for dev, but a RELEASE build MUST set a real https:// URL."
  echo "    Run: CAPACITOR_SERVER_URL=https://your-domain.com npm run mobile:sync"
  WARNINGS=$((WARNINGS + 1))
elif [[ "$CSU" != https://* ]]; then
  echo "✗ LAUNCH-12: CAPACITOR_SERVER_URL=$CSU is NOT https."
  echo "  Release builds require https — Google Play and App Store reject cleartext."
  echo "  Set CAPACITOR_SERVER_URL=https://your-domain.com before mobile:sync."
  ERRORS=$((ERRORS + 1))
else
  echo "✓ LAUNCH-12: CAPACITOR_SERVER_URL is https ($CSU)"
fi

# ── LAUNCH-13: real AdMob App IDs required in release with ads enabled ──────
ADMOB_ENABLED="${NEXT_PUBLIC_ADMOB_ENABLED:-false}"
ANDROID_MANIFEST="$ROOT/android/app/src/main/AndroidManifest.xml"
IOS_PLIST="$ROOT/ios/App/App/Info.plist"
TEST_PUBLISHER="3940256099942544"           # Google's official AdMob test publisher
PLACEHOLDER_PUBLISHER="1234567890123456789"  # placeholder publisher shipped in the repo manifests

# Extract AdMob App ID from AndroidManifest.xml or Info.plist.
# Targets the exact XML attribute/key to ensure placeholder strings (with letters or non-digits)
# are captured accurately rather than skipped.
extract_admob_app_id() {
  local file="$1"
  local val=""
  [ ! -f "$file" ] && return 0

  # Try Android manifest: com.google.android.gms.ads.APPLICATION_ID
  val="$(sed -n 's/.*com\.google\.android\.gms\.ads\.APPLICATION_ID.*android:value="\([^"]*\)".*/\1/p' "$file" 2>/dev/null | head -n1 || true)"
  if [ -z "$val" ]; then
    val="$(sed -n 's/.*android:value="\([^"]*\)".*com\.google\.android\.gms\.ads\.APPLICATION_ID.*/\1/p' "$file" 2>/dev/null | head -n1 || true)"
  fi

  # Try iOS Info.plist: GADApplicationIdentifier
  if [ -z "$val" ]; then
    val="$(awk '/<key>GADApplicationIdentifier<\/key>/{getline; if ($0 ~ /<string>.*<\/string>/) { gsub(/.*<string>|<\/string>.*/, ""); print; exit }}' "$file" 2>/dev/null || true)"
  fi

  # Fallback to general token extraction
  if [ -z "$val" ]; then
    val="$(grep -oE 'ca-app-pub-[^<"'\''[:space:]]+' "$file" 2>/dev/null | head -n1 || true)"
  fi

  echo "$val"
}

# Return 0 (true) iff the given AdMob App ID is unsafe for a release build with ads enabled.
# Actively rejects:
#   (a) Empty or missing values
#   (b) Google official test IDs or publisher (ca-app-pub-3940256099942544~...)
#   (c) Repo placeholder patterns (ca-app-pub-1234567890123456789~..., ca-app-pub-1234567890123456~...)
#   (d) Placeholder text/patterns (X/x, YOUR_, SAMPLE, TEST, DUMMY, PLACEHOLDER)
#   (e) Repeated dummy digits (e.g. all 0s, all 1s, etc.)
#   (f) Non-standard formats (must be exactly 16-digit publisher and 10-digit app ID: ca-app-pub-[0-9]{16}~[0-9]{10})
is_bad_admob_id() {
  local id="${1:-}"
  [ -z "$id" ] && return 0
  [[ "$id" == *"${TEST_PUBLISHER}"* ]] && return 0
  [[ "$id" == *"${PLACEHOLDER_PUBLISHER}"* ]] && return 0
  [[ "$id" == *"1234567890123456"* ]] && return 0
  [[ "$id" =~ [xX] ]] && return 0

  local lower_id
  lower_id="$(echo "$id" | tr '[:upper:]' '[:lower:]')"
  [[ "$lower_id" == *"your"* ]] && return 0
  [[ "$lower_id" == *"sample"* ]] && return 0
  [[ "$lower_id" == *"test"* ]] && return 0
  [[ "$lower_id" == *"dummy"* ]] && return 0
  [[ "$lower_id" == *"placeholder"* ]] && return 0

  [[ "$id" =~ ca-app-pub-0+~ ]] && return 0
  [[ "$id" =~ ca-app-pub-1+~ ]] && return 0
  [[ "$id" =~ ca-app-pub-([0-9])\1{15}~ ]] && return 0
  [[ "$id" =~ ~0+$ ]] && return 0
  [[ "$id" =~ ~1+$ ]] && return 0
  [[ "$id" =~ ~([0-9])\1{9}$ ]] && return 0

  # Strict AdMob App ID pattern: exactly 16 digits publisher ~ 10 digits app ID
  [[ "$id" =~ ^ca-app-pub-[0-9]{16}~[0-9]{10}$ ]] || return 0

  return 1
}

if [ "$ADMOB_ENABLED" = "true" ]; then
  # ── Android ──
  if [ -f "$ANDROID_MANIFEST" ]; then
    ANDROID_APP_ID="$(extract_admob_app_id "$ANDROID_MANIFEST")"
    if is_bad_admob_id "$ANDROID_APP_ID"; then
      echo "✗ LAUNCH-13: AndroidManifest.xml AdMob App ID is not a real production ID."
      echo "  Found:     ${ANDROID_APP_ID:-<none>}"
      echo "  Rejected:  Google's test ID (ca-app-pub-${TEST_PUBLISHER}~...), the repo"
      echo "             placeholder (ca-app-pub-${PLACEHOLDER_PUBLISHER}~...), and any"
      echo "             malformed/missing value — all fail with NEXT_PUBLIC_ADMOB_ENABLED=true."
      echo "  → Set NEXT_PUBLIC_ADMOB_APP_ID_ANDROID to your real AdMob App ID, then"
      echo "    re-run \`bun run mobile:sync\` (inject-admob-ids.mjs patches the manifest)."
      ERRORS=$((ERRORS + 1))
    else
      echo "✓ LAUNCH-13: AndroidManifest.xml has a real AdMob App ID ($ANDROID_APP_ID)"
    fi
  fi
  # ── iOS ──
  if [ -f "$IOS_PLIST" ]; then
    IOS_APP_ID="$(extract_admob_app_id "$IOS_PLIST")"
    if is_bad_admob_id "$IOS_APP_ID"; then
      echo "✗ LAUNCH-13: ios/App/App/Info.plist AdMob App ID is not a real production ID."
      echo "  Found:     ${IOS_APP_ID:-<none>}"
      echo "  Rejected:  Google's test ID (ca-app-pub-${TEST_PUBLISHER}~...), the repo"
      echo "             placeholder (ca-app-pub-${PLACEHOLDER_PUBLISHER}~...), and any"
      echo "             malformed/missing value — all fail with NEXT_PUBLIC_ADMOB_ENABLED=true."
      echo "  → Set NEXT_PUBLIC_ADMOB_APP_ID_IOS to your real AdMob App ID, then"
      echo "    re-run \`bun run mobile:sync\` (inject-admob-ids.mjs patches the plist)."
      ERRORS=$((ERRORS + 1))
    else
      echo "✓ LAUNCH-13: iOS Info.plist has a real AdMob App ID ($IOS_APP_ID)"
    fi
  fi
else
  echo "✓ LAUNCH-13: NEXT_PUBLIC_ADMOB_ENABLED is not true (AdMob ID check skipped)"
fi

# ── Summary ─────────────────────────────────────────────────────────────────
echo ""
if [ "$ERRORS" -gt 0 ]; then
  echo "✗ Preflight FAILED — $ERRORS error(s), $WARNINGS warning(s). Fix before release."
  exit 1
fi
if [ "$WARNINGS" -gt 0 ]; then
  echo "⚠ Preflight passed with $WARNINGS warning(s) — OK for dev, fix before release."
  exit 0
fi
echo "✓ Preflight passed — safe to sync for release."
exit 0
