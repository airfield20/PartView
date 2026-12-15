import { env, exports } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { previewTags } from "../src/index.ts";
import { purgeParts, DAY } from "../src/versions.ts";
import m1 from "../migrations/0001_init.sql?raw";
import m2 from "../migrations/0002_meta.sql?raw";
import m3 from "../migrations/0003_content_key.sql?raw";
import m4 from "../migrations/0004_folders.sql?raw";
import m5 from "../migrations/0005_part_thumbnails.sql?raw";
import m6 from "../migrations/0006_branding.sql?raw";
import m7 from "../migrations/0007_version_session.sql?raw";

const ORIGIN = "https://cloud.portable.parts";
const STAGING = "https://cloud-staging.portable.parts";
const APP = "https://portable.parts";
const call = (path: string, init: RequestInit & { cookie?: string; origin?: string | null } = {}) => {
	const headers = new Headers(init.headers);
	if (init.cookie) headers.set("Cookie", init.cookie);
	const origin = init.origin === undefined ? ORIGIN : init.origin;
	if (origin) headers.set("Origin", origin);
	return exports.default.fetch(new Request(ORIGIN + path, { ...init, headers }));
};
const post = (path: string, data: unknown, cookie = "", origin?: string | null) =>
	call(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data), cookie, origin });
const cookieOf = (r: Response) => (r.headers.get("Set-Cookie") ?? "").split(";")[0];
const signup = async (username: string) => cookieOf(await call("/api/auth/signup", {
	method: "POST",
	headers: { "Content-Type": "application/json", "CF-Connecting-IP": username },
	body: JSON.stringify({ username, password: "password123", code: env.SIGNUP_CODE }),
}));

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
	for (const sql of [m1, m2, m3, m4, m5, m6, m7]) {
		const statements = sql.replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean);
		await env.DB.batch(statements.map((s) => env.DB.prepare(s)));
	}
});

describe("project folders", () => {
	const patch = (path: string, data: unknown, cookie: string) =>
		call(path, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data), cookie });

	it("keeps project folders owner-only; each part's own privacy decides, and Make all sets every part", async () => {
		const owner = await signup("folderowner");
		const other = await signup("folderother");
		const created = await post("/api/folders", { title: "  Gearbox  " }, owner);
		expect(created.status).toBe(201);
		const folder = await created.json<{ id: string; title: string }>();
		expect(folder).toMatchObject({ title: "Gearbox" });
		expect(folder).not.toHaveProperty("visibility");
		const folderPath = `/api/folders/${folder.id}`;
		const part = await (await upload(owner, fakePackage(500), { "X-Visibility": "public" })).json<{ id: string }>();
		const partPath = `/api/parts/${part.id}`;
		expect((await patch(folderPath, { title: "Mine" }, other)).status).toBe(404);
		expect((await patch(folderPath, { allParts: "private" }, other)).status).toBe(404);
		expect((await upload(other, fakePackage(500), { "X-Folder-Id": folder.id })).status).toBe(404);
		const otherPart = await (await upload(other, fakePackage(500))).json<{ id: string }>();
		expect((await patch(`/api/parts/${otherPart.id}`, { folderId: folder.id }, other)).status).toBe(404);

		// A public part stays public inside a project: the project has no privacy of its own.
		const moved = await patch(partPath, { title: "Drive gear", folderId: folder.id }, owner);
		expect(await moved.json()).toMatchObject({ title: "Drive gear", visibility: "public", folderId: folder.id });
		expect((await call(partPath + "/package")).status).toBe(200);
		const visible = await call(partPath, { cookie: other });
		expect(visible.status).toBe(200);
		expect(await visible.json()).not.toHaveProperty("folderId");
		expect(await (await call("/api/parts", { cookie: owner })).json()).toMatchObject({ folders: [folder] });
		expect(await (await call("/api/parts", { cookie: other })).json()).toMatchObject({ folders: [] });

		// Make all private / Make all public change every part in the project, and only those.
		const nested = await (await upload(owner, fakePackage(600), { "X-Folder-Id": folder.id, "X-Visibility": "public" })).json<{ id: string }>();
		const loose = await (await upload(owner, fakePackage(700), { "X-Visibility": "public" })).json<{ id: string }>();
		expect((await patch(folderPath, { allParts: "sideways" }, owner)).status).toBe(400);
		expect((await patch(folderPath, { allParts: "private" }, owner)).status).toBe(200);
		expect((await call(partPath + "/package")).status).toBe(404);
		expect((await call(`/api/parts/${nested.id}/package`)).status).toBe(404);
		expect((await call(`/api/parts/${loose.id}/package`)).status).toBe(200);
		await patch(folderPath, { allParts: "public" }, owner);
		expect((await call(`/api/parts/${nested.id}/package`)).status).toBe(200);
		await patch(`/api/parts/${nested.id}`, { visibility: "private" }, owner);
		expect((await call(`/api/parts/${nested.id}/package`)).status).toBe(404);

		// Deleting the project unfiles its parts; each keeps its own privacy.
		expect((await call(folderPath, { method: "DELETE", cookie: other })).status).toBe(404);
		expect((await call(folderPath, { method: "DELETE", cookie: owner })).status).toBe(200);
		expect(await (await call("/api/parts", { cookie: owner })).json()).toMatchObject({ folders: [] });
		expect(await (await call(partPath, { cookie: owner })).json()).toMatchObject({ folderId: null, visibility: "public" });
		expect(await (await call(`/api/parts/${nested.id}`, { cookie: owner })).json()).toMatchObject({ folderId: null, visibility: "private" });
	});

	it("uses project branding when set and otherwise returns the account defaults", async () => {
		const owner = await signup("brandowner");
		const other = await signup("brandother");
		const account = { title: "Machine Shop", theme: { id: "blueprint" } };
		const branding = "/api/branding";
		expect((await call(branding)).status).toBe(401);
		expect(await (await patch(branding, { brand: account }, owner)).json()).toEqual({ brand: account });
		expect(await (await call("/api/me", { cookie: owner })).json()).toMatchObject({ brand: account });
		const { id } = await (await post("/api/folders", { title: "Press" }, owner)).json<{ id: string }>();
		const folder = `/api/folders/${id}`;
		const scoped = `${branding}?folder=${id}`;
		expect(await (await call(scoped, { cookie: owner })).json()).toEqual({ brand: account });
		expect((await call(scoped, { cookie: other })).status).toBe(404);
		const project = { title: "Press Line", icon: "data:image/svg+xml;base64,AAAA", theme: { id: "shop" } };
		const sanitized = { title: project.title, theme: project.theme };
		expect(await (await patch(folder, { brand: project }, owner)).json()).toMatchObject({ brand: sanitized });
		expect(await (await call(scoped, { cookie: owner })).json()).toEqual({ brand: sanitized });
		expect(await (await call("/api/parts", { cookie: owner })).json()).toMatchObject({ folders: [{ id, brand: sanitized }] });
		await patch(folder, { title: "Press A" }, owner);
		expect(await (await call(scoped, { cookie: owner })).json()).toEqual({ brand: sanitized });
		await patch(folder, { brand: null }, owner);
		expect(await (await call(scoped, { cookie: owner })).json()).toEqual({ brand: account });
	});
});

it("stores small upload thumbnails for the owner and skips them for encrypted parts", async () => {
	const owner = await signup("previewowner");
	const other = await signup("previewother");
	const jpeg = Uint8Array.from(atob("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAAIAAgBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAABf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8ADf/Z"), (c) => c.charCodeAt(0));
	const submit = (image: Uint8Array<ArrayBuffer>, flags = 1) => {
		const form = new FormData();
		form.set("package", new Blob([fakePackage(500, flags)]), "part.ppart");
		form.set("thumbnail", new Blob([image], { type: "image/jpeg" }), "thumb.jpg");
		return call("/api/parts", { method: "POST", body: form, cookie: owner, headers: { "X-Visibility": "public" } });
	};
	const tooWide = jpeg.slice();
	const frame = tooWide.findIndex((byte, i) => byte === 0xff && tooWide[i + 1] === 0xc0);
	new DataView(tooWide.buffer).setUint16(frame + 7, 513);
	expect((await submit(tooWide)).status).toBe(400);
	const uploaded = await submit(jpeg);
	expect(uploaded.status).toBe(201);
	const { id } = await uploaded.json<{ id: string }>();
	expect(await (await call("/api/parts", { cookie: owner })).json()).toMatchObject({ parts: [{ id, hasThumbnail: true }] });
	const path = `/api/parts/${id}/thumbnail`;
	const img = await call(path, { cookie: owner });
	expect(img.headers.get("Content-Type")).toBe("image/jpeg");
	expect(new Uint8Array(await img.arrayBuffer())).toEqual(jpeg);
	// Public part: anyone may fetch the thumbnail (messaging apps need it for link previews).
	expect((await call(path)).status).toBe(200);
	expect((await call(path, { cookie: other })).status).toBe(200);
	expect((await call(path)).headers.get("Cache-Control")).toContain("public");
	// Private part: only the owner.
	await call(`/api/parts/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: '{"visibility":"private"}', cookie: owner });
	expect((await call(path)).status).toBe(404);
	expect((await call(path, { cookie: other })).status).toBe(404);
	expect((await call(path, { cookie: owner })).headers.get("Cache-Control")).toContain("private");
	const encrypted = await submit(jpeg, 0x11);
	expect(encrypted.status).toBe(201);
	const locked = await encrypted.json<{ id: string }>();
	expect((await call(`/api/parts/${locked.id}/thumbnail`, { cookie: owner })).status).toBe(404);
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
		expect((await call("/api/me", { origin: STAGING })).headers.get("Access-Control-Allow-Origin")).toBeNull();
		expect((await post("/api/auth/login", { username: "ana", password: "password123" }, "", STAGING)).status).toBe(403);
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
		// Tagged with the part's last change, so messaging apps refresh their preview after a change.
		expect(link).toMatch(new RegExp(`^${ORIGIN}/p/${id}\\?v=[0-9a-z]+$`));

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
		await env.DB.prepare("INSERT INTO versions (part_id, n, r2_key, bytes, sha256, created_at) VALUES ('Fill000000000000000000', 1, 'none', 999990000, '', 0)").run();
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

describe("share-link previews", () => {
	const viewer = '<!doctype html><html><head><title>3D Model Author View</title></head><body><div id="app"></div></body></html>';
	afterEach(() => vi.restoreAllMocks());
	const open = async (id: string) => {
		// The viewer page comes from Pages (the origin); here a stand-in page.
		vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(viewer, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store, no-transform" } }));
		const r = await exports.default.fetch(new Request(`${ORIGIN}/p/${id}`));
		return { r, html: await r.text() };
	};

	it("shows a public part's name and thumbnail, and nothing about private ones", async () => {
		const owner = await signup("shareowner");
		const jpeg = Uint8Array.from(atob("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAAIAAgBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAABf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8ADf/Z"), (c) => c.charCodeAt(0));
		const form = new FormData();
		form.set("package", new Blob([fakePackage(500)]), "part.ppart");
		form.set("thumbnail", new Blob([jpeg], { type: "image/jpeg" }), "thumb.jpg");
		const { id } = await (await call("/api/parts", { method: "POST", body: form, cookie: owner, headers: { "X-Visibility": "public", "X-Title": encodeURIComponent('Gear "B" <rev 2>') } })).json<{ id: string }>();

		const pub = await open(id);
		expect(pub.r.status).toBe(200);
		expect(pub.r.headers.get("Cache-Control")).toContain("no-transform");
		expect(pub.html).toContain('<meta property="og:title" content="Gear &quot;B&quot; &lt;rev 2&gt;">');
		expect(pub.html).toContain(`<meta property="og:image" content="${ORIGIN}/api/parts/${id}/thumbnail">`);
		expect(pub.html).toContain('<meta name="twitter:card" content="summary">');
		expect(pub.html).toContain(`<title>Gear "B" &lt;rev 2&gt; · Portable Parts</title>`);
		expect(pub.html).toContain('<div id="app"></div>');

		await call(`/api/parts/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: '{"visibility":"private"}', cookie: owner });
		const priv = await open(id);
		expect(priv.html).toContain('<meta property="og:title" content="Portable Parts">');
		expect(priv.html).not.toContain("Gear");
		expect(priv.html).not.toContain("og:image");
		const missing = await open("ZZZZZZZZZZZZZZZZZZZZZZ");
		expect(missing.html).toContain('<meta property="og:title" content="Portable Parts">');
	});

	it("leaves out the image when a public part has no thumbnail", () => {
		const t = previewTags(new URL(`${ORIGIN}/p/AbCdEfGhIjKlMnOpQrStUv`), { id: "AbCdEfGhIjKlMnOpQrStUv", title: "Bracket", thumbnail: false });
		expect(t.tags).toContain('content="Bracket"');
		expect(t.tags).not.toContain("og:image");
		expect(t.pageTitle).toBe("Bracket · Portable Parts");
	});
});

it("treats stored branding that doesn't parse as no branding", async () => {
	const c = await signup("brokenbrand");
	await env.DB.prepare("UPDATE users SET brand_json = '{not json' WHERE username = 'brokenbrand'").run();
	const me = await call("/api/me", { cookie: c });
	expect(me.status).toBe(200);
	expect((await me.json<{ brand: unknown }>()).brand).toBeNull();
	expect((await call("/api/parts", { cookie: c })).status).toBe(200);
});

it("gives a part in a branded project that project's branding and name, and previews it as Project - Part", async () => {
	vi.restoreAllMocks();
	const owner = await signup("projbrand");
	const brand = { title: "Acme Machining", theme: { id: "light" } };
	const folder = await (await post("/api/folders", { title: "Gearbox", brand }, owner)).json<{ id: string }>();
	const { id } = await (await upload(owner, fakePackage(600), { "X-Visibility": "public", "X-Title": "Housing" })).json<{ id: string }>();
	await call(`/api/parts/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ folderId: folder.id }), cookie: owner });
	const info = await (await call(`/api/parts/${id}`)).json<{ brand: unknown; folderTitle: string }>();
	expect(info).toMatchObject({ brand, folderTitle: "Gearbox" });

	vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("<html><head><title>x</title></head><body></body></html>", { headers: { "Content-Type": "text/html" } }));
	const html = await (await exports.default.fetch(new Request(`${ORIGIN}/p/${id}`))).text();
	expect(html).toContain('<meta property="og:title" content="Gearbox - Housing">');
	vi.restoreAllMocks();

	// Outside a project, or in a project without its own branding: no override, just the part's name.
	await call(`/api/parts/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ folderId: null }), cookie: owner });
	const loose = await (await call(`/api/parts/${id}`)).json<Record<string, unknown>>();
	expect(loose.brand).toBeUndefined();
	expect(loose.folderTitle).toBeUndefined();
});

it("previews a tagged share link like the plain one", async () => {
	vi.restoreAllMocks();
	const owner = await signup("taglink");
	const { id, link } = await (await upload(owner, fakePackage(600), { "X-Visibility": "public", "X-Title": "Bracket" })).json<{ id: string; link: string }>();
	vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("<html><head><title>x</title></head><body></body></html>", { headers: { "Content-Type": "text/html" } }));
	const html = await (await exports.default.fetch(new Request(link))).text();
	expect(link).toContain(`/p/${id}?v=`);
	expect(html).toContain('<meta property="og:title" content="Bracket">');
	vi.restoreAllMocks();
});

describe("saved versions and cleanup", () => {
	const put = (id: string, cookie: string, bytes: Uint8Array) =>
		call(`/api/parts/${id}`, { method: "PUT", body: bytes, cookie, headers: { "Content-Type": "application/octet-stream" } });
	const versions = async (id: string, cookie: string) =>
		(await (await call(`/api/parts/${id}/versions`, { cookie })).json()) as { current: number; keeps: number; versions: { n: number; current: boolean; kept: boolean }[] };
	const objects = async (id: string) => (await env.FILES.list({ prefix: `parts/${id}/` })).objects.map((o) => o.key).sort();

	it("saves edits under the same link; the free plan keeps only the current version", async () => {
		const owner = await signup("saver1");
		const other = await signup("saver2");
		const { id } = await (await upload(owner, fakePackage(500), { "X-Visibility": "public" })).json<{ id: string }>();
		expect((await put(id, other, fakePackage(600))).status).toBe(404);
		expect((await put(id, "", fakePackage(600))).status).toBe(401);
		const saved = await put(id, owner, fakePackage(700));
		expect(saved.status).toBe(200);
		expect(await saved.json()).toMatchObject({ id, version: 2 });
		// The same link opens the new version; the old file is gone.
		expect((await (await call(`/api/parts/${id}/package`)).arrayBuffer()).byteLength).toBe(700);
		expect(await objects(id)).toEqual([`parts/${id}/v2.ppart`]);
		expect(await versions(id, owner)).toMatchObject({ current: 2, keeps: 1, versions: [{ n: 2, current: true }] });
		expect((await call(`/api/parts/${id}/versions`, { cookie: other })).status).toBe(404);
		expect((await call(`/api/parts/${id}/versions/2/keep`, { method: "POST", cookie: owner, headers: { "Content-Type": "application/json" }, body: '{"keep":true}' })).status).toBe(403);
	});

	it("Pro keeps the last 10, plus versions kept permanently, and can restore one", async () => {
		// 13 saves in a row would trip the upload rate limit, which isn't under test here.
		vi.spyOn(env.UPLOAD_LIMIT, "limit").mockResolvedValue({ success: true });
		const owner = await signup("saverpro");
		await env.DB.prepare("UPDATE users SET plan = 'pro' WHERE username = 'saverpro'").run();
		const { id } = await (await upload(owner, fakePackage(100))).json<{ id: string }>();
		const keep = (n: number, on: boolean) => call(`/api/parts/${id}/versions/${n}/keep`, { method: "POST", cookie: owner, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ keep: on }) });
		expect((await keep(1, true)).status).toBe(200);
		for (let i = 2; i <= 13; i++) expect((await put(id, owner, fakePackage(100 + i))).status).toBe(200);
		const list = await versions(id, owner);
		// Version 1 (kept permanently) plus the newest 10: 4..13.
		expect(list.versions.map((v) => v.n)).toEqual([13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 1]);
		expect(list.versions.find((v) => v.n === 1)?.kept).toBe(true);
		expect((await objects(id)).length).toBe(11);
		// Restore version 1: same link, its bytes again.
		const restored = await call(`/api/parts/${id}/versions/1/restore`, { method: "POST", cookie: owner });
		expect(restored.status).toBe(200);
		expect((await (await call(`/api/parts/${id}/package`, { cookie: owner })).arrayBuffer()).byteLength).toBe(100);
		expect((await versions(id, owner)).current).toBe(1);
		expect((await call(`/api/parts/${id}/versions/2/restore`, { method: "POST", cookie: owner })).status).toBe(404);
		// Storage counts every kept version.
		const me = (await (await call("/api/me", { cookie: owner })).json()) as { used: number };
		expect(me.used).toBe(100 + [4, 5, 6, 7, 8, 9, 10, 11, 12, 13].reduce((a, i) => a + 100 + i, 0));
		vi.restoreAllMocks();
	});

	it("autosaves from one editing session update that session's version; a new session starts a new one", async () => {
		const owner = await signup("autosaver");
		await env.DB.prepare("UPDATE users SET plan = 'pro' WHERE username = 'autosaver'").run();
		const { id } = await (await upload(owner, fakePackage(100))).json<{ id: string }>();
		const save = (bytes: Uint8Array, session: string) =>
			call(`/api/parts/${id}`, { method: "PUT", body: bytes, cookie: owner, headers: { "Content-Type": "application/octet-stream", "X-Save-Session": session } });
		expect(await (await save(fakePackage(200), "session-aaaa")).json()).toMatchObject({ version: 2 });
		expect(await (await save(fakePackage(300), "session-aaaa")).json()).toMatchObject({ version: 2 });
		expect(await (await save(fakePackage(400), "session-aaaa")).json()).toMatchObject({ version: 2 });
		expect((await (await call(`/api/parts/${id}/package`, { cookie: owner })).arrayBuffer()).byteLength).toBe(400);
		expect((await versions(id, owner)).versions.map((v) => v.n)).toEqual([2, 1]);
		expect(await objects(id)).toEqual([`parts/${id}/v1.ppart`, `parts/${id}/v2.ppart`]);
		// Storage counts the version's latest size only.
		expect(((await (await call("/api/me", { cookie: owner })).json()) as { used: number }).used).toBe(500);
		// A new session (the part opened again to edit) starts a new version.
		expect(await (await save(fakePackage(500), "session-bbbb")).json()).toMatchObject({ version: 3 });
		// A version kept permanently is never changed in place.
		await call(`/api/parts/${id}/versions/3/keep`, { method: "POST", cookie: owner, headers: { "Content-Type": "application/json" }, body: '{"keep":true}' });
		expect(await (await save(fakePackage(600), "session-bbbb")).json()).toMatchObject({ version: 4 });
	});

	it("the daily cleanup removes expired parts and parts deleted over 30 days ago", async () => {
		const owner = await signup("purger");
		const make = async () => (await (await upload(owner, fakePackage(300))).json<{ id: string }>()).id;
		const [expired, oldDeleted, newDeleted, live] = [await make(), await make(), await make(), await make()];
		const now = Date.now();
		await env.DB.prepare("UPDATE parts SET expires_at = ? WHERE id = ?").bind(now - 1000, expired).run();
		await env.DB.prepare("UPDATE parts SET deleted_at = ? WHERE id = ?").bind(now - 31 * DAY, oldDeleted).run();
		await env.DB.prepare("UPDATE parts SET deleted_at = ? WHERE id = ?").bind(now - 2 * DAY, newDeleted).run();
		const result = await purgeParts(env.DB, env.FILES, now);
		expect(result.parts).toBeGreaterThanOrEqual(2);
		for (const id of [expired, oldDeleted]) {
			expect(await objects(id)).toEqual([]);
			expect(await env.DB.prepare("SELECT id FROM parts WHERE id = ?").bind(id).first()).toBeNull();
			expect(await env.DB.prepare("SELECT part_id FROM versions WHERE part_id = ?").bind(id).first()).toBeNull();
		}
		for (const id of [newDeleted, live]) expect(await objects(id)).toEqual([`parts/${id}/v1.ppart`]);
	});
});

describe("downloaded copies and account deletion", () => {
	it("answers whether a downloaded copy of a public part is the latest, from any page", async () => {
		vi.restoreAllMocks();
		const owner = await signup("latest1");
		const { id } = await (await upload(owner, fakePackage(400), { "X-Visibility": "public" })).json<{ id: string }>();
		const info = (await (await call(`/api/parts/${id}`)).json()) as { sha: string };
		expect(info.sha).toMatch(/^[0-9a-f]{64}$/);
		// A file opened from disk sends Origin: null.
		const r = await call(`/api/parts/${id}/latest`, { origin: "null" });
		expect(r.status).toBe(200);
		expect(r.headers.get("Access-Control-Allow-Origin")).toBe("*");
		expect(r.headers.get("Access-Control-Allow-Credentials")).toBeNull();
		expect(await r.json()).toEqual({ sha: info.sha });
		await call(`/api/parts/${id}`, { method: "PUT", body: fakePackage(500), cookie: owner, headers: { "Content-Type": "application/octet-stream" } });
		expect(((await (await call(`/api/parts/${id}/latest`, { origin: "null" })).json()) as { sha: string }).sha).not.toBe(info.sha);
		// Private parts answer "not found".
		await call(`/api/parts/${id}`, { method: "PATCH", cookie: owner, headers: { "Content-Type": "application/json" }, body: '{"visibility":"private"}' });
		expect((await call(`/api/parts/${id}/latest`, { origin: "null" })).status).toBe(404);
	});

	it("deletes an account and everything in it after the password is confirmed", async () => {
		const owner = await signup("leaver1");
		const other = await signup("stayer1");
		const folder = await (await post("/api/folders", { title: "Jobs" }, owner)).json<{ id: string }>();
		const { id } = await (await upload(owner, fakePackage(400), { "X-Folder-Id": folder.id })).json<{ id: string }>();
		const kept = await (await upload(other, fakePackage(400))).json<{ id: string }>();
		const del = (password: string, cookie = owner) => call("/api/me", { method: "DELETE", cookie, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
		expect((await call("/api/me", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: '{"password":"x"}' })).status).toBe(401);
		expect((await del("wrong-password")).status).toBe(403);
		const done = await del("password123");
		expect(done.status).toBe(200);
		expect(done.headers.get("Set-Cookie")).toContain("Max-Age=0");
		expect((await call("/api/me", { cookie: owner })).status).toBe(401);
		expect((await env.FILES.list({ prefix: `parts/${id}/` })).objects).toEqual([]);
		for (const sql of ["SELECT id FROM parts WHERE id = ?", "SELECT part_id FROM versions WHERE part_id = ?", "SELECT id FROM folders WHERE id = ?"]) {
			expect(await env.DB.prepare(sql).bind(sql.includes("folders") ? folder.id : id).first()).toBeNull();
		}
		expect(await env.DB.prepare("SELECT id FROM users WHERE username = 'leaver1'").first()).toBeNull();
		// Other accounts are untouched.
		expect((await call(`/api/parts/${kept.id}/package`, { cookie: other })).status).toBe(200);
	});
});
