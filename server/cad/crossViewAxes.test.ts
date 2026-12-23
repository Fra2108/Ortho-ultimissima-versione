import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAdaptiveDrafting } from './drafting.ts';
import { reconcileCrossViewAxes, detectUniqueSlots2D } from './crossViewAxes.ts';
import { generate45DegreeHatches } from './section.ts';
import { canonicalViewFrame, DEFAULT_TEACHING_FRAME } from './frames.ts';
import { deriveTolerances } from './tolerances.ts';
import type { CurveData, Vec2, WireView } from './types.ts';

function circleCurve(cx: number, cy: number, r: number): CurveData {
  return {
    kind: 'SHARP',
    visibility: 'VISIBLE',
    points: [[cx + r, cy], [cx, cy + r], [cx - r, cy], [cx, cy - r], [cx + r, cy]],
    primitive: { type: 'circle', center: [cx, cy], radius: r },
  };
}

function semiArc(cx: number, cy: number, r: number, startAngle: number): CurveData {
  const pts: Vec2[] = [];
  for (let i = 0; i <= 12; i++) {
    const a = startAngle + (Math.PI * i) / 12;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return {
    kind: 'SHARP',
    visibility: 'VISIBLE',
    points: pts,
    primitive: { type: 'arc', center: [cx, cy], radius: r, startAngle, endAngle: startAngle + Math.PI, ccw: true },
  };
}

test('inclined arm crosshair aligns orthogonally with principal axis at arbitrary angles (28, 37, 52 deg)', () => {
  const tol = deriveTolerances('mm', 0.08, 1);
  const vf = canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'FRONT');
  const dist = 70;
  const rBig = 22;
  const rSmallInner = 5;
  const rSmallOuter = 11;

  for (const deg of [28, 37, 52]) {
    const rad = (deg * Math.PI) / 180;
    const ux = Math.cos(rad);
    const uy = Math.sin(rad);
    const nx = -uy;
    const ny = ux;
    const cBig: Vec2 = [0, 0];
    const cSmall: Vec2 = [-dist * ux, dist * uy];
    const armDirX = (cBig[0] - cSmall[0]) / dist;
    const armDirY = (cBig[1] - cSmall[1]) / dist;
    const perpX = -armDirY;
    const perpY = armDirX;

    const curves: CurveData[] = [
      circleCurve(cBig[0], cBig[1], rBig),
      circleCurve(cSmall[0], cSmall[1], rSmallInner),
      circleCurve(cSmall[0], cSmall[1], rSmallOuter),
      // Flanking arm walls along the inclined axis
      {
        kind: 'SHARP',
        visibility: 'VISIBLE',
        points: [
          [cSmall[0] + perpX * rSmallOuter, cSmall[1] + perpY * rSmallOuter],
          [cBig[0] + perpX * rBig, cBig[1] + perpY * rBig],
        ],
      },
      {
        kind: 'SHARP',
        visibility: 'VISIBLE',
        points: [
          [cSmall[0] - perpX * rSmallOuter, cSmall[1] - perpY * rSmallOuter],
          [cBig[0] - perpX * rBig, cBig[1] - perpY * rBig],
        ],
      },
    ];

    const built = buildAdaptiveDrafting({ curves, cylinders: [], cones: [], vf, tol, viewName: 'FRONT' });
    const oblique = built.drafting.find((d) => d.sources.includes('cad:oblique_feature_axis'));
    const perp = built.drafting.find((d) => d.sources.includes('cad:oblique_cross_perp'));
    assert.ok(oblique, `deg=${deg}: must emit cad:oblique_feature_axis`);
    assert.ok(perp, `deg=${deg}: must emit cad:oblique_cross_perp`);

    // Must NOT keep any horizontal/vertical CENTERMARK centered at cSmall
    const badHV = built.drafting.filter((d) => {
      if (d.kind !== 'CENTERMARK' || d.points.length !== 2) return false;
      const mx = (d.points[0][0] + d.points[1][0]) * 0.5;
      const my = (d.points[0][1] + d.points[1][1]) * 0.5;
      return Math.hypot(mx - cSmall[0], my - cSmall[1]) < 0.5;
    });
    assert.equal(badHV.length, 0, `deg=${deg}: H/V centermark at cSmall must be eliminated`);

    // Perpendicular leg must be orthogonal to oblique leg and sized to outer radius + overshoot
    const px = perp.points[1][0] - perp.points[0][0];
    const py = perp.points[1][1] - perp.points[0][1];
    const pLen = Math.hypot(px, py);
    const expectedLen = 2 * (rSmallOuter + tol.axis_overshoot_model_mm);
    assert.ok(Math.abs(pLen - expectedLen) < 0.05, `deg=${deg}: expected perp len ${expectedLen}, got ${pLen}`);
    const dot = Math.abs((px / pLen) * armDirX + (py / pLen) * armDirY);
    assert.ok(dot < 1e-4, `deg=${deg}: perp leg must be orthogonal to arm axis, dot=${dot}`);
    void nx;
    void ny;
  }
});

test('slot in FRONT propagates a single midline axis into TOP and BOTTOM without duplicating arc centers', () => {
  const tol = deriveTolerances('mm', 0.08, 1);
  const fFront = canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'FRONT');
  const fTop = canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'TOP');
  const fBottom = canonicalViewFrame(DEFAULT_TEACHING_FRAME, 'BOTTOM');

  const slotX = 50.5;
  const rInner = 4.5;
  const rOuter = 10;
  const frontCurves: CurveData[] = [
    // Concentric inner slot
    semiArc(slotX, -5.5, rInner, 0),
    semiArc(slotX, -30.5, rInner, Math.PI),
    { kind: 'SHARP', visibility: 'VISIBLE', points: [[slotX - rInner, -5.5], [slotX - rInner, -30.5]] },
    { kind: 'SHARP', visibility: 'VISIBLE', points: [[slotX + rInner, -5.5], [slotX + rInner, -30.5]] },
    // Concentric outer lug
    semiArc(slotX, -5.5, rOuter, 0),
    semiArc(slotX, -30.5, rOuter, Math.PI),
    { kind: 'SHARP', visibility: 'VISIBLE', points: [[slotX - rOuter, -5.5], [slotX - rOuter, -30.5]] },
    { kind: 'SHARP', visibility: 'VISIBLE', points: [[slotX + rOuter, -5.5], [slotX + rOuter, -30.5]] },
  ];

  // Concentric slot detection must collapse to ONE unique slot
  const uniqueSlots = detectUniqueSlots2D(frontCurves, tol);
  assert.equal(uniqueSlots.length, 1);
  assert.ok(Math.abs(uniqueSlots[0].center[0] - slotX) < 1e-4);

  const rectCurves: CurveData[] = [
    { kind: 'OUTLINE', visibility: 'VISIBLE', points: [[-60, -12], [60.5, -12], [60.5, 12], [-60, 12], [-60, -12]] },
  ];

  const vFront: WireView = {
    name: 'FRONT',
    frame: fFront,
    curves: frontCurves,
    drafting: [],
    hatching: [],
    section: false,
    metrics: {},
    provenance: [],
  };
  const vTop: WireView = {
    name: 'TOP',
    frame: fTop,
    curves: rectCurves,
    drafting: [
      { kind: 'CENTERLINE', points: [[0, -14], [0, 14]], sources: ['cad:cylinder_axis'] },
    ],
    hatching: [],
    section: false,
    metrics: {},
    provenance: [],
  };
  const vBottom: WireView = {
    name: 'BOTTOM',
    frame: fBottom,
    curves: rectCurves,
    drafting: [],
    hatching: [],
    section: false,
    metrics: {},
    provenance: [],
  };

  reconcileCrossViewAxes([vFront, vTop, vBottom], tol);

  const topSlotAxes = vTop.drafting.filter((d) => d.sources.includes('cad:cross_view_slot_axis'));
  assert.equal(topSlotAxes.length, 1, 'TOP must gain exactly one slot midline axis');
  const [p0, p1] = topSlotAxes[0].points;
  assert.ok(Math.abs(p0[0] - slotX) < 1e-4 && Math.abs(p1[0] - slotX) < 1e-4, 'Axis must sit at x=50.5');
  assert.ok(Math.abs(Math.min(p0[1], p1[1]) - (-12 - tol.axis_overshoot_model_mm)) < 1e-4);
  assert.ok(Math.abs(Math.max(p0[1], p1[1]) - (12 + tol.axis_overshoot_model_mm)) < 1e-4);

  const bottomSlotAxes = vBottom.drafting.filter((d) => d.sources.includes('cad:cross_view_slot_axis'));
  assert.equal(bottomSlotAxes.length, 1, 'BOTTOM must gain exactly one slot midline axis');

  // Re-running must be strictly idempotent (no duplicates)
  reconcileCrossViewAxes([vFront, vTop, vBottom], tol);
  assert.equal(vTop.drafting.filter((d) => d.sources.includes('cad:cross_view_slot_axis')).length, 1);
});

test('45-degree hatch generation keeps continuous uninterrupted lines across closed section polygons', () => {
  const poly: Vec2[] = [[0, 0], [80, 0], [80, 50], [0, 50]];
  const segs = poly.map((p, i) => ({ a: p, b: poly[(i + 1) % 4], bodyId: 0 }));
  const hatches = generate45DegreeHatches(segs, 2.5);
  assert.ok(hatches.length > 10);

  // Group by scanline coordinate v = (-x + y) / sqrt(2) and verify zero tiny gaps within any single scanline
  const s = 1 / Math.SQRT2;
  const byV = new Map<number, Array<[number, number]>>();
  for (const h of hatches) {
    const [x0, y0] = h.points[0];
    const [x1, y1] = h.points[1];
    const vk = Math.round((-x0 + y0) * s * 100);
    const u0 = (x0 + y0) * s;
    const u1 = (x1 + y1) * s;
    if (!byV.has(vk)) byV.set(vk, []);
    byV.get(vk)!.push([Math.min(u0, u1), Math.max(u0, u1)]);
  }
  for (const [, spans] of byV) {
    assert.equal(spans.length, 1, 'Simple convex section must produce exactly 1 continuous hatch segment per scanline');
  }
});
