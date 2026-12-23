/**
 * SolidCraft HLR TypeScript Engine Backend (Solution B).
 *
 * Uses OCCT ONLY for STEP import, exact B-Rep extraction (`EXTRACT_BREP`),
 * display mesh generation, and boolean `section` operations (explicitly labeled
 * with `fallbackReasons`).
 *
 * Orthographic projection, silhouettes, ray-surface visibility classification,
 * non-destructive covering, and exact conic/line curve output run through the
 * faithful TypeScript port of SolidCraft's `solidcore-hlr` pipeline:
 *   `prepare` -> `hiddenLines` -> `silhouettes` -> `cover` -> `joinEdgeOn` -> `pieceGeometry`.
 *
 * Notice: No Rust toolchain (`rustc`/`cargo`) is available in this runtime;
 * native Rust `SolidCoreBackend` continues to report `UNAVAILABLE` honestly.
 */

import {
  ApiV2Error,
  type BackendHealthStatus,
  type BackendKind,
  type CurveData,
  type DraftEntityData,
  type MeshData,
  type ProjectedPiece,
  type ProjectionQuality,
  type RuleDiagnosticRecord,
  type TeachingFrame,
  type ViewFrame,
} from '../types.ts';
import type { ProjectionTolerances } from '../tolerances.ts';
import { buildAdaptiveDrafting, resolveDraftingCollinearity } from '../drafting.ts';
import {
  filterDraftingByRetainedCurves,
  interpretViewCurves,
  type RelevanceMode,
} from '../relevance.ts';
import { classifyPrimitive } from '../projection.ts';
import { StageTraceCollector } from '../geometry/sourceProvenance.ts';
import { validateViewAgainstIndependentOracle } from '../geometry/silhouetteValidator.ts';
import {
  buildCertifiedLevel1GeometryFromPieces,
  cloneEvidenceCurve,
  hashLevel1Geometry,
  type TechnicalViewRepresentation,
} from '../geometry/projectionEvidence.ts';
import {
  boundingBoxDiagonalMm,
  formatTolerancePolicySummary,
  tolerancePolicyFromProjectionTolerances,
} from '../geometry/tolerancePolicy.ts';
import { resolveEvidenceCoincidencePass } from '../geometry/coincidenceResolver.ts';
import { toCanonicalViewDefinitionFromFrame } from '../geometry/canonicalViews.ts';
import { buildViewDiagnostics } from '../geometry/diagnosticsBuilder.ts';
import { classifyProjectionCurve, hasSelfIntersection2D, type GeometryPrimitiveType } from '../projectionV3.ts';
import { VisibilityResolver } from '../nextgen/visibilityGraph.ts';
import { CoincidentCurveResolverV2 } from '../nextgen/coincidenceResolverV2.ts';
import { enrichCurvesWithSemantics } from '../nextgen/semanticClassifier.ts';
import { defaultIsoRuleEngine } from '../nextgen/isoRuleEngine.ts';
import { FeatureOwnershipGraph } from '../nextgen/FeatureOwnershipGraph.ts';
import {
  adaptOcctBrepToSolidCraft,
  convertSolidCraftDrawingToPieces,
  viewFrameToSolidCraftView,
  type AdapterResult,
  type RawOcctBrepPayload,
} from '../solidcraft/occtBrepAdapter.ts';
import { hiddenLines, prepare, type Prepared } from '../solidcraft/hlr.ts';
import { defaultOptions, identityPlacement, type Drawing, type Stats as ScStats } from '../solidcraft/types.ts';
import {
  ensureProjectedPieceFromCurve,
  evaluateParametricSeamsR047,
  OcctBackend,
  pieceToLegacyCurve,
} from './occtBackend.ts';
import type {
  BackendImportResult,
  BackendPrepareResult,
  BackendProjectOptions,
  BackendProjectResult,
  BackendSectionOptions,
  BackendSectionResult,
  BackendStats,
  ProjectionBackend,
} from './projectionBackend.ts';

export const SOLIDCRAFT_TS_ENGINE_VERSION = 'solidcraft-hlr-ts-port-v1';

interface CachedPreparedBrep {
  raw: RawOcctBrepPayload;
  adapter: AdapterResult;
  prepared: Prepared;
  extractMs: number;
  adaptMs: number;
  prepareMs: number;
}

export interface SolidCraftTimingBreakdown {
  extractBrepMs: number;
  adaptBrepMs: number;
  prepareMs: number;
  hlrProjectMs: number;
  convertMs: number;
  normalizeMs: number;
  totalMs: number;
  scStats?: ScStats;
}

export class SolidCraftTsBackend implements ProjectionBackend {
  readonly kind: BackendKind = 'SOLIDCORE';
  readonly version = SOLIDCRAFT_TS_ENGINE_VERSION;

  private readonly occt: OcctBackend;
  private readonly cache = new Map<string, CachedPreparedBrep>();
  private completedTasks = 0;
  private failedTasks = 0;
  public readonly lastTimings = new Map<string, SolidCraftTimingBreakdown>();

  constructor(occt: OcctBackend) {
    this.occt = occt;
  }

  async health(): Promise<BackendHealthStatus> {
    return this.occt.health();
  }

  getStats(): BackendStats {
    const base = this.occt.getStats();
    return {
      ...base,
      completedTasks: this.completedTasks,
      failedTasks: this.failedTasks,
      loadedHandles: this.cache.size,
    };
  }

  async importStep(
    stepBytes: Uint8Array,
    filename: string,
    opts?: { signal?: AbortSignal; timeoutMs?: number; deflectionMm?: number }
  ): Promise<BackendImportResult> {
    const res = await this.occt.importStep(stepBytes, filename, opts);
    return { ...res, backendKind: 'SOLIDCORE' };
  }

  async ensurePrepared(
    handleId: string,
    opts?: { signal?: AbortSignal; timeoutMs?: number }
  ): Promise<CachedPreparedBrep> {
    const existing = this.cache.get(handleId);
    if (existing) return existing;

    const tExt0 = performance.now();
    const raw = await this.occt.extractBrep(handleId, opts);
    const extractMs = performance.now() - tExt0;

    const tAdapt0 = performance.now();
    const adapter = adaptOcctBrepToSolidCraft(raw);
    const adaptMs = performance.now() - tAdapt0;

    const tPrep0 = performance.now();
    const prepared = prepare(adapter.brep, defaultOptions());
    const prepareMs = performance.now() - tPrep0;

    const entry: CachedPreparedBrep = { raw, adapter, prepared, extractMs, adaptMs, prepareMs };
    this.cache.set(handleId, entry);
    return entry;
  }

  async prepare(
    handleId: string,
    opts?: { signal?: AbortSignal; timeoutMs?: number }
  ): Promise<BackendPrepareResult> {
    const t0 = performance.now();
    const entry = await this.ensurePrepared(handleId, opts);
    return {
      handleId,
      edgeCount: entry.adapter.brep.edges.length,
      faceCount: entry.adapter.brep.faces.length,
      durationMs: Math.round(performance.now() - t0),
    };
  }

  /**
   * Run raw SolidCraft HLR directly (for unit tests, diagnostics & side-by-side comparison).
   */
  async projectRawDrawing(
    handleId: string,
    vf: ViewFrame,
    opts?: { signal?: AbortSignal; timeoutMs?: number }
  ): Promise<{ drawing: Drawing; entry: CachedPreparedBrep; hlrMs: number }> {
    const entry = await this.ensurePrepared(handleId, opts);
    const view = viewFrameToSolidCraftView(vf);
    const tHlr0 = performance.now();
    const drawing = hiddenLines([entry.prepared], [identityPlacement()], view, defaultOptions());
    const hlrMs = performance.now() - tHlr0;
    return { drawing, entry, hlrMs };
  }

  async project(
    handleId: string,
    vf: ViewFrame,
    viewName: string,
    tol: ProjectionTolerances,
    opts?: BackendProjectOptions
  ): Promise<BackendProjectResult> {
    const t0 = performance.now();
    const rec = this.occt.getHandleRecord(handleId);
    if (!rec) throw new ApiV2Error('NOT_FOUND', `Unknown model handle ${handleId}`, 404);

    let entry: CachedPreparedBrep;
    try {
      entry = await this.ensurePrepared(handleId, { signal: opts?.signal, timeoutMs: opts?.timeoutMs });
    } catch (err) {
      this.failedTasks++;
      const fallback = await this.occt.project(handleId, vf, viewName, tol, opts);
      return {
        ...fallback,
        fallbackReasons: [
          ...fallback.fallbackReasons,
          `solidcraft_brep_extract_failed:${err instanceof Error ? err.message : String(err)}`,
        ],
      };
    }

    // Never silently mix kernels inside a single view curve list:
    // if B-Rep extraction reported unsupported surfaces/curves, route the whole view cleanly to OCCT.
    if (entry.adapter.hasUnsupportedGeometry) {
      const types = Array.from(new Set(entry.adapter.unsupportedEntities.map((u) => u.occtType)));
      const fallback = await this.occt.project(handleId, vf, viewName, tol, opts);
      return {
        ...fallback,
        fallbackReasons: [
          ...fallback.fallbackReasons,
          `solidcraft_unsupported_brep:${types.join(',')}`,
        ],
      };
    }

    const view = viewFrameToSolidCraftView(vf);
    let drawing: Drawing;
    let hlrMs = 0;
    try {
      const tHlr0 = performance.now();
      drawing = hiddenLines(
        [entry.prepared],
        [identityPlacement()],
        view,
        defaultOptions()
      );
      hlrMs = performance.now() - tHlr0;
    } catch (err) {
      this.failedTasks++;
      const fallback = await this.occt.project(handleId, vf, viewName, tol, opts);
      return {
        ...fallback,
        fallbackReasons: [
          ...fallback.fallbackReasons,
          `solidcraft_hlr_runtime_error:${err instanceof Error ? err.message : String(err)}`,
        ],
      };
    }

    // Convert SolidCraft Drawing -> OrthoLab2 ProjectedPiece[]
    const tConv0 = performance.now();
    const conv = convertSolidCraftDrawingToPieces(drawing, handleId, viewName, vf, entry.adapter, {
      includeCovered: false,
      includeSeams: false,
    });
    const convertMs = performance.now() - tConv0;

    // If SolidCraft returned zero pieces on a non-empty B-Rep, escalate explicitly to OCCT
    if (conv.pieces.length === 0 && entry.adapter.brep.faces.length > 0) {
      const fallback = await this.occt.project(handleId, vf, viewName, tol, opts);
      return {
        ...fallback,
        fallbackReasons: [...fallback.fallbackReasons, 'solidcraft_empty_drawing_output'],
      };
    }

    const tNorm0 = performance.now();
    const relevance: RelevanceMode = opts?.relevance ?? 'intelligent';
    const qualityMode = opts?.quality ?? 'exact';
    const trace = new StageTraceCollector();
    const rawPieces = conv.pieces;
    trace.record('A_CANDIDATES', rawPieces, [], true);

    // Level 1 (Immutable): freeze raw SolidCraft HLR output before ANY filtering or deduplication
    const tolPolicy = tolerancePolicyFromProjectionTolerances(tol, boundingBoxDiagonalMm(rec.bounds));
    const level1 = buildCertifiedLevel1GeometryFromPieces(
      viewName,
      handleId,
      rawPieces,
      tolPolicy.maxChordalErrorMm,
      'OCCT_BREP'
    );
    const level1Hash = hashLevel1Geometry(level1);

    // R047 seam pass (SolidCraft already filters interior seams unless sharp/boundary)
    const { kept: nonSeamPieces, suppressedSeams } = evaluateParametricSeamsR047(rawPieces, tol.eps_p);
    trace.record(
      'B_HLR_RAW',
      nonSeamPieces,
      suppressedSeams.map((s) => ({
        sourceRefId: s.source.edgeId ?? s.id,
        operation: 'SUPPRESS' as const,
        ruleId: 'R047',
        toleranceMm: tol.eps_p,
        evidence: 'Interior parametric seam suppressed while keeping boundary seams as OUTLINE',
        outcome: 'OK' as const,
      })),
      true
    );

    // Note: SolidCraft `coverPieces` already resolved covered intervals non-destructively!
    trace.record('C_COVERAGE', nonSeamPieces, [], true);

    const brep = this.occt.getBrepAnalysis(handleId, tol);
    const ownershipGraph = new FeatureOwnershipGraph(handleId);
    ownershipGraph.registerFeatures(brep.features);
    ownershipGraph.registerEdgeIndex(rec.edgeIndex);
    const ownedPieces = ownershipGraph.enrichPiecesWithBrepFeatures(
      nonSeamPieces,
      brep,
      rec.rawMesh,
      vf
    );

    const preCurves: CurveData[] = [];
    let rejectedV3Artifacts = 0;
    for (let i = 0; i < ownedPieces.length; i++) {
      const legacy = pieceToLegacyCurve(ownedPieces[i], tol, i);
      if (!legacy) continue;
      const primType: GeometryPrimitiveType =
        legacy.primitive?.type === 'circle'
          ? 'CIRCLE'
          : legacy.primitive?.type === 'arc'
            ? 'ARC'
            : legacy.primitive?.type === 'ellipse'
              ? 'ELLIPSE'
              : legacy.primitive?.type === 'spline'
                ? 'BSPLINE'
                : 'POLYLINE';
      const hasNoProv =
        legacy.provenance?.sourceEdgeId === undefined &&
        (legacy.provenance?.sourceFaceIds?.length ?? 0) === 0;
      const selfCrossing =
        hasNoProv &&
        legacy.points.length >= 4 &&
        hasSelfIntersection2D(legacy.points.map(([x, y]) => ({ x, y })));
      const cls = classifyProjectionCurve({
        sourceEdgeId:
          legacy.provenance?.sourceEdgeId !== undefined ? String(legacy.provenance.sourceEdgeId) : undefined,
        sourceFaceIds: (legacy.provenance?.sourceFaceIds ?? []).map(String),
        visibility: legacy.visibility === 'HIDDEN' ? 'HIDDEN' : 'VISIBLE',
        geometryType: primType,
        isTangent: legacy.kind === 'TANGENT_FILLET',
        hasApparentSelfCrossing: selfCrossing,
      });
      if (!cls.accepted) {
        rejectedV3Artifacts++;
        continue;
      }
      preCurves.push(legacy);
    }

    const interpreted = interpretViewCurves(preCurves, {
      cylinders: rec.rawMesh.cylinders,
      cones: rec.rawMesh.cones,
      viewFrame: vf,
      mode: relevance,
      tol,
      viewName,
      reclassify: classifyPrimitive,
    });

    const vgRes = new VisibilityResolver({
      features: brep.features,
      ownershipGraph,
      collinearTolMm: Math.max(0.08, tol.eps_p * 1.5),
    }).resolve(interpreted.curves);
    const coinV2 = new CoincidentCurveResolverV2({
      features: brep.features,
      hausdorffTolMm: Math.max(tolPolicy.geometricCoincidenceMm, tol.eps_p * 1.5),
      policy: tolPolicy,
    }).resolve(vgRes.curves);
    const semanticCurves = enrichCurvesWithSemantics(coinV2.curves, brep.features);
    const unresolvedOverlapsCount = Math.max(
      vgRes.report.unresolvedOverlapsCount ?? 0,
      coinV2.unresolvedOverlapsCount
    );

    const finalPieces: ProjectedPiece[] = semanticCurves.map((c, i) => ({
      ...ensureProjectedPieceFromCurve(c, handleId, i),
      geometryBackend: 'SOLIDCORE',
      visibilityBackend: 'SOLIDCORE',
    }));
    trace.record('D_CLASSIFICATION', finalPieces, [], true);

    let drafting: DraftEntityData[] = [];
    let draftDiagnostics: RuleDiagnosticRecord[] = [];
    let finalLegacyCurves: CurveData[] = semanticCurves;
    if (opts?.withDrafting !== false) {
      const builtDraft = buildAdaptiveDrafting({
        curves: semanticCurves,
        cylinders: rec.rawMesh.cylinders,
        cones: rec.rawMesh.cones,
        vf,
        tol,
        axialGroups: brep.axialGroups,
        features: brep.features,
        viewName,
        viewRegime: interpreted.stats.view_regime,
      });
      drafting =
        relevance === 'intelligent'
          ? filterDraftingByRetainedCurves(builtDraft.drafting, semanticCurves, interpreted.stats.view_regime, tol)
          : builtDraft.drafting;
      drafting = resolveDraftingCollinearity(drafting, semanticCurves, brep.axialGroups, tol);
      const isoEval = defaultIsoRuleEngine.evaluate({
        viewName,
        vf,
        curves: semanticCurves,
        drafting,
        cylinders: rec.rawMesh.cylinders,
        cones: rec.rawMesh.cones,
        axisOvershootMm: tol.axis_overshoot_model_mm,
      });
      finalLegacyCurves = isoEval.curves;
      drafting = isoEval.drafting;
      draftDiagnostics = [...builtDraft.diagnostics, ...isoEval.diagnostics];
    }

    ownershipGraph.linkView(
      {
        name: viewName,
        frame: vf,
        curves: finalLegacyCurves,
        drafting,
        hatching: [],
        section: false,
        metrics: {},
        provenance: [],
        features: brep.features,
        axial_groups: brep.axialGroups,
      },
      brep.features,
      brep.axialGroups
    );
    const ownStats = ownershipGraph.getViewOwnershipStats(viewName);
    const certifiedPieces: ProjectedPiece[] = finalLegacyCurves.map((c, i) => ({
      ...ensureProjectedPieceFromCurve(c, handleId, i),
      geometryBackend: 'SOLIDCORE',
      visibilityBackend: 'SOLIDCORE',
    }));
    trace.record('E_DRAFTING_SCENE', certifiedPieces, [], true);

    const oracle = validateViewAgainstIndependentOracle(
      certifiedPieces,
      rec.rawMesh,
      brep.features,
      vf,
      tol,
      viewName,
      ownedPieces
    );

    let analyticPieces = 0;
    let boundedPieces = 0;
    let sampledPieces = 0;
    let uncertainPieces = 0;
    for (const p of certifiedPieces) {
      if (p.accuracy.kind === 'ANALYTIC') analyticPieces++;
      else if (p.accuracy.kind === 'BOUNDED') boundedPieces++;
      else sampledPieces++;
      if (p.visibility === 'UNCERTAIN') uncertainPieces++;
    }

    const fallbackReasons = drawing.unsupported.map((u) => `sc_hlr_unsupported:${u.reason}`);
    const qualityReport: ProjectionQuality = {
      backend: 'SOLIDCORE',
      geometryBackend: 'SOLIDCORE',
      visibilityBackend: 'SOLIDCORE',
      engineVersion: this.version,
      mode: qualityMode === 'preview' ? 'PREVIEW' : 'EXACT_FIRST',
      analyticPieces,
      boundedPieces,
      sampledPieces,
      uncertainPieces,
      fallbackReasons,
      unsupportedFaces: drawing.unsupported
        .filter((u) => u.face !== undefined)
        .map((u) => `face:${u.face}`),
      validationStatus: oracle.validationStatus,
      validated: oracle.validationStatus === 'PASS',
    };

    const diagnostics: RuleDiagnosticRecord[] = [
      ...brep.diagnostics,
      ...oracle.diagnostics,
      ...draftDiagnostics,
      {
        ruleId: 'R042',
        view: viewName,
        targetId: `${finalLegacyCurves.length}_curves`,
        operation: 'solidcraft_hlr_ts_projection',
        residualOrTolerance: `analytic=${analyticPieces}, bounded=${boundedPieces}, uncertain=${uncertainPieces}, covered=${conv.stats.coveredPieces}, v3_rejected=${rejectedV3Artifacts}, sil=${conv.stats.silhouettePieces}`,
        outcome: oracle.validationStatus === 'FAIL' ? 'FAIL' : 'OK',
        reason: `SolidCraft HLR (TS port) ${viewName}: hlr=${Math.round(hlrMs)}ms, regime=${interpreted.stats.view_regime}, status=${oracle.validationStatus}`,
      },
    ];

    const finalCurveIds = new Set(
      finalLegacyCurves.map((c) => c.provenance?.curveId).filter((id): id is string => Boolean(id))
    );
    const nowIso = new Date().toISOString();
    const level2Curves = level1.curves.map((c) => {
      const cloned = cloneEvidenceCurve(c);
      if (finalCurveIds.size > 0 && !finalCurveIds.has(cloned.curveId)) {
        cloned.suppressed = true;
        cloned.suppressionReason = 'Filtrata/unificata nella vista tecnica finale (SolidCraft L2).';
        cloned.auditTrail.push({
          stage: 'D_CLASSIFICATION',
          action: 'SUPPRESS',
          reason: cloned.suppressionReason,
          previousState: { suppressed: false },
          timestampIso: nowIso,
        });
      }
      return cloned;
    });
    resolveEvidenceCoincidencePass(level2Curves, tolPolicy);
    const evidenceDiagnostics = buildViewDiagnostics(level1.curves.length, level2Curves);
    const tolerancePolicySummary = formatTolerancePolicySummary(tolPolicy);
    const technicalRepresentation: TechnicalViewRepresentation = {
      viewId: viewName,
      sourceLevel1Hash: level1Hash,
      tolerancePolicySummary,
      curves: level2Curves,
      diagnostics: evidenceDiagnostics,
    };
    const canonicalView = toCanonicalViewDefinitionFromFrame(viewName, vf, 'FIRST_ANGLE', 1.0);

    const normalizeMs = performance.now() - tNorm0;
    const totalMs = performance.now() - t0;
    this.lastTimings.set(`${handleId}:${viewName}`, {
      extractBrepMs: Math.round(entry.extractMs),
      adaptBrepMs: Math.round(entry.adaptMs),
      prepareMs: Math.round(entry.prepareMs),
      hlrProjectMs: Math.round(hlrMs),
      convertMs: Math.round(convertMs),
      normalizeMs: Math.round(normalizeMs),
      totalMs: Math.round(totalMs),
      scStats: drawing.stats,
    });
    this.completedTasks++;

    return {
      pieces: certifiedPieces,
      legacyCurves: finalLegacyCurves,
      stages: trace.getSnapshots(),
      durationMs: Math.round(totalMs),
      effectiveBackend: 'SOLIDCORE',
      accuracy:
        sampledPieces > 0
          ? { kind: 'BOUNDED', maxDeviationMm: tol.eps_a }
          : { kind: 'ANALYTIC' },
      fallbackReasons,
      drafting,
      diagnostics,
      qualityReport,
      validationStatus: oracle.validationStatus,
      features: brep.features,
      axialGroups: brep.axialGroups,
      omittedCounts: {
        omitted: interpreted.stats.omitted_count,
        omittedVis: interpreted.stats.omitted_visible_count,
        omittedHid: interpreted.stats.omitted_hidden_count,
      },
      visibilityReport: vgRes.report,
      duplicateCount: coinV2.removedDuplicates,
      unresolvedOverlapsCount,
      ownershipCoverage: ownStats.certifiedOwnershipCoverage,
      uncertifiedCurvesCount: ownStats.uncertifiedCurveCount,
      edgeIndex: rec.edgeIndex,
      evidenceDiagnostics,
      level1Hash,
      tolerancePolicySummary,
      canonicalView,
      technicalRepresentation,
    };
  }

  async section(
    handleId: string,
    teaching: TeachingFrame,
    vf: ViewFrame,
    offsetMm: number,
    tol: ProjectionTolerances,
    opts?: BackendSectionOptions
  ): Promise<BackendSectionResult> {
    // Boolean section cutting is explicitly routed to OCCT (`BRepAlgoAPI_Cut`), never mixed silently.
    const res = await this.occt.section(handleId, teaching, vf, offsetMm, tol, opts);
    const reason = 'section_routed_to_occt_boolean';
    const fallbackReasons = Array.from(new Set([...res.fallbackReasons, reason]));
    return {
      ...res,
      fallbackReasons,
      ...(res.qualityReport
        ? {
            qualityReport: {
              ...res.qualityReport,
              fallbackReasons: Array.from(new Set([...res.qualityReport.fallbackReasons, reason])),
            },
          }
        : {}),
    };
  }

  async displayMesh(
    handleId: string,
    teaching: TeachingFrame,
    opts?: { deflectionMm?: number; signal?: AbortSignal }
  ): Promise<MeshData> {
    return this.occt.displayMesh(handleId, teaching, opts);
  }

  async release(handleId: string): Promise<void> {
    this.cache.delete(handleId);
    for (const key of Array.from(this.lastTimings.keys())) {
      if (key.startsWith(`${handleId}:`)) this.lastTimings.delete(key);
    }
    await this.occt.release(handleId);
  }
}
