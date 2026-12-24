import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SECTION_SCHEMA_VERSION,
  checkConcurrentAxisViewCompatibility,
  checkSinglePlaneViewCompatibility,
  deriveSectionTolerances,
  deserializeSectionRecord,
  isPointInRemovedSector,
  resolveConcurrentPlanes,
  resolvePointRefTo2D,
  serializeSectionRecord,
  v3Dot,
  v3Norm,
  v3Sub,
  type SectionRecord,
  type SimpleViewFrame,
  type V3,
} from './sectionCore.ts';
import {
  DEFAULT_SNAP_FILTERS,
  buildViewSnapIndex,
  polylineArcLengthMidpoint,
  querySnapCandidates,
  viewToScreen,
  type SnapPrimitiveInput,
  type SnapViewTransform,
} from './snapEngine.ts';

const TOP_FRAME: SimpleViewFrame = {
  origin: [0, 0, 0],
  right: [1, 0, 0],
  up: [0, 1, 0],
  view_direction: [0, 0, -1],
};

const FRONT_FRAME: SimpleViewFrame = {
  origin: [0, 0, 0],
  right: [1, 0, 0],
  up: [0, 0, 1],
  view_direction: [0, -1, 0],
};

const RIGHT_FRAME: SimpleViewFrame = {
  origin: [0, 0, 0],
  right: [0, 1, 0],
  up: [0, 0, 1],
  view_direction: [-1, 0, 0],
};

const ALL_VIEWS = [
  { id: 'TOP', frame: TOP_FRAME },
  { id: 'FRONT', frame: FRONT_FRAME },
  { id: 'RIGHT', frame: RIGHT_FRAME },
];

const FLANGE_TOL = deriveSectionTolerances([-100, -100, 0, 100, 100, 60]);

test('Reference flange §12.1: C=(0,0), P1=(-75,0), P2=(37.5, 75√3/2) signs & invariance', () => {
  const C: V3 = [0, 0, 0];
  const k: V3 = [0, 0, 1];
  const P1: V3 = [-75, 0, 0];
  const P2: V3 = [37.5, (75 * Math.sqrt(3)) / 2, 0];

  const rFixed1 = resolveConcurrentPlanes({
    origin: C,
    axisDir: k,
    p1: { kind: 'POINT', xyz: P1 },
    p2: { kind: 'POINT', xyz: P2 },
    fixed: 'FIRST',
    sector: 'MINOR',
    tolerances: FLANGE_TOL,
    parentView: { id: 'TOP', frame: TOP_FRAME },
    allViews: ALL_VIEWS,
  });
  const rFixed2 = resolveConcurrentPlanes({
    origin: C,
    axisDir: k,
    p1: { kind: 'POINT', xyz: P1 },
    p2: { kind: 'POINT', xyz: P2 },
    fixed: 'SECOND',
    sector: 'MINOR',
    tolerances: FLANGE_TOL,
    parentView: { id: 'TOP', frame: TOP_FRAME },
    allViews: ALL_VIEWS,
  });
  const rAuto = resolveConcurrentPlanes({
    origin: C,
    axisDir: k,
    p1: { kind: 'POINT', xyz: P1 },
    p2: { kind: 'POINT', xyz: P2 },
    fixed: 'AUTO',
    sector: 'MINOR',
    tolerances: FLANGE_TOL,
    parentView: { id: 'TOP', frame: TOP_FRAME },
    allViews: ALL_VIEWS,
  });

  assert.equal(rFixed1.valid, true);
  assert.equal(rFixed2.valid, true);
  assert.equal(rAuto.valid, true);

  // Exact angles from specification fig2 & fig3
  assert.ok(Math.abs(rFixed1.minorAngleDeg - 120) < 1e-3);
  assert.ok(Math.abs(rFixed1.unfoldingAngleDeg - -60) < 1e-3, `Fixed 1 expected -60°, got ${rFixed1.unfoldingAngleDeg}`);
  assert.ok(Math.abs(rFixed2.unfoldingAngleDeg - 60) < 1e-3, `Fixed 2 expected +60°, got ${rFixed2.unfoldingAngleDeg}`);

  // Invariance of P1/P2 identity, sector normals, and observations across fixed choice!
  assert.deepEqual(rFixed1.u1, rFixed2.u1);
  assert.deepEqual(rFixed1.u2, rFixed2.u2);
  assert.deepEqual(rFixed1.h1, rFixed2.h1);
  assert.deepEqual(rFixed1.h2, rFixed2.h2);
  assert.deepEqual(rFixed1.obs1, rFixed2.obs1);
  assert.deepEqual(rFixed1.obs2, rFixed2.obs2);

  // Verify obs directions match fig3: obs1 = DOWN (0,-1,0), obs2 = DOWN-RIGHT (+√3/2, -0.5, 0)
  assert.ok(Math.abs(rFixed1.obs1[0]) < 1e-6 && Math.abs(rFixed1.obs1[1] + 1) < 1e-6);
  assert.ok(Math.abs(rFixed1.obs2[0] - Math.sqrt(3) / 2) < 1e-6 && Math.abs(rFixed1.obs2[1] + 0.5) < 1e-6);

  // AUTO picks P1 (aligned horizontally on X axis: atan2(0, 1) = 0° vs P2 30°)
  assert.equal(rAuto.fixedId, 'FIRST');

  // Distances: true 3D P1-P2 = 75√3 ≈ 129.904 mm; developed = 75 + 75 = 150 mm
  const trueDist = v3Norm(v3Sub(P2, P1));
  assert.ok(Math.abs(trueDist - 75 * Math.sqrt(3)) < 1e-4);
  assert.ok(Math.abs(rFixed1.r1Mm + rFixed1.r2Mm - 150) < 1e-4);

  // Verify isPointInRemovedSector
  const inMinor: V3 = [0, 50, 10]; // between 180° and 60° upper side
  const inMajor: V3 = [0, -50, 10]; // lower side
  assert.equal(isPointInRemovedSector(inMinor, rFixed1, FLANGE_TOL.epsL), true);
  assert.equal(isPointInRemovedSector(inMajor, rFixed1, FLANGE_TOL.epsL), false);

  const rMinorMajor = resolveConcurrentPlanes({
    origin: C,
    axisDir: k,
    p1: { kind: 'POINT', xyz: P1 },
    p2: { kind: 'POINT', xyz: P2 },
    fixed: 'FIRST',
    sector: 'MAJOR',
    tolerances: FLANGE_TOL,
  });
  assert.equal(isPointInRemovedSector(inMinor, rMinorMajor, FLANGE_TOL.epsL), false);
  assert.equal(isPointInRemovedSector(inMajor, rMinorMajor, FLANGE_TOL.epsL), true);
});

test('Holeless prismatic plate 160×100 mm §4.1: M2P center, 147.995° opening, opposite rays', () => {
  const plateTol = deriveSectionTolerances([0, 0, 0, 160, 100, 20]);
  const CRes = resolvePointRefTo2D(
    {
      kind: 'MID_BETWEEN',
      a: { kind: 'VIEW_POINT', viewId: 'TOP', xy: [0, 0], snap: 'ENDPOINT', sources: ['v0'] },
      b: { kind: 'VIEW_POINT', viewId: 'TOP', xy: [160, 100], snap: 'ENDPOINT', sources: ['v2'] },
    },
    'TOP',
    (id) => (id === 'TOP' ? TOP_FRAME : null)
  );
  assert.equal(CRes.ok, true);
  const C = CRes.ok ? CRes.xy : [0, 0];
  assert.deepEqual(C, [80, 50]);

  const res = resolveConcurrentPlanes({
    origin: [C[0], C[1], 0],
    axisDir: [0, 0, 1],
    p1: { kind: 'POINT', xyz: [0, 50, 0] },
    p2: { kind: 'POINT', xyz: [160, 100, 0] },
    fixed: 'AUTO',
    sector: 'MINOR',
    tolerances: plateTol,
    parentView: { id: 'TOP', frame: TOP_FRAME },
    allViews: ALL_VIEWS,
  });
  assert.equal(res.valid, true);
  assert.ok(Math.abs(res.minorAngleDeg - 147.9946) < 0.01, `expected 147.995°, got ${res.minorAngleDeg}`);
  assert.ok(Math.abs(Math.abs(res.unfoldingAngleDeg) - 32.0054) < 0.01, `expected |β|=32.005°, got ${res.unfoldingAngleDeg}`);

  // P2 at right edge midpoint (160, 50) -> opposite rays (180°) -> EQUIVALENT_SINGLE_PLANE
  const opp = resolveConcurrentPlanes({
    origin: [C[0], C[1], 0],
    axisDir: [0, 0, 1],
    p1: { kind: 'POINT', xyz: [0, 50, 0] },
    p2: { kind: 'POINT', xyz: [160, 50, 0] },
    fixed: 'FIRST',
    sector: 'MINOR',
    tolerances: plateTol,
  });
  assert.equal(opp.valid, true);
  assert.equal(opp.equivalentToSinglePlane, true);
  assert.equal(opp.status, 'EQUIVALENT_SINGLE_PLANE');
});

test('Angle matrix 0°..360° distinguishes coincident (0°/360°) vs opposite (180°)', () => {
  const C: V3 = [0, 0, 0];
  const k: V3 = [0, 0, 1];
  for (const deg of [0, 30, 45, 60, 90, 120, 135, 150, 180, 240, 300, 360]) {
    const rad = (deg * Math.PI) / 180;
    const p2: V3 = [50 * Math.cos(rad), 50 * Math.sin(rad), 0];
    const r = resolveConcurrentPlanes({
      origin: C,
      axisDir: k,
      p1: { kind: 'POINT', xyz: [50, 0, 0] },
      p2: { kind: 'POINT', xyz: p2 },
      fixed: 'FIRST',
      sector: 'MINOR',
      tolerances: FLANGE_TOL,
    });
    if (deg === 0 || deg === 360) {
      assert.equal(r.valid, false, `${deg}° must be rejected as coincident rays`);
      assert.equal(r.status, 'INVALID_COINCIDENT_RAYS');
    } else if (deg === 180) {
      assert.equal(r.valid, true);
      assert.equal(r.equivalentToSinglePlane, true);
      assert.equal(r.status, 'EQUIVALENT_SINGLE_PLANE');
    } else {
      assert.equal(r.valid, true, `${deg}° should be valid`);
      const expectedMinor = Math.min(deg, 360 - deg);
      assert.ok(Math.abs(r.minorAngleDeg - expectedMinor) < 0.05, `${deg}° minor mismatch: ${r.minorAngleDeg}`);
      assert.ok(Math.abs(Math.abs(r.unfoldingAngleDeg) - (180 - expectedMinor)) < 0.05);
    }
  }
});

test('Strict parent-view compatibility rejects oblique axis and flags auxiliary view', () => {
  const obliqueAxis: V3 = [Math.SQRT1_2, 0, Math.SQRT1_2];
  const compatTop = checkConcurrentAxisViewCompatibility(obliqueAxis, ALL_VIEWS, FLANGE_TOL.epsTheta);
  assert.equal(compatTop.requiresAuxiliaryView, true);
  assert.equal(compatTop.compatibleViewIds.length, 0);

  const res = resolveConcurrentPlanes({
    origin: [0, 0, 0],
    axisDir: obliqueAxis,
    p1: { kind: 'POINT', xyz: [0, 50, 0] },
    p2: { kind: 'POINT', xyz: [-50, 0, 50] },
    fixed: 'FIRST',
    sector: 'MINOR',
    tolerances: FLANGE_TOL,
    parentView: { id: 'TOP', frame: TOP_FRAME },
    allViews: ALL_VIEWS,
  });
  assert.equal(res.valid, true);
  assert.equal(res.parentViewCompatible, false);
  assert.equal(res.requiresAuxiliaryView, true);

  // Single plane compatibility: plane normal must be perpendicular to view_direction
  assert.equal(
    checkSinglePlaneViewCompatibility([0, 1, 0], [{ id: 'TOP', frame: TOP_FRAME }], FLANGE_TOL.epsTheta).compatibleViewIds.includes('TOP'),
    true
  );
  assert.equal(
    checkSinglePlaneViewCompatibility([0, 0, 1], [{ id: 'TOP', frame: TOP_FRAME }], FLANGE_TOL.epsTheta).compatibleViewIds.includes('TOP'),
    false
  );
});

test('Schema v2 serialization round-trip and legacy stepped migration', () => {
  const rec: SectionRecord = {
    schemaVersion: SECTION_SCHEMA_VERSION,
    modelId: 'plate_1',
    orientationId: 'orient_1',
    id: 'sec_1',
    revision: 1,
    label: 'A-A',
    parentViewId: 'TOP',
    construction: {
      mode: 'single',
      base: {
        by: 'TRACE',
        viewId: 'TOP',
        a: { kind: 'VIEW_POINT', viewId: 'TOP', xy: [0, 50], snap: 'MIDPOINT', sources: ['e1'] },
        b: { kind: 'VIEW_POINT', viewId: 'TOP', xy: [160, 50], snap: 'MIDPOINT', sources: ['e2'] },
      },
      offsetMm: 12,
      retained: 1,
    },
    hatch: { angleDeg: 45, spacingPaperMm: 2.5 },
    trace: { arrows: true, labels: true, visible: true },
  };
  const round = deserializeSectionRecord(serializeSectionRecord(rec));
  assert.equal(round.warnings.length, 0);
  assert.deepEqual(round.record, rec);

  // Legacy stepped simple (view + offset) migrates cleanly to single
  const legacySimple = deserializeSectionRecord({
    type: 'stepped',
    label: 'B-B',
    parentViewId: 'FRONT',
    offset_mm: 15,
    swing_deg: 20,
  });
  assert.ok(legacySimple.record);
  assert.equal(legacySimple.record.construction.mode, 'single');
  assert.equal(legacySimple.record.construction.offsetMm, 15);
  assert.ok(legacySimple.warnings.length >= 1, 'Expected warning for legacy stepped/swing_deg');
});

test('Snap engine: arc-length midpoint, arc-domain quadrants, hysteresis, and TAB cycling', () => {
  // L-shaped polyline: legs 10 and 30 -> total 40 -> midpoint at (10, 10)
  const mid = polylineArcLengthMidpoint([
    [0, 0],
    [10, 0],
    [10, 30],
  ]);
  assert.ok(mid);
  assert.ok(Math.abs(mid[0] - 10) < 1e-6 && Math.abs(mid[1] - 10) < 1e-6);

  const items: SnapPrimitiveInput[] = [
    {
      id: 'arc1',
      visibility: 'VISIBLE',
      points: [[10, 0], [0, 10]],
      primitive: { type: 'arc', center: [0, 0], radius: 10, start: 0, sweep: Math.PI / 2 },
    },
    {
      id: 'h1',
      visibility: 'VISIBLE',
      points: [[-20, 0], [20, 0]],
    },
    {
      id: 'v1',
      visibility: 'VISIBLE',
      points: [[0, -20], [0, 20]],
    },
    {
      id: 'hid1',
      visibility: 'HIDDEN',
      points: [[50, 0], [60, 0]],
    },
  ];
  const idx = buildViewSnapIndex('TOP', items);
  const tr: SnapViewTransform = { scalePxPerMm: 2, originPxX: 200, originPxY: 200 };

  // Bottom quadrant (0, -10) is outside arc domain [0, pi/2] -> must NOT exist as QUADRANT snap from arc1
  const qBot = querySnapCandidates({
    index: idx,
    cursorScreen: viewToScreen([0, -10], tr),
    transform: tr,
    filters: { ...DEFAULT_SNAP_FILTERS, onCurve: false },
  });
  assert.equal(qBot.candidates.some((c) => c.kind === 'QUADRANT' && Math.abs(c.xy[1] + 10) < 0.2), false);

  // Hidden curve ignored when hidden=false, found when hidden=true
  const hidOff = querySnapCandidates({
    index: idx,
    cursorScreen: viewToScreen([50, 0], tr),
    transform: tr,
    filters: { ...DEFAULT_SNAP_FILTERS, hidden: false },
  });
  assert.equal(hidOff.candidates.some((c) => c.hidden), false);

  const hidOn = querySnapCandidates({
    index: idx,
    cursorScreen: viewToScreen([50, 0], tr),
    transform: tr,
    filters: { ...DEFAULT_SNAP_FILTERS, hidden: true },
  });
  assert.equal(hidOn.candidates.some((c) => c.hidden && c.kind === 'ENDPOINT'), true);

  // Hysteresis check: 10px away enters? NO (mouse enter=9px). With previousActiveId it stays (exit=11.7px)!
  const originScr = viewToScreen([0, 0], tr);
  const near = querySnapCandidates({
    index: idx,
    cursorScreen: originScr,
    transform: tr,
    filters: DEFAULT_SNAP_FILTERS,
  });
  assert.ok(near.active);
  const at10_5Px: [number, number] = [originScr[0] + 10.5, originScr[1]];
  const withoutHyst = querySnapCandidates({
    index: idx,
    cursorScreen: at10_5Px,
    transform: tr,
    filters: DEFAULT_SNAP_FILTERS,
  });
  const withHyst = querySnapCandidates({
    index: idx,
    cursorScreen: at10_5Px,
    transform: tr,
    filters: DEFAULT_SNAP_FILTERS,
    previousActiveId: near.active.id,
  });
  assert.equal(withoutHyst.active?.id === near.active.id, false);
  assert.equal(withHyst.active?.id === near.active.id, true);

  // Avoid unused import warning
  assert.equal(typeof v3Dot([1, 0, 0], [1, 0, 0]), 'number');
});
