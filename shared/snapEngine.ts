import type { V2, SnapKind } from './sectionCore.ts';

export type SnapSymbol = 'square' | 'triangle' | 'circle' | 'diamond' | 'cross' | 'axis' | 'dot' | 'plus';

export function snapSymbolForKind(kind: SnapKind): SnapSymbol {
  switch (kind) {
    case 'ENDPOINT':
      return 'square';
    case 'MIDPOINT':
    case 'M2P':
      return 'triangle';
    case 'CENTER':
    case 'SLOT_CENTER':
      return 'circle';
    case 'QUADRANT':
    case 'EXTREME_XY':
      return 'diamond';
    case 'INTERSECTION_REAL':
    case 'INTERSECTION_APPARENT':
      return 'cross';
    case 'AXIS':
      return 'axis';
    case 'ON_CURVE':
      return 'dot';
    case 'FREE':
    case 'PLANE':
    default:
      return 'plus';
  }
}

export function snapLabelIt(kind: SnapKind): string {
  switch (kind) {
    case 'ENDPOINT':
      return 'Estremo / Vertice';
    case 'MIDPOINT':
      return 'Punto medio';
    case 'M2P':
      return 'Medio fra due punti';
    case 'CENTER':
      return 'Centro';
    case 'QUADRANT':
      return 'Quadrante / Polo';
    case 'EXTREME_XY':
      return 'Estremo X/Y';
    case 'INTERSECTION_REAL':
      return 'Intersezione reale';
    case 'INTERSECTION_APPARENT':
      return 'Intersezione apparente';
    case 'AXIS':
      return 'Asse';
    case 'SLOT_CENTER':
      return 'Centro asola';
    case 'ON_CURVE':
      return 'Punto su curva';
    case 'FREE':
      return 'Punto libero';
    case 'PLANE':
      return 'Piano';
  }
}

export interface SnapFilterState {
  enabled: boolean;
  endpoint: boolean;
  midpoint: boolean;
  center: boolean;
  quadrant: boolean;
  intersection: boolean;
  axis: boolean;
  slot: boolean;
  onCurve: boolean;
  hidden: boolean;
  free: boolean;
}

export const DEFAULT_SNAP_FILTERS: SnapFilterState = {
  enabled: true,
  endpoint: true,
  midpoint: true,
  center: true,
  quadrant: true,
  intersection: true,
  axis: true,
  slot: true,
  onCurve: false,
  hidden: false,
  free: true,
};

export interface SnapViewTransform {
  /** Pixels per view-local mm (includes sheet/viewport zoom & scale). */
  scalePxPerMm: number;
  /** Screen X (CSS px) of view-local origin (0, 0). */
  originPxX: number;
  /** Screen Y (CSS px) of view-local origin (0, 0). */
  originPxY: number;
  /** Graphic rotation in radians (0 normally). */
  rotationRad?: number;
}

/** View local (mm, +Y up) -> Screen (CSS px, +Y down — single Y flip here). */
export function viewToScreen(p: V2, t: SnapViewTransform): V2 {
  const rot = t.rotationRad ?? 0;
  let x = p[0];
  let y = p[1];
  if (rot !== 0) {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const nx = x * c - y * s;
    const ny = x * s + y * c;
    x = nx;
    y = ny;
  }
  return [t.originPxX + x * t.scalePxPerMm, t.originPxY - y * t.scalePxPerMm];
}

/** Screen (CSS px, +Y down) -> View local (mm, +Y up — exact inverse with single Y flip). */
export function screenToView(px: V2, t: SnapViewTransform): V2 {
  const invS = t.scalePxPerMm > 1e-9 ? 1 / t.scalePxPerMm : 1;
  let x = (px[0] - t.originPxX) * invS;
  let y = -(px[1] - t.originPxY) * invS;
  const rot = t.rotationRad ?? 0;
  if (rot !== 0) {
    const c = Math.cos(-rot);
    const s = Math.sin(-rot);
    const nx = x * c - y * s;
    const ny = x * s + y * c;
    x = nx;
    y = ny;
  }
  return [x, y];
}

export interface SnapPrimitiveInput {
  id: string;
  visibility: 'VISIBLE' | 'HIDDEN';
  kind?: string;
  points: V2[];
  isDraftingAxis?: boolean;
  primitive?:
    | { type: 'line'; a?: V2; b?: V2 }
    | { type: 'circle'; center: V2; radius: number }
    | { type: 'arc'; center: V2; radius: number; start?: number; end?: number; sweep?: number }
    | { type: 'ellipse'; center: V2; rx: number; ry: number; rotation?: number; start?: number; sweep?: number }
    | { type: 'spline'; control?: V2[] };
  /** Explicitly exclude annotations/dimensions/hatch/titleblock/draft traces. */
  isAnnotation?: boolean;
}

export interface SnapCandidate {
  id: string;
  kind: SnapKind;
  xy: V2;
  sources: string[];
  hidden: boolean;
  label: string;
  parameter?: number;
  highlightSegment?: [V2, V2];
}

interface Segment2D {
  id: string;
  a: V2;
  b: V2;
  hidden: boolean;
  isAxis: boolean;
}

interface Circle2D {
  id: string;
  center: V2;
  radius: number;
  start?: number;
  sweep?: number;
  hidden: boolean;
}

export interface ViewSnapIndex {
  viewId: string;
  points: SnapCandidate[];
  segments: Segment2D[];
  circles: Circle2D[];
  gridCellSizeMm: number;
  grid: Map<string, number[]>;
  bounds: [number, number, number, number]; // minX, minY, maxX, maxY
}

function normAngle0to2Pi(a: number): number {
  const twoPi = Math.PI * 2;
  let r = a % twoPi;
  if (r < 0) r += twoPi;
  return r;
}

function isAngleInArc(theta: number, start?: number, sweep?: number): boolean {
  if (start === undefined || sweep === undefined || Math.abs(sweep) >= Math.PI * 2 - 1e-4) {
    return true;
  }
  const eps = 1e-4;
  if (sweep >= 0) {
    const rel = normAngle0to2Pi(theta - start);
    return rel <= sweep + eps || rel >= Math.PI * 2 - eps;
  }
  const rel = normAngle0to2Pi(start - theta);
  return rel <= -sweep + eps || rel >= Math.PI * 2 - eps;
}

/** True arc-length midpoint of a polyline (NOT sample index median!). */
export function polylineArcLengthMidpoint(pts: V2[]): V2 | null {
  if (pts.length < 2) return null;
  let total = 0;
  const segLens: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    segLens.push(d);
    total += d;
  }
  if (total <= 1e-9) return [pts[0][0], pts[0][1]];
  const target = total * 0.5;
  let acc = 0;
  for (let i = 0; i < segLens.length; i++) {
    if (acc + segLens[i] >= target) {
      const t = segLens[i] > 1e-12 ? (target - acc) / segLens[i] : 0;
      return [
        pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t,
        pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t,
      ];
    }
    acc += segLens[i];
  }
  return [pts[pts.length - 1][0], pts[pts.length - 1][1]];
}

function segmentIntersection(a: V2, b: V2, c: V2, d: V2, eps = 1e-7): V2 | null {
  const dx1 = b[0] - a[0];
  const dy1 = b[1] - a[1];
  const dx2 = d[0] - c[0];
  const dy2 = d[1] - c[1];
  const denom = dx1 * dy2 - dy1 * dx2;
  if (Math.abs(denom) <= eps) return null;
  const t = ((c[0] - a[0]) * dy2 - (c[1] - a[1]) * dx2) / denom;
  const u = ((c[0] - a[0]) * dy1 - (c[1] - a[1]) * dx1) / denom;
  if (t < -1e-5 || t > 1 + 1e-5 || u < -1e-5 || u > 1 + 1e-5) return null;
  return [a[0] + t * dx1, a[1] + t * dy1];
}

function lineCircleIntersections(a: V2, b: V2, center: V2, radius: number, start?: number, sweep?: number): V2[] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) return [];
  const fx = a[0] - center[0];
  const fy = a[1] - center[1];
  const B = 2 * (fx * dx + fy * dy);
  const C = fx * fx + fy * fy - radius * radius;
  const disc = B * B - 4 * lenSq * C;
  if (disc < -1e-7) return [];
  const sqrtD = Math.sqrt(Math.max(0, disc));
  const out: V2[] = [];
  for (const sign of [-1, 1]) {
    const t = (-B + sign * sqrtD) / (2 * lenSq);
    if (t < -1e-5 || t > 1 + 1e-5) continue;
    const p: V2 = [a[0] + t * dx, a[1] + t * dy];
    const ang = Math.atan2(p[1] - center[1], p[0] - center[0]);
    if (isAngleInArc(ang, start, sweep)) {
      if (out.length === 0 || Math.hypot(p[0] - out[0][0], p[1] - out[0][1]) > 1e-4) {
        out.push(p);
      }
    }
  }
  return out;
}

function circleCircleIntersections(c1: Circle2D, c2: Circle2D): V2[] {
  const dx = c2.center[0] - c1.center[0];
  const dy = c2.center[1] - c1.center[1];
  const d = Math.hypot(dx, dy);
  if (d <= 1e-6 || d > c1.radius + c2.radius + 1e-5 || d < Math.abs(c1.radius - c2.radius) - 1e-5) {
    return [];
  }
  const a = (c1.radius * c1.radius - c2.radius * c2.radius + d * d) / (2 * d);
  const hSq = c1.radius * c1.radius - a * a;
  const h = Math.sqrt(Math.max(0, hSq));
  const xm = c1.center[0] + (a * dx) / d;
  const ym = c1.center[1] + (a * dy) / d;
  const rx = (-dy * h) / d;
  const ry = (dx * h) / d;
  const pts: V2[] = h <= 1e-6 ? [[xm, ym]] : [[xm + rx, ym + ry], [xm - rx, ym - ry]];
  return pts.filter((p) => {
    const a1 = Math.atan2(p[1] - c1.center[1], p[0] - c1.center[0]);
    const a2 = Math.atan2(p[1] - c2.center[1], p[0] - c2.center[0]);
    return isAngleInArc(a1, c1.start, c1.sweep) && isAngleInArc(a2, c2.start, c2.sweep);
  });
}

function closestPointOnSegment(p: V2, a: V2, b: V2): { xy: V2; t: number; dist: number } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) {
    return { xy: [a[0], a[1]], t: 0, dist: Math.hypot(p[0] - a[0], p[1] - a[1]) };
  }
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
  const xy: V2 = [a[0] + t * dx, a[1] + t * dy];
  return { xy, t, dist: Math.hypot(p[0] - xy[0], p[1] - xy[1]) };
}

/**
 * Builds a reusable per-view geometric snap index BEFORE SVG stylization.
 * Precomputes endpoints, arc-length midpoints, analytic centers, quadrant poles (filtered by arc domain),
 * axes, and slot centers; stores segments in a spatial grid for fast near-cursor intersection queries.
 */
export function buildViewSnapIndex(
  viewId: string,
  items: SnapPrimitiveInput[]
): ViewSnapIndex {
  const points: SnapCandidate[] = [];
  const segments: Segment2D[] = [];
  const circles: Circle2D[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const includePt = (p: V2) => {
    if (p[0] < minX) minX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] > maxY) maxY = p[1];
  };

  for (const item of items) {
    if (item.isAnnotation) continue;
    const hidden = item.visibility === 'HIDDEN';
    const isAxis = Boolean(item.isDraftingAxis);
    const prim = item.primitive;

    for (const p of item.points) includePt(p);

    if (isAxis) {
      if (item.points.length >= 2) {
        const a = item.points[0];
        const b = item.points[item.points.length - 1];
        segments.push({ id: item.id, a, b, hidden: false, isAxis: true });
      }
      continue;
    }

    if (prim?.type === 'circle') {
      const { center, radius } = prim;
      includePt([center[0] - radius, center[1] - radius]);
      includePt([center[0] + radius, center[1] + radius]);
      circles.push({ id: item.id, center, radius, hidden });
      points.push({
        id: `${item.id}:center`,
        kind: 'CENTER',
        xy: center,
        sources: [item.id],
        hidden,
        label: `Centro (Ø${(radius * 2).toFixed(1)} mm)`,
      });
      // 4 cardinal quadrants
      for (const [ang, tag] of [[0, '0°'], [Math.PI / 2, '90°'], [Math.PI, '180°'], [Math.PI * 1.5, '270°']] as const) {
        points.push({
          id: `${item.id}:q_${tag}`,
          kind: 'QUADRANT',
          xy: [center[0] + radius * Math.cos(ang), center[1] + radius * Math.sin(ang)],
          sources: [item.id],
          hidden,
          label: `Quadrante ${tag}`,
          parameter: ang,
        });
      }
      continue;
    }

    if (prim?.type === 'arc') {
      const { center, radius } = prim;
      let start = prim.start;
      let sweep = prim.sweep;
      if ((start === undefined || sweep === undefined) && item.points.length >= 2) {
        start = normAngle0to2Pi(Math.atan2(item.points[0][1] - center[1], item.points[0][0] - center[0]));
        const endA = normAngle0to2Pi(Math.atan2(item.points[item.points.length - 1][1] - center[1], item.points[item.points.length - 1][0] - center[0]));
        let sw = normAngle0to2Pi(endA - start);
        if (item.points.length >= 3) {
          const midPt = item.points[Math.floor(item.points.length / 2)];
          const midAng = normAngle0to2Pi(Math.atan2(midPt[1] - center[1], midPt[0] - center[0]));
          if (!isAngleInArc(midAng, start, sw)) sw = sw - Math.PI * 2;
        }
        sweep = sw;
      }
      circles.push({ id: item.id, center, radius, start, sweep, hidden });
      points.push({
        id: `${item.id}:center`,
        kind: 'CENTER',
        xy: center,
        sources: [item.id],
        hidden,
        label: `Centro arco (R${radius.toFixed(1)} mm)`,
      });
      if (start !== undefined && sweep !== undefined) {
        const p0: V2 = [center[0] + radius * Math.cos(start), center[1] + radius * Math.sin(start)];
        const p1: V2 = [center[0] + radius * Math.cos(start + sweep), center[1] + radius * Math.sin(start + sweep)];
        const pMid: V2 = [center[0] + radius * Math.cos(start + sweep * 0.5), center[1] + radius * Math.sin(start + sweep * 0.5)];
        points.push(
          { id: `${item.id}:e0`, kind: 'ENDPOINT', xy: p0, sources: [item.id], hidden, label: 'Estremo arco' },
          { id: `${item.id}:e1`, kind: 'ENDPOINT', xy: p1, sources: [item.id], hidden, label: 'Estremo arco' },
          { id: `${item.id}:mid`, kind: 'MIDPOINT', xy: pMid, sources: [item.id], hidden, label: 'Punto medio arco', parameter: 0.5 }
        );
        // Filter quadrants strictly by arc parameter domain!
        for (const [ang, tag] of [[0, '0°'], [Math.PI / 2, '90°'], [Math.PI, '180°'], [Math.PI * 1.5, '270°']] as const) {
          if (isAngleInArc(ang, start, sweep)) {
            points.push({
              id: `${item.id}:q_${tag}`,
              kind: 'QUADRANT',
              xy: [center[0] + radius * Math.cos(ang), center[1] + radius * Math.sin(ang)],
              sources: [item.id],
              hidden,
              label: `Quadrante ${tag}`,
              parameter: ang,
            });
          }
        }
      }
      continue;
    }

    if (prim?.type === 'ellipse') {
      const { center, rx, ry, rotation = 0, start = 0, sweep = Math.PI * 2 } = prim;
      const cosR = Math.cos(rotation);
      const sinR = Math.sin(rotation);
      const evalEll = (t: number): V2 => [
        center[0] + rx * Math.cos(t) * cosR - ry * Math.sin(t) * sinR,
        center[1] + rx * Math.cos(t) * sinR + ry * Math.sin(t) * cosR,
      ];
      points.push({
        id: `${item.id}:center`,
        kind: 'CENTER',
        xy: center,
        sources: [item.id],
        hidden,
        label: 'Centro ellisse',
      });
      // Analytic poles on major/minor axes, filtered by arc domain
      for (const [ang, tag] of [[0, 'polo +a'], [Math.PI / 2, 'polo +b'], [Math.PI, 'polo -a'], [Math.PI * 1.5, 'polo -b']] as const) {
        if (isAngleInArc(ang, start, sweep)) {
          points.push({
            id: `${item.id}:pole_${tag}`,
            kind: 'QUADRANT',
            xy: evalEll(ang),
            sources: [item.id],
            hidden,
            label: `Polo ellisse (${tag})`,
            parameter: ang,
          });
        }
      }
      // Separate view-space X/Y extremes of the rotated ellipse:
      // dx/dt = 0 => tan(t) = -(ry/rx) tan(rot);  dy/dt = 0 => tan(t) = (ry/rx) cot(rot)
      const tx = Math.atan2(-ry * sinR, rx * cosR);
      const ty = Math.atan2(ry * cosR, rx * sinR);
      for (const [ang, tag] of [[tx, 'X'], [tx + Math.PI, 'X'], [ty, 'Y'], [ty + Math.PI, 'Y']] as const) {
        const na = normAngle0to2Pi(ang);
        if (isAngleInArc(na, start, sweep)) {
          points.push({
            id: `${item.id}:ext_${tag}_${na.toFixed(2)}`,
            kind: 'EXTREME_XY',
            xy: evalEll(na),
            sources: [item.id],
            hidden,
            label: `Estremo ${tag} ellisse`,
            parameter: na,
          });
        }
      }
      // Store polyline segments for approximate intersections/on-curve
      for (let i = 1; i < item.points.length; i++) {
        segments.push({ id: item.id, a: item.points[i - 1], b: item.points[i], hidden, isAxis: false });
      }
      if (Math.abs(sweep) < Math.PI * 2 - 1e-4 && item.points.length >= 2) {
        const mid = polylineArcLengthMidpoint(item.points);
        points.push(
          { id: `${item.id}:e0`, kind: 'ENDPOINT', xy: item.points[0], sources: [item.id], hidden, label: 'Estremo curva' },
          { id: `${item.id}:e1`, kind: 'ENDPOINT', xy: item.points[item.points.length - 1], sources: [item.id], hidden, label: 'Estremo curva' }
        );
        if (mid) {
          points.push({ id: `${item.id}:mid`, kind: 'MIDPOINT', xy: mid, sources: [item.id], hidden, label: 'Punto medio curva' });
        }
      }
      continue;
    }

    // Line / polyline / spline
    if (item.points.length < 2) continue;
    const p0 = item.points[0];
    const p1 = item.points[item.points.length - 1];
    const closed = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) <= 1e-4;
    if (!closed) {
      const segHighlight: [V2, V2] | undefined = item.points.length === 2 ? [p0, p1] : undefined;
      points.push(
        { id: `${item.id}:e0`, kind: 'ENDPOINT', xy: p0, sources: [item.id], hidden, label: 'Estremo / Vertice' },
        { id: `${item.id}:e1`, kind: 'ENDPOINT', xy: p1, sources: [item.id], hidden, label: 'Estremo / Vertice' }
      );
      const mid = item.points.length === 2
        ? ([(p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5] as V2)
        : polylineArcLengthMidpoint(item.points);
      if (mid) {
        points.push({
          id: `${item.id}:mid`,
          kind: 'MIDPOINT',
          xy: mid,
          sources: [item.id],
          hidden,
          label: item.points.length === 2 ? 'Punto medio dello spigolo' : 'Punto medio curva',
          highlightSegment: segHighlight,
        });
      }
    }
    for (let i = 1; i < item.points.length; i++) {
      segments.push({ id: item.id, a: item.points[i - 1], b: item.points[i], hidden, isAxis: false });
    }
  }

  // Detect slot centers from pairs of equal-radius half-arcs facing opposite directions
  const arcs = circles.filter((c) => c.sweep !== undefined && Math.abs(Math.abs(c.sweep) - Math.PI) < 0.25);
  const usedArc = new Set<number>();
  for (let i = 0; i < arcs.length; i++) {
    if (usedArc.has(i)) continue;
    for (let j = i + 1; j < arcs.length; j++) {
      if (usedArc.has(j)) continue;
      const a = arcs[i];
      const b = arcs[j];
      if (Math.abs(a.radius - b.radius) > Math.max(0.15, a.radius * 0.05)) continue;
      const dist = Math.hypot(b.center[0] - a.center[0], b.center[1] - a.center[1]);
      if (dist < Math.max(1, a.radius * 0.5)) continue;
      points.push({
        id: `slot_center:${a.id}:${b.id}`,
        kind: 'SLOT_CENTER',
        xy: [(a.center[0] + b.center[0]) * 0.5, (a.center[1] + b.center[1]) * 0.5],
        sources: [a.id, b.id],
        hidden: a.hidden && b.hidden,
        label: 'Centro asola',
      });
      usedArc.add(i);
      usedArc.add(j);
      break;
    }
  }

  if (!Number.isFinite(minX)) {
    minX = -50; minY = -50; maxX = 50; maxY = 50;
  }
  const span = Math.max(10, Math.hypot(maxX - minX, maxY - minY));
  const gridCellSizeMm = Math.max(4, span / 16);
  const grid = new Map<string, number[]>();
  const addToCell = (gx: number, gy: number, idx: number) => {
    const key = `${gx},${gy}`;
    let arr = grid.get(key);
    if (!arr) { arr = []; grid.set(key, arr); }
    arr.push(idx);
  };
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    const x0 = Math.floor(Math.min(s.a[0], s.b[0]) / gridCellSizeMm);
    const x1 = Math.floor(Math.max(s.a[0], s.b[0]) / gridCellSizeMm);
    const y0 = Math.floor(Math.min(s.a[1], s.b[1]) / gridCellSizeMm);
    const y1 = Math.floor(Math.max(s.a[1], s.b[1]) / gridCellSizeMm);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gy = y0; gy <= y1; gy++) {
        addToCell(gx, gy, i);
      }
    }
  }

  return {
    viewId,
    points,
    segments,
    circles,
    gridCellSizeMm,
    grid,
    bounds: [minX, minY, maxX, maxY],
  };
}

const SNAP_PRIORITY: Record<SnapKind, number> = {
  CENTER: 0,
  SLOT_CENTER: 0,
  INTERSECTION_REAL: 1,
  INTERSECTION_APPARENT: 1,
  ENDPOINT: 2,
  MIDPOINT: 3,
  M2P: 3,
  QUADRANT: 4,
  EXTREME_XY: 4,
  AXIS: 5,
  ON_CURVE: 6,
  PLANE: 7,
  FREE: 8,
};

export function isKindEnabled(kind: SnapKind, f: SnapFilterState): boolean {
  if (!f.enabled) return kind === 'FREE';
  switch (kind) {
    case 'ENDPOINT': return f.endpoint;
    case 'MIDPOINT': return f.midpoint;
    case 'M2P': return true;
    case 'CENTER': return f.center;
    case 'SLOT_CENTER': return f.slot;
    case 'QUADRANT':
    case 'EXTREME_XY': return f.quadrant;
    case 'INTERSECTION_REAL':
    case 'INTERSECTION_APPARENT': return f.intersection;
    case 'AXIS': return f.axis;
    case 'ON_CURVE': return f.onCurve;
    case 'FREE': return f.free;
    case 'PLANE': return true;
  }
}

export interface SnapQueryResult {
  active: SnapCandidate | null;
  candidates: SnapCandidate[];
  activeIndex: number;
}

/**
 * Evaluates snap candidates near cursorScreen (CSS px) with hysteresis:
 *   - enter threshold: 9px mouse / 14px touch
 *   - exit threshold: 1.3x enter threshold when `previousActiveId` matches
 *   - TAB/Shift+TAB cycling via `cycleIndex`
 */
export function querySnapCandidates(opts: {
  index: ViewSnapIndex;
  cursorScreen: V2;
  transform: SnapViewTransform;
  filters: SnapFilterState;
  isTouch?: boolean;
  previousActiveId?: string | null;
  cycleIndex?: number;
  forceFree?: boolean;
}): SnapQueryResult {
  const { index, cursorScreen, transform, filters, isTouch = false, previousActiveId = null, cycleIndex = 0, forceFree = false } = opts;
  const cursorView = screenToView(cursorScreen, transform);

  if (forceFree || !filters.enabled) {
    const free: SnapCandidate = {
      id: 'free_cursor',
      kind: 'FREE',
      xy: cursorView,
      sources: [],
      hidden: false,
      label: 'Punto libero',
    };
    return { active: free, candidates: [free], activeIndex: 0 };
  }

  const enterPx = isTouch ? 14 : 9;
  const exitPx = enterPx * 1.3;
  const searchMm = (exitPx / Math.max(1e-6, transform.scalePxPerMm)) * 1.15;

  const hits: Array<{ cand: SnapCandidate; distPx: number }> = [];
  const pushIfNear = (cand: SnapCandidate) => {
    if (cand.hidden && !filters.hidden) return;
    if (!isKindEnabled(cand.kind, filters)) return;
    const sp = viewToScreen(cand.xy, transform);
    const distPx = Math.hypot(sp[0] - cursorScreen[0], sp[1] - cursorScreen[1]);
    const thresh = previousActiveId && cand.id === previousActiveId ? exitPx : enterPx;
    if (distPx <= thresh) {
      hits.push({ cand, distPx });
    }
  };

  // 1) Precomputed notable points
  for (const pt of index.points) {
    pushIfNear(pt);
  }

  // 2) Spatial-indexed segments near cursor for intersections, axes, on-curve
  const gx0 = Math.floor((cursorView[0] - searchMm) / index.gridCellSizeMm);
  const gx1 = Math.floor((cursorView[0] + searchMm) / index.gridCellSizeMm);
  const gy0 = Math.floor((cursorView[1] - searchMm) / index.gridCellSizeMm);
  const gy1 = Math.floor((cursorView[1] + searchMm) / index.gridCellSizeMm);
  const nearSegIds = new Set<number>();
  for (let gx = gx0; gx <= gx1; gx++) {
    for (let gy = gy0; gy <= gy1; gy++) {
      const list = index.grid.get(`${gx},${gy}`);
      if (list) for (const idx of list) nearSegIds.add(idx);
    }
  }
  const nearSegs = Array.from(nearSegIds).slice(0, 64).map((idx) => index.segments[idx]);

  // Apparent intersections among nearby segments
  if (filters.intersection) {
    for (let i = 0; i < nearSegs.length; i++) {
      const s1 = nearSegs[i];
      if (s1.hidden && !filters.hidden) continue;
      for (let j = i + 1; j < nearSegs.length; j++) {
        const s2 = nearSegs[j];
        if (s2.id === s1.id) continue;
        if (s2.hidden && !filters.hidden) continue;
        const inter = segmentIntersection(s1.a, s1.b, s2.a, s2.b);
        if (inter) {
          pushIfNear({
            id: `inter:${s1.id}:${s2.id}:${inter[0].toFixed(2)},${inter[1].toFixed(2)}`,
            kind: s1.isAxis && s2.isAxis ? 'INTERSECTION_REAL' : 'INTERSECTION_APPARENT',
            xy: inter,
            sources: [s1.id, s2.id],
            hidden: false,
            label: s1.isAxis && s2.isAxis ? 'Intersezione assi' : 'Intersezione apparente',
          });
        }
      }
    }
    // Line-circle intersections near cursor
    for (const c of index.circles) {
      if (c.hidden && !filters.hidden) continue;
      for (const s of nearSegs) {
        if (s.id === c.id) continue;
        if (s.hidden && !filters.hidden) continue;
        for (const p of lineCircleIntersections(s.a, s.b, c.center, c.radius, c.start, c.sweep)) {
          pushIfNear({
            id: `inter_lc:${s.id}:${c.id}:${p[0].toFixed(2)},${p[1].toFixed(2)}`,
            kind: 'INTERSECTION_APPARENT',
            xy: p,
            sources: [s.id, c.id],
            hidden: false,
            label: 'Intersezione curva/spigolo',
          });
        }
      }
    }
    // Circle-circle intersections
    for (let i = 0; i < index.circles.length; i++) {
      const c1 = index.circles[i];
      if (c1.hidden && !filters.hidden) continue;
      for (let j = i + 1; j < index.circles.length; j++) {
        const c2 = index.circles[j];
        if (c2.hidden && !filters.hidden) continue;
        for (const p of circleCircleIntersections(c1, c2)) {
          pushIfNear({
            id: `inter_cc:${c1.id}:${c2.id}:${p[0].toFixed(2)},${p[1].toFixed(2)}`,
            kind: 'INTERSECTION_APPARENT',
            xy: p,
            sources: [c1.id, c2.id],
            hidden: false,
            label: 'Intersezione cerchi',
          });
        }
      }
    }
  }

  // Axis & on-curve snaps
  for (const s of nearSegs) {
    if (s.hidden && !filters.hidden) continue;
    const cp = closestPointOnSegment(cursorView, s.a, s.b);
    if (s.isAxis && filters.axis) {
      pushIfNear({
        id: `axis:${s.id}`,
        kind: 'AXIS',
        xy: cp.xy,
        sources: [s.id],
        hidden: false,
        label: 'Punto su asse',
        parameter: cp.t,
        highlightSegment: [s.a, s.b],
      });
    } else if (!s.isAxis && filters.onCurve) {
      pushIfNear({
        id: `on_curve:${s.id}`,
        kind: 'ON_CURVE',
        xy: cp.xy,
        sources: [s.id],
        hidden: s.hidden,
        label: 'Punto su curva',
        parameter: cp.t,
        highlightSegment: [s.a, s.b],
      });
    }
  }

  // Deduplicate near-identical coordinates of same kind
  const uniqueHits: Array<{ cand: SnapCandidate; distPx: number }> = [];
  for (const h of hits) {
    const dup = uniqueHits.find(
      (u) => u.cand.kind === h.cand.kind && Math.hypot(u.cand.xy[0] - h.cand.xy[0], u.cand.xy[1] - h.cand.xy[1]) <= 0.05
    );
    if (!dup) uniqueHits.push(h);
  }

  // Sort by screen proximity band first, then priority (never lets distant center beat pointed vertex!)
  uniqueHits.sort((a, b) => {
    const dDiff = a.distPx - b.distPx;
    if (Math.abs(dDiff) > 3.5) return dDiff;
    const pDiff = SNAP_PRIORITY[a.cand.kind] - SNAP_PRIORITY[b.cand.kind];
    if (pDiff !== 0) return pDiff;
    return dDiff;
  });

  const candidates = uniqueHits.map((u) => u.cand);
  if (candidates.length === 0) {
    if (filters.free) {
      const free: SnapCandidate = {
        id: 'free_cursor',
        kind: 'FREE',
        xy: cursorView,
        sources: [],
        hidden: false,
        label: 'Punto libero',
      };
      return { active: free, candidates: [free], activeIndex: 0 };
    }
    return { active: null, candidates: [], activeIndex: -1 };
  }

  const activeIndex = ((cycleIndex % candidates.length) + candidates.length) % candidates.length;
  return {
    active: candidates[activeIndex],
    candidates,
    activeIndex,
  };
}
