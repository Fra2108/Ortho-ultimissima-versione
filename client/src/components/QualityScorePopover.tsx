import { useState } from 'react';
import { Award, CheckCircle2, ChevronDown, AlertTriangle, X, Download } from 'lucide-react';
import type {
  FeatureConsistencyReport,
  OverallQualityScore,
  WireView,
} from '../types';

interface QualityScorePopoverProps {
  qualityScores?: OverallQualityScore;
  featureConsistency?: FeatureConsistencyReport;
  views?: WireView[];
}

function gradeStyle(grade: 'A' | 'B' | 'C' | 'D') {
  switch (grade) {
    case 'A':
      return 'border-emerald-200 bg-emerald-50 text-emerald-800';
    case 'B':
      return 'border-sky-200 bg-sky-50 text-sky-800';
    case 'C':
      return 'border-amber-200 bg-amber-50 text-amber-800';
    default:
      return 'border-rose-200 bg-rose-50 text-rose-800';
  }
}

export function QualityScorePopover({
  qualityScores,
  featureConsistency,
  views,
}: QualityScorePopoverProps) {
  const [open, setOpen] = useState(false);

  if (!qualityScores) return null;

  const diagnosticViews = (views ?? []).filter((v) => Boolean(v.evidence_diagnostics));
  const exportDiagnosticsJson = () => {
    const payload = {
      generatedAtIso: new Date().toISOString(),
      overallQuality: qualityScores,
      views: diagnosticViews.map((v) => ({
        view: v.name,
        level1Hash: v.level1_hash,
        tolerancePolicy: v.tolerance_policy_summary,
        diagnostics: v.evidence_diagnostics,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ortholab2-view-diagnostics.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-label={`Punteggio qualità proiezione ${qualityScores.overall.toFixed(1)} grado ${qualityScores.grade}`}
        onClick={() => setOpen((o) => !o)}
        className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors hover:opacity-90 ${gradeStyle(
          qualityScores.grade
        )}`}
      >
        <Award className="h-3.5 w-3.5" />
        <span className="font-mono tabular-nums">{qualityScores.overall.toFixed(1)}</span>
        <span className="rounded bg-white/70 px-1 text-[10px] font-bold">{qualityScores.grade}</span>
        <ChevronDown className="h-3 w-3 opacity-70" />
      </button>

      {open && (
        <div className="absolute top-full right-0 z-40 mt-1.5 max-h-[75vh] w-96 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3.5 text-xs shadow-lg">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <div>
              <h3 className="font-bold text-slate-900">Qualità Geometrica & ISO</h3>
              <p className="text-[11px] text-slate-500">{qualityScores.summary}</p>
            </div>
            <button
              type="button"
              aria-label="Chiudi dettagli qualità"
              onClick={() => setOpen(false)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-2.5 space-y-1.5">
            {qualityScores.views.map((v) => (
              <div
                key={v.view}
                className="flex items-center justify-between rounded-md border border-slate-100 bg-slate-50/70 px-2.5 py-1.5"
              >
                <span className="font-semibold text-slate-800">{v.view}</span>
                <div className="flex items-center gap-2">
                  {(v.duplicateCount > 0 || v.lostFeatureCount > 0 || (v.unresolvedOverlapsCount ?? 0) > 0 || v.ownershipCoverage !== undefined) && (
                    <span className="text-[10px] text-slate-500">
                      {v.ownershipCoverage !== undefined ? `own:${Math.round(v.ownershipCoverage * 100)}%` : ''}
                      {v.duplicateCount > 0 || v.lostFeatureCount > 0 ? ` · dup:${v.duplicateCount}` : ''}
                      {(v.unresolvedOverlapsCount ?? 0) > 0 ? ` · ov:${v.unresolvedOverlapsCount}` : ''}
                    </span>
                  )}
                  <span className="font-mono font-bold text-slate-900 tabular-nums">{v.score.toFixed(1)}</span>
                  <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${gradeStyle(v.grade)}`}>
                    {v.grade}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {featureConsistency && (
            <div className="mt-2.5 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-semibold text-slate-800">
                  {featureConsistency.consistent ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                  )}
                  <span>Coerenza Feature B-Rep</span>
                </span>
                <span className="font-mono text-[11px] font-semibold text-slate-700 tabular-nums">
                  {featureConsistency.verifiedFeaturesCount}/{featureConsistency.expectedFeaturesCount}
                </span>
              </div>
              {featureConsistency.warnings.length > 0 ? (
                <ul className="mt-1.5 space-y-1 text-[11px] text-amber-800">
                  {featureConsistency.warnings.slice(0, 3).map((w, i) => (
                    <li key={i} className="leading-snug">
                      • [{w.view}] {w.detail}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-[11px] text-emerald-700">
                  Tutte le feature cilindriche e i fori sono coerenti tra le viste.
                </p>
              )}
            </div>
          )}
          {diagnosticViews.length > 0 && (
            <div className="mt-2.5 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800">Diagnostica Pipeline L1/L2</span>
                <button
                  type="button"
                  onClick={exportDiagnosticsJson}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  <Download className="h-3 w-3" />
                  JSON
                </button>
              </div>
              <div className="mt-1.5 space-y-1 font-mono text-[10px] text-slate-600 tabular-nums">
                {diagnosticViews.slice(0, 6).map((v) => {
                  const d = v.evidence_diagnostics!;
                  const engineLabel =
                    v.quality_report?.backend === 'SOLIDCORE'
                      ? 'SolidCraft-TS'
                      : v.quality_report?.backend === 'MESH'
                        ? 'MESH'
                        : 'OCCT';
                  return (
                    <div key={v.name} className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800">
                        {v.name}{' '}
                        <span className="font-normal text-[9px] text-slate-500">[{engineLabel}]</span>
                      </span>
                      <span>
                        L1:{d.totalLevel1Curves} V:{d.visibleCount} H:{d.hiddenCount}
                        {d.ambiguousCount > 0 ? ` Amb:${d.ambiguousCount}` : ''}
                        {d.uncertainCount > 0 ? ` Unc:${d.uncertainCount}` : ''}
                        {d.suppressedCount > 0 ? ` Sup:${d.suppressedCount}` : ''}
                        {d.blockedDegradationsCount > 0 ? ` G:${d.blockedDegradationsCount}` : ''}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
