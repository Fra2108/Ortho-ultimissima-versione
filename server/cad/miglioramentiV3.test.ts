import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import {
  canonicalViewFrameV3,
  classifyProjectionCurve,
  clipHiddenLinesAgainstVisibleRegions,
  evaluateVisibilityWithDepth,
  interpretViewCurvesV3,
  isRightHandedOrthonormalFrame,
  resolveCoincidentCurves,
  resolveFrameV3,
  splitCurveByVisibilityIntervals,
  suppressRedundantDraftEntities,
  validateCrossViewConsistencyV3,
  validateSectionTopology,
  type Curve2D,
} from './projectionV3.ts';
import { validateCrossViewConsistency } from './crossViewCheck.ts';
import { deriveTolerances } from './tolerances.ts';
import { DEFAULT_TEACHING_FRAME } from './frames.ts';
import type { WireView } from './types.ts';

process.env.ORTHOLEARN_NO_AUTOSTART = '1';

test('v3 §1: orthonormal frames are strictly right-handed across all canonical views', () => {
  const base = resolveFrameV3({ x: 1, y: 2, z: 3 }, { x: 2, y: 1, z: 0 }, { x: 0, y: 3, z: 1 });
  assert.ok(isRightHandedOrthonormalFrame(base));
  for (const view of ['FRONT', 'REAR', 'LEFT', 'RIGHT', 'TOP', 'BOTTOM', 'SECTION'] as const) {
    assert.ok(isRightHandedOrthonormalFrame(canonicalViewFrameV3(base, view)), `View ${view} not right-handed`);
  }
});

test('v3 §2: classifyProjectionCurve separates sharp/tangent/silhouette and rejects sourceless self-crossing artifacts', () => {
  const sharp = classifyProjectionCurve({
    sourceEdgeId: 'edge:12',
    sourceFaceIds: ['face:1', 'face:2'],
    visibility: 'VISIBLE',
    geometryType: 'LINE',
  });
  assert.equal(sharp.kind, 'EDGE');
  assert.equal(sharp.visible, true);
  assert.equal(sharp.accepted, true);

  const tangent = classifyProjectionCurve({
    sourceEdgeId: 'edge:15',
    sourceFaceIds: ['face:3', 'face:4'],
    visibility: 'HIDDEN',
    isTangent: true,
    occlusionRatio: 0.4,
  });
  assert.equal(tangent.kind, 'TANGENT_EDGE');
  assert.equal(tangent.visible, false);
  assert.equal(tangent.accepted, true);

  const silhouette = classifyProjectionCurve({
    sourceFaceIds: ['face:5'],
    visibility: 'VISIBLE',
    geometryType: 'ARC',
    occlusionRatio: 0.1,
  });
  assert.equal(silhouette.kind, 'SILHOUETTE');
  assert.equal(silhouette.visible, true);
  assert.equal(silhouette.accepted, true);

  const artifact = classifyProjectionCurve({
    visibility: 'VISIBLE',
    geometryType: 'POLYLINE',
    hasApparentSelfCrossing: true,
  });
  assert.equal(artifact.accepted, false);
});

test('v3 §3: splitCurveByVisibilityIntervals splits depth intervals and preserves disjoint partial hidden edges', () => {
  const curve: Curve2D = {
    id: 'c_partial',
    kind: 'EDGE',
    visible: true,
    sourceEdgeId: 'edge:42',
    points: [
      { x: 0, y: 0, zDepth: 10 },
      { x: 50, y: 0, zDepth: 10 },
      { x: 100, y: 0, zDepth: 10 },
    ],
  };

  const ctx = {
    occluderDepthAt: (pt: { x: number; y: number }) => (pt.x > 35 && pt.x < 70 ? 15 : 5),
    zTolerance: 0.25,
    minSegmentLengthMm: 0.03,
  };
  assert.equal(evaluateVisibilityWithDepth(curve, { x: 10, y: 0, zDepth: 10 }, 0.1, ctx), true);
  assert.equal(evaluateVisibilityWithDepth(curve, { x: 50, y: 0, zDepth: 10 }, 0.5, ctx), false);

  const split = splitCurveByVisibilityIntervals(curve, ctx, 40);
  assert.equal(split.intervals.length, 3);
  assert.equal(split.segments.filter((s) => s.visible).length, 2);
  assert.equal(split.segments.filter((s) => !s.visible).length, 1);

  // Disjoint parametric sub-ranges sharing sourceEdgeId MUST be preserved
  const visPart: Curve2D = {
    id: 'e42_vis',
    kind: 'EDGE',
    visible: true,
    sourceEdgeId: 'edge:42',
    parametricRange: [0, 0.35],
    points: [
      { x: 0, y: 0 },
      { x: 35, y: 0 },
    ],
  };
  const hidPart: Curve2D = {
    id: 'e42_hid',
    kind: 'HIDDEN',
    visible: false,
    sourceEdgeId: 'edge:42',
    parametricRange: [0.35, 0.7],
    points: [
      { x: 35, y: 0 },
      { x: 70, y: 0 },
    ],
  };
  const dupHid: Curve2D = {
    id: 'e42_dup',
    kind: 'HIDDEN',
    visible: false,
    sourceEdgeId: 'edge:42',
    parametricRange: [0, 0.35],
    points: [
      { x: 0, y: 0 },
      { x: 35, y: 0 },
    ],
  };
  const boreHid: Curve2D = {
    id: 'bore_hid',
    kind: 'HIDDEN',
    visible: false,
    featureId: 'cyl:bore_1',
    sourceFaceIds: ['face:9'],
    occlusionScore: 0.99,
    points: [
      { x: 10, y: 5 },
      { x: 90, y: 5 },
    ],
  };
  const clipped = clipHiddenLinesAgainstVisibleRegions([visPart, hidPart, dupHid, boreHid], [visPart]);
  assert.ok(clipped.some((c) => c.id === 'e42_hid'), 'Disjoint partial hidden interval must survive');
  assert.ok(!clipped.some((c) => c.id === 'e42_dup'), 'Overlapping duplicate hidden edge must be clipped');
  assert.ok(clipped.some((c) => c.id === 'bore_hid'), 'Feature-tagged hidden bore line must survive');
});

test('v3 §4: resolveCoincidentCurves protects EDGE over SILHOUETTE and preserves 0.3mm offset lines at eps_c=0.03mm', () => {
  const sil: Curve2D = {
    id: 'sil_1',
    kind: 'SILHOUETTE',
    visible: true,
    points: [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
    ],
  };
  const edge: Curve2D = {
    id: 'edge_1',
    kind: 'EDGE',
    visible: true,
    points: [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
    ],
  };
  const offsetEdge: Curve2D = {
    id: 'edge_offset_03',
    kind: 'EDGE',
    visible: true,
    points: [
      { x: 0, y: 0.3 },
      { x: 40, y: 0.3 },
    ],
  };

  const resolved = resolveCoincidentCurves([sil, edge, offsetEdge], { coincidenceTol: 0.03 });
  assert.ok(resolved.some((c) => c.id === 'edge_1'), 'Sharp EDGE must be preserved');
  assert.ok(resolved.some((c) => c.id === 'edge_offset_03'), '0.3mm offset edge must remain distinct (G04)');
});

test('v3 §5: suppressRedundantDraftEntities keeps distinct same-radius hole anchors and never clips PITCH_CIRCLE', () => {
  const entities = suppressRedundantDraftEntities([
    {
      id: 'pc_1',
      type: 'PITCH_CIRCLE',
      view: 'FRONT',
      anchor: { x: 0, y: 0 },
      radius: 30,
      clipped: true,
      geometry: {},
    },
    {
      id: 'cm_hole_left',
      type: 'CENTERMARK',
      view: 'FRONT',
      anchor: { x: -30, y: 0 },
      radius: 5,
      geometry: {},
    },
    {
      id: 'cm_hole_right',
      type: 'CENTERMARK',
      view: 'FRONT',
      anchor: { x: 30, y: 0 },
      radius: 5,
      geometry: {},
    },
    {
      id: 'cm_hole_right_dup',
      type: 'CENTERMARK',
      view: 'FRONT',
      anchor: { x: 30.05, y: 0.02 },
      radius: 5,
      geometry: {},
    },
  ]);

  const pc = entities.find((e) => e.id === 'pc_1');
  assert.equal(pc?.clipped, false);
  assert.equal(entities.filter((e) => e.type === 'CENTERMARK').length, 2, 'Two distinct holes must both stay');

  const rawKept = interpretViewCurvesV3(
    [
      {
        id: 'sliver',
        kind: 'EDGE',
        visible: true,
        points: [
          { x: 0, y: 0 },
          { x: 0.15, y: 0 },
        ],
      },
    ],
    'raw'
  );
  assert.equal(rawKept.length, 1);
});

test('v3 §6: validateCrossViewConsistency detects unknown 3D featureId provenance and passes matching pairs', () => {
  const v3Check = validateCrossViewConsistencyV3(
    {
      FRONT: {
        view: 'FRONT',
        backendUsed: 'OCCT',
        curves: [],
        draftEntities: [],
        diagnostics: [],
        featureSet: {
          view: 'FRONT',
          bbox2D: { minX: -50, minY: -20, maxX: 50, maxY: 20 },
          projectedFeatureIds: ['feat:known', 'feat:ghost'],
          axesCount: 1,
        },
      },
      REAR: {
        view: 'REAR',
        backendUsed: 'OCCT',
        curves: [],
        draftEntities: [],
        diagnostics: [],
        featureSet: {
          view: 'REAR',
          bbox2D: { minX: -50, minY: -20, maxX: 50, maxY: 20 },
          projectedFeatureIds: ['feat:known'],
          axesCount: 1,
        },
      },
    },
    [{ id: 'feat:known', kind: 'HOLE', center: { x: 0, y: 0, z: 0 }, radius: 5 }]
  );
  assert.equal(v3Check.consistent, false);
  assert.ok(v3Check.warnings.some((w) => w.includes('feat:ghost')));

  const tf = DEFAULT_TEACHING_FRAME;
  const tol = deriveTolerances('mm', 0.08, 1);
  const makeWire = (name: 'FRONT' | 'REAR', featId: string): WireView => ({
    name,
    frame: {
      origin: [0, 0, 0],
      right: name === 'FRONT' ? [1, 0, 0] : [-1, 0, 0],
      up: [0, 0, 1],
      view_direction: name === 'FRONT' ? [0, 1, 0] : [0, -1, 0],
    },
    curves: [
      {
        kind: 'SHARP',
        visibility: 'VISIBLE',
        points: [
          [-20, -10],
          [20, -10],
          [20, 10],
          [-20, 10],
          [-20, -10],
        ],
        provenance: {
          curveId: `${name}_c0`,
          sourceFaceIds: [1],
          featureId: featId,
          featureIds: [featId],
          semanticCategory: 'SHARP_EDGE',
          arcLengthMm: 120,
          coincidenceState: 'unique',
        },
      },
    ],
    drafting: [],
    hatching: [],
    section: false,
    metrics: {},
    provenance: [],
  });

  const okRes = validateCrossViewConsistency(
    [makeWire('FRONT', 'cyl_0'), makeWire('REAR', 'cyl_0')],
    tf,
    tol,
    [{ id: 'cyl_0', kind: 'cylinder', faceIds: [1], confidence: 1 }]
  );
  assert.equal(okRes.passed, true);

  const badRes = validateCrossViewConsistency(
    [makeWire('FRONT', 'cyl_missing'), makeWire('REAR', 'cyl_0')],
    tf,
    tol,
    [{ id: 'cyl_0', kind: 'cylinder', faceIds: [1], confidence: 1 }]
  );
  assert.equal(badRes.passed, false);
  assert.ok(badRes.diagnostics.some((d) => d.ruleId === 'R031' && d.outcome === 'FAIL'));
});

test('v3 §7: validateSectionTopology validates closed loops, holes, negative area, self-intersection, and ISO hatch angles', () => {
  const validReport = validateSectionTopology([
    {
      id: 'outer_ccw',
      isHole: false,
      bodyId: 'body:0',
      hatchAngleDeg: 45,
      points: [
        { x: 0, y: 0 },
        { x: 40, y: 0 },
        { x: 40, y: 30 },
        { x: 0, y: 30 },
        { x: 0, y: 0 },
      ],
    },
    {
      id: 'inner_hole_cw',
      isHole: true,
      bodyId: 'body:0',
      hatchAngleDeg: 45,
      points: [
        { x: 10, y: 10 },
        { x: 10, y: 20 },
        { x: 20, y: 20 },
        { x: 20, y: 10 },
        { x: 10, y: 10 },
      ],
    },
    {
      id: 'body1_ccw',
      isHole: false,
      bodyId: 'body:1',
      hatchAngleDeg: -45,
      points: [
        { x: 50, y: 0 },
        { x: 70, y: 0 },
        { x: 70, y: 20 },
        { x: 50, y: 20 },
        { x: 50, y: 0 },
      ],
    },
  ]);
  assert.equal(validReport.valid, true);
  assert.equal(validReport.closedLoopsCount, 3);
  assert.equal(validReport.holeIslandsCount, 1);
  assert.equal(validReport.hatchConsistent, true);

  const invalidReport = validateSectionTopology([
    {
      id: 'outer_cw_neg',
      isHole: false,
      bodyId: 'body:0',
      hatchAngleDeg: 45,
      points: [
        { x: 0, y: 0 },
        { x: 0, y: 30 },
        { x: 40, y: 30 },
        { x: 40, y: 0 },
        { x: 0, y: 0 },
      ],
    },
    {
      id: 'bowtie_cross',
      isHole: false,
      bodyId: 'body:0',
      hatchAngleDeg: -45, // mismatch inside body:0
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 10 },
        { x: 10, y: 0 },
        { x: 0, y: 10 },
        { x: 0, y: 0 },
      ],
    },
  ]);
  assert.equal(invalidReport.valid, false);
  assert.ok(invalidReport.negativeAreaIds.includes('outer_cw_neg'));
  assert.ok(invalidReport.selfIntersectingIds.includes('bowtie_cross'));
  assert.equal(invalidReport.hatchConsistent, false);
});

test('HTTP export endpoints produce valid SVG and PDF payloads with quoted Content-Disposition and nosniff header', async () => {
  const stepPath = path.join(process.cwd(), 'validation', 'dataset', 'Cubo+.STEP');
  const stepB64 = fs.readFileSync(stepPath).toString('base64');

  const { createOrthoLearnApp } = await import('../../server.ts');
  const app = createOrthoLearnApp(process.cwd());
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));

  try {
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;
    const headers = {
      'Content-Type': 'application/json',
      'X-OrthoLearn-Session': 'test_export_session',
    };

    const startRes = await fetch(`${base}/api/v2/jobs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        api_version: 'v2',
        operation: 'project',
        cad: { format: 'STEP', filename: 'Cubo+.STEP', data_base64: stepB64 },
        orientation: { rotations: [] },
        rear_parent: 'LEFT',
        sections: [],
        outputs: { mesh: false, box_animation: false, sheet: false },
      }),
    });
    assert.equal(startRes.status, 202);
    const { job_id } = (await startRes.json()) as { job_id: string };

    let status = 'running';
    for (let i = 0; i < 80; i++) {
      const poll = await fetch(`${base}/api/v2/jobs/${job_id}`, { headers });
      const data = (await poll.json()) as { status: string };
      status = data.status;
      if (status === 'complete' || status === 'failed') break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(status, 'complete');

    for (const fmt of ['svg', 'pdf'] as const) {
      const expRes = await fetch(`${base}/api/v2/jobs/${job_id}/export`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          format: fmt,
          options: {
            format: 'A3',
            scale: 'fit',
            views: ['FRONT', 'TOP', 'LEFT', 'RIGHT'],
            show_hidden: true,
            show_centers: true,
            tangent_mode: 'REMOVED',
          },
        }),
      });
      assert.equal(expRes.status, 200);
      const { url, filename } = (await expRes.json()) as { url: string; filename: string };
      assert.ok(filename.endsWith(`.${fmt}`));

      const fileRes = await fetch(`${base}${url}`, {
        headers: { 'X-OrthoLearn-Session': 'test_export_session' },
      });
      assert.equal(fileRes.status, 200);
      assert.equal(fileRes.headers.get('x-content-type-options'), 'nosniff');
      const disp = fileRes.headers.get('content-disposition') ?? '';
      assert.ok(disp.includes(`filename="OrthoLearn.${fmt}"`), `Expected quoted filename in ${disp}`);

      const bytes = Buffer.from(await fileRes.arrayBuffer());
      const head = bytes.subarray(0, 64).toString('utf8');
      if (fmt === 'svg') {
        assert.ok(head.includes('<svg'));
      } else {
        assert.ok(head.startsWith('%PDF-1.'));
      }
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
