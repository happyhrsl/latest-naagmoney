'use client';

import { useEffect, useState } from 'react';

/**
 * Cloudflare-safe support email link.
 *
 * WHY THIS EXISTS — root cause of the React "#418" hydration error in prod:
 * Cloudflare's "Email Address Obfuscation" (Scrape Shield) rewrites ANY raw
 * email found in the server-rendered HTML into `/cdn-cgi/l/email-protection`
 * markup and injects `email-decode.min.js` to decode it in the browser.
 * The HTML that React rendered on the server and the HTML the browser
 * receives are therefore DIFFERENT → React hydration fails with
 * "Minified React error #418" → React throws away the server DOM and
 * re-renders the whole tree client-side. That DOM nuke also breaks Google
 * auto-ads anchors (the "no_div" adsbygoogle console error).
 *
 * FIX: never emit the raw email in server HTML. Render a safe placeholder
 * first (identical on server + first client render → hydration matches),
 * then swap in the real mailto link right after hydration via useEffect.
 * Post-hydration updates are normal React renders — no mismatch possible.
 */

const EMAIL = 'support@naagmoney.com';
// Placeholder avoids the raw email pattern so Cloudflare has nothing to
// rewrite, while still being readable for humans and non-JS fallbacks.
const PLACEHOLDER = 'support [at] naagmoney (dot) com';

export function SupportEmailLink({ className }: { className?: string }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (!mounted) {
    return <span className={className}>{PLACEHOLDER}</span>;
  }

  return (
    <a href={`mailto:${EMAIL}`} className={className}>
      {EMAIL}
    </a>
  );
}
