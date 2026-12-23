import {
  ApiV2Error,
  type Bounds6,
  type ConcurrentPlaneProjection,
  type CustomProjectionFrame,
  type MeshFaceInfo,
  type ProjectionPlane,
  type TeachingFrame,
  type Vec3,
  type ViewFrame,
  type ViewKind,
} from './types.ts';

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

export function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function mul3(a: Vec3, k: number): Vec3 {
  return [a[0] * k, a[1] * k, a[2] * k];
}

export function norm3(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}

export function normalize3(a: Vec3, label = 'vector'): Vec3 {
  const n = norm3(a);
  if (!Number.isFinite(n) || n <= 1e-12) {
    throw new ApiV2Error('INVALID_REQUEST', `${label} must be non-zero`);
  }
  return [a[0] / n, a[1] / n, a[2] / n];
}

export function negate3(v: Vec3): Vec3 {
  return [-v[0], -v[1], -v[2]];
}

export const DEFAULT_TEACHING_FRAME: TeachingFrame = {
  origin: [0, 0, 0],
  x_axis: [1, 0, 0],
  y_axis: [0, 1, 0],
  z_axis: [0, 0, 1],
};

export function validateVector3(value: unknown, field: string): Vec3 {
  if (
    !Array.isArray(value) ||
    value.length !== 3 ||
    !value.every((x) => typeof x === 'number' && Number.isFinite(x))
  ) {
    throw new ApiV2Error('INVALID_REQUEST', `${field} must have three finite coordinates`);
  }
  return [value[0], value[1], value[2]];
}

export function teachingFrameFromReferences(
  frontNormal: Vec3,
  upReference: Vec3,
  origin: Vec3
): TeachingFrame {
  const zAxis = normalize3(frontNormal, 'front');
  const upNorm = normalize3(upReference, 'up');
  // Project up onto plane perpendicular to zAxis
  const proj = dot3(upNorm, zAxis);
  const upOrtho: Vec3 = sub3(upNorm, mul3(zAxis, proj));
  if (norm3(upOrtho) <= 1e-6) {
    throw new ApiV2Error('INVALID_REQUEST', 'front and up vectors cannot be collinear');
  }
  const yAxis = normalize3(upOrtho, 'up');
  const xAxis = normalize3(cross3(yAxis, zAxis), 'x_axis');
  return { origin, x_axis: xAxis, y_axis: yAxis, z_axis: zAxis };
}

export function rotateVecAroundAxis(v: Vec3, axis: Vec3, angleRad: number): Vec3 {
  const k = normalize3(axis, 'rotation_axis');
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const kCrossV = cross3(k, v);
  const kDotV = dot3(k, v);
  return [
    v[0] * c + kCrossV[0] * s + k[0] * kDotV * (1 - c),
    v[1] * c + kCrossV[1] * s + k[1] * kDotV * (1 - c),
    v[2] * c + kCrossV[2] * s + k[2] * kDotV * (1 - c),
  ];
}

export function buildCustomProjectionFrame(params: {
  sourceFaceId: number | null;
  surfaceType?: MeshFaceInfo['surface_type'];
  origin: Vec3;
  normal: Vec3;
  referenceUp?: Vec3;
  rotationDeg?: number;
  inverted?: boolean;
  projectionConvention?: 'FIRST_ANGLE' | 'THIRD_ANGLE';
  isUnstable?: boolean;
  warning?: string;
}): CustomProjectionFrame {
  const rawNormal = normalize3(params.normal, 'custom_frame.normal');
  const inverted = Boolean(params.inverted);
  const zAxis: Vec3 = inverted ? negate3(rawNormal) : rawNormal;

  let upRef = params.referenceUp ? normalize3(params.referenceUp, 'custom_frame.referenceUp') : ([0, 1, 0] as Vec3);
  if (Math.abs(dot3(zAxis, upRef)) > 0.995) {
    upRef = Math.abs(zAxis[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  }
  const baseTf = teachingFrameFromReferences(zAxis, upRef, params.origin);
  const rotationDeg = Number.isFinite(params.rotationDeg) ? (params.rotationDeg as number) : 0;
  const rad = (rotationDeg * Math.PI) / 180;
  const xAxis = normalize3(rotateVecAroundAxis(baseTf.x_axis, zAxis, rad), 'custom_frame.xAxis');
  const yAxis = normalize3(cross3(zAxis, xAxis), 'custom_frame.yAxis');

  const isCurved = Boolean(params.surfaceType && params.surfaceType !== 'plane');
  const isUnstable = Boolean(params.isUnstable ?? isCurved);
  const warning =
    params.warning ??
    (isCurved
      ? `Faccia curva (${params.surfaceType}): usata normale locale al punto selezionato. Verificare l'orientamento.`
      : undefined);

  return {
    sourceFaceId: params.sourceFaceId,
    surfaceType: params.surfaceType,
    origin: [params.origin[0], params.origin[1], params.origin[2]],
    normal: zAxis,
    xAxis,
    yAxis,
    zAxis,
    rotationDeg: ((rotationDeg % 360) + 360) % 360,
    inverted,
    projectionConvention: params.projectionConvention ?? 'FIRST_ANGLE',
    ...(isUnstable ? { isUnstable } : {}),
    ...(warning ? { warning } : {}),
  };
}

export function customFrameToTeachingFrame(cf: CustomProjectionFrame): TeachingFrame {
  const zAxis = normalize3(cf.zAxis ?? cf.normal, 'custom_frame.zAxis');
  const rawX = cf.xAxis;
  const xProj = sub3(rawX, mul3(zAxis, dot3(rawX, zAxis)));
  if (norm3(xProj) <= 1e-6) {
    const fallbackUp: Vec3 = Math.abs(zAxis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    return teachingFrameFromReferences(zAxis, fallbackUp, cf.origin);
  }
  const xAxis = normalize3(xProj, 'custom_frame.xAxis');
  const yAxis = normalize3(cross3(zAxis, xAxis), 'custom_frame.yAxis');
  return {
    origin: [cf.origin[0], cf.origin[1], cf.origin[2]],
    x_axis: xAxis,
    y_axis: yAxis,
    z_axis: zAxis,
  };
}

export function resolveFrame(
  nativeBounds: Bounds6,
  options: Record<string, unknown> = {}
): TeachingFrame {
  if (typeof options !== 'object' || options === null || Array.isArray(options)) {
    throw new ApiV2Error('INVALID_REQUEST', 'Orientation must be an object');
  }
  if (options.custom_frame && typeof options.custom_frame === 'object') {
    const cf = options.custom_frame as Partial<CustomProjectionFrame>;
    if (
      Array.isArray(cf.origin) &&
      cf.origin.length === 3 &&
      (Array.isArray(cf.zAxis) || Array.isArray(cf.normal)) &&
      Array.isArray(cf.xAxis)
    ) {
      const origin = validateVector3(cf.origin, 'custom_frame.origin');
      const zVec = validateVector3(cf.zAxis ?? cf.normal, 'custom_frame.zAxis');
      const xVec = validateVector3(cf.xAxis, 'custom_frame.xAxis');
      const yVec = Array.isArray(cf.yAxis)
        ? validateVector3(cf.yAxis, 'custom_frame.yAxis')
        : normalize3(cross3(zVec, xVec), 'custom_frame.yAxis');
      return customFrameToTeachingFrame({
        sourceFaceId: typeof cf.sourceFaceId === 'number' ? cf.sourceFaceId : null,
        surfaceType: cf.surfaceType,
        origin,
        normal: zVec,
        xAxis: xVec,
        yAxis: yVec,
        zAxis: zVec,
        rotationDeg: typeof cf.rotationDeg === 'number' ? cf.rotationDeg : 0,
        inverted: Boolean(cf.inverted),
        projectionConvention: cf.projectionConvention === 'THIRD_ANGLE' ? 'THIRD_ANGLE' : 'FIRST_ANGLE',
      });
    }
  }
  const planes: Record<string, [Vec3, Vec3]> = {
    XY: [[0, 0, 1], [0, 1, 0]],
    XZ: [[0, -1, 0], [0, 0, 1]],
    YZ: [[1, 0, 0], [0, 0, 1]],
  };
  let opts = { ...options };
  if ('plane' in opts && opts.plane !== undefined) {
    const plane = String(opts.plane);
    if (!(plane in planes)) {
      throw new ApiV2Error('INVALID_REQUEST', 'Plane must be XY, XZ or YZ');
    }
    const [front, up] = planes[plane];
    opts = { ...opts, front, up };
  }
  const defaultOrigin: Vec3 = [
    (nativeBounds[0] + nativeBounds[3]) / 2,
    (nativeBounds[1] + nativeBounds[4]) / 2,
    (nativeBounds[2] + nativeBounds[5]) / 2,
  ];
  const origin = validateVector3(opts.origin ?? defaultOrigin, 'origin');
  const front = validateVector3(opts.front ?? [0, 0, 1], 'front');
  const up = validateVector3(opts.up ?? [0, 1, 0], 'up');

  // If front and up are collinear (e.g. default up [0,1,0] with front [0,±1,0]), pick perpendicular up
  let effectiveUp = up;
  const fn = normalize3(front, 'front');
  const un = normalize3(up, 'up');
  if (Math.abs(dot3(fn, un)) > 0.9999) {
    effectiveUp = Math.abs(fn[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  }

  let frame = teachingFrameFromReferences(front, effectiveUp, origin);

  const rotations = opts.rotations ?? [];
  if (!Array.isArray(rotations) || rotations.length > 128) {
    throw new ApiV2Error('INVALID_REQUEST', 'Invalid rotations');
  }
  for (const rot of rotations) {
    if (
      typeof rot !== 'object' ||
      rot === null ||
      (rot.axis !== 'X' && rot.axis !== 'Y' && rot.axis !== 'Z') ||
      (rot.turn !== -1 && rot.turn !== 1)
    ) {
      throw new ApiV2Error('INVALID_REQUEST', 'Each rotation requires axis X/Y/Z and turn +1/-1');
    }
    let { x_axis: x, y_axis: y, z_axis: z } = frame;
    const s = rot.turn as number;
    if (rot.axis === 'X') {
      const ny = mul3(z, s);
      const nz = mul3(y, -s);
      y = ny;
      z = nz;
    } else if (rot.axis === 'Y') {
      const nx = mul3(z, -s);
      const nz = mul3(x, s);
      x = nx;
      z = nz;
    } else {
      const nx = mul3(y, s);
      const ny = mul3(x, -s);
      x = nx;
      y = ny;
    }
    frame = { ...frame, x_axis: x, y_axis: y, z_axis: z };
  }
  return frame;
}

export function canonicalViewFrame(tf: TeachingFrame, viewKind: ViewKind): ViewFrame {
  const { x_axis: xt, y_axis: yt, z_axis: zt, origin } = tf;
  switch (viewKind) {
    case 'FRONT':
      return { origin, right: xt, up: yt, view_direction: negate3(zt) };
    case 'REAR':
      return { origin, right: negate3(xt), up: yt, view_direction: zt };
    case 'RIGHT':
      return { origin, right: negate3(zt), up: yt, view_direction: negate3(xt) };
    case 'LEFT':
      return { origin, right: zt, up: yt, view_direction: xt };
    case 'TOP':
      return { origin, right: xt, up: negate3(zt), view_direction: negate3(yt) };
    case 'BOTTOM':
      return { origin, right: xt, up: zt, view_direction: yt };
  }
}

export function worldToTeaching(p: Vec3, tf: TeachingFrame): Vec3 {
  const d = sub3(p, tf.origin);
  return [dot3(d, tf.x_axis), dot3(d, tf.y_axis), dot3(d, tf.z_axis)];
}

export function dirWorldToTeaching(d: Vec3, tf: TeachingFrame): Vec3 {
  return [dot3(d, tf.x_axis), dot3(d, tf.y_axis), dot3(d, tf.z_axis)];
}

export function projectPointToView(pWorld: Vec3, vf: ViewFrame): [number, number] {
  const d = sub3(pWorld, vf.origin);
  return [dot3(d, vf.right), dot3(d, vf.up)];
}

export function frameKey(f: TeachingFrame | ViewFrame): string {
  return JSON.stringify(f);
}

/**
 * Exact deterministic rotation of a TeachingFrame around one of its base axes (X, Y, or Z).
 * Always computes directly via Rodrigues rotation from the provided base frame — zero Euler drift.
 * Guarantees R(360°) === I and det([x,y,z]) === +1.
 */
export function rotateTeachingFrameAroundAxis(
  base: TeachingFrame,
  axis: 'X' | 'Y' | 'Z',
  angleDeg: number
): TeachingFrame {
  if (!Number.isFinite(angleDeg)) {
    throw new ApiV2Error('INVALID_REQUEST', 'Rotation angle must be finite');
  }
  const normalizedDeg = ((angleDeg % 360) + 360) % 360;
  // Exact snaps for multiples of 90° eliminate floating-point residuals (cos(90°)=6.1e-17)
  if (Math.abs(normalizedDeg) < 1e-9 || Math.abs(normalizedDeg - 360) < 1e-9) {
    return {
      origin: [...base.origin] as Vec3,
      x_axis: [...base.x_axis] as Vec3,
      y_axis: [...base.y_axis] as Vec3,
      z_axis: [...base.z_axis] as Vec3,
    };
  }
  const { x_axis: x, y_axis: y, z_axis: z } = base;
  const k = axis === 'X' ? x : axis === 'Y' ? y : z;
  const rad = (normalizedDeg * Math.PI) / 180;
  const snapUnit = (v: Vec3): Vec3 => {
    const out: Vec3 = [
      Math.abs(v[0]) < 1e-12 ? 0 : Math.abs(v[0] - 1) < 1e-12 ? 1 : Math.abs(v[0] + 1) < 1e-12 ? -1 : v[0],
      Math.abs(v[1]) < 1e-12 ? 0 : Math.abs(v[1] - 1) < 1e-12 ? 1 : Math.abs(v[1] + 1) < 1e-12 ? -1 : v[1],
      Math.abs(v[2]) < 1e-12 ? 0 : Math.abs(v[2] - 1) < 1e-12 ? 1 : Math.abs(v[2] + 1) < 1e-12 ? -1 : v[2],
    ];
    return normalize3(out, 'rotated_axis');
  };
  const rx = axis === 'X' ? x : snapUnit(rotateVecAroundAxis(x, k, rad));
  const ry = axis === 'Y' ? y : snapUnit(rotateVecAroundAxis(y, k, rad));
  const rz = normalize3(cross3(rx, ry), 'rotated_z');
  const ryOrtho = normalize3(cross3(rz, rx), 'rotated_y');
  return {
    origin: [...base.origin] as Vec3,
    x_axis: rx,
    y_axis: axis === 'Y' ? y : ryOrtho,
    z_axis: snapUnit(rz),
  };
}

/**
 * Converts a ViewFrame into a formal ProjectionPlane contract.
 */
export function viewFrameToProjectionPlane(id: string, vf: ViewFrame): ProjectionPlane {
  const normal = normalize3(vf.view_direction, 'plane.normal');
  const rawX = sub3(vf.right, mul3(normal, dot3(vf.right, normal)));
  const xAxis = normalize3(rawX, 'plane.xAxis');
  const yAxis = normalize3(cross3(normal, xAxis), 'plane.yAxis');
  // Preserve handedness of original ViewFrame.up when constructing yAxis
  const yFinal = dot3(yAxis, vf.up) >= 0 ? yAxis : negate3(yAxis);
  return {
    id,
    origin: [...vf.origin] as Vec3,
    normal,
    xAxis,
    yAxis: yFinal,
  };
}

/**
 * Computes the intersection line of two non-parallel planes:
 *   direction = normalize(n1 × n2)
 *   point lies on both planes closest to the midpoint of origins.
 * Throws a clear ApiV2Error if planes are parallel or coincident.
 */
export function planeIntersectionLine(
  p1: ProjectionPlane,
  p2: ProjectionPlane,
  parallelSinTol = 1e-4
): { point: Vec3; direction: Vec3 } {
  const n1 = normalize3(p1.normal, 'p1.normal');
  const n2 = normalize3(p2.normal, 'p2.normal');
  const rawDir = cross3(n1, n2);
  const sinAngle = norm3(rawDir);
  if (sinAngle <= parallelSinTol) {
    const dist = Math.abs(dot3(sub3(p2.origin, p1.origin), n1));
    if (dist <= 1e-4) {
      throw new ApiV2Error('INVALID_REQUEST', 'I piani di proiezione coincidono: nessuna retta di intersezione univoca.');
    }
    throw new ApiV2Error('INVALID_REQUEST', 'I piani di proiezione sono paralleli: nessuna retta di intersezione.');
  }
  const direction = mul3(rawDir, 1 / sinAngle);
  const d1 = dot3(n1, p1.origin);
  const d2 = dot3(n2, p2.origin);
  // Solve x = c1*n1 + c2*n2 orthogonal to direction:
  const n1dotn2 = dot3(n1, n2);
  const denom = 1 - n1dotn2 * n1dotn2;
  const c1 = (d1 - n1dotn2 * d2) / denom;
  const c2 = (d2 - n1dotn2 * d1) / denom;
  const basePt = add3(mul3(n1, c1), mul3(n2, c2));
  // Shift point along intersection direction to be closest to parent plane origin
  const t = dot3(sub3(p1.origin, basePt), direction);
  const point = add3(basePt, mul3(direction, t));
  return { point, direction };
}

/**
 * Builds a ConcurrentPlaneProjection (auxiliary orthogonal projection plane intersecting parentPlane).
 * Strictly distinguishes geometric projection (orthogonal on auxiliaryPlane at 1:1 scale)
 * from sheet unfolding (foldAngleDeg around intersectionAxis).
 * Does NOT mutate model geometry or parent canonical frames.
 */
export function buildConcurrentPlaneProjection(params: {
  id: string;
  parentViewId: string;
  parentFrame: ViewFrame;
  auxiliaryNormal?: Vec3;
  tiltAngleDeg?: number;
  inverted?: boolean;
  origin?: Vec3;
  projectionScale?: number;
}): ConcurrentPlaneProjection {
  const parentPlane = viewFrameToProjectionPlane(params.parentViewId, params.parentFrame);
  const projScale =
    typeof params.projectionScale === 'number' && Number.isFinite(params.projectionScale) && params.projectionScale > 0
      ? params.projectionScale
      : 1;
  const auxOrigin: Vec3 = params.origin ? ([...params.origin] as Vec3) : ([...parentPlane.origin] as Vec3);

  let auxNormal: Vec3;
  let auxX: Vec3;
  let auxY: Vec3;

  if (params.auxiliaryNormal) {
    const nRaw = normalize3(params.auxiliaryNormal, 'auxiliary_plane.normal');
    auxNormal = params.inverted ? negate3(nRaw) : nRaw;
    const rawCross = cross3(parentPlane.normal, auxNormal);
    if (norm3(rawCross) <= 1e-4) {
      throw new ApiV2Error(
        'INVALID_REQUEST',
        'La faccia/normale selezionata è parallela al piano di riferimento: scegliere una faccia inclinata.'
      );
    }
    const hingeDir = normalize3(rawCross, 'intersection_axis.direction');
    // Optional incremental tilt around the intersection axis
    if (params.tiltAngleDeg && Math.abs(params.tiltAngleDeg) > 1e-6) {
      const tiltRad = (params.tiltAngleDeg * Math.PI) / 180;
      auxNormal = normalize3(rotateVecAroundAxis(auxNormal, hingeDir, tiltRad), 'tilted_aux_normal');
    }
    auxX = hingeDir;
    auxY = normalize3(cross3(auxNormal, auxX), 'auxiliary_plane.yAxis');
  } else {
    const angleDeg = typeof params.tiltAngleDeg === 'number' && Number.isFinite(params.tiltAngleDeg) ? params.tiltAngleDeg : 45;
    if (Math.abs(angleDeg % 180) <= 1e-3) {
      throw new ApiV2Error(
        'INVALID_REQUEST',
        'L\'angolo rispetto al piano di riferimento deve essere diverso da 0° o 180° per definire piani concorrenti.'
      );
    }
    const rad = (angleDeg * Math.PI) / 180;
    const hingeDir = parentPlane.xAxis;
    const rotatedNormal = normalize3(rotateVecAroundAxis(parentPlane.normal, hingeDir, rad), 'auxiliary_plane.normal');
    auxNormal = params.inverted ? negate3(rotatedNormal) : rotatedNormal;
    auxX = hingeDir;
    auxY = normalize3(cross3(auxNormal, auxX), 'auxiliary_plane.yAxis');
  }

  const auxiliaryPlane: ProjectionPlane = {
    id: params.id,
    origin: auxOrigin,
    normal: auxNormal,
    xAxis: auxX,
    yAxis: auxY,
  };

  const intersectionAxis = planeIntersectionLine(parentPlane, auxiliaryPlane);
  const cosFold = Math.max(-1, Math.min(1, dot3(parentPlane.normal, auxiliaryPlane.normal)));
  const foldAngleDeg = Number(((Math.acos(cosFold) * 180) / Math.PI).toFixed(4));

  return {
    id: params.id,
    parentViewId: params.parentViewId,
    parentPlane,
    auxiliaryPlane,
    intersectionAxis,
    foldAngleDeg,
    projectionScale: projScale,
  };
}

/**
 * Converts a ConcurrentPlaneProjection's auxiliaryPlane into an exact orthogonal ViewFrame (1:1).
 */
export function concurrentPlaneToViewFrame(cp: ConcurrentPlaneProjection): ViewFrame {
  const n = normalize3(cp.auxiliaryPlane.normal, 'auxiliaryPlane.normal');
  const x = normalize3(
    sub3(cp.auxiliaryPlane.xAxis, mul3(n, dot3(cp.auxiliaryPlane.xAxis, n))),
    'auxiliaryPlane.xAxis'
  );
  const yRaw = normalize3(cross3(n, x), 'auxiliaryPlane.yAxis');
  const y = dot3(yRaw, cp.auxiliaryPlane.yAxis) >= 0 ? yRaw : negate3(yRaw);
  return {
    origin: [...cp.auxiliaryPlane.origin] as Vec3,
    right: x,
    up: y,
    view_direction: n,
  };
}

export {
  CANONICAL_STANDARD_VIEWS,
  applyPhysicalScale2D,
  isCanonicalFrameOrthonormal,
  projectPointCanonical1to1,
  resolveCanonicalViewDefinition,
  toCanonicalViewDefinitionFromFrame,
  type CanonicalViewDefinition,
  type ProjectionConvention,
  type StandardViewId,
} from './geometry/canonicalViews.ts';
