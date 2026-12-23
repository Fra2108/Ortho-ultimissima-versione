import type {
  CurveData,
  CurvePrimitive,
  CurveProvenance,
  DraftEntityData,
  ProjectedPiece,
  RuleDiagnosticRecord,
  Vec2,
  ViewFrame,
} from './types.ts';
import type { RenderingStyle, TangentEdgeMetadata } from './nextgen/tangentPolicy.ts';
import type { ConeFeature, CylinderFeature } from './stepLoader.ts';
import { add3, dot3, mul3, sub3 } from './frames.ts';
import { deriveTolerances, type ProjectionTolerances } from './tolerances.ts';
import { curve2DLength, curveDataToCurve2D } from './geometry/exactCurve.ts';
import { auditProjectedTopology } from './geometry/topologyGraph.ts';

export type RelevanceMode = 'intelligent' | 'raw';

export type ViewRegime = 'clean' | 'moderate' | 'complex_elevation' | 'rear_eclipsed_end';

export interface CurveRelevanceReport {
  index: number;
  kind: CurveData['kind'];
  visibility: CurveData['visibility'];
  lengthMm: number;
  isClosed: boolean;
  onOuterPerimeter: boolean;
  matchesAnalyticalFeature: boolean;
  geometricScore: number;
  graphicalScore: number;
  informationalScore: number;
  relevanceScore: number;
  keep: boolean;
  reason: string;
}

export interface ViewInterpretationStats {
  input_count: number;
  retained_count: number;
  omitted_count: number;
  omitted_visible_count: number;
  omitted_hidden_count: number;
  omitted_tangent_or_fillet: number;
  omitted_micro_fragment: number;
  omitted_double_line_crowding: number;
  omitted_hidden_clutter: number;
  view_regime: ViewRegime;
}

export interface ViewInterpretationResult {
  curves: CurveData[];
  reports: CurveRelevanceReport[];
  stats: ViewInterpretationStats;
}

export interface InterpretViewOptions {
  cylinders?: CylinderFeature[];
  cones?: ConeFeature[];
  viewFrame?: ViewFrame;
  mode?: RelevanceMode;
  section?: boolean;
  tol?: ProjectionTolerances;
  viewName?: string;
  reclassify?: (pts: Vec2[]) => CurvePrimitive | undefined;
}

const TWO_PI = Math.PI * 2;

function clamp(lo: number, val: number, hi: number): number {
  return Math.max(lo, Math.min(hi, val));
}

function projPt2(p: [number, number, number], vf: ViewFrame): Vec2 {
  const d = sub3(p, vf.origin);
  return [dot3(d, vf.right), dot3(d, vf.up)];
}

export function curveLengthMm(c: CurveData): number {
  const p = c.primitive;
  if (p) {
    if (p.type === 'circle') return TWO_PI * p.radius;
    if (p.type === 'arc') {
      const sweep = p.ccw
        ? ((p.endAngle - p.startAngle) % TWO_PI + TWO_PI) % TWO_PI
        : ((p.startAngle - p.endAngle) % TWO_PI + TWO_PI) % TWO_PI;
      if (sweep < 1e-4) {
        const isClosedLoop =
          c.points.length >= 6 &&
          Math.hypot(c.points[0][0] - c.points[c.points.length - 1][0], c.points[0][1] - c.points[c.points.length - 1][1]) < 0.05;
        return isClosedLoop ? TWO_PI * p.radius : 0;
      }
      return p.radius * sweep;
    }
    if (p.type === 'ellipse') {
      const h = Math.pow((p.rx - p.ry) / Math.max(1e-6, p.rx + p.ry), 2);
      const perim = Math.PI * (p.rx + p.ry) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
      if (p.isFull) return perim;
      const sweep = p.ccw
        ? ((p.endAngle - p.startAngle) % TWO_PI + TWO_PI) % TWO_PI
        : ((p.startAngle - p.endAngle) % TWO_PI + TWO_PI) % TWO_PI;
      return perim * (sweep / TWO_PI);
    }
  }
  let len = 0;
  for (let i = 1; i < c.points.length; i++) {
    len += Math.hypot(c.points[i][0] - c.points[i - 1][0], c.points[i][1] - c.points[i - 1][1]);
  }
  return len;
}

export function isClosedCurve(c: CurveData): boolean {
  if (c.primitive?.type === 'circle') return true;
  if (c.primitive?.type === 'ellipse' && c.primitive.isFull) return true;
  if (c.primitive?.type === 'spline') return Boolean(c.primitive.closed);
  if (c.points.length < 3) return false;
  const first = c.points[0];
  const last = c.points[c.points.length - 1];
  return Math.hypot(first[0] - last[0], first[1] - last[1]) <= 0.08;
}

function curveBounds(c: CurveData): [number, number, number, number] {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of c.points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

function isStraightAxisAligned(c: CurveData): boolean {
  if (c.primitive && c.primitive.type !== 'spline') return false;
  if (c.points.length !== 2) return false;
  const dx = Math.abs(c.points[1][0] - c.points[0][0]);
  const dy = Math.abs(c.points[1][1] - c.points[0][1]);
  const len = Math.hypot(dx, dy);
  if (len < 1e-5) return false;
  return dx / len <= 0.035 || dy / len <= 0.035;
}

/**
 * Heals HLR micro-gaps (<= gapTol) between smooth/collinear open curve tips of the same
 * (kind, visibility) tier before relevance scoring, so fragmented real silhouettes become
 * whole continuous curves while genuinely isolated tangent ticks stay short.
 */
export function healMicroGaps(
  curves: CurveData[],
  gapTol = 0.2,
  reclassify?: (pts: Vec2[]) => CurvePrimitive | undefined,
  tol?: ProjectionTolerances
): CurveData[] {
  if (curves.length < 2) return curves;

  const minBridgeDist = Math.max(0.015, (tol?.eps_p ?? 0.04) * 0.35);
  const straightDotMin = Math.cos(Math.max(tol?.eps_theta ?? 0.035, 0.26));

  const passthrough: CurveData[] = [];
  const openItems: Array<{
    pts: Vec2[];
    kind: CurveData['kind'];
    visibility: CurveData['visibility'];
    hasExplicitArc: boolean;
    wasStitched: boolean;
    origPrim?: CurvePrimitive;
    provenance?: CurveProvenance;
    piece?: ProjectedPiece;
    uncertainty?: boolean;
    tangentMeta?: TangentEdgeMetadata;
    renderingStyle?: RenderingStyle;
  }> = [];

  for (const c of curves) {
    if (
      c.kind === 'CUT' ||
      c.primitive?.type === 'circle' ||
      (c.primitive?.type === 'ellipse' && c.primitive.isFull) ||
      isClosedCurve(c) ||
      c.points.length < 2
    ) {
      passthrough.push(c);
    } else {
      openItems.push({
        pts: c.points.map((p) => [p[0], p[1]]),
        kind: c.kind,
        visibility: c.visibility,
        hasExplicitArc: c.primitive?.type === 'arc' || c.primitive?.type === 'ellipse',
        wasStitched: false,
        origPrim: c.primitive,
        provenance: c.provenance,
        piece: c.piece,
        uncertainty: c.uncertainty,
        tangentMeta: c.tangentMeta ?? c.piece?.tangentMeta,
        renderingStyle: c.renderingStyle ?? c.piece?.renderingStyle,
      });
    }
  }

  const tipDirOut = (pts: Vec2[], atEnd: boolean): Vec2 | null => {
    const p0 = atEnd ? pts[pts.length - 2] : pts[1];
    const p1 = atEnd ? pts[pts.length - 1] : pts[0];
    const dx = p1[0] - p0[0];
    const dy = p1[1] - p0[1];
    const l = Math.hypot(dx, dy);
    return l > 1e-6 ? [dx / l, dy / l] : null;
  };

  let changed = true;
  let guard = 0;
  while (changed && guard++ < openItems.length + 4) {
    changed = false;
    for (let i = 0; i < openItems.length; i++) {
      const a = openItems[i];
      if (a.pts.length < 2) continue;

      for (const aAtEnd of [true, false]) {
        const tipA = aAtEnd ? a.pts[a.pts.length - 1] : a.pts[0];
        const dirA = tipDirOut(a.pts, aAtEnd);
        if (!dirA) continue;

        let bestJ = -1;
        let bestBStart = true;
        let bestDist = gapTol;
        let closeMatchCount = 0;

        for (let j = 0; j < openItems.length; j++) {
          if (j === i) continue;
          const b = openItems[j];
          if (b.kind !== a.kind || b.visibility !== a.visibility || b.pts.length < 2) continue;

          // Phase 3 rule: NEVER stitch curves solely by spatial proximity across different topological edges or disjoint faces.
          const edgeA = a.piece?.source.edgeId ?? (a.provenance?.sourceEdgeId !== undefined ? `edge:${a.provenance.sourceEdgeId}` : undefined);
          const edgeB = b.piece?.source.edgeId ?? (b.provenance?.sourceEdgeId !== undefined ? `edge:${b.provenance.sourceEdgeId}` : undefined);
          if (edgeA && edgeB && edgeA !== edgeB) continue;

          const facesA = a.provenance?.sourceFaceIds ?? [];
          const facesB = b.provenance?.sourceFaceIds ?? [];
          if (!edgeA && !edgeB && facesA.length > 0 && facesB.length > 0) {
            const setA = new Set(facesA);
            const hasSharedFace = facesB.some((fid) => setA.has(fid));
            if (!hasSharedFace) continue;
          }

          for (const bAtStart of [true, false]) {
            const tipB = bAtStart ? b.pts[0] : b.pts[b.pts.length - 1];
            const dist = Math.hypot(tipB[0] - tipA[0], tipB[1] - tipA[1]);
            // Only bridge genuine micro-gaps (> minBridgeDist) — touching vertices are intentional primitive joints
            if (dist <= minBridgeDist || dist > gapTol) continue;
            // Never stitch an explicit arc/ellipse onto a 2-point straight segment
            const aStraight = a.pts.length === 2 && !a.hasExplicitArc;
            const bStraight = b.pts.length === 2 && !b.hasExplicitArc;
            if ((aStraight && b.hasExplicitArc) || (bStraight && a.hasExplicitArc)) continue;

            // Tangent direction entering B from the junction
            const bNext = bAtStart ? b.pts[1] : b.pts[b.pts.length - 2];
            const bdx = bNext[0] - tipB[0];
            const bdy = bNext[1] - tipB[1];
            const bl = Math.hypot(bdx, bdy);
            if (bl < 1e-6) continue;
            const dot = dirA[0] * (bdx / bl) + dirA[1] * (bdy / bl);
            const minDot = aStraight && bStraight ? straightDotMin : 0.88;
            if (dot < minDot) continue;

            closeMatchCount++;
            if (dist < bestDist) {
              bestDist = dist;
              bestJ = j;
              bestBStart = bAtStart;
            }
          }
        }

        if (bestJ >= 0 && closeMatchCount === 1) {
          const b = openItems[bestJ];
          const bPts = bestBStart ? b.pts : [...b.pts].reverse();
          const joinedB = bestDist <= 0.03 ? bPts.slice(1) : bPts;
          if (aAtEnd) {
            a.pts = [...a.pts, ...joinedB];
          } else {
            a.pts = [...[...joinedB].reverse(), ...a.pts];
          }
          a.hasExplicitArc = a.hasExplicitArc || b.hasExplicitArc;
          a.wasStitched = true;
          a.uncertainty = Boolean(a.uncertainty || b.uncertainty);
          if (a.piece && b.piece) {
            const faceSet = new Set([...a.piece.source.faceIds, ...b.piece.source.faceIds]);
            const featSet = new Set([...a.piece.source.featureIds, ...b.piece.source.featureIds]);
            a.piece = {
              ...a.piece,
              source: {
                ...a.piece.source,
                faceIds: [...faceSet],
                featureIds: [...featSet],
              },
              sourceRefs: [...(a.piece.sourceRefs ?? [a.piece.source]), ...(b.piece.sourceRefs ?? [b.piece.source])],
            };
          } else if (!a.piece && b.piece) {
            a.piece = b.piece;
          }
          if (a.tangentMeta && b.tangentMeta) {
            const keepA =
              a.tangentMeta.isSilhouette ||
              (!b.tangentMeta.isSilhouette && a.tangentMeta.geometryRole !== 'TANGENT_EDGE');
            const base = keepA ? a.tangentMeta : b.tangentMeta;
            a.tangentMeta = {
              ...base,
              sourceFaceIds: Array.from(new Set([...a.tangentMeta.sourceFaceIds, ...b.tangentMeta.sourceFaceIds])),
              isSilhouette: a.tangentMeta.isSilhouette || b.tangentMeta.isSilhouette,
              isTrueGeometricBoundary: a.tangentMeta.isTrueGeometricBoundary || b.tangentMeta.isTrueGeometricBoundary,
              classificationCertified: a.tangentMeta.classificationCertified && b.tangentMeta.classificationCertified,
              ...(a.tangentMeta.visibility === 'UNCERTAIN' || b.tangentMeta.visibility === 'UNCERTAIN'
                ? { visibility: 'UNCERTAIN' as const }
                : {}),
            };
          } else if (!a.tangentMeta && b.tangentMeta) {
            a.tangentMeta = b.tangentMeta;
          }
          if (a.provenance || b.provenance) {
            const faces = new Set<number>([
              ...(a.provenance?.sourceFaceIds ?? []),
              ...(b.provenance?.sourceFaceIds ?? []),
            ]);
            const feats = new Set<string>([
              ...(a.provenance?.featureIds ?? (a.provenance?.featureId ? [a.provenance.featureId] : [])),
              ...(b.provenance?.featureIds ?? (b.provenance?.featureId ? [b.provenance.featureId] : [])),
            ]);
            a.provenance = {
              curveId: a.provenance?.curveId ?? b.provenance?.curveId ?? `healed_${i}`,
              sourceEdgeId: a.provenance?.sourceEdgeId ?? b.provenance?.sourceEdgeId,
              sourceFaceIds: Array.from(faces),
              ...(feats.size > 0 ? { featureIds: Array.from(feats), featureId: Array.from(feats)[0] } : {}),
              semanticCategory: a.provenance?.semanticCategory ?? b.provenance?.semanticCategory ?? 'SHARP_EDGE',
              arcLengthMm: (a.provenance?.arcLengthMm ?? 0) + (b.provenance?.arcLengthMm ?? 0),
              coincidenceState: 'merged',
            };
          }
          openItems.splice(bestJ, 1);
          changed = true;
          break;
        }
      }
      if (changed) break;
    }
  }

  const healed: CurveData[] = [...passthrough];
  for (const item of openItems) {
    // Only snap-close genuinely coincident endpoints (tight tolerance) to avoid artificial closing diagonals
    const closeTol = Math.min(gapTol, Math.max(0.02, tol?.eps_p ?? 0.04));
    const endDist = Math.hypot(item.pts[0][0] - item.pts[item.pts.length - 1][0], item.pts[0][1] - item.pts[item.pts.length - 1][1]);
    const closed = item.pts.length >= 4 && endDist <= closeTol;
    if (closed) {
      item.pts[item.pts.length - 1] = [item.pts[0][0], item.pts[0][1]];
    }
    const isStraight = item.pts.length === 2;
    if (!item.wasStitched) {
      healed.push({
        points: item.pts,
        kind: item.kind,
        visibility: item.visibility,
        ...(item.uncertainty ? { uncertainty: true } : {}),
        ...(item.origPrim ? { primitive: item.origPrim } : {}),
        ...(item.provenance ? { provenance: item.provenance } : {}),
        ...(item.piece ? { piece: item.piece } : {}),
        ...(item.tangentMeta ? { tangentMeta: item.tangentMeta } : {}),
        ...(item.renderingStyle ? { renderingStyle: item.renderingStyle } : {}),
      });
    } else {
      const prim = isStraight
        ? undefined
        : reclassify?.(item.pts) ?? (item.hasExplicitArc || closed ? { type: 'spline', closed } : undefined);
      const rebuiltCurve: CurveData = {
        points: item.pts,
        kind: item.kind,
        visibility: item.visibility,
        ...(item.uncertainty ? { uncertainty: true } : {}),
        ...(prim ? { primitive: prim } : {}),
        ...(item.provenance ? { provenance: item.provenance } : {}),
        ...(item.tangentMeta ? { tangentMeta: item.tangentMeta } : {}),
        ...(item.renderingStyle ? { renderingStyle: item.renderingStyle } : {}),
      };
      if (item.piece) {
        const g2 = curveDataToCurve2D(rebuiltCurve.points, rebuiltCurve.primitive);
        rebuiltCurve.piece = {
          ...item.piece,
          geometry: [g2],
          lengthMm: curve2DLength(g2),
          coverage: { state: 'PARTIAL', by: item.piece.coverage.by },
        };
      }
      healed.push(rebuiltCurve);
    }
  }
  return healed;
}

interface Seg2D {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  curveIdx: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Ray-tests sample points along each VISIBLE curve along +/- local normal to determine whether
 * the curve borders unobstructed exterior free space (i.e., forms the outer silhouette perimeter).
 */
function computeOuterPerimeterFlags(curves: CurveData[]): boolean[] {
  const flags = new Array<boolean>(curves.length).fill(false);
  const visSegs: Seg2D[] = [];

  for (let ci = 0; ci < curves.length; ci++) {
    const c = curves[ci];
    if (c.visibility !== 'VISIBLE') continue;
    for (let i = 0; i + 1 < c.points.length; i++) {
      const a = c.points[i];
      const b = c.points[i + 1];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-5) continue;
      visSegs.push({
        ax: a[0],
        ay: a[1],
        bx: b[0],
        by: b[1],
        curveIdx: ci,
        minX: Math.min(a[0], b[0]),
        minY: Math.min(a[1], b[1]),
        maxX: Math.max(a[0], b[0]),
        maxY: Math.max(a[1], b[1]),
      });
    }
  }

  if (visSegs.length === 0) return flags;

  const rayClearToInfinity = (ox: number, oy: number, dx: number, dy: number, ignoreIdx: number): boolean => {
    for (let i = 0; i < visSegs.length; i++) {
      const s = visSegs[i];
      if (s.curveIdx === ignoreIdx) continue;
      if (dx > 0 && s.maxX < ox - 1e-4) continue;
      if (dx < 0 && s.minX > ox + 1e-4) continue;
      if (dy > 0 && s.maxY < oy - 1e-4) continue;
      if (dy < 0 && s.minY > oy + 1e-4) continue;

      const sx = s.bx - s.ax;
      const sy = s.by - s.ay;
      const denom = dx * sy - dy * sx;
      if (Math.abs(denom) <= 1e-9) continue;
      const qx = s.ax - ox;
      const qy = s.ay - oy;
      const t = (qx * sy - qy * sx) / denom;
      const u = (qx * dy - qy * dx) / denom;
      if (t > 0.006 && u >= -1e-4 && u <= 1 + 1e-4) {
        return false;
      }
    }
    return true;
  };

  for (let ci = 0; ci < curves.length; ci++) {
    const c = curves[ci];
    if (c.kind === 'CUT') {
      flags[ci] = true;
      continue;
    }
    if (c.visibility !== 'VISIBLE' || c.points.length < 2) continue;

    // Sample up to 5 segments evenly across the curve
    const segCount = c.points.length - 1;
    const step = Math.max(1, Math.floor(segCount / 5));
    let onBorder = false;
    for (let si = 0; si < segCount && !onBorder; si += step) {
      const p0 = c.points[si];
      const p1 = c.points[si + 1];
      const tx = p1[0] - p0[0];
      const ty = p1[1] - p0[1];
      const tl = Math.hypot(tx, ty);
      if (tl < 1e-4) continue;
      const nx = -ty / tl;
      const ny = tx / tl;
      const mx = (p0[0] + p1[0]) * 0.5;
      const my = (p0[1] + p1[1]) * 0.5;
      if (
        rayClearToInfinity(mx + nx * 0.004, my + ny * 0.004, nx, ny, ci) ||
        rayClearToInfinity(mx - nx * 0.004, my - ny * 0.004, -nx, -ny, ci)
      ) {
        onBorder = true;
      }
    }
    flags[ci] = onBorder;
  }

  return flags;
}

interface ProjectedAnalytical {
  kind: 'axial_circle' | 'side_axis';
  center?: Vec2;
  radius: number;
  isBore: boolean;
  isFull: boolean;
  isSmallChamferCone?: boolean;
  a?: Vec2;
  b?: Vec2;
}

function buildProjectedAnalyticalFeatures(
  cylinders: CylinderFeature[],
  cones: ConeFeature[],
  vf?: ViewFrame
): ProjectedAnalytical[] {
  if (!vf) return [];
  const out: ProjectedAnalytical[] = [];
  for (const cyl of cylinders) {
    const cosAx = Math.abs(dot3(cyl.axisDir, vf.view_direction));
    if (cosAx >= 0.995) {
      out.push({
        kind: 'axial_circle',
        center: projPt2(cyl.axisPoint, vf),
        radius: cyl.radius,
        isBore: cyl.isBore,
        isFull: cyl.isFull,
      });
    } else if (cosAx < 0.25 && cyl.isFull) {
      const a = projPt2(add3(cyl.axisPoint, mul3(cyl.axisDir, cyl.sMin)), vf);
      const b = projPt2(add3(cyl.axisPoint, mul3(cyl.axisDir, cyl.sMax)), vf);
      out.push({
        kind: 'side_axis',
        a,
        b,
        radius: cyl.radius,
        isBore: cyl.isBore,
        isFull: cyl.isFull,
      });
    }
  }
  for (const cone of cones) {
    const cosAx = Math.abs(dot3(cone.axisDir, vf.view_direction));
    const axialSpan = Math.abs(cone.sMax - cone.sMin);
    const radialSpan = Math.abs(cone.rMax - cone.rMin);
    const isSmallChamfer = axialSpan < 2.2 && radialSpan < 2.2;
    if (cosAx >= 0.995) {
      const c2 = projPt2(cone.axisPoint, vf);
      out.push({
        kind: 'axial_circle',
        center: c2,
        radius: cone.rMin,
        isBore: cone.isBore,
        isFull: cone.isFull,
        isSmallChamferCone: isSmallChamfer,
      });
      out.push({
        kind: 'axial_circle',
        center: c2,
        radius: cone.rMax,
        isBore: cone.isBore,
        isFull: cone.isFull,
        isSmallChamferCone: isSmallChamfer,
      });
    }
  }
  return out;
}

function checkMatchesAnalytical(c: CurveData, features: ProjectedAnalytical[]): { matched: boolean; isCylinder: boolean; isBore: boolean; isChamferCone: boolean } {
  if (features.length === 0) return { matched: false, isCylinder: false, isBore: false, isChamferCone: false };

  const prim = c.primitive;
  if (prim?.type === 'circle' || prim?.type === 'arc') {
    let bestCyl = false;
    let bestBore = false;
    let bestChamfer = false;
    let any = false;
    for (const f of features) {
      if (f.kind !== 'axial_circle' || !f.center) continue;
      if (
        Math.hypot(f.center[0] - prim.center[0], f.center[1] - prim.center[1]) <= 0.35 &&
        Math.abs(f.radius - prim.radius) <= Math.max(0.22, prim.radius * 0.022)
      ) {
        any = true;
        if (!f.isSmallChamferCone) bestCyl = true;
        else bestChamfer = true;
        if (f.isBore) bestBore = true;
      }
    }
    return { matched: any, isCylinder: bestCyl, isBore: bestBore, isChamferCone: bestChamfer && !bestCyl };
  }

  if (c.points.length === 2) {
    const p0 = c.points[0];
    const p1 = c.points[1];
    const dx = p1[0] - p0[0];
    const dy = p1[1] - p0[1];
    const len = Math.hypot(dx, dy);
    if (len < 0.2) return { matched: false, isCylinder: false, isBore: false, isChamferCone: false };
    const ux = dx / len;
    const uy = dy / len;
    for (const f of features) {
      if (f.kind !== 'side_axis' || !f.a || !f.b) continue;
      const adx = f.b[0] - f.a[0];
      const ady = f.b[1] - f.a[1];
      const alen = Math.hypot(adx, ady);
      if (alen < 0.5) continue;
      const aux = adx / alen;
      const auy = ady / alen;
      if (Math.abs(ux * aux + uy * auy) < 0.992) continue;
      const nx = -auy;
      const ny = aux;
      const dPerp = Math.abs(nx * (p0[0] - f.a[0]) + ny * (p0[1] - f.a[1]));
      if (Math.abs(dPerp - f.radius) <= 0.35) {
        const s0 = aux * (p0[0] - f.a[0]) + auy * (p0[1] - f.a[1]);
        const s1 = aux * (p1[0] - f.a[0]) + auy * (p1[1] - f.a[1]);
        const ov = Math.min(alen, Math.max(s0, s1)) - Math.max(0, Math.min(s0, s1));
        if (ov >= Math.min(len * 0.5, 1.5)) {
          return { matched: true, isCylinder: true, isBore: f.isBore, isChamferCone: false };
        }
      }
    }
  }

  return { matched: false, isCylinder: false, isBore: false, isChamferCone: false };
}

/**
 * Evaluates the geometric, graphical, and informational relevance of every single curve
 * in an orthogonal projection view, omitting non-essential lines cleanly.
 */
export function interpretViewCurves(
  inputCurves: CurveData[],
  options: InterpretViewOptions = {}
): ViewInterpretationResult {
  const mode = options.mode ?? 'intelligent';
  if (mode === 'raw' || inputCurves.length === 0) {
    return {
      curves: inputCurves,
      reports: inputCurves.map((c, idx) => ({
        index: idx,
        kind: c.kind,
        visibility: c.visibility,
        lengthMm: curveLengthMm(c),
        isClosed: isClosedCurve(c),
        onOuterPerimeter: false,
        matchesAnalyticalFeature: false,
        geometricScore: 1,
        graphicalScore: 1,
        informationalScore: 1,
        relevanceScore: 1,
        keep: true,
        reason: 'raw_passthrough',
      })),
      stats: {
        input_count: inputCurves.length,
        retained_count: inputCurves.length,
        omitted_count: 0,
        omitted_visible_count: 0,
        omitted_hidden_count: 0,
        omitted_tangent_or_fillet: 0,
        omitted_micro_fragment: 0,
        omitted_double_line_crowding: 0,
        omitted_hidden_clutter: 0,
        view_regime: 'clean',
      },
    };
  }

  const effectiveTol = options.tol ?? deriveTolerances('mm', 0.08, 1);

  // Step 1: Heal micro-gaps on continuous silhouettes before length/connectivity scoring (R034, R044)
  const curves = healMicroGaps(
    inputCurves,
    clamp(0.15, effectiveTol.eps_p * 4, 0.28),
    options.reclassify,
    effectiveTol
  );

  // Step 2: Global view metrics & outer perimeter boundary flags
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const lengths = new Float64Array(curves.length);
  const closedFlags = new Array<boolean>(curves.length);
  const bboxes: Array<[number, number, number, number]> = new Array(curves.length);

  for (let i = 0; i < curves.length; i++) {
    const c = curves[i];
    lengths[i] = curveLengthMm(c);
    closedFlags[i] = isClosedCurve(c);
    const bb = curveBounds(c);
    bboxes[i] = bb;
    if (bb[0] < minX) minX = bb[0];
    if (bb[1] < minY) minY = bb[1];
    if (bb[2] > maxX) maxX = bb[2];
    if (bb[3] > maxY) maxY = bb[3];
  }

  const width = Number.isFinite(minX) ? Math.max(1, maxX - minX) : 10;
  const height = Number.isFinite(minY) ? Math.max(1, maxY - minY) : 10;
  const diag = Math.hypot(width, height);
  const outerPerimeter = computeOuterPerimeterFlags(curves);
  const analytical = buildProjectedAnalyticalFeatures(
    options.cylinders ?? [],
    options.cones ?? [],
    options.viewFrame
  );

  // Compute endpoint connectivity degree per visibility bucket
  const ptBucketKey = (p: Vec2, vis: CurveData['visibility']) =>
    `${vis}|${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;
  const endpointCounts = new Map<string, number>();
  for (let i = 0; i < curves.length; i++) {
    const c = curves[i];
    if (closedFlags[i] || c.points.length < 2) continue;
    const ks = ptBucketKey(c.points[0], c.visibility);
    const ke = ptBucketKey(c.points[c.points.length - 1], c.visibility);
    endpointCounts.set(ks, (endpointCounts.get(ks) ?? 0) + 1);
    endpointCounts.set(ke, (endpointCounts.get(ke) ?? 0) + 1);
  }

  // Classify view complexity regime
  let visCount = 0;
  let hidCount = 0;
  let visShortCount = 0;
  let hidShortCount = 0;
  let visClosedCircles = 0;

  const shortVisThresh = clamp(1.2, 0.01 * diag, 2.2);
  const shortHidThresh = clamp(1.8, 0.015 * diag, 3.0);

  for (let i = 0; i < curves.length; i++) {
    const c = curves[i];
    if (c.visibility === 'VISIBLE') {
      visCount++;
      if (!closedFlags[i] && lengths[i] < shortVisThresh) visShortCount++;
      if (closedFlags[i] && (c.primitive?.type === 'circle' || c.primitive?.type === 'ellipse')) {
        visClosedCircles++;
      }
    } else {
      hidCount++;
      if (!closedFlags[i] && lengths[i] < shortHidThresh) hidShortCount++;
    }
  }

  const isRearEclipsedEnd =
    !options.section &&
    hidCount >= 45 &&
    visClosedCircles >= 3 &&
    hidCount >= visCount * 1.5;

  const viewRegime: ViewRegime = isRearEclipsedEnd
    ? 'rear_eclipsed_end'
    : curves.length >= 45 || hidCount >= 22 || visShortCount >= 6 || hidShortCount >= 8
      ? 'complex_elevation'
      : curves.length >= 16 || hidCount >= 10
        ? 'moderate'
        : 'clean';

  // Pre-extract analytical matches + line geometry for fast pairwise crowding checks
  const analMatches = curves.map((c) => checkMatchesAnalytical(c, analytical));

  interface StraightMeta {
    idx: number;
    ux: number;
    uy: number;
    nx: number;
    ny: number;
    nd: number;
    t0: number;
    t1: number;
    len: number;
    vis: CurveData['visibility'];
    onOuter: boolean;
    isCyl: boolean;
  }
  const straightVis: StraightMeta[] = [];
  const straightHid: StraightMeta[] = [];

  for (let i = 0; i < curves.length; i++) {
    const c = curves[i];
    if (c.points.length !== 2 || (c.primitive && c.primitive.type !== 'spline')) continue;
    const p0 = c.points[0];
    const p1 = c.points[1];
    const dx = p1[0] - p0[0];
    const dy = p1[1] - p0[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-5) continue;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const nd = nx * p0[0] + ny * p0[1];
    const ta = ux * p0[0] + uy * p0[1];
    const tb = ux * p1[0] + uy * p1[1];
    const meta: StraightMeta = {
      idx: i,
      ux,
      uy,
      nx,
      ny,
      nd,
      t0: Math.min(ta, tb),
      t1: Math.max(ta, tb),
      len,
      vis: c.visibility,
      onOuter: outerPerimeter[i],
      isCyl: analMatches[i].isCylinder,
    };
    if (c.visibility === 'VISIBLE') straightVis.push(meta);
    else straightHid.push(meta);
  }

  // Concentric visible circle/arc crowding check
  const circIndices: number[] = [];
  for (let i = 0; i < curves.length; i++) {
    const p = curves[i].primitive;
    if (curves[i].visibility === 'VISIBLE' && (p?.type === 'circle' || p?.type === 'arc')) {
      circIndices.push(i);
    }
  }

  const reports: CurveRelevanceReport[] = [];
  const retainedCurves: CurveData[] = [];

  let omittedVis = 0;
  let omittedHid = 0;
  let omittedTangentFillet = 0;
  let omittedMicro = 0;
  let omittedCrowding = 0;
  let omittedHidClutter = 0;

  // Map from curve idx -> StraightMeta for quick lookup
  const straightByIdx = new Map<number, StraightMeta>();
  for (const s of straightVis) straightByIdx.set(s.idx, s);
  for (const s of straightHid) straightByIdx.set(s.idx, s);

  // Strict geometric coincidence threshold eps_c (R024/R045): distinct parallel/concentric steps >= 0.3mm are NEVER deleted
  const coincideTol = effectiveTol.eps_c;
  const chamferMaxBand = Math.max(1.2, effectiveTol.eps_p * 20);

  for (let i = 0; i < curves.length; i++) {
    const c = curves[i];
    const len = lengths[i];
    const closed = closedFlags[i];
    const onOuter = outerPerimeter[i];
    const anal = analMatches[i];
    const primType = c.primitive?.type;

    let geo = 0.75;
    let graph = 0.85;
    let info = 0.85;
    let keep = true;
    let reason = 'primary_edge';

    // 1. Hard structural anchors: section cuts and exterior silhouettes
    if (c.kind === 'CUT') {
      geo = 1; graph = 1; info = 1; keep = true; reason = 'structural_cut';
    } else if (
      (!closed ||
        (primType === 'spline' &&
          Math.hypot(bboxes[i][2] - bboxes[i][0], bboxes[i][3] - bboxes[i][1]) < 0.25)) &&
      len < (options.section ? 0.5 : 0.22)
    ) {
      geo = 0.05; graph = 0.05; info = 0.05;
      keep = false;
      reason = 'omit_micro_fragment';
      omittedMicro++;
    } else if (c.kind === 'TANGENT_FILLET') {
      // R035: explicit smooth G1 tangent/fillet classification (never suppress clean views or outer silhouettes)
      if (c.visibility === 'VISIBLE') {
        const denseInteriorNoise =
          !onOuter &&
          ((viewRegime === 'complex_elevation' && len < clamp(3.8, 0.03 * diag, 6.8)) ||
            (viewRegime === 'rear_eclipsed_end' && len < clamp(3.2, 0.025 * diag, 5.5)) ||
            (viewRegime !== 'clean' && len < 0.45));
        if (!denseInteriorNoise && (viewRegime === 'clean' || (onOuter && len >= 0.25) || len >= 0.45)) {
          geo = onOuter ? 0.92 : 0.72;
          graph = 0.78;
          info = 0.75;
          keep = true;
          reason = onOuter ? 'outer_silhouette' : 'tangent_fillet_visible';
        } else {
          geo = 0.22; graph = 0.24; info = 0.22;
          keep = false;
          reason = 'omit_tangent_or_fillet';
          omittedTangentFillet++;
        }
      } else {
        if (viewRegime === 'clean' || (viewRegime === 'moderate' && len >= 0.65)) {
          geo = 0.72; graph = 0.72; info = 0.75;
          keep = true;
          reason = 'primary_hidden_feature';
        } else {
          geo = 0.22; graph = 0.2; info = 0.2;
          keep = false;
          reason = 'omit_tangent_or_fillet';
          omittedTangentFillet++;
        }
      }
    } else if (c.visibility === 'VISIBLE') {
      const degStart = closed
        ? 2
        : (endpointCounts.get(ptBucketKey(c.points[0], c.visibility)) ?? 1) - 1;
      const degEnd = closed
        ? 2
        : (endpointCounts.get(ptBucketKey(c.points[c.points.length - 1], c.visibility)) ?? 1) - 1;
      const dangling = degStart === 0 || degEnd === 0;
      const minOuterLen = viewRegime === 'complex_elevation' ? (dangling ? 1.15 : 0.52) : 0.25;

      if (onOuter && len >= minOuterLen) {
        geo = 1.0;
        graph = 1.0;
        info = 1.0;
        keep = true;
        reason = 'outer_silhouette';
      } else {
        // R024 & R045: Suppress concentric visible ring ONLY if strictly coincident (dr <= eps_c)
        // OR explicitly backed by a small chamfer cone (anal.isChamferCone) next to an analytical cylinder
        let crowdedCircle = false;
        if (primType === 'circle' || primType === 'arc') {
          const p = c.primitive as Extract<CurvePrimitive, { type: 'circle' | 'arc' }>;
          for (const j of circIndices) {
            if (j === i) continue;
            const q = curves[j].primitive as Extract<CurvePrimitive, { type: 'circle' | 'arc' }>;
            if (Math.hypot(p.center[0] - q.center[0], p.center[1] - q.center[1]) > 0.35) continue;
            const dr = Math.abs(p.radius - q.radius);
            const analOther = analMatches[j];
            const isCoincidentRing = dr <= coincideTol;
            const isExplicitChamferRim =
              anal.isChamferCone &&
              !anal.isCylinder &&
              analOther.isCylinder &&
              dr <= chamferMaxBand &&
              dr / Math.max(p.radius, q.radius) <= 0.08;
            if (!isCoincidentRing && !isExplicitChamferRim) continue;

            const otherOuter = outerPerimeter[j];
            const otherCircleVsMyArc = q.type === 'circle' && p.type === 'arc';
            const myCircleVsOtherArc = p.type === 'circle' && q.type === 'arc';
            if (myCircleVsOtherArc && !otherOuter && !isExplicitChamferRim) continue;

            let otherWins = false;
            if (isExplicitChamferRim) {
              otherWins = true;
            } else if (otherOuter && !onOuter) {
              otherWins = true;
            } else if (otherCircleVsMyArc) {
              otherWins = true;
            } else if (analOther.isCylinder !== anal.isCylinder) {
              otherWins = analOther.isCylinder;
            } else if (analOther.isBore !== anal.isBore) {
              otherWins = analOther.isBore;
            } else if (Math.abs(q.radius - p.radius) > 0.02) {
              otherWins = q.radius < p.radius;
            } else {
              otherWins = j < i;
            }

            if (otherWins) {
              crowdedCircle = true;
              break;
            }
          }
        }

        // R024 & R045: Suppress parallel straight visible line ONLY if strictly coincident within eps_c (no 0.3mm+ deletion)
        let crowdedParallelVis = false;
        const sm = straightByIdx.get(i);
        if (sm && viewRegime !== 'clean') {
          for (const p of straightVis) {
            if (p.idx === i) continue;
            if (Math.abs(sm.ux * p.ux + sm.uy * p.uy) < Math.cos(effectiveTol.eps_theta)) continue;
            const dPerp = Math.abs(p.nx * c.points[0][0] + p.ny * c.points[0][1] - p.nd);
            if (dPerp > coincideTol) continue;
            const t0 = p.ux * c.points[0][0] + p.uy * c.points[0][1];
            const t1 = p.ux * c.points[1][0] + p.uy * c.points[1][1];
            const ov = Math.min(p.t1, Math.max(t0, t1)) - Math.max(p.t0, Math.min(t0, t1));
            if (ov < sm.len * 0.65) continue;
            if (p.onOuter || p.len > sm.len + 0.02 || (Math.abs(p.len - sm.len) <= 0.02 && p.idx < i)) {
              crowdedParallelVis = true;
              break;
            }
          }
        }

        if (crowdedCircle || crowdedParallelVis) {
          geo = anal.isChamferCone ? 0.25 : 0.45;
          graph = 0.16;
          info = 0.22;
          keep = false;
          reason = 'omit_double_line_crowding';
          omittedCrowding++;
        } else if (
          viewRegime !== 'clean' &&
          !c.tangentMeta?.isSilhouette &&
          !c.tangentMeta?.isTrueGeometricBoundary &&
          c.tangentMeta?.classificationCertified !== false &&
          !c.uncertainty &&
          !closed &&
          len < 0.25 &&
          dangling
        ) {
          geo = 0.18;
          graph = 0.22;
          info = 0.2;
          keep = false;
          reason = 'omit_micro_fragment';
          omittedMicro++;
        } else {
          geo = closed || anal.isCylinder ? 0.94 : 0.82;
          graph = 0.88;
          info = anal.isBore ? 0.96 : 0.85;
          keep = true;
          reason = anal.isBore ? 'functional_bore' : 'primary_edge';
        }
      }
    } else {
      // HIDDEN lines evaluation
      // Check if HIDDEN circle/arc lies strictly behind a coincident VISIBLE circle (or covering arc)
      let hiddenCoveredByVisibleCircle = false;
      if (primType === 'circle' || primType === 'arc') {
        const hp = c.primitive as Extract<CurvePrimitive, { type: 'circle' | 'arc' }>;
        for (const j of circIndices) {
          const vp = curves[j].primitive as Extract<CurvePrimitive, { type: 'circle' | 'arc' }>;
          if (
            Math.hypot(hp.center[0] - vp.center[0], hp.center[1] - vp.center[1]) <= Math.max(0.05, effectiveTol.eps_p) &&
            Math.abs(hp.radius - vp.radius) <= Math.max(0.05, effectiveTol.eps_c)
          ) {
            if (vp.type === 'circle' || hp.type === 'arc') {
              if (vp.type === 'circle') {
                hiddenCoveredByVisibleCircle = true;
                break;
              }
            }
          }
        }
      }
      if (hiddenCoveredByVisibleCircle) {
        geo = 0.25; graph = 0.14; info = 0.16;
        keep = false;
        reason = 'omit_double_line_crowding';
        omittedCrowding++;
      } else if (viewRegime === 'clean' || viewRegime === 'moderate') {
        // Deduplicate ONLY strictly coincident hidden traces within eps_c (never delete 0.3mm+ features)
        let dupHid = false;
        const sm = straightByIdx.get(i);
        if (sm) {
          for (const p of straightHid) {
            if (p.idx === i) continue;
            if (Math.abs(sm.ux * p.ux + sm.uy * p.uy) < Math.cos(effectiveTol.eps_theta)) continue;
            const dPerp = Math.abs(p.nx * c.points[0][0] + p.ny * c.points[0][1] - p.nd);
            if (dPerp > coincideTol) continue;
            const t0 = p.ux * c.points[0][0] + p.uy * c.points[0][1];
            const t1 = p.ux * c.points[1][0] + p.uy * c.points[1][1];
            const ov = Math.min(p.t1, Math.max(t0, t1)) - Math.max(p.t0, Math.min(t0, t1));
            if (ov >= sm.len * 0.8 && (p.len > sm.len + 0.05 || (Math.abs(p.len - sm.len) <= 0.05 && p.idx < i))) {
              dupHid = true;
              break;
            }
          }
        }
        if (dupHid || (!closed && len < 0.45)) {
          geo = 0.2; graph = 0.2; info = 0.2;
          keep = false;
          reason = dupHid ? 'omit_double_line_crowding' : 'omit_micro_fragment';
          if (dupHid) omittedCrowding++;
          else omittedMicro++;
        } else {
          geo = 0.88; graph = 0.88; info = 0.92;
          keep = true;
          reason = anal.isBore ? 'functional_bore' : 'primary_hidden_feature';
        }
      } else if (viewRegime === 'rear_eclipsed_end') {
        // Dense hidden clutter behind circular/bolt-pattern flange obscures visible holes & pitch circles
        geo = closed ? 0.65 : 0.3;
        graph = 0.12;
        info = 0.12;
        keep = false;
        reason = 'omit_hidden_clutter';
        omittedHidClutter++;
      } else {
        // complex_elevation: preserve clean informative primary internal bores/steps, omit clutter
        const minHidLen = clamp(2.8, 0.022 * diag, 4.8);
        const axisAligned = isStraightAxisAligned(c);
        const isCurvedNonBore =
          primType === 'spline' ||
          (!c.primitive && c.points.length >= 3) ||
          (primType === 'arc' && !anal.isBore) ||
          (primType === 'ellipse' && !anal.isBore);

        if (!closed && len < minHidLen) {
          geo = 0.2; graph = 0.2; info = 0.18;
          keep = false;
          reason = 'omit_micro_fragment';
          omittedMicro++;
        } else if (isCurvedNonBore && len < clamp(10.0, 0.06 * diag, 15.0)) {
          geo = 0.26; graph = 0.22; info = 0.2;
          keep = false;
          reason = 'omit_tangent_or_fillet';
          omittedTangentFillet++;
        } else if (!closed && !axisAligned && !anal.isCylinder && len < clamp(9.0, 0.055 * diag, 14.0)) {
          geo = 0.3; graph = 0.25; info = 0.2;
          keep = false;
          reason = 'omit_hidden_clutter';
          omittedHidClutter++;
        } else {
          // Check if strictly shadowed behind a coincident VISIBLE edge or duplicate HIDDEN edge within eps_c
          let shadowedOrCrowded = false;
          const sm = straightByIdx.get(i);
          if (sm) {
            for (const v of straightVis) {
              if (Math.abs(sm.ux * v.ux + sm.uy * v.uy) < Math.cos(effectiveTol.eps_theta)) continue;
              const dPerp = Math.abs(v.nx * c.points[0][0] + v.ny * c.points[0][1] - v.nd);
              if (dPerp > effectiveTol.eps_v) continue;
              const t0 = v.ux * c.points[0][0] + v.uy * c.points[0][1];
              const t1 = v.ux * c.points[1][0] + v.uy * c.points[1][1];
              const ov = Math.min(v.t1, Math.max(t0, t1)) - Math.max(v.t0, Math.min(t0, t1));
              if (ov >= sm.len * 0.6) {
                shadowedOrCrowded = true;
                break;
              }
            }
            if (!shadowedOrCrowded) {
              for (const h of straightHid) {
                if (h.idx === i) continue;
                if (Math.abs(sm.ux * h.ux + sm.uy * h.uy) < Math.cos(effectiveTol.eps_theta)) continue;
                const dPerp = Math.abs(h.nx * c.points[0][0] + h.ny * c.points[0][1] - h.nd);
                if (dPerp > coincideTol) continue;
                const t0 = h.ux * c.points[0][0] + h.uy * c.points[0][1];
                const t1 = h.ux * c.points[1][0] + h.uy * c.points[1][1];
                const ov = Math.min(h.t1, Math.max(t0, t1)) - Math.max(h.t0, Math.min(t0, t1));
                if (ov < sm.len * 0.6) continue;
                const otherWins =
                  (analMatches[h.idx].isCylinder && !anal.isCylinder) ||
                  h.len > sm.len * 1.05 ||
                  (Math.abs(h.len - sm.len) <= sm.len * 0.05 && h.idx < i);
                if (otherWins) {
                  shadowedOrCrowded = true;
                  break;
                }
              }
            }
          }

          if (shadowedOrCrowded) {
            geo = 0.45; graph = 0.16; info = 0.22;
            keep = false;
            reason = 'omit_double_line_crowding';
            omittedCrowding++;
          } else if (
            hidCount >= 35 &&
            !anal.isCylinder &&
            !anal.isBore &&
            !closed &&
            len < clamp(8.0, 0.05 * diag, 12.0)
          ) {
            geo = 0.42; graph = 0.35; info = 0.28;
            keep = false;
            reason = 'omit_hidden_clutter';
            omittedHidClutter++;
          } else {
            geo = 0.85; graph = 0.82; info = anal.isBore ? 0.95 : 0.8;
            keep = true;
            reason = anal.isBore ? 'functional_bore' : 'primary_hidden_feature';
          }
        }
      }
    }

    if (!keep) {
      if (c.visibility === 'VISIBLE') omittedVis++;
      else omittedHid++;
    } else {
      retainedCurves.push(c);
    }

    const relevanceScore = Number((0.4 * geo + 0.3 * graph + 0.3 * info).toFixed(3));
    reports.push({
      index: i,
      kind: c.kind,
      visibility: c.visibility,
      lengthMm: Number(len.toFixed(3)),
      isClosed: closed,
      onOuterPerimeter: onOuter,
      matchesAnalyticalFeature: anal.matched,
      geometricScore: Number(geo.toFixed(3)),
      graphicalScore: Number(graph.toFixed(3)),
      informationalScore: Number(info.toFixed(3)),
      relevanceScore,
      keep,
      reason,
    });
  }

  return {
    curves: retainedCurves,
    reports,
    stats: {
      input_count: curves.length,
      retained_count: retainedCurves.length,
      omitted_count: curves.length - retainedCurves.length,
      omitted_visible_count: omittedVis,
      omitted_hidden_count: omittedHid,
      omitted_tangent_or_fillet: omittedTangentFillet,
      omitted_micro_fragment: omittedMicro,
      omitted_double_line_crowding: omittedCrowding,
      omitted_hidden_clutter: omittedHidClutter,
      view_regime: viewRegime,
    },
  };
}

/**
 * Synchronizes drafting entities (CENTERMARK, CENTERLINE, PITCH_CIRCLE) with the
 * retained curves so omitted/occluded rear holes never produce floating crosshairs,
 * hidden bolt-hole ticks, or duplicate pitch circles.
 */
export function filterDraftingByRetainedCurves(
  drafting: DraftEntityData[],
  retainedCurves: CurveData[],
  viewRegime: ViewRegime,
  tol?: ProjectionTolerances
): DraftEntityData[] {
  if (drafting.length === 0) return drafting;
  if (viewRegime === 'clean') return drafting;

  const effectiveTol = tol ?? deriveTolerances('mm', 0.08, 1);
  const crossMergeTol = Math.max(0.22, effectiveTol.eps_p * 4);
  const pitchDedupTol = Math.max(0.25, effectiveTol.eps_c * 4);

  // Collect retained circles/arcs & center points
  const retainedCircles: Array<{ cx: number; cy: number; r: number; vis: CurveData['visibility'] }> = [];
  const retainedLines: Array<{ a: Vec2; b: Vec2; vis: CurveData['visibility'] }> = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const c of retainedCurves) {
    for (const [px, py] of c.points) {
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
    }
    const p = c.primitive;
    if (p?.type === 'circle' || p?.type === 'arc') {
      retainedCircles.push({ cx: p.center[0], cy: p.center[1], r: p.radius, vis: c.visibility });
    } else if (p?.type === 'ellipse') {
      retainedCircles.push({ cx: p.center[0], cy: p.center[1], r: p.rx, vis: c.visibility });
    } else if (c.points.length === 2) {
      retainedLines.push({ a: c.points[0], b: c.points[1], vis: c.visibility });
    }
  }
  const viewMaxSpan = Number.isFinite(minX) ? Math.max(maxX - minX, maxY - minY, 1) : 10;

  // Group CENTERMARK pairs by center
  const centerMarksOut: DraftEntityData[] = [];
  const otherDraft: DraftEntityData[] = [];
  const cmByCenter = new Map<string, DraftEntityData[]>();

  for (const d of drafting) {
    if (d.kind === 'CENTERMARK' && d.points.length === 2) {
      const mx = (d.points[0][0] + d.points[1][0]) * 0.5;
      const my = (d.points[0][1] + d.points[1][1]) * 0.5;
      const key = `${Math.round(mx * 10)},${Math.round(my * 10)}`;
      let arr = cmByCenter.get(key);
      if (!arr) {
        arr = [];
        cmByCenter.set(key, arr);
      }
      arr.push(d);
    } else {
      otherDraft.push(d);
    }
  }

  const rawKeptMarks: Array<{ cx: number; cy: number; r: number; group: DraftEntityData[] }> = [];

  for (const group of cmByCenter.values()) {
    const p0 = group[0].points[0];
    const p1 = group[0].points[1];
    const cx = (p0[0] + p1[0]) * 0.5;
    const cy = (p0[1] + p1[1]) * 0.5;
    const span = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);

    // Check if there is a retained circle/arc/ellipse concentric with this centermark
    const matches = retainedCircles.filter(
      (rc) =>
        Math.hypot(rc.cx - cx, rc.cy - cy) <= 0.4 &&
        (rc.vis === 'VISIBLE' || viewRegime !== 'rear_eclipsed_end')
    );
    if (matches.length === 0) continue;
    const minCircleR = Math.min(...matches.map((m) => m.r));
    rawKeptMarks.push({ cx, cy, r: minCircleR > 0 ? minCircleR : span * 0.5, group });
  }

  // M16: Deduplicate ONLY strictly concentric rings within max(0.22, eps_p*4), preserving offset bores >= 0.3mm
  rawKeptMarks.sort((a, b) => a.r - b.r);
  const keptMarkCenters: Array<{ cx: number; cy: number; r: number }> = [];
  for (const cand of rawKeptMarks) {
    if (keptMarkCenters.some((k) => Math.hypot(k.cx - cand.cx, k.cy - cand.cy) <= crossMergeTol)) {
      continue;
    }
    centerMarksOut.push(...cand.group);
    keptMarkCenters.push({ cx: cand.cx, cy: cand.cy, r: cand.r });
  }

  // Collect supported PITCH_CIRCLE candidates against retainedCircles (Bug #3: R021 suppresses hole marks on diagonal/cardinal patterns!)
  const pitchCandidates: Array<{ d: DraftEntityData; cx: number; cy: number; r: number }> = [];
  const filteredOther: DraftEntityData[] = [];
  for (const d of otherDraft) {
    if (d.kind === 'PITCH_CIRCLE' && d.primitive?.type === 'circle') {
      const pc = d.primitive;
      const supportedHoleCenters: Array<{ cx: number; cy: number }> = [];
      for (const rc of retainedCircles) {
        if (rc.vis !== 'VISIBLE' && viewRegime === 'rear_eclipsed_end') continue;
        const distFromPc = Math.hypot(rc.cx - pc.center[0], rc.cy - pc.center[1]);
        if (Math.abs(distFromPc - pc.radius) > 0.45) continue;
        if (rc.r >= pc.radius * 0.72) continue;
        if (!supportedHoleCenters.some((sc) => Math.hypot(sc.cx - rc.cx, sc.cy - rc.cy) <= 0.45)) {
          supportedHoleCenters.push({ cx: rc.cx, cy: rc.cy });
        }
      }
      if (supportedHoleCenters.length >= 3) {
        pitchCandidates.push({ d, cx: pc.center[0], cy: pc.center[1], r: pc.radius });
      }
      continue;
    }

    if (d.kind === 'CENTERLINE' && d.points.length === 2) {
      // Polar pattern centerlines (cardinal_global / diagonal_diametral) are anchored by retained circle holes
      const isPolarPatternAxis =
        Boolean(d.secondaryMultiHub) || d.sources.some((s) => s.startsWith('cad:polar_'));
      if (isPolarPatternAxis && d.constraints && d.constraints.length >= 2) {
        const supportedConstraints = d.constraints.filter((pt) =>
          retainedCircles.some(
            (rc) =>
              Math.hypot(rc.cx - pt[0], rc.cy - pt[1]) <= 0.5 &&
              (rc.vis === 'VISIBLE' || viewRegime !== 'rear_eclipsed_end')
          )
        );
        if (supportedConstraints.length >= 2) {
          filteredOther.push(d);
          continue;
        }
      }

      // Certified oblique arm axis (C_SMALL -> C_BIG) has tapered tangent walls that do not satisfy
      // the strict parallel-wall symmetry check; preserve it when both anchor centers remain retained.
      const isAllowedVis = (rc: { vis: CurveData['visibility'] }) =>
        rc.vis === 'VISIBLE' || viewRegime !== 'rear_eclipsed_end';
      if (d.sources.includes('cad:oblique_feature_axis') && d.constraints && d.constraints.length >= 2) {
        const [cSmall, cBig] = d.constraints;
        const hasSmall = retainedCircles.some(
          (rc) => isAllowedVis(rc) && Math.hypot(rc.cx - cSmall[0], rc.cy - cSmall[1]) <= 0.5
        );
        const hasBig = retainedCircles.some(
          (rc) => isAllowedVis(rc) && Math.hypot(rc.cx - cBig[0], rc.cy - cBig[1]) <= 0.5
        );
        if (hasSmall && hasBig) {
          filteredOther.push(d);
          continue;
        }
      }

      if (d.sources.includes('cad:oblique_cross_perp') && d.constraints && d.constraints.length >= 1) {
        const cSmall = d.constraints[0];
        const hasSmall = retainedCircles.some(
          (rc) => isAllowedVis(rc) && Math.hypot(rc.cx - cSmall[0], rc.cy - cSmall[1]) <= 0.5
        );
        if (hasSmall) {
          filteredOther.push(d);
          continue;
        }
      }

      // Certified slot bridge axis (C_BIG -> C_SLOT); preserve it when hub circle and opposing slot arcs remain retained.
      if (d.sources.includes('cad:slot_feature_axis') && d.constraints && d.constraints.length >= 2) {
        const [cBig, cSlot] = d.constraints;
        const hasBig = retainedCircles.some(
          (rc) => isAllowedVis(rc) && Math.hypot(rc.cx - cBig[0], rc.cy - cBig[1]) <= 0.5
        );
        const slotRTol = Math.max(0.25, effectiveTol.eps_p * 4);
        let hasSlotPair = false;
        for (let i = 0; i < retainedCircles.length && !hasSlotPair; i++) {
          const a = retainedCircles[i];
          if (!isAllowedVis(a)) continue;
          for (let j = i + 1; j < retainedCircles.length; j++) {
            const b = retainedCircles[j];
            if (!isAllowedVis(b)) continue;
            if (Math.abs(a.r - b.r) > slotRTol) continue;
            const sep = Math.hypot(b.cx - a.cx, b.cy - a.cy);
            if (sep < a.r * 0.35) continue;
            const mx = (a.cx + b.cx) * 0.5;
            const my = (a.cy + b.cy) * 0.5;
            if (Math.hypot(mx - cSlot[0], my - cSlot[1]) <= 0.5) {
              hasSlotPair = true;
              break;
            }
          }
        }
        if (hasBig && hasSlotPair) {
          filteredOther.push(d);
          continue;
        }
      }

      // Keep a centerline only if it is a primary long body axis OR has a retained symmetric parallel wall pair
      const [a, b] = d.points;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const ux = (b[0] - a[0]) / Math.max(1e-6, len);
      const uy = (b[1] - a[1]) / Math.max(1e-6, len);
      const nx = -uy;
      const ny = ux;
      const plusDists: number[] = [];
      const minusDists: number[] = [];
      for (const rl of retainedLines) {
        const dx = rl.b[0] - rl.a[0];
        const dy = rl.b[1] - rl.a[1];
        const rlen = Math.hypot(dx, dy);
        if (rlen < 2.0) continue;
        if (Math.abs(ux * (dx / rlen) + uy * (dy / rlen)) < 0.992) continue;
        const signed = nx * (rl.a[0] - a[0]) + ny * (rl.a[1] - a[1]);
        const dPerp = Math.abs(signed);
        if (dPerp < 0.8 || dPerp > 85) continue;
        const t0 = ux * (rl.a[0] - a[0]) + uy * (rl.a[1] - a[1]);
        const t1 = ux * (rl.b[0] - a[0]) + uy * (rl.b[1] - a[1]);
        const ov = Math.min(len, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1));
        if (ov >= Math.min(len * 0.35, rlen * 0.55)) {
          if (signed > 0) plusDists.push(dPerp);
          else minusDists.push(dPerp);
        }
      }
      let hasSymmetricPair = false;
      for (const dp of plusDists) {
        for (const dm of minusDists) {
          if (Math.abs(dp - dm) <= 0.65) {
            hasSymmetricPair = true;
            break;
          }
        }
        if (hasSymmetricPair) break;
      }
      const isPrimarySpanAxis = len >= Math.max(45, viewMaxSpan * 0.72);
      if (!hasSymmetricPair && !isPrimarySpanAxis) continue;
    }

    filteredOther.push(d);
  }

  // M19: Keep concentric distinct pitch circles (e.g. R=24 vs R=27mm); suppress only true duplicates within pitchDedupTol
  pitchCandidates.sort((a, b) => b.r - a.r);
  const keptPitch: typeof pitchCandidates = [];
  for (const cand of pitchCandidates) {
    if (
      keptPitch.some(
        (k) => Math.hypot(k.cx - cand.cx, k.cy - cand.cy) <= crossMergeTol && Math.abs(k.r - cand.r) <= pitchDedupTol
      )
    ) {
      continue;
    }
    keptPitch.push(cand);
    filteredOther.push(cand.d);
  }

  return [...filteredOther, ...centerMarksOut];
}

/**
 * R033 & M11: Audits projected contour topology via topologyGraph (no artificial <= 1.5mm gap cutoff).
 */
export function validateProjectedFootprintAndOpenings(
  curves: CurveData[],
  tol: ProjectionTolerances,
  viewName: string
): RuleDiagnosticRecord[] {
  const report = auditProjectedTopology(
    curves.map((curve) => ({ piece: curve.piece, curve })),
    tol,
    viewName
  );
  return report.diagnostics;
}
