/**
 * Part versions and storage cleanup (owner, 2026-12-15).
 *
 * - Saving edits makes a new version under the same link. The free plan keeps the current version
 *   only; Pro keeps the last 10, plus any version marked to keep permanently (plan §9).
 * - Every day, deleted parts (after 30 days, plan §4) and expired free parts lose their files and
 *   their rows, so their bytes stop counting toward the storage cap.
 */
export const DAY = 86_400_000;
export const DELETED_GRACE = 30 * DAY;
/** Parts removed per daily run; one R2 call deletes up to 1,000 objects. */
const PURGE_BATCH = 200;

async function removeObjects(bucket: R2Bucket, keys: string[]): Promise<void> {
	for (let i = 0; i < keys.length; i += 1000) await bucket.delete(keys.slice(i, i + 1000));
}

/** Keep the current version, versions kept permanently, and the newest others up to `keep` in all. */
export async function pruneVersions(db: D1Database, bucket: R2Bucket, partId: string, keep: number): Promise<number> {
	const part = await db.prepare("SELECT current_version FROM parts WHERE id = ?").bind(partId).first<{ current_version: number }>();
	if (!part) return 0;
	const { results } = await db.prepare("SELECT n, r2_key, pinned FROM versions WHERE part_id = ? ORDER BY n DESC").bind(partId).all<{ n: number; r2_key: string; pinned: number }>();
	let room = Math.max(0, keep - 1); // the current version always stays
	const drop = results.filter((v) => {
		if (v.n === part.current_version || v.pinned) return false;
		if (room > 0) { room--; return false; }
		return true;
	});
	if (!drop.length) return 0;
	await removeObjects(bucket, drop.map((v) => v.r2_key));
	await db.batch(drop.map((v) => db.prepare("DELETE FROM versions WHERE part_id = ? AND n = ?").bind(partId, v.n)));
	return drop.length;
}

/** Remove deleted (past the grace period) and expired parts: their stored files, versions, thumbnails and rows. */
export async function purgeParts(db: D1Database, bucket: R2Bucket, now = Date.now()): Promise<{ parts: number; files: number }> {
	const { results: parts } = await db.prepare(`
		SELECT id FROM parts
		WHERE (deleted_at IS NOT NULL AND deleted_at <= ?) OR (expires_at IS NOT NULL AND expires_at <= ?)
		LIMIT ?
	`).bind(now - DELETED_GRACE, now, PURGE_BATCH).all<{ id: string }>();
	if (!parts.length) return { parts: 0, files: 0 };
	const ids = parts.map((p) => p.id);
	const marks = ids.map(() => "?").join(",");
	const { results: versions } = await db.prepare(`SELECT r2_key FROM versions WHERE part_id IN (${marks})`).bind(...ids).all<{ r2_key: string }>();
	// Files first: if this run stops part-way, the rows remain and the next run tries again.
	await removeObjects(bucket, versions.map((v) => v.r2_key));
	await db.batch([
		db.prepare(`DELETE FROM versions WHERE part_id IN (${marks})`).bind(...ids),
		db.prepare(`DELETE FROM part_thumbnails WHERE part_id IN (${marks})`).bind(...ids),
		db.prepare(`DELETE FROM parts WHERE id IN (${marks})`).bind(...ids),
	]);
	return { parts: ids.length, files: versions.length };
}

/** Stored files checked per daily run (one R2 list page). */
const SWEEP_PAGE = 1000;
/** Uploads write the file a moment before its row: leave anything younger than a day alone. */
const SWEEP_MIN_AGE = DAY;

/**
 * Deletes stored files that no version points to (the 2026-12-15 move to WorkOS deleted every row,
 * and a failed write can leave one behind). One list page per run; where it stopped is kept in
 * `meta`, so a large bucket is covered over several days.
 */
export async function sweepOrphans(db: D1Database, bucket: R2Bucket, now = Date.now()): Promise<{ checked: number; deleted: number }> {
	const saved = await db.prepare("SELECT value FROM meta WHERE key = 'orphan_cursor'").first<{ value: string }>();
	const page = await bucket.list({ prefix: "parts/", limit: SWEEP_PAGE, cursor: saved?.value || undefined });
	const old = page.objects.filter((o) => now - o.uploaded.getTime() > SWEEP_MIN_AGE).map((o) => o.key);
	const known = new Set<string>();
	for (let i = 0; i < old.length; i += 90) {
		const chunk = old.slice(i, i + 90);
		const { results } = await db.prepare(`SELECT r2_key FROM versions WHERE r2_key IN (${chunk.map(() => "?").join(",")})`).bind(...chunk).all<{ r2_key: string }>();
		for (const r of results) known.add(r.r2_key);
	}
	const orphans = old.filter((k) => !known.has(k));
	await removeObjects(bucket, orphans);
	const next = page.truncated ? page.cursor : "";
	await db.prepare("INSERT INTO meta (key, value, updated_at) VALUES ('orphan_cursor', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(next, now).run();
	return { checked: page.objects.length, deleted: orphans.length };
}
