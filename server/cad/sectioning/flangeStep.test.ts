import assert from 'node:assert/strict';
import test from 'node:test';
import { buildReferenceFlangeStepBytes } from './referenceFlangeStep.ts';
import { OcctBackend } from '../backend/occtBackend.ts';
import { deriveSectionTolerances, resolveConcurrentPlanes, type V3 } from '../../../shared/sectionCore.ts';

test('§12.1 Reference Flange real STEP E2E: exact volumes & invariance across all 4 (fixed × sector) combos', async () => {
  const flange = await buildReferenceFlangeStepBytes();
  assert.ok(flange.stepBytes.byteLength > 1000, 'Generated STEP bytes must be non-empty');
  assert.equal(flange.isValid, true, 'Generated reference flange B-Rep must be valid');

  const exactTotal = 227280 * Math.PI;
  const exactMinor = 75760 * Math.PI;
  const exactMajor = 151520 * Math.PI;
  assert.ok(
    Math.abs(flange.occtVolumeMm3 - exactTotal) / exactTotal < 1e-4,
    `OCCT total volume expected ${exactTotal.toFixed(1)}, got ${flange.occtVolumeMm3.toFixed(1)}`
  );

  const backend = new OcctBackend({ poolSize: 1, defaultTimeoutMs: 60000 });
  try {
    const imp = await backend.importStep(flange.stepBytes, 'flangia_riferimento.step');
    const teaching = {
      origin: [0, 0, 0] as V3,
      x_axis: [1, 0, 0] as V3,
      y_axis: [0, 1, 0] as V3,
      z_axis: [0, 0, 1] as V3,
    };
    const tol = deriveSectionTolerances(imp.bounds);
    const P1: V3 = [-75, 0, 0];
    const P2: V3 = [37.5, (75 * Math.sqrt(3)) / 2, 0];

    const results: Record<string, { kept: number; removed: number; total: number; res: number; valid: boolean }> = {};

    for (const fixed of ['FIRST', 'SECOND'] as const) {
      for (const sector of ['MINOR', 'MAJOR'] as const) {
        const resolved = resolveConcurrentPlanes({
          origin: [0, 0, 0],
          axisDir: [0, 0, 1],
          p1: { kind: 'POINT', xyz: P1 },
          p2: { kind: 'POINT', xyz: P2 },
          fixed,
          sector,
          tolerances: tol,
        });
        assert.equal(resolved.valid, true);

        const cut = await backend.concurrentSectorCut(imp.handleId, teaching, {
          originWorld: resolved.origin,
          axisDirWorld: resolved.axisDir,
          h1World: resolved.h1,
          h2World: resolved.h2,
          removedSector: sector,
          includeRemovedMesh: true,
          deflectionMm: 0.2,
        });

        assert.equal(cut.isSolidValid, true, `${fixed}/${sector} cut solid must be valid`);
        assert.ok(cut.keptMesh.positions.length > 0, `${fixed}/${sector} kept mesh must be non-empty`);
        assert.ok(cut.removedMesh && cut.removedMesh.positions.length > 0, `${fixed}/${sector} removed mesh must be non-empty`);
        assert.ok(cut.volumeResidualMm3 / cut.totalVolumeMm3 < 1e-3, `${fixed}/${sector} volume conservation residual too high: ${cut.volumeResidualMm3}`);

        const expectedKept = sector === 'MINOR' ? exactMajor : exactMinor;
        const expectedRemoved = sector === 'MINOR' ? exactMinor : exactMajor;
        assert.ok(
          Math.abs(cut.keptVolumeMm3 - expectedKept) / expectedKept < 5e-3,
          `${fixed}/${sector} kept volume expected ${expectedKept.toFixed(1)}, got ${cut.keptVolumeMm3.toFixed(1)}`
        );
        assert.ok(
          Math.abs(cut.removedVolumeMm3 - expectedRemoved) / expectedRemoved < 5e-3,
          `${fixed}/${sector} removed volume expected ${expectedRemoved.toFixed(1)}, got ${cut.removedVolumeMm3.toFixed(1)}`
        );

        results[`${fixed}_${sector}`] = {
          kept: cut.keptVolumeMm3,
          removed: cut.removedVolumeMm3,
          total: cut.totalVolumeMm3,
          res: cut.volumeResidualMm3,
          valid: cut.isSolidValid,
        };
      }
    }

    // Invariance: changing fixed half-plane leaves kept & removed volumes 100% identical!
    assert.ok(Math.abs(results.FIRST_MINOR.kept - results.SECOND_MINOR.kept) < 1e-2);
    assert.ok(Math.abs(results.FIRST_MAJOR.kept - results.SECOND_MAJOR.kept) < 1e-2);

    // Swapping sector swaps kept <-> removed volumes identically!
    assert.ok(Math.abs(results.FIRST_MINOR.kept - results.FIRST_MAJOR.removed) < 1e-2);
    assert.ok(Math.abs(results.FIRST_MINOR.removed - results.FIRST_MAJOR.kept) < 1e-2);

    await backend.release(imp.handleId);
  } finally {
    await backend.shutdown();
  }
});
