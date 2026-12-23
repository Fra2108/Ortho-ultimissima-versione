import { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, Download, FileCode2, FileText, Loader2, X } from 'lucide-react';

interface ExportModalProps {
  open: boolean;
  defaultBaseName: string;
  format: 'svg' | 'pdf';
  onChangeFormat: (fmt: 'svg' | 'pdf') => void;
  canExport: boolean;
  missingReason?: string;
  exporting: boolean;
  error: string | null;
  onExport: (filename: string, format: 'svg' | 'pdf') => void;
  onClose: () => void;
  returnFocusRef?: React.RefObject<HTMLButtonElement | null>;
}

function sanitizeBaseName(raw: string): string {
  const cleaned = raw
    .replace(/\.(svg|pdf)$/i, '')
    .replace(/[<>:"/\\|?*]+/g, '_')
    .trim();
  return cleaned || 'tavola_ortholearn';
}

export function ExportModal({
  open,
  defaultBaseName,
  format,
  onChangeFormat,
  canExport,
  missingReason,
  exporting,
  error,
  onExport,
  onClose,
  returnFocusRef,
}: ExportModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstFocusRef = useRef<HTMLButtonElement>(null);
  const [baseName, setBaseName] = useState(() => sanitizeBaseName(defaultBaseName));
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setBaseName(sanitizeBaseName(defaultBaseName));
      window.setTimeout(() => firstFocusRef.current?.focus(), 0);
    } else if (!open && wasOpenRef.current) {
      returnFocusRef?.current?.focus();
    }
    wasOpenRef.current = open;
  }, [open, defaultBaseName, returnFocusRef]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exporting) {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, exporting, onClose]);

  if (!open) return null;

  const finalFilename = `${sanitizeBaseName(baseName)}.${format}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget && !exporting) onClose();
      }}
      data-testid="export-modal-backdrop"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="export-modal"
        className="w-full max-w-[400px] rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h2 id={titleId} className="text-base font-bold text-slate-900">
            Esporta tavola
          </h2>
          <button
            ref={firstFocusRef}
            type="button"
            onClick={onClose}
            disabled={exporting}
            aria-label="Chiudi finestra esportazione"
            data-testid="export-modal-close"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {/* Format selector */}
          <div>
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">Formato</span>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Formato di esportazione">
              <button
                type="button"
                role="radio"
                aria-checked={format === 'svg'}
                data-testid="export-format-svg"
                onClick={() => onChangeFormat('svg')}
                className={`flex h-11 items-center justify-center gap-2 rounded-xl border text-xs font-semibold transition-colors ${
                  format === 'svg'
                    ? 'border-[#0284c7] bg-sky-50 text-[#0284c7]'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <FileCode2 className="h-4 w-4" />
                <span>SVG</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={format === 'pdf'}
                data-testid="export-format-pdf"
                onClick={() => onChangeFormat('pdf')}
                className={`flex h-11 items-center justify-center gap-2 rounded-xl border text-xs font-semibold transition-colors ${
                  format === 'pdf'
                    ? 'border-[#0284c7] bg-sky-50 text-[#0284c7]'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <FileText className="h-4 w-4" />
                <span>PDF</span>
              </button>
            </div>
          </div>

          {/* Filename */}
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">Nome file</span>
            <div className="flex h-10 items-center overflow-hidden rounded-xl border border-slate-200 bg-white focus-within:border-sky-400">
              <input
                type="text"
                value={baseName}
                onChange={(e) => setBaseName(e.target.value)}
                data-testid="export-filename-input"
                aria-label="Nome file di esportazione"
                className="h-full min-w-0 flex-1 bg-transparent px-3 text-xs font-medium text-slate-900 focus:outline-none"
              />
              <span className="border-l border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-500 uppercase">
                .{format}
              </span>
            </div>
          </label>

          {!canExport && (
            <div
              role="alert"
              data-testid="export-missing-warning"
              className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>
                {missingReason ||
                  'Le proiezioni ortogonali esatte non sono ancora pronte per questo modello.'}
              </span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              data-testid="export-modal-error"
              className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700"
            >
              {error}
            </div>
          )}
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            className="h-9 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
          >
            Annulla
          </button>
          <button
            type="button"
            disabled={!canExport || exporting}
            data-testid="export-modal-submit"
            onClick={() => onExport(finalFilename, format)}
            className="inline-flex h-9 items-center justify-center gap-2 rounded-xl bg-[#0284c7] px-5 text-xs font-semibold text-white shadow-[0_2px_8px_rgba(2,132,199,0.22)] transition-colors hover:bg-[#0369a1] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>Esporta</span>
          </button>
        </div>
      </div>
    </div>
  );
}
