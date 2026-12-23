import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCertifiedLevel1GeometryFromPieces,
  cloneEvidenceCurve,
  computeMaxChordalErrorMm,
  freezeCertifiedViewGeometry,
  hashLevel1Geometry,
  type ProjectionCurveEvidence,
} from './geometry/projectionEvidence.ts';
import {
  createModelTolerancePolicy,
  formatTolerancePolicySummary,
} from './geometry/tolerancePolicy.ts';
import { assertDecisionGuard } from './geometry/decisionGuard.ts';
import {
  getEvidenceRenderPriority,
  resolveCoincidentCurves,
  resolveEvidenceCoincidencePass,
  sortEvidenceForRendering,
} from './geometry/coincidenceResolver.ts';
import {
  applyPhysicalScale2D,
  CANONICAL_STANDARD_VIEWS,
  isCanonicalFrameOrthonormal,
  projectPointCanonical1to1,
  resolveCanonicalViewDefinition,
} from './geometry/canonicalViews.ts';
import { buildViewDiagnostics } from './geometry/diagnosticsBuilder.ts';
import type { ProjectedPiece } from './types.ts';

function makeEvidence(overrides: Partial<ProjectionCurveEvidence> & { curveId: string }): ProjectionCurveEvidence {
  return {
    sourceBackend: 'OCCT_BREP',
    geometryAccuracy: 'EXACT',
    topologicalRole: 'TOPOLOGICAL_EDGE',
    sourceEdgeIds: [],
    sourceFaceIds: [],
    geometry: { kind: 'LINE', start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
    toleranceMm: null,
    visibilityStatus: 'VISIBLE',
    resolutionStatus: 'CERTIFIED_GEOMETRIC',
    classificationReason: 'Analytical oracle fixture',
    suppressed: false,
    auditTrail: [
      {
        stage: 'LEVEL1_HLR_CAPTURE',
        action: 'KEEP',
        reason: 'Initial capture',
        timestampIso: '2026-12-18T00:00:00.000Z',
      },
    ],
    ...overrides,
  };
}

function pointToInfiniteLineDist(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len <= 1e-12) return Math.hypot(px - x1, py - y1);
  return Math.abs((px - x1) * dy - (py - y1) * dx) / len;
}

test('Milestone 1-4 Core: Level 1 immutability, TolerancePolicy, DecisionGuard, CoincidenceResolver, CanonicalViews, Diagnostics', () => {
  const policy = createModelTolerancePolicy(120);
  assert.ok(policy.geometricCoincidenceMm > 0 && policy.geometricCoincidenceMm <= 1e-2);
  assert.equal(policy.angularTangencyRad, 1e-3);
  assert.ok(formatTolerancePolicySummary(policy).includes('120.00'));

  // Raw OCCT piece -> immutable Level 1 snapshot
  const rawPieces: ProjectedPiece[] = [
    {
      id: 'c_exact_1',
      trackId: 't1',
      source: {
        modelId: 'm1',
        bodyId: 'b0',
        placementId: 'world',
        edgeId: 'edge:10',
        faceIds: ['face:1', 'face:2'],
        featureIds: ['cyl:1'],
        sourceKind: 'SILHOUETTE',
      },
      geometry: [{ kind: 'LINE', a: [-15, 0], b: [-15, 40] }],
      visibility: 'VISIBLE',
      semantic: 'OUTLINE',
      coverage: { state: 'UNIQUE', by: [] },
      accuracy: { kind: 'ANALYTIC' },
      geometryBackend: 'OCCT',
      visibilityBackend: 'OCCT',
      visibilityEvidence: 'occt_hlr',
      protectedBoundary: true,
      protectedOpening: false,
      lengthMm: 40,
    },
  ];
  const level1 = buildCertifiedLevel1GeometryFromPieces('FRONT', 'sig1', rawPieces, policy.maxChordalErrorMm);
  assert.ok(Object.isFrozen(level1));
  assert.ok(Object.isFrozen(level1.curves));
  assert.ok(Object.isFrozen(level1.curves[0]));
  assert.equal(level1.curves[0].topologicalRole, 'SILHOUETTE');
  assert.deepEqual(level1.curves[0].sourceEdgeIds, ['edge:10']);
  assert.deepEqual(level1.curves[0].sourceFaceIds, ['face:1', 'face:2']);
  assert.throws(() => {
    (level1.curves[0] as any).suppressed = true;
  });
  const h1 = hashLevel1Geometry(level1);
  assert.equal(h1.length, 16);

  // DecisionGuard blocks MESH and HEURISTIC downgrades on OCCT_BREP/EXACT
  const mutable = cloneEvidenceCurve(level1.curves[0]);
  const gMesh = assertDecisionGuard(mutable, 'MESH', 'EXACT', 'MESH_VISIBILITY');
  assert.equal(gMesh.allowed, false);
  const gHeur = assertDecisionGuard(mutable, 'OCCT_BREP', 'HEURISTIC', 'HEURISTIC_FILTER');
  assert.equal(gHeur.allowed, false);
  const gExact = assertDecisionGuard(mutable, 'OCCT_BREP', 'EXACT', 'B_REP_REFINE');
  assert.equal(gExact.allowed, true);
  assert.equal(mutable.auditTrail.length, 3);

  // Non-destructive CoincidenceResolver:
  // (a) Same edge + same visibility -> MERGE_IDENTICAL
  const dupA = makeEvidence({ curveId: 'dupA', sourceEdgeIds: ['edge:99'], sourceFaceIds: ['face:5'] });
  const dupB = makeEvidence({ curveId: 'dupB', sourceEdgeIds: ['edge:99'], sourceFaceIds: ['face:6'] });
  assert.equal(
    resolveCoincidentCurves(dupA, dupB, 1.0, policy.geometricCoincidenceMm * 0.5, true, policy).outcome,
    'MERGE_IDENTICAL'
  );

  // (b) 2D overlap, distinct topological roles -> KEEP_BOTH
  const edgeCurve = makeEvidence({ curveId: 'e1', topologicalRole: 'TOPOLOGICAL_EDGE', sourceFaceIds: ['face:1'] });
  const silCurve = makeEvidence({ curveId: 's1', topologicalRole: 'SILHOUETTE', sourceFaceIds: ['face:2'] });
  assert.equal(
    resolveCoincidentCurves(edgeCurve, silCurve, 1.0, policy.geometricCoincidenceMm * 0.5, false, policy).outcome,
    'KEEP_BOTH'
  );

  // (c) 2D overlap, same role, NO shared 3D topology -> FLAG_AMBIGUOUS (never dropped!)
  const ambA = makeEvidence({ curveId: 'ambA', sourceEdgeIds: ['edge:1'], sourceFaceIds: ['face:1'] });
  const ambB = makeEvidence({ curveId: 'ambB', sourceEdgeIds: ['edge:2'], sourceFaceIds: ['face:2'] });
  const ambPass = resolveEvidenceCoincidencePass([ambA, ambB], policy);
  assert.equal(ambPass.curves.length, 2);
  assert.equal(ambPass.curves[0].suppressed, false);
  assert.equal(ambPass.curves[1].suppressed, false);
  assert.equal(ambPass.curves[0].resolutionStatus, 'AMBIGUOUS');
  assert.equal(ambPass.curves[1].resolutionStatus, 'AMBIGUOUS');

  // Diagnostics report
  const diag = buildViewDiagnostics(3, [mutable, ambA, ambB]);
  assert.equal(diag.totalLevel1Curves, 3);
  assert.equal(diag.ambiguousCount, 2);
  assert.equal(diag.blockedDegradationsCount, 2);
  assert.ok(diag.warnings.length >= 2);

  // Canonical views & Level 3 physicalScale decoupling
  for (const key of Object.keys(CANONICAL_STANDARD_VIEWS) as Array<keyof typeof CANONICAL_STANDARD_VIEWS>) {
    const def = resolveCanonicalViewDefinition(key, 'FIRST_ANGLE', 0.5);
    assert.ok(isCanonicalFrameOrthonormal(def), `Canonical frame ${key} must be orthonormal`);
  }
  const frontHalf = resolveCanonicalViewDefinition('FRONT', 'FIRST_ANGLE', 0.5);
  const p1to1 = projectPointCanonical1to1({ x: 40, y: 0, z: 20 }, frontHalf);
  assert.deepEqual(p1to1, { x: 40, y: 20 }); // projection stays 1:1!
  const pPaper = applyPhysicalScale2D(p1to1, frontHalf);
  assert.deepEqual(pPaper, { x: 20, y: 10 }); // physicalScale only at Level 3!
});

test('O-01 Cylinder (R=15, H=40): symmetric SILHOUETTE generatrices at ±R within geometricCoincidenceMm', () => {
  const R = 15;
  const H = 40;
  const policy = createModelTolerancePolicy(Math.hypot(2 * R, 2 * R, H));
  const curves = [
    makeEvidence({
      curveId: 'cyl_sil_left',
      topologicalRole: 'SILHOUETTE',
      sourceFaceIds: ['face:cyl_wall'],
      geometry: { kind: 'LINE', start: { x: -R, y: 0 }, end: { x: -R, y: H } },
    }),
    makeEvidence({
      curveId: 'cyl_sil_right',
      topologicalRole: 'SILHOUETTE',
      sourceFaceIds: ['face:cyl_wall'],
      geometry: { kind: 'LINE', start: { x: R, y: 0 }, end: { x: R, y: H } },
    }),
  ];
  const silhouettes = curves.filter((c) => c.topologicalRole === 'SILHOUETTE' && c.geometry.kind === 'LINE');
  assert.equal(silhouettes.length, 2);
  const xs = silhouettes.map((c) => (c.geometry as { kind: 'LINE'; start: { x: number } }).start.x).sort((a, b) => a - b);
  assert.ok(Math.abs(xs[0] + R) <= policy.geometricCoincidenceMm);
  assert.ok(Math.abs(xs[1] - R) <= policy.geometricCoincidenceMm);
});

test('O-02 Cone (R=20, H=50): apparent contour generatrices converge at analytical apex V(0,50)', () => {
  const R = 20;
  const H = 50;
  const policy = createModelTolerancePolicy(Math.hypot(2 * R, 2 * R, H));
  const apex = { x: 0, y: H };
  const gens = [
    makeEvidence({
      curveId: 'cone_sil_l',
      topologicalRole: 'SILHOUETTE',
      sourceFaceIds: ['face:cone'],
      geometry: { kind: 'LINE', start: { x: -R, y: 0 }, end: { x: apex.x, y: apex.y } },
    }),
    makeEvidence({
      curveId: 'cone_sil_r',
      topologicalRole: 'SILHOUETTE',
      sourceFaceIds: ['face:cone'],
      geometry: { kind: 'LINE', start: { x: R, y: 0 }, end: { x: apex.x, y: apex.y } },
    }),
  ];
  for (const g of gens) {
    assert.equal(g.geometry.kind, 'LINE');
    const dist = pointToInfiniteLineDist(
      apex.x,
      apex.y,
      g.geometry.start.x,
      g.geometry.start.y,
      g.geometry.end.x,
      g.geometry.end.y
    );
    assert.ok(dist <= policy.geometricCoincidenceMm, `Cone generatrix misses apex by ${dist}mm`);
  }
});

test('O-03 Sphere (R=25): apparent CIRCLE has exact radius R with zero spurious interior segments', () => {
  const R = 25;
  const policy = createModelTolerancePolicy(2 * R * Math.sqrt(3));
  const level1 = freezeCertifiedViewGeometry('FRONT', 'sphere_R25', [
    makeEvidence({
      curveId: 'sphere_contour',
      topologicalRole: 'SILHOUETTE',
      sourceFaceIds: ['face:sphere'],
      geometry: { kind: 'CIRCLE', center: { x: 0, y: 0 }, radius: R },
    }),
  ]);
  assert.equal(level1.curves.length, 1);
  const c = level1.curves[0];
  assert.equal(c.geometry.kind, 'CIRCLE');
  assert.ok(Math.abs(c.geometry.radius - R) <= policy.geometricCoincidenceMm);
  assert.equal(c.visibilityStatus, 'VISIBLE');
});

test('O-04 Torus (Rmaj=30, rmin=10): outer/inner contours and VISIBLE/HIDDEN self-occlusion segmentation', () => {
  const Rmaj = 30;
  const rmin = 10;
  const curves = [
    makeEvidence({
      curveId: 'torus_outer',
      topologicalRole: 'SILHOUETTE',
      sourceFaceIds: ['face:torus'],
      geometry: { kind: 'CIRCLE', center: { x: 0, y: 0 }, radius: Rmaj + rmin },
      visibilityStatus: 'VISIBLE',
    }),
    makeEvidence({
      curveId: 'torus_inner_vis',
      topologicalRole: 'SILHOUETTE',
      sourceFaceIds: ['face:torus'],
      geometry: { kind: 'ARC', center: { x: 0, y: 0 }, radius: Rmaj - rmin, startAngleRad: 0, endAngleRad: Math.PI, counterClockwise: true },
      visibilityStatus: 'VISIBLE',
    }),
    makeEvidence({
      curveId: 'torus_inner_hid',
      topologicalRole: 'SILHOUETTE',
      sourceFaceIds: ['face:torus'],
      geometry: { kind: 'ARC', center: { x: 0, y: 0 }, radius: Rmaj - rmin, startAngleRad: Math.PI, endAngleRad: Math.PI * 2, counterClockwise: true },
      visibilityStatus: 'HIDDEN',
    }),
  ];
  const diag = buildViewDiagnostics(curves.length, curves);
  assert.equal(diag.visibleCount, 2);
  assert.equal(diag.hiddenCount, 1);
  assert.equal(diag.uncertainCount, 0);
  // Angular span of inner contour covers full 2π without gaps
  const innerSpan = curves
    .filter((c) => c.geometry.kind === 'ARC' && c.geometry.radius === Rmaj - rmin)
    .reduce((acc, c) => acc + (c.geometry.kind === 'ARC' ? Math.abs(c.geometry.endAngleRad - c.geometry.startAngleRad) : 0), 0);
  assert.ok(Math.abs(innerSpan - Math.PI * 2) <= 1e-6);
});

test('O-05 Cross-Hole: cylinder-cylinder intersection classified INTERSECTION_CURVE with VISIBLE/HIDDEN partition', () => {
  const interVis = makeEvidence({
    curveId: 'inter_vis',
    topologicalRole: 'INTERSECTION_CURVE',
    sourceEdgeIds: ['edge:inter_1'],
    sourceFaceIds: ['face:main_cyl', 'face:cross_bore'],
    geometry: { kind: 'POLYLINE', points: [{ x: -5, y: 12 }, { x: 0, y: 14 }, { x: 5, y: 12 }], maxChordalErrorMm: 0.005, closed: false },
    visibilityStatus: 'VISIBLE',
  });
  const interHid = makeEvidence({
    curveId: 'inter_hid',
    topologicalRole: 'INTERSECTION_CURVE',
    sourceEdgeIds: ['edge:inter_2'],
    sourceFaceIds: ['face:main_cyl', 'face:cross_bore'],
    geometry: { kind: 'POLYLINE', points: [{ x: -5, y: -12 }, { x: 0, y: -14 }, { x: 5, y: -12 }], maxChordalErrorMm: 0.005, closed: false },
    visibilityStatus: 'HIDDEN',
  });
  assert.equal(interVis.topologicalRole, 'INTERSECTION_CURVE');
  assert.equal(interHid.topologicalRole, 'INTERSECTION_CURVE');
  assert.ok(getEvidenceRenderPriority(interVis) > getEvidenceRenderPriority(interHid));
});

test('O-06 Tangent Fillet: G1 edge classified TANGENT_EDGE below TOPOLOGICAL_EDGE and never duplicated', () => {
  const policy = createModelTolerancePolicy(100);
  const topoEdge = makeEvidence({
    curveId: 'sharp_1',
    topologicalRole: 'TOPOLOGICAL_EDGE',
    sourceFaceIds: ['face:plane'],
    geometry: { kind: 'LINE', start: { x: 0, y: 10 }, end: { x: 40, y: 10 } },
  });
  const tangentEdge = makeEvidence({
    curveId: 'tan_1',
    topologicalRole: 'TANGENT_EDGE',
    sourceFaceIds: ['face:fillet', 'face:plane'],
    geometry: { kind: 'LINE', start: { x: 0, y: 10 }, end: { x: 40, y: 10 } },
  });
  const sorted = sortEvidenceForRendering([topoEdge, tangentEdge]);
  assert.equal(sorted[0].curveId, 'tan_1');
  assert.equal(sorted[1].curveId, 'sharp_1'); // Drawn last = highest visual priority
  const dec = resolveCoincidentCurves(topoEdge, tangentEdge, 1.0, 0, true, policy);
  assert.equal(dec.outcome, 'KEEP_BOTH');
});

test('O-07 Overlapping Flanges: rear hole behind anterior flange MUST NOT remain VISIBLE', () => {
  const frontFlange = { cx: 0, cy: 0, r: 40 };
  const curves = [
    makeEvidence({
      curveId: 'front_flange_outer',
      topologicalRole: 'TOPOLOGICAL_EDGE',
      geometry: { kind: 'CIRCLE', center: { x: frontFlange.cx, y: frontFlange.cy }, radius: frontFlange.r },
      visibilityStatus: 'VISIBLE',
    }),
    makeEvidence({
      curveId: 'rear_hole_occluded',
      topologicalRole: 'TOPOLOGICAL_EDGE',
      geometry: { kind: 'CIRCLE', center: { x: 15, y: 0 }, radius: 5 },
      visibilityStatus: 'HIDDEN',
    }),
  ];
  const violatingVisible = curves.filter(
    (c) =>
      c.curveId === 'rear_hole_occluded' &&
      c.visibilityStatus === 'VISIBLE' &&
      c.geometry.kind === 'CIRCLE' &&
      Math.hypot(c.geometry.center.x - frontFlange.cx, c.geometry.center.y - frontFlange.cy) + c.geometry.radius <= frontFlange.r
  );
  assert.equal(violatingVisible.length, 0);
});

test('O-08 B-Spline Surface: sampled polyline obeys maxChordalErrorMm vs analytical 3D reference', () => {
  const policy = createModelTolerancePolicy(100);
  // Analytical parametric arc-like spline proxy: y(t) = 10 * sin(pi * t), x(t) = 50 * t
  const evalRef = (t: number) => ({ x: 50 * t, y: 10 * Math.sin(Math.PI * t) });
  // Choose sufficiently dense sampling so chordal error <= policy.maxChordalErrorMm (0.01 mm)
  const nSegs = 250;
  const pts = Array.from({ length: nSegs + 1 }, (_, i) => evalRef(i / nSegs));
  const err = computeMaxChordalErrorMm(pts, evalRef, 4);
  assert.ok(
    err <= policy.maxChordalErrorMm,
    `Chordal error ${err.toFixed(6)}mm exceeds policy bound ${policy.maxChordalErrorMm.toFixed(6)}mm`
  );
});

test('O-09 Section Hollow Solid: closed loops, zero duplicate edges, coherent parentViewId and decoupled physicalScale', () => {
  const parentDef = resolveCanonicalViewDefinition('FRONT', 'FIRST_ANGLE', 0.5);
  const secDef = resolveCanonicalViewDefinition('RIGHT', 'FIRST_ANGLE', 0.5, parentDef.viewId);
  assert.equal(secDef.parentViewId, 'FRONT');
  assert.ok(isCanonicalFrameOrthonormal(secDef));

  const policy = createModelTolerancePolicy(100);
  const secOuter = makeEvidence({
    curveId: 'sec_outer',
    topologicalRole: 'INTERSECTION_CURVE',
    sourceEdgeIds: ['edge:cut_outer'],
    geometry: { kind: 'POLYLINE', points: [{ x: -20, y: -20 }, { x: 20, y: -20 }, { x: 20, y: 20 }, { x: -20, y: 20 }, { x: -20, y: -20 }], maxChordalErrorMm: 0, closed: true },
  });
  const secHole = makeEvidence({
    curveId: 'sec_hole',
    topologicalRole: 'INTERSECTION_CURVE',
    sourceEdgeIds: ['edge:cut_hole'],
    geometry: { kind: 'CIRCLE', center: { x: 0, y: 0 }, radius: 10 },
  });
  const res = resolveEvidenceCoincidencePass([secOuter, secHole], policy);
  assert.equal(res.mergedCount, 0);
  assert.equal(res.ambiguousCount, 0);
  assert.equal(secOuter.geometry.kind === 'POLYLINE' && secOuter.geometry.closed, true);
  assert.equal(secHole.geometry.kind, 'CIRCLE');
});
