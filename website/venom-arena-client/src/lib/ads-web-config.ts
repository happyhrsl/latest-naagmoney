// Shared (server + client-safe) configuration for REAL rewarded ads on
// desktop/web via Google's Ad Placement API (AdSense H5 Games Ads).
//
// Docs: https://developers.google.com/ad-placement
// No Capacitor/window imports here — this file is imported by both the API
// routes (server) and the browser ad lib (client).

// The AdSense publisher ID, e.g. 'ca-pub-1234567890123456'.
// The Ad Placement API loader is served from
// https://fundingchoicesmessages.google.com/i/{CLIENT_ID}.
export function webAdsClientId(): string {
  return (process.env.NEXT_PUBLIC_AFG_CLIENT_ID || '').trim();
}

// Google test-ads mode (data-adbreak-test="on") — always-fill TEST ads with
// zero revenue; used in staging BEFORE the site is AdSense-approved.
export function webAdsTestMode(): boolean {
  return process.env.NEXT_PUBLIC_AFG_TEST === 'true';
}

// True only when the client ID actually looks like a publisher ID. Gates every
// real-web-ads code path; when false the web falls back to TEST-AD mock (dev)
// or the pass/ticket message (production web without ads).
export function webRewardedConfigured(): boolean {
  return webAdsClientId().startsWith('ca-pub-');
}
