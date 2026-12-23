/**
 * Faithful TypeScript port of SolidCraft's `solidcore-hlr` silhouette generator
 * (`solidcore/crates/solidcore-hlr/src/hlr/silhouette.rs`).
 *
 * Implements:
 * - Cylinder: exact analytic generator lines `p ± r * normalize(a × d)`
 * - Cone: exact analytic rulings `apex + g * t`
 * - Sphere: exact analytic great circle orthogonal to `d`
 * - Torus / Revolution: exact parallel circles + rotated meridian + oblique profile tracing
 * - Freeform / NURBS: chart-grid contouring (`normal · d = 0`) with bisection & chord deviation
 * - `insideRanges`: uniform + boundary-projected samples + 50-iter bisection
 * - `SilhouetteClip`: strip clipping for jogged/offset section planes
 */

import {
  c3At,
  c3Domain,
  s3Domain,
  s3FromAnalytic,
  s3Inverse,
  s3Normal,
  s3Point,
  type Analytic,
  type C3,
  type S3,
} from './curveSurface.ts';
import type { Trim } from './trim.ts';
import {
  clampTo,
  remEuclid,
  slab,
  TAU,
  v3,
  V3_ZERO,
  v3Add,
  v3AnyPerp,
  v3Cross,
  v3Dist,
  v3DistToSegment,
  v3Dot,
  v3Len,
  v3Len2,
  v3Normalized,
  v3Scale,
  v3Sub,
  type CurveAccuracy,
  type Vec3,
} from './types.ts';

export interface Sil {
  curve: C3;
  acc: CurveAccuracy;
  ranges: Array<[number, number]>;
}

export class SilhouetteClip {
  readonly origin: Vec3;
  private readonly along: Vec3;
  private readonly up: Vec3;
  private readonly normal: Vec3;
  private readonly width: number;
  private readonly heights: Array<[number, number]>;
  private readonly tolerance: number;

  private constructor(
    origin: Vec3,
    along: Vec3,
    up: Vec3,
    width: number,
    heights: Array<[number, number]>,
    tolerance: number
  ) {
    this.origin = origin;
    this.along = along;
    this.up = up;
    this.normal = v3Cross(along, up);
    this.width = width;
    this.heights = heights;
    this.tolerance = tolerance;
  }

  static create(
    start: Vec3,
    end: Vec3,
    upIn: Vec3,
    heights: Array<[number, number]>,
    tolerance: number
  ): SilhouetteClip | null {
    const base = v3Sub(end, start);
    const along = v3Normalized(base);
    const up = v3Normalized(upIn);
    if (!along || !up || Math.abs(v3Dot(along, up)) > 1e-9) return null;
    if (!(Number.isFinite(tolerance) && tolerance >= 0)) return null;
    for (let i = 0; i < heights.length; i++) {
      const [lo, hi] = heights[i];
      if (!(Number.isFinite(lo) && Number.isFinite(hi) && lo < hi)) return null;
      if (i > 0 && heights[i - 1][1] > lo) return null;
    }
    return new SilhouetteClip(start, along, up, v3Len(base), heights, tolerance);
  }

  shifted(offset: Vec3): SilhouetteClip {
    return new SilhouetteClip(
      v3Sub(this.origin, offset),
      this.along,
      this.up,
      this.width,
      this.heights,
      this.tolerance
    );
  }

  remaining(aIn: Vec3, bIn: Vec3, ranges: Array<[number, number]>): Array<[number, number]> {
    if (ranges.length === 0) return ranges;
    const a = v3Sub(aIn, this.origin);
    const b = v3Sub(bIn, this.origin);
    if (
      Math.abs(v3Dot(this.normal, a)) > this.tolerance ||
      Math.abs(v3Dot(this.normal, b)) > this.tolerance
    ) {
      return ranges;
    }
    const local = (p: Vec3): Vec3 => v3(0, v3Dot(this.along, p), v3Dot(this.up, p));
    const p = local(a);
    const d = local(v3Sub(b, a));
    const len = v3Len(v3Sub(b, a));
    if (!(Number.isFinite(len) && len > 0)) return ranges;

    const tol = this.tolerance;
    const cuts: Array<[number, number]> = [];
    for (const [lo, hi] of this.heights) {
      const c = slab(p, d, v3(0, -tol, lo), v3(0, this.width + tol, hi));
      if (c && c[0] < c[1]) cuts.push(c);
    }
    if (cuts.length === 0) return ranges;
    if (d.z < 0) cuts.reverse();

    const eps = tol / len;
    const kept: Array<[number, number]> = [];
    for (const [lo, hi] of ranges) {
      let cursor = lo;
      for (const [ca, cb] of cuts) {
        if (cb <= lo) continue;
        if (ca >= hi) break;
        if (ca > cursor + eps) kept.push([cursor, ca]);
        cursor = Math.max(cursor, cb);
      }
      if (hi > cursor + eps) kept.push([cursor, hi]);
    }
    return kept;
  }
}

export function joinTol(trim: Trim): number {
  const size = v3Len(v3Sub(trim.hi, trim.lo));
  return 1e-13 * (1 + size) + 1e-15 * Math.max(v3Len(trim.lo), v3Len(trim.hi));
}

function closestParam(c: C3, p: Vec3): number | null {
  if (c.kind === 'line') {
    const e = v3Sub(c.b, c.a);
    const l2 = v3Len2(e);
    return l2 > 0 ? clampTo(v3Dot(v3Sub(p, c.a), e) / l2, 0, 1) : null;
  }
  if (c.kind === 'arc') {
    const w = v3Sub(p, c.o);
    let t = Math.atan2(v3Dot(w, c.y) / c.r[1], v3Dot(w, c.x) / c.r[0]);
    const k = Math.ceil((c.range[0] - t) / TAU);
    t += k * TAU;
    return t <= c.range[1] ? t : null;
  }
  if (c.kind === 'polyline') {
    let bestT = 0;
    let bestD = Infinity;
    for (let i = 0; i + 1 < c.points.length; i++) {
      const a = c.points[i];
      const b = c.points[i + 1];
      const e = v3Sub(b, a);
      const l2 = v3Len2(e);
      const f = l2 > 0 ? clampTo(v3Dot(v3Sub(p, a), e) / l2, 0, 1) : 0;
      const d = v3Dist(v3Add(a, v3Scale(e, f)), p);
      if (d < bestD) {
        bestD = d;
        bestT = i + f;
      }
    }
    return Number.isFinite(bestD) ? bestT : null;
  }
  return null;
}

export function insideRanges(c: C3, s: S3, trim: Trim, slack: number): Array<[number, number]> {
  const [t0, t1] = c3Domain(c);
  if (!(t1 > t0)) return [];
  const size = v3Len(v3Sub(trim.hi, trim.lo));
  const tol = 2 * trim.chordError + 1e-9 * (1 + size);
  const onPatch = tol + 2 * joinTol(trim) + 2 * slack;

  const state = (t: number, hintRef: { h: [number, number] | null }): boolean => {
    const p = c3At(c, t);
    const uv = s3Inverse(s, p, hintRef.h);
    hintRef.h = uv;
    if (!uv) return false;
    if (v3Dist(s3Point(s, uv), p) > onPatch) return false;
    const inFace = trim.contains(uv);
    if (inFace === true) return true;
    if (inFace === false) return trim.near(p, tol);
    return false;
  };

  const n = 128;
  const ts: number[] = [];
  for (let i = 0; i <= n; i++) ts.push(t0 + ((t1 - t0) * i) / n);
  const nearDist = 0.02 * size;
  const bPts = trim.boundaryPoints();
  const stride = Math.max(1, Math.floor(bPts.length / 128));
  for (let i = 0; i < bPts.length; i += stride) {
    const q = bPts[i];
    const tp = closestParam(c, q);
    if (tp !== null && tp >= t0 && tp <= t1 && v3Dist(c3At(c, tp), q) <= nearDist) {
      ts.push(tp);
    }
  }
  ts.sort((a, b) => a - b);
  const dedup: number[] = [];
  for (const t of ts) {
    if (dedup.length === 0 || Math.abs(t - dedup[dedup.length - 1]) > 1e-12 * (t1 - t0)) {
      dedup.push(t);
    }
  }

  const hintRef: { h: [number, number] | null } = { h: null };
  const hints: Array<[number, number] | null> = [];
  const states: boolean[] = [];
  for (const t of dedup) {
    states.push(state(t, hintRef));
    hints.push(hintRef.h);
  }

  const out: Array<[number, number]> = [];
  let start: number | null = null;
  for (let i = 0; i < dedup.length; i++) {
    const t = dedup[i];
    const inside = states[i];
    if (i > 0 && states[i - 1] !== inside) {
      let lo = dedup[i - 1];
      let hi = t;
      const nearHint = hints[i];
      for (let it = 0; it < 44; it++) {
        const mid = 0.5 * (lo + hi);
        const hBox = { h: nearHint };
        if (state(mid, hBox) === inside) hi = mid;
        else lo = mid;
      }
      const edge = 0.5 * (lo + hi);
      if (inside) {
        start = edge;
      } else if (start !== null) {
        out.push([start, edge]);
        start = null;
      }
    } else if (i === 0 && inside) {
      start = t;
    }
  }
  if (start !== null) out.push([start, t1]);
  return out.filter(([a, b]) => b - a > 1e-12 * (t1 - t0));
}

function axialExtent(parts: ReadonlyArray<[S3, Trim]>, p: Vec3, a: Vec3): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const [, trim] of parts) {
    for (const q of trim.boundaryPoints()) {
      const t = v3Dot(v3Sub(q, p), a);
      if (t < lo) lo = t;
      if (t > hi) hi = t;
    }
  }
  return [lo, hi];
}

function contourFreeform(s: S3, trim: Trim, d: Vec3): Array<[C3, number]> {
  const ub = trim.uvBounds();
  if (!ub) return [];
  const dom = s3Domain(s);
  const lo: [number, number] = [Math.max(ub[0][0], dom[0][0]), Math.max(ub[0][1], dom[1][0])];
  const hi: [number, number] = [Math.min(ub[1][0], dom[0][1]), Math.min(ub[1][1], dom[1][1])];
  if (!(hi[0] > lo[0] && hi[1] > lo[1])) return [];

  const g = 64;
  const uv = (i: number, j: number): [number, number] => [
    lo[0] + ((hi[0] - lo[0]) * i) / g,
    lo[1] + ((hi[1] - lo[1]) * j) / g,
  ];
  const f = (p: [number, number]): number => {
    const n = s3Normal(s, p);
    return n ? v3Dot(n, d) : NaN;
  };
  const vals = new Float64Array((g + 1) * (g + 1));
  for (let j = 0; j <= g; j++) {
    for (let i = 0; i <= g; i++) {
      vals[j * (g + 1) + i] = f(uv(i, j));
    }
  }
  const val = (i: number, j: number) => vals[j * (g + 1) + i];
  const zero = (a: [number, number], b: [number, number], fa: number): [number, number] => {
    let loUv: [number, number] = [a[0], a[1]];
    let hiUv: [number, number] = [b[0], b[1]];
    let flo = fa;
    for (let it = 0; it < 40; it++) {
      const m: [number, number] = [0.5 * (loUv[0] + hiUv[0]), 0.5 * (loUv[1] + hiUv[1])];
      const fm = f(m);
      if (Number.isNaN(fm)) break;
      if ((fm > 0) === (flo > 0)) {
        loUv = m;
        flo = fm;
      } else hiUv = m;
    }
    return [0.5 * (loUv[0] + hiUv[0]), 0.5 * (loUv[1] + hiUv[1])];
  };

  const points = new Map<number, [number, number]>();
  const links = new Map<number, number[]>();
  const kId = (i: number, j: number) => j * (g + 1) + i;
  const crossing = (id: number, a: [number, number], b: [number, number]): number | null => {
    const fa = val(a[0], a[1]);
    const fb = val(b[0], b[1]);
    if (Number.isNaN(fa) || Number.isNaN(fb) || (fa > 0) === (fb > 0)) return null;
    if (!points.has(id)) points.set(id, zero(uv(a[0], a[1]), uv(b[0], b[1]), fa));
    return id;
  };
  const link = (a: number, b: number) => {
    let la = links.get(a);
    if (!la) {
      la = [];
      links.set(a, la);
    }
    la.push(b);
    let lb = links.get(b);
    if (!lb) {
      lb = [];
      links.set(b, lb);
    }
    lb.push(a);
  };

  for (let j = 0; j < g; j++) {
    for (let i = 0; i < g; i++) {
      const found: number[] = [];
      const e0 = crossing(2 * kId(i, j), [i, j], [i + 1, j]);
      const e1 = crossing(2 * kId(i + 1, j) + 1, [i + 1, j], [i + 1, j + 1]);
      const e2 = crossing(2 * kId(i, j + 1), [i, j + 1], [i + 1, j + 1]);
      const e3 = crossing(2 * kId(i, j) + 1, [i, j], [i, j + 1]);
      if (e0 !== null) found.push(e0);
      if (e1 !== null) found.push(e1);
      if (e2 !== null) found.push(e2);
      if (e3 !== null) found.push(e3);
      if (found.length === 2) link(found[0], found[1]);
      else if (found.length === 4) {
        const c = f([0.5 * (uv(i, j)[0] + uv(i + 1, j)[0]), 0.5 * (uv(i, j)[1] + uv(i, j + 1)[1])]);
        if ((c > 0) === (val(i, j) > 0)) {
          link(found[0], found[1]);
          link(found[2], found[3]);
        } else {
          link(found[0], found[3]);
          link(found[1], found[2]);
        }
      }
    }
  }

  const used = new Set<number>();
  const chains: number[][] = [];
  const starts: number[] = [];
  for (const [id, nbrs] of links) {
    if (nbrs.length === 1) starts.push(id);
  }
  for (const id of links.keys()) starts.push(id);

  for (const s0 of starts) {
    if (used.has(s0)) continue;
    const chain: number[] = [s0];
    used.add(s0);
    let cur = s0;
    while (true) {
      const nbrs = links.get(cur) ?? [];
      const next = nbrs.find((n) => !used.has(n));
      if (next === undefined) break;
      used.add(next);
      chain.push(next);
      cur = next;
    }
    if (chain.length > 2 && (links.get(cur) ?? []).includes(s0)) chain.push(s0);
    if (chain.length >= 2) chains.push(chain);
  }

  const out: Array<[C3, number]> = [];
  for (const chain of chains) {
    const uvs = chain.map((id) => points.get(id)!).filter(Boolean);
    const pts = uvs.map((p) => s3Point(s, p));
    let dev = 0;
    for (let i = 0; i + 1 < uvs.length; i++) {
      const a = uvs[i];
      const b = uvs[i + 1];
      const m: [number, number] = [0.5 * (a[0] + b[0]), 0.5 * (a[1] + b[1])];
      const nVec: [number, number] = [-(b[1] - a[1]), b[0] - a[0]];
      const x: [number, number] = [m[0] - nVec[0], m[1] - nVec[1]];
      const y: [number, number] = [m[0] + nVec[0], m[1] + nVec[1]];
      const fx = f(x);
      const fy = f(y);
      if (Number.isNaN(fx) || Number.isNaN(fy) || (fx > 0) === (fy > 0)) continue;
      dev = Math.max(dev, v3DistToSegment(s3Point(s, zero(x, y, fx)), pts[i], pts[i + 1]));
    }
    out.push([{ kind: 'polyline', points: pts }, dev]);
  }
  return out;
}

export function silhouettesForSet(
  parts: ReadonlyArray<[S3, Trim]>,
  an: Analytic,
  d: Vec3,
  stop: () => boolean = () => false
): Sil[] {
  if (parts.length === 0) return [];
  const [firstSurf, firstTrim] = parts[0];
  const out: Sil[] = [];

  const push = (curve: C3, acc: CurveAccuracy) => {
    const slack = acc.kind === 'sampled' ? acc.max_sample_deviation_mm : 0;
    const ranges: Array<[number, number]> = [];
    for (const [s, trim] of parts) {
      if (stop()) return;
      for (const r of insideRanges(curve, s, trim, slack)) ranges.push(r);
    }
    if (ranges.length === 0) return;
    ranges.sort((a, b) => a[0] - b[0]);
    const [t0, t1] = c3Domain(curve);
    const merged: Array<[number, number]> = [];
    for (const r of ranges) {
      const last = merged[merged.length - 1];
      if (last && r[0] <= last[1] + 1e-12 * (t1 - t0)) {
        last[1] = Math.max(last[1], r[1]);
      } else {
        merged.push([r[0], r[1]]);
      }
    }
    if (merged.length > 0) out.push({ curve, acc, ranges: merged });
  };

  switch (an.kind) {
    case 'plane':
      return out;
    case 'cylinder': {
      const m = v3Normalized(v3Cross(an.a, d));
      if (!m) return out;
      const [t0, t1] = axialExtent(parts, an.p, an.a);
      if (!(t1 > t0)) return out;
      for (const side of [1, -1]) {
        const base = v3Add(an.p, v3Scale(m, an.r * side));
        push(
          { kind: 'line', a: v3Add(base, v3Scale(an.a, t0)), b: v3Add(base, v3Scale(an.a, t1)) },
          { kind: 'analytic' }
        );
      }
      return out;
    }
    case 'cone': {
      const e1 = v3AnyPerp(an.a);
      const e2 = v3Cross(an.a, e1);
      const da = v3Dot(d, an.a);
      const d1 = v3Dot(d, e1);
      const d2 = v3Dot(d, e2);
      const rho = Math.hypot(d1, d2);
      if (rho <= 1e-12) return out;
      const cVal = (Math.tan(an.half) * da) / rho;
      if (Math.abs(cVal) > 1) return out;
      const phid = Math.atan2(d2, d1);
      const [h0, h1] = axialExtent(parts, an.apex, an.a);
      const cosH = Math.cos(an.half);
      const sinH = Math.sin(an.half);
      const t0 = Math.max(0, h0) / cosH;
      const t1 = Math.max(0, h1) / cosH;
      if (!(t1 > t0)) return out;
      for (const sign of [1, -1]) {
        const phi = phid + sign * Math.acos(clampTo(cVal, -1, 1));
        const g = v3Add(
          v3Scale(an.a, cosH),
          v3Scale(v3Add(v3Scale(e1, Math.cos(phi)), v3Scale(e2, Math.sin(phi))), sinH)
        );
        push(
          { kind: 'line', a: v3Add(an.apex, v3Scale(g, t0)), b: v3Add(an.apex, v3Scale(g, t1)) },
          { kind: 'analytic' }
        );
      }
      return out;
    }
    case 'sphere': {
      const x = v3AnyPerp(d);
      const y = v3Cross(d, x);
      push(
        { kind: 'arc', o: an.c, x, y, r: [an.r, an.r], range: [0, TAU] },
        { kind: 'analytic' }
      );
      return out;
    }
    case 'torus':
    case 'other': {
      const whole = parts.length > 1 ? s3FromAnalytic(an, [0, 0], V3_ZERO) : null;
      const s = whole ?? firstSurf;
      const traced = s.kind === 'rev' ? s.rev.silhouette(d) : contourFreeform(s, firstTrim, d);
      for (const [curve, dev] of traced) {
        const acc: CurveAccuracy =
          dev === 0 && (curve.kind === 'arc' || curve.kind === 'line' || curve.kind === 'spline')
            ? { kind: 'analytic' }
            : { kind: 'sampled', max_sample_deviation_mm: dev };
        push(curve, acc);
      }
      return out;
    }
  }
}
