import { useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, ChevronDown, FileBox, FolderOpen, Loader2, UploadCloud, X } from 'lucide-react';
import type { SampleModel } from '../types';

interface StepImportScreenProps {
  samples: SampleModel[];
  samplesLoading: boolean;
  samplesError: string | null;
  maxUploadBytes: number | null;
  loading: boolean;
  loadingLabel?: string;
  error: string | null;
  canCancel: boolean;
  onCancel: () => void;
  onSelectFile: (file: File) => void;
  onSelectSample: (sample: SampleModel) => void;
  onRetrySamples?: () => void;
}

function formatMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb >= 10) return `${Math.round(mb)} MB`;
  return `${mb.toFixed(1)} MB`;
}

function isStepFilename(name: string): boolean {
  const lower = name.trim().toLowerCase();
  return lower.endsWith('.step') || lower.endsWith('.stp');
}

export function StepImportScreen({
  samples,
  samplesLoading,
  samplesError,
  maxUploadBytes,
  loading,
  loadingLabel,
  error,
  canCancel,
  onCancel,
  onSelectFile,
  onSelectSample,
  onRetrySamples,
}: StepImportScreenProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [examplesOpen, setExamplesOpen] = useState(false);
  const titleId = useId();

  useEffect(() => {
    if (!canCancel) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canCancel, loading, onCancel]);

  const validateAndSubmit = (files: FileList | File[]) => {
    if (loading) return;
    setLocalError(null);
    const list = Array.from(files);
    if (list.length === 0) {
      setLocalError('Nessun file selezionato. Scegli un file .step o .stp.');
      return;
    }
    if (list.length > 1) {
      setLocalError('Seleziona un solo file STEP per volta.');
      return;
    }
    const file = list[0];
    if (!isStepFilename(file.name)) {
      setLocalError(`Formato non supportato ("${file.name}"). Carica un file .step o .stp.`);
      return;
    }
    if (file.size === 0) {
      setLocalError('Il file selezionato è vuoto.');
      return;
    }
    if (maxUploadBytes && file.size > maxUploadBytes) {
      setLocalError(
        `Il file supera il limite massimo consentito di ${formatMb(maxUploadBytes)} (${formatMb(file.size)}).`
      );
      return;
    }
    onSelectFile(file);
  };

  const openFilePicker = () => {
    if (loading) return;
    setLocalError(null);
    inputRef.current?.click();
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    if (!loading) setDragging(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!loading && !dragging) setDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setDragging(false);
    if (loading) return;
    validateAndSubmit(e.dataTransfer.files);
  };

  const visibleError = localError || error;
  const limitLabel = maxUploadBytes ? ` · Limite ${formatMb(maxUploadBytes)}` : '';

  return (
    <div
      className={
        canCancel
          ? 'fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs'
          : 'flex h-full w-full items-center justify-center bg-[#edf3f9] p-4'
      }
      role={canCancel ? 'dialog' : 'region'}
      aria-modal={canCancel ? true : undefined}
      aria-labelledby={titleId}
      data-testid="step-import-screen"
    >
      <div className="relative w-full max-w-[560px] rounded-3xl border border-slate-200/90 bg-white p-6 shadow-xl sm:p-8">
        {canCancel && (
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            aria-label="Annulla e torna al modello corrente"
            data-testid="import-cancel-btn"
            className="absolute top-5 right-5 flex h-8 w-8 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        )}

        <div className="mb-5 text-center">
          <h1 id={titleId} className="text-xl font-bold tracking-tight text-slate-900">
            {canCancel ? 'Cambia modello STEP' : 'Apri un modello STEP'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Importa una geometria CAD locale oppure scegli un modello dal catalogo.
          </p>
        </div>

        <input
          ref={inputRef}
          type="file"
          accept=".step,.stp,.STEP,.STP"
          className="hidden"
          data-testid="step-file-input"
          onChange={(e) => {
            const files = e.target.files;
            if (files && files.length > 0) {
              validateAndSubmit(files);
            }
            // Allow retrying the exact same file after an error
            e.target.value = '';
          }}
        />

        {/* Drop Zone */}
        <div
          role="button"
          tabIndex={loading ? -1 : 0}
          aria-label="Trascina qui un file STEP oppure premi Invio per selezionarlo"
          aria-disabled={loading}
          data-testid="step-drop-zone"
          onClick={openFilePicker}
          onKeyDown={(e) => {
            if (loading) return;
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openFilePicker();
            }
          }}
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
            loading
              ? 'cursor-wait border-sky-200 bg-sky-50/40'
              : dragging
                ? 'border-[#0284c7] bg-sky-50/90'
                : 'border-slate-300 bg-slate-50/60 hover:border-sky-400 hover:bg-sky-50/40'
          }`}
        >
          <div
            className={`mb-4 flex h-14 w-14 items-center justify-center rounded-2xl transition-colors ${
              dragging ? 'bg-[#0284c7] text-white' : 'bg-sky-100 text-[#0284c7]'
            }`}
          >
            {loading ? (
              <Loader2 className="h-7 w-7 animate-spin" />
            ) : (
              <UploadCloud className="h-7 w-7" />
            )}
          </div>

          <p className="text-base font-semibold text-slate-900">
            {loading ? loadingLabel || 'Elaborazione del modello STEP…' : 'Trascina qui un file STEP'}
          </p>

          <button
            type="button"
            disabled={loading}
            data-testid="import-step-btn"
            onClick={(e) => {
              e.stopPropagation();
              openFilePicker();
            }}
            className="mt-4 inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#0284c7] px-5 text-sm font-semibold text-white shadow-[0_2px_10px_rgba(2,132,199,0.24)] transition-colors hover:bg-[#0369a1] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <FolderOpen className="h-4 w-4" />
            <span>Importa STEP</span>
          </button>

          <p className="mt-3 text-xs text-slate-500">
            Formati supportati .step e .stp{limitLabel}
          </p>
        </div>

        {visibleError && (
          <div
            role="alert"
            data-testid="step-import-error"
            className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
            <span className="leading-relaxed">{visibleError}</span>
          </div>
        )}

        {/* Secondary action: sample catalog */}
        <div className="mt-5 flex flex-col items-center">
          <button
            type="button"
            disabled={loading}
            aria-expanded={examplesOpen}
            data-testid="open-examples-btn"
            onClick={() => setExamplesOpen((v) => !v)}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
          >
            <FileBox className="h-3.5 w-3.5 text-slate-500" />
            <span>Apri un modello di esempio</span>
            <ChevronDown
              className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                examplesOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {examplesOpen && (
            <div
              data-testid="examples-list"
              className="mt-3 max-h-56 w-full overflow-y-auto rounded-2xl border border-slate-200 bg-slate-50/70 p-2"
            >
              {samplesLoading ? (
                <div className="flex items-center justify-center gap-2 py-6 text-xs text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin text-[#0284c7]" />
                  <span>Caricamento catalogo…</span>
                </div>
              ) : samplesError ? (
                <div className="flex flex-col items-center gap-2 px-3 py-4 text-center text-xs text-amber-800">
                  <span>{samplesError}</span>
                  {onRetrySamples && (
                    <button
                      type="button"
                      onClick={onRetrySamples}
                      className="rounded-lg border border-amber-300 bg-white px-3 py-1 font-semibold text-amber-800 hover:bg-amber-50"
                    >
                      Riprova
                    </button>
                  )}
                </div>
              ) : samples.length === 0 ? (
                <p className="py-5 text-center text-xs text-slate-500">
                  Nessun modello di esempio disponibile.
                </p>
              ) : (
                <ul className="space-y-1">
                  {samples.map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        disabled={loading}
                        data-testid={`sample-item-${s.id}`}
                        onClick={() => {
                          setLocalError(null);
                          onSelectSample(s);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs transition-colors hover:bg-white hover:shadow-xs disabled:opacity-50"
                      >
                        <FileBox className="h-4 w-4 shrink-0 text-[#0284c7]" />
                        <span className="min-w-0 flex-1 truncate font-medium text-slate-800">
                          {s.filename}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {canCancel && (
            <button
              type="button"
              disabled={loading}
              onClick={onCancel}
              className="mt-3 text-xs font-medium text-slate-500 transition-colors hover:text-slate-800 disabled:opacity-40"
            >
              Annulla
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
