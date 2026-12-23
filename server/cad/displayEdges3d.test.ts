import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import initOC from 'replicad-opencascadejs';
import { executeCadJob, shutdownCadBackends } from './facade.ts';
import { synthBoxWithThroughHole } from './testHelpers/stepSynth.ts';

after(async () => {
  await shutdownCadBackends();
});

async function importBytesMesh(filename: string, bytes: Uint8Array) {
  return executeCadJob(
    {
      api_version: 'v2',
      operation: 'import',
      cad: {
        format: 'STEP',
        filename,
        data_base64: Buffer.from(bytes).toString('base64'),
      },
      outputs: { mesh: true, box_animation: false, sheet: false },
    },
    process.cwd()
  );
}

async function importStepMesh(relPath: string) {
  const full = path.join(process.cwd(), relPath);
  const bytes = await fs.readFile(full);
  return importBytesMesh(path.basename(full), bytes);
}

async function synthPureBox(w = 40, h = 30, d = 20): Promise<Uint8Array> {
  const oc = await initOC();
  const box = new oc.BRepPrimAPI_MakeBox(w, h, d).Shape();
  const tmpPath = `/tmp_pure_box_${Date.now()}.step`;
  const writer = new oc.STEPControl_Writer();
  try {
    writer.Transfer(box, oc.STEPControl_StepModelType.STEPControl_AsIs, true, new oc.Message_ProgressRange());
    writer.Write(tmpPath);
    return Uint8Array.from(oc.FS.readFile(tmpPath));
  } finally {
    try {
      oc.FS.unlink(tmpPath);
    } catch {
      // ignore
    }
    try {
      writer.delete();
    } catch {
      // ignore
    }
  }
}

function assertReportReconciles(
  label: string,
  mesh: NonNullable<Awaited<ReturnType<typeof importStepMesh>>['mesh']>
) {
  const report = mesh.display_geometry_report;
  const edges = mesh.display_edges;
  assert.ok(report, `${label}: missing display_geometry_report`);
  assert.ok(edges && edges.length > 0, `${label}: missing display_edges`);
  assert.equal(report.backend, 'OCCT_BREP', `${label}: expected OCCT_BREP backend`);
  assert.equal(report.topologicalEdgeCount, edges.length, `${label}: topologicalEdgeCount must equal edges.length`);
  assert.equal(report.silhouetteSegmentCount, 0, `${label}: static OCCT report must exclude dynamic silhouettes`);

  const sumByKind = Object.values(report.countsByKind).reduce((acc, n) => acc + (n ?? 0), 0);
  assert.equal(sumByKind, report.topologicalEdgeCount, `${label}: sum(countsByKind) must match topologicalEdgeCount`);

  const visibleCount = edges.filter((e) => e.visibleByDefault && !e.degenerate).length;
  assert.equal(
    report.displayedStaticEdgeCount,
    visibleCount,
    `${label}: displayedStaticEdgeCount must match visibleByDefault non-degenerate edges`
  );

  for (const e of edges) {
    assert.ok(e.points.length >= 2 || e.degenerate, `${label}: non-degenerate edge ${e.id} must have >= 2 points`);
  }
}

test('Pure synthesized box extracts exactly 12 sharp convex B-Rep edges', async () => {
  const bytes = await synthPureBox();
  const res = await importBytesMesh('pure_box.step', bytes);
  assert.ok(res.mesh);
  assertReportReconciles('pure_box', res.mesh);
  const c = res.mesh.display_geometry_report!.countsByKind;
  assert.equal(c.SHARP_CONVEX ?? 0, 12, `Expected 12 sharp convex edges, got ${JSON.stringify(c)}`);
  assert.equal(c.SHARP_CONCAVE ?? 0, 0);
  assert.equal(c.PERIODIC_SEAM ?? 0, 0);
  assert.equal(c.TANGENT_G1 ?? 0, 0);
  assert.equal(c.INTERNAL_SPLIT ?? 0, 0);
});

test('Cubo+.STEP (didactic cube with feature) extracts reconciled B-Rep edges with tangent hidden by default', async () => {
  const res = await importStepMesh('validation/dataset/Cubo+.STEP');
  assert.ok(res.mesh);
  assertReportReconciles('Cubo+', res.mesh);
  const c = res.mesh.display_geometry_report!.countsByKind;
  assert.ok((c.SHARP_CONVEX ?? 0) >= 12, `Expected >=12 convex edges on Cubo+, got ${JSON.stringify(c)}`);
  for (const e of res.mesh.display_edges!.filter((x) => x.kind === 'TANGENT_G1')) {
    assert.equal(e.visibleByDefault, false, 'TANGENT_G1 edges must be hidden by default');
  }
});

test('Cilindro+.STEP classifies coaxial cylinder splits as INTERNAL_SPLIT and hides them by default', async () => {
  const res = await importStepMesh('validation/dataset/Cilindro+.STEP');
  assert.ok(res.mesh);
  assertReportReconciles('Cilindro+', res.mesh);
  const c = res.mesh.display_geometry_report!.countsByKind;
  const suppressed = res.mesh.display_edges!.filter(
    (e) => e.kind === 'INTERNAL_SPLIT' || e.kind === 'PERIODIC_SEAM' || e.periodicSeam
  );
  assert.ok(suppressed.length >= 1, `Expected coaxial splits or periodic seams, got ${JSON.stringify(c)}`);
  for (const s of suppressed) {
    assert.equal(s.visibleByDefault, false, 'Split/seam edge must be hidden by default');
  }
  assert.equal(res.mesh.display_geometry_report!.displayedStaticEdgeCount, 20);
});

test('Box with through hole extracts circular bore edges and hides seam', async () => {
  const bytes = await synthBoxWithThroughHole();
  const res = await importBytesMesh('box_through_hole.step', bytes);
  assert.ok(res.mesh);
  assertReportReconciles('box_through_hole', res.mesh);
  const circles = res.mesh.display_edges!.filter((e) => e.curveType === 'CIRCLE' || e.curveType === 'ARC');
  assert.ok(circles.length >= 2, 'Expected circular/arc edges for through bore');
  const seams = res.mesh.display_edges!.filter((e) => e.kind === 'PERIODIC_SEAM' || e.kind === 'INTERNAL_SPLIT');
  assert.ok(seams.length >= 1, 'Expected cylinder seam/split edge on through bore');
  for (const s of seams) {
    assert.equal(s.visibleByDefault, false);
  }
});

test('Complex STEP models extract reconciled OCCT_BREP display edges', async () => {
  for (const file of [
    'validation/dataset/pezzo con piano inclinato+.STEP',
    'Modelli 3D/Immagine09.step',
    'Modelli 3D/Flange_adapter_FFR.step',
  ]) {
    const res = await importStepMesh(file);
    assert.ok(res.mesh, `${file}: missing mesh`);
    assertReportReconciles(file, res.mesh);
    const r = res.mesh.display_geometry_report!;
    console.log(
      `[B-Rep 3D] ${path.basename(file)}: total=${r.topologicalEdgeCount} staticDisplayed=${r.displayedStaticEdgeCount} kinds=${JSON.stringify(r.countsByKind)} ms=${(r.extractMs + r.classifyMs + r.discretizeMs).toFixed(1)}`
    );
  }
});

test('Single-plane section extracts SECTION_BOUNDARY edges on cut cap', async () => {
  const bytes = await synthBoxWithThroughHole(50, 40, 24, 7);
  const res = await executeCadJob(
    {
      api_version: 'v2',
      operation: 'section',
      cad: {
        format: 'STEP',
        filename: 'box_through_hole_sec.step',
        data_base64: Buffer.from(bytes).toString('base64'),
      },
      section: {
        view: 'FRONT',
        offset_mm: 0,
        include_2d: false,
      },
      outputs: { mesh: false, box_animation: false, sheet: false },
    },
    process.cwd()
  );
  assert.ok(res.section_mesh, 'Expected section_mesh');
  assertReportReconciles('section_mesh', res.section_mesh as any);
  const secEdges = (res.section_mesh as any).display_edges.filter((e: any) => e.kind === 'SECTION_BOUNDARY');
  assert.ok(secEdges.length >= 4, `Expected >= 4 SECTION_BOUNDARY edges on sectioned box, got ${secEdges.length}`);
});
