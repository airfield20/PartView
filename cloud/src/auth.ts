/**
 * Sign-in (plan §6): WorkOS AuthKit proves who someone is (Google, Microsoft, GitHub or an email
 * code; src/workos.ts); this Worker keeps its own session. No passwords are stored anywhere.
 * Everything else asks "who is this user?" through currentUser().
 *
 * Sessions: a random token in an HttpOnly cookie; only its SHA-256 is stored. A session lasts
 * 90 days and renews while the account is in use, so people rarely go back through WorkOS
 * (WorkOS bills by users who sign in during a month).
 */

export interface User {
	id: string;
	email: string;
	name: string | null;
	plan: "free" | "pro";
	brand_json?: string | null;
}

export const SESSION_COOKIE = "pp_session";
const DAY = 86_400_000;
export const SESSION_DAYS = 90;
/** Renew a session once it has under this many days left: at most one write every 10 days of use. */
const RENEW_BELOW_DAYS = 80;
/** The browser keeps the cookie for its maximum (400 days); the stored expiry decides. */
const COOKIE_MAX_AGE = 400 * 86_400;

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

/** Constant-time comparison of two hex strings of the same length. */
export function sameHex(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return diff === 0;
}

/** How the screens name the account: the name WorkOS gave, else the email. */
export function displayName(user: Pick<User, "name" | "email">): string {
	return user.name || user.email;
}

/** The account for a WorkOS user: updated if it exists, else created (sign-ups are open, owner 2026-12-15). */
export async function accountFor(
	db: D1Database,
	who: { workosId: string; email: string; name: string | null },
): Promise<{ user: User; created: boolean }> {
	const found = await db.prepare("SELECT id, email, name, plan, brand_json FROM users WHERE workos_id = ?").bind(who.workosId).first<User>();
	if (found) {
		if (found.email !== who.email || found.name !== who.name) {
			await db.prepare("UPDATE users SET email = ?, name = ? WHERE id = ?").bind(who.email, who.name, found.id).run();
		}
		return { user: { ...found, email: who.email, name: who.name }, created: false };
	}
	const id = randomId();
	// Two first sign-ins racing for the same WorkOS user: the second keeps the first one's account.
	const inserted = await db
		.prepare("INSERT INTO users (id, workos_id, email, name, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(workos_id) DO NOTHING")
		.bind(id, who.workosId, who.email, who.name, Date.now())
		.run();
	if (!inserted.meta.changes) return accountFor(db, who);
	return { user: { id, email: who.email, name: who.name, plan: "free", brand_json: null }, created: true };
}

/** Starts a session; returns the Set-Cookie header value. */
export async function startSession(db: D1Database, userId: string): Promise<string> {
	const token = randomHex(32);
	const now = Date.now();
	await db
		.prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
		.bind(await sha256(token), userId, now, now + SESSION_DAYS * DAY)
		.run();
	return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE}`;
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
	const now = Date.now();
	const tokenHash = await sha256(token);
	const row = await db
		.prepare(
			"SELECT u.id, u.email, u.name, u.plan, u.brand_json, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
		)
		.bind(tokenHash, now)
		.first<User & { expires_at: number }>();
	if (!row) return null;
	if (row.expires_at - now < RENEW_BELOW_DAYS * DAY) {
		await db.prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?").bind(now + SESSION_DAYS * DAY, tokenHash).run();
	}
	const { expires_at: _, ...user } = row;
	return user;
}

/** Ends the session; returns the Set-Cookie header that clears it. */
export async function endSession(request: Request, db: D1Database): Promise<string> {
	const token = cookieValue(request, SESSION_COOKIE);
	if (token) await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
	return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}
