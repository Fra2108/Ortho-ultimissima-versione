import { parentPort, isMainThread } from 'node:worker_threads';
import initOC from 'replicad-opencascadejs';
import type {
  Accuracy,
  Bounds6,
  CadDisplayEdge3D,
  CadDisplayEdgeKind,
  Curve2D,
  DisplayGeometryReport,
  FeatureRecord,
  MeshData,
  MeshFaceInfo,
  ProjectedPiece,
  Semantic,
  SourceRef,
  TeachingFrame,
  Vec2,
  Vec3,
  ViewFrame,
  Visibility,
} from '../types.ts';
import type { ConeFeature, CylinderFeature, RawMesh } from '../stepLoader.ts';
import { extractConeFeatures } from '../stepLoader.ts';
import { add3, cross3, dirWorldToTeaching, dot3, mul3, norm3, sub3, worldToTeaching } from '../frames.ts';
import { curve2DLength, evalCurve2D, normalizeAngle0to2Pi, sampleCurve2D } from '../geometry/exactCurve.ts';
import { deterministicId } from '../geometry/sourceProvenance.ts';
import { reconstructClosedLoops2D } from '../sectionCap.ts';
import type { CutPolygon2D, SourceEdgeDescriptor } from './projectionBackend.ts';
import type { Brep, Edge as ScEdge, Face as ScFace, Loop as ScLoop, OrientedEdge as ScOrientedEdge, ScCurveRecord, ScFrame, ScSurfaceRecord } from '../solidcraft/types.ts';
import type { RawOcctBrepPayload, UnsupportedBrepEntity } from '../solidcraft/occtBrepAdapter.ts';
import type { GeometryRole, TangentEdgeMetadata, VisibilityState } from '../nextgen/tangentPolicy.ts';

interface StoredModel {
  handleId: string;
  shape: any;
  bounds: Bounds6;
  rawMesh: RawMesh;
  edgeIndex: SourceEdgeDescriptor[];
  featureRecords: FeatureRecord[];
  unsupportedFaces: number[];
  sourceUnitDetected: string;
}

let ocInstancePromise: Promise<any> | null = null;
const models = new Map<string, StoredModel>();
let handleSeq = 0;

async function getOc(): Promise<any> {
  if (!ocInstancePromise) {
    ocInstancePromise = initOC();
  }
  return ocInstancePromise;
}

function safeDelete(obj: any): void {
  try {
    if (obj && typeof obj.delete === 'function' && (!obj.isDeleted || !obj.isDeleted())) {
      obj.delete();
    }
  } catch {
    // ignore WASM double-delete
  }
}

function canonicalDir(d: Vec3): Vec3 {
  const len = norm3(d);
  if (len <= 1e-12) return [0, 0, 1];
  let u: Vec3 = [d[0] / len, d[1] / len, d[2] / len];
  if (
    u[0] < -1e-6 ||
    (Math.abs(u[0]) <= 1e-6 && u[1] < -1e-6) ||
    (Math.abs(u[0]) <= 1e-6 && Math.abs(u[1]) <= 1e-6 && u[2] < 0)
  ) {
    u = [-u[0], -u[1], -u[2]];
  }
  return u;
}

function detectStepUnitString(bytes: Uint8Array): string {
  const headerSlice = Buffer.from(bytes.subarray(0, Math.min(bytes.length, 32768))).toString('latin1').toUpperCase();
  if (headerSlice.includes("'INCH'") || headerSlice.includes('"INCH"')) return 'INCH';
  if (headerSlice.includes("'FOOT'") || headerSlice.includes("'FEET'")) return 'FOOT';
  if (headerSlice.includes('.CENTI.') || headerSlice.includes('CENTIMETRE')) return 'CENTIMETRE';
  if (headerSlice.includes('.MILLI.') || headerSlice.includes('MILLIMETRE')) return 'MILLIMETRE';
  if (headerSlice.includes('.METRE.')) return 'METRE';
  return 'UNKNOWN';
}

function quant3Key(p: Vec3): string {
  return `${Math.round(p[0] * 2000)},${Math.round(p[1] * 2000)},${Math.round(p[2] * 2000)}`;
}

function edgeEndKey(a: Vec3, b: Vec3): string {
  const ka = quant3Key(a);
  const kb = quant3Key(b);
  return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
}

function proj2D(p: Vec3, vf: ViewFrame): Vec2 {
  const d = sub3(p, vf.origin);
  return [dot3(d, vf.right), dot3(d, vf.up)];
}

function extractTriangulationAndBrep(
  oc: any,
  shape: any,
  deflMm: number
): {
  rawMesh: RawMesh;
  bounds: Bounds6;
  featureRecords: FeatureRecord[];
  unsupportedFaces: number[];
  edgeIndex: SourceEdgeDescriptor[];
} {
  const box = new oc.Bnd_Box();
  oc.BRepBndLib.Add(shape, box, false);
  let bounds: Bounds6 = [0, 0, 0, 0, 0, 0];
  try {
    const cmin = box.CornerMin();
    const cmax = box.CornerMax();
    bounds = [cmin.X(), cmin.Y(), cmin.Z(), cmax.X(), cmax.Y(), cmax.Z()];
    safeDelete(cmin);
    safeDelete(cmax);
  } finally {
    safeDelete(box);
  }

  const maxSpan = Math.max(bounds[3] - bounds[0], bounds[4] - bounds[1], bounds[5] - bounds[2], 1);
  const effDefl = Math.max(0.015, Math.min(0.18, deflMm > 0 ? deflMm : maxSpan * 0.0008));

  const mesher = new oc.BRepMesh_IncrementalMesh(shape, effDefl, false, 0.45, false);
  safeDelete(mesher);

  const posList: number[] = [];
  const idxList: number[] = [];
  const faces: Array<{ first: number; last: number }> = [];
  const faceBodyIds: number[] = [];
  const coneFaceIndices: number[] = [];
  const unsupportedFaces: number[] = [];
  const featureRecords: FeatureRecord[] = [];
  const rawCylinders: Array<CylinderFeature & { angles: number[]; faceIds: number[] }> = [];

  // Map each TopoDS_Face hash/index using solids first, then free faces
  interface FaceEntry {
    face: any;
    bodyId: number;
  }
  const faceEntries: FaceEntry[] = [];
  const seenFaces: any[] = [];
  const addUniqueFace = (face: any, bodyId: number): boolean => {
    for (let i = 0; i < seenFaces.length; i++) {
      if (face.IsSame(seenFaces[i])) return false;
    }
    seenFaces.push(face);
    faceEntries.push({ face, bodyId });
    return true;
  };

  let bodyCount = 0;
  const solidExp = new oc.TopExp_Explorer(
    shape,
    oc.TopAbs_ShapeEnum.TopAbs_SOLID,
    oc.TopAbs_ShapeEnum.TopAbs_SHAPE
  );
  try {
    while (solidExp.More()) {
      const solid = solidExp.Current();
      const bid = bodyCount++;
      const fExp = new oc.TopExp_Explorer(
        solid,
        oc.TopAbs_ShapeEnum.TopAbs_FACE,
        oc.TopAbs_ShapeEnum.TopAbs_SHAPE
      );
      try {
        while (fExp.More()) {
          const face = oc.TopoDS.Face(fExp.Current());
          if (!addUniqueFace(face, bid)) safeDelete(face);
          fExp.Next();
        }
      } finally {
        safeDelete(fExp);
      }
      safeDelete(solid);
      solidExp.Next();
    }
  } finally {
    safeDelete(solidExp);
  }

  // Fallback for open shells / free faces not inside any TopAbs_SOLID
  const freeExp = new oc.TopExp_Explorer(
    shape,
    oc.TopAbs_ShapeEnum.TopAbs_FACE,
    oc.TopAbs_ShapeEnum.TopAbs_SHAPE
  );
  try {
    while (freeExp.More()) {
      const face = oc.TopoDS.Face(freeExp.Current());
      if (!addUniqueFace(face, Math.max(0, bodyCount === 0 ? 0 : bodyCount))) {
        safeDelete(face);
      } else if (bodyCount === 0) {
        bodyCount = 1;
      }
      freeExp.Next();
    }
  } finally {
    safeDelete(freeExp);
  }

  const edgeAccum = new Map<
    string,
    {
      p0: Vec3;
      p1: Vec3;
      pMid: Vec3;
      curveType: string;
      faceIds: Set<number>;
      edgeShape: any;
      adjFaces: Array<{ fid: number; face: any; surfType: string }>;
    }
  >();
  const faceSurfTypes = new Array<string>(faceEntries.length).fill('OTHER_SURFACE');

  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;

  for (let fid = 0; fid < faceEntries.length; fid++) {
    const { face, bodyId } = faceEntries[fid];
    const loc = new oc.TopLoc_Location();
    let tri: any = null;
    try {
      tri = oc.BRep_Tool.Triangulation(face, loc, 0);
      const triFirst = idxList.length / 3;
      const faceVerts: Vec3[] = [];
      let faceNormalSample: Vec3 | null = null;
      let faceCentroidSample: Vec3 | null = null;

      if (tri && tri.NbNodes() > 0 && tri.NbTriangles() > 0) {
        const nbN = tri.NbNodes();
        const nbT = tri.NbTriangles();
        const reversed = face.Orientation() === oc.TopAbs_Orientation.TopAbs_REVERSED;
        const trsf = loc.Transformation();
        const isIdentity = loc.IsIdentity();
        const baseV = posList.length / 3;

        for (let i = 1; i <= nbN; i++) {
          const p = tri.Node(i);
          if (!isIdentity) p.Transform(trsf);
          const x = p.X(),
            y = p.Y(),
            z = p.Z();
          safeDelete(p);
          posList.push(x, y, z);
          faceVerts.push([x, y, z]);
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (z < minZ) minZ = z;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
          if (z > maxZ) maxZ = z;
        }
        safeDelete(trsf);

        for (let t = 1; t <= nbT; t++) {
          const triangle = tri.Triangle(t);
          const n0 = triangle.Value(1) - 1;
          const n1 = triangle.Value(2) - 1;
          const n2 = triangle.Value(3) - 1;
          safeDelete(triangle);
          if (reversed) {
            idxList.push(baseV + n0, baseV + n2, baseV + n1);
          } else {
            idxList.push(baseV + n0, baseV + n1, baseV + n2);
          }
          if (!faceNormalSample && n0 < faceVerts.length && n1 < faceVerts.length && n2 < faceVerts.length) {
            const a = faceVerts[n0];
            const b = reversed ? faceVerts[n2] : faceVerts[n1];
            const c = reversed ? faceVerts[n1] : faceVerts[n2];
            const cr = cross3(sub3(b, a), sub3(c, a));
            const len = norm3(cr);
            if (len > 1e-10) {
              faceNormalSample = [cr[0] / len, cr[1] / len, cr[2] / len];
              faceCentroidSample = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
            }
          }
        }
        const triLast = idxList.length / 3 - 1;
        faces.push({ first: triFirst, last: triLast });
        faceBodyIds.push(bodyId);
      } else {
        faces.push({ first: triFirst, last: triFirst - 1 });
        faceBodyIds.push(bodyId);
        unsupportedFaces.push(fid);
      }

      // Inspect analytical B-Rep surface descriptor
      const surf = new oc.BRepAdaptor_Surface(face, true);
      let curFaceSurfType = 'OTHER_SURFACE';
      try {
        const st = surf.GetType();
        curFaceSurfType = surfaceTypeName(oc, st);
        faceSurfTypes[fid] = curFaceSurfType;
        if (st === oc.GeomAbs_SurfaceType.GeomAbs_Cylinder && faceVerts.length >= 3) {
          const gc = surf.Cylinder();
          const ax = gc.Axis();
          const locP = ax.Location();
          const dirD = ax.Direction();
          const radius = gc.Radius();
          const rawAxisPt: Vec3 = [locP.X(), locP.Y(), locP.Z()];
          const u = canonicalDir([dirD.X(), dirD.Y(), dirD.Z()]);
          safeDelete(locP);
          safeDelete(dirD);
          safeDelete(ax);
          safeDelete(gc);

          const pDot = dot3(rawAxisPt, u);
          const axisPoint: Vec3 = sub3(rawAxisPt, mul3(u, pDot));

          // Basis perpendicular to u to measure angular sweep & axial span from face vertices
          const ref: Vec3 = Math.abs(u[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
          const c1 = cross3(u, ref);
          const l1 = norm3(c1);
          const e1: Vec3 = [c1[0] / l1, c1[1] / l1, c1[2] / l1];
          const e2 = cross3(u, e1);

          let sMin = Infinity,
            sMax = -Infinity;
          const angles: number[] = [];
          for (const v of faceVerts) {
            const s = dot3(v, u);
            if (s < sMin) sMin = s;
            if (s > sMax) sMax = s;
            const d = sub3(v, axisPoint);
            let ang = Math.atan2(dot3(d, e2), dot3(d, e1));
            if (ang < 0) ang += Math.PI * 2;
            angles.push(ang);
          }
          angles.sort((a, b) => a - b);
          let maxGap = angles[0] + Math.PI * 2 - angles[angles.length - 1];
          for (let i = 1; i < angles.length; i++) {
            const g = angles[i] - angles[i - 1];
            if (g > maxGap) maxGap = g;
          }
          const sweepRad = Math.max(0, Math.PI * 2 - maxGap);

          // Exact bore vs boss check using BRepGProp_Face.Normal
          let isBore = false;
          try {
            const gf = new oc.BRepGProp_Face(face);
            const uMid = (surf.FirstUParameter() + surf.LastUParameter()) * 0.5;
            const vMid = (surf.FirstVParameter() + surf.LastVParameter()) * 0.5;
            const gp = new oc.gp_Pnt();
            const gn = new oc.gp_Vec();
            gf.Normal(uMid, vMid, gp, gn);
            const pt: Vec3 = [gp.X(), gp.Y(), gp.Z()];
            const nrm: Vec3 = [gn.X(), gn.Y(), gn.Z()];
            safeDelete(gp);
            safeDelete(gn);
            safeDelete(gf);
            const sPt = dot3(pt, u);
            const rad = sub3(pt, add3(axisPoint, mul3(u, sPt)));
            isBore = dot3(nrm, rad) < 0;
          } catch {
            if (faceNormalSample && faceCentroidSample) {
              const sCent = dot3(faceCentroidSample, u);
              const rad = sub3(faceCentroidSample, add3(axisPoint, mul3(u, sCent)));
              isBore = dot3(faceNormalSample, rad) < 0;
            }
          }

          if (radius >= 0.1 && sMax - sMin >= 0.02) {
            rawCylinders.push({
              axisPoint,
              axisDir: u,
              radius,
              sMin,
              sMax,
              sweepRad,
              isFull: sweepRad >= (332 * Math.PI) / 180,
              isBore,
              isInterrupted: sweepRad < (332 * Math.PI) / 180,
              angles,
              faceIds: [fid],
            });
          }
        } else if (st === oc.GeomAbs_SurfaceType.GeomAbs_Cone) {
          coneFaceIndices.push(fid);
        } else if (st === oc.GeomAbs_SurfaceType.GeomAbs_Sphere) {
          const sp = surf.Sphere();
          const locP = sp.Location();
          const r = sp.Radius();
          featureRecords.push({
            id: `sphere:${fid}`,
            kind: 'sphere',
            faceIds: [fid],
            axisPoint: [locP.X(), locP.Y(), locP.Z()],
            radius: r,
            confidence: 0.99,
            sourceEvidence: 'OCCT_BREP',
          });
          safeDelete(locP);
          safeDelete(sp);
        } else if (st === oc.GeomAbs_SurfaceType.GeomAbs_Torus) {
          featureRecords.push({
            id: `torus:${fid}`,
            kind: 'torus',
            faceIds: [fid],
            confidence: 0.98,
            sourceEvidence: 'OCCT_BREP',
          });
        } else if (
          st === oc.GeomAbs_SurfaceType.GeomAbs_BSplineSurface ||
          st === oc.GeomAbs_SurfaceType.GeomAbs_BezierSurface
        ) {
          featureRecords.push({
            id: `bspline:${fid}`,
            kind: 'bspline',
            faceIds: [fid],
            confidence: 0.95,
            sourceEvidence: 'OCCT_BREP',
          });
        } else if (st === oc.GeomAbs_SurfaceType.GeomAbs_OtherSurface) {
          unsupportedFaces.push(fid);
        }
      } finally {
        safeDelete(surf);
      }

      // Collect boundary edges of this face for 3D provenance matching
      const eExp = new oc.TopExp_Explorer(
        face,
        oc.TopAbs_ShapeEnum.TopAbs_EDGE,
        oc.TopAbs_ShapeEnum.TopAbs_SHAPE
      );
      try {
        while (eExp.More()) {
          const edge = oc.TopoDS.Edge(eExp.Current());
          try {
            const cur = new oc.BRepAdaptor_Curve(edge);
            try {
              const u0 = cur.FirstParameter();
              const u1 = cur.LastParameter();
              if (Number.isFinite(u0) && Number.isFinite(u1) && Math.abs(u1 - u0) > 1e-8) {
                const gp0 = cur.Value(u0);
                const gp1 = cur.Value(u1);
                const gpMid = cur.Value((u0 + u1) * 0.5);
                const p0: Vec3 = [gp0.X(), gp0.Y(), gp0.Z()];
                const p1: Vec3 = [gp1.X(), gp1.Y(), gp1.Z()];
                const pMid: Vec3 = [gpMid.X(), gpMid.Y(), gpMid.Z()];
                safeDelete(gp0);
                safeDelete(gp1);
                safeDelete(gpMid);
                const ek = `${edgeEndKey(p0, p1)}|${quant3Key(pMid)}`;
                let entry = edgeAccum.get(ek);
                if (!entry) {
                  const ct = cur.GetType();
                  const ctName =
                    ct === oc.GeomAbs_CurveType.GeomAbs_Line
                      ? 'LINE'
                      : ct === oc.GeomAbs_CurveType.GeomAbs_Circle
                        ? 'CIRCLE'
                        : ct === oc.GeomAbs_CurveType.GeomAbs_Ellipse
                          ? 'ELLIPSE'
                          : ct === oc.GeomAbs_CurveType.GeomAbs_BSplineCurve
                            ? 'BSPLINE'
                            : 'OTHER';
                  // Keep one owning TopoDS_Edge clone for multi-station G0/G1/G2 continuity analysis
                  const keptEdge = oc.TopoDS.Edge(edge);
                  entry = {
                    p0,
                    p1,
                    pMid,
                    curveType: ctName,
                    faceIds: new Set<number>(),
                    edgeShape: keptEdge,
                    adjFaces: [],
                  };
                  edgeAccum.set(ek, entry);
                }
                if (!entry.faceIds.has(fid)) {
                  entry.faceIds.add(fid);
                  entry.adjFaces.push({ fid, face, surfType: curFaceSurfType });
                }
              }
            } finally {
              safeDelete(cur);
            }
          } finally {
            safeDelete(edge);
          }
          eExp.Next();
        }
      } finally {
        safeDelete(eExp);
      }
    } finally {
      safeDelete(loc);
    }
  }

  // Evaluate B-Rep G0/G1/G2 continuity along full shared edge BEFORE deleting face handles
  const evalEdgeContinuity = (entry: {
    curveType: string;
    edgeShape: any;
    adjFaces: Array<{ fid: number; face: any; surfType: string }>;
  }): {
    continuity: 'G0' | 'G1' | 'G2' | 'UNKNOWN';
    adjacentSurfaceTypes: string[];
    isSeamEdge: boolean;
    classificationCertified: boolean;
    maxNormalAngleDeg?: number;
    curvatureJumpRel?: number;
  } => {
    const adjacentSurfaceTypes = Array.from(new Set(entry.adjFaces.map((a) => a.surfType)));
    let isSeamEdge = false;
    try {
      if (entry.adjFaces.length === 1 && typeof oc.BRep_Tool.IsClosed === 'function') {
        isSeamEdge = Boolean(oc.BRep_Tool.IsClosed(entry.edgeShape, entry.adjFaces[0].face));
      } else {
        for (const af of entry.adjFaces) {
          if (typeof oc.BRep_Tool.IsClosed === 'function' && oc.BRep_Tool.IsClosed(entry.edgeShape, af.face)) {
            isSeamEdge = true;
            break;
          }
        }
      }
    } catch {
      // IsClosed unavailable or failed; continue conservatively
    }

    // Single-face seam on periodic analytic surfaces (cylinder, cone, sphere, torus)
    if (entry.adjFaces.length === 1) {
      if (isSeamEdge) {
        const st = entry.adjFaces[0].surfType;
        if (st === 'CYLINDER' || st === 'CONE' || st === 'SPHERE' || st === 'TORUS') {
          return {
            continuity: 'G2',
            adjacentSurfaceTypes,
            isSeamEdge: true,
            classificationCertified: true,
            maxNormalAngleDeg: 0,
            curvatureJumpRel: 0,
          };
        }
        // Periodic B-spline/freeform seam: verify conservatively (mark uncertain unless certified)
        return {
          continuity: 'UNKNOWN',
          adjacentSurfaceTypes,
          isSeamEdge: true,
          classificationCertified: false,
        };
      }
      // Boundary edge of an open shell / single face: true geometric boundary
      return {
        continuity: 'G0',
        adjacentSurfaceTypes,
        isSeamEdge: false,
        classificationCertified: true,
      };
    }

    if (entry.adjFaces.length !== 2) {
      return {
        continuity: 'UNKNOWN',
        adjacentSurfaceTypes,
        isSeamEdge,
        classificationCertified: false,
      };
    }

    const fA = entry.adjFaces[0].face;
    const fB = entry.adjFaces[1].face;
    const stA = entry.adjFaces[0].surfType;
    const stB = entry.adjFaces[1].surfType;

    // Fast exact case: two planes
    if (stA === 'PLANE' && stB === 'PLANE') {
      const nFromPlane = (f: any): Vec3 | null => {
        const s = new oc.BRepAdaptor_Surface(f, true);
        try {
          const pl = s.Plane();
          const ax = pl.Axis();
          const d = ax.Direction();
          let n: Vec3 = [d.X(), d.Y(), d.Z()];
          if (f.Orientation() === oc.TopAbs_Orientation.TopAbs_REVERSED) {
            n = [-n[0], -n[1], -n[2]];
          }
          safeDelete(d);
          safeDelete(ax);
          safeDelete(pl);
          const l = norm3(n);
          return l > 1e-12 ? [n[0] / l, n[1] / l, n[2] / l] : null;
        } catch {
          return null;
        } finally {
          safeDelete(s);
        }
      };
      const nA = nFromPlane(fA);
      const nB = nFromPlane(fB);
      if (nA && nB) {
        const dotVal = Math.max(-1, Math.min(1, dot3(nA, nB)));
        const angleDeg = (Math.acos(dotVal) * 180) / Math.PI;
        if (angleDeg <= 0.5) {
          return {
            continuity: 'G2',
            adjacentSurfaceTypes,
            isSeamEdge: true,
            classificationCertified: true,
            maxNormalAngleDeg: angleDeg,
            curvatureJumpRel: 0,
          };
        }
        return {
          continuity: 'G0',
          adjacentSurfaceTypes,
          isSeamEdge,
          classificationCertified: true,
          maxNormalAngleDeg: angleDeg,
        };
      }
    }

    // Multi-station exact B-Rep normal & curvature check along the shared edge
    const hasFreeform =
      stA === 'BSPLINE_SURFACE' ||
      stB === 'BSPLINE_SURFACE' ||
      stA === 'BEZIER_SURFACE' ||
      stB === 'BEZIER_SURFACE' ||
      entry.curveType === 'BSPLINE';
    const stations = hasFreeform
      ? [0.04, 0.14, 0.25, 0.37, 0.5, 0.63, 0.75, 0.86, 0.96]
      : [0.08, 0.25, 0.5, 0.75, 0.92];

    const evalFaceAtEdgeT = (
      face: any,
      edgeCur: any,
      t: number,
      edgeTangent: Vec3 | null
    ): { normal: Vec3; curvatureAcross: number | null } | null => {
      let c2d: any = null;
      let gf: any = null;
      let sAdapt: any = null;
      try {
        c2d = new oc.BRepAdaptor_Curve2d(entry.edgeShape, face);
        const uv = c2d.Value(t);
        const u = Number(uv.X());
        const v = Number(uv.Y());
        safeDelete(uv);
        if (!Number.isFinite(u) || !Number.isFinite(v)) return null;

        gf = new oc.BRepGProp_Face(face);
        const gp = new oc.gp_Pnt();
        const gn = new oc.gp_Vec();
        gf.Normal(u, v, gp, gn);
        const nx = gn.X(), ny = gn.Y(), nz = gn.Z();
        const nLen = Math.hypot(nx, ny, nz);
        safeDelete(gp);
        safeDelete(gn);
        if (!(nLen > 1e-10) || !Number.isFinite(nLen)) return null;
        const normal: Vec3 = [nx / nLen, ny / nLen, nz / nLen];

        // Estimate normal curvature across the edge along n x t (per SolidCraft continuity.rs)
        let curvatureAcross: number | null = null;
        if (edgeTangent) {
          const acrossRaw = cross3(normal, edgeTangent);
          const acrossLen = norm3(acrossRaw);
          if (acrossLen > 1e-6) {
            const across: Vec3 = [acrossRaw[0] / acrossLen, acrossRaw[1] / acrossLen, acrossRaw[2] / acrossLen];
            sAdapt = new oc.BRepAdaptor_Surface(face, true);
            const uMin = Number(sAdapt.FirstUParameter());
            const uMax = Number(sAdapt.LastUParameter());
            const vMin = Number(sAdapt.FirstVParameter());
            const vMax = Number(sAdapt.LastVParameter());
            const du = Math.max(1e-5, Math.min(1e-3, (Number.isFinite(uMax - uMin) ? Math.abs(uMax - uMin) : 1) * 1e-3));
            const dv = Math.max(1e-5, Math.min(1e-3, (Number.isFinite(vMax - vMin) ? Math.abs(vMax - vMin) : 1) * 1e-3));
            const uProbe = Math.max(Number.isFinite(uMin) ? uMin : u - du, Math.min(Number.isFinite(uMax) ? uMax : u + du, u + du));
            const vProbe = Math.max(Number.isFinite(vMin) ? vMin : v - dv, Math.min(Number.isFinite(vMax) ? vMax : v + dv, v + dv));

            const pC = sAdapt.Value(u, v);
            const pU = sAdapt.Value(uProbe, v);
            const pV = sAdapt.Value(u, vProbe);
            const su: Vec3 = [(pU.X() - pC.X()) / (uProbe - u || du), (pU.Y() - pC.Y()) / (uProbe - u || du), (pU.Z() - pC.Z()) / (uProbe - u || du)];
            const sv: Vec3 = [(pV.X() - pC.X()) / (vProbe - v || dv), (pV.Y() - pC.Y()) / (vProbe - v || dv), (pV.Z() - pC.Z()) / (vProbe - v || dv)];
            safeDelete(pC);
            safeDelete(pU);
            safeDelete(pV);

            const gpN1 = new oc.gp_Pnt();
            const gnU = new oc.gp_Vec();
            gf.Normal(uProbe, v, gpN1, gnU);
            const lenU = Math.hypot(gnU.X(), gnU.Y(), gnU.Z());
            const nU: Vec3 = lenU > 1e-10 ? [gnU.X() / lenU, gnU.Y() / lenU, gnU.Z() / lenU] : normal;
            safeDelete(gpN1);
            safeDelete(gnU);

            const gpN2 = new oc.gp_Pnt();
            const gnV = new oc.gp_Vec();
            gf.Normal(u, vProbe, gpN2, gnV);
            const lenV = Math.hypot(gnV.X(), gnV.Y(), gnV.Z());
            const nV: Vec3 = lenV > 1e-10 ? [gnV.X() / lenV, gnV.Y() / lenV, gnV.Z() / lenV] : normal;
            safeDelete(gpN2);
            safeDelete(gnV);

            // Solve 2x2 projection of `across` onto (su, sv) tangent plane to measure directional derivative of normal
            const g11 = dot3(su, su), g12 = dot3(su, sv), g22 = dot3(sv, sv);
            const det = g11 * g22 - g12 * g12;
            if (Math.abs(det) > 1e-12) {
              const b1 = dot3(across, su), b2 = dot3(across, sv);
              const au = (b1 * g22 - b2 * g12) / det;
              const av = (g11 * b2 - g12 * b1) / det;
              const dnU = sub3(nU, normal);
              const dnV = sub3(nV, normal);
              const dnuStep = uProbe - u || du;
              const dnvStep = vProbe - v || dv;
              const dnAcross: Vec3 = [
                (dnU[0] / dnuStep) * au + (dnV[0] / dnvStep) * av,
                (dnU[1] / dnuStep) * au + (dnV[1] / dnvStep) * av,
                (dnU[2] / dnuStep) * au + (dnV[2] / dnvStep) * av,
              ];
              curvatureAcross = -dot3(dnAcross, across);
            }
          }
        }
        return { normal, curvatureAcross };
      } catch {
        return null;
      } finally {
        safeDelete(c2d);
        safeDelete(gf);
        safeDelete(sAdapt);
      }
    };

    const edgeCur = new oc.BRepAdaptor_Curve(entry.edgeShape);
    try {
      const u0 = Number(edgeCur.FirstParameter());
      const u1 = Number(edgeCur.LastParameter());
      if (!Number.isFinite(u0) || !Number.isFinite(u1) || Math.abs(u1 - u0) <= 1e-9) {
        return { continuity: 'UNKNOWN', adjacentSurfaceTypes, isSeamEdge, classificationCertified: false };
      }

      let maxAngleDeg = 0;
      let maxCurvJumpRel = 0;
      let validStations = 0;
      let curvStations = 0;

      for (const frac of stations) {
        const t = u0 + (u1 - u0) * frac;
        let edgeTangent: Vec3 | null = null;
        try {
          const p = new oc.gp_Pnt();
          const v1 = new oc.gp_Vec();
          edgeCur.D1(t, p, v1);
          const vl = Math.hypot(v1.X(), v1.Y(), v1.Z());
          if (vl > 1e-9) edgeTangent = [v1.X() / vl, v1.Y() / vl, v1.Z() / vl];
          safeDelete(p);
          safeDelete(v1);
        } catch {
          edgeTangent = null;
        }

        const rA = evalFaceAtEdgeT(fA, edgeCur, t, edgeTangent);
        const rB = evalFaceAtEdgeT(fB, edgeCur, t, edgeTangent);
        if (!rA || !rB) {
          // If any station cannot be evaluated on freeform surfaces, do not certify suppression
          return {
            continuity: 'UNKNOWN',
            adjacentSurfaceTypes,
            isSeamEdge,
            classificationCertified: false,
          };
        }
        validStations++;
        const dotVal = Math.max(-1, Math.min(1, dot3(rA.normal, rB.normal)));
        const angleDeg = (Math.acos(dotVal) * 180) / Math.PI;
        if (angleDeg > maxAngleDeg) maxAngleDeg = angleDeg;

        if (rA.curvatureAcross !== null && rB.curvatureAcross !== null) {
          curvStations++;
          const denom = Math.max(0.05, Math.abs(rA.curvatureAcross), Math.abs(rB.curvatureAcross));
          const jump = Math.abs(rA.curvatureAcross - rB.curvatureAcross) / denom;
          if (jump > maxCurvJumpRel) maxCurvJumpRel = jump;
        }
      }

      if (validStations === 0) {
        return { continuity: 'UNKNOWN', adjacentSurfaceTypes, isSeamEdge, classificationCertified: false };
      }

      // G0 sharp crease (> 3.0 deg max normal angle anywhere along edge)
      if (maxAngleDeg > 3.0) {
        return {
          continuity: 'G0',
          adjacentSurfaceTypes,
          isSeamEdge,
          classificationCertified: true,
          maxNormalAngleDeg: Number(maxAngleDeg.toFixed(4)),
        };
      }

      // Uncertain transition band (0.75 deg .. 3.0 deg): preserve conservatively!
      if (maxAngleDeg > 0.75) {
        return {
          continuity: 'UNKNOWN',
          adjacentSurfaceTypes,
          isSeamEdge,
          classificationCertified: false,
          maxNormalAngleDeg: Number(maxAngleDeg.toFixed(4)),
        };
      }

      // G1 tangent continuous all along edge (<= 0.75 deg everywhere)
      const isG2 = curvStations >= Math.ceil(validStations * 0.6) && maxCurvJumpRel <= 0.08;
      return {
        continuity: isG2 ? 'G2' : 'G1',
        adjacentSurfaceTypes,
        isSeamEdge,
        classificationCertified: true,
        maxNormalAngleDeg: Number(maxAngleDeg.toFixed(4)),
        ...(curvStations > 0 ? { curvatureJumpRel: Number(maxCurvJumpRel.toFixed(4)) } : {}),
      };
    } catch {
      return { continuity: 'UNKNOWN', adjacentSurfaceTypes, isSeamEdge, classificationCertified: false };
    } finally {
      safeDelete(edgeCur);
    }
  };

  const edgeIndex: SourceEdgeDescriptor[] = Array.from(edgeAccum.values()).map((e, edgeId) => {
    const cont = evalEdgeContinuity(e);
    return {
      edgeId,
      faceIds: Array.from(e.faceIds).sort((a, b) => a - b),
      p0: e.p0,
      p1: e.p1,
      pMid: e.pMid,
      curveType: e.curveType,
      continuity: cont.continuity,
      adjacentSurfaceTypes: cont.adjacentSurfaceTypes,
      isSeamEdge: cont.isSeamEdge,
      classificationCertified: cont.classificationCertified,
      ...(cont.maxNormalAngleDeg !== undefined ? { maxNormalAngleDeg: cont.maxNormalAngleDeg } : {}),
      ...(cont.curvatureJumpRel !== undefined ? { curvatureJumpRel: cont.curvatureJumpRel } : {}),
    };
  });

  for (const e of edgeAccum.values()) safeDelete(e.edgeShape);
  for (const f of seenFaces) safeDelete(f);

  // Merge split cylindrical faces sharing exact 3D B-Rep axis & radius
  const mergedCyls: Array<CylinderFeature & { angles: number[]; faceIds: number[] }> = [];
  for (const cyl of rawCylinders) {
    let matched = false;
    for (const target of mergedCyls) {
      if (Math.abs(dot3(cyl.axisDir, target.axisDir)) < 0.9998) continue;
      const perpDist = norm3(sub3(cyl.axisPoint, target.axisPoint));
      const tol = Math.max(0.03, 0.005 * Math.min(cyl.radius, target.radius));
      if (perpDist > tol || Math.abs(cyl.radius - target.radius) > tol) continue;
      if (cyl.isBore !== target.isBore) continue;
      const axialBridge = Math.max(0.35, Math.min(cyl.radius * 0.25, 2.5));
      if (cyl.sMax < target.sMin - axialBridge || cyl.sMin > target.sMax + axialBridge) continue;

      target.sMin = Math.min(target.sMin, cyl.sMin);
      target.sMax = Math.max(target.sMax, cyl.sMax);
      target.angles.push(...cyl.angles);
      target.angles.sort((a, b) => a - b);
      for (const fid of cyl.faceIds) {
        if (!target.faceIds.includes(fid)) target.faceIds.push(fid);
      }
      let maxGap = target.angles[0] + Math.PI * 2 - target.angles[target.angles.length - 1];
      for (let i = 1; i < target.angles.length; i++) {
        const g = target.angles[i] - target.angles[i - 1];
        if (g > maxGap) maxGap = g;
      }
      target.sweepRad = Math.max(0, Math.PI * 2 - maxGap);
      target.isFull = target.sweepRad >= (332 * Math.PI) / 180;
      target.isInterrupted = target.sweepRad < (332 * Math.PI) / 180;
      matched = true;
      break;
    }
    if (!matched) mergedCyls.push(cyl);
  }

  const cylinders: CylinderFeature[] = mergedCyls.map(({ angles: _a, ...rest }, idx) => ({
    ...rest,
    id: `cyl:${idx}`,
  }));

  const positions = Float64Array.from(posList);
  const indices = Uint32Array.from(idxList);
  const coneSubsetFaces = coneFaceIndices.map((fid) => faces[fid]);
  const cones: ConeFeature[] =
    coneSubsetFaces.length > 0
      ? extractConeFeatures(positions, indices, coneSubsetFaces).map((c, idx) => ({
          ...c,
          id: `cone:${idx}`,
          faceIds: (c.faceIds ?? []).map((subIdx) => coneFaceIndices[subIdx] ?? subIdx),
        }))
      : [];

  if (Number.isFinite(minX) && bounds[3] - bounds[0] <= 0) {
    bounds = [minX, minY, minZ, maxX, maxY, maxZ];
  }

  const rawMesh: RawMesh = {
    positions,
    indices,
    faces,
    faceBodyIds,
    bodyCount: Math.max(1, bodyCount),
    bounds,
    cylinders,
    cones,
    deflectionMm: effDefl,
  };

  return {
    rawMesh,
    bounds,
    featureRecords,
    unsupportedFaces: Array.from(new Set(unsupportedFaces)),
    edgeIndex,
  };
}

function matchProjectedSource(
  modelId: string,
  p0: Vec2,
  pMid: Vec2,
  p1: Vec2,
  projectedEdges: Array<{
    edgeId: number;
    faceIds: number[];
    p0: Vec2;
    pMid: Vec2;
    p1: Vec2;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  }>,
  tolMm: number,
  semantic: Semantic
): SourceRef {
  const qMinX = Math.min(p0[0], pMid[0], p1[0]) - tolMm;
  const qMaxX = Math.max(p0[0], pMid[0], p1[0]) + tolMm;
  const qMinY = Math.min(p0[1], pMid[1], p1[1]) - tolMm;
  const qMaxY = Math.max(p0[1], pMid[1], p1[1]) + tolMm;

  let bestEdgeId = -1;
  let bestFaces: number[] = [];
  let bestErr = tolMm;

  for (let i = 0; i < projectedEdges.length; i++) {
    const e = projectedEdges[i];
    if (e.maxX < qMinX || e.minX > qMaxX || e.maxY < qMinY || e.minY > qMaxY) continue;
    const dMid = Math.hypot(e.pMid[0] - pMid[0], e.pMid[1] - pMid[1]);
    if (dMid > tolMm) continue;
    const dDir = Math.max(
      Math.hypot(e.p0[0] - p0[0], e.p0[1] - p0[1]),
      Math.hypot(e.p1[0] - p1[0], e.p1[1] - p1[1])
    );
    const dRev = Math.max(
      Math.hypot(e.p0[0] - p1[0], e.p0[1] - p1[1]),
      Math.hypot(e.p1[0] - p0[0], e.p1[1] - p0[1])
    );
    const err = Math.max(dMid, Math.min(dDir, dRev));
    if (err <= bestErr) {
      bestErr = err;
      bestEdgeId = e.edgeId;
      bestFaces = e.faceIds;
    }
  }

  if (bestEdgeId >= 0) {
    return {
      modelId,
      bodyId: 'body:0',
      placementId: 'world',
      edgeId: `edge:${bestEdgeId}`,
      faceIds: bestFaces.map((f) => `face:${f}`),
      featureIds: [],
      sourceKind: semantic === 'OUTLINE' ? 'SILHOUETTE' : semantic === 'SECTION_CUT' ? 'CUT' : 'EDGE',
    };
  }
  return {
    modelId,
    bodyId: 'body:0',
    placementId: 'world',
    faceIds: [],
    featureIds: [],
    sourceKind: semantic === 'OUTLINE' ? 'SILHOUETTE' : semantic === 'SECTION_CUT' ? 'CUT' : 'EDGE',
    unresolvedReason: semantic === 'OUTLINE' ? 'hlr_apparent_silhouette' : 'hlr_projected_edge',
  };
}

function chooseArcSweepByMidpoint(
  evalAtAngle: (ang: number) => Vec2,
  a0: number,
  a1: number,
  pMid: Vec2
): number {
  const twoPi = Math.PI * 2;
  let ccw = ((a1 - a0) % twoPi + twoPi) % twoPi;
  if (ccw < 1e-7) ccw = twoPi;
  let cw = ccw - twoPi;
  if (Math.abs(cw) < 1e-7) cw = -twoPi;
  const mCcw = evalAtAngle(a0 + ccw * 0.5);
  const mCw = evalAtAngle(a0 + cw * 0.5);
  const dCcw = Math.hypot(mCcw[0] - pMid[0], mCcw[1] - pMid[1]);
  const dCw = Math.hypot(mCw[0] - pMid[0], mCw[1] - pMid[1]);
  return dCcw <= dCw ? ccw : cw;
}

function extractCurve2DFromHlrEdge(
  oc: any,
  edge: any,
  viewTol: number
): {
  curve2D: Curve2D;
  accuracy: Accuracy;
  p0: Vec2;
  pMid: Vec2;
  p1: Vec2;
} | null {
  try {
    oc.BRepLib.BuildCurve3d(edge, 1e-5, oc.GeomAbs_Shape.GeomAbs_C1, 14, 0);
  } catch {
    // edge may already carry 3D curve
  }
  const cur = new oc.BRepAdaptor_Curve(edge);
  try {
    const u0 = cur.FirstParameter();
    const u1 = cur.LastParameter();
    if (!Number.isFinite(u0) || !Number.isFinite(u1) || Math.abs(u1 - u0) <= 1e-9) return null;

    const reversed = edge.Orientation() === oc.TopAbs_Orientation.TopAbs_REVERSED;
    const ua = reversed ? u1 : u0;
    const ub = reversed ? u0 : u1;
    const uMid = (ua + ub) * 0.5;

    const gpA = cur.Value(ua);
    const gpMid = cur.Value(uMid);
    const gpB = cur.Value(ub);
    const p0: Vec2 = [gpA.X(), gpA.Y()];
    const pMid: Vec2 = [gpMid.X(), gpMid.Y()];
    const p1: Vec2 = [gpB.X(), gpB.Y()];
    safeDelete(gpA);
    safeDelete(gpMid);
    safeDelete(gpB);

    const cType = cur.GetType();
    if (cType === oc.GeomAbs_CurveType.GeomAbs_Line) {
      if (Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) < 1e-6) return null;
      const curve2D: Curve2D = { kind: 'LINE', a: p0, b: p1 };
      return { curve2D, accuracy: { kind: 'ANALYTIC' }, p0, pMid, p1 };
    }

    if (cType === oc.GeomAbs_CurveType.GeomAbs_Circle) {
      const gc = cur.Circle();
      const loc = gc.Location();
      const r = gc.Radius();
      const center: Vec2 = [loc.X(), loc.Y()];
      safeDelete(loc);
      safeDelete(gc);

      const isClosed = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) <= 1e-4 && Math.abs(ub - ua) > Math.PI * 1.9;
      if (isClosed) {
        const curve2D: Curve2D = { kind: 'CIRCLE', center, radius: r };
        return { curve2D, accuracy: { kind: 'ANALYTIC' }, p0, pMid, p1 };
      }

      const start = normalizeAngle0to2Pi(Math.atan2(p0[1] - center[1], p0[0] - center[0]));
      const endA = normalizeAngle0to2Pi(Math.atan2(p1[1] - center[1], p1[0] - center[0]));
      const sweep = chooseArcSweepByMidpoint(
        (ang) => [center[0] + r * Math.cos(ang), center[1] + r * Math.sin(ang)],
        start,
        endA,
        pMid
      );
      const curve2D: Curve2D = { kind: 'ARC', center, radius: r, start, sweep };
      return { curve2D, accuracy: { kind: 'ANALYTIC' }, p0, pMid, p1 };
    }

    if (cType === oc.GeomAbs_CurveType.GeomAbs_Ellipse) {
      const ge = cur.Ellipse();
      const loc = ge.Location();
      const xAxis = ge.XAxis();
      const xDir = xAxis.Direction();
      const center: Vec2 = [loc.X(), loc.Y()];
      const rx = ge.MajorRadius();
      const ry = ge.MinorRadius();
      const rotation = Math.atan2(xDir.Y(), xDir.X());
      safeDelete(xDir);
      safeDelete(xAxis);
      safeDelete(loc);
      safeDelete(ge);

      const cosR = Math.cos(rotation);
      const sinR = Math.sin(rotation);
      const aVec: Vec2 = [rx * cosR, rx * sinR];
      const bVec: Vec2 = [-ry * sinR, ry * cosR];

      const toLocalAng = (pt: Vec2): number => {
        const dx = pt[0] - center[0];
        const dy = pt[1] - center[1];
        const lx = dx * cosR + dy * sinR;
        const ly = -dx * sinR + dy * cosR;
        return normalizeAngle0to2Pi(Math.atan2(ly / Math.max(1e-9, ry), lx / Math.max(1e-9, rx)));
      };

      const isFull = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) <= 1e-4 && Math.abs(ub - ua) > Math.PI * 1.9;
      const start = isFull ? 0 : toLocalAng(p0);
      const sweep = isFull
        ? Math.PI * 2
        : chooseArcSweepByMidpoint(
            (ang) => [
              center[0] + aVec[0] * Math.cos(ang) + bVec[0] * Math.sin(ang),
              center[1] + aVec[1] * Math.cos(ang) + bVec[1] * Math.sin(ang),
            ],
            start,
            toLocalAng(p1),
            pMid
          );
      const curve2D: Curve2D = { kind: 'ELLIPTIC_ARC', center, a: aVec, b: bVec, start, sweep };
      return { curve2D, accuracy: { kind: 'ANALYTIC' }, p0, pMid, p1 };
    }

    if (cType === oc.GeomAbs_CurveType.GeomAbs_BSplineCurve) {
      const bs = cur.BSpline();
      try {
        const deg = bs.Degree();
        const nbP = bs.NbPoles();
        const nbK = bs.NbKnots();
        const control: Vec2[] = [];
        const weights: number[] = [];
        for (let i = 1; i <= nbP; i++) {
          const gp = bs.Pole(i);
          control.push([gp.X(), gp.Y()]);
          safeDelete(gp);
          weights.push(bs.Weight(i));
        }
        const knots: number[] = [];
        for (let i = 1; i <= nbK; i++) {
          const kv = bs.Knot(i);
          const mult = bs.Multiplicity(i);
          for (let m = 0; m < mult; m++) knots.push(kv);
        }
        const isClosed = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) <= 1e-4;
        const kFirst = knots[0];
        const kLast = knots[knots.length - 1];
        const uMin = Math.min(ua, ub);
        const uMax = Math.max(ua, ub);
        const fullSpanMatch = Math.abs(uMin - kFirst) <= 1e-4 && Math.abs(uMax - kLast) <= 1e-4;

        const curve2D: Curve2D = {
          kind: 'BSPLINE',
          degree: deg,
          knots,
          control: reversed && fullSpanMatch ? [...control].reverse() : control,
          weights: reversed && fullSpanMatch ? [...weights].reverse() : weights,
          domain: [uMin, uMax],
          periodic: false,
          closed: isClosed,
        };

        if (fullSpanMatch && !reversed) {
          const testEval = evalCurve2D(curve2D, 0.5);
          if (Math.hypot(testEval[0] - pMid[0], testEval[1] - pMid[1]) <= Math.max(0.05, viewTol)) {
            const sampled = sampleCurve2D(curve2D, viewTol);
            return { curve2D, accuracy: sampled.accuracy, p0, pMid, p1 };
          }
        }

        // Trimmed/reversed B-spline: sample directly from exact OCCT curve on [ua..ub] with bounded chord deviation
        const nSeg = Math.max(12, Math.min(64, nbP * 3));
        const sampledPts: Vec2[] = [];
        for (let i = 0; i <= nSeg; i++) {
          const u = ua + (i / nSeg) * (ub - ua);
          const gp = cur.Value(u);
          sampledPts.push([gp.X(), gp.Y()]);
          safeDelete(gp);
        }
        const polyCurve: Curve2D = { kind: 'POLYLINE', points: sampledPts, closed: isClosed };
        return {
          curve2D: polyCurve,
          accuracy: { kind: 'BOUNDED', maxDeviationMm: Math.max(0.005, Math.min(0.05, viewTol * 0.5)) },
          p0,
          pMid,
          p1,
        };
      } finally {
        safeDelete(bs);
      }
    }

    const nSeg = 24;
    const sampledPts: Vec2[] = [];
    for (let i = 0; i <= nSeg; i++) {
      const u = ua + (i / nSeg) * (ub - ua);
      const gp = cur.Value(u);
      sampledPts.push([gp.X(), gp.Y()]);
      safeDelete(gp);
    }
    const closed = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) <= 1e-4;
    return {
      curve2D: { kind: 'POLYLINE', points: sampledPts, closed },
      accuracy: { kind: 'BOUNDED', maxDeviationMm: Math.max(0.01, viewTol * 0.5) },
      p0,
      pMid,
      p1,
    };
  } finally {
    safeDelete(cur);
  }
}

function projectShapeWithHlr(
  oc: any,
  shape: any,
  modelId: string,
  edgeIndex: SourceEdgeDescriptor[],
  vf: ViewFrame,
  viewName: string,
  viewTol: number,
  includeHidden = true
): ProjectedPiece[] {
  const projectedEdges = edgeIndex.map((e) => {
    const a = proj2D(e.p0, vf);
    const m = proj2D(e.pMid, vf);
    const b = proj2D(e.p1, vf);
    return {
      edgeId: e.edgeId,
      faceIds: e.faceIds,
      continuity: e.continuity,
      isSeamEdge: e.isSeamEdge,
      classificationCertified: e.classificationCertified,
      p0: a,
      pMid: m,
      p1: b,
      minX: Math.min(a[0], m[0], b[0]),
      maxX: Math.max(a[0], m[0], b[0]),
      minY: Math.min(a[1], m[1], b[1]),
      maxY: Math.max(a[1], m[1], b[1]),
    };
  });
  const edgeDescriptorById = new Map<number, SourceEdgeDescriptor>();
  for (const e of edgeIndex) edgeDescriptorById.set(e.edgeId, e);

  const hlr = new oc.HLRBRep_Algo();
  let h2s: any = null;
  try {
    hlr.Add(shape, 0);
    const originP = new oc.gp_Pnt(vf.origin[0], vf.origin[1], vf.origin[2]);
    // OCCT HLRAlgo_Projector looks along -Z toward origin; OrthoLearn looks along +view_direction
    const zDir = new oc.gp_Dir(-vf.view_direction[0], -vf.view_direction[1], -vf.view_direction[2]);
    const xDir = new oc.gp_Dir(vf.right[0], vf.right[1], vf.right[2]);
    const ax2 = new oc.gp_Ax2(originP, zDir, xDir);
    const proj = new oc.HLRAlgo_Projector(ax2);
    hlr.Projector(proj);
    hlr.Update();
    hlr.Hide();
    safeDelete(proj);
    safeDelete(ax2);
    safeDelete(xDir);
    safeDelete(zDir);
    safeDelete(originP);

    h2s = new oc.HLRBRep_HLRToShape(hlr);

    const groups: Array<{
      compound: any;
      semantic: Semantic;
      visibility: Visibility;
      tag: string;
    }> = [
      { compound: h2s.VCompound(), semantic: 'SHARP', visibility: 'VISIBLE', tag: 'V' },
      { compound: h2s.OutLineVCompound(), semantic: 'OUTLINE', visibility: 'VISIBLE', tag: 'OV' },
      { compound: h2s.Rg1LineVCompound(), semantic: 'FILLET_BOUNDARY', visibility: 'VISIBLE', tag: 'G1V' },
      { compound: h2s.RgNLineVCompound(), semantic: 'PARAMETRIC_SEAM', visibility: 'VISIBLE', tag: 'GNV' },
    ];

    if (includeHidden) {
      groups.push(
        { compound: h2s.HCompound(), semantic: 'SHARP', visibility: 'HIDDEN', tag: 'H' },
        { compound: h2s.OutLineHCompound(), semantic: 'OUTLINE', visibility: 'HIDDEN', tag: 'OH' },
        { compound: h2s.Rg1LineHCompound(), semantic: 'FILLET_BOUNDARY', visibility: 'HIDDEN', tag: 'G1H' },
        { compound: h2s.RgNLineHCompound(), semantic: 'PARAMETRIC_SEAM', visibility: 'HIDDEN', tag: 'GNH' }
      );
    }

    const pieces: ProjectedPiece[] = [];
    let seq = 0;

    for (const grp of groups) {
      if (!grp.compound) continue;
      const exp = new oc.TopExp_Explorer(
        grp.compound,
        oc.TopAbs_ShapeEnum.TopAbs_EDGE,
        oc.TopAbs_ShapeEnum.TopAbs_SHAPE
      );
      try {
        while (exp.More()) {
          const edge = oc.TopoDS.Edge(exp.Current());
          try {
            const parsed = extractCurve2DFromHlrEdge(oc, edge, viewTol);
            if (parsed) {
              const source = matchProjectedSource(
                modelId,
                parsed.p0,
                parsed.pMid,
                parsed.p1,
                projectedEdges,
                Math.max(0.15, viewTol * 4),
                grp.semantic
              );
              const lengthMm = curve2DLength(parsed.curve2D);
              if (lengthMm > 1e-6) {
                const matchedNum =
                  source.edgeId !== undefined ? Number(source.edgeId.slice(source.edgeId.lastIndexOf(':') + 1)) : NaN;
                const desc = Number.isFinite(matchedNum) ? edgeDescriptorById.get(matchedNum) : undefined;
                const isHlrSilhouette = grp.tag === 'OV' || grp.tag === 'OH';
                const isHlrRg1 = grp.tag === 'G1V' || grp.tag === 'G1H';
                const isHlrRgN = grp.tag === 'GNV' || grp.tag === 'GNH';

                // Independent semantic / role / continuity / certification triad
                let semantic: Semantic = grp.semantic;
                let geometryRole: GeometryRole = 'SHARP_EDGE';
                let continuity: TangentEdgeMetadata['continuity'] = desc?.continuity ?? 'UNKNOWN';
                let classificationCertified = desc?.classificationCertified ?? false;
                let isSilhouette = isHlrSilhouette;
                let isTrueGeometricBoundary = false;

                if (isHlrSilhouette) {
                  // Authentic apparent contour from OCCT OutLine*Compound: NEVER suppress as tangent!
                  semantic = 'OUTLINE';
                  geometryRole = 'SILHOUETTE';
                  isSilhouette = true;
                  isTrueGeometricBoundary = true;
                  classificationCertified = true;
                } else if (isHlrRgN) {
                  // Parametric / CN seam edge: verify tangential discontinuity via B-Rep continuity!
                  semantic = 'PARAMETRIC_SEAM';
                  geometryRole = 'SEAM_EDGE';
                  if (desc?.continuity === 'G0' && desc.classificationCertified) {
                    // Genuine G0 crease accidentally listed in RgN -> promote to SHARP_EDGE!
                    semantic = 'SHARP';
                    geometryRole = 'SHARP_EDGE';
                    isTrueGeometricBoundary = true;
                    classificationCertified = true;
                  } else if (desc?.classificationCertified && (desc.continuity === 'G1' || desc.continuity === 'G2')) {
                    continuity = desc.continuity;
                    classificationCertified = true;
                  } else {
                    continuity = desc?.continuity ?? 'UNKNOWN';
                    classificationCertified = false;
                  }
                } else if (isHlrRg1) {
                  // OCCT Rg1Line*Compound: G1 smooth transition (fillet/blend tangent edge)
                  if (desc?.continuity === 'G0' && desc.classificationCertified) {
                    // Disprove Rg1 tag if B-Rep shows sharp crease > 3 deg
                    semantic = 'SHARP';
                    geometryRole = 'SHARP_EDGE';
                    continuity = 'G0';
                    isTrueGeometricBoundary = true;
                    classificationCertified = true;
                  } else {
                    semantic = 'FILLET_BOUNDARY';
                    geometryRole = 'TANGENT_EDGE';
                    continuity = desc?.continuity === 'G2' ? 'G2' : 'G1';
                    // OCCT HLR Rg1LineV/H is an exact B-Rep G1 classification; keep uncertain ONLY if B-Rep flagged UNKNOWN (borderline angle)
                    classificationCertified = desc ? desc.classificationCertified !== false : true;
                    isTrueGeometricBoundary = false;
                  }
                } else {
                  // VCompound / HCompound:
                  // - Certified G1/G2 periodic cylinder/cone seams and coplanar PLANE-PLANE split diagonals
                  //   MUST be tagged SEAM_EDGE (never SHARP_EDGE or false SILHOUETTE).
                  // - Smooth G1/G2 non-seam edges remaining in VCompound/HCompound are view-dependent
                  //   silhouettes / horizon boundaries — preserve them while keeping true continuity.
                  if (desc?.isSeamEdge && desc.classificationCertified && (desc.continuity === 'G1' || desc.continuity === 'G2')) {
                    semantic = 'PARAMETRIC_SEAM';
                    geometryRole = 'SEAM_EDGE';
                    continuity = desc.continuity;
                    classificationCertified = true;
                    isSilhouette = false;
                    isTrueGeometricBoundary = false;
                  } else if (desc?.classificationCertified && (desc.continuity === 'G1' || desc.continuity === 'G2') && !desc.isSeamEdge) {
                    semantic = 'OUTLINE';
                    geometryRole = 'SILHOUETTE';
                    continuity = desc.continuity;
                    classificationCertified = true;
                    isSilhouette = true;
                    isTrueGeometricBoundary = true;
                  } else {
                    semantic = 'SHARP';
                    geometryRole = 'SHARP_EDGE';
                    continuity = desc?.continuity ?? 'G0';
                    classificationCertified = desc ? desc.classificationCertified !== false : true;
                    isTrueGeometricBoundary = true;
                  }
                }

                const visState: VisibilityState =
                  grp.visibility === 'VISIBLE'
                    ? 'VISIBLE'
                    : grp.visibility === 'HIDDEN'
                      ? 'HIDDEN'
                      : 'UNCERTAIN';

                const tangentMeta: TangentEdgeMetadata = {
                  ...(source.edgeId ? { sourceEdgeId: source.edgeId } : {}),
                  sourceFaceIds: [...source.faceIds],
                  geometryRole,
                  visibility: visState,
                  continuity,
                  classificationCertified,
                  isSilhouette,
                  isTrueGeometricBoundary,
                };

                const trackId = deterministicId(`${viewName}:${grp.tag}`, [
                  source.edgeId ?? seq,
                  parsed.curve2D.kind,
                  parsed.p0[0].toFixed(3),
                  parsed.p0[1].toFixed(3),
                  seq++,
                ]);
                pieces.push({
                  id: trackId,
                  trackId,
                  source,
                  geometry: [parsed.curve2D],
                  visibility: grp.visibility,
                  semantic,
                  coverage: { state: 'UNIQUE', by: [] },
                  accuracy: parsed.accuracy,
                  geometryBackend: 'OCCT',
                  visibilityBackend: 'OCCT',
                  visibilityEvidence: `occt_hlr_${grp.tag}`,
                  hlrTag: grp.tag,
                  tangentMeta,
                  protectedBoundary: isSilhouette || (isTrueGeometricBoundary && semantic === 'OUTLINE'),
                  protectedOpening: false,
                  lengthMm,
                });
              }
            }
          } finally {
            safeDelete(edge);
          }
          exp.Next();
        }
      } finally {
        safeDelete(exp);
        safeDelete(grp.compound);
      }
    }

    return pieces;
  } finally {
    safeDelete(h2s);
    safeDelete(hlr);
  }
}

function rayParitySolidBeforePlane(
  rawMesh: RawMesh,
  vf: ViewFrame,
  offsetMm: number,
  uQuery: number,
  vQuery: number
): boolean {
  const pos = rawMesh.positions;
  const idx = rawMesh.indices;
  const triCount = idx.length / 3;
  // Slightly deterministic irrational perturbation avoids hitting triangle boundary vertices
  const qx = uQuery + 1.137e-4;
  const qy = vQuery - 1.719e-4;
  let hitsBeforePlane = 0;

  for (let t = 0; t < triCount; t++) {
    const i0 = idx[t * 3] * 3;
    const i1 = idx[t * 3 + 1] * 3;
    const i2 = idx[t * 3 + 2] * 3;

    const a: Vec3 = [pos[i0], pos[i0 + 1], pos[i0 + 2]];
    const b: Vec3 = [pos[i1], pos[i1 + 1], pos[i1 + 2]];
    const c: Vec3 = [pos[i2], pos[i2 + 1], pos[i2 + 2]];

    const da = sub3(a, vf.origin);
    const db = sub3(b, vf.origin);
    const dc = sub3(c, vf.origin);

    const ax = dot3(da, vf.right), ay = dot3(da, vf.up), az = dot3(da, vf.view_direction);
    const bx = dot3(db, vf.right), by = dot3(db, vf.up), bz = dot3(db, vf.view_direction);
    const cx = dot3(dc, vf.right), cy = dot3(dc, vf.up), cz = dot3(dc, vf.view_direction);

    if (Math.min(az, bz, cz) > offsetMm - 1e-4) continue;
    if (Math.max(ax, bx, cx) < qx || Math.min(ax, bx, cx) > qx) continue;
    if (Math.max(ay, by, cy) < qy || Math.min(ay, by, cy) > qy) continue;

    const area2 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area2) <= 1e-9) continue;

    const s = area2 > 0 ? 1 : -1;
    const e0 = ((bx - qx) * (cy - qy) - (by - qy) * (cx - qx)) * s;
    const e1 = ((cx - qx) * (ay - qy) - (cy - qy) * (ax - qx)) * s;
    const e2 = ((ax - qx) * (by - qy) - (ay - qy) * (bx - qx)) * s;
    if (e0 >= 0 && e1 >= 0 && e2 >= 0) {
      const zHit = (e0 * az + e1 * bz + e2 * cz) / Math.abs(area2);
      if (zHit < offsetMm - 1e-4) {
        hitsBeforePlane++;
      }
    }
  }
  return hitsBeforePlane % 2 === 1;
}

async function handleImport(payload: {
  handleId?: string;
  stepBytes: Uint8Array;
  filename: string;
  deflectionMm?: number;
}) {
  const oc = await getOc();
  const bytes = payload.stepBytes instanceof Uint8Array ? payload.stepBytes : new Uint8Array(payload.stepBytes);
  if (!bytes.length) throw new Error('Empty STEP payload');

  const sourceUnitDetected = detectStepUnitString(bytes);
  const fsPath = `/import_${Date.now()}_${++handleSeq}.step`;
  oc.FS.writeFile(fsPath, bytes);
  const reader = new oc.STEPControl_Reader();
  let shape: any = null;
  try {
    oc.Interface_Static.SetCVal('xstep.cascade.unit', 'MM');
    const status = reader.ReadFile(fsPath);
    if (status !== oc.IFSelect_ReturnStatus.IFSelect_RetDone) {
      throw new Error('Failed to read STEP file in OpenCASCADE');
    }
    const nbRoots = reader.NbRootsForTransfer();
    if (nbRoots <= 0) throw new Error('STEP file has zero transferable roots');
    reader.TransferRoots();
    if (reader.NbShapes() <= 0) throw new Error('STEP transfer produced no shapes');
    shape = reader.OneShape();
    if (!shape || shape.IsNull()) throw new Error('Transferred STEP shape is null');
  } finally {
    safeDelete(reader);
    try {
      oc.FS.unlink(fsPath);
    } catch {
      // ignore unlink error
    }
  }

  const extracted = extractTriangulationAndBrep(oc, shape, payload.deflectionMm ?? 0);
  const handleId = payload.handleId || `occt_${++handleSeq}`;
  const prev = models.get(handleId);
  if (prev) safeDelete(prev.shape);
  models.set(handleId, {
    handleId,
    shape,
    bounds: extracted.bounds,
    rawMesh: extracted.rawMesh,
    edgeIndex: extracted.edgeIndex,
    featureRecords: extracted.featureRecords,
    unsupportedFaces: extracted.unsupportedFaces,
    sourceUnitDetected,
  });

  return {
    handleId,
    rawMesh: extracted.rawMesh,
    bounds: extracted.bounds,
    units: 'mm' as const,
    sourceUnitDetected,
    featureRecords: extracted.featureRecords,
    unsupportedFaces: extracted.unsupportedFaces,
    bodyCount: extracted.rawMesh.bodyCount,
    edgeIndex: extracted.edgeIndex,
  };
}

async function handlePrepare(payload: { handleId: string }) {
  const entry = models.get(payload.handleId);
  if (!entry) throw new Error(`Unknown model handle: ${payload.handleId}`);
  return {
    handleId: entry.handleId,
    edgeCount: entry.edgeIndex.length,
    faceCount: entry.rawMesh.faces.length,
  };
}

async function handleProject(payload: {
  handleId: string;
  vf: ViewFrame;
  viewName: string;
  deflectionMm: number;
  includeHidden?: boolean;
}) {
  const oc = await getOc();
  const entry = models.get(payload.handleId);
  if (!entry) throw new Error(`Unknown model handle: ${payload.handleId}`);
  const pieces = projectShapeWithHlr(
    oc,
    entry.shape,
    entry.handleId,
    entry.edgeIndex,
    payload.vf,
    payload.viewName,
    payload.deflectionMm,
    payload.includeHidden !== false
  );
  return { pieces };
}

function mapOcctSurfaceType(oc: any, st: any): MeshFaceInfo['surface_type'] {
  const S = oc.GeomAbs_SurfaceType;
  if (st === S.GeomAbs_Plane) return 'plane';
  if (st === S.GeomAbs_Cylinder) return 'cylinder';
  if (st === S.GeomAbs_Cone) return 'cone';
  if (st === S.GeomAbs_Sphere) return 'sphere';
  if (st === S.GeomAbs_Torus) return 'torus';
  if (st === S.GeomAbs_BSplineSurface || st === S.GeomAbs_BezierSurface) return 'bspline';
  return 'other';
}

async function handleFaceFrame(payload: {
  handleId: string;
  faceId: number;
  pointWorld: Vec3;
}) {
  const oc = await getOc();
  const entry = models.get(payload.handleId);
  if (!entry) throw new Error(`Unknown model handle: ${payload.handleId}`);
  const fExp = new oc.TopExp_Explorer(
    entry.shape,
    oc.TopAbs_ShapeEnum.TopAbs_FACE,
    oc.TopAbs_ShapeEnum.TopAbs_SHAPE
  );
  const seen: any[] = [];
  let targetFace: any = null;
  try {
    let idx = 0;
    while (fExp.More()) {
      const f = oc.TopoDS.Face(fExp.Current());
      let dup = false;
      for (const prev of seen) {
        if (f.IsSame(prev)) {
          dup = true;
          break;
        }
      }
      if (dup) {
        safeDelete(f);
        fExp.Next();
        continue;
      }
      seen.push(f);
      if (idx === payload.faceId) {
        targetFace = f;
        break;
      }
      idx++;
      fExp.Next();
    }
    if (!targetFace) {
      return {
        valid: false,
        warning: `Faccia #${payload.faceId} non trovata nel B-Rep corrente.`,
        normal: null as Vec3 | null,
        surfaceType: 'other' as MeshFaceInfo['surface_type'],
        isUnstable: true,
      };
    }

    const surf = new oc.BRepAdaptor_Surface(targetFace, true);
    try {
      const surfaceType = mapOcctSurfaceType(oc, surf.GetType());
      const isPlane = surfaceType === 'plane';
      let uMid = (surf.FirstUParameter() + surf.LastUParameter()) * 0.5;
      let vMid = (surf.FirstVParameter() + surf.LastVParameter()) * 0.5;

      // For curved faces, evaluate normal at nearest parameter to picked point when possible
      if (!isPlane) {
        try {
          const bSurf = new oc.BRep_Tool().Surface(targetFace);
          if (bSurf) {
            const qp = new oc.gp_Pnt(payload.pointWorld[0], payload.pointWorld[1], payload.pointWorld[2]);
            const proj = new oc.GeomAPI_ProjectPointOnSurf(qp, bSurf);
            if (proj.NbPoints() > 0) {
              const outU = { current: 0 };
              const outV = { current: 0 };
              if (typeof proj.LowerDistanceParameters === 'function') {
                proj.LowerDistanceParameters(outU, outV);
                uMid = outU.current;
                vMid = outV.current;
              }
            }
            safeDelete(proj);
            safeDelete(qp);
          }
        } catch {
          // keep parameter midpoint fallback
        }
      }

      const gf = new oc.BRepGProp_Face(targetFace);
      const gp = new oc.gp_Pnt();
      const gn = new oc.gp_Vec();
      let normal: Vec3 | null = null;
      try {
        gf.Normal(uMid, vMid, gp, gn);
        const len = Math.hypot(gn.X(), gn.Y(), gn.Z());
        if (len > 1e-9) {
          normal = [gn.X() / len, gn.Y() / len, gn.Z() / len];
        }
      } finally {
        safeDelete(gp);
        safeDelete(gn);
        safeDelete(gf);
      }

      return {
        valid: Boolean(normal),
        normal,
        surfaceType,
        isUnstable: !isPlane,
        warning: isPlane
          ? undefined
          : `Faccia curva (${surfaceType}): la normale dipende dal punto selezionato.`,
      };
    } finally {
      safeDelete(surf);
    }
  } finally {
    safeDelete(fExp);
    for (const f of seen) safeDelete(f);
  }
}

async function handleSection(payload: {
  handleId: string;
  teaching: TeachingFrame;
  vf: ViewFrame;
  offsetMm: number;
  deflectionMm: number;
}) {
  const oc = await getOc();
  const entry = models.get(payload.handleId);
  if (!entry) throw new Error(`Unknown model handle: ${payload.handleId}`);

  const { vf, teaching, offsetMm } = payload;
  const maxDim = Math.max(
    entry.bounds[3] - entry.bounds[0],
    entry.bounds[4] - entry.bounds[1],
    entry.bounds[5] - entry.bounds[2],
    10
  );
  const span = maxDim * 3 + Math.abs(offsetMm) + 200;
  const planePt = add3(vf.origin, mul3(vf.view_direction, offsetMm));
  const sectionWarnings: string[] = [];

  // Single-plane half-space cutter in local coordinates oriented along vf
  const pLo = new oc.gp_Pnt(-span, -span, -span);
  const pHi = new oc.gp_Pnt(span, span, 0);
  const boxMaker = new oc.BRepPrimAPI_MakeBox(pLo, pHi);
  const localBox = boxMaker.Shape();
  safeDelete(pLo);
  safeDelete(pHi);
  safeDelete(boxMaker);

  const worldAx3 = new oc.gp_Ax3(
    new oc.gp_Pnt(0, 0, 0),
    new oc.gp_Dir(0, 0, 1),
    new oc.gp_Dir(1, 0, 0)
  );
  const targetOrigin = new oc.gp_Pnt(planePt[0], planePt[1], planePt[2]);
  const targetZ = new oc.gp_Dir(vf.view_direction[0], vf.view_direction[1], vf.view_direction[2]);
  const targetX = new oc.gp_Dir(vf.right[0], vf.right[1], vf.right[2]);
  const cutAx3 = new oc.gp_Ax3(targetOrigin, targetZ, targetX);
  const trsf = new oc.gp_Trsf();
  trsf.SetDisplacement(worldAx3, cutAx3);

  const transformer = new oc.BRepBuilderAPI_Transform(localBox, trsf, true, false);
  const cutter = transformer.Shape();
  safeDelete(transformer);
  safeDelete(trsf);
  safeDelete(cutAx3);
  safeDelete(targetOrigin);
  safeDelete(targetZ);
  safeDelete(targetX);
  safeDelete(worldAx3);
  safeDelete(localBox);

  const cutApi = new oc.BRepAlgoAPI_Cut(entry.shape, cutter);
  safeDelete(cutter);

  let cutShape: any = null;
  try {
    if (!cutApi.IsDone()) {
      throw new Error('OCCT BRepAlgoAPI_Cut fallito per sezione piana singola');
    }
    cutShape = cutApi.Shape();
    if (!cutShape || cutShape.IsNull()) {
      throw new Error('La sezione piana OCCT ha prodotto una geometria vuota');
    }
  } finally {
    safeDelete(cutApi);
  }

  const cutExtracted = extractTriangulationAndBrep(oc, cutShape, payload.deflectionMm);

  // Build section MeshData in TEACHING_FRAME & classify true cut cap faces vs untouched coplanar exterior faces (Q24)
  const capOutwardNormal = mul3(vf.view_direction, -1);
  const secPositions: number[] = [];
  const secIndices: number[] = [];
  const secFaces: MeshFaceInfo[] = [];
  const cutSegs2D: Array<{ a: Vec2; b: Vec2; bodyId: number }> = [];
  const cutPolys2D: CutPolygon2D[] = [];
  let capFacesCount = 0;

  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;

  const cutFaceExp = new oc.TopExp_Explorer(
    cutShape,
    oc.TopAbs_ShapeEnum.TopAbs_FACE,
    oc.TopAbs_ShapeEnum.TopAbs_SHAPE
  );
  const seenCutFaces: any[] = [];
  const rawMeshCut = cutExtracted.rawMesh;
  let faceIdx = 0;

  try {
    while (cutFaceExp.More()) {
      const f = oc.TopoDS.Face(cutFaceExp.Current());
      let dup = false;
      for (const prev of seenCutFaces) {
        if (f.IsSame(prev)) {
          dup = true;
          break;
        }
      }
      if (dup) {
        safeDelete(f);
        cutFaceExp.Next();
        continue;
      }
      seenCutFaces.push(f);

      const fMesh = rawMeshCut.faces[faceIdx];
      const fBodyId = rawMeshCut.faceBodyIds[faceIdx] ?? 0;
      faceIdx++;

      let isRealCutCap = false;
      let isHatch2DCap = false;
      let detectedCapNormal: Vec3 = capOutwardNormal;
      const surf = new oc.BRepAdaptor_Surface(f, true);
      try {
        if (surf.GetType() === oc.GeomAbs_SurfaceType.GeomAbs_Plane && fMesh && fMesh.last >= fMesh.first) {
          const pl = surf.Plane();
          const loc = pl.Location();
          const pLoc: Vec3 = [loc.X(), loc.Y(), loc.Z()];
          safeDelete(loc);
          safeDelete(pl);

          // Sample outward normal of this face
          let fNorm: Vec3 = [0, 0, 0];
          try {
            const gf = new oc.BRepGProp_Face(f);
            const gp = new oc.gp_Pnt();
            const gn = new oc.gp_Vec();
            gf.Normal(
              (surf.FirstUParameter() + surf.LastUParameter()) * 0.5,
              (surf.FirstVParameter() + surf.LastVParameter()) * 0.5,
              gp,
              gn
            );
            const nLen = Math.hypot(gn.X(), gn.Y(), gn.Z()) || 1;
            fNorm = [gn.X() / nLen, gn.Y() / nLen, gn.Z() / nLen];
            safeDelete(gp);
            safeDelete(gn);
            safeDelete(gf);
          } catch {
            // fallback using triangle normal below
          }

          const findLargestTriCenter = (targetVf: ViewFrame): { area: number; u: number; v: number; cent: Vec3 } => {
            let bestArea = -1;
            let u = 0;
            let v = 0;
            let cent: Vec3 = [0, 0, 0];
            for (let t = fMesh.first; t <= fMesh.last; t++) {
              const i0 = rawMeshCut.indices[t * 3] * 3;
              const i1 = rawMeshCut.indices[t * 3 + 1] * 3;
              const i2 = rawMeshCut.indices[t * 3 + 2] * 3;
              const pA: Vec3 = [rawMeshCut.positions[i0], rawMeshCut.positions[i0 + 1], rawMeshCut.positions[i0 + 2]];
              const pB: Vec3 = [rawMeshCut.positions[i1], rawMeshCut.positions[i1 + 1], rawMeshCut.positions[i1 + 2]];
              const pC: Vec3 = [rawMeshCut.positions[i2], rawMeshCut.positions[i2 + 1], rawMeshCut.positions[i2 + 2]];
              const area = norm3(cross3(sub3(pB, pA), sub3(pC, pA)));
              if (area > bestArea) {
                bestArea = area;
                cent = [(pA[0] + pB[0] + pC[0]) / 3, (pA[1] + pB[1] + pC[1]) / 3, (pA[2] + pB[2] + pC[2]) / 3];
                const uv = proj2D(cent, targetVf);
                u = uv[0];
                v = uv[1];
              }
            }
            return { area: bestArea, u, v, cent };
          };

          const distToPlane = Math.abs(dot3(sub3(pLoc, planePt), vf.view_direction));
          if (distToPlane <= 0.05 && dot3(fNorm, capOutwardNormal) >= 0.995) {
            const best = findLargestTriCenter(vf);
            if (best.area > 1e-6 && rayParitySolidBeforePlane(entry.rawMesh, vf, offsetMm, best.u, best.v)) {
              isRealCutCap = true;
              isHatch2DCap = true;
              detectedCapNormal = capOutwardNormal;
            }
          }
        }
      } finally {
        safeDelete(surf);
      }

      if (isRealCutCap) capFacesCount++;

      if (fMesh && fMesh.last >= fMesh.first) {
        const triStart = secIndices.length / 3;
        for (let t = fMesh.first; t <= fMesh.last; t++) {
          const i0 = rawMeshCut.indices[t * 3] * 3;
          const i1 = rawMeshCut.indices[t * 3 + 1] * 3;
          const i2 = rawMeshCut.indices[t * 3 + 2] * 3;
          const pts3: Vec3[] = [
            [rawMeshCut.positions[i0], rawMeshCut.positions[i0 + 1], rawMeshCut.positions[i0 + 2]],
            [rawMeshCut.positions[i1], rawMeshCut.positions[i1 + 1], rawMeshCut.positions[i1 + 2]],
            [rawMeshCut.positions[i2], rawMeshCut.positions[i2 + 1], rawMeshCut.positions[i2 + 2]],
          ];
          const baseV = secPositions.length / 3;
          for (const p of pts3) {
            const tp = worldToTeaching(p, teaching);
            secPositions.push(tp[0], tp[1], tp[2]);
            if (tp[0] < minX) minX = tp[0];
            if (tp[1] < minY) minY = tp[1];
            if (tp[2] < minZ) minZ = tp[2];
            if (tp[0] > maxX) maxX = tp[0];
            if (tp[1] > maxY) maxY = tp[1];
            if (tp[2] > maxZ) maxZ = tp[2];
          }
          secIndices.push(baseV, baseV + 1, baseV + 2);
        }
        secFaces.push({
          id: secFaces.length,
          first_triangle: triStart,
          triangle_count: secIndices.length / 3 - triStart,
          planar_normal: isRealCutCap ? dirWorldToTeaching(detectedCapNormal, teaching) : null,
          is_cap: isRealCutCap,
        });
      }

      if (isHatch2DCap) {
        const faceSegs: Array<{ a: Vec2; b: Vec2; bodyId: number }> = [];
        const edgeExp = new oc.TopExp_Explorer(
          f,
          oc.TopAbs_ShapeEnum.TopAbs_EDGE,
          oc.TopAbs_ShapeEnum.TopAbs_SHAPE
        );
        try {
          while (edgeExp.More()) {
            const e = oc.TopoDS.Edge(edgeExp.Current());
            try {
              const cur = new oc.BRepAdaptor_Curve(e);
              try {
                const u0 = cur.FirstParameter();
                const u1 = cur.LastParameter();
                const ct = cur.GetType();
                const nSteps = ct === oc.GeomAbs_CurveType.GeomAbs_Line ? 1 : 32;
                let prev2: Vec2 | null = null;
                for (let s = 0; s <= nSteps; s++) {
                  const u = u0 + (s / nSteps) * (u1 - u0);
                  const gp = cur.Value(u);
                  const pt2 = proj2D([gp.X(), gp.Y(), gp.Z()], vf);
                  safeDelete(gp);
                  if (prev2 && Math.hypot(pt2[0] - prev2[0], pt2[1] - prev2[1]) > 1e-5) {
                    faceSegs.push({ a: prev2, b: pt2, bodyId: fBodyId });
                    cutSegs2D.push({ a: prev2, b: pt2, bodyId: fBodyId });
                  }
                  prev2 = pt2;
                }
              } finally {
                safeDelete(cur);
              }
            } finally {
              safeDelete(e);
            }
            edgeExp.Next();
          }
        } finally {
          safeDelete(edgeExp);
        }
        const polys = reconstructClosedLoops2D(faceSegs);
        for (const p of polys) {
          cutPolys2D.push({ outer: p.outer, holes: p.holes, bodyId: fBodyId });
        }
      }

      cutFaceExp.Next();
    }
  } finally {
    safeDelete(cutFaceExp);
    for (const f of seenCutFaces) safeDelete(f);
  }

  // Visible HLR of the cut solid (ISO 128-40 omits hidden lines behind section plane)
  const pieces = projectShapeWithHlr(
    oc,
    cutShape,
    `${entry.handleId}:sec`,
    cutExtracted.edgeIndex,
    vf,
    'SECTION',
    payload.deflectionMm,
    false
  );

  const secDisplay =
    secPositions.length > 0
      ? extractDisplayEdges3D(oc, cutShape, teaching, Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1))
      : null;
  if (secDisplay) {
    const capFaceIds = new Set(secFaces.filter((f) => f.is_cap).map((f) => f.id));
    if (capFaceIds.size > 0) {
      let delta = 0;
      const counts = { ...secDisplay.report.countsByKind };
      for (const e of secDisplay.edges) {
        if (
          e.sourceFaceIds.some((fid) => capFaceIds.has(fid)) &&
          e.kind !== 'DEGENERATE' &&
          e.kind !== 'INTERNAL_SPLIT' &&
          e.kind !== 'PERIODIC_SEAM'
        ) {
          counts[e.kind] = Math.max(0, (counts[e.kind] ?? 0) - 1);
          if (counts[e.kind] === 0) delete counts[e.kind];
          e.kind = 'SECTION_BOUNDARY';
          e.visibleByDefault = true;
          counts.SECTION_BOUNDARY = (counts.SECTION_BOUNDARY ?? 0) + 1;
          delta++;
        }
      }
      if (delta > 0) {
        secDisplay.report.countsByKind = counts;
        secDisplay.report.displayedStaticEdgeCount = secDisplay.edges.filter(
          (e) => e.visibleByDefault && e.points.length >= 2
        ).length;
      }
    }
  }

  // Release temporary cutShape immediately after extracting mesh/loops/HLR/display edges
  safeDelete(cutShape);

  const sectionMesh: MeshData =
    secPositions.length === 0
      ? {
          coordinate_frame: 'TEACHING_FRAME',
          units: 'mm',
          positions: [],
          indices: [],
          faces: [],
          bounds: [0, 0, 0, 0, 0, 0],
          deflection_mm: cutExtracted.rawMesh.deflectionMm ?? 0.12,
        }
      : {
          coordinate_frame: 'TEACHING_FRAME',
          units: 'mm',
          positions: secPositions,
          indices: secIndices,
          faces: secFaces,
          bounds: [minX, minY, minZ, maxX, maxY, maxZ],
          deflection_mm: cutExtracted.rawMesh.deflectionMm ?? 0.12,
          ...(secDisplay
            ? { display_edges: secDisplay.edges, display_geometry_report: secDisplay.report }
            : {}),
        };

  if (capFacesCount === 0) {
    sectionWarnings.push('Il piano di sezione non interseca materiale solido.');
  }

  return {
    sectionMesh,
    cutPolygons2D: cutPolys2D,
    cutSegments2D: cutSegs2D,
    sectionValidation: {
      isSolidValid: secPositions.length > 0 && secFaces.length > 0,
      capFacesCount,
      bodyCount: cutExtracted.rawMesh.bodyCount ?? 1,
      warnings: sectionWarnings,
    },
    pieces,
  };
}

/**
 * True OCCT B-Rep concurrent-plane (aligned) section per ISO 128-3 / ISO 5456-2:
 *   1. Splits entry.shape along intersectionAxis3D into two disjoint subdomains using bounded half-space boxes.
 *      Plane 1 only cuts subdomain 1 (x1 <= 0); Plane 2 only cuts subdomain 2 (x2 >= 0).
 *   2. Rigidly rotates subdomain 2 around intersectionAxis3D via gp_Trsf::SetRotation by revolveAngleRad
 *      so cut face 2 is coplanar and continuous with cut face 1.
 *   3. Extracts true B-Rep cap faces, closed 2D loops, exact areas, and lengths for BOTH planes.
 *   4. Runs exact HLRBRep_Algo projection on the aligned compound along projectionDirection (vf).
 */
async function handleConcurrentSection(payload: {
  handleId: string;
  teaching: TeachingFrame;
  vf: ViewFrame;
  definition: import('../types.ts').ConcurrentSectionDefinition;
  deflectionMm: number;
}) {
  const oc = await getOc();
  const entry = models.get(payload.handleId);
  if (!entry) throw new Error(`Unknown model handle: ${payload.handleId}`);

  const { vf, teaching, definition } = payload;
  const maxDim = Math.max(
    entry.bounds[3] - entry.bounds[0],
    entry.bounds[4] - entry.bounds[1],
    entry.bounds[5] - entry.bounds[2],
    10
  );
  const span = maxDim * 3 + 200;
  const hingeOrigin = definition.intersectionAxis3D.origin;
  const hingeDirRaw = definition.intersectionAxis3D.direction;
  const hdLen = norm3(hingeDirRaw) || 1;
  const hingeDir: Vec3 = [hingeDirRaw[0] / hdLen, hingeDirRaw[1] / hdLen, hingeDirRaw[2] / hdLen];

  const makeOrientedBox = (
    xMin: number,
    xMax: number,
    yMin: number,
    yMax: number,
    zMin: number,
    zMax: number,
    origin: Vec3,
    xDir: Vec3,
    zDir: Vec3
  ) => {
    const pLo = new oc.gp_Pnt(xMin, yMin, zMin);
    const pHi = new oc.gp_Pnt(xMax, yMax, zMax);
    const boxMaker = new oc.BRepPrimAPI_MakeBox(pLo, pHi);
    const localBox = boxMaker.Shape();
    safeDelete(pLo);
    safeDelete(pHi);
    safeDelete(boxMaker);

    const wOrig = new oc.gp_Pnt(0, 0, 0);
    const wZ = new oc.gp_Dir(0, 0, 1);
    const wX = new oc.gp_Dir(1, 0, 0);
    const worldAx3 = new oc.gp_Ax3(wOrig, wZ, wX);

    const tOrig = new oc.gp_Pnt(origin[0], origin[1], origin[2]);
    const tZ = new oc.gp_Dir(zDir[0], zDir[1], zDir[2]);
    const tX = new oc.gp_Dir(xDir[0], xDir[1], xDir[2]);
    const targetAx3 = new oc.gp_Ax3(tOrig, tZ, tX);

    const trsf = new oc.gp_Trsf();
    trsf.SetDisplacement(worldAx3, targetAx3);
    const xf = new oc.BRepBuilderAPI_Transform(localBox, trsf, true, false);
    const boxShape = xf.Shape();

    safeDelete(xf);
    safeDelete(trsf);
    safeDelete(targetAx3);
    safeDelete(tOrig);
    safeDelete(tZ);
    safeDelete(tX);
    safeDelete(worldAx3);
    safeDelete(wOrig);
    safeDelete(wZ);
    safeDelete(wX);
    safeDelete(localBox);
    return boxShape;
  };

  // Frame of aligned section view (vf):
  //   local X = vf.right (plane 1 is X <= 0, rotated plane 2 aligns to X >= 0)
  //   local Y = vf.up (hinge axis)
  //   local Z = vf.view_direction (material behind section plane has Z >= 0; wait: verify with handleSection!)
  // NOTE: In handleSection (line 1768), the cutter box spans Z in [-span, 0] and is CUT away,
  // which keeps Z >= 0! So BRepAlgoAPI_Common with Z in [0, span] keeps the exact same side!
  const p1DirNeg = definition.plane1.direction; // points along -vf.right
  const p1Right: Vec3 = [-p1DirNeg[0], -p1DirNeg[1], -p1DirNeg[2]];
  const p1RightLen = norm3(p1Right) || 1;
  const x1Axis: Vec3 = [p1Right[0] / p1RightLen, p1Right[1] / p1RightLen, p1Right[2] / p1RightLen];
  const p1N = definition.plane1.normal;
  const p1NLen = norm3(p1N) || 1;
  const z1Axis: Vec3 = [p1N[0] / p1NLen, p1N[1] / p1NLen, p1N[2] / p1NLen];

  const p2D = definition.plane2.direction;
  const p2DLen = norm3(p2D) || 1;
  const x2Axis: Vec3 = [p2D[0] / p2DLen, p2D[1] / p2DLen, p2D[2] / p2DLen];
  const p2N = definition.plane2.normal;
  const p2NLen = norm3(p2N) || 1;
  const z2Axis: Vec3 = [p2N[0] / p2NLen, p2N[1] / p2NLen, p2N[2] / p2NLen];

  // Ensure keepBox2 spans along x2 >= 0, y in [-span, span], z2 >= 0
  const keepBox1 = makeOrientedBox(-span, 0, -span, span, 0, span, hingeOrigin, x1Axis, z1Axis);
  const keepBox2 = makeOrientedBox(0, span, -span, span, 0, span, hingeOrigin, x2Axis, z2Axis);

  const sectionWarnings: string[] = [];
  let sub1Shape: any = null;
  let sub2RawShape: any = null;
  let sub2RotShape: any = null;

  const common1 = new oc.BRepAlgoAPI_Common(entry.shape, keepBox1);
  safeDelete(keepBox1);
  try {
    if (!common1.IsDone()) throw new Error('OCCT BRepAlgoAPI_Common fallito per sottodominio 1');
    sub1Shape = common1.Shape();
  } finally {
    safeDelete(common1);
  }

  const common2 = new oc.BRepAlgoAPI_Common(entry.shape, keepBox2);
  safeDelete(keepBox2);
  try {
    if (!common2.IsDone()) throw new Error('OCCT BRepAlgoAPI_Common fallito per sottodominio 2');
    sub2RawShape = common2.Shape();
  } finally {
    safeDelete(common2);
  }

  // Rigidly rotate subdomain 2 around intersectionAxis3D so plane 2 aligns coplanar with plane 1
  const revolveRad = (definition.revolveAngleDeg * Math.PI) / 180;
  const axOrigin = new oc.gp_Pnt(hingeOrigin[0], hingeOrigin[1], hingeOrigin[2]);
  const axDir = new oc.gp_Dir(hingeDir[0], hingeDir[1], hingeDir[2]);
  const ax1 = new oc.gp_Ax1(axOrigin, axDir);
  const rotTrsf = new oc.gp_Trsf();
  rotTrsf.SetRotation(ax1, revolveRad);
  const rotXf = new oc.BRepBuilderAPI_Transform(sub2RawShape, rotTrsf, true, false);
  sub2RotShape = rotXf.Shape();
  safeDelete(rotXf);
  safeDelete(rotTrsf);
  safeDelete(ax1);
  safeDelete(axOrigin);
  safeDelete(axDir);
  safeDelete(sub2RawShape);

  // Build aligned frame whose origin sits on hingeOrigin (so hinge projects strictly to x = 0)
  const alignedVf: ViewFrame = {
    origin: hingeOrigin,
    right: x1Axis,
    up: hingeDir,
    view_direction: z1Axis,
  };
  const capOutwardNormal = mul3(z1Axis, -1);

  const secPositions: number[] = [];
  const secIndices: number[] = [];
  const secFaces: MeshFaceInfo[] = [];
  const cutSegs2D: Array<{ a: Vec2; b: Vec2; bodyId: number }> = [];
  const cutPolys2D: CutPolygon2D[] = [];
  let capFacesCount = 0;
  let cutAreaPlane1Mm2 = 0;
  let cutAreaPlane2Mm2 = 0;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  const extractSubdomainCaps = (subShape: any, subId: 1 | 2, extracted: ReturnType<typeof extractTriangulationAndBrep>) => {
    const exp = new oc.TopExp_Explorer(
      subShape,
      oc.TopAbs_ShapeEnum.TopAbs_FACE,
      oc.TopAbs_ShapeEnum.TopAbs_SHAPE
    );
    const seen: any[] = [];
    let fi = 0;
    const rawM = extracted.rawMesh;
    try {
      while (exp.More()) {
        const f = oc.TopoDS.Face(exp.Current());
        let dup = false;
        for (const prev of seen) {
          if (f.IsSame(prev)) { dup = true; break; }
        }
        if (dup) { safeDelete(f); exp.Next(); continue; }
        seen.push(f);
        const fMesh = rawM.faces[fi];
        const fBodyId = rawM.faceBodyIds[fi] ?? 0;
        fi++;

        let isRealCap = false;
        const surf = new oc.BRepAdaptor_Surface(f, true);
        try {
          if (surf.GetType() === oc.GeomAbs_SurfaceType.GeomAbs_Plane && fMesh && fMesh.last >= fMesh.first) {
            const pl = surf.Plane();
            const loc = pl.Location();
            const pLoc: Vec3 = [loc.X(), loc.Y(), loc.Z()];
            safeDelete(loc);
            safeDelete(pl);

            let fNorm: Vec3 = [0, 0, 0];
            try {
              const gf = new oc.BRepGProp_Face(f);
              const gp = new oc.gp_Pnt();
              const gn = new oc.gp_Vec();
              gf.Normal(
                (surf.FirstUParameter() + surf.LastUParameter()) * 0.5,
                (surf.FirstVParameter() + surf.LastVParameter()) * 0.5,
                gp,
                gn
              );
              const nl = Math.hypot(gn.X(), gn.Y(), gn.Z()) || 1;
              fNorm = [gn.X() / nl, gn.Y() / nl, gn.Z() / nl];
              safeDelete(gp);
              safeDelete(gn);
              safeDelete(gf);
            } catch {
              // ignore
            }
            const distToPlane = Math.abs(dot3(sub3(pLoc, hingeOrigin), z1Axis));
            if (distToPlane <= 0.15 && dot3(fNorm, capOutwardNormal) >= 0.99) {
              isRealCap = true;
            }
          }
        } finally {
          safeDelete(surf);
        }

        if (isRealCap) capFacesCount++;

        let faceArea = 0;
        if (fMesh && fMesh.last >= fMesh.first) {
          const triStart = secIndices.length / 3;
          for (let t = fMesh.first; t <= fMesh.last; t++) {
            const i0 = rawM.indices[t * 3] * 3;
            const i1 = rawM.indices[t * 3 + 1] * 3;
            const i2 = rawM.indices[t * 3 + 2] * 3;
            const pA: Vec3 = [rawM.positions[i0], rawM.positions[i0 + 1], rawM.positions[i0 + 2]];
            const pB: Vec3 = [rawM.positions[i1], rawM.positions[i1 + 1], rawM.positions[i1 + 2]];
            const pC: Vec3 = [rawM.positions[i2], rawM.positions[i2 + 1], rawM.positions[i2 + 2]];
            faceArea += 0.5 * norm3(cross3(sub3(pB, pA), sub3(pC, pA)));
            const baseV = secPositions.length / 3;
            for (const p of [pA, pB, pC]) {
              const tp = worldToTeaching(p, teaching);
              secPositions.push(tp[0], tp[1], tp[2]);
              if (tp[0] < minX) minX = tp[0];
              if (tp[1] < minY) minY = tp[1];
              if (tp[2] < minZ) minZ = tp[2];
              if (tp[0] > maxX) maxX = tp[0];
              if (tp[1] > maxY) maxY = tp[1];
              if (tp[2] > maxZ) maxZ = tp[2];
            }
            secIndices.push(baseV, baseV + 1, baseV + 2);
          }
          secFaces.push({
            id: secFaces.length,
            first_triangle: triStart,
            triangle_count: secIndices.length / 3 - triStart,
            planar_normal: isRealCap ? dirWorldToTeaching(capOutwardNormal, teaching) : null,
            is_cap: isRealCap,
          });
        }

        if (isRealCap) {
          if (subId === 1) cutAreaPlane1Mm2 += faceArea;
          else cutAreaPlane2Mm2 += faceArea;

          const faceSegs: Array<{ a: Vec2; b: Vec2; bodyId: number }> = [];
          const edgeExp = new oc.TopExp_Explorer(
            f,
            oc.TopAbs_ShapeEnum.TopAbs_EDGE,
            oc.TopAbs_ShapeEnum.TopAbs_SHAPE
          );
          try {
            while (edgeExp.More()) {
              const e = oc.TopoDS.Edge(edgeExp.Current());
              try {
                const cur = new oc.BRepAdaptor_Curve(e);
                try {
                  const u0 = cur.FirstParameter();
                  const u1 = cur.LastParameter();
                  const ct = cur.GetType();
                  const nSteps = ct === oc.GeomAbs_CurveType.GeomAbs_Line ? 1 : 32;
                  let prev2: Vec2 | null = null;
                  for (let s = 0; s <= nSteps; s++) {
                    const u = u0 + (s / nSteps) * (u1 - u0);
                    const gp = cur.Value(u);
                    const pt2 = proj2D([gp.X(), gp.Y(), gp.Z()], alignedVf);
                    safeDelete(gp);
                    if (prev2 && Math.hypot(pt2[0] - prev2[0], pt2[1] - prev2[1]) > 1e-5) {
                      faceSegs.push({ a: prev2, b: pt2, bodyId: fBodyId });
                      // Keep hinge segments for closed polygon loop area/hatching,
                      // and store them in cutSegs2D (unified hatch covers both halves seamlessly)
                      cutSegs2D.push({ a: prev2, b: pt2, bodyId: fBodyId });
                    }
                    prev2 = pt2;
                  }
                } finally {
                  safeDelete(cur);
                }
              } finally {
                safeDelete(e);
              }
              edgeExp.Next();
            }
          } finally {
            safeDelete(edgeExp);
          }
          const polys = reconstructClosedLoops2D(faceSegs);
          for (const p of polys) {
            cutPolys2D.push({ outer: p.outer, holes: p.holes, bodyId: fBodyId });
          }
        }
        exp.Next();
      }
    } finally {
      safeDelete(exp);
      for (const f of seen) safeDelete(f);
    }
  };

  const ext1 = extractTriangulationAndBrep(oc, sub1Shape, payload.deflectionMm);
  const ext2 = extractTriangulationAndBrep(oc, sub2RotShape, payload.deflectionMm);
  extractSubdomainCaps(sub1Shape, 1, ext1);
  extractSubdomainCaps(sub2RotShape, 2, ext2);

  // Project each aligned subdomain with exact HLR along alignedVf and merge (dropping artificial hinge seam edges!)
  const pieces1 = projectShapeWithHlr(
    oc,
    sub1Shape,
    `${entry.handleId}:csec1`,
    ext1.edgeIndex,
    alignedVf,
    'SECTION',
    payload.deflectionMm,
    false
  );
  const pieces2 = projectShapeWithHlr(
    oc,
    sub2RotShape,
    `${entry.handleId}:csec2`,
    ext2.edgeIndex,
    alignedVf,
    'SECTION',
    payload.deflectionMm,
    false
  );

  // Also translate 2D coords if caller vf.origin differed from hingeOrigin
  const shiftU = dot3(sub3(hingeOrigin, vf.origin), vf.right);
  const shiftV = dot3(sub3(hingeOrigin, vf.origin), vf.up);
  const isOnHingeX = (p: ProjectedPiece): boolean => {
    for (const g of p.geometry) {
      if (g.kind === 'LINE') {
        if (Math.abs(g.a[0]) > 0.05 || Math.abs(g.b[0]) > 0.05) return false;
      } else if (g.kind === 'POLYLINE') {
        if (g.points.some(([x]) => Math.abs(x) > 0.05)) return false;
      } else {
        return false;
      }
    }
    return true;
  };
  const shiftPiece = (p: ProjectedPiece): ProjectedPiece => {
    if (Math.abs(shiftU) < 1e-6 && Math.abs(shiftV) < 1e-6) return p;
    const sp = ([x, y]: Vec2): Vec2 => [x + shiftU, y + shiftV];
    return {
      ...p,
      geometry: p.geometry.map((g) => {
        if (g.kind === 'LINE') return { ...g, a: sp(g.a), b: sp(g.b) };
        if (g.kind === 'CIRCLE') return { ...g, center: sp(g.center) };
        if (g.kind === 'ARC') return { ...g, center: sp(g.center) };
        if (g.kind === 'ELLIPTIC_ARC') return { ...g, center: sp(g.center) };
        if (g.kind === 'POLYLINE') return { ...g, points: g.points.map(sp) };
        if (g.kind === 'BSPLINE') return { ...g, control: g.control.map(sp) };
        if (g.kind === 'RATIONAL_CONIC') return { ...g, a: sp(g.a), control: sp(g.control), b: sp(g.b) };
        return g;
      }),
    };
  };

  // Suppress duplicate/artificial split seam lines right along x = 0 between subdomain 1 and subdomain 2
  const pieces: ProjectedPiece[] = [];
  for (const p of [...pieces1, ...pieces2]) {
    if (p.visibility !== 'VISIBLE') continue;
    if (isOnHingeX(p)) continue;
    pieces.push(shiftPiece(p));
  }

  safeDelete(sub1Shape);
  safeDelete(sub2RotShape);

  const shiftedPolys = cutPolys2D.map((poly) => ({
    ...poly,
    outer: poly.outer.map(([x, y]): Vec2 => [x + shiftU, y + shiftV]),
    holes: poly.holes.map((h) => h.map(([x, y]): Vec2 => [x + shiftU, y + shiftV])),
  }));
  const shiftedSegs = cutSegs2D.map((s) => ({
    ...s,
    a: [s.a[0] + shiftU, s.a[1] + shiftV] as Vec2,
    b: [s.b[0] + shiftU, s.b[1] + shiftV] as Vec2,
  }));

  if (capFacesCount === 0) {
    sectionWarnings.push('I piani concorrenti non intersecano materiale solido.');
  }

  const sectionMesh: MeshData =
    secPositions.length === 0
      ? {
          coordinate_frame: 'TEACHING_FRAME',
          units: 'mm',
          positions: [],
          indices: [],
          faces: [],
          bounds: [0, 0, 0, 0, 0, 0],
          deflection_mm: payload.deflectionMm ?? 0.12,
        }
      : {
          coordinate_frame: 'TEACHING_FRAME',
          units: 'mm',
          positions: secPositions,
          indices: secIndices,
          faces: secFaces,
          bounds: [minX, minY, minZ, maxX, maxY, maxZ],
          deflection_mm: payload.deflectionMm ?? 0.12,
        };

  return {
    sectionMesh,
    cutPolygons2D: shiftedPolys,
    cutSegments2D: shiftedSegs,
    cutAreaPlane1Mm2: Number(cutAreaPlane1Mm2.toFixed(4)),
    cutAreaPlane2Mm2: Number(cutAreaPlane2Mm2.toFixed(4)),
    sectionValidation: {
      isSolidValid: secPositions.length > 0 && secFaces.length > 0,
      capFacesCount,
      bodyCount: Math.max(ext1.rawMesh.bodyCount ?? 1, ext2.rawMesh.bodyCount ?? 1),
      warnings: sectionWarnings,
    },
    pieces,
  };
}

function computeSignedTetraVolumeMm3(rawMesh: RawMesh): number {
  let vol6 = 0;
  const pos = rawMesh.positions;
  const idx = rawMesh.indices;
  for (let t = 0; t + 2 < idx.length; t += 3) {
    const i0 = idx[t] * 3;
    const i1 = idx[t + 1] * 3;
    const i2 = idx[t + 2] * 3;
    const ax = pos[i0], ay = pos[i0 + 1], az = pos[i0 + 2];
    const bx = pos[i1], by = pos[i1 + 1], bz = pos[i1 + 2];
    const cx = pos[i2], cy = pos[i2 + 1], cz = pos[i2 + 2];
    vol6 +=
      ax * (by * cz - bz * cy) +
      ay * (bz * cx - bx * cz) +
      az * (bx * cy - by * cx);
  }
  return Math.abs(vol6) / 6;
}

function computeShapeVolumeMm3(
  oc: any,
  shape: any,
  rawMesh: RawMesh
): { volumeMm3: number; method: 'BREP_GPROP' | 'SIGNED_TETRA' } {
  if (shape && !shape.IsNull() && typeof oc.GProp_GProps === 'function' && typeof oc.BRepGProp?.VolumeProperties === 'function') {
    const props = new oc.GProp_GProps();
    try {
      oc.BRepGProp.VolumeProperties(shape, props, false, false, false);
      const m = Number(props.Mass());
      if (Number.isFinite(m) && m >= 0) {
        return { volumeMm3: m, method: 'BREP_GPROP' };
      }
    } catch {
      // fall through to mesh fallback
    } finally {
      safeDelete(props);
    }
  }
  return { volumeMm3: computeSignedTetraVolumeMm3(rawMesh), method: 'SIGNED_TETRA' };
}

function checkShapeIsValid(oc: any, shape: any): boolean {
  if (!shape || shape.IsNull()) return false;
  if (typeof oc.BRepCheck_Analyzer === 'function') {
    try {
      const analyzer = new oc.BRepCheck_Analyzer(shape, true);
      const ok = Boolean(analyzer.IsValid());
      safeDelete(analyzer);
      return ok;
    } catch {
      // fallback
    }
  }
  return true;
}

function buildTeachingMeshFromShape(
  oc: any,
  shape: any,
  teaching: TeachingFrame,
  deflectionMm: number,
  capPlanes: Array<{ origin: Vec3; outwardNormal: Vec3 }>
): { mesh: MeshData; rawMesh: RawMesh } {
  if (!shape || shape.IsNull()) {
    return {
      mesh: {
        coordinate_frame: 'TEACHING_FRAME',
        units: 'mm',
        positions: [],
        indices: [],
        faces: [],
        bounds: [0, 0, 0, 0, 0, 0],
        deflection_mm: deflectionMm,
      },
      rawMesh: { positions: new Float64Array(0), indices: new Uint32Array(0), faces: [], faceBodyIds: [], bodyCount: 0 } as unknown as RawMesh,
    };
  }
  const extracted = extractTriangulationAndBrep(oc, shape, deflectionMm);
  const raw = extracted.rawMesh;
  const positions: number[] = [];
  const indices: number[] = [];
  const faces: MeshFaceInfo[] = [];
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  const faceExp = new oc.TopExp_Explorer(
    shape,
    oc.TopAbs_ShapeEnum.TopAbs_FACE,
    oc.TopAbs_ShapeEnum.TopAbs_SHAPE
  );
  const seenFaces: any[] = [];
  try {
    let fIdx = 0;
    while (faceExp.More()) {
      const f = oc.TopoDS.Face(faceExp.Current());
      let dup = false;
      for (const prev of seenFaces) {
        if (f.IsSame(prev)) {
          dup = true;
          break;
        }
      }
      if (dup) {
        safeDelete(f);
        faceExp.Next();
        continue;
      }
      seenFaces.push(f);

      const fMesh = raw.faces[fIdx];
      fIdx++;

      let isCap = false;
      let detectedCapNormal: Vec3 = [0, 0, 1];
      if (capPlanes.length > 0 && fMesh && fMesh.last >= fMesh.first) {
        const surf = new oc.BRepAdaptor_Surface(f, true);
        try {
          if (surf.GetType() === oc.GeomAbs_SurfaceType.GeomAbs_Plane) {
            const gf = new oc.BRepGProp_Face(f);
            const uMid = 0.5 * (surf.FirstUParameter() + surf.LastUParameter());
            const vMid = 0.5 * (surf.FirstVParameter() + surf.LastVParameter());
            const pnt = new oc.gp_Pnt();
            const nVec = new oc.gp_Vec();
            gf.Normal(uMid, vMid, pnt, nVec);
            const pLoc: Vec3 = [pnt.X(), pnt.Y(), pnt.Z()];
            const nRaw: Vec3 = [nVec.X(), nVec.Y(), nVec.Z()];
            const nLen = norm3(nRaw) || 1;
            const fNorm: Vec3 = [nRaw[0] / nLen, nRaw[1] / nLen, nRaw[2] / nLen];
            safeDelete(pnt);
            safeDelete(nVec);
            safeDelete(gf);

            for (const cp of capPlanes) {
              const dist = Math.abs(dot3(sub3(pLoc, cp.origin), cp.outwardNormal));
              if (dist <= 0.08 && dot3(fNorm, cp.outwardNormal) >= 0.992) {
                isCap = true;
                detectedCapNormal = cp.outwardNormal;
                break;
              }
            }
          }
        } catch {
          // ignore degenerate face normal
        } finally {
          safeDelete(surf);
        }
      }

      if (fMesh && fMesh.last >= fMesh.first) {
        const triStart = indices.length / 3;
        for (let t = fMesh.first; t <= fMesh.last; t++) {
          const i0 = raw.indices[t * 3] * 3;
          const i1 = raw.indices[t * 3 + 1] * 3;
          const i2 = raw.indices[t * 3 + 2] * 3;
          const pts3: Vec3[] = [
            [raw.positions[i0], raw.positions[i0 + 1], raw.positions[i0 + 2]],
            [raw.positions[i1], raw.positions[i1 + 1], raw.positions[i1 + 2]],
            [raw.positions[i2], raw.positions[i2 + 1], raw.positions[i2 + 2]],
          ];
          const baseV = positions.length / 3;
          for (const p of pts3) {
            const tp = worldToTeaching(p, teaching);
            positions.push(tp[0], tp[1], tp[2]);
            if (tp[0] < minX) minX = tp[0];
            if (tp[1] < minY) minY = tp[1];
            if (tp[2] < minZ) minZ = tp[2];
            if (tp[0] > maxX) maxX = tp[0];
            if (tp[1] > maxY) maxY = tp[1];
            if (tp[2] > maxZ) maxZ = tp[2];
          }
          indices.push(baseV, baseV + 1, baseV + 2);
        }
        faces.push({
          id: faces.length,
          first_triangle: triStart,
          triangle_count: indices.length / 3 - triStart,
          planar_normal: isCap ? dirWorldToTeaching(detectedCapNormal, teaching) : null,
          is_cap: isCap,
        });
      }
    }
  } finally {
    for (const f of seenFaces) safeDelete(f);
    safeDelete(faceExp);
  }

  return {
    mesh:
      positions.length === 0
        ? {
            coordinate_frame: 'TEACHING_FRAME',
            units: 'mm',
            positions: [],
            indices: [],
            faces: [],
            bounds: [0, 0, 0, 0, 0, 0],
            deflection_mm: deflectionMm,
          }
        : {
            coordinate_frame: 'TEACHING_FRAME',
            units: 'mm',
            positions,
            indices,
            faces,
            bounds: [minX, minY, minZ, maxX, maxY, maxZ],
            deflection_mm: deflectionMm,
          },
    rawMesh: raw,
  };
}

/**
 * Exact De Morgan boolean sector cut for concurrent planes (zero Fuse seam artifacts):
 *   M = S ∩ H1 ∩ H2   (minor wedge where h1·(X-C) >= 0 and h2·(X-C) >= 0)
 *   R = S - M         (major complement)
 *   Remove MINOR -> kept = R, removed = M
 *   Remove MAJOR -> kept = M, removed = R
 */
async function handleConcurrentSectorCut(payload: {
  handleId: string;
  teaching: TeachingFrame;
  originWorld: Vec3;
  axisDirWorld: Vec3;
  h1World: Vec3;
  h2World: Vec3;
  removedSector: 'MINOR' | 'MAJOR';
  includeRemovedMesh?: boolean;
  deflectionMm?: number;
}) {
  const oc = await getOc();
  const entry = models.get(payload.handleId);
  if (!entry) throw new Error(`Unknown model handle: ${payload.handleId}`);

  const defl = payload.deflectionMm ?? 0.14;
  const maxDim = Math.max(
    entry.bounds[3] - entry.bounds[0],
    entry.bounds[4] - entry.bounds[1],
    entry.bounds[5] - entry.bounds[2],
    10
  );
  const span = maxDim * 4 + 250;

  const unit = (v: Vec3, fallback: Vec3 = [0, 0, 1]): Vec3 => {
    const l = norm3(v);
    return l > 1e-12 ? [v[0] / l, v[1] / l, v[2] / l] : fallback;
  };
  const h1 = unit(payload.h1World, [0, 1, 0]);
  const h2 = unit(payload.h2World, [1, 0, 0]);
  const k = unit(payload.axisDirWorld, [0, 0, 1]);
  const origin = payload.originWorld;

  const makeHalfSpaceBox = (normal: Vec3) => {
    const xRaw = cross3(k, normal);
    const xDir = norm3(xRaw) > 1e-6 ? unit(xRaw) : Math.abs(normal[0]) < 0.9 ? unit(cross3([1, 0, 0], normal)) : unit(cross3([0, 1, 0], normal));
    const pLo = new oc.gp_Pnt(-span, -span, 0);
    const pHi = new oc.gp_Pnt(span, span, span);
    const boxMaker = new oc.BRepPrimAPI_MakeBox(pLo, pHi);
    const localBox = boxMaker.Shape();
    safeDelete(pLo);
    safeDelete(pHi);
    safeDelete(boxMaker);

    const wOrig = new oc.gp_Pnt(0, 0, 0);
    const wZ = new oc.gp_Dir(0, 0, 1);
    const wX = new oc.gp_Dir(1, 0, 0);
    const worldAx3 = new oc.gp_Ax3(wOrig, wZ, wX);

    const tOrig = new oc.gp_Pnt(origin[0], origin[1], origin[2]);
    const tZ = new oc.gp_Dir(normal[0], normal[1], normal[2]);
    const tX = new oc.gp_Dir(xDir[0], xDir[1], xDir[2]);
    const targetAx3 = new oc.gp_Ax3(tOrig, tZ, tX);

    const trsf = new oc.gp_Trsf();
    trsf.SetDisplacement(worldAx3, targetAx3);
    const xf = new oc.BRepBuilderAPI_Transform(localBox, trsf, true, false);
    const boxShape = xf.Shape();

    safeDelete(xf);
    safeDelete(trsf);
    safeDelete(targetAx3);
    safeDelete(tOrig);
    safeDelete(tZ);
    safeDelete(tX);
    safeDelete(worldAx3);
    safeDelete(wOrig);
    safeDelete(wZ);
    safeDelete(wX);
    safeDelete(localBox);
    return boxShape;
  };

  const warnings: string[] = [];
  let box1: any = null;
  let box2: any = null;
  let temp1: any = null;
  let minorShape: any = null;
  let majorShape: any = null;

  try {
    box1 = makeHalfSpaceBox(h1);
    const isOpposite180 = dot3(h1, h2) < -0.9999;

    if (isOpposite180) {
      // Single-plane equivalent (180°): M = S ∩ H1, R = S - M
      const c1 = new oc.BRepAlgoAPI_Common(entry.shape, box1);
      try {
        if (!c1.IsDone()) throw new Error('OCCT BRepAlgoAPI_Common fallito (180°)');
        minorShape = c1.Shape();
      } finally {
        safeDelete(c1);
      }
      const cutApi = new oc.BRepAlgoAPI_Cut(entry.shape, box1);
      try {
        if (!cutApi.IsDone()) throw new Error('OCCT BRepAlgoAPI_Cut fallito (180°)');
        majorShape = cutApi.Shape();
      } finally {
        safeDelete(cutApi);
      }
    } else {
      box2 = makeHalfSpaceBox(h2);
      const c1 = new oc.BRepAlgoAPI_Common(entry.shape, box1);
      try {
        if (!c1.IsDone()) throw new Error('OCCT BRepAlgoAPI_Common fallito per H1');
        temp1 = c1.Shape();
      } finally {
        safeDelete(c1);
      }
      const c2 = new oc.BRepAlgoAPI_Common(temp1, box2);
      try {
        if (!c2.IsDone()) throw new Error('OCCT BRepAlgoAPI_Common fallito per H2');
        minorShape = c2.Shape();
      } finally {
        safeDelete(c2);
      }
      const cutApi = new oc.BRepAlgoAPI_Cut(entry.shape, minorShape);
      try {
        if (!cutApi.IsDone()) throw new Error('OCCT BRepAlgoAPI_Cut fallito per settore maggiore');
        majorShape = cutApi.Shape();
      } finally {
        safeDelete(cutApi);
      }
    }

    const keptShape = payload.removedSector === 'MINOR' ? majorShape : minorShape;
    const removedShape = payload.removedSector === 'MINOR' ? minorShape : majorShape;

    const keptCapNormals: Array<{ origin: Vec3; outwardNormal: Vec3 }> =
      payload.removedSector === 'MINOR'
        ? [
            { origin, outwardNormal: h1 },
            { origin, outwardNormal: h2 },
          ]
        : [
            { origin, outwardNormal: mul3(h1, -1) },
            { origin, outwardNormal: mul3(h2, -1) },
          ];
    const removedCapNormals: Array<{ origin: Vec3; outwardNormal: Vec3 }> =
      payload.removedSector === 'MINOR'
        ? [
            { origin, outwardNormal: mul3(h1, -1) },
            { origin, outwardNormal: mul3(h2, -1) },
          ]
        : [
            { origin, outwardNormal: h1 },
            { origin, outwardNormal: h2 },
          ];

    const keptBuilt = buildTeachingMeshFromShape(oc, keptShape, payload.teaching, defl, keptCapNormals);
    const removedBuilt = buildTeachingMeshFromShape(
      oc,
      removedShape,
      payload.teaching,
      defl,
      removedCapNormals
    );

    const totalVol = computeShapeVolumeMm3(oc, entry.shape, entry.rawMesh);
    const keptVol = computeShapeVolumeMm3(oc, keptShape, keptBuilt.rawMesh);
    const remVol = computeShapeVolumeMm3(oc, removedShape, removedBuilt.rawMesh);
    const residual = Math.abs(keptVol.volumeMm3 + remVol.volumeMm3 - totalVol.volumeMm3);
    const isSolidValid = checkShapeIsValid(oc, keptShape) && keptBuilt.mesh.positions.length > 0;

    if (!isSolidValid) {
      warnings.push('Il solido risultante dal taglio concorrente presenta avvisi di validità topologica.');
    }
    if (totalVol.volumeMm3 > 0 && residual / totalVol.volumeMm3 > 1e-3) {
      warnings.push(`Residuo di conservazione del volume elevato (${residual.toFixed(2)} mm³).`);
    }

    return {
      keptMesh: keptBuilt.mesh,
      ...(payload.includeRemovedMesh ? { removedMesh: removedBuilt.mesh } : {}),
      totalVolumeMm3: Number(totalVol.volumeMm3.toFixed(4)),
      keptVolumeMm3: Number(keptVol.volumeMm3.toFixed(4)),
      removedVolumeMm3: Number(remVol.volumeMm3.toFixed(4)),
      volumeResidualMm3: Number(residual.toFixed(4)),
      isSolidValid,
      method: totalVol.method,
      warnings,
    };
  } finally {
    safeDelete(box1);
    safeDelete(box2);
    safeDelete(temp1);
    safeDelete(minorShape);
    safeDelete(majorShape);
  }
}

async function handleDisplayMesh(payload: { handleId: string; teaching: TeachingFrame }): Promise<MeshData> {
  const oc = await getOc();
  const entry = models.get(payload.handleId);
  if (!entry) throw new Error(`Unknown model handle: ${payload.handleId}`);
  const raw = entry.rawMesh;
  const positions = new Array<number>(raw.positions.length);
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;

  for (let i = 0; i < raw.positions.length; i += 3) {
    const [x, y, z] = worldToTeaching(
      [raw.positions[i], raw.positions[i + 1], raw.positions[i + 2]],
      payload.teaching
    );
    positions[i] = x;
    positions[i + 1] = y;
    positions[i + 2] = z;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  // Extract B-Rep surface type & exact planar normal per face
  const faceSurfTypes: Array<MeshFaceInfo['surface_type']> = [];
  const faceExactNormals: Array<Vec3 | null> = [];
  const fExp = new oc.TopExp_Explorer(
    entry.shape,
    oc.TopAbs_ShapeEnum.TopAbs_FACE,
    oc.TopAbs_ShapeEnum.TopAbs_SHAPE
  );
  const seenF: any[] = [];
  try {
    while (fExp.More()) {
      const f = oc.TopoDS.Face(fExp.Current());
      let dup = false;
      for (const prev of seenF) {
        if (f.IsSame(prev)) {
          dup = true;
          break;
        }
      }
      if (dup) {
        safeDelete(f);
        fExp.Next();
        continue;
      }
      seenF.push(f);
      let sType: MeshFaceInfo['surface_type'] = 'other';
      let exactN: Vec3 | null = null;
      const surf = new oc.BRepAdaptor_Surface(f, true);
      try {
        sType = mapOcctSurfaceType(oc, surf.GetType());
        if (sType === 'plane') {
          const gf = new oc.BRepGProp_Face(f);
          const gp = new oc.gp_Pnt();
          const gn = new oc.gp_Vec();
          try {
            gf.Normal(
              (surf.FirstUParameter() + surf.LastUParameter()) * 0.5,
              (surf.FirstVParameter() + surf.LastVParameter()) * 0.5,
              gp,
              gn
            );
            const l = Math.hypot(gn.X(), gn.Y(), gn.Z());
            if (l > 1e-9) exactN = [gn.X() / l, gn.Y() / l, gn.Z() / l];
          } finally {
            safeDelete(gp);
            safeDelete(gn);
            safeDelete(gf);
          }
        }
      } catch {
        // leave default
      } finally {
        safeDelete(surf);
      }
      faceSurfTypes.push(sType);
      faceExactNormals.push(exactN);
      fExp.Next();
    }
  } finally {
    safeDelete(fExp);
    for (const f of seenF) safeDelete(f);
  }

  const indices = Array.from(raw.indices);
  const faces: MeshFaceInfo[] = [];
  for (let fid = 0; fid < raw.faces.length; fid++) {
    const f = raw.faces[fid];
    const count = f.last - f.first + 1;
    let refNormal: Vec3 | null = faceExactNormals[fid] ?? null;
    let planar = refNormal !== null ? count > 0 : count > 0;
    if (!refNormal) {
      for (let t = f.first; t <= f.last; t++) {
        const i0 = raw.indices[t * 3] * 3;
        const i1 = raw.indices[t * 3 + 1] * 3;
        const i2 = raw.indices[t * 3 + 2] * 3;
        const a: Vec3 = [raw.positions[i0], raw.positions[i0 + 1], raw.positions[i0 + 2]];
        const b: Vec3 = [raw.positions[i1], raw.positions[i1 + 1], raw.positions[i1 + 2]];
        const c: Vec3 = [raw.positions[i2], raw.positions[i2 + 1], raw.positions[i2 + 2]];
        const cr = cross3(sub3(b, a), sub3(c, a));
        const l = norm3(cr);
        if (l <= 1e-12) continue;
        const n: Vec3 = [cr[0] / l, cr[1] / l, cr[2] / l];
        if (!refNormal) refNormal = n;
        else if (dot3(refNormal, n) < 0.9998) {
          planar = false;
          break;
        }
      }
    }
    const surfaceType = faceSurfTypes[fid] ?? (planar ? 'plane' : 'other');
    faces.push({
      id: fid,
      first_triangle: f.first,
      triangle_count: count,
      planar_normal: planar && refNormal ? dirWorldToTeaching(refNormal, payload.teaching) : null,
      surface_type: surfaceType,
      face_normal_unstable: surfaceType !== 'plane',
    });
  }

  const maxDim = Math.max(
    raw.bounds[3] - raw.bounds[0],
    raw.bounds[4] - raw.bounds[1],
    raw.bounds[5] - raw.bounds[2],
    1
  );
  const { edges: displayEdges, report: displayReport } = extractDisplayEdges3D(
    oc,
    entry.shape,
    payload.teaching,
    maxDim
  );

  return {
    coordinate_frame: 'TEACHING_FRAME',
    units: 'mm',
    positions,
    indices,
    faces,
    bounds: [minX, minY, minZ, maxX, maxY, maxZ],
    deflection_mm: raw.deflectionMm ?? 0.12,
    display_edges: displayEdges,
    display_geometry_report: displayReport,
  };
}

/**
 * Extracts unique topological TopoDS_Edge entries from an OCCT shape,
 * classifies each edge into an exclusive primary CadDisplayEdgeKind
 * (sharp convex/concave/unclassified, free boundary, G1 tangent, G2 smooth,
 * periodic seam, degenerate, internal split, non-manifold, unknown),
 * and discretizes each curve analytically into the active TeachingFrame.
 */
function extractDisplayEdges3D(
  oc: any,
  shape: any,
  teaching: TeachingFrame,
  maxDim: number
): { edges: CadDisplayEdge3D[]; report: DisplayGeometryReport } {
  const tExtract0 = performance.now();
  const warnings: string[] = [];
  const fallbackReasons: string[] = [];

  interface DisplayFaceRec {
    fid: number;
    solidId: number;
    face: any;
    surfType: string;
    surfObj: any | null;
  }
  interface DisplayEdgeAccum {
    edgeShape: any;
    curveType: CadDisplayEdge3D['curveType'];
    adjFaces: Array<{ fid: number; face: any; surfType: string; reversed: boolean }>;
    solidIds: Set<number>;
  }

  const seenFaces: DisplayFaceRec[] = [];
  const edgeAccum: DisplayEdgeAccum[] = [];
  const safeSurfType = (f: any): string => {
    const s = new oc.BRepAdaptor_Surface(f, true);
    try {
      const st = s.GetType();
      const S = oc.GeomAbs_SurfaceType;
      if (st === S.GeomAbs_Plane) return 'PLANE';
      if (st === S.GeomAbs_Cylinder) return 'CYLINDER';
      if (st === S.GeomAbs_Cone) return 'CONE';
      if (st === S.GeomAbs_Sphere) return 'SPHERE';
      if (st === S.GeomAbs_Torus) return 'TORUS';
      if (st === S.GeomAbs_BezierSurface) return 'BEZIER_SURFACE';
      if (st === S.GeomAbs_BSplineSurface) return 'BSPLINE_SURFACE';
      return 'OTHER';
    } catch {
      return 'OTHER';
    } finally {
      safeDelete(s);
    }
  };

  const mapCurveKind = (ct: any): CadDisplayEdge3D['curveType'] => {
    const C = oc.GeomAbs_CurveType;
    if (ct === C.GeomAbs_Line) return 'LINE';
    if (ct === C.GeomAbs_Circle) return 'CIRCLE';
    if (ct === C.GeomAbs_Ellipse) return 'ELLIPSE';
    if (ct === C.GeomAbs_BezierCurve) return 'BEZIER';
    if (ct === C.GeomAbs_BSplineCurve) return 'BSPLINE';
    return 'OTHER';
  };

  // Traverse solids (or fallback to shape itself as solid 0) to keep component/solid provenance distinct
  const solidShapes: Array<{ solidId: number; shape: any; owned: boolean }> = [];
  const solExp = new oc.TopExp_Explorer(
    shape,
    oc.TopAbs_ShapeEnum.TopAbs_SOLID,
    oc.TopAbs_ShapeEnum.TopAbs_SHAPE
  );
  try {
    let sid = 0;
    while (solExp.More()) {
      solidShapes.push({ solidId: sid++, shape: oc.TopoDS.Solid(solExp.Current()), owned: true });
      solExp.Next();
    }
  } finally {
    safeDelete(solExp);
  }
  if (solidShapes.length === 0) {
    solidShapes.push({ solidId: 0, shape, owned: false });
  }

  try {
    for (const sol of solidShapes) {
      const fExp = new oc.TopExp_Explorer(
        sol.shape,
        oc.TopAbs_ShapeEnum.TopAbs_FACE,
        oc.TopAbs_ShapeEnum.TopAbs_SHAPE
      );
      try {
        while (fExp.More()) {
          const f = oc.TopoDS.Face(fExp.Current());
          let fDup = false;
          for (const prev of seenFaces) {
            if (f.IsSame(prev.face)) {
              fDup = true;
              break;
            }
          }
          if (fDup) {
            safeDelete(f);
            fExp.Next();
            continue;
          }
          const fid = seenFaces.length;
          const surfType = safeSurfType(f);
          seenFaces.push({ fid, solidId: sol.solidId, face: f, surfType, surfObj: null });

          const eExp = new oc.TopExp_Explorer(
            f,
            oc.TopAbs_ShapeEnum.TopAbs_EDGE,
            oc.TopAbs_ShapeEnum.TopAbs_SHAPE
          );
          try {
            while (eExp.More()) {
              const e = oc.TopoDS.Edge(eExp.Current());
              let found: DisplayEdgeAccum | null = null;
              for (const acc of edgeAccum) {
                if (e.IsSame(acc.edgeShape)) {
                  found = acc;
                  break;
                }
              }
              if (!found) {
                let cType: CadDisplayEdge3D['curveType'] = 'OTHER';
                try {
                  const cur = new oc.BRepAdaptor_Curve(e);
                  try {
                    cType = mapCurveKind(cur.GetType());
                  } finally {
                    safeDelete(cur);
                  }
                } catch {
                  // leave OTHER
                }
                found = { edgeShape: e, curveType: cType, adjFaces: [], solidIds: new Set([sol.solidId]) };
                edgeAccum.push(found);
              } else {
                found.solidIds.add(sol.solidId);
              }
              // Keep unique face entries (seam edges appear twice with opposite orientations on the same face)
              let alreadyFace = false;
              let faceOccurrences = 0;
              for (const af of found.adjFaces) {
                if (af.fid === fid) {
                  alreadyFace = true;
                  faceOccurrences++;
                }
              }
              const isRev = e.Orientation() === oc.TopAbs_Orientation.TopAbs_REVERSED;
              if (!alreadyFace) {
                found.adjFaces.push({ fid, face: f, surfType, reversed: isRev });
              } else if (faceOccurrences === 1) {
                // Record duplicate face occurrence so we can detect parametric seams reliably
                found.adjFaces.push({ fid, face: f, surfType, reversed: isRev });
              }
              if (found.edgeShape !== e) safeDelete(e);
              eExp.Next();
            }
          } finally {
            safeDelete(eExp);
          }
          fExp.Next();
        }
      } finally {
        safeDelete(fExp);
      }
    }
  } finally {
    for (const s of solidShapes) {
      if (s.owned) safeDelete(s.shape);
    }
  }

  const extractMs = Number((performance.now() - tExtract0).toFixed(2));
  const tClassify0 = performance.now();

  const countsByKind: Partial<Record<CadDisplayEdgeKind, number>> = {};
  const bump = (k: CadDisplayEdgeKind) => {
    countsByKind[k] = (countsByKind[k] ?? 0) + 1;
  };

  // Helper to evaluate outward oriented face normal & across-edge normal curvature at parameter t
  const evalFaceNormalAndCurv = (
    edgeShape: any,
    face: any,
    t: number,
    edgeTangent: Vec3 | null
  ): { normal: Vec3; curvAcross: number | null } | null => {
    let c2d: any = null;
    let gf: any = null;
    let sAdapt: any = null;
    try {
      c2d = new oc.BRepAdaptor_Curve2d(edgeShape, face);
      const uv = c2d.Value(t);
      const u = Number(uv.X());
      const v = Number(uv.Y());
      safeDelete(uv);
      if (!Number.isFinite(u) || !Number.isFinite(v)) return null;

      gf = new oc.BRepGProp_Face(face);
      const gp = new oc.gp_Pnt();
      const gn = new oc.gp_Vec();
      gf.Normal(u, v, gp, gn);
      const nx = gn.X(), ny = gn.Y(), nz = gn.Z();
      const nLen = Math.hypot(nx, ny, nz);
      safeDelete(gp);
      safeDelete(gn);
      if (!(nLen > 1e-10) || !Number.isFinite(nLen)) return null;
      const normal: Vec3 = [nx / nLen, ny / nLen, nz / nLen];

      let curvAcross: number | null = null;
      if (edgeTangent) {
        const acRaw = cross3(normal, edgeTangent);
        const acLen = norm3(acRaw);
        if (acLen > 1e-6) {
          const across: Vec3 = [acRaw[0] / acLen, acRaw[1] / acLen, acRaw[2] / acLen];
          sAdapt = new oc.BRepAdaptor_Surface(face, true);
          const uMin = Number(sAdapt.FirstUParameter());
          const uMax = Number(sAdapt.LastUParameter());
          const vMin = Number(sAdapt.FirstVParameter());
          const vMax = Number(sAdapt.LastVParameter());
          const du = Math.max(1e-5, Math.min(1e-3, (Number.isFinite(uMax - uMin) ? Math.abs(uMax - uMin) : 1) * 1e-3));
          const dv = Math.max(1e-5, Math.min(1e-3, (Number.isFinite(vMax - vMin) ? Math.abs(vMax - vMin) : 1) * 1e-3));
          const uP = Math.max(Number.isFinite(uMin) ? uMin : u - du, Math.min(Number.isFinite(uMax) ? uMax : u + du, u + du));
          const vP = Math.max(Number.isFinite(vMin) ? vMin : v - dv, Math.min(Number.isFinite(vMax) ? vMax : v + dv, v + dv));
          const pC = sAdapt.Value(u, v);
          const pU = sAdapt.Value(uP, v);
          const pV = sAdapt.Value(u, vP);
          const dnu = uP - u || du;
          const dnv = vP - v || dv;
          const su: Vec3 = [(pU.X() - pC.X()) / dnu, (pU.Y() - pC.Y()) / dnu, (pU.Z() - pC.Z()) / dnu];
          const sv: Vec3 = [(pV.X() - pC.X()) / dnv, (pV.Y() - pC.Y()) / dnv, (pV.Z() - pC.Z()) / dnv];
          safeDelete(pC); safeDelete(pU); safeDelete(pV);
          const gp1 = new oc.gp_Pnt(); const gnU = new oc.gp_Vec();
          gf.Normal(uP, v, gp1, gnU);
          const lU = Math.hypot(gnU.X(), gnU.Y(), gnU.Z());
          const nU: Vec3 = lU > 1e-10 ? [gnU.X() / lU, gnU.Y() / lU, gnU.Z() / lU] : normal;
          safeDelete(gp1); safeDelete(gnU);
          const gp2 = new oc.gp_Pnt(); const gnV = new oc.gp_Vec();
          gf.Normal(u, vP, gp2, gnV);
          const lV = Math.hypot(gnV.X(), gnV.Y(), gnV.Z());
          const nV: Vec3 = lV > 1e-10 ? [gnV.X() / lV, gnV.Y() / lV, gnV.Z() / lV] : normal;
          safeDelete(gp2); safeDelete(gnV);
          const g11 = dot3(su, su), g12 = dot3(su, sv), g22 = dot3(sv, sv);
          const det = g11 * g22 - g12 * g12;
          if (Math.abs(det) > 1e-12) {
            const b1 = dot3(across, su), b2 = dot3(across, sv);
            const au = (b1 * g22 - b2 * g12) / det;
            const av = (g11 * b2 - g12 * b1) / det;
            const dnU = sub3(nU, normal), dnV = sub3(nV, normal);
            const dnAcross: Vec3 = [
              (dnU[0] / dnu) * au + (dnV[0] / dnv) * av,
              (dnU[1] / dnu) * au + (dnV[1] / dnv) * av,
              (dnU[2] / dnu) * au + (dnV[2] / dnv) * av,
            ];
            curvAcross = -dot3(dnAcross, across);
          }
        }
      }
      return { normal, curvAcross };
    } catch {
      return null;
    } finally {
      safeDelete(c2d);
      safeDelete(gf);
      safeDelete(sAdapt);
    }
  };

  const eMax = Math.max(0.015, maxDim * 0.0008);
  const edges: CadDisplayEdge3D[] = [];
  let classifyMsAcc = 0;
  let discretizeMsAcc = 0;

  try {
    for (let idx = 0; idx < edgeAccum.length; idx++) {
      const acc = edgeAccum[idx];
      const tc0 = performance.now();

      let isDegenerate = false;
      try {
        if (typeof oc.BRep_Tool.Degenerated === 'function') {
          isDegenerate = Boolean(oc.BRep_Tool.Degenerated(acc.edgeShape));
        }
      } catch {
        // continue
      }

      const uniqueFaceIds = Array.from(new Set(acc.adjFaces.map((a) => a.fid))).sort((a, b) => a - b);
      const uniqueFaces = uniqueFaceIds.map((fid) => acc.adjFaces.find((a) => a.fid === fid)!);
      const solidId = Math.min(...Array.from(acc.solidIds));

      let isSeam = false;
      if (uniqueFaces.length === 1) {
        if (acc.adjFaces.length >= 2) {
          isSeam = true;
        } else {
          try {
            if (typeof oc.BRep_Tool.IsClosed === 'function') {
              isSeam = Boolean(oc.BRep_Tool.IsClosed(acc.edgeShape, uniqueFaces[0].face));
            }
          } catch {
            isSeam = false;
          }
        }
      }

      let cur: any = null;
      let u0 = 0, u1 = 1;
      let curveType: CadDisplayEdge3D['curveType'] = acc.curveType;
      let closed = false;
      let kind: CadDisplayEdgeKind = 'UNKNOWN';
      let continuity: CadDisplayEdge3D['continuity'] = 'UNKNOWN';
      let confidence: CadDisplayEdge3D['classificationConfidence'] = 'UNCERTAIN';
      let maxNormalAngleDeg: number | undefined;
      let curvatureJumpRel: number | undefined;

      try {
        cur = new oc.BRepAdaptor_Curve(acc.edgeShape);
        u0 = Number(cur.FirstParameter());
        u1 = Number(cur.LastParameter());
        if (!Number.isFinite(u0) || !Number.isFinite(u1) || Math.abs(u1 - u0) <= 1e-9) {
          isDegenerate = true;
        }

        if (isDegenerate) {
          kind = 'DEGENERATE';
          continuity = 'UNKNOWN';
          confidence = 'CERTIFIED';
        } else if (isSeam) {
          kind = 'PERIODIC_SEAM';
          continuity = 'G2';
          confidence = 'CERTIFIED';
          maxNormalAngleDeg = 0;
          curvatureJumpRel = 0;
        } else if (uniqueFaces.length > 2) {
          kind = 'NON_MANIFOLD';
          continuity = 'UNKNOWN';
          confidence = 'UNCERTAIN';
          warnings.push(`Spigolo non-manifold e_${idx} condiviso da ${uniqueFaces.length} facce.`);
        } else if (uniqueFaces.length === 1) {
          kind = 'FREE_BOUNDARY';
          continuity = 'G0';
          confidence = 'CERTIFIED';
        } else if (uniqueFaces.length === 2) {
          const fA = uniqueFaces[0];
          const fB = uniqueFaces[1];
          const stations =
            fA.surfType === 'BSPLINE_SURFACE' || fB.surfType === 'BSPLINE_SURFACE' || curveType === 'BSPLINE'
              ? [0.08, 0.25, 0.5, 0.75, 0.92]
              : [0.15, 0.5, 0.85];

          let maxAng = 0;
          let maxJump = 0;
          let validSt = 0;
          let curvSt = 0;
          let convVotes = 0;
          let concVotes = 0;

          for (const frac of stations) {
            const t = u0 + (u1 - u0) * frac;
            let eTan: Vec3 | null = null;
            try {
              const gp = new oc.gp_Pnt();
              const gv = new oc.gp_Vec();
              cur.D1(t, gp, gv);
              const vl = Math.hypot(gv.X(), gv.Y(), gv.Z());
              if (vl > 1e-9) eTan = [gv.X() / vl, gv.Y() / vl, gv.Z() / vl];
              safeDelete(gp); safeDelete(gv);
            } catch {
              eTan = null;
            }
            const rA = evalFaceNormalAndCurv(acc.edgeShape, fA.face, t, eTan);
            const rB = evalFaceNormalAndCurv(acc.edgeShape, fB.face, t, eTan);
            if (!rA || !rB) {
              validSt = 0;
              break;
            }
            validSt++;
            // Exact atan2 normal angle formula: theta(t) = atan2(||n1 x n2||, n1 . n2)
            const cr = cross3(rA.normal, rB.normal);
            const angDeg = (Math.atan2(norm3(cr), dot3(rA.normal, rB.normal)) * 180) / Math.PI;
            if (angDeg > maxAng) maxAng = angDeg;

            if (eTan && angDeg > 1.5) {
              // Oriented convexity indicator along fA's coedge tangent:
              // In OCCT, TopExp_Explorer(fA, TopAbs_EDGE) yields the edge with composed orientation
              // keeping fA's interior to the left of (nA x tA), so (nA x nB) . tA > 0 is convex.
              const edgeDirSign = fA.reversed ? -1 : 1;
              const sVal = dot3(cr, eTan) * edgeDirSign;
              if (sVal > 1e-3) convVotes++;
              else if (sVal < -1e-3) concVotes++;
            }

            if (rA.curvAcross !== null && rB.curvAcross !== null) {
              curvSt++;
              const denom = Math.max(0.05, Math.abs(rA.curvAcross), Math.abs(rB.curvAcross));
              const jump = Math.abs(rA.curvAcross - rB.curvAcross) / denom;
              if (jump > maxJump) maxJump = jump;
            }
          }

          if (validSt === 0) {
            kind = 'UNKNOWN';
            continuity = 'UNKNOWN';
            confidence = 'UNCERTAIN';
          } else {
            maxNormalAngleDeg = Number(maxAng.toFixed(4));
            if (curvSt > 0) curvatureJumpRel = Number(maxJump.toFixed(4));

            if (fA.surfType === 'PLANE' && fB.surfType === 'PLANE' && maxAng <= 0.5) {
              kind = 'INTERNAL_SPLIT';
              continuity = 'G2';
              confidence = 'CERTIFIED';
            } else if (
              maxAng <= 0.5 &&
              fA.surfType === fB.surfType &&
              (fA.surfType === 'CYLINDER' || fA.surfType === 'SPHERE' || fA.surfType === 'CONE') &&
              (() => {
                let sA: any = null;
                let sB: any = null;
                try {
                  sA = new oc.BRepAdaptor_Surface(fA.face, false);
                  sB = new oc.BRepAdaptor_Surface(fB.face, false);
                  if (fA.surfType === 'CYLINDER') {
                    const cA = sA.Cylinder();
                    const cB = sB.Cylinder();
                    const rA = Number(cA.Radius());
                    const rB = Number(cB.Radius());
                    const axA = cA.Axis();
                    const axB = cB.Axis();
                    const dA = axA.Direction();
                    const dB = axB.Direction();
                    const pA = axA.Location();
                    const pB = axB.Location();
                    const dirA: Vec3 = [dA.X(), dA.Y(), dA.Z()];
                    const dirB: Vec3 = [dB.X(), dB.Y(), dB.Z()];
                    const dp: Vec3 = [pB.X() - pA.X(), pB.Y() - pA.Y(), pB.Z() - pA.Z()];
                    const perpDist = norm3(cross3(dp, dirA));
                    const aligned = Math.abs(dot3(dirA, dirB)) > 0.9999;
                    const same = Math.abs(rA - rB) <= Math.max(1e-3, Math.abs(rA) * 1e-4) && aligned && perpDist <= Math.max(1e-3, maxDim * 1e-4);
                    safeDelete(cA); safeDelete(cB); safeDelete(axA); safeDelete(axB); safeDelete(dA); safeDelete(dB); safeDelete(pA); safeDelete(pB);
                    return same;
                  }
                  if (fA.surfType === 'SPHERE') {
                    const spA = sA.Sphere();
                    const spB = sB.Sphere();
                    const rA = Number(spA.Radius());
                    const rB = Number(spB.Radius());
                    const locA = spA.Location();
                    const locB = spB.Location();
                    const dist = Math.hypot(locB.X() - locA.X(), locB.Y() - locA.Y(), locB.Z() - locA.Z());
                    safeDelete(spA); safeDelete(spB); safeDelete(locA); safeDelete(locB);
                    return Math.abs(rA - rB) <= Math.max(1e-3, Math.abs(rA) * 1e-4) && dist <= Math.max(1e-3, maxDim * 1e-4);
                  }
                  if (fA.surfType === 'CONE') {
                    const cnA = sA.Cone();
                    const cnB = sB.Cone();
                    const angA = Number(cnA.SemiAngle());
                    const angB = Number(cnB.SemiAngle());
                    const apA = cnA.Apex();
                    const apB = cnB.Apex();
                    const axA = cnA.Axis();
                    const axB = cnB.Axis();
                    const dA = axA.Direction();
                    const dB = axB.Direction();
                    const dist = Math.hypot(apB.X() - apA.X(), apB.Y() - apA.Y(), apB.Z() - apA.Z());
                    const aligned = Math.abs(dA.X() * dB.X() + dA.Y() * dB.Y() + dA.Z() * dB.Z()) > 0.9999;
                    safeDelete(cnA); safeDelete(cnB); safeDelete(apA); safeDelete(apB); safeDelete(axA); safeDelete(axB); safeDelete(dA); safeDelete(dB);
                    return Math.abs(angA - angB) <= 1e-4 && aligned && dist <= Math.max(1e-3, maxDim * 1e-4);
                  }
                  return false;
                } catch {
                  return false;
                } finally {
                  safeDelete(sA);
                  safeDelete(sB);
                }
              })()
            ) {
              kind = 'INTERNAL_SPLIT';
              continuity = 'G2';
              confidence = 'CERTIFIED';
            } else if (maxAng > 1.5) {
              // Sharp crease (preserves chamfers even well below 22 deg!)
              continuity = 'G0';
              confidence = 'CERTIFIED';
              if (convVotes > 0 && concVotes === 0) kind = 'SHARP_CONVEX';
              else if (concVotes > 0 && convVotes === 0) kind = 'SHARP_CONCAVE';
              else kind = 'SHARP_UNCLASSIFIED';
            } else if (maxAng > 0.75) {
              kind = 'UNKNOWN';
              continuity = 'UNKNOWN';
              confidence = 'UNCERTAIN';
            } else if (
              curvSt >= Math.ceil(validSt * 0.6) &&
              maxJump <= 0.08
            ) {
              const sameAnalyticSplit =
                fA.surfType === fB.surfType &&
                (fA.surfType === 'CYLINDER' || fA.surfType === 'CONE' || fA.surfType === 'SPHERE' || fA.surfType === 'TORUS');
              kind = sameAnalyticSplit ? 'INTERNAL_SPLIT' : 'SMOOTH_G2';
              continuity = 'G2';
              confidence = 'CERTIFIED';
            } else {
              kind = 'TANGENT_G1';
              continuity = 'G1';
              confidence = curvSt > 0 ? 'CERTIFIED' : 'ESTIMATED';
            }
          }
        }

        classifyMsAcc += performance.now() - tc0;
        const td0 = performance.now();

        // Adaptive analytic discretization into TEACHING_FRAME
        const pts: Vec3[] = [];
        const pushParam = (u: number) => {
          const gp = cur.Value(u);
          pts.push(worldToTeaching([gp.X(), gp.Y(), gp.Z()], teaching));
          safeDelete(gp);
        };

        if (!isDegenerate) {
          if (curveType === 'LINE') {
            pushParam(u0);
            pushParam(u1);
          } else if (curveType === 'CIRCLE') {
            let rad = 10;
            try {
              const circ = cur.Circle();
              rad = Math.max(0.05, Number(circ.Radius()));
              safeDelete(circ);
            } catch {
              rad = 10;
            }
            const span = Math.abs(u1 - u0);
            closed = Math.abs(span - Math.PI * 2) < 1e-3;
            if (!closed) curveType = 'ARC';
            const ratio = Math.min(0.5, Math.max(1e-5, eMax / rad));
            const dTheta = 2 * Math.acos(1 - ratio);
            const minSeg = closed ? 24 : 6;
            const n = Math.min(96, Math.max(minSeg, Math.ceil(span / Math.max(0.03, dTheta))));
            for (let s = 0; s <= n; s++) {
              pushParam(u0 + ((u1 - u0) * s) / n);
            }
          } else if (curveType === 'ELLIPSE') {
            const span = Math.abs(u1 - u0);
            closed = Math.abs(span - Math.PI * 2) < 1e-3;
            const n = Math.min(96, Math.max(closed ? 32 : 12, Math.ceil((span / (Math.PI * 2)) * 64)));
            for (let s = 0; s <= n; s++) {
              pushParam(u0 + ((u1 - u0) * s) / n);
            }
          } else {
            // Adaptive recursive subdivision by chord error & tangent angle for BEZIER/BSPLINE/OTHER
            const evalP = (u: number): Vec3 => {
              const gp = cur.Value(u);
              const p = worldToTeaching([gp.X(), gp.Y(), gp.Z()], teaching);
              safeDelete(gp);
              return p;
            };
            const baseN = 8;
            const maxDepth = 4;
            const maxPts = 128;
            const subdiv = (ua: number, pa: Vec3, ub: number, pb: Vec3, depth: number) => {
              if (depth >= maxDepth || pts.length >= maxPts) {
                pts.push(pb);
                return;
              }
              const um = 0.5 * (ua + ub);
              const pm = evalP(um);
              const ab = sub3(pb, pa);
              const abLen = norm3(ab);
              let err = 0;
              if (abLen > 1e-6) {
                const am = sub3(pm, pa);
                err = norm3(cross3(am, ab)) / abLen;
              }
              if (err > eMax * 1.25) {
                subdiv(ua, pa, um, pm, depth + 1);
                subdiv(um, pm, ub, pb, depth + 1);
              } else {
                pts.push(pm, pb);
              }
            };
            let prevU = u0;
            let prevP = evalP(u0);
            pts.push(prevP);
            for (let s = 1; s <= baseN; s++) {
              const u = u0 + ((u1 - u0) * s) / baseN;
              const p = evalP(u);
              subdiv(prevU, prevP, u, p, 0);
              prevU = u;
              prevP = p;
            }
            if (pts.length >= 2) {
              const first = pts[0];
              const last = pts[pts.length - 1];
              if (norm3(sub3(last, first)) < Math.max(0.02, maxDim * 1e-4)) closed = true;
            }
          }
        }

        discretizeMsAcc += performance.now() - td0;

        if (!closed && pts.length >= 2) {
          const first = pts[0];
          const last = pts[pts.length - 1];
          if (norm3(sub3(last, first)) < 1e-4 && pts.length > 2) closed = true;
        }

        const visibleByDefault =
          kind === 'SHARP_CONVEX' ||
          kind === 'SHARP_CONCAVE' ||
          kind === 'SHARP_UNCLASSIFIED' ||
          kind === 'FREE_BOUNDARY' ||
          kind === 'NON_MANIFOLD' ||
          kind === 'UNKNOWN';

        bump(kind);
        edges.push({
          id: `e_${solidId}_${idx}`,
          sourceEdgeId: `edge:${idx}`,
          sourceFaceIds: uniqueFaceIds,
          sourceSolidId: solidId,
          componentId: solidId,
          kind,
          curveType,
          continuity,
          parameterRange: [Number(u0.toFixed(6)), Number(u1.toFixed(6))],
          points: pts,
          closed,
          degenerate: isDegenerate,
          periodicSeam: isSeam,
          visibleByDefault,
          provenance: 'OCCT_BREP',
          classificationConfidence: confidence,
          ...(maxNormalAngleDeg !== undefined ? { maxNormalAngleDeg } : {}),
          ...(curvatureJumpRel !== undefined ? { curvatureJumpRel } : {}),
        });
      } catch {
        bump('UNKNOWN');
        warnings.push(`Impossibile valutare la curva dello spigolo e_${idx}.`);
        edges.push({
          id: `e_${solidId}_${idx}`,
          sourceEdgeId: `edge:${idx}`,
          sourceFaceIds: uniqueFaceIds,
          sourceSolidId: solidId,
          componentId: solidId,
          kind: 'UNKNOWN',
          curveType: acc.curveType,
          continuity: 'UNKNOWN',
          parameterRange: [0, 0],
          points: [],
          closed: false,
          degenerate: true,
          periodicSeam: false,
          visibleByDefault: false,
          provenance: 'OCCT_BREP',
          classificationConfidence: 'UNCERTAIN',
        });
      } finally {
        safeDelete(cur);
      }
    }
  } finally {
    for (const acc of edgeAccum) safeDelete(acc.edgeShape);
    for (const f of seenFaces) safeDelete(f.face);
  }

  const displayedStaticEdgeCount = edges.filter((e) => e.visibleByDefault && e.points.length >= 2).length;
  return {
    edges,
    report: {
      backend: 'OCCT_BREP',
      topologicalEdgeCount: edges.length,
      countsByKind,
      displayedStaticEdgeCount,
      silhouetteSegmentCount: 0,
      extractMs,
      classifyMs: Number(classifyMsAcc.toFixed(2)),
      discretizeMs: Number(discretizeMsAcc.toFixed(2)),
      warnings,
      fallbackReasons,
    },
  };
}

function ax3ToScFrame(ax: any): ScFrame {
  const loc = ax.Location();
  const xd = ax.XDirection();
  const yd = ax.YDirection();
  try {
    return {
      origin: [loc.X(), loc.Y(), loc.Z()],
      x_axis: [xd.X(), xd.Y(), xd.Z()],
      y_axis: [yd.X(), yd.Y(), yd.Z()],
    };
  } finally {
    safeDelete(loc);
    safeDelete(xd);
    safeDelete(yd);
  }
}

function ax2ToScFrame(ax: any): ScFrame {
  const loc = ax.Location();
  const xd = ax.XDirection();
  const yd = ax.YDirection();
  try {
    return {
      origin: [loc.X(), loc.Y(), loc.Z()],
      x_axis: [xd.X(), xd.Y(), xd.Z()],
      y_axis: [yd.X(), yd.Y(), yd.Z()],
    };
  } finally {
    safeDelete(loc);
    safeDelete(xd);
    safeDelete(yd);
  }
}

function extractBsplineCurveRecord(bcHandle: any): { record: ScCurveRecord | null; reason?: string } {
  const bc = bcHandle && typeof bcHandle.get === 'function' ? bcHandle.get() : bcHandle;
  if (!bc) return { record: null, reason: 'null_bspline_curve_handle' };
  const degree = Number(bc.Degree());
  const nbPoles = Number(bc.NbPoles());
  const nbKnots = Number(bc.NbKnots());
  const isRational = Boolean(bc.IsRational());
  const knots: number[] = [];
  for (let i = 1; i <= nbKnots; i++) {
    const k = Number(bc.Knot(i));
    const m = Number(bc.Multiplicity(i));
    for (let r = 0; r < m; r++) knots.push(k);
  }
  if (knots.length !== nbPoles + degree + 1) {
    return { record: null, reason: `non_clamped_or_periodic_curve_knots:${knots.length}!=${nbPoles + degree + 1}` };
  }
  if (isRational) {
    const homogeneous: Array<[number, number, number, number]> = [];
    for (let i = 1; i <= nbPoles; i++) {
      const p = bc.Pole(i);
      const w = Number(bc.Weight(i));
      homogeneous.push([p.X() * w, p.Y() * w, p.Z() * w, w]);
      safeDelete(p);
    }
    return { record: { kind: 'rational_spline', knots, homogeneous } };
  }
  const points: Array<[number, number, number]> = [];
  for (let i = 1; i <= nbPoles; i++) {
    const p = bc.Pole(i);
    points.push([p.X(), p.Y(), p.Z()]);
    safeDelete(p);
  }
  return { record: { kind: 'spline', knots, points } };
}

function extractBsplineSurfaceRecord(bsHandle: any): { record: ScSurfaceRecord | null; reason?: string } {
  const bs = bsHandle && typeof bsHandle.get === 'function' ? bsHandle.get() : bsHandle;
  if (!bs) return { record: null, reason: 'null_bspline_surface_handle' };
  const uDeg = Number(bs.UDegree());
  const vDeg = Number(bs.VDegree());
  const nbUPoles = Number(bs.NbUPoles());
  const nbVPoles = Number(bs.NbVPoles());
  const nbUKnots = Number(bs.NbUKnots());
  const nbVKnots = Number(bs.NbVKnots());
  const isRational = Boolean(bs.IsURational() || bs.IsVRational());

  const uKnots: number[] = [];
  for (let i = 1; i <= nbUKnots; i++) {
    const k = Number(bs.UKnot(i));
    const m = Number(bs.UMultiplicity(i));
    for (let r = 0; r < m; r++) uKnots.push(k);
  }
  const vKnots: number[] = [];
  for (let i = 1; i <= nbVKnots; i++) {
    const k = Number(bs.VKnot(i));
    const m = Number(bs.VMultiplicity(i));
    for (let r = 0; r < m; r++) vKnots.push(k);
  }
  if (uKnots.length !== nbUPoles + uDeg + 1 || vKnots.length !== nbVPoles + vDeg + 1) {
    return {
      record: null,
      reason: `non_clamped_or_periodic_surface_knots:u=${uKnots.length}/${nbUPoles + uDeg + 1},v=${vKnots.length}/${nbVPoles + vDeg + 1}`,
    };
  }
  if (isRational) {
    const homogeneous: Array<Array<[number, number, number, number]>> = [];
    for (let iu = 1; iu <= nbUPoles; iu++) {
      const row: Array<[number, number, number, number]> = [];
      for (let iv = 1; iv <= nbVPoles; iv++) {
        const p = bs.Pole(iu, iv);
        const w = Number(bs.Weight(iu, iv));
        row.push([p.X() * w, p.Y() * w, p.Z() * w, w]);
        safeDelete(p);
      }
      homogeneous.push(row);
    }
    return { record: { kind: 'rational_spline', u_knots: uKnots, v_knots: vKnots, homogeneous } };
  }
  const points: Array<Array<[number, number, number]>> = [];
  for (let iu = 1; iu <= nbUPoles; iu++) {
    const row: Array<[number, number, number]> = [];
    for (let iv = 1; iv <= nbVPoles; iv++) {
      const p = bs.Pole(iu, iv);
      row.push([p.X(), p.Y(), p.Z()]);
      safeDelete(p);
    }
    points.push(row);
  }
  return { record: { kind: 'spline', u_knots: uKnots, v_knots: vKnots, points } };
}

function surfaceTypeName(oc: any, st: any): string {
  const S = oc.GeomAbs_SurfaceType;
  if (st === S.GeomAbs_Plane) return 'PLANE';
  if (st === S.GeomAbs_Cylinder) return 'CYLINDER';
  if (st === S.GeomAbs_Cone) return 'CONE';
  if (st === S.GeomAbs_Sphere) return 'SPHERE';
  if (st === S.GeomAbs_Torus) return 'TORUS';
  if (st === S.GeomAbs_BezierSurface) return 'BEZIER_SURFACE';
  if (st === S.GeomAbs_BSplineSurface) return 'BSPLINE_SURFACE';
  if (st === S.GeomAbs_SurfaceOfRevolution) return 'SURFACE_OF_REVOLUTION';
  if (st === S.GeomAbs_SurfaceOfExtrusion) return 'SURFACE_OF_EXTRUSION';
  if (st === S.GeomAbs_OffsetSurface) return 'OFFSET_SURFACE';
  return 'OTHER_SURFACE';
}

function curveTypeName(oc: any, ct: any): string {
  const C = oc.GeomAbs_CurveType;
  if (ct === C.GeomAbs_Line) return 'LINE';
  if (ct === C.GeomAbs_Circle) return 'CIRCLE';
  if (ct === C.GeomAbs_Ellipse) return 'ELLIPSE';
  if (ct === C.GeomAbs_Hyperbola) return 'HYPERBOLA';
  if (ct === C.GeomAbs_Parabola) return 'PARABOLA';
  if (ct === C.GeomAbs_BezierCurve) return 'BEZIER_CURVE';
  if (ct === C.GeomAbs_BSplineCurve) return 'BSPLINE_CURVE';
  if (ct === C.GeomAbs_OffsetCurve) return 'OFFSET_CURVE';
  return 'OTHER_CURVE';
}

function chainOrientedEdges(
  items: Array<{ edgeIdx: number; forward: boolean; start: Vec3; end: Vec3 }>,
  tol: number
): ScOrientedEdge[][] {
  if (items.length === 0) return [];
  const used = new Array<boolean>(items.length).fill(false);
  const loops: ScOrientedEdge[][] = [];

  for (let i = 0; i < items.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const loop: ScOrientedEdge[] = [{ edge: items[i].edgeIdx, forward: items[i].forward }];
    const startLoop = items[i].start;
    let currEnd = items[i].end;
    let progressed = true;

    while (progressed && norm3(sub3(currEnd, startLoop)) > tol) {
      progressed = false;
      let bestJ = -1;
      let bestDist = tol;
      for (let j = 0; j < items.length; j++) {
        if (used[j]) continue;
        const d = norm3(sub3(items[j].start, currEnd));
        if (d <= bestDist) {
          bestDist = d;
          bestJ = j;
        }
      }
      if (bestJ >= 0) {
        used[bestJ] = true;
        loop.push({ edge: items[bestJ].edgeIdx, forward: items[bestJ].forward });
        currEnd = items[bestJ].end;
        progressed = true;
      } else {
        // Fallback: allow slightly wider tolerance to avoid breaking nearly-closed STEP wires
        let wideJ = -1;
        let wideDist = Math.max(tol * 20, 0.05);
        for (let j = 0; j < items.length; j++) {
          if (used[j]) continue;
          const d = norm3(sub3(items[j].start, currEnd));
          if (d <= wideDist) {
            wideDist = d;
            wideJ = j;
          }
        }
        if (wideJ >= 0) {
          used[wideJ] = true;
          loop.push({ edge: items[wideJ].edgeIdx, forward: items[wideJ].forward });
          currEnd = items[wideJ].end;
          progressed = true;
        }
      }
    }
    loops.push(loop);
  }
  return loops;
}

function evalSurfacePt(surf: any, u: number, v: number): Vec3 {
  const gp = surf.Value(u, v);
  const p: Vec3 = [gp.X(), gp.Y(), gp.Z()];
  safeDelete(gp);
  return p;
}

function circumcircle3D(a: Vec3, b: Vec3, c: Vec3): { center: Vec3; normal: Vec3; xAxis: Vec3; yAxis: Vec3; radius: number } | null {
  const ab = sub3(b, a);
  const ac = sub3(c, a);
  const nRaw = cross3(ab, ac);
  const nLen = norm3(nRaw);
  if (nLen <= 1e-10) return null;
  const normal: Vec3 = [nRaw[0] / nLen, nRaw[1] / nLen, nRaw[2] / nLen];
  const ab2 = dot3(ab, ab);
  const ac2 = dot3(ac, ac);
  const denom = 2 * nLen * nLen;
  const c1 = cross3(nRaw, ab);
  const c2 = cross3(ac, nRaw);
  const offset: Vec3 = [
    (ac2 * c1[0] + ab2 * c2[0]) / denom,
    (ac2 * c1[1] + ab2 * c2[1]) / denom,
    (ac2 * c1[2] + ab2 * c2[2]) / denom,
  ];
  const center = add3(a, offset);
  const radius = norm3(sub3(a, center));
  if (!(radius > 1e-7 && Number.isFinite(radius))) return null;
  const xRaw = sub3(a, center);
  const xAxis: Vec3 = [xRaw[0] / radius, xRaw[1] / radius, xRaw[2] / radius];
  const yAxis = cross3(normal, xAxis);
  return { center, normal, xAxis, yAxis, radius };
}

function reconstructConeFromSurface(
  surf: any,
  u0: number,
  u1: number,
  v0: number,
  v1: number
): ScSurfaceRecord | null {
  if (!Number.isFinite(u0) || !Number.isFinite(u1) || !Number.isFinite(v0) || !Number.isFinite(v1)) return null;
  const du = u1 - u0;
  const dvParam = v1 - v0;
  if (Math.abs(du) < 1e-5 || Math.abs(dvParam) < 1e-7) return null;

  const uSpan = Math.min(Math.abs(du), Math.PI * 1.5);
  const uA = u0 + du * 0.08;
  const uB = uA + Math.sign(du) * (uSpan * 0.42);
  const uC = uA + Math.sign(du) * (uSpan * 0.84);
  const vLo = v0 + dvParam * 0.1;
  const vHi = v0 + dvParam * 0.9;

  // Try vLo first, falling back to vHi if vLo is at the cone apex (r -> 0)
  let c0 = circumcircle3D(evalSurfacePt(surf, uA, vLo), evalSurfacePt(surf, uB, vLo), evalSurfacePt(surf, uC, vLo));
  let vBase = vLo;
  let vOther = vHi;
  if (!c0) {
    c0 = circumcircle3D(evalSurfacePt(surf, uA, vHi), evalSurfacePt(surf, uB, vHi), evalSurfacePt(surf, uC, vHi));
    vBase = vHi;
    vOther = vLo;
  }
  if (!c0) return null;

  const pOther = evalSurfacePt(surf, uA, vOther);
  const dOther = sub3(pOther, c0.center);
  let h = dot3(dOther, c0.normal);
  let axis = c0.normal;
  let yAxis = c0.yAxis;
  if (Math.abs(h) < 1e-7) return null;
  if (h < 0) {
    h = -h;
    axis = [-axis[0], -axis[1], -axis[2]];
    yAxis = [-yAxis[0], -yAxis[1], -yAxis[2]];
  }
  const radialVec = sub3(dOther, mul3(axis, h));
  const rOther = norm3(radialVec);
  const half_angle = Math.atan2(rOther - c0.radius, h);
  if (!Number.isFinite(half_angle) || Math.abs(half_angle) >= Math.PI * 0.499) return null;

  // Independent residual check at 3 interior samples
  const tanHalf = Math.tan(half_angle);
  for (const uf of [0.25, 0.5, 0.75]) {
    for (const vf of [0.25, 0.75]) {
      const q = evalSurfacePt(surf, u0 + du * uf, v0 + dvParam * vf);
      const dq = sub3(q, c0.center);
      const hq = dot3(dq, axis);
      const rq = norm3(sub3(dq, mul3(axis, hq)));
      const expected = Math.max(0, c0.radius + hq * tanHalf);
      if (Math.abs(rq - expected) > Math.max(1e-3, 1e-4 * Math.max(1, c0.radius, rOther))) {
        return null;
      }
    }
  }

  return {
    kind: 'cone',
    frame: { origin: c0.center, x_axis: c0.xAxis, y_axis: yAxis },
    radius_at_origin: c0.radius,
    half_angle,
  };
}

function reconstructTorusFromSurface(
  surf: any,
  u0: number,
  u1: number,
  v0: number,
  v1: number
): ScSurfaceRecord | null {
  if (!Number.isFinite(u0) || !Number.isFinite(u1) || !Number.isFinite(v0) || !Number.isFinite(v1)) return null;
  const du = u1 - u0;
  const dv = v1 - v0;
  if (Math.abs(du) < 1e-4 || Math.abs(dv) < 1e-4) return null;

  const vSpan = Math.min(Math.abs(dv), Math.PI * 1.5);
  const vA = v0 + dv * 0.08;
  const vB = vA + Math.sign(dv) * (vSpan * 0.42);
  const vC = vA + Math.sign(dv) * (vSpan * 0.84);

  const uSpan = Math.min(Math.abs(du), Math.PI * 1.5);
  const uA = u0 + du * 0.08;
  const uB = uA + Math.sign(du) * (uSpan * 0.42);
  const uC = uA + Math.sign(du) * (uSpan * 0.84);

  const mA = circumcircle3D(evalSurfacePt(surf, uA, vA), evalSurfacePt(surf, uA, vB), evalSurfacePt(surf, uA, vC));
  const mB = circumcircle3D(evalSurfacePt(surf, uB, vA), evalSurfacePt(surf, uB, vB), evalSurfacePt(surf, uB, vC));
  const mC = circumcircle3D(evalSurfacePt(surf, uC, vA), evalSurfacePt(surf, uC, vB), evalSurfacePt(surf, uC, vC));
  if (!mA || !mB || !mC) return null;

  const majorCircle = circumcircle3D(mA.center, mB.center, mC.center);
  if (!majorCircle) return null;
  const minor = (mA.radius + mB.radius + mC.radius) / 3;
  const major = majorCircle.radius;

  // Independent residual check at 4 interior samples
  for (const uf of [0.2, 0.5, 0.8]) {
    for (const vf of [0.3, 0.7]) {
      const q = evalSurfacePt(surf, u0 + du * uf, v0 + dv * vf);
      const dq = sub3(q, majorCircle.center);
      const z = dot3(dq, majorCircle.normal);
      const rho = norm3(sub3(dq, mul3(majorCircle.normal, z)));
      const d = Math.hypot(rho - major, z);
      if (Math.abs(d - minor) > Math.max(1e-3, 1e-4 * Math.max(1, major, minor))) {
        return null;
      }
    }
  }

  return {
    kind: 'torus',
    frame: { origin: majorCircle.center, x_axis: majorCircle.xAxis, y_axis: majorCircle.yAxis },
    major_radius: major,
    minor_radius: minor,
    tube_start: 0,
  };
}

function extractBrepForSolidCraft(oc: any, shape: any, bounds: Bounds6): RawOcctBrepPayload {
  const t0 = performance.now();
  const diag = Math.max(
    1,
    Math.hypot(bounds[3] - bounds[0], bounds[4] - bounds[1], bounds[5] - bounds[2])
  );
  const chainTol = Math.max(1e-3, diag * 1e-4);

  const unsupportedEntities: UnsupportedBrepEntity[] = [];
  const scVertices: Array<{ point: [number, number, number] }> = [];
  const scEdges: ScEdge[] = [];
  const edgeShapes: any[] = [];
  const edgeEndpoints: Array<{ start: Vec3; end: Vec3; valid: boolean }> = [];
  const scFaces: ScFace[] = [];
  const seenFaces: any[] = [];

  const stats = {
    vertexCount: 0,
    edgeCount: 0,
    faceCount: 0,
    planeFaces: 0,
    cylinderFaces: 0,
    coneFaces: 0,
    sphereFaces: 0,
    torusFaces: 0,
    splineFaces: 0,
    unsupportedFaces: 0,
    lineEdges: 0,
    circleEdges: 0,
    ellipseEdges: 0,
    splineEdges: 0,
    unsupportedEdges: 0,
    degeneratedEdgesSkipped: 0,
    extractionDurationMs: 0,
  };

  const getOrAddEdge = (edgeShape: any, fid: number): { edgeIdx: number; start: Vec3; end: Vec3 } | null => {
    try {
      if (oc.BRep_Tool && typeof oc.BRep_Tool.Degenerated === 'function' && oc.BRep_Tool.Degenerated(edgeShape)) {
        stats.degeneratedEdgesSkipped++;
        return null;
      }
    } catch {
      // continue if Degenerated unavailable
    }

    for (let i = 0; i < edgeShapes.length; i++) {
      if (edgeShapes[i].IsSame(edgeShape)) {
        const ep = edgeEndpoints[i];
        return ep.valid ? { edgeIdx: i, start: ep.start, end: ep.end } : null;
      }
    }

    const cur = new oc.BRepAdaptor_Curve(edgeShape);
    try {
      const u0 = Number(cur.FirstParameter());
      const u1 = Number(cur.LastParameter());
      if (!Number.isFinite(u0) || !Number.isFinite(u1) || Math.abs(u1 - u0) <= 1e-10) {
        stats.degeneratedEdgesSkipped++;
        return null;
      }
      const gp0 = cur.Value(u0);
      const gp1 = cur.Value(u1);
      const p0: Vec3 = [gp0.X(), gp0.Y(), gp0.Z()];
      const p1: Vec3 = [gp1.X(), gp1.Y(), gp1.Z()];
      safeDelete(gp0);
      safeDelete(gp1);

      const ct = cur.GetType();
      const C = oc.GeomAbs_CurveType;
      let curveRec: ScCurveRecord | null = null;
      let interval: [number, number] = [u0, u1];

      if (ct === C.GeomAbs_Line) {
        if (norm3(sub3(p1, p0)) <= 1e-9) {
          stats.degeneratedEdgesSkipped++;
          return null;
        }
        curveRec = { kind: 'line', start: p0, end: p1 };
        interval = [0, 1];
        stats.lineEdges++;
      } else if (ct === C.GeomAbs_Circle) {
        const gc = cur.Circle();
        const ax = gc.Position();
        const radius = Number(gc.Radius());
        const frame = ax2ToScFrame(ax);
        safeDelete(ax);
        safeDelete(gc);
        if (radius > 1e-9) {
          curveRec = { kind: 'circle', frame, radius };
          stats.circleEdges++;
        }
      } else if (ct === C.GeomAbs_Ellipse) {
        const ge = cur.Ellipse();
        const ax = ge.Position();
        const maj = Number(ge.MajorRadius());
        const min = Number(ge.MinorRadius());
        const frame = ax2ToScFrame(ax);
        safeDelete(ax);
        safeDelete(ge);
        if (maj > 1e-9 && min > 1e-9) {
          curveRec = { kind: 'ellipse', frame, radii: [maj, min] };
          stats.ellipseEdges++;
        }
      } else if (ct === C.GeomAbs_BSplineCurve) {
        const bsc = cur.BSpline();
        const ex = extractBsplineCurveRecord(bsc);
        safeDelete(bsc);
        if (ex.record) {
          curveRec = ex.record;
          stats.splineEdges++;
        } else {
          unsupportedEntities.push({
            kind: 'curve',
            occtType: 'BSPLINE_CURVE',
            faceId: fid,
            edgeId: scEdges.length,
            reason: ex.reason ?? 'unsupported_bspline_curve',
          });
        }
      } else if (ct === C.GeomAbs_BezierCurve) {
        const bzc = cur.Bezier();
        const bz = bzc && typeof bzc.get === 'function' ? bzc.get() : bzc;
        if (bz) {
          const nbPoles = Number(bz.NbPoles());
          const deg = Math.max(1, nbPoles - 1);
          const knots: number[] = [];
          for (let i = 0; i <= deg; i++) knots.push(0);
          for (let i = 0; i <= deg; i++) knots.push(1);
          if (bz.IsRational()) {
            const homogeneous: Array<[number, number, number, number]> = [];
            for (let i = 1; i <= nbPoles; i++) {
              const p = bz.Pole(i);
              const w = Number(bz.Weight(i));
              homogeneous.push([p.X() * w, p.Y() * w, p.Z() * w, w]);
              safeDelete(p);
            }
            curveRec = { kind: 'rational_spline', knots, homogeneous };
          } else {
            const points: Array<[number, number, number]> = [];
            for (let i = 1; i <= nbPoles; i++) {
              const p = bz.Pole(i);
              points.push([p.X(), p.Y(), p.Z()]);
              safeDelete(p);
            }
            curveRec = { kind: 'spline', knots, points };
          }
          interval = [0, 1];
          stats.splineEdges++;
        }
        safeDelete(bzc);
      } else {
        unsupportedEntities.push({
          kind: 'curve',
          occtType: curveTypeName(oc, ct),
          faceId: fid,
          edgeId: scEdges.length,
          reason: `Unsupported curve type ${curveTypeName(oc, ct)}`,
        });
      }

      if (!curveRec) {
        stats.unsupportedEdges++;
        // Record placeholder so IsSame skips re-reporting on adjacent face
        edgeShapes.push(edgeShape);
        edgeEndpoints.push({ start: p0, end: p1, valid: false });
        scEdges.push({
          curve: { kind: 'line', start: p0, end: p1 },
          interval: [0, 1],
          externalEdgeId: scEdges.length,
        });
        return null;
      }

      const edgeIdx = scEdges.length;
      edgeShapes.push(edgeShape);
      edgeEndpoints.push({ start: p0, end: p1, valid: true });
      scEdges.push({
        curve: curveRec,
        interval,
        externalEdgeId: edgeIdx,
      });
      return { edgeIdx, start: p0, end: p1 };
    } finally {
      safeDelete(cur);
    }
  };

  const fExp = new oc.TopExp_Explorer(
    shape,
    oc.TopAbs_ShapeEnum.TopAbs_FACE,
    oc.TopAbs_ShapeEnum.TopAbs_SHAPE
  );
  try {
    while (fExp.More()) {
      const face = oc.TopoDS.Face(fExp.Current());
      fExp.Next();
      let dup = false;
      for (const prev of seenFaces) {
        if (prev.IsSame(face)) {
          dup = true;
          break;
        }
      }
      if (dup) {
        safeDelete(face);
        continue;
      }
      const fid = seenFaces.length;
      seenFaces.push(face);

      const faceOri = face.Orientation();
      const faceReversed = faceOri === oc.TopAbs_Orientation.TopAbs_REVERSED;
      const surf = new oc.BRepAdaptor_Surface(face, true);
      try {
        const st = surf.GetType();
        const S = oc.GeomAbs_SurfaceType;
        const u0 = Number(surf.FirstUParameter());
        const u1 = Number(surf.LastUParameter());
        const v0 = Number(surf.FirstVParameter());
        const v1 = Number(surf.LastVParameter());
        let surfRec: ScSurfaceRecord | null = null;

        if (st === S.GeomAbs_Plane) {
          const pl = surf.Plane();
          const ax = pl.Position();
          const f = ax3ToScFrame(ax);
          safeDelete(ax);
          safeDelete(pl);
          surfRec = { kind: 'plane', origin: f.origin, u_axis: f.x_axis, v_axis: f.y_axis };
          stats.planeFaces++;
        } else if (st === S.GeomAbs_Cylinder) {
          const cy = surf.Cylinder();
          const ax = cy.Position();
          const f = ax3ToScFrame(ax);
          const radius = Number(cy.Radius());
          safeDelete(ax);
          safeDelete(cy);
          surfRec = { kind: 'cylinder', frame: f, radius };
          stats.cylinderFaces++;
        } else if (st === S.GeomAbs_Cone) {
          let extractedCone = false;
          try {
            const co = surf.Cone();
            const ax = co.Position();
            const f = ax3ToScFrame(ax);
            const radius_at_origin = Number(co.RefRadius());
            const half_angle = Number(co.SemiAngle());
            safeDelete(ax);
            safeDelete(co);
            surfRec = { kind: 'cone', frame: f, radius_at_origin, half_angle };
            stats.coneFaces++;
            extractedCone = true;
          } catch {
            // replicad-opencascadejs omits gp_Cone binding; reconstruct exact cone analytically from surf.Value(u,v)
            const rec = reconstructConeFromSurface(surf, u0, u1, v0, v1);
            if (rec) {
              surfRec = rec;
              stats.coneFaces++;
              extractedCone = true;
            }
          }
          if (!extractedCone) {
            unsupportedEntities.push({
              kind: 'surface',
              occtType: 'CONE',
              faceId: fid,
              reason: 'unbound_gp_cone_and_reconstruction_failed',
            });
            stats.unsupportedFaces++;
          }
        } else if (st === S.GeomAbs_Sphere) {
          try {
            const sp = surf.Sphere();
            const ax = sp.Position();
            const f = ax3ToScFrame(ax);
            const radius = Number(sp.Radius());
            safeDelete(ax);
            safeDelete(sp);
            surfRec = { kind: 'sphere', frame: f, radius };
            stats.sphereFaces++;
          } catch {
            unsupportedEntities.push({
              kind: 'surface',
              occtType: 'SPHERE',
              faceId: fid,
              reason: 'unbound_gp_sphere',
            });
            stats.unsupportedFaces++;
          }
        } else if (st === S.GeomAbs_Torus) {
          let extractedTorus = false;
          try {
            const to = surf.Torus();
            const ax = to.Position();
            const f = ax3ToScFrame(ax);
            const major_radius = Number(to.MajorRadius());
            const minor_radius = Number(to.MinorRadius());
            safeDelete(ax);
            safeDelete(to);
            surfRec = { kind: 'torus', frame: f, major_radius, minor_radius, tube_start: 0 };
            stats.torusFaces++;
            extractedTorus = true;
          } catch {
            // replicad-opencascadejs may omit gp_Torus binding; reconstruct exact torus analytically from surf.Value(u,v)
            const rec = reconstructTorusFromSurface(surf, u0, u1, v0, v1);
            if (rec) {
              surfRec = rec;
              stats.torusFaces++;
              extractedTorus = true;
            }
          }
          if (!extractedTorus) {
            unsupportedEntities.push({
              kind: 'surface',
              occtType: 'TORUS',
              faceId: fid,
              reason: 'unbound_gp_torus_and_reconstruction_failed',
            });
            stats.unsupportedFaces++;
          }
        } else if (st === S.GeomAbs_BSplineSurface) {
          const bss = surf.BSpline();
          const ex = extractBsplineSurfaceRecord(bss);
          safeDelete(bss);
          if (ex.record) {
            surfRec = ex.record;
            stats.splineFaces++;
          } else {
            unsupportedEntities.push({
              kind: 'surface',
              occtType: 'BSPLINE_SURFACE',
              faceId: fid,
              reason: ex.reason ?? 'unsupported_bspline_surface',
            });
            stats.unsupportedFaces++;
          }
        } else if (st === S.GeomAbs_BezierSurface) {
          const bzs = surf.Bezier();
          const bz = bzs && typeof bzs.get === 'function' ? bzs.get() : bzs;
          if (bz) {
            const nu = Number(bz.NbUPoles());
            const nv = Number(bz.NbVPoles());
            const uDeg = Math.max(1, nu - 1);
            const vDeg = Math.max(1, nv - 1);
            const uKnots: number[] = [];
            for (let i = 0; i <= uDeg; i++) uKnots.push(0);
            for (let i = 0; i <= uDeg; i++) uKnots.push(1);
            const vKnots: number[] = [];
            for (let i = 0; i <= vDeg; i++) vKnots.push(0);
            for (let i = 0; i <= vDeg; i++) vKnots.push(1);
            if (bz.IsURational() || bz.IsVRational()) {
              const homogeneous: Array<Array<[number, number, number, number]>> = [];
              for (let iu = 1; iu <= nu; iu++) {
                const row: Array<[number, number, number, number]> = [];
                for (let iv = 1; iv <= nv; iv++) {
                  const p = bz.Pole(iu, iv);
                  const w = Number(bz.Weight(iu, iv));
                  row.push([p.X() * w, p.Y() * w, p.Z() * w, w]);
                  safeDelete(p);
                }
                homogeneous.push(row);
              }
              surfRec = { kind: 'rational_spline', u_knots: uKnots, v_knots: vKnots, homogeneous };
            } else {
              const points: Array<Array<[number, number, number]>> = [];
              for (let iu = 1; iu <= nu; iu++) {
                const row: Array<[number, number, number]> = [];
                for (let iv = 1; iv <= nv; iv++) {
                  const p = bz.Pole(iu, iv);
                  row.push([p.X(), p.Y(), p.Z()]);
                  safeDelete(p);
                }
                points.push(row);
              }
              surfRec = { kind: 'spline', u_knots: uKnots, v_knots: vKnots, points };
            }
            stats.splineFaces++;
          } else {
            stats.unsupportedFaces++;
          }
          safeDelete(bzs);
        } else {
          unsupportedEntities.push({
            kind: 'surface',
            occtType: surfaceTypeName(oc, st),
            faceId: fid,
            reason: `Unsupported surface type ${surfaceTypeName(oc, st)}`,
          });
          stats.unsupportedFaces++;
        }

        if (!surfRec) continue;

        // Extract wires/loops belonging to this face
        const loops: ScLoop[] = [];
        const wExp = new oc.TopExp_Explorer(
          face,
          oc.TopAbs_ShapeEnum.TopAbs_WIRE,
          oc.TopAbs_ShapeEnum.TopAbs_SHAPE
        );
        try {
          while (wExp.More()) {
            const wire = oc.TopoDS.Wire(wExp.Current());
            wExp.Next();
            const wireItems: Array<{ edgeIdx: number; forward: boolean; start: Vec3; end: Vec3 }> = [];
            const eExp = new oc.TopExp_Explorer(
              wire,
              oc.TopAbs_ShapeEnum.TopAbs_EDGE,
              oc.TopAbs_ShapeEnum.TopAbs_SHAPE
            );
            try {
              while (eExp.More()) {
                const edge = oc.TopoDS.Edge(eExp.Current());
                eExp.Next();
                const edgeOri = edge.Orientation();
                const forward = edgeOri !== oc.TopAbs_Orientation.TopAbs_REVERSED;
                const info = getOrAddEdge(edge, fid);
                if (!info) {
                  safeDelete(edge);
                  continue;
                }
                wireItems.push({
                  edgeIdx: info.edgeIdx,
                  forward,
                  start: forward ? info.start : info.end,
                  end: forward ? info.end : info.start,
                });
              }
            } finally {
              safeDelete(eExp);
              safeDelete(wire);
            }
            const chained = chainOrientedEdges(wireItems, chainTol);
            for (const cLoop of chained) {
              if (cLoop.length > 0) loops.push({ kind: 'edges', edges: cLoop });
            }
          }
        } finally {
          safeDelete(wExp);
        }

        const safeDom = (a: number, b: number): [number, number] => [
          Number.isFinite(a) ? a : -1e6,
          Number.isFinite(b) ? b : 1e6,
        ];

        scFaces.push({
          surface: surfRec,
          domain: [safeDom(u0, u1), safeDom(v0, v1)],
          loops,
          bound: 0,
          externalFaceId: fid,
          reversed: faceReversed,
        });
      } finally {
        safeDelete(surf);
      }
    }
  } finally {
    safeDelete(fExp);
    for (const f of seenFaces) safeDelete(f);
    for (const e of edgeShapes) safeDelete(e);
  }

  stats.vertexCount = scVertices.length;
  stats.edgeCount = scEdges.length;
  stats.faceCount = scFaces.length;
  stats.extractionDurationMs = Math.round(performance.now() - t0);

  const brep: Brep = {
    vertices: scVertices,
    edges: scEdges,
    faces: scFaces,
  };

  return { brep, unsupportedEntities, stats };
}

async function handleExtractBrep(payload: { handleId: string }): Promise<RawOcctBrepPayload> {
  const oc = await getOc();
  const entry = models.get(payload.handleId);
  if (!entry) throw new Error(`Unknown model handle: ${payload.handleId}`);
  return extractBrepForSolidCraft(oc, entry.shape, entry.bounds);
}

async function handleRelease(payload: { handleId: string }) {
  const entry = models.get(payload.handleId);
  if (entry) {
    safeDelete(entry.shape);
    models.delete(payload.handleId);
  }
  return { released: true };
}

if (!isMainThread && parentPort) {
  parentPort.on('message', async (msg: { reqId: number; op: string; payload: any }) => {
    try {
      let data: any;
      switch (msg.op) {
        case 'INIT':
        case 'PING':
          await getOc();
          data = { ready: true, pid: process.pid };
          break;
        case 'IMPORT':
          data = await handleImport(msg.payload);
          break;
        case 'PREPARE':
          data = await handlePrepare(msg.payload);
          break;
        case 'EXTRACT_BREP':
          data = await handleExtractBrep(msg.payload);
          break;
        case 'PROJECT':
          data = await handleProject(msg.payload);
          break;
        case 'SECTION':
          data = await handleSection(msg.payload);
          break;
        case 'CONCURRENT_SECTION':
          data = await handleConcurrentSection(msg.payload);
          break;
        case 'CONCURRENT_SECTOR_CUT':
          data = await handleConcurrentSectorCut(msg.payload);
          break;
        case 'MESH':
          data = await handleDisplayMesh(msg.payload);
          break;
        case 'FACE_FRAME':
          data = await handleFaceFrame(msg.payload);
          break;
        case 'RELEASE':
          data = await handleRelease(msg.payload);
          break;
        default:
          throw new Error(`Unknown OCCT worker op: ${msg.op}`);
      }
      parentPort!.postMessage({ reqId: msg.reqId, ok: true, data });
    } catch (err) {
      parentPort!.postMessage({
        reqId: msg.reqId,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });
}
