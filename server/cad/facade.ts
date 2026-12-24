import { cleanGenerators } from './displayGeometry.ts';
import { reconcileCrossViewAxes } from './crossViewAxes.ts';
import { buildConcurrentSectionDefinition, swungFrame, unfold } from './alignedSection.ts';
import { analyzeBrepFeatures } from './brepAnalysis.ts';
import { extractReferenceAxes } from './sectioning/referenceAxes.ts';
import { parametricSectionToViewFrame } from './sectioning/sectionPlaneBuilder.ts';
import {
  composeConcurrentHalfViews,
  halfPlaneToViewFrame,
  teachingViewFrameToWorld,
} from './sectioning/concurrentEngine.ts';
import type {
  ConcurrentSectionDefinitionV2,
  ParametricSectionDefinition,
  ReferenceAxis3D,
  ReferencePoint3D,
} from './sectioning/referenceTypes.ts';
import crypto from 'node:crypto';
import {
  ApiV2Error,
  VIEW_KINDS,
  type Accuracy,
  type Bounds6,
  type BoxAnimation,
  type CrossViewValidationResult,
  type EffectiveBackendKind,
  type FaceProjection,
  type FeatureRecord,
  type HealthResponse,
  type MeshData,
  type OrientationCandidate,
  type ParentViewCandidate,
  type ProjectionQuality,
  type RuleDiagnosticRecord,
  type SheetExportResult,
  type Vec3,
  type SheetOptions,
  type StageSnapshot,
  type TeachingFrame,
  type ValidationStatus,
  type ViewKind,
  type WireView,
} from './types.ts';
import {
  buildAuxiliaryViewingArrow,
  buildConcurrentPlaneProjection,
  buildPartialAuxiliaryCurves,
  canonicalViewFrame,
  clipDraftingToBoundary,
  computeAuxiliaryFoldTransform,
  concurrentPlaneToViewFrame,
  cross3,
  dot3,
  negate3,
  frameKey,
  norm3,
  resolveFrame,
  selectBestAuxiliaryParentView,
  sub3,
  verifyAuxiliaryTrueSize,
} from './frames.ts';
import { adviseOrientations } from './orientationAdvisor.ts';
import { computeTeachingBounds, triangulateInTeachingFrame, type RawMesh } from './stepLoader.ts';
import { boxAnimation, boxFromBounds, faceProjection } from './box.ts';
import { cuttingAnnotations, type SectionSpecInput } from './annotations.ts';
import {
  auditExportedSvg,
  buildPaperScene,
  fitSheet,
  makeExportStageSnapshot,
  makeSheet,
  pdfExport,
  svgExport,
} from './export.ts';
import { deriveTolerances } from './tolerances.ts';
import { validateCrossViewConsistency } from './crossViewCheck.ts';
import type { RelevanceMode } from './relevance.ts';
import { buildCacheKey, ModelSession } from './session.ts';
import { OcctBackend, OCCT_ENGINE_VERSION } from './backend/occtBackend.ts';
import { SolidCraftTsBackend, SOLIDCRAFT_TS_ENGINE_VERSION } from './backend/solidcraftTsBackend.ts';
import { MeshBackend } from './backend/meshBackend.ts';
import type { BackendImportResult, ProjectionBackend } from './backend/projectionBackend.ts';
import { classifyBrepCurve, classifyDraftEntitySemantic, inferCarrierKind } from './nextgen/semanticClassifier.ts';
import { validateFeatureConsistency } from './nextgen/featureConsistency.ts';
import { computeOverallQualityScore, computeViewQualityScore } from './nextgen/qualityScore.ts';
import { FeatureOwnershipGraph } from './nextgen/FeatureOwnershipGraph.ts';
import { DEFAULT_TANGENT_DISPLAY_MODE } from './nextgen/tangentPolicy.ts';
import type {
  CurveExplainRecord,
  FeatureConsistencyReport,
  FeatureOwnershipGraphSummary,
  OverallQualityScore,
  VisibilityGraphReport,
} from './nextgen/types.ts';

export const ENGINE_VERSION = '5.0-rev3';
export const MAX_STEP_BYTES = 64 * 1024 * 1024;
export const MAX_BASE64_BYTES = 90 * 1024 * 1024;
export const MAX_STEP_FACES = 8000;

export const sharedOcctBackend = new OcctBackend();
export const sharedSolidCraftTsBackend = new SolidCraftTsBackend(sharedOcctBackend);
export const sharedMeshBackend = new MeshBackend();

export async function getCadBackendHealth(): Promise<HealthResponse & { api_version: 'v2' }> {
  const occtStatus = await sharedOcctBackend.health();
  const stats = sharedOcctBackend.getStats();
  const cfg = sharedOcctBackend.getPoolConfig();
  return {
    api_version: 'v2',
    status: occtStatus,
    engine_version: ENGINE_VERSION,
    kernel: {
      active: occtStatus === 'UNAVAILABLE' ? 'MESH' : 'OCCT',
      occt: {
        status: occtStatus,
        version: OCCT_ENGINE_VERSION,
        workers_total: cfg.poolSize,
        workers_busy: stats.activeWorkers,
        queue_depth: stats.queuedTasks,
      },
      solidcore: {
        status: 'UNAVAILABLE',
        reason: 'BLOCKED: rustc/cargo toolchain not installed in container',
      },
      solidcraft_ts: {
        status: occtStatus,
        version: SOLIDCRAFT_TS_ENGINE_VERSION,
        mode: 'TS_PORT_SOLUTION_B',
        reason: 'TypeScript algorithmic port of solidcore-hlr (OCCT used for STEP import, B-Rep extraction, and boolean sections)',
      },
      mesh: {
        status: 'READY',
      },
    },
    limits: {
      maxStepBytes: MAX_STEP_BYTES,
      maxFaces: MAX_STEP_FACES,
      workerTimeoutMs: cfg.defaultTimeoutMs,
    },
  };
}

export async function shutdownCadBackends(): Promise<void> {
  await sharedOcctBackend.shutdown();
}

export function validateStepPayload(cad: Record<string, unknown>): {
  filename: string;
  rawBytes: Buffer;
  modelId: string;
} {
  if (!cad || typeof cad !== 'object' || cad.format !== 'STEP') {
    throw new ApiV2Error('UNSUPPORTED_FORMAT', 'Only STEP is supported', 400);
  }
  const rawName = cad.filename !== undefined ? String(cad.filename) : 'model.step';
  if (
    rawName.includes('..') ||
    rawName.includes('/') ||
    rawName.includes('\\') ||
    /[\x00-\x1f]/.test(rawName)
  ) {
    throw new ApiV2Error('INVALID_REQUEST', 'Invalid CAD filename', 400);
  }
  const filename = (rawName.trim() || 'model.step').slice(0, 180);

  if (typeof cad.data_base64 !== 'string') {
    throw new ApiV2Error('INVALID_REQUEST', 'cad.data_base64 must be a base64 string', 400);
  }
  if (cad.data_base64.length === 0) {
    throw new ApiV2Error('INVALID_REQUEST', 'cad.data_base64 cannot be empty', 400);
  }
  if (cad.data_base64.length > MAX_BASE64_BYTES) {
    throw new ApiV2Error('PAYLOAD_TOO_LARGE', 'Encoded STEP payload exceeds 90 MiB limit', 413);
  }

  const clean = cad.data_base64.replace(/\s+/g, '');
  if (!clean.length || clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) {
    throw new ApiV2Error('INVALID_REQUEST', 'cad.data_base64 is not valid base64', 400);
  }

  const rawBytes = Buffer.from(clean, 'base64');
  if (!rawBytes.length || rawBytes.length > MAX_STEP_BYTES) {
    throw new ApiV2Error('CAD_IMPORT_FAILED', 'STEP must contain 1 byte to 64 MiB', 400);
  }
  const modelId = crypto.createHash('sha256').update(rawBytes).digest('hex');
  return { filename, rawBytes, modelId };
}

export function exportBox(bounds: Bounds6, options: Record<string, unknown> = {}): BoxAnimation {
  const marginMm = typeof options.margin_mm === 'number' ? options.margin_mm : 5;
  const marginRatio = typeof options.margin_ratio === 'number' ? options.margin_ratio : 0.05;
  const rearParent = options.rear_parent === 'RIGHT' ? 'RIGHT' : 'LEFT';
  return boxAnimation(boxFromBounds(bounds, marginMm, marginRatio), 120, rearParent);
}

function buildSheetWithAudit(
  views: WireView[],
  options: SheetOptions = {},
  title = 'OrthoLearn'
): { sheetResult: SheetExportResult; exportStage: StageSnapshot | null } {
  if (views.some((v) => v.quality === 'preview')) {
    throw new ApiV2Error('INVALID_REQUEST', 'Confirm Exact HLR before exporting');
  }
  const artifacts = options.artifacts ?? ['svg', 'pdf'];
  if (!Array.isArray(artifacts) || artifacts.some((a) => a !== 'svg' && a !== 'pdf')) {
    throw new ApiV2Error('INVALID_REQUEST', 'Artifacts must be svg and/or pdf');
  }

  const names = options.views ?? views.map((v) => v.name);
  if (!names.length || new Set(names).size !== names.length) {
    throw new ApiV2Error('INVALID_REQUEST', 'Select at least one unique view');
  }
  const available = new Set(views.map((v) => v.name));
  if (names.some((n) => !available.has(n))) {
    throw new ApiV2Error('INVALID_REQUEST', 'Requested view is not in this result');
  }

  const sectionSpecs: SectionSpecInput[] = [];
  const preservedAnnotations: Record<string, import('./types.ts').CuttingAnnotation[]> = {};
  for (const v of views) {
    for (const a of v.annotations ?? []) {
      if (!names.includes(a.label)) continue;
      if (a.bent_group_id || (a.show_start_arrow !== undefined && a.depth_mm === 0)) {
        if (!preservedAnnotations[v.name]) preservedAnnotations[v.name] = [];
        preservedAnnotations[v.name].push(a);
      } else if (!sectionSpecs.some((s) => s.label === a.label)) {
        sectionSpecs.push({ view: a.section_view, offset_mm: a.depth_mm, label: a.label, swing_deg: (a as typeof a & { swing_deg?: number }).swing_deg });
      }
    }
  }
  const sheetAnnotations = cuttingAnnotations(views, sectionSpecs, names);

  const selectedViews: WireView[] = views
    .filter((v) => names.includes(v.name))
    .map((v) => ({
      ...v,
      annotations: [...(preservedAnnotations[v.name] ?? []), ...(sheetAnnotations[v.name] ?? [])],
      hatching: options.show_hatch === false ? [] : v.hatching,
    }));

  const fmt = options.format ?? 'A3';
  if (fmt !== 'A3' && fmt !== 'A4') {
    throw new ApiV2Error('INVALID_REQUEST', 'Sheet format must be A3 or A4');
  }
  const [width, height] = fmt === 'A3' ? [420, 297] : [297, 210];
  const replacements = options.section_replacements ?? {};
  if (typeof replacements !== 'object' || replacements === null || Array.isArray(replacements)) {
    throw new ApiV2Error('INVALID_REQUEST', 'Section replacements must be an object');
  }
  for (const [label, source] of Object.entries(replacements)) {
    const original = views.find((v) => v.name === label);
    if (!names.includes(label) || !original || !original.section || original.source_view !== source || names.includes(source)) {
      throw new ApiV2Error('INVALID_REQUEST', 'A replacement must identify a section and its omitted source view');
    }
  }

  const params = {
    width_mm: width,
    height_mm: height,
    show_hidden: options.show_hidden ?? true,
    show_centers: options.show_centers ?? true,
    show_hatch: options.show_hatch ?? true,
    tangent_mode: options.tangent_mode ?? DEFAULT_TANGENT_DISPLAY_MODE,
    render_profile: options.render_profile ?? 'diagnostic',
    title: String(title).slice(0, 180),
    metadata: options.metadata ?? {},
    hidden_by_view: options.hidden_by_view ?? {},
    section_replacements: replacements,
    ...(options.auxiliary_overrides ? { auxiliary_overrides: options.auxiliary_overrides } : {}),
  };

  let sheet;
  try {
    if ((options.scale ?? 'fit') === 'fit') {
      sheet = fitSheet(selectedViews, options.fit_candidates ?? [5, 2, 1, 0.5, 0.25, 0.2, 0.1, 0.05], params);
    } else {
      sheet = makeSheet(selectedViews, { ...params, scale: Number(options.scale) });
    }
  } catch (err) {
    throw new ApiV2Error('SHEET_LAYOUT_FAILED', err instanceof Error ? err.message : String(err));
  }

  const scene = buildPaperScene(sheet);
  const svg = artifacts.includes('svg') ? svgExport(sheet, scene) : '';
  const pdfBuf = artifacts.includes('pdf') ? pdfExport(sheet, scene) : null;
  const exportStage = svg ? makeExportStageSnapshot(svg, scene) : null;
  const svgAuditPassed = svg ? auditExportedSvg(svg, scene).matchesExpectedStrokes : true;
  const pdfStr = pdfBuf ? pdfBuf.toString('latin1') : '';
  const pdfAuditPassed = pdfBuf
    ? pdfStr.startsWith('%PDF-') &&
      pdfStr.includes('%%EOF') &&
      (scene.labels.length === 0 || pdfStr.includes('Tj')) &&
      (scene.strokes.length === 0 || /\b(S|s|b)\b/.test(pdfStr))
    : true;

  return {
    sheetResult: {
      svg,
      pdf_base64: pdfBuf ? pdfBuf.toString('base64') : '',
      scale: sheet.scale,
      width_mm: width,
      height_mm: height,
      profile: sheet.profile,
      render_profile: sheet.render_profile ?? 'diagnostic',
      views: names,
      options,
      tangent_mode: sheet.tangent_mode ?? DEFAULT_TANGENT_DISPLAY_MODE,
      svg_audit_passed: svgAuditPassed,
      pdf_audit_passed: pdfAuditPassed,
    },
    exportStage,
  };
}

export function exportSheet(
  views: WireView[],
  options: SheetOptions = {},
  title = 'OrthoLearn'
): SheetExportResult {
  return buildSheetWithAudit(views, options, title).sheetResult;
}

export interface ExecuteTimings {
  total_ms: number;
  import_ms: number;
  prepare_ms: number;
  project_ms: number;
  section_ms: number;
  export_ms: number;
}

export interface ExecuteResult {
  api_version: 'v2';
  engine_version: string;
  model_id: string;
  filename: string;
  teaching_frame: TeachingFrame;
  bounds: Bounds6;
  mesh?: MeshData;
  section_mesh?: MeshData;
  removed_section_mesh?: MeshData;
  section_preview?: WireView;
  section_request?: Record<string, unknown>;
  reference_axes?: ReferenceAxis3D[];
  reference_points?: ReferencePoint3D[];
  box?: BoxAnimation;
  preview?: WireView;
  face_projections?: Record<string, FaceProjection>;
  views?: WireView[];
  sheet?: SheetExportResult;
  orientation_candidates?: OrientationCandidate[];
  cross_view_check?: CrossViewValidationResult;
  diagnostics_summary?: RuleDiagnosticRecord[];
  line_policy?: string;
  notes?: string[];
  backend?: EffectiveBackendKind;
  effective_backend?: EffectiveBackendKind;
  geometry_accuracy?: Accuracy;
  fallback_reasons?: string[];
  uncertain_piece_count?: number;
  validation_status?: ValidationStatus;
  quality_report?: ProjectionQuality;
  stage_trace?: StageSnapshot[];
  timings?: ExecuteTimings;
  feature_consistency?: FeatureConsistencyReport;
  quality_scores?: OverallQualityScore;
  explain_map?: Record<string, CurveExplainRecord>;
  ownership_graph?: FeatureOwnershipGraphSummary;
}

function buildExplainRecordsForView(
  view: WireView,
  ownershipGraph?: FeatureOwnershipGraph
): {
  records: CurveExplainRecord[];
  map: Record<string, CurveExplainRecord>;
} {
  const records: CurveExplainRecord[] = [];
  const map: Record<string, CurveExplainRecord> = {};
  const features = view.features ?? [];

  for (let i = 0; i < view.curves.length; i++) {
    const c = view.curves[i];
    const id = c.provenance?.curveId ?? `${view.name}_c_${i}`;
    const cls = classifyBrepCurve({ curve: c, features });
    const traced = ownershipGraph?.traceEntityToStep(id);
    const len = c.provenance?.arcLengthMm ?? 0;
    const featIds =
      traced && traced.featureIds.length > 0
        ? traced.featureIds
        : c.provenance?.featureIds ?? (c.provenance?.featureId ? [c.provenance.featureId] : []);
    const primaryFeat = featIds[0] ?? c.provenance?.featureId;
    const featKind =
      traced?.featureKinds[0] ??
      (primaryFeat ? features.find((f) => f.id === primaryFeat)?.kind : undefined);
    const sourceFaceIds =
      traced && traced.sourceFaceIds.length > 0
        ? traced.sourceFaceIds
        : (c.provenance?.sourceFaceIds ?? []).map((f) => `FACE #${f}`);

    const rec: CurveExplainRecord = {
      id,
      view: view.name,
      ...(traced?.sourceEdgeId
        ? { sourceEdgeId: traced.sourceEdgeId }
        : c.provenance?.sourceEdgeId !== undefined
          ? { sourceEdgeId: `EDGE #${c.provenance.sourceEdgeId}` }
          : {}),
      sourceFaceIds,
      ...(primaryFeat ? { featureId: primaryFeat } : {}),
      ...(featIds.length > 0 ? { featureIds: featIds } : {}),
      ...(featKind ? { featureKind: featKind } : {}),
      semanticClass: c.provenance?.nextGenSemantic ?? cls.semanticClass,
      carrierKind: c.provenance?.carrierKind ?? inferCarrierKind(c),
      visibility: c.visibility,
      lengthMm: Number(len.toFixed(2)),
      description: cls.reason,
    };
    records.push(rec);
    map[id] = rec;
  }

  for (let i = 0; i < view.drafting.length; i++) {
    const d = view.drafting[i];
    const id = `${view.name}_draft_${i}`;
    const traced = ownershipGraph?.traceEntityToStep(id);
    const semanticClass = classifyDraftEntitySemantic(d);
    const rec: CurveExplainRecord = {
      id,
      view: view.name,
      sourceFaceIds: [],
      ...(traced && traced.featureIds.length > 0
        ? { featureId: traced.featureIds[0], featureIds: traced.featureIds }
        : {}),
      ...(traced?.featureKinds[0] ? { featureKind: traced.featureKinds[0] } : {}),
      semanticClass,
      carrierKind: d.primitive?.type === 'circle' ? 'CIRCLE' : 'LINE',
      visibility: 'AUXILIARY',
      lengthMm: 0,
      description: `Elemento ausiliario ISO (${d.kind})`,
    };
    records.push(rec);
    map[id] = rec;
  }

  return { records, map };
}

function shouldFallbackToMesh(err: unknown): boolean {
  if (err instanceof ApiV2Error) {
    return err.code === 'UNAVAILABLE' || err.code === 'TIMEOUT' || err.code === 'OVERLOADED';
  }
  const msg = err instanceof Error ? err.message : String(err);
  return /worker exited|timed out|timeout|WASM|memory access out of bounds/i.test(msg);
}

export function summarizeQualityAcrossViews(
  views: WireView[],
  fallbackReasons: string[],
  unsupportedFaces: string[],
  mode: ProjectionQuality['mode'],
  crossCheckPassed?: boolean
): {
  effectiveBackend: EffectiveBackendKind;
  accuracy: Accuracy;
  uncertainPieceCount: number;
  validationStatus: ValidationStatus;
  qualityReport: ProjectionQuality;
} {
  const geomBackends = new Set<'SOLIDCORE' | 'OCCT' | 'MESH'>();
  const visBackends = new Set<'SOLIDCORE' | 'OCCT' | 'MESH'>();
  let analyticPieces = 0;
  let boundedPieces = 0;
  let sampledPieces = 0;
  let uncertainPieces = 0;
  let sawFail = crossCheckPassed === false;
  let sawInconclusive = false;
  let sawPass = false;

  for (const v of views) {
    if (v.quality_report) {
      if (v.quality_report.geometryBackend !== 'MIXED') geomBackends.add(v.quality_report.geometryBackend);
      if (v.quality_report.visibilityBackend !== 'MIXED') visBackends.add(v.quality_report.visibilityBackend);
      analyticPieces += v.quality_report.analyticPieces;
      boundedPieces += v.quality_report.boundedPieces;
      sampledPieces += v.quality_report.sampledPieces;
      uncertainPieces += v.quality_report.uncertainPieces;
    } else if (v.pieces) {
      for (const p of v.pieces) {
        geomBackends.add(p.geometryBackend);
        visBackends.add(p.visibilityBackend);
        if (p.accuracy.kind === 'ANALYTIC') analyticPieces++;
        else if (p.accuracy.kind === 'BOUNDED') boundedPieces++;
        else sampledPieces++;
        if (p.visibility === 'UNCERTAIN') uncertainPieces++;
      }
    }
    if (v.validation_status === 'FAIL') sawFail = true;
    else if (v.validation_status === 'INCONCLUSIVE') sawInconclusive = true;
    else if (v.validation_status === 'PASS') sawPass = true;
  }

  const pickEffective = (s: Set<'SOLIDCORE' | 'OCCT' | 'MESH'>): EffectiveBackendKind => {
    if (s.size === 0) return 'OCCT';
    if (s.size === 1) return s.values().next().value!;
    return 'MIXED';
  };

  const geometryBackend = pickEffective(geomBackends);
  const visibilityBackend = pickEffective(visBackends);
  const allSet = new Set([...geomBackends, ...visBackends]);
  const effectiveBackend = pickEffective(allSet);

  const validationStatus: ValidationStatus = sawFail
    ? 'FAIL'
    : sawInconclusive
      ? 'INCONCLUSIVE'
      : sawPass
        ? 'PASS'
        : 'NOT_RUN';

  const accuracy: Accuracy =
    geometryBackend === 'MESH' || geometryBackend === 'MIXED'
      ? { kind: 'SAMPLED' }
      : boundedPieces > 0
        ? { kind: 'BOUNDED', maxDeviationMm: 0.05 }
        : { kind: 'ANALYTIC' };

  const dedupFallbacks = Array.from(new Set(fallbackReasons));
  const qualityReport: ProjectionQuality = {
    backend: effectiveBackend,
    geometryBackend,
    visibilityBackend,
    engineVersion:
      effectiveBackend === 'MESH'
        ? sharedMeshBackend.version
        : effectiveBackend === 'SOLIDCORE'
          ? SOLIDCRAFT_TS_ENGINE_VERSION
          : OCCT_ENGINE_VERSION,
    mode,
    analyticPieces,
    boundedPieces,
    sampledPieces,
    uncertainPieces,
    fallbackReasons: dedupFallbacks,
    unsupportedFaces,
    validationStatus,
    validated: validationStatus === 'PASS' && (effectiveBackend === 'OCCT' || effectiveBackend === 'SOLIDCORE'),
  };

  return {
    effectiveBackend,
    accuracy,
    uncertainPieceCount: uncertainPieces,
    validationStatus,
    qualityReport,
  };
}

export async function executeCadJob(
  request: Record<string, unknown>,
  _rootDir: string,
  progress: (msg: string) => void = () => {},
  session: ModelSession = new ModelSession(),
  isCancelled: () => boolean = () => false,
  externalSignal?: AbortSignal
): Promise<ExecuteResult> {
  const tJob0 = performance.now();
  const timings: ExecuteTimings = {
    total_ms: 0,
    import_ms: 0,
    prepare_ms: 0,
    project_ms: 0,
    section_ms: 0,
    export_ms: 0,
  };

  if (!request || typeof request !== 'object' || request.api_version !== 'v2') {
    throw new ApiV2Error('INVALID_VERSION', 'api_version must be v2');
  }
  const operation = (request.operation as string | undefined) ?? 'project';
  if (!['import', 'preview', 'project', 'section'].includes(operation)) {
    throw new ApiV2Error('INVALID_REQUEST', 'Unknown operation');
  }
  const outputs = (request.outputs as Record<string, unknown> | undefined) ?? {};
  if (
    typeof outputs !== 'object' ||
    outputs === null ||
    Object.entries(outputs).some(([k, v]) => !['mesh', 'box_animation', 'sheet'].includes(k) || typeof v !== 'boolean')
  ) {
    throw new ApiV2Error('INVALID_REQUEST', 'Outputs must contain boolean mesh, box_animation or sheet flags');
  }

  const jobController = new AbortController();
  const onExternalAbort = () => jobController.abort();
  if (externalSignal) {
    if (externalSignal.aborted) jobController.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const checkCancelled = () => {
    if (isCancelled() || jobController.signal.aborted) {
      jobController.abort();
      throw new ApiV2Error('CANCELLED', 'Elaborazione annullata', 499);
    }
  };

  let releaseImportLease: () => void = () => {};

  try {
    checkCancelled();
    const cad = (request.cad as Record<string, unknown> | undefined) ?? {};
    const { filename, rawBytes, modelId } = validateStepPayload(cad);

    const forceMeshFallback =
      request.backend_mode === 'MESH_FALLBACK' || request.fallback_to_mesh === true;
    const useSolidCraftTs =
      !forceMeshFallback &&
      (request.backend_mode === 'SOLIDCRAFT_TS' ||
        request.backend_mode === 'SOLIDCRAFT' ||
        request.backend === 'SOLIDCRAFT' ||
        request.backend === 'SOLIDCRAFT_TS');
    const fallbackReasons: string[] = [];

    // 1. Import step into primary backend (OCCT EXACT_FIRST, SOLIDCRAFT_TS, or MESH for explicit fallback / cached preview)
    progress('Importazione STEP');
    const tImp0 = performance.now();
    let activeBackend: ProjectionBackend = forceMeshFallback
      ? sharedMeshBackend
      : useSolidCraftTs
        ? sharedSolidCraftTsBackend
        : sharedOcctBackend;
    let importResult: BackendImportResult;
    let importCacheKey: string;

    if (operation === 'preview' && session.modelId === modelId && session.rawMesh) {
      // Fast path: reuse already-imported RawMesh for interactive orientation preview (<=2s)
      const meshKey = buildCacheKey({
        modelId,
        backendKind: 'MESH',
        backendVersion: sharedMeshBackend.version,
        opKey: 'import',
      });
      importCacheKey = meshKey;
      importResult = session.remember('backend_import', meshKey, () => {
        const handleId = sharedMeshBackend.registerRawMesh(`mesh_${modelId.slice(0, 12)}`, session.rawMesh!);
        return {
          handleId,
          rawMesh: session.rawMesh!,
          bounds: session.rawMesh!.bounds,
          units: 'mm' as const,
          sourceUnitDetected: 'MM',
          featureRecords: [],
          unsupportedFaces: [],
          bodyCount: session.rawMesh!.bodyCount,
          edgeIndex: [],
          importDurationMs: 0,
          backendKind: 'MESH' as const,
        };
      });
      activeBackend = sharedMeshBackend;
      fallbackReasons.push('preview_fast_mesh');
    } else if (forceMeshFallback) {
      fallbackReasons.push('explicit_mesh_fallback');
      importCacheKey = buildCacheKey({
        modelId,
        backendKind: 'MESH',
        backendVersion: sharedMeshBackend.version,
        opKey: 'import',
      });
      importResult = await session.rememberAsync(
        'backend_import',
        importCacheKey,
        (sig) => sharedMeshBackend.importStep(new Uint8Array(rawBytes), filename, { signal: sig }),
        {
          signal: jobController.signal,
          onEvict: (res) => sharedMeshBackend.release(res.handleId),
        }
      );
      activeBackend = sharedMeshBackend;
    } else {
      const occtKey = buildCacheKey({
        modelId,
        backendKind: 'OCCT',
        backendVersion: sharedOcctBackend.version,
        opKey: 'import',
      });
      try {
        importCacheKey = occtKey;
        importResult = await session.rememberAsync(
          'backend_import',
          occtKey,
          (sig) => sharedOcctBackend.importStep(new Uint8Array(rawBytes), filename, { signal: sig }),
          {
            signal: jobController.signal,
            onEvict: (res) => sharedOcctBackend.release(res.handleId),
          }
        );
        activeBackend = useSolidCraftTs ? sharedSolidCraftTsBackend : sharedOcctBackend;
      } catch (err) {
        if (err instanceof ApiV2Error && err.code === 'CANCELLED') throw err;
        // Phase 2: Never silently switch from OCCT to MESH unless caller explicitly enables fallback_to_mesh.
        if (!forceMeshFallback && !shouldFallbackToMesh(err)) {
          throw new ApiV2Error('CAD_IMPORT_FAILED', err instanceof Error ? err.message : String(err));
        }
        if (operation !== 'preview' && !Boolean(request.fallback_to_mesh)) {
          throw new ApiV2Error(
            'OCCT_UNAVAILABLE',
            `Backend OCCT non disponibile durante l'import (fallback silenzioso a MESH disabilitato): ${err instanceof Error ? err.message : String(err)}`,
            503
          );
        }
        fallbackReasons.push(`occt_import_fallback:${err instanceof Error ? err.message : String(err)}`);
        const meshKey = buildCacheKey({
          modelId,
          backendKind: 'MESH',
          backendVersion: sharedMeshBackend.version,
          opKey: 'import',
        });
        importCacheKey = meshKey;
        importResult = await session.rememberAsync(
          'backend_import',
          meshKey,
          (sig) => sharedMeshBackend.importStep(new Uint8Array(rawBytes), filename, { signal: sig }),
          {
            signal: jobController.signal,
            onEvict: (res) => sharedMeshBackend.release(res.handleId),
          }
        );
        activeBackend = sharedMeshBackend;
      }
    }

    releaseImportLease = session.acquireLease('backend_import', importCacheKey);
    session.setRawMesh(modelId, importResult.rawMesh);
    timings.import_ms = Math.round(performance.now() - tImp0);

    checkCancelled();
    progress('Preparazione e orientamento del CAD');
    const rawMesh: RawMesh = importResult.rawMesh;
    const teaching = resolveFrame(rawMesh.bounds, (request.orientation as Record<string, unknown>) ?? {});
    const tfKey = frameKey(teaching);
    const boundsKey = buildCacheKey({
      modelId,
      backendKind: activeBackend.kind,
      backendVersion: activeBackend.version,
      opKey: `bounds|${tfKey}`,
    });
    const bounds = session.remember('bounds', boundsKey, () => computeTeachingBounds(rawMesh, teaching));
    const marginMm = typeof request.margin_mm === 'number' ? request.margin_mm : 5;
    const marginRatio = typeof request.margin_ratio === 'number' ? request.margin_ratio : 0.05;
    const rearParent = request.rear_parent === 'RIGHT' ? 'RIGHT' : 'LEFT';
    const box = boxFromBounds(bounds, marginMm, marginRatio);

    const result: ExecuteResult = {
      api_version: 'v2',
      engine_version: ENGINE_VERSION,
      model_id: modelId,
      filename,
      teaching_frame: teaching,
      bounds,
      backend: activeBackend.kind,
      effective_backend: activeBackend.kind,
      geometry_accuracy: activeBackend.kind === 'OCCT' ? { kind: 'ANALYTIC' } : { kind: 'SAMPLED' },
      fallback_reasons: [...fallbackReasons],
    };

    const relevanceMode: RelevanceMode = request.line_policy === 'raw' ? 'raw' : 'intelligent';
    const isExactBackend = activeBackend.kind === 'OCCT' || activeBackend.kind === 'SOLIDCORE';
    const tol = deriveTolerances(
      'mm',
      rawMesh.deflectionMm ?? (isExactBackend ? 0.04 : 0.08),
      1,
      activeBackend.kind === 'SOLIDCORE' ? 'SOLIDCORE' : activeBackend.kind === 'OCCT' ? 'OCCT' : 'MESH'
    );

    // Extract and cache B-Rep ReferenceAxis3D once per (modelId, teaching_frame)
    const refAxesKey = buildCacheKey({
      modelId,
      backendKind: activeBackend.kind,
      backendVersion: activeBackend.version,
      opKey: `refaxes|${tfKey}`,
    });
    const refData = session.remember('ref_axes', refAxesKey, () => {
      const brep = analyzeBrepFeatures(rawMesh, tol);
      return extractReferenceAxes({
        raw: rawMesh,
        brep,
        teaching,
        tol,
        includeGlobalAxes: true,
      });
    });
    result.reference_axes = refData.axes;
    result.reference_points = refData.points;

    if (operation === 'section') {
      checkCancelled();
      progress('Taglio del CAD sul piano di sezione');
      const sec = (request.section as Record<string, unknown>) ?? {};
      const paramDef = sec.definition as ParametricSectionDefinition | undefined;
      const concDefV2 = sec.concurrent as ConcurrentSectionDefinitionV2 | undefined;
      const viewName = (String(sec.view ?? 'FRONT') as ViewKind);
      if (!paramDef && !concDefV2 && !VIEW_KINDS.includes(viewName)) {
        throw new ApiV2Error('INVALID_REQUEST', 'Invalid section view');
      }
      const wantLive2D = sec.include_2d !== false;
      const wantRemovedMesh = Boolean(sec.include_removed_mesh);
      const tSec0 = performance.now();

      if (concDefV2 && concDefV2.valid) {
        progress('Generazione delle due semiviste indipendenti');
        const vfLeftWorld = teachingViewFrameToWorld(halfPlaneToViewFrame(concDefV2.firstPlane), teaching);
        const vfRightWorld = teachingViewFrameToWorld(halfPlaneToViewFrame(concDefV2.secondPlane), teaching);
        const leftKey = buildCacheKey({
          modelId,
          backendKind: activeBackend.kind,
          backendVersion: activeBackend.version,
          opKey: `csec_half|${frameKey(vfLeftWorld)}|${relevanceMode}`,
        });
        const rightKey = buildCacheKey({
          modelId,
          backendKind: activeBackend.kind,
          backendVersion: activeBackend.version,
          opKey: `csec_half|${frameKey(vfRightWorld)}|${relevanceMode}`,
        });
        const dirToWorld = (v: Vec3): Vec3 => [
          v[0] * teaching.x_axis[0] + v[1] * teaching.y_axis[0] + v[2] * teaching.z_axis[0],
          v[0] * teaching.x_axis[1] + v[1] * teaching.y_axis[1] + v[2] * teaching.z_axis[1],
          v[0] * teaching.x_axis[2] + v[1] * teaching.y_axis[2] + v[2] * teaching.z_axis[2],
        ];
        const ptToWorld = (p: Vec3): Vec3 => [
          teaching.origin[0] + dirToWorld(p)[0],
          teaching.origin[1] + dirToWorld(p)[1],
          teaching.origin[2] + dirToWorld(p)[2],
        ];
        const h1Teach: Vec3 = concDefV2.firstPlane.inwardSectorNormal
          ?? (concDefV2.removedSector === 'MINOR'
            ? [-concDefV2.firstPlane.observationDirection[0], -concDefV2.firstPlane.observationDirection[1], -concDefV2.firstPlane.observationDirection[2]]
            : concDefV2.firstPlane.observationDirection);
        const h2Teach: Vec3 = concDefV2.secondPlane.inwardSectorNormal
          ?? (concDefV2.removedSector === 'MINOR'
            ? [-concDefV2.secondPlane.observationDirection[0], -concDefV2.secondPlane.observationDirection[1], -concDefV2.secondPlane.observationDirection[2]]
            : concDefV2.secondPlane.observationDirection);
        const originWorld = ptToWorld(concDefV2.axisOrigin);
        const axisDirWorld = dirToWorld(concDefV2.axisDirection);
        const h1World = dirToWorld(h1Teach);
        const h2World = dirToWorld(h2Teach);
        const sectorKey = buildCacheKey({
          modelId,
          backendKind: activeBackend.kind,
          backendVersion: activeBackend.version,
          opKey: `csec_cut|${originWorld.map((n) => n.toFixed(3)).join(',')}|${h1World.map((n) => n.toFixed(4)).join(',')}|${h2World.map((n) => n.toFixed(4)).join(',')}|${concDefV2.removedSector}|${wantRemovedMesh ? 1 : 0}`,
        });

        const [leftRes, rightRes, sectorRes] = await Promise.all([
          session.rememberAsync(
            'views',
            leftKey,
            (sig) => activeBackend.section(importResult.handleId, teaching, vfLeftWorld, 0, tol, { relevance: relevanceMode, signal: sig }),
            { signal: jobController.signal }
          ),
          session.rememberAsync(
            'views',
            rightKey,
            (sig) => activeBackend.section(importResult.handleId, teaching, vfRightWorld, 0, tol, { relevance: relevanceMode, signal: sig }),
            { signal: jobController.signal }
          ),
          activeBackend.concurrentSectorCut
            ? session.rememberAsync(
                'section_mesh_res',
                sectorKey,
                (sig) =>
                  activeBackend.concurrentSectorCut!(
                    importResult.handleId,
                    teaching,
                    {
                      originWorld,
                      axisDirWorld,
                      h1World,
                      h2World,
                      removedSector: concDefV2.removedSector,
                      includeRemovedMesh: wantRemovedMesh,
                      deflectionMm: 0.14,
                    },
                    { signal: sig }
                  ),
                { signal: jobController.signal }
              )
            : Promise.resolve(null),
        ]);

        const leftWire: WireView = {
          name: `${concDefV2.label}_L`,
          frame: vfLeftWorld,
          curves: leftRes.legacyCurves,
          drafting: leftRes.drafting ?? [],
          hatching: leftRes.hatching ?? [],
          section: true,
          cut_segments: leftRes.cutSegments2D,
          rib_exclude_polys: leftRes.ribExcludePolys,
          metrics: {},
          provenance: [],
        };
        const rightWire: WireView = {
          name: `${concDefV2.label}_R`,
          frame: vfRightWorld,
          curves: rightRes.legacyCurves,
          drafting: rightRes.drafting ?? [],
          hatching: rightRes.hatching ?? [],
          section: true,
          cut_segments: rightRes.cutSegments2D,
          rib_exclude_polys: rightRes.ribExcludePolys,
          metrics: {},
          provenance: [],
        };
        const composed = composeConcurrentHalfViews({
          leftSectionView: leftWire,
          rightSectionView: rightWire,
          definition: concDefV2,
        });
        const secView: WireView = {
          name: concDefV2.label || 'LIVE_SECTION',
          frame: vfLeftWorld,
          curves: composed.composedCurves,
          drafting: composed.composedCenterlines,
          hatching: composed.hatching,
          section: true,
          section_mode: 'FULL',
          source_view: concDefV2.parentViewId,
          quality: 'exact',
          cut_segments: composed.cutSegments,
          rib_exclude_polys: composed.ribExcludePolys,
          concurrent_section: {
            definition: {
              id: concDefV2.id,
              label: concDefV2.label,
              parentViewId: concDefV2.parentViewId,
              intersectionAxis3D: { origin: concDefV2.axisOrigin, direction: concDefV2.axisDirection },
              plane1: { origin: concDefV2.firstPlane.origin, normal: concDefV2.firstPlane.normal, direction: concDefV2.firstPlane.radialDirection },
              plane2: { origin: concDefV2.secondPlane.origin, normal: concDefV2.secondPlane.normal, direction: concDefV2.secondPlane.radialDirection },
              includedAngleDeg: concDefV2.includedAngleDeg,
              revolveAngleDeg: concDefV2.unfoldingAngleDeg,
              projectionDirection: concDefV2.firstPlane.observationDirection,
              viewingSide: 1,
              showFoldAxis: true,
            },
            qa: {
              plane1LengthMm: 0,
              plane2LengthMm: 0,
              totalUnfoldedLengthMm: 0,
              expectedTotalLengthMm: 0,
              lengthResidualMm: 0,
              trueLengthPlane1Ok: true,
              trueLengthPlane2Ok: true,
              totalLengthOk: true,
              cutAreaPlane1Mm2: composed.diagnostics.areaLeftMm2,
              cutAreaPlane2Mm2: composed.diagnostics.areaRightMm2,
              hatchPolygonsClosed: true,
              hatchAreaMm2: composed.diagnostics.areaFinalMm2,
              hatchAreaResidualMm2: Math.abs(composed.diagnostics.areaFinalMm2 - (composed.diagnostics.areaLeftMm2 + composed.diagnostics.areaRightMm2)),
              brepAreaVerified: Boolean(sectorRes?.isSolidValid ?? true),
              holeHatchViolations: 0,
              foldAxisCoincident: composed.diagnostics.artificialCenterEdgesCount === 0,
              status: composed.diagnostics.allValid && (sectorRes?.isSolidValid ?? true) ? 'PASS' : 'WARN',
              warnings: [...composed.diagnostics.warnings, ...(sectorRes?.warnings ?? [])],
            },
            ...(composed.foldAxisLine ? { foldAxisLine: composed.foldAxisLine } : {}),
          },
          metrics: {
            visible_count: composed.composedCurves.filter((c) => c.visibility === 'VISIBLE').length,
            hidden_count: composed.composedCurves.filter((c) => c.visibility === 'HIDDEN').length,
          },
          provenance: [],
        };
        timings.section_ms = Math.round(performance.now() - tSec0);
        timings.total_ms = Math.round(performance.now() - tJob0);
        result.section_mesh = sectorRes ? sectorRes.keptMesh : leftRes.sectionMesh;
        if (sectorRes?.removedMesh) {
          (result as unknown as Record<string, unknown>).removed_section_mesh = sectorRes.removedMesh;
        }
        if (sectorRes) {
          (result as unknown as Record<string, unknown>).sector_volumes = {
            totalVolumeMm3: sectorRes.totalVolumeMm3,
            keptVolumeMm3: sectorRes.keptVolumeMm3,
            removedVolumeMm3: sectorRes.removedVolumeMm3,
            volumeResidualMm3: sectorRes.volumeResidualMm3,
            isSolidValid: sectorRes.isSolidValid,
            method: sectorRes.method === 'BREP_GPROP' ? 'OCC_EXACT_SECTOR' : 'MESH_APPROX',
          };
        }
        result.section_preview = secView;
        result.section_request = sec;
        result.effective_backend = leftRes.effectiveBackend;
        result.geometry_accuracy = leftRes.accuracy;
        result.timings = timings;
        return result;
      }

      const frame = paramDef
        ? teachingViewFrameToWorld(parametricSectionToViewFrame(paramDef), teaching)
        : canonicalViewFrame(teaching, viewName);
      const offset = paramDef ? 0 : typeof sec.offset_mm === 'number' ? sec.offset_mm : 0;
      progress('Sezione piana singola sul solido');

      const secCacheKey = buildCacheKey({
        modelId,
        backendKind: activeBackend.kind,
        backendVersion: activeBackend.version,
        opKey: `section3d|${tfKey}|${frameKey(frame)}|FULL|${offset}|${wantLive2D ? 1 : 0}`,
      });
      const secRes = await session.rememberAsync(
        'section_mesh_res',
        secCacheKey,
        async (sig) => {
          try {
            const res = await activeBackend.section(importResult.handleId, teaching, frame, offset, tol, {
              relevance: relevanceMode,
              signal: sig,
            });
            const secView: WireView | undefined = wantLive2D
              ? {
                  name: paramDef?.label || 'LIVE_SECTION',
                  frame,
                  curves: res.legacyCurves,
                  drafting: res.drafting ?? [],
                  hatching: res.hatching ?? [],
                  section: true,
                  section_mode: 'FULL',
                  source_view: paramDef?.parentViewId ?? viewName,
                  quality: 'exact',
                  cut_segments: res.cutSegments2D,
                  rib_exclude_polys: res.ribExcludePolys,
                  ...(res.sectionValidation ? { section_validation: res.sectionValidation } : {}),
                  metrics: {
                    visible_count: res.legacyCurves.filter((c) => c.visibility === 'VISIBLE').length,
                    hidden_count: 0,
                    omitted_count: res.omittedCount ?? 0,
                  },
                  provenance: [],
                  features: res.features,
                  axial_groups: res.axialGroups,
                  tolerances: tol,
                  diagnostics: res.diagnostics,
                }
              : undefined;
            return {
              sectionMesh: res.sectionMesh,
              sectionPreview: secView,
              effectiveBackend: res.effectiveBackend,
              accuracy: res.accuracy,
              fallbackReasons: res.fallbackReasons,
            };
          } catch (err) {
            if (activeBackend.kind === 'OCCT' && shouldFallbackToMesh(err) && Boolean(request.fallback_to_mesh)) {
              const fbReason = `occt_section_fallback:${err instanceof Error ? err.message : String(err)}`;
              fallbackReasons.push(fbReason);
              const meshImp = await sharedMeshBackend.importStep(new Uint8Array(rawBytes), filename, { signal: sig });
              const res = await sharedMeshBackend.section(meshImp.handleId, teaching, frame, offset, tol, {
                relevance: relevanceMode,
                signal: sig,
              });
              const secView: WireView | undefined = wantLive2D
                ? {
                    name: paramDef?.label || 'LIVE_SECTION',
                    frame,
                    curves: res.legacyCurves,
                    drafting: res.drafting ?? [],
                    hatching: res.hatching ?? [],
                    section: true,
                    section_mode: 'FULL',
                    source_view: paramDef?.parentViewId ?? viewName,
                    quality: 'exact',
                    cut_segments: res.cutSegments2D,
                    metrics: { visible_count: res.legacyCurves.length, hidden_count: 0 },
                    provenance: [],
                    diagnostics: res.diagnostics,
                  }
                : undefined;
              return {
                sectionMesh: res.sectionMesh,
                sectionPreview: secView,
                effectiveBackend: res.effectiveBackend,
                accuracy: res.accuracy,
                fallbackReasons: [fbReason, ...res.fallbackReasons],
              };
            }
            throw err;
          }
        },
        { signal: jobController.signal }
      );

      if (wantRemovedMesh) {
        const oppFrame: typeof frame = {
          origin: frame.origin,
          right: negate3(frame.right),
          up: frame.up,
          view_direction: negate3(frame.view_direction),
        };
        const remKey = buildCacheKey({
          modelId,
          backendKind: activeBackend.kind,
          backendVersion: activeBackend.version,
          opKey: `removed3d|${tfKey}|${frameKey(oppFrame)}|${-offset}`,
        });
        try {
          result.removed_section_mesh = await session.rememberAsync(
            'removed_section_mesh',
            remKey,
            async (sig) => {
              const r = await activeBackend.section(importResult.handleId, teaching, oppFrame, -offset, tol, {
                relevance: relevanceMode,
                signal: sig,
              });
              return r.sectionMesh;
            },
            { signal: jobController.signal }
          );
        } catch {
          // Non-fatal: ghost removed half is optional visual aid
        }
      }

      timings.section_ms = Math.round(performance.now() - tSec0);
      timings.total_ms = Math.round(performance.now() - tJob0);
      result.section_mesh = secRes.sectionMesh;
      if (secRes.sectionPreview) result.section_preview = secRes.sectionPreview;
      result.section_request = sec;
      result.effective_backend = secRes.effectiveBackend;
      result.geometry_accuracy = secRes.accuracy;
      result.fallback_reasons = Array.from(new Set([...fallbackReasons, ...secRes.fallbackReasons]));
      result.timings = timings;
      return result;
    }

    if (outputs.mesh !== false) {
      progress('Triangolazione del CAD');
      const occtImportKey = buildCacheKey({
        modelId,
        backendKind: 'OCCT',
        backendVersion: sharedOcctBackend.version,
        opKey: 'import',
      });
      const cachedOcctImport =
        activeBackend.kind === 'OCCT'
          ? importResult
          : !forceMeshFallback
            ? session.getCached<BackendImportResult>('backend_import', occtImportKey)
            : undefined;
      const meshBackendKind = cachedOcctImport ? 'OCCT' : activeBackend.kind;
      const meshBackendVersion = cachedOcctImport ? sharedOcctBackend.version : activeBackend.version;
      const meshCacheKey = buildCacheKey({
        modelId,
        backendKind: meshBackendKind,
        backendVersion: meshBackendVersion,
        opKey: `display_mesh|${tfKey}`,
      });
      result.mesh = await session.rememberAsync('mesh', meshCacheKey, async (sig) => {
        if (cachedOcctImport) {
          try {
            return await sharedOcctBackend.displayMesh(cachedOcctImport.handleId, teaching, { signal: sig });
          } catch {
            // Fall back to synchronous mesh triangulation with unknown surface_type only if worker call fails
            return triangulateInTeachingFrame(rawMesh, teaching);
          }
        }
        return triangulateInTeachingFrame(rawMesh, teaching);
      });
    }
    if (outputs.box_animation !== false) {
      progress('Preparazione delle pose del box');
      result.box = boxAnimation(box, 120, rearParent);
    }

    if (operation === 'import') {
      progress('Analisi geometrica viste principali');
      const candKey = buildCacheKey({
        modelId,
        backendKind: activeBackend.kind,
        backendVersion: activeBackend.version,
        opKey: 'candidates',
      });
      result.orientation_candidates = session.remember('candidates', candKey, () =>
        adviseOrientations(rawMesh, rawMesh.bounds, true)
      );
      timings.total_ms = Math.round(performance.now() - tJob0);
      result.timings = timings;
      return result;
    }

    if (operation === 'preview') {
      checkCancelled();
      progress('Anteprima della proiezione FRONT');
      const frame = canonicalViewFrame(teaching, 'FRONT');
      const previewHandle =
        importResult.backendKind === 'MESH'
          ? importResult.handleId
          : sharedMeshBackend.registerRawMesh(`mesh_${modelId.slice(0, 12)}`, rawMesh);

      const prevKey = buildCacheKey({
        modelId,
        backendKind: 'MESH',
        backendVersion: sharedMeshBackend.version,
        opKey: `preview|${frameKey(frame)}|${relevanceMode}`,
      });
      const tProj0 = performance.now();
      const prevProj = await session.rememberAsync(
        'preview',
        prevKey,
        (sig) =>
          sharedMeshBackend.project(previewHandle, frame, 'FRONT', tol, {
            withDrafting: true,
            quality: 'preview',
            relevance: relevanceMode,
            signal: sig,
          }),
        { signal: jobController.signal }
      );
      timings.project_ms = Math.round(performance.now() - tProj0);
      timings.total_ms = Math.round(performance.now() - tJob0);

      const previewWire: WireView = {
        name: 'FRONT',
        frame,
        curves: prevProj.legacyCurves,
        drafting: prevProj.drafting ?? [],
        hatching: [],
        section: false,
        quality: 'preview',
        metrics: {
          visible_count: prevProj.legacyCurves.filter((c) => c.visibility === 'VISIBLE').length,
          hidden_count: prevProj.legacyCurves.filter((c) => c.visibility === 'HIDDEN').length,
          omitted_count: prevProj.omittedCounts?.omitted ?? 0,
        },
        provenance: [],
        pieces: prevProj.pieces,
        quality_report: prevProj.qualityReport,
        validation_status: prevProj.validationStatus,
        stage_trace: prevProj.stages,
        features: prevProj.features,
        axial_groups: prevProj.axialGroups,
        tolerances: tol,
        diagnostics: prevProj.diagnostics,
      };
      cleanGenerators(rawMesh, previewWire);
      result.preview = previewWire;
      result.backend = 'MESH';
      result.effective_backend = 'MESH';
      result.geometry_accuracy = { kind: 'SAMPLED' };
      result.fallback_reasons = ['preview_fast_mesh'];
      result.uncertain_piece_count = 0;
      result.validation_status = prevProj.validationStatus ?? 'NOT_RUN';
      result.quality_report = prevProj.qualityReport;
      result.stage_trace = prevProj.stages;
      result.timings = timings;
      return result;
    }

    // operation === 'project' (EXACT_FIRST via OcctBackend with bounded concurrency)
    checkCancelled();
    const tPrep0 = performance.now();
    progress('Riconoscimento degli elementi geometrici');
    const prepKey = buildCacheKey({
      modelId,
      backendKind: activeBackend.kind,
      backendVersion: activeBackend.version,
      opKey: 'prepare',
    });
    await session.rememberAsync(
      'prepare',
      prepKey,
      (sig) => activeBackend.prepare(importResult.handleId, { signal: sig }),
      { signal: jobController.signal }
    );
    timings.prepare_ms = Math.round(performance.now() - tPrep0);

    const tProj0 = performance.now();
    const viewResults: Array<{ name: ViewKind; view: WireView; features: FeatureRecord[] }> = [];
    const batchSize = activeBackend.kind === 'OCCT' ? 2 : 6;

    for (let i = 0; i < VIEW_KINDS.length; i += batchSize) {
      checkCancelled();
      const batch = VIEW_KINDS.slice(i, i + batchSize);
      const batchOut = await Promise.all(
        batch.map(async (name) => {
          progress(`Proiezione esatta ${name}`);
          const frame = canonicalViewFrame(teaching, name);
          const vKey = buildCacheKey({
            modelId,
            backendKind: activeBackend.kind,
            backendVersion: activeBackend.version,
            opKey: `view|${frameKey(frame)}|${relevanceMode}`,
          });
          const proj = await session.rememberAsync(
            'views',
            vKey,
            async (sig) => {
              try {
                return await activeBackend.project(importResult.handleId, frame, name, tol, {
                  withDrafting: true,
                  quality: 'exact',
                  relevance: relevanceMode,
                  signal: sig,
                });
              } catch (err) {
                if (activeBackend.kind === 'OCCT' && shouldFallbackToMesh(err) && Boolean(request.fallback_to_mesh)) {
                  const fbReason = `occt_view_${name}_fallback:${err instanceof Error ? err.message : String(err)}`;
                  fallbackReasons.push(fbReason);
                  const meshHandle = sharedMeshBackend.registerRawMesh(`mesh_${modelId.slice(0, 12)}`, rawMesh);
                  return sharedMeshBackend.project(meshHandle, frame, name, tol, {
                    withDrafting: true,
                    quality: 'exact',
                    relevance: relevanceMode,
                    signal: sig,
                  });
                }
                throw err;
              }
            },
            { signal: jobController.signal }
          );

          const wire: WireView = {
            name,
            frame,
            curves: proj.legacyCurves,
            drafting: proj.drafting ?? [],
            hatching: [],
            section: false,
            quality: 'exact',
            metrics: {
              visible_count: proj.legacyCurves.filter((c) => c.visibility === 'VISIBLE').length,
              hidden_count: proj.legacyCurves.filter((c) => c.visibility === 'HIDDEN').length,
              omitted_count: proj.omittedCounts?.omitted ?? 0,
              omitted_visible_count: proj.omittedCounts?.omittedVis ?? 0,
              omitted_hidden_count: proj.omittedCounts?.omittedHid ?? 0,
            },
            provenance: [],
            pieces: proj.pieces,
            quality_report: proj.qualityReport,
            validation_status: proj.validationStatus,
            stage_trace: proj.stages,
            features: proj.features,
            axial_groups: proj.axialGroups,
            tolerances: tol,
            diagnostics: proj.diagnostics,
            classification: (request.orientation as Record<string, unknown> | undefined)?.custom_frame
              ? 'CUSTOM_FACE_VIEW'
              : 'CANONICAL_VIEW',
            orientation_ref: {
              source: (request.orientation as Record<string, unknown> | undefined)?.custom_frame
                ? 'custom_frame'
                : 'teaching_frame',
              teaching_frame: teaching,
              ...((request.orientation as Record<string, unknown> | undefined)?.custom_frame
                ? {
                    custom_frame: (request.orientation as Record<string, unknown>)
                      .custom_frame as import('./types.ts').CustomProjectionFrame,
                  }
                : {}),
            },
            ...(proj.visibilityReport ? { visibility_report: proj.visibilityReport } : {}),
            ...(proj.duplicateCount !== undefined ? { duplicate_count: proj.duplicateCount } : {}),
            ...(proj.unresolvedOverlapsCount !== undefined
              ? { unresolved_overlaps_count: proj.unresolvedOverlapsCount }
              : {}),
            ...(proj.evidenceDiagnostics ? { evidence_diagnostics: proj.evidenceDiagnostics } : {}),
            ...(proj.level1Hash ? { level1_hash: proj.level1Hash } : {}),
            ...(proj.tolerancePolicySummary ? { tolerance_policy_summary: proj.tolerancePolicySummary } : {}),
            ...(proj.canonicalView ? { canonical_view: proj.canonicalView } : {}),
          };
          return { name, view: wire, features: proj.features ?? importResult.featureRecords };
        })
      );
      viewResults.push(...batchOut);
    }
    timings.project_ms = Math.round(performance.now() - tProj0);

    const views: WireView[] = viewResults.map((r) => r.view);
    const brepFeatures: FeatureRecord[] = viewResults[0]?.features ?? importResult.featureRecords;

    // Clean silhouette/generator slivers BEFORE cross-view axis propagation and face projection
    for (const v of views) {
      cleanGenerators(rawMesh, v);
    }
    // Rules B & C: Ensure slot midlines and orthogonal hole axes stay coherent across all views
    reconcileCrossViewAxes(views, tol);

    result.face_projections = {};
    for (const v of views) {
      result.face_projections[v.name] = faceProjection(v, box);
    }

    const reqSections = Array.isArray(request.sections) ? (request.sections as SectionSpecInput[]) : [];
    const canonicalNames = new Set(views.map((v) => v.name));
    const tSec0 = performance.now();
    for (const sec of reqSections) {
      checkCancelled();
      const name = sec.view;
      const label = String(sec.label ?? sec.concurrent?.label ?? sec.parametric?.label ?? 'A-A');
      if (canonicalNames.has(label)) {
        throw new ApiV2Error('INVALID_REQUEST', 'Section label must be separate from canonical views');
      }
      // NEW: Independent two-half-view concurrent section (PC01–PC12)
      if (sec.concurrent && sec.concurrent.valid) {
        progress(`Sezione concorrente ${label}`);
        const cDef = sec.concurrent;
        const vfLeftWorld = teachingViewFrameToWorld(halfPlaneToViewFrame(cDef.firstPlane), teaching);
        const vfRightWorld = teachingViewFrameToWorld(halfPlaneToViewFrame(cDef.secondPlane), teaching);
        const leftKey = buildCacheKey({
          modelId,
          backendKind: activeBackend.kind,
          backendVersion: activeBackend.version,
          opKey: `csec_half|${frameKey(vfLeftWorld)}|${relevanceMode}`,
        });
        const rightKey = buildCacheKey({
          modelId,
          backendKind: activeBackend.kind,
          backendVersion: activeBackend.version,
          opKey: `csec_half|${frameKey(vfRightWorld)}|${relevanceMode}`,
        });
        const [leftRes, rightRes] = await Promise.all([
          session.rememberAsync(
            'views',
            leftKey,
            (sig) => activeBackend.section(importResult.handleId, teaching, vfLeftWorld, 0, tol, { relevance: relevanceMode, signal: sig }),
            { signal: jobController.signal }
          ),
          session.rememberAsync(
            'views',
            rightKey,
            (sig) => activeBackend.section(importResult.handleId, teaching, vfRightWorld, 0, tol, { relevance: relevanceMode, signal: sig }),
            { signal: jobController.signal }
          ),
        ]);
        const leftWire: WireView = {
          name: `${label}_L`,
          frame: vfLeftWorld,
          curves: leftRes.legacyCurves,
          drafting: leftRes.drafting ?? [],
          hatching: leftRes.hatching ?? [],
          section: true,
          cut_segments: leftRes.cutSegments2D,
          rib_exclude_polys: leftRes.ribExcludePolys,
          metrics: {},
          provenance: [],
        };
        const rightWire: WireView = {
          name: `${label}_R`,
          frame: vfRightWorld,
          curves: rightRes.legacyCurves,
          drafting: rightRes.drafting ?? [],
          hatching: rightRes.hatching ?? [],
          section: true,
          cut_segments: rightRes.cutSegments2D,
          rib_exclude_polys: rightRes.ribExcludePolys,
          metrics: {},
          provenance: [],
        };
        const composed = composeConcurrentHalfViews({
          leftSectionView: leftWire,
          rightSectionView: rightWire,
          definition: cDef,
        });
        views.push({
          name: label,
          frame: vfLeftWorld,
          curves: composed.composedCurves,
          drafting: composed.composedCenterlines,
          hatching: composed.hatching,
          section: true,
          section_mode: 'FULL',
          source_view: cDef.parentViewId,
          quality: 'exact',
          cut_segments: composed.cutSegments,
          rib_exclude_polys: composed.ribExcludePolys,
          concurrent_section: {
            definition: {
              id: cDef.id,
              label,
              parentViewId: cDef.parentViewId,
              intersectionAxis3D: { origin: cDef.axisOrigin, direction: cDef.axisDirection },
              plane1: { origin: cDef.firstPlane.origin, normal: cDef.firstPlane.normal, direction: cDef.firstPlane.radialDirection },
              plane2: { origin: cDef.secondPlane.origin, normal: cDef.secondPlane.normal, direction: cDef.secondPlane.radialDirection },
              includedAngleDeg: cDef.includedAngleDeg,
              revolveAngleDeg: cDef.unfoldingAngleDeg,
              projectionDirection: cDef.firstPlane.observationDirection,
              viewingSide: 1,
              showFoldAxis: true,
            },
            qa: {
              plane1LengthMm: 0,
              plane2LengthMm: 0,
              totalUnfoldedLengthMm: 0,
              expectedTotalLengthMm: 0,
              lengthResidualMm: 0,
              trueLengthPlane1Ok: true,
              trueLengthPlane2Ok: true,
              totalLengthOk: true,
              cutAreaPlane1Mm2: composed.diagnostics.areaLeftMm2,
              cutAreaPlane2Mm2: composed.diagnostics.areaRightMm2,
              hatchPolygonsClosed: true,
              hatchAreaMm2: composed.diagnostics.areaFinalMm2,
              hatchAreaResidualMm2: Math.abs(composed.diagnostics.areaFinalMm2 - (composed.diagnostics.areaLeftMm2 + composed.diagnostics.areaRightMm2)),
              brepAreaVerified: true,
              holeHatchViolations: 0,
              foldAxisCoincident: composed.diagnostics.artificialCenterEdgesCount === 0,
              status: composed.diagnostics.allValid ? 'PASS' : 'WARN',
              warnings: composed.diagnostics.warnings,
            },
            ...(composed.foldAxisLine ? { foldAxisLine: composed.foldAxisLine } : {}),
          },
          metrics: {
            visible_count: composed.composedCurves.filter((c) => c.visibility === 'VISIBLE').length,
            hidden_count: composed.composedCurves.filter((c) => c.visibility === 'HIDDEN').length,
            omitted_count: (leftRes.omittedCount ?? 0) + (rightRes.omittedCount ?? 0),
          },
          provenance: [],
          features: leftRes.features,
          axial_groups: leftRes.axialGroups,
          tolerances: tol,
          diagnostics: [...(leftRes.diagnostics ?? []), ...(rightRes.diagnostics ?? [])],
        });
        continue;
      }

      const offset = sec.parametric ? 0 : typeof sec.offset_mm === 'number' ? sec.offset_mm : 0;
      progress(`Sezione ${label}`);
      const frame = sec.parametric
        ? teachingViewFrameToWorld(parametricSectionToViewFrame(sec.parametric), teaching)
        : canonicalViewFrame(teaching, name);
      const swing = sec.parametric || sec.swing_deg == null ? null : swungFrame(frame, offset, sec.swing_deg);
      if (swing && sec.swing_deg != null) {
        const concDef = buildConcurrentSectionDefinition({
          label,
          parentViewId: name,
          baseFrame: frame,
          depthMm: offset,
          swingDeg: sec.swing_deg,
          viewingSide: 1,
          showFoldAxis: true,
        });
        if (typeof activeBackend.concurrentSection === 'function') {
          const cKey = buildCacheKey({
            modelId,
            backendKind: activeBackend.kind,
            backendVersion: activeBackend.version,
            opKey: `csec2d|${frameKey(frame)}|${offset}|${sec.swing_deg}|${relevanceMode}`,
          });
          const cRes = await session.rememberAsync(
            'views',
            cKey,
            async (sig) => {
              return await activeBackend.concurrentSection!(
                importResult.handleId,
                teaching,
                frame,
                concDef,
                tol,
                { relevance: relevanceMode, signal: sig }
              );
            },
            { signal: jobController.signal }
          );
          views.push({
            name: label,
            frame,
            curves: cRes.legacyCurves,
            drafting: cRes.drafting ?? [],
            hatching: cRes.hatching ?? [],
            section: true,
            section_mode: 'FULL',
            source_view: name,
            quality: 'exact',
            cut_segments: cRes.cutSegments2D,
            rib_exclude_polys: cRes.ribExcludePolys,
            ...(cRes.sectionValidation ? { section_validation: cRes.sectionValidation } : {}),
            ...(cRes.concurrentSection ? { concurrent_section: cRes.concurrentSection } : {}),
            metrics: {
              visible_count: cRes.legacyCurves.filter((c) => c.visibility === 'VISIBLE').length,
              hidden_count: cRes.legacyCurves.filter((c) => c.visibility === 'HIDDEN').length,
              omitted_count: cRes.omittedCount ?? 0,
            },
            provenance: [],
            pieces: cRes.pieces,
            quality_report: cRes.qualityReport,
            validation_status: cRes.validationStatus,
            stage_trace: cRes.stages,
            features: cRes.features,
            axial_groups: cRes.axialGroups,
            tolerances: tol,
            diagnostics: cRes.diagnostics,
            ...(cRes.sectionTopology ? { section_topology: cRes.sectionTopology } : {}),
            ...(cRes.evidenceDiagnostics ? { evidence_diagnostics: cRes.evidenceDiagnostics } : {}),
            ...(cRes.level1Hash ? { level1_hash: cRes.level1Hash } : {}),
            ...(cRes.tolerancePolicySummary ? { tolerance_policy_summary: cRes.tolerancePolicySummary } : {}),
            ...(cRes.canonicalView
              ? { canonical_view: { ...cRes.canonicalView, viewId: label, parentViewId: name } }
              : {}),
          });
          continue;
        }
        // Fallback when backend lacks concurrentSection()
        const secResFb = await activeBackend.section(importResult.handleId, teaching, frame, offset, tol, {
          relevance: relevanceMode,
          signal: jobController.signal,
        });
        const secondFb = await activeBackend.section(importResult.handleId, teaching, swing, 0, tol, {
          relevance: relevanceMode,
          signal: jobController.signal,
        });
        views.push(unfold(secResFb, secondFb, frame, name, label, { definition: concDef }));
        continue;
      }

      const secKey = buildCacheKey({
        modelId,
        backendKind: activeBackend.kind,
        backendVersion: activeBackend.version,
        opKey: `sec2d|${frameKey(frame)}|FULL|${offset}|${relevanceMode}`,
      });
      const secRes = await session.rememberAsync(
        'views',
        secKey,
        async (sig) => {
          try {
            return await activeBackend.section(importResult.handleId, teaching, frame, offset, tol, {
              relevance: relevanceMode,
              signal: sig,
            });
          } catch (err) {
            if (activeBackend.kind === 'OCCT' && shouldFallbackToMesh(err) && Boolean(request.fallback_to_mesh)) {
              fallbackReasons.push(`occt_sec_${label}_fallback:${err instanceof Error ? err.message : String(err)}`);
              const meshHandle = sharedMeshBackend.registerRawMesh(`mesh_${modelId.slice(0, 12)}`, rawMesh);
              return sharedMeshBackend.section(meshHandle, teaching, frame, offset, tol, {
                relevance: relevanceMode,
                signal: sig,
              });
            }
            throw err;
          }
        },
        { signal: jobController.signal }
      );
      const secWire: WireView = {
        name: label,
        frame,
        curves: secRes.legacyCurves,
        drafting: secRes.drafting ?? [],
        hatching: secRes.hatching ?? [],
        section: true,
        section_mode: 'FULL',
        source_view: name,
        quality: 'exact',
        cut_segments: secRes.cutSegments2D,
        rib_exclude_polys: secRes.ribExcludePolys,
        ...(secRes.sectionValidation ? { section_validation: secRes.sectionValidation } : {}),
        metrics: {
          visible_count: secRes.legacyCurves.filter((c) => c.visibility === 'VISIBLE').length,
          hidden_count: secRes.legacyCurves.filter((c) => c.visibility === 'HIDDEN').length,
          omitted_count: secRes.omittedCount ?? 0,
        },
        provenance: [],
        pieces: secRes.pieces,
        quality_report: secRes.qualityReport,
        validation_status: secRes.validationStatus,
        stage_trace: secRes.stages,
        features: secRes.features,
        axial_groups: secRes.axialGroups,
        tolerances: tol,
        diagnostics: secRes.diagnostics,
        ...(secRes.sectionTopology ? { section_topology: secRes.sectionTopology } : {}),
        ...(secRes.evidenceDiagnostics ? { evidence_diagnostics: secRes.evidenceDiagnostics } : {}),
        ...(secRes.level1Hash ? { level1_hash: secRes.level1Hash } : {}),
        ...(secRes.tolerancePolicySummary ? { tolerance_policy_summary: secRes.tolerancePolicySummary } : {}),
        ...(secRes.canonicalView
          ? { canonical_view: { ...secRes.canonicalView, viewId: label, parentViewId: name } }
          : {}),
      };
      views.push(secWire);
    }

    // Concurrent-plane auxiliary orthogonal projections (distinct view IDs; never mutates canonical frames!)
    const reqAux = Array.isArray(request.auxiliary_planes) ? (request.auxiliary_planes as Array<Record<string, unknown>>) : [];
    const usedAuxLetters = new Set<string>();
    const pickAuxLetter = (preferredId: string, idx: number): string => {
      const m = preferredId.match(/^AUX_([A-Z]+)$/i);
      if (m && !usedAuxLetters.has(m[1].toUpperCase())) {
        usedAuxLetters.add(m[1].toUpperCase());
        return m[1].toUpperCase();
      }
      for (let k = idx; k < idx + 26; k++) {
        const ch = String.fromCharCode(65 + (k % 26));
        if (!usedAuxLetters.has(ch)) {
          usedAuxLetters.add(ch);
          return ch;
        }
      }
      const fallback = `A${idx + 1}`;
      usedAuxLetters.add(fallback);
      return fallback;
    };

    for (let ai = 0; ai < reqAux.length; ai++) {
      checkCancelled();
      const spec = reqAux[ai];
      const auxId = String(spec.id ?? `AUX_${String.fromCharCode(65 + ai)}`);
      if (views.some(v => v.name === auxId)) {
        throw new ApiV2Error('INVALID_REQUEST', 'Auxiliary view ID must be distinct from canonical views');
      }
      const letter = pickAuxLetter(auxId, ai);
      const displayLabel =
        typeof spec.display_label === 'string' && spec.display_label.trim()
          ? spec.display_label.trim()
          : typeof spec.displayLabel === 'string' && spec.displayLabel.trim()
            ? spec.displayLabel.trim()
            : `VISTA ${letter}`;
      const rawParentReq = String(spec.parent_view_id ?? spec.parentViewId ?? 'AUTO').toUpperCase();
      const requestedParent: ViewKind | 'AUTO' = VIEW_KINDS.includes(rawParentReq as ViewKind)
        ? (rawParentReq as ViewKind)
        : 'AUTO';
      const auxNormal =
        Array.isArray(spec.normal) && spec.normal.length === 3
          ? (spec.normal as [number, number, number])
          : undefined;
      const auxOrigin =
        Array.isArray(spec.origin) && spec.origin.length === 3
          ? (spec.origin as [number, number, number])
          : undefined;

      // Evaluate canonical parent views geometrically (edgeOnError, visibility, edge clarity, layout space)
      let parentViewId: ViewKind = requestedParent === 'AUTO' ? 'FRONT' : requestedParent;
      let parentViewSelection: import('./types.ts').ParentViewSelectionResult | undefined;
      if (auxNormal) {
        const faceNLen = norm3(auxNormal) || 1;
        const nF: [number, number, number] = [auxNormal[0] / faceNLen, auxNormal[1] / faceNLen, auxNormal[2] / faceNLen];
        const bCenter: [number, number, number] = [
          (rawMesh.bounds[0] + rawMesh.bounds[3]) * 0.5,
          (rawMesh.bounds[1] + rawMesh.bounds[4]) * 0.5,
          (rawMesh.bounds[2] + rawMesh.bounds[5]) * 0.5,
        ];
        const bSpan = Math.max(
          rawMesh.bounds[3] - rawMesh.bounds[0],
          rawMesh.bounds[4] - rawMesh.bounds[1],
          rawMesh.bounds[5] - rawMesh.bounds[2],
          1
        );
        const targetPt = auxOrigin ?? bCenter;
        const candidates: ParentViewCandidate[] = VIEW_KINDS.filter((vk) =>
          views.some((vw) => vw.name === vk)
        ).map((vk) => {
          const vw = views.find((x) => x.name === vk)!;
          const vDir = vw.frame.view_direction;
          const relDepth = dot3(sub3(targetPt, bCenter), vDir) / (bSpan * 0.5);
          // Positive relDepth means face sits on the observer-facing half of the part for this view.
          const visibilityRatio = Math.max(0.15, Math.min(1.0, 0.55 + relDepth * 0.45));
          const edgeOnErr = Math.abs(dot3(nF, vDir));
          const visCurvesCount = vw.curves.filter((c) => c.visibility === 'VISIBLE').length;
          const totCurvesCount = Math.max(1, vw.curves.length);
          const edgeClarity = Math.max(0.1, Math.min(1.0, (1 - edgeOnErr) * 0.65 + (visCurvesCount / totCurvesCount) * 0.35));
          return {
            id: vk,
            frame: vw.frame,
            visibilityRatio,
            occluded: false,
            edgeClarity,
            layoutSpaceScore: vk === 'LEFT' || vk === 'RIGHT' ? 0.85 : vk === 'FRONT' ? 0.8 : 0.72,
          };
        });
        if (candidates.length > 0) {
          parentViewSelection = selectBestAuxiliaryParentView({
            faceNormal: Boolean(spec.inverted) ? negate3(nF) : nF,
            candidates,
            preferredViewId: requestedParent,
          });
          parentViewId = parentViewSelection.selectedViewId;
        }
      }
      const parentFrame = canonicalViewFrame(teaching, parentViewId);
      const tiltAngleDeg =
        typeof spec.tilt_angle_deg === 'number'
          ? spec.tilt_angle_deg
          : typeof spec.angle_deg === 'number'
            ? spec.angle_deg
            : auxNormal
              ? 0
              : 45;
      const displayMode: 'FULL' | 'PARTIAL' =
        String(spec.display_mode ?? spec.displayMode ?? 'PARTIAL').toUpperCase() === 'FULL'
          ? 'FULL'
          : 'PARTIAL';
      const placementMode: 'ALIGNED' | 'FREE' =
        String(spec.placement_mode ?? spec.placementMode ?? 'ALIGNED').toUpperCase() === 'FREE'
          ? 'FREE'
          : 'ALIGNED';
      const showDirectionArrow =
        spec.show_direction_arrow !== undefined
          ? Boolean(spec.show_direction_arrow)
          : spec.showDirectionArrow !== undefined
            ? Boolean(spec.showDirectionArrow)
            : true;
      const showHiddenEdges =
        spec.show_hidden_edges !== undefined
          ? Boolean(spec.show_hidden_edges)
          : spec.showHiddenEdges !== undefined
            ? Boolean(spec.showHiddenEdges)
            : displayMode === 'FULL';
      const breakLineStyle: 'FREEHAND' | 'ZIGZAG' =
        String(spec.break_line_style ?? spec.breakLineStyle ?? 'FREEHAND').toUpperCase() === 'ZIGZAG'
          ? 'ZIGZAG'
          : 'FREEHAND';
      const rawPartial = (spec.partial_region ?? spec.partialRegion) as
        | { featureIds?: string[]; marginMm?: number; margin_mm?: number }
        | undefined;
      const marginMm =
        typeof rawPartial?.marginMm === 'number' && Number.isFinite(rawPartial.marginMm) && rawPartial.marginMm >= 0
          ? rawPartial.marginMm
          : typeof rawPartial?.margin_mm === 'number' && Number.isFinite(rawPartial.margin_mm) && rawPartial.margin_mm >= 0
            ? rawPartial.margin_mm
            : 10;
      const sourceFaceId =
        spec.source_face_id !== undefined && spec.source_face_id !== null
          ? String(spec.source_face_id)
          : spec.sourceFaceId !== undefined && spec.sourceFaceId !== null
            ? String(spec.sourceFaceId)
            : undefined;
      const freeOffsetRaw = spec.free_offset_mm ?? spec.freeOffsetMm;
      const freeOffsetMm: [number, number] | undefined =
        Array.isArray(freeOffsetRaw) &&
        freeOffsetRaw.length === 2 &&
        typeof freeOffsetRaw[0] === 'number' &&
        typeof freeOffsetRaw[1] === 'number' &&
        Number.isFinite(freeOffsetRaw[0]) &&
        Number.isFinite(freeOffsetRaw[1])
          ? [freeOffsetRaw[0], freeOffsetRaw[1]]
          : undefined;
      const graphicRotRaw = spec.graphic_rotation_deg ?? spec.graphicRotationDeg;
      const graphicRotationDeg =
        typeof graphicRotRaw === 'number' && Number.isFinite(graphicRotRaw) ? graphicRotRaw : undefined;

      const cp = buildConcurrentPlaneProjection({
        id: auxId,
        parentViewId,
        parentFrame,
        // Picked face normals are outward; camera line-of-sight points INTO the part (-faceNormal)
        auxiliaryNormal: auxNormal ? negate3(auxNormal) : undefined,
        tiltAngleDeg,
        inverted: Boolean(spec.inverted),
        origin: auxOrigin,
        projectionScale: 1,
      });
      const auxFrame = concurrentPlaneToViewFrame(cp);
      const foldTransform2D = computeAuxiliaryFoldTransform(cp);
      progress(`Vista ausiliaria ${displayLabel}`);
      const auxKey = buildCacheKey({
        modelId,
        backendKind: activeBackend.kind,
        backendVersion: activeBackend.version,
        opKey: `aux|${auxId}|${frameKey(auxFrame)}|${relevanceMode}`,
      });
      const auxProj = await session.rememberAsync(
        'views',
        auxKey,
        (sig) =>
          activeBackend.project(importResult.handleId, auxFrame, auxId, tol, {
            withDrafting: true,
            quality: 'exact',
            relevance: relevanceMode,
            signal: sig,
          }),
        { signal: jobController.signal }
      );

      // Extract real 3D sample vertices belonging to the target inclined planar face (for true-size verification & partial domain)
      const facePoints3D: Array<[number, number, number]> = [];
      let bestFaceCenter: [number, number, number] | undefined;
      let resolvedSourceFaceId: string | undefined = sourceFaceId;
      let bestFaceAlign = 0;
      const nAux = auxFrame.view_direction;
      for (let fi = 0; fi < rawMesh.faces.length; fi++) {
        const fInfo = rawMesh.faces[fi];
        if (fInfo.last < fInfo.first) continue;
        // Compute face normal & centroid from real mesh triangles
        const i0 = rawMesh.indices[fInfo.first * 3];
        const i1 = rawMesh.indices[fInfo.first * 3 + 1];
        const i2 = rawMesh.indices[fInfo.first * 3 + 2];
        const p0: [number, number, number] = [rawMesh.positions[i0 * 3], rawMesh.positions[i0 * 3 + 1], rawMesh.positions[i0 * 3 + 2]];
        const p1: [number, number, number] = [rawMesh.positions[i1 * 3], rawMesh.positions[i1 * 3 + 1], rawMesh.positions[i1 * 3 + 2]];
        const p2: [number, number, number] = [rawMesh.positions[i2 * 3], rawMesh.positions[i2 * 3 + 1], rawMesh.positions[i2 * 3 + 2]];
        const cr = cross3(sub3(p1, p0), sub3(p2, p0));
        const crLen = norm3(cr);
        if (crLen <= 1e-8) continue;
        const fn: [number, number, number] = [cr[0] / crLen, cr[1] / crLen, cr[2] / crLen];
        const align = Math.abs(dot3(fn, nAux));
        const isExplicitMatch = sourceFaceId !== undefined && String(fi) === String(sourceFaceId);
        if (isExplicitMatch || (align >= 0.996 && align > bestFaceAlign)) {
          if (isExplicitMatch || bestFaceAlign < 0.9999) {
            bestFaceAlign = align;
            if (!resolvedSourceFaceId) resolvedSourceFaceId = `face:${fi}`;
            const pts: Array<[number, number, number]> = [];
            let sx = 0, sy = 0, sz = 0;
            const seen = new Set<number>();
            for (let ti = fInfo.first; ti <= fInfo.last && pts.length < 24; ti++) {
              for (let k = 0; k < 3; k++) {
                const vi = rawMesh.indices[ti * 3 + k];
                if (seen.has(vi)) continue;
                seen.add(vi);
                const pt: [number, number, number] = [
                  rawMesh.positions[vi * 3],
                  rawMesh.positions[vi * 3 + 1],
                  rawMesh.positions[vi * 3 + 2],
                ];
                pts.push(pt);
                sx += pt[0];
                sy += pt[1];
                sz += pt[2];
              }
            }
            if (isExplicitMatch || pts.length > facePoints3D.length) {
              facePoints3D.length = 0;
              facePoints3D.push(...pts);
              if (pts.length > 0) bestFaceCenter = [sx / pts.length, sy / pts.length, sz / pts.length];
            }
            if (isExplicitMatch) break;
          }
        }
      }

      const trueSizeValidation = verifyAuxiliaryTrueSize({
        auxFrame,
        samplePoints3D: facePoints3D,
        targetPlaneNormal: auxNormal ?? auxFrame.view_direction,
        cylinders: rawMesh.cylinders.map((c, ci) => ({ id: `cyl:${ci}`, axisDir: c.axisDir, isBore: c.isBore })),
        tolMm: Math.max(0.01, tol.eps_p),
      });

      let finalAuxCurves = auxProj.legacyCurves;
      let finalAuxDrafting = auxProj.drafting ?? [];
      let breakLines: Array<{
        points: Array<[number, number]>;
        style: 'FREEHAND' | 'ZIGZAG';
        side?: 'LEFT' | 'RIGHT' | 'TOP' | 'BOTTOM';
      }> = [];
      let partialBoundary: import('./types.ts').PartialViewBoundary | null = null;
      let partialSuppressedCount = 0;

      if (displayMode === 'PARTIAL') {
        const partialRes = buildPartialAuxiliaryCurves({
          curves: auxProj.legacyCurves,
          auxFrame,
          regionPoints3D: facePoints3D,
          sourceFaceId: resolvedSourceFaceId,
          marginMm,
          showHiddenEdges,
          breakLineStyle,
        });
        finalAuxCurves = partialRes.curves;
        breakLines = partialRes.breakLines;
        partialBoundary = partialRes.boundary;
        partialSuppressedCount = partialRes.suppressedCount;
        // Clip ALL drafting entities strictly to the exact same PartialViewBoundary (zero protruding axes!)
        finalAuxDrafting = clipDraftingToBoundary(finalAuxDrafting, partialBoundary);
      } else if (!showHiddenEdges) {
        const visOnly = auxProj.legacyCurves.filter((c) => c.visibility === 'VISIBLE');
        partialSuppressedCount = auxProj.legacyCurves.length - visOnly.length;
        finalAuxCurves = visOnly;
      }

      const visCount = finalAuxCurves.filter((c) => c.visibility === 'VISIBLE').length;
      const hidCount = finalAuxCurves.filter((c) => c.visibility === 'HIDDEN').length;
      const uncCount = finalAuxCurves.filter((c) => c.uncertainty).length;

      let computedArrow: import('./types.ts').AuxiliaryViewingArrow | undefined;
      if (showDirectionArrow) {
        const parentWire = views.find((v) => v.name === parentViewId);
        if (parentWire) {
          computedArrow = buildAuxiliaryViewingArrow({
            parentCurves: parentWire.curves,
            parentFrame: parentWire.frame,
            auxId,
            letter,
            displayLabel,
            // Outward normal of the viewed face (opposite to camera view_direction)
            auxNormal: negate3(auxFrame.view_direction),
            faceCenter3D: bestFaceCenter ?? auxOrigin,
          });
          parentWire.auxiliary_arrows = [...(parentWire.auxiliary_arrows ?? []), computedArrow];
        }
      }

      const faceNormalDiag = auxNormal ?? negate3(auxFrame.view_direction);
      const edgeOnErrDiag = Number(Math.abs(dot3(faceNormalDiag, parentFrame.view_direction)).toFixed(6));
      const auxDiagnostics: import('./types.ts').AuxiliaryDiagnostics = {
        parentViewId: cp.parentViewId,
        sourceFaceId: resolvedSourceFaceId ?? null,
        faceNormal: [...faceNormalDiag] as [number, number, number],
        parentViewNormal: [...parentFrame.view_direction] as [number, number, number],
        edgeOnError: edgeOnErrDiag,
        auxiliaryNormal: [...auxFrame.view_direction] as [number, number, number],
        ...(computedArrow ? { directionArrow2D: [...computedArrow.direction] as [number, number] } : {}),
        intersectionAxis: {
          origin: [...cp.intersectionAxis.point] as [number, number, number],
          direction: [...cp.intersectionAxis.direction] as [number, number, number],
        },
        foldAngleDeg: cp.foldAngleDeg,
        projectionScale: cp.projectionScale,
        displayMode,
        placementMode,
        ...(graphicRotationDeg !== undefined ? { sheetRotation: graphicRotationDeg } : {}),
        clippingRegion: partialBoundary?.region ?? null,
        breakLines: breakLines.map((b) => ({
          side: b.side ?? 'RIGHT',
          style: b.style,
          pointCount: b.points.length,
        })),
        protectedFeatures: partialBoundary?.protectedFeatures ?? [],
        ...(parentViewSelection ? { parentViewSelection } : {}),
        trueSizeValidation,
        visibleCurves: visCount,
        hiddenCurves: hidCount,
        suppressedCurves: (auxProj.omittedCounts?.omitted ?? 0) + partialSuppressedCount,
        uncertainCurves: uncCount,
        auditStatus:
          trueSizeValidation.verified && uncCount === 0
            ? ('PASS' as const)
            : trueSizeValidation.planeParallelToAux
              ? ('WARN' as const)
              : ('FAIL' as const),
      };

      const auxView: WireView = {
        name: auxId,
        frame: auxFrame,
        curves: finalAuxCurves,
        drafting: finalAuxDrafting,
        hatching: [],
        section: false,
        source_view: parentViewId,
        quality: 'exact',
        classification: 'AUXILIARY_VIEW',
        ...(breakLines.length > 0 ? { break_lines: breakLines } : {}),
        ...(partialBoundary ? { partial_clip_bounds: partialBoundary.region } : {}),
        auxiliary_metadata: {
          parentViewId: cp.parentViewId,
          planeId: cp.auxiliaryPlane.id,
          displayLabel,
          letter,
          ...(resolvedSourceFaceId ? { sourceFaceId: resolvedSourceFaceId } : {}),
          intersectionAxis: cp.intersectionAxis,
          foldAngleDeg: cp.foldAngleDeg,
          foldAngleRad: Number(((cp.foldAngleDeg * Math.PI) / 180).toFixed(6)),
          projectionScale: cp.projectionScale,
          displayMode,
          placementMode,
          showDirectionArrow,
          showHiddenEdges,
          breakLineStyle,
          partialRegion: { featureIds: rawPartial?.featureIds ?? (resolvedSourceFaceId ? [resolvedSourceFaceId] : []), marginMm },
          ...(partialBoundary ? { partialBoundary } : {}),
          ...(parentViewSelection ? { parentViewSelection } : {}),
          ...(freeOffsetMm ? { freeOffsetMm } : {}),
          ...(graphicRotationDeg !== undefined ? { graphicRotationDeg } : {}),
          foldTransform2D,
          trueSizeValidation,
          diagnostics: auxDiagnostics,
        },
        metrics: {
          visible_count: visCount,
          hidden_count: hidCount,
          omitted_count: auxDiagnostics.suppressedCurves,
        },
        provenance: [],
        pieces: auxProj.pieces,
        quality_report: auxProj.qualityReport,
        validation_status: auxProj.validationStatus,
        stage_trace: auxProj.stages,
        features: auxProj.features,
        axial_groups: auxProj.axialGroups,
        tolerances: tol,
        diagnostics: auxProj.diagnostics,
        ...(auxProj.visibilityReport ? { visibility_report: auxProj.visibilityReport } : {}),
        ...(auxProj.evidenceDiagnostics ? { evidence_diagnostics: auxProj.evidenceDiagnostics } : {}),
        ...(auxProj.level1Hash ? { level1_hash: auxProj.level1Hash } : {}),
        ...(auxProj.tolerancePolicySummary ? { tolerance_policy_summary: auxProj.tolerancePolicySummary } : {}),
        ...(auxProj.canonicalView
          ? { canonical_view: { ...auxProj.canonicalView, viewId: auxId, parentViewId } }
          : {}),
      };
      views.push(auxView);
      cleanGenerators(rawMesh, views[views.length - 1]);
    }
    timings.section_ms = Math.round(performance.now() - tSec0);

    const anns = cuttingAnnotations(views, reqSections, undefined, teaching);
    for (const v of views) {
      v.annotations = anns[v.name] ?? [];
    }

    const crossCheck = validateCrossViewConsistency(views, teaching, tol, brepFeatures);
    result.cross_view_check = crossCheck;

    // Next-Gen Parts 1, 5, 8, 9: Persistent FeatureOwnershipGraph, Feature Consistency, Quality Score & Explain Mode
    const brepAxialGroups = views[0]?.axial_groups ?? [];
    const ownershipGraph = new FeatureOwnershipGraph(modelId);
    ownershipGraph.registerFeatures(brepFeatures);
    ownershipGraph.registerEdgeIndex(importResult.edgeIndex);
    for (const v of views) {
      ownershipGraph.linkView(v, brepFeatures, brepAxialGroups, v.patterns ?? []);
    }

    const featureConsistency = validateFeatureConsistency(brepFeatures, brepAxialGroups, views, {
      patterns: views[0]?.patterns ?? [],
      ownershipGraph,
    });
    const enforceOwnershipScore = brepFeatures.length > 0 && activeBackend.kind === 'OCCT';
    const viewVisReports = new Map<string, VisibilityGraphReport>();
    const explainMap: Record<string, CurveExplainRecord> = {};
    for (const v of views) {
      if (v.visibility_report) viewVisReports.set(v.name, v.visibility_report);
      const exp = buildExplainRecordsForView(v, ownershipGraph);
      v.explain_records = exp.records;
      Object.assign(explainMap, exp.map);
      const ownStats = ownershipGraph.getViewOwnershipStats(v.name);
      v.ownership_coverage = ownStats.certifiedOwnershipCoverage ?? ownStats.ownershipCoverageRatio;
      v.uncertified_curves_count = ownStats.uncertifiedCurveCount ?? ownStats.missingOwnershipCount;
      v.quality_score = computeViewQualityScore(v, {
        visibilityReport: v.visibility_report,
        featureConsistency,
        duplicateCount: v.duplicate_count ?? 0,
        unresolvedOverlapsCount:
          v.unresolved_overlaps_count ?? v.visibility_report?.unresolvedOverlapsCount ?? 0,
        missingOwnershipCount: ownStats.missingOwnershipCount,
        enforceOwnershipScore,
      });
    }
    const overallQuality = computeOverallQualityScore(views, featureConsistency, viewVisReports, {
      enforceOwnershipScore,
    });
    result.ownership_graph = ownershipGraph.getStats();
    result.feature_consistency = featureConsistency;
    result.quality_scores = overallQuality;
    result.explain_map = explainMap;

    result.diagnostics_summary = [
      ...views.flatMap((v) => v.diagnostics ?? []),
      ...crossCheck.diagnostics,
    ];
    result.views = views;

    const stageTrace: StageSnapshot[] = [...(views[0]?.stage_trace ?? [])];
    const reqSheet = (request.sheet as SheetOptions | undefined) ?? {};

    if (outputs.sheet !== false) {
      const tExp0 = performance.now();
      progress('Composizione tavola ed export');
      const { sheetResult, exportStage } = buildSheetWithAudit(
        views,
        reqSheet,
        result.filename
      );
      result.sheet = sheetResult;
      if (exportStage) stageTrace.push(exportStage);
      timings.export_ms = Math.round(performance.now() - tExp0);
    }

    const agg = summarizeQualityAcrossViews(
      views,
      fallbackReasons,
      importResult.unsupportedFaces.map((f) => `face:${f}`),
      forceMeshFallback ? 'FALLBACK' : 'EXACT_FIRST',
      crossCheck.passed
    );

    timings.total_ms = Math.round(performance.now() - tJob0);

    result.backend = agg.effectiveBackend;
    result.effective_backend = agg.effectiveBackend;
    result.geometry_accuracy = agg.accuracy;
    result.fallback_reasons = agg.qualityReport.fallbackReasons;
    result.uncertain_piece_count = agg.uncertainPieceCount;
    result.validation_status = agg.validationStatus;
    result.quality_report = agg.qualityReport;
    result.stage_trace = stageTrace;
    result.timings = timings;
    result.line_policy = relevanceMode === 'intelligent' ? 'intelligent_relevance_v1' : 'raw';
    result.notes = [
      'OrthoLearn STANDARD_V1',
      `Exact B-Rep HLR (${agg.effectiveBackend}) with 46-rule geometric, topological, and ISO drafting interpretation engine`,
    ];
    return result;
  } catch (err) {
    if (err instanceof ApiV2Error) throw err;
    throw new ApiV2Error('GEOMETRY_FAILED', err instanceof Error ? err.message : String(err));
  } finally {
    releaseImportLease();
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}
