import type {
  BenchmarkCaseSpec,
  BenchmarkCategory,
  BenchmarkSuiteReport,
  BoxAnimation,
  CadPayload,
  JobResult,
  SampleModel,
  SheetExportResult,
  SheetOptions,
} from './types';

function createTabSessionToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ol-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// Per-tab ephemeral session token for server-side session cache & job isolation (Rev 3.0 Q20)
const TAB_SESSION_TOKEN = createTabSessionToken();

function sessionHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    'X-OrthoLearn-Session': TAB_SESSION_TOKEN,
    ...extra,
  };
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { message?: string })?.message || `HTTP ${res.status}`);
  }
  return data as T;
}

export async function fetchSamples(): Promise<SampleModel[]> {
  const res = await fetch('/api/v2/samples');
  return parseJson<SampleModel[]>(res);
}

export async function fetchSampleStep(filename: string): Promise<CadPayload> {
  const res = await fetch(`/api/v2/samples/${encodeURIComponent(filename)}`);
  return parseJson<CadPayload>(res);
}

export async function startJob(payload: Record<string, unknown>): Promise<string> {
  const res = await fetch('/api/v2/jobs', {
    method: 'POST',
    headers: sessionHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await parseJson<{ job_id: string }>(res);
  return data.job_id;
}

export async function cancelJob(jobId: string): Promise<void> {
  await fetch(`/api/v2/jobs/${encodeURIComponent(jobId)}`, {
    method: 'DELETE',
    headers: sessionHeaders(),
  });
}

export async function waitForJobResult(
  jobId: string,
  onProgress: (msg: string) => void,
  signal?: AbortSignal
): Promise<JobResult> {
  while (true) {
    if (signal?.aborted) {
      await cancelJob(jobId).catch(() => {});
      throw new Error('Elaborazione annullata');
    }
    const res = await fetch(`/api/v2/jobs/${encodeURIComponent(jobId)}`, {
      signal,
      headers: sessionHeaders(),
    });
    const state = await parseJson<{
      status: 'running' | 'complete' | 'failed' | 'cancelled';
      message?: string;
      error?: { message?: string };
    }>(res);
    if (state.status === 'cancelled') {
      throw new Error('Elaborazione annullata');
    }
    if (state.status === 'failed') {
      throw new Error(state.error?.message || 'Elaborazione fallita');
    }
    if (state.status === 'complete') {
      const resultRes = await fetch(`/api/v2/jobs/${encodeURIComponent(jobId)}/result`, {
        signal,
        headers: sessionHeaders(),
      });
      return parseJson<JobResult>(resultRes);
    }
    if (state.message) onProgress(state.message);
    await new Promise((r) => setTimeout(r, 120));
  }
}

export async function generateSheet(jobId: string, options: SheetOptions): Promise<SheetExportResult> {
  const res = await fetch(`/api/v2/jobs/${encodeURIComponent(jobId)}/sheet`, {
    method: 'POST',
    headers: sessionHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(options),
  });
  return parseJson<SheetExportResult>(res);
}

export async function generateBox(
  jobId: string,
  options: { rear_parent?: 'LEFT' | 'RIGHT' }
): Promise<BoxAnimation> {
  const res = await fetch(`/api/v2/jobs/${encodeURIComponent(jobId)}/box`, {
    method: 'POST',
    headers: sessionHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(options),
  });
  return parseJson<BoxAnimation>(res);
}

export async function requestExportArtifact(
  jobId: string,
  format: 'svg' | 'pdf',
  options: SheetOptions
): Promise<{ url: string; filename: string }> {
  const res = await fetch(`/api/v2/jobs/${encodeURIComponent(jobId)}/export`, {
    method: 'POST',
    headers: sessionHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ format, options }),
  });
  return parseJson<{ url: string; filename: string }>(res);
}

export function triggerBlobDownload(
  blob: Blob,
  filename: string
): { objectUrl: string; filename: string } {
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
  }, 1500);
  return { objectUrl, filename };
}

export async function fetchAuthorizedExportBlob(url: string): Promise<Blob> {
  const res = await fetch(url, { headers: sessionHeaders() });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { message?: string })?.message || `HTTP ${res.status}`);
  }
  return res.blob();
}

export async function downloadAuthorizedArtifact(url: string, filename: string): Promise<void> {
  const blob = await fetchAuthorizedExportBlob(url);
  const { objectUrl } = triggerBlobDownload(blob, filename);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
}

export async function fetchBenchmarkCatalog(): Promise<{
  categories: BenchmarkCategory[];
  catalog: BenchmarkCaseSpec[];
}> {
  const res = await fetch('/api/v2/benchmarks', { headers: sessionHeaders() });
  return parseJson<{ categories: BenchmarkCategory[]; catalog: BenchmarkCaseSpec[] }>(res);
}

export async function runBenchmarks(
  categories?: BenchmarkCategory[],
  limit?: number
): Promise<BenchmarkSuiteReport> {
  const res = await fetch('/api/v2/benchmarks/run', {
    method: 'POST',
    headers: sessionHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ categories, limit }),
  });
  return parseJson<BenchmarkSuiteReport>(res);
}
