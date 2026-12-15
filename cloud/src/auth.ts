/**
 * Temporary sign-in (plan §6): username and password in D1, until WorkOS replaces it at launch.
 * Everything else asks "who is this user?" through currentUser(), so only this file changes then.
 *
 * Passwords: a single salted SHA-256 hash (owner: keep it very simple). Weak by design; the
 * database is deleted before WorkOS. Sessions: a random token in an HttpOnly cookie; only its
 * SHA-256 is stored.
 */

export interface User {
	id: string;
	username: string;
	plan: "free" | "pro";
	brand_json?: string | null;
}

export const SESSION_COOKIE = "pp_session";
const SESSION_DAYS = 30;

const enc = new TextEncoder();

export function hex(bytes: ArrayBuffer | Uint8Array): string {
	return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256(text: string): Promise<string> {
	return hex(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}

export function randomHex(bytes: number): string {
	return hex(crypto.getRandomValues(new Uint8Array(bytes)));
}

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/** A random ID of base62 characters (22 characters ≈ 131 bits). */
export function randomId(length = 22): string {
	const out: string[] = [];
	while (out.length < length) {
		for (const b of crypto.getRandomValues(new Uint8Array(length * 2))) {
			// 248 = 4 × 62: drop the top values so every character is equally likely.
			if (b < 248 && out.length < length) out.push(BASE62[b % 62]);
		}
	}
	return out.join("");
}

export function hashPassword(password: string, salt: string): Promise<string> {
	return sha256(`${salt}:${password}`);
}

/** Constant-time comparison of two hex strings of the same length. */
export function sameHex(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return diff === 0;
}

export const USERNAME_RE = /^[a-z0-9_-]{3,32}$/i;
export const MIN_PASSWORD = 8;

export async function createUser(db: D1Database, username: string, password: string): Promise<User> {
	const id = randomId();
	const salt = randomHex(16);
	await db
		.prepare("INSERT INTO users (id, username, pass_salt, pass_hash, created_at) VALUES (?, ?, ?, ?, ?)")
		.bind(id, username, salt, await hashPassword(password, salt), Date.now())
		.run();
	return { id, username, plan: "free" };
}

export async function checkPassword(db: D1Database, username: string, password: string): Promise<User | null> {
	const row = await db
		.prepare("SELECT id, username, plan, pass_salt, pass_hash FROM users WHERE username = ?")
		.bind(username)
		.first<{ id: string; username: string; plan: "free" | "pro"; pass_salt: string; pass_hash: string }>();
	if (!row) {
		// Same work as a real check, so a missing username takes as long as a wrong password.
		await hashPassword(password, "0".repeat(32));
		return null;
	}
	if (!sameHex(await hashPassword(password, row.pass_salt), row.pass_hash)) return null;
	return { id: row.id, username: row.username, plan: row.plan };
}

/** Starts a session; returns the Set-Cookie header value. */
export async function startSession(db: D1Database, userId: string): Promise<string> {
	const token = randomHex(32);
	const now = Date.now();
	const expires = now + SESSION_DAYS * 86_400_000;
	await db
		.prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
		.bind(await sha256(token), userId, now, expires)
		.run();
	return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86_400}`;
}

export function cookieValue(request: Request, name: string): string | null {
	const header = request.headers.get("Cookie") ?? "";
	for (const part of header.split(";")) {
		const [k, ...v] = part.trim().split("=");
		if (k === name) return v.join("=");
	}
	return null;
}

/** The signed-in user, or null. The single "who is this user?" question for the whole Worker. */
export async function currentUser(request: Request, db: D1Database): Promise<User | null> {
	const token = cookieValue(request, SESSION_COOKIE);
	if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
	const row = await db
		.prepare(
			"SELECT u.id, u.username, u.plan, u.brand_json FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
		)
		.bind(await sha256(token), Date.now())
		.first<User>();
	return row ?? null;
}

/** Ends the session; returns the Set-Cookie header that clears it. */
export async function endSession(request: Request, db: D1Database): Promise<string> {
	const token = cookieValue(request, SESSION_COOKIE);
	if (token) await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
	return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}
