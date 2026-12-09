/** Node-only helpers for the geometry spike scripts. */
import { readFileSync } from 'node:fs';
export { score } from './compare.mjs';
export const CORPUS = ['cube_hole_AP214IS', 'cube_hole_AP242DIS', 'bracket_inch_AP214', 'flange_mm_AP242', 'shaft_mm_AP203', 'spike_mixed_mm', 'plate_400_holes_mm'];
export const gt = (root, name) => JSON.parse(readFileSync(`${root}/test-files/expected/${name}.geom.json`, 'utf8'));
