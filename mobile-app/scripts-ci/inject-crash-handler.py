#!/usr/bin/env python3
"""
CI helper: inject a native crash-file writer into the prebuild-generated
MainApplication.kt.

Why: test APKs are installed by hand (no adb), so a native crash on the
tester's phone is invisible. This handler writes the full stack trace to the
app-internal cache dir (crash-last.txt); the JS reporter (src/lib/crash-report.ts)
reads that exact location via expo-file-system Paths.cache on the next launch
and shows it on screen.

Idempotent: running it twice does not duplicate the block.
"""
import re
import sys
from pathlib import Path

TARGET = Path("android/app/src/main/java/com/naagmoney/game/MainApplication.kt")

MARKER = "// nm-crash-report: native uncaught-exception writer (CI-injected)"

SNIPPET = """    // nm-crash-report: native uncaught-exception writer (CI-injected)
    // Writes the full stack trace of any uncaught exception into the app
    // cache dir; the JS reporter reads it on the next launch. Best-effort.
    try {
        val prevNmHandler = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { t, e ->
            try {
                java.io.File(cacheDir, "crash-last.txt").writeText(
                    "thread=" + t.name + "\\n" +
                    android.util.Log.getStackTraceString(e)
                )
            } catch (_: Throwable) {
            }
            prevNmHandler?.uncaughtException(t, e)
        }
    } catch (_: Throwable) {
    }
"""

def main() -> int:
    if not TARGET.exists():
        print(f"[inject-crash-handler] target missing: {TARGET}", file=sys.stderr)
        return 1
    src = TARGET.read_text()
    if MARKER in src:
        print("[inject-crash-handler] already present — skipping")
        return 0
    # Insert immediately after the onCreate() super.onCreate() call.
    pattern = re.compile(
        r"(override fun onCreate\(\)\s*\{\s*super\.onCreate\(\)\n)"
    )
    new_src, n = pattern.subn(lambda m: m.group(1) + SNIPPET, src, count=1)
    if n != 1:
        print("[inject-crash-handler] onCreate anchor not found", file=sys.stderr)
        return 1
    TARGET.write_text(new_src)
    print("[inject-crash-handler] injected into", TARGET)
    return 0

if __name__ == "__main__":
    sys.exit(main())
