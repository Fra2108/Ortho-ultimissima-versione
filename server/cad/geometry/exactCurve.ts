import type { Accuracy, Curve2D, CurvePrimitive, Interval, Vec2 } from '../types.ts';

const TWO_PI = Math.PI * 2;

export function normalizeAngle0to2Pi(a: number): number {
  let r = a % TWO_PI;
  if (r < 0) r += TWO_PI;
  if (Math.abs(r - TWO_PI) < 1e-11 || Math.abs(r) < 1e-11) return 0;
  return r;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function signedSweepRad(startAngle: number, endAngle: number, ccw: boolean): number {
  let diff = ((endAngle - startAngle) % TWO_PI + TWO_PI) % TWO_PI;
  if (diff < 1e-9) return TWO_PI;
  return ccw ? diff : diff - TWO_PI;
}

/**
 * Convert a circular domain [start, start + sweep] into canonical ascending intervals inside [0, 2*PI].
 */
export function circularDomainToIntervals02Pi(start: number, sweep: number): Interval[] {
  if (!Number.isFinite(start) || !Number.isFinite(sweep) || Math.abs(sweep) < 1e-9) return [];
  if (Math.abs(sweep) >= TWO_PI - 1e-7) return [[0, TWO_PI]];
  const a0 = sweep >= 0 ? start : start + sweep;
  const mag = Math.abs(sweep);
  const s = normalizeAngle0to2Pi(a0);
  const e = s + mag;
  if (e <= TWO_PI + 1e-9) {
    return [[s, Math.min(TWO_PI, e)]];
  }
  const wrapped: Interval[] = [
    [s, TWO_PI],
    [0, Math.min(TWO_PI, e - TWO_PI)],
  ];
  return wrapped.filter(([x0, x1]) => x1 - x0 > 1e-9);
}

export function mergeSortedIntervals(intervals: Interval[], eps = 1e-7): Interval[] {
  if (intervals.length === 0) return [];
  const sorted = intervals
    .filter(([a, b]) => b - a > 1e-9)
    .map(([a, b]): Interval => [a, b])
    .sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const out: Interval[] = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (!last || a > last[1] + eps) {
      out.push([a, b]);
    } else if (b > last[1]) {
      last[1] = b;
    }
  }
  return out;
}

export function subtractIntervals(base: Interval[], blockers: Interval[], minLen = 1e-7): Interval[] {
  if (base.length === 0) return [];
  const mergedBlock = mergeSortedIntervals(blockers, 1e-9);
  if (mergedBlock.length === 0) return mergeSortedIntervals(base, 1e-9);

  const out: Interval[] = [];
  for (const [b0, b1] of mergeSortedIntervals(base, 1e-9)) {
    let cur = b0;
    for (const [k0, k1] of mergedBlock) {
      if (k1 <= cur + 1e-11) continue;
      if (k0 >= b1 - 1e-11) break;
      if (k0 > cur + minLen) {
        out.push([cur, Math.min(b1, k0)]);
      }
      if (k1 > cur) cur = k1;
      if (cur >= b1 - 1e-11) break;
    }
    if (b1 - cur > minLen) {
      out.push([cur, b1]);
    }
  }
  return out;
}

export function intersectIntervalLists(a: Interval[], b: Interval[], minLen = 1e-7): Interval[] {
  const out: Interval[] = [];
  for (const [a0, a1] of a) {
    for (const [b0, b1] of b) {
      const lo = Math.max(a0, b0);
      const hi = Math.min(a1, b1);
      if (hi - lo > minLen) out.push([lo, hi]);
    }
  }
  return mergeSortedIntervals(out, 1e-9);
}

export function totalCircularSpan(intervals: Interval[]): number {
  return mergeSortedIntervals(intervals).reduce((sum, [a, b]) => sum + Math.max(0, b - a), 0);
}

/**
 * Evaluate B-spline or rational NURBS curve using Cox-de Boor algorithm on flat knot vector.
 * Supports closed/periodic or clamped open knot vectors.
 */
export function evalBSpline2D(
  curve: Extract<Curve2D, { kind: 'BSPLINE' }>,
  uParam: number
): Vec2 {
  const { degree: p, knots, control, weights, domain } = curve;
  const n = control.length - 1;
  if (n < 0 || knots.length < n + p + 2) {
    return control[0] ?? [0, 0];
  }
  const u = clamp(uParam, domain[0], domain[1]);

  // Find knot span index
  let span = p;
  if (u >= knots[n + 1] - 1e-12) {
    span = n;
  } else if (u <= knots[p] + 1e-12) {
    span = p;
  } else {
    let low = p;
    let high = n + 1;
    let mid = (low + high) >> 1;
    while (u < knots[mid] || u >= knots[mid + 1]) {
      if (u < knots[mid]) high = mid;
      else low = mid;
      mid = (low + high) >> 1;
      if (low + 1 >= high) {
        mid = low;
        break;
      }
    }
    span = mid;
  }

  // Compute non-vanishing basis functions N[0..p]
  const N = new Float64Array(p + 1);
  const left = new Float64Array(p + 1);
  const right = new Float64Array(p + 1);
  N[0] = 1;
  for (let j = 1; j <= p; j++) {
    left[j] = u - knots[span + 1 - j];
    right[j] = knots[span + j] - u;
    let saved = 0;
    for (let r = 0; r < j; r++) {
      const denom = right[r + 1] + left[j - r];
      const temp = Math.abs(denom) > 1e-14 ? N[r] / denom : 0;
      N[r] = saved + right[r + 1] * temp;
      saved = left[j - r] * temp;
    }
    N[j] = saved;
  }

  let sx = 0;
  let sy = 0;
  let sw = 0;
  for (let i = 0; i <= p; i++) {
    const idx = span - p + i;
    if (idx < 0 || idx >= control.length) continue;
    const w = weights && weights.length === control.length ? weights[idx] : 1;
    const nw = N[i] * w;
    sx += nw * control[idx][0];
    sy += nw * control[idx][1];
    sw += nw;
  }
  if (Math.abs(sw) <= 1e-14) {
    return control[clamp(span, 0, control.length - 1)];
  }
  return [sx / sw, sy / sw];
}

export function evalRationalConic2D(
  c: Extract<Curve2D, { kind: 'RATIONAL_CONIC' }>,
  tRaw: number
): Vec2 {
  const t = clamp(tRaw, 0, 1);
  const u = 1 - t;
  const w0 = u * u;
  const w1 = 2 * u * t * c.weight;
  const w2 = t * t;
  const denom = w0 + w1 + w2;
  if (Math.abs(denom) < 1e-14) return c.a;
  return [
    (w0 * c.a[0] + w1 * c.control[0] + w2 * c.b[0]) / denom,
    (w0 * c.a[1] + w1 * c.control[1] + w2 * c.b[1]) / denom,
  ];
}

/**
 * Evaluate any Curve2D at normalized parameter s in [0, 1].
 */
export function evalCurve2D(c: Curve2D, sRaw: number): Vec2 {
  const s = clamp(sRaw, 0, 1);
  switch (c.kind) {
    case 'LINE':
      return [c.a[0] + (c.b[0] - c.a[0]) * s, c.a[1] + (c.b[1] - c.a[1]) * s];
    case 'CIRCLE': {
      const ang = s * TWO_PI;
      return [c.center[0] + c.radius * Math.cos(ang), c.center[1] + c.radius * Math.sin(ang)];
    }
    case 'ARC': {
      const ang = c.start + c.sweep * s;
      return [c.center[0] + c.radius * Math.cos(ang), c.center[1] + c.radius * Math.sin(ang)];
    }
    case 'ELLIPTIC_ARC': {
      const ang = c.start + c.sweep * s;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      return [
        c.center[0] + c.a[0] * ca + c.b[0] * sa,
        c.center[1] + c.a[1] * ca + c.b[1] * sa,
      ];
    }
    case 'RATIONAL_CONIC':
      return evalRationalConic2D(c, s);
    case 'BSPLINE': {
      const u = c.domain[0] + (c.domain[1] - c.domain[0]) * s;
      return evalBSpline2D(c, u);
    }
    case 'POLYLINE': {
      if (c.points.length === 0) return [0, 0];
      if (c.points.length === 1) return c.points[0];
      const segLengths: number[] = [];
      let total = 0;
      for (let i = 1; i < c.points.length; i++) {
        const l = Math.hypot(c.points[i][0] - c.points[i - 1][0], c.points[i][1] - c.points[i - 1][1]);
        segLengths.push(l);
        total += l;
      }
      if (total <= 1e-12) return c.points[0];
      let target = s * total;
      for (let i = 0; i < segLengths.length; i++) {
        if (target <= segLengths[i] || i === segLengths.length - 1) {
          const frac = segLengths[i] > 1e-12 ? clamp(target / segLengths[i], 0, 1) : 0;
          const p0 = c.points[i];
          const p1 = c.points[i + 1];
          return [p0[0] + (p1[0] - p0[0]) * frac, p0[1] + (p1[1] - p0[1]) * frac];
        }
        target -= segLengths[i];
      }
      return c.points[c.points.length - 1];
    }
  }
}

export function curve2DEndpoints(c: Curve2D): [Vec2, Vec2] {
  return [evalCurve2D(c, 0), evalCurve2D(c, 1)];
}

export function curve2DLength(c: Curve2D): number {
  switch (c.kind) {
    case 'LINE':
      return Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]);
    case 'CIRCLE':
      return TWO_PI * Math.max(0, c.radius);
    case 'ARC':
      return Math.abs(c.sweep) * Math.max(0, c.radius);
    case 'ELLIPTIC_ARC':
    case 'RATIONAL_CONIC':
    case 'BSPLINE': {
      const steps = c.kind === 'BSPLINE' ? Math.max(24, Math.min(96, c.control.length * 4)) : 32;
      let len = 0;
      let prev = evalCurve2D(c, 0);
      for (let i = 1; i <= steps; i++) {
        const cur = evalCurve2D(c, i / steps);
        len += Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
        prev = cur;
      }
      return len;
    }
    case 'POLYLINE': {
      let len = 0;
      for (let i = 1; i < c.points.length; i++) {
        len += Math.hypot(c.points[i][0] - c.points[i - 1][0], c.points[i][1] - c.points[i - 1][1]);
      }
      return len;
    }
  }
}

export function sampleCurve2D(
  c: Curve2D,
  maxChordErrMm = 0.02,
  minSegs = 8
): { points: Vec2[]; accuracy: Accuracy } {
  const errTol = Math.max(0.002, maxChordErrMm);
  switch (c.kind) {
    case 'LINE':
      return { points: [c.a, c.b], accuracy: { kind: 'ANALYTIC' } };
    case 'CIRCLE': {
      const r = Math.max(1e-6, c.radius);
      const maxStepAngle = 2 * Math.acos(clamp(1 - errTol / r, -1, 1));
      const n = Math.max(minSegs, Math.min(256, Math.ceil(TWO_PI / Math.max(0.03, maxStepAngle))));
      const pts: Vec2[] = [];
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * TWO_PI;
        pts.push([c.center[0] + r * Math.cos(a), c.center[1] + r * Math.sin(a)]);
      }
      return { points: pts, accuracy: { kind: 'ANALYTIC' } };
    }
    case 'ARC': {
      const r = Math.max(1e-6, c.radius);
      const mag = Math.abs(c.sweep);
      const maxStepAngle = 2 * Math.acos(clamp(1 - errTol / r, -1, 1));
      const n = Math.max(4, Math.min(192, Math.ceil(mag / Math.max(0.03, maxStepAngle))));
      const pts: Vec2[] = [];
      for (let i = 0; i <= n; i++) {
        const a = c.start + c.sweep * (i / n);
        pts.push([c.center[0] + r * Math.cos(a), c.center[1] + r * Math.sin(a)]);
      }
      return { points: pts, accuracy: { kind: 'ANALYTIC' } };
    }
    case 'ELLIPTIC_ARC': {
      const rMax = Math.max(1e-6, Math.hypot(c.a[0], c.a[1]), Math.hypot(c.b[0], c.b[1]));
      const mag = Math.abs(c.sweep);
      const maxStepAngle = 2 * Math.acos(clamp(1 - errTol / rMax, -1, 1));
      const n = Math.max(minSegs, Math.min(256, Math.ceil(mag / Math.max(0.03, maxStepAngle))));
      const pts: Vec2[] = [];
      for (let i = 0; i <= n; i++) {
        pts.push(evalCurve2D(c, i / n));
      }
      return { points: pts, accuracy: { kind: 'ANALYTIC' } };
    }
    case 'RATIONAL_CONIC':
    case 'BSPLINE': {
      // Adaptive bisection bounded by maxChordErrMm midpoint deviation
      const pts: Vec2[] = [];
      let worstObserved = 0;
      const pushSeg = (s0: number, s1: number, p0: Vec2, p1: Vec2, depth: number) => {
        const sm = 0.5 * (s0 + s1);
        const pm = evalCurve2D(c, sm);
        const mx = 0.5 * (p0[0] + p1[0]);
        const my = 0.5 * (p0[1] + p1[1]);
        const dev = Math.hypot(pm[0] - mx, pm[1] - my);
        if (depth < 7 && (dev > errTol || depth < 2)) {
          pushSeg(s0, sm, p0, pm, depth + 1);
          pushSeg(sm, s1, pm, p1, depth + 1);
        } else {
          if (dev > worstObserved) worstObserved = dev;
          pts.push(p1);
        }
      };
      const pStart = evalCurve2D(c, 0);
      const pEnd = evalCurve2D(c, 1);
      pts.push(pStart);
      pushSeg(0, 1, pStart, pEnd, 0);
      return {
        points: pts,
        accuracy: { kind: 'BOUNDED', maxDeviationMm: Number(Math.max(worstObserved, 1e-6).toFixed(6)) },
      };
    }
    case 'POLYLINE':
      return {
        points: c.points.map(([x, y]): Vec2 => [x, y]),
        accuracy: { kind: 'SAMPLED' },
      };
  }
}

export function curve2DToPrimitive(c: Curve2D): CurvePrimitive | undefined {
  switch (c.kind) {
    case 'LINE':
      return undefined;
    case 'CIRCLE':
      return { type: 'circle', center: [c.center[0], c.center[1]], radius: c.radius };
    case 'ARC': {
      if (Math.abs(c.sweep) >= TWO_PI - 1e-6) {
        return { type: 'circle', center: [c.center[0], c.center[1]], radius: c.radius };
      }
      const ccw = c.sweep >= 0;
      return {
        type: 'arc',
        center: [c.center[0], c.center[1]],
        radius: c.radius,
        startAngle: c.start,
        endAngle: c.start + c.sweep,
        ccw,
      };
    }
    case 'ELLIPTIC_ARC': {
      const aLen = Math.hypot(c.a[0], c.a[1]);
      const bLen = Math.hypot(c.b[0], c.b[1]);
      if (aLen <= 1e-9 || bLen <= 1e-9) return undefined;
      const rot = Math.atan2(c.a[1], c.a[0]);
      const crossAB = c.a[0] * c.b[1] - c.a[1] * c.b[0];
      const bMatchesPos90 = crossAB >= 0;
      // Normalize angle parameter t to standard ellipse equation: rot by `rot` where local (aLen cos t, bLen sin t)
      const isFull = Math.abs(c.sweep) >= TWO_PI - 1e-4;
      const startEff = bMatchesPos90 ? c.start : -c.start;
      const sweepEff = bMatchesPos90 ? c.sweep : -c.sweep;
      return {
        type: 'ellipse',
        center: [c.center[0], c.center[1]],
        rx: aLen,
        ry: bLen,
        rotation: rot,
        startAngle: startEff,
        endAngle: startEff + sweepEff,
        ccw: sweepEff >= 0,
        isFull,
      };
    }
    case 'RATIONAL_CONIC':
    case 'BSPLINE': {
      const [p0, p1] = curve2DEndpoints(c);
      const closed = (c.kind === 'BSPLINE' && Boolean(c.closed || c.periodic)) || Math.hypot(p0[0] - p1[0], p0[1] - p1[1]) < 1e-4;
      return { type: 'spline', closed };
    }
    case 'POLYLINE':
      return undefined;
  }
}

export function curveDataToCurve2D(
  points: Vec2[],
  primitive?: CurvePrimitive
): Curve2D {
  if (primitive?.type === 'circle') {
    return { kind: 'CIRCLE', center: primitive.center, radius: primitive.radius };
  }
  if (primitive?.type === 'arc') {
    const sweep = signedSweepRad(primitive.startAngle, primitive.endAngle, primitive.ccw);
    if (Math.abs(sweep) >= TWO_PI - 1e-6) {
      return { kind: 'CIRCLE', center: primitive.center, radius: primitive.radius };
    }
    return { kind: 'ARC', center: primitive.center, radius: primitive.radius, start: primitive.startAngle, sweep };
  }
  if (primitive?.type === 'ellipse') {
    const cR = Math.cos(primitive.rotation);
    const sR = Math.sin(primitive.rotation);
    const a: Vec2 = [primitive.rx * cR, primitive.rx * sR];
    const b: Vec2 = [-primitive.ry * sR, primitive.ry * cR];
    const sweep = primitive.isFull
      ? TWO_PI
      : signedSweepRad(primitive.startAngle, primitive.endAngle, primitive.ccw);
    return {
      kind: 'ELLIPTIC_ARC',
      center: primitive.center,
      a,
      b,
      start: primitive.isFull ? 0 : primitive.startAngle,
      sweep,
    };
  }
  if (points.length === 2) {
    return { kind: 'LINE', a: points[0], b: points[1] };
  }
  const closed =
    points.length >= 3 &&
    Math.hypot(points[0][0] - points[points.length - 1][0], points[0][1] - points[points.length - 1][1]) < 1e-4;
  return { kind: 'POLYLINE', points, closed };
}

/**
 * G01: Combine verified consecutive circular intervals on the SAME (center, radius) into minimal continuous arcs
 * or a single exact CIRCLE when merged modular intervals cover [0, 2*PI] within epsP.
 * Never absorbs an overlapping duplicate into a larger circle, and never closes gaps larger than epsP.
 */
export function stitchCircularFamilyG01(
  arcs: Array<{ start: number; sweep: number }>,
  radius: number,
  epsP = 0.02
): Array<Extract<Curve2D, { kind: 'CIRCLE' | 'ARC' }> & { center?: Vec2 }> {
  if (arcs.length === 0 || radius <= 1e-9) return [];
  const angEps = Math.min(0.05, Math.max(1e-6, epsP / Math.max(1, radius)));

  // Collect exact intervals in [0, 2*PI]
  const rawIntervals: Interval[] = [];
  for (const a of arcs) {
    rawIntervals.push(...circularDomainToIntervals02Pi(a.start, a.sweep));
  }
  if (rawIntervals.length === 0) return [];

  const merged = mergeSortedIntervals(rawIntervals, angEps);
  // Wrap-merge across 0 / 2*PI ONLY if endpoint gap <= angEps
  if (merged.length >= 2) {
    const first = merged[0];
    const last = merged[merged.length - 1];
    if (first[0] <= angEps && TWO_PI - last[1] <= angEps) {
      if (merged.length === 2 && last[0] <= first[1] + angEps) {
        return [{ kind: 'CIRCLE', center: [0, 0], radius }];
      }
      // Shift wrap piece across 2*PI
      const shiftedStart = last[0];
      const totalSweep = (TWO_PI - last[0]) + first[1];
      if (merged.length === 1 || totalSweep >= TWO_PI - angEps) {
        return [{ kind: 'CIRCLE', center: [0, 0], radius }];
      }
      const res: Array<Extract<Curve2D, { kind: 'ARC' }>> = [
        { kind: 'ARC', center: [0, 0], radius, start: shiftedStart, sweep: totalSweep },
      ];
      for (let i = 1; i < merged.length - 1; i++) {
        res.push({
          kind: 'ARC',
          center: [0, 0],
          radius,
          start: merged[i][0],
          sweep: merged[i][1] - merged[i][0],
        });
      }
      return res;
    }
  }

  if (merged.length === 1 && merged[0][0] <= angEps && merged[0][1] >= TWO_PI - angEps) {
    return [{ kind: 'CIRCLE', center: [0, 0], radius }];
  }

  return merged.map(([s0, s1]) => ({
    kind: 'ARC' as const,
    center: [0, 0] as Vec2,
    radius,
    start: s0,
    sweep: s1 - s0,
  }));
}
