/**
 * tools: interactive tools in a registry (plan: tools module, created in M4; callouts, notes,
 * replies and sections join it later). A tool says which picks it takes and turns them into a
 * result; the pick flow (applyPick) is the same for every tool.
 *
 * Pure over geometry data, like measure: no viewer, no DOM.
 */
import type { Geometry } from '../geometry/brep';
import {
  angleMeasure,
  boundingBoxMeasure,
  distanceMeasure,
  edgeMeasure,
  featureOf,
  filletMeasure,
  holeMeasure,
  holePattern,
  zeroMeasure,
  zeroNeedsSecond,
  zeroPoint,
  holePatternMeasure,
  pointToPointMeasure,
  datumMeasure,
  smartMeasure,
  type Measurement,
  type Ref,
} from '../measure/measure';

export type ToolId = 'smart' | 'hole' | 'faces' | 'edge' | 'points' | 'axisFace' | 'holes' | 'pattern' | 'fillet' | 'angle' | 'box' | 'datum' | 'zero' | 'note';
export type PickKind = Ref['kind'];

export interface ToolDef {
  id: ToolId;
  /** Spec requirement id. */
  spec: string;
  label: string;
  /** Short label for the tool strip. */
  short: string;
  /** Picks needed for a result (0: the result needs no pick). */
  picks: number;
  /** What the viewer may pick for this tool (others are skipped, so a face pick isn't stolen by an edge). */
  kinds: PickKind[];
  /** The first pick stays when a new result starts (a datum). */
  keepFirst?: boolean;
  /** Prompt before each pick. */
  prompts: string[];
  /** Null if the pick fits, else what to pick instead. */
  accept(geo: Geometry, ref: Ref, prior: Ref[]): string | null;
  compute(geo: Geometry, picks: Ref[]): Measurement | null;
  /** Finished before `picks` picks (the Zero tool: one pick, unless it's a straight edge). */
  done?: (geo: Geometry, picks: Ref[]) => boolean;
  /** Author mode only (the Zero tool). */
  authorOnly?: boolean;
}

/** The tool has all the picks it needs. */
export const complete = (tool: ToolDef, geo: Geometry | null, picks: Ref[]) => picks.length >= tool.picks || (!!geo && picks.length > 0 && !!tool.done?.(geo, picks));

const surf = (geo: Geometry, r: Ref) => (r.kind === 'face' ? geo.face(r.id)?.surface.type : undefined);
const curve = (geo: Geometry, r: Ref) => (r.kind === 'edge' ? geo.edge(r.id)?.curve.type : undefined);
const isAxis = (geo: Geometry, r: Ref) => {
  const s = surf(geo, r);
  return s === 'cylinder' || s === 'cone' || curve(geo, r) === 'circle';
};
const isPlane = (geo: Geometry, r: Ref) => surf(geo, r) === 'plane';
const isLine = (geo: Geometry, r: Ref) => curve(geo, r) === 'line';

export const TOOLS: ToolDef[] = [
  {
    id: 'smart',
    spec: 'Smart pick',
    label: 'Smart pick',
    short: 'Smart',
    picks: 1,
    kinds: ['vertex', 'edge', 'face'],
    prompts: ['Tap a hole, edge, face or corner'],
    accept: () => null,
    compute: (g, [a]) => smartMeasure(g, a),
  },
  {
    id: 'hole',
    spec: 'M-1',
    label: 'Hole',
    short: 'Hole',
    picks: 1,
    kinds: ['edge', 'face'],
    prompts: ['Tap a hole: its wall or its round edge'],
    accept: (g, r) => (isAxis(g, r) ? null : 'That isn’t round. Tap the wall of a hole, or its circular edge.'),
    compute: (g, [a]) => holeMeasure(g, a),
  },
  {
    id: 'faces',
    spec: 'M-2',
    label: 'Face to face',
    short: 'Face↔Face',
    picks: 2,
    kinds: ['face'],
    prompts: ['Tap the first face', 'Tap the second face'],
    accept: () => null,
    compute: (g, [a, b]) => distanceMeasure(g, a, b, 'Face to face'),
  },
  {
    id: 'edge',
    spec: 'M-3',
    label: 'Edge',
    short: 'Edge',
    picks: 1,
    kinds: ['edge'],
    prompts: ['Tap an edge'],
    accept: () => null,
    compute: (g, [a]) => edgeMeasure(g, a),
  },
  {
    id: 'points',
    spec: 'M-4',
    label: 'Point to point',
    short: 'Point↔Point',
    picks: 2,
    kinds: ['vertex', 'edge', 'face'],
    prompts: ['Tap the first point (a corner, circle or hole is exact)', 'Tap the second point'],
    accept: () => null,
    compute: (g, [a, b]) => pointToPointMeasure(g, a, b),
  },
  {
    id: 'axisFace',
    spec: 'M-5',
    label: 'Axis to face',
    short: 'Axis↔Face',
    picks: 2,
    kinds: ['edge', 'face'],
    prompts: ['Tap a hole or shaft (its axis), or a flat face', 'Tap a flat face, or another hole or shaft'],
    accept: (g, r, prior) => {
      if (!isAxis(g, r) && !isPlane(g, r)) return 'Tap a hole or shaft (round), or a flat face.';
      if (prior.length === 1 && isPlane(g, prior[0]) && !isAxis(g, r)) return 'Now tap a hole or shaft, to measure its axis to that face.';
      return null;
    },
    compute: (g, [a, b]) => distanceMeasure(g, a, b, 'Axis to face'),
  },
  {
    id: 'holes',
    spec: 'M-6',
    label: 'Hole to hole',
    short: 'Hole↔Hole',
    picks: 2,
    kinds: ['edge', 'face'],
    prompts: ['Tap the first hole', 'Tap the second hole'],
    accept: (g, r) => (isAxis(g, r) ? null : 'That isn’t round. Tap the wall of a hole, or its circular edge.'),
    compute: (g, [a, b]) => distanceMeasure(g, a, b, 'Hole to hole'),
  },
  {
    id: 'pattern',
    spec: 'M-6',
    label: 'Hole pattern',
    short: 'Pattern',
    picks: 1,
    kinds: ['edge', 'face'],
    prompts: ['Tap one hole of a circular pattern'],
    accept: (g, r) => {
      if (!isAxis(g, r)) return 'That isn’t round. Tap the wall of a hole, or its circular edge.';
      return holePattern(g, r) ? null : 'No circular pattern here: it needs at least 3 holes of this size on one circle.';
    },
    compute: (g, [a]) => holePatternMeasure(g, a),
  },
  {
    id: 'fillet',
    spec: 'M-7',
    label: 'Fillet',
    short: 'Fillet',
    picks: 1,
    kinds: ['edge', 'face'],
    prompts: ['Tap a fillet or round'],
    accept: (g, r) => {
      const s = surf(g, r);
      return s === 'torus' || s === 'cylinder' || s === 'sphere' || curve(g, r) === 'circle' ? null : 'That isn’t a fillet. Tap a rounded face or an arc.';
    },
    compute: (g, [a]) => filletMeasure(g, a),
  },
  {
    id: 'angle',
    spec: 'M-8',
    label: 'Angle',
    short: 'Angle',
    picks: 2,
    kinds: ['edge', 'face'],
    prompts: ['Tap a flat face, straight edge or hole', 'Tap a second one'],
    accept: (g, r) => (isPlane(g, r) || isLine(g, r) || isAxis(g, r) ? null : 'Tap a flat face, a straight edge, or a hole or shaft (its axis).'),
    compute: (g, [a, b]) => angleMeasure(g, a, b),
  },
  {
    id: 'box',
    spec: 'M-9',
    label: 'Bounding box',
    short: 'Box',
    picks: 0,
    kinds: [],
    prompts: [],
    accept: () => 'The bounding box needs no pick.',
    compute: (g) => boundingBoxMeasure(g),
  },
  {
    id: 'datum',
    spec: 'M-10',
    label: 'Datum',
    short: 'Datum',
    picks: 2,
    kinds: ['vertex', 'edge', 'face'],
    keepFirst: true,
    prompts: ['Tap a datum: a corner, hole, flat face or edge', 'Tap anything to measure from the datum'],
    accept: (g, r) => (featureOf(g, r) ? null : 'Tap a corner, hole, flat face or edge.'),
    compute: (g, [a, b]) => datumMeasure(g, a, b),
  },
  {
    id: 'zero',
    spec: 'Zero',
    label: 'Set zero',
    short: 'Zero',
    picks: 2,
    authorOnly: true,
    kinds: ['vertex', 'edge', 'face'],
    prompts: ['Tap a corner, a hole or circle, a flat face, or a straight edge', 'Tap a second straight edge: zero where they meet'],
    accept: (g, r, base) => {
      if (base.length === 1) {
        if (!zeroNeedsSecond(g, r)) return 'Tap a second straight edge.';
        return zeroPoint(g, [base[0], r]) ? null : 'Those edges are parallel: they never meet.';
      }
      return zeroPoint(g, [r]) || zeroNeedsSecond(g, r) ? null : 'Tap a corner, a hole or circle, a flat face, or a straight edge.';
    },
    done: (g, picks) => picks.length === 1 && !zeroNeedsSecond(g, picks[0]),
    compute: (g, picks) => zeroMeasure(g, picks),
  },
  {
    // C-5: a free note pinned to a point on the model (no measurement). The pick creates the note.
    id: 'note',
    spec: 'C-5',
    label: 'Note',
    short: 'Note',
    picks: 1,
    kinds: ['vertex', 'edge', 'face'],
    prompts: ['Tap where the note goes'],
    accept: () => null,
    compute: () => null,
  },
];

export const toolById = (id: ToolId): ToolDef => TOOLS.find((t) => t.id === id) ?? TOOLS[0];

export interface PickState {
  picks: Ref[];
  hint: string | null;
}

/**
 * The pick flow, the same for every tool: a pick that doesn't fit leaves the picks as they were
 * and says what to pick; a pick after a finished result starts a new one (keeping a datum);
 * tapping empty space clears (keeping a datum).
 */
export function applyPick(tool: ToolDef, geo: Geometry | null, cur: Ref[], pick: Ref | null): PickState {
  const kept = tool.keepFirst && cur.length > 0 ? [cur[0]] : [];
  if (!pick) return { picks: tool.keepFirst && cur.length > 1 ? kept : [], hint: null };
  if (tool.picks === 0 || !geo) return { picks: cur, hint: tool.picks === 0 ? null : 'Nothing to measure here.' };
  const base = complete(tool, geo, cur) ? kept : cur;
  if (base.some((p) => p.kind === pick.kind && p.id === pick.id)) return { picks: cur, hint: 'That one is already picked. Tap a different one.' };
  const reason = tool.accept(geo, pick, base);
  if (reason) return { picks: cur, hint: reason };
  return { picks: [...base, pick], hint: null };
}

/** The current prompt, or null when the tool has its result. */
export function promptFor(tool: ToolDef, picks: Ref[], geo: Geometry | null = null): string | null {
  return complete(tool, geo, picks) ? null : tool.prompts[picks.length];
}

/** The tool's result for the picks so far, if it has all it needs. */
export function resultFor(tool: ToolDef, geo: Geometry | null, picks: Ref[]): Measurement | null {
  if (!geo || !complete(tool, geo, picks)) return null;
  try {
    return tool.compute(geo, picks);
  } catch {
    return null;
  }
}
