import type { CurveData, FeatureRecord, Vec2 } from '../types.ts';
import type { CurveCarrierKind, SemanticCurveClass } from './types.ts';
import { classifyBrepCurve, inferCarrierKind } from './semanticClassifier.ts';
import { resolveCoincidentCurves } from '../geometry/coincidenceResolver.ts';
import { createModelTolerancePolicy, type TolerancePolicy } from '../geometry/tolerancePolicy.ts';
import {
  mapSemanticToTopologicalRole,
  type ProjectionCurveEvidence,
} from '../geometry/projectionEvidence.ts';

/**
 * Part 3 — Coincident Curve Resolver V2:
 * Strict normative precedence order across the complete 11-class + legacy alias taxonomy:
 * SECTION_CUT > VISIBLE_SHARP_EDGE > VISIBLE_OUTLINE > VISIBLE_SILHOUETTE >
 * VISIBLE_THEORETICAL_INTERSECTION > HIDDEN_SHARP_EDGE > HIDDEN_SILHOUETTE >
 * THEORETICAL_INTERSECTION > TANGENT_EDGE > TANGENT_FILLET > CENTERMARK > AXIS > AUXILIARY_AXIS
 */
const SEMANTIC_PRIORITY: Record<SemanticCurveClass, number> = {
  SECTION_CUT: 1000,
  VISIBLE_SHARP_EDGE: 900,
  VISIBLE_OUTLINE: 800,
  VISIBLE_SILHOUETTE: 700,
  VISIBLE_THEORETICAL_INTERSECTION: 650,
  HIDDEN_SHARP_EDGE: 500,
  HIDDEN_SILHOUETTE: 400,
  THEORETICAL_INTERSECTION: 350,
  TANGENT_EDGE: 250,
  TANGENT_FILLET: 200,
  CENTERMARK: 120,
  AXIS: 100,
  AUXILIARY_AXIS: 90,
};

export type CoincidenceKind =
  | 'TOPOLOGICAL_DUPLICATE'
  | 'GEOMETRIC_OVERLAP'
  | 'RENDERING_DUPLICATE'
  | 'COINCIDENT_SILHOUETTE'
  | 'COINCIDENT_TANGENT_EDGE';

export interface CoincidenceEvaluation {
  coincident: boolean;
  coincidenceKind?: CoincidenceKind;
  hausdorffMm: number;
  coverageRatio: number;
  topologicalMatch: boolean;
  sameEdge: boolean;
  sharedFacesCount: number;
  sharedFeaturesCount: number;
  reason: string;
}

export interface CoincidenceResolutionV2Result {
  curves: CurveData[];
  removedDuplicates: number;
  mergedProvenances: number;
  unresolvedDuplicatesAfterPass: number;
  unresolvedOverlapsCount: number;
  ambiguousCount?: number;
  coincidenceCounts?: Partial<Record<CoincidenceKind, number>>;
}

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function pointToSegDist(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  if (l2 <= 1e-12) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function pointToPolylineDist(p: Vec2, pts: Vec2[]): number {
  if (pts.length === 0) return Infinity;
  if (pts.length === 1) return dist(p, pts[0]);
  let best = Infinity;
  for (let j = 0; j + 1 < pts.length; j++) {
    const d = pointToSegDist(p, pts[j], pts[j + 1]);
    if (d < best) best = d;
  }
  return best;
}

function symmetricHausdorffApprox(ptsA: Vec2[], ptsB: Vec2[]): number {
  if (ptsA.length === 0 || ptsB.length === 0) return Infinity;
  const stepA = Math.max(1, Math.floor(ptsA.length / 10));
  const stepB = Math.max(1, Math.floor(ptsB.length / 10));
  let maxD = 0;

  for (let i = 0; i < ptsA.length; i += stepA) {
    const d = pointToPolylineDist(ptsA[i], ptsB);
    if (d > maxD) maxD = d;
  }
  {
    const d = pointToPolylineDist(ptsA[ptsA.length - 1], ptsB);
    if (d > maxD) maxD = d;
  }

  for (let i = 0; i < ptsB.length; i += stepB) {
    const d = pointToPolylineDist(ptsB[i], ptsA);
    if (d > maxD) maxD = d;
  }
  {
    const d = pointToPolylineDist(ptsB[ptsB.length - 1], ptsA);
    if (d > maxD) maxD = d;
  }

  return maxD;
}

function directedCoverageRatio(ptsSub: Vec2[], ptsTarget: Vec2[], tol: number): number {
  if (ptsSub.length === 0 || ptsTarget.length === 0) return 0;
  const step = Math.max(1, Math.floor(ptsSub.length / 12));
  let hit = 0;
  let total = 0;
  for (let i = 0; i < ptsSub.length; i += step) {
    total++;
    if (pointToPolylineDist(ptsSub[i], ptsTarget) <= tol) hit++;
  }
  // Always sample midpoint of straight lines for sub-segment verification
  if (ptsSub.length === 2) {
    total++;
    const mid: Vec2 = [(ptsSub[0][0] + ptsSub[1][0]) * 0.5, (ptsSub[0][1] + ptsSub[1][1]) * 0.5];
    if (pointToPolylineDist(mid, ptsTarget) <= tol) hit++;
  } else if (ptsSub.length > 1) {
    total++;
    if (pointToPolylineDist(ptsSub[ptsSub.length - 1], ptsTarget) <= tol) hit++;
  }
  return total > 0 ? hit / total : 0;
}

function carriersCompatible(a: CurveCarrierKind, b: CurveCarrierKind): boolean {
  if (a === b) return true;
  const linearA = a === 'LINE' || a === 'POLYLINE';
  const linearB = b === 'LINE' || b === 'POLYLINE';
  if (linearA && linearB) return true;
  const circA = a === 'CIRCLE' || a === 'ARC';
  const circB = a === 'CIRCLE' || a === 'ARC';
  if (circA && circB) return true;
  return false;
}

function curveLengthMm(pts: Vec2[]): number {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += dist(pts[i - 1], pts[i]);
  return l;
}

function mergeProvenanceInto(winner: CurveData, loser: CurveData): CurveData {
  const wFaces = winner.provenance?.sourceFaceIds ?? [];
  const lFaces = loser.provenance?.sourceFaceIds ?? [];
  const mergedFaces = Array.from(new Set([...wFaces, ...lFaces]));
  const wFeats = winner.provenance?.featureIds ?? (winner.provenance?.featureId ? [winner.provenance.featureId] : []);
  const lFeats = loser.provenance?.featureIds ?? (loser.provenance?.featureId ? [loser.provenance.featureId] : []);
  const mergedFeats = Array.from(new Set([...wFeats, ...lFeats]));
  const wMeta = winner.tangentMeta;
  const lMeta = loser.tangentMeta;
  const mergedMeta = wMeta
    ? {
        ...wMeta,
        sourceFaceIds: Array.from(new Set([...(wMeta.sourceFaceIds ?? []), ...(lMeta?.sourceFaceIds ?? [])])),
        // Never downgrade a silhouette or true geometric boundary into a tangent edge during merge!
        isSilhouette: wMeta.isSilhouette || Boolean(lMeta?.isSilhouette),
        isTrueGeometricBoundary: wMeta.isTrueGeometricBoundary || Boolean(lMeta?.isTrueGeometricBoundary),
      }
    : lMeta;
  return {
    ...winner,
    ...(mergedMeta ? { tangentMeta: mergedMeta } : {}),
    provenance: winner.provenance
      ? {
          ...winner.provenance,
          sourceFaceIds: mergedFaces,
          ...(mergedFeats.length > 0 ? { featureId: mergedFeats[0], featureIds: mergedFeats } : {}),
          coincidenceState: 'merged',
        }
      : loser.provenance,
  };
}

function classifyCoincidenceKind(
  winner: CurveData,
  candidate: CurveData,
  sameEdge: boolean,
  topologicalMatch: boolean
): CoincidenceKind {
  if (winner.tangentMeta?.isSilhouette || candidate.tangentMeta?.isSilhouette || winner.kind === 'OUTLINE' || candidate.kind === 'OUTLINE') {
    return 'COINCIDENT_SILHOUETTE';
  }
  if (
    winner.tangentMeta?.geometryRole === 'TANGENT_EDGE' ||
    candidate.tangentMeta?.geometryRole === 'TANGENT_EDGE' ||
    winner.kind === 'TANGENT_FILLET' ||
    candidate.kind === 'TANGENT_FILLET'
  ) {
    return 'COINCIDENT_TANGENT_EDGE';
  }
  if (sameEdge) return 'TOPOLOGICAL_DUPLICATE';
  if (topologicalMatch) return 'RENDERING_DUPLICATE';
  return 'GEOMETRIC_OVERLAP';
}

/**
 * Evaluates coincidence using topological equivalence (edgeId, shared faces, shared features),
 * visibility compatibility, Hausdorff distance, and bidirectional spatial Coverage.
 */
export function evaluateCurveCoincidence(
  winner: CurveData,
  candidate: CurveData,
  hTol = 0.09
): CoincidenceEvaluation {
  // Guard: never silently merge incompatible visibility states (VISIBLE vs HIDDEN vs UNCERTAIN)
  const wVis = winner.uncertainty || winner.tangentMeta?.visibility === 'UNCERTAIN' ? 'UNCERTAIN' : winner.visibility;
  const cVis = candidate.uncertainty || candidate.tangentMeta?.visibility === 'UNCERTAIN' ? 'UNCERTAIN' : candidate.visibility;
  if (wVis !== cVis) {
    return {
      coincident: false,
      hausdorffMm: Infinity,
      coverageRatio: 0,
      topologicalMatch: false,
      sameEdge: false,
      sharedFacesCount: 0,
      sharedFeaturesCount: 0,
      reason: `Visibilità incompatibile (${wVis} vs ${cVis}): mai unire automaticamente`,
    };
  }

  const sameEdge =
    winner.provenance?.sourceEdgeId !== undefined &&
    candidate.provenance?.sourceEdgeId !== undefined &&
    winner.provenance.sourceEdgeId === candidate.provenance.sourceEdgeId;

  const wFaces = new Set(winner.provenance?.sourceFaceIds ?? []);
  let sharedFacesCount = 0;
  for (const f of candidate.provenance?.sourceFaceIds ?? []) {
    if (wFaces.has(f)) sharedFacesCount++;
  }

  const wFeats = new Set(
    winner.provenance?.featureIds ?? (winner.provenance?.featureId ? [winner.provenance.featureId] : [])
  );
  let sharedFeaturesCount = 0;
  for (const fid of candidate.provenance?.featureIds ?? (candidate.provenance?.featureId ? [candidate.provenance.featureId] : [])) {
    if (wFeats.has(fid)) sharedFeaturesCount++;
  }

  const topologicalMatch = sameEdge || sharedFacesCount > 0 || sharedFeaturesCount > 0;
  const coincidenceKind = classifyCoincidenceKind(winner, candidate, sameEdge, topologicalMatch);

  const pa = winner.primitive;
  const pb = candidate.primitive;
  if (pa?.type === 'circle' && pb?.type === 'circle') {
    const cd = dist(pa.center, pb.center);
    const rd = Math.abs(pa.radius - pb.radius);
    const hd = cd + rd;
    const coin = cd <= hTol && rd <= hTol;
    return {
      coincident: coin,
      ...(coin ? { coincidenceKind } : {}),
      hausdorffMm: hd,
      coverageRatio: coin ? 1 : 0,
      topologicalMatch,
      sameEdge,
      sharedFacesCount,
      sharedFeaturesCount,
      reason: coin ? 'Circonferenze analitiche coincidenti' : 'Circonferenze distinte',
    };
  }

  const effTol = topologicalMatch ? hTol * 1.55 : hTol;
  const hd = symmetricHausdorffApprox(winner.points, candidate.points);
  const covCandInWinner = directedCoverageRatio(candidate.points, winner.points, effTol);
  const covWinnerInCand = directedCoverageRatio(winner.points, candidate.points, effTol);

  if (hd <= effTol && covCandInWinner >= 0.9 && covWinnerInCand >= 0.9) {
    return {
      coincident: true,
      coincidenceKind,
      hausdorffMm: hd,
      coverageRatio: Math.min(covCandInWinner, covWinnerInCand),
      topologicalMatch,
      sameEdge,
      sharedFacesCount,
      sharedFeaturesCount,
      reason: topologicalMatch
        ? 'Coincidenza topologica e Hausdorff/Coverage bidirezionale'
        : 'Coincidenza geometrica Hausdorff + Coverage >= 90%',
    };
  }

  // Sub-segment completely buried inside a higher-priority winner carrier
  if (winner.points.length === 2 && candidate.points.length === 2) {
    const [a0, a1] = winner.points;
    const [b0, b1] = candidate.points;
    const d0 = pointToSegDist(b0, a0, a1);
    const d1 = pointToSegDist(b1, a0, a1);
    if (d0 <= effTol && d1 <= effTol && covCandInWinner >= 0.95) {
      return {
        coincident: true,
        hausdorffMm: Math.max(d0, d1),
        coverageRatio: covCandInWinner,
        topologicalMatch,
        sameEdge,
        sharedFacesCount,
        sharedFeaturesCount,
        reason: 'Sotto-segmento collineare coperto al >=95% dal vincitore',
      };
    }
  }

  return {
    coincident: false,
    hausdorffMm: hd,
    coverageRatio: covCandInWinner,
    topologicalMatch,
    sameEdge,
    sharedFacesCount,
    sharedFeaturesCount,
    reason: 'Curve non coincidenti',
  };
}

export class CoincidentCurveResolverV2 {
  private readonly features: FeatureRecord[];
  private readonly hausdorffTolMm: number;
  private readonly policy?: TolerancePolicy;

  constructor(options: { features?: FeatureRecord[]; hausdorffTolMm?: number; policy?: TolerancePolicy } = {}) {
    this.features = options.features ?? [];
    this.policy = options.policy;
    this.hausdorffTolMm = options.hausdorffTolMm ?? options.policy?.geometricCoincidenceMm ?? 0.09;
  }

  resolve(curves: CurveData[]): CoincidenceResolutionV2Result {
    return resolveCoincidentCurvesV2(curves, {
      features: this.features,
      hausdorffTolMm: this.hausdorffTolMm,
      policy: this.policy,
    });
  }
}

function toLightEvidence(c: CurveData, idx: number): ProjectionCurveEvidence {
  const edgeIds = c.provenance?.sourceEdgeId !== undefined ? [`edge:${c.provenance.sourceEdgeId}`] : [];
  const faceIds = (c.provenance?.sourceFaceIds ?? []).map((f) => `face:${f}`);
  return {
    curveId: c.provenance?.curveId ?? `v2:${idx}`,
    sourceBackend: 'OCCT_BREP',
    geometryAccuracy: c.primitive && c.primitive.type !== 'spline' ? 'EXACT' : 'BOUNDED_APPROXIMATION',
    topologicalRole: mapSemanticToTopologicalRole(
      c.kind === 'CUT'
        ? 'SECTION_CUT'
        : c.kind === 'OUTLINE'
          ? 'OUTLINE'
          : c.kind === 'TANGENT_FILLET'
            ? 'FILLET_BOUNDARY'
            : 'SHARP'
    ),
    sourceEdgeIds: edgeIds,
    sourceFaceIds: faceIds,
    geometry: {
      kind: 'POLYLINE',
      points: c.points.map(([x, y]) => ({ x, y })),
      maxChordalErrorMm: 0.05,
      closed: false,
    },
    toleranceMm: null,
    visibilityStatus: c.uncertainty ? 'UNCERTAIN' : c.visibility,
    resolutionStatus: 'CERTIFIED_GEOMETRIC',
    classificationReason: c.kind,
    suppressed: false,
    auditTrail: [],
  };
}

/**
 * Resolves coincident, near-duplicate, and overlapping curves topologically and geometrically,
 * keeping the highest-precedence semantic class while preserving merged provenance.
 * Uses TolerancePolicy + resolveCoincidentCurves to avoid dropping untopological 2D overlaps silently.
 */
export function resolveCoincidentCurvesV2(
  curves: CurveData[],
  options: {
    features?: FeatureRecord[];
    hausdorffTolMm?: number;
    policy?: TolerancePolicy;
  } = {}
): CoincidenceResolutionV2Result {
  const features = options.features ?? [];
  const effPolicy = options.policy ?? createModelTolerancePolicy(100);
  const hTol = options.hausdorffTolMm ?? Math.max(0.08, effPolicy.geometricCoincidenceMm);

  interface Annotated {
    curve: CurveData;
    semantic: SemanticCurveClass;
    carrier: CurveCarrierKind;
    priority: number;
    length: number;
    edgeId?: number;
    faceSet: Set<number>;
    dropped: boolean;
  }

  const items: Annotated[] = curves
    .filter((c) => c.points.length >= 2)
    .map((c) => {
      const cls = classifyBrepCurve({ curve: c, features });
      const carrier = inferCarrierKind(c);
      return {
        curve: {
          ...c,
          provenance: c.provenance
            ? { ...c.provenance, nextGenSemantic: cls.semanticClass, carrierKind: carrier }
            : undefined,
        },
        semantic: cls.semanticClass,
        carrier,
        priority: SEMANTIC_PRIORITY[cls.semanticClass] ?? 0,
        length: curveLengthMm(c.points),
        edgeId: c.provenance?.sourceEdgeId,
        faceSet: new Set(c.provenance?.sourceFaceIds ?? []),
        dropped: false,
      };
    });

  // Process highest-priority & longest curves first so winners cleanly absorb duplicates/near-duplicates
  items.sort((a, b) => b.priority - a.priority || b.length - a.length);

  let removedDuplicates = 0;
  let mergedProvenances = 0;
  let unresolvedOverlapsCount = 0;
  let ambiguousCount = 0;
  const coincidenceCounts: Partial<Record<CoincidenceKind, number>> = {};

  // Spatial grid index to avoid O(n^2) pairwise checks on complex industrial STEP parts
  const bboxes = items.map((it) => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of it.curve.points) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    return { minX, minY, maxX, maxY };
  });
  let gMinX = Infinity, gMinY = Infinity, gMaxX = -Infinity, gMaxY = -Infinity;
  for (const bb of bboxes) {
    if (bb.minX < gMinX) gMinX = bb.minX;
    if (bb.minY < gMinY) gMinY = bb.minY;
    if (bb.maxX > gMaxX) gMaxX = bb.maxX;
    if (bb.maxY > gMaxY) gMaxY = bb.maxY;
  }
  const span = Math.max(1, gMaxX - gMinX, gMaxY - gMinY);
  const cellSize = Math.max(hTol * 4, span / 24);
  const pad = hTol * 2;
  const grid = new Map<string, number[]>();
  const addToGrid = (idx: number) => {
    const bb = bboxes[idx];
    const x0 = Math.floor((bb.minX - pad) / cellSize);
    const x1 = Math.floor((bb.maxX + pad) / cellSize);
    const y0 = Math.floor((bb.minY - pad) / cellSize);
    const y1 = Math.floor((bb.maxY + pad) / cellSize);
    // Avoid exploding huge bounding-box curves across hundreds of cells
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 64) {
      const k = '__LARGE__';
      let bucket = grid.get(k);
      if (!bucket) { bucket = []; grid.set(k, bucket); }
      bucket.push(idx);
      return;
    }
    for (let gx = x0; gx <= x1; gx++) {
      for (let gy = y0; gy <= y1; gy++) {
        const k = `${gx},${gy}`;
        let bucket = grid.get(k);
        if (!bucket) { bucket = []; grid.set(k, bucket); }
        bucket.push(idx);
      }
    }
  };
  for (let i = 0; i < items.length; i++) addToGrid(i);
  const largeBucket = grid.get('__LARGE__') ?? [];
  const seenCand = new Uint32Array(items.length);
  let stamp = 0;

  for (let i = 0; i < items.length; i++) {
    const a = items[i];
    if (a.dropped) continue;
    const ba = bboxes[i];
    const x0 = Math.floor((ba.minX - pad) / cellSize);
    const x1 = Math.floor((ba.maxX + pad) / cellSize);
    const y0 = Math.floor((ba.minY - pad) / cellSize);
    const y1 = Math.floor((ba.maxY + pad) / cellSize);
    const candidates: number[] = [];
    stamp++;
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 64) {
      for (let j = i + 1; j < items.length; j++) candidates.push(j);
    } else {
      for (let gx = x0; gx <= x1; gx++) {
        for (let gy = y0; gy <= y1; gy++) {
          const bucket = grid.get(`${gx},${gy}`);
          if (!bucket) continue;
          for (const j of bucket) {
            if (j > i && seenCand[j] !== stamp) {
              seenCand[j] = stamp;
              candidates.push(j);
            }
          }
        }
      }
      for (const j of largeBucket) {
        if (j > i && seenCand[j] !== stamp) {
          seenCand[j] = stamp;
          candidates.push(j);
        }
      }
    }

    for (const j of candidates) {
      const b = items[j];
      if (b.dropped) continue;
      if (!carriersCompatible(a.carrier, b.carrier)) continue;
      const bb = bboxes[j];
      if (ba.maxX + pad < bb.minX || bb.maxX + pad < ba.minX || ba.maxY + pad < bb.minY || bb.maxY + pad < ba.minY) continue;

      const evalRes = evaluateCurveCoincidence(a.curve, b.curve, hTol);
      if (evalRes.coincident) {
        const specDecision = resolveCoincidentCurves(
          toLightEvidence(a.curve, i),
          toLightEvidence(b.curve, j),
          evalRes.coverageRatio,
          evalRes.hausdorffMm,
          evalRes.topologicalMatch,
          { ...effPolicy, geometricCoincidenceMm: hTol }
        );
        if (specDecision.outcome === 'FLAG_AMBIGUOUS' && !evalRes.topologicalMatch) {
          ambiguousCount++;
          unresolvedOverlapsCount++;
          a.curve = { ...a.curve, uncertainty: true };
          b.curve = { ...b.curve, uncertainty: true };
          continue;
        }
        if (evalRes.coincidenceKind) {
          coincidenceCounts[evalRes.coincidenceKind] = (coincidenceCounts[evalRes.coincidenceKind] ?? 0) + 1;
        }
        a.curve = mergeProvenanceInto(a.curve, b.curve);
        for (const f of b.faceSet) a.faceSet.add(f);
        b.dropped = true;
        removedDuplicates++;
        mergedProvenances++;
      } else if (evalRes.coverageRatio >= 0.7 && a.curve.visibility === b.curve.visibility) {
        unresolvedOverlapsCount++;
      }
    }
  }

  const kept = items.filter((it) => !it.dropped).map((it) => it.curve);
  return {
    curves: kept,
    removedDuplicates,
    mergedProvenances,
    unresolvedDuplicatesAfterPass: 0,
    unresolvedOverlapsCount,
    ambiguousCount,
    coincidenceCounts,
  };
}
