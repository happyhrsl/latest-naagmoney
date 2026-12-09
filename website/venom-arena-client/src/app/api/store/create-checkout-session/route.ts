import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { getSession } from '@/lib/auth';
import { playerActionLimit } from '@/lib/api-helpers';
import { passPlanById, webPassPurchaseEnabled } from '@/lib/pass-catalog';
import { creditPassPurchase } from '@/lib/pass-order';

// POST /api/store/create-checkout-session — start a Stripe Checkout (hosted
// payment page) for an ad-free Time Pass on the WEB / PWA surface only.
//
// Mirrors the server-authoritative native IAP flow:
//   native: cordova-plugin-purchase → POST /api/store/verify-pass → server
//           verifies with Google/Apple → credit via pass-order.ts
//   web:    POST /api/store/create-checkout-session → Stripe Checkout (redirect)
//           → POST /api/store/stripe-webhook (signed callback) → server
//           verifies Stripe signature → credit via the SAME pass-order.ts
//
// The iOS app + Android app MUST NOT link out to this route (Apple 3.1.1 +
// Google Play Payments). The native shell keeps using StoreKit / Play Billing.
// Entitlement (adFreeUntil + tickets) syncs to the account — a web purchase is
// respected in the native app via GET /api/store/restore.
//
// Body: { sku: string }   (e.g. "pass-30d")
// Returns: { url: string }   (the Stripe Checkout URL — the frontend redirects)

export const runtime = 'nodejs'; // Stripe SDK needs the Node runtime (not edge)

function getAppUrl(): string {
  // APP_URL is the canonical "where the app is hosted" env var for the Stripe
  // success/cancel redirect URLs. NEXT_PUBLIC_APP_URL is the NaagMoney-standard
  // env var (set to https://naagmoney.com in production). MAIN_SERVER is the
  // legacy var already used by /api/game-server/ensure — fall back to it so an
  // operator with only MAIN_SERVER set still gets a working Checkout flow. The
  // final default is localhost (dev only — never ship to prod without APP_URL
  // or NEXT_PUBLIC_APP_URL set, since Stripe requires HTTPS redirect URLs in
  // live mode).
  return (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || process.env.MAIN_SERVER || 'http://localhost:3000').replace(/\/$/, '');
}

let stripeClient: Stripe | null = null;
function getStripeClient(): Stripe | null {
  const secret = process.env.STRIPE_SECRET_KEY;
  if (!secret) return null;
  if (!stripeClient) {
    // Pin no apiVersion — the SDK uses the account's default pinned version,
    // which is the safest choice for forward-compat with new Stripe versions.
    stripeClient = new Stripe(secret);
  }
  return stripeClient;
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }
  const playerId = session.playerId;

  // Mirror the verify-pass rate-limit pattern — a Stripe session is "free" to
  // create server-side but a flood of orphaned sessions clutters the Stripe
  // dashboard + hits Stripe's per-account rate limits. 10/min is plenty for a
  // single human; a script is throttled.
  const rl = playerActionLimit(playerId, 'store-create-checkout', 10, 60_000);
  if (rl) return rl;

  // Stripe must be configured. Surface this as a 503 — the AdFree panel gates
  // the UI on webPassPurchaseEnabled() so this is a defense-in-depth check
  // (in case the env was removed between UI render and the request).
  if (!webPassPurchaseEnabled()) {
    return NextResponse.json(
      { error: 'Web purchases are not configured. Buy inside the mobile app.', code: 'web_store_not_configured' },
      { status: 503 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const sku = typeof body.sku === 'string' ? body.sku.trim() : '';
  if (!sku) {
    return NextResponse.json({ error: 'Missing sku.', code: 'bad_request' }, { status: 400 });
  }

  const plan = passPlanById(sku);
  if (!plan) {
    return NextResponse.json({ error: 'Unknown product.', code: 'unknown_product' }, { status: 400 });
  }

  const appUrl = getAppUrl();
  const stripe = getStripeClient();

  // SECURITY (second audit, CRITICAL): the old code FULFILLED THE PASS FOR
  // FREE when STRIPE_SECRET_KEY was unset — any signed-in player could script
  // this endpoint and mint unlimited ad-free passes + Virtual Tickets with no
  // payment. Web purchases are simply impossible without a configured Stripe
  // client, so the honest response is a refusal, never a free grant.
  if (!stripe) {
    return NextResponse.json(
      {
        error: 'Web purchases are not configured. Buy inside the mobile app.',
        code: 'web_store_not_configured',
      },
      { status: 503 },
    );
  }

  // metadata is the primary key → player_id (string). client_reference_id is
  // the canonical field Stripe recommends for this; metadata is the fallback.
  // user_tag + sku are bundled for support / audit readability.
  const metadata: Record<string, string> = {
    player_id: playerId,
    user_tag: session.userTag,
    sku: plan.id,
  };

  const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [
    plan.stripePriceId
      ? { price: plan.stripePriceId, quantity: 1 }
      : {
          price_data: {
            currency: 'usd',
            unit_amount: Math.round(plan.priceUsd * 100),
            product_data: {
              name: `NaagMoney Time Pass (${plan.label})`,
              description: `${plan.hook} (+${plan.tickets} Virtual Tickets)`,
            },
          },
          quantity: 1,
        },
  ];

  try {
    const checkoutSession = await stripe.checkout.sessions.create({
      mode: 'payment', // one-time, NOT subscription — matches native Consumable type
      line_items: lineItems,
      client_reference_id: playerId,
      metadata,
      payment_intent_data: { metadata }, // so the PaymentIntent carries it too
      success_url: `${appUrl}/store/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${appUrl}/store/cancel`,
    });

    if (!checkoutSession.url) {
      console.error('[store/create-checkout-session] Stripe returned no URL', {
        sessionId: checkoutSession.id,
        sku: plan.id,
        playerId,
      });
      return NextResponse.json(
        { error: 'Checkout session could not be created. Please try again.', code: 'stripe_no_url' },
        { status: 502 },
      );
    }

    return NextResponse.json({ url: checkoutSession.url });
  } catch (e) {
    console.error('[store/create-checkout-session] error', e);
    return NextResponse.json(
      { error: 'Could not start checkout. Please try again.', code: 'internal' },
      { status: 500 },
    );
  }
}
