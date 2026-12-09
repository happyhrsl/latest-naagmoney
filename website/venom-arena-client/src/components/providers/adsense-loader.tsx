'use client';

import { useEffect } from 'react';

// Google AdSense loader that is GUARANTEED to run after React hydration, and
// whose <script> tag carries ONLY the attributes AdSense expects.
//
// WHY NOT next/script: next/script (any strategy) injects the tag with a
// `data-nscript="afterInteractive"` attribute. Google's adsbygoogle.js
// inspects its own head tag and logs this on every page load:
//   "AdSense head tag doesn't support data-nscript attribute."
// That warning appeared in production after commit 1a760f1 moved the loader
// from a raw <head> tag to <Script strategy="afterInteractive">.
//
// WHY NOT a raw <script> in the prerendered HTML either: adsbygoogle.js
// injects its managed show_ads_impl script into <head> the MOMENT it
// executes. Async scripts race React's bundle — if Google's injection lands
// before hydration completes, React finds a foreign <script> where it
// expected the next head child → hydration mismatch → React error #418 →
// React throws away the server DOM → Google auto-ads loses its anchor
// containers → the "no_div" adsbygoogle error.
//
// THE FIX (this component): append the loader inside useEffect — which only
// runs AFTER hydration completes — creating the element with just
// src/async/crossorigin (no data-nscript). Post-hydration DOM changes are
// invisible to the hydration pass, so no #418 and no warning. The
// <link rel="preload"> for this URL stays in the prerendered <head>
// (layout.tsx) so the download still starts early; only EXECUTION is
// deferred past hydration.
// AdSense site verification is satisfied by the google-adsense-account
// <meta> tag in layout <head> — Google's documented alternative that the
// crawler reads without executing JavaScript.

const ADSENSE_SRC =
  'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-1463402022279356';

// Module-level guard: survives route changes (SPA navigations) within a
// session; resets naturally on full page loads. The querySelector check
// below additionally covers strict-mode double-invocation and any other
// loader already present in the document.
let loaderInjected = false;

export function AdsenseLoader() {
  useEffect(() => {
    if (loaderInjected) return;
    if (document.querySelector('script[src*="adsbygoogle.js"]')) {
      loaderInjected = true;
      return;
    }
    loaderInjected = true;

    const script = document.createElement('script');
    script.async = true;
    script.src = ADSENSE_SRC;
    script.crossOrigin = 'anonymous';
    document.head.appendChild(script);
  }, []);

  // Renders nothing — this component exists purely to run its effect.
  return null;
}
