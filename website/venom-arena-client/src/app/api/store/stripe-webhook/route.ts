import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { creditPassPurchase } from '@/lib/pass-order';
import { passPlanById, passPlanByStripePriceId } from '@/lib/pass-catalog';

// POST /api/store/stripe-webhook — Stripe → us signed callback for web
// ad-free Time Pass purchases (Stripe Checkout).
//
// Mirrors the server-authoritative native IAP flow:
//   native: cordova-plugin-purchase → POST /api/store/verify-pass → server
//           verifies with Google/Apple → credit via pass-order.ts
//   web:    POST /api/store/create-checkout-session → Stripe Checkout (redirect)
//           → POST /api/store/stripe-webhook (signed callback — THIS route)
//           → server verifies Stripe signature → credit via the SAME
//           pass-order.ts (idempotent on storeOrderId = `stripe:<sessionId>`)
//
// NO session auth — Stripe calls this server-to-server. Authentication is
// the Stripe-Signature HMAC verification (so a forged request can't credit).
//
// CRITICAL: we read the body with `await req.text()` (the RAW body) — NOT
// `await req.json()`. The Stripe signature covers the exact byte sequence of
// the request body; `req.json()` would parse-then-re-stringify, invalidating
// the signature. (Same pattern as /api/ads/ssv — signed callback → verify
// the raw bytes.) The route opts into `runtime: 'nodejs'` so `req.text()` is
// the unparsed raw body (not a re-serialized copy).

export const runtime = 'nodejs';
// Stripe calls this server-to-server — Next.js body parser would interfere
// with reading the raw bytes for signature verification. We use `req.text()`
// explicitly; the default Next.js 16 behaviour already gives us the raw body
// for `req.text()`, but we set `dynamic = 'force-dynamic'` so the route is
// never statically cached.
export const dynamic = 'force-dynamic';

let stripeClient: Stripe | null = null;
function getStripeClient(): Stripe | null {
  const secret = process.env.STRIPE_SECRET_KEY;
  if (!secret) return null;
  if (!stripeClient) stripeClient = new Stripe(secret);
  return stripeClient;
}

// Idempotency key prefix — keeps Stripe session IDs in a separate namespace
// from native store order IDs (Google purchaseToken / Apple JWS) so there's
// zero collision risk on the PassOrder.storeOrderId UNIQUE constraint.
const STORE_ORDER_ID_PREFIX = 'stripe:';

export async function POST(req: NextRequest) {
  // 1) Read the RAW body — Stripe signature verification needs the exact
  //    bytes. CRITICAL: do NOT use req.json() here.
  let rawBody: string;
  try {
    rawBody = await req.text();
  } catch (e) {
    console.error('[store/stripe-webhook] could not read raw body', e);
    return NextResponse.json({ error: 'unreadable_body' }, { status: 400 });
  }

  const signature = req.headers.get('stripe-signature');
  if (!signature) {
    // Forged / malformed request — reject with 400. Stripe does NOT retry on
    // 4xx; a forged request should not be retried anyway.
    console.warn('[store/stripe-webhook] missing stripe-signature header');
    return NextResponse.json({ error: 'missing_signature' }, { status: 400 });
  }

  const stripe = getStripeClient();
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !webhookSecret) {
    // Stripe is not configured — the operator wired the webhook to the wrong
    // endpoint OR the env was removed. Surface a 503 so Stripe retries once
    // the env is restored. (If the operator never enabled Stripe at all,
    // this route should not receive any traffic — but defend anyway.)
    console.error('[store/stripe-webhook] STRIPE_SECRET_KEY or STRIPE_WEBHOOK_SECRET unset');
    return NextResponse.json({ error: 'webhook_not_configured' }, { status: 503 });
  }

  // 2) Verify the Stripe-Signature HMAC over the raw body. A bad signature
  //    → 400 (don't retry a forged request). Any other error → 500 (Stripe
  //    retries) so a transient issue self-heals.
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn('[store/stripe-webhook] signature verification failed:', msg);
    return NextResponse.json({ error: 'signature_verification_failed' }, { status: 400 });
  }

  // 3) Handle the events we care about. Return 200 for everything else
  //    (no-op — Stripe would retry forever on a 4xx).
  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        await handleCheckoutCompleted(stripe, event);
        break;
      }
      case 'checkout.session.async_payment_failed': {
        const session = event.data.object as Stripe.Checkout.Session;
        console.warn('[store/stripe-webhook] async_payment_failed — not crediting', {
          sessionId: session.id,
          clientReferenceId: session.client_reference_id ?? null,
        });
        break;
      }
      case 'payment_intent.payment_failed': {
        const pi = event.data.object as Stripe.PaymentIntent;
        console.warn('[store/stripe-webhook] payment_intent.payment_failed — not crediting', {
          paymentIntentId: pi.id,
          metadata: pi.metadata ?? null,
        });
        break;
      }
      default:
        // Unknown / unhandled event type — no-op. Stripe would retry on a
        // non-200, so we always 200 here.
        break;
    }
    return NextResponse.json({ received: true });
  } catch (e) {
    // Transient DB / Stripe failure — return 500 so Stripe retries the
    // webhook (idempotency on storeOrderId makes the retry safe).
    console.error('[store/stripe-webhook] handler error', e);
    return NextResponse.json({ error: 'internal' }, { status: 500 });
  }
}

async function handleCheckoutCompleted(stripe: Stripe, event: Stripe.Event) {
  const session = event.data.object as Stripe.Checkout.Session;

  // Player ID: primary = client_reference_id, fallback = metadata.player_id.
  // (We set BOTH in /api/store/create-checkout-session — defense in depth.)
  const playerId =
    (typeof session.client_reference_id === 'string' && session.client_reference_id.length > 0
      ? session.client_reference_id
      : null) ??
    (session.metadata?.player_id ?? null);

  if (!playerId) {
    // A session with no player binding — likely a non-game purchase (e.g. a
    // test session from the Stripe dashboard). Log and 200 (no retry).
    console.warn('[store/stripe-webhook] checkout.session.completed with no player_id', {
      sessionId: session.id,
    });
    return;
  }

  // Resolve the plan: primary = price ID from line_items (canonical Stripe
  // path), fallback = metadata.sku. We set BOTH in create-checkout-session.
  const metadataSku = session.metadata?.sku ?? null;

  // Fetch line_items to resolve the price ID — Stripe doesn't include them
  // in the event body by default.
  let plan = null as ReturnType<typeof passPlanByStripePriceId> | null;
  try {
    const lineItems = await stripe.checkout.sessions.listLineItems(session.id, { limit: 5 });
    const firstItem = lineItems.data[0];
    const priceId = firstItem?.price?.id;
    if (priceId) {
      plan = passPlanByStripePriceId(priceId);
    }
  } catch (e) {
    // Non-fatal — we still have metadata.sku as a fallback.
    console.warn('[store/stripe-webhook] could not fetch line_items', e);
  }

  if (!plan && metadataSku) {
    plan = passPlanById(metadataSku);
  }

  if (!plan) {
    console.error('[store/stripe-webhook] could not resolve plan for session', {
      sessionId: session.id,
      metadataSku,
      playerId,
    });
    // Don't credit, but 200 (no retry — a replay won't fix a missing plan).
    return;
  }

  // Defense-in-depth: if both resolved but disagree, log (don't credit).
  if (metadataSku && plan.id !== metadataSku) {
    console.error('[store/stripe-webhook] plan mismatch — price lookup vs metadata.sku', {
      sessionId: session.id,
      pricePlanId: plan.id,
      metadataSku,
      playerId,
    });
    return;
  }

  // The idempotency key — prefixed so it cannot collide with native store
  // order IDs (Google purchaseToken / Apple JWS originalTransactionId).
  const storeOrderId = `${STORE_ORDER_ID_PREFIX}${session.id}`;

  // Verifier note — what we trusted. Mirrors the native verify-pass pattern
  // (JSON string with kind + the store-side identifier).
  const verifierNote = JSON.stringify({
    kind: 'stripe',
    sessionId: session.id,
    paymentStatus: session.payment_status,
    mode: session.mode,
  });

  await creditPassPurchase({
    playerId,
    plan,
    // The PassOrder.store column is a String — 'stripe' is a new value alongside
    // 'play' | 'appstore' | 'admin'. (Schema is plain String, not an enum, so
    // no migration needed; the IAP-SETUP + STORE-COMPLIANCE docs note it.)
    store: 'stripe' as 'play' | 'appstore' | 'admin' | 'stripe',
    storeTxId: storeOrderId,
    verifierNote,
  });
}
