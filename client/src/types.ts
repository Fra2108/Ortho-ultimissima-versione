export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export type Bounds6 = [number, number, number, number, number, number];
export type ViewKind = 'FRONT' | 'REAR' | 'RIGHT' | 'LEFT' | 'TOP' | 'BOTTOM';
export type AppMode = 'model3d' | 'box' | 'sheet' | 'export';

export interface SampleModel {
  id: string;
  filename: string;
  orientation: {
    front: Vec3;
    up: Vec3;
    origin: Vec3;
  };
  sections?: Array<{ view: ViewKind; offset_mm?: number; label?: string }>;
  views?: ViewKind[];
  scale?: number;
}

export interface CadPayload {
  format: 'STEP';
  filename: string;
  data_base64: string;
}

export type CameraProjectionMode = 'perspective' | 'orthographic';
export type CameraPreset = 'isometric' | 'front' | 'top' | 'right' | 'left';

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

export interface AuxiliaryPlaneSpec {
  id: string;
  parent_view_id: ViewKind;
  tilt_angle_deg: number;
  normal?: Vec3;
  origin?: Vec3;
  inverted: boolean;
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

export interface MeshFaceInfo {
  id: number;
  first_triangle: number;
  triangle_count: number;
  planar_normal: Vec3 | null;
  surface_type?: string;
  face_center?: Vec3;
  face_normal_unstable?: boolean;
  is_cap?: boolean;
}

export interface CustomProjectionFrame {
  sourceFaceId: number;
  surfaceType: string;
  origin: Vec3;
  normal: Vec3;
  xAxis: Vec3;
  yAxis: Vec3;
  zAxis: Vec3;
  rotationDeg: number;
  inverted: boolean;
  unstableNormal?: boolean;
}

export interface SelectedFacePreview {
  faceId: number;
  surfaceType: string;
  point: Vec3;
  normal: Vec3;
  isCurved: boolean;
  isUnstable: boolean;
  rotationDeg: number;
  inverted: boolean;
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

export type BackendKind = 'SOLIDCORE' | 'OCCT' | 'MESH';
export type EffectiveBackendKind = BackendKind | 'MIXED';
export type ValidationStatus = 'NOT_RUN' | 'PASS' | 'FAIL' | 'INCONCLUSIVE';

export type Accuracy =
  | { kind: 'ANALYTIC' }
  | { kind: 'BOUNDED'; maxDeviationMm: number }
  | { kind: 'SAMPLED'; maxObservedDeviationMm?: number }
  | { kind: 'UNKNOWN'; reason: string };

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

export type SemanticCurveClass =
  | 'VISIBLE_SHARP_EDGE'
  | 'VISIBLE_OUTLINE'
  | 'VISIBLE_SILHOUETTE'
  | 'VISIBLE_THEORETICAL_INTERSECTION'
  | 'HIDDEN_SHARP_EDGE'
  | 'HIDDEN_SILHOUETTE'
  | 'TANGENT_EDGE'
  | 'TANGENT_FILLET'
  | 'SECTION_CUT'
  | 'AXIS'
  | 'CENTERMARK'
  | 'THEORETICAL_INTERSECTION'
  | 'AUXILIARY_AXIS';

export type CurveCarrierKind = 'LINE' | 'CIRCLE' | 'ARC' | 'ELLIPSE' | 'BSPLINE' | 'POLYLINE';
export type SectionExplorerMode = 'single';
export type SectionMode = 'FULL';

export interface SectionValidationSummary {
  mode: SectionMode;
  isSolidValid: boolean;
  capFacesCount: number;
  bodyCount: number;
  warnings: string[];
}

export type RenderProfile = 'diagnostic' | 'technical' | 'didactic';

export interface CurveExplainRecord {
  id: string;
  view: string;
  sourceEdgeId?: string;
  sourceFaceIds: string[];
  featureId?: string;
  featureIds?: string[];
  featureKind?: string;
  semanticClass: SemanticCurveClass;
  carrierKind: CurveCarrierKind;
  visibility: 'VISIBLE' | 'HIDDEN' | 'AUXILIARY';
  lengthMm: number;
  description: string;
}

export interface FeatureConsistencyWarning {
  code:
    | 'HOLE_MISMATCH'
    | 'CYLINDER_MISMATCH'
    | 'FLANGE_MISMATCH'
    | 'PATTERN_MISMATCH'
    | 'BOSS_MISMATCH'
    | 'FILLET_MISMATCH'
    | 'PRE_PROJECTION_INVALID'
    | 'FEATURE_LOSS';
  severity: 'error' | 'warning';
  view: string;
  featureId: string;
  featureKind: string;
  detail: string;
  phase?: 'pre' | 'post';
}

export interface FeatureConsistencyReport {
  consistent: boolean;
  expectedFeaturesCount: number;
  verifiedFeaturesCount: number;
  warnings: FeatureConsistencyWarning[];
  coverageRatio: number;
  preProjectionWarningsCount?: number;
  postProjectionWarningsCount?: number;
}

export interface ViewQualityScore {
  view: string;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D';
  duplicateCount: number;
  lostFeatureCount: number;
  warningCount: number;
  hiddenConflictCount: number;
  visibilityConflictsCount: number;
  missingOwnershipCount?: number;
  unresolvedOverlapsCount?: number;
  ownershipCoverage?: number;
}

export interface OverallQualityScore {
  overall: number;
  grade: 'A' | 'B' | 'C' | 'D';
  views: ViewQualityScore[];
  summary: string;
}

export type BenchmarkCategory = 'CAT1_BASE' | 'CAT2_TANGENCIES' | 'CAT3_FLANGES' | 'CAT4_INDUSTRIAL';

export interface BenchmarkCaseSpec {
  id: string;
  name: string;
  category: BenchmarkCategory;
  source: 'dataset' | 'synthetic';
  datasetFile?: string;
  notes?: string;
}

export interface BenchmarkCaseResult {
  id: string;
  name: string;
  category: BenchmarkCategory;
  source: 'dataset' | 'synthetic';
  datasetFile?: string;
  passed: boolean;
  overallScore: number;
  viewScores: Record<string, number>;
  featureConsistencyOk: boolean;
  sectionTopologyOk: boolean;
  durationMs: number;
  notes: string;
}

export interface BenchmarkSuiteReport {
  executedAt: string;
  totalCases: number;
  passedCases: number;
  averageScore: number;
  categories: Record<BenchmarkCategory, { total: number; passed: number; avgScore: number }>;
  cases: BenchmarkCaseResult[];
}

export interface CurveData {
  points: Vec2[];
  kind: 'SHARP' | 'OUTLINE' | 'CUT' | 'TANGENT_FILLET';
  visibility: 'VISIBLE' | 'HIDDEN';
  uncertainty?: boolean;
  primitive?: CurvePrimitive;
  provenance?: {
    curveId?: string;
    nextGenSemantic?: SemanticCurveClass;
    carrierKind?: CurveCarrierKind;
  };
}

export interface DraftEntityData {
  kind: 'CENTERLINE' | 'CENTERMARK' | 'PITCH_CIRCLE' | 'SYMMETRY_AXIS' | 'HATCH';
  points: Vec2[];
  sources: string[];
  primitive?: CurvePrimitive;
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
  frame: {
    origin: Vec3;
    right: Vec3;
    up: Vec3;
    view_direction: Vec3;
  };
  curves: CurveData[];
  drafting: DraftEntityData[];
  hatching: DraftEntityData[];
  section: boolean;
  section_mode?: SectionMode;
  section_validation?: SectionValidationSummary;
  classification?: ViewClassification;
  auxiliary_metadata?: {
    parentViewId: string;
    planeId: string;
    intersectionAxis: { point: Vec3; direction: Vec3 };
    foldAngleDeg: number;
    projectionScale: number;
  };
  source_view?: string;
  quality?: 'exact' | 'preview';
  annotations?: CuttingAnnotation[];
  quality_report?: ProjectionQuality;
  validation_status?: ValidationStatus;
  section_topology?: {
    valid: boolean;
    closedLoopsCount: number;
    holeIslandsCount: number;
    hatchConsistent: boolean;
    errorCodes?: Array<'SECTION_OPEN_LOOP' | 'SECTION_SELF_INTERSECTION' | 'SECTION_INVALID_REGION'>;
    warnings: string[];
  };
  quality_score?: ViewQualityScore;
  explain_records?: CurveExplainRecord[];
  evidence_diagnostics?: ViewDiagnosticsReport;
  level1_hash?: string;
  tolerance_policy_summary?: string;
  orientation_ref?: {
    source: string;
    teaching_frame: { origin: Vec3; x_axis: Vec3; y_axis: Vec3; z_axis: Vec3 };
    custom_frame?: CustomProjectionFrame;
  };
  metrics: Record<string, number>;
}

export interface ViewDiagnosticsReport {
  totalLevel1Curves: number;
  visibleCount: number;
  hiddenCount: number;
  uncertainCount: number;
  suppressedCount: number;
  ambiguousCount: number;
  blockedDegradationsCount: number;
  warnings: string[];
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
  explainId?: string;
  semanticClass?: SemanticCurveClass;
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
  title: string;
  drawingNumber: string;
  studentName: string;
  institution: string;
  date: string;
  status: string;
}

export type TangentDisplayMode = 'REMOVED' | 'PHANTOM' | 'VISIBLE';

export interface SheetOptions {
  artifacts?: Array<'svg' | 'pdf'>;
  views?: string[];
  format?: 'A3' | 'A4';
  scale?: 'fit' | number;
  fit_candidates?: number[];
  show_hidden?: boolean;
  show_centers?: boolean;
  show_hatch?: boolean;
  tangent_mode?: TangentDisplayMode;
  render_profile?: RenderProfile;
  hidden_by_view?: Record<string, boolean>;
  section_replacements?: Record<string, string>;
  metadata?: Partial<SheetMetadata>;
}

export interface SheetExportResult {
  svg: string;
  pdf_base64: string;
  scale: number;
  width_mm: number;
  height_mm: number;
  profile: string;
  render_profile?: RenderProfile;
  views: string[];
  tangent_mode?: TangentDisplayMode;
  svg_audit_passed?: boolean;
  pdf_audit_passed?: boolean;
}

export interface JobResult {
  api_version: 'v2';
  engine_version: string;
  model_id: string;
  filename: string;
  teaching_frame: {
    origin: Vec3;
    x_axis: Vec3;
    y_axis: Vec3;
    z_axis: Vec3;
  };
  bounds: Bounds6;
  mesh?: MeshData;
  section_mesh?: MeshData;
  section_preview?: WireView;
  box?: BoxAnimation;
  preview?: WireView;
  face_projections?: Record<string, FaceProjection>;
  views?: WireView[];
  sheet?: SheetExportResult;
  orientation_candidates?: OrientationCandidate[];
  backend?: EffectiveBackendKind;
  effective_backend?: EffectiveBackendKind;
  geometry_accuracy?: Accuracy;
  fallback_reasons?: string[];
  uncertain_piece_count?: number;
  validation_status?: ValidationStatus;
  quality_report?: ProjectionQuality;
  feature_consistency?: FeatureConsistencyReport;
  quality_scores?: OverallQualityScore;
  explain_map?: Record<string, CurveExplainRecord>;
  ownership_graph?: {
    modelId: string;
    totalFeatures: number;
    linkedFeatures: number;
    ownershipCoverageRatio: number;
    certifiedOwnershipCoverage?: number;
    uncertifiedCurveCount?: number;
  };
  timings?: Record<string, number>;
}

export interface OrientationState {
  plane?: 'XY' | 'XZ' | 'YZ';
  front?: Vec3;
  up?: Vec3;
  origin?: Vec3;
  custom_frame?: CustomProjectionFrame;
  rotations: Array<{ axis: 'X' | 'Y' | 'Z'; turn: 1 | -1 }>;
}
