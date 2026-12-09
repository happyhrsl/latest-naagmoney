// Shared OAuth account-link/create/login helper.
//
// Extracted from src/app/api/auth/social-callback/route.ts so the native
// Apple identityToken path (POST /api/auth/apple — P1-SIWA-ADMOBIDS audit
// fix) can reuse the exact same create/link/login logic without copy-paste.
//
// Inputs: a verified OAuthUserInfo (provider, providerId, email, name,
// emailVerified, avatar?) plus the request's origin/IP/headers for GeoIP.
// The caller is responsible for verifying the provider's token (Apple JWT
// signature / Google userinfo endpoint / FB graph API) BEFORE calling this —
// the helper only handles the DB side: existing-account lookup, email-link
// guard (A4 — no auto-link on unverified emails), create, session + CSRF
// issuance. Returns a NextResponse that 302s to the appropriate landing
// query string for the web flow, OR a JSON NextResponse for the native
// flow (the native Apple path doesn't redirect — the JS caller refreshes
// the page after a 200).
//
// All auth-touching side effects (signSession, setSessionCookie,
// generateCsrfToken, setCsrfCookie) live here — there is one path through
// the account model, not three.
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import {
  signSession,
  setSessionCookie,
  generateUniqueUserTag,
} from '@/lib/auth';
import { generateCsrfToken, setCsrfCookie } from '@/lib/csrf';
import { storeExchangeToken } from '@/lib/oauth-exchange';
import type { OAuthProvider, OAuthUserInfo } from '@/lib/oauth';
import { encodeSkins, generateReferralCode } from '@/lib/player-helpers';
import { DEFAULT_UNLOCKED_SKINS } from '@/lib/constants';
import { REGISTERED_TOTAL_CHIPS, regionOf } from '@/lib/game-config';
import { detectCountry } from '@/lib/geoip';

/**
 * The format the caller wants the response in.
 *   • 'redirect' — 302 to /?oauth=… or /?oauth_error=… (web OAuth flow).
 *   • 'json'     — { ok, error?, code? } body (native Apple flow — no browser
 *                  navigation; the JS caller refreshes the session on 200).
 */
export type OAuthResponseMode = 'redirect' | 'json';

/**
 * OAuth client handoff (docs/SERVER-PATCH-OAUTH.md — applied 2026-11-23).
 *   • 'web'        — classic website flow: session cookie + 302 to /?oauth=…
 *   • 'native'     — native app: NO cookie (it would land in the OS browser
 *                    jar); 302 to /oauth-native?code=… which deep-links
 *                    naagmoney://oauth-exchange?code=… The app redeems the
 *                    one-time code at POST /api/auth/native-exchange.
 *   • 'web-return' — native app's web preview: NO cookie on this origin;
 *                    302 to the preview URL with the code in the fragment
 *                    (#oauth-code=…) — the preview app redeems it via a
 *                    relative POST so the cookie lands on ITS origin.
 */
export type OAuthClientMode = 'web' | 'native' | 'web-return';

export interface OAuthClientHandoff {
  mode: OAuthClientMode;
  returnUrl?: string;
}

export async function handleOAuthLogin(
  provider: OAuthProvider,
  userInfo: OAuthUserInfo,
  origin: string,
  ip: string,
  headers: Headers,
  mode: OAuthResponseMode = 'redirect',
  referralCode?: string,
  client?: OAuthClientHandoff,
): Promise<NextResponse> {
  const clientMode: OAuthClientMode = client?.mode ?? 'web';
  // One-time exchange code for non-web clients — set by adoptSession(),
  // consumed by respond() below.
  let exchangeCode: string | null = null;

  // Session adoption: web clients get the cookie directly (this origin IS
  // their jar). Native/web-preview clients get the signed token behind a
  // one-time 120s exchange code — the cookie only exists after the CLIENT
  // redeems it in its own jar via POST /api/auth/native-exchange.
  const adoptSession = async (token: string): Promise<void> => {
    if (clientMode === 'web') {
      await setSessionCookie(token);
      const csrfToken = generateCsrfToken();
      await setCsrfCookie(csrfToken);
      return;
    }
    exchangeCode = storeExchangeToken(token);
  };

  // Tiny indirection so both response modes share the same success / failure
  // landing strings. `redirect` mode builds a URL; `json` mode returns the
  // status code + a short machine-readable code.
  const respond = (status: 'ok' | 'error', code: string): NextResponse => {
    if (mode === 'json') {
      return NextResponse.json(
        status === 'ok' ? { ok: true, code } : { ok: false, error: code },
        { status: status === 'ok' ? 200 : 400 },
      );
    }
    // Native handoff — deep-link the app with the exchange code (or the
    // failure reason). The /oauth-native page is the fallback landing for
    // browsers that can't open the scheme directly.
    if (clientMode === 'native') {
      const target = new URL('/oauth-native', origin);
      if (status === 'ok' && exchangeCode) target.searchParams.set('code', exchangeCode);
      else target.searchParams.set('error', code);
      return NextResponse.redirect(target);
    }
    // Web-preview handoff — back to the preview origin, code in the URL
    // FRAGMENT (fragments are never sent to any server: no logs, no
    // history, no referrer leakage).
    if (clientMode === 'web-return') {
      if (client?.returnUrl) {
        const frag =
          status === 'ok' && exchangeCode
            ? `oauth-code=${exchangeCode}`
            : `oauth-error=${code}`;
        return NextResponse.redirect(`${client.returnUrl}#${frag}`);
      }
      // No validated return URL (shouldn't happen — social-login validates
      // before setting the cookie) — fall back to the classic web landing.
      const path =
        status === 'ok' ? `/?oauth=${code}&source=web` : `/?oauth_error=${code}&source=web`;
      return NextResponse.redirect(new URL(path, origin));
    }
    // Classic website flow — add &source=web so Android Chrome doesn't
    // intercept and open the PWA. The PWA's start_url is /?source=pwa, so
    // Chrome only auto-launches the PWA for that exact URL.
    // /?oauth=xxx&source=web stays in the browser.
    const path =
      status === 'ok' ? `/?oauth=${code}&source=web` : `/?oauth_error=${code}&source=web`;
    return NextResponse.redirect(new URL(path, origin));
  };

  try {
    // 1. Check if an account with this OAuth provider+ID already exists
    const existingByOauth = await db.player.findFirst({
      where: {
        oauthProvider: provider,
        oauthProviderId: userInfo.providerId,
      },
    });

    if (existingByOauth) {
      if (existingByOauth.banned) {
        return respond('error', 'account_banned');
      }
      const token = await signSession({
        playerId: existingByOauth.id,
        userTag: existingByOauth.userTag,
        role: existingByOauth.role as 'player' | 'admin',
      });
      await adoptSession(token);
      // Audit SEC-03 fix: issue CSRF token alongside the session. For the
      // web flow the page redirects (the landing page calls /api/auth/csrf
      // on mount which mints the cookie); for the native flow the cookie is
      // set directly here and the JS caller does NOT need a separate CSRF
      // fetch. (Exchange-code clients mint CSRF at native-exchange time.)

      if (userInfo.avatar && !existingByOauth.avatar) {
        await db.player.update({
          where: { id: existingByOauth.id },
          data: { avatar: userInfo.avatar },
        });
      }

      // REFERRAL DIAGNOSTIC (2026-10-19): the user had a referral code in
      // their cookie, but they're signing in to an existing OAuth-linked
      // account. Referrals can only be applied at account-creation time
      // (anti-abuse — see POST /api/player/referral returning 410). So the
      // code is silently dropped here. Log it so we can identify users who
      // are confused why their referral "didn't work" — the typical cause
      // is they had previously signed in with Google on another device.
      if (referralCode) {
        console.log(
          `[oauth/${provider}] referral code ${referralCode} dropped — existing OAuth account ${existingByOauth.id} (email=${existingByOauth.email ?? 'null'}) already linked`,
        );
      }

      return respond('ok', 'success');
    }

    // 2. Check if an account with this email already exists (merge/link).
    // Audit A4: never auto-link by an email the provider hasn't verified —
    // otherwise an attacker creates a social account with a victim's email and
    // takes over the game account on first OAuth login.
    //
    // The check uses strict === false (NOT !emailVerified) so that providers
    // who omit the field entirely (emailVerified: undefined) are NOT blocked —
    // only providers that explicitly report email_verified: false are rejected.
    // Google always sends email_verified as a boolean for gmail accounts, but
    // some accounts (e.g. Google Workspace accounts with admin-restricted
    // scopes, or newly created accounts) return undefined, which should not
    // block login.
    if (userInfo.email && userInfo.emailVerified === false) {
      return respond('error', 'email_unverified');
    }
    if (userInfo.email) {
      const existingByEmail = await db.player.findUnique({
        where: { email: userInfo.email },
      });

      if (existingByEmail) {
        if (existingByEmail.banned) {
          return respond('error', 'account_banned');
        }
        // If the account already has a different OAuth provider linked, reject
        if (
          existingByEmail.oauthProvider &&
          existingByEmail.oauthProvider !== provider
        ) {
          return respond('error', 'account_already_linked');
        }
        const linked = await db.player.update({
          where: { id: existingByEmail.id },
          data: {
            oauthProvider: provider,
            oauthProviderId: userInfo.providerId,
            avatar: userInfo.avatar || existingByEmail.avatar,
            // FIX: Google/Facebook/Apple have verified the email — update
            // emailVerified to true so the profile doesn't show the "verify
            // your email" banner for OAuth-linked accounts.
            emailVerified: true,
          },
        });
        const token = await signSession({
          playerId: linked.id,
          userTag: linked.userTag,
          role: linked.role as 'player' | 'admin',
        });
        await adoptSession(token);
        // Audit SEC-03 fix: issue CSRF token alongside the linked session.
        // (Exchange-code clients mint CSRF at native-exchange time.)

        // REFERRAL DIAGNOSTIC (2026-10-19): user had a referral code but
        // their email matched an existing account (e.g. they previously
        // registered via email/password). The OAuth flow links the provider
        // to the existing account; the referral code is dropped because the
        // account was already created (referrals are registration-only).
        if (referralCode) {
          console.log(
            `[oauth/${provider}] referral code ${referralCode} dropped — existing email account ${linked.id} (email=${linked.email}) found, OAuth linked`,
          );
        }

        return respond('ok', 'linked');
      }
    }

    // 3. Create a brand new account
    let country = await detectCountry(ip, headers);
    if (!country) country = 'US'; // fallback for social login (no way to prompt)
    const region = regionOf(country);

    const userTag = await generateUniqueUserTag();
    const displayName = userInfo.name || userInfo.email?.split('@')[0] || 'Player';
    const newReferralCode = generateReferralCode();

    const player = await db.player.create({
      data: {
        email: userInfo.email,
        passwordHash: null, // OAuth accounts have no password
        userTag,
        name: displayName.slice(0, 20),
        country,
        region,
        avatar: userInfo.avatar,
        unlockedSkins: encodeSkins(DEFAULT_UNLOCKED_SKINS),
        bankedChips: REGISTERED_TOTAL_CHIPS,
        totalEarned: REGISTERED_TOTAL_CHIPS,
        emailVerified: true, // OAuth providers verify email
        oauthProvider: provider,
        oauthProviderId: userInfo.providerId,
        referralCode: newReferralCode,
      },
    });

    // FIX: process referral code for OAuth registrations (was missing —
    // only email/password registration handled referrals). If a referral
    // code was passed (from the ?ref= URL param), create a Referral record
    // linking the referrer to the new player.
    //
    // DIAGNOSTIC LOGGING (2026-10-19): the previous silent try/catch was
    // swallowing ALL errors — including DB connection failures and unique
    // constraint violations — making referral bugs impossible to debug.
    // Now we log every step + the actual error if create fails. The create
    // is still best-effort (a referral failure must NOT block login) but
    // at least we can trace what happened.
    if (referralCode) {
      console.log(`[oauth/${provider}] processing referral code=${referralCode} for new player=${player.id}`);
      const referrer = await db.player.findUnique({
        where: { referralCode },
        select: { id: true, name: true, email: true },
      });
      if (!referrer) {
        console.warn(`[oauth/${provider}] referral FAILED — no player with referralCode=${referralCode}`);
      } else if (referrer.id === player.id) {
        console.warn(`[oauth/${provider}] referral FAILED — referrer is the same as the new player (self-referral blocked)`);
      } else {
        try {
          await db.referral.create({
            data: {
              referrerId: referrer.id,
              referredId: player.id,
              status: 'pending',
            },
          });
          console.log(`[oauth/${provider}] referral CREATED — referrer=${referrer.id} (${referrer.email ?? 'null'}) → referred=${player.id} (${player.email ?? 'null'})`);
        } catch (err) {
          // Best-effort — duplicate referral or other DB error shouldn't
          // block login. BUT log the actual error so we can diagnose.
          // The most common cause is a unique-constraint violation on
          // referredId (player was already referred by someone else, e.g.
          // they had a guest account with a referral that we didn't know
          // about).
          console.error(`[oauth/${provider}] referral CREATE FAILED — referrer=${referrer.id} referred=${player.id} error=`, err);
        }
      }
    } else {
      console.log(`[oauth/${provider}] no referral code provided for new player=${player.id}`);
    }

    const token = await signSession({
      playerId: player.id,
      userTag: player.userTag,
      role: 'player',
    });
    await adoptSession(token);
    // Audit SEC-03 fix: issue CSRF token alongside the freshly minted
    // session. (Exchange-code clients mint CSRF at native-exchange time.)

    return respond('ok', 'registered');
  } catch (e) {
    console.error(`[oauth/${provider}] account creation/linking error:`, e);
    return respond('error', 'account_error');
  }
}
