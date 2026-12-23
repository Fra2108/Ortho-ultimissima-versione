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

export type AuxiliaryDisplayMode = 'FULL' | 'PARTIAL';

export type AuxiliaryPlacementMode = 'ALIGNED' | 'FREE';

export type AuxiliaryBreakLineStyle = 'FREEHAND' | 'ZIGZAG';

export interface AuxiliaryFoldTransform2D {
  /** Intersection axis projected into parent view 2D coordinates (unit vector). */
  hingeDir2DInParent: Vec2;
  /** Direction toward the auxiliary observer projected into parent view 2D coordinates (unit vector). */
  observerDir2DInParent: Vec2;
  /** Sheet unfolding direction in First-Angle projection (opposite to observerDir2DInParent). */
  unfoldDir2DInParent: Vec2;
  /** Exact angle of the hinge axis in parent view 2D coordinates (rad). */
  alignedAngleRad: number;
  /** Right-handedness determinant check (must be +1). */
  determinant: number;
  isDeterministic: true;
}

export interface AuxiliaryHoleCheck {
  featureId: string;
  axisAngleDeg: number;
  expectedShape: 'CIRCLE' | 'ELLIPSE';
}

export interface AuxiliaryTrueSizeReport {
  verified: boolean;
  maxDistanceErrorMm: number;
  samplePairsChecked: number;
  planeParallelToAux: boolean;
  holeChecks: AuxiliaryHoleCheck[];
  warnings: string[];
}

export interface AuxiliaryViewingArrow {
  kind: 'AUX_VIEW_ARROW';
  auxiliaryViewId: string;
  letter: string;
  displayLabel: string;
  /** Anchor point near the inclined face projected on the parent view (model mm). */
  anchor: Vec2;
  /** Unit vector in parent 2D pointing along the line of sight (from observer toward face). */
  direction: Vec2;
  /** Origin point of the arrow tail (model mm). */
  tail: Vec2;
  /** Arrow tip point (model mm). */
  tip: Vec2;
}

export interface PartialViewProtectedFeature {
  id: string;
  kind: 'CIRCLE' | 'HOLE' | 'U_OPENING' | 'SLOT' | 'FILLET' | 'FUNCTIONAL_EDGE';
  bounds2D: [number, number, number, number];
  status: 'PRESERVED' | 'EXPANDED_BOUNDARY' | 'CUT_WARNING';
  detail?: string;
}

export interface PartialViewBoundary {
  region: [number, number, number, number];
  upperBoundary: [Vec2, Vec2];
  lowerBoundary: [Vec2, Vec2];
  leftBoundary: [Vec2, Vec2];
  rightBoundary: [Vec2, Vec2];
  interruptedSides: { left: boolean; right: boolean; bottom: boolean; top: boolean };
  protectedFeatures: PartialViewProtectedFeature[];
  coordinateFrame: ViewFrame;
  marginMm: number;
  expandedForProtection?: boolean;
  warnings: string[];
}

export interface ParentViewCandidate {
  id: ViewKind;
  frame: ViewFrame;
  /** Fraction (0..1) of the target face visible (unoccluded) from this view. */
  visibilityRatio?: number;
  /** Whether the face is occluded completely in this view. */
  occluded?: boolean;
  /** Relative clarity of the inclined edge / silhouette (0..1). */
  edgeClarity?: number;
  /** Relative free layout space available around the view for arrow placement (0..1). */
  layoutSpaceScore?: number;
  /** Optional 2D projected face center in parent view coordinates (mm). */
  projectedFaceCenter2D?: Vec2;
  /** Whether a clear non-degenerate arrow direction can be represented in this view. */
  arrowRepresentable?: boolean;
}

export interface ParentViewScore {
  viewId: ViewKind;
  edgeOnError: number;
  visibilityScore: number;
  edgeClarityScore: number;
  layoutScore: number;
  arrowRepresentable: boolean;
  totalScore: number;
  rejectedReason?: string;
}

export interface ParentViewSelectionResult {
  selectedViewId: ViewKind;
  isAutomatic: boolean;
  isFallbackCustomReference: boolean;
  selectedEdgeOnError: number;
  reason: string;
  candidates: ParentViewScore[];
  warnings: string[];
}

export interface AuxiliaryDiagnostics {
  parentViewId: string;
  sourceFaceId: string | null;
  faceNormal?: Vec3;
  parentViewNormal?: Vec3;
  edgeOnError?: number;
  auxiliaryNormal: Vec3;
  directionArrow2D?: Vec2;
  intersectionAxis: { origin: Vec3; direction: Vec3 };
  foldAngleDeg: number;
  projectionScale: number;
  displayMode: AuxiliaryDisplayMode;
  placementMode: AuxiliaryPlacementMode;
  sheetRotation?: number;
  clippingRegion?: [number, number, number, number] | null;
  breakLines?: Array<{ side: 'LEFT' | 'RIGHT' | 'TOP' | 'BOTTOM'; style: AuxiliaryBreakLineStyle; pointCount: number }>;
  protectedFeatures?: PartialViewProtectedFeature[];
  parentViewSelection?: ParentViewSelectionResult;
  trueSizeValidation: AuxiliaryTrueSizeReport;
  visibleCurves: number;
  hiddenCurves: number;
  suppressedCurves: number;
  uncertainCurves: number;
  auditStatus: 'PASS' | 'WARN' | 'FAIL';
}

export interface CuttingHalfPlane {
  /** Point on the plane (shares intersectionAxis3D.origin). */
  origin: Vec3;
  /** Unit normal pointing toward the viewer (cut-out side removed). */
  normal: Vec3;
  /** Unit direction from the intersection axis along this half-plane. */
  direction: Vec3;
}

export interface ConcurrentSectionDefinition {
  id: string;
  label: string;
  parentViewId: ViewKind;
  /** Hinge/intersection axis shared by both half-planes. */
  intersectionAxis3D: { origin: Vec3; direction: Vec3 };
  plane1: CuttingHalfPlane;
  plane2: CuttingHalfPlane;
  /** Acute/obtuse dihedral angle between plane1 and plane2 directions (deg, (0, 180)). */
  includedAngleDeg: number;
  /** Angle by which subdomain 2 is rigidly rotated around intersectionAxis3D to align with plane1 (deg). */
  revolveAngleDeg: number;
  /** Projection direction of the unfolded section view (matches plane1 normal / viewing side). */
  projectionDirection: Vec3;
  /** Sign of viewing side (+1 or -1 relative to plane1 right-hand orientation). */
  viewingSide: 1 | -1;
  /** Show thin chain-dot fold axis line in the section view. */
  showFoldAxis?: boolean;
}

export interface ConcurrentSectionQaReport {
  plane1LengthMm: number;
  plane2LengthMm: number;
  totalUnfoldedLengthMm: number;
  expectedTotalLengthMm: number;
  lengthResidualMm: number;
  trueLengthPlane1Ok: boolean;
  trueLengthPlane2Ok: boolean;
  totalLengthOk: boolean;
  cutAreaPlane1Mm2: number;
  cutAreaPlane2Mm2: number;
  hatchPolygonsClosed: boolean;
  hatchAreaMm2: number;
  hatchAreaResidualMm2: number;
  brepAreaVerified: boolean;
  holeHatchViolations: number;
  foldAxisCoincident: boolean;
  status: 'PASS' | 'WARN' | 'FAIL';
  warnings: string[];
}

export interface AuxiliaryViewDefinition {
  id: string;
  displayLabel: string;
  parentViewId: string;
  sourceFaceId?: string;
  auxiliaryFrame: ViewFrame;
  intersectionAxis: {
    origin: Vec3;
    direction: Vec3;
  };
  foldAngleRad: number;
  projectionScale: number;
  displayMode: AuxiliaryDisplayMode;
  placementMode: AuxiliaryPlacementMode;
  showDirectionArrow: boolean;
  showHiddenEdges: boolean;
  breakLineStyle?: AuxiliaryBreakLineStyle;
  partialRegion?: {
    featureIds: string[];
    marginMm: number;
  };
  freeOffsetMm?: Vec2;
  graphicRotationDeg?: number;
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

export type CadDisplayEdgeKind =
  | 'SHARP_CONVEX'
  | 'SHARP_CONCAVE'
  | 'SHARP_UNCLASSIFIED'
  | 'FREE_BOUNDARY'
  | 'TANGENT_G1'
  | 'SMOOTH_G2'
  | 'PERIODIC_SEAM'
  | 'DEGENERATE'
  | 'INTERNAL_SPLIT'
  | 'NON_MANIFOLD'
  | 'UNKNOWN'
  | 'SECTION_BOUNDARY'
  | 'SILHOUETTE';

export type CadDisplayEdgeProvenance =
  | 'OCCT_BREP'
  | 'ANALYTIC_SILHOUETTE'
  | 'MESH_SILHOUETTE'
  | 'MESH_FALLBACK';

export interface CadDisplayEdge3D {
  id: string;
  sourceEdgeId: string;
  sourceFaceIds: number[];
  sourceSolidId: number;
  componentId: number;
  kind: CadDisplayEdgeKind;
  curveType: 'LINE' | 'CIRCLE' | 'ARC' | 'ELLIPSE' | 'BEZIER' | 'BSPLINE' | 'OTHER';
  continuity: 'G0' | 'G1' | 'G2' | 'UNKNOWN';
  parameterRange: [number, number];
  points: Vec3[];
  closed: boolean;
  degenerate: boolean;
  periodicSeam: boolean;
  visibleByDefault: boolean;
  provenance: CadDisplayEdgeProvenance;
  classificationConfidence: 'CERTIFIED' | 'ESTIMATED' | 'UNCERTAIN';
  maxNormalAngleDeg?: number;
  curvatureJumpRel?: number;
}

export interface DisplayGeometryReport {
  backend: 'OCCT_BREP' | 'HYBRID' | 'MESH_FALLBACK' | 'UNAVAILABLE';
  topologicalEdgeCount: number;
  countsByKind: Partial<Record<CadDisplayEdgeKind, number>>;
  displayedStaticEdgeCount: number;
  silhouetteSegmentCount: number;
  extractMs: number;
  classifyMs: number;
  discretizeMs: number;
  warnings: string[];
  fallbackReasons: string[];
}

export type ViewportDisplayMode =
  | 'shaded'
  | 'shaded_edges'
  | 'shaded_edges_tangents'
  | 'wireframe_cad'
  | 'diagnostics';

export interface MeshData {
  coordinate_frame: 'TEACHING_FRAME';
  units: 'mm';
  positions: number[];
  indices: number[];
  faces: MeshFaceInfo[];
  bounds: Bounds6;
  deflection_mm: number;
  display_edges?: CadDisplayEdge3D[];
  display_geometry_report?: DisplayGeometryReport;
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
  swing_deg?: number;
  bent_group_id?: string;
  is_bent_vertex_at_start?: boolean;
  is_bent_vertex_at_end?: boolean;
  show_start_arrow?: boolean;
  show_end_arrow?: boolean;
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
  auxiliary_arrows?: AuxiliaryViewingArrow[];
  break_lines?: Array<{ points: Vec2[]; style: AuxiliaryBreakLineStyle; side?: 'LEFT' | 'RIGHT' | 'TOP' | 'BOTTOM' }>;
  partial_clip_bounds?: [number, number, number, number];
  concurrent_section?: {
    definition: ConcurrentSectionDefinition;
    qa: ConcurrentSectionQaReport;
    foldAxisLine?: [Vec2, Vec2];
  };
  cut_segments?: Array<{ a: Vec2; b: Vec2; bodyId: number }>;
  rib_exclude_polys?: Vec2[][];
  classification?: ViewClassification;
  auxiliary_metadata?: {
    parentViewId: string;
    planeId: string;
    displayLabel?: string;
    letter?: string;
    sourceFaceId?: string;
    intersectionAxis: { point: Vec3; direction: Vec3 };
    foldAngleDeg: number;
    foldAngleRad?: number;
    projectionScale: number;
    displayMode?: AuxiliaryDisplayMode;
    placementMode?: AuxiliaryPlacementMode;
    showDirectionArrow?: boolean;
    showHiddenEdges?: boolean;
    breakLineStyle?: AuxiliaryBreakLineStyle;
    partialRegion?: {
      featureIds: string[];
      marginMm: number;
    };
    partialBoundary?: PartialViewBoundary;
    parentViewSelection?: ParentViewSelectionResult;
    freeOffsetMm?: Vec2;
    graphicRotationDeg?: number;
    foldTransform2D?: AuxiliaryFoldTransform2D;
    trueSizeValidation?: AuxiliaryTrueSizeReport;
    diagnostics?: AuxiliaryDiagnostics;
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
  clipRect?: [number, number, number, number];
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
  auxiliary_overrides?: Record<
    string,
    {
      placementMode?: AuxiliaryPlacementMode;
      freeOffsetMm?: Vec2;
      graphicRotationDeg?: number;
    }
  >;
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
