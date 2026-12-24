import { Worker } from 'node:worker_threads';
import os from 'node:os';
import {
  ApiV2Error,
  type Accuracy,
  type AxialGroupRecord,
  type BackendHealthStatus,
  type BackendKind,
  type Bounds6,
  type Curve2D,
  type CurveData,
  type CurveProvenance,
  type CurveSemanticCategory,
  type DraftEntityData,
  type FeatureRecord,
  type MeshData,
  type ProjectedPiece,
  type ProjectionQuality,
  type RuleDiagnosticRecord,
  type Semantic,
  type StageSnapshot,
  type TeachingFrame,
  type ValidationStatus,
  type Vec2,
  type Vec3,
  type ViewFrame,
} from '../types.ts';
import type { RawMesh } from '../stepLoader.ts';
import { deriveTolerances, type ProjectionTolerances } from '../tolerances.ts';
import { analyzeBrepFeatures, type BrepAnalysisResult } from '../brepAnalysis.ts';
import { buildAdaptiveDrafting, resolveDraftingCollinearity } from '../drafting.ts';
import {
  filterDraftingByRetainedCurves,
  interpretViewCurves,
  type RelevanceMode,
} from '../relevance.ts';
import { classifyPrimitive, polylineLengthMm } from '../projection.ts';
import { generate45DegreeHatches } from '../section.ts';
import { computeConcurrentSectionQa } from '../alignedSection.ts';
import { pointInPolygon2D } from '../sectionCap.ts';
import { add3, dot3, mul3, sub3 } from '../frames.ts';
import { curve2DLength, curve2DToPrimitive, curveDataToCurve2D, sampleCurve2D } from '../geometry/exactCurve.ts';
import { deterministicId, StageTraceCollector } from '../geometry/sourceProvenance.ts';
import { resolvePieceIntervalCoverage } from '../geometry/intervalCoverage.ts';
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
import {
  classifyProjectionCurve,
  hasSelfIntersection2D,
  validateSectionTopology,
  type GeometryPrimitiveType,
  type SectionLoop2D,
} from '../projectionV3.ts';
import { VisibilityResolver } from '../nextgen/visibilityGraph.ts';
import { CoincidentCurveResolverV2 } from '../nextgen/coincidenceResolverV2.ts';
import { enrichCurvesWithSemantics } from '../nextgen/semanticClassifier.ts';
import { defaultIsoRuleEngine } from '../nextgen/isoRuleEngine.ts';
import { FeatureOwnershipGraph } from '../nextgen/FeatureOwnershipGraph.ts';
import type {
  BackendImportResult,
  BackendPrepareResult,
  BackendProjectOptions,
  BackendProjectResult,
  BackendSectionOptions,
  BackendSectionResult,
  BackendStats,
  CutPolygon2D,
  ProjectionBackend,
  SourceEdgeDescriptor,
} from './projectionBackend.ts';

export const OCCT_ENGINE_VERSION = 'replicad-opencascadejs@1.2.1';

export interface HandleRecord {
  handleId: string;
  stepBytes: Uint8Array;
  filename: string;
  deflectionMm?: number;
  rawMesh: RawMesh;
  bounds: Bounds6;
  featureRecords: FeatureRecord[];
  unsupportedFaces: number[];
  sourceUnitDetected: string;
  edgeIndex: SourceEdgeDescriptor[];
  brepCache?: BrepAnalysisResult;
  bodyCount: number;
}

interface WorkerSlot {
  id: number;
  worker: Worker;
  busy: boolean;
  ready: boolean;
  dead: boolean;
  loadedHandles: Set<string>;
  currentReqId: number | null;
}

interface QueuedTask<T> {
  op: string;
  payloadFactory: (slot: WorkerSlot) => Promise<any> | any;
  requiresHandleId?: string;
  timeoutMs: number;
  signal?: AbortSignal;
  resolve: (value: T) => void;
  reject: (reason?: any) => void;
  abortHandler?: () => void;
}

function sanitizeWorkerExecArgv(): string[] {
  return process.execArgv.filter(
    (arg) =>
      arg !== '-e' &&
      arg !== '--eval' &&
      arg !== '-p' &&
      arg !== '--print' &&
      !arg.startsWith('--input-type')
  );
}

function semanticToLegacyKind(s: Semantic): CurveData['kind'] {
  if (s === 'SECTION_CUT') return 'CUT';
  if (s === 'OUTLINE') return 'OUTLINE';
  if (s === 'FILLET_BOUNDARY' || s === 'SMOOTH_TRANSITION') return 'TANGENT_FILLET';
  return 'SHARP';
}

function semanticToCategory(s: Semantic, vis: CurveData['visibility']): CurveSemanticCategory {
  if (vis === 'HIDDEN') return 'HIDDEN_EDGE';
  if (s === 'SECTION_CUT') return 'SECTION_CUT';
  if (s === 'OUTLINE') return 'SILHOUETTE';
  if (s === 'FILLET_BOUNDARY' || s === 'SMOOTH_TRANSITION') return 'TANGENT_FILLET';
  return 'SHARP_EDGE';
}

function parseNumericSuffixId(id?: string): number | undefined {
  if (!id) return undefined;
  const idx = id.lastIndexOf(':');
  if (idx < 0) return undefined;
  const n = Number(id.slice(idx + 1));
  return Number.isFinite(n) ? n : undefined;
}

export function pieceToLegacyCurve(piece: ProjectedPiece, tol: ProjectionTolerances, idxFallback: number): CurveData | null {
  const g = piece.geometry[0];
  if (!g) return null;
  const { points, accuracy } = sampleCurve2D(g, tol.eps_a);
  if (points.length < 2) return null;
  const primitive = curve2DToPrimitive(g);
  const visibility: CurveData['visibility'] = piece.visibility === 'HIDDEN' ? 'HIDDEN' : 'VISIBLE';
  const kind = semanticToLegacyKind(piece.semantic);
  const sourceEdgeNum = parseNumericSuffixId(piece.source.edgeId);
  const sourceFaceIds = piece.source.faceIds
    .map((f) => parseNumericSuffixId(f))
    .filter((n): n is number => n !== undefined);
  const provenance: CurveProvenance = {
    curveId: piece.id || `occt_${idxFallback}`,
    ...(sourceEdgeNum !== undefined ? { sourceEdgeId: sourceEdgeNum } : {}),
    sourceFaceIds,
    ...(piece.source.featureIds.length > 0 ? { featureId: piece.source.featureIds[0], featureIds: piece.source.featureIds } : {}),
    semanticCategory: semanticToCategory(piece.semantic, visibility),
    ...(piece.source.sourceParameter ? { parametricRange: piece.source.sourceParameter } : {}),
    arcLengthMm: Number(curve2DLength(g).toFixed(4)),
    coincidenceState:
      piece.coverage.state === 'PARTIAL'
        ? 'split_resolved'
        : piece.coverage.by.length > 0
          ? 'merged'
          : 'unique',
    ...(piece.source.featureIds.length > 0 && (sourceEdgeNum !== undefined || sourceFaceIds.length > 0)
      ? {
          certifiedOwnership: true,
          ownershipConfidence: sourceEdgeNum !== undefined && sourceFaceIds.length > 0 ? 1.0 : 0.92,
        }
      : {}),
  };
  return {
    points,
    kind,
    visibility,
    ...(piece.visibility === 'UNCERTAIN' ? { uncertainty: true } : {}),
    ...(primitive ? { primitive } : {}),
    provenance,
    ...(piece.tangentMeta ? { tangentMeta: piece.tangentMeta } : {}),
    ...(piece.renderingStyle ? { renderingStyle: piece.renderingStyle } : {}),
    piece: {
      ...piece,
      accuracy: piece.accuracy.kind === 'ANALYTIC' ? piece.accuracy : accuracy,
    },
  };
}

export function ensureProjectedPieceFromCurve(
  c: CurveData,
  handleId: string,
  idx: number
): ProjectedPiece {
  const semantic: Semantic =
    c.kind === 'TANGENT_FILLET'
      ? 'FILLET_BOUNDARY'
      : c.kind === 'OUTLINE'
        ? 'OUTLINE'
        : c.kind === 'CUT'
          ? 'SECTION_CUT'
          : 'SHARP';
  if (c.piece) {
    return {
      ...c.piece,
      semantic,
      ...(c.tangentMeta ? { tangentMeta: c.tangentMeta } : {}),
      ...(c.renderingStyle ? { renderingStyle: c.renderingStyle } : {}),
      protectedBoundary: c.kind === 'OUTLINE' || c.kind === 'CUT' || Boolean(c.tangentMeta?.isSilhouette),
    };
  }
  const g2 = curveDataToCurve2D(c.points, c.primitive);
  const tid = c.provenance?.curveId ?? deterministicId('healed_piece', [handleId, idx, c.points.length]);
  return {
    id: tid,
    trackId: tid,
    source: {
      modelId: handleId,
      bodyId: 'body:0',
      placementId: 'world',
      edgeId: c.provenance?.sourceEdgeId !== undefined ? `edge:${c.provenance.sourceEdgeId}` : undefined,
      faceIds: (c.provenance?.sourceFaceIds ?? []).map((f) => `face:${f}`),
      featureIds: c.provenance?.featureIds ?? (c.provenance?.featureId ? [c.provenance.featureId] : []),
      sourceKind: c.kind === 'CUT' ? 'CUT' : c.kind === 'OUTLINE' ? 'SILHOUETTE' : 'EDGE',
    },
    geometry: [g2],
    visibility: c.uncertainty ? 'UNCERTAIN' : c.visibility,
    semantic,
    coverage: { state: c.provenance?.coincidenceState === 'split_resolved' ? 'PARTIAL' : 'UNIQUE', by: [] },
    accuracy: c.primitive && c.primitive.type !== 'spline' ? { kind: 'ANALYTIC' } : { kind: 'BOUNDED', maxDeviationMm: 0.05 },
    geometryBackend: 'OCCT',
    visibilityBackend: 'OCCT',
    visibilityEvidence: 'occt_brep_hlr_healed',
    ...(c.tangentMeta ? { tangentMeta: c.tangentMeta } : {}),
    ...(c.renderingStyle ? { renderingStyle: c.renderingStyle } : {}),
    protectedBoundary: c.kind === 'OUTLINE' || c.kind === 'CUT' || Boolean(c.tangentMeta?.isSilhouette),
    protectedOpening: false,
    lengthMm: curve2DLength(g2),
  };
}

export function evaluateParametricSeamsR047(pieces: ProjectedPiece[], epsP: number): {
  kept: ProjectedPiece[];
  suppressedSeams: ProjectedPiece[];
} {
  const seams: ProjectedPiece[] = [];
  const primary: ProjectedPiece[] = [];
  for (const p of pieces) {
    if (p.semantic === 'PARAMETRIC_SEAM') seams.push(p);
    else primary.push(p);
  }
  if (seams.length === 0) return { kept: primary, suppressedSeams: [] };

  // Pre-sample primary visible pieces to determine whether a parametric seam sits on the exterior silhouette envelope
  const primarySegs: Array<{ a: Vec2; b: Vec2 }> = [];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of primary) {
    if (p.visibility === 'HIDDEN') continue;
    for (const g of p.geometry) {
      const pts = g.kind === 'LINE' ? [g.a, g.b] : sampleCurve2D(g, 0.08, 12).points;
      for (let i = 0; i < pts.length; i++) {
        const [x, y] = pts[i];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (i > 0) primarySegs.push({ a: pts[i - 1], b: pts[i] });
      }
    }
  }

  const kept: ProjectedPiece[] = [...primary];
  const suppressedSeams: ProjectedPiece[] = [];

  const ptOnBoundaryEnvelope = (pt: Vec2): boolean => {
    if (!Number.isFinite(minX)) return true;
    const tol = Math.max(0.08, epsP * 2);
    if (
      Math.abs(pt[0] - minX) <= tol ||
      Math.abs(pt[0] - maxX) <= tol ||
      Math.abs(pt[1] - minY) <= tol ||
      Math.abs(pt[1] - maxY) <= tol
    ) {
      return true;
    }
    // Check if an outward ray in +X or +Y or -X or -Y hits zero primary visible segments
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      let hits = 0;
      for (const s of primarySegs) {
        if (dx !== 0) {
          if ((s.a[1] <= pt[1] && s.b[1] > pt[1]) || (s.b[1] <= pt[1] && s.a[1] > pt[1])) {
            const t = (pt[1] - s.a[1]) / (s.b[1] - s.a[1]);
            const xHit = s.a[0] + t * (s.b[0] - s.a[0]);
            if ((xHit - pt[0]) * dx > tol) hits++;
          }
        } else {
          if ((s.a[0] <= pt[0] && s.b[0] > pt[0]) || (s.b[0] <= pt[0] && s.a[0] > pt[0])) {
            const t = (pt[0] - s.a[0]) / (s.b[0] - s.a[0]);
            const yHit = s.a[1] + t * (s.b[1] - s.a[1]);
            if ((yHit - pt[1]) * dy > tol) hits++;
          }
        }
      }
      if (hits === 0) return true;
    }
    return false;
  };

  for (const seam of seams) {
    const g = seam.geometry[0];
    if (!g) continue;
    const meta = seam.tangentMeta;
    // Never suppress seams that represent real silhouettes, G0 creases, or uncertain classifications
    if (
      meta &&
      (meta.isSilhouette ||
        meta.isTrueGeometricBoundary ||
        meta.continuity === 'G0' ||
        meta.visibility === 'UNCERTAIN' ||
        !meta.classificationCertified)
    ) {
      kept.push({
        ...seam,
        semantic: meta.isSilhouette ? 'OUTLINE' : meta.continuity === 'G0' ? 'SHARP' : seam.semantic,
        protectedBoundary: meta.isSilhouette || meta.isTrueGeometricBoundary,
      });
      continue;
    }
    const pts = g.kind === 'LINE' ? [g.a, g.b] : sampleCurve2D(g, 0.08, 8).points;
    const mid = pts[Math.floor(pts.length / 2)];
    if (seam.visibility === 'VISIBLE' && mid && ptOnBoundaryEnvelope(mid)) {
      kept.push({
        ...seam,
        semantic: 'OUTLINE',
        protectedBoundary: true,
        ...(meta
          ? {
              tangentMeta: {
                ...meta,
                geometryRole: 'SILHOUETTE',
                isSilhouette: true,
                isTrueGeometricBoundary: true,
                classificationCertified: true,
              },
            }
          : {}),
      });
    } else if (meta && (meta.continuity === 'G1' || meta.continuity === 'G2') && meta.classificationCertified) {
      // Only suppress interior seams that are certified smooth G1/G2
      suppressedSeams.push(seam);
    } else if (!meta) {
      // Legacy pieces without tangentMeta keep existing R047 interior seam behavior
      suppressedSeams.push(seam);
    } else {
      kept.push(seam);
    }
  }

  return { kept, suppressedSeams };
}

export class OcctBackend implements ProjectionBackend {
  readonly kind: BackendKind = 'OCCT';
  readonly version = OCCT_ENGINE_VERSION;

  private readonly poolSize: number;
  private readonly maxQueue: number;
  private readonly defaultTimeoutMs: number;
  private readonly workers: WorkerSlot[] = [];
  private readonly queue: Array<QueuedTask<any>> = [];
  private readonly handles = new Map<string, HandleRecord>();
  private readonly pendingWorkerReqs = new Map<
    number,
    {
      slot: WorkerSlot;
      timer: ReturnType<typeof setTimeout> | null;
      resolve: (data: any) => void;
      reject: (err: Error) => void;
    }
  >();
  private seq = 0;
  private handleCounter = 0;
  private completedTasks = 0;
  private failedTasks = 0;
  private cancelledTasks = 0;
  private peakRssBytes = process.memoryUsage().rss;
  private degradedReason: string | null = null;
  private shutdownFlag = false;

  constructor(options: { poolSize?: number; maxQueue?: number; defaultTimeoutMs?: number } = {}) {
    this.poolSize = options.poolSize ?? Math.min(2, Math.max(1, os.cpus().length));
    this.maxQueue = options.maxQueue ?? 32;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 45000;
  }

  private sampleRss(): void {
    const rss = process.memoryUsage().rss;
    if (rss > this.peakRssBytes) this.peakRssBytes = rss;
  }

  private spawnSlot(id: number): WorkerSlot {
    const workerUrl = new URL('./occtWorker.ts', import.meta.url);
    const worker = new Worker(workerUrl, {
      execArgv: sanitizeWorkerExecArgv(),
    });
    worker.unref();
    const slot: WorkerSlot = {
      id,
      worker,
      busy: false,
      ready: true,
      dead: false,
      loadedHandles: new Set(),
      currentReqId: null,
    };

    worker.on('message', (msg: { reqId: number; ok: boolean; data?: any; error?: string }) => {
      const pending = this.pendingWorkerReqs.get(msg.reqId);
      if (!pending) return;
      this.pendingWorkerReqs.delete(msg.reqId);
      if (pending.timer) clearTimeout(pending.timer);
      slot.currentReqId = null;
      slot.busy = false;
      slot.worker.unref();
      this.sampleRss();
      if (msg.ok) {
        this.completedTasks++;
        pending.resolve(msg.data);
      } else {
        this.failedTasks++;
        pending.reject(new Error(msg.error || 'OCCT worker error'));
      }
      this.pumpQueue();
    });

    worker.on('error', (err) => {
      this.handleWorkerDeath(slot, err instanceof Error ? err : new Error(String(err)));
    });

    worker.on('exit', (code) => {
      if (!slot.dead && !this.shutdownFlag) {
        this.handleWorkerDeath(slot, new Error(`OCCT worker exited unexpectedly with code ${code}`));
      }
    });

    worker.unref();
    return slot;
  }

  private handleWorkerDeath(slot: WorkerSlot, err: Error): void {
    if (slot.dead) return;
    slot.dead = true;
    slot.ready = false;
    slot.busy = false;
    this.degradedReason = err.message;
    const reqId = slot.currentReqId;
    slot.currentReqId = null;
    if (reqId !== null) {
      const pending = this.pendingWorkerReqs.get(reqId);
      if (pending) {
        this.pendingWorkerReqs.delete(reqId);
        if (pending.timer) clearTimeout(pending.timer);
        this.failedTasks++;
        pending.reject(err);
      }
    }
    const idx = this.workers.indexOf(slot);
    if (idx >= 0 && !this.shutdownFlag) {
      this.workers[idx] = this.spawnSlot(slot.id);
    }
    this.pumpQueue();
  }

  private ensureWorkers(): void {
    if (this.shutdownFlag) {
      throw new ApiV2Error('UNAVAILABLE', 'OCCT backend has been shut down', 503);
    }
    while (this.workers.length < this.poolSize) {
      this.workers.push(this.spawnSlot(this.workers.length));
    }
  }

  private sendToSlot<T>(
    slot: WorkerSlot,
    op: string,
    payload: any,
    timeoutMs: number,
    signal?: AbortSignal
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (signal?.aborted) {
        this.cancelledTasks++;
        reject(new ApiV2Error('CANCELLED', 'Elaborazione annullata', 499));
        return;
      }
      const reqId = ++this.seq;
      slot.busy = true;
      slot.currentReqId = reqId;

      let settled = false;
      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        this.pendingWorkerReqs.delete(reqId);
        this.cancelledTasks++;
        // Terminate and respawn worker to abort long-running WASM kernel execution immediately (Q18)
        slot.dead = true;
        slot.currentReqId = null;
        slot.busy = false;
        void slot.worker.terminate().catch(() => {});
        const idx = this.workers.indexOf(slot);
        if (idx >= 0 && !this.shutdownFlag) {
          this.workers[idx] = this.spawnSlot(slot.id);
        }
        reject(new ApiV2Error('CANCELLED', 'Elaborazione annullata', 499));
        this.pumpQueue();
      };

      const cleanup = () => {
        if (signal && abortListenerRegistered) {
          signal.removeEventListener('abort', onAbort);
        }
      };

      let abortListenerRegistered = false;
      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
        abortListenerRegistered = true;
      }

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        this.pendingWorkerReqs.delete(reqId);
        this.failedTasks++;
        this.degradedReason = `OCCT timeout (${timeoutMs}ms)`;
        slot.dead = true;
        slot.currentReqId = null;
        slot.busy = false;
        void slot.worker.terminate().catch(() => {});
        const idx = this.workers.indexOf(slot);
        if (idx >= 0 && !this.shutdownFlag) {
          this.workers[idx] = this.spawnSlot(slot.id);
        }
        reject(new ApiV2Error('TIMEOUT', `OCCT kernel timeout after ${timeoutMs}ms`, 504));
        this.pumpQueue();
      }, timeoutMs);

      this.pendingWorkerReqs.set(reqId, {
        slot,
        timer,
        resolve: (data: T) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(data);
        },
        reject: (err: Error) => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(err);
        },
      });

      slot.worker.postMessage({ reqId, op, payload });
    });
  }

  private enqueue<T>(
    op: string,
    payloadFactory: (slot: WorkerSlot) => Promise<any> | any,
    opts?: { requiresHandleId?: string; timeoutMs?: number; signal?: AbortSignal }
  ): Promise<T> {
    if (opts?.signal?.aborted) {
      this.cancelledTasks++;
      return Promise.reject(new ApiV2Error('CANCELLED', 'Elaborazione annullata', 499));
    }
    this.ensureWorkers();
    const availableSlots = this.workers.filter((w) => !w.busy && !w.dead).length;
    if (this.queue.length >= availableSlots + this.maxQueue) {
      return Promise.reject(
        new ApiV2Error('OVERLOADED', `OCCT worker queue full (${this.queue.length}/${this.maxQueue})`, 503)
      );
    }

    const timeoutMs = opts?.timeoutMs ?? this.defaultTimeoutMs;
    return new Promise<T>((resolve, reject) => {
      const task: QueuedTask<T> = {
        op,
        payloadFactory,
        requiresHandleId: opts?.requiresHandleId,
        timeoutMs,
        signal: opts?.signal,
        resolve,
        reject,
      };
      if (opts?.signal) {
        const onAbort = () => {
          const qIdx = this.queue.indexOf(task);
          if (qIdx >= 0) {
            this.queue.splice(qIdx, 1);
            this.cancelledTasks++;
            reject(new ApiV2Error('CANCELLED', 'Elaborazione annullata', 499));
          }
        };
        task.abortHandler = onAbort;
        opts.signal.addEventListener('abort', onAbort, { once: true });
      }
      this.queue.push(task);
      this.pumpQueue();
    });
  }

  private pumpQueue(): void {
    if (this.shutdownFlag || this.queue.length === 0) return;

    for (let qi = 0; qi < this.queue.length; qi++) {
      const task = this.queue[qi];
      // Prefer an idle worker that already has the required handle loaded
      let chosen: WorkerSlot | undefined;
      if (task.requiresHandleId) {
        chosen = this.workers.find(
          (w) => w.ready && !w.dead && !w.busy && w.loadedHandles.has(task.requiresHandleId!)
        );
      }
      if (!chosen) {
        chosen = this.workers.find((w) => w.ready && !w.dead && !w.busy);
      }
      if (!chosen) continue;

      this.queue.splice(qi, 1);
      qi--;
      if (task.signal && task.abortHandler) {
        task.signal.removeEventListener('abort', task.abortHandler);
      }
      chosen.busy = true;
      void this.executeTaskOnSlot(chosen, task);
    }
  }

  private async executeTaskOnSlot(slot: WorkerSlot, task: QueuedTask<any>): Promise<void> {
    try {
      // Lazy hydrate handle onto this worker slot if needed
      if (task.requiresHandleId && !slot.loadedHandles.has(task.requiresHandleId)) {
        const h = this.handles.get(task.requiresHandleId);
        if (!h) {
          throw new ApiV2Error('NOT_FOUND', `Unknown OCCT handle ${task.requiresHandleId}`, 404);
        }
        await this.sendToSlot(
          slot,
          'IMPORT',
          {
            handleId: h.handleId,
            stepBytes: Uint8Array.from(h.stepBytes),
            filename: h.filename,
            deflectionMm: h.deflectionMm ?? 0,
          },
          task.timeoutMs,
          task.signal
        );
        slot.loadedHandles.add(h.handleId);
      }

      const payload = await task.payloadFactory(slot);
      const result = await this.sendToSlot<any>(slot, task.op, payload, task.timeoutMs, task.signal);
      if (task.op === 'IMPORT' && result?.handleId) {
        slot.loadedHandles.add(result.handleId);
      }
      task.resolve(result);
    } catch (err) {
      slot.busy = false;
      task.reject(err);
      this.pumpQueue();
    }
  }

  private getOrComputeBrepAnalysis(rec: HandleRecord, tol: ProjectionTolerances): BrepAnalysisResult {
    if (!rec.brepCache) {
      rec.brepCache = analyzeBrepFeatures(rec.rawMesh, tol, rec.featureRecords);
    }
    return rec.brepCache;
  }

  async importStep(
    stepBytes: Uint8Array,
    filename: string,
    opts?: { signal?: AbortSignal; timeoutMs?: number; deflectionMm?: number }
  ): Promise<BackendImportResult> {
    const t0 = performance.now();
    const handleId = `occt_${++this.handleCounter}`;
    const bytesCopy = Uint8Array.from(stepBytes);

    const res = await this.enqueue<{
      handleId: string;
      rawMesh: RawMesh;
      bounds: Bounds6;
      units: 'mm';
      sourceUnitDetected: string;
      featureRecords: FeatureRecord[];
      unsupportedFaces: number[];
      bodyCount: number;
      edgeIndex: SourceEdgeDescriptor[];
    }>(
      'IMPORT',
      () => ({
        handleId,
        stepBytes: Uint8Array.from(bytesCopy),
        filename,
        deflectionMm: opts?.deflectionMm ?? 0,
      }),
      { timeoutMs: opts?.timeoutMs, signal: opts?.signal }
    );

    const rawMesh: RawMesh = {
      ...res.rawMesh,
      positions:
        res.rawMesh.positions instanceof Float64Array
          ? res.rawMesh.positions
          : Float64Array.from(res.rawMesh.positions),
      indices:
        res.rawMesh.indices instanceof Uint32Array
          ? res.rawMesh.indices
          : Uint32Array.from(res.rawMesh.indices),
    };

    const tol = deriveTolerances('mm', rawMesh.deflectionMm ?? 0.08, 1);
    const rec: HandleRecord = {
      handleId,
      stepBytes: bytesCopy,
      filename,
      deflectionMm: opts?.deflectionMm,
      rawMesh,
      bounds: res.bounds,
      featureRecords: res.featureRecords,
      unsupportedFaces: res.unsupportedFaces,
      sourceUnitDetected: res.sourceUnitDetected,
      edgeIndex: res.edgeIndex,
      bodyCount: res.bodyCount,
    };
    const brep = this.getOrComputeBrepAnalysis(rec, tol);
    rec.featureRecords = brep.features;
    this.handles.set(handleId, rec);

    return {
      handleId,
      rawMesh,
      bounds: res.bounds,
      units: 'mm',
      sourceUnitDetected: res.sourceUnitDetected,
      featureRecords: brep.features,
      unsupportedFaces: res.unsupportedFaces,
      bodyCount: res.bodyCount,
      edgeIndex: res.edgeIndex,
      importDurationMs: Math.round(performance.now() - t0),
      backendKind: 'OCCT',
    };
  }

  async prepare(
    handleId: string,
    opts?: { signal?: AbortSignal; timeoutMs?: number }
  ): Promise<BackendPrepareResult> {
    const t0 = performance.now();
    const rec = this.handles.get(handleId);
    if (!rec) throw new ApiV2Error('NOT_FOUND', `Unknown OCCT handle ${handleId}`, 404);
    const res = await this.enqueue<{ handleId: string; edgeCount: number; faceCount: number }>(
      'PREPARE',
      () => ({ handleId }),
      { requiresHandleId: handleId, signal: opts?.signal, timeoutMs: opts?.timeoutMs }
    );
    return {
      ...res,
      durationMs: Math.round(performance.now() - t0),
    };
  }

  getHandleRecord(handleId: string): HandleRecord | undefined {
    return this.handles.get(handleId);
  }

  getBrepAnalysis(handleId: string, tol: ProjectionTolerances): BrepAnalysisResult {
    const rec = this.handles.get(handleId);
    if (!rec) throw new ApiV2Error('NOT_FOUND', `Unknown OCCT handle ${handleId}`, 404);
    return this.getOrComputeBrepAnalysis(rec, tol);
  }

  async extractBrep(
    handleId: string,
    opts?: { signal?: AbortSignal; timeoutMs?: number }
  ): Promise<import('../solidcraft/occtBrepAdapter.ts').RawOcctBrepPayload> {
    const rec = this.handles.get(handleId);
    if (!rec) throw new ApiV2Error('NOT_FOUND', `Unknown OCCT handle ${handleId}`, 404);
    return this.enqueue<import('../solidcraft/occtBrepAdapter.ts').RawOcctBrepPayload>(
      'EXTRACT_BREP',
      () => ({ handleId }),
      { requiresHandleId: handleId, signal: opts?.signal, timeoutMs: opts?.timeoutMs }
    );
  }

  async project(
    handleId: string,
    vf: ViewFrame,
    viewName: string,
    tol: ProjectionTolerances,
    opts?: BackendProjectOptions
  ): Promise<BackendProjectResult> {
    const t0 = performance.now();
    const rec = this.handles.get(handleId);
    if (!rec) throw new ApiV2Error('NOT_FOUND', `Unknown OCCT handle ${handleId}`, 404);
    const relevance: RelevanceMode = opts?.relevance ?? 'intelligent';
    const qualityMode = opts?.quality ?? 'exact';

    const rawRes = await this.enqueue<{ pieces: ProjectedPiece[] }>(
      'PROJECT',
      () => ({
        handleId,
        vf,
        viewName,
        deflectionMm: tol.eps_a,
        includeHidden: true,
      }),
      { requiresHandleId: handleId, signal: opts?.signal, timeoutMs: opts?.timeoutMs }
    );

    const trace = new StageTraceCollector();
    const rawPieces = rawRes.pieces;
    trace.record('A_CANDIDATES', rawPieces, [], true);

    // Level 1 (Immutable): freeze raw OCCT HLR output before ANY filtering or deduplication
    const tolPolicy = tolerancePolicyFromProjectionTolerances(tol, boundingBoxDiagonalMm(rec.bounds));
    const level1 = buildCertifiedLevel1GeometryFromPieces(
      viewName,
      handleId,
      rawPieces,
      tolPolicy.maxChordalErrorMm,
      'OCCT_BREP'
    );
    const level1Hash = hashLevel1Geometry(level1);

    // R047: Promote boundary-coincident PARAMETRIC_SEAM to OUTLINE before dropping interior seams
    const { kept: nonSeamPieces, suppressedSeams } = evaluateParametricSeamsR047(rawPieces, tol.eps_p);
    const seamEvents = suppressedSeams.map((s) => ({
      sourceRefId: s.source.edgeId ?? s.id,
      operation: 'SUPPRESS' as const,
      ruleId: 'R047',
      toleranceMm: tol.eps_p,
      evidence: 'Interior parametric seam suppressed while keeping boundary seams as OUTLINE',
      outcome: 'OK' as const,
    }));
    trace.record('B_HLR_RAW', nonSeamPieces, seamEvents, true);

    // Stage C: Exact interval coverage & R011 priority deduplication
    const coverageRes = resolvePieceIntervalCoverage(nonSeamPieces, tol);
    trace.record('C_COVERAGE', coverageRes.pieces, coverageRes.events, true);

    const brep = this.getOrComputeBrepAnalysis(rec, tol);
    const ownershipGraph = new FeatureOwnershipGraph(handleId);
    ownershipGraph.registerFeatures(brep.features);
    ownershipGraph.registerEdgeIndex(rec.edgeIndex);
    const ownedPieces = ownershipGraph.enrichPiecesWithBrepFeatures(
      coverageRes.pieces,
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

    // Stage D: Rule-based classification & non-destructive filtering
    const interpreted = interpretViewCurves(preCurves, {
      cylinders: rec.rawMesh.cylinders,
      cones: rec.rawMesh.cones,
      viewFrame: vf,
      mode: relevance,
      tol,
      viewName,
      reclassify: classifyPrimitive,
    });

    // Stage D2: Next-Gen Visibility Graph + Coincidence Resolver V2 + Semantic Enrichment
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

    const finalPieces: ProjectedPiece[] = semanticCurves.map((c, i) =>
      ensureProjectedPieceFromCurve(c, handleId, i)
    );
    const filterEvents = interpreted.reports
      .filter((r) => !r.keep)
      .slice(0, 60)
      .map((r) => ({
        sourceRefId: preCurves[r.index]?.provenance?.curveId ?? `c:${r.index}`,
        operation: 'OMIT' as const,
        ruleId: 'R010',
        toleranceMm: tol.eps_c,
        evidence: r.reason,
        outcome: 'OK' as const,
      }));
    trace.record('D_CLASSIFICATION', finalPieces, filterEvents, true);

    // Stage E: Adaptive drafting synthesizer + centralized IsoRuleEngine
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

    // Link final curves & drafting entities back into FeatureOwnershipGraph for 100% certified provenance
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
    const certifiedPieces = finalLegacyCurves.map((c, i) => ensureProjectedPieceFromCurve(c, handleId, i));
    trace.record('E_DRAFTING_SCENE', certifiedPieces, [], true);

    // Independent oracle validation (Rev 3.0 §28)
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

    const fallbackReasons =
      rec.unsupportedFaces.length > 0
        ? [`unsupported_faces:${rec.unsupportedFaces.length}`]
        : [];

    const qualityReport: ProjectionQuality = {
      backend: 'OCCT',
      geometryBackend: 'OCCT',
      visibilityBackend: 'OCCT',
      engineVersion: this.version,
      mode: qualityMode === 'preview' ? 'PREVIEW' : 'EXACT_FIRST',
      analyticPieces,
      boundedPieces,
      sampledPieces,
      uncertainPieces,
      fallbackReasons,
      unsupportedFaces: rec.unsupportedFaces.map((f) => `face:${f}`),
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
        targetId: `${interpreted.curves.length}_curves`,
        operation: 'occt_brep_hlr_projection',
        residualOrTolerance: `analytic=${analyticPieces}, bounded=${boundedPieces}, uncertain=${uncertainPieces}, v3_rejected=${rejectedV3Artifacts}, eps_c=${tol.eps_c}mm`,
        outcome: oracle.validationStatus === 'FAIL' ? 'FAIL' : 'OK',
        reason: `OCCT B-Rep HLR ${viewName}: regime=${interpreted.stats.view_regime}, status=${oracle.validationStatus}`,
      },
    ];

    // Build non-destructive Level 2 TechnicalViewRepresentation from frozen Level 1 snapshot
    const seamIds = new Set(suppressedSeams.map((s) => s.id));
    const covSuppressedIds = new Set(coverageRes.suppressedPieces.map((s) => s.id));
    const finalCurveIds = new Set(
      finalLegacyCurves.map((c) => c.provenance?.curveId).filter((id): id is string => Boolean(id))
    );
    const finalEdgeIds = new Set(
      finalLegacyCurves
        .map((c) =>
          c.provenance?.sourceEdgeId !== undefined ? `edge:${c.provenance.sourceEdgeId}` : undefined
        )
        .filter((id): id is string => Boolean(id))
    );
    const finalFaceIds = new Set<string>();
    for (const c of finalLegacyCurves) {
      for (const f of c.provenance?.sourceFaceIds ?? []) finalFaceIds.add(`face:${f}`);
    }
    const nowIso = new Date().toISOString();
    const level2Curves = level1.curves.map((c) => {
      const cloned = cloneEvidenceCurve(c);
      const retainedById = finalCurveIds.has(cloned.curveId);
      const retainedByEdge =
        cloned.sourceEdgeIds.length > 0 && cloned.sourceEdgeIds.some((e) => finalEdgeIds.has(e));
      const retainedByFace =
        cloned.sourceFaceIds.length > 0 &&
        cloned.topologicalRole !== 'SEAM_EDGE' &&
        cloned.sourceFaceIds.some((f) => finalFaceIds.has(f));
      if (seamIds.has(cloned.curveId)) {
        cloned.suppressed = true;
        cloned.suppressionReason = 'Cucitura parametrica interna (SEAM_EDGE, R047).';
        cloned.auditTrail.push({
          stage: 'R047_SEAM_EVALUATION',
          action: 'SUPPRESS',
          reason: cloned.suppressionReason,
          previousState: { suppressed: false },
          timestampIso: nowIso,
        });
      } else if (covSuppressedIds.has(cloned.curveId)) {
        cloned.suppressed = true;
        cloned.suppressionReason = 'Intervallo interamente coperto da curva a priorità superiore (R011).';
        cloned.auditTrail.push({
          stage: 'C_INTERVAL_COVERAGE',
          action: 'SUPPRESS',
          reason: cloned.suppressionReason,
          previousState: { suppressed: false },
          timestampIso: nowIso,
        });
      } else if (finalCurveIds.size > 0 && !retainedById && !retainedByEdge && !retainedByFace) {
        cloned.suppressed = true;
        cloned.suppressionReason = 'Esclusa dalla vista tecnica finale (conservata per diagnostica in Livello 1/2).';
        cloned.auditTrail.push({
          stage: 'D_CLASSIFICATION',
          action: 'SUPPRESS',
          reason: cloned.suppressionReason,
          previousState: { suppressed: false },
          timestampIso: nowIso,
        });
      } else if (!retainedById && (retainedByEdge || retainedByFace)) {
        cloned.auditTrail.push({
          stage: 'C_INTERVAL_COVERAGE',
          action: 'MERGE',
          reason: 'Curva ricomposta/unita in primitiva analitica equivalente con provenienza condivisa.',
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

    return {
      pieces: certifiedPieces,
      legacyCurves: finalLegacyCurves,
      stages: trace.getSnapshots(),
      durationMs: Math.round(performance.now() - t0),
      effectiveBackend: 'OCCT',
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

  async faceFrame(
    handleId: string,
    faceId: number,
    pointWorld: Vec3,
    opts?: { signal?: AbortSignal; timeoutMs?: number }
  ): Promise<{
    valid: boolean;
    normal: Vec3 | null;
    surfaceType?: 'plane' | 'cylinder' | 'cone' | 'sphere' | 'torus' | 'bspline' | 'other';
    isUnstable?: boolean;
    warning?: string;
  }> {
    const rec = this.handles.get(handleId);
    if (!rec) throw new ApiV2Error('NOT_FOUND', `Unknown OCCT handle ${handleId}`, 404);
    return this.enqueue(
      'FACE_FRAME',
      () => ({ handleId, faceId, pointWorld }),
      { requiresHandleId: handleId, signal: opts?.signal, timeoutMs: opts?.timeoutMs }
    );
  }

  async section(
    handleId: string,
    teaching: TeachingFrame,
    vf: ViewFrame,
    offsetMm: number,
    tol: ProjectionTolerances,
    opts?: BackendSectionOptions
  ): Promise<BackendSectionResult> {
    const t0 = performance.now();
    const rec = this.handles.get(handleId);
    if (!rec) throw new ApiV2Error('NOT_FOUND', `Unknown OCCT handle ${handleId}`, 404);
    const relevance: RelevanceMode = opts?.relevance ?? 'intelligent';

    const secRaw = await this.enqueue<{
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
    }>(
      'SECTION',
      () => ({
        handleId,
        teaching,
        vf,
        offsetMm,
        deflectionMm: tol.eps_a,
      }),
      { requiresHandleId: handleId, signal: opts?.signal, timeoutMs: opts?.timeoutMs }
    );

    const trace = new StageTraceCollector();
    const cutPieces: ProjectedPiece[] = [];
    const cutSegsForHatch: Array<{ a: Vec2; b: Vec2; bodyId: number }> = [];

    for (let pi = 0; pi < secRaw.cutPolygons2D.length; pi++) {
      const poly = secRaw.cutPolygons2D[pi];
      const rings = [poly.outer, ...poly.holes];
      for (let ri = 0; ri < rings.length; ri++) {
        const ring = rings[ri];
        for (let k = 0; k < ring.length; k++) {
          const a = ring[k];
          const b = ring[(k + 1) % ring.length];
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (len <= 1e-5) continue;
          cutSegsForHatch.push({ a, b, bodyId: poly.bodyId });
          const tid = deterministicId('sec_cut', [handleId, pi, ri, k, a[0].toFixed(3), a[1].toFixed(3)]);
          cutPieces.push({
            id: tid,
            trackId: tid,
            source: {
              modelId: handleId,
              bodyId: `body:${poly.bodyId}`,
              placementId: 'world',
              faceIds: [`cap:${pi}`],
              featureIds: [],
              sourceKind: 'CUT',
            },
            geometry: [{ kind: 'LINE', a, b }],
            visibility: 'VISIBLE',
            semantic: 'SECTION_CUT',
            coverage: { state: 'UNIQUE', by: [] },
            accuracy: { kind: 'ANALYTIC' },
            geometryBackend: 'OCCT',
            visibilityBackend: 'OCCT',
            visibilityEvidence: 'occt_brep_cut_cap',
            protectedBoundary: true,
            protectedOpening: true,
            lengthMm: len,
          });
        }
      }
    }

    // Fallback if no closed polygons came back from cap edges
    if (cutPieces.length === 0 && secRaw.cutSegments2D.length > 0) {
      for (let k = 0; k < secRaw.cutSegments2D.length; k++) {
        const s = secRaw.cutSegments2D[k];
        const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
        if (len <= 1e-5) continue;
        cutSegsForHatch.push(s);
        const tid = deterministicId('sec_cut', [handleId, k, s.a[0].toFixed(3), s.a[1].toFixed(3)]);
        cutPieces.push({
          id: tid,
          trackId: tid,
          source: {
            modelId: handleId,
            bodyId: `body:${s.bodyId}`,
            placementId: 'world',
            faceIds: ['cap:0'],
            featureIds: [],
            sourceKind: 'CUT',
          },
          geometry: [{ kind: 'LINE', a: s.a, b: s.b }],
          visibility: 'VISIBLE',
          semantic: 'SECTION_CUT',
          coverage: { state: 'UNIQUE', by: [] },
          accuracy: { kind: 'ANALYTIC' },
          geometryBackend: 'OCCT',
          visibilityBackend: 'OCCT',
          visibilityEvidence: 'occt_brep_cut_cap',
          protectedBoundary: true,
          protectedOpening: true,
          lengthMm: len,
        });
      }
    }

    const combinedRaw = [...secRaw.pieces.filter((p) => p.visibility === 'VISIBLE'), ...cutPieces];
    trace.record('A_CANDIDATES', combinedRaw);

    const { kept: nonSeam } = evaluateParametricSeamsR047(combinedRaw, tol.eps_p);
    trace.record('B_HLR_RAW', nonSeam);

    const coverageRes = resolvePieceIntervalCoverage(nonSeam, tol);
    trace.record('C_COVERAGE', coverageRes.pieces, coverageRes.events);

    const preCurves: CurveData[] = [];
    for (let i = 0; i < coverageRes.pieces.length; i++) {
      const c = pieceToLegacyCurve(coverageRes.pieces[i], tol, i);
      if (c) preCurves.push(c);
    }

    const planePt = add3(vf.origin, mul3(vf.view_direction, offsetMm));
    const proj2d = (p: [number, number, number]): Vec2 => {
      const d = sub3(p, vf.origin);
      return [dot3(d, vf.right), dot3(d, vf.up)];
    };

    const activeCylinders = rec.rawMesh.cylinders.filter((cyl) => {
      const p0 = add3(cyl.axisPoint, mul3(cyl.axisDir, cyl.sMin));
      const p1 = add3(cyl.axisPoint, mul3(cyl.axisDir, cyl.sMax));
      const d0 = dot3(sub3(p0, planePt), vf.view_direction);
      const d1 = dot3(sub3(p1, planePt), vf.view_direction);
      const axParallelCut = Math.abs(dot3(cyl.axisDir, vf.view_direction)) < 0.05;
      return axParallelCut ? (d0 + d1) * 0.5 + cyl.radius > -0.05 : Math.max(d0, d1) > 0.05;
    });
    const activeCones = rec.rawMesh.cones.filter((cone) => {
      const p0 = add3(cone.axisPoint, mul3(cone.axisDir, cone.sMin));
      const p1 = add3(cone.axisPoint, mul3(cone.axisDir, cone.sMax));
      const d0 = dot3(sub3(p0, planePt), vf.view_direction);
      const d1 = dot3(sub3(p1, planePt), vf.view_direction);
      const maxR = Math.max(cone.rMin, cone.rMax);
      const axParallelCut = Math.abs(dot3(cone.axisDir, vf.view_direction)) < 0.05;
      return axParallelCut ? (d0 + d1) * 0.5 + maxR > -0.05 : Math.max(d0, d1) > 0.05;
    });

    const interpreted = interpretViewCurves(preCurves, {
      cylinders: activeCylinders,
      cones: activeCones,
      viewFrame: vf,
      mode: relevance,
      section: true,
      tol,
      viewName: 'SECTION',
      reclassify: classifyPrimitive,
    });
    // UNI EN ISO 128-40: section views omit HIDDEN dashed edges behind cut plane
    const curves = interpreted.curves.filter((c) => c.visibility !== 'HIDDEN');
    const finalPieces: ProjectedPiece[] = curves.map((c, i) =>
      ensureProjectedPieceFromCurve(c, handleId, i)
    );
    trace.record('D_CLASSIFICATION', finalPieces);

    const brep = this.getOrComputeBrepAnalysis(rec, tol);
    const pointInCap = (pt: Vec2): boolean =>
      secRaw.cutPolygons2D.some(
        (poly) => pointInPolygon2D(pt, poly.outer) && !poly.holes.some((h) => pointInPolygon2D(pt, h))
      );

    const draftingCylinders = activeCylinders.filter((cyl) => {
      const cosAx = Math.abs(dot3(cyl.axisDir, vf.view_direction));
      if (cosAx >= 0.15) return true;
      const p0 = add3(cyl.axisPoint, mul3(cyl.axisDir, cyl.sMin));
      const p1 = add3(cyl.axisPoint, mul3(cyl.axisDir, cyl.sMax));
      const mid = mul3(add3(p0, p1), 0.5);
      const dMid = dot3(sub3(mid, planePt), vf.view_direction);
      if (dMid <= cyl.radius + 0.25) return true;
      return !pointInCap(proj2d(mid));
    });

    // R016: omit hatching on longitudinally sectioned rib webs
    const ribExcludePolys: Vec2[][] = [];
    for (const rib of brep.ribs) {
      if (!rib.poly3D || rib.poly3D.length < 3) continue;
      if (Math.abs(dot3(rib.thicknessNormal, vf.view_direction)) < 0.9) continue;
      const offsetFromRibMid = Math.abs(dot3(sub3(planePt, rib.center), rib.thicknessNormal));
      if (offsetFromRibMid <= rib.thicknessMm * 0.58 + 0.25) {
        ribExcludePolys.push(rib.poly3D.map((p) => proj2d(p)));
      }
    }

    const builtDraft = buildAdaptiveDrafting({
      curves,
      cylinders: draftingCylinders,
      cones: activeCones,
      vf,
      tol,
      axialGroups: brep.axialGroups,
      features: brep.features,
      viewName: 'SECTION',
      viewRegime: interpreted.stats.view_regime,
      section: true,
    });
    let drafting =
      relevance === 'intelligent'
        ? filterDraftingByRetainedCurves(builtDraft.drafting, curves, interpreted.stats.view_regime, tol)
        : builtDraft.drafting;
    drafting = resolveDraftingCollinearity(drafting, curves, brep.axialGroups, tol);

    const hatching = generate45DegreeHatches(cutSegsForHatch, undefined, ribExcludePolys);
    trace.record('E_DRAFTING_SCENE', finalPieces);

    const oracle = validateViewAgainstIndependentOracle(
      finalPieces,
      undefined,
      [],
      vf,
      tol,
      'SECTION',
      coverageRes.pieces.filter((p) => p.visibility !== 'HIDDEN')
    );

    let analyticPieces = 0;
    let boundedPieces = 0;
    let sampledPieces = 0;
    for (const p of finalPieces) {
      if (p.accuracy.kind === 'ANALYTIC') analyticPieces++;
      else if (p.accuracy.kind === 'BOUNDED') boundedPieces++;
      else sampledPieces++;
    }

    const qualityReport: ProjectionQuality = {
      backend: 'OCCT',
      geometryBackend: 'OCCT',
      visibilityBackend: 'OCCT',
      engineVersion: this.version,
      mode: 'EXACT_FIRST',
      analyticPieces,
      boundedPieces,
      sampledPieces,
      uncertainPieces: 0,
      fallbackReasons: [],
      unsupportedFaces: rec.unsupportedFaces.map((f) => `face:${f}`),
      validationStatus: oracle.validationStatus,
      validated: oracle.validationStatus === 'PASS',
    };

    const sectionLoops: SectionLoop2D[] = [];
    for (let pi = 0; pi < secRaw.cutPolygons2D.length; pi++) {
      const poly = secRaw.cutPolygons2D[pi];
      const hatchDeg = poly.bodyId % 2 === 1 ? -45 : 45;
      sectionLoops.push({
        id: `occt_body_${poly.bodyId}_outer_${pi}`,
        points: poly.outer.map(([x, y]) => ({ x, y })),
        isHole: false,
        bodyId: `body:${poly.bodyId}`,
        hatchAngleDeg: hatchDeg,
      });
      for (let hi = 0; hi < poly.holes.length; hi++) {
        sectionLoops.push({
          id: `occt_body_${poly.bodyId}_hole_${pi}_${hi}`,
          points: poly.holes[hi].map(([x, y]) => ({ x, y })),
          isHole: true,
          bodyId: `body:${poly.bodyId}`,
          hatchAngleDeg: hatchDeg,
        });
      }
    }
    const sectionTopology = validateSectionTopology(sectionLoops);

    const diagnostics: RuleDiagnosticRecord[] = [
      ...brep.diagnostics,
      ...oracle.diagnostics,
      ...builtDraft.diagnostics,
      {
        ruleId: 'R033',
        view: 'SECTION',
        targetId: `${sectionTopology.closedLoopsCount}_loops`,
        operation: 'section_topology_validation',
        residualOrTolerance: `holes=${sectionTopology.holeIslandsCount}, hatchConsistent=${sectionTopology.hatchConsistent}`,
        outcome: sectionTopology.valid ? 'OK' : 'DA_VERIFICARE',
        reason: sectionTopology.valid
          ? `Loop di sezione B-Rep chiusi e coerenti (${sectionTopology.closedLoopsCount} loop, ${sectionTopology.holeIslandsCount} cavità)`
          : sectionTopology.warnings.join(' | '),
      },
      ...(ribExcludePolys.length > 0
        ? [
            {
              ruleId: 'R016',
              view: 'SECTION',
              targetId: `${ribExcludePolys.length}_ribs`,
              operation: 'rib_longitudinal_hatch_exclusion',
              residualOrTolerance: `excluded_polys=${ribExcludePolys.length}`,
              outcome: 'OK' as const,
              reason: 'Omitted 45-deg hatching on longitudinally sectioned rib faces per ISO 128-50',
            },
          ]
        : []),
    ];

    const secTolPolicy = tolerancePolicyFromProjectionTolerances(tol, boundingBoxDiagonalMm(rec.bounds));
    const secLevel1 = buildCertifiedLevel1GeometryFromPieces(
      'SECTION',
      handleId,
      combinedRaw,
      secTolPolicy.maxChordalErrorMm,
      'OCCT_BREP'
    );
    const secLevel1Hash = hashLevel1Geometry(secLevel1);
    const secLevel2 = secLevel1.curves.map((c) => cloneEvidenceCurve(c));
    resolveEvidenceCoincidencePass(secLevel2, secTolPolicy);
    const secEvidenceDiagnostics = buildViewDiagnostics(secLevel1.curves.length, secLevel2);
    const secTolSummary = formatTolerancePolicySummary(secTolPolicy);
    const secTechnicalRepresentation: TechnicalViewRepresentation = {
      viewId: 'SECTION',
      sourceLevel1Hash: secLevel1Hash,
      tolerancePolicySummary: secTolSummary,
      curves: secLevel2,
      diagnostics: secEvidenceDiagnostics,
    };
    const secCanonicalView = toCanonicalViewDefinitionFromFrame('SECTION', vf, 'FIRST_ANGLE', 1.0);

    const finalCurves: CurveData[] = [...curves];

    return {
      sectionMesh: secRaw.sectionMesh,
      cutPolygons2D: secRaw.cutPolygons2D,
      cutSegments2D: cutSegsForHatch,
      ...(secRaw.sectionValidation ? { sectionValidation: secRaw.sectionValidation } : {}),
      pieces: finalPieces,
      legacyCurves: finalCurves,
      stages: trace.getSnapshots(),
      durationMs: Math.round(performance.now() - t0),
      effectiveBackend: 'OCCT',
      accuracy: { kind: 'ANALYTIC' },
      fallbackReasons: [],
      drafting,
      hatching,
      ribExcludePolys,
      diagnostics,
      qualityReport,
      validationStatus: oracle.validationStatus,
      features: brep.features,
      axialGroups: brep.axialGroups,
      omittedCount: interpreted.stats.omitted_count,
      sectionTopology,
      evidenceDiagnostics: secEvidenceDiagnostics,
      level1Hash: secLevel1Hash,
      tolerancePolicySummary: secTolSummary,
      canonicalView: secCanonicalView,
      technicalRepresentation: secTechnicalRepresentation,
    };
  }

  async concurrentSection(
    handleId: string,
    teaching: TeachingFrame,
    vf: ViewFrame,
    definition: import('../types.ts').ConcurrentSectionDefinition,
    tol: ProjectionTolerances,
    opts?: BackendSectionOptions
  ): Promise<BackendSectionResult> {
    const t0 = performance.now();
    const rec = this.handles.get(handleId);
    if (!rec) throw new ApiV2Error('NOT_FOUND', `Unknown OCCT handle ${handleId}`, 404);
    const relevance: RelevanceMode = opts?.relevance ?? 'intelligent';

    const secRaw = await this.enqueue<{
      sectionMesh: MeshData;
      cutPolygons2D: CutPolygon2D[];
      cutSegments2D: Array<{ a: Vec2; b: Vec2; bodyId: number }>;
      cutAreaPlane1Mm2: number;
      cutAreaPlane2Mm2: number;
      sectionValidation?: {
        isSolidValid: boolean;
        capFacesCount: number;
        bodyCount: number;
        warnings: string[];
      };
      pieces: ProjectedPiece[];
    }>(
      'CONCURRENT_SECTION',
      () => ({
        handleId,
        teaching,
        vf,
        definition,
        deflectionMm: tol.eps_a,
      }),
      { requiresHandleId: handleId, signal: opts?.signal, timeoutMs: opts?.timeoutMs }
    );

    const trace = new StageTraceCollector();
    const cutPieces: ProjectedPiece[] = [];
    const cutSegsForHatch: Array<{ a: Vec2; b: Vec2; bodyId: number }> = [];
    const hingeX = dot3(sub3(definition.intersectionAxis3D.origin, vf.origin), vf.right);

    for (let pi = 0; pi < secRaw.cutPolygons2D.length; pi++) {
      const poly = secRaw.cutPolygons2D[pi];
      const rings = [poly.outer, ...poly.holes];
      for (let ri = 0; ri < rings.length; ri++) {
        const ring = rings[ri];
        for (let k = 0; k < ring.length; k++) {
          const a = ring[k];
          const b = ring[(k + 1) % ring.length];
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (len <= 1e-5) continue;
          cutSegsForHatch.push({ a, b, bodyId: poly.bodyId });
          // Omit thick solid cut contour right along the fold axis (ISO 128-3: no thick line on fold axis unless real edge)
          const onFoldAxis = Math.abs(a[0] - hingeX) < 0.08 && Math.abs(b[0] - hingeX) < 0.08;
          if (onFoldAxis) continue;
          const tid = deterministicId('csec_cut', [handleId, pi, ri, k, a[0].toFixed(3), a[1].toFixed(3)]);
          cutPieces.push({
            id: tid,
            trackId: tid,
            source: {
              modelId: handleId,
              bodyId: `body:${poly.bodyId}`,
              placementId: 'world',
              faceIds: [`cap:${pi}`],
              featureIds: [],
              sourceKind: 'CUT',
            },
            geometry: [{ kind: 'LINE', a, b }],
            visibility: 'VISIBLE',
            semantic: 'SECTION_CUT',
            coverage: { state: 'UNIQUE', by: [] },
            accuracy: { kind: 'ANALYTIC' },
            geometryBackend: 'OCCT',
            visibilityBackend: 'OCCT',
            visibilityEvidence: 'occt_concurrent_brep_cut_cap',
            protectedBoundary: true,
            protectedOpening: true,
            lengthMm: len,
          });
        }
      }
    }

    const combinedRaw = [...secRaw.pieces.filter((p) => p.visibility === 'VISIBLE'), ...cutPieces];
    trace.record('A_CANDIDATES', combinedRaw);

    const { kept: nonSeam } = evaluateParametricSeamsR047(combinedRaw, tol.eps_p);
    trace.record('B_HLR_RAW', nonSeam);

    const coverageRes = resolvePieceIntervalCoverage(nonSeam, tol);
    trace.record('C_COVERAGE', coverageRes.pieces, coverageRes.events);

    const preCurves: CurveData[] = [];
    for (let i = 0; i < coverageRes.pieces.length; i++) {
      const c = pieceToLegacyCurve(coverageRes.pieces[i], tol, i);
      if (c) preCurves.push(c);
    }

    const planePt = definition.intersectionAxis3D.origin;
    const proj2d = (p: [number, number, number]): Vec2 => {
      const d = sub3(p, vf.origin);
      return [dot3(d, vf.right), dot3(d, vf.up)];
    };

    const brep = this.getOrComputeBrepAnalysis(rec, tol);

    // R016: omit hatching on longitudinally sectioned rib webs (checked against BOTH half-planes)
    const ribExcludePolys: Vec2[][] = [];
    for (const rib of brep.ribs) {
      if (!rib.poly3D || rib.poly3D.length < 3) continue;
      const inP1 = Math.abs(dot3(rib.thicknessNormal, definition.plane1.normal)) >= 0.9;
      const inP2 = Math.abs(dot3(rib.thicknessNormal, definition.plane2.normal)) >= 0.9;
      if (!inP1 && !inP2) continue;
      const off1 = Math.abs(dot3(sub3(planePt, rib.center), rib.thicknessNormal));
      if (off1 <= rib.thicknessMm * 0.58 + 0.25) {
        ribExcludePolys.push(rib.poly3D.map((p) => proj2d(p)));
      }
    }

    const interpreted = interpretViewCurves(preCurves, {
      cylinders: rec.rawMesh.cylinders,
      cones: rec.rawMesh.cones,
      viewFrame: vf,
      mode: relevance,
      section: true,
      tol,
      viewName: definition.label,
      reclassify: classifyPrimitive,
    });
    // UNI EN ISO 128-40: omit HIDDEN lines in concurrent section view
    const curves = interpreted.curves.filter((c) => c.visibility !== 'HIDDEN');
    const finalPieces: ProjectedPiece[] = curves.map((c, i) =>
      ensureProjectedPieceFromCurve(c, handleId, i)
    );
    trace.record('D_CLASSIFICATION', finalPieces);

    // Unified single-phase 45-degree hatching across both subdomains
    const hatching = generate45DegreeHatches(cutSegsForHatch, undefined, ribExcludePolys);

    const builtDraft = buildAdaptiveDrafting({
      curves,
      cylinders: rec.rawMesh.cylinders,
      cones: rec.rawMesh.cones,
      vf,
      tol,
      axialGroups: brep.axialGroups,
      features: brep.features,
      viewName: definition.label,
      viewRegime: interpreted.stats.view_regime,
      section: true,
    });
    let drafting =
      relevance === 'intelligent'
        ? filterDraftingByRetainedCurves(builtDraft.drafting, curves, interpreted.stats.view_regime, tol)
        : builtDraft.drafting;
    drafting = resolveDraftingCollinearity(drafting, curves, brep.axialGroups, tol);
    trace.record('E_DRAFTING_SCENE', finalPieces);

    const expectedAreaMm2 = (secRaw.cutAreaPlane1Mm2 ?? 0) + (secRaw.cutAreaPlane2Mm2 ?? 0);
    const qa = computeConcurrentSectionQa({
      cutPolygons2D: secRaw.cutPolygons2D,
      hatching,
      expectedAreaMm2: expectedAreaMm2 > 0 ? expectedAreaMm2 : undefined,
      tolMm: Math.max(0.2, tol.eps_p * 5),
    });

    const minY = curves.reduce((m, c) => c.points.reduce((m2, [, y]) => Math.min(m2, y), m), Infinity);
    const maxY = curves.reduce((m, c) => c.points.reduce((m2, [, y]) => Math.max(m2, y), m), -Infinity);
    const foldAxisLine: [Vec2, Vec2] | undefined =
      definition.showFoldAxis !== false && Number.isFinite(minY) && Number.isFinite(maxY) && maxY > minY
        ? [
            [hingeX, minY - 2],
            [hingeX, maxY + 2],
          ]
        : undefined;

    const sectionLoops: SectionLoop2D[] = [];
    for (let pi = 0; pi < secRaw.cutPolygons2D.length; pi++) {
      const poly = secRaw.cutPolygons2D[pi];
      const hatchDeg = poly.bodyId % 2 === 1 ? -45 : 45;
      sectionLoops.push({
        id: `occt_csec_body_${poly.bodyId}_outer_${pi}`,
        points: poly.outer.map(([x, y]) => ({ x, y })),
        isHole: false,
        bodyId: `body:${poly.bodyId}`,
        hatchAngleDeg: hatchDeg,
      });
      for (let hi = 0; hi < poly.holes.length; hi++) {
        sectionLoops.push({
          id: `occt_csec_body_${poly.bodyId}_hole_${pi}_${hi}`,
          points: poly.holes[hi].map(([x, y]) => ({ x, y })),
          isHole: true,
          bodyId: `body:${poly.bodyId}`,
          hatchAngleDeg: hatchDeg,
        });
      }
    }
    const sectionTopology = validateSectionTopology(sectionLoops);

    const secTolPolicy = tolerancePolicyFromProjectionTolerances(tol, boundingBoxDiagonalMm(rec.bounds));
    const secLevel1 = buildCertifiedLevel1GeometryFromPieces(
      definition.label,
      handleId,
      combinedRaw,
      secTolPolicy.maxChordalErrorMm,
      'OCCT_BREP'
    );
    const secLevel1Hash = hashLevel1Geometry(secLevel1);
    const secLevel2 = secLevel1.curves.map((c) => cloneEvidenceCurve(c));
    resolveEvidenceCoincidencePass(secLevel2, secTolPolicy);
    const secEvidenceDiagnostics = buildViewDiagnostics(secLevel1.curves.length, secLevel2);
    const secTolSummary = formatTolerancePolicySummary(secTolPolicy);
    const secTechnicalRepresentation: TechnicalViewRepresentation = {
      viewId: definition.label,
      sourceLevel1Hash: secLevel1Hash,
      tolerancePolicySummary: secTolSummary,
      curves: secLevel2,
      diagnostics: secEvidenceDiagnostics,
    };
    const secCanonicalView = toCanonicalViewDefinitionFromFrame(definition.label, vf, 'FIRST_ANGLE', 1.0);

    const validationStatus: ValidationStatus =
      qa.status === 'PASS' ? 'PASS' : qa.status === 'WARN' ? 'PASS' : 'FAIL';

    const qualityReport: ProjectionQuality = {
      backend: 'OCCT',
      geometryBackend: 'OCCT',
      visibilityBackend: 'OCCT',
      engineVersion: this.version,
      mode: 'EXACT_FIRST',
      analyticPieces: finalPieces.filter((p) => p.accuracy.kind === 'ANALYTIC').length,
      boundedPieces: finalPieces.filter((p) => p.accuracy.kind === 'BOUNDED').length,
      sampledPieces: finalPieces.filter((p) => p.accuracy.kind === 'SAMPLED').length,
      uncertainPieces: 0,
      fallbackReasons: [],
      unsupportedFaces: rec.unsupportedFaces.map((f) => `face:${f}`),
      validationStatus,
      validated: qa.status !== 'FAIL',
    };

    const diagnostics: RuleDiagnosticRecord[] = [
      ...brep.diagnostics,
      ...builtDraft.diagnostics,
      {
        ruleId: 'R033',
        view: definition.label,
        targetId: `${sectionTopology.closedLoopsCount}_loops`,
        operation: 'concurrent_section_qa',
        residualOrTolerance: `L1=${qa.plane1LengthMm.toFixed(2)}mm, L2=${qa.plane2LengthMm.toFixed(2)}mm, Ltot=${qa.totalUnfoldedLengthMm.toFixed(2)}mm, area=${qa.hatchAreaMm2.toFixed(2)}mm²`,
        outcome: qa.status === 'FAIL' ? 'DA_VERIFICARE' : 'OK',
        reason:
          qa.warnings.length === 0
            ? `Sezione concorrente certificata ISO 128-3 (${definition.includedAngleDeg.toFixed(1)}°)`
            : qa.warnings.join(' | '),
      },
    ];

    return {
      sectionMesh: secRaw.sectionMesh,
      cutPolygons2D: secRaw.cutPolygons2D,
      cutSegments2D: cutSegsForHatch,
      ...(secRaw.sectionValidation ? { sectionValidation: secRaw.sectionValidation } : {}),
      pieces: finalPieces,
      legacyCurves: curves,
      stages: trace.getSnapshots(),
      durationMs: Math.round(performance.now() - t0),
      effectiveBackend: 'OCCT',
      accuracy: { kind: 'ANALYTIC' },
      fallbackReasons: [],
      drafting,
      hatching,
      ribExcludePolys,
      diagnostics,
      qualityReport,
      validationStatus,
      features: brep.features,
      axialGroups: brep.axialGroups,
      omittedCount: interpreted.stats.omitted_count,
      sectionTopology,
      evidenceDiagnostics: secEvidenceDiagnostics,
      level1Hash: secLevel1Hash,
      tolerancePolicySummary: secTolSummary,
      canonicalView: secCanonicalView,
      technicalRepresentation: secTechnicalRepresentation,
      concurrentSection: {
        definition,
        qa,
        ...(foldAxisLine ? { foldAxisLine } : {}),
      },
    };
  }

  async concurrentSectorCut(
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
  }> {
    const rec = this.handles.get(handleId);
    if (!rec) throw new ApiV2Error('NOT_FOUND', `Unknown OCCT handle ${handleId}`, 404);
    return this.enqueue(
      'CONCURRENT_SECTOR_CUT',
      () => ({
        handleId,
        teaching,
        originWorld: params.originWorld,
        axisDirWorld: params.axisDirWorld,
        h1World: params.h1World,
        h2World: params.h2World,
        removedSector: params.removedSector,
        includeRemovedMesh: params.includeRemovedMesh,
        deflectionMm: params.deflectionMm ?? 0.14,
      }),
      { requiresHandleId: handleId, signal: opts?.signal, timeoutMs: opts?.timeoutMs }
    );
  }

  async displayMesh(
    handleId: string,
    teaching: TeachingFrame,
    opts?: { deflectionMm?: number; signal?: AbortSignal }
  ): Promise<MeshData> {
    const rec = this.handles.get(handleId);
    if (!rec) throw new ApiV2Error('NOT_FOUND', `Unknown OCCT handle ${handleId}`, 404);
    void opts?.deflectionMm;
    return this.enqueue<MeshData>(
      'MESH',
      () => ({ handleId, teaching }),
      { requiresHandleId: handleId, signal: opts?.signal }
    );
  }

  async release(handleId: string): Promise<void> {
    const rec = this.handles.get(handleId);
    if (!rec) return; // Idempotent release
    this.handles.delete(handleId);
    for (const slot of this.workers) {
      if (slot.loadedHandles.has(handleId)) {
        slot.loadedHandles.delete(handleId);
        if (!slot.dead && !slot.busy && !this.shutdownFlag) {
          void this.sendToSlot(slot, 'RELEASE', { handleId }, 5000).catch(() => {});
        }
      }
    }
  }

  async health(): Promise<BackendHealthStatus> {
    if (this.shutdownFlag) return 'UNAVAILABLE';
    try {
      this.ensureWorkers();
      // Ping one idle worker or wait for an active worker via short queue probe
      const pingSlot = this.workers.find((w) => w.ready && !w.dead && !w.busy);
      if (pingSlot) {
        await this.sendToSlot(pingSlot, 'PING', {}, 4000);
      } else if (this.workers.every((w) => w.dead)) {
        return 'UNAVAILABLE';
      }
      if (this.degradedReason || this.queue.length > this.maxQueue * 0.6) {
        return 'DEGRADED';
      }
      return 'READY';
    } catch {
      return 'UNAVAILABLE';
    }
  }

  getPoolConfig(): { poolSize: number; maxQueue: number; defaultTimeoutMs: number; degradedReason: string | null } {
    return {
      poolSize: this.poolSize,
      maxQueue: this.maxQueue,
      defaultTimeoutMs: this.defaultTimeoutMs,
      degradedReason: this.degradedReason,
    };
  }

  getStats(): BackendStats {
    this.sampleRss();
    return {
      activeWorkers: this.workers.filter((w) => w.busy).length,
      queuedTasks: this.queue.length,
      completedTasks: this.completedTasks,
      failedTasks: this.failedTasks,
      cancelledTasks: this.cancelledTasks,
      loadedHandles: this.handles.size,
      peakRssBytes: this.peakRssBytes,
    };
  }

  async shutdown(): Promise<void> {
    this.shutdownFlag = true;
    while (this.queue.length > 0) {
      const q = this.queue.shift()!;
      q.reject(new ApiV2Error('CANCELLED', 'Server shutting down', 503));
    }
    for (const req of this.pendingWorkerReqs.values()) {
      if (req.timer) clearTimeout(req.timer);
      req.reject(new ApiV2Error('CANCELLED', 'Server shutting down', 503));
    }
    this.pendingWorkerReqs.clear();
    this.handles.clear();
    await Promise.all(
      this.workers.map((w) =>
        w.worker.terminate().catch(() => {
          // ignore
        })
      )
    );
    this.workers.length = 0;
  }
}

export { polylineLengthMm };
