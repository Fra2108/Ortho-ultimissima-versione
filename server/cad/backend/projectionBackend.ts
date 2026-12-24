import type {
  Accuracy,
  AxialGroupRecord,
  BackendHealthStatus,
  BackendKind,
  Bounds6,
  CurveData,
  DraftEntityData,
  EffectiveBackendKind,
  FeatureRecord,
  MeshData,
  ProjectedPiece,
  ProjectionQuality,
  RuleDiagnosticRecord,
  StageSnapshot,
  TeachingFrame,
  ValidationStatus,
  Vec2,
  Vec3,
  ViewFrame,
} from '../types.ts';
import type { RawMesh } from '../stepLoader.ts';
import type { ProjectionTolerances } from '../tolerances.ts';
import type { RelevanceMode } from '../relevance.ts';

export interface SourceEdgeDescriptor {
  edgeId: number;
  faceIds: number[];
  p0: Vec3;
  p1: Vec3;
  pMid: Vec3;
  curveType: string;
  continuity?: 'G0' | 'G1' | 'G2' | 'UNKNOWN';
  adjacentSurfaceTypes?: string[];
  isSeamEdge?: boolean;
  classificationCertified?: boolean;
  maxNormalAngleDeg?: number;
  curvatureJumpRel?: number;
}

export interface CutPolygon2D {
  outer: Vec2[];
  holes: Vec2[][];
  bodyId: number;
}

export interface BackendImportResult {
  handleId: string;
  rawMesh: RawMesh;
  bounds: Bounds6;
  units: 'mm';
  sourceUnitDetected: string;
  featureRecords: FeatureRecord[];
  unsupportedFaces: number[];
  bodyCount: number;
  edgeIndex: SourceEdgeDescriptor[];
  importDurationMs: number;
  backendKind: BackendKind;
}

export interface BackendPrepareResult {
  handleId: string;
  edgeCount: number;
  faceCount: number;
  durationMs: number;
}

export interface BackendProjectOptions {
  withDrafting?: boolean;
  quality?: 'exact' | 'preview';
  relevance?: RelevanceMode;
  highPrecisionFrame?: boolean;
  blockerTris?: Array<[Vec3, Vec3, Vec3]>;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface BackendProjectResult {
  pieces: ProjectedPiece[];
  legacyCurves: CurveData[];
  stages: StageSnapshot[];
  durationMs: number;
  effectiveBackend: EffectiveBackendKind;
  accuracy: Accuracy;
  fallbackReasons: string[];
  drafting?: DraftEntityData[];
  diagnostics?: RuleDiagnosticRecord[];
  qualityReport?: ProjectionQuality;
  validationStatus?: ValidationStatus;
  features?: FeatureRecord[];
  axialGroups?: AxialGroupRecord[];
  omittedCounts?: { omitted: number; omittedVis: number; omittedHid: number };
  visibilityReport?: import('../nextgen/types.ts').VisibilityGraphReport;
  duplicateCount?: number;
  unresolvedOverlapsCount?: number;
  ownershipCoverage?: number;
  uncertifiedCurvesCount?: number;
  edgeIndex?: SourceEdgeDescriptor[];
  evidenceDiagnostics?: import('../geometry/projectionEvidence.ts').ViewDiagnosticsReport;
  level1Hash?: string;
  tolerancePolicySummary?: string;
  canonicalView?: import('../geometry/canonicalViews.ts').CanonicalViewDefinition;
  technicalRepresentation?: import('../geometry/projectionEvidence.ts').TechnicalViewRepresentation;
}

export interface BackendSectionOptions {
  relevance?: RelevanceMode;
  highPrecisionFrame?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface BackendSectionResult {
  cutHandleId?: string;
  sectionMesh: MeshData;
  cutPolygons2D: CutPolygon2D[];
  cutSegments2D: Array<{ a: Vec2; b: Vec2; bodyId: number }>;
  sectionValidation?: {
    isSolidValid: boolean;
    capFacesCount: number;
    bodyCount: number;
    warnings: string[];
  };
  pieces: ProjectedPiece[];
  legacyCurves: CurveData[];
  stages?: StageSnapshot[];
  durationMs: number;
  effectiveBackend: EffectiveBackendKind;
  accuracy: Accuracy;
  fallbackReasons: string[];
  drafting?: DraftEntityData[];
  hatching?: DraftEntityData[];
  ribExcludePolys?: Vec2[][];
  diagnostics?: RuleDiagnosticRecord[];
  qualityReport?: ProjectionQuality;
  validationStatus?: ValidationStatus;
  features?: FeatureRecord[];
  axialGroups?: AxialGroupRecord[];
  omittedCount?: number;
  sectionTopology?: {
    valid: boolean;
    closedLoopsCount: number;
    holeIslandsCount: number;
    nestedLoopsCount?: number;
    islandCount?: number;
    nestedValid?: boolean;
    hatchConsistent: boolean;
    errorCodes?: Array<'SECTION_OPEN_LOOP' | 'SECTION_SELF_INTERSECTION' | 'SECTION_INVALID_REGION'>;
    warnings: string[];
  };
  evidenceDiagnostics?: import('../geometry/projectionEvidence.ts').ViewDiagnosticsReport;
  level1Hash?: string;
  tolerancePolicySummary?: string;
  canonicalView?: import('../geometry/canonicalViews.ts').CanonicalViewDefinition;
  technicalRepresentation?: import('../geometry/projectionEvidence.ts').TechnicalViewRepresentation;
  concurrentSection?: {
    definition: import('../types.ts').ConcurrentSectionDefinition;
    qa: import('../types.ts').ConcurrentSectionQaReport;
    foldAxisLine?: [Vec2, Vec2];
  };
}

export interface BackendStats {
  activeWorkers: number;
  queuedTasks: number;
  completedTasks: number;
  failedTasks: number;
  cancelledTasks: number;
  loadedHandles: number;
  peakRssBytes: number;
}

export interface ProjectionBackend {
  readonly kind: BackendKind;
  readonly version: string;
  importStep(
    stepBytes: Uint8Array,
    filename: string,
    opts?: { signal?: AbortSignal; timeoutMs?: number; deflectionMm?: number }
  ): Promise<BackendImportResult>;
  prepare(handleId: string, opts?: { signal?: AbortSignal; timeoutMs?: number }): Promise<BackendPrepareResult>;
  project(
    handleId: string,
    vf: ViewFrame,
    viewName: string,
    tol: ProjectionTolerances,
    opts?: BackendProjectOptions
  ): Promise<BackendProjectResult>;
  section(
    handleId: string,
    teaching: TeachingFrame,
    vf: ViewFrame,
    offsetMm: number,
    tol: ProjectionTolerances,
    opts?: BackendSectionOptions
  ): Promise<BackendSectionResult>;
  concurrentSection?(
    handleId: string,
    teaching: TeachingFrame,
    vf: ViewFrame,
    definition: import('../types.ts').ConcurrentSectionDefinition,
    tol: ProjectionTolerances,
    opts?: BackendSectionOptions
  ): Promise<BackendSectionResult>;
  concurrentSectorCut?(
    handleId: string,
    teaching: TeachingFrame,
    params: {
      originWorld: Vec3;
      axisDirWorld: Vec3;
      h1World: Vec3;
      h2World: Vec3;
      removedSector: 'MINOR' | 'MAJOR';
      includeRemovedMesh?: boolean;
      deflectionMm?: number;
    },
    opts?: { signal?: AbortSignal; timeoutMs?: number }
  ): Promise<{
    keptMesh: MeshData;
    removedMesh?: MeshData;
    totalVolumeMm3: number;
    keptVolumeMm3: number;
    removedVolumeMm3: number;
    volumeResidualMm3: number;
    isSolidValid: boolean;
    method: 'BREP_GPROP' | 'SIGNED_TETRA';
    warnings: string[];
  }>;
  displayMesh(
    handleId: string,
    teaching: TeachingFrame,
    opts?: { deflectionMm?: number; signal?: AbortSignal }
  ): Promise<MeshData>;
  release(handleId: string): Promise<void>;
  health(): Promise<BackendHealthStatus>;
  getStats(): BackendStats;
}
