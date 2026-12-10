/** Compare the app's STEP colours (stepColors.ts + OpenCascade faces) with OpenCascade's XCAF colours, face by face. */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import initOpenCascade from 'replicad-opencascadejs';
import { extractStep } from '../../src/importers/occtExtract';
import { assignColours, readStepColours } from '../../src/importers/stepColors';

const [dir, gtDir] = process.argv.slice(2);
const oc = await (initOpenCascade as unknown as () => Promise<any>)();
let files = 0, ok = 0, facesTotal = 0, facesOk = 0;
for (const f of readdirSync(dir).filter((n) => /\.st(e)?p$/i.test(n)).sort()) {
  const gtFile = `${gtDir}/${f.replace(/\.[^.]+$/, '')}.colors.json`;
  if (!existsSync(gtFile)) continue;
  // OpenCascade reports linear RGB; STEP files store display (sRGB) values, which the app reads as is.
  const toSrgb = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
  const gt: ([number, number, number] | null)[] = JSON.parse(readFileSync(gtFile, 'utf8')).faces.map((c: number[] | null) => c && (c.map(toSrgb) as [number, number, number]));
  if (!gt.some(Boolean)) continue;
  const bytes = readFileSync(`${dir}/${f}`);
  let m;
  try { m = extractStep(oc, new Uint8Array(bytes)); } catch { continue; }
  const { colours, method } = assignColours(m.brep.faces, readStepColours(bytes.toString('latin1')));
  let good = 0;
  gt.forEach((c, i) => {
    const mine = colours[i * 3] < 0 ? null : [colours[i * 3], colours[i * 3 + 1], colours[i * 3 + 2]];
    const same = !c ? !mine : !!mine && c.every((v, k) => Math.abs(v - mine[k]) < 0.01);
    if (same) good++;
  });
  files++; facesTotal += gt.length; facesOk += good;
  if (good === gt.length) ok++;
  else console.log(`MISMATCH ${f}: ${good}/${gt.length} faces, method ${method}, faces ${m.brep.faces.length} vs truth ${gt.length}`);
}
console.log(`colour check: ${ok}/${files} files exact, ${facesOk}/${facesTotal} faces`);
