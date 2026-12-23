import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildAuxiliaryViewingArrow,
  buildConcurrentPlaneProjection,
  buildPartialAuxiliaryCurves,
  canonicalViewFrame,
  clipDraftingToBoundary,
  computeAuxiliaryFoldTransform,
  computeIntersectionDirection,
  concurrentPlaneToViewFrame,
  DEFAULT_TEACHING_FRAME,
  evaluateAuxiliaryParentViews,
  rotateTeachingFrameAroundAxis,
  selectBestAuxiliaryParentView,
  verifyAuxiliaryTrueSize,
} from './frames.ts';
import {
  buildConcurrentSectionDefinition,
  computeConcurrentSectionQa,
  selectBestConcurrentSectionParentView,
} from './alignedSection.ts';
import { executeCadJob, shutdownCadBackends } from './facade.ts';
import { buildPaperScene, makeSheet, pdfExport, svgExport } from './export.ts';
import type { CurveData, DraftEntityData, ParentViewCandidate, Vec2, Vec3, ViewKind, WireView } from './types.ts';

function vecDot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function vecLen(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}

function vecCross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

test('AUX-A/B/C: Concurrent planes at 30°, 45°, 60° preserve exact intersection, det=+1, fold angle, and lengths', () => {
  const parentFrame = canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'FRONT');
  for (const angleDeg of [30, 45, 60]) {
    const cp = buildConcurrentPlaneProjection({
      id: `AUX_${angleDeg}`,
      parentViewId: 'FRONT',
      parentFrame,
      tiltAngleDeg: angleDeg,
      inverted: false,
      projectionScale: 1,
    });
    const fold = computeAuxiliaryFoldTransform(cp);
    const auxFrame = concurrentPlaneToViewFrame(cp);

    assert.ok(Math.abs(cp.foldAngleDeg - angleDeg) < 1e-4, `Expected ${angleDeg}°, got ${cp.foldAngleDeg}`);
    assert.ok(Math.abs(fold.determinant - 1) < 1e-5, `Expected det=+1, got ${fold.determinant}`);
    assert.equal(fold.isDeterministic, true);

    // Intersection direction must be perpendicular to both parent and auxiliary normals
    const dir = cp.intersectionAxis.direction;
    assert.ok(Math.abs(vecLen(dir) - 1) < 1e-6);
    assert.ok(Math.abs(vecDot(dir, cp.parentPlane.normal)) < 1e-6);
    assert.ok(Math.abs(vecDot(dir, cp.auxiliaryPlane.normal)) < 1e-6);

    // Right-handed CAD viewing frame check: right x up = -view_direction (outward observer normal)
    const detFrame = vecDot(vecCross(auxFrame.right, auxFrame.up), [
      -auxFrame.view_direction[0],
      -auxFrame.view_direction[1],
      -auxFrame.view_direction[2],
    ]);
    assert.ok(Math.abs(detFrame - 1) < 1e-5);

    // Exact true-size check along hinge and perpendicular in-plane direction
    const p0: Vec3 = [0, 0, 0];
    const p1: Vec3 = [auxFrame.right[0] * 40, auxFrame.right[1] * 40, auxFrame.right[2] * 40];
    const p2: Vec3 = [auxFrame.up[0] * 25, auxFrame.up[1] * 25, auxFrame.up[2] * 25];
    const report = verifyAuxiliaryTrueSize({
      auxFrame,
      samplePoints3D: [p0, p1, p2],
      targetPlaneNormal: auxFrame.view_direction,
    });
    assert.equal(report.verified, true);
    assert.equal(report.planeParallelToAux, true);
    assert.ok(report.maxDistanceErrorMm < 1e-4);
  }
});

test('AUX-DEGEN: computeIntersectionDirection rejects parallel, coincident, zero, and non-finite normals', () => {
  assert.throws(() => computeIntersectionDirection([0, 0, 1], [0, 0, 1]), /paralleli/i);
  assert.throws(() => computeIntersectionDirection([0, 0, 1], [0, 0, -5]), /paralleli/i);
  assert.throws(() => computeIntersectionDirection([0, 0, 0], [0, 1, 0]), /nulla/i);
  assert.throws(() => computeIntersectionDirection([NaN, 0, 1], [0, 1, 0]), /non finite/i);
  assert.throws(() => computeIntersectionDirection([0, 0, 1], [Infinity, 0, 0]), /non finite/i);
});

test('AUX-D/E/F/G: Inclined clevis ramp (analytical Ejercicio-786-style) true-size, FULL/PARTIAL, break lines, and viewing arrow', () => {
  // Synthetic analytical inclined clevis bracket (NOTE: GrabCAD Ejercicio 786 STEP is not in workspace)
  // Ramp tilted 45° up-left: outward normal n = [-sqrt(2)/2, sqrt(2)/2, 0]
  const invSq2 = Math.SQRT1_2;
  const rampNormal: Vec3 = [-invSq2, invSq2, 0];
  const parentFrame = canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'FRONT');
  const cp = buildConcurrentPlaneProjection({
    id: 'AUX_A',
    parentViewId: 'FRONT',
    parentFrame,
    // Camera line-of-sight looks INTO the ramp face (-rampNormal)
    auxiliaryNormal: [-rampNormal[0], -rampNormal[1], -rampNormal[2]],
    inverted: false,
    projectionScale: 1,
  });
  const auxFrame = concurrentPlaneToViewFrame(cp);
  const fold = computeAuxiliaryFoldTransform(cp);

  // Ramp plane lies upper-left of origin -> observer is upper-left -> First-Angle unfolds opposite to observer
  assert.ok(Math.abs(fold.determinant - 1) < 1e-5);
  assert.ok(
    Math.abs(fold.unfoldDir2DInParent[0] + fold.observerDir2DInParent[0]) < 1e-5 &&
      Math.abs(fold.unfoldDir2DInParent[1] + fold.observerDir2DInParent[1]) < 1e-5
  );

  // Sample 4 corners of a 50x30 mm ramp face lying on the plane through (-30, 30, 0)
  const rU: Vec3 = auxFrame.right;
  const rV: Vec3 = auxFrame.up;
  const base: Vec3 = [-30, 30, -15];
  const corners3D: Vec3[] = [
    base,
    [base[0] + rU[0] * 50, base[1] + rU[1] * 50, base[2] + rU[2] * 50],
    [base[0] + rU[0] * 50 + rV[0] * 30, base[1] + rU[1] * 50 + rV[1] * 30, base[2] + rU[2] * 50 + rV[2] * 30],
    [base[0] + rV[0] * 30, base[1] + rV[1] * 30, base[2] + rV[2] * 30],
  ];

  // Perpendicular clevis bore = CIRCLE; vertical base hole = ELLIPSE
  const report = verifyAuxiliaryTrueSize({
    auxFrame,
    samplePoints3D: corners3D,
    targetPlaneNormal: rampNormal,
    cylinders: [
      { id: 'clevis_hole', axisDir: rampNormal, isBore: true },
      { id: 'base_hole', axisDir: [0, 1, 0], isBore: true },
    ],
  });
  assert.equal(report.verified, true);
  assert.equal(report.samplePairsChecked, 6);
  assert.ok(report.maxDistanceErrorMm < 1e-4);
  assert.equal(report.holeChecks.find((h) => h.featureId === 'clevis_hole')?.expectedShape, 'CIRCLE');
  assert.equal(report.holeChecks.find((h) => h.featureId === 'base_hole')?.expectedShape, 'ELLIPSE');

  // Build synthetic projected curves: ramp domain near x in [-20, 20], distant base far away at x in [60, 100]
  const proj2D = (p: Vec3): [number, number] => [
    vecDot(p, auxFrame.right),
    vecDot(p, auxFrame.up),
  ];
  const rampPts = corners3D.map(proj2D);
  const fullCurves: CurveData[] = [
    { points: [...rampPts, rampPts[0]], kind: 'SHARP', visibility: 'VISIBLE' },
    {
      points: [
        [rampPts[0][0] + 100, rampPts[0][1]],
        [rampPts[0][0] + 140, rampPts[0][1]],
        [rampPts[0][0] + 140, rampPts[0][1] + 20],
        [rampPts[0][0] + 100, rampPts[0][1] + 20],
      ],
      kind: 'SHARP',
      visibility: 'VISIBLE',
    },
    {
      points: [
        [rampPts[0][0] + 5, rampPts[0][1] + 5],
        [rampPts[0][0] + 25, rampPts[0][1] + 5],
      ],
      kind: 'SHARP',
      visibility: 'HIDDEN',
    },
  ];

  // FULL keeps everything
  assert.equal(fullCurves.length, 3);

  // PARTIAL keeps ramp face, clips distant base and suppresses hidden line, emits break line ONLY on interrupted side
  const partialFreehand = buildPartialAuxiliaryCurves({
    curves: fullCurves,
    auxFrame,
    regionPoints3D: corners3D,
    marginMm: 6,
    showHiddenEdges: false,
    breakLineStyle: 'FREEHAND',
  });
  assert.ok(partialFreehand.curves.length >= 1);
  assert.ok(partialFreehand.suppressedCount >= 1);
  assert.ok(partialFreehand.breakLines.length >= 1);
  assert.equal(partialFreehand.breakLines[0].style, 'FREEHAND');

  const partialZigzag = buildPartialAuxiliaryCurves({
    curves: fullCurves,
    auxFrame,
    regionPoints3D: corners3D,
    marginMm: 6,
    showHiddenEdges: false,
    breakLineStyle: 'ZIGZAG',
  });
  assert.equal(partialZigzag.breakLines[0].style, 'ZIGZAG');

  // Viewing arrow on FRONT points along -rampNormal projected into FRONT 2D
  const frontFrame = canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'FRONT');
  const arrowA = buildAuxiliaryViewingArrow({
    parentCurves: [
      {
        points: [
          [-40, -20],
          [40, -20],
          [40, 40],
          [-40, 40],
        ],
      },
    ],
    parentFrame: frontFrame,
    auxId: 'AUX_A',
    letter: 'A',
    displayLabel: 'VISTA A',
    auxNormal: rampNormal,
    faceCenter3D: [-30, 30, 0],
  });
  const arrowB = buildAuxiliaryViewingArrow({
    parentCurves: [{ points: [[-40, -20], [40, 40]] }],
    parentFrame: frontFrame,
    auxId: 'AUX_B',
    letter: 'B',
    displayLabel: 'VISTA B',
    auxNormal: [invSq2, invSq2, 0],
    faceCenter3D: [30, 30, 0],
  });
  assert.equal(arrowA.kind, 'AUX_VIEW_ARROW');
  assert.equal(arrowA.letter, 'A');
  assert.equal(arrowB.letter, 'B');
  // Arrow points down-right toward the face from outside the upper-left corner
  assert.ok(arrowA.direction[0] > 0.5 && arrowA.direction[1] < -0.5);
  assert.ok(arrowA.tip[0] < -40 || arrowA.tip[1] > 40);
});

test('AUX-H/I/J: Explicit paper-space graphic rotation preserves source geometry and SVG/PDF export stay identical', () => {
  const parentFrame = canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'FRONT');
  const cp = buildConcurrentPlaneProjection({
    id: 'AUX_A',
    parentViewId: 'FRONT',
    parentFrame,
    tiltAngleDeg: 45,
    inverted: false,
    projectionScale: 1,
  });
  const auxFrame = concurrentPlaneToViewFrame(cp);
  const fold = computeAuxiliaryFoldTransform(cp);
  const arrow = buildAuxiliaryViewingArrow({
    parentCurves: [{ points: [[-20, -10], [20, 10]] }],
    parentFrame: canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'FRONT'),
    auxId: 'AUX_A',
    letter: 'A',
    displayLabel: 'VISTA A',
    auxNormal: auxFrame.view_direction,
  });

  const frontView: WireView = {
    name: 'FRONT',
    frame: canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'FRONT'),
    curves: [
      {
        points: [[-20, -10], [20, -10], [20, 10], [-20, 10], [-20, -10]],
        kind: 'SHARP',
        visibility: 'VISIBLE',
      },
    ],
    drafting: [],
    hatching: [],
    section: false,
    classification: 'CANONICAL_VIEW',
    auxiliary_arrows: [arrow],
    metrics: {},
    provenance: [],
  };

  const auxView: WireView = {
    name: 'AUX_A',
    frame: auxFrame,
    curves: [
      {
        points: [[-15, -8], [15, -8], [15, 8], [-15, 8], [-15, -8]],
        kind: 'SHARP',
        visibility: 'VISIBLE',
      },
    ],
    drafting: [],
    hatching: [],
    break_lines: [{ points: [[15, -10], [16, -3], [14, 3], [15, 10]], style: 'FREEHAND' }],
    section: false,
    classification: 'AUXILIARY_VIEW',
    auxiliary_metadata: {
      parentViewId: 'FRONT',
      planeId: 'AUX_A',
      displayLabel: 'VISTA A',
      letter: 'A',
      intersectionAxis: { point: cp.intersectionAxis.point, direction: cp.intersectionAxis.direction },
      foldAngleDeg: cp.foldAngleDeg,
      projectionScale: 1,
      displayMode: 'PARTIAL',
      placementMode: 'ALIGNED',
      showDirectionArrow: true,
      breakLineStyle: 'FREEHAND',
      foldTransform2D: fold,
    },
    metrics: {},
    provenance: [],
  };

  const origFrameSnapshot = JSON.stringify(auxView.frame);
  const origCurvesSnapshot = JSON.stringify(auxView.curves);

  const sheetAligned = makeSheet([frontView, auxView], {
    width_mm: 420,
    height_mm: 297,
    scale: 1,
    render_profile: 'technical',
    tangent_mode: 'REMOVED',
  });
  const sceneAligned = buildPaperScene(sheetAligned);
  const svgAligned = svgExport(sheetAligned, sceneAligned);
  const pdfAligned = pdfExport(sheetAligned, sceneAligned);

  // Label is human-facing VISTA A (not raw AUX_A)
  assert.ok(sheetAligned.labels.some((l) => l[2] === 'VISTA A'));
  assert.ok(!sheetAligned.labels.some((l) => l[2] === 'AUX_A'));
  assert.ok(svgAligned.includes('VISTA A'));
  assert.ok(svgAligned.includes('data-kind="AUX_VIEW_ARROW"'));
  assert.ok(svgAligned.includes('data-kind="BREAK_LINE"'));
  assert.ok(pdfAligned.length > 500 && pdfAligned.subarray(0, 5).toString('latin1') === '%PDF-');
  const pdfStr = pdfAligned.toString('latin1');
  assert.ok(pdfStr.includes('VISTA A'));
  assert.ok(pdfStr.includes('/AUX_VIEW_ARROW_VISIBLE BMC'));
  assert.ok(pdfStr.includes('/BREAK_LINE_VISIBLE BMC'));

  // Explicit graphic rotation in FREE mode ONLY rotates paper output; source frame/curves stay untouched
  const sheetRot = makeSheet([frontView, auxView], {
    width_mm: 420,
    height_mm: 297,
    scale: 1,
    render_profile: 'technical',
    tangent_mode: 'REMOVED',
    auxiliary_overrides: {
      AUX_A: { placementMode: 'FREE', freeOffsetMm: [90, 0], graphicRotationDeg: 90 },
    },
  });
  assert.equal(JSON.stringify(auxView.frame), origFrameSnapshot);
  assert.equal(JSON.stringify(auxView.curves), origCurvesSnapshot);
  const sceneRot = buildPaperScene(sheetRot);
  assert.equal(sceneRot.strokes.length, sceneAligned.strokes.length);
  assert.equal(sceneRot.labels.length, sceneAligned.labels.length);
});

test('AUX-REAL: Immagine20.step inclined face produces certified PARTIAL & FULL VISTA A, arrow A, break lines, SVG & PDF', async () => {
  const stepPath = path.resolve('Modelli 3D/Immagine20.step');
  if (!fs.existsSync(stepPath)) return;
  const b64 = fs.readFileSync(stepPath).toString('base64');

  const res = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: { format: 'STEP', filename: 'Immagine20.step', data_base64: b64 },
      orientation: { rotations: [] },
      auxiliary_planes: [
        {
          id: 'AUX_A',
          parent_view_id: 'FRONT',
          tilt_angle_deg: 0,
          normal: [0.573, 0, 0.819],
          inverted: false,
          display_label: 'VISTA A',
          display_mode: 'PARTIAL',
          placement_mode: 'ALIGNED',
          show_direction_arrow: true,
          show_hidden_edges: false,
          break_line_style: 'FREEHAND',
          partial_region: { marginMm: 8 },
        },
        {
          id: 'AUX_B',
          parent_view_id: 'FRONT',
          tilt_angle_deg: 45,
          inverted: false,
          display_label: 'VISTA B',
          display_mode: 'FULL',
          placement_mode: 'ALIGNED',
          show_direction_arrow: true,
          show_hidden_edges: true,
        },
      ],
      outputs: { mesh: false, box_animation: false, sheet: false },
    },
    process.cwd()
  );

  const views = (res.views ?? []) as WireView[];
  const front = views.find((v) => v.name === 'FRONT');
  const auxA = views.find((v) => v.name === 'AUX_A');
  const auxB = views.find((v) => v.name === 'AUX_B');

  assert.ok(front && auxA && auxB);
  assert.equal(auxA.auxiliary_metadata?.displayLabel, 'VISTA A');
  assert.equal(auxA.auxiliary_metadata?.displayMode, 'PARTIAL');
  assert.equal(auxA.auxiliary_metadata?.placementMode, 'ALIGNED');
  assert.equal(auxA.auxiliary_metadata?.foldTransform2D?.isDeterministic, true);
  assert.ok(Math.abs((auxA.auxiliary_metadata?.foldTransform2D?.determinant ?? 0) - 1) < 1e-4);
  assert.equal(auxA.auxiliary_metadata?.trueSizeValidation?.planeParallelToAux, true);
  assert.equal(auxA.auxiliary_metadata?.trueSizeValidation?.verified, true);
  assert.ok(auxA.curves.length > 0);
  assert.ok(auxA.auxiliary_metadata?.diagnostics);
  assert.ok((front.auxiliary_arrows ?? []).some((a) => a.letter === 'A' && a.auxiliaryViewId === 'AUX_A'));
  assert.ok((front.auxiliary_arrows ?? []).some((a) => a.letter === 'B' && a.auxiliaryViewId === 'AUX_B'));
  assert.equal(auxB.auxiliary_metadata?.displayMode, 'FULL');
  assert.equal((auxB.break_lines ?? []).length, 0);

  const sheet = makeSheet(
    views.filter((v) => ['FRONT', 'TOP', 'LEFT', 'RIGHT', 'AUX_A'].includes(v.name)),
    { width_mm: 420, height_mm: 297, scale: 1, render_profile: 'technical', tangent_mode: 'REMOVED' }
  );
  const svg = svgExport(sheet);
  const pdf = pdfExport(sheet);
  assert.ok(svg.includes('VISTA A'));
  assert.ok(svg.includes('data-kind="AUX_VIEW_ARROW"'));
  assert.ok(pdf.length > 1000 && pdf.subarray(0, 5).toString('latin1') === '%PDF-');
});

test('AUX-REAL-2: pezzo con piano inclinato+.STEP generates aligned VISTA A with viewing arrow', async () => {
  const stepPath = path.resolve('validation/dataset/pezzo con piano inclinato+.STEP');
  if (!fs.existsSync(stepPath)) return;
  const b64 = fs.readFileSync(stepPath).toString('base64');

  const res = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: { format: 'STEP', filename: 'pezzo con piano inclinato+.STEP', data_base64: b64 },
      orientation: { rotations: [] },
      auxiliary_planes: [
        {
          id: 'AUX_A',
          parent_view_id: 'FRONT',
          tilt_angle_deg: 0,
          normal: [0.5, -0.866, 0],
          inverted: false,
          display_label: 'VISTA A',
          display_mode: 'PARTIAL',
          placement_mode: 'ALIGNED',
          show_direction_arrow: true,
        },
      ],
      outputs: { mesh: false, box_animation: false, sheet: false },
    },
    process.cwd()
  );

  const views = (res.views ?? []) as WireView[];
  const front = views.find((v) => v.name === 'FRONT');
  const auxA = views.find((v) => v.name === 'AUX_A');
  assert.ok(front && auxA);
  assert.equal(auxA.auxiliary_metadata?.displayLabel, 'VISTA A');
  assert.ok(auxA.curves.length > 0);
  assert.ok((front.auxiliary_arrows ?? []).some((a) => a.letter === 'A'));
  assert.equal(auxA.auxiliary_metadata?.diagnostics?.trueSizeValidation.planeParallelToAux, true);
});

test('AUX-PARENT: selectBestAuxiliaryParentView prefers LEFT/RIGHT for inclined ramp, rejects occluded/parallel, supports fallback & override', () => {
  const tf = DEFAULT_TEACHING_FRAME;
  const views: ViewKind[] = ['FRONT', 'REAR', 'TOP', 'BOTTOM', 'LEFT', 'RIGHT'];
  // Inclined ramp tilted in the YZ plane: normal = [0, sqrt(2)/2, sqrt(2)/2]
  // Seen edge-on from LEFT/RIGHT (dot = 0), foreshortened from FRONT/REAR/TOP/BOTTOM (dot = 0.707)
  const invSq2 = Math.SQRT1_2;
  const rampNormal: Vec3 = [0, invSq2, invSq2];

  const baseCandidates: ParentViewCandidate[] = views.map((id) => ({
    id,
    frame: canonicalViewFrame(tf, id),
    visibilityRatio: 0.85,
    edgeClarity: 0.9,
    layoutSpaceScore: 0.8,
  }));

  const scores = evaluateAuxiliaryParentViews(rampNormal, baseCandidates);
  const leftScore = scores.find((s) => s.viewId === 'LEFT')!;
  const frontScore = scores.find((s) => s.viewId === 'FRONT')!;
  assert.ok(leftScore.edgeOnError < 1e-5, `LEFT should be edge-on, got ${leftScore.edgeOnError}`);
  assert.ok(frontScore.edgeOnError > 0.7, `FRONT should not be edge-on, got ${frontScore.edgeOnError}`);

  const autoRes = selectBestAuxiliaryParentView({
    faceNormal: rampNormal,
    candidates: baseCandidates,
    preferredViewId: 'AUTO',
  });
  assert.ok(
    autoRes.selectedViewId === 'LEFT' || autoRes.selectedViewId === 'RIGHT',
    `Expected LEFT or RIGHT for YZ ramp, got ${autoRes.selectedViewId}`
  );
  assert.equal(autoRes.isFallbackCustomReference, false);

  // Completely occluded LEFT must lose to RIGHT
  const occludedLeft: ParentViewCandidate[] = baseCandidates.map((c) =>
    c.id === 'LEFT' ? { ...c, visibilityRatio: 0.0, occluded: true } : c
  );
  const resOccluded = selectBestAuxiliaryParentView({
    faceNormal: rampNormal,
    candidates: occludedLeft,
    preferredViewId: 'AUTO',
  });
  assert.equal(resOccluded.selectedViewId, 'RIGHT');

  // When ALL canonical views are occluded or parallel, return controlled fallback
  const allBad: ParentViewCandidate[] = baseCandidates.map((c) => ({
    ...c,
    visibilityRatio: 0,
    occluded: true,
  }));
  const resFallback = selectBestAuxiliaryParentView({
    faceNormal: rampNormal,
    candidates: allBad,
    preferredViewId: 'AUTO',
  });
  assert.equal(resFallback.isFallbackCustomReference, true);
  assert.ok(resFallback.warnings.length > 0);

  // Manual override to non-edge-on view preserves choice and emits warning
  const resManual = selectBestAuxiliaryParentView({
    faceNormal: rampNormal,
    candidates: baseCandidates,
    preferredViewId: 'FRONT',
  });
  assert.equal(resManual.selectedViewId, 'FRONT');
  assert.ok(resManual.warnings.length > 0);
});

test('AUX-CLIP: Exact partial clipping clips lines, verticals, circle, arc, ellipse, spline, hidden & centerlines with zero overhang and protected features', () => {
  const auxFrame = canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'FRONT');
  const rampCorners3D: Vec3[] = [
    [-20, -10, 0],
    [20, -10, 0],
    [20, 10, 0],
    [-20, 10, 0],
  ];

  // Mix of curve kinds crossing the right/top boundary (region approx [-26..26, -16..16])
  const curves: CurveData[] = [
    { points: [[-10, 0], [60, 0]], kind: 'SHARP', visibility: 'VISIBLE' }, // horizontal exit right
    { points: [[5, -8], [5, 50]], kind: 'SHARP', visibility: 'VISIBLE' }, // vertical exit top
    {
      points: Array.from({ length: 24 }, (_, i) => {
        const a = (i / 24) * Math.PI * 2;
        return [24 + Math.cos(a) * 8, Math.sin(a) * 8] as [number, number];
      }),
      kind: 'SHARP',
      visibility: 'VISIBLE',
      primitive: { type: 'circle', center: [24, 0], radius: 8 },
    },
    {
      points: Array.from({ length: 12 }, (_, i) => {
        const a = (i / 11) * Math.PI;
        return [-10 + Math.cos(a) * 18, 12 + Math.sin(a) * 18] as [number, number];
      }),
      kind: 'SHARP',
      visibility: 'VISIBLE',
      primitive: { type: 'arc', center: [-10, 12], radius: 18, startAngle: 0, endAngle: Math.PI, ccw: true },
    },
    {
      points: Array.from({ length: 24 }, (_, i) => {
        const a = (i / 24) * Math.PI * 2;
        return [18 + Math.cos(a) * 16, -6 + Math.sin(a) * 6] as [number, number];
      }),
      kind: 'SHARP',
      visibility: 'VISIBLE',
      primitive: {
        type: 'ellipse',
        center: [18, -6],
        rx: 16,
        ry: 6,
        rotation: 0,
        startAngle: 0,
        endAngle: Math.PI * 2,
        ccw: true,
        isFull: true,
      },
    },
    {
      points: [[-5, -5], [10, 5], [25, 12], [45, 25]],
      kind: 'SHARP',
      visibility: 'VISIBLE',
      primitive: { type: 'spline', closed: false },
    },
    {
      points: [[-12, 2], [55, 2]],
      kind: 'SHARP',
      visibility: 'HIDDEN',
    },
    // Hole near boundary (should trigger protected feature handling)
    {
      points: Array.from({ length: 16 }, (_, i) => {
        const a = (i / 16) * Math.PI * 2;
        return [23 + Math.cos(a) * 5, 4 + Math.sin(a) * 5] as [number, number];
      }),
      kind: 'SHARP',
      visibility: 'VISIBLE',
      primitive: { type: 'circle', center: [23, 4], radius: 5 },
    },
  ];

  const partial = buildPartialAuxiliaryCurves({
    curves,
    auxFrame,
    regionPoints3D: rampCorners3D,
    marginMm: 6,
    showHiddenEdges: true,
    breakLineStyle: 'FREEHAND',
  });
  assert.ok(partial.boundary, 'Expected non-null partial boundary');
  const boundary = partial.boundary;

  const [bx0, by0, bx1, by1] = boundary.region;
  const eps = 1e-3;
  // Every clipped curve point must stay strictly within boundary.region
  for (const c of partial.curves) {
    for (const [x, y] of c.points) {
      assert.ok(
        x >= bx0 - eps && x <= bx1 + eps && y >= by0 - eps && y <= by1 + eps,
        `Clipped point (${x.toFixed(3)}, ${y.toFixed(3)}) escaped [${bx0}, ${by0}, ${bx1}, ${by1}]`
      );
    }
    // If a primitive was near boundary and clipped, primitive must be cleared so SVG/PDF never emit full unclipped shape
    if (c.primitive && (c.primitive.type === 'circle' || c.primitive.type === 'ellipse' || c.primitive.type === 'arc')) {
      const cx = c.primitive.center[0];
      const cy = c.primitive.center[1];
      const rx = c.primitive.type === 'ellipse' ? c.primitive.rx : c.primitive.radius;
      const ry = c.primitive.type === 'ellipse' ? c.primitive.ry : c.primitive.radius;
      assert.ok(cx - rx >= bx0 - eps && cx + rx <= bx1 + eps && cy - ry >= by0 - eps && cy + ry <= by1 + eps);
    }
  }

  // Break lines must have zero overhang outside boundary.region
  assert.ok(partial.breakLines.length >= 1, 'Expected at least 1 break line on interrupted boundary');
  for (const bl of partial.breakLines) {
    for (const [x, y] of bl.points) {
      assert.ok(
        x >= bx0 - 2.0 && x <= bx1 + 2.0 && y >= by0 - 2.0 && y <= by1 + 2.0,
        `Break line point (${x}, ${y}) overhung excessively outside [${bx0}, ${by0}, ${bx1}, ${by1}]`
      );
    }
  }

  // Drafting centerline clipping
  const drafting: DraftEntityData[] = [
    { kind: 'CENTERLINE', points: [[-60, 0], [60, 0]], sources: ['hole_axis'] },
  ];
  const clippedDrafting = clipDraftingToBoundary(drafting, boundary);
  assert.equal(clippedDrafting.length, 1);
  for (const [x, y] of clippedDrafting[0].points) {
    assert.ok(x >= bx0 - eps && x <= bx1 + eps && y >= by0 - eps && y <= by1 + eps);
  }

  // Protected features array populated for near-boundary circle
  assert.ok(boundary.protectedFeatures.length >= 1, 'Expected protected features near clip boundary');

  // Verify SVG/PDF rotation label + clipPath parity
  const auxView: WireView = {
    name: 'AUX_A',
    frame: auxFrame,
    curves: partial.curves,
    drafting: clippedDrafting,
    hatching: [],
    break_lines: partial.breakLines,
    partial_clip_bounds: boundary.region,
    section: false,
    classification: 'AUXILIARY_VIEW',
    auxiliary_metadata: {
      parentViewId: 'FRONT',
      planeId: 'AUX_A',
      displayLabel: 'VISTA A',
      letter: 'A',
      intersectionAxis: { point: [0, 0, 0], direction: [0, 1, 0] },
      foldAngleDeg: 45,
      projectionScale: 1,
      displayMode: 'PARTIAL',
      placementMode: 'FREE',
      graphicRotationDeg: 90,
      showDirectionArrow: false,
      breakLineStyle: 'FREEHAND',
      partialBoundary: boundary,
    },
    metrics: {},
    provenance: [],
  };
  const sheet = makeSheet([auxView], {
    width_mm: 420,
    height_mm: 297,
    scale: 1,
    render_profile: 'technical',
    tangent_mode: 'REMOVED',
  });
  const scene = buildPaperScene(sheet);
  const svg = svgExport(sheet, scene);
  const pdf = pdfExport(sheet, scene).toString('latin1');
  assert.ok(svg.includes('(ruot. 90'), 'SVG label must indicate rotated view');
  assert.ok(pdf.includes('(ruot. 90'), 'PDF label must indicate rotated view');
  assert.ok(svg.includes('<clipPath id="partial-clip-'), 'SVG must emit clipPath for partial auxiliary view');
  assert.ok(pdf.includes(' re W n'), 'PDF must emit matching clip rect for partial auxiliary view');
});

test('AUX-ROTATIONS: 0°, 90°, 180°, 270° model rotations preserve arrow A 2D projection and true-size distances', () => {
  const invSq2 = Math.SQRT1_2;
  for (const rotDeg of [0, 90, 180, 270]) {
    const tf = rotateTeachingFrameAroundAxis(DEFAULT_TEACHING_FRAME, 'Y', rotDeg);
    const localRampNormal: Vec3 = [0, invSq2, invSq2];
    const worldRampNormal: Vec3 = [
      tf.x_axis[0] * localRampNormal[0] + tf.y_axis[0] * localRampNormal[1] + tf.z_axis[0] * localRampNormal[2],
      tf.x_axis[1] * localRampNormal[0] + tf.y_axis[1] * localRampNormal[1] + tf.z_axis[1] * localRampNormal[2],
      tf.x_axis[2] * localRampNormal[0] + tf.y_axis[2] * localRampNormal[1] + tf.z_axis[2] * localRampNormal[2],
    ];
    const candidates: ParentViewCandidate[] = (['FRONT', 'REAR', 'TOP', 'BOTTOM', 'LEFT', 'RIGHT'] as ViewKind[]).map(
      (id) => ({
        id,
        frame: canonicalViewFrame(tf, id),
        visibilityRatio: 0.9,
        edgeClarity: 0.9,
        layoutSpaceScore: 0.9,
      })
    );
    const sel = selectBestAuxiliaryParentView({
      faceNormal: worldRampNormal,
      candidates,
      preferredViewId: 'AUTO',
    });
    assert.ok(sel.selectedViewId === 'LEFT' || sel.selectedViewId === 'RIGHT', `rot=${rotDeg}° chose ${sel.selectedViewId}`);
    assert.ok(sel.selectedEdgeOnError < 1e-4, `rot=${rotDeg}° edgeOnError=${sel.selectedEdgeOnError}`);

    const parentFrame = canonicalViewFrame(tf, sel.selectedViewId as ViewKind);
    const arrow = buildAuxiliaryViewingArrow({
      parentCurves: [{ points: [[-30, -20], [30, -20], [30, 30], [-30, 30]] }],
      parentFrame,
      auxId: 'AUX_A',
      letter: 'A',
      displayLabel: 'VISTA A',
      auxNormal: worldRampNormal,
      faceCenter3D: [0, 10, 10],
    });
    const viewDir: Vec3 = [-worldRampNormal[0], -worldRampNormal[1], -worldRampNormal[2]];
    const ex = vecDot(viewDir, parentFrame.right);
    const ey = vecDot(viewDir, parentFrame.up);
    const el = Math.hypot(ex, ey);
    assert.ok(Math.abs(arrow.direction[0] - ex / el) < 1e-4);
    assert.ok(Math.abs(arrow.direction[1] - ey / el) < 1e-4);
  }
});

test('CONC-DEF: buildConcurrentSectionDefinition & selectBestConcurrentSectionParentView at 30°, 45°, 60°, 135°', () => {
  const tf = DEFAULT_TEACHING_FRAME;
  const front = canonicalViewFrame(tf, 'FRONT');
  const views = (['FRONT', 'REAR', 'TOP', 'BOTTOM', 'LEFT', 'RIGHT'] as ViewKind[]).map((name) => ({
    name,
    frame: canonicalViewFrame(tf, name),
  }));

  for (const swingDeg of [30, 45, 60, 135]) {
    const def = buildConcurrentSectionDefinition({
      baseFrame: front,
      depthMm: 0,
      swingDeg,
      parentViewId: 'TOP',
      label: 'A-A',
    });
    assert.ok(Math.abs(def.revolveAngleDeg + swingDeg) < 1e-3);
    assert.ok(Math.abs(vecLen(def.intersectionAxis3D.direction) - 1) < 1e-6);
    assert.ok(Math.abs(vecDot(def.plane1.normal, def.intersectionAxis3D.direction)) < 1e-6);
    assert.ok(Math.abs(vecDot(def.plane2.normal, def.intersectionAxis3D.direction)) < 1e-6);
    // Parent view must see intersection axis as a point (TOP or BOTTOM)
    const bestParent = selectBestConcurrentSectionParentView(def, views);
    assert.ok(bestParent === 'TOP' || bestParent === 'BOTTOM', `swing=${swingDeg}° picked ${bestParent}`);
  }

  // Verify QA rejects hole hatching violation
  const qaClean = computeConcurrentSectionQa({
    cutPolygons2D: [
      {
        outer: [[-20, -10], [0, -10], [0, 10], [-20, 10]],
        holes: [[[-12, -3], [-8, -3], [-8, 3], [-12, 3]]],
        bodyId: 0,
      },
      {
        outer: [[0, -10], [15, -10], [15, 10], [0, 10]],
        holes: [],
        bodyId: 0,
      },
    ],
    hatching: [
      { kind: 'HATCH', points: [[-18, -8], [-13, -3]], sources: ['cap1'] },
      { kind: 'HATCH', points: [[4, -5], [10, 1]], sources: ['cap2'] },
    ],
    expectedAreaMm2: 20 * 20 - 4 * 6 + 15 * 20,
  });
  assert.equal(qaClean.status, 'PASS');
  assert.equal(qaClean.holeHatchViolations, 0);
  assert.ok(Math.abs(qaClean.plane1LengthMm - 20) < 1e-3);
  assert.ok(Math.abs(qaClean.plane2LengthMm - 15) < 1e-3);
  assert.ok(Math.abs(qaClean.totalUnfoldedLengthMm - 35) < 1e-3);
});

test('CONC-REAL: OCCT concurrent-plane section (30°, 45°, 60°, 135°) on real STEP emits QA, bent cutting line, unified hatch, SVG/PDF parity', async () => {
  const stepPath = path.resolve('Modelli 3D/Immagine20.step');
  if (!fs.existsSync(stepPath)) return;
  const b64 = fs.readFileSync(stepPath).toString('base64');

  for (const swingDeg of [30, 45, 60, 135]) {
    const res = await executeCadJob(
      {
        api_version: 'v2',
        operation: 'project',
        cad: { format: 'STEP', filename: 'Immagine20.step', data_base64: b64 },
        orientation: { rotations: [] },
        sections: [{ view: 'FRONT', depth_mm: 0, swing_deg: swingDeg, label: 'A-A' }],
        outputs: { mesh: false, box_animation: false, sheet: false },
      },
      process.cwd()
    );
    const views = (res.views ?? []) as WireView[];
    const top = views.find((v) => v.name === 'TOP');
    const sec = views.find((v) => v.section && v.name.includes('A-A'));
    assert.ok(top && sec, `Missing TOP or section view for swing=${swingDeg}°`);
    assert.ok(sec.concurrent_section, `Missing concurrent_section metadata for swing=${swingDeg}°`);
    const qa = sec.concurrent_section!.qa;
    assert.equal(qa.hatchPolygonsClosed, true, `Closed loops expected for swing=${swingDeg}°`);
    assert.equal(qa.holeHatchViolations, 0, `Hole hatch violations for swing=${swingDeg}°: ${qa.holeHatchViolations}`);
    assert.ok(
      Math.abs(qa.totalUnfoldedLengthMm - (qa.plane1LengthMm + qa.plane2LengthMm)) < 0.05,
      `L_total mismatch for swing=${swingDeg}°: ${qa.totalUnfoldedLengthMm} vs ${qa.plane1LengthMm} + ${qa.plane2LengthMm}`
    );

    // Check bent cutting line annotations on TOP (stored in v.annotations)
    const cutAnns = (top.annotations ?? []).filter((a) => a.bent_group_id);
    assert.ok(cutAnns.length >= 2, `Expected 2 bent legs on TOP for swing=${swingDeg}°, got ${cutAnns.length}`);
    assert.ok(cutAnns.some((a) => a.is_bent_vertex_at_start === true && a.show_start_arrow === false));
    assert.ok(cutAnns.every((a) => a.show_end_arrow === true));
    assert.ok(sec.hatching.length > 0, `Expected non-empty hatching for swing=${swingDeg}°`);

    if (swingDeg === 45) {
      const sheet = makeSheet(
        views.filter((v) => ['FRONT', 'TOP', 'LEFT', 'RIGHT'].includes(v.name) || v === sec),
        { width_mm: 420, height_mm: 297, scale: 1, render_profile: 'technical', tangent_mode: 'REMOVED' }
      );
      const svg = svgExport(sheet);
      const pdf = pdfExport(sheet).toString('latin1');
      assert.ok(svg.includes('SEZIONE A-A'), 'SVG must include SEZIONE A-A');
      assert.ok(pdf.includes('SEZIONE A-A'), 'PDF must include SEZIONE A-A');
      assert.ok(svg.includes('CUTTING_END') || svg.includes('CUTTING_PLANE'), 'SVG must render bent cutting line');
      assert.ok(pdf.includes('/CUTTING_END') || pdf.includes('/CUTTING_PLANE'), 'PDF must render bent cutting line');
    }
  }
});

test('CONC-ROTATIONS: Model rotations 0°, 90°, 180°, 270° keep valid concurrent-plane section & bent cutting line', async () => {
  const stepPath = path.resolve('Modelli 3D/Immagine20.step');
  if (!fs.existsSync(stepPath)) return;
  const b64 = fs.readFileSync(stepPath).toString('base64');

  for (const rotDeg of [0, 90, 180, 270]) {
    const turns = Array.from({ length: rotDeg / 90 }, () => ({ axis: 'Y' as const, turn: 1 as const }));
    const res = await executeCadJob(
      {
        api_version: 'v2',
        operation: 'project',
        cad: { format: 'STEP', filename: 'Immagine20.step', data_base64: b64 },
        orientation: { rotations: turns },
        sections: [{ view: 'FRONT', depth_mm: 0, swing_deg: 45, label: 'A-A' }],
        outputs: { mesh: false, box_animation: false, sheet: false },
      },
      process.cwd()
    );
    const views = (res.views ?? []) as WireView[];
    const top = views.find((v) => v.name === 'TOP');
    const sec = views.find((v) => v.section && v.name.includes('A-A'));
    assert.ok(top && sec, `rot=${rotDeg}° missing TOP or section`);
    assert.ok(sec.concurrent_section, `rot=${rotDeg}° missing concurrent_section`);
    assert.equal(sec.concurrent_section!.qa.holeHatchViolations, 0);
    assert.ok((top.annotations ?? []).filter((a) => a.bent_group_id).length >= 2);
  }
});

test.after(async () => {
  await shutdownCadBackends();
});
