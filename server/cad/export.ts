import type { CurvePrimitive, SheetMetadata, Stroke, Vec2, WireView } from './types.ts';
import { viewStrokes } from './box.ts';
import { generate45DegreeHatches } from './section.ts';
import {
  computeAdaptiveDash,
  hexToPdfRgb,
  isClosedStroke,
  isFilledArrowStroke,
  strokeArcLength,
  strokeColor,
  strokeStyle,
  type RenderProfile,
} from './drafting/stylePolicy.ts';
import {
  auditExportedSvg,
  buildPaperScene,
  makeExportStageSnapshot,
  type PaperScene,
} from './drafting/paperScene.ts';
import {
  DEFAULT_TANGENT_DISPLAY_MODE,
  type TangentDisplayMode,
} from './nextgen/tangentPolicy.ts';

export {
  auditExportedSvg,
  buildPaperScene,
  computeAdaptiveDash,
  isClosedStroke,
  makeExportStageSnapshot,
  strokeArcLength,
  strokeColor,
  strokeStyle,
  type PaperScene,
  type RenderProfile,
};

const FONT_WIDTHS: Record<string, number> = {
  ' ': 278, '!': 278, '"': 355, '#': 556, '$': 556, '%': 889, '&': 667, "'": 191,
  '(': 333, ')': 333, '*': 389, '+': 584, ',': 278, '-': 333, '.': 278, '/': 278,
  '0': 556, '1': 556, '2': 556, '3': 556, '4': 556, '5': 556, '6': 556, '7': 556,
  '8': 556, '9': 556, ':': 278, ';': 278, '<': 584, '=': 584, '>': 584, '?': 556,
  '@': 1015,
  A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278,
  J: 500, K: 667, L: 556, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722,
  S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
  '[': 278, '\\': 278, ']': 278, '^': 469, _: 556, '`': 333,
  a: 556, b: 556, c: 500, d: 556, e: 556, f: 278, g: 556, h: 556, i: 222,
  j: 222, k: 500, l: 222, m: 833, n: 556, o: 556, p: 556, q: 556, r: 333,
  s: 500, t: 278, u: 556, v: 500, w: 722, x: 500, y: 500, z: 500,
  '{': 334, '|': 260, '}': 334, '~': 584,
  '°': 400, '±': 549, '×': 584, '÷': 584,
  à: 556, è: 556, é: 556, ì: 278, ò: 556, ù: 556,
  À: 667, È: 667, É: 667, Ì: 278, Ò: 778, Ù: 722, Ø: 778, ø: 611,
};

function textWidthMm(text: string, sizeMm: number): number {
  let sum = 0;
  for (const ch of text) {
    sum += FONT_WIDTHS[ch] ?? 556;
  }
  return (sum * sizeMm) / 1000;
}

function scalePrimitive(prim: CurvePrimitive, ax: number, ay: number, scale: number): CurvePrimitive {
  if (prim.type === 'circle') {
    return {
      type: 'circle',
      center: [ax + prim.center[0] * scale, ay + prim.center[1] * scale],
      radius: prim.radius * scale,
    };
  }
  if (prim.type === 'arc') {
    return {
      type: 'arc',
      center: [ax + prim.center[0] * scale, ay + prim.center[1] * scale],
      radius: prim.radius * scale,
      startAngle: prim.startAngle,
      endAngle: prim.endAngle,
      ccw: prim.ccw,
    };
  }
  if (prim.type === 'ellipse') {
    return {
      type: 'ellipse',
      center: [ax + prim.center[0] * scale, ay + prim.center[1] * scale],
      rx: prim.rx * scale,
      ry: prim.ry * scale,
      rotation: prim.rotation,
      startAngle: prim.startAngle,
      endAngle: prim.endAngle,
      ccw: prim.ccw,
      isFull: prim.isFull,
    };
  }
  return { type: 'spline', closed: prim.closed };
}





export interface BuiltSheet {
  width_mm: number;
  height_mm: number;
  scale: number;
  profile: string;
  render_profile?: 'diagnostic' | 'technical' | 'didactic';
  strokes: Stroke[];
  labels: Array<[number, number, string]>;
  title_labels: Array<[number, number, string, number?]>;
  legend_labels?: Array<[number, number, string, string, number?]>;
  title: string;
  views: string[];
  layout_summary?: string;
  tangent_mode?: TangentDisplayMode;
}

export interface MakeSheetParams {
  scale?: number;
  width_mm?: number;
  height_mm?: number;
  gap_mm?: number;
  margin_mm?: number;
  show_hidden?: boolean;
  show_centers?: boolean;
  show_hatch?: boolean;
  show_legend?: boolean;
  tangent_mode?: TangentDisplayMode;
  render_profile?: 'diagnostic' | 'technical' | 'didactic';
  title?: string;
  metadata?: SheetMetadata;
  hidden_by_view?: Record<string, boolean>;
  section_replacements?: Record<string, string>;
  auxiliary_overrides?: Record<
    string,
    {
      placementMode?: 'ALIGNED' | 'FREE';
      freeOffsetMm?: Vec2;
      graphicRotationDeg?: number;
    }
  >;
}

interface ViewExtent {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  cx: number;
  cy: number;
  topWithDraft: number;
  inkMinX: number;
  inkMaxX: number;
  inkMinY: number;
  inkMaxY: number;
  labelY: number;
}

interface PlacedRect {
  name: string;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function makeSheet(views: WireView[], params: MakeSheetParams = {}): BuiltSheet {
  const scale = params.scale ?? 1;
  const widthMm = params.width_mm ?? 420;
  const heightMm = params.height_mm ?? 297;
  const explicitGap = params.gap_mm !== undefined;
  const baseGapMm = params.gap_mm ?? (views.length <= 3 ? 22 : views.length <= 5 ? 18 : 14);
  const marginMm = params.margin_mm ?? 10;
  const showHidden = params.show_hidden ?? true;
  const showCenters = params.show_centers ?? true;
  const showHatch = params.show_hatch ?? true;
  const showLegend = params.show_legend ?? (!explicitGap && widthMm >= 290);
  const tangentMode: TangentDisplayMode = params.tangent_mode ?? DEFAULT_TANGENT_DISPLAY_MODE;
  const renderProfile: 'diagnostic' | 'technical' | 'didactic' = params.render_profile ?? 'diagnostic';
  const title = params.title ?? 'OrthoLearn';
  const metadata = params.metadata ?? {};
  const hiddenByView = params.hidden_by_view ?? {};
  const sectionReplacements = params.section_replacements ?? {};
  const auxiliaryOverrides = params.auxiliary_overrides ?? {};

  const viewMap = new Map<string, WireView>(views.map((v) => [v.name, v]));

  if (![scale, widthMm, heightMm, baseGapMm, marginMm].every((x) => Number.isFinite(x) && x > 0)) {
    throw new Error('Sheet measures and scale must be positive and finite');
  }

  const extended = Boolean(metadata.studentName || metadata.institution || metadata.date);
  const extra = extended ? 9 : 0;

  interface NormalizedAnnPaper {
    ep0: Vec2;
    ep1: Vec2;
    endBars: Array<[Vec2, Vec2]>;
    arrows: Array<{ tail: Vec2; tip: Vec2; headPoly: Vec2[]; lx: number; ly: number; letter: string }>;
    topY: number;
  }

  interface NormalizedAuxArrowPaper {
    tail: Vec2;
    tip: Vec2;
    headPoly: Vec2[];
    lx: number;
    ly: number;
    letter: string;
    auxiliaryViewId: string;
  }

  const rotatePt = (pt: Vec2, cx: number, cy: number, cosR: number, sinR: number): Vec2 => {
    const dxR = pt[0] - cx;
    const dyR = pt[1] - cy;
    return [cx + dxR * cosR - dyR * sinR, cy + dxR * sinR + dyR * cosR];
  };

  const rotatePrim = (
    prim: CurvePrimitive,
    cx: number,
    cy: number,
    rad: number,
    cosR: number,
    sinR: number
  ): CurvePrimitive => {
    if (prim.type === 'circle') {
      return {
        type: 'circle',
        center: rotatePt(prim.center, cx, cy, cosR, sinR),
        radius: prim.radius,
      };
    }
    if (prim.type === 'arc') {
      return {
        type: 'arc',
        center: rotatePt(prim.center, cx, cy, cosR, sinR),
        radius: prim.radius,
        startAngle: prim.startAngle + rad,
        endAngle: prim.endAngle + rad,
        ccw: prim.ccw,
      };
    }
    if (prim.type === 'ellipse') {
      return {
        type: 'ellipse',
        center: rotatePt(prim.center, cx, cy, cosR, sinR),
        rx: prim.rx,
        ry: prim.ry,
        rotation: prim.rotation + rad,
        startAngle: prim.startAngle,
        endAngle: prim.endAngle,
        ccw: prim.ccw,
        isFull: prim.isFull,
      };
    }
    return { type: 'spline', closed: prim.closed };
  };

  const allStrokes: Record<string, Stroke[]> = {};
  const viewExtents: Record<string, ViewExtent> = {};
  const displayLabelByView: Record<string, string> = {};
  const activeNames = new Set(views.map((v) => v.name));
  const slotRoles = new Set(views.map((v) => sectionReplacements[v.name] ?? v.name));
  const normalizedAnnsByView: Record<string, NormalizedAnnPaper[]> = {};
  const normalizedAuxArrowsByView: Record<string, NormalizedAuxArrowPaper[]> = {};

  for (const v of views) {
    if (v.classification === 'AUXILIARY_VIEW' && v.auxiliary_metadata?.displayLabel) {
      const ov = auxiliaryOverrides[v.name];
      const rotDeg = ov?.graphicRotationDeg ?? v.auxiliary_metadata?.graphicRotationDeg ?? 0;
      const baseLbl = v.auxiliary_metadata.displayLabel;
      displayLabelByView[v.name] =
        Number.isFinite(rotDeg) && Math.abs(rotDeg) > 0.1
          ? `${baseLbl} (ruot. ${Number(rotDeg.toFixed(1))}°)`
          : baseLbl;
    } else if (v.section && !v.name.toUpperCase().startsWith('SEZIONE')) {
      displayLabelByView[v.name] = `SEZIONE ${v.name}`;
    } else {
      displayLabelByView[v.name] = v.name;
    }
  }

  const baseSnapshots: Array<{
    v: WireView;
    ptsLen: number;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    pMinX: number;
    pMinY: number;
    pMaxX: number;
    pMaxY: number;
    topWithDraft: number;
    baseInkMinX: number;
    baseInkMaxX: number;
    baseInkMinY: number;
    baseInkMaxY: number;
    draftMinX: number;
    draftMinY: number;
    baseLabelY: number;
    normAnns: NormalizedAnnPaper[];
  }> = [];

  for (const v of views) {
    const pts = v.curves.flatMap((c) => c.points);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    if (pts.length > 0) {
      for (const [x, y] of pts) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
      for (const c of v.curves) {
        if (c.primitive?.type === 'circle') {
          const [cx, cy] = c.primitive.center;
          const r = c.primitive.radius;
          if (cx - r < minX) minX = cx - r;
          if (cx + r > maxX) maxX = cx + r;
          if (cy - r < minY) minY = cy - r;
          if (cy + r > maxY) maxY = cy + r;
        }
      }
    } else {
      minX = -0.5;
      minY = -0.5;
      maxX = 0.5;
      maxY = 0.5;
    }

    let viewForStrokes = v;
    if (v.section && v.hatching.length > 0 && showHatch) {
      const hasMultiBody = v.hatching.some((h) =>
        h.sources?.some((src) => src.startsWith('section:body:') && src !== 'section:body:0')
      );
      let cutSegs = v.cut_segments;
      if ((!cutSegs || cutSegs.length < 3) && !hasMultiBody) {
        const extracted: Array<{ a: Vec2; b: Vec2; bodyId: number }> = [];
        for (const c of v.curves) {
          if (c.kind !== 'CUT' || c.points.length < 2) continue;
          for (let i = 0; i + 1 < c.points.length; i++) {
            extracted.push({ a: c.points[i], b: c.points[i + 1], bodyId: 0 });
          }
        }
        if (extracted.length >= 3) cutSegs = extracted;
      }
      if (cutSegs && cutSegs.length >= 3) {
        const paperSpan = Math.max((maxX - minX) * scale, (maxY - minY) * scale, 1);
        const paperPitch = paperSpan < 10 ? Math.max(1.2, Math.min(2.4, paperSpan * 0.18)) : 2.4;
        const modelPitch = paperPitch / scale;
        const rehatched = generate45DegreeHatches(cutSegs, modelPitch, v.rib_exclude_polys);
        if (rehatched.length > 0) {
          viewForStrokes = { ...v, hatching: rehatched };
        }
      }
    }

    let strokesForView = viewStrokes(
      viewForStrokes,
      hiddenByView[v.name] ?? showHidden,
      showCenters,
      tangentMode
    );

    // Add optional thin chain-dot fold axis line for concurrent-plane sections (ISO 128-3)
    if (v.concurrent_section?.foldAxisLine && v.concurrent_section.definition.showFoldAxis !== false) {
      strokesForView = [
        ...strokesForView,
        {
          points: v.concurrent_section.foldAxisLine,
          kind: 'SYMMETRY_AXIS',
          visibility: 'VISIBLE',
          explainId: `${v.name}_fold_axis`,
          semanticClass: 'AUXILIARY_AXIS',
        },
      ];
    }

    // Track exact clipRect in unscaled view coordinates for partial auxiliary views
    let viewClipRectLocal: [number, number, number, number] | undefined =
      v.classification === 'AUXILIARY_VIEW' ? v.partial_clip_bounds ?? v.auxiliary_metadata?.partialBoundary?.region : undefined;

    // Explicit graphic rotation ONLY in paper space for auxiliary views — never mutates v.frame or v.curves
    const auxOverride = auxiliaryOverrides[v.name];
    const graphicRotDeg =
      v.classification === 'AUXILIARY_VIEW'
        ? auxOverride?.graphicRotationDeg ?? v.auxiliary_metadata?.graphicRotationDeg ?? 0
        : 0;
    if (Number.isFinite(graphicRotDeg) && Math.abs(graphicRotDeg) > 1e-4) {
      const rad = (graphicRotDeg * Math.PI) / 180;
      const cosR = Math.cos(rad);
      const sinR = Math.sin(rad);
      const rotCx = (minX + maxX) * 0.5;
      const rotCy = (minY + maxY) * 0.5;
      strokesForView = strokesForView.map((s) => ({
        ...s,
        points: s.points.map((pt) => rotatePt(pt, rotCx, rotCy, cosR, sinR)),
        ...(s.primitive ? { primitive: rotatePrim(s.primitive, rotCx, rotCy, rad, cosR, sinR) } : {}),
        ...(s.constraints ? { constraints: s.constraints.map((pt) => rotatePt(pt, rotCx, rotCy, cosR, sinR)) } : {}),
      }));
      // After rotating in paper space, transform clipRect to tight rotated bbox if it was orthogonal
      if (viewClipRectLocal && Math.abs(graphicRotDeg % 90) < 1e-3) {
        const [cx0, cy0, cx1, cy1] = viewClipRectLocal;
        const corners = [
          rotatePt([cx0, cy0], rotCx, rotCy, cosR, sinR),
          rotatePt([cx1, cy0], rotCx, rotCy, cosR, sinR),
          rotatePt([cx1, cy1], rotCx, rotCy, cosR, sinR),
          rotatePt([cx0, cy1], rotCx, rotCy, cosR, sinR),
        ];
        viewClipRectLocal = [
          Math.min(...corners.map((c) => c[0])),
          Math.min(...corners.map((c) => c[1])),
          Math.max(...corners.map((c) => c[0])),
          Math.max(...corners.map((c) => c[1])),
        ];
      } else {
        viewClipRectLocal = undefined;
      }
      let rMinX = Infinity, rMinY = Infinity, rMaxX = -Infinity, rMaxY = -Infinity;
      for (const s of strokesForView) {
        if (s.kind === 'BREAK_LINE' || s.kind === 'CENTERLINE' || s.kind === 'CENTERMARK' || s.kind === 'SYMMETRY_AXIS') continue;
        for (const [x, y] of s.points) {
          if (x < rMinX) rMinX = x;
          if (y < rMinY) rMinY = y;
          if (x > rMaxX) rMaxX = x;
          if (y > rMaxY) rMaxY = y;
        }
        if (s.primitive?.type === 'circle') {
          const [pcx, pcy] = s.primitive.center;
          const r = s.primitive.radius;
          if (pcx - r < rMinX) rMinX = pcx - r;
          if (pcx + r > rMaxX) rMaxX = pcx + r;
          if (pcy - r < rMinY) rMinY = pcy - r;
          if (pcy + r > rMaxY) rMaxY = pcy + r;
        }
      }
      if (Number.isFinite(rMinX) && Number.isFinite(rMaxX)) {
        minX = rMinX;
        minY = rMinY;
        maxX = rMaxX;
        maxY = rMaxY;
      }
    }

    if (viewClipRectLocal) {
      const cr = viewClipRectLocal;
      // Attach exact shared clipRect to geometry & drafting strokes (never to BREAK_LINE!)
      strokesForView = strokesForView.map((s) =>
        s.kind === 'BREAK_LINE' ? s : { ...s, clipRect: cr }
      );
    }

    allStrokes[v.name] = strokesForView;

    const pMinX = minX * scale;
    const pMinY = minY * scale;
    const pMaxX = maxX * scale;
    const pMaxY = maxY * scale;

    let topWithDraft = maxY;
    let inkMinX = pMinX;
    let inkMaxX = pMaxX;
    let inkMinY = pMinY;
    let inkMaxY = pMaxY;
    let draftMinX = pMinX;
    let draftMinY = pMinY;

    for (const s of allStrokes[v.name]) {
      for (const [x, y] of s.points) {
        if (y > topWithDraft) topWithDraft = y;
        const sx = x * scale;
        const sy = y * scale;
        if (sx < inkMinX) inkMinX = sx;
        if (sx > inkMaxX) inkMaxX = sx;
        if (sy < inkMinY) inkMinY = sy;
        if (sy > inkMaxY) inkMaxY = sy;
        if (sx < draftMinX) draftMinX = sx;
        if (sy < draftMinY) draftMinY = sy;
      }
    }

    let labelY = topWithDraft > maxY + 1e-4 ? Math.max(pMaxY + 3.8, topWithDraft * scale + 2.2) : pMaxY + 3.8;
    const normAnns: NormalizedAnnPaper[] = [];

    for (const ann of v.annotations ?? []) {
      if (!activeNames.has(ann.label) || ann.points.length < 2) continue;
      const rawP0: Vec2 = [ann.points[0][0] * scale, ann.points[0][1] * scale];
      const rawP1: Vec2 = [ann.points[ann.points.length - 1][0] * scale, ann.points[ann.points.length - 1][1] * scale];
      const rdx = rawP1[0] - rawP0[0];
      const rdy = rawP1[1] - rawP0[1];
      const rlen = Math.hypot(rdx, rdy);
      let ep0 = rawP0;
      let ep1 = rawP1;
      let ux = 1, uy = 0;
      if (rlen > 1e-6) {
        ux = rdx / rlen;
        uy = rdy / rlen;
        if (pts.length > 0) {
          let tMin = Infinity;
          let tMax = -Infinity;
          for (const [px, py] of pts) {
            const tProj = (px * scale - rawP0[0]) * ux + (py * scale - rawP0[1]) * uy;
            if (tProj < tMin) tMin = tProj;
            if (tProj > tMax) tMax = tProj;
          }
          const overhang = 3.8;
          if (!('swing_deg' in ann)) ep0 = [rawP0[0] + ux * (tMin - overhang), rawP0[1] + uy * (tMin - overhang)];
          ep1 = [rawP0[0] + ux * (tMax + overhang), rawP0[1] + uy * (tMax + overhang)];
        }
      }
      const lineLen = Math.hypot(ep1[0] - ep0[0], ep1[1] - ep0[1]);
      const barLen = Math.min(3.8, lineLen * 0.22);
      const isBentLeg = Boolean(ann.bent_group_id || 'swing_deg' in ann);
      const endBars: Array<[Vec2, Vec2]> = [];
      if (!isBentLeg || ann.is_bent_vertex_at_start || ann.show_start_arrow !== false) {
        endBars.push([ep0, [ep0[0] + ux * barLen, ep0[1] + uy * barLen]]);
      }
      if (!isBentLeg || ann.is_bent_vertex_at_end || ann.show_end_arrow !== false) {
        endBars.push([[ep1[0] - ux * barLen, ep1[1] - uy * barLen], ep1]);
      }

      const [nx, ny] = ann.direction;
      const letter = ann.label.split('-')[0];
      const arrows: NormalizedAnnPaper['arrows'] = [];
      let annTopY = Math.max(ep0[1], ep1[1]);
      const endpoints = [ep0, ep1];
      const cdx = ep1[0] - ep0[0];
      const cdy = ep1[1] - ep0[1];
      const clen = Math.hypot(cdx, cdy);

      for (let i = 0; i < endpoints.length; i++) {
        if (i === 0 && (ann.show_start_arrow === false || (!('show_start_arrow' in ann) && 'swing_deg' in ann))) continue;
        if (i === 1 && ann.show_end_arrow === false) continue;
        const inset = i === 0 ? Math.min(0.8, lineLen * 0.08) : -Math.min(0.8, lineLen * 0.08);
        const ax = endpoints[i][0] + ux * inset;
        const ay = endpoints[i][1] + uy * inset;
        const tail: Vec2 = [ax - 4.4 * nx, ay - 4.4 * ny];
        const headPoly: Vec2[] = [
          [ax - 2.0 * nx - 0.65 * ny, ay - 2.0 * ny + 0.65 * nx],
          [ax, ay],
          [ax - 2.0 * nx + 0.65 * ny, ay - 2.0 * ny - 0.65 * nx],
          [ax - 2.0 * nx - 0.65 * ny, ay - 2.0 * ny + 0.65 * nx],
        ];
        const outSign = i === 0 ? -1 : 1;
        const outX = clen > 1e-6 ? outSign * (cdx / clen) : 0;
        const outY = clen > 1e-6 ? outSign * (cdy / clen) : outSign;
        const isDiagonalArrow = Math.abs(nx) > 0.15 && Math.abs(ny) > 0.15;
        const lx = isDiagonalArrow
          ? tail[0] - 2.8 * nx
          : Math.abs(ny) >= 0.5 && Math.abs(outX) >= 0.25
            ? 0.5 * (ax + tail[0]) + outX * 2.5
            : Math.abs(ny) < 0.5
              ? tail[0]
              : tail[0] - 2.6 * nx;
        const ly = isDiagonalArrow
          ? tail[1] - 2.8 * ny - 1.05
          : Math.abs(ny) >= 0.5 && Math.abs(outX) >= 0.25
            ? 0.5 * (ay + tail[1]) - 1.05
            : Math.abs(ny) < 0.5
              ? ay + (outY >= 0 ? 2.6 : -5.0)
              : tail[1] - 2.6 * ny - 1.05;

        arrows.push({ tail, tip: [ax, ay], headPoly, lx, ly, letter });
        inkMinX = Math.min(inkMinX, ep0[0], ep1[0], ax, tail[0], lx - 2.2);
        inkMaxX = Math.max(inkMaxX, ep0[0], ep1[0], ax, tail[0], lx + 2.2);
        inkMinY = Math.min(inkMinY, ep0[1], ep1[1], ay, tail[1], ly - 0.9);
        inkMaxY = Math.max(inkMaxY, ep0[1], ep1[1], ay, tail[1], ly + 3.2);
        draftMinX = Math.min(draftMinX, ep0[0], ep1[0], ax, tail[0], lx - 2.2);
        draftMinY = Math.min(draftMinY, ep0[1], ep1[1], ay, tail[1], ly - 0.9);
        annTopY = Math.max(annTopY, ay, tail[1], ly + 3.2);
        labelY = Math.max(labelY, annTopY + 5);
      }
      normAnns.push({ ep0, ep1, endBars, arrows, topY: annTopY });
    }
    normalizedAnnsByView[v.name] = normAnns;

    const normAuxArrows: NormalizedAuxArrowPaper[] = [];
    for (const arr of v.auxiliary_arrows ?? []) {
      const targetView = viewMap.get(arr.auxiliaryViewId);
      if (!targetView) continue;
      if (targetView.auxiliary_metadata?.showDirectionArrow === false) continue;
      const dLen = Math.hypot(arr.direction[0], arr.direction[1]);
      if (dLen < 1e-6) continue;
      const ux = arr.direction[0] / dLen;
      const uy = arr.direction[1] / dLen;
      const tip: Vec2 = [arr.tip[0] * scale, arr.tip[1] * scale];
      const rawTail: Vec2 = [arr.tail[0] * scale, arr.tail[1] * scale];
      const rawShaft = Math.hypot(tip[0] - rawTail[0], tip[1] - rawTail[1]);
      const shaftLen = Math.max(6.2, Math.min(11.0, rawShaft));
      const tail: Vec2 = [tip[0] - ux * shaftLen, tip[1] - uy * shaftLen];
      const headLen = 2.6;
      const headHalfW = 0.85;
      const px = -uy;
      const py = ux;
      const headPoly: Vec2[] = [
        [tip[0] - ux * headLen + px * headHalfW, tip[1] - uy * headLen + py * headHalfW],
        tip,
        [tip[0] - ux * headLen - px * headHalfW, tip[1] - uy * headLen - py * headHalfW],
        [tip[0] - ux * headLen + px * headHalfW, tip[1] - uy * headLen + py * headHalfW],
      ];
      const lx = tail[0] - ux * 2.8;
      const ly = tail[1] - uy * 2.8 - 1.05;
      normAuxArrows.push({
        tail,
        tip,
        headPoly,
        lx,
        ly,
        letter: arr.letter,
        auxiliaryViewId: arr.auxiliaryViewId,
      });
      inkMinX = Math.min(inkMinX, tip[0], tail[0], lx - 2.2);
      inkMaxX = Math.max(inkMaxX, tip[0], tail[0], lx + 2.2);
      inkMinY = Math.min(inkMinY, tip[1], tail[1], ly - 0.9);
      inkMaxY = Math.max(inkMaxY, tip[1], tail[1], ly + 3.2);
      draftMinX = Math.min(draftMinX, tip[0], tail[0], lx - 2.2);
      draftMinY = Math.min(draftMinY, tip[1], tail[1], ly - 0.9);
      if (Math.max(tip[1], tail[1], ly + 3.2) > maxY * scale) {
        labelY = Math.max(labelY, Math.max(tip[1], tail[1], ly + 3.2) + 3.5);
      }
    }
    normalizedAuxArrowsByView[v.name] = normAuxArrows;

    baseSnapshots.push({
      v,
      ptsLen: pts.length,
      minX,
      minY,
      maxX,
      maxY,
      pMinX,
      pMinY,
      pMaxX,
      pMaxY,
      topWithDraft,
      baseInkMinX: inkMinX,
      baseInkMaxX: inkMaxX,
      baseInkMinY: inkMinY,
      baseInkMaxY: inkMaxY,
      draftMinX,
      draftMinY,
      baseLabelY: labelY,
      normAnns,
    });
  }

  const rowViewNames = new Set(['FRONT', 'RIGHT', 'LEFT', 'REAR']);
  const activeAnnViews = new Set(
    views.filter((v) => (normalizedAnnsByView[v.name] ?? []).length > 0).map((v) => v.name)
  );
  const minClear = explicitGap ? Math.min(2.5, baseGapMm) : 7.5;
  const labelCapH = explicitGap ? 2.5 : 3.8;
  const x0 = widthMm - marginMm - 180;
  const x1 = widthMm - marginMm;
  const y0 = marginMm;
  const cartTop = y0 + 28 + extra;
  const rectsOverlap = (a: PlacedRect, cMinX: number, cMinY: number, cMaxX: number, cMaxY: number, pad = 0) =>
    a.maxX > cMinX - pad && a.minX < cMaxX + pad && a.maxY > cMinY - pad && a.minY < cMaxY + pad;

  for (const snap of baseSnapshots) {
    const { v, minX, minY, maxX, maxY, pMinX, pMinY, pMaxX, pMaxY, topWithDraft } = snap;
    viewExtents[v.name] = {
      minX: pMinX,
      minY: pMinY,
      maxX: pMaxX,
      maxY: pMaxY,
      cx: ((minX + maxX) * 0.5) * scale,
      cy: ((minY + maxY) * 0.5) * scale,
      topWithDraft: topWithDraft * scale,
      inkMinX: snap.baseInkMinX,
      inkMaxX: snap.baseInkMaxX,
      inkMinY: snap.baseInkMinY,
      inkMaxY: snap.baseInkMaxY,
      labelY: snap.baseLabelY,
    };
  }

  const slotExtents: Record<string, ViewExtent> = { ...viewExtents };
  for (const [label, source] of Object.entries(sectionReplacements)) {
    if (viewExtents[label]) {
      slotExtents[source] = viewExtents[label];
    }
  }

    let sharedRowLabelY = -Infinity;
  for (const rName of rowViewNames) {
    const ext = viewExtents[rName];
    if (ext && !activeAnnViews.has(rName)) {
      sharedRowLabelY = Math.max(sharedRowLabelY, ext.labelY);
    }
  }
  const frontRowLabelY = Number.isFinite(sharedRowLabelY)
    ? Math.max(slotExtents.FRONT?.labelY ?? sharedRowLabelY, sharedRowLabelY)
    : (slotExtents.FRONT?.labelY ?? 9);

  const firstExt = Object.values(slotExtents)[0] ?? {
    minX: -5,
    minY: -5,
    maxX: 5,
    maxY: 5,
    cx: 0,
    cy: 0,
    topWithDraft: 5,
    inkMinX: -5,
    inkMaxX: 5,
    inkMinY: -5,
    inkMaxY: 5,
    labelY: 9,
  };
  const f = slotExtents.FRONT ?? firstExt;
  const r = slotExtents.RIGHT ?? f;
  const l = slotExtents.LEFT ?? f;
  const t = slotExtents.TOP ?? f;
  const b = slotExtents.BOTTOM ?? f;
  const rear = slotExtents.REAR ?? f;

  const layoutCross = (gapTarget: number, minClearTarget: number, innerPadTarget: number) => {
    const gapRight = Math.max(gapTarget, minClearTarget + (r.inkMaxX - r.maxX) + (f.minX - f.inkMinX));
    const gapLeft = Math.max(gapTarget, minClearTarget + (f.inkMaxX - f.maxX) + (l.minX - l.inkMinX));
    const gapTop = Math.max(gapTarget, minClearTarget + (t.labelY + labelCapH - t.maxY) + (f.minY - f.inkMinY));
    const gapBottom = Math.max(gapTarget, minClearTarget + (frontRowLabelY + labelCapH - f.maxY) + (b.minY - b.inkMinY));

    const leftAnchorX = f.maxX + gapLeft - l.minX;
    const rightAnchorX = f.minX - gapRight - r.maxX;
    const rearPrevRightX = 'LEFT' in slotExtents ? leftAnchorX + l.maxX : f.maxX;
    const rearPrevInkMax = 'LEFT' in slotExtents ? l.inkMaxX - l.maxX : f.inkMaxX - f.maxX;
    const gapRearRight = Math.max(gapTarget, minClearTarget + rearPrevInkMax + (rear.minX - rear.inkMinX));

    const rearPrevLeftX = 'RIGHT' in slotExtents ? rightAnchorX + r.minX : f.minX;
    const rearPrevInkMin = 'RIGHT' in slotExtents ? r.minX - r.inkMinX : f.minX - f.inkMinX;
    const gapRearLeft = Math.max(gapTarget, minClearTarget + rearPrevInkMin + (rear.inkMaxX - rear.maxX));

    const x0 = widthMm - marginMm - 180;
    const x1 = widthMm - marginMm;
    const y0 = marginMm;
    const cartTop = y0 + 28 + extra;
    const cartPad = 4;

    const rectsOverlapLocal = (a: PlacedRect, cMinX: number, cMinY: number, cMaxX: number, cMaxY: number, pad = 0) =>
      a.maxX > cMinX - pad && a.minX < cMaxX + pad && a.maxY > cMinY - pad && a.minY < cMaxY + pad;

    const buildViewBoxRect = (name: string, ax: number, ay: number): PlacedRect => {
      const ext = viewExtents[name];
      const hw = textWidthMm(displayLabelByView[name] ?? name, 3) * 0.5 + 0.8;
      const useRowY = rowViewNames.has(name) && !activeAnnViews.has(name) && Number.isFinite(sharedRowLabelY);
      const ly = useRowY ? sharedRowLabelY : ay + ext.labelY;
      return {
        name,
        minX: Math.min(ax + ext.inkMinX, ax + ext.cx - hw),
        maxX: Math.max(ax + ext.inkMaxX, ax + ext.cx + hw),
        minY: ay + ext.inkMinY,
        maxY: Math.max(ay + ext.inkMaxY, ly + 3.6),
      };
    };

    const findBalancedPlacement = (rects: PlacedRect[]): { dx: number; dy: number } | null => {
      if (rects.length === 0) return null;
      let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
      for (const rc of rects) {
        if (rc.minX < xmin) xmin = rc.minX;
        if (rc.maxX > xmax) xmax = rc.maxX;
        if (rc.minY < ymin) ymin = rc.minY;
        if (rc.maxY > ymax) ymax = rc.maxY;
      }

      const minSheetX = marginMm + innerPadTarget;
      const maxSheetX = widthMm - marginMm - innerPadTarget;
      const minSheetY = marginMm + innerPadTarget;
      const maxSheetY = heightMm - marginMm - innerPadTarget;

      if (xmax - xmin > maxSheetX - minSheetX || ymax - ymin > maxSheetY - minSheetY) {
        return null;
      }

      const dxMin = minSheetX - xmin;
      const dxMax = maxSheetX - xmax;
      const dyMin = minSheetY - ymin;
      const dyMax = maxSheetY - ymax;

      if (explicitGap) {
        if (xmax - xmin > widthMm - 2 * marginMm - 6 || ymax - ymin > heightMm - 2 * marginMm - 38 - extra) {
          return null;
        }
        return {
          dx: widthMm / 2 - (xmin + xmax) / 2,
          dy: (heightMm + 32 + extra) / 2 - (ymin + ymax) / 2,
        };
      }

      const targetDx = (minSheetX + maxSheetX) * 0.5 - (xmin + xmax) * 0.5;
      const upperBandDy = (cartTop + cartPad + maxSheetY) * 0.5 - (ymin + ymax) * 0.5;
      const fullCenterDy = (minSheetY + maxSheetY) * 0.5 - (ymin + ymax) * 0.5;

      const fitsCartiglio = (dx: number, dy: number): boolean => {
        if (dx < dxMin - 1e-4 || dx > dxMax + 1e-4 || dy < dyMin - 1e-4 || dy > dyMax + 1e-4) return false;
        for (const rc of rects) {
          const sx0 = rc.minX + dx;
          const sy0 = rc.minY + dy;
          const sx1 = rc.maxX + dx;
          if (sx1 > x0 - cartPad && sx0 < x1 && sy0 < cartTop + cartPad) {
            return false;
          }
        }
        return true;
      };

      const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
      const cCenterDy = clamp(fullCenterDy, dyMin, dyMax);
      const cUpperDy = clamp(upperBandDy, dyMin, dyMax);

      // Compute horizontal shift clearing ONLY views that dip into the Cartiglio band at cCenterDy / cUpperDy
      const bottomBandMaxX = (dyTest: number): number => {
        let bx = -Infinity;
        for (const rc of rects) {
          if (rc.minY + dyTest < cartTop + cartPad && rc.maxX > bx) {
            bx = rc.maxX;
          }
        }
        return bx;
      };

      const candidates: Array<[number, number]> = [
        [clamp(targetDx, dxMin, dxMax), cCenterDy],
        [clamp(targetDx, dxMin, dxMax), cUpperDy],
        [clamp(targetDx, dxMin, dxMax), dyMax],
        [clamp(x0 - cartPad - 2 - bottomBandMaxX(cCenterDy), dxMin, dxMax), cCenterDy],
        [clamp(x0 - cartPad - 2 - bottomBandMaxX(cUpperDy), dxMin, dxMax), cUpperDy],
        [clamp(x0 - cartPad - 2 - xmax, dxMin, dxMax), cCenterDy],
        [dxMin, cUpperDy],
        [dxMin, dyMax],
        [dxMax, dyMax],
      ];

      let reqDyUp = dyMin;
      for (const rc of rects) {
        if (rc.maxX + clamp(targetDx, dxMin, dxMax) > x0 - cartPad) {
          reqDyUp = Math.max(reqDyUp, cartTop + cartPad - rc.minY);
        }
      }
      if (reqDyUp <= dyMax) {
        candidates.unshift([clamp(targetDx, dxMin, dxMax), clamp(Math.max(reqDyUp, fullCenterDy), dyMin, dyMax)]);
      }

      const hitsLegend = (dx: number, dy: number): boolean => {
        if (!showLegend || x0 < 84) return false;
        for (const rc of rects) {
          if (rc.maxX + dx > 10 && rc.minX + dx < 84 && rc.minY + dy < 42 && rc.maxY + dy > 9) {
            return true;
          }
        }
        return false;
      };

      let best: { dx: number; dy: number; cost: number } | null = null;
      for (const [dx, dy] of candidates) {
        if (!Number.isFinite(dx) || !Number.isFinite(dy) || !fitsCartiglio(dx, dy)) continue;
        const cxShift = Math.abs((xmin + xmax) * 0.5 + dx - widthMm * 0.5);
        const cyShift = Math.abs((ymin + ymax) * 0.5 + dy - (heightMm + cartTop * 0.5) * 0.5);
        const cost = cxShift * 1.1 + cyShift + (hitsLegend(dx, dy) ? 80 : 0);
        if (!best || cost < best.cost) {
          best = { dx, dy, cost };
        }
      }
      return best ? { dx: best.dx, dy: best.dy } : null;
    };

    const makeBaseAnchors = (rearSide: 'afterLeft' | 'beforeRight' | 'topRight' = 'afterLeft'): Record<string, Vec2> => {
      let rearPos: Vec2 = [rearPrevRightX + gapRearRight - rear.minX, 0];
      if (rearSide === 'beforeRight') {
        rearPos = [rearPrevLeftX - gapRearLeft - rear.maxX, 0];
      } else if (rearSide === 'topRight') {
        const topY = 'BOTTOM' in slotExtents ? f.maxY + gapBottom - b.minY : f.maxY - rear.maxY;
        rearPos = [rearPrevRightX + gapRearRight - rear.minX, topY];
      }
      const base: Record<string, Vec2> = {
        FRONT: [0, 0],
        RIGHT: [rightAnchorX, 0],
        LEFT: [leftAnchorX, 0],
        TOP: [0, f.minY - gapTop - t.maxY],
        BOTTOM: [0, f.maxY + gapBottom - b.minY],
        REAR: rearPos,
      };
      for (const [label, source] of Object.entries(sectionReplacements)) {
        if (base[source]) {
          base[label] = base[source];
        }
      }
      return base;
    };

    const rearStrategies: Array<'afterLeft' | 'beforeRight' | 'topRight'> =
      explicitGap || !('REAR' in allStrokes) || 'REAR' in Object.fromEntries(Object.entries(sectionReplacements).map(([k, v]) => [v, k]))
        ? ['afterLeft']
        : ['afterLeft', 'beforeRight', 'topRight'];

    for (const rearStrat of rearStrategies) {
      const anchors = makeBaseAnchors(rearStrat);
      const placedRects: PlacedRect[] = [];
      for (const name of Object.keys(allStrokes)) {
        if (anchors[name]) {
          placedRects.push(buildViewBoxRect(name, anchors[name][0], anchors[name][1]));
        }
      }

      const extraNames = Object.keys(allStrokes).filter((n) => !anchors[n]);
      for (const name of extraNames) {
        const ext = viewExtents[name];
        const vw = viewMap.get(name);
        const auxMeta = vw?.classification === 'AUXILIARY_VIEW' ? vw.auxiliary_metadata : undefined;
        const auxOverride = auxiliaryOverrides[name];
        const placementMode = auxOverride?.placementMode ?? auxMeta?.placementMode ?? 'ALIGNED';
        const hw = textWidthMm(displayLabelByView[name] ?? name, 3) * 0.5 + 0.8;
        const topClear = Math.max(ext.labelY + 3.8, ext.inkMaxY);
        const wBox = Math.max(ext.inkMaxX, ext.cx + hw) - Math.min(ext.inkMinX, ext.cx - hw);
        const hBox = topClear - ext.inkMinY;

        let unionMinX = 0, unionMaxX = 0, unionMinY = 0, unionMaxY = 0;
        if (placedRects.length > 0) {
          unionMinX = Math.min(...placedRects.map((p) => p.minX));
          unionMaxX = Math.max(...placedRects.map((p) => p.maxX));
          unionMinY = Math.min(...placedRects.map((p) => p.minY));
          unionMaxY = Math.max(...placedRects.map((p) => p.maxY));
        }

        const slotCandidates: Vec2[] = [];
        let isExplicitFreePos = false;

        if (auxMeta) {
          const resolvedParentName =
            (auxMeta.parentViewId in anchors ? auxMeta.parentViewId : null) ??
            ('FRONT' in anchors ? 'FRONT' : Object.keys(anchors)[0]);
          const parentAnchor = resolvedParentName ? anchors[resolvedParentName] : ([0, 0] as Vec2);
          const parentExt = (resolvedParentName ? viewExtents[resolvedParentName] : undefined) ?? f;
          const parentCx = parentAnchor[0] + parentExt.cx;
          const parentCy = parentAnchor[1] + parentExt.cy;
          const freeOff = auxOverride?.freeOffsetMm ?? auxMeta.freeOffsetMm;

          if (placementMode === 'FREE' && freeOff && Number.isFinite(freeOff[0]) && Number.isFinite(freeOff[1])) {
            slotCandidates.push([parentCx + freeOff[0] - ext.cx, parentCy + freeOff[1] - ext.cy]);
            isExplicitFreePos = true;
          }

          if (placementMode === 'ALIGNED' && !isExplicitFreePos) {
            const rawDir = auxMeta.foldTransform2D?.unfoldDir2DInParent ?? [0, 1];
            const dLen = Math.hypot(rawDir[0], rawDir[1]);
            const ux = dLen > 1e-6 ? rawDir[0] / dLen : 0;
            const uy = dLen > 1e-6 ? rawDir[1] / dLen : 1;
            const pHalfW = (parentExt.inkMaxX - parentExt.inkMinX) * 0.5;
            const pHalfH = (parentExt.inkMaxY - parentExt.inkMinY) * 0.5;
            const aHalfW = wBox * 0.5;
            const aHalfH = hBox * 0.5;
            const baseDist =
              Math.abs(ux) * (pHalfW + aHalfW) +
              Math.abs(uy) * (pHalfH + aHalfH) +
              gapTarget +
              (uy > 0.25 ? 4.5 : 0);

            for (const mult of [1.0, 1.25, 1.55, 1.9, 2.3]) {
              const dist = baseDist * mult;
              slotCandidates.push([
                parentCx + ux * dist - ext.cx,
                parentCy + uy * dist - ext.cy,
              ]);
            }
          }
        }

        if (!isExplicitFreePos) {
          if (explicitGap) {
            slotCandidates.push([f.cx - ext.cx, unionMinY - gapTarget - minClearTarget - topClear]);
          } else {
            slotCandidates.push([unionMaxX + gapTarget - Math.min(ext.inkMinX, ext.cx - hw), f.cy - ext.cy]);
            if ('TOP' in anchors && 'RIGHT' in anchors) {
              slotCandidates.push([anchors.RIGHT[0] + r.cx - ext.cx, anchors.TOP[1] + t.cy - ext.cy]);
            }
            if ('BOTTOM' in anchors && 'RIGHT' in anchors) {
              slotCandidates.push([anchors.RIGHT[0] + r.cx - ext.cx, anchors.BOTTOM[1] + b.cy - ext.cy]);
            }
            slotCandidates.push([f.cx - ext.cx, unionMinY - gapTarget - minClearTarget - topClear]);
            slotCandidates.push([unionMinX - gapTarget - Math.max(ext.inkMaxX, ext.cx + hw), f.cy - ext.cy]);
          }
        }

        let bestCand: { pos: Vec2; shift: { dx: number; dy: number }; score: number } | null = null;
        for (let ci = 0; ci < slotCandidates.length; ci++) {
          const pos = slotCandidates[ci];
          const candRect = buildViewBoxRect(name, pos[0], pos[1]);
          const collides = placedRects.some((p) =>
            rectsOverlapLocal(p, candRect.minX, candRect.minY, candRect.maxX, candRect.maxY, minClearTarget * 0.7)
          );
          if (collides && !isExplicitFreePos) continue;
          const trialRects = [...placedRects, candRect];
          const shift = findBalancedPlacement(trialRects);
          if (!shift && !isExplicitFreePos) continue;
          const totalMinX = Math.min(unionMinX, candRect.minX);
          const totalMaxX = Math.max(unionMaxX, candRect.maxX);
          const totalMinY = Math.min(unionMinY, candRect.minY);
          const totalMaxY = Math.max(unionMaxY, candRect.maxY);
          const aspectRatio = Math.max(
            (totalMaxX - totalMinX) / Math.max(1, widthMm - 2 * marginMm),
            (totalMaxY - totalMinY) / Math.max(1, heightMm - 2 * marginMm)
          );
          // Strongly prefer earlier aligned ray candidates for AUXILIARY_ALIGNED
          const alignBonus = auxMeta && placementMode === 'ALIGNED' ? ci * 12 : 0;
          const areaPenalty =
            (totalMaxX - totalMinX) * (totalMaxY - totalMinY) * 0.0001 +
            aspectRatio * 10 +
            alignBonus +
            (wBox * hBox > 0 ? 0 : 1);
          if (!bestCand || areaPenalty < bestCand.score) {
            bestCand = { pos, shift: shift ?? { dx: 0, dy: 0 }, score: areaPenalty };
          }
          // Accept the first clean aligned ray position immediately for deterministic unfolding
          if (auxMeta && placementMode === 'ALIGNED' && ci === 0 && !collides && shift) {
            break;
          }
        }

        if (bestCand) {
          anchors[name] = bestCand.pos;
          placedRects.push(buildViewBoxRect(name, bestCand.pos[0], bestCand.pos[1]));
        } else {
          anchors[name] = slotCandidates[0];
          placedRects.push(buildViewBoxRect(name, slotCandidates[0][0], slotCandidates[0][1]));
        }
      }

      const shift = findBalancedPlacement(placedRects);
      if (shift) {
        return { anchors, shift, buildViewBoxRect, sharedRowLabelY, frontRowLabelY };
      }
    }
    return null;
  };

  const attempt =
    layoutCross(baseGapMm, minClear, explicitGap ? 3 : 5) ??
    (!explicitGap ? layoutCross(Math.min(baseGapMm, 11.5), 4.5, 2.5) : null) ??
    (!explicitGap ? layoutCross(Math.min(baseGapMm, 9.5), 3.0, 1.0) : null);

  if (!attempt) {
    throw new Error('Selected scale does not fit the sheet');
  }

  const { anchors, shift, buildViewBoxRect } = attempt;
  const { dx, dy } = shift;

  // Collect placed cutting-plane segments per view to prevent axis/centermark strokes hiding underneath CUTTING_PLANE
  const cutSegsByView: Record<string, Array<[Vec2, Vec2]>> = {};
  for (const view of views) {
    const [ax, ay] = anchors[view.name];
    for (const ann of normalizedAnnsByView[view.name] ?? []) {
      (cutSegsByView[view.name] ??= []).push([
        [ax + ann.ep0[0], ay + ann.ep0[1]],
        [ax + ann.ep1[0], ay + ann.ep1[1]],
      ]);
    }
  }

  const subtractCollinearCutSegments = (p0: Vec2, p1: Vec2, cuts: Array<[Vec2, Vec2]>): Array<[Vec2, Vec2]> => {
    const dxS = p1[0] - p0[0];
    const dyS = p1[1] - p0[1];
    const len = Math.hypot(dxS, dyS);
    if (len < 0.05) return [];
    const ux = dxS / len;
    const uy = dyS / len;
    const blocked: Array<[number, number]> = [];
    for (const [c0, c1] of cuts) {
      const cdx = c1[0] - c0[0];
      const cdy = c1[1] - c0[1];
      const clen = Math.hypot(cdx, cdy);
      if (clen < 0.05) continue;
      if (Math.abs(ux * (cdx / clen) + uy * (cdy / clen)) < 0.999) continue;
      const perp = Math.abs((c0[0] - p0[0]) * uy - (c0[1] - p0[1]) * ux);
      if (perp > 0.12) continue;
      const t0 = (c0[0] - p0[0]) * ux + (c0[1] - p0[1]) * uy;
      const t1 = (c1[0] - p0[0]) * ux + (c1[1] - p0[1]) * uy;
      const lo = Math.max(0, Math.min(t0, t1) - 0.02);
      const hi = Math.min(len, Math.max(t0, t1) + 0.02);
      if (hi - lo > 0.02) blocked.push([lo, hi]);
    }
    if (blocked.length === 0) return [[p0, p1]];
    blocked.sort((a, b) => a[0] - b[0]);
    const out: Array<[Vec2, Vec2]> = [];
    let cur = 0;
    for (const [lo, hi] of blocked) {
      if (lo - cur >= 0.5) {
        out.push([[p0[0] + ux * cur, p0[1] + uy * cur], [p0[0] + ux * lo, p0[1] + uy * lo]]);
      }
      if (hi > cur) cur = hi;
    }
    if (len - cur >= 0.5) {
      out.push([[p0[0] + ux * cur, p0[1] + uy * cur], [p0[0] + ux * len, p0[1] + uy * len]]);
    }
    return out;
  };

  const placed: Stroke[] = [];
  const labels: Array<[number, number, string]> = [];

  for (const [name, strokes] of Object.entries(allStrokes)) {
    const [ax, ay] = anchors[name];
    const ext = viewExtents[name];
    const viewCuts = cutSegsByView[name] ?? [];
    for (const s of strokes) {
      const mapped = s.points.map(([x, y]): Vec2 => [ax + x * scale, ay + y * scale]);
      const mappedClipRect: [number, number, number, number] | undefined = s.clipRect
        ? [
            ax + s.clipRect[0] * scale,
            ay + s.clipRect[1] * scale,
            ax + s.clipRect[2] * scale,
            ay + s.clipRect[3] * scale,
          ]
        : undefined;
      if (
        viewCuts.length > 0 &&
        !s.primitive &&
        mapped.length === 2 &&
        (s.kind === 'CENTERLINE' || s.kind === 'CENTERMARK' || s.kind === 'SYMMETRY_AXIS')
      ) {
        for (const [sp0, sp1] of subtractCollinearCutSegments(mapped[0], mapped[1], viewCuts)) {
          placed.push({
            points: [sp0, sp1],
            kind: s.kind,
            visibility: s.visibility,
            ...(s.secondaryMultiHub ? { secondaryMultiHub: true } : {}),
            ...(s.explainId ? { explainId: s.explainId } : {}),
            ...(s.semanticClass ? { semanticClass: s.semanticClass } : {}),
            ...(s.geometryRole ? { geometryRole: s.geometryRole } : {}),
            ...(s.renderingStyle ? { renderingStyle: s.renderingStyle } : {}),
            ...(s.tangentMeta ? { tangentMeta: s.tangentMeta } : {}),
            ...(mappedClipRect ? { clipRect: mappedClipRect } : {}),
          });
        }
      } else {
        placed.push({
          points: mapped,
          kind: s.kind,
          visibility: s.visibility,
          ...(s.primitive ? { primitive: scalePrimitive(s.primitive, ax, ay, scale) } : {}),
          ...(s.constraints
            ? { constraints: s.constraints.map(([cx, cy]): Vec2 => [ax + cx * scale, ay + cy * scale]) }
            : {}),
          ...(s.secondaryMultiHub ? { secondaryMultiHub: true } : {}),
          ...(s.explainId ? { explainId: s.explainId } : {}),
          ...(s.semanticClass ? { semanticClass: s.semanticClass } : {}),
          ...(s.geometryRole ? { geometryRole: s.geometryRole } : {}),
          ...(s.renderingStyle ? { renderingStyle: s.renderingStyle } : {}),
          ...(s.tangentMeta ? { tangentMeta: s.tangentMeta } : {}),
          ...(mappedClipRect ? { clipRect: mappedClipRect } : {}),
        });
      }
    }
    const useRowY = rowViewNames.has(name) && !activeAnnViews.has(name) && Number.isFinite(sharedRowLabelY);
    labels.push([ax + ext.cx, useRowY ? sharedRowLabelY : ay + ext.labelY, displayLabelByView[name] ?? name]);
  }

  for (const view of views) {
    const [ax, ay] = anchors[view.name];
    for (const ann of normalizedAnnsByView[view.name] ?? []) {
      const ep0: Vec2 = [ax + ann.ep0[0], ay + ann.ep0[1]];
      const ep1: Vec2 = [ax + ann.ep1[0], ay + ann.ep1[1]];
      placed.push({ points: [ep0, ep1], kind: 'CUTTING_PLANE', visibility: 'VISIBLE' });
      for (const [b0, b1] of ann.endBars) {
        placed.push({
          points: [
            [ax + b0[0], ay + b0[1]],
            [ax + b1[0], ay + b1[1]],
          ],
          kind: 'CUTTING_END',
          visibility: 'VISIBLE',
        });
      }
      for (const arr of ann.arrows) {
        placed.push({
          points: [
            [ax + arr.tail[0], ay + arr.tail[1]],
            [ax + arr.tip[0], ay + arr.tip[1]],
          ],
          kind: 'SECTION_ARROW',
          visibility: 'VISIBLE',
        });
        placed.push({
          points: arr.headPoly.map(([hx, hy]): Vec2 => [ax + hx, ay + hy]),
          kind: 'SECTION_ARROW',
          visibility: 'VISIBLE',
        });
        labels.push([ax + arr.lx, ay + arr.ly, arr.letter]);
      }
      const targetLabel = displayLabelByView[view.name] ?? view.name;
      const labelIdx = labels.findIndex((lbl) => lbl[2] === targetLabel);
      if (labelIdx >= 0) {
        const [lx, ly, lname] = labels[labelIdx];
        labels[labelIdx] = [lx, Math.max(ly, ay + ann.topY + 5), lname];
      }
    }

    for (const auxArr of normalizedAuxArrowsByView[view.name] ?? []) {
      placed.push({
        points: [
          [ax + auxArr.tail[0], ay + auxArr.tail[1]],
          [ax + auxArr.tip[0], ay + auxArr.tip[1]],
        ],
        kind: 'AUX_VIEW_ARROW',
        visibility: 'VISIBLE',
        explainId: `${auxArr.auxiliaryViewId}_view_arrow`,
      });
      placed.push({
        points: auxArr.headPoly.map(([hx, hy]): Vec2 => [ax + hx, ay + hy]),
        kind: 'AUX_VIEW_ARROW',
        visibility: 'VISIBLE',
        explainId: `${auxArr.auxiliaryViewId}_view_arrow_head`,
      });
      labels.push([ax + auxArr.lx, ay + auxArr.ly, auxArr.letter]);
    }
  }

  if (placed.length === 0) {
    throw new Error('Cannot export an empty sheet');
  }

  const shiftedStrokes: Stroke[] = placed.map((s) => ({
    points: s.points.map(([x, y]): Vec2 => [x + dx, y + dy]),
    kind: s.kind,
    visibility: s.visibility,
    ...(s.primitive ? { primitive: scalePrimitive(s.primitive, dx, dy, 1) } : {}),
    ...(s.constraints
      ? { constraints: s.constraints.map(([cx, cy]): Vec2 => [cx + dx, cy + dy]) }
      : {}),
    ...(s.secondaryMultiHub ? { secondaryMultiHub: true } : {}),
    ...(s.explainId ? { explainId: s.explainId } : {}),
    ...(s.semanticClass ? { semanticClass: s.semanticClass } : {}),
    ...(s.geometryRole ? { geometryRole: s.geometryRole } : {}),
    ...(s.renderingStyle ? { renderingStyle: s.renderingStyle } : {}),
    ...(s.tangentMeta ? { tangentMeta: s.tangentMeta } : {}),
    ...(s.clipRect
      ? {
          clipRect: [
            s.clipRect[0] + dx,
            s.clipRect[1] + dy,
            s.clipRect[2] + dx,
            s.clipRect[3] + dy,
          ] as [number, number, number, number],
        }
      : {}),
  }));


  const border: Stroke = {
    points: [
      [marginMm, marginMm],
      [widthMm - marginMm, marginMm],
      [widthMm - marginMm, heightMm - marginMm],
      [marginMm, heightMm - marginMm],
      [marginMm, marginMm],
    ],
    kind: 'TITLE_BLOCK',
    visibility: 'VISIBLE',
  };

  const block: Stroke[] = [
    {
      points: [
        [x0, y0],
        [x0, y0 + 28 + extra],
        [x1, y0 + 28 + extra],
      ],
      kind: 'TITLE_BLOCK',
      visibility: 'VISIBLE',
    },
  ];
  if (extended) {
    block.push({
      points: [[x0, y0 + 28], [x1, y0 + 28]],
      kind: 'TITLE_BLOCK',
      visibility: 'VISIBLE',
    });
  }
  // Lower horizontal Cartiglio divider (y0 + 9) stops at the ISO symbol column (x0 + 154) so it does not strike through the First-Angle symbol
  block.push({
    points: [[x0, y0 + 9], [x0 + 154, y0 + 9]],
    kind: 'TITLE_BLOCK',
    visibility: 'VISIBLE',
  });
  block.push({
    points: [[x0, y0 + 18], [x1, y0 + 18]],
    kind: 'TITLE_BLOCK',
    visibility: 'VISIBLE',
  });
  // Vertical dividers: main left metadata column | scale/status column | UNI EN ISO symbol box (26mm wide)
  block.push({
    points: [[x0 + 110, y0], [x0 + 110, y0 + 18]],
    kind: 'TITLE_BLOCK',
    visibility: 'VISIBLE',
  });
  block.push({
    points: [[x0 + 154, y0], [x0 + 154, y0 + 18]],
    kind: 'TITLE_BLOCK',
    visibility: 'VISIBLE',
  });

  // Official UNI EN ISO 128-30 First-Angle Projection Symbol (Method E):
  // Truncated cone on LEFT (small diameter on left, large diameter on right) + 2 concentric circles on RIGHT
  const symY = y0 + 9;
  const coneCx = x0 + 161.5;
  const circCx = x0 + 172.5;
  const isoSymbolStrokes: Stroke[] = [
    {
      points: [
        [coneCx - 3.5, symY + 2.0],
        [coneCx + 3.5, symY + 4.0],
        [coneCx + 3.5, symY - 4.0],
        [coneCx - 3.5, symY - 2.0],
        [coneCx - 3.5, symY + 2.0],
      ],
      kind: 'SHARP',
      visibility: 'VISIBLE',
    },
    {
      points: [[circCx + 4.0, symY], [circCx, symY + 4.0], [circCx - 4.0, symY], [circCx, symY - 4.0], [circCx + 4.0, symY]],
      kind: 'SHARP',
      visibility: 'VISIBLE',
      primitive: { type: 'circle', center: [circCx, symY], radius: 4.0 },
    },
    {
      points: [[circCx + 2.0, symY], [circCx, symY + 2.0], [circCx - 2.0, symY], [circCx, symY - 2.0], [circCx + 2.0, symY]],
      kind: 'SHARP',
      visibility: 'VISIBLE',
      primitive: { type: 'circle', center: [circCx, symY], radius: 2.0 },
    },
    {
      points: [[coneCx - 5.2, symY], [circCx + 5.5, symY]],
      kind: 'CENTERLINE',
      visibility: 'VISIBLE',
    },
    {
      points: [[circCx, symY - 5.2], [circCx, symY + 5.2]],
      kind: 'CENTERLINE',
      visibility: 'VISIBLE',
    },
  ];

  const fitCartiglioLabel = (text: string, maxWidthMm: number, baseSize = 3, minSize = 1.9): number => {
    const w = textWidthMm(text, baseSize);
    if (w <= maxWidthMm || w <= 1e-6) return baseSize;
    return Math.max(minSize, Number(((maxWidthMm / w) * baseSize).toFixed(2)));
  };

  const scaleLabel = scale <= 1 ? `1:${Number((1 / scale).toPrecision(6))}` : `${Number(scale.toPrecision(6))}:1`;
  const titleText = String(metadata.title || title).slice(0, 80);
  const drawingText = 'Disegno: ' + String(metadata.drawingNumber || 'ORTHO-01').slice(0, 45);
  const scaleText = `Scala ${scaleLabel} | ${widthMm === 420 ? 'A3' : 'A4'}`;
  const stdText = 'OrthoLearn STANDARD_V1 | Primo diedro';
  const statusText = 'Foglio 1/1 | ' + String(metadata.status || 'BOZZA').slice(0, 20);

  const titleLabels: Array<[number, number, string, number?]> = [
    [x0 + 3, y0 + 22, titleText, fitCartiglioLabel(titleText, 174)],
    [x0 + 3, y0 + 12, drawingText, fitCartiglioLabel(drawingText, 104)],
    [x0 + 112.5, y0 + 12, scaleText, fitCartiglioLabel(scaleText, 39)],
    [x0 + 3, y0 + 3, stdText, fitCartiglioLabel(stdText, 104)],
    [x0 + 112.5, y0 + 3, statusText, fitCartiglioLabel(statusText, 39)],
  ];
  if (extended) {
    const dateText = String(metadata.date || '').slice(0, 24).trim();
    const dateSize = dateText ? fitCartiglioLabel(dateText, 36) : 3;
    const dateWidth = dateText ? textWidthMm(dateText, dateSize) : 0;
    const stuInst = `${String(metadata.studentName || '').slice(0, 60).trim()} | ${String(metadata.institution || '').slice(0, 80).trim()}`
      .replace(/^[ |]+|[ |]+$/g, '');
    const stuMaxW = Math.max(95, 171 - (dateWidth > 0 ? dateWidth + 4 : 0));
    if (stuInst) {
      titleLabels.push([x0 + 3, y0 + 31, stuInst, fitCartiglioLabel(stuInst, stuMaxW)]);
    }
    if (dateText) {
      const dateX = Math.min(x0 + 145, x1 - 3 - dateWidth);
      titleLabels.push([dateX, y0 + 31, dateText, dateSize]);
    }
  }

  // Compact bottom-left LEGENDA (when clear of all placed views and left of Cartiglio)
  const legendStrokes: Stroke[] = [];
  const legendLabels: Array<[number, number, string, string, number?]> = [];
  if (showLegend && x0 >= 84) {
    const legBox: PlacedRect = { name: 'LEGENDA', minX: 14, minY: 13, maxX: 80, maxY: 38 };
    let legClear = true;
    for (const name of Object.keys(allStrokes)) {
      const [ax, ay] = anchors[name];
      const rect = buildViewBoxRect(name, ax, ay);
      const shiftedRect: PlacedRect = {
        name,
        minX: rect.minX + dx,
        minY: rect.minY + dy,
        maxX: rect.maxX + dx,
        maxY: rect.maxY + dy,
      };
      if (rectsOverlap(shiftedRect, legBox.minX, legBox.minY, legBox.maxX, legBox.maxY, 4)) {
        legClear = false;
        break;
      }
    }
    if (legClear) {
      const legTitleCol =
        renderProfile === 'technical'
          ? '#0f172a'
          : renderProfile === 'didactic'
            ? '#059669'
            : '#1d6f8a';
      const legHiddenCol =
        renderProfile === 'technical'
          ? '#334155'
          : renderProfile === 'didactic'
            ? '#dc2626'
            : '#c0392b';
      const legAxisCol =
        renderProfile === 'technical'
          ? '#1e293b'
          : renderProfile === 'didactic'
            ? '#059669'
            : '#1d6f8a';
      legendLabels.push([16, 33.5, renderProfile === 'didactic' ? 'LEGENDA DIDATTICA' : 'LEGENDA', legTitleCol, 2.4]);
      legendStrokes.push({ points: [[16, 29.8], [23, 29.8]], kind: 'LEGEND_VISIBLE', visibility: 'VISIBLE' });
      legendLabels.push([25, 29.0, renderProfile === 'didactic' ? 'Spigoli / Silhouette (blu)' : 'Contorni visibili', '#1e293b', 2.3]);
      legendStrokes.push({ points: [[16, 25.8], [23, 25.8]], kind: 'LEGEND_HIDDEN', visibility: 'HIDDEN' });
      legendLabels.push([25, 25.0, 'Linee nascoste', legHiddenCol, 2.3]);
      legendStrokes.push({ points: [[16, 21.8], [23, 21.8]], kind: 'LEGEND_AXIS', visibility: 'VISIBLE' });
      legendLabels.push([25, 21.0, renderProfile === 'didactic' ? 'Assi (verde) / Sezioni (viola)' : 'Assi e tracce di sezione', legAxisCol, 2.3]);
      if (tangentMode !== 'REMOVED') {
        const legTanStyle = tangentMode === 'PHANTOM' ? 'PHANTOM' : 'THIN_CONTINUOUS';
        legendStrokes.push({
          points: [[16, 17.8], [23, 17.8]],
          kind: 'LEGEND_TANGENT',
          visibility: 'VISIBLE',
          geometryRole: 'TANGENT_EDGE',
          renderingStyle: legTanStyle,
        });
        legendLabels.push([
          25,
          17.0,
          tangentMode === 'PHANTOM' ? 'Linee di tangenza (phantom)' : 'Linee di tangenza (visibili)',
          '#64748b',
          2.3,
        ]);
      }
    }
  }

  return {
    width_mm: widthMm,
    height_mm: heightMm,
    scale,
    profile: 'OrthoLearn STANDARD_V1',
    render_profile: renderProfile,
    strokes: [...shiftedStrokes, border, ...block, ...isoSymbolStrokes, ...legendStrokes],
    labels: labels.map(([x, y, name]): [number, number, string] => [x + dx, y + dy, name]),
    title_labels: titleLabels,
    legend_labels: legendLabels,
    title,
    views: Object.keys(allStrokes),
    tangent_mode: tangentMode,
  };
}

export function fitSheet(views: WireView[], candidateScales: number[], params: MakeSheetParams = {}): BuiltSheet {
  if (!candidateScales || candidateScales.length === 0) {
    throw new Error('Explicit fit candidates are required');
  }
  const uniqueSorted = Array.from(new Set(candidateScales)).sort((a, b) => b - a);
  let failure: Error | null = null;
  for (const scale of uniqueSorted) {
    try {
      return makeSheet(views, { ...params, scale });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('does not fit')) throw err;
      failure = err instanceof Error ? err : new Error(msg);
    }
  }
  throw failure ?? new Error('Selected scale does not fit the sheet');
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

function catmullRomControlPoints(pts: Vec2[], closed: boolean): Array<{ c1: Vec2; c2: Vec2; end: Vec2 }> {
  const n = pts.length;
  if (n < 2) return [];
  const segs: Array<{ c1: Vec2; c2: Vec2; end: Vec2 }> = [];
  const lastIdx = n - 1;
  const ringCount = closed && Math.hypot(pts[0][0] - pts[lastIdx][0], pts[0][1] - pts[lastIdx][1]) < 1e-3 ? lastIdx : n;

  for (let i = 0; i < n - 1; i++) {
    const p0 = i > 0 ? pts[i - 1] : closed && ringCount > 2 ? pts[ringCount - 1] : pts[0];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 =
      i + 2 < n
        ? pts[i + 2]
        : closed && ringCount > 2
          ? pts[(i + 2) % ringCount]
          : pts[n - 1];
    const segLen = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const maxH = segLen * 0.45;
    let h1x = (p2[0] - p0[0]) / 6;
    let h1y = (p2[1] - p0[1]) / 6;
    const l1 = Math.hypot(h1x, h1y);
    if (l1 > maxH && l1 > 1e-9) {
      h1x *= maxH / l1;
      h1y *= maxH / l1;
    }
    let h2x = (p3[0] - p1[0]) / 6;
    let h2y = (p3[1] - p1[1]) / 6;
    const l2 = Math.hypot(h2x, h2y);
    if (l2 > maxH && l2 > 1e-9) {
      h2x *= maxH / l2;
      h2y *= maxH / l2;
    }
    segs.push({
      c1: [p1[0] + h1x, p1[1] + h1y],
      c2: [p2[0] - h2x, p2[1] - h2y],
      end: p2,
    });
  }
  return segs;
}

function svgPrimitiveElement(s: Stroke, h: number, commonAttrs: string): string | null {
  const prim = s.primitive;
  if (!prim) return null;
  const twoPi = Math.PI * 2;
  const f = (n: number) => n.toFixed(4);

  if (prim.type === 'circle') {
    if (prim.radius <= 1e-4) return null;
    return `<circle ${commonAttrs} cx="${f(prim.center[0])}" cy="${f(h - prim.center[1])}" r="${f(prim.radius)}" fill="none"/>`;
  }

  if (prim.type === 'arc') {
    if (prim.radius <= 1e-4) return null;
    const sweepMag = prim.ccw
      ? ((prim.endAngle - prim.startAngle) % twoPi + twoPi) % twoPi
      : ((prim.startAngle - prim.endAngle) % twoPi + twoPi) % twoPi;
    if (sweepMag >= twoPi - 0.02 || sweepMag < 1e-4) {
      return `<circle ${commonAttrs} cx="${f(prim.center[0])}" cy="${f(h - prim.center[1])}" r="${f(prim.radius)}" fill="none"/>`;
    }
    const x0 = prim.center[0] + prim.radius * Math.cos(prim.startAngle);
    const y0 = h - (prim.center[1] + prim.radius * Math.sin(prim.startAngle));
    const x1 = prim.center[0] + prim.radius * Math.cos(prim.endAngle);
    const y1 = h - (prim.center[1] + prim.radius * Math.sin(prim.endAngle));
    const largeArc = sweepMag > Math.PI ? 1 : 0;
    const sweepFlag = prim.ccw ? 0 : 1;
    const d = `M ${f(x0)} ${f(y0)} A ${f(prim.radius)} ${f(prim.radius)} 0 ${largeArc} ${sweepFlag} ${f(x1)} ${f(y1)}`;
    return `<path ${commonAttrs} d="${d}" fill="none"/>`;
  }

  if (prim.type === 'ellipse') {
    if (prim.rx <= 1e-4 || prim.ry <= 1e-4) return null;
    const cx = prim.center[0];
    const cySvg = h - prim.center[1];
    const rotDeg = (-prim.rotation * 180) / Math.PI;
    if (prim.isFull) {
      const xf = Math.abs(rotDeg) > 0.01 ? ` transform="rotate(${rotDeg.toFixed(3)} ${f(cx)} ${f(cySvg)})"` : '';
      return `<ellipse ${commonAttrs} cx="${f(cx)}" cy="${f(cySvg)}" rx="${f(prim.rx)}" ry="${f(prim.ry)}"${xf} fill="none"/>`;
    }
    const sweepMag = prim.ccw
      ? ((prim.endAngle - prim.startAngle) % twoPi + twoPi) % twoPi
      : ((prim.startAngle - prim.endAngle) % twoPi + twoPi) % twoPi;
    if (sweepMag >= twoPi - 0.02 || sweepMag < 1e-4) {
      const xf = Math.abs(rotDeg) > 0.01 ? ` transform="rotate(${rotDeg.toFixed(3)} ${f(cx)} ${f(cySvg)})"` : '';
      return `<ellipse ${commonAttrs} cx="${f(cx)}" cy="${f(cySvg)}" rx="${f(prim.rx)}" ry="${f(prim.ry)}"${xf} fill="none"/>`;
    }
    const cR = Math.cos(prim.rotation);
    const sR = Math.sin(prim.rotation);
    const ellPt = (t: number): Vec2 => {
      const lx = prim.rx * Math.cos(t);
      const ly = prim.ry * Math.sin(t);
      return [cx + lx * cR - ly * sR, h - (prim.center[1] + lx * sR + ly * cR)];
    };
    const [x0, y0] = ellPt(prim.startAngle);
    const [x1, y1] = ellPt(prim.endAngle);
    const largeArc = sweepMag > Math.PI ? 1 : 0;
    const sweepFlag = prim.ccw ? 0 : 1;
    const d = `M ${f(x0)} ${f(y0)} A ${f(prim.rx)} ${f(prim.ry)} ${rotDeg.toFixed(3)} ${largeArc} ${sweepFlag} ${f(x1)} ${f(y1)}`;
    return `<path ${commonAttrs} d="${d}" fill="none"/>`;
  }

  if (prim.type === 'spline' && s.points.length >= 4) {
    const segs = catmullRomControlPoints(s.points, prim.closed);
    if (segs.length === 0) return null;
    const dParts = [`M ${f(s.points[0][0])} ${f(h - s.points[0][1])}`];
    for (const seg of segs) {
      dParts.push(
        `C ${f(seg.c1[0])} ${f(h - seg.c1[1])}, ${f(seg.c2[0])} ${f(h - seg.c2[1])}, ${f(seg.end[0])} ${f(h - seg.end[1])}`
      );
    }
    if (prim.closed) dParts.push('Z');
    return `<path ${commonAttrs} d="${dParts.join(' ')}" fill="none"/>`;
  }

  return null;
}

export function svgExport(sheet: BuiltSheet, sceneInput?: PaperScene): string {
  const scene = sceneInput ?? buildPaperScene(sheet);
  const w = scene.widthMm;
  const h = scene.heightMm;
  const lines: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}" shape-rendering="geometricPrecision">`,
    '<rect width="100%" height="100%" fill="white"/>',
  ];

  // Collect unique partial-view clip rects so SVG emits matching <clipPath> definitions (1:1 parity with PDF!)
  const clipDefs = new Map<string, [number, number, number, number]>();
  const clipIdFor = (rect: [number, number, number, number]): string => {
    const key = rect.map((v) => v.toFixed(3)).join('_');
    let id = '';
    if (!clipDefs.has(key)) {
      clipDefs.set(key, rect);
    }
    const idx = Array.from(clipDefs.keys()).indexOf(key);
    id = `partial-clip-${idx}`;
    return id;
  };
  for (const item of scene.strokes) {
    if (item.stroke.clipRect) clipIdFor(item.stroke.clipRect);
  }
  if (clipDefs.size > 0) {
    lines.push('<defs>');
    let ci = 0;
    for (const [, [x0, y0, x1, y1]] of clipDefs) {
      const rx = Math.min(x0, x1);
      const ry = h - Math.max(y0, y1);
      const rw = Math.max(0.01, Math.abs(x1 - x0));
      const rh = Math.max(0.01, Math.abs(y1 - y0));
      lines.push(
        `<clipPath id="partial-clip-${ci}"><rect x="${rx.toFixed(4)}" y="${ry.toFixed(4)}" width="${rw.toFixed(4)}" height="${rh.toFixed(4)}"/></clipPath>`
      );
      ci++;
    }
    lines.push('</defs>');
  }

  let currentKey = '';
  let inGroup = false;
  for (const item of scene.strokes) {
    const s = item.stroke;
    const key = `${s.visibility}::${s.kind}`;
    if (key !== currentKey) {
      if (inGroup) lines.push('</g>');
      lines.push(`<g id="layer-${s.kind}-${s.visibility}" data-kind="${s.kind}" data-visibility="${s.visibility}">`);
      currentKey = key;
      inGroup = true;
    }
    const dAttr = item.dashMm.length > 0 ? ` stroke-dasharray="${item.dashMm.join(' ')}"` : '';
    const offAttr =
      item.dashMm.length > 0 && Math.abs(item.dashOffsetMm) > 1e-4
        ? ` stroke-dashoffset="${item.dashOffsetMm.toFixed(4)}"`
        : '';
    const explainAttr = s.explainId ? ` data-explain-id="${escapeXml(s.explainId)}"` : '';
    const semanticAttr = s.semanticClass ? ` data-semantic="${escapeXml(s.semanticClass)}"` : '';
    const roleAttr = s.geometryRole ? ` data-geometry-role="${escapeXml(s.geometryRole)}"` : '';
    const styleAttr = s.renderingStyle ? ` data-rendering-style="${escapeXml(s.renderingStyle)}"` : '';
    const clipAttr = s.clipRect ? ` clip-path="url(#${clipIdFor(s.clipRect)})"` : '';
    const commonAttrs = `data-kind="${s.kind}" data-visibility="${s.visibility}"${explainAttr}${semanticAttr}${roleAttr}${styleAttr}${clipAttr} stroke="${item.color}" stroke-width="${item.widthMm}" stroke-linecap="${item.lineCap}" stroke-linejoin="round"${dAttr}${offAttr}`;

    const primEl = svgPrimitiveElement(s, h, commonAttrs);
    if (primEl) {
      lines.push(primEl);
    } else if (item.filledArrow) {
      const pts = s.points.slice(0, 3).map(([x, y]) => `${x.toFixed(4)},${(h - y).toFixed(4)}`).join(' ');
      lines.push(`<polygon ${commonAttrs} points="${pts}" fill="${item.color}"/>`);
    } else {
      const pts = s.points.map(([x, y]) => `${x.toFixed(4)},${(h - y).toFixed(4)}`).join(' ');
      lines.push(`<polyline ${commonAttrs} points="${pts}" fill="none"/>`);
    }
  }
  if (inGroup) lines.push('</g>');

  for (const lbl of scene.labels) {
    const svgX = Number(lbl.xMm.toFixed(4));
    const svgY = Number((h - lbl.yMm).toFixed(4));
    if (lbl.layer === 'VIEW_LABEL') {
      lines.push(
        `<text x="${svgX}" y="${svgY}" font-size="${lbl.fontSizeMm}" font-weight="${lbl.fontWeight}" font-family="sans-serif" text-anchor="middle" fill="${lbl.color}">${escapeXml(lbl.text)}</text>`
      );
    } else if (lbl.layer === 'LEGEND') {
      lines.push(
        `<text data-kind="LEGEND" x="${svgX}" y="${svgY}" font-size="${Number(lbl.fontSizeMm.toFixed(2))}" font-weight="${lbl.fontWeight}" font-family="sans-serif" fill="${lbl.color}">${escapeXml(lbl.text)}</text>`
      );
    } else {
      lines.push(
        `<text data-kind="TITLE_BLOCK" x="${svgX}" y="${svgY}" font-size="${Number(lbl.fontSizeMm.toFixed(2))}" font-family="sans-serif" fill="${lbl.color}">${escapeXml(lbl.text)}</text>`
      );
    }
  }
  lines.push('</svg>');
  return lines.join('\n');
}

function encodeWinAnsi(text: string): Uint8Array {
  const cp1252Extras: Record<number, number> = {
    0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85,
    0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A,
    0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92,
    0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
    0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C,
    0x017E: 0x9E, 0x0178: 0x9F,
  };
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 0x5c || code === 0x28 || code === 0x29) {
      out.push(0x5c, code);
    } else if (code < 0x80 || (code >= 0xa0 && code <= 0xff)) {
      out.push(code);
    } else if (code in cp1252Extras) {
      out.push(cp1252Extras[code]);
    } else {
      out.push(0x3f);
    }
  }
  return Uint8Array.from(out);
}

function appendEllipticalArcPdf(
  out: string[],
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rot: number,
  a0: number,
  sweep: number,
  factor: number,
  closed: boolean
) {
  const cR = Math.cos(rot);
  const sR = Math.sin(rot);
  const mapPt = (lx: number, ly: number): [number, number] => [
    (cx + lx * cR - ly * sR) * factor,
    (cy + lx * sR + ly * cR) * factor,
  ];

  const nSegs = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2)));
  const dA = sweep / nSegs;
  const k = (4 / 3) * Math.tan(dA / 4);

  const [sx, sy] = mapPt(rx * Math.cos(a0), ry * Math.sin(a0));
  out.push(`${sx.toFixed(5)} ${sy.toFixed(5)} m`);

  for (let i = 0; i < nSegs; i++) {
    const t0 = a0 + i * dA;
    const t1 = t0 + dA;
    const ct0 = Math.cos(t0), st0 = Math.sin(t0);
    const ct1 = Math.cos(t1), st1 = Math.sin(t1);
    const [c1x, c1y] = mapPt(rx * (ct0 - k * st0), ry * (st0 + k * ct0));
    const [c2x, c2y] = mapPt(rx * (ct1 + k * st1), ry * (st1 - k * ct1));
    const [ex, ey] = mapPt(rx * ct1, ry * st1);
    out.push(`${c1x.toFixed(5)} ${c1y.toFixed(5)} ${c2x.toFixed(5)} ${c2y.toFixed(5)} ${ex.toFixed(5)} ${ey.toFixed(5)} c`);
  }
  out.push(closed ? 's' : 'S');
}

export function pdfExport(sheet: BuiltSheet, sceneInput?: PaperScene): Buffer {
  const scene = sceneInput ?? buildPaperScene(sheet);
  const factor = 72 / 25.4;
  const content: string[] = ['1 J 1 j', '0.094 0.149 0.212 RG', '0.094 0.149 0.212 rg'];
  const twoPi = Math.PI * 2;
  for (const item of scene.strokes) {
    const s = item.stroke;
    content.push(`/${s.kind}_${s.visibility} BMC`);
    if (s.clipRect) {
      const [cx0, cy0, cx1, cy1] = s.clipRect;
      const rx = Math.min(cx0, cx1) * factor;
      const ry = Math.min(cy0, cy1) * factor;
      const rw = Math.max(0.01, Math.abs(cx1 - cx0) * factor);
      const rh = Math.max(0.01, Math.abs(cy1 - cy0) * factor);
      content.push(`q ${rx.toFixed(5)} ${ry.toFixed(5)} ${rw.toFixed(5)} ${rh.toFixed(5)} re W n`);
    }
    const rgb = hexToPdfRgb(item.color);
    content.push(item.lineCap === 'butt' ? '0 J 1 j' : '1 J 1 j');
    content.push(`${rgb} RG ${rgb} rg`);
    content.push(`${(item.widthMm * factor).toFixed(5)} w`);
    content.push(`[${item.dashMm.map((d) => (d * factor).toFixed(5)).join(' ')}] ${(item.dashOffsetMm * factor).toFixed(5)} d`);

    const prim = s.primitive;
    if (prim?.type === 'circle' && prim.radius > 1e-4) {
      appendEllipticalArcPdf(content, prim.center[0], prim.center[1], prim.radius, prim.radius, 0, 0, twoPi, factor, true);
    } else if (prim?.type === 'arc' && prim.radius > 1e-4) {
      const mag = prim.ccw
        ? ((prim.endAngle - prim.startAngle) % twoPi + twoPi) % twoPi
        : ((prim.startAngle - prim.endAngle) % twoPi + twoPi) % twoPi;
      if (mag >= twoPi - 0.02 || mag < 1e-4) {
        appendEllipticalArcPdf(content, prim.center[0], prim.center[1], prim.radius, prim.radius, 0, 0, twoPi, factor, true);
      } else {
        appendEllipticalArcPdf(content, prim.center[0], prim.center[1], prim.radius, prim.radius, 0, prim.startAngle, prim.ccw ? mag : -mag, factor, false);
      }
    } else if (prim?.type === 'ellipse' && prim.rx > 1e-4 && prim.ry > 1e-4) {
      if (prim.isFull) {
        appendEllipticalArcPdf(content, prim.center[0], prim.center[1], prim.rx, prim.ry, prim.rotation, 0, twoPi, factor, true);
      } else {
        const mag = prim.ccw
          ? ((prim.endAngle - prim.startAngle) % twoPi + twoPi) % twoPi
          : ((prim.startAngle - prim.endAngle) % twoPi + twoPi) % twoPi;
        if (mag >= twoPi - 0.02 || mag < 1e-4) {
          appendEllipticalArcPdf(content, prim.center[0], prim.center[1], prim.rx, prim.ry, prim.rotation, 0, twoPi, factor, true);
        } else {
          appendEllipticalArcPdf(content, prim.center[0], prim.center[1], prim.rx, prim.ry, prim.rotation, prim.startAngle, prim.ccw ? mag : -mag, factor, false);
        }
      }
    } else if (prim?.type === 'spline' && s.points.length >= 4) {
      const segs = catmullRomControlPoints(s.points, prim.closed);
      content.push(`${(s.points[0][0] * factor).toFixed(5)} ${(s.points[0][1] * factor).toFixed(5)} m`);
      for (const seg of segs) {
        content.push(
          `${(seg.c1[0] * factor).toFixed(5)} ${(seg.c1[1] * factor).toFixed(5)} ${(seg.c2[0] * factor).toFixed(5)} ${(seg.c2[1] * factor).toFixed(5)} ${(seg.end[0] * factor).toFixed(5)} ${(seg.end[1] * factor).toFixed(5)} c`
        );
      }
      content.push(prim.closed ? 's' : 'S');
    } else if (item.filledArrow) {
      const tri = s.points.slice(0, 3);
      tri.forEach(([x, y], idx) => {
        content.push(`${(x * factor).toFixed(5)} ${(y * factor).toFixed(5)} ${idx === 0 ? 'm' : 'l'}`);
      });
      content.push('b');
    } else {
      s.points.forEach(([x, y], idx) => {
        content.push(`${(x * factor).toFixed(5)} ${(y * factor).toFixed(5)} ${idx === 0 ? 'm' : 'l'}`);
      });
      content.push('S');
    }
    if (s.clipRect) {
      content.push('Q');
    }
    content.push('EMC');
  }

  const streamChunks: Uint8Array[] = [Buffer.from(content.join('\n') + '\n', 'latin1')];
  for (const lbl of scene.labels) {
    const rgb = hexToPdfRgb(lbl.color);
    const halfW = lbl.centered ? textWidthMm(lbl.text, lbl.fontSizeMm) / 2 : 0;
    let tm: string;
    if (Math.abs(lbl.rotationDeg - 90) < 0.5) {
      const tx = lbl.xMm * factor;
      const ty = (lbl.yMm - halfW) * factor;
      tm = `0 1 -1 0 ${tx.toFixed(5)} ${ty.toFixed(5)} Tm`;
    } else {
      const x = lbl.xMm - halfW;
      tm = `1 0 0 1 ${(x * factor).toFixed(5)} ${(lbl.yMm * factor).toFixed(5)} Tm`;
    }
    const prefix = Buffer.from(`BT ${rgb} rg /F1 ${(lbl.fontSizeMm * factor).toFixed(5)} Tf ${tm} (`, 'latin1');
    const body = encodeWinAnsi(lbl.text);
    const suffix = Buffer.from(') Tj ET\n', 'latin1');
    streamChunks.push(prefix, body, suffix);
  }

  const streamBuf = Buffer.concat(streamChunks);
  const objects: Buffer[] = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>', 'latin1'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>', 'latin1'),
    Buffer.from(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${(sheet.width_mm * factor).toFixed(5)} ${(sheet.height_mm * factor).toFixed(5)}] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>`,
      'latin1'
    ),
    Buffer.concat([
      Buffer.from(`<< /Length ${streamBuf.length} >>\nstream\n`, 'latin1'),
      streamBuf,
      Buffer.from('\nendstream', 'latin1'),
    ]),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', 'latin1'),
  ];

  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n', 'latin1')];
  let cursor = parts[0].length;
  const offsets: number[] = [];

  objects.forEach((obj, idx) => {
    offsets.push(cursor);
    const header = Buffer.from(`${idx + 1} 0 obj\n`, 'latin1');
    const footer = Buffer.from('\nendobj\n', 'latin1');
    parts.push(header, obj, footer);
    cursor += header.length + obj.length + footer.length;
  });

  const xrefPos = cursor;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
  for (const off of offsets) {
    xrefLines.push(`${String(off).padStart(10, '0')} 00000 n \n`);
  }
  xrefLines.push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);
  parts.push(Buffer.from(xrefLines.join(''), 'latin1'));
  return Buffer.concat(parts);
}
