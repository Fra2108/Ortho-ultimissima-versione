import type { Bounds6, TeachingFrame, Vec3 } from '../types.ts';
import type { ConeFeature, CylinderFeature, RawMesh } from '../stepLoader.ts';
import type { BrepAnalysisResult } from '../brepAnalysis.ts';
import type { ProjectionTolerances } from '../tolerances.ts';
import { add3, cross3, dirWorldToTeaching, dot3, mul3, norm3, sub3, worldToTeaching } from '../frames.ts';
import type {
  ReferenceAxis3D,
  ReferenceAxisKind,
  ReferenceAxisPriority,
  ReferencePoint3D,
} from './referenceTypes.ts';

function canonicalUnitDir(d: Vec3): Vec3 {
  const n = norm3(d);
  if (n <= 1e-12) return [0, 0, 1];
  let u: Vec3 = [d[0] / n, d[1] / n, d[2] / n];
  if (
    u[0] < -1e-6 ||
    (Math.abs(u[0]) <= 1e-6 && u[1] < -1e-6) ||
    (Math.abs(u[0]) <= 1e-6 && Math.abs(u[1]) <= 1e-6 && u[2] < 0)
  ) {
    u = [-u[0], -u[1], -u[2]];
  }
  return u;
}

function closestPointOnLineToOrigin(origin: Vec3, dir: Vec3): Vec3 {
  const t = dot3(origin, dir);
  return sub3(origin, mul3(dir, t));
}

function parallelLineDistance(p1: Vec3, d1: Vec3, p2: Vec3): number {
  return norm3(cross3(sub3(p2, p1), d1));
}

function describeAxisDirection(dir: Vec3): string {
  const ax = Math.abs(dir[0]);
  const ay = Math.abs(dir[1]);
  const az = Math.abs(dir[2]);
  if (az >= 0.996) return 'parallela a Z';
  if (ay >= 0.996) return 'parallela a Y';
  if (ax >= 0.996) return 'parallela a X';
  const pitch = Math.round((Math.asin(Math.max(-1, Math.min(1, ay))) * 180) / Math.PI);
  return `inclinata (${pitch}°)`;
}

function computeDisplaySegment(
  origin: Vec3,
  dir: Vec3,
  bounds: Bounds6,
  featureSMin: number,
  featureSMax: number,
  isGlobal = false
): [Vec3, Vec3] {
  const spanX = bounds[3] - bounds[0];
  const spanY = bounds[4] - bounds[1];
  const spanZ = bounds[5] - bounds[2];
  const diag = Math.max(10, Math.hypot(spanX, spanY, spanZ));
  const overshoot = Math.max(4, Math.min(18, diag * 0.085));

  if (isGlobal) {
    const halfSpan = Math.max(spanX, spanY, spanZ) * 0.62 + overshoot;
    const center: Vec3 = [
      (bounds[0] + bounds[3]) * 0.5,
      (bounds[1] + bounds[4]) * 0.5,
      (bounds[2] + bounds[5]) * 0.5,
    ];
    const tC = dot3(sub3(center, origin), dir);
    const projC = add3(origin, mul3(dir, tC));
    return [sub3(projC, mul3(dir, halfSpan)), add3(projC, mul3(dir, halfSpan))];
  }

  let s0 = featureSMin;
  let s1 = featureSMax;
  if (!Number.isFinite(s0) || !Number.isFinite(s1) || Math.abs(s1 - s0) < 0.5) {
    // Fallback to intersection extent with model bounding box
    const corners: Vec3[] = [];
    for (const x of [bounds[0], bounds[3]]) {
      for (const y of [bounds[1], bounds[4]]) {
        for (const z of [bounds[2], bounds[5]]) {
          corners.push([x, y, z]);
        }
      }
    }
    const ts = corners.map((c) => dot3(sub3(c, origin), dir));
    s0 = Math.min(...ts);
    s1 = Math.max(...ts);
  }
  const lo = Math.min(s0, s1) - overshoot;
  const hi = Math.max(s0, s1) + overshoot;
  return [add3(origin, mul3(dir, lo)), add3(origin, mul3(dir, hi))];
}

interface RawAxisCandidate {
  id: string;
  kind: ReferenceAxisKind;
  origin: Vec3;
  direction: Vec3;
  sMin: number;
  sMax: number;
  sourceFaceIds: string[];
  sourceFeatureIds: string[];
  sourceSolidIds: string[];
  radius?: number;
  radii: number[];
  sweepRad: number;
  isBore: boolean;
  isFilletCandidate: boolean;
  isFull: boolean;
  isSlot: boolean;
  isCircularPattern: boolean;
  isGlobal: boolean;
  labelHint?: string;
}

/**
 * Computes axis tolerances derived from model bounds & OCCT tolerances.
 */
export function deriveAxisTolerances(bounds: Bounds6, tol?: ProjectionTolerances): {
  epsTheta: number;
  epsL: number;
} {
  const diag = Math.max(
    1,
    Math.hypot(bounds[3] - bounds[0], bounds[4] - bounds[1], bounds[5] - bounds[2])
  );
  const epsTheta = Math.max(1e-3, Math.sin((0.6 * Math.PI) / 180)); // ~0.6 deg parallelism
  const epsL = Math.max(0.05, Math.min(0.6, (tol?.eps_p ?? 0.05) * 2.5, diag * 0.004));
  return { epsTheta, epsL };
}

/**
 * Merges coaxial cylindrical, conical, counterbore, countersink, chamfer, and stepped shaft
 * references into ONE selectable ReferenceAxis3D while keeping all source IDs and radii.
 */
export function mergeCoaxialAxes(
  candidates: RawAxisCandidate[],
  epsTheta: number,
  epsL: number
): RawAxisCandidate[] {
  const merged: RawAxisCandidate[] = [];

  for (const cand of candidates) {
    if (cand.isGlobal) {
      merged.push({ ...cand, radii: [...cand.radii] });
      continue;
    }

    let match: RawAxisCandidate | null = null;
    for (const existing of merged) {
      if (existing.isGlobal) continue;
      // Do not merge a pure slot center with unrelated cylinders unless nearly identical axis & non-fillet
      if (existing.isSlot !== cand.isSlot) continue;
      const sinAng = norm3(cross3(existing.direction, cand.direction));
      if (sinAng > epsTheta) continue;
      const dist = parallelLineDistance(existing.origin, existing.direction, cand.origin);
      if (dist > epsL) continue;
      match = existing;
      break;
    }

    if (!match) {
      merged.push({
        ...cand,
        origin: closestPointOnLineToOrigin(cand.origin, cand.direction),
        sourceFaceIds: [...cand.sourceFaceIds],
        sourceFeatureIds: [...cand.sourceFeatureIds],
        sourceSolidIds: [...cand.sourceSolidIds],
        radii: [...cand.radii],
      });
      continue;
    }

    // Project candidate span [sMin, sMax] onto existing canonical axis direction
    const sign = dot3(match.direction, cand.direction) >= 0 ? 1 : -1;
    const baseShift = dot3(sub3(cand.origin, match.origin), match.direction);
    const cs0 = baseShift + sign * cand.sMin;
    const cs1 = baseShift + sign * cand.sMax;
    match.sMin = Math.min(match.sMin, cs0, cs1);
    match.sMax = Math.max(match.sMax, cs0, cs1);

    for (const f of cand.sourceFaceIds) {
      if (!match.sourceFaceIds.includes(f)) match.sourceFaceIds.push(f);
    }
    for (const f of cand.sourceFeatureIds) {
      if (!match.sourceFeatureIds.includes(f)) match.sourceFeatureIds.push(f);
    }
    for (const s of cand.sourceSolidIds) {
      if (!match.sourceSolidIds.includes(s)) match.sourceSolidIds.push(s);
    }
    for (const r of cand.radii) {
      if (!match.radii.some((er) => Math.abs(er - r) <= Math.max(0.05, r * 0.01))) {
        match.radii.push(r);
      }
    }
    match.radii.sort((a, b) => a - b);
    match.radius = match.radii.length > 0 ? match.radii[match.radii.length - 1] : match.radius;
    match.sweepRad = Math.max(match.sweepRad, cand.sweepRad);
    match.isFull = match.isFull || cand.isFull;
    match.isBore = match.isBore || cand.isBore;
    match.isFilletCandidate = match.isFilletCandidate && cand.isFilletCandidate;
    if (cand.kind === 'CONE' && match.kind === 'CYLINDER') {
      match.kind = 'HOLE';
    }
    if (cand.kind === 'CIRCULAR_PATTERN') {
      match.isCircularPattern = true;
    }
  }

  return merged;
}

function classifySingleCandidate(
  c: RawAxisCandidate,
  modelDiag: number,
  maxRadius: number
): { kind: ReferenceAxisKind; priority: ReferenceAxisPriority; label: string; detailLabel: string } {
  const dirDesc = describeAxisDirection(c.direction);
  const formatDiams = (radii: number[]) => {
    if (radii.length === 0) return '';
    if (radii.length === 1) return `Ø${Number((radii[0] * 2).toFixed(1))} mm`;
    const list = radii.slice(0, 4).map((r) => `Ø${Number((r * 2).toFixed(1))}`);
    return `${list.join(' / ')} mm`;
  };

  if (c.isGlobal) {
    return {
      kind: 'GLOBAL',
      priority: 'PRIMARY',
      label: c.labelHint ?? 'Asse di riferimento',
      detailLabel: `Riferimento cartesiano · Direzione ${dirDesc}`,
    };
  }

  if (c.isSlot) {
    return {
      kind: 'SLOT',
      priority: 'FUNCTIONAL',
      label: c.labelHint ?? 'Asse asola',
      detailLabel: `Asse di simmetria longitudinale · Direzione ${dirDesc}`,
    };
  }

  if (c.isCircularPattern) {
    return {
      kind: 'CIRCULAR_PATTERN',
      priority: 'PRIMARY',
      label: `Asse corona fori (${formatDiams(c.radii)})`,
      detailLabel: `Ripetizione circolare · Direzione ${dirDesc}`,
    };
  }

  // Classify fillets using topological flag + angular sweep (< 220° partial blend & non-bore) — NOT radius alone!
  const isPartialExternalTransition =
    !c.isBore && !c.isFull && c.sweepRad < Math.PI * 1.18 && c.radii.length === 1;
  if (c.isFilletCandidate || (isPartialExternalTransition && c.sweepRad <= Math.PI * 0.65)) {
    return {
      kind: 'FILLET',
      priority: 'AUXILIARY',
      label: c.radii.length ? `Asse raccordo R${Number(c.radii[0].toFixed(1))}` : 'Asse raccordo',
      detailLabel: `Superficie di transizione · Direzione ${dirDesc}`,
    };
  }

  // Multi-radius coaxial hole (counterbore / countersink / stepped)
  const isStepped = c.radii.length >= 2;
  const maxR = c.radii.length > 0 ? c.radii[c.radii.length - 1] : 0;
  const lengthMm = Math.abs(c.sMax - c.sMin);

  if (c.isBore) {
    if (isStepped) {
      return {
        kind: 'HOLE',
        priority: maxR >= maxRadius * 0.55 ? 'PRIMARY' : 'FUNCTIONAL',
        label: `Asse foro a gradini (${formatDiams(c.radii)})`,
        detailLabel: `${c.radii.length} diametri coassiali · ${dirDesc}`,
      };
    }
    return {
      kind: 'HOLE',
      priority: maxR >= maxRadius * 0.6 ? 'PRIMARY' : 'FUNCTIONAL',
      label: c.radii.length ? `Asse foro (${formatDiams(c.radii)})` : 'Asse foro',
      detailLabel: `Foro interno · ${dirDesc}`,
    };
  }

  // External cylinder / cone / boss / shaft / main revolution surface
  if (c.kind === 'CONE') {
    return {
      kind: 'CONE',
      priority: maxR >= maxRadius * 0.45 ? 'PRIMARY' : 'FUNCTIONAL',
      label: c.radii.length ? `Asse cono (${formatDiams(c.radii)})` : 'Asse cono',
      detailLabel: `Superficie conica · ${dirDesc}`,
    };
  }

  const isMainRevolution =
    (c.isFull || c.sweepRad >= Math.PI * 1.45) &&
    (maxR >= maxRadius * 0.62 || (isStepped && maxR >= modelDiag * 0.14));
  if (isMainRevolution) {
    const isLongShaft = lengthMm > Math.max(1e-3, maxR * 3.0);
    const kind: ReferenceAxisKind = isLongShaft ? 'SHAFT' : 'BOSS';
    return {
      kind,
      priority: 'PRIMARY',
      label: isLongShaft
        ? `Asse albero principale (${formatDiams(c.radii)})`
        : `Asse mozzo / rivoluzione (${formatDiams(c.radii)})`,
      detailLabel: `${isStepped ? `${c.radii.length} diametri coassiali · ` : ''}${dirDesc}`,
    };
  }

  if (c.isFull || c.sweepRad >= Math.PI * 1.35) {
    return {
      kind: 'CYLINDER',
      priority: 'FUNCTIONAL',
      label: c.radii.length ? `Asse cilindro (${formatDiams(c.radii)})` : 'Asse cilindro',
      detailLabel: `Superficie cilindrica · ${dirDesc}`,
    };
  }

  // Remaining partial arcs (< 240° non-bore) — auxiliary unless spanning major part width
  if (lengthMm >= modelDiag * 0.25 && c.sweepRad >= Math.PI * 0.85) {
    return {
      kind: 'REVOLUTION',
      priority: 'FUNCTIONAL',
      label: c.radii.length ? `Asse superficie (${formatDiams(c.radii)})` : 'Asse di rivoluzione',
      detailLabel: `Superficie parziale · ${dirDesc}`,
    };
  }

  return {
    kind: 'AUXILIARY',
    priority: 'AUXILIARY',
    label: c.radii.length ? `Asse ausiliario (${formatDiams(c.radii)})` : 'Asse ausiliario',
    detailLabel: `Superficie secondaria · ${dirDesc}`,
  };
}

export function classifyReferenceAxes(
  merged: RawAxisCandidate[],
  bounds: Bounds6
): ReferenceAxis3D[] {
  const modelDiag = Math.max(
    1,
    Math.hypot(bounds[3] - bounds[0], bounds[4] - bounds[1], bounds[5] - bounds[2])
  );
  let maxRadius = 1;
  for (const c of merged) {
    if (c.isGlobal || c.isFilletCandidate) continue;
    for (const r of c.radii) {
      if (r > maxRadius) maxRadius = r;
    }
  }

  const results: ReferenceAxis3D[] = [];
  for (let i = 0; i < merged.length; i++) {
    const c = merged[i];
    const cls = classifySingleCandidate(c, modelDiag, maxRadius);
    const [displayStart, displayEnd] = computeDisplaySegment(
      c.origin,
      c.direction,
      bounds,
      c.sMin,
      c.sMax,
      c.isGlobal
    );
    const midS = Number.isFinite(c.sMin) && Number.isFinite(c.sMax) ? (c.sMin + c.sMax) * 0.5 : 0;
    const referencePoint = add3(c.origin, mul3(c.direction, midS));
    const priorityOrder: Record<ReferenceAxisPriority, number> = {
      PRIMARY: 0,
      FUNCTIONAL: 1,
      AUXILIARY: 2,
    };
    void priorityOrder;

    results.push({
      id: c.id,
      kind: cls.kind,
      priority: cls.priority,
      origin: c.origin,
      direction: c.direction,
      displayStart,
      displayEnd,
      sourceFaceIds: c.sourceFaceIds,
      sourceFeatureIds: c.sourceFeatureIds,
      sourceSolidIds: c.sourceSolidIds,
      ...(c.radius !== undefined ? { radius: Number(c.radius.toFixed(4)) } : {}),
      ...(c.radii.length > 0 ? { radii: c.radii.map((r) => Number(r.toFixed(4))) } : {}),
      lengthMm: Number(Math.abs(c.sMax - c.sMin).toFixed(3)),
      sweepRad: Number(c.sweepRad.toFixed(4)),
      isBore: c.isBore,
      referencePoint,
      label: cls.label,
      detailLabel: cls.detailLabel,
      selectable: true,
      visibleByDefault: cls.priority !== 'AUXILIARY',
    });
  }

  const rank: Record<ReferenceAxisPriority, number> = {
    PRIMARY: 0,
    FUNCTIONAL: 1,
    AUXILIARY: 2,
  };
  results.sort((a, b) => {
    const rDiff = rank[a.priority] - rank[b.priority];
    if (rDiff !== 0) return rDiff;
    const aGlobal = a.kind === 'GLOBAL' ? 1 : 0;
    const bGlobal = b.kind === 'GLOBAL' ? 1 : 0;
    if (aGlobal !== bGlobal) return aGlobal - bGlobal;
    return (b.radius ?? 0) - (a.radius ?? 0);
  });

  return results;
}

/**
 * Extracts all selectable ReferenceAxis3D entities from the imported B-Rep model,
 * transformed into TEACHING_FRAME (mm) so frontend raycasting, 3D overlays, and
 * plane construction share the exact same coordinate space as mesh.positions.
 */
export function extractReferenceAxes(params: {
  raw: RawMesh;
  brep?: BrepAnalysisResult | null;
  teaching: TeachingFrame;
  tol?: ProjectionTolerances;
  includeGlobalAxes?: boolean;
}): { axes: ReferenceAxis3D[]; points: ReferencePoint3D[] } {
  const { raw, brep, teaching, tol, includeGlobalAxes = true } = params;
  const filletFaceIds = brep?.filletFaceIds ?? new Set<number>();

  // Compute TEACHING_FRAME bounding box from raw.bounds corners
  const cornersW: Vec3[] = [];
  for (const x of [raw.bounds[0], raw.bounds[3]]) {
    for (const y of [raw.bounds[1], raw.bounds[4]]) {
      for (const z of [raw.bounds[2], raw.bounds[5]]) {
        cornersW.push(worldToTeaching([x, y, z], teaching));
      }
    }
  }
  const tBounds: Bounds6 = [
    Math.min(...cornersW.map((c) => c[0])),
    Math.min(...cornersW.map((c) => c[1])),
    Math.min(...cornersW.map((c) => c[2])),
    Math.max(...cornersW.map((c) => c[0])),
    Math.max(...cornersW.map((c) => c[1])),
    Math.max(...cornersW.map((c) => c[2])),
  ];

  const { epsTheta, epsL } = deriveAxisTolerances(tBounds, tol);
  const candidates: RawAxisCandidate[] = [];

  const toTeachingCylinderSpan = (feat: CylinderFeature | ConeFeature) => {
    const p0W = add3(feat.axisPoint, mul3(feat.axisDir, feat.sMin));
    const p1W = add3(feat.axisPoint, mul3(feat.axisDir, feat.sMax));
    const p0 = worldToTeaching(p0W, teaching);
    const p1 = worldToTeaching(p1W, teaching);
    const dirT = canonicalUnitDir(dirWorldToTeaching(feat.axisDir, teaching));
    const originT = closestPointOnLineToOrigin(p0, dirT);
    const s0 = dot3(sub3(p0, originT), dirT);
    const s1 = dot3(sub3(p1, originT), dirT);
    return {
      origin: originT,
      direction: dirT,
      sMin: Math.min(s0, s1),
      sMax: Math.max(s0, s1),
    };
  };

  for (let i = 0; i < (raw.cylinders ?? []).length; i++) {
    const cyl = raw.cylinders[i];
    const span = toTeachingCylinderSpan(cyl);
    const fids = cyl.faceIds ?? [];
    const bodyIds = Array.from(
      new Set(fids.map((fid) => String(raw.faceBodyIds?.[fid] ?? 0)))
    );
    const isFilletFace = fids.length > 0 && fids.every((fid) => filletFaceIds.has(fid));
    candidates.push({
      id: cyl.id ?? `axis_cyl_${i}`,
      kind: cyl.isBore ? 'HOLE' : 'CYLINDER',
      origin: span.origin,
      direction: span.direction,
      sMin: span.sMin,
      sMax: span.sMax,
      sourceFaceIds: fids.map(String),
      sourceFeatureIds: [cyl.id ?? `cyl:${i}`],
      sourceSolidIds: bodyIds.length ? bodyIds : ['0'],
      radius: cyl.radius,
      radii: [cyl.radius],
      sweepRad: cyl.sweepRad,
      isBore: Boolean(cyl.isBore),
      isFilletCandidate: isFilletFace,
      isFull: Boolean(cyl.isFull),
      isSlot: false,
      isCircularPattern: false,
      isGlobal: false,
    });
  }

  for (let i = 0; i < (raw.cones ?? []).length; i++) {
    const cone = raw.cones[i];
    const span = toTeachingCylinderSpan(cone);
    const fids = cone.faceIds ?? [];
    const bodyIds = Array.from(
      new Set(fids.map((fid) => String(raw.faceBodyIds?.[fid] ?? 0)))
    );
    const radii = [cone.rMin, cone.rMax].filter((r) => Number.isFinite(r) && r > 0.05);
    candidates.push({
      id: cone.id ?? `axis_cone_${i}`,
      kind: 'CONE',
      origin: span.origin,
      direction: span.direction,
      sMin: span.sMin,
      sMax: span.sMax,
      sourceFaceIds: fids.map(String),
      sourceFeatureIds: [cone.id ?? `cone:${i}`],
      sourceSolidIds: bodyIds.length ? bodyIds : ['0'],
      radius: radii.length ? Math.max(...radii) : undefined,
      radii,
      sweepRad: cone.sweepRad,
      isBore: Boolean(cone.isBore),
      isFilletCandidate: false,
      isFull: Boolean(cone.isFull),
      isSlot: false,
      isCircularPattern: false,
      isGlobal: false,
    });
  }

  // Detect straight slots (asole) from pairs of parallel equal-radius half-cylinder bores
  const halfBores = candidates.filter(
    (c) =>
      !c.isGlobal &&
      !c.isSlot &&
      c.isBore &&
      !c.isFull &&
      c.sweepRad >= Math.PI * 0.7 &&
      c.sweepRad <= Math.PI * 1.25
  );
  const usedSlotPair = new Set<string>();
  let slotIdx = 0;
  for (let i = 0; i < halfBores.length; i++) {
    if (usedSlotPair.has(halfBores[i].id)) continue;
    for (let j = i + 1; j < halfBores.length; j++) {
      if (usedSlotPair.has(halfBores[j].id)) continue;
      const a = halfBores[i];
      const b = halfBores[j];
      if (norm3(cross3(a.direction, b.direction)) > epsTheta) continue;
      const ra = a.radius ?? 0;
      const rb = b.radius ?? 0;
      if (Math.abs(ra - rb) > Math.max(0.15, Math.max(ra, rb) * 0.05)) continue;
      const dist = parallelLineDistance(a.origin, a.direction, b.origin);
      if (dist < Math.max(1.0, ra * 0.4)) continue;
      // Check overlapping axial span along direction
      const sign = dot3(a.direction, b.direction) >= 0 ? 1 : -1;
      const shift = dot3(sub3(b.origin, a.origin), a.direction);
      const bs0 = Math.min(shift + sign * b.sMin, shift + sign * b.sMax);
      const bs1 = Math.max(shift + sign * b.sMin, shift + sign * b.sMax);
      const overlap = Math.min(a.sMax, bs1) - Math.max(a.sMin, bs0);
      if (overlap <= 0.5) continue;
      const midOrigin = mul3(add3(a.origin, b.origin), 0.5);
      const midSMin = Math.max(a.sMin, bs0);
      const midSMax = Math.min(a.sMax, bs1);
      candidates.push({
        id: `axis_slot_${slotIdx++}`,
        kind: 'SLOT',
        origin: closestPointOnLineToOrigin(midOrigin, a.direction),
        direction: a.direction,
        sMin: midSMin,
        sMax: midSMax,
        sourceFaceIds: Array.from(new Set([...a.sourceFaceIds, ...b.sourceFaceIds])),
        sourceFeatureIds: [...a.sourceFeatureIds, ...b.sourceFeatureIds],
        sourceSolidIds: Array.from(new Set([...a.sourceSolidIds, ...b.sourceSolidIds])),
        radius: ra,
        radii: [ra],
        sweepRad: Math.PI * 2,
        isBore: true,
        isFilletCandidate: false,
        isFull: true,
        isSlot: true,
        isCircularPattern: false,
        isGlobal: false,
        labelHint: `Asse asola (L=${Math.round(dist + 2 * ra)} mm)`,
      });
      usedSlotPair.add(a.id);
      usedSlotPair.add(b.id);
      break;
    }
  }

  // Merge coaxial cylinders, cones, counterbores, countersinks, stepped shafts
  const merged = mergeCoaxialAxes(candidates, epsTheta, epsL);

  // Detect circular patterns (≥ 3 parallel equal-radius bores on a common circle around an existing axis)
  const boreAxes = merged.filter((c) => !c.isGlobal && !c.isSlot && c.isBore && c.radii.length >= 1);
  if (boreAxes.length >= 3) {
    const patternGroups = new Map<string, RawAxisCandidate[]>();
    for (const b of boreAxes) {
      const k = `${Math.round(b.direction[0] * 100)}_${Math.round(b.direction[1] * 100)}_${Math.round(b.direction[2] * 100)}_${Math.round((b.radii[0] ?? 0) * 10)}`;
      const list = patternGroups.get(k) ?? [];
      list.push(b);
      patternGroups.set(k, list);
    }
    for (const group of patternGroups.values()) {
      if (group.length < 3) continue;
      const dir = group[0].direction;
      // Check if they sit on a circle centered at another coaxial axis in merged
      for (const hub of merged) {
        if (hub.isGlobal || hub.isSlot) continue;
        if (norm3(cross3(hub.direction, dir)) > epsTheta) continue;
        if (group.some((g) => g.id === hub.id)) continue;
        const dists = group.map((g) => parallelLineDistance(hub.origin, hub.direction, g.origin));
        const avgR = dists.reduce((s, d) => s + d, 0) / dists.length;
        if (avgR < 2.0) continue;
        const maxDev = Math.max(...dists.map((d) => Math.abs(d - avgR)));
        if (maxDev <= Math.max(0.25, avgR * 0.02)) {
          hub.isCircularPattern = true;
        }
      }
    }
  }

  // Add global teaching-frame X / Y / Z axes centered at model bbox center
  if (includeGlobalAxes) {
    const center: Vec3 = [
      (tBounds[0] + tBounds[3]) * 0.5,
      (tBounds[1] + tBounds[4]) * 0.5,
      (tBounds[2] + tBounds[5]) * 0.5,
    ];
    const globals: Array<{ id: string; dir: Vec3; label: string }> = [
      { id: 'global_x', dir: [1, 0, 0], label: 'Asse globale X' },
      { id: 'global_y', dir: [0, 1, 0], label: 'Asse globale Y' },
      { id: 'global_z', dir: [0, 0, 1], label: 'Asse globale Z' },
    ];
    for (const g of globals) {
      merged.push({
        id: g.id,
        kind: 'GLOBAL',
        origin: closestPointOnLineToOrigin(center, g.dir),
        direction: g.dir,
        sMin: 0,
        sMax: 1,
        sourceFaceIds: [],
        sourceFeatureIds: [g.id],
        sourceSolidIds: [],
        radii: [],
        sweepRad: 0,
        isBore: false,
        isFilletCandidate: false,
        isFull: false,
        isSlot: false,
        isCircularPattern: false,
        isGlobal: true,
        labelHint: g.label,
      });
    }
  }

  // Guarantee unique IDs after any merges/additions
  const usedIds = new Set<string>();
  for (let i = 0; i < merged.length; i++) {
    if (usedIds.has(merged[i].id)) {
      merged[i].id = `${merged[i].id}_${i}`;
    }
    usedIds.add(merged[i].id);
  }

  const axes = classifyReferenceAxes(merged, tBounds);
  const points: ReferencePoint3D[] = [];
  for (const feat of brep?.features ?? []) {
    if (feat.kind === 'sphere' && feat.axisPoint && feat.radius) {
      points.push({
        id: `pt_${feat.id}`,
        kind: 'SPHERE_CENTER',
        position: worldToTeaching(feat.axisPoint, teaching),
        radius: feat.radius,
        sourceFaceIds: feat.faceIds.map(String),
        label: `Centro sfera Ø${Number((feat.radius * 2).toFixed(1))} mm`,
      });
    }
  }

  return { axes, points };
}
