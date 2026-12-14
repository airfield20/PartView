import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import schema from "../migrations/0001_init.sql?raw";
import { randomId } from "../src/auth.ts";

const ORIGIN = "https://cloud-staging.portable.parts";
const fetchW = (path: string, init: RequestInit = {}) => exports.default.fetch(new Request(ORIGIN + path, { redirect: "manual", ...init }));
const post = (path: string, fields: Record<string, string>, cookie = "") =>
	fetchW(path, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: ORIGIN, ...(cookie ? { Cookie: cookie } : {}) },
		body: new URLSearchParams(fields).toString(),
	});
const cookieOf = (r: Response) => (r.headers.get("Set-Cookie") ?? "").split(";")[0];

beforeAll(async () => {
	// Comments first (one holds a semicolon), then one statement per semicolon.
	const statements = schema
		.replace(/--.*$/gm, "")
		.split(";")
		.map((s) => s.trim())
		.filter(Boolean);
	await env.DB.batch(statements.map((s) => env.DB.prepare(s)));
});

describe("sign-in", () => {
	it("sends visitors without a session to the sign-in page", async () => {
		const r = await fetchW("/");
		expect(r.status).toBe(303);
		expect(r.headers.get("Location")).toBe("/login");
		const page = await fetchW("/login");
		expect(page.status).toBe(200);
		expect(page.headers.get("X-Robots-Tag")).toContain("noindex");
		expect(page.headers.get("Content-Security-Policy")).toContain("script-src 'self'");
		expect(await page.text()).toContain("Sign in");
	});

	it("refuses sign-up without the right code", async () => {
		const r = await post("/auth/signup", { username: "ana", password: "password123", code: "nope" });
		expect(r.status).toBe(403);
	});

	it("signs up, lands on My parts, signs out and signs in again", async () => {
		const up = await post("/auth/signup", { username: "ana", password: "password123", code: env.SIGNUP_CODE });
		expect(up.status).toBe(303);
		const cookie = cookieOf(up);
		expect(cookie).toMatch(/^pp_session=[0-9a-f]{64}$/);
		expect(up.headers.get("Set-Cookie")).toContain("HttpOnly");

		const home = await fetchW("/", { headers: { Cookie: cookie } });
		expect(home.status).toBe(200);
		const text = await home.text();
		expect(text).toContain("My parts");
		expect(text).toContain("No parts yet");

		const row = await env.DB.prepare("SELECT pass_hash, pass_salt FROM users WHERE username = 'ana'").first<{ pass_hash: string; pass_salt: string }>();
		expect(row!.pass_hash).toMatch(/^[0-9a-f]{64}$/);
		expect(row!.pass_hash).not.toContain("password123");

		const out = await post("/auth/logout", {}, cookie);
		expect(out.headers.get("Location")).toBe("/login");
		expect((await fetchW("/", { headers: { Cookie: cookie } })).status).toBe(303);

		expect((await post("/auth/login", { username: "ana", password: "wrong-password" })).status).toBe(401);
		const back = await post("/auth/login", { username: "ANA", password: "password123" });
		expect(back.status).toBe(303);
		expect(cookieOf(back)).toMatch(/^pp_session=/);
	});

	it("rejects a duplicate username and form posts from other sites", async () => {
		expect((await post("/auth/signup", { username: "ana", password: "password123", code: env.SIGNUP_CODE })).status).toBe(409);
		const r = await fetchW("/auth/login", { method: "POST", headers: { Origin: "https://evil.example", "Content-Type": "application/x-www-form-urlencoded" }, body: "username=ana&password=password123" });
		expect(r.status).toBe(403);
	});
});

describe("rate limits", () => {
	it("slows down repeated sign-in attempts from one IP", async () => {
		const attempt = () =>
			fetchW("/auth/login", {
				method: "POST",
				headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: ORIGIN, "CF-Connecting-IP": "203.0.113.9" },
				body: "username=nobody&password=wrong-password",
			});
		const statuses: number[] = [];
		for (let i = 0; i < 12; i++) statuses.push((await attempt()).status);
		expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
		expect(statuses.at(-1)).toBe(429);
	});
});

describe("My parts", () => {
	it("lists the owner's parts, switches access, deletes, and keeps private parts private", async () => {
		const owner = cookieOf(await post("/auth/signup", { username: "owner1", password: "password123", code: env.SIGNUP_CODE }));
		const other = cookieOf(await post("/auth/signup", { username: "other1", password: "password123", code: env.SIGNUP_CODE }));
		const ownerId = (await env.DB.prepare("SELECT id FROM users WHERE username = 'owner1'").first<{ id: string }>())!.id;
		const id = randomId();
		const now = Date.now();
		await env.DB.prepare("INSERT INTO parts (id, owner_id, title, visibility, bytes, created_at, updated_at, expires_at) VALUES (?, ?, ?, 'private', 48312, ?, ?, ?)")
			.bind(id, ownerId, "Flange <rev B>", now, now, now + 90 * 86_400_000)
			.run();

		const list = await (await fetchW("/", { headers: { Cookie: owner } })).text();
		expect(list).toContain("Flange &lt;rev B&gt;");
		expect(list).toContain("47 KB");
		expect(list).toContain(`/p/${id}`);
		expect(await (await fetchW("/", { headers: { Cookie: other } })).text()).not.toContain(id);

		// Part pages never carry analytics; the service pages may.
		const view = await fetchW(`/p/${id}`, { headers: { Cookie: owner } });
		expect(view.headers.get("Cache-Control")).toContain("no-transform");
		expect(view.headers.get("Content-Security-Policy")).not.toContain("cloudflareinsights");
		const service = await fetchW("/", { headers: { Cookie: owner } });
		expect(service.headers.get("Cache-Control")).not.toContain("no-transform");
		expect(service.headers.get("Content-Security-Policy")).toContain("static.cloudflareinsights.com");

		// Private: only the owner opens the link.
		expect(view.status).toBe(200);
		expect((await fetchW(`/p/${id}`, { headers: { Cookie: other } })).status).toBe(404);
		expect((await fetchW(`/p/${id}`)).status).toBe(404);

		// Someone else can't change it.
		await post(`/parts/${id}/visibility`, { visibility: "public" }, other);
		expect((await fetchW(`/p/${id}`)).status).toBe(404);

		// The owner makes it public: anyone opens it.
		await post(`/parts/${id}/visibility`, { visibility: "public" }, owner);
		expect((await fetchW(`/p/${id}`)).status).toBe(200);

		// Deleted: the link stops working straight away.
		const del = await post(`/parts/${id}/delete`, {}, owner);
		expect(del.headers.get("Location")).toBe("/?done=deleted");
		expect((await fetchW(`/p/${id}`)).status).toBe(404);
		expect(await (await fetchW("/", { headers: { Cookie: owner } })).text()).not.toContain(`/p/${id}`);
	});
});
