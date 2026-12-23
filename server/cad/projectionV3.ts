/**
 * Core v3 geometric, topological, visibility, coincidence, drafting,
 * cross-view consistency, and section topology verification engine.
 * Rules R012, R014, R015, R029 remain permanently excluded.
 */

export type GeometryBackendMode = 'OCCT' | 'MESH';
export type LinePolicyMode = 'raw' | 'standard' | 'intelligent';
export type StandardViewName = 'FRONT' | 'REAR' | 'LEFT' | 'RIGHT' | 'TOP' | 'BOTTOM' | 'SECTION';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Point2D {
  x: number;
  y: number;
  zDepth?: number;
}

export interface Bounds3D {
  min: Vec3;
  max: Vec3;
}

export interface OrthonormalFrame {
  origin: Vec3;
  xAxis: Vec3;
  yAxis: Vec3;
  zAxis: Vec3;
}

export type CurveKind = 'EDGE' | 'SILHOUETTE' | 'HIDDEN' | 'SECTION_CUT' | 'TANGENT_EDGE' | 'HATCH';
export type GeometryPrimitiveType = 'LINE' | 'CIRCLE' | 'ARC' | 'BSPLINE' | 'ELLIPSE' | 'POLYLINE';
export type HlrVisibilityState = 'VISIBLE' | 'HIDDEN' | 'OCCLUDED' | 'AMBIGUOUS';

export interface Curve2D {
  id: string;
  kind: CurveKind;
  visible: boolean;
  points: Point2D[];
  sourceEdgeId?: string;
  sourceFaceIds?: string[];
  geometryType?: GeometryPrimitiveType;
  hlrVisibility?: HlrVisibilityState;
  featureId?: string;
  feature3DId?: string;
  topologyKey?: string;
  occlusionScore?: number;
  isImpossibleSelfIntersection?: boolean;
  parametricRange?: [number, number];
}

export interface VisibilityInterval {
  tStart: number;
  tEnd: number;
  visible: boolean;
  depthAvg?: number;
}

export interface DraftEntityData {
  id: string;
  type: 'CENTERLINE' | 'CENTERMARK' | 'PITCH_CIRCLE' | 'SYMMETRY_AXIS' | 'SECTION_LINE' | 'HATCH_REGION';
  view: StandardViewName;
  anchor?: Point2D;
  radius?: number;
  featureId?: string;
  geometry: Record<string, unknown>;
  clipped?: boolean;
}

export interface Feature3DDescriptor {
  id: string;
  kind: 'FACE' | 'CYLINDER' | 'HOLE' | 'BOSS' | 'FILLET' | 'CHAMFER';
  axis?: Vec3;
  diameter?: number;
  radius?: number;
  center: Vec3;
  through?: boolean;
}

export interface ViewFeatureSet {
  view: StandardViewName;
  bbox2D: { minX: number; minY: number; maxX: number; maxY: number };
  projectedFeatureIds: string[];
  axesCount: number;
}

export interface ViewProjectionResult {
  view: StandardViewName;
  backendUsed: GeometryBackendMode;
  fallbackReason?: string;
  curves: Curve2D[];
  draftEntities: DraftEntityData[];
  featureSet?: ViewFeatureSet;
  diagnostics: string[];
}

export interface SectionLoop2D {
  id: string;
  points: Point2D[];
  isHole?: boolean;
  bodyId?: string;
  hatchAngleDeg?: number;
}

export type SectionTopologyErrorCode =
  | 'SECTION_OPEN_LOOP'
  | 'SECTION_SELF_INTERSECTION'
  | 'SECTION_INVALID_REGION';

export interface SectionTopologyReport {
  valid: boolean;
  closedLoopsCount: number;
  holeIslandsCount: number;
  nestedLoopsCount?: number;
  islandCount?: number;
  nestedValid?: boolean;
  selfIntersectingIds: string[];
  negativeAreaIds: string[];
  hatchConsistent: boolean;
  errorCodes: SectionTopologyErrorCode[];
  warnings: string[];
}

// ============================================================================
// 1. FRAME ORTONORMALI E BOUNDS
// ============================================================================

export function vecDot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function vecCross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function vecLength(a: Vec3): number {
  return Math.hypot(a.x, a.y, a.z);
}

export function vecNormalize(a: Vec3, fallback: Vec3 = { x: 0, y: 0, z: 1 }): Vec3 {
  const len = vecLength(a);
  if (len < 1e-9 || !Number.isFinite(len)) return { ...fallback };
  return { x: a.x / len, y: a.y / len, z: a.z / len };
}

export function orthonormalizeFrame(
  origin: Vec3,
  xHint: Vec3,
  yHint: Vec3,
  zHint?: Vec3
): OrthonormalFrame {
  const xAxis = vecNormalize(xHint, { x: 1, y: 0, z: 0 });
  const yProj = vecDot(yHint, xAxis);
  const yFallback: Vec3 =
    Math.abs(xAxis.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 };
  const yRaw = {
    x: yHint.x - yProj * xAxis.x,
    y: yHint.y - yProj * xAxis.y,
    z: yHint.z - yProj * xAxis.z,
  };
  let yAxis = vecNormalize(yRaw, yFallback);
  const yDot = vecDot(yAxis, xAxis);
  if (Math.abs(yDot) > 1e-6) {
    yAxis = vecNormalize(
      {
        x: yAxis.x - yDot * xAxis.x,
        y: yAxis.y - yDot * xAxis.y,
        z: yAxis.z - yDot * xAxis.z,
      },
      yFallback
    );
  }

  let zAxis = vecNormalize(vecCross(xAxis, yAxis), { x: 0, y: 0, z: 1 });
  if (zHint && vecDot(zAxis, vecNormalize(zHint, zAxis)) < 0) {
    // Flip yAxis alongside zAxis if needed OR flip zAxis explicitly to honor zHint while keeping unit norm
    zAxis = { x: -zAxis.x, y: -zAxis.y, z: -zAxis.z };
  }

  return { origin: { ...origin }, xAxis, yAxis, zAxis };
}

export function isRightHandedOrthonormalFrame(frame: OrthonormalFrame, tol = 1e-4): boolean {
  const lx = vecLength(frame.xAxis);
  const ly = vecLength(frame.yAxis);
  const lz = vecLength(frame.zAxis);
  if (Math.abs(lx - 1) > tol || Math.abs(ly - 1) > tol || Math.abs(lz - 1) > tol) return false;
  if (
    Math.abs(vecDot(frame.xAxis, frame.yAxis)) > tol ||
    Math.abs(vecDot(frame.xAxis, frame.zAxis)) > tol ||
    Math.abs(vecDot(frame.yAxis, frame.zAxis)) > tol
  ) {
    return false;
  }
  return vecDot(vecCross(frame.xAxis, frame.yAxis), frame.zAxis) > 1 - tol;
}

export function resolveFrameV3(origin?: Vec3, xAxis?: Vec3, yAxis?: Vec3): OrthonormalFrame {
  return orthonormalizeFrame(
    origin ?? { x: 0, y: 0, z: 0 },
    xAxis ?? { x: 1, y: 0, z: 0 },
    yAxis ?? { x: 0, y: 1, z: 0 },
    { x: 0, y: 0, z: 1 }
  );
}

export function canonicalViewFrameV3(base: OrthonormalFrame, view: StandardViewName): OrthonormalFrame {
  const { origin: o, xAxis: x, yAxis: y, zAxis: z } = base;
  const neg = (v: Vec3): Vec3 => ({ x: -v.x, y: -v.y, z: -v.z });

  switch (view) {
    case 'FRONT':
    case 'SECTION':
      return orthonormalizeFrame(o, x, y, z);
    case 'REAR':
      return orthonormalizeFrame(o, neg(x), y, neg(z));
    case 'RIGHT':
      return orthonormalizeFrame(o, neg(z), y, x);
    case 'LEFT':
      return orthonormalizeFrame(o, z, y, neg(x));
    case 'TOP':
      return orthonormalizeFrame(o, x, neg(z), y);
    case 'BOTTOM':
      return orthonormalizeFrame(o, x, z, neg(y));
  }
}

export function computeBoundsFromPositions(positions: ArrayLike<number>): Bounds3D {
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;

  for (let i = 0; i + 2 < positions.length; i += 3) {
    const px = positions[i],
      py = positions[i + 1],
      pz = positions[i + 2];
    if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) continue;
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (pz < minZ) minZ = pz;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
    if (pz > maxZ) maxZ = pz;
  }

  if (!Number.isFinite(minX)) {
    return { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
  }
  return { min: { x: minX, y: minY, z: minZ }, max: { x: maxX, y: maxY, z: maxZ } };
}

// ============================================================================
// 2. CLASSIFICAZIONE SEMANTICA DELLE CURVE HLR (classifyProjectionCurve)
// ============================================================================

export function classifyProjectionCurve(params: {
  sourceEdgeId?: string;
  sourceFaceIds?: string[];
  visibility: HlrVisibilityState;
  geometryType?: GeometryPrimitiveType;
  isTangent?: boolean;
  hasApparentSelfCrossing?: boolean;
  occlusionRatio?: number;
}): { kind: CurveKind; visible: boolean; accepted: boolean; reason: string } {
  const {
    sourceEdgeId,
    sourceFaceIds = [],
    visibility,
    geometryType = 'POLYLINE',
    isTangent = false,
    hasApparentSelfCrossing = false,
    occlusionRatio = 0,
  } = params;

  // Reject spurious apparent self-crossing artifacts lacking B-Rep edge/face provenance
  if (hasApparentSelfCrossing && !sourceEdgeId && sourceFaceIds.length === 0) {
    return {
      kind: 'SILHOUETTE',
      visible: false,
      accepted: false,
      reason: 'Arco/silhouette privo di edge/face sorgente con auto-intersezione apparente',
    };
  }

  const isSharpEdge = Boolean(sourceEdgeId) || sourceFaceIds.length >= 2;

  if (isSharpEdge) {
    if (isTangent && visibility !== 'VISIBLE') {
      return {
        kind: 'TANGENT_EDGE',
        visible: false,
        accepted: occlusionRatio < 0.85,
        reason: 'Spigolo tangente non visibile',
      };
    }
    if (visibility === 'VISIBLE' && occlusionRatio < 0.5) {
      return {
        kind: 'EDGE',
        visible: true,
        accepted: true,
        reason: 'Spigolo reale visibile',
      };
    }
    return {
      kind: 'HIDDEN',
      visible: false,
      accepted: true,
      reason: 'Spigolo reale occultato -> linea nascosta',
    };
  }

  // Single-face or apparent contour curve (e.g. cylindrical / revolved boundary)
  if (geometryType === 'ARC' || geometryType === 'CIRCLE' || geometryType === 'BSPLINE') {
    if (visibility === 'VISIBLE' && !hasApparentSelfCrossing && occlusionRatio < 0.4) {
      return {
        kind: 'SILHOUETTE',
        visible: true,
        accepted: true,
        reason: 'Silhouette curva visibile validata',
      };
    }
    return {
      kind: 'HIDDEN',
      visible: false,
      accepted: !hasApparentSelfCrossing,
      reason: 'Silhouette curva nascosta o interna',
    };
  }

  return {
    kind: visibility === 'VISIBLE' ? 'EDGE' : 'HIDDEN',
    visible: visibility === 'VISIBLE',
    accepted: true,
    reason: 'Classificazione fallback su visibilità HLR',
  };
}

// ============================================================================
// 3. VISIBILITY INTERVAL SOLVER (DEPTH / Z-INTERVAL / OCCLUSION GRAPH)
// ============================================================================

export interface OcclusionQueryContext {
  isPointVisible?: (pt: Point2D, t: number) => boolean;
  occluderDepthAt?: (pt: Point2D, t: number) => number | undefined;
  zTolerance?: number;
  minSegmentLengthMm?: number;
}

export function polylineLength(pts: Point2D[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  return len;
}

export function samplePolylineAt(pts: Point2D[], t: number): Point2D {
  if (pts.length === 0) return { x: 0, y: 0 };
  if (pts.length === 1 || t <= 0) return { ...pts[0] };
  if (t >= 1) return { ...pts[pts.length - 1] };

  const total = polylineLength(pts);
  if (total < 1e-9) return { ...pts[0] };

  const targetDist = t * total;
  let accum = 0;

  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    if (accum + seg >= targetDist) {
      const ratio = seg > 1e-9 ? (targetDist - accum) / seg : 0;
      const zA = a.zDepth ?? 0;
      const zB = b.zDepth ?? zA;
      return {
        x: a.x + (b.x - a.x) * ratio,
        y: a.y + (b.y - a.y) * ratio,
        zDepth: zA + (zB - zA) * ratio,
      };
    }
    accum += seg;
  }
  return { ...pts[pts.length - 1] };
}

export function extractSubPolyline(pts: Point2D[], tStart: number, tEnd: number): Point2D[] {
  const s0 = Math.max(0, Math.min(1, tStart));
  const s1 = Math.max(s0, Math.min(1, tEnd));
  if (pts.length < 2 || s1 - s0 < 1e-4) return [];

  const total = polylineLength(pts);
  if (total < 1e-9) return [];

  const d0 = s0 * total;
  const d1 = s1 * total;
  const sub: Point2D[] = [samplePolylineAt(pts, s0)];

  let accum = 0;
  for (let i = 1; i < pts.length; i++) {
    const prevD = accum;
    const currD = accum + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (currD > d0 && prevD < d1 && currD < d1) {
      sub.push({ ...pts[i] });
    }
    accum = currD;
  }

  sub.push(samplePolylineAt(pts, s1));
  return sub;
}

export function evaluateVisibilityWithDepth(
  curve: Curve2D,
  pt: Point2D,
  t: number,
  ctx?: OcclusionQueryContext
): boolean {
  const zTol = ctx?.zTolerance ?? 0.25;

  if (ctx?.occluderDepthAt && typeof pt.zDepth === 'number' && Number.isFinite(pt.zDepth)) {
    const occZ = ctx.occluderDepthAt(pt, t);
    if (typeof occZ === 'number' && Number.isFinite(occZ)) {
      return pt.zDepth >= occZ - zTol;
    }
  }

  if (ctx?.isPointVisible) {
    return ctx.isPointVisible(pt, t);
  }

  if (curve.hlrVisibility === 'VISIBLE') return true;
  if (curve.hlrVisibility === 'HIDDEN' || curve.hlrVisibility === 'OCCLUDED') return false;
  return curve.visible;
}

export function splitCurveByVisibilityIntervals(
  curve: Curve2D,
  ctx?: OcclusionQueryContext,
  steps = 28
): { segments: Curve2D[]; intervals: VisibilityInterval[] } {
  if (curve.points.length < 2) return { segments: [], intervals: [] };

  const minSegLen = ctx?.minSegmentLengthMm ?? 0.2;
  const intervals: VisibilityInterval[] = [];
  let currentVis = evaluateVisibilityWithDepth(curve, samplePolylineAt(curve.points, 0), 0, ctx);
  let startT = 0;
  let zSum = samplePolylineAt(curve.points, 0).zDepth ?? 0;
  let zSamples = typeof samplePolylineAt(curve.points, 0).zDepth === 'number' ? 1 : 0;

  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const pt = samplePolylineAt(curve.points, t);
    const vis = evaluateVisibilityWithDepth(curve, pt, t, ctx);
    if (vis !== currentVis) {
      intervals.push({
        tStart: startT,
        tEnd: t,
        visible: currentVis,
        ...(zSamples > 0 ? { depthAvg: zSum / zSamples } : {}),
      });
      startT = t;
      currentVis = vis;
      zSum = pt.zDepth ?? 0;
      zSamples = typeof pt.zDepth === 'number' ? 1 : 0;
    } else if (typeof pt.zDepth === 'number') {
      zSum += pt.zDepth;
      zSamples++;
    }
  }
  if (startT < 1) {
    intervals.push({
      tStart: startT,
      tEnd: 1,
      visible: currentVis,
      ...(zSamples > 0 ? { depthAvg: zSum / zSamples } : {}),
    });
  }

  const segments: Curve2D[] = [];
  intervals.forEach((iv, idx) => {
    const subPts = extractSubPolyline(curve.points, iv.tStart, iv.tEnd);
    if (subPts.length >= 2 && polylineLength(subPts) >= minSegLen) {
      segments.push({
        ...curve,
        id: `${curve.id}_iv_${idx}`,
        kind: iv.visible
          ? curve.kind === 'HIDDEN'
            ? 'EDGE'
            : curve.kind
          : 'HIDDEN',
        visible: iv.visible,
        points: subPts,
      });
    }
  });

  return { segments, intervals };
}

function rangesDisjoint(a?: [number, number], b?: [number, number]): boolean {
  if (!a || !b) return false;
  return a[1] <= b[0] + 1e-4 || b[1] <= a[0] + 1e-4;
}

/**
 * Clips redundant HIDDEN curves using topological provenance (edgeId / topologyKey / faceIds)
 * without suppressing partially-visible split sub-intervals or legitimate bore/slot hidden lines.
 */
export function clipHiddenLinesAgainstVisibleRegions(
  curves: Curve2D[],
  visibleCurves: Curve2D[]
): Curve2D[] {
  const visibleByEdgeId = new Map<string, Curve2D[]>();
  for (const vc of visibleCurves) {
    if (vc.sourceEdgeId) {
      const list = visibleByEdgeId.get(vc.sourceEdgeId) ?? [];
      list.push(vc);
      visibleByEdgeId.set(vc.sourceEdgeId, list);
    }
  }
  const visibleTopologyKeys = new Set(visibleCurves.map((c) => c.topologyKey).filter(Boolean));
  const visibleFaceSets = visibleCurves
    .map((c) => new Set(c.sourceFaceIds ?? []))
    .filter((s) => s.size > 0);

  return curves.filter((curve) => {
    if (curve.kind !== 'HIDDEN') return true;

    if (curve.topologyKey && visibleTopologyKeys.has(curve.topologyKey)) {
      return false;
    }

    if (curve.sourceEdgeId) {
      const matches = visibleByEdgeId.get(curve.sourceEdgeId);
      if (matches && matches.length > 0) {
        // If parametric sub-ranges are explicitly disjoint, preserve the hidden interval of a partially occluded edge
        const allDisjoint =
          curve.parametricRange &&
          matches.every((m) => m.parametricRange && rangesDisjoint(curve.parametricRange, m.parametricRange));
        if (!allDisjoint) {
          return false;
        }
      }
    }

    if (curve.sourceFaceIds && curve.sourceFaceIds.length > 0 && !curve.featureId) {
      const cSet = new Set(curve.sourceFaceIds);
      const sameFaces = visibleFaceSets.some(
        (vSet) => vSet.size === cSet.size && [...cSet].every((f) => vSet.has(f))
      );
      if (sameFaces && (curve.occlusionScore ?? 0) > 0.95) {
        return false;
      }
    }

    return true;
  });
}

// ============================================================================
// 4. COINCIDENT CURVE RESOLVER (PRIORITY + PROVENIENZA TOPOLOGICA + SEMANTICA)
// ============================================================================

export function pointToPolylineDistance(pt: Point2D, pts: Point2D[]): number {
  if (pts.length === 0) return Infinity;
  if (pts.length === 1) return Math.hypot(pt.x - pts[0].x, pt.y - pts[0].y);

  let minD = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / l2)) : 0;
    const d = Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy));
    if (d < minD) minD = d;
  }
  return minD;
}

export function discreteHausdorffDistance(aPts: Point2D[], bPts: Point2D[], samples = 12): number {
  if (aPts.length === 0 || bPts.length === 0) return Infinity;
  let maxAtoB = 0;
  let maxBtoA = 0;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    maxAtoB = Math.max(maxAtoB, pointToPolylineDistance(samplePolylineAt(aPts, t), bPts));
    maxBtoA = Math.max(maxBtoA, pointToPolylineDistance(samplePolylineAt(bPts, t), aPts));
  }
  return Math.max(maxAtoB, maxBtoA);
}

export function spatialCoverageRatio(aPts: Point2D[], bPts: Point2D[], tol = 0.4, samples = 16): number {
  if (aPts.length < 2 || bPts.length < 2) return 0;
  let covered = 0;
  for (let i = 0; i <= samples; i++) {
    if (pointToPolylineDistance(samplePolylineAt(aPts, i / samples), bPts) <= tol) {
      covered++;
    }
  }
  return covered / (samples + 1);
}

export function resolveCoincidentCurves(
  curves: Curve2D[],
  options: { coincidenceTol?: number } = {}
): Curve2D[] {
  const coincidenceTol = options.coincidenceTol ?? 0.35;
  const semanticPriority: Record<CurveKind, number> = {
    EDGE: 5,
    SECTION_CUT: 4,
    HIDDEN: 3,
    SILHOUETTE: 2,
    TANGENT_EDGE: 1,
    HATCH: 0,
  };

  const sorted = [...curves].sort((a, b) => semanticPriority[b.kind] - semanticPriority[a.kind]);
  const kept: Curve2D[] = [];

  for (const cand of sorted) {
    if (cand.points.length < 2) continue;

    const isRedundant = kept.some((existing) => {
      if (cand.topologyKey && existing.topologyKey && cand.topologyKey === existing.topologyKey) {
        return true;
      }
      if (cand.sourceEdgeId && existing.sourceEdgeId && cand.sourceEdgeId === existing.sourceEdgeId) {
        const disjoint =
          cand.parametricRange &&
          existing.parametricRange &&
          rangesDisjoint(cand.parametricRange, existing.parametricRange);
        if (!disjoint) return true;
      }

      // Never eliminate a sharp EDGE behind a SILHOUETTE or TANGENT_EDGE
      if (cand.kind === 'EDGE' && existing.kind !== 'EDGE') {
        return false;
      }

      const sameClass = cand.kind === existing.kind;
      const hDist = discreteHausdorffDistance(cand.points, existing.points);
      const covA = spatialCoverageRatio(cand.points, existing.points, coincidenceTol);
      const covB = spatialCoverageRatio(existing.points, cand.points, coincidenceTol);

      return sameClass && hDist <= coincidenceTol && covA >= 0.92 && covB >= 0.92;
    });

    if (!isRedundant) {
      kept.push(cand);
    }
  }

  return kept;
}

// ============================================================================
// 5. INTERPRETAZIONE CURVE BILANCIATA & DRAFTING SUPPRESSION
// ============================================================================

export function interpretViewCurvesV3(
  curves: Curve2D[],
  policy: LinePolicyMode,
  options: { minLengthMm?: number } = {}
): Curve2D[] {
  const minRaw = options.minLengthMm ?? 0.05;
  const minFiltered = options.minLengthMm ?? 0.2;
  const valid = curves.filter((c) => c.points.length >= 2 && polylineLength(c.points) > minRaw);
  if (policy === 'raw') return valid;
  if (policy === 'standard') {
    return valid.filter((c) => polylineLength(c.points) >= minFiltered);
  }
  return valid.filter((c) => {
    if (c.kind === 'TANGENT_EDGE' && (c.occlusionScore ?? 0) > 0.85) return false;
    return polylineLength(c.points) >= minFiltered;
  });
}

export function suppressRedundantDraftEntities(
  entities: DraftEntityData[],
  options: { allowRadialDiagonals?: boolean; dedupRadiusTol?: number } = {}
): DraftEntityData[] {
  const allowDiagonals = options.allowRadialDiagonals ?? false;
  const tol = options.dedupRadiusTol ?? 0.5;
  const out: DraftEntityData[] = [];

  for (const ent of entities) {
    if (!allowDiagonals && ent.type === 'CENTERLINE' && ent.geometry.from && ent.geometry.to) {
      continue;
    }

    const dup = out.some((prev) => {
      if (prev.type !== ent.type || prev.view !== ent.view) return false;
      if (prev.featureId && ent.featureId && prev.featureId === ent.featureId) return true;

      if (prev.anchor && ent.anchor) {
        const anchorDist = Math.hypot(prev.anchor.x - ent.anchor.x, prev.anchor.y - ent.anchor.y);
        if (anchorDist > tol) {
          // Entities anchored at distinct coordinates (e.g. different holes of same radius) are NOT duplicates
          return false;
        }
        if (ent.type === 'PITCH_CIRCLE' && typeof prev.radius === 'number' && typeof ent.radius === 'number') {
          return Math.abs(prev.radius - ent.radius) <= tol;
        }
        return true;
      }

      if (typeof prev.radius === 'number' && typeof ent.radius === 'number') {
        return Math.abs(prev.radius - ent.radius) <= tol;
      }
      return false;
    });

    if (!dup) {
      out.push({
        ...ent,
        clipped: ent.type === 'PITCH_CIRCLE' ? false : ent.clipped,
      });
    }
  }

  return out;
}

// ============================================================================
// 6. CROSS-VIEW CONSISTENCY SU FEATURE 3D
// ============================================================================

export function validateCrossViewConsistencyV3(
  views: Partial<Record<StandardViewName, ViewProjectionResult>>,
  modelFeatures3D: Feature3DDescriptor[] = [],
  bboxToleranceMm = 2.5
): { consistent: boolean; warnings: string[] } {
  const warnings: string[] = [];
  const knownFeatureIds = new Set(modelFeatures3D.map((f) => f.id));

  for (const [viewName, res] of Object.entries(views) as Array<[StandardViewName, ViewProjectionResult]>) {
    if (!res?.featureSet || knownFeatureIds.size === 0) continue;
    for (const projId of res.featureSet.projectedFeatureIds) {
      if (!knownFeatureIds.has(projId)) {
        warnings.push(
          `Feature 3D non riconosciuta o assente nel modello in ${viewName}:${projId}`
        );
      }
    }
  }

  const checkBboxPair = (a?: ViewProjectionResult, b?: ViewProjectionResult, label = '') => {
    if (!a?.featureSet || !b?.featureSet) return;
    const wA = a.featureSet.bbox2D.maxX - a.featureSet.bbox2D.minX;
    const hA = a.featureSet.bbox2D.maxY - a.featureSet.bbox2D.minY;
    const wB = b.featureSet.bbox2D.maxX - b.featureSet.bbox2D.minX;
    const hB = b.featureSet.bbox2D.maxY - b.featureSet.bbox2D.minY;

    if (Math.abs(wA - wB) > bboxToleranceMm || Math.abs(hA - hB) > bboxToleranceMm) {
      warnings.push(
        `Ingombro 2D divergente in ${label}: ${a.view} (${wA.toFixed(1)}x${hA.toFixed(1)}) vs ${b.view} (${wB.toFixed(1)}x${hB.toFixed(1)}).`
      );
    }
  };

  checkBboxPair(views.FRONT, views.REAR, 'FRONT ↔ REAR');
  checkBboxPair(views.LEFT, views.RIGHT, 'LEFT ↔ RIGHT');
  checkBboxPair(views.TOP, views.BOTTOM, 'TOP ↔ BOTTOM');

  return {
    consistent: warnings.length === 0,
    warnings,
  };
}

// ============================================================================
// 7. VALIDAZIONE TOPOLOGICA DELLE SEZIONI (validateSectionTopology)
// ============================================================================

export function computeSignedArea2D(pts: Point2D[]): number {
  if (pts.length < 3) return 0;
  let area2 = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area2 += a.x * b.y - b.x * a.y;
  }
  return area2 * 0.5;
}

export function isClosedLoop2D(pts: Point2D[], tol = 0.2): boolean {
  if (pts.length < 3) return false;
  const first = pts[0];
  const last = pts[pts.length - 1];
  return Math.hypot(last.x - first.x, last.y - first.y) <= tol;
}

function segmentsIntersect2D(p1: Point2D, p2: Point2D, q1: Point2D, q2: Point2D): boolean {
  const ccw = (a: Point2D, b: Point2D, c: Point2D) =>
    (c.y - a.y) * (b.x - a.x) - (b.y - a.y) * (c.x - a.x);
  const d1 = ccw(p1, q1, q2);
  const d2 = ccw(p2, q1, q2);
  const d3 = ccw(p1, p2, q1);
  const d4 = ccw(p1, p2, q2);
  return ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) &&
    ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9));
}

export function hasSelfIntersection2D(pts: Point2D[]): boolean {
  const n = pts.length;
  if (n < 4) return false;
  for (let i = 0; i < n - 1; i++) {
    for (let j = i + 2; j < n - 1; j++) {
      // Skip closing wrap segment sharing vertex with i === 0
      if (i === 0 && j >= n - 2 && isClosedLoop2D(pts)) continue;
      if (segmentsIntersect2D(pts[i], pts[i + 1], pts[j], pts[j + 1])) {
        return true;
      }
    }
  }
  return false;
}

function normalizeHatchAngleDeg(deg: number): number {
  let a = deg % 180;
  if (a < 0) a += 180;
  return Number(a.toFixed(3));
}

function pointInLoop2D(pt: Point2D, pts: Point2D[]): boolean {
  if (pts.length < 3) return false;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y;
    const xj = pts[j].x, yj = pts[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function loopCentroid2D(pts: Point2D[]): Point2D {
  if (pts.length === 0) return { x: 0, y: 0 };
  const n = isClosedLoop2D(pts) && pts.length > 3 ? pts.length - 1 : pts.length;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    sx += pts[i].x;
    sy += pts[i].y;
  }
  return { x: sx / n, y: sy / n };
}

export function validateSectionTopology(loops: SectionLoop2D[]): SectionTopologyReport {
  const warnings: string[] = [];
  const negativeAreaIds: string[] = [];
  const selfIntersectingIds: string[] = [];
  const errorCodes = new Set<SectionTopologyErrorCode>();
  let closedLoopsCount = 0;
  let holeIslandsCount = 0;

  const hatchAnglesByBody = new Map<string, number>();
  let hatchConsistent = true;

  if (loops.length === 0) {
    errorCodes.add('SECTION_INVALID_REGION');
    warnings.push('SECTION_INVALID_REGION: Nessun loop chiuso di sezione rilevato.');
  }

  for (const loop of loops) {
    const closed = isClosedLoop2D(loop.points);
    if (closed) {
      closedLoopsCount++;
    } else {
      errorCodes.add('SECTION_OPEN_LOOP');
      warnings.push(`SECTION_OPEN_LOOP: Loop di sezione ${loop.id} aperto o non chiuso entro la tolleranza.`);
    }

    const area = computeSignedArea2D(loop.points);
    if (Math.abs(area) <= 1e-6) {
      errorCodes.add('SECTION_INVALID_REGION');
      warnings.push(`SECTION_INVALID_REGION: Loop di sezione ${loop.id} con area nulla o degenere.`);
    }

    if (loop.isHole) {
      holeIslandsCount++;
    } else if (area < -1e-6) {
      negativeAreaIds.push(loop.id);
      errorCodes.add('SECTION_INVALID_REGION');
      warnings.push(`SECTION_INVALID_REGION: Loop esterno ${loop.id} con orientamento inverso (area negativa ${area.toFixed(3)}).`);
    }

    if (hasSelfIntersection2D(loop.points)) {
      selfIntersectingIds.push(loop.id);
      errorCodes.add('SECTION_SELF_INTERSECTION');
      warnings.push(`SECTION_SELF_INTERSECTION: Loop di sezione ${loop.id} presenta auto-intersezioni.`);
    }

    if (typeof loop.hatchAngleDeg === 'number' && Number.isFinite(loop.hatchAngleDeg)) {
      const bKey = loop.bodyId ?? 'body:0';
      const normAng = normalizeHatchAngleDeg(loop.hatchAngleDeg);
      const prevAng = hatchAnglesByBody.get(bKey);
      if (prevAng === undefined) {
        hatchAnglesByBody.set(bKey, normAng);
      } else {
        const diff = Math.abs(prevAng - normAng);
        const circDiff = Math.min(diff, 180 - diff);
        if (circDiff > 1.0) {
          hatchConsistent = false;
          errorCodes.add('SECTION_INVALID_REGION');
          warnings.push(
            `SECTION_INVALID_REGION: Angolo di tratteggio incoerente per ${bKey} (${prevAng.toFixed(1)}° vs ${normAng.toFixed(1)}°).`
          );
        }
      }
    }
  }

  // Nested loop & island containment validation
  const closedOuterLoops = loops.filter((l) => !l.isHole && isClosedLoop2D(l.points));
  const closedHoleLoops = loops.filter((l) => Boolean(l.isHole) && isClosedLoop2D(l.points));
  let nestedLoopsCount = 0;
  let islandCount = 0;
  let nestedValid = true;

  const boundaryProbe2D = (pts: Point2D[]): Point2D =>
    pts.length >= 2 ? { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 } : loopCentroid2D(pts);

  for (const hLoop of closedHoleLoops) {
    const hArea = Math.abs(computeSignedArea2D(hLoop.points));
    const probe = boundaryProbe2D(hLoop.points);
    const containingOuters = closedOuterLoops.filter(
      (o) => Math.abs(computeSignedArea2D(o.points)) > hArea + 1e-6 && pointInLoop2D(probe, o.points)
    ).length;
    const containingHoles = closedHoleLoops.filter(
      (h) =>
        h.id !== hLoop.id &&
        Math.abs(computeSignedArea2D(h.points)) > hArea + 1e-6 &&
        pointInLoop2D(probe, h.points)
    ).length;
    if (containingOuters === 0) {
      nestedValid = false;
      errorCodes.add('SECTION_INVALID_REGION');
      warnings.push(`SECTION_INVALID_REGION: Cavità/foro ${hLoop.id} esterno al contorno solido di sezione.`);
    } else if (containingOuters > containingHoles) {
      nestedLoopsCount++;
    }
  }

  for (const oLoop of closedOuterLoops) {
    const oArea = Math.abs(computeSignedArea2D(oLoop.points));
    const probe = boundaryProbe2D(oLoop.points);
    const insideHole = closedHoleLoops.some(
      (h) => Math.abs(computeSignedArea2D(h.points)) > oArea + 1e-6 && pointInLoop2D(probe, h.points)
    );
    if (insideHole) {
      islandCount++;
      nestedLoopsCount++;
    }
  }

  const valid =
    loops.length > 0 &&
    closedLoopsCount === loops.length &&
    selfIntersectingIds.length === 0 &&
    negativeAreaIds.length === 0 &&
    hatchConsistent &&
    nestedValid &&
    errorCodes.size === 0;

  return {
    valid,
    closedLoopsCount,
    holeIslandsCount,
    nestedLoopsCount,
    islandCount,
    nestedValid,
    selfIntersectingIds,
    negativeAreaIds,
    hatchConsistent,
    errorCodes: Array.from(errorCodes),
    warnings,
  };
}
