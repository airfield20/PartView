/**
 * "A newer version exists" (owner, 2026-12-15). A .ppart.html downloaded from Portable Parts Cloud carries
 * its part's link and the stored version's SHA-256 (manifest.cloud). When it's opened online, it asks the
 * Cloud for the current version's fingerprint, and says so if the Cloud has a newer one. This is the one
 * request a copy opened off our sites makes to the Cloud: no cookies, no part data, only the fingerprint
 * of a public part (private parts answer "not found" and nothing is shown). The Worker logs nothing.
 */
import type { Manifest } from '../store/state';

/** The part's link when the Cloud has a newer version than this copy, else null. */
export async function newerInCloud(manifest: Manifest, signal?: AbortSignal): Promise<string | null> {
  const c = manifest.cloud;
  if (!c || typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  const url = new URL(c.url);
  const id = url.pathname.split('/').pop();
  try {
    const r = await fetch(`${url.origin}/api/parts/${id}/latest`, { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal });
    if (!r.ok) return null;
    const { sha } = (await r.json()) as { sha?: string };
    return sha && sha !== c.sha ? c.url : null;
  } catch {
    return null;
  }
}
