import assert from 'node:assert/strict';
import { executeCadJob, getCadBackendHealth, shutdownCadBackends } from './facade.ts';
import { auditExportedSvg, buildPaperScene, makeSheet } from './export.ts';
import { synthBoxWithThroughHole } from './testHelpers/stepSynth.ts';

async function runSmoke() {
  const t0 = performance.now();
  const health = await getCadBackendHealth();
  assert.equal(health.status, 'READY', `Expected OCCT backend READY, got ${health.status}`);
  assert.equal(health.kernel.active, 'OCCT');
  assert.equal(health.kernel.solidcore.status, 'UNAVAILABLE');

  const stepBytes = await synthBoxWithThroughHole(50, 40, 24, 7);
  const cad = {
    format: 'STEP',
    filename: 'smoke_box_bore.step',
    data_base64: Buffer.from(stepBytes).toString('base64'),
  };

  const imp = await executeCadJob(
    { api_version: 'v2', operation: 'import', cad, outputs: { mesh: true, box_animation: false, sheet: false } },
    process.cwd()
  );
  assert.ok(imp.orientation_candidates && imp.orientation_candidates.length >= 1);

  const prev = await executeCadJob(
    { api_version: 'v2', operation: 'preview', cad, outputs: { mesh: false, box_animation: false, sheet: false } },
    process.cwd()
  );
  assert.equal(prev.effective_backend, 'MESH');
  assert.equal(prev.preview?.quality, 'preview');

  const proj = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'project',
      cad,
      sections: [{ view: 'FRONT', offset_mm: 0, label: 'A-A' }],
      sheet: {
        format: 'A3',
        scale: 'fit',
        views: ['FRONT', 'RIGHT', 'LEFT', 'TOP', 'A-A'],
        artifacts: ['svg', 'pdf'],
      },
      outputs: { mesh: true, box_animation: true, sheet: true },
    },
    process.cwd()
  );

  assert.equal(proj.effective_backend, 'OCCT');
  assert.equal(proj.validation_status, 'PASS');
  assert.ok(proj.views && proj.views.length === 7);
  assert.ok(proj.cross_view_check?.passed);
  assert.ok(proj.sheet?.svg.startsWith('<svg '));
  assert.ok(proj.sheet?.svg.includes('SEZIONE A-A'));
  assert.ok(Buffer.from(proj.sheet?.pdf_base64 ?? '', 'base64').subarray(0, 8).toString('latin1').startsWith('%PDF-1.4'));

  const stageF = proj.stage_trace?.find((s) => s.stage === 'F_EXPORT_DECODED');
  assert.ok(stageF && stageF.events[0]?.outcome === 'OK', 'Stage F_EXPORT_DECODED audit must be OK');

  const built = makeSheet(proj.views!.slice(0, 4), { width_mm: 420, height_mm: 297, scale: 1 });
  const audit = auditExportedSvg(proj.sheet!.svg, buildPaperScene(built));
  assert.ok(audit.elementCount > 0 && audit.circleCount >= 1);

  const totalMs = Math.round(performance.now() - t0);
  console.log(
    JSON.stringify({
      smoke: 'PASS',
      backend: proj.effective_backend,
      validation_status: proj.validation_status,
      views: proj.views?.length,
      svg_bytes: proj.sheet?.svg.length,
      pdf_bytes: Buffer.from(proj.sheet?.pdf_base64 ?? '', 'base64').length,
      total_ms: totalMs,
    })
  );
}

runSmoke()
  .catch((err) => {
    console.error('SMOKE FAIL:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await shutdownCadBackends();
  });
