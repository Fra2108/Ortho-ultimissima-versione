import type { ConeFeature, CylinderFeature } from './stepLoader.ts';
import type {
  AxialGroupRecord,
  CurveData,
  DraftEntityData,
  FeatureRecord,
  RuleDiagnosticRecord,
  Vec2,
  Vec3,
  ViewFrame,
} from './types.ts';
import type { ProjectionTolerances } from './tolerances.ts';
import { deriveTolerances } from './tolerances.ts';
import type { ViewRegime } from './relevance.ts';
import { add3, dot3, mul3, sub3 } from './frames.ts';

const TWO_PI = Math.PI * 2;

function clamp(lo: number, val: number, hi: number): number {
  return Math.max(lo, Math.min(hi, val));
}

function projPt2(p: Vec3, vf: ViewFrame): Vec2 {
  const d = sub3(p, vf.origin);
  return [dot3(d, vf.right), dot3(d, vf.up)];
}

export interface AxialPosition2D {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  u: Vec2;
  v: Vec2;
  minRadius: number;
  maxRadius: number;
  isFull: boolean;
  isBore: boolean;
  hasVisibleCurve: boolean;
  source: string;
  axialGroupId?: string;
  physicalCount: number;
  scope: DraftEntityData['scope'];
}

export interface RecognizedPattern {
  center: Vec2;
  radius: number;
  members: AxialPosition2D[];
  scheme: 'cardinal_global' | 'diagonal_diametral' | 'trilobed_local' | 'radial_local';
  hasConcentricHub: boolean;
  reason: string;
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

function sampleCirclePolyline(cx: number, cy: number, r: number, n = 72): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * TWO_PI;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

/**
 * R001, R026, R037, R040: Collects unique projected 2D axial hole/boss positions strictly
 * from analytical 3D features & curved CAD primitives (never from fragmented polyline bboxes).
 * Preserves physicalCount vs graphic 2D position count separately.
 */
export function projectedDistinctAxialPositions(
  curves: CurveData[],
  cylinders: CylinderFeature[],
  cones: ConeFeature[],
  vf: ViewFrame,
  tol: ProjectionTolerances,
  axialGroups: AxialGroupRecord[] = [],
  _features: FeatureRecord[] = [],
  section = false
): { positions: AxialPosition2D[]; diagnostics: RuleDiagnosticRecord[] } {
  const positions: AxialPosition2D[] = [];
  const diagnostics: RuleDiagnosticRecord[] = [];
  const groupMap = new Map<string, AxialGroupRecord>();
  for (const g of axialGroups) groupMap.set(g.id, g);

  const curveMatchInfo = (cx: number, cy: number, r: number): { hasVis: boolean; hasAny: boolean } => {
    let hasVis = false;
    let hasAny = false;
    const cTol = Math.max(0.35, tol.eps_p * 5);
    const rTol = Math.max(0.28, r * 0.03);
    for (const c of curves) {
      const p = c.primitive;
      if (!p) continue;
      if (p.type === 'circle' || p.type === 'arc') {
        if (
          Math.hypot(p.center[0] - cx, p.center[1] - cy) <= cTol &&
          Math.abs(p.radius - r) <= rTol
        ) {
          hasAny = true;
          if (c.visibility === 'VISIBLE') hasVis = true;
        }
      } else if (p.type === 'ellipse') {
        if (Math.hypot(p.center[0] - cx, p.center[1] - cy) <= cTol) {
          hasAny = true;
          if (c.visibility === 'VISIBLE') hasVis = true;
        }
      }
    }
    return { hasVis, hasAny };
  };

  const registerPos = (cand: AxialPosition2D) => {
    const mergeTol = Math.max(0.18, tol.eps_p * 3);
    for (const existing of positions) {
      // Only merge if same 3D axialGroup OR genuinely concentric circles/arcs in this view (R001, R040)
      const dist2D = Math.hypot(existing.cx - cand.cx, existing.cy - cand.cy);
      const sameGroup = Boolean(cand.axialGroupId && existing.axialGroupId && cand.axialGroupId === existing.axialGroupId);
      const concentricAxes = dist2D <= mergeTol && Math.abs(existing.rx - existing.ry) < 0.1 && Math.abs(cand.rx - cand.ry) < 0.1;
      if (sameGroup || concentricAxes) {
        if (cand.minRadius < existing.minRadius) existing.minRadius = cand.minRadius;
        if (cand.maxRadius > existing.maxRadius) existing.maxRadius = cand.maxRadius;
        // Primary crosshair size follows functional full hole / inner bore rather than wide partial outer fillet blend
        if ((cand.isFull && !existing.isFull) || (cand.isFull === existing.isFull && cand.isBore && !existing.isBore) || (cand.isFull === existing.isFull && cand.isBore === existing.isBore && cand.rx < existing.rx)) {
          existing.rx = cand.rx;
          existing.ry = cand.ry;
          existing.u = cand.u;
          existing.v = cand.v;
          existing.isFull = cand.isFull;
          existing.isBore = cand.isBore;
        }
        existing.hasVisibleCurve = existing.hasVisibleCurve || cand.hasVisibleCurve;
        if (
          !sameGroup &&
          !cand.source.startsWith('cad:circle') &&
          !cand.source.startsWith('cad:occluded') &&
          !cand.source.startsWith('cad:ellipse')
        ) {
          existing.physicalCount += cand.physicalCount;
        }
        if (existing.hasVisibleCurve) existing.scope = section ? 'section_feature' : 'visible_feature';
        return;
      }
    }
    positions.push(cand);
  };

  for (const cyl of cylinders) {
    const cosAx = Math.abs(dot3(cyl.axisDir, vf.view_direction));
    if (cosAx >= 0.992) {
      if (cyl.isFull || (cyl.sweepRad >= (140 * Math.PI) / 180 && cyl.radius >= 1.8)) {
        const c2 = projPt2(cyl.axisPoint, vf);
        const grp = cyl.axialGroupId ? groupMap.get(cyl.axialGroupId) : undefined;
        const mInfo = curveMatchInfo(c2[0], c2[1], cyl.radius);
        registerPos({
          cx: c2[0],
          cy: c2[1],
          rx: cyl.radius,
          ry: cyl.radius,
          u: [1, 0],
          v: [0, 1],
          minRadius: cyl.radius,
          maxRadius: cyl.radius,
          isFull: cyl.isFull,
          isBore: cyl.isBore,
          hasVisibleCurve: mInfo.hasVis,
          source: 'cad:cylinder_axial',
          axialGroupId: cyl.axialGroupId,
          physicalCount: grp ? grp.physicalCount : 1,
          scope: section ? 'section_feature' : mInfo.hasVis ? 'visible_feature' : 'hidden_feature',
        });
      }
    } else if (cyl.isFull && cosAx >= 0.12 && cyl.isBore) {
      const p0 = add3(cyl.axisPoint, mul3(cyl.axisDir, cyl.sMin));
      const p1 = add3(cyl.axisPoint, mul3(cyl.axisDir, cyl.sMax));
      const a = projPt2(p0, vf);
      const b = projPt2(p1, vf);
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const dVec: Vec2 = len > 1e-6 ? [(b[0] - a[0]) / len, (b[1] - a[1]) / len] : [1, 0];
      const mVec: Vec2 = [-dVec[1], dVec[0]];
      const ry = cyl.radius * cosAx;
      for (const endPt of [a, b]) {
        const mInfo = curveMatchInfo(endPt[0], endPt[1], cyl.radius);
        if (!mInfo.hasAny && !section) continue;
        registerPos({
          cx: endPt[0],
          cy: endPt[1],
          rx: cyl.radius,
          ry,
          u: mVec,
          v: dVec,
          minRadius: cyl.radius,
          maxRadius: cyl.radius,
          isFull: true,
          isBore: true,
          hasVisibleCurve: mInfo.hasVis,
          source: 'cad:cylinder_oblique',
          axialGroupId: cyl.axialGroupId,
          physicalCount: 1,
          scope: section ? 'section_feature' : mInfo.hasVis ? 'visible_feature' : 'hidden_feature',
        });
      }
    }
  }

  for (const cone of cones) {
    const cosAx = Math.abs(dot3(cone.axisDir, vf.view_direction));
    const maxR = Math.max(cone.rMin, cone.rMax);
    if (cosAx >= 0.992 && cone.isFull) {
      const c2 = projPt2(cone.axisPoint, vf);
      const mInfo = curveMatchInfo(c2[0], c2[1], maxR);
      registerPos({
        cx: c2[0],
        cy: c2[1],
        rx: maxR,
        ry: maxR,
        u: [1, 0],
        v: [0, 1],
        minRadius: Math.min(cone.rMin, cone.rMax),
        maxRadius: maxR,
        isFull: true,
        isBore: cone.isBore,
        hasVisibleCurve: mInfo.hasVis,
        source: 'cad:cone_axial',
        physicalCount: 1,
        scope: section ? 'section_feature' : mInfo.hasVis ? 'visible_feature' : 'hidden_feature',
      });
    }
  }

  // Analytical 2D visible circular/arc/elliptical fallback (handles partial arcs R026 & standalone curve tests)
  for (const c of curves) {
    if (c.visibility !== 'VISIBLE') continue;
    const p = c.primitive;
    if (p?.type === 'circle' && p.radius >= 0.8) {
      registerPos({
        cx: p.center[0],
        cy: p.center[1],
        rx: p.radius,
        ry: p.radius,
        u: [1, 0],
        v: [0, 1],
        minRadius: p.radius,
        maxRadius: p.radius,
        isFull: true,
        isBore: true,
        hasVisibleCurve: true,
        source: 'cad:circle_primitive',
        physicalCount: 1,
        scope: section ? 'section_feature' : 'visible_feature',
      });
    } else if (p?.type === 'arc' && p.radius >= 1.2) {
      // Partial occluded bore arc (R026): check sweep >= 45 deg so small fillet corners don't generate false crosses
      const sweep = p.ccw
        ? ((p.endAngle - p.startAngle) % TWO_PI + TWO_PI) % TWO_PI
        : ((p.startAngle - p.endAngle) % TWO_PI + TWO_PI) % TWO_PI;
      if (sweep >= Math.PI * 0.28) {
        const rTolArc = Math.max(0.45, p.radius * 0.08);
        // Match existing VISIBLE position or a hidden cylinder whose radius actually matches the arc (avoid 90° exterior corner fillets activating hidden holes)
        const existingMatch = positions.some(
          (e) =>
            Math.hypot(e.cx - p.center[0], e.cy - p.center[1]) <= Math.max(0.4, tol.eps_p * 5) &&
            (e.hasVisibleCurve || Math.abs(e.rx - p.radius) <= rTolArc)
        );
        if (existingMatch || sweep >= Math.PI * 0.65) {
          registerPos({
            cx: p.center[0],
            cy: p.center[1],
            rx: p.radius,
            ry: p.radius,
            u: [1, 0],
            v: [0, 1],
            minRadius: p.radius,
            maxRadius: p.radius,
            isFull: false,
            isBore: true,
            hasVisibleCurve: true,
            source: 'cad:occluded_arc_center',
            physicalCount: 1,
            scope: section ? 'section_feature' : 'visible_feature',
          });
        }
      }
    } else if (p?.type === 'ellipse' && p.isFull && p.rx >= 0.8) {
      const cosR = Math.cos(p.rotation);
      const sinR = Math.sin(p.rotation);
      registerPos({
        cx: p.center[0],
        cy: p.center[1],
        rx: p.rx,
        ry: p.ry,
        u: [cosR, sinR],
        v: [-sinR, cosR],
        minRadius: p.ry,
        maxRadius: p.rx,
        isFull: true,
        isBore: true,
        hasVisibleCurve: true,
        source: 'cad:ellipse_primitive',
        physicalCount: 1,
        scope: section ? 'section_feature' : 'visible_feature',
      });
    }
  }

  return { positions, diagnostics };
}

/**
 * R002, R005, R019, R038, R039: Recognizes circular bolt patterns of arbitrary cardinality
 * while competing against rectangular/Cartesian flange context and rejecting unverified 3-hole triangles.
 */
export function recognizeSupportedPatterns(
  positions: AxialPosition2D[],
  curves: CurveData[],
  tol: ProjectionTolerances,
  viewName = 'VIEW'
): { patterns: RecognizedPattern[]; diagnostics: RuleDiagnosticRecord[] } {
  const patterns: RecognizedPattern[] = [];
  const diagnostics: RuleDiagnosticRecord[] = [];
  const axial = positions.filter((p) => Math.abs(p.rx - p.ry) < 0.08 && (p.hasVisibleCurve || p.scope === 'section_feature'));
  if (axial.length < 3) return { patterns, diagnostics };

  // Precollect retained visible circles/arcs & straight boundary lines for R019 flange support verification
  const visCircles: Array<{ cx: number; cy: number; r: number; full: boolean }> = [];
  const visLines: Array<{ a: Vec2; b: Vec2; ux: number; uy: number; len: number }> = [];
  for (const c of curves) {
    if (c.visibility !== 'VISIBLE') continue;
    const pr = c.primitive;
    if (pr?.type === 'circle') {
      visCircles.push({ cx: pr.center[0], cy: pr.center[1], r: pr.radius, full: true });
    } else if (pr?.type === 'arc') {
      const sweep = pr.ccw
        ? ((pr.endAngle - pr.startAngle) % TWO_PI + TWO_PI) % TWO_PI
        : ((pr.startAngle - pr.endAngle) % TWO_PI + TWO_PI) % TWO_PI;
      if (sweep >= Math.PI * 0.45) {
        visCircles.push({ cx: pr.center[0], cy: pr.center[1], r: pr.radius, full: false });
      }
    } else if (!pr || pr.type === 'spline') {
      for (let idx = 0; idx + 1 < c.points.length; idx++) {
        const dx = c.points[idx + 1][0] - c.points[idx][0];
        const dy = c.points[idx + 1][1] - c.points[idx][1];
        const len = Math.hypot(dx, dy);
        if (len >= 2.0) {
          visLines.push({ a: c.points[idx], b: c.points[idx + 1], ux: dx / len, uy: dy / len, len });
        }
      }
    }
  }

  const radialTol = Math.max(0.22, tol.eps_p * 4);
  const candidateCircles: Array<{ cx: number; cy: number; rp: number; members: AxialPosition2D[]; score: number }> = [];

  for (let i = 0; i < axial.length; i++) {
    for (let j = i + 1; j < axial.length; j++) {
      for (let k = j + 1; k < axial.length; k++) {
        const a = axial[i];
        const b = axial[j];
        const c = axial[k];
        const d = 2 * (a.cx * (b.cy - c.cy) + b.cx * (c.cy - a.cy) + c.cx * (a.cy - b.cy));
        if (Math.abs(d) < 1e-3) continue;
        const a2 = a.cx * a.cx + a.cy * a.cy;
        const b2 = b.cx * b.cx + b.cy * b.cy;
        const c2 = c.cx * c.cx + c.cy * c.cy;
        const ux = (a2 * (b.cy - c.cy) + b2 * (c.cy - a.cy) + c2 * (a.cy - b.cy)) / d;
        const uy = (a2 * (c.cx - b.cx) + b2 * (a.cx - c.cx) + c2 * (b.cx - a.cx)) / d;
        const rp = Math.hypot(a.cx - ux, a.cy - uy);
        if (rp < 3 || rp > 1000) continue;

        // Deduplicate candidate circle center/radius before scanning
        if (candidateCircles.some((cc) => Math.hypot(cc.cx - ux, cc.cy - uy) <= 0.35 && Math.abs(cc.rp - rp) <= 0.35)) {
          continue;
        }

        // Gather all visible axial holes on this pitch circle across varying fastener diameters (R005, M17)
        // Only exclude a central bore whose radius fills the pitch circle itself (m.minRadius >= rp * 0.72)
        const members = axial.filter((m) => {
          const dist = Math.hypot(m.cx - ux, m.cy - uy);
          if (Math.abs(dist - rp) > radialTol) return false;
          if (m.minRadius >= rp * 0.72) return false;
          return true;
        });

        if (members.length < 3) continue;

        // Check concentric support at (ux, uy): central bore/boss OR circular outer flange near R > rp
        const hubCircles = visCircles.filter((vc) => Math.hypot(vc.cx - ux, vc.cy - uy) <= Math.max(0.45, tol.eps_p * 6));
        const hasConcentricHub = hubCircles.some((vc) => vc.r < rp * 0.88);
        const hasCircularOuterFlange = hubCircles.some((vc) => vc.r >= rp * 1.04);

        // Angular spacing check
        const angles = members
          .map((m) => {
            let ang = Math.atan2(m.cy - uy, m.cx - ux);
            if (ang < 0) ang += TWO_PI;
            return ang;
          })
          .sort((u, v) => u - v);
        const gaps: number[] = [];
        for (let m = 1; m < angles.length; m++) gaps.push(angles[m] - angles[m - 1]);
        gaps.push(angles[0] + TWO_PI - angles[angles.length - 1]);
        const maxGap = Math.max(...gaps);
        const idealStep = TWO_PI / members.length;
        const maxAngErr = Math.max(...gaps.map((g) => Math.abs(g - idealStep)));
        const isRegular = maxAngErr <= 0.09; // ~5 deg tolerance on regular N-gon spacing

        // M18: Rotation-invariant rectangular/square flange enclosure detector (R019)
        let chordCutsCount = 0;
        let enclosingWalls = 0;
        let maxWallOffset = 0;
        if (members.length === 4) {
          const ordered4 = [...members].sort(
            (mA, mB) => Math.atan2(mA.cy - uy, mA.cx - ux) - Math.atan2(mB.cy - uy, mB.cx - ux)
          );
          const s01x = ordered4[1].cx - ordered4[0].cx;
          const s01y = ordered4[1].cy - ordered4[0].cy;
          const l01 = Math.hypot(s01x, s01y);
          const s12x = ordered4[2].cx - ordered4[1].cx;
          const s12y = ordered4[2].cy - ordered4[1].cy;
          const l12 = Math.hypot(s12x, s12y);
          if (l01 > 1 && l12 > 1) {
            const e1: Vec2 = [s01x / l01, s01y / l01];
            const e2: Vec2 = [s12x / l12, s12y / l12];
            if (Math.abs(e1[0] * e2[0] + e1[1] * e2[1]) < 0.12) {
              const hSpan1 = Math.max(...ordered4.map((m) => Math.abs((m.cx - ux) * e1[0] + (m.cy - uy) * e1[1])));
              const hSpan2 = Math.max(...ordered4.map((m) => Math.abs((m.cx - ux) * e2[0] + (m.cy - uy) * e2[1])));
              let posE1 = false, negE1 = false, posE2 = false, negE2 = false;
              for (const rl of visLines) {
                const mx = (rl.a[0] + rl.b[0]) * 0.5 - ux;
                const my = (rl.a[1] + rl.b[1]) * 0.5 - uy;
                if (Math.abs(rl.ux * e1[0] + rl.uy * e1[1]) > 0.99 && rl.len >= Math.max(4, hSpan1 * 0.45)) {
                  const p2 = mx * e2[0] + my * e2[1];
                  const p1a = (rl.a[0] - ux) * e1[0] + (rl.a[1] - uy) * e1[1];
                  const p1b = (rl.b[0] - ux) * e1[0] + (rl.b[1] - uy) * e1[1];
                  const ov1 = Math.min(hSpan1, Math.max(p1a, p1b)) - Math.max(-hSpan1, Math.min(p1a, p1b));
                  if (Math.abs(p2) >= hSpan2 * 0.85 && Math.abs(p2) <= rp * 1.48 && ov1 > hSpan1 * 0.4) {
                    if (p2 > 0) posE2 = true;
                    else negE2 = true;
                    if (Math.abs(p2) > maxWallOffset) maxWallOffset = Math.abs(p2);
                  }
                } else if (Math.abs(rl.ux * e2[0] + rl.uy * e2[1]) > 0.99 && rl.len >= Math.max(4, hSpan2 * 0.45)) {
                  const p1 = mx * e1[0] + my * e1[1];
                  const p2a = (rl.a[0] - ux) * e2[0] + (rl.a[1] - uy) * e2[1];
                  const p2b = (rl.b[0] - ux) * e2[0] + (rl.b[1] - uy) * e2[1];
                  const ov2 = Math.min(hSpan2, Math.max(p2a, p2b)) - Math.max(-hSpan2, Math.min(p2a, p2b));
                  if (Math.abs(p1) >= hSpan1 * 0.85 && Math.abs(p1) <= rp * 1.48 && ov2 > hSpan2 * 0.4) {
                    if (p1 > 0) posE1 = true;
                    else negE1 = true;
                    if (Math.abs(p1) > maxWallOffset) maxWallOffset = Math.abs(p1);
                  }
                }
              }
              enclosingWalls = (posE1 ? 1 : 0) + (negE1 ? 1 : 0) + (posE2 ? 1 : 0) + (negE2 ? 1 : 0);
            }
          }
        }

        const tightWallLimit = maxWallOffset > 0 ? Math.min(rp * 1.48, maxWallOffset * 1.15) : rp * 1.48;
        const hasTightCircularOuterFlange = hubCircles.some((vc) => vc.r >= rp * 1.02 && vc.r <= tightWallLimit);

        for (const rl of visLines) {
          if (rl.len < 4.0) continue;
          const tClosest = clamp(
            0,
            ((ux - rl.a[0]) * rl.ux + (uy - rl.a[1]) * rl.uy) / rl.len,
            1
          );
          const qx = rl.a[0] + tClosest * rl.len * rl.ux;
          const qy = rl.a[1] + tClosest * rl.len * rl.uy;
          const dCenter = Math.hypot(qx - ux, qy - uy);
          const dA = Math.hypot(rl.a[0] - ux, rl.a[1] - uy);
          const dB = Math.hypot(rl.b[0] - ux, rl.b[1] - uy);
          if (dCenter > rp * 0.45 && dCenter < rp - 0.35 && Math.max(dA, dB) >= rp * 0.65) {
            chordCutsCount++;
          }
        }

        // R019: Rectangular/square flange with corner holes prefers local Cartesian crosses over polar PCD
        if (
          (members.length === 4 && enclosingWalls >= 3 && !hasTightCircularOuterFlange) ||
          ((members.length === 4 || (members.length === 3 && !isRegular)) && chordCutsCount >= 3 && !hasTightCircularOuterFlange)
        ) {
          diagnostics.push({
            ruleId: 'R019',
            view: viewName,
            targetId: `rect_flange_${ux.toFixed(1)}_${uy.toFixed(1)}`,
            operation: 'prefer_cartesian_over_polar',
            residualOrTolerance: `N=${members.length}, enclosingWalls=${enclosingWalls}, chordCuts=${chordCutsCount}`,
            outcome: 'OK',
            reason: 'Flangia quadrangolare con fori agli angoli: croci locali preferite alla primitiva',
          });
          continue;
        }

        // R038: Strictly reject 3 arbitrary points lacking regular 120° spacing or lying on one semicircle without circular outer flange
        if (members.length === 3) {
          if (!hasConcentricHub && !hasCircularOuterFlange && !isRegular) {
            diagnostics.push({
              ruleId: 'R038',
              view: viewName,
              targetId: `cand_${ux.toFixed(1)}_${uy.toFixed(1)}`,
              operation: 'reject_spurious_3pt_circle',
              residualOrTolerance: `rp=${rp.toFixed(2)}, hub=${hasConcentricHub}, reg=${isRegular}`,
              outcome: 'OK',
              reason: '3 punti arbitrari senza supporto concentrico o passo regolare a 120°',
            });
            continue;
          }
          if (!isRegular && (maxGap > Math.PI * 1.45 || (maxGap >= Math.PI * 0.95 && (!hasCircularOuterFlange || chordCutsCount >= 2)))) {
            diagnostics.push({
              ruleId: 'R038',
              view: viewName,
              targetId: `cand_${ux.toFixed(1)}_${uy.toFixed(1)}`,
              operation: 'reject_wide_gap_3pt',
              residualOrTolerance: `maxGap=${((maxGap * 180) / Math.PI).toFixed(1)}deg`,
              outcome: 'OK',
              reason: 'Gruppo asimmetrico di 3 fori senza evidenza di primitiva circolare',
            });
            continue;
          }
        } else if (maxGap > Math.PI * 1.45 && !hasConcentricHub) {
          continue;
        }

        // Check concentric bore/hole uniformity & full-circle prominence for cluster score
        const radiiSet = members.map((m) => m.minRadius);
        const rSpread = Math.max(...radiiSet) - Math.min(...radiiSet);
        const fullMemberCount = members.filter((m) => m.isFull).length;
        const score =
          members.length * 10 +
          fullMemberCount * 4 +
          (hasCircularOuterFlange ? 6 : 0) +
          (hasConcentricHub ? 4 : 0) +
          (isRegular ? 3 : 0) -
          rSpread * 1.25 -
          chordCutsCount * 1.5;

        candidateCircles.push({ cx: ux, cy: uy, rp, members, score });
      }
    }
  }

  // Sort by highest geometric support score and deduplicate co-radial OR overlapping-hole duplicates (M19 preserves distinct concentric PCDs like R=24 vs R=27mm)
  candidateCircles.sort((a, b) => b.score - a.score || b.rp - a.rp);
  const pcdCenterTol = Math.max(0.25, tol.eps_p * 4);
  const pcdRadiusTol = Math.max(0.25, tol.eps_c * 4);
  for (const cand of candidateCircles) {
    if (
      patterns.some(
        (p) =>
          Math.hypot(p.center[0] - cand.cx, p.center[1] - cand.cy) <= pcdCenterTol &&
          Math.abs(p.radius - cand.rp) <= pcdRadiusTol
      )
    ) {
      continue;
    }
    const sharesMemberFootprints = patterns.some((p) => {
      let overlap = 0;
      for (const cm of cand.members) {
        if (
          p.members.some((pm) => {
            const d = Math.hypot(pm.cx - cm.cx, pm.cy - cm.cy);
            return d <= Math.max(0.5, tol.eps_p * 6) || d <= Math.max(pm.maxRadius, cm.maxRadius) * 0.85;
          })
        ) {
          overlap++;
        }
      }
      return overlap >= 2;
    });
    if (sharesMemberFootprints) continue;

    // R020 + R039: Choose adaptive polar axis scheme based on geometry, cardinality, and angle layout
    const angles = cand.members.map((m) => Math.atan2(m.cy - cand.cy, m.cx - cand.cx));
    const isCardinal4 =
      cand.members.length === 4 &&
      angles.every((a) => {
        const mod90 = Math.abs(((a % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2));
        return Math.min(mod90, Math.PI / 2 - mod90) <= 0.14; // within ~8 deg of 0, 90, 180, 270
      });

    // Check opposite pairs for shared diametral lines (R020: e.g. Case B BOTTOM 4 diagonal holes at 45/135/225/315)
    let oppositePairsCount = 0;
    for (let i = 0; i < cand.members.length; i++) {
      for (let j = i + 1; j < cand.members.length; j++) {
        const mi = cand.members[i];
        const mj = cand.members[j];
        const oppErr = Math.hypot((mi.cx - cand.cx) + (mj.cx - cand.cx), (mi.cy - cand.cy) + (mj.cy - cand.cy));
        if (oppErr <= Math.max(0.6, tol.eps_p * 8)) oppositePairsCount++;
      }
    }

    let scheme: RecognizedPattern['scheme'] = 'radial_local';
    let reason = 'Pattern radiale generale';
    if (isCardinal4) {
      scheme = 'cardinal_global';
      reason = '4 fori cardinali a 0°/90°/180°/270°: assi globali condivisi e primitiva (R019/R039)';
    } else if (cand.members.length === 4 && oppositePairsCount === 2) {
      scheme = 'diagonal_diametral';
      reason = '4 fori su coppie diametralmente opposte: 2 assi diametrali condivisi passanti per C (R020/R021)';
    } else if (cand.members.length === 3) {
      scheme = 'trilobed_local';
      reason = 'Pattern trilobato (N=3 a 120°): croci locali sui fori + primitiva continua (R038/R039/R050)';
    }

    const hasConcentricHub = visCircles.some(
      (vc) => Math.hypot(vc.cx - cand.cx, vc.cy - cand.cy) <= 0.45 && vc.r < cand.rp * 0.88
    );

    patterns.push({
      center: [cand.cx, cand.cy],
      radius: cand.rp,
      members: cand.members,
      scheme,
      hasConcentricHub,
      reason,
    });

    diagnostics.push({
      ruleId: 'R039',
      view: viewName,
      targetId: `pcd_R${cand.rp.toFixed(1)}`,
      operation: `accept_${scheme}`,
      residualOrTolerance: `N=${cand.members.length}, R=${cand.rp.toFixed(2)}`,
      outcome: 'OK',
      reason,
    });
  }

  return { patterns, diagnostics };
}

/**
 * Resolves collinear duplicate centerlines / symmetry axes & clips strictly collinear
 * overlaps behind higher-priority CUTTING_PLANE or VISIBLE edges (R008, R011, R050).
 * Never clips across empty gaps/holes or breaks PITCH_CIRCLE (R050).
 */
export function resolveDraftingCollinearity(
  entities: DraftEntityData[],
  visibleCurves: CurveData[],
  axialGroups: AxialGroupRecord[] = [],
  tol: ProjectionTolerances = deriveTolerances('mm', 0.08, 1)
): DraftEntityData[] {
  const AXIS_KINDS = new Set<DraftEntityData['kind']>(['CENTERLINE', 'CENTERMARK', 'SYMMETRY_AXIS']);
  const groupMap = new Map<string, AxialGroupRecord>();
  for (const g of axialGroups) groupMap.set(g.id, g);
  const strictCollinearTol = Math.max(0.08, tol.eps_p * 2);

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
    if (
      !AXIS_KINDS.has(e.kind) ||
      e.points.length !== 2 ||
      e.sources.includes('cad:oblique_feature_axis') ||
      e.sources.includes('cad:oblique_cross_perp') ||
      e.sources.includes('cad:slot_feature_axis')
    ) {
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
      const sharedAxialGrp = Boolean(
        base.entity.axialGroupId &&
        cand.entity.axialGroupId &&
        base.entity.axialGroupId === cand.entity.axialGroupId
      );
      if ((d0 <= strictCollinearTol && d1 <= strictCollinearTol) || (sharedAxialGrp && d0 <= 0.35 && d1 <= 0.35)) {
        items[j].used = true;
        cluster.push(cand);
        intervals.push([cMin, cMax]);
      }
    }

    let rep = cluster[0].entity;
    for (const c of cluster) {
      if (kindRank(c.entity.kind) < kindRank(rep.kind)) rep = c.entity;
    }

    // R008 + R037: Bridge collinear air gap ONLY when backed by verified coaxial group or primary datum centerline
    let gapBridge = 0.8;
    const grpId = cluster.find((c) => c.entity.axialGroupId)?.entity.axialGroupId;
    const grp = grpId ? groupMap.get(grpId) : undefined;
    if (grp?.hasAirGap) {
      gapBridge = Math.max(gapBridge, grp.maxGapMm + 1.5);
    } else if (Math.abs(base.nd) <= 0.5 && rep.kind === 'CENTERLINE') {
      gapBridge = 24.0;
    }

    const merged = mergeIntervalList(intervals, gapBridge);
    const sources = Array.from(new Set(cluster.flatMap((c) => c.entity.sources)));
    const allConstraints: Vec2[] = [];
    for (const c of cluster) {
      for (const pt of c.entity.constraints ?? []) allConstraints.push(pt);
    }
    const secondaryMultiHub = cluster.some((c) => c.entity.secondaryMultiHub);

    for (const [u, v] of merged) {
      if (v - u < 0.2) continue;
      mergedLines.push({
        kind: rep.kind,
        points: [
          [base.ux * u + base.nx * base.nd, base.uy * u + base.ny * base.nd],
          [base.ux * v + base.nx * base.nd, base.uy * v + base.ny * base.nd],
        ],
        sources,
        ...(rep.scope ? { scope: rep.scope } : {}),
        ...(grpId ? { axialGroupId: grpId } : {}),
        ...(allConstraints.length > 0 ? { constraints: allConstraints } : {}),
        ...(secondaryMultiHub ? { secondaryMultiHub: true } : {}),
      });
    }
  }

  // Subtract strictly collinear intersections with visible physical edges (R011, never breaking PITCH_CIRCLE R050)
  const visSegs: Array<{ p0: Vec2; p1: Vec2; dir: Vec2; nx: number; ny: number; nd: number }> = [];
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

  const out: DraftEntityData[] = [...passthrough];
  for (const d of mergedLines) {
    if (d.points.length !== 2) {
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
      if (dotDir < 0.996) continue;
      const d0 = Math.abs(nx * vs.p0[0] + ny * vs.p0[1] - nd);
      const d1 = Math.abs(nx * vs.p1[0] + ny * vs.p1[1] - nd);
      if (d0 <= 0.05 && d1 <= 0.05) {
        const vt0 = ux * vs.p0[0] + uy * vs.p0[1];
        const vt1 = ux * vs.p1[0] + uy * vs.p1[1];
        blockers.push([Math.min(vt0, vt1), Math.max(vt0, vt1)]);
      }
    }

    if (blockers.length === 0) {
      out.push(d);
      continue;
    }

    const mergedB = mergeIntervalList(blockers, 0.05);
    let pieces: Array<[number, number]> = [[sMin, sMax]];
    for (const [va, vb] of mergedB) {
      const next: Array<[number, number]> = [];
      for (const [pa, pb] of pieces) {
        if (vb <= pa + 0.05 || va >= pb - 0.05) next.push([pa, pb]);
        else {
          if (va - pa > 0.05) next.push([pa, va]);
          if (pb - vb > 0.05) next.push([vb, pb]);
        }
      }
      pieces = next;
      if (pieces.length === 0) break;
    }

    for (const [u, v] of pieces) {
      if (v - u > 0.35) {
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

/**
 * Bilateral symmetry detector for clean global body symmetry axes (reusing existing centerlines).
 */
function detectSymmetryAxes(
  curves: CurveData[],
  existing: DraftEntityData[],
  delta: number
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
        samples.push({ p, vis: c.visibility }, { p: [(p[0] + q[0]) * 0.5, (p[1] + q[1]) * 0.5], vis: c.visibility });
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

  const dist2 = (px: number, py: number, ax: number, ay: number, bx: number, by: number): number => {
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    if (l2 <= 1e-12) return (px - ax) * (px - ax) + (py - ay) * (py - ay);
    const t = clamp(0, ((px - ax) * dx + (py - ay) * dy) / l2, 1);
    const qx = ax + t * dx;
    const qy = ay + t * dy;
    return (px - qx) * (px - qx) + (py - qy) * (py - qy);
  };

  const checkSym = (mirrorX: boolean): boolean => {
    for (const s of samples) {
      const mx = mirrorX ? 2 * cx - s.p[0] : s.p[0];
      const my = mirrorX ? s.p[1] : 2 * cy - s.p[1];
      if (!segs.some((seg) => seg.vis === s.vis && dist2(mx, my, seg.a[0], seg.a[1], seg.b[0], seg.b[1]) <= tol2)) {
        return false;
      }
    }
    return true;
  };

  const hasLine = (a: Vec2, b: Vec2): boolean => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return false;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const nd = nx * a[0] + ny * a[1];
    for (const cl of existing) {
      if (cl.points.length !== 2) continue;
      const [c0, c1] = cl.points;
      const cdx = c1[0] - c0[0];
      const cdy = c1[1] - c0[1];
      const clen = Math.hypot(cdx, cdy);
      if (clen < len * 0.45) continue;
      if (Math.abs((ux * cdx + uy * cdy) / clen) < 0.999) continue;
      if (Math.abs(nx * c0[0] + ny * c0[1] - nd) <= 0.15 && Math.abs(nx * c1[0] + ny * c1[1] - nd) <= 0.15) {
        return true;
      }
    }
    return false;
  };

  const axes: DraftEntityData[] = [];
  if (checkSym(true)) {
    const p0: Vec2 = [cx, minY - delta];
    const p1: Vec2 = [cx, maxY + delta];
    if (!hasLine(p0, p1)) {
      axes.push({ kind: 'SYMMETRY_AXIS', points: [p0, p1], sources: ['symmetry:vertical'], scope: 'global_symmetry' });
    }
  }
  if (checkSym(false)) {
    const p0: Vec2 = [minX - delta, cy];
    const p1: Vec2 = [maxX + delta, cy];
    if (!hasLine(p0, p1)) {
      axes.push({ kind: 'SYMMETRY_AXIS', points: [p0, p1], sources: ['symmetry:horizontal'], scope: 'global_symmetry' });
    }
  }
  return axes;
}

/**
 * Full rules-compliant adaptive drafting synthesizer (R001–R009, R011, R013, R019–R022,
 * R026, R028, R037–R040, R043, R050).
 */
export function buildAdaptiveDrafting(params: {
  curves: CurveData[];
  cylinders: CylinderFeature[];
  cones: ConeFeature[];
  vf: ViewFrame;
  tol?: ProjectionTolerances;
  axialGroups?: AxialGroupRecord[];
  features?: FeatureRecord[];
  viewName?: string;
  viewRegime?: ViewRegime;
  section?: boolean;
}): { drafting: DraftEntityData[]; diagnostics: RuleDiagnosticRecord[] } {
  const {
    curves,
    cylinders,
    cones,
    vf,
    tol = deriveTolerances('mm', 0.08, 1),
    axialGroups = [],
    features = [],
    viewName = 'VIEW',
    viewRegime = 'clean',
    section = false,
  } = params;

  const entities: DraftEntityData[] = [];
  const diagnostics: RuleDiagnosticRecord[] = [];
  // M21 / Q11: Strictly honor linear paper-to-model axis overshoot without clamping out scale invariance
  const delta = tol.axis_overshoot_model_mm;

  // 1. Axial positions (deduplicated coaxially per R001, R026, R040)
  const { positions, diagnostics: posDiags } = projectedDistinctAxialPositions(
    curves,
    cylinders,
    cones,
    vf,
    tol,
    axialGroups,
    features,
    section
  );
  diagnostics.push(...posDiags);

  // 2. Bolt-circle / polar pattern recognition (R002, R005, R019, R038, R039)
  const { patterns, diagnostics: patDiags } = recognizeSupportedPatterns(positions, curves, tol, viewName);
  diagnostics.push(...patDiags);

  // Map members handled by polar schemes (cardinal/diagonal/radial) so redundant cartesian crosses are suppressed (R021)
  const suppressedCrossPositions = new Set<AxialPosition2D>();
  const centralScopedRadii = new Map<AxialPosition2D, number>();

  for (const pat of patterns) {
    // Emit continuous unbroken PITCH_CIRCLE (R050) with hole-center dash-phase constraint points (R004/R009)
    entities.push({
      kind: 'PITCH_CIRCLE',
      points: sampleCirclePolyline(pat.center[0], pat.center[1], pat.radius),
      sources: ['cad:bolt_circle'],
      primitive: { type: 'circle', center: [pat.center[0], pat.center[1]], radius: pat.radius },
      scope: 'visible_feature',
      physicalCount: pat.members.reduce((s, m) => s + m.physicalCount, 0),
      constraints: pat.members.map((m) => [m.cx, m.cy]),
      clipped: false,
    });

    const maxHoleR = Math.max(...pat.members.map((m) => m.rx), 2.5);
    const hubPos = positions.find((p) => Math.hypot(p.cx - pat.center[0], p.cy - pat.center[1]) <= Math.max(0.4, tol.eps_p * 5));

    if (pat.scheme === 'cardinal_global') {
      // R021 + R039: Global H/V axes extend just past outer bolt holes on pattern; suppress per-hole crosses
      const span = pat.radius + maxHoleR + delta;
      entities.push(
        {
          kind: 'CENTERLINE',
          points: [[pat.center[0] - span, pat.center[1]], [pat.center[0] + span, pat.center[1]]],
          sources: ['cad:polar_global_h'],
          scope: 'visible_feature',
          constraints: [pat.center, ...pat.members.filter((m) => Math.abs(m.cy - pat.center[1]) < 0.5).map((m): Vec2 => [m.cx, m.cy])],
        },
        {
          kind: 'CENTERLINE',
          points: [[pat.center[0], pat.center[1] - span], [pat.center[0], pat.center[1] + span]],
          sources: ['cad:polar_global_v'],
          scope: 'visible_feature',
          constraints: [pat.center, ...pat.members.filter((m) => Math.abs(m.cx - pat.center[0]) < 0.5).map((m): Vec2 => [m.cx, m.cy])],
        }
      );
      for (const m of pat.members) suppressedCrossPositions.add(m);
      if (hubPos) suppressedCrossPositions.add(hubPos);
    } else if (pat.scheme === 'diagonal_diametral') {
      // R020 + R021 + R022 + R028: Two shared diagonal diametral axes through C + suppressed local crosses + central bore scoped strictly
      const usedPair = new Set<number>();
      for (let i = 0; i < pat.members.length; i++) {
        if (usedPair.has(i)) continue;
        const mi = pat.members[i];
        let bestJ = -1;
        let bestErr = Infinity;
        for (let j = i + 1; j < pat.members.length; j++) {
          const mj = pat.members[j];
          const err = Math.hypot((mi.cx - pat.center[0]) + (mj.cx - pat.center[0]), (mi.cy - pat.center[1]) + (mj.cy - pat.center[1]));
          if (err < bestErr) {
            bestErr = err;
            bestJ = j;
          }
        }
        if (bestJ >= 0) {
          usedPair.add(i);
          usedPair.add(bestJ);
          const mj = pat.members[bestJ];
          const dx = mj.cx - mi.cx;
          const dy = mj.cy - mi.cy;
          const dist = Math.hypot(dx, dy);
          if (dist > 1e-4) {
            const ux = dx / dist;
            const uy = dy / dist;
            const ext = Math.max(mi.rx, mj.rx) + delta;
            entities.push({
              kind: 'CENTERLINE',
              points: [[mi.cx - ux * ext, mi.cy - uy * ext], [mj.cx + ux * ext, mj.cy + uy * ext]],
              sources: ['cad:polar_diametral'],
              scope: 'visible_feature',
              constraints: [[mi.cx, mi.cy], pat.center, [mj.cx, mj.cy]],
              secondaryMultiHub: true,
            });
          }
        }
      }
      for (const m of pat.members) suppressedCrossPositions.add(m);
      if (hubPos) {
        // R022: central orthogonal cross scoped tightly around hub/bore (shorter than outer pitch circle!)
        centralScopedRadii.set(hubPos, Math.min(hubPos.rx, pat.radius * 0.68));
      }
    } else if (pat.scheme === 'trilobed_local') {
      // R039: Odd N=3 keeps local orthogonal crosses + unbroken PITCH_CIRCLE; hub gets global central cross
      if (hubPos) {
        centralScopedRadii.set(hubPos, Math.min(hubPos.maxRadius, Math.max(hubPos.rx + 2, pat.radius + 2)));
      }
    } else {
      // Radial local axes (R003) for general polar patterns
      for (const m of pat.members) {
        const dx = m.cx - pat.center[0];
        const dy = m.cy - pat.center[1];
        const rDist = Math.hypot(dx, dy);
        if (rDist > 1e-4) {
          const ux = dx / rDist;
          const uy = dy / rDist;
          const ext = m.rx + delta;
          entities.push({
            kind: 'CENTERMARK',
            points: [[m.cx - ux * ext, m.cy - uy * ext], [m.cx + ux * ext, m.cy + uy * ext]],
            sources: ['cad:radial_local'],
            scope: m.scope,
            constraints: [[m.cx, m.cy]],
          });
          // Re-align tangent/chord mark? No, PITCH_CIRCLE already serves as transverse reference (R003)!
          suppressedCrossPositions.add(m);
        }
      }
    }
  }

  // Filter centermarks cleanly (skip hidden-only orphans in complex/rear regimes per R013)
  const keptCrossCenters: Array<{ cx: number; cy: number; rx: number }> = [];
  const visibleScopedPositions = positions.filter(
    (p) =>
      p.hasVisibleCurve ||
      section ||
      viewRegime === 'clean' ||
      (viewRegime !== 'rear_eclipsed_end' && p.scope !== 'hidden_feature')
  );
  visibleScopedPositions.sort((a, b) => a.rx - b.rx);

  const crossMergeTol = Math.max(0.22, tol.eps_p * 4);
  for (const pos of visibleScopedPositions) {
    if (suppressedCrossPositions.has(pos)) continue;
    // M16: Deduplicate only strictly concentric chamfer/counterbore rings within eps_p*4, preserving 0.3mm offset axes
    if (keptCrossCenters.some((k) => Math.hypot(k.cx - pos.cx, k.cy - pos.cy) <= crossMergeTol)) {
      continue;
    }
    keptCrossCenters.push({ cx: pos.cx, cy: pos.cy, rx: pos.rx });

    const rTarget = centralScopedRadii.get(pos) ?? pos.rx;
    const extU = delta;
    const extV = delta;
    const spanU = rTarget + extU;
    const spanV = (centralScopedRadii.has(pos) ? rTarget : pos.ry) + extV;
    entities.push(
      {
        kind: 'CENTERMARK',
        points: [[pos.cx - spanU * pos.u[0], pos.cy - spanU * pos.u[1]], [pos.cx + spanU * pos.u[0], pos.cy + spanU * pos.u[1]]],
        sources: [pos.source],
        scope: pos.scope,
        axialGroupId: pos.axialGroupId,
        physicalCount: pos.physicalCount,
        constraints: [[pos.cx, pos.cy]],
      },
      {
        kind: 'CENTERMARK',
        points: [[pos.cx - spanV * pos.v[0], pos.cy - spanV * pos.v[1]], [pos.cx + spanV * pos.v[0], pos.cy + spanV * pos.v[1]]],
        sources: [pos.source],
        scope: pos.scope,
        axialGroupId: pos.axialGroupId,
        physicalCount: pos.physicalCount,
        constraints: [[pos.cx, pos.cy]],
      }
    );
  }

  // 3. Longitudinal / side CENTERLINE axes sized strictly by projected axial depth (R007, R008, R037, R043)
  interface SideAxisItem {
    a: Vec2;
    b: Vec2;
    r: number;
    axialGroupId?: string;
    isBore: boolean;
  }
  const sideLines: SideAxisItem[] = [];
  for (const cyl of cylinders) {
    const cosAx = Math.abs(dot3(cyl.axisDir, vf.view_direction));
    if (cosAx >= 0.992) continue;
    // Allow interrupted full bores (e.g. keyway R036) when major arc sweep >= 240 deg OR full cylinders
    if (!cyl.isFull && !(cyl.isBore && cyl.sweepRad >= (220 * Math.PI) / 180)) continue;
    const p0 = add3(cyl.axisPoint, mul3(cyl.axisDir, cyl.sMin));
    const p1 = add3(cyl.axisPoint, mul3(cyl.axisDir, cyl.sMax));
    const a = projPt2(p0, vf);
    const b = projPt2(p1, vf);
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= 0.5) {
      sideLines.push({ a, b, r: cyl.radius, axialGroupId: cyl.axialGroupId, isBore: cyl.isBore });
    }
  }
  for (const cone of cones) {
    const cosAx = Math.abs(dot3(cone.axisDir, vf.view_direction));
    if (cosAx >= 0.992 || !cone.isFull) continue;
    const p0 = add3(cone.axisPoint, mul3(cone.axisDir, cone.sMin));
    const p1 = add3(cone.axisPoint, mul3(cone.axisDir, cone.sMax));
    const a = projPt2(p0, vf);
    const b = projPt2(p1, vf);
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= 0.5) {
      sideLines.push({ a, b, r: Math.max(cone.rMin, cone.rMax), isBore: cone.isBore });
    }
  }

  // Filter longitudinal axes against retained walls in dense/complex regimes (R013)
  const retainedLines: Array<{ a: Vec2; b: Vec2; vis: CurveData['visibility'] }> = [];
  let minVx = Infinity, maxVx = -Infinity, minVy = Infinity, maxVy = -Infinity;
  for (const c of curves) {
    for (const [x, y] of c.points) {
      if (x < minVx) minVx = x;
      if (x > maxVx) maxVx = x;
      if (y < minVy) minVy = y;
      if (y > maxVy) maxVy = y;
    }
    if (c.points.length === 2) {
      retainedLines.push({ a: c.points[0], b: c.points[1], vis: c.visibility });
    }
  }
  const viewMaxSpan = Number.isFinite(minVx) ? Math.max(maxVx - minVx, maxVy - minVy, 1) : 10;

  const groupMap = new Map<string, AxialGroupRecord>();
  for (const g of axialGroups) groupMap.set(g.id, g);

  const usedSide = new Uint8Array(sideLines.length);
  for (let i = 0; i < sideLines.length; i++) {
    if (usedSide[i]) continue;
    usedSide[i] = 1;
    const base = sideLines[i];
    let dx = base.b[0] - base.a[0];
    let dy = base.b[1] - base.a[1];
    const len0 = Math.hypot(dx, dy);
    dx /= len0;
    dy /= len0;
    const nx = -dy;
    const ny = dx;
    const nd0 = nx * base.a[0] + ny * base.a[1];

    const tA0 = dx * base.a[0] + dy * base.a[1];
    const tB0 = dx * base.b[0] + dy * base.b[1];
    const intervals: Array<[number, number]> = [[Math.min(tA0, tB0), Math.max(tA0, tB0)]];
    let maxRadius = base.r;
    const grp = base.axialGroupId ? groupMap.get(base.axialGroupId) : undefined;

    for (let j = i + 1; j < sideLines.length; j++) {
      if (usedSide[j]) continue;
      const cand = sideLines[j];
      let cdx = cand.b[0] - cand.a[0];
      let cdy = cand.b[1] - cand.a[1];
      const clen = Math.hypot(cdx, cdy);
      if (clen < 1e-5) continue;
      cdx /= clen;
      cdy /= clen;
      if (Math.abs(dx * cdx + dy * cdy) < 0.999) continue;
      const dA = Math.abs(nx * cand.a[0] + ny * cand.a[1] - nd0);
      const dB = Math.abs(nx * cand.b[0] + ny * cand.b[1] - nd0);
      if (dA <= Math.max(0.08, tol.eps_p * 2) && dB <= Math.max(0.08, tol.eps_p * 2)) {
        // R037: only unite intervals across wide gap if same verified AxialGroupRecord OR main datum hub axis
        const sameGroup = Boolean(base.axialGroupId && cand.axialGroupId && base.axialGroupId === cand.axialGroupId);
        const ta = dx * cand.a[0] + dy * cand.a[1];
        const tb = dx * cand.b[0] + dy * cand.b[1];
        const cMin = Math.min(ta, tb);
        const cMax = Math.max(ta, tb);
        const gap = Math.max(cMin - Math.max(...intervals.map((iv) => iv[1])), Math.min(...intervals.map((iv) => iv[0])) - cMax);
        if (sameGroup || gap <= Math.max(1.5, maxRadius * 1.1) || (Math.abs(nd0) <= 0.5 && maxRadius >= 12)) {
          usedSide[j] = 1;
          intervals.push([cMin, cMax]);
          if (cand.r > maxRadius) maxRadius = cand.r;
        }
      }
    }

    const coaxialGapTol = grp?.hasAirGap
      ? Math.max(1.5, grp.maxGapMm + 1.5)
      : maxRadius >= 12
        ? Math.min(28, Math.max(1.5, maxRadius * 1.1))
        : 1.5;
    const mergedIntervals = mergeIntervalList(intervals, coaxialGapTol);

    for (const [u, v] of mergedIntervals) {
      const span = v - u;
      // R007 + R043 + M21: L_asse = L_p + 2*delta where delta scales linearly with 1/scale (capped only on sub-mm micro segments)
      const ext = Math.min(delta, Math.max(0.35, span * 0.25));
      const pStart: Vec2 = [dx * (u - ext) + nx * nd0, dy * (u - ext) + ny * nd0];
      const pEnd: Vec2 = [dx * (v + ext) + nx * nd0, dy * (v + ext) + ny * nd0];
      const axisLen = Math.hypot(pEnd[0] - pStart[0], pEnd[1] - pStart[1]);

      if (viewRegime !== 'clean') {
        const isPrimarySpanAxis = axisLen >= Math.max(45, viewMaxSpan * 0.72);
        const plusD: number[] = [];
        const minusD: number[] = [];
        for (const rl of retainedLines) {
          const rdx = rl.b[0] - rl.a[0];
          const rdy = rl.b[1] - rl.a[1];
          const rlen = Math.hypot(rdx, rdy);
          if (rlen < 2.0) continue;
          if (Math.abs(dx * (rdx / rlen) + dy * (rdy / rlen)) < 0.992) continue;
          const signed = nx * (rl.a[0] - pStart[0]) + ny * (rl.a[1] - pStart[1]);
          const dPerp = Math.abs(signed);
          if (dPerp < 0.8 || dPerp > 85) continue;
          const rt0 = dx * (rl.a[0] - pStart[0]) + dy * (rl.a[1] - pStart[1]);
          const rt1 = dx * (rl.b[0] - pStart[0]) + dy * (rl.b[1] - pStart[1]);
          const ov = Math.min(axisLen, Math.max(rt0, rt1)) - Math.max(0, Math.min(rt0, rt1));
          if (ov >= Math.min(axisLen * 0.35, rlen * 0.55)) {
            if (signed > 0) plusD.push(dPerp);
            else minusD.push(dPerp);
          }
        }
        let hasSymWall = false;
        for (const dp of plusD) {
          for (const dm of minusD) {
            if (Math.abs(dp - dm) <= 0.65) {
              hasSymWall = true;
              break;
            }
          }
          if (hasSymWall) break;
        }
        if (!hasSymWall && !isPrimarySpanAxis) {
          // R013: Suppress orphan hidden side-bolt centerlines in dense elevations
          continue;
        }
      }

      entities.push({
        kind: 'CENTERLINE',
        points: [pStart, pEnd],
        sources: ['cad:cylinder_axis'],
        scope: grp ? 'visible_feature' : 'visible_feature',
        ...(base.axialGroupId ? { axialGroupId: base.axialGroupId } : {}),
        ...(grp ? { physicalCount: grp.physicalCount } : {}),
        constraints: [[dx * ((u + v) * 0.5) + nx * nd0, dy * ((u + v) * 0.5) + ny * nd0]],
      });
    }
  }

  // 4. Certified oblique arm (C_SMALL -> C_BIG exact stop) & horizontal slot (C_BIG -> C_SLOT) feature axes
  const featAxes = buildCertifiedFeatureAxes(positions, curves, tol, delta);
  // Rule A: Whenever a circular feature's center lies on a detected inclined principal axis,
  // eliminate the standard H/V centermark cross at that center and align the crosshair with
  // the inclined axis: the collinear leg is unified with cad:oblique_feature_axis (zero overlap
  // or dash discontinuity), and the perpendicular leg passes through the center sized to the
  // outer circumference + delta. Works for ANY inclination angle.
  const obliqueMergeTol = Math.max(0.35, tol.eps_p * 6);
  for (const fa of featAxes) {
    if (!fa.sources.includes('cad:oblique_feature_axis') || !fa.constraints || fa.constraints.length < 2) continue;
    const cSmall = fa.constraints[0];
    const [pStart, pEnd] = fa.points;
    const adx = pEnd[0] - pStart[0];
    const ady = pEnd[1] - pStart[1];
    const alen = Math.hypot(adx, ady);
    if (alen < 1e-5) continue;
    const ux = adx / alen;
    const uy = ady / alen;
    const nx = -uy;
    const ny = ux;
    const extR = Math.hypot(cSmall[0] - pStart[0], cSmall[1] - pStart[1]);
    if (extR < 0.5) continue;

    // Remove standard H/V CENTERMARK segments centered on cSmall
    for (let k = entities.length - 1; k >= 0; k--) {
      const e = entities[k];
      if (e.kind !== 'CENTERMARK' || e.points.length !== 2) continue;
      const mx = (e.points[0][0] + e.points[1][0]) * 0.5;
      const my = (e.points[0][1] + e.points[1][1]) * 0.5;
      if (Math.hypot(mx - cSmall[0], my - cSmall[1]) <= obliqueMergeTol) {
        entities.splice(k, 1);
      }
    }

    // Add single perpendicular leg passing through cSmall sized to outer circumference + delta
    entities.push({
      kind: 'CENTERLINE',
      points: [
        [cSmall[0] - nx * extR, cSmall[1] - ny * extR],
        [cSmall[0] + nx * extR, cSmall[1] + ny * extR],
      ],
      sources: ['cad:oblique_cross_perp'],
      scope: 'visible_feature',
      constraints: [cSmall],
    });
  }
  entities.push(...featAxes);

  // 5. Global symmetry axes (reusing existing centerlines; skip H/V axis bloat through diagonal_diametral hubs per R022)
  const hasDiagPattern = patterns.some((p) => p.scheme === 'diagonal_diametral');
  const symAxes = hasDiagPattern ? [] : detectSymmetryAxes(curves, entities, delta);
  entities.push(...symAxes);

  // 6. Collinearity unification & ISO precedence against visible edges (R008, R011, R050, M20)
  return {
    drafting: resolveDraftingCollinearity(entities, curves, axialGroups, tol),
    diagnostics,
  };
}

export interface DetectedSlot2D {
  center: Vec2;
  endA: Vec2;
  endB: Vec2;
  axisDir: Vec2;
  radius: number;
  halfSpan: number;
  evidence: string;
}

export interface ObliqueAxisSegment {
  start: Vec2;
  end: Vec2;
  direction: Vec2;
  extensionMm: number;
  distanceMm: number;
}

/**
 * Pure oblique axis builder:
 *   D = normalize(C_BIG - C_SMALL)
 *   start = C_SMALL - D * extensionMm  (default extension controlled by caller, e.g. 3 mm on sheet / scale)
 *   end   = C_BIG                      (terminates EXACTLY at C_BIG, NEVER extends beyond C_BIG)
 */
export function createObliqueAxis(
  smallCenter: Vec2,
  largeCenter: Vec2,
  extensionMm = 3
): ObliqueAxisSegment | null {
  const dx = largeCenter[0] - smallCenter[0];
  const dy = largeCenter[1] - smallCenter[1];
  const dist = Math.hypot(dx, dy);
  if (!Number.isFinite(dist) || dist < 1e-4) return null;
  const ext = Number.isFinite(extensionMm) && extensionMm >= 0 ? extensionMm : 0;
  const ux = dx / dist;
  const uy = dy / dist;
  return {
    start: [smallCenter[0] - ux * ext, smallCenter[1] - uy * ext],
    end: [largeCenter[0], largeCenter[1]],
    direction: [ux, uy],
    extensionMm: ext,
    distanceMm: dist,
  };
}

/**
 * Recognizes 2D slots (asole) formed by two equal-radius opposing semicircular end arcs
 * connected by two parallel straight wall segments.
 * Computes C_SLOT strictly as the geometric midpoint between the two arc centers.
 */
function extractStraightSegments2D(
  curves: CurveData[],
  minLen: number,
  devTol: number
): Array<{ a: Vec2; b: Vec2; dir: Vec2; len: number }> {
  const out: Array<{ a: Vec2; b: Vec2; dir: Vec2; len: number }> = [];
  for (const c of curves) {
    if (c.visibility !== 'VISIBLE' || c.primitive || c.points.length < 2) continue;
    const a = c.points[0];
    const b = c.points[c.points.length - 1];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len < minLen) continue;
    const ux = dx / len;
    const uy = dy / len;
    let isCollinear = true;
    for (let i = 1; i < c.points.length - 1; i++) {
      const p = c.points[i];
      const perp = Math.abs((p[0] - a[0]) * -uy + (p[1] - a[1]) * ux);
      if (perp > devTol) {
        isCollinear = false;
        break;
      }
    }
    if (isCollinear) {
      out.push({ a, b, dir: [ux, uy], len });
    }
  }
  return out;
}

export function detectSlotCenters2D(
  curves: CurveData[],
  tol: ProjectionTolerances = deriveTolerances('mm', 0.08, 1)
): DetectedSlot2D[] {
  interface SemiArc {
    center: Vec2;
    radius: number;
    midDir: Vec2; // outward unit vector pointing toward the middle of the semicircular arc
  }
  const arcs: SemiArc[] = [];
  const straightSegs = extractStraightSegments2D(curves, 0.8, Math.max(0.08, tol.eps_p * 1.5));

  for (const c of curves) {
    if (c.visibility !== 'VISIBLE') continue;
    const p = c.primitive;
    if (p?.type === 'arc' && p.radius > 0.4) {
      const sweep = p.ccw
        ? ((p.endAngle - p.startAngle) % TWO_PI + TWO_PI) % TWO_PI
        : ((p.startAngle - p.endAngle) % TWO_PI + TWO_PI) % TWO_PI;
      if (sweep >= (150 * Math.PI) / 180 && sweep <= (210 * Math.PI) / 180) {
        const midAngle = p.ccw ? p.startAngle + sweep * 0.5 : p.startAngle - sweep * 0.5;
        arcs.push({
          center: [p.center[0], p.center[1]],
          radius: p.radius,
          midDir: [Math.cos(midAngle), Math.sin(midAngle)],
        });
      }
    }
  }

  const rTol = Math.max(0.18, tol.eps_p * 3);
  const used = new Uint8Array(arcs.length);
  const slots: DetectedSlot2D[] = [];

  for (let i = 0; i < arcs.length; i++) {
    if (used[i]) continue;
    for (let j = i + 1; j < arcs.length; j++) {
      if (used[j]) continue;
      const a = arcs[i];
      const b = arcs[j];
      if (Math.abs(a.radius - b.radius) > rTol) continue;
      const dx = b.center[0] - a.center[0];
      const dy = b.center[1] - a.center[1];
      const dist = Math.hypot(dx, dy);
      if (dist < a.radius * 0.35) continue;
      const ux = dx / dist;
      const uy = dy / dist;
      // Opposing semicircular caps: arc A opens away from B, arc B opens away from A
      const openA = -(a.midDir[0] * ux + a.midDir[1] * uy);
      const openB = b.midDir[0] * ux + b.midDir[1] * uy;
      if (openA < 0.9 || openB < 0.9) continue;

      // Verify both straight side walls at ±radius parallel to axis between arc centers
      const nx = -uy;
      const ny = ux;
      const cAx = a.center[0];
      const cAy = a.center[1];
      let hasPlusWall = false;
      let hasMinusWall = false;
      for (const s of straightSegs) {
        if (Math.abs(s.dir[0] * ux + s.dir[1] * uy) < 0.985) continue;
        const saPerp = (s.a[0] - cAx) * nx + (s.a[1] - cAy) * ny;
        const sbPerp = (s.b[0] - cAx) * nx + (s.b[1] - cAy) * ny;
        if (Math.abs(saPerp - sbPerp) > rTol) continue;
        const avgPerp = (saPerp + sbPerp) * 0.5;
        if (Math.abs(Math.abs(avgPerp) - a.radius) > rTol * 1.5) continue;
        const t0 = (s.a[0] - cAx) * ux + (s.a[1] - cAy) * uy;
        const t1 = (s.b[0] - cAx) * ux + (s.b[1] - cAy) * uy;
        const ov = Math.min(dist, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1));
        if (ov >= dist * 0.55) {
          if (avgPerp > 0) hasPlusWall = true;
          else hasMinusWall = true;
        }
      }
      if (!hasPlusWall || !hasMinusWall) continue;

      used[i] = 1;
      used[j] = 1;
      slots.push({
        center: [(a.center[0] + b.center[0]) * 0.5, (a.center[1] + b.center[1]) * 0.5],
        endA: [a.center[0], a.center[1]],
        endB: [b.center[0], b.center[1]],
        axisDir: [ux, uy],
        radius: (a.radius + b.radius) * 0.5,
        halfSpan: dist * 0.5,
        evidence: 'paired_semicircular_arcs_with_parallel_walls',
      });
      break;
    }
  }

  return slots;
}

/**
 * Generates certified feature-linked oblique arm (C_SMALL -> C_BIG) and horizontal slot (C_BIG -> C_SLOT)
 * centerlines ONLY when verified by geometric/topological arm or alignment evidence.
 * Both axes share C_BIG identically with zero gap and zero overshoot past C_BIG.
 */
export function buildCertifiedFeatureAxes(
  positions: AxialPosition2D[],
  curves: CurveData[],
  tol: ProjectionTolerances = deriveTolerances('mm', 0.08, 1),
  extensionMm = 3
): DraftEntityData[] {
  const out: DraftEntityData[] = [];
  const visBores = positions.filter((p) => p.hasVisibleCurve && p.isFull && p.maxRadius >= 0.5);
  if (visBores.length === 0) return out;

  // Deduplicate strictly concentric positions keeping the largest outer/bore record for center lookup
  const uniqueCenters: Array<{ center: Vec2; radius: number; pos: AxialPosition2D }> = [];
  const mergeTol = Math.max(0.25, tol.eps_p * 5);
  for (const p of [...visBores].sort((a, b) => b.maxRadius - a.maxRadius)) {
    if (uniqueCenters.some((u) => Math.hypot(u.center[0] - p.cx, u.center[1] - p.cy) <= mergeTol)) {
      continue;
    }
    uniqueCenters.push({ center: [p.cx, p.cy], radius: p.maxRadius, pos: p });
  }

  const straightSegs = extractStraightSegments2D(curves, 2.0, Math.max(0.08, tol.eps_p * 1.5));

  const slots = detectSlotCenters2D(curves, tol);
  let primaryBig: { center: Vec2; radius: number; pos: AxialPosition2D } | null = null;

  // 1. Verify C_SMALL -> C_BIG oblique arm relationships via flanking (parallel or tapered tangent) arm walls
  if (uniqueCenters.length >= 2) {
    // Sort by radius descending so primaryBig is the dominant hub bore
    uniqueCenters.sort((a, b) => b.radius - a.radius);
    const big = uniqueCenters[0];
    for (let i = 1; i < uniqueCenters.length; i++) {
      const small = uniqueCenters[i];
      if (big.radius <= small.radius * 1.12) continue;
      const dx = big.center[0] - small.center[0];
      const dy = big.center[1] - small.center[1];
      const dist = Math.hypot(dx, dy);
      if (dist <= big.radius + small.radius * 0.5) continue;
      const ux = dx / dist;
      const uy = dy / dist;
      // Require genuinely oblique relation (not already handled by H/V symmetry axes)
      if (Math.abs(ux) <= 0.08 || Math.abs(uy) <= 0.08) continue;

      // Verify two opposing arm walls flanking D (allows tapered tangent walls connecting R_SMALL and R_BIG)
      const nx = -uy;
      const ny = ux;
      let plusWall = false;
      let minusWall = false;
      for (const s of straightSegs) {
        const align = Math.abs(s.dir[0] * ux + s.dir[1] * uy);
        if (align < 0.72) continue;
        const t0 = (s.a[0] - small.center[0]) * ux + (s.a[1] - small.center[1]) * uy;
        const t1 = (s.b[0] - small.center[0]) * ux + (s.b[1] - small.center[1]) * uy;
        const ov = Math.min(dist, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1));
        if (ov < dist * 0.25) continue;
        const dMid = ((s.a[0] + s.b[0]) * 0.5 - small.center[0]) * nx + ((s.a[1] + s.b[1]) * 0.5 - small.center[1]) * ny;
        if (Math.abs(dMid) > big.radius * 2.2) continue;
        if (dMid > 0) plusWall = true;
        else minusWall = true;
      }
      if (!plusWall || !minusWall) continue;

      let smallOuterRadius = small.radius;
      for (const c of curves) {
        if (c.visibility !== 'VISIBLE') continue;
        const pr = c.primitive;
        if (pr?.type !== 'circle' && pr?.type !== 'arc') continue;
        if (Math.hypot(pr.center[0] - small.center[0], pr.center[1] - small.center[1]) <= mergeTol) {
          if (pr.radius > smallOuterRadius) smallOuterRadius = pr.radius;
        }
      }
      const axis = createObliqueAxis(small.center, big.center, smallOuterRadius + extensionMm);
      if (!axis) continue;
      primaryBig = big;
      out.push({
        kind: 'CENTERLINE',
        points: [axis.start, axis.end],
        sources: ['cad:oblique_feature_axis'],
        scope: 'visible_feature',
        constraints: [small.center, big.center],
        clipped: true,
      });
      break;
    }
  }

  // 2. Verify C_BIG -> C_SLOT horizontal axis when slot midpoint aligns horizontally with primary hub hole
  // Supports both horizontal slots (axisDir ~ [1,0]) and vertical slots (axisDir ~ [0,1], as in lever-arm lugs).
  if (slots.length > 0 && uniqueCenters.length > 0) {
    const big = primaryBig ?? [...uniqueCenters].sort((a, b) => b.radius - a.radius)[0];
    const hTol = Math.max(0.5, tol.eps_p * 6);
    for (const slot of slots) {
      const dy = Math.abs(slot.center[1] - big.center[1]);
      const dx = Math.abs(slot.center[0] - big.center[0]);
      if (dy > hTol || dx <= big.radius * 0.8) continue;
      const isHorizSlot = Math.abs(slot.axisDir[1]) <= 0.15;
      const isVertSlot = Math.abs(slot.axisDir[0]) <= 0.15;
      if (!isHorizSlot && !isVertSlot) continue;
      out.push({
        kind: 'CENTERLINE',
        points: [big.center, slot.center],
        sources: ['cad:slot_feature_axis'],
        scope: 'visible_feature',
        constraints: [big.center, slot.center],
        clipped: true,
      });
      break;
    }
  }

  return out;
}
