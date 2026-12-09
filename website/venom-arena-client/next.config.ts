import type { NextConfig } from "next";

const securityHeaders = [
  // Audit SEC-03 fix: basic security headers were entirely absent.
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains",
  },
  // Permissive CSP: the app loads fonts/scripts/styles from same origin,
  // needs Google/Facebook/Apple OAuth + AdMob (native) + AdSense H5 Games
  // (Ad Placement API on web) + image CDNs. Tighten in prod once the full
  // allowlist of third-party origins is confirmed.
  {
    key: "Content-Security-Policy",
    value:
      "default-src 'self'; " +
      // Ad Placement API loader + Google ad serving scripts (desktop rewarded ads)
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.googletagmanager.com " +
      "https://fundingchoicesmessages.google.com https://pagead2.googlesyndication.com " +
      "https://googleads.g.doubleclick.net https://tpc.googlesyndication.com https://adservice.google.com " +
      // Cloudflare auto-injects its Web Analytics beacon (static.cloudflareinsights.com)
      // when Web Analytics is enabled in the Cloudflare dashboard — without this
      // entry the browser blocked it (console CSP error) AND Cloudflare analytics
      // collected no visitor data.
      // AdSense additionally loads its "sodar" helper from ep*.adtrafficquality.google
      // on every ad render — blocked by the old list, which also threw an
      // "Uncaught (in promise) undefined" inside show_ads_impl.
      "https://static.cloudflareinsights.com https://*.adtrafficquality.google; " +
      "style-src 'self' 'unsafe-inline'; " +
      "font-src 'self' data:; " +
      "img-src 'self' data: https: blob:; " +
      "connect-src 'self' https: wss: ws:; " +
      // Rewarded video / ad creatives render inside cross-origin iframes.
      // ep*.adtrafficquality.google hosts AdSense's sodar/related frames and
      // www.google.com hosts Google survey/consent frames — both were blocked
      // by the old list ("Framing 'https://ep2.adtrafficquality.google/'
      // violates ... frame-src" console errors on every ad page).
      "frame-src https://googleads.g.doubleclick.net https://tpc.googlesyndication.com " +
      "https://fundingchoicesmessages.google.com https://www.youtube.com " +
      "https://*.adtrafficquality.google https://www.google.com; " +
      "frame-ancestors 'none'; " +
      "base-uri 'self'; " +
      "form-action 'self' https:",
  },
];

const nextConfig: NextConfig = {
  output: "standalone",
  // Disable the floating Next.js DevTools overlay (Route Info / Preferences
  // panel) during `next dev`. It's a developer helper, not part of the actual
  // app UI — but it confused end users previewing the app. The overlay is
  // also absent in production builds (`next build && next start`) automatically,
  // so this flag only affects dev mode.
  devIndicators: false,
  // Pin the Turbopack workspace root to this app directory. Without this,
  // Turbopack walks up and finds the sandbox scaffold's bun.lock at
  // /home/z/my-project and serves the scaffold app instead of the game.
  turbopack: {
    root: __dirname,
  },
  // T5: production verification builds write to .next-prod-build so they
  // never clobber the live dev server's .next (zero-downtime `npm run
  // build:prod` while `next dev` keeps running). Normal dev/build untouched.
  distDir: process.env.NEXT_PROD_BUILD === "1" ? ".next-prod-build" : ".next",
  // Audit LAUNCH-01 fix: do NOT ignore TypeScript build errors. The previous
  // `typescript: { ignoreBuildErrors: true }` let type regressions ship to
  // production silently, contradicting the "tsc 0 errors" handoff claim.
  // The `typecheck` npm script (tsc --noEmit) is now the CI gate; `next build`
  // also runs tsc and will fail the build on type errors.
  allowedDevOrigins: [
    "preview-ws-71254a19-f2f4-4ab7-8bd2-4fcf6a485170.space-z.ai", // current app preview
    "preview-chat-957f1c55-9e09-43e9-9028-b910be75fc23.space-z.ai", // legacy preview
    "*.space-z.ai", // future preview domain renames (wildcard subdomains)
    "localhost", // local dev testing (HMR socket must match the origin)
    "127.0.0.1", // local dev testing (IPv4 loopback)
  ],
  // Audit SEC-03 fix: security headers applied to all routes.
  // PLUS: long-term cache for static images (logo, landing images, icons)
  // so the browser doesn't re-download them on every page load.
  async headers() {
    return [
      {
        // Audio assets: 1-day cache + must-revalidate so a swapped
        // theme.mp3 is picked up within a day. FIX S8 (2026-12-06 iPhone
        // audit): the iPhone music fix streams the whole 67MB file ONCE per
        // session; with the old max-age=300 every visit after 5 minutes
        // re-downloaded all 67MB again on a phone. One day keeps the
        // HTTP cache warm across the day's sessions (reload = near-instant
        // music) while a swapped file still propagates within a day.
        // Range requests still work — Next.js passes them through.
        source: "/audio/(.*)",
        headers: [
          { key: "Cache-Control", value: "public, max-age=86400, must-revalidate" },
        ],
      },
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
      {
        // Cache all static images for 1 year (immutable). The ?v=N query
        // string in the URL busts the cache when we update the image.
        source: "/login-logo(.\\*)",
        headers: [
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
      {
        source: "/landing/(.*)",
        headers: [
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
      {
        source: "/brand/(.*)",
        headers: [
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
    ];
  },
};

export default nextConfig;
