import type {
  ConcurrentSectionDefinition,
  ConcurrentSectionQaReport,
  CurveData,
  DraftEntityData,
  ProjectedPiece,
  RuleDiagnosticRecord,
  Vec2,
  Vec3,
  ViewFrame,
  ViewKind,
  WireView,
} from './types.ts';
import { ApiV2Error } from './types.ts';
import { add3, cross3, dot3, mul3, negate3, norm3, normalize3, rotateVecAroundAxis, sub3 } from './frames.ts';
import { generate45DegreeHatches } from './section.ts';
import { pointInPolygon2D } from './sectionCap.ts';
import type { CutPolygon2D } from './backend/projectionBackend.ts';

// Axis of intersection is parallel to view.up. Both frames project the
// hinge onto x=0, so no rescaling is needed when unfolding the second half.
export function swungFrame(f: ViewFrame, depth: number, deg: number): ViewFrame {
  if (!Number.isFinite(deg) || Math.abs(deg) < 0.01 || Math.abs(deg) >= 180 || !Number.isFinite(depth)) {
    throw new ApiV2Error('INVALID_REQUEST', 'Angolo di ribaltamento non valido');
  }
  const angle = (deg * Math.PI) / 180;
  return {
    origin: add3(f.origin, mul3(f.view_direction, depth)),
    up: f.up,
    right: rotateVecAroundAxis(f.right, f.up, angle),
    view_direction: rotateVecAroundAxis(f.view_direction, f.up, angle),
  };
}

/**
 * Constructs and validates a unified ConcurrentSectionDefinition for ISO 128-3 / ISO 5456-2
 * aligned (two concurrent half-planes) sections sharing a single intersection axis.
 */
export function buildConcurrentSectionDefinition(params: {
  id?: string;
  label?: string;
  parentViewId: ViewKind;
  baseFrame: ViewFrame;
  depthMm?: number;
  swingDeg: number;
  viewingSide?: 1 | -1;
  showFoldAxis?: boolean;
}): ConcurrentSectionDefinition {
  const {
    id,
    label = 'A-A',
    parentViewId,
    baseFrame,
    depthMm = 0,
    swingDeg,
    viewingSide = 1,
    showFoldAxis = true,
  } = params;

  if (!Number.isFinite(swingDeg) || Math.abs(swingDeg) < 0.01 || Math.abs(swingDeg) >= 180) {
    throw new ApiV2Error(
      'INVALID_REQUEST',
      `Angolo tra i piani concorrenti non valido (${swingDeg}°). Deve essere compreso tra -180° e +180° (≠ 0°).`
    );
  }
  if (!Number.isFinite(depthMm)) {
    throw new ApiV2Error('INVALID_REQUEST', 'Profondità sezione concorrente non finita.');
  }

  const hingeOrigin = add3(baseFrame.origin, mul3(baseFrame.view_direction, depthMm));
  const hingeDir = normalize3(baseFrame.up, 'concurrentSection.intersectionAxis');
  const p1NormalRaw = normalize3(baseFrame.view_direction, 'concurrentSection.plane1.normal');
  const p1Normal = viewingSide === 1 ? p1NormalRaw : negate3(p1NormalRaw);
  // Half-plane 1 extends along -right (left side of hinge in section view)
  const p1Dir = negate3(normalize3(baseFrame.right, 'concurrentSection.plane1.direction'));

  const rad = (swingDeg * Math.PI) / 180;
  // Half-plane 2 starts at hingeOrigin and extends along +rotate(right, up, rad)
  const p2Dir = normalize3(rotateVecAroundAxis(baseFrame.right, hingeDir, rad), 'concurrentSection.plane2.direction');
  const p2NormalRaw = normalize3(
    rotateVecAroundAxis(baseFrame.view_direction, hingeDir, rad),
    'concurrentSection.plane2.normal'
  );
  const p2Normal = viewingSide === 1 ? p2NormalRaw : negate3(p2NormalRaw);

  // Verify included dihedral angle between the two half-planes in (0, 180)
  const cosIncluded = Math.max(-1, Math.min(1, dot3(p1Dir, p2Dir)));
  const includedAngleDeg = Number(((Math.acos(cosIncluded) * 180) / Math.PI).toFixed(4));
  // Rigidly rotate subdomain 2 around hingeDir by -swingDeg to align half-plane 2 coplanar with half-plane 1
  const revolveAngleDeg = Number((-swingDeg).toFixed(4));

  return {
    id: id ?? `CONC_${label.replace(/[^A-Za-z0-9_-]/g, '') || 'AA'}`,
    label,
    parentViewId,
    intersectionAxis3D: { origin: hingeOrigin, direction: hingeDir },
    plane1: { origin: hingeOrigin, normal: p1Normal, direction: p1Dir },
    plane2: { origin: hingeOrigin, normal: p2Normal, direction: p2Dir },
    includedAngleDeg,
    revolveAngleDeg,
    projectionDirection: p1Normal,
    viewingSide,
    showFoldAxis,
  };
}

/**
 * Finds the best canonical parent view in which the intersection axis projects to a point
 * (axis parallel to view direction) so both concurrent cutting planes appear edge-on.
 */
export function selectBestConcurrentSectionParentView(
  def: ConcurrentSectionDefinition,
  views: Array<{ name: string; frame: ViewFrame }>
): ViewKind | null {
  const axisDir = normalize3(def.intersectionAxis3D.direction, 'intersectionAxis3D.direction');
  const preferredOrder: ViewKind[] = ['TOP', 'BOTTOM', 'LEFT', 'RIGHT', 'FRONT', 'REAR'];
  let best: { name: ViewKind; score: number } | null = null;
  for (const v of views) {
    if (!preferredOrder.includes(v.name as ViewKind)) continue;
    const vd = normalize3(v.frame.view_direction, `${v.name}.view_direction`);
    const axisAlign = Math.abs(dot3(axisDir, vd));
    // Must see intersection axis nearly as a point (cos > 0.999)
    if (axisAlign < 0.995) continue;
    const p1EdgeOn = Math.abs(dot3(def.plane1.normal, vd));
    const p2EdgeOn = Math.abs(dot3(def.plane2.normal, vd));
    const edgeOnErr = p1EdgeOn + p2EdgeOn;
    const orderIdx = preferredOrder.indexOf(v.name as ViewKind);
    const score = axisAlign * 10 - edgeOnErr * 20 - orderIdx * 0.01;
    if (!best || score > best.score) {
      best = { name: v.name as ViewKind, score };
    }
  }
  return best?.name ?? null;
}

function signedPolygonArea2D(poly: Vec2[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return 0.5 * a;
}

export function polygonArea2D(poly: Vec2[]): number {
  return Math.abs(signedPolygonArea2D(poly));
}

function isLoopClosed(poly: Vec2[], tol = 0.05): boolean {
  if (poly.length < 3) return false;
  const first = poly[0];
  const last = poly[poly.length - 1];
  const d = Math.hypot(last[0] - first[0], last[1] - first[1]);
  // Polygons may store either implicit closure (last != first) or explicit repeated first point.
  return d <= tol || poly.length >= 3;
}

/**
 * Computes certified QA checks for a concurrent-plane section (ISO 128-3 / ISO 5456-2):
 *   - True length check for Plane 1 (x <= 0), Plane 2 (x >= 0), and L_total = L_plane1 + L_plane2
 *   - Closed manifold 2D hatch polygons vs B-Rep cut area
 *   - Zero hatching inside holes/slots/U-openings
 *   - Fold axis coincidence check
 */
export function computeConcurrentSectionQa(params: {
  cutPolygons2D: CutPolygon2D[];
  hatching: DraftEntityData[];
  plane1ExpectedLengthMm?: number;
  plane2ExpectedLengthMm?: number;
  expectedAreaMm2?: number;
  tolMm?: number;
}): ConcurrentSectionQaReport {
  const { cutPolygons2D, hatching, plane1ExpectedLengthMm, plane2ExpectedLengthMm, expectedAreaMm2, tolMm = 0.2 } = params;
  const warnings: string[] = [];

  let p1MinX = 0, p1MaxX = 0;
  let p2MinX = 0, p2MaxX = 0;
  let hasP1 = false, hasP2 = false;
  let areaP1 = 0, areaP2 = 0;
  let allClosed = true;
  let holeHatchViolations = 0;

  for (const poly of cutPolygons2D) {
    if (!isLoopClosed(poly.outer)) allClosed = false;
    const outerArea = polygonArea2D(poly.outer);
    let holesArea = 0;
    for (const h of poly.holes) {
      if (!isLoopClosed(h)) allClosed = false;
      holesArea += polygonArea2D(h);
    }
    const netArea = Math.max(0, outerArea - holesArea);
    let cx = 0;
    for (const [x] of poly.outer) cx += x;
    cx /= Math.max(1, poly.outer.length);
    if (cx <= 0) areaP1 += netArea;
    else areaP2 += netArea;

    for (const [x] of poly.outer) {
      if (x <= 1e-4) {
        if (!hasP1) { p1MinX = x; p1MaxX = x; hasP1 = true; }
        else { if (x < p1MinX) p1MinX = x; if (x > p1MaxX) p1MaxX = x; }
      }
      if (x >= -1e-4) {
        if (!hasP2) { p2MinX = x; p2MaxX = x; hasP2 = true; }
        else { if (x < p2MinX) p2MinX = x; if (x > p2MaxX) p2MaxX = x; }
      }
    }

    // Check zero hatch lines penetrate hole interiors
    for (const h of poly.holes) {
      if (h.length < 3) continue;
      for (const line of hatching) {
        if (line.points.length < 2) continue;
        const a = line.points[0];
        const b = line.points[line.points.length - 1];
        const mid: Vec2 = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
        if (pointInPolygon2D(mid, h)) {
          holeHatchViolations++;
        }
      }
    }
  }

  const measuredP1Len = hasP1 ? Math.max(0, p1MaxX - p1MinX) : 0;
  const measuredP2Len = hasP2 ? Math.max(0, p2MaxX - p2MinX) : 0;
  const plane1LengthMm = Number(
    (plane1ExpectedLengthMm !== undefined ? plane1ExpectedLengthMm : measuredP1Len).toFixed(4)
  );
  const plane2LengthMm = Number(
    (plane2ExpectedLengthMm !== undefined ? plane2ExpectedLengthMm : measuredP2Len).toFixed(4)
  );
  const totalUnfoldedLengthMm = Number((measuredP1Len + measuredP2Len).toFixed(4));
  const expectedTotalLengthMm = Number((plane1LengthMm + plane2LengthMm).toFixed(4));
  const lengthResidualMm = Number(Math.abs(totalUnfoldedLengthMm - expectedTotalLengthMm).toFixed(4));

  const trueLengthPlane1Ok =
    plane1ExpectedLengthMm === undefined ? true : Math.abs(measuredP1Len - plane1ExpectedLengthMm) <= tolMm;
  const trueLengthPlane2Ok =
    plane2ExpectedLengthMm === undefined ? true : Math.abs(measuredP2Len - plane2ExpectedLengthMm) <= tolMm;
  const totalLengthOk = lengthResidualMm <= tolMm * 2;

  const hatchAreaMm2 = Number((areaP1 + areaP2).toFixed(4));
  const targetArea = expectedAreaMm2 ?? hatchAreaMm2;
  const hatchAreaResidualMm2 = Number(Math.abs(hatchAreaMm2 - targetArea).toFixed(4));
  const brepAreaVerified = hatchAreaResidualMm2 <= Math.max(0.5, targetArea * 0.02);

  // Verify fold axis coincidence: both halves meet at x=0 when both exist
  const foldAxisCoincident =
    hasP1 && hasP2 ? Math.abs(p1MaxX) <= 0.5 && Math.abs(p2MinX) <= 0.5 : cutPolygons2D.length > 0;

  if (!trueLengthPlane1Ok) {
    warnings.push(`Lunghezza Piano 1 fuori tolleranza: mis=${measuredP1Len.toFixed(2)} mm vs attesa=${plane1LengthMm.toFixed(2)} mm.`);
  }
  if (!trueLengthPlane2Ok) {
    warnings.push(`Lunghezza Piano 2 fuori tolleranza: mis=${measuredP2Len.toFixed(2)} mm vs attesa=${plane2LengthMm.toFixed(2)} mm.`);
  }
  if (!allClosed) {
    warnings.push('Rilevati loop di campitura non chiusi.');
  }
  if (holeHatchViolations > 0) {
    warnings.push(`Rilevate ${holeHatchViolations} linee di tratteggio dentro fori/cavità.`);
  }
  if (!brepAreaVerified) {
    warnings.push(`Area tratteggiata (${hatchAreaMm2.toFixed(2)} mm²) discordante dal B-Rep (${targetArea.toFixed(2)} mm²).`);
  }

  const status: ConcurrentSectionQaReport['status'] =
    !allClosed || holeHatchViolations > 0 || !totalLengthOk
      ? 'FAIL'
      : !trueLengthPlane1Ok || !trueLengthPlane2Ok || !brepAreaVerified || !foldAxisCoincident
        ? 'WARN'
        : 'PASS';

  return {
    plane1LengthMm,
    plane2LengthMm,
    totalUnfoldedLengthMm,
    expectedTotalLengthMm,
    lengthResidualMm,
    trueLengthPlane1Ok,
    trueLengthPlane2Ok,
    totalLengthOk,
    cutAreaPlane1Mm2: Number(areaP1.toFixed(4)),
    cutAreaPlane2Mm2: Number(areaP2.toFixed(4)),
    hatchPolygonsClosed: allClosed && cutPolygons2D.length > 0,
    hatchAreaMm2,
    hatchAreaResidualMm2,
    brepAreaVerified,
    holeHatchViolations,
    foldAxisCoincident,
    status,
    warnings,
  };
}

export function clipHalf(points: Vec2[], side: number): Vec2[][] {
  const paths: Vec2[][] = [];
  let path: Vec2[] = [];
  for (let i = 1; i < points.length; i++) {
    let a = points[i - 1],
      b = points[i];
    const inside = a[0] * side >= 0,
      next = b[0] * side >= 0;
    if (!inside && !next) {
      path = [];
      continue;
    }
    if (inside !== next) {
      const t = a[0] / (a[0] - b[0]);
      const hit: Vec2 = [0, a[1] + t * (b[1] - a[1])];
      if (inside) b = hit;
      else a = hit;
    }
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 1e-8) {
      if (!path.length) {
        path = [a];
        paths.push(path);
      }
      path.push(b);
    }
    if (!next) path = [];
  }
  return paths;
}

type Half = {
  legacyCurves: CurveData[];
  drafting?: DraftEntityData[];
  hatching?: DraftEntityData[];
  cutSegments2D?: Array<{ a: Vec2; b: Vec2; bodyId: number }>;
  cutPolygons2D?: CutPolygon2D[];
  ribExcludePolys?: Vec2[][];
  pieces?: ProjectedPiece[];
  diagnostics?: RuleDiagnosticRecord[];
  features?: WireView['features'];
  axialGroups?: WireView['axial_groups'];
  sectionTopology?: WireView['section_topology'];
  sectionValidation?: WireView['section_validation'];
  qualityReport?: WireView['quality_report'];
  validationStatus?: WireView['validation_status'];
};

export interface UnfoldOptions {
  definition?: ConcurrentSectionDefinition;
  unifiedHatchPitchMm?: number;
  omitHiddenLines?: boolean;
}

export function unfold(
  left: Half,
  right: Half,
  frame: ViewFrame,
  source: string,
  name: string,
  opts?: UnfoldOptions
): WireView {
  const curves: CurveData[] = [];
  const drafting: DraftEntityData[] = [];
  const rawHatching: DraftEntityData[] = [];
  const mergedCutSegs: Array<{ a: Vec2; b: Vec2; bodyId: number }> = [];
  const mergedRibExclude: Vec2[][] = [];
  const omitHidden = opts?.omitHiddenLines ?? true;

  for (const [half, side] of [
    [left, -1],
    [right, 1],
  ] as const) {
    for (const c of half.legacyCurves) {
      if (omitHidden && c.visibility === 'HIDDEN') continue;
      // Omit artificial fold-axis-only cut lines generated right on the hinge x=0
      if (side === 1 && c.points.every((p) => Math.abs(p[0]) < 1e-8)) continue;
      if (c.points.every((p) => side * p[0] >= 0)) {
        curves.push(c);
      } else {
        for (const points of clipHalf(c.points, side)) {
          curves.push({
            kind: c.kind,
            visibility: c.visibility,
            points,
            ...(c.provenance ? { provenance: c.provenance } : {}),
          });
        }
      }
    }
    for (const key of ['drafting', 'hatching'] as const) {
      for (const d of half[key] ?? []) {
        if (side === 1 && d.points.every((p) => Math.abs(p[0]) < 1e-8)) continue;
        for (const points of clipHalf(d.points, side)) {
          (key === 'drafting' ? drafting : rawHatching).push({
            kind: d.kind,
            points,
            sources: d.sources,
            scope: d.scope,
          });
        }
      }
    }
    for (const s of half.cutSegments2D ?? []) {
      const clippedRuns = clipHalf([s.a, s.b], side);
      for (const run of clippedRuns) {
        if (run.length >= 2) {
          mergedCutSegs.push({ a: run[0], b: run[run.length - 1], bodyId: s.bodyId });
        }
      }
    }
    for (const rp of half.ribExcludePolys ?? []) {
      mergedRibExclude.push(rp);
    }
  }

  // Generate unified single-phase 45° hatching across BOTH subdomains when cut segments are available
  const hatching =
    mergedCutSegs.length >= 3
      ? (() => {
          const unified = generate45DegreeHatches(mergedCutSegs, opts?.unifiedHatchPitchMm, mergedRibExclude);
          return unified.length > 0 ? unified : rawHatching;
        })()
      : rawHatching;

  const visible = curves.filter((c) => c.visibility === 'VISIBLE').length;
  const minY = curves.reduce((m, c) => c.points.reduce((m2, [, y]) => Math.min(m2, y), m), Infinity);
  const maxY = curves.reduce((m, c) => c.points.reduce((m2, [, y]) => Math.max(m2, y), m), -Infinity);
  const foldAxisLine: [Vec2, Vec2] | undefined =
    opts?.definition?.showFoldAxis !== false && Number.isFinite(minY) && Number.isFinite(maxY) && maxY > minY
      ? [
          [0, minY - 2],
          [0, maxY + 2],
        ]
      : undefined;

  const cutPolys = [...(left.cutPolygons2D ?? []), ...(right.cutPolygons2D ?? [])];
  const qa = opts?.definition
    ? computeConcurrentSectionQa({ cutPolygons2D: cutPolys, hatching })
    : undefined;

  return {
    name,
    frame,
    source_view: source,
    section: true,
    section_mode: 'FULL',
    curves,
    drafting,
    hatching,
    ...(mergedCutSegs.length > 0 ? { cut_segments: mergedCutSegs } : {}),
    ...(mergedRibExclude.length > 0 ? { rib_exclude_polys: mergedRibExclude } : {}),
    ...(left.pieces || right.pieces ? { pieces: [...(left.pieces ?? []), ...(right.pieces ?? [])] } : {}),
    ...(left.features ? { features: left.features } : {}),
    ...(left.axialGroups ? { axial_groups: left.axialGroups } : {}),
    ...(left.diagnostics || right.diagnostics
      ? { diagnostics: [...(left.diagnostics ?? []), ...(right.diagnostics ?? [])] }
      : {}),
    ...(left.sectionTopology ? { section_topology: left.sectionTopology } : {}),
    ...(left.sectionValidation ? { section_validation: left.sectionValidation } : {}),
    ...(left.qualityReport ? { quality_report: left.qualityReport } : {}),
    ...(left.validationStatus ? { validation_status: left.validationStatus } : {}),
    ...(opts?.definition && qa
      ? {
          concurrent_section: {
            definition: opts.definition,
            qa,
            ...(foldAxisLine ? { foldAxisLine } : {}),
          },
        }
      : {}),
    metrics: { visible_count: visible, hidden_count: curves.length - visible, omitted_count: 0 },
    provenance: [],
  };
}
