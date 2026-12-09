# NaagMoney — Architecture Overview

*A non-technical summary for collaborators. This document does NOT contain
source code — it describes the system at a high level so you can understand
the project without accessing the codebase.*

## What Is NaagMoney?

A multiplayer snake battle arena game (slither.io style) where players:
- Enter arenas with a chip buy-in.
- Eat food + defeat other snakes to collect chips.
- Extract alive to bank their winnings.
- Compete on global leaderboards + championships.

## Tech Stack

- **Frontend**: Next.js 16 (React, TypeScript, Tailwind CSS, shadcn/ui).
- **Backend API**: Next.js API routes (server-side, Prisma ORM).
- **Game Server**: Bun (separate mini-service on port 3001, WebSocket).
- **Database**: PostgreSQL (embedded for dev, Docker for production).
- **Mobile**: Capacitor (wraps the web app for iOS/Android).
- **Payments**: StoreKit 2 (iOS) + Google Play Billing (Android) + Stripe Checkout (web).
- **Ads**: Google AdMob (native rewarded video, SSV-verified) + Ad Placement API (web).

## What's Built

### Game
- 30 online arenas (10c → 1Bc buy-in) + 3 practice arenas (free).
- 500 bots per arena with 1:1 eviction (bots drop as real players join).
- Server-authoritative: all game logic (movement, collision, AI) runs on the
  game server. The client only renders snapshots.
- 60Hz tick rate, snapshot fan-out worker pool (opt-in via SNAPSHOT_WORKERS env).
- 6 bot types (predator, coiler, baiter, interceptor, grazer, trapper, ranked).

### Auth
- Email/password, guest (age-gated), Google/Facebook/Apple OAuth.
- Concurrent-login prevention: second device gets a "Take over?" dialog;
  the old device gets a "logged in elsewhere" message.
- Session: JWT httpOnly cookies, tokenVersion for invalidation.

### Monetization
- 6 Ad-Free Time Passes ($1.19–$34.99, one-time consumable).
- Server-authoritative IAP (idempotent on storeOrderId).
- Web Stripe Checkout (same idempotency pattern).
- Rewarded ads (watch to unlock 10-min pre-join window).

### Compliance (App Store + Play Store)
- Age gate (13+ + Terms/Privacy acceptance, backend-enforced).
- ATT prompt on-demand (not at app launch).
- Google UMP consent (EEA).
- Native Sign in with Apple (ASAuthorizationAppleIDRequest).
- Lucky spin removed (no loot-box odds issue).
- PrivacyInfo.xcprivacy, branded offline page, APP-REVIEW-NOTES.

### Security
- Banned-player re-check (60s per connection).
- Game-token refresh (before 1h JWT expiry).
- 20s first-connection timeout + "Game server unreachable" overlay.
- CSRF protection on all mutating API routes.

## What's Remaining

### Operator-side (no code needed)
1. Fill 8 legal placeholders (privacy + terms — hosting region, EU rep, jurisdiction, etc.).
2. Create IAP products in Google Play Console + App Store Connect.
3. Set up Stripe account + products + webhook.
4. Set up AdMob (app IDs, rewarded ad unit, SSV callback, UMP GDPR message).
5. Set up OAuth apps (Google, Facebook, Apple Developer console).
6. Run `bun run mobile:sync:all` (native build — pulls pods).
7. Enable `SNAPSHOT_WORKERS=4` in production.
8. Load-test 500 concurrent WS clients.

### Potential future work
- Additional bot types or arena tiers.
- Clan system enhancements.
- Championship automation.
- Push notifications.
- More cosmetic skins.
