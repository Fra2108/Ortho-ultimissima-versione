import { ApiV2Error } from './types.ts';
import type { RawMesh } from './stepLoader.ts';
import type { MeshTopology } from './projection.ts';

export interface CacheEntryMeta<T = unknown> {
  key: string;
  category: string;
  value: T;
  byteSize: number;
  createdAt: number;
  lastAccessedAt: number;
  ttlMs: number;
  leaseCount: number;
  onEvict?: (value: T) => void | Promise<void>;
}

export interface SessionStats {
  entries: number;
  totalBytes: number;
  activeLeases: number;
  inFlightCount: number;
  generation: number;
}

interface InFlightRecord<T = unknown> {
  promise: Promise<T>;
  mergedController: AbortController;
  activeSubscribers: number;
}

export function estimateByteSize(val: unknown, depth = 0): number {
  if (val == null) return 8;
  if (typeof val === 'string') return val.length * 2 + 24;
  if (typeof val === 'number' || typeof val === 'boolean') return 8;
  if (ArrayBuffer.isView(val)) return val.byteLength + 32;
  if (val instanceof ArrayBuffer) return val.byteLength + 32;
  if (depth >= 3) return 128;
  if (Array.isArray(val)) {
    if (val.length === 0) return 32;
    const sample = Math.min(val.length, 6);
    let sum = 0;
    for (let i = 0; i < sample; i++) {
      sum += estimateByteSize(val[i], depth + 1);
    }
    return Math.round((sum / sample) * val.length) + 32;
  }
  if (typeof val === 'object') {
    const entries = Object.entries(val as Record<string, unknown>);
    let sum = 48;
    for (const [k, v] of entries) {
      sum += k.length * 2 + estimateByteSize(v, depth + 1);
    }
    return sum;
  }
  return 64;
}

export function buildCacheKey(parts: {
  modelId: string;
  backendKind: string;
  backendVersion: string;
  opKey: string;
}): string {
  return `${parts.modelId}|${parts.backendKind}|${parts.backendVersion}|${parts.opKey}`;
}

export class ModelSession {
  maxEntries: number;
  maxBytes: number;
  defaultTtlMs: number;
  modelId: string | null = null;
  rawMesh: RawMesh | null = null;
  topology: MeshTopology | null = null;

  private cache = new Map<string, Map<string, CacheEntryMeta<any>>>();
  private totalBytes = 0;
  private generation = 0;
  private inFlight = new Map<string, InFlightRecord<any>>();

  constructor(
    maxEntries = 48,
    maxBytes = 256 * 1024 * 1024,
    defaultTtlMs = 30 * 60 * 1000
  ) {
    this.maxEntries = maxEntries;
    this.maxBytes = maxBytes;
    this.defaultTtlMs = defaultTtlMs;
  }

  nextGeneration(): number {
    return ++this.generation;
  }

  getGeneration(): number {
    return this.generation;
  }

  isCurrentGeneration(gen: number): boolean {
    return gen === this.generation;
  }

  async load(modelId: string, loader: () => Promise<RawMesh>): Promise<RawMesh> {
    if (this.modelId !== modelId || !this.rawMesh) {
      this.nextGeneration();
      const mesh = await loader();
      this.modelId = modelId;
      this.rawMesh = mesh;
      this.topology = null;
      this.clearUnleased();
    }
    return this.rawMesh;
  }

  setRawMesh(modelId: string, rawMesh: RawMesh): void {
    if (this.modelId !== modelId) {
      this.nextGeneration();
      this.topology = null;
      this.clearUnleased();
    }
    this.modelId = modelId;
    this.rawMesh = rawMesh;
  }

  private getCategoryMap(category: string): Map<string, CacheEntryMeta<any>> {
    let entries = this.cache.get(category);
    if (!entries) {
      entries = new Map();
      this.cache.set(category, entries);
    }
    return entries;
  }

  private invokeEvict(entry: CacheEntryMeta<any>): void {
    this.totalBytes = Math.max(0, this.totalBytes - entry.byteSize);
    if (entry.onEvict) {
      try {
        const res = entry.onEvict(entry.value);
        if (res && typeof (res as Promise<void>).catch === 'function') {
          (res as Promise<void>).catch(() => {});
        }
      } catch {
        // ignore eviction callback errors
      }
    }
  }

  private pruneExpired(now = Date.now()): void {
    for (const [cat, entries] of this.cache.entries()) {
      for (const [key, entry] of entries.entries()) {
        if (entry.leaseCount === 0 && entry.ttlMs > 0 && now - entry.lastAccessedAt > entry.ttlMs) {
          entries.delete(key);
          this.invokeEvict(entry);
        }
      }
      if (entries.size === 0) this.cache.delete(cat);
    }
  }

  private evictCategoryOverflow(category: string): void {
    const entries = this.cache.get(category);
    if (!entries) return;
    const limit =
      category === 'mesh' || category === 'section_mesh'
        ? Math.min(this.maxEntries, 6)
        : this.maxEntries;
    if (entries.size <= limit) return;

    for (const [key, entry] of entries.entries()) {
      if (entries.size <= limit) break;
      if (entry.leaseCount > 0) continue;
      entries.delete(key);
      this.invokeEvict(entry);
    }
  }

  private evictByteBudget(): void {
    if (this.totalBytes <= this.maxBytes) return;
    const candidates: CacheEntryMeta<any>[] = [];
    for (const entries of this.cache.values()) {
      for (const entry of entries.values()) {
        if (entry.leaseCount === 0) candidates.push(entry);
      }
    }
    candidates.sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);
    for (const entry of candidates) {
      if (this.totalBytes <= this.maxBytes) break;
      const entries = this.cache.get(entry.category);
      if (entries && entries.delete(entry.key)) {
        this.invokeEvict(entry);
      }
    }
  }

  clearUnleased(force = false): void {
    for (const [cat, entries] of this.cache.entries()) {
      for (const [key, entry] of entries.entries()) {
        if (force || entry.leaseCount === 0) {
          entries.delete(key);
          this.invokeEvict(entry);
        }
      }
      if (entries.size === 0) this.cache.delete(cat);
    }
  }

  getCached<T>(category: string, key: string): T | undefined {
    const entries = this.cache.get(category);
    if (!entries) return undefined;
    const entry = entries.get(key);
    if (!entry) return undefined;
    const now = Date.now();
    if (entry.leaseCount === 0 && entry.ttlMs > 0 && now - entry.lastAccessedAt > entry.ttlMs) {
      entries.delete(key);
      this.invokeEvict(entry);
      return undefined;
    }
    entry.lastAccessedAt = now;
    entries.delete(key);
    entries.set(key, entry);
    return entry.value as T;
  }

  setCached<T>(
    category: string,
    key: string,
    value: T,
    opts?: { byteSize?: number; ttlMs?: number; onEvict?: (val: T) => void | Promise<void> }
  ): T {
    this.pruneExpired();
    const entries = this.getCategoryMap(category);
    const existing = entries.get(key);
    if (existing) {
      this.totalBytes = Math.max(0, this.totalBytes - existing.byteSize);
      entries.delete(key);
    }
    const byteSize = opts?.byteSize ?? estimateByteSize(value);
    const now = Date.now();
    const entry: CacheEntryMeta<T> = {
      key,
      category,
      value,
      byteSize,
      createdAt: now,
      lastAccessedAt: now,
      ttlMs: opts?.ttlMs ?? this.defaultTtlMs,
      leaseCount: existing?.leaseCount ?? 0,
      onEvict: opts?.onEvict,
    };
    entries.set(key, entry);
    this.totalBytes += byteSize;
    this.evictCategoryOverflow(category);
    this.evictByteBudget();
    return value;
  }

  remember<T>(
    category: string,
    key: string,
    build: () => T,
    opts?: { byteSize?: number; ttlMs?: number; onEvict?: (val: T) => void | Promise<void> }
  ): T {
    const hit = this.getCached<T>(category, key);
    if (hit !== undefined) return hit;
    const result = build();
    return this.setCached(category, key, result, opts);
  }

  async rememberAsync<T>(
    category: string,
    key: string,
    build: (signal: AbortSignal) => Promise<T>,
    opts?: {
      signal?: AbortSignal;
      byteSize?: number;
      ttlMs?: number;
      onEvict?: (val: T) => void | Promise<void>;
    }
  ): Promise<T> {
    const hit = this.getCached<T>(category, key);
    if (hit !== undefined) return hit;
    const result = await this.coalesceInFlight<T>(`${category}::${key}`, opts?.signal, build);
    // Do not duplicate on cache eviction if another subscriber already stored the same key
    if (this.getCached<T>(category, key) === undefined) {
      this.setCached(category, key, result, opts);
    }
    return result;
  }

  acquireLease(category: string, key: string): () => void {
    const entries = this.cache.get(category);
    const entry = entries?.get(key);
    if (!entry) return () => {};
    entry.leaseCount++;
    entry.lastAccessedAt = Date.now();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      entry.leaseCount = Math.max(0, entry.leaseCount - 1);
      entry.lastAccessedAt = Date.now();
      this.pruneExpired();
      this.evictByteBudget();
    };
  }

  hasActiveLease(category: string, key: string): boolean {
    const entry = this.cache.get(category)?.get(key);
    return Boolean(entry && entry.leaseCount > 0);
  }

  /**
   * Coalesces identical in-flight operations under `key`. Cancelling one subscriber's AbortSignal
   * rejects only that subscriber unless ALL active subscribers have aborted, in which case the
   * shared worker AbortController is aborted (Rev 3.0 Q16).
   */
  coalesceInFlight<T>(
    key: string,
    subscriberSignal: AbortSignal | undefined,
    factory: (mergedSignal: AbortSignal) => Promise<T>
  ): Promise<T> {
    if (subscriberSignal?.aborted) {
      return Promise.reject(new ApiV2Error('CANCELLED', 'Elaborazione annullata', 499));
    }

    let rec = this.inFlight.get(key) as InFlightRecord<T> | undefined;
    if (!rec) {
      const mergedController = new AbortController();
      const promise = factory(mergedController.signal).finally(() => {
        if (this.inFlight.get(key) === rec) {
          this.inFlight.delete(key);
        }
      });
      rec = {
        promise,
        mergedController,
        activeSubscribers: 0,
      };
      this.inFlight.set(key, rec);
    }

    rec.activeSubscribers++;
    const currentRec = rec;

    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        if (subscriberSignal && abortHandler) {
          subscriberSignal.removeEventListener('abort', abortHandler);
        }
      };

      const abortHandler = () => {
        if (settled) return;
        settled = true;
        cleanup();
        currentRec.activeSubscribers = Math.max(0, currentRec.activeSubscribers - 1);
        if (currentRec.activeSubscribers === 0) {
          currentRec.mergedController.abort();
        }
        reject(new ApiV2Error('CANCELLED', 'Elaborazione annullata', 499));
      };

      if (subscriberSignal) {
        subscriberSignal.addEventListener('abort', abortHandler, { once: true });
      }

      currentRec.promise.then(
        (val) => {
          if (settled) return;
          settled = true;
          cleanup();
          currentRec.activeSubscribers = Math.max(0, currentRec.activeSubscribers - 1);
          resolve(val);
        },
        (err) => {
          if (settled) return;
          settled = true;
          cleanup();
          currentRec.activeSubscribers = Math.max(0, currentRec.activeSubscribers - 1);
          reject(err);
        }
      );
    });
  }

  evictExpiredAndUnused(): number {
    const before = this.stats().entries;
    this.pruneExpired();
    this.evictByteBudget();
    return before - this.stats().entries;
  }

  stats(): SessionStats {
    let entriesCount = 0;
    let activeLeases = 0;
    for (const entries of this.cache.values()) {
      entriesCount += entries.size;
      for (const e of entries.values()) {
        if (e.leaseCount > 0) activeLeases++;
      }
    }
    return {
      entries: entriesCount,
      totalBytes: this.totalBytes,
      activeLeases,
      inFlightCount: this.inFlight.size,
      generation: this.generation,
    };
  }
}
