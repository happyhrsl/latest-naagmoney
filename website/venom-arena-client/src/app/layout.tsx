import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider } from "@/components/providers/auth-provider";
import { AdsenseLoader } from "@/components/providers/adsense-loader";
import { ServiceWorkerRegister } from "@/components/providers/sw-register";
import { HideOnHome } from '@/components/hide-on-home';
import Script from 'next/script';

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "NaagMoney — Free Multiplayer Snake Battle Arena",
  description:
    "Play NaagMoney — a free multiplayer snake battle arena. Hunt virtual points, dodge predators, and extract your loot across 30 tiers. 100% free with virtual points. No real money, no gambling. Play now in your browser!",
  keywords: [
    // Core brand variants — captures all common misspellings
    "naagmoney",
    "nagamoney",
    "naag money",
    "naga money",
    // Snake keyword variants (the core game type)
    "snake game",
    "snake battle",
    "snake coins",
    "snake arena",
    "snake clash",
    "snake championship",
    "global snake championship",
    "global snake battle",
    "multiplayer snake",
    "online snake game",
    "pvp snake",
    // Naag / Naga / Nag variants (Hindi/Sanskrit root for snake)
    "naag game",
    "naag battle",
    "naag arena",
    "naga game",
    "naga battle",
    "naga arena",
    "nag game",
    "nag battle",
    "naag multiplayer",
    "naga multiplayer",
    // Game-type keywords
    "io game",
    "free online game",
    "browser game",
    "casual game",
    "multiplayer io game",
    "free browser game",
    "global championship game",
    "battle arena game",
  ],
  authors: [{ name: "NaagMoney" }],
  // Google Search Console site verification (added 2026-10-16).
  // Once verified in Search Console, this tag can be removed — but
  // keeping it is harmless + serves as a permanent ownership proof.
  verification: {
    google: "lUV1TgjlUAuXHQA-wKSmibye3hqLikLNtgLmVdipwI0",
    other: { "msvalidate.01": "FD7C969EA85BAA09B42379EABDAAB1EA" },
  },
  // SEO: allow indexing + follow links. Critical for appearing in Google search.
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  // Canonical URL — tells Google the authoritative URL for this page
  alternates: {
    canonical: "https://naagmoney.com",
  },
  // OpenGraph — for social media sharing (Facebook, Twitter, Discord, etc.)
  openGraph: {
    title: "NaagMoney — Free Multiplayer Snake Battle Arena",
    description:
      "Play free multiplayer snake battles. Hunt, harvest, and extract virtual points. 100% free-to-play — no real money, no gambling, no crypto.",
    url: "https://naagmoney.com",
    siteName: "NaagMoney",
    type: "website",
    images: [
      {
        url: "https://naagmoney.com/icons/icon-512.png",
        width: 512,
        height: 512,
        alt: "NaagMoney — Multiplayer Snake Battle Arena",
      },
    ],
  },
  // Twitter Card
  twitter: {
    card: "summary_large_image",
    title: "NaagMoney — Free Multiplayer Snake Battle Arena",
    description:
      "Play free multiplayer snake battles. Hunt, harvest, and extract virtual points. 100% free-to-play — no real money, no gambling, no crypto.",
    images: ["https://naagmoney.com/icons/icon-512.png"],
  },
  // T3 Mobile Shell (M3): PWA manifest + iOS web-app metadata
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "NaagMoney",
  },
  // T4-M2: PNG icon set for Android/Chrome install + iOS home screen.
  // SVG kept for modern browsers; PNGs satisfy manifest installability
  // (192+512 required) and apple-touch-icon needs to be opaque.
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

// T3 Mobile Shell (M1/M2/M6): the audit found NO viewport meta at all —
// mobile browsers defaulted to a 980px layout viewport (zoomed-out page),
// auto text inflation, pinch/double-tap zoom mid-game and pull-to-refresh.
// viewportFit=cover lets fixed UI opt into notch corners via safe-area CSS.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#0a0a0f",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        {/* Preload intro video + intro audio so they start playing instantly
            on first load (fixes "blank screen + lag" on first visit).
            NOTE: theme.mp3 (68 MB) is intentionally NOT preloaded via
            <link rel=preload>. That previously forced a full 68 MB fetch on
            EVERY page load, which crashed mobile Chrome tabs (OOM / "Aw,
            Snap!"). The chunked music player in audio.ts fetches theme.mp3
            in 512 KB Range chunks on demand, and the inline music-preload
            body script below warms chunk 0 (512 KB, conditional on cached
            size) in parallel with auth/intro — no full-file preload needed. */}
        {/* Google AdSense — HYDRATION NOTE (root cause of React error #418 in
            production):
            adsbygoogle.js injects its managed show_ads_impl script near the
            TOP of <head> the moment it EXECUTES — PROVEN in dev testing: even
            with the loader tag placed LAST in <head>, Google's injected
            script still landed BEFORE our schema-org script, so React found a
            foreign script where it expected the next head child → hydration
            mismatch → error #418 in production → React nuked the server DOM
            → Google auto-ads lost its anchor containers → the adsbygoogle
            "no_div" console error.
            FINAL FIX (2026-11-28): the loader is appended post-hydration by
            the AdsenseLoader client component (see bottom of <body>) — it
            creates a bare <script> in useEffect, so it carries NO
            "data-nscript" attribute (next/script's tag made AdSense log
            "AdSense head tag doesn't support data-nscript attribute" on
            every page). The <link rel=preload> below starts the DOWNLOAD
            early; only EXECUTION waits for hydration. AdSense site
            verification is satisfied by the raw-HTML meta tag below
            (Google's documented alternative to the script snippet), which
            the crawler reads without executing JS. */}
        <meta name="google-adsense-account" content="ca-pub-1463402022279356" />
        {/* Download-only warmup for the AdSense loader. It never executes from
            here (preload ≠ execute); execution happens post-hydration in
            AdsenseLoader. */}
        <link
          rel="preload"
          as="script"
          href="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-1463402022279356"
          crossOrigin="anonymous"
        />
        {/* SEO: Schema.org structured data — tells Google's crawler + AI
            exactly what this site is. Prevents AI overview hallucinations
            (e.g. "real money / crypto") by explicitly marking the site as
            a free-to-play VideoGame with virtual-only currency. */}
        <script
          id="schema-org"
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@graph": [
                {
                  "@type": "WebSite",
                  "@id": "https://naagmoney.com/#website",
                  "url": "https://naagmoney.com/",
                  "name": "NaagMoney",
                  "alternateName": [
                    "Nagamoney",
                    "Naag Money",
                    "Naga Money",
                  ],
                  "sameAs": [
                    "https://naagmoney.com",
                    "https://naagmoney.com/about",
                  ],
                  "description": "Free multiplayer snake battle arena (.io game). 100% free-to-play with virtual points. No real money, no gambling, no crypto.",
                  "publisher": { "@id": "https://naagmoney.com/#organization" },
                },
                {
                  "@type": "Organization",
                  "@id": "https://naagmoney.com/#organization",
                  "name": "NaagMoney",
                  "url": "https://naagmoney.com/",
                  "logo": "https://naagmoney.com/icons/icon-512.png",
                },
                {
                  "@type": "VideoGame",
                  "@id": "https://naagmoney.com/#game",
                  "name": "NaagMoney",
                  "alternateName": ["Nagamoney", "Naag Money"],
                  "description": "NaagMoney is a free multiplayer snake battle arena. Hunt, harvest, and extract virtual points across 30 tiers. 100% free-to-play — no real money, no gambling, no crypto.",
                  "url": "https://naagmoney.com/",
                  "genre": ["Multiplayer", "IO Game", "Snake", "Casual", "PvP", "Battle Arena", "Action"],
                  "gamePlatform": ["Web Browser", "Android", "iOS"],
                  "applicationCategory": "Game",
                  "operatingSystem": "Any (Web Browser)",
                  "playMode": "MultiPlayer",
                  "offers": {
                    "@type": "Offer",
                    "price": "0",
                    "priceCurrency": "USD",
                    "description": "Free to play. Virtual points only — no real money, no gambling, no crypto.",
                  },
                  "publisher": { "@id": "https://naagmoney.com/#organization" },
                },
              ],
            }),
          }}
        />
      </head>
      <body
        suppressHydrationWarning
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        <script
          id="theme-init"
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var s=localStorage.getItem('va.settings.v1');if(s){var p=JSON.parse(s);if(p.theme==='light'){document.documentElement.classList.add('light');document.documentElement.classList.remove('dark');return;}}}catch(e){}document.documentElement.classList.add('dark');})();`,
          }}
        />
        {/* Pre-fetch theme music bytes IMMEDIATELY on page boot (before React
            mounts, before auth session check). This runs in parallel with:
            (1) the auth session verification network call, (2) the intro video
            loading, (3) React hydration. By the time startMusic() runs (after
            the dashboard mounts), the 256KB chunk is already cached → only the
            ~200ms decode remains → music starts near-instantly instead of after
            5-15s of silence. Uses a Range request so only 256KB is fetched, not
            67MB — EXCEPT on engines that ignore Range (iPhone WebKit), where a
            200 + full body is detected by status and instead flags the player
            to use its one-time full-body stream (FIX S8). Safe to fail
            silently — startMusic() will fall back to fetching. */}
        <script
          id="music-preload"
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html: `(function(){try{
              // Read cached file size from localStorage (instant — no network)
              var sizeKey='naagmoney_music_size';
              var cachedSize=parseInt(localStorage.getItem(sizeKey)||'0',10);
              if(cachedSize>0){
                var CHUNK=256*1024;
                var end=Math.min(CHUNK-1,cachedSize-1);
                fetch('/audio/theme.mp3',{headers:{'Range':'bytes=0-'+end}})
                  .then(function(r){
                    if(!r.ok && r.status!==206) return null;
                    // FIX S8 (2026-12-06 iPhone audit): engines that ignore the
                    // Range header on fetch (iPhone WebKit — Safari AND Chrome)
                    // answer this chunk-sized request with status 200 + the FULL
                    // 67MB body. The old script read that whole body into
                    // __naagMusicChunk0 — a 67MB download on EVERY iPhone page
                    // load — which the player then discarded (length mismatch)
                    // and re-fetched under its own 8s abort that killed the
                    // music chain forever ("music stops after 12-15 sec").
                    // Now: detect the 200 by status, cancel the body (only
                    // headers arrive over the wire) and flag the player — the
                    // player streams the file ONCE with no short timeout and
                    // plays chunk 0 from the first ~256KB.
                    if(r.status===200){
                      try{ if(r.body){ r.body.cancel(); } }catch(e){}
                      window.__naagMusicRangeIgnored=true;
                      return null;
                    }
                    return r.arrayBuffer();
                  })
                  .then(function(buf){ if(buf){ window.__naagMusicChunk0=buf; } })
                  .catch(function(){});
              }
            }catch(e){}})();`,
          }}
        />
        <Script id="nm-app-loading" strategy="beforeInteractive">{`(function(){try{if(window.location.pathname!=='/')return;var s=window.location.search||'';if(s.indexOf('oauth=')!==-1)return;var st=document.createElement('style');st.id='nm-app-loading-css';st.textContent='body{visibility:hidden!important}#nm-app-loading-overlay,#nm-app-loading-overlay *{visibility:visible!important}';document.head.appendChild(st);var ss=document.createElement('style');ss.textContent='@keyframes nmloadspin{to{transform:rotate(360deg)}}';document.head.appendChild(ss);var d=document.createElement('div');d.id='nm-app-loading-overlay';d.style.cssText='position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#0a0a0a;color:#e5e7eb;font-family:system-ui,-apple-system,sans-serif;font-size:16px;z-index:2147483647';var inner=document.createElement('div');inner.style.cssText='display:flex;align-items:center;gap:10px';var spin=document.createElement('div');spin.style.cssText='width:18px;height:18px;border:2px solid #444;border-top-color:#fff;border-radius:50%;display:inline-block;animation:nmloadspin 0.8s linear infinite';inner.appendChild(spin);inner.appendChild(document.createTextNode('Loading...'));d.appendChild(inner);if(document.body){document.body.appendChild(d);}else{document.addEventListener('DOMContentLoaded',function(){document.body.appendChild(d);});}function rm(){var el=document.getElementById('nm-app-loading-overlay');if(el)el.remove();var css=document.getElementById('nm-app-loading-css');if(css)css.remove();var sss=document.querySelectorAll('style');var i=sss.length;while(i--){if(sss[i].textContent&&sss[i].textContent.indexOf('nmloadspin')!==-1)sss[i].remove();}}setTimeout(rm,2500);}catch(e){}})();`}</Script>
        <AuthProvider>
          {children}
          {/* Site footer — always in the HTML for AdSense/crawler link discovery.
              Hidden on the homepage login form + game via the `nm-hide-seo`
              body class (toggled by (home)/page.tsx). Content pages don't set
              that class → footer stays visible there. */}
          <HideOnHome>
<footer className="nm-root-footer" style={{ background:'#0f0700', padding:'16px', textAlign:'center', borderTop:'1px solid #3d2710', position:'relative', zIndex:1 }}>
            <a href="/about" style={{ color:'#fbbf24', fontSize:'12px', margin:'0 8px', textDecoration:'none' }}>About</a>
            <a href="/blog" style={{ color:'#fbbf24', fontSize:'12px', margin:'0 8px', textDecoration:'none' }}>Blog</a>
            <a href="/fair-play" style={{ color:'#fbbf24', fontSize:'12px', margin:'0 8px', textDecoration:'none' }}>Fair Play</a>
            <a href="/contact" style={{ color:'#fbbf24', fontSize:'12px', margin:'0 8px', textDecoration:'none' }}>Contact</a>
            <a href="/privacy" style={{ color:'#fbbf24', fontSize:'12px', margin:'0 8px', textDecoration:'none' }}>Privacy</a>
            <a href="/terms" style={{ color:'#fbbf24', fontSize:'12px', margin:'0 8px', textDecoration:'none' }}>Terms</a>
            <a href="/cancellation" style={{ color:'#fbbf24', fontSize:'12px', margin:'0 8px', textDecoration:'none' }}>Time Pass Refunds</a>
            <p style={{ color:'#78716c', fontSize:'11px', margin:'12px 0 0' }}>
              100% free-to-play · Virtual points only · No real money · No gambling · No crypto
            </p>
          </footer>
        </HideOnHome>
        </AuthProvider>
        <ServiceWorkerRegister />
        <Toaster />
        <noscript>
          {/* Concise JS-required fallback. Replaced the previous 250-word
              fixed-overlay (which duplicated homepage boilerplate on EVERY
              route and diluted unique-content-to-boilerplate ratio) on
              2026-11-26 as part of the AdSense "Low value content" fix. */}
          <div style={{ background: '#0a0a0f', color: '#e2e8f0', padding: '32px 16px', fontFamily: 'system-ui, sans-serif', textAlign: 'center' }}>
            <p style={{ fontSize: '16px', margin: '0 0 12px' }}>
              NaagMoney is a free multiplayer snake battle arena that requires JavaScript to render the live
              game canvas. Please enable JavaScript in your browser to play.
            </p>
            <p style={{ fontSize: '14px', margin: '0' }}>
              <a href="/blog" style={{ color: '#fbbf24', textDecoration: 'underline' }}>Read our Game Guides</a>
              {' · '}
              <a href="/about" style={{ color: '#fbbf24', textDecoration: 'underline' }}>About NaagMoney</a>
            </p>
          </div>
        </noscript>
        {/* Google AdSense loader — appended AFTER hydration (useEffect only
            runs once the app has hydrated), with a bare <script> element
            that carries NO data-nscript attribute. Full rationale in the
            HYDRATION NOTE comment inside <head>. Site verification =
            google-adsense-account meta tag in <head> (readable by the
            crawler without JS). */}
        <AdsenseLoader />
      </body>
    </html>
  );
}
