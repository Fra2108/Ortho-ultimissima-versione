import type { Bounds6 } from '../types.ts';
import type { ProjectionTolerances } from '../tolerances.ts';

export interface TolerancePolicy {
  /** Tolleranza di coincidenza geometrica 2D in millimetri */
  geometricCoincidenceMm: number;
  /** Tolleranza angolare in radianti per tangenze/collinearità */
  angularTangencyRad: number;
  /** Tolleranza di continuità per la segmentazione/stitching HLR in mm */
  hlrStitchToleranceMm: number;
  /** Errore cordale massimo ammesso per il campionamento di spline/NURBS in mm */
  maxChordalErrorMm: number;
  /** Rapporto minimo di sovrapposizione 2D per segnalare un'ambiguità (0..1) */
  ambiguityOverlapRatio: number;
  /** Razionale documentato dell'origine delle tolleranze */
  rationale: string;
}

export function createModelTolerancePolicy(modelBoundingBoxDiagMm: number): TolerancePolicy {
  const safeDiag = Math.max(
    Number.isFinite(modelBoundingBoxDiagMm) ? modelBoundingBoxDiagMm : 1.0,
    1.0
  );
  return {
    geometricCoincidenceMm: Math.min(Math.max(safeDiag * 1e-5, 1e-4), 1e-2),
    angularTangencyRad: 1e-3, // ~0.057 gradi
    hlrStitchToleranceMm: Math.min(Math.max(safeDiag * 5e-5, 5e-4), 5e-2),
    maxChordalErrorMm: Math.min(Math.max(safeDiag * 1e-4, 1e-3), 5e-2),
    ambiguityOverlapRatio: 0.8,
    rationale: `Tolleranza relativa calcolata su diagonale BBox = ${safeDiag.toFixed(2)} mm`,
  };
}

export function boundingBoxDiagonalMm(bounds: Bounds6): number {
  const dx = Math.max(0, bounds[3] - bounds[0]);
  const dy = Math.max(0, bounds[4] - bounds[1]);
  const dz = Math.max(0, bounds[5] - bounds[2]);
  return Math.max(1.0, Math.hypot(dx, dy, dz));
}

/**
 * Bridges OrthoLab2's legacy ProjectionTolerances into a spec-compliant TolerancePolicy,
 * avoiding scattered hardcoded magic numbers while preserving kernel-derived bounds.
 */
export function tolerancePolicyFromProjectionTolerances(
  tol: ProjectionTolerances,
  modelBoundingBoxDiagMm = 100
): TolerancePolicy {
  const base = createModelTolerancePolicy(modelBoundingBoxDiagMm);
  const isExact = tol.backend === 'OCCT' || tol.backend === 'SOLIDCORE';
  return {
    geometricCoincidenceMm: isExact
      ? Math.max(base.geometricCoincidenceMm, Math.min(tol.eps_c, 0.03))
      : Math.max(tol.eps_c, 0.025),
    angularTangencyRad: Math.min(tol.eps_theta, isExact ? 0.02 : 0.035),
    hlrStitchToleranceMm: Math.max(base.hlrStitchToleranceMm, Math.min(tol.eps_p, 0.05)),
    maxChordalErrorMm: Math.max(base.maxChordalErrorMm, Math.min(tol.eps_a, 0.06)),
    ambiguityOverlapRatio: base.ambiguityOverlapRatio,
    rationale: `${base.rationale}; backend=${tol.backend}; eps_c=${tol.eps_c}mm; eps_p=${tol.eps_p}mm; eps_a=${tol.eps_a}mm`,
  };
}

export function formatTolerancePolicySummary(policy: TolerancePolicy): string {
  return `coinc=${policy.geometricCoincidenceMm.toFixed(4)}mm | tang=${policy.angularTangencyRad.toFixed(4)}rad | stitch=${policy.hlrStitchToleranceMm.toFixed(4)}mm | chord=${policy.maxChordalErrorMm.toFixed(4)}mm | overlap=${policy.ambiguityOverlapRatio.toFixed(2)} (${policy.rationale})`;
}
