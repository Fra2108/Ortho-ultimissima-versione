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

import {
  deriveSectionTolerances,
  orientedAngleRad,
  radToDeg,
  resolveConcurrentPlanes,
  v3Dot,
  v3Unit,
  type SimpleViewFrame,
} from '../../../shared/sectionCore.ts';

function safeUnit(v: Vec3, fallback: Vec3 = [0, 0, 1]): Vec3 {
  return v3Unit(v, fallback);
}

/**
 * Signed oriented angle from u1 to u2 around unit axis k in [0, 360) degrees.
 */
export function orientedAngleDegAroundAxis(u1: Vec3, u2: Vec3, k: Vec3): number {
  const rad = orientedAngleRad(u1, u2, k);
  return ((rad * 180) / Math.PI + 360) % 360;
}

/**
 * Signed unfolding angle β bringing uMoving to -uFixed via Rodrigues rotation around k:
 *   R_k(β) uMoving = -uFixed
 */
export function computeUnfoldingAngleDeg(uFixed: Vec3, uMoving: Vec3, k: Vec3): number {
  const target = negate3(uFixed);
  const rad = orientedAngleRad(uMoving, target, k);
  return Number(radToDeg(rad).toFixed(4));
}

/**
 * Builds the exact parametric ConcurrentSectionDefinitionV2 from three ReferenceAxis3D:
 *   - commonAxis (r0): intersection hinge axis
 *   - firstRef   (r1): defines first radial half-plane Σ1(s,t) = C + s·u1 + t·k, s >= 0 (STABLE identity!)
 *   - secondRef  (r2): defines second radial half-plane Σ2(s,t) = C + s·u2 + t·k, s >= 0 (STABLE identity!)
 * Changing `fixedPlane` NEVER swaps P1/P2, NEVER alters sector normals, and NEVER changes the removed sector.
 */
export function buildConcurrentHalfPlanes(params: {
  id?: string;
  label?: string;
  commonAxis: ReferenceAxis3D;
  firstRef: ReferenceAxis3D;
  secondRef: ReferenceAxis3D;
  fixedPlane?: 'AUTO' | 'FIRST' | 'SECOND';
  removedSector?: 'MINOR' | 'MAJOR';
  parentViewId?: ViewKind;
  parentViewFrame?: SimpleViewFrame | null;
  allViews?: Array<{ id: ViewKind; frame: SimpleViewFrame }>;
  prevFixedId?: 'FIRST' | 'SECOND' | null;
  showTrace?: boolean;
  showArrows?: boolean;
  showHiddenEdges?: boolean;
  hatchAngleDeg?: number;
  hatchSpacingMm?: number;
  epsTheta?: number;
  epsL?: number;
}): { definition: ConcurrentSectionDefinitionV2 | null; error?: string; equivalentToSinglePlane?: boolean } {
  const {
    id = 'CONC_AA',
    label = 'A-A',
    commonAxis,
    firstRef,
    secondRef,
    fixedPlane = 'FIRST',
    removedSector = 'MINOR',
    parentViewId = 'TOP',
    parentViewFrame = null,
    allViews,
    prevFixedId = null,
    showTrace = true,
    showArrows = true,
    showHiddenEdges = false,
    hatchAngleDeg = 45,
    hatchSpacingMm = 2.5,
    epsTheta = Math.sin((0.35 * Math.PI) / 180),
    epsL = 0.35,
  } = params;

  const toPeripheral = (ref: ReferenceAxis3D) => {
    if (ref.referencePoint) {
      return {
        kind: 'AXIS' as const,
        axis: {
          id: ref.id,
          origin: ref.origin,
          direction: ref.direction,
          sidePoint: ref.referencePoint,
        },
      };
    }
    return {
      kind: 'AXIS' as const,
      axis: {
        id: ref.id,
        origin: ref.origin,
        direction: ref.direction,
      },
    };
  };

  // Validate axis relationships strictly via shared core
  const rel1 = classifyAxisRelationship(commonAxis, firstRef, Math.max(epsTheta, 0.011), epsL);
  if (rel1.kind === 'COINCIDENT') {
    return { definition: null, error: 'Il primo riferimento coincide con l’asse di concorrenza. Scegli un asse distinto.' };
  }
  if (rel1.kind === 'SKEW') {
    return { definition: null, error: 'Il primo riferimento è sghembo rispetto all’asse di concorrenza.' };
  }
  const rel2 = classifyAxisRelationship(commonAxis, secondRef, Math.max(epsTheta, 0.011), epsL);
  if (rel2.kind === 'COINCIDENT') {
    return { definition: null, error: 'Il secondo riferimento coincide con l’asse di concorrenza. Scegli un asse distinto.' };
  }
  if (rel2.kind === 'SKEW') {
    return { definition: null, error: 'Il secondo riferimento è sghembo rispetto all’asse di concorrenza.' };
  }

  const tol = deriveSectionTolerances(null, { epsTheta, epsL });
  const res = resolveConcurrentPlanes({
    origin: commonAxis.origin,
    axisDir: commonAxis.direction,
    p1: toPeripheral(firstRef),
    p2: toPeripheral(secondRef),
    fixed: fixedPlane,
    sector: removedSector,
    tolerances: tol,
    parentView: parentViewFrame ? { id: parentViewId, frame: parentViewFrame } : null,
    allViews,
    prevFixedId,
  });

  if (!res.valid) {
    return { definition: null, error: res.error ?? 'Costruzione dei piani concorrenti non valida.' };
  }

  const firstPlane: ConcurrentHalfPlane = {
    id: `${id}_P1`,
    origin: res.origin,
    axisDirection: res.axisDir,
    radialDirection: res.u1,
    normal: res.n1,
    inwardSectorNormal: res.h1,
    observationDirection: res.obs1,
    referencePoint: firstRef.referencePoint ?? firstRef.origin,
    referenceAxisId: firstRef.id,
    retainedSide: v3Dot(res.obs1, res.n1) >= 0 ? 'POSITIVE' : 'NEGATIVE',
    outputSide: res.outputSide1,
    sheetSign: res.sheetSign1,
    radialDistanceMm: Number(res.r1Mm.toFixed(4)),
  };

  const secondPlane: ConcurrentHalfPlane = {
    id: `${id}_P2`,
    origin: res.origin,
    axisDirection: res.axisDir,
    radialDirection: res.u2,
    normal: res.n2,
    inwardSectorNormal: res.h2,
    observationDirection: res.obs2,
    referencePoint: secondRef.referencePoint ?? secondRef.origin,
    referenceAxisId: secondRef.id,
    retainedSide: v3Dot(res.obs2, res.n2) >= 0 ? 'POSITIVE' : 'NEGATIVE',
    outputSide: res.outputSide2,
    sheetSign: res.sheetSign2,
    radialDistanceMm: Number(res.r2Mm.toFixed(4)),
  };

  const def: ConcurrentSectionDefinitionV2 = {
    id,
    label,
    type: 'CONCURRENT_PLANES',
    referenceAxisId: commonAxis.id,
    firstReferenceId: firstRef.id,
    secondReferenceId: secondRef.id,
    axisOrigin: res.origin,
    axisDirection: res.axisDir,
    firstPlane,
    secondPlane,
    includedAngleDeg: res.includedAngleDeg,
    minorAngleDeg: res.minorAngleDeg,
    unfoldingAngleDeg: res.unfoldingAngleDeg,
    fixedPlane,
    fixedId: res.fixedId,
    movingId: res.movingId,
    removedSector,
    parentViewId,
    parentViewCompatible: res.parentViewCompatible,
    compatibleParentViews: res.compatibleParentViews as ViewKind[],
    requiresAuxiliaryView: res.requiresAuxiliaryView,
    showTrace,
    showArrows,
    showHiddenEdges,
    hatchAngleDeg,
    hatchSpacingMm,
    valid: true,
    isEquivalentToSinglePlane: res.equivalentToSinglePlane,
    validationMessage: res.equivalentToSinglePlane
      ? 'I due semipiani sono opposti (180°): equivalenza con sezione a piano singolo.'
      : res.warning ??
        `Sezione concorrente definita (apertura ${res.minorAngleDeg.toFixed(1)}°, fisso ${res.fixedId === 'FIRST' ? '1' : '2'}, ribaltamento ${res.unfoldingAngleDeg >= 0 ? '+' : ''}${res.unfoldingAngleDeg.toFixed(1)}°).`,
  };

  return { definition: def, equivalentToSinglePlane: res.equivalentToSinglePlane };
}

/**
 * Builds an exact normal orthogonal ViewFrame for one concurrent half-plane:
 *   - `right = sheetSign * u` (derived explicitly from stable sheet side sign, defaulting LEFT=-u, RIGHT=+u)
 *   - `up = k` (common axis is strictly vertical x = 0 in BOTH local frames!)
 *   - `view_direction = observationDirection` (looks into the kept solid, perpendicular to half-plane)
 */
export function halfPlaneToViewFrame(hp: ConcurrentHalfPlane): ViewFrame {
  const k = safeUnit(hp.axisDirection);
  const u = safeUnit(hp.radialDirection);
  const obs = safeUnit(hp.observationDirection);
  const sign = hp.sheetSign ?? (hp.outputSide === 'LEFT' ? -1 : 1);
  const right = sign < 0 ? negate3(u) : u;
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

/** Subtract a set of covered 1D intervals [lo, hi] from [a, b], returning uncovered sub-intervals. */
function subtractAxisIntervals(
  a: number,
  b: number,
  covered: Array<[number, number]>,
  tol = 0.05
): Array<[number, number]> {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  if (hi - lo <= tol) return [];
  let spans: Array<[number, number]> = [[lo, hi]];
  for (const [cLo, cHi] of covered) {
    const next: Array<[number, number]> = [];
    for (const [s0, s1] of spans) {
      if (cHi <= s0 + tol || cLo >= s1 - tol) {
        next.push([s0, s1]);
      } else {
        if (cLo - s0 > tol) next.push([s0, cLo]);
        if (s1 - cHi > tol) next.push([cHi, s1]);
      }
    }
    spans = next;
    if (spans.length === 0) break;
  }
  return spans;
}

function extractHalfView(
  view: WireView,
  hp: ConcurrentHalfPlane,
  omitHidden: boolean,
  existingAxisYIntervals?: Array<[number, number]>
): ConcurrentSectionHalfView & { axisYIntervals: Array<[number, number]> } {
  const side = hp.sheetSign ?? (hp.outputSide === 'LEFT' ? -1 : 1);
  const visibleCurves: CurveData[] = [];
  const hiddenCurves: CurveData[] = [];
  const sectionContours: CurveData[] = [];
  const backgroundCurves: CurveData[] = [];
  const originByCurveIndex: SectionCurveOrigin[] = [];
  const axisYIntervals: Array<[number, number]> = [];
  let artificialBoundariesRemoved = 0;

  for (const c of view.curves) {
    if (omitHidden && c.visibility === 'HIDDEN') continue;

    // Split curves crossing x = 0 exactly at the axis intersection point
    const clippedRuns = c.points.every((p) => p[0] * side >= -1e-6)
      ? [c.points]
      : clipHalf(c.points, side);

    for (const run of clippedRuns) {
      if (run.length < 2) continue;

      // PC09: Eliminate ONLY artificial closure/clip edges lying directly on x = 0.
      const onAxis = isLineOnAxisX0(run);
      const isArtificialClosure =
        c.kind === 'CUT' ||
        c.provenance?.semanticCategory === 'SECTION_CUT' ||
        c.provenance?.curveId?.startsWith('sec_cut');
      if (onAxis && isArtificialClosure) {
        artificialBoundariesRemoved++;
        continue;
      }

      // Real physical edges on x = 0: check proven Y-interval overlap instead of blindly dropping!
      if (onAxis && !isArtificialClosure) {
        const y0 = Math.min(...run.map((p) => p[1]));
        const y1 = Math.max(...run.map((p) => p[1]));
        if (existingAxisYIntervals && existingAxisYIntervals.length > 0) {
          const remaining = subtractAxisIntervals(y0, y1, existingAxisYIntervals, 0.05);
          if (remaining.length === 0) {
            artificialBoundariesRemoved++;
            continue;
          }
          // Emit ONLY non-overlapping portions so real right-only edges survive (T13 / PC09)!
          for (const [ry0, ry1] of remaining) {
            const subRun: Vec2[] = [[0, ry0], [0, ry1]];
            const curveOut: CurveData = { ...c, points: subRun };
            if (curveOut.visibility === 'HIDDEN') hiddenCurves.push(curveOut);
            else visibleCurves.push(curveOut);
            backgroundCurves.push(curveOut);
            originByCurveIndex.push('ORIGINAL_EDGE');
            axisYIntervals.push([ry0, ry1]);
          }
          if (remaining.length > 1 || remaining[0][0] > y0 + 0.05 || remaining[0][1] < y1 - 0.05) {
            artificialBoundariesRemoved++;
          }
          continue;
        }
        axisYIntervals.push([y0, y1]);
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
      } else if (c.kind === 'OUTLINE') {
        backgroundCurves.push(curveOut);
        originByCurveIndex.push('SILHOUETTE');
      } else {
        backgroundCurves.push(curveOut);
        originByCurveIndex.push('ORIGINAL_EDGE');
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
    axisYIntervals,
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
  const secondHalf = extractHalfView(
    rightSectionView,
    definition.secondPlane,
    omitHiddenLines,
    firstHalf.axisYIntervals
  );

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

  // Merge cut segments from BOTH halves for unified single-phase hatching (PC10)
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
  const n1 = definition.firstPlane.normal;
  const n2 = definition.secondPlane.normal;
  const axisRes1 = Math.abs(dot3(n1, k));
  const axisRes2 = Math.abs(dot3(n2, k));
  const pRes1 = Math.abs(dot3(n1, sub3(definition.firstPlane.referencePoint, definition.axisOrigin)));
  const pRes2 = Math.abs(dot3(n2, sub3(definition.secondPlane.referencePoint, definition.axisOrigin)));

  // Check moving half-plane rotated by β aligns to -fixed half-plane (respects FIRST / SECOND / AUTO!)
  const resolvedFixedId =
    definition.fixedId ?? (definition.fixedPlane === 'SECOND' ? 'SECOND' : 'FIRST');
  const fixedHp = resolvedFixedId === 'SECOND' ? definition.secondPlane : definition.firstPlane;
  const movingHp = resolvedFixedId === 'SECOND' ? definition.firstPlane : definition.secondPlane;
  const unfoldedMoving = rotateVecAroundAxis(
    movingHp.radialDirection,
    k,
    (definition.unfoldingAngleDeg * Math.PI) / 180
  );
  const unfoldingAlignRes = norm3(add3(unfoldedMoving, fixedHp.radialDirection));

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
