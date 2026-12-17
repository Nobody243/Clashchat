import {
	env,
	createExecutionContext,
	waitOnExecutionContext,
} from "cloudflare:test";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import worker, { validateChatBody } from "../src";

const PROJECT_ID = "test-project";
const SECRET = "test-secret-123";
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const JWKS_URL =
	"https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

// ───────── test helpers: mint a real RS256 Firebase-shaped token ─────────

function b64url(bytes) {
	const bin = typeof bytes === "string" ? bytes : String.fromCharCode(...bytes);
	return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

let keyPair;
let publicJwk;
const KID = "test-kid-1";

async function ensureKeys() {
	if (keyPair) return;
	keyPair = await crypto.subtle.generateKey(
		{
			name: "RSASSA-PKCS1-v1_5",
			modulusLength: 2048,
			publicExponent: new Uint8Array([1, 0, 1]),
			hash: "SHA-256",
		},
		true,
		["sign", "verify"],
	);
	publicJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
	publicJwk.kid = KID;
	publicJwk.alg = "RS256";
	publicJwk.use = "sig";
}

async function mintToken(overrides = {}, headerOverrides = {}) {
	await ensureKeys();
	const now = Math.floor(Date.now() / 1000);
	const header = { alg: "RS256", kid: KID, typ: "JWT", ...headerOverrides };
	const payload = {
		iss: `https://securetoken.google.com/${PROJECT_ID}`,
		aud: PROJECT_ID,
		auth_time: now - 10,
		iat: now - 10,
		exp: now + 3600,
		sub: "user-abc",
		user_id: "user-abc",
		...overrides,
	};
	const enc = new TextEncoder();
	const signingInput = `${b64url(enc.encode(JSON.stringify(header)))}.${b64url(
		enc.encode(JSON.stringify(payload)),
	)}`;
	const sig = await crypto.subtle.sign(
		"RSASSA-PKCS1-v1_5",
		keyPair.privateKey,
		enc.encode(signingInput),
	);
	return `${signingInput}.${b64url(new Uint8Array(sig))}`;
}

/** Mocks fetch: JWKS → our public key, Groq → provided response factory. */
function mockFetch(groqResponseFactory) {
	globalThis.fetch = vi.fn(async (url, init) => {
		const u = typeof url === "string" ? url : url.url;
		if (u === JWKS_URL) {
			return new Response(JSON.stringify({ keys: [publicJwk] }), {
				status: 200,
				headers: {
					"Content-Type": "application/json",
					"Cache-Control": "public, max-age=3600",
				},
			});
		}
		if (u === GROQ_URL) return groqResponseFactory(init);
		return new Response("unexpected fetch " + u, { status: 500 });
	});
}

function validBody(extra = {}) {
	return JSON.stringify({
		model: "openai/gpt-oss-120b",
		messages: [{ role: "user", content: "Hi" }],
		max_tokens: 100,
		temperature: 0.6,
		...extra,
	});
}

async function call(bodyText, { token, secret = SECRET, origin, method = "POST", envOverride } = {}) {
	const headers = { "Content-Type": "application/json" };
	if (secret !== null) headers["X-App-Secret"] = secret;
	if (token) headers["Authorization"] = `Bearer ${token}`;
	if (origin) headers["Origin"] = origin;
	const request = new Request("http://example.com", { method, headers, body: method === "POST" ? bodyText : undefined });
	const ctx = createExecutionContext();
	const response = await worker.fetch(request, envOverride ?? env, ctx);
	await waitOnExecutionContext(ctx);
	return response;
}

// ─────────────────────────────── tests ───────────────────────────────

describe("clashchat-proxy Worker", () => {
	const originalFetch = globalThis.fetch;

	beforeEach(async () => {
		env.APP_SHARED_SECRET = SECRET;
		env.GROQ_API_KEY = "gsk_testkey123";
		env.FIREBASE_PROJECT_ID = PROJECT_ID;
		env.REQUIRE_FIREBASE_AUTH = "true";
		env.ALLOWED_ORIGINS = "";
		delete env.RATE_LIMITER;
		await ensureKeys();
		mockFetch(() =>
			new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		);
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
	});

	// ── CORS / method ──

	it("handles CORS preflight", async () => {
		const res = await call(undefined, { method: "OPTIONS" });
		expect(res.status).toBe(204);
		expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
		expect(res.headers.get("Access-Control-Allow-Headers")).toContain("Authorization");
	});

	it("echoes only allow-listed browser origins when ALLOWED_ORIGINS is set", async () => {
		env.ALLOWED_ORIGINS = "https://app.example.com";
		const ok = await call(undefined, { method: "OPTIONS", origin: "https://app.example.com" });
		expect(ok.headers.get("Access-Control-Allow-Origin")).toBe("https://app.example.com");
		const bad = await call(undefined, { method: "OPTIONS", origin: "https://evil.example.com" });
		expect(bad.headers.get("Access-Control-Allow-Origin")).toBe("null");
		// Local dev servers on any port are always allowed.
		const dev = await call(undefined, { method: "OPTIONS", origin: "http://localhost:51234" });
		expect(dev.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:51234");
	});

	it("rejects non-POST methods with 405", async () => {
		const res = await call(undefined, { method: "GET" });
		expect(res.status).toBe(405);
	});

	// ── shared secret ──

	it("rejects a wrong X-App-Secret", async () => {
		const res = await call(validBody(), { secret: "wrong", token: await mintToken() });
		expect(res.status).toBe(401);
		expect(await res.json()).toEqual({ error: "Unauthorized" });
	});

	it("returns 500 when GROQ_API_KEY is missing", async () => {
		const res = await call(validBody(), { token: await mintToken(), envOverride: { ...env, GROQ_API_KEY: "" } });
		expect(res.status).toBe(500);
	});

	// ── Firebase auth ──

	it("rejects requests without a Firebase token when auth is required", async () => {
		const res = await call(validBody());
		expect(res.status).toBe(401);
		expect((await res.json()).error).toMatch(/Sign-in required/);
	});

	it("accepts a valid Firebase ID token and forwards to Groq", async () => {
		const res = await call(validBody(), { token: await mintToken() });
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ choices: [{ message: { content: "ok" } }] });
		const groqCall = globalThis.fetch.mock.calls.find((c) => c[0] === GROQ_URL);
		expect(groqCall[1].headers.Authorization).toBe("Bearer gsk_testkey123");
	});

	it("rejects an expired token", async () => {
		const now = Math.floor(Date.now() / 1000);
		const res = await call(validBody(), { token: await mintToken({ exp: now - 600 }) });
		expect(res.status).toBe(401);
	});

	it("rejects a token for another project (aud mismatch)", async () => {
		const res = await call(validBody(), { token: await mintToken({ aud: "other-project" }) });
		expect(res.status).toBe(401);
	});

	it("rejects a token with a tampered payload (bad signature)", async () => {
		const good = await mintToken();
		const [h, p, s] = good.split(".");
		const tampered = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(p.replace(/-/g, "+").replace(/_/g, "/").padEnd(p.length + ((4 - (p.length % 4)) % 4), "=")), (c) => c.charCodeAt(0))));
		tampered.sub = "attacker";
		const p2 = b64url(new TextEncoder().encode(JSON.stringify(tampered)));
		const res = await call(validBody(), { token: `${h}.${p2}.${s}` });
		expect(res.status).toBe(401);
	});

	it("rejects alg=none tokens", async () => {
		const res = await call(validBody(), { token: await mintToken({}, { alg: "none" }) });
		expect(res.status).toBe(401);
	});

	it("allows secret-only requests when REQUIRE_FIREBASE_AUTH=false", async () => {
		env.REQUIRE_FIREBASE_AUTH = "false";
		const res = await call(validBody());
		expect(res.status).toBe(200);
	});

	it("still rejects an invalid token when REQUIRE_FIREBASE_AUTH=false", async () => {
		env.REQUIRE_FIREBASE_AUTH = "false";
		const res = await call(validBody(), { token: "garbage.token.here" });
		expect(res.status).toBe(401);
	});

	// ── rate limiting ──

	it("returns 429 when the rate limiter denies the user", async () => {
		env.RATE_LIMITER = { limit: vi.fn().mockResolvedValue({ success: false }) };
		const res = await call(validBody(), { token: await mintToken() });
		expect(res.status).toBe(429);
		expect(res.headers.get("Retry-After")).toBe("60");
		expect(env.RATE_LIMITER.limit).toHaveBeenCalledWith({ key: "uid:user-abc" });
	});

	it("proceeds when the rate limiter allows", async () => {
		env.RATE_LIMITER = { limit: vi.fn().mockResolvedValue({ success: true }) };
		const res = await call(validBody(), { token: await mintToken() });
		expect(res.status).toBe(200);
	});

	// ── request validation ──

	it("returns 400 for invalid JSON", async () => {
		const res = await call("not json {", { token: await mintToken() });
		expect(res.status).toBe(400);
		expect(await res.json()).toEqual({ error: "Invalid JSON in request body." });
	});

	it("rejects models outside the allow-list", async () => {
		const res = await call(validBody({ model: "llama-3.3-70b-versatile" }), { token: await mintToken() });
		expect(res.status).toBe(400);
		expect((await res.json()).error).toMatch(/Unsupported model/);
	});

	it("caps max_tokens and strips unknown fields before forwarding", async () => {
		const res = await call(validBody({ max_tokens: 99999, tools: [{ type: "function" }], n: 5 }), {
			token: await mintToken(),
		});
		expect(res.status).toBe(200);
		const groqCall = globalThis.fetch.mock.calls.find((c) => c[0] === GROQ_URL);
		const forwarded = JSON.parse(groqCall[1].body);
		expect(forwarded.max_tokens).toBe(1024);
		expect(forwarded.tools).toBeUndefined();
		expect(forwarded.n).toBeUndefined();
	});

	it("rejects oversized bodies with 413", async () => {
		const huge = validBody({ messages: [{ role: "user", content: "x".repeat(70 * 1024) }] });
		const res = await call(huge, { token: await mintToken() });
		expect(res.status).toBe(413);
	});

	// ── streaming ──

	it("passes SSE streams straight through", async () => {
		const streamData = 'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\ndata: [DONE]\n\n';
		mockFetch(() => {
			const enc = new TextEncoder();
			const stream = new ReadableStream({
				start(c) {
					c.enqueue(enc.encode(streamData));
					c.close();
				},
			});
			return new Response(stream, {
				status: 200,
				headers: { "Content-Type": "text/event-stream; charset=utf-8" },
			});
		});

		const res = await call(validBody({ stream: true }), { token: await mintToken() });
		expect(res.status).toBe(200);
		expect(res.headers.get("Content-Type")).toContain("text/event-stream");
		expect(res.headers.get("Cache-Control")).toContain("no-cache");
		expect(await res.text()).toBe(streamData);
	});

	it("maps upstream network failure to 502", async () => {
		mockFetch(() => {
			throw new Error("boom");
		});
		const res = await call(validBody(), { token: await mintToken() });
		expect(res.status).toBe(502);
	});
});

describe("validateChatBody", () => {
	it("accepts a minimal valid body", () => {
		const r = validateChatBody({ model: "groq/compound", messages: [{ role: "user", content: "hi" }] });
		expect(r.ok).toBe(true);
		expect(r.body.stream).toBe(false);
	});

	it("rejects non-string content and bad roles", () => {
		expect(validateChatBody({ model: "groq/compound", messages: [{ role: "tool", content: "x" }] }).ok).toBe(false);
		expect(validateChatBody({ model: "groq/compound", messages: [{ role: "user", content: 5 }] }).ok).toBe(false);
	});

	it("only allows json_object response_format", () => {
		expect(
			validateChatBody({
				model: "groq/compound",
				messages: [{ role: "user", content: "hi" }],
				response_format: { type: "json_schema" },
			}).ok,
		).toBe(false);
	});
});
