/**
 * Where Portable Parts Cloud lives (plan/Portable Parts Cloud - Plan.md §3). The app only talks to
 * the cloud from our own sites: on the cloud's own pages the API is the same origin; on
 * portable.parts it's the cloud's address. Anywhere else (a .ppart.html opened from disk or
 * someone's server) the app never contacts the cloud.
 */
export const CLOUD_HOSTS = ['cloud.portable.parts', 'cloud-staging.portable.parts'];
export const APP_HOSTS = ['portable.parts', 'www.portable.parts'];

/** The cloud people sign in to today. cloud.portable.parts shows "coming soon" until launch. */
export const CLOUD_URL = 'https://cloud-staging.portable.parts';

export function onCloudSite(loc: Location = location): boolean {
  return CLOUD_HOSTS.includes(loc.hostname);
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
