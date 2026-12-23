import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';

interface SheetPreviewProps {
  svg: string;
  zoom: number;
  explainMode?: boolean;
  selectedExplainId?: string | null;
  onSelectCurve?: (explainId: string) => void;
}

function findNearestExplainId(root: HTMLElement, clientX: number, clientY: number): string | null {
  const candidates = root.querySelectorAll<SVGGeometryElement>('[data-explain-id]');
  let bestId: string | null = null;
  let bestDist = 14; // px screen tolerance

  candidates.forEach((el) => {
    const rect = el.getBoundingClientRect();
    if (
      clientX < rect.left - 14 ||
      clientX > rect.right + 14 ||
      clientY < rect.top - 14 ||
      clientY > rect.bottom + 14
    ) {
      return;
    }

    const id = el.getAttribute('data-explain-id');
    if (!id) return;

    if (typeof el.getTotalLength === 'function' && typeof el.getScreenCTM === 'function') {
      const ctm = el.getScreenCTM();
      const total = el.getTotalLength();
      if (ctm && Number.isFinite(total) && total > 0) {
        const samples = Math.min(16, Math.max(4, Math.ceil(total / 6)));
        for (let i = 0; i <= samples; i++) {
          const pt = el.getPointAtLength((total * i) / samples);
          const sx = ctm.a * pt.x + ctm.c * pt.y + ctm.e;
          const sy = ctm.b * pt.x + ctm.d * pt.y + ctm.f;
          const d = Math.hypot(sx - clientX, sy - clientY);
          if (d < bestDist) {
            bestDist = d;
            bestId = id;
          }
        }
        return;
      }
    }

    const cx = Math.min(Math.max(clientX, rect.left), rect.right);
    const cy = Math.min(Math.max(clientY, rect.top), rect.bottom);
    const d = Math.hypot(cx - clientX, cy - clientY);
    if (d < bestDist) {
      bestDist = d;
      bestId = id;
    }
  });

  return bestId;
}

export function SheetPreview({
  svg,
  zoom,
  explainMode = false,
  selectedExplainId = null,
  onSelectCurve,
}: SheetPreviewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sheetHostRef = useRef<HTMLDivElement | null>(null);
  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({ w: 960, h: 680 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      setBoxSize({
        w: Math.max(320, el.clientWidth - 48),
        h: Math.max(240, el.clientHeight - 48),
      });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const parsed = useMemo(() => {
    if (!svg) return null;
    const vbMatch = svg.match(/viewBox="0\s+0\s+([0-9.]+)\s+([0-9.]+)"/);
    const vbW = vbMatch ? Number(vbMatch[1]) : 420;
    const vbH = vbMatch ? Number(vbMatch[2]) : 297;
    const inlineSvg = svg.replace(
      /<svg\b([^>]*)>/,
      (_m, attrs: string) =>
        `<svg${attrs
          .replace(/\swidth="[^"]*"/g, '')
          .replace(/\sheight="[^"]*"/g, '')} style="width:100%;height:100%;display:block;">`
    );
    return { vbW, vbH, inlineSvg };
  }, [svg]);

  // Highlight selected curve or dimension label in-place without re-parsing SVG string
  useEffect(() => {
    const host = sheetHostRef.current;
    if (!host) return;
    const prev = host.querySelectorAll('[data-selected-explain="true"]');
    prev.forEach((el) => {
      el.removeAttribute('data-selected-explain');
      const prevStroke = el.getAttribute('data-orig-stroke');
      const prevWidth = el.getAttribute('data-orig-sw');
      const prevFill = el.getAttribute('data-orig-fill');
      const prevFw = el.getAttribute('data-orig-fw');
      if (prevStroke !== null) el.setAttribute('stroke', prevStroke);
      if (prevWidth !== null) el.setAttribute('stroke-width', prevWidth);
      if (prevFill !== null) el.setAttribute('fill', prevFill);
      if (prevFw !== null) {
        if (prevFw === '') el.removeAttribute('font-weight');
        else el.setAttribute('font-weight', prevFw);
      }
    });

    if (explainMode && selectedExplainId) {
      const target = host.querySelectorAll(`[data-explain-id="${CSS.escape(selectedExplainId)}"]`);
      target.forEach((el) => {
        el.setAttribute('data-selected-explain', 'true');
        if (el.tagName.toLowerCase() === 'text') {
          if (!el.hasAttribute('data-orig-fill')) {
            el.setAttribute('data-orig-fill', el.getAttribute('fill') ?? '#334155');
          }
          if (!el.hasAttribute('data-orig-fw')) {
            el.setAttribute('data-orig-fw', el.getAttribute('font-weight') ?? '');
          }
          el.setAttribute('fill', '#0284c7');
          el.setAttribute('font-weight', '700');
        } else {
          if (!el.hasAttribute('data-orig-stroke')) {
            el.setAttribute('data-orig-stroke', el.getAttribute('stroke') ?? '#0f172a');
          }
          if (!el.hasAttribute('data-orig-sw')) {
            el.setAttribute('data-orig-sw', el.getAttribute('stroke-width') ?? '0.35');
          }
          const origSw = parseFloat(el.getAttribute('data-orig-sw') ?? '0.35') || 0.35;
          el.setAttribute('stroke', '#0ea5e9');
          el.setAttribute('stroke-width', String(Math.max(origSw * 2.2, 0.75)));
        }
      });
    }
  }, [explainMode, selectedExplainId, parsed]);

  const handleSheetClick = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      if (!explainMode || !onSelectCurve) return;
      const direct = (e.target as Element | null)?.closest?.('[data-explain-id]');
      const directId = direct?.getAttribute('data-explain-id');
      if (directId) {
        onSelectCurve(directId);
        return;
      }
      if (sheetHostRef.current) {
        const nearestId = findNearestExplainId(sheetHostRef.current, e.clientX, e.clientY);
        if (nearestId) {
          onSelectCurve(nearestId);
        }
      }
    },
    [explainMode, onSelectCurve]
  );

  if (!svg || !parsed) {
    return (
      <div className="flex h-full w-full items-center justify-center text-sm text-slate-500">
        Genera le proiezioni esatte per visualizzare la tavola tecnica.
      </div>
    );
  }

  const aspect = parsed.vbW / parsed.vbH;
  let baseW = boxSize.w;
  let baseH = baseW / aspect;
  if (baseH > boxSize.h) {
    baseH = boxSize.h;
    baseW = baseH * aspect;
  }

  const scaledW = Math.round(baseW * zoom);
  const scaledH = Math.round(baseH * zoom);

  return (
    <div ref={containerRef} className="flex h-full w-full overflow-auto p-6">
      <div
        ref={sheetHostRef}
        id="drawing-sheet-image"
        role="img"
        aria-label="Tavola tecnica OrthoLearn"
        onClick={handleSheetClick}
        className={`m-auto shrink-0 rounded-sm bg-white shadow-[0_12px_40px_rgba(15,23,42,0.12)] ring-1 select-none ${
          explainMode ? 'cursor-crosshair ring-sky-400' : 'ring-slate-200'
        }`}
        style={{ width: `${scaledW}px`, height: `${scaledH}px` }}
        dangerouslySetInnerHTML={{ __html: parsed.inlineSvg }}
      />
    </div>
  );
}
