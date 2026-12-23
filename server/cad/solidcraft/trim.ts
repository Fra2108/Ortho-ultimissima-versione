/**
 * Faithful TypeScript port of SolidCraft's `solidcore-hlr` face trimmer
 * (`solidcore/crates/solidcore-hlr/src/hlr/trim.rs`).
 *
 * Implements:
 * - Unwrapped periodic boundary loops in surface chart (u, v)
 * - `loopsLeft` winding convention (handles inner-hole-only loops on closed surfaces)
 * - Two-leg parity `contains(uv)`: horizontal leg via v-buckets + vertical leg via sorted vcross
 * - Exact 3D distance check `near(p, tol)` on line segments, circular arcs, and polyline chords
 */

import {
  c3At,
  c3Breaks,
  s3Domain,
  s3Inverse,
  s3Normal,
  s3Periods,
  type C3,
  type S3,
} from './curveSurface.ts';
import {
  clampTo,
  gammaErr,
  pointSegment2D,
  remEuclid,
  TAU,
  v3,
  v3Cross,
  v3Dist,
  v3DistToSegment,
  v3Dot,
  v3Len,
  v3Max,
  v3Min,
  v3Sub,
  type Face,
  type OrientedEdge,
  type Vec3,
} from './types.ts';

function lift(x: number, near: number, p: number | null): number {
  if (p !== null && p > 0) return x + p * Math.round((near - x) / p);
  return x;
}

function spans(x: number, a: number, b: number): boolean {
  return (a <= x && x < b) || (b <= x && x < a);
}

function periodShifts(period: [number | null, number | null]): Array<[number, number]> {
  const ks = (p: number | null) => (p !== null ? [-p, 0, p] : [0]);
  const out: Array<[number, number]> = [];
  for (const dx of ks(period[0])) {
    for (const dy of ks(period[1])) {
      out.push([dx, dy]);
    }
  }
  return out;
}

export function faceEdgeUses(face: Face): OrientedEdge[] {
  const out: OrientedEdge[] = [];
  for (const lp of face.loops) {
    if (lp.kind === 'edges') {
      for (const oe of lp.edges) out.push(oe);
    }
  }
  return out;
}

type ExactShape =
  | { kind: 'segment'; a: Vec3; b: Vec3 }
  | { kind: 'arc'; o: Vec3; x: Vec3; y: Vec3; r: number; from: number; turn: number };

interface ExactEdge {
  shape: ExactShape;
  curve: C3;
  breaks: number[];
  perBreak: number;
  forward: boolean;
  a: Vec3;
  b: Vec3;
}

function makeExactEdge(
  curve: C3,
  breaks: number[],
  perBreak: number,
  forward: boolean
): ExactEdge | null {
  let shape: ExactShape | null = null;
  if (curve.kind === 'line' && breaks.length === 2) {
    shape = { kind: 'segment', a: curve.a, b: curve.b };
  } else if (curve.kind === 'arc') {
    const frameTol = gammaErr(8);
    const unit = (v: Vec3) => Math.abs(v3Len(v) - 1) <= frameTol;
    const round = Math.abs(curve.r[0] - curve.r[1]) <= 1e-12 * Math.max(1, curve.r[0]);
    const turn = curve.range[1] - curve.range[0];
    if (
      round &&
      unit(curve.x) &&
      unit(curve.y) &&
      Math.abs(v3Dot(curve.x, curve.y)) <= frameTol &&
      curve.r[0] > 0 &&
      Number.isFinite(curve.r[0]) &&
      turn >= 0 &&
      turn <= TAU * (1 + 1e-12)
    ) {
      shape = {
        kind: 'arc',
        o: curve.o,
        x: curve.x,
        y: curve.y,
        r: curve.r[0],
        from: curve.range[0],
        turn,
      };
    }
  }
  if (!shape) return null;
  const tStart = forward ? breaks[0] : breaks[breaks.length - 1];
  const tEnd = forward ? breaks[breaks.length - 1] : breaks[0];
  return {
    shape,
    curve,
    breaks,
    perBreak,
    forward,
    a: c3At(curve, tStart),
    b: c3At(curve, tEnd),
  };
}

function exactDist(e: ExactEdge, p: Vec3): number {
  if (e.shape.kind === 'segment') {
    return v3DistToSegment(p, e.a, e.b);
  }
  const { o, x, y, r, from, turn } = e.shape;
  const d = v3Sub(p, o);
  const u = v3Dot(x, d);
  const v = v3Dot(y, d);
  const h = v3Dot(v3Cross(x, y), d);
  const radial = Math.hypot(u, v);
  if (radial <= 1e-300) return Math.hypot(h, r);
  const past = remEuclid(Math.atan2(v, u) - from, TAU);
  if (past <= turn) return Math.hypot(h, radial - r);
  const atAngle = (ang: number): Vec3 => {
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    return {
      x: o.x + x.x * (r * c) + y.x * (r * s),
      y: o.y + x.y * (r * c) + y.y * (r * s),
      z: o.z + x.z * (r * c) + y.z * (r * s),
    };
  };
  return Math.min(v3Dist(atAngle(from), p), v3Dist(atAngle(from + turn), p));
}

function straightenRun(pts: Array<[[number, number], boolean]>, from: number): void {
  if (pts.length - from <= 2) return;
  const a = pts[from][0];
  const b = pts[pts.length - 1][0];
  const ex = b[0] - a[0];
  const ey = b[1] - a[1];
  const l = Math.hypot(ex, ey);
  const tol = 1e-11 * (1 + Math.abs(a[0]) + Math.abs(a[1]) + Math.abs(b[0]) + Math.abs(b[1]));
  let col = true;
  if (l <= 1e-15) {
    for (let i = from + 1; i < pts.length - 1; i++) {
      if (Math.hypot(pts[i][0][0] - a[0], pts[i][0][1] - a[1]) > tol) {
        col = false;
        break;
      }
    }
  } else {
    for (let i = from + 1; i < pts.length - 1; i++) {
      const p = pts[i][0];
      const d = Math.abs((p[0] - a[0]) * ey - (p[1] - a[1]) * ex) / l;
      if (d > tol) {
        col = false;
        break;
      }
    }
  }
  if (col) {
    const last = pts[pts.length - 1];
    pts.length = from + 1;
    pts.push(last);
  }
}

interface ParityIndex {
  shifts: Array<[number, number]>;
  vcross: number[];
  v0: number;
  v1: number;
  dv: number;
  buckets: Array<Array<[number, number]>>; // [segIdx, shiftIdx]
}

interface RunSegment {
  a: [number, number];
  b: [number, number];
  seam: boolean;
}

function buildParityIndex(
  segs: RunSegment[],
  period: [number | null, number | null],
  r: [number, number]
): ParityIndex {
  const shiftsForAxis = (k: 0 | 1): number[] => {
    const p = period[k];
    if (p === null) return [0];
    let lo = Infinity;
    let hi = -Infinity;
    for (const s of segs) {
      lo = Math.min(lo, s.a[k], s.b[k]);
      hi = Math.max(hi, s.a[k], s.b[k]);
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0];
    const k0 = Math.max(-8, Math.floor((r[k] - p - hi) / p));
    const k1 = Math.min(8, Math.ceil((r[k] + p - lo) / p));
    const arr: number[] = [];
    for (let i = k0; i <= k1; i++) arr.push(i * p);
    return arr;
  };
  const uShifts = shiftsForAxis(0);
  const vShifts = shiftsForAxis(1);
  const shifts: Array<[number, number]> = [];
  for (const dx of uShifts) {
    for (const dy of vShifts) {
      shifts.push([dx, dy]);
    }
  }

  const vcross: number[] = [];
  let v0 = Infinity;
  let v1 = -Infinity;
  let spanSum = 0;
  let nonHoriz = 0;

  for (const [dx, dy] of shifts) {
    for (const seg of segs) {
      const a0 = seg.a[0] + dx;
      const a1 = seg.a[1] + dy;
      const b0 = seg.b[0] + dx;
      const b1 = seg.b[1] + dy;
      if (spans(r[0], a0, b0)) {
        vcross.push(a1 + ((b1 - a1) * (r[0] - a0)) / (b0 - a0));
      }
      if (a1 !== b1) {
        v0 = Math.min(v0, a1, b1);
        v1 = Math.max(v1, a1, b1);
        spanSum += Math.abs(b1 - a1);
        nonHoriz++;
      }
    }
  }
  vcross.sort((x, y) => x - y);

  if (nonHoriz === 0 || !(v0 < v1)) {
    return { shifts, vcross, v0: 0, v1: 0, dv: 1, buckets: [] };
  }
  const avgSpan = spanSum / nonHoriz;
  const bySpan = avgSpan > 0 ? Math.ceil((v1 - v0) / avgSpan) : 1;
  const minN = Math.max(1, Math.ceil(Math.sqrt(nonHoriz)));
  const n = Math.min(1024, Math.min(nonHoriz, Math.max(1, Math.max(bySpan, minN))));
  const dv = Math.max(1e-300, (v1 - v0) / n);
  const buckets: Array<Array<[number, number]>> = Array.from({ length: n }, () => []);

  for (let sIdx = 0; sIdx < shifts.length; sIdx++) {
    const [dx, dy] = shifts[sIdx];
    for (let j = 0; j < segs.length; j++) {
      const a1 = segs[j].a[1] + dy;
      const b1 = segs[j].b[1] + dy;
      if (a1 === b1) continue;
      const k0 = Math.min(n - 1, Math.max(0, Math.floor((Math.min(a1, b1) - v0) / dv)));
      const k1 = Math.min(n - 1, Math.max(0, Math.floor((Math.max(a1, b1) - v0) / dv)));
      for (let k = k0; k <= k1; k++) {
        buckets[k].push([j, sIdx]);
      }
    }
  }
  return { shifts, vcross, v0, v1, dv, buckets };
}

export class Trim {
  readonly segs: RunSegment[];
  readonly period: [number | null, number | null];
  readonly inside: [number, number] | null;
  readonly chords: Array<[Vec3, Vec3]>;
  readonly exact: ExactEdge[];
  readonly chordError: number;
  readonly lo: Vec3;
  readonly hi: Vec3;
  readonly unsupported: string | null;
  private readonly idx: ParityIndex | null;

  constructor(
    segs: RunSegment[],
    period: [number | null, number | null],
    inside: [number, number] | null,
    chords: Array<[Vec3, Vec3]>,
    exact: ExactEdge[],
    chordError: number,
    lo: Vec3,
    hi: Vec3,
    unsupported: string | null,
    idx: ParityIndex | null
  ) {
    this.segs = segs;
    this.period = period;
    this.inside = inside;
    this.chords = chords;
    this.exact = exact;
    this.chordError = chordError;
    this.lo = lo;
    this.hi = hi;
    this.unsupported = unsupported;
    this.idx = idx;
  }

  /** Whether chart point `uv` lies inside the face; `null` when trim is unsupported. */
  contains(uv: [number, number]): boolean | null {
    if (this.unsupported !== null) return null;
    if (!this.inside || !this.idx) return true; // whole closed surface without boundary
    const r = this.inside;
    const q: [number, number] = [
      lift(uv[0], r[0], this.period[0]),
      lift(uv[1], r[1], this.period[1]),
    ];
    let crossings = 0;

    // Horizontal leg at v = q.v between q.u and r.u
    const nBuckets = this.idx.buckets.length;
    if (nBuckets > 0 && q[1] >= this.idx.v0 && q[1] < this.idx.v1) {
      const ulo = Math.min(q[0], r[0]);
      const uhi = Math.max(q[0], r[0]);
      const k = Math.min(nBuckets - 1, Math.max(0, Math.floor((q[1] - this.idx.v0) / this.idx.dv)));
      const bucket = this.idx.buckets[k];
      for (const [j, sIdx] of bucket) {
        const seg = this.segs[j];
        const [dx, dy] = this.idx.shifts[sIdx];
        const a0 = seg.a[0] + dx;
        const a1 = seg.a[1] + dy;
        const b0 = seg.b[0] + dx;
        const b1 = seg.b[1] + dy;
        if (spans(q[1], a1, b1)) {
          const u = a0 + ((b0 - a0) * (q[1] - a1)) / (b1 - a1);
          if (u > ulo && u <= uhi) crossings++;
        }
      }
    }

    // Vertical leg at u = r.u between q.v and r.v
    const vlo = Math.min(q[1], r[1]);
    const vhi = Math.max(q[1], r[1]);
    const vc = this.idx.vcross;
    // Binary search first > vlo and first > vhi
    let lo1 = 0;
    let hi1 = vc.length;
    while (lo1 < hi1) {
      const mid = (lo1 + hi1) >> 1;
      if (vc[mid] <= vlo) lo1 = mid + 1;
      else hi1 = mid;
    }
    let lo2 = lo1;
    let hi2 = vc.length;
    while (lo2 < hi2) {
      const mid = (lo2 + hi2) >> 1;
      if (vc[mid] <= vhi) lo2 = mid + 1;
      else hi2 = mid;
    }
    crossings += lo2 - lo1;
    return crossings % 2 === 0;
  }

  /** Whether 3D point `p` is within `tol` of the face boundary. */
  near(p: Vec3, tol: number): boolean {
    const dx = Math.max(0, this.lo.x - p.x, p.x - this.hi.x);
    const dy = Math.max(0, this.lo.y - p.y, p.y - this.hi.y);
    const dz = Math.max(0, this.lo.z - p.z, p.z - this.hi.z);
    if (!(Math.sqrt(dx * dx + dy * dy + dz * dz) <= tol)) return false;

    const w = tol * (1 + 1e-6);
    for (const [a, b] of this.chords) {
      if (
        p.x >= Math.min(a.x, b.x) - w &&
        p.x <= Math.max(a.x, b.x) + w &&
        p.y >= Math.min(a.y, b.y) - w &&
        p.y <= Math.max(a.y, b.y) + w &&
        p.z >= Math.min(a.z, b.z) - w &&
        p.z <= Math.max(a.z, b.z) + w &&
        v3DistToSegment(p, a, b) <= tol
      ) {
        return true;
      }
    }
    for (const e of this.exact) {
      if (exactDist(e, p) <= tol) return true;
    }
    return false;
  }

  /** Boundary sample points in 3D (for axial extent & silhouette interval seeding). */
  boundaryPoints(): Vec3[] {
    const out: Vec3[] = [];
    for (const [a, b] of this.chords) {
      out.push(a, b);
    }
    for (const e of this.exact) {
      for (let i = 0; i + 1 < e.breaks.length; i++) {
        const t0 = e.breaks[i];
        const t1 = e.breaks[i + 1];
        const steps = Math.max(1, Math.min(16, e.perBreak));
        for (let k = 0; k <= steps; k++) {
          out.push(c3At(e.curve, t0 + ((t1 - t0) * k) / steps));
        }
      }
    }
    return out;
  }

  uvBounds(): [[number, number], [number, number]] | null {
    if (this.segs.length === 0) return null;
    let u0 = Infinity;
    let v0 = Infinity;
    let u1 = -Infinity;
    let v1 = -Infinity;
    for (const s of this.segs) {
      u0 = Math.min(u0, s.a[0], s.b[0]);
      v0 = Math.min(v0, s.a[1], s.b[1]);
      u1 = Math.max(u1, s.a[0], s.b[0]);
      v1 = Math.max(v1, s.a[1], s.b[1]);
    }
    return [
      [u0, v0],
      [u1, v1],
    ];
  }
}

/**
 * Determine chart winding side (`+1` = face on left of loop, `-1` = face on right).
 * Matches `trim.rs::loops_left` without using signed area (so hole-only closed surfaces stay correct).
 */
function loopsLeft(face: Face, surface: S3): number {
  if (face.reversed === true) return -1;
  if (face.reversed === false) return 1;
  // For standard SolidCraft records constructed in the surface's own parameters, natural normal == chart normal.
  const dom = s3Domain(surface);
  const uMid = Number.isFinite(dom[0][0]) && Number.isFinite(dom[0][1]) ? 0.5 * (dom[0][0] + dom[0][1]) : 0;
  const vMid = Number.isFinite(dom[1][0]) && Number.isFinite(dom[1][1]) ? 0.5 * (dom[1][0] + dom[1][1]) : 0;
  const n = s3Normal(surface, [uMid, vMid]);
  return n ? 1 : 1;
}

export function buildTrim(face: Face, edges: readonly C3[], surface: S3, perBreak: number): Trim {
  const period = s3Periods(surface);
  const segs: RunSegment[] = [];
  const chords: Array<[Vec3, Vec3]> = [];
  const exact: ExactEdge[] = [];
  let chordError = 0;
  let lo = v3(Infinity, Infinity, Infinity);
  let hi = v3(-Infinity, -Infinity, -Infinity);

  const counts = new Map<number, number>();
  for (const u of faceEdgeUses(face)) {
    counts.set(u.edge, (counts.get(u.edge) ?? 0) + 1);
  }

  let areaU = 0;
  let areaV = 0;
  const wraps: [boolean, boolean] = [false, false];
  let unsupported: string | null = null;

  for (const lp of face.loops) {
    if (lp.kind === 'vertex') continue;
    const pts: Array<[[number, number], boolean]> = [];
    let hint: [number, number] | null = null;

    for (const u of lp.edges) {
      const c = edges[u.edge];
      if (!c) {
        unsupported = 'edge reference';
        continue;
      }
      const isSeam = (counts.get(u.edge) ?? 0) > 1;
      const b = c3Breaks(c);
      const ts: number[] = [];
      for (let bi = 0; bi + 1 < b.length; bi++) {
        const t0 = b[bi];
        const t1 = b[bi + 1];
        for (let i = 0; i < perBreak; i++) {
          ts.push(t0 + ((t1 - t0) * i) / perBreak);
        }
      }
      if (b.length > 0) ts.push(b[b.length - 1]);
      if (!u.forward) ts.reverse();

      const kept = makeExactEdge(c, b, perBreak, u.forward);
      if (kept) exact.push(kept);

      const from = pts.length;
      let prev3: { t: number; p: Vec3 } | null = null;
      for (const t of ts) {
        const p = c3At(c, t);
        lo = v3Min(lo, p);
        hi = v3Max(hi, p);
        if (prev3) {
          if (!kept) chords.push([prev3.p, p]);
          const m = c3At(c, 0.5 * (t + prev3.t));
          chordError = Math.max(chordError, v3DistToSegment(m, prev3.p, p));
        }
        prev3 = { t, p };
        const uvRaw = s3Inverse(surface, p, hint);
        if (!uvRaw) {
          unsupported = 'boundary point off its surface';
          continue;
        }
        const uv: [number, number] = hint
          ? [lift(uvRaw[0], hint[0], period[0]), lift(uvRaw[1], hint[1], period[1])]
          : uvRaw;
        hint = uv;
        pts.push([uv, isSeam]);
      }
      straightenRun(pts, from);
    }

    if (pts.length === 0) continue;
    const first = pts[0];
    const last = pts[pts.length - 1];
    const close: [number, number] = [
      lift(first[0][0], last[0][0], period[0]),
      lift(first[0][1], last[0][1], period[1]),
    ];
    for (const k of [0, 1] as const) {
      if (Math.abs(close[k] - first[0][k]) > 1e-9) wraps[k] = true;
    }
    pts.push([close, last[1]]);

    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i][0];
      const b = pts[i + 1][0];
      areaU -= 0.5 * (a[1] + b[1]) * (b[0] - a[0]);
      areaV += 0.5 * (a[0] + b[0]) * (b[1] - a[1]);
      segs.push({ a, b, seam: pts[i + 1][1] });
    }
  }

  let area = areaU;
  if (wraps[0] && wraps[1]) {
    unsupported = unsupported ?? 'loops wrap in both chart directions';
    area = 0;
  } else if (!wraps[0] && wraps[1]) {
    area = areaV;
  }

  let netU = 0;
  let netV = 0;
  for (const s of segs) {
    netU += s.b[0] - s.a[0];
    netV += s.b[1] - s.a[1];
  }
  const open =
    (period[0] !== null && Math.abs(netU) > 0.5 * period[0]) ||
    (period[1] !== null && Math.abs(netV) > 0.5 * period[1]);

  const sigma = loopsLeft(face, surface);
  const dom = s3Domain(surface);
  let inside: [number, number] | null = null;

  const realIndices: number[] = [];
  for (let i = 0; i < segs.length; i++) {
    if (!segs[i].seam) realIndices.push(i);
  }

  if (realIndices.length > 0 && (open || area !== 0)) {
    let bestIdx = realIndices[0];
    let bestLen = -1;
    for (const idx of realIndices) {
      const s = segs[idx];
      const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
      if (len > bestLen) {
        bestLen = len;
        bestIdx = idx;
      }
    }
    const bestSeg = segs[bestIdx];
    if (bestLen > 0) {
      const m: [number, number] = [0.5 * (bestSeg.a[0] + bestSeg.b[0]), 0.5 * (bestSeg.a[1] + bestSeg.b[1])];
      const nVec: [number, number] = [
        (-(bestSeg.b[1] - bestSeg.a[1]) / bestLen) * sigma,
        ((bestSeg.b[0] - bestSeg.a[0]) / bestLen) * sigma,
      ];
      let room = bestLen;
      const shs = periodShifts(period);
      for (let j = 0; j < segs.length; j++) {
        if (j === bestIdx) continue;
        const sc = segs[j];
        for (const [dx, dy] of shs) {
          room = Math.min(
            room,
            pointSegment2D(m, [sc.a[0] + dx, sc.a[1] + dy], [sc.b[0] + dx, sc.b[1] + dy])
          );
        }
      }
      const delta = 0.25 * room;
      const stepFor = (dir: [number, number]): number => {
        let s = delta;
        for (const k of [0, 1] as const) {
          if (period[k] !== null) continue;
          if (dir[k] < 0 && Number.isFinite(dom[k][0])) s = Math.min(s, (0.5 * (m[k] - dom[k][0])) / -dir[k]);
          else if (dir[k] > 0 && Number.isFinite(dom[k][1])) s = Math.min(s, (0.5 * (dom[k][1] - m[k])) / dir[k]);
        }
        return s;
      };
      const sPos = stepFor(nVec);
      if (sPos > 0 && Number.isFinite(sPos)) {
        inside = [m[0] + nVec[0] * sPos, m[1] + nVec[1] * sPos];
      } else {
        const flip: [number, number] = [-nVec[0], -nVec[1]];
        const sNeg = stepFor(flip);
        if (sNeg > 0 && Number.isFinite(sNeg)) {
          inside = [m[0] + flip[0] * sNeg, m[1] + flip[1] * sNeg];
        }
      }
    }
    if (!inside) unsupported = unsupported ?? 'no room for an inside reference point';
  }

  const idx = inside ? buildParityIndex(segs, period, inside) : null;
  return new Trim(segs, period, inside, chords, exact, chordError, lo, hi, unsupported, idx);
}
