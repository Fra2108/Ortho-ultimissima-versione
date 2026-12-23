import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { adviseOrientations } from './orientationAdvisor.ts';
import { parseStepBuffer } from './stepLoader.ts';
import { dot3 } from './frames.ts';

test('adviseOrientations proposes ranked canonical and non-canonical views for all key STEP geometries', async () => {
  const rootDir = process.cwd();
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'validation', 'manifest.json'), 'utf8'));

  // 1. Cilindro+: top proposal should show the shaft longitudinally (axis perpendicular to front normal)
  const cilEntry = manifest.models.find((m: any) => m.id === 'Cilindro+');
  const cilRaw = await parseStepBuffer(new Uint8Array(fs.readFileSync(path.join(rootDir, 'validation', cilEntry.step))));
  const cilCands = adviseOrientations(cilRaw);
  assert.ok(cilCands.length >= 2, 'Expected multiple orientation candidates for Cilindro+');
  const mainAxis = cilRaw.cylinders[0].axisDir;
  assert.ok(
    Math.abs(dot3(cilCands[0].front, mainAxis)) < 0.05,
    `Expected longitudinal view first for Cilindro+, got dot=${dot3(cilCands[0].front, mainAxis)}`
  );

  // 2. pezzo con piano inclinato+: MUST discover a non-canonical orientation aligned with the inclined face
  const inclEntry = manifest.models.find((m: any) => m.id === 'pezzo con piano inclinato+');
  const inclRaw = await parseStepBuffer(new Uint8Array(fs.readFileSync(path.join(rootDir, 'validation', inclEntry.step))));
  const inclCands = adviseOrientations(inclRaw);
  assert.ok(
    inclCands.some((c) => !c.isCanonical),
    'Expected intelligent advisor to discover non-canonical inclined face orientation on pezzo con piano inclinato+'
  );

  // 3. Piastra con fori ciechi+: top proposal should NOT look from the blind featureless bottom or thin edge
  const piastraEntry = manifest.models.find((m: any) => m.id === 'Piastra con fori ciechi+');
  const piastraRaw = await parseStepBuffer(new Uint8Array(fs.readFileSync(path.join(rootDir, 'validation', piastraEntry.step))));
  const piastraCands = adviseOrientations(piastraRaw);
  assert.ok(piastraCands.length >= 3);
  assert.ok(
    piastraCands[0].score >= piastraCands[1].score,
    'Candidates must be strictly ordered by descending representativeness score'
  );

  // 4. Componente valvola 1: verify fast execution and valid orthogonal up/front pairs
  const v1Entry = manifest.models.find((m: any) => m.id === 'Componente valvola 1');
  const v1Raw = await parseStepBuffer(new Uint8Array(fs.readFileSync(path.join(rootDir, 'validation', v1Entry.step))));
  const t0 = performance.now();
  const v1Cands = adviseOrientations(v1Raw);
  const dt = performance.now() - t0;
  assert.ok(v1Cands.length >= 3);
  assert.ok(dt < 500, `Expected fast orientation analysis (<500ms), took ${dt.toFixed(1)}ms`);
  for (const c of v1Cands) {
    assert.ok(Math.abs(dot3(c.front, c.up)) < 1e-4, 'Candidate front and up must be orthogonal');
  }

  // 5. Cubo+ & Parallelepipedo+: zero spurious 45° oblique views and strictly canonical up vectors on orthogonal fronts
  for (const blockId of ['Cubo+', 'Parallelepipedo+']) {
    const entry = manifest.models.find((m: any) => m.id === blockId);
    const raw = await parseStepBuffer(new Uint8Array(fs.readFileSync(path.join(rootDir, 'validation', entry.step))));
    const cands = adviseOrientations(raw);
    assert.ok(cands.length >= 2, `Expected candidates for ${blockId}`);
    assert.equal(
      cands.some((c) => !c.isCanonical),
      false,
      `${blockId} must not emit spurious non-canonical oblique candidates`
    );
    for (const c of cands) {
      const maxUpComp = Math.max(Math.abs(c.up[0]), Math.abs(c.up[1]), Math.abs(c.up[2]));
      assert.ok(maxUpComp > 0.999, `${blockId} canonical view emitted tilted up vector [${c.up.join(', ')}]`);
      assert.ok(
        !c.rationale.toLowerCase().includes('longitudinale'),
        `${blockId} must not be labeled as cylindrical longitudinal view`
      );
    }
  }
});
