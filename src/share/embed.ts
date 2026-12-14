/**
 * M12, embeds (spec: Embedding). Portable Parts ships as one HTML file, so the embed view is a query on
 * that page instead of a /embed route: PortableParts.ppart.html?embed#1.<payload>. It opens in View
 * mode with a compact toolbar and an "Open full screen" button.
 */
import { escapeHtml } from './clipboard';

const PARAM = 'embed';

/** Is this page the embed view (?embed)? */
export function isEmbedUrl(search: string): boolean {
  return new URLSearchParams(search).has(PARAM);
}

/** Split an address into its page, its query parameters (without embed) and its fragment. */
function parts(href: string): { page: string; params: string[]; hash: string } {
  const hashAt = href.indexOf('#');
  const hash = hashAt < 0 ? '' : href.slice(hashAt);
  const noHash = hashAt < 0 ? href : href.slice(0, hashAt);
  const q = noHash.indexOf('?');
  const page = q < 0 ? noHash : noHash.slice(0, q);
  const params = (q < 0 ? '' : noHash.slice(q + 1)).split('&').filter((p) => p && decodeURIComponent(p.split('=')[0]) !== PARAM);
  return { page, params, hash };
}

/** The embed view's address for a package: this page with ?embed, and the package's fragment. */
export function embedSrc(pageHref: string, fragment: string): string {
  const { page, params } = parts(pageHref);
  return `${page}?${[...params, PARAM].join('&')}#${fragment}`;
}

/** The full app for the part an embed shows: the same address without ?embed. */
export function fullAppUrl(href: string): string {
  const { page, params, hash } = parts(href);
  return `${page}${params.length ? `?${params.join('&')}` : ''}${hash}`;
}

/** Spec: Copy embed code produces an iframe, full width, 480 px high, allowed to go full screen, loaded lazily. */
export function embedCode(src: string, title: string): string {
  return `<iframe src="${escapeHtml(src)}" title="${escapeHtml(title)}" width="100%" height="480" style="border:0" allow="fullscreen" loading="lazy"></iframe>`;
}
