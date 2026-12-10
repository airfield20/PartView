/** Small vector helpers for the measure module (plain arrays, no three.js, so they run in Node). */
import type { Vec3 } from '../geometry/brep';

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: Vec3): number => Math.sqrt(dot(a, a));
export const dist = (a: Vec3, b: Vec3): number => len(sub(a, b));
export const norm = (a: Vec3): Vec3 => {
  const l = len(a);
  return l > 0 ? scale(a, 1 / l) : [0, 0, 0];
};
export const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => add(a, scale(sub(b, a), t));
export const mid = (a: Vec3, b: Vec3): Vec3 => lerp(a, b, 0.5);

/** Angle between two directions, radians, 0..π. Robust near 0 and π (atan2 of |a×b| and a·b). */
export const angleBetween = (a: Vec3, b: Vec3): number => Math.atan2(len(cross(a, b)), dot(a, b));

/** Directions are parallel (either sense) within `tol` radians. */
export const parallel = (a: Vec3, b: Vec3, tol = 1e-6): boolean => len(cross(norm(a), norm(b))) <= Math.sin(tol);

/** Foot of the perpendicular from p onto the line through q along unit d. */
export const projectToLine = (p: Vec3, q: Vec3, d: Vec3): Vec3 => add(q, scale(d, dot(sub(p, q), d)));

/** Distance from p to the line through q along unit d. */
export const pointLineDistance = (p: Vec3, q: Vec3, d: Vec3): number => len(cross(sub(p, q), d));

/** Foot of the perpendicular from p onto the plane through o with unit normal n. */
export const projectToPlane = (p: Vec3, o: Vec3, n: Vec3): Vec3 => sub(p, scale(n, dot(sub(p, o), n)));

/** Any unit vector perpendicular to unit d. */
export const perpendicular = (d: Vec3): Vec3 => norm(Math.abs(d[0]) < 0.9 ? cross(d, [1, 0, 0]) : cross(d, [0, 1, 0]));

/**
 * Closest points of two lines (p1 + s·d1, p2 + t·d2, unit directions). For parallel lines the first
 * point is p1 and the second its foot on line 2.
 */
export function closestPointsOfLines(p1: Vec3, d1: Vec3, p2: Vec3, d2: Vec3): { a: Vec3; b: Vec3; parallel: boolean } {
  const w = sub(p1, p2);
  const b = dot(d1, d2);
  const den = 1 - b * b;
  if (den < 1e-12) return { a: p1, b: projectToLine(p1, p2, d2), parallel: true };
  const d = dot(d1, w);
  const e = dot(d2, w);
  const s = (b * e - d) / den;
  const t = (e - b * d) / den;
  return { a: add(p1, scale(d1, s)), b: add(p2, scale(d2, t)), parallel: false };
}
