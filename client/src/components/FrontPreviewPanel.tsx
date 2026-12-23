import type { CurveData, RenderProfile, SemanticCurveClass, Vec2, WireView } from '../types';

interface FrontPreviewPanelProps {
  view: WireView | null;
  title?: string;
  renderProfile?: RenderProfile;
  onSelectCurve?: (explainId: string) => void;
}

function didacticStrokeColor(c: CurveData): string {
  const sem: SemanticCurveClass | undefined = c.provenance?.nextGenSemantic;
  if (c.kind === 'CUT' || sem === 'SECTION_CUT') return '#7c3aed';
  if (c.kind === 'TANGENT_FILLET' || sem === 'TANGENT_FILLET' || sem === 'TANGENT_EDGE') return '#d97706';
  if (c.visibility === 'HIDDEN') return '#dc2626';
  if (sem === 'VISIBLE_SILHOUETTE' || c.kind === 'OUTLINE') return '#0284c7';
  if (sem === 'VISIBLE_THEORETICAL_INTERSECTION' || sem === 'THEORETICAL_INTERSECTION') return '#9333ea';
  return '#0f172a';
}

function catmullRomSvgPath(pts: Vec2[], closed: boolean): string {
  const n = pts.length;
  if (n < 2) return '';
  const ringCount =
    closed && Math.hypot(pts[0][0] - pts[n - 1][0], pts[0][1] - pts[n - 1][1]) < 1e-3 ? n - 1 : n;
  const parts = [`M ${pts[0][0]} ${-pts[0][1]}`];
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
    const c1x = p1[0] + h1x;
    const c1y = -(p1[1] + h1y);
    const c2x = p2[0] - h2x;
    const c2y = -(p2[1] - h2y);
    parts.push(`C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2[0]} ${-p2[1]}`);
  }
  if (closed) parts.push('Z');
  return parts.join(' ');
}

function renderCurveSvg(
  c: CurveData,
  idx: number,
  sw: number,
  renderProfile: RenderProfile = 'diagnostic',
  viewName = 'FRONT',
  onSelectCurve?: (explainId: string) => void
) {
  const isUncertain = Boolean(c.uncertainty);
  const stroke =
    renderProfile === 'didactic'
      ? didacticStrokeColor(c)
      : renderProfile === 'technical'
        ? c.visibility === 'HIDDEN'
          ? '#334155'
          : '#0f172a'
        : isUncertain
          ? '#d97706'
          : c.visibility === 'VISIBLE'
            ? c.kind === 'CUT'
              ? '#0f172a'
              : '#16202a'
            : '#c94a4a';
  const strokeWidth =
    c.visibility === 'HIDDEN'
      ? sw * 0.72
      : c.kind === 'TANGENT_FILLET'
        ? sw * 0.65
        : c.kind === 'CUT'
          ? sw * 1.8
          : sw * 1.45;
  const dashArray =
    c.visibility === 'HIDDEN'
      ? `${sw * 3.8} ${sw * 2.1}`
      : isUncertain
        ? `${sw * 2.2} ${sw * 1.4}`
        : undefined;
  const lineCap = c.visibility === 'HIDDEN' ? 'butt' : 'round';
  const prim = c.primitive;
  const twoPi = Math.PI * 2;
  const explainId = c.provenance?.curveId ?? `${viewName}_c_${idx}`;
  const clickHandler = onSelectCurve ? () => onSelectCurve(explainId) : undefined;
  const cursorStyle = onSelectCurve ? 'cursor-pointer' : undefined;

  if (prim?.type === 'circle' && prim.radius > 1e-4) {
    return (
      <circle
        key={idx}
        cx={prim.center[0]}
        cy={-prim.center[1]}
        r={prim.radius}
        fill="none"
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeDasharray={dashArray}
        strokeLinecap={lineCap}
        className={cursorStyle}
        onClick={clickHandler}
      />
    );
  }

  if (prim?.type === 'arc' && prim.radius > 1e-4) {
    const sweepMag = prim.ccw
      ? ((prim.endAngle - prim.startAngle) % twoPi + twoPi) % twoPi
      : ((prim.startAngle - prim.endAngle) % twoPi + twoPi) % twoPi;
    if (sweepMag >= twoPi - 0.02 || sweepMag < 1e-4) {
      return (
        <circle
          key={idx}
          cx={prim.center[0]}
          cy={-prim.center[1]}
          r={prim.radius}
          fill="none"
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeDasharray={dashArray}
          strokeLinecap={lineCap}
        />
      );
    }
    const x0 = prim.center[0] + prim.radius * Math.cos(prim.startAngle);
    const y0 = -(prim.center[1] + prim.radius * Math.sin(prim.startAngle));
    const x1 = prim.center[0] + prim.radius * Math.cos(prim.endAngle);
    const y1 = -(prim.center[1] + prim.radius * Math.sin(prim.endAngle));
    const largeArc = sweepMag > Math.PI ? 1 : 0;
    const sweepFlag = prim.ccw ? 0 : 1;
    return (
      <path
        key={idx}
        d={`M ${x0} ${y0} A ${prim.radius} ${prim.radius} 0 ${largeArc} ${sweepFlag} ${x1} ${y1}`}
        fill="none"
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeDasharray={dashArray}
        strokeLinecap={lineCap}
      />
    );
  }

  if (prim?.type === 'ellipse' && prim.rx > 1e-4 && prim.ry > 1e-4) {
    const rotDeg = (-prim.rotation * 180) / Math.PI;
    const sweepMag = prim.ccw
      ? ((prim.endAngle - prim.startAngle) % twoPi + twoPi) % twoPi
      : ((prim.startAngle - prim.endAngle) % twoPi + twoPi) % twoPi;
    if (prim.isFull || sweepMag >= twoPi - 0.02 || sweepMag < 1e-4) {
      return (
        <ellipse
          key={idx}
          cx={prim.center[0]}
          cy={-prim.center[1]}
          rx={prim.rx}
          ry={prim.ry}
          transform={Math.abs(rotDeg) > 0.01 ? `rotate(${rotDeg} ${prim.center[0]} ${-prim.center[1]})` : undefined}
          fill="none"
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeDasharray={dashArray}
          strokeLinecap={lineCap}
        />
      );
    }
    const cR = Math.cos(prim.rotation);
    const sR = Math.sin(prim.rotation);
    const ptAt = (t: number): Vec2 => {
      const lx = prim.rx * Math.cos(t);
      const ly = prim.ry * Math.sin(t);
      return [prim.center[0] + lx * cR - ly * sR, -(prim.center[1] + lx * sR + ly * cR)];
    };
    const [x0, y0] = ptAt(prim.startAngle);
    const [x1, y1] = ptAt(prim.endAngle);
    const largeArc = sweepMag > Math.PI ? 1 : 0;
    const sweepFlag = prim.ccw ? 0 : 1;
    return (
      <path
        key={idx}
        d={`M ${x0} ${y0} A ${prim.rx} ${prim.ry} ${rotDeg} ${largeArc} ${sweepFlag} ${x1} ${y1}`}
        fill="none"
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeDasharray={dashArray}
        strokeLinecap={lineCap}
      />
    );
  }

  if (prim?.type === 'spline' && c.points.length >= 4) {
    return (
      <path
        key={idx}
        d={catmullRomSvgPath(c.points, prim.closed)}
        fill="none"
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeDasharray={dashArray}
        strokeLinecap={lineCap}
      />
    );
  }

  return (
    <polyline
      key={idx}
      points={c.points.map(([x, y]) => `${x},${-y}`).join(' ')}
      fill="none"
      stroke={stroke}
      strokeWidth={strokeWidth}
      strokeDasharray={dashArray}
      strokeLinecap={lineCap}
      strokeLinejoin="round"
      className={cursorStyle}
      onClick={clickHandler}
    />
  );
}

function derivePreviewStatusLabel(view: WireView): { label: string; toneClass: string } {
  const qr = view.quality_report;
  const vs = view.validation_status ?? qr?.validationStatus;
  const isFallback = qr?.mode === 'FALLBACK' || (qr && qr.backend !== 'OCCT' && view.quality === 'exact');
  if (view.quality === 'preview') {
    return { label: 'PREVIEW · MESH', toneClass: 'text-amber-600' };
  }
  if (isFallback) {
    return { label: 'FALLBACK · MESH', toneClass: 'text-amber-700' };
  }
  if (vs === 'FAIL' || vs === 'INCONCLUSIVE') {
    return { label: `ESATTA · OCCT (${vs})`, toneClass: 'text-amber-700' };
  }
  return { label: 'ESATTA · OCCT', toneClass: 'text-emerald-600' };
}

export function FrontPreviewPanel({
  view,
  title,
  compact = false,
  renderProfile = 'diagnostic',
  onSelectCurve,
}: FrontPreviewPanelProps & { compact?: boolean }) {
  if (!view || view.curves.length === 0) {
    return (
      <div className="flex h-36 items-center justify-center rounded-md border border-slate-100 bg-slate-50/70 p-3 text-xs text-slate-400">
        {view?.section ? 'Generazione sezione 2D...' : 'Analisi anteprima FRONT...'}
      </div>
    );
  }

  const statusInfo = derivePreviewStatusLabel(view);
  const pts = [
    ...view.curves.flatMap((c) => c.points),
    ...view.drafting.flatMap((d) => d.points),
  ];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  const pad = Math.max(maxX - minX, maxY - minY) * 0.14 || 10;
  const vx = minX - pad;
  const vy = -maxY - pad;
  const vw = maxX - minX + pad * 2 || 20;
  const vh = maxY - minY + pad * 2 || 20;
  const sw = Math.max(vw, vh) * 0.008;

  return (
    <div className={compact ? '' : 'rounded-lg border border-slate-200 bg-white p-2.5 shadow-xs'}>
      {!compact && (
        <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold tracking-wide text-slate-600 uppercase">
          <span>{title ?? (view.quality === 'preview' ? 'Anteprima FRONT' : 'Proiezione FRONT Esatta')}</span>
          <span className={statusInfo.toneClass}>{statusInfo.label}</span>
        </div>
      )}
      {view.section_topology && !view.section_topology.valid && (
        <div className="mb-1.5 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-medium text-amber-800">
          Topologia sezione: {(view.section_topology.errorCodes ?? []).join(', ') || 'LOOP_WARNING'}
        </div>
      )}
      <svg
        viewBox={`${vx} ${vy} ${vw} ${vh}`}
        shapeRendering="geometricPrecision"
        className="h-36 w-full rounded-md border border-slate-200/80 bg-white"
      >
        {(view.hatching ?? []).map((h, idx) => (
          <polyline
            key={`h-${idx}`}
            points={h.points.map(([x, y]) => `${x},${-y}`).join(' ')}
            fill="none"
            stroke={renderProfile === 'didactic' ? '#7c3aed' : '#b83227'}
            strokeWidth={sw * 0.45}
            strokeLinecap="round"
          />
        ))}
        {view.curves.map((c, idx) => renderCurveSvg(c, idx, sw, renderProfile, view.name, onSelectCurve))}
        {view.drafting.map((d, idx) => {
          const prim = d.primitive;
          const color = '#1d6f8a';
          const dSw = sw * 0.68;
          if (prim?.type === 'circle' && prim.radius > 1e-4) {
            const circ = 2 * Math.PI * prim.radius;
            const k = Math.max(4, Math.round(circ / (sw * 13)));
            const per = circ / k;
            return (
              <circle
                key={`d-${idx}`}
                cx={prim.center[0]}
                cy={-prim.center[1]}
                r={prim.radius}
                fill="none"
                stroke={color}
                strokeWidth={dSw}
                strokeLinecap="butt"
                strokeDasharray={`${per * 0.62} ${per * 0.14} ${per * 0.1} ${per * 0.14}`}
              />
            );
          }
          if (prim?.type === 'ellipse' && prim.rx > 1e-4 && prim.ry > 1e-4 && prim.isFull) {
            const rotDeg = (-prim.rotation * 180) / Math.PI;
            const h = Math.pow((prim.rx - prim.ry) / Math.max(1e-6, prim.rx + prim.ry), 2);
            const perim = Math.PI * (prim.rx + prim.ry) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
            const k = Math.max(4, Math.round(perim / (sw * 13)));
            const per = perim / k;
            return (
              <ellipse
                key={`d-${idx}`}
                cx={prim.center[0]}
                cy={-prim.center[1]}
                rx={prim.rx}
                ry={prim.ry}
                transform={Math.abs(rotDeg) > 0.01 ? `rotate(${rotDeg} ${prim.center[0]} ${-prim.center[1]})` : undefined}
                fill="none"
                stroke={color}
                strokeWidth={dSw}
                strokeLinecap="butt"
                strokeDasharray={`${per * 0.62} ${per * 0.14} ${per * 0.1} ${per * 0.14}`}
              />
            );
          }
          let len = 0;
          for (let i = 1; i < d.points.length; i++) {
            len += Math.hypot(d.points[i][0] - d.points[i - 1][0], d.points[i][1] - d.points[i - 1][1]);
          }
          let dashAttr: string | undefined;
          if (d.kind === 'CENTERMARK' && len < sw * 14) {
            dashAttr = undefined;
          } else if (len >= sw * 3.5) {
            const target = sw * 13;
            const k = Math.max(2, 2 * Math.round((len - sw * 8) / (2 * target)));
            const gap = Math.min(sw * 2.0, Math.max(sw * 0.8, len * 0.055));
            const dot = Math.min(sw * 1.2, Math.max(sw * 0.5, len * 0.035));
            const longD = Math.max(sw * 1.5, (len - k * (dot + 2 * gap)) / (k + 1));
            dashAttr = `${longD} ${gap} ${dot} ${gap}`;
          }
          return (
            <polyline
              key={`d-${idx}`}
              points={d.points.map(([x, y]) => `${x},${-y}`).join(' ')}
              fill="none"
              stroke={color}
              strokeWidth={dSw}
              strokeLinecap="butt"
              strokeDasharray={dashAttr}
            />
          );
        })}
      </svg>
    </div>
  );
}
