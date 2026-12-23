import {
  ApiV2Error,
  type BackendHealthStatus,
  type BackendKind,
  type CurveData,
  type MeshData,
  type ProjectedPiece,
  type ProjectionQuality,
  type Semantic,
  type TeachingFrame,
  type ViewFrame,
} from '../types.ts';
import {
  parseStepBuffer,
  triangulateInTeachingFrame,
  type RawMesh,
} from '../stepLoader.ts';
import { deriveTolerances, type ProjectionTolerances } from '../tolerances.ts';
import { buildMeshTopology, projectMeshView, type MeshTopology } from '../projection.ts';
import { buildSectionView, clipShapeToSectionMesh } from '../section.ts';
import { curve2DLength, curveDataToCurve2D } from '../geometry/exactCurve.ts';
import { deterministicId, StageTraceCollector } from '../geometry/sourceProvenance.ts';
import { validateViewAgainstIndependentOracle } from '../geometry/silhouetteValidator.ts';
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

interface MeshHandleRecord {
  handleId: string;
  rawMesh: RawMesh;
  topoCache?: { tolKey: string; topo: MeshTopology };
}

function legacyKindToSemantic(kind: CurveData['kind']): Semantic {
  if (kind === 'CUT') return 'SECTION_CUT';
  if (kind === 'OUTLINE') return 'OUTLINE';
  if (kind === 'TANGENT_FILLET') return 'FILLET_BOUNDARY';
  return 'SHARP';
}

function legacyCurvesToMeshPieces(
  curves: CurveData[],
  handleId: string,
  viewName: string
): ProjectedPiece[] {
  return curves.map((c, idx) => {
    const g = curveDataToCurve2D(c.points, c.primitive);
    const len = curve2DLength(g);
    const tid = deterministicId(`mesh:${viewName}`, [idx, c.kind, c.visibility, len.toFixed(3)]);
    return {
      id: c.provenance?.curveId ?? tid,
      trackId: tid,
      source: {
        modelId: handleId,
        bodyId: 'body:0',
        placementId: 'world',
        ...(c.provenance?.sourceEdgeId !== undefined ? { edgeId: `edge:${c.provenance.sourceEdgeId}` } : {}),
        faceIds: (c.provenance?.sourceFaceIds ?? []).map((f) => `face:${f}`),
        featureIds: c.provenance?.featureIds ?? (c.provenance?.featureId ? [c.provenance.featureId] : []),
        sourceKind: c.kind === 'CUT' ? 'CUT' : c.kind === 'OUTLINE' ? 'SILHOUETTE' : 'MESH',
        ...(c.provenance?.parametricRange ? { sourceParameter: c.provenance.parametricRange } : {}),
      },
      geometry: [g],
      visibility: c.visibility,
      semantic: legacyKindToSemantic(c.kind),
      coverage: {
        state: c.provenance?.coincidenceState === 'split_resolved' ? 'PARTIAL' : 'UNIQUE',
        by: [],
      },
      accuracy: { kind: 'SAMPLED' },
      geometryBackend: 'MESH',
      visibilityBackend: 'MESH',
      visibilityEvidence: 'mesh_analytical_clipper_fallback',
      protectedBoundary: c.kind === 'OUTLINE' || c.kind === 'CUT',
      protectedOpening: c.kind === 'CUT',
      lengthMm: len,
    };
  });
}

export class MeshBackend implements ProjectionBackend {
  readonly kind: BackendKind = 'MESH';
  readonly version = 'occt-import-js-mesh-fallback@5.0';

  private readonly handles = new Map<string, MeshHandleRecord>();
  private counter = 0;
  private completedTasks = 0;
  private failedTasks = 0;
  private cancelledTasks = 0;

  async importStep(
    stepBytes: Uint8Array,
    _filename: string,
    opts?: { signal?: AbortSignal; timeoutMs?: number; deflectionMm?: number }
  ): Promise<BackendImportResult> {
    if (opts?.signal?.aborted) {
      this.cancelledTasks++;
      throw new ApiV2Error('CANCELLED', 'Elaborazione annullata', 499);
    }
    const t0 = performance.now();
    try {
      const rawMesh = await parseStepBuffer(stepBytes);
      const handleId = `mesh_${++this.counter}`;
      this.handles.set(handleId, { handleId, rawMesh });
      this.completedTasks++;
      return {
        handleId,
        rawMesh,
        bounds: rawMesh.bounds,
        units: 'mm',
        sourceUnitDetected: 'UNKNOWN',
        featureRecords: [],
        unsupportedFaces: [],
        bodyCount: rawMesh.bodyCount,
        edgeIndex: [],
        importDurationMs: Math.round(performance.now() - t0),
        backendKind: 'MESH',
      };
    } catch (err) {
      this.failedTasks++;
      throw err;
    }
  }

  registerRawMesh(handleId: string, rawMesh: RawMesh): string {
    this.handles.set(handleId, { handleId, rawMesh });
    return handleId;
  }

  async prepare(handleId: string): Promise<BackendPrepareResult> {
    const rec = this.handles.get(handleId);
    if (!rec) throw new ApiV2Error('NOT_FOUND', `Unknown MESH handle ${handleId}`, 404);
    const t0 = performance.now();
    const tol = deriveTolerances('mm', rec.rawMesh.deflectionMm ?? 0.08, 1);
    const tolKey = `${tol.eps_p}|${tol.eps_a}`;
    if (!rec.topoCache || rec.topoCache.tolKey !== tolKey) {
      rec.topoCache = { tolKey, topo: buildMeshTopology(rec.rawMesh, tol) };
    }
    return {
      handleId,
      edgeCount: rec.topoCache.topo.edges.length,
      faceCount: rec.rawMesh.faces.length,
      durationMs: Math.round(performance.now() - t0),
    };
  }

  async project(
    handleId: string,
    vf: ViewFrame,
    viewName: string,
    tol: ProjectionTolerances,
    opts?: BackendProjectOptions
  ): Promise<BackendProjectResult> {
    if (opts?.signal?.aborted) {
      this.cancelledTasks++;
      throw new ApiV2Error('CANCELLED', 'Elaborazione annullata', 499);
    }
    const t0 = performance.now();
    const rec = this.handles.get(handleId);
    if (!rec) throw new ApiV2Error('NOT_FOUND', `Unknown MESH handle ${handleId}`, 404);

    const tolKey = `${tol.eps_p}|${tol.eps_a}`;
    if (!rec.topoCache || rec.topoCache.tolKey !== tolKey) {
      rec.topoCache = { tolKey, topo: buildMeshTopology(rec.rawMesh, tol) };
    }
    const topo = rec.topoCache.topo;
    const mode = opts?.quality === 'preview' ? 'PREVIEW' : 'FALLBACK';
    const view = projectMeshView(topo, vf, viewName, {
      withDrafting: opts?.withDrafting ?? true,
      quality: opts?.quality ?? 'preview',
      relevance: opts?.relevance ?? 'intelligent',
      blockerTris: opts?.blockerTris,
    });

    const pieces = legacyCurvesToMeshPieces(view.curves, handleId, viewName);
    const trace = new StageTraceCollector();
    trace.record('B_HLR_RAW', pieces, [], true);
    trace.record('E_DRAFTING_SCENE', pieces, [], true);

    const oracle = validateViewAgainstIndependentOracle(
      pieces,
      rec.rawMesh,
      topo.brep.features,
      vf,
      tol,
      viewName
    );
    const fallbackReason =
      opts?.quality === 'preview' ? 'preview_fast_mesh' : 'explicit_mesh_fallback';

    const qualityReport: ProjectionQuality = {
      backend: 'MESH',
      geometryBackend: 'MESH',
      visibilityBackend: 'MESH',
      engineVersion: this.version,
      mode,
      analyticPieces: 0,
      boundedPieces: 0,
      sampledPieces: pieces.length,
      uncertainPieces: 0,
      fallbackReasons: [fallbackReason],
      unsupportedFaces: [],
      validationStatus: oracle.validationStatus,
      validated: false, // Mesh fallback never qualifies an exact certification PASS
    };

    this.completedTasks++;
    return {
      pieces,
      legacyCurves: view.curves,
      stages: trace.getSnapshots(),
      durationMs: Math.round(performance.now() - t0),
      effectiveBackend: 'MESH',
      accuracy: { kind: 'SAMPLED' },
      fallbackReasons: [fallbackReason],
      drafting: view.drafting,
      diagnostics: [...(view.diagnostics ?? []), ...oracle.diagnostics],
      qualityReport,
      validationStatus: oracle.validationStatus,
      features: topo.brep.features,
      axialGroups: topo.brep.axialGroups,
      omittedCounts: {
        omitted: view.metrics.omitted_count ?? 0,
        omittedVis: view.metrics.omitted_visible_count ?? 0,
        omittedHid: view.metrics.omitted_hidden_count ?? 0,
      },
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
    if (opts?.signal?.aborted) {
      this.cancelledTasks++;
      throw new ApiV2Error('CANCELLED', 'Elaborazione annullata', 499);
    }
    const t0 = performance.now();
    const rec = this.handles.get(handleId);
    if (!rec) throw new ApiV2Error('NOT_FOUND', `Unknown MESH handle ${handleId}`, 404);

    const sectionMesh = clipShapeToSectionMesh(rec.rawMesh, teaching, vf, offsetMm);
    const view = buildSectionView(
      rec.rawMesh,
      vf,
      'SECTION',
      offsetMm,
      opts?.relevance ?? 'intelligent',
      tol
    );
    const pieces = legacyCurvesToMeshPieces(view.curves, handleId, 'SECTION');
    const trace = new StageTraceCollector();
    trace.record('E_DRAFTING_SCENE', pieces);

    const qualityReport: ProjectionQuality = {
      backend: 'MESH',
      geometryBackend: 'MESH',
      visibilityBackend: 'MESH',
      engineVersion: this.version,
      mode: 'FALLBACK',
      analyticPieces: 0,
      boundedPieces: 0,
      sampledPieces: pieces.length,
      uncertainPieces: 0,
      fallbackReasons: ['explicit_mesh_fallback'],
      unsupportedFaces: [],
      validationStatus: 'PASS',
      validated: false,
    };

    this.completedTasks++;
    return {
      sectionMesh,
      cutPolygons2D: [],
      cutSegments2D: view.cut_segments ?? [],
      pieces,
      legacyCurves: view.curves,
      stages: trace.getSnapshots(),
      durationMs: Math.round(performance.now() - t0),
      effectiveBackend: 'MESH',
      accuracy: { kind: 'SAMPLED' },
      fallbackReasons: ['explicit_mesh_fallback'],
      drafting: view.drafting,
      hatching: view.hatching,
      ribExcludePolys: view.rib_exclude_polys,
      diagnostics: view.diagnostics,
      qualityReport,
      validationStatus: 'PASS',
      features: view.features,
      axialGroups: view.axial_groups,
      omittedCount: view.metrics.omitted_count ?? 0,
    };
  }

  async displayMesh(handleId: string, teaching: TeachingFrame): Promise<MeshData> {
    const rec = this.handles.get(handleId);
    if (!rec) throw new ApiV2Error('NOT_FOUND', `Unknown MESH handle ${handleId}`, 404);
    return triangulateInTeachingFrame(rec.rawMesh, teaching);
  }

  async release(handleId: string): Promise<void> {
    this.handles.delete(handleId);
  }

  async health(): Promise<BackendHealthStatus> {
    return 'READY';
  }

  getStats(): BackendStats {
    return {
      activeWorkers: 0,
      queuedTasks: 0,
      completedTasks: this.completedTasks,
      failedTasks: this.failedTasks,
      cancelledTasks: this.cancelledTasks,
      loadedHandles: this.handles.size,
      peakRssBytes: process.memoryUsage().rss,
    };
  }
}
