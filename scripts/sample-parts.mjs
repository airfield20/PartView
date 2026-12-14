/**
 * Test parts for manual QA, in the header's Test parts menu. Only the list is in the app; the files
 * are loaded by URL from test-parts/ next to the Portable Parts page (so they don't add to its size).
 * The site folder (scripts/make-site.mjs) carries them; the dev server serves them from test-files/.
 */
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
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
  {
    name: 'flange_mm_AP242.step',
    id: 'flange-with-prints',
    group: 'Parts with prints (M9)',
    label: 'Flange + 2-page PDF + DXF + scanned print + drawing made from the model',
    with: ['prints/flange_drawing.pdf', 'prints/flange_drawing.dxf', 'prints/flange_print.jpg', 'prints/Flange drawing.drawing.json'],
  },
  {
    name: 'showcase/nist_ftc_10_housing.step',
    id: 'nist-housing',
    group: 'Showcase (home page)',
    label: 'NIST FTC 10 housing + its 5-page NIST drawing',
    with: ['showcase/nist_ftc_10_drawing.pdf'],
  },
  { name: 'showcase/rebot_rotator_link.step', group: 'Showcase (home page)', label: 'reBot arm rotator link (machined)' },
  { name: 'prints/flange_drawing.pdf', group: 'Prints only (no model)', label: 'Flange drawing, 2-page PDF (A3)' },
  { name: 'prints/flange_drawing.dxf', group: 'Prints only (no model)', label: 'Flange drawing, DXF at 1:1 mm' },
  { name: 'prints/flange_print.jpg', group: 'Prints only (no model)', label: 'Scanned print, JPEG 2481 × 1754' },
  { name: 'measure/rounded_plate_mm.step', group: 'Measuring', label: 'Plate with R5 corners (sharp corners at 60 × 40)' },
  { name: 'bad_truncated.step', group: 'Bad files (error messages)', label: 'Damaged STEP (cut in half)' },
  { name: 'bad_not_step.step', group: 'Bad files (error messages)', label: 'Text file named .step' },
  { name: 'bad_empty.step', group: 'Bad files (error messages)', label: 'Empty file' },
];

/** Where the test files sit, next to the Portable Parts page: test-parts/<name>. */
export const SAMPLE_DIR = 'test-parts';

/** The menu list, embedded in the app (tiny); the files themselves are loaded by URL. */
export function samplesJson() {
  return JSON.stringify(SAMPLE_PARTS);
}

/** Copy every test file to <dest>/test-parts/, keeping sub-folders (prints/, measure/). */
export function copySampleFiles(dest) {
  const dir = new URL('../test-files/', import.meta.url);
  const names = new Set(SAMPLE_PARTS.flatMap((p) => [p.name, ...(p.with ?? [])]));
  for (const n of names) {
    const to = join(dest, SAMPLE_DIR, n);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(fileURLToPath(new URL(n, dir)), to);
  }
  return [...names];
}
