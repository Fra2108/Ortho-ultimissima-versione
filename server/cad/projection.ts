import type {
  CurveData,
  CurvePrimitive,
  CurveProvenance,
  CurveSemanticCategory,
  DraftEntityData,
  RuleDiagnosticRecord,
  Vec2,
  Vec3,
  ViewFrame,
  WireView,
} from './types.ts';
import type { ConeFeature, CylinderFeature, RawMesh } from './stepLoader.ts';
import { add3, cross3, dot3, mul3, norm3, sub3 } from './frames.ts';
import { deriveTolerances, type ProjectionTolerances } from './tolerances.ts';
import { analyzeBrepFeatures, type BrepAnalysisResult } from './brepAnalysis.ts';
import { buildAdaptiveDrafting, resolveDraftingCollinearity } from './drafting.ts';
import {
  filterDraftingByRetainedCurves,
  interpretViewCurves,
  validateProjectedFootprintAndOpenings,
  type RelevanceMode,
} from './relevance.ts';
import {
  classifyProjectionCurve,
  clipHiddenLinesAgainstVisibleRegions,
  hasSelfIntersection2D,
  interpretViewCurvesV3,
  resolveCoincidentCurves,
  suppressRedundantDraftEntities,
  validateCrossViewConsistencyV3,
  validateSectionTopology,
  type GeometryPrimitiveType,
} from './projectionV3.ts';
import { buildAndResolveVisibilityGraph } from './nextgen/visibilityGraph.ts';
import { resolveCoincidentCurvesV2 } from './nextgen/coincidenceResolverV2.ts';
import { enrichCurvesWithSemantics } from './nextgen/semanticClassifier.ts';
import { defaultIsoRuleEngine } from './nextgen/isoRuleEngine.ts';

export {
  classifyProjectionCurve,
  clipHiddenLinesAgainstVisibleRegions,
  interpretViewCurvesV3,
  resolveCoincidentCurves,
  suppressRedundantDraftEntities,
  validateCrossViewConsistencyV3,
  validateSectionTopology,
};

interface Tri3 {
  id: number;
  a: Vec3;
  b: Vec3;
  c: Vec3;
  ka: string;
  kb: string;
  kc: string;
  normal: Vec3;
  faceId: number;
  bodyId: number;
  smoothGroup: number;
  isPlanar: boolean;
  vNormals?: [Vec3, Vec3, Vec3];
  faceVNormals?: [Vec3, Vec3, Vec3];
}

interface ProjectedTri {
  triId: number;
  smoothGroup?: number;
  isGrazing?: boolean;
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
  cx: number; cy: number; cz: number;
  minX: number; minY: number; maxX: number; maxY: number;
  minZ: number;
  area2: number;
}

interface CandidateEdge {
  p0: Vec3;
  p1: Vec3;
  kind: 'SHARP' | 'OUTLINE' | 'TANGENT_FILLET';
  edgeId: number;
  faceIds: number[];
  t0: Tri3;
  t1?: Tri3;
  isIsophote?: boolean;
}

function quantKey(p: Vec3): string {
  return `${Math.round(p[0] * 10000)},${Math.round(p[1] * 10000)},${Math.round(p[2] * 10000)}`;
}

function edgeKey(k1: string, k2: string): string {
  return k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
}

export interface MeshTopology {
  tris: Tri3[];
  edges: Array<{ edgeId: number; p0: Vec3; p1: Vec3; adj: Tri3[] }>;
  cylinders: CylinderFeature[];
  cones: ConeFeature[];
  tol: ProjectionTolerances;
  brep: BrepAnalysisResult;
  filletFaceIds: Set<number>;
}

export function buildMeshTopology(raw: RawMesh, tol?: ProjectionTolerances): MeshTopology {
  const effectiveTol = tol ?? deriveTolerances('mm', raw.deflectionMm ?? 0.08, 1);
  const pos = raw.positions;
  const idx = raw.indices;
  const triCount = idx.length / 3;
  const triFace = new Int32Array(triCount);
  const faceCount = raw.faces.length;
  for (let fid = 0; fid < faceCount; fid++) {
    const f = raw.faces[fid];
    for (let t = f.first; t <= f.last && t < triCount; t++) {
      triFace[t] = fid;
    }
  }

  const tris: Tri3[] = [];
  const edgeMap = new Map<string, { p0: Vec3; p1: Vec3; adj: Tri3[] }>();
  const faceRefNormal: Array<Vec3 | null> = new Array(faceCount).fill(null);
  const facePlanar = new Uint8Array(faceCount).fill(1);
  const faceAreas: number[] = [];

  for (let t = 0; t < triCount; t++) {
    const i0 = idx[t * 3] * 3;
    const i1 = idx[t * 3 + 1] * 3;
    const i2 = idx[t * 3 + 2] * 3;
    const a: Vec3 = [pos[i0], pos[i0 + 1], pos[i0 + 2]];
    const b: Vec3 = [pos[i1], pos[i1 + 1], pos[i1 + 2]];
    const c: Vec3 = [pos[i2], pos[i2 + 1], pos[i2 + 2]];
    const cr = cross3(sub3(b, a), sub3(c, a));
    const len = norm3(cr);
    if (len <= 1e-12) continue;

    const normal: Vec3 = [cr[0] / len, cr[1] / len, cr[2] / len];
    const fid = triFace[t];
    if (fid >= 0 && fid < faceCount) {
      if (!faceRefNormal[fid]) {
        faceRefNormal[fid] = normal;
      } else if (dot3(faceRefNormal[fid]!, normal) < 0.9998) {
        facePlanar[fid] = 0;
      }
    }

    const ka = quantKey(a);
    const kb = quantKey(b);
    const kc = quantKey(c);

    const tri: Tri3 = {
      id: tris.length,
      a,
      b,
      c,
      ka,
      kb,
      kc,
      normal,
      faceId: fid,
      bodyId: raw.faceBodyIds?.[fid] ?? 0,
      smoothGroup: fid,
      isPlanar: true,
    };
    tris.push(tri);
    faceAreas.push(len);

    const verts: Array<[Vec3, Vec3, string, string]> = [
      [a, b, ka, kb],
      [b, c, kb, kc],
      [c, a, kc, ka],
    ];
    for (const [v0, v1, k0, k1] of verts) {
      if (k0 === k1) continue;
      const ek = edgeKey(k0, k1);
      let entry = edgeMap.get(ek);
      if (!entry) {
        entry = { p0: k0 < k1 ? v0 : v1, p1: k0 < k1 ? v1 : v0, adj: [] };
        edgeMap.set(ek, entry);
      }
      entry.adj.push(tri);
    }
  }

  for (const t of tris) {
    t.isPlanar = t.faceId >= 0 && t.faceId < faceCount ? facePlanar[t.faceId] === 1 : true;
  }

  // Union-Find smooth curved face groups across C1/G1 seam edges (e.g., 180-deg split cylinder B-Rep halves)
  const parent = new Int32Array(Math.max(1, faceCount));
  for (let i = 0; i < parent.length; i++) parent[i] = i;
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const unite = (x: number, y: number) => {
    const rx = find(x);
    const ry = find(y);
    if (rx !== ry) parent[ry] = rx;
  };

  const rawEdges = Array.from(edgeMap.values());
  const edges = rawEdges.map((e, edgeId) => ({ edgeId, p0: e.p0, p1: e.p1, adj: e.adj }));
  for (const e of edges) {
    if (e.adj.length === 2) {
      const t0 = e.adj[0];
      const t1 = e.adj[1];
      if (!t0.isPlanar && !t1.isPlanar && t0.faceId !== t1.faceId && dot3(t0.normal, t1.normal) >= 0.985) {
        if (t0.faceId >= 0 && t1.faceId >= 0 && t0.faceId < parent.length && t1.faceId < parent.length) {
          unite(t0.faceId, t1.faceId);
        }
      }
    }
  }

  // Build area-weighted smooth vertex normals per smooth curved group AND per B-Rep face
  const smoothAcc = new Map<string, [number, number, number]>();
  const faceAcc = new Map<string, [number, number, number]>();
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i];
    if (t.isPlanar) continue;
    const sg = t.faceId >= 0 && t.faceId < parent.length ? find(t.faceId) : t.faceId;
    t.smoothGroup = sg;
    const w = faceAreas[i];
    for (const k of [t.ka, t.kb, t.kc]) {
      const sk = `${sg}:${k}`;
      let acc = smoothAcc.get(sk);
      if (!acc) {
        acc = [0, 0, 0];
        smoothAcc.set(sk, acc);
      }
      acc[0] += t.normal[0] * w;
      acc[1] += t.normal[1] * w;
      acc[2] += t.normal[2] * w;

      const fk = `${t.faceId}:${k}`;
      let facc = faceAcc.get(fk);
      if (!facc) {
        facc = [0, 0, 0];
        faceAcc.set(fk, facc);
      }
      facc[0] += t.normal[0] * w;
      facc[1] += t.normal[1] * w;
      facc[2] += t.normal[2] * w;
    }
  }

  const smoothNorm = new Map<string, Vec3>();
  for (const [sk, acc] of smoothAcc.entries()) {
    const l = Math.hypot(acc[0], acc[1], acc[2]);
    if (l > 1e-12) {
      smoothNorm.set(sk, [acc[0] / l, acc[1] / l, acc[2] / l]);
    }
  }
  const faceNorm = new Map<string, Vec3>();
  for (const [fk, acc] of faceAcc.entries()) {
    const l = Math.hypot(acc[0], acc[1], acc[2]);
    if (l > 1e-12) {
      faceNorm.set(fk, [acc[0] / l, acc[1] / l, acc[2] / l]);
    }
  }

  for (const t of tris) {
    if (t.isPlanar) continue;
    const na = smoothNorm.get(`${t.smoothGroup}:${t.ka}`) ?? t.normal;
    const nb = smoothNorm.get(`${t.smoothGroup}:${t.kb}`) ?? t.normal;
    const nc = smoothNorm.get(`${t.smoothGroup}:${t.kc}`) ?? t.normal;
    t.vNormals = [na, nb, nc];
    const fa = faceNorm.get(`${t.faceId}:${t.ka}`) ?? t.normal;
    const fb = faceNorm.get(`${t.faceId}:${t.kb}`) ?? t.normal;
    const fc = faceNorm.get(`${t.faceId}:${t.kc}`) ?? t.normal;
    t.faceVNormals = [fa, fb, fc];
  }

  const brep = analyzeBrepFeatures(raw, effectiveTol);
  return {
    tris,
    edges,
    cylinders: raw.cylinders ?? [],
    cones: raw.cones ?? [],
    tol: effectiveTol,
    brep,
    filletFaceIds: brep.filletFaceIds,
  };
}

function projPt3(p: Vec3, vf: ViewFrame): [number, number, number] {
  const d = sub3(p, vf.origin);
  return [dot3(d, vf.right), dot3(d, vf.up), dot3(d, vf.view_direction)];
}

function projPt2(p: Vec3, vf: ViewFrame): Vec2 {
  const d = sub3(p, vf.origin);
  return [dot3(d, vf.right), dot3(d, vf.up)];
}

function buildSpatialGrid(tris: Tri3[], vf: ViewFrame) {
  const pTris: ProjectedTri[] = [];
  let gMinX = Infinity, gMinY = Infinity, gMaxX = -Infinity, gMaxY = -Infinity;

  for (const t of tris) {
    const viewCos = Math.abs(dot3(t.normal, vf.view_direction));
    if (viewCos <= 1e-4) continue;
    const isGrazing = viewCos < 0.35;
    const [ax, ay, az] = projPt3(t.a, vf);
    const [bx, by, bz] = projPt3(t.b, vf);
    const [cx, cy, cz] = projPt3(t.c, vf);
    const area2 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area2) <= 1e-7) continue;
    const minX = Math.min(ax, bx, cx);
    const minY = Math.min(ay, by, cy);
    const maxX = Math.max(ax, bx, cx);
    const maxY = Math.max(ay, by, cy);
    const minZ = Math.min(az, bz, cz);
    if (minX < gMinX) gMinX = minX;
    if (minY < gMinY) gMinY = minY;
    if (maxX > gMaxX) gMaxX = maxX;
    if (maxY > gMaxY) gMaxY = maxY;
    pTris.push({ triId: t.id, smoothGroup: t.smoothGroup, isGrazing, ax, ay, az, bx, by, bz, cx, cy, cz, minX, minY, maxX, maxY, minZ, area2 });
  }

  const gridN = pTris.length > 6000 ? 64 : 32;
  const spanX = Math.max(gMaxX - gMinX, 1e-3);
  const spanY = Math.max(gMaxY - gMinY, 1e-3);
  const cells: number[][] = Array.from({ length: gridN * gridN }, () => []);

  for (let i = 0; i < pTris.length; i++) {
    const pt = pTris[i];
    const x0 = Math.max(0, Math.min(gridN - 1, Math.floor(((pt.minX - gMinX) / spanX) * gridN)));
    const x1 = Math.max(0, Math.min(gridN - 1, Math.floor(((pt.maxX - gMinX) / spanX) * gridN)));
    const y0 = Math.max(0, Math.min(gridN - 1, Math.floor(((pt.minY - gMinY) / spanY) * gridN)));
    const y1 = Math.max(0, Math.min(gridN - 1, Math.floor(((pt.maxY - gMinY) / spanY) * gridN)));
    for (let gy = y0; gy <= y1; gy++) {
      for (let gx = x0; gx <= x1; gx++) {
        cells[gy * gridN + gx].push(i);
      }
    }
  }

  const seenTri = new Int32Array(pTris.length);
  let stamp = 0;
  const candidateTris: number[] = [];

  function gatherCandidateTriangles(x0: number, y0: number, x1: number, y1: number): number[] {
    stamp += 1;
    if (stamp >= 0x7fffffff) {
      seenTri.fill(0);
      stamp = 1;
    }
    candidateTris.length = 0;

    const minGx = Math.max(0, Math.min(gridN - 1, Math.floor(((Math.min(x0, x1) - gMinX) / spanX) * gridN)));
    const maxGx = Math.max(0, Math.min(gridN - 1, Math.floor(((Math.max(x0, x1) - gMinX) / spanX) * gridN)));
    const minGy = Math.max(0, Math.min(gridN - 1, Math.floor(((Math.min(y0, y1) - gMinY) / spanY) * gridN)));
    const maxGy = Math.max(0, Math.min(gridN - 1, Math.floor(((Math.max(y0, y1) - gMinY) / spanY) * gridN)));

    const cellArea = (maxGx - minGx + 1) * (maxGy - minGy + 1);
    if (cellArea <= 12) {
      for (let gy = minGy; gy <= maxGy; gy++) {
        const rowOff = gy * gridN;
        for (let gx = minGx; gx <= maxGx; gx++) {
          const bucket = cells[rowOff + gx];
          for (let k = 0; k < bucket.length; k++) {
            const idx = bucket[k];
            if (seenTri[idx] !== stamp) {
              seenTri[idx] = stamp;
              candidateTris.push(idx);
            }
          }
        }
      }
      return candidateTris;
    }

    let gx = Math.max(0, Math.min(gridN - 1, Math.floor(((x0 - gMinX) / spanX) * gridN)));
    let gy = Math.max(0, Math.min(gridN - 1, Math.floor(((y0 - gMinY) / spanY) * gridN)));
    const endGx = Math.max(0, Math.min(gridN - 1, Math.floor(((x1 - gMinX) / spanX) * gridN)));
    const endGy = Math.max(0, Math.min(gridN - 1, Math.floor(((y1 - gMinY) / spanY) * gridN)));

    const cellW = spanX / gridN;
    const cellH = spanY / gridN;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
    const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
    const tDeltaX = stepX !== 0 ? Math.abs(cellW / dx) : Infinity;
    const tDeltaY = stepY !== 0 ? Math.abs(cellH / dy) : Infinity;

    let tMaxX = Infinity;
    if (stepX > 0) tMaxX = (gMinX + (gx + 1) * cellW - x0) / dx;
    else if (stepX < 0) tMaxX = (gMinX + gx * cellW - x0) / dx;

    let tMaxY = Infinity;
    if (stepY > 0) tMaxY = (gMinY + (gy + 1) * cellH - y0) / dy;
    else if (stepY < 0) tMaxY = (gMinY + gy * cellH - y0) / dy;

    const maxSteps = (Math.abs(endGx - gx) + Math.abs(endGy - gy) + 2) * 2;
    for (let step = 0; step < maxSteps; step++) {
      const bucket = cells[gy * gridN + gx];
      for (let k = 0; k < bucket.length; k++) {
        const idx = bucket[k];
        if (seenTri[idx] !== stamp) {
          seenTri[idx] = stamp;
          candidateTris.push(idx);
        }
      }
      if (gx === endGx && gy === endGy) break;
      if (tMaxX < tMaxY) {
        tMaxX += tDeltaX;
        gx += stepX;
      } else {
        tMaxY += tDeltaY;
        gy += stepY;
      }
      if (gx < 0 || gx >= gridN || gy < 0 || gy >= gridN) break;
    }

    return candidateTris;
  }

  return { pTris, gatherCandidateTriangles };
}

/**
 * Exact analytical 2D Cyrus-Beck triangle clipping + linear-Z occlusion solver.
 * Returns disjoint sorted occluded parameter intervals [u, v] in [0, 1].
 */
export function clipEdgeAnalytical(
  x0: number, y0: number, z0: number,
  x1: number, y1: number, z1: number,
  excludeTri0: number,
  excludeTri1: number,
  pTris: ProjectedTri[],
  candidateIndices: number[],
  tol = 0.025,
  excludeSmoothGroup = -1
): Array<[number, number]> {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const eMinX = Math.min(x0, x1) - 1e-6;
  const eMaxX = Math.max(x0, x1) + 1e-6;
  const eMinY = Math.min(y0, y1) - 1e-6;
  const eMaxY = Math.max(y0, y1) + 1e-6;
  const eMaxRawZ = Math.max(z0, z1);

  const intervals: Array<[number, number]> = [];

  for (let k = 0; k < candidateIndices.length; k++) {
    const pt = pTris[candidateIndices[k]];
    if (pt.triId === excludeTri0 || pt.triId === excludeTri1) continue;
    // R041 / mesh isophote sagitta guard: only active for smooth mesh isophotes (excludeSmoothGroup >= 0)
    // against neighboring grazing facets on the SAME smooth surface patch.
    const effTol =
      excludeSmoothGroup >= 0 && pt.smoothGroup === excludeSmoothGroup
        ? pt.isGrazing
          ? Math.min(0.65, Math.max(tol, tol * 12))
          : Math.min(0.18, Math.max(tol, tol * 3))
        : tol;
    if (pt.minZ >= eMaxRawZ - effTol) continue;
    if (eMaxX < pt.minX || eMinX > pt.maxX || eMaxY < pt.minY || eMinY > pt.maxY) continue;

    const s = pt.area2 > 0 ? 1 : -1;
    const absArea = Math.abs(pt.area2);
    const baryEps = 1e-6 * absArea;

    const c0 = ((pt.bx - x0) * (pt.cy - y0) - (pt.by - y0) * (pt.cx - x0)) * s;
    const m0 = (dx * (pt.by - pt.cy) + dy * (pt.cx - pt.bx)) * s;

    const c1 = ((pt.cx - x0) * (pt.ay - y0) - (pt.cy - y0) * (pt.ax - x0)) * s;
    const m1 = (dx * (pt.cy - pt.ay) + dy * (pt.ax - pt.cx)) * s;

    const c2 = ((pt.ax - x0) * (pt.by - y0) - (pt.ay - y0) * (pt.bx - x0)) * s;
    const m2 = (dx * (pt.ay - pt.by) + dy * (pt.bx - pt.ax)) * s;

    let tLo = 0;
    let tHi = 1;

    if (Math.abs(m0) <= 1e-12) {
      if (c0 < -baryEps) continue;
    } else if (m0 > 0) {
      tLo = Math.max(tLo, (-baryEps - c0) / m0);
    } else {
      tHi = Math.min(tHi, (-baryEps - c0) / m0);
    }
    if (tLo >= tHi - 1e-6) continue;

    if (Math.abs(m1) <= 1e-12) {
      if (c1 < -baryEps) continue;
    } else if (m1 > 0) {
      tLo = Math.max(tLo, (-baryEps - c1) / m1);
    } else {
      tHi = Math.min(tHi, (-baryEps - c1) / m1);
    }
    if (tLo >= tHi - 1e-6) continue;

    if (Math.abs(m2) <= 1e-12) {
      if (c2 < -baryEps) continue;
    } else if (m2 > 0) {
      tLo = Math.max(tLo, (-baryEps - c2) / m2);
    } else {
      tHi = Math.min(tHi, (-baryEps - c2) / m2);
    }
    if (tLo >= tHi - 1e-6) continue;

    const zTri0 = (c0 * pt.az + c1 * pt.bz + c2 * pt.cz) / absArea;
    const zTriSlope = (m0 * pt.az + m1 * pt.bz + m2 * pt.cz) / absArea;
    const dConst = z0 - zTri0;
    const dSlope = dz - zTriSlope;

    let occLo = tLo;
    let occHi = tHi;
    if (Math.abs(dSlope) <= 1e-12) {
      if (dConst <= effTol) continue;
    } else if (dSlope > 0) {
      occLo = Math.max(occLo, (effTol - dConst) / dSlope);
    } else {
      occHi = Math.min(occHi, (effTol - dConst) / dSlope);
    }
    if (occLo >= occHi - 1e-5) continue;

    if (excludeSmoothGroup >= 0 && pt.smoothGroup === excludeSmoothGroup) {
      const tMid = (occLo + occHi) * 0.5;
      const b0 = c0 + m0 * tMid;
      const b1 = c1 + m1 * tMid;
      const b2 = c2 + m2 * tMid;
      if (Math.min(b0, b1, b2) <= 1e-3 * absArea) continue;
    }

    if (occLo < 0.01 && dConst + occLo * dSlope >= -1e-3 && dConst + occHi * dSlope > effTol * 2) {
      occLo = Math.min(occLo, 0);
      if (tLo < 0.01) occLo = tLo;
    }
    if (occHi > 0.99 && dConst + occHi * dSlope >= -1e-3 && dConst + occLo * dSlope > effTol * 2) {
      if (tHi > 0.99) occHi = tHi;
    }

    intervals.push([Math.max(0, occLo), Math.min(1, occHi)]);
  }

  if (intervals.length === 0) return [];
  intervals.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [intervals[0]];
  for (let i = 1; i < intervals.length; i++) {
    const [u, v] = intervals[i];
    const last = merged[merged.length - 1];
    if (u <= last[1] + 5e-4) {
      if (v > last[1]) last[1] = v;
    } else {
      merged.push([u, v]);
    }
  }
  return merged;
}

function lerp3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function extrapolatedEdgeNormal(t: Tri3, k0: string, k1: string): Vec3 {
  if (!t.faceVNormals) return t.normal;
  const entries: Array<[string, Vec3]> = [
    [t.ka, t.faceVNormals[0]],
    [t.kb, t.faceVNormals[1]],
    [t.kc, t.faceVNormals[2]],
  ];
  let ex = 0, ey = 0, ez = 0, ec = 0;
  let opp: Vec3 = t.normal;
  for (const [vk, vn] of entries) {
    if (vk === k0 || vk === k1) {
      ex += vn[0]; ey += vn[1]; ez += vn[2]; ec++;
    } else {
      opp = vn;
    }
  }
  if (ec === 0) return t.normal;
  const edgeAvg: Vec3 = [ex / ec, ey / ec, ez / ec];
  // Extrapolate half-triangle roll from opposite vertex toward the shared boundary edge
  const est: Vec3 = [
    edgeAvg[0] + 0.55 * (edgeAvg[0] - opp[0]),
    edgeAvg[1] + 0.55 * (edgeAvg[1] - opp[1]),
    edgeAvg[2] + 0.55 * (edgeAvg[2] - opp[2]),
  ];
  const l = norm3(est);
  return l > 1e-9 ? [est[0] / l, est[1] / l, est[2] / l] : t.normal;
}

function classifyEdgeSmoothness(
  e: { edgeId: number; p0: Vec3; p1: Vec3; adj: Tri3[] },
  topo: MeshTopology
): 'SHARP' | 'TANGENT_FILLET' | 'SEAM' {
  if (e.adj.length < 2) return 'SHARP';
  const t0 = e.adj[0];
  const t1 = e.adj[1];
  if (t0.faceId === t1.faceId) return 'SEAM';

  const d = Math.max(-1, Math.min(1, dot3(t0.normal, t1.normal)));
  const angle = Math.acos(d);
  const k0 = quantKey(e.p0);
  const k1 = quantKey(e.p1);
  const isFilletBoundary =
    topo.filletFaceIds.has(t0.faceId) || topo.filletFaceIds.has(t1.faceId);

  if (t0.isPlanar && t1.isPlanar) {
    // Distinct planar faces coplanar within split seam angle -> seam; real crease -> SHARP
    return angle <= 0.03 ? 'SEAM' : 'SHARP';
  }

  // Curved-to-curved boundary
  if (!t0.isPlanar && !t1.isPlanar) {
    if (t0.smoothGroup === t1.smoothGroup && (d >= 0.985 || (d >= 0.93 && dot3(extrapolatedEdgeNormal(t0, k0, k1), extrapolatedEdgeNormal(t1, k0, k1)) >= Math.max(0.986, d + 0.015)))) {
      return 'SEAM';
    }
    const n0 = extrapolatedEdgeNormal(t0, k0, k1);
    const n1 = extrapolatedEdgeNormal(t1, k0, k1);
    const dSeam = dot3(n0, n1);
    if (isFilletBoundary && (d >= 0.96 || dSeam >= 0.988)) {
      return 'TANGENT_FILLET';
    }
    if (d >= 0.985 || (d >= 0.94 && dSeam >= Math.max(0.988, d + 0.012))) {
      return 'TANGENT_FILLET';
    }
    return 'SHARP';
  }

  // Planar-to-curved G1 blend boundary (R010, R035): classify G1 fillet/blend transitions as TANGENT_FILLET rather than dropping or hardening
  if (d >= 0.985) return 'TANGENT_FILLET';
  if (d < 0.94) return 'SHARP';
  const curved = t0.isPlanar ? t1 : t0;
  const planar = t0.isPlanar ? t0 : t1;
  if (!curved.vNormals) return 'SHARP';
  const vEntries: Array<[string, Vec3]> = [
    [curved.ka, curved.vNormals[0]],
    [curved.kb, curved.vNormals[1]],
    [curved.kc, curved.vNormals[2]],
  ];
  let edgeSum = 0;
  let edgeCnt = 0;
  let oppVal = d;
  for (const [vk, vn] of vEntries) {
    const dv = dot3(vn, planar.normal);
    if (vk === k0 || vk === k1) {
      edgeSum += dv;
      edgeCnt++;
    } else {
      oppVal = dv;
    }
  }
  if (edgeCnt === 0) return 'SHARP';
  const dEdge = edgeSum / edgeCnt;
  if (dEdge > oppVal + 0.003 && dEdge + 0.65 * (dEdge - oppVal) >= 0.992) {
    return 'TANGENT_FILLET';
  }
  return 'SHARP';
}

function extractCandidateEdges(topo: MeshTopology, vf: ViewFrame): CandidateEdge[] {
  const candidates: CandidateEdge[] = [];
  const vdir = vf.view_direction;
  const silhouetteEps = 5e-4;

  for (const e of topo.edges) {
    if (e.adj.length === 1) {
      candidates.push({
        p0: e.p0,
        p1: e.p1,
        kind: 'SHARP',
        edgeId: e.edgeId,
        faceIds: [e.adj[0].faceId],
        t0: e.adj[0],
      });
    } else if (e.adj.length >= 2) {
      const t0 = e.adj[0];
      const t1 = e.adj[1];
      const f0 = dot3(t0.normal, vdir);
      const f1 = dot3(t1.normal, vdir);
      const d = dot3(t0.normal, t1.normal);
      const sameSmooth = !t0.isPlanar && !t1.isPlanar && t0.smoothGroup === t1.smoothGroup;

      // R047 + R032: Evaluate silhouette / horizon OUTLINE transitions BEFORE tangent/seam suppression!
      const isSilhouetteTransition =
        !sameSmooth &&
        Math.max(Math.abs(f0), Math.abs(f1)) > silhouetteEps &&
        ((f0 < -1e-4) !== (f1 < -1e-4)) &&
        (d >= 0.45 || topo.filletFaceIds.has(t0.faceId) || topo.filletFaceIds.has(t1.faceId));

      if (isSilhouetteTransition) {
        candidates.push({
          p0: e.p0,
          p1: e.p1,
          kind: 'OUTLINE',
          edgeId: e.edgeId,
          faceIds: [t0.faceId, t1.faceId],
          t0,
          t1,
        });
        continue;
      }

      if (t0.faceId !== t1.faceId) {
        const cls = classifyEdgeSmoothness(e, topo);
        if (cls === 'SHARP') {
          candidates.push({
            p0: e.p0,
            p1: e.p1,
            kind: 'SHARP',
            edgeId: e.edgeId,
            faceIds: [t0.faceId, t1.faceId],
            t0,
            t1,
          });
        } else if (cls === 'TANGENT_FILLET') {
          candidates.push({
            p0: e.p0,
            p1: e.p1,
            kind: 'TANGENT_FILLET',
            edgeId: e.edgeId,
            faceIds: [t0.faceId, t1.faceId],
            t0,
            t1,
          });
        } else if (e.adj.length > 2) {
          candidates.push({
            p0: e.p0,
            p1: e.p1,
            kind: 'SHARP',
            edgeId: e.edgeId,
            faceIds: [t0.faceId, t1.faceId],
            t0,
            t1,
          });
        }
      } else if (e.adj.length > 2) {
        candidates.push({
          p0: e.p0,
          p1: e.p1,
          kind: 'SHARP',
          edgeId: e.edgeId,
          faceIds: [t0.faceId, t1.faceId],
          t0,
          t1,
        });
      }
    }
  }

  // Smooth vertex-normal isophote contours (g = dot(vNormal, viewDir) = 0) across curved faces
  for (const t of topo.tris) {
    if (t.isPlanar || !t.vNormals) continue;
    const ga = dot3(t.vNormals[0], vdir);
    const gb = dot3(t.vNormals[1], vdir);
    const gc = dot3(t.vNormals[2], vdir);
    const pairs: Array<[Vec3, Vec3, number, number, number]> = [
      [t.a, t.b, ga, gb, gc],
      [t.b, t.c, gb, gc, ga],
      [t.c, t.a, gc, ga, gb],
    ];
    let emittedOnEdge = false;
    for (const [pa, pb, g0, g1, gOther] of pairs) {
      if (Math.abs(g0) <= 1e-4 && Math.abs(g1) <= 1e-4 && gOther > silhouetteEps && norm3(sub3(pb, pa)) > 1e-4) {
        candidates.push({
          p0: pa,
          p1: pb,
          kind: 'OUTLINE',
          edgeId: -1,
          faceIds: [t.faceId],
          t0: t,
          isIsophote: true,
        });
        emittedOnEdge = true;
      }
    }
    if (emittedOnEdge) continue;

    const gMin = Math.min(ga, gb, gc);
    const gMax = Math.max(ga, gb, gc);
    if (gMin > 1e-7 || gMax < -1e-7 || (gMax - gMin) <= silhouetteEps) continue;

    const crossings: Vec3[] = [];
    for (const [pa, pb, g0, g1] of pairs) {
      if ((g0 <= 0 && g1 > 0) || (g1 <= 0 && g0 > 0)) {
        const denom = g0 - g1;
        const alpha = Math.abs(denom) > 1e-12 ? g0 / denom : 0.5;
        crossings.push(lerp3(pa, pb, Math.max(0, Math.min(1, alpha))));
      }
    }
    if (crossings.length === 2 && norm3(sub3(crossings[1], crossings[0])) > 1e-4) {
      candidates.push({
        p0: crossings[0],
        p1: crossings[1],
        kind: 'OUTLINE',
        edgeId: -1,
        faceIds: [t.faceId],
        t0: t,
        isIsophote: true,
      });
    }
  }

  return candidates;
}

type SegItem = {
  p0: Vec2;
  p1: Vec2;
  dir: Vec2;
  theta: number;
  normalDist: number;
  mid: Vec2;
  t0: number;
  t1: number;
  kind: CurveData['kind'];
  visibility: CurveData['visibility'];
  tier: number; // 0=CUT_VIS, 1=SHARP_VIS, 2=OUTLINE_VIS, 3=TANGENT_FILLET_VIS, 4=SHARP_HID, 5=OUTLINE_HID, 6=TANGENT_FILLET_HID
  provenance?: CurveProvenance;
};

const TIER_SPEC: Array<{ kind: CurveData['kind']; visibility: CurveData['visibility'] }> = [
  { kind: 'CUT', visibility: 'VISIBLE' },
  { kind: 'SHARP', visibility: 'VISIBLE' },
  { kind: 'OUTLINE', visibility: 'VISIBLE' },
  { kind: 'TANGENT_FILLET', visibility: 'VISIBLE' },
  { kind: 'SHARP', visibility: 'HIDDEN' },
  { kind: 'OUTLINE', visibility: 'HIDDEN' },
  { kind: 'TANGENT_FILLET', visibility: 'HIDDEN' },
];

function tierOf(kind: CurveData['kind'], visibility: CurveData['visibility']): number {
  if (kind === 'CUT') return 0;
  if (visibility === 'VISIBLE') {
    if (kind === 'SHARP') return 1;
    if (kind === 'OUTLINE') return 2;
    return 3;
  }
  if (kind === 'SHARP') return 4;
  if (kind === 'OUTLINE') return 5;
  return 6;
}

function semanticCategoryOf(kind: CurveData['kind'], visibility: CurveData['visibility']): CurveSemanticCategory {
  if (kind === 'CUT') return 'SECTION_CUT';
  if (visibility === 'HIDDEN') return 'HIDDEN_EDGE';
  if (kind === 'OUTLINE') return 'SILHOUETTE';
  if (kind === 'TANGENT_FILLET') return 'TANGENT_FILLET';
  return 'SHARP_EDGE';
}

function mergeIntervalList(arr: Array<[number, number]>, gapTol = 0.02): Array<[number, number]> {
  if (arr.length === 0) return [];
  arr.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [[arr[0][0], arr[0][1]]];
  for (let i = 1; i < arr.length; i++) {
    const [u, v] = arr[i];
    const last = merged[merged.length - 1];
    if (u <= last[1] + gapTol) {
      if (v > last[1]) last[1] = v;
    } else {
      merged.push([u, v]);
    }
  }
  return merged;
}

function subtractIntervals(
  subject: Array<[number, number]>,
  blockers: Array<[number, number]>,
  trimTol = 0.02
): Array<[number, number]> {
  let pieces = subject;
  for (const [va, vb] of blockers) {
    const next: Array<[number, number]> = [];
    for (const [pa, pb] of pieces) {
      if (vb <= pa + trimTol || va >= pb - trimTol) {
        next.push([pa, pb]);
      } else {
        if (va - pa > trimTol) next.push([pa, va]);
        if (pb - vb > trimTol) next.push([vb, pb]);
      }
    }
    pieces = next;
    if (pieces.length === 0) break;
  }
  return pieces;
}

/**
 * Fits a 2D circle via Kasa least-squares. Rejects straight/collinear lines and zig-zags.
 */
function fitCircle2D(pts: Vec2[]): { cx: number; cy: number; r: number; maxErr: number; closed: boolean; startAngle: number; endAngle: number; ccw: boolean } | null {
  const closed = Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) <= 0.06;
  const ring = closed ? pts.slice(0, -1) : pts;
  const n = ring.length;
  if (n < 4) return null;

  // Reject sharp-bend corners or mixed straight-leg chains for small n
  const chordLens: number[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    chordLens.push(Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]));
  }
  if (n === 4) {
    if (closed) return null;
    const minC = Math.min(...chordLens);
    const maxC = Math.max(...chordLens);
    if (minC < 0.05 || maxC / minC > 2.2) return null;
    // Reject straight lines (require meaningful sagitta above end-to-end chord)
    const cx0 = pts[0][0], cy0 = pts[0][1];
    const cdx = pts[pts.length - 1][0] - cx0;
    const cdy = pts[pts.length - 1][1] - cy0;
    const chord = Math.hypot(cdx, cdy);
    if (chord < 0.2) return null;
    let maxSag = 0;
    for (let i = 1; i + 1 < pts.length; i++) {
      const sag = Math.abs((pts[i][0] - cx0) * cdy - (pts[i][1] - cy0) * cdx) / chord;
      if (sag > maxSag) maxSag = sag;
    }
    if (maxSag < Math.max(0.05, chord * 0.025)) return null;
  }

  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) {
    mx += ring[i][0];
    my += ring[i][1];
  }
  mx /= n;
  my /= n;

  let sxx = 0, syy = 0, sxy = 0, sx3 = 0, sy3 = 0, sx2y = 0, sxy2 = 0;
  for (let i = 0; i < n; i++) {
    const x = ring[i][0] - mx;
    const y = ring[i][1] - my;
    const x2 = x * x;
    const y2 = y * y;
    sxx += x2; syy += y2; sxy += x * y;
    sx3 += x2 * x; sy3 += y2 * y; sx2y += x2 * y; sxy2 += x * y2;
  }

  const det = sxx * syy - sxy * sxy;
  if (Math.abs(det) <= 1e-10 * Math.max(1, sxx * syy)) return null;
  const rhs1 = 0.5 * (sx3 + sxy2);
  const rhs2 = 0.5 * (sx2y + sy3);
  const uc = (rhs1 * syy - rhs2 * sxy) / det;
  const vc = (sxx * rhs2 - sxy * rhs1) / det;
  const cx = mx + uc;
  const cy = my + vc;

  let rSum = 0;
  const dists = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const d = Math.hypot(ring[i][0] - cx, ring[i][1] - cy);
    dists[i] = d;
    rSum += d;
  }
  const r = rSum / n;
  const maxR = n === 4 ? 1500 : 5000;
  if (!Number.isFinite(r) || r < 0.3 || r > maxR) return null;

  let maxErr = 0;
  for (let i = 0; i < n; i++) {
    const err = Math.abs(dists[i] - r);
    if (err > maxErr) maxErr = err;
  }
  const errTol = n === 4 ? Math.max(0.018, r * 0.008) : Math.max(0.035, r * 0.012);
  if (maxErr > errTol) return null;

  // Verify points advance monotonically around center (prevents back-and-forth noise fitting)
  let totalSignedSweep = 0;
  let stepSign = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a0 = Math.atan2(pts[i][1] - cy, pts[i][0] - cx);
    const a1 = Math.atan2(pts[i + 1][1] - cy, pts[i + 1][0] - cx);
    let da = a1 - a0;
    while (da <= -Math.PI) da += Math.PI * 2;
    while (da > Math.PI) da -= Math.PI * 2;
    if (n === 4) {
      if (Math.abs(da) < 0.04) return null;
      const sg = da > 0 ? 1 : -1;
      if (stepSign === 0) stepSign = sg;
      else if (sg !== stepSign) return null;
    }
    totalSignedSweep += da;
  }
  const minSweep = n === 4 ? (12 * Math.PI) / 180 : (18 * Math.PI) / 180;
  if (Math.abs(totalSignedSweep) < minSweep) return null;

  const startAngle = Math.atan2(pts[0][1] - cy, pts[0][0] - cx);
  const endAngle = Math.atan2(pts[pts.length - 1][1] - cy, pts[pts.length - 1][0] - cx);
  const isFullClosed = closed && Math.abs(totalSignedSweep) >= (320 * Math.PI) / 180;
  return {
    cx,
    cy,
    r,
    maxErr,
    closed: isFullClosed,
    startAngle,
    endAngle,
    ccw: totalSignedSweep > 0,
  };
}

/**
 * Fits a 2D axis-aligned/rotated ellipse from >= 8 points via linear conic least-squares.
 */
function fitEllipse2D(pts: Vec2[]): Extract<CurvePrimitive, { type: 'ellipse' }> | null {
  const closed = Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) <= 0.06;
  const ring = closed ? pts.slice(0, -1) : pts;
  const n = ring.length;
  if (n < 8) return null;

  // Shift to centroid and normalize scale for conditioning
  let mx = 0, my = 0;
  for (const [x, y] of ring) { mx += x; my += y; }
  mx /= n; my /= n;
  let scale = 0;
  for (const [x, y] of ring) scale = Math.max(scale, Math.hypot(x - mx, y - my));
  if (scale < 0.3) return null;

  // Solve a*x^2 + b*x*y + c*y^2 + d*x + e*y = -1 using Gaussian elimination on 5x5 normal equations
  const M = Array.from({ length: 5 }, () => new Float64Array(5));
  const rhs = new Float64Array(5);

  for (const [px, py] of ring) {
    const x = (px - mx) / scale;
    const y = (py - my) / scale;
    const row = [x * x, x * y, y * y, x, y];
    for (let r = 0; r < 5; r++) {
      rhs[r] -= row[r];
      for (let c = 0; c < 5; c++) {
        M[r][c] += row[r] * row[c];
      }
    }
  }

  // Gaussian elimination with partial pivoting
  for (let col = 0; col < 5; col++) {
    let piv = col;
    for (let r = col + 1; r < 5; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    }
    if (Math.abs(M[piv][col]) < 1e-10) return null;
    if (piv !== col) {
      [M[col], M[piv]] = [M[piv], M[col]];
      const tr = rhs[col]; rhs[col] = rhs[piv]; rhs[piv] = tr;
    }
    const diag = M[col][col];
    for (let c = col; c < 5; c++) M[col][c] /= diag;
    rhs[col] /= diag;
    for (let r = 0; r < 5; r++) {
      if (r === col) continue;
      const f = M[r][col];
      for (let c = col; c < 5; c++) M[r][c] -= f * M[col][c];
      rhs[r] -= f * rhs[col];
    }
  }

  const [A, B, C, D, E] = [rhs[0], rhs[1], rhs[2], rhs[3], rhs[4]];
  const F = 1;
  const disc = B * B - 4 * A * C;
  if (disc >= -1e-6) return null; // must be ellipse

  const denom = 4 * A * C - B * B;
  const cxNorm = (B * E - 2 * C * D) / denom;
  const cyNorm = (B * D - 2 * A * E) / denom;
  const num = 2 * (A * cxNorm * cxNorm + B * cxNorm * cyNorm + C * cyNorm * cyNorm - F);
  if (num <= 0 && A + C > 0) return null;

  const rot = 0.5 * Math.atan2(B, A - C);
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);
  const A_ = A * cosR * cosR + B * cosR * sinR + C * sinR * sinR;
  const C_ = A * sinR * sinR - B * cosR * sinR + C * cosR * cosR;
  const rhsConst = -(A * cxNorm * cxNorm + B * cxNorm * cyNorm + C * cyNorm * cyNorm + D * cxNorm + E * cyNorm + F);
  if (rhsConst / A_ <= 0 || rhsConst / C_ <= 0) return null;

  let rx = Math.sqrt(rhsConst / A_) * scale;
  let ry = Math.sqrt(rhsConst / C_) * scale;
  let finalRot = rot;
  if (rx < ry) {
    const tmp = rx; rx = ry; ry = tmp;
    finalRot += Math.PI / 2;
  }
  const cx = mx + cxNorm * scale;
  const cy = my + cyNorm * scale;
  if (!Number.isFinite(rx) || !Number.isFinite(ry) || ry < 0.25) return null;
  if (ry / rx > 0.992) return null; // nearly circular, leave to circle fitter

  // Compute radial residual error in ellipse local frame
  const cRot = Math.cos(-finalRot);
  const sRot = Math.sin(-finalRot);
  let maxDistErr = 0;
  let totalSweep = 0;
  let prevAng: number | null = null;
  for (const [px, py] of pts) {
    const dx = px - cx;
    const dy = py - cy;
    const lx = dx * cRot - dy * sRot;
    const ly = dx * sRot + dy * cRot;
    const normR = Math.hypot(lx / rx, ly / ry);
    const estErr = Math.abs(normR - 1) * ry;
    if (estErr > maxDistErr) maxDistErr = estErr;
    const ang = Math.atan2(ly / ry, lx / rx);
    if (prevAng !== null) {
      let da = ang - prevAng;
      while (da <= -Math.PI) da += Math.PI * 2;
      while (da > Math.PI) da -= Math.PI * 2;
      totalSweep += da;
    }
    prevAng = ang;
  }
  if (maxDistErr > Math.max(0.05, rx * 0.015)) return null;
  if (Math.abs(totalSweep) < (40 * Math.PI) / 180) return null;

  const p0 = pts[0];
  const pEnd = pts[pts.length - 1];
  const lx0 = (p0[0] - cx) * cRot - (p0[1] - cy) * sRot;
  const ly0 = (p0[0] - cx) * sRot + (p0[1] - cy) * cRot;
  const lx1 = (pEnd[0] - cx) * cRot - (pEnd[1] - cy) * sRot;
  const ly1 = (pEnd[0] - cx) * sRot + (pEnd[1] - cy) * cRot;

  return {
    type: 'ellipse',
    center: [cx, cy],
    rx,
    ry,
    rotation: finalRot,
    startAngle: Math.atan2(ly0 / ry, lx0 / rx),
    endAngle: Math.atan2(ly1 / ry, lx1 / rx),
    ccw: totalSweep > 0,
    isFull: closed && Math.abs(totalSweep) >= (320 * Math.PI) / 180,
  };
}

export function classifyPrimitive(pts: Vec2[]): CurvePrimitive | undefined {
  if (pts.length < 4) return undefined;
  const circ = fitCircle2D(pts);
  if (circ) {
    if (circ.closed) {
      return { type: 'circle', center: [circ.cx, circ.cy], radius: circ.r };
    }
    return {
      type: 'arc',
      center: [circ.cx, circ.cy],
      radius: circ.r,
      startAngle: circ.startAngle,
      endAngle: circ.endAngle,
      ccw: circ.ccw,
    };
  }
  if (pts.length < 5) return undefined;
  const ell = fitEllipse2D(pts);
  if (ell) return ell;

  // Smooth curve chain (non-circular smooth spline / intersection curve):
  // Reject chains mixing long straight CAD lines with short curved chords.
  const closed = Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) <= 0.06;
  const segLens: number[] = [];
  let allSmooth = true;
  for (let i = 0; i + 1 < pts.length; i++) {
    segLens.push(Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]));
  }
  const sortedLens = [...segLens].sort((a, b) => a - b);
  const medLen = sortedLens[Math.floor(sortedLens.length / 2)] || 0;
  for (let i = 0; i < segLens.length; i++) {
    if (segLens[i] >= 1.8 && medLen > 1e-6 && segLens[i] / medLen > 2.8) {
      return undefined;
    }
  }

  for (let i = 1; i + 1 < pts.length; i++) {
    const dx0 = pts[i][0] - pts[i - 1][0];
    const dy0 = pts[i][1] - pts[i - 1][1];
    const dx1 = pts[i + 1][0] - pts[i][0];
    const dy1 = pts[i + 1][1] - pts[i][1];
    const l0 = segLens[i - 1];
    const l1 = segLens[i];
    if (l0 > 1e-6 && l1 > 1e-6) {
      const cos = (dx0 * dx1 + dy0 * dy1) / (l0 * l1);
      if (cos < 0.85) {
        allSmooth = false;
        break;
      }
    }
  }
  if (allSmooth) {
    return { type: 'spline', closed };
  }
  return undefined;
}

function angleInArc(angle: number, startAngle: number, endAngle: number, ccw: boolean, tolRad = 0.05): boolean {
  const norm = (a: number) => {
    let v = a % (Math.PI * 2);
    if (v < 0) v += Math.PI * 2;
    return v;
  };
  const s = norm(startAngle);
  const e = norm(endAngle);
  const t = norm(angle);
  if (ccw) {
    const span = norm(e - s);
    const rel = norm(t - s);
    return rel <= span + tolRad || rel >= Math.PI * 2 - tolRad;
  } else {
    const span = norm(s - e);
    const rel = norm(s - t);
    return rel <= span + tolRad || rel >= Math.PI * 2 - tolRad;
  }
}

function pointCoveredByCurvedPrimitive(p: Vec2, prim: CurvePrimitive, tol = 0.06): boolean {
  if (prim.type === 'circle') {
    return Math.abs(Math.hypot(p[0] - prim.center[0], p[1] - prim.center[1]) - prim.radius) <= Math.max(tol, prim.radius * 0.015);
  }
  if (prim.type === 'arc') {
    const dist = Math.abs(Math.hypot(p[0] - prim.center[0], p[1] - prim.center[1]) - prim.radius);
    if (dist > Math.max(tol, prim.radius * 0.015)) return false;
    const ang = Math.atan2(p[1] - prim.center[1], p[0] - prim.center[0]);
    return angleInArc(ang, prim.startAngle, prim.endAngle, prim.ccw);
  }
  if (prim.type === 'ellipse') {
    const c = Math.cos(-prim.rotation);
    const s = Math.sin(-prim.rotation);
    const dx = p[0] - prim.center[0];
    const dy = p[1] - prim.center[1];
    const lx = dx * c - dy * s;
    const ly = dx * s + dy * c;
    const normR = Math.hypot(lx / prim.rx, ly / prim.ry);
    const err = Math.abs(normR - 1) * prim.ry;
    if (err > Math.max(tol * 1.4, prim.rx * 0.02)) return false;
    if (prim.isFull) return true;
    const ang = Math.atan2(ly / prim.ry, lx / prim.rx);
    return angleInArc(ang, prim.startAngle, prim.endAngle, prim.ccw);
  }
  return false;
}

function isCompatibleChainStep(lenA: number, lenB: number, cos: number, minCornerCos: number): boolean {
  if (cos < minCornerCos) return false;
  // Straight collinear continuation only when bend <= 0.5° (prevents gluing long straight lines onto tangent fillet chords)
  if (cos >= 0.99996) return true;
  const maxLen = Math.max(lenA, lenB);
  const minLen = Math.min(lenA, lenB);
  const ratio = maxLen / Math.max(1e-6, minLen);
  if (maxLen >= 1.8 && ratio > 2.8) return false;
  // Preserve distinct polygonal CAD corners (e.g. 45° chamfers / bevels) while allowing curved tessellation chords
  if (maxLen >= 12.0) return false;
  if (maxLen > 4.5 && (cos < 0.95 || ratio > 1.8)) return false;
  return true;
}

function simplifyCollinearChain(pts: Vec2[], colTol: number): Vec2[] {
  if (pts.length <= 2) return pts;
  const closed = Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) <= 0.04;
  if (!closed) {
    const pStart = pts[0];
    const pEnd = pts[pts.length - 1];
    const dx = pEnd[0] - pStart[0];
    const dy = pEnd[1] - pStart[1];
    const chord = Math.hypot(dx, dy);
    if (chord > 1e-5) {
      let maxPerp = 0;
      let monotonic = true;
      let prevT = 0;
      for (let i = 1; i < pts.length; i++) {
        const px = pts[i][0] - pStart[0];
        const py = pts[i][1] - pStart[1];
        const t = (px * dx + py * dy) / (chord * chord);
        if (t < prevT - 0.01 || t > 1.01) monotonic = false;
        prevT = t;
        const perp = Math.abs(px * dy - py * dx) / chord;
        if (perp > maxPerp) maxPerp = perp;
      }
      if (monotonic && maxPerp <= colTol) {
        return [pStart, pEnd];
      }
    }
  }
  const out: Vec2[] = [pts[0]];
  for (let i = 1; i + 1 < pts.length; i++) {
    const a = out[out.length - 1];
    const b = pts[i];
    const c = pts[i + 1];
    const abx = b[0] - a[0], aby = b[1] - a[1];
    const bcx = c[0] - b[0], bcy = c[1] - b[1];
    const acx = c[0] - a[0], acy = c[1] - a[1];
    const lac = Math.hypot(acx, acy);
    const lab = Math.hypot(abx, aby);
    const lbc = Math.hypot(bcx, bcy);
    if (lab < 1e-5) continue;
    if (lac > 1e-5 && lbc > 1e-5) {
      const cos = (abx * bcx + aby * bcy) / (lab * lbc);
      const perp = Math.abs(abx * acy - aby * acx) / lac;
      if (cos >= 0.9996 && perp <= Math.min(colTol, 0.015)) {
        continue;
      }
    }
    out.push(b);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function stitchOpenChains(chains: Vec2[][], minCornerCos: number, gapTol = 0.03): Vec2[][] {
  const isClosed = (c: Vec2[]) =>
    c.length >= 3 && Math.hypot(c[0][0] - c[c.length - 1][0], c[0][1] - c[c.length - 1][1]) <= 0.03;

  let changed = true;
  let iter = 0;
  const maxIter = chains.length + 2;
  while (changed && iter++ < maxIter) {
    changed = false;
    for (let i = 0; i < chains.length; i++) {
      const a = chains[i];
      if (a.length < 2 || isClosed(a)) continue;

      const tryMatch = (tipA: Vec2, prevA: Vec2, appendA: boolean): boolean => {
        const ax = tipA[0] - prevA[0];
        const ay = tipA[1] - prevA[1];
        const aLen = Math.hypot(ax, ay);
        if (aLen < 1e-6) return false;

        let bestIdx = -1;
        let bestFlip = false;
        let bestDist = gapTol;
        let matchCount = 0;

        for (let j = 0; j < chains.length; j++) {
          if (j === i) continue;
          const b = chains[j];
          if (b.length < 2 || isClosed(b)) continue;

          for (const atStart of [true, false]) {
            const tipB = atStart ? b[0] : b[b.length - 1];
            const dist = Math.hypot(tipB[0] - tipA[0], tipB[1] - tipA[1]);
            if (dist <= gapTol) {
              matchCount++;
              if (dist < bestDist) {
                bestDist = dist;
                bestIdx = j;
                bestFlip = !atStart;
              }
            }
          }
        }
        if (bestIdx < 0 || matchCount > 1) return false;

        const b = bestFlip ? [...chains[bestIdx]].reverse() : chains[bestIdx];
        const bx = b[1][0] - b[0][0];
        const by = b[1][1] - b[0][1];
        const bLen = Math.hypot(bx, by);
        if (bLen < 1e-6) return false;

        const rawCos = (ax * bx + ay * by) / (aLen * bLen);
        if (!isCompatibleChainStep(aLen, bLen, rawCos, minCornerCos)) return false;

        if (appendA) {
          chains[i] = [...a, ...b.slice(1)];
        } else {
          chains[i] = [...[...b].reverse().slice(0, -1), ...a];
        }
        chains.splice(bestIdx, 1);
        return true;
      };

      if (tryMatch(a[a.length - 1], a[a.length - 2], true)) {
        changed = true;
        break;
      }
      if (tryMatch(a[0], a[1], false)) {
        changed = true;
        break;
      }
    }
  }
  return chains;
}

function mergeProvenances(
  provs: Array<CurveProvenance | undefined>,
  kind: CurveData['kind'],
  visibility: CurveData['visibility'],
  arcLengthMm: number,
  state: CurveProvenance['coincidenceState'] = 'unique',
  fallbackId = 'c'
): CurveProvenance {
  const faceSet = new Set<number>();
  const featureSet = new Set<string>();
  let curveId = fallbackId;
  let sourceEdgeId: number | undefined;
  let parametricRange: [number, number] | undefined;
  for (const p of provs) {
    if (!p) continue;
    if (curveId === fallbackId && p.curveId) curveId = p.curveId;
    if (sourceEdgeId === undefined && p.sourceEdgeId !== undefined) sourceEdgeId = p.sourceEdgeId;
    if (!parametricRange && p.parametricRange) parametricRange = p.parametricRange;
    for (const fid of p.sourceFaceIds) faceSet.add(fid);
    if (p.featureId) featureSet.add(p.featureId);
    for (const ft of p.featureIds ?? []) featureSet.add(ft);
  }
  const fids = Array.from(featureSet);
  return {
    curveId,
    ...(sourceEdgeId !== undefined ? { sourceEdgeId } : {}),
    sourceFaceIds: Array.from(faceSet),
    ...(fids.length === 1 ? { featureId: fids[0] } : fids.length > 1 ? { featureIds: fids } : {}),
    semanticCategory: semanticCategoryOf(kind, visibility),
    ...(parametricRange ? { parametricRange } : {}),
    arcLengthMm: Number(arcLengthMm.toFixed(4)),
    coincidenceState: provs.length > 1 ? 'merged' : state,
  };
}

export function polylineLengthMm(pts: Vec2[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  return len;
}

function chainPolylines(segments: CurveData[], minCornerCos = 0.7): CurveData[] {
  const byBucket = new Map<string, Array<{ a: Vec2; b: Vec2; used: boolean; prov?: CurveProvenance }>>();
  for (const c of segments) {
    if (c.points.length !== 2) continue;
    const key = `${c.kind}|${c.visibility}`;
    let list = byBucket.get(key);
    if (!list) {
      list = [];
      byBucket.set(key, list);
    }
    list.push({ a: c.points[0], b: c.points[1], used: false, prov: c.provenance });
  }

  const ptKey = (p: Vec2) => `${Math.round(p[0] * 500)},${Math.round(p[1] * 500)}`;
  const out: CurveData[] = [];

  for (const [bucketKey, segs] of byBucket.entries()) {
    const [kind, visibility] = bucketKey.split('|') as [CurveData['kind'], CurveData['visibility']];
    const adj = new Map<string, number[]>();
    for (let i = 0; i < segs.length; i++) {
      const ka = ptKey(segs[i].a);
      const kb = ptKey(segs[i].b);
      if (ka === kb) continue;
      if (!adj.has(ka)) adj.set(ka, []);
      if (!adj.has(kb)) adj.set(kb, []);
      adj.get(ka)!.push(i);
      adj.get(kb)!.push(i);
    }

    const canChainAt = (vertexKey: string, dPrev: Vec2, dPrevLen: number, segIdx: number, fromA: boolean): boolean => {
      const inc = adj.get(vertexKey);
      if (!inc || inc.length !== 2) return false;
      const seg = segs[segIdx];
      const nextPt = fromA ? seg.b : seg.a;
      const curPt = fromA ? seg.a : seg.b;
      const dx = nextPt[0] - curPt[0];
      const dy = nextPt[1] - curPt[1];
      const len = Math.hypot(dx, dy);
      if (len < 1e-6) return false;
      const cos = (dPrev[0] * dx + dPrev[1] * dy) / len;
      return isCompatibleChainStep(len, dPrevLen, cos, minCornerCos);
    };

    const extendChain = (chain: Vec2[], chainProvs: CurveProvenance[], forward: boolean) => {
      while (chain.length < segs.length + 2) {
        const tip = forward ? chain[chain.length - 1] : chain[0];
        const prev = forward ? chain[chain.length - 2] : chain[1];
        const ddx = tip[0] - prev[0];
        const ddy = tip[1] - prev[1];
        const dlen = Math.hypot(ddx, ddy);
        if (dlen < 1e-6) break;
        const dPrev: Vec2 = [ddx / dlen, ddy / dlen];

        const vk = ptKey(tip);
        const inc = adj.get(vk);
        if (!inc || inc.length !== 2) break;
        let nextIdx = -1;
        for (const cand of inc) {
          if (!segs[cand].used) {
            nextIdx = cand;
            break;
          }
        }
        if (nextIdx < 0) break;
        const candSeg = segs[nextIdx];
        const fromA = ptKey(candSeg.a) === vk;
        if (!canChainAt(vk, dPrev, dlen, nextIdx, fromA)) break;
        candSeg.used = true;
        if (candSeg.prov) chainProvs.push(candSeg.prov);
        const newTip = fromA ? candSeg.b : candSeg.a;
        if (forward) chain.push(newTip);
        else chain.unshift(newTip);
        if (ptKey(chain[0]) === ptKey(chain[chain.length - 1])) break;
      }
    };

    const rawChains: Vec2[][] = [];
    const chainProvByTip = new Map<string, CurveProvenance[]>();
    for (let i = 0; i < segs.length; i++) {
      if (segs[i].used) continue;
      if (ptKey(segs[i].a) === ptKey(segs[i].b)) continue;
      segs[i].used = true;
      const chain: Vec2[] = [segs[i].a, segs[i].b];
      const provs: CurveProvenance[] = segs[i].prov ? [segs[i].prov!] : [];
      extendChain(chain, provs, true);
      if (ptKey(chain[0]) !== ptKey(chain[chain.length - 1])) {
        extendChain(chain, provs, false);
      } else {
        chain[chain.length - 1] = chain[0];
      }
      rawChains.push(chain);
      if (provs.length > 0) {
        chainProvByTip.set(ptKey(chain[0]), provs);
        chainProvByTip.set(ptKey(chain[chain.length - 1]), provs);
      }
    }

    const outlineGapTol = kind === 'OUTLINE' ? 0.08 : 0.03;
    const stitched = stitchOpenChains(rawChains, minCornerCos, outlineGapTol);
    const colTol = kind === 'OUTLINE' ? 0.038 : 0.015;
    for (let ci = 0; ci < stitched.length; ci++) {
      const rawChain = stitched[ci];
      const chain = simplifyCollinearChain(rawChain, colTol);
      if (chain.length >= 4 && Math.hypot(chain[0][0] - chain[chain.length - 1][0], chain[0][1] - chain[chain.length - 1][1]) <= outlineGapTol) {
        chain[chain.length - 1] = chain[0];
      }
      const primitive = classifyPrimitive(chain);
      const matchedProvs =
        chainProvByTip.get(ptKey(rawChain[0])) ??
        chainProvByTip.get(ptKey(rawChain[rawChain.length - 1])) ??
        [];
      const lenMm = polylineLengthMm(chain);
      const provenance = mergeProvenances(
        matchedProvs,
        kind,
        visibility,
        lenMm,
        chain.length > 2 ? 'merged' : 'unique',
        `chain_${kind}_${visibility}_${ci}`
      );
      out.push({ points: chain, kind, visibility, ...(primitive ? { primitive } : {}), provenance });
    }
  }

  return out;
}

const TWO_PI = Math.PI * 2;

function normAngle2Pi(a: number): number {
  let v = a % TWO_PI;
  if (v < 0) v += TWO_PI;
  return v;
}

function toModularIntervals(startAngle: number, endAngle: number, ccw: boolean): Array<[number, number]> {
  const s = normAngle2Pi(startAngle);
  const e = normAngle2Pi(endAngle);
  const mag = ccw ? normAngle2Pi(e - s) : normAngle2Pi(s - e);
  if (mag >= TWO_PI - 0.02 || mag < 1e-4) return [[0, TWO_PI]];
  const a0 = ccw ? s : e;
  const a1 = ccw ? e : s;
  if (a0 < a1) return [[a0, a1]];
  const out: Array<[number, number]> = [];
  if (TWO_PI - a0 > 1e-4) out.push([a0, TWO_PI]);
  if (a1 > 1e-4) out.push([0, a1]);
  return out;
}

function mergeCyclicIntervals(ivs: Array<[number, number]>, gapTol: number): Array<[number, number]> {
  const merged = mergeIntervalList(ivs.map((iv) => [iv[0], iv[1]]), gapTol);
  if (merged.length > 1 && merged[0][0] <= gapTol && merged[merged.length - 1][1] >= TWO_PI - gapTol) {
    // Wrap seam merge (kept split at [0, 2pi] internally unless full)
    if (merged.length === 2 && merged[0][1] + (TWO_PI - merged[1][0]) >= TWO_PI - gapTol) {
      return [[0, TWO_PI]];
    }
  }
  return merged;
}

function rejoinCyclicArcs(ivs: Array<[number, number]>, seamTol = 0.015): Array<{ start: number; end: number; isFull: boolean }> {
  if (ivs.length === 0) return [];
  const merged = mergeIntervalList(ivs, seamTol);
  const totalSpan = merged.reduce((s, [a, b]) => s + (b - a), 0);
  if (totalSpan >= TWO_PI - 0.03) {
    return [{ start: 0, end: TWO_PI, isFull: true }];
  }
  if (merged.length >= 2 && merged[0][0] <= seamTol && merged[merged.length - 1][1] >= TWO_PI - seamTol) {
    const start = merged[merged.length - 1][0];
    const end = merged[0][1];
    const middle = merged.slice(1, -1).map(([a, b]) => ({ start: a, end: b, isFull: false }));
    return [{ start, end, isFull: false }, ...middle];
  }
  return merged.map(([a, b]) => ({ start: a, end: b, isFull: false }));
}

function sampleCircleArcPoints(cx: number, cy: number, r: number, startAngle: number, endAngle: number, isFull: boolean): Vec2[] {
  if (isFull) {
    const n = 64;
    const pts: Vec2[] = [];
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * TWO_PI;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    return pts;
  }
  const sweep = normAngle2Pi(endAngle - startAngle);
  const n = Math.max(8, Math.ceil(sweep / (Math.PI / 24)));
  const pts: Vec2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = startAngle + (i / n) * sweep;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

function sampleEllipseArcPoints(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rot: number,
  startAngle: number,
  endAngle: number,
  isFull: boolean
): Vec2[] {
  const cR = Math.cos(rot);
  const sR = Math.sin(rot);
  const ptAt = (t: number): Vec2 => {
    const lx = rx * Math.cos(t);
    const ly = ry * Math.sin(t);
    return [cx + lx * cR - ly * sR, cy + lx * sR + ly * cR];
  };
  if (isFull) {
    const n = 64;
    const pts: Vec2[] = [];
    for (let i = 0; i <= n; i++) pts.push(ptAt((i / n) * TWO_PI));
    return pts;
  }
  const sweep = normAngle2Pi(endAngle - startAngle);
  const n = Math.max(8, Math.ceil(sweep / (Math.PI / 24)));
  const pts: Vec2[] = [];
  for (let i = 0; i <= n; i++) pts.push(ptAt(startAngle + (i / n) * sweep));
  return pts;
}

/**
 * Splits coincident circles/arcs and ellipses across all 7 ISO tiers in [0, 2pi),
 * merging same-tier overlaps cleanly and subtracting higher-tier arcs from lower-tier ones.
 */
function resolveCurvedPrimitives(curves: CurveData[], tol?: ProjectionTolerances): CurveData[] {
  const circItems: Array<{ curve: CurveData; tier: number; cx: number; cy: number; r: number; ivs: Array<[number, number]> }> = [];
  const ellItems: Array<{ curve: CurveData; tier: number; cx: number; cy: number; rx: number; ry: number; rot: number; ivs: Array<[number, number]> }> = [];
  const otherCurves: CurveData[] = [];

  for (const c of curves) {
    const p = c.primitive;
    const tier = tierOf(c.kind, c.visibility);
    if (p?.type === 'circle') {
      circItems.push({ curve: c, tier, cx: p.center[0], cy: p.center[1], r: p.radius, ivs: [[0, TWO_PI]] });
    } else if (p?.type === 'arc') {
      circItems.push({
        curve: c,
        tier,
        cx: p.center[0],
        cy: p.center[1],
        r: p.radius,
        ivs: toModularIntervals(p.startAngle, p.endAngle, p.ccw),
      });
    } else if (p?.type === 'ellipse') {
      let rot = p.rotation % Math.PI;
      if (rot < 0) rot += Math.PI;
      const shifted = Math.abs(rot - (p.rotation % TWO_PI)) > 1e-3 && Math.abs(Math.abs(rot - p.rotation) - Math.PI) < 0.5;
      const shiftA = shifted ? Math.PI : 0;
      const ivs = p.isFull
        ? ([[0, TWO_PI]] as Array<[number, number]>)
        : toModularIntervals(p.startAngle + shiftA, p.endAngle + shiftA, p.ccw);
      ellItems.push({ curve: c, tier, cx: p.center[0], cy: p.center[1], rx: p.rx, ry: p.ry, rot, ivs });
    } else {
      otherCurves.push(c);
    }
  }

  const emittedCurved: CurveData[] = [];
  // Strictly bounded < 0.3 mm per R024/R045 so close concentric bores/steps stay distinct
  const centerTol = Math.min(0.06, tol ? Math.max(0.025, tol.eps_c * 1.15) : 0.05);
  const baseEpsC = tol ? Math.min(0.05, tol.eps_c) : 0.045;

  // 1. Co-radial circle / arc families
  const usedCirc = new Uint8Array(circItems.length);
  for (let i = 0; i < circItems.length; i++) {
    if (usedCirc[i]) continue;
    usedCirc[i] = 1;
    const base = circItems[i];
    const group = [base];
    const tolR = Math.min(0.12, Math.max(baseEpsC, base.r * 0.008));
    for (let j = i + 1; j < circItems.length; j++) {
      if (usedCirc[j]) continue;
      const cand = circItems[j];
      if (
        Math.hypot(cand.cx - base.cx, cand.cy - base.cy) <= centerTol &&
        Math.abs(cand.r - base.r) <= Math.min(0.12, Math.max(tolR, cand.r * 0.008))
      ) {
        usedCirc[j] = 1;
        group.push(cand);
      }
    }
    const cx = group.reduce((s, g) => s + g.cx, 0) / group.length;
    const cy = group.reduce((s, g) => s + g.cy, 0) / group.length;
    const r = group.reduce((s, g) => s + g.r, 0) / group.length;
    const byTier: Array<Array<[number, number]>> = Array.from({ length: 7 }, () => []);
    for (const g of group) byTier[g.tier].push(...g.ivs);

    const angTol = Math.min(0.05, Math.max(0.008, 0.2 / Math.max(1, r)));
    let blockers: Array<[number, number]> = [];
    for (let tier = 0; tier < 7; tier++) {
      if (byTier[tier].length === 0) continue;
      const mergedTier = mergeCyclicIntervals(byTier[tier], angTol);
      const surviving = subtractIntervals(mergedTier, blockers, angTol);
      const arcs = rejoinCyclicArcs(surviving, angTol);
      for (const arc of arcs) {
        const arcLen = r * (arc.isFull ? TWO_PI : normAngle2Pi(arc.end - arc.start));
        const minArcLen = TIER_SPEC[tier].visibility === 'HIDDEN' ? Math.max(0.05, tol?.eps_c ?? 0.03) : 0.02;
        if (arcLen <= minArcLen) continue;
        const unmodifiedSingle =
          group.length === 1 &&
          blockers.length === 0 &&
          arcs.length === 1 &&
          arc.isFull === (group[0].curve.primitive?.type === 'circle') &&
          group[0].curve.points.length >= 24;
        const pts = unmodifiedSingle
          ? group[0].curve.points
          : sampleCircleArcPoints(cx, cy, r, arc.start, arc.end, arc.isFull);
        const provenance = mergeProvenances(
          group.map((g) => g.curve.provenance),
          TIER_SPEC[tier].kind,
          TIER_SPEC[tier].visibility,
          arcLen,
          group.length > 1 || blockers.length > 0 ? 'merged' : 'unique',
          `circ_${tier}_${i}`
        );
        emittedCurved.push({
          points: pts,
          kind: TIER_SPEC[tier].kind,
          visibility: TIER_SPEC[tier].visibility,
          primitive: arc.isFull
            ? { type: 'circle', center: [cx, cy], radius: r }
            : { type: 'arc', center: [cx, cy], radius: r, startAngle: arc.start, endAngle: arc.end, ccw: true },
          provenance,
        });
      }
      blockers = mergeCyclicIntervals([...blockers, ...mergedTier], angTol);
    }
  }

  // 2. Co-parametric ellipse families
  const usedEll = new Uint8Array(ellItems.length);
  for (let i = 0; i < ellItems.length; i++) {
    if (usedEll[i]) continue;
    usedEll[i] = 1;
    const base = ellItems[i];
    const group = [base];
    for (let j = i + 1; j < ellItems.length; j++) {
      if (usedEll[j]) continue;
      const cand = ellItems[j];
      const rotDiff = Math.min(Math.abs(cand.rot - base.rot), Math.PI - Math.abs(cand.rot - base.rot));
      if (
        Math.hypot(cand.cx - base.cx, cand.cy - base.cy) <= Math.max(centerTol, 0.06) &&
        Math.abs(cand.rx - base.rx) <= Math.min(0.14, Math.max(baseEpsC, base.rx * 0.012)) &&
        Math.abs(cand.ry - base.ry) <= Math.min(0.14, Math.max(baseEpsC, base.ry * 0.012)) &&
        rotDiff <= (tol?.eps_theta ?? 0.04)
      ) {
        usedEll[j] = 1;
        group.push(cand);
      }
    }
    const cx = group.reduce((s, g) => s + g.cx, 0) / group.length;
    const cy = group.reduce((s, g) => s + g.cy, 0) / group.length;
    const rx = group.reduce((s, g) => s + g.rx, 0) / group.length;
    const ry = group.reduce((s, g) => s + g.ry, 0) / group.length;
    const rot = base.rot;
    const byTier: Array<Array<[number, number]>> = Array.from({ length: 7 }, () => []);
    for (const g of group) byTier[g.tier].push(...g.ivs);

    const angTol = Math.min(0.05, Math.max(0.01, 0.25 / Math.max(1, rx)));
    let blockers: Array<[number, number]> = [];
    for (let tier = 0; tier < 7; tier++) {
      if (byTier[tier].length === 0) continue;
      const mergedTier = mergeCyclicIntervals(byTier[tier], angTol);
      const surviving = subtractIntervals(mergedTier, blockers, angTol);
      const arcs = rejoinCyclicArcs(surviving, angTol);
      for (const arc of arcs) {
        const approxLen = Math.max(rx, ry) * (arc.isFull ? TWO_PI : normAngle2Pi(arc.end - arc.start));
        const minEllLen = Math.max(0.05, tol?.eps_c ?? 0.03);
        if (approxLen <= minEllLen) continue;
        const unmodifiedSingle =
          group.length === 1 &&
          blockers.length === 0 &&
          arcs.length === 1 &&
          group[0].curve.points.length >= 24;
        const pts = unmodifiedSingle
          ? group[0].curve.points
          : sampleEllipseArcPoints(cx, cy, rx, ry, rot, arc.start, arc.end, arc.isFull);
        const provenance = mergeProvenances(
          group.map((g) => g.curve.provenance),
          TIER_SPEC[tier].kind,
          TIER_SPEC[tier].visibility,
          approxLen,
          group.length > 1 || blockers.length > 0 ? 'merged' : 'unique',
          `ell_${tier}_${i}`
        );
        emittedCurved.push({
          points: pts,
          kind: TIER_SPEC[tier].kind,
          visibility: TIER_SPEC[tier].visibility,
          primitive: {
            type: 'ellipse',
            center: [cx, cy],
            rx,
            ry,
            rotation: rot,
            startAngle: arc.isFull ? 0 : arc.start,
            endAngle: arc.isFull ? TWO_PI : arc.end,
            ccw: true,
            isFull: arc.isFull,
          },
          provenance,
        });
      }
      blockers = mergeCyclicIntervals([...blockers, ...mergedTier], angTol);
    }
  }

  return [...emittedCurved, ...otherCurves];
}

function deduplicateCollinearSegments(inputCurves: CurveData[], tol?: ProjectionTolerances): CurveData[] {
  const segs: SegItem[] = [];
  const passthroughCurves: CurveData[] = [];

  const pushSeg = (
    p0: Vec2,
    p1: Vec2,
    kind: CurveData['kind'],
    visibility: CurveData['visibility'],
    provenance?: CurveProvenance
  ) => {
    let dx = p1[0] - p0[0];
    let dy = p1[1] - p0[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) return;
    dx /= len;
    dy /= len;
    if (dx < -1e-7 || (Math.abs(dx) <= 1e-7 && dy < 0)) {
      dx = -dx;
      dy = -dy;
    }
    const theta = Math.atan2(dy, dx);
    const normalDist = -dy * p0[0] + dx * p0[1];
    const tA = dx * p0[0] + dy * p0[1];
    const tB = dx * p1[0] + dy * p1[1];
    segs.push({
      p0,
      p1,
      dir: [dx, dy],
      theta,
      normalDist,
      mid: [(p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5],
      t0: Math.min(tA, tB),
      t1: Math.max(tA, tB),
      kind,
      visibility,
      tier: tierOf(kind, visibility),
      provenance,
    });
  };

  for (const c of inputCurves) {
    if (c.primitive && (c.primitive.type === 'circle' || c.primitive.type === 'arc' || c.primitive.type === 'ellipse')) {
      passthroughCurves.push(c);
      continue;
    }
    for (let i = 0; i + 1 < c.points.length; i++) {
      pushSeg(c.points[i], c.points[i + 1], c.kind, c.visibility, c.provenance);
    }
  }

  if (segs.length === 0) return passthroughCurves;

  const angleDotMin = Math.cos(Math.max(tol?.eps_theta ?? 0.035, 0.05));
  // Strict curve coincidence distance tolerance << 0.3 mm (R024, T15)
  const distTol = Math.min(0.045, tol?.eps_c ?? 0.03);

  const NUM_BINS = 64;
  const binOfTheta = (th: number) => {
    let u = (th + Math.PI * 0.5) / Math.PI;
    if (u < 0) u += 1;
    if (u >= 1) u -= 1;
    return Math.min(NUM_BINS - 1, Math.max(0, Math.floor(u * NUM_BINS)));
  };

  const pool = [...segs].sort((a, b) => (b.t1 - b.t0) - (a.t1 - a.t0));
  const poolBins = new Int32Array(pool.length);
  const binLists: number[][] = Array.from({ length: NUM_BINS }, () => []);
  for (let i = 0; i < pool.length; i++) {
    const b = binOfTheta(pool[i].theta);
    poolBins[i] = b;
    binLists[b].push(i);
  }

  const used = new Uint8Array(pool.length);
  const resolvedFlat: CurveData[] = [];

  for (let i = 0; i < pool.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const seed = pool[i];
    const d = seed.dir;
    const nx = -d[1];
    const ny = d[0];
    const lineNd = nx * seed.p0[0] + ny * seed.p0[1];
    const seedT0 = d[0] * seed.p0[0] + d[1] * seed.p0[1];
    const seedT1 = d[0] * seed.p1[0] + d[1] * seed.p1[1];
    const sMin = Math.min(seedT0, seedT1);
    const sMax = Math.max(seedT0, seedT1);
    const seedLen = sMax - sMin;
    const group: SegItem[] = [seed];

    const sb = poolBins[i];
    for (const db of [-1, 0, 1]) {
      const nb = (sb + db + NUM_BINS) % NUM_BINS;
      const list = binLists[nb];
      for (let k = 0; k < list.length; k++) {
        const j = list[k];
        if (j <= i || used[j]) continue;
        const cand = pool[j];
        const dot = Math.abs(d[0] * cand.dir[0] + d[1] * cand.dir[1]);
        if (dot < angleDotMin) continue;
        const err0 = Math.abs(nx * cand.p0[0] + ny * cand.p0[1] - lineNd);
        const err1 = Math.abs(nx * cand.p1[0] + ny * cand.p1[1] - lineNd);
        if (err0 > distTol || err1 > distTol) continue;
        if (dot < 0.99999) {
          const ctA = d[0] * cand.p0[0] + d[1] * cand.p0[1];
          const ctB = d[0] * cand.p1[0] + d[1] * cand.p1[1];
          const cMin = Math.min(ctA, ctB);
          const cMax = Math.max(ctA, ctB);
          const cLen = cMax - cMin;
          const ov = Math.min(sMax, cMax) - Math.max(sMin, cMin);
          if (ov < Math.min(0.15, cLen * 0.5)) continue;
          if (dot < 0.9999 && (cLen > 3.5 || seedLen < 2.0 * cLen)) continue;
        }
        used[j] = 1;
        group.push(cand);
      }
    }

    const gnd = lineNd;
    const ptAt = (t: number): Vec2 => [d[0] * t + nx * gnd, d[1] * t + ny * gnd];
    const byTier: Array<Array<[number, number]>> = Array.from({ length: 7 }, () => []);
    const provByTier: Array<Array<CurveProvenance | undefined>> = Array.from({ length: 7 }, () => []);
    for (const item of group) {
      const tA = d[0] * item.p0[0] + d[1] * item.p0[1];
      const tB = d[0] * item.p1[0] + d[1] * item.p1[1];
      byTier[item.tier].push([Math.min(tA, tB), Math.max(tA, tB)]);
      if (item.provenance) provByTier[item.tier].push(item.provenance);
    }

    let blockers: Array<[number, number]> = [];
    for (let tier = 0; tier < 7; tier++) {
      if (byTier[tier].length === 0) continue;
      const mergedTier = mergeIntervalList(byTier[tier], 0.05);
      const surviving = subtractIntervals(mergedTier, blockers, 0.02);
      const minLen = TIER_SPEC[tier].visibility === 'HIDDEN' ? Math.min(0.08, (tol?.eps_c ?? 0.03) * 2) : 0.02;
      for (const [a, b] of surviving) {
        if (b - a > minLen) {
          const provenance = mergeProvenances(
            provByTier[tier],
            TIER_SPEC[tier].kind,
            TIER_SPEC[tier].visibility,
            b - a,
            group.length > 1 || blockers.length > 0 ? 'merged' : 'unique',
            `seg_${tier}_${i}`
          );
          resolvedFlat.push({
            points: [ptAt(a), ptAt(b)],
            kind: TIER_SPEC[tier].kind,
            visibility: TIER_SPEC[tier].visibility,
            provenance,
          });
        }
      }
      blockers = mergeIntervalList([...blockers, ...mergedTier], 0.05);
    }
  }

  return [...passthroughCurves, ...resolvedFlat];
}

/**
 * Kind-agnostic sweep-and-merge collinear deduplication + curved-primitive suppression
 * with strict 7-tier ISO priority dominance:
 * CUT (VIS) > SHARP (VIS) > OUTLINE (VIS) > TANGENT_FILLET (VIS) > SHARP (HID) > OUTLINE (HID) > TANGENT_FILLET (HID)
 */
export function resolveCurves(inputCurves: CurveData[], tol?: ProjectionTolerances): CurveData[] {
  if (inputCurves.length === 0) return [];

  const primTol = tol ? Math.min(0.08, Math.max(0.035, tol.eps_a)) : 0.06;
  const flatOrPoly = deduplicateCollinearSegments(inputCurves, tol);
  const preResolvedCurved = flatOrPoly.filter(
    (c) => c.primitive && (c.primitive.type === 'circle' || c.primitive.type === 'arc' || c.primitive.type === 'ellipse')
  );
  const flatSegs = flatOrPoly.filter(
    (c) => !c.primitive || (c.primitive.type !== 'circle' && c.primitive.type !== 'arc' && c.primitive.type !== 'ellipse')
  );

  const chained = [...preResolvedCurved, ...chainPolylines(flatSegs, 0.7)];
  const mergedCurved = resolveCurvedPrimitives(chained, tol);

  const curvedDominators = mergedCurved
    .filter((c) => c.primitive && (c.primitive.type === 'circle' || c.primitive.type === 'arc' || c.primitive.type === 'ellipse'))
    .map((c) => ({ curve: c, tier: tierOf(c.kind, c.visibility), prim: c.primitive! }))
    .sort((a, b) => a.tier - b.tier);

  if (curvedDominators.length === 0) {
    return mergedCurved;
  }

  const survivingNonCurved: CurveData[] = [];
  const emittedCurved: CurveData[] = [];
  const orphanSegsToRechain: CurveData[] = [];
  let rechainNeeded = false;

  for (const c of mergedCurved) {
    const prim = c.primitive;
    if (prim && (prim.type === 'circle' || prim.type === 'arc' || prim.type === 'ellipse')) {
      emittedCurved.push(c);
      continue;
    }

    const cTier = tierOf(c.kind, c.visibility);
    let fullyCovered = false;
    for (const dom of curvedDominators) {
      if (dom.tier > cTier) continue;
      let allOnDom = true;
      for (let i = 0; i < c.points.length; i++) {
        if (!pointCoveredByCurvedPrimitive(c.points[i], dom.prim, primTol)) {
          allOnDom = false;
          break;
        }
        if (i + 1 < c.points.length) {
          const mid: Vec2 = [
            (c.points[i][0] + c.points[i + 1][0]) * 0.5,
            (c.points[i][1] + c.points[i + 1][1]) * 0.5,
          ];
          if (!pointCoveredByCurvedPrimitive(mid, dom.prim, primTol)) {
            allOnDom = false;
            break;
          }
        }
      }
      if (allOnDom) {
        fullyCovered = true;
        break;
      }
    }
    if (fullyCovered) continue;

    if (c.points.length >= 2) {
      let anySubSuppressed = false;
      const keptSegs: CurveData[] = [];
      for (let i = 0; i + 1 < c.points.length; i++) {
        const pA = c.points[i];
        const pB = c.points[i + 1];
        const mid: Vec2 = [(pA[0] + pB[0]) * 0.5, (pA[1] + pB[1]) * 0.5];
        let segCovered = false;
        for (const dom of curvedDominators) {
          if (dom.tier > cTier) continue;
          if (
            pointCoveredByCurvedPrimitive(pA, dom.prim, primTol) &&
            pointCoveredByCurvedPrimitive(mid, dom.prim, primTol) &&
            pointCoveredByCurvedPrimitive(pB, dom.prim, primTol)
          ) {
            segCovered = true;
            break;
          }
        }
        if (segCovered) {
          anySubSuppressed = true;
        } else {
          keptSegs.push({
            points: [pA, pB],
            kind: c.kind,
            visibility: c.visibility,
            ...(c.provenance ? { provenance: { ...c.provenance, coincidenceState: 'split_resolved' } } : {}),
          });
        }
      }
      if (anySubSuppressed) {
        rechainNeeded = true;
        orphanSegsToRechain.push(...keptSegs);
        continue;
      }
    }

    survivingNonCurved.push(c);
  }

  if (rechainNeeded && orphanSegsToRechain.length > 0) {
    const rechained = resolveCurvedPrimitives(
      chainPolylines(deduplicateCollinearSegments(orphanSegsToRechain, tol), 0.7),
      tol
    );
    survivingNonCurved.push(...rechained);
  }

  return [...emittedCurved, ...survivingNonCurved];
}

const AXIS_DRAFT_KINDS = new Set<DraftEntityData['kind']>(['CENTERLINE', 'CENTERMARK', 'SYMMETRY_AXIS']);

function dedupeCollinearDraftLines(entities: DraftEntityData[]): DraftEntityData[] {
  const passthrough: DraftEntityData[] = [];
  const items: Array<{
    entity: DraftEntityData;
    ux: number;
    uy: number;
    nx: number;
    ny: number;
    nd: number;
    tMin: number;
    tMax: number;
    used: boolean;
  }> = [];

  for (const e of entities) {
    if (!AXIS_DRAFT_KINDS.has(e.kind) || e.points.length !== 2) {
      passthrough.push(e);
      continue;
    }
    const [p0, p1] = e.points;
    let dx = p1[0] - p0[0];
    let dy = p1[1] - p0[1];
    const len = Math.hypot(dx, dy);
    if (len < 0.2) continue;
    dx /= len;
    dy /= len;
    if (dx < -1e-7 || (Math.abs(dx) <= 1e-7 && dy < 0)) {
      dx = -dx;
      dy = -dy;
    }
    const nx = -dy;
    const ny = dx;
    const nd = nx * p0[0] + ny * p0[1];
    const t0 = dx * p0[0] + dy * p0[1];
    const t1 = dx * p1[0] + dy * p1[1];
    items.push({
      entity: e,
      ux: dx,
      uy: dy,
      nx,
      ny,
      nd,
      tMin: Math.min(t0, t1),
      tMax: Math.max(t0, t1),
      used: false,
    });
  }

  const kindRank = (k: DraftEntityData['kind']): number =>
    k === 'CENTERLINE' ? 0 : k === 'SYMMETRY_AXIS' ? 1 : 2;

  const mergedLines: DraftEntityData[] = [];
  for (let i = 0; i < items.length; i++) {
    if (items[i].used) continue;
    items[i].used = true;
    const base = items[i];
    const cluster = [base];
    const intervals: Array<[number, number]> = [[base.tMin, base.tMax]];

    for (let j = i + 1; j < items.length; j++) {
      if (items[j].used) continue;
      const cand = items[j];
      const dot = Math.abs(base.ux * cand.ux + base.uy * cand.uy);
      if (dot < 0.99998) continue;
      const [c0, c1] = cand.entity.points;
      const d0 = Math.abs(base.nx * c0[0] + base.ny * c0[1] - base.nd);
      const d1 = Math.abs(base.nx * c1[0] + base.ny * c1[1] - base.nd);
      const ct0 = base.ux * c0[0] + base.uy * c0[1];
      const ct1 = base.ux * c1[0] + base.uy * c1[1];
      const cMin = Math.min(ct0, ct1);
      const cMax = Math.max(ct0, ct1);
      const axialGap = Math.max(cMin - base.tMax, base.tMin - cMax);
      // M20: Merge only truly collinear segments within strict eps_p (<= 0.08mm)
      if (d0 <= 0.08 && d1 <= 0.08 && axialGap <= 1.2) {
        items[j].used = true;
        cluster.push(cand);
        intervals.push([cMin, cMax]);
      }
    }

    let rep = cluster[0].entity;
    for (const c of cluster) {
      if (kindRank(c.entity.kind) < kindRank(rep.kind)) rep = c.entity;
    }
    const gapBridge = Math.abs(base.nd) <= 0.5 && rep.kind === 'CENTERLINE' ? 24.0 : 0.8;
    const merged = mergeIntervalList(intervals, gapBridge);
    const sources = Array.from(new Set(cluster.flatMap((c) => c.entity.sources)));
    for (const [u, v] of merged) {
      if (v - u < 0.2) continue;
      mergedLines.push({
        kind: rep.kind,
        points: [
          [base.ux * u + base.nx * base.nd, base.uy * u + base.ny * base.nd],
          [base.ux * v + base.nx * base.nd, base.uy * v + base.ny * base.nd],
        ],
        sources,
      });
    }
  }

  return [...passthrough, ...mergedLines];
}

function clipDraftSegmentsAgainstVisible(
  draft: DraftEntityData[],
  visibleCurves: CurveData[]
): DraftEntityData[] {
  const visSegs: Array<{
    p0: Vec2;
    p1: Vec2;
    dir: Vec2;
    nx: number;
    ny: number;
    nd: number;
  }> = [];

  for (const c of visibleCurves) {
    if (c.visibility !== 'VISIBLE') continue;
    for (let i = 0; i + 1 < c.points.length; i++) {
      const p0 = c.points[i];
      const p1 = c.points[i + 1];
      const dx = p1[0] - p0[0];
      const dy = p1[1] - p0[1];
      const len = Math.hypot(dx, dy);
      if (len < 0.05) continue;
      const ux = dx / len;
      const uy = dy / len;
      const nx = -uy;
      const ny = ux;
      visSegs.push({ p0, p1, dir: [ux, uy], nx, ny, nd: nx * p0[0] + ny * p0[1] });
    }
  }

  const out: DraftEntityData[] = [];
  const angleTol = 0.004;
  const distTol = 0.05;

  for (const d of draft) {
    if (d.kind === 'PITCH_CIRCLE' || d.kind === 'HATCH' || d.points.length !== 2) {
      out.push(d);
      continue;
    }
    const [a, b] = d.points;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len < 0.2) continue;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const nd = nx * a[0] + ny * a[1];
    const tA = ux * a[0] + uy * a[1];
    const tB = ux * b[0] + uy * b[1];
    const sMin = Math.min(tA, tB);
    const sMax = Math.max(tA, tB);

    const blockers: Array<[number, number]> = [];
    for (const vs of visSegs) {
      const dotDir = Math.abs(ux * vs.dir[0] + uy * vs.dir[1]);
      if (dotDir < 1 - angleTol) continue;
      const d0 = Math.abs(nx * vs.p0[0] + ny * vs.p0[1] - nd);
      const d1 = Math.abs(nx * vs.p1[0] + ny * vs.p1[1] - nd);
      if (d0 <= distTol && d1 <= distTol) {
        const vt0 = ux * vs.p0[0] + uy * vs.p0[1];
        const vt1 = ux * vs.p1[0] + uy * vs.p1[1];
        blockers.push([Math.min(vt0, vt1), Math.max(vt0, vt1)]);
      }
    }

    if (blockers.length === 0) {
      out.push(d);
      continue;
    }

    const mergedBlockers = mergeIntervalList(blockers, 0.05);
    const surviving = subtractIntervals([[sMin, sMax]], mergedBlockers, 0.05);
    for (const [u, v] of surviving) {
      if (v - u > 0.15) {
        out.push({
          ...d,
          points: [
            [ux * u + nx * nd, uy * u + ny * nd],
            [ux * v + nx * nd, uy * v + ny * nd],
          ],
        });
      }
    }
  }

  return out;
}

function detectBilateralSymmetryAxes(
  curves: CurveData[],
  existingCenterlines: DraftEntityData[]
): DraftEntityData[] {
  if (curves.length < 2) return [];

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const samples: Array<{ p: Vec2; vis: CurveData['visibility'] }> = [];
  const segs: Array<{ a: Vec2; b: Vec2; vis: CurveData['visibility'] }> = [];

  for (const c of curves) {
    for (let i = 0; i < c.points.length; i++) {
      const p = c.points[i];
      if (p[0] < minX) minX = p[0];
      if (p[1] < minY) minY = p[1];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] > maxY) maxY = p[1];
      if (i + 1 < c.points.length) {
        const q = c.points[i + 1];
        const mid: Vec2 = [(p[0] + q[0]) * 0.5, (p[1] + q[1]) * 0.5];
        samples.push({ p, vis: c.visibility }, { p: mid, vis: c.visibility });
        segs.push({ a: p, b: q, vis: c.visibility });
      } else {
        samples.push({ p, vis: c.visibility });
      }
    }
  }

  const w = maxX - minX;
  const h = maxY - minY;
  if (w < 2 || h < 2 || samples.length === 0) return [];

  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const tol2 = 0.08 * 0.08;

  const distPtToSeg2 = (px: number, py: number, ax: number, ay: number, bx: number, by: number): number => {
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    if (l2 <= 1e-12) return (px - ax) * (px - ax) + (py - ay) * (py - ay);
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
    const qx = ax + t * dx;
    const qy = ay + t * dy;
    return (px - qx) * (px - qx) + (py - qy) * (py - qy);
  };

  const checkSymmetry = (mirrorX: boolean): boolean => {
    for (const s of samples) {
      const mx = mirrorX ? 2 * cx - s.p[0] : s.p[0];
      const my = mirrorX ? s.p[1] : 2 * cy - s.p[1];
      let matched = false;
      for (const seg of segs) {
        if (seg.vis !== s.vis) continue;
        if (distPtToSeg2(mx, my, seg.a[0], seg.a[1], seg.b[0], seg.b[1]) <= tol2) {
          matched = true;
          break;
        }
      }
      if (!matched) return false;
    }
    return true;
  };

  const hasExistingLine = (a: Vec2, b: Vec2): boolean => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return false;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const nd = nx * a[0] + ny * a[1];
    for (const cl of existingCenterlines) {
      if (cl.points.length !== 2) continue;
      const [c0, c1] = cl.points;
      const cdx = c1[0] - c0[0];
      const cdy = c1[1] - c0[1];
      const clen = Math.hypot(cdx, cdy);
      if (clen < len * 0.5) continue;
      if (Math.abs((ux * cdx + uy * cdy) / clen) < 0.999) continue;
      const d0 = Math.abs(nx * c0[0] + ny * c0[1] - nd);
      const d1 = Math.abs(nx * c1[0] + ny * c1[1] - nd);
      if (d0 <= 0.12 && d1 <= 0.12) return true;
    }
    return false;
  };

  const axes: DraftEntityData[] = [];
  if (checkSymmetry(true)) {
    const ext = Math.min(3.5, Math.max(1.5, h * 0.08));
    const p0: Vec2 = [cx, minY - ext];
    const p1: Vec2 = [cx, maxY + ext];
    if (!hasExistingLine(p0, p1)) {
      axes.push({ kind: 'SYMMETRY_AXIS', points: [p0, p1], sources: ['symmetry:vertical'] });
    }
  }
  if (checkSymmetry(false)) {
    const ext = Math.min(3.5, Math.max(1.5, w * 0.08));
    const p0: Vec2 = [minX - ext, cy];
    const p1: Vec2 = [maxX + ext, cy];
    if (!hasExistingLine(p0, p1)) {
      axes.push({ kind: 'SYMMETRY_AXIS', points: [p0, p1], sources: ['symmetry:horizontal'] });
    }
  }

  return axes;
}

export function deriveDraftingEntities(
  curves: CurveData[],
  cylinders: CylinderFeature[],
  vf: ViewFrame,
  cones: ConeFeature[] = [],
  tol?: ProjectionTolerances
): DraftEntityData[] {
  return buildAdaptiveDrafting({ curves, cylinders, cones, vf, tol }).drafting;
}

export function projectMeshView(
  topo: MeshTopology,
  vf: ViewFrame,
  name: string,
  options: {
    withDrafting?: boolean;
    quality?: 'exact' | 'preview';
    skipResolve?: boolean;
    relevance?: RelevanceMode;
    blockerTris?: Array<[Vec3, Vec3, Vec3]>;
  } = {}
): WireView {
  const candidates = extractCandidateEdges(topo, vf);
  const occlusionTris: Tri3[] =
    options.blockerTris && options.blockerTris.length > 0
      ? [
          ...topo.tris,
          ...options.blockerTris.map((pts, idx): Tri3 => ({
            id: -1000 - idx,
            a: pts[0],
            b: pts[1],
            c: pts[2],
            ka: '',
            kb: '',
            kc: '',
            normal: mul3(vf.view_direction, -1),
            faceId: -1,
            bodyId: -1,
            smoothGroup: -999,
            isPlanar: true,
          })),
        ]
      : topo.tris;
  const { pTris, gatherCandidateTriangles } = buildSpatialGrid(occlusionTris, vf);
  const rawSegments: CurveData[] = [];
  let rawCounter = 0;

  const makeProv = (
    edge: CandidateEdge,
    vis: CurveData['visibility'],
    tStart: number,
    tEnd: number,
    pA: Vec2,
    pB: Vec2
  ): CurveProvenance => ({
    curveId: `raw_${name}_${rawCounter++}`,
    ...(edge.edgeId >= 0 ? { sourceEdgeId: edge.edgeId } : {}),
    sourceFaceIds: edge.faceIds,
    semanticCategory: semanticCategoryOf(edge.kind, vis),
    parametricRange: [Number(tStart.toFixed(4)), Number(tEnd.toFixed(4))],
    arcLengthMm: Number(Math.hypot(pB[0] - pA[0], pB[1] - pA[1]).toFixed(4)),
    coincidenceState: 'unique',
  });

  for (const edge of candidates) {
    const [x0, y0, z0] = projPt3(edge.p0, vf);
    const [x1, y1, z1] = projPt3(edge.p1, vf);
    const len2d = Math.hypot(x1 - x0, y1 - y0);
    if (len2d <= 1e-5) continue;

    const candTris = gatherCandidateTriangles(x0, y0, x1, y1);
    const zTol = edge.isIsophote ? Math.max(0.045, topo.tol.eps_v * 1.6) : topo.tol.eps_v;
    const occIntervals = clipEdgeAnalytical(
      x0, y0, z0,
      x1, y1, z1,
      edge.t0.id,
      edge.t1 ? edge.t1.id : -1,
      pTris,
      candTris,
      zTol,
      edge.isIsophote ? edge.t0.smoothGroup : -1
    );

    // Bridge only sub-tolerance numerical chatter islands strictly bounded by topo.tol.eps_v
    const islandBridgeMm = Math.min(0.08, topo.tol.eps_v * 2);
    const bridged: Array<[number, number]> = [];
    for (const iv of occIntervals) {
      if (bridged.length > 0 && (iv[0] - bridged[bridged.length - 1][1]) * len2d <= islandBridgeMm) {
        bridged[bridged.length - 1][1] = Math.max(bridged[bridged.length - 1][1], iv[1]);
      } else {
        bridged.push([iv[0], iv[1]]);
      }
    }

    const ptAt = (t: number): Vec2 => [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
    const minEmitMm = edge.isIsophote ? 0.08 : 0.04;

    let cursor = 0;
    for (const [u, v] of bridged) {
      if (u - cursor > 1e-4 && (u - cursor) * len2d > minEmitMm) {
        const pA = ptAt(cursor);
        const pB = ptAt(u);
        rawSegments.push({
          points: [pA, pB],
          kind: edge.kind,
          visibility: 'VISIBLE',
          provenance: makeProv(edge, 'VISIBLE', cursor, u, pA, pB),
        });
      }
      if (v - u > 1e-4 && (v - u) * len2d > minEmitMm) {
        const pA = ptAt(u);
        const pB = ptAt(v);
        rawSegments.push({
          points: [pA, pB],
          kind: edge.kind,
          visibility: 'HIDDEN',
          provenance: makeProv(edge, 'HIDDEN', u, v, pA, pB),
        });
      }
      cursor = Math.max(cursor, v);
    }
    if (1 - cursor > 1e-4 && (1 - cursor) * len2d > minEmitMm) {
      const pA = ptAt(cursor);
      const pB = ptAt(1);
      rawSegments.push({
        points: [pA, pB],
        kind: edge.kind,
        visibility: 'VISIBLE',
        provenance: makeProv(edge, 'VISIBLE', cursor, 1, pA, pB),
      });
    }
  }

  const resolvedCurves = options.skipResolve ? rawSegments : resolveCurves(rawSegments, topo.tol);
  const v3Filtered = resolvedCurves.filter((c) => {
    const hasNoProv =
      c.provenance?.sourceEdgeId === undefined && (c.provenance?.sourceFaceIds?.length ?? 0) === 0;
    if (!hasNoProv || c.points.length < 4) return true;
    const primType: GeometryPrimitiveType =
      c.primitive?.type === 'circle'
        ? 'CIRCLE'
        : c.primitive?.type === 'arc'
          ? 'ARC'
          : c.primitive?.type === 'ellipse'
            ? 'ELLIPSE'
            : 'POLYLINE';
    const cls = classifyProjectionCurve({
      visibility: c.visibility === 'HIDDEN' ? 'HIDDEN' : 'VISIBLE',
      geometryType: primType,
      isTangent: c.kind === 'TANGENT_FILLET',
      hasApparentSelfCrossing: hasSelfIntersection2D(c.points.map(([x, y]) => ({ x, y }))),
    });
    return cls.accepted;
  });
  const relevanceMode = options.relevance ?? (options.skipResolve ? 'raw' : 'intelligent');
  const interpreted = interpretViewCurves(v3Filtered, {
    cylinders: topo.cylinders,
    cones: topo.cones,
    viewFrame: vf,
    mode: relevanceMode,
    tol: topo.tol,
    viewName: name,
    reclassify: classifyPrimitive,
  });
  const rawCurves = interpreted.curves;
  const vgRes = options.skipResolve
    ? { curves: rawCurves }
    : buildAndResolveVisibilityGraph(rawCurves, {
        features: topo.brep.features,
        collinearTolMm: Math.max(0.08, topo.tol.eps_p * 1.5),
      });
  const coinRes = options.skipResolve
    ? { curves: vgRes.curves }
    : resolveCoincidentCurvesV2(vgRes.curves, {
        features: topo.brep.features,
        hausdorffTolMm: Math.max(0.08, topo.tol.eps_p * 1.5),
      });
  let curves: CurveData[] = enrichCurvesWithSemantics(coinRes.curves, topo.brep.features);
  const contourDiagnostics = validateProjectedFootprintAndOpenings(curves, topo.tol, name);

  let drafting: DraftEntityData[] = [];
  let draftDiagnostics: RuleDiagnosticRecord[] = [];
  if (options.withDrafting) {
    const builtDraft = buildAdaptiveDrafting({
      curves,
      cylinders: topo.cylinders,
      cones: topo.cones,
      vf,
      tol: topo.tol,
      axialGroups: topo.brep.axialGroups,
      features: topo.brep.features,
      viewName: name,
      viewRegime: interpreted.stats.view_regime,
    });
    const isoEval = defaultIsoRuleEngine.evaluate({
      viewName: name,
      vf,
      curves,
      drafting: builtDraft.drafting,
      cylinders: topo.cylinders,
      cones: topo.cones,
      axisOvershootMm: topo.tol.axis_overshoot_model_mm,
    });
    curves = isoEval.curves;
    drafting = isoEval.drafting;
    draftDiagnostics = [...builtDraft.diagnostics, ...isoEval.diagnostics];
  }

  const visibleCount = curves.filter((c) => c.visibility === 'VISIBLE').length;
  const hiddenCount = curves.filter((c) => c.visibility === 'HIDDEN').length;
  const curveProvenance: CurveProvenance[] = curves.map((c, idx) =>
    c.provenance ?? {
      curveId: `c_${name}_${idx}`,
      sourceFaceIds: [],
      semanticCategory: semanticCategoryOf(c.kind, c.visibility),
      arcLengthMm: Number(polylineLengthMm(c.points).toFixed(4)),
      coincidenceState: 'unique',
    }
  );

  const diagSample: RuleDiagnosticRecord[] = [
    ...topo.brep.diagnostics,
    ...contourDiagnostics,
    ...draftDiagnostics,
    {
      ruleId: 'R042',
      view: name,
      targetId: `${curves.length}_curves`,
      operation: 'provenance_and_relevance',
      residualOrTolerance: `retained=${curves.length}/${resolvedCurves.length}, eps_c=${topo.tol.eps_c}mm`,
      outcome: 'OK',
      reason: `Regime ${interpreted.stats.view_regime}, tangent_fillet_omitted=${interpreted.stats.omitted_tangent_or_fillet}`,
    },
  ];

  return {
    name,
    frame: vf,
    curves,
    drafting,
    hatching: [],
    section: false,
    quality: options.quality ?? 'exact',
    metrics: {
      curve_count: curves.length,
      visible_count: visibleCount,
      hidden_count: hiddenCount,
      omitted_count: interpreted.stats.omitted_count,
      omitted_visible_count: interpreted.stats.omitted_visible_count,
      omitted_hidden_count: interpreted.stats.omitted_hidden_count,
    },
    provenance: curves.map((c) =>
      c.provenance?.sourceFaceIds?.length
        ? c.provenance.sourceFaceIds.map((fid) => `face:${fid}`)
        : ['mesh']
    ),
    curve_provenance: curveProvenance,
    features: topo.brep.features,
    axial_groups: topo.brep.axialGroups,
    tolerances: topo.tol,
    diagnostics: diagSample,
  };
}
