/** Can candidate C also produce the display mesh, and how fast, compared with occt-import-js? */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const dir = '/home/claude/spike/node_modules/replicad-opencascadejs/dist/';
const { default: init } = await import(dir + 'replicad_single.js');
const t0 = performance.now();
const oc = await init({ wasmBinary: readFileSync(dir + 'replicad_single.wasm') });
console.log('C init', Math.round(performance.now() - t0), 'ms');
const require = createRequire(import.meta.url);
const oij = await require('/home/claude/cad-share-viewer/node_modules/occt-import-js')();
const files = ['/home/claude/cad-share-viewer/test-files/flange_mm_AP242.step', '/home/claude/cad-share-viewer/test-files/plate_400_holes_mm.step', '/home/claude/realstep/corpus/fcl-commercial__MIT_E_Vent_Pre_Production_Model.step', '/home/claude/realstep/corpus/fcl-freecad__Sprocket_ISO606_simplex_8x3_0_z38.step'];
for (const f of files) {
  const bytes = readFileSync(f);
  const a = performance.now();
  oc.FS.writeFile('/m.step', bytes);
  const rd = new oc.STEPControl_Reader(); rd.ReadFile('/m.step'); rd.TransferRoots(new oc.Message_ProgressRange());
  const shape = rd.OneShape();
  const b = performance.now();
  // Same chord error as the app: 0.1 % of the bounding box diagonal.
  const box = new oc.Bnd_Box(); oc.BRepBndLib.Add(shape, box, true);
  const diag = Math.sqrt(box.SquareExtent());
  new oc.BRepMesh_IncrementalMesh(shape, diag * 0.001, false, 0.5, false);
  const c = performance.now();
  let tris = 0, nodes = 0, faces = 0;
  const pos = [], idx = [];
  const ex = new oc.TopExp_Explorer(shape, oc.TopAbs_ShapeEnum.TopAbs_FACE, oc.TopAbs_ShapeEnum.TopAbs_SHAPE);
  for (; ex.More(); ex.Next()) {
    const face = oc.TopoDS.Face(ex.Current());
    const loc = new oc.TopLoc_Location();
    const tri = oc.BRep_Tool.Triangulation(face, loc, 0);
    faces++;
    if (!tri) continue;
    const base = pos.length / 3, tr = loc.Transformation();
    for (let i = 1; i <= tri.NbNodes(); i++) { const p = tri.Node(i).Transformed(tr); pos.push(p.X(), p.Y(), p.Z()); p.delete(); }
    for (let i = 1; i <= tri.NbTriangles(); i++) { const t = tri.Triangle(i); idx.push(base + t.Value(1) - 1, base + t.Value(2) - 1, base + t.Value(3) - 1); t.delete(); }
    nodes += tri.NbNodes(); tris += tri.NbTriangles();
    loc.delete();
  }
  const d = performance.now();
  const e = performance.now();
  const r = oij.ReadStepFile(new Uint8Array(bytes), { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.5 });
  const g = performance.now();
  const oijTris = r.meshes.reduce((s, m) => s + m.index.array.length / 3, 0);
  console.log(f.split('/').pop().slice(0, 40).padEnd(40), `C: read ${Math.round(b - a)} + mesh ${Math.round(c - b)} + extract ${Math.round(d - c)} = ${Math.round(d - a)} ms, ${tris} tris, ${faces} faces | occt-import-js: ${Math.round(g - e)} ms, ${oijTris} tris`);
  rd.delete();
}
