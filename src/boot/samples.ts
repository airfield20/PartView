/**
 * Test parts carried inside the app for manual QA (see scripts/sample-parts.mjs).
 * Unpacked on first use; each opens through the normal file path, exactly like a dropped file.
 */
import samplesUrl from 'virtual:sample-parts';

export interface SamplePart {
  name: string;
  /** Unique key when one file appears in more than one entry. */
  id?: string;
  label: string;
  group: string;
  /** More files opened together with this one (a part's prints). */
  with?: string[];
}

interface Packed {
  files: Record<string, string>;
  parts: SamplePart[];
}

let files: Record<string, string> = {};

let loading: Promise<SamplePart[]> | null = null;

async function gunzipToText(bytes: Uint8Array): Promise<string> {
  const buf = await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  return bytesToLatin1(new Uint8Array(buf));
}

/** Bytes → a string with one char per byte. (TextDecoder('latin1') is really windows-1252, which
 * changes bytes 0x80–0x9F and so corrupts binary files such as JPEGs.) */
function bytesToLatin1(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return s;
}

export function loadSamples(): Promise<SamplePart[]> {
  loading ??= (async () => {
    let bytes: Uint8Array;
    if (samplesUrl) {
      const res = await fetch(new URL(samplesUrl, document.baseURI));
      bytes = new Uint8Array(await res.arrayBuffer());
      if (!(bytes[0] === 0x1f && bytes[1] === 0x8b)) return unpack(JSON.parse(bytesToLatin1(bytes)) as Packed);
    } else {
      const b64 = document.getElementById('sample-parts')?.textContent?.trim();
      if (!b64) return [];
      bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    }
    return unpack(JSON.parse(await gunzipToText(bytes)) as Packed);
  })();
  loading.catch(() => (loading = null));
  return loading;
}

function unpack(p: Packed): SamplePart[] {
  files = p.files;
  return p.parts;
}

const baseName = (n: string) => n.slice(n.lastIndexOf('/') + 1);

function fileOf(name: string): File {
  const text = files[name] ?? '';
  const bytes = Uint8Array.from(text, (c) => c.charCodeAt(0));
  return new File([bytes], baseName(name), { type: 'application/octet-stream' });
}

/** A sample as Files (the part, then its prints), so it takes the same path as dropped files. */
export function sampleFiles(p: SamplePart): File[] {
  return [p.name, ...(p.with ?? [])].map(fileOf);
}

/** The test id of a sample's menu button. */
export const sampleKey = (p: SamplePart) => p.id ?? baseName(p.name);
