/**
 * Portable Parts Cloud API (plan/Portable Parts Cloud - Plan.md §3, §5). The screens are static
 * Pages content; this Worker answers only /api/* on the same domain, with JSON or package bytes,
 * never HTML. R2 holds only package bytes.
 *
 *   GET    /api/me                      who is signed in, plan, storage used
 *   POST   /api/auth/signup | login | logout
 *   GET    /api/parts                   my parts
 *   POST   /api/parts                   upload package bytes (headers: X-Title, X-Visibility, X-Content-Key)
 *   GET    /api/parts/lookup?key=…      is this content already in my cloud?
 *   GET    /api/parts/:id               a part's details (public, or the owner's)
 *   PATCH  /api/parts/:id               { visibility } or { title }
 *   DELETE /api/parts/:id
 *   GET    /api/parts/:id/package       the package bytes (public, or the owner's)
 */
import { env } from "cloudflare:workers";
import {
	MIN_PASSWORD,
	USERNAME_RE,
	checkPassword,
	createUser,
	currentUser,
	endSession,
	randomId,
	sameHex,
	sha256,
	startSession,
	type User,
} from "./auth.ts";
import { canStore, dailyStorageCheck } from "./storage.ts";
import { ownerMailer } from "./mail.ts";
import { PLANS, checkPackage } from "./plans.ts";

/** Sites allowed to call the API with the visitor's session: the cloud itself and the Portable Parts app. */
export const ALLOWED_ORIGINS = new Set([
	"https://portable.parts",
	"https://www.portable.parts",
	"https://cloud.portable.parts",
	"https://cloud-staging.portable.parts",
]);

/** The owner's alert address; the send-email binding can only reach this one verified address. */
const OWNER_EMAIL = "asquaredfc@gmail.com";
const DAY = 86_400_000;

function cors(request: Request, headers: Headers): Headers {
	const origin = request.headers.get("Origin");
	if (origin && ALLOWED_ORIGINS.has(origin)) {
		headers.set("Access-Control-Allow-Origin", origin);
		headers.set("Access-Control-Allow-Credentials", "true");
		headers.append("Vary", "Origin");
	}
	return headers;
}

function baseHeaders(request: Request, extra: Record<string, string> = {}): Headers {
	const h = new Headers({
		"Cache-Control": "no-store",
		"X-Robots-Tag": "noindex, nofollow",
		"X-Content-Type-Options": "nosniff",
		"Referrer-Policy": "same-origin",
		"Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
		...extra,
	});
	return cors(request, h);
}

function json(request: Request, data: unknown, status = 200, extra: Record<string, string> = {}): Response {
	return new Response(JSON.stringify(data), { status, headers: baseHeaders(request, { "Content-Type": "application/json; charset=utf-8", ...extra }) });
}

const fail = (request: Request, status: number, error: string, extra: Record<string, string> = {}) => json(request, { error }, status, extra);

function clientIp(request: Request): string {
	return request.headers.get("CF-Connecting-IP") ?? "unknown";
}

async function body<T>(request: Request): Promise<Partial<T>> {
	try {
		return (await request.json()) as Partial<T>;
	} catch {
		return {};
	}
}

async function usedBytes(user: User): Promise<number> {
	const row = await env.DB.prepare("SELECT COALESCE(SUM(bytes), 0) AS n FROM parts WHERE owner_id = ? AND deleted_at IS NULL").bind(user.id).first<{ n: number }>();
	return row?.n ?? 0;
}

interface PartRow {
	id: string;
	owner_id: string;
	title: string;
	visibility: "public" | "private";
	encrypted: number;
	bytes: number;
	current_version: number;
	created_at: number;
	updated_at: number;
	expires_at: number | null;
}

function partJson(p: PartRow, user: User | null) {
	return {
		id: p.id,
		title: p.title,
		visibility: p.visibility,
		encrypted: !!p.encrypted,
		bytes: p.bytes,
		createdAt: p.created_at,
		updatedAt: p.updated_at,
		expiresAt: p.expires_at,
		mine: !!user && user.id === p.owner_id,
	};
}

/** A part the visitor may see: public, or their own. Private, expired and missing look the same. */
async function visiblePart(id: string, user: User | null): Promise<PartRow | null> {
	const p = await env.DB.prepare("SELECT * FROM parts WHERE id = ? AND deleted_at IS NULL").bind(id).first<PartRow>();
	if (!p) return null;
	if (p.visibility !== "public" && p.owner_id !== user?.id) return null;
	if (p.expires_at !== null && p.expires_at <= Date.now()) return null;
	return p;
}

async function handle(request: Request): Promise<Response> {
	const url = new URL(request.url);
	const path = url.pathname;
	const method = request.method;
	if (!path.startsWith("/api/")) return fail(request, 404, "Not found.");

	if (method === "OPTIONS") {
		const h = baseHeaders(request, {
			"Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
			"Access-Control-Allow-Headers": "Content-Type, X-Title, X-Visibility, X-Content-Key",
			"Access-Control-Max-Age": "600",
		});
		return new Response(null, { status: 204, headers: h });
	}

	// Changes only from our own sites (a plain form post from elsewhere is refused here too).
	if (method !== "GET") {
		const origin = request.headers.get("Origin");
		if (!origin || !ALLOWED_ORIGINS.has(origin)) return fail(request, 403, "Forbidden.");
	}

	const user = await currentUser(request, env.DB);

	if (method === "GET" && path === "/api/me") {
		if (!user) return json(request, { signedIn: false }, 401);
		const plan = PLANS[user.plan];
		return json(request, { signedIn: true, username: user.username, plan: user.plan, used: await usedBytes(user), limit: plan.storage, maxPart: plan.maxPart, limits: plan.perType });
	}

	if (method === "POST" && (path === "/api/auth/login" || path === "/api/auth/signup")) {
		if (!(await env.AUTH_LIMIT.limit({ key: clientIp(request) })).success) return fail(request, 429, "Too many attempts. Wait a minute and try again.", { "Retry-After": "60" });
		const b = await body<{ username: string; password: string; code: string }>(request);
		const username = String(b.username ?? "").trim();
		const password = String(b.password ?? "");
		if (path === "/api/auth/login") {
			const found = await checkPassword(env.DB, username, password);
			if (!found) return fail(request, 401, "That username and password don't match.");
			return json(request, { ok: true }, 200, { "Set-Cookie": await startSession(env.DB, found.id) });
		}
		const code = env.SIGNUP_CODE ?? "";
		if (!code || !sameHex(await sha256(String(b.code ?? "")), await sha256(code))) return fail(request, 403, "That sign-up code isn't right.");
		if (!USERNAME_RE.test(username)) return fail(request, 400, "Usernames are 3 to 32 letters, digits, dashes or underscores.");
		if (password.length < MIN_PASSWORD || password.length > 200) return fail(request, 400, `Passwords need at least ${MIN_PASSWORD} characters.`);
		if (await env.DB.prepare("SELECT 1 FROM users WHERE username = ?").bind(username).first()) return fail(request, 409, "That username is taken.");
		const created = await createUser(env.DB, username, password);
		return json(request, { ok: true }, 200, { "Set-Cookie": await startSession(env.DB, created.id) });
	}

	if (method === "POST" && path === "/api/auth/logout") {
		return json(request, { ok: true }, 200, { "Set-Cookie": await endSession(request, env.DB) });
	}

	if (method === "GET" && path === "/api/parts") {
		if (!user) return fail(request, 401, "Sign in first.");
		const { results } = await env.DB.prepare("SELECT * FROM parts WHERE owner_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC").bind(user.id).all<PartRow>();
		const plan = PLANS[user.plan];
		return json(request, {
			parts: results.map((p) => partJson(p, user)),
			used: results.reduce((n, p) => n + p.bytes, 0),
			limit: plan.storage,
			maxPart: plan.maxPart,
			limits: plan.perType,
			plan: user.plan,
		});
	}

	if (method === "POST" && path === "/api/parts") {
		if (!user) return fail(request, 401, "Sign in first.");
		if (!(await env.UPLOAD_LIMIT.limit({ key: user.id })).success) return fail(request, 429, "Too many uploads. Wait a minute and try again.", { "Retry-After": "60" });
		const plan = PLANS[user.plan];
		const declared = Number(request.headers.get("Content-Length") ?? "0");
		if (declared > plan.maxPart) return fail(request, 413, `Parts can be up to ${plan.maxPart / 1_000_000} MB on your plan.`);
		const bytes = new Uint8Array(await request.arrayBuffer());
		const problem = checkPackage(bytes, plan);
		if (problem) return fail(request, problem.status, problem.error);
		if ((await usedBytes(user)) + bytes.length > plan.storage) return fail(request, 413, `That would pass your ${plan.storage / 1_000_000_000} GB of storage. Delete a part first.`);
		if (!(await canStore(env.DB, bytes.length))) return fail(request, 507, "Cloud storage is full right now. Try again later.");
		let title = "";
		try {
			title = decodeURIComponent(request.headers.get("X-Title") ?? "");
		} catch {
			title = "";
		}
		title = title.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 120) || "Untitled part";
		const visibility = request.headers.get("X-Visibility") === "public" ? "public" : "private";
		const keyHeader = request.headers.get("X-Content-Key") ?? "";
		const contentKey = /^[0-9a-f]{64}$/.test(keyHeader) ? keyHeader : null;
		const id = randomId();
		const now = Date.now();
		const r2Key = `parts/${id}/v1.ppart`;
		const digest = await crypto.subtle.digest("SHA-256", bytes);
		const shaHex = [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
		await env.FILES.put(r2Key, bytes, { httpMetadata: { contentType: "application/octet-stream" } });
		await env.DB.batch([
			env.DB.prepare(
				"INSERT INTO parts (id, owner_id, title, visibility, encrypted, current_version, bytes, created_at, updated_at, expires_at, content_key) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)",
			).bind(id, user.id, title, visibility, bytes[1] & 0x10 ? 1 : 0, bytes.length, now, now, user.plan === "free" ? now + 90 * DAY : null, contentKey),
			env.DB.prepare("INSERT INTO versions (part_id, n, r2_key, bytes, sha256, created_at) VALUES (?, 1, ?, ?, ?, ?)").bind(id, r2Key, bytes.length, shaHex, now),
		]);
		return json(request, { id, link: `${url.origin}/p/${id}` }, 201);
	}

	if (method === "GET" && path === "/api/parts/lookup") {
		if (!user) return fail(request, 401, "Sign in first.");
		const key = url.searchParams.get("key") ?? "";
		if (!/^[0-9a-f]{64}$/.test(key)) return fail(request, 400, "Bad key.");
		const row = await env.DB.prepare("SELECT id FROM parts WHERE owner_id = ? AND content_key = ? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1")
			.bind(user.id, key)
			.first<{ id: string }>();
		return row ? json(request, { id: row.id, link: `${url.origin}/p/${row.id}` }) : fail(request, 404, "Not in your cloud.");
	}

	const m = /^\/api\/parts\/([0-9A-Za-z]{22})(\/package)?$/.exec(path);
	if (m) {
		const [, id, pkg] = m;
		if (method === "GET") {
			if (!(await env.VIEW_LIMIT.limit({ key: clientIp(request) })).success) return fail(request, 429, "Too many requests. Wait a minute and try again.", { "Retry-After": "60" });
			const p = await visiblePart(id, user);
			if (!p) return fail(request, 404, "This part doesn't exist, or it's private.");
			if (!pkg) return json(request, partJson(p, user));
			const v = await env.DB.prepare("SELECT r2_key FROM versions WHERE part_id = ? AND n = ?").bind(id, p.current_version).first<{ r2_key: string }>();
			const obj = v ? await env.FILES.get(v.r2_key) : null;
			if (!obj) return fail(request, 404, "This part's file is missing.");
			// Package bytes, never HTML; no-transform keeps Cloudflare from injecting anything (no analytics on parts).
			return new Response(obj.body, {
				headers: baseHeaders(request, {
					"Content-Type": "application/octet-stream",
					"Content-Disposition": `attachment; filename="${id}.ppart"`,
					"Cache-Control": "private, no-store, no-transform",
				}),
			});
		}
		if (pkg) return fail(request, 405, "Method not allowed.");
		if (!user) return fail(request, 401, "Sign in first.");
		const own = await env.DB.prepare("SELECT * FROM parts WHERE id = ? AND owner_id = ? AND deleted_at IS NULL").bind(id, user.id).first<PartRow>();
		if (!own) return fail(request, 404, "This part doesn't exist, or it's private.");
		if (method === "PATCH") {
			const b = await body<{ visibility: string; title: string }>(request);
			if (b.visibility !== undefined && b.visibility !== "public" && b.visibility !== "private") return fail(request, 400, "Visibility is public or private.");
			const visibility = (b.visibility as PartRow["visibility"] | undefined) ?? own.visibility;
			const title = b.title === undefined ? own.title : String(b.title).replace(/[\u0000-\u001f]/g, "").trim().slice(0, 120) || own.title;
			const now = Date.now();
			await env.DB.prepare("UPDATE parts SET visibility = ?, title = ?, updated_at = ? WHERE id = ?").bind(visibility, title, now, id).run();
			return json(request, partJson({ ...own, visibility, title, updated_at: now }, user));
		}
		if (method === "DELETE") {
			// The link stops working at once; the files are removed after 30 days (plan §4).
			await env.DB.prepare("UPDATE parts SET deleted_at = ? WHERE id = ?").bind(Date.now(), id).run();
			return json(request, { ok: true });
		}
	}

	return fail(request, 404, "Not found.");
}

export default {
	async scheduled(): Promise<void> {
		const result = await dailyStorageCheck(env.DB, env.FILES, ownerMailer(env.ALERTS, OWNER_EMAIL));
		console.log("storage check", result);
	},
	async fetch(request): Promise<Response> {
		try {
			return await handle(request);
		} catch (err) {
			console.error("unhandled", err instanceof Error ? err.message : String(err));
			return new Response(JSON.stringify({ error: "Something went wrong." }), { status: 500, headers: { "Content-Type": "application/json" } });
		}
	},
} satisfies ExportedHandler;
