import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Bounds6 } from '../types';
import {
  buildChainLineSegments3D,
  buildHiddenDashedSegments3D,
  chooseGridStep,
  computeBoundsMetrics,
  computeDimensionCallouts,
  computePlanarCapUVs,
  computePresetPose,
  computeTightCameraFit,
  formatDimensionMm,
} from './viewport3d';

describe('viewport3d pure geometry and camera helpers', () => {
  const sampleBounds: Bounds6 = [-60, 0, -40, 60, 90, 40]; // 120 x 90 x 80 mm

  it('computes accurate bounding box metrics and center', () => {
    const m = computeBoundsMetrics(sampleBounds);
    assert.deepEqual(m.size, [120, 90, 80]);
    assert.deepEqual(m.center, [0, 45, 0]);
    assert.equal(m.maxExtent, 120);
    assert.ok(m.diag > 169 && m.diag < 171);
  });

  it('formats millimeter dimensions cleanly', () => {
    assert.equal(formatDimensionMm(120), '120 mm');
    assert.equal(formatDimensionMm(120.02), '120 mm');
    assert.equal(formatDimensionMm(45.54), '45.5 mm');
    assert.equal(formatDimensionMm(0), '0 mm');
  });

  it('selects clean metric grid step sizes proportional to part extent', () => {
    assert.equal(chooseGridStep(24), 5);
    assert.equal(chooseGridStep(120), 20);
    assert.equal(chooseGridStep(360), 50);
  });

  it('computes tight camera distances that adapt to narrow viewports', () => {
    const wide = computeTightCameraFit([120, 90, 80], 16 / 9, 36);
    const narrow = computeTightCameraFit([120, 90, 80], 0.6, 36);
    assert.ok(wide.dist > 150);
    assert.ok(narrow.dist > wide.dist);
  });

  it('frames orthonormal presets along exact canonical directions', () => {
    const iso = computePresetPose('isometric', sampleBounds, 16 / 9, 36);
    const front = computePresetPose('front', sampleBounds, 16 / 9, 36);
    const top = computePresetPose('top', sampleBounds, 16 / 9, 36);
    const right = computePresetPose('right', sampleBounds, 16 / 9, 36);
    const left = computePresetPose('left', sampleBounds, 16 / 9, 36);

    assert.deepEqual(front.target, [0, 45, 0]);
    assert.ok(front.position[2] > 0 && Math.abs(front.position[0]) < 1e-6);
    assert.ok(top.position[1] > 45 && Math.abs(top.up[2] + 1) < 1e-6);
    assert.ok(right.position[0] > 0 && Math.abs(right.position[2]) < 1e-6);
    assert.ok(left.position[0] < 0 && Math.abs(left.position[2]) < 1e-6);
    assert.ok(iso.position[0] > 0 && iso.position[1] > 45 && iso.position[2] > 0);
  });

  it('places non-overlapping 3D overall X/Y/Z dimension callouts outside bounds', () => {
    const callouts = computeDimensionCallouts(sampleBounds);
    assert.equal(callouts.length, 3);
    const byAxis = Object.fromEntries(callouts.map((c) => [c.axis, c]));

    assert.equal(byAxis.X.label, '120 mm');
    assert.equal(byAxis.Y.label, '90 mm');
    assert.equal(byAxis.Z.label, '80 mm');

    // Verify each callout extends strictly outside the solid bounds
    assert.ok(byAxis.X.dimStart[2] > sampleBounds[5]);
    assert.ok(byAxis.Z.dimStart[0] > sampleBounds[3]);
    assert.ok(byAxis.Y.dimStart[0] < sampleBounds[0]);
  });

  it('computes planar cap UVs without NaN values', () => {
    const positions = [0, 0, 0, 14, 0, 0, 0, 14, 0];
    const indices = [0, 1, 2];
    const uvs = computePlanarCapUVs(positions, indices, 0, 1);
    assert.equal(uvs.length, 6);
    for (const v of uvs) {
      assert.ok(Number.isFinite(v));
    }
  });

  it('generates alternating long-short (tratto-trattino) segments for Projection Cube axes and pitch circles', () => {
    const axisVerts = buildChainLineSegments3D(
      [
        [-50, 0],
        [50, 0],
      ],
      { diag: 108, kind: 'CENTERLINE' }
    );
    const segLengths: number[] = [];
    for (let i = 0; i < axisVerts.length; i += 6) {
      segLengths.push(Math.hypot(axisVerts[i + 3] - axisVerts[i], axisVerts[i + 4] - axisVerts[i + 1]));
    }
    assert.ok(segLengths.length >= 5, `Expected >= 5 chain segments, got ${segLengths.length}`);
    const maxLen = Math.max(...segLengths);
    const minLen = Math.min(...segLengths);
    assert.ok(maxLen / minLen >= 3.0, `Expected long/short ratio >= 3, got ${maxLen.toFixed(2)} vs ${minLen.toFixed(2)}`);
    // Starts and ends with long dash, with short dash in between
    assert.ok(segLengths[0] > segLengths[1] * 2.5);
    assert.ok(segLengths[segLengths.length - 1] > segLengths[1] * 2.5);

    // Closed pitch circle polyline keeps chain dashes across vertex boundaries
    const circlePts: Array<[number, number]> = [];
    for (let i = 0; i <= 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      circlePts.push([Math.cos(a) * 40, Math.sin(a) * 40]);
    }
    const pitchVerts = buildChainLineSegments3D(circlePts, { diag: 120, kind: 'PITCH_CIRCLE' });
    assert.ok(pitchVerts.length > 60);
  });

  it('generates compact and closely spaced hidden dashes even on finely discretized circles', () => {
    const hiddenVerts = buildHiddenDashedSegments3D(
      [
        [0, 0],
        [40, 0],
      ],
      { diag: 108 }
    );
    const dashes: number[] = [];
    const gaps: number[] = [];
    for (let i = 0; i < hiddenVerts.length; i += 6) {
      dashes.push(Math.hypot(hiddenVerts[i + 3] - hiddenVerts[i], hiddenVerts[i + 4] - hiddenVerts[i + 1]));
      if (i + 6 < hiddenVerts.length) {
        gaps.push(Math.hypot(hiddenVerts[i + 6] - hiddenVerts[i + 3], hiddenVerts[i + 7] - hiddenVerts[i + 4]));
      }
    }
    assert.ok(dashes.length >= 16, `Expected compact dense dashes, got ${dashes.length}`);
    assert.ok(Math.max(...dashes) <= 1.6, `Expected dash <= 1.6mm, got ${Math.max(...dashes)}`);
    assert.ok(Math.max(...gaps) <= 0.9, `Expected gap <= 0.9mm, got ${Math.max(...gaps)}`);

    // Hidden circle discretized into 0.8mm chords still produces true dashed gaps
    const circlePts: Array<[number, number]> = [];
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      circlePts.push([Math.cos(a) * 8, Math.sin(a) * 8]);
    }
    const circleHidden = buildHiddenDashedSegments3D(circlePts, { diag: 108 });
    assert.ok(circleHidden.length >= 60);
  });
});
