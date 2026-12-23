import type { RawMesh } from './stepLoader.ts';
import type { Bounds6, OrientationCandidate, TeachingFrame, Vec3 } from './types.ts';
import {
  add3,
  cross3,
  dot3,
  mul3,
  negate3,
  norm3,
  normalize3,
  sub3,
  teachingFrameFromReferences,
} from './frames.ts';

interface PlanarCluster {
  normal: Vec3;
  area: number;
  faceCount: number;
  centroid: Vec3;
  isCanonical: boolean;
}

function isCanonicalDir(v: Vec3, cosTol = 0.9994): boolean {
  const ax = Math.abs(v[0]);
  const ay = Math.abs(v[1]);
  const az = Math.abs(v[2]);
  return Math.max(ax, ay, az) >= cosTol;
}

function canonicalVecKey(v: Vec3): string {
  // Quantize to ~1.5° grid for deduplication
  return `${Math.round(v[0] * 40)},${Math.round(v[1] * 40)},${Math.round(v[2] * 40)}`;
}

function jacobiEigenvectors3x3(
  m: [number, number, number, number, number, number]
): Array<{ val: number; vec: Vec3 }> {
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

  for (let iter = 0; iter < 20; iter++) {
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
    if (maxVal <= 1e-12 * Math.max(1, trace)) break;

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

  return [0, 1, 2]
    .map((idx) => ({
      val: Math.max(0, a[idx][idx]),
      vec: normalize3([v[0][idx], v[1][idx], v[2][idx]]),
    }))
    .sort((x, y) => y.val - x.val);
}

function analyzeMeshGeometry(raw: RawMesh): {
  planarClusters: PlanarCluster[];
  pcaModes: Array<{ val: number; vec: Vec3; distinct: boolean }>;
  triSamples: Array<{ n: Vec3; area: number; cent: Vec3; faceId: number }>;
  totalArea: number;
  center: Vec3;
} {
  const pos = raw.positions;
  const idx = raw.indices;
  const triCount = idx.length / 3;
  const center: Vec3 = [
    (raw.bounds[0] + raw.bounds[3]) * 0.5,
    (raw.bounds[1] + raw.bounds[4]) * 0.5,
    (raw.bounds[2] + raw.bounds[5]) * 0.5,
  ];

  const planarClusters: PlanarCluster[] = [];
  const triSamples: Array<{ n: Vec3; area: number; cent: Vec3; faceId: number }> = [];
  const sampleStride = Math.max(1, Math.floor(triCount / 2200));

  let m00 = 0, m01 = 0, m02 = 0, m11 = 0, m12 = 0, m22 = 0;
  let totalArea = 0;

  for (let fid = 0; fid < raw.faces.length; fid++) {
    const f = raw.faces[fid];
    let fArea = 0;
    let fCx = 0, fCy = 0, fCz = 0;
    let refN: Vec3 | null = null;
    let isPlanar = true;

    for (let t = f.first; t <= f.last && t < triCount; t++) {
      const i0 = idx[t * 3] * 3;
      const i1 = idx[t * 3 + 1] * 3;
      const i2 = idx[t * 3 + 2] * 3;
      const a: Vec3 = [pos[i0], pos[i0 + 1], pos[i0 + 2]];
      const b: Vec3 = [pos[i1], pos[i1 + 1], pos[i1 + 2]];
      const c: Vec3 = [pos[i2], pos[i2 + 1], pos[i2 + 2]];
      const cr = cross3(sub3(b, a), sub3(c, a));
      const area2 = norm3(cr);
      if (area2 <= 1e-10) continue;
      const area = area2 * 0.5;
      const n: Vec3 = [cr[0] / area2, cr[1] / area2, cr[2] / area2];
      const cent: Vec3 = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];

      totalArea += area;
      fArea += area;
      fCx += cent[0] * area;
      fCy += cent[1] * area;
      fCz += cent[2] * area;

      const dx = cent[0] - center[0];
      const dy = cent[1] - center[1];
      const dz = cent[2] - center[2];
      m00 += area * dx * dx;
      m01 += area * dx * dy;
      m02 += area * dx * dz;
      m11 += area * dy * dy;
      m12 += area * dy * dz;
      m22 += area * dz * dz;

      if (t % sampleStride === 0) {
        triSamples.push({ n, area, cent, faceId: fid });
      }

      if (!refN) {
        refN = n;
      } else if (dot3(refN, n) < 0.998) {
        isPlanar = false;
      }
    }

    if (isPlanar && refN && fArea > 1e-3) {
      const fCent: Vec3 = [fCx / fArea, fCy / fArea, fCz / fArea];
      let matched = false;
      for (const cl of planarClusters) {
        if (dot3(cl.normal, refN) >= 0.9975) {
          const sumA = cl.area + fArea;
          cl.centroid = [
            (cl.centroid[0] * cl.area + fCent[0] * fArea) / sumA,
            (cl.centroid[1] * cl.area + fCent[1] * fArea) / sumA,
            (cl.centroid[2] * cl.area + fCent[2] * fArea) / sumA,
          ];
          cl.normal = normalize3(add3(mul3(cl.normal, cl.area), mul3(refN, fArea)));
          cl.area = sumA;
          cl.faceCount += 1;
          cl.isCanonical = isCanonicalDir(cl.normal);
          matched = true;
          break;
        }
      }
      if (!matched) {
        planarClusters.push({
          normal: refN,
          area: fArea,
          faceCount: 1,
          centroid: fCent,
          isCanonical: isCanonicalDir(refN),
        });
      }
    }
  }

  planarClusters.sort((a, b) => b.area - a.area);
  const rawModes =
    totalArea > 1e-6
      ? jacobiEigenvectors3x3([m00, m01, m02, m11, m12, m22])
      : [
          { val: 3, vec: [1, 0, 0] as Vec3 },
          { val: 2, vec: [0, 1, 0] as Vec3 },
          { val: 1, vec: [0, 0, 1] as Vec3 },
        ];
  const pcaModes = rawModes.map((mode, idx) => {
    const prevDiff = idx === 0 ? 1 : Math.abs(rawModes[idx - 1].val - mode.val) / Math.max(rawModes[idx - 1].val, 1e-6);
    const nextDiff =
      idx === rawModes.length - 1 ? 1 : Math.abs(mode.val - rawModes[idx + 1].val) / Math.max(mode.val, 1e-6);
    return { ...mode, distinct: Math.min(prevDiff, nextDiff) > 0.08 };
  });

  return { planarClusters, pcaModes, triSamples, totalArea, center };
}

function projectBoundsAndMetrics(
  raw: RawMesh,
  tf: TeachingFrame,
  triSamples: Array<{ n: Vec3; area: number; cent: Vec3; faceId: number }>,
  planarClusters: PlanarCluster[],
  totalArea: number
) {
  const pos = raw.positions;
  const stride = Math.max(1, Math.floor((pos.length / 3) / 1800)) * 3;
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;

  const samplePts2D: Array<[number, number, number]> = [];
  for (let i = 0; i < pos.length; i += stride) {
    const dx = pos[i] - tf.origin[0];
    const dy = pos[i + 1] - tf.origin[1];
    const dz = pos[i + 2] - tf.origin[2];
    const x = dx * tf.x_axis[0] + dy * tf.x_axis[1] + dz * tf.x_axis[2];
    const y = dx * tf.y_axis[0] + dy * tf.y_axis[1] + dz * tf.y_axis[2];
    const z = dx * tf.z_axis[0] + dy * tf.z_axis[1] + dz * tf.z_axis[2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    samplePts2D.push([x, y, z]);
  }

  const width = Math.max(1e-3, maxX - minX);
  const height = Math.max(1e-3, maxY - minY);
  const depth = Math.max(1e-3, maxZ - minZ);
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;

  // 1. Front-facing visible area & distinct front-facing face count
  let visibleArea = 0;
  let orthoAlignedArea = 0;
  let sampleAreaSum = 0;
  const frontFaces = new Set<number>();

  for (const ts of triSamples) {
    sampleAreaSum += ts.area;
    const dz = dot3(ts.n, tf.z_axis); // z_axis == front (+view direction toward viewer)
    if (dz > 0.08) {
      visibleArea += ts.area * dz;
      frontFaces.add(ts.faceId);
    }
    const dx = Math.abs(dot3(ts.n, tf.x_axis));
    const dy = Math.abs(dot3(ts.n, tf.y_axis));
    const az = Math.abs(dz);
    // Planar face perpendicular or parallel to view plane reduces foreshortening
    if (az > 0.99 || dx > 0.99 || dy > 0.99) {
      orthoAlignedArea += ts.area;
    }
  }

  const visibleRatio = visibleArea / Math.max(1e-6, sampleAreaSum);
  const orthoRatio = orthoAlignedArea / Math.max(1e-6, sampleAreaSum);

  // 2. Cylinder & bore legibility score
  let cylScore = 0;
  let axialBoresFront = 0;
  let axialBoresBack = 0;
  let perpCylinders = 0;
  let obliqueCylinders = 0;

  for (const cyl of raw.cylinders) {
    const len = Math.max(0.1, cyl.sMax - cyl.sMin);
    const axisZ = Math.abs(dot3(cyl.axisDir, tf.z_axis));
    const weight = Math.min(4, Math.max(0.5, (cyl.radius * 0.1 + len * 0.04) * (cyl.isBore ? 1.35 : 1.0)));

    if (axisZ < 0.04) {
      // Cylinder axis parallel to projection plane -> clean true length / rectangular side silhouette
      const axisX = Math.abs(dot3(cyl.axisDir, tf.x_axis));
      const axisY = Math.abs(dot3(cyl.axisDir, tf.y_axis));
      const orthoBonus = Math.max(axisX, axisY) > 0.985 ? 1.2 : 0.75;
      const elongatedBonus = len >= cyl.radius * 1.3 ? 1.45 : 0.7;
      cylScore += weight * orthoBonus * elongatedBonus;
      perpCylinders++;
    } else if (axisZ > 0.985) {
      // Axial view -> true circles (great for plates with bores, weaker for long shafts)
      const midS = (cyl.sMin + cyl.sMax) * 0.5;
      const midPt = add3(cyl.axisPoint, mul3(cyl.axisDir, midS));
      const zRel = dot3(sub3(midPt, tf.origin), tf.z_axis);
      const isFrontSide = zRel >= -depth * 0.08;
      if (cyl.isBore) {
        if (isFrontSide) axialBoresFront++;
        else axialBoresBack++;
        cylScore += weight * (isFrontSide ? 1.25 : 0.45);
      } else {
        cylScore += weight * (len < cyl.radius * 1.4 ? 1.0 : 0.35);
      }
    } else {
      // Oblique foreshortened cylinder -> penalty unless compensated
      cylScore -= weight * 0.55;
      obliqueCylinders++;
    }
  }

  // 3. Bilateral X-symmetry & Y-symmetry score (fast quantile check on vertex cloud)
  let symHits = 0;
  const diag = Math.max(1, Math.hypot(width, height, depth));
  const symTol = diag * 0.04;
  const maxCheck = Math.min(samplePts2D.length, 240);
  const step = Math.max(1, Math.floor(samplePts2D.length / maxCheck));
  let checked = 0;
  for (let i = 0; i < samplePts2D.length; i += step) {
    const [px, py, pz] = samplePts2D[i];
    const mx = 2 * cx - px;
    let found = false;
    for (let j = 0; j < samplePts2D.length; j += step) {
      const q = samplePts2D[j];
      if (Math.abs(q[0] - mx) <= symTol && Math.abs(q[1] - py) <= symTol && Math.abs(q[2] - pz) <= symTol * 1.5) {
        found = true;
        break;
      }
    }
    if (found) symHits++;
    checked++;
  }
  const symmetryScore = checked > 0 ? symHits / checked : 0;

  // 4. Silhouette footprint & anti-end-on balance
  const areaXY = width * height;
  const maxFaceArea = Math.max(width * height, width * depth, height * depth, 1e-3);
  const footprintRatio = areaXY / maxFaceArea; // 1.0 when viewing the broadest side
  const landscapeScore = width >= height * 0.85 ? 1.0 : 0.72;
  const endOnPenalty = depth > Math.max(width, height) * 1.65 ? (depth / Math.max(width, height)) * 0.65 : 0;

  // 5. Planar face facing count + front-heavy mass balance (heavier base toward bottom -y_axis)
  let bottomMassWeight = 0;
  let topMassWeight = 0;
  for (const ts of triSamples) {
    const yRel = dot3(sub3(ts.cent, tf.origin), tf.y_axis) - cy;
    if (yRel < 0) bottomMassWeight += ts.area;
    else topMassWeight += ts.area;
  }
  const uprightStability = bottomMassWeight >= topMassWeight * 0.9 ? 1.0 : 0.82;

  // Alignment with major planar face normal (canonical vs genuine non-canonical inclined faces)
  let directCanonicalPlanarArea = 0;
  let directObliquePlanarArea = 0;
  for (const cl of planarClusters) {
    if (dot3(cl.normal, tf.z_axis) > 0.996) {
      if (cl.isCanonical) directCanonicalPlanarArea += cl.area;
      else directObliquePlanarArea += cl.area;
    }
  }
  const canonicalMatchRatio = directCanonicalPlanarArea / Math.max(1e-6, totalArea);
  const obliqueMatchRatio = directObliquePlanarArea / Math.max(1e-6, totalArea);
  const isCanonicalView = isCanonicalDir(tf.z_axis);

  const score =
    visibleRatio * 24 +
    orthoRatio * 22 +
    footprintRatio * 20 +
    landscapeScore * 7 +
    uprightStability * 5 +
    symmetryScore * 10 +
    cylScore * 4.5 +
    canonicalMatchRatio * 12 +
    obliqueMatchRatio * 28 +
    (isCanonicalView ? 6.5 : directObliquePlanarArea > 0 ? 0 : -4.0) +
    Math.min(12, frontFaces.size * 0.8) +
    axialBoresFront * 2.5 -
    axialBoresBack * 1.5 -
    obliqueCylinders * 2.0 -
    endOnPenalty * 14;

  return {
    score,
    width,
    height,
    depth,
    orthoRatio,
    footprintRatio,
    symmetryScore,
    visibleRatio,
    frontFaceCount: frontFaces.size,
    axialBoresFront,
    perpCylinders,
    obliqueCylinders,
  };
}

function chooseBestUpForFront(
  front: Vec3,
  upCandidates: Vec3[],
  raw: RawMesh,
  triSamples: Array<{ n: Vec3; area: number; cent: Vec3; faceId: number }>,
  planarClusters: PlanarCluster[],
  totalArea: number,
  origin: Vec3
): { up: Vec3; tf: TeachingFrame; metrics: ReturnType<typeof projectBoundsAndMetrics> } {
  let best: { up: Vec3; tf: TeachingFrame; metrics: ReturnType<typeof projectBoundsAndMetrics>; upScore: number } | null = null;
  const seen = new Set<string>();

  for (const rawUp of upCandidates) {
    const uNorm = normalize3(rawUp);
    const proj = dot3(uNorm, front);
    const ortho = sub3(uNorm, mul3(front, proj));
    if (norm3(ortho) < 0.15) continue;
    const upVec = normalize3(ortho);
    const k = canonicalVecKey(upVec);
    if (seen.has(k)) continue;
    seen.add(k);

    const tf = teachingFrameFromReferences(front, upVec, origin);
    const m = projectBoundsAndMetrics(raw, tf, triSamples, planarClusters, totalArea);
    // Prefer horizontal landscape span + exact orthogonal up alignment so rectangular edges never tilt by a few degrees
    const upCanonicalBonus = isCanonicalDir(upVec) ? 9.0 : 0;
    const upScore = m.score + (m.width >= m.height ? 4 : 0) + upCanonicalBonus;
    if (!best || upScore > best.upScore) {
      best = { up: upVec, tf, metrics: m, upScore };
    }
  }

  if (best) return best;
  const fallbackUp: Vec3 = Math.abs(front[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1];
  const tf = teachingFrameFromReferences(front, fallbackUp, origin);
  return {
    up: tf.y_axis,
    tf,
    metrics: projectBoundsAndMetrics(raw, tf, triSamples, planarClusters, totalArea),
  };
}

function buildDescription(
  front: Vec3,
  isCanonical: boolean,
  m: ReturnType<typeof projectBoundsAndMetrics>,
  raw: RawMesh
): { label: string; rationale: string; tags: string[] } {
  const tags: string[] = [];
  if (!isCanonical) tags.push('Non canonica');
  if (m.symmetryScore >= 0.72) tags.push('Simmetria');
  if (m.perpCylinders > 0) tags.push('Profilo cilindrico');
  if (m.axialBoresFront > 0) tags.push('Fori in vera grandezza');

  if (!isCanonical) {
    const angleDeg = Math.round(
      (Math.acos(Math.min(1, Math.max(Math.abs(front[0]), Math.abs(front[1]), Math.abs(front[2])))) * 180) / Math.PI
    );
    if (angleDeg <= 8) {
      return {
        label: 'Vista ortogonale alternativa',
        rationale: 'Offre un punto di vista complementare sui dettagli e sulle cavità del modello',
        tags,
      };
    }
    if (m.axialBoresFront > 0) {
      return {
        label: `Piano inclinato ${angleDeg}° (non canonica)`,
        rationale: `Allinea ${m.axialBoresFront} fori/superfici inclinate per una lettura circolare senza scorci`,
        tags,
      };
    }
    return {
      label: `Orientamento obliquo ${angleDeg}° (non canonica)`,
      rationale: 'Vista normale al piano inclinato dominante per ridurre le deformazioni prospettiche',
      tags,
    };
  }

  const outerLongCyls = raw.cylinders.filter(
    (c) => !c.isBore && c.sMax - c.sMin > c.radius * 1.4 && Math.abs(dot3(c.axisDir, front)) < 0.05
  );
  const isTurnedOrCylindricalBody =
    outerLongCyls.length >= 2 || (outerLongCyls.length === 1 && m.orthoRatio < 0.78);

  if (m.perpCylinders > 0 && isTurnedOrCylindricalBody) {
    return {
      label: 'Vista longitudinale principale',
      rationale: 'Mostra l’asse di rivoluzione orizzontale, i gradini e le lavorazioni assiali',
      tags,
    };
  }

  if (m.axialBoresFront >= 2) {
    return {
      label: 'Vista frontale su forature',
      rationale: `Espone frontalmente ${m.axialBoresFront} fori in vera grandezza e il contorno principale`,
      tags,
    };
  }

  if (m.footprintRatio >= 0.82 && m.orthoRatio >= 0.75) {
    return {
      label: 'Vista principale di massima chiarezza',
      rationale: 'Massimizza l’estensione utile e riduce gli spigoli nascosti sovrapposti',
      tags,
    };
  }

  return {
    label: 'Vista ortogonale alternativa',
    rationale: 'Offre un punto di vista complementare sui dettagli e sulle cavità del modello',
    tags,
  };
}

export function adviseOrientations(raw: RawMesh, bounds?: Bounds6, orthogonalOnly = false): OrientationCandidate[] {
  const b = bounds ?? raw.bounds;
  const origin: Vec3 = [(b[0] + b[3]) * 0.5, (b[1] + b[4]) * 0.5, (b[2] + b[5]) * 0.5];
  const { planarClusters, pcaModes, triSamples, totalArea } = analyzeMeshGeometry(raw);
  const angleFromCanonical = (v: Vec3) =>
    (Math.acos(Math.min(1, Math.max(Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2])))) * 180) / Math.PI;
  const isSignificantObliqueCyl = (c: { axisDir: Vec3; sMax: number; sMin: number; radius: number; isBore: boolean }) =>
    !isCanonicalDir(c.axisDir) && angleFromCanonical(c.axisDir) > 8 && (c.isBore || c.sMax - c.sMin > c.radius * 0.8);
  const hasObliqueAxis = raw.cylinders.some(isSignificantObliqueCyl);
  const alignsWithObliqueAxis = (n: Vec3) =>
    raw.cylinders.some((c) => isSignificantObliqueCyl(c) && Math.abs(dot3(c.axisDir, n)) > 0.985);
  const significantObliqueClusters = planarClusters.filter(
    (cl) =>
      !cl.isCanonical &&
      angleFromCanonical(cl.normal) > 8 &&
      (cl.area >= totalArea * 0.08 || (cl.area >= totalArea * 0.025 && alignsWithObliqueAxis(cl.normal)))
  );

  // Collect candidate front vectors (canonical + genuine non-canonical planar/PCA/cylinder axes)
  const frontPool: Array<{ dir: Vec3; prior: number }> = [];
  const canonicalAxes: Vec3[] = [
    [0, 0, 1],
    [0, -1, 0],
    [1, 0, 0],
    [0, 1, 0],
    [-1, 0, 0],
    [0, 0, -1],
  ];
  for (const ax of canonicalAxes) {
    frontPool.push({ dir: ax, prior: 1 });
  }

  // The six inspector presets share a vertical axis for every quarter turn.
  // Keep geometry-driven proposals available to callers requesting advice.
  if (orthogonalOnly) {
    // STEP files can be Z-up. Use a repeated pattern of vertical bores
    // as a datum, never the slightly inclined normals of drafted faces.
    const bores = raw.cylinders.filter(c=>c.isBore && c.isFull);
    const zUp = bores.length >= 3 && bores.filter(c=>Math.abs(c.axisDir[2])>.999999).length > bores.length/2;
    return canonicalAxes.map((front): OrientationCandidate => {
      const up: Vec3 = zUp
        ? (front[2] ? [0,front[2],0] : [0,0,1])
        : (front[1] ? [0, 0, -front[1]] : [0, 1, 0]);
      const { metrics } = chooseBestUpForFront(front, [up], raw, triSamples, planarClusters, totalArea, origin);
      const desc = buildDescription(front, true, metrics, raw);
      return { id: '', label: desc.label, rationale: desc.rationale, front, up, origin,
        isCanonical: true, classification: 'AUTO_SUGGESTED_VIEW', score: Number(metrics.score.toFixed(2)), tags: desc.tags };
    }).sort((a,b) => b.score - a.score).map((c,i) => ({...c, id: 'cand-' + (i+1)}));
  }

  // Dominant planar face normals (both canonical & genuine non-canonical — ignore small edge chamfers < 8% unless axis-aligned)
  for (const cl of planarClusters.slice(0, 14)) {
    const areaFrac = cl.area / Math.max(1e-6, totalArea);
    if (!cl.isCanonical && areaFrac < 0.08 && !(areaFrac >= 0.025 && alignsWithObliqueAxis(cl.normal))) continue;
    const prior = (cl.isCanonical ? 1.5 : 3.0) + areaFrac * 10;
    frontPool.push({ dir: cl.normal, prior });
    frontPool.push({ dir: negate3(cl.normal), prior: prior * 0.9 });
  }

  // Non-degenerate PCA principal directions (only when genuine dominant oblique geometry exists)
  for (const mode of pcaModes) {
    if (!isCanonicalDir(mode.vec) && mode.distinct && (significantObliqueClusters.length > 0 || hasObliqueAxis)) {
      frontPool.push({ dir: mode.vec, prior: 2.4 });
      frontPool.push({ dir: negate3(mode.vec), prior: 2.2 });
    }
  }

  // Cylinder/cone axes and perpendicular side directions (avoid arbitrary cross products when cylinder axis is canonical)
  for (const cyl of raw.cylinders.slice(0, 8)) {
    frontPool.push({ dir: cyl.axisDir, prior: 1.8 });
    frontPool.push({ dir: negate3(cyl.axisDir), prior: 1.7 });
    for (const cl of planarClusters.slice(0, 4)) {
      if (isCanonicalDir(cyl.axisDir) && cl.isCanonical) continue;
      const cr = cross3(cyl.axisDir, cl.normal);
      if (norm3(cr) > 0.2) {
        const side = normalize3(cr);
        if (!isCanonicalDir(side) && !cl.isCanonical) {
          frontPool.push({ dir: side, prior: 2.5 });
          frontPool.push({ dir: negate3(side), prior: 2.3 });
        }
      }
    }
  }

  // Deduplicate candidate front vectors
  const dedupFronts: Array<{ dir: Vec3; prior: number; isCanonical: boolean }> = [];
  frontPool.sort((a, b) => b.prior - a.prior);
  for (const item of frontPool) {
    const d = normalize3(item.dir);
    if (dedupFronts.some((existing) => dot3(existing.dir, d) > 0.994)) continue;
    dedupFronts.push({ dir: d, prior: item.prior, isCanonical: isCanonicalDir(d) });
    if (dedupFronts.length >= 20) break;
  }

  // Up vector pool from geometry + canonical world axes
  const upPool: Vec3[] = [
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
    [1, 0, 0],
    [-1, 0, 0],
  ];
  for (const cl of planarClusters.slice(0, 6)) {
    upPool.push(cl.normal, negate3(cl.normal));
  }
  for (const mode of pcaModes) {
    if (mode.distinct) upPool.push(mode.vec, negate3(mode.vec));
  }
  for (const cyl of raw.cylinders.slice(0, 4)) {
    upPool.push(cyl.axisDir, negate3(cyl.axisDir));
  }

  const evaluated: OrientationCandidate[] = [];
  const seenFrames = new Set<string>();

  for (const cand of dedupFronts) {
    const res = chooseBestUpForFront(cand.dir, upPool, raw, triSamples, planarClusters, totalArea, origin);
    const key = `${canonicalVecKey(res.tf.z_axis)}|${canonicalVecKey(res.tf.y_axis)}`;
    if (seenFrames.has(key)) continue;
    seenFrames.add(key);

    const desc = buildDescription(res.tf.z_axis, cand.isCanonical, res.metrics, raw);
    evaluated.push({
      id: `cand-${evaluated.length + 1}`,
      label: desc.label,
      rationale: desc.rationale,
      front: res.tf.z_axis,
      up: res.up,
      origin,
      isCanonical: cand.isCanonical,
      classification: 'AUTO_SUGGESTED_VIEW',
      score: Number(res.metrics.score.toFixed(2)),
      tags: desc.tags,
    });
  }

  // Sort strictly by representative geometric score descending, then prioritize non-duplicate diverse set
  evaluated.sort((a, b) => b.score - a.score);

  // Filter out near-canonical micro-tilts (<= 8°) unless backed by an actual oblique cylinder/cone axis.
  // Prevents draft/chamfer faces from producing confusing "Orientamento obliquo 4° (non canonica)" suggestions.
  const angleFromCanonicalDeg = (v: Vec3) =>
    (Math.acos(Math.min(1, Math.max(Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2])))) * 180) / Math.PI;
  const meaningfulEvaluated = evaluated.filter((cand) => {
    if (cand.isCanonical) return true;
    const tilt = angleFromCanonicalDeg(cand.front);
    if (tilt > 8) return true;
    return alignsWithObliqueAxis(cand.front);
  });
  const rankPool = meaningfulEvaluated.length > 0 ? meaningfulEvaluated : evaluated;

  const selected: OrientationCandidate[] = [];
  for (const cand of rankPool) {
    // Avoid near-opposite back-faces crowding top slots unless needed
    const hasFront = selected.some((s) => dot3(s.front, cand.front) < -0.99 && Math.abs(s.score - cand.score) < 6);
    if (hasFront && selected.length < 4 && rankPool.length > 5) continue;
    selected.push(cand);
    if (selected.length >= 6) break;
  }

  // Guarantee that if a genuine non-canonical candidate exists (> 8° or aligned with an oblique bore axis), it stays accessible in the ranked list
  const hasNonCanonical = selected.some((s) => !s.isCanonical);
  if (!hasNonCanonical) {
    const bestOblique = rankPool.find(
      (e) => !e.isCanonical && (angleFromCanonicalDeg(e.front) > 8 || alignsWithObliqueAxis(e.front)) && e.score > (rankPool[0]?.score ?? 0) - 22
    );
    if (bestOblique) {
      if (selected.length >= 6) selected[selected.length - 1] = bestOblique;
      else selected.push(bestOblique);
    }
  }

  return selected.map((c, idx) => ({ ...c, id: `cand-${idx + 1}` }));
}
