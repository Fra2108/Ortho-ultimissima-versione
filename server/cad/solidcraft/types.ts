/**
 * Faithful TypeScript port of SolidCraft's `solidcore-hlr` data model and vector helpers
 * (`solidcore/crates/solidcore-hlr/src/hlr/vec.rs`, `body.rs`, `hlr.rs`).
 *
 * Notice: No Rust toolchain (`rustc`/`cargo`) is available in this runtime, so this module
 * implements Solution B (direct TypeScript algorithmic port of the provided source bundle).
 * No upstream git commit hash was included inside `MANIFEST.txt` of the source bundle.
 */

export const TAU = Math.PI * 2;
export const HALF_PI = Math.PI / 2;
export const MAX_ITEMS = 100_000;
export const MAX_TRIM_SAMPLES = 4096;
export const MAX_COORDINATE = 1e12;
export const MAX_SPLINE_DEGREE = 25;

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

export function v3(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

export const V3_ZERO: Vec3 = { x: 0, y: 0, z: 0 };
export const V3_X: Vec3 = { x: 1, y: 0, z: 0 };
export const V3_Y: Vec3 = { x: 0, y: 1, z: 0 };
export const V3_Z: Vec3 = { x: 0, y: 0, z: 1 };

export function v3FromArr(a: readonly [number, number, number]): Vec3 {
  return { x: a[0], y: a[1], z: a[2] };
}

export function v3ToArr(a: Vec3): [number, number, number] {
  return [a.x, a.y, a.z];
}

export function v3Add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function v3Sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function v3Scale(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

export function v3Neg(a: Vec3): Vec3 {
  return { x: -a.x, y: -a.y, z: -a.z };
}

export function v3Dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function v3Cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function v3Len2(a: Vec3): number {
  return a.x * a.x + a.y * a.y + a.z * a.z;
}

export function v3Len(a: Vec3): number {
  return Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
}

export function v3Dist(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function v3Normalized(a: Vec3, eps = 1e-9): Vec3 | null {
  const l = v3Len(a);
  if (!(l > eps && Number.isFinite(l))) return null;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}

export function v3Lerp(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

export function v3Min(a: Vec3, b: Vec3): Vec3 {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), z: Math.min(a.z, b.z) };
}

export function v3Max(a: Vec3, b: Vec3): Vec3 {
  return { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y), z: Math.max(a.z, b.z) };
}

export function v3IsFinite(a: Vec3): boolean {
  return Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z);
}

export function v3AnyPerp(a: Vec3): Vec3 {
  const ref = Math.abs(a.x) < 0.9 ? V3_X : V3_Y;
  return v3Normalized(v3Cross(a, ref)) ?? V3_Z;
}

export function v3DistToSegment(p: Vec3, a: Vec3, b: Vec3): number {
  const ab = v3Sub(b, a);
  const l2 = v3Len2(ab);
  const t = l2 > 0 ? clampTo(v3Dot(v3Sub(p, a), ab) / l2, 0, 1) : 0;
  return v3Dist(p, v3Add(a, v3Scale(ab, t)));
}

export function clampTo(x: number, lo: number, hi: number): number {
  if (x < lo) return lo;
  if (x > hi) return hi;
  return x;
}

export function remEuclid(a: number, b: number): number {
  const r = a % b;
  return r < 0 ? r + Math.abs(b) : r;
}

export function pointSegment2D(q: [number, number], a: [number, number], b: [number, number]): number {
  const ex = b[0] - a[0];
  const ey = b[1] - a[1];
  const l2 = ex * ex + ey * ey;
  const t = l2 > 0 ? clampTo(((q[0] - a[0]) * ex + (q[1] - a[1]) * ey) / l2, 0, 1) : 0;
  return Math.hypot(a[0] + t * ex - q[0], a[1] + t * ey - q[1]);
}

export function gammaErr(n: number): number {
  const u = Number.EPSILON * 0.5;
  return (n * u) / (1 - n * u);
}

// =====================================================================
// Portable B-Rep record types (`solidcore-hlr/src/hlr/body.rs`)
// =====================================================================

export interface ScFrame {
  origin: [number, number, number];
  x_axis: [number, number, number];
  y_axis: [number, number, number];
}

export type ScCurveRecord =
  | { kind: 'line'; start: [number, number, number]; end: [number, number, number] }
  | { kind: 'circle'; frame: ScFrame; radius: number }
  | { kind: 'ellipse'; frame: ScFrame; radii: [number, number] }
  | { kind: 'polyline'; points: Array<[number, number, number]> }
  | { kind: 'spline'; knots: number[]; points: Array<[number, number, number]> }
  | { kind: 'rational_spline'; knots: number[]; homogeneous: Array<[number, number, number, number]> }
  | {
      kind: 'surface_intersection';
      surfaces: [ScSurfaceRecord, ScSurfaceRecord];
      leader: ScCurveRecord;
      tolerance: number;
    };

export type ScSurfaceRecord =
  | {
      kind: 'plane';
      origin: [number, number, number];
      u_axis: [number, number, number];
      v_axis: [number, number, number];
    }
  | {
      kind: 'plane_through';
      origin: [number, number, number];
      u_point: [number, number, number];
      v_point: [number, number, number];
    }
  | { kind: 'cylinder'; frame: ScFrame; radius: number }
  | { kind: 'cone'; frame: ScFrame; radius_at_origin: number; half_angle: number }
  | { kind: 'sphere'; frame: ScFrame; radius: number }
  | { kind: 'ball_patch'; center: [number, number, number]; radius: number }
  | {
      kind: 'torus';
      frame: ScFrame;
      major_radius: number;
      minor_radius: number;
      tube_start: number;
    }
  | {
      kind: 'spline';
      u_knots: number[];
      v_knots: number[];
      points: Array<Array<[number, number, number]>>;
    }
  | {
      kind: 'rational_spline';
      u_knots: number[];
      v_knots: number[];
      homogeneous: Array<Array<[number, number, number, number]>>;
    }
  | {
      kind: 'placed_revolution';
      profile: ScCurveRecord;
      origin: [number, number, number];
      axis: [number, number, number];
      matrix: number[][]; // 4x4 column-major
      forward: boolean;
    };

export interface Vertex {
  point: [number, number, number];
}

export interface Edge {
  curve: ScCurveRecord;
  nurbs?: ScCurveRecord | null;
  interval: [number, number];
  /** Optional external OCCT/STEP edge id for lossless provenance preservation. */
  externalEdgeId?: number;
}

export interface OrientedEdge {
  edge: number;
  forward: boolean;
}

export type Loop =
  | { kind: 'edges'; edges: OrientedEdge[] }
  | { kind: 'vertex'; vertex: number };

export interface Face {
  surface: ScSurfaceRecord;
  nurbs?: ScSurfaceRecord | null;
  /** `[[u0, u1], [v0, v1]]` */
  domain: [[number, number], [number, number]];
  loops: Loop[];
  bound: number;
  /** Optional external OCCT/STEP face id for lossless provenance preservation. */
  externalFaceId?: number;
  /** Optional explicit face orientation flag (`true` if natural normal matches outer face). */
  reversed?: boolean;
}

export interface Brep {
  vertices: Vertex[];
  edges: Edge[];
  faces: Face[];
}

function shiftPt(p: [number, number, number], t: [number, number, number]): [number, number, number] {
  return [p[0] + t[0], p[1] + t[1], p[2] + t[2]];
}

function shiftHom(h: [number, number, number, number], t: [number, number, number]): [number, number, number, number] {
  const w = h[3];
  return [h[0] + w * t[0], h[1] + w * t[1], h[2] + w * t[2], w];
}

function orthonormalFrame(xIn: Vec3, yIn: Vec3): [Vec3, Vec3] | null {
  const x = v3Normalized(xIn, 1e-12);
  if (!x) return null;
  const proj = v3Dot(yIn, x);
  const yOrth = v3Sub(yIn, v3Scale(x, proj));
  const y = v3Normalized(yOrth, 1e-12);
  if (!y) return null;
  return [x, y];
}

function shiftFrame(f: ScFrame, t: [number, number, number]): ScFrame | null {
  const pair = orthonormalFrame(v3FromArr(f.x_axis), v3FromArr(f.y_axis));
  if (!pair) return null;
  return {
    origin: shiftPt(f.origin, t),
    x_axis: v3ToArr(pair[0]),
    y_axis: v3ToArr(pair[1]),
  };
}

function shiftCurveRecord(c: ScCurveRecord, t: [number, number, number]): ScCurveRecord | null {
  switch (c.kind) {
    case 'line':
      return { kind: 'line', start: shiftPt(c.start, t), end: shiftPt(c.end, t) };
    case 'circle': {
      const f = shiftFrame(c.frame, t);
      return f ? { kind: 'circle', frame: f, radius: c.radius } : null;
    }
    case 'ellipse': {
      const f = shiftFrame(c.frame, t);
      return f ? { kind: 'ellipse', frame: f, radii: [c.radii[0], c.radii[1]] } : null;
    }
    case 'polyline':
      return { kind: 'polyline', points: c.points.map((p) => shiftPt(p, t)) };
    case 'spline':
      return { kind: 'spline', knots: [...c.knots], points: c.points.map((p) => shiftPt(p, t)) };
    case 'rational_spline':
      return {
        kind: 'rational_spline',
        knots: [...c.knots],
        homogeneous: c.homogeneous.map((h) => shiftHom(h, t)),
      };
    case 'surface_intersection': {
      const s0 = shiftSurfaceRecord(c.surfaces[0], t);
      const s1 = shiftSurfaceRecord(c.surfaces[1], t);
      const ldr = shiftCurveRecord(c.leader, t);
      if (!s0 || !s1 || !ldr) return null;
      return {
        kind: 'surface_intersection',
        surfaces: [s0, s1],
        leader: ldr,
        tolerance: c.tolerance,
      };
    }
  }
}

function shiftSurfaceRecord(s: ScSurfaceRecord, t: [number, number, number]): ScSurfaceRecord | null {
  switch (s.kind) {
    case 'plane':
      return {
        kind: 'plane',
        origin: shiftPt(s.origin, t),
        u_axis: [...s.u_axis] as [number, number, number],
        v_axis: [...s.v_axis] as [number, number, number],
      };
    case 'plane_through': {
      const o = v3FromArr(s.origin);
      const u = v3Sub(v3FromArr(s.u_point), o);
      const v = v3Sub(v3FromArr(s.v_point), o);
      return {
        kind: 'plane',
        origin: shiftPt(s.origin, t),
        u_axis: v3ToArr(u),
        v_axis: v3ToArr(v),
      };
    }
    case 'cylinder': {
      const f = shiftFrame(s.frame, t);
      return f ? { kind: 'cylinder', frame: f, radius: s.radius } : null;
    }
    case 'cone': {
      const f = shiftFrame(s.frame, t);
      return f
        ? { kind: 'cone', frame: f, radius_at_origin: s.radius_at_origin, half_angle: s.half_angle }
        : null;
    }
    case 'sphere': {
      const f = shiftFrame(s.frame, t);
      return f ? { kind: 'sphere', frame: f, radius: s.radius } : null;
    }
    case 'ball_patch':
      return { kind: 'ball_patch', center: shiftPt(s.center, t), radius: s.radius };
    case 'torus': {
      const f = shiftFrame(s.frame, t);
      return f
        ? {
            kind: 'torus',
            frame: f,
            major_radius: s.major_radius,
            minor_radius: s.minor_radius,
            tube_start: s.tube_start,
          }
        : null;
    }
    case 'spline':
      return {
        kind: 'spline',
        u_knots: [...s.u_knots],
        v_knots: [...s.v_knots],
        points: s.points.map((row) => row.map((p) => shiftPt(p, t))),
      };
    case 'rational_spline':
      return {
        kind: 'rational_spline',
        u_knots: [...s.u_knots],
        v_knots: [...s.v_knots],
        homogeneous: s.homogeneous.map((row) => row.map((h) => shiftHom(h, t))),
      };
    case 'placed_revolution': {
      const m = s.matrix.map((col) => [...col]);
      if (m.length === 4 && m[3].length === 4) {
        m[3][0] += t[0];
        m[3][1] += t[1];
        m[3][2] += t[2];
      }
      return {
        ...s,
        matrix: m,
      };
    }
  }
}

export function brepMoved(b: Brep, t: [number, number, number]): Brep | null {
  const vertices = b.vertices.map((v) => ({ point: shiftPt(v.point, t) }));
  const edges: Edge[] = [];
  for (const e of b.edges) {
    const curve = shiftCurveRecord(e.curve, t);
    if (!curve) return null;
    const nurbs = e.nurbs ? shiftCurveRecord(e.nurbs, t) : null;
    if (e.nurbs && !nurbs) return null;
    edges.push({
      curve,
      nurbs,
      interval: [e.interval[0], e.interval[1]],
      externalEdgeId: e.externalEdgeId,
    });
  }
  const faces: Face[] = [];
  for (const f of b.faces) {
    const surface = shiftSurfaceRecord(f.surface, t);
    if (!surface) return null;
    const nurbs = f.nurbs ? shiftSurfaceRecord(f.nurbs, t) : null;
    if (f.nurbs && !nurbs) return null;
    faces.push({
      surface,
      nurbs,
      domain: [
        [f.domain[0][0], f.domain[0][1]],
        [f.domain[1][0], f.domain[1][1]],
      ],
      loops: f.loops,
      bound: f.bound,
      externalFaceId: f.externalFaceId,
      reversed: f.reversed,
    });
  }
  return { vertices, edges, faces };
}

// =====================================================================
// View, Placement, Options, Output & Error types (`solidcore-hlr/src/hlr.rs`)
// =====================================================================

export interface HlrError extends Error {
  readonly kind: 'unsupported' | 'budget' | 'cancelled' | 'invalid' | 'internal';
  readonly detail: string;
}

export function makeHlrError(
  kind: HlrError['kind'],
  detail: string
): HlrError {
  const err = new Error(`solidcraft-hlr [${kind}]: ${detail}`) as HlrError;
  (err as { kind: string }).kind = kind;
  (err as { detail: string }).detail = detail;
  return err;
}

export interface View {
  readonly x: Vec3;
  readonly y: Vec3;
  readonly d: Vec3;
}

export function makeView(dIn: Vec3, up: Vec3): View {
  const d = v3Normalized(dIn);
  if (!d) throw makeHlrError('invalid', 'view direction');
  const x = v3Normalized(v3Cross(d, up));
  if (!x) throw makeHlrError('invalid', 'view up direction');
  return { x, y: v3Cross(x, d), d };
}

/** Construct a SolidCraft `View` directly from an orthonormal OrthoLab2 basis (`right`, `up`, `viewDir`). */
export function makeViewFromOrthoBasis(right: Vec3, up: Vec3, viewDir: Vec3): View {
  const x = v3Normalized(right);
  const y = v3Normalized(up);
  const d = v3Normalized(viewDir);
  if (!x || !y || !d) throw makeHlrError('invalid', 'view basis');
  if (Math.abs(v3Dot(x, y)) > 1e-6 || Math.abs(v3Dot(x, d)) > 1e-6 || Math.abs(v3Dot(y, d)) > 1e-6) {
    throw makeHlrError('invalid', 'non-orthonormal view basis');
  }
  return { x, y, d };
}

export function viewScreen(view: View, p: Vec3): [number, number] {
  return [v3Dot(p, view.x), v3Dot(p, view.y)];
}

export interface Placement {
  readonly body: number;
  readonly rotation: [Vec3, Vec3, Vec3]; // columns
  readonly translation: Vec3;
}

export function identityPlacement(body = 0): Placement {
  return { body, rotation: [V3_X, V3_Y, V3_Z], translation: V3_ZERO };
}

export function placementApply(p: Placement, q: Vec3): Vec3 {
  const [a, b, c] = p.rotation;
  return {
    x: a.x * q.x + b.x * q.y + c.x * q.z + p.translation.x,
    y: a.y * q.x + b.y * q.y + c.y * q.z + p.translation.y,
    z: a.z * q.x + b.z * q.y + c.z * q.z + p.translation.z,
  };
}

export function placementWorldDir(p: Placement, v: Vec3): Vec3 {
  const [a, b, c] = p.rotation;
  return {
    x: a.x * v.x + b.x * v.y + c.x * v.z,
    y: a.y * v.x + b.y * v.y + c.y * v.z,
    z: a.z * v.x + b.z * v.y + c.z * v.z,
  };
}

export function placementLocalDir(p: Placement, v: Vec3): Vec3 {
  const [a, b, c] = p.rotation;
  return { x: v3Dot(a, v), y: v3Dot(b, v), z: v3Dot(c, v) };
}

export function placementLocal(p: Placement, q: Vec3): Vec3 {
  return placementLocalDir(p, v3Sub(q, p.translation));
}

export function placementIsRigid(p: Placement): boolean {
  const [a, b, c] = p.rotation;
  for (const v of [a, b, c]) {
    if (!v3IsFinite(v) || Math.abs(v3Len(v) - 1) >= 1e-9) return false;
  }
  return (
    Math.abs(v3Dot(a, b)) < 1e-9 &&
    Math.abs(v3Dot(a, c)) < 1e-9 &&
    Math.abs(v3Dot(b, c)) < 1e-9 &&
    Math.abs(v3Dot(v3Cross(a, b), c) - 1) < 1e-9 &&
    v3IsFinite(p.translation)
  );
}

export type EdgeKind = 'sharp' | 'tangent' | 'seam';
export type Visibility = 'visible' | 'hidden' | 'uncertain';

export type CurveAccuracy =
  | { kind: 'analytic' }
  | { kind: 'bounded'; max_deviation_mm: number }
  | { kind: 'sampled'; max_sample_deviation_mm: number };

export function widenAccuracy(acc: CurveAccuracy, bound: number): CurveAccuracy {
  if (!(bound > 0)) return acc;
  switch (acc.kind) {
    case 'analytic':
      return { kind: 'bounded', max_deviation_mm: bound };
    case 'bounded':
      return { kind: 'bounded', max_deviation_mm: acc.max_deviation_mm + bound };
    case 'sampled':
      return { kind: 'sampled', max_sample_deviation_mm: acc.max_sample_deviation_mm + bound };
  }
}

export type Seg2 =
  | { kind: 'line'; a: Vec2; b: Vec2 }
  | { kind: 'conic'; a: Vec2; apex: Vec2; b: Vec2; w: number };

export type PieceSource =
  | { kind: 'edge'; edge: number; tangent: boolean; externalEdgeId?: number; faceIds: number[] }
  | { kind: 'silhouette'; face: number; externalFaceId?: number; faceIds: number[] };

export interface Piece {
  t: [number, number];
  visibility: Visibility;
  covered: boolean;
  geometry: Seg2[];
  accuracy: CurveAccuracy;
  points: Array<[number, number]>;
  sag: number;
}

export interface Line {
  placement: number;
  source: PieceSource;
  pieces: Piece[];
}

export interface Unsupported {
  placement: number;
  face: number;
  reason: string;
}

export interface Options {
  tangent_edges: boolean;
  freeform: boolean;
  trim_samples: number;
  max_tracks: number;
  max_rays: number;
}

export function defaultOptions(overrides: Partial<Options> = {}): Options {
  return {
    tangent_edges: true,
    freeform: false,
    trim_samples: 64,
    max_tracks: MAX_ITEMS,
    max_rays: 20_000_000,
    ...overrides,
  };
}

export interface PrepareReport {
  faces: number;
  edges: number;
  surfaces: Record<string, number>;
  curves: Record<string, number>;
  tangent_edges: number;
  seam_edges: number;
  unsupported_trims: Array<[number, string]>;
  max_trim_chord: number;
  freeform_faces: number[];
}

export interface Stats {
  tracks: number;
  silhouettes: number;
  crossings: number;
  crossing_tests: number;
  pieces: number;
  covered_pieces: number;
  uncertain_pieces: number;
  uncertain_uncovered: number;
  rays: number;
  surface_ray_tests: number;
  unexpected_transitions: number;
  /** [tracks+samples, crossings+splits, classify, cover] in ms */
  phase_ms: [number, number, number, number];
}

export interface Drawing {
  lines: Line[];
  unsupported: Unsupported[];
  stats: Stats;
}

export function slab(p: Vec3, d: Vec3, lo: Vec3, hi: Vec3): [number, number] | null {
  let t0 = -Infinity;
  let t1 = Infinity;
  const axes: Array<[number, number, number, number]> = [
    [p.x, d.x, lo.x, hi.x],
    [p.y, d.y, lo.y, hi.y],
    [p.z, d.z, lo.z, hi.z],
  ];
  for (const [o, dd, a, b] of axes) {
    if (Math.abs(dd) < 1e-300) {
      if (o < a || o > b) return null;
    } else {
      const x = (a - o) / dd;
      const y = (b - o) / dd;
      t0 = Math.max(t0, Math.min(x, y));
      t1 = Math.min(t1, Math.max(x, y));
    }
  }
  const start = Math.max(t0, 0);
  return t1 >= start ? [start, t1] : null;
}
