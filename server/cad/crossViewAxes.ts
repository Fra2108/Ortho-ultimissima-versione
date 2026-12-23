import type { CurveData, DraftEntityData, Vec2, Vec3, WireView } from './types.ts';
import { add3, dot3, mul3, sub3 } from './frames.ts';
import { detectSlotCenters2D, resolveDraftingCollinearity, type DetectedSlot2D } from './drafting.ts';
import type { ProjectionTolerances } from './tolerances.ts';

function norm2(v: Vec2): Vec2 | null {
  const len = Math.hypot(v[0], v[1]);
  if (len < 1e-6) return null;
  return [v[0] / len, v[1] / len];
}

/**
 * Wraps detectSlotCenters2D and deduplicates concentric inner/outer slot detections
 * that share the same midpoint center and axis direction (keeping the outer radius).
 */
export function detectUniqueSlots2D(curves: CurveData[], tol: ProjectionTolerances): DetectedSlot2D[] {
  const raw = detectSlotCenters2D(curves, tol);
  if (raw.length <= 1) return raw;
  const mergeTol = Math.max(0.5, tol.eps_p * 6);
  const sorted = [...raw].sort((a, b) => b.radius - a.radius);
  const unique: DetectedSlot2D[] = [];
  for (const s of sorted) {
    const dup = unique.some((u) => {
      const dist = Math.hypot(u.center[0] - s.center[0], u.center[1] - s.center[1]);
      const align = Math.abs(u.axisDir[0] * s.axisDir[0] + u.axisDir[1] * s.axisDir[1]);
      return dist <= mergeTol && align >= 0.96;
    });
    if (!dup) unique.push(s);
  }
  return unique;
}

/**
 * Intersects a straight line `dot(p, normal) = cDst` with a view's curves (both exact
 * crossings and endpoints of edges running strictly along the line) to compute the
 * outer contour span `[tMin, tMax]` along `dir` at coordinate `cDst`.
 */
function measureOuterContourSpanAlongAxis(
  curves: CurveData[],
  dir: Vec2,
  normal: Vec2,
  cDst: number,
  eps: number
): [number, number] | null {
  const ts: number[] = [];

  const sampleSeg = (p0: Vec2, p1: Vec2) => {
    const n0 = p0[0] * normal[0] + p0[1] * normal[1] - cDst;
    const n1 = p1[0] * normal[0] + p1[1] * normal[1] - cDst;
    const t0 = p0[0] * dir[0] + p0[1] * dir[1];
    const t1 = p1[0] * dir[0] + p1[1] * dir[1];

    // Segment collinear with the target axis
    if (Math.abs(n0) <= eps && Math.abs(n1) <= eps) {
      ts.push(t0, t1);
      return;
    }
    // Exact crossing or touching endpoint
    if ((n0 <= eps && n1 >= -eps) || (n1 <= eps && n0 >= -eps)) {
      const denom = n1 - n0;
      if (Math.abs(denom) > 1e-9) {
        const alpha = Math.max(0, Math.min(1, -n0 / denom));
        ts.push(t0 + alpha * (t1 - t0));
      } else {
        ts.push(t0, t1);
      }
    }
  };

  for (const c of curves) {
    const p = c.primitive;
    if (p?.type === 'circle') {
      const cn = p.center[0] * normal[0] + p.center[1] * normal[1] - cDst;
      if (Math.abs(cn) <= p.radius + eps) {
        const ct = p.center[0] * dir[0] + p.center[1] * dir[1];
        const halfChord = Math.sqrt(Math.max(0, p.radius * p.radius - cn * cn));
        ts.push(ct - halfChord, ct + halfChord);
      }
      continue;
    }
    const pts = c.points;
    if (pts.length < 2) continue;
    for (let i = 0; i + 1 < pts.length; i++) {
      sampleSeg(pts[i], pts[i + 1]);
    }
  }

  if (ts.length < 2) return null;
  let tMin = Infinity;
  let tMax = -Infinity;
  for (const t of ts) {
    if (t < tMin) tMin = t;
    if (t > tMax) tMax = t;
  }
  if (!Number.isFinite(tMin) || !Number.isFinite(tMax) || tMax - tMin <= 0.5) {
    return null;
  }
  return [tMin, tMax];
}

function hasParallelAxisNear(
  drafting: DraftEntityData[],
  dir: Vec2,
  normal: Vec2,
  cDst: number,
  tolMm: number
): boolean {
  for (const d of drafting) {
    if (
      d.kind !== 'CENTERLINE' &&
      d.kind !== 'SYMMETRY_AXIS' &&
      d.kind !== 'CENTERMARK'
    ) {
      continue;
    }
    if (d.points.length !== 2) continue;
    const [a, b] = d.points;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.5) continue;
    const ddx = (b[0] - a[0]) / len;
    const ddy = (b[1] - a[1]) / len;
    if (Math.abs(ddx * dir[0] + ddy * dir[1]) < 0.992) continue;
    const nMid = ((a[0] + b[0]) * 0.5) * normal[0] + ((a[1] + b[1]) * 0.5) * normal[1];
    if (Math.abs(nMid - cDst) <= tolMm) return true;
  }
  return false;
}

interface PropagatedAxisCandidate {
  point3D: Vec3;
  dir3D: Vec3;
  sourceKind: 'slot' | 'circle';
  radius: number;
  slotEndAPoint3D?: Vec3;
  slotEndBPoint3D?: Vec3;
  srcViewName: string;
}

/**
 * General cross-view axis coherence pass (Rules B & C):
 * 1. Recognizes slot (asola) features and their longitudinal symmetry axes in every
 *    canonical orthographic view (deduplicating concentric inner/outer arcs).
 * 2. Projects each slot's geometric midpoint (and circular bore axes missing from
 *    rectangular edge-on views) into all orthogonal views using exact 3D frame math.
 * 3. Generates missing axes centered precisely on the midline of the feature, extended
 *    symmetrically beyond both outer contours by `tol.axis_overshoot_model_mm`.
 * 4. Avoids duplicate axes from opposing semicircular slot end arcs and preserves all
 *    existing valid axes untouched.
 * 5. Unifies collinear axial segments via resolveDraftingCollinearity.
 *
 * Works for any imported STEP model, arbitrary orientation, and any scale.
 */
export function reconcileCrossViewAxes(views: WireView[], tol: ProjectionTolerances): void {
  const canonicalViews = views.filter((v) => !v.section && v.frame);
  if (canonicalViews.length < 2) return;

  const delta = tol.axis_overshoot_model_mm;
  const dedupTol = Math.max(0.8, tol.eps_p * 8);
  const crossEps = Math.max(0.08, tol.eps_p * 2);

  // Collect 3D axis candidates from every canonical view
  const candidates: PropagatedAxisCandidate[] = [];

  for (const src of canonicalViews) {
    const f = src.frame;
    const to3D = (u: number, v: number): Vec3 =>
      add3(add3(f.origin, mul3(f.right, u)), mul3(f.up, v));

    // A. Unique slots (asole) — emit at exact midpoint between opposing semicircular caps
    // (Full 3D cylinders are already projected by buildAdaptiveDrafting with R013 flange filtering.)
    const slots = detectUniqueSlots2D(src.curves, tol);
    for (const slot of slots) {
      candidates.push({
        point3D: to3D(slot.center[0], slot.center[1]),
        dir3D: f.view_direction,
        sourceKind: 'slot',
        radius: slot.radius,
        slotEndAPoint3D: to3D(slot.endA[0], slot.endA[1]),
        slotEndBPoint3D: to3D(slot.endB[0], slot.endB[1]),
        srcViewName: src.name,
      });
    }
  }

  if (candidates.length === 0) return;

  // Project each 3D candidate axis into every orthogonal destination view
  for (const dst of canonicalViews) {
    const df = dst.frame;
    let addedAny = false;
    const newDrafting = [...dst.drafting];

    for (const cand of candidates) {
      if (cand.srcViewName === dst.name) continue;
      // Only propagate between orthogonal views (ignore parallel/rear views)
      if (Math.abs(dot3(cand.dir3D, df.view_direction)) > 0.05) continue;

      const d2Raw: Vec2 = [dot3(cand.dir3D, df.right), dot3(cand.dir3D, df.up)];
      const dir = norm2(d2Raw);
      if (!dir) continue;
      // Canonical sign so axes are consistently oriented
      const uDir: Vec2 =
        dir[0] < -1e-6 || (Math.abs(dir[0]) <= 1e-6 && dir[1] < 0)
          ? [-dir[0], -dir[1]]
          : dir;
      const normal: Vec2 = [-uDir[1], uDir[0]];

      const rel = sub3(cand.point3D, df.origin);
      const a2: Vec2 = [dot3(rel, df.right), dot3(rel, df.up)];
      const cDst = a2[0] * normal[0] + a2[1] * normal[1];

      // Skip if an axis already exists at this projected coordinate (preserves valid axes & avoids duplicates)
      if (hasParallelAxisNear(newDrafting, uDir, normal, cDst, dedupTol)) {
        continue;
      }

      // Verify real geometry exists at this cross-section and measure outer contour span
      const span = measureOuterContourSpanAlongAxis(dst.curves, uDir, normal, cDst, crossEps);
      if (!span) continue;

      const [tMin, tMax] = span;
      const pStart: Vec2 = [
        uDir[0] * (tMin - delta) + normal[0] * cDst,
        uDir[1] * (tMin - delta) + normal[1] * cDst,
      ];
      const pEnd: Vec2 = [
        uDir[0] * (tMax + delta) + normal[0] * cDst,
        uDir[1] * (tMax + delta) + normal[1] * cDst,
      ];
      const tMid = (tMin + tMax) * 0.5;
      const midPt: Vec2 = [
        uDir[0] * tMid + normal[0] * cDst,
        uDir[1] * tMid + normal[1] * cDst,
      ];

      newDrafting.push({
        kind: 'CENTERLINE',
        points: [pStart, pEnd],
        sources: [cand.sourceKind === 'slot' ? 'cad:cross_view_slot_axis' : 'cad:cross_view_feature_axis'],
        scope: 'visible_feature',
        constraints: [midPt],
      });
      addedAny = true;
    }

    if (addedAny) {
      dst.drafting = resolveDraftingCollinearity(newDrafting, dst.curves, dst.axial_groups ?? [], tol);
    }
  }
}
