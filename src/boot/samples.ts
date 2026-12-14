/**
 * Test parts for manual QA (the header's Test parts menu). Only the list is in the app; each file
 * loads by URL from test-parts/ next to the Portable Parts page, as a linked file (M13), so the parts
 * don't add to the app's size. HTML exports carry no list, so they have no menu.
 */
import list from 'virtual:sample-parts';

export interface SamplePart {
  name: string;
  /** Unique key when one file appears in more than one entry. */
  id?: string;
  label: string;
  group: string;
  /** More files opened together with this one (a part's prints). */
  with?: string[];
}

/** The folder the test files sit in, next to the page. */
export const SAMPLE_DIR = 'test-parts';

let parts: SamplePart[] | null = null;

export function loadSamples(): Promise<SamplePart[]> {
  if (!parts) {
    if (list) parts = list as SamplePart[];
    else {
      const json = document.getElementById('sample-parts')?.textContent?.trim();
      try {
        parts = json ? (JSON.parse(json) as SamplePart[]) : [];
      } catch {
        parts = [];
      }
    }
  }
  return Promise.resolve(parts);
}

const baseName = (n: string) => n.slice(n.lastIndexOf('/') + 1);

/** The links a sample opens (the part, then its prints): test-parts/<name>, each part encoded. */
export function sampleLinks(p: SamplePart): string[] {
  return [p.name, ...(p.with ?? [])].map((n) => `${SAMPLE_DIR}/${n.split('/').map(encodeURIComponent).join('/')}`);
}

/** The test id of a sample's menu button. */
export const sampleKey = (p: SamplePart) => p.id ?? baseName(p.name);
