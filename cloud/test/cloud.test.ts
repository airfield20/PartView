import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import m1 from "../migrations/0001_init.sql?raw";
import m2 from "../migrations/0002_meta.sql?raw";
import m3 from "../migrations/0003_content_key.sql?raw";

const ORIGIN = "https://cloud.portable.parts";
const STAGING = "https://cloud-staging.portable.parts";
const APP = "https://portable.parts";
const call = (path: string, init: RequestInit & { cookie?: string; origin?: string | null } = {}, host = ORIGIN) => {
	const headers = new Headers(init.headers);
	if (init.cookie) headers.set("Cookie", init.cookie);
	const origin = init.origin === undefined ? ORIGIN : init.origin;
	if (origin) headers.set("Origin", origin);
	return exports.default.fetch(new Request(host + path, { ...init, headers }));
};
const post = (path: string, data: unknown, cookie = "", origin?: string | null) =>
	call(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data), cookie, origin });
const cookieOf = (r: Response) => (r.headers.get("Set-Cookie") ?? "").split(";")[0];
const signup = async (username: string) => cookieOf(await post("/api/auth/signup", { username, password: "password123", code: env.SIGNUP_CODE }));

/** A minimal valid package header (format 1, Brotli) plus payload bytes. */
const fakePackage = (size: number, flags = 0x01) => {
	const b = new Uint8Array(size);
	b[0] = 1;
	b[1] = flags;
	return b;
};
const upload = (cookie: string, bytes: Uint8Array, headers: Record<string, string> = {}, origin: string = ORIGIN) =>
	call("/api/parts", { method: "POST", body: bytes, cookie, origin, headers: { "Content-Type": "application/octet-stream", "X-Title": encodeURIComponent("Flange <rev B>"), ...headers } });

beforeAll(async () => {
	for (const sql of [m1, m2, m3]) {
		const statements = sql.replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean);
		await env.DB.batch(statements.map((s) => env.DB.prepare(s)));
	}
});

describe("sign-in", () => {
	it("reports signed out, refuses a wrong code, signs up and in, and signs out", async () => {
		const me = await call("/api/me");
		expect(me.status).toBe(401);
		expect(me.headers.get("X-Robots-Tag")).toContain("noindex");
		expect((await post("/api/auth/signup", { username: "ana", password: "password123", code: "nope" })).status).toBe(403);

		const up = await post("/api/auth/signup", { username: "ana", password: "password123", code: env.SIGNUP_CODE });
		expect(up.status).toBe(200);
		const cookie = cookieOf(up);
		expect(cookie).toMatch(/^pp_session=[0-9a-f]{64}$/);
		expect(up.headers.get("Set-Cookie")).toContain("HttpOnly");
		const info = (await (await call("/api/me", { cookie })).json()) as { username: string; plan: string; limit: number };
		expect(info).toMatchObject({ username: "ana", plan: "free", limit: 1_000_000_000 });

		await post("/api/auth/logout", {}, cookie);
		expect((await call("/api/me", { cookie })).status).toBe(401);
		expect((await post("/api/auth/login", { username: "ana", password: "wrong-password" })).status).toBe(401);
		expect(cookieOf(await post("/api/auth/login", { username: "ANA", password: "password123" }))).toMatch(/^pp_session=/);
		expect((await post("/api/auth/signup", { username: "ana", password: "password123", code: env.SIGNUP_CODE })).status).toBe(409);
	});

	it("refuses changes from other sites and answers CORS only for our own", async () => {
		expect((await post("/api/auth/login", { username: "ana", password: "password123" }, "", "https://evil.example")).status).toBe(403);
		expect((await post("/api/auth/login", { username: "ana", password: "password123" }, "", null)).status).toBe(403);
		const fromApp = await call("/api/me", { origin: APP });
		expect(fromApp.headers.get("Access-Control-Allow-Origin")).toBe(APP);
		expect(fromApp.headers.get("Access-Control-Allow-Credentials")).toBe("true");
		const fromElsewhere = await call("/api/me", { origin: "https://evil.example" });
		expect(fromElsewhere.headers.get("Access-Control-Allow-Origin")).toBeNull();
	});

	it("slows down repeated sign-in attempts from one IP", async () => {
		const statuses: number[] = [];
		for (let i = 0; i < 12; i++) {
			statuses.push((await call("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.9" }, body: '{"username":"x","password":"y"}' })).status);
		}
		expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
		expect(statuses.at(-1)).toBe(429);
	});
});

describe("parts", () => {
	it("uploads package bytes, lists them, finds them by content, serves them to the right people", async () => {
		const owner = await signup("owner1");
		const other = await signup("other1");
		const key = "a".repeat(64);
		const res = await upload(owner, fakePackage(48_312), { "X-Visibility": "private", "X-Content-Key": key }, APP);
		expect(res.status).toBe(201);
		expect(res.headers.get("Access-Control-Allow-Origin")).toBe(APP);
		const { id, link } = (await res.json()) as { id: string; link: string };
		expect(id).toMatch(/^[0-9A-Za-z]{22}$/);
		expect(link).toBe(`${ORIGIN}/p/${id}`);

		const list = (await (await call("/api/parts", { cookie: owner })).json()) as { parts: { id: string; title: string; visibility: string; expiresAt: number }[]; used: number };
		expect(list.parts).toHaveLength(1);
		expect(list.parts[0]).toMatchObject({ id, title: "Flange <rev B>", visibility: "private" });
		expect(list.parts[0].expiresAt - Date.now()).toBeGreaterThan(89 * 86_400_000);
		expect(list.used).toBe(48_312);
		expect(((await (await call("/api/parts", { cookie: other })).json()) as { parts: unknown[] }).parts).toHaveLength(0);

		expect(((await (await call(`/api/parts/lookup?key=${key}`, { cookie: owner })).json()) as { id: string }).id).toBe(id);
		expect((await call(`/api/parts/lookup?key=${key}`, { cookie: other })).status).toBe(404);

		// The stored object is the package bytes, served as data with no-transform (no analytics on parts).
		const stored = await env.FILES.get(`parts/${id}/v1.ppart`);
		expect(stored!.httpMetadata!.contentType).toBe("application/octet-stream");
		const pkg = await call(`/api/parts/${id}/package`, { cookie: owner });
		expect(pkg.status).toBe(200);
		expect(pkg.headers.get("Content-Type")).toBe("application/octet-stream");
		expect(pkg.headers.get("Cache-Control")).toContain("no-transform");
		expect(new Uint8Array(await pkg.arrayBuffer()).length).toBe(48_312);
		const legacy = await call(`/api/parts/${id}/package`, { cookie: owner, origin: STAGING }, STAGING);
		expect(legacy.status).toBe(200);
		expect(legacy.headers.get("Access-Control-Allow-Origin")).toBe(STAGING);
		expect(new Uint8Array(await legacy.arrayBuffer()).length).toBe(48_312);

		// Private: only the owner.
		expect((await call(`/api/parts/${id}/package`, { cookie: other })).status).toBe(404);
		expect((await call(`/api/parts/${id}/package`)).status).toBe(404);
		expect((await call(`/api/parts/${id}`, { cookie: other, method: "PATCH", headers: { "Content-Type": "application/json" }, body: '{"visibility":"public"}' })).status).toBe(404);

		// Public: anyone.
		const pub = await call(`/api/parts/${id}`, { cookie: owner, method: "PATCH", headers: { "Content-Type": "application/json" }, body: '{"visibility":"public"}' });
		expect(((await pub.json()) as { visibility: string }).visibility).toBe("public");
		expect((await call(`/api/parts/${id}/package`)).status).toBe(200);
		expect(((await (await call(`/api/parts/${id}`)).json()) as { mine: boolean; title: string })).toMatchObject({ mine: false, title: "Flange <rev B>" });

		// Deleted: gone at once.
		expect((await call(`/api/parts/${id}`, { cookie: owner, method: "DELETE" })).status).toBe(200);
		expect((await call(`/api/parts/${id}/package`)).status).toBe(404);
	});

	it("refuses things that aren't packages, oversized parts, and uploads past the storage limit", async () => {
		const c = await signup("limits1");
		expect((await upload(c, new TextEncoder().encode("<html><script>alert(1)</script></html>"))).status).toBe(400);
		expect((await upload(c, fakePackage(1000, 0x07))).status).toBe(400);
		expect((await upload(c, fakePackage(50_000_001))).status).toBe(413);
		expect((await call("/api/parts", { method: "POST", body: fakePackage(100) })).status).toBe(401);
		// Pretend 999.99 MB is already stored: the next upload would pass the free 1 GB.
		await env.DB.prepare("INSERT INTO parts (id, owner_id, title, bytes, created_at, updated_at) SELECT 'Fill000000000000000000', id, 'fill', 999990000, 0, 0 FROM users WHERE username = 'limits1'").run();
		const over = await upload(c, fakePackage(20_000));
		expect(over.status).toBe(413);
		expect(((await over.json()) as { error: string }).error).toContain("1 GB");
	});

	it("hides expired free files", async () => {
		const c = await signup("expiry1");
		const { id } = (await (await upload(c, fakePackage(500), { "X-Visibility": "public" })).json()) as { id: string };
		await env.DB.prepare("UPDATE parts SET expires_at = ? WHERE id = ?").bind(Date.now() - 1000, id).run();
		expect((await call(`/api/parts/${id}/package`)).status).toBe(404);
	});
});
