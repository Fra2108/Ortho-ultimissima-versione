import { useEffect, useState } from 'react';
import { CheckCircle2, FlaskConical, Loader2, Play, X, XCircle } from 'lucide-react';
import { fetchBenchmarkCatalog, runBenchmarks } from '../api';
import type { BenchmarkCaseSpec, BenchmarkCategory, BenchmarkSuiteReport } from '../types';

interface BenchmarkModalProps {
  open: boolean;
  onClose: () => void;
}

const CATEGORY_META: Array<{ id: BenchmarkCategory; label: string; desc: string }> = [
  { id: 'CAT1_BASE', label: 'CAT1 · Base', desc: 'Solidi prismatici e fori semplici' },
  { id: 'CAT2_TANGENCIES', label: 'CAT2 · Tangenze', desc: 'Raccordi tangenti e valvole' },
  { id: 'CAT3_FLANGES', label: 'CAT3 · Flange PCD', desc: 'Flange forate e pitch circle' },
  { id: 'CAT4_INDUSTRIAL', label: 'CAT4 · Industriali', desc: 'Assiemi complessi multi-feature' },
];

export function BenchmarkModal({ open, onClose }: BenchmarkModalProps) {
  const [catalog, setCatalog] = useState<BenchmarkCaseSpec[]>([]);
  const [selectedCats, setSelectedCats] = useState<BenchmarkCategory[]>(['CAT1_BASE', 'CAT3_FLANGES']);
  const [report, setReport] = useState<BenchmarkSuiteReport | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || catalog.length > 0) return;
    fetchBenchmarkCatalog()
      .then((res) => setCatalog(res.catalog))
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, [open, catalog.length]);

  if (!open) return null;

  const toggleCat = (cat: BenchmarkCategory) => {
    setSelectedCats((prev) =>
      prev.includes(cat) ? (prev.length > 1 ? prev.filter((c) => c !== cat) : prev) : [...prev, cat]
    );
  };

  const handleRun = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await runBenchmarks(selectedCats, 4);
      setReport(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Suite Benchmark Industriale ISO"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
    >
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-sky-600" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">Benchmark Suite Industriale</h2>
              <p className="text-[11px] text-slate-500">
                Verifica automatica su dataset STEP e flange sintetiche PCD (Parte 7)
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Chiudi Benchmark"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          <div>
            <div className="mb-2 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Categorie Benchmark ({catalog.length} casi disponibili)
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {CATEGORY_META.map((cat) => {
                const active = selectedCats.includes(cat.id);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => toggleCat(cat.id)}
                    className={`rounded-lg border p-2.5 text-left transition-colors ${
                      active
                        ? 'border-sky-500 bg-sky-50 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-bold">{cat.label}</div>
                    <div className="mt-0.5 text-[10px] text-slate-500">{cat.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="text-slate-600">
              Esegue i modelli selezionati attraverso il motore HLR esatto, Visibility Graph e ISO Rule Engine.
            </div>
            <button
              type="button"
              disabled={running}
              onClick={handleRun}
              className="flex shrink-0 items-center gap-1.5 rounded-lg bg-[#0f172a] px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              <span>{running ? 'Esecuzione in corso...' : 'Esegui Benchmark ISO'}</span>
            </button>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700">{error}</div>
          )}

          {report && (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-lg border border-slate-200 bg-white p-3">
                  <div className="text-[10px] font-semibold text-slate-400 uppercase">Esito Complessivo</div>
                  <div className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">
                    {report.passedCases}/{report.totalCases} PASS
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-3">
                  <div className="text-[10px] font-semibold text-slate-400 uppercase">Punteggio Medio</div>
                  <div className="mt-1 font-mono text-base font-bold text-sky-700 tabular-nums">
                    {report.averageScore.toFixed(1)} / 100
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-3">
                  <div className="text-[10px] font-semibold text-slate-400 uppercase">Eseguito alle</div>
                  <div className="mt-1 font-mono text-xs font-semibold text-slate-700">
                    {new Date(report.executedAt).toLocaleTimeString('it-IT')}
                  </div>
                </div>
              </div>

              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
                {report.cases.map((c) => (
                  <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                    <div className="flex items-center gap-2">
                      {c.passed ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <XCircle className="h-4 w-4 text-rose-600" />
                      )}
                      <div>
                        <div className="font-semibold text-slate-900">{c.name}</div>
                        <div className="text-[10px] text-slate-500">
                          {c.category} · {c.source === 'synthetic' ? 'STEP Sintetico' : c.datasetFile} · {c.durationMs} ms
                        </div>
                        {c.notes && (
                          <div className={`mt-0.5 text-[10px] ${c.passed ? 'text-slate-500' : 'text-rose-600'}`}>
                            {c.notes}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                        Feature: {c.featureConsistencyOk ? 'OK' : 'WARN'}
                      </span>
                      <span className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                        {c.overallScore.toFixed(1)}/100
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
