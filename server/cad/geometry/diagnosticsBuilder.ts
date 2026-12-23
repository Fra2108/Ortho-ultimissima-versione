import type {
  ProjectionCurveEvidence,
  ViewDiagnosticsReport,
} from './projectionEvidence.ts';

export function buildViewDiagnostics(
  totalLevel1Curves: number,
  level2Curves: ProjectionCurveEvidence[]
): ViewDiagnosticsReport {
  let visibleCount = 0;
  let hiddenCount = 0;
  let uncertainCount = 0;
  let suppressedCount = 0;
  let ambiguousCount = 0;
  let blockedDegradationsCount = 0;
  const warnings: string[] = [];

  for (const curve of level2Curves) {
    if (curve.suppressed) {
      suppressedCount++;
    } else if (curve.visibilityStatus === 'VISIBLE') {
      visibleCount++;
    } else if (curve.visibilityStatus === 'HIDDEN') {
      hiddenCount++;
    } else {
      uncertainCount++;
    }

    if (curve.resolutionStatus === 'AMBIGUOUS') {
      ambiguousCount++;
    }

    for (const entry of curve.auditTrail) {
      if (entry.reason.startsWith('Bloccato ')) {
        blockedDegradationsCount++;
      }
    }
  }

  if (ambiguousCount > 0) {
    warnings.push(
      `Presenti ${ambiguousCount} curve AMBIGUOUS conservate senza soppressione automatica.`
    );
  }
  if (uncertainCount > 0) {
    warnings.push(
      `Presenti ${uncertainCount} curve con visibilità UNCERTAIN da verificare.`
    );
  }
  if (blockedDegradationsCount > 0) {
    warnings.push(
      `DecisionGuard ha bloccato ${blockedDegradationsCount} tentativi di degrado da OCCT_BREP/EXACT.`
    );
  }

  return {
    totalLevel1Curves,
    visibleCount,
    hiddenCount,
    uncertainCount,
    suppressedCount,
    ambiguousCount,
    blockedDegradationsCount,
    warnings,
  };
}
