# IAP Setup — Ad-Free Time Passes (Google Play + App Store)

NaagMoney sells **one thing for real money**: the ad-free Time Pass matrix
(USD, one-time, non-subscription). The old real-money chip-pack store was
retired and fully removed (2026-09) — chips are earned through gameplay and
free rewarded ads only. This keeps the game outside simulated-gambling
rating questions on both stores.

## How the flow works (already implemented)

- Client (native shell only) buys a pass via cordova-plugin-purchase v13.
- Purchase proof (Android `purchaseToken` / iOS StoreKit 2 JWS) is posted to
  `/api/store/verify-pass`.
- The SERVER verifies with Google/Apple, resolves the plan from
  `src/lib/pass-catalog.ts` (client never states entitlements), and applies
  the credit idempotently in `src/lib/pass-order.ts`.
- `PassOrder.storeOrderId` is UNIQUE — a replayed receipt can never
  double-credit.
- Purchases are bound to the player via obfuscatedAccountId / appAccountToken.
- Unfinished purchases auto-reconcile on next app start
  (approved → verify-pass → finish recovery).

## Product IDs (create these in BOTH consoles)

| SKU      | Product id      | Duration | USD    | Bundled Tickets |
|----------|-----------------|----------|--------|-----------------|
| pass-5d  | `venom.pass.5d`  | 5 days   | $1.19  | 10  |
| pass-15d | `venom.pass.15d` | 15 days  | $2.99  | 30  |
| pass-30d | `venom.pass.30d` | 30 days  | $5.99  | 70  |
| pass-3m  | `venom.pass.3m`  | 3 months | $11.99 | 160 |
| pass-6m  | `venom.pass.6m`  | 6 months | $19.99 | 320 |
| pass-1y  | `venom.pass.1y`  | 1 year   | $34.99 | 700 |

## Android — Google Play Console (one-time, ~1 hour)

1. **Create the app** (if not done): package name MUST be `com.naagmoney.game`
   (matches `capacitor.config.ts` appId). Different package name? Set
   `GOOGLE_PLAY_PACKAGE_NAME` env to override.
2. **Monetise → Products → In-app products**: create the 6 products above,
   type **Managed product** (consumable). Activate them.
3. **Service account for verification**:
   - Google Cloud Console → new service account (name: `naagmoney-iap`).
   - Create a JSON key → download it.
   - Play Console → Users & permissions → invite the service-account email,
     grant **"View financial data"** + **"Manage orders and refunds"** (API access).
4. **Env vars** (in the server's `.env`):
   ```
   GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL=naagmoney-iap@<project>.iam.gserviceaccount.com
   GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
   ```
   (keep the `\n` escapes inside the quotes — the verifier un-escapes them)
5. **License testers** (Setup → License testing): add your Gmail(s) so you can
   buy with test cards that charge nothing.

## iOS — App Store Connect (one-time, ~1 hour)

1. **Agreements, Tax, and Banking**: accept the Paid Applications agreement
   (purchases 503 without it even if code is fine).
2. **In-App Purchases**: create the 6 products above, type **Consumable**,
   with the same prices. State "Ready to Submit" is fine; they go live with the app.
3. **Bundle ID**: the app must use `com.naagmoney.game`. Different? Set
   `APPLE_BUNDLE_ID` env to override (REQUIRED env for iOS either way):
   ```
   APPLE_BUNDLE_ID=com.naagmoney.game
   ```
4. **Sandbox testers** (Users and Access → Sandbox → Testers): create one for
   device testing. StoreKit 2 sandbox purchases verify against the SAME code
   path (environment is recorded on the order, not blocked — App Review pays
   in sandbox too).

## Android build (APK/AAB) with the billing plugin

The npm dependency `cordova-plugin-purchase@13` is already in `package.json`.
On your build machine:

```bash
npm install
npx cap add android          # if android/ not generated yet
npm run mobile:sync            # inject-admob-ids.mjs → mobile-preflight.sh → cap sync (wires native plugin + validates AdMob IDs)
npx cap open android         # build APK/AAB in Android Studio as usual
```

Play Billing library is bundled by the plugin; nothing else to configure.
Test on device with a license tester account: buy a pass → you should see the
purchase sheet → the ad-free entitlement + tickets are credited instantly.

## Server env summary

| Variable                              | Required for | Default                |
|---------------------------------------|--------------|------------------------|
| `GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL`   | Android      | —                      |
| `GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY` | Android  | —                      |
| `GOOGLE_PLAY_PACKAGE_NAME`            | Android      | `com.naagmoney.game`    |
| `APPLE_BUNDLE_ID`                     | iOS          | — (required for iOS)   |

After adding them, restart the server. Server readiness is surfaced at request
time — if any required env var is unset, `iap-verifier.ts` throws
`IapNotConfiguredError` and `/api/store/verify-pass` returns HTTP 503
`store_not_configured` (see `verify-pass/route.ts` lines 131-137).

## Restore purchases

`GET /api/store/restore` returns the current server-side entitlement state
(ad-free expiry, tickets). It is called from the Ad-Free panel — this
satisfies App Store Guideline 3.1.1 (restore mechanism for non-consumables)
without re-prompting the store.

## Entitlement semantics

- `adFreeUntil` active → the pre-join ad gate NEVER appears (no ads anywhere).
- Tickets: 1 ticket = one completely free entry (no buy-in, no ad) to Jade
  Corridor (`tier-8`) only; redeemed atomically in `/api/match/join`.
- Stacking: a purchase made while a pass is active EXTENDS the current expiry
  by the bought duration; bundled tickets are credited upfront with a
  `TicketLedger` row.

Show the non-refundable clause (`PASS_LEGAL_TEXT` in pass-catalog.ts)
verbatim in the store listing (always visible below the pass cards):
"All purchases of Time Passes and bundled Virtual Tickets are final and
non-refundable. If an account is closed, deleted, or banned for cheating,
all remaining unexpired time and unused tickets are permanently forfeited
without liability."

## Store-review notes

- One-time passes with server entitlement — standard pattern, accepted worldwide.
- **No purchasable wagering currency** — chips have no real-money price tag
  anywhere, and no cash-out exists. This avoids simulated-gambling rating
  friction entirely (declare only ads + online interaction in the rating
  questionnaires).
- The web/PWA build shows a "purchase in the mobile app" notice instead of a
  paywall — web-only users cannot purchase; the native app's StoreKit/Play
  Billing is the only purchase path. This keeps the PWA outside Play's
  billing-policy scope. **(When Stripe Checkout is configured per the
  section below, the web/PWA build ALSO offers the pass cards via Stripe —
  the iOS/Android native apps are NOT affected, they keep using StoreKit /
  Play Billing, and MUST NOT link out to the web purchase.)**

## Web — Stripe Checkout (optional)

A second, OPTIONAL purchase surface for web / PWA users. When configured,
web users can buy ad-free Time Passes from the website using a card via
**Stripe Checkout** — Stripe's hosted payment page (no merchant PCI scope,
no card data touches our server). The native iOS / Android apps are
UNTOUCHED — they keep using `cordova-plugin-purchase` (StoreKit 2 / Play
Billing) via `purchasePassAndVerify` → `POST /api/store/verify-pass`.

**Why this is policy-safe (Apple 3.1.1 + Google Play Payments):**

- Apple's IAP requirement (Guideline 3.1.1) applies to **digital goods
  sold INSIDE an iOS app**. A web purchase made in a browser on
  www.naagmoney.com is NOT an in-app purchase — it's a website
  transaction outside Apple's IAP scope (same as buying a subscription on
  a publisher's website). The native iOS app MUST NOT link out to the web
  purchase or direct users to buy on the web (Apple 3.1.1 prohibits
  "external purchase links" inside the app — see App Store Review Guideline
  3.1.1 + the External Link Account / External Purchase Link entitlements).
- Google Play's Payments policy applies to **digital goods sold inside an
  Android app distributed via Google Play**. Same as above — a web
  purchase is a website transaction, NOT Play Billing scope. The Android
  app MUST NOT link out to the web purchase.
- The web flow is ONLY available on the website / PWA loaded directly from
  www.naagmoney.com. The native apps don't even render the Stripe path —
  the AdFree panel gates on `isNativeApp() && nativeBillingAvailable()`
  first (the native branch), only falling through to the web branch when
  NOT in a native app.
- The entitlement (adFreeUntil + bundled Virtual Tickets) syncs to the
  player's account server-side — a web purchase is respected inside the
  native app via `GET /api/store/restore` (already implemented). The
  native app does NOT need a web-link-out feature for this.

### Flow (mirrors the server-authoritative native IAP pattern)

```
Native IAP:    cordova-plugin-purchase → POST /api/store/verify-pass →
               server verifies with Google/Apple → credit via pass-order.ts
               (idempotent on PassOrder.storeOrderId)

Web (Stripe):  POST /api/store/create-checkout-session → Stripe Checkout
               (redirect to hosted payment page) → user pays →
               POST /api/store/stripe-webhook (signed callback) →
               server verifies Stripe signature → credit via the SAME
               pass-order.ts (idempotent on PassOrder.storeOrderId =
               `stripe:<sessionId>`)
```

The idempotency key `stripe:<sessionId>` is prefixed so it cannot collide
with native store order IDs (Google purchaseToken / Apple JWS
originalTransactionId) on the `PassOrder.storeOrderId` UNIQUE constraint.

The `PassOrder.store` column is plain `String` (not an enum), so the new
value `'stripe'` slots alongside `'play' | 'appstore' | 'admin'` without a
schema migration.

### Operator steps (one-time, ~1 hour)

1. **Create a Stripe account** — https://dashboard.stripe.com/register
   (or use an existing one). Complete the business verification (Stripe
   activates the account after the standard KYC checks — typically 1-2
   days).

2. **Create the 6 products + prices** in the Stripe dashboard → Products:
   - One product per pass tier (5 Days, 15 Days, 30 Days, 3 Months, 6
     Months, 1 Year). Name them after the `label` in
     `src/lib/pass-catalog.ts` so support can match them.
   - For each product, create a ONE-TIME price (NOT recurring) in USD
     matching the `priceUsd` field:
     | SKU      | Product id      | USD    |
     |----------|------------------|--------|
     | pass-5d  | venom.pass.5d    | $1.19  |
     | pass-15d | venom.pass.15d   | $2.99  |
     | pass-30d | venom.pass.30d   | $5.99  |
     | pass-3m  | venom.pass.3m    | $11.99 |
     | pass-6m  | venom.pass.6m    | $19.99 |
     | pass-1y  | venom.pass.1y    | $34.99 |
   - Copy each price's `price_…` ID — you'll paste them into the env vars
     below.

3. **Set the env vars** in the server's `.env` (and `.env.local` for
   local dev):
   ```
   STRIPE_SECRET_KEY=sk_test_xxx        # sk_live_xxx in prod
   STRIPE_WEBHOOK_SECRET=whsec_xxx      # from the webhook endpoint (step 4)
   STRIPE_PRICE_PASS_5D=price_xxx
   STRIPE_PRICE_PASS_15D=price_xxx
   STRIPE_PRICE_PASS_30D=price_xxx
   STRIPE_PRICE_PASS_3M=price_xxx
   STRIPE_PRICE_PASS_6M=price_xxx
   STRIPE_PRICE_PASS_1Y=price_xxx
   APP_URL=https://www.naagmoney.com  # public https URL for redirects
   NEXT_PUBLIC_STORE_WEB_ENABLED=true   # client-visible UI gate
   ```
   `APP_URL` falls back to `MAIN_SERVER` if unset. `NEXT_PUBLIC_STORE_WEB_ENABLED`
   is the client-visible flag that lets the AdFree panel (a 'use client'
   component) know to show the pass cards with "Buy with card" buttons —
   STRIPE_SECRET_KEY is server-only and not inlined into the client bundle.
   See `.env.example` → "Web payments (Stripe Checkout — optional,
   web-only)" for the full notes.

4. **Configure the webhook endpoint** in the Stripe dashboard →
   Developers → Webhooks → "Add endpoint":
   - **Endpoint URL**: `https://YOUR-DOMAIN/api/store/stripe-webhook`
     (e.g. `https://www.naagmoney.com/api/store/stripe-webhook`).
   - **Events to send** (exactly these three — selecting "all events"
     would clutter the route with no-op handlers + hit Stripe's event
     volume limits):
     - `checkout.session.completed`
     - `checkout.session.async_payment_failed`
     - `payment_intent.payment_failed`
   - After creating the endpoint, click it open → "Signing secret" →
     "Reveal" → copy the `whsec_…` value into `STRIPE_WEBHOOK_SECRET`.
   - **Critical**: the webhook verifies the Stripe-Signature HMAC over the
     RAW request body. Next.js `req.text()` returns the unparsed bytes;
     `req.json()` would parse-then-re-serialize and break the signature.
     The route opts into `runtime: 'nodejs'` + `dynamic = 'force-dynamic'`
     to guarantee the raw body is preserved.

5. **Test the webhook with Stripe CLI** (dev / local):
   ```bash
   # Install stripe-cli: https://docs.stripe.com/stripe-cli
   # Log in once:
   stripe login
   # Forward Stripe events to your local dev server:
   stripe listen --forward-to localhost:3000/api/store/stripe-webhook
   # In a second terminal, trigger a test checkout:
   stripe trigger checkout.session.completed
   ```
   The route logs `[store/stripe-webhook] signature verification failed: …`
   on a forged request (returns 400 — Stripe does NOT retry), and
   `[store/stripe-webhook] handler error …` returning 500 on a transient
   failure (Stripe retries — idempotency on `storeOrderId` makes the retry
   safe).

6. **Test the end-to-end flow on the website**:
   - Sign in on the web (NOT inside the native app).
   - Open the AdFree panel — you should see the pass cards with
     "Buy with card · $X" buttons (and the green "Buy with card — secure
     checkout via Stripe" notice at the top).
   - Click a tier → redirected to Stripe Checkout → pay with a test card
     (4242 4242 4242 4242, any future expiry, any CVC) → redirected back
     to `/store/success?session_id=…`.
   - The success page calls `GET /api/store/restore` to sync the
     entitlement. If the webhook hasn't fired yet (rare — typically fires
     within 1-2s of the redirect), the page shows "Finalizing your
     purchase…" and polls restore once after 2s.
   - Open the lobby → your wallet shows the active Ad-Free Pass + the
     bundled Virtual Tickets.
   - Open the native app (signed into the same account) → tap "Restore"
     in the AdFree panel → your web purchase appears.

7. **Verify the native apps are NOT affected**:
   - The iOS app + Android app MUST NOT link out to the web purchase.
     The AdFree panel gates on `isNativeApp() && nativeBillingAvailable()`
     first — the native branch is unchanged.
   - Inside the native app, clicking "Buy · $X" still triggers
     `purchasePassAndVerify` → `POST /api/store/verify-pass` (the native
     IAP path). The Stripe route is never called from inside the native
     app — Apple 3.1.1 + Google Play Payments prohibit app-to-web
     link-out for purchases.
   - A web purchase made outside the native app IS respected inside the
     native app via `GET /api/store/restore` (entitlement syncs to the
     account, not the device) — no app-to-web link-out needed.

8. **Switch from test to live mode** when ready:
   - In the Stripe dashboard, toggle "Test mode" → off.
   - Update env: `STRIPE_SECRET_KEY=sk_live_xxx` (NOT sk_test), recreate
     the webhook endpoint in live mode (test + live endpoints have
     DIFFERENT signing secrets — copy the new `whsec_…`), recreate the
     prices in live mode (price_xxx IDs differ between test and live),
     update `STRIPE_PRICE_PASS_*` and `STRIPE_WEBHOOK_SECRET` accordingly.
   - Restart the server. The `webPassPurchaseEnabled()` check picks up
     the new env at boot.

