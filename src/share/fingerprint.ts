/**
 * A file's fingerprint (M13): its size and a fast 53-bit checksum, "12345-1a2b3c4d5e6f7".
 * Only for spotting that a linked file changed, not for security. Plain JS on purpose: the browser's
 * SHA-256 (crypto.subtle) isn't available on plain-http servers, where many static sites live.
 */
export function fingerprint(bytes: Uint8Array): string {
  // cyrb53 over bytes, four at a time where possible.
  let h1 = 0xdeadbeef ^ bytes.length;
  let h2 = 0x41c6ce57 ^ bytes.length;
  const n = bytes.length;
  const n4 = n - (n % 4);
  for (let i = 0; i < n4; i += 4) {
    const k = bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24);
    h1 = Math.imul(h1 ^ k, 2654435761);
    h2 = Math.imul(h2 ^ k, 1597334677);
  }
  for (let i = n4; i < n; i++) {
    h1 = Math.imul(h1 ^ bytes[i], 2654435761);
    h2 = Math.imul(h2 ^ bytes[i], 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const h = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return `${n}-${h.toString(16)}`;
}

/** A link a Portable Parts file may load a file from: relative, or http(s). Other schemes are refused. */
export function linkOk(link: string): boolean {
  const s = link.trim();
  if (!s || s !== link) return false;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(s);
  return !scheme || /^https?$/i.test(scheme[1]);
}

/** The file name a link points at: its last path part, without query or fragment. */
export function nameOfLink(link: string): string {
  const path = link.replace(/[?#].*$/, '').replace(/\/+$/, '');
  const last = path.slice(path.lastIndexOf('/') + 1);
  try {
    return decodeURIComponent(last) || 'file';
  } catch {
    return last || 'file';
  }
}
