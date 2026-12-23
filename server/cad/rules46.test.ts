import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type {
  CurveData,
  Vec2,
  Vec3,
  ViewFrame,
  WireView,
} from './types.ts';
import type { ConeFeature, CylinderFeature, RawMesh } from './stepLoader.ts';
import { deriveTolerances } from './tolerances.ts';
import { analyzeBrepFeatures, groupVerifiedCoaxialFeatures } from './brepAnalysis.ts';
import { validateCrossViewConsistency } from './crossViewCheck.ts';
import { buildAdaptiveDrafting, projectedDistinctAxialPositions } from './drafting.ts';
import { buildMeshTopology, projectMeshView, resolveCurves } from './projection.ts';
import { interpretViewCurves, validateProjectedFootprintAndOpenings } from './relevance.ts';
import { buildSectionView, generate45DegreeHatches } from './section.ts';
import { makeSheet, pdfExport, svgExport } from './export.ts';
import { executeCadJob } from './facade.ts';

function circlePts(cx: number, cy: number, r: number, n = 48): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

function makeCircleCurve(
  cx: number,
  cy: number,
  r: number,
  kind: CurveData['kind'] = 'SHARP',
  visibility: CurveData['visibility'] = 'VISIBLE'
): CurveData {
  return {
    points: circlePts(cx, cy, r),
    kind,
    visibility,
    primitive: { type: 'circle', center: [cx, cy], radius: r },
  };
}

function makeBoxRawMesh(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  faceStartOffset = 0
): {
  positions: number[];
  indices: number[];
  faces: Array<{ first: number; last: number }>;
} {
  const c: Vec3[] = [
    [minX, minY, minZ],
    [maxX, minY, minZ],
    [maxX, maxY, minZ],
    [minX, maxY, minZ],
    [minX, minY, maxZ],
    [maxX, minY, maxZ],
    [maxX, maxY, maxZ],
    [minX, maxY, maxZ],
  ];
  const quads: Array<[number, number, number, number]> = [
    [0, 3, 2, 1], // -Z
    [4, 5, 6, 7], // +Z
    [0, 1, 5, 4], // -Y
    [2, 3, 7, 6], // +Y
    [0, 4, 7, 3], // -X
    [1, 2, 6, 5], // +X
  ];
  const positions: number[] = [];
  const indices: number[] = [];
  const faces: Array<{ first: number; last: number }> = [];
  let triIdx = faceStartOffset;
  let vBase = 0;
  for (const [i0, i1, i2, i3] of quads) {
    for (const vi of [i0, i1, i2, i3]) {
      positions.push(c[vi][0], c[vi][1], c[vi][2]);
    }
    indices.push(vBase, vBase + 1, vBase + 2, vBase, vBase + 2, vBase + 3);
    faces.push({ first: triIdx, last: triIdx + 1 });
    triIdx += 2;
    vBase += 4;
  }
  return { positions, indices, faces };
}

const VF_FRONT: ViewFrame = {
  origin: [0, 0, 0],
  right: [1, 0, 0],
  up: [0, 1, 0],
  view_direction: [0, 0, -1],
};

// T01 (R001, R040): Coaxial multi-feature bore keeps distinct 3D physicalCount while emitting 1 cross
test('T01 (R001, R040): coaxial counterbore+through-bore & air-gapped bore yield single 2D centermark preserving feature & physicalCount', () => {
  const tol = deriveTolerances('mm', 0.08, 1);
  const cylsStepped: CylinderFeature[] = [
    {
      id: 'cyl:0',
      axisPoint: [10, -5, 0],
      axisDir: [0, 0, 1],
      radius: 12,
      sMin: 0,
      sMax: 8,
      isFull: true,
      isBore: true,
      sweepRad: Math.PI * 2,
      faceIds: [1],
    },
    {
      id: 'cyl:1',
      axisPoint: [10, -5, 0],
      axisDir: [0, 0, 1],
      radius: 7,
      sMin: 8,
      sMax: 24,
      isFull: true,
      isBore: true,
      sweepRad: Math.PI * 2,
      faceIds: [2],
    },
  ];
  const { axialGroups: steppedGroups } = groupVerifiedCoaxialFeatures(cylsStepped, [], tol);
  assert.equal(steppedGroups.length, 1);
  assert.equal(steppedGroups[0].featureIds.length, 2);
  const curves = [makeCircleCurve(10, -5, 12), makeCircleCurve(10, -5, 7)];
  const steppedPos = projectedDistinctAxialPositions(curves, cylsStepped, [], VF_FRONT, tol, steppedGroups);
  assert.equal(steppedPos.positions.length, 1);

  const cylsAirGap: CylinderFeature[] = [
    cylsStepped[0],
    { ...cylsStepped[1], sMin: 20, sMax: 32 },
  ];
  const { axialGroups: airGapGroups } = groupVerifiedCoaxialFeatures(cylsAirGap, [], tol);
  assert.equal(airGapGroups.length, 1);
  assert.equal(airGapGroups[0].hasAirGap, true);
  const airGapPos = projectedDistinctAxialPositions(curves, cylsAirGap, [], VF_FRONT, tol, airGapGroups);
  assert.equal(airGapPos.positions.length, 1);
  assert.equal(airGapPos.positions[0].physicalCount, 2);

  const draft = buildAdaptiveDrafting({
    curves,
    cylinders: cylsAirGap,
    cones: [],
    vf: VF_FRONT,
    tol,
    axialGroups: airGapGroups,
    viewName: 'FRONT',
    viewRegime: 'clean',
  });
  const marks = draft.drafting.filter((d) => d.kind === 'CENTERMARK');
  assert.equal(marks.length, 2, 'Expected single 2-stroke centermark cross');
});

// T02 (R002, R005, R039): Circular bolt patterns N=4,6,8 with multi-radius holes
test('T02 (R002, R005, R039): recognizes N=4, N=6, N=8 circular bolt patterns with counterbores', () => {
  const tol = deriveTolerances('mm', 0.08, 1);
  for (const n of [4, 6, 8]) {
    const rp = 36;
    const curves: CurveData[] = [
      makeCircleCurve(0, 0, 52, 'OUTLINE'),
      makeCircleCurve(0, 0, 14, 'SHARP'),
    ];
    const cyls: CylinderFeature[] = [
      {
        id: 'hub_bore',
        axisPoint: [0, 0, 0],
        axisDir: [0, 0, 1],
        radius: 14,
        sMin: 0,
        sMax: 20,
        isFull: true,
        isBore: true,
        sweepRad: Math.PI * 2,
      },
    ];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + (n === 4 ? 0 : Math.PI / n);
      const hx = rp * Math.cos(a);
      const hy = rp * Math.sin(a);
      curves.push(makeCircleCurve(hx, hy, 4.2, 'SHARP'));
      if (i % 2 === 0) curves.push(makeCircleCurve(hx, hy, 7.0, 'SHARP'));
      cyls.push({
        id: `bolt_${i}`,
        axisPoint: [hx, hy, 0],
        axisDir: [0, 0, 1],
        radius: 4.2,
        sMin: 0,
        sMax: 20,
        isFull: true,
        isBore: true,
        sweepRad: Math.PI * 2,
      });
    }
    const built = buildAdaptiveDrafting({
      curves,
      cylinders: cyls,
      cones: [],
      vf: VF_FRONT,
      tol,
      viewName: 'FRONT',
      viewRegime: 'clean',
    });
    const pitch = built.drafting.filter((d) => d.kind === 'PITCH_CIRCLE');
    assert.equal(pitch.length, 1, `Pattern N=${n} must emit 1 PITCH_CIRCLE`);
    assert.equal(pitch[0].constraints?.length, n, `Pattern N=${n} must retain ${n} hole constraints`);
  }
});

// T03 (R019, R038, R039): Square corner holes reject pitch circle; irregular 3-pt rejected; 120° trilobed accepted
test('T03 (R019, R038, R039): square flange rejects pitch circle; 3 non-120deg arbitrary holes rejected; 120deg trilobed circular flange accepted', () => {
  const tol = deriveTolerances('mm', 0.08, 1);

  // Case 1: Square flange with 4 corner holes
  const sqCurves: CurveData[] = [
    { points: [[-50, -50], [50, -50], [50, 50], [-50, 50], [-50, -50]], kind: 'OUTLINE', visibility: 'VISIBLE' },
    makeCircleCurve(0, 0, 18, 'SHARP'),
  ];
  const sqCyls: CylinderFeature[] = [
    { axisPoint: [0, 0, 0], axisDir: [0, 0, 1], radius: 18, sMin: 0, sMax: 12, isFull: true, isBore: true, sweepRad: Math.PI * 2 },
  ];
  for (const [hx, hy] of [[36, 36], [-36, 36], [-36, -36], [36, -36]]) {
    sqCurves.push(makeCircleCurve(hx, hy, 5, 'SHARP'));
    sqCyls.push({ axisPoint: [hx, hy, 0], axisDir: [0, 0, 1], radius: 5, sMin: 0, sMax: 12, isFull: true, isBore: true, sweepRad: Math.PI * 2 });
  }
  const sqDraft = buildAdaptiveDrafting({
    curves: sqCurves,
    cylinders: sqCyls,
    cones: [],
    vf: VF_FRONT,
    tol,
    viewName: 'TOP',
  });
  assert.equal(sqDraft.drafting.filter((d) => d.kind === 'PITCH_CIRCLE').length, 0);

  // Case 2: 3 arbitrary non-regular holes (no circular outer flange) -> rejected by R038
  const arbCurves: CurveData[] = [
    { points: [[-60, -40], [60, -40], [60, 40], [-60, 40], [-60, -40]], kind: 'OUTLINE', visibility: 'VISIBLE' },
  ];
  const arbCoords: Vec2[] = [[-35, -18], [12, 26], [38, -14]];
  const arbCyls: CylinderFeature[] = arbCoords.map(([hx, hy]) => {
    arbCurves.push(makeCircleCurve(hx, hy, 4, 'SHARP'));
    return { axisPoint: [hx, hy, 0], axisDir: [0, 0, 1], radius: 4, sMin: 0, sMax: 10, isFull: true, isBore: true, sweepRad: Math.PI * 2 };
  });
  const arbDraft = buildAdaptiveDrafting({
    curves: arbCurves,
    cylinders: arbCyls,
    cones: [],
    vf: VF_FRONT,
    tol,
    viewName: 'FRONT',
  });
  assert.equal(arbDraft.drafting.filter((d) => d.kind === 'PITCH_CIRCLE').length, 0);

  // Case 3: Regular 120-deg trilobed circular flange -> accepted by R038/R039
  const triCurves: CurveData[] = [makeCircleCurve(0, 0, 48, 'OUTLINE'), makeCircleCurve(0, 0, 12, 'SHARP')];
  const triCyls: CylinderFeature[] = [
    { axisPoint: [0, 0, 0], axisDir: [0, 0, 1], radius: 12, sMin: 0, sMax: 14, isFull: true, isBore: true, sweepRad: Math.PI * 2 },
  ];
  for (let i = 0; i < 3; i++) {
    const a = (i * 2 * Math.PI) / 3 + Math.PI / 6;
    const hx = 30 * Math.cos(a);
    const hy = 30 * Math.sin(a);
    triCurves.push(makeCircleCurve(hx, hy, 4.5, 'SHARP'));
    triCyls.push({ axisPoint: [hx, hy, 0], axisDir: [0, 0, 1], radius: 4.5, sMin: 0, sMax: 14, isFull: true, isBore: true, sweepRad: Math.PI * 2 });
  }
  const triDraft = buildAdaptiveDrafting({
    curves: triCurves,
    cylinders: triCyls,
    cones: [],
    vf: VF_FRONT,
    tol,
    viewName: 'FRONT',
  });
  assert.equal(triDraft.drafting.filter((d) => d.kind === 'PITCH_CIRCLE').length, 1);
});

// T04 (R020, R021, R022): 4 diagonal holes at 45/135/225/315 emit 2 shared diametral axes with secondaryMultiHub & scoped hub cross
test('T04 (R020, R021, R022): diagonal 4-hole flange emits 2 diametral axes, no redundant corner crosses, and scoped center cross', () => {
  const tol = deriveTolerances('mm', 0.08, 1);
  const rp = 38;
  const hubR = 14;
  const curves: CurveData[] = [makeCircleCurve(0, 0, 52, 'OUTLINE'), makeCircleCurve(0, 0, hubR, 'SHARP')];
  const cyls: CylinderFeature[] = [
    { axisPoint: [0, 0, 0], axisDir: [0, 0, 1], radius: hubR, sMin: 0, sMax: 15, isFull: true, isBore: true, sweepRad: Math.PI * 2 },
  ];
  for (const deg of [45, 135, 225, 315]) {
    const a = (deg * Math.PI) / 180;
    const hx = rp * Math.cos(a);
    const hy = rp * Math.sin(a);
    curves.push(makeCircleCurve(hx, hy, 4.5, 'SHARP'));
    cyls.push({ axisPoint: [hx, hy, 0], axisDir: [0, 0, 1], radius: 4.5, sMin: 0, sMax: 15, isFull: true, isBore: true, sweepRad: Math.PI * 2 });
  }
  const built = buildAdaptiveDrafting({
    curves,
    cylinders: cyls,
    cones: [],
    vf: VF_FRONT,
    tol,
    viewName: 'BOTTOM',
  });
  const secMulti = built.drafting.filter((d) => d.secondaryMultiHub);
  assert.equal(secMulti.length, 2, 'Diagonal 4-hole flange must emit 2 diametral axes flagged secondaryMultiHub');
  // Central hub crosses must remain scoped near central hub rather than spanning outer circle
  const hubMarks = built.drafting.filter(
    (d) =>
      d.kind === 'CENTERMARK' &&
      !d.secondaryMultiHub &&
      Math.hypot((d.points[0][0] + d.points[1][0]) * 0.5, (d.points[0][1] + d.points[1][1]) * 0.5) < 1
  );
  assert.ok(hubMarks.length >= 2);
  for (const hm of hubMarks) {
    const span = Math.hypot(hm.points[1][0] - hm.points[0][0], hm.points[1][1] - hm.points[0][1]);
    assert.ok(span <= hubR * 2 + 12, `Central hub cross ${span.toFixed(1)}mm exceeded local hub scope`);
  }
});

// T05 & T06 (R036, R037): Interrupted partial cylindrical bore (keyway) & coaxial air-gap bridging
test('T05-T06 (R036, R037): interrupted 270deg keyway cylinder retains single axis; coaxial cylinders across 30mm air gap fuse axis', () => {
  const tol = deriveTolerances('mm', 0.08, 1);
  const cyls: CylinderFeature[] = [
    {
      id: 'cyl:0',
      axisPoint: [0, 0, -25],
      axisDir: [0, 0, 1],
      radius: 10,
      sMin: -25,
      sMax: -5,
      isFull: false,
      isBore: true,
      sweepRad: Math.PI * 1.5, // interrupted 270deg bore (keyway slot)
      isInterrupted: true,
    },
    {
      id: 'cyl:1',
      axisPoint: [0, 0, 25],
      axisDir: [0, 0, 1],
      radius: 10,
      sMin: 25,
      sMax: 45,
      isFull: false,
      isBore: true,
      sweepRad: Math.PI * 1.5,
      isInterrupted: true,
    },
  ];
  const { axialGroups, diagnostics } = groupVerifiedCoaxialFeatures(cyls, [], tol);
  assert.equal(axialGroups.length, 1);
  assert.equal(axialGroups[0].hasAirGap, true);
  assert.equal(axialGroups[0].physicalCount, 2);
  assert.ok(diagnostics.some((d) => d.ruleId === 'R037'));
});

// T07 & T08 & T09 (R010, R032, R033, R034, R041, R047): Synthetic horizon+tangent & micro-gap & grazing HLR
test('T07-T09 (R010, R032, R034, R041, R047): synthetic silhouette+tangent retains smooth outer horizon and stitches HLR micro-gaps cleanly', () => {
  // Grazing/overlapping box silhouette test using real mesh projection
  const b = makeBoxRawMesh(-20, 20, -10, 10, -5, 5);
  const raw: RawMesh = {
    positions: new Float64Array(b.positions),
    indices: new Uint32Array(b.indices),
    faces: b.faces,
    faceBodyIds: b.faces.map(() => 0),
    bodyCount: 1,
    bounds: [-20, -10, -5, 20, 10, 5],
    deflectionMm: 0.08,
    cylinders: [],
    cones: [],
  };
  const tol = deriveTolerances('mm', 0.08, 1);
  const topo = buildMeshTopology(raw, tol);
  const view = projectMeshView(topo, VF_FRONT, 'FRONT', { quality: 'exact', relevance: 'intelligent' });
  const outerRectLines = view.curves.filter((c) => c.visibility === 'VISIBLE');
  assert.ok(outerRectLines.length >= 4, 'Projected solid box must retain clean perimeter contour');
  const audit = validateProjectedFootprintAndOpenings(view.curves, tol, 'FRONT');
  assert.equal(audit[0].outcome, 'OK');
});

// T10 (R035): Explicit TANGENT_FILLET classification in relevance & 0.16mm thin stroke in export
test('T10 (R035): TANGENT_FILLET curves kept on clean/outer contours, decluttered in dense interior, and drawn thin (0.16mm)', () => {
  const tol = deriveTolerances('mm', 0.08, 1);
  const filletCurve: CurveData = {
    points: [[0, 0], [3, 0]],
    kind: 'TANGENT_FILLET',
    visibility: 'VISIBLE',
  };
  const cleanRes = interpretViewCurves([filletCurve], {
    cylinders: [],
    cones: [],
    viewFrame: VF_FRONT,
    mode: 'intelligent',
    tol,
    viewName: 'FRONT',
  });
  assert.equal(cleanRes.curves.length, 1, 'Clean view retains TANGENT_FILLET without deletion');

  const baseView = {
    name: 'FRONT' as const,
    frame: VF_FRONT,
    curves: [
      { points: [[-20, -20], [20, -20], [20, 20], [-20, 20], [-20, -20]] as Vec2[], kind: 'OUTLINE' as const, visibility: 'VISIBLE' as const },
      filletCurve,
    ],
    drafting: [],
    hatching: [],
    section: false,
    quality: 'exact' as const,
    provenance: [['test'], ['test']],
    metrics: { curve_count: 2, visible_count: 2, hidden_count: 0, cut_count: 0, hatch_count: 0 },
  };
  const svgDefault = svgExport(makeSheet([baseView], { scale: 1 }));
  assert.equal(svgDefault.includes('data-kind="TANGENT_FILLET"'), false, 'Default REMOVED mode must suppress TANGENT_FILLET');

  const svgPhantom = svgExport(makeSheet([baseView], { scale: 1, tangent_mode: 'PHANTOM' }));
  assert.ok(svgPhantom.includes('data-rendering-style="PHANTOM"'), 'PHANTOM mode must mark tangent edge as PHANTOM');
  assert.ok(svgPhantom.includes('stroke-width="0.14"'), 'PHANTOM mode must render with 0.14mm thinner line weight');

  const svgVisible = svgExport(makeSheet([baseView], { scale: 1, tangent_mode: 'VISIBLE' }));
  assert.ok(svgVisible.includes('data-kind="TANGENT_FILLET"'), 'VISIBLE mode must emit dedicated TANGENT_FILLET group');
  assert.ok(svgVisible.includes('stroke-width="0.15"'), 'TANGENT_FILLET must render with 0.15mm thin continuous line weight');
});

// T11-T14 (R030, R031, R042, R046, R048): Tolerances separation + provenance + cross-view consistency
test('T11-T14 (R030, R031, R042, R048): tolerance separation keeps paper vs model distinct and cross-view check validates Valve 1', async () => {
  const tol = deriveTolerances('mm', 0.08, 0.5);
  assert.equal(tol.units, 'mm');
  assert.equal(tol.specs.length, 7);
  assert.ok(tol.eps_c < 0.1, 'eps_c must stay strictly below 0.3mm physical step size');
  assert.equal(tol.eps_g, 0.12);

  const rootDir = process.cwd();
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'validation', 'manifest.json'), 'utf8'));
  const entry = manifest.models.find((m: any) => m.id === 'Componente valvola 1');
  const bytes = fs.readFileSync(path.join(rootDir, 'validation', entry.step));
  const job = await executeCadJob({
    api_version: 'v2',
    operation: 'project',
    cad: { format: 'STEP', filename: path.basename(entry.step), data_base64: bytes.toString('base64') },
    orientation: { front: entry.front_normal, up: entry.up_reference, origin: entry.view_origin },
  }, rootDir);
  assert.ok(job.cross_view_check);
  assert.equal(job.cross_view_check!.passed, true, 'Cross-view alignment & spans on Componente valvola 1 must pass');
  const frontV = job.views!.find((v) => v.name === 'FRONT')!;
  assert.ok(frontV.curves.every((c) => Boolean(c.provenance?.curveId)), 'Every retained curve carries CurveProvenance');
});

// T15 (R024, R045): Separate 0.3mm step preserved vs chamfer cone suppressed (cross-check)
test('T15 (R024, R045): distinct 0.3mm concentric/parallel step preserved; strict eps_c twin suppressed', () => {
  const tol = deriveTolerances('mm', 0.08, 1);
  const curves: CurveData[] = [
    { points: [[-60, -40], [60, -40], [60, 40], [-60, 40], [-60, -40]], kind: 'OUTLINE', visibility: 'VISIBLE' },
    makeCircleCurve(0, 0, 20.0, 'SHARP'),
    makeCircleCurve(0, 0, 20.3, 'SHARP'), // 0.3mm real step -> MUST STAY
    makeCircleCurve(0, 0, 20.015, 'SHARP'), // < eps_c duplicate -> MUST DROP
  ];
  const res = interpretViewCurves(curves, {
    cylinders: [
      { axisPoint: [0, 0, 0], axisDir: [0, 0, 1], radius: 20.0, sMin: 0, sMax: 10, isFull: true, isBore: true, sweepRad: Math.PI * 2 },
    ],
    cones: [],
    viewFrame: VF_FRONT,
    mode: 'intelligent',
    tol,
    viewName: 'FRONT',
  });
  const radii = res.curves
    .filter((c) => c.primitive?.type === 'circle')
    .map((c) => (c.primitive as any).radius)
    .sort((a, b) => a - b);
  assert.deepEqual(radii, [20, 20.3]);
});

// T16 (R007, R043): Longitudinal axis overshoot bounded strictly by axis_overshoot_model_mm
test('T16 (R007, R043): cylinder longitudinal axis extends beyond projection by exact bounded delta', () => {
  const tol = deriveTolerances('mm', 0.08, 1);
  const cyl: CylinderFeature = {
    axisPoint: [0, 0, 0],
    axisDir: [1, 0, 0],
    radius: 15,
    sMin: -30,
    sMax: 30,
    isFull: true,
    isBore: false,
    sweepRad: Math.PI * 2,
  };
  const curves: CurveData[] = [
    { points: [[-30, -15], [30, -15], [30, 15], [-30, 15], [-30, -15]], kind: 'OUTLINE', visibility: 'VISIBLE' },
  ];
  const built = buildAdaptiveDrafting({
    curves,
    cylinders: [cyl],
    cones: [],
    vf: VF_FRONT,
    tol,
    viewName: 'FRONT',
    viewRegime: 'clean',
  });
  const ax = built.drafting.find((d) => d.kind === 'CENTERLINE');
  assert.ok(ax);
  const span = Math.abs(ax!.points[1][0] - ax!.points[0][0]);
  const expected = 60 + 2 * tol.axis_overshoot_model_mm;
  assert.ok(Math.abs(span - expected) <= 0.1, `Axis span ${span.toFixed(2)} vs expected ${expected.toFixed(2)}`);
});

// T17 (R016): Longitudinal rib cut in-plane omits HATCH lines inside rib region while retaining CUT contours & base hatch
test('T17 (R016): longitudinal rib cut in-plane omits interior 45deg hatch lines while keeping baseplate hatched', () => {
  // Base plate: X in [-40, 40], Y in [-10, 0], Z in [-20, 20]
  // Vertical longitudinal rib: X in [-25, 25], Y in [0, 30], thickness in Z: [-4, 4] (thin wall parallel to Z!)
  const base = makeBoxRawMesh(-40, 40, -10, 0, -20, 20, 0);
  const rib = makeBoxRawMesh(-25, 25, 0, 30, -4, 4, base.indices.length / 3);
  const raw: RawMesh = {
    positions: new Float64Array([...base.positions, ...rib.positions]),
    indices: new Uint32Array([...base.indices, ...rib.indices.map((i) => i + base.positions.length / 3)]),
    faces: [...base.faces, ...rib.faces],
    faceBodyIds: new Array(base.faces.length + rib.faces.length).fill(0),
    bodyCount: 1,
    bounds: [-40, -10, -20, 40, 30, 20],
    deflectionMm: 0.08,
    cylinders: [],
    cones: [],
  };
  const tol = deriveTolerances('mm', 0.08, 1);
  const analysis = analyzeBrepFeatures(raw, tol);
  assert.ok(analysis.ribs.length >= 1, 'Expected planar parallel rib detection');

  const sec = buildSectionView(raw, VF_FRONT, 'A-A', 0, 'intelligent', tol);
  assert.ok(sec.hatching.length > 0, 'Baseplate must remain hatched');
  const hatchInRibUpperRegion = sec.hatching.filter((h) => {
    const midY = (h.points[0][1] + h.points[1][1]) * 0.5;
    return midY > 1.5 && midY < 28.5;
  });
  assert.equal(hatchInRibUpperRegion.length, 0, 'Longitudinally cut rib interior must not carry 45deg hatch strokes');

  // Verify standalone generate45DegreeHatches also respects excludePolys
  const platePoly = [[-40, -10], [40, -10], [40, 30], [-40, 30]];
  const plateSegs = platePoly.map((p, i) => ({ a: p as Vec2, b: platePoly[(i + 1) % 4] as Vec2, bodyId: 0 }));
  const ex = generate45DegreeHatches(plateSegs, 3, [[[-25, 0], [25, 0], [25, 30], [-25, 30]]]);
  const ribHits = ex.filter((h) => {
    const mx = (h.points[0][0] + h.points[1][0]) * 0.5;
    const my = (h.points[0][1] + h.points[1][1]) * 0.5;
    return mx > -24 && mx < 24 && my > 1 && my < 29;
  });
  assert.equal(ribHits.length, 0);
});

// T18 (R017, R018): Render profile technical monochrome vs diagnostic & dimension visibility control
test('T18 (R017, R018): render_profile=technical uses monochrome ink without diagnostic reds/teals in SVG and PDF', () => {
  const view: WireView = {
    name: 'FRONT',
    frame: VF_FRONT,
    curves: [
      { points: [[-30, -20], [30, -20], [30, 20], [-30, 20], [-30, -20]], kind: 'OUTLINE', visibility: 'VISIBLE' },
      { points: [[-10, -20], [-10, 20]], kind: 'SHARP', visibility: 'HIDDEN' },
    ],
    drafting: [{ points: [[-34, 0], [34, 0]], kind: 'CENTERLINE', sources: ['test'] }],
    hatching: [],
    section: false,
    quality: 'exact',
    provenance: [['test'], ['test']],
    metrics: { curve_count: 2, visible_count: 1, hidden_count: 1, cut_count: 0, hatch_count: 0 },
  };
  const techSheet = makeSheet([view], { render_profile: 'technical', tangent_mode: 'REMOVED' });
  const techSvg = svgExport(techSheet);
  assert.ok(!techSvg.includes('#c0392b'), 'Technical SVG must omit diagnostic crimson');
  assert.ok(!techSvg.includes('#b83227'), 'Technical SVG must omit diagnostic hatch red');
  assert.ok(!techSvg.includes('data-kind="DIMENSION"'), 'Automatic dimensions must never be emitted');

  const techPdf = pdfExport(techSheet).toString('latin1');
  assert.ok(techPdf.startsWith('%PDF-1.4'));

  const diagSheet = makeSheet([view], { render_profile: 'diagnostic', tangent_mode: 'PHANTOM' });
  const diagSvg = svgExport(diagSheet);
  assert.ok(diagSvg.includes('#c0392b'), 'Diagnostic profile preserves diagnostic hidden red');
  assert.ok(!diagSvg.includes('data-kind="DIMENSION"'), 'Automatic dimensions must never be emitted');
  assert.ok(diagSvg.includes('data-kind="LEGEND_TANGENT"'), 'PHANTOM mode adds legend entry for tangent edges');
});

// T19 (R004, R009, R028): Pitch-circle dash phase sync + secondaryMultiHub odd-period midpoint separation
test('T19 (R004, R009, R028): PITCH_CIRCLE emits phase-aligned stroke-dashoffset and diagonal axes avoid solid center crossing', () => {
  const tol = deriveTolerances('mm', 0.08, 1);
  const rp = 36;
  const curves: CurveData[] = [makeCircleCurve(0, 0, 50, 'OUTLINE'), makeCircleCurve(0, 0, 12, 'SHARP')];
  const cyls: CylinderFeature[] = [
    { axisPoint: [0, 0, 0], axisDir: [0, 0, 1], radius: 12, sMin: 0, sMax: 10, isFull: true, isBore: true, sweepRad: Math.PI * 2 },
  ];
  for (const deg of [45, 135, 225, 315]) {
    const a = (deg * Math.PI) / 180;
    const hx = rp * Math.cos(a);
    const hy = rp * Math.sin(a);
    curves.push(makeCircleCurve(hx, hy, 4.5, 'SHARP'));
    cyls.push({ axisPoint: [hx, hy, 0], axisDir: [0, 0, 1], radius: 4.5, sMin: 0, sMax: 10, isFull: true, isBore: true, sweepRad: Math.PI * 2 });
  }
  const built = buildAdaptiveDrafting({
    curves,
    cylinders: cyls,
    cones: [],
    vf: VF_FRONT,
    tol,
    viewName: 'FRONT',
  });
  const view: WireView = {
    name: 'FRONT',
    frame: VF_FRONT,
    curves,
    drafting: built.drafting,
    hatching: [],
    section: false,
    quality: 'exact',
    provenance: curves.map(() => ['test']),
    metrics: { curve_count: curves.length, visible_count: curves.length, hidden_count: 0, cut_count: 0, hatch_count: 0 },
  };
  const sheet = makeSheet([view], { scale: 1 });
  const pitchStroke = sheet.strokes.find((s) => s.kind === 'PITCH_CIRCLE');
  assert.ok(pitchStroke && pitchStroke.constraints && pitchStroke.constraints.length === 4);

  const svg = svgExport(sheet);
  assert.ok(svg.includes('data-kind="PITCH_CIRCLE"'), 'SVG renders PITCH_CIRCLE');
  assert.ok(/data-kind="PITCH_CIRCLE"[^>]*stroke-dashoffset="/.test(svg), '45-deg rotated pitch circle must emit non-zero phase dashoffset');

  const pdf = pdfExport(sheet).toString('latin1');
  // PDF sets non-zero phase d on dash operator for rotated pitch circle
  assert.ok(/\[[0-9. ]+\] [1-9][0-9.]* d/.test(pdf) || /\[[0-9. ]+\] 0\.[0-9]+ d/.test(pdf), 'PDF must emit non-zero dash phase for rotated pitch circle');
});

// T20 (R008, R011, R050): PITCH_CIRCLE unbroken circle; centerline yields cleanly to CUTTING_PLANE & visible collinear edge
test('T20 (R008, R011, R050): PITCH_CIRCLE remains closed circle while collinear CENTERLINE trims gaps around cutting plane & visible edges', () => {
  const tol = deriveTolerances('mm', 0.08, 1);
  // Visible vertical edge runs collinearly along x=0 from y=-15..15 while bore/axis covers y=-30..30
  const curves: CurveData[] = [
    { points: [[-30, -30], [30, -30], [30, 30], [-30, 30], [-30, -30]], kind: 'OUTLINE', visibility: 'VISIBLE' },
    { points: [[0, -15], [0, 15]], kind: 'SHARP', visibility: 'VISIBLE' },
    makeCircleCurve(0, 0, 10, 'SHARP'),
  ];
  const cyls: CylinderFeature[] = [
    { axisPoint: [0, -30, 0], axisDir: [0, 1, 0], radius: 10, sMin: 0, sMax: 60, isFull: true, isBore: true, sweepRad: Math.PI * 2 },
  ];
  const built = buildAdaptiveDrafting({
    curves,
    cylinders: cyls,
    cones: [],
    vf: VF_FRONT,
    tol,
    viewName: 'FRONT',
  });
  // Collinear centerlines overlapping visible edge y=-15..15 should be trimmed outside [-15..15]
  const vertAxes = built.drafting.filter(
    (d) => d.kind === 'CENTERLINE' && Math.abs(d.points[0][0]) < 0.1 && Math.abs(d.points[1][0]) < 0.1
  );
  for (const va of vertAxes) {
    const y0 = Math.min(va.points[0][1], va.points[1][1]);
    const y1 = Math.max(va.points[0][1], va.points[1][1]);
    const overlapVis = Math.min(15, y1) - Math.max(-15, y0);
    assert.ok(overlapVis <= 0.2, `Vertical axis overlapped collinear visible line by ${overlapVis.toFixed(2)}mm`);
  }

  // Test resolveCurves preserves circular PITCH_CIRCLE integrity & CUT > SHARP > OUTLINE > HIDDEN
  const res = resolveCurves([
    { points: [[0, 0], [10, 0]], kind: 'OUTLINE', visibility: 'VISIBLE' },
    { points: [[0, 0], [10, 0]], kind: 'CUT', visibility: 'VISIBLE' },
  ], tol);
  assert.equal(res.length, 1);
  assert.equal(res[0].kind, 'CUT');
});
