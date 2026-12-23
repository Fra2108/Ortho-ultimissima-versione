import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { add3, dot3, norm3, sub3 } from '../frames.ts';
import type { Bounds6, CurveData, DraftEntityData, TeachingFrame, Vec2, Vec3, WireView } from '../types.ts';
import { mergeCoaxialAxes, deriveAxisTolerances, extractReferenceAxes } from './referenceAxes.ts';
import {
  buildPlaneFromAxisAndAngle,
  buildPlaneFromIntersectingAxes,
  buildPlaneFromParallelAxes,
  classifyAxisRelationship,
  computeDeterministicInitialNormal,
} from './sectionPlaneBuilder.ts';
import {
  buildConcurrentHalfPlanes,
  composeConcurrentHalfViews,
  computeUnfoldingAngleDeg,
  halfPlaneToViewFrame,
  orientedAngleDegAroundAxis,
} from './concurrentEngine.ts';
import type { ReferenceAxis3D } from './referenceTypes.ts';
import { parseStepBuffer } from '../stepLoader.ts';

function makeAxis(
  id: string,
  origin: Vec3,
  direction: Vec3,
  overrides: Partial<ReferenceAxis3D> = {}
): ReferenceAxis3D {
  return {
    id,
    kind: 'HOLE',
    priority: 'FUNCTIONAL',
    origin,
    direction,
    displayStart: [origin[0] - direction[0] * 10, origin[1] - direction[1] * 10, origin[2] - direction[2] * 10],
    displayEnd: [origin[0] + direction[0] * 10, origin[1] + direction[1] * 10, origin[2] + direction[2] * 10],
    sourceFaceIds: ['f1'],
    sourceFeatureIds: ['ft1'],
    sourceSolidIds: ['s1'],
    label: id,
    selectable: true,
    visibleByDefault: true,
    ...overrides,
  };
}

function assertPlaneContainsLine(n: Vec3, p0: Vec3, lineP: Vec3, lineD: Vec3, label: string) {
  assert.ok(Math.abs(norm3(n) - 1) < 1e-6, `${label}: normal must be unit length`);
  assert.ok(Math.abs(dot3(n, sub3(lineP, p0))) < 1e-4, `${label}: plane must contain line point`);
  assert.ok(Math.abs(dot3(n, lineD)) < 1e-4, `${label}: plane must be parallel to line direction`);
}

test('mergeCoaxialAxes unifies counterbored, stepped, and opposite-direction axes into one axis', () => {
  const { epsTheta, epsL } = deriveAxisTolerances([-100, -100, 0, 100, 100, 60]);
  const merged = mergeCoaxialAxes(
    [
      {
        id: 'hole_main',
        kind: 'HOLE',
        origin: [75, 0, 0],
        direction: [0, 0, 1],
        sMin: 0,
        sMax: 20,
        sourceFaceIds: ['f_hole'],
        sourceFeatureIds: ['ft_hole'],
        sourceSolidIds: ['s0'],
        radius: 8,
        radii: [8],
        sweepRad: Math.PI * 2,
        isBore: true,
        isFilletCandidate: false,
        isFull: true,
        isSlot: false,
        isCircularPattern: false,
        isGlobal: false,
      },
      {
        id: 'hole_cbore',
        kind: 'CYLINDER',
        origin: [75.01, 0, 20],
        direction: [0, 0, -1], // opposite direction!
        sMin: 0,
        sMax: 8,
        sourceFaceIds: ['f_cbore'],
        sourceFeatureIds: ['ft_cbore'],
        sourceSolidIds: ['s0'],
        radius: 13,
        radii: [13],
        sweepRad: Math.PI * 2,
        isBore: true,
        isFilletCandidate: false,
        isFull: true,
        isSlot: false,
        isCircularPattern: false,
        isGlobal: false,
      },
    ],
    epsTheta,
    epsL
  );

  assert.equal(merged.length, 1, 'Coaxial hole + opposite-direction counterbore must merge into 1 axis');
  assert.deepEqual(merged[0].radii, [8, 13], 'Unique sorted radii must be preserved');
  assert.equal(merged[0].sourceFaceIds.length, 2, 'Source face IDs must be preserved');
  assert.ok(merged[0].isBore, 'Bore classification must be preserved');
});

test('classifyAxisRelationship detects all 4 geometric cases accurately', () => {
  const a = makeAxis('a', [0, 0, 0], [0, 0, 1]);
  const bCoinc = makeAxis('b_coinc', [0, 0, 15], [0, 0, -1]);
  const bPar = makeAxis('b_par', [75, 0, 0], [0, 0, 1]);
  const bInt = makeAxis('b_int', [0, 0, 10], [1, 0, 0]);
  const bSkew = makeAxis('b_skew', [0, 25, 10], [1, 0, 0]);

  assert.equal(classifyAxisRelationship(a, bCoinc).kind, 'COINCIDENT');
  assert.equal(classifyAxisRelationship(a, bCoinc).canDefinePlane, false);

  const par = classifyAxisRelationship(a, bPar);
  assert.equal(par.kind, 'PARALLEL_DISTINCT');
  assert.equal(par.canDefinePlane, true);
  assert.ok(Math.abs(par.distanceMm - 75) < 0.01);

  const inter = classifyAxisRelationship(a, bInt);
  assert.equal(inter.kind, 'INTERSECTING');
  assert.equal(inter.canDefinePlane, true);
  assert.ok(inter.intersectionPoint);
  assert.ok(Math.abs(inter.intersectionPoint[2] - 10) < 0.01);

  const skew = classifyAxisRelationship(a, bSkew);
  assert.equal(skew.kind, 'SKEW');
  assert.equal(skew.canDefinePlane, false);
  assert.ok(Math.abs(skew.distanceMm - 25) < 0.01);
});

test('Rodrigues rotation and two-axis plane builders satisfy strict containment & orthogonality', () => {
  const a = makeAxis('a', [10, -5, 0], [0, 0, 1]);
  const n0a = computeDeterministicInitialNormal([0, 0, 1]);
  const n0b = computeDeterministicInitialNormal([0, 0, 1]);
  assert.deepEqual(n0a, n0b, 'Initial normal must be deterministic & camera-independent');

  for (const deg of [0, 30, 45, 60, 90, 135, 180]) {
    const p = buildPlaneFromAxisAndAngle({ axis: a, angleDeg: deg });
    assertPlaneContainsLine(p.planeNormal, p.planeOrigin, a.origin, a.direction, `AXIS_ANGLE ${deg}°`);
    assert.ok(Math.abs(dot3(p.localU, p.localV)) < 1e-6);
    assert.ok(Math.abs(dot3(p.localU, p.planeNormal)) < 1e-6);
    assert.ok(Math.abs(dot3(p.localV, p.planeNormal)) < 1e-6);
  }

  const bPar = makeAxis('b_par', [85, -5, 12], [0, 0, -1]);
  const pPar = buildPlaneFromParallelAxes({ firstAxis: a, secondAxis: bPar });
  assertPlaneContainsLine(pPar.planeNormal, pPar.planeOrigin, a.origin, a.direction, 'PARALLEL first');
  assertPlaneContainsLine(pPar.planeNormal, pPar.planeOrigin, bPar.origin, bPar.direction, 'PARALLEL second');

  const bInt = makeAxis('b_int', [10, -5, 22], [Math.SQRT1_2, Math.SQRT1_2, 0]);
  const pInt = buildPlaneFromIntersectingAxes({ firstAxis: a, secondAxis: bInt });
  assertPlaneContainsLine(pInt.planeNormal, pInt.planeOrigin, a.origin, a.direction, 'INTERSECTING first');
  assertPlaneContainsLine(pInt.planeNormal, pInt.planeOrigin, bInt.origin, bInt.direction, 'INTERSECTING second');
});

test('buildConcurrentHalfPlanes handles 30/45/60/90/120/150/180 deg and rejects invalid inputs', () => {
  const r0 = makeAxis('r0', [0, 0, 0], [0, 0, 1], { kind: 'CYLINDER', priority: 'PRIMARY' });

  for (const angle of [30, 45, 60, 90, 120, 150, 180]) {
    const rad = (angle * Math.PI) / 180;
    const r1 = makeAxis('r1', [75, 0, 0], [0, 0, 1], { referencePoint: [75, 0, 10] });
    const r2 = makeAxis('r2', [75 * Math.cos(rad), 75 * Math.sin(rad), 0], [0, 0, 1], {
      referencePoint: [75 * Math.cos(rad), 75 * Math.sin(rad), 10],
    });
    const res = buildConcurrentHalfPlanes({
      commonAxis: r0,
      firstRef: r1,
      secondRef: r2,
      removedSector: 'MINOR',
    });
    assert.ok(res.definition, `angle ${angle}° should build valid definition`);
    assert.ok(
      Math.abs(res.definition.includedAngleDeg - angle) < 0.05,
      `expected includedAngle=${angle}°, got ${res.definition.includedAngleDeg}`
    );
    const expectedUnfold = 180 - angle;
    assert.ok(
      Math.abs(Math.abs(res.definition.unfoldingAngleDeg) - expectedUnfold) < 0.05,
      `expected |unfold|=${expectedUnfold}°, got ${res.definition.unfoldingAngleDeg}`
    );
    if (angle === 180) {
      assert.equal(res.definition.isEquivalentToSinglePlane, true);
    }

    // Major sector toggle gives 360 - angle (except 180°)
    const resMajor = buildConcurrentHalfPlanes({
      commonAxis: r0,
      firstRef: r1,
      secondRef: r2,
      removedSector: 'MAJOR',
    });
    assert.ok(resMajor.definition);
    assert.ok(Math.abs(resMajor.definition.includedAngleDeg - (360 - angle)) < 0.05);
  }

  // Coincident peripheral rejected
  const rCoinc = makeAxis('r_coinc', [0, 0, 5], [0, 0, 1]);
  const rValid = makeAxis('r_valid', [75, 0, 0], [0, 0, 1]);
  assert.equal(
    buildConcurrentHalfPlanes({ commonAxis: r0, firstRef: rCoinc, secondRef: rValid }).definition,
    null
  );

  // Redundant same half-plane rejected
  const rSame = makeAxis('r_same', [50, 0, 0], [0, 0, 1]);
  assert.equal(
    buildConcurrentHalfPlanes({ commonAxis: r0, firstRef: rValid, secondRef: rSame }).definition,
    null
  );

  // Skew peripheral rejected
  const rSkew = makeAxis('r_skew', [0, 30, 10], [1, 0, 0]);
  assert.equal(
    buildConcurrentHalfPlanes({ commonAxis: r0, firstRef: rSkew, secondRef: rValid }).definition,
    null
  );
});

/**
 * MANDATORY REGRESSION TEST (Section 44):
 * Flangia parametrica:
 *   - diametro esterno Ø200 mm (R = 100 mm)
 *   - spessore base 20 mm (z: 0..20)
 *   - mozzo centrale Ø80 mm (R = 40 mm), altezza +40 mm (altezza totale 60 mm, z: 0..60)
 *   - foro centrale Ø40 mm (R = 20 mm)
 *   - corona fori Ø150 mm (PCD radius = 75 mm)
 *   - 6 fori passanti Ø16 mm (R = 8 mm) con lamature Ø26 mm (R = 13 mm) x profondità 8 mm (z: 12..20)
 *   - sezione concorrente tra due fori a 120°
 */
test('Section 44 mandatory regression: Ø200 flange with hub, bore, and 120° counterbored holes', () => {
  const r0 = makeAxis('central_bore', [0, 0, 0], [0, 0, 1], {
    kind: 'HOLE',
    priority: 'PRIMARY',
    radius: 20,
    radii: [20, 40, 100],
    isBore: true,
    referencePoint: [0, 0, 30],
    label: 'Asse centrale flangia',
  });
  const r1 = makeAxis('hole_0', [75, 0, 0], [0, 0, 1], {
    kind: 'HOLE',
    radius: 13,
    radii: [8, 13],
    isBore: true,
    referencePoint: [75, 0, 10],
    label: 'Foro lamato 1',
  });
  const ang120 = (120 * Math.PI) / 180;
  const r2 = makeAxis('hole_120', [75 * Math.cos(ang120), 75 * Math.sin(ang120), 0], [0, 0, 1], {
    kind: 'HOLE',
    radius: 13,
    radii: [8, 13],
    isBore: true,
    referencePoint: [75 * Math.cos(ang120), 75 * Math.sin(ang120), 10],
    label: 'Foro lamato 2',
  });

  const built = buildConcurrentHalfPlanes({
    id: 'SEC_FLANGE_120',
    label: 'A-A',
    commonAxis: r0,
    firstRef: r1,
    secondRef: r2,
    fixedPlane: 'FIRST',
    removedSector: 'MINOR',
    parentViewId: 'TOP',
  });
  assert.ok(built.definition, 'Flange concurrent definition must be valid');
  const def = built.definition;

  // Verify exact angles: α = 120°, |β| = 60°
  assert.ok(Math.abs(def.includedAngleDeg - 120) < 1e-3, `α expected 120°, got ${def.includedAngleDeg}`);
  assert.ok(Math.abs(Math.abs(def.unfoldingAngleDeg) - 60) < 1e-3, `β expected 60°, got ${def.unfoldingAngleDeg}`);

  // Build exact normal half-view radial profiles for Σ1 (LEFT: x <= 0) and Σ2 (RIGHT: x >= 0).
  // Each profile matches the exact flange cross-section in its local frame (x in mm, y = height z in mm):
  //   Outer flange wall x=100 (y: 0..20), top flange 100->88 (cbore edge), cbore wall 88 (y: 20->12),
  //   cbore step 88->83, hole outer wall 83 (y: 12..0), hole inner wall 67 (y: 0..12),
  //   cbore step 67->62, cbore wall 62 (y: 12->20), top flange 62->40, hub wall 40 (y: 20..60),
  //   hub top 40->20, central bore wall 20 (y: 60..0), plus artificial closing cut at x=0 (must be removed!).
  const makeFlangeHalfView = (side: -1 | 1, name: string, hpFrame: ReturnType<typeof halfPlaneToViewFrame>): WireView => {
    const s = (x: number) => side * x;
    const solidCutLoops: Array<[Vec2, Vec2]> = [
      // Outer section island: r in [20..67]
      [[s(20), 0], [s(67), 0]],
      [[s(67), 0], [s(67), 12]],
      [[s(67), 12], [s(62), 12]],
      [[s(62), 12], [s(62), 20]],
      [[s(62), 20], [s(40), 20]],
      [[s(40), 20], [s(40), 60]],
      [[s(40), 60], [s(20), 60]],
      [[s(20), 60], [s(20), 0]],
      // Outer ring island: r in [83..100]
      [[s(83), 0], [s(100), 0]],
      [[s(100), 0], [s(100), 20]],
      [[s(100), 20], [s(88), 20]],
      [[s(88), 20], [s(88), 12]],
      [[s(88), 12], [s(83), 12]],
      [[s(83), 12], [s(83), 0]],
      // Artificial seam line on x = 0 (must be removed by PC09!)
      [[0, 0], [0, 60]],
    ];

    const curves: CurveData[] = solidCutLoops.map(([a, b]) => ({
      points: [a, b],
      kind: 'CUT',
      visibility: 'VISIBLE',
    }));

    const drafting: DraftEntityData[] = [
      // Central axis on x = 0
      { kind: 'CENTERLINE', points: [[0, -5], [0, 65]], sources: ['central_bore'] },
      // Peripheral hole centerline at |x| = 75 mm
      { kind: 'CENTERLINE', points: [[s(75), -5], [s(75), 25]], sources: ['hole'] },
    ];

    return {
      name,
      frame: hpFrame,
      curves,
      drafting,
      hatching: [],
      section: true,
      provenance: [],
      metrics: {},
    };
  };

  const view1 = makeFlangeHalfView(-1, 'HP1', halfPlaneToViewFrame(def.firstPlane));
  const view2 = makeFlangeHalfView(1, 'HP2', halfPlaneToViewFrame(def.secondPlane));
  const composed = composeConcurrentHalfViews({
    leftSectionView: view1,
    rightSectionView: view2,
    definition: def,
  });

  // Check dimensions of composed 2D section
  const allPts = composed.composedCurves.flatMap((c) => c.points);
  const xs = allPts.map((p) => p[0]);
  const ys = allPts.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  assert.ok(Math.abs((maxX - minX) - 200) < 0.05, `Total width expected 200 mm, got ${maxX - minX}`);
  assert.ok(Math.abs((maxY - minY) - 60) < 0.05, `Total height expected 60 mm, got ${maxY - minY}`);

  // Artificial seam edges on x = 0 MUST be 0
  assert.equal(composed.diagnostics.artificialCenterEdgesCount, 0, 'Artificial center edges must be 0');
  // Unified central axis MUST be exactly 1
  assert.equal(composed.diagnostics.centralAxesCount, 1, 'Central axis count must be exactly 1');
  // Unified hatching generated across composed regions
  assert.ok(composed.hatching.length > 0, 'Unified 45° hatching must be generated');

  // Verify peripheral hole axes are at x = -75 and x = +75 (apparent distance = 150 mm)
  const holeAxes = composed.composedCenterlines.filter(
    (cl) => cl.points.length >= 2 && Math.abs(Math.abs(cl.points[0][0]) - 75) < 0.1
  );
  assert.equal(holeAxes.length, 2, 'Expected 2 peripheral hole axes at -75 and +75');
  const distBetweenAxes = Math.abs(holeAxes[1].points[0][0] - holeAxes[0].points[0][0]);
  assert.ok(Math.abs(distBetweenAxes - 150) < 0.1, `Apparent hole distance expected 150 mm, got ${distBetweenAxes}`);

  // Verify central bore = 40 mm ([-20, +20]), hub = 80 mm ([-40, +40]), hole = 16 mm, cbore = 26×8 mm
  assert.ok(allPts.some((p) => Math.abs(p[0] + 20) < 0.05 && Math.abs(p[1] - 60) < 0.05), 'Left bore wall at -20');
  assert.ok(allPts.some((p) => Math.abs(p[0] - 20) < 0.05 && Math.abs(p[1] - 60) < 0.05), 'Right bore wall at +20');
  assert.ok(allPts.some((p) => Math.abs(p[0] + 40) < 0.05 && Math.abs(p[1] - 60) < 0.05), 'Left hub wall at -40');
  assert.ok(allPts.some((p) => Math.abs(p[0] - 40) < 0.05 && Math.abs(p[1] - 60) < 0.05), 'Right hub wall at +40');
  // Hole walls around +75: 67 and 83 (width 16)
  assert.ok(allPts.some((p) => Math.abs(p[0] - 67) < 0.05 && Math.abs(p[1]) < 0.05));
  assert.ok(allPts.some((p) => Math.abs(p[0] - 83) < 0.05 && Math.abs(p[1]) < 0.05));
  // Counterbore walls around +75: 62 and 88 (width 26), depth 8 (y=12..20)
  assert.ok(allPts.some((p) => Math.abs(p[0] - 62) < 0.05 && Math.abs(p[1] - 20) < 0.05));
  assert.ok(allPts.some((p) => Math.abs(p[0] - 88) < 0.05 && Math.abs(p[1] - 20) < 0.05));
  assert.ok(allPts.some((p) => Math.abs(p[0] - 88) < 0.05 && Math.abs(p[1] - 12) < 0.05));

  // Verify diagnostics pass
  assert.equal(composed.diagnostics.allValid, true, `Diagnostics failed: ${composed.diagnostics.warnings.join('; ')}`);
  assert.ok(orientedAngleDegAroundAxis(def.firstPlane.radialDirection, def.secondPlane.radialDirection, def.axisDirection) > 0);
  assert.ok(Math.abs(computeUnfoldingAngleDeg(def.firstPlane.radialDirection, def.secondPlane.radialDirection, def.axisDirection)) > 0);
});

test('extractReferenceAxes extracts valid teaching-frame axes from a real STEP model', async () => {
  const stepPath = path.resolve(process.cwd(), 'Modelli 3D', 'Immagine05_R2.step');
  if (!fs.existsSync(stepPath)) return;
  const rawBytes = new Uint8Array(fs.readFileSync(stepPath));
  const rawMesh = await parseStepBuffer(rawBytes);
  const teaching: TeachingFrame = {
    origin: [0, 0, 0],
    x_axis: [1, 0, 0],
    y_axis: [0, 1, 0],
    z_axis: [0, 0, 1],
  };
  const { axes } = extractReferenceAxes({
    raw: rawMesh,
    teaching,
  });

  assert.ok(axes.length >= 3, 'Must extract at least the 3 global axes plus geometric axes');
  const primaries = axes.filter((a) => a.priority === 'PRIMARY');
  assert.ok(primaries.length >= 3, 'Global X/Y/Z must be classified as PRIMARY');
  for (const ax of axes) {
    assert.ok(Math.abs(norm3(ax.direction) - 1) < 1e-4, `Axis ${ax.id} direction must be normalized`);
    assert.ok(ax.label.length > 0, `Axis ${ax.id} must have a student-friendly label`);
    // Ensure display segment actually spans nonzero length
    const segLen = norm3(sub3(ax.displayEnd, ax.displayStart));
    assert.ok(segLen > 1, `Axis ${ax.id} display segment too short`);
  }
  // Ensure clean helper call check
  assert.ok(add3(axes[0].origin, axes[0].direction).length === 3);
});
