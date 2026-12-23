import type {
  BackendHealthStatus,
  Bounds6,
  MeshData,
  TeachingFrame,
  ViewFrame,
} from '../types.ts';
import { ApiV2Error } from '../types.ts';
import type { ProjectionTolerances } from '../tolerances.ts';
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

/**
 * Documented IPC adapter for SolidCraft / SolidCore (`solidcore-ops`).
 * Gate F1 reported rustc/cargo missing in this Node.js runtime, so this adapter
 * honestly reports UNAVAILABLE rather than fabricating geometric results.
 */
export class SolidCoreBackend implements ProjectionBackend {
  readonly kind = 'SOLIDCORE' as const;
  readonly version = 'solidcraft-d28911c8-ipc-v1';
  private readonly binaryAvailable = false;
  private readonly reason =
    'SolidCore native/WASM binary unavailable: rustc/cargo toolchain missing in Node runtime environment';

  async health(): Promise<BackendHealthStatus> {
    return this.binaryAvailable ? 'READY' : 'UNAVAILABLE';
  }

  getStats(): BackendStats {
    return {
      activeWorkers: 0,
      queuedTasks: 0,
      completedTasks: 0,
      failedTasks: 0,
      cancelledTasks: 0,
      loadedHandles: 0,
      peakRssBytes: process.memoryUsage().rss,
    };
  }

  private rejectUnavailable(): never {
    throw new ApiV2Error('BACKEND_UNAVAILABLE', this.reason, 503);
  }

  async importStep(): Promise<BackendImportResult> {
    this.rejectUnavailable();
  }

  async prepare(): Promise<BackendPrepareResult> {
    this.rejectUnavailable();
  }

  async project(
    _handleId: string,
    _vf: ViewFrame,
    _viewName: string,
    _tol: ProjectionTolerances,
    _opts?: BackendProjectOptions
  ): Promise<BackendProjectResult> {
    this.rejectUnavailable();
  }

  async section(
    _handleId: string,
    _teaching: TeachingFrame,
    _vf: ViewFrame,
    _offsetMm: number,
    _tol: ProjectionTolerances,
    _opts?: BackendSectionOptions
  ): Promise<BackendSectionResult> {
    this.rejectUnavailable();
  }

  async displayMesh(_handleId: string, _teaching: TeachingFrame, _opts?: { deflectionMm?: number }): Promise<MeshData> {
    this.rejectUnavailable();
  }

  async release(): Promise<void> {
    // no-op
  }
}
