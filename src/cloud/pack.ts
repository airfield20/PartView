/**
 * Packing parts for the cloud. R2 holds only package bytes (plan §3), so every upload is a
 * package: the open part (the same contents as a Share link, linked files packed in), a
 * .ppart.html file's package, or a package made from loose files (STEP plus prints).
 *
 * The content key (SHA-256 of each file's name and bytes, in order) says whether a part is
 * already in the owner's cloud, however it was packed.
 */
import type { Manifest, ManifestFile, State } from '../store/state';
import type { Brand } from '../branding/brand';
import { fileContent } from '../store/content';
import { decodeInWorker, encodeInWorker } from '../codec/client';
import { bytesFromFragment, fragmentFor } from '../codec/codec';
import type { CloudMe } from './api';
import type { ThumbnailSource } from './thumbnail';

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

export async function contentKey(files: { name: string; bytes: Uint8Array }[]): Promise<string> {
  const lines: string[] = [];
  for (const f of files) lines.push(`${f.name}\n${hex(await crypto.subtle.digest('SHA-256', f.bytes as BufferSource))}\n`);
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(lines.join(''))));
}

export type PackedFileType = 'step' | 'pdf' | 'dxf' | 'image';

export function fileTypeOf(name: string): PackedFileType | null {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (ext === 'step' || ext === 'stp') return 'step';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'dxf') return 'dxf';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return 'image';
  return null;
}

const TYPE_NAME: Record<PackedFileType, string> = { step: 'STEP files', pdf: 'PDFs', dxf: 'DXF files', image: 'Images' };
const mb = (n: number) => `${Math.round(n / 1_000_000)} MB`;

export function fileSizeProblem(file: Pick<ManifestFile, 'name' | 'type' | 'bytes'>, limits: CloudMe['limits']): string | null {
  const type = fileTypeOf(file.name) ?? file.type;
  if (type !== 'step' && type !== 'image' && type !== 'pdf' && type !== 'dxf') return null;
  if (file.bytes <= limits[type]) return null;
  return `${file.name}: ${TYPE_NAME[type]} can be up to ${mb(limits[type])} on your plan.`;
}

export interface Packed {
  bytes: Uint8Array;
  title: string;
  key: string;
}

/** Check loose files against the plan before packing: one STEP at most, known types, per-type sizes. */
export function checkLooseFiles(files: File[], limits: CloudMe['limits'] | null): string[] {
  const problems: string[] = [];
  let steps = 0;
  for (const f of files) {
    const t = fileTypeOf(f.name);
    if (!t) {
      problems.push(`${f.name}: not a STEP, PDF, DXF or image file.`);
      continue;
    }
    if (t === 'step') steps++;
    const problem = limits && fileSizeProblem({ name: f.name, type: t, bytes: f.size }, limits);
    if (problem) problems.push(problem);
  }
  if (steps > 1) problems.push('A part has one STEP model. Upload each STEP as its own part.');
  if (files.length === 0) problems.push('Add a STEP model or a print.');
  return problems;
}

/** A package made from loose files: the STEP (if any) and its prints, no callouts. */
export async function packLooseFiles(files: File[], title?: string, brand?: Brand): Promise<Packed> {
  const sorted = [...files].sort((a, b) => Number(fileTypeOf(b.name) === 'step') - Number(fileTypeOf(a.name) === 'step'));
  const step = sorted.find((f) => fileTypeOf(f.name) === 'step');
  const name = title?.trim() || (step ?? sorted[0]).name.replace(/\.[^.]+$/, '');
  const entries: ManifestFile[] = sorted.map((f, i) => ({ id: `f${i + 1}`, name: f.name, type: fileTypeOf(f.name)!, bytes: f.size }));
  const manifest: Manifest = { v: 1, title: name, brand, units: { display: 'mm', decimals: 3 }, files: entries, views: [], callouts: [], replies: [] };
  const contents = await Promise.all(sorted.map(async (f, i) => ({ id: `f${i + 1}`, bytes: await f.arrayBuffer() })));
  const key = await contentKey(await Promise.all(sorted.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))));
  const result = await encodeInWorker(manifest, contents);
  return { bytes: bytesFromFragment(result.fragment)!, title: name, key };
}

/** The package inside a .ppart.html (or older .PartView.html) file, with its title. */
export function packageFromPpartHtml(html: string): { bytes: Uint8Array; title: string } | null {
  // Both the inline exporter and a template comment contain example tags.
  // Match only package text, including legacy bare base64 and mail-wrapped data.
  const m = /<script\b[^>]*\sid=["']pkg["'][^>]*>((?:\s*\d+\.)?[\w+/=\s-]+)<\/script\s*>/i.exec(html);
  const text = m?.[1].trim();
  if (!text) return null;
  const bytes = bytesFromFragment(/^\d+\./.test(text) ? text : `1.${text}`);
  if (!bytes) return null;
  const title = (/<title>([^<]*)<\/title>/i.exec(html)?.[1] ?? '').replace(/^3D Model (Author|Machinist) View - /, '').trim();
  return { bytes, title };
}

/** The content key of a package (unpacked in the codec worker). */
export async function keyOfPackage(bytes: Uint8Array, limits: CloudMe['limits']): Promise<{ key: string; title: string; sources: ThumbnailSource[] }> {
  const d = await decodeInWorker(fragmentFor(bytes));
  // The decoder has verified each embedded file's byte count against its manifest.
  for (const file of d.manifest.files) {
    const problem = fileSizeProblem(file, limits);
    if (problem) throw new Error(problem);
  }
  const byId = new Map(d.files.map((f) => [f.id, f.bytes]));
  const sources = d.manifest.files.filter((f) => byId.has(f.id)).map((f) => ({ name: f.name, type: f.type, data: byId.get(f.id)! }));
  const files = sources.map((f) => ({ name: f.name, bytes: new Uint8Array(f.data) }));
  return { key: await contentKey(files), title: d.manifest.title, sources };
}

/** The content key of the part open in the app. */
export async function keyOfOpenPart(state: State): Promise<string | null> {
  const files: { name: string; bytes: Uint8Array }[] = [];
  for (const f of state.manifest.files) {
    const blob = fileContent.get(f.id);
    if (!blob || state.loaded[f.id]?.status === 'error') continue;
    files.push({ name: f.name, bytes: new Uint8Array(await blob.arrayBuffer()) });
  }
  return files.length ? contentKey(files) : null;
}

/** The open part as a package, like a Share link but with linked files packed in. */
export async function packOpenPart(state: State, title: string, start: { cam: [number, number, number]; target: [number, number, number]; ortho: boolean } | null, defaults?: Brand | null): Promise<Packed> {
  const m = state.manifest;
  const parts = m.files.filter((f) => fileContent.get(f.id) && state.loaded[f.id]?.status !== 'error');
  const manifest: Manifest = {
    v: 1,
    title: title.trim() || 'Untitled',
    units: { ...state.sessionUnits },
    files: parts.map((f) => ({ id: f.id, name: f.name, type: f.type, bytes: f.bytes })),
    ...(m.defaultView && parts.some((f) => f.id === m.defaultView || m.defaultView === 'model') ? { defaultView: m.defaultView, ...(m.defaultSplit ? { defaultSplit: true } : {}) } : {}),
    views: m.views ?? [],
    ...(start ? { start: { name: 'Opening view', ...start } } : {}),
    callouts: m.callouts ?? [],
    ...(m.notepad ? { notepad: m.notepad } : {}),
    brand: m.brand ?? (state.partSource === 'files' ? defaults ?? undefined : undefined),
    ...(m.origin ? { origin: m.origin } : {}),
    ...(m.showcase ? { showcase: true } : {}),
    replies: [],
  };
  const contents = await Promise.all(parts.map(async (f) => ({ id: f.id, bytes: await fileContent.get(f.id)!.arrayBuffer() })));
  const key = await contentKey(await Promise.all(parts.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await fileContent.get(f.id)!.arrayBuffer()) }))));
  const result = await encodeInWorker(manifest, contents);
  return { bytes: bytesFromFragment(result.fragment)!, title: manifest.title, key };
}
