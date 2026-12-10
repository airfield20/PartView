/**
 * Test parts carried inside the app for manual QA (no unzipping or uploading needed).
 * Packed as one gzip-compressed JSON array of { name, label, group, text }. The hosted build serves
 * it as an asset; the single-file build embeds it as base64 in <script id="sample-parts">.
 */
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

export const SAMPLE_PARTS = [
  { name: 'cube_hole_AP214IS.step', group: 'Parts', label: '50 mm cube, Ø20 through hole (AP214)' },
  { name: 'cube_hole_AP242DIS.step', group: 'Parts', label: 'Same cube (AP242)' },
  { name: 'flange_mm_AP242.step', group: 'Parts', label: 'Flange: 6 × Ø8 countersunk holes, chamfer' },
  { name: 'bracket_inch_AP214.step', group: 'Parts', label: 'L-bracket in inches, 0.125 in fillet' },
  { name: 'shaft_mm_AP203.step', group: 'Parts', label: 'Turned shaft, R1 fillets (AP203)' },
  { name: 'spike_mixed_mm.step', group: 'Parts', label: 'Sphere, torus, free-form loft, tilted cylinder' },
  { name: 'colored_block_AP214.step', group: 'Parts', label: 'Coloured block: blue body, red top, green hole' },
  { name: 'two_bodies_AP242.step', group: 'Parts', label: 'Two bodies, two colours (AP242)' },
  { name: 'plate_400_holes_mm.step', group: 'Parts', label: '1.6 MB plate with 400 holes (load time)' },
  { name: 'bad_truncated.step', group: 'Bad files (error messages)', label: 'Damaged STEP (cut in half)' },
  { name: 'bad_not_step.step', group: 'Bad files (error messages)', label: 'Text file named .step' },
  { name: 'bad_empty.step', group: 'Bad files (error messages)', label: 'Empty file' },
];

let cached = null;
export function samplePartsGzip() {
  if (cached) return cached;
  const dir = new URL('../test-files/', import.meta.url);
  const parts = SAMPLE_PARTS.map((p) => ({ ...p, text: readFileSync(fileURLToPath(new URL(p.name, dir)), 'latin1') }));
  cached = gzipSync(Buffer.from(JSON.stringify(parts), 'latin1'), { level: 9 });
  return cached;
}
