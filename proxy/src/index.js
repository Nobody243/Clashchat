/**
 * Cloudflare Worker: ClashChat → Groq proxy
 *
 * Responsibilities
 *  1. Keep GROQ_API_KEY server-side.
 *  2. Authenticate the caller:
 *       - X-App-Secret shared header (cheap abuse deterrent, timing-safe compare)
 *       - Authorization: Bearer <Firebase ID token>, verified against Google's
 *         public keys (RS256) so the Worker knows WHICH user is calling.
 *  3. Rate-limit per user (falls back to IP when auth is optional).
 *  4. Validate the request shape so the proxy cannot be used as a general
 *     LLM gateway even if the shared secret leaks.
 *  5. Forward to Groq, streaming the body straight through (SSE or JSON).
 *
 * Env (see wrangler.jsonc + `wrangler secret put`):
 *   GROQ_API_KEY            secret
 *   APP_SHARED_SECRET       secret
 *   FIREBASE_PROJECT_ID     var   e.g. "clashchat-54dc0"
 *   REQUIRE_FIREBASE_AUTH   var   "true" | "false" (default "true")
 *   ALLOWED_ORIGINS         var   comma-separated browser origins; empty = any
 *   RATE_LIMITER            ratelimits binding (optional)
 */

const GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions";
const FIREBASE_JWKS_URL =
	"https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

const MAX_BODY_BYTES = 64 * 1024;
const MAX_MESSAGES = 40;
const MAX_TOKENS_CAP = 1024;
const ALLOWED_MODELS = new Set([
	"openai/gpt-oss-120b",
	"openai/gpt-oss-20b",
	"groq/compound",
]);

// Public-key cache. This is NOT request-scoped data: Google's signing keys are
// global and rotate on the order of hours, so caching them across requests in
// the same isolate is correct and saves a network hop per request.
let jwksCache = { keys: null, expiresAt: 0 };

// ───────────────────────── helpers ─────────────────────────

function log(level, event, fields = {}) {
	const line = JSON.stringify({ level, event, ...fields });
	if (level === "error") console.error(line);
	else if (level === "warn") console.warn(line);
	else console.log(line);
}

function corsHeaders(request, env) {
	const origin = request.headers.get("Origin");
	const allowList = (env.ALLOWED_ORIGINS || "")
		.split(",")
		.map((s) => s.trim())
		.filter(Boolean);

	let allowOrigin = "*";
	if (allowList.length > 0) {
		// Browser requests carry Origin; native apps do not. Only echo an origin
		// that is on the allow-list. Local dev servers (`flutter run -d chrome`
		// picks a random port) are always allowed; the secret still applies.
		const isLocalDev = !!origin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
		allowOrigin = origin && (allowList.includes(origin) || isLocalDev) ? origin : "null";
	}

	return {
		"Access-Control-Allow-Origin": allowOrigin,
		"Access-Control-Allow-Methods": "POST, OPTIONS",
		"Access-Control-Allow-Headers": "Content-Type, X-App-Secret, Authorization",
		"Access-Control-Max-Age": "86400",
		Vary: "Origin",
	};
}

function jsonResponse(status, body, extraHeaders = {}) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json", ...extraHeaders },
	});
}

async function timingSafeEqualStrings(a, b) {
	if (typeof a !== "string" || typeof b !== "string") return false;
	const enc = new TextEncoder();
	const [ha, hb] = await Promise.all([
		crypto.subtle.digest("SHA-256", enc.encode(a)),
		crypto.subtle.digest("SHA-256", enc.encode(b)),
	]);
	return crypto.subtle.timingSafeEqual(ha, hb);
}

function base64UrlDecode(input) {
	const padded = input.replace(/-/g, "+").replace(/_/g, "/").padEnd(
		input.length + ((4 - (input.length % 4)) % 4),
		"=",
	);
	const bin = atob(padded);
	const bytes = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
	return bytes;
}

function decodeJsonSegment(segment) {
	return JSON.parse(new TextDecoder().decode(base64UrlDecode(segment)));
}

async function getFirebaseJwks() {
	const now = Date.now();
	if (jwksCache.keys && now < jwksCache.expiresAt) return jwksCache.keys;

	const res = await fetch(FIREBASE_JWKS_URL);
	if (!res.ok) throw new Error(`JWKS fetch failed: ${res.status}`);
	const body = await res.json();

	// Respect Cache-Control max-age as Firebase documents; default 1 hour.
	let ttlMs = 60 * 60 * 1000;
	const cc = res.headers.get("Cache-Control") || "";
	const m = /max-age=(\d+)/.exec(cc);
	if (m) ttlMs = parseInt(m[1], 10) * 1000;

	jwksCache = { keys: body.keys || [], expiresAt: now + ttlMs };
	return jwksCache.keys;
}

/**
 * Verifies a Firebase ID token per
 * https://firebase.google.com/docs/auth/admin/verify-id-tokens
 * Returns the decoded payload on success, throws on any failure.
 */
async function verifyFirebaseIdToken(token, projectId) {
	const parts = token.split(".");
	if (parts.length !== 3) throw new Error("malformed token");

	const header = decodeJsonSegment(parts[0]);
	const payload = decodeJsonSegment(parts[1]);

	if (header.alg !== "RS256") throw new Error("unexpected alg");
	if (!header.kid) throw new Error("missing kid");

	const nowSec = Math.floor(Date.now() / 1000);
	const skew = 60; // tolerate small clock drift
	if (typeof payload.exp !== "number" || payload.exp <= nowSec - skew)
		throw new Error("token expired");
	if (typeof payload.iat !== "number" || payload.iat > nowSec + skew)
		throw new Error("token issued in the future");
	if (typeof payload.auth_time !== "number" || payload.auth_time > nowSec + skew)
		throw new Error("auth_time in the future");
	if (payload.aud !== projectId) throw new Error("audience mismatch");
	if (payload.iss !== `https://securetoken.google.com/${projectId}`)
		throw new Error("issuer mismatch");
	if (typeof payload.sub !== "string" || payload.sub.length === 0 || payload.sub.length > 128)
		throw new Error("invalid subject");

	let keys = await getFirebaseJwks();
	let jwk = keys.find((k) => k.kid === header.kid);
	if (!jwk) {
		// Key rotation: force a refresh once before giving up.
		jwksCache = { keys: null, expiresAt: 0 };
		keys = await getFirebaseJwks();
		jwk = keys.find((k) => k.kid === header.kid);
		if (!jwk) throw new Error("unknown kid");
	}

	const cryptoKey = await crypto.subtle.importKey(
		"jwk",
		jwk,
		{ name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
		false,
		["verify"],
	);

	const data = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
	const signature = base64UrlDecode(parts[2]);
	const valid = await crypto.subtle.verify(
		"RSASSA-PKCS1-v1_5",
		cryptoKey,
		signature,
		data,
	);
	if (!valid) throw new Error("bad signature");

	return payload;
}

/** Validates and normalises the chat-completion body. Returns {ok, error, body}. */
function validateChatBody(parsed) {
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
		return { ok: false, error: "Body must be a JSON object." };

	if (typeof parsed.model !== "string" || !ALLOWED_MODELS.has(parsed.model))
		return { ok: false, error: "Unsupported model." };

	if (!Array.isArray(parsed.messages) || parsed.messages.length === 0)
		return { ok: false, error: "messages must be a non-empty array." };
	if (parsed.messages.length > MAX_MESSAGES)
		return { ok: false, error: `Too many messages (max ${MAX_MESSAGES}).` };

	for (const m of parsed.messages) {
		if (
			!m ||
			typeof m !== "object" ||
			!["system", "user", "assistant"].includes(m.role) ||
			typeof m.content !== "string"
		) {
			return { ok: false, error: "Each message needs a valid role and string content." };
		}
	}

	const out = {
		model: parsed.model,
		messages: parsed.messages.map((m) => ({ role: m.role, content: m.content })),
		stream: parsed.stream === true,
	};

	if (parsed.max_tokens !== undefined) {
		const n = Number(parsed.max_tokens);
		if (!Number.isFinite(n) || n <= 0) return { ok: false, error: "Invalid max_tokens." };
		out.max_tokens = Math.min(Math.floor(n), MAX_TOKENS_CAP);
	}
	if (parsed.temperature !== undefined) {
		const t = Number(parsed.temperature);
		if (!Number.isFinite(t) || t < 0 || t > 2) return { ok: false, error: "Invalid temperature." };
		out.temperature = t;
	}
	if (parsed.response_format !== undefined) {
		if (
			!parsed.response_format ||
			parsed.response_format.type !== "json_object"
		) {
			return { ok: false, error: "Unsupported response_format." };
		}
		out.response_format = { type: "json_object" };
	}

	return { ok: true, body: out };
}

// ───────────────────────── handler ─────────────────────────

export default {
	async fetch(request, env, ctx) {
		const cors = corsHeaders(request, env);

		if (request.method === "OPTIONS") {
			return new Response(null, { status: 204, headers: cors });
		}
		if (request.method !== "POST") {
			return jsonResponse(405, { error: "Method Not Allowed" }, cors);
		}

		// Server configuration sanity
		if (!env.GROQ_API_KEY) {
			log("error", "config.missing_groq_key");
			return jsonResponse(500, { error: "Groq API key not configured on server." }, cors);
		}
		if (!env.APP_SHARED_SECRET) {
			log("error", "config.missing_app_secret");
			return jsonResponse(500, { error: "Server misconfigured." }, cors);
		}

		// 1. Shared secret (abuse deterrent; value ships inside the client)
		const incomingSecret = request.headers.get("X-App-Secret") || "";
		if (!(await timingSafeEqualStrings(incomingSecret, env.APP_SHARED_SECRET))) {
			return jsonResponse(401, { error: "Unauthorized" }, cors);
		}

		// 2. Firebase identity
		const requireAuth = (env.REQUIRE_FIREBASE_AUTH ?? "true") !== "false";
		let uid = null;
		const authHeader = request.headers.get("Authorization") || "";
		const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

		if (bearer) {
			if (!env.FIREBASE_PROJECT_ID) {
				log("error", "config.missing_project_id");
				return jsonResponse(500, { error: "Server misconfigured." }, cors);
			}
			try {
				const claims = await verifyFirebaseIdToken(bearer, env.FIREBASE_PROJECT_ID);
				uid = claims.sub;
			} catch (err) {
				log("warn", "auth.invalid_token", { reason: err.message });
				return jsonResponse(401, { error: "Invalid or expired session. Please sign in again." }, cors);
			}
		} else if (requireAuth) {
			return jsonResponse(401, { error: "Sign-in required." }, cors);
		}

		// 3. Rate limit per user (or per IP when running in optional-auth mode)
		if (env.RATE_LIMITER) {
			const key = uid ? `uid:${uid}` : `ip:${request.headers.get("CF-Connecting-IP") || "unknown"}`;
			try {
				const { success } = await env.RATE_LIMITER.limit({ key });
				if (!success) {
					log("warn", "ratelimit.exceeded", { key: uid ? "uid" : "ip" });
					return jsonResponse(
						429,
						{ error: "Too many requests. Please slow down." },
						{ ...cors, "Retry-After": "60" },
					);
				}
			} catch (err) {
				// Rate limiter is best-effort; never fail the request because of it.
				log("error", "ratelimit.error", { message: err.message });
			}
		}

		// 4. Body: size cap, JSON, schema
		const lengthHeader = Number(request.headers.get("Content-Length") || 0);
		if (lengthHeader > MAX_BODY_BYTES) {
			return jsonResponse(413, { error: "Request body too large." }, cors);
		}
		let rawText;
		try {
			rawText = await request.text();
		} catch {
			return jsonResponse(400, { error: "Could not read request body." }, cors);
		}
		if (rawText.length > MAX_BODY_BYTES) {
			return jsonResponse(413, { error: "Request body too large." }, cors);
		}

		let parsed;
		try {
			parsed = JSON.parse(rawText);
		} catch {
			return jsonResponse(400, { error: "Invalid JSON in request body." }, cors);
		}

		const validated = validateChatBody(parsed);
		if (!validated.ok) {
			return jsonResponse(400, { error: validated.error }, cors);
		}
		const upstreamBody = validated.body;

		// 5. Forward to Groq, pass the body stream straight through
		try {
			const groqResponse = await fetch(GROQ_API_URL, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Authorization: `Bearer ${env.GROQ_API_KEY}`,
				},
				body: JSON.stringify(upstreamBody),
			});

			if (!groqResponse.ok) {
				log("warn", "upstream.error", {
					status: groqResponse.status,
					model: upstreamBody.model,
					uid: uid ? "present" : "none",
				});
			}

			const headers = {
				...cors,
				"Content-Type":
					groqResponse.headers.get("Content-Type") ||
					(upstreamBody.stream ? "text/event-stream; charset=utf-8" : "application/json"),
			};
			if (upstreamBody.stream) {
				headers["Cache-Control"] = "no-cache, no-transform";
				headers["X-Accel-Buffering"] = "no";
			}

			return new Response(groqResponse.body, {
				status: groqResponse.status,
				headers,
			});
		} catch (error) {
			log("error", "upstream.exception", { message: error.message });
			return jsonResponse(502, { error: "Upstream request failed." }, cors);
		}
	},
};

// Exported for tests
export { verifyFirebaseIdToken, validateChatBody, timingSafeEqualStrings };
