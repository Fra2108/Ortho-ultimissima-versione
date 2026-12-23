import type { CurvePrimitive, StageSnapshot, Stroke } from '../types.ts';
import {
  computeAdaptiveDash,
  isClosedStroke,
  isFilledArrowStroke,
  strokeArcLength,
  strokeColor,
  strokeStyle,
  type RenderProfile,
} from './stylePolicy.ts';

export interface StyledPaperStroke {
  stroke: Stroke;
  color: string;
  widthMm: number;
  dashMm: number[];
  dashOffsetMm: number;
  arcLengthMm: number;
  closed: boolean;
  filledArrow: boolean;
  lineCap: 'butt' | 'round';
}

export interface PaperLabelItem {
  xMm: number;
  yMm: number;
  text: string;
  fontSizeMm: number;
  centered: boolean;
  rotationDeg: number;
  color: string;
  fontWeight: '500' | '600' | '700';
  layer: 'VIEW_LABEL' | 'LEGEND' | 'TITLE_BLOCK';
  explainId?: string;
}

export interface PaperScene {
  widthMm: number;
  heightMm: number;
  scale: number;
  profile: string;
  renderProfile: RenderProfile;
  views: string[];
  strokes: StyledPaperStroke[];
  labels: PaperLabelItem[];
}

export interface BuiltSheetLike {
  width_mm: number;
  height_mm: number;
  scale: number;
  profile: string;
  render_profile?: RenderProfile;
  strokes: Stroke[];
  labels: Array<[number, number, string]>;
  title_labels: Array<[number, number, string, number?]>;
  legend_labels?: Array<[number, number, string, string, number?]>;
  views: string[];
}

export function buildPaperScene(sheet: BuiltSheetLike): PaperScene {
  const renderProfile: RenderProfile = sheet.render_profile ?? 'diagnostic';
  const ordered = [...sheet.strokes].sort((a, b) => {
    const av = a.visibility === 'VISIBLE' ? 1 : 0;
    const bv = b.visibility === 'VISIBLE' ? 1 : 0;
    if (av !== bv) return av - bv;
    return a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0;
  });

  const strokes: StyledPaperStroke[] = [];
  for (const stroke of ordered) {
    if (stroke.renderingStyle === 'SUPPRESSED') continue;
    const arcLengthMm = strokeArcLength(stroke);
    if (!Number.isFinite(arcLengthMm) || arcLengthMm <= 1e-5) {
      // S13: suppress zero-length degenerate graphic strokes at paper export only
      if (stroke.primitive?.type !== 'circle' && stroke.primitive?.type !== 'ellipse') {
        continue;
      }
    }
    const [widthMm, baseDash] = strokeStyle(stroke);
    const color = strokeColor(stroke, renderProfile);
    const closed = isClosedStroke(stroke);
    const { dash, dashOffset } = computeAdaptiveDash(baseDash, arcLengthMm, closed, stroke.kind, stroke);
    const isDashedOrHatch = dash.length > 0 || stroke.kind === 'HATCH';
    strokes.push({
      stroke,
      color,
      widthMm,
      dashMm: dash,
      dashOffsetMm: dashOffset,
      arcLengthMm,
      closed,
      filledArrow: isFilledArrowStroke(stroke),
      lineCap: isDashedOrHatch ? 'butt' : 'round',
    });
  }

  const labels: PaperLabelItem[] = [
    ...sheet.labels.map(([x, y, text]): PaperLabelItem => {
      const isSecLetter = text.length <= 2;
      return {
        xMm: x,
        yMm: y,
        text,
        fontSizeMm: 3,
        centered: true,
        rotationDeg: 0,
        color: isSecLetter || renderProfile === 'technical' ? '#0f172a' : '#1d6f8a',
        fontWeight: isSecLetter ? '700' : '600',
        layer: 'VIEW_LABEL',
      };
    }),
    ...(sheet.legend_labels ?? []).map(([x, y, text, color, fs = 2.3]): PaperLabelItem => ({
      xMm: x,
      yMm: y,
      text,
      fontSizeMm: fs,
      centered: false,
      rotationDeg: 0,
      color,
      fontWeight: text === 'LEGENDA' ? '700' : '500',
      layer: 'LEGEND',
    })),
    ...sheet.title_labels.map(([x, y, text, fs = 3]): PaperLabelItem => ({
      xMm: x,
      yMm: y,
      text,
      fontSizeMm: fs,
      centered: false,
      rotationDeg: 0,
      color: '#182636',
      fontWeight: '500',
      layer: 'TITLE_BLOCK',
    })),
  ];

  return {
    widthMm: sheet.width_mm,
    heightMm: sheet.height_mm,
    scale: sheet.scale,
    profile: sheet.profile,
    renderProfile,
    views: sheet.views,
    strokes,
    labels,
  };
}

export interface DecodedSvgAudit {
  elementCount: number;
  circleCount: number;
  ellipseCount: number;
  arcPathCount: number;
  splinePathCount: number;
  polylineCount: number;
  polygonCount: number;
  textCount: number;
  matchesExpectedStrokes: boolean;
}

/**
 * Stage F_EXPORT_DECODED verification: parse generated SVG geometry primitives back from serialized XML
 * and confirm 1-to-1 vector parity against PaperScene (Rev 3.0 §18 & §28).
 */
export function auditExportedSvg(svg: string, scene: PaperScene): DecodedSvgAudit {
  const circleCount = (svg.match(/<circle\b/g) ?? []).length;
  const ellipseCount = (svg.match(/<ellipse\b/g) ?? []).length;
  const pathTags = svg.match(/<path\b[^>]*>/g) ?? [];
  let arcPathCount = 0;
  let splinePathCount = 0;
  for (const tag of pathTags) {
    if (tag.includes(' d="') && / A /.test(tag)) arcPathCount++;
    else if (tag.includes(' d="') && / C /.test(tag)) splinePathCount++;
  }
  const polylineCount = (svg.match(/<polyline\b/g) ?? []).length;
  const polygonCount = (svg.match(/<polygon\b/g) ?? []).length;
  const textCount = (svg.match(/<text\b/g) ?? []).length;
  const elementCount = circleCount + ellipseCount + arcPathCount + splinePathCount + polylineCount + polygonCount;

  // Compute expected valid drawable stroke count from PaperScene
  const drawable = scene.strokes.filter((s) => {
    const p: CurvePrimitive | undefined = s.stroke.primitive;
    if (p?.type === 'circle') return p.radius > 1e-4;
    if (p?.type === 'arc') return p.radius > 1e-4;
    if (p?.type === 'ellipse') return p.rx > 1e-4 && p.ry > 1e-4;
    if (p?.type === 'spline') return s.stroke.points.length >= 2;
    return s.stroke.points.length >= 2;
  }).length;

  return {
    elementCount,
    circleCount,
    ellipseCount,
    arcPathCount,
    splinePathCount,
    polylineCount,
    polygonCount,
    textCount,
    matchesExpectedStrokes: elementCount === drawable && textCount === scene.labels.length,
  };
}

export function makeExportStageSnapshot(svg: string, scene: PaperScene): StageSnapshot {
  const audit = auditExportedSvg(svg, scene);
  const totalLengthMm = Number(
    scene.strokes.reduce((acc, s) => acc + s.arcLengthMm, 0).toFixed(4)
  );
  return {
    stage: 'F_EXPORT_DECODED',
    curveCount: scene.strokes.length,
    pieceCount: audit.elementCount,
    totalLengthMm,
    events: [
      {
        sourceRefId: 'sheet:svg',
        operation: 'KEEP',
        ruleId: 'R023',
        toleranceMm: 0.01,
        evidence: `circles=${audit.circleCount}, arcs=${audit.arcPathCount}, ellipses=${audit.ellipseCount}, splines=${audit.splinePathCount}, polylines=${audit.polylineCount}, labels=${audit.textCount}`,
        outcome: audit.matchesExpectedStrokes ? 'OK' : 'FAIL',
      },
    ],
  };
}
