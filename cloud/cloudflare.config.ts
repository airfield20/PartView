import { bindings, defineConfig } from "cf/config";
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
		env: {
			/** Users, sessions, parts and versions. Never file contents. */
			DB: bindings.d1({ name: "portableparts-cloud" }),
			// The stored .ppart.html files (private: only this Worker reads them). Added back once R2 is
			// switched on in the Cloudflare dashboard; nothing stores files before Phase 2.
			// FILES: bindings.r2({ name: "portableparts-cloud-files" }),
			/** Needed to create an account while sign-in is the temporary username and password. */
			SIGNUP_CODE: bindings.secret(),
		},
	},
});
