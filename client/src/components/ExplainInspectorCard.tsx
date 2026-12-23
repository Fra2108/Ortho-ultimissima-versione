import { Info, X } from 'lucide-react';
import type { CurveExplainRecord, SemanticCurveClass } from '../types';

interface ExplainInspectorCardProps {
  record?: CurveExplainRecord | null;
  onClose: () => void;
}

const SEMANTIC_LABELS: Record<SemanticCurveClass, { label: string; colorClass: string }> = {
  VISIBLE_SHARP_EDGE: { label: 'Spigolo vivo visibile', colorClass: 'bg-slate-100 text-slate-900 border-slate-300' },
  VISIBLE_SILHOUETTE: { label: 'Silhouette cilindrica/curva', colorClass: 'bg-sky-50 text-sky-800 border-sky-200' },
  VISIBLE_OUTLINE: { label: 'Contorno visibile', colorClass: 'bg-slate-100 text-slate-900 border-slate-300' },
  VISIBLE_THEORETICAL_INTERSECTION: { label: 'Intersezione teorica visibile', colorClass: 'bg-purple-50 text-purple-800 border-purple-200' },
  HIDDEN_SHARP_EDGE: { label: 'Spigolo nascosto', colorClass: 'bg-rose-50 text-rose-800 border-rose-200' },
  HIDDEN_SILHOUETTE: { label: 'Silhouette nascosta', colorClass: 'bg-rose-50 text-rose-800 border-rose-200' },
  TANGENT_EDGE: { label: 'Spigolo liscio di tangenza', colorClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  TANGENT_FILLET: { label: 'Raccordo tangente', colorClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  SECTION_CUT: { label: 'Contorno tagliato in sezione', colorClass: 'bg-violet-50 text-violet-800 border-violet-200' },
  AXIS: { label: 'Asse / linea di simmetria ISO', colorClass: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  CENTERMARK: { label: 'Centro foro (croce assiale ISO)', colorClass: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  THEORETICAL_INTERSECTION: { label: 'Intersezione teorica', colorClass: 'bg-purple-50 text-purple-800 border-purple-200' },
  AUXILIARY_AXIS: { label: 'Asse / elemento ausiliario ISO', colorClass: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
};

export function ExplainInspectorCard({ record, onClose }: ExplainInspectorCardProps) {
  if (!record) return null;

  const sem = SEMANTIC_LABELS[record.semanticClass] ?? {
    label: record.semanticClass,
    colorClass: 'bg-slate-100 text-slate-800 border-slate-200',
  };

  return (
    <aside
      aria-label="Dettagli origine curva STEP"
      className="pointer-events-auto absolute bottom-4 left-4 z-30 w-80 rounded-xl border border-slate-200 bg-white p-3.5 text-xs shadow-lg"
    >
      <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2">
        <div className="flex items-center gap-1.5 font-bold text-slate-900">
          <Info className="h-4 w-4 text-sky-600" />
          <span>Explain Mode · Provenienza B-Rep</span>
        </div>
        <button
          type="button"
          aria-label="Chiudi ispettore curva"
          onClick={onClose}
          className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-2.5 space-y-2">
        <div className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${sem.colorClass}`}>
          {sem.label}
        </div>

        <p className="text-[11px] leading-relaxed text-slate-600">{record.description}</p>

        <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-[11px]">
          <div>
            <dt className="text-slate-400">Origine STEP</dt>
            <dd className="font-mono font-semibold text-slate-900">
              {record.sourceEdgeId ?? 'Derivata / Silhouette'}
            </dd>
          </div>
          <div>
            <dt className="text-slate-400">Vista</dt>
            <dd className="font-semibold text-slate-900">{record.view}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Facce B-Rep</dt>
            <dd className="truncate font-mono font-medium text-slate-800" title={record.sourceFaceIds.join(', ')}>
              {record.sourceFaceIds.length > 0 ? record.sourceFaceIds.join(', ') : '—'}
            </dd>
          </div>
          <div>
            <dt className="text-slate-400">Lunghezza</dt>
            <dd className="font-mono font-semibold text-slate-900 tabular-nums">{record.lengthMm.toFixed(2)} mm</dd>
          </div>
          <div>
            <dt className="text-slate-400">Carrier</dt>
            <dd className="font-mono font-medium text-slate-800">{record.carrierKind}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Feature</dt>
            <dd className="truncate font-mono font-medium text-slate-800">
              {record.featureId ? `${record.featureId}${record.featureKind ? ` (${record.featureKind})` : ''}` : '—'}
            </dd>
          </div>
        </dl>
      </div>
    </aside>
  );
}
