import { bindings, defineConfig, triggers } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

/**
 * Portable Parts Cloud (plan/Portable Parts Cloud - Plan.md). Until launch it runs at
 * cloud-staging.portable.parts; cloud.portable.parts keeps the coming-soon page.
 */
export default defineConfig({
	worker: {
		name: "portableparts-cloud",
		compatibilityDate: "2026-12-08",
		entrypoint,
		domains: ["cloud-staging.portable.parts"],
		/** Daily at 07:00 UTC: measure R2 and email the owner when storage nears the free 10 GB. */
		triggers: [triggers.scheduled({ schedule: "0 7 * * *" })],
		env: {
			/** Users, sessions, parts and versions. Never file contents. */
			DB: bindings.d1({ name: "portableparts-cloud" }),
			/** The stored .ppart.html files. Private: only this Worker reads them. Kept under 10 GB (src/storage.ts). */
			FILES: bindings.r2({ name: "portableparts-cloud-files" }),
			// Storage warnings to the owner (src/storage.ts). Turned on once Email Routing is enabled for
			// portable.parts and the address below is verified; until then the daily check only logs.
			// ALERTS: bindings.sendEmail({ destinationAddress: "asquaredfc@gmail.com", allowedSenderAddresses: ["alerts@portable.parts"] }),
			/** Needed to create an account while sign-in is the temporary username and password. */
			SIGNUP_CODE: bindings.secret(),
		},
	},
});
