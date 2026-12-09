# BRAND-IP-CHECKLIST.md — "NaagMoney" brand shield (Playbook Layer 6)

Operator checklist — every item is an owner action (filings cannot be done
from code). Ordered by priority.

## 1. Trademark filing (do FIRST)

- Marks to file: word mark **"NaagMoney"** + logo (gold serpent icon).
- Classes: **Class 9** (downloadable mobile software) + **Class 41**
  (online entertainment / gaming services).
- Jurisdictions (in order): India (your base market), USA (large iOS revenue),
  then Madrid Protocol international registration covering the EU/UK where you
  plan to launch.
- Pre-filing conflict search (free):
  - India: ipindia.gov.in public search (word + device, classes 9 & 41)
  - USA: tmsearch.uspto.gov
  - Global: wipo.int/globalbranddatabase
  - Also search "NaagMoney", "Naag Money", "NagMoney", "Naagmoney" on both
    stores to spot existing squatters BEFORE filing.
- Use **™** from the filing date (already shown in-app); switch to **®** only
  after grant. Using ® before grant is a violation in most jurisdictions.

## 2. Copyright archive (timestamped proof)

- The private GitHub repo history IS your primary evidence — never rewrite
  history (no force-push to main; squash-to-new-branch instead).
- Archive with dated hashes: original serpent logo/vector sources, skin art
  PSD/Figma sources, the 73-minute theme track project files, SFX generator
  scripts (`scripts/generate-sfx.mjs`), and this repo's latest commit SHA.
- Store the archive outside GitHub too (e.g., a signed, dated zip on your own
  VPS + one offline copy) so takedown claims stand even if a repo is taken
  down.

## 3. Domain & social lock

- Own: naagmoney.com (DONE — live), plus defensively register:
  naagmoney.in, naagmoney.io, naagmoney.app, naagmoney.games, then common
  typos (naagmoney.co, naagm0ney.com) as budget allows.
- Social handles: @naagmoney on YouTube, Instagram, X, Discord, TikTok — even
  if unused, hold them (copycats monetize confusion).

## 4. DMCA / infringement takedown template (fill and send to stores)

```
Subject: [DMCA / Trademark Infringement] Takedown request — "APP NAME" by DEVELOPER

To: Google Play / Apple App Store legal (copyright/notices + trademark teams)

1. RIGHT HOLDER
   Name: <your legal name / company>
   Address: <address>
   Email: naagmoney@support.com
   Phone: <phone>

2. RIGHTS ASSERTED
   a) Copyright: original source code, UI, artwork and audio of the app
      "NaagMoney" (bundle id com.naagmoney.game), first published on
      <DATE> at <URL>. Evidence: timestamped git history (private repo,
      commit <SHA>) and dated asset archive.
   b) Trademark: application/registration No. <NUMBER> for "NaagMoney"
      (Class 9 / Class 41), <jurisdiction(s)>.

3. INFRINGING APP
   Store: Google Play / App Store
   Listing URL: <link>
   Developer name: <name>
   Evidence of copying: <what was copied — name, icon, UI, assets, code>

4. STATEMENT
   I state in good faith that the use described above is not authorized by
   the right holder, its agent, or the law, and that the information is
   accurate. Under penalty of perjury, I am the right holder or authorized
   to act on their behalf.

Signature: <name>
Date: <date>
```

- Google Play: use the DMCA form (support.google.com/legal → Play) AND the
  trademark complaint form — the trademark route usually acts faster for
  name/icon clones.
- Apple: App Store → Contact Us → Intellectual Property (copyright + trademark
  forms are separate).
- Typical removal window once accepted: 48–72 hours.
