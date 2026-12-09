# SERVER-PATCH-OAUTH.md — Server patch for native Google/Facebook OAuth

> **STATUS: APPLIED (2026-11-23).** All 4 server changes below are live in
> venom-arena-client: social-login stores the client handoff, social-callback
> branches on it, `POST /api/auth/native-exchange` redeems one-time codes
> (src/lib/oauth-exchange.ts, 120s TTL), and /oauth-native deep-links the app.
> The native app consumes the naagmoney:// deep link; the web preview consumes
> the #oauth-code fragment. Middleware exempts /api/auth/native-exchange (CSRF).

## Why

The website's Google/Facebook OAuth is a browser redirect flow:
`/api/auth/social-login?provider=google` → Google consent → `/api/auth/social-callback`
sets the httpOnly `va_session` cookie → redirects to `/?oauth=success`.

In a native app this flow works if we open it in the OS browser, BUT the session cookie
would land in the **browser's** cookie jar, not the app's. The app needs its own cookie.
The standard solution: the server adds a **one-time exchange code** to the redirect for
native clients, and the app exchanges it for a real session cookie via a POST (which DOES
store the Set-Cookie in the app's cookie jar).

## Patch (4 small changes in venom-arena-client)

### 1. `src/app/api/auth/social-login/route.ts`

Accept `client=native` and store it in the OAuth `state` (e.g. append `.native` to the
state token you already pass to Google/Facebook). No behavior change for the web.

### 2. `src/app/api/auth/social-callback/route.ts`

After a successful login, check whether the state ends with `.native`. If so:

```ts
import { randomBytes } from 'crypto';

// one-time code, 60s TTL — store in memory map or the VerificationToken table
const code = randomBytes(32).toString('base64url');
oauthExchangeCodes.set(code, { playerId: session.playerId, expiresAt: Date.now() + 60_000 });

const target = new URL('/oauth-native', MAIN_SERVER_URL);
target.searchParams.set('code', code);
target.searchParams.set('oauth', 'success');
return NextResponse.redirect(target);
```

### 3. New route `src/app/api/auth/native-exchange/route.ts`

```ts
export async function POST(req: Request) {
  const { code } = await req.json();
  const entry = oauthExchangeCodes.get(code);
  if (!entry || entry.expiresAt < Date.now()) {
    return NextResponse.json({ error: 'Invalid or expired code' }, { status: 400 });
  }
  oauthExchangeCodes.delete(code); // one-time
  // sign the SAME session cookie the normal flow sets:
  const session = await getSessionById(entry.playerId); // reuse your session loader
  const res = NextResponse.json({ ok: true, player: session.player });
  await setSessionCookie(res, session); // same helper used by /api/auth/login
  return res;
}
```

(Reuse the exact cookie helper from the login route so attributes match: httpOnly, secure,
sameSite lax, 7/30-day maxAge.)

### 4. Expire old codes

The in-memory Map is fine for a single web node; if the web runs multi-node, store codes in
Postgres (`VerificationToken` table with identifier `native-exchange:<code>`) or Redis.

## Native side (already prepared)

`src/screens/AuthScreen.tsx` currently opens the web OAuth URL with `Linking.openURL`.
To finish the round-trip after the server patch, replace the Google button handler with:

```ts
import * as WebBrowser from 'expo-web-browser';
const result = await WebBrowser.openAuthSessionAsync(
  `${apiBase}/api/auth/social-login?provider=google&client=native`,
  'naagmoney://oauth',
);
// parse the redirect URL from result.url (?code=…), then:
await apiJson('/api/auth/native-exchange', {
  method: 'POST', skipCsrf: true, body: JSON.stringify({ code }),
});
await refresh(); // now the app's cookie jar holds va_session
```

(The app scheme `naagmoney://` is already registered in `app.json`.)

## Facebook

Identical changes with `provider=facebook`.

## Sign in with Apple — NO patch needed

`/api/auth/apple` is a JSON POST endpoint that sets the session cookie in its response,
which works natively as-is (already implemented in `src/screens/AuthScreen.tsx`).
