/**
 * Portable Parts Cloud Worker (plan/Portable Parts Cloud - Plan.md).
 *
 *   GET  /                         My parts (signed in), else → /login
 *   GET  /login, /signup           sign-in and account pages
 *   POST /auth/login, /auth/signup, /auth/logout
 *   POST /parts/:id/visibility     make a part public or private (owner)
 *   POST /parts/:id/delete         delete a part (owner): its link stops working at once
 *   GET  /p/:id                    a part's link (viewer arrives in Phase 2)
 *   GET  /static/app.css, /static/app.js
 */
import { env } from "cloudflare:workers";
import {
	MIN_PASSWORD,
	USERNAME_RE,
	checkPassword,
	createUser,
	currentUser,
	endSession,
	sameHex,
	sha256,
	startSession,
	type User,
} from "./auth.ts";
import { dailyStorageCheck } from "./storage.ts";
import { ownerMailer } from "./mail.ts";
import { APP_CSS, APP_JS, loginPage, myPartsPage, notFoundPage, partPlaceholder, type PartRow } from "./pages.ts";

/**
 * Analytics (owner, 2026-12-14): Cloudflare Web Analytics may run on the cloud service's own pages
 * (sign-in, My parts), never on anything that shows a part. Part pages get "no-transform", which
 * stops Cloudflare injecting the script, and a policy that wouldn't let it run anyway.
 */
const CSP_VIEWER =
	"default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self' https://portable.parts data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
const CSP_SERVICE =
	"default-src 'none'; style-src 'self'; script-src 'self' https://static.cloudflareinsights.com; connect-src 'self' https://cloudflareinsights.com; img-src 'self' https://portable.parts data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

function secure(headers: Headers, kind: "service" | "viewer" = "service"): Headers {
	headers.set("Content-Security-Policy", kind === "viewer" ? CSP_VIEWER : CSP_SERVICE);
	headers.set("X-Robots-Tag", "noindex, nofollow");
	// same-origin: other sites get no referrer, and our own form posts keep a real Origin header
	// (no-referrer makes browsers send "Origin: null", which the same-site check rightly refuses).
	headers.set("Referrer-Policy", "same-origin");
	headers.set("X-Content-Type-Options", "nosniff");
	headers.set("X-Frame-Options", "DENY");
	return headers;
}

function html(body: string, status = 200, extra: Record<string, string> = {}): Response {
	const headers = new Headers({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...extra });
	return new Response(body, { status, headers: secure(headers) });
}

/** A page that shows a part: no analytics, ever. */
function viewerHtml(body: string, status = 200): Response {
	const headers = new Headers({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store, no-transform" });
	return new Response(body, { status, headers: secure(headers, "viewer") });
}

function redirect(to: string, extra: Record<string, string> = {}): Response {
	return new Response(null, { status: 303, headers: secure(new Headers({ Location: to, "Cache-Control": "no-store", ...extra })) });
}

function asset(body: string, type: string): Response {
	return new Response(body, { headers: secure(new Headers({ "Content-Type": type, "Cache-Control": "public, max-age=300" })) });
}

/** Form posts must come from this site (SameSite=Lax cookies already stop most cross-site posts). */
function sameOrigin(request: Request, url: URL): boolean {
	const origin = request.headers.get("Origin");
	return origin === null || origin === url.origin;
}

async function form(request: Request): Promise<URLSearchParams> {
	const type = request.headers.get("Content-Type") ?? "";
	if (type.startsWith("application/x-www-form-urlencoded")) return new URLSearchParams(await request.text());
	if (type.startsWith("multipart/form-data")) {
		const out = new URLSearchParams();
		for (const [k, v] of await request.formData()) if (typeof v === "string") out.set(k, v);
		return out;
	}
	return new URLSearchParams();
}

/** The visitor's IP as Cloudflare saw it (the key for per-IP rate limits). */
function clientIp(request: Request): string {
	return request.headers.get("CF-Connecting-IP") ?? "unknown";
}

function tooMany(): Response {
	return html(notFoundPage(null, "Too many requests from your connection. Wait a minute and try again.", "Slow down"), 429, { "Retry-After": "60" });
}

async function myParts(user: User): Promise<PartRow[]> {
	const { results } = await env.DB.prepare(
		"SELECT id, title, visibility, encrypted, bytes, updated_at, expires_at FROM parts WHERE owner_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC",
	)
		.bind(user.id)
		.all<PartRow>();
	return results;
}

async function handle(request: Request): Promise<Response> {
	const url = new URL(request.url);
	const path = url.pathname;
	const method = request.method;

	if (method === "GET" && path === "/static/app.css") return asset(APP_CSS, "text/css; charset=utf-8");
	if (method === "GET" && path === "/static/app.js") return asset(APP_JS, "text/javascript; charset=utf-8");
	if (method === "GET" && path === "/robots.txt") return asset("User-agent: *\nDisallow: /\n", "text/plain; charset=utf-8");

	if (method === "POST" && !sameOrigin(request, url)) return new Response("Forbidden", { status: 403 });
	if (method === "POST" && (path === "/auth/login" || path === "/auth/signup")) {
		if (!(await env.AUTH_LIMIT.limit({ key: clientIp(request) })).success) return tooMany();
	}
	if (method === "GET" && path.startsWith("/p/")) {
		if (!(await env.VIEW_LIMIT.limit({ key: clientIp(request) })).success) return tooMany();
	}

	const user = await currentUser(request, env.DB);

	if (method === "GET" && path === "/") {
		if (!user) return redirect("/login");
		const flash = url.searchParams.get("done") === "deleted" ? "Part deleted." : undefined;
		return html(myPartsPage(user, await myParts(user), url.origin, flash));
	}

	if (method === "GET" && (path === "/login" || path === "/signup")) {
		if (user) return redirect("/");
		return html(loginPage({ mode: path === "/signup" ? "signup" : "signin" }));
	}

	if (method === "POST" && path === "/auth/login") {
		const f = await form(request);
		const username = (f.get("username") ?? "").trim();
		const found = await checkPassword(env.DB, username, f.get("password") ?? "");
		if (!found) return html(loginPage({ mode: "signin", username, error: "That username and password don't match." }), 401);
		return redirect("/", { "Set-Cookie": await startSession(env.DB, found.id) });
	}

	if (method === "POST" && path === "/auth/signup") {
		const f = await form(request);
		const username = (f.get("username") ?? "").trim();
		const password = f.get("password") ?? "";
		const fail = (error: string, status = 400) => html(loginPage({ mode: "signup", username, error }), status);
		const code = env.SIGNUP_CODE ?? "";
		if (!code || !sameHex(await sha256(f.get("code") ?? ""), await sha256(code))) return fail("That sign-up code isn't right.", 403);
		if (!USERNAME_RE.test(username)) return fail("Usernames are 3 to 32 letters, digits, dashes or underscores.");
		if (password.length < MIN_PASSWORD || password.length > 200) return fail(`Passwords need at least ${MIN_PASSWORD} characters.`);
		const taken = await env.DB.prepare("SELECT 1 FROM users WHERE username = ?").bind(username).first();
		if (taken) return fail("That username is taken.", 409);
		const created = await createUser(env.DB, username, password);
		return redirect("/", { "Set-Cookie": await startSession(env.DB, created.id) });
	}

	if (method === "POST" && path === "/auth/logout") {
		return redirect("/login", { "Set-Cookie": await endSession(request, env.DB) });
	}

	const partAction = /^\/parts\/([0-9A-Za-z]{22})\/(visibility|delete)$/.exec(path);
	if (method === "POST" && partAction) {
		if (!user) return redirect("/login");
		const [, id, action] = partAction;
		if (action === "visibility") {
			const to = (await form(request)).get("visibility");
			if (to !== "public" && to !== "private") return new Response("Bad request", { status: 400 });
			await env.DB.prepare("UPDATE parts SET visibility = ?, updated_at = ? WHERE id = ? AND owner_id = ? AND deleted_at IS NULL")
				.bind(to, Date.now(), id, user.id)
				.run();
			return redirect("/");
		}
		// Deleted at once (the link stops working); its files are removed after 30 days (plan §4).
		await env.DB.prepare("UPDATE parts SET deleted_at = ? WHERE id = ? AND owner_id = ? AND deleted_at IS NULL").bind(Date.now(), id, user.id).run();
		return redirect("/?done=deleted");
	}

	const part = /^\/p\/([0-9A-Za-z]{22})$/.exec(path);
	if (method === "GET" && part) {
		const row = await env.DB.prepare("SELECT title, visibility, owner_id FROM parts WHERE id = ? AND deleted_at IS NULL")
			.bind(part[1])
			.first<{ title: string; visibility: string; owner_id: string }>();
		// A private part looks the same as a missing one to anyone but its owner.
		if (!row || (row.visibility !== "public" && row.owner_id !== user?.id)) return viewerHtml(notFoundPage(user, "This part doesn't exist, or it's private."), 404);
		return viewerHtml(partPlaceholder(user, row.title));
	}

	return html(notFoundPage(user), 404);
}

/** The owner's alert address; the send-email binding can only reach this one verified address. */
const OWNER_EMAIL = "asquaredfc@gmail.com";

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
			return new Response("Something went wrong.", { status: 500 });
		}
	},
} satisfies ExportedHandler;
