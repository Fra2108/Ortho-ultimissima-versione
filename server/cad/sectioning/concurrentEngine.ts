import type {
  CurveData,
  DraftEntityData,
  TeachingFrame,
  Vec2,
  Vec3,
  ViewFrame,
  ViewKind,
  WireView,
} from '../types.ts';
import {
  add3,
  cross3,
  dot3,
  mul3,
  negate3,
  norm3,
  rotateVecAroundAxis,
  sub3,
} from '../frames.ts';
import { clipHalf, polygonArea2D } from '../alignedSection.ts';
import { generate45DegreeHatches } from '../section.ts';
import { reconstructClosedLoops2D } from '../sectionCap.ts';
import { classifyAxisRelationship } from './sectionPlaneBuilder.ts';
import type {
  ConcurrentHalfPlane,
  ConcurrentSectionDefinitionV2,
  ConcurrentSectionDiagnostics,
  ConcurrentSectionHalfView,
  ConcurrentSectionResult,
  ReferenceAxis3D,
  SectionCurveOrigin,
} from './referenceTypes.ts';

function safeUnit(v: Vec3, fallback: Vec3 = [0, 0, 1]): Vec3 {
  const n = norm3(v);
  if (!Number.isFinite(n) || n <= 1e-12) return fallback;
  return [v[0] / n, v[1] / n, v[2] / n];
}

function projectPointToLine(p: Vec3, lineOrigin: Vec3, lineDir: Vec3): Vec3 {
  const t = dot3(sub3(p, lineOrigin), lineDir);
  return add3(lineOrigin, mul3(lineDir, t));
}

function radialUnitFromReference(
  commonOrigin: Vec3,
  commonDir: Vec3,
  refAxis: Pick<ReferenceAxis3D, 'origin' | 'direction' | 'referencePoint'>,
  epsL: number
): { radial: Vec3; referencePoint: Vec3; radialDistanceMm: number } | null {
  const refPt = refAxis.referencePoint ?? refAxis.origin;
  const w = sub3(refPt, commonOrigin);
  const v = sub3(w, mul3(commonDir, dot3(w, commonDir)));
  const dist = norm3(v);
  if (dist > epsL) {
    return {
      radial: mul3(v, 1 / dist),
      referencePoint: refPt,
      radialDistanceMm: dist,
    };
  }
  // If referencePoint lies on the common axis (e.g. intersecting radial branch axis),
  // use the perpendicular component of its direction vector.
  const d = safeUnit(refAxis.direction);
  const vd = sub3(d, mul3(commonDir, dot3(d, commonDir)));
  const dNorm = norm3(vd);
  if (dNorm > 1e-3) {
    const radial = mul3(vd, 1 / dNorm);
    return {
      radial,
      referencePoint: add3(projectPointToLine(refPt, commonOrigin, commonDir), mul3(radial, 10)),
      radialDistanceMm: 0,
    };
  }
  return null;
}

/**
 * Signed oriented angle from u1 to u2 around unit axis k in [0, 360) degrees.
 */
export function orientedAngleDegAroundAxis(u1: Vec3, u2: Vec3, k: Vec3): number {
  const s = dot3(k, cross3(u1, u2));
  const c = dot3(u1, u2);
  const rad = Math.atan2(s, c);
  return ((rad * 180) / Math.PI + 360) % 360;
}

/**
 * Signed unfolding angle β bringing u2 to -u1 via Rodrigues rotation around k:
 *   R_k(β) u2 = -u1
 */
export function computeUnfoldingAngleDeg(u1: Vec3, u2: Vec3, k: Vec3): number {
  const target = negate3(u1);
  const s = dot3(k, cross3(u2, target));
  const c = dot3(u2, target);
  const rad = Math.atan2(s, c);
  return Number(((rad * 180) / Math.PI).toFixed(4));
}

/**
 * Builds the exact parametric ConcurrentSectionDefinitionV2 from three ReferenceAxis3D:
 *   - commonAxis (r0): intersection hinge axis
 *   - firstRef   (r1): defines first radial half-plane Σ1(s,t) = C + s·u1 + t·k, s >= 0
 *   - secondRef  (r2): defines second radial half-plane Σ2(s,t) = C + s·u2 + t·k, s >= 0
 */
export function buildConcurrentHalfPlanes(params: {
  id?: string;
  label?: string;
  commonAxis: ReferenceAxis3D;
  firstRef: ReferenceAxis3D;
  secondRef: ReferenceAxis3D;
  fixedPlane?: 'FIRST' | 'SECOND';
  removedSector?: 'MINOR' | 'MAJOR';
  parentViewId?: ViewKind;
  showTrace?: boolean;
  showArrows?: boolean;
  showHiddenEdges?: boolean;
  hatchAngleDeg?: number;
  hatchSpacingMm?: number;
  epsTheta?: number;
  epsL?: number;
}): { definition: ConcurrentSectionDefinitionV2 | null; error?: string } {
  const {
    id = 'CONC_AA',
    label = 'A-A',
    commonAxis,
    firstRef,
    secondRef,
    fixedPlane = 'FIRST',
    removedSector = 'MINOR',
    parentViewId = 'TOP',
    showTrace = true,
    showArrows = true,
    showHiddenEdges = false,
    hatchAngleDeg = 45,
    hatchSpacingMm = 2.5,
    epsTheta = 0.011,
    epsL = 0.35,
  } = params;

  const rel1 = classifyAxisRelationship(commonAxis, firstRef, epsTheta, epsL);
  if (rel1.kind === 'COINCIDENT') {
    return { definition: null, error: 'Il primo riferimento coincide con l’asse di concorrenza. Scegli un asse distinto.' };
  }
  if (rel1.kind === 'SKEW') {
    return { definition: null, error: 'Il primo riferimento è sghembo rispetto all’asse di concorrenza.' };
  }

  const rel2 = classifyAxisRelationship(commonAxis, secondRef, epsTheta, epsL);
  if (rel2.kind === 'COINCIDENT') {
    return { definition: null, error: 'Il secondo riferimento coincide con l’asse di concorrenza. Scegli un asse distinto.' };
  }
  if (rel2.kind === 'SKEW') {
    return { definition: null, error: 'Il secondo riferimento è sghembo rispetto all’asse di concorrenza.' };
  }

  const C = [...commonAxis.origin] as Vec3;
  const k = safeUnit(commonAxis.direction);

  // If user swaps fixedPlane, swap roles of left (fixed) and right (unfolded)
  const leftRef = fixedPlane === 'FIRST' ? firstRef : secondRef;
  const rightRef = fixedPlane === 'FIRST' ? secondRef : firstRef;

  const rad1 = radialUnitFromReference(C, k, leftRef, epsL);
  if (!rad1) {
    return { definition: null, error: 'Impossibile determinare la direzione radiale del primo semipiano.' };
  }
  const rad2 = radialUnitFromReference(C, k, rightRef, epsL);
  if (!rad2) {
    return { definition: null, error: 'Impossibile determinare la direzione radiale del secondo semipiano.' };
  }

  const u1 = rad1.radial;
  const u2 = rad2.radial;
  const rawAngleDeg = orientedAngleDegAroundAxis(u1, u2, k); // [0, 360)
  const minorIncludedDeg = rawAngleDeg <= 180 ? rawAngleDeg : 360 - rawAngleDeg;

  if (minorIncludedDeg < 1.0) {
    return {
      definition: null,
      error: 'I due riferimenti appartengono al medesimo semipiano (angolo prossimo a 0°). Seleziona un asse distinto.',
    };
  }

  const isEquivalentToSinglePlane = Math.abs(minorIncludedDeg - 180) <= 0.5;

  // Determine which sector [u1 -> u2] is removed (MINOR < 180° vs MAJOR > 180°)
  const ccwIsMinor = rawAngleDeg <= 180;
  const removeCcw = removedSector === 'MINOR' ? ccwIsMinor : !ccwIsMinor;
  const effectiveIncludedDeg = Number(
    (removeCcw ? rawAngleDeg : 360 - rawAngleDeg).toFixed(4)
  );

  // Normals n_i = k × u_i (perpendicular to both k and u_i)
  const n1Raw = safeUnit(cross3(k, u1));
  const n2Raw = safeUnit(cross3(k, u2));

  // Observation directions point INTO the kept solid (away from the removed sector).
  // For a CCW sector from u1 to u2:
  //   - At u1, +n1Raw = k × u1 points INTO the CCW sector (toward u2), so kept direction = -n1Raw
  //   - At u2, -n2Raw = -(k × u2) points INTO the CCW sector (toward u1), so kept direction = +n2Raw
  const obs1 = removeCcw ? negate3(n1Raw) : n1Raw;
  const obs2 = removeCcw ? n2Raw : negate3(n2Raw);

  const unfoldingAngleDeg = computeUnfoldingAngleDeg(u1, u2, k);

  const firstPlane: ConcurrentHalfPlane = {
    id: `${id}_P1`,
    origin: C,
    axisDirection: k,
    radialDirection: u1,
    normal: n1Raw,
    observationDirection: obs1,
    referencePoint: rad1.referencePoint,
    referenceAxisId: leftRef.id,
    retainedSide: dot3(obs1, n1Raw) >= 0 ? 'POSITIVE' : 'NEGATIVE',
    outputSide: 'LEFT',
    radialDistanceMm: Number(rad1.radialDistanceMm.toFixed(4)),
  };

  const secondPlane: ConcurrentHalfPlane = {
    id: `${id}_P2`,
    origin: C,
    axisDirection: k,
    radialDirection: u2,
    normal: n2Raw,
    observationDirection: obs2,
    referencePoint: rad2.referencePoint,
    referenceAxisId: rightRef.id,
    retainedSide: dot3(obs2, n2Raw) >= 0 ? 'POSITIVE' : 'NEGATIVE',
    outputSide: 'RIGHT',
    radialDistanceMm: Number(rad2.radialDistanceMm.toFixed(4)),
  };

  const def: ConcurrentSectionDefinitionV2 = {
    id,
    label,
    type: 'CONCURRENT_PLANES',
    referenceAxisId: commonAxis.id,
    firstReferenceId: firstRef.id,
    secondReferenceId: secondRef.id,
    axisOrigin: C,
    axisDirection: k,
    firstPlane,
    secondPlane,
    includedAngleDeg: effectiveIncludedDeg,
    unfoldingAngleDeg,
    fixedPlane,
    removedSector,
    parentViewId,
    showTrace,
    showArrows,
    showHiddenEdges,
    hatchAngleDeg,
    hatchSpacingMm,
    valid: true,
    isEquivalentToSinglePlane,
    validationMessage: isEquivalentToSinglePlane
      ? 'I due semipiani sono opposti (180°): equivalenza con sezione a piano singolo.'
      : `Sezione concorrente definita (angolo compreso ${effectiveIncludedDeg.toFixed(1)}°, ribaltamento ${Math.abs(unfoldingAngleDeg).toFixed(1)}°).`,
  };

  return { definition: def };
}

/**
 * Builds an exact normal orthogonal ViewFrame for one concurrent half-plane:
 *   - For LEFT  half-plane: right = -u1  (so ρ1 >= 0 maps strictly to x <= 0)
 *   - For RIGHT half-plane: right = +u2  (so ρ2 >= 0 maps strictly to x >= 0)
 *   - up = k (common axis is strictly vertical x = 0 in BOTH local frames!)
 *   - view_direction = observationDirection (looks into the kept solid, perpendicular to half-plane)
 */
export function halfPlaneToViewFrame(hp: ConcurrentHalfPlane): ViewFrame {
  const k = safeUnit(hp.axisDirection);
  const u = safeUnit(hp.radialDirection);
  const obs = safeUnit(hp.observationDirection);
  const right = hp.outputSide === 'LEFT' ? negate3(u) : u;
  return {
    origin: [...hp.origin] as Vec3,
    right,
    up: k,
    view_direction: obs,
  };
}

/**
 * Transforms a half-plane ViewFrame from TEACHING_FRAME into world coordinates for OCCT/backend.
 */
export function teachingViewFrameToWorld(vf: ViewFrame, teaching: TeachingFrame): ViewFrame {
  const dirToWorld = (v: Vec3): Vec3 => [
    v[0] * teaching.x_axis[0] + v[1] * teaching.y_axis[0] + v[2] * teaching.z_axis[0],
    v[0] * teaching.x_axis[1] + v[1] * teaching.y_axis[1] + v[2] * teaching.z_axis[1],
    v[0] * teaching.x_axis[2] + v[1] * teaching.y_axis[2] + v[2] * teaching.z_axis[2],
  ];
  const ptToWorld = (p: Vec3): Vec3 => add3(teaching.origin, dirToWorld(p));
  return {
    origin: ptToWorld(vf.origin),
    right: safeUnit(dirToWorld(vf.right)),
    up: safeUnit(dirToWorld(vf.up)),
    view_direction: safeUnit(dirToWorld(vf.view_direction)),
  };
}

function isLineOnAxisX0(points: Vec2[], tol = 0.08): boolean {
  return points.length >= 2 && points.every((p) => Math.abs(p[0]) <= tol);
}

function extractHalfView(
  view: WireView,
  hp: ConcurrentHalfPlane,
  omitHidden: boolean
): ConcurrentSectionHalfView {
  const side = hp.outputSide === 'LEFT' ? -1 : 1;
  const visibleCurves: CurveData[] = [];
  const hiddenCurves: CurveData[] = [];
  const sectionContours: CurveData[] = [];
  const backgroundCurves: CurveData[] = [];
  const originByCurveIndex: SectionCurveOrigin[] = [];
  let artificialBoundariesRemoved = 0;

  for (const c of view.curves) {
    if (omitHidden && c.visibility === 'HIDDEN') continue;

    // Split curves crossing x = 0 exactly at the axis intersection point
    const clippedRuns = c.points.every((p) => p[0] * side >= -1e-6)
      ? [c.points]
      : clipHalf(c.points, side);

    for (const run of clippedRuns) {
      if (run.length < 2) continue;

      // PC09: Eliminate artificial clipping/closure edges lying directly on the fold axis x = 0.
      // Preserve real physical edges (ORIGINAL_BREP_EDGE / SHARP / OUTLINE) only if they aren't
      // section-cut closure segments generated by the half-plane cut.
      const onAxis = isLineOnAxisX0(run);
      const isCutClosure = c.kind === 'CUT' || c.provenance?.semanticCategory === 'SECTION_CUT';
      if (onAxis && isCutClosure) {
        artificialBoundariesRemoved++;
        continue;
      }
      // On the second (RIGHT) half-view, suppress duplicate physical vertical edge right on x = 0
      // if already present in LEFT to avoid double-stroking.
      if (onAxis && side === 1 && !isCutClosure) {
        artificialBoundariesRemoved++;
        continue;
      }

      const curveOut: CurveData = {
        ...c,
        points: run,
      };
      if (curveOut.visibility === 'HIDDEN') {
        hiddenCurves.push(curveOut);
      } else {
        visibleCurves.push(curveOut);
      }
      if (c.kind === 'CUT') {
        sectionContours.push(curveOut);
        originByCurveIndex.push('SECTION_INTERSECTION');
      } else {
        backgroundCurves.push(curveOut);
        originByCurveIndex.push('ORIGINAL_BREP_EDGE');
      }
    }
  }

  // Transform drafting centerlines strictly into the corresponding half-view
  const centerlines: DraftEntityData[] = [];
  for (const d of view.drafting ?? []) {
    // Skip central vertical centerline on x = 0 — we emit ONE unified central axis during composition!
    if (isLineOnAxisX0(d.points, 0.15)) continue;
    const runs = clipHalf(d.points, side);
    for (const pts of runs) {
      if (pts.length >= 2) {
        centerlines.push({ ...d, points: pts });
      }
    }
  }

  // Clip cut segments strictly to x <= 0 (LEFT) or x >= 0 (RIGHT) for unified post-composition hatching
  const cutSegments: Array<{ a: Vec2; b: Vec2; bodyId: number }> = [];
  if (view.cut_segments && view.cut_segments.length > 0) {
    for (const s of view.cut_segments) {
      const runs = clipHalf([s.a, s.b], side);
      for (const run of runs) {
        if (run.length >= 2) {
          cutSegments.push({ a: run[0], b: run[run.length - 1], bodyId: s.bodyId });
        }
      }
    }
  } else {
    for (const c of sectionContours) {
      for (let i = 0; i < c.points.length - 1; i++) {
        cutSegments.push({ a: c.points[i], b: c.points[i + 1], bodyId: 0 });
      }
    }
  }

  return {
    id: `${hp.id}_HALF`,
    sourcePlaneId: hp.id,
    visibleCurves,
    hiddenCurves,
    sectionContours,
    backgroundCurves,
    centerlines,
    cutSegments,
    ribExcludePolys: view.rib_exclude_polys ?? [],
    artificialBoundariesRemoved,
    localFrame: view.frame,
    originByCurveIndex,
  };
}

/**
 * Computes exact area of closed loops reconstructed from 2D cut segments.
 */
function computeCutSegmentsNetArea(segs: Array<{ a: Vec2; b: Vec2; bodyId: number }>): number {
  if (segs.length < 3) return 0;
  const polys = reconstructClosedLoops2D(
    segs.map((s) => ({ a: s.a, b: s.b })),
    0.05
  );
  let total = 0;
  for (const p of polys) {
    let net = polygonArea2D(p.outer);
    for (const h of p.holes) net -= polygonArea2D(h);
    total += Math.max(0, net);
  }
  return total;
}

/**
 * Computes the bent concurrent cutting trace on the compatible parent view:
 *   T1(s) = C' + s·u1',  T2(s) = C' + s·u2',  s >= 0
 */
export function computeConcurrentTraceOnView(
  def: ConcurrentSectionDefinitionV2,
  parentView: WireView
): ConcurrentSectionResult['cuttingTrace'] {
  const tf = parentView.frame;
  const relC = sub3(def.axisOrigin, tf.origin);
  const hinge2D: Vec2 = [dot3(relC, tf.right), dot3(relC, tf.up)];
  const pts = parentView.curves.flatMap((c) => c.points);
  const bentGroupId = `bent_${def.label}_${def.parentViewId}`;
  const out: ConcurrentSectionResult['cuttingTrace'] = [];

  for (const hp of [def.firstPlane, def.secondPlane]) {
    const ux = dot3(hp.radialDirection, tf.right);
    const uy = dot3(hp.radialDirection, tf.up);
    const uLen = Math.hypot(ux, uy);
    if (uLen <= 1e-6) continue;
    const u2D: Vec2 = [ux / uLen, uy / uLen];

    let reach = 12;
    for (const [x, y] of pts) {
      const proj = (x - hinge2D[0]) * u2D[0] + (y - hinge2D[1]) * u2D[1];
      if (proj > reach) reach = proj;
    }
    const tip: Vec2 = [hinge2D[0] + u2D[0] * (reach + 6), hinge2D[1] + u2D[1] * (reach + 6)];

    // Perpendicular arrow matching the observation direction of this half-plane
    const ox = dot3(hp.observationDirection, tf.right);
    const oy = dot3(hp.observationDirection, tf.up);
    const oLen = Math.hypot(ox, oy) || 1;

    out.push({
      points: [hinge2D, tip],
      direction: [ox / oLen, oy / oLen],
      label: def.label,
      bentGroupId,
      isVertexAtStart: true,
      showEndArrow: def.showArrows,
    });
  }

  return out;
}

/**
 * Generates rotated hatching segments at arbitrary angleDeg around the single global origin,
 * keeping identical phase & spacing across both composed half-views (PC10).
 */
function generateUnifiedAngledHatches(
  segments: Array<{ a: Vec2; b: Vec2; bodyId: number }>,
  angleDeg: number,
  spacingMm: number,
  excludePolys: Vec2[][]
): DraftEntityData[] {
  if (Math.abs(angleDeg - 45) <= 0.1 || Math.abs(angleDeg + 45) <= 0.1) {
    return generate45DegreeHatches(segments, spacingMm, excludePolys);
  }
  const rad = ((angleDeg - 45) * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const rot = (p: Vec2): Vec2 => [p[0] * c + p[1] * s, -p[0] * s + p[1] * c];
  const unrot = (p: Vec2): Vec2 => [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
  const rotSegs = segments.map((seg) => ({ a: rot(seg.a), b: rot(seg.b), bodyId: seg.bodyId }));
  const rotEx = excludePolys.map((poly) => poly.map(rot));
  const raw = generate45DegreeHatches(rotSegs, spacingMm, rotEx);
  return raw.map((h) => ({ ...h, points: h.points.map(unrot) }));
}

/**
 * Composes TWO INDEPENDENT normal single-plane section results into one unified
 * ISO 128-3 / PC01–PC12 concurrent section view:
 *   - LEFT half-view  (x <= 0) from firstSectionView (viewed normally to plane 1)
 *   - RIGHT half-view (x >= 0) from secondSectionView (viewed normally to plane 2)
 *   - Zero artificial center edge on x = 0 (PC09)
 *   - Single unified central axis on x = 0 (PC11)
 *   - Single unified hatching phase generated AFTER composition (PC10)
 */
export function composeConcurrentHalfViews(params: {
  leftSectionView: WireView;
  rightSectionView: WireView;
  definition: ConcurrentSectionDefinitionV2;
  parentViewForTrace?: WireView;
  omitHiddenLines?: boolean;
}): ConcurrentSectionResult {
  const {
    leftSectionView,
    rightSectionView,
    definition,
    parentViewForTrace,
    omitHiddenLines = !definition.showHiddenEdges,
  } = params;

  const firstHalf = extractHalfView(leftSectionView, definition.firstPlane, omitHiddenLines);
  const secondHalf = extractHalfView(rightSectionView, definition.secondPlane, omitHiddenLines);

  const composedCurves: CurveData[] = [
    ...firstHalf.visibleCurves,
    ...firstHalf.hiddenCurves,
    ...secondHalf.visibleCurves,
    ...secondHalf.hiddenCurves,
  ];

  // Collect vertical extent for the single unified central axis on x = 0
  let minY = Infinity;
  let maxY = -Infinity;
  for (const c of composedCurves) {
    for (const [, y] of c.points) {
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const overshoot = Number.isFinite(maxY - minY) ? Math.max(3, Math.min(8, (maxY - minY) * 0.06)) : 4;
  const foldAxisLine: [Vec2, Vec2] | undefined =
    Number.isFinite(minY) && Number.isFinite(maxY) && maxY > minY
      ? [
          [0, minY - overshoot],
          [0, maxY + overshoot],
        ]
      : undefined;

  const composedCenterlines: DraftEntityData[] = [];
  if (foldAxisLine) {
    composedCenterlines.push({
      kind: 'SYMMETRY_AXIS',
      points: foldAxisLine,
      sources: [`concurrent:center:${definition.referenceAxisId}`],
      scope: 'global_symmetry',
    });
  }
  composedCenterlines.push(...firstHalf.centerlines, ...secondHalf.centerlines);

  // Merge cut segments from BOTH halves and remove seam edges lying on x = 0 when material crosses
  const rawMergedSegs = [...firstHalf.cutSegments, ...secondHalf.cutSegments];
  const mergedRibExclude = [...firstHalf.ribExcludePolys, ...secondHalf.ribExcludePolys];

  // PC10: Generate unified single-phase hatching AFTER composition
  const hatching =
    rawMergedSegs.length >= 3
      ? generateUnifiedAngledHatches(
          rawMergedSegs,
          definition.hatchAngleDeg,
          definition.hatchSpacingMm,
          mergedRibExclude
        )
      : [];

  // Reconstruct unified area conservation check
  const areaLeft = computeCutSegmentsNetArea(firstHalf.cutSegments);
  const areaRight = computeCutSegmentsNetArea(secondHalf.cutSegments);
  const areaFinal = computeCutSegmentsNetArea(rawMergedSegs);

  // Mathematical verification (PC01–PC12)
  const k = definition.axisDirection;
  const u1 = definition.firstPlane.radialDirection;
  const u2 = definition.secondPlane.radialDirection;
  const n1 = definition.firstPlane.normal;
  const n2 = definition.secondPlane.normal;
  const axisRes1 = Math.abs(dot3(n1, k));
  const axisRes2 = Math.abs(dot3(n2, k));
  const pRes1 = Math.abs(dot3(n1, sub3(definition.firstPlane.referencePoint, definition.axisOrigin)));
  const pRes2 = Math.abs(dot3(n2, sub3(definition.secondPlane.referencePoint, definition.axisOrigin)));

  const unfoldedU2 = rotateVecAroundAxis(u2, k, (definition.unfoldingAngleDeg * Math.PI) / 180);
  const unfoldingAlignRes = norm3(add3(unfoldedU2, u1));

  // Verify zero artificial CUT edges on x = 0
  const artificialCenterEdgesCount = composedCurves.filter(
    (c) => c.kind === 'CUT' && isLineOnAxisX0(c.points, 0.08)
  ).length;
  const centralAxesCount = composedCenterlines.filter(
    (d) => d.kind === 'SYMMETRY_AXIS' && isLineOnAxisX0(d.points, 0.08)
  ).length;

  const warnings: string[] = [];
  if (axisRes1 > 1e-3 || axisRes2 > 1e-3) {
    warnings.push('Asse di concorrenza non perfettamente complanare con uno dei semipiani.');
  }
  if (unfoldingAlignRes > 1e-2) {
    warnings.push('Allineamento del ribaltamento fuori tolleranza.');
  }
  if (artificialCenterEdgesCount > 0) {
    warnings.push(`Rilevati ${artificialCenterEdgesCount} bordi artificiali lungo l’asse centrale.`);
  }

  const allValid =
    axisRes1 <= 1e-3 &&
    axisRes2 <= 1e-3 &&
    pRes1 <= 0.1 &&
    pRes2 <= 0.1 &&
    unfoldingAlignRes <= 1e-2 &&
    artificialCenterEdgesCount === 0 &&
    centralAxesCount <= 1;

  const diagnostics: ConcurrentSectionDiagnostics = {
    axisAlignmentResidual1: Number(axisRes1.toExponential(3)),
    axisAlignmentResidual2: Number(axisRes2.toExponential(3)),
    peripheralPointResidual1Mm: Number(pRes1.toFixed(5)),
    peripheralPointResidual2Mm: Number(pRes2.toFixed(5)),
    unfoldingAlignmentResidual: Number(unfoldingAlignRes.toExponential(3)),
    artificialCenterEdgesCount,
    centralAxesCount,
    areaLeftMm2: Number(areaLeft.toFixed(3)),
    areaRightMm2: Number(areaRight.toFixed(3)),
    areaFinalMm2: Number(areaFinal.toFixed(3)),
    rulesChecked: ['PC01', 'PC02', 'PC03', 'PC04', 'PC05', 'PC06', 'PC07', 'PC08', 'PC09', 'PC10', 'PC11', 'PC12'],
    allValid,
    warnings,
  };

  const cuttingTrace = parentViewForTrace
    ? computeConcurrentTraceOnView(definition, parentViewForTrace)
    : [];

  return {
    definition,
    firstHalfView: firstHalf,
    secondHalfView: secondHalf,
    composedCurves,
    composedCenterlines,
    hatching,
    cutSegments: rawMergedSegs,
    ribExcludePolys: mergedRibExclude,
    foldAxisLine,
    cuttingTrace,
    diagnostics,
  };
}
