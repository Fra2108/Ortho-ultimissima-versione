import type { Vec2 } from '../types.ts';

/**
 * ORTHOLEARN NEXT GENERATION — Part 2: 11-class Semantic Curve Taxonomy
 * (with backward-compatible aliases THEORETICAL_INTERSECTION and AUXILIARY_AXIS)
 */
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

export type BrepSurfaceType =
  | 'PLANE'
  | 'CYLINDER'
  | 'CONE'
  | 'SPHERE'
  | 'TORUS'
  | 'BLEND_FILLET'
  | 'BSPLINE'
  | 'UNKNOWN';

/**
 * ORTHOLEARN NEXT GENERATION — Part 1: Visibility Graph Entities
 */
export interface VisibilityNode {
  id: string;
  point: Vec2;
  degree: number;
  intervalIds: string[];
}

export interface VisibilityInterval {
  id: string;
  sourceEdgeId?: string;
  sourceFaceIds: string[];
  featureIds?: string[];
  semanticClass: SemanticCurveClass;
  visibility: 'VISIBLE' | 'HIDDEN';
  carrier: CurveCarrierKind;
  tStart: number;
  tEnd: number;
  startPoint: Vec2;
  endPoint: Vec2;
  points: Vec2[];
  lengthMm: number;
  startNodeId: string;
  endNodeId: string;
  trimmed?: boolean;
}

export interface VisibilityCluster {
  id: string;
  carrier: CurveCarrierKind;
  intervalIds: string[];
  winnerIntervalId: string;
  semanticClass: SemanticCurveClass;
  conflictResolved: boolean;
}

export interface VisibilityConflict {
  id: string;
  kind:
    | 'OVERLAP_DUPLICATE'
    | 'HIDDEN_UNDER_VISIBLE'
    | 'HIDDEN_OUTSIDE_ENVELOPE'
    | 'IMPOSSIBLE_ARC'
    | 'DANGLING_HIDDEN_TAIL';
  intervalIds: string[];
  resolution: 'SPLIT' | 'TRIM' | 'SUPPRESS' | 'MERGE';
  detail: string;
}

export interface VisibilityGraphReport {
  nodeCount: number;
  intervalCount: number;
  clusterCount: number;
  conflicts: VisibilityConflict[];
  splitCount: number;
  trimmedHiddenCount: number;
  suppressedImpossibleArcs: number;
  unresolvedOverlapsCount?: number;
}

/**
 * ORTHOLEARN NEXT GENERATION — Part 5: Feature Consistency Engine
 */
export type FeatureWarningCode =
  | 'HOLE_MISMATCH'
  | 'CYLINDER_MISMATCH'
  | 'FLANGE_MISMATCH'
  | 'PATTERN_MISMATCH'
  | 'BOSS_MISMATCH'
  | 'FILLET_MISMATCH'
  | 'PRE_PROJECTION_INVALID'
  | 'FEATURE_LOSS';

export interface FeatureConsistencyWarning {
  code: FeatureWarningCode;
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
  checkedKinds?: {
    holes: number;
    cylinders: number;
    bosses: number;
    flanges: number;
    patterns: number;
    fillets: number;
  };
}

/**
 * ORTHOLEARN NEXT GENERATION — Part 8: Quality Scoring System
 */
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
  certifiedOwnershipCoverage?: number;
  uncertifiedCurveCount?: number;
}

export interface OverallQualityScore {
  overall: number;
  grade: 'A' | 'B' | 'C' | 'D';
  views: ViewQualityScore[];
  summary: string;
}

/**
 * ORTHOLEARN NEXT GENERATION — Part 9: Explain Mode Provenance Record
 */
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

export interface FeatureOwnershipGraphSummary {
  modelId: string;
  totalFeatures: number;
  linkedFeatures: number;
  totalFaces: number;
  totalEdges: number;
  totalCurves: number;
  ownedCurves: number;
  unownedCurves: number;
  ownershipCoverageRatio: number;
  certifiedOwnershipCoverage?: number;
  uncertifiedCurveCount?: number;
  totalDrawingEntities: number;
  linkedDrawingEntities: number;
}

/**
 * ORTHOLEARN NEXT GENERATION — Part 11: Live Section Explorer Modes
 */
export type SectionExplorerMode = 'single' | 'offset' | 'parallel' | 'aligned';

/**
 * ORTHOLEARN NEXT GENERATION — Part 7: Industrial Benchmark Suite
 */
export type BenchmarkCategory = 'CAT1_BASE' | 'CAT2_TANGENCIES' | 'CAT3_FLANGES' | 'CAT4_INDUSTRIAL';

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

/**
 * ORTHOLEARN NEXT GENERATION — Part 10 & 11: Drawing Corpus & Regression Engine
 */
export type CorpusCategory =
  | 'fori'
  | 'raccordi'
  | 'flange'
  | 'pattern'
  | 'valvole'
  | 'componenti_reali'
  | 'supporti'
  | 'alberi';

export interface ExpectedCurveSignature {
  minCurves: number;
  maxCurves: number;
  minOwnershipRatio: number;
  maxHiddenRatio: number;
  maxSilhouetteRatio: number;
  minViews: number;
}

export interface ExpectedFeatureSignature {
  minFeatures: number;
  minHoles: number;
  minCylinders: number;
  minPreservationRatio: number;
  requirePatterns?: boolean;
}

export interface ExpectedSvgSpec {
  mustContainViews: string[];
  minStrokes: number;
  requireValidXml: boolean;
}

export interface ExpectedPdfSpec {
  requirePdfHeader: boolean;
  minBytes: number;
}

export interface SyntheticCorpusParams {
  width?: number;
  depth?: number;
  height?: number;
  holes?: Array<{ cx: number; cy: number; r: number }>;
  holeCount?: number;
  outerRadius?: number;
  pcdRadius?: number;
  holeRadius?: number;
  thickness?: number;
  steps?: Array<{ radius: number; length: number }>;
}

export interface DrawingCorpusEntry {
  id: string;
  name: string;
  category: CorpusCategory;
  source: 'dataset' | 'synthetic';
  datasetFile?: string;
  syntheticBuilder?: 'flange_4' | 'flange_6' | 'flange_8' | 'rect_pattern_4' | 'stepped_shaft_fillet' | 'through_hole_block' | 'stepped_shaft_3';
  syntheticParams?: SyntheticCorpusParams;
  expectedCurveSignature: ExpectedCurveSignature;
  expectedFeatureSignature: ExpectedFeatureSignature;
  expectedSvgSpec: ExpectedSvgSpec;
  expectedPdfSpec: ExpectedPdfSpec;
}

export interface RegressionCaseMetrics {
  curveCount: number;
  ownershipRatio: number;
  certifiedOwnershipRatio?: number;
  hiddenRatio: number;
  silhouetteRatio: number;
  featurePreservationRatio: number;
  viewCount: number;
  svgValid: boolean;
  svgAuditPassed?: boolean;
  svgStrokeCount: number;
  pdfValid: boolean;
  pdfAuditPassed?: boolean;
  pdfByteLength: number;
  overallScore: number;
}

export interface RegressionCaseDeltas {
  curveCountWithinExpected: boolean;
  ownershipDelta: number;
  hiddenRatioDelta: number;
  silhouetteRatioDelta: number;
  featurePreservationDelta: number;
}

export interface RegressionCaseResult {
  id: string;
  name: string;
  category: CorpusCategory;
  passed: boolean;
  metrics: RegressionCaseMetrics;
  deltas: RegressionCaseDeltas;
  failureReasons: string[];
  durationMs: number;
}

export interface DrawingRegressionReport {
  executedAt: string;
  totalCases: number;
  passedCases: number;
  passRate: number;
  averageOwnershipRatio: number;
  averageFeaturePreservationRatio: number;
  averageScore: number;
  cases: RegressionCaseResult[];
}
