#!/usr/bin/env python3
"""Generate the PWA PNG icon set from public/logo.svg (Tier-4 M2).

Outputs (all opaque except purpose=any set, which keeps the logo's own
rounded-square look):
  public/icons/icon-192.png          purpose=any
  public/icons/icon-512.png          purpose=any
  public/icons/icon-maskable-192.png purpose=maskable (logo at 80% on theme bg)
  public/icons/icon-maskable-512.png purpose=maskable
  public/apple-touch-icon.png        180x180 for iOS home screen

Sanity check: the Z-mark is white (#FFFFFF) on a #2D2D2D square — the script
fails loudly if a render comes out blank so a broken icon never ships.
"""
import subprocess
import sys

def main():
    res = subprocess.run(["bun", "scripts/generate-branding.ts"])
    sys.exit(res.returncode)

if __name__ == "__main__":
    main()

