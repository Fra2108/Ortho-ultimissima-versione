import type { WireView } from '../types.ts';
import type {
  FeatureConsistencyReport,
  OverallQualityScore,
  ViewQualityScore,
  VisibilityGraphReport,
} from './types.ts';

function scoreToGrade(score: number): 'A' | 'B' | 'C' | 'D' {
  if (score >= 95) return 'A';
  if (score >= 85) return 'B';
  if (score >= 70) return 'C';
  return 'D';
}

export interface ViewQualityScoreOptions {
  visibilityReport?: VisibilityGraphReport;
  featureConsistency?: FeatureConsistencyReport;
  duplicateCount?: number;
  unresolvedOverlapsCount?: number;
  missingOwnershipCount?: number;
  enforceOwnershipScore?: boolean;
}

/**
 * Part 8 — Drawing Quality Score (0..100):
 * Evaluates each orthographic/section view on a 0–100 scale based on:
 * - unresolved duplicate curves
 * - lost features & feature consistency warnings
 * - missing B-Rep ownership coverage (when ownership enforcement is active)
 * - unresolved visibility overlaps / hidden line conflicts
 */
export function computeViewQualityScore(
  view: WireView,
  options: ViewQualityScoreOptions = {}
): ViewQualityScore {
  const duplicateCount = options.duplicateCount ?? view.duplicate_count ?? 0;
  const unresolvedOverlapsCount =
    options.unresolvedOverlapsCount ??
    view.unresolved_overlaps_count ??
    options.visibilityReport?.unresolvedOverlapsCount ??
    view.visibility_report?.unresolvedOverlapsCount ??
    0;

  const totalCurves = view.curves.length;
  const computedUnowned = view.curves.filter(
    (c) =>
      c.provenance?.sourceEdgeId === undefined &&
      (c.provenance?.sourceFaceIds?.length ?? 0) === 0 &&
      !c.provenance?.featureId &&
      !(c.provenance?.featureIds?.length ?? 0)
  ).length;
  const missingOwnershipCount = options.missingOwnershipCount ?? computedUnowned;
  const ownershipCoverage =
    totalCurves > 0
      ? Number(Math.max(0, (totalCurves - missingOwnershipCount) / totalCurves).toFixed(4))
      : 1;

  const lostFeatureCount = (options.featureConsistency?.warnings ?? []).filter(
    (w) => (w.view === view.name || w.view === 'ALL') && w.code === 'FEATURE_LOSS'
  ).length;
  const consistencyWarnings = (options.featureConsistency?.warnings ?? []).filter(
    (w) => (w.view === view.name || w.view === 'ALL') && w.code !== 'FEATURE_LOSS'
  ).length;
  const failDiagnostics = (view.diagnostics ?? []).filter((d) => d.outcome === 'FAIL').length;
  const warnDiagnostics = (view.diagnostics ?? []).filter((d) => d.outcome === 'DA_VERIFICARE').length;
  const warningCount = consistencyWarnings + failDiagnostics * 2 + warnDiagnostics;

  const hiddenConflictCount = view.curves.filter((c) => c.uncertainty).length;
  const visibilityConflictsCount =
    options.visibilityReport?.conflicts.length ?? view.visibility_report?.conflicts.length ?? 0;

  // Deduct cleanly without dropping negative
  let score = 100;
  score -= duplicateCount * 4.5;
  score -= unresolvedOverlapsCount * 2.5;
  score -= lostFeatureCount * 8.0;
  score -= failDiagnostics * 5.0;
  score -= consistencyWarnings * 1.8;
  score -= warnDiagnostics * 1.5;
  score -= hiddenConflictCount * 2.5;
  score -= Math.min(6, visibilityConflictsCount * 0.4);
  if (options.enforceOwnershipScore || options.missingOwnershipCount !== undefined) {
    score -= Math.min(15, (1 - ownershipCoverage) * 15);
  }
  if (totalCurves === 0) score = 0;

  const clamped = Number(Math.max(0, Math.min(100, score)).toFixed(1));
  return {
    view: view.name,
    score: clamped,
    grade: scoreToGrade(clamped),
    duplicateCount,
    lostFeatureCount,
    warningCount,
    hiddenConflictCount,
    visibilityConflictsCount,
    missingOwnershipCount,
    unresolvedOverlapsCount,
    ownershipCoverage,
  };
}

export function computeOverallQualityScore(
  views: WireView[],
  featureConsistency?: FeatureConsistencyReport,
  viewVisibilityReports?: Map<string, VisibilityGraphReport>,
  options: { enforceOwnershipScore?: boolean } = {}
): OverallQualityScore {
  const viewScores = views.map((v) =>
    computeViewQualityScore(v, {
      visibilityReport: viewVisibilityReports?.get(v.name) ?? v.visibility_report,
      featureConsistency,
      enforceOwnershipScore: options.enforceOwnershipScore,
    })
  );

  const avg =
    viewScores.length > 0
      ? viewScores.reduce((s, vs) => s + vs.score, 0) / viewScores.length
      : 0;
  const overall = Number(avg.toFixed(1));
  const grade = scoreToGrade(overall);
  const summary =
    viewScores.map((vs) => `${vs.view} ${vs.score.toFixed(1)}`).join(' · ') || 'Nessuna vista';

  return {
    overall,
    grade,
    views: viewScores,
    summary,
  };
}
