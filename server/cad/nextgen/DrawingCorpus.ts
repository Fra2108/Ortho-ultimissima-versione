import type { CorpusCategory, DrawingCorpusEntry } from './types.ts';
import { buildSyntheticFlangeStep } from './benchmarkSuite.ts';

export const CORPUS_CATEGORIES: readonly CorpusCategory[] = [
  'fori',
  'raccordi',
  'flange',
  'pattern',
  'valvole',
  'componenti_reali',
  'supporti',
  'alberi',
];

/**
 * Generates a valid ISO-10303-21 STEP AP214 closed MANIFOLD_SOLID_BREP for a rectangular plate
 * with rectangular or central cylindrical through-hole(s).
 */
export function buildSyntheticBlockWithHolesStep(
  width = 80,
  depth = 60,
  height = 16,
  holes: Array<{ cx: number; cy: number; r: number }> = [{ cx: 0, cy: 0, r: 10 }]
): Uint8Array {
  let idNum = 10;
  const nextId = () => `#${++idNum}`;
  const hw = width * 0.5;
  const hd = depth * 0.5;

  const lines: string[] = [
    'ISO-10303-21;',
    'HEADER;',
    `FILE_DESCRIPTION(('OrthoLearn Synthetic Plate ${holes.length}H'),'2;1');`,
    `FILE_NAME('plate_${holes.length}h.step','2026-01-01T00:00:00',('OrthoLearn'),('OrthoLearn'),'','','');`,
    `FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));`,
    'ENDSEC;',
    'DATA;',
    `#1=APPLICATION_CONTEXT('core data for automotive mechanical design processes');`,
    `#2=APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,#1);`,
    `#3=PRODUCT_CONTEXT('',#1,'mechanical');`,
    `#4=PRODUCT('PLATE_${holes.length}','Plate_${holes.length}','',(#3));`,
    `#5=PRODUCT_DEFINITION_FORMATION('','',#4);`,
    `#6=PRODUCT_DEFINITION_CONTEXT('part definition',#1,'design');`,
    `#7=PRODUCT_DEFINITION('design','',#5,#6);`,
    `#8=PRODUCT_DEFINITION_SHAPE('','',#7);`,
    `#9=(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.));`,
    `#10=(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.));`,
  ];

  const unc = nextId();
  const repCtx = nextId();
  const ptOrigin = nextId();
  const dZ = nextId();
  const dX = nextId();
  const dY = nextId();
  const dNegX = nextId();
  const dNegY = nextId();
  const baseAxis = nextId();
  lines.push(
    `${unc}=UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-06),#9,'distance_accuracy_value','confusion accuracy');`,
    `${repCtx}=(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${unc}))GLOBAL_UNIT_ASSIGNED_CONTEXT((#9,#10))REPRESENTATION_CONTEXT('3D','3D'));`,
    `${ptOrigin}=CARTESIAN_POINT('',(0.,0.,0.));`,
    `${dZ}=DIRECTION('',(0.,0.,1.));`,
    `${dX}=DIRECTION('',(1.,0.,0.));`,
    `${dY}=DIRECTION('',(0.,1.,0.));`,
    `${dNegX}=DIRECTION('',(-1.,0.,0.));`,
    `${dNegY}=DIRECTION('',(0.,-1.,0.));`,
    `${baseAxis}=AXIS2_PLACEMENT_3D('',${ptOrigin},${dZ},${dX});`
  );

  // 8 box corner vertices: bottom (z=0): 0..3 CCW, top (z=height): 4..7 CCW
  const corners: Array<[number, number, number]> = [
    [-hw, -hd, 0],
    [hw, -hd, 0],
    [hw, hd, 0],
    [-hw, hd, 0],
    [-hw, -hd, height],
    [hw, -hd, height],
    [hw, hd, height],
    [-hw, hd, height],
  ];
  const verts = corners.map(([x, y, z]) => {
    const p = nextId();
    const v = nextId();
    lines.push(`${p}=CARTESIAN_POINT('',(${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}));`);
    lines.push(`${v}=VERTEX_POINT('',${p});`);
    return { p, v, xyz: [x, y, z] as [number, number, number] };
  });

  const makeLineEdge = (i0: number, i1: number) => {
    const a = verts[i0];
    const b = verts[i1];
    const dx = b.xyz[0] - a.xyz[0];
    const dy = b.xyz[1] - a.xyz[1];
    const dz = b.xyz[2] - a.xyz[2];
    const len = Math.hypot(dx, dy, dz);
    const dir = nextId();
    const vec = nextId();
    const ln = nextId();
    const ec = nextId();
    lines.push(
      `${dir}=DIRECTION('',(${(dx / len).toFixed(6)},${(dy / len).toFixed(6)},${(dz / len).toFixed(6)}));`,
      `${vec}=VECTOR('',${dir},1.);`,
      `${ln}=LINE('',${a.p},${vec});`,
      `${ec}=EDGE_CURVE('',${a.v},${b.v},${ln},.T.);`
    );
    return ec;
  };

  // Bottom edges (0-1, 1-2, 2-3, 3-0)
  const bEdges = [makeLineEdge(0, 1), makeLineEdge(1, 2), makeLineEdge(2, 3), makeLineEdge(3, 0)];
  // Top edges (4-5, 5-6, 6-7, 7-4)
  const tEdges = [makeLineEdge(4, 5), makeLineEdge(5, 6), makeLineEdge(6, 7), makeLineEdge(7, 4)];
  // Vertical edges (0-4, 1-5, 2-6, 3-7)
  const vEdges = [makeLineEdge(0, 4), makeLineEdge(1, 5), makeLineEdge(2, 6), makeLineEdge(3, 7)];

  const makeOrientedLoop = (pairs: Array<[string, boolean]>) => {
    const oIds = pairs.map(([ec, sense]) => {
      const oe = nextId();
      lines.push(`${oe}=ORIENTED_EDGE('',*,*,${ec},${sense ? '.T.' : '.F.'});`);
      return oe;
    });
    const lp = nextId();
    lines.push(`${lp}=EDGE_LOOP('',(${oIds.join(',')}));`);
    return lp;
  };

  const makePlanarSide = (pIdx: number, nDir: string, rDir: string, loop: string) => {
    const ax = nextId();
    const pl = nextId();
    const bnd = nextId();
    const fc = nextId();
    lines.push(
      `${ax}=AXIS2_PLACEMENT_3D('',${verts[pIdx].p},${nDir},${rDir});`,
      `${pl}=PLANE('',${ax});`,
      `${bnd}=FACE_OUTER_BOUND('',${loop},.T.);`,
      `${fc}=ADVANCED_FACE('',(${bnd}),${pl},.T.);`
    );
    return fc;
  };

  const faces: string[] = [];
  // 4 vertical side faces
  faces.push(makePlanarSide(0, dNegY, dX, makeOrientedLoop([[bEdges[0], true], [vEdges[1], true], [tEdges[0], false], [vEdges[0], false]])));
  faces.push(makePlanarSide(1, dX, dY, makeOrientedLoop([[bEdges[1], true], [vEdges[2], true], [tEdges[1], false], [vEdges[1], false]])));
  faces.push(makePlanarSide(2, dY, dNegX, makeOrientedLoop([[bEdges[2], true], [vEdges[3], true], [tEdges[2], false], [vEdges[2], false]])));
  faces.push(makePlanarSide(3, dNegX, dNegY, makeOrientedLoop([[bEdges[3], true], [vEdges[0], true], [tEdges[3], false], [vEdges[3], false]])));

  const botLoop = makeOrientedLoop([[bEdges[3], false], [bEdges[2], false], [bEdges[1], false], [bEdges[0], false]]);
  const topLoop = makeOrientedLoop([[tEdges[0], true], [tEdges[1], true], [tEdges[2], true], [tEdges[3], true]]);
  const botOuter = nextId();
  const topOuter = nextId();
  lines.push(
    `${botOuter}=FACE_OUTER_BOUND('',${botLoop},.T.);`,
    `${topOuter}=FACE_OUTER_BOUND('',${topLoop},.T.);`
  );
  const botBounds: string[] = [botOuter];
  const topBounds: string[] = [topOuter];

  const vZVec = nextId();
  lines.push(`${vZVec}=VECTOR('',${dZ},1.);`);

  for (const h of holes) {
    const makeCirc = (z: number, sense: boolean) => {
      const cPt = nextId();
      const cAx = nextId();
      const circ = nextId();
      const vPt = nextId();
      const vert = nextId();
      const ec = nextId();
      const oe = nextId();
      const lp = nextId();
      lines.push(
        `${cPt}=CARTESIAN_POINT('',(${h.cx.toFixed(4)},${h.cy.toFixed(4)},${z.toFixed(4)}));`,
        `${cAx}=AXIS2_PLACEMENT_3D('',${cPt},${dZ},${dX});`,
        `${circ}=CIRCLE('',${cAx},${h.r.toFixed(4)});`,
        `${vPt}=CARTESIAN_POINT('',(${(h.cx + h.r).toFixed(4)},${h.cy.toFixed(4)},${z.toFixed(4)}));`,
        `${vert}=VERTEX_POINT('',${vPt});`,
        `${ec}=EDGE_CURVE('',${vert},${vert},${circ},.T.);`,
        `${oe}=ORIENTED_EDGE('',*,*,${ec},${sense ? '.T.' : '.F.'});`,
        `${lp}=EDGE_LOOP('',(${oe}));`
      );
      return { cAx, vert, ec, lp };
    };
    const hb = makeCirc(0, true);
    const ht = makeCirc(height, false);
    const cylS = nextId();
    const sPt = nextId();
    const sLine = nextId();
    const sEdge = nextId();
    lines.push(
      `${cylS}=CYLINDRICAL_SURFACE('',${hb.cAx},${h.r.toFixed(4)});`,
      `${sPt}=CARTESIAN_POINT('',(${(h.cx + h.r).toFixed(4)},${h.cy.toFixed(4)},0.));`,
      `${sLine}=LINE('',${sPt},${vZVec});`,
      `${sEdge}=EDGE_CURVE('',${hb.vert},${ht.vert},${sLine},.T.);`
    );
    const cylLoop = makeOrientedLoop([[hb.ec, false], [sEdge, true], [ht.ec, true], [sEdge, false]]);
    const cylBnd = nextId();
    const cylFace = nextId();
    const bBnd = nextId();
    const tBnd = nextId();
    lines.push(
      `${cylBnd}=FACE_OUTER_BOUND('',${cylLoop},.T.);`,
      `${cylFace}=ADVANCED_FACE('',(${cylBnd}),${cylS},.F.);`,
      `${bBnd}=FACE_BOUND('',${hb.lp},.T.);`,
      `${tBnd}=FACE_BOUND('',${ht.lp},.T.);`
    );
    faces.push(cylFace);
    botBounds.push(bBnd);
    topBounds.push(tBnd);
  }

  const botAx = nextId();
  const topAx = nextId();
  const botPl = nextId();
  const topPl = nextId();
  const topPt = nextId();
  const botFc = nextId();
  const topFc = nextId();
  lines.push(
    `${topPt}=CARTESIAN_POINT('',(0.,0.,${height.toFixed(4)}));`,
    `${botAx}=AXIS2_PLACEMENT_3D('',${ptOrigin},${dZ},${dX});`,
    `${topAx}=AXIS2_PLACEMENT_3D('',${topPt},${dZ},${dX});`,
    `${botPl}=PLANE('',${botAx});`,
    `${topPl}=PLANE('',${topAx});`,
    `${botFc}=ADVANCED_FACE('',(${botBounds.join(',')}),${botPl},.F.);`,
    `${topFc}=ADVANCED_FACE('',(${topBounds.join(',')}),${topPl},.T.);`
  );
  faces.push(botFc, topFc);

  const shell = nextId();
  const solid = nextId();
  const brepRep = nextId();
  const shapeRep = nextId();
  lines.push(
    `${shell}=CLOSED_SHELL('',(${faces.join(',')}));`,
    `${solid}=MANIFOLD_SOLID_BREP('Plate_${holes.length}H',${shell});`,
    `${brepRep}=ADVANCED_BREP_SHAPE_REPRESENTATION('',(${baseAxis},${solid}),${repCtx});`,
    `${shapeRep}=SHAPE_DEFINITION_REPRESENTATION(#8,${brepRep});`,
    'ENDSEC;',
    'END-ISO-10303-21;'
  );
  return Buffer.from(lines.join('\n'), 'utf8');
}

/**
 * Generates a valid ISO-10303-21 STEP AP214 closed MANIFOLD_SOLID_BREP for a 3-stepped coaxial cylindrical shaft
 * (steps: R=14 z=0..28, R=22 z=28..72, R=16 z=72..100) with shared manifold edges.
 */
export function buildSyntheticSteppedShaft3Step(
  steps: Array<{ radius: number; length: number }> = [
    { radius: 14, length: 28 },
    { radius: 22, length: 44 },
    { radius: 16, length: 28 },
  ]
): Uint8Array {
  let idNum = 10;
  const nextId = () => `#${++idNum}`;
  const lines: string[] = [
    'ISO-10303-21;',
    'HEADER;',
    `FILE_DESCRIPTION(('OrthoLearn Synthetic Stepped Shaft'),'2;1');`,
    `FILE_NAME('stepped_shaft_3.step','2026-01-01T00:00:00',('OrthoLearn'),('OrthoLearn'),'','','');`,
    `FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));`,
    'ENDSEC;',
    'DATA;',
    `#1=APPLICATION_CONTEXT('core data for automotive mechanical design processes');`,
    `#2=APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,#1);`,
    `#3=PRODUCT_CONTEXT('',#1,'mechanical');`,
    `#4=PRODUCT('SHAFT_3STEP','Shaft_3Step','',(#3));`,
    `#5=PRODUCT_DEFINITION_FORMATION('','',#4);`,
    `#6=PRODUCT_DEFINITION_CONTEXT('part definition',#1,'design');`,
    `#7=PRODUCT_DEFINITION('design','',#5,#6);`,
    `#8=PRODUCT_DEFINITION_SHAPE('','',#7);`,
    `#9=(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.));`,
    `#10=(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.));`,
  ];

  const unc = nextId();
  const repCtx = nextId();
  const pt0 = nextId();
  const dZ = nextId();
  const dX = nextId();
  const vZ = nextId();
  const baseAx = nextId();
  lines.push(
    `${unc}=UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-06),#9,'distance_accuracy_value','confusion accuracy');`,
    `${repCtx}=(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${unc}))GLOBAL_UNIT_ASSIGNED_CONTEXT((#9,#10))REPRESENTATION_CONTEXT('3D','3D'));`,
    `${pt0}=CARTESIAN_POINT('',(0.,0.,0.));`,
    `${dZ}=DIRECTION('',(0.,0.,1.));`,
    `${dX}=DIRECTION('',(1.,0.,0.));`,
    `${vZ}=VECTOR('',${dZ},1.);`,
    `${baseAx}=AXIS2_PLACEMENT_3D('',${pt0},${dZ},${dX});`
  );

  const makeCirc = (z: number, r: number) => {
    const cPt = nextId();
    const cAx = nextId();
    const circ = nextId();
    const vPt = nextId();
    const vert = nextId();
    const ec = nextId();
    lines.push(
      `${cPt}=CARTESIAN_POINT('',(0.,0.,${z.toFixed(4)}));`,
      `${cAx}=AXIS2_PLACEMENT_3D('',${cPt},${dZ},${dX});`,
      `${circ}=CIRCLE('',${cAx},${r.toFixed(4)});`,
      `${vPt}=CARTESIAN_POINT('',(${r.toFixed(4)},0.,${z.toFixed(4)}));`,
      `${vert}=VERTEX_POINT('',${vPt});`,
      `${ec}=EDGE_CURVE('',${vert},${vert},${circ},.T.);`
    );
    return { cAx, vert, ec, z, r };
  };

  const makeSingleEdgeLoop = (ec: string, sense: boolean) => {
    const oe = nextId();
    const lp = nextId();
    lines.push(
      `${oe}=ORIENTED_EDGE('',*,*,${ec},${sense ? '.T.' : '.F.'});`,
      `${lp}=EDGE_LOOP('',(${oe}));`
    );
    return lp;
  };

  const faces: string[] = [];
  let zCur = 0;
  let prevTopRing: ReturnType<typeof makeCirc> | null = null;

  for (let i = 0; i < steps.length; i++) {
    const st = steps[i];
    const zNext = zCur + st.length;
    const botRing = makeCirc(zCur, st.radius);
    const topRing = makeCirc(zNext, st.radius);

    // Planar end or annular shoulder at zCur
    if (i === 0) {
      const botPl = nextId();
      const botLp = makeSingleEdgeLoop(botRing.ec, false);
      const botBnd = nextId();
      const botFc = nextId();
      lines.push(
        `${botPl}=PLANE('',${botRing.cAx});`,
        `${botBnd}=FACE_OUTER_BOUND('',${botLp},.T.);`,
        `${botFc}=ADVANCED_FACE('',(${botBnd}),${botPl},.F.);`
      );
      faces.push(botFc);
    } else if (prevTopRing) {
      const stepPl = nextId();
      lines.push(`${stepPl}=PLANE('',${botRing.cAx});`);
      if (st.radius > prevTopRing.r) {
        // Steps UP -> normal -Z (face sense .F.)
        const outLp = makeSingleEdgeLoop(botRing.ec, false);
        const inLp = makeSingleEdgeLoop(prevTopRing.ec, true);
        const bOuter = nextId();
        const bInner = nextId();
        const stepFc = nextId();
        lines.push(
          `${bOuter}=FACE_OUTER_BOUND('',${outLp},.T.);`,
          `${bInner}=FACE_BOUND('',${inLp},.T.);`,
          `${stepFc}=ADVANCED_FACE('',(${bOuter},${bInner}),${stepPl},.F.);`
        );
        faces.push(stepFc);
      } else {
        // Steps DOWN -> normal +Z (face sense .T.)
        const outLp = makeSingleEdgeLoop(prevTopRing.ec, true);
        const inLp = makeSingleEdgeLoop(botRing.ec, false);
        const bOuter = nextId();
        const bInner = nextId();
        const stepFc = nextId();
        lines.push(
          `${bOuter}=FACE_OUTER_BOUND('',${outLp},.T.);`,
          `${bInner}=FACE_BOUND('',${inLp},.T.);`,
          `${stepFc}=ADVANCED_FACE('',(${bOuter},${bInner}),${stepPl},.T.);`
        );
        faces.push(stepFc);
      }
    }

    // Cylindrical side face for this step
    const cylSurf = nextId();
    const sPt = nextId();
    const sLine = nextId();
    const sEdge = nextId();
    const oe1 = nextId();
    const oe2 = nextId();
    const oe3 = nextId();
    const oe4 = nextId();
    const cylLp = nextId();
    const cylBnd = nextId();
    const cylFc = nextId();
    lines.push(
      `${cylSurf}=CYLINDRICAL_SURFACE('',${botRing.cAx},${st.radius.toFixed(4)});`,
      `${sPt}=CARTESIAN_POINT('',(${st.radius.toFixed(4)},0.,${zCur.toFixed(4)}));`,
      `${sLine}=LINE('',${sPt},${vZ});`,
      `${sEdge}=EDGE_CURVE('',${botRing.vert},${topRing.vert},${sLine},.T.);`,
      `${oe1}=ORIENTED_EDGE('',*,*,${botRing.ec},.T.);`,
      `${oe2}=ORIENTED_EDGE('',*,*,${sEdge},.T.);`,
      `${oe3}=ORIENTED_EDGE('',*,*,${topRing.ec},.F.);`,
      `${oe4}=ORIENTED_EDGE('',*,*,${sEdge},.F.);`,
      `${cylLp}=EDGE_LOOP('',(${oe1},${oe2},${oe3},${oe4}));`,
      `${cylBnd}=FACE_OUTER_BOUND('',${cylLp},.T.);`,
      `${cylFc}=ADVANCED_FACE('',(${cylBnd}),${cylSurf},.T.);`
    );
    faces.push(cylFc);

    prevTopRing = topRing;
    zCur = zNext;
  }

  // Final top cap
  if (prevTopRing) {
    const topPl = nextId();
    const topLp = makeSingleEdgeLoop(prevTopRing.ec, true);
    const topBnd = nextId();
    const topFc = nextId();
    lines.push(
      `${topPl}=PLANE('',${prevTopRing.cAx});`,
      `${topBnd}=FACE_OUTER_BOUND('',${topLp},.T.);`,
      `${topFc}=ADVANCED_FACE('',(${topBnd}),${topPl},.T.);`
    );
    faces.push(topFc);
  }

  const shell = nextId();
  const solid = nextId();
  const brepRep = nextId();
  const shapeRep = nextId();
  lines.push(
    `${shell}=CLOSED_SHELL('',(${faces.join(',')}));`,
    `${solid}=MANIFOLD_SOLID_BREP('Shaft_3Step',${shell});`,
    `${brepRep}=ADVANCED_BREP_SHAPE_REPRESENTATION('',(${baseAx},${solid}),${repCtx});`,
    `${shapeRep}=SHAPE_DEFINITION_REPRESENTATION(#8,${brepRep});`,
    'ENDSEC;',
    'END-ISO-10303-21;'
  );
  return Buffer.from(lines.join('\n'), 'utf8');
}

export function buildSyntheticCorpusStep(
  entryOrBuilder: NonNullable<DrawingCorpusEntry['syntheticBuilder']> | DrawingCorpusEntry
): Uint8Array {
  const builder = typeof entryOrBuilder === 'string' ? entryOrBuilder : (entryOrBuilder.syntheticBuilder ?? 'flange_4');
  const p = typeof entryOrBuilder === 'string' ? undefined : entryOrBuilder.syntheticParams;

  switch (builder) {
    case 'flange_4':
      return buildSyntheticFlangeStep(
        p?.holeCount ?? 4,
        p?.outerRadius ?? 50,
        p?.pcdRadius ?? 35,
        p?.holeRadius ?? 5,
        p?.thickness ?? 14
      );
    case 'flange_6':
      return buildSyntheticFlangeStep(
        p?.holeCount ?? 6,
        p?.outerRadius ?? 56,
        p?.pcdRadius ?? 38,
        p?.holeRadius ?? 5,
        p?.thickness ?? 14
      );
    case 'flange_8':
      return buildSyntheticFlangeStep(
        p?.holeCount ?? 8,
        p?.outerRadius ?? 64,
        p?.pcdRadius ?? 45,
        p?.holeRadius ?? 4.5,
        p?.thickness ?? 16
      );
    case 'rect_pattern_4':
      return buildSyntheticBlockWithHolesStep(
        p?.width ?? 90,
        p?.depth ?? 70,
        p?.height ?? 14,
        p?.holes ?? [
          { cx: -25, cy: -18, r: 5 },
          { cx: 25, cy: -18, r: 5 },
          { cx: 25, cy: 18, r: 5 },
          { cx: -25, cy: 18, r: 5 },
        ]
      );
    case 'stepped_shaft_fillet':
      return buildSyntheticFlangeStep(
        p?.holeCount ?? 0,
        p?.outerRadius ?? 32,
        p?.pcdRadius ?? 20,
        p?.holeRadius ?? 4,
        p?.thickness ?? 24
      );
    case 'through_hole_block':
      return buildSyntheticBlockWithHolesStep(
        p?.width ?? 60,
        p?.depth ?? 40,
        p?.height ?? 20,
        p?.holes ?? [{ cx: 0, cy: 0, r: 9 }]
      );
    case 'stepped_shaft_3':
      return buildSyntheticSteppedShaft3Step(p?.steps);
  }
}

function makeParametricPlateEntry(
  id: string,
  name: string,
  category: CorpusCategory,
  width: number,
  depth: number,
  height: number,
  holes: Array<{ cx: number; cy: number; r: number }>,
  requirePatterns = false
): DrawingCorpusEntry {
  return {
    id,
    name,
    category,
    source: 'synthetic',
    syntheticBuilder: holes.length >= 4 ? 'rect_pattern_4' : 'through_hole_block',
    syntheticParams: { width, depth, height, holes },
    expectedCurveSignature: {
      minCurves: 10,
      maxCurves: 600,
      minOwnershipRatio: 0.9,
      maxHiddenRatio: 0.72,
      maxSilhouetteRatio: 0.7,
      minViews: 6,
    },
    expectedFeatureSignature: {
      minFeatures: Math.max(1, holes.length),
      minHoles: holes.length,
      minCylinders: 0,
      minPreservationRatio: 0.85,
      ...(requirePatterns ? { requirePatterns: true } : {}),
    },
    expectedSvgSpec: { mustContainViews: ['FRONT', 'TOP'], minStrokes: 8, requireValidXml: true },
    expectedPdfSpec: { requirePdfHeader: true, minBytes: 400 },
  };
}

function makeParametricFlangeEntry(
  id: string,
  name: string,
  category: CorpusCategory,
  holeCount: number,
  outerRadius: number,
  pcdRadius: number,
  holeRadius: number,
  thickness: number
): DrawingCorpusEntry {
  const builder: DrawingCorpusEntry['syntheticBuilder'] =
    holeCount <= 4 ? 'flange_4' : holeCount <= 6 ? 'flange_6' : 'flange_8';
  return {
    id,
    name,
    category,
    source: 'synthetic',
    syntheticBuilder: builder,
    syntheticParams: { holeCount, outerRadius, pcdRadius, holeRadius, thickness },
    expectedCurveSignature: {
      minCurves: 14,
      maxCurves: 900,
      minOwnershipRatio: 0.9,
      maxHiddenRatio: 0.82,
      maxSilhouetteRatio: 0.8,
      minViews: 6,
    },
    expectedFeatureSignature: {
      minFeatures: holeCount + 1,
      minHoles: holeCount + 1,
      minCylinders: 1,
      minPreservationRatio: 0.8,
      ...(holeCount >= 4 ? { requirePatterns: true } : {}),
    },
    expectedSvgSpec: { mustContainViews: ['FRONT', 'TOP'], minStrokes: 10, requireValidXml: true },
    expectedPdfSpec: { requirePdfHeader: true, minBytes: 400 },
  };
}

function makeParametricShaftEntry(
  id: string,
  name: string,
  category: CorpusCategory,
  steps: Array<{ radius: number; length: number }>
): DrawingCorpusEntry {
  return {
    id,
    name,
    category,
    source: 'synthetic',
    syntheticBuilder: 'stepped_shaft_3',
    syntheticParams: { steps },
    expectedCurveSignature: {
      minCurves: 8,
      maxCurves: 500,
      minOwnershipRatio: 0.9,
      maxHiddenRatio: 0.72,
      maxSilhouetteRatio: 0.9,
      minViews: 6,
    },
    expectedFeatureSignature: {
      minFeatures: steps.length,
      minHoles: 0,
      minCylinders: steps.length,
      minPreservationRatio: 0.85,
    },
    expectedSvgSpec: { mustContainViews: ['FRONT', 'TOP'], minStrokes: 8, requireValidXml: true },
    expectedPdfSpec: { requirePdfHeader: true, minBytes: 400 },
  };
}

const BASE_CORPUS_ENTRIES: DrawingCorpusEntry[] = [
  {
    id: 'corpus_fori_pezzo_l',
    name: 'Staffa a L con foro passante',
    category: 'fori',
    source: 'dataset',
    datasetFile: 'Pezzo a L+.STEP',
    expectedCurveSignature: {
      minCurves: 12,
      maxCurves: 400,
      minOwnershipRatio: 0.95,
      maxHiddenRatio: 0.65,
      maxSilhouetteRatio: 0.55,
      minViews: 6,
    },
    expectedFeatureSignature: {
      minFeatures: 1,
      minHoles: 1,
      minCylinders: 0,
      minPreservationRatio: 0.85,
    },
    expectedSvgSpec: { mustContainViews: ['FRONT', 'TOP'], minStrokes: 10, requireValidXml: true },
    expectedPdfSpec: { requirePdfHeader: true, minBytes: 400 },
  },
  {
    id: 'corpus_fori_piastra_ciechi',
    name: 'Piastra con fori ciechi',
    category: 'fori',
    source: 'dataset',
    datasetFile: 'Piastra con fori ciechi+.STEP',
    expectedCurveSignature: {
      minCurves: 12,
      maxCurves: 500,
      minOwnershipRatio: 0.95,
      maxHiddenRatio: 0.7,
      maxSilhouetteRatio: 0.55,
      minViews: 6,
    },
    expectedFeatureSignature: {
      minFeatures: 1,
      minHoles: 1,
      minCylinders: 0,
      minPreservationRatio: 0.85,
    },
    expectedSvgSpec: { mustContainViews: ['FRONT', 'TOP'], minStrokes: 10, requireValidXml: true },
    expectedPdfSpec: { requirePdfHeader: true, minBytes: 400 },
  },
  {
    id: 'corpus_fori_blocco_passante',
    name: 'Blocco parametrico con foro passante',
    category: 'fori',
    source: 'synthetic',
    syntheticBuilder: 'through_hole_block',
    expectedCurveSignature: {
      minCurves: 12,
      maxCurves: 250,
      minOwnershipRatio: 0.95,
      maxHiddenRatio: 0.65,
      maxSilhouetteRatio: 0.6,
      minViews: 6,
    },
    expectedFeatureSignature: {
      minFeatures: 1,
      minHoles: 1,
      minCylinders: 0,
      minPreservationRatio: 0.85,
    },
    expectedSvgSpec: { mustContainViews: ['FRONT'], minStrokes: 8, requireValidXml: true },
    expectedPdfSpec: { requirePdfHeader: true, minBytes: 400 },
  },
  {
    id: 'corpus_raccordi_scala',
    name: 'Raccordo lineare a gradini (Scala)',
    category: 'raccordi',
    source: 'dataset',
    datasetFile: 'Scala+.STEP',
    expectedCurveSignature: {
      minCurves: 12,
      maxCurves: 400,
      minOwnershipRatio: 0.95,
      maxHiddenRatio: 0.65,
      maxSilhouetteRatio: 0.5,
      minViews: 6,
    },
    expectedFeatureSignature: {
      minFeatures: 0,
      minHoles: 0,
      minCylinders: 0,
      minPreservationRatio: 0.85,
    },
    expectedSvgSpec: { mustContainViews: ['FRONT'], minStrokes: 10, requireValidXml: true },
    expectedPdfSpec: { requirePdfHeader: true, minBytes: 400 },
  },
  {
    id: 'corpus_raccordi_parallelepipedo',
    name: 'Blocco parallelepipedo con blend',
    category: 'raccordi',
    source: 'dataset',
    datasetFile: 'Parallelepipedo+.STEP',
    expectedCurveSignature: {
      minCurves: 10,
      maxCurves: 300,
      minOwnershipRatio: 0.95,
      maxHiddenRatio: 0.65,
      maxSilhouetteRatio: 0.5,
      minViews: 6,
    },
    expectedFeatureSignature: {
      minFeatures: 0,
      minHoles: 0,
      minCylinders: 0,
      minPreservationRatio: 0.85,
    },
    expectedSvgSpec: { mustContainViews: ['FRONT'], minStrokes: 8, requireValidXml: true },
    expectedPdfSpec: { requirePdfHeader: true, minBytes: 400 },
  },
  {
    id: 'corpus_flangia_4',
    name: 'Flangia 4 fori su PCD',
    category: 'flange',
    source: 'synthetic',
    syntheticBuilder: 'flange_4',
    expectedCurveSignature: {
      minCurves: 18,
      maxCurves: 500,
      minOwnershipRatio: 0.95,
      maxHiddenRatio: 0.78,
      maxSilhouetteRatio: 0.75,
      minViews: 6,
    },
    expectedFeatureSignature: {
      minFeatures: 4,
      minHoles: 4,
      minCylinders: 1,
      minPreservationRatio: 0.8,
      requirePatterns: true,
    },
    expectedSvgSpec: { mustContainViews: ['FRONT', 'TOP'], minStrokes: 12, requireValidXml: true },
    expectedPdfSpec: { requirePdfHeader: true, minBytes: 400 },
  },
  {
    id: 'corpus_flangia_6',
    name: 'Flangia 6 fori su PCD',
    category: 'flange',
    source: 'synthetic',
    syntheticBuilder: 'flange_6',
    expectedCurveSignature: {
      minCurves: 22,
      maxCurves: 650,
      minOwnershipRatio: 0.95,
      maxHiddenRatio: 0.8,
      maxSilhouetteRatio: 0.75,
      minViews: 6,
    },
    expectedFeatureSignature: {
      minFeatures: 6,
      minHoles: 6,
      minCylinders: 1,
      minPreservationRatio: 0.8,
      requirePatterns: true,
    },
    expectedSvgSpec: { mustContainViews: ['FRONT'], minStrokes: 14, requireValidXml: true },
    expectedPdfSpec: { requirePdfHeader: true, minBytes: 400 },
  },
  {
    id: 'corpus_pattern_rect_4',
    name: 'Piastra pattern rettangolare 4 fori',
    category: 'pattern',
    source: 'synthetic',
    syntheticBuilder: 'rect_pattern_4',
    expectedCurveSignature: {
      minCurves: 20,
      maxCurves: 400,
      minOwnershipRatio: 0.95,
      maxHiddenRatio: 0.65,
      maxSilhouetteRatio: 0.6,
      minViews: 6,
    },
    expectedFeatureSignature: {
      minFeatures: 4,
      minHoles: 4,
      minCylinders: 0,
      minPreservationRatio: 0.8,
    },
    expectedSvgSpec: { mustContainViews: ['FRONT'], minStrokes: 12, requireValidXml: true },
    expectedPdfSpec: { requirePdfHeader: true, minBytes: 400 },
  },
  {
    id: 'corpus_valvola_1',
    name: 'Corpo Valvola 1',
    category: 'valvole',
    source: 'dataset',
    datasetFile: 'Componente valvola 1.STEP',
    expectedCurveSignature: {
      minCurves: 24,
      maxCurves: 1600,
      minOwnershipRatio: 0.85,
      maxHiddenRatio: 0.7,
      maxSilhouetteRatio: 0.75,
      minViews: 6,
    },
    expectedFeatureSignature: {
      minFeatures: 2,
      minHoles: 1,
      minCylinders: 1,
      minPreservationRatio: 0.7,
    },
    expectedSvgSpec: { mustContainViews: ['FRONT'], minStrokes: 16, requireValidXml: true },
    expectedPdfSpec: { requirePdfHeader: true, minBytes: 400 },
  },
  {
    id: 'corpus_valvola_2',
    name: 'Corpo Valvola 2',
    category: 'valvole',
    source: 'dataset',
    datasetFile: 'componente valvola 2.STEP',
    expectedCurveSignature: {
      minCurves: 24,
      maxCurves: 1800,
      minOwnershipRatio: 0.85,
      maxHiddenRatio: 0.7,
      maxSilhouetteRatio: 0.75,
      minViews: 6,
    },
    expectedFeatureSignature: {
      minFeatures: 2,
      minHoles: 1,
      minCylinders: 1,
      minPreservationRatio: 0.7,
    },
    expectedSvgSpec: { mustContainViews: ['FRONT'], minStrokes: 16, requireValidXml: true },
    expectedPdfSpec: { requirePdfHeader: true, minBytes: 400 },
  },
  {
    id: 'corpus_reali_cilindro',
    name: 'Cilindro Ø40×60',
    category: 'componenti_reali',
    source: 'dataset',
    datasetFile: 'Cilindro+.STEP',
    expectedCurveSignature: {
      minCurves: 6,
      maxCurves: 180,
      minOwnershipRatio: 0.95,
      maxHiddenRatio: 0.78,
      maxSilhouetteRatio: 0.85,
      minViews: 6,
    },
    expectedFeatureSignature: {
      minFeatures: 1,
      minHoles: 0,
      minCylinders: 1,
      minPreservationRatio: 0.85,
    },
    expectedSvgSpec: { mustContainViews: ['FRONT'], minStrokes: 6, requireValidXml: true },
    expectedPdfSpec: { requirePdfHeader: true, minBytes: 400 },
  },
  {
    id: 'corpus_reali_piano_inclinato',
    name: 'Componente con piano inclinato / cono',
    category: 'componenti_reali',
    source: 'dataset',
    datasetFile: 'pezzo con piano inclinato+.STEP',
    expectedCurveSignature: {
      minCurves: 10,
      maxCurves: 300,
      minOwnershipRatio: 0.95,
      maxHiddenRatio: 0.65,
      maxSilhouetteRatio: 0.6,
      minViews: 6,
    },
    expectedFeatureSignature: {
      minFeatures: 0,
      minHoles: 0,
      minCylinders: 0,
      minPreservationRatio: 0.85,
    },
    expectedSvgSpec: { mustContainViews: ['FRONT'], minStrokes: 8, requireValidXml: true },
    expectedPdfSpec: { requirePdfHeader: true, minBytes: 400 },
  },
  {
    id: 'corpus_supporto_l',
    name: 'Supporto a L con foro funzionale',
    category: 'supporti',
    source: 'dataset',
    datasetFile: 'Pezzo a L+.STEP',
    expectedCurveSignature: {
      minCurves: 12,
      maxCurves: 400,
      minOwnershipRatio: 0.95,
      maxHiddenRatio: 0.65,
      maxSilhouetteRatio: 0.55,
      minViews: 6,
    },
    expectedFeatureSignature: {
      minFeatures: 1,
      minHoles: 1,
      minCylinders: 0,
      minPreservationRatio: 0.85,
    },
    expectedSvgSpec: { mustContainViews: ['FRONT', 'TOP'], minStrokes: 10, requireValidXml: true },
    expectedPdfSpec: { requirePdfHeader: true, minBytes: 400 },
  },
  {
    id: 'corpus_albero_gradini_3',
    name: 'Albero a 3 gradini coassiali',
    category: 'alberi',
    source: 'synthetic',
    syntheticBuilder: 'stepped_shaft_3',
    expectedCurveSignature: {
      minCurves: 8,
      maxCurves: 350,
      minOwnershipRatio: 0.95,
      maxHiddenRatio: 0.7,
      maxSilhouetteRatio: 0.85,
      minViews: 6,
    },
    expectedFeatureSignature: {
      minFeatures: 3,
      minHoles: 0,
      minCylinders: 3,
      minPreservationRatio: 0.85,
    },
    expectedSvgSpec: { mustContainViews: ['FRONT', 'TOP'], minStrokes: 8, requireValidXml: true },
    expectedPdfSpec: { requirePdfHeader: true, minBytes: 400 },
  },
];

function buildExpandedCorpusEntries(): DrawingCorpusEntry[] {
  const extra: DrawingCorpusEntry[] = [];

  // 1. fori (+11 -> 14 total)
  for (let i = 1; i <= 11; i++) {
    const w = 54 + i * 8;
    const d = 38 + i * 5;
    const h = 10 + (i % 5) * 4;
    const holes =
      i <= 4
        ? [{ cx: 0, cy: 0, r: 4 + i * 1.5 }]
        : i <= 8
          ? [
              { cx: -Math.round(w * 0.22), cy: 0, r: 4 + (i % 3) },
              { cx: Math.round(w * 0.22), cy: 0, r: 4 + (i % 3) },
            ]
          : [
              { cx: -Math.round(w * 0.26), cy: 0, r: 4.5 },
              { cx: 0, cy: 0, r: 6.5 },
              { cx: Math.round(w * 0.26), cy: 0, r: 4.5 },
            ];
    extra.push(
      makeParametricPlateEntry(
        `corpus_fori_param_${i}`,
        `Piastra fori parametrici #${i} (${holes.length}F, ${w}x${d}x${h})`,
        'fori',
        w,
        d,
        h,
        holes
      )
    );
  }

  // 2. raccordi (+10 -> 12 total)
  for (let i = 1; i <= 10; i++) {
    const rBase = 12 + i * 2;
    extra.push(
      makeParametricShaftEntry(
        `corpus_raccordi_step_${i}`,
        `Boccola con spallamento raccordato #${i}`,
        'raccordi',
        [
          { radius: rBase, length: 14 + (i % 4) * 5 },
          { radius: rBase + 6 + (i % 3) * 3, length: 18 + (i % 3) * 6 },
        ]
      )
    );
  }

  // 3. flange (+14 -> 16 total)
  const flangeConfigs: Array<[number, number, number, number, number]> = [
    [4, 42, 28, 4, 10],
    [4, 48, 33, 4.5, 12],
    [4, 56, 40, 5.5, 14],
    [4, 65, 46, 6.5, 16],
    [6, 52, 36, 4.5, 12],
    [6, 60, 42, 5, 14],
    [6, 68, 48, 5.5, 16],
    [6, 75, 54, 6, 18],
    [8, 62, 44, 4, 14],
    [8, 70, 50, 4.5, 16],
    [8, 80, 58, 5, 18],
    [10, 82, 60, 4.2, 18],
    [12, 88, 66, 4, 20],
    [4, 45, 31, 4, 22],
  ];
  flangeConfigs.forEach(([hc, or, pcd, hr, th], idx) => {
    extra.push(
      makeParametricFlangeEntry(
        `corpus_flangia_param_${idx + 1}`,
        `Flangia UNI/ISO ${hc} fori Ø${or * 2} PCD${pcd * 2}`,
        'flange',
        hc,
        or,
        pcd,
        hr,
        th
      )
    );
  });

  // 4. pattern (+13 -> 14 total)
  for (let i = 1; i <= 13; i++) {
    const cols = i <= 6 ? 2 : 3;
    const rows = i % 2 === 0 ? 3 : 2;
    const w = cols === 2 ? 84 + i * 4 : 118 + i * 4;
    const d = rows === 2 ? 64 + i * 3 : 96 + i * 3;
    const h = 12 + (i % 4) * 3;
    const r = 3.5 + (i % 3) * 0.8;
    const dx = Math.round(w * 0.28);
    const dy = Math.round(d * 0.28);
    const xs = cols === 2 ? [-dx, dx] : [-dx, 0, dx];
    const ys = rows === 2 ? [-dy, dy] : [-dy, 0, dy];
    const holes: Array<{ cx: number; cy: number; r: number }> = [];
    for (const x of xs) {
      for (const y of ys) {
        holes.push({ cx: x, cy: y, r });
      }
    }
    extra.push(
      makeParametricPlateEntry(
        `corpus_pattern_grid_${i}`,
        `Matrice rettangolare ${cols}x${rows} fori #${i}`,
        'pattern',
        w,
        d,
        h,
        holes,
        true
      )
    );
  }

  // 5. valvole (+8 -> 10 total)
  for (let i = 1; i <= 8; i++) {
    const hc = i % 2 === 0 ? 6 : 4;
    const or = 48 + i * 4;
    const pcd = Math.round(or * 0.7);
    extra.push(
      makeParametricFlangeEntry(
        `corpus_valvola_coperchio_${i}`,
        `Coperchio / flangia valvola multi-porta ${hc}F #${i}`,
        'valvole',
        hc,
        or,
        pcd,
        4 + (i % 3) * 0.5,
        16 + (i % 3) * 4
      )
    );
  }

  // 6. componenti_reali (+10 -> 12 total)
  extra.push({
    id: 'corpus_reali_cubo',
    name: 'Cubo di riferimento ISO 40mm',
    category: 'componenti_reali',
    source: 'dataset',
    datasetFile: 'Cubo+.STEP',
    expectedCurveSignature: {
      minCurves: 10,
      maxCurves: 120,
      minOwnershipRatio: 0.95,
      maxHiddenRatio: 0.65,
      maxSilhouetteRatio: 0.5,
      minViews: 6,
    },
    expectedFeatureSignature: {
      minFeatures: 0,
      minHoles: 0,
      minCylinders: 0,
      minPreservationRatio: 0.85,
    },
    expectedSvgSpec: { mustContainViews: ['FRONT', 'TOP'], minStrokes: 8, requireValidXml: true },
    expectedPdfSpec: { requirePdfHeader: true, minBytes: 400 },
  });
  for (let i = 1; i <= 9; i++) {
    const or = 36 + i * 4;
    extra.push(
      makeParametricFlangeEntry(
        `corpus_reali_anello_${i}`,
        `Anello distanziale / fondello meccanico #${i}`,
        'componenti_reali',
        i % 2 === 0 ? 4 : 6,
        or,
        Math.round(or * 0.7),
        4,
        12 + i * 2
      )
    );
  }

  // 7. supporti (+11 -> 12 total)
  for (let i = 1; i <= 11; i++) {
    const w = 96 + i * 6;
    const d = 62 + i * 4;
    const h = 14 + (i % 3) * 4;
    const boreR = 8 + (i % 4) * 2;
    const mountR = 4.5 + (i % 2);
    const holes = [
      { cx: 0, cy: 0, r: boreR },
      { cx: -Math.round(w * 0.34), cy: -Math.round(d * 0.24), r: mountR },
      { cx: Math.round(w * 0.34), cy: -Math.round(d * 0.24), r: mountR },
      { cx: -Math.round(w * 0.34), cy: Math.round(d * 0.24), r: mountR },
      { cx: Math.round(w * 0.34), cy: Math.round(d * 0.24), r: mountR },
    ];
    extra.push(
      makeParametricPlateEntry(
        `corpus_supporto_piastra_${i}`,
        `Piastra supporto cuscinetto 5F #${i}`,
        'supporti',
        w,
        d,
        h,
        holes,
        true
      )
    );
  }

  // 8. alberi (+13 -> 14 total)
  const shaftSpecs: Array<Array<{ radius: number; length: number }>> = [
    [{ radius: 12, length: 24 }, { radius: 18, length: 36 }],
    [{ radius: 15, length: 30 }, { radius: 24, length: 42 }],
    [{ radius: 10, length: 20 }, { radius: 16, length: 32 }, { radius: 12, length: 22 }],
    [{ radius: 14, length: 26 }, { radius: 22, length: 40 }, { radius: 14, length: 26 }],
    [{ radius: 16, length: 28 }, { radius: 26, length: 46 }, { radius: 18, length: 30 }],
    [{ radius: 12, length: 22 }, { radius: 18, length: 28 }, { radius: 25, length: 36 }],
    [{ radius: 26, length: 24 }, { radius: 19, length: 32 }, { radius: 13, length: 28 }],
    [{ radius: 11, length: 18 }, { radius: 17, length: 24 }, { radius: 24, length: 30 }, { radius: 14, length: 22 }],
    [{ radius: 14, length: 20 }, { radius: 22, length: 28 }, { radius: 28, length: 32 }, { radius: 18, length: 24 }],
    [{ radius: 12, length: 18 }, { radius: 18, length: 24 }, { radius: 25, length: 28 }, { radius: 18, length: 24 }, { radius: 12, length: 18 }],
    [{ radius: 15, length: 22 }, { radius: 22, length: 30 }, { radius: 30, length: 34 }, { radius: 20, length: 26 }, { radius: 14, length: 20 }],
    [{ radius: 20, length: 25 }, { radius: 14, length: 22 }, { radius: 22, length: 30 }],
    [{ radius: 18, length: 24 }, { radius: 28, length: 40 }, { radius: 22, length: 28 }, { radius: 15, length: 20 }],
  ];
  shaftSpecs.forEach((steps, idx) => {
    extra.push(
      makeParametricShaftEntry(
        `corpus_albero_param_${idx + 1}`,
        `Albero scanalato a ${steps.length} gradini #${idx + 1}`,
        'alberi',
        steps
      )
    );
  });

  return extra;
}

export const DRAWING_CORPUS: DrawingCorpusEntry[] = [
  ...BASE_CORPUS_ENTRIES,
  ...buildExpandedCorpusEntries(),
];
