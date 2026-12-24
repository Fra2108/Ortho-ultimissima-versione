import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  FlipVertical2,
  Maximize2,
  RotateCcw,
  Undo2,
  X,
} from 'lucide-react';
import type { SectionPanelTab, Vec2, ViewKind, WireView } from '../../types';
import {
  buildViewSnapIndex,
  querySnapCandidates,
  screenToView,
  snapLabelIt,
  snapSymbolForKind,
  viewToScreen,
  type SnapCandidate,
  type SnapFilterState,
  type SnapPrimitiveInput,
  type SnapViewTransform,
} from '../../../../shared/snapEngine';

export interface Picked2DPoint {
  id: string;
  viewPt: Vec2;
  labelIt: string;
  symbol: ReturnType<typeof snapSymbolForKind>;
  kind: SnapCandidate['kind'];
  isM2P?: boolean;
}

interface Section2DPickerOverlayProps {
  open: boolean;
  tab: SectionPanelTab;
  parentViewId: ViewKind;
  parentViews: WireView[];
  onChangeParentViewId: (v: ViewKind) => void;
  snapEnabled: boolean;
  snapFilters: SnapFilterState;
  singlePts: { a: Picked2DPoint | null; b: Picked2DPoint | null };
  onChangeSinglePts: (next: { a: Picked2DPoint | null; b: Picked2DPoint | null }) => void;
  singleFlipped: boolean;
  onToggleSingleFlipped: () => void;
  singleOffsetMm: number;
  concurrentPts: { c: Picked2DPoint | null; p1: Picked2DPoint | null; p2: Picked2DPoint | null };
  onChangeConcurrentPts: (next: { c: Picked2DPoint | null; p1: Picked2DPoint | null; p2: Picked2DPoint | null }) => void;
  removedSector: 'MINOR' | 'MAJOR';
  fixedId: 'FIRST' | 'SECOND';
  unfoldingAngleDeg: number | null;
  onConvertOppositeToSingle?: (a: Picked2DPoint, b: Picked2DPoint) => void;
  onClose: () => void;
}

function SnapGlyph({ symbol, x, y, color = '#0284c7', size = 6 }: {
  symbol: ReturnType<typeof snapSymbolForKind>;
  x: number;
  y: number;
  color?: string;
  size?: number;
}) {
  const s = size;
  switch (symbol) {
    case 'square':
      return <rect x={x - s} y={y - s} width={s * 2} height={s * 2} fill="none" stroke={color} strokeWidth={1.8} />;
    case 'triangle':
      return <polygon points={`${x},${y - s - 1} ${x + s + 1},${y + s} ${x - s - 1},${y + s}`} fill="none" stroke={color} strokeWidth={1.8} />;
    case 'circle':
      return <circle cx={x} cy={y} r={s} fill="none" stroke={color} strokeWidth={1.8} />;
    case 'diamond':
      return <polygon points={`${x},${y - s - 1} ${x + s + 1},${y} ${x},${y + s + 1} ${x - s - 1},${y}`} fill="none" stroke={color} strokeWidth={1.8} />;
    case 'cross':
      return (
        <g stroke={color} strokeWidth={1.8}>
          <line x1={x - s} y1={y - s} x2={x + s} y2={y + s} />
          <line x1={x + s} y1={y - s} x2={x - s} y2={y + s} />
        </g>
      );
    case 'axis':
      return (
        <g stroke={color} strokeWidth={1.6}>
          <line x1={x - s - 2} y1={y} x2={x + s + 2} y2={y} strokeDasharray="3 2" />
          <circle cx={x} cy={y} r={2.2} fill={color} />
        </g>
      );
    case 'plus':
      return (
        <g stroke={color} strokeWidth={1.6}>
          <line x1={x - s} y1={y} x2={x + s} y2={y} />
          <line x1={x} y1={y - s} x2={x} y2={y + s} />
        </g>
      );
    default:
      return <circle cx={x} cy={y} r={s * 0.7} fill={color} fillOpacity={0.25} stroke={color} strokeWidth={1.6} />;
  }
}

export function Section2DPickerOverlay(props: Section2DPickerOverlayProps) {
  const {
    open,
    tab,
    parentViewId,
    parentViews,
    onChangeParentViewId,
    snapEnabled,
    snapFilters,
    singlePts,
    onChangeSinglePts,
    singleFlipped,
    onToggleSingleFlipped,
    singleOffsetMm,
    concurrentPts,
    onChangeConcurrentPts,
    removedSector,
    fixedId,
    unfoldingAngleDeg,
    onConvertOppositeToSingle,
    onClose,
  } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 680, h: 460 });
  const [vp, setVp] = useState<SnapViewTransform>({ scalePxPerMm: 2, originPxX: 340, originPxY: 230, rotationRad: 0 });
  const [candidates, setCandidates] = useState<SnapCandidate[]>([]);
  const [cycleIdx, setCycleIdx] = useState(0);
  const [prevCandidateId, setPrevCandidateId] = useState<string | null>(null);
  const [cursorScreen, setCursorScreen] = useState<Vec2 | null>(null);
  const [m2pActive, setM2pActive] = useState(false);
  const [m2pFirst, setM2pFirst] = useState<Vec2 | null>(null);

  const panStateRef = useRef<{ active: boolean; startX: number; startY: number; origPanX: number; origPanY: number; moved: boolean }>({
    active: false,
    startX: 0,
    startY: 0,
    origPanX: 0,
    origPanY: 0,
    moved: false,
  });

  const activeView = useMemo(
    () => parentViews.find((v) => v.name === parentViewId) ?? parentViews[0] ?? null,
    [parentViews, parentViewId]
  );

  // Measure usable viewport area (excluding right-hand panel padding)
  useEffect(() => {
    if (!open || !containerRef.current) return;
    const el = containerRef.current;
    const update = () => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const padL = parseFloat(cs.paddingLeft) || 0;
      const padR = parseFloat(cs.paddingRight) || 0;
      const usableW = r.width - padL - padR;
      const usableH = Math.max(200, r.height - 48);
      if (usableW > 20 && usableH > 20) {
        setSize({ w: usableW, h: usableH });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open]);

  // Compute view bounds and fit helper
  const viewBounds = useMemo(() => {
    if (!activeView) return { minX: -100, maxX: 100, minY: -100, maxY: 100 };
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const c of activeView.curves) {
      for (const [x, y] of c.points) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    if (!Number.isFinite(minX)) return { minX: -100, maxX: 100, minY: -100, maxY: 100 };
    return { minX, maxX, minY, maxY };
  }, [activeView]);

  const fitView = useCallback(() => {
    const bw = Math.max(10, viewBounds.maxX - viewBounds.minX);
    const bh = Math.max(10, viewBounds.maxY - viewBounds.minY);
    const pad = 0.72;
    const scale = Math.min((size.w * pad) / bw, (size.h * pad) / bh);
    const cx = (viewBounds.minX + viewBounds.maxX) * 0.5;
    const cy = (viewBounds.minY + viewBounds.maxY) * 0.5;
    setVp({
      scalePxPerMm: scale,
      originPxX: size.w * 0.5 - cx * scale,
      originPxY: size.h * 0.5 + cy * scale,
      rotationRad: 0,
    });
  }, [size.w, size.h, viewBounds]);

  useEffect(() => {
    if (open && activeView) {
      fitView();
    }
  }, [open, activeView?.name, size.w, size.h]); // eslint-disable-line react-hooks/exhaustive-deps

  // Build snap index once per view
  const snapIndex = useMemo(() => {
    if (!activeView) return null;
    const items: SnapPrimitiveInput[] = [
      ...activeView.curves.map((c, idx): SnapPrimitiveInput => ({
        id: `c_${idx}`,
        kind: c.kind,
        visibility: c.visibility === 'HIDDEN' ? 'HIDDEN' : 'VISIBLE',
        points: c.points,
      })),
      ...(activeView.drafting ?? [])
        .filter((d) => d.kind === 'CENTERLINE' || d.kind === 'SYMMETRY_AXIS')
        .map((d, idx): SnapPrimitiveInput => ({
          id: `ax_${idx}`,
          visibility: 'VISIBLE',
          isDraftingAxis: true,
          points: d.points,
        })),
    ];
    return buildViewSnapIndex(activeView.name, items);
  }, [activeView]);

  const activeCandidate = candidates.length > 0 ? candidates[cycleIdx % candidates.length] : null;

  // Next slot label for prompt
  const nextPrompt = useMemo(() => {
    if (m2pActive) return m2pFirst ? 'M2P: scegli il 2° punto' : 'M2P: scegli il 1° punto';
    if (tab === 'single') {
      if (!singlePts.a) return 'Scegli il punto A sulla vista 2D';
      if (!singlePts.b) return 'Scegli il punto B sulla vista 2D';
      return 'Piano singolo definito · clicca per ridefinire A';
    }
    if (!concurrentPts.c) return 'Scegli il centro comune C';
    if (!concurrentPts.p1) return 'Scegli il punto radiale P1 (semipiano azzurro)';
    if (!concurrentPts.p2) return 'Scegli il punto radiale P2 (semipiano arancio)';
    return 'Piani concorrenti definiti · clicca per ridefinire C';
  }, [m2pActive, m2pFirst, tab, singlePts, concurrentPts]);

  // Undo last point
  const handleUndoPoint = useCallback(() => {
    if (m2pActive) {
      if (m2pFirst) setM2pFirst(null);
      else setM2pActive(false);
      return;
    }
    if (tab === 'single') {
      if (singlePts.b) onChangeSinglePts({ ...singlePts, b: null });
      else if (singlePts.a) onChangeSinglePts({ a: null, b: null });
    } else {
      if (concurrentPts.p2) onChangeConcurrentPts({ ...concurrentPts, p2: null });
      else if (concurrentPts.p1) onChangeConcurrentPts({ ...concurrentPts, p1: null });
      else if (concurrentPts.c) onChangeConcurrentPts({ c: null, p1: null, p2: null });
    }
  }, [m2pActive, m2pFirst, tab, singlePts, concurrentPts, onChangeSinglePts, onChangeConcurrentPts]);

  // Keyboard shortcuts: Tab cycle, Escape cancel, Backspace undo
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if (e.key === 'Tab' && candidates.length > 1 && !isTyping) {
        e.preventDefault();
        setCycleIdx((i) => (e.shiftKey ? (i - 1 + candidates.length) % candidates.length : (i + 1) % candidates.length));
      } else if (e.key === 'Escape') {
        if (m2pActive) {
          setM2pActive(false);
          setM2pFirst(null);
        } else {
          onClose();
        }
      } else if (e.key === 'Backspace' && !isTyping) {
        e.preventDefault();
        handleUndoPoint();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, candidates.length, m2pActive, handleUndoPoint, onClose]);

  const commitPoint = useCallback(
    (viewPt: Vec2, candidate: SnapCandidate | null, isM2P = false) => {
      const kind: SnapCandidate['kind'] = isM2P ? 'M2P' : candidate?.kind ?? 'FREE';
      const picked: Picked2DPoint = {
        id: `pt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        viewPt,
        labelIt: isM2P ? 'Punto medio tra due punti (M2P)' : candidate ? snapLabelIt(candidate.kind) : 'Punto libero',
        symbol: isM2P ? 'triangle' : snapSymbolForKind(kind),
        kind,
        isM2P,
      };
      if (tab === 'single') {
        if (!singlePts.a || (singlePts.a && singlePts.b)) {
          onChangeSinglePts({ a: picked, b: null });
        } else {
          onChangeSinglePts({ ...singlePts, b: picked });
        }
      } else {
        if (!concurrentPts.c || (concurrentPts.c && concurrentPts.p1 && concurrentPts.p2)) {
          onChangeConcurrentPts({ c: picked, p1: null, p2: null });
        } else if (!concurrentPts.p1) {
          onChangeConcurrentPts({ ...concurrentPts, p1: picked });
        } else {
          onChangeConcurrentPts({ ...concurrentPts, p2: picked });
        }
      }
    },
    [tab, singlePts, concurrentPts, onChangeSinglePts, onChangeConcurrentPts]
  );

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    setCursorScreen([sx, sy]);

    if (panStateRef.current.active) {
      const dx = sx - panStateRef.current.startX;
      const dy = sy - panStateRef.current.startY;
      if (Math.hypot(dx, dy) > 4) panStateRef.current.moved = true;
      if (panStateRef.current.moved) {
        setVp((prev) => ({
          ...prev,
          originPxX: panStateRef.current.origPanX + dx,
          originPxY: panStateRef.current.origPanY + dy,
        }));
      }
      return;
    }

    if (snapEnabled && snapIndex) {
      const q = querySnapCandidates({
        index: snapIndex,
        cursorScreen: [sx, sy],
        transform: vp,
        filters: { ...snapFilters, enabled: snapEnabled },
        isTouch: e.pointerType === 'touch',
        previousActiveId: prevCandidateId,
        cycleIndex: cycleIdx,
      });
      setCandidates(q.candidates);
      setCycleIdx(q.activeIndex);
      setPrevCandidateId(q.active?.id ?? null);
    } else {
      setCandidates([]);
      setPrevCandidateId(null);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    panStateRef.current = {
      active: true,
      startX: sx,
      startY: sy,
      origPanX: vp.originPxX,
      origPanY: vp.originPxY,
      moved: false,
    };
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const wasMoved = panStateRef.current.moved;
    panStateRef.current.active = false;
    panStateRef.current.moved = false;
    if (wasMoved || e.button !== 0) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const ptView = activeCandidate ? activeCandidate.xy : screenToView([sx, sy], vp);

    if (m2pActive) {
      if (!m2pFirst) {
        setM2pFirst(ptView);
      } else {
        const mid: Vec2 = [(m2pFirst[0] + ptView[0]) * 0.5, (m2pFirst[1] + ptView[1]) * 0.5];
        setM2pFirst(null);
        setM2pActive(false);
        commitPoint(mid, null, true);
      }
      return;
    }
    commitPoint(ptView, activeCandidate, false);
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const viewBefore = screenToView([sx, sy], vp);
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const newScale = Math.max(0.25, Math.min(40, vp.scalePxPerMm * factor));
    const originPxX = sx - viewBefore[0] * newScale;
    const originPxY = sy + viewBefore[1] * newScale;
    setVp((prev) => ({ ...prev, scalePxPerMm: newScale, originPxX, originPxY }));
  };

  // Compute concurrent 2D geometry diagnostics for live SVG preview
  const concGeom = useMemo(() => {
    const { c, p1, p2 } = concurrentPts;
    if (!c || !p1) return null;
    const dx1 = p1.viewPt[0] - c.viewPt[0];
    const dy1 = p1.viewPt[1] - c.viewPt[1];
    const l1 = Math.hypot(dx1, dy1);
    if (l1 < 1e-4) return { invalid: 'P1 coincide con C.' as const };
    const u1: Vec2 = [dx1 / l1, dy1 / l1];
    if (!p2) return { c: c.viewPt, u1, p1: p1.viewPt, p2: null };
    const dx2 = p2.viewPt[0] - c.viewPt[0];
    const dy2 = p2.viewPt[1] - c.viewPt[1];
    const l2 = Math.hypot(dx2, dy2);
    if (l2 < 1e-4) return { invalid: 'P2 coincide con C.' as const };
    const u2: Vec2 = [dx2 / l2, dy2 / l2];
    const cross = u1[0] * u2[1] - u1[1] * u2[0];
    const dot = u1[0] * u2[0] + u1[1] * u2[1];
    let ang = Math.atan2(cross, dot);
    if (ang < 0) ang += Math.PI * 2;
    const ccwDeg = (ang * 180) / Math.PI;
    const minorDeg = Math.min(ccwDeg, 360 - ccwDeg);
    const coincidentRays = Math.abs(cross) < 0.008 && dot > 0;
    const oppositeRays = Math.abs(cross) < 0.008 && dot < 0;
    return {
      c: c.viewPt,
      u1,
      u2,
      p1: p1.viewPt,
      p2: p2.viewPt,
      ccwDeg,
      minorDeg,
      coincidentRays,
      oppositeRays,
    };
  }, [concurrentPts]);

  if (!open) return null;

  const spanReach = Math.max(viewBounds.maxX - viewBounds.minX, viewBounds.maxY - viewBounds.minY, 80) * 0.85;

  return (
    <div
      ref={containerRef}
      data-testid="section-2d-picker"
      className="pointer-events-auto absolute inset-0 z-20 flex flex-col overflow-hidden bg-[#f8fafc]/96 backdrop-blur-xs lg:pr-[348px]"
    >
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-3 py-2 text-xs shadow-xs">
        <div className="flex items-center gap-2">
          <span className="font-bold text-slate-900">Costruzione su Vista 2D</span>
          <select
            aria-label="Vista madre"
            value={parentViewId}
            onChange={(e) => onChangeParentViewId(e.target.value as ViewKind)}
            className="h-7 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-800"
          >
            {parentViews.map((v) => (
              <option key={v.name} value={v.name}>
                Vista {v.name}
              </option>
            ))}
          </select>
          <span className="rounded-lg bg-sky-50 px-2 py-1 text-[11px] font-medium text-sky-900">
            {nextPrompt}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setM2pActive((v) => !v);
              setM2pFirst(null);
            }}
            data-testid="picker-m2p-btn"
            className={`flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors ${
              m2pActive
                ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Crosshair className="h-3.5 w-3.5" />
            <span>M2P</span>
          </button>

          {tab === 'single' && singlePts.a && singlePts.b && (
            <button
              type="button"
              onClick={onToggleSingleFlipped}
              className="flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              <FlipVertical2 className="h-3.5 w-3.5" />
              <span>Inverti verso</span>
            </button>
          )}

          {candidates.length > 1 && (
            <button
              type="button"
              onClick={() => setCycleIdx((i) => (i + 1) % candidates.length)}
              className="h-7 rounded-lg border border-sky-200 bg-sky-50 px-2 text-[10.5px] font-semibold text-sky-800"
            >
              Snap {(cycleIdx % candidates.length) + 1}/{candidates.length} (Tab)
            </button>
          )}

          <button
            type="button"
            onClick={handleUndoPoint}
            title="Annulla ultimo punto (Backspace)"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={fitView}
            title="Adatta vista"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              if (tab === 'single') onChangeSinglePts({ a: null, b: null });
              else onChangeConcurrentPts({ c: null, p1: null, p2: null });
              setM2pActive(false);
              setM2pFirst(null);
            }}
            title="Azzera punti"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Torna al Modello 3D"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Interactive SVG Canvas */}
      <div className="relative flex-1 overflow-hidden">
        <svg
          width="100%"
          height="100%"
          className="h-full w-full cursor-crosshair select-none touch-none"
          onPointerMove={handlePointerMove}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onWheel={handleWheel}
        >
          {/* Drafting subtle grid background */}
          <defs>
            <pattern id="sec2d-grid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#e2e8f0" strokeWidth="0.6" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#sec2d-grid)" />

          {/* Parent View Geometry */}
          {activeView?.curves.map((c, idx) => {
            if (c.points.length < 2) return null;
            const d = c.points
              .map((p, i) => {
                const sp = viewToScreen(p, vp);
                return `${i === 0 ? 'M' : 'L'}${sp[0].toFixed(2)},${sp[1].toFixed(2)}`;
              })
              .join(' ');
            const isHidden = c.visibility === 'HIDDEN';
            return (
              <path
                key={`vc_${idx}`}
                d={d}
                fill="none"
                stroke={isHidden ? '#94a3b8' : '#0f172a'}
                strokeWidth={isHidden ? 1 : 1.5}
                strokeDasharray={isHidden ? '4 3' : undefined}
              />
            );
          })}

          {/* Drafting Centerlines */}
          {activeView?.drafting?.map((ent, idx) => {
            if (ent.points.length < 2) return null;
            const d = ent.points
              .map((p, i) => {
                const sp = viewToScreen(p, vp);
                return `${i === 0 ? 'M' : 'L'}${sp[0].toFixed(2)},${sp[1].toFixed(2)}`;
              })
              .join(' ');
            return (
              <path
                key={`vd_${idx}`}
                d={d}
                fill="none"
                stroke="#64748b"
                strokeWidth={0.9}
                strokeDasharray="8 3 2 3"
              />
            );
          })}

          {/* Single Plane Live Trace (unlimited through A and B) */}
          {tab === 'single' && singlePts.a && singlePts.b && (() => {
            const A = singlePts.a.viewPt;
            const B = singlePts.b.viewPt;
            const dx = B[0] - A[0];
            const dy = B[1] - A[1];
            const len = Math.hypot(dx, dy);
            if (len < 1e-4) return null;
            const ux = dx / len;
            const uy = dy / len;
            const sign = singleFlipped ? -1 : 1;
            const nx = -uy * sign;
            const ny = ux * sign;
            const offX = nx * singleOffsetMm;
            const offY = ny * singleOffsetMm;
            const p0: Vec2 = [A[0] - ux * spanReach + offX, A[1] - uy * spanReach + offY];
            const p1: Vec2 = [B[0] + ux * spanReach + offX, B[1] + uy * spanReach + offY];
            const s0 = viewToScreen(p0, vp);
            const s1 = viewToScreen(p1, vp);
            const a0 = viewToScreen([p0[0] + nx * 16, p0[1] + ny * 16], vp);
            const a1 = viewToScreen([p1[0] + nx * 16, p1[1] + ny * 16], vp);
            return (
              <g>
                <line x1={s0[0]} y1={s0[1]} x2={s1[0]} y2={s1[1]} stroke="#0284c7" strokeWidth={2.2} strokeDasharray="10 4 2 4" />
                <line x1={a0[0]} y1={a0[1]} x2={s0[0]} y2={s0[1]} stroke="#0284c7" strokeWidth={2} />
                <line x1={a1[0]} y1={a1[1]} x2={s1[0]} y2={s1[1]} stroke="#0284c7" strokeWidth={2} />
                <text x={s0[0] + 6} y={s0[1] - 6} fontSize={12} fontWeight={700} fill="#0369a1">A</text>
                <text x={s1[0] - 12} y={s1[1] - 6} fontSize={12} fontWeight={700} fill="#0369a1">A</text>
              </g>
            );
          })()}

          {/* Concurrent Planes Live Trace */}
          {tab === 'concurrent' && concGeom && !('invalid' in concGeom) && (() => {
            const sC = viewToScreen(concGeom.c, vp);
            const tip1 = viewToScreen([concGeom.c[0] + concGeom.u1[0] * spanReach, concGeom.c[1] + concGeom.u1[1] * spanReach], vp);
            const tip2 = concGeom.u2
              ? viewToScreen([concGeom.c[0] + concGeom.u2[0] * spanReach, concGeom.c[1] + concGeom.u2[1] * spanReach], vp)
              : null;
            return (
              <g>
                <line x1={sC[0]} y1={sC[1]} x2={tip1[0]} y2={tip1[1]} stroke="#0284c7" strokeWidth={2.4} />
                {tip2 && <line x1={sC[0]} y1={sC[1]} x2={tip2[0]} y2={tip2[1]} stroke="#ea580c" strokeWidth={2.4} />}
                {concGeom.u2 && (
                  <text
                    x={sC[0] + 16}
                    y={sC[1] - 16}
                    fontSize={12}
                    fontWeight={700}
                    fill="#0f172a"
                  >
                    {(removedSector === 'MINOR' ? concGeom.minorDeg : 360 - (concGeom.minorDeg ?? 0))?.toFixed(1)}°
                    {unfoldingAngleDeg !== null ? ` · Fisso ${fixedId === 'FIRST' ? '1' : '2'} (${unfoldingAngleDeg >= 0 ? '+' : ''}${unfoldingAngleDeg.toFixed(1)}°)` : ''}
                  </text>
                )}
              </g>
            );
          })()}

          {/* Picked Markers */}
          {tab === 'single' && singlePts.a && (() => {
            const sp = viewToScreen(singlePts.a.viewPt, vp);
            return (
              <g>
                <SnapGlyph symbol={singlePts.a.symbol} x={sp[0]} y={sp[1]} color="#0284c7" size={7} />
                <text x={sp[0] + 9} y={sp[1] - 7} fontSize={11} fontWeight={700} fill="#0284c7">A</text>
              </g>
            );
          })()}
          {tab === 'single' && singlePts.b && (() => {
            const sp = viewToScreen(singlePts.b.viewPt, vp);
            return (
              <g>
                <SnapGlyph symbol={singlePts.b.symbol} x={sp[0]} y={sp[1]} color="#059669" size={7} />
                <text x={sp[0] + 9} y={sp[1] - 7} fontSize={11} fontWeight={700} fill="#059669">B</text>
              </g>
            );
          })()}

          {tab === 'concurrent' && concurrentPts.c && (() => {
            const sp = viewToScreen(concurrentPts.c.viewPt, vp);
            return (
              <g>
                <SnapGlyph symbol={concurrentPts.c.symbol} x={sp[0]} y={sp[1]} color="#059669" size={7} />
                <text x={sp[0] + 9} y={sp[1] + 13} fontSize={11} fontWeight={700} fill="#059669">C</text>
              </g>
            );
          })()}
          {tab === 'concurrent' && concurrentPts.p1 && (() => {
            const sp = viewToScreen(concurrentPts.p1.viewPt, vp);
            return (
              <g>
                <SnapGlyph symbol={concurrentPts.p1.symbol} x={sp[0]} y={sp[1]} color="#0284c7" size={7} />
                <text x={sp[0] + 9} y={sp[1] - 7} fontSize={11} fontWeight={700} fill="#0284c7">P1</text>
              </g>
            );
          })()}
          {tab === 'concurrent' && concurrentPts.p2 && (() => {
            const sp = viewToScreen(concurrentPts.p2.viewPt, vp);
            return (
              <g>
                <SnapGlyph symbol={concurrentPts.p2.symbol} x={sp[0]} y={sp[1]} color="#ea580c" size={7} />
                <text x={sp[0] + 9} y={sp[1] - 7} fontSize={11} fontWeight={700} fill="#ea580c">P2</text>
              </g>
            );
          })()}

          {/* M2P first anchor */}
          {m2pFirst && (() => {
            const sp = viewToScreen(m2pFirst, vp);
            return <circle cx={sp[0]} cy={sp[1]} r={5} fill="#059669" fillOpacity={0.35} stroke="#059669" strokeWidth={1.8} />;
          })()}

          {/* Active Snap Indicator */}
          {snapEnabled && activeCandidate && (() => {
            const sp = viewToScreen(activeCandidate.xy, vp);
            return (
              <g>
                <SnapGlyph symbol={snapSymbolForKind(activeCandidate.kind)} x={sp[0]} y={sp[1]} color="#0f766e" size={8} />
                <g transform={`translate(${sp[0] + 12}, ${sp[1] - 22})`}>
                  <rect width="142" height="20" rx="5" fill="#0f172a" fillOpacity="0.88" />
                  <text x="7" y="13.5" fontSize="10.5" fontWeight="600" fill="#ffffff">
                    {snapLabelIt(activeCandidate.kind)}
                  </text>
                </g>
              </g>
            );
          })()}

          {/* Live crosshair coordinates readout */}
          {cursorScreen && (() => {
            const vPt = activeCandidate ? activeCandidate.xy : screenToView(cursorScreen, vp);
            return (
              <text x="12" y={size.h - 12} fontSize="10.5" fontFamily="monospace" fill="#475569">
                X {vPt[0].toFixed(1)} · Y {vPt[1].toFixed(1)} mm
              </text>
            );
          })()}
        </svg>

        {/* Opposite Rays Offer Banner */}
        {tab === 'concurrent' && concGeom && !('invalid' in concGeom) && concGeom.oppositeRays && concurrentPts.p1 && concurrentPts.p2 && (
          <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-950 shadow-sm">
            <span>I semiraggi P1 e P2 sono opposti (180°): equivalgono a un piano singolo.</span>
            {onConvertOppositeToSingle && (
              <button
                type="button"
                onClick={() => onConvertOppositeToSingle(concurrentPts.p1!, concurrentPts.p2!)}
                className="rounded-lg bg-amber-600 px-2 py-0.5 text-[10.5px] font-semibold text-white hover:bg-amber-700"
              >
                Converti in Piano singolo
              </button>
            )}
          </div>
        )}

        {/* Coincident Rays Error Banner */}
        {tab === 'concurrent' && concGeom && !('invalid' in concGeom) && concGeom.coincidentRays && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-xl border border-red-300 bg-red-50 px-3 py-1.5 text-[11px] font-medium text-red-900 shadow-sm">
            I semiraggi P1 e P2 coincidono (0°). Scegli un punto su un’altra direzione radiale.
          </div>
        )}
      </div>
    </div>
  );
}
