import type { CurveData, DraftEntityData, FeatureRecord, Vec2 } from '../types.ts';
import type { BrepSurfaceType, CurveCarrierKind, SemanticCurveClass } from './types.ts';

export interface BrepCurveClassificationInput {
  curve: CurveData;
  features?: FeatureRecord[];
  adjacentSurfaces?: BrepSurfaceType[];
  isOuterSilhouette?: boolean;
  isTangency?: boolean;
  isTheoreticalCorner?: boolean;
}

export interface BrepCurveClassificationResult {
  semanticClass: SemanticCurveClass;
  carrier: CurveCarrierKind;
  possibleImpossibleArc: boolean;
  reason: string;
}

export function inferCarrierKind(curve: CurveData): CurveCarrierKind {
  const p = curve.primitive;
  if (p?.type === 'circle') return 'CIRCLE';
  if (p?.type === 'arc') return 'ARC';
  if (p?.type === 'ellipse') return 'ELLIPSE';
  if (p?.type === 'spline') return 'BSPLINE';
  if (curve.points.length === 2) return 'LINE';
  return 'POLYLINE';
}

function segmentsIntersectStrict2D(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const ccw = (p1: Vec2, p2: Vec2, p3: Vec2) =>
    (p3[1] - p1[1]) * (p2[0] - p1[0]) - (p2[1] - p1[1]) * (p3[0] - p1[0]);
  const d1 = ccw(a, b, c);
  const d2 = ccw(a, b, d);
  const d3 = ccw(c, d, a);
  const d4 = ccw(c, d, b);
  return ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6)) &&
    ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6));
}

/**
 * Checks whether an arc/spline curve exhibits an impossible self-crossing or
 * degenerate/collapsed span without analytical provenance backing.
 */
export function isImpossibleProjectedArc(curve: CurveData): boolean {
  const p = curve.primitive;
  if (p?.type === 'arc') {
    if (!Number.isFinite(p.radius) || p.radius <= 0.01) return true;
    const sweep = Math.abs(p.endAngle - p.startAngle);
    if (sweep > Math.PI * 2 + 1e-3 || sweep < 1e-5) return true;
    return false;
  }
  if (p?.type === 'circle' || p?.type === 'ellipse') {
    const r = p.type === 'circle' ? p.radius : Math.min(p.rx, p.ry);
    return !Number.isFinite(r) || r <= 0.01;
  }
  const pts = curve.points;
  if (pts.length >= 4 && pts.length <= 180) {
    // Check non-adjacent self-intersection on unbacked B-Spline / polyline arcs
    const hasEdgeProv = curve.provenance?.sourceEdgeId !== undefined || (curve.provenance?.sourceFaceIds?.length ?? 0) > 0;
    const isClosed =
      Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) <= 1e-4;
    if (!hasEdgeProv) {
      for (let i = 0; i + 1 < pts.length; i++) {
        for (let j = i + 2; j + 1 < pts.length; j++) {
          if (isClosed && i === 0 && j + 1 === pts.length - 1) continue;
          if (segmentsIntersectStrict2D(pts[i], pts[i + 1], pts[j], pts[j + 1])) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

/**
 * Classifies ISO drafting entities into AXIS / CENTERMARK / SECTION_CUT semantic classes.
 */
export function classifyDraftEntitySemantic(entity: DraftEntityData): SemanticCurveClass {
  if (entity.kind === 'CENTERMARK') return 'CENTERMARK';
  if (entity.kind === 'HATCH') return 'SECTION_CUT';
  return 'AXIS';
}

/**
 * Part 2 & 12 — B-Rep Curve Classifier:
 * Assigns exact 11-class SemanticCurveClass from B-Rep provenance
 * (`sourceEdgeId`, `sourceFaceIds`), associated feature types (`cylinder`, `cone`, `fillet`),
 * surface smoothness (`TANGENT_EDGE` vs `TANGENT_FILLET`), theoretical corners, and visibility.
 */
export function classifyBrepCurve(input: BrepCurveClassificationInput): BrepCurveClassificationResult {
  const { curve, features = [], adjacentSurfaces = [], isOuterSilhouette = false } = input;
  const carrier = inferCarrierKind(curve);
  const impossible = isImpossibleProjectedArc(curve);

  if (curve.kind === 'CUT') {
    return {
      semanticClass: 'SECTION_CUT',
      carrier,
      possibleImpossibleArc: impossible,
      reason: 'Contorno generato dal piano di taglio della sezione (ISO 128-50)',
    };
  }

  const meta = curve.tangentMeta ?? curve.piece?.tangentMeta;
  const provFeatIds = curve.provenance?.featureIds ?? (curve.provenance?.featureId ? [curve.provenance.featureId] : []);
  const matchedFeatures = features.filter((f) => provFeatIds.includes(f.id));
  const hasFilletFeature =
    matchedFeatures.some((f) => f.kind === 'fillet') || adjacentSurfaces.includes('BLEND_FILLET');
  const hasCurvedSurface =
    matchedFeatures.some((f) => f.kind === 'cylinder' || f.kind === 'cone') ||
    adjacentSurfaces.some((s) => s === 'CYLINDER' || s === 'CONE' || s === 'SPHERE' || s === 'TORUS');

  if (input.isTheoreticalCorner) {
    return {
      semanticClass: 'VISIBLE_THEORETICAL_INTERSECTION',
      carrier,
      possibleImpossibleArc: impossible,
      reason: 'Intersezione teorica visibile di raccordi/facce non spigolo vivo',
    };
  }

  const isHidden = curve.visibility === 'HIDDEN';

  // Preserve authentic silhouettes first — a fillet surface silhouette is STILL a silhouette, never a tangent line!
  if (
    meta?.isSilhouette ||
    meta?.geometryRole === 'SILHOUETTE' ||
    curve.kind === 'OUTLINE' ||
    curve.piece?.semantic === 'OUTLINE' ||
    curve.piece?.source.sourceKind === 'SILHOUETTE'
  ) {
    return {
      semanticClass: isHidden ? 'HIDDEN_SILHOUETTE' : 'VISIBLE_SILHOUETTE',
      carrier,
      possibleImpossibleArc: impossible,
      reason: 'Silhouette apparente autentica preservata dalla soppressione tangenze',
    };
  }

  // Preserve certified G0 sharp edges even when adjacent to a fillet feature
  if (
    meta?.geometryRole === 'SHARP_EDGE' &&
    meta.continuity === 'G0' &&
    meta.classificationCertified
  ) {
    return {
      semanticClass: isHidden ? 'HIDDEN_SHARP_EDGE' : 'VISIBLE_SHARP_EDGE',
      carrier,
      possibleImpossibleArc: impossible,
      reason: 'Spigolo vivo B-Rep certificato (discontinuità G0)',
    };
  }

  const isSmoothTransition =
    meta?.geometryRole === 'TANGENT_EDGE' ||
    curve.piece?.semantic === 'SMOOTH_TRANSITION' ||
    (input.isTangency === true && !hasFilletFeature && curve.kind !== 'TANGENT_FILLET');
  if (isSmoothTransition && curve.kind !== 'TANGENT_FILLET') {
    return {
      semanticClass: 'TANGENT_EDGE',
      carrier,
      possibleImpossibleArc: impossible,
      reason: `Spigolo liscio di tangenza ${meta?.continuity ?? 'G1'} tra superfici adiacenti`,
    };
  }

  if (
    curve.kind === 'TANGENT_FILLET' ||
    meta?.geometryRole === 'TANGENT_EDGE' ||
    input.isTangency ||
    (hasFilletFeature && meta?.continuity !== 'G0' && meta?.classificationCertified !== false)
  ) {
    return {
      semanticClass: 'TANGENT_FILLET',
      carrier,
      possibleImpossibleArc: impossible,
      reason: `Linea di tangenza ${meta?.continuity ?? 'G1'} su raccordo/blend (mai spigolo vivo)`,
    };
  }

  const isConfirmedBrepSharpEdge =
    curve.piece?.source.sourceKind === 'EDGE' &&
    curve.piece?.semantic === 'SHARP' &&
    curve.kind === 'SHARP';
  const isSilhouetteSource =
    curve.provenance?.semanticCategory === 'SILHOUETTE' ||
    (!isConfirmedBrepSharpEdge && curve.provenance?.sourceEdgeId === undefined && hasCurvedSurface);

  if (isHidden) {
    if (isSilhouetteSource) {
      return {
        semanticClass: 'HIDDEN_SILHOUETTE',
        carrier,
        possibleImpossibleArc: impossible,
        reason: 'Silhouette generatrice nascosta di superficie curva',
      };
    }
    return {
      semanticClass: 'HIDDEN_SHARP_EDGE',
      carrier,
      possibleImpossibleArc: impossible,
      reason: 'Spigolo vivo B-Rep occluso nella vista',
    };
  }

  if (isOuterSilhouette || curve.piece?.protectedBoundary) {
    if (isSilhouetteSource) {
      return {
        semanticClass: 'VISIBLE_SILHOUETTE',
        carrier,
        possibleImpossibleArc: impossible,
        reason: 'Silhouette apparente visibile di superficie cilindrica/conica/toroidale',
      };
    }
    return {
      semanticClass: 'VISIBLE_OUTLINE',
      carrier,
      possibleImpossibleArc: impossible,
      reason: 'Contorno esterno principale visibile',
    };
  }

  if (isSilhouetteSource) {
    return {
      semanticClass: 'VISIBLE_SILHOUETTE',
      carrier,
      possibleImpossibleArc: impossible,
      reason: 'Generatrice visibile di superficie curva',
    };
  }

  return {
    semanticClass: 'VISIBLE_SHARP_EDGE',
    carrier,
    possibleImpossibleArc: impossible,
    reason: 'Spigolo vivo B-Rep visibile (discontinuità G0)',
  };
}

/**
 * Enriches an array of CurveData in-place / non-destructively with Next-Gen semantic metadata.
 */
export function enrichCurvesWithSemantics(
  curves: CurveData[],
  features: FeatureRecord[] = []
): Array<CurveData & { semanticClass: SemanticCurveClass; carrierKind: CurveCarrierKind }> {
  return curves.map((c, idx) => {
    const cls = classifyBrepCurve({ curve: c, features });
    let polyLen = 0;
    for (let k = 0; k + 1 < c.points.length; k++) {
      polyLen += Math.hypot(
        c.points[k + 1][0] - c.points[k][0],
        c.points[k + 1][1] - c.points[k][1]
      );
    }
    const provenance = c.provenance ?? {
      curveId: `ng_${idx}`,
      sourceFaceIds: [],
      semanticCategory: (
        cls.semanticClass === 'SECTION_CUT'
          ? 'SECTION_CUT'
          : cls.semanticClass === 'TANGENT_FILLET' || cls.semanticClass === 'TANGENT_EDGE'
            ? 'TANGENT_FILLET'
            : cls.semanticClass.includes('SILHOUETTE')
              ? 'SILHOUETTE'
              : cls.semanticClass.startsWith('HIDDEN')
                ? 'HIDDEN_EDGE'
                : 'SHARP_EDGE'
      ) as NonNullable<CurveData['provenance']>['semanticCategory'],
      arcLengthMm: polyLen,
      coincidenceState: 'unique' as const,
    };
    return {
      ...c,
      provenance: {
        ...provenance,
        nextGenSemantic: cls.semanticClass,
        carrierKind: cls.carrier,
      },
      semanticClass: cls.semanticClass,
      carrierKind: cls.carrier,
    };
  });
}
