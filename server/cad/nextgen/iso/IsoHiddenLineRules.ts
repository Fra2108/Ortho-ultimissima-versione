import type { CurveData, RuleDiagnosticRecord, Vec2 } from '../../types.ts';

export interface IsoHiddenLineRulesContext {
  viewName: string;
  curves: CurveData[];
  minHiddenLengthMm?: number;
  collinearTolMm?: number;
}

export interface IsoHiddenLineRulesResult {
  curves: CurveData[];
  diagnostics: RuleDiagnosticRecord[];
  removedMicroHiddenCount: number;
  removedCollinearHiddenCount: number;
  uncertaintyConflictsCount: number;
}

function dist2(a: Vec2, b: Vec2): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function polyLen(pts: Vec2[]): number {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += dist2(pts[i - 1], pts[i]);
  return l;
}

function pointToSegDist(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  if (l2 <= 1e-12) return dist2(p, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/**
 * ISO 128-24 Hidden-Line Hygiene Rules:
 * - Drops sub-threshold hidden fragments (< minHiddenLengthMm) that create dashed visual noise.
 * - Drops residual hidden straight segments wholly occluded by a collinear visible edge.
 * - Audits uncertain hidden curves for diagnostic transparency.
 */
export class IsoHiddenLineRules {
  readonly minHiddenLengthMm: number;
  readonly collinearTolMm: number;

  constructor(minHiddenLengthMm = 0.25, collinearTolMm = 0.08) {
    this.minHiddenLengthMm = minHiddenLengthMm;
    this.collinearTolMm = collinearTolMm;
  }

  apply(ctx: IsoHiddenLineRulesContext): IsoHiddenLineRulesResult {
    const minLen = ctx.minHiddenLengthMm ?? this.minHiddenLengthMm;
    const tol = ctx.collinearTolMm ?? this.collinearTolMm;
    const diagnostics: RuleDiagnosticRecord[] = [];

    const visibleSegs: Array<{ a: Vec2; b: Vec2 }> = [];
    for (const c of ctx.curves) {
      if (c.visibility !== 'VISIBLE') continue;
      for (let i = 0; i + 1 < c.points.length; i++) {
        if (dist2(c.points[i], c.points[i + 1]) >= minLen) {
          visibleSegs.push({ a: c.points[i], b: c.points[i + 1] });
        }
      }
    }

    let removedMicroHiddenCount = 0;
    let removedCollinearHiddenCount = 0;
    let uncertaintyConflictsCount = 0;
    const out: CurveData[] = [];

    for (const c of ctx.curves) {
      if (c.visibility === 'HIDDEN') {
        if (c.uncertainty) uncertaintyConflictsCount++;
        const len = c.primitive?.type === 'circle' ? 2 * Math.PI * c.primitive.radius : polyLen(c.points);
        if (len < minLen) {
          removedMicroHiddenCount++;
          continue;
        }
        if (!c.primitive && c.points.length === 2 && visibleSegs.length > 0 && visibleSegs.length <= 400) {
          const [a, b] = c.points;
          const mid: Vec2 = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
          const hiddenUnderVisible = visibleSegs.some(
            (vs) =>
              pointToSegDist(a, vs.a, vs.b) <= tol &&
              pointToSegDist(b, vs.a, vs.b) <= tol &&
              pointToSegDist(mid, vs.a, vs.b) <= tol
          );
          if (hiddenUnderVisible) {
            removedCollinearHiddenCount++;
            continue;
          }
        }
      }
      out.push(c);
    }

    if (removedMicroHiddenCount > 0 || removedCollinearHiddenCount > 0) {
      diagnostics.push({
        ruleId: 'ISO_HIDDEN_LINE_RULES',
        view: ctx.viewName,
        targetId: `${out.filter((c) => c.visibility === 'HIDDEN').length}_hidden`,
        operation: 'hidden_line_hygiene',
        residualOrTolerance: `microRemoved=${removedMicroHiddenCount}, collinearRemoved=${removedCollinearHiddenCount}`,
        outcome: 'OK',
        reason: 'Rimozione frammenti nascosti degeneri e tratti nascosti coperti da spigoli visibili',
      });
    }

    return {
      curves: out,
      diagnostics,
      removedMicroHiddenCount,
      removedCollinearHiddenCount,
      uncertaintyConflictsCount,
    };
  }
}
