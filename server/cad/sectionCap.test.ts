import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  pointInPolygon2D,
  reconstructClosedLoops2D,
  signedArea2D,
  triangulatePolygonWithHoles2D,
} from './sectionCap.ts';
import { clipShapeToSectionMesh, buildSectionView } from './section.ts';
import { canonicalViewFrame, cross3, DEFAULT_TEACHING_FRAME, dot3, mul3, resolveFrame, sub3 } from './frames.ts';
import { parseStepBuffer } from './stepLoader.ts';
import { makeSheet } from './export.ts';
import type { Vec2, Vec3, WireView } from './types.ts';

function sampleCircleSegs(cx: number, cy: number, r: number, n: number, reverse = false) {
  const segs: Array<{ a: Vec2; b: Vec2 }> = [];
  for (let i = 0; i < n; i++) {
    const t0 = ((reverse ? n - i : i) / n) * Math.PI * 2;
    const t1 = ((reverse ? n - i - 1 : i + 1) / n) * Math.PI * 2;
    segs.push({
      a: [cx + r * Math.cos(t0), cy + r * Math.sin(t0)],
      b: [cx + r * Math.cos(t1), cy + r * Math.sin(t1)],
    });
  }
  return segs;
}

function triArea2D(a: Vec2, b: Vec2, c: Vec2): number {
  return ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) * 0.5;
}

test('reconstructClosedLoops2D separates outer plate and multiple inner holes, and triangulates exact solid area', () => {
  // 40x20 outer rectangle [-20..20] x [-10..10] with 2 circular holes (r=3 at (-10,0) and (10,0))
  const outerRect: Array<{ a: Vec2; b: Vec2 }> = [
    { a: [-20, -10], b: [20, -10] },
    { a: [20, -10], b: [20, 10] },
    { a: [20, 10], b: [-20, 10] },
    { a: [-20, 10], b: [-20, -10] },
  ];
  const h1 = sampleCircleSegs(-10, 0, 3, 24, false);
  const h2 = sampleCircleSegs(10, 0, 3, 24, true);

  // Shuffle segments to test topological welding regardless of input order
  const all = [...h1, ...outerRect, ...h2];
  const polys = reconstructClosedLoops2D(all);

  assert.equal(polys.length, 1, 'Expected 1 outer solid island');
  assert.equal(polys[0].holes.length, 2, 'Expected 2 inner bore holes preserved');
  assert.ok(signedArea2D(polys[0].outer) > 0, 'Outer boundary must be CCW');
  assert.ok(polys[0].holes.every((h) => signedArea2D(h) < 0), 'Inner holes must be CW');

  const tris = triangulatePolygonWithHoles2D(polys[0]);
  assert.ok(tris.length >= 40);

  let triSum = 0;
  for (const [a, b, c] of tris) {
    const ta = triArea2D(a, b, c);
    assert.ok(ta > 0, 'Every cap triangle must have positive CCW orientation');
    triSum += ta;
    const cent: Vec2 = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
    // No triangle centroid may land inside either hole!
    assert.ok(Math.hypot(cent[0] + 10, cent[1]) >= 2.85, 'Triangle centroid intruded into left hole');
    assert.ok(Math.hypot(cent[0] - 10, cent[1]) >= 2.85, 'Triangle centroid intruded into right hole');
  }

  const expectedArea = 40 * 20 - 2 * (24 / 2) * 9 * Math.sin((Math.PI * 2) / 24);
  assert.ok(Math.abs(triSum - expectedArea) < 0.1, `Area mismatch: got ${triSum}, expected ${expectedArea}`);
});

test('reconstructClosedLoops2D handles nested island inside cavity (concentric pin in bore) and disjoint islands', () => {
  // Concentric: outer r=20, cavity r=12, inner pin r=5
  const segs = [
    ...sampleCircleSegs(0, 0, 20, 24),
    ...sampleCircleSegs(0, 0, 12, 24),
    ...sampleCircleSegs(0, 0, 5, 24),
    // Separate island square at [30..40] x [0..10]
    { a: [30, 0] as Vec2, b: [40, 0] as Vec2 },
    { a: [40, 0] as Vec2, b: [40, 10] as Vec2 },
    { a: [40, 10] as Vec2, b: [30, 10] as Vec2 },
    { a: [30, 10] as Vec2, b: [30, 0] as Vec2 },
  ];

  const polys = reconstructClosedLoops2D(segs);
  assert.equal(polys.length, 3, 'Expected outer ring, inner concentric pin island, and separate square island');

  const ringIsland = polys.find((p) => p.holes.length === 1);
  assert.ok(ringIsland, 'Expected annular outer island with r=12 hole');
  const pinIsland = polys.find((p) => p.holes.length === 0 && pointInPolygon2D([0, 0], p.outer));
  assert.ok(pinIsland, 'Expected inner concentric pin solid island');
});

test('clipShapeToSectionMesh emits outward-facing cap triangles across FRONT, TOP, RIGHT cuts on real STEP models', async () => {
  const rootDir = process.cwd();
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'validation', 'manifest.json'), 'utf8'));

  for (const modelId of ['Cilindro+', 'Piastra con fori ciechi+', 'Componente valvola 1']) {
    const entry = manifest.models.find((m: any) => m.id === modelId);
    const raw = await parseStepBuffer(new Uint8Array(fs.readFileSync(path.join(rootDir, 'validation', entry.step))));
    const tf = resolveFrame(raw.bounds, {
      front: entry.front_normal,
      up: entry.up_reference,
      origin: entry.view_origin,
    });

    for (const viewKind of ['FRONT', 'TOP', 'RIGHT'] as const) {
      const vf = canonicalViewFrame(tf, viewKind);
      const secMesh = clipShapeToSectionMesh(raw, tf, vf, 0);
      const capFace = secMesh.faces.find((f) => f.is_cap);
      assert.ok(capFace && capFace.triangle_count >= 2, `${modelId} ${viewKind} missing cap triangles`);

      // Verify every single cap triangle's normal points strictly toward the cut viewer (+capOutwardNormal in TeachingFrame)
      const expectedNormal: Vec3 = [
        dot3(mul3(vf.view_direction, -1), tf.x_axis),
        dot3(mul3(vf.view_direction, -1), tf.y_axis),
        dot3(mul3(vf.view_direction, -1), tf.z_axis),
      ];
      for (let t = capFace.first_triangle; t < capFace.first_triangle + capFace.triangle_count; t++) {
        const i0 = secMesh.indices[t * 3] * 3;
        const i1 = secMesh.indices[t * 3 + 1] * 3;
        const i2 = secMesh.indices[t * 3 + 2] * 3;
        const p0: Vec3 = [secMesh.positions[i0], secMesh.positions[i0 + 1], secMesh.positions[i0 + 2]];
        const p1: Vec3 = [secMesh.positions[i1], secMesh.positions[i1 + 1], secMesh.positions[i1 + 2]];
        const p2: Vec3 = [secMesh.positions[i2], secMesh.positions[i2 + 1], secMesh.positions[i2 + 2]];
        const triN = cross3(sub3(p1, p0), sub3(p2, p0));
        assert.ok(
          dot3(triN, expectedNormal) > 0,
          `${modelId} ${viewKind} cap triangle ${t} has inverted inward normal (would render hollow!)`
        );
      }
    }

    // Verify 2D section view on Cilindro+ / Valvola produces clean CUT contours & HATCH
    const sec2d = buildSectionView(raw, canonicalViewFrame(tf, 'FRONT'), 'A-A', 0);
    assert.ok(sec2d.hatching.length > 0 && sec2d.curves.some((c) => c.kind === 'CUT'));
  }
});

test('Adaptive sheet layout keeps all views clear of Cartiglio and sheet border when placing 6 views + section A-A', () => {
  const mkBox = (name: string, w: number, h: number): WireView => ({
    name,
    frame: canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'FRONT'),
    curves: [
      { points: [[-w / 2, -h / 2], [w / 2, -h / 2]], kind: 'SHARP', visibility: 'VISIBLE' },
      { points: [[w / 2, -h / 2], [w / 2, h / 2]], kind: 'SHARP', visibility: 'VISIBLE' },
      { points: [[w / 2, h / 2], [-w / 2, h / 2]], kind: 'SHARP', visibility: 'VISIBLE' },
      { points: [[-w / 2, h / 2], [-w / 2, -h / 2]], kind: 'SHARP', visibility: 'VISIBLE' },
    ],
    drafting: [],
    hatching: [],
    section: name === 'A-A',
    source_view: name === 'A-A' ? 'FRONT' : undefined,
    metrics: {},
    provenance: [],
  });

  const views = [
    mkBox('FRONT', 80, 50),
    mkBox('RIGHT', 40, 50),
    mkBox('LEFT', 40, 50),
    mkBox('TOP', 80, 40),
    mkBox('BOTTOM', 80, 40),
    mkBox('REAR', 80, 50),
    mkBox('A-A', 80, 50),
  ];

  const sheet = makeSheet(views, { width_mm: 420, height_mm: 297, scale: 1 });
  const x0 = 420 - 10 - 180; // 230
  const cartTop = 10 + 28; // 38

  // Verify no model stroke enters the Cartiglio exclusion box (excluding the ISO symbol box inside Cartiglio) or falls outside sheet margin
  for (const s of sheet.strokes) {
    if (s.kind === 'TITLE_BLOCK') continue;
    const isIsoCartiglioSymbol = s.points.every(([x, y]) => x >= x0 + 154 && x <= 410 && y >= 10 && y <= 28);
    if (isIsoCartiglioSymbol) continue;
    for (const [x, y] of s.points) {
      assert.ok(x >= 10 - 1e-4 && x <= 410 + 1e-4, `Stroke X=${x} out of sheet bounds`);
      assert.ok(y >= 10 - 1e-4 && y <= 287 + 1e-4, `Stroke Y=${y} out of sheet bounds`);
      const inCartiglio = x > x0 - 1 && y < cartTop + 1;
      assert.equal(inCartiglio, false, `Model stroke (${x.toFixed(1)}, ${y.toFixed(1)}) collided with Cartiglio`);
    }
  }
});
