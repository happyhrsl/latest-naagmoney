// Server-authoritative catalog for the ad-free Time Pass matrix (USD IAP).
// (Server-authoritative pattern: the client NEVER tells the server what a pass
// grants — this module is the single source of truth mapping a store product
// id to duration, bundled tickets and reference price.
//
// Product id scheme (valid for BOTH stores — lowercase alphanumerics, dots,
// underscores; must start with a letter/number on Google Play):
//   venom.pass.<duration>   e.g. pass-5d -> venom.pass.5d
//
// These product ids MUST be created in Play Console / App Store Connect with
// matching prices before enabling real purchases — see IAP-SETUP.md.
//
// ── Web (Stripe Checkout — optional, web-only) ─────────────────────────────
// Each plan MAY carry a `stripePriceId` — the Stripe Price object created in
// the Stripe dashboard for the same tier. When set + STRIPE_SECRET_KEY is
// configured, web/PWA users can buy via Stripe Checkout (the iOS/Android apps
// still use StoreKit / Play Billing — Apple 3.1.1 + Google Play Payments
// prohibit app-to-web link-out for purchases). When unset (or no
// STRIPE_SECRET_KEY), the web branch of the AdFree panel falls back to the
// legacy "buy in mobile app" notice. The native IAP flow is NEVER touched.

export interface PassPlan {
  id: string; // sku, e.g. "pass-5d" — also the PassOrder.sku value
  productId: string; // store product id, e.g. "venom.pass.5d"
  label: string; // UI label, e.g. "5 Days"
  durationDays: number;
  priceUsd: number; // reference price in USD
  priceUsdMicros: number; // USD * 1_000_000 (audit)
  tickets: number; // bundled Virtual Tickets (credited upfront on purchase)
  hook: string; // marketing hook line shown on the plan card
  // The Stripe Price ID for the SAME plan on the web (Stripe Checkout) path.
  // null/empty when Stripe isn't configured for this tier — the web branch of
  // the AdFree panel hides the Buy button for that tier (or falls back to the
  // "buy in mobile app" notice when no tier is web-purchasable). The native
  // flow never reads this field. See IAP-SETUP.md → "Web — Stripe Checkout".
  stripePriceId: string | null;
}

// Look up the Stripe Price ID for a given pass SKU from env. Returns null when
// the env var is unset (web purchase disabled for that tier).
function readStripePriceId(envSuffix: string): string | null {
  const v = process.env[`STRIPE_PRICE_PASS_${envSuffix}`];
  if (!v || typeof v !== 'string') return null;
  const trimmed = v.trim();
  return trimmed.length > 0 ? trimmed : null;
}

// Global USD One-Time Pass Matrix (locked spec, 2026-09-04).
// stripePriceId is populated from env at module load (one-time) — null when
// the operator hasn't configured STRIPE_PRICE_PASS_<tier> yet.
export const PASS_PLANS: PassPlan[] = [
  { id: 'pass-5d',  productId: 'venom.pass.5d',  label: '5 Days',   durationDays: 5,    priceUsd: 1.19,  priceUsdMicros: 1_190_000,   tickets: 10,  hook: 'Starter Shield: try zero ads for a few days — pocket-change entry.',  stripePriceId: readStripePriceId('5D') },
  { id: 'pass-15d', productId: 'venom.pass.15d', label: '15 Days',  durationDays: 15,   priceUsd: 2.99,  priceUsdMicros: 2_990_000,   tickets: 30,  hook: 'Vacation Pass: covers a trip, a holiday week, or a busy stretch.',    stripePriceId: readStripePriceId('15D') },
  { id: 'pass-30d', productId: 'venom.pass.30d', label: '30 Days',  durationDays: 30,   priceUsd: 5.99,  priceUsdMicros: 5_990_000,   tickets: 70,  hook: 'The Standard: a full month of zero ads, straight in every time.',  stripePriceId: readStripePriceId('30D') },
  { id: 'pass-3m',  productId: 'venom.pass.3m',  label: '3 Months', durationDays: 90,   priceUsd: 11.99, priceUsdMicros: 11_990_000,  tickets: 160, hook: 'Best Seller: our most popular pass — a whole season with no ads.',    stripePriceId: readStripePriceId('3M') },
  { id: 'pass-6m',  productId: 'venom.pass.6m',  label: '6 Months', durationDays: 180,  priceUsd: 19.99, priceUsdMicros: 19_990_000,  tickets: 320, hook: 'Semi-Annual Elite: half a year of zero ads in one tap.',            stripePriceId: readStripePriceId('6M') },
  { id: 'pass-1y',  productId: 'venom.pass.1y',  label: '1 Year',   durationDays: 365,  priceUsd: 34.99, priceUsdMicros: 34_990_000,  tickets: 700, hook: 'Ultimate Value: a full year of zero ads — set it and forget it.',   stripePriceId: readStripePriceId('1Y') },
];

// Shown verbatim at purchase confirmation (locked spec, 2026-09-04).
export const PASS_LEGAL_TEXT =
  'All purchases of Time Passes and bundled Virtual Tickets are final and non-refundable. ' +
  'If an account is closed, deleted, or banned for cheating, all remaining unexpired time ' +
  'and unused tickets are permanently forfeited without liability.';

function buildCatalog(): Map<string, PassPlan> {
  const byProduct = new Map<string, PassPlan>();
  for (const plan of PASS_PLANS) {
    byProduct.set(plan.productId, plan);
    byProduct.set(plan.id, plan); // sku also resolvable (admin grants)
  }
  return byProduct;
}

const CATALOG = buildCatalog();

// Reverse lookup by Stripe Price ID — used by the stripe-webhook to resolve
// the plan from the line_items price returned in the checkout.session.completed
// event (the webhook has no sku in body — only the Stripe session id + price).
const STRIPE_PRICE_CATALOG: Map<string, PassPlan> = (() => {
  const byPrice = new Map<string, PassPlan>();
  for (const plan of PASS_PLANS) {
    if (plan.stripePriceId) byPrice.set(plan.stripePriceId, plan);
  }
  return byPrice;
})();

export function passPlanForProduct(productId: string): PassPlan | null {
  return CATALOG.get(productId) ?? null;
}

export function passPlanById(sku: string): PassPlan | null {
  return CATALOG.get(sku) ?? null;
}

export function passPlanByStripePriceId(priceId: string): PassPlan | null {
  return STRIPE_PRICE_CATALOG.get(priceId) ?? null;
}

// Whether the web/PWA branch of the AdFree panel should show the pass-card
// grid with "Buy with card" buttons (Stripe Checkout). Returns true iff
// Stripe is configured AND at least one plan has a stripePriceId — i.e.
// the operator has actually configured at least one Stripe Price. When false,
// the web branch falls back to the "buy in mobile app" notice.
//
// Two contexts:
//   • SERVER (API routes): the real check — STRIPE_SECRET_KEY is set AND at
//     least one PASS_PLANS[*].stripePriceId is populated (read from
//     STRIPE_PRICE_PASS_<TIER> env at module load).
//   • CLIENT ('use client' components like the AdFree panel): only the
//     public mirror flag `NEXT_PUBLIC_STORE_WEB_ENABLED === 'true'` is
//     visible — STRIPE_SECRET_KEY and STRIPE_PRICE_PASS_* are server-only
//     and are NOT inlined into the client bundle by Next.js. The client
//     doesn't need to know WHICH tiers are configured — the server enforces
//     per-tier via 400 in /api/store/create-checkout-session (a missing
//     stripePriceId for the clicked tier returns 400 + a toast surfaces it).
//     The operator MUST set BOTH STRIPE_SECRET_KEY + STRIPE_PRICE_PASS_* (in
//     .env) AND NEXT_PUBLIC_STORE_WEB_ENABLED=true (also in .env — the
//     NEXT_PUBLIC_ prefix inlines it into the client bundle at build time).
//     The .env.example documents the pair.
export function webPassPurchaseEnabled(): boolean {
  if (typeof window !== 'undefined') {
    // Client: enabled unless explicitly disabled
    return process.env.NEXT_PUBLIC_STORE_WEB_ENABLED !== 'false';
  }
  // Server: enabled unless explicitly disabled
  if (process.env.NEXT_PUBLIC_STORE_WEB_ENABLED === 'false') return false;
  return true;
}

export function formatUsd(usd: number): string {
  return `$${usd.toFixed(2)}`;
}
