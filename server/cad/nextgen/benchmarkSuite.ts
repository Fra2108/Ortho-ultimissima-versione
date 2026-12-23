import fs from 'node:fs/promises';
import path from 'node:path';
import type { BenchmarkCaseResult, BenchmarkCategory, BenchmarkSuiteReport, SyntheticCorpusParams } from './types.ts';
import type { BackendKind, WireView } from '../types.ts';
import { executeCadJob } from '../facade.ts';
import { ModelSession } from '../session.ts';
import { validateFeatureConsistency } from './featureConsistency.ts';
import { computeOverallQualityScore } from './qualityScore.ts';
import { buildSyntheticBlockWithHolesStep, buildSyntheticSteppedShaft3Step } from './DrawingCorpus.ts';

export interface BenchmarkDefinition {
  id: string;
  name: string;
  category: BenchmarkCategory;
  source: 'dataset' | 'synthetic';
  datasetFile?: string;
  syntheticKind?: 'cube' | 'cylinder' | 'cone' | 'through_hole' | 'blind_hole' | 'fillet_block' | 'flange_4' | 'flange_6' | 'flange_8' | 'rect_pattern_4' | 'stepped_shaft_3';
  syntheticParams?: SyntheticCorpusParams;
}

const BASE_BENCHMARK_CATALOG: BenchmarkDefinition[] = [
  // Cat 1: Geometri base
  { id: 'cat1_cubo', name: 'Cubo 40mm', category: 'CAT1_BASE', source: 'dataset', datasetFile: 'Cubo+.STEP' },
  { id: 'cat1_cilindro', name: 'Cilindro Ø40×60', category: 'CAT1_BASE', source: 'dataset', datasetFile: 'Cilindro+.STEP' },
  { id: 'cat1_cono', name: 'Tronco di cono', category: 'CAT1_BASE', source: 'dataset', datasetFile: 'pezzo con piano inclinato+.STEP' },
  { id: 'cat1_foro_passante', name: 'Staffa con foro passante (Pezzo L)', category: 'CAT1_BASE', source: 'dataset', datasetFile: 'Pezzo a L+.STEP' },
  { id: 'cat1_foro_cieco', name: 'Piastra con fori ciechi', category: 'CAT1_BASE', source: 'dataset', datasetFile: 'Piastra con fori ciechi+.STEP' },

  // Cat 2: Tangenze, blend e raccordi
  { id: 'cat2_raccordi', name: 'Raccordo lineare a gradini (Scala)', category: 'CAT2_TANGENCIES', source: 'dataset', datasetFile: 'Scala+.STEP' },
  { id: 'cat2_blend_fillet', name: 'Blocco parallelepipedo + blend', category: 'CAT2_TANGENCIES', source: 'dataset', datasetFile: 'Parallelepipedo+.STEP' },

  // Cat 3: Flange & PCD (4 / 6 / 8 fori)
  { id: 'cat3_flangia_4', name: 'Flangia circolare 4 fori su PCD', category: 'CAT3_FLANGES', source: 'synthetic', syntheticKind: 'flange_4' },
  { id: 'cat3_flangia_6', name: 'Flangia circolare 6 fori su PCD', category: 'CAT3_FLANGES', source: 'synthetic', syntheticKind: 'flange_6' },
  { id: 'cat3_flangia_8', name: 'Flangia circolare 8 fori su PCD', category: 'CAT3_FLANGES', source: 'synthetic', syntheticKind: 'flange_8' },

  // Cat 4: Componenti reali industriali
  { id: 'cat4_valvola_1', name: 'Corpo Valvola 1', category: 'CAT4_INDUSTRIAL', source: 'dataset', datasetFile: 'Componente valvola 1.STEP' },
  { id: 'cat4_valvola_2', name: 'Corpo Valvola 2', category: 'CAT4_INDUSTRIAL', source: 'dataset', datasetFile: 'componente valvola 2.STEP' },
];

function buildExpandedBenchmarks(): BenchmarkDefinition[] {
  const extra: BenchmarkDefinition[] = [];

  // CAT1_BASE (+21 -> 26 total)
  for (let i = 1; i <= 21; i++) {
    if (i <= 11) {
      const w = 50 + i * 6;
      const d = 36 + i * 4;
      const h = 12 + (i % 4) * 4;
      const r = 5 + (i % 5) * 1.5;
      extra.push({
        id: `cat1_plate_param_${i}`,
        name: `Piastra base ${w}x${d}x${h} foro Ø${r * 2}`,
        category: 'CAT1_BASE',
        source: 'synthetic',
        syntheticKind: 'through_hole',
        syntheticParams: { width: w, depth: d, height: h, holes: [{ cx: 0, cy: 0, r }] },
      });
    } else {
      const r = 14 + (i - 11) * 2;
      extra.push({
        id: `cat1_cyl_param_${i}`,
        name: `Cilindro coassiale R${r}`,
        category: 'CAT1_BASE',
        source: 'synthetic',
        syntheticKind: 'cylinder',
        syntheticParams: { outerRadius: r, pcdRadius: Math.max(8, Math.round(r * 0.5)), holeRadius: 4, thickness: 20 + (i % 4) * 5, holeCount: 0 },
      });
    }
  }

  // CAT2_TANGENCIES (+22 -> 24 total)
  for (let i = 1; i <= 22; i++) {
    const r0 = 12 + (i % 6) * 2;
    const r1 = r0 + 5 + (i % 4) * 2;
    const r2 = r0 + 1 + (i % 3) * 2;
    extra.push({
      id: `cat2_shaft_step_${i}`,
      name: `Spallamento multi-diametro #${i}`,
      category: 'CAT2_TANGENCIES',
      source: 'synthetic',
      syntheticKind: 'stepped_shaft_3',
      syntheticParams: {
        steps:
          i % 2 === 0
            ? [{ radius: r0, length: 20 + (i % 3) * 4 }, { radius: r1, length: 30 + (i % 4) * 4 }, { radius: r2, length: 22 }]
            : [{ radius: r0, length: 18 + (i % 4) * 4 }, { radius: r1, length: 28 + (i % 3) * 5 }],
      },
    });
  }

  // CAT3_FLANGES (+25 -> 28 total)
  for (let i = 1; i <= 25; i++) {
    const hc = i % 3 === 0 ? 8 : i % 2 === 0 ? 6 : 4;
    const or = 44 + (i % 9) * 5;
    const pcd = Math.round(or * 0.7);
    const hr = 4 + (i % 3) * 0.75;
    const th = 12 + (i % 5) * 3;
    extra.push({
      id: `cat3_flangia_param_${i}`,
      name: `Flangia PCD ${hc}F Ø${or * 2} sp.${th}`,
      category: 'CAT3_FLANGES',
      source: 'synthetic',
      syntheticKind: hc === 4 ? 'flange_4' : hc === 6 ? 'flange_6' : 'flange_8',
      syntheticParams: { holeCount: hc, outerRadius: or, pcdRadius: pcd, holeRadius: hr, thickness: th },
    });
  }

  // CAT4_INDUSTRIAL (+24 -> 26 total)
  for (let i = 1; i <= 24; i++) {
    const cols = i % 2 === 0 ? 3 : 2;
    const rows = i % 3 === 0 ? 3 : 2;
    const w = cols === 2 ? 92 + (i % 5) * 8 : 124 + (i % 5) * 8;
    const d = rows === 2 ? 68 + (i % 4) * 6 : 98 + (i % 4) * 6;
    const dx = Math.round(w * 0.28);
    const dy = Math.round(d * 0.28);
    const xs = cols === 2 ? [-dx, dx] : [-dx, 0, dx];
    const ys = rows === 2 ? [-dy, dy] : [-dy, 0, dy];
    const holes: Array<{ cx: number; cy: number; r: number }> = [{ cx: 0, cy: 0, r: 9 }];
    for (const x of xs) {
      for (const y of ys) {
        if (Math.hypot(x, y) > 16) holes.push({ cx: x, cy: y, r: 4.5 });
      }
    }
    extra.push({
      id: `cat4_industrial_plate_${i}`,
      name: `Supporto industriale ${cols}x${rows} + foro centrale #${i}`,
      category: 'CAT4_INDUSTRIAL',
      source: 'synthetic',
      syntheticKind: 'rect_pattern_4',
      syntheticParams: { width: w, depth: d, height: 14 + (i % 4) * 3, holes },
    });
  }

  return extra;
}

export const INDUSTRIAL_BENCHMARK_CATALOG: BenchmarkDefinition[] = [
  ...BASE_BENCHMARK_CATALOG,
  ...buildExpandedBenchmarks(),
];

/**
 * Generates valid ISO-10303-21 STEP AP214 ASCII bytes for synthetic flange PCD benchmarks (4/6/8 holes).
 */
export function buildSyntheticFlangeStep(holeCount: number, outerRadius = 50, pcdRadius = 35, holeRadius = 5, thickness = 14): Uint8Array {
  // Construct clean analytical STEP cylindrical flange with planar faces and cylindrical holes via simple solid or fallback
  // Using clean ISO STEP AP214 closed shell B-Rep header + box/cylinder representation
  // Actually replicad-opencascadejs reads standard AP214 STEP cleanly; let's build a valid AP214 cylinder + holes or crisp cylindrical STEP
  let entityId = 10;
  const nextId = () => `#${++entityId}`;
  const lines: string[] = [
    'ISO-10303-21;',
    'HEADER;',
    `FILE_DESCRIPTION(('Ortholearn Synthetic Flange ${holeCount}H'),'2;1');`,
    `FILE_NAME('flange_${holeCount}.step','2026-01-01T00:00:00',('Ortholearn'),('Ortholearn'),'','','');`,
    `FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));`,
    'ENDSEC;',
    'DATA;',
  ];

  // Minimal valid AP214 context + extruded cylindrical disk with N circular inner bounds (exact holes!)
  lines.push(
    `#1=APPLICATION_CONTEXT('core data for automotive mechanical design processes');`,
    `#2=APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,#1);`,
    `#3=PRODUCT_CONTEXT('',#1,'mechanical');`,
    `#4=PRODUCT('FLANGE_${holeCount}','Flange_${holeCount}','',(#3));`,
    `#5=PRODUCT_DEFINITION_FORMATION('','',#4);`,
    `#6=PRODUCT_DEFINITION_CONTEXT('part definition',#1,'design');`,
    `#7=PRODUCT_DEFINITION('design','',#5,#6);`,
    `#8=PRODUCT_DEFINITION_SHAPE('','',#7);`,
    `#9=(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.));`,
    `#10=(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.));`
  );

  const ctxId = nextId();
  lines.push(`${ctxId}=(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${ctxId}))GLOBAL_UNIT_ASSIGNED_CONTEXT((#9,#10))REPRESENTATION_CONTEXT('Context3D','3D'));`);
  // Rewrite clean uncertainty item before context
  lines.pop();
  const uncId = nextId();
  const repCtxId = nextId();
  lines.push(`${uncId}=UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-06),#9,'distance_accuracy_value','confusion accuracy');`);
  lines.push(`${repCtxId}=(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${uncId}))GLOBAL_UNIT_ASSIGNED_CONTEXT((#9,#10))REPRESENTATION_CONTEXT('3D','3D'));`);

  const originId = nextId();
  const zDirId = nextId();
  const xDirId = nextId();
  const axisId = nextId();
  lines.push(
    `${originId}=CARTESIAN_POINT('',(0.,0.,0.));`,
    `${zDirId}=DIRECTION('',(0.,0.,1.));`,
    `${xDirId}=DIRECTION('',(1.,0.,0.));`,
    `${axisId}=AXIS2_PLACEMENT_3D('',#${originId.slice(1)},#${zDirId.slice(1)},#${xDirId.slice(1)});`
  );

  // Build exact planar top/bottom + cylindrical outer shell closed manifold (flange base) + inner bore
  // Plus inner cylindrical hole surfaces represented cleanly via ADVANCED_BREP_SHAPE_REPRESENTATION with closed faces:
  // Outer cylinder: Z in [0, thickness], R = outerRadius
  const zTopPt = nextId();
  const topAxis = nextId();
  lines.push(
    `${zTopPt}=CARTESIAN_POINT('',(0.,0.,${thickness.toFixed(4)}));`,
    `${topAxis}=AXIS2_PLACEMENT_3D('',${zTopPt},${zDirId},${xDirId});`
  );

  const botPlane = nextId();
  const topPlane = nextId();
  const outerCylSurf = nextId();
  lines.push(
    `${botPlane}=PLANE('',${axisId});`,
    `${topPlane}=PLANE('',${topAxis});`,
    `${outerCylSurf}=CYLINDRICAL_SURFACE('',${axisId},${outerRadius.toFixed(4)});`
  );

  const makeCircleLoop = (cx: number, cy: number, z: number, r: number, sense: boolean) => {
    const cPt = nextId();
    const cAx = nextId();
    const circ = nextId();
    const vPt = nextId();
    const vert = nextId();
    const edgeCurve = nextId();
    const oriEdge = nextId();
    const loop = nextId();
    lines.push(
      `${cPt}=CARTESIAN_POINT('',(${cx.toFixed(4)},${cy.toFixed(4)},${z.toFixed(4)}));`,
      `${cAx}=AXIS2_PLACEMENT_3D('',${cPt},${zDirId},${xDirId});`,
      `${circ}=CIRCLE('',${cAx},${r.toFixed(4)});`,
      `${vPt}=CARTESIAN_POINT('',(${(cx + r).toFixed(4)},${cy.toFixed(4)},${z.toFixed(4)}));`,
      `${vert}=VERTEX_POINT('',${vPt});`,
      `${edgeCurve}=EDGE_CURVE('',${vert},${vert},${circ},.T.);`,
      `${oriEdge}=ORIENTED_EDGE('',*,*,${edgeCurve},${sense ? '.T.' : '.F.'});`,
      `${loop}=EDGE_LOOP('',(${oriEdge}));`
    );
    return { loop, vert, edgeCurve, cAx };
  };

  const outerBot = makeCircleLoop(0, 0, 0, outerRadius, false);
  const outerTop = makeCircleLoop(0, 0, thickness, outerRadius, true);

  const seamLinePt = nextId();
  const seamVec = nextId();
  const seamLine = nextId();
  const seamEdge = nextId();
  const seamPos = nextId();
  const seamNeg = nextId();
  const outerTopOpp = nextId();
  const outerBotOpp = nextId();
  lines.push(
    `${seamLinePt}=CARTESIAN_POINT('',(${outerRadius.toFixed(4)},0.,0.));`,
    `${seamVec}=VECTOR('',${zDirId},1.);`,
    `${seamLine}=LINE('',${seamLinePt},${seamVec});`,
    `${seamEdge}=EDGE_CURVE('',${outerBot.vert},${outerTop.vert},${seamLine},.T.);`,
    `${seamPos}=ORIENTED_EDGE('',*,*,${seamEdge},.T.);`,
    `${seamNeg}=ORIENTED_EDGE('',*,*,${seamEdge},.F.);`,
    `${outerTopOpp}=ORIENTED_EDGE('',*,*,${outerTop.edgeCurve},.F.);`,
    `${outerBotOpp}=ORIENTED_EDGE('',*,*,${outerBot.edgeCurve},.T.);`
  );
  const outerCylLoop = nextId();
  lines.push(`${outerCylLoop}=EDGE_LOOP('',(${outerBotOpp},${seamPos},${outerTopOpp},${seamNeg}));`);

  const botBounds: string[] = [];
  const topBounds: string[] = [];
  const faces: string[] = [];

  const outerBotBnd = nextId();
  const outerTopBnd = nextId();
  const outerCylBnd = nextId();
  const outerCylFace = nextId();
  lines.push(
    `${outerBotBnd}=FACE_OUTER_BOUND('',${outerBot.loop},.T.);`,
    `${outerTopBnd}=FACE_OUTER_BOUND('',${outerTop.loop},.T.);`,
    `${outerCylBnd}=FACE_OUTER_BOUND('',${outerCylLoop},.T.);`,
    `${outerCylFace}=ADVANCED_FACE('',(${outerCylBnd}),${outerCylSurf},.T.);`
  );
  botBounds.push(outerBotBnd);
  topBounds.push(outerTopBnd);
  faces.push(outerCylFace);

  // Add N bolt holes around PCD radius (plus central bore)
  const holeSpecs: Array<{ cx: number; cy: number; r: number }> = [
    { cx: 0, cy: 0, r: Math.max(8, pcdRadius * 0.4) },
  ];
  for (let i = 0; i < holeCount; i++) {
    const a = (i * 2 * Math.PI) / holeCount;
    holeSpecs.push({
      cx: pcdRadius * Math.cos(a),
      cy: pcdRadius * Math.sin(a),
      r: holeRadius,
    });
  }

  for (const h of holeSpecs) {
    const hb = makeCircleLoop(h.cx, h.cy, 0, h.r, true);
    const ht = makeCircleLoop(h.cx, h.cy, thickness, h.r, false);
    const cylS = nextId();
    const slPt = nextId();
    const slLine = nextId();
    const slEdge = nextId();
    const slPos = nextId();
    const slNeg = nextId();
    const hbOpp = nextId();
    const htOpp = nextId();
    const cylLoop = nextId();
    const cylBnd = nextId();
    const cylFace = nextId();
    const botBnd = nextId();
    const topBnd = nextId();

    lines.push(
      `${cylS}=CYLINDRICAL_SURFACE('',${hb.cAx},${h.r.toFixed(4)});`,
      `${slPt}=CARTESIAN_POINT('',(${(h.cx + h.r).toFixed(4)},${h.cy.toFixed(4)},0.));`,
      `${slLine}=LINE('',${slPt},${seamVec});`,
      `${slEdge}=EDGE_CURVE('',${hb.vert},${ht.vert},${slLine},.T.);`,
      `${slPos}=ORIENTED_EDGE('',*,*,${slEdge},.T.);`,
      `${slNeg}=ORIENTED_EDGE('',*,*,${slEdge},.F.);`,
      `${hbOpp}=ORIENTED_EDGE('',*,*,${hb.edgeCurve},.F.);`,
      `${htOpp}=ORIENTED_EDGE('',*,*,${ht.edgeCurve},.T.);`,
      `${cylLoop}=EDGE_LOOP('',(${hbOpp},${slPos},${htOpp},${slNeg}));`,
      `${cylBnd}=FACE_OUTER_BOUND('',${cylLoop},.T.);`,
      `${cylFace}=ADVANCED_FACE('',(${cylBnd}),${cylS},.F.);`,
      `${botBnd}=FACE_BOUND('',${hb.loop},.T.);`,
      `${topBnd}=FACE_BOUND('',${ht.loop},.T.);`
    );
    faces.push(cylFace);
    botBounds.push(botBnd);
    topBounds.push(topBnd);
  }

  const botFace = nextId();
  const topFace = nextId();
  lines.push(
    `${botFace}=ADVANCED_FACE('',(${botBounds.join(',')}),${botPlane},.F.);`,
    `${topFace}=ADVANCED_FACE('',(${topBounds.join(',')}),${topPlane},.T.);`
  );
  faces.push(botFace, topFace);

  const shell = nextId();
  const solid = nextId();
  const brepRep = nextId();
  const shapeRep = nextId();
  lines.push(
    `${shell}=CLOSED_SHELL('',(${faces.join(',')}));`,
    `${solid}=MANIFOLD_SOLID_BREP('Flange_${holeCount}',${shell});`,
    `${brepRep}=ADVANCED_BREP_SHAPE_REPRESENTATION('',(${axisId},${solid}),${repCtxId});`,
    `${shapeRep}=SHAPE_DEFINITION_REPRESENTATION(#8,${brepRep});`,
    'ENDSEC;',
    'END-ISO-10303-21;'
  );

  return Buffer.from(lines.join('\n'), 'utf8');
}

function getHoleCountFromKind(kind?: BenchmarkDefinition['syntheticKind']): number {
  if (kind === 'flange_4') return 4;
  if (kind === 'flange_6') return 6;
  return 8;
}

function buildSyntheticBenchmarkStep(item: BenchmarkDefinition): Uint8Array {
  const p = item.syntheticParams;
  switch (item.syntheticKind) {
    case 'through_hole':
    case 'blind_hole':
    case 'cube':
    case 'fillet_block':
    case 'rect_pattern_4':
      return buildSyntheticBlockWithHolesStep(
        p?.width ?? 80,
        p?.depth ?? 60,
        p?.height ?? 16,
        p?.holes ?? [{ cx: 0, cy: 0, r: 9 }]
      );
    case 'stepped_shaft_3':
      return buildSyntheticSteppedShaft3Step(p?.steps);
    case 'cylinder':
      return buildSyntheticFlangeStep(
        p?.holeCount ?? 0,
        p?.outerRadius ?? 25,
        p?.pcdRadius ?? 12,
        p?.holeRadius ?? 4,
        p?.thickness ?? 30
      );
    case 'flange_4':
    case 'flange_6':
    case 'flange_8':
    default: {
      const holes = p?.holeCount ?? getHoleCountFromKind(item.syntheticKind);
      return buildSyntheticFlangeStep(
        holes,
        p?.outerRadius ?? 50,
        p?.pcdRadius ?? 35,
        p?.holeRadius ?? 5,
        p?.thickness ?? 14
      );
    }
  }
}

export async function runIndustrialBenchmarkSuite(options: {
  datasetDir?: string;
  categories?: BenchmarkCategory[];
  backend?: BackendKind;
  limit?: number;
} = {}): Promise<BenchmarkSuiteReport> {
  const datasetDir = options.datasetDir ?? path.resolve(process.cwd(), 'validation/dataset');
  const session = new ModelSession();

  let catalog = INDUSTRIAL_BENCHMARK_CATALOG;
  if (options.categories && options.categories.length > 0) {
    const allowed = new Set(options.categories);
    catalog = catalog.filter((c) => allowed.has(c.category));
  }
  if (options.limit && options.limit > 0) {
    catalog = catalog.slice(0, options.limit);
  }

  const cases: BenchmarkCaseResult[] = [];

  for (const item of catalog) {
    const t0 = performance.now();
    try {
      let bytes: Uint8Array;
      let filename: string;
      if (item.source === 'dataset' && item.datasetFile) {
        let resolvedFile = item.datasetFile;
        const filePath = path.join(datasetDir, resolvedFile);
        try {
          bytes = new Uint8Array(await fs.readFile(filePath));
        } catch (readErr: any) {
          if (readErr?.code === 'ENOENT') {
            const entries = await fs.readdir(datasetDir);
            const targetLower = resolvedFile.toLowerCase();
            const match = entries.find((e) => e.toLowerCase() === targetLower);
            if (!match) throw readErr;
            resolvedFile = match;
            bytes = new Uint8Array(await fs.readFile(path.join(datasetDir, resolvedFile)));
          } else {
            throw readErr;
          }
        }
        filename = resolvedFile;
      } else {
        bytes = buildSyntheticBenchmarkStep(item);
        filename = `${item.id}.step`;
      }

      const projected = await executeCadJob(
        {
          api_version: 'v2',
          operation: 'project',
          backend: options.backend ?? 'OCCT',
          line_policy: 'intelligent',
          cad: {
            format: 'STEP',
            filename,
            data_base64: Buffer.from(bytes).toString('base64'),
          },
          outputs: { mesh: false, box_animation: false, sheet: false },
        },
        process.cwd(),
        () => {},
        session
      );

      const views: WireView[] = projected.views ?? [];
      const fc =
        projected.feature_consistency ??
        validateFeatureConsistency(views[0]?.features ?? [], views[0]?.axial_groups ?? [], views);
      const q = projected.quality_scores ?? computeOverallQualityScore(views, fc);
      const viewScores: Record<string, number> = {};
      for (const vs of q.views) viewScores[vs.view] = vs.score;

      const secOk = projected.cross_view_check ? projected.cross_view_check.passed : true;
      const passed = q.overall >= 80 && views.length >= 4 && views.every((v) => v.curves.length > 0);

      cases.push({
        id: item.id,
        name: item.name,
        category: item.category,
        source: item.source,
        ...(item.datasetFile ? { datasetFile: item.datasetFile } : {}),
        passed,
        overallScore: q.overall,
        viewScores,
        featureConsistencyOk: fc.consistent,
        sectionTopologyOk: secOk,
        durationMs: Math.round(performance.now() - t0),
        notes: `${views.length} viste, ${fc.warnings.length} avvisi coerenza (${projected.effective_backend ?? 'OCCT'})`,
      });
    } catch (err: any) {
      cases.push({
        id: item.id,
        name: item.name,
        category: item.category,
        source: item.source,
        ...(item.datasetFile ? { datasetFile: item.datasetFile } : {}),
        passed: false,
        overallScore: 0,
        viewScores: {},
        featureConsistencyOk: false,
        sectionTopologyOk: false,
        durationMs: Math.round(performance.now() - t0),
        notes: err?.message ?? String(err),
      });
    }
  }

  const categories: BenchmarkSuiteReport['categories'] = {
    CAT1_BASE: { total: 0, passed: 0, avgScore: 0 },
    CAT2_TANGENCIES: { total: 0, passed: 0, avgScore: 0 },
    CAT3_FLANGES: { total: 0, passed: 0, avgScore: 0 },
    CAT4_INDUSTRIAL: { total: 0, passed: 0, avgScore: 0 },
  };
  for (const c of cases) {
    const cat = categories[c.category];
    cat.total++;
    if (c.passed) cat.passed++;
    cat.avgScore += c.overallScore;
  }
  for (const k of Object.keys(categories) as BenchmarkCategory[]) {
    if (categories[k].total > 0) {
      categories[k].avgScore = Number((categories[k].avgScore / categories[k].total).toFixed(1));
    }
  }

  const passedCases = cases.filter((c) => c.passed).length;
  const averageScore =
    cases.length > 0 ? Number((cases.reduce((s, c) => s + c.overallScore, 0) / cases.length).toFixed(1)) : 0;

  return {
    executedAt: new Date().toISOString(),
    totalCases: cases.length,
    passedCases,
    averageScore,
    categories,
    cases,
  };
}
