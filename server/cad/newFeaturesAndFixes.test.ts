import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildConcurrentPlaneProjection,
  buildCustomProjectionFrame,
  canonicalViewFrame,
  concurrentPlaneToViewFrame,
  customFrameToTeachingFrame,
  DEFAULT_TEACHING_FRAME,
  dot3,
  cross3,
  norm3,
  planeIntersectionLine,
  resolveFrame,
  rotateTeachingFrameAroundAxis,
  teachingFrameFromReferences,
} from './frames.ts';
import {
  buildCertifiedFeatureAxes,
  createObliqueAxis,
  detectSlotCenters2D,
} from './drafting.ts';
import {
  shouldRenderInTechnicalView,
  shouldRenderTangentEdge,
  type TangentEdgeMetadata,
} from './nextgen/tangentPolicy.ts';
import { viewStrokes } from './box.ts';
import { adviseOrientations } from './orientationAdvisor.ts';
import { deriveTolerances } from './tolerances.ts';
import { makeSheet, svgExport, pdfExport } from './export.ts';
import { OcctBackend } from './backend/occtBackend.ts';
import { executeCadJob, shutdownCadBackends } from './facade.ts';
import type { CurveData, Vec2, Vec3, WireView } from './types.ts';
import type { RawMesh } from './stepLoader.ts';

function orthoDet(x: Vec3, y: Vec3, z: Vec3): number {
  return dot3(cross3(x, y), z);
}

// ============================================================
// TESTS 1–4: Oblique arm axis (C_SMALL -> C_BIG exact stop) & horizontal slot axis
// ============================================================
test('T1-T2: Oblique axis extends past C_SMALL by configured extension and stops EXACTLY at C_BIG', () => {
  const cSmall: Vec2 = [10, 12];
  const cBig: Vec2 = [50, 42]; // distance = 50, dir = (0.8, 0.6)
  const ext = 3;
  const seg = createObliqueAxis(cSmall, cBig, ext);
  assert.ok(seg);

  // Start lies before C_SMALL along -D by exactly 3 mm
  assert.ok(Math.abs(seg.start[0] - (10 - 0.8 * 3)) < 1e-9);
  assert.ok(Math.abs(seg.start[1] - (12 - 0.6 * 3)) < 1e-9);
  // End terminates EXACTLY at C_BIG (zero overshoot!)
  assert.equal(seg.end[0], cBig[0]);
  assert.equal(seg.end[1], cBig[1]);
  assert.ok(Math.abs(seg.distanceMm - 50) < 1e-9);

  // Passes through C_SMALL collinearly
  const vx = cSmall[0] - seg.start[0];
  const vy = cSmall[1] - seg.start[1];
  const cross = vx * seg.direction[1] - vy * seg.direction[0];
  assert.ok(Math.abs(cross) < 1e-9);
});

test('T3-T4: Slot recognition finds C_SLOT midpoint and certified axes meet cleanly at C_BIG without arbitrary linking', () => {
  const tol = deriveTolerances('mm', 0.05, 1);
  const cSmall: Vec2 = [10, 10];
  const cBig: Vec2 = [40, 40]; // oblique dir = (sqrt(2)/2, sqrt(2)/2)
  const rSmall = 5;
  const rBig = 12;
  const slotA: Vec2 = [70, 40];
  const slotB: Vec2 = [90, 40];
  const rSlot = 4;

  // Flanking oblique arm walls parallel to D = (1,1)/sqrt(2)
  const u = Math.SQRT1_2;
  const n: Vec2 = [-u, u];
  const armPlusA: Vec2 = [cSmall[0] + n[0] * 7, cSmall[1] + n[1] * 7];
  const armPlusB: Vec2 = [cBig[0] + n[0] * 14, cBig[1] + n[1] * 14];
  const armMinusA: Vec2 = [cSmall[0] - n[0] * 7, cSmall[1] - n[1] * 7];
  const armMinusB: Vec2 = [cBig[0] - n[0] * 14, cBig[1] - n[1] * 14];

  const curves: CurveData[] = [
    // Slot semicircular caps (opposing)
    {
      points: [slotA],
      kind: 'SHARP',
      visibility: 'VISIBLE',
      primitive: { type: 'arc', center: slotA, radius: rSlot, startAngle: Math.PI * 0.5, endAngle: Math.PI * 1.5, ccw: true },
    },
    {
      points: [slotB],
      kind: 'SHARP',
      visibility: 'VISIBLE',
      primitive: { type: 'arc', center: slotB, radius: rSlot, startAngle: -Math.PI * 0.5, endAngle: Math.PI * 0.5, ccw: true },
    },
    // Slot straight parallel walls
    { points: [[slotA[0], slotA[1] + rSlot], [slotB[0], slotB[1] + rSlot]], kind: 'SHARP', visibility: 'VISIBLE' },
    { points: [[slotA[0], slotA[1] - rSlot], [slotB[0], slotB[1] - rSlot]], kind: 'SHARP', visibility: 'VISIBLE' },
    // Flanking oblique arm walls
    { points: [armPlusA, armPlusB], kind: 'SHARP', visibility: 'VISIBLE' },
    { points: [armMinusA, armMinusB], kind: 'SHARP', visibility: 'VISIBLE' },
  ];

  const slots = detectSlotCenters2D(curves, tol);
  assert.equal(slots.length, 1);
  assert.ok(Math.abs(slots[0].center[0] - 80) < 1e-6);
  assert.ok(Math.abs(slots[0].center[1] - 40) < 1e-6);

  const positions = [
    {
      cx: cSmall[0], cy: cSmall[1], rx: rSmall, ry: rSmall, u: [1, 0] as Vec2, v: [0, 1] as Vec2,
      minRadius: rSmall, maxRadius: rSmall, isFull: true, isBore: true, hasVisibleCurve: true,
      source: 'test:small', physicalCount: 1, scope: 'visible_feature' as const,
    },
    {
      cx: cBig[0], cy: cBig[1], rx: rBig, ry: rBig, u: [1, 0] as Vec2, v: [0, 1] as Vec2,
      minRadius: rBig, maxRadius: rBig, isFull: true, isBore: true, hasVisibleCurve: true,
      source: 'test:big', physicalCount: 1, scope: 'visible_feature' as const,
    },
  ];

  const axes = buildCertifiedFeatureAxes(positions, curves, tol, 3);
  const oblique = axes.find((a) => a.sources.includes('cad:oblique_feature_axis'));
  const horiz = axes.find((a) => a.sources.includes('cad:slot_feature_axis'));
  assert.ok(oblique, 'Must generate certified oblique axis');
  assert.ok(horiz, 'Must generate certified horizontal slot axis');
  // Both meet identically at C_BIG with zero gap and zero overshoot
  assert.deepEqual(oblique.points[1], cBig);
  assert.deepEqual(horiz.points[0], cBig);
  assert.deepEqual(horiz.points[1], [80, 40]);

  // Negative check: without flanking arm walls, unrelated circles MUST NOT be linked!
  const noWallsAxes = buildCertifiedFeatureAxes(positions, curves.slice(0, 4), tol, 3);
  assert.equal(noWallsAxes.find((a) => a.sources.includes('cad:oblique_feature_axis')), undefined);
});

// ============================================================
// TESTS 5–7: Spurious seam/tangent suppression while preserving silhouettes & holes
// ============================================================
test('T5-T7: Technical rendering suppresses certified G1/G2 seams and tangents while keeping silhouettes, G0 sharp, holes, and Level 1 intact', () => {
  const seamG2: TangentEdgeMetadata = {
    sourceFaceIds: ['f1', 'f2'],
    geometryRole: 'SEAM_EDGE',
    visibility: 'VISIBLE',
    continuity: 'G2',
    classificationCertified: true,
    isSilhouette: false,
    isTrueGeometricBoundary: false,
  };
  const tangentG1: TangentEdgeMetadata = {
    ...seamG2,
    geometryRole: 'TANGENT_EDGE',
    continuity: 'G1',
  };
  const silhouette: TangentEdgeMetadata = {
    ...seamG2,
    geometryRole: 'SILHOUETTE',
    isSilhouette: true,
    isTrueGeometricBoundary: true,
  };
  const sharpHole: TangentEdgeMetadata = {
    ...seamG2,
    geometryRole: 'SHARP_EDGE',
    continuity: 'G0',
    isTrueGeometricBoundary: true,
  };
  const uncertifiedSeam: TangentEdgeMetadata = {
    ...seamG2,
    classificationCertified: false,
    continuity: 'UNKNOWN',
  };

  assert.equal(shouldRenderInTechnicalView(seamG2, 'REMOVED'), false);
  assert.equal(shouldRenderInTechnicalView(tangentG1, 'REMOVED'), false);
  assert.equal(shouldRenderInTechnicalView(silhouette, 'REMOVED'), true);
  assert.equal(shouldRenderInTechnicalView(sharpHole, 'REMOVED'), true);
  assert.equal(shouldRenderInTechnicalView(uncertifiedSeam, 'REMOVED'), true);
  // Existing conservative contract remains untouched
  assert.equal(shouldRenderTangentEdge(seamG2, 'REMOVED'), true);

  // Non-destructive check on viewStrokes: view.curves keeps all curves untouched
  const wire: WireView = {
    name: 'FRONT',
    frame: canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'FRONT'),
    curves: [
      { points: [[0, 0], [10, 0]], kind: 'OUTLINE', visibility: 'VISIBLE', tangentMeta: silhouette },
      { points: [[0, 0], [10, 10]], kind: 'SHARP', visibility: 'VISIBLE', tangentMeta: seamG2 },
      { points: [[2, 2], [4, 2]], kind: 'SHARP', visibility: 'VISIBLE', tangentMeta: sharpHole },
    ],
    drafting: [],
    hatching: [],
    section: false,
    metrics: {},
    provenance: [],
  };
  const rendered = viewStrokes(wire, true, true, 'REMOVED');
  assert.equal(rendered.length, 2, 'Only silhouette and sharp hole rendered');
  assert.equal(wire.curves.length, 3, 'Certified source view.curves must NOT be mutated');
});

// ============================================================
// TESTS 8–10: Exact Y rotations (90°, 180°, 270°, 360°) & orientation advisor fix
// ============================================================
test('T8-T9: Exact Y rotations satisfy det=+1, right-hand orthogonality, and exact identity at 360°', () => {
  const base = DEFAULT_TEACHING_FRAME;
  for (const deg of [90, 180, 270, 360]) {
    const tf = rotateTeachingFrameAroundAxis(base, 'Y', deg);
    assert.ok(Math.abs(norm3(tf.x_axis) - 1) < 1e-12);
    assert.ok(Math.abs(norm3(tf.y_axis) - 1) < 1e-12);
    assert.ok(Math.abs(norm3(tf.z_axis) - 1) < 1e-12);
    assert.ok(Math.abs(dot3(tf.x_axis, tf.y_axis)) < 1e-12);
    assert.ok(Math.abs(dot3(tf.x_axis, tf.z_axis)) < 1e-12);
    assert.ok(Math.abs(dot3(tf.y_axis, tf.z_axis)) < 1e-12);
    assert.ok(Math.abs(orthoDet(tf.x_axis, tf.y_axis, tf.z_axis) - 1) < 1e-12);
    assert.deepEqual(tf.y_axis, base.y_axis);
  }
  const r360 = rotateTeachingFrameAroundAxis(base, 'Y', 360);
  assert.deepEqual(r360.x_axis, base.x_axis);
  assert.deepEqual(r360.y_axis, base.y_axis);
  assert.deepEqual(r360.z_axis, base.z_axis);

  // Verify resolveFrame discrete 4x Y(+1) also returns exact identity
  const discrete360 = resolveFrame([0, 0, 0, 10, 10, 10], {
    rotations: [
      { axis: 'Y', turn: 1 },
      { axis: 'Y', turn: 1 },
      { axis: 'Y', turn: 1 },
      { axis: 'Y', turn: 1 },
    ],
  });
  assert.deepEqual(discrete360.x_axis, base.x_axis);
  assert.deepEqual(discrete360.y_axis, base.y_axis);
  assert.deepEqual(discrete360.z_axis, base.z_axis);
});

test('T10: Orientation advisor suppresses 4° draft/chamfer micro-tilts and tags AUTO_SUGGESTED_VIEW', () => {
  // Synthetic box with one slightly tilted face (4° off Z)
  const rad = (4 * Math.PI) / 180;
  const s = Math.sin(rad);
  const c = Math.cos(rad);
  const positions = [
    // Front tilted 4°
    0, 0, 0,  20, 0, 0,  20, 20, -20 * s / c,  0, 20, -20 * s / c,
    // Back planar canonical
    0, 0, -10,  20, 0, -10,  20, 20, -10,  0, 20, -10,
  ];
  const indices = [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6];
  const raw: RawMesh = {
    positions: new Float64Array(positions),
    indices: new Uint32Array(indices),
    faces: [
      { first: 0, last: 1 },
      { first: 2, last: 3 },
    ],
    bounds: [0, 0, -10, 20, 20, 0],
    faceBodyIds: [0, 0],
    bodyCount: 1,
    cylinders: [],
    cones: [],
    deflectionMm: 0.05,
  };
  const cands = adviseOrientations(raw);
  assert.ok(cands.length >= 1);
  assert.ok(cands.every((x) => x.classification === 'AUTO_SUGGESTED_VIEW'));
  assert.ok(
    cands.every((x) => !/obliquo [1-7]°/i.test(x.label)),
    `Micro-tilt oblique label should be filtered out, got: ${cands.map((x) => x.label).join(', ')}`
  );
});

// ============================================================
// TEST 11: Manual primary face picker frame round-trip
// ============================================================
test('T11: Manual primary face selection creates exact orthonormal CUSTOM_FACE frame with inversion and rotation', () => {
  const cf = buildCustomProjectionFrame({
    sourceFaceId: 3,
    surfaceType: 'plane',
    origin: [10, 20, 30],
    normal: [0, 1, 0],
    rotationDeg: 90,
    inverted: true,
  });
  assert.ok(Math.abs(cf.normal[0] - 0) < 1e-12);
  assert.ok(Math.abs(cf.normal[1] - -1) < 1e-12);
  assert.ok(Math.abs(cf.normal[2] - 0) < 1e-12);
  const tf = customFrameToTeachingFrame(cf);
  assert.ok(Math.abs(orthoDet(tf.x_axis, tf.y_axis, tf.z_axis) - 1) < 1e-9);
});

// ============================================================
// TESTS 12–13: Concurrent-plane intersection, parallel guard, and fold angle
// ============================================================
test('T12-T13: Concurrent-plane projection computes exact intersection axis, fold angle, and rejects parallel planes', () => {
  const parentFrame = canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'FRONT');
  const cp = buildConcurrentPlaneProjection({
    id: 'AUX_A',
    parentViewId: 'FRONT',
    parentFrame,
    tiltAngleDeg: 45,
  });
  assert.ok(Math.abs(cp.foldAngleDeg - 45) < 1e-3);
  assert.equal(cp.projectionScale, 1);

  // Intersection direction must be orthogonal to BOTH plane normals
  assert.ok(Math.abs(dot3(cp.intersectionAxis.direction, cp.parentPlane.normal)) < 1e-9);
  assert.ok(Math.abs(dot3(cp.intersectionAxis.direction, cp.auxiliaryPlane.normal)) < 1e-9);

  // Intersection point must lie on BOTH planes
  const dParent = Math.abs(dot3([
    cp.intersectionAxis.point[0] - cp.parentPlane.origin[0],
    cp.intersectionAxis.point[1] - cp.parentPlane.origin[1],
    cp.intersectionAxis.point[2] - cp.parentPlane.origin[2],
  ], cp.parentPlane.normal));
  const dAux = Math.abs(dot3([
    cp.intersectionAxis.point[0] - cp.auxiliaryPlane.origin[0],
    cp.intersectionAxis.point[1] - cp.auxiliaryPlane.origin[1],
    cp.intersectionAxis.point[2] - cp.auxiliaryPlane.origin[2],
  ], cp.auxiliaryPlane.normal));
  assert.ok(dParent < 1e-9);
  assert.ok(dAux < 1e-9);

  const auxVf = concurrentPlaneToViewFrame(cp);
  assert.ok(Math.abs(dot3(auxVf.right, auxVf.up)) < 1e-9);
  assert.ok(Math.abs(dot3(auxVf.right, auxVf.view_direction)) < 1e-9);

  // Parallel planes must throw a clear error instead of returning NaN/garbage
  assert.throws(() =>
    planeIntersectionLine(cp.parentPlane, { ...cp.parentPlane, id: 'PAR', origin: [0, 0, 10] })
  );
  assert.throws(() =>
    buildConcurrentPlaneProjection({ id: 'BAD', parentViewId: 'FRONT', parentFrame, tiltAngleDeg: 0 })
  );
});

// ============================================================
// TESTS 14–16: End-to-end OCCT auxiliary view, single-plane section only, SVG/PDF export
// ============================================================
test('T14-T16: Real STEP end-to-end generates auxiliary HLR view, single-plane section only, and valid SVG/PDF export', async () => {
  const stepPath = path.resolve('validation/dataset/Cilindro+.STEP');
  const bytes = fs.readFileSync(stepPath);
  const b64 = bytes.toString('base64');

  try {
    const res = await executeCadJob(
      {
        api_version: 'v2',
        operation: 'project',
        cad: { format: 'STEP', filename: 'Cilindro+.STEP', data_base64: b64 },
        orientation: { rotations: [] },
        sections: [{ view: 'FRONT', offset_mm: 0, label: 'A-A' }],
        auxiliary_planes: [{ id: 'AUX_A', parent_view_id: 'FRONT', tilt_angle_deg: 45, inverted: false }],
        outputs: { mesh: false, box_animation: false, sheet: false },
      },
      process.cwd()
    );

    const views = (res.views ?? []) as WireView[];
    const front = views.find((v) => v.name === 'FRONT');
    const aux = views.find((v) => v.name === 'AUX_A');
    const sec = views.find((v) => v.name === 'A-A');

    assert.ok(front && front.classification === 'CANONICAL_VIEW');
    assert.ok(aux && aux.classification === 'AUXILIARY_VIEW');
    assert.equal(aux.auxiliary_metadata?.parentViewId, 'FRONT');
    assert.ok(Math.abs((aux.auxiliary_metadata?.foldAngleDeg ?? 0) - 45) < 0.05);
    assert.ok(aux.curves.length > 0, 'Auxiliary OCCT HLR view must contain projected curves');

    assert.ok(sec && sec.section === true && sec.section_mode === 'FULL');
    assert.ok(!('break_lines' in sec), 'Single-plane section must not emit partial BREAK_LINE data');

    // Vector SVG & PDF export with auxiliary view + single-plane section
    const sheet = makeSheet(
      views.filter((v) => ['FRONT', 'TOP', 'AUX_A', 'A-A'].includes(v.name)),
      { width_mm: 420, height_mm: 297, scale: 1, render_profile: 'technical', tangent_mode: 'REMOVED' }
    );
    const svg = svgExport(sheet);
    const pdf = pdfExport(sheet);
    assert.ok(svg.includes('<svg') && svg.includes('AUX_A') && svg.includes('A-A'));
    assert.ok(pdf.length > 500 && pdf.subarray(0, 5).toString('latin1') === '%PDF-');

    // Verify teaching frame stays untouched after auxiliary projection
    const tf = teachingFrameFromReferences([0, 0, 1], [0, 1, 0], [0, 0, 0]);
    assert.deepEqual(front.frame.view_direction, canonicalViewFrame(tf, 'FRONT').view_direction);
  } finally {
    await shutdownCadBackends();
  }
});

test('T16b: Single-plane OcctBackend section produces valid hatched cap', async () => {
  const stepPath = path.resolve('validation/dataset/Cilindro+.STEP');
  const bytes = fs.readFileSync(stepPath);
  const backend = new OcctBackend();
  try {
    const imp = await backend.importStep(new Uint8Array(bytes), 'Cilindro+.STEP');
    const tol = deriveTolerances('mm', 0.04, 1, 'OCCT');
    const vf = canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'FRONT');
    const sec = await backend.section(imp.handleId, DEFAULT_TEACHING_FRAME, vf, 0, tol);
    assert.ok(sec.sectionValidation?.isSolidValid);
    assert.ok((sec.sectionValidation?.capFacesCount ?? 0) > 0);
    assert.ok((sec.hatching?.length ?? 0) > 0);
  } finally {
    await backend.shutdown();
  }
});

// ============================================================
// IMAGE-DRIVEN REGRESSION TESTS (attached reference images)
// ============================================================
test('IMG1 (image_62343a39): Lever arm with tapered tangent walls, collinear polyline, and VERTICAL right slot generates BOTH oblique and horizontal axes meeting at C_BIG', () => {
  const tol = deriveTolerances('mm', 0.05, 1);
  // Matches layout of attached lever-arm drawing: small boss top-left, big boss center-bottom, vertical slot right
  const cSmall: Vec2 = [-40, 45];
  const rSmall = 10;
  const cBig: Vec2 = [0, 0];
  const rBig = 24;
  const slotBottom: Vec2 = [58, -10];
  const slotTop: Vec2 = [58, 10];
  const rSlot = 6;

  // Tapered tangent arm walls (~13.5 deg taper angle relative to D)
  const dx = cBig[0] - cSmall[0];
  const dy = cBig[1] - cSmall[1];
  const dist = Math.hypot(dx, dy);
  const ux = dx / dist;
  const uy = dy / dist;
  const nx = -uy;
  const ny = ux;
  const sinA = (rBig - rSmall) / dist;
  const cosA = Math.sqrt(Math.max(0, 1 - sinA * sinA));
  // Upper wall (+n) and lower wall (-n)
  const upN: Vec2 = [nx * cosA + ux * sinA, ny * cosA + uy * sinA];
  const loN: Vec2 = [-nx * cosA + ux * sinA, -ny * cosA + uy * sinA];
  const w1a: Vec2 = [cSmall[0] + upN[0] * rSmall, cSmall[1] + upN[1] * rSmall];
  const w1b: Vec2 = [cBig[0] + upN[0] * rBig, cBig[1] + upN[1] * rBig];
  const w1m: Vec2 = [(w1a[0] + w1b[0]) * 0.5, (w1a[1] + w1b[1]) * 0.5]; // 3-point collinear polyline
  const w2a: Vec2 = [cSmall[0] + loN[0] * rSmall, cSmall[1] + loN[1] * rSmall];
  const w2b: Vec2 = [cBig[0] + loN[0] * rBig, cBig[1] + loN[1] * rBig];

  const curves: CurveData[] = [
    // Tapered arm walls (one split as collinear 3-point polyline)
    { points: [w1a, w1m, w1b], kind: 'SHARP', visibility: 'VISIBLE' },
    { points: [w2a, w2b], kind: 'SHARP', visibility: 'VISIBLE' },
    // VERTICAL slot opposing semicircular caps (bottom opens down, top opens up)
    {
      points: [slotBottom],
      kind: 'SHARP',
      visibility: 'VISIBLE',
      primitive: { type: 'arc', center: slotBottom, radius: rSlot, startAngle: Math.PI, endAngle: Math.PI * 2, ccw: true },
    },
    {
      points: [slotTop],
      kind: 'SHARP',
      visibility: 'VISIBLE',
      primitive: { type: 'arc', center: slotTop, radius: rSlot, startAngle: 0, endAngle: Math.PI, ccw: true },
    },
    // Vertical slot straight parallel walls
    { points: [[slotBottom[0] - rSlot, slotBottom[1]], [slotTop[0] - rSlot, slotTop[1]]], kind: 'SHARP', visibility: 'VISIBLE' },
    { points: [[slotBottom[0] + rSlot, slotBottom[1]], [slotTop[0] + rSlot, slotTop[1]]], kind: 'SHARP', visibility: 'VISIBLE' },
  ];

  const slots = detectSlotCenters2D(curves, tol);
  assert.equal(slots.length, 1, 'Vertical slot must be recognized');
  assert.ok(Math.abs(slots[0].center[0] - 58) < 1e-6);
  assert.ok(Math.abs(slots[0].center[1] - 0) < 1e-6);

  const positions = [
    {
      cx: cSmall[0], cy: cSmall[1], rx: rSmall, ry: rSmall, u: [1, 0] as Vec2, v: [0, 1] as Vec2,
      minRadius: rSmall, maxRadius: rSmall, isFull: true, isBore: true, hasVisibleCurve: true,
      source: 'img1:small', physicalCount: 1, scope: 'visible_feature' as const,
    },
    {
      cx: cBig[0], cy: cBig[1], rx: rBig, ry: rBig, u: [1, 0] as Vec2, v: [0, 1] as Vec2,
      minRadius: rBig, maxRadius: rBig, isFull: true, isBore: true, hasVisibleCurve: true,
      source: 'img1:big', physicalCount: 1, scope: 'visible_feature' as const,
    },
  ];

  const axes = buildCertifiedFeatureAxes(positions, curves, tol, 3);
  const oblique = axes.find((a) => a.sources.includes('cad:oblique_feature_axis'));
  const horiz = axes.find((a) => a.sources.includes('cad:slot_feature_axis'));
  assert.ok(oblique, 'Tapered lever arm MUST emit oblique axis');
  assert.ok(horiz, 'Vertical slot aligned horizontally with C_BIG MUST emit horizontal axis');
  assert.deepEqual(oblique.points[1], cBig);
  assert.deepEqual(horiz.points[0], cBig);
  assert.deepEqual(horiz.points[1], [58, 0]);
});

test('IMG4 (image_5b9ff867): Immagine09-style bracket with 4° draft wall AND 4° draft cone never proposes Orientamento obliquo 4°', () => {
  const rad = (4 * Math.PI) / 180;
  const s = Math.sin(rad);
  const c = Math.cos(rad);
  const positions = [
    // Front 4° draft wall
    0, 0, 0,  40, 0, 0,  40, 35, -35 * s / c,  0, 35, -35 * s / c,
    // Back planar canonical face
    0, 0, -20,  40, 0, -20,  40, 35, -20,  0, 35, -20,
    // Flat base plate
    -10, 0, 10,  50, 0, 10,  50, 0, -30,  -10, 0, -30,
  ];
  const indices = [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 8, 9, 10, 8, 10, 11];
  const raw: RawMesh = {
    positions: new Float64Array(positions),
    indices: new Uint32Array(indices),
    faces: [
      { first: 0, last: 1 },
      { first: 2, last: 3 },
      { first: 4, last: 5 },
    ],
    bounds: [-10, 0, -30, 50, 35, 10],
    faceBodyIds: [0, 0, 0],
    bodyCount: 1,
    cylinders: [
      // Minor 4° tilted cylinder fillet/draft should NOT trigger oblique 4° suggestion
      { axisPoint: [20, 0, 0], axisDir: [0, c, s], radius: 4, sMin: 0, sMax: 2, sweepRad: Math.PI * 2, isFull: true, isBore: false, faceIds: [0] },
    ],
    cones: [
      { axisPoint: [20, 0, 0], axisDir: [0, s, c], rMin: 5, rMax: 6, sMin: 0, sMax: 10, sweepRad: Math.PI * 2, isFull: true, isBore: false, faceIds: [0] },
    ],
    deflectionMm: 0.05,
  };
  const cands = adviseOrientations(raw);
  assert.ok(cands.length >= 1);
  assert.ok(
    cands.every((x) => !/obliquo\s+[1-8]°/i.test(x.label) && !/inclinato\s+[1-8]°/i.test(x.label)),
    `Draft 4° must never be labeled oblique/inclined, got: ${cands.map((x) => x.label).join(', ')}`
  );
});

test('IMG1 REAL STEP: Immagine05_R2.step emits certified oblique arm axis, slot bridge axis, and centermarks on FRONT', async (t) => {
  const stepPath = path.resolve(process.cwd(), 'Modelli 3D', 'Immagine05_R2.step');
  if (!fs.existsSync(stepPath)) {
    t.skip('Immagine05_R2.step not present in Modelli 3D/');
    return;
  }
  const bytes = fs.readFileSync(stepPath);
  const backend = new OcctBackend();
  try {
    const imp = await backend.importStep(new Uint8Array(bytes), 'Immagine05_R2.step');
    const tol = deriveTolerances('mm', 0.04, 1, 'OCCT');
    for (const frontDir of [[0, -1, 0], [0, 1, 0]] as const) {
      const tf = teachingFrameFromReferences(
        [frontDir[0], frontDir[1], frontDir[2]],
        [0, 0, 1],
        [0, 0, 0]
      );
      const vf = canonicalViewFrame(tf, 'FRONT');
      const front = await backend.project(imp.handleId, vf, 'FRONT', tol, {
        withDrafting: true,
        relevance: 'intelligent',
      });
      const drafting = front.drafting ?? [];
      assert.ok(drafting.length > 0, `Missing FRONT drafting for dir ${frontDir.join(',')}`);

      const oblique = drafting.find((d) => d.sources.includes('cad:oblique_feature_axis'));
      const slot = drafting.find((d) => d.sources.includes('cad:slot_feature_axis'));
      assert.ok(oblique && oblique.constraints && oblique.constraints.length >= 2, 'Missing cad:oblique_feature_axis on FRONT');
      assert.ok(slot && slot.constraints && slot.constraints.length >= 2, 'Missing cad:slot_feature_axis on FRONT');

      const [cSmall, cBig] = oblique.constraints;
      const distEndToBig = Math.hypot(oblique.points[1][0] - cBig[0], oblique.points[1][1] - cBig[1]);
      assert.ok(distEndToBig < 1e-4, `Oblique axis must stop exactly at C_BIG, got error ${distEndToBig}`);

      // Free end must clear the outer rim of the small boss (r=11mm) by axis_overshoot_model_mm (2mm => 13mm)
      const extMm = tol.axis_overshoot_model_mm;
      const distSmallToFree = Math.hypot(oblique.points[0][0] - cSmall[0], oblique.points[0][1] - cSmall[1]);
      assert.ok(
        Math.abs(distSmallToFree - (11 + extMm)) < 0.05,
        `Expected free-end distance ${11 + extMm} mm from small center, got ${distSmallToFree}`
      );

      // Verify collinearity through C_SMALL -> C_BIG
      const dx = cBig[0] - cSmall[0];
      const dy = cBig[1] - cSmall[1];
      const span = Math.hypot(dx, dy);
      const perpErr = Math.abs((oblique.points[0][0] - cSmall[0]) * (-dy / span) + (oblique.points[0][1] - cSmall[1]) * (dx / span));
      assert.ok(perpErr < 1e-4, `Oblique axis must pass through C_SMALL, got perpErr ${perpErr}`);

      // Verify slot axis starts exactly at C_BIG and meets midpoint between slot end arcs
      const slotStartErr = Math.hypot(slot.points[0][0] - cBig[0], slot.points[0][1] - cBig[1]);
      assert.ok(slotStartErr < 1e-4, `Slot axis must start at C_BIG, got error ${slotStartErr}`);

      // Hub + two slot arc centers keep H/V centermarks (6); small boss on inclined arm replaces its H/V cross
      // with the unified oblique axis + a perpendicular crosshair leg sized to outer circumference + extMm
      assert.equal(drafting.filter((d) => d.kind === 'CENTERMARK').length, 6);
      const perp = drafting.find((d) => d.sources.includes('cad:oblique_cross_perp'));
      assert.ok(perp && perp.points.length === 2, 'Missing aligned perpendicular crosshair leg at small boss');
      const px = perp.points[1][0] - perp.points[0][0];
      const py = perp.points[1][1] - perp.points[0][1];
      const pLen = Math.hypot(px, py);
      assert.ok(Math.abs(pLen - 2 * (11 + extMm)) < 0.05, `Expected perp leg length ${2 * (11 + extMm)}, got ${pLen}`);
      const dotPerp = Math.abs((px / pLen) * (dx / span) + (py / pLen) * (dy / span));
      assert.ok(dotPerp < 1e-4, `Perp crosshair leg must be orthogonal to oblique axis, got dot ${dotPerp}`);
    }
  } finally {
    await backend.shutdown();
  }
});
