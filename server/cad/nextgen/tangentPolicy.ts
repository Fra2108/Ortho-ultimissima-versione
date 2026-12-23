export type TangentDisplayMode =
  | 'REMOVED'
  | 'PHANTOM'
  | 'VISIBLE';

export const DEFAULT_TANGENT_DISPLAY_MODE: TangentDisplayMode = 'REMOVED';

export type GeometryRole =
  | 'SHARP_EDGE'
  | 'TANGENT_EDGE'
  | 'SILHOUETTE'
  | 'INTERSECTION_CURVE'
  | 'SEAM_EDGE'
  | 'SECTION_EDGE';

export type VisibilityState =
  | 'VISIBLE'
  | 'HIDDEN'
  | 'UNCERTAIN';

export type RenderingStyle =
  | 'CONTINUOUS'
  | 'THIN_CONTINUOUS'
  | 'PHANTOM'
  | 'DASHED'
  | 'SUPPRESSED';

export interface TangentEdgeMetadata {
  sourceEdgeId?: string;

  sourceFaceIds: string[];

  geometryRole: GeometryRole;

  visibility: VisibilityState;

  continuity:
    | 'G0'
    | 'G1'
    | 'G2'
    | 'UNKNOWN';

  classificationCertified: boolean;

  isSilhouette: boolean;

  isTrueGeometricBoundary: boolean;

  suppressionReason?: string;
}

/**
 * Graphic visibility policy for tangent edges (SolidCraft-compatible default: REMOVED).
 * Never suppresses uncertain curves, real silhouettes, or true geometric boundaries.
 */
export function shouldRenderTangentEdge(
  edge: TangentEdgeMetadata,
  mode: TangentDisplayMode
): boolean {
  // Non sopprimere automaticamente le curve incerte.
  if (
    !edge.classificationCertified ||
    edge.visibility === 'UNCERTAIN'
  ) {
    return true;
  }

  // Le silhouette autentiche devono essere preservate.
  if (edge.isSilhouette) {
    return true;
  }

  // Conserva gli spigoli geometrici necessari.
  if (edge.isTrueGeometricBoundary) {
    return true;
  }

  // La policy riguarda soltanto le tangenze certificate.
  if (edge.geometryRole !== 'TANGENT_EDGE') {
    return true;
  }

  switch (mode) {
    case 'REMOVED':
      return false;

    case 'PHANTOM':
    case 'VISIBLE':
      return true;
  }
}

/**
 * Technical rendering gate (Level 3 presentation only — NEVER mutates CertifiedViewGeometry):
 * - Preserves all real silhouettes, sharp G0 edges, section edges, true boundaries, and uncertain curves.
 * - Suppresses certified non-structural G1/G2 tangent edges and certified G1/G2 parametric seams in REMOVED mode.
 */
export function shouldRenderInTechnicalView(
  edge: TangentEdgeMetadata,
  mode: TangentDisplayMode
): boolean {
  if (!edge.classificationCertified || edge.visibility === 'UNCERTAIN') {
    return true;
  }
  if (edge.isSilhouette || edge.isTrueGeometricBoundary) {
    return true;
  }
  if (edge.geometryRole === 'SHARP_EDGE' || edge.geometryRole === 'SECTION_EDGE') {
    return true;
  }
  if (
    edge.geometryRole === 'SEAM_EDGE' &&
    (edge.continuity === 'G1' || edge.continuity === 'G2') &&
    mode === 'REMOVED'
  ) {
    return false;
  }
  return shouldRenderTangentEdge(edge, mode);
}

/**
 * Maps independent (geometryRole, visibility, continuity) metadata + display mode
 * to a pure RenderingStyle without mutating geometric meaning.
 */
export function resolveRenderingStyle(
  edge: TangentEdgeMetadata,
  mode: TangentDisplayMode = DEFAULT_TANGENT_DISPLAY_MODE
): RenderingStyle {
  if (!shouldRenderTangentEdge(edge, mode)) {
    return 'SUPPRESSED';
  }

  if (edge.visibility === 'HIDDEN') {
    if (
      edge.geometryRole === 'TANGENT_EDGE' &&
      edge.classificationCertified &&
      !edge.isSilhouette &&
      !edge.isTrueGeometricBoundary &&
      mode === 'PHANTOM'
    ) {
      return 'PHANTOM';
    }
    return 'DASHED';
  }

  if (
    edge.geometryRole === 'TANGENT_EDGE' &&
    edge.classificationCertified &&
    edge.visibility !== 'UNCERTAIN' &&
    !edge.isSilhouette &&
    !edge.isTrueGeometricBoundary
  ) {
    if (mode === 'PHANTOM') return 'PHANTOM';
    if (mode === 'VISIBLE') return 'THIN_CONTINUOUS';
    return 'SUPPRESSED';
  }

  return 'CONTINUOUS';
}

/**
 * Builds conservative TangentEdgeMetadata for legacy curves/pieces that do not yet carry it.
 * Uncertain or silhouette curves are explicitly protected from tangent suppression.
 */
export function inferTangentEdgeMetadata(input: {
  sourceEdgeId?: string;
  sourceFaceIds?: string[];
  kind?: string;
  semantic?: string;
  visibility?: string;
  uncertainty?: boolean;
  protectedBoundary?: boolean;
  sourceKind?: string;
}): TangentEdgeMetadata {
  const visibility: VisibilityState =
    input.uncertainty || input.visibility === 'UNCERTAIN'
      ? 'UNCERTAIN'
      : input.visibility === 'HIDDEN'
        ? 'HIDDEN'
        : 'VISIBLE';

  const isSilhouette =
    input.kind === 'OUTLINE' ||
    input.semantic === 'OUTLINE' ||
    input.sourceKind === 'SILHOUETTE';

  let geometryRole: GeometryRole = 'SHARP_EDGE';
  let continuity: TangentEdgeMetadata['continuity'] = 'G0';
  let classificationCertified = true;
  let isTrueGeometricBoundary = Boolean(input.protectedBoundary);

  if (input.kind === 'CUT' || input.semantic === 'SECTION_CUT' || input.sourceKind === 'CUT') {
    geometryRole = 'SECTION_EDGE';
    isTrueGeometricBoundary = true;
  } else if (isSilhouette) {
    geometryRole = 'SILHOUETTE';
    continuity = 'UNKNOWN';
    isTrueGeometricBoundary = true;
  } else if (input.semantic === 'PARAMETRIC_SEAM') {
    geometryRole = 'SEAM_EDGE';
    continuity = 'UNKNOWN';
    classificationCertified = false;
  } else if (
    input.kind === 'TANGENT_FILLET' ||
    input.semantic === 'FILLET_BOUNDARY' ||
    input.semantic === 'SMOOTH_TRANSITION'
  ) {
    geometryRole = 'TANGENT_EDGE';
    continuity = 'G1';
    classificationCertified = !input.uncertainty;
    isTrueGeometricBoundary = Boolean(input.protectedBoundary);
  } else if (input.kind === 'SHARP' || input.semantic === 'SHARP') {
    geometryRole = 'SHARP_EDGE';
    continuity = 'G0';
    isTrueGeometricBoundary = true;
  } else {
    geometryRole = 'INTERSECTION_CURVE';
    continuity = 'UNKNOWN';
    classificationCertified = false;
  }

  return {
    ...(input.sourceEdgeId ? { sourceEdgeId: input.sourceEdgeId } : {}),
    sourceFaceIds: input.sourceFaceIds ?? [],
    geometryRole,
    visibility,
    continuity,
    classificationCertified,
    isSilhouette,
    isTrueGeometricBoundary,
  };
}
