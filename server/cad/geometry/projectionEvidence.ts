import crypto from 'node:crypto';
import type { Curve2D, ProjectedPiece, Semantic, Visibility } from '../types.ts';

export type SourceBackend = 'OCCT_BREP' | 'MESH';

export type GeometryAccuracy =
  | 'EXACT'
  | 'BOUNDED_APPROXIMATION'
  | 'HEURISTIC'
  | 'UNKNOWN';

export type VisibilityStatus =
  | 'VISIBLE'
  | 'HIDDEN'
  | 'UNCERTAIN';

export type CurveTopologicalRole =
  | 'TOPOLOGICAL_EDGE'
  | 'SILHOUETTE'
  | 'TANGENT_EDGE'
  | 'INTERSECTION_CURVE'
  | 'SEAM_EDGE'
  | 'MESH_INTERNAL_EDGE'
  | 'UNKNOWN';

export type ResolutionStatus =
  | 'CERTIFIED_GEOMETRIC'
  | 'APPROXIMATED_IN_TOL'
  | 'AMBIGUOUS'
  | 'UNDETERMINABLE';

export interface Point2D {
  x: number;
  y: number;
}

export type Curve2DPrimitive =
  | { kind: 'LINE'; start: Point2D; end: Point2D }
  | {
      kind: 'ARC';
      center: Point2D;
      radius: number;
      startAngleRad: number;
      endAngleRad: number;
      counterClockwise: boolean;
    }
  | { kind: 'CIRCLE'; center: Point2D; radius: number }
  | {
      kind: 'ELLIPSE';
      center: Point2D;
      majorRadius: number;
      minorRadius: number;
      rotationRad: number;
      startAngleRad: number;
      endAngleRad: number;
    }
  | {
      kind: 'POLYLINE';
      points: Point2D[];
      maxChordalErrorMm: number;
      closed: boolean;
    };

export interface TransformAuditEntry {
  stage: string;
  action: 'KEEP' | 'SPLIT' | 'SUPPRESS' | 'RECLASSIFY' | 'FLAG_UNCERTAIN' | 'MERGE';
  reason: string;
  previousState?: Partial<Omit<ProjectionCurveEvidence, 'auditTrail'>>;
  timestampIso: string;
}

export interface ProjectionCurveEvidence {
  /** ID univoco e deterministico della curva */
  curveId: string;
  /** Eventuale riferimento alla curva padre di Livello 1 (es. dopo SPLIT) */
  parentCurveId?: string;

  sourceBackend: SourceBackend;
  geometryAccuracy: GeometryAccuracy;
  topologicalRole: CurveTopologicalRole;

  /** Provenienza topologica 3D (per le silhouette popolare sempre sourceFaceIds) */
  sourceEdgeIds: string[];
  sourceFaceIds: string[];

  /** Rappresentazione geometrica 2D nel sistema della vista (scala 1:1) */
  geometry: Curve2DPrimitive;

  /** Tolleranza associata in millimetri (null se esatta) */
  toleranceMm: number | null;

  visibilityStatus: VisibilityStatus;
  resolutionStatus: ResolutionStatus;
  classificationReason: string;

  /** Soppressione non distruttiva: la curva resta sempre in memoria per diagnostica */
  suppressed: boolean;
  suppressionReason?: string;

  /** Storico immutabile di ogni stadio successivo all'HLR */
  auditTrail: TransformAuditEntry[];
}

/** Contenitore di Livello 1 (immutabile) */
export interface CertifiedViewGeometry {
  viewId: string;
  modelSignature: string;
  generatedAtIso: string;
  curves: ReadonlyArray<Readonly<ProjectionCurveEvidence>>;
}

/** Contenitore di Livello 2 (derivato e serializzabile) */
export interface TechnicalViewRepresentation {
  viewId: string;
  sourceLevel1Hash: string;
  tolerancePolicySummary: string;
  curves: ProjectionCurveEvidence[];
  diagnostics: ViewDiagnosticsReport;
}

export interface ViewDiagnosticsReport {
  totalLevel1Curves: number;
  visibleCount: number;
  hiddenCount: number;
  uncertainCount: number;
  suppressedCount: number;
  ambiguousCount: number;
  blockedDegradationsCount: number;
  warnings: string[];
}

function freezePoint(p: Point2D): Readonly<Point2D> {
  return Object.freeze({ x: p.x, y: p.y });
}

function freezeGeometry(g: Curve2DPrimitive): Readonly<Curve2DPrimitive> {
  switch (g.kind) {
    case 'LINE':
      return Object.freeze({ kind: 'LINE', start: freezePoint(g.start), end: freezePoint(g.end) });
    case 'ARC':
      return Object.freeze({
        kind: 'ARC',
        center: freezePoint(g.center),
        radius: g.radius,
        startAngleRad: g.startAngleRad,
        endAngleRad: g.endAngleRad,
        counterClockwise: g.counterClockwise,
      });
    case 'CIRCLE':
      return Object.freeze({ kind: 'CIRCLE', center: freezePoint(g.center), radius: g.radius });
    case 'ELLIPSE':
      return Object.freeze({
        kind: 'ELLIPSE',
        center: freezePoint(g.center),
        majorRadius: g.majorRadius,
        minorRadius: g.minorRadius,
        rotationRad: g.rotationRad,
        startAngleRad: g.startAngleRad,
        endAngleRad: g.endAngleRad,
      });
    case 'POLYLINE':
      return Object.freeze({
        kind: 'POLYLINE',
        points: Object.freeze(g.points.map(freezePoint)) as Point2D[],
        maxChordalErrorMm: g.maxChordalErrorMm,
        closed: g.closed,
      });
  }
}

export function cloneEvidenceCurve(c: ProjectionCurveEvidence): ProjectionCurveEvidence {
  let geometry: Curve2DPrimitive;
  switch (c.geometry.kind) {
    case 'LINE':
      geometry = {
        kind: 'LINE',
        start: { x: c.geometry.start.x, y: c.geometry.start.y },
        end: { x: c.geometry.end.x, y: c.geometry.end.y },
      };
      break;
    case 'ARC':
      geometry = {
        kind: 'ARC',
        center: { x: c.geometry.center.x, y: c.geometry.center.y },
        radius: c.geometry.radius,
        startAngleRad: c.geometry.startAngleRad,
        endAngleRad: c.geometry.endAngleRad,
        counterClockwise: c.geometry.counterClockwise,
      };
      break;
    case 'CIRCLE':
      geometry = {
        kind: 'CIRCLE',
        center: { x: c.geometry.center.x, y: c.geometry.center.y },
        radius: c.geometry.radius,
      };
      break;
    case 'ELLIPSE':
      geometry = {
        kind: 'ELLIPSE',
        center: { x: c.geometry.center.x, y: c.geometry.center.y },
        majorRadius: c.geometry.majorRadius,
        minorRadius: c.geometry.minorRadius,
        rotationRad: c.geometry.rotationRad,
        startAngleRad: c.geometry.startAngleRad,
        endAngleRad: c.geometry.endAngleRad,
      };
      break;
    case 'POLYLINE':
      geometry = {
        kind: 'POLYLINE',
        points: c.geometry.points.map((p) => ({ x: p.x, y: p.y })),
        maxChordalErrorMm: c.geometry.maxChordalErrorMm,
        closed: c.geometry.closed,
      };
      break;
  }
  return {
    ...c,
    sourceEdgeIds: [...c.sourceEdgeIds],
    sourceFaceIds: [...c.sourceFaceIds],
    geometry,
    auditTrail: c.auditTrail.map((a) => ({
      ...a,
      ...(a.previousState ? { previousState: { ...a.previousState } } : {}),
    })),
  };
}

export function freezeCertifiedViewGeometry(
  viewId: string,
  modelSignature: string,
  curves: ProjectionCurveEvidence[],
  generatedAtIso = new Date().toISOString()
): CertifiedViewGeometry {
  const frozenCurves = curves.map((raw) => {
    const cloned = cloneEvidenceCurve(raw);
    return Object.freeze({
      ...cloned,
      sourceEdgeIds: Object.freeze([...cloned.sourceEdgeIds]) as string[],
      sourceFaceIds: Object.freeze([...cloned.sourceFaceIds]) as string[],
      geometry: freezeGeometry(cloned.geometry) as Curve2DPrimitive,
      auditTrail: Object.freeze(
        cloned.auditTrail.map((entry) => Object.freeze({ ...entry }))
      ) as TransformAuditEntry[],
    });
  });
  return Object.freeze({
    viewId,
    modelSignature,
    generatedAtIso,
    curves: Object.freeze(frozenCurves),
  });
}

export function hashLevel1Geometry(level1: CertifiedViewGeometry): string {
  const h = crypto.createHash('sha256');
  h.update(`${level1.viewId}|${level1.modelSignature}|${level1.curves.length}`);
  for (const c of level1.curves) {
    h.update(
      `|${c.curveId}:${c.sourceBackend}:${c.geometryAccuracy}:${c.topologicalRole}:${c.visibilityStatus}:${c.sourceEdgeIds.join(',')}:${c.sourceFaceIds.join(',')}`
    );
  }
  return h.digest('hex').slice(0, 16);
}

export function curve2DToEvidencePrimitive(
  g: Curve2D | undefined,
  maxChordalErrorMm = 0.05
): Curve2DPrimitive {
  if (!g) {
    return { kind: 'POLYLINE', points: [], maxChordalErrorMm, closed: false };
  }
  switch (g.kind) {
    case 'LINE':
      return {
        kind: 'LINE',
        start: { x: g.a[0], y: g.a[1] },
        end: { x: g.b[0], y: g.b[1] },
      };
    case 'CIRCLE':
      return {
        kind: 'CIRCLE',
        center: { x: g.center[0], y: g.center[1] },
        radius: g.radius,
      };
    case 'ARC':
      return {
        kind: 'ARC',
        center: { x: g.center[0], y: g.center[1] },
        radius: g.radius,
        startAngleRad: g.start,
        endAngleRad: g.start + g.sweep,
        counterClockwise: g.sweep >= 0,
      };
    case 'ELLIPTIC_ARC': {
      const aLen = Math.hypot(g.a[0], g.a[1]);
      const bLen = Math.hypot(g.b[0], g.b[1]);
      const isAMajor = aLen >= bLen;
      const majorRadius = isAMajor ? aLen : bLen;
      const minorRadius = isAMajor ? bLen : aLen;
      const rotVec = isAMajor ? g.a : g.b;
      const rotationRad = Math.atan2(rotVec[1], rotVec[0]);
      return {
        kind: 'ELLIPSE',
        center: { x: g.center[0], y: g.center[1] },
        majorRadius,
        minorRadius,
        rotationRad,
        startAngleRad: g.start,
        endAngleRad: g.start + g.sweep,
      };
    }
    case 'POLYLINE': {
      const pts = g.points.map(([x, y]) => ({ x, y }));
      const closed =
        g.closed ||
        (pts.length >= 3 &&
          Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) <= 1e-4);
      return {
        kind: 'POLYLINE',
        points: pts,
        maxChordalErrorMm,
        closed,
      };
    }
    case 'BSPLINE': {
      const pts = g.control.map(([x, y]) => ({ x, y }));
      return {
        kind: 'POLYLINE',
        points: pts,
        maxChordalErrorMm,
        closed: Boolean(g.closed || g.periodic),
      };
    }
    case 'RATIONAL_CONIC': {
      return {
        kind: 'POLYLINE',
        points: [
          { x: g.a[0], y: g.a[1] },
          { x: g.control[0], y: g.control[1] },
          { x: g.b[0], y: g.b[1] },
        ],
        maxChordalErrorMm,
        closed: false,
      };
    }
  }
}

export function mapSemanticToTopologicalRole(
  semantic: Semantic,
  sourceKind?: ProjectedPiece['source']['sourceKind']
): CurveTopologicalRole {
  if (semantic === 'PARAMETRIC_SEAM') return 'SEAM_EDGE';
  if (semantic === 'OUTLINE' || sourceKind === 'SILHOUETTE') return 'SILHOUETTE';
  if (semantic === 'FILLET_BOUNDARY' || semantic === 'SMOOTH_TRANSITION') return 'TANGENT_EDGE';
  if (semantic === 'SECTION_CUT' || sourceKind === 'CUT') return 'INTERSECTION_CURVE';
  if (semantic === 'SHARP' || sourceKind === 'EDGE') return 'TOPOLOGICAL_EDGE';
  return 'UNKNOWN';
}

export function mapPieceVisibility(v: Visibility): VisibilityStatus {
  if (v === 'VISIBLE') return 'VISIBLE';
  if (v === 'HIDDEN') return 'HIDDEN';
  return 'UNCERTAIN';
}

/**
 * Constructs an immutable Level 1 CertifiedViewGeometry snapshot directly from raw OCCT HLR
 * pieces BEFORE any seam suppression, coverage merging, or heuristic classification runs.
 */
export function buildCertifiedLevel1GeometryFromPieces(
  viewId: string,
  modelSignature: string,
  rawPieces: ReadonlyArray<ProjectedPiece>,
  maxChordalErrorMm: number,
  backend: SourceBackend = 'OCCT_BREP'
): CertifiedViewGeometry {
  const nowIso = new Date().toISOString();
  const curves: ProjectionCurveEvidence[] = [];

  for (let i = 0; i < rawPieces.length; i++) {
    const p = rawPieces[i];
    const sourceBackend: SourceBackend =
      p.geometryBackend === 'MESH' ? 'MESH' : backend;
    const accKind = p.accuracy?.kind;
    const geometryAccuracy: GeometryAccuracy =
      accKind === 'ANALYTIC'
        ? 'EXACT'
        : accKind === 'BOUNDED' || accKind === 'SAMPLED'
          ? 'BOUNDED_APPROXIMATION'
          : 'UNKNOWN';
    const topologicalRole = mapSemanticToTopologicalRole(p.semantic, p.source?.sourceKind);
    const curveId = p.id || `${viewId}:raw:${i}`;
    const sourceEdgeIds = p.source?.edgeId ? [p.source.edgeId] : [];
    const sourceFaceIds = [...(p.source?.faceIds ?? [])];
    const tolMm =
      geometryAccuracy === 'EXACT'
        ? null
        : p.accuracy?.kind === 'BOUNDED'
          ? p.accuracy.maxDeviationMm
          : maxChordalErrorMm;

    curves.push({
      curveId,
      sourceBackend,
      geometryAccuracy,
      topologicalRole,
      sourceEdgeIds,
      sourceFaceIds,
      geometry: curve2DToEvidencePrimitive(p.geometry[0], tolMm ?? maxChordalErrorMm),
      toleranceMm: tolMm,
      visibilityStatus: mapPieceVisibility(p.visibility),
      resolutionStatus:
        geometryAccuracy === 'EXACT' ? 'CERTIFIED_GEOMETRIC' : 'APPROXIMATED_IN_TOL',
      classificationReason: `Raw ${sourceBackend} HLR output (${p.semantic}, ${p.source.sourceKind})`,
      suppressed: false,
      auditTrail: [
        {
          stage: 'LEVEL1_HLR_CAPTURE',
          action: 'KEEP',
          reason: `Cattura immutabile output grezzo ${sourceBackend} prima di qualsiasi filtro di Livello 2.`,
          timestampIso: nowIso,
        },
      ],
    });
  }

  return freezeCertifiedViewGeometry(viewId, modelSignature, curves, nowIso);
}

/**
 * Estimates maximum chordal deviation (mm) between a sampled 2D polyline and an analytical
 * reference evaluator function evaluated over parameter t in [0, 1].
 */
export function computeMaxChordalErrorMm(
  sampledPoints: ReadonlyArray<Point2D>,
  evalRef: (t: number) => Point2D,
  subSamplesPerSegment = 4
): number {
  if (sampledPoints.length < 2) return 0;
  const nSegs = sampledPoints.length - 1;
  let maxErr = 0;
  for (let i = 0; i < nSegs; i++) {
    const a = sampledPoints[i];
    const b = sampledPoints[i + 1];
    for (let s = 1; s < subSamplesPerSegment; s++) {
      const f = s / subSamplesPerSegment;
      const t = (i + f) / nSegs;
      const exact = evalRef(t);
      const chordX = a.x + (b.x - a.x) * f;
      const chordY = a.y + (b.y - a.y) * f;
      const err = Math.hypot(exact.x - chordX, exact.y - chordY);
      if (err > maxErr) maxErr = err;
    }
  }
  return maxErr;
}
