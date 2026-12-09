# IAP-SETUP.md — Ad-Free Time Pass purchases (operator runbook)

The app sells ONLY the 6 one-time **Ad-Free Time Passes** (real-money chip
packs are retired to dodge simulated-gambling ratings). Purchases are
**server-authoritative**: the client never grants entitlements. After the
store purchase completes, the proof is POSTed to the website backend
`/api/store/verify-pass`, the server verifies with Google/Apple, credits the
pass + bundled tickets idempotently (unique `storeOrderId`), and only then
does the client finish the transaction.

All product ids, prices and bundled tickets live in
`src/lib/pass-catalog.ts` — single source of truth.

## 1. Product matrix (create BOTH stores with matching ids/prices)

| SKU       | Store product id    | Duration | Price (USD ref) | Bundled tickets |
|-----------|---------------------|----------|-----------------|-----------------|
| pass-5d   | `venom.pass.5d`     | 5 days   | $1.19           | 10              |
| pass-15d  | `venom.pass.15d`    | 15 days  | $2.99           | 30              |
| pass-30d  | `venom.pass.30d`    | 30 days  | $5.99           | 70              |
| pass-3m   | `venom.pass.3m`     | 3 months | $11.99          | 160             |
| pass-6m   | `venom.pass.6m`     | 6 months | $19.99          | 320             |
| pass-1y   | `venom.pass.1y`     | 1 year   | $34.99          | 700             |

Product id rules: lowercase alphanumerics, dots, underscores; must start
with a letter/number on Google Play. The ids above are valid for BOTH stores.

## 2. Google Play Console (Android)

1. **Play Console → Monetize → Products → In-app products → Create product**
   — one product per row above (`venom.pass.5d` … `venom.pass.1y`).
2. Set the price in each target currency (use the USD reference price and
   Google's price template; local pricing is automatic).
3. Fill title/description (these show in the purchase sheet):
   - Title: `NaagMoney Ad-Free Pass — 5 Days` (match the duration)
   - Description: `Removes all ads for the pass duration and bundles N Jade
     Corridor Virtual Tickets. One-time purchase, no subscription.`
4. **Activate** each product.
5. **Licensing tests**: Play Console → Setup → License testing — add your
   Gmail so test purchases are free while testing.
6. Set up a **service account** for the backend receipt check if the
   website's `/api/store/verify-pass` uses the Google Play Developer API
   (server owner task — see the website repo's IAP docs).

## 3. App Store Connect (iOS)

1. **App Store Connect → your app → In-App Purchases → Create** — one
   Non-Consumable per row above (one-time passes = Non-Consumable, NOT
   subscriptions).
2. Product id must be exactly `venom.pass.5d` … `venom.pass.1y`.
3. Price points matching the USD reference prices.
4. Localization (title/description) + a screenshot of the AdFree panel for
   each product (App Store Connect requires one for review).
5. **Sandbox testers**: Users and Access → Sandbox Testers — create test
   accounts for iOS purchase testing.
6. Agreements: the Paid Applications agreement must be signed before IAP
   works (App Store Connect → Business).

## 4. App-side switches

- `EXPO_PUBLIC_STORE_NATIVE_ENABLED=1` in `eas.json` (already set for
  `preview` + `production`). The `development` profile keeps it `0`.
- The bundle id / package name is `com.naagmoney.game` (app.json) — the
  products must live under the SAME app in both consoles.
- Nothing else: prices shown in-app come from the store via
  `fetchPassProducts()`; the USD fallback in pass-catalog only shows while
  the store products are missing.

## 5. Testing checklist (both platforms)

- [ ] Buy each pass in the store sandbox → "Time Pass activated!" toast,
      panel badge shows the expiry date, ticket count increases.
- [ ] Kill + relaunch mid-purchase → next launch reconciles (server
      re-verifies unfinished transactions).
- [ ] Cancel the payment sheet → no toast error, no credit.
- [ ] Restore button on a fresh install → "Purchases restored" / "No active
      purchases to restore.".
- [ ] Join Jade Corridor with a bundled Virtual Ticket → free entry, ticket
      count decrements.
- [ ] Double-charge guard: buy the same SKU twice → second purchase returns
      "Pass already active on this account." (server idempotency).

## 6. Store review notes

- Apple 3.1.1 / Google Play Payments: purchases happen ONLY in-app. The
  native app never links out to Stripe — `webPassPurchaseEnabled()` is
  permanently `false` on native.
- The AdFree panel shows the locked legal text (`PASS_LEGAL_TEXT` in
  pass-catalog.ts) verbatim at purchase time: final, non-refundable,
  forfeit on ban.
- Privacy: App.json declares `NSPrivacyCollectedDataTypePurchaseHistory`
  (linked, not tracking, app-functionality purpose) — mirror this in the
  App Privacy / Data Safety forms.
