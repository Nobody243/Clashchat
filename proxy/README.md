# clashchat-proxy

Cloudflare Worker that sits between the ClashChat Flutter app and the Groq API.

```
[Flutter App] --(X-App-Secret + Firebase ID token)--> [this Worker] --(GROQ_API_KEY)--> [Groq]
```

## What it enforces

| Check | Detail |
|-------|--------|
| Shared secret | `X-App-Secret` compared timing-safe against `APP_SHARED_SECRET`. Abuse deterrent only; the value ships inside the client. |
| Identity | `Authorization: Bearer <Firebase ID token>` verified (RS256, Google JWKS, `aud`/`iss`/`exp`/`iat`/`auth_time`/`sub`). The `sub` claim is the user's uid. |
| Rate limit | 20 completions / minute per uid via the `RATE_LIMITER` binding (per-IP when `REQUIRE_FIREBASE_AUTH=false`). |
| Request shape | Model allow-list, `max_tokens` capped at 1024, `messages` ≤ 40 with valid roles, only `json_object` response_format, unknown fields dropped, body ≤ 64 KB. |
| CORS | Browser origins must be in `ALLOWED_ORIGINS`; `http://localhost:*` and `127.0.0.1:*` are always allowed for `flutter run -d chrome`; native apps (no `Origin`) are unaffected. |
| Streaming | `stream: true` passes Groq's SSE body straight through. |

## Setup

```bash
npm install
npx wrangler secret put GROQ_API_KEY
npx wrangler secret put APP_SHARED_SECRET      # openssl rand -hex 32
npx wrangler deploy
```

Non-secret config lives in `wrangler.jsonc` → `vars`:

- `FIREBASE_PROJECT_ID` — tokens from any other project are rejected.
- `REQUIRE_FIREBASE_AUTH` — `"true"` in `wrangler.jsonc`: every request must carry a valid Firebase ID token. Use `"false"` only to let very old clients (shared secret only) through.
- `ALLOWED_ORIGINS` — comma-separated list of browser origins.

Local dev: copy `.dev.vars.example` to `.dev.vars`, fill in values, run `npx wrangler dev`.

## Rollout order

The new client sends an `Authorization` header, which the **old** Worker's CORS allow-list does not include, so the web app cannot call the old Worker at all. Deploy in this order:

1. `npx wrangler deploy` this Worker with `REQUIRE_FIREBASE_AUTH: "false"` (the default in `wrangler.jsonc`). It accepts both old clients (secret only) and new clients (secret + token) and fixes the CORS allow-list.
2. Ship the new client builds (web + APK).
3. Once old installs are gone, set `REQUIRE_FIREBASE_AUTH` to `"true"` and deploy again. From then on every request needs a valid Firebase ID token.

## Rotating `APP_SHARED_SECRET`

The old value lives in old git history and old client builds, so rotate it:

1. `openssl rand -hex 32`
2. `npx wrangler secret put APP_SHARED_SECRET`
3. Update the GitHub Actions secret `APP_SHARED_SECRET` in the ClashChat repo.
4. Update your local `env` in the ClashChat repo.

## Tests

```bash
npm test
```

The suite mints real RS256 tokens with a generated key pair and mocks Google's JWKS endpoint, so token verification is exercised end-to-end without network access.

## Next step (not yet implemented)

Move debate judging and rank-point awards into this Worker (a `/score` route) so the client can no longer write its own score or points. The uid from the verified token is what makes that possible.
