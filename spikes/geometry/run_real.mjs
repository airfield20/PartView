/** Run a candidate over a folder of STEP files against ground truth from tools/m0_ground_truth.py. */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { score } from './compare.mjs';
const [candPath, dir, gtDir] = process.argv.slice(2);
const cand = await import(candPath);
const rows = [];
for (const f of readdirSync(dir).filter((n) => /\.st(e)?p$/i.test(n)).sort()) {
  const gtFile = `${gtDir}/${f.replace(/\.[^.]+$/, '')}.geom.json`;
  if (!existsSync(gtFile)) continue;
  const truth = JSON.parse(readFileSync(gtFile, 'utf8'));
  if (truth.faces.length === 0) continue; // assembly files that only reference other files
  const t0 = performance.now();
  let res;
  try { res = await cand.extract(readFileSync(`${dir}/${f}`)); } catch (e) { rows.push({ file: f, error: String(e.message ?? e).slice(0, 120) }); continue; }
  const ms = Math.round(performance.now() - t0);
  const sc = score(truth, res.faces);
  // Analytic faces only (plane/cylinder/cone/sphere/torus) are measurable; free-form faces are checked for type only.
  rows.push({ file: f, ms, ...sc, meta: res.meta });
}
console.log(JSON.stringify({ candidate: cand.name, rows }));
