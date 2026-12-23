import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  executeCadJob,
  getCadBackendHealth,
  sharedOcctBackend,
  sharedSolidCraftTsBackend,
  shutdownCadBackends,
} from './facade.ts';
import { canonicalViewFrame, DEFAULT_TEACHING_FRAME } from './frames.ts';
import { deriveTolerances } from './tolerances.ts';
import { hiddenLines, prepare } from './solidcraft/hlr.ts';
import {
  defaultOptions,
  identityPlacement,
  makeView,
  type Brep,
  type Face,
  type OrientedEdge,
  type Placement,
  type ScCurveRecord,
  type ScSurfaceRecord,
} from './solidcraft/types.ts';
import { s3Analytic, s3OfFace, s3RayAs, type Hit } from './solidcraft/curveSurface.ts';
import { v3 } from './solidcraft/types.ts';
import { viewFrameToSolidCraftView } from './solidcraft/occtBrepAdapter.ts';
import { sampleCurve2D } from './geometry/exactCurve.ts';
import type { ProjectedPiece, ViewKind } from './types.ts';

// ---------------------------------------------------------------------------
// Analytical B-Rep builders (ported from SolidCraft `solidcore-hlr/src/hlr/tests.rs`)
// ---------------------------------------------------------------------------

function makeBox(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Brep {
  const c: Array<[number, number, number]> = [
    [x0, y0, z0],
    [x1, y0, z0],
    [x1, y1, z0],
    [x0, y1, z0],
    [x0, y0, z1],
    [x1, y0, z1],
    [x1, y1, z1],
    [x0, y1, z1],
  ];
  const edgePairs: Array<[number, number]> = [
    [0, 1], [1, 2], [2, 3], [3, 0], // bottom
    [4, 5], [5, 6], [6, 7], [7, 4], // top
    [0, 4], [1, 5], [2, 6], [3, 7], // vertical
  ];
  const edges = edgePairs.map(([a, b], idx) => ({
    curve: { kind: 'line' as const, start: c[a], end: c[b] },
    interval: [0, 1] as [number, number],
    externalEdgeId: idx,
  }));
  const findEdge = (a: number, b: number): OrientedEdge => {
    for (let i = 0; i < edgePairs.length; i++) {
      if (edgePairs[i][0] === a && edgePairs[i][1] === b) return { edge: i, forward: true };
      if (edgePairs[i][0] === b && edgePairs[i][1] === a) return { edge: i, forward: false };
    }
    throw new Error(`Missing edge ${a}-${b}`);
  };
  const quad = (
    vs: [number, number, number, number],
    origin: [number, number, number],
    u: [number, number, number],
    v: [number, number, number],
    fid: number
  ): Face => ({
    surface: { kind: 'plane', origin, u_axis: u, v_axis: v },
    domain: [[-1e4, 1e4], [-1e4, 1e4]],
    loops: [
      {
        kind: 'edges',
        edges: [
          findEdge(vs[0], vs[1]),
          findEdge(vs[1], vs[2]),
          findEdge(vs[2], vs[3]),
          findEdge(vs[3], vs[0]),
        ],
      },
    ],
    bound: 0,
    externalFaceId: fid,
    reversed: false,
  });
  const faces: Face[] = [
    quad([0, 3, 2, 1], [x0, y0, z0], [0, 1, 0], [1, 0, 0], 0), // -Z
    quad([4, 5, 6, 7], [x0, y0, z1], [1, 0, 0], [0, 1, 0], 1), // +Z
    quad([0, 1, 5, 4], [x0, y0, z0], [1, 0, 0], [0, 0, 1], 2), // -Y
    quad([2, 3, 7, 6], [x1, y1, z0], [-1, 0, 0], [0, 0, 1], 3), // +Y
    quad([3, 0, 4, 7], [x0, y1, z0], [0, -1, 0], [0, 0, 1], 4), // -X
    quad([1, 2, 6, 5], [x1, y0, z0], [0, 1, 0], [0, 0, 1], 5), // +X
  ];
  return { vertices: c.map((point) => ({ point })), edges, faces };
}

function makeCylinder(radius: number, height: number, ox = 0, oy = 0, oz = 0): Brep {
  const frame = {
    origin: [ox, oy, oz] as [number, number, number],
    x_axis: [1, 0, 0] as [number, number, number],
    y_axis: [0, 1, 0] as [number, number, number],
  };
  const topFrame = {
    origin: [ox, oy, oz + height] as [number, number, number],
    x_axis: [1, 0, 0] as [number, number, number],
    y_axis: [0, 1, 0] as [number, number, number],
  };
  const edges = [
    { curve: { kind: 'circle' as const, frame, radius }, interval: [0, Math.PI * 2] as [number, number], externalEdgeId: 0 },
    { curve: { kind: 'circle' as const, frame: topFrame, radius }, interval: [0, Math.PI * 2] as [number, number], externalEdgeId: 1 },
    {
      curve: { kind: 'line' as const, start: [ox + radius, oy, oz] as [number, number, number], end: [ox + radius, oy, oz + height] as [number, number, number] },
      interval: [0, 1] as [number, number],
      externalEdgeId: 2,
    },
  ];
  const faces: Face[] = [
    {
      surface: { kind: 'cylinder', frame, radius },
      domain: [[0, Math.PI * 2], [0, height]],
      loops: [
        {
          kind: 'edges',
          edges: [
            { edge: 0, forward: true },
            { edge: 2, forward: true },
            { edge: 1, forward: false },
            { edge: 2, forward: false },
          ],
        },
      ],
      bound: 0,
      externalFaceId: 0,
      reversed: false,
    },
    {
      surface: { kind: 'plane', origin: [ox, oy, oz], u_axis: [0, 1, 0], v_axis: [1, 0, 0] },
      domain: [[-radius * 2, radius * 2], [-radius * 2, radius * 2]],
      loops: [{ kind: 'edges', edges: [{ edge: 0, forward: false }] }],
      bound: 0,
      externalFaceId: 1,
      reversed: false,
    },
    {
      surface: { kind: 'plane', origin: [ox, oy, oz + height], u_axis: [1, 0, 0], v_axis: [0, 1, 0] },
      domain: [[-radius * 2, radius * 2], [-radius * 2, radius * 2]],
      loops: [{ kind: 'edges', edges: [{ edge: 1, forward: true }] }],
      bound: 0,
      externalFaceId: 2,
      reversed: false,
    },
  ];
  return { vertices: [], edges, faces };
}

function makeCone(r0: number, halfAngle: number, height: number): Brep {
  const r1 = r0 + height * Math.tan(halfAngle);
  const frame = {
    origin: [0, 0, 0] as [number, number, number],
    x_axis: [1, 0, 0] as [number, number, number],
    y_axis: [0, 1, 0] as [number, number, number],
  };
  const topFrame = {
    origin: [0, 0, height] as [number, number, number],
    x_axis: [1, 0, 0] as [number, number, number],
    y_axis: [0, 1, 0] as [number, number, number],
  };
  const edges = [
    { curve: { kind: 'circle' as const, frame, radius: r0 }, interval: [0, Math.PI * 2] as [number, number] },
    { curve: { kind: 'circle' as const, frame: topFrame, radius: r1 }, interval: [0, Math.PI * 2] as [number, number] },
    { curve: { kind: 'line' as const, start: [r0, 0, 0] as [number, number, number], end: [r1, 0, height] as [number, number, number] }, interval: [0, 1] as [number, number] },
  ];
  const faces: Face[] = [
    {
      surface: { kind: 'cone', frame, radius_at_origin: r0, half_angle: halfAngle },
      domain: [[0, Math.PI * 2], [0, height]],
      loops: [{ kind: 'edges', edges: [{ edge: 0, forward: true }, { edge: 2, forward: true }, { edge: 1, forward: false }, { edge: 2, forward: false }] }],
      bound: 0,
      reversed: false,
    },
    {
      surface: { kind: 'plane', origin: [0, 0, 0], u_axis: [0, 1, 0], v_axis: [1, 0, 0] },
      domain: [[-r1 * 2, r1 * 2], [-r1 * 2, r1 * 2]],
      loops: [{ kind: 'edges', edges: [{ edge: 0, forward: false }] }],
      bound: 0,
      reversed: false,
    },
    {
      surface: { kind: 'plane', origin: [0, 0, height], u_axis: [1, 0, 0], v_axis: [0, 1, 0] },
      domain: [[-r1 * 2, r1 * 2], [-r1 * 2, r1 * 2]],
      loops: [{ kind: 'edges', edges: [{ edge: 1, forward: true }] }],
      bound: 0,
      reversed: false,
    },
  ];
  return { vertices: [], edges, faces };
}

function makeSphere(radius: number): Brep {
  const frame = {
    origin: [0, 0, 0] as [number, number, number],
    x_axis: [1, 0, 0] as [number, number, number],
    y_axis: [0, 1, 0] as [number, number, number],
  };
  return {
    vertices: [],
    edges: [],
    faces: [
      {
        surface: { kind: 'sphere', frame, radius },
        domain: [[0, Math.PI * 2], [-Math.PI / 2, Math.PI / 2]],
        loops: [],
        bound: 0,
        reversed: false,
      },
    ],
  };
}

function makeTorus(major: number, minor: number): Brep {
  const frame = {
    origin: [0, 0, 0] as [number, number, number],
    x_axis: [1, 0, 0] as [number, number, number],
    y_axis: [0, 1, 0] as [number, number, number],
  };
  return {
    vertices: [],
    edges: [],
    faces: [
      {
        surface: { kind: 'torus', frame, major_radius: major, minor_radius: minor, tube_start: 0 },
        domain: [[0, Math.PI * 2], [0, Math.PI * 2]],
        loops: [],
        bound: 0,
        reversed: false,
      },
    ],
  };
}

function lineBounds2D(lines: ReturnType<typeof hiddenLines>['lines']): [number, number, number, number] | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const l of lines) {
    for (const p of l.pieces) {
      if (p.covered) continue;
      for (const s of p.geometry) {
        x0 = Math.min(x0, s.a.x, s.b.x);
        y0 = Math.min(y0, s.a.y, s.b.y);
        x1 = Math.max(x1, s.a.x, s.b.x);
        y1 = Math.max(y1, s.a.y, s.b.y);
      }
      for (const [x, y] of p.points) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
    }
  }
  return Number.isFinite(x0) ? [x0, y0, x1, y1] : null;
}

function countByVis(drawing: ReturnType<typeof hiddenLines>, includeCovered = false) {
  let visible = 0, hidden = 0, uncertain = 0, covered = 0, silhouettes = 0;
  for (const l of drawing.lines) {
    for (const p of l.pieces) {
      if (p.covered) {
        covered++;
        if (!includeCovered) continue;
      }
      if (l.source.kind === 'silhouette') silhouettes++;
      if (p.visibility === 'visible') visible++;
      else if (p.visibility === 'hidden') hidden++;
      else uncertain++;
    }
  }
  return { visible, hidden, uncertain, covered, silhouettes };
}

function segBbox(pieces: ProjectedPiece[]): [number, number, number, number] | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const push = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  };
  for (const p of pieces) {
    for (const g of p.geometry) {
      if (g.kind === 'LINE') {
        push(g.a[0], g.a[1]);
        push(g.b[0], g.b[1]);
      } else {
        const sampled = sampleCurve2D(g, 0.05, 16).points;
        for (const [px, py] of sampled) push(px, py);
      }
    }
  }
  return Number.isFinite(x0) ? [x0, y0, x1, y1] : null;
}

// ---------------------------------------------------------------------------
// 1. Analytical Unit Tests (ported from SolidCraft `solidcore-hlr/src/hlr/tests.rs`)
// ---------------------------------------------------------------------------

test('SolidCraft HLR: isometric cube hides exactly 3 back edges and keeps 9 visible', () => {
  const prep = prepare(makeBox(0, 0, 0, 10, 10, 10), defaultOptions());
  assert.equal(prep.closed, true, 'Unit cube must be detected as closed manifold');
  const view = makeView(v3(1, 1, 1), v3(0, 0, 1));
  const drw = hiddenLines([prep], [identityPlacement()], view, defaultOptions());
  const c = countByVis(drw);
  assert.equal(c.visible, 9, `Expected 9 visible edges, got ${c.visible}`);
  assert.equal(c.hidden, 3, `Expected 3 hidden edges, got ${c.hidden}`);
  assert.equal(c.uncertain, 0);
});

test('SolidCraft HLR: box in front partially splits a rear edge into visible/hidden/visible', () => {
  const backBox = prepare(makeBox(-20, 0, 0, 20, 5, 5), defaultOptions());
  const frontBox = prepare(makeBox(-5, -10, -2, 5, -5, 10), defaultOptions());
  const view = makeView(v3(0, 1, 0), v3(0, 0, 1)); // looking from -Y toward +Y
  const drw = hiddenLines([backBox, frontBox], [{ ...identityPlacement(), body: 0 }, { ...identityPlacement(), body: 1 }], view, defaultOptions());
  const c = countByVis(drw);
  assert.ok(c.hidden >= 1, 'Rear box must have hidden intervals behind front box');
  assert.ok(c.visible >= 6, 'Rear box must retain visible intervals outside front box');
});

test('SolidCraft HLR: cylinder side view emits exact side silhouettes and splits rims', () => {
  const prep = prepare(makeCylinder(10, 20), defaultOptions());
  const view = makeView(v3(0, 1, 0), v3(0, 0, 1));
  const drw = hiddenLines([prep], [identityPlacement()], view, defaultOptions());
  const c = countByVis(drw, true);
  assert.ok(c.silhouettes >= 2, `Cylinder side view must emit 2 silhouettes, got ${c.silhouettes}`);
  assert.ok(c.visible >= 2, `Cylinder side view must show front rims & silhouettes, got visible=${c.visible}`);
  const bb = lineBounds2D(drw.lines);
  assert.ok(bb, 'Cylinder bbox must exist');
  assert.ok(Math.abs(bb[2] - bb[0] - 20) < 0.05, `Width must be 20, got ${bb[2] - bb[0]}`);
  assert.ok(Math.abs(bb[3] - bb[1] - 20) < 0.05, `Height must be 20, got ${bb[3] - bb[1]}`);
});

test('SolidCraft HLR: cone front view emits rulings and exact silhouette width', () => {
  const prep = prepare(makeCone(10, Math.atan2(6, 20), 20), defaultOptions());
  const view = makeView(v3(0, 1, 0), v3(0, 0, 1));
  const drw = hiddenLines([prep], [identityPlacement()], view, defaultOptions());
  const c = countByVis(drw);
  assert.ok(c.silhouettes >= 2, `Cone must emit 2 rulings, got ${c.silhouettes}`);
  const bb = lineBounds2D(drw.lines);
  assert.ok(bb, 'Cone bbox must exist');
  assert.ok(Math.abs(bb[2] - bb[0] - 32) < 0.1, `Cone wide diameter must be ~32, got ${bb[2] - bb[0]}`);
});

test('SolidCraft HLR: sphere emits exact rational conic outline with radius accuracy', () => {
  const prep = prepare(makeSphere(15), defaultOptions());
  const view = makeView(v3(1, 2, 3), v3(0, 0, 1));
  const drw = hiddenLines([prep], [identityPlacement()], view, defaultOptions());
  const silLines = drw.lines.filter((l) => l.source.kind === 'silhouette');
  assert.ok(silLines.length >= 1, 'Sphere must emit silhouette');
  const conicCount = silLines.flatMap((l) => l.pieces).flatMap((p) => p.geometry).filter((g) => g.kind === 'conic').length;
  assert.ok(conicCount >= 4, `Sphere silhouette should emit >= 4 exact quarter-arc conics, got ${conicCount}`);
  const bb = lineBounds2D(drw.lines);
  assert.ok(bb && Math.abs(bb[2] - bb[0] - 30) < 0.05 && Math.abs(bb[3] - bb[1] - 30) < 0.05);
});

test('SolidCraft HLR: torus rays hit accurately face-on, oblique, and on thin tubes', () => {
  const torusFace: ScSurfaceRecord = {
    kind: 'torus',
    frame: { origin: [0, 0, 0], x_axis: [1, 0, 0], y_axis: [0, 1, 0] },
    major_radius: 20,
    minor_radius: 5,
    tube_start: 0,
  };
  const s3 = s3OfFace({ surface: torusFace, domain: [[0, Math.PI * 2], [0, Math.PI * 2]], loops: [], bound: 0 });
  assert.ok(s3);
  const an = s3Analytic(s3, 1e-6);
  const faceOnHits: Hit[] = [];
  s3RayAs(s3, an, v3(20, 0, 50), v3(0, 0, -1), [0, 100], faceOnHits);
  faceOnHits.sort((a, b) => a.lam - b.lam);
  assert.equal(faceOnHits.length, 2, `Expected 2 hits face-on, got ${faceOnHits.length}`);
  assert.ok(Math.abs(faceOnHits[0].lam - 45) < 1e-4 && Math.abs(faceOnHits[1].lam - 55) < 1e-4);

  const obliqueHits: Hit[] = [];
  s3RayAs(s3, an, v3(0, -40, 2), v3(0.4, 1, -0.05), [0, 150], obliqueHits);
  assert.ok(obliqueHits.length >= 2, 'Oblique ray through torus should return >= 2 hits');

  // Thin tube torus (minor/major = 0.02)
  const thinFace: ScSurfaceRecord = {
    kind: 'torus',
    frame: { origin: [0, 0, 0], x_axis: [1, 0, 0], y_axis: [0, 1, 0] },
    major_radius: 50,
    minor_radius: 1,
    tube_start: 0,
  };
  const thinS3 = s3OfFace({ surface: thinFace, domain: [[0, Math.PI * 2], [0, Math.PI * 2]], loops: [], bound: 0 });
  assert.ok(thinS3);
  const thinAn = s3Analytic(thinS3, 1e-6);
  const thinHits: Hit[] = [];
  s3RayAs(thinS3, thinAn, v3(50, 0, 20), v3(0, 0, -1), [0, 50], thinHits);
  thinHits.sort((a, b) => a.lam - b.lam);
  assert.ok(thinHits.length === 2 && Math.abs(thinHits[0].lam - 19) < 1e-4);
});

test('SolidCraft HLR: line passing behind torus has hidden interval', () => {
  const torus = prepare(makeTorus(20, 5), defaultOptions());
  const bar = prepare(makeBox(-40, -1, -16, 40, 1, -14), defaultOptions());
  const view = makeView(v3(0, 0, -1), v3(0, 1, 0));
  const drw = hiddenLines([torus, bar], [{ ...identityPlacement(), body: 0 }, { ...identityPlacement(), body: 1 }], view, defaultOptions());
  const barLines = drw.lines.filter((l) => l.placement === 1);
  const visStates = new Set(barLines.flatMap((l) => l.pieces.map((p) => p.visibility)));
  assert.ok(visStates.has('visible') && visStates.has('hidden'), `Bar behind torus must split into visible & hidden, got ${Array.from(visStates)}`);
});

test('SolidCraft HLR: far-from-origin invariance (+1e6 mm shift)', () => {
  const near = prepare(makeBox(0, 0, 0, 10, 10, 10), defaultOptions());
  const far = prepare(makeBox(1e6, -1e6, 5e5, 1e6 + 10, -1e6 + 10, 5e5 + 10), defaultOptions());
  const view = makeView(v3(1, 1, 1), v3(0, 0, 1));
  const dNear = hiddenLines([near], [identityPlacement()], view, defaultOptions());
  const dFar = hiddenLines([far], [identityPlacement()], view, defaultOptions());
  assert.deepEqual(countByVis(dNear), countByVis(dFar));
});

test('SolidCraft HLR: freeform face is reported as uncertain rather than falsely visible/hidden', () => {
  const patch: ScSurfaceRecord = {
    kind: 'spline',
    u_knots: [0, 0, 0, 1, 1, 1],
    v_knots: [0, 0, 0, 1, 1, 1],
    points: [
      [[-10, -10, 0], [0, -10, 4], [10, -10, 0]],
      [[-10, 0, 3], [0, 0, 6], [10, 0, 3]],
      [[-10, 10, 0], [0, 10, 4], [10, 10, 0]],
    ],
  };
  const backEdge: ScCurveRecord = { kind: 'line', start: [-15, 0, -5], end: [15, 0, -5] };
  const brep: Brep = {
    vertices: [],
    edges: [{ curve: backEdge, interval: [0, 1] }],
    faces: [{ surface: patch, domain: [[0, 1], [0, 1]], loops: [], bound: 0 }],
  };
  const prep = prepare(brep, defaultOptions({ freeform: false }));
  assert.ok(prep.report.freeform_faces.length === 1);
  const drw = hiddenLines([prep], [identityPlacement()], makeView(v3(0, 0, -1), v3(0, 1, 0)), defaultOptions({ freeform: false }));
  const c = countByVis(drw);
  assert.ok(c.uncertain >= 1 || drw.unsupported.length >= 1, 'Freeform occluder must report uncertain or unsupported');
});

test('SolidCraft HLR: two touching boxes cover shared coincident edge non-destructively', () => {
  const b1 = prepare(makeBox(0, 0, 0, 10, 10, 10), defaultOptions());
  const b2 = prepare(makeBox(10, 0, 0, 20, 10, 10), defaultOptions());
  const placements: Placement[] = [{ ...identityPlacement(), body: 0 }, { ...identityPlacement(), body: 1 }];
  const drw = hiddenLines([b1, b2], placements, makeView(v3(0, 1, 0), v3(0, 0, 1)), defaultOptions());
  const c = countByVis(drw);
  assert.ok(c.covered > 0, `Touching boxes should mark overlapping coincident edges covered, got covered=${c.covered}`);
});

test('SolidCraft HLR: coaxial cylinders project single concentric circle end-on', () => {
  const c1 = prepare(makeCylinder(10, 20, 0, 0, 0), defaultOptions());
  const c2 = prepare(makeCylinder(10, 20, 0, 0, 20), defaultOptions());
  const drw = hiddenLines(
    [c1, c2],
    [{ ...identityPlacement(), body: 0 }, { ...identityPlacement(), body: 1 }],
    makeView(v3(0, 0, -1), v3(0, 1, 0)),
    defaultOptions()
  );
  const c = countByVis(drw);
  assert.ok(c.covered > 0, `Coaxial cylinders end-on should cover duplicate rims, got covered=${c.covered}`);
});

// ---------------------------------------------------------------------------
// 2. Side-by-Side Real STEP Corpus Comparison: SOLIDCRAFT_TS vs OCCT
// ---------------------------------------------------------------------------

const DATASET_DIR = path.resolve('validation/dataset');
const CORPUS_FILES = [
  'Cubo+.STEP',
  'Parallelepipedo+.STEP',
  'Pezzo a L+.STEP',
  'Cilindro+.STEP',
  'Piastra con fori ciechi+.STEP',
  'Scala+.STEP',
  'Componente valvola 1.STEP',
  'componente valvola 2.STEP',
];

test('SolidCraft HLR vs OCCT side-by-side comparison on real STEP corpus', { timeout: 240000 }, async () => {
  const summaryRows: Array<Record<string, unknown>> = [];

  for (const filename of CORPUS_FILES) {
    const full = path.join(DATASET_DIR, filename);
    if (!fs.existsSync(full)) continue;
    const stepBytes = new Uint8Array(fs.readFileSync(full));

    const tImp0 = performance.now();
    const imp = await sharedOcctBackend.importStep(stepBytes, filename);
    const importMs = Math.round(performance.now() - tImp0);
    const tol = deriveTolerances('mm', 0.04, 1, 'SOLIDCORE');
    const teaching = DEFAULT_TEACHING_FRAME;

    try {
      const prepared = await sharedSolidCraftTsBackend.ensurePrepared(imp.handleId);
      const views: ViewKind[] =
        prepared.adapter.stats.faceCount > 150 ? ['FRONT'] : ['FRONT', 'TOP', 'RIGHT'];
      const unsupportedCount = prepared.adapter.unsupportedEntities.length;
      const unsupportedTypes = Array.from(new Set(prepared.adapter.unsupportedEntities.map((u) => u.occtType)));

      let scTotalMs = 0;
      let ocTotalMs = 0;
      let maxBboxDeltaMm = 0;
      let scVis = 0, scHid = 0, scSil = 0, scUnc = 0, scCov = 0;
      let ocVis = 0, ocHid = 0;

      for (const vk of views) {
        const vf = canonicalViewFrame(teaching, vk);

        const tOc0 = performance.now();
        const ocRes = await sharedOcctBackend.project(imp.handleId, vf, vk, tol, { relevance: 'intelligent' });
        ocTotalMs += performance.now() - tOc0;

        const tSc0 = performance.now();
        const scRes = await sharedSolidCraftTsBackend.project(imp.handleId, vf, vk, tol, { relevance: 'intelligent' });
        scTotalMs += performance.now() - tSc0;

        ocVis += ocRes.pieces.filter((p) => p.visibility === 'VISIBLE').length;
        ocHid += ocRes.pieces.filter((p) => p.visibility === 'HIDDEN').length;
        scVis += scRes.pieces.filter((p) => p.visibility === 'VISIBLE').length;
        scHid += scRes.pieces.filter((p) => p.visibility === 'HIDDEN').length;
        scSil += scRes.pieces.filter((p) => p.source.sourceKind === 'SILHOUETTE').length;
        scUnc += scRes.pieces.filter((p) => p.visibility === 'UNCERTAIN').length;

        const timing = sharedSolidCraftTsBackend.lastTimings.get(`${imp.handleId}:${vk}`);
        scCov += timing?.scStats?.covered_pieces ?? 0;

        const bbOc = segBbox(ocRes.pieces);
        const bbSc = segBbox(scRes.pieces);
        if (bbOc && bbSc) {
          for (let k = 0; k < 4; k++) {
            maxBboxDeltaMm = Math.max(maxBboxDeltaMm, Math.abs(bbOc[k] - bbSc[k]));
          }
        }
        assert.ok(scRes.pieces.length > 0, `${filename} ${vk} must emit pieces`);
      }

      summaryRows.push({
        file: filename,
        faces: prepared.adapter.stats.faceCount,
        edges: prepared.adapter.stats.edgeCount,
        unsup: unsupportedCount > 0 ? unsupportedTypes.join(',') : 'none',
        importMs,
        extractMs: Math.round(prepared.extractMs),
        prepareMs: Math.round(prepared.prepareMs),
        scMs: Math.round(scTotalMs),
        ocMs: Math.round(ocTotalMs),
        maxBboxDeltaMm: Number(maxBboxDeltaMm.toFixed(4)),
        scVis,
        scHid,
        scSil,
        scUnc,
        scCov,
        ocVis,
        ocHid,
      });

      assert.ok(maxBboxDeltaMm <= 0.25, `${filename}: bbox delta ${maxBboxDeltaMm}mm exceeds 0.25mm`);
    } finally {
      await sharedSolidCraftTsBackend.release(imp.handleId);
    }
  }

  console.log('\n=== SOLIDCRAFT_TS vs OCCT CORPUS REPORT ===');
  console.table(summaryRows);
  assert.ok(summaryRows.length >= 4, 'Expected at least 4 real STEP corpus models to run');
});

// ---------------------------------------------------------------------------
// 3. End-to-End `executeCadJob` with SolidCraft TS + Health Contract
// ---------------------------------------------------------------------------

test('End-to-end executeCadJob with backend_mode=SOLIDCRAFT_TS preserves health contract, dimensioning, SVG/PDF export', { timeout: 60000 }, async () => {
  const health = await getCadBackendHealth();
  assert.equal(health.kernel.solidcore.status, 'UNAVAILABLE', 'Native Rust solidcore must honestly remain UNAVAILABLE');
  assert.equal(health.kernel.solidcraft_ts?.status, 'READY', 'SolidCraft TS port must report READY');

  const stepPath = path.join(DATASET_DIR, 'Cilindro+.STEP');
  const bytes = fs.readFileSync(stepPath);
  const res = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      backend_mode: 'SOLIDCRAFT_TS',
      cad: {
        format: 'STEP',
        filename: 'Cilindro+.STEP',
        data_base64: bytes.toString('base64'),
      },
      sections: [{ view: 'FRONT', offset_mm: 0, label: 'A-A' }],
      sheet: {
        format: 'A3',
        scale: 'fit',
        views: ['FRONT', 'RIGHT', 'TOP', 'A-A'],
        artifacts: ['svg', 'pdf'],
      },
      outputs: { mesh: false, box_animation: false, sheet: true },
    },
    process.cwd()
  );

  assert.ok(res.views && res.views.length >= 6);
  assert.ok(res.sheet?.svg.startsWith('<svg '));
  assert.ok(Buffer.from(res.sheet?.pdf_base64 ?? '', 'base64').subarray(0, 8).toString('latin1').startsWith('%PDF-1.4'));
  const frontView = res.views.find((v) => v.name === 'FRONT');
  assert.ok(frontView, 'FRONT view must exist');
  assert.ok(frontView.level1_hash, 'Level 1 immutable hash must be populated');
  assert.ok(frontView.evidence_diagnostics, 'Evidence diagnostics must be populated');
  assert.equal(frontView.quality_report?.backend, 'SOLIDCORE', 'FRONT must report SolidCraft TS backend (SOLIDCORE)');
  assert.equal(frontView.quality_report?.engineVersion, 'solidcraft-hlr-ts-port-v1');
  const secView = res.views.find((v) => v.section);
  assert.ok(secView, 'Section view must exist');
  assert.ok(secView.quality_report?.fallbackReasons.includes('section_routed_to_occt_boolean'), 'Section must explicitly report OCCT boolean routing');

  // Verify viewFrameToSolidCraftView agrees with OrthoLab2 basis orientation
  const vf = canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'FRONT');
  const scView = viewFrameToSolidCraftView(vf);
  assert.ok(Math.abs(scView.x.x * vf.right[0] + scView.x.y * vf.right[1] + scView.x.z * vf.right[2] - 1) < 1e-9);
});

test.after(async () => {
  await shutdownCadBackends();
});
