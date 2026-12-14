/**
 * Keeping R2 inside its free 10 GB (owner, 2026-12-14).
 *
 * - Hard cap: uploads that would take stored files past CAP_BYTES are refused (canStore), so
 *   storage can't reach 10 GB and cost money.
 * - Warnings: a daily check measures the bucket and emails the owner at 8 GB, 9 GB and the cap,
 *   once per level (again only after usage falls below that level).
 *
 * Sizes are decimal (1 GB = 1,000,000,000 bytes), as Cloudflare bills R2.
 */
export const GB = 1_000_000_000;
export const FREE_ALLOWANCE = 10 * GB;
export const CAP_BYTES = 9.5 * GB;
export const WARN_LEVELS = [8 * GB, 9 * GB, CAP_BYTES];

async function getMeta(db: D1Database, key: string): Promise<string | null> {
	const row = await db.prepare("SELECT value FROM meta WHERE key = ?").bind(key).first<{ value: string }>();
	return row?.value ?? null;
}

async function setMeta(db: D1Database, key: string, value: string): Promise<void> {
	await db
		.prepare("INSERT INTO meta (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
		.bind(key, value, Date.now())
		.run();
}

/** Bytes of every stored version the database knows about (deleted parts count until purged). */
export async function recordedBytes(db: D1Database): Promise<number> {
	const row = await db.prepare("SELECT COALESCE(SUM(bytes), 0) AS n FROM versions").first<{ n: number }>();
	return row?.n ?? 0;
}

/** The bucket's real size, by listing every object. */
export async function measureBucket(bucket: R2Bucket): Promise<number> {
	let total = 0;
	let cursor: string | undefined;
	do {
		const page = await bucket.list({ cursor, limit: 1000 });
		for (const o of page.objects) total += o.size;
		cursor = page.truncated ? page.cursor : undefined;
	} while (cursor);
	return total;
}

/** Can `add` more bytes be stored without passing the cap? Uses the larger of the database's count and the last measurement. */
export async function canStore(db: D1Database, add: number): Promise<boolean> {
	const measured = Number((await getMeta(db, "r2_bytes")) ?? 0);
	const used = Math.max(await recordedBytes(db), measured);
	return used + add <= CAP_BYTES;
}

export interface Mailer {
	send(subject: string, text: string): Promise<void>;
}

export function gb(n: number): string {
	return `${(n / GB).toFixed(2)} GB`;
}

/** The daily check: measure, remember, and email once per warning level reached. Returns what it did. */
export async function dailyStorageCheck(db: D1Database, bucket: R2Bucket, mailer: Mailer | null): Promise<{ bytes: number; emailed: number | null }> {
	const bytes = await measureBucket(bucket);
	await setMeta(db, "r2_bytes", String(bytes));
	const warned = Number((await getMeta(db, "r2_warned_level")) ?? 0);
	const level = [...WARN_LEVELS].reverse().find((l) => bytes >= l) ?? 0;
	if (level <= warned) {
		// Below a level that was warned about: forget it, so crossing it again warns again.
		if (level < warned) await setMeta(db, "r2_warned_level", String(level));
		return { bytes, emailed: null };
	}
	const atCap = level >= CAP_BYTES;
	const subject = atCap
		? `Portable Parts Cloud: storage is full (${gb(bytes)} of ${gb(FREE_ALLOWANCE)})`
		: `Portable Parts Cloud: storage at ${gb(bytes)} of the free ${gb(FREE_ALLOWANCE)}`;
	const text = [
		`Portable Parts Cloud's R2 storage is at ${gb(bytes)}.`,
		``,
		`The free R2 allowance is ${gb(FREE_ALLOWANCE)}. New uploads are refused once storage reaches ${gb(CAP_BYTES)}, so it never goes over and you aren't charged.`,
		atCap
			? `Storage has reached that limit: uploads are being refused now. Free up space (deleted parts are removed after 30 days) or raise the limit in cloud/src/storage.ts.`
			: `You'll get another email at the next level (${WARN_LEVELS.filter((l) => l > level).map(gb).join(", ")}).`,
		``,
		`Checked ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC.`,
	].join("\n");
	if (!mailer) {
		console.log("storage warning (no mailer bound):", subject);
		return { bytes, emailed: null };
	}
	await mailer.send(subject, text);
	await setMeta(db, "r2_warned_level", String(level));
	return { bytes, emailed: level };
}
