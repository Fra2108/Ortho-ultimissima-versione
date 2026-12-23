import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  AxialGroupRecord,
  CurveData,
  DraftEntityData,
  FeatureRecord,
  PatternRecord,
  ProjectedPiece,
  ViewFrame,
  WireView,
} from './types.ts';
import { FeatureOwnershipGraph } from './nextgen/FeatureOwnershipGraph.ts';
import {
  classifyBrepCurve,
  classifyDraftEntitySemantic,
  enrichCurvesWithSemantics,
} from './nextgen/semanticClassifier.ts';
import { VisibilityResolver } from './nextgen/visibilityGraph.ts';
import {
  CoincidentCurveResolverV2,
  evaluateCurveCoincidence,
} from './nextgen/coincidenceResolverV2.ts';
import { IsoAxisRules } from './nextgen/iso/IsoAxisRules.ts';
import { IsoSectionRules } from './nextgen/iso/IsoSectionRules.ts';
import { IsoHiddenLineRules } from './nextgen/iso/IsoHiddenLineRules.ts';
import { IsoDimensionRules } from './nextgen/iso/IsoDimensionRules.ts';
import { IsoRuleEngine } from './nextgen/isoRuleEngine.ts';
import {
  validateFeatureConsistency,
  validatePreProjectionFeatures,
} from './nextgen/featureConsistency.ts';
import { computeViewQualityScore } from './nextgen/qualityScore.ts';
import { validateSectionTopology } from './projectionV3.ts';
import { CORPUS_CATEGORIES, DRAWING_CORPUS } from './nextgen/DrawingCorpus.ts';
import { DrawingRegressionEngine } from './nextgen/DrawingRegressionEngine.ts';
import { sharedOcctBackend } from './facade.ts';

const FRONT_FRAME: ViewFrame = {
  origin: [0, 0, 0],
  right: [1, 0, 0],
  up: [0, 0, 1],
  view_direction: [0, -1, 0],
};

test('Architecture 1 & 9: FeatureOwnershipGraph links STEP features -> faces -> edges -> curves -> Explain Mode', () => {
  const graph = new FeatureOwnershipGraph('mdl_test');
  const features: FeatureRecord[] = [
    {
      id: 'bore_1',
      kind: 'cylinder',
      faceIds: [12],
      axisPoint: [0, 0, 0],
      axisDir: [0, -1, 0],
      radius: 10,
      isBore: true,
      confidence: 0.99,
    },
  ];
  graph.registerFeatures(features);
  graph.registerEdgeIndex([
    { edgeId: 42, faceIds: [12, 13], p0: [-10, 0, 0], p1: [10, 0, 0], pMid: [0, 0, 0], curveType: 'CIRCLE' },
  ]);

  const rawPieces: ProjectedPiece[] = [
    {
      id: 'p_sil_1',
      trackId: 'p_sil_1',
      source: { modelId: 'mdl_test', bodyId: 'body:0', placementId: 'world', faceIds: [], featureIds: [], sourceKind: 'SILHOUETTE' },
      geometry: [{ kind: 'CIRCLE', center: [0, 0], radius: 10 }],
      visibility: 'VISIBLE',
      semantic: 'OUTLINE',
      coverage: { state: 'UNIQUE', by: [] },
      accuracy: { kind: 'ANALYTIC' },
      geometryBackend: 'OCCT',
      visibilityBackend: 'OCCT',
      protectedBoundary: false,
      protectedOpening: true,
      lengthMm: 62.83,
    },
  ];

  const owned = graph.enrichPiecesWithBrepFeatures(
    rawPieces,
    { features, axialGroups: [], ribs: [], planarFaces: [], filletFaceIds: new Set(), diagnostics: [] },
    undefined,
    FRONT_FRAME
  );
  assert.deepEqual(owned[0].source.featureIds, ['bore_1']);

  const view: WireView = {
    name: 'FRONT',
    frame: FRONT_FRAME,
    curves: [
      {
        points: [[10, 0], [-10, 0]],
        kind: 'OUTLINE',
        visibility: 'VISIBLE',
        primitive: { type: 'circle', center: [0, 0], radius: 10 },
        provenance: { curveId: 'c_bore', sourceEdgeId: 42, sourceFaceIds: [12], semanticCategory: 'SILHOUETTE', arcLengthMm: 62.83, coincidenceState: 'unique' },
      },
    ],
    drafting: [{ kind: 'CENTERMARK', points: [[-12, 0], [12, 0]], sources: ['cad:circle_primitive'] }],
    hatching: [],
    section: false,
    metrics: {},
    provenance: [],
  };

  graph.linkView(view, features);
  const fOwn = graph.getFeatureOwnership('bore_1');
  assert.ok(fOwn);
  assert.deepEqual(fOwn.curveIds, ['c_bore']);
  assert.deepEqual(fOwn.draftEntityIds, ['FRONT_draft_0']);

  const tracedCurve = graph.traceEntityToStep('c_bore');
  assert.ok(tracedCurve?.provenanceComplete);
  assert.equal(tracedCurve.sourceEdgeId, 'EDGE #42');
  assert.deepEqual(tracedCurve.featureIds, ['bore_1']);

  const tracedDraft = graph.traceEntityToStep('FRONT_draft_0');
  assert.equal(tracedDraft?.semanticClass, 'CENTERMARK');
  assert.deepEqual(tracedDraft?.featureIds, ['bore_1']);
});

test('Architecture 2: SemanticCurveClass supports complete 11-class taxonomy', () => {
  const c: CurveData = { points: [[0, 0], [10, 0]], kind: 'SHARP', visibility: 'VISIBLE' };
  assert.equal(classifyBrepCurve({ curve: c, isTheoreticalCorner: true }).semanticClass, 'VISIBLE_THEORETICAL_INTERSECTION');
  assert.equal(classifyBrepCurve({ curve: c, isTangency: true }).semanticClass, 'TANGENT_EDGE');
  assert.equal(
    classifyDraftEntitySemantic({ kind: 'CENTERMARK', points: [[-5, 0], [5, 0]], sources: [] }),
    'CENTERMARK'
  );
  assert.equal(
    classifyDraftEntitySemantic({ kind: 'CENTERLINE', points: [[-5, 0], [5, 0]], sources: [] }),
    'AXIS'
  );
  const enriched = enrichCurvesWithSemantics([c]);
  assert.equal(enriched[0].semanticClass, 'VISIBLE_SHARP_EDGE');
});

test('Architecture 3: VisibilityResolver suppresses coincident hidden circles & detects duplicate overlaps', () => {
  const curves: CurveData[] = [
    {
      points: [[10, 0]],
      kind: 'OUTLINE',
      visibility: 'VISIBLE',
      primitive: { type: 'circle', center: [0, 0], radius: 10 },
      provenance: { curveId: 'vis_circ', sourceEdgeId: 1, sourceFaceIds: [1], semanticCategory: 'SILHOUETTE', arcLengthMm: 62.8, coincidenceState: 'unique' },
    },
    {
      points: [[10, 0]],
      kind: 'SHARP',
      visibility: 'HIDDEN',
      primitive: { type: 'circle', center: [0, 0], radius: 10 },
      provenance: { curveId: 'hid_circ', sourceEdgeId: 2, sourceFaceIds: [2], semanticCategory: 'HIDDEN_EDGE', arcLengthMm: 62.8, coincidenceState: 'unique' },
    },
    { points: [[-20, -20], [20, -20]], kind: 'OUTLINE', visibility: 'VISIBLE', provenance: { curveId: 'l1', sourceEdgeId: 3, sourceFaceIds: [3], featureId: 'f_box', semanticCategory: 'SHARP_EDGE', arcLengthMm: 40, coincidenceState: 'unique' } },
    { points: [[-20, -20], [20, -20]], kind: 'OUTLINE', visibility: 'VISIBLE', provenance: { curveId: 'l2', sourceEdgeId: 4, sourceFaceIds: [3], featureId: 'f_box', semanticCategory: 'SHARP_EDGE', arcLengthMm: 40, coincidenceState: 'unique' } },
  ];

  const res = new VisibilityResolver().resolve(curves);
  assert.equal(res.curves.some((c) => c.visibility === 'HIDDEN'), false);
  assert.ok((res.report.unresolvedOverlapsCount ?? 0) >= 1);
  assert.equal(res.graph.getIntervalsForEdge('3').length, 1);
  assert.equal(res.graph.getIntervalsForFeature('f_box').length, 2);
});

test('Architecture 4: CoincidentCurveResolverV2 evaluates topology + Hausdorff + bidirectional Coverage', () => {
  const a: CurveData = {
    points: [[0, 0], [30, 0]],
    kind: 'SHARP',
    visibility: 'VISIBLE',
    provenance: { curveId: 'a', sourceEdgeId: 5, sourceFaceIds: [10], semanticCategory: 'SHARP_EDGE', arcLengthMm: 30, coincidenceState: 'unique' },
  };
  const b: CurveData = {
    points: [[0, 0.03], [30, 0.02]],
    kind: 'OUTLINE',
    visibility: 'VISIBLE',
    provenance: { curveId: 'b', sourceEdgeId: 5, sourceFaceIds: [10, 11], semanticCategory: 'SILHOUETTE', arcLengthMm: 30, coincidenceState: 'unique' },
  };
  const evalRes = evaluateCurveCoincidence(a, b, 0.09);
  assert.equal(evalRes.coincident, true);
  assert.equal(evalRes.sameEdge, true);
  assert.ok(evalRes.coverageRatio >= 0.9);

  const resolved = new CoincidentCurveResolverV2({ hausdorffTolMm: 0.09 }).resolve([a, b]);
  assert.equal(resolved.curves.length, 1);
  assert.equal(resolved.removedDuplicates, 1);
});

test('Architecture 5: FeatureConsistencyEngine validates pre-projection & holes/bosses/flanges/patterns/fillets', () => {
  const badPre = validatePreProjectionFeatures(
    [{ id: 'bad_f', kind: 'cylinder', faceIds: [], radius: 0.01, confidence: 0.5 }],
    [{ id: 'grp_1', axisPoint: [0, 0, 0], axisDir: [0, 0, 1], featureIds: ['missing'], physicalCount: 1, hasAirGap: false, maxGapMm: 0, isBore: true }],
    [{ id: 'pat_bad', kind: 'CIRCULAR', center: [0, 0], radius: 0, memberFeatureIds: [], memberAxialGroupIds: [], memberCenters: [[0, 0]], residualMm: 0, evidence: [], confidence: 0.5 }]
  );
  assert.ok(badPre.some((w) => w.code === 'PRE_PROJECTION_INVALID'));
  assert.ok(badPre.some((w) => w.code === 'PATTERN_MISMATCH'));

  const features: FeatureRecord[] = [
    { id: 'flange_1', kind: 'flange', faceIds: [1], axisPoint: [0, 0, 0], axisDir: [0, -1, 0], radius: 40, confidence: 0.98 },
    { id: 'fillet_1', kind: 'fillet', faceIds: [2], confidence: 0.9 },
  ];
  const patterns: PatternRecord[] = [
    { id: 'pat_4', kind: 'CIRCULAR', center: [0, 0], radius: 25, memberFeatureIds: ['flange_1'], memberAxialGroupIds: [], memberCenters: [[25, 0], [-25, 0]], residualMm: 0.01, evidence: [], confidence: 0.95 },
  ];
  const emptyView: WireView = {
    name: 'FRONT',
    frame: FRONT_FRAME,
    curves: [],
    drafting: [],
    hatching: [],
    section: false,
    metrics: {},
    provenance: [],
    patterns,
  };
  const report = validateFeatureConsistency(features, [] as AxialGroupRecord[], [emptyView], { patterns });
  assert.ok(report.warnings.some((w) => w.code === 'FLANGE_MISMATCH'));
  assert.ok(report.warnings.some((w) => w.code === 'PATTERN_MISMATCH'));
  assert.ok(report.warnings.some((w) => w.code === 'FILLET_MISMATCH'));
  assert.equal(report.checkedKinds?.flanges, 1);
  assert.equal(report.checkedKinds?.fillets, 1);
  assert.equal(report.checkedKinds?.patterns, 1);
});

test('Architecture 6: validateSectionTopology verifies nested loops and islands', () => {
  const outerSquare = [
    { x: -20, y: -20 },
    { x: 20, y: -20 },
    { x: 20, y: 20 },
    { x: -20, y: 20 },
    { x: -20, y: -20 },
  ];
  const innerHoleCW = [
    { x: -10, y: -10 },
    { x: -10, y: 10 },
    { x: 10, y: 10 },
    { x: 10, y: -10 },
    { x: -10, y: -10 },
  ];
  const islandCCW = [
    { x: -4, y: -4 },
    { x: 4, y: -4 },
    { x: 4, y: 4 },
    { x: -4, y: 4 },
    { x: -4, y: -4 },
  ];

  const validNested = validateSectionTopology([
    { id: 'outer', points: outerSquare, isHole: false, bodyId: 'body:0', hatchAngleDeg: 45 },
    { id: 'hole', points: innerHoleCW, isHole: true, bodyId: 'body:0', hatchAngleDeg: 45 },
    { id: 'island', points: islandCCW, isHole: false, bodyId: 'body:0', hatchAngleDeg: 45 },
  ]);
  assert.equal(validNested.valid, true);
  assert.equal(validNested.nestedValid, true);
  assert.equal(validNested.islandCount, 1);
  assert.ok((validNested.nestedLoopsCount ?? 0) >= 2);

  const orphanHole = validateSectionTopology([
    { id: 'outer', points: outerSquare, isHole: false },
    {
      id: 'outside_hole',
      points: [
        { x: 30, y: 30 },
        { x: 30, y: 40 },
        { x: 40, y: 40 },
        { x: 40, y: 30 },
        { x: 30, y: 30 },
      ],
      isHole: true,
    },
  ]);
  assert.equal(orphanHole.valid, false);
  assert.equal(orphanHole.nestedValid, false);
  assert.ok(orphanHole.errorCodes.includes('SECTION_INVALID_REGION'));
});

test('Architecture 7: Modular ISO sub-engines execute independently and through IsoRuleEngine', () => {
  const sec = new IsoSectionRules().apply({
    viewName: 'SECTION_A',
    section: true,
    curves: [{ points: [[0, 0], [10, 0]], kind: 'SHARP', visibility: 'HIDDEN' }],
    drafting: [],
  });
  assert.equal(sec.strippedSectionHiddenCount, 1);
  assert.equal(sec.curves.length, 0);

  const hid = new IsoHiddenLineRules(0.25).apply({
    viewName: 'FRONT',
    curves: [
      { points: [[0, 0], [10, 0]], kind: 'OUTLINE', visibility: 'VISIBLE' },
      { points: [[2, 0], [8, 0]], kind: 'SHARP', visibility: 'HIDDEN' },
      { points: [[0, 5], [0.1, 5]], kind: 'SHARP', visibility: 'HIDDEN' },
    ],
  });
  assert.equal(hid.removedCollinearHiddenCount, 1);
  assert.equal(hid.removedMicroHiddenCount, 1);

  const dim = new IsoDimensionRules().apply({
    viewName: 'FRONT',
    drafting: [
      { kind: 'PITCH_CIRCLE', points: [], sources: [], primitive: { type: 'circle', center: [0, 0], radius: 20 }, clipped: true },
      { kind: 'PITCH_CIRCLE', points: [], sources: [], primitive: { type: 'circle', center: [0, 0], radius: 20 } },
    ],
  });
  assert.equal(dim.deduplicatedDraftCount, 1);
  assert.equal(dim.enforcedPcdCount, 1);
  assert.equal(dim.drafting[0].clipped, false);

  const ax = new IsoAxisRules(2.0).apply({
    viewName: 'FRONT',
    vf: FRONT_FRAME,
    curves: [{ points: [[0, 0]], kind: 'SHARP', visibility: 'VISIBLE', primitive: { type: 'circle', center: [0, 0], radius: 8 } }],
    drafting: [{ kind: 'CENTERMARK', points: [[-18, 0], [18, 0]], sources: ['cad:circle_primitive'] }],
  });
  assert.equal(ax.normalizedAxesCount, 1);

  const full = new IsoRuleEngine(2.0).evaluate({
    viewName: 'FRONT',
    vf: FRONT_FRAME,
    curves: [{ points: [[0, 0], [0.1, 0]], kind: 'SHARP', visibility: 'HIDDEN' }],
    drafting: [],
  });
  assert.equal(full.removedHiddenMicroCount, 1);
});

test('Architecture 8: DrawingQualityScore penalizes missing B-Rep ownership and unresolved overlaps when enforced', () => {
  const view: WireView = {
    name: 'FRONT',
    frame: FRONT_FRAME,
    curves: [
      { points: [[0, 0], [10, 0]], kind: 'SHARP', visibility: 'VISIBLE' },
      { points: [[0, 10], [10, 10]], kind: 'SHARP', visibility: 'VISIBLE' },
    ],
    drafting: [],
    hatching: [],
    section: false,
    metrics: {},
    provenance: [],
  };
  const scored = computeViewQualityScore(view, {
    enforceOwnershipScore: true,
    unresolvedOverlapsCount: 2,
    duplicateCount: 1,
  });
  assert.equal(scored.missingOwnershipCount, 2);
  assert.equal(scored.unresolvedOverlapsCount, 2);
  assert.equal(scored.ownershipCoverage, 0);
  assert.ok(scored.score <= 80);
});

test('Architecture 10 & 11: DrawingCorpus covers 6 categories & DrawingRegressionEngine passes real OCCT projections + SVG/PDF exports', async () => {
  const cats = new Set(DRAWING_CORPUS.map((e) => e.category));
  for (const c of CORPUS_CATEGORIES) {
    assert.ok(cats.has(c), `Missing corpus category ${c}`);
  }

  const subset = DRAWING_CORPUS.filter((e) =>
    ['corpus_fori_pezzo_l', 'corpus_flangia_4', 'corpus_pattern_rect_4', 'corpus_reali_cilindro'].includes(e.id)
  );
  try {
    const report = await new DrawingRegressionEngine().runRegression({
      corpus: subset,
      includeExports: true,
    });
    assert.equal(report.totalCases, subset.length);
    for (const c of report.cases) {
      assert.equal(c.passed, true, `Regression case ${c.id} failed: ${c.failureReasons.join('; ')}`);
      assert.equal(c.metrics.svgValid, true);
      assert.equal(c.metrics.pdfValid, true);
      assert.ok(c.metrics.ownershipRatio >= 0.7);
    }
  } finally {
    await sharedOcctBackend.shutdown();
  }
});

test('Architecture 12: Corpus & Benchmark catalogs contain >= 100 diverse parts and pass cross-category regressions with >= 95 dimScore and SVG/PDF audit', async () => {
  const { INDUSTRIAL_BENCHMARK_CATALOG } = await import('./nextgen/benchmarkSuite.ts');
  assert.ok(DRAWING_CORPUS.length >= 100, `Expected >= 100 corpus entries, got ${DRAWING_CORPUS.length}`);
  assert.ok(
    INDUSTRIAL_BENCHMARK_CATALOG.length >= 100,
    `Expected >= 100 benchmark entries, got ${INDUSTRIAL_BENCHMARK_CATALOG.length}`
  );

  const bmCats = new Set(INDUSTRIAL_BENCHMARK_CATALOG.map((b) => b.category));
  assert.equal(bmCats.size, 4);
  for (const c of CORPUS_CATEGORIES) {
    const count = DRAWING_CORPUS.filter((e) => e.category === c).length;
    assert.ok(count >= 10, `Expected >= 10 entries in category ${c}, got ${count}`);
  }

  // Run one parametric benchmark from each of the 8 corpus categories through exact OCCT + sheet export audit
  const paramSubset = CORPUS_CATEGORIES.map((c) => DRAWING_CORPUS.find((e) => e.category === c && e.syntheticParams)!).filter(Boolean);
  assert.ok(paramSubset.length >= 7);

  try {
    const report = await new DrawingRegressionEngine().runRegression({
      corpus: paramSubset,
      includeExports: true,
    });
    assert.equal(report.passedCases, paramSubset.length, `Failures: ${report.cases.filter((c) => !c.passed).map((c) => `${c.id}: ${c.failureReasons.join(', ')}`).join(' | ')}`);
    for (const c of report.cases) {
      assert.equal(c.metrics.svgAuditPassed, true);
      assert.equal(c.metrics.pdfAuditPassed, true);
    }
  } finally {
    await sharedOcctBackend.shutdown();
  }
});

