# Website patch — Jan 1 automatic year-close + year-proofing

What this is: the COMPLETE fix for the Jan 1 championship problem, written for
the website/backend repo (`venom-arena-client`). It is saved here as a durable
backup and handover package.

## Files
- `jan1-rollover-and-year-fix.patch` — the full git diff (17 files). Apply on
  the website repo with:  `git apply jan1-rollover-and-year-fix.patch`
- `championship-finalize.ts` — the one NEW file (untracked in git, so it is
  NOT inside the patch). Copy it to `src/lib/championship-finalize.ts`.
  (If applying with git apply, create it from this copy.)

## What the fix does (plain English)
1. Winners were picked by a manual command; the automatic Jan 1 reset zeroed
   everyone's chips first — so winners were picked from empty wallets (or got
   their prizes wiped). NOW: on Jan 1 (IST) the system automatically
   snapshots final standings -> crowns winners from pre-reset chips -> resets
   wallets -> pays prizes into the fresh wallets -> writes the archive, all in
   one protected step. No admin action, no wrong winners, no lost prizes.
2. A permanent year-end standings snapshot is stored (GameConfig
   `championship_final_standings_<year>`) for audit/handover.
3. Every hardcoded "2026" (standings, registration, archives, labels, crown
   titles, countdown) now uses the real IST year — January 2027 needs NO code
   edits.
4. Holiday bonuses (New Year, Republic Day, Independence Day, Gandhi Jayanti,
   Christmas, Valentine's) now repeat every year automatically.

## Status
- Written + type-checked (tsc --noEmit PASSED on the website repo).
- NOT deployed: the website git is never pushed from this repo without the
  owner's explicit approval.
- The matching APP-side changes are committed in naagmoney-native.
