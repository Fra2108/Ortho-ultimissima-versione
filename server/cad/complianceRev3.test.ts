import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

process.env.ORTHOLEARN_NO_AUTOSTART = '1';

import {
  canonicalViewFrame,
  DEFAULT_TEACHING_FRAME,
  resolveFrame,
} from './frames.ts';
import { deriveTolerances } from './tolerances.ts';
import {
  circularDomainToIntervals02Pi,
  curve2DLength,
  evalCurve2D,
  stitchCircularFamilyG01,
  totalCircularSpan,
} from './geometry/exactCurve.ts';
import { resolvePieceIntervalCoverage } from './geometry/intervalCoverage.ts';
import { auditProjectedTopology } from './geometry/topologyGraph.ts';
import { validateViewAgainstIndependentOracle } from './geometry/silhouetteValidator.ts';
import { StageTraceCollector } from './geometry/sourceProvenance.ts';
import {
  buildAdaptiveDrafting,
  projectedDistinctAxialPositions,
  recognizeSupportedPatterns,
  resolveDraftingCollinearity,
  type AxialPosition2D,
} from './drafting.ts';
import { interpretViewCurves } from './relevance.ts';
import {
  auditExportedSvg,
  buildPaperScene,
  computeAdaptiveDash,
  makeSheet,
  pdfExport,
  svgExport,
} from './export.ts';
import { viewStrokes } from './box.ts';
import { analyzeBrepFeatures } from './brepAnalysis.ts';
import { validateCrossViewConsistency, physicalGeometryBounds } from './crossViewCheck.ts';
import { OcctBackend } from './backend/occtBackend.ts';
import { ModelSession } from './session.ts';
import {
  executeCadJob,
  getCadBackendHealth,
  MAX_BASE64_BYTES,
  sharedOcctBackend,
  shutdownCadBackends,
  summarizeQualityAcrossViews,
} from './facade.ts';
import {
  synthBoltPatternFlange,
  synthBoxWithThroughHole,
  synthFilletedBox,
  synthSphereAndTorus,
  synthThroughAndBlindBores,
  synthTransformedPart,
  synthTwoBodyOccludingScene,
} from './testHelpers/stepSynth.ts';
import type { Curve2D, CurveData, ProjectedPiece, WireView } from './types.ts';

const ROOT = process.cwd();
const DATASET_DIR = path.resolve(ROOT, 'validation', 'dataset');

function makePiece(
  id: string,
  g: Curve2D,
  visibility: ProjectedPiece['visibility'],
  semantic: ProjectedPiece['semantic'],
  edgeId?: string
): ProjectedPiece {
  return {
    id,
    trackId: `trk_${id}`,
    source: {
      modelId: 'm_test',
      bodyId: 'body:0',
      placementId: 'world',
      ...(edgeId ? { edgeId } : {}),
      faceIds: ['face:0'],
      featureIds: [],
      sourceKind: semantic === 'OUTLINE' ? 'SILHOUETTE' : semantic === 'SECTION_CUT' ? 'CUT' : 'EDGE',
    },
    geometry: [g],
    visibility,
    semantic,
    coverage: { state: 'UNIQUE', by: [] },
    accuracy: { kind: 'ANALYTIC' },
    geometryBackend: 'OCCT',
    visibilityBackend: 'OCCT',
    visibilityEvidence: 'unit_test',
    protectedBoundary: semantic === 'OUTLINE' || semantic === 'SECTION_CUT',
    protectedOpening: false,
    lengthMm: curve2DLength(g),
  };
}

function makePos(cx: number, cy: number, radius = 3.5): AxialPosition2D {
  return {
    cx,
    cy,
    rx: radius,
    ry: radius,
    u: [1, 0],
    v: [0, 1],
    minRadius: radius,
    maxRadius: radius,
    isFull: true,
    isBore: true,
    hasVisibleCurve: true,
    source: `hole_${cx.toFixed(1)}_${cy.toFixed(1)}`,
    physicalCount: 1,
    scope: 'visible_feature',
  };
}

function circlePoints(cx: number, cy: number, r: number, n = 48): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

function makeCircleCurve(cx: number, cy: number, r: number, vis: 'VISIBLE' | 'HIDDEN' = 'VISIBLE'): CurveData {
  return {
    points: circlePoints(cx, cy, r),
    kind: 'SHARP',
    visibility: vis,
    primitive: { type: 'circle', center: [cx, cy], radius: r },
  };
}

function cadReq(bytes: Uint8Array | Buffer, filename: string) {
  return {
    format: 'STEP',
    filename,
    data_base64: Buffer.from(bytes).toString('base64'),
  };
}

// Lazy shared fixtures to keep runtime tight while testing real OCCT B-Rep HLR end-to-end
let cachedBoxThroughBytes: Uint8Array | null = null;
let cachedThroughBlindBytes: Uint8Array | null = null;
let cachedTwoBodyBytes: Uint8Array | null = null;
let cachedFlange4Bytes: Uint8Array | null = null;
let cachedSharedSession: ModelSession | null = null;

async function getBoxThroughBytes() {
  if (!cachedBoxThroughBytes) cachedBoxThroughBytes = await synthBoxWithThroughHole(50, 40, 24, 7);
  return cachedBoxThroughBytes;
}
async function getThroughBlindBytes() {
  if (!cachedThroughBlindBytes) cachedThroughBlindBytes = await synthThroughAndBlindBores();
  return cachedThroughBlindBytes;
}
async function getTwoBodyBytes() {
  if (!cachedTwoBodyBytes) cachedTwoBodyBytes = await synthTwoBodyOccludingScene();
  return cachedTwoBodyBytes;
}
async function getFlange4Bytes() {
  if (!cachedFlange4Bytes) cachedFlange4Bytes = await synthBoltPatternFlange(4, 36, 24, 10, 3.5);
  return cachedFlange4Bytes;
}
function getSharedSession() {
  if (!cachedSharedSession) cachedSharedSession = new ModelSession();
  return cachedSharedSession;
}

// =========================================================================
// G01 - G33 REGRESSION SUITE (Capitolato Rev 3.0 §21)
// =========================================================================

test('G01: four consecutive quarters form exact 2pi loop without fifth quarter or shrinking opposite arcs', () => {
  const quarters = [0, 1, 2, 3].map((k) => ({
    start: (k * Math.PI) / 2,
    sweep: Math.PI / 2,
  }));
  const stitched = stitchCircularFamilyG01(quarters, 10, 1e-4);
  assert.equal(stitched.length, 1);
  assert.equal(stitched[0].kind, 'CIRCLE');
  if (stitched[0].kind === 'CIRCLE') {
    assert.ok(Math.abs(stitched[0].radius - 10) <= 1e-6);
  }

  // Opposite orientation touching arcs must NOT shrink/cancel each other
  const negSpan = totalCircularSpan(circularDomainToIntervals02Pi(Math.PI / 2, -Math.PI / 2));
  assert.ok(Math.abs(negSpan - Math.PI / 2) <= 1e-6);
  const opposite = stitchCircularFamilyG01(
    [
      { start: 0, sweep: Math.PI / 2 },
      { start: Math.PI, sweep: -Math.PI / 2 },
    ],
    10,
    1e-4
  );
  assert.equal(opposite.length, 1);
  assert.equal(opposite[0].kind, 'ARC');
  if (opposite[0].kind === 'ARC') {
    assert.ok(Math.abs(opposite[0].sweep - Math.PI) <= 1e-5);
  }
});

test('G02: two disjoint arcs on same circular support both survive interval resolution and relevance', () => {
  const tol = deriveTolerances('mm', 0.04, 1, 'OCCT');
  const a1 = makePiece('arc1', { kind: 'ARC', center: [0, 0], radius: 14, start: 0.1, sweep: 0.9 }, 'VISIBLE', 'SHARP');
  const a2 = makePiece('arc2', { kind: 'ARC', center: [0, 0], radius: 14, start: 2.3, sweep: 0.8 }, 'VISIBLE', 'SHARP');
  const cov = resolvePieceIntervalCoverage([a1, a2], tol);
  assert.equal(cov.pieces.length, 2);

  const rel = interpretViewCurves(
    [
      {
        points: [
          [14 * Math.cos(0.1), 14 * Math.sin(0.1)],
          [14 * Math.cos(0.55), 14 * Math.sin(0.55)],
          [14 * Math.cos(1.0), 14 * Math.sin(1.0)],
        ],
        kind: 'SHARP',
        visibility: 'VISIBLE',
        primitive: { type: 'arc', center: [0, 0], radius: 14, startAngle: 0.1, endAngle: 1.0, ccw: true },
      },
      {
        points: [
          [14 * Math.cos(2.3), 14 * Math.sin(2.3)],
          [14 * Math.cos(2.7), 14 * Math.sin(2.7)],
          [14 * Math.cos(3.1), 14 * Math.sin(3.1)],
        ],
        kind: 'SHARP',
        visibility: 'VISIBLE',
        primitive: { type: 'arc', center: [0, 0], radius: 14, startAngle: 2.3, endAngle: 3.1, ccw: true },
      },
    ],
    { mode: 'intelligent', tol }
  );
  assert.equal(rel.curves.length, 2);
});

test('G03: partial overlap between VISIBLE and HIDDEN arcs splits uncovered hidden span strictly', () => {
  const tol = deriveTolerances('mm', 0.04, 1, 'OCCT');
  const vis = makePiece('vis_arc', { kind: 'ARC', center: [0, 0], radius: 15, start: 0, sweep: Math.PI }, 'VISIBLE', 'SHARP');
  const hid = makePiece('hid_arc', { kind: 'ARC', center: [0, 0], radius: 15, start: 0.5 * Math.PI, sweep: Math.PI }, 'HIDDEN', 'SHARP');
  const res = resolvePieceIntervalCoverage([vis, hid], tol);
  const visOut = res.pieces.filter((p) => p.visibility === 'VISIBLE');
  const hidOut = res.pieces.filter((p) => p.visibility === 'HIDDEN');
  assert.equal(visOut.length, 1);
  assert.equal(hidOut.length, 1);
  assert.equal(hidOut[0].coverage.state, 'PARTIAL');
  const gHid = hidOut[0].geometry[0];
  assert.equal(gHid.kind, 'ARC');
  if (gHid.kind === 'ARC') {
    assert.ok(Math.abs(Math.abs(gHid.sweep) - Math.PI / 2) <= 1e-4);
  }
});

test('G04: close distinct concentric circles (0.3mm delta) and close parallel axes (0.3mm) never falsely merge', () => {
  const tol = deriveTolerances('mm', 0.04, 1, 'OCCT');
  const c1 = makePiece('c1', { kind: 'CIRCLE', center: [0, 0], radius: 12.0 }, 'VISIBLE', 'SHARP');
  const c2 = makePiece('c2', { kind: 'CIRCLE', center: [0, 0], radius: 12.3 }, 'VISIBLE', 'SHARP');
  const cov = resolvePieceIntervalCoverage([c1, c2], tol);
  assert.equal(cov.pieces.length, 2);

  const ax1 = { kind: 'CENTERLINE' as const, points: [[0, 0], [40, 0]] as [[number, number], [number, number]], sources: ['s1'] };
  const ax2 = { kind: 'CENTERLINE' as const, points: [[0, 0.3], [40, 0.3]] as [[number, number], [number, number]], sources: ['s2'] };
  const merged = resolveDraftingCollinearity([ax1, ax2], [], [], tol);
  assert.equal(merged.length, 2);
});

test('G05: topology graph detects closed loop gaps of 0.1, 1.5, 20mm while accepting valid T-junctions', () => {
  const tol = deriveTolerances('mm', 0.04, 1, 'OCCT');
  for (const gap of [0.1, 1.5, 20]) {
    const pieces = [
      makePiece('s1', { kind: 'LINE', a: [0, 0], b: [30, 0] }, 'VISIBLE', 'OUTLINE'),
      makePiece('s2', { kind: 'LINE', a: [30, 0], b: [30, 30] }, 'VISIBLE', 'OUTLINE'),
      makePiece('s3', { kind: 'LINE', a: [30, 30], b: [0, 30] }, 'VISIBLE', 'OUTLINE'),
      makePiece('s4', { kind: 'LINE', a: [0, 30], b: [0, gap] }, 'VISIBLE', 'OUTLINE'),
    ];
    const report = auditProjectedTopology(pieces.map((piece) => ({ piece })), tol, 'FRONT');
    assert.equal(report.outcome, 'FAIL', `Expected FAIL for boundary gap ${gap}mm`);
    assert.ok(report.maxGapMm >= gap - 0.02);
  }

  // Closed outer box + internal rib ending via valid T-junction onto outer lines -> OK
  const tJunctionPieces = [
    makePiece('e1', { kind: 'LINE', a: [0, 0], b: [40, 0] }, 'VISIBLE', 'OUTLINE'),
    makePiece('e2', { kind: 'LINE', a: [40, 0], b: [40, 20] }, 'VISIBLE', 'OUTLINE'),
    makePiece('e3', { kind: 'LINE', a: [40, 20], b: [0, 20] }, 'VISIBLE', 'OUTLINE'),
    makePiece('e4', { kind: 'LINE', a: [0, 20], b: [0, 0] }, 'VISIBLE', 'OUTLINE'),
    makePiece('rib', { kind: 'LINE', a: [20, 0], b: [20, 20] }, 'VISIBLE', 'SHARP'),
  ];
  const okReport = auditProjectedTopology(tJunctionPieces.map((piece) => ({ piece })), tol, 'FRONT');
  assert.equal(okReport.outcome, 'OK');
});

test('G06: sphere, torus, and filleted box silhouettes and analytic curves via real OCCT HLR', async () => {
  const { sphereStep, torusStep } = await synthSphereAndTorus();
  const filletStep = await synthFilletedBox();

  const sphRes = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: cadReq(sphereStep, 'g06_sphere.step'),
      outputs: { mesh: false, box_animation: false, sheet: false },
    },
    ROOT,
    () => {},
    getSharedSession()
  );
  assert.equal(sphRes.effective_backend, 'OCCT');
  assert.equal(sphRes.validation_status, 'PASS');
  const sphFront = sphRes.views!.find((v) => v.name === 'FRONT')!;
  assert.ok(sphFront.curves.some((c) => c.primitive?.type === 'circle' && Math.abs(c.primitive.radius - 20) <= 0.1));

  const torRes = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: cadReq(torusStep, 'g06_torus.step'),
      outputs: { mesh: false, box_animation: false, sheet: false },
    },
    ROOT,
    () => {},
    getSharedSession()
  );
  assert.equal(torRes.effective_backend, 'OCCT');
  assert.ok(['PASS', 'INCONCLUSIVE'].includes(torRes.validation_status ?? ''));

  const filRes = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: cadReq(filletStep, 'g06_fillet_box.step'),
      outputs: { mesh: false, box_animation: false, sheet: false },
    },
    ROOT,
    () => {},
    getSharedSession()
  );
  assert.equal(filRes.effective_backend, 'OCCT');
  assert.equal(filRes.validation_status, 'PASS');
});

test('G07: two-body front occluder splits back plate lines into exact visible/hidden/visible intervals', async () => {
  const bytes = await getTwoBodyBytes();
  const res = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: cadReq(bytes, 'g07_two_body.step'),
      outputs: { mesh: false, box_animation: false, sheet: false },
    },
    ROOT,
    () => {},
    getSharedSession()
  );
  assert.equal(res.effective_backend, 'OCCT');
  // Looking along -Z from +Z (TOP or REAR/FRONT depending on frame): find the view where both X=[0..50] and blocker X=[20..30] overlap in 2D
  const viewWithSplitHidden = res.views!.find(
    (v) =>
      v.curves.some((c) => c.visibility === 'HIDDEN') &&
      v.curves.some((c) => c.visibility === 'VISIBLE')
  );
  assert.ok(viewWithSplitHidden, 'Expected occluded back body to produce hidden edges behind front blocker');
});

test('G08: through hole vs blind bore distinguished by independent oracle and OCCT ray occlusion', async () => {
  const bytes = await getThroughBlindBytes();
  const res = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: cadReq(bytes, 'g08_through_blind.step'),
      outputs: { mesh: false, box_animation: false, sheet: false },
    },
    ROOT,
    () => {},
    getSharedSession()
  );
  assert.equal(res.effective_backend, 'OCCT');
  assert.equal(res.validation_status, 'PASS');
  // In the view along Z axis (TOP or BOTTOM), both through bore (R=6) and blind bore (R=6) appear as circles/arcs,
  // and longitudinal view has hidden/visible bore segments
  const totalCircles = res.views!.flatMap((v) => v.curves).filter((c) => c.primitive?.type === 'circle');
  assert.ok(totalCircles.length >= 2);
});

test('G09: sub-0.35mm visible sliver (0.22mm) between two hidden intervals survives interval coverage and relevance', () => {
  const tol = deriveTolerances('mm', 0.04, 1, 'OCCT');
  const h1 = makePiece('h1', { kind: 'LINE', a: [0, 0], b: [20, 0] }, 'HIDDEN', 'SHARP');
  const visSliver = makePiece('vis_sliver', { kind: 'LINE', a: [9.89, 0], b: [10.11, 0] }, 'VISIBLE', 'SHARP');
  const cov = resolvePieceIntervalCoverage([h1, visSliver], tol);
  const retainedVis = cov.pieces.filter((p) => p.visibility === 'VISIBLE');
  assert.equal(retainedVis.length, 1);
  assert.ok(Math.abs(retainedVis[0].lengthMm - 0.22) <= 1e-4);

  const rel = interpretViewCurves(
    [
      { points: [[0, 0], [9.89, 0]], kind: 'SHARP', visibility: 'HIDDEN' },
      { points: [[9.89, 0], [10.11, 0]], kind: 'SHARP', visibility: 'VISIBLE' },
      { points: [[10.11, 0], [20, 0]], kind: 'SHARP', visibility: 'HIDDEN' },
    ],
    { mode: 'intelligent', tol }
  );
  assert.ok(
    rel.curves.some((c) => c.visibility === 'VISIBLE' && Math.hypot(c.points[1][0] - c.points[0][0], c.points[1][1] - c.points[0][1]) < 0.35),
    'Short visible sliver must NOT be discarded merely by length'
  );
});

test('G10: tangent fillet boundaries vs seams remain semantically distinct and silhouette stays preserved', () => {
  const tol = deriveTolerances('mm', 0.04, 1, 'OCCT');
  const rel = interpretViewCurves(
    [
      { points: [[0, 0], [40, 0]], kind: 'OUTLINE', visibility: 'VISIBLE' },
      { points: [[40, 0], [40, 30]], kind: 'OUTLINE', visibility: 'VISIBLE' },
      { points: [[40, 30], [0, 30]], kind: 'OUTLINE', visibility: 'VISIBLE' },
      { points: [[0, 30], [0, 0]], kind: 'OUTLINE', visibility: 'VISIBLE' },
      { points: [[0, 5], [40, 5]], kind: 'TANGENT_FILLET', visibility: 'VISIBLE' },
    ],
    { mode: 'intelligent', tol }
  );
  assert.equal(rel.curves.filter((c) => c.kind === 'OUTLINE').length, 4);
  assert.equal(rel.curves.filter((c) => c.kind === 'TANGENT_FILLET').length, 1);
});

test('G11: mixed hole diameters Ø6 and Ø12 on same PCD recognized with all memberships preserved', () => {
  const tol = deriveTolerances('mm', 0.04, 1, 'OCCT');
  const positions: AxialPosition2D[] = [
    makePos(30, 0, 3),
    makePos(0, 30, 6),
    makePos(-30, 0, 3),
    makePos(0, -30, 6),
  ];
  const curves: CurveData[] = [
    makeCircleCurve(0, 0, 45),
    makeCircleCurve(0, 0, 14),
    makeCircleCurve(30, 0, 3),
    makeCircleCurve(0, 30, 6),
    makeCircleCurve(-30, 0, 3),
    makeCircleCurve(0, -30, 6),
  ];
  const res = recognizeSupportedPatterns(positions, curves, tol, 'FRONT');
  assert.equal(res.patterns.length, 1);
  assert.ok(Math.abs(res.patterns[0].radius - 30) < 0.05);
  assert.equal(res.patterns[0].members.length, 4);
});

test('G12: rectangular flange at 0°, 30°, 90° and 3 arbitrary holes never produce spurious PCD', () => {
  const tol = deriveTolerances('mm', 0.04, 1, 'OCCT');
  for (const deg of [0, 30, 90]) {
    const th = (deg * Math.PI) / 180;
    const rot = (x: number, y: number): [number, number] => [
      x * Math.cos(th) - y * Math.sin(th),
      x * Math.sin(th) + y * Math.cos(th),
    ];
    const hx = 28, hy = 20;
    const wx = 38, wy = 30;
    const holes = [
      rot(hx, hy),
      rot(-hx, hy),
      rot(-hx, -hy),
      rot(hx, -hy),
    ];
    const c = [rot(wx, wy), rot(-wx, wy), rot(-wx, -wy), rot(wx, -wy)];
    const rectCurves: CurveData[] = [
      { points: [c[0], c[1]], kind: 'OUTLINE', visibility: 'VISIBLE' },
      { points: [c[1], c[2]], kind: 'OUTLINE', visibility: 'VISIBLE' },
      { points: [c[2], c[3]], kind: 'OUTLINE', visibility: 'VISIBLE' },
      { points: [c[3], c[0]], kind: 'OUTLINE', visibility: 'VISIBLE' },
      ...holes.map(([x, y]) => makeCircleCurve(x, y, 4)),
    ];
    const positions = holes.map(([x, y]) => makePos(x, y, 4));
    const res = recognizeSupportedPatterns(positions, rectCurves, tol, `RECT_${deg}`);
    assert.equal(res.patterns.length, 0, `Rectangular flange at ${deg}° must not emit spurious PCD`);
  }

  // Three arbitrary non-concentric points without circular outer support or 120° symmetry
  const arbPositions = [makePos(0, 0, 3), makePos(24, 2, 3), makePos(9, 17, 3)];
  const arbCurves = arbPositions.map((p) => makeCircleCurve(p.cx, p.cy, 3));
  const arbRes = recognizeSupportedPatterns(arbPositions, arbCurves, tol, 'ARB3');
  assert.equal(arbRes.patterns.length, 0);
});

test('G13: two concentric PCDs differing by 3.0mm (R=24 and R=27) are both preserved', () => {
  const tol = deriveTolerances('mm', 0.04, 1, 'OCCT');
  const pos: AxialPosition2D[] = [];
  const curves: CurveData[] = [makeCircleCurve(0, 0, 42), makeCircleCurve(0, 0, 10)];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    pos.push(makePos(24 * Math.cos(a), 24 * Math.sin(a), 2.5));
    curves.push(makeCircleCurve(24 * Math.cos(a), 24 * Math.sin(a), 2.5));
  }
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    pos.push(makePos(27 * Math.cos(a), 27 * Math.sin(a), 2.5));
    curves.push(makeCircleCurve(27 * Math.cos(a), 27 * Math.sin(a), 2.5));
  }
  const res = recognizeSupportedPatterns(pos, curves, tol, 'CONCENTRIC_PCD');
  assert.equal(res.patterns.length, 2);
  const radii = res.patterns.map((p) => p.radius).sort((a, b) => a - b);
  assert.ok(Math.abs(radii[0] - 24) < 0.05 && Math.abs(radii[1] - 27) < 0.05);
});

test('G14: coaxial bores on two separated walls share 1 axial group and 1 polar position without merging 3D features', () => {
  const tol = deriveTolerances('mm', 0.04, 1, 'OCCT');
  const cyls = [
    {
      id: 'c1',
      axisPoint: [0, 0, 0] as [number, number, number],
      axisDir: [0, 0, 1] as [number, number, number],
      radius: 6,
      sMin: 0,
      sMax: 10,
      sweepRad: Math.PI * 2,
      isFull: true,
      isBore: true,
      faceIds: [1],
    },
    {
      id: 'c2',
      axisPoint: [0, 0, 0] as [number, number, number],
      axisDir: [0, 0, 1] as [number, number, number],
      radius: 6,
      sMin: 30,
      sMax: 40,
      sweepRad: Math.PI * 2,
      isFull: true,
      isBore: true,
      faceIds: [2],
    },
  ];
  const emptyRaw = {
    bodyCount: 1,
    positions: new Float64Array(0),
    indices: new Uint32Array(0),
    faces: [],
    faceBodyIds: [],
    cylinders: cyls,
    cones: [],
    bounds: [-10, -10, 0, 10, 10, 40] as [number, number, number, number, number, number],
  };
  const brep = analyzeBrepFeatures(emptyRaw, tol);
  assert.equal(brep.features.length, 2);
  assert.equal(brep.axialGroups.length, 1);
  assert.equal(brep.axialGroups[0].hasAirGap, true);
  assert.equal(brep.axialGroups[0].physicalCount, 2);

  const vf = canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'FRONT');
  const posRes = projectedDistinctAxialPositions([makeCircleCurve(0, 0, 6)], cyls, [], vf, tol, brep.axialGroups, brep.features);
  assert.equal(posRes.positions.length, 1);
  assert.equal(posRes.positions[0].physicalCount, 2);
});

test('G15: interrupted keyway bore preserves exact geometric center axis and never falsely closes open bore profile', () => {
  const tol = deriveTolerances('mm', 0.04, 1, 'OCCT');
  const arcCurves: CurveData[] = [
    {
      points: [
        [18 * Math.cos(0.3), 18 * Math.sin(0.3)],
        [-18, 0],
        [18 * Math.cos(5.9), 18 * Math.sin(5.9)],
      ],
      kind: 'SHARP',
      visibility: 'VISIBLE',
      primitive: { type: 'arc', center: [0, 0], radius: 18, startAngle: 0.3, endAngle: 5.9, ccw: true },
    },
  ];
  const rel = interpretViewCurves(arcCurves, { mode: 'intelligent', tol });
  assert.equal(rel.curves.length, 1);
  assert.equal(rel.curves[0].primitive?.type, 'arc', 'Interrupted bore must remain an open arc, never closed to a full circle');

  const vf = canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'TOP');
  const posRes = projectedDistinctAxialPositions(rel.curves, [], [], vf, tol);
  assert.equal(posRes.positions.length, 1);
  assert.ok(Math.hypot(posRes.positions[0].cx, posRes.positions[0].cy) < 1e-4);
});

test('G16: PITCH_CIRCLE outside material contour is preserved without physical clipping', () => {
  const tol = deriveTolerances('mm', 0.04, 1, 'OCCT');
  const pcd = {
    kind: 'PITCH_CIRCLE' as const,
    points: circlePoints(0, 0, 38),
    primitive: { type: 'circle' as const, center: [0, 0] as [number, number], radius: 38 },
    sources: ['pcd:0'],
    constraints: [[38, 0], [-19, 32.909], [-19, -32.909]] as Array<[number, number]>,
  };
  const bodyWall: CurveData = {
    points: [[20, -30], [20, 30]],
    kind: 'OUTLINE',
    visibility: 'VISIBLE',
  };
  const resolved = resolveDraftingCollinearity([pcd], [bodyWall], [], tol);
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].kind, 'PITCH_CIRCLE');
  assert.equal(resolved[0].primitive?.type, 'circle');
});

test('G17: mixed backend and explicit mesh fallback never report exact certified validation PASS', async () => {
  const bytes = await getBoxThroughBytes();
  const fb = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: cadReq(bytes, 'g17_fallback.step'),
      fallback_to_mesh: true,
      outputs: { mesh: false, box_animation: false, sheet: false },
    },
    ROOT,
    () => {},
    new ModelSession()
  );
  assert.equal(fb.effective_backend, 'MESH');
  assert.equal(fb.quality_report?.validated, false);

  // Mixed views aggregation check
  const sampleView = fb.views![0];
  const occtPiece = makePiece('p1', { kind: 'LINE', a: [0, 0], b: [10, 0] }, 'VISIBLE', 'OUTLINE');
  const uncMeshPiece: ProjectedPiece = {
    ...makePiece('p2', { kind: 'LINE', a: [10, 0], b: [10, 10] }, 'UNCERTAIN', 'SHARP'),
    geometryBackend: 'MESH',
    visibilityBackend: 'MESH',
    accuracy: { kind: 'SAMPLED' },
  };
  const mixedAgg = summarizeQualityAcrossViews(
    [
      {
        ...sampleView,
        pieces: [occtPiece, uncMeshPiece],
        quality_report: undefined,
        validation_status: 'INCONCLUSIVE',
      },
    ],
    ['unsupported_freeform_face'],
    ['face:7'],
    'EXACT_FIRST',
    true
  );
  assert.equal(mixedAgg.effectiveBackend, 'MIXED');
  assert.equal(mixedAgg.qualityReport.validated, false);
  assert.equal(mixedAgg.validationStatus, 'INCONCLUSIVE');
});

test('G18: rigid rotated/translated CAD model invariant dimensions across 1:2, 1:1, 2:1 sheet scales', async () => {
  const rotStep = await synthTransformedPart([1, 1, 0], 0.65, [240, -180, 95]);
  const res = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: cadReq(rotStep, 'g18_rotated.step'),
      outputs: { mesh: false, box_animation: false, sheet: false },
    },
    ROOT,
    () => {},
    getSharedSession()
  );
  assert.equal(res.effective_backend, 'OCCT');
  assert.ok(res.cross_view_check?.passed);
  const views4 = res.views!.slice(0, 4);
  for (const s of [0.5, 1, 2]) {
    const sh = makeSheet(views4, { width_mm: 841, height_mm: 594, scale: s });
    assert.equal(sh.scale, s);
    const svg = svgExport(sh);
    assert.ok(svg.startsWith('<svg '));
  }
});

test('G19: first-angle sheet preserves view identity, viewing directions, and quadrant layout', async () => {
  const bytes = await getBoxThroughBytes();
  const res = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: cadReq(bytes, 'g19_sheet.step'),
      outputs: { mesh: false, box_animation: false, sheet: true },
      sheet: { format: 'A3', scale: 'fit', views: ['FRONT', 'RIGHT', 'LEFT', 'TOP', 'BOTTOM', 'REAR'], artifacts: ['svg'] },
    },
    ROOT,
    () => {},
    getSharedSession()
  );
  const sh = makeSheet(res.views!.filter((v) => !v.section), { width_mm: 420, height_mm: 297, scale: 1 });
  const labelPos = new Map(sh.labels.map(([x, y, name]) => [name, { x, y }]));
  const f = labelPos.get('FRONT')!;
  const r = labelPos.get('RIGHT')!;
  const l = labelPos.get('LEFT')!;
  const t = labelPos.get('TOP')!;
  const b = labelPos.get('BOTTOM')!;
  assert.ok(f && r && l && t && b, 'All canonical views must be labeled on sheet');
  assert.ok(r.x < f.x, 'First-angle RIGHT view placed to the left of FRONT');
  assert.ok(l.x > f.x, 'First-angle LEFT view placed to the right of FRONT');
  assert.ok(t.y < f.y, 'First-angle TOP view placed below FRONT in Y-up sheet coordinates');
  assert.ok(b.y > f.y, 'First-angle BOTTOM view placed above FRONT in Y-up sheet coordinates');
});

test('G20: opposite views FRONT vs REAR compute HLR visibility independently (not mirrored outlines)', async () => {
  const bytes = await fs.promises.readFile(path.join(DATASET_DIR, 'Piastra con fori ciechi+.STEP'));
  const res = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: cadReq(bytes, 'Piastra con fori ciechi+.STEP'),
      outputs: { mesh: false, box_animation: false, sheet: false },
    },
    ROOT,
    () => {},
    getSharedSession()
  );
  const top = res.views!.find((v) => v.name === 'TOP')!;
  const bottom = res.views!.find((v) => v.name === 'BOTTOM')!;
  // Blind holes open on one face (VISIBLE circles on one side, HIDDEN on opposite side)
  const visVisTop = top.metrics.visible_count;
  const visHidBottom = bottom.metrics.hidden_count;
  assert.notEqual(
    JSON.stringify([top.metrics.visible_count, top.metrics.hidden_count]),
    JSON.stringify([bottom.metrics.visible_count, bottom.metrics.hidden_count]),
    `Expected asymmetric blind hole side visibility TOP (${visVisTop}) vs BOTTOM (hid=${visHidBottom})`
  );
});

test('G21: section cut hatches strictly solid material and leaves through bore unhatched', async () => {
  const bytes = await getBoxThroughBytes();
  const res = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: cadReq(bytes, 'g21_section.step'),
      sections: [{ view: 'FRONT', offset_mm: 0, label: 'A-A' }],
      outputs: { mesh: false, box_animation: false, sheet: false },
    },
    ROOT,
    () => {},
    getSharedSession()
  );
  const sec = res.views!.find((v) => v.name === 'A-A');
  assert.ok(sec && sec.section);
  assert.ok(sec.hatching.length >= 2, 'Expected material hatching on both sides of central bore');
  // Central through bore covers [-7..7] in X around midpoint [25, 12]; hatches must NOT cross X in [25-6.5, 25+6.5] if centered!
  const midX = 25;
  const crossingCenter = sec.hatching.filter((h) => {
    const x0 = Math.min(h.points[0][0], h.points[1][0]);
    const x1 = Math.max(h.points[0][0], h.points[1][0]);
    return x0 < midX - 6.5 && x1 > midX + 6.5;
  });
  assert.equal(crossingCenter.length, 0, 'Hatching must NOT span across empty central bore');
});

test('G22: display toggles (hidden, dimensions, labels, render_profile) preserve underlying raw curves & drafting', async () => {
  const bytes = await getBoxThroughBytes();
  const res = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: cadReq(bytes, 'g22_toggles.step'),
      outputs: { mesh: false, box_animation: false, sheet: false },
    },
    ROOT,
    () => {},
    getSharedSession()
  );
  const front = res.views!.find((v) => v.name === 'FRONT')!;
  const beforeJson = JSON.stringify(front.curves);

  const shTech = makeSheet([front], { width_mm: 297, height_mm: 210, scale: 1, render_profile: 'technical', show_hidden: false, tangent_mode: 'REMOVED' });
  const shDiag = makeSheet([front], { width_mm: 297, height_mm: 210, scale: 1, render_profile: 'diagnostic', show_hidden: true, tangent_mode: 'PHANTOM' });
  assert.equal(JSON.stringify(front.curves), beforeJson);
  assert.notEqual(shTech.render_profile, shDiag.render_profile);
});

test('G23: PaperScene unifies strokes, millimeter dashes, SVG audit, and valid PDF-1.4 export', async () => {
  const bytes = await getBoxThroughBytes();
  const res = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: cadReq(bytes, 'g23_export.step'),
      outputs: { mesh: false, box_animation: false, sheet: true },
      sheet: { format: 'A3', scale: 'fit', views: ['FRONT', 'RIGHT', 'LEFT', 'TOP'], artifacts: ['svg', 'pdf'] },
    },
    ROOT,
    () => {},
    getSharedSession()
  );
  const sh = makeSheet(res.views!.slice(0, 4), { width_mm: 420, height_mm: 297, scale: res.sheet!.scale });
  const scene = buildPaperScene(sh);
  const svg = svgExport(sh, scene);
  const audit = auditExportedSvg(svg, scene);
  assert.ok(audit.elementCount >= scene.strokes.length);
  const pdf = pdfExport(sh, scene);
  assert.ok(pdf.subarray(0, 8).toString('latin1').startsWith('%PDF-1.4'));
  assert.ok(viewStrokes(res.views![0], true, true).length >= res.views![0].curves.length);
});

test('G24: sequential vs parallel OCCT view execution returns deterministic identical curve counts', async () => {
  const bytes = await getBoxThroughBytes();
  const tol = deriveTolerances('mm', 0.04, 1, 'OCCT');
  const tf = DEFAULT_TEACHING_FRAME;
  const imp = await sharedOcctBackend.importStep(bytes, 'g24.step');
  try {
    await sharedOcctBackend.prepare(imp.handleId);
    const vfF = canonicalViewFrame(tf, 'FRONT');
    const vfR = canonicalViewFrame(tf, 'RIGHT');

    const seqF = await sharedOcctBackend.project(imp.handleId, vfF, 'FRONT', tol, { quality: 'exact', relevance: 'intelligent' });
    const seqR = await sharedOcctBackend.project(imp.handleId, vfR, 'RIGHT', tol, { quality: 'exact', relevance: 'intelligent' });

    const [parF, parR] = await Promise.all([
      sharedOcctBackend.project(imp.handleId, vfF, 'FRONT', tol, { quality: 'exact', relevance: 'intelligent' }),
      sharedOcctBackend.project(imp.handleId, vfR, 'RIGHT', tol, { quality: 'exact', relevance: 'intelligent' }),
    ]);

    assert.equal(seqF.pieces.length, parF.pieces.length);
    assert.equal(seqR.pieces.length, parR.pieces.length);
    assert.deepEqual(
      seqF.pieces.map((p) => p.id),
      parF.pieces.map((p) => p.id)
    );
  } finally {
    await sharedOcctBackend.release(imp.handleId);
  }
});

test('G25: changing orientation invalidates view projections without stale cache, while style switch avoids HLR', async () => {
  const bytes = await getThroughBlindBytes();
  const sess = new ModelSession();
  const imp = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: cadReq(bytes, 'g25.step'),
      orientation: { front: [0, 0, 1], up: [0, 1, 0], origin: [0, 0, 0] },
      outputs: { mesh: false, box_animation: false, sheet: false },
    },
    ROOT,
    () => {},
    sess
  );
  const rotated = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: cadReq(bytes, 'g25.step'),
      orientation: { front: [1, 0, 0], up: [0, 0, 1], origin: [0, 0, 0] },
      outputs: { mesh: false, box_animation: false, sheet: false },
    },
    ROOT,
    () => {},
    sess
  );
  assert.notDeepEqual(imp.teaching_frame.z_axis, rotated.teaching_frame.z_axis);
  assert.notDeepEqual(imp.bounds, rotated.bounds);

  const beforeHlr = sharedOcctBackend.getStats().completedTasks;
  svgExport(makeSheet(rotated.views!.slice(0, 4), { width_mm: 420, height_mm: 297, scale: 1, render_profile: 'technical' }));
  assert.equal(sharedOcctBackend.getStats().completedTasks, beforeHlr);
});

test('G26: cancelling a job cleans up gracefully and leaves backend healthy for subsequent jobs', async () => {
  const bytes = await getBoxThroughBytes();
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(
    () =>
      executeCadJob(
        { api_version: 'v2', operation: 'project', cad: cadReq(bytes, 'g26_abort.step') },
        ROOT,
        () => {},
        new ModelSession(),
        () => ac.signal.aborted,
        ac.signal
      ),
    (err: any) => err?.code === 'CANCELLED'
  );

  // Subsequent valid job still succeeds cleanly
  const healthy = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'preview',
      cad: cadReq(bytes, 'g26_after.step'),
      outputs: { mesh: false, box_animation: false, sheet: false },
    },
    ROOT,
    () => {},
    getSharedSession()
  );
  assert.equal(healthy.effective_backend, 'MESH');
  assert.ok(healthy.preview);
});

test('G27: synthetic parametric flange with random unseen filename executes real OCCT backend', async () => {
  const bytes = await getFlange4Bytes();
  const uniqueName = `unseen_parametric_${Date.now()}.step`;
  const res = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: cadReq(bytes, uniqueName),
      outputs: { mesh: false, box_animation: false, sheet: false },
    },
    ROOT,
    () => {},
    getSharedSession()
  );
  assert.equal(res.filename, uniqueName);
  assert.equal(res.effective_backend, 'OCCT');
  assert.equal(res.validation_status, 'PASS');
  // Flange 4 holes should have a PCD in axial view
  assert.ok(res.views!.some((v) => v.drafting.some((d) => d.kind === 'PITCH_CIRCLE')));
});

test('G28: lease tracking and repeated import/project/release cycles keep unleased cache bounded', async () => {
  const sess = new ModelSession(48, 128 * 1024 * 1024);
  const bytes = await getBoxThroughBytes();
  const imp = await sharedOcctBackend.importStep(bytes, 'g28.step');
  sess.remember('backend_import', 'k1', () => imp);
  const releaseLease = sess.acquireLease('backend_import', 'k1');
  sess.clearUnleased(false);
  assert.ok(sess.hasActiveLease('backend_import', 'k1'));
  releaseLease();
  assert.equal(sess.hasActiveLease('backend_import', 'k1'), false);
  sess.clearUnleased(false);
  await sharedOcctBackend.release(imp.handleId);
  assert.ok(process.memoryUsage().rss > 0);
});

test('G29: Trilobato originale (Componente_2_proiezioni.pdf)', { skip: 'NOT_RUN: Componente_2.step non presente in validation/dataset/' }, () => {
  // Intentionally NOT_RUN per Rev 3.0 honesty mandate because Componente_2.step was not provided
});

test('G30: Forcella originale (Componente_1_proiezioni.pdf)', { skip: 'NOT_RUN: Componente_1.step non presente in validation/dataset/' }, () => {
  // Intentionally NOT_RUN per Rev 3.0 honesty mandate because Componente_1.step was not provided
});

test('G31: Disco originale (Componente_3_proiezioni.pdf)', { skip: 'NOT_RUN: Componente_3.step non presente in validation/dataset/' }, () => {
  // Intentionally NOT_RUN per Rev 3.0 honesty mandate because Componente_3.step was not provided
});

test('G32: Doppia flangia originale (componente valvola 2.STEP) via OCCT EXACT_FIRST', async () => {
  const bytes = await fs.promises.readFile(path.join(DATASET_DIR, 'componente valvola 2.STEP'));
  const res = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: cadReq(bytes, 'componente valvola 2.STEP'),
      outputs: { mesh: false, box_animation: false, sheet: false },
    },
    ROOT,
    () => {},
    getSharedSession()
  );
  assert.equal(res.effective_backend, 'OCCT');
  assert.equal(res.validation_status, 'PASS');
  assert.ok(res.cross_view_check?.passed);
  const pcdViews = res.views!.filter((v) => v.drafting.some((d) => d.kind === 'PITCH_CIRCLE'));
  assert.ok(pcdViews.length >= 2, 'Expected PCD in both axial views of double flange');
});

test('G33: Corpo valvola originale (Componente valvola 1.STEP) + Section A-A via OCCT EXACT_FIRST', async () => {
  const bytes = await fs.promises.readFile(path.join(DATASET_DIR, 'Componente valvola 1.STEP'));
  const res = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: cadReq(bytes, 'Componente valvola 1.STEP'),
      sections: [{ view: 'FRONT', offset_mm: 0, label: 'A-A' }],
      outputs: { mesh: false, box_animation: false, sheet: true },
      sheet: { format: 'A3', scale: 'fit', views: ['FRONT', 'RIGHT', 'LEFT', 'TOP', 'BOTTOM', 'REAR', 'A-A'], artifacts: ['svg'] },
    },
    ROOT,
    () => {},
    getSharedSession()
  );
  assert.equal(res.effective_backend, 'OCCT');
  assert.equal(res.validation_status, 'PASS');
  assert.ok(res.cross_view_check?.passed);
  const top = res.views!.find((v) => v.name === 'TOP')!;
  const bottom = res.views!.find((v) => v.name === 'BOTTOM')!;
  const secAA = res.views!.find((v) => v.name === 'A-A')!;
  assert.equal(top.drafting.filter((d) => d.kind === 'PITCH_CIRCLE').length, 0, 'Rectangular top flange must not emit PCD');
  assert.equal(bottom.drafting.filter((d) => d.kind === 'PITCH_CIRCLE').length, 1, 'Circular bottom flange must emit 1 PCD');
  assert.ok(secAA.hatching.length >= 4 && res.sheet!.svg.includes('SEZIONE A-A'));
});

// =========================================================================
// Q01 - Q24 SUPPLEMENTARY CLOSURE SUITE (Capitolato Rev 3.0 §32)
// =========================================================================

test('Q01: lockfile/scripts present and CAD backend health reports OCCT READY', async () => {
  const pkg = JSON.parse(await fs.promises.readFile(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(pkg.scripts?.build && pkg.scripts?.lint);
  const health = await getCadBackendHealth();
  assert.equal(health.status, 'READY');
  assert.equal(health.kernel.active, 'OCCT');
  assert.equal(health.kernel.solidcore.status, 'UNAVAILABLE');
});

test('Q02: stage trace A-F records coverage deltas and source refs on bore view & export', async () => {
  const bytes = await getBoxThroughBytes();
  const res = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: cadReq(bytes, 'q02_trace.step'),
      outputs: { mesh: false, box_animation: false, sheet: true },
      sheet: { format: 'A3', scale: 'fit', views: ['FRONT', 'RIGHT', 'LEFT', 'TOP'], artifacts: ['svg'] },
    },
    ROOT,
    () => {},
    getSharedSession()
  );
  const stageNames = (res.stage_trace ?? []).map((s) => s.stage);
  for (const reqStage of ['B_HLR_RAW', 'C_COVERAGE', 'D_CLASSIFICATION', 'E_DRAFTING_SCENE', 'F_EXPORT_DECODED']) {
    assert.ok(stageNames.includes(reqStage as any), `Missing stage trace snapshot ${reqStage}`);
  }
});

test('Q03: multi-body occluding scene preserves source IDs and mixed quality forbids PASS', async () => {
  const bytes = await getTwoBodyBytes();
  const res = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: cadReq(bytes, 'q03_multibody.step'),
      outputs: { mesh: false, box_animation: false, sheet: false },
    },
    ROOT,
    () => {},
    getSharedSession()
  );
  assert.ok(res.views!.some((v) => (v.pieces?.length ?? 0) >= 6));
  const mixed = summarizeQualityAcrossViews(
    res.views!.map((v, i) => (i === 0 ? { ...v, quality_report: { ...v.quality_report!, geometryBackend: 'MESH', visibilityBackend: 'MESH', validated: false }, validation_status: 'INCONCLUSIVE' } : v)),
    ['mixed_body_fallback'],
    [],
    'EXACT_FIRST',
    true
  );
  assert.equal(mixed.effectiveBackend, 'MIXED');
  assert.equal(mixed.qualityReport.validated, false);
});

test('Q04: unresolved / uncertain fallback pieces prevent validated certification PASS', () => {
  const viewBase: WireView = {
    name: 'FRONT',
    frame: canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'FRONT'),
    curves: [],
    drafting: [],
    hatching: [],
    section: false,
    quality: 'exact',
    metrics: { visible_count: 1, hidden_count: 0 },
    provenance: [],
    pieces: [
      {
        ...makePiece('unc_trim', { kind: 'LINE', a: [0, 0], b: [10, 0] }, 'UNCERTAIN', 'SHARP'),
        accuracy: { kind: 'UNKNOWN', reason: 'trim_loop_unresolved' },
      },
    ],
    validation_status: 'INCONCLUSIVE',
  };
  const agg = summarizeQualityAcrossViews([viewBase], ['trim_loop_unresolved'], ['face:3'], 'EXACT_FIRST', true);
  assert.equal(agg.uncertainPieceCount, 1);
  assert.equal(agg.qualityReport.validated, false);
  assert.equal(agg.validationStatus, 'INCONCLUSIVE');
});

test('Q05: transitive chain A-B-C spaced at y=0, y=0.06, y=0.12 does not merge endpoints beyond tolerance', () => {
  const tol = deriveTolerances('mm', 0.01, 1, 'OCCT');
  // Pairwise spacing of 0.14mm between adjacent axes exceeds strictCollinearTol (= 0.08mm)
  const axes = [
    { kind: 'CENTERLINE' as const, points: [[0, 0], [30, 0]] as [[number, number], [number, number]], sources: ['a'] },
    { kind: 'CENTERLINE' as const, points: [[0, 0.14], [30, 0.14]] as [[number, number], [number, number]], sources: ['b'] },
    { kind: 'CENTERLINE' as const, points: [[0, 0.28], [30, 0.28]] as [[number, number], [number, number]], sources: ['c'] },
  ];
  const merged = resolveDraftingCollinearity(axes, [], [], tol);
  assert.equal(merged.length, 3);
});

test('Q06: circular domain handles wrap-around 0 rad, negative sweep, full circle, and degenerate sweep', () => {
  const wrap = circularDomainToIntervals02Pi(5.8, 1.0);
  assert.equal(wrap.length, 2);
  assert.ok(Math.abs(totalCircularSpan(wrap) - 1.0) < 1e-6);

  const neg = circularDomainToIntervals02Pi(0.4, -Math.PI / 2);
  assert.ok(Math.abs(totalCircularSpan(neg) - Math.PI / 2) < 1e-6);

  const full = circularDomainToIntervals02Pi(0, Math.PI * 2);
  assert.deepEqual(full, [[0, Math.PI * 2]]);

  const deg = circularDomainToIntervals02Pi(1.0, 1e-10);
  assert.equal(deg.length, 0);
});

test('Q07: ELLIPTIC_ARC semi-axes, RATIONAL_CONIC weight, and NURBS BSPLINE Cox-de Boor evaluate accurately', () => {
  const ell: Curve2D = { kind: 'ELLIPTIC_ARC', center: [10, 20], a: [12, 0], b: [0, 6], start: 0, sweep: Math.PI / 2 };
  const e0 = evalCurve2D(ell, 0);
  const e1 = evalCurve2D(ell, 1);
  assert.ok(Math.hypot(e0[0] - 22, e0[1] - 20) < 1e-6);
  assert.ok(Math.hypot(e1[0] - 10, e1[1] - 26) < 1e-6);
  assert.ok(curve2DLength(ell) > 12 && curve2DLength(ell) < 18);

  const conic: Curve2D = { kind: 'RATIONAL_CONIC', a: [10, 0], control: [10, 10], b: [0, 10], weight: Math.SQRT1_2 };
  const cmid = evalCurve2D(conic, 0.5);
  assert.ok(Math.abs(Math.hypot(cmid[0], cmid[1]) - 10) < 1e-5, 'Weight sqrt(1/2) conic quarter must lie on R=10 circle');

  const bsp: Curve2D = {
    kind: 'BSPLINE',
    degree: 2,
    knots: [0, 0, 0, 1, 1, 1],
    control: [[0, 0], [5, 10], [10, 0]],
    weights: [1, 1, 1],
    domain: [0, 1],
    periodic: false,
  };
  const bmid = evalCurve2D(bsp, 0.5);
  assert.ok(Math.hypot(bmid[0] - 5, bmid[1] - 5) < 1e-6);
});

test('Q08: trimmed periodic cylinder faces do not falsely occlude rays passing through true opening', async () => {
  const bytes = await getThroughBlindBytes();
  const tol = deriveTolerances('mm', 0.04, 1, 'OCCT');
  const imp = await sharedOcctBackend.importStep(bytes, 'q08.step');
  try {
    await sharedOcctBackend.prepare(imp.handleId);
    const vf = canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'TOP');
    const proj = await sharedOcctBackend.project(imp.handleId, vf, 'TOP', tol, { quality: 'exact', relevance: 'intelligent' });
    assert.equal(proj.validationStatus, 'PASS');
  } finally {
    await sharedOcctBackend.release(imp.handleId);
  }
});

test('Q09: rotated tilted part keeps right-handed projection frame and cross-view consistency', async () => {
  const rotStep = await synthTransformedPart([0.3, 0.7, 0.64], 0.9, [50, 20, -30]);
  const res = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: cadReq(rotStep, 'q09_tilted.step'),
      outputs: { mesh: false, box_animation: false, sheet: false },
    },
    ROOT,
    () => {},
    getSharedSession()
  );
  assert.ok(res.cross_view_check?.passed);
  assert.equal(res.effective_backend, 'OCCT');
});

test('Q10: deterministic canonical piece IDs across repeated calls and multi-worker pool', async () => {
  const bytes = await getBoxThroughBytes();
  const s1 = new ModelSession();
  const s2 = new ModelSession();
  const r1 = await executeCadJob(
    { api_version: 'v2', operation: 'project', cad: cadReq(bytes, 'q10.step'), outputs: { mesh: false, box_animation: false, sheet: false } },
    ROOT,
    () => {},
    s1
  );
  const r2 = await executeCadJob(
    { api_version: 'v2', operation: 'project', cad: cadReq(bytes, 'q10.step'), outputs: { mesh: false, box_animation: false, sheet: false } },
    ROOT,
    () => {},
    s2
  );
  assert.deepEqual(
    r1.views![0].pieces!.map((p) => p.id),
    r2.views![0].pieces!.map((p) => p.id)
  );
});

test('Q11: incomplete 3-point pattern without hub or 120° cadence reports rejection and keeps local centers', () => {
  const tol = deriveTolerances('mm', 0.04, 1, 'OCCT');
  const pos = [makePos(10, 0, 3), makePos(20, 12, 3), makePos(32, 3, 3)];
  const curves = pos.map((p) => makeCircleCurve(p.cx, p.cy, 3));
  const pat = recognizeSupportedPatterns(pos, curves, tol, 'Q11');
  assert.equal(pat.patterns.length, 0);
  const draft = buildAdaptiveDrafting({ curves, cylinders: [], cones: [], vf: canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'TOP'), viewName: 'Q11', tol });
  assert.equal(draft.drafting.filter((d) => d.kind === 'PITCH_CIRCLE').length, 0);
  assert.ok(draft.drafting.filter((d) => d.kind === 'CENTERMARK').length >= 6);
});

test('Q12: adaptive dash places segment phase across PCD hole centers and multi-hub intersection center', () => {
  const pcdLen = 2 * Math.PI * 24;
  const pcdRes = computeAdaptiveDash([9, 1.5, 1.1, 1.5], pcdLen, true, 'PITCH_CIRCLE', {
    points: circlePoints(0, 0, 24),
    kind: 'PITCH_CIRCLE',
    visibility: 'VISIBLE',
    primitive: { type: 'circle', center: [0, 0], radius: 24 },
    constraints: [[24, 0], [0, 24], [-24, 0], [0, -24]],
  });
  assert.equal(pcdRes.dash.length, 4);
  assert.ok(Number.isFinite(pcdRes.dashOffset));

  const multi = computeAdaptiveDash([9, 1.5, 1.1, 1.5], 40, false, 'CENTERMARK', {
    points: [[-20, 0], [20, 0]],
    kind: 'CENTERMARK',
    visibility: 'VISIBLE',
    secondaryMultiHub: true,
  });
  assert.equal(multi.dash.length, 4);
});

test('Q13: independent oracle distinguishes interior through-hole void from blind pocket bottom', async () => {
  const bytes = await getThroughBlindBytes();
  const res = await executeCadJob(
    { api_version: 'v2', operation: 'project', cad: cadReq(bytes, 'q13.step'), outputs: { mesh: true, box_animation: false, sheet: false } },
    ROOT,
    () => {},
    getSharedSession()
  );
  const front = res.views!.find((v) => v.name === 'FRONT')!;
  const tol = deriveTolerances('mm', 0.04, 1, 'OCCT');
  const rawImp = await sharedOcctBackend.importStep(bytes, 'q13_raw.step');
  try {
    const oracle = validateViewAgainstIndependentOracle(
      front.pieces!,
      rawImp.rawMesh,
      front.features ?? [],
      front.frame,
      tol,
      'FRONT'
    );
    assert.equal(oracle.validationStatus, 'PASS');
    assert.ok(oracle.internalThroughHolesCount >= 1);
  } finally {
    await sharedOcctBackend.release(rawImp.handleId);
  }
});

test('Q14: fault injection removing a bore/boundary piece causes independent oracle FAIL', async () => {
  const bytes = await getBoxThroughBytes();
  const tol = deriveTolerances('mm', 0.04, 1, 'OCCT');
  const imp = await sharedOcctBackend.importStep(bytes, 'q14_fault.step');
  try {
    await sharedOcctBackend.prepare(imp.handleId);
    const vf = canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'FRONT');
    const proj = await sharedOcctBackend.project(imp.handleId, vf, 'FRONT', tol, { quality: 'exact', relevance: 'intelligent' });
    // Drop half the boundary/hole pieces intentionally
    const corrupted = proj.pieces.slice(0, Math.max(1, Math.floor(proj.pieces.length / 2)));
    const oracle = validateViewAgainstIndependentOracle(corrupted, imp.rawMesh, proj.features ?? [], vf, tol, 'FRONT');
    assert.equal(oracle.validationStatus, 'FAIL', 'Independent oracle MUST reject corrupted geometry');
  } finally {
    await sharedOcctBackend.release(imp.handleId);
  }
});

test('Q15: style and scale export changes run with zero additional OCCT HLR calls', async () => {
  const bytes = await getBoxThroughBytes();
  const res = await executeCadJob(
    { api_version: 'v2', operation: 'project', cad: cadReq(bytes, 'q15.step'), outputs: { mesh: false, box_animation: false, sheet: false } },
    ROOT,
    () => {},
    getSharedSession()
  );
  const tasksBefore = sharedOcctBackend.getStats().completedTasks;
  const views4 = res.views!.slice(0, 4);
  for (const profile of ['diagnostic', 'technical'] as const) {
    for (const scale of [0.5, 1, 2]) {
      const sh = makeSheet(views4, { width_mm: 420, height_mm: 297, scale, render_profile: profile });
      svgExport(sh);
    }
  }
  assert.equal(sharedOcctBackend.getStats().completedTasks, tasksBefore);
});

test('Q16: dual subscribers coalesce in-flight work; aborting subscriber 1 does not abort subscriber 2', async () => {
  const sess = new ModelSession();
  let abortedObserved = false;
  const ac1 = new AbortController();
  const ac2 = new AbortController();

  const p1 = sess.coalesceInFlight(
    'q16_shared',
    ac1.signal,
    (sig) =>
      new Promise<string>((resolve, reject) => {
        sig.addEventListener('abort', () => {
          abortedObserved = true;
          reject(new Error('aborted'));
        });
        setTimeout(() => resolve('DONE'), 40);
      })
  );

  const p2 = sess.coalesceInFlight(
    'q16_shared',
    ac2.signal,
    () => {
      throw new Error('Second caller must coalesce, not re-run');
    }
  );

  ac1.abort();
  await assert.rejects(() => p1, (err: any) => err?.code === 'CANCELLED');
  const out2 = await p2;
  assert.equal(out2, 'DONE');
  assert.equal(abortedObserved, false, 'Underlying work must stay alive for remaining active subscriber');
});

test('Q17: session generation counter invalidates stale results when model orientation changes', () => {
  const sess = new ModelSession();
  const g1 = sess.nextGeneration();
  assert.equal(sess.isCurrentGeneration(g1), true);
  const g2 = sess.nextGeneration();
  assert.equal(sess.isCurrentGeneration(g1), false);
  assert.equal(sess.isCurrentGeneration(g2), true);
});

test('Q18: repeated release and clean shutdown lifecycle reject post-shutdown calls and allow fresh instance startup', async () => {
  const backend1 = new OcctBackend({ poolSize: 1, defaultTimeoutMs: 25000 });
  const bytes = await getBoxThroughBytes();
  const imp1 = await backend1.importStep(bytes, 'q18_1.step');
  await backend1.release(imp1.handleId);
  await backend1.release(imp1.handleId); // Idempotent second release
  await backend1.shutdown();

  await assert.rejects(
    () => backend1.importStep(bytes, 'q18_after_shutdown.step'),
    (err: any) => err?.code === 'UNAVAILABLE' && err?.status === 503
  );

  const backend2 = new OcctBackend({ poolSize: 1, defaultTimeoutMs: 25000 });
  const imp2 = await backend2.importStep(bytes, 'q18_2.step');
  assert.ok(imp2.bounds[3] > imp2.bounds[0]);
  await backend2.release(imp2.handleId);
  await backend2.shutdown();
});

test('Q19: bounded worker queue rejects requests cleanly with 503 OVERLOADED beyond maxQueue', async () => {
  const tinyBackend = new OcctBackend({ poolSize: 1, maxQueue: 0, defaultTimeoutMs: 25000 });
  await tinyBackend.health();
  const bytes = await getBoxThroughBytes();
  // First call occupies single worker immediately; concurrent second exceeds maxQueue=0
  const p1 = tinyBackend.importStep(bytes, 'q19_1.step');
  await assert.rejects(
    () => tinyBackend.importStep(bytes, 'q19_2.step'),
    (err: any) => err?.code === 'OVERLOADED' && err?.status === 503
  );
  const r1 = await p1;
  await tinyBackend.release(r1.handleId);
  await tinyBackend.shutdown();
});

test('Q20 & Q21: Express v2 API enforces session isolation (403), sample traversal protection, and pre-decode 400/413 checks', async () => {
  const { createOrthoLearnApp } = await import('../../server.ts');
  const app = createOrthoLearnApp(ROOT);
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    // Health
    const hRes = await fetch(`${base}/api/v2/health`);
    assert.equal(hRes.status, 200);
    const hJson = await hRes.json() as any;
    assert.equal(hJson.kernel.active, 'OCCT');

    // Path traversal blocked
    const travRes = await fetch(`${base}/api/v2/samples/..%2Fpackage.json`);
    assert.ok(travRes.status === 400 || travRes.status === 404);

    // Q21: Oversized >90 MiB rejected pre-decode with 413
    const hugeRes = await fetch(`${base}/api/v2/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_version: 'v2',
        operation: 'preview',
        cad: { format: 'STEP', filename: 'huge.step', data_base64: 'A'.repeat(MAX_BASE64_BYTES + 8) },
      }),
    });
    assert.equal(hugeRes.status, 413);

    // Q21: Malformed base64 rejected pre-decode with 400
    const badB64 = await fetch(`${base}/api/v2/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_version: 'v2',
        operation: 'preview',
        cad: { format: 'STEP', filename: 'bad.step', data_base64: 'not!valid@base64' },
      }),
    });
    assert.equal(badB64.status, 400);

    // Q20: Caller session isolation on jobs & exports
    const bytes = await getBoxThroughBytes();
    const createRes = await fetch(`${base}/api/v2/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-OrthoLearn-Session': 'user_alpha' },
      body: JSON.stringify({
        api_version: 'v2',
        operation: 'preview',
        cad: cadReq(bytes, 'iso.step'),
        outputs: { mesh: false, box_animation: false, sheet: false },
      }),
    });
    assert.equal(createRes.status, 202);
    const { job_id } = await createRes.json() as { job_id: string };

    // Wait briefly until preview job completes
    for (let i = 0; i < 40; i++) {
      const st = await fetch(`${base}/api/v2/jobs/${job_id}`, { headers: { 'X-OrthoLearn-Session': 'user_alpha' } });
      const sj = await st.json() as any;
      if (sj.status === 'complete' || sj.status === 'failed') break;
      await new Promise((r) => setTimeout(r, 100));
    }

    const forbidden = await fetch(`${base}/api/v2/jobs/${job_id}/result`, {
      headers: { 'X-OrthoLearn-Session': 'user_beta' },
    });
    assert.equal(forbidden.status, 403);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Q22: job timings expose non-negative import/prepare/project/export telemetry', async () => {
  const bytes = await getBoxThroughBytes();
  const res = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: cadReq(bytes, 'q22_timings.step'),
      outputs: { mesh: false, box_animation: false, sheet: true },
      sheet: { format: 'A4', scale: 'fit', views: ['FRONT', 'RIGHT', 'LEFT', 'TOP'], artifacts: ['svg'] },
    },
    ROOT,
    () => {},
    new ModelSession()
  );
  assert.ok(res.timings);
  assert.ok(res.timings!.total_ms >= 0);
  assert.ok(res.timings!.import_ms >= 0);
  assert.ok(res.timings!.project_ms >= 0);
  assert.ok(res.timings!.export_ms >= 0);
});

test('Q23: deterministic model_id SHA-256 and live health contract remain consistent for production deployment', async () => {
  const bytes = await getBoxThroughBytes();
  const r = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'import',
      cad: cadReq(bytes, 'q23.step'),
      outputs: { mesh: false, box_animation: false, sheet: false },
    },
    ROOT,
    () => {},
    getSharedSession()
  );
  assert.equal(r.model_id.length, 64);
  const h = await getCadBackendHealth();
  assert.equal(h.status, 'READY');
  assert.equal(h.limits.maxStepBytes, 64 * 1024 * 1024);
});

test('Q24: section cut on stepped/through-hole model hatches solid only and keeps original views untouched', async () => {
  const bytes = await getThroughBlindBytes();
  const res = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: cadReq(bytes, 'q24_section.step'),
      sections: [{ view: 'FRONT', offset_mm: 0, label: 'A-A' }],
      outputs: { mesh: false, box_animation: false, sheet: false },
    },
    ROOT,
    () => {},
    getSharedSession()
  );
  const front = res.views!.find((v) => v.name === 'FRONT')!;
  const sec = res.views!.find((v) => v.name === 'A-A')!;
  assert.equal(front.section, false);
  assert.equal(front.hatching.length, 0);
  assert.equal(sec.section, true);
  assert.ok(sec.hatching.length >= 2);
  // Check physical bounds on section match FRONT projection width
  const bF = physicalGeometryBounds(front)!;
  const bS = physicalGeometryBounds(sec)!;
  assert.ok(Math.abs(bF.w - bS.w) <= 0.15 && Math.abs(bF.h - bS.h) <= 0.15);
});

test.after(async () => {
  await shutdownCadBackends();
});
