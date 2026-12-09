// ============================================================================
// iap.ts — Native In-App Purchases (StoreKit 2 / Google Play Billing)
// ============================================================================
// Contract (identical to the web's src/lib/iap.ts):
//  • Sells ONLY the 6 Ad-Free Time Passes (real-money chip packs retired to
//    dodge simulated-gambling ratings).
//  • SERVER-AUTHORITATIVE: the client NEVER grants entitlements. After the
//    store purchase completes, the proof is POSTed to /api/store/verify-pass;
//    the server verifies with Google/Apple, credits the pass + bundled
//    tickets idempotently (unique storeOrderId), and only then does the
//    client finish() the transaction.
//  • react-native-iap v17 ("openiap" unified API): Purchase.purchaseToken is
//    the unified proof (iOS JWS / Android purchaseToken).
//
// Feature-flagged via EXPO_PUBLIC_STORE_NATIVE_ENABLED — products must exist
// in Play Console / App Store Connect first (see docs/IAP-SETUP.md).

import { Platform } from 'react-native';
import { apiJson } from '@/lib/api';
import { PASS_PLANS, type PassPlan } from '@/lib/pass-catalog';
import { STORE_NATIVE_ENABLED } from '@/config/env';

export type IapErrorCode =
  | 'UNAVAILABLE'
  | 'PAYMENT_CANCELLED'
  | 'PENDING'
  | 'NO_PROOF'
  | 'VERIFY_FAILED'
  | 'NETWORK'
  | 'UNKNOWN';

export class IapError extends Error {
  code: IapErrorCode;
  constructor(code: IapErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface VerifyPassResponse {
  alreadyCredited?: boolean;
  sku: string;
  adFreeUntil: number | null;
  tickets: number;
  ticketsGranted?: number;
}

type IapModule = typeof import('react-native-iap');

let iapModule: IapModule | null = null;
function loadIap(): IapModule | null {
  if (iapModule) return iapModule;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
    iapModule = require('react-native-iap') as IapModule;
    return iapModule;
  } catch {
    return null;
  }
}

/** Whether native IAP can run on this build. */
export function iapAvailable(): boolean {
  if (!STORE_NATIVE_ENABLED) return false;
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return false;
  return loadIap() !== null;
}

/** FNV-1a hash → obfuscated account id (same scheme as web iap.ts). */
export function obfuscatedAccountId(playerId: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < playerId.length; i++) {
    h ^= playerId.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** Server-authoritative catalog: the 6 pass SKUs. */
export function passProductIds(): string[] {
  return PASS_PLANS.map((p) => p.productId);
}

export function planForProduct(productId: string): PassPlan | undefined {
  return PASS_PLANS.find((p) => p.productId === productId || p.id === productId);
}

export interface StoreProduct {
  plan: PassPlan;
  priceLocalized: string;
  title: string;
}

/** Fetch localized store products for the pass catalog. */
export async function fetchPassProducts(): Promise<StoreProduct[]> {
  const RNIap = loadIap();
  if (!RNIap) throw new IapError('UNAVAILABLE', 'IAP module unavailable');
  const products = (await RNIap.fetchProducts({ skus: passProductIds(), type: 'in-app' })) ?? [];
  return PASS_PLANS.map((plan) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const store = products.find((p: any) => p.id === plan.productId) as
      | { displayPrice?: string; localizedPrice?: string; title?: string }
      | undefined;
    return {
      plan,
      priceLocalized: store?.displayPrice ?? store?.localizedPrice ?? `$${plan.priceUsd.toFixed(2)}`,
      title: store?.title ?? `${plan.label} Ad-Free Pass`,
    };
  });
}

export interface PurchaseAndVerifyResult {
  plan: PassPlan;
  verify: VerifyPassResponse;
}

/**
 * Buy a pass and verify server-side. Resolves ONLY after the server credits
 * the entitlement (or confirms it was already credited). The transaction is
 * finished AFTER server credit — mirroring the web's ordering.
 */
export async function purchasePassAndVerify(
  plan: PassPlan,
  playerId: string,
): Promise<PurchaseAndVerifyResult> {
  const RNIap = loadIap();
  if (!RNIap) throw new IapError('UNAVAILABLE', 'IAP module unavailable');

  const purchase = await new Promise<import('react-native-iap').Purchase>(
    (resolve, reject) => {
      const subs: Array<{ remove(): void }> = [];
      const cleanup = () => {
        for (const off of subs) {
          try {
            off.remove();
          } catch {
            /* noop */
          }
        }
      };
      // 3-minute timeout (same as web)
      const timeout = setTimeout(() => {
        cleanup();
        reject(new IapError('PAYMENT_CANCELLED', 'Purchase timed out'));
      }, 180000);

      subs.push(
        RNIap.purchaseUpdatedListener((p) => {
          if (p.productId !== plan.productId) return;
          clearTimeout(timeout);
          cleanup();
          resolve(p);
        }),
      );
      subs.push(
        RNIap.purchaseErrorListener((e) => {
          clearTimeout(timeout);
          cleanup();
          if (e?.code === ('user-cancelled' as never) || e?.code === RNIap.ErrorCode.UserCancelled) {
            reject(new IapError('PAYMENT_CANCELLED', 'Payment cancelled'));
          } else if (e?.code === RNIap.ErrorCode.Pending) {
            reject(new IapError('PENDING', 'Payment pending — will be credited once approved'));
          } else {
            reject(new IapError('UNKNOWN', e?.message || 'Purchase failed'));
          }
        }),
      );

      void RNIap.requestPurchase({
        ...(Platform.OS === 'ios'
          ? {
              request: {
                sku: plan.productId,
                appAccountToken: obfuscatedAccountId(playerId),
              },
            }
          : {
              request: {
                skus: [plan.productId],
                obfuscatedAccountIdAndroid: obfuscatedAccountId(playerId),
              },
            }),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any).catch((e: Error) => {
        clearTimeout(timeout);
        cleanup();
        reject(new IapError('UNKNOWN', e?.message || 'Purchase request failed'));
      });
    },
  );

  // Unified proof: iOS JWS / Android purchaseToken (openiap contract)
  const proof = purchase.purchaseToken;
  if (!proof) {
    throw new IapError('NO_PROOF', 'No purchase proof available');
  }

  // Server-authoritative verification
  let verify: VerifyPassResponse;
  try {
    verify = await apiJson<VerifyPassResponse>('/api/store/verify-pass', {
      method: 'POST',
      body: JSON.stringify({
        platform: Platform.OS,
        productId: plan.productId,
        ...(Platform.OS === 'ios' ? { signedTransaction: proof } : { purchaseToken: proof }),
      }),
    });
  } catch (e) {
    // Do NOT finish the transaction — the server reconciles orphans on the
    // next launch (same contract as the web client).
    throw new IapError('VERIFY_FAILED', (e as Error).message || 'Verification failed');
  }

  // Finish only after server credit
  try {
    await RNIap.finishTransaction({ purchase, isConsumable: true });
  } catch (e) {
    console.warn('[iap] finishTransaction failed (non-fatal):', e);
  }

  return { plan, verify };
}

/** Restore / reconcile entitlements from the server (source of truth). */
export async function restoreEntitlements(): Promise<Record<string, unknown>> {
  return apiJson<Record<string, unknown>>('/api/store/restore');
}

/** Ensure the IAP connection is initialized (call once at store open). */
export async function initIap(): Promise<boolean> {
  const RNIap = loadIap();
  if (!RNIap) return false;
  try {
    await RNIap.initConnection();
    return true;
  } catch {
    return false;
  }
}

export async function endIap(): Promise<void> {
  const RNIap = loadIap();
  if (!RNIap) return;
  try {
    await RNIap.endConnection();
  } catch {
    /* noop */
  }
}
