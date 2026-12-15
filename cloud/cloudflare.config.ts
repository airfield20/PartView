import { bindings, defineConfig, triggers } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

/**
 * Portable Parts Cloud API (plan/Portable Parts Cloud - Plan.md §3). The screens are a Pages site
 * on cloud.portable.parts. This Worker serves /api/* on the same hostname.
 */
export default defineConfig({
	worker: {
		name: "portableparts-cloud",
		compatibilityDate: "2026-12-08",
		entrypoint,
		// The route stays in the portable.parts zone so its protections (DDoS, rate limiting,
		// Bot Fight Mode) always apply: no <name>.workers.dev address and no preview addresses.
		workersDev: false,
		previewUrls: false,
		/** Daily at 07:00 UTC: measure R2 and email the owner when storage nears the free 10 GB. */
		triggers: [
			triggers.fetch({ pattern: "cloud.portable.parts/api/*", zone: "portable.parts" }),
			// Share links: Pages still serves the viewer; the Worker only adds link-preview tags.
			triggers.fetch({ pattern: "cloud.portable.parts/p/*", zone: "portable.parts" }),
			triggers.scheduled({ schedule: "0 7 * * *" }),
		],
		env: {
			/** Users, sessions, parts and versions. Never file contents. */
			DB: bindings.d1({ name: "portableparts-cloud" }),
			/** The stored .ppart.html files. Private: only this Worker reads them. Kept under 10 GB (src/storage.ts). */
			FILES: bindings.r2({ name: "portableparts-cloud-files" }),
			/** Storage warnings to the owner (src/storage.ts): can only send from alerts@ to the owner's verified address. */
			ALERTS: bindings.sendEmail({ destinationAddress: "asquaredfc@gmail.com", allowedSenderAddresses: ["alerts@portable.parts"] }),
			/** The invitation code a new account needs until launch (owner, 2026-12-15). */
			SIGNUP_CODE: bindings.secret(),
			/** WorkOS AuthKit (plan §6): the application's client ID and API key, set by the owner as secrets. */
			WORKOS_CLIENT_ID: bindings.secret(),
			WORKOS_API_KEY: bindings.secret(),
			/** Sign-in steps and invitation-code tries per IP: 10 a minute (stops code guessing). */
			AUTH_LIMIT: bindings.rateLimit({ namespace: "1001", simple: { limit: 10, period: 60 } }),
			/** Part-link views per IP: 120 a minute (stops one machine draining the free daily limits). */
			VIEW_LIMIT: bindings.rateLimit({ namespace: "1002", simple: { limit: 120, period: 60 } }),
			/** Uploads per user: 10 a minute. */
			UPLOAD_LIMIT: bindings.rateLimit({ namespace: "1003", simple: { limit: 10, period: 60 } }),
		},
	},
});
