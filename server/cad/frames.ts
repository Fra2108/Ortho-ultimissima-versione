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

  const orientAuxBasis = (viewDir: Vec3, hinge: Vec3): { xAxis: Vec3; yAxis: Vec3 } => {
    // Match parent upright orientation when hinge is nearly vertical (keeps view horizontally upright on sheet)
    if (Math.abs(dot3(hinge, parentPlane.yAxis)) > 0.85) {
      const upProj = sub3(parentPlane.yAxis, mul3(viewDir, dot3(parentPlane.yAxis, viewDir)));
      const yAxis = normalize3(upProj, 'auxiliary_plane.yAxis');
      // Right-handed CAD viewing frame: right x up = -view_direction (outward observer normal)
      const xAxis = normalize3(cross3(viewDir, yAxis), 'auxiliary_plane.xAxis');
      return { xAxis, yAxis };
    }
    const xAxis = dot3(hinge, parentPlane.xAxis) >= 0 ? hinge : negate3(hinge);
    const yAxis = normalize3(cross3(xAxis, viewDir), 'auxiliary_plane.yAxis');
    return { xAxis, yAxis };
  };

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
    const basis = orientAuxBasis(auxNormal, hingeDir);
    auxX = basis.xAxis;
    auxY = basis.yAxis;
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
    const basis = orientAuxBasis(auxNormal, hingeDir);
    auxX = basis.xAxis;
    auxY = basis.yAxis;
  }

  const auxiliaryPlane: ProjectionPlane = {
    id: params.id,
    origin: auxOrigin,
    normal: auxNormal,
    xAxis: auxX,
    yAxis: auxY,
  };

  const intersectionAxis = planeIntersectionLine(parentPlane, auxiliaryPlane);
  // Acute dihedral angle between the two concurrent geometric planes (0..90 deg)
  const cosFold = Math.max(0, Math.min(1, Math.abs(dot3(parentPlane.normal, auxiliaryPlane.normal))));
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

/**
 * Pure intersection direction between two non-parallel planes:
 *   d = normalize(cross(normalA, normalB))
 * Rejects non-finite, zero-norm, parallel, or coincident planes (< 1e-10).
 */
export function computeIntersectionDirection(normalA: Vec3, normalB: Vec3): Vec3 {
  if (
    !normalA.every((v) => typeof v === 'number' && Number.isFinite(v)) ||
    !normalB.every((v) => typeof v === 'number' && Number.isFinite(v))
  ) {
    throw new ApiV2Error('INVALID_REQUEST', 'Normali non finite: intersezione non determinabile.');
  }
  const lenA = norm3(normalA);
  const lenB = norm3(normalB);
  if (lenA < 1e-10 || lenB < 1e-10) {
    throw new ApiV2Error('INVALID_REQUEST', 'Normale nulla: intersezione non determinabile.');
  }
  const nA: Vec3 = [normalA[0] / lenA, normalA[1] / lenA, normalA[2] / lenA];
  const nB: Vec3 = [normalB[0] / lenB, normalB[1] / lenB, normalB[2] / lenB];
  const cr = cross3(nA, nB);
  const length = norm3(cr);
  if (!Number.isFinite(length) || length < 1e-10) {
    throw new ApiV2Error(
      'INVALID_REQUEST',
      'Piani paralleli o coincidenti: intersezione non determinabile.'
    );
  }
  return [cr[0] / length, cr[1] / length, cr[2] / length];
}

/**
 * Computes the deterministic geometric unfolding transform descriptor relating
 * the auxiliary plane to the parent view plane without altering projection coordinates.
 */
export function computeAuxiliaryFoldTransform(
  cp: ConcurrentPlaneProjection
): import('./types.ts').AuxiliaryFoldTransform2D {
  const p = cp.parentPlane;
  const a = cp.auxiliaryPlane;

  // Verify right-handedness of CAD camera frame: (right x up) = -view_direction (outward normal)
  const outwardN = negate3(a.normal);
  const det = dot3(cross3(a.xAxis, a.yAxis), outwardN);
  if (!Number.isFinite(det) || Math.abs(det - 1) > 1e-3) {
    throw new ApiV2Error('INVALID_REQUEST', `Frame ausiliario non ortonormale destrorso (det=${det.toFixed(4)})`);
  }

  const hx = dot3(cp.intersectionAxis.direction, p.xAxis);
  const hy = dot3(cp.intersectionAxis.direction, p.yAxis);
  const hLen = Math.hypot(hx, hy);
  const hingeDir2DInParent: [number, number] = hLen > 1e-9 ? [hx / hLen, hy / hLen] : [1, 0];

  // a.normal is the line-of-sight INTO the part; the observer stands on the outward side (-a.normal).
  // In First-Angle projection, the unfolded auxiliary view lies opposite to the observer (along +a.normal).
  const ox = dot3(outwardN, p.xAxis);
  const oy = dot3(outwardN, p.yAxis);
  const oLen = Math.hypot(ox, oy);
  const observerDir2DInParent: [number, number] =
    oLen > 1e-9 ? [ox / oLen, oy / oLen] : [-hingeDir2DInParent[1], hingeDir2DInParent[0]];
  const unfoldDir2DInParent: [number, number] = [-observerDir2DInParent[0], -observerDir2DInParent[1]];

  return {
    hingeDir2DInParent,
    observerDir2DInParent,
    unfoldDir2DInParent,
    alignedAngleRad: Math.atan2(hingeDir2DInParent[1], hingeDir2DInParent[0]),
    determinant: Number(det.toFixed(6)),
    isDeterministic: true,
  };
}

/**
 * Verifies true-size preservation for 3D sample points lying on the target inclined plane
 * and classifies projected hole/cylinder shapes (CIRCLE vs ELLIPSE) strictly from 3D axis angle.
 */
export function verifyAuxiliaryTrueSize(params: {
  auxFrame: ViewFrame;
  samplePoints3D: Vec3[];
  targetPlaneNormal?: Vec3;
  cylinders?: Array<{ id?: string; axisDir: Vec3; isBore?: boolean }>;
  tolMm?: number;
}): import('./types.ts').AuxiliaryTrueSizeReport {
  const { auxFrame, samplePoints3D, targetPlaneNormal, cylinders = [], tolMm = 1e-3 } = params;
  const warnings: string[] = [];

  let planeParallelToAux = true;
  if (targetPlaneNormal) {
    const nT = normalize3(targetPlaneNormal, 'target_plane.normal');
    const nA = normalize3(auxFrame.view_direction, 'aux_frame.view_direction');
    const cosAng = Math.abs(dot3(nT, nA));
    planeParallelToAux = cosAng >= Math.cos((0.5 * Math.PI) / 180);
    if (!planeParallelToAux) {
      warnings.push(`Piano selezionato non parallelo al piano ausiliario (cos=${cosAng.toFixed(5)}).`);
    }
  }

  let maxDistanceErrorMm = 0;
  let samplePairsChecked = 0;
  const pts = samplePoints3D.slice(0, 24);
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const p = pts[i];
      const q = pts[j];
      const dp = sub3(p, auxFrame.origin);
      const dq = sub3(q, auxFrame.origin);
      const px = dot3(dp, auxFrame.right);
      const py = dot3(dp, auxFrame.up);
      const qx = dot3(dq, auxFrame.right);
      const qy = dot3(dq, auxFrame.up);
      const dist2D = Math.hypot(qx - px, qy - py);
      const dist3D = norm3(sub3(q, p));
      // Only compare true in-plane distances when points lie in a plane parallel to auxFrame
      const dz = Math.abs(dot3(sub3(q, p), auxFrame.view_direction));
      if (dz <= tolMm * 5) {
        samplePairsChecked++;
        const err = Math.abs(dist3D - dist2D);
        if (err > maxDistanceErrorMm) maxDistanceErrorMm = err;
      }
    }
  }

  const holeChecks: import('./types.ts').AuxiliaryHoleCheck[] = [];
  for (let i = 0; i < cylinders.length; i++) {
    const cyl = cylinders[i];
    if (norm3(cyl.axisDir) < 1e-8) continue;
    const ax = normalize3(cyl.axisDir, 'cyl.axisDir');
    const cosA = Math.min(1, Math.abs(dot3(ax, auxFrame.view_direction)));
    const angleDeg = Number(((Math.acos(cosA) * 180) / Math.PI).toFixed(3));
    holeChecks.push({
      featureId: cyl.id ?? `cyl:${i}`,
      axisAngleDeg: angleDeg,
      expectedShape: angleDeg <= 1.0 ? 'CIRCLE' : 'ELLIPSE',
    });
  }

  const verified = planeParallelToAux && maxDistanceErrorMm <= Math.max(tolMm, 0.02);
  if (!verified && maxDistanceErrorMm > Math.max(tolMm, 0.02)) {
    warnings.push(`Errore massimo distanza in vera grandezza: ${maxDistanceErrorMm.toFixed(4)} mm`);
  }

  return {
    verified,
    maxDistanceErrorMm: Number(maxDistanceErrorMm.toFixed(6)),
    samplePairsChecked,
    planeParallelToAux,
    holeChecks,
    warnings,
  };
}

/**
 * Generates a thin FREEHAND or ZIGZAG break-line polyline strictly along an interruption boundary.
 * Independent of the B-Rep and never placed along natural part contours.
 */
export function buildBreakLinePolyline(
  pStart: [number, number],
  pEnd: [number, number],
  style: import('./types.ts').AuxiliaryBreakLineStyle = 'FREEHAND'
): Array<[number, number]> {
  const dx = pEnd[0] - pStart[0];
  const dy = pEnd[1] - pStart[1];
  const len = Math.hypot(dx, dy);
  if (!Number.isFinite(len) || len < 1.0) return [pStart, pEnd];
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const overhang = Math.min(3.0, Math.max(1.2, len * 0.06));
  const sx = pStart[0] - ux * overhang;
  const sy = pStart[1] - uy * overhang;
  const total = len + overhang * 2;

  if (style === 'ZIGZAG') {
    const mid = total * 0.5;
    const zSpan = Math.min(4.2, Math.max(1.8, len * 0.08));
    const amp = Math.min(2.6, Math.max(1.1, len * 0.05));
    return [
      [sx, sy],
      [sx + ux * (mid - zSpan), sy + uy * (mid - zSpan)],
      [sx + ux * (mid - zSpan * 0.35) + nx * amp, sy + uy * (mid - zSpan * 0.35) + ny * amp],
      [sx + ux * (mid + zSpan * 0.35) - nx * amp, sy + uy * (mid + zSpan * 0.35) - ny * amp],
      [sx + ux * (mid + zSpan), sy + uy * (mid + zSpan)],
      [sx + ux * total, sy + uy * total],
    ];
  }

  const segs = Math.max(10, Math.min(24, Math.round(total / 3.0)));
  const amp = Math.min(1.6, Math.max(0.6, len * 0.028));
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const wave = Math.sin(t * Math.PI * 3.0) * amp * Math.sin(t * Math.PI);
    pts.push([sx + ux * (total * t) + nx * wave, sy + uy * (total * t) + ny * wave]);
  }
  return pts;
}

/**
 * Generates a break line strictly spanning [pStart, pEnd] (zero overhang outside boundary).
 */
function buildCoincidentBreakLinePolyline(
  pStart: [number, number],
  pEnd: [number, number],
  style: import('./types.ts').AuxiliaryBreakLineStyle = 'FREEHAND'
): Array<[number, number]> {
  const dx = pEnd[0] - pStart[0];
  const dy = pEnd[1] - pStart[1];
  const len = Math.hypot(dx, dy);
  if (!Number.isFinite(len) || len < 0.8) return [pStart, pEnd];
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;

  if (style === 'ZIGZAG') {
    const mid = len * 0.5;
    const zSpan = Math.min(3.6, Math.max(1.2, len * 0.1));
    const amp = Math.min(2.2, Math.max(0.9, len * 0.055));
    return [
      [pStart[0], pStart[1]],
      [pStart[0] + ux * Math.max(0, mid - zSpan), pStart[1] + uy * Math.max(0, mid - zSpan)],
      [
        pStart[0] + ux * Math.max(0, mid - zSpan * 0.35) + nx * amp,
        pStart[1] + uy * Math.max(0, mid - zSpan * 0.35) + ny * amp,
      ],
      [
        pStart[0] + ux * Math.min(len, mid + zSpan * 0.35) - nx * amp,
        pStart[1] + uy * Math.min(len, mid + zSpan * 0.35) - ny * amp,
      ],
      [pStart[0] + ux * Math.min(len, mid + zSpan), pStart[1] + uy * Math.min(len, mid + zSpan)],
      [pEnd[0], pEnd[1]],
    ];
  }

  const segs = Math.max(10, Math.min(24, Math.round(len / 3.0)));
  const amp = Math.min(1.4, Math.max(0.5, len * 0.03));
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const wave = Math.sin(t * Math.PI * 3.0) * amp * Math.sin(t * Math.PI);
    pts.push([pStart[0] + ux * (len * t) + nx * wave, pStart[1] + uy * (len * t) + ny * wave]);
  }
  return pts;
}

/**
 * Evaluates all candidate canonical parent views for an auxiliary view derived from a face normal.
 * Scores:
 *   - edgeOnError = |dot(faceNormal, viewNormal)| (near 0 means the face is seen edge-on — ideal!)
 *   - visibilityScore (0..1, penalizing occluded or edge-hidden faces)
 *   - edgeClarityScore (0..1, preferring clear ramp edge silhouette)
 *   - layoutScore (0..1, preferring clear arrow placement margin)
 *   - arrowRepresentable (viewing direction projects non-degenerately onto parent 2D plane)
 * Never forces FRONT, LEFT, or RIGHT blindly. Deterministic tie-breaking.
 */
export function evaluateAuxiliaryParentViews(
  faceNormal: Vec3,
  candidates: import('./types.ts').ParentViewCandidate[]
): import('./types.ts').ParentViewScore[] {
  const nF = normalize3(faceNormal, 'faceNormal');
  // Camera looks INTO the part along -faceNormal
  const viewDir3D = negate3(nF);

  const scores: import('./types.ts').ParentViewScore[] = candidates.map((cand) => {
    const viewNormal = normalize3(cand.frame.view_direction, `${cand.id}.view_direction`);
    const edgeOnError = Number(Math.abs(dot3(nF, viewNormal)).toFixed(6));

    // Check 2D arrow representability on candidate sheet plane
    const ax = dot3(viewDir3D, cand.frame.right);
    const ay = dot3(viewDir3D, cand.frame.up);
    const aLen = Math.hypot(ax, ay);
    const arrowRepresentable =
      cand.arrowRepresentable !== undefined
        ? cand.arrowRepresentable && Number.isFinite(aLen) && aLen > 0.08
        : Number.isFinite(aLen) && aLen > 0.08;

    const visibilityRatio =
      typeof cand.visibilityRatio === 'number' && Number.isFinite(cand.visibilityRatio)
        ? Math.max(0, Math.min(1, cand.visibilityRatio))
        : 0.7;
    const isOccluded = Boolean(cand.occluded) || visibilityRatio < 0.05;

    const edgeClarityScore =
      typeof cand.edgeClarity === 'number' && Number.isFinite(cand.edgeClarity)
        ? Math.max(0, Math.min(1, cand.edgeClarity))
        : 1 - Math.min(1, edgeOnError);

    const layoutScore =
      typeof cand.layoutSpaceScore === 'number' && Number.isFinite(cand.layoutSpaceScore)
        ? Math.max(0, Math.min(1, cand.layoutSpaceScore))
        : 0.75;

    // Scoring: lower edgeOnError is strongly preferred (weight 0.55), then visibility (0.25),
    // edge clarity (0.12), layout space (0.08).
    // Note: if face is parallel to candidate view (edgeOnError > 0.9), it is unsuitable.
    let rejectedReason: string | undefined;
    if (edgeOnError >= 0.985) {
      rejectedReason = 'La faccia è quasi parallela al piano della vista (non vista di taglio).';
    } else if (!arrowRepresentable) {
      rejectedReason = 'Direzione della freccia ausiliaria degenere in questa vista.';
    } else if (isOccluded) {
      rejectedReason = 'La faccia selezionata è completamente occultata in questa vista.';
    }

    const edgeOnScore = Math.max(0, 1 - edgeOnError);
    // Prioritize LEFT/RIGHT slightly on exact geometric ties for classic side-projected ramps,
    // without ever overriding a strictly better edge-on error or visibility.
    const sideSymmetryBonus = cand.id === 'LEFT' || cand.id === 'RIGHT' ? 0.002 : cand.id === 'FRONT' ? 0.001 : 0;
    const penalty = rejectedReason ? -1.5 : 0;
    const totalScore = Number(
      (
        edgeOnScore * 0.55 +
        visibilityRatio * 0.25 +
        edgeClarityScore * 0.12 +
        layoutScore * 0.08 +
        sideSymmetryBonus +
        penalty
      ).toFixed(6)
    );

    return {
      viewId: cand.id,
      edgeOnError,
      visibilityScore: Number(visibilityRatio.toFixed(4)),
      edgeClarityScore: Number(edgeClarityScore.toFixed(4)),
      layoutScore: Number(layoutScore.toFixed(4)),
      arrowRepresentable,
      totalScore,
      ...(rejectedReason ? { rejectedReason } : {}),
    };
  });

  // Deterministic sort: highest totalScore, then lowest edgeOnError, then canonical order LEFT/RIGHT/FRONT/TOP/BOTTOM/REAR
  const tieOrder: Record<string, number> = { LEFT: 0, RIGHT: 1, FRONT: 2, TOP: 3, BOTTOM: 4, REAR: 5 };
  scores.sort((a, b) => {
    if (Math.abs(b.totalScore - a.totalScore) > 1e-5) return b.totalScore - a.totalScore;
    if (Math.abs(a.edgeOnError - b.edgeOnError) > 1e-5) return a.edgeOnError - b.edgeOnError;
    return (tieOrder[a.viewId] ?? 9) - (tieOrder[b.viewId] ?? 9);
  });
  return scores;
}

/**
 * Selects the best canonical parent view for an auxiliary projection using exact face normal,
 * visibility/occlusion, edge clarity, arrow representability, and layout space.
 */
export function selectBestAuxiliaryParentView(params: {
  faceNormal: Vec3;
  candidates: import('./types.ts').ParentViewCandidate[];
  preferredViewId?: import('./types.ts').ViewKind | 'AUTO';
  edgeOnThreshold?: number;
}): import('./types.ts').ParentViewSelectionResult {
  const { faceNormal, candidates, preferredViewId, edgeOnThreshold = 0.25 } = params;
  if (candidates.length === 0) {
    throw new ApiV2Error('INVALID_REQUEST', 'Nessuna vista candidata disponibile per la selezione della vista madre.');
  }
  const scored = evaluateAuxiliaryParentViews(faceNormal, candidates);
  const warnings: string[] = [];

  if (preferredViewId && preferredViewId !== 'AUTO') {
    const manual = scored.find((s) => s.viewId === preferredViewId);
    if (manual) {
      if (manual.rejectedReason) {
        warnings.push(`Vista madre ${preferredViewId} scelta manualmente ma subottimale: ${manual.rejectedReason}`);
      } else if (manual.edgeOnError > edgeOnThreshold) {
        warnings.push(
          `Vista madre ${preferredViewId} scelta manualmente: faccia non perfettamente di taglio (edgeOnError=${manual.edgeOnError.toFixed(3)}).`
        );
      }
      return {
        selectedViewId: manual.viewId,
        isAutomatic: false,
        isFallbackCustomReference: false,
        selectedEdgeOnError: manual.edgeOnError,
        reason: `Selezione manuale dell'utente: ${manual.viewId} (edgeOnError=${manual.edgeOnError.toFixed(4)}).`,
        candidates: scored,
        warnings,
      };
    }
  }

  const best = scored[0];
  const suitableEdgeOn = best.edgeOnError <= edgeOnThreshold && !best.rejectedReason;
  const anyUsable = scored.find((s) => !s.rejectedReason);

  if (suitableEdgeOn) {
    return {
      selectedViewId: best.viewId,
      isAutomatic: true,
      isFallbackCustomReference: false,
      selectedEdgeOnError: best.edgeOnError,
      reason: `Vista madre ${best.viewId} selezionata automaticamente: faccia vista di taglio (edgeOnError=${best.edgeOnError.toFixed(4)}, visibilità=${(best.visibilityScore * 100).toFixed(0)}%).`,
      candidates: scored,
      warnings,
    };
  }

  if (anyUsable) {
    warnings.push(
      `Nessuna vista canonica mostra la faccia perfettamente di taglio (<=${edgeOnThreshold}); selezionata ${anyUsable.viewId} (edgeOnError=${anyUsable.edgeOnError.toFixed(3)}).`
    );
    return {
      selectedViewId: anyUsable.viewId,
      isAutomatic: true,
      isFallbackCustomReference: anyUsable.edgeOnError > 0.5,
      selectedEdgeOnError: anyUsable.edgeOnError,
      reason: `Migliore vista disponibile ${anyUsable.viewId} con riferimento ausiliario esplicito (edgeOnError=${anyUsable.edgeOnError.toFixed(4)}).`,
      candidates: scored,
      warnings,
    };
  }

  warnings.push(
    'Tutte le viste canoniche sono occultate o parallele alla faccia selezionata; richiesto riferimento ausiliario personalizzato.'
  );
  return {
    selectedViewId: best.viewId,
    isAutomatic: true,
    isFallbackCustomReference: true,
    selectedEdgeOnError: best.edgeOnError,
    reason: `Fallback controllato su ${best.viewId} (riferimento personalizzato necessario: ${best.rejectedReason ?? 'bassa visibilità'}).`,
    candidates: scored,
    warnings,
  };
}

/**
 * Samples an analytic CurvePrimitive into an accurate polyline for exact 2D clipping when it crosses a partial boundary.
 */
function samplePrimitiveForClip(
  prim: import('./types.ts').CurvePrimitive,
  fallbackPoints: Array<[number, number]>
): Array<[number, number]> {
  const twoPi = Math.PI * 2;
  if (prim.type === 'circle') {
    const segs = Math.max(48, Math.min(144, Math.round(prim.radius * 4)));
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * twoPi;
      pts.push([prim.center[0] + prim.radius * Math.cos(a), prim.center[1] + prim.radius * Math.sin(a)]);
    }
    return pts;
  }
  if (prim.type === 'arc') {
    const mag = prim.ccw
      ? ((prim.endAngle - prim.startAngle) % twoPi + twoPi) % twoPi
      : ((prim.startAngle - prim.endAngle) % twoPi + twoPi) % twoPi;
    const sweep = mag < 1e-4 ? twoPi : prim.ccw ? mag : -mag;
    const segs = Math.max(24, Math.min(96, Math.round((Math.abs(sweep) * Math.max(prim.radius, 1)) / 0.5)));
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= segs; i++) {
      const a = prim.startAngle + (i / segs) * sweep;
      pts.push([prim.center[0] + prim.radius * Math.cos(a), prim.center[1] + prim.radius * Math.sin(a)]);
    }
    return pts;
  }
  if (prim.type === 'ellipse') {
    const cR = Math.cos(prim.rotation);
    const sR = Math.sin(prim.rotation);
    const mag = prim.isFull
      ? twoPi
      : prim.ccw
        ? ((prim.endAngle - prim.startAngle) % twoPi + twoPi) % twoPi
        : ((prim.startAngle - prim.endAngle) % twoPi + twoPi) % twoPi;
    const sweep = prim.isFull || mag < 1e-4 ? twoPi : prim.ccw ? mag : -mag;
    const segs = Math.max(36, Math.min(128, Math.round(Math.max(prim.rx, prim.ry, 1) * 3)));
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= segs; i++) {
      const t = (prim.isFull ? 0 : prim.startAngle) + (i / segs) * sweep;
      const lx = prim.rx * Math.cos(t);
      const ly = prim.ry * Math.sin(t);
      pts.push([prim.center[0] + lx * cR - ly * sR, prim.center[1] + lx * sR + ly * cR]);
    }
    return pts;
  }
  return fallbackPoints;
}

function getCurveBBox2D(c: {
  points: Array<[number, number]>;
  primitive?: import('./types.ts').CurvePrimitive;
}): [number, number, number, number] {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const expand = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  for (const [x, y] of c.points) expand(x, y);
  const p = c.primitive;
  if (p?.type === 'circle') {
    expand(p.center[0] - p.radius, p.center[1] - p.radius);
    expand(p.center[0] + p.radius, p.center[1] + p.radius);
  } else if (p?.type === 'ellipse') {
    const sampled = samplePrimitiveForClip(p, c.points);
    for (const [x, y] of sampled) expand(x, y);
  } else if (p?.type === 'arc') {
    const sampled = samplePrimitiveForClip(p, c.points);
    for (const [x, y] of sampled) expand(x, y);
  }
  return [minX, minY, maxX, maxY];
}

/**
 * Exact Liang-Barsky 2D segment clipper against an axis-aligned rectangle [bx0, by0, bx1, by1].
 */
function clipSegmentToRect(
  p0: [number, number],
  p1: [number, number],
  rect: [number, number, number, number]
): {
  pts: [[number, number], [number, number]];
  clippedLeft: boolean;
  clippedRight: boolean;
  clippedBottom: boolean;
  clippedTop: boolean;
} | null {
  const [bx0, by0, bx1, by1] = rect;
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  let t0 = 0;
  let t1 = 1;
  let t0Side: 'L' | 'R' | 'B' | 'T' | null = null;
  let t1Side: 'L' | 'R' | 'B' | 'T' | null = null;
  const checks: Array<[number, number, 'L' | 'R' | 'B' | 'T']> = [
    [-dx, p0[0] - bx0, 'L'],
    [dx, bx1 - p0[0], 'R'],
    [-dy, p0[1] - by0, 'B'],
    [dy, by1 - p0[1], 'T'],
  ];
  for (const [p, q, side] of checks) {
    if (Math.abs(p) < 1e-12) {
      if (q < -1e-9) return null;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return null;
        if (r > t0) {
          t0 = r;
          t0Side = side;
        }
      } else {
        if (r < t0) return null;
        if (r < t1) {
          t1 = r;
          t1Side = side;
        }
      }
    }
  }
  const c0: [number, number] = [
    Math.max(bx0, Math.min(bx1, p0[0] + t0 * dx)),
    Math.max(by0, Math.min(by1, p0[1] + t0 * dy)),
  ];
  const c1: [number, number] = [
    Math.max(bx0, Math.min(bx1, p0[0] + t1 * dx)),
    Math.max(by0, Math.min(by1, p0[1] + t1 * dy)),
  ];
  if (Math.hypot(c1[0] - c0[0], c1[1] - c0[1]) < 0.02) return null;
  return {
    pts: [c0, c1],
    clippedLeft: t0Side === 'L' || t1Side === 'L',
    clippedRight: t0Side === 'R' || t1Side === 'R',
    clippedBottom: t0Side === 'B' || t1Side === 'B',
    clippedTop: t0Side === 'T' || t1Side === 'T',
  };
}

/**
 * Clips a polyline into contiguous inside sub-polylines strictly within rect.
 */
function clipPolylineToRect(
  pts: Array<[number, number]>,
  rect: [number, number, number, number]
): {
  runs: Array<Array<[number, number]>>;
  clippedLeft: boolean;
  clippedRight: boolean;
  clippedBottom: boolean;
  clippedTop: boolean;
} {
  const runs: Array<Array<[number, number]>> = [];
  let cur: Array<[number, number]> = [];
  let clippedLeft = false;
  let clippedRight = false;
  let clippedBottom = false;
  let clippedTop = false;
  for (let i = 0; i + 1 < pts.length; i++) {
    const seg = clipSegmentToRect(pts[i], pts[i + 1], rect);
    if (!seg) {
      if (cur.length >= 2) runs.push(cur);
      cur = [];
      continue;
    }
    if (seg.clippedLeft) clippedLeft = true;
    if (seg.clippedRight) clippedRight = true;
    if (seg.clippedBottom) clippedBottom = true;
    if (seg.clippedTop) clippedTop = true;
    if (cur.length === 0) {
      cur = [seg.pts[0], seg.pts[1]];
    } else {
      const prevEnd = cur[cur.length - 1];
      if (Math.hypot(prevEnd[0] - seg.pts[0][0], prevEnd[1] - seg.pts[0][1]) < 1e-4) {
        cur.push(seg.pts[1]);
      } else {
        if (cur.length >= 2) runs.push(cur);
        cur = [seg.pts[0], seg.pts[1]];
      }
    }
  }
  if (cur.length >= 2) runs.push(cur);
  return { runs, clippedLeft, clippedRight, clippedBottom, clippedTop };
}

/**
 * Clips drafting entities (centerlines, centermarks, symmetry axes, pitch circles)
 * strictly against the exact same PartialViewBoundary used for part geometry.
 */
export function clipDraftingToBoundary<
  T extends {
    points: Array<[number, number]>;
    primitive?: import('./types.ts').CurvePrimitive;
  },
>(drafting: T[], boundary: import('./types.ts').PartialViewBoundary | null | undefined): T[] {
  if (!boundary) return drafting;
  const rect = boundary.region;
  const [bx0, by0, bx1, by1] = rect;
  const out: T[] = [];
  for (const d of drafting) {
    if (d.points.length === 0 && !d.primitive) continue;
    const [cMinX, cMinY, cMaxX, cMaxY] = getCurveBBox2D(d);
    if (!Number.isFinite(cMinX)) continue;
    if (cMinX >= bx0 - 1e-4 && cMaxX <= bx1 + 1e-4 && cMinY >= by0 - 1e-4 && cMaxY <= by1 + 1e-4) {
      out.push(d);
      continue;
    }
    if (cMaxX < bx0 || cMinX > bx1 || cMaxY < by0 || cMinY > by1) {
      continue;
    }
    const srcPts = d.primitive ? samplePrimitiveForClip(d.primitive, d.points) : d.points;
    const clipped = clipPolylineToRect(srcPts, rect);
    for (const run of clipped.runs) {
      out.push({ ...d, points: run, primitive: undefined });
    }
  }
  return out;
}

/**
 * Non-destructive geometric domain filter for AUXILIARY_PARTIAL views.
 * Never mutates the B-Rep or runs booleans; builds a single unified PartialViewBoundary shared
 * across curve filtering, exact intersection clipping (including arcs, circles, ellipses, B-splines),
 * drafting clipping, break-line generation, and SVG/PDF export clipPaths.
 * Detects and protects significant features (circles/holes, arcs/fillets, U-openings) near the cut line.
 */
export function buildPartialAuxiliaryCurves<
  T extends {
    points: Array<[number, number]>;
    visibility: 'VISIBLE' | 'HIDDEN';
    primitive?: import('./types.ts').CurvePrimitive;
    provenance?: { sourceFaceIds?: Array<number | string>; curveId?: string; nextGenSemantic?: string };
  },
>(params: {
  curves: T[];
  auxFrame: ViewFrame;
  regionPoints3D?: Vec3[];
  sourceFaceId?: number | string | null;
  marginMm?: number;
  showHiddenEdges?: boolean;
  breakLineStyle?: import('./types.ts').AuxiliaryBreakLineStyle;
}): {
  curves: T[];
  breakLines: Array<{
    points: Array<[number, number]>;
    style: import('./types.ts').AuxiliaryBreakLineStyle;
    side?: 'LEFT' | 'RIGHT' | 'TOP' | 'BOTTOM';
  }>;
  suppressedCount: number;
  domainBounds: [number, number, number, number] | null;
  boundary: import('./types.ts').PartialViewBoundary | null;
} {
  const {
    curves,
    auxFrame,
    regionPoints3D = [],
    sourceFaceId,
    marginMm = 8,
    showHiddenEdges = false,
    breakLineStyle = 'FREEHAND',
  } = params;

  if (curves.length === 0) {
    return { curves: [], breakLines: [], suppressedCount: 0, domainBounds: null, boundary: null };
  }

  let fullMinX = Infinity, fullMinY = Infinity, fullMaxX = -Infinity, fullMaxY = -Infinity;
  for (const c of curves) {
    const [x0, y0, x1, y1] = getCurveBBox2D(c);
    if (!Number.isFinite(x0)) continue;
    if (x0 < fullMinX) fullMinX = x0;
    if (y0 < fullMinY) fullMinY = y0;
    if (x1 > fullMaxX) fullMaxX = x1;
    if (y1 > fullMaxY) fullMaxY = y1;
  }
  const fullW = Math.max(0, fullMaxX - fullMinX);
  const fullH = Math.max(0, fullMaxY - fullMinY);

  // Build seed 2D domain from target 3D region points (selected inclined face / fork features)
  let rMinX = Infinity, rMinY = Infinity, rMaxX = -Infinity, rMaxY = -Infinity;
  const addSeed = (x: number, y: number) => {
    if (x < rMinX) rMinX = x;
    if (y < rMinY) rMinY = y;
    if (x > rMaxX) rMaxX = x;
    if (y > rMaxY) rMaxY = y;
  };

  for (const p of regionPoints3D) {
    const d = sub3(p, auxFrame.origin);
    addSeed(dot3(d, auxFrame.right), dot3(d, auxFrame.up));
  }

  if (sourceFaceId !== undefined && sourceFaceId !== null) {
    const targetStr = String(sourceFaceId);
    for (const c of curves) {
      const fids = c.provenance?.sourceFaceIds ?? [];
      if (fids.some((f) => String(f) === targetStr)) {
        const [x0, y0, x1, y1] = getCurveBBox2D(c);
        if (Number.isFinite(x0)) {
          addSeed(x0, y0);
          addSeed(x1, y1);
        }
      }
    }
  }

  // Fallback when no specific face seed is provided: return unclipped view
  if (!Number.isFinite(rMinX)) {
    const retainedHidden = showHiddenEdges ? curves : curves.filter((c) => c.visibility === 'VISIBLE');
    const region: [number, number, number, number] = [fullMinX, fullMinY, fullMaxX, fullMaxY];
    const boundary: import('./types.ts').PartialViewBoundary = {
      region,
      upperBoundary: [[fullMinX, fullMaxY], [fullMaxX, fullMaxY]],
      lowerBoundary: [[fullMinX, fullMinY], [fullMaxX, fullMinY]],
      leftBoundary: [[fullMinX, fullMinY], [fullMinX, fullMaxY]],
      rightBoundary: [[fullMaxX, fullMinY], [fullMaxX, fullMaxY]],
      interruptedSides: { left: false, right: false, bottom: false, top: false },
      protectedFeatures: [],
      coordinateFrame: auxFrame,
      marginMm,
      warnings: [],
    };
    return {
      curves: retainedHidden,
      breakLines: [],
      suppressedCount: curves.length - retainedHidden.length,
      domainBounds: region,
      boundary,
    };
  }

  let bx0 = Math.max(fullMinX, rMinX - marginMm);
  let bx1 = Math.min(fullMaxX, rMaxX + marginMm);
  let by0 = Math.max(fullMinY, rMinY - marginMm);
  let by1 = Math.min(fullMaxY, rMaxY + marginMm);

  // Detect & protect significant features (holes/circles, arcs/U-openings/fillets) that intersect the seed region.
  const protectedFeatures: import('./types.ts').PartialViewProtectedFeature[] = [];
  const warnings: string[] = [];
  let expandedForProtection = false;
  const maxExpandMm = Math.max(marginMm * 1.5, Math.min(fullW, fullH) * 0.2);

  for (let ci = 0; ci < curves.length; ci++) {
    const c = curves[ci];
    if (!showHiddenEdges && c.visibility === 'HIDDEN') continue;
    const isCircle = c.primitive?.type === 'circle';
    const isArcOrEllipse = c.primitive?.type === 'arc' || c.primitive?.type === 'ellipse';
    if (!isCircle && !isArcOrEllipse) continue;
    const fBounds = getCurveBBox2D(c);
    if (!Number.isFinite(fBounds[0])) continue;
    const overlapsSeed =
      fBounds[2] >= rMinX - 1 && fBounds[0] <= rMaxX + 1 && fBounds[3] >= rMinY - 1 && fBounds[1] <= rMaxY + 1;
    if (!overlapsSeed) continue;

    const kind: import('./types.ts').PartialViewProtectedFeature['kind'] = isCircle
      ? 'HOLE'
      : c.primitive?.type === 'arc'
        ? 'U_OPENING'
        : 'FUNCTIONAL_EDGE';
    const fid = c.provenance?.curveId ?? `feat_${ci}`;
    const alreadyInside =
      fBounds[0] >= bx0 - 1e-3 && fBounds[2] <= bx1 + 1e-3 && fBounds[1] >= by0 - 1e-3 && fBounds[3] <= by1 + 1e-3;
    if (alreadyInside) {
      protectedFeatures.push({ id: fid, kind, bounds2D: fBounds, status: 'PRESERVED' });
      continue;
    }

    const needL = Math.max(0, bx0 - fBounds[0]);
    const needR = Math.max(0, fBounds[2] - bx1);
    const needB = Math.max(0, by0 - fBounds[1]);
    const needT = Math.max(0, fBounds[3] - by1);
    const maxNeed = Math.max(needL, needR, needB, needT);
    if (maxNeed <= maxExpandMm) {
      bx0 = Math.max(fullMinX, Math.min(bx0, fBounds[0] - 1.0));
      bx1 = Math.min(fullMaxX, Math.max(bx1, fBounds[2] + 1.0));
      by0 = Math.max(fullMinY, Math.min(by0, fBounds[1] - 1.0));
      by1 = Math.min(fullMaxY, Math.max(by1, fBounds[3] + 1.0));
      expandedForProtection = true;
      protectedFeatures.push({
        id: fid,
        kind,
        bounds2D: fBounds,
        status: 'EXPANDED_BOUNDARY',
        detail: `Confine esteso (+${maxNeed.toFixed(1)} mm) per preservare ${kind}.`,
      });
    } else {
      const msg = `La linea di interruzione interseca la feature ${kind} (${fid}): consigliata vista più ampia o COMPLETA.`;
      warnings.push(msg);
      protectedFeatures.push({ id: fid, kind, bounds2D: fBounds, status: 'CUT_WARNING', detail: msg });
    }
  }

  const clipRect: [number, number, number, number] = [bx0, by0, bx1, by1];
  const cutTol = Math.max(1.5, Math.min(fullW, fullH) * 0.04);

  const retained: T[] = [];
  let suppressedCount = 0;
  let cutLeft = false;
  let cutRight = false;
  let cutBottom = false;
  let cutTop = false;

  for (const c of curves) {
    if (!showHiddenEdges && c.visibility === 'HIDDEN') {
      suppressedCount++;
      continue;
    }
    if (c.points.length === 0 && !c.primitive) {
      suppressedCount++;
      continue;
    }
    const [cMinX, cMinY, cMaxX, cMaxY] = getCurveBBox2D(c);
    if (!Number.isFinite(cMinX)) {
      suppressedCount++;
      continue;
    }
    const completelyInside =
      cMinX >= bx0 - 1e-4 && cMaxX <= bx1 + 1e-4 && cMinY >= by0 - 1e-4 && cMaxY <= by1 + 1e-4;
    if (completelyInside) {
      retained.push(c);
      continue;
    }
    const bboxOverlaps = cMaxX >= bx0 && cMinX <= bx1 && cMaxY >= by0 && cMinY <= by1;
    if (!bboxOverlaps) {
      suppressedCount++;
      if (cMaxX < bx0) cutLeft = true;
      if (cMinX > bx1) cutRight = true;
      if (cMaxY < by0) cutBottom = true;
      if (cMinY > by1) cutTop = true;
      continue;
    }

    // Exact clipping for ALL curve kinds — including circles, arcs, ellipses, and B-splines!
    if (!c.primitive && c.points.length === 2) {
      const clipped = clipSegmentToRect(c.points[0], c.points[1], clipRect);
      if (!clipped) {
        suppressedCount++;
      } else {
        retained.push({ ...c, points: clipped.pts });
        if (clipped.clippedLeft) cutLeft = true;
        if (clipped.clippedRight) cutRight = true;
        if (clipped.clippedBottom) cutBottom = true;
        if (clipped.clippedTop) cutTop = true;
      }
    } else {
      const srcPts = c.primitive ? samplePrimitiveForClip(c.primitive, c.points) : c.points;
      const clipped = clipPolylineToRect(srcPts, clipRect);
      if (clipped.runs.length === 0) {
        suppressedCount++;
      } else {
        for (const run of clipped.runs) {
          // Strip analytic primitive when clipped so SVG/PDF never draw the unclipped full circle/arc/ellipse!
          retained.push({ ...c, points: run, primitive: undefined });
        }
        if (clipped.clippedLeft) cutLeft = true;
        if (clipped.clippedRight) cutRight = true;
        if (clipped.clippedBottom) cutBottom = true;
        if (clipped.clippedTop) cutTop = true;
      }
    }
  }

  // Emit break lines strictly coincident with the exact PartialViewBoundary edges on genuinely interrupted sides.
  const breakLines: Array<{
    points: Array<[number, number]>;
    style: import('./types.ts').AuxiliaryBreakLineStyle;
    side?: 'LEFT' | 'RIGHT' | 'TOP' | 'BOTTOM';
  }> = [];
  const showRight = retained.length > 0 && cutRight && bx1 < fullMaxX - cutTol;
  const showLeft = retained.length > 0 && cutLeft && bx0 > fullMinX + cutTol;
  const showTop = retained.length > 0 && cutTop && by1 < fullMaxY - cutTol;
  const showBottom = retained.length > 0 && cutBottom && by0 > fullMinY + cutTol;

  if (showRight) {
    breakLines.push({
      points: buildCoincidentBreakLinePolyline([bx1, by0], [bx1, by1], breakLineStyle),
      style: breakLineStyle,
      side: 'RIGHT',
    });
  }
  if (showLeft) {
    breakLines.push({
      points: buildCoincidentBreakLinePolyline([bx0, by0], [bx0, by1], breakLineStyle),
      style: breakLineStyle,
      side: 'LEFT',
    });
  }
  if (showTop) {
    breakLines.push({
      points: buildCoincidentBreakLinePolyline([bx0, by1], [bx1, by1], breakLineStyle),
      style: breakLineStyle,
      side: 'TOP',
    });
  }
  if (showBottom) {
    breakLines.push({
      points: buildCoincidentBreakLinePolyline([bx0, by0], [bx1, by0], breakLineStyle),
      style: breakLineStyle,
      side: 'BOTTOM',
    });
  }

  const boundary: import('./types.ts').PartialViewBoundary = {
    region: clipRect,
    upperBoundary: [[bx0, by1], [bx1, by1]],
    lowerBoundary: [[bx0, by0], [bx1, by0]],
    leftBoundary: [[bx0, by0], [bx0, by1]],
    rightBoundary: [[bx1, by0], [bx1, by1]],
    interruptedSides: { left: showLeft, right: showRight, bottom: showBottom, top: showTop },
    protectedFeatures,
    coordinateFrame: auxFrame,
    marginMm,
    expandedForProtection,
    warnings,
  };

  return {
    curves: retained,
    breakLines,
    suppressedCount,
    domainBounds: clipRect,
    boundary,
  };
}

/**
 * Computes the ISO 128-3 viewing direction arrow on the parent view (distinct from section CUTTING_PLANE).
 * Derives arrowX = dot(viewDirection3D, parentXAxis), arrowY = dot(viewDirection3D, parentYAxis)
 * strictly in 2D model space (never pixel coords, never hardcoded vertical unless genuinely degenerate).
 * Positions the arrow near the inclined geometry along the outward normal, exiting cleanly outside
 * local contours intersecting the ray (instead of jumping blindly past the global bbox diagonal).
 */
export function buildAuxiliaryViewingArrow(params: {
  parentCurves: Array<{ points: Array<[number, number]> }>;
  parentFrame: ViewFrame;
  auxId: string;
  letter: string;
  displayLabel: string;
  auxNormal: Vec3;
  faceCenter3D?: Vec3;
}): import('./types.ts').AuxiliaryViewingArrow {
  const { parentCurves, parentFrame, auxId, letter, displayLabel, auxNormal, faceCenter3D } = params;
  // Observer looks FROM +auxNormal TOWARD the part (-auxNormal)
  const look3: Vec3 = negate3(normalize3(auxNormal, 'auxNormal'));
  const lx = dot3(look3, parentFrame.right);
  const ly = dot3(look3, parentFrame.up);
  const lLen = Math.hypot(lx, ly);
  if (!Number.isFinite(lx) || !Number.isFinite(ly)) {
    throw new ApiV2Error('INVALID_REQUEST', 'Direzione di osservazione non finita per la freccia ausiliaria.');
  }
  const dir: [number, number] = lLen > 1e-6 ? [lx / lLen, ly / lLen] : [0, -1];

  let pMinX = Infinity, pMinY = Infinity, pMaxX = -Infinity, pMaxY = -Infinity;
  for (const c of parentCurves) {
    for (const [x, y] of c.points) {
      if (x < pMinX) pMinX = x;
      if (y < pMinY) pMinY = y;
      if (x > pMaxX) pMaxX = x;
      if (y > pMaxY) pMaxY = y;
    }
  }
  const hasBbox = Number.isFinite(pMinX);
  const center2: [number, number] = faceCenter3D
    ? [
        dot3(sub3(faceCenter3D, parentFrame.origin), parentFrame.right),
        dot3(sub3(faceCenter3D, parentFrame.origin), parentFrame.up),
      ]
    : hasBbox
      ? [(pMinX + pMaxX) * 0.5, (pMinY + pMaxY) * 0.5]
      : [0, 0];

  // Ray from face center BACK toward observer (-dir)
  const backX = -dir[0];
  const backY = -dir[1];
  const perpX = -backY;
  const perpY = backX;

  // Prefer the exact local contour exit distance along a narrow corridor around the ray (near the inclined ramp),
  // so the arrow stays tight to the ramp and avoids overlapping any geometry along its shaft.
  let exitDist = 10;
  if (hasBbox) {
    let localTMax = 0;
    let foundCorridorHit = false;
    const corridorHalfWidth = 6.0;
    for (const c of parentCurves) {
      for (const [x, y] of c.points) {
        const rx = x - center2[0];
        const ry = y - center2[1];
        const perpDist = Math.abs(rx * perpX + ry * perpY);
        if (perpDist <= corridorHalfWidth) {
          const t = rx * backX + ry * backY;
          if (t > localTMax) {
            localTMax = t;
            foundCorridorHit = true;
          }
        }
      }
    }
    if (foundCorridorHit) {
      exitDist = Math.max(localTMax + 4.5, 8.0);
    } else {
      let tMax = 0;
      for (const [x, y] of [
        [pMinX, pMinY],
        [pMaxX, pMinY],
        [pMaxX, pMaxY],
        [pMinX, pMaxY],
      ]) {
        const t = (x - center2[0]) * backX + (y - center2[1]) * backY;
        if (t > tMax) tMax = t;
      }
      exitDist = Math.max(tMax + 4.5, 10);
    }
  }
  const arrowLen = 10;
  const tip: [number, number] = [center2[0] + backX * exitDist, center2[1] + backY * exitDist];
  const tail: [number, number] = [tip[0] + backX * arrowLen, tip[1] + backY * arrowLen];

  return {
    kind: 'AUX_VIEW_ARROW',
    auxiliaryViewId: auxId,
    letter,
    displayLabel,
    anchor: center2,
    direction: dir,
    tail,
    tip,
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
