import type { Stroke } from '../types.ts';

export type RenderProfile = 'diagnostic' | 'technical' | 'didactic';

export interface StrokeStyleSpec {
  widthMm: number;
  baseDashMm: number[];
}

export interface TangentStyleConfig {
  phantomWidthMm: number;
  phantomDashMm: number[];
  phantomColorTechnical: string;
  phantomColorDiagnostic: string;
  phantomColorDidactic: string;
  thinContinuousWidthMm: number;
  thinContinuousColorTechnical: string;
  thinContinuousColorDiagnostic: string;
  thinContinuousColorDidactic: string;
}

export const DEFAULT_TANGENT_STYLE: TangentStyleConfig = {
  phantomWidthMm: 0.14,
  phantomDashMm: [4.5, 1.2, 0.8, 1.2],
  phantomColorTechnical: '#8592a6',
  phantomColorDiagnostic: '#94a3b8',
  phantomColorDidactic: '#f59e0b',
  thinContinuousWidthMm: 0.15,
  thinContinuousColorTechnical: '#475569',
  thinContinuousColorDiagnostic: '#64748b',
  thinContinuousColorDidactic: '#d97706',
};

export interface AdaptiveDashResult {
  dash: number[];
  dashOffset: number;
}

export function normAngle2Pi(rad: number): number {
  const twoPi = Math.PI * 2;
  return ((rad % twoPi) + twoPi) % twoPi;
}

export function strokeArcLength(stroke: Stroke): number {
  const prim = stroke.primitive;
  if (prim) {
    if (prim.type === 'circle') return 2 * Math.PI * prim.radius;
    if (prim.type === 'arc') {
      const twoPi = Math.PI * 2;
      const d = prim.ccw
        ? ((prim.endAngle - prim.startAngle) % twoPi + twoPi) % twoPi
        : ((prim.startAngle - prim.endAngle) % twoPi + twoPi) % twoPi;
      return prim.radius * (d < 1e-4 ? twoPi : d);
    }
    if (prim.type === 'ellipse') {
      const h = Math.pow((prim.rx - prim.ry) / Math.max(1e-6, prim.rx + prim.ry), 2);
      const perim = Math.PI * (prim.rx + prim.ry) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
      if (prim.isFull) return perim;
      const twoPi = Math.PI * 2;
      const d = prim.ccw
        ? ((prim.endAngle - prim.startAngle) % twoPi + twoPi) % twoPi
        : ((prim.startAngle - prim.endAngle) % twoPi + twoPi) % twoPi;
      return perim * ((d < 1e-4 ? twoPi : d) / twoPi);
    }
  }
  let len = 0;
  for (let i = 0; i + 1 < stroke.points.length; i++) {
    len += Math.hypot(
      stroke.points[i + 1][0] - stroke.points[i][0],
      stroke.points[i + 1][1] - stroke.points[i][1]
    );
  }
  return len;
}

export function isClosedStroke(stroke: Stroke): boolean {
  if (stroke.primitive?.type === 'circle') return true;
  if (stroke.primitive?.type === 'ellipse' && stroke.primitive.isFull) return true;
  if (stroke.primitive?.type === 'spline' && stroke.primitive.closed) return true;
  if (stroke.points.length < 3) return false;
  const first = stroke.points[0];
  const last = stroke.points[stroke.points.length - 1];
  return Math.hypot(first[0] - last[0], first[1] - last[1]) <= 1e-3;
}

export function computeAdaptiveDash(
  baseDash: number[],
  totalLen: number,
  closed: boolean,
  strokeKind?: string,
  stroke?: Stroke
): AdaptiveDashResult {
  if (baseDash.length === 0 || !Number.isFinite(totalLen) || totalLen <= 0.01) {
    return { dash: baseDash, dashOffset: 0 };
  }

  // 2-entry dash-gap pattern (ISO HIDDEN line)
  if (baseDash.length === 2) {
    if (closed) {
      const n = Math.max(4, Math.round(totalLen / 5.5));
      const period = totalLen / n;
      return { dash: [Number((period * 0.68).toFixed(4)), Number((period * 0.32).toFixed(4))], dashOffset: 0 };
    }
    if (totalLen < 2.2) {
      const n = 2;
      const gap = Math.max(0.25, totalLen * 0.2);
      const dash = (totalLen - gap) / n;
      return { dash: [Number(dash.toFixed(4)), Number(gap.toFixed(4))], dashOffset: 0 };
    }
    if (totalLen < 6.5) {
      const n = Math.max(2, Math.round(totalLen / 2.2));
      const gap = Math.min(1.0, Math.max(0.35, totalLen / (n * 3.2)));
      const dash = (totalLen - (n - 1) * gap) / n;
      return { dash: [Number(dash.toFixed(4)), Number(gap.toFixed(4))], dashOffset: 0 };
    }
    const n = Math.max(2, Math.round((totalLen + 1.8) / 5.5));
    const gap = Math.min(2.0, Math.max(1.0, totalLen / (n * 3.2)));
    const dash = (totalLen - (n - 1) * gap) / n;
    return { dash: [Number(dash.toFixed(4)), Number(gap.toFixed(4))], dashOffset: 0 };
  }

  // 4-entry long-gap-dot-gap pattern (CENTERLINE, CENTERMARK, PITCH_CIRCLE, SYMMETRY_AXIS, CUTTING_PLANE)
  if (baseDash.length === 4) {
    if (closed) {
      // R004/R009: Align circular pitch dash phase with constrained bolt-hole centers
      const holeCount = stroke?.constraints?.length ?? 0;
      const baseK = Math.max(4, Math.round(totalLen / 13));
      const k =
        strokeKind === 'PITCH_CIRCLE' && holeCount >= 3
          ? Math.max(holeCount, Math.round(baseK / holeCount) * holeCount)
          : baseK;
      const period = totalLen / k;
      const longDash = period * 0.62;
      const gap = period * 0.14;
      const dot = period * 0.10;
      let dashOffset = 0;

      if (
        strokeKind === 'PITCH_CIRCLE' &&
        holeCount >= 1 &&
        (stroke?.primitive?.type === 'circle' || stroke?.primitive?.type === 'arc')
      ) {
        const cx = stroke.primitive.center[0];
        const cy = stroke.primitive.center[1];
        const r = stroke.primitive.radius;
        const [hx, hy] = stroke.constraints![0];
        const theta0 = normAngle2Pi(Math.atan2(hy - cy, hx - cx));
        const s0 = r * theta0;
        dashOffset = (((longDash * 0.5 - s0) % period) + period) % period;
      }

      return {
        dash: [
          Number(longDash.toFixed(4)),
          Number(gap.toFixed(4)),
          Number(dot.toFixed(4)),
          Number(gap.toFixed(4)),
        ],
        dashOffset: Number(dashOffset.toFixed(4)),
      };
    }
    const isAxisOrMark =
      strokeKind === 'CENTERMARK' || strokeKind === 'SYMMETRY_AXIS' || strokeKind === 'CENTERLINE';
    // Small hole crosshairs (< 11.5mm): ISO continuous thin 0.18mm cross guarantees crisp "+" intersection at center
    if (strokeKind === 'CENTERMARK' && totalLen < 11.5 && !stroke?.secondaryMultiHub) {
      return { dash: [], dashOffset: 0 };
    }
    if (totalLen < 3.2) {
      const n = 2;
      const gap = Math.max(0.3, totalLen * 0.18);
      const dash = (totalLen - gap) / n;
      return { dash: [Number(dash.toFixed(4)), Number(gap.toFixed(4))], dashOffset: 0 };
    }
    if (isAxisOrMark) {
      const targetPeriod = baseDash[0] + baseDash[1] + baseDash[2] + baseDash[3];
      if (stroke?.secondaryMultiHub) {
        // R028: Odd k places a dot flanked by gaps at midpoint C, preventing radial center ink pileup
        const rawK = Math.max(1, Math.round((totalLen - baseDash[0]) / targetPeriod));
        const k = rawK % 2 === 1 ? rawK : Math.max(1, rawK - 1);
        const dot = Math.min(baseDash[2], totalLen * 0.05);
        const gap = Math.min(baseDash[1], totalLen * 0.12);
        const longDash = Math.max(0.8, (totalLen - k * (dot + 2 * gap)) / (k + 1));
        return {
          dash: [
            Number(longDash.toFixed(4)),
            Number(gap.toFixed(4)),
            Number(dot.toFixed(4)),
            Number(gap.toFixed(4)),
          ],
          dashOffset: 0,
        };
      }
      if (totalLen < 26) {
        const gap = Math.min(1.6, Math.max(0.6, totalLen * 0.065));
        const dot = Math.min(1.0, Math.max(0.42, totalLen * 0.04));
        const longDash = (totalLen - 2 * (dot + 2 * gap)) / 3;
        return {
          dash: [
            Number(longDash.toFixed(4)),
            Number(gap.toFixed(4)),
            Number(dot.toFixed(4)),
            Number(gap.toFixed(4)),
          ],
          dashOffset: 0,
        };
      }
      const k = Math.max(2, 2 * Math.round((totalLen - baseDash[0]) / (2 * targetPeriod)));
      const dot = baseDash[2];
      const gap = baseDash[1];
      const longDash = (totalLen - k * (dot + 2 * gap)) / (k + 1);
      return {
        dash: [
          Number(longDash.toFixed(4)),
          Number(gap.toFixed(4)),
          Number(dot.toFixed(4)),
          Number(gap.toFixed(4)),
        ],
        dashOffset: 0,
      };
    }
    if (totalLen < 18) {
      const longDash = totalLen / 2.54;
      const gap = longDash * 0.2;
      const dot = longDash * 0.14;
      return {
        dash: [
          Number(longDash.toFixed(4)),
          Number(gap.toFixed(4)),
          Number(dot.toFixed(4)),
          Number(gap.toFixed(4)),
        ],
        dashOffset: 0,
      };
    }
    const targetPeriod = baseDash[0] + baseDash[1] + baseDash[2] + baseDash[3];
    const k = Math.max(1, Math.round((totalLen - baseDash[0]) / targetPeriod));
    const dot = baseDash[2];
    const gap = baseDash[1];
    const longDash = (totalLen - k * (dot + 2 * gap)) / (k + 1);
    return {
      dash: [
        Number(longDash.toFixed(4)),
        Number(gap.toFixed(4)),
        Number(dot.toFixed(4)),
        Number(gap.toFixed(4)),
      ],
      dashOffset: 0,
    };
  }

  return { dash: baseDash, dashOffset: 0 };
}

export function strokeColor(
  stroke: Stroke,
  renderProfile: RenderProfile = 'diagnostic',
  tangentStyle: TangentStyleConfig = DEFAULT_TANGENT_STYLE
): string {
  const isPhantomTangent = stroke.renderingStyle === 'PHANTOM';
  const isThinTangent =
    stroke.renderingStyle === 'THIN_CONTINUOUS' ||
    (stroke.kind === 'TANGENT_FILLET' && !isPhantomTangent);

  if (renderProfile === 'didactic') {
    if (stroke.kind === 'TITLE_BLOCK') return '#182636';
    if (stroke.kind === 'CUT' || stroke.kind === 'CUTTING_END' || stroke.kind === 'SECTION_ARROW' || stroke.kind === 'HATCH') {
      return '#7c3aed';
    }
    if (stroke.kind === 'AUX_VIEW_ARROW') return '#4338ca';
    if (stroke.kind === 'BREAK_LINE') return '#475569';
    if (stroke.kind === 'CUTTING_PLANE' || stroke.kind === 'CENTERLINE' || stroke.kind === 'CENTERMARK' || stroke.kind === 'PITCH_CIRCLE' || stroke.kind === 'SYMMETRY_AXIS' || stroke.kind === 'LEGEND_AXIS') {
      return '#059669';
    }
    if (isPhantomTangent || stroke.kind === 'LEGEND_TANGENT') {
      return tangentStyle.phantomColorDidactic;
    }
    if (isThinTangent || stroke.semanticClass === 'TANGENT_FILLET' || stroke.semanticClass === 'TANGENT_EDGE') {
      return tangentStyle.thinContinuousColorDidactic;
    }
    if (stroke.visibility === 'HIDDEN' || stroke.kind === 'LEGEND_HIDDEN') {
      return '#dc2626';
    }
    if (stroke.geometryRole === 'SILHOUETTE' || stroke.semanticClass === 'VISIBLE_SILHOUETTE' || stroke.kind === 'OUTLINE') {
      return '#0284c7';
    }
    if (stroke.semanticClass === 'VISIBLE_THEORETICAL_INTERSECTION' || stroke.semanticClass === 'THEORETICAL_INTERSECTION') {
      return '#9333ea';
    }
    return '#0f172a';
  }
  if (renderProfile === 'technical') {
    if (isPhantomTangent || stroke.kind === 'LEGEND_TANGENT') {
      return tangentStyle.phantomColorTechnical;
    }
    if (isThinTangent) {
      return stroke.visibility === 'HIDDEN' ? '#64748b' : tangentStyle.thinContinuousColorTechnical;
    }
    if (stroke.kind === 'BREAK_LINE') return '#475569';
    if (
      stroke.kind === 'CUT' ||
      stroke.kind === 'CUTTING_END' ||
      stroke.kind === 'SECTION_ARROW' ||
      stroke.kind === 'AUX_VIEW_ARROW' ||
      stroke.kind === 'SHARP' ||
      stroke.kind === 'OUTLINE' ||
      stroke.geometryRole === 'SILHOUETTE'
    ) {
      return stroke.visibility === 'HIDDEN' ? '#334155' : '#0f172a';
    }
    if (stroke.kind === 'TITLE_BLOCK' || stroke.kind === 'LEGEND_VISIBLE') return '#111827';
    return '#1e293b';
  }
  if (stroke.kind === 'CUT') return '#0f172a';
  if (stroke.kind === 'CUTTING_END' || stroke.kind === 'SECTION_ARROW') return '#0f172a';
  if (stroke.kind === 'AUX_VIEW_ARROW') return '#4338ca';
  if (stroke.kind === 'BREAK_LINE') return '#64748b';
  if (stroke.kind === 'CUTTING_PLANE') return '#1d6f8a';
  if (stroke.kind === 'TITLE_BLOCK') return '#182636';
  if (stroke.kind === 'HATCH') return '#b83227';
  if (stroke.kind === 'LEGEND_VISIBLE') return '#111827';
  if (stroke.kind === 'LEGEND_HIDDEN') return '#c0392b';
  if (stroke.kind === 'LEGEND_AXIS') return '#1d6f8a';
  if (stroke.kind === 'LEGEND_TANGENT') return tangentStyle.phantomColorDiagnostic;
  if (isPhantomTangent) {
    return stroke.visibility === 'HIDDEN' ? '#b0bccb' : tangentStyle.phantomColorDiagnostic;
  }
  if (isThinTangent) {
    return stroke.visibility === 'HIDDEN' ? '#d97706' : tangentStyle.thinContinuousColorDiagnostic;
  }
  if (
    stroke.kind === 'CENTERLINE' ||
    stroke.kind === 'CENTERMARK' ||
    stroke.kind === 'PITCH_CIRCLE' ||
    stroke.kind === 'SYMMETRY_AXIS'
  ) {
    return '#1d6f8a';
  }
  return stroke.visibility === 'HIDDEN' ? '#c0392b' : '#111827';
}

export function strokeStyle(
  stroke: Stroke,
  tangentStyle: TangentStyleConfig = DEFAULT_TANGENT_STYLE
): [number, number[]] {
  if (stroke.kind === 'CUTTING_PLANE') return [0.26, [9, 1.8, 1.0, 1.8]];
  if (stroke.kind === 'CUTTING_END') return [0.55, []];
  if (stroke.kind === 'SECTION_ARROW') return [0.42, []];
  if (stroke.kind === 'AUX_VIEW_ARROW') return [0.40, []];
  if (stroke.kind === 'BREAK_LINE') return [0.15, []];
  if (stroke.kind === 'TITLE_BLOCK') return [0.18, []];
  if (stroke.kind === 'HATCH') return [0.17, []];
  if (stroke.kind === 'LEGEND_VISIBLE') return [0.36, []];
  if (stroke.kind === 'LEGEND_HIDDEN') return [0.20, [2.5, 1.4]];
  if (stroke.kind === 'LEGEND_AXIS') return [0.18, [7.5, 1.8, 1.0, 1.8]];
  if (stroke.kind === 'LEGEND_TANGENT') {
    return [tangentStyle.phantomWidthMm, tangentStyle.phantomDashMm];
  }
  if (
    stroke.kind === 'CENTERLINE' ||
    stroke.kind === 'CENTERMARK' ||
    stroke.kind === 'PITCH_CIRCLE' ||
    stroke.kind === 'SYMMETRY_AXIS'
  ) {
    return [0.18, [7.5, 1.8, 1.0, 1.8]];
  }
  if (stroke.renderingStyle === 'PHANTOM') {
    return [tangentStyle.phantomWidthMm, tangentStyle.phantomDashMm];
  }
  if (stroke.renderingStyle === 'THIN_CONTINUOUS') {
    return [tangentStyle.thinContinuousWidthMm, []];
  }
  if (stroke.kind === 'TANGENT_FILLET') {
    return stroke.visibility === 'VISIBLE'
      ? [tangentStyle.thinContinuousWidthMm, []]
      : [0.14, [2.0, 1.2]];
  }
  if (stroke.kind === 'CUT') return [0.48, []];
  return stroke.visibility === 'VISIBLE' ? [0.36, []] : [0.20, [2.5, 1.4]];
}

export function hexToPdfRgb(hex: string): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)}`;
}

export function isFilledArrowStroke(stroke: Stroke): boolean {
  if ((stroke.kind === 'SECTION_ARROW' || stroke.kind === 'AUX_VIEW_ARROW') && stroke.points.length >= 4) {
    const first = stroke.points[0];
    const last = stroke.points[stroke.points.length - 1];
    return Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-4;
  }
  return false;
}
