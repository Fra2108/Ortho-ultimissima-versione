import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  DEFAULT_TANGENT_DISPLAY_MODE,
  resolveRenderingStyle,
  shouldRenderTangentEdge,
  type TangentEdgeMetadata,
} from './nextgen/tangentPolicy.ts';
import { evaluateCurveCoincidence } from './nextgen/coincidenceResolverV2.ts';
import { classifyBrepCurve } from './nextgen/semanticClassifier.ts';
import { evaluateParametricSeamsR047 } from './backend/occtBackend.ts';
import { viewStrokes } from './box.ts';
import { makeSheet, pdfExport, svgExport } from './export.ts';
import { buildPaperScene } from './drafting/paperScene.ts';
import { executeCadJob, shutdownCadBackends } from './facade.ts';
import { buildSyntheticCorpusStep } from './nextgen/DrawingCorpus.ts';
import type { CurveData, FeatureRecord, ProjectedPiece, Vec2, WireView } from './types.ts';

function makeMeta(overrides: Partial<TangentEdgeMetadata> = {}): TangentEdgeMetadata {
  return {
    geometryRole: 'TANGENT_EDGE',
    visibility: 'VISIBLE',
    continuity: 'G1',
    isSilhouette: false,
    isTrueGeometricBoundary: false,
    classificationCertified: true,
    sourceFaceIds: ['1', '2'],
    ...overrides,
  };
}

function makeLinePiece(
  id: string,
  a: Vec2,
  b: Vec2,
  semantic: ProjectedPiece['semantic'],
  tangentMeta?: TangentEdgeMetadata
): ProjectedPiece {
  return {
    id,
    trackId: id,
    source: {
      modelId: 'test',
      bodyId: 'b0',
      placementId: 'p0',
      edgeId: id,
      faceIds: ['1'],
      featureIds: [],
      sourceKind: tangentMeta?.isSilhouette ? 'SILHOUETTE' : 'EDGE',
    },
    geometry: [{ kind: 'LINE', a, b }],
    visibility: 'VISIBLE',
    semantic,
    coverage: { state: 'UNIQUE', by: [] },
    accuracy: { kind: 'ANALYTIC' },
    geometryBackend: 'OCCT',
    visibilityBackend: 'OCCT',
    protectedBoundary: Boolean(tangentMeta?.isSilhouette || tangentMeta?.isTrueGeometricBoundary),
    protectedOpening: false,
    lengthMm: Math.hypot(b[0] - a[0], b[1] - a[1]),
    ...(tangentMeta ? { tangentMeta } : {}),
  };
}

test('Tangent Policy contract: default REMOVED, exact preservation of silhouettes, boundaries, and uncertainty', () => {
  assert.equal(DEFAULT_TANGENT_DISPLAY_MODE, 'REMOVED');

  const tangentSmooth = makeMeta({ geometryRole: 'TANGENT_EDGE', continuity: 'G1' });
  assert.equal(shouldRenderTangentEdge(tangentSmooth, 'REMOVED'), false);
  assert.equal(shouldRenderTangentEdge(tangentSmooth, 'PHANTOM'), true);
  assert.equal(shouldRenderTangentEdge(tangentSmooth, 'VISIBLE'), true);

  assert.equal(resolveRenderingStyle(tangentSmooth, 'REMOVED'), 'SUPPRESSED');
  assert.equal(resolveRenderingStyle(tangentSmooth, 'PHANTOM'), 'PHANTOM');
  assert.equal(resolveRenderingStyle(tangentSmooth, 'VISIBLE'), 'THIN_CONTINUOUS');

  // Silhouettes must NEVER be removed even if geometryRole were mistakenly set
  const silhouetteEdge = makeMeta({ geometryRole: 'SILHOUETTE', isSilhouette: true, continuity: 'G1' });
  assert.equal(shouldRenderTangentEdge(silhouetteEdge, 'REMOVED'), true);
  assert.equal(resolveRenderingStyle(silhouetteEdge, 'REMOVED'), 'CONTINUOUS');

  const hiddenSilhouette = makeMeta({ geometryRole: 'SILHOUETTE', visibility: 'HIDDEN', isSilhouette: true });
  assert.equal(shouldRenderTangentEdge(hiddenSilhouette, 'REMOVED'), true);
  assert.equal(resolveRenderingStyle(hiddenSilhouette, 'REMOVED'), 'DASHED');

  // True geometric boundaries must NEVER be removed
  const trueBoundary = makeMeta({ geometryRole: 'TANGENT_EDGE', isTrueGeometricBoundary: true });
  assert.equal(shouldRenderTangentEdge(trueBoundary, 'REMOVED'), true);
  assert.equal(resolveRenderingStyle(trueBoundary, 'REMOVED'), 'CONTINUOUS');

  // Sharp edges must NEVER be removed
  const sharpVis = makeMeta({ geometryRole: 'SHARP_EDGE', continuity: 'G0' });
  assert.equal(shouldRenderTangentEdge(sharpVis, 'REMOVED'), true);
  assert.equal(resolveRenderingStyle(sharpVis, 'REMOVED'), 'CONTINUOUS');

  // Uncertified edges & UNCERTAIN visibility must NEVER be suppressed (kept as CONTINUOUS conservatively)
  const uncertified = makeMeta({ geometryRole: 'TANGENT_EDGE', classificationCertified: false });
  assert.equal(shouldRenderTangentEdge(uncertified, 'REMOVED'), true);
  assert.equal(resolveRenderingStyle(uncertified, 'REMOVED'), 'CONTINUOUS');

  const uncertainVis = makeMeta({ geometryRole: 'TANGENT_EDGE', visibility: 'UNCERTAIN' });
  assert.equal(shouldRenderTangentEdge(uncertainVis, 'REMOVED'), true);
  assert.equal(resolveRenderingStyle(uncertainVis, 'REMOVED'), 'CONTINUOUS');

  // Seam edges carry distinct role and are NOT blindly dropped by shouldRenderTangentEdge
  const seamEdge = makeMeta({ geometryRole: 'SEAM_EDGE', continuity: 'G2' });
  assert.equal(shouldRenderTangentEdge(seamEdge, 'REMOVED'), true);
  const g0Seam = makeMeta({ geometryRole: 'SEAM_EDGE', continuity: 'G0' });
  assert.equal(shouldRenderTangentEdge(g0Seam, 'REMOVED'), true);
});

test('Coincidence Resolver V2: never merges incompatible visibility states', () => {
  const vis: CurveData = {
    points: [[0, 0], [50, 0]],
    kind: 'SHARP',
    visibility: 'VISIBLE',
  };
  const hid: CurveData = {
    points: [[0, 0], [50, 0]],
    kind: 'SHARP',
    visibility: 'HIDDEN',
  };
  const unc: CurveData = {
    points: [[0, 0], [50, 0]],
    kind: 'SHARP',
    visibility: 'VISIBLE',
    tangentMeta: makeMeta({ visibility: 'UNCERTAIN', geometryRole: 'TANGENT_EDGE' }),
  };

  assert.equal(evaluateCurveCoincidence(vis, hid, 0.05).coincident, false);
  assert.equal(evaluateCurveCoincidence(vis, unc, 0.05).coincident, false);
  assert.equal(evaluateCurveCoincidence(vis, vis, 0.05).coincident, true);
});

test('Semantic classifier: never demotes silhouettes or certified G0 sharp edges to TANGENT_FILLET', () => {
  const filletFeature: FeatureRecord = {
    id: 'f_fillet_1',
    kind: 'fillet',
    faceIds: [10],
    radius: 5,
    confidence: 1,
  };

  const silOnFillet: CurveData = {
    points: [[0, 0], [20, 0]],
    kind: 'OUTLINE',
    visibility: 'VISIBLE',
    provenance: {
      curveId: 'c_sil_1',
      sourceFaceIds: [10],
      sourceEdgeId: 100,
      semanticCategory: 'SILHOUETTE',
      arcLengthMm: 20,
      coincidenceState: 'unique',
    },
    tangentMeta: makeMeta({
      geometryRole: 'SILHOUETTE',
      isSilhouette: true,
      isTrueGeometricBoundary: true,
      continuity: 'G1',
    }),
  };
  assert.equal(
    classifyBrepCurve({ curve: silOnFillet, features: [filletFeature] }).semanticClass,
    'VISIBLE_SILHOUETTE'
  );

  const sharpOnFillet: CurveData = {
    points: [[0, 0], [20, 0]],
    kind: 'SHARP',
    visibility: 'VISIBLE',
    provenance: {
      curveId: 'c_sharp_1',
      sourceFaceIds: [10],
      sourceEdgeId: 101,
      semanticCategory: 'SHARP_EDGE',
      arcLengthMm: 20,
      coincidenceState: 'unique',
    },
    tangentMeta: makeMeta({
      geometryRole: 'SHARP_EDGE',
      continuity: 'G0',
      classificationCertified: true,
    }),
  };
  assert.equal(
    classifyBrepCurve({ curve: sharpOnFillet, features: [filletFeature] }).semanticClass,
    'VISIBLE_SHARP_EDGE'
  );
});

test('Seam evaluator R047: keeps G0, uncertified, uncertain, and silhouette seams', () => {
  const pieces: ProjectedPiece[] = [
    makeLinePiece(
      'seam_g2',
      [10, 5],
      [10, 25],
      'PARAMETRIC_SEAM',
      makeMeta({ geometryRole: 'SEAM_EDGE', continuity: 'G2', classificationCertified: true })
    ),
    makeLinePiece(
      'seam_g0',
      [20, 0],
      [20, 30],
      'PARAMETRIC_SEAM',
      makeMeta({ geometryRole: 'SEAM_EDGE', continuity: 'G0', classificationCertified: true })
    ),
    makeLinePiece(
      'seam_unk',
      [30, 0],
      [30, 30],
      'PARAMETRIC_SEAM',
      makeMeta({ geometryRole: 'SEAM_EDGE', continuity: 'UNKNOWN', classificationCertified: false })
    ),
    makeLinePiece(
      'seam_sil',
      [40, 0],
      [40, 30],
      'PARAMETRIC_SEAM',
      makeMeta({ geometryRole: 'SILHOUETTE', isSilhouette: true, isTrueGeometricBoundary: true, continuity: 'G2' })
    ),
    // Outer sharp boundary box
    makeLinePiece('b1', [0, 0], [50, 0], 'SHARP'),
    makeLinePiece('b2', [50, 0], [50, 30], 'SHARP'),
    makeLinePiece('b3', [50, 30], [0, 30], 'SHARP'),
    makeLinePiece('b4', [0, 30], [0, 0], 'SHARP'),
  ];

  const out = evaluateParametricSeamsR047(pieces, 0.1);
  assert.equal(out.suppressedSeams.length, 1, 'Only certified smooth interior G2 seam may be suppressed');
  assert.equal(out.kept.length, 7, 'G0, uncertified, silhouette seam, and 4 sharp borders must remain');
});

test('Non-destructive viewStrokes & SVG/PDF parity across REMOVED / PHANTOM / VISIBLE', () => {
  const view: WireView = {
    name: 'FRONT',
    frame: {
      origin: [0, 0, 0],
      right: [1, 0, 0],
      up: [0, 1, 0],
      view_direction: [0, 0, 1],
    },
    curves: [
      {
        points: [[0, 0], [60, 0]],
        kind: 'SHARP',
        visibility: 'VISIBLE',
        tangentMeta: makeMeta({ geometryRole: 'SHARP_EDGE', continuity: 'G0' }),
      },
      {
        points: [[60, 0], [60, 40]],
        kind: 'OUTLINE',
        visibility: 'VISIBLE',
        tangentMeta: makeMeta({ geometryRole: 'SILHOUETTE', isSilhouette: true, isTrueGeometricBoundary: true }),
      },
      {
        points: [[10, 0], [10, 40]],
        kind: 'TANGENT_FILLET',
        visibility: 'VISIBLE',
        tangentMeta: makeMeta({ geometryRole: 'TANGENT_EDGE', continuity: 'G1' }),
      },
      {
        points: [[50, 0], [50, 40]],
        kind: 'TANGENT_FILLET',
        visibility: 'VISIBLE',
        tangentMeta: makeMeta({ geometryRole: 'TANGENT_EDGE', continuity: 'G2' }),
      },
    ],
    drafting: [],
    hatching: [],
    section: false,
    quality: 'exact',
    provenance: [[], [], [], []],
    metrics: { curve_count: 4, visible_count: 4, hidden_count: 0, cut_count: 0, hatch_count: 0 },
  };
  const before = JSON.stringify(view.curves);

  const sRemoved = viewStrokes(view, true, true, 'REMOVED');
  const sPhantom = viewStrokes(view, true, true, 'PHANTOM');
  const sVisible = viewStrokes(view, true, true, 'VISIBLE');

  assert.equal(JSON.stringify(view.curves), before, 'view.curves must never be mutated');
  assert.equal(sRemoved.length, 2, 'REMOVED drops 2 certified interior tangent edges, keeps sharp + silhouette');
  assert.equal(sPhantom.length, 4, 'PHANTOM renders all 4 strokes');
  assert.equal(sVisible.length, 4, 'VISIBLE renders all 4 strokes');

  const tanPhantom = sPhantom.filter((s) => s.geometryRole === 'TANGENT_EDGE');
  assert.equal(tanPhantom.length, 2);
  assert.ok(tanPhantom.every((s) => s.renderingStyle === 'PHANTOM'));

  const tanVisible = sVisible.filter((s) => s.geometryRole === 'TANGENT_EDGE');
  assert.ok(tanVisible.every((s) => s.renderingStyle === 'THIN_CONTINUOUS'));

  // SVG & PDF parity check on technical profile
  const shRemoved = makeSheet([view], { render_profile: 'technical', tangent_mode: 'REMOVED', show_legend: true });
  const shPhantom = makeSheet([view], { render_profile: 'technical', tangent_mode: 'PHANTOM', show_legend: true });
  const svgRemoved = svgExport(shRemoved, buildPaperScene(shRemoved));
  const svgPhantom = svgExport(shPhantom, buildPaperScene(shPhantom));
  const pdfPhantom = pdfExport(shPhantom, buildPaperScene(shPhantom)).toString('latin1');

  // Zero dimensions in all outputs
  for (const s of [svgRemoved, svgPhantom]) {
    assert.equal(s.includes('data-kind="DIMENSION"'), false);
    assert.equal(s.includes('data-kind="DIMENSION_ARROW"'), false);
    assert.equal(s.includes('Quote di ingombro'), false);
  }
  assert.equal(pdfPhantom.includes('/DIMENSION_VISIBLE BMC'), false);

  // Phantom visual style parity: thinner stroke (0.14mm), lighter color (#8592a6 = 0.522 0.573 0.651), 4-entry adaptive dash matching PDF
  assert.ok(svgPhantom.includes('data-rendering-style="PHANTOM"'));
  assert.ok(svgPhantom.includes('stroke="#8592a6"'));
  assert.ok(svgPhantom.includes('stroke-width="0.14"'));
  const dashMatch = svgPhantom.match(/data-rendering-style="PHANTOM"[^>]*stroke-dasharray="([^"]+)"/);
  assert.ok(dashMatch && dashMatch[1].split(' ').length === 4, 'Phantom stroke must use a 4-entry dash pattern');
  assert.ok(pdfPhantom.includes('0.522 0.573 0.651 RG'), 'PDF must use matching lighter phantom RGB color');
  assert.ok(pdfPhantom.includes('0.39685 w'), 'PDF must use matching 0.14mm phantom stroke width');
  const expectedPdfDash = dashMatch[1]
    .split(' ')
    .map((n) => (Number(n) * (72 / 25.4)).toFixed(5))
    .join(' ');
  assert.ok(pdfPhantom.includes(`[${expectedPdfDash}] 0.00000 d`), 'PDF phantom dash must match SVG exactly');
});

test('Real OCCT dataset & synthetic fillet/flange corpus: continuity classification, non-destructive modes, zero dims, timings', async () => {
  const rootDir = process.cwd();
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'validation', 'manifest.json'), 'utf8'));
  const targetIds = [
    'Cilindro+',
    'Cubo+',
    'Pezzo a L+',
    'Piastra con fori ciechi+',
    'Componente valvola 1',
    'componente valvola 2',
  ];

  const cases: Array<{ label: string; bytes: Buffer; filename: string; orient?: any }> = [];
  for (const id of targetIds) {
    const m = manifest.models.find((x: any) => x.id === id);
    if (!m) continue;
    cases.push({
      label: id,
      bytes: fs.readFileSync(path.join(rootDir, 'validation', m.step)),
      filename: path.basename(m.step),
      orient: { front: m.front_normal, up: m.up_reference, origin: m.view_origin },
    });
  }
  for (const syn of ['stepped_shaft_fillet', 'flange_6', 'through_hole_block'] as const) {
    cases.push({
      label: `syn:${syn}`,
      bytes: Buffer.from(buildSyntheticCorpusStep(syn)),
      filename: `${syn}.step`,
    });
  }

  try {
    for (const c of cases) {
      const t0 = performance.now();
      const job = await executeCadJob(
        {
          api_version: 'v2',
          operation: 'project',
          backend: 'OCCT',
          cad: { format: 'STEP', filename: c.filename, data_base64: c.bytes.toString('base64') },
          ...(c.orient ? { orientation: c.orient } : {}),
          outputs: { mesh: false, box_animation: false, sheet: true },
          sheet: { format: 'A3', scale: 'fit', views: ['FRONT', 'TOP', 'LEFT'], artifacts: ['svg', 'pdf'] },
        },
        rootDir
      );
      const elapsed = Math.round(performance.now() - t0);
      assert.ok(job.views && job.views.length >= 3, `${c.label}: missing views`);
      assert.equal(job.sheet?.tangent_mode, 'REMOVED', `${c.label}: default tangent_mode must be REMOVED`);

      const cont = { G0: 0, G1: 0, G2: 0, UNKNOWN: 0, sil: 0, tan: 0, sharp: 0, seam: 0, uncert: 0 };
      for (const v of job.views!) {
        for (const cv of v.curves) {
          const m = cv.tangentMeta;
          if (!m) continue;
          cont[m.continuity] = (cont[m.continuity] ?? 0) + 1;
          if (m.isSilhouette) cont.sil++;
          if (m.geometryRole === 'TANGENT_EDGE') cont.tan++;
          if (m.geometryRole === 'SHARP_EDGE') cont.sharp++;
          if (m.geometryRole === 'SEAM_EDGE') cont.seam++;
          if (!m.classificationCertified) cont.uncert++;
        }
      }
      console.log(
        `[TANGENT-QA] ${c.label.padEnd(26)} ${String(elapsed).padStart(4)}ms | G0=${cont.G0} G1=${cont.G1} G2=${cont.G2} UNK=${cont.UNKNOWN} | sil=${cont.sil} sharp=${cont.sharp} tan=${cont.tan} seam=${cont.seam} uncert=${cont.uncert}`
      );

      const threeViews = job.views!.filter((v) => v.name === 'FRONT' || v.name === 'TOP' || v.name === 'LEFT');
      const snapshot = threeViews.map((v) => v.curves.length);
      const fitScale = job.sheet!.scale;
      const shR = makeSheet(threeViews, { width_mm: 420, height_mm: 297, render_profile: 'technical', tangent_mode: 'REMOVED', scale: fitScale });
      const shP = makeSheet(threeViews, { width_mm: 420, height_mm: 297, render_profile: 'technical', tangent_mode: 'PHANTOM', scale: fitScale });
      const shV = makeSheet(threeViews, { width_mm: 420, height_mm: 297, render_profile: 'technical', tangent_mode: 'VISIBLE', scale: fitScale });
      assert.deepEqual(threeViews.map((v) => v.curves.length), snapshot, `${c.label}: curves mutated`);

      const geomR = shR.strokes.filter((s) => s.geometryRole !== undefined && !s.kind.startsWith('LEGEND_')).length;
      const geomP = shP.strokes.filter((s) => s.geometryRole !== undefined && !s.kind.startsWith('LEGEND_')).length;
      const geomV = shV.strokes.filter((s) => s.geometryRole !== undefined && !s.kind.startsWith('LEGEND_')).length;
      console.log(`             strokes R=${geomR} P=${geomP} V=${geomV}`);
      assert.ok(geomR <= geomP, `${c.label}: REMOVED must emit <= strokes than PHANTOM`);
      assert.equal(geomP, geomV, `${c.label}: PHANTOM and VISIBLE must emit equal geometry stroke count`);

      assert.equal(job.sheet!.svg.includes('data-kind="DIMENSION"'), false, `${c.label}: SVG has DIMENSION`);
      assert.equal(job.sheet!.svg.includes('Quote di ingombro'), false, `${c.label}: SVG has Quote di ingombro`);
      const pdfStr = Buffer.from(job.sheet!.pdf_base64, 'base64').toString('latin1');
      assert.ok(pdfStr.startsWith('%PDF-1.4'), `${c.label}: invalid PDF header`);
      assert.equal(pdfStr.includes('/DIMENSION_VISIBLE BMC'), false, `${c.label}: PDF has DIMENSION`);
    }
  } finally {
    await shutdownCadBackends();
  }
});
