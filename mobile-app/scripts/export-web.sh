#!/usr/bin/env bash
# ============================================================================
# export-web.sh — build the web preview export into the sandbox dashboard
# ============================================================================
# Exports the Expo web bundle into /home/z/my-project/public/native-preview
# and restores the self-hosted CanvasKit wasm (expo export wipes the output
# directory; the app's index.ts loads it from /native-preview/canvaskit/).
#
# Usage: bash scripts/export-web.sh
# ============================================================================
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-/home/z/my-project/public/native-preview}"

# STALE-HTML GUARD: expo export WIPES the output dir — any browser/gateway
# still holding the PREVIOUS index.html would then 404 on its bundle and show
# a bare blank page forever ("preview blank after reload" report). Snapshot
# the old JS bundles + assets and restore them alongside the new ones, so a
# stale index.html ALWAYS finds its bundle.
OLD_BUNDLES="$(mktemp -d)"
if [ -d "$OUT/_expo/static/js/web" ]; then
  cp -r "$OUT/_expo/static/js/web/." "$OLD_BUNDLES/" 2>/dev/null || true
fi
if [ -d "$OUT/assets" ]; then
  mkdir -p "$OLD_BUNDLES/../old-assets"
  cp -r "$OUT/assets/." "$OLD_BUNDLES/../old-assets/" 2>/dev/null || true
fi

cd "$ROOT"

# CPU-fallback patch — MUST run before the export: after any npm/bun install
# node_modules is fresh again and the patch (see the file header) would be
# missing → browsers without WebGL crash after the intro again.
node scripts/patch-skia-cpu-fallback.mjs

bunx expo export --platform web --output-dir "$OUT"

# STALE-BUNDLE SELF-HEAL: expo export wiped the dir; a browser/gateway still
# holding the PREVIOUS index.html would 404 on its bundle (blank page) — or,
# worse, resurrect an OBSOLETE build (e.g. the pre-shim WebGL bundle that
# crashed GPU-less browsers with "Could not create a WebGL context").
# Restore only NON-entry chunks; for old ENTRY bundles write a tiny
# self-healing stub that bounces the browser to the current index.html
# (cache-busted), at most once per 5s.
if [ -d "$OLD_BUNDLES" ]; then
  for f in "$OLD_BUNDLES"/*.js; do
    [ -e "$f" ] || continue
    name="$(basename "$f")"
    tgt="$OUT/_expo/static/js/web/$name"
    [ -e "$tgt" ] && continue
    case "$name" in
      index-*.js)
        cat > "$tgt" <<'STUB'
/* stale-bundle self-heal (scripts/export-web.sh): this build is obsolete;
   bounce to the current one, cache-busted, at most once per 5s. */
(function(){try{var n=Date.now(),t=0;try{t=+sessionStorage.getItem("nm-stale-reload")||0}catch(e){}if(n-t>5000){try{sessionStorage.setItem("nm-stale-reload",""+n)}catch(e){}location.replace(location.pathname.replace(/[^\/]*$/,"")+"index.html?_r="+n)}}catch(e){}})();
STUB
        echo "  stale-bundle: stubbed $name (self-heal)"
        ;;
      *) cp "$f" "$tgt" ;;
    esac
  done
fi
# Restore previous content-hashed assets (fonts/images referenced by stale bundles).
if [ -d "$OLD_BUNDLES/../old-assets" ]; then
  cp -rn "$OLD_BUNDLES/../old-assets/." "$OUT/assets/" 2>/dev/null || true
fi
rm -rf "$OLD_BUNDLES" "$OLD_BUNDLES/../old-assets" 2>/dev/null || true

# Security playbook Layer 5: never ship JS source maps to the public preview.
find "$OUT" -name "*.map" -type f -delete 2>/dev/null || true

# OAuth relay page — the ~4KB consent-popup return target (see the file's
# header): the popup no longer downloads the whole bundle just to relay the
# one-time exchange code. expo export copies public/ on newer CLIs, but the
# copy here is explicit so the page can never silently go missing.
if [ -f "$ROOT/public/oauth-relay.html" ]; then
  cp "$ROOT/public/oauth-relay.html" "$OUT/oauth-relay.html"
  echo "  oauth-relay: shipped ($OUT/oauth-relay.html)"
fi

# CanvasKit — the FULL variant RN Skia 2.14 expects (canvaskit-wasm 0.41.0).
mkdir -p "$OUT/canvaskit"
cp "$ROOT/node_modules/canvaskit-wasm/bin/full/canvaskit.wasm" "$OUT/canvaskit/canvaskit.wasm"
cp "$ROOT/node_modules/canvaskit-wasm/bin/full/canvaskit.js" "$OUT/canvaskit/canvaskit.js"

# Google-font TTFs — expo export REFERENCES node_modules fonts by hashed URL
# (assets/node_modules/@expo-google-fonts/.../<File>.<md5>.ttf) but never emits
# them, so every weight 404s and RN-web text falls back to the system face.
# Metro's URL hash is the plain md5 of the source file, so the exact expected
# path is reconstructable: copy each referenced font from node_modules.
echo "  fonts: restoring @expo-google-fonts TTFs referenced by the bundle…"
BUNDLE="$(ls "$OUT"/_expo/static/js/web/index-*.js | head -1)"
grep -o 'assets/node_modules/@expo-google-fonts/[^"]*\.ttf' "$BUNDLE" | sort -u | while read -r rel; do
  src="$ROOT/${rel#assets/}"                     # strip the assets/ URL prefix
  src="${src%%.*}.ttf"                           # strip .<md5>.ttf → real filename
  if [ -f "$src" ]; then
    mkdir -p "$OUT/$(dirname "$rel")"
    cp "$src" "$OUT/$rel"
  else
    echo "    WARN missing: $src"
  fi
done
echo "    copied: $(find "$OUT/assets/node_modules" -name '*.ttf' 2>/dev/null | wc -l) TTFs"

# Website favicon — expo export regenerates it from assets/favicon.png;
# the web's exact /favicon.ico (md5 62e928cb98ec2f8e7ad54985b8db73ba) wins.
WEBSITE_FAVICON="$ROOT/website-source/venom-arena-client/public/favicon.ico"
if [ ! -f "$WEBSITE_FAVICON" ]; then
  # website-source/ mirror was removed (149MB cleanup) — the unified repo's
  # website/ workspace carries the same favicon.ico.
  WEBSITE_FAVICON="$ROOT/../website/venom-arena-client/public/favicon.ico"
fi
if [ -f "$WEBSITE_FAVICON" ]; then
  cp "$WEBSITE_FAVICON" "$OUT/favicon.ico"
  echo "  favicon: restored from the website source mirror"
fi

echo "Export complete: $OUT"
echo "  bundle: $(ls "$OUT"/_expo/static/js/web/ | head -1)"
echo "  canvaskit: $(du -h "$OUT/canvaskit/canvaskit.wasm" | cut -f1)"
