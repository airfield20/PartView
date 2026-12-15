import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
	plugins: [cloudflareTest({ config: true, miniflare: { bindings: { SIGNUP_CODE: "test-code", WORKOS_CLIENT_ID: "client_test", WORKOS_API_KEY: "sk_test_secret" } } })],
});
