import type { ProjectionTolerances } from './tolerances.ts';

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export type Bounds6 = [number, number, number, number, number, number];
export type Interval = [number, number];
export type ViewKind = 'FRONT' | 'REAR' | 'RIGHT' | 'LEFT' | 'TOP' | 'BOTTOM';

export const VIEW_KINDS: readonly ViewKind[] = [
  'FRONT',
  'REAR',
  'RIGHT',
  'LEFT',
  'TOP',
  'BOTTOM',
];

export type BackendKind = 'SOLIDCORE' | 'OCCT' | 'MESH';
export type EffectiveBackendKind = BackendKind | 'MIXED';
export type Visibility = 'VISIBLE' | 'HIDDEN' | 'UNCERTAIN';
export type Semantic =
  | 'OUTLINE'
  | 'SHARP'
  | 'FILLET_BOUNDARY'
  | 'SMOOTH_TRANSITION'
  | 'PARAMETRIC_SEAM'
  | 'SECTION_CUT'
  | 'MESH_INTERNAL_EDGE'
  | 'MESH_ARTIFACT';

export type Accuracy =
  | { kind: 'ANALYTIC' }
  | { kind: 'BOUNDED'; maxDeviationMm: number }
  | { kind: 'SAMPLED'; maxObservedDeviationMm?: number }
  | { kind: 'UNKNOWN'; reason: string };

export type Curve2D =
  | { kind: 'LINE'; a: Vec2; b: Vec2 }
  | { kind: 'CIRCLE'; center: Vec2; radius: number }
  | { kind: 'ARC'; center: Vec2; radius: number; start: number; sweep: number }
  | { kind: 'ELLIPTIC_ARC'; center: Vec2; a: Vec2; b: Vec2; start: number; sweep: number }
  | { kind: 'RATIONAL_CONIC'; a: Vec2; control: Vec2; b: Vec2; weight: number }
  | {
      kind: 'BSPLINE';
      degree: number;
      knots: number[];
      control: Vec2[];
      weights?: number[];
      domain: Interval;
      periodic: boolean;
      closed?: boolean;
    }
  | { kind: 'POLYLINE'; points: Vec2[]; closed: boolean };

export interface SourceRef {
  modelId: string;
  bodyId: string;
  placementId: string;
  edgeId?: string;
  faceIds: string[];
  featureIds: string[];
  sourceKind: 'EDGE' | 'SILHOUETTE' | 'CUT' | 'MESH';
  sourceParameter?: Interval;
  unresolvedReason?: string;
}

export interface CoverageInterval {
  span: Interval;
  state: 'UNIQUE' | 'PARTIAL' | 'COVERED';
  by: string[];
  reason?: string;
}

export interface ProjectedPiece {
  id: string;
  trackId: string;
  source: SourceRef;
  sourceRefs?: SourceRef[];
  parameterMap?: {
    source: Interval;
    output: Interval;
    reversed?: boolean;
  };
  geometry: Curve2D[];
  visibility: Visibility;
  semantic: Semantic;
  coverage: {
    state: 'UNIQUE' | 'PARTIAL' | 'COVERED';
    by: string[];
  };
  coverageIntervals?: CoverageInterval[];
  accuracy: Accuracy;
  geometryBackend: BackendKind;
  visibilityBackend: BackendKind;
  visibilityEvidence?: string;
  protectedBoundary: boolean;
  protectedOpening: boolean;
  lengthMm: number;
  hlrTag?: string;
  tangentMeta?: import('./nextgen/tangentPolicy.ts').TangentEdgeMetadata;
  renderingStyle?: import('./nextgen/tangentPolicy.ts').RenderingStyle;
}

export type ValidationStatus = 'NOT_RUN' | 'PASS' | 'FAIL' | 'INCONCLUSIVE';

export interface ProjectionQuality {
  backend: EffectiveBackendKind;
  geometryBackend: EffectiveBackendKind;
  visibilityBackend: EffectiveBackendKind;
  engineVersion: string;
  mode: 'EXACT_FIRST' | 'PREVIEW' | 'FALLBACK';
  analyticPieces: number;
  boundedPieces: number;
  sampledPieces: number;
  uncertainPieces: number;
  fallbackReasons: string[];
  unsupportedFaces: string[];
  validationStatus: ValidationStatus;
  validated: boolean;
}

export interface StageEvent {
  sourceRefId: string;
  operation: 'KEEP' | 'SPLIT' | 'MERGE' | 'OMIT' | 'SUPPRESS' | 'PROMOTE';
  ruleId: string;
  domainBefore?: Interval;
  domainAfter?: Interval;
  toleranceMm?: number;
  evidence: string;
  outcome: 'OK' | 'WARN' | 'FAIL';
}

export type StageName =
  | 'A_CANDIDATES'
  | 'B_HLR_RAW'
  | 'C_COVERAGE'
  | 'D_CLASSIFICATION'
  | 'E_DRAFTING_SCENE'
  | 'F_EXPORT_DECODED';

export interface StageSnapshot {
  stage: StageName;
  curveCount: number;
  pieceCount: number;
  totalLengthMm: number;
  events: StageEvent[];
  angularCoverageByFeature?: Record<string, number>;
}

export type BackendHealthStatus = 'READY' | 'DEGRADED' | 'UNAVAILABLE';

export interface HealthResponse {
  status: BackendHealthStatus;
  engine_version: string;
  kernel: {
    active: BackendKind;
    occt: {
      status: BackendHealthStatus;
      version: string;
      workers_total: number;
      workers_busy: number;
      queue_depth: number;
    };
    solidcore: {
      status: 'UNAVAILABLE';
      reason: string;
    };
    solidcraft_ts?: {
      status: BackendHealthStatus;
      version: string;
      mode: 'TS_PORT_SOLUTION_B';
      reason: string;
    };
    mesh: {
      status: 'READY';
    };
  };
  limits: {
    maxStepBytes: number;
    maxFaces: number;
    workerTimeoutMs: number;
  };
}

export interface TeachingFrame {
  origin: Vec3;
  x_axis: Vec3;
  y_axis: Vec3;
  z_axis: Vec3;
}

export interface ViewFrame {
  origin: Vec3;
  right: Vec3;
  up: Vec3;
  view_direction: Vec3;
}

export interface MeshFaceInfo {
  id: number;
  first_triangle: number;
  triangle_count: number;
  planar_normal: Vec3 | null;
  surface_type?: 'plane' | 'cylinder' | 'cone' | 'sphere' | 'torus' | 'bspline' | 'other';
  is_cap?: boolean;
  face_center?: Vec3;
  face_normal_unstable?: boolean;
}

export interface CustomProjectionFrame {
  sourceFaceId: number | null;
  surfaceType?: MeshFaceInfo['surface_type'];
  origin: Vec3;
  normal: Vec3;
  xAxis: Vec3;
  yAxis: Vec3;
  zAxis: Vec3;
  rotationDeg: number;
  inverted: boolean;
  projectionConvention: 'FIRST_ANGLE' | 'THIRD_ANGLE';
  isUnstable?: boolean;
  warning?: string;
}

export type ViewClassification =
  | 'CANONICAL_VIEW'
  | 'CUSTOM_FACE_VIEW'
  | 'AUXILIARY_VIEW'
  | 'AUTO_SUGGESTED_VIEW';

export interface ProjectionPlane {
  id: string;
  origin: Vec3;
  normal: Vec3;
  xAxis: Vec3;
  yAxis: Vec3;
}

export interface ConcurrentPlaneProjection {
  id: string;
  parentViewId: string;
  parentPlane: ProjectionPlane;
  auxiliaryPlane: ProjectionPlane;
  intersectionAxis: {
    point: Vec3;
    direction: Vec3;
  };
  foldAngleDeg: number;
  projectionScale: number;
}

export type SectionMode = 'FULL';

export interface SectionConfiguration {
  mode: SectionMode;
  view: ViewKind;
  offsetMm?: number;
  label?: string;
  origin?: Vec3;
  normal?: Vec3;
  axes?: [Vec3, Vec3];
  referenceFrameId?: string;
}

export type FeatureCoherenceState =
  | 'GEOMETRY_PRESENT'
  | 'GEOMETRY_VISIBLE'
  | 'GEOMETRY_HIDDEN'
  | 'GEOMETRY_OCCLUDED'
  | 'GEOMETRY_NOT_PROJECTED_AS_EDGE';

export interface FeatureCoherenceRecord {
  featureId: string;
  view: ViewKind;
  state: FeatureCoherenceState;
  evidence: string;
}

export interface OppositeViewPairReport {
  pair: string;
  viewA: ViewKind;
  viewB: ViewKind;
  bboxWidthResidualMm: number;
  bboxHeightResidualMm: number;
  centerAligned: boolean;
  curveCountA: number;
  curveCountB: number;
  sharedFeatureIds: string[];
  asymmetricFeatureIds: string[];
  passed: boolean;
  warnings: string[];
}

export interface OrientationCandidate {
  id: string;
  label: string;
  rationale: string;
  front: Vec3;
  up: Vec3;
  origin: Vec3;
  isCanonical: boolean;
  classification?: ViewClassification;
  score: number;
  tags: string[];
}

export interface MeshData {
  coordinate_frame: 'TEACHING_FRAME';
  units: 'mm';
  positions: number[];
  indices: number[];
  faces: MeshFaceInfo[];
  bounds: Bounds6;
  deflection_mm: number;
}

export type CurvePrimitive =
  | { type: 'circle'; center: Vec2; radius: number }
  | { type: 'arc'; center: Vec2; radius: number; startAngle: number; endAngle: number; ccw: boolean }
  | {
      type: 'ellipse';
      center: Vec2;
      rx: number;
      ry: number;
      rotation: number;
      startAngle: number;
      endAngle: number;
      ccw: boolean;
      isFull: boolean;
    }
  | { type: 'spline'; closed: boolean };

export type CurveSemanticCategory =
  | 'SILHOUETTE'
  | 'SHARP_EDGE'
  | 'TANGENT_FILLET'
  | 'SECTION_CUT'
  | 'HIDDEN_EDGE';

export interface CurveProvenance {
  curveId: string;
  sourceEdgeId?: number;
  sourceFaceIds: number[];
  featureId?: string;
  featureIds?: string[];
  featureKind?: string;
  ownershipConfidence?: number;
  certifiedOwnership?: boolean;
  semanticCategory: CurveSemanticCategory;
  parametricRange?: [number, number];
  arcLengthMm: number;
  coincidenceState: 'unique' | 'merged' | 'split_resolved';
  suppressedBy?: string[];
  suppressionReason?: string;
  nextGenSemantic?: import('./nextgen/types.ts').SemanticCurveClass;
  carrierKind?: import('./nextgen/types.ts').CurveCarrierKind;
}

export interface FeatureRelationship {
  kind: 'COAXIAL' | 'STEP' | 'TANGENT' | 'CONCENTRIC' | 'PATTERN_MEMBER';
  targetFeatureId: string;
}

export interface FeatureRecord {
  id: string;
  kind:
    | 'cylinder'
    | 'cone'
    | 'fillet'
    | 'rib'
    | 'slot_keyway'
    | 'flange'
    | 'sphere'
    | 'torus'
    | 'bspline'
    | 'planar'
    | 'chamfer'
    | 'pocket'
    | 'slot'
    | 'boss'
    | 'hole'
    | 'pattern';
  faceIds: number[];
  sourceEdges?: number[];
  bodyId?: string;
  axisPoint?: Vec3;
  axisDir?: Vec3;
  radius?: number;
  sMin?: number;
  sMax?: number;
  isFull?: boolean;
  isBore?: boolean;
  isInterrupted?: boolean;
  sweepRad?: number;
  axialGroupId?: string;
  supportFaceIds?: number[];
  featureParameters?: Record<string, number | string | boolean>;
  relationships?: FeatureRelationship[];
  confidence: number;
  sourceEvidence?: 'OCCT_BREP' | 'MESH_FIT';
}

export interface AxialGroupRecord {
  id: string;
  axisPoint: Vec3;
  axisDir: Vec3;
  featureIds: string[];
  physicalCount: number;
  hasAirGap: boolean;
  maxGapMm: number;
  radius?: number;
  isBore: boolean;
}

export interface PatternRecord {
  id: string;
  kind: 'CIRCULAR' | 'RECTANGULAR' | 'UNCERTAIN';
  center: Vec2;
  radius?: number;
  memberFeatureIds: string[];
  memberAxialGroupIds: string[];
  memberCenters: Vec2[];
  residualMm: number;
  evidence: string[];
  confidence: number;
}

export interface RuleDiagnosticRecord {
  ruleId: string;
  view: string;
  targetId: string;
  operation: string;
  residualOrTolerance: string;
  outcome: 'OK' | 'FAIL' | 'DA_VERIFICARE';
  reason: string;
  fallback?: string;
}

export interface CrossViewCheckItem {
  pair: string;
  metric: string;
  expected: number;
  actual: number;
  residual: number;
  tolerance: number;
  passed: boolean;
}

export interface CrossViewValidationResult {
  passed: boolean;
  checks: CrossViewCheckItem[];
  diagnostics: RuleDiagnosticRecord[];
  oppositeViewReports?: OppositeViewPairReport[];
  featureCoherence?: FeatureCoherenceRecord[];
}

export interface CurveData {
  points: Vec2[];
  kind: 'SHARP' | 'OUTLINE' | 'CUT' | 'TANGENT_FILLET';
  visibility: 'VISIBLE' | 'HIDDEN';
  uncertainty?: boolean;
  primitive?: CurvePrimitive;
  provenance?: CurveProvenance;
  piece?: ProjectedPiece;
  tangentMeta?: import('./nextgen/tangentPolicy.ts').TangentEdgeMetadata;
  renderingStyle?: import('./nextgen/tangentPolicy.ts').RenderingStyle;
}

export interface DraftEntityData {
  kind: 'CENTERLINE' | 'CENTERMARK' | 'PITCH_CIRCLE' | 'SYMMETRY_AXIS' | 'HATCH';
  points: Vec2[];
  sources: string[];
  primitive?: CurvePrimitive;
  scope?: 'global_symmetry' | 'visible_feature' | 'hidden_feature' | 'section_feature';
  axialGroupId?: string;
  physicalCount?: number;
  constraints?: Vec2[];
  secondaryMultiHub?: boolean;
  clipped?: boolean;
}

export interface CuttingAnnotation {
  kind: 'CUTTING_PLANE';
  points: [Vec2, Vec2];
  direction: Vec2;
  label: string;
  section_view: ViewKind;
  depth_mm: number;
}

export interface WireView {
  name: string;
  frame: ViewFrame;
  curves: CurveData[];
  drafting: DraftEntityData[];
  hatching: DraftEntityData[];
  section: boolean;
  section_mode?: SectionMode;
  source_view?: string;
  quality?: 'exact' | 'preview';
  annotations?: CuttingAnnotation[];
  cut_segments?: Array<{ a: Vec2; b: Vec2; bodyId: number }>;
  rib_exclude_polys?: Vec2[][];
  classification?: ViewClassification;
  auxiliary_metadata?: {
    parentViewId: string;
    planeId: string;
    intersectionAxis: { point: Vec3; direction: Vec3 };
    foldAngleDeg: number;
    projectionScale: number;
  };
  section_validation?: {
    isSolidValid: boolean;
    capFacesCount: number;
    bodyCount: number;
    warnings: string[];
  };
  metrics: Record<string, number>;
  provenance: string[][];
  curve_provenance?: CurveProvenance[];
  pieces?: ProjectedPiece[];
  quality_report?: ProjectionQuality;
  validation_status?: ValidationStatus;
  stage_trace?: StageSnapshot[];
  patterns?: PatternRecord[];
  features?: FeatureRecord[];
  axial_groups?: AxialGroupRecord[];
  tolerances?: ProjectionTolerances;
  diagnostics?: RuleDiagnosticRecord[];
  orientation_ref?: { source: string; teaching_frame: TeachingFrame; custom_frame?: CustomProjectionFrame };
  section_topology?: {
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
  quality_score?: import('./nextgen/types.ts').ViewQualityScore;
  visibility_report?: import('./nextgen/types.ts').VisibilityGraphReport;
  explain_records?: import('./nextgen/types.ts').CurveExplainRecord[];
  duplicate_count?: number;
  unresolved_overlaps_count?: number;
  ownership_coverage?: number;
  uncertified_curves_count?: number;
  evidence_diagnostics?: import('./geometry/projectionEvidence.ts').ViewDiagnosticsReport;
  level1_hash?: string;
  tolerance_policy_summary?: string;
  canonical_view?: import('./geometry/canonicalViews.ts').CanonicalViewDefinition;
}

export interface FacePose {
  name: string;
  center: Vec3;
  right: Vec3;
  up: Vec3;
  normal: Vec3;
  width: number;
  height: number;
  parent: string | null;
}

export interface BoxAnimation {
  coordinate_frame: 'TEACHING_FRAME';
  units: 'mm';
  center: Vec3;
  half_extents: Vec3;
  rear_parent: 'LEFT' | 'RIGHT';
  frames: Array<Record<string, FacePose>>;
}

export interface Stroke {
  points: Vec2[];
  kind: string;
  visibility: string;
  primitive?: CurvePrimitive;
  exactCurve?: Curve2D;
  constraints?: Vec2[];
  secondaryMultiHub?: boolean;
  explainId?: string;
  semanticClass?: import('./nextgen/types.ts').SemanticCurveClass;
  geometryRole?: import('./nextgen/tangentPolicy.ts').GeometryRole;
  renderingStyle?: import('./nextgen/tangentPolicy.ts').RenderingStyle;
  tangentMeta?: import('./nextgen/tangentPolicy.ts').TangentEdgeMetadata;
}

export interface FaceProjection {
  view: string;
  coordinate_frame: 'FACE_LOCAL';
  units: 'mm';
  scale: number;
  origin_offset: Vec2;
  width: number;
  height: number;
  bounds: [number, number, number, number] | null;
  strokes: Stroke[];
}

export interface SheetMetadata {
  title?: string;
  drawingNumber?: string;
  studentName?: string;
  institution?: string;
  date?: string;
  status?: string;
}

export interface SheetOptions {
  artifacts?: Array<'svg' | 'pdf'>;
  views?: string[];
  format?: 'A3' | 'A4';
  scale?: 'fit' | number;
  fit_candidates?: number[];
  show_hidden?: boolean;
  show_centers?: boolean;
  show_hatch?: boolean;
  tangent_mode?: import('./nextgen/tangentPolicy.ts').TangentDisplayMode;
  render_profile?: 'diagnostic' | 'technical' | 'didactic';
  hidden_by_view?: Record<string, boolean>;
  section_replacements?: Record<string, string>;
  metadata?: SheetMetadata;
  enforce_quality_gate?: boolean;
  auto_export?: boolean;
  force_export?: boolean;
}

export interface SheetExportResult {
  svg: string;
  pdf_base64: string;
  scale: number;
  width_mm: number;
  height_mm: number;
  profile: string;
  render_profile?: 'diagnostic' | 'technical' | 'didactic';
  tangent_mode?: import('./nextgen/tangentPolicy.ts').TangentDisplayMode;
  views: string[];
  options: SheetOptions;
  svg_audit_passed?: boolean;
  pdf_audit_passed?: boolean;
}

export interface PreparedModel {
  modelId: string;
  backend: BackendKind;
  handle: string;
  units: 'mm';
  bodyIds: string[];
  featureRecords: FeatureRecord[];
  exactBounds: Bounds6;
  unsupportedFaces: string[];
  importWarnings: string[];
}

export class ApiV2Error extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
  toWire() {
    return { api_version: 'v2' as const, code: this.code, message: this.message };
  }
}
