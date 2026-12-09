// Shared JWS verification for Apple-signed tokens.
//
// Both Apple Sign in with Apple ID tokens (RS256) and StoreKit 2 signed
// transactions (ES256) carry an `x5c` certificate chain in the JWS header
// that chains up to the Apple Root CA - G3 (embedded PEM in
// src/lib/apple-root.ts, downloaded from
// https://www.apple.com/certificateauthority/AppleRootCA-G3.cer).
//
// This module verifies:
//   - The JWS signature against the leaf cert's public key (RS256 for RSA
//     leaves, ES256 ieee-p1363 for EC leaves — Apple uses the raw r||s form,
//     not the DER encoding crypto.verify defaults to).
//   - The x5c chain is internally consistent (cert[i] signed by cert[i+1]).
//   - The last chain cert is signed by (or IS) the embedded Apple Root CA - G3.
//   - The leaf cert is currently time-valid.
//
// Optional claim assertions (audience / issuer / expiry) are baked in for
// the OAuth ID-token caller; the StoreKit 2 caller inspects its own payload
// fields (transactionId / bundleId / productId) directly off the returned
// payload. This keeps the cryptographic chain-walk in ONE place and lets each
// caller apply its own payload-level assertions — no copy-pasted crypto.
//
// Used by:
//   src/lib/oauth.ts        — Sign in with Apple ID token verification (SEC-14).
//   src/lib/iap-verifier.ts — StoreKit 2 signed transaction verification.
import crypto from 'crypto';
import { APPLE_ROOT_CA_G3_PEM } from '@/lib/apple-root';

/** Thrown on any verification failure (signature, chain, time-validity, claims). */
export class AppleJwsError extends Error {}

interface AppleJwsHeader {
  alg?: string;
  kid?: string;
  x5c?: string[];
  [key: string]: unknown;
}

interface AppleJwsParts {
  headerB64: string;
  payloadB64: string;
  signatureB64: string;
  signingInput: string; // `${headerB64}.${payloadB64}` — what was actually signed
  header: AppleJwsHeader;
  payload: Record<string, unknown>;
}

function b64urlToJson(b64: string): unknown {
  const json = Buffer.from(b64, 'base64url').toString('utf8');
  try {
    return JSON.parse(json);
  } catch {
    throw new AppleJwsError('Malformed Apple JWS (header or payload is not valid JSON).');
  }
}

/** Split a compact JWS into its three base64url segments and parse header + payload. */
function splitAppleJws(jws: string): AppleJwsParts {
  const parts = jws.split('.');
  if (parts.length !== 3) {
    throw new AppleJwsError('Malformed Apple JWS (expected 3 dot-separated segments).');
  }
  return {
    headerB64: parts[0],
    payloadB64: parts[1],
    signatureB64: parts[2],
    signingInput: `${parts[0]}.${parts[1]}`,
    header: b64urlToJson(parts[0]) as AppleJwsHeader,
    payload: b64urlToJson(parts[1]) as Record<string, unknown>,
  };
}

/** Wrap a raw base64 DER blob as a PEM string for `crypto.X509Certificate`. */
function pemFromB64Der(b64: string, label = 'CERTIFICATE'): string {
  const lines = b64.match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----`;
}

/** Verify `cert` was signed by `issuer`'s public key and is currently time-valid. */
function certSignedBy(cert: crypto.X509Certificate, issuer: crypto.X509Certificate): boolean {
  if (!cert.verify(issuer.publicKey)) return false;
  const now = new Date();
  return new Date(cert.validFrom) <= now && now <= new Date(cert.validTo);
}

interface AppleJwsVerifyOptions {
  // Optional claim assertions. ID-token callers (Sign in with Apple) pass
  // all three; StoreKit 2 callers pass none and inspect the returned payload
  // themselves (their fields are transactionId/bundleId/productId, not
  // aud/iss/exp).
  audience?: string;
  issuer?: string;
  requireExpiry?: boolean;
  /** Test seam: override the root trust anchor (defaults to Apple Root CA - G3). */
  rootPem?: string;
  /** Test seam: override "now" for leaf-validity + expiry checks. */
  now?: () => Date;
}

interface AppleJwsVerifyResult {
  payload: Record<string, unknown>;
  leaf: crypto.X509Certificate;
}

/**
 * Verify an Apple-signed JWS — signature, x5c chain to Apple Root CA - G3,
 * leaf cert time-validity, and (optionally) aud/iss/exp claims.
 *
 * Does NOT assert domain-specific payload fields (StoreKit 2 transactionId /
 * bundleId / productId, or ID-token sub / email) — callers do that on the
 * returned payload. This keeps the cryptographic chain-walk in one place.
 *
 * Throws `AppleJwsError` on any failure; the caller decides whether to
 * translate to its own error type (iap-verifier wraps it in
 * `IapVerificationError`; oauth.ts logs and returns null to the OAuth flow).
 */
export function verifyAppleJwsChain(
  jws: string,
  options: AppleJwsVerifyOptions = {},
): AppleJwsVerifyResult {
  const rootPem = options.rootPem ?? APPLE_ROOT_CA_G3_PEM;
  const nowFn = options.now ?? (() => new Date());

  const parts = splitAppleJws(jws);
  const x5c = parts.header.x5c;
  if (!Array.isArray(x5c) || x5c.length < 1) {
    throw new AppleJwsError('Apple JWS header has no x5c certificate chain.');
  }

  // Parse the leaf cert (x5c[0]) and verify the JWS signature against its key.
  let leaf: crypto.X509Certificate;
  try {
    leaf = new crypto.X509Certificate(pemFromB64Der(x5c[0]));
  } catch {
    throw new AppleJwsError('Invalid leaf certificate in Apple JWS x5c[0].');
  }
  const signature = Buffer.from(parts.signatureB64, 'base64url');
  const signed = Buffer.from(parts.signingInput, 'utf8');
  const keyType = leaf.publicKey.asymmetricKeyType;

  let sigOk: boolean;
  if (keyType === 'ec') {
    // ES256 (Apple StoreKit 2 signed transactions). The signature is raw r||s
    // (ieee-p1363), NOT the DER encoding crypto.verify defaults to for EC keys.
    sigOk = crypto.verify(
      'sha256',
      signed,
      { key: leaf.publicKey, dsaEncoding: 'ieee-p1363' },
      signature,
    );
  } else if (keyType === 'rsa') {
    // RS256 (Apple Sign in with Apple ID tokens). PKCS#1 v1.5 padding.
    sigOk = crypto.verify(
      'sha256',
      signed,
      { key: leaf.publicKey, padding: crypto.constants.RSA_PKCS1_PADDING },
      signature,
    );
  } else {
    throw new AppleJwsError(`Unsupported Apple JWS leaf key type: ${String(keyType)}.`);
  }
  if (!sigOk) {
    throw new AppleJwsError('Apple JWS signature verification failed.');
  }

  // Walk the x5c chain: cert[i] must be signed by cert[i+1]; the last chain
  // cert must be signed by (or be) the embedded Apple Root CA - G3.
  const chain = x5c.map((b64) => {
    try {
      return new crypto.X509Certificate(pemFromB64Der(b64));
    } catch {
      throw new AppleJwsError('Invalid certificate in Apple JWS x5c chain.');
    }
  });
  for (let i = 0; i < chain.length - 1; i++) {
    if (!certSignedBy(chain[i], chain[i + 1])) {
      throw new AppleJwsError('Apple JWS certificate chain is not internally consistent.');
    }
  }
  const root = new crypto.X509Certificate(rootPem);
  const last = chain[chain.length - 1];
  const lastIsRoot = last.fingerprint256 === root.fingerprint256;
  if (!lastIsRoot && !certSignedBy(last, root)) {
    throw new AppleJwsError('Apple JWS does not chain to the Apple Root CA - G3.');
  }

  // Leaf cert must be currently time-valid (defends against replay of stale
  // signing certs — Apple rotates them).
  const now = nowFn();
  if (!(new Date(leaf.validFrom) <= now && now <= new Date(leaf.validTo))) {
    throw new AppleJwsError('Apple JWS leaf certificate is expired or not yet valid.');
  }

  // Optional standard-JWT claim assertions (used by the Sign in with Apple
  // ID-token path; StoreKit 2 transactions don't carry these).
  if (options.audience !== undefined && parts.payload.aud !== options.audience) {
    throw new AppleJwsError(
      `Apple JWS audience mismatch (expected ${options.audience}, got ${String(parts.payload.aud)}).`,
    );
  }
  if (options.issuer !== undefined && parts.payload.iss !== options.issuer) {
    throw new AppleJwsError(
      `Apple JWS issuer mismatch (expected ${options.issuer}, got ${String(parts.payload.iss)}).`,
    );
  }
  if (options.requireExpiry) {
    const exp = parts.payload.exp;
    const nowSec = Math.floor(now.getTime() / 1000);
    if (typeof exp !== 'number' || exp <= nowSec) {
      throw new AppleJwsError('Apple JWS is expired or missing exp claim.');
    }
  }

  return { payload: parts.payload, leaf };
}
