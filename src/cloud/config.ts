/**
 * Where Portable Parts Cloud lives (plan/Portable Parts Cloud - Plan.md §3). The app only talks to
 * the cloud from our own sites: on the cloud's own pages the API is the same origin; on
 * portable.parts it's the cloud's address. Anywhere else (a .ppart.html opened from disk or
 * someone's server) the app never contacts the cloud, with one exception: a copy downloaded from the
 * Cloud asks whether it's still the latest version (src/cloud/latest.ts; owner, 2026-12-15).
 */
export const CLOUD_URL = 'https://cloud.portable.parts';
const CLOUD_HOST = new URL(CLOUD_URL).hostname;
export const APP_HOSTS = ['portable.parts', 'www.portable.parts'];

export function makeCloudPartUrl(folderId?: string): string {
  const params = new URLSearchParams({ 'cloud-new': '' });
  if (folderId) params.set('folder', folderId);
  return 'https://portable.parts/PortableParts.ppart.html?' + params.toString();
}

export function cloudDraft(loc: Location = location): { folderId: string | null } | null {
  if (!APP_HOSTS.includes(loc.hostname)) return null;
  const params = new URLSearchParams(loc.search);
  if (!params.has('cloud-new')) return null;
  const id = params.get('folder');
  return { folderId: id && /^[A-Za-z0-9]{22}$/.test(id) ? id : null };
}

export function onCloudSite(loc: Location = location): boolean {
  return loc.hostname === CLOUD_HOST;
}

/** The cloud API's origin for this page, or null when this page mustn't contact the cloud. */
export function cloudOrigin(loc: Location = location): string | null {
  if (onCloudSite(loc)) return loc.origin;
  if (APP_HOSTS.includes(loc.hostname)) return CLOUD_URL;
  // Tests run on a local server: they name a (mocked) cloud explicitly.
  const test = new URLSearchParams(loc.search).get('cloudapi');
  if (test && (loc.hostname === '127.0.0.1' || loc.hostname === 'localhost')) return test;
  return null;
}
