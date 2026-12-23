import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { CurveData, DraftEntityData, FeatureRecord, ViewFrame, WireView } from './types.ts';
import { classifyBrepCurve, enrichCurvesWithSemantics, isImpossibleProjectedArc } from './nextgen/semanticClassifier.ts';
import { buildAndResolveVisibilityGraph } from './nextgen/visibilityGraph.ts';
import { resolveCoincidentCurvesV2 } from './nextgen/coincidenceResolverV2.ts';
import { IsoRuleEngine } from './nextgen/isoRuleEngine.ts';
import { validateFeatureConsistency } from './nextgen/featureConsistency.ts';
import { computeOverallQualityScore, computeViewQualityScore } from './nextgen/qualityScore.ts';
import { INDUSTRIAL_BENCHMARK_CATALOG } from './nextgen/benchmarkSuite.ts';
import { validateSectionTopology } from './projectionV3.ts';

const FRONT_FRAME: ViewFrame = {
  origin: [0, 0, 0],
  right: [1, 0, 0],
  up: [0, 0, 1],
  view_direction: [0, -1, 0],
};

test('Next-Gen Part 1: Visibility Graph trims dangling hidden lines and rejects impossible arcs', () => {
  const curves: CurveData[] = [
    // Solid visible outer box 0..40 x 0..20
    { points: [[0, 0], [40, 0]], kind: 'OUTLINE', visibility: 'VISIBLE' },
    { points: [[40, 0], [40, 20]], kind: 'OUTLINE', visibility: 'VISIBLE' },
    { points: [[40, 20], [0, 20]], kind: 'OUTLINE', visibility: 'VISIBLE' },
    { points: [[0, 20], [0, 0]], kind: 'OUTLINE', visibility: 'VISIBLE' },
    // Hidden line extending way outside solid bounds (-15..55)
    { points: [[-15, 10], [55, 10]], kind: 'SHARP', visibility: 'HIDDEN' },
    // Hidden line strictly coinciding with top visible outline (should be suppressed)
    { points: [[5, 20], [35, 20]], kind: 'SHARP', visibility: 'HIDDEN' },
    // Impossible self-crossing unbacked bowtie polyline
    {
      points: [[0, 0], [10, 10], [0, 10], [10, 0]],
      kind: 'OUTLINE',
      visibility: 'VISIBLE',
    },
  ];

  const vg = buildAndResolveVisibilityGraph(curves);
  assert.equal(vg.report.suppressedImpossibleArcs, 1, 'Impossible bowtie arc must be suppressed');
  assert.ok(vg.report.trimmedHiddenCount >= 1, 'Hidden tail outside solid envelope must be trimmed');

  const hiddenLeft = vg.curves.filter((c) => c.visibility === 'HIDDEN');
  assert.equal(hiddenLeft.length, 1, 'Hidden line overlapping visible outline must be removed');
  assert.ok(hiddenLeft[0].points[0][0] >= -0.4 && hiddenLeft[0].points[1][0] <= 40.4, 'Trimmed hidden line stays inside solid envelope');
  assert.ok(vg.nodes.length >= 4 && vg.intervals.length === vg.curves.length);
});

test('Next-Gen Part 2 & 12: B-Rep semantic classifier assigns 9-class taxonomy cleanly', () => {
  const features: FeatureRecord[] = [
    { id: 'f_cyl', kind: 'cylinder', faceIds: [10], radius: 10, isBore: true, confidence: 0.99 },
    { id: 'f_fillet', kind: 'fillet', faceIds: [11], confidence: 0.95 },
  ];
  const curves: CurveData[] = [
    {
      points: [[0, 0], [20, 0]],
      kind: 'CUT',
      visibility: 'VISIBLE',
      provenance: { curveId: 'c1', sourceFaceIds: [1], semanticCategory: 'SECTION_CUT', arcLengthMm: 20, coincidenceState: 'unique' },
    },
    {
      points: [[0, 0], [0, 10]],
      kind: 'SHARP',
      visibility: 'HIDDEN',
      provenance: { curveId: 'c2', sourceFaceIds: [10], featureId: 'f_cyl', semanticCategory: 'HIDDEN_EDGE', arcLengthMm: 10, coincidenceState: 'unique' },
    },
    {
      points: [[2, 2], [18, 2]],
      kind: 'TANGENT_FILLET',
      visibility: 'VISIBLE',
      provenance: { curveId: 'c3', sourceFaceIds: [11], featureId: 'f_fillet', semanticCategory: 'TANGENT_FILLET', arcLengthMm: 16, coincidenceState: 'unique' },
    },
  ];

  const enriched = enrichCurvesWithSemantics(curves, features);
  assert.equal(enriched[0].semanticClass, 'SECTION_CUT');
  assert.equal(enriched[1].semanticClass, 'HIDDEN_SILHOUETTE');
  assert.equal(enriched[2].semanticClass, 'TANGENT_FILLET');
  assert.equal(classifyBrepCurve({ curve: { points: [[0, 0], [10, 0]], kind: 'SHARP', visibility: 'VISIBLE' } }).semanticClass, 'VISIBLE_SHARP_EDGE');
  assert.equal(isImpossibleProjectedArc({ points: [[0, 0], [10, 10], [0, 10], [10, 0]], kind: 'SHARP', visibility: 'VISIBLE' }), true);
});

test('Next-Gen Part 3: Coincident Curve Resolver V2 keeps highest semantic precedence and merges provenance', () => {
  const dupCurves: CurveData[] = [
    {
      points: [[0, 0], [50, 0]],
      kind: 'TANGENT_FILLET',
      visibility: 'VISIBLE',
      provenance: { curveId: 'tan_1', sourceFaceIds: [2], semanticCategory: 'TANGENT_FILLET', arcLengthMm: 50, coincidenceState: 'unique' },
    },
    {
      points: [[0, 0.02], [50, 0.01]],
      kind: 'SHARP',
      visibility: 'VISIBLE',
      provenance: { curveId: 'sharp_1', sourceEdgeId: 7, sourceFaceIds: [1], semanticCategory: 'SHARP_EDGE', arcLengthMm: 50, coincidenceState: 'unique' },
    },
    {
      points: [[0, 0], [50, 0]],
      kind: 'CUT',
      visibility: 'VISIBLE',
      provenance: { curveId: 'cut_1', sourceFaceIds: [9], semanticCategory: 'SECTION_CUT', arcLengthMm: 50, coincidenceState: 'unique' },
    },
  ];

  const res = resolveCoincidentCurvesV2(dupCurves, { hausdorffTolMm: 0.1 });
  assert.equal(res.curves.length, 1);
  assert.equal(res.curves[0].kind, 'CUT', 'SECTION_CUT must win over VISIBLE_SHARP and TANGENT_FILLET');
  assert.equal(res.removedDuplicates, 2);
  assert.deepEqual(res.curves[0].provenance?.sourceFaceIds.sort((a, b) => a - b), [1, 2, 9]);
});

test('Next-Gen Part 4: IsoRuleEngine enforces 2mm overshoot, normal-only crosshairs, and no PCD radial diagonals', () => {
  const engine = new IsoRuleEngine(2.0);
  const curves: CurveData[] = [
    {
      points: [[0, 0]],
      kind: 'SHARP',
      visibility: 'VISIBLE',
      primitive: { type: 'circle', center: [0, 0], radius: 10 },
    },
  ];
  const drafting: DraftEntityData[] = [
    // Overly long centermark (radius 10 + 9mm instead of 2mm)
    {
      kind: 'CENTERMARK',
      points: [[-19, 0], [19, 0]],
      sources: ['cad:circle_primitive'],
    },
    // Oblique radial diagonal on PCD
    {
      kind: 'PITCH_CIRCLE',
      points: [],
      sources: ['cad:bolt_circle'],
      primitive: { type: 'circle', center: [0, 0], radius: 30 },
    },
    {
      kind: 'CENTERMARK',
      points: [[15, 15], [27, 27]],
      sources: ['cad:radial_local'],
    },
  ];

  const res = engine.evaluate({
    viewName: 'FRONT',
    vf: FRONT_FRAME,
    curves,
    drafting,
  });

  assert.equal(res.removedPcdDiagonalsCount, 1, 'Oblique PCD radial diagonal removed');
  assert.equal(res.normalizedAxesCount, 1, 'Overshoot clamped to 2mm past R=10 -> total len 24mm');
  const cm = res.drafting.find((d) => d.kind === 'CENTERMARK')!;
  assert.ok(Math.abs(Math.hypot(cm.points[1][0] - cm.points[0][0], cm.points[1][1] - cm.points[0][1]) - 24) < 0.01);
});

test('Next-Gen Part 5 & 8: Feature consistency and quality scoring reflect mismatches and lost features', () => {
  const features: FeatureRecord[] = [
    {
      id: 'hole_1',
      kind: 'cylinder',
      faceIds: [1],
      axisPoint: [0, 0, 0],
      axisDir: [0, -1, 0],
      radius: 8,
      isBore: true,
      confidence: 0.99,
    },
  ];
  const goodView: WireView = {
    name: 'FRONT',
    frame: FRONT_FRAME,
    curves: [
      { points: [[-20, -20], [20, -20], [20, 20], [-20, 20], [-20, -20]], kind: 'OUTLINE', visibility: 'VISIBLE' },
      { points: [[8, 0]], kind: 'SHARP', visibility: 'VISIBLE', primitive: { type: 'circle', center: [0, 0], radius: 8 }, provenance: { curveId: 'h1', sourceFaceIds: [1], featureId: 'hole_1', semanticCategory: 'SHARP_EDGE', arcLengthMm: 50, coincidenceState: 'unique' } },
    ],
    drafting: [{ kind: 'CENTERMARK', points: [[-10, 0], [10, 0]], sources: ['cad:circle_primitive'] }],
    hatching: [],
    section: false,
    metrics: {},
    provenance: [],
  };
  const fcGood = validateFeatureConsistency(features, [], [goodView]);
  assert.equal(fcGood.consistent, true);
  assert.equal(fcGood.warnings.length, 0);

  const qGood = computeOverallQualityScore([goodView], fcGood);
  assert.equal(qGood.overall, 100);
  assert.equal(qGood.grade, 'A');

  const brokenView: WireView = { ...goodView, curves: [goodView.curves[0]], drafting: [] };
  const fcBroken = validateFeatureConsistency(features, [], [brokenView]);
  assert.equal(fcBroken.warnings.some((w) => w.code === 'HOLE_MISMATCH'), true);
  const qBroken = computeViewQualityScore(brokenView, { featureConsistency: fcBroken, duplicateCount: 2 });
  assert.ok(qBroken.score < 90);
});

test('Next-Gen Part 6: validateSectionTopology reports SECTION_OPEN_LOOP / SECTION_SELF_INTERSECTION / SECTION_INVALID_REGION', () => {
  const openLoop = validateSectionTopology([
    { id: 'open_1', points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }] },
  ]);
  assert.equal(openLoop.valid, false);
  assert.ok(openLoop.errorCodes.includes('SECTION_OPEN_LOOP'));

  const selfXing = validateSectionTopology([
    { id: 'bow_1', points: [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }, { x: 0, y: 0 }] },
  ]);
  assert.equal(selfXing.valid, false);
  assert.ok(selfXing.errorCodes.includes('SECTION_SELF_INTERSECTION'));

  const empty = validateSectionTopology([]);
  assert.equal(empty.valid, false);
  assert.ok(empty.errorCodes.includes('SECTION_INVALID_REGION'));
});

test('Next-Gen Part 7: Industrial benchmark catalog dataset files resolve on case-sensitive filesystem', () => {
  const datasetDir = path.resolve(process.cwd(), 'validation', 'dataset');
  const datasetEntries = INDUSTRIAL_BENCHMARK_CATALOG.filter((c) => c.source === 'dataset');
  assert.ok(datasetEntries.length >= 7);
  for (const item of datasetEntries) {
    assert.ok(item.datasetFile, `${item.id} must define datasetFile`);
    const full = path.join(datasetDir, item.datasetFile);
    assert.equal(fs.existsSync(full), true, `Missing benchmark dataset file: ${full}`);
  }
});
