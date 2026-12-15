/**
 * WorkOS AuthKit (plan §6): the hosted sign-in page and the server-side code exchange. Two documented
 * HTTP calls, so no SDK. The API key never leaves the Worker.
 *
 *   authorizeUrl  → https://api.workos.com/user_management/authorize (WorkOS forwards to its AuthKit page)
 *   exchangeCode  → POST https://api.workos.com/user_management/authenticate (grant_type authorization_code)
 */

export const WORKOS_API = "https://api.workos.com";

export interface WorkosConfig {
	clientId: string;
	apiKey: string;
}

export interface WorkosUser {
	workosId: string;
	email: string;
	name: string | null;
}

export function authorizeUrl(config: WorkosConfig, redirectUri: string, state: string, signUp: boolean): string {
	const u = new URL("/user_management/authorize", WORKOS_API);
	u.searchParams.set("response_type", "code");
	u.searchParams.set("client_id", config.clientId);
	u.searchParams.set("redirect_uri", redirectUri);
	u.searchParams.set("provider", "authkit");
	u.searchParams.set("state", state);
	u.searchParams.set("screen_hint", signUp ? "sign-up" : "sign-in");
	return u.toString();
}

/** Exchanges the code WorkOS sent back for the user it signed in, or null when WorkOS refuses it. */
export async function exchangeCode(config: WorkosConfig, code: string, ip: string, userAgent: string): Promise<WorkosUser | null> {
	const response = await fetch(new URL("/user_management/authenticate", WORKOS_API), {
		method: "POST",
		headers: { "Content-Type": "application/json", Accept: "application/json" },
		body: JSON.stringify({
			client_id: config.clientId,
			client_secret: config.apiKey,
			grant_type: "authorization_code",
			code,
			ip_address: ip,
			user_agent: userAgent,
		}),
	});
	if (!response.ok) return null;
	const data = await response.json<{ user?: { id?: unknown; email?: unknown; first_name?: unknown; last_name?: unknown } }>().catch(() => null);
	const user = data?.user;
	if (!user || typeof user.id !== "string" || !user.id || typeof user.email !== "string" || !user.email) return null;
	const name = [user.first_name, user.last_name].filter((s): s is string => typeof s === "string" && s.trim() !== "").join(" ").trim();
	return { workosId: user.id, email: user.email.toLowerCase(), name: name ? name.slice(0, 120) : null };
}
