import occtimportjs from 'occt-import-js';
import type { Bounds6, MeshData, MeshFaceInfo, TeachingFrame, Vec3 } from './types.ts';
import { cross3, dirWorldToTeaching, dot3, norm3, sub3, worldToTeaching } from './frames.ts';

export interface CylinderFeature {
  id?: string;
  axisPoint: Vec3; // nearest point on axis to world origin (dot(axisPoint, axisDir) = 0)
  axisDir: Vec3;   // canonical unit direction along axis
  radius: number;
  sMin: number;
  sMax: number;
  sweepRad: number;
  isFull: boolean;
  isBore: boolean;
  isInterrupted?: boolean;
  axialGroupId?: string;
  faceIds?: number[];
}

export interface ConeFeature {
  id?: string;
  axisPoint: Vec3;
  axisDir: Vec3;
  sMin: number;
  sMax: number;
  rMin: number;
  rMax: number;
  sweepRad: number;
  isFull: boolean;
  isBore: boolean;
  faceIds?: number[];
}

export interface RawMesh {
  positions: Float64Array; // flat xyz in native STEP world mm
  indices: Uint32Array;
  faces: Array<{ first: number; last: number }>;
  faceBodyIds: number[];
  bodyCount: number;
  bounds: Bounds6;
  cylinders: CylinderFeature[];
  cones: ConeFeature[];
  deflectionMm?: number;
}

let occtPromise: Promise<any> | null = null;

function getOcct() {
  if (!occtPromise) {
    occtPromise = occtimportjs();
  }
  return occtPromise;
}

function smallestEigenvector3x3(m: [number, number, number, number, number, number]): {
  eigenvalue: number;
  middleEigenvalue: number;
  trace: number;
  vector: Vec3;
} {
  // Symmetric 3x3 matrix [m00, m01, m02, m11, m12, m22] via Jacobi rotations
  const a = [
    [m[0], m[1], m[2]],
    [m[1], m[3], m[4]],
    [m[2], m[4], m[5]],
  ];
  const v = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  const trace = a[0][0] + a[1][1] + a[2][2];

  for (let iter = 0; iter < 18; iter++) {
    let p = 0;
    let q = 1;
    let maxVal = Math.abs(a[0][1]);
    if (Math.abs(a[0][2]) > maxVal) {
      maxVal = Math.abs(a[0][2]);
      p = 0;
      q = 2;
    }
    if (Math.abs(a[1][2]) > maxVal) {
      maxVal = Math.abs(a[1][2]);
      p = 1;
      q = 2;
    }
    if (maxVal <= 1e-14 * Math.max(1, trace)) break;

    const app = a[p][p];
    const aqq = a[q][q];
    const apq = a[p][q];
    const tau = (aqq - app) / (2 * apq);
    const t = tau >= 0 ? 1 / (tau + Math.sqrt(1 + tau * tau)) : -1 / (-tau + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;

    a[p][p] = app - t * apq;
    a[q][q] = aqq + t * apq;
    a[p][q] = 0;
    a[q][p] = 0;

    for (let r = 0; r < 3; r++) {
      if (r === p || r === q) continue;
      const arp = a[r][p];
      const arq = a[r][q];
      a[r][p] = c * arp - s * arq;
      a[p][r] = a[r][p];
      a[r][q] = s * arp + c * arq;
      a[q][r] = a[r][q];
    }

    for (let r = 0; r < 3; r++) {
      const vrp = v[r][p];
      const vrq = v[r][q];
      v[r][p] = c * vrp - s * vrq;
      v[r][q] = s * vrp + c * vrq;
    }
  }

  const pairs = [
    { val: a[0][0], idx: 0 },
    { val: a[1][1], idx: 1 },
    { val: a[2][2], idx: 2 },
  ].sort((x, y) => x.val - y.val);

  const k = pairs[0].idx;
  let vec: Vec3 = [v[0][k], v[1][k], v[2][k]];
  const len = norm3(vec);
  if (len > 1e-12) vec = [vec[0] / len, vec[1] / len, vec[2] / len];
  if (vec[0] < -1e-6 || (Math.abs(vec[0]) <= 1e-6 && vec[1] < -1e-6) || (Math.abs(vec[0]) <= 1e-6 && Math.abs(vec[1]) <= 1e-6 && vec[2] < 0)) {
    vec = [-vec[0], -vec[1], -vec[2]];
  }
  return {
    eigenvalue: pairs[0].val,
    middleEigenvalue: pairs[1].val,
    trace,
    vector: vec,
  };
}

function orthoBasisFromNormal(u: Vec3): [Vec3, Vec3] {
  const ref: Vec3 = Math.abs(u[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
  const c1 = cross3(u, ref);
  const l1 = norm3(c1);
  const e1: Vec3 = [c1[0] / l1, c1[1] / l1, c1[2] / l1];
  const e2 = cross3(u, e1);
  return [e1, e2];
}

function fitCircleKasa(pts: Array<[number, number]>): { cx: number; cy: number; radius: number; maxErr: number } | null {
  const n = pts.length;
  if (n < 5) return null;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += pts[i][0];
    my += pts[i][1];
  }
  mx /= n;
  my /= n;

  let sxx = 0, syy = 0, sxy = 0, sx3 = 0, sy3 = 0, sx2y = 0, sxy2 = 0;
  for (let i = 0; i < n; i++) {
    const x = pts[i][0] - mx;
    const y = pts[i][1] - my;
    const x2 = x * x;
    const y2 = y * y;
    sxx += x2;
    syy += y2;
    sxy += x * y;
    sx3 += x2 * x;
    sy3 += y2 * y;
    sx2y += x2 * y;
    sxy2 += x * y2;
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
    const d = Math.hypot(pts[i][0] - cx, pts[i][1] - cy);
    dists[i] = d;
    rSum += d;
  }
  const radius = rSum / n;
  if (!Number.isFinite(radius) || radius < 0.25) return null;
  let maxErr = 0;
  for (let i = 0; i < n; i++) {
    const err = Math.abs(dists[i] - radius);
    if (err > maxErr) maxErr = err;
  }
  return { cx, cy, radius, maxErr };
}

export function extractCylinderFeatures(
  positions: Float64Array,
  indices: Uint32Array,
  faces: Array<{ first: number; last: number }>
): CylinderFeature[] {
  const rawFeatures: Array<CylinderFeature & { angles: number[]; faceIds: number[] }> = [];

  for (let fid = 0; fid < faces.length; fid++) {
    const f = faces[fid];
    if (f.last - f.first + 1 < 4) continue;

    let m00 = 0, m01 = 0, m02 = 0, m11 = 0, m12 = 0, m22 = 0;
    let totalWeight = 0;
    let sampleCentroid: Vec3 | null = null;
    let sampleNormal: Vec3 | null = null;
    const uniqueVerts = new Map<number, Vec3>();

    for (let t = f.first; t <= f.last; t++) {
      const vi0 = indices[t * 3];
      const vi1 = indices[t * 3 + 1];
      const vi2 = indices[t * 3 + 2];
      const a: Vec3 = [positions[vi0 * 3], positions[vi0 * 3 + 1], positions[vi0 * 3 + 2]];
      const b: Vec3 = [positions[vi1 * 3], positions[vi1 * 3 + 1], positions[vi1 * 3 + 2]];
      const c: Vec3 = [positions[vi2 * 3], positions[vi2 * 3 + 1], positions[vi2 * 3 + 2]];
      uniqueVerts.set(vi0, a);
      uniqueVerts.set(vi1, b);
      uniqueVerts.set(vi2, c);

      const cr = cross3(sub3(b, a), sub3(c, a));
      const area2 = norm3(cr);
      if (area2 <= 1e-10) continue;
      const nx = cr[0] / area2;
      const ny = cr[1] / area2;
      const nz = cr[2] / area2;
      m00 += area2 * nx * nx;
      m01 += area2 * nx * ny;
      m02 += area2 * nx * nz;
      m11 += area2 * ny * ny;
      m12 += area2 * ny * nz;
      m22 += area2 * nz * nz;
      totalWeight += area2;

      if (!sampleCentroid) {
        sampleCentroid = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
        sampleNormal = [nx, ny, nz];
      }
    }

    if (totalWeight <= 1e-8 || uniqueVerts.size < 5 || !sampleCentroid || !sampleNormal) continue;

    const eig = smallestEigenvector3x3([m00, m01, m02, m11, m12, m22]);
    if (eig.trace <= 1e-8) continue;
    // Cylinder normals must lie in plane perp to axis (lambda_min ~ 0) AND sweep across 2D directions (lambda_mid > 0.025*trace)
    if (eig.eigenvalue / eig.trace > 2.5e-3 || eig.middleEigenvalue / eig.trace < 0.025) continue;

    const u = eig.vector;
    const [e1, e2] = orthoBasisFromNormal(u);
    const pts2d: Array<[number, number]> = [];
    let sMin = Infinity;
    let sMax = -Infinity;

    for (const p of uniqueVerts.values()) {
      pts2d.push([dot3(p, e1), dot3(p, e2)]);
      const s = dot3(p, u);
      if (s < sMin) sMin = s;
      if (s > sMax) sMax = s;
    }
    if (sMax - sMin < 0.05) continue;

    const fit = fitCircleKasa(pts2d);
    if (!fit || fit.maxErr > Math.max(0.06, fit.radius * 0.02)) continue;

    const angles: number[] = [];
    for (const [x, y] of pts2d) {
      let ang = Math.atan2(y - fit.cy, x - fit.cx);
      if (ang < 0) ang += Math.PI * 2;
      angles.push(ang);
    }
    angles.sort((a, b) => a - b);
    let maxGap = angles[0] + Math.PI * 2 - angles[angles.length - 1];
    for (let i = 1; i < angles.length; i++) {
      const gap = angles[i] - angles[i - 1];
      if (gap > maxGap) maxGap = gap;
    }
    const sweepRad = Math.max(0, Math.PI * 2 - maxGap);
    // Allow partial cylindrical segments cut by keyways/slots/holes (R036) when radius/fit quality is solid
    const minSweep = fit.radius >= 2.5 && sMax - sMin >= 1.5 ? Math.PI * 0.22 : Math.PI * 0.45;
    if (sweepRad < minSweep) continue;

    const axisPoint: Vec3 = [
      e1[0] * fit.cx + e2[0] * fit.cy,
      e1[1] * fit.cx + e2[1] * fit.cy,
      e1[2] * fit.cx + e2[2] * fit.cy,
    ];
    const sCent = dot3(sampleCentroid, u);
    const radial = sub3(sampleCentroid, [
      axisPoint[0] + u[0] * sCent,
      axisPoint[1] + u[1] * sCent,
      axisPoint[2] + u[2] * sCent,
    ]);
    const isBore = dot3(sampleNormal, radial) < 0;

    // Verify every non-degenerate triangle normal aligns radially with the fitted cylinder axis
    let radialValid = true;
    for (let t = f.first; t <= f.last; t++) {
      const vi0 = indices[t * 3];
      const vi1 = indices[t * 3 + 1];
      const vi2 = indices[t * 3 + 2];
      const a: Vec3 = [positions[vi0 * 3], positions[vi0 * 3 + 1], positions[vi0 * 3 + 2]];
      const b: Vec3 = [positions[vi1 * 3], positions[vi1 * 3 + 1], positions[vi1 * 3 + 2]];
      const c: Vec3 = [positions[vi2 * 3], positions[vi2 * 3 + 1], positions[vi2 * 3 + 2]];
      const cr = cross3(sub3(b, a), sub3(c, a));
      const area2 = norm3(cr);
      if (area2 <= 1e-10) continue;
      const n: Vec3 = [cr[0] / area2, cr[1] / area2, cr[2] / area2];
      const mid: Vec3 = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
      const sMid = dot3(mid, u);
      const rVec = sub3(mid, [axisPoint[0] + u[0] * sMid, axisPoint[1] + u[1] * sMid, axisPoint[2] + u[2] * sMid]);
      const rLen = norm3(rVec);
      if (rLen <= 1e-6) continue;
      const align = Math.abs(dot3(n, [rVec[0] / rLen, rVec[1] / rLen, rVec[2] / rLen]));
      if (align < 0.94) {
        radialValid = false;
        break;
      }
    }
    if (!radialValid) continue;

    rawFeatures.push({
      axisPoint,
      axisDir: u,
      radius: fit.radius,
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

  // Merge split cylindrical B-Rep faces sharing the same 3D axis line & radius (including slots/keyway interruptions R036)
  const merged: Array<CylinderFeature & { angles: number[]; faceIds: number[] }> = [];
  for (const feat of rawFeatures) {
    let matched = false;
    for (const target of merged) {
      if (Math.abs(dot3(feat.axisDir, target.axisDir)) < 0.9995) continue;
      const perpDist = norm3(sub3(feat.axisPoint, target.axisPoint));
      const tol = Math.max(0.06, 0.015 * Math.min(feat.radius, target.radius));
      if (perpDist > tol || Math.abs(feat.radius - target.radius) > tol) continue;
      if (feat.isBore !== target.isBore) continue;
      const axialBridge = Math.max(0.35, Math.min(feat.radius * 0.25, 2.5));
      if (feat.sMax < target.sMin - axialBridge || feat.sMin > target.sMax + axialBridge) continue;

      target.sMin = Math.min(target.sMin, feat.sMin);
      target.sMax = Math.max(target.sMax, feat.sMax);
      target.angles.push(...feat.angles);
      target.angles.sort((a, b) => a - b);
      for (const fid of feat.faceIds) {
        if (!target.faceIds.includes(fid)) target.faceIds.push(fid);
      }
      let maxGap = target.angles[0] + Math.PI * 2 - target.angles[target.angles.length - 1];
      for (let i = 1; i < target.angles.length; i++) {
        const g = target.angles[i] - target.angles[i - 1];
        if (g > maxGap) maxGap = g;
      }
      target.sweepRad = Math.max(0, Math.PI * 2 - maxGap);
      // True full vs interrupted circle (R036): keyway/notch leaves sweepRad < ~332 deg so physical contour stays non-circular
      target.isFull = target.sweepRad >= (332 * Math.PI) / 180;
      target.isInterrupted = target.sweepRad < (332 * Math.PI) / 180;
      matched = true;
      break;
    }
    if (!matched) {
      merged.push(feat);
    }
  }

  return merged.map(({ angles: _a, ...rest }, idx) => ({
    ...rest,
    id: `cyl:${idx}`,
  }));
}

export function extractConeFeatures(
  positions: Float64Array,
  indices: Uint32Array,
  faces: Array<{ first: number; last: number }>
): ConeFeature[] {
  const cones: ConeFeature[] = [];

  for (let fid = 0; fid < faces.length; fid++) {
    const f = faces[fid];
    if (f.last - f.first + 1 < 6) continue;

    const triNorms: Array<{ n: Vec3; w: number; mid: Vec3 }> = [];
    const uniqueVerts = new Map<number, Vec3>();
    let sumW = 0;
    let mx = 0, my = 0, mz = 0;

    for (let t = f.first; t <= f.last; t++) {
      const vi0 = indices[t * 3];
      const vi1 = indices[t * 3 + 1];
      const vi2 = indices[t * 3 + 2];
      const a: Vec3 = [positions[vi0 * 3], positions[vi0 * 3 + 1], positions[vi0 * 3 + 2]];
      const b: Vec3 = [positions[vi1 * 3], positions[vi1 * 3 + 1], positions[vi1 * 3 + 2]];
      const c: Vec3 = [positions[vi2 * 3], positions[vi2 * 3 + 1], positions[vi2 * 3 + 2]];
      uniqueVerts.set(vi0, a);
      uniqueVerts.set(vi1, b);
      uniqueVerts.set(vi2, c);

      const cr = cross3(sub3(b, a), sub3(c, a));
      const area2 = norm3(cr);
      if (area2 <= 1e-10) continue;
      const n: Vec3 = [cr[0] / area2, cr[1] / area2, cr[2] / area2];
      const mid: Vec3 = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
      triNorms.push({ n, w: area2, mid });
      sumW += area2;
      mx += area2 * n[0];
      my += area2 * n[1];
      mz += area2 * n[2];
    }

    if (sumW <= 1e-8 || uniqueVerts.size < 6 || triNorms.length < 6) continue;
    mx /= sumW; my /= sumW; mz /= sumW;
    // If mean normal is near 0 with zero axial tilt, it's a cylinder or sphere, skip unless axial component exists
    let m00 = 0, m01 = 0, m02 = 0, m11 = 0, m12 = 0, m22 = 0;
    for (const tn of triNorms) {
      const dx = tn.n[0] - mx;
      const dy = tn.n[1] - my;
      const dz = tn.n[2] - mz;
      m00 += tn.w * dx * dx;
      m01 += tn.w * dx * dy;
      m02 += tn.w * dx * dz;
      m11 += tn.w * dy * dy;
      m12 += tn.w * dy * dz;
      m22 += tn.w * dz * dz;
    }

    const eig = smallestEigenvector3x3([m00, m01, m02, m11, m12, m22]);
    if (eig.trace <= 1e-6) continue;
    if (eig.eigenvalue / eig.trace > 3e-3 || eig.middleEigenvalue / eig.trace < 0.04) continue;

    const u = eig.vector;
    const avgAxial = mx * u[0] + my * u[1] + mz * u[2];
    // Cones must have tilted normals relative to axis (|sin(alpha)| >= 0.04, < 0.995)
    if (Math.abs(avgAxial) < 0.04 || Math.abs(avgAxial) > 0.995) continue;

    const [e1, e2] = orthoBasisFromNormal(u);
    let sMin = Infinity, sMax = -Infinity;
    const vertsProj: Array<{ x: number; y: number; s: number }> = [];
    for (const p of uniqueVerts.values()) {
      const s = dot3(p, u);
      if (s < sMin) sMin = s;
      if (s > sMax) sMax = s;
      vertsProj.push({ x: dot3(p, e1), y: dot3(p, e2), s });
    }
    if (sMax - sMin < 0.05) continue;

    // Fit circle at the two axial bands (bottom 25% and top 25% of s)
    const span = sMax - sMin;
    const lowPts = vertsProj.filter((v) => v.s <= sMin + span * 0.25).map((v): [number, number] => [v.x, v.y]);
    const highPts = vertsProj.filter((v) => v.s >= sMax - span * 0.25).map((v): [number, number] => [v.x, v.y]);
    let cx = 0, cy = 0;
    let foundCenter = false;
    const fitLow = lowPts.length >= 5 ? fitCircleKasa(lowPts) : null;
    const fitHigh = highPts.length >= 5 ? fitCircleKasa(highPts) : null;
    if (fitLow && fitHigh && Math.hypot(fitLow.cx - fitHigh.cx, fitLow.cy - fitHigh.cy) <= 0.12) {
      cx = (fitLow.cx + fitHigh.cx) * 0.5;
      cy = (fitLow.cy + fitHigh.cy) * 0.5;
      foundCenter = true;
    } else if (fitLow && fitLow.maxErr <= 0.05) {
      cx = fitLow.cx; cy = fitLow.cy; foundCenter = true;
    } else if (fitHigh && fitHigh.maxErr <= 0.05) {
      cx = fitHigh.cx; cy = fitHigh.cy; foundCenter = true;
    }
    if (!foundCenter) continue;

    // Fit linear r(s) = r0 + slope * s over all vertices and check radial residual
    let sumS = 0, sumR = 0, sumSS = 0, sumSR = 0;
    const nV = vertsProj.length;
    const rs: number[] = [];
    for (const v of vertsProj) {
      const r = Math.hypot(v.x - cx, v.y - cy);
      rs.push(r);
      sumS += v.s;
      sumR += r;
      sumSS += v.s * v.s;
      sumSR += v.s * r;
    }
    const denom = nV * sumSS - sumS * sumS;
    if (Math.abs(denom) < 1e-9) continue;
    const slope = (nV * sumSR - sumS * sumR) / denom;
    const intercept = (sumR - slope * sumS) / nV;
    if (Math.abs(slope) < 0.03) continue; // cylindrical, already covered

    let maxErr = 0;
    for (let i = 0; i < nV; i++) {
      const err = Math.abs(rs[i] - (intercept + slope * vertsProj[i].s));
      if (err > maxErr) maxErr = err;
    }
    const rMinVal = Math.max(0, intercept + slope * sMin);
    const rMaxVal = Math.max(0, intercept + slope * sMax);
    const maxR = Math.max(rMinVal, rMaxVal);
    if (maxR < 0.3 || maxErr > Math.max(0.06, maxR * 0.02)) continue;

    const angles = vertsProj.map((v) => {
      let a = Math.atan2(v.y - cy, v.x - cx);
      if (a < 0) a += Math.PI * 2;
      return a;
    }).sort((a, b) => a - b);
    let maxGap = angles[0] + Math.PI * 2 - angles[angles.length - 1];
    for (let i = 1; i < angles.length; i++) maxGap = Math.max(maxGap, angles[i] - angles[i - 1]);
    const sweepRad = Math.max(0, Math.PI * 2 - maxGap);
    if (sweepRad < Math.PI * 0.45) continue;

    const axisPoint: Vec3 = [
      e1[0] * cx + e2[0] * cy,
      e1[1] * cx + e2[1] * cy,
      e1[2] * cx + e2[2] * cy,
    ];
    const tn0 = triNorms[0];
    const s0 = dot3(tn0.mid, u);
    const rad0 = sub3(tn0.mid, [axisPoint[0] + u[0] * s0, axisPoint[1] + u[1] * s0, axisPoint[2] + u[2] * s0]);
    const isBore = dot3(tn0.n, rad0) < 0;

    cones.push({
      id: `cone:${cones.length}`,
      axisPoint,
      axisDir: u,
      sMin,
      sMax,
      rMin: rMinVal,
      rMax: rMaxVal,
      sweepRad,
      isFull: sweepRad >= (300 * Math.PI) / 180,
      isBore,
      faceIds: [fid],
    });
  }

  return cones;
}

export async function parseStepBuffer(raw: Uint8Array): Promise<RawMesh> {
  const occt = await getOcct();
  const isLarge = raw.byteLength > 750 * 1024;
  const isMedium = raw.byteLength > 250 * 1024;
  const linearDeflection = isLarge ? 0.002 : isMedium ? 0.0015 : 0.001;
  const angularDeflection = isLarge ? 0.25 : isMedium ? 0.20 : 0.12;

  const res = occt.ReadStepFile(raw, {
    linearUnit: 'millimeter',
    linearDeflectionType: 'bounding_box_ratio',
    linearDeflection,
    angularDeflection,
  });

  if (!res || !res.success || !Array.isArray(res.meshes) || res.meshes.length === 0) {
    throw new Error('Failed to parse STEP geometry');
  }

  let totalPos = 0;
  let totalIdx = 0;
  for (const m of res.meshes) {
    totalPos += m.attributes.position.array.length;
    totalIdx += m.index.array.length;
  }
  if (totalPos === 0 || totalIdx === 0) {
    throw new Error('The CAD shape has no triangulable faces');
  }

  const positions = new Float64Array(totalPos);
  const indices = new Uint32Array(totalIdx);
  const faces: Array<{ first: number; last: number }> = [];
  const faceBodyIds: number[] = [];

  let posOffset = 0;
  let idxOffset = 0;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  for (let meshIdx = 0; meshIdx < res.meshes.length; meshIdx++) {
    const m = res.meshes[meshIdx];
    const pArr = m.attributes.position.array;
    const iArr = m.index.array;
    const baseVertex = posOffset / 3;
    const baseTri = idxOffset / 3;

    for (let i = 0; i < pArr.length; i += 3) {
      const x = pArr[i];
      const y = pArr[i + 1];
      const z = pArr[i + 2];
      positions[posOffset + i] = x;
      positions[posOffset + i + 1] = y;
      positions[posOffset + i + 2] = z;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }

    for (let i = 0; i < iArr.length; i++) {
      indices[idxOffset + i] = baseVertex + iArr[i];
    }

    if (Array.isArray(m.brep_faces) && m.brep_faces.length > 0) {
      for (const bf of m.brep_faces) {
        faces.push({ first: baseTri + bf.first, last: baseTri + bf.last });
        faceBodyIds.push(meshIdx);
      }
    } else {
      faces.push({ first: baseTri, last: baseTri + iArr.length / 3 - 1 });
      faceBodyIds.push(meshIdx);
    }

    posOffset += pArr.length;
    idxOffset += iArr.length;
  }

  const cylinders = extractCylinderFeatures(positions, indices, faces);
  const cones = extractConeFeatures(positions, indices, faces);
  const maxSpan = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1);
  const deflectionMm = Math.max(0.04, Math.min(0.18, maxSpan * linearDeflection));

  return {
    positions,
    indices,
    faces,
    faceBodyIds,
    bodyCount: res.meshes.length,
    bounds: [minX, minY, minZ, maxX, maxY, maxZ],
    cylinders,
    cones,
    deflectionMm,
  };
}

function triangleNormal(
  pos: Float64Array | number[],
  idx: Uint32Array | number[],
  t: number
): Vec3 | null {
  const i0 = idx[t * 3] * 3;
  const i1 = idx[t * 3 + 1] * 3;
  const i2 = idx[t * 3 + 2] * 3;
  const a: Vec3 = [pos[i0], pos[i0 + 1], pos[i0 + 2]];
  const b: Vec3 = [pos[i1], pos[i1 + 1], pos[i1 + 2]];
  const c: Vec3 = [pos[i2], pos[i2 + 1], pos[i2 + 2]];
  const cr = cross3(sub3(b, a), sub3(c, a));
  const len = norm3(cr);
  if (len <= 1e-12) return null;
  return [cr[0] / len, cr[1] / len, cr[2] / len];
}

export function computeTeachingBounds(raw: RawMesh, teaching: TeachingFrame): Bounds6 {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const p = raw.positions;
  for (let i = 0; i < p.length; i += 3) {
    const [x, y, z] = worldToTeaching([p[i], p[i + 1], p[i + 2]], teaching);
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  return [minX, minY, minZ, maxX, maxY, maxZ];
}

export function triangulateInTeachingFrame(raw: RawMesh, teaching: TeachingFrame): MeshData {
  const positions = new Array<number>(raw.positions.length);
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  for (let i = 0; i < raw.positions.length; i += 3) {
    const [x, y, z] = worldToTeaching(
      [raw.positions[i], raw.positions[i + 1], raw.positions[i + 2]],
      teaching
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

  const indices = Array.from(raw.indices);
  const faces: MeshFaceInfo[] = [];

  for (let fid = 0; fid < raw.faces.length; fid++) {
    const f = raw.faces[fid];
    const count = f.last - f.first + 1;
    let refNormal: Vec3 | null = null;
    let planar = true;
    for (let t = f.first; t <= f.last; t++) {
      const n = triangleNormal(raw.positions, raw.indices, t);
      if (!n) continue;
      if (!refNormal) {
        refNormal = n;
      } else if (dot3(refNormal, n) < 0.9998) {
        planar = false;
        break;
      }
    }
    const planarNormal =
      planar && refNormal ? dirWorldToTeaching(refNormal, teaching) : null;
    faces.push({
      id: fid,
      first_triangle: f.first,
      triangle_count: count,
      planar_normal: planarNormal,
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
