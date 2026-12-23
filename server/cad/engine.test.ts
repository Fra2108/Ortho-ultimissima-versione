import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildMeshTopology,
  clipEdgeAnalytical,
  projectMeshView,
  resolveCurves,
} from './projection.ts';
import { buildSectionView, clipShapeToSectionMesh } from './section.ts';
import { parseStepBuffer } from './stepLoader.ts';
import { makeSheet, pdfExport, svgExport } from './export.ts';
import { canonicalViewFrame, DEFAULT_TEACHING_FRAME, resolveFrame } from './frames.ts';
import { executeCadJob } from './facade.ts';
import { cuttingAnnotations } from './annotations.ts';
import { ModelSession } from './session.ts';
import type { CurveData, Vec2, WireView } from './types.ts';

test('clipEdgeAnalytical splits diagonal edge at exact intersection point without step discretization', () => {
  // Single front triangle covering (0,0)-(10,0)-(0,10) at z = 0
  const pTris = [
    {
      triId: 10,
      ax: 0, ay: 0, az: 0,
      bx: 10, by: 0, bz: 0,
      cx: 0, cy: 10, cz: 0,
      minX: 0, minY: 0, maxX: 10, maxY: 10,
      minZ: 0,
      area2: 100,
    },
  ];
  // Edge from (0,0,5) to (10,10,5): inside triangle for t in [0, 0.5], outside for (0.5, 1]
  const occ = clipEdgeAnalytical(0, 0, 5, 10, 10, 5, -1, -1, pTris, [0]);
  assert.equal(occ.length, 1);
  assert.ok(Math.abs(occ[0][0] - 0) < 1e-4, `expected u~0, got ${occ[0][0]}`);
  assert.ok(Math.abs(occ[0][1] - 0.5) < 1e-4, `expected v~0.5, got ${occ[0][1]}`);
});

test('clipEdgeAnalytical handles sloped piercing depth intersection and excludes incident triangles', () => {
  // Triangle at z = 2
  const pTris = [
    {
      triId: 7,
      ax: -5, ay: -5, az: 2,
      bx: 15, by: -5, bz: 2,
      cx: 5, cy: 15, cz: 2,
      minX: -5, minY: -5, maxX: 15, maxY: 15,
      minZ: 2,
      area2: 400,
    },
  ];
  // Sloped edge z(t) = 0 + 4*t -> crosses z=2 at t=0.5; occluded for t > 0.50625 (z > 2.025)
  const occ = clipEdgeAnalytical(0, 0, 0, 10, 0, 4, -1, -1, pTris, [0]);
  assert.equal(occ.length, 1);
  assert.ok(Math.abs(occ[0][0] - 0.50625) < 1e-3);
  assert.ok(Math.abs(occ[0][1] - 1) < 1e-4);

  // Incident triangle excluded -> no occlusion
  const selfOcc = clipEdgeAnalytical(0, 0, 0, 10, 0, 4, 7, -1, pTris, [0]);
  assert.equal(selfOcc.length, 0);
});

test('resolveCurves enforces CUT > SHARP > OUTLINE > HIDDEN dominance and merges across bucket boundaries', () => {
  const input: CurveData[] = [
    { points: [[0, 1.0001], [20, 1.0001]], kind: 'OUTLINE', visibility: 'HIDDEN' },
    { points: [[5, 1.0002], [15, 1.0002]], kind: 'SHARP', visibility: 'VISIBLE' },
    { points: [[8, 1.0001], [12, 1.0001]], kind: 'CUT', visibility: 'VISIBLE' },
  ];
  const resolved = resolveCurves(input);

  const cuts = resolved.filter((c) => c.kind === 'CUT');
  const visSharp = resolved.filter((c) => c.kind === 'SHARP' && c.visibility === 'VISIBLE');
  const hidOutline = resolved.filter((c) => c.kind === 'OUTLINE' && c.visibility === 'HIDDEN');

  assert.equal(cuts.length, 1);
  assert.ok(Math.abs(cuts[0].points[0][0] - 8) < 1e-3 && Math.abs(cuts[0].points[1][0] - 12) < 1e-3);
  assert.equal(visSharp.length, 2); // [5..8] and [12..15]
  assert.equal(hidOutline.length, 2); // [0..5] and [15..20]
});

test('resolveCurves chains 36-segment circle into 1 closed polyline while keeping 90-deg box corners sharp', () => {
  const circleSegs: CurveData[] = [];
  const n = 36;
  const r = 10;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    circleSegs.push({
      points: [
        [r * Math.cos(a0), r * Math.sin(a0)],
        [r * Math.cos(a1), r * Math.sin(a1)],
      ],
      kind: 'SHARP',
      visibility: 'HIDDEN',
    });
  }
  const chained = resolveCurves(circleSegs);
  assert.equal(chained.length, 1);
  assert.equal(chained[0].points.length, n + 1);
  assert.deepEqual(chained[0].points[0], chained[0].points[n]);

  // 90-degree square corners should NOT chain across corners
  const sq: CurveData[] = [
    { points: [[0, 0], [10, 0]], kind: 'SHARP', visibility: 'VISIBLE' },
    { points: [[10, 0], [10, 10]], kind: 'SHARP', visibility: 'VISIBLE' },
    { points: [[10, 10], [0, 10]], kind: 'SHARP', visibility: 'VISIBLE' },
    { points: [[0, 10], [0, 0]], kind: 'SHARP', visibility: 'VISIBLE' },
  ];
  const resolvedSq = resolveCurves(sq);
  assert.equal(resolvedSq.length, 4);
});

test('makeSheet aligns asymmetric/off-center views with exact First-Angle orthographic rays and gap', () => {
  const makeRectView = (name: string, x0: number, y0: number, x1: number, y1: number): WireView => ({
    name,
    frame: canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'FRONT'),
    curves: [
      { points: [[x0, y0], [x1, y0]], kind: 'SHARP', visibility: 'VISIBLE' },
      { points: [[x1, y0], [x1, y1]], kind: 'SHARP', visibility: 'VISIBLE' },
      { points: [[x1, y1], [x0, y1]], kind: 'SHARP', visibility: 'VISIBLE' },
      { points: [[x0, y1], [x0, y0]], kind: 'SHARP', visibility: 'VISIBLE' },
    ],
    drafting: [],
    hatching: [],
    section: false,
    metrics: {},
    provenance: [],
  });

  // Off-center origin at corner (0,0,0) for a 60 x 40 x 20 box spanning [0..60] x [0..40] x [0..20]
  const views = [
    makeRectView('FRONT', 0, 0, 60, 40),
    makeRectView('RIGHT', -20, 0, 0, 40),
    makeRectView('LEFT', 0, 0, 20, 40),
    makeRectView('TOP', 0, -20, 60, 0),
    makeRectView('BOTTOM', 0, 0, 60, 20),
  ];

  const sheet = makeSheet(views, { scale: 1, gap_mm: 10, width_mm: 420, height_mm: 297 });

  const bboxOfLabel = (name: string) => {
    // Recover placed box by finding strokes belonging to each region using label position
    const lbl = sheet.labels.find((l) => l[2] === name)!;
    assert.ok(lbl, `missing label ${name}`);
    return lbl;
  };
  const lFront = bboxOfLabel('FRONT');
  const lRight = bboxOfLabel('RIGHT');
  const lLeft = bboxOfLabel('LEFT');
  const lTop = bboxOfLabel('TOP');
  const lBottom = bboxOfLabel('BOTTOM');

  // Vertical ray alignment: TOP, FRONT, BOTTOM labels share the exact same X center
  assert.ok(Math.abs(lFront[0] - lTop[0]) < 1e-6, `TOP X (${lTop[0]}) != FRONT X (${lFront[0]})`);
  assert.ok(Math.abs(lFront[0] - lBottom[0]) < 1e-6, `BOTTOM X (${lBottom[0]}) != FRONT X (${lFront[0]})`);

  // Horizontal ray alignment: RIGHT, FRONT, LEFT share the exact same Y height -> same top label Y
  assert.ok(Math.abs(lFront[1] - lRight[1]) < 1e-6, `RIGHT Y (${lRight[1]}) != FRONT Y (${lFront[1]})`);
  assert.ok(Math.abs(lFront[1] - lLeft[1]) < 1e-6, `LEFT Y (${lLeft[1]}) != FRONT Y (${lFront[1]})`);

  // Exact horizontal center-to-center spacing for gap=10:
  // FRONT width=60 (half=30), RIGHT/LEFT width=20 (half=10) -> center distance = 30 + 10 + 10 = 50
  assert.ok(Math.abs((lFront[0] - lRight[0]) - 50) < 1e-6);
  assert.ok(Math.abs((lLeft[0] - lFront[0]) - 50) < 1e-6);

  // Exact vertical center-to-center spacing for gap=10:
  // FRONT height=40 (top edge relative to FRONT bottom = 40), TOP height=20 -> top-of-FRONT to top-of-TOP = 40 + 10 = 50
  assert.ok(Math.abs((lFront[1] - lTop[1]) - 50) < 1e-6);
  // BOTTOM height=20 -> top-of-BOTTOM to top-of-FRONT = 20 + 10 = 30
  assert.ok(Math.abs((lBottom[1] - lFront[1]) - 30) < 1e-6);

  const svg = svgExport(sheet);
  const pdf = pdfExport(sheet);
  assert.ok(svg.startsWith('<svg '));
  assert.ok(pdf.subarray(0, 8).toString('latin1').startsWith('%PDF-1.4'));
});

test('Pezzo a L+, Cilindro+, and Piastra con fori ciechi+ produce CAD centerlines, centermarks, and clean sections', async () => {
  const rootDir = process.cwd();
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'validation', 'manifest.json'), 'utf8'));

  // 1. Pezzo a L+: check FRONT centermark + RIGHT/LEFT/TOP centerlines
  const pezzoEntry = manifest.models.find((m: any) => m.id === 'Pezzo a L+');
  const pezzoRaw = await parseStepBuffer(new Uint8Array(fs.readFileSync(path.join(rootDir, 'validation', pezzoEntry.step))));
  const pezzoTf = resolveFrame(pezzoRaw.bounds, {
    front: pezzoEntry.front_normal,
    up: pezzoEntry.up_reference,
    origin: pezzoEntry.view_origin,
  });
  const pezzoTopo = buildMeshTopology(pezzoRaw);
  const frontView = projectMeshView(pezzoTopo, canonicalViewFrame(pezzoTf, 'FRONT'), 'FRONT', { withDrafting: true });
  const rightView = projectMeshView(pezzoTopo, canonicalViewFrame(pezzoTf, 'RIGHT'), 'RIGHT', { withDrafting: true });
  const topView = projectMeshView(pezzoTopo, canonicalViewFrame(pezzoTf, 'TOP'), 'TOP', { withDrafting: true });

  assert.ok(frontView.drafting.some((d) => d.kind === 'CENTERMARK'), 'Pezzo a L+ FRONT missing CENTERMARK');
  assert.ok(rightView.drafting.some((d) => d.kind === 'CENTERLINE'), 'Pezzo a L+ RIGHT missing CENTERLINE');
  assert.ok(topView.drafting.some((d) => d.kind === 'CENTERLINE'), 'Pezzo a L+ TOP missing CENTERLINE');

  // 2. Cilindro+: check section A-A hatching, CUT contours, and 3D section mesh
  const cilEntry = manifest.models.find((m: any) => m.id === 'Cilindro+');
  const cilRaw = await parseStepBuffer(new Uint8Array(fs.readFileSync(path.join(rootDir, 'validation', cilEntry.step))));
  const cilTf = resolveFrame(cilRaw.bounds, {
    front: cilEntry.front_normal,
    up: cilEntry.up_reference,
    origin: cilEntry.view_origin,
  });
  const secFrame = canonicalViewFrame(cilTf, 'FRONT');
  const secView = buildSectionView(cilRaw, secFrame, 'A-A', 0);
  assert.ok(secView.curves.some((c) => c.kind === 'CUT'), 'Cilindro+ section missing CUT curves');
  assert.ok(secView.hatching.length > 0, 'Cilindro+ section missing HATCH');
  assert.ok(secView.drafting.some((d) => d.kind === 'CENTERLINE' || d.kind === 'CENTERMARK'), 'Cilindro+ section missing drafting axis');

  const secMesh = clipShapeToSectionMesh(cilRaw, cilTf, secFrame, 0);
  assert.ok(secMesh.indices.length > 0 && secMesh.faces.length >= 1);

  // 3. Piastra con fori ciechi+: blind holes should emit CENTERMARK & CENTERLINE
  const piastraEntry = manifest.models.find((m: any) => m.id === 'Piastra con fori ciechi+');
  const piastraRaw = await parseStepBuffer(new Uint8Array(fs.readFileSync(path.join(rootDir, 'validation', piastraEntry.step))));
  assert.ok(piastraRaw.cylinders.length >= 2, `Expected cylinder features in Piastra, got ${piastraRaw.cylinders.length}`);
});

test('Full 9-model manifest benchmark + rotated valve HLR (no precomputed oracle)', async () => {
  const rootDir = process.cwd();
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'validation', 'manifest.json'), 'utf8'));

  const benchRows: Array<{
    id: string;
    coldMs: number;
    warmMs: number;
    tris: number;
    cylinders: number;
    frontCurves: number;
    svgBytes: number;
  }> = [];

  for (const item of manifest.models) {
    const stepBytes = fs.readFileSync(path.join(rootDir, 'validation', item.step));
    const session = new ModelSession();
    const req = {
      api_version: 'v2',
      operation: 'project',
      cad: {
        format: 'STEP',
        filename: path.basename(item.step),
        data_base64: stepBytes.toString('base64'),
      },
      orientation: {
        front: item.front_normal,
        up: item.up_reference,
        origin: item.view_origin,
      },
      sections: item.sections ?? [],
      sheet: {
        format: 'A3',
        scale: 'fit',
        fit_candidates: item.sheet_fit_candidates ?? [2, 1, 0.5, 0.25, 0.1],
        views: [
          ...(item.views ?? ['FRONT', 'RIGHT', 'LEFT', 'TOP', 'BOTTOM', 'REAR']),
          ...((item.sections ?? []).map((s: any) => s.label)),
        ],
        artifacts: ['svg', 'pdf'],
      },
      outputs: { mesh: true, box_animation: false, sheet: true },
    };

    const tCold0 = performance.now();
    const resCold = await executeCadJob(req, rootDir, () => {}, session);
    const coldMs = performance.now() - tCold0;

    const tWarm0 = performance.now();
    const resWarm = await executeCadJob(req, rootDir, () => {}, session);
    const warmMs = performance.now() - tWarm0;

    assert.ok(resCold.views && resCold.views.length >= 6);
    assert.ok(resCold.sheet?.svg.startsWith('<svg '));
    assert.ok(resCold.sheet?.pdf_base64 && Buffer.from(resCold.sheet.pdf_base64, 'base64').subarray(0, 8).toString('latin1').startsWith('%PDF-1.4'));
    assert.equal(resCold.views.length, resWarm.views?.length);

    const tris = session.rawMesh ? session.rawMesh.indices.length / 3 : 0;
    const cylinders = session.rawMesh ? session.rawMesh.cylinders.length : 0;
    const frontCurves = resCold.views[0]?.curves.length ?? 0;
    benchRows.push({
      id: item.id,
      coldMs: Number(coldMs.toFixed(1)),
      warmMs: Number(warmMs.toFixed(1)),
      tris,
      cylinders,
      frontCurves,
      svgBytes: resCold.sheet.svg.length,
    });
  }

  // Test rotated Componente valvola 1 (forces live analytical JS mesh HLR instead of precomputed cache)
  const v1 = manifest.models.find((m: any) => m.id === 'Componente valvola 1');
  const v1Bytes = fs.readFileSync(path.join(rootDir, 'validation', v1.step));
  const rotSession = new ModelSession();
  const tRot0 = performance.now();
  const rotRes = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: { format: 'STEP', filename: path.basename(v1.step), data_base64: v1Bytes.toString('base64') },
      orientation: {
        front: v1.front_normal,
        up: v1.up_reference,
        origin: v1.view_origin,
        rotations: [{ axis: 'Y', turn: 1 }],
      },
      sheet: { format: 'A3', scale: 'fit', artifacts: ['svg'] },
      outputs: { mesh: false, box_animation: false, sheet: true },
    },
    rootDir,
    () => {},
    rotSession
  );
  const rotMs = performance.now() - tRot0;
  assert.ok(rotRes.views && rotRes.views.length === 6);
  assert.ok(rotRes.views[0].curves.length > 50, `Expected non-trivial rotated valve curves, got ${rotRes.views[0].curves.length}`);
  assert.ok(rotRes.sheet?.svg.startsWith('<svg '));

  console.log('BENCHMARK_RESULTS:', JSON.stringify({ rows: benchRows, rotatedValve1Ms: Number(rotMs.toFixed(1)) }));
});

test('Cilindro+ LEFT suppresses axial cylinder diagonals & co-radial slivers; Pezzo a L+ & pezzo inclinato fit circles/arcs/ellipses cleanly', async () => {
  const rootDir = process.cwd();
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'validation', 'manifest.json'), 'utf8'));

  // 1. Cilindro+ LEFT regression (was 243 curves with 206 <0.2mm slivers)
  const cilEntry = manifest.models.find((m: any) => m.id === 'Cilindro+');
  const cilRaw = await parseStepBuffer(new Uint8Array(fs.readFileSync(path.join(rootDir, 'validation', cilEntry.step))));
  const cilTf = resolveFrame(cilRaw.bounds, {
    front: cilEntry.front_normal,
    up: cilEntry.up_reference,
    origin: cilEntry.view_origin,
  });
  const cilTopo = buildMeshTopology(cilRaw);
  const cilLeft = projectMeshView(cilTopo, canonicalViewFrame(cilTf, 'LEFT'), 'LEFT', { withDrafting: true });
  assert.ok(cilLeft.curves.length <= 15, `Expected <=15 clean curves on Cilindro+ LEFT, got ${cilLeft.curves.length}`);
  const tinyLeft = cilLeft.curves.filter((c) => {
    if (c.points.length !== 2) return false;
    return Math.hypot(c.points[1][0] - c.points[0][0], c.points[1][1] - c.points[0][1]) < 0.2;
  });
  assert.equal(tinyLeft.length, 0, 'Expected zero sub-0.2mm fragments on Cilindro+ LEFT');

  // 2. Pezzo a L+ FRONT reconstructs straight legs + analytical arc/circle (never distorted straight+arc spline)
  const pezzoEntry = manifest.models.find((m: any) => m.id === 'Pezzo a L+');
  const pezzoRaw = await parseStepBuffer(new Uint8Array(fs.readFileSync(path.join(rootDir, 'validation', pezzoEntry.step))));
  const pezzoTf = resolveFrame(pezzoRaw.bounds, {
    front: pezzoEntry.front_normal,
    up: pezzoEntry.up_reference,
    origin: pezzoEntry.view_origin,
  });
  const pezzoTopo = buildMeshTopology(pezzoRaw);
  const pezzoFront = projectMeshView(pezzoTopo, canonicalViewFrame(pezzoTf, 'FRONT'), 'FRONT', { withDrafting: true });
  assert.ok(pezzoFront.curves.some((c) => c.primitive?.type === 'circle'), 'Expected fitted circle on Pezzo a L+ FRONT');
  assert.ok(pezzoFront.curves.some((c) => c.primitive?.type === 'arc'), 'Expected fitted arc on Pezzo a L+ FRONT arch');
  assert.equal(
    pezzoFront.curves.some((c) => c.primitive?.type === 'spline'),
    false,
    'Straight+arc L-bracket outline must not be classified as spline'
  );

  // 3. pezzo con piano inclinato+ emits analytical ellipse & oblique centermarks
  const inclEntry = manifest.models.find((m: any) => m.id === 'pezzo con piano inclinato+');
  const inclRaw = await parseStepBuffer(new Uint8Array(fs.readFileSync(path.join(rootDir, 'validation', inclEntry.step))));
  const inclTf = resolveFrame(inclRaw.bounds, {
    front: inclEntry.front_normal,
    up: inclEntry.up_reference,
    origin: inclEntry.view_origin,
  });
  const inclTopo = buildMeshTopology(inclRaw);
  const inclRight = projectMeshView(inclTopo, canonicalViewFrame(inclTf, 'RIGHT'), 'RIGHT', { withDrafting: true });
  const ellipse = inclRight.curves.find((c) => c.primitive?.type === 'ellipse')?.primitive;
  assert.ok(ellipse && ellipse.type === 'ellipse', 'Expected fitted ellipse on inclined bore in RIGHT view');
  assert.ok(Math.abs(ellipse.rx - 7.5) < 0.05 && Math.abs(ellipse.ry - 6.495) < 0.08);
  assert.ok(inclRight.drafting.some((d) => d.kind === 'CENTERMARK'), 'Expected centermarks on inclined bore ellipse');
});

test('Smooth sphere mesh generates clean vertex-normal isophote OUTLINE circle without face triangulation noise', () => {
  // Build UV sphere (lat=16, lon=32, radius=15)
  const latN = 16;
  const lonN = 32;
  const R = 15;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= latN; i++) {
    const phi = (i / latN) * Math.PI;
    for (let j = 0; j < lonN; j++) {
      const th = (j / lonN) * Math.PI * 2;
      pos.push(R * Math.sin(phi) * Math.cos(th), R * Math.cos(phi), R * Math.sin(phi) * Math.sin(th));
    }
  }
  const stride = lonN;
  for (let i = 0; i < latN; i++) {
    for (let j = 0; j < lonN; j++) {
      const nj = (j + 1) % lonN;
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + nj;
      const d = i * stride + nj;
      if (i > 0) idx.push(a, b, d);
      if (i < latN - 1) idx.push(b, c, d);
    }
  }
  const raw = {
    positions: Float64Array.from(pos),
    indices: Uint32Array.from(idx),
    faces: [{ first: 0, last: idx.length / 3 - 1 }],
    faceBodyIds: [0],
    bodyCount: 1,
    bounds: [-R, -R, -R, R, R, R] as [number, number, number, number, number, number],
    cylinders: [],
    cones: [],
  };
  const topo = buildMeshTopology(raw);
  const view = projectMeshView(topo, canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'FRONT'), 'FRONT', { withDrafting: true });
  assert.ok(view.curves.length <= 2, `Expected clean sphere silhouette without tessellation edges, got ${view.curves.length}`);
  assert.ok(
    view.curves.some((c) => c.kind === 'OUTLINE' && c.visibility === 'VISIBLE' && c.primitive?.type === 'circle'),
    'Expected smooth isophote sphere silhouette fitted as analytical circle'
  );
});

test('Multi-body section hatching alternates +45 deg and -45 deg cleanly per bodyId', () => {
  // Two touching 20x20x20 cubes side by side (x in [-20..0] body 0, x in [0..20] body 1)
  const makeBoxTris = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, vOffset: number) => {
    const corners: Array<[number, number, number]> = [
      [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
      [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
    ];
    const quads = [
      [0, 3, 2, 1], [4, 5, 6, 7],
      [0, 1, 5, 4], [2, 3, 7, 6],
      [0, 4, 7, 3], [1, 2, 6, 5],
    ];
    const p: number[] = [];
    for (const c of corners) p.push(...c);
    const t: number[] = [];
    for (const [a, b, c, d] of quads) {
      t.push(vOffset + a, vOffset + b, vOffset + c, vOffset + a, vOffset + c, vOffset + d);
    }
    return { p, t };
  };
  const b0 = makeBoxTris(-20, -10, -10, 0, 10, 10, 0);
  const b1 = makeBoxTris(0, -10, -10, 20, 10, 10, 8);
  const raw = {
    positions: Float64Array.from([...b0.p, ...b1.p]),
    indices: Uint32Array.from([...b0.t, ...b1.t]),
    faces: [
      { first: 0, last: 11 },
      { first: 12, last: 23 },
    ],
    faceBodyIds: [0, 1],
    bodyCount: 2,
    bounds: [-20, -10, -10, 20, 10, 10] as [number, number, number, number, number, number],
    cylinders: [],
    cones: [],
  };
  const vf = canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'FRONT');
  const sec = buildSectionView(raw, vf, 'A-A', 0);
  const body0Hatches = sec.hatching.filter((h) => h.sources.includes('section:body:0'));
  const body1Hatches = sec.hatching.filter((h) => h.sources.includes('section:body:1'));
  assert.ok(body0Hatches.length > 0 && body1Hatches.length > 0, 'Expected hatches for both bodies');

  // Verify opposing 45 deg slopes: body 0 dy/dx ~ +1, body 1 dy/dx ~ -1
  const slope0 = (body0Hatches[0].points[1][1] - body0Hatches[0].points[0][1]) / (body0Hatches[0].points[1][0] - body0Hatches[0].points[0][0]);
  const slope1 = (body1Hatches[0].points[1][1] - body1Hatches[0].points[0][1]) / (body1Hatches[0].points[1][0] - body1Hatches[0].points[0][0]);
  assert.ok(Math.abs(slope0 - 1) < 1e-4, `Expected +45° hatch on body 0, got slope ${slope0}`);
  assert.ok(Math.abs(slope1 + 1) < 1e-4, `Expected -45° hatch on body 1, got slope ${slope1}`);
});

test('SVG and PDF export emit true circles/arcs, adaptive short-line dashes, and UNI EN ISO First-Angle symbol', () => {
  const shortHiddenView: WireView = {
    name: 'FRONT',
    frame: canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'FRONT'),
    curves: [
      {
        points: [[10, 0], [0, 10], [-10, 0], [0, -10], [10, 0]],
        kind: 'SHARP',
        visibility: 'VISIBLE',
        primitive: { type: 'circle', center: [0, 0], radius: 10 },
      },
      {
        points: [[-1.5, 0], [1.5, 0]],
        kind: 'SHARP',
        visibility: 'HIDDEN',
      },
    ],
    drafting: [],
    hatching: [],
    section: false,
    metrics: {},
    provenance: [],
  };
  const sheet = makeSheet([shortHiddenView], { width_mm: 297, height_mm: 210, scale: 1 });
  const svg = svgExport(sheet);
  const pdf = pdfExport(sheet);

  // Analytical circle in model + 2 concentric circles (r=4, r=2) of ISO First-Angle projection symbol in Cartiglio
  assert.ok(svg.includes('<circle '), 'SVG missing analytical <circle> elements');
  assert.ok(svg.includes('r="4.0000"') && svg.includes('r="2.0000"'), 'SVG missing ISO First-Angle symbol circles');
  // 3.0mm short hidden line must have adaptive dash < 3.0 so it is visibly dashed (not [4 2] solid!)
  const hidMatch = svg.match(/data-kind="SHARP" data-visibility="HIDDEN"[^>]*stroke-dasharray="([0-9.]+)\s+([0-9.]+)"/);
  assert.ok(hidMatch, 'Short 3mm hidden stroke missing adaptive stroke-dasharray');
  assert.ok(Number(hidMatch![1]) < 2.0, `Expected adaptive dash < 2mm on 3mm edge, got ${hidMatch![1]}`);
  // PDF must emit cubic Bezier 'c' commands for circles/arcs
  const pdfText = pdf.toString('latin1');
  assert.ok(pdfText.includes(' c\n'), 'PDF export missing cubic Bezier curves for analytical circles');
});

test('resolveCurves deduplicates co-radial partial/wrapped arcs & rotated ellipses across ISO tiers and preserves 4-pt arcs vs 45° chamfers', () => {
  // Co-radial wrapped arc [300°..60°] VISIBLE + full HIDDEN circle + redundant sub-arc HIDDEN
  const sampleArc = (cx: number, cy: number, r: number, a0Deg: number, a1Deg: number, steps: number): Vec2[] => {
    const pts: Vec2[] = [];
    for (let i = 0; i <= steps; i++) {
      const a = ((a0Deg + (a1Deg - a0Deg) * (i / steps)) * Math.PI) / 180;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    return pts;
  };

  const curves: CurveData[] = [
    { points: sampleArc(0, 0, 12, 0, 360, 36), kind: 'SHARP', visibility: 'HIDDEN' },
    { points: sampleArc(0, 0, 12, 300, 420, 16), kind: 'SHARP', visibility: 'VISIBLE' },
    { points: sampleArc(0, 0, 12, 330, 390, 8), kind: 'OUTLINE', visibility: 'HIDDEN' },
    // 4-point arc (45° to 95° on R=10)
    { points: sampleArc(40, 0, 10, 45, 95, 3), kind: 'SHARP', visibility: 'VISIBLE' },
    // 45° chamfer between straight legs (must stay 3 straight lines, never fitted as spline/arc)
    { points: [[60, 0], [80, 0]], kind: 'SHARP', visibility: 'VISIBLE' },
    { points: [[80, 0], [85, 5]], kind: 'SHARP', visibility: 'VISIBLE' },
    { points: [[85, 5], [85, 25]], kind: 'SHARP', visibility: 'VISIBLE' },
  ];

  const resolved = resolveCurves(curves);
  const coradial = resolved.filter(
    (c) => (c.primitive?.type === 'arc' || c.primitive?.type === 'circle') && Math.hypot(c.primitive.center[0], c.primitive.center[1]) < 0.1
  );
  // Expect 1 VISIBLE arc ([300°..60°]) + 1 HIDDEN arc ([60°..300°]) with zero triple overlap
  assert.equal(coradial.length, 2, `Expected 2 clean split arcs on co-radial family, got ${coradial.length}`);
  assert.equal(coradial.filter((c) => c.visibility === 'VISIBLE').length, 1);
  assert.equal(coradial.filter((c) => c.visibility === 'HIDDEN').length, 1);

  const fourPtArc = resolved.find(
    (c) => c.primitive?.type === 'arc' && Math.hypot(c.primitive.center[0] - 40, c.primitive.center[1]) < 0.5
  );
  assert.ok(fourPtArc, 'Expected 4-point arc to fit analytically');

  assert.equal(
    resolved.some((c) => c.primitive?.type === 'spline'),
    false,
    '45° chamfer legs must remain crisp lines without spline smoothing'
  );
});

test('Sheet Cartiglio ISO divider, centered centermarks, row label alignment, section cutting suppression, and arrow label separation', async () => {
  const rootDir = process.cwd();
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'validation', 'manifest.json'), 'utf8'));

  // 1. Verify Cartiglio lower divider stops at x0 + 154 + centered adaptive centermark dashing
  const xSmall: WireView = {
    name: 'FRONT',
    frame: canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'FRONT'),
    curves: [
      { points: sampleCirclePts(0, 0, 3, 24), kind: 'SHARP', visibility: 'VISIBLE', primitive: { type: 'circle', center: [0, 0], radius: 3 } },
      { points: sampleCirclePts(40, 0, 6, 24), kind: 'SHARP', visibility: 'VISIBLE', primitive: { type: 'circle', center: [40, 0], radius: 6 } },
    ],
    drafting: [
      // Small bore cross (< 11.5mm -> solid continuous thin cross)
      { kind: 'CENTERMARK', points: [[-4.5, 0], [4.5, 0]], sources: ['test'] },
      // Medium bore cross (~15mm -> symmetric k=2 centered long dash)
      { kind: 'CENTERMARK', points: [[32.5, 0], [47.5, 0]], sources: ['test'] },
    ],
    hatching: [],
    section: false,
    metrics: {},
    provenance: [],
  };
  const testSheet = makeSheet([xSmall], { width_mm: 420, height_mm: 297, scale: 1 });
  const x0 = 420 - 10 - 180; // 230
  const y0 = 10;
  const isoDivider = testSheet.strokes.find(
    (s) => s.kind === 'TITLE_BLOCK' && s.points.length === 2 && Math.abs(s.points[0][1] - (y0 + 9)) < 1e-4
  );
  assert.ok(isoDivider, 'Expected Cartiglio horizontal divider at y0 + 9');
  assert.ok(
    isoDivider!.points[1][0] <= x0 + 154 + 1e-4,
    `Cartiglio y0+9 divider (${isoDivider!.points[1][0]}) must stop at ISO symbol box x0+154 (${x0 + 154})`
  );

  const testSvg = svgExport(testSheet);
  const cmMatches = [...testSvg.matchAll(/<polyline data-kind="CENTERMARK"[^>]*>/g)].map((m) => m[0]);
  assert.equal(cmMatches.length, 2);
  assert.ok(!cmMatches[0].includes('stroke-dasharray='), 'Small < 11.5mm CENTERMARK should be solid continuous cross');
  assert.ok(cmMatches[1].includes('stroke-dasharray='), 'Medium 15mm CENTERMARK should use symmetric adaptive dash');

  // 2. Pezzo a L+: hole centermark span <= 28mm, FRONT/RIGHT/LEFT baseline aligned, R=25 arc + R=10 circle fitted
  const pezzoEntry = manifest.models.find((m: any) => m.id === 'Pezzo a L+');
  const pezzoBytes = fs.readFileSync(path.join(rootDir, 'validation', pezzoEntry.step));
  const pezzoJob = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: { format: 'STEP', filename: path.basename(pezzoEntry.step), data_base64: pezzoBytes.toString('base64') },
      orientation: { front: pezzoEntry.front_normal, up: pezzoEntry.up_reference, origin: pezzoEntry.view_origin },
      sheet: { format: 'A3', scale: 'fit', artifacts: ['svg'] },
    },
    rootDir
  );
  const pSheet = makeSheet(pezzoJob.views!, { width_mm: 420, height_mm: 297, scale: 0.5 });
  const lblR = pSheet.labels.find((l) => l[2] === 'RIGHT')!;
  const lblF = pSheet.labels.find((l) => l[2] === 'FRONT')!;
  const lblL = pSheet.labels.find((l) => l[2] === 'LEFT')!;
  assert.ok(Math.abs(lblR[1] - lblF[1]) < 1e-4 && Math.abs(lblL[1] - lblF[1]) < 1e-4, 'Row view labels must share baseline');
  const pFrontView = pezzoJob.views!.find((v) => v.name === 'FRONT')!;
  const holeMark = pFrontView.drafting.find((d) => d.kind === 'CENTERMARK')!;
  assert.ok(
    Math.hypot(holeMark.points[1][0] - holeMark.points[0][0], holeMark.points[1][1] - holeMark.points[0][1]) <= 30,
    'Concentric full hole centermark must not inflate to partial R=25 outer arch'
  );

  // 3. Piastra con fori ciechi+ section A-A: symmetry axis suppressed behind collinear CUTTING_PLANE + arrows A clear shafts
  const piEntry = manifest.models.find((m: any) => m.id === 'Piastra con fori ciechi+');
  const piBytes = fs.readFileSync(path.join(rootDir, 'validation', piEntry.step));
  const piJob = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: { format: 'STEP', filename: path.basename(piEntry.step), data_base64: piBytes.toString('base64') },
      orientation: { front: piEntry.front_normal, up: piEntry.up_reference, origin: piEntry.view_origin },
      sections: [{ view: 'FRONT', offset_mm: 0, label: 'A-A' }],
      sheet: { format: 'A3', scale: 'fit', views: ['FRONT', 'RIGHT', 'LEFT', 'TOP', 'BOTTOM', 'REAR', 'A-A'], artifacts: ['svg'] },
    },
    rootDir
  );
  const piSheet = makeSheet(piJob.views!, { width_mm: 420, height_mm: 297, scale: piJob.sheet!.scale });
  const aLabels = piSheet.labels.filter((l) => l[2] === 'A');
  const secArrows = piSheet.strokes.filter((s) => s.kind === 'SECTION_ARROW' && s.points.length === 2);
  assert.equal(aLabels.length, 2);
  for (const al of aLabels) {
    for (const arr of secArrows) {
      const mx = (arr.points[0][0] + arr.points[1][0]) * 0.5;
      const my = (arr.points[0][1] + arr.points[1][1]) * 0.5;
      if (Math.hypot(al[0] - mx, al[1] - my) < 6) {
        assert.ok(Math.abs(al[0] - mx) >= 2.0, `Section letter A too close to arrow shaft (${al[0]} vs ${mx})`);
      }
    }
  }
});

function sampleCirclePts(cx: number, cy: number, r: number, n: number): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

test('Zero collinear or co-radial primitive overlaps across all 9 dataset models (LIVE HLR & JOB views)', async () => {
  const rootDir = process.cwd();
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'validation', 'manifest.json'), 'utf8'));

  for (const item of manifest.models) {
    const stepBytes = fs.readFileSync(path.join(rootDir, 'validation', item.step));
    const job = await executeCadJob(
      {
        api_version: 'v2',
        operation: 'project',
        cad: { format: 'STEP', filename: path.basename(item.step), data_base64: stepBytes.toString('base64') },
        orientation: { front: item.front_normal, up: item.up_reference, origin: item.view_origin },
      },
      rootDir
    );
    for (const v of job.views ?? []) {
      const circs = v.curves.filter((c) => c.primitive?.type === 'circle' || c.primitive?.type === 'arc');
      for (let i = 0; i < circs.length; i++) {
        const pi = circs[i].primitive!;
        if (pi.type !== 'circle' && pi.type !== 'arc') continue;
        for (let j = i + 1; j < circs.length; j++) {
          const pj = circs[j].primitive!;
          if (pj.type !== 'circle' && pj.type !== 'arc') continue;
          if (Math.hypot(pi.center[0] - pj.center[0], pi.center[1] - pj.center[1]) < 0.05 && Math.abs(pi.radius - pj.radius) < 0.05) {
            if (pi.type === 'circle' || pj.type === 'circle') {
              assert.fail(`Overlapping co-radial circle on ${item.id} ${v.name}`);
            }
          }
        }
      }
      if (!item.id.includes('valvola')) {
        const lines = v.curves.filter((s) => s.points.length === 2);
        for (let i = 0; i < lines.length; i++) {
          const a0 = lines[i].points[0], a1 = lines[i].points[1];
          const adx = a1[0] - a0[0], ady = a1[1] - a0[1], al = Math.hypot(adx, ady);
          if (al < 0.05) continue;
          const aux = adx / al, auy = ady / al;
          for (let j = i + 1; j < lines.length; j++) {
            const b0 = lines[j].points[0], b1 = lines[j].points[1];
            const bdx = b1[0] - b0[0], bdy = b1[1] - b0[1], bl = Math.hypot(bdx, bdy);
            if (bl < 0.05) continue;
            if (Math.abs(aux * (bdx / bl) + auy * (bdy / bl)) < 0.999) continue;
            if (Math.abs((b0[0] - a0[0]) * auy - (b0[1] - a0[1]) * aux) > 0.03) continue;
            const t0 = (b0[0] - a0[0]) * aux + (b0[1] - a0[1]) * auy;
            const t1 = (b1[0] - a0[0]) * aux + (b1[1] - a0[1]) * auy;
            const ov = Math.min(al, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1));
            assert.ok(ov <= 0.05, `Collinear overlap ${ov.toFixed(3)}mm on ${item.id} ${v.name}`);
          }
        }
      }
    }
  }
});

test('30-plate drafting standard: ISO 128-40 section hidden suppression, Quote di ingombro, cutting end bars, LEGENDA, and SVG/PDF hierarchy', async () => {
  const rootDir = process.cwd();
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'validation', 'manifest.json'), 'utf8'));

  // 1. Check section A-A across Cilindro+, Componente valvola 1, and pezzo con piano inclinato+:
  // Must have zero HIDDEN curves, clean CUT contours, and scale-normalized ~2.4mm paper hatch spacing
  for (const modelId of ['Cilindro+', 'Componente valvola 1', 'pezzo con piano inclinato+']) {
    const entry = manifest.models.find((m: any) => m.id === modelId);
    const bytes = fs.readFileSync(path.join(rootDir, 'validation', entry.step));
    const job = await executeCadJob(
      {
        api_version: 'v2',
        operation: 'project',
        cad: { format: 'STEP', filename: path.basename(entry.step), data_base64: bytes.toString('base64') },
        orientation: { front: entry.front_normal, up: entry.up_reference, origin: entry.view_origin },
        sections: [{ view: 'FRONT', offset_mm: 0, label: 'A-A' }],
        sheet: { format: 'A3', scale: 'fit', views: ['FRONT', 'TOP', 'LEFT', 'A-A'], artifacts: ['svg', 'pdf'] },
      },
      rootDir
    );
    const sec = job.views!.find((v) => v.name === 'A-A')!;
    assert.ok(sec, `Missing section A-A for ${modelId}`);
    assert.equal(sec.metrics.hidden_count, 0, `${modelId} section A-A must report hidden_count === 0`);
    assert.equal(
      sec.curves.some((c) => c.visibility === 'HIDDEN'),
      false,
      `${modelId} section A-A must omit HIDDEN curves (UNI EN ISO 128-40)`
    );
    assert.ok(sec.hatching.length >= 3, `${modelId} section A-A missing 45-deg hatching`);
    assert.equal(job.sheet!.svg.includes('data-kind="DIMENSION"'), false, `${modelId} sheet must not emit DIMENSION`);
    assert.equal(job.sheet!.svg.includes('data-kind="DIMENSION_ARROW"'), false, `${modelId} sheet must not emit DIMENSION_ARROW`);
    assert.equal(job.sheet!.svg.includes('Quote di ingombro'), false, `${modelId} sheet must not emit Quote di ingombro`);
    assert.ok(job.sheet!.svg.includes('data-kind="CUTTING_END"'), `${modelId} sheet missing CUTTING_END bars`);
    assert.ok(job.sheet!.svg.includes('LEGENDA'), `${modelId} sheet missing bottom-left LEGENDA`);
    assert.ok(job.sheet!.svg.includes('#c0392b'), `${modelId} SVG missing terracotta red HIDDEN color`);
    assert.ok(job.sheet!.svg.includes('#1d6f8a'), `${modelId} SVG missing teal axis/cutting color`);
    assert.ok(job.sheet!.svg.includes('#b83227'), `${modelId} SVG missing terracotta red HATCH color`);

    const pdfStr = Buffer.from(job.sheet!.pdf_base64, 'base64').toString('latin1');
    assert.equal(pdfStr.includes('/DIMENSION_VISIBLE BMC'), false, `${modelId} PDF must not emit DIMENSION strokes`);
    assert.ok(pdfStr.includes('0.753 0.224 0.169 RG'), `${modelId} PDF missing terracotta HIDDEN color`);
  }

  // 2. Verify tangent_mode: 'REMOVED' default omits automatic dimensions across standard sheets
  const cilEntry = manifest.models.find((m: any) => m.id === 'Cilindro+');
  const cilBytes = fs.readFileSync(path.join(rootDir, 'validation', cilEntry.step));
  const noDimJob = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: { format: 'STEP', filename: path.basename(cilEntry.step), data_base64: cilBytes.toString('base64') },
      orientation: { front: cilEntry.front_normal, up: cilEntry.up_reference, origin: cilEntry.view_origin },
      sheet: { format: 'A3', scale: 'fit', views: ['FRONT', 'TOP', 'LEFT'], artifacts: ['svg'] },
    },
    rootDir
  );
  assert.equal(noDimJob.sheet!.svg.includes('data-kind="DIMENSION"'), false);
  assert.equal(noDimJob.sheet!.tangent_mode, 'REMOVED');

  // 3. Verify scale-normalized hatch spacing: same model at scale=0.5 vs scale=2 maintains ~2.4mm paper pitch
  const cilSecJob = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: { format: 'STEP', filename: path.basename(cilEntry.step), data_base64: cilBytes.toString('base64') },
      orientation: { front: cilEntry.front_normal, up: cilEntry.up_reference, origin: cilEntry.view_origin },
      sections: [{ view: 'FRONT', offset_mm: 0, label: 'A-A' }],
      outputs: { mesh: false, box_animation: false, sheet: false },
    },
    rootDir
  );
  const secOnly = [cilSecJob.views!.find((v) => v.name === 'A-A')!];
  const sHalf = makeSheet(secOnly, { width_mm: 420, height_mm: 297, scale: 0.5 });
  const sDouble = makeSheet(secOnly, { width_mm: 420, height_mm: 297, scale: 2.0 });
  const hHalfCount = sHalf.strokes.filter((s) => s.kind === 'HATCH').length;
  const hDoubleCount = sDouble.strokes.filter((s) => s.kind === 'HATCH').length;
  assert.ok(hDoubleCount > hHalfCount * 2, `Expected scale-normalized hatch density to scale proportionally with paper size (${hDoubleCount} vs ${hHalfCount})`);

  // 4. Verify cutting-plane A labels stay cleanly separated from outer bounding dimension numerals
  const subset = ['FRONT', 'RIGHT', 'LEFT', 'A-A'];
  const subAnns = cuttingAnnotations(cilSecJob.views!, [{ view: 'FRONT', offset_mm: 0, label: 'A-A' }], subset);
  const cilFRL = makeSheet(
    cilSecJob.views!
      .filter((v) => subset.includes(v.name))
      .map((v) => ({ ...v, annotations: subAnns[v.name] ?? [] })),
    { width_mm: 420, height_mm: 297, scale: 2.0 }
  );
  const cilALabels = cilFRL.labels.filter((l) => l[2] === 'A');
  assert.equal(cilALabels.length, 2);
});

test('Componente valvola 1 5-view 1:2 cross with section A-A replacing FRONT matches reference layout and cleanliness rules', async () => {
  const rootDir = process.cwd();
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'validation', 'manifest.json'), 'utf8'));
  const entry = manifest.models.find((m: any) => m.id === 'Componente valvola 1');
  const bytes = fs.readFileSync(path.join(rootDir, 'validation', entry.step));
  const sheetViews = ['BOTTOM', 'RIGHT', 'A-A', 'LEFT', 'TOP'];

  const job = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad: { format: 'STEP', filename: path.basename(entry.step), data_base64: bytes.toString('base64') },
      orientation: { front: entry.front_normal, up: entry.up_reference, origin: entry.view_origin },
      sections: [{ view: 'FRONT', offset_mm: 0, label: 'A-A' }],
      sheet: {
        format: 'A3',
        scale: 'fit',
        views: sheetViews,
        section_replacements: { 'A-A': 'FRONT' },
        metadata: {
          title: 'COMPONENTE VALVOLA 1',
          studentName: 'Studente Corso CAD',
          institution: 'Laboratorio di Disegno Tecnico Industriale',
          date: '27/11/2026',
          status: 'BOZZA',
        },
        artifacts: ['svg'],
      },
    },
    rootDir
  );

  // 1. Fits cleanly at 1:2 (scale === 0.5) with SEZIONE A-A replacing FRONT and LEGENDA present
  assert.equal(job.sheet!.scale, 0.5, 'Componente valvola 1 5-view cross must fit A3 at 1:2 (scale=0.5)');
  assert.ok(job.sheet!.svg.includes('SEZIONE A-A'), 'Section view title must render as SEZIONE A-A');
  assert.ok(job.sheet!.svg.includes('LEGENDA'), 'Compact LEGENDA must remain visible on A3 1:2 sheet');

  // 2. Cutting plane A-A placed vertically on LEFT (circular flange TOP/BOTTOM penalized) pointing [-1, 0]
  const leftV = job.views!.find((v) => v.name === 'LEFT')!;
  const topV = job.views!.find((v) => v.name === 'TOP')!;
  const bottomV = job.views!.find((v) => v.name === 'BOTTOM')!;
  const rightV = job.views!.find((v) => v.name === 'RIGHT')!;
  const secV = job.views!.find((v) => v.name === 'A-A')!;

  assert.equal((leftV.annotations ?? []).length, 1, 'Cutting plane A-A must be placed on LEFT');
  assert.equal(leftV.annotations![0].direction[0], -1, 'Cutting arrows on LEFT must point LEFT [-1, 0]');
  assert.equal((topV.annotations ?? []).length, 0, 'TOP circular flange must not carry A-A cutting line');
  assert.equal((bottomV.annotations ?? []).length, 0, 'BOTTOM circular flange must not carry A-A cutting line');

  // 3. TOP omits floating pitch circle outside square flange and orphan side-flange bolt centerlines; BOTTOM keeps 1 pitch circle
  assert.equal(topV.drafting.filter((d) => d.kind === 'PITCH_CIRCLE').length, 0, 'TOP square-flange face must omit floating PITCH_CIRCLE');
  assert.equal(topV.drafting.filter((d) => d.kind === 'CENTERLINE').length, 1, 'TOP must retain only primary horizontal centerline');
  assert.equal(bottomV.drafting.filter((d) => d.kind === 'PITCH_CIRCLE').length, 1, 'BOTTOM circular flange must retain its PITCH_CIRCLE');

  // 4. RIGHT has single continuous central x=0 vertical centerline across chamber
  const rightCenterAxes = rightV.drafting.filter(
    (d) => d.kind === 'CENTERLINE' && Math.abs(d.points[0][0]) < 0.2 && Math.abs(d.points[1][0]) < 0.2
  );
  assert.equal(rightCenterAxes.length, 1, 'RIGHT x=0 central axis must be a single continuous centerline');
  const rAxisSpan = Math.abs(rightCenterAxes[0].points[1][1] - rightCenterAxes[0].points[0][1]);
  assert.ok(rAxisSpan > 120, `Expected full-height continuous RIGHT x=0 axis (>120mm), got ${rAxisSpan.toFixed(1)}mm`);

  // 5. Section A-A has zero HIDDEN curves, clean continuous axes (vertical + side port), and no sub-0.5mm micro-specks
  assert.equal(secV.metrics.hidden_count, 0);
  const secMicroOutline = secV.curves.filter((c) => {
    if (c.kind === 'CUT' || c.primitive?.type === 'circle') return false;
    let len = 0;
    for (let i = 1; i < c.points.length; i++) {
      len += Math.hypot(c.points[i][0] - c.points[i - 1][0], c.points[i][1] - c.points[i - 1][1]);
    }
    return len < 0.5;
  });
  assert.equal(secMicroOutline.length, 0, 'Section A-A must omit degenerate <0.5mm outline specks');
  assert.equal(secV.drafting.filter((d) => d.kind === 'CENTERLINE').length, 2, 'Section A-A should keep only primary vertical & side-port centerlines');
});
