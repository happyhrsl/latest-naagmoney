#!/usr/bin/env python3
"""Generate branded Android launcher icons + splash screens from public/logo.svg
(T5 follow-up: replace the stock Capacitor template art with Venom Arena brand).

Outputs (exact dimensions read from the existing template files):
  android/.../mipmap-*/ic_launcher.png           legacy square (logo render)
  android/.../mipmap-*/ic_launcher_round.png     circular crop
  android/.../mipmap-*/ic_launcher_foreground.png transparent + mark (safe zone)
  android/.../drawable*/splash.png               theme bg + white mark

Also flips values/ic_launcher_background.xml from template #FFFFFF to the
logo square color #2D2D2D so the adaptive background matches the brand.
Sanity: fails loudly if any render comes out blank (cairosvg CSS guard).
"""
import subprocess
import sys

def main():
    res = subprocess.run(["bun", "scripts/generate-branding.ts"])
    sys.exit(res.returncode)

if __name__ == "__main__":
    main()

