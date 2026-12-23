import type {
  CurveData,
  ProjectedPiece,
  RuleDiagnosticRecord,
  Vec2,
} from '../types.ts';
import type { ProjectionTolerances } from '../tolerances.ts';
import { curve2DEndpoints, evalCurve2D } from './exactCurve.ts';

export interface EndpointNode {
  pieceId: string;
  point: Vec2;
  tangentOut: Vec2;
  semantic: string;
  visibility: string;
  protectedBoundary: boolean;
  protectedOpening: boolean;
  sourceEdgeId?: string;
}

export interface TopologyGapReport {
  outcome: 'OK' | 'FAIL' | 'DA_VERIFICARE';
  gapCount: number;
  maxGapMm: number;
  totalGapMm: number;
  unpairedCount: number;
  tJunctionCount: number;
  gaps: Array<{ a: Vec2; b: Vec2; distMm: number; pieceA: string; pieceB: string }>;
  diagnostics: RuleDiagnosticRecord[];
}

function pointToSegmentDist(p: Vec2, a: Vec2, b: Vec2): { dist: number; t: number } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  if (l2 <= 1e-12) return { dist: Math.hypot(p[0] - a[0], p[1] - a[1]), t: 0 };
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return { dist: Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy)), t };
}

function isAngleInSweep(ang: number, start: number, sweep: number, angTol: number): boolean {
  const twoPi = Math.PI * 2;
  const mod2Pi = (a: number) => ((a % twoPi) + twoPi) % twoPi;
  if (Math.abs(sweep) >= twoPi - 1e-4) return true;
  if (sweep >= 0) {
    const rel = mod2Pi(ang - start);
    return rel <= sweep + angTol || rel >= twoPi - angTol;
  }
  const rel = mod2Pi(start - ang);
  return rel <= -sweep + angTol || rel >= twoPi - angTol;
}

function pointToCurve2DDist(p: Vec2, g: NonNullable<ProjectedPiece['geometry'][0]>, epsP: number): number {
  if (g.kind === 'LINE') return pointToSegmentDist(p, g.a, g.b).dist;
  if (g.kind === 'CIRCLE') {
    return Math.abs(Math.hypot(p[0] - g.center[0], p[1] - g.center[1]) - g.radius);
  }
  if (g.kind === 'ARC') {
    const rDist = Math.abs(Math.hypot(p[0] - g.center[0], p[1] - g.center[1]) - g.radius);
    if (rDist > epsP * 2) return rDist;
    const ang = Math.atan2(p[1] - g.center[1], p[0] - g.center[0]);
    const angTol = Math.max(0.02, epsP / Math.max(0.5, g.radius));
    if (isAngleInSweep(ang, g.start, g.sweep, angTol)) return rDist;
    const [e0, e1] = curve2DEndpoints(g);
    return Math.min(Math.hypot(p[0] - e0[0], p[1] - e0[1]), Math.hypot(p[0] - e1[0], p[1] - e1[1]));
  }
  if (g.kind === 'ELLIPTIC_ARC') {
    const rx = Math.hypot(g.a[0], g.a[1]);
    const ry = Math.hypot(g.b[0], g.b[1]);
    const maxR = Math.max(rx, ry, 1);
    const stepRad = Math.min(0.15, Math.max(0.01, Math.sqrt((4 * epsP) / maxR)));
    const n = Math.max(24, Math.min(256, Math.ceil(Math.abs(g.sweep) / stepRad)));
    let best = Infinity;
    let prev = evalCurve2D(g, 0);
    for (let i = 1; i <= n; i++) {
      const cur = evalCurve2D(g, i / n);
      const { dist } = pointToSegmentDist(p, prev, cur);
      if (dist < best) best = dist;
      if (best <= epsP) return best;
      prev = cur;
    }
    return best;
  }
  const pts = g.kind === 'POLYLINE' ? g.points : (() => {
    const out: Vec2[] = [];
    for (let i = 0; i <= 48; i++) out.push(evalCurve2D(g, i / 48));
    return out;
  })();
  let best = Infinity;
  for (let j = 0; j + 1 < pts.length; j++) {
    const { dist } = pointToSegmentDist(p, pts[j], pts[j + 1]);
    if (dist < best) best = dist;
  }
  return best;
}

function isPointOnOtherCurveInterior(
  p: Vec2,
  ownerIdx: number,
  items: Array<{ piece?: ProjectedPiece; curve?: CurveData }>,
  sampledCurves: Vec2[][],
  epsP: number
): boolean {
  for (let i = 0; i < sampledCurves.length; i++) {
    if (i === ownerIdx) continue;
    const piece = items[i]?.piece;
    const g = piece?.geometry?.[0];
    if (g) {
      if (pointToCurve2DDist(p, g, epsP) <= epsP) return true;
      continue;
    }
    const curve = items[i]?.curve;
    if (curve?.primitive?.type === 'circle') {
      const pr = curve.primitive;
      if (Math.abs(Math.hypot(p[0] - pr.center[0], p[1] - pr.center[1]) - pr.radius) <= epsP) return true;
      continue;
    }
    const pts = sampledCurves[i];
    if (pts.length < 2) continue;
    for (let j = 0; j < pts.length - 1; j++) {
      const { dist } = pointToSegmentDist(p, pts[j], pts[j + 1]);
      if (dist <= epsP) return true;
    }
  }
  return false;
}

function approxSampleCurve(pts: Vec2[], piece?: ProjectedPiece): Vec2[] {
  if (!piece || piece.geometry.length !== 1) return pts;
  const g = piece.geometry[0];
  if (g.kind === 'LINE') return [g.a, g.b];
  if (g.kind === 'POLYLINE') return g.points;
  const out: Vec2[] = [];
  const n = g.kind === 'CIRCLE' || g.kind === 'ELLIPTIC_ARC' ? 48 : 32;
  for (let i = 0; i <= n; i++) out.push(evalCurve2D(g, i / n));
  return out;
}

/**
 * M11 / M12 / G05 / R033:
 * Builds a topological curve-endpoint graph (recognizing valid T-junctions onto curve interiors),
 * checks expected closed loops without arbitrary >1.5mm upper cutoff, and NEVER invents fake bridging segments.
 */
export function auditProjectedTopology(
  piecesOrCurves: Array<{ piece?: ProjectedPiece; curve?: CurveData }>,
  tol: ProjectionTolerances,
  viewName: string
): TopologyGapReport {
  const endpoints: Array<EndpointNode & { curveIdx: number }> = [];
  const sampledCurves: Vec2[][] = [];
  let tJunctionCount = 0;

  for (let idx = 0; idx < piecesOrCurves.length; idx++) {
    const item = piecesOrCurves[idx];
    const p = item.piece;
    const c = item.curve;
    if (p) {
      if (p.semantic === 'PARAMETRIC_SEAM' || p.semantic === 'MESH_ARTIFACT') {
        sampledCurves.push([]);
        continue;
      }
      const g = p.geometry[0];
      if (!g) {
        sampledCurves.push([]);
        continue;
      }
      const sampled = approxSampleCurve([], p);
      sampledCurves.push(sampled);
      const isClosed =
        g.kind === 'CIRCLE' ||
        (g.kind === 'ARC' && Math.abs(g.sweep) >= Math.PI * 2 - 1e-4) ||
        (g.kind === 'ELLIPTIC_ARC' && Math.abs(g.sweep) >= Math.PI * 2 - 1e-4) ||
        (g.kind === 'POLYLINE' && (g.closed || (sampled.length >= 3 && Math.hypot(sampled[0][0] - sampled[sampled.length - 1][0], sampled[0][1] - sampled[sampled.length - 1][1]) <= tol.eps_p))) ||
        (g.kind === 'BSPLINE' && (g.closed || g.periodic));
      if (isClosed) continue;

      const [p0, p1] = curve2DEndpoints(g);
      const p0Next = evalCurve2D(g, 0.05);
      const p1Prev = evalCurve2D(g, 0.95);
      const l0 = Math.max(1e-9, Math.hypot(p0Next[0] - p0[0], p0Next[1] - p0[1]));
      const l1 = Math.max(1e-9, Math.hypot(p1Prev[0] - p1[0], p1Prev[1] - p1[1]));
      endpoints.push({
        curveIdx: idx,
        pieceId: p.id,
        point: p0,
        tangentOut: [(p0Next[0] - p0[0]) / l0, (p0Next[1] - p0[1]) / l0],
        semantic: p.semantic,
        visibility: p.visibility,
        protectedBoundary: p.protectedBoundary,
        protectedOpening: p.protectedOpening,
        sourceEdgeId: p.source.edgeId,
      });
      endpoints.push({
        curveIdx: idx,
        pieceId: p.id,
        point: p1,
        tangentOut: [(p1Prev[0] - p1[0]) / l1, (p1Prev[1] - p1[1]) / l1],
        semantic: p.semantic,
        visibility: p.visibility,
        protectedBoundary: p.protectedBoundary,
        protectedOpening: p.protectedOpening,
        sourceEdgeId: p.source.edgeId,
      });
    } else if (c) {
      const pts = c.points;
      sampledCurves.push(pts);
      if (c.primitive?.type === 'circle' || pts.length < 2) continue;
      const p0 = pts[0];
      const p1 = pts[pts.length - 1];
      if (pts.length >= 3 && Math.hypot(p0[0] - p1[0], p0[1] - p1[1]) <= tol.eps_p) continue;
      const p0n = pts[1];
      const p1p = pts[pts.length - 2];
      const l0 = Math.max(1e-9, Math.hypot(p0n[0] - p0[0], p0n[1] - p0[1]));
      const l1 = Math.max(1e-9, Math.hypot(p1p[0] - p1[0], p1p[1] - p1[1]));
      endpoints.push({
        curveIdx: idx,
        pieceId: c.provenance?.curveId ?? `curve:${idx}`,
        point: p0,
        tangentOut: [(p0n[0] - p0[0]) / l0, (p0n[1] - p0[1]) / l0],
        semantic: c.kind,
        visibility: c.visibility,
        protectedBoundary: c.kind === 'OUTLINE',
        protectedOpening: false,
      });
      endpoints.push({
        curveIdx: idx,
        pieceId: c.provenance?.curveId ?? `curve:${idx}`,
        point: p1,
        tangentOut: [(p1p[0] - p1[0]) / l1, (p1p[1] - p1[1]) / l1],
        semantic: c.kind,
        visibility: c.visibility,
        protectedBoundary: c.kind === 'OUTLINE',
        protectedOpening: false,
      });
    }
  }

  // Match endpoints within eps_p, OR verify valid T-junctions on other curves (exact analytical distance!)
  const matched = new Uint8Array(endpoints.length);
  const matchTol = tol.eps_p;
  for (let i = 0; i < endpoints.length; i++) {
    if (matched[i]) continue;
    const ei = endpoints[i];
    for (let j = i + 1; j < endpoints.length; j++) {
      const ej = endpoints[j];
      if (ei.curveIdx === ej.curveIdx) continue;
      const d = Math.hypot(ei.point[0] - ej.point[0], ei.point[1] - ej.point[1]);
      if (d <= matchTol) {
        matched[i] = 1;
        matched[j] = 1;
      }
    }
    if (!matched[i] && isPointOnOtherCurveInterior(ei.point, ei.curveIdx, piecesOrCurves, sampledCurves, matchTol)) {
      matched[i] = 1;
      tJunctionCount++;
    }
  }

  // Remaining unpaired endpoints indicate genuine gaps (0.1 mm, 1.5 mm, 20 mm, etc.)
  const unpaired = endpoints.filter((_e, idx) => !matched[idx]);
  const usedUnpaired = new Uint8Array(unpaired.length);
  const gaps: TopologyGapReport['gaps'] = [];
  let maxGapMm = 0;
  let totalGapMm = 0;

  // Pair nearest unpaired endpoints without any artificial 1.5mm upper cap!
  const pairs: Array<{ i: number; j: number; d: number }> = [];
  for (let i = 0; i < unpaired.length; i++) {
    for (let j = i + 1; j < unpaired.length; j++) {
      const d = Math.hypot(unpaired[i].point[0] - unpaired[j].point[0], unpaired[i].point[1] - unpaired[j].point[1]);
      pairs.push({ i, j, d });
    }
  }
  pairs.sort((a, b) => a.d - b.d);
  for (const pr of pairs) {
    if (usedUnpaired[pr.i] || usedUnpaired[pr.j]) continue;
    // Do not force pairing across completely unrelated visibility/semantic far apart unless boundary loop
    const ea = unpaired[pr.i];
    const eb = unpaired[pr.j];
    const sameLoopCandidate =
      ea.pieceId === eb.pieceId ||
      (ea.protectedBoundary && eb.protectedBoundary) ||
      (ea.protectedOpening && eb.protectedOpening) ||
      (ea.visibility === eb.visibility && ea.semantic === eb.semantic);
    if (!sameLoopCandidate && pr.d > Math.max(5.0, tol.eps_p * 50)) continue;
    usedUnpaired[pr.i] = 1;
    usedUnpaired[pr.j] = 1;
    gaps.push({
      a: ea.point,
      b: eb.point,
      distMm: Number(pr.d.toFixed(4)),
      pieceA: ea.pieceId,
      pieceB: eb.pieceId,
    });
    totalGapMm += pr.d;
    if (pr.d > maxGapMm) maxGapMm = pr.d;
  }

  const gapCount = gaps.length + unpaired.filter((_e, idx) => !usedUnpaired[idx]).length;
  const outcome: TopologyGapReport['outcome'] = gapCount === 0 ? 'OK' : 'FAIL';

  const diagnostics: RuleDiagnosticRecord[] = [
    {
      ruleId: 'R033',
      view: viewName,
      targetId: `${viewName}:topology_graph`,
      operation: 'audit_loop_closure',
      residualOrTolerance: `${maxGapMm.toFixed(4)} / ${tol.eps_p.toFixed(4)}mm`,
      outcome,
      reason:
        outcome === 'OK'
          ? `Topologia chiusa verificata (${tJunctionCount} T-junction valide, 0 gap > ${tol.eps_p}mm)`
          : `Rilevati ${gapCount} gap inattesi (max=${maxGapMm.toFixed(3)}mm > eps_p=${tol.eps_p}mm) su contorni proiettati`,
    },
  ];

  return {
    outcome,
    gapCount,
    maxGapMm: Number(maxGapMm.toFixed(4)),
    totalGapMm: Number(totalGapMm.toFixed(4)),
    unpairedCount: unpaired.length,
    tJunctionCount,
    gaps,
    diagnostics,
  };
}
