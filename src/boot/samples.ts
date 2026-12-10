/**
 * Test parts carried inside the app for manual QA (see scripts/sample-parts.mjs).
 * Unpacked on first use; each opens through the normal file path, exactly like a dropped file.
 */
import samplesUrl from 'virtual:sample-parts';

export interface SamplePart {
  name: string;
  label: string;
  group: string;
  text: string;
}

let loading: Promise<SamplePart[]> | null = null;

async function gunzipToText(bytes: Uint8Array): Promise<string> {
  const buf = await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  return new TextDecoder('latin1').decode(buf);
}

export function loadSamples(): Promise<SamplePart[]> {
  loading ??= (async () => {
    let bytes: Uint8Array;
    if (samplesUrl) {
      const res = await fetch(new URL(samplesUrl, document.baseURI));
      bytes = new Uint8Array(await res.arrayBuffer());
      if (!(bytes[0] === 0x1f && bytes[1] === 0x8b)) return JSON.parse(new TextDecoder('latin1').decode(bytes)) as SamplePart[];
    } else {
      const b64 = document.getElementById('sample-parts')?.textContent?.trim();
      if (!b64) return [];
      bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    }
    return JSON.parse(await gunzipToText(bytes)) as SamplePart[];
  })();
  loading.catch(() => (loading = null));
  return loading;
}

/** A sample as a File, so it takes the same path as a dropped or picked file. */
export function sampleFile(p: SamplePart): File {
  const bytes = Uint8Array.from(p.text, (c) => c.charCodeAt(0));
  return new File([bytes], p.name, { type: 'application/step' });
}
