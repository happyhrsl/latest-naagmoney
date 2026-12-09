# Music asset

Drop the game theme track here as `theme.mp3` — the music engine
(`src/lib/audio.ts`) loops `/audio/theme.mp3` whenever Settings → Music is on
(on by default).

Guidelines:

- **Name matters**: the file must be exactly `theme.mp3` (single source, no
  config). While it is absent the game simply plays no music — SFX are
  unaffected.
- **Size**: encode at 96–160 kbps to keep the download small for mobile
  players (the element streams, but the file is still fetched once per
  session for music-on users).
- **Loop feel**: a 30–90 s track works best; `loop` restarts from the
  beginning after each pass.
- **Swapping the track later**: replace the file and ship a new build — the
  service-worker VERSION bump (prebuild stamp) invalidates cached copies on
  returning players' devices.
- **Rights**: only ship a track the operator holds a licence for (store
  review will ask).
