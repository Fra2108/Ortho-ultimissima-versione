import type {
  GeometryAccuracy,
  ProjectionCurveEvidence,
  SourceBackend,
} from './projectionEvidence.ts';

export interface GuardResult {
  allowed: boolean;
  reason?: string;
}

export function assertDecisionGuard(
  existing: ProjectionCurveEvidence,
  proposedBackend: SourceBackend,
  proposedAccuracy: GeometryAccuracy,
  operationName: string
): GuardResult {
  const isExistingExactBrep =
    existing.sourceBackend === 'OCCT_BREP' &&
    existing.geometryAccuracy === 'EXACT';

  if (isExistingExactBrep && proposedBackend === 'MESH') {
    const reason = `Bloccato tentativo di sovrascrittura da MESH su geometria certificata OCCT_BREP (${existing.curveId}).`;
    existing.auditTrail.push({
      stage: operationName,
      action: 'FLAG_UNCERTAIN',
      reason,
      timestampIso: new Date().toISOString(),
    });
    return { allowed: false, reason };
  }

  if (isExistingExactBrep && proposedAccuracy === 'HEURISTIC') {
    const reason = `Bloccato degrado da EXACT a HEURISTIC nello stadio ${operationName} (${existing.curveId}).`;
    existing.auditTrail.push({
      stage: operationName,
      action: 'FLAG_UNCERTAIN',
      reason,
      timestampIso: new Date().toISOString(),
    });
    return { allowed: false, reason };
  }

  return { allowed: true };
}
