import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import init from "../migrations/0001_init.sql?raw";
import meta from "../migrations/0002_meta.sql?raw";
import { CAP_BYTES, GB, canStore, dailyStorageCheck, type Mailer } from "../src/storage.ts";

const run = async (sql: string) => {
	const statements = sql.replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean);
	await env.DB.batch(statements.map((s) => env.DB.prepare(s)));
};

/** A fake bucket whose listing reports objects of the given sizes, a page at a time. */
function fakeBucket(sizes: number[]): R2Bucket {
	return {
		async list(opts?: R2ListOptions) {
			const start = Number(opts?.cursor ?? 0);
			const page = sizes.slice(start, start + 2);
			const next = start + 2;
			return { objects: page.map((size, i) => ({ key: `k${start + i}`, size })), truncated: next < sizes.length, cursor: String(next), delimitedPrefixes: [] } as unknown as R2Objects;
		},
	} as unknown as R2Bucket;
}

function recorder(): Mailer & { sent: string[] } {
	const sent: string[] = [];
	return { sent, async send(subject) { sent.push(subject); } };
}

beforeAll(async () => {
	await run(init);
	await run(meta);
});

describe("R2 storage limit", () => {
	it("measures every page of the bucket and emails once per level", async () => {
		const mail = recorder();
		expect(await dailyStorageCheck(env.DB, fakeBucket([3 * GB, 2 * GB, 1 * GB]), mail)).toEqual({ bytes: 6 * GB, emailed: null });
		expect(mail.sent).toEqual([]);

		const at8 = await dailyStorageCheck(env.DB, fakeBucket([5 * GB, 3.2 * GB]), mail);
		expect(at8.emailed).toBe(8 * GB);
		expect(mail.sent[0]).toContain("8.20 GB");
		// The same level again: no second email.
		await dailyStorageCheck(env.DB, fakeBucket([5 * GB, 3.3 * GB]), mail);
		expect(mail.sent).toHaveLength(1);

		const full = await dailyStorageCheck(env.DB, fakeBucket([5 * GB, 4.6 * GB]), mail);
		expect(full.emailed).toBe(CAP_BYTES);
		expect(mail.sent[1]).toContain("storage is full");

		// Usage drops below 8 GB, then rises again: warned again.
		await dailyStorageCheck(env.DB, fakeBucket([1 * GB]), mail);
		await dailyStorageCheck(env.DB, fakeBucket([8.1 * GB]), mail);
		expect(mail.sent).toHaveLength(3);
	});

	it("refuses uploads that would pass the cap", async () => {
		await dailyStorageCheck(env.DB, fakeBucket([9 * GB]), null);
		expect(await canStore(env.DB, 0.4 * GB)).toBe(true);
		expect(await canStore(env.DB, 0.6 * GB)).toBe(false);
	});

	it("without a mailer it only logs, and tries again the next day", async () => {
		await dailyStorageCheck(env.DB, fakeBucket([1 * GB]), null);
		const quiet = await dailyStorageCheck(env.DB, fakeBucket([8.5 * GB]), null);
		expect(quiet.emailed).toBeNull();
		const mail = recorder();
		expect((await dailyStorageCheck(env.DB, fakeBucket([8.5 * GB]), mail)).emailed).toBe(8 * GB);
	});
});
