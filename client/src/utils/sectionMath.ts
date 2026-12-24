import type {
  AxisRelationshipResult,
  Bounds6,
  ConcurrentHalfPlane,
  ConcurrentSectionDefinitionV2,
  MeshData,
  ParametricSectionDefinition,
  ReferenceAxis3D,
  Vec3,
  ViewKind,
} from '../types';
import {
  deriveSectionTolerances,
  resolveConcurrentPlanes,
  v3Dot,
  type SimpleViewFrame,
} from '../../../shared/sectionCore';

export const EPS_NORM = 1e-12;
export const ANGLE_TOL_RAD = (0.35 * Math.PI) / 180; // ~0.35 deg

export function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function scale3(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

export function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function len3(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}

export function norm3(a: Vec3): Vec3 {
  const l = len3(a);
  if (l <= EPS_NORM) return [0, 0, 1];
  return [a[0] / l, a[1] / l, a[2] / l];
}

export function negate3(a: Vec3): Vec3 {
  return [-a[0], -a[1], -a[2]];
}

export function rotateVecAroundAxis(v: Vec3, axis: Vec3, angleRad: number): Vec3 {
  const k = norm3(axis);
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const kxv = cross3(k, v);
  const kdv = dot3(k, v);
  return [
    v[0] * cos + kxv[0] * sin + k[0] * kdv * (1 - cos),
    v[1] * cos + kxv[1] * sin + k[1] * kdv * (1 - cos),
    v[2] * cos + kxv[2] * sin + k[2] * kdv * (1 - cos),
  ];
}

export function modelSpanMm(bounds: Bounds6): number {
  return Math.max(
    1,
    Math.hypot(bounds[3] - bounds[0], bounds[4] - bounds[1], bounds[5] - bounds[2])
  );
}

export function deriveLinearTolMm(bounds: Bounds6): number {
  return Math.max(0.05, Math.min(0.6, modelSpanMm(bounds) * 0.002));
}

export function classifyAxisRelationship(
  a: ReferenceAxis3D,
  b: ReferenceAxis3D,
  bounds: Bounds6
): AxisRelationshipResult {
  const epsL = deriveLinearTolMm(bounds);
  const epsTheta = ANGLE_TOL_RAD;
  const d1 = norm3(a.direction);
  const d2 = norm3(b.direction);
  const p1 = a.origin;
  const p2 = b.origin;
  const dp = sub3(p2, p1);
  const c = cross3(d1, d2);
  const cLen = len3(c);
  const sinAng = Math.min(1, cLen);
  const cosAng = Math.min(1, Math.abs(dot3(d1, d2)));
  const angleDeg = (Math.atan2(sinAng, cosAng) * 180) / Math.PI;

  if (a.id === b.id) {
    return {
      kind: 'COINCIDENT',
      angleDeg: 0,
      distanceMm: 0,
      canDefinePlane: false,
      message:
        'Gli assi coincidono: il piano può ancora ruotare liberamente attorno all’asse selezionato.',
    };
  }

  if (sinAng <= Math.sin(epsTheta)) {
    const dist = len3(cross3(dp, d1));
    if (dist <= epsL) {
      return {
        kind: 'COINCIDENT',
        angleDeg,
        distanceMm: dist,
        canDefinePlane: false,
        message:
          'Gli assi sono coincidenti: il piano rimane vincolato al singolo asse e può ruotare liberamente.',
      };
    }
    return {
      kind: 'PARALLEL_DISTINCT',
      angleDeg,
      distanceMm: dist,
      canDefinePlane: true,
      message: `Assi paralleli distinti (distanza ${dist.toFixed(1)} mm): il piano di sezione è univocamente determinato.`,
    };
  }

  const denom = cLen * cLen;
  const dist = Math.abs(dot3(dp, c)) / cLen;
  if (dist <= epsL) {
    const t = dot3(cross3(dp, d2), c) / denom;
    const s = dot3(cross3(dp, d1), c) / denom;
    const q1 = add3(p1, scale3(d1, t));
    const q2 = add3(p2, scale3(d2, s));
    const intersectionPoint: Vec3 = [
      (q1[0] + q2[0]) * 0.5,
      (q1[1] + q2[1]) * 0.5,
      (q1[2] + q2[2]) * 0.5,
    ];
    return {
      kind: 'INTERSECTING',
      angleDeg,
      distanceMm: dist,
      intersectionPoint,
      canDefinePlane: true,
      message: `Assi incidenti (angolo ${angleDeg.toFixed(1)}°): il piano di sezione è univocamente determinato.`,
    };
  }

  return {
    kind: 'SKEW',
    angleDeg,
    distanceMm: dist,
    canDefinePlane: false,
    message: `I due assi sono sghembi (distanza minima ${dist.toFixed(1)} mm) e non individuano un piano unico. Scegli due assi paralleli o incidenti.`,
  };
}

/**
 * Deterministic, camera-independent initial plane normal perpendicular to `axisDir`.
 */
export function computeDeterministicInitialNormal(axisDir: Vec3): Vec3 {
  const k = norm3(axisDir);
  const refs: Vec3[] = [
    [0, -1, 0], // prefer front-facing vertical plane for X/Z axes
    [1, 0, 0],
    [0, 0, 1],
  ];
  let best: Vec3 | null = null;
  let bestPerp = -1;
  for (const r of refs) {
    const proj = sub3(r, scale3(k, dot3(r, k)));
    const pLen = len3(proj);
    if (pLen > 0.25) {
      return scale3(proj, 1 / pLen);
    }
    if (pLen > bestPerp) {
      bestPerp = pLen;
      best = scale3(proj, 1 / Math.max(pLen, EPS_NORM));
    }
  }
  return best ?? [0, -1, 0];
}

export function inferCompatibleParentView(normal: Vec3): ViewKind | undefined {
  const n = norm3(normal);
  const viewDirs: Array<{ view: ViewKind; dir: Vec3 }> = [
    { view: 'FRONT', dir: [0, 0, -1] },
    { view: 'TOP', dir: [0, -1, 0] },
    { view: 'RIGHT', dir: [-1, 0, 0] },
    { view: 'LEFT', dir: [1, 0, 0] },
    { view: 'REAR', dir: [0, 0, 1] },
    { view: 'BOTTOM', dir: [0, 1, 0] },
  ];
  const tol = Math.sin((5 * Math.PI) / 180);
  for (const item of viewDirs) {
    if (Math.abs(dot3(n, item.dir)) <= tol) {
      return item.view;
    }
  }
  return undefined;
}

export function buildPlaneFromAxisAndAngle(opts: {
  id: string;
  label: string;
  axis: ReferenceAxis3D;
  angleDeg: number;
  retainedSide?: 'POSITIVE' | 'NEGATIVE';
  hatchAngleDeg?: number;
  hatchSpacingMm?: number;
  showHiddenEdges?: boolean;
  viewRotation2DDeg?: 0 | 90 | 180 | 270;
  offsetMm?: number;
  offsetAsBaseConfirmed?: boolean;
}): ParametricSectionDefinition {
  const k = norm3(opts.axis.direction);
  const n0 = computeDeterministicInitialNormal(k);
  const angleRad = (opts.angleDeg * Math.PI) / 180;
  const nRot = norm3(rotateVecAroundAxis(n0, k, angleRad));
  const retainedSide = opts.retainedSide ?? 'POSITIVE';
  const obsDir = retainedSide === 'POSITIVE' ? nRot : negate3(nRot);
  const localV = k;
  const localU = norm3(cross3(localV, nRot));
  const offset = opts.offsetMm ?? 0;
  const planeOrigin = offset !== 0 ? add3(opts.axis.origin, scale3(nRot, offset)) : [...opts.axis.origin] as Vec3;

  return {
    id: opts.id,
    label: opts.label,
    mode: 'AXIS_ANGLE',
    firstAxisId: opts.axis.id,
    angleDeg: opts.angleDeg,
    planeOrigin,
    planeNormal: nRot,
    localU,
    localV,
    retainedSide,
    observationDirection: obsDir,
    parentViewId: inferCompatibleParentView(nRot),
    showCuttingTrace: true,
    showArrows: true,
    hatchAngleDeg: opts.hatchAngleDeg ?? 45,
    hatchSpacingMm: opts.hatchSpacingMm ?? 3,
    showHiddenEdges: opts.showHiddenEdges ?? false,
    viewRotation2DDeg: opts.viewRotation2DDeg ?? 0,
    offsetMm: offset !== 0 ? offset : undefined,
    offsetAsBaseConfirmed: opts.offsetAsBaseConfirmed,
    valid: true,
  };
}

export function buildPlaneFromTwoAxes(opts: {
  id: string;
  label: string;
  firstAxis: ReferenceAxis3D;
  secondAxis: ReferenceAxis3D;
  bounds: Bounds6;
  retainedSide?: 'POSITIVE' | 'NEGATIVE';
  hatchAngleDeg?: number;
  hatchSpacingMm?: number;
  showHiddenEdges?: boolean;
  viewRotation2DDeg?: 0 | 90 | 180 | 270;
}): { definition: ParametricSectionDefinition | null; relationship: AxisRelationshipResult } {
  const relationship = classifyAxisRelationship(opts.firstAxis, opts.secondAxis, opts.bounds);
  if (!relationship.canDefinePlane) {
    return { definition: null, relationship };
  }

  const d1 = norm3(opts.firstAxis.direction);
  const d2 = norm3(opts.secondAxis.direction);
  let planeNormal: Vec3;
  let planeOrigin: Vec3;
  let mode: 'TWO_PARALLEL_AXES' | 'TWO_INTERSECTING_AXES';

  if (relationship.kind === 'PARALLEL_DISTINCT') {
    const dp = sub3(opts.secondAxis.origin, opts.firstAxis.origin);
    const sep = sub3(dp, scale3(d1, dot3(dp, d1)));
    planeNormal = norm3(cross3(d1, sep));
    planeOrigin = [
      (opts.firstAxis.origin[0] + opts.secondAxis.origin[0]) * 0.5,
      (opts.firstAxis.origin[1] + opts.secondAxis.origin[1]) * 0.5,
      (opts.firstAxis.origin[2] + opts.secondAxis.origin[2]) * 0.5,
    ];
    mode = 'TWO_PARALLEL_AXES';
  } else {
    planeNormal = norm3(cross3(d1, d2));
    planeOrigin = relationship.intersectionPoint
      ? [...relationship.intersectionPoint]
      : [...opts.firstAxis.origin];
    mode = 'TWO_INTERSECTING_AXES';
  }

  const retainedSide = opts.retainedSide ?? 'POSITIVE';
  const observationDirection = retainedSide === 'POSITIVE' ? planeNormal : negate3(planeNormal);
  const localV = d1;
  const localU = norm3(cross3(localV, planeNormal));

  return {
    relationship,
    definition: {
      id: opts.id,
      label: opts.label,
      mode,
      firstAxisId: opts.firstAxis.id,
      secondAxisId: opts.secondAxis.id,
      planeOrigin,
      planeNormal,
      localU,
      localV,
      retainedSide,
      observationDirection,
      parentViewId: inferCompatibleParentView(planeNormal),
      showCuttingTrace: true,
      showArrows: true,
      hatchAngleDeg: opts.hatchAngleDeg ?? 45,
      hatchSpacingMm: opts.hatchSpacingMm ?? 3,
      showHiddenEdges: opts.showHiddenEdges ?? false,
      viewRotation2DDeg: opts.viewRotation2DDeg ?? 0,
      valid: true,
    },
  };
}

export function orientedAngleDegAroundAxis(u1: Vec3, u2: Vec3, axisDir: Vec3): number {
  const k = norm3(axisDir);
  const a = norm3(sub3(u1, scale3(k, dot3(u1, k))));
  const b = norm3(sub3(u2, scale3(k, dot3(u2, k))));
  const cos = dot3(a, b);
  const sin = dot3(k, cross3(a, b));
  let deg = (Math.atan2(sin, cos) * 180) / Math.PI;
  if (deg < 0) deg += 360;
  return deg;
}

export function computeUnfoldingAngleDeg(u1: Vec3, u2: Vec3, axisDir: Vec3): number {
  const negU1 = negate3(u1);
  const k = norm3(axisDir);
  const a = norm3(sub3(u2, scale3(k, dot3(u2, k))));
  const b = norm3(sub3(negU1, scale3(k, dot3(negU1, k))));
  return (Math.atan2(dot3(k, cross3(a, b)), dot3(a, b)) * 180) / Math.PI;
}

const CANONICAL_VIEW_FRAMES: Array<{ id: ViewKind; frame: SimpleViewFrame }> = [
  { id: 'TOP', frame: { origin: [0, 0, 0], right: [1, 0, 0], up: [0, 0, -1], view_direction: [0, -1, 0] } },
  { id: 'FRONT', frame: { origin: [0, 0, 0], right: [1, 0, 0], up: [0, 1, 0], view_direction: [0, 0, -1] } },
  { id: 'RIGHT', frame: { origin: [0, 0, 0], right: [0, 0, -1], up: [0, 1, 0], view_direction: [-1, 0, 0] } },
  { id: 'LEFT', frame: { origin: [0, 0, 0], right: [0, 0, 1], up: [0, 1, 0], view_direction: [1, 0, 0] } },
  { id: 'REAR', frame: { origin: [0, 0, 0], right: [-1, 0, 0], up: [0, 1, 0], view_direction: [0, 0, 1] } },
  { id: 'BOTTOM', frame: { origin: [0, 0, 0], right: [1, 0, 0], up: [0, 0, 1], view_direction: [0, 1, 0] } },
];

export function buildConcurrentSectionFromAxes(opts: {
  id: string;
  label: string;
  commonAxis: ReferenceAxis3D;
  firstRef: ReferenceAxis3D;
  secondRef: ReferenceAxis3D;
  bounds: Bounds6;
  fixedPlane?: 'AUTO' | 'FIRST' | 'SECOND';
  prevFixedId?: 'FIRST' | 'SECOND' | null;
  removedSector?: 'MINOR' | 'MAJOR';
  parentViewId?: ViewKind;
  parentViewFrame?: SimpleViewFrame | null;
  hatchAngleDeg?: number;
  hatchSpacingMm?: number;
  showHiddenEdges?: boolean;
}): { definition: ConcurrentSectionDefinitionV2 | null; error?: string; errorCode?: string } {
  const tol = deriveSectionTolerances(opts.bounds);
  const axisOrigin = [...opts.commonAxis.origin] as Vec3;
  const k = norm3(opts.commonAxis.direction);

  if (opts.firstRef.id === opts.commonAxis.id || opts.secondRef.id === opts.commonAxis.id) {
    return {
      definition: null,
      errorCode: 'COINCIDENT_AXIS',
      error: 'I riferimenti periferici devono essere distinti dall’asse comune di concorrenza.',
    };
  }
  if (opts.firstRef.id === opts.secondRef.id) {
    return {
      definition: null,
      errorCode: 'DUPLICATE_REF',
      error: 'Scegli due riferimenti periferici distinti per definire i due semipiani.',
    };
  }

  const fixedPlane = opts.fixedPlane ?? 'FIRST';
  const removedSector = opts.removedSector ?? 'MINOR';

  // Never use displayStart/displayEnd overhang midpoint as geometric reference!
  const toPeripheral = (ref: ReferenceAxis3D) => ({
    kind: 'AXIS' as const,
    axis: {
      id: ref.id,
      origin: ref.origin,
      direction: ref.direction,
      ...(ref.referencePoint ? { sidePoint: ref.referencePoint } : {}),
    },
  });

  // Strict view compatibility: prefer requested parent view, else first strictly compatible canonical view
  const requestedView = opts.parentViewId
    ? CANONICAL_VIEW_FRAMES.find((v) => v.id === opts.parentViewId)
    : undefined;
  const parentArg = opts.parentViewFrame && opts.parentViewId
    ? { id: opts.parentViewId, frame: opts.parentViewFrame }
    : requestedView ?? null;

  const res = resolveConcurrentPlanes({
    origin: axisOrigin,
    axisDir: k,
    p1: toPeripheral(opts.firstRef),
    p2: toPeripheral(opts.secondRef),
    fixed: fixedPlane,
    sector: removedSector,
    tolerances: tol,
    parentView: parentArg,
    allViews: CANONICAL_VIEW_FRAMES,
    prevFixedId: opts.prevFixedId ?? null,
  });

  if (!res.valid) {
    return {
      definition: null,
      errorCode: res.status,
      error: res.error ?? 'Costruzione dei piani concorrenti non valida.',
    };
  }

  const firstPlane: ConcurrentHalfPlane = {
    id: `${opts.id}_P1`,
    origin: res.origin,
    axisDirection: res.axisDir,
    radialDirection: res.u1,
    normal: res.n1,
    inwardSectorNormal: res.h1,
    observationDirection: res.obs1,
    referencePoint: opts.firstRef.referencePoint ?? opts.firstRef.origin,
    referenceAxisId: opts.firstRef.id,
    retainedSide: v3Dot(res.obs1, res.n1) >= 0 ? 'POSITIVE' : 'NEGATIVE',
    outputSide: res.outputSide1,
    sheetSign: res.sheetSign1,
    radialDistanceMm: Number(res.r1Mm.toFixed(4)),
  };

  const secondPlane: ConcurrentHalfPlane = {
    id: `${opts.id}_P2`,
    origin: res.origin,
    axisDirection: res.axisDir,
    radialDirection: res.u2,
    normal: res.n2,
    inwardSectorNormal: res.h2,
    observationDirection: res.obs2,
    referencePoint: opts.secondRef.referencePoint ?? opts.secondRef.origin,
    referenceAxisId: opts.secondRef.id,
    retainedSide: v3Dot(res.obs2, res.n2) >= 0 ? 'POSITIVE' : 'NEGATIVE',
    outputSide: res.outputSide2,
    sheetSign: res.sheetSign2,
    radialDistanceMm: Number(res.r2Mm.toFixed(4)),
  };

  const chosenParent: ViewKind = res.parentViewCompatible && opts.parentViewId
    ? opts.parentViewId
    : (res.compatibleParentViews[0] as ViewKind | undefined) ?? opts.parentViewId ?? 'TOP';

  return {
    definition: {
      id: opts.id,
      label: opts.label,
      type: 'CONCURRENT_PLANES',
      referenceAxisId: opts.commonAxis.id,
      firstReferenceId: opts.firstRef.id,
      secondReferenceId: opts.secondRef.id,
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
      parentViewId: chosenParent,
      parentViewCompatible: res.compatibleParentViews.includes(chosenParent) || res.parentViewCompatible,
      compatibleParentViews: res.compatibleParentViews as ViewKind[],
      requiresAuxiliaryView: res.requiresAuxiliaryView,
      showTrace: true,
      showArrows: true,
      showHiddenEdges: opts.showHiddenEdges ?? false,
      hatchAngleDeg: opts.hatchAngleDeg ?? 45,
      hatchSpacingMm: opts.hatchSpacingMm ?? 3,
      valid: true,
      isEquivalentToSinglePlane: res.equivalentToSinglePlane,
      validationMessage: res.equivalentToSinglePlane
        ? 'I due semiraggi risultano opposti (180°): equivalenza con sezione a piano singolo.'
        : res.warning,
    },
  };
}

/**
 * Computes exact padded rectangle bounds on a section plane covering the entire model bounding box.
 */
export function computeSectionPlaneBounds(
  planeOrigin: Vec3,
  localU: Vec3,
  localV: Vec3,
  bounds: Bounds6,
  padRatio = 0.18
): { uMin: number; uMax: number; vMin: number; vMax: number; width: number; height: number } {
  const corners: Vec3[] = [
    [bounds[0], bounds[1], bounds[2]],
    [bounds[3], bounds[1], bounds[2]],
    [bounds[0], bounds[4], bounds[2]],
    [bounds[3], bounds[4], bounds[2]],
    [bounds[0], bounds[1], bounds[5]],
    [bounds[3], bounds[1], bounds[5]],
    [bounds[0], bounds[4], bounds[5]],
    [bounds[3], bounds[4], bounds[5]],
  ];
  let uMin = Infinity;
  let uMax = -Infinity;
  let vMin = Infinity;
  let vMax = -Infinity;
  for (const c of corners) {
    const rel = sub3(c, planeOrigin);
    const u = dot3(rel, localU);
    const v = dot3(rel, localV);
    if (u < uMin) uMin = u;
    if (u > uMax) uMax = u;
    if (v < vMin) vMin = v;
    if (v > vMax) vMax = v;
  }
  const spanU = Math.max(10, uMax - uMin);
  const spanV = Math.max(10, vMax - vMin);
  const padU = spanU * padRatio;
  const padV = spanV * padRatio;
  return {
    uMin: uMin - padU,
    uMax: uMax + padU,
    vMin: vMin - padV,
    vMax: vMax + padV,
    width: spanU + 2 * padU,
    height: spanV + 2 * padV,
  };
}

/**
 * Computes radial half-plane extents (s >= 0, t in [tMin, tMax]) from the model bbox.
 */
export function computeHalfPlaneBounds(
  origin: Vec3,
  radialDir: Vec3,
  axisDir: Vec3,
  bounds: Bounds6,
  padRatio = 0.16
): { sMax: number; tMin: number; tMax: number } {
  const corners: Vec3[] = [
    [bounds[0], bounds[1], bounds[2]],
    [bounds[3], bounds[1], bounds[2]],
    [bounds[0], bounds[4], bounds[2]],
    [bounds[3], bounds[4], bounds[2]],
    [bounds[0], bounds[1], bounds[5]],
    [bounds[3], bounds[1], bounds[5]],
    [bounds[0], bounds[4], bounds[5]],
    [bounds[3], bounds[4], bounds[5]],
  ];
  let sMax = 0;
  let tMin = Infinity;
  let tMax = -Infinity;
  for (const c of corners) {
    const rel = sub3(c, origin);
    const s = dot3(rel, radialDir);
    const t = dot3(rel, axisDir);
    if (s > sMax) sMax = s;
    if (t < tMin) tMin = t;
    if (t > tMax) tMax = t;
  }
  const span = modelSpanMm(bounds);
  const sOut = Math.max(span * 0.25, sMax * (1 + padRatio));
  const tPad = Math.max(4, (tMax - tMin) * padRatio);
  return { sMax: sOut, tMin: tMin - tPad, tMax: tMax + tPad };
}

/**
 * Fast client-side triangle-mesh intersection with a plane (or radial half-plane when
 * `halfPlaneRadial` is supplied). Returns packed [x0,y0,z0,x1,y1,z1,...] for LineSegments.
 */
export function computeMeshPlaneTraceSegments(
  mesh: MeshData | null | undefined,
  planeOrigin: Vec3,
  planeNormal: Vec3,
  halfPlaneRadial?: Vec3
): Float32Array {
  if (!mesh || !mesh.positions.length || !mesh.indices.length) {
    return new Float32Array(0);
  }
  const pos = mesh.positions;
  const idx = mesh.indices;
  const nx = planeNormal[0];
  const ny = planeNormal[1];
  const nz = planeNormal[2];
  const ox = planeOrigin[0];
  const oy = planeOrigin[1];
  const oz = planeOrigin[2];
  const eps = 1e-5;
  const out: number[] = [];

  const rx = halfPlaneRadial ? halfPlaneRadial[0] : 0;
  const ry = halfPlaneRadial ? halfPlaneRadial[1] : 0;
  const rz = halfPlaneRadial ? halfPlaneRadial[2] : 0;

  for (let i = 0; i < idx.length; i += 3) {
    const i0 = idx[i] * 3;
    const i1 = idx[i + 1] * 3;
    const i2 = idx[i + 2] * 3;

    const x0 = pos[i0], y0 = pos[i0 + 1], z0 = pos[i0 + 2];
    const x1 = pos[i1], y1 = pos[i1 + 1], z1 = pos[i1 + 2];
    const x2 = pos[i2], y2 = pos[i2 + 1], z2 = pos[i2 + 2];

    const d0 = (x0 - ox) * nx + (y0 - oy) * ny + (z0 - oz) * nz;
    const d1 = (x1 - ox) * nx + (y1 - oy) * ny + (z1 - oz) * nz;
    const d2 = (x2 - ox) * nx + (y2 - oy) * ny + (z2 - oz) * nz;

    // Fast reject if all on same side
    if ((d0 > eps && d1 > eps && d2 > eps) || (d0 < -eps && d1 < -eps && d2 < -eps)) {
      continue;
    }

    const pts: number[] = [];
    const checkEdge = (
      ax: number, ay: number, az: number, da: number,
      bx: number, by: number, bz: number, db: number
    ) => {
      if ((da > eps && db < -eps) || (da < -eps && db > eps)) {
        const t = da / (da - db);
        pts.push(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t);
      } else if (Math.abs(da) <= eps && Math.abs(db) > eps) {
        pts.push(ax, ay, az);
      }
    };

    checkEdge(x0, y0, z0, d0, x1, y1, z1, d1);
    checkEdge(x1, y1, z1, d1, x2, y2, z2, d2);
    checkEdge(x2, y2, z2, d2, x0, y0, z0, d0);

    if (pts.length >= 6) {
      const ax = pts[0], ay = pts[1], az = pts[2];
      const bx = pts[3], by = pts[4], bz = pts[5];
      if (Math.hypot(bx - ax, by - ay, bz - az) <= 1e-4) continue;
      if (halfPlaneRadial) {
        const sa = (ax - ox) * rx + (ay - oy) * ry + (az - oz) * rz;
        const sb = (bx - ox) * rx + (by - oy) * ry + (bz - oz) * rz;
        if (sa < -0.1 && sb < -0.1) continue;
        if (sa >= 0 && sb >= 0) {
          out.push(ax, ay, az, bx, by, bz);
        } else {
          const denom = sa - sb;
          if (Math.abs(denom) > 1e-6) {
            const t = Math.max(0, Math.min(1, sa / denom));
            const mx = ax + (bx - ax) * t;
            const my = ay + (by - ay) * t;
            const mz = az + (bz - az) * t;
            if (sa >= 0) out.push(ax, ay, az, mx, my, mz);
            else out.push(mx, my, mz, bx, by, bz);
          }
        }
      } else {
        out.push(ax, ay, az, bx, by, bz);
      }
    }
  }
  return new Float32Array(out);
}

/**
 * Computes progressive section label: 'A-A', 'B-B', 'C-C', ... skipping labels already used.
 */
export function nextSectionLabel(existingLabels: string[]): string {
  const used = new Set(existingLabels.map((l) => l.toUpperCase()));
  for (let i = 0; i < 26; i++) {
    const ch = String.fromCharCode(65 + i);
    const label = `${ch}-${ch}`;
    if (!used.has(label)) return label;
  }
  return `S-${existingLabels.length + 1}`;
}

export const UNFOLDING_PHASES: Array<{
  phase: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  title: string;
  description: string;
}> = [
  { phase: 1, title: 'Modello iniziale', description: 'Il componente intero con i riferimenti geometrici evidenziati.' },
  { phase: 2, title: 'Semipiani di sezione', description: 'I due semipiani si incontrano sull’asse comune di concorrenza.' },
  { phase: 3, title: 'Rimozione porzione anteriore', description: 'La porzione compresa nel settore selezionato viene rimossa.' },
  { phase: 4, title: 'Evidenziazione superfici tagliate', description: 'Le facce interne sezionate emergono lungo entrambi i semipiani.' },
  { phase: 5, title: 'Isolamento semipiano mobile', description: 'La parte collegata al semipiano mobile è pronta al ribaltamento.' },
  { phase: 6, title: 'Ribaltamento attorno all’asse', description: 'Rotazione rigida del semipiano mobile fino alla complanarità (180°).' },
  { phase: 7, title: 'Vista allineata e unificata', description: 'I due semipiani giacciono sullo stesso piano senza spigoli artificiali.' },
  { phase: 8, title: 'Campitura finale 2D', description: 'Campitura continua a 45° e asse centrale unificato pronti per la tavola.' },
];
