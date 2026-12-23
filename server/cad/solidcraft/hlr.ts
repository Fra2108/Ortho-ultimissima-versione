/**
 * Faithful TypeScript port of SolidCraft's `solidcore-hlr` exact orthographic HLR pipeline
 * (`solidcore/crates/solidcore-hlr/src/hlr.rs`).
 *
 * Notice: No Rust toolchain (`rustc`/`cargo`) is available in this runtime, so this module
 * implements Solution B — a faithful algorithmic port of SolidCraft's verified HLR pipeline
 * (`prepare` -> `hiddenLines` -> `cover` -> `joinEdgeOn` -> `pieceGeometry`).
 * No upstream git commit hash was present inside the bundle `MANIFEST.txt`.
 */

import {
  analyticName,
  asCircle,
  ballSphere,
  c3At,
  c3D1,
  c3Domain,
  c3OfEdge,
  sameAnalytic,
  s3Analytic,
  s3Bound,
  s3Domain,
  s3Flat,
  s3FromAnalytic,
  s3Inverse,
  s3Normal,
  s3OfFace,
  s3Periods,
  s3Point,
  s3RayAs,
  type Analytic,
  type C3,
  type Hit,
  type S3,
} from './curveSurface.ts';
import { SilhouetteClip, silhouettesForSet, type Sil } from './silhouette.ts';
import { buildTrim, faceEdgeUses, type Trim } from './trim.ts';
import {
  brepMoved,
  clampTo,
  defaultOptions,
  HALF_PI,
  makeHlrError,
  MAX_ITEMS,
  MAX_TRIM_SAMPLES,
  pointSegment2D,
  remEuclid,
  slab,
  TAU,
  v3,
  V3_ZERO,
  v3Add,
  v3Cross,
  v3Dist,
  v3Dot,
  v3IsFinite,
  v3Len,
  v3Max,
  v3Min,
  v3Neg,
  v3Normalized,
  v3Scale,
  v3Sub,
  placementApply,
  placementIsRigid,
  placementLocal,
  placementLocalDir,
  placementWorldDir,
  viewScreen,
  widenAccuracy,
  type Brep,
  type CurveAccuracy,
  type Drawing,
  type EdgeKind,
  type Line,
  type Options,
  type Piece,
  type PieceSource,
  type Placement,
  type PrepareReport,
  type Seg2,
  type Stats,
  type Unsupported,
  type Vec2,
  type Vec3,
  type View,
  type Visibility,
} from './types.ts';

interface EdgeData {
  curve: C3;
  acc: CurveAccuracy;
  faces: number[];
  kind: EdgeKind;
  ranges: Array<[number, number]> | null;
  externalEdgeId?: number;
}

interface FaceData {
  surface: S3;
  analytic: Analytic;
  group: number[];
  trim: Trim;
  lo: Vec3;
  hi: Vec3;
  freeform: boolean;
  bound: number;
  externalFaceId?: number;
}

export interface Prepared {
  edges: EdgeData[];
  faces: FaceData[];
  silhouetteClips: SilhouetteClip[];
  offset: Vec3;
  lo: Vec3;
  hi: Vec3;
  closed: boolean;
  report: PrepareReport;
}

function anchor(b: Brep): Vec3 {
  if (b.vertices.length === 0) return V3_ZERO;
  let lo = v3(b.vertices[0].point[0], b.vertices[0].point[1], b.vertices[0].point[2]);
  let hi = lo;
  for (let i = 1; i < b.vertices.length; i++) {
    const p = b.vertices[i].point;
    const v = v3(p[0], p[1], p[2]);
    lo = v3Min(lo, v);
    hi = v3Max(hi, v);
  }
  const c = v3Scale(v3Add(lo, hi), 0.5);
  return v3IsFinite(c) ? c : V3_ZERO;
}

function seamIsACrease(s: S3, c: C3): boolean {
  const dom = s3Domain(s);
  if (!Number.isFinite(dom[0][0]) || !Number.isFinite(dom[0][1]) || !Number.isFinite(dom[1][0]) || !Number.isFinite(dom[1][1])) {
    return false;
  }
  const per = s3Periods(s);
  const [t0, t1] = c3Domain(c);
  for (const k of [0.25, 0.5, 0.75]) {
    const m = c3At(c, t0 + (t1 - t0) * k);
    const uv = s3Inverse(s, m, null);
    if (!uv) continue;
    let found: [number, [number, number]] | null = null;
    for (const i of [0, 1] as const) {
      if (per[i] !== null) continue;
      const [lo, hi] = dom[i];
      const near = 1e-6 * (hi - lo);
      if (Math.abs(uv[i] - lo) <= near) {
        const o: [number, number] = [uv[0], uv[1]];
        o[i] = hi;
        found = [i, o];
        break;
      } else if (Math.abs(hi - uv[i]) <= near) {
        const o: [number, number] = [uv[0], uv[1]];
        o[i] = lo;
        found = [i, o];
        break;
      }
    }
    if (!found) continue;
    const [i, otherRaw] = found;
    const size = 1e-6 * (1 + v3Len(m));
    const on = (q: [number, number]) => v3Dist(s3Point(s, q), m) <= size;
    let other = otherRaw;
    if (!on(other)) {
      const q = s3Inverse(s, m, other);
      if (!q || Math.abs(q[i] - other[i]) > 1e-6 * (1 + Math.abs(other[i]))) continue;
      other = q;
    }
    if (!(on(uv) && on(other))) continue;
    const na = s3Normal(s, uv);
    const nb = s3Normal(s, other);
    if (na && nb && (v3Len(v3Cross(na, nb)) >= 1e-4 || v3Dot(na, nb) < 0)) {
      return true;
    }
  }
  return false;
}

export function prepare(
  brep: Brep,
  optsIn: Partial<Options> = {},
  cancel: () => boolean = () => false
): Prepared {
  const opts = defaultOptions(optsIn);
  if (opts.trim_samples < 1 || opts.trim_samples > MAX_TRIM_SAMPLES) {
    throw makeHlrError('invalid', 'trim samples');
  }
  for (const f of brep.faces) {
    if (!(f.bound >= 0 && Number.isFinite(f.bound))) {
      throw makeHlrError('invalid', 'face bound');
    }
  }

  const offset = anchor(brep);
  const b = brepMoved(brep, [-offset.x, -offset.y, -offset.z]) ?? brep;
  const report: PrepareReport = {
    faces: 0,
    edges: 0,
    surfaces: {},
    curves: {},
    tangent_edges: 0,
    seam_edges: 0,
    unsupported_trims: [],
    max_trim_chord: 0,
    freeform_faces: [],
  };

  const curves: Array<{ c: C3; acc: CurveAccuracy; extId?: number; record: string }> = [];
  for (let ei = 0; ei < b.edges.length; ei++) {
    if (ei % 256 === 0 && cancel()) throw makeHlrError('cancelled', 'prepare edges');
    const e = b.edges[ei];
    const [c, acc] = c3OfEdge(e);
    const shape =
      c.kind === 'line' ? 'line' : asCircle(c, 1e-9) !== null ? 'circle' : 'other';
    const key = `${e.curve.kind}/${shape}`;
    report.curves[key] = (report.curves[key] ?? 0) + 1;
    curves.push({ c, acc, extId: e.externalEdgeId, record: e.curve.kind });
  }
  const localCurves = curves.map((x) => x.c);

  const users: number[][] = Array.from({ length: b.edges.length }, () => []);
  const surfaces: Array<{ surface: S3; analytic: Analytic; extId?: number }> = [];

  for (let fi = 0; fi < b.faces.length; fi++) {
    if (cancel()) throw makeHlrError('cancelled', 'prepare faces');
    const f = b.faces[fi];
    let surface = s3OfFace(f);
    const bs = ballSphere(f);
    let analytic: Analytic;
    if (bs) {
      analytic = bs;
    } else {
      const flat = s3Flat(surface, 1e-9);
      if (flat) surface = flat;
      analytic = s3Analytic(surface, 1e-9);
    }

    if (surface.kind === 'nurbs' && analytic.kind !== 'other' && analytic.kind !== 'plane') {
      let h: [number, number] = [0, 0];
      if (analytic.kind === 'cylinder' || analytic.kind === 'cone') {
        const p = analytic.kind === 'cylinder' ? analytic.p : analytic.apex;
        const a = analytic.a;
        let lo = Infinity;
        let hi = -Infinity;
        for (const u of faceEdgeUses(f)) {
          const c = localCurves[u.edge];
          if (!c) continue;
          const [t0, t1] = c3Domain(c);
          for (let i = 0; i <= 32; i++) {
            const q = c3At(c, t0 + ((t1 - t0) * i) / 32);
            const s = v3Dot(v3Sub(q, p), a);
            if (s < lo) lo = s;
            if (s > hi) hi = s;
          }
        }
        if (Number.isFinite(lo) && Number.isFinite(hi)) {
          const pad = 0.01 * Math.abs(hi - lo) + 1e-6;
          h = [lo - pad, hi + pad];
        }
      }
      let toward = V3_ZERO;
      if (analytic.kind === 'sphere') {
        let sum = V3_ZERO;
        let cnt = 0;
        for (const u of faceEdgeUses(f)) {
          const c = localCurves[u.edge];
          if (!c) continue;
          const [t0, t1] = c3Domain(c);
          sum = v3Add(sum, c3At(c, 0.5 * (t0 + t1)));
          cnt++;
        }
        if (cnt > 0) toward = v3Sub(v3Scale(sum, 1 / cnt), analytic.c);
      }
      const chart = s3FromAnalytic(analytic, h, toward);
      if (chart) surface = chart;
    }

    const sName = analyticName(analytic);
    report.surfaces[sName] = (report.surfaces[sName] ?? 0) + 1;
    for (const u of faceEdgeUses(f)) {
      if (users[u.edge]) users[u.edge].push(fi);
    }
    if (analytic.kind === 'other') report.freeform_faces.push(fi);
    surfaces.push({ surface, analytic, extId: f.externalFaceId });
  }

  const edges: EdgeData[] = [];
  for (let ei = 0; ei < curves.length; ei++) {
    const { c, acc, extId } = curves[ei];
    const list = users[ei];
    const distinct = Array.from(new Set(list)).sort((a, b) => a - b);
    let kind: EdgeKind = 'sharp';
    if (list.length >= 2 && distinct.length === 1) {
      const f = surfaces[distinct[0]];
      kind = f && seamIsACrease(f.surface, c) ? 'sharp' : 'seam';
    } else if (distinct.length === 2) {
      const s1 = surfaces[distinct[0]];
      const s2 = surfaces[distinct[1]];
      if (s1 && s2) {
        if (sameAnalytic(s1.analytic, s2.analytic, 1e-9)) {
          kind = 'seam';
        } else {
          const [t0, t1] = c3Domain(c);
          let parallel = true;
          for (const k of [0.25, 0.5, 0.75]) {
            const m = c3At(c, t0 + (t1 - t0) * k);
            const uv1 = s3Inverse(s1.surface, m, null);
            const uv2 = s3Inverse(s2.surface, m, null);
            const n1 = uv1 ? s3Normal(s1.surface, uv1) : null;
            const n2 = uv2 ? s3Normal(s2.surface, uv2) : null;
            if (!n1 || !n2 || v3Len(v3Cross(n1, n2)) >= 1e-6) {
              parallel = false;
              break;
            }
          }
          if (parallel) kind = 'tangent';
        }
      }
    }
    if (kind === 'tangent') report.tangent_edges++;
    if (kind === 'seam') report.seam_edges++;
    edges.push({ curve: c, acc, faces: distinct, kind, ranges: null, externalEdgeId: extId });
  }

  // Group curved faces sharing the same analytic quadric/torus surface via sorted key window
  const sizeKey = (an: Analytic): [number, number] | null => {
    switch (an.kind) {
      case 'cylinder':
        return [1, an.r];
      case 'cone':
        return [2, an.half];
      case 'sphere':
        return [3, an.r];
      case 'torus':
        return [4, an.major];
      default:
        return null;
    }
  };
  const sorted: Array<[number, number, number]> = [];
  for (let i = 0; i < surfaces.length; i++) {
    const sk = sizeKey(surfaces[i].analytic);
    if (sk) sorted.push([sk[0], sk[1], i]);
  }
  sorted.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  const groups: number[][] = [];
  for (let i = 0; i < surfaces.length; i++) {
    const an = surfaces[i].analytic;
    const grp: number[] = [i];
    const sk = sizeKey(an);
    if (sk) {
      const [kind, val] = sk;
      const reach = 2e-9 * Math.max(1, Math.abs(val));
      // binary search lower bound
      let lo = 0;
      let hi = sorted.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (sorted[mid][0] < kind || (sorted[mid][0] === kind && sorted[mid][1] < val - reach)) {
          lo = mid + 1;
        } else hi = mid;
      }
      for (let idx = lo; idx < sorted.length; idx++) {
        const [skind, sval, j] = sorted[idx];
        if (skind !== kind || sval > val + reach) break;
        if (j !== i && sameAnalytic(an, surfaces[j].analytic, 1e-9)) grp.push(j);
      }
    }
    grp.sort((a, b) => a - b);
    groups.push(grp);
  }

  const closed = users.length > 0 && users.every((u) => u.length === 2);
  const faces: FaceData[] = [];
  let bLo = v3(Infinity, Infinity, Infinity);
  let bHi = v3(-Infinity, -Infinity, -Infinity);

  for (let fi = 0; fi < b.faces.length; fi++) {
    if (cancel()) throw makeHlrError('cancelled', 'prepare trims');
    const f = b.faces[fi];
    const { surface, analytic, extId } = surfaces[fi];
    const trim = buildTrim(f, localCurves, surface, opts.trim_samples);
    if (trim.unsupported) report.unsupported_trims.push([fi, trim.unsupported]);
    report.max_trim_chord = Math.max(report.max_trim_chord, trim.chordError);

    let lo = trim.lo;
    let hi = trim.hi;
    if (surface.kind !== 'plane') {
      const sb = s3Bound(surface);
      if (sb) {
        lo = v3Min(lo, sb[0]);
        hi = v3Max(hi, sb[1]);
      }
    }
    const pad =
      v3Len(v3Sub(hi, lo)) * 1e-6 +
      1e-12 * Math.max(Math.abs(offset.x), Math.abs(offset.y), Math.abs(offset.z));
    const padVec = v3(pad, pad, pad);
    lo = v3Sub(lo, padVec);
    hi = v3Add(hi, padVec);
    bLo = v3Min(bLo, lo);
    bHi = v3Max(bHi, hi);

    faces.push({
      surface,
      analytic,
      group: groups[fi],
      trim,
      lo,
      hi,
      freeform: analytic.kind === 'other',
      bound: f.bound,
      externalFaceId: extId,
    });
  }

  report.faces = faces.length;
  report.edges = edges.length;
  if (faces.length === 0 || !v3IsFinite(bLo) || !v3IsFinite(bHi)) {
    throw makeHlrError('invalid', 'empty or unbounded body');
  }

  return {
    edges,
    faces,
    silhouetteClips: [],
    offset,
    lo: bLo,
    hi: bHi,
    closed,
    report,
  };
}

// =====================================================================
// HLR Runtime Context & Track structures
// =====================================================================

interface Track {
  placement: number;
  curve: C3;
  range: [number, number];
  source: PieceSource;
  acc: CurveAccuracy;
  own: number[];
  bound: number;
  ownEps: number;
  samples: Array<[number, [number, number]]>;
  sags: number[];
  splits: number[];
}

interface ShadowBox {
  placement: number;
  face: number;
  lo: [number, number];
  hi: [number, number];
  dMin: number;
}

interface HlrCtx {
  defs: Prepared[];
  scene: Placement[];
  boxes: Array<[[number, number], [number, number], number]>;
  view: View;
  scale: number;
  epsOwn: number;
  epsOther: number;
  freeform: boolean;
  maxRays: number;
  rays: number;
  surfaceTests: number;
  transitions: number;
  cancel: () => boolean;
}

function sceneCentre(defs: Prepared[], scene: Placement[]): Vec3 {
  let lo = v3(Infinity, Infinity, Infinity);
  let hi = v3(-Infinity, -Infinity, -Infinity);
  for (const p of scene) {
    const def = defs[p.body];
    if (!def) continue;
    for (const x of [def.lo.x, def.hi.x]) {
      for (const y of [def.lo.y, def.hi.y]) {
        for (const z of [def.lo.z, def.hi.z]) {
          const w = placementApply(p, v3Add(v3(x, y, z), def.offset));
          lo = v3Min(lo, w);
          hi = v3Max(hi, w);
        }
      }
    }
  }
  const c = v3Scale(v3Add(lo, hi), 0.5);
  return v3IsFinite(c) ? c : V3_ZERO;
}

function computeScreenBox(lo: Vec3, hi: Vec3, p: Placement, view: View): [[number, number], [number, number], number] {
  let sLoX = Infinity;
  let sLoY = Infinity;
  let sHiX = -Infinity;
  let sHiY = -Infinity;
  let dMin = Infinity;
  for (const x of [lo.x, hi.x]) {
    for (const y of [lo.y, hi.y]) {
      for (const z of [lo.z, hi.z]) {
        const w = placementApply(p, v3(x, y, z));
        const sc = viewScreen(view, w);
        const d = v3Dot(w, view.d);
        if (sc[0] < sLoX) sLoX = sc[0];
        if (sc[1] < sLoY) sLoY = sc[1];
        if (sc[0] > sHiX) sHiX = sc[0];
        if (sc[1] > sHiY) sHiY = sc[1];
        if (d < dMin) dMin = d;
      }
    }
  }
  return [[sLoX, sLoY], [sHiX, sHiY], dMin];
}

function makeCtx(
  defs: Prepared[],
  scene: Placement[],
  view: View,
  opts: Options,
  cancel: () => boolean
): HlrCtx {
  const unit = (v: Vec3) => v3IsFinite(v) && Math.abs(v3Len(v) - 1) < 1e-9;
  if (
    !unit(view.x) ||
    !unit(view.y) ||
    !unit(view.d) ||
    Math.abs(v3Dot(view.x, view.y)) >= 1e-9 ||
    Math.abs(v3Dot(view.x, view.d)) >= 1e-9 ||
    Math.abs(v3Dot(view.y, view.d)) >= 1e-9
  ) {
    throw makeHlrError('invalid', 'view');
  }
  let lo = v3(Infinity, Infinity, Infinity);
  let hi = v3(-Infinity, -Infinity, -Infinity);
  const boxes: Array<[[number, number], [number, number], number]> = [];
  for (const p of scene) {
    if (!placementIsRigid(p)) throw makeHlrError('unsupported', 'non-rigid placement');
    const def = defs[p.body];
    if (!def) throw makeHlrError('invalid', 'body index');
    for (const x of [def.lo.x, def.hi.x]) {
      for (const y of [def.lo.y, def.hi.y]) {
        for (const z of [def.lo.z, def.hi.z]) {
          const w = placementApply(p, v3(x, y, z));
          lo = v3Min(lo, w);
          hi = v3Max(hi, w);
        }
      }
    }
    boxes.push(computeScreenBox(def.lo, def.hi, p, view));
  }
  const scale = Math.max(v3Len(v3Sub(hi, lo)), 1e-9);
  return {
    defs,
    scene,
    boxes,
    view,
    scale,
    epsOwn: 1e-6 * scale,
    epsOther: 1e-12 * scale,
    freeform: opts.freeform,
    maxRays: opts.max_rays,
    rays: 0,
    surfaceTests: 0,
    transitions: 0,
    cancel,
  };
}

function screenSamples(t: Track, ctx: HlrCtx): { samples: Array<[number, [number, number]]>; sags: number[] } {
  const p = ctx.scene[t.placement];
  const proj = (x: number): [number, number] => viewScreen(ctx.view, placementApply(p, c3At(t.curve, x)));
  if (t.curve.kind === 'line') {
    const a = proj(t.range[0]);
    const b = proj(t.range[1]);
    return {
      samples: [
        [t.range[0], a],
        [t.range[1], b],
      ],
      sags: [0],
    };
  }
  const [d0, d1] = t.range;
  let ts: number[] = [];
  if (t.curve.kind === 'polyline') {
    ts.push(d0);
    for (let i = Math.floor(d0) + 1; i < Math.ceil(d1); i++) {
      if (i > d0 && i < d1) ts.push(i);
    }
    ts.push(d1);
  } else {
    const nInit = t.curve.kind === 'arc' ? Math.max(16, Math.ceil(((d1 - d0) / TAU) * 64)) : 16;
    for (let i = 0; i <= nInit; i++) ts.push(d0 + ((d1 - d0) * i) / nInit);
  }
  // Screen samples are used solely for finding crossing candidates; analytic conics remain exact in pieceGeometry.
  const target = 1e-5 * Math.max(ctx.scale, 1);
  let pts = ts.map((x) => ({ t: x, s: proj(x) }));

  if (t.curve.kind !== 'polyline') {
    for (let pass = 0; pass < 6; pass++) {
      const next: typeof pts = [];
      let split = false;
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        next.push(a);
        const m = 0.5 * (a.t + b.t);
        const sm = proj(m);
        if (next.length < 256 && pointSegment2D(sm, a.s, b.s) > target) {
          next.push({ t: m, s: sm });
          split = true;
        }
      }
      next.push(pts[pts.length - 1]);
      pts = next;
      if (!split) break;
    }
  }
  const sags: number[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (t.curve.kind === 'polyline') {
      sags.push(0);
    } else {
      const sm = proj(0.5 * (a.t + b.t));
      sags.push(pointSegment2D(sm, a.s, b.s));
    }
  }
  return { samples: pts.map((q) => [q.t, q.s]), sags };
}

function segHits(
  a: [number, number],
  b: [number, number],
  c: [number, number],
  d: [number, number],
  tol: number,
  overlaps: boolean
): Array<[number, number]> {
  const rx = b[0] - a[0];
  const ry = b[1] - a[1];
  const sx = d[0] - c[0];
  const sy = d[1] - c[1];
  const den = rx * sy - ry * sx;
  const wx = c[0] - a[0];
  const wy = c[1] - a[1];
  const rl = Math.hypot(rx, ry);
  const sl = Math.hypot(sx, sy);
  if (rl <= 0 || sl <= 0) return [];
  if (Math.abs(den) > 1e-6 * rl * sl) {
    const u = (wx * sy - wy * sx) / den;
    const v = (wx * ry - wy * rx) / den;
    const tu = tol / rl;
    const tv = tol / sl;
    if (u >= -tu && u <= 1 + tu && v >= -tv && v <= 1 + tv) {
      return [[clampTo(u, 0, 1), clampTo(v, 0, 1)]];
    }
    return [];
  }
  const dist = Math.abs(wx * ry - wy * rx) / rl;
  if (dist > tol || !overlaps) return [];
  const along = (p: [number, number]) => ((p[0] - a[0]) * rx + (p[1] - a[1]) * ry) / (rl * rl);
  const back = (p: [number, number]) => ((p[0] - c[0]) * sx + (p[1] - c[1]) * sy) / (sl * sl);
  const out: Array<[number, number]> = [];
  const candidates: Array<[number, number]> = [
    [along(c), 0],
    [along(d), 1],
    [0, back(a)],
    [1, back(b)],
  ];
  for (const [u, v] of candidates) {
    if (u >= 0 && u <= 1 && v >= 0 && v <= 1) out.push([u, v]);
  }
  return out;
}

function refineCrossing(
  a: Track,
  sa: number,
  b: Track,
  sb: number,
  ctx: HlrCtx
): [number, number] {
  if (a.curve.kind === 'polyline' || b.curve.kind === 'polyline') return [sa, sb];
  const pa = ctx.scene[a.placement];
  const pb = ctx.scene[b.placement];
  const fa = (s: number) => viewScreen(ctx.view, placementApply(pa, c3At(a.curve, s)));
  const fb = (s: number) => viewScreen(ctx.view, placementApply(pb, c3At(b.curve, s)));
  const da = (s: number) => viewScreen(ctx.view, placementWorldDir(pa, c3D1(a.curve, s)));
  const db = (s: number) => viewScreen(ctx.view, placementWorldDir(pb, c3D1(b.curve, s)));
  let s = sa;
  let t = sb;
  for (let it = 0; it < 24; it++) {
    const p = fa(s);
    const q = fb(t);
    const fx = p[0] - q[0];
    const fy = p[1] - q[1];
    const ja = da(s);
    const jb = db(t);
    const det = ja[0] * -jb[1] - -jb[0] * ja[1];
    if (Math.abs(det) <= 1e-14 * (1 + Math.abs(ja[0]) + Math.abs(ja[1])) * (1 + Math.abs(jb[0]) + Math.abs(jb[1]))) {
      return [sa, sb];
    }
    const ds = (-fx * -jb[1] - -jb[0] * -fy) / det;
    const dt = (ja[0] * -fy - -fx * ja[1]) / det;
    s += ds;
    t += dt;
    if (Math.abs(ds) + Math.abs(dt) <= 1e-15 * (1 + Math.abs(s) + Math.abs(t))) break;
  }
  const ok = (x: number, r: [number, number]) =>
    Number.isFinite(x) && x >= r[0] - 1e-12 * (r[1] - r[0]) && x <= r[1] + 1e-12 * (r[1] - r[0]);
  const close =
    Math.abs(s - sa) <= 0.5 * (a.range[1] - a.range[0]) &&
    Math.abs(t - sb) <= 0.5 * (b.range[1] - b.range[0]);
  if (ok(s, a.range) && ok(t, b.range) && close) {
    return [clampTo(s, a.range[0], a.range[1]), clampTo(t, b.range[0], b.range[1])];
  }
  return [sa, sb];
}

function findCrossings(tracks: Track[], ctx: HlrCtx): { count: number; tests: number } {
  interface Chord {
    ti: number;
    si: number;
    a: [number, number];
    b: [number, number];
    sag: number;
  }
  const chords: Chord[] = [];
  let loX = Infinity;
  let loY = Infinity;
  let hiX = -Infinity;
  let hiY = -Infinity;
  for (let ti = 0; ti < tracks.length; ti++) {
    const tr = tracks[ti];
    for (let si = 0; si + 1 < tr.samples.length; si++) {
      const a = tr.samples[si][1];
      const b = tr.samples[si + 1][1];
      const sag = tr.sags[si] ?? 0;
      chords.push({ ti, si, a, b, sag });
      loX = Math.min(loX, a[0], b[0]);
      loY = Math.min(loY, a[1], b[1]);
      hiX = Math.max(hiX, a[0], b[0]);
      hiY = Math.max(hiY, a[1], b[1]);
    }
  }
  if (chords.length === 0) return { count: 0, tests: 0 };

  const tol = 1e-7 + 1e-9 * ctx.scale;
  const n = Math.min(128, Math.max(1, Math.ceil(Math.sqrt(chords.length))));
  const cellX = Math.max(tol * 2, (hiX - loX) / n);
  const cellY = Math.max(tol * 2, (hiY - loY) / n);
  const atX = (x: number) => Math.min(n - 1, Math.max(0, Math.floor((x - loX) / cellX)));
  const atY = (y: number) => Math.min(n - 1, Math.max(0, Math.floor((y - loY) / cellY)));

  const grid: number[][] = Array.from({ length: n * n }, () => []);
  for (let ci = 0; ci < chords.length; ci++) {
    const ch = chords[ci];
    const pad = ch.sag + tol;
    const x0 = atX(Math.min(ch.a[0], ch.b[0]) - pad);
    const x1 = atX(Math.max(ch.a[0], ch.b[0]) + pad);
    const y0 = atY(Math.min(ch.a[1], ch.b[1]) - pad);
    const y1 = atY(Math.max(ch.a[1], ch.b[1]) + pad);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        grid[y * n + x].push(ci);
      }
    }
  }

  let count = 0;
  let tests = 0;
  const seenPairs = new Set<number>();
  const mul = chords.length + 1;

  const coincidentArcPair = new Map<number, boolean>();
  const isCoincidentArcs = (ti: number, tj: number): boolean => {
    const a = ti < tj ? ti : tj;
    const b = ti < tj ? tj : ti;
    const key = a * (tracks.length + 1) + b;
    const cached = coincidentArcPair.get(key);
    if (cached !== undefined) return cached;
    const ta = tracks[a];
    const tb = tracks[b];
    if (ta.curve.kind !== 'arc' || tb.curve.kind !== 'arc') {
      coincidentArcPair.set(key, false);
      return false;
    }
    const pa = ctx.scene[ta.placement];
    const pb = ctx.scene[tb.placement];
    const ca = viewScreen(ctx.view, placementApply(pa, ta.curve.o));
    const cb = viewScreen(ctx.view, placementApply(pb, tb.curve.o));
    const cTol = 1e-4 * Math.max(1, ctx.scale);
    if (
      Math.hypot(ca[0] - cb[0], ca[1] - cb[1]) > cTol ||
      Math.abs(ta.curve.r[0] - tb.curve.r[0]) > cTol ||
      Math.abs(ta.curve.r[1] - tb.curve.r[1]) > cTol
    ) {
      coincidentArcPair.set(key, false);
      return false;
    }
    // Check if the two projected circles/ellipses lie in the same projected plane shape (same projected x/y axes)
    const xA = viewScreen(ctx.view, placementWorldDir(pa, ta.curve.x));
    const yA = viewScreen(ctx.view, placementWorldDir(pa, ta.curve.y));
    const xB = viewScreen(ctx.view, placementWorldDir(pb, tb.curve.x));
    const yB = viewScreen(ctx.view, placementWorldDir(pb, tb.curve.y));
    const nA = viewScreen(ctx.view, placementWorldDir(pa, v3Cross(ta.curve.x, ta.curve.y)));
    const nB = viewScreen(ctx.view, placementWorldDir(pb, v3Cross(tb.curve.x, tb.curve.y)));
    const sameNormal2D = Math.abs(nA[0] * nB[1] - nA[1] * nB[0]) < 1e-5;
    const samePlane =
      sameNormal2D &&
      Math.abs(Math.hypot(nA[0], nA[1]) - Math.hypot(nB[0], nB[1])) < 1e-5 &&
      Math.abs(Math.hypot(xA[0], xA[1]) + Math.hypot(yA[0], yA[1]) - (Math.hypot(xB[0], xB[1]) + Math.hypot(yB[0], yB[1]))) < 1e-4;
    const sameAxes =
      (Math.hypot(xA[0] - xB[0], xA[1] - xB[1]) < 1e-4 && Math.hypot(yA[0] - yB[0], yA[1] - yB[1]) < 1e-4) ||
      (Math.hypot(xA[0] + xB[0], xA[1] + xB[1]) < 1e-4 && Math.hypot(yA[0] + yB[0], yA[1] + yB[1]) < 1e-4) ||
      samePlane;
    coincidentArcPair.set(key, sameAxes);
    return sameAxes;
  };

  const pushSplit = (tr: Track, s: number): boolean => {
    const span = Math.max(1e-12, tr.range[1] - tr.range[0]);
    const dt = 1e-6 * span;
    for (let i = tr.splits.length - 1; i >= Math.max(0, tr.splits.length - 16); i--) {
      if (Math.abs(tr.splits[i] - s) <= dt) return false;
    }
    tr.splits.push(s);
    return true;
  };

  for (let cell = 0; cell < grid.length; cell++) {
    const bucket = grid[cell];
    if (bucket.length < 2) continue;
    for (let i = 0; i < bucket.length; i++) {
      const ci = bucket[i];
      const ca = chords[ci];
      for (let j = i + 1; j < bucket.length; j++) {
        const cj = bucket[j];
        const cb = chords[cj];
        if (ca.ti === cb.ti && Math.abs(ca.si - cb.si) <= 1) continue;
        if (ca.ti !== cb.ti && isCoincidentArcs(ca.ti, cb.ti)) continue;
        const pKey = ci < cj ? ci * mul + cj : cj * mul + ci;
        if (seenPairs.has(pKey)) continue;
        seenPairs.add(pKey);

        const pad = ca.sag + cb.sag + tol;
        if (
          Math.max(ca.a[0], ca.b[0]) + pad < Math.min(cb.a[0], cb.b[0]) ||
          Math.max(cb.a[0], cb.b[0]) + pad < Math.min(ca.a[0], ca.b[0]) ||
          Math.max(ca.a[1], ca.b[1]) + pad < Math.min(cb.a[1], cb.b[1]) ||
          Math.max(cb.a[1], cb.b[1]) + pad < Math.min(ca.a[1], ca.b[1])
        ) {
          continue;
        }
        tests++;
        const ta = tracks[ca.ti];
        const tb = tracks[cb.ti];
        const overlaps =
          ca.ti !== cb.ti && ta.curve.kind === 'line' && tb.curve.kind === 'line';
        const hits = segHits(ca.a, ca.b, cb.a, cb.b, pad, overlaps);
        for (const [u, v] of hits) {
          const sa0 = ta.samples[ca.si][0] + (ta.samples[ca.si + 1][0] - ta.samples[ca.si][0]) * u;
          const sb0 = tb.samples[cb.si][0] + (tb.samples[cb.si + 1][0] - tb.samples[cb.si][0]) * v;
          const [sa, sb] = refineCrossing(ta, sa0, tb, sb0, ctx);
          const addedA = pushSplit(ta, sa);
          const addedB = pushSplit(tb, sb);
          if (addedA || addedB) count++;
        }
      }
    }
  }
  return { count, tests };
}

function nearestParam(c: C3, range: [number, number], p: Vec3, tol: number): number | null {
  const N = 64;
  const [a, b] = range;
  if (!(Number.isFinite(a) && Number.isFinite(b) && b > a)) return null;
  const at = (i: number) => a + ((b - a) * i) / N;
  const dist = (t: number) => v3Dist(c3At(c, t), p);
  let best = 0;
  let bestD = dist(at(0));
  for (let i = 1; i <= N; i++) {
    const d = dist(at(i));
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  let lo = at(Math.max(0, best - 1));
  let hi = at(Math.min(N, best + 1));
  const g = 0.5 * (Math.sqrt(5) - 1);
  for (let it = 0; it < 64; it++) {
    const m1 = hi - g * (hi - lo);
    const m2 = lo + g * (hi - lo);
    if (dist(m1) <= dist(m2)) hi = m2;
    else lo = m1;
  }
  const t = 0.5 * (lo + hi);
  return dist(t) <= tol ? t : null;
}

function contactSplits(tracks: Track[], ctx: HlrCtx): void {
  const tol = 1e-7 + 1e-9 * ctx.scale;
  const edgesOf = new Map<number, number[]>();
  for (let ei = 0; ei < tracks.length; ei++) {
    const tr = tracks[ei];
    if (tr.source.kind === 'edge') {
      let arr = edgesOf.get(tr.placement);
      if (!arr) {
        arr = [];
        edgesOf.set(tr.placement, arr);
      }
      arr.push(ei);
    }
  }
  for (const sil of tracks) {
    if (sil.source.kind !== 'silhouette') continue;
    const ends = [c3At(sil.curve, sil.range[0]), c3At(sil.curve, sil.range[1])];
    const place = ctx.scene[sil.placement];
    const onScreen = ends.map((p) => viewScreen(ctx.view, placementApply(place, p)));
    const edgeIndices = edgesOf.get(sil.placement) ?? [];
    for (const ei of edgeIndices) {
      const edge = tracks[ei];
      if (!edge.own.some((f) => sil.own.includes(f))) continue;
      let maxSag = 0;
      for (const s of edge.sags) if (s > maxSag) maxSag = s;
      const sag = maxSag + tol;
      let loX = Infinity;
      let loY = Infinity;
      let hiX = -Infinity;
      let hiY = -Infinity;
      for (const [, sc] of edge.samples) {
        loX = Math.min(loX, sc[0]);
        loY = Math.min(loY, sc[1]);
        hiX = Math.max(hiX, sc[0]);
        hiY = Math.max(hiY, sc[1]);
      }
      for (let k = 0; k < 2; k++) {
        const [x, y] = onScreen[k];
        if (x < loX - sag || x > hiX + sag || y < loY - sag || y > hiY + sag) continue;
        const t = nearestParam(edge.curve, edge.range, ends[k], tol);
        if (t !== null) {
          const span = edge.range[1] - edge.range[0];
          if (t > edge.range[0] + 1e-12 * span && t < edge.range[1] - 1e-12 * span) {
            edge.splits.push(t);
          }
        }
      }
    }
  }
}

function foldCuts(c: C3, range: [number, number], p: Placement, view: View): number[] {
  if (c.kind !== 'arc') return [];
  const lin = (w: Vec3): [number, number] => viewScreen(view, placementWorldDir(p, w));
  const u = lin(v3Scale(c.x, c.r[0]));
  const v = lin(v3Scale(c.y, c.r[1]));
  const uLen = Math.hypot(u[0], u[1]);
  const vLen = Math.hypot(v[0], v[1]);
  const long = uLen >= vLen ? u : v;
  const len = Math.max(uLen, vLen);
  const cross = Math.abs(u[0] * v[1] - u[1] * v[0]);
  if (!(len > 0 && cross <= 1e-12 * len * len)) return [];
  const along = (w: [number, number]) => (w[0] * long[0] + w[1] * long[1]) / len;
  const base = Math.atan2(along(v), along(u));
  const lo = Math.min(range[0], range[1]);
  const hi = Math.max(range[0], range[1]);
  if (!(Number.isFinite(lo) && Number.isFinite(hi)) || hi - lo > 4 * Math.PI) return [];
  const first = Math.ceil((lo - base) / Math.PI);
  const out: number[] = [];
  for (let k = 0; k < 6; k++) {
    const t = base + (first + k) * Math.PI;
    if (t > lo && t < hi) out.push(t);
  }
  return out;
}

function buildShadowBoxes(defs: Prepared[], scene: Placement[], view: View, unsupported: Unsupported[]): ShadowBox[] {
  const out: ShadowBox[] = [];
  for (const u of unsupported) {
    const p = scene[u.placement];
    const f = defs[p.body]?.faces[u.face];
    if (!p || !f) continue;
    const [lo, hi, dMin] = computeScreenBox(f.lo, f.hi, p, view);
    out.push({ placement: u.placement, face: u.face, lo, hi, dMin });
  }
  return out;
}

function inShadow(t: Track, r: [number, number], shadows: ShadowBox[], ctx: HlrCtx): boolean {
  if (shadows.length === 0) return false;
  const p = ctx.scene[t.placement];
  const mid = placementApply(p, c3At(t.curve, 0.5 * (r[0] + r[1])));
  const sc = viewScreen(ctx.view, mid);
  const d = v3Dot(mid, ctx.view.d);
  for (const sb of shadows) {
    if (sb.placement === t.placement && t.own.includes(sb.face)) continue;
    if (
      sc[0] >= sb.lo[0] &&
      sc[0] <= sb.hi[0] &&
      sc[1] >= sb.lo[1] &&
      sc[1] <= sb.hi[1] &&
      d >= sb.dMin - ctx.epsOwn
    ) {
      return true;
    }
  }
  return false;
}

function runsInsideItsBody(ctx: HlrCtx, placementIdx: number, world: Vec3, toward: Vec3): boolean {
  const q = ctx.scene[placementIdx];
  const def = ctx.defs[q.body];
  if (!def || !def.closed) return false;
  for (const f of def.faces) {
    if (f.bound > 0 || f.analytic.kind === 'other') return false;
    if (f.analytic.kind === 'plane' && f.surface.kind !== 'plane') return false;
  }
  const size = v3Len(v3Sub(def.hi, def.lo));
  const step = Math.max(10 * ctx.epsOwn, Math.min(1e3 * ctx.epsOwn, 1e-3 * size));
  const inside = placementLocal(q, v3Add(world, v3Scale(toward, step)));
  const dirs: Vec3[] = [
    v3(0.5377, 0.3291, 0.7761),
    v3(-0.6123, 0.7019, -0.3638),
    v3(0.2436, -0.8572, 0.4539),
  ];
  const pad = v3(step, step, step);
  const hits: Hit[] = [];

  for (const rawD of dirs) {
    const d = v3Normalized(rawD);
    if (!d) continue;
    let crossings = 0;
    let clear = true;
    for (const f of def.faces) {
      const sl = slab(inside, d, v3Sub(f.lo, pad), v3Add(f.hi, pad));
      if (!sl) continue;
      const range: [number, number] = [Math.min(sl[0], -step), sl[1]];
      if (!(range[1] >= range[0])) continue;
      ctx.surfaceTests++;
      hits.length = 0;
      s3RayAs(f.surface, f.analytic, inside, d, range, hits);
      for (const h of hits) {
        if (h.grazing || Math.abs(h.lam) <= 0.5 * step) {
          clear = false;
          break;
        }
        if (h.lam < 0) continue;
        const p = s3Point(f.surface, h.uv);
        const tol = 2 * f.trim.chordError + 1e-7 * v3Len(v3Sub(f.hi, f.lo));
        if (f.trim.near(p, tol)) {
          clear = false;
          break;
        }
        const inc = f.trim.contains(h.uv);
        if (inc === null) {
          clear = false;
          break;
        }
        if (inc) crossings++;
      }
      if (!clear) break;
    }
    if (clear) return crossings % 2 === 1;
  }
  return false;
}

function classifyPoint(
  ctx: HlrCtx,
  placementIdx: number,
  own: number[],
  ownEps: number,
  world: Vec3
): Visibility {
  ctx.rays++;
  if (ctx.rays > ctx.maxRays) throw makeHlrError('budget', 'ray');
  const sc = viewScreen(ctx.view, world);
  const depth = v3Dot(world, ctx.view.d);
  const toward = v3Neg(ctx.view.d);
  let uncertain = false;
  const hits: Hit[] = [];

  for (let qi = 0; qi < ctx.scene.length; qi++) {
    const q = ctx.scene[qi];
    const [slo, shi, dMin] = ctx.boxes[qi];
    const pad = ctx.epsOther;
    if (sc[0] < slo[0] - pad || sc[0] > shi[0] + pad || sc[1] < slo[1] - pad || sc[1] > shi[1] + pad || dMin > depth) {
      continue;
    }
    const def = ctx.defs[q.body];
    const p0 = placementLocal(q, world);
    const dl = placementLocalDir(q, toward);

    for (let fi = 0; fi < def.faces.length; fi++) {
      const f = def.faces[fi];
      const isOwn = qi === placementIdx && own.includes(fi);
      const sl = slab(p0, dl, f.lo, f.hi);
      if (!sl) continue;
      const eps = isOwn ? ownEps : ctx.epsOther;
      const range: [number, number] = [Math.max(sl[0], eps), sl[1]];
      if (!(range[1] >= range[0])) continue;
      ctx.surfaceTests++;
      hits.length = 0;
      s3RayAs(f.surface, f.analytic, p0, dl, range, hits);
      const start = isOwn ? ownEps : ctx.epsOwn;

      for (const h of hits) {
        let margin = 0;
        if (f.bound > 0) {
          const n = s3Normal(f.surface, h.uv);
          const c = n ? Math.abs(v3Dot(n, dl)) : 0;
          if (!(c > 0)) {
            uncertain = true;
            continue;
          }
          margin = f.bound / c;
        }
        const p = s3Point(f.surface, h.uv);
        const tol = 2 * f.trim.chordError + 1e-7 * v3Len(v3Sub(f.hi, f.lo)) + margin;
        if (f.trim.near(p, tol)) {
          uncertain = true;
          continue;
        }
        const inside = f.trim.contains(h.uv);
        if (inside === null) {
          uncertain = true;
        } else if (inside) {
          const unsure = f.freeform && !ctx.freeform;
          if (unsure || h.grazing || h.lam < start + margin) {
            uncertain = true;
          } else {
            return 'hidden';
          }
        }
      }
    }
  }

  if (uncertain && runsInsideItsBody(ctx, placementIdx, world, toward)) {
    return 'hidden';
  }
  return uncertain ? 'uncertain' : 'visible';
}

function classifyRange(t: Track, a: number, b: number, ctx: HlrCtx): Array<[[number, number], Visibility]> {
  const place = ctx.scene[t.placement];
  const at = (x: number) => classifyPoint(ctx, t.placement, t.own, t.ownEps, placementApply(place, c3At(t.curve, x)));
  const fr = [0.1, 0.3, 0.5, 0.7, 0.9];
  const xs = fr.map((f) => a + (b - a) * f);
  const states = xs.map(at);
  const out: Array<[[number, number], Visibility]> = [];
  let start = a;
  for (let k = 0; k < xs.length; k++) {
    const s = states[k];
    const x = xs[k];
    if (k + 1 < xs.length) {
      const next = states[k + 1];
      const nx = xs[k + 1];
      if (next !== s) {
        ctx.transitions++;
        let lo = x;
        let hi = nx;
        for (let it = 0; it < 36; it++) {
          const mid = 0.5 * (lo + hi);
          if (at(mid) === s) lo = mid;
          else hi = mid;
        }
        const cut = 0.5 * (lo + hi);
        out.push([[start, cut], s]);
        start = cut;
      }
    } else {
      out.push([[start, b], s]);
    }
  }
  return out;
}

function classifyTrack(t: Track, ctx: HlrCtx, shadows: ShadowBox[]): Piece[] {
  const span = t.range[1] - t.range[0];
  const cuts = [...t.splits, t.range[0], t.range[1]].filter((x) => x >= t.range[0] && x <= t.range[1]);
  cuts.sort((a, b) => a - b);
  const dedup: number[] = [];
  for (const c of cuts) {
    const prev = dedup[dedup.length - 1];
    if (
      prev === undefined ||
      (c !== prev && !(Math.abs(c - prev) <= 1e-10 * span && v3Dist(c3At(t.curve, c), c3At(t.curve, prev)) <= 1e-9 * Math.max(1, ctx.scale)))
    ) {
      dedup.push(c);
    }
  }

  const pieces: Piece[] = [];
  const place = ctx.scene[t.placement];
  for (let i = 0; i + 1 < dedup.length; i++) {
    const a = dedup[i];
    const b = dedup[i + 1];
    for (const [r, rawVis] of classifyRange(t, a, b, ctx)) {
      const vis: Visibility = rawVis === 'visible' && inShadow(t, r, shadows, ctx) ? 'uncertain' : rawVis;
      const last = pieces[pieces.length - 1];
      if (last && last.visibility === vis && Math.abs(last.t[1] - r[0]) <= 1e-12 * Math.max(span, 1e-300)) {
        last.t[1] = r[1];
      } else {
        pieces.push({
          t: [r[0], r[1]],
          visibility: vis,
          covered: false,
          geometry: [],
          accuracy: t.acc,
          points: [],
          sag: 0,
        });
      }
    }
  }

  for (const piece of pieces) {
    const pts: Array<[number, number]> = [viewScreen(ctx.view, placementApply(place, c3At(t.curve, piece.t[0])))];
    for (const [tp, sc] of t.samples) {
      if (tp > piece.t[0] && tp < piece.t[1]) pts.push(sc);
    }
    pts.push(viewScreen(ctx.view, placementApply(place, c3At(t.curve, piece.t[1]))));
    piece.points = pts;
    let maxSag = 0;
    for (let i = 0; i < t.sags.length; i++) {
      if (t.samples[i + 1][0] > piece.t[0] && t.samples[i][0] < piece.t[1]) {
        if (t.sags[i] > maxSag) maxSag = t.sags[i];
      }
    }
    piece.sag = maxSag;
  }
  return pieces;
}

function coverPieces(lines: Line[], tol: number, step: number): void {
  interface CSeg {
    li: number;
    pi: number;
    vis: Visibility;
    a: [number, number];
    b: [number, number];
    sag: number;
  }
  const segs: CSeg[] = [];
  let maxSag = 0;
  let loX = Infinity;
  let loY = Infinity;
  let hiX = -Infinity;
  let hiY = -Infinity;
  for (let li = 0; li < lines.length; li++) {
    const pcs = lines[li].pieces;
    for (let pi = 0; pi < pcs.length; pi++) {
      const p = pcs[pi];
      if (p.visibility === 'uncertain') continue;
      if (p.sag > maxSag) maxSag = p.sag;
      for (let k = 0; k + 1 < p.points.length; k++) {
        const a = p.points[k];
        const b = p.points[k + 1];
        segs.push({ li, pi, vis: p.visibility, a, b, sag: p.sag });
        loX = Math.min(loX, a[0], b[0]);
        loY = Math.min(loY, a[1], b[1]);
        hiX = Math.max(hiX, a[0], b[0]);
        hiY = Math.max(hiY, a[1], b[1]);
      }
    }
  }
  if (segs.length === 0) return;

  const reach = maxSag * 2 + tol;
  const n = Math.min(128, Math.max(1, Math.ceil(Math.sqrt(segs.length))));
  const cellX = Math.max(reach, (hiX - loX) / n);
  const cellY = Math.max(reach, (hiY - loY) / n);
  const atX = (x: number) => Math.min(n - 1, Math.max(0, Math.floor((x - loX) / cellX)));
  const atY = (y: number) => Math.min(n - 1, Math.max(0, Math.floor((y - loY) / cellY)));

  const grid: number[][] = Array.from({ length: n * n }, () => []);
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    for (let y = atY(Math.min(s.a[1], s.b[1]) - reach); y <= atY(Math.max(s.a[1], s.b[1]) + reach); y++) {
      for (let x = atX(Math.min(s.a[0], s.b[0]) - reach); x <= atX(Math.max(s.a[0], s.b[0]) + reach); x++) {
        grid[y * n + x].push(i);
      }
    }
  }

  const hides = (li: number, pi: number, own: Visibility, oLi: number, oPi: number, state: Visibility) => {
    if (li === oLi && pi === oPi) return false;
    if ((own === 'hidden' || own === 'uncertain') && state === 'visible') return true;
    if (own === 'visible' && state === 'visible') return oLi < li;
    if (own === 'hidden' && state === 'hidden') return oLi < li || (oLi === li && oPi < pi);
    return false;
  };

  const near = (li: number, pi: number, own: Visibility, q: [number, number], slack: number) => {
    const bucket = grid[atY(q[1]) * n + atX(q[0])];
    for (const si of bucket) {
      const s = segs[si];
      if (hides(li, pi, own, s.li, s.pi, s.vis) && pointSegment2D(q, s.a, s.b) <= tol + s.sag + slack) {
        return true;
      }
    }
    return false;
  };

  for (let li = 0; li < lines.length; li++) {
    const pcs = lines[li].pieces;
    for (let pi = 0; pi < pcs.length; pi++) {
      const p = pcs[pi];
      if (p.points.length === 0) continue;
      let covered = true;
      if (p.points.length === 1) {
        covered = near(li, pi, p.visibility, p.points[0], p.sag);
      } else {
        for (let k = 0; k + 1 < p.points.length && covered; k++) {
          const a = p.points[k];
          const b = p.points[k + 1];
          const steps = Math.min(200, Math.max(1, Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) / step)));
          for (let j = 0; j <= steps; j++) {
            const f = j / steps;
            if (!near(li, pi, p.visibility, [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], p.sag)) {
              covered = false;
              break;
            }
          }
        }
      }
      p.covered = covered;
    }
  }
}

function pieceGeometry(
  t: Track,
  piece: Piece,
  p: Placement,
  view: View
): [Seg2[], CurveAccuracy] {
  const c = t.curve;
  const s = (q: Vec3): Vec2 => {
    const v = viewScreen(view, placementApply(p, q));
    return { x: v[0], y: v[1] };
  };
  const chords = (): [Seg2[], CurveAccuracy] => {
    const segs: Seg2[] = [];
    for (let i = 0; i + 1 < piece.points.length; i++) {
      segs.push({
        kind: 'line',
        a: { x: piece.points[i][0], y: piece.points[i][1] },
        b: { x: piece.points[i + 1][0], y: piece.points[i + 1][1] },
      });
    }
    return [segs, { kind: 'sampled', max_sample_deviation_mm: piece.sag }];
  };

  if (c.kind === 'line' && t.acc.kind === 'analytic') {
    return [
      [{ kind: 'line', a: s(c3At(c, piece.t[0])), b: s(c3At(c, piece.t[1])) }],
      { kind: 'analytic' },
    ];
  }

  if (t.acc.kind === 'analytic') {
    let frame: { o: Vec3; u: Vec3; v: Vec3; isAngle: boolean } | null = null;
    if (c.kind === 'arc') {
      frame = { o: c.o, u: v3Scale(c.x, c.r[0]), v: v3Scale(c.y, c.r[1]), isAngle: true };
    } else {
      const circ = asCircle(c, 1e-9);
      if (circ) {
        const e1 = v3Normalized(v3Sub(c3At(c, t.range[0]), circ.center));
        if (e1) {
          frame = {
            o: circ.center,
            u: v3Scale(e1, circ.radius),
            v: v3Scale(v3Cross(circ.normal, e1), circ.radius),
            isAngle: false,
          };
        }
      }
    }
    if (!frame) return chords();
    const { o, u, v, isAngle } = frame;
    if (!isAngle) return chords(); // non-angle spline circle falls back cleanly to high-density chords

    const a0 = piece.t[0];
    const a1 = piece.t[1];
    const o2 = s(o);
    const u2a = viewScreen(view, placementWorldDir(p, u));
    const v2a = viewScreen(view, placementWorldDir(p, v));
    const u2Len2 = u2a[0] * u2a[0] + u2a[1] * u2a[1];
    const v2Len2 = v2a[0] * v2a[0] + v2a[1] * v2a[1];
    const scale2 = u2Len2 + v2Len2;
    const cross = Math.abs(u2a[0] * v2a[1] - u2a[1] * v2a[0]);

    // Edge-on circle/ellipse -> exact single analytic segment
    if (scale2 > 0 && cross <= 1e-12 * scale2) {
      const basis = u2Len2 >= v2Len2 ? u2a : v2a;
      const bLen = Math.hypot(basis[0], basis[1]);
      if (bLen > 0) {
        const dirX = basis[0] / bLen;
        const dirY = basis[1] / bLen;
        const cu = u2a[0] * dirX + u2a[1] * dirY;
        const cv = v2a[0] * dirX + v2a[1] * dirY;
        const amp = Math.hypot(cu, cv);
        const phi = Math.atan2(cv, cu);
        const along = (ang: number) => cu * Math.cos(ang) + cv * Math.sin(ang);
        const at = (d: number): Vec2 => ({ x: o2.x + dirX * d, y: o2.y + dirY * d });
        const lo = Math.min(a0, a1);
        const hi = Math.max(a0, a1);
        let sMin = Math.min(along(a0), along(a1));
        let sMax = Math.max(along(a0), along(a1));
        if (hi - lo >= TAU) {
          sMin = -amp;
          sMax = amp;
        } else {
          const loK = Math.floor((lo - phi) / Math.PI);
          const hiK = Math.ceil((hi - phi) / Math.PI);
          for (let step = loK; step <= hiK; step++) {
            const e = phi + step * Math.PI;
            if (e > lo && e < hi) {
              const se = along(e);
              sMin = Math.min(sMin, se);
              sMax = Math.max(sMax, se);
            }
          }
        }
        return [[{ kind: 'line', a: at(sMin), b: at(sMax) }], { kind: 'analytic' }];
      }
    }

    // Quarter-arc exact rational quadratic Bezier conics (`Seg2::Conic`)
    const nSegs = Math.max(1, Math.ceil(Math.abs(a1 - a0) / HALF_PI));
    const atPt = (ang: number) => v3Add(o, v3Add(v3Scale(u, Math.cos(ang)), v3Scale(v, Math.sin(ang))));
    const out: Seg2[] = [];
    for (let k = 0; k < nSegs; k++) {
      const b0 = a0 + ((a1 - a0) * k) / nSegs;
      const b1 = a0 + ((a1 - a0) * (k + 1)) / nSegs;
      const m = 0.5 * (b0 + b1);
      const h = 0.5 * (b1 - b0);
      const w = Math.cos(h);
      if (w <= 1e-12) return chords();
      out.push({
        kind: 'conic',
        a: s(atPt(b0)),
        apex: s(v3Add(o, v3Scale(v3Add(v3Scale(u, Math.cos(m)), v3Scale(v, Math.sin(m))), 1 / w))),
        b: s(atPt(b1)),
        w,
      });
    }
    return [out, { kind: 'analytic' }];
  }

  return chords();
}

function joinEdgeOn(line: Line, tol: number): void {
  type Span = { lo: number; hi: number; piece: Piece };
  const union = (list: Span[]): Span[] => {
    list.sort((x, y) => x.lo - y.lo);
    const out: Array<Span & { len: number }> = [];
    for (const s of list) {
      const last = out[out.length - 1];
      if (last && s.lo <= last.hi + tol) {
        if (s.hi - s.lo > last.len) {
          last.piece = s.piece;
          last.len = s.hi - s.lo;
        }
        last.hi = Math.max(last.hi, s.hi);
      } else {
        out.push({ ...s, len: s.hi - s.lo });
      }
    }
    return out.map(({ lo, hi, piece }) => ({ lo, hi, piece }));
  };
  const less = (runs: Span[], above: Span[]): Span[] => {
    const out: Span[] = [];
    for (const r of runs) {
      let rest: Array<[number, number]> = [[r.lo, r.hi]];
      for (const a of above) {
        const next: Array<[number, number]> = [];
        for (const [l, h] of rest) {
          if (a.hi <= l || a.lo >= h) next.push([l, h]);
          else {
            if (a.lo > l + tol) next.push([l, a.lo]);
            if (h > a.hi + tol) next.push([a.hi, h]);
          }
        }
        rest = next;
      }
      for (const [l, h] of rest) out.push({ lo: l, hi: h, piece: r.piece });
    }
    return out;
  };

  const open: Array<{ piece: Piece; a: Vec2; b: Vec2 }> = [];
  for (const p of line.pieces) {
    if (p.covered) continue;
    if (p.geometry.length !== 1 || p.geometry[0].kind !== 'line') return;
    open.push({ piece: p, a: p.geometry[0].a, b: p.geometry[0].b });
  }
  if (open.length < 2) return;
  let best = open[0];
  let bestLen = Math.hypot(best.b.x - best.a.x, best.b.y - best.a.y);
  for (const item of open) {
    const l = Math.hypot(item.b.x - item.a.x, item.b.y - item.a.y);
    if (l > bestLen) {
      best = item;
      bestLen = l;
    }
  }
  if (!(bestLen > tol)) return;
  const dirX = (best.b.x - best.a.x) / bestLen;
  const dirY = (best.b.y - best.a.y) / bestLen;
  const along = (q: Vec2) => (q.x - best.a.x) * dirX + (q.y - best.a.y) * dirY;
  const off = (q: Vec2) => Math.abs((q.x - best.a.x) * dirY - (q.y - best.a.y) * dirX);

  const visible: Span[] = [];
  const uncertain: Span[] = [];
  const hidden: Span[] = [];
  for (const { piece, a, b } of open) {
    if (off(a) > tol || off(b) > tol) return;
    const s0 = along(a);
    const s1 = along(b);
    const span: Span = { lo: Math.min(s0, s1), hi: Math.max(s0, s1), piece };
    if (piece.visibility === 'visible') visible.push(span);
    else if (piece.visibility === 'uncertain') uncertain.push(span);
    else hidden.push(span);
  }
  const uVis = union(visible);
  const uUnc = less(union(uncertain), uVis);
  const uHid = less(union(hidden), [...uVis, ...uUnc]);
  const atPt = (s: number): Vec2 => ({ x: best.a.x + dirX * s, y: best.a.y + dirY * s });
  const result: Piece[] = line.pieces.filter((p) => p.covered);
  for (const item of [...uVis, ...uUnc, ...uHid]) {
    const a = atPt(item.lo);
    const b = atPt(item.hi);
    result.push({
      ...item.piece,
      geometry: [{ kind: 'line', a, b }],
      points: [
        [a.x, a.y],
        [b.x, b.y],
      ],
      sag: 0,
    });
  }
  result.sort((x, y) => x.t[0] - y.t[0]);
  line.pieces = result;
}

function shiftSeg(seg: Seg2, sh: [number, number]): Seg2 {
  if (seg.kind === 'line') {
    return {
      kind: 'line',
      a: { x: seg.a.x + sh[0], y: seg.a.y + sh[1] },
      b: { x: seg.b.x + sh[0], y: seg.b.y + sh[1] },
    };
  }
  return {
    kind: 'conic',
    a: { x: seg.a.x + sh[0], y: seg.a.y + sh[1] },
    apex: { x: seg.apex.x + sh[0], y: seg.apex.y + sh[1] },
    b: { x: seg.b.x + sh[0], y: seg.b.y + sh[1] },
    w: seg.w,
  };
}

function traceSilhouetteSetsForBody(
  def: Prepared,
  dl: Vec3,
  opts: Options,
  cancel: () => boolean
): Array<{ face: number; size: number; bound: number; sils: Sil[] }> {
  const out: Array<{ face: number; size: number; bound: number; sils: Sil[] }> = [];
  const seenSets = new Set<string>();
  for (let fi = 0; fi < def.faces.length; fi++) {
    if (cancel()) throw makeHlrError('cancelled', 'silhouettes');
    const f = def.faces[fi];
    if (f.analytic.kind === 'plane') continue;
    if (f.freeform && !opts.freeform) continue;
    if (f.trim.unsupported !== null) continue;
    const grpKey = f.group.join(',');
    if (seenSets.has(grpKey)) continue;
    seenSets.add(grpKey);

    const parts: Array<[S3, Trim]> = [];
    let maxSize = 0;
    let maxBound = 0;
    for (const member of f.group) {
      const mf = def.faces[member];
      if (!mf || mf.trim.unsupported !== null) continue;
      parts.push([mf.surface, mf.trim]);
      maxSize = Math.max(maxSize, v3Len(v3Sub(mf.hi, mf.lo)));
      maxBound = Math.max(maxBound, mf.bound);
    }
    if (parts.length === 0) continue;
    const sils = silhouettesForSet(parts, f.analytic, dl, cancel);
    if (sils.length > 0) out.push({ face: fi, size: maxSize, bound: maxBound, sils });
  }
  return out;
}

export function hiddenLines(
  defs: Prepared[],
  sceneIn: Placement[],
  view: View,
  optsIn: Partial<Options> = {},
  cancel: () => boolean = () => false
): Drawing {
  const opts = defaultOptions(optsIn);
  if (sceneIn.length > MAX_ITEMS) throw makeHlrError('budget', 'placement');

  const origin = sceneCentre(defs, sceneIn);
  const scene: Placement[] = sceneIn.map((p) => {
    const def = defs[p.body];
    return {
      ...p,
      translation: v3Sub(placementApply(p, def ? def.offset : V3_ZERO), origin),
    };
  });
  const screenShift = viewScreen(view, origin);
  const ctx = makeCtx(defs, scene, view, opts, cancel);

  const stats: Stats = {
    tracks: 0,
    silhouettes: 0,
    crossings: 0,
    crossing_tests: 0,
    pieces: 0,
    covered_pieces: 0,
    uncertain_pieces: 0,
    uncertain_uncovered: 0,
    rays: 0,
    surface_ray_tests: 0,
    unexpected_transitions: 0,
    phase_ms: [0, 0, 0, 0],
  };
  const unsupported: Unsupported[] = [];
  const tStart0 = performance.now();

  const silCache = new Map<string, Array<{ face: number; size: number; bound: number; sils: Sil[] }>>();
  const tracks: Track[] = [];
  const drawable = (e: EdgeData) =>
    !(e.kind === 'seam' || (e.kind === 'tangent' && !opts.tangent_edges));

  for (let pi = 0; pi < scene.length; pi++) {
    const p = scene[pi];
    const def = defs[p.body];
    const far =
      1e-14 * Math.max(Math.abs(def.offset.x), Math.abs(def.offset.y), Math.abs(def.offset.z));

    for (let ei = 0; ei < def.edges.length; ei++) {
      const e = def.edges[ei];
      if (!drawable(e)) continue;
      const ranges = e.ranges ?? [c3Domain(e.curve)];
      if (ranges.length === 0) continue;
      let size = 0;
      for (const fIdx of e.faces) {
        const f = def.faces[fIdx];
        if (f) size = Math.max(size, v3Len(v3Sub(f.hi, f.lo)));
      }
      const base = Math.max(1e-9 * ctx.scale, 1e-6 * size, far);
      const ownEps = e.acc.kind === 'bounded' ? Math.max(base, 10 * e.acc.max_deviation_mm) : base;
      const extFaceIds = e.faces.map((fi) => def.faces[fi]?.externalFaceId ?? fi);
      for (const range of ranges) {
        tracks.push({
          placement: pi,
          curve: e.curve,
          range: [range[0], range[1]],
          source: {
            kind: 'edge',
            edge: ei,
            tangent: e.kind === 'tangent',
            externalEdgeId: e.externalEdgeId,
            faceIds: extFaceIds,
          },
          acc: e.acc,
          own: [...e.faces],
          bound: 0,
          ownEps,
          samples: [],
          sags: [],
          splits: [],
        });
      }
    }

    for (let fi = 0; fi < def.faces.length; fi++) {
      const f = def.faces[fi];
      if (f.freeform && !opts.freeform) {
        unsupported.push({ placement: pi, face: fi, reason: 'freeform face' });
      } else if (f.trim.unsupported !== null) {
        unsupported.push({ placement: pi, face: fi, reason: f.trim.unsupported });
      }
    }

    const dl = placementLocalDir(p, view.d);
    const cacheKey = `${p.body}|${dl.x.toFixed(12)}|${dl.y.toFixed(12)}|${dl.z.toFixed(12)}`;
    let silSets = silCache.get(cacheKey);
    if (!silSets) {
      silSets = traceSilhouetteSetsForBody(def, dl, opts, cancel);
      silCache.set(cacheKey, silSets);
    }

    for (const set of silSets) {
      const f = def.faces[set.face];
      const extFaceIds = f.group.map((gi) => def.faces[gi]?.externalFaceId ?? gi);
      for (const s of set.sils) {
        let ranges = s.ranges;
        if (s.curve.kind === 'line' && def.silhouetteClips.length > 0) {
          for (const clip of def.silhouetteClips) {
            ranges = clip.remaining(s.curve.a, s.curve.b, ranges);
          }
        }
        for (const r of ranges) {
          stats.silhouettes++;
          const ownEps =
            s.acc.kind === 'sampled'
              ? Math.max(1e-9 * ctx.scale, 1e-6 * set.size, far, 2 * Math.sqrt(2 * set.size * s.acc.max_sample_deviation_mm))
              : Math.max(1e-9 * ctx.scale, 1e-6 * set.size, far);
          tracks.push({
            placement: pi,
            curve: s.curve,
            range: [r[0], r[1]],
            source: {
              kind: 'silhouette',
              face: set.face,
              externalFaceId: f.externalFaceId,
              faceIds: extFaceIds,
            },
            acc: s.acc,
            own: [...f.group],
            bound: set.bound,
            ownEps,
            samples: [],
            sags: [],
            splits: [],
          });
        }
      }
    }
    if (tracks.length > opts.max_tracks) throw makeHlrError('budget', 'curve');
  }

  stats.tracks = tracks.length;
  for (const t of tracks) {
    const res = screenSamples(t, ctx);
    t.samples = res.samples;
    t.sags = res.sags;
  }
  const tPhase1 = performance.now();
  stats.phase_ms[0] = tPhase1 - tStart0;

  // Phase 1: Crossings, contact splits, fold cuts
  const cr = findCrossings(tracks, ctx);
  stats.crossings = cr.count;
  stats.crossing_tests = cr.tests;
  contactSplits(tracks, ctx);
  const shadows = buildShadowBoxes(defs, scene, view, unsupported);
  for (const t of tracks) {
    const folds = foldCuts(t.curve, t.range, scene[t.placement], view);
    for (const f of folds) t.splits.push(f);
  }
  const tPhase2 = performance.now();
  stats.phase_ms[1] = tPhase2 - tPhase1;

  // Phase 2: Classify pieces between splits
  const lines: Line[] = [];
  for (const t of tracks) {
    if (cancel()) throw makeHlrError('cancelled', 'classify');
    const pieces = classifyTrack(t, ctx, shadows);
    stats.pieces += pieces.length;
    for (const pc of pieces) {
      if (pc.visibility === 'uncertain') stats.uncertain_pieces++;
    }
    lines.push({ placement: t.placement, source: t.source, pieces });
  }
  const tPhase3 = performance.now();
  stats.phase_ms[2] = tPhase3 - tPhase2;

  // Phase 3: Non-destructive coverage + edge-on joining + exact geometry emission
  const covTol = 1e-7 + 1e-9 * ctx.scale;
  const covStep = clampTo(1e-4 * ctx.scale, 0.005, 0.5);
  coverPieces(lines, covTol, covStep);
  const tPhase4 = performance.now();
  stats.phase_ms[3] = tPhase4 - tPhase3;

  for (const l of lines) {
    for (const p of l.pieces) {
      if (p.covered) stats.covered_pieces++;
      if (p.visibility === 'uncertain' && !p.covered) stats.uncertain_uncovered++;
    }
  }
  stats.rays = ctx.rays;
  stats.surface_ray_tests = ctx.surfaceTests;
  stats.unexpected_transitions = ctx.transitions;

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const t = tracks[i];
    const p = scene[t.placement];
    for (const piece of l.pieces) {
      const [geom, acc] = pieceGeometry(t, piece, p, view);
      piece.accuracy = widenAccuracy(acc, t.bound);
      piece.geometry = geom.map((g) => shiftSeg(g, screenShift));
      piece.points = piece.points.map((q) => [q[0] + screenShift[0], q[1] + screenShift[1]]);
    }
    if (t.acc.kind === 'analytic' && t.curve.kind !== 'line') {
      joinEdgeOn(l, covTol);
    }
  }

  return { lines, unsupported, stats };
}
