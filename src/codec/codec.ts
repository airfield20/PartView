/**
 * codec: package container, compression and base64url (plan: codec module, created in M5).
 *
 *   encode: manifest + files → container → compress (Brotli, or deflate-raw) → 2-byte header → base64url
 *   decode: the same in reverse, with readable errors for damaged or cut-off links.
 *
 * Pure apart from the injected compressors, so it runs in the codec worker and in Node tests alike.
 * Encryption (M6) goes between compression and the header.
 */
import { brandJson, parseBrand } from '../ui/brand';
import type { Manifest, ManifestFile, SavedView } from '../store/state';
import { calloutJson, parseCallouts } from '../callouts/model';
import { linkOk } from '../share/fingerprint';
import { decodeBase64url, encodeBase64url } from './base64url';
import { buildContainer, parseContainer } from './container';
import { CODEC, HEADER_BYTES, PackageError, readHeader, writeHeader, type CodecId, type Header } from './header';

export interface Compressor {
  compress(data: Uint8Array, quality: number): Promise<Uint8Array>;
  decompress(data: Uint8Array): Promise<Uint8Array>;
}
export type Compressors = Partial<Record<CodecId, Compressor>>;

export interface PackageContent {
  manifest: Manifest;
  /** Bytes of the embedded files, keyed by manifest file id (files with a url have none). */
  files: Map<string, Uint8Array>;
}

export interface EncodeOptions {
  codec: CodecId;
  /** Brotli quality (0–11); ignored by deflate. */
  quality?: number;
}

/** Fragment prefix: format version and a dot, e.g. "#1.<payload>" (spec: Link mode). */
export const FRAGMENT_PREFIX = '1.';

const IMAGE = /\.(png|jpe?g|webp|gif)$/i;

/** Manifest JSON with a fixed key order, so the same package always encodes the same way. */
export function manifestJson(m: Manifest): string {
  const file = (f: ManifestFile) => {
    const o: Record<string, unknown> = { id: f.id, name: f.name, type: f.type, bytes: f.bytes };
    if (f.sha256) o.sha256 = f.sha256;
    if (f.url) o.url = f.url;
    if (f.url && f.fp) o.fp = f.fp;
    return o;
  };
  const view = (v: SavedView) => ({ name: v.name, cam: v.cam, target: v.target, ortho: v.ortho });
  const o: Record<string, unknown> = {
    v: 1,
    title: m.title,
    units: { display: m.units.display, decimals: m.units.decimals },
    files: m.files.map(file),
    views: (m.views ?? []).map(view),
  };
  // M8 fields only when set, so M5-style packages encode exactly as before.
  if (m.start) o.start = view(m.start);
  o.callouts = (m.callouts ?? []).map(calloutJson);
  if (m.notepad) o.notepad = m.notepad;
  const brand = brandJson(m.brand);
  if (brand) o.brand = brand;
  if (m.origin) o.origin = { p: m.origin.p.map((v) => Math.round(v * 1e9) / 1e9), label: m.origin.label };
  if (m.defaultView) o.defaultView = m.defaultView;
  if (m.defaultView && m.defaultView !== 'model' && m.defaultSplit) o.defaultSplit = true;
  if (m.showcase) o.showcase = true;
  if (m.cloud) o.cloud = { url: m.cloud.url, sha: m.cloud.sha };
  o.replies = m.replies ?? [];
  return JSON.stringify(o);
}

export async function encodePackage(pkg: PackageContent, opts: EncodeOptions, compressors: Compressors): Promise<Uint8Array> {
  const comp = compressors[opts.codec];
  if (!comp) throw new PackageError(`No compressor for codec ${opts.codec}.`);
  const embedded = pkg.manifest.files.filter((f) => !f.url);
  const bytes = embedded.map((f) => {
    const b = pkg.files.get(f.id);
    if (!b) throw new PackageError(`The bytes of "${f.name}" are missing.`);
    if (b.length !== f.bytes) throw new PackageError(`"${f.name}" has ${b.length} bytes, but the manifest says ${f.bytes}.`);
    return b;
  });
  const container = buildContainer(manifestJson(pkg.manifest), bytes);
  const payload = await comp.compress(container, opts.quality ?? 11);
  const header = writeHeader({ codec: opts.codec, encrypted: false, hasImages: embedded.some((f) => IMAGE.test(f.name)) });
  const out = new Uint8Array(HEADER_BYTES + payload.length);
  out.set(header);
  out.set(payload, HEADER_BYTES);
  return out;
}

export async function decodePackage(bytes: Uint8Array, compressors: Compressors): Promise<{ header: Header; content: PackageContent }> {
  const header = readHeader(bytes);
  if (header.encrypted) throw new PackageError('This package is password-protected. Opening protected packages arrives in milestone M6.');
  const comp = compressors[header.codec];
  if (!comp) throw new PackageError(`This viewer can't decompress codec ${header.codec}.`);
  let container: Uint8Array;
  try {
    container = await comp.decompress(bytes.subarray(HEADER_BYTES));
  } catch {
    throw new PackageError('The link is damaged or cut off: its contents can’t be unpacked. Ask the sender for the link again, or for the HTML file.');
  }
  const { manifestJson: json, files } = parseContainer(container);
  const manifest = parseManifest(json);
  const embedded = manifest.files.filter((f) => !f.url);
  if (embedded.length !== files.length) throw new PackageError(`The package is damaged: it lists ${embedded.length} files but holds ${files.length}.`);
  const map = new Map<string, Uint8Array>();
  embedded.forEach((f, i) => {
    if (files[i].length !== f.bytes) throw new PackageError(`The package is damaged: "${f.name}" should have ${f.bytes} bytes but has ${files[i].length}.`);
    map.set(f.id, files[i]);
  });
  return { header, content: { manifest, files: map } };
}

/** Validates a manifest from a package, with defaults for optional fields. */
export function parseManifest(json: string): Manifest {
  let m: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  try {
    m = JSON.parse(json);
  } catch {
    throw new PackageError('The package is damaged: its contents list can’t be read.');
  }
  const bad = (what: string) => new PackageError(`The package is damaged: ${what}.`);
  if (!m || typeof m !== 'object') throw bad('no contents list');
  if (m.v !== 1) throw new PackageError(`This package's contents list has version ${m.v}, which this viewer doesn't know. Open it with the latest viewer.`);
  if (!Array.isArray(m.files)) throw bad('no file list');
  const vec3 = (v: unknown): v is [number, number, number] => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x));
  const files: ManifestFile[] = m.files.map((f: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    if (!f || typeof f.id !== 'string' || typeof f.name !== 'string' || typeof f.type !== 'string' || !Number.isInteger(f.bytes) || f.bytes < 0) throw bad('a file entry is incomplete');
    if (f.url !== undefined && (typeof f.url !== 'string' || !linkOk(f.url))) throw bad(`"${f.name}" has a file link that isn't a web address`);
    const out: ManifestFile = { id: f.id, name: f.name, type: f.type, bytes: f.bytes };
    if (typeof f.sha256 === 'string') out.sha256 = f.sha256;
    if (typeof f.url === 'string') out.url = f.url;
    if (typeof f.url === 'string' && typeof f.fp === 'string' && /^\d+-[0-9a-f]{1,14}$/.test(f.fp)) out.fp = f.fp;
    return out;
  });
  const display = m.units?.display === 'in' ? 'in' : 'mm';
  const decimals = Number.isInteger(m.units?.decimals) ? Math.max(0, Math.min(6, m.units.decimals)) : 3;
  const views = Array.isArray(m.views)
    ? m.views.filter((v: any) => v && vec3(v.cam) && vec3(v.target)).map((v: any) => ({ name: String(v.name ?? 'View'), cam: v.cam, target: v.target, ortho: !!v.ortho })) // eslint-disable-line @typescript-eslint/no-explicit-any
    : [];
  const out: Manifest = {
    v: 1,
    title: typeof m.title === 'string' && m.title.trim() ? m.title : 'Untitled',
    units: { display, decimals },
    files,
    views,
    callouts: parseCallouts(m.callouts),
    replies: Array.isArray(m.replies) ? m.replies : [],
  };
  if (m.start && vec3(m.start.cam) && vec3(m.start.target)) out.start = { name: String(m.start.name ?? 'Opening view'), cam: m.start.cam, target: m.start.target, ortho: !!m.start.ortho };
  if (typeof m.notepad === 'string' && m.notepad) out.notepad = m.notepad.slice(0, 4000);
  const brand = parseBrand(m.brand);
  if (brand) out.brand = brand;
  const z = m.origin;
  if (z && Array.isArray(z.p) && z.p.length === 3 && z.p.every((v: unknown) => typeof v === 'number' && Number.isFinite(v)))
    out.origin = { p: [z.p[0], z.p[1], z.p[2]], label: typeof z.label === 'string' ? z.label.slice(0, 80) : 'Zero' };
  if (typeof m.defaultView === 'string' && m.defaultView && (m.defaultView === 'model' || files.some((f) => f.id === m.defaultView))) out.defaultView = m.defaultView;
  if (out.defaultView && out.defaultView !== 'model' && m.defaultSplit === true) out.defaultSplit = true;
  if (m.showcase === true) out.showcase = true;
  // Only a Portable Parts Cloud part link: a copy never asks any other server.
  const c = m.cloud;
  if (c && typeof c.url === 'string' && /^https:\/\/cloud\.portable\.parts\/p\/[0-9A-Za-z]{22}$/.test(c.url) && typeof c.sha === 'string' && /^[0-9a-f]{64}$/.test(c.sha))
    out.cloud = { url: c.url, sha: c.sha };
  return out;
}

/** The fragment text for a package: "1.<base64url>". */
export function fragmentFor(bytes: Uint8Array): string {
  return FRAGMENT_PREFIX + encodeBase64url(bytes);
}

/** Package bytes from fragment text (with or without "#"), or null if the fragment isn't a package. */
export function bytesFromFragment(fragment: string): Uint8Array | null {
  const f = fragment.replace(/^#/, '').trim();
  const m = /^(\d+)\.(.*)$/s.exec(f);
  if (!m) return null;
  if (m[1] !== '1') throw new PackageError(`This link was made by a newer version of the app (link format ${m[1]}). Open it with the latest viewer.`);
  return decodeBase64url(m[2]);
}

export { CODEC, PackageError };
