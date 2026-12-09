# ADS-SETUP.md — Rewarded ads via AdMob (operator runbook)

Ads appear at exactly ONE surface: the pre-join gate of online arenas
("Watch Ad to Unlock 10 Min"). Ads NEVER interrupt gameplay. The reward is
a 10-minute free-join window credited SERVER-SIDE through Google's signed
Server-Side Verification (SSV) callback — the client can never mint chips.

The code is ready. What remains is YOUR operator configuration:

## 1. AdMob account + app entries

1. Create/find your AdMob account (apps.admob.com).
2. **Apps → Add app** twice — one Android app, one iOS app, both named
   NaagMoney, store ids linked after the apps are live.
3. Copy the **App IDs** (`ca-app-pub-XXX~YYY`).

## 2. Replace the TEST app ids in app.json

`app.json` → plugin `react-native-google-mobile-ads`:

```json
"androidAppId": "ca-app-pub-XXXXXXXXXXXXXXXX~NNNNNNNNNN",   // YOUR Android App ID
"iosAppId":     "ca-app-pub-XXXXXXXXXXXXXXXX~NNNNNNNNNN"    // YOUR iOS App ID
```

They currently hold Google's official TEST app ids
(`ca-app-pub-3940256099942544~3347511713` Android /
`~1458002511` iOS). Shipping with test ids is safe but earns nothing.

## 3. Rewarded ad units + eas.json

1. AdMob → Apps → your app → **Ad units → Add ad unit → Rewarded**.
2. Create one rewarded unit per platform. Copy the unit ids
   (`ca-app-pub-XXX/NNN`).
3. Put them in `eas.json` → `build.production.env`:

```json
"EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ANDROID": "ca-app-pub-XXX/NNN",
"EXPO_PUBLIC_ADMOB_REWARDED_UNIT_IOS": "ca-app-pub-XXX/NNN"
```

While these are empty, the app intentionally runs the labeled MOCK ad
flow (`useMockAds()` in `src/lib/ads.ts`) — a simulated "TEST AD" screen.
A production build MUST have real ids or Google Play will flag simulated
ads. (`EXPO_PUBLIC_ADS_MOCK=1` force-overrides to mock for dev builds.)

## 4. Server-side verification (SSV) — website side

- AdMob → Settings → **SSV callback** — register
  `https://www.naagmoney.com/api/ads/ssv` as the callback URL. Google then
  signs the reward callback; the website endpoint verifies the signature
  and credits the nonce issued by `/api/ads/session`.
- The app passes the nonce as `serverSideVerificationOptions.customData`
  (src/lib/ads.ts) and polls `/api/ads/session?nonce=` — no client trust.
- `public/ads.txt` (website) must carry your publisher id — the website
  repo already ships one; update it with YOUR `google.com, pub-XXX, DIRECT`.

## 5. Consent (UMP + ATT) — already implemented

- Google UMP consent flow runs before the SDK initializes
  (`AdsConsent.requestInfoUpdate` → `loadAndShowConsentFormIfRequired`).
- iOS App Tracking Transparency prompt runs before any ad load
  (`NSUserTrackingUsageDescription` is set in app.json).
- A "Privacy options" entry point (`showPrivacyOptionsForm()`) is wired for
  EEA re-consent.
- Keep the skAdNetworkItems list in app.json (already populated with
  Google's required network ids).

## 6. Play Console / App Store declarations (mirror the code)

- **Play Console → App content → Ads**: YES, the app shows ads (rewarded,
  pre-join only).
- **Data safety**: collect advertising ID (AD_ID permission already in
  app.json) for advertising/analytics purposes.
- **Apple App Privacy**: third-party ad data collection via AdMob/UMP.

## 7. Testing checklist

- [ ] Dev build (EXPO_PUBLIC_ADS_MOCK=1): gate shows the labeled TEST AD
      simulation, `/api/ads/mock-complete` credits the window, join works.
- [ ] Release build with real unit ids: Google's test rewarded unit
      (`ca-app-pub-3940256099942544/5224354917`) plays a real ad.
- [ ] Swap in your real unit id → ad fills in your country (new units take
      a few hours to serve).
- [ ] EEA VPN test: UMP consent form appears before the ad; declining still
      serves non-personalized ads (never a crash).
- [ ] Watch an ad, then join twice within 10 minutes → second join needs NO
      ad (window active).
- [ ] Pass holder (any Time Pass) → gate says "No ads — you're covered",
      never requests an ad.
