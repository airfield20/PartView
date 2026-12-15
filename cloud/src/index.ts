/**
 * Portable Parts Cloud API (plan/Portable Parts Cloud - Plan.md §3, §5). The screens are static
 * Pages content; this Worker answers only /api/* on the same domain, with JSON or package bytes,
 * never HTML. R2 holds only package bytes.
 *
 *   GET    /api/me                      who is signed in, plan, storage used
 *   POST   /api/auth/start              go to the WorkOS sign-in page (signup=1: its sign-up screen)
 *   GET    /api/auth/callback           back from WorkOS: start a session
 *   POST   /api/auth/logout
 *   DELETE /api/me                      delete my account (confirmed with its email)
 *   GET    /api/parts                   my parts
 *   POST   /api/parts                   upload package bytes and an optional thumbnail
 *   POST   /api/folders                 create an owner-only folder record
 *   PATCH  /api/folders/:id             change folder title or branding, or set every part in it public or private (allParts)
 *   DELETE /api/folders/:id             remove the folder and keep its parts
 *   GET    /api/parts/lookup?key=…      is this content already in my cloud?
 *   GET    /api/parts/:id               a part's details (public, or the owner's)
 *   PATCH  /api/parts/:id               change part title, visibility, or folder membership
 *   DELETE /api/parts/:id
 *   GET    /api/parts/:id/package       the package bytes (public, or the owner's)
 *   GET    /api/parts/:id/thumbnail     the owner's My parts preview
 */
import { env } from "cloudflare:workers";
import {
	accountFor,
	cookieValue,
	currentUser,
	displayName,
	endSession,
	randomHex,
	randomId,
	sameHex,
	sha256,
	startSession,
	SESSION_COOKIE,
	type User,
} from "./auth.ts";
import { authorizeUrl, exchangeCode, type WorkosConfig } from "./workos.ts";
import { canStore, dailyStorageCheck } from "./storage.ts";
import { pruneVersions, purgeParts, sweepOrphans } from "./versions.ts";
import { ownerMailer } from "./mail.ts";
import { PLANS, checkPackage } from "./plans.ts";
import { MAX_THUMBNAIL_BYTES } from "../../src/cloud/thumbnailLimits.ts";
import { validThumbnail } from "./thumbnail.ts";
import { parseBrand, type Brand } from "../../src/branding/brand.ts";

/** Sites allowed to call the API with the visitor's session: the cloud itself and the Portable Parts app. */
export const ALLOWED_ORIGINS = new Set([
	"https://portable.parts",
	"https://www.portable.parts",
	"https://cloud.portable.parts",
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
		const data = await request.json();
		return data && typeof data === "object" && !Array.isArray(data) ? data as Partial<T> : {};
	} catch {
		return {};
	}
}

async function usedBytes(user: User): Promise<number> {
	// Every kept version counts (Pro keeps up to 10 per part, plus versions kept permanently).
	const row = await env.DB.prepare("SELECT COALESCE(SUM(v.bytes), 0) AS n FROM versions v JOIN parts p ON p.id = v.part_id WHERE p.owner_id = ? AND p.deleted_at IS NULL").bind(user.id).first<{ n: number }>();
	return row?.n ?? 0;
}

interface Folder {
	id: string;
	title: string;
	visibility: "public" | "private";
	brand_json: string | null;
}

async function ownedFolder(id: string, user: User): Promise<Folder | null> {
	return env.DB.prepare("SELECT id, title, visibility, brand_json FROM folders WHERE id = ? AND owner_id = ?").bind(id, user.id).first<Folder>();
}

function savedBrand(value: string | null | undefined): Brand | null {
	if (value == null) return null;
	try {
		return parseBrand(JSON.parse(value)) ?? {};
	} catch {
		// Stored branding that doesn't parse counts as none, so the account still loads.
		return null;
	}
}

function folderJson(folder: Folder) {
	// Projects have no privacy of their own (owner, 2026-12-15); the stored column is unused.
	return { id: folder.id, title: folder.title, brand: savedBrand(folder.brand_json) };
}

function isBrandInput(value: unknown): boolean {
	return value === null || (typeof value === "object" && !Array.isArray(value));
}

function brandSetting(value: unknown): string | null {
	return value === null ? null : JSON.stringify(parseBrand(value) ?? {});
}

function cleanTitle(value: unknown): string {
	return typeof value === "string" ? value.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 120) : "";
}

interface PartRow {
	id: string;
	owner_id: string;
	title: string;
	visibility: "public" | "private";
	folder_id: string | null;
	has_thumbnail?: number;
	/** From visiblePart: the part's project, if any (its name, and its branding when the project has its own). */
	folder_title?: string | null;
	folder_brand?: string | null;
	/** From visiblePart: the current version's SHA-256, so a downloaded copy can tell it's out of date. */
	version_sha?: string | null;
	encrypted: number;
	bytes: number;
	current_version: number;
	created_at: number;
	updated_at: number;
	expires_at: number | null;
}

function partJson(p: PartRow, user: User | null) {
	const mine = user?.id === p.owner_id;
	return {
		id: p.id,
		title: p.title,
		visibility: p.visibility,
		encrypted: !!p.encrypted,
		bytes: p.bytes,
		createdAt: p.created_at,
		updatedAt: p.updated_at,
		expiresAt: p.expires_at,
		mine,
		...(mine ? { folderId: p.folder_id } : {}),
		...(mine && p.has_thumbnail !== undefined ? { hasThumbnail: !!p.has_thumbnail } : {}),
		// Project branding wins over the part's own (owner, 2026-12-15): the viewer and downloads apply it.
		...(p.folder_brand != null ? { brand: savedBrand(p.folder_brand) } : {}),
		...(p.folder_title ? { folderTitle: p.folder_title } : {}),
		...(p.version_sha ? { sha: p.version_sha } : {}),
	};
}

/** A part the visitor may see: public, or their own. Private, expired and missing look the same. */
async function visiblePart(id: string, user: User | null): Promise<PartRow | null> {
	return env.DB.prepare(`
		SELECT p.*, pf.title AS folder_title, pf.brand_json AS folder_brand,
			(SELECT v.sha256 FROM versions v WHERE v.part_id = p.id AND v.n = p.current_version) AS version_sha
		FROM parts p
		LEFT JOIN folders pf ON pf.id = p.folder_id AND pf.owner_id = p.owner_id
		WHERE p.id = ? AND p.deleted_at IS NULL AND (p.expires_at IS NULL OR p.expires_at > ?)
		AND (p.owner_id = ? OR p.visibility = 'public')
	`).bind(id, Date.now(), user?.id ?? null).first<PartRow>();
}

/** Is this part visible to anyone (public, not expired or deleted)? A part's own privacy decides; a project's
 *  privacy is only the default for new parts in it (owner, 2026-12-15). */
async function isPubliclyVisible(id: string): Promise<boolean> {
	return (await visiblePart(id, null)) !== null;
}

// ---- Sign-in through WorkOS AuthKit (plan §6) ----

const AUTH_STATE_COOKIE = "pp_auth_state";
const AUTH_STATE_MINUTES = 10;
const clearAuthState = `${AUTH_STATE_COOKIE}=; Path=/api/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

function workosConfig(): WorkosConfig | null {
	const clientId = env.WORKOS_CLIENT_ID ?? "";
	const apiKey = env.WORKOS_API_KEY ?? "";
	return clientId && apiKey ? { clientId, apiKey } : null;
}

/** A redirect from a sign-in step; problems go back to the sign-in page as ?error=<reason>. */
function redirect(request: Request, location: string, cookies: string[] = []): Response {
	const h = baseHeaders(request, { Location: location });
	for (const c of cookies) h.append("Set-Cookie", c);
	return new Response(null, { status: 303, headers: h });
}
const backToLogin = (request: Request, reason: string, cookies: string[] = []) => redirect(request, `/login?error=${reason}`, cookies);

/**
 * The sign-in page's form posts here (`signup=1` from Create account opens WorkOS's sign-up screen).
 * Anyone may sign up (owner, 2026-12-15: the invitation code is gone). A random state is stored for
 * the callback and set in a cookie for this browser.
 */
async function startSignIn(request: Request, url: URL): Promise<Response> {
	const config = workosConfig();
	if (!config) return backToLogin(request, "unavailable");
	if (!(await env.AUTH_LIMIT.limit({ key: clientIp(request) })).success) return backToLogin(request, "busy");
	const type = request.headers.get("Content-Type") ?? "";
	const form = type.startsWith("application/x-www-form-urlencoded") || type.startsWith("multipart/form-data") ? await request.formData().catch(() => null) : null;
	const signUp = form?.get("signup") === "1";
	const state = randomHex(32);
	const now = Date.now();
	await env.DB.batch([
		env.DB.prepare("DELETE FROM auth_states WHERE expires_at < ?").bind(now),
		env.DB.prepare("INSERT INTO auth_states (state_hash, expires_at) VALUES (?, ?)").bind(await sha256(state), now + AUTH_STATE_MINUTES * 60_000),
	]);
	const cookie = `${AUTH_STATE_COOKIE}=${state}; Path=/api/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=${AUTH_STATE_MINUTES * 60}`;
	return redirect(request, authorizeUrl(config, `${url.origin}/api/auth/callback`, state, signUp), [cookie]);
}

/** Tells the owner about every new account (owner, 2026-12-15). A failed email never blocks the sign-in. */
async function announceSignUp(user: User): Promise<void> {
	try {
		const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>();
		await ownerMailer(env.ALERTS, OWNER_EMAIL).send(
			`New Portable Parts sign-up: ${user.email}`,
			[
				"Someone created a Portable Parts Cloud account.",
				"",
				`Email: ${user.email}`,
				`Name: ${user.name ?? "(not given)"}`,
				`When: ${new Date().toUTCString()}`,
				`Accounts now: ${count?.n ?? "?"}`,
			].join("\n"),
		);
	} catch (err) {
		console.error("sign-up email failed", err);
	}
}

/**
 * WorkOS sends the browser back here with a code and our state. The state must match this browser's
 * cookie and be unused and fresh; the code is exchanged server-side with the API key. An existing
 * account signs in; a new WorkOS user gets an account, and the owner an email.
 */
async function finishSignIn(request: Request, url: URL): Promise<Response> {
	const config = workosConfig();
	if (!config) return backToLogin(request, "unavailable", [clearAuthState]);
	const state = url.searchParams.get("state") ?? "";
	const code = url.searchParams.get("code") ?? "";
	const cookieState = cookieValue(request, AUTH_STATE_COOKIE) ?? "";
	if (!/^[0-9a-f]{64}$/.test(state) || !sameHex(state, cookieState)) return backToLogin(request, "expired", [clearAuthState]);
	const pending = await env.DB.prepare("DELETE FROM auth_states WHERE state_hash = ? AND expires_at > ? RETURNING state_hash")
		.bind(await sha256(state), Date.now())
		.first();
	if (!pending) return backToLogin(request, "expired", [clearAuthState]);
	if (!code || url.searchParams.has("error")) return backToLogin(request, "signin", [clearAuthState]);
	if (!(await env.AUTH_LIMIT.limit({ key: clientIp(request) })).success) return backToLogin(request, "busy", [clearAuthState]);
	const who = await exchangeCode(config, code, clientIp(request), request.headers.get("User-Agent") ?? "").catch(() => null);
	if (!who) return backToLogin(request, "signin", [clearAuthState]);
	const { user, created } = await accountFor(env.DB, who);
	if (created) await announceSignUp(user);
	return redirect(request, "/", [clearAuthState, await startSession(env.DB, user.id)]);
}

async function handle(request: Request): Promise<Response> {
	const url = new URL(request.url);
	const path = url.pathname;
	const method = request.method;
	if (path.startsWith("/p/") && (method === "GET" || method === "HEAD")) return partPage(request, url);
	if (!path.startsWith("/api/")) return fail(request, 404, "Not found.");

	if (method === "OPTIONS") {
		const h = baseHeaders(request, {
			"Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
			"Access-Control-Allow-Headers": "Content-Type, X-Title, X-Visibility, X-Content-Key, X-Folder-Id, X-Save-Session",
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
		return json(request, { signedIn: true, username: displayName(user), email: user.email, plan: user.plan, used: await usedBytes(user), limit: plan.storage, maxPart: plan.maxPart, limits: plan.perType, brand: savedBrand(user.brand_json) });
	}

	if (path === "/api/branding" && (method === "GET" || method === "PATCH")) {
		if (!user) return fail(request, 401, "Sign in first.");
		if (method === "GET") {
			const folderId = url.searchParams.get("folder");
			const folder = folderId ? await ownedFolder(folderId, user) : null;
			if (folderId && !folder) return fail(request, 404, "Folder not found.");
			return json(request, { brand: savedBrand(folder?.brand_json ?? user.brand_json) });
		}
		const settings = await body<{ brand: unknown }>(request);
		if (!isBrandInput(settings.brand)) return fail(request, 400, "Invalid branding.");
		const value = brandSetting(settings.brand);
		await env.DB.prepare("UPDATE users SET brand_json = ? WHERE id = ?").bind(value, user.id).run();
		return json(request, { brand: savedBrand(value) });
	}

	if (method === "POST" && path === "/api/auth/start") return startSignIn(request, url);
	if (method === "GET" && path === "/api/auth/callback") return finishSignIn(request, url);

	// A downloaded copy of a public part asks whether it's still the latest (owner, 2026-12-15). Anyone may
	// ask, from any page (a file opened from disk has no origin): only the current version's fingerprint
	// comes back, never the part. Private and missing parts answer "not found". Nothing is logged.
	const latest = /^\/api\/parts\/([0-9A-Za-z]{22})\/latest$/.exec(path);
	if (method === "GET" && latest) {
		if (!(await env.VIEW_LIMIT.limit({ key: clientIp(request) })).success) return fail(request, 429, "Too many requests.", { "Retry-After": "60" });
		const p = await visiblePart(latest[1], null);
		const r = p?.version_sha ? json(request, { sha: p.version_sha }) : fail(request, 404, "Not found.");
		if (!r.headers.has("Access-Control-Allow-Origin")) r.headers.set("Access-Control-Allow-Origin", "*");
		return r;
	}

	// Delete my account (owner, 2026-12-15): asks for the account's email as confirmation; removes every
	// part's files, versions, thumbnails, projects, sessions and the account itself, at once.
	if (method === "DELETE" && path === "/api/me") {
		if (!user) return fail(request, 401, "Sign in first.");
		if (!(await env.AUTH_LIMIT.limit({ key: clientIp(request) })).success) return fail(request, 429, "Too many attempts. Wait a minute and try again.", { "Retry-After": "60" });
		const { email } = await body<{ email: string }>(request);
		if (typeof email !== "string" || email.trim().toLowerCase() !== user.email.toLowerCase()) return fail(request, 403, "That email doesn't match this account.");
		const { results } = await env.DB.prepare("SELECT v.r2_key FROM versions v JOIN parts p ON p.id = v.part_id WHERE p.owner_id = ?").bind(user.id).all<{ r2_key: string }>();
		const keys = results.map((r) => r.r2_key);
		for (let i = 0; i < keys.length; i += 1000) await env.FILES.delete(keys.slice(i, i + 1000));
		await env.DB.batch([
			env.DB.prepare("DELETE FROM versions WHERE part_id IN (SELECT id FROM parts WHERE owner_id = ?)").bind(user.id),
			env.DB.prepare("DELETE FROM part_thumbnails WHERE part_id IN (SELECT id FROM parts WHERE owner_id = ?)").bind(user.id),
			env.DB.prepare("DELETE FROM parts WHERE owner_id = ?").bind(user.id),
			env.DB.prepare("DELETE FROM folders WHERE owner_id = ?").bind(user.id),
			env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(user.id),
			env.DB.prepare("DELETE FROM users WHERE id = ?").bind(user.id),
		]);
		return json(request, { ok: true }, 200, { "Set-Cookie": `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0` });
	}

	if (method === "POST" && path === "/api/auth/logout") {
		return json(request, { ok: true }, 200, { "Set-Cookie": await endSession(request, env.DB) });
	}

	if (method === "GET" && path === "/api/parts") {
		if (!user) return fail(request, 401, "Sign in first.");
		const [parts, folders] = await env.DB.batch([
			env.DB.prepare(`
				SELECT p.*, EXISTS (SELECT 1 FROM part_thumbnails t WHERE t.part_id = p.id) AS has_thumbnail
				FROM parts p WHERE p.owner_id = ? AND p.deleted_at IS NULL ORDER BY p.updated_at DESC
			`).bind(user.id),
			env.DB.prepare("SELECT id, title, visibility, brand_json FROM folders WHERE owner_id = ? ORDER BY title COLLATE NOCASE, id").bind(user.id),
		]);
		const results = parts.results as PartRow[];
		const plan = PLANS[user.plan];
		return json(request, {
			parts: results.map((p) => partJson(p, user)),
			folders: (folders.results as Folder[]).map(folderJson),
			used: results.reduce((n, p) => n + p.bytes, 0),
			limit: plan.storage,
			maxPart: plan.maxPart,
			limits: plan.perType,
			plan: user.plan,
		});
	}

	const folderMatch = /^\/api\/folders\/([0-9A-Za-z]{22})$/.exec(path);
	if (method === "DELETE" && folderMatch) {
		if (!user) return fail(request, 401, "Sign in first.");
		const id = folderMatch[1];
		// Unfile the parts; each keeps its own privacy.
		const [, removed] = await env.DB.batch([
			env.DB.prepare(`
				UPDATE parts SET folder_id = NULL
				WHERE folder_id = ? AND owner_id = ?
				AND EXISTS (SELECT 1 FROM folders WHERE id = ? AND owner_id = ?)
			`).bind(id, user.id, id, user.id),
			env.DB.prepare("DELETE FROM folders WHERE id = ? AND owner_id = ?").bind(id, user.id),
		]);
		return removed.meta.changes ? json(request, { ok: true }) : fail(request, 404, "Folder not found.");
	}
	const creatingFolder = method === "POST" && path === "/api/folders";
	if (creatingFolder || (method === "PATCH" && folderMatch)) {
		if (!user) return fail(request, 401, "Sign in first.");
		const b = await body<{ allParts: Folder["visibility"]; title: string; brand: unknown }>(request);
		if (b.allParts !== undefined && b.allParts !== "public" && b.allParts !== "private") return fail(request, 400, "Privacy is public or private.");
		if (b.brand !== undefined && !isBrandInput(b.brand)) return fail(request, 400, "Invalid branding.");
		const existing = folderMatch ? await ownedFolder(folderMatch[1], user) : null;
		if (folderMatch && !existing) return fail(request, 404, "Folder not found.");
		const title = b.title === undefined ? null : cleanTitle(b.title);
		if (title === "") return fail(request, 400, "Enter a folder name.");
		const brand = b.brand === undefined ? null : brandSetting(b.brand);
		if (existing) {
			// Make all public / Make all private: every part in the project at once.
			if (b.allParts) await env.DB.prepare("UPDATE parts SET visibility = ?, updated_at = ? WHERE folder_id = ? AND owner_id = ? AND deleted_at IS NULL").bind(b.allParts, Date.now(), existing.id, user.id).run();
			const updated = await env.DB.prepare(`
				UPDATE folders SET title = COALESCE(?, title),
				brand_json = CASE WHEN ? THEN ? ELSE brand_json END
				WHERE id = ? AND owner_id = ? RETURNING id, title, visibility, brand_json
			`).bind(title, Number(b.brand !== undefined), brand, existing.id, user.id).first<Folder>();
			return updated ? json(request, folderJson(updated)) : fail(request, 404, "Folder not found.");
		}
		if (!title) return fail(request, 400, "Enter a folder name.");
		const id = randomId();
		const visibility = "private"; // unused column kept for the schema
		await env.DB.prepare("INSERT INTO folders (id, owner_id, title, visibility, brand_json) VALUES (?, ?, ?, ?, ?)").bind(id, user.id, title, visibility, brand).run();
		return json(request, folderJson({ id, title, visibility, brand_json: brand }), 201);
	}

	if (method === "POST" && path === "/api/parts") {
		if (!user) return fail(request, 401, "Sign in first.");
		if (!(await env.UPLOAD_LIMIT.limit({ key: user.id })).success) return fail(request, 429, "Too many uploads. Wait a minute and try again.", { "Retry-After": "60" });
		const folderId = request.headers.get("X-Folder-Id");
		if (folderId !== null && !await ownedFolder(folderId, user)) return fail(request, 404, "Folder not found.");
		const plan = PLANS[user.plan];
		const read = await readUpload(request, user);
		if (read instanceof Response) return read;
		const { bytes, thumbnail } = read;
		let title = "";
		try {
			title = decodeURIComponent(request.headers.get("X-Title") ?? "");
		} catch {
			title = "";
		}
		title = cleanTitle(title) || "Untitled part";
		const visibility = request.headers.get("X-Visibility") === "public" ? "public" : "private";
		const keyHeader = request.headers.get("X-Content-Key") ?? "";
		const contentKey = /^[0-9a-f]{64}$/.test(keyHeader) ? keyHeader : null;
		const id = randomId();
		const now = Date.now();
		const r2Key = `parts/${id}/v1.ppart`;
		const shaHex = await sha256Hex(bytes);
		await env.FILES.put(r2Key, bytes, { httpMetadata: { contentType: "application/octet-stream" } });
		const inserts = [
			env.DB.prepare(
				"INSERT INTO parts (id, owner_id, title, visibility, encrypted, current_version, bytes, created_at, updated_at, expires_at, content_key, folder_id) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)",
			).bind(id, user.id, title, visibility, bytes[1] & 0x10 ? 1 : 0, bytes.length, now, now, user.plan === "free" ? now + 90 * DAY : null, contentKey, folderId),
			env.DB.prepare("INSERT INTO versions (part_id, n, r2_key, bytes, sha256, created_at) VALUES (?, 1, ?, ?, ?, ?)").bind(id, r2Key, bytes.length, shaHex, now),
		];
		if (thumbnail) inserts.push(env.DB.prepare("INSERT INTO part_thumbnails (part_id, jpeg) VALUES (?, ?)").bind(id, thumbnail));
		try {
			await env.DB.batch(inserts);
		} catch (err) {
			await env.FILES.delete(r2Key).catch(() => undefined);
			throw err;
		}
		return json(request, { id, link: shareLink(url.origin, id, now) }, 201);
	}

	if (method === "GET" && path === "/api/parts/lookup") {
		if (!user) return fail(request, 401, "Sign in first.");
		const key = url.searchParams.get("key") ?? "";
		if (!/^[0-9a-f]{64}$/.test(key)) return fail(request, 400, "Bad key.");
		const row = await env.DB.prepare("SELECT id, updated_at FROM parts WHERE owner_id = ? AND content_key = ? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1")
			.bind(user.id, key)
			.first<{ id: string; updated_at: number }>();
		return row ? json(request, { id: row.id, link: shareLink(url.origin, row.id, row.updated_at) }) : fail(request, 404, "Not in your cloud.");
	}

	const vm = /^\/api\/parts\/([0-9A-Za-z]{22})\/versions(?:\/(\d{1,6})\/(restore|keep))?$/.exec(path);
	if (vm) return versionRoute(request, user, vm[1], vm[2] ? Number(vm[2]) : null, vm[3] as "restore" | "keep" | undefined);

	const m = /^\/api\/parts\/([0-9A-Za-z]{22})(?:\/(package|thumbnail))?$/.exec(path);
	if (m) {
		const [, id, asset] = m;
		if (method === "GET") {
			if (asset === "thumbnail") {
				// The owner's, or any public part's (messaging apps fetch it for link previews). Never for
				// encrypted parts. Private and missing parts answer the same "not found".
				const p = await visiblePart(id, user);
				const image = p && !p.encrypted ? await env.DB.prepare("SELECT jpeg FROM part_thumbnails WHERE part_id = ?").bind(id).first<{ jpeg: number[] }>() : null;
				if (!p || !image) return fail(request, 404, "Thumbnail not found.");
				const isPublic = p.owner_id !== user?.id || (await isPubliclyVisible(id));
				return new Response(Uint8Array.from(image.jpeg), {
					headers: baseHeaders(request, { "Content-Type": "image/jpeg", "Cache-Control": isPublic ? "public, max-age=300" : "private, no-store" }),
				});
			}
			if (!(await env.VIEW_LIMIT.limit({ key: clientIp(request) })).success) return fail(request, 429, "Too many requests. Wait a minute and try again.", { "Retry-After": "60" });
			const p = await visiblePart(id, user);
			if (!p) return fail(request, 404, "This part doesn't exist, or it's private.");
			if (!asset) return json(request, partJson(p, user));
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
		if (asset) return fail(request, 405, "Method not allowed.");
		if (!user) return fail(request, 401, "Sign in first.");
		const own = await env.DB.prepare("SELECT * FROM parts WHERE id = ? AND owner_id = ? AND deleted_at IS NULL").bind(id, user.id).first<PartRow>();
		if (!own) return fail(request, 404, "This part doesn't exist, or it's private.");
		if (method === "PATCH") {
			const b = await body<{ visibility: PartRow["visibility"]; title: string; folderId: string | null }>(request);
			if (b.visibility !== undefined && b.visibility !== "public" && b.visibility !== "private") return fail(request, 400, "Visibility is public or private.");
			if (b.folderId != null && (typeof b.folderId !== "string" || !await ownedFolder(b.folderId, user))) return fail(request, 404, "Folder not found.");
			const now = Date.now();
			const updated = await env.DB.prepare(`
				UPDATE parts SET visibility = COALESCE(?, visibility), title = COALESCE(?, title),
				folder_id = CASE WHEN ? THEN ? ELSE folder_id END, updated_at = ?
				WHERE id = ? AND owner_id = ? AND deleted_at IS NULL RETURNING *
			`).bind(b.visibility ?? null, cleanTitle(b.title) || null, Number(b.folderId !== undefined), b.folderId ?? null, now, id, user.id).first<PartRow>();
			return updated ? json(request, partJson(updated, user)) : fail(request, 404, "This part doesn't exist, or it's private.");
		}
		if (method === "PUT") return saveVersion(request, url, own, user);
		if (method === "DELETE") {
			// The link stops working at once; the daily cleanup removes the files after 30 days (plan §4).
			await env.DB.prepare("UPDATE parts SET deleted_at = ? WHERE id = ? AND owner_id = ? AND deleted_at IS NULL").bind(Date.now(), id, user.id).run();
			return json(request, { ok: true });
		}
	}

	return fail(request, 404, "Not found.");
}

/** A package upload (POST /api/parts, PUT /api/parts/:id): the package, an optional thumbnail, and the plan's checks. */
async function readUpload(request: Request, user: User): Promise<{ bytes: Uint8Array; thumbnail: ArrayBuffer | null } | Response> {
	const plan = PLANS[user.plan];
	const declared = Number(request.headers.get("Content-Length") ?? "0");
	const multipart = request.headers.get("Content-Type")?.startsWith("multipart/form-data");
	const overhead = multipart ? MAX_THUMBNAIL_BYTES + 4096 : 0;
	if (declared > plan.maxPart + overhead) return fail(request, 413, `Parts can be up to ${plan.maxPart / 1_000_000} MB on your plan.`);
	let bytes: Uint8Array;
	let thumbnail: ArrayBuffer | null = null;
	if (multipart) {
		const form = await request.formData().catch(() => null);
		const pkg = form?.get("package");
		const image = form?.get("thumbnail");
		if (!(pkg instanceof File)) return fail(request, 400, "The upload is missing its part package.");
		if (pkg.size > plan.maxPart) return fail(request, 413, `Parts can be up to ${plan.maxPart / 1_000_000} MB on your plan.`);
		bytes = new Uint8Array(await pkg.arrayBuffer());
		if (!(bytes[1] & 0x10) && image != null) {
			if (!(image instanceof File) || image.type !== "image/jpeg" || image.size > MAX_THUMBNAIL_BYTES) return fail(request, 400, "The thumbnail must be a small JPEG.");
			thumbnail = await image.arrayBuffer();
			if (!validThumbnail(new Uint8Array(thumbnail))) return fail(request, 400, "The thumbnail must fit within 512 × 512 pixels.");
		}
	} else {
		bytes = new Uint8Array(await request.arrayBuffer());
	}
	const problem = checkPackage(bytes, plan);
	if (problem) return fail(request, problem.status, problem.error);
	if ((await usedBytes(user)) + bytes.length > plan.storage) return fail(request, 413, `That would pass your ${plan.storage / 1_000_000_000} GB of storage.`);
	if (!(await canStore(env.DB, bytes.length))) return fail(request, 507, "Cloud storage is full right now. Try again later.");
	return { bytes, thumbnail };
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", bytes);
	return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/**
 * Save edits under the same link (owner, 2026-12-15): a new version becomes current, older ones are
 * kept as the plan allows. The link, privacy, project and expiry date stay as they are.
 */
async function saveVersion(request: Request, url: URL, part: PartRow, user: User): Promise<Response> {
	if (!(await env.UPLOAD_LIMIT.limit({ key: user.id })).success) return fail(request, 429, "Too many uploads. Wait a minute and try again.", { "Retry-After": "60" });
	const read = await readUpload(request, user);
	if (read instanceof Response) return read;
	const { bytes, thumbnail } = read;
	// Autosave (owner, 2026-12-15): saves from the same editing session update that session's version
	// in place, so the history keeps one version per session. A version kept permanently is never changed.
	const sessionHeader = request.headers.get("X-Save-Session") ?? "";
	const session = /^[0-9A-Za-z-]{8,64}$/.test(sessionHeader) ? sessionHeader : null;
	const current = session
		? await env.DB.prepare("SELECT n, r2_key FROM versions WHERE part_id = ? AND n = ? AND session = ? AND pinned = 0").bind(part.id, part.current_version, session).first<{ n: number; r2_key: string }>()
		: null;
	const last = current ? null : await env.DB.prepare("SELECT COALESCE(MAX(n), 0) AS n FROM versions WHERE part_id = ?").bind(part.id).first<{ n: number }>();
	const n = current ? current.n : (last?.n ?? 0) + 1;
	const now = Date.now();
	const r2Key = current ? current.r2_key : `parts/${part.id}/v${n}.ppart`;
	const encrypted = bytes[1] & 0x10 ? 1 : 0;
	const keyHeader = request.headers.get("X-Content-Key") ?? "";
	const contentKey = /^[0-9a-f]{64}$/.test(keyHeader) ? keyHeader : null;
	await env.FILES.put(r2Key, bytes, { httpMetadata: { contentType: "application/octet-stream" } });
	const sha = await sha256Hex(bytes);
	const writes = [
		current
			? env.DB.prepare("UPDATE versions SET bytes = ?, sha256 = ?, created_at = ? WHERE part_id = ? AND n = ?").bind(bytes.length, sha, now, part.id, n)
			: env.DB.prepare("INSERT INTO versions (part_id, n, r2_key, bytes, sha256, created_at, session) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(part.id, n, r2Key, bytes.length, sha, now, session),
		env.DB.prepare("UPDATE parts SET current_version = ?, bytes = ?, encrypted = ?, content_key = COALESCE(?, content_key), updated_at = ? WHERE id = ? AND owner_id = ?")
			.bind(n, bytes.length, encrypted, contentKey, now, part.id, user.id),
	];
	// The thumbnail follows the saved version; an encrypted part never keeps one.
	if (thumbnail) writes.push(env.DB.prepare("INSERT INTO part_thumbnails (part_id, jpeg) VALUES (?, ?) ON CONFLICT(part_id) DO UPDATE SET jpeg = excluded.jpeg").bind(part.id, thumbnail));
	else if (encrypted) writes.push(env.DB.prepare("DELETE FROM part_thumbnails WHERE part_id = ?").bind(part.id));
	try {
		await env.DB.batch(writes);
	} catch (err) {
		if (!current) await env.FILES.delete(r2Key).catch(() => undefined);
		throw err;
	}
	if (!current) await pruneVersions(env.DB, env.FILES, part.id, PLANS[user.plan].versions);
	return json(request, { id: part.id, version: n, link: shareLink(url.origin, part.id, now) });
}

/**
 * GET /api/parts/:id/versions: the owner's saved versions, newest first.
 * POST /api/parts/:id/versions/:n/restore: make an older version current again (same link).
 * POST /api/parts/:id/versions/:n/keep {keep}: Pro: keep a version permanently, or stop.
 */
async function versionRoute(request: Request, user: User | null, id: string, n: number | null, action: "restore" | "keep" | undefined): Promise<Response> {
	if (!user) return fail(request, 401, "Sign in first.");
	const part = await env.DB.prepare("SELECT * FROM parts WHERE id = ? AND owner_id = ? AND deleted_at IS NULL").bind(id, user.id).first<PartRow>();
	if (!part) return fail(request, 404, "This part doesn't exist, or it's private.");
	const plan = PLANS[user.plan];
	if (request.method === "GET" && n === null) {
		const { results } = await env.DB.prepare("SELECT n, bytes, pinned, created_at FROM versions WHERE part_id = ? ORDER BY n DESC").bind(id).all<{ n: number; bytes: number; pinned: number; created_at: number }>();
		return json(request, {
			current: part.current_version,
			keeps: plan.versions,
			versions: results.map((v) => ({ n: v.n, bytes: v.bytes, kept: !!v.pinned, createdAt: v.created_at, current: v.n === part.current_version })),
		});
	}
	if (request.method !== "POST" || n === null || !action) return fail(request, 405, "Method not allowed.");
	const version = await env.DB.prepare("SELECT n, bytes FROM versions WHERE part_id = ? AND n = ?").bind(id, n).first<{ n: number; bytes: number }>();
	if (!version) return fail(request, 404, "That version isn't kept any more.");
	if (action === "restore") {
		const now = Date.now();
		await env.DB.prepare("UPDATE parts SET current_version = ?, bytes = ?, updated_at = ? WHERE id = ? AND owner_id = ?").bind(n, version.bytes, now, id, user.id).run();
		return json(request, { id, version: n, link: shareLink(new URL(request.url).origin, id, now) });
	}
	if (user.plan !== "pro") return fail(request, 403, "Keeping versions permanently is part of Pro.");
	const { keep } = await body<{ keep: boolean }>(request);
	await env.DB.prepare("UPDATE versions SET pinned = ? WHERE part_id = ? AND n = ?").bind(keep ? 1 : 0, id, n).run();
	if (!keep) await pruneVersions(env.DB, env.FILES, id, plan.versions);
	return json(request, { ok: true });
}

/**
 * A part's link with a version tag from its last change (owner, 2026-12-15). Messaging apps cache a link's
 * preview by its exact text, so a rename, a privacy change or a new file gives a new link and a fresh
 * preview. The tag is ignored when the link opens; links without it keep working.
 */
export function shareLink(origin: string, id: string, updatedAt: number): string {
	return `${origin}/p/${id}?v=${Math.floor(updatedAt / 1000).toString(36)}`;
}

/**
 * A part's share link, /p/<id> (owner, 2026-12-15). Pages serves the viewer page; this only adds
 * link-preview tags so WhatsApp, Slack and other apps show the part's name and thumbnail. Only a
 * part anyone may open gets its own details; anything else gets a generic preview, so nothing
 * private leaks. The page keeps Pages' headers (no-transform: no analytics on the viewer).
 */
async function partPage(request: Request, url: URL): Promise<Response> {
	// A subrequest to the same address goes to the origin: Pages, which serves the viewer.
	const page = await fetch(request);
	if (!page.ok || !(page.headers.get("Content-Type") ?? "").includes("text/html")) return page;
	const id = /^\/p\/([0-9A-Za-z]{22})\/?$/.exec(url.pathname)?.[1];
	const part = id ? await visiblePart(id, null) : null;
	const hasThumb = part && !part.encrypted ? await env.DB.prepare("SELECT 1 FROM part_thumbnails WHERE part_id = ?").bind(part.id).first() : null;
	// "Project - Part" for a part in a project, else the part's name (owner, 2026-12-15).
	const title = part ? (part.folder_title ? `${part.folder_title} - ${part.title}` : part.title) : "";
	return withPreviewTags(page, previewTags(url, part ? { id: part.id, title, thumbnail: !!hasThumb } : null));
}

export interface PreviewPart {
	id: string;
	title: string;
	thumbnail: boolean;
}

const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Open Graph and Twitter card tags for a part link (generic when the part isn't public). */
export function previewTags(url: URL, part: PreviewPart | null): { pageTitle: string; tags: string } {
	const title = part ? part.title : "Portable Parts";
	const description = part
		? "3D part shared with Portable Parts. Open it in any browser to view and measure the model and its prints."
		: "Open 3D parts and their prints in any browser with Portable Parts.";
	const meta: [string, string, string][] = [
		["property", "og:type", "website"],
		["property", "og:site_name", "Portable Parts"],
		["property", "og:title", title],
		["property", "og:description", description],
		["property", "og:url", url.origin + url.pathname],
	];
	if (part?.thumbnail) {
		const image = `${url.origin}/api/parts/${part.id}/thumbnail`;
		meta.push(["property", "og:image", image], ["property", "og:image:type", "image/jpeg"], ["property", "og:image:alt", `Preview of ${part.title}`], ["name", "twitter:image", image]);
	}
	meta.push(["name", "twitter:card", "summary"], ["name", "twitter:title", title], ["name", "twitter:description", description]);
	return { pageTitle: part ? `${part.title} · Portable Parts` : "Portable Parts", tags: meta.map(([k, n, v]) => `<meta ${k}="${n}" content="${attr(v)}">`).join("") };
}

export function withPreviewTags(page: Response, preview: { pageTitle: string; tags: string }): Response {
	return new HTMLRewriter()
		.on("title", { element: (el) => void el.setInnerContent(preview.pageTitle) })
		.on("head", { element: (el) => void el.append(preview.tags, { html: true }) })
		.transform(page);
}

export default {
	async scheduled(): Promise<void> {
		// Remove deleted and expired parts' files first, so the storage check measures what's left.
		console.log("purge", await purgeParts(env.DB, env.FILES));
		console.log("orphans", await sweepOrphans(env.DB, env.FILES));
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
