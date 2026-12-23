import type {
  Point2D,
  ProjectionCurveEvidence,
  ResolutionStatus,
} from './projectionEvidence.ts';
import type { TolerancePolicy } from './tolerancePolicy.ts';

export interface CoincidenceDecision {
  outcome: 'MERGE_IDENTICAL' | 'KEEP_BOTH' | 'FLAG_AMBIGUOUS';
  resolutionStatus: ResolutionStatus;
  reason: string;
}

export function resolveCoincidentCurves(
  a: ProjectionCurveEvidence,
  b: ProjectionCurveEvidence,
  overlap2DRatio: number,
  distance2DMm: number,
  hasShared3DTopology: boolean,
  policy: TolerancePolicy
): CoincidenceDecision {
  // 1. Stessa identità topologica esatta e stessa visibilità -> deduplicazione sicura
  const sharedEdge = a.sourceEdgeIds.some((id) => b.sourceEdgeIds.includes(id));
  if (
    sharedEdge &&
    a.visibilityStatus === b.visibilityStatus &&
    distance2DMm <= policy.geometricCoincidenceMm
  ) {
    return {
      outcome: 'MERGE_IDENTICAL',
      resolutionStatus: 'CERTIFIED_GEOMETRIC',
      reason: 'Stesso sourceEdgeId B-Rep e identica visibilità entro tolleranza.',
    };
  }

  // 2. Vicinanza geometrica 2D ma origine topologica diversa -> MAI sopprimere automaticamente
  if (
    overlap2DRatio >= policy.ambiguityOverlapRatio &&
    distance2DMm <= policy.geometricCoincidenceMm
  ) {
    if (a.topologicalRole !== b.topologicalRole) {
      return {
        outcome: 'KEEP_BOTH',
        resolutionStatus: 'CERTIFIED_GEOMETRIC',
        reason: `Ruoli topologici distinti (${a.topologicalRole} vs ${b.topologicalRole}): gestiti per priorità di rendering senza cancellazione.`,
      };
    }

    if (!hasShared3DTopology) {
      return {
        outcome: 'FLAG_AMBIGUOUS',
        resolutionStatus: 'AMBIGUOUS',
        reason: `Sovrapposizione 2D (coverage=${overlap2DRatio.toFixed(2)}, dist=${distance2DMm.toFixed(4)}mm) senza identità topologica condivisa. Conservate entrambe per diagnostica.`,
      };
    }
  }

  return {
    outcome: 'KEEP_BOTH',
    resolutionStatus: 'CERTIFIED_GEOMETRIC',
    reason: 'Curve geometricamente o topologicamente distinte.',
  };
}

/**
 * Level 3 rendering priority order for non-suppressed coincident curves (spec §3.4):
 * 1. TOPOLOGICAL_EDGE / INTERSECTION_CURVE (VISIBLE)
 * 2. SILHOUETTE (VISIBLE)
 * 3. TANGENT_EDGE (VISIBLE)
 * 4. VISIBLE generic
 * 5. HIDDEN
 * 6. SEAM_EDGE (excluded from standard technical drawing, preserved in Level 1)
 */
export function getEvidenceRenderPriority(curve: ProjectionCurveEvidence): number {
  if (curve.suppressed || curve.topologicalRole === 'SEAM_EDGE') return 0;
  if (curve.visibilityStatus === 'HIDDEN') return 10;
  if (curve.visibilityStatus === 'UNCERTAIN') return 20;
  switch (curve.topologicalRole) {
    case 'TOPOLOGICAL_EDGE':
    case 'INTERSECTION_CURVE':
      return 60;
    case 'SILHOUETTE':
      return 50;
    case 'TANGENT_EDGE':
      return 40;
    default:
      return 30;
  }
}

export function sortEvidenceForRendering(
  curves: ReadonlyArray<ProjectionCurveEvidence>
): ProjectionCurveEvidence[] {
  return [...curves].sort(
    (a, b) => getEvidenceRenderPriority(a) - getEvidenceRenderPriority(b)
  );
}

function sampleEvidencePoints(c: ProjectionCurveEvidence): Point2D[] {
  const g = c.geometry;
  switch (g.kind) {
    case 'LINE': {
      const mx = (g.start.x + g.end.x) * 0.5;
      const my = (g.start.y + g.end.y) * 0.5;
      return [g.start, { x: mx, y: my }, g.end];
    }
    case 'CIRCLE': {
      const pts: Point2D[] = [];
      const n = 16;
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * Math.PI * 2;
        pts.push({
          x: g.center.x + g.radius * Math.cos(ang),
          y: g.center.y + g.radius * Math.sin(ang),
        });
      }
      return pts;
    }
    case 'ARC': {
      const pts: Point2D[] = [];
      const n = 8;
      let sweep = g.endAngleRad - g.startAngleRad;
      if (g.counterClockwise && sweep < 0) sweep += Math.PI * 2;
      if (!g.counterClockwise && sweep > 0) sweep -= Math.PI * 2;
      for (let i = 0; i <= n; i++) {
        const ang = g.startAngleRad + (i / n) * sweep;
        pts.push({
          x: g.center.x + g.radius * Math.cos(ang),
          y: g.center.y + g.radius * Math.sin(ang),
        });
      }
      return pts;
    }
    case 'ELLIPSE': {
      const pts: Point2D[] = [];
      const n = 12;
      const cr = Math.cos(g.rotationRad);
      const sr = Math.sin(g.rotationRad);
      for (let i = 0; i <= n; i++) {
        const t = g.startAngleRad + (i / n) * (g.endAngleRad - g.startAngleRad);
        const lx = g.majorRadius * Math.cos(t);
        const ly = g.minorRadius * Math.sin(t);
        pts.push({
          x: g.center.x + lx * cr - ly * sr,
          y: g.center.y + lx * sr + ly * cr,
        });
      }
      return pts;
    }
    case 'POLYLINE':
      return g.points;
  }
}

function pointToSegDist(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 <= 1e-12) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function pointToPolylineDist(p: Point2D, pts: ReadonlyArray<Point2D>): number {
  if (pts.length === 0) return Infinity;
  if (pts.length === 1) return Math.hypot(p.x - pts[0].x, p.y - pts[0].y);
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const d = pointToSegDist(p, pts[i], pts[i + 1]);
    if (d < best) best = d;
  }
  return best;
}

function hasShared3DTopo(a: ProjectionCurveEvidence, b: ProjectionCurveEvidence): boolean {
  if (a.sourceEdgeIds.some((id) => b.sourceEdgeIds.includes(id))) return true;
  if (a.sourceFaceIds.length > 0 && b.sourceFaceIds.length > 0) {
    if (a.sourceFaceIds.some((id) => b.sourceFaceIds.includes(id))) return true;
  }
  return false;
}

/**
 * Non-destructive Level 2 coincidence pass operating on cloned ProjectionCurveEvidence curves.
 * NEVER drops curves from memory: identical topological duplicates are marked suppressed=true with
 * auditTrail reason; 2D overlaps without shared 3D topology are preserved and flagged AMBIGUOUS.
 */
export function resolveEvidenceCoincidencePass(
  curves: ProjectionCurveEvidence[],
  policy: TolerancePolicy
): {
  curves: ProjectionCurveEvidence[];
  mergedCount: number;
  ambiguousCount: number;
} {
  const nowIso = new Date().toISOString();
  const samples = curves.map(sampleEvidencePoints);
  const bboxes = samples.map((pts) => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return { minX, minY, maxX, maxY };
  });

  const pad = policy.geometricCoincidenceMm * 2;
  let mergedCount = 0;
  let ambiguousCount = 0;

  for (let i = 0; i < curves.length; i++) {
    const a = curves[i];
    if (a.suppressed || samples[i].length === 0) continue;
    for (let j = i + 1; j < curves.length; j++) {
      const b = curves[j];
      if (b.suppressed || samples[j].length === 0) continue;

      const ba = bboxes[i];
      const bb = bboxes[j];
      if (
        ba.maxX + pad < bb.minX ||
        bb.maxX + pad < ba.minX ||
        ba.maxY + pad < bb.minY ||
        bb.maxY + pad < ba.minY
      ) {
        continue;
      }

      const ptsA = samples[i];
      const ptsB = samples[j];
      let maxD = 0;
      let hit = 0;
      const checkPts = ptsB.length <= ptsA.length ? ptsB : ptsA;
      const refPts = ptsB.length <= ptsA.length ? ptsA : ptsB;
      for (const pt of checkPts) {
        const d = pointToPolylineDist(pt, refPts);
        if (d > maxD) maxD = d;
        if (d <= policy.geometricCoincidenceMm) hit++;
      }
      const overlapRatio = checkPts.length > 0 ? hit / checkPts.length : 0;
      if (overlapRatio < policy.ambiguityOverlapRatio && maxD > policy.geometricCoincidenceMm) {
        continue;
      }

      const decision = resolveCoincidentCurves(
        a,
        b,
        overlapRatio,
        maxD,
        hasShared3DTopo(a, b),
        policy
      );

      if (decision.outcome === 'MERGE_IDENTICAL') {
        const loser = getEvidenceRenderPriority(a) >= getEvidenceRenderPriority(b) ? b : a;
        const winner = loser === b ? a : b;
        const mergedFaces = Array.from(new Set([...winner.sourceFaceIds, ...loser.sourceFaceIds]));
        winner.sourceFaceIds = mergedFaces;
        winner.auditTrail.push({
          stage: 'LEVEL2_COINCIDENCE_RESOLVER',
          action: 'MERGE',
          reason: `Assorbita provenienza di ${loser.curveId}: ${decision.reason}`,
          timestampIso: nowIso,
        });
        loser.suppressed = true;
        loser.suppressionReason = decision.reason;
        loser.resolutionStatus = decision.resolutionStatus;
        loser.auditTrail.push({
          stage: 'LEVEL2_COINCIDENCE_RESOLVER',
          action: 'SUPPRESS',
          reason: decision.reason,
          previousState: { suppressed: false },
          timestampIso: nowIso,
        });
        mergedCount++;
        if (loser === a) break;
      } else if (decision.outcome === 'FLAG_AMBIGUOUS') {
        if (a.resolutionStatus !== 'AMBIGUOUS') {
          a.resolutionStatus = 'AMBIGUOUS';
          a.auditTrail.push({
            stage: 'LEVEL2_COINCIDENCE_RESOLVER',
            action: 'FLAG_UNCERTAIN',
            reason: decision.reason,
            timestampIso: nowIso,
          });
          ambiguousCount++;
        }
        if (b.resolutionStatus !== 'AMBIGUOUS') {
          b.resolutionStatus = 'AMBIGUOUS';
          b.auditTrail.push({
            stage: 'LEVEL2_COINCIDENCE_RESOLVER',
            action: 'FLAG_UNCERTAIN',
            reason: decision.reason,
            timestampIso: nowIso,
          });
          ambiguousCount++;
        }
      }
    }
  }

  return { curves, mergedCount, ambiguousCount };
}
