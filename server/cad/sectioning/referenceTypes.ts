import type { CurveData, DraftEntityData, Vec2, Vec3, ViewFrame, ViewKind } from '../types.ts';

export type ReferenceAxisKind =
  | 'GLOBAL'
  | 'LOCAL'
  | 'CYLINDER'
  | 'CONE'
  | 'REVOLUTION'
  | 'HOLE'
  | 'SHAFT'
  | 'BOSS'
  | 'SLOT'
  | 'CIRCULAR_PATTERN'
  | 'FILLET'
  | 'AUXILIARY';

export type ReferenceAxisPriority = 'PRIMARY' | 'FUNCTIONAL' | 'AUXILIARY';

export interface ReferenceAxis3D {
  id: string;
  kind: ReferenceAxisKind;
  priority: ReferenceAxisPriority;
  /** Infinite geometric line origin in TEACHING_FRAME (mm). */
  origin: Vec3;
  /** Unit direction vector of the infinite geometric line in TEACHING_FRAME. */
  direction: Vec3;
  /** Visual segment start in TEACHING_FRAME (mm) — strictly for rendering & picking. */
  displayStart: Vec3;
  /** Visual segment end in TEACHING_FRAME (mm) — strictly for rendering & picking. */
  displayEnd: Vec3;
  sourceFaceIds: string[];
  sourceFeatureIds: string[];
  sourceSolidIds: string[];
  /** Primary radius (mm) if cylindrical/conical. */
  radius?: number;
  /** All distinct radii (mm) belonging to coaxial features (sorted ascending). */
  radii?: number[];
  /** Feature length along the axis (mm). */
  lengthMm?: number;
  /** Angular sweep (radians, 0..2π) for cylindrical/conical faces. */
  sweepRad?: number;
  /** True if internal bore/hole cavity. */
  isBore?: boolean;
  /** Optional reference center point on a peripheral feature (mm, TEACHING_FRAME). */
  referencePoint?: Vec3;
  label: string;
  detailLabel?: string;
  selectable: boolean;
  visibleByDefault: boolean;
}

export interface ReferencePoint3D {
  id: string;
  kind: 'SPHERE_CENTER';
  position: Vec3;
  radius: number;
  sourceFaceIds: string[];
  label: string;
}

export type AxisRelationshipKind =
  | 'PARALLEL_DISTINCT'
  | 'INTERSECTING'
  | 'COINCIDENT'
  | 'SKEW';

export interface AxisRelationshipResult {
  kind: AxisRelationshipKind;
  /** Angle between directions in degrees [0, 90]. */
  angleDeg: number;
  /** Minimum distance between the two infinite lines (mm). */
  distanceMm: number;
  /** Intersection point (or midpoint of shortest connector when nearly coplanar). */
  intersectionPoint?: Vec3;
  /** Valid to define a unique cutting plane. */
  canDefinePlane: boolean;
  /** Short Italian didactic message for the student. */
  message: string;
}

export type SectionDefinitionMode =
  | 'AXIS_ANGLE'
  | 'TWO_PARALLEL_AXES'
  | 'TWO_INTERSECTING_AXES'
  | 'REFERENCE_PLANE'
  | 'CUSTOM_PLANE';

export type SectionCutSurfaceStyle = 'COLORED' | 'HATCHED' | 'COLORED_HATCHED';

export interface ParametricSectionDefinition {
  id: string;
  label: string;
  mode: SectionDefinitionMode;
  firstAxisId?: string;
  secondAxisId?: string;
  angleDeg?: number;
  /** Plane origin in TEACHING_FRAME (mm). */
  planeOrigin: Vec3;
  /** Unit plane normal in TEACHING_FRAME (points into removed side or viewer). */
  planeNormal: Vec3;
  /** Orthonormal local X axis of the cutting plane in TEACHING_FRAME. */
  localU: Vec3;
  /** Orthonormal local Y axis of the cutting plane in TEACHING_FRAME. */
  localV: Vec3;
  retainedSide: 'POSITIVE' | 'NEGATIVE';
  /** Unit vector pointing along the line of sight into the kept part. */
  observationDirection: Vec3;
  parentViewId?: ViewKind;
  showCuttingTrace: boolean;
  showArrows: boolean;
  hatchAngleDeg: number;
  hatchSpacingMm: number;
  showHiddenEdges?: boolean;
  viewRotation2DDeg?: 0 | 90 | 180 | 270;
  /** Parallel manual offset (mm) for single-plane mode. */
  offsetMm?: number;
  offsetAsBaseConfirmed?: boolean;
  valid: boolean;
  validationMessage?: string;
}

export type SectionCurveOrigin =
  | 'ORIGINAL_EDGE'
  | 'ORIGINAL_BREP_EDGE'
  | 'SECTION_INTERSECTION'
  | 'BACKGROUND'
  | 'VISIBLE_BACKGROUND'
  | 'SILHOUETTE'
  | 'APPARENT_CONTOUR'
  | 'HALF_CLIP'
  | 'HALF_VIEW_CLIP'
  | 'REGION_CLOSURE'
  | 'ARTIFICIAL_CLOSURE'
  | 'COMPOSITION_BOUNDARY'
  | 'AXIS'
  | 'CENTERLINE';

export interface ConcurrentHalfPlane {
  id: string;
  origin: Vec3;
  axisDirection: Vec3;
  radialDirection: Vec3;
  normal: Vec3;
  inwardSectorNormal?: Vec3;
  observationDirection: Vec3;
  referencePoint: Vec3;
  referenceAxisId: string;
  retainedSide: 'POSITIVE' | 'NEGATIVE';
  outputSide: 'LEFT' | 'RIGHT';
  sheetSign?: 1 | -1;
  radialDistanceMm: number;
}

export interface ConcurrentSectorVolumes {
  totalVolumeMm3: number;
  keptVolumeMm3: number;
  removedVolumeMm3: number;
  volumeResidualMm3: number;
  isSolidValid: boolean;
  method: 'BREP_GPROP' | 'SIGNED_TETRA';
}

export interface ConcurrentSectionDefinitionV2 {
  id: string;
  label: string;
  type: 'CONCURRENT_PLANES';
  referenceAxisId: string;
  firstReferenceId: string;
  secondReferenceId: string;
  axisOrigin: Vec3;
  axisDirection: Vec3;
  firstPlane: ConcurrentHalfPlane;
  secondPlane: ConcurrentHalfPlane;
  /** Oriented included angle in degrees (0, 360) for the removed sector. */
  includedAngleDeg: number;
  minorAngleDeg?: number;
  /** Oriented unfolding rotation angle around axisDirection (deg) bringing uMoving to -uFixed. */
  unfoldingAngleDeg: number;
  fixedPlane: 'AUTO' | 'FIRST' | 'SECOND';
  fixedId?: 'FIRST' | 'SECOND';
  movingId?: 'FIRST' | 'SECOND';
  removedSector: 'MINOR' | 'MAJOR';
  parentViewId: ViewKind;
  parentViewCompatible?: boolean;
  compatibleParentViews?: ViewKind[];
  requiresAuxiliaryView?: boolean;
  showTrace: boolean;
  showArrows: boolean;
  showHiddenEdges?: boolean;
  hatchAngleDeg: number;
  hatchSpacingMm: number;
  valid: boolean;
  isEquivalentToSinglePlane?: boolean;
  validationMessage?: string;
  sectorVolumes?: ConcurrentSectorVolumes;
}

export interface ConcurrentSectionHalfView {
  id: string;
  sourcePlaneId: string;
  visibleCurves: CurveData[];
  hiddenCurves: CurveData[];
  sectionContours: CurveData[];
  backgroundCurves: CurveData[];
  centerlines: DraftEntityData[];
  cutSegments: Array<{ a: Vec2; b: Vec2; bodyId: number }>;
  ribExcludePolys: Vec2[][];
  artificialBoundariesRemoved: number;
  localFrame: ViewFrame;
  originByCurveIndex?: SectionCurveOrigin[];
}

export interface ConcurrentSectionDiagnostics {
  axisAlignmentResidual1: number;
  axisAlignmentResidual2: number;
  peripheralPointResidual1Mm: number;
  peripheralPointResidual2Mm: number;
  unfoldingAlignmentResidual: number;
  artificialCenterEdgesCount: number;
  centralAxesCount: number;
  areaLeftMm2: number;
  areaRightMm2: number;
  areaFinalMm2: number;
  rulesChecked: string[];
  allValid: boolean;
  warnings: string[];
}

export interface ConcurrentSectionResult {
  definition: ConcurrentSectionDefinitionV2;
  firstHalfView: ConcurrentSectionHalfView;
  secondHalfView: ConcurrentSectionHalfView;
  composedCurves: CurveData[];
  composedCenterlines: DraftEntityData[];
  hatching: DraftEntityData[];
  cutSegments: Array<{ a: Vec2; b: Vec2; bodyId: number }>;
  ribExcludePolys: Vec2[][];
  foldAxisLine?: [Vec2, Vec2];
  cuttingTrace: Array<{
    points: [Vec2, Vec2];
    direction: Vec2;
    label: string;
    bentGroupId: string;
    isVertexAtStart: boolean;
    showEndArrow: boolean;
  }>;
  diagnostics: ConcurrentSectionDiagnostics;
}
