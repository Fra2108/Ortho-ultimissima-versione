import initOC from 'replicad-opencascadejs';

let ocPromise: Promise<any> | null = null;
async function getOc() {
  if (!ocPromise) ocPromise = initOC();
  return ocPromise;
}

function shapeToStepBytes(oc: any, shape: any, tag = 'synth'): Uint8Array {
  const path = `/tmp_${tag}_${Date.now()}_${Math.floor(Math.random() * 1e6)}.step`;
  const writer = new oc.STEPControl_Writer();
  try {
    writer.Transfer(shape, oc.STEPControl_StepModelType.STEPControl_AsIs, true);
    writer.Write(path);
    const data: Uint8Array = oc.FS.readFile(path);
    return Uint8Array.from(data);
  } finally {
    try {
      oc.FS.unlink(path);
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

export async function synthBoxWithThroughHole(w = 50, h = 40, d = 24, boreRadius = 7): Promise<Uint8Array> {
  const oc = await getOc();
  const box = new oc.BRepPrimAPI_MakeBox(w, h, d).Shape();
  const cyl = new oc.BRepPrimAPI_MakeCylinder(
    new oc.gp_Ax2(new oc.gp_Pnt(w * 0.5, h * 0.5, -5), new oc.gp_Dir(0, 0, 1)),
    boreRadius,
    d + 10
  ).Shape();
  const cut = new oc.BRepAlgoAPI_Cut(box, cyl).Shape();
  return shapeToStepBytes(oc, cut, 'box_through');
}

export async function synthThroughAndBlindBores(): Promise<Uint8Array> {
  const oc = await getOc();
  const box = new oc.BRepPrimAPI_MakeBox(60, 40, 20).Shape();
  const throughCyl = new oc.BRepPrimAPI_MakeCylinder(
    new oc.gp_Ax2(new oc.gp_Pnt(18, 20, -4), new oc.gp_Dir(0, 0, 1)),
    6,
    28
  ).Shape();
  const blindCyl = new oc.BRepPrimAPI_MakeCylinder(
    new oc.gp_Ax2(new oc.gp_Pnt(42, 20, 8), new oc.gp_Dir(0, 0, 1)),
    6,
    16
  ).Shape();
  const step1 = new oc.BRepAlgoAPI_Cut(box, throughCyl).Shape();
  const step2 = new oc.BRepAlgoAPI_Cut(step1, blindCyl).Shape();
  return shapeToStepBytes(oc, step2, 'through_blind');
}

export async function synthTwoBodyOccludingScene(): Promise<Uint8Array> {
  const oc = await getOc();
  // Front vertical blocker plate across middle (X=[20..30], Y=[0..40], Z=[15..25])
  const frontBlocker = new oc.BRepPrimAPI_MakeBox(
    new oc.gp_Pnt(20, 0, 15),
    new oc.gp_Pnt(30, 40, 25)
  ).Shape();
  // Back wide plate behind blocker (X=[0..50], Y=[10..30], Z=[0..8])
  const backPlate = new oc.BRepPrimAPI_MakeBox(
    new oc.gp_Pnt(0, 10, 0),
    new oc.gp_Pnt(50, 30, 8)
  ).Shape();
  const comp = new oc.TopoDS_Compound();
  const builder = new oc.TopoDS_Builder();
  builder.MakeCompound(comp);
  builder.Add(comp, frontBlocker);
  builder.Add(comp, backPlate);
  return shapeToStepBytes(oc, comp, 'two_body');
}

export async function synthTransformedPart(rotAxis: [number, number, number], angleRad: number, translate: [number, number, number]): Promise<Uint8Array> {
  const oc = await getOc();
  const box = new oc.BRepPrimAPI_MakeBox(40, 30, 16).Shape();
  const hole = new oc.BRepPrimAPI_MakeCylinder(
    new oc.gp_Ax2(new oc.gp_Pnt(20, 15, -3), new oc.gp_Dir(0, 0, 1)),
    5,
    22
  ).Shape();
  const base = new oc.BRepAlgoAPI_Cut(box, hole).Shape();

  const trsf = new oc.gp_Trsf();
  const rot = new oc.gp_Trsf();
  rot.SetRotation(
    new oc.gp_Ax1(new oc.gp_Pnt(0, 0, 0), new oc.gp_Dir(rotAxis[0], rotAxis[1], rotAxis[2])),
    angleRad
  );
  const tr = new oc.gp_Trsf();
  tr.SetTranslation(new oc.gp_Vec(translate[0], translate[1], translate[2]));
  trsf.Multiply(tr);
  trsf.Multiply(rot);

  const moved = new oc.BRepBuilderAPI_Transform(base, trsf, true).Shape();
  return shapeToStepBytes(oc, moved, 'rotated');
}

export async function synthSphereAndTorus(): Promise<{ sphereStep: Uint8Array; torusStep: Uint8Array }> {
  const oc = await getOc();
  const sphere = new oc.BRepPrimAPI_MakeSphere(new oc.gp_Pnt(0, 0, 0), 20).Shape();
  const torus = new oc.BRepPrimAPI_MakeTorus(new oc.gp_Ax2(new oc.gp_Pnt(0, 0, 0), new oc.gp_Dir(0, 0, 1)), 22, 6).Shape();
  return {
    sphereStep: shapeToStepBytes(oc, sphere, 'sphere'),
    torusStep: shapeToStepBytes(oc, torus, 'torus'),
  };
}

export async function synthFilletedBox(): Promise<Uint8Array> {
  const oc = await getOc();
  const box = new oc.BRepPrimAPI_MakeBox(40, 30, 20).Shape();
  const fillet = new oc.BRepFilletAPI_MakeFillet(box);
  const exp = new oc.TopExp_Explorer(box, oc.TopAbs_ShapeEnum.TopAbs_EDGE, oc.TopAbs_ShapeEnum.TopAbs_SHAPE);
  let count = 0;
  while (exp.More()) {
    const edge = oc.TopoDS.Edge(exp.Current());
    if (count < 4) fillet.Add(3.0, edge);
    count++;
    exp.Next();
  }
  const shaped = fillet.Shape();
  return shapeToStepBytes(oc, shaped, 'fillet_box');
}

export async function synthBoltPatternFlange(count = 4, outerR = 36, pcdR = 24, boreR = 10, holeR = 3.5): Promise<Uint8Array> {
  const oc = await getOc();
  const disc = new oc.BRepPrimAPI_MakeCylinder(
    new oc.gp_Ax2(new oc.gp_Pnt(0, 0, 0), new oc.gp_Dir(0, 0, 1)),
    outerR,
    12
  ).Shape();
  const centerBore = new oc.BRepPrimAPI_MakeCylinder(
    new oc.gp_Ax2(new oc.gp_Pnt(0, 0, -2), new oc.gp_Dir(0, 0, 1)),
    boreR,
    16
  ).Shape();
  let cur = new oc.BRepAlgoAPI_Cut(disc, centerBore).Shape();
  for (let i = 0; i < count; i++) {
    const a = (i * 2 * Math.PI) / count;
    const h = new oc.BRepPrimAPI_MakeCylinder(
      new oc.gp_Ax2(new oc.gp_Pnt(pcdR * Math.cos(a), pcdR * Math.sin(a), -2), new oc.gp_Dir(0, 0, 1)),
      holeR,
      16
    ).Shape();
    cur = new oc.BRepAlgoAPI_Cut(cur, h).Shape();
  }
  return shapeToStepBytes(oc, cur, 'pcd_flange');
}
