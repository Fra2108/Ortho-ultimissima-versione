import initOC from 'replicad-opencascadejs';

function safeDelete(obj: any): void {
  try {
    if (obj && typeof obj.delete === 'function' && (!obj.isDeleted || !obj.isDeleted())) {
      obj.delete();
    }
  } catch {
    // ignore WASM double delete
  }
}

/**
 * Generates the exact §12.1 Reference Flange STEP bytes in OCCT:
 *   - Base disk: Ø200 mm (R = 100), z = 0..20
 *   - Central hub: Ø80 mm (R = 40), z = 20..60
 *   - Central through-bore: Ø40 mm (R = 20), z = 0..60
 *   - 6 peripheral holes on Ø150 mm BCD (R = 75) at 0°, 60°, 120°, 180°, 240°, 300°:
 *       - Through-hole Ø16 mm (R = 8), z = 0..20
 *       - Counterbore Ø26 mm (R = 13) × depth 8 mm, z = 12..20
 *
 * Exact analytical volume:
 *   Base + hub:   π(100²·20 + 40²·40) = 264,000π
 *   Central bore: -π(20²·60)          = -24,000π
 *   6×Ø16×20:     -6π(8²·20)          =  -7,680π
 *   6×(Ø26²-Ø16²)/4×8: -6π((169-64)·8)=  -5,040π
 *   Total = 227,280π mm³ (minor 120° = 75,760π, major 240° = 151,520π)
 */
export async function buildReferenceFlangeStepBytes(): Promise<{
  stepBytes: Uint8Array;
  analyticalTotalVolumeMm3: number;
  analyticalMinorVolumeMm3: number;
  analyticalMajorVolumeMm3: number;
  occtVolumeMm3: number;
  isValid: boolean;
}> {
  const oc: any = await initOC();

  const makeCylinder = (x: number, y: number, z: number, radius: number, height: number) => {
    const pnt = new oc.gp_Pnt(x, y, z);
    const dir = new oc.gp_Dir(0, 0, 1);
    const ax2 = new oc.gp_Ax2(pnt, dir);
    const maker = new oc.BRepPrimAPI_MakeCylinder(ax2, radius, height);
    const shape = maker.Shape();
    safeDelete(maker);
    safeDelete(ax2);
    safeDelete(dir);
    safeDelete(pnt);
    return shape;
  };

  const fuseShapes = (a: any, b: any) => {
    const api = new oc.BRepAlgoAPI_Fuse(a, b);
    try {
      if (!api.IsDone()) throw new Error('OCCT Fuse failed while building reference flange');
      return api.Shape();
    } finally {
      safeDelete(api);
    }
  };

  const cutShapes = (a: any, b: any) => {
    const api = new oc.BRepAlgoAPI_Cut(a, b);
    try {
      if (!api.IsDone()) throw new Error('OCCT Cut failed while building reference flange');
      return api.Shape();
    } finally {
      safeDelete(api);
    }
  };

  let solid: any = null;
  const temps: any[] = [];
  const tmpPath = `/tmp_ref_flange_${Date.now()}_${Math.floor(Math.random() * 1e6)}.step`;

  try {
    const base = makeCylinder(0, 0, 0, 100, 20);
    temps.push(base);
    const hub = makeCylinder(0, 0, 20, 40, 40);
    temps.push(hub);
    solid = fuseShapes(base, hub);

    const centralBore = makeCylinder(0, 0, -2, 20, 64);
    temps.push(centralBore);
    const withBore = cutShapes(solid, centralBore);
    safeDelete(solid);
    solid = withBore;

    for (const deg of [0, 60, 120, 180, 240, 300]) {
      const rad = (deg * Math.PI) / 180;
      const hx = 75 * Math.cos(rad);
      const hy = 75 * Math.sin(rad);

      const thruHole = makeCylinder(hx, hy, -2, 8, 24);
      temps.push(thruHole);
      const s1 = cutShapes(solid, thruHole);
      safeDelete(solid);
      solid = s1;

      const cbore = makeCylinder(hx, hy, 12, 13, 10);
      temps.push(cbore);
      const s2 = cutShapes(solid, cbore);
      safeDelete(solid);
      solid = s2;
    }

    // Measure exact B-Rep volume & validity
    const props = new oc.GProp_GProps();
    oc.BRepGProp.VolumeProperties(solid, props, false, false, false);
    const occtVolumeMm3 = Number(props.Mass());
    safeDelete(props);

    const analyzer = new oc.BRepCheck_Analyzer(solid, true);
    const isValid = Boolean(analyzer.IsValid());
    safeDelete(analyzer);

    // Export STEP bytes via Emscripten FS
    const writer = new oc.STEPControl_Writer();
    writer.Transfer(solid, oc.STEPControl_StepModelType.STEPControl_AsIs, true);
    writer.Write(tmpPath);
    const bytes = oc.FS.readFile(tmpPath) as Uint8Array;
    const stepBytes = new Uint8Array(bytes);
    try {
      oc.FS.unlink(tmpPath);
    } catch {
      // ignore
    }
    safeDelete(writer);

    return {
      stepBytes,
      analyticalTotalVolumeMm3: 227280 * Math.PI,
      analyticalMinorVolumeMm3: 75760 * Math.PI,
      analyticalMajorVolumeMm3: 151520 * Math.PI,
      occtVolumeMm3,
      isValid,
    };
  } finally {
    safeDelete(solid);
    for (const t of temps) safeDelete(t);
  }
}
