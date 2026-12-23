import type { ConeFeature, CylinderFeature } from '../../stepLoader.ts';
import type {
  CurveData,
  DraftEntityData,
  RuleDiagnosticRecord,
  Vec2,
  ViewFrame,
} from '../../types.ts';
import { dot3 } from '../../frames.ts';

export interface IsoAxisRulesContext {
  viewName: string;
  vf: ViewFrame;
  curves: CurveData[];
  drafting: DraftEntityData[];
  cylinders?: CylinderFeature[];
  cones?: ConeFeature[];
  axisOvershootMm?: number;
}

export interface IsoAxisRulesResult {
  drafting: DraftEntityData[];
  diagnostics: RuleDiagnosticRecord[];
  normalizedAxesCount: number;
  removedObliqueCrossesCount: number;
  removedPcdDiagonalsCount: number;
}

/**
 * ISO 128-20 / 128-24 Axis & Centermark Rules:
 * - Normalizes hole axis overshoot strictly to targetOvershootMm (default 2.0 mm).
 * - Permits hole crosshairs (CENTERMARK) only when viewed axially/normally or backed by circle/arc primitive.
 * - Rejects oblique radial diagonals (`cad:radial_local`) on circular bolt patterns (PCD).
 */
export class IsoAxisRules {
  readonly defaultOvershootMm: number;

  constructor(defaultOvershootMm = 2.0) {
    this.defaultOvershootMm = defaultOvershootMm;
  }

  apply(ctx: IsoAxisRulesContext): IsoAxisRulesResult {
    const diagnostics: RuleDiagnosticRecord[] = [];
    const targetOvershoot = ctx.axisOvershootMm ?? this.defaultOvershootMm;
    const cylinders = ctx.cylinders ?? [];
    const cones = ctx.cones ?? [];

    const circularCenters: Array<{ cx: number; cy: number; r: number }> = [];
    for (const c of ctx.curves) {
      const p = c.primitive;
      if (p?.type === 'circle' || p?.type === 'arc') {
        circularCenters.push({ cx: p.center[0], cy: p.center[1], r: p.radius });
      }
    }

    const pcdCircles = ctx.drafting
      .filter((d) => d.kind === 'PITCH_CIRCLE' && d.primitive?.type === 'circle')
      .map((d) => d.primitive as { type: 'circle'; center: Vec2; radius: number });

    let normalizedAxesCount = 0;
    let removedObliqueCrossesCount = 0;
    let removedPcdDiagonalsCount = 0;
    const out: DraftEntityData[] = [];

    for (const ent of ctx.drafting) {
      if (ent.kind === 'CENTERMARK' && ent.points.length === 2) {
        const [a, b] = ent.points;
        const mid: Vec2 = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
        const halfLen = Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.5;

        if (pcdCircles.length > 0 && ent.sources.includes('cad:radial_local')) {
          const dx = b[0] - a[0];
          const dy = b[1] - a[1];
          const ang = Math.abs(Math.atan2(dy, dx));
          const mod90 = ang % (Math.PI / 2);
          const distFromCard = Math.min(mod90, Math.PI / 2 - mod90);
          if (distFromCard > (12 * Math.PI) / 180) {
            removedPcdDiagonalsCount++;
            continue;
          }
        }

        const hasCircleMatch = circularCenters.some(
          (cc) => Math.hypot(cc.cx - mid[0], cc.cy - mid[1]) <= Math.max(0.6, cc.r * 0.15)
        );
        const hasNormalBrepAxis =
          cylinders.some((cyl) => Math.abs(dot3(cyl.axisDir, ctx.vf.view_direction)) >= 0.992) ||
          cones.some((cone) => Math.abs(dot3(cone.axisDir, ctx.vf.view_direction)) >= 0.992);

        if ((cylinders.length > 0 || cones.length > 0) && !hasCircleMatch && !hasNormalBrepAxis && halfLen < 120) {
          removedObliqueCrossesCount++;
          continue;
        }
      }

      if (
        (ent.kind === 'CENTERMARK' || ent.kind === 'CENTERLINE') &&
        ent.points.length === 2 &&
        ent.sources.some((s) => s.includes('circle') || s.includes('axial') || s.includes('bore'))
      ) {
        const [a, b] = ent.points;
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const len = Math.hypot(dx, dy);
        const mid: Vec2 = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
        const matchedCircle = circularCenters.find((cc) => Math.hypot(cc.cx - mid[0], cc.cy - mid[1]) <= 0.35);
        if (matchedCircle && len > 1e-4 && matchedCircle.r > 0.5) {
          const expectedSpan = 2 * (matchedCircle.r + targetOvershoot);
          if (
            !ent.sources.some((s) => s.includes('polar_global')) &&
            len > expectedSpan + targetOvershoot * 0.75 &&
            len <= matchedCircle.r * 6.0
          ) {
            const ux = dx / len;
            const uy = dy / len;
            const half = matchedCircle.r + targetOvershoot;
            out.push({
              ...ent,
              points: [
                [mid[0] - ux * half, mid[1] - uy * half],
                [mid[0] + ux * half, mid[1] + uy * half],
              ],
            });
            normalizedAxesCount++;
            continue;
          }
        }
      }

      out.push(ent);
    }

    if (removedObliqueCrossesCount > 0 || removedPcdDiagonalsCount > 0) {
      diagnostics.push({
        ruleId: 'ISO_AXIS_RULES',
        view: ctx.viewName,
        targetId: `${out.length}_axes`,
        operation: 'normalize_and_prune_axes',
        residualOrTolerance: `norm=${normalizedAxesCount}, obliqueRemoved=${removedObliqueCrossesCount}, pcdDiagRemoved=${removedPcdDiagonalsCount}`,
        outcome: 'OK',
        reason: 'Regole assi e croci assiali ISO applicate',
      });
    }

    return {
      drafting: out,
      diagnostics,
      normalizedAxesCount,
      removedObliqueCrossesCount,
      removedPcdDiagonalsCount,
    };
  }
}
