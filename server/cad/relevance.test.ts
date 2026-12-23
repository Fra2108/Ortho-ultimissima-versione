import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { CurveData, DraftEntityData, Vec2 } from './types.ts';
import {
  curveLengthMm,
  filterDraftingByRetainedCurves,
  healMicroGaps,
  interpretViewCurves,
} from './relevance.ts';
import { executeCadJob } from './facade.ts';

function rectContour(x0: number, y0: number, x1: number, y1: number, visibility: CurveData['visibility'] = 'VISIBLE'): CurveData[] {
  return [
    { points: [[x0, y0], [x1, y0]], kind: 'OUTLINE', visibility },
    { points: [[x1, y0], [x1, y1]], kind: 'OUTLINE', visibility },
    { points: [[x1, y1], [x0, y1]], kind: 'OUTLINE', visibility },
    { points: [[x0, y1], [x0, y0]], kind: 'OUTLINE', visibility },
  ];
}

function circlePoints(cx: number, cy: number, r: number, n = 48): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

function circleCurve(cx: number, cy: number, r: number, visibility: CurveData['visibility'] = 'VISIBLE'): CurveData {
  return {
    points: circlePoints(cx, cy, r),
    kind: 'SHARP',
    visibility,
    primitive: { type: 'circle', center: [cx, cy], radius: r },
  };
}

test('healMicroGaps stitches occlusion micro-gaps cleanly while leaving exact touching joints untouched', () => {
  // Micro-gap of 0.10 mm between collinear visible edges -> should heal into 1 continuous line
  const fragmented: CurveData[] = [
    { points: [[0, 0], [10, 0]], kind: 'OUTLINE', visibility: 'VISIBLE' },
    { points: [[10.1, 0], [25, 0]], kind: 'OUTLINE', visibility: 'VISIBLE' },
  ];
  const healed = healMicroGaps(fragmented, 0.2);
  assert.equal(healed.length, 1);
  assert.ok(curveLengthMm(healed[0]) > 24.5);

  // Exact touching tangent straight leg + arc (dist = 0) must stay separate primitives
  const arcPts: Vec2[] = [];
  for (let i = 0; i <= 16; i++) {
    const a = Math.PI - (i / 16) * (Math.PI / 2);
    arcPts.push([10 + 10 * Math.cos(a), 10 + 10 * Math.sin(a)]);
  }
  const straightPlusArc: CurveData[] = [
    { points: [[0, 0], [0, 10]], kind: 'SHARP', visibility: 'VISIBLE' },
    {
      points: arcPts,
      kind: 'SHARP',
      visibility: 'VISIBLE',
      primitive: { type: 'arc', center: [10, 10], radius: 10, startAngle: Math.PI, endAngle: Math.PI / 2, ccw: false },
    },
  ];
  const untouched = healMicroGaps(straightPlusArc, 0.2);
  assert.equal(untouched.length, 2);
  assert.equal(untouched.some((c) => c.primitive?.type === 'arc'), true);
});

test('interpretViewCurves omits analytical chamfer rings, coincident eps_c duplicates, and micro-fragments while preserving 0.3mm geometric steps and CUTs', () => {
  const curves: CurveData[] = [
    // Outer rectangular frame (0..120 x 0..100)
    ...rectContour(0, 0, 120, 100, 'VISIBLE'),
    // Genuine distinct parallel step 0.35 mm inside top edge -> R024/R045 MUST preserve!
    { points: [[5, 99.65], [115, 99.65]], kind: 'SHARP', visibility: 'VISIBLE' },
    // True coincident eps_c twin (0.02 mm inside left edge) -> MUST suppress!
    { points: [[0.02, 5], [0.02, 95]], kind: 'SHARP', visibility: 'VISIBLE' },
    // Concentric main bore r=20, 0.6mm chamfer rim r=20.6 (backed by chamfer cone), and distinct 0.35mm step r=20.35
    circleCurve(60, 50, 20, 'VISIBLE'),
    circleCurve(60, 50, 20.6, 'VISIBLE'),
    circleCurve(60, 50, 26, 'VISIBLE'),
    circleCurve(60, 50, 26.35, 'VISIBLE'),
    // Floating short fillet ticks & micro-fragments (< 1 mm)
    ...Array.from({ length: 8 }, (_, k) => ({
      points: [[15 + k * 8, 20], [15.6 + k * 8, 20.2]] as Vec2[],
      kind: 'OUTLINE' as const,
      visibility: 'VISIBLE' as const,
    })),
    // Section CUT loop (short 1 mm step must STILL be preserved)
    { points: [[10, 10], [11, 10]], kind: 'CUT', visibility: 'VISIBLE' },
  ];

  // Add enough hidden segments so view enters complex_elevation regime
  for (let k = 0; k < 24; k++) {
    curves.push({
      points: [[12 + k * 3, 75], [12.9 + k * 3, 75.3]],
      kind: 'OUTLINE',
      visibility: 'HIDDEN',
    });
  }
  // Plus a clean long internal bore hidden line (length 60 mm)
  curves.push({ points: [[20, 30], [80, 30]], kind: 'SHARP', visibility: 'HIDDEN' });

  const viewFrame = {
    origin: [0, 0, 0] as [number, number, number],
    right: [1, 0, 0] as [number, number, number],
    up: [0, 1, 0] as [number, number, number],
    view_direction: [0, 0, 1] as [number, number, number],
  };
  const cylinders = [
    {
      axisPoint: [60, 50, 0] as [number, number, number],
      axisDir: [0, 0, 1] as [number, number, number],
      radius: 20,
      sMin: -10,
      sMax: 10,
      isFull: true,
      isBore: true,
      sweepRad: Math.PI * 2,
    },
  ];
  const cones = [
    {
      axisPoint: [60, 50, 0] as [number, number, number],
      axisDir: [0, 0, 1] as [number, number, number],
      rMin: 20,
      rMax: 20.6,
      sMin: 9.4,
      sMax: 10,
      isFull: true,
      isBore: true,
      sweepRad: Math.PI * 2,
    },
  ];

  const res = interpretViewCurves(curves, { mode: 'intelligent', viewFrame, cylinders, cones });
  const raw = interpretViewCurves(curves, { mode: 'raw' });

  assert.equal(raw.curves.length, curves.length);
  assert.equal(res.stats.view_regime, 'complex_elevation');
  assert.ok(res.stats.omitted_double_line_crowding >= 2, 'Expected analytical chamfer cone + eps_c twin omitted');
  assert.ok(res.stats.omitted_micro_fragment >= 8, 'Expected floating micro-fragments omitted');

  // Outer perimeter, distinct 0.35mm step (both straight & r=26.35), primary bore r=20, CUT step, and long internal bore survive
  assert.equal(res.curves.some((c) => c.kind === 'CUT'), true);
  assert.equal(res.curves.some((c) => c.points.length === 2 && Math.abs(c.points[0][1] - 99.65) < 1e-3), true);
  assert.equal(res.curves.some((c) => c.points.length === 2 && Math.abs(c.points[0][0] - 0.02) < 1e-3), false);
  assert.equal(res.curves.some((c) => c.primitive?.type === 'circle' && Math.abs(c.primitive.radius - 20) < 0.05), true);
  assert.equal(res.curves.some((c) => c.primitive?.type === 'circle' && Math.abs(c.primitive.radius - 26) < 0.05), true);
  assert.equal(res.curves.some((c) => c.primitive?.type === 'circle' && Math.abs(c.primitive.radius - 26.35) < 0.05), true);
  assert.equal(res.curves.some((c) => c.primitive?.type === 'circle' && Math.abs(c.primitive.radius - 20.6) < 0.05), false);
  assert.equal(
    res.curves.some((c) => c.visibility === 'HIDDEN' && curveLengthMm(c) >= 59),
    true,
    'Primary long internal hidden bore must be preserved'
  );
  // Short 0.95 mm hidden clutter fragments should be omitted
  assert.equal(
    res.curves.filter((c) => c.visibility === 'HIDDEN' && curveLengthMm(c) < 2).length,
    0
  );
});

test('filterDraftingByRetainedCurves suppresses orphaned rear marks and duplicate concentric pitch circles', () => {
  const retainedCurves: CurveData[] = [
    circleCurve(0, 0, 82, 'VISIBLE'),
    circleCurve(0, 0, 25, 'VISIBLE'),
    circleCurve(40.6, 40.8, 5.46, 'VISIBLE'),
    circleCurve(-40.6, 40.8, 5.46, 'VISIBLE'),
    circleCurve(-40.6, -40.8, 5.46, 'VISIBLE'),
    circleCurve(40.6, -40.8, 5.46, 'VISIBLE'),
  ];

  const drafting: DraftEntityData[] = [
    // Center cross
    { kind: 'CENTERMARK', points: [[-6, 0], [6, 0]], sources: ['cad'] },
    { kind: 'CENTERMARK', points: [[0, -6], [0, 6]], sources: ['cad'] },
    // Retained bolt hole centermarks + duplicate slightly shifted counterbore centermarks (1.28 mm offset)
    ...[
      [40.6, 40.8], [-40.6, 40.8], [-40.6, -40.8], [40.6, -40.8],
      [41.6, 41.6], [-41.6, 41.6], [-41.6, -41.6], [41.6, -41.6],
      // Orphaned rear hole centermark with NO retained visible circle
      [0, 58.8],
    ].flatMap(([cx, cy]) => [
      { kind: 'CENTERMARK' as const, points: [[cx - 4, cy], [cx + 4, cy]] as Vec2[], sources: ['cad'] },
      { kind: 'CENTERMARK' as const, points: [[cx, cy - 4], [cx, cy + 4]] as Vec2[], sources: ['cad'] },
    ]),
    // Two concentric pitch circles within 1.3 mm -> should collapse to 1
    {
      kind: 'PITCH_CIRCLE',
      points: circlePoints(0, 0, 57.53),
      sources: ['cad'],
      primitive: { type: 'circle', center: [0, 0], radius: 57.53 },
    },
    {
      kind: 'PITCH_CIRCLE',
      points: circlePoints(0, 0, 58.8),
      sources: ['cad'],
      primitive: { type: 'circle', center: [0, 0], radius: 58.8 },
    },
  ];

  const filtered = filterDraftingByRetainedCurves(drafting, retainedCurves, 'rear_eclipsed_end');
  const marks = filtered.filter((d) => d.kind === 'CENTERMARK');
  const pitches = filtered.filter((d) => d.kind === 'PITCH_CIRCLE');

  // 5 visible centers (center + 4 bolt holes) = 10 segments; orphaned rear & duplicate counterbore marks omitted
  assert.equal(marks.length, 10);
  assert.equal(pitches.length, 1);
});

test('Dataset valves gain major clutter reduction and single pitch circle while simple models remain lossless', async () => {
  const rootDir = process.cwd();
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'validation', 'manifest.json'), 'utf8'));

  // Simple models must remain 100% lossless between raw and intelligent modes
  for (const simpleId of ['Cilindro+', 'Pezzo a L+', 'Piastra con fori ciechi+', 'Scala+']) {
    const m = manifest.models.find((x: any) => x.id === simpleId);
    const b64 = Buffer.from(fs.readFileSync(path.join(rootDir, 'validation', m.step))).toString('base64');
    const ori = { front_normal: m.front_normal, up_reference: m.up_reference, view_origin: m.view_origin };
    const rawRes = await executeCadJob(
      { api_version: 'v2', operation: 'project', cad: { format: 'STEP', filename: path.basename(m.step), data_base64: b64 }, orientation: ori, line_policy: 'raw' },
      rootDir
    );
    const intRes = await executeCadJob(
      { api_version: 'v2', operation: 'project', cad: { format: 'STEP', filename: path.basename(m.step), data_base64: b64 }, orientation: ori },
      rootDir
    );
    const rawViews = rawRes.views ?? [];
    const intViews = intRes.views ?? [];
    assert.ok(rawViews.length >= 6 && intViews.length >= 6);
    for (let i = 0; i < rawViews.length; i++) {
      assert.equal(
        intViews[i].curves.length,
        rawViews[i].curves.length,
        `Simple model ${simpleId} ${rawViews[i].name} must not omit functional curves`
      );
    }
  }

  // Valve 1 & Valve 2: strong clutter reduction, RIGHT keeps internal bore hidden lines, end views emit 1 pitch circle
  for (const valveId of ['Componente valvola 1', 'componente valvola 2']) {
    const m = manifest.models.find((x: any) => x.id === valveId);
    const b64 = Buffer.from(fs.readFileSync(path.join(rootDir, 'validation', m.step))).toString('base64');
    const ori = { front_normal: m.front_normal, up_reference: m.up_reference, view_origin: m.view_origin };
    const rawRes = await executeCadJob(
      { api_version: 'v2', operation: 'project', cad: { format: 'STEP', filename: path.basename(m.step), data_base64: b64 }, orientation: ori, line_policy: 'raw' },
      rootDir
    );
    const intRes = await executeCadJob(
      { api_version: 'v2', operation: 'project', cad: { format: 'STEP', filename: path.basename(m.step), data_base64: b64 }, orientation: ori },
      rootDir
    );

    const rawViews = rawRes.views ?? [];
    const intViews = intRes.views ?? [];
    assert.ok(rawViews.length >= 6 && intViews.length >= 6);
    assert.equal(intRes.line_policy, 'intelligent_relevance_v1');
    const rawTotal = rawViews.reduce((s, v) => s + v.curves.length, 0);
    const intTotal = intViews.reduce((s, v) => s + v.curves.length, 0);
    assert.ok(intTotal < rawTotal * 0.45, `Expected >55% clutter reduction on ${valveId}: ${intTotal} vs ${rawTotal}`);

    const rightV = intViews.find((v) => v.name === 'RIGHT')!;
    assert.ok(
      rightV.curves.filter((c) => c.visibility === 'HIDDEN').length >= 10,
      `${valveId} RIGHT elevation must retain primary hidden internal bore lines`
    );

    for (const v of intViews) {
      const pitchCount = v.drafting.filter((d) => d.kind === 'PITCH_CIRCLE').length;
      assert.ok(pitchCount <= 1, `Expected at most 1 primary PITCH_CIRCLE in ${valveId} ${v.name}, got ${pitchCount}`);
    }
  }
});
