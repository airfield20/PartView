/**
 * Read a STEP file with OpenCascade (replicad-opencascadejs build) and extract, in one pass:
 *  - the display mesh, grouped by B-rep face
 *  - every edge as a polyline that lies exactly on the mesh, and as an exact curve
 *  - exact surface data per face, curve data per edge, and vertices (the geometry module's BrepData)
 *
 * Takes the OpenCascade module as a parameter, so the same code runs in the STEP worker and in
 * Node unit tests. Lengths in mm (geometry is converted from the file's units by OpenCascade).
 */
import { addFaceSamples, type BrepData, type CurveParams, type EdgeInfo, type FaceInfo, type SurfaceParams, type Vec3, type VertexInfo } from '../geometry/brep';
import { StepImportError, type StepModel } from './stepModel';

/* eslint-disable @typescript-eslint/no-explicit-any */
type OC = any;

export interface ExtractOptions {
  /** Chord error as a fraction of the part's bounding-box diagonal (display mesh only). */
  linearDeflectionRatio?: number;
  /** Maximum angle between adjacent mesh normals, radians. */
  angularDeflection?: number;
  onStage?: (stage: 'Importing model' | 'Building view', done: number, total: number | null) => void;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec3) => Math.sqrt(dot(a, a));

/** Exact circle through three points: centre, radius and unit normal. */
export function circle3(p1: Vec3, p2: Vec3, p3: Vec3): { center: Vec3; radius: number; normal: Vec3 } {
  const a = sub(p1, p3);
  const b = sub(p2, p3);
  const axb = cross(a, b);
  const d = 2 * dot(axb, axb);
  const c = add(p3, mul(cross(sub(mul(b, dot(a, a)), mul(a, dot(b, b))), axb), 1 / d));
  return { center: c, radius: norm(sub(p1, c)), normal: mul(axb, 1 / norm(axb)) };
}

/** Position key for welding: 1e-6 mm grid. */
const key = (p: Vec3) => `${Math.round(p[0] * 1e6)},${Math.round(p[1] * 1e6)},${Math.round(p[2] * 1e6)}`;

export function extractStep(oc: OC, bytes: Uint8Array, opts: ExtractOptions = {}): Omit<StepModel, 'fileUnits'> {
  const ratio = opts.linearDeflectionRatio ?? 0.001;
  const angular = opts.angularDeflection ?? 0.5;
  const P = (p: { X(): number; Y(): number; Z(): number }): Vec3 => [p.X(), p.Y(), p.Z()];
  const trash: { delete(): void }[] = [];
  const keep = <T extends { delete(): void }>(o: T): T => (trash.push(o), o);

  try {
    // ---------- read ----------
    opts.onStage?.('Importing model', 0, null);
    oc.FS.writeFile('/in.step', bytes);
    const reader = keep(new oc.STEPControl_Reader());
    const status = reader.ReadFile('/in.step');
    if (status !== oc.IFSelect_ReturnStatus.IFSelect_RetDone) {
      throw new StepImportError("Couldn't read this STEP file. It may be damaged or incomplete; try exporting it again.");
    }
    const roots = reader.TransferRoots(keep(new oc.Message_ProgressRange()));
    const shape = reader.OneShape();
    if (!roots || shape.IsNull()) throw new StepImportError('This STEP file has no solid or surface geometry to show.');

    // ---------- mesh ----------
    const box = keep(new oc.Bnd_Box());
    oc.BRepBndLib.Add(shape, box, true);
    if (box.IsVoid()) throw new StepImportError('This STEP file has no solid or surface geometry to show.');
    const diag = Math.sqrt(box.SquareExtent());
    keep(new oc.BRepMesh_IncrementalMesh(shape, Math.max(diag * ratio, 1e-4), false, angular, false));

    // ---------- walk faces ----------
    const T = oc.GeomAbs_SurfaceType;
    const surfaceNames = new Map<unknown, FaceInfo['surface']['type']>([
      [T.GeomAbs_Plane, 'plane'],
      [T.GeomAbs_Cylinder, 'cylinder'],
      [T.GeomAbs_Cone, 'cone'],
      [T.GeomAbs_Sphere, 'sphere'],
      [T.GeomAbs_Torus, 'torus'],
      [T.GeomAbs_BSplineSurface, 'bspline'],
      [T.GeomAbs_BezierSurface, 'bezier'],
      [T.GeomAbs_SurfaceOfRevolution, 'revolution'],
      [T.GeomAbs_SurfaceOfExtrusion, 'extrusion'],
      [T.GeomAbs_OffsetSurface, 'offset'],
    ]);
    const C = oc.GeomAbs_CurveType;
    const curveNames = new Map<unknown, EdgeInfo['curve']['type']>([
      [C.GeomAbs_Line, 'line'],
      [C.GeomAbs_Circle, 'circle'],
      [C.GeomAbs_Ellipse, 'ellipse'],
      [C.GeomAbs_BSplineCurve, 'bspline'],
      [C.GeomAbs_BezierCurve, 'bezier'],
      [C.GeomAbs_Hyperbola, 'hyperbola'],
      [C.GeomAbs_Parabola, 'parabola'],
      [C.GeomAbs_OffsetCurve, 'offset'],
    ]);
    const REVERSED = oc.TopAbs_Orientation.TopAbs_REVERSED;
    const FACE = oc.TopAbs_ShapeEnum.TopAbs_FACE;
    const EDGE = oc.TopAbs_ShapeEnum.TopAbs_EDGE;
    const VERTEX = oc.TopAbs_ShapeEnum.TopAbs_VERTEX;
    const SHAPE = oc.TopAbs_ShapeEnum.TopAbs_SHAPE;

    const positions: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];
    const faceFirstTri: number[] = [];
    const faceTriCount: number[] = [];
    const faces: FaceInfo[] = [];
    const edges: EdgeInfo[] = [];
    const edgePolylines: Vec3[][] = [];
    const vertices: VertexInfo[] = [];
    const edgeByKey = new Map<string, number>();
    const vertexByKey = new Map<string, number>();

    const vertexId = (p: Vec3): number => {
      const k = key(p);
      let id = vertexByKey.get(k);
      if (id === undefined) {
        id = vertices.length;
        vertices.push({ id, point: p, edges: [] });
        vertexByKey.set(k, id);
      }
      return id;
    };

    let faceCount = 0;
    const counter = keep(new oc.TopExp_Explorer(shape, FACE, SHAPE));
    for (; counter.More(); counter.Next()) faceCount++;

    const fx = keep(new oc.TopExp_Explorer(shape, FACE, SHAPE));
    for (let fi = 0; fx.More(); fx.Next(), fi++) {
      if (fi % 50 === 0) opts.onStage?.('Building view', fi, faceCount);
      const face = oc.TopoDS.Face(fx.Current());
      const reversed = face.Orientation() === REVERSED;

      // Mesh of this face.
      const loc = new oc.TopLoc_Location();
      const tri = oc.BRep_Tool.Triangulation(face, loc, 0);
      const trsf = loc.Transformation();
      const base = positions.length / 3;
      const nodePts: Vec3[] = [];
      faceFirstTri.push(indices.length / 3);
      let triCount = 0;
      if (tri && !tri.IsNull?.()) {
        const nn = tri.NbNodes();
        for (let i = 1; i <= nn; i++) {
          const p = tri.Node(i);
          const q = p.Transformed(trsf);
          const v: Vec3 = [q.X(), q.Y(), q.Z()];
          nodePts.push(v);
          positions.push(v[0], v[1], v[2]);
          normals.push(0, 0, 0);
          p.delete();
          q.delete();
        }
        const nt = tri.NbTriangles();
        for (let i = 1; i <= nt; i++) {
          const t = tri.Triangle(i);
          let a = t.Value(1) - 1;
          let b = t.Value(2) - 1;
          const c = t.Value(3) - 1;
          t.delete();
          if (reversed) [a, b] = [b, a];
          indices.push(base + a, base + b, base + c);
          // Area-weighted vertex normals, smooth within the face and sharp across faces.
          const n = cross(sub(nodePts[b], nodePts[a]), sub(nodePts[c], nodePts[a]));
          for (const k of [a, b, c]) {
            normals[(base + k) * 3] += n[0];
            normals[(base + k) * 3 + 1] += n[1];
            normals[(base + k) * 3 + 2] += n[2];
          }
          triCount++;
        }
      }
      faceTriCount.push(triCount);

      // Exact surface.
      const s = new oc.BRepAdaptor_Surface(face, true);
      const type = surfaceNames.get(s.GetType()) ?? 'other';
      let surface: SurfaceParams = { type } as SurfaceParams;
      const at = (u: number, v: number): Vec3 => {
        const p = s.Value(u, v);
        const r = P(p);
        p.delete();
        return r;
      };
      const ring = (v: number) => circle3(at(0, v), at((2 * Math.PI) / 3, v), at((4 * Math.PI) / 3, v));
      if (type === 'plane') {
        const pl = s.Plane();
        surface = { type, origin: P(pl.Location()), normal: P(pl.Axis().Direction()) };
      } else if (type === 'cylinder') {
        const c = s.Cylinder();
        surface = { type, axisPoint: P(c.Location()), axisDir: P(c.Axis().Direction()), radius: c.Radius() };
      } else if (type === 'sphere') {
        const c = s.Sphere();
        surface = { type, center: P(c.Location()), radius: c.Radius() };
      } else if (type === 'cone') {
        // This build has no gp_Cone binding: recover the cone exactly from two circles of surface points.
        const c1 = ring(s.FirstVParameter());
        const c2 = ring(s.LastVParameter());
        const axis = sub(c2.center, c1.center);
        const h = norm(axis);
        surface = {
          type,
          apex: add(c1.center, mul(axis, -c1.radius / (c2.radius - c1.radius))),
          axisDir: mul(axis, 1 / h),
          semiAngle: Math.atan(Math.abs(c2.radius - c1.radius) / h),
        };
      } else if (type === 'torus') {
        // No gp_Torus binding either: the outer and inner circles give both radii.
        const o = ring(0);
        const i = ring(Math.PI);
        surface = { type, center: o.center, axisDir: o.normal, majorRadius: (o.radius + i.radius) / 2, minorRadius: (o.radius - i.radius) / 2 };
      }
      s.delete();

      const props = new oc.GProp_GProps();
      oc.BRepGProp.SurfaceProperties(face, props, false, false);
      const area = props.Mass();
      props.delete();

      // Edges of this face.
      const faceEdges: number[] = [];
      const ex = new oc.TopExp_Explorer(face, EDGE, SHAPE);
      for (; ex.More(); ex.Next()) {
        const edge = oc.TopoDS.Edge(ex.Current());
        if (oc.BRep_Tool.Degenerated(edge)) continue;
        // Polyline on this face's mesh, so the drawn edge sits exactly on the drawn faces.
        const poly: Vec3[] = [];
        if (tri) {
          const pot = oc.BRep_Tool.PolygonOnTriangulation(edge, tri, loc);
          if (pot && !pot.IsNull?.()) {
            const n = pot.NbNodes();
            for (let i = 1; i <= n; i++) poly.push(nodePts[pot.Node(i) - 1]);
          }
        }
        const ends: Vec3[] = [];
        const vx = new oc.TopExp_Explorer(edge, VERTEX, SHAPE);
        for (; vx.More(); vx.Next()) {
          const p = oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(vx.Current()));
          ends.push(P(p));
          p.delete();
        }
        vx.delete();
        const mid = poly.length ? poly[Math.floor(poly.length / 2)] : ends[0];
        const endKeys = ends.map(key).sort();
        const ek = `${endKeys.join('|')}|${mid ? key(mid) : ''}`;
        let id = edgeByKey.get(ek);
        if (id === undefined) {
          id = edges.length;
          const c = new oc.BRepAdaptor_Curve(edge);
          const ctype = curveNames.get(c.GetType()) ?? 'other';
          let curve: CurveParams = { type: ctype } as CurveParams;
          if (ctype === 'line') curve = { type: 'line', start: ends[0] ?? poly[0], end: ends[1] ?? poly[poly.length - 1] };
          if (ctype === 'circle') {
            const ci = c.Circle();
            curve = {
              type: 'circle',
              center: P(ci.Location()),
              axisDir: P(ci.Axis().Direction()),
              radius: ci.Radius(),
              arcAngle: Math.min(2 * Math.PI, Math.abs(c.LastParameter() - c.FirstParameter())),
            };
          }
          if (ctype === 'ellipse') {
            const el = c.Ellipse();
            curve = { type: 'ellipse', center: P(el.Location()), axisDir: P(el.Axis().Direction()), majorRadius: el.MajorRadius(), minorRadius: el.MinorRadius() };
          }
          c.delete();
          const lp = new oc.GProp_GProps();
          oc.BRepGProp.LinearProperties(edge, lp, false, false);
          const length = lp.Mass();
          lp.delete();
          const vids = [...new Set(ends.map(vertexId))];
          edges.push({ id, curve, length, faces: [], seam: oc.BRep_Tool.IsClosed(edge, face), vertices: vids });
          edgePolylines.push(poly);
          vids.forEach((v) => vertices[v].edges.push(id!));
          edgeByKey.set(ek, id);
        } else if (!edgePolylines[id].length && poly.length) {
          edgePolylines[id] = poly;
        }
        if (!edges[id].faces.includes(fi)) edges[id].faces.push(fi);
        if (!faceEdges.includes(id)) faceEdges.push(id);
      }
      ex.delete();
      loc.delete();
      faces.push({ id: fi, surface, area, reversed, edges: faceEdges });
    }
    opts.onStage?.('Building view', faceCount, faceCount);
    if (indices.length === 0) throw new StepImportError('This STEP file has no solid or surface geometry to show.');

    // Normalise the accumulated normals.
    for (let i = 0; i < normals.length; i += 3) {
      const l = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
      normals[i] /= l;
      normals[i + 1] /= l;
      normals[i + 2] /= l;
    }

    // Edge segments for display and edge picking (seams aren't drawn).
    const seg: number[] = [];
    const segEdge: number[] = [];
    edgePolylines.forEach((poly, id) => {
      if (edges[id].seam) return;
      for (let i = 0; i + 1 < poly.length; i++) {
        seg.push(...poly[i], ...poly[i + 1]);
        segEdge.push(id);
      }
    });

    // Exact bounding box from the B-rep (not the mesh, whose chords cut inside curved faces).
    const exact = keep(new oc.Bnd_Box());
    oc.BRepBndLib.AddOptimal(shape, exact, false, false);
    exact.SetGap(0);
    const lo = exact.CornerMin();
    const hi = exact.CornerMax();
    const min: Vec3 = P(lo);
    const max: Vec3 = P(hi);
    lo.delete();
    hi.delete();
    addFaceSamples(faces, positions, indices, faceFirstTri, faceTriCount);
    const brep: BrepData = { faces, edges, vertices, bbox: { min, max } };
    return {
      positions: new Float32Array(positions),
      normals: new Float32Array(normals),
      indices: new Uint32Array(indices),
      faceFirstTri: new Uint32Array(faceFirstTri),
      faceTriCount: new Uint32Array(faceTriCount),
      faceColors: new Float32Array(faces.length * 3).fill(-1),
      edges: new Float32Array(seg),
      edgeOfSegment: new Uint32Array(segEdge),
      bbox: { min, max },
      brep,
      stats: { faces: faces.length, triangles: indices.length / 3, edgeSegments: segEdge.length, meshes: 1 },
    };
  } finally {
    trash.forEach((o) => {
      try {
        o.delete();
      } catch {
        /* already freed */
      }
    });
  }
}
