import type { Bounds6, Vec2, Vec3, ViewFrame, ViewKind, WireView } from '../types.ts';
import { add3, cross3, dot3, mul3, negate3, norm3, normalize3, sub3 } from '../frames.ts';
import type {
  AxisRelationshipResult,
  ParametricSectionDefinition,
  ReferenceAxis3D,
} from './referenceTypes.ts';

function safeUnit(v: Vec3, fallback: Vec3 = [0, 0, 1]): Vec3 {
  const n = norm3(v);
  if (!Number.isFinite(n) || n <= 1e-12) return fallback;
  return [v[0] / n, v[1] / n, v[2] / n];
}

/**
 * Classifies the geometric relationship between two infinite 3D lines:
 *   r1(t) = P1 + t*d1,  r2(s) = P2 + s*d2
 * Works regardless of opposite direction orientation.
 */
export function classifyAxisRelationship(
  a: Pick<ReferenceAxis3D, 'origin' | 'direction'>,
  b: Pick<ReferenceAxis3D, 'origin' | 'direction'>,
  epsTheta = 0.011, // ~0.63 deg
  epsL = 0.35
): AxisRelationshipResult {
  const d1 = safeUnit(a.direction);
  const d2 = safeUnit(b.direction);
  const cr = cross3(d1, d2);
  const sinAng = Math.min(1, norm3(cr));
  const cosAbs = Math.min(1, Math.abs(dot3(d1, d2)));
  const angleDeg = Number(((Math.atan2(sinAng, cosAbs) * 180) / Math.PI).toFixed(3));
  const w = sub3(b.origin, a.origin);

  if (sinAng <= epsTheta) {
    const dist = norm3(cross3(w, d1));
    if (dist <= epsL) {
      return {
        kind: 'COINCIDENT',
        angleDeg: 0,
        distanceMm: Number(dist.toFixed(4)),
        canDefinePlane: false,
        message:
          'Gli assi selezionati sono coincidenti. Seleziona un asse distinto oppure ruota il piano.',
      };
    }
    return {
      kind: 'PARALLEL_DISTINCT',
      angleDeg: 0,
      distanceMm: Number(dist.toFixed(4)),
      canDefinePlane: true,
      message: 'Piano definito univocamente da due assi paralleli distinti.',
    };
  }

  // Non-parallel: compute closest distance D = |(P2 - P1) · (d1 × d2)| / ||d1 × d2||
  const D = Math.abs(dot3(w, cr)) / sinAng;
  if (D <= epsL) {
    // Compute midpoint of shortest segment connecting the two lines
    const d1d2 = dot3(d1, d2);
    const denom = 1 - d1d2 * d1d2;
    const t = denom > 1e-12 ? (dot3(w, d1) - d1d2 * dot3(w, d2)) / denom : 0;
    const s = denom > 1e-12 ? (d1d2 * dot3(w, d1) - dot3(w, d2)) / denom : 0;
    const pOnA = add3(a.origin, mul3(d1, t));
    const pOnB = add3(b.origin, mul3(d2, s));
    const inter: Vec3 = mul3(add3(pOnA, pOnB), 0.5);
    return {
      kind: 'INTERSECTING',
      angleDeg,
      distanceMm: Number(D.toFixed(4)),
      intersectionPoint: inter,
      canDefinePlane: true,
      message: 'Piano definito univocamente da due assi incidenti.',
    };
  }

  return {
    kind: 'SKEW',
    angleDeg,
    distanceMm: Number(D.toFixed(4)),
    canDefinePlane: false,
    message:
      'I due assi selezionati sono sghembi. Non esiste un unico piano che li contenga entrambi.',
  };
}

/**
 * Computes a deterministic initial normal n0 perpendicular to axis direction d,
 * strictly independent of camera position.
 */
export function computeDeterministicInitialNormal(axisDir: Vec3): Vec3 {
  const d = safeUnit(axisDir);
  // Prefer canonical component references in order Z, X, Y to stay camera-independent
  const candidates: Vec3[] = [
    [0, 0, 1],
    [1, 0, 0],
    [0, 1, 0],
  ];
  let ref = candidates[0];
  let bestAbs = Math.abs(dot3(d, ref));
  for (const c of candidates) {
    const ab = Math.abs(dot3(d, c));
    if (ab < bestAbs) {
      bestAbs = ab;
      ref = c;
    }
  }
  // If Y-axis is nearly horizontal Z/X preference: for vertical Y axis, normal Z (FRONT cut)
  if (Math.abs(d[1]) > 0.995) ref = [0, 0, 1];
  else if (Math.abs(d[2]) > 0.995) ref = [1, 0, 0];
  else if (Math.abs(d[0]) > 0.995) ref = [0, 0, 1];

  const proj = sub3(ref, mul3(d, dot3(ref, d)));
  return safeUnit(proj, [0, 0, 1]);
}

function buildOrthonormalBasisFromAxisAndNormal(
  axisDir: Vec3,
  normal: Vec3
): { localU: Vec3; localV: Vec3; planeNormal: Vec3 } {
  const n = safeUnit(normal);
  const vRaw = sub3(axisDir, mul3(n, dot3(axisDir, n)));
  const localV = safeUnit(vRaw, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
  const localU = safeUnit(cross3(localV, n), [1, 0, 0]);
  const planeNormal = safeUnit(cross3(localU, localV), n);
  return { localU, localV, planeNormal };
}

/**
 * Case A: Builds a cutting plane containing axis `a` rotated by `angleDeg` around it
 * using Rodrigues' rotation formula: n(θ) = n0 cosθ + (d × n0) sinθ.
 */
export function buildPlaneFromAxisAndAngle(params: {
  id?: string;
  label?: string;
  axis: Pick<ReferenceAxis3D, 'id' | 'origin' | 'direction'>;
  angleDeg: number;
  retainedSide?: 'POSITIVE' | 'NEGATIVE';
  hatchAngleDeg?: number;
  hatchSpacingMm?: number;
  showCuttingTrace?: boolean;
  showArrows?: boolean;
}): ParametricSectionDefinition {
  const {
    id = 'SEC_AA',
    label = 'A-A',
    axis,
    angleDeg,
    retainedSide = 'POSITIVE',
    hatchAngleDeg = 45,
    hatchSpacingMm = 2.5,
    showCuttingTrace = true,
    showArrows = true,
  } = params;

  const d = safeUnit(axis.direction);
  const n0 = computeDeterministicInitialNormal(d);
  const theta = (angleDeg * Math.PI) / 180;
  const dCrossN0 = cross3(d, n0);
  const nRaw: Vec3 = add3(mul3(n0, Math.cos(theta)), mul3(dCrossN0, Math.sin(theta)));
  const { localU, localV, planeNormal } = buildOrthonormalBasisFromAxisAndNormal(d, nRaw);
  const observationDirection = retainedSide === 'POSITIVE' ? planeNormal : negate3(planeNormal);

  return {
    id,
    label,
    mode: 'AXIS_ANGLE',
    firstAxisId: axis.id,
    angleDeg: Number((((angleDeg % 360) + 360) % 360).toFixed(2)),
    planeOrigin: [...axis.origin] as Vec3,
    planeNormal,
    localU,
    localV,
    retainedSide,
    observationDirection,
    showCuttingTrace,
    showArrows,
    hatchAngleDeg,
    hatchSpacingMm,
    valid: true,
    validationMessage: 'Piano passante per l’asse selezionato. Ruota l’angolo oppure scegli un secondo asse.',
  };
}

/**
 * Case B: Builds the unique plane containing two parallel distinct axes.
 */
export function buildPlaneFromParallelAxes(params: {
  id?: string;
  label?: string;
  firstAxis: Pick<ReferenceAxis3D, 'id' | 'origin' | 'direction'>;
  secondAxis: Pick<ReferenceAxis3D, 'id' | 'origin' | 'direction'>;
  retainedSide?: 'POSITIVE' | 'NEGATIVE';
  hatchAngleDeg?: number;
  hatchSpacingMm?: number;
  epsTheta?: number;
  epsL?: number;
}): ParametricSectionDefinition {
  const rel = classifyAxisRelationship(
    params.firstAxis,
    params.secondAxis,
    params.epsTheta,
    params.epsL
  );
  if (rel.kind !== 'PARALLEL_DISTINCT') {
    throw new Error(rel.message);
  }
  const d1 = safeUnit(params.firstAxis.direction);
  const v = sub3(params.secondAxis.origin, params.firstAxis.origin);
  const nRaw = safeUnit(cross3(d1, v));
  const { localU, localV, planeNormal } = buildOrthonormalBasisFromAxisAndNormal(d1, nRaw);
  const n0 = computeDeterministicInitialNormal(d1);
  const angleRad = Math.atan2(dot3(cross3(n0, planeNormal), d1), dot3(n0, planeNormal));
  const angleDeg = Number((((angleRad * 180) / Math.PI + 360) % 360).toFixed(2));
  const retainedSide = params.retainedSide ?? 'POSITIVE';
  const observationDirection = retainedSide === 'POSITIVE' ? planeNormal : negate3(planeNormal);

  return {
    id: params.id ?? 'SEC_AA',
    label: params.label ?? 'A-A',
    mode: 'TWO_PARALLEL_AXES',
    firstAxisId: params.firstAxis.id,
    secondAxisId: params.secondAxis.id,
    angleDeg,
    planeOrigin: [...params.firstAxis.origin] as Vec3,
    planeNormal,
    localU,
    localV,
    retainedSide,
    observationDirection,
    showCuttingTrace: true,
    showArrows: true,
    hatchAngleDeg: params.hatchAngleDeg ?? 45,
    hatchSpacingMm: params.hatchSpacingMm ?? 2.5,
    valid: true,
    validationMessage: 'Piano definito univocamente da due assi paralleli distinti.',
  };
}

/**
 * Case C: Builds the unique plane containing two intersecting coplanar axes.
 */
export function buildPlaneFromIntersectingAxes(params: {
  id?: string;
  label?: string;
  firstAxis: Pick<ReferenceAxis3D, 'id' | 'origin' | 'direction'>;
  secondAxis: Pick<ReferenceAxis3D, 'id' | 'origin' | 'direction'>;
  retainedSide?: 'POSITIVE' | 'NEGATIVE';
  hatchAngleDeg?: number;
  hatchSpacingMm?: number;
  epsTheta?: number;
  epsL?: number;
}): ParametricSectionDefinition {
  const rel = classifyAxisRelationship(
    params.firstAxis,
    params.secondAxis,
    params.epsTheta,
    params.epsL
  );
  if (rel.kind !== 'INTERSECTING' || !rel.intersectionPoint) {
    throw new Error(rel.message);
  }
  const d1 = safeUnit(params.firstAxis.direction);
  const d2 = safeUnit(params.secondAxis.direction);
  const nRaw = safeUnit(cross3(d1, d2));
  const { localU, localV, planeNormal } = buildOrthonormalBasisFromAxisAndNormal(d1, nRaw);
  const n0 = computeDeterministicInitialNormal(d1);
  const angleRad = Math.atan2(dot3(cross3(n0, planeNormal), d1), dot3(n0, planeNormal));
  const angleDeg = Number((((angleRad * 180) / Math.PI + 360) % 360).toFixed(2));
  const retainedSide = params.retainedSide ?? 'POSITIVE';
  const observationDirection = retainedSide === 'POSITIVE' ? planeNormal : negate3(planeNormal);

  return {
    id: params.id ?? 'SEC_AA',
    label: params.label ?? 'A-A',
    mode: 'TWO_INTERSECTING_AXES',
    firstAxisId: params.firstAxis.id,
    secondAxisId: params.secondAxis.id,
    angleDeg,
    planeOrigin: rel.intersectionPoint,
    planeNormal,
    localU,
    localV,
    retainedSide,
    observationDirection,
    showCuttingTrace: true,
    showArrows: true,
    hatchAngleDeg: params.hatchAngleDeg ?? 45,
    hatchSpacingMm: params.hatchSpacingMm ?? 2.5,
    valid: true,
    validationMessage: 'Piano definito univocamente da due assi incidenti.',
  };
}

/**
 * Verifies numerically that a plane satisfies:
 *   |n · (P - P_plane)| <= epsL,  |n · d| <= epsTheta,  |||n|| - 1| <= epsN
 */
export function validatePlaneContainsAxis(
  planeOrigin: Vec3,
  planeNormal: Vec3,
  axis: Pick<ReferenceAxis3D, 'origin' | 'direction'>,
  epsL = 0.05,
  epsTheta = 1e-3,
  epsN = 1e-5
): {
  valid: boolean;
  pointResidualMm: number;
  parallelResidual: number;
  normalLengthError: number;
} {
  const nLen = norm3(planeNormal);
  const n = safeUnit(planeNormal);
  const d = safeUnit(axis.direction);
  const pointResidualMm = Math.abs(dot3(n, sub3(axis.origin, planeOrigin)));
  const parallelResidual = Math.abs(dot3(n, d));
  const normalLengthError = Math.abs(nLen - 1);
  return {
    valid:
      pointResidualMm <= epsL &&
      parallelResidual <= epsTheta &&
      normalLengthError <= epsN,
    pointResidualMm,
    parallelResidual,
    normalLengthError,
  };
}

/**
 * Projects all 8 bounding-box vertices onto the plane local frame (localU, localV)
 * and returns a centered rectangle extended by marginRatio (default 18%) on each side.
 */
export function computeSectionPlaneBounds(
  bounds: Bounds6,
  planeOrigin: Vec3,
  localU: Vec3,
  localV: Vec3,
  marginRatio = 0.18
): {
  center3D: Vec3;
  width: number;
  height: number;
  minU: number;
  maxU: number;
  minV: number;
  maxV: number;
} {
  const u = safeUnit(localU, [1, 0, 0]);
  const v = safeUnit(localV, [0, 1, 0]);
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (const x of [bounds[0], bounds[3]]) {
    for (const y of [bounds[1], bounds[4]]) {
      for (const z of [bounds[2], bounds[5]]) {
        const rel = sub3([x, y, z], planeOrigin);
        const cu = dot3(rel, u);
        const cv = dot3(rel, v);
        if (cu < minU) minU = cu;
        if (cu > maxU) maxU = cu;
        if (cv < minV) minV = cv;
        if (cv > maxV) maxV = cv;
      }
    }
  }
  const spanU = Math.max(8, maxU - minU);
  const spanV = Math.max(8, maxV - minV);
  const padU = Math.max(4, spanU * marginRatio);
  const padV = Math.max(4, spanV * marginRatio);
  const eMinU = minU - padU;
  const eMaxU = maxU + padU;
  const eMinV = minV - padV;
  const eMaxV = maxV + padV;
  const midU = (eMinU + eMaxU) * 0.5;
  const midV = (eMinV + eMaxV) * 0.5;
  const center3D = add3(planeOrigin, add3(mul3(u, midU), mul3(v, midV)));
  return {
    center3D,
    width: eMaxU - eMinU,
    height: eMaxV - eMinV,
    minU: eMinU,
    maxU: eMaxU,
    minV: eMinV,
    maxV: eMaxV,
  };
}

/**
 * Checks whether the cutting plane actually intersects the model's bounding box,
 * is strictly tangent, or lies completely outside.
 */
export function validatePlaneIntersectsBounds(
  bounds: Bounds6,
  planeOrigin: Vec3,
  planeNormal: Vec3,
  tangentTolMm = 0.05
): 'INTERSECTS' | 'TANGENT' | 'OUTSIDE' {
  const n = safeUnit(planeNormal);
  let minD = Infinity;
  let maxD = -Infinity;
  for (const x of [bounds[0], bounds[3]]) {
    for (const y of [bounds[1], bounds[4]]) {
      for (const z of [bounds[2], bounds[5]]) {
        const d = dot3(sub3([x, y, z], planeOrigin), n);
        if (d < minD) minD = d;
        if (d > maxD) maxD = d;
      }
    }
  }
  if (minD > tangentTolMm || maxD < -tangentTolMm) return 'OUTSIDE';
  if (Math.abs(minD) <= tangentTolMm || Math.abs(maxD) <= tangentTolMm) return 'TANGENT';
  return 'INTERSECTS';
}

/**
 * Converts a ParametricSectionDefinition (in TEACHING_FRAME) into a ViewFrame
 * whose view_direction points along observationDirection (into the kept half-space).
 */
export function parametricSectionToViewFrame(
  def: ParametricSectionDefinition,
  teachingOrigin: Vec3 = [0, 0, 0]
): ViewFrame {
  void teachingOrigin;
  const obs = safeUnit(def.observationDirection);
  const rotDeg = def.viewRotation2DDeg ?? 0;
  let right = safeUnit(sub3(def.localU, mul3(obs, dot3(def.localU, obs))), [1, 0, 0]);
  let up = safeUnit(cross3(obs, right), [0, 1, 0]);
  // Ensure right-handed viewing frame matching canonicalViewFrame (right × up = -view_direction)
  if (dot3(cross3(right, up), obs) > 0) {
    right = negate3(right);
    up = safeUnit(cross3(obs, right), [0, 1, 0]);
  }
  if (rotDeg !== 0) {
    const rad = (rotDeg * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const nr: Vec3 = add3(mul3(right, c), mul3(up, s));
    const nu: Vec3 = add3(mul3(right, -s), mul3(up, c));
    right = safeUnit(nr);
    up = safeUnit(nu);
  }
  return {
    origin: [...def.planeOrigin] as Vec3,
    right,
    up,
    view_direction: obs,
  };
}

/**
 * Finds all canonical views where the cutting plane appears edge-on (|n · dv| <= epsTheta)
 * and computes the geometric cutting trace on the chosen parent view.
 */
export function computeSectionTrace(params: {
  views: WireView[];
  planeOriginWorld: Vec3;
  planeNormalWorld: Vec3;
  observationDirectionWorld: Vec3;
  label: string;
  preferredParentView?: ViewKind;
  epsTheta?: number;
}): {
  compatibleViews: ViewKind[];
  parentView: ViewKind | null;
  points: [Vec2, Vec2] | null;
  direction: Vec2 | null;
} {
  const {
    views,
    planeOriginWorld,
    planeNormalWorld,
    observationDirectionWorld,
    preferredParentView,
    epsTheta = 0.03,
  } = params;
  const n = normalize3(planeNormalWorld, 'planeNormal');
  const order: ViewKind[] = ['FRONT', 'TOP', 'LEFT', 'RIGHT', 'BOTTOM', 'REAR'];
  const compatible: ViewKind[] = [];

  for (const name of order) {
    const v = views.find((vw) => vw.name === name);
    if (!v) continue;
    const vd = normalize3(v.frame.view_direction, `${name}.vd`);
    if (Math.abs(dot3(n, vd)) <= epsTheta) compatible.push(name);
  }
  if (compatible.length === 0) {
    return { compatibleViews: [], parentView: null, points: null, direction: null };
  }
  const chosen =
    preferredParentView && compatible.includes(preferredParentView)
      ? preferredParentView
      : compatible[0];
  const target = views.find((v) => v.name === chosen)!;
  const tf = target.frame;
  const aRaw = dot3(n, tf.right);
  const bRaw = dot3(n, tf.up);
  const len = Math.hypot(aRaw, bRaw);
  if (len <= 1e-8) {
    return { compatibleViews: compatible, parentView: chosen, points: null, direction: null };
  }
  const a = aRaw / len;
  const b = bRaw / len;
  const depth = dot3(sub3(planeOriginWorld, tf.origin), n) / len;
  const lineDir: Vec2 = [-b, a];
  const pts = target.curves.flatMap((c) => c.points);
  if (pts.length === 0) {
    return { compatibleViews: compatible, parentView: chosen, points: null, direction: null };
  }
  const along = pts.map((p) => p[0] * lineDir[0] + p[1] * lineDir[1]);
  const lo = Math.min(...along) - 6;
  const hi = Math.max(...along) + 6;
  const p0: Vec2 = [a * depth + lineDir[0] * lo, b * depth + lineDir[1] * lo];
  const p1: Vec2 = [a * depth + lineDir[0] * hi, b * depth + lineDir[1] * hi];

  const obs = normalize3(observationDirectionWorld, 'observationDirection');
  const ox = dot3(obs, tf.right);
  const oy = dot3(obs, tf.up);
  const oLen = Math.hypot(ox, oy) || 1;

  return {
    compatibleViews: compatible,
    parentView: chosen,
    points: [p0, p1],
    direction: [ox / oLen, oy / oLen],
  };
}
