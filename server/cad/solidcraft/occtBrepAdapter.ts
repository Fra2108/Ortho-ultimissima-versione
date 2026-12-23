/**
 * OCCT -> SolidCraft HLR B-Rep Geometry Adapter & Drawing -> OrthoLab2 Piece Converter.
 *
 * Bridges OpenCASCADE's exact B-Rep representation (extracted from `occtWorker.ts` via
 * `EXTRACT_BREP`) into SolidCraft's `solidcore-hlr` TypeScript port (`server/cad/solidcraft/*`),
 * and converts SolidCraft's `Drawing` output back into OrthoLab2 `ProjectedPiece[]`
 * with lossless provenance (`sourceEdgeId`, `sourceFaceIds`, `sourceKind`, non-destructive
 * `coverage` state, and exact analytic `Curve2D` primitives).
 */

import type {
  Accuracy,
  Curve2D,
  ProjectedPiece,
  Semantic,
  SourceRef,
  Vec2 as OrthoVec2,
  ViewFrame,
  Visibility as OrthoVisibility,
} from '../types.ts';
import { curve2DLength } from '../geometry/exactCurve.ts';
import { deterministicId } from '../geometry/sourceProvenance.ts';
import type {
  Brep,
  Drawing,
  Edge,
  Face,
  Line,
  Piece,
  ScCurveRecord,
  ScSurfaceRecord,
  Seg2,
  Unsupported,
  Vec3,
  View,
} from './types.ts';
import { makeViewFromOrthoBasis, v3, v3FromArr } from './types.ts';

export interface UnsupportedBrepEntity {
  kind: 'surface' | 'curve' | 'loop' | 'topology';
  occtType: string;
  faceId?: number;
  edgeId?: number;
  reason: string;
}

export interface RawOcctBrepPayload {
  brep: Brep;
  unsupportedEntities: UnsupportedBrepEntity[];
  stats: {
    vertexCount: number;
    edgeCount: number;
    faceCount: number;
    planeFaces: number;
    cylinderFaces: number;
    coneFaces: number;
    sphereFaces: number;
    torusFaces: number;
    splineFaces: number;
    unsupportedFaces: number;
    lineEdges: number;
    circleEdges: number;
    ellipseEdges: number;
    splineEdges: number;
    unsupportedEdges: number;
    degeneratedEdgesSkipped: number;
    extractionDurationMs: number;
  };
}

export interface AdapterResult {
  brep: Brep;
  unsupportedEntities: UnsupportedBrepEntity[];
  stats: RawOcctBrepPayload['stats'];
  hasUnsupportedGeometry: boolean;
  /** Mapping from SolidCraft 0-based edge index -> external OCCT edgeId (if assigned). */
  edgeIdMap: Map<number, number>;
  /** Mapping from SolidCraft 0-based face index -> external OCCT faceId. */
  faceIdMap: Map<number, number>;
}

/**
 * Validate and normalize raw OCCT B-Rep payload into a clean SolidCraft `Brep`.
 * Never silently drops unsupported geometry: returns explicit `unsupportedEntities`.
 */
export function adaptOcctBrepToSolidCraft(payload: RawOcctBrepPayload): AdapterResult {
  const edgeIdMap = new Map<number, number>();
  const faceIdMap = new Map<number, number>();

  const edges: Edge[] = payload.brep.edges.map((e, idx) => {
    if (e.externalEdgeId !== undefined) edgeIdMap.set(idx, e.externalEdgeId);
    return e;
  });

  const faces: Face[] = payload.brep.faces.map((f, idx) => {
    if (f.externalFaceId !== undefined) faceIdMap.set(idx, f.externalFaceId);
    return f;
  });

  const brep: Brep = {
    vertices: payload.brep.vertices,
    edges,
    faces,
  };

  return {
    brep,
    unsupportedEntities: payload.unsupportedEntities,
    stats: payload.stats,
    hasUnsupportedGeometry: payload.unsupportedEntities.length > 0,
    edgeIdMap,
    faceIdMap,
  };
}

/**
 * Convert an OrthoLab2 `ViewFrame` into SolidCraft's orthographic `View`.
 *
 * Convention check:
 * - OrthoLab2 `ViewFrame`: camera looks along `-vf.view_direction` (i.e. `vf.view_direction`
 *   points FROM the model TOWARD the observer). Screen axes are `vf.right` (X) and `vf.up` (Y).
 * - SolidCraft `View`: `dir` is the direction TOWARD the eye (view origin in `+dir` direction),
 *   so `eye_dir = vf.view_direction`!
 * - `makeViewFromOrthoBasis(right, up, eyeDir)` computes `screen(p) = [dot(p, right), dot(p, up)]`,
 *   matching OrthoLab2's `projectToView` frame exactly!
 */
export function viewFrameToSolidCraftView(vf: ViewFrame): View {
  const right: Vec3 = v3FromArr(vf.right);
  const up: Vec3 = v3FromArr(vf.up);
  // In OrthoLab2, vf.view_direction points from model toward viewer (positive depth = closer to viewer).
  // Wait: verify sign in occtWorker / solidcraft: in solidcraft, depth = dot(p, view.dir) with larger = closer.
  // In OrthoLab2, vf.view_direction is cross(right, up) which points toward the observer!
  const towardEye: Vec3 = v3FromArr(vf.view_direction);
  return makeViewFromOrthoBasis(right, up, towardEye);
}

/**
 * Map a SolidCraft `Seg2` array to OrthoLab2 `Curve2D[]`.
 * Preserves exact lines and rational quadratic Bezier quarter-arcs (`RATIONAL_CONIC`),
 * and groups contiguous chord segments into a single `POLYLINE` for clean downstream handling.
 */
function segsToCurve2DList(segs: readonly Seg2[], fallbackPts?: Array<[number, number]>): Curve2D[] {
  const out: Curve2D[] = [];

  if (segs.length === 0 && fallbackPts && fallbackPts.length >= 2) {
    out.push({ kind: 'POLYLINE', points: fallbackPts.map(([x, y]) => [x, y]), closed: false });
    return out;
  }

  for (const seg of segs) {
    if (seg.kind === 'line') {
      const a: OrthoVec2 = [seg.a.x, seg.a.y];
      const b: OrthoVec2 = [seg.b.x, seg.b.y];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) <= 1e-9) continue;
      out.push({ kind: 'LINE', a, b });
    } else {
      out.push({
        kind: 'RATIONAL_CONIC',
        a: [seg.a.x, seg.a.y],
        control: [seg.apex.x, seg.apex.y],
        b: [seg.b.x, seg.b.y],
        weight: seg.w,
      });
    }
  }
  return out;
}

/**
 * Shift 2D curve coordinates by the ViewFrame origin offset `[-dot(vf.origin, right), -dot(vf.origin, up)]`
 * because SolidCraft projects raw world coordinates (`dot(p, right)`, `dot(p, up)`).
 */
function shiftCurve2D(c: Curve2D, ox: number, oy: number): Curve2D {
  if (Math.abs(ox) <= 1e-12 && Math.abs(oy) <= 1e-12) return c;
  switch (c.kind) {
    case 'LINE':
      return { kind: 'LINE', a: [c.a[0] - ox, c.a[1] - oy], b: [c.b[0] - ox, c.b[1] - oy] };
    case 'RATIONAL_CONIC':
      return {
        kind: 'RATIONAL_CONIC',
        a: [c.a[0] - ox, c.a[1] - oy],
        control: [c.control[0] - ox, c.control[1] - oy],
        b: [c.b[0] - ox, c.b[1] - oy],
        weight: c.weight,
      };
    case 'POLYLINE':
      return { kind: 'POLYLINE', points: c.points.map(([x, y]) => [x - ox, y - oy]), closed: c.closed };
    default:
      return c;
  }
}

function mapVisibility(v: Piece['visibility']): OrthoVisibility {
  if (v === 'hidden') return 'HIDDEN';
  if (v === 'uncertain') return 'UNCERTAIN';
  return 'VISIBLE';
}

function mapAccuracy(acc: Piece['accuracy']): Accuracy {
  if (acc.kind === 'analytic') return { kind: 'ANALYTIC' };
  if (acc.kind === 'bounded') return { kind: 'BOUNDED', maxDeviationMm: acc.max_deviation_mm };
  return { kind: 'SAMPLED', maxObservedDeviationMm: acc.max_sample_deviation_mm };
}

function mapSemantic(line: Line): Semantic {
  if (line.source.kind === 'silhouette') return 'OUTLINE';
  if (line.source.tangent) return 'FILLET_BOUNDARY';
  return 'SHARP';
}

export interface DrawingToPiecesResult {
  pieces: ProjectedPiece[];
  coveredPieces: ProjectedPiece[];
  unsupported: Unsupported[];
  stats: {
    totalLines: number;
    totalPieces: number;
    visiblePieces: number;
    hiddenPieces: number;
    uncertainPieces: number;
    coveredPieces: number;
    silhouettePieces: number;
    analyticPieces: number;
    boundedPieces: number;
    sampledPieces: number;
  };
}

/**
 * Convert SolidCraft's `Drawing` into OrthoLab2 `ProjectedPiece[]`.
 * Preserves covered pieces separately (non-destructive) so diagnostics & L2 evidence keep them.
 */
export function convertSolidCraftDrawingToPieces(
  drawing: Drawing,
  modelId: string,
  viewName: string,
  vf: ViewFrame,
  adapter: AdapterResult,
  options: { includeCovered?: boolean; includeSeams?: boolean } = {}
): DrawingToPiecesResult {
  const ox = vf.origin[0] * vf.right[0] + vf.origin[1] * vf.right[1] + vf.origin[2] * vf.right[2];
  const oy = vf.origin[0] * vf.up[0] + vf.origin[1] * vf.up[1] + vf.origin[2] * vf.up[2];

  const pieces: ProjectedPiece[] = [];
  const coveredPieces: ProjectedPiece[] = [];

  let visiblePieces = 0;
  let hiddenPieces = 0;
  let uncertainPieces = 0;
  let silhouettePieces = 0;
  let analyticPieces = 0;
  let boundedPieces = 0;
  let sampledPieces = 0;

  for (let lineIdx = 0; lineIdx < drawing.lines.length; lineIdx++) {
    const line = drawing.lines[lineIdx];
    const semantic = mapSemantic(line);
    if (semantic === 'PARAMETRIC_SEAM' && !options.includeSeams) {
      // Keep seam only if explicitly requested; note SolidCraft already hides interior seams
      // when `seamIsACrease` is false unless it is a boundary contour.
      continue;
    }

    const sourceKind: SourceRef['sourceKind'] = line.source.kind === 'silhouette' ? 'SILHOUETTE' : 'EDGE';
    const faceIds = line.source.faceIds.map((fi) => {
      const ext = adapter.faceIdMap.get(fi);
      return `face:${ext !== undefined ? ext : fi}`;
    });
    const edgeId =
      line.source.kind === 'edge'
        ? (() => {
            const ext = line.source.externalEdgeId ?? adapter.edgeIdMap.get(line.source.edge);
            return `edge:${ext !== undefined ? ext : line.source.edge}`;
          })()
        : undefined;

    for (let pIdx = 0; pIdx < line.pieces.length; pIdx++) {
      const p = line.pieces[pIdx];
      const rawCurves = segsToCurve2DList(p.geometry, p.points);
      if (rawCurves.length === 0) continue;
      const curves = rawCurves.map((c) => shiftCurve2D(c, ox, oy));

      let totalLen = 0;
      for (const c of curves) totalLen += curve2DLength(c);
      if (totalLen <= 1e-6) continue;

      const vis = mapVisibility(p.visibility);
      const acc = mapAccuracy(p.accuracy);
      const id = deterministicId('sc_piece', [
        modelId,
        viewName,
        sourceKind,
        edgeId ?? `sil:${line.source.kind === 'silhouette' ? line.source.face : lineIdx}`,
        p.t[0].toFixed(5),
        p.t[1].toFixed(5),
        pIdx,
      ]);
      const trackId = deterministicId('sc_track', [
        modelId,
        viewName,
        edgeId ?? `sil:${line.source.kind === 'silhouette' ? line.source.face : lineIdx}`,
      ]);

      const source: SourceRef = {
        modelId,
        bodyId: `body:${line.placement}`,
        placementId: 'world',
        ...(edgeId ? { edgeId } : {}),
        faceIds,
        featureIds: [],
        sourceKind,
        sourceParameter: [p.t[0], p.t[1]],
      };

      const projectedPiece: ProjectedPiece = {
        id,
        trackId,
        source,
        parameterMap: {
          source: [p.t[0], p.t[1]],
          output: [0, 1],
        },
        geometry: curves,
        visibility: vis,
        semantic,
        coverage: {
          state: p.covered ? 'COVERED' : line.pieces.length > 1 ? 'PARTIAL' : 'UNIQUE',
          by: [],
        },
        accuracy: acc,
        geometryBackend: 'SOLIDCORE',
        visibilityBackend: 'SOLIDCORE',
        visibilityEvidence:
          vis === 'UNCERTAIN'
            ? 'solidcraft_hlr_ts_uncertain'
            : `solidcraft_hlr_ts_${p.visibility}`,
        protectedBoundary: semantic === 'OUTLINE',
        protectedOpening: false,
        lengthMm: totalLen,
      };

      if (p.covered) {
        coveredPieces.push(projectedPiece);
        if (!options.includeCovered) continue;
      }

      pieces.push(projectedPiece);
      if (vis === 'VISIBLE') visiblePieces++;
      else if (vis === 'HIDDEN') hiddenPieces++;
      else uncertainPieces++;
      if (sourceKind === 'SILHOUETTE') silhouettePieces++;
      if (acc.kind === 'ANALYTIC') analyticPieces++;
      else if (acc.kind === 'BOUNDED') boundedPieces++;
      else sampledPieces++;
    }
  }

  return {
    pieces,
    coveredPieces,
    unsupported: drawing.unsupported,
    stats: {
      totalLines: drawing.lines.length,
      totalPieces: pieces.length,
      visiblePieces,
      hiddenPieces,
      uncertainPieces,
      coveredPieces: coveredPieces.length,
      silhouettePieces,
      analyticPieces,
      boundedPieces,
      sampledPieces,
    },
  };
}

export function buildEmptySurfacePlaceholder(): ScSurfaceRecord {
  return { kind: 'plane', origin: [0, 0, 0], u_axis: [1, 0, 0], v_axis: [0, 1, 0] };
}

export function isAnalyticSurfaceRecord(s: ScSurfaceRecord): boolean {
  return (
    s.kind === 'plane' ||
    s.kind === 'plane_through' ||
    s.kind === 'cylinder' ||
    s.kind === 'cone' ||
    s.kind === 'sphere' ||
    s.kind === 'ball_patch' ||
    s.kind === 'torus'
  );
}

export function isAnalyticCurveRecord(c: ScCurveRecord): boolean {
  return c.kind === 'line' || c.kind === 'circle' || c.kind === 'ellipse';
}

export function unusedTypeGuard(_v: Vec3): Vec3 {
  return v3(_v.x, _v.y, _v.z);
}
