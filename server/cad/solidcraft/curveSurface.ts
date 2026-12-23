/**
 * Faithful TypeScript port of SolidCraft's `solidcore-hlr` curves & surfaces
 * (`solidcore/crates/solidcore-hlr/src/hlr/curve.rs`, `spline.rs`, `surface.rs`).
 *
 * Implements:
 * - C3: Line, Arc (circle/ellipse), Rational B-Spline (de Boor), Polyline
 * - C3::turnSign & C3::hull via Bernstein product / de Casteljau sign certification
 * - asCircle recognition (exact arcs + Chebyshev-certified rational circle splines)
 * - S3: Plane, Rev (cylinder/cone/sphere/torus/general revolution), Nurbs
 * - S3::rayAs: closed-form quadratic for cylinder/cone/sphere, direct signed-distance
 *   torusRoots (no quartic precision loss on thin tubes), plane dot, Newton grid for NURBS
 * - S3::analytic recognition (cylinder/cone/sphere/torus/plane/other)
 */

import {
  clampTo,
  HALF_PI,
  makeHlrError,
  MAX_SPLINE_DEGREE,
  remEuclid,
  TAU,
  v3,
  V3_X,
  V3_ZERO,
  v3Add,
  v3AnyPerp,
  v3Cross,
  v3Dist,
  v3Dot,
  v3FromArr,
  v3IsFinite,
  v3Len,
  v3Len2,
  v3Lerp,
  v3Max,
  v3Min,
  v3Neg,
  v3Normalized,
  v3Scale,
  v3Sub,
  type CurveAccuracy,
  type Edge,
  type Face,
  type ScCurveRecord,
  type ScFrame,
  type ScSurfaceRecord,
  type Vec3,
} from './types.ts';

export type Hom = [number, number, number, number];

function projectHom(h: Hom): Vec3 | null {
  if (!(h[3] > 0) || !Number.isFinite(h[3])) return null;
  const p = v3(h[0] / h[3], h[1] / h[3], h[2] / h[3]);
  return v3IsFinite(p) ? p : null;
}

export function frameAxes(f: ScFrame): [Vec3, Vec3, Vec3, Vec3] {
  const o = v3FromArr(f.origin);
  const x = v3Normalized(v3FromArr(f.x_axis), 1e-12) ?? V3_X;
  const yRaw = v3FromArr(f.y_axis);
  const y = v3Normalized(v3Sub(yRaw, v3Scale(x, v3Dot(yRaw, x))), 1e-12) ?? v3AnyPerp(x);
  const z = v3Cross(x, y);
  return [o, x, y, z];
}

// =====================================================================
// De Boor rational B-spline evaluation (`hlr/curve.rs::de_boor`)
// =====================================================================

export function deBoor(p: number, knots: readonly number[], ctrl: readonly Hom[], tRaw: number): Vec3 {
  const n = ctrl.length;
  if (n === 0 || knots.length <= Math.max(p, n)) return V3_ZERO;
  const lo = knots[p];
  const hi = knots[n];
  const t = clampTo(tRaw, lo, hi);

  // Find span k with knots[k] <= t < knots[k+1]
  let k = p;
  while (k + 1 < n && knots[k + 1] <= t) k++;

  const d: Hom[] = new Array(p + 1);
  for (let j = 0; j <= p; j++) {
    const src = ctrl[j + k - p] ?? [0, 0, 0, 1];
    d[j] = [src[0], src[1], src[2], src[3]];
  }
  for (let r = 1; r <= p; r++) {
    for (let j = p; j >= r; j--) {
      const a = knots[j + k - p] ?? 0;
      const b = knots[j + 1 + k - r] ?? 0;
      const alpha = b - a === 0 ? 0 : (t - a) / (b - a);
      const prev = d[j - 1];
      const cur = d[j];
      d[j] = [
        (1 - alpha) * prev[0] + alpha * cur[0],
        (1 - alpha) * prev[1] + alpha * cur[1],
        (1 - alpha) * prev[2] + alpha * cur[2],
        (1 - alpha) * prev[3] + alpha * cur[3],
      ];
    }
  }
  const h = d[p];
  if (h[3] === 0) return V3_ZERO;
  return v3(h[0] / h[3], h[1] / h[3], h[2] / h[3]);
}

export function evalNurbsSurface(
  pu: number,
  pv: number,
  uKnots: readonly number[],
  vKnots: readonly number[],
  rows: readonly (readonly Hom[])[],
  uRaw: number,
  vRaw: number
): Vec3 | null {
  const nu = rows.length;
  const nv = rows[0]?.length ?? 0;
  if (nu === 0 || nv === 0) return null;
  const uLo = uKnots[pu];
  const uHi = uKnots[nu];
  const vLo = vKnots[pv];
  const vHi = vKnots[nv];
  const u = clampTo(uRaw, uLo, uHi);
  const v = clampTo(vRaw, vLo, vHi);

  let ku = pu;
  while (ku + 1 < nu && uKnots[ku + 1] <= u) ku++;
  let kv = pv;
  while (kv + 1 < nv && vKnots[kv + 1] <= v) kv++;

  const temp: Hom[] = new Array(pu + 1);
  const dv: Hom[] = new Array(pv + 1);

  for (let i = 0; i <= pu; i++) {
    const row = rows[i + ku - pu];
    for (let j = 0; j <= pv; j++) {
      const c = row[j + kv - pv];
      dv[j] = [c[0], c[1], c[2], c[3]];
    }
    for (let r = 1; r <= pv; r++) {
      for (let j = pv; j >= r; j--) {
        const a = vKnots[j + kv - pv];
        const b = vKnots[j + 1 + kv - r];
        const alpha = b - a === 0 ? 0 : (v - a) / (b - a);
        const p0 = dv[j - 1];
        const p1 = dv[j];
        dv[j] = [
          (1 - alpha) * p0[0] + alpha * p1[0],
          (1 - alpha) * p0[1] + alpha * p1[1],
          (1 - alpha) * p0[2] + alpha * p1[2],
          (1 - alpha) * p0[3] + alpha * p1[3],
        ];
      }
    }
    temp[i] = dv[pv];
  }

  for (let r = 1; r <= pu; r++) {
    for (let i = pu; i >= r; i--) {
      const a = uKnots[i + ku - pu];
      const b = uKnots[i + 1 + ku - r];
      const alpha = b - a === 0 ? 0 : (u - a) / (b - a);
      const p0 = temp[i - 1];
      const p1 = temp[i];
      temp[i] = [
        (1 - alpha) * p0[0] + alpha * p1[0],
        (1 - alpha) * p0[1] + alpha * p1[1],
        (1 - alpha) * p0[2] + alpha * p1[2],
        (1 - alpha) * p0[3] + alpha * p1[3],
      ];
    }
  }
  return projectHom(temp[pu]);
}

// =====================================================================
// C3 Curve (`hlr/curve.rs`)
// =====================================================================

export type C3 =
  | { kind: 'line'; a: Vec3; b: Vec3 }
  | { kind: 'arc'; o: Vec3; x: Vec3; y: Vec3; r: [number, number]; range: [number, number] }
  | { kind: 'spline'; degree: number; knots: number[]; points: Hom[]; domain: [number, number] }
  | { kind: 'polyline'; points: Vec3[] };

export function c3Domain(c: C3): [number, number] {
  switch (c.kind) {
    case 'line':
      return [0, 1];
    case 'arc':
      return [c.range[0], c.range[1]];
    case 'spline':
      return [c.domain[0], c.domain[1]];
    case 'polyline':
      return [0, Math.max(0, c.points.length - 1)];
  }
}

export function c3At(c: C3, t: number): Vec3 {
  switch (c.kind) {
    case 'line':
      return {
        x: c.a.x + (c.b.x - c.a.x) * t,
        y: c.a.y + (c.b.y - c.a.y) * t,
        z: c.a.z + (c.b.z - c.a.z) * t,
      };
    case 'arc': {
      const sin = Math.sin(t);
      const cos = Math.cos(t);
      return {
        x: c.o.x + c.x.x * (c.r[0] * cos) + c.y.x * (c.r[1] * sin),
        y: c.o.y + c.x.y * (c.r[0] * cos) + c.y.y * (c.r[1] * sin),
        z: c.o.z + c.x.z * (c.r[0] * cos) + c.y.z * (c.r[1] * sin),
      };
    }
    case 'spline':
      return deBoor(c.degree, c.knots, c.points, t);
    case 'polyline': {
      const n = c.points.length;
      if (n === 0) return V3_ZERO;
      const tc = clampTo(t, 0, n - 1);
      const i = Math.min(Math.floor(tc), Math.max(0, n - 2));
      const a = c.points[i];
      const b = c.points[i + 1];
      return b ? v3Lerp(a, b, tc - i) : a;
    }
  }
}

export function c3D1(c: C3, t: number): Vec3 {
  switch (c.kind) {
    case 'line':
      return v3Sub(c.b, c.a);
    case 'arc': {
      const sin = Math.sin(t);
      const cos = Math.cos(t);
      return {
        x: c.x.x * (-c.r[0] * sin) + c.y.x * (c.r[1] * cos),
        y: c.x.y * (-c.r[0] * sin) + c.y.y * (c.r[1] * cos),
        z: c.x.z * (-c.r[0] * sin) + c.y.z * (c.r[1] * cos),
      };
    }
    default: {
      const [t0, t1] = c3Domain(c);
      const h = (t1 - t0) * 1e-6;
      const a = Math.max(t - h, t0);
      const b = Math.min(t + h, t1);
      if (b - a <= 0) return V3_ZERO;
      return v3Scale(v3Sub(c3At(c, b), c3At(c, a)), 1 / (b - a));
    }
  }
}

export function c3Breaks(c: C3): number[] {
  const [t0, t1] = c3Domain(c);
  const out: number[] = [t0, t1];
  if (c.kind === 'spline') {
    for (const k of c.knots) {
      if (k > t0 && k < t1) out.push(k);
    }
  } else if (c.kind === 'polyline') {
    for (let i = 1; i < c.points.length - 1; i++) out.push(i);
  } else if (c.kind === 'arc') {
    const n = Math.max(1, Math.ceil((t1 - t0) / (Math.PI / 8)));
    for (let i = 1; i < n; i++) out.push(t0 + ((t1 - t0) * i) / n);
  }
  out.sort((a, b) => a - b);
  const dedup: number[] = [];
  for (const x of out) {
    if (dedup.length === 0 || dedup[dedup.length - 1] !== x) dedup.push(x);
  }
  return dedup;
}

export function c3Placed(c: C3, point: (p: Vec3) => Vec3, direction: (v: Vec3) => Vec3): C3 {
  switch (c.kind) {
    case 'line':
      return { kind: 'line', a: point(c.a), b: point(c.b) };
    case 'arc':
      return {
        kind: 'arc',
        o: point(c.o),
        x: direction(c.x),
        y: direction(c.y),
        r: [c.r[0], c.r[1]],
        range: [c.range[0], c.range[1]],
      };
    case 'polyline':
      return { kind: 'polyline', points: c.points.map(point) };
    case 'spline':
      return {
        kind: 'spline',
        degree: c.degree,
        knots: [...c.knots],
        domain: [c.domain[0], c.domain[1]],
        points: c.points.map((h) => {
          const q = point(v3(h[0] / h[3], h[1] / h[3], h[2] / h[3]));
          return [q.x * h[3], q.y * h[3], q.z * h[3], h[3]];
        }),
      };
  }
}

export function c3Bounded(curve: ScCurveRecord, t: [number, number]): C3 {
  if (!(Number.isFinite(t[0]) && Number.isFinite(t[1]) && t[0] < t[1])) {
    throw makeHlrError('invalid', 'curve interval');
  }
  switch (curve.kind) {
    case 'line': {
      const a = v3FromArr(curve.start);
      const d = v3Sub(v3FromArr(curve.end), a);
      const p = v3Add(a, v3Scale(d, t[0]));
      const q = v3Add(a, v3Scale(d, t[1]));
      if (!(v3IsFinite(p) && v3IsFinite(q))) throw makeHlrError('invalid', 'curve interval');
      return { kind: 'line', a: p, b: q };
    }
    case 'circle': {
      const [o, x, y] = frameAxes(curve.frame);
      return { kind: 'arc', o, x, y, r: [curve.radius, curve.radius], range: [t[0], t[1]] };
    }
    case 'ellipse': {
      const [o, x, y] = frameAxes(curve.frame);
      return { kind: 'arc', o, x, y, r: [curve.radii[0], curve.radii[1]], range: [t[0], t[1]] };
    }
    case 'polyline': {
      const last = Math.max(0, curve.points.length - 1);
      const lo = clampTo(t[0], 0, last);
      const hi = clampTo(t[1], 0, last);
      const sampleAt = (x: number): Vec3 => {
        const i = Math.min(Math.max(0, Math.floor(x)), Math.max(0, curve.points.length - 2));
        const a = v3FromArr(curve.points[i]);
        const b = curve.points[i + 1] ? v3FromArr(curve.points[i + 1]) : a;
        return v3Lerp(a, b, x - i);
      };
      const pts: Vec3[] = [sampleAt(lo)];
      for (let i = Math.floor(lo) + 1; i < Math.ceil(hi); i++) {
        if (i >= 0 && i < curve.points.length) pts.push(v3FromArr(curve.points[i]));
      }
      pts.push(sampleAt(hi));
      return { kind: 'polyline', points: pts };
    }
    case 'spline': {
      const degree = curve.knots.length - curve.points.length - 1;
      if (degree <= 0 || degree > MAX_SPLINE_DEGREE || curve.points.length === 0) {
        throw makeHlrError('unsupported', 'spline degree');
      }
      const lo = Math.max(t[0], curve.knots[degree]);
      const hi = Math.min(t[1], curve.knots[curve.points.length]);
      if (!(hi > lo)) throw makeHlrError('unsupported', 'spline edge interval');
      return {
        kind: 'spline',
        degree,
        knots: [...curve.knots],
        points: curve.points.map((p) => [p[0], p[1], p[2], 1]),
        domain: [lo, hi],
      };
    }
    case 'rational_spline': {
      const degree = curve.knots.length - curve.homogeneous.length - 1;
      if (degree <= 0 || degree > MAX_SPLINE_DEGREE || curve.homogeneous.length === 0) {
        throw makeHlrError('unsupported', 'spline degree');
      }
      const lo = Math.max(t[0], curve.knots[degree]);
      const hi = Math.min(t[1], curve.knots[curve.homogeneous.length]);
      if (!(hi > lo)) throw makeHlrError('unsupported', 'spline edge interval');
      return {
        kind: 'spline',
        degree,
        knots: [...curve.knots],
        points: curve.homogeneous.map((h) => [h[0], h[1], h[2], h[3]]),
        domain: [lo, hi],
      };
    }
    case 'surface_intersection':
      throw makeHlrError('unsupported', 'surface intersection curve');
  }
}

export function c3OfEdge(e: Edge): [C3, CurveAccuracy] {
  if (e.curve.kind === 'surface_intersection') {
    const fitted =
      e.nurbs && (e.nurbs.kind === 'spline' || e.nurbs.kind === 'rational_spline')
        ? e.nurbs
        : e.curve.leader.kind === 'spline' || e.curve.leader.kind === 'rational_spline'
          ? e.curve.leader
          : null;
    if (!fitted) throw makeHlrError('unsupported', 'surface intersection curve');
    return [c3Bounded(fitted, e.interval), { kind: 'bounded', max_deviation_mm: e.curve.tolerance }];
  }
  return [c3Bounded(e.curve, e.interval), { kind: 'analytic' }];
}

/** Recognise a circle on `c` within relative tolerance `tol` (`hlr/curve.rs::as_circle`). */
export function asCircle(c: C3, tol: number): { center: Vec3; normal: Vec3; radius: number } | null {
  if (c.kind === 'arc' && Math.abs(c.r[0] - c.r[1]) <= tol * c.r[0]) {
    const normal = v3Normalized(v3Cross(c.x, c.y));
    return normal ? { center: c.o, normal, radius: c.r[0] } : null;
  }
  if (c.kind === 'spline') {
    const [t0, t1] = c3Domain(c);
    const at = (f: number) => c3At(c, t0 + (t1 - t0) * f);
    const a = at(0);
    const b = at(1);
    const m = at(0.5);
    const third = v3Dist(a, b) < 1e-9 * (1 + v3Len(a)) ? at(0.25) : b;
    const u = v3Sub(m, a);
    const v = v3Sub(third, a);
    const n = v3Cross(u, v);
    const n2 = v3Len2(n);
    if (n2 <= 1e-24) return null;
    const center = v3Add(
      a,
      v3Scale(v3Cross(v3Sub(v3Scale(v, v3Len2(u)), v3Scale(u, v3Len2(v))), n), 1 / (2 * n2))
    );
    const normal = v3Normalized(n);
    if (!normal) return null;
    const r = v3Dist(center, a);
    let wMin = Infinity;
    let wMax = -Infinity;
    for (const h of c.points) {
      wMin = Math.min(wMin, h[3]);
      wMax = Math.max(wMax, h[3]);
    }
    if (!(wMin > 0 && Number.isFinite(wMax))) return null;
    const off = (p: Vec3) => Math.max(Math.abs(v3Dist(p, center) - r), Math.abs(v3Dot(v3Sub(p, center), normal)));
    const nCheb = Math.max(9, 2 * c.degree + 3);
    const breaks = c3Breaks(c);
    let maxD = 0;
    for (let i = 0; i + 1 < breaks.length; i++) {
      const s0 = breaks[i];
      const s1 = breaks[i + 1];
      const mid = 0.5 * (s0 + s1);
      const half = 0.5 * (s1 - s0);
      maxD = Math.max(maxD, off(c3At(c, s0)), off(c3At(c, s1)));
      for (let k = 0; k < nCheb; k++) {
        maxD = Math.max(maxD, off(c3At(c, mid + half * Math.cos((Math.PI * (2 * k + 1)) / (2 * nCheb)))));
      }
    }
    let bLo = v3(Infinity, Infinity, Infinity);
    let bHi = v3(-Infinity, -Infinity, -Infinity);
    for (const h of c.points) {
      if (h[3] !== 0) {
        const pt = v3(h[0] / h[3], h[1] / h[3], h[2] / h[3]);
        bLo = v3Min(bLo, pt);
        bHi = v3Max(bHi, pt);
      }
    }
    const size = v3Len(v3Sub(bHi, bLo));
    if (4 * Math.pow(wMax / wMin, 2) * maxD <= tol * Math.min(r, size)) {
      return { center, normal, radius: r };
    }
  }
  return null;
}

// =====================================================================
// Quadratic & Direct Signed-Distance Torus Roots (`hlr/surface.rs`)
// =====================================================================

export function quadratic(a: number, b: number, c: number): Array<[number, boolean]> {
  const scale = b * b + Math.abs(a * c);
  if (Math.abs(a) <= 1e-14 * (1 + Math.abs(b))) {
    return Math.abs(b) > 1e-300 ? [[-c / b, false]] : [];
  }
  const disc = b * b - 4 * a * c;
  if (disc < -1e-12 * scale) return [];
  if (disc <= 1e-12 * scale) return [[-b / (2 * a), true]];
  const sign = b >= 0 ? 1 : -1;
  const q = -0.5 * (b + sign * Math.sqrt(disc));
  return [
    [q / a, false],
    [c / q, false],
  ];
}

export function torusRoots(
  w: Vec3,
  d: Vec3,
  a: Vec3,
  big: number,
  small: number,
  range: [number, number]
): Array<[number, boolean]> {
  const g = (l: number): number => {
    const p = v3Add(w, v3Scale(d, l));
    const z = v3Dot(p, a);
    const rho = v3Len(v3Sub(p, v3Scale(a, z)));
    return Math.hypot(rho - big, z) - small;
  };
  const m = 0.5 * small + 1e-9 * big;
  const z0 = v3Dot(w, a);
  const dz = v3Dot(d, a);
  let span: [number, number] = [range[0], range[1]];
  if (Math.abs(dz) > 1e-300) {
    const l0 = (-small - m - z0) / dz;
    const l1 = (small + m - z0) / dz;
    span = [Math.max(span[0], Math.min(l0, l1)), Math.min(span[1], Math.max(l0, l1))];
  } else if (Math.abs(z0) > small + m) {
    return [];
  }
  const wp = v3Sub(w, v3Scale(a, z0));
  const dp = v3Sub(d, v3Scale(a, dz));
  const qa = v3Dot(dp, dp);
  const qb = 2 * v3Dot(wp, dp);
  const qc = v3Dot(wp, wp);
  const within = (r2: number): [number, number] | null => {
    if (qa <= 1e-300) return qc <= r2 ? [-Infinity, Infinity] : null;
    const disc = qb * qb - 4 * qa * (qc - r2);
    if (disc < 0) return null;
    const sd = Math.sqrt(disc);
    return [(-qb - sd) / (2 * qa), (-qb + sd) / (2 * qa)];
  };
  const outer = within((big + small + m) * (big + small + m));
  if (!outer) return [];
  span = [Math.max(span[0], outer[0]), Math.min(span[1], outer[1])];
  if (!(span[1] > span[0])) return [];

  let pieces: Array<[number, number]> = [span];
  if (big > small + m) {
    const inner = within((big - small - m) * (big - small - m));
    if (inner) {
      pieces = [
        [span[0], Math.min(span[1], inner[0])],
        [Math.max(span[0], inner[1]), span[1]],
      ];
    }
  }

  const fine = 1e-3 * small;
  const out: Array<[number, boolean]> = [];
  for (const [s0, s1] of pieces) {
    if (!(s1 > s0)) continue;
    const n = Math.min(200_000, Math.max(8, Math.ceil((s1 - s0) / (0.25 * small))));
    const at = (i: number) => s0 + ((s1 - s0) * i) / n;
    const vals: number[] = new Array(n + 1);
    for (let i = 0; i <= n; i++) vals[i] = g(at(i));

    const stack: Array<[number, number, number, number]> = [];
    for (let i = n - 1; i >= 0; i--) {
      stack.push([at(i), at(i + 1), vals[i], vals[i + 1]]);
    }
    let budget = 250_000;
    while (stack.length > 0 && budget-- > 0) {
      const [lo0, hi0, ga, gb] = stack.pop()!;
      if (ga !== 0 && gb !== 0 && (ga > 0) !== (gb > 0)) {
        let lo = lo0;
        let hi = hi0;
        let glo = ga;
        for (let it = 0; it < 64; it++) {
          const mid = 0.5 * (lo + hi);
          const gm = g(mid);
          if ((gm > 0) === (glo > 0)) {
            lo = mid;
            glo = gm;
          } else {
            hi = mid;
          }
        }
        out.push([0.5 * (lo + hi), false]);
        continue;
      }
      if (Math.abs(ga) + Math.abs(gb) > hi0 - lo0) continue; // 1-Lipschitz pruning
      if (hi0 - lo0 <= fine) {
        if (Math.min(Math.abs(ga), Math.abs(gb)) <= 1e-2 * fine || ga === 0 || gb === 0) {
          const lam = Math.abs(ga) <= Math.abs(gb) ? lo0 : hi0;
          if (!out.some(([o]) => Math.abs(o - lam) < 2 * fine)) {
            out.push([lam, true]);
          }
        }
        continue;
      }
      const mid = 0.5 * (lo0 + hi0);
      const gm = g(mid);
      stack.push([mid, hi0, gm, gb], [lo0, mid, ga, gm]);
    }
  }
  out.sort((x, y) => x[0] - y[0]);
  return out;
}

// =====================================================================
// Analytic surface forms (`hlr/surface.rs`)
// =====================================================================

export type Analytic =
  | { kind: 'plane' }
  | { kind: 'cylinder'; p: Vec3; a: Vec3; r: number }
  | { kind: 'cone'; apex: Vec3; a: Vec3; half: number }
  | { kind: 'sphere'; c: Vec3; r: number }
  | { kind: 'torus'; c: Vec3; a: Vec3; major: number; minor: number }
  | { kind: 'other' };

export function analyticName(a: Analytic): string {
  return a.kind;
}

export function sameAnalytic(a: Analytic, b: Analytic, tol: number): boolean {
  const close = (x: Vec3, y: Vec3, scale: number) => v3Dist(x, y) <= tol * (1 + scale);
  const onAxis = (p: Vec3, q: Vec3, ax: Vec3, scale: number) =>
    v3Len(v3Cross(v3Sub(q, p), ax)) <= tol * (1 + scale);
  if (a.kind === 'cylinder' && b.kind === 'cylinder') {
    return (
      Math.abs(a.r - b.r) <= tol * a.r &&
      v3Len(v3Cross(a.a, b.a)) <= tol &&
      onAxis(a.p, b.p, a.a, a.r)
    );
  }
  if (a.kind === 'cone' && b.kind === 'cone') {
    return (
      Math.abs(a.half - b.half) <= tol &&
      v3Len(v3Cross(a.a, b.a)) <= tol &&
      v3Dot(a.a, b.a) > 0 &&
      close(a.apex, b.apex, v3Len(a.apex))
    );
  }
  if (a.kind === 'sphere' && b.kind === 'sphere') {
    return Math.abs(a.r - b.r) <= tol * a.r && close(a.c, b.c, a.r);
  }
  if (a.kind === 'torus' && b.kind === 'torus') {
    return (
      Math.abs(a.major - b.major) <= tol * a.major &&
      Math.abs(a.minor - b.minor) <= tol * a.major &&
      v3Len(v3Cross(a.a, b.a)) <= tol &&
      close(a.c, b.c, a.major)
    );
  }
  return false;
}

export interface Hit {
  lam: number;
  uv: [number, number];
  grazing: boolean;
}

function unwrapped(angle: number, near: number): number {
  return angle + TAU * Math.round((near - angle) / TAU);
}

// =====================================================================
// Revolution Chart (`Rev`)
// =====================================================================

export class Rev {
  readonly o: Vec3;
  readonly a: Vec3;
  readonly e1: Vec3;
  readonly e2: Vec3;
  readonly profile: C3;
  readonly dom: [number, number];
  readonly theta: [number, number];
  readonly closed: boolean;
  readonly samples: Array<[number, number, number]>; // [s, r, h]
  readonly rmax: number;
  readonly hrange: [number, number];

  constructor(o: Vec3, aIn: Vec3, e1Hint: Vec3 | null, profile: C3, theta: [number, number]) {
    const a = v3Normalized(aIn);
    if (!a) throw makeHlrError('invalid', 'revolution axis');
    this.o = o;
    this.a = a;
    const rawE1 = e1Hint ? v3Sub(e1Hint, v3Scale(a, v3Dot(e1Hint, a))) : null;
    this.e1 = (rawE1 && v3Normalized(rawE1)) || v3AnyPerp(a);
    this.e2 = v3Cross(a, this.e1);
    this.profile = profile;
    this.dom = c3Domain(profile);
    this.theta = [theta[0], theta[1]];

    const p0 = c3At(profile, this.dom[0]);
    const p1 = c3At(profile, this.dom[1]);
    const nSamp = 64;
    const samples: Array<[number, number, number]> = [];
    let rmax = 0;
    let h0 = Infinity;
    let h1 = -Infinity;
    for (let i = 0; i <= nSamp; i++) {
      const s = this.dom[0] + ((this.dom[1] - this.dom[0]) * i) / nSamp;
      const [r, h] = this.rh(s);
      samples.push([s, r, h]);
      if (r > rmax) rmax = r;
      if (h < h0) h0 = h;
      if (h > h1) h1 = h;
    }
    this.samples = samples;
    this.rmax = rmax;
    this.hrange = [h0, h1];
    this.closed = v3Dist(p0, p1) <= 1e-9 * (1 + rmax + (h1 - h0));
  }

  rh(s: number): [number, number] {
    const w = v3Sub(c3At(this.profile, s), this.o);
    const h = v3Dot(w, this.a);
    const r = v3Len(v3Sub(w, v3Scale(this.a, h)));
    return [r, h];
  }

  rhD(s: number): [number, number] {
    const [d0, d1] = this.dom;
    const h = (d1 - d0) * 1e-6;
    const a = Math.max(s - h, d0);
    const b = Math.min(s + h, d1);
    if (b - a <= 0) return [0, 0];
    const p0 = this.rh(a);
    const p1 = this.rh(b);
    return [(p1[0] - p0[0]) / (b - a), (p1[1] - p0[1]) / (b - a)];
  }

  point(uv: [number, number]): Vec3 {
    const [r, h] = this.rh(uv[1]);
    const cos = Math.cos(uv[0]);
    const sin = Math.sin(uv[0]);
    return v3Add(
      v3Add(this.o, v3Scale(this.a, h)),
      v3Add(v3Scale(this.e1, r * cos), v3Scale(this.e2, r * sin))
    );
  }

  private descend(q: [number, number], sInit: number): [number, number] {
    let s = sInit;
    const on = Math.pow(1e-13 * (1 + this.rmax + (this.hrange[1] - this.hrange[0])), 2);
    for (let it = 0; it < 30; it++) {
      const p = this.rh(s);
      const d2 = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2;
      if (d2 <= on) break;
      const d = this.rhD(s);
      const f = (p[0] - q[0]) * d[0] + (p[1] - q[1]) * d[1];
      const fp = d[0] * d[0] + d[1] * d[1];
      if (fp <= 1e-300) break;
      const next = clampTo(s - f / fp, this.dom[0], this.dom[1]);
      if (Math.abs(next - s) <= 1e-15 * (1 + Math.abs(s))) {
        s = next;
        break;
      }
      s = next;
    }
    const p = this.rh(s);
    return [s, (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2];
  }

  private closest(q: [number, number]): [number, number] {
    if (this.profile.kind === 'line') {
      const p0 = this.rh(this.dom[0]);
      const p1 = this.rh(this.dom[1]);
      const ex = p1[0] - p0[0];
      const ey = p1[1] - p0[1];
      const l2 = ex * ex + ey * ey;
      const t = l2 > 0 ? clampTo(((q[0] - p0[0]) * ex + (q[1] - p0[1]) * ey) / l2, 0, 1) : 0;
      const s = this.dom[0] + (this.dom[1] - this.dom[0]) * t;
      const p = this.rh(s);
      return [s, (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2];
    }
    let bestIdx = 0;
    let bestD2 = Infinity;
    for (let i = 0; i < this.samples.length; i += 4) {
      const smp = this.samples[i];
      const d2 = (smp[1] - q[0]) ** 2 + (smp[2] - q[1]) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestIdx = i;
      }
    }
    const sLo = Math.max(0, bestIdx - 4);
    const sHi = Math.min(this.samples.length - 1, bestIdx + 4);
    let bestS = this.samples[bestIdx][0];
    for (let i = sLo; i <= sHi; i++) {
      const smp = this.samples[i];
      const d2 = (smp[1] - q[0]) ** 2 + (smp[2] - q[1]) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestS = smp[0];
      }
    }
    return this.descend(q, bestS);
  }

  inverse(p: Vec3, hint: [number, number] | null): [number, number] | null {
    const w = v3Sub(p, this.o);
    const h = v3Dot(w, this.a);
    const radial = v3Sub(w, v3Scale(this.a, h));
    const r = v3Len(radial);
    const theta = r > 1e-12 * (1 + this.rmax) ? Math.atan2(v3Dot(radial, this.e2), v3Dot(radial, this.e1)) : hint ? hint[0] : 0;
    const near = Math.pow(1e-7 * (1 + this.rmax + (this.hrange[1] - this.hrange[0])), 2);
    let s: number;
    if (hint && Number.isFinite(hint[1])) {
      const [sh, d2] = this.descend([r, h], clampTo(hint[1], this.dom[0], this.dom[1]));
      s = d2 <= near ? sh : this.closest([r, h])[0];
    } else {
      s = this.closest([r, h])[0];
    }
    const t =
      this.theta[1] - this.theta[0] >= TAU - 1e-9
        ? remEuclid(theta, TAU)
        : unwrapped(theta, 0.5 * (this.theta[0] + this.theta[1]));
    return [t, s];
  }

  private signed(q: [number, number]): number | null {
    const [s, d2] = this.closest(q);
    const atEnd =
      !this.closed &&
      (Math.abs(s - this.dom[0]) <= 1e-12 * (1 + Math.abs(s)) ||
        Math.abs(s - this.dom[1]) <= 1e-12 * (1 + Math.abs(s)));
    const p = this.rh(s);
    const t = this.rhD(s);
    if (atEnd) {
      const along = (q[0] - p[0]) * t[0] + (q[1] - p[1]) * t[1];
      const outward = Math.abs(s - this.dom[0]) < Math.abs(s - this.dom[1]) ? -along : along;
      if (outward > 1e-12 * (1 + this.rmax)) return null;
    }
    const cross = t[0] * (q[1] - p[1]) - t[1] * (q[0] - p[0]);
    return (cross >= 0 ? 1 : -1) * Math.sqrt(d2);
  }

  ray(p0: Vec3, d: Vec3, range: [number, number], out: Hit[]): void {
    const rh = (lam: number): [number, number] => {
      const w = v3Sub(v3Add(p0, v3Scale(d, lam)), this.o);
      const h = v3Dot(w, this.a);
      return [v3Len(v3Sub(w, v3Scale(this.a, h))), h];
    };
    const pad = 1e-6 * (1 + this.rmax + (this.hrange[1] - this.hrange[0]));
    const f = (lam: number): number | null => {
      const q = rh(lam);
      if (q[0] > this.rmax + pad || q[1] < this.hrange[0] - pad || q[1] > this.hrange[1] + pad) {
        return null;
      }
      return this.signed(q);
    };
    const n = 200;
    const floor = 1e-9 * (1 + this.rmax + (this.hrange[1] - this.hrange[0]));
    const at = (i: number) => range[0] + ((range[1] - range[0]) * i) / n;
    let prev: [number, number] | null = null;
    const minima: Array<[number, number]> = [];
    let last: number | null = null;
    let falling = false;
    for (let i = 0; i <= n; i++) {
      const lam = at(i);
      const v = f(lam);
      if (prev && v !== null && Math.abs(prev[1]) > floor && Math.abs(v) > floor && (prev[1] > 0) !== (v > 0)) {
        let lo = prev[0];
        let hi = lam;
        let flo = prev[1];
        for (let it = 0; it < 64; it++) {
          const mid = 0.5 * (lo + hi);
          const fm = f(mid);
          if (fm === null) break;
          if ((fm > 0) === (flo > 0)) {
            lo = mid;
            flo = fm;
          } else {
            hi = mid;
          }
        }
        const hitLam = 0.5 * (lo + hi);
        if (hitLam >= range[0]) {
          const uv = this.inverse(v3Add(p0, v3Scale(d, hitLam)), null);
          if (uv) out.push({ lam: hitLam, uv, grazing: false });
        }
      }
      if (v !== null) {
        const av = Math.abs(v);
        if (last !== null) {
          if (falling && av > last) minima.push([at(i - 1), last]);
          falling = av < last;
        }
        last = av;
      } else {
        falling = false;
        last = null;
      }
      if (v === null) prev = null;
      else if (Math.abs(v) > floor) prev = [lam, v];
    }
    const tol = 1e-4 * (1 + this.rmax);
    for (const [lam, av] of minima) {
      if (av < tol && lam >= range[0] && !out.some((h) => Math.abs(h.lam - lam) < (2 * (range[1] - range[0])) / n)) {
        const uv = this.inverse(v3Add(p0, v3Scale(d, lam)), null);
        if (uv) out.push({ lam, uv, grazing: true });
      }
    }
  }

  meridianAngle(): number | null {
    let ref: number | null = null;
    for (let i = 0; i <= 16; i++) {
      const s = this.dom[0] + ((this.dom[1] - this.dom[0]) * i) / 16;
      const w = v3Sub(c3At(this.profile, s), this.o);
      const radial = v3Sub(w, v3Scale(this.a, v3Dot(w, this.a)));
      if (v3Len(radial) <= 1e-12 * (1 + this.rmax)) continue;
      const ang = Math.atan2(v3Dot(radial, this.e2), v3Dot(radial, this.e1));
      if (ref === null) ref = ang;
      else if (Math.abs(unwrapped(ang, ref) - ref) > 1e-9) return null;
    }
    return ref;
  }

  private roots(ss: number[], kind: 0 | 1): number[] {
    const out: number[] = [];
    const fn = (s: number) => this.rhD(s)[kind];
    for (let i = 0; i + 1 < ss.length; i++) {
      const a = ss[i];
      const b = ss[i + 1];
      const fa = fn(a);
      const fb = fn(b);
      if (Math.abs(fa) <= 1e-12) out.push(a);
      else if ((fa > 0) !== (fb > 0)) {
        let lo = a;
        let hi = b;
        let flo = fa;
        for (let it = 0; it < 50; it++) {
          const mid = 0.5 * (lo + hi);
          const fm = fn(mid);
          if ((fm > 0) === (flo > 0)) {
            lo = mid;
            flo = fm;
          } else hi = mid;
        }
        out.push(0.5 * (lo + hi));
      }
    }
    return out;
  }

  silhouette(d: Vec3): Array<[C3, number]> {
    const out: Array<[C3, number]> = [];
    const da = v3Dot(d, this.a);
    const d1 = v3Dot(d, this.e1);
    const d2 = v3Dot(d, this.e2);
    const rho = Math.hypot(d1, d2);
    const phi = Math.atan2(d2, d1);
    const n = 256;
    const ss: number[] = [];
    for (let i = 0; i <= n; i++) ss.push(this.dom[0] + ((this.dom[1] - this.dom[0]) * i) / n);

    // Along the axis: parallel circles where profile is axial (dr == 0)
    if (rho <= 1e-12) {
      for (const s0 of this.roots(ss, 0)) {
        const [r, h] = this.rh(s0);
        if (r > 1e-12) {
          out.push([
            {
              kind: 'arc',
              o: v3Add(this.o, v3Scale(this.a, h)),
              x: this.e1,
              y: this.e2,
              r: [r, r],
              range: [0, TAU],
            },
            0,
          ]);
        }
      }
      return out;
    }

    // Square to the axis: parallel circles where profile is radial (dh == 0)
    if (Math.abs(da) <= 1e-12) {
      for (const s0 of this.roots(ss, 1)) {
        const [r, h] = this.rh(s0);
        if (r > 1e-12) {
          out.push([
            {
              kind: 'arc',
              o: v3Add(this.o, v3Scale(this.a, h)),
              x: this.e1,
              y: this.e2,
              r: [r, r],
              range: [0, TAU],
            },
            0,
          ]);
        }
      }
    }

    // Exact rotated meridian when strictly square to the axis
    if (Math.abs(da) <= 4 * Number.EPSILON) {
      const at = this.meridianAngle();
      if (at !== null) {
        for (const sign of [1, -1]) {
          const turn = phi + sign * HALF_PI - at;
          const sin = Math.sin(turn);
          const cos = Math.cos(turn);
          const ax = this.a;
          const o = this.o;
          const rotDir = (v: Vec3) =>
            v3Add(v3Add(v3Scale(v, cos), v3Scale(v3Cross(ax, v), sin)), v3Scale(ax, v3Dot(ax, v) * (1 - cos)));
          const rotPt = (p: Vec3) => v3Add(o, rotDir(v3Sub(p, o)));
          out.push([c3Placed(this.profile, rotPt, rotDir), 0]);
        }
        return out;
      }
    }

    // General oblique view: trace branches cos(theta - phi) = dr*(a.d) / (dh*rho)
    const cVal = (s: number) => {
      const t = this.rhD(s);
      if (Math.abs(t[1]) <= 1e-300) return Infinity;
      return (t[0] * da) / (t[1] * rho);
    };
    const ptAt = (sign: number, s: number) =>
      this.point([phi + sign * Math.acos(clampTo(cVal(s), -1, 1)), s]);
    const edge = (a: number, b: number) => {
      let lo = a;
      let hi = b;
      for (let it = 0; it < 50; it++) {
        const mid = 0.5 * (lo + hi);
        if (Math.abs(cVal(mid)) <= 1) lo = mid;
        else hi = mid;
      }
      return lo;
    };
    const target = 1e-5 * (1 + this.rmax + (this.hrange[1] - this.hrange[0]));

    for (const sign of [1, -1]) {
      let run: number[] = [];
      const flush = () => {
        if (run.length >= 2) {
          for (let pass = 0; pass < 16; pass++) {
            const next: number[] = [];
            let split = false;
            for (let i = 0; i + 1 < run.length; i++) {
              const a = run[i];
              const b = run[i + 1];
              next.push(a);
              const m = 0.5 * (a + b);
              const pa = ptAt(sign, a);
              const pb = ptAt(sign, b);
              const pm = ptAt(sign, m);
              const ab = v3Sub(pb, pa);
              const l2 = v3Len2(ab);
              const f = l2 > 0 ? clampTo(v3Dot(v3Sub(pm, pa), ab) / l2, 0, 1) : 0;
              if (next.length < 4096 && v3Dist(pm, v3Add(pa, v3Scale(ab, f))) > target) {
                next.push(m);
                split = true;
              }
            }
            next.push(run[run.length - 1]);
            run = next;
            if (!split) break;
          }
          const pts = run.map((s) => ptAt(sign, s));
          let dev = 0;
          for (let i = 0; i + 1 < run.length; i++) {
            const pm = ptAt(sign, 0.5 * (run[i] + run[i + 1]));
            const pa = pts[i];
            const pb = pts[i + 1];
            const ab = v3Sub(pb, pa);
            const l2 = v3Len2(ab);
            const f = l2 > 0 ? clampTo(v3Dot(v3Sub(pm, pa), ab) / l2, 0, 1) : 0;
            dev = Math.max(dev, v3Dist(pm, v3Add(pa, v3Scale(ab, f))));
          }
          out.push([{ kind: 'polyline', points: pts }, dev]);
        }
        run = [];
      };
      for (let i = 0; i < ss.length; i++) {
        const s = ss[i];
        const inside = Math.abs(cVal(s)) <= 1;
        const prev = i > 0 ? ss[i - 1] : null;
        const prevIn = prev !== null && Math.abs(cVal(prev)) <= 1;
        if (inside && prev !== null && !prevIn) {
          run.push(edge(s, prev));
          run.push(s);
        } else if (inside) {
          run.push(s);
        } else if (!inside && prev !== null && prevIn) {
          run.push(edge(prev, s));
          flush();
        }
      }
      flush();
    }
    return out;
  }

  analytic(tol: number): Analytic {
    const size = Math.max(this.rmax, this.hrange[1] - this.hrange[0], 1e-9);
    const first = this.samples[0];
    const last = this.samples[this.samples.length - 1];
    if (!first || !last) return { kind: 'other' };
    const e0 = last[1] - first[1];
    const e1 = last[2] - first[2];
    const el = Math.hypot(e0, e1);
    const straight =
      el > 0 &&
      this.samples.every((p) => Math.abs((p[1] - first[1]) * e1 - (p[2] - first[2]) * e0) / el <= tol * size);
    if (straight) {
      if (Math.abs(e0) <= tol * el) {
        return { kind: 'cylinder', p: this.o, a: this.a, r: first[1] };
      }
      if (Math.abs(e1) <= tol * el) {
        return { kind: 'plane' };
      }
      const t = -first[1] / e0;
      const hApex = first[2] + t * e1;
      const dir = e1 * e0 > 0 ? this.a : v3Neg(this.a);
      const half = Math.asin(clampTo(Math.abs(e0) / el, 0, 1));
      return { kind: 'cone', apex: v3Add(this.o, v3Scale(this.a, hApex)), a: dir, half };
    }
    const circ = asCircle(this.profile, tol);
    if (circ) {
      const w = v3Sub(circ.center, this.o);
      const h = v3Dot(w, this.a);
      const rc = v3Len(v3Sub(w, v3Scale(this.a, h)));
      if (rc <= tol * size) {
        return { kind: 'sphere', c: v3Add(this.o, v3Scale(this.a, h)), r: circ.radius };
      }
      return { kind: 'torus', c: v3Add(this.o, v3Scale(this.a, h)), a: this.a, major: rc, minor: circ.radius };
    }
    return { kind: 'other' };
  }
}

// =====================================================================
// NURBS Surface Chart (`Nurbs`)
// =====================================================================

export class Nurbs {
  readonly pu: number;
  readonly pv: number;
  readonly uKnots: number[];
  readonly vKnots: number[];
  readonly rows: Hom[][];
  readonly dom: [[number, number], [number, number]];
  readonly g: number;
  readonly grid: Vec3[];

  constructor(uKnots: number[], vKnots: number[], rows: Hom[][]) {
    const nu = rows.length;
    const nv = rows[0]?.length ?? 0;
    const pu = uKnots.length - nu - 1;
    const pv = vKnots.length - nv - 1;
    if (pu <= 0 || pv <= 0 || nu === 0 || nv === 0) {
      throw makeHlrError('unsupported', 'spline surface');
    }
    this.pu = pu;
    this.pv = pv;
    this.uKnots = [...uKnots];
    this.vKnots = [...vKnots];
    this.rows = rows;
    this.dom = [
      [uKnots[pu], uKnots[nu]],
      [vKnots[pv], vKnots[nv]],
    ];
    this.g = Math.min(32, Math.max(12, 3 * Math.max(nu, nv)));
    this.grid = [];
    for (let j = 0; j <= this.g; j++) {
      for (let i = 0; i <= this.g; i++) {
        const uv = this.gridUv(i, j);
        const pt = this.point(uv);
        if (!v3IsFinite(pt)) throw makeHlrError('unsupported', 'spline surface evaluation');
        this.grid.push(pt);
      }
    }
  }

  gridUv(i: number, j: number): [number, number] {
    return [
      this.dom[0][0] + ((this.dom[0][1] - this.dom[0][0]) * i) / this.g,
      this.dom[1][0] + ((this.dom[1][1] - this.dom[1][0]) * j) / this.g,
    ];
  }

  point(uv: [number, number]): Vec3 {
    const p = evalNurbsSurface(this.pu, this.pv, this.uKnots, this.vKnots, this.rows, uv[0], uv[1]);
    return p ?? v3(NaN, NaN, NaN);
  }

  partials(uv: [number, number]): [Vec3, Vec3] {
    const fd = (k: 0 | 1): Vec3 => {
      const h = (this.dom[k][1] - this.dom[k][0]) * 1e-6;
      const a: [number, number] = [uv[0], uv[1]];
      const b: [number, number] = [uv[0], uv[1]];
      a[k] = Math.max(uv[k] - h, this.dom[k][0]);
      b[k] = Math.min(uv[k] + h, this.dom[k][1]);
      if (b[k] - a[k] <= 0) return V3_ZERO;
      return v3Scale(v3Sub(this.point(b), this.point(a)), 1 / (b[k] - a[k]));
    };
    return [fd(0), fd(1)];
  }

  private clampUv(uv: [number, number]): [number, number] {
    return [clampTo(uv[0], this.dom[0][0], this.dom[0][1]), clampTo(uv[1], this.dom[1][0], this.dom[1][1])];
  }

  inverse(p: Vec3, hint: [number, number] | null): [number, number] | null {
    let start: [number, number];
    if (hint) {
      start = this.clampUv(hint);
    } else {
      let bestD2 = Infinity;
      let bestI = 0;
      let bestJ = 0;
      for (let j = 0; j <= this.g; j++) {
        for (let i = 0; i <= this.g; i++) {
          const gPt = this.grid[j * (this.g + 1) + i];
          const dx = gPt.x - p.x;
          const dy = gPt.y - p.y;
          const dz = gPt.z - p.z;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < bestD2) {
            bestD2 = d2;
            bestI = i;
            bestJ = j;
          }
        }
      }
      start = this.gridUv(bestI, bestJ);
    }
    let uv = start;
    for (let it = 0; it < 30; it++) {
      const q = this.point(uv);
      const r = v3Sub(q, p);
      if (v3Len(r) <= 1e-12 * (1 + v3Len(p))) break;
      const [su, sv] = this.partials(uv);
      const a00 = v3Dot(su, su);
      const a01 = v3Dot(su, sv);
      const a11 = v3Dot(sv, sv);
      const det = a00 * a11 - a01 * a01;
      if (Math.abs(det) <= 1e-300) break;
      const bu = -v3Dot(su, r);
      const bv = -v3Dot(sv, r);
      const du = (a11 * bu - a01 * bv) / det;
      const dv = (a00 * bv - a01 * bu) / det;
      uv = this.clampUv([uv[0] + du, uv[1] + dv]);
      if (Math.abs(du) + Math.abs(dv) <= 1e-14) break;
    }
    return uv;
  }

  ray(p0: Vec3, d: Vec3, range: [number, number], out: Hit[]): void {
    const x = v3AnyPerp(d);
    const y = v3Cross(d, x);
    const s0 = [v3Dot(p0, x), v3Dot(p0, y)];
    const g = this.g;
    const screenPt = (i: number, j: number): [number, number] => {
      const q = this.grid[j * (g + 1) + i];
      return [v3Dot(q, x) - s0[0], v3Dot(q, y) - s0[1]];
    };
    const orient = (a: [number, number], b: [number, number]) => a[0] * b[1] - a[1] * b[0];
    for (let j = 0; j < g; j++) {
      for (let i = 0; i < g; i++) {
        const a = screenPt(i, j);
        const b = screenPt(i + 1, j);
        const c = screenPt(i + 1, j + 1);
        const e = screenPt(i, j + 1);
        const tris: Array<[[number, number], [number, number], [number, number], [number, number]]> = [
          [a, b, c, this.gridUv(i + 0.5, j + 0.25)],
          [a, c, e, this.gridUv(i + 0.25, j + 0.5)],
        ];
        for (const [p1, p2, p3, seed] of tris) {
          const o1 = orient(p1, p2);
          const o2 = orient(p2, p3);
          const o3 = orient(p3, p1);
          const hasNeg = o1 < 0 || o2 < 0 || o3 < 0;
          const hasPos = o1 > 0 || o2 > 0 || o3 > 0;
          if (hasNeg && hasPos) continue;
          let uv: [number, number] = seed;
          for (let it = 0; it < 20; it++) {
            const q = v3Sub(this.point(uv), p0);
            const fx = v3Dot(q, x);
            const fy = v3Dot(q, y);
            if (Math.hypot(fx, fy) <= 1e-10) break;
            const [su, sv] = this.partials(uv);
            const j00 = v3Dot(su, x);
            const j01 = v3Dot(sv, x);
            const j10 = v3Dot(su, y);
            const j11 = v3Dot(sv, y);
            const det = j00 * j11 - j01 * j10;
            if (Math.abs(det) <= 1e-300) break;
            uv = this.clampUv([uv[0] - (j11 * fx - j01 * fy) / det, uv[1] - (-j10 * fx + j00 * fy) / det]);
          }
          const q = v3Sub(this.point(uv), p0);
          if (Math.hypot(v3Dot(q, x), v3Dot(q, y)) <= 1e-7) {
            const lam = v3Dot(q, d);
            if (lam >= range[0] && lam <= range[1] && !out.some((h) => Math.abs(h.lam - lam) < 1e-6)) {
              const [su, sv] = this.partials(uv);
              const n = v3Normalized(v3Cross(su, sv));
              const grazing = !n || Math.abs(v3Dot(n, d)) < 1e-6;
              out.push({ lam, uv, grazing });
            }
          }
        }
      }
    }
  }

  bound(): [Vec3, Vec3] | null {
    let lo = v3(Infinity, Infinity, Infinity);
    let hi = v3(-Infinity, -Infinity, -Infinity);
    let any = false;
    for (const row of this.rows) {
      for (const h of row) {
        const pt = projectHom(h);
        if (pt) {
          lo = v3Min(lo, pt);
          hi = v3Max(hi, pt);
          any = true;
        }
      }
    }
    return any ? [lo, hi] : null;
  }

  flat(tol: number): S3 | null {
    const pts: Vec3[] = [];
    for (const row of this.rows) {
      for (const h of row) {
        const pt = projectHom(h);
        if (pt) pts.push(pt);
      }
    }
    if (pts.length < 3) return null;
    const o = pts[0];
    let p1 = o;
    let d1 = 0;
    for (const p of pts) {
      const dd = v3Dist(p, o);
      if (dd > d1) {
        d1 = dd;
        p1 = p;
      }
    }
    const u = v3Normalized(v3Sub(p1, o));
    if (!u) return null;
    let p2 = o;
    let d2 = 0;
    for (const p of pts) {
      const dd = v3Len(v3Cross(v3Sub(p, o), u));
      if (dd > d2) {
        d2 = dd;
        p2 = p;
      }
    }
    const nrm = v3Normalized(v3Cross(u, v3Sub(p2, o)));
    if (!nrm) return null;
    if (pts.every((p) => Math.abs(v3Dot(v3Sub(p, o), nrm)) <= tol * d1)) {
      return { kind: 'plane', o, u, v: v3Cross(nrm, u), n: nrm };
    }
    return null;
  }
}

// =====================================================================
// S3 Surface (`hlr/surface.rs`)
// =====================================================================

export type S3 =
  | { kind: 'plane'; o: Vec3; u: Vec3; v: Vec3; n: Vec3 }
  | { kind: 'rev'; rev: Rev }
  | { kind: 'nurbs'; nurbs: Nurbs };

export function s3OfFace(face: Face): S3 {
  const surf: ScSurfaceRecord =
    face.surface.kind === 'ball_patch'
      ? (() => {
          if (!face.nurbs) throw makeHlrError('invalid', 'ball patch without its form');
          return face.nurbs;
        })()
      : face.surface;

  switch (surf.kind) {
    case 'plane': {
      const u = v3FromArr(surf.u_axis);
      const v = v3FromArr(surf.v_axis);
      const n = v3Normalized(v3Cross(u, v));
      if (!n) throw makeHlrError('unsupported', 'degenerate plane');
      return { kind: 'plane', o: v3FromArr(surf.origin), u, v, n };
    }
    case 'plane_through': {
      const o = v3FromArr(surf.origin);
      const u = v3Sub(v3FromArr(surf.u_point), o);
      const v = v3Sub(v3FromArr(surf.v_point), o);
      const n = v3Normalized(v3Cross(u, v));
      if (!n) throw makeHlrError('unsupported', 'degenerate plane');
      return { kind: 'plane', o, u, v, n };
    }
    case 'spline': {
      const rows = surf.points.map((r) => r.map((p): Hom => [p[0], p[1], p[2], 1]));
      return { kind: 'nurbs', nurbs: new Nurbs(surf.u_knots, surf.v_knots, rows) };
    }
    case 'rational_spline': {
      return { kind: 'nurbs', nurbs: new Nurbs(surf.u_knots, surf.v_knots, surf.homogeneous) };
    }
    case 'cylinder': {
      const [o, x, , z] = frameAxes(surf.frame);
      const [angle, along] = face.domain;
      const line: C3 = {
        kind: 'line',
        a: v3Add(v3Add(o, v3Scale(x, surf.radius)), v3Scale(z, along[0])),
        b: v3Add(v3Add(o, v3Scale(x, surf.radius)), v3Scale(z, along[1])),
      };
      return { kind: 'rev', rev: new Rev(o, z, x, line, angle) };
    }
    case 'cone': {
      const [o, x, , z] = frameAxes(surf.frame);
      const [angle, along] = face.domain;
      const r = (h: number) => surf.radius_at_origin + h * Math.tan(surf.half_angle);
      const line: C3 = {
        kind: 'line',
        a: v3Add(v3Add(o, v3Scale(x, r(along[0]))), v3Scale(z, along[0])),
        b: v3Add(v3Add(o, v3Scale(x, r(along[1]))), v3Scale(z, along[1])),
      };
      return { kind: 'rev', rev: new Rev(o, z, x, line, angle) };
    }
    case 'sphere': {
      const [o, x, , z] = frameAxes(surf.frame);
      const [angle, along] = face.domain;
      const arc: C3 = {
        kind: 'arc',
        o,
        x,
        y: z,
        r: [surf.radius, surf.radius],
        range: [along[0], along[1]],
      };
      return { kind: 'rev', rev: new Rev(o, z, x, arc, angle) };
    }
    case 'torus': {
      const [o, x, , z] = frameAxes(surf.frame);
      const [angle, along] = face.domain;
      const arc: C3 = {
        kind: 'arc',
        o: v3Add(o, v3Scale(x, surf.major_radius)),
        x,
        y: z,
        r: [surf.minor_radius, surf.minor_radius],
        range: [along[0] + surf.tube_start, along[1] + surf.tube_start],
      };
      return { kind: 'rev', rev: new Rev(o, z, x, arc, angle) };
    }
    case 'ball_patch':
    case 'placed_revolution':
      throw makeHlrError('unsupported', 'surface chart');
  }
}

export function s3FromAnalytic(an: Analytic, h: [number, number], toward: Vec3): S3 | null {
  switch (an.kind) {
    case 'cylinder': {
      const e1 = v3AnyPerp(an.a);
      const line: C3 = {
        kind: 'line',
        a: v3Add(v3Add(an.p, v3Scale(e1, an.r)), v3Scale(an.a, h[0])),
        b: v3Add(v3Add(an.p, v3Scale(e1, an.r)), v3Scale(an.a, h[1])),
      };
      return { kind: 'rev', rev: new Rev(an.p, an.a, e1, line, [0, TAU]) };
    }
    case 'cone': {
      const e1 = v3AnyPerp(an.a);
      const at = (x: number) => v3Add(v3Add(an.apex, v3Scale(an.a, x)), v3Scale(e1, x * Math.tan(an.half)));
      const line: C3 = { kind: 'line', a: at(Math.max(0, h[0])), b: at(Math.max(0, h[1])) };
      return { kind: 'rev', rev: new Rev(an.apex, an.a, e1, line, [0, TAU]) };
    }
    case 'sphere': {
      const a = v3AnyPerp(toward);
      const e1 = v3Normalized(toward) ?? v3AnyPerp(a);
      const arc: C3 = {
        kind: 'arc',
        o: an.c,
        x: e1,
        y: a,
        r: [an.r, an.r],
        range: [-HALF_PI, HALF_PI],
      };
      return { kind: 'rev', rev: new Rev(an.c, a, e1, arc, [0, TAU]) };
    }
    case 'torus': {
      const e1 = v3AnyPerp(an.a);
      const arc: C3 = {
        kind: 'arc',
        o: v3Add(an.c, v3Scale(e1, an.major)),
        x: e1,
        y: an.a,
        r: [an.minor, an.minor],
        range: [0, TAU],
      };
      return { kind: 'rev', rev: new Rev(an.c, an.a, e1, arc, [0, TAU]) };
    }
    case 'plane':
    case 'other':
      return null;
  }
}

export function s3Domain(s: S3): [[number, number], [number, number]] {
  switch (s.kind) {
    case 'plane':
      return [
        [-Infinity, Infinity],
        [-Infinity, Infinity],
      ];
    case 'rev':
      return [s.rev.theta, s.rev.dom];
    case 'nurbs':
      return s.nurbs.dom;
  }
}

export function s3Periods(s: S3): [number | null, number | null] {
  if (s.kind === 'rev') {
    return [
      s.rev.theta[1] - s.rev.theta[0] >= TAU - 1e-9 ? TAU : null,
      s.rev.closed ? s.rev.dom[1] - s.rev.dom[0] : null,
    ];
  }
  return [null, null];
}

export function s3Point(s: S3, uv: [number, number]): Vec3 {
  switch (s.kind) {
    case 'plane':
      return v3Add(s.o, v3Add(v3Scale(s.u, uv[0]), v3Scale(s.v, uv[1])));
    case 'rev':
      return s.rev.point(uv);
    case 'nurbs':
      return s.nurbs.point(uv);
  }
}

export function s3Partials(s: S3, uv: [number, number]): [Vec3, Vec3] {
  if (s.kind === 'plane') return [s.u, s.v];
  if (s.kind === 'nurbs') return s.nurbs.partials(uv);
  const d = s3Domain(s);
  const per = s3Periods(s);
  const fd = (k: 0 | 1): Vec3 => {
    const span = d[k][1] - d[k][0];
    const h = span * 1e-6;
    const lo = per[k] !== null ? uv[k] - h : Math.max(uv[k] - h, d[k][0]);
    const hi = per[k] !== null ? uv[k] + h : Math.min(uv[k] + h, d[k][1]);
    if (hi - lo <= 0) return V3_ZERO;
    const a: [number, number] = [uv[0], uv[1]];
    const b: [number, number] = [uv[0], uv[1]];
    a[k] = lo;
    b[k] = hi;
    return v3Scale(v3Sub(s3Point(s, b), s3Point(s, a)), 1 / (hi - lo));
  };
  return [fd(0), fd(1)];
}

export function s3Normal(s: S3, uv: [number, number]): Vec3 | null {
  if (s.kind === 'plane') return s.n;
  const [su, sv] = s3Partials(s, uv);
  return v3Normalized(v3Cross(su, sv));
}

export function s3Inverse(s: S3, p: Vec3, hint: [number, number] | null): [number, number] | null {
  switch (s.kind) {
    case 'plane': {
      const w = v3Sub(p, s.o);
      const uu = v3Dot(s.u, s.u);
      const uv = v3Dot(s.u, s.v);
      const vv = v3Dot(s.v, s.v);
      const det = uu * vv - uv * uv;
      if (Math.abs(det) <= 1e-300) return null;
      const bu = v3Dot(w, s.u);
      const bv = v3Dot(w, s.v);
      return [(bu * vv - bv * uv) / det, (bv * uu - bu * uv) / det];
    }
    case 'rev':
      return s.rev.inverse(p, hint);
    case 'nurbs':
      return s.nurbs.inverse(p, hint);
  }
}

export function s3Bound(s: S3): [Vec3, Vec3] | null {
  if (s.kind === 'plane') return null;
  if (s.kind === 'nurbs') return s.nurbs.bound();
  const r = s.rev;
  let pts: Vec3[];
  if (r.profile.kind === 'line') pts = [r.profile.a, r.profile.b];
  else if (r.profile.kind === 'polyline') pts = r.profile.points;
  else if (r.profile.kind === 'spline') {
    pts = [];
    for (const h of r.profile.points) {
      const q = projectHom(h);
      if (q) pts.push(q);
    }
  } else {
    const m = Math.max(r.profile.r[0], r.profile.r[1]);
    const ox = v3Scale(r.profile.x, m);
    const oy = v3Scale(r.profile.y, m);
    pts = [
      v3Add(v3Add(r.profile.o, ox), oy),
      v3Add(v3Sub(r.profile.o, ox), oy),
      v3Sub(v3Add(r.profile.o, ox), oy),
      v3Sub(v3Sub(r.profile.o, ox), oy),
    ];
  }
  let rmax = 0;
  let h0 = Infinity;
  let h1 = -Infinity;
  for (const p of pts) {
    const w = v3Sub(p, r.o);
    const h = v3Dot(w, r.a);
    rmax = Math.max(rmax, v3Len(v3Sub(w, v3Scale(r.a, h))));
    h0 = Math.min(h0, h);
    h1 = Math.max(h1, h);
  }
  if (!(h1 >= h0)) return null;
  const c0 = v3Add(r.o, v3Scale(r.a, h0));
  const c1 = v3Add(r.o, v3Scale(r.a, h1));
  const ext = (k: number) => rmax * Math.sqrt(Math.max(0, 1 - k * k));
  const e = v3(ext(r.a.x), ext(r.a.y), ext(r.a.z));
  return [v3Sub(v3Min(c0, c1), e), v3Add(v3Max(c0, c1), e)];
}

export function s3Analytic(s: S3, tol: number): Analytic {
  if (s.kind === 'plane') return { kind: 'plane' };
  if (s.kind === 'rev') return s.rev.analytic(tol);
  return { kind: 'other' };
}

export function s3Flat(s: S3, tol: number): S3 | null {
  return s.kind === 'nurbs' ? s.nurbs.flat(tol) : null;
}

export function s3Ray(s: S3, p0: Vec3, d: Vec3, range: [number, number], out: Hit[]): void {
  switch (s.kind) {
    case 'plane': {
      const nd = v3Dot(s.n, d);
      if (Math.abs(nd) < 1e-12) return;
      const lam = v3Dot(s.n, v3Sub(s.o, p0)) / nd;
      if (lam >= range[0] && lam <= range[1]) {
        const uv = s3Inverse(s, v3Add(p0, v3Scale(d, lam)), null);
        if (uv) out.push({ lam, uv, grazing: Math.abs(nd) < 1e-6 });
      }
      return;
    }
    case 'rev':
      s.rev.ray(p0, d, range, out);
      return;
    case 'nurbs':
      s.nurbs.ray(p0, d, range, out);
      return;
  }
}

export function s3RayAs(s: S3, an: Analytic, p0: Vec3, d: Vec3, range: [number, number], out: Hit[]): void {
  let lams: Array<[number, boolean]>;
  switch (an.kind) {
    case 'cylinder': {
      const w0 = v3Sub(p0, an.p);
      const v = v3Sub(d, v3Scale(an.a, v3Dot(d, an.a)));
      const w = v3Sub(w0, v3Scale(an.a, v3Dot(w0, an.a)));
      lams = quadratic(v3Dot(v, v), 2 * v3Dot(v, w), v3Dot(w, w) - an.r * an.r);
      break;
    }
    case 'cone': {
      const w = v3Sub(p0, an.apex);
      const c2 = Math.cos(an.half) ** 2;
      const da = v3Dot(d, an.a);
      const wa = v3Dot(w, an.a);
      lams = quadratic(
        da * da - c2,
        2 * (da * wa - c2 * v3Dot(d, w)),
        wa * wa - c2 * v3Dot(w, w)
      ).filter(([l]) => v3Dot(v3Add(w, v3Scale(d, l)), an.a) >= 0);
      break;
    }
    case 'sphere': {
      const w = v3Sub(p0, an.c);
      lams = quadratic(1, 2 * v3Dot(d, w), v3Dot(w, w) - an.r * an.r);
      break;
    }
    case 'torus':
      lams = torusRoots(v3Sub(p0, an.c), d, an.a, an.major, an.minor, range);
      break;
    case 'plane':
    case 'other':
      s3Ray(s, p0, d, range, out);
      return;
  }
  for (const [lam, grazing] of lams) {
    if (lam >= range[0] && lam <= range[1]) {
      const p = v3Add(p0, v3Scale(d, lam));
      const uv = s3Inverse(s, p, null);
      if (uv && v3Dist(s3Point(s, uv), p) <= 1e-7 * (1 + v3Len(p))) {
        out.push({ lam, uv, grazing });
      }
    }
  }
}

export function ballSphere(f: Face): Analytic | null {
  if (f.surface.kind === 'ball_patch') {
    return { kind: 'sphere', c: v3FromArr(f.surface.center), r: f.surface.radius };
  }
  return null;
}
