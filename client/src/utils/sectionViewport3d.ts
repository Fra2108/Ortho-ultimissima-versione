import * as THREE from 'three';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import type {
  Bounds6,
  ConcurrentSectionDefinitionV2,
  MeshData,
  ParametricSectionDefinition,
  ReferenceAxis3D,
  UnfoldingAnimState,
  Vec3,
} from '../types';
import {
  add3,
  computeHalfPlaneBounds,
  computeMeshPlaneTraceSegments,
  computeSectionPlaneBounds,
  cross3,
  dot3,
  modelSpanMm,
  negate3,
  norm3,
  rotateVecAroundAxis,
  scale3,
  sub3,
} from './sectionMath';

export interface AxisStyleSpec {
  color: number;
  linewidth: number;
  opacityFront: number;
  opacityBack: number;
  renderOrder: number;
}

export function resolveAxisVisualStyle(
  axis: ReferenceAxis3D,
  state: {
    selectedFirstId?: string | null;
    selectedSecondId?: string | null;
    selectedThirdId?: string | null;
    hoveredId?: string | null;
    incompatibleId?: string | null;
    sectionTab?: 'single' | 'concurrent';
  }
): AxisStyleSpec {
  if (state.incompatibleId && axis.id === state.incompatibleId) {
    return { color: 0xdc2626, linewidth: 2.2, opacityFront: 1, opacityBack: 0.45, renderOrder: 36 };
  }
  if (state.selectedFirstId && axis.id === state.selectedFirstId) {
    return { color: 0x2563eb, linewidth: 2.6, opacityFront: 1, opacityBack: 0.48, renderOrder: 35 };
  }
  if (state.selectedSecondId && axis.id === state.selectedSecondId) {
    return { color: 0x16a34a, linewidth: 2.5, opacityFront: 1, opacityBack: 0.48, renderOrder: 34 };
  }
  if (state.selectedThirdId && axis.id === state.selectedThirdId) {
    return { color: 0xf97316, linewidth: 2.5, opacityFront: 1, opacityBack: 0.48, renderOrder: 34 };
  }
  if (state.hoveredId && axis.id === state.hoveredId) {
    return { color: 0x0ea5e9, linewidth: 2.1, opacityFront: 1, opacityBack: 0.45, renderOrder: 33 };
  }
  if (axis.priority === 'AUXILIARY') {
    return { color: 0x94a3b8, linewidth: 0.85, opacityFront: 0.72, opacityBack: 0.22, renderOrder: 28 };
  }
  return { color: 0x64748b, linewidth: 1.05, opacityFront: 0.9, opacityBack: 0.3, renderOrder: 30 };
}

/**
 * Generates dash-dot-dash-dot center line segments between p0 and p1 in 3D space.
 * Pure Float32Array so it works identically on hardware WebGL and SwiftShader.
 */
export function buildDashDotSegments3D(
  p0: Vec3,
  p1: Vec3,
  diag: number
): Float32Array {
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const dz = p1[2] - p0[2];
  const total = Math.hypot(dx, dy, dz);
  if (total < 1e-4) return new Float32Array(0);
  const ux = dx / total;
  const uy = dy / total;
  const uz = dz / total;

  const dashLen = Math.max(2.2, Math.min(12, diag * 0.055));
  const gapLen = dashLen * 0.28;
  const dotLen = Math.max(0.45, dashLen * 0.14);

  const pattern: Array<[number, boolean]> = [
    [dashLen, true],
    [gapLen, false],
    [dotLen, true],
    [gapLen, false],
  ];

  const out: number[] = [];
  let cursor = 0;
  let patIdx = 0;
  let guard = 0;
  while (cursor < total - 1e-4 && guard < 400) {
    guard++;
    const [step, draw] = pattern[patIdx % pattern.length];
    const next = Math.min(total, cursor + step);
    if (draw && next - cursor > 1e-4) {
      out.push(
        p0[0] + ux * cursor,
        p0[1] + uy * cursor,
        p0[2] + uz * cursor,
        p0[0] + ux * next,
        p0[1] + uy * next,
        p0[2] + uz * next
      );
    }
    cursor = next;
    patIdx++;
  }
  return new Float32Array(out);
}

export function buildTwoPassAxisGroup(
  axes: ReferenceAxis3D[],
  bounds: Bounds6,
  viewportSize: THREE.Vector2,
  styleState: {
    selectedFirstId?: string | null;
    selectedSecondId?: string | null;
    selectedThirdId?: string | null;
    hoveredId?: string | null;
    incompatibleId?: string | null;
    sectionTab?: 'single' | 'concurrent';
  },
  lineMaterialsOut: LineMaterial[]
): THREE.Group {
  const group = new THREE.Group();
  const diag = modelSpanMm(bounds);

  for (const axis of axes) {
    const spec = resolveAxisVisualStyle(axis, styleState);
    const positions = buildDashDotSegments3D(axis.displayStart, axis.displayEnd, diag);
    if (positions.length < 6) continue;

    // Pass 1: normal depthTest (visible portions in front of geometry)
    const geoFront = new LineSegmentsGeometry();
    geoFront.setPositions(positions);
    const matFront = new LineMaterial({
      color: spec.color,
      linewidth: spec.linewidth,
      worldUnits: false,
      transparent: spec.opacityFront < 0.999,
      opacity: spec.opacityFront,
      resolution: viewportSize.clone(),
      depthTest: true,
      depthWrite: false,
    });
    const segFront = new LineSegments2(geoFront, matFront);
    segFront.computeLineDistances();
    segFront.renderOrder = spec.renderOrder + 1;
    group.add(segFront);
    lineMaterialsOut.push(matFront);

    // Pass 2: attenuated depthTest:false so internal hole axes remain selectable through solid
    const geoBack = new LineSegmentsGeometry();
    geoBack.setPositions(positions);
    const matBack = new LineMaterial({
      color: spec.color,
      linewidth: Math.max(0.75, spec.linewidth * 0.85),
      worldUnits: false,
      transparent: true,
      opacity: spec.opacityBack,
      resolution: viewportSize.clone(),
      depthTest: false,
      depthWrite: false,
    });
    const segBack = new LineSegments2(geoBack, matBack);
    segBack.computeLineDistances();
    segBack.renderOrder = spec.renderOrder;
    group.add(segBack);
    lineMaterialsOut.push(matBack);
  }

  return group;
}

const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();

/**
 * Constant screen-space pixel distance picking (6–10px tolerance independent of zoom).
 * Returns all selectable axes within `tolerancePx` sorted by closest distance.
 */
export function pickReferenceAxesScreenSpace(
  axes: ReferenceAxis3D[],
  clientX: number,
  clientY: number,
  rect: DOMRect,
  camera: THREE.Camera,
  tolerancePx = 9
): Array<{ axis: ReferenceAxis3D; distPx: number }> {
  const px = clientX - rect.left;
  const py = clientY - rect.top;
  const w = Math.max(1, rect.width);
  const h = Math.max(1, rect.height);
  const hits: Array<{ axis: ReferenceAxis3D; distPx: number }> = [];

  for (const axis of axes) {
    if (!axis.selectable) continue;
    _pA.set(axis.displayStart[0], axis.displayStart[1], axis.displayStart[2]).project(camera);
    _pB.set(axis.displayEnd[0], axis.displayEnd[1], axis.displayEnd[2]).project(camera);
    // Reject only if both ends strictly behind near plane
    if (_pA.z > 1.05 && _pB.z > 1.05) continue;

    const ax = (_pA.x * 0.5 + 0.5) * w;
    const ay = (-_pA.y * 0.5 + 0.5) * h;
    const bx = (_pB.x * 0.5 + 0.5) * w;
    const by = (-_pB.y * 0.5 + 0.5) * h;

    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    let distPx: number;
    if (lenSq < 1e-3) {
      distPx = Math.hypot(px - ax, py - ay);
    } else {
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
      distPx = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    }

    if (distPx <= tolerancePx) {
      hits.push({ axis, distPx });
    }
  }

  hits.sort((a, b) => {
    const diff = a.distPx - b.distPx;
    if (Math.abs(diff) > 1.5) return diff;
    const prio = (p: ReferenceAxis3D['priority']) => (p === 'PRIMARY' ? 0 : p === 'FUNCTIONAL' ? 1 : 2);
    return prio(a.axis.priority) - prio(b.axis.priority);
  });
  return hits;
}

export interface PlaneRotatorHandleMeta {
  axisOrigin: Vec3;
  axisDirection: Vec3;
  refNormal0: Vec3;
  radius: number;
  knobMesh: THREE.Mesh;
}

/**
 * Builds the translucent sky-blue single section plane (`#38BDF8`), `#0284C7` border,
 * `#F97316` exact mesh intersection trace, `#2563EB` perpendicular observation arrow,
 * and optional 3D circular rotator manipulator (when `mode === 'AXIS_ANGLE'`).
 */
export function buildSingleSectionOverlay(opts: {
  def: ParametricSectionDefinition;
  mesh: MeshData | null;
  bounds: Bounds6;
  viewportSize: THREE.Vector2;
  showPlane: boolean;
  showTrace: boolean;
  showArrow: boolean;
  isPreview?: boolean;
  enableRotator?: boolean;
  rotatorAxis?: ReferenceAxis3D | null;
  lineMaterialsOut: LineMaterial[];
}): { group: THREE.Group; rotatorHandle: PlaneRotatorHandleMeta | null } {
  const group = new THREE.Group();
  const { def, mesh, bounds, viewportSize } = opts;
  const diag = modelSpanMm(bounds);
  const padBounds = computeSectionPlaneBounds(def.planeOrigin, def.localU, def.localV, bounds, 0.18);

  const uVec = new THREE.Vector3(...def.localU).normalize();
  const vVec = new THREE.Vector3(...def.localV).normalize();
  const nVec = new THREE.Vector3(...def.planeNormal).normalize();

  const centerU = (padBounds.uMin + padBounds.uMax) * 0.5;
  const centerV = (padBounds.vMin + padBounds.vMax) * 0.5;
  const planeCenter = new THREE.Vector3(...def.planeOrigin)
    .addScaledVector(uVec, centerU)
    .addScaledVector(vVec, centerV);

  const basisMat = new THREE.Matrix4().makeBasis(uVec, vVec, nVec);
  const quat = new THREE.Quaternion().setFromRotationMatrix(basisMat);

  if (opts.showPlane) {
    const planeGeo = new THREE.PlaneGeometry(padBounds.width, padBounds.height);
    const planeMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: opts.isPreview ? 0.14 : 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const planeMesh = new THREE.Mesh(planeGeo, planeMat);
    planeMesh.quaternion.copy(quat);
    planeMesh.position.copy(planeCenter);
    planeMesh.renderOrder = 15;
    group.add(planeMesh);

    const borderGeo = new THREE.EdgesGeometry(planeGeo);
    const borderMat = new THREE.LineBasicMaterial({
      color: 0x0284c7,
      transparent: true,
      opacity: opts.isPreview ? 0.65 : 0.95,
    });
    const borderLine = new THREE.LineSegments(borderGeo, borderMat);
    borderLine.quaternion.copy(quat);
    borderLine.position.copy(planeCenter);
    borderLine.renderOrder = 16;
    group.add(borderLine);
  }

  // Exact orange intersection trace segments on the mesh
  if (opts.showTrace && mesh) {
    const tracePos = computeMeshPlaneTraceSegments(mesh, def.planeOrigin, def.planeNormal);
    if (tracePos.length >= 6) {
      const geo = new LineSegmentsGeometry();
      geo.setPositions(tracePos);
      const mat = new LineMaterial({
        color: 0xf97316,
        linewidth: opts.isPreview ? 1.8 : 2.6,
        worldUnits: false,
        transparent: Boolean(opts.isPreview),
        opacity: opts.isPreview ? 0.72 : 1,
        resolution: viewportSize.clone(),
        depthTest: false,
        depthWrite: false,
      });
      const segs = new LineSegments2(geo, mat);
      segs.computeLineDistances();
      segs.renderOrder = 32;
      group.add(segs);
      opts.lineMaterialsOut.push(mat);
    }
  }

  // Perpendicular observation arrow (#2563EB)
  if (opts.showArrow && !opts.isPreview) {
    const obsDir = new THREE.Vector3(...def.observationDirection).normalize();
    const arrowLen = Math.max(12, diag * 0.22);
    const start = planeCenter
      .clone()
      .addScaledVector(vVec, padBounds.height * 0.28)
      .addScaledVector(obsDir, -arrowLen * 1.12);
    const arrow = new THREE.ArrowHelper(
      obsDir,
      start,
      arrowLen,
      0x2563eb,
      arrowLen * 0.28,
      arrowLen * 0.16
    );
    arrow.renderOrder = 34;
    group.add(arrow);
  }

  // Optional 3D circular rotator manipulator around the selected axis
  let rotatorHandle: PlaneRotatorHandleMeta | null = null;
  if (opts.enableRotator && !opts.isPreview && def.mode === 'AXIS_ANGLE' && opts.rotatorAxis) {
    const k = norm3(opts.rotatorAxis.direction);
    const origin = opts.rotatorAxis.origin;
    const radius = Math.max(14, diag * 0.28);

    // Base perpendicular vector n0 (angle = 0°)
    const refAngleRad = ((def.angleDeg ?? 0) * Math.PI) / 180;
    const n0 = norm3(rotateVecAroundAxis(def.planeNormal, k, -refAngleRad));
    const uCircle = n0;
    const vCircle = norm3(cross3(k, uCircle));

    const ringPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const dir = add3(scale3(uCircle, Math.cos(a)), scale3(vCircle, Math.sin(a)));
      const p = add3(origin, scale3(dir, radius));
      ringPts.push(new THREE.Vector3(p[0], p[1], p[2]));
    }
    const ringGeo = new THREE.BufferGeometry().setFromPoints(ringPts);
    const ringMat = new THREE.LineBasicMaterial({
      color: 0x0284c7,
      transparent: true,
      opacity: 0.55,
      depthTest: false,
    });
    const ringLine = new THREE.Line(ringGeo, ringMat);
    ringLine.renderOrder = 37;
    group.add(ringLine);

    // 15° tick marks
    const tickVerts: number[] = [];
    for (let deg = 0; deg < 360; deg += 15) {
      const a = (deg * Math.PI) / 180;
      const isMajor = deg % 45 === 0;
      const dir = add3(scale3(uCircle, Math.cos(a)), scale3(vCircle, Math.sin(a)));
      const pIn = add3(origin, scale3(dir, radius * (isMajor ? 0.89 : 0.94)));
      const pOut = add3(origin, scale3(dir, radius * (isMajor ? 1.07 : 1.03)));
      tickVerts.push(pIn[0], pIn[1], pIn[2], pOut[0], pOut[1], pOut[2]);
    }
    const tickGeo = new THREE.BufferGeometry();
    tickGeo.setAttribute('position', new THREE.Float32BufferAttribute(tickVerts, 3));
    const tickLine = new THREE.LineSegments(
      tickGeo,
      new THREE.LineBasicMaterial({ color: 0x0369a1, transparent: true, opacity: 0.72, depthTest: false })
    );
    tickLine.renderOrder = 37;
    group.add(tickLine);

    // Draggable knob at current angle
    const knobDir = add3(scale3(uCircle, Math.cos(refAngleRad)), scale3(vCircle, Math.sin(refAngleRad)));
    const knobPos = add3(origin, scale3(knobDir, radius));
    const knobGeo = new THREE.SphereGeometry(Math.max(1.8, diag * 0.025), 16, 16);
    const knobMat = new THREE.MeshBasicMaterial({
      color: 0x0284c7,
      transparent: true,
      opacity: 0.96,
      depthTest: false,
    });
    const knobMesh = new THREE.Mesh(knobGeo, knobMat);
    knobMesh.position.set(knobPos[0], knobPos[1], knobPos[2]);
    knobMesh.renderOrder = 40;
    group.add(knobMesh);

    const haloGeo = new THREE.RingGeometry(Math.max(2.6, diag * 0.036), Math.max(3.3, diag * 0.044), 24);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthTest: false,
    });
    const halo = new THREE.Mesh(haloGeo, haloMat);
    knobMesh.add(halo);

    rotatorHandle = {
      axisOrigin: origin,
      axisDirection: k,
      refNormal0: n0,
      radius,
      knobMesh,
    };
  }

  return { group, rotatorHandle };
}

/**
 * Builds TWO TRUE RADIAL HALF-PLANES Σ1 (sky-blue) and Σ2 (orange) meeting ONLY along
 * the common concurrence axis `r0` (never crossing full rectangles!).
 * Supports the 8-phase didactic unfolding animation via `unfoldingAnim`.
 */
export function buildConcurrentHalfPlanesOverlay(opts: {
  def: ConcurrentSectionDefinitionV2;
  mesh: MeshData | null;
  bounds: Bounds6;
  viewportSize: THREE.Vector2;
  showPlanes: boolean;
  showTrace: boolean;
  showArrows: boolean;
  unfoldingAnim?: UnfoldingAnimState | null;
  lineMaterialsOut: LineMaterial[];
}): THREE.Group {
  const group = new THREE.Group();
  const { def, mesh, bounds, viewportSize, unfoldingAnim } = opts;
  const diag = modelSpanMm(bounds);
  const k = norm3(def.axisDirection);
  const origin = def.axisOrigin;

  const hp1 = def.firstPlane;
  const hp2 = def.secondPlane;
  const ext1 = computeHalfPlaneBounds(origin, hp1.radialDirection, k, bounds, 0.16);
  const ext2 = computeHalfPlaneBounds(origin, hp2.radialDirection, k, bounds, 0.16);
  const sMax = Math.max(ext1.sMax, ext2.sMax);
  const tMin = Math.min(ext1.tMin, ext2.tMin);
  const tMax = Math.max(ext1.tMax, ext2.tMax);
  const tHeight = Math.max(10, tMax - tMin);
  const tCenter = (tMin + tMax) * 0.5;

  const isPhase = unfoldingAnim?.active ? unfoldingAnim.phase : 0;
  const mobileAngleDeg = unfoldingAnim?.active ? unfoldingAnim.currentUnfoldDeg : 0;
  const mobileRotRad = (mobileAngleDeg * Math.PI) / 180;

  const buildOneHalfPlane = (
    radial: Vec3,
    normal: Vec3,
    obsDir: Vec3,
    colorHex: number,
    borderHex: number,
    isMobile: boolean
  ) => {
    const sub = new THREE.Group();
    const u = norm3(radial);
    const v = k;
    const n = norm3(cross3(u, v));

    if (opts.showPlanes && (isPhase === 0 || isPhase >= 2)) {
      const geo = new THREE.PlaneGeometry(sMax, tHeight);
      // Shift so left edge lies exactly on s = 0 (common concurrence axis r0)
      geo.translate(sMax * 0.5, 0, 0);
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: isPhase === 4 ? 0.34 : isPhase >= 7 ? 0.18 : 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const planeMesh = new THREE.Mesh(geo, mat);
      const basis = new THREE.Matrix4().makeBasis(
        new THREE.Vector3(...u),
        new THREE.Vector3(...v),
        new THREE.Vector3(...n)
      );
      planeMesh.quaternion.setFromRotationMatrix(basis);
      const pos = add3(origin, scale3(v, tCenter));
      planeMesh.position.set(pos[0], pos[1], pos[2]);
      planeMesh.renderOrder = 16;
      sub.add(planeMesh);

      const borderGeo = new THREE.EdgesGeometry(geo);
      const borderMat = new THREE.LineBasicMaterial({
        color: borderHex,
        transparent: true,
        opacity: 0.95,
      });
      const borderLine = new THREE.LineSegments(borderGeo, borderMat);
      borderLine.quaternion.copy(planeMesh.quaternion);
      borderLine.position.copy(planeMesh.position);
      borderLine.renderOrder = 17;
      sub.add(borderLine);
    }

    // Half-plane intersection trace on the solid mesh
    if (opts.showTrace && mesh && (isPhase === 0 || isPhase >= 3)) {
      const tracePos = computeMeshPlaneTraceSegments(mesh, origin, normal, u);
      if (tracePos.length >= 6) {
        const geo = new LineSegmentsGeometry();
        geo.setPositions(tracePos);
        const mat = new LineMaterial({
          color: colorHex === 0x38bdf8 ? 0x0284c7 : 0xea580c,
          linewidth: isPhase === 4 ? 3.0 : 2.3,
          worldUnits: false,
          resolution: viewportSize.clone(),
          depthTest: false,
          depthWrite: false,
        });
        const segs = new LineSegments2(geo, mat);
        segs.computeLineDistances();
        segs.renderOrder = 32;
        sub.add(segs);
        opts.lineMaterialsOut.push(mat);
      }
    }

    // Perpendicular observation arrow
    if (opts.showArrows && (isPhase === 0 || isPhase === 2 || isPhase === 7)) {
      const arrowLen = Math.max(11, diag * 0.2);
      const anchor = add3(
        add3(origin, scale3(u, sMax * 0.62)),
        scale3(v, tCenter + tHeight * 0.28)
      );
      const obsN = norm3(obsDir);
      const arrowStart = add3(anchor, scale3(obsN, -arrowLen * 1.1));
      const arrow = new THREE.ArrowHelper(
        new THREE.Vector3(...obsN),
        new THREE.Vector3(...arrowStart),
        arrowLen,
        borderHex,
        arrowLen * 0.28,
        arrowLen * 0.16
      );
      arrow.renderOrder = 35;
      sub.add(arrow);
    }

    // Rigid unfolding rotation around common concurrence axis (origin, k)
    if (isMobile && Math.abs(mobileRotRad) > 1e-4) {
      const rotPivot = new THREE.Group();
      const pivotPt = new THREE.Vector3(origin[0], origin[1], origin[2]);
      rotPivot.position.copy(pivotPt);
      const q = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(k[0], k[1], k[2]),
        mobileRotRad
      );
      rotPivot.quaternion.copy(q);
      sub.position.copy(pivotPt).negate();
      rotPivot.add(sub);
      return rotPivot;
    }

    return sub;
  };

  const resolvedFixedId =
    def.fixedId ?? (def.fixedPlane === 'SECOND' ? 'SECOND' : 'FIRST');
  const firstIsMobile = resolvedFixedId === 'SECOND';
  const secondIsMobile = resolvedFixedId === 'FIRST';

  group.add(
    buildOneHalfPlane(hp1.radialDirection, hp1.normal, hp1.observationDirection, 0x38bdf8, 0x0284c7, firstIsMobile)
  );
  group.add(
    buildOneHalfPlane(hp2.radialDirection, hp2.normal, hp2.observationDirection, 0xf97316, 0xc2410c, secondIsMobile)
  );

  // Bold common concurrence hinge axis r0
  const axisStart = add3(origin, scale3(k, tMin - tHeight * 0.08));
  const axisEnd = add3(origin, scale3(k, tMax + tHeight * 0.08));
  const axisPos = buildDashDotSegments3D(axisStart, axisEnd, diag);
  if (axisPos.length >= 6) {
    const geo = new LineSegmentsGeometry();
    geo.setPositions(axisPos);
    const mat = new LineMaterial({
      color: 0x2563eb,
      linewidth: 2.8,
      worldUnits: false,
      resolution: viewportSize.clone(),
      depthTest: false,
      depthWrite: false,
    });
    const segs = new LineSegments2(geo, mat);
    segs.computeLineDistances();
    segs.renderOrder = 38;
    group.add(segs);
    opts.lineMaterialsOut.push(mat);
  }

  // Included angle arc α between Σ1 and Σ2
  if (opts.showPlanes) {
    const arcR = Math.max(12, sMax * 0.42);
    const u1 = norm3(hp1.radialDirection);
    const u2 = norm3(hp2.radialDirection);
    const perp1 = norm3(cross3(k, u1));
    const arcT = tMax + 2;
    const arcPts: THREE.Vector3[] = [];
    const steps = 32;
    const signCheck = dot3(k, cross3(u1, u2));
    const radCCW = Math.atan2(signCheck, dot3(u1, u2));
    let spanRad = radCCW;
    if (spanRad < 0) spanRad += Math.PI * 2;
    const useMinor = def.removedSector === 'MINOR';
    if (useMinor && spanRad > Math.PI) spanRad -= Math.PI * 2;
    if (!useMinor && spanRad < Math.PI) spanRad -= Math.PI * 2;
    // Rotate mobile end angle slightly when unfolding
    const endSpan = unfoldingAnim?.active
      ? spanRad + (secondIsMobile ? mobileRotRad : -mobileRotRad)
      : spanRad;

    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const a = endSpan * f;
      const dir = add3(scale3(u1, Math.cos(a)), scale3(perp1, Math.sin(a)));
      const p = add3(add3(origin, scale3(k, arcT)), scale3(dir, arcR));
      arcPts.push(new THREE.Vector3(p[0], p[1], p[2]));
    }
    const arcGeo = new THREE.BufferGeometry().setFromPoints(arcPts);
    const arcMat = new THREE.LineBasicMaterial({
      color: 0x0f172a,
      transparent: true,
      opacity: 0.72,
      depthTest: false,
    });
    const arcLine = new THREE.Line(arcGeo, arcMat);
    arcLine.renderOrder = 36;
    group.add(arcLine);

    // Highlight removed sector floor tint subtly so student sees which sector is removed
    const midDir = add3(
      scale3(u1, Math.cos(endSpan * 0.5)),
      scale3(perp1, Math.sin(endSpan * 0.5))
    );
    const midPt = add3(add3(origin, scale3(k, arcT)), scale3(midDir, arcR * 1.05));
    const negObsDot = dot3(negate3(u1), u2);
    void negObsDot; // keep import clean
    const dotGeo = new THREE.SphereGeometry(Math.max(0.7, diag * 0.011), 10, 10);
    const dotMesh = new THREE.Mesh(
      dotGeo,
      new THREE.MeshBasicMaterial({ color: 0xf97316, depthTest: false })
    );
    dotMesh.position.set(midPt[0], midPt[1], midPt[2]);
    dotMesh.renderOrder = 39;
    group.add(dotMesh);
  }

  return group;
}

/**
 * Helper to create a clean translucent ghost material for the removed half of the model.
 */
export function buildGhostRemovedMeshGroup(
  removedMesh: MeshData | null,
  fallbackMesh: MeshData | null,
  clipPlane: THREE.Plane | null
): THREE.Group {
  const group = new THREE.Group();
  const src = removedMesh ?? fallbackMesh;
  if (!src || src.positions.length === 0 || src.indices.length === 0) return group;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(src.positions, 3));
  geo.setIndex(src.indices);
  geo.computeVertexNormals();

  const mat = new THREE.MeshPhongMaterial({
    color: 0x94a3b8,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    side: THREE.DoubleSide,
    clippingPlanes: !removedMesh && clipPlane ? [clipPlane] : [],
  });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = 5;
  group.add(m);
  return group;
}
