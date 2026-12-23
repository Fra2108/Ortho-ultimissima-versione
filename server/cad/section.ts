import type { CurveData, DraftEntityData, MeshData, MeshFaceInfo, TeachingFrame, Vec2, Vec3, ViewFrame, WireView } from './types.ts';
import type { ConeFeature, CylinderFeature, RawMesh } from './stepLoader.ts';
import { add3, cross3, dirWorldToTeaching, dot3, mul3, norm3, sub3, worldToTeaching } from './frames.ts';
import { deriveTolerances, type ProjectionTolerances } from './tolerances.ts';
import { analyzeBrepFeatures } from './brepAnalysis.ts';
import { buildAdaptiveDrafting } from './drafting.ts';
import {
  buildMeshTopology,
  classifyPrimitive,
  projectMeshView,
  resolveCurves,
} from './projection.ts';
import {
  filterDraftingByRetainedCurves,
  interpretViewCurves,
  type RelevanceMode,
} from './relevance.ts';
import {
  pointInPolygon2D,
  reconstructClosedLoops2D,
  triangulatePolygonWithHoles2D,
} from './sectionCap.ts';
import {
  validateSectionTopology,
  type SectionLoop2D,
  type SectionTopologyReport,
} from './projectionV3.ts';
import type { SectionExplorerMode } from './nextgen/types.ts';

export { validateSectionTopology, type SectionLoop2D, type SectionTopologyReport };
export interface SectionModeOptions {
  sectionMode?: SectionExplorerMode;
  stepOffsetMm?: number;
  angleDeg?: number;
}

function lerp3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function proj2d(p: Vec3, vf: ViewFrame): Vec2 {
  const d = sub3(p, vf.origin);
  return [dot3(d, vf.right), dot3(d, vf.up)];
}

interface CutSegment2D {
  a: Vec2;
  b: Vec2;
  bodyId: number;
}

function dedupCutSegments2D(segs: CutSegment2D[]): CutSegment2D[] {
  const keyOf = (p: Vec2) => `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)}`;
  const seen = new Set<string>();
  const out: CutSegment2D[] = [];
  for (const s of segs) {
    const ka = keyOf(s.a);
    const kb = keyOf(s.b);
    if (ka === kb) continue;
    const edgeKey = ka < kb ? `${s.bodyId}|${ka}|${kb}` : `${s.bodyId}|${kb}|${ka}`;
    if (seen.has(edgeKey)) continue;
    seen.add(edgeKey);
    out.push(s);
  }
  return out;
}

function clipTrianglesWithPlane(
  raw: RawMesh,
  vf: ViewFrame,
  offsetMm: number,
  modeOpts?: SectionModeOptions
): {
  keptTris: Array<{ pts: [Vec3, Vec3, Vec3]; faceId: number; bodyId: number }>;
  cutSegments3D: Array<[Vec3, Vec3]>;
  cutSegments2D: CutSegment2D[];
} {
  const mode = modeOpts?.sectionMode ?? 'single';
  const effectiveOffset = mode === 'single' ? offsetMm : offsetMm;
  const stepDelta = mode === 'parallel' ? (modeOpts?.stepOffsetMm ?? 12) : 0;
  const alignRad = mode === 'aligned' ? ((modeOpts?.angleDeg ?? 35) * Math.PI) / 180 : 0;

  const planePt = add3(vf.origin, mul3(vf.view_direction, effectiveOffset));
  const normal = vf.view_direction; // keep half-space where dot(p - planePt, normal) >= 0

  const pos = raw.positions;
  const idx = raw.indices;
  const triCount = idx.length / 3;
  const triFace = new Int32Array(triCount);
  const triBody = new Int32Array(triCount);
  for (let fid = 0; fid < raw.faces.length; fid++) {
    const f = raw.faces[fid];
    const bid = raw.faceBodyIds?.[fid] ?? 0;
    for (let t = f.first; t <= f.last && t < triCount; t++) {
      triFace[t] = fid;
      triBody[t] = bid;
    }
  }

  const keptTris: Array<{ pts: [Vec3, Vec3, Vec3]; faceId: number; bodyId: number }> = [];
  const cutSegments3D: Array<[Vec3, Vec3]> = [];
  const rawCutSegments2D: CutSegment2D[] = [];

  // Simulation-of-Simplicity signed distance classification + stepped/aligned explorer support
  const signedDist = (p: Vec3): number => {
    const rel = sub3(p, vf.origin);
    const uCoord = dot3(rel, vf.right);
    let d: number;
    if (mode === 'parallel' && uCoord >= 0) {
      const steppedPt = add3(vf.origin, mul3(vf.view_direction, effectiveOffset + stepDelta));
      d = dot3(sub3(p, steppedPt), normal);
    } else if (mode === 'aligned' && uCoord >= 0) {
      const cosA = Math.cos(alignRad);
      const sinA = Math.sin(alignRad);
      const rotDir: Vec3 = [
        normal[0] * cosA + vf.right[0] * sinA,
        normal[1] * cosA + vf.right[1] * sinA,
        normal[2] * cosA + vf.right[2] * sinA,
      ];
      d = dot3(sub3(p, planePt), rotDir);
    } else {
      d = dot3(sub3(p, planePt), normal);
    }
    return Math.abs(d) <= 1e-6 ? 1e-6 : d;
  };

  for (let t = 0; t < triCount; t++) {
    const i0 = idx[t * 3] * 3;
    const i1 = idx[t * 3 + 1] * 3;
    const i2 = idx[t * 3 + 2] * 3;
    const pts: Vec3[] = [
      [pos[i0], pos[i0 + 1], pos[i0 + 2]],
      [pos[i1], pos[i1 + 1], pos[i1 + 2]],
      [pos[i2], pos[i2 + 1], pos[i2 + 2]],
    ];
    const dists = [signedDist(pts[0]), signedDist(pts[1]), signedDist(pts[2])];
    const inside = [dists[0] > 0, dists[1] > 0, dists[2] > 0];
    const inCount = (inside[0] ? 1 : 0) + (inside[1] ? 1 : 0) + (inside[2] ? 1 : 0);

    if (inCount === 0) continue;
    const fid = triFace[t];
    const bid = triBody[t];
    if (inCount === 3) {
      keptTris.push({ pts: [pts[0], pts[1], pts[2]], faceId: fid, bodyId: bid });
      continue;
    }

    const outPoly: Vec3[] = [];
    const crossPts: Vec3[] = [];
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      const pA = pts[i];
      const pB = pts[j];
      const dA = dists[i];
      const dB = dists[j];
      const inA = dA > 0;
      const inB = dB > 0;

      if (inA) outPoly.push(pA);
      if (inA !== inB) {
        const denom = dA - dB;
        const alpha = Math.abs(denom) > 1e-12 ? dA / denom : 0.5;
        const inter = lerp3(pA, pB, Math.max(0, Math.min(1, alpha)));
        outPoly.push(inter);
        crossPts.push(inter);
      }
    }

    if (outPoly.length >= 3) {
      for (let k = 1; k < outPoly.length - 1; k++) {
        keptTris.push({ pts: [outPoly[0], outPoly[k], outPoly[k + 1]], faceId: fid, bodyId: bid });
      }
    }

    if (crossPts.length === 2) {
      const [c0, c1] = crossPts;
      if (norm3(sub3(c1, c0)) > 1e-5) {
        cutSegments3D.push([c0, c1]);
        rawCutSegments2D.push({ a: proj2d(c0, vf), b: proj2d(c1, vf), bodyId: bid });
      }
    }
  }

  return { keptTris, cutSegments3D, cutSegments2D: dedupCutSegments2D(rawCutSegments2D) };
}

function subtractIntervals(u0: number, u1: number, excludes: Array<[number, number]>): Array<[number, number]> {
  if (excludes.length === 0) return [[u0, u1]];
  let spans: Array<[number, number]> = [[u0, u1]];
  for (const [e0, e1] of excludes) {
    if (e1 <= u0 || e0 >= u1) continue;
    const next: Array<[number, number]> = [];
    for (const [s0, s1] of spans) {
      if (e1 <= s0 || e0 >= s1) {
        next.push([s0, s1]);
      } else {
        if (e0 - s0 > 0.1) next.push([s0, e0]);
        if (s1 - e1 > 0.1) next.push([e1, s1]);
      }
    }
    spans = next;
    if (spans.length === 0) break;
  }
  return spans;
}

function generateHatchesForBody(
  segments: CutSegment2D[],
  bodyId: number,
  spacingMm?: number,
  excludePolys?: Vec2[][]
): DraftEntityData[] {
  if (segments.length < 3) return [];
  const s = 1 / Math.SQRT2;
  // ISO 128-50: alternating +45 deg (even bodies) and -45 deg (odd bodies)
  const flipSign = bodyId % 2 === 1 ? -1 : 1;
  const toUV = (p: Vec2): Vec2 =>
    flipSign === 1
      ? [(p[0] + p[1]) * s, (-p[0] + p[1]) * s]
      : [(p[0] - p[1]) * s, (p[0] + p[1]) * s];
  const fromUV = (u: number, v: number): Vec2 =>
    flipSign === 1
      ? [(u - v) * s, (u + v) * s]
      : [(u + v) * s, (-u + v) * s];

  let minU = Infinity, maxU = -Infinity;
  let minV = Infinity, maxV = -Infinity;
  const uvSegs: Array<{ ua: number; va: number; ub: number; vb: number }> = [];
  for (const seg of segments) {
    const [ua, va] = toUV(seg.a);
    const [ub, vb] = toUV(seg.b);
    uvSegs.push({ ua, va, ub, vb });
    if (ua < minU) minU = ua;
    if (ua > maxU) maxU = ua;
    if (ub < minU) minU = ub;
    if (ub > maxU) maxU = ub;
    if (va < minV) minV = va;
    if (va > maxV) maxV = va;
    if (vb < minV) minV = vb;
    if (vb > maxV) maxV = vb;
  }

  // R016: pre-transform longitudinal rib exclusion polygons into UV edge loops
  const uvExcludeLoops: Array<Array<{ ua: number; va: number; ub: number; vb: number }>> = [];
  if (excludePolys && excludePolys.length > 0) {
    for (const poly of excludePolys) {
      if (poly.length < 3) continue;
      const edges: Array<{ ua: number; va: number; ub: number; vb: number }> = [];
      for (let i = 0; i < poly.length; i++) {
        const [ua, va] = toUV(poly[i]);
        const [ub, vb] = toUV(poly[(i + 1) % poly.length]);
        edges.push({ ua, va, ub, vb });
      }
      uvExcludeLoops.push(edges);
    }
  }

  const maxSpan = Math.max(maxU - minU, maxV - minV, 1);
  const baseStep = spacingMm ?? (maxSpan > 160 ? 3.5 : maxSpan > 90 ? 2.5 : 2.0);
  const stepMm = bodyId >= 2 ? baseStep * 0.78 : baseStep;

  const scanSegsAt = (
    segs: Array<{ ua: number; va: number; ub: number; vb: number }>,
    vLine: number
  ): number[] => {
    const hits: number[] = [];
    for (const seg of segs) {
      if ((seg.va <= vLine && seg.vb > vLine) || (seg.vb <= vLine && seg.va > vLine)) {
        const t = (vLine - seg.va) / (seg.vb - seg.va);
        hits.push(seg.ua + t * (seg.ub - seg.ua));
      }
    }
    hits.sort((a, b) => a - b);
    return hits;
  };

  const hatches: DraftEntityData[] = [];
  const kStart = Math.ceil(minV / stepMm - 0.5);
  const kEnd = Math.floor(maxV / stepMm - 0.5);

  for (let k = kStart; k <= kEnd; k++) {
    let vLine = (k + 0.5) * stepMm;
    let intersections = scanSegsAt(uvSegs, vLine);

    // Odd-parity safety perturbation guard: if numerical coincidence gave odd intersections, try tiny nudges within 5% of stepMm
    if (intersections.length % 2 !== 0) {
      const nudges = [1.37e-3, -1.73e-3, 3.11e-3, -3.79e-3, 7.19e-3, -7.87e-3, 1.49e-2, -1.61e-2];
      const maxNudge = stepMm * 0.05;
      let fixed = false;
      for (const deltaV of nudges) {
        if (Math.abs(deltaV) >= maxNudge) continue;
        const nudged = scanSegsAt(uvSegs, vLine + deltaV);
        if (nudged.length % 2 === 0) {
          vLine += deltaV;
          intersections = nudged;
          fixed = true;
          break;
        }
      }
      if (!fixed) {
        continue; // never emit corrupted odd-parity hatch across voids
      }
    }

    const excludesAtV: Array<[number, number]> = [];
    for (const loop of uvExcludeLoops) {
      const eh = scanSegsAt(loop, vLine);
      if (eh.length >= 2 && eh.length % 2 === 0) {
        for (let i = 0; i + 1 < eh.length; i += 2) {
          if (eh[i + 1] - eh[i] > 0.1) excludesAtV.push([eh[i], eh[i + 1]]);
        }
      }
    }

    for (let i = 0; i + 1 < intersections.length; i += 2) {
      const u0 = intersections[i];
      const u1 = intersections[i + 1];
      if (u1 - u0 <= 0.1) continue;
      for (const [su0, su1] of subtractIntervals(u0, u1, excludesAtV)) {
        if (su1 - su0 > 0.1) {
          hatches.push({
            kind: 'HATCH',
            points: [fromUV(su0, vLine), fromUV(su1, vLine)],
            sources: [`section:body:${bodyId}`],
          });
        }
      }
    }
  }

  return hatches;
}

export function generate45DegreeHatches(
  segments: CutSegment2D[],
  spacingMm?: number,
  excludePolys?: Vec2[][]
): DraftEntityData[] {
  if (segments.length === 0) return [];
  const byBody = new Map<number, CutSegment2D[]>();
  for (const s of segments) {
    let list = byBody.get(s.bodyId);
    if (!list) {
      list = [];
      byBody.set(s.bodyId, list);
    }
    list.push(s);
  }

  const allHatches: DraftEntityData[] = [];
  const bodyIds = Array.from(byBody.keys()).sort((a, b) => a - b);
  for (const bid of bodyIds) {
    allHatches.push(...generateHatchesForBody(byBody.get(bid)!, bid, spacingMm, excludePolys));
  }
  return allHatches;
}

function filterCylindersToKeptHalfSpace(
  cylinders: CylinderFeature[],
  vf: ViewFrame,
  offsetMm: number
): CylinderFeature[] {
  const planePt = add3(vf.origin, mul3(vf.view_direction, offsetMm));
  const kept: CylinderFeature[] = [];
  for (const cyl of cylinders) {
    const p0 = add3(cyl.axisPoint, mul3(cyl.axisDir, cyl.sMin));
    const p1 = add3(cyl.axisPoint, mul3(cyl.axisDir, cyl.sMax));
    const d0 = dot3(sub3(p0, planePt), vf.view_direction);
    const d1 = dot3(sub3(p1, planePt), vf.view_direction);
    const axParallelCut = Math.abs(dot3(cyl.axisDir, vf.view_direction)) < 0.05;
    if (axParallelCut) {
      const dMid = (d0 + d1) * 0.5;
      if (dMid + cyl.radius <= -0.05) continue;
    } else {
      if (Math.max(d0, d1) <= 0.05) continue;
    }
    kept.push(cyl);
  }
  return kept;
}

function filterConesToKeptHalfSpace(
  cones: ConeFeature[],
  vf: ViewFrame,
  offsetMm: number
): ConeFeature[] {
  const planePt = add3(vf.origin, mul3(vf.view_direction, offsetMm));
  const kept: ConeFeature[] = [];
  for (const cone of cones) {
    const p0 = add3(cone.axisPoint, mul3(cone.axisDir, cone.sMin));
    const p1 = add3(cone.axisPoint, mul3(cone.axisDir, cone.sMax));
    const d0 = dot3(sub3(p0, planePt), vf.view_direction);
    const d1 = dot3(sub3(p1, planePt), vf.view_direction);
    const maxR = Math.max(cone.rMin, cone.rMax);
    const axParallelCut = Math.abs(dot3(cone.axisDir, vf.view_direction)) < 0.05;
    if (axParallelCut) {
      const dMid = (d0 + d1) * 0.5;
      if (dMid + maxR <= -0.05) continue;
    } else {
      if (Math.max(d0, d1) <= 0.05) continue;
    }
    kept.push(cone);
  }
  return kept;
}

export function clipShapeToSectionMesh(
  raw: RawMesh,
  teaching: TeachingFrame,
  vf: ViewFrame,
  offsetMm = 0,
  modeOpts?: SectionModeOptions
): MeshData {
  const { keptTris, cutSegments2D } = clipTrianglesWithPlane(raw, vf, offsetMm, modeOpts);

  const positions: number[] = [];
  const indices: number[] = [];
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  const pushTri = (p0: Vec3, p1: Vec3, p2: Vec3) => {
    const base = positions.length / 3;
    for (const p of [p0, p1, p2]) {
      const tp = worldToTeaching(p, teaching);
      positions.push(tp[0], tp[1], tp[2]);
      if (tp[0] < minX) minX = tp[0];
      if (tp[1] < minY) minY = tp[1];
      if (tp[2] < minZ) minZ = tp[2];
      if (tp[0] > maxX) maxX = tp[0];
      if (tp[1] > maxY) maxY = tp[1];
      if (tp[2] > maxZ) maxZ = tp[2];
    }
    indices.push(base, base + 1, base + 2);
  };

  for (const tri of keptTris) {
    pushTri(tri.pts[0], tri.pts[1], tri.pts[2]);
  }

  const planePt = add3(vf.origin, mul3(vf.view_direction, offsetMm));
  const capOutwardNormal = mul3(vf.view_direction, -1);
  const capCountStart = indices.length / 3;

  const pushCapTriOriented = (p0: Vec3, p1: Vec3, p2: Vec3) => {
    const triN = cross3(sub3(p1, p0), sub3(p2, p0));
    if (norm3(triN) <= 1e-12) return;
    if (dot3(triN, capOutwardNormal) >= 0) {
      pushTri(p0, p1, p2);
    } else {
      pushTri(p0, p2, p1);
    }
  };

  if (cutSegments2D.length >= 3) {
    const to3D = (u: number, v: number): Vec3 =>
      add3(planePt, add3(mul3(vf.right, u), mul3(vf.up, v)));

    const byBody = new Map<number, CutSegment2D[]>();
    for (const seg of cutSegments2D) {
      let list = byBody.get(seg.bodyId);
      if (!list) {
        list = [];
        byBody.set(seg.bodyId, list);
      }
      list.push(seg);
    }

    for (const bodySegs of byBody.values()) {
      if (bodySegs.length < 3) continue;
      const polygons = reconstructClosedLoops2D(bodySegs);

      if (polygons.length > 0) {
        for (const poly of polygons) {
          const tris2d = triangulatePolygonWithHoles2D(poly);
          for (const [a2, b2, c2] of tris2d) {
            pushCapTriOriented(to3D(a2[0], a2[1]), to3D(b2[0], b2[1]), to3D(c2[0], c2[1]));
          }
        }
      } else {
        // Fallback scanline ONLY if raw mesh cut graph failed to close
        const ys = Array.from(new Set(bodySegs.flatMap((seg) => [seg.a[1], seg.b[1]]))).sort((a, b) => a - b);
        for (let yi = 0; yi + 1 < ys.length; yi++) {
          const y0 = ys[yi];
          const y1 = ys[yi + 1];
          if (y1 - y0 < 1e-4) continue;
          const yMid = (y0 + y1) / 2;
          const xs: number[] = [];
          for (const seg of bodySegs) {
            const ay = seg.a[1];
            const by = seg.b[1];
            if ((ay <= yMid && by > yMid) || (by <= yMid && ay > yMid)) {
              const t = (yMid - ay) / (by - ay);
              xs.push(seg.a[0] + t * (seg.b[0] - seg.a[0]));
            }
          }
          if (xs.length % 2 !== 0) continue;
          xs.sort((a, b) => a - b);
          for (let i = 0; i + 1 < xs.length; i += 2) {
            const xl = xs[i];
            const xr = xs[i + 1];
            if (xr - xl < 1e-4) continue;
            const p00 = to3D(xl, y0);
            const p10 = to3D(xr, y0);
            const p11 = to3D(xr, y1);
            const p01 = to3D(xl, y1);
            pushCapTriOriented(p00, p10, p11);
            pushCapTriOriented(p00, p11, p01);
          }
        }
      }
    }
  }

  if (positions.length === 0) {
    return {
      coordinate_frame: 'TEACHING_FRAME',
      units: 'mm',
      positions: [],
      indices: [],
      faces: [],
      bounds: [0, 0, 0, 0, 0, 0],
      deflection_mm: 0.15,
    };
  }

  const capTriCount = indices.length / 3 - capCountStart;
  const faces: MeshFaceInfo[] = [];
  if (keptTris.length > 0) {
    faces.push({
      id: 0,
      first_triangle: 0,
      triangle_count: keptTris.length,
      planar_normal: null,
      is_cap: false,
    });
  }
  if (capTriCount > 0) {
    faces.push({
      id: faces.length,
      first_triangle: capCountStart,
      triangle_count: capTriCount,
      planar_normal: dirWorldToTeaching(capOutwardNormal, teaching),
      is_cap: true,
    });
  }

  return {
    coordinate_frame: 'TEACHING_FRAME',
    units: 'mm',
    positions,
    indices,
    faces,
    bounds: [minX, minY, minZ, maxX, maxY, maxZ],
    deflection_mm: 0.15,
  };
}

export function buildSectionView(
  raw: RawMesh,
  vf: ViewFrame,
  name: string,
  offsetMm = 0,
  relevanceMode: RelevanceMode = 'intelligent',
  tol?: ProjectionTolerances,
  modeOpts?: SectionModeOptions
): WireView {
  const effectiveTol = tol ?? deriveTolerances('mm', raw.deflectionMm ?? 0.08, 1);
  const brep = analyzeBrepFeatures(raw, effectiveTol);
  const { keptTris, cutSegments2D } = clipTrianglesWithPlane(raw, vf, offsetMm, modeOpts);

  const keptPos = new Float64Array(keptTris.length * 9);
  const keptIdx = new Uint32Array(keptTris.length * 3);
  const keptFaces: Array<{ first: number; last: number }> = [];
  const keptFaceBodyIds: number[] = [];
  let curFaceId = -1;
  let curBodyId = -1;
  for (let i = 0; i < keptTris.length; i++) {
    const { pts, faceId, bodyId } = keptTris[i];
    const [a, b, c] = pts;
    const base = i * 9;
    keptPos[base] = a[0]; keptPos[base + 1] = a[1]; keptPos[base + 2] = a[2];
    keptPos[base + 3] = b[0]; keptPos[base + 4] = b[1]; keptPos[base + 5] = b[2];
    keptPos[base + 6] = c[0]; keptPos[base + 7] = c[1]; keptPos[base + 8] = c[2];
    keptIdx[i * 3] = i * 3;
    keptIdx[i * 3 + 1] = i * 3 + 1;
    keptIdx[i * 3 + 2] = i * 3 + 2;
    if (faceId !== curFaceId || bodyId !== curBodyId) {
      keptFaces.push({ first: i, last: i });
      keptFaceBodyIds.push(bodyId);
      curFaceId = faceId;
      curBodyId = bodyId;
    } else if (keptFaces.length > 0) {
      keptFaces[keptFaces.length - 1].last = i;
    }
  }

  const activeCylinders = filterCylindersToKeptHalfSpace(raw.cylinders ?? [], vf, offsetMm);
  const activeCones = filterConesToKeptHalfSpace(raw.cones ?? [], vf, offsetMm);

  const subRaw: RawMesh = {
    positions: keptPos,
    indices: keptIdx,
    faces: keptFaces,
    faceBodyIds: keptFaceBodyIds,
    bodyCount: raw.bodyCount ?? 1,
    bounds: raw.bounds,
    deflectionMm: raw.deflectionMm,
    cylinders: activeCylinders,
    cones: activeCones,
  };
  const planePt = add3(vf.origin, mul3(vf.view_direction, offsetMm));
  const to3D = (u: number, v: number): Vec3 =>
    add3(planePt, add3(mul3(vf.right, u), mul3(vf.up, v)));

  const byBody = new Map<number, CutSegment2D[]>();
  for (const seg of cutSegments2D) {
    let list = byBody.get(seg.bodyId);
    if (!list) {
      list = [];
      byBody.set(seg.bodyId, list);
    }
    list.push(seg);
  }

  const hatchSegments: CutSegment2D[] = [];
  const cutCurves: CurveData[] = [];
  const capPolygons: Array<{ outer: Vec2[]; holes: Vec2[][]; bodyId: number }> = [];
  const blockerTris: Array<[Vec3, Vec3, Vec3]> = [];
  const sectionLoops: SectionLoop2D[] = [];

  for (const [bid, bodySegs] of byBody.entries()) {
    const polys = reconstructClosedLoops2D(bodySegs);
    const bodyHatchDeg = bid % 2 === 1 ? -45 : 45;
    if (polys.length > 0) {
      for (let pi = 0; pi < polys.length; pi++) {
        const poly = polys[pi];
        capPolygons.push({ ...poly, bodyId: bid });
        sectionLoops.push({
          id: `body_${bid}_outer_${pi}`,
          points: poly.outer.map(([x, y]) => ({ x, y })),
          isHole: false,
          bodyId: `body:${bid}`,
          hatchAngleDeg: bodyHatchDeg,
        });
        for (let hi = 0; hi < poly.holes.length; hi++) {
          sectionLoops.push({
            id: `body_${bid}_hole_${pi}_${hi}`,
            points: poly.holes[hi].map(([x, y]) => ({ x, y })),
            isHole: true,
            bodyId: `body:${bid}`,
            hatchAngleDeg: bodyHatchDeg,
          });
        }
        const tris2d = triangulatePolygonWithHoles2D(poly);
        for (const [a2, b2, c2] of tris2d) {
          blockerTris.push([to3D(a2[0], a2[1]), to3D(b2[0], b2[1]), to3D(c2[0], c2[1])]);
        }
        const rings = [poly.outer, ...poly.holes];
        for (const ring of rings) {
          for (let i = 0; i < ring.length; i++) {
            const a = ring[i];
            const b = ring[(i + 1) % ring.length];
            hatchSegments.push({ a, b, bodyId: bid });
            cutCurves.push({ points: [a, b], kind: 'CUT', visibility: 'VISIBLE' });
          }
        }
      }
    } else {
      hatchSegments.push(...bodySegs);
      for (const seg of bodySegs) {
        cutCurves.push({ points: [seg.a, seg.b], kind: 'CUT', visibility: 'VISIBLE' });
      }
    }
  }

  const sectionTopology = validateSectionTopology(sectionLoops);

  const topo = buildMeshTopology(subRaw, effectiveTol);
  const baseProj = projectMeshView(topo, vf, name, {
    withDrafting: false,
    quality: 'exact',
    skipResolve: true,
    blockerTris,
  });

  const pointInCapPolys = (pt: Vec2): boolean => {
    for (const poly of capPolygons) {
      if (pointInPolygon2D(pt, poly.outer) && !poly.holes.some((h) => pointInPolygon2D(pt, h))) {
        return true;
      }
    }
    return false;
  };

  // Resolve curves together so CUT strictly suppresses coincident SHARP/OUTLINE/HIDDEN strokes
  const resolved = resolveCurves([...baseProj.curves, ...cutCurves], effectiveTol);
  const interpreted = interpretViewCurves(resolved, {
    cylinders: activeCylinders,
    cones: activeCones,
    viewFrame: vf,
    mode: relevanceMode,
    section: true,
    tol: effectiveTol,
    viewName: name,
    reclassify: classifyPrimitive,
  });
  // UNI EN ISO 128-40 / reference plate standard: omit HIDDEN dashed edges inside section views
  const curves = interpreted.curves.filter((c) => c.visibility !== 'HIDDEN');

  // Filter off-plane hidden cylinders sitting strictly behind the solid cut cap before drafting axes
  const draftingCylinders = activeCylinders.filter((cyl) => {
    const cosAx = Math.abs(dot3(cyl.axisDir, vf.view_direction));
    if (cosAx >= 0.15) return true;
    const p0 = add3(cyl.axisPoint, mul3(cyl.axisDir, cyl.sMin));
    const p1 = add3(cyl.axisPoint, mul3(cyl.axisDir, cyl.sMax));
    const mid = mul3(add3(p0, p1), 0.5);
    const dMid = dot3(sub3(mid, planePt), vf.view_direction);
    if (dMid <= cyl.radius + 0.25) return true;
    const mid2d = proj2d(mid, vf);
    return !pointInCapPolys(mid2d);
  });

  // R016: identify longitudinal ribs cut in-plane by the section plane so interior hatching is omitted
  const ribExcludePolys: Vec2[][] = [];
  for (const rib of brep.ribs) {
    if (!rib.poly3D || rib.poly3D.length < 3) continue;
    if (Math.abs(dot3(rib.thicknessNormal, vf.view_direction)) < 0.9) continue;
    const offsetFromRibMid = Math.abs(dot3(sub3(planePt, rib.center), rib.thicknessNormal));
    if (offsetFromRibMid <= rib.thicknessMm * 0.58 + 0.25) {
      ribExcludePolys.push(rib.poly3D.map((p) => proj2d(p, vf)));
    }
  }

  const builtDraft = buildAdaptiveDrafting({
    curves,
    cylinders: draftingCylinders,
    cones: activeCones,
    vf,
    tol: effectiveTol,
    axialGroups: brep.axialGroups,
    features: brep.features,
    viewName: name,
    viewRegime: interpreted.stats.view_regime,
    section: true,
  });
  const drafting =
    relevanceMode === 'intelligent'
      ? filterDraftingByRetainedCurves(builtDraft.drafting, curves, interpreted.stats.view_regime)
      : builtDraft.drafting;
  const hatching = generate45DegreeHatches(hatchSegments, undefined, ribExcludePolys);
  const visibleCount = curves.filter((c) => c.visibility === 'VISIBLE').length;
  const hiddenCount = 0;
  const cutCount = curves.filter((c) => c.kind === 'CUT').length;

  return {
    name,
    frame: vf,
    curves,
    drafting,
    hatching,
    section: true,
    quality: 'exact',
    cut_segments: hatchSegments,
    ...(ribExcludePolys.length > 0 ? { rib_exclude_polys: ribExcludePolys } : {}),
    metrics: {
      curve_count: curves.length,
      visible_count: visibleCount,
      hidden_count: hiddenCount,
      cut_count: cutCount,
      hatch_count: hatching.length,
      omitted_count: interpreted.stats.omitted_count,
    },
    provenance: curves.map(() => ['section']),
    features: brep.features,
    axial_groups: brep.axialGroups,
    tolerances: effectiveTol,
    section_topology: {
      valid: sectionTopology.valid,
      closedLoopsCount: sectionTopology.closedLoopsCount,
      holeIslandsCount: sectionTopology.holeIslandsCount,
      hatchConsistent: sectionTopology.hatchConsistent,
      errorCodes: sectionTopology.errorCodes,
      warnings: sectionTopology.warnings,
    },
    diagnostics: [
      ...brep.diagnostics,
      ...builtDraft.diagnostics,
      {
        ruleId: 'R033',
        view: name,
        targetId: `${sectionTopology.closedLoopsCount}_loops`,
        operation: 'section_topology_validation',
        residualOrTolerance: `holes=${sectionTopology.holeIslandsCount}, hatchConsistent=${sectionTopology.hatchConsistent}`,
        outcome: sectionTopology.valid ? 'OK' : 'DA_VERIFICARE',
        reason: sectionTopology.valid
          ? `Loop di sezione chiusi e coerenti (${sectionTopology.closedLoopsCount} loop, ${sectionTopology.holeIslandsCount} cavità)`
          : sectionTopology.warnings.join(' | '),
      },
      ...(ribExcludePolys.length > 0
        ? [
            {
              ruleId: 'R016',
              view: name,
              targetId: `${ribExcludePolys.length}_ribs`,
              operation: 'rib_longitudinal_hatch_exclusion',
              residualOrTolerance: `excluded_polys=${ribExcludePolys.length}`,
              outcome: 'OK' as const,
              reason: 'Omitted 45-deg hatching on longitudinally sectioned rib faces per ISO 128-50',
            },
          ]
        : []),
    ],
  };
}
