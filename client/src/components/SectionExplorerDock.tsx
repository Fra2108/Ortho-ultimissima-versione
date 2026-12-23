import { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, Eye, Scissors, X } from 'lucide-react';
import { FrontPreviewPanel } from './FrontPreviewPanel';
import type { Bounds6, MeshData, ViewKind, WireView } from '../types';

interface SectionExplorerDockProps {
  open: boolean;
  onToggleOpen: () => void;
  disabled: boolean;
  bounds?: Bounds6;
  viewKind: ViewKind;
  onChangeViewKind: (v: ViewKind) => void;
  offsetMm: number;
  onChangeOffsetMm: (v: number) => void;
  showSectionPlane: boolean;
  onChangeShowSectionPlane: (b: boolean) => void;
  liveSync: boolean;
  onChangeLiveSync: (b: boolean) => void;
  sectionMesh: MeshData | null;
  showSectionMesh: boolean;
  onToggleShowSectionMesh: () => void;
  sectionPreview: WireView | null;
  onGenerateSection: () => void;
  onAddSection2D: () => void;
  onCancelSection: () => void;
}

const VIEW_OPTIONS: ViewKind[] = ['FRONT', 'TOP', 'LEFT', 'RIGHT', 'BOTTOM', 'REAR'];

export function SectionExplorerDock({
  open,
  onToggleOpen,
  disabled,
  bounds,
  viewKind,
  onChangeViewKind,
  offsetMm,
  onChangeOffsetMm,
  showSectionPlane,
  onChangeShowSectionPlane,
  liveSync,
  onChangeLiveSync,
  sectionMesh,
  showSectionMesh,
  onToggleShowSectionMesh,
  sectionPreview,
  onGenerateSection,
  onAddSection2D,
  onCancelSection,
}: SectionExplorerDockProps) {
  const [previewOpen, setPreviewOpen] = useState(false);

  const halfSpan = bounds
    ? Math.max(
        15,
        Math.round(
          Math.max(bounds[3] - bounds[0], bounds[4] - bounds[1], bounds[5] - bounds[2]) * 0.55
        )
      )
    : 60;

  const warnings = sectionPreview?.section_validation?.warnings ?? [];

  return (
    <div className="pointer-events-auto absolute right-4 bottom-4 z-20 flex flex-col items-end gap-2.5">
      {open && (
        <section
          aria-label="Sezione CAD"
          className="cad-floating-card max-h-[calc(100vh-110px)] w-[304px] overflow-y-auto rounded-2xl border border-slate-200/70 p-4 text-xs"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2 font-bold text-slate-900">
              <Scissors className="h-4 w-4 text-[#0284c7]" />
              <span className="text-[13px]">Sezione piana singola</span>
            </div>
            <button
              type="button"
              aria-label="Chiudi Sezione CAD"
              onClick={onToggleOpen}
              className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <p className="mt-2.5 text-[11px] leading-snug text-slate-500">
            Unico piano di taglio passante attraverso il modello con tratteggio, contorni ed esportazione SVG/PDF.
          </p>

          {/* Reference orientation & offset */}
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-slate-500">Orientamento</span>
              <select
                aria-label="Vista di taglio"
                value={viewKind}
                onChange={(e) => onChangeViewKind(e.target.value as ViewKind)}
                className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-900 transition-colors focus:border-sky-400 focus:outline-none"
              >
                {VIEW_OPTIONS.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-slate-500">Offset (mm)</span>
              <input
                type="number"
                step="1"
                aria-label="Offset (mm)"
                value={offsetMm}
                onChange={(e) => onChangeOffsetMm(Number(e.target.value) || 0)}
                className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 font-mono text-xs text-slate-900 tabular-nums transition-colors focus:border-sky-400 focus:outline-none"
              />
            </label>
          </div>

          <div className="mt-2.5 space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-slate-600">Posizione piano</span>
              <span className="font-mono font-semibold text-[#0284c7] tabular-nums">{offsetMm} mm</span>
            </div>
            <input
              type="range"
              min={-halfSpan}
              max={halfSpan}
              step={1}
              aria-label="Slider offset sezione"
              value={Math.max(-halfSpan, Math.min(halfSpan, offsetMm))}
              onChange={(e) => onChangeOffsetMm(Number(e.target.value))}
              className="h-1.5 w-full cursor-pointer accent-[#0284c7]"
            />
          </div>

          {warnings.length > 0 && (
            <div className="mt-2.5 flex items-start gap-1.5 rounded-xl border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-800">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span>{warnings.join(' · ')}</span>
            </div>
          )}

          <label className="mt-2.5 flex h-9 cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50">
            <span>Mostra piano di taglio 3D</span>
            <input
              type="checkbox"
              checked={showSectionPlane}
              onChange={(e) => onChangeShowSectionPlane(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-[#0284c7]"
            />
          </label>

          <label className="mt-2 flex h-9 cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50">
            <span>Sincronizzazione Live 3D+2D</span>
            <input
              type="checkbox"
              checked={liveSync}
              onChange={(e) => onChangeLiveSync(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-[#0284c7]"
            />
          </label>

          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={onGenerateSection}
              className="flex h-9 items-center justify-center rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-900 shadow-xs transition-colors hover:bg-slate-50 disabled:opacity-50"
            >
              Anteprima
            </button>
            <button
              type="button"
              onClick={onCancelSection}
              className="flex h-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100"
            >
              Annulla
            </button>
          </div>

          {sectionMesh && (
            <button
              type="button"
              onClick={onToggleShowSectionMesh}
              className="mt-2 flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 text-xs font-semibold text-sky-800 transition-colors hover:bg-sky-100"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>{showSectionMesh ? 'Mostra originale' : 'Mostra sezionato'}</span>
            </button>
          )}

          <button
            type="button"
            disabled={disabled}
            onClick={onAddSection2D}
            className="mt-2 flex h-10 w-full items-center justify-center rounded-xl bg-[#0284c7] px-3 text-[13px] font-semibold text-white shadow-[0_2px_8px_rgba(2,132,199,0.22)] transition-colors hover:bg-[#0369a1] disabled:opacity-50"
          >
            Applica alla tavola (A–A)
          </button>

          <div className="mt-2.5 border-t border-slate-100 pt-2">
            <button
              type="button"
              onClick={() => setPreviewOpen((a) => !a)}
              className="flex w-full items-center justify-between text-[11px] font-medium text-slate-500 transition-colors hover:text-slate-800"
            >
              <span>Anteprima sezione 2D</span>
              {previewOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>

            {previewOpen && (
              <div className="mt-2">
                <div className="mb-1 flex items-center justify-between text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                  <span>Sezione 2D Live</span>
                  <span>{sectionPreview ? `${sectionPreview.curves.length} curve` : 'In attesa'}</span>
                </div>
                <FrontPreviewPanel view={sectionPreview} compact />
              </div>
            )}
          </div>
        </section>
      )}

      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={open}
        className={`cad-floating-pill flex items-center gap-2 whitespace-nowrap rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
          open
            ? 'border-sky-400 bg-sky-50/90 text-[#0284c7]'
            : 'border-slate-200/80 text-slate-800 hover:bg-slate-50'
        }`}
      >
        <Scissors className="h-3.5 w-3.5 text-[#0284c7]" />
        <span>Sezione CAD</span>
      </button>
    </div>
  );
}
