import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import { ApiV2Error, type Bounds6, type SheetOptions } from './server/cad/types.ts';
import {
  executeCadJob,
  exportBox,
  exportSheet,
  getCadBackendHealth,
  MAX_BASE64_BYTES,
  shutdownCadBackends,
  validateStepPayload,
  type ExecuteResult,
} from './server/cad/facade.ts';
import { ModelSession } from './server/cad/session.ts';
import {
  INDUSTRIAL_BENCHMARK_CATALOG,
  runIndustrialBenchmarkSuite,
} from './server/cad/nextgen/benchmarkSuite.ts';
import { CORPUS_CATEGORIES, DRAWING_CORPUS } from './server/cad/nextgen/DrawingCorpus.ts';
import { DrawingRegressionEngine } from './server/cad/nextgen/DrawingRegressionEngine.ts';
import type { BenchmarkCategory, CorpusCategory } from './server/cad/nextgen/types.ts';

const ROOT = process.cwd();
const PORT = Number(process.env.PORT ?? 3000);
const HOST = '0.0.0.0';

interface JobRecord {
  id: string;
  sessionOwner: string | null;
  status: 'running' | 'complete' | 'failed' | 'cancelled';
  message: string;
  error?: { api_version: 'v2'; code: string; message: string };
  result?: ExecuteResult;
  cancelled: boolean;
  abortController: AbortController;
  exports: Map<string, { filename: string; type: string; data: Buffer }>;
}

function getCallerSession(req: Request): string | null {
  const raw = req.headers['x-ortholearn-session'];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/[\x00-\x1f]/.test(trimmed)) return null;
  return trimmed.slice(0, 128);
}

function assertJobAccess(job: JobRecord | undefined, req: Request, res: Response): job is JobRecord {
  if (!job) {
    res.status(404).json({ message: 'Unknown job' });
    return false;
  }
  if (job.sessionOwner !== null) {
    const caller = getCallerSession(req);
    if (caller !== job.sessionOwner) {
      res.status(403).json({
        api_version: 'v2',
        code: 'FORBIDDEN',
        message: 'Session mismatch: job belongs to another caller',
      });
      return false;
    }
  }
  return true;
}

export function createOrthoLearnApp(rootDir = ROOT) {
  const jobs = new Map<string, JobRecord>();
  const sessions = new Map<string, ModelSession>();

  function getSession(key: string): ModelSession {
    let s = sessions.get(key);
    if (s) {
      sessions.delete(key);
      sessions.set(key, s);
      return s;
    }
    while (sessions.size >= 6) {
      const oldest = sessions.keys().next().value;
      if (oldest !== undefined) {
        const dropped = sessions.get(oldest);
        dropped?.clearUnleased(false);
        sessions.delete(oldest);
      } else {
        break;
      }
    }
    s = new ModelSession();
    sessions.set(key, s);
    return s;
  }

  const app = express();
  app.use(express.json({ limit: '95mb' }));

  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    if (!err) return next();
    if (err.type === 'entity.too.large' || err.status === 413) {
      res.status(413).json({
        api_version: 'v2',
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload exceeds size limit',
      });
      return;
    }
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({
        api_version: 'v2',
        code: 'INVALID_REQUEST',
        message: 'Malformed JSON body',
      });
      return;
    }
    next(err);
  });

  const maxUploadBytes = Math.floor((MAX_BASE64_BYTES * 3) / 4);

  app.get('/api/v2/health', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const health = await getCadBackendHealth();
      res.status(health.status === 'UNAVAILABLE' ? 503 : 200).json({ ...health, max_upload_bytes: maxUploadBytes });
    } catch (err) {
      res.status(503).json({
        api_version: 'v2',
        status: 'UNAVAILABLE',
        max_upload_bytes: maxUploadBytes,
        message: err instanceof Error ? err.message : 'Health probe failed',
      });
    }
  });

  app.get('/api/v2/samples', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Max-Upload-Bytes', String(maxUploadBytes));
    try {
      const manifestPath = path.join(rootDir, 'validation', 'manifest.json');
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const list = (manifest.models ?? []).map((item: any) => ({
        id: item.id,
        filename: path.basename(item.step),
        orientation: {
          front: item.front_normal,
          up: item.up_reference,
          origin: item.view_origin,
        },
        sections: item.sections ?? [],
        views: item.views ?? [],
        scale: item.scale ?? 1,
      }));
      res.json(list);
    } catch (err) {
      res.status(500).json({ message: err instanceof Error ? err.message : 'Failed to load samples' });
    }
  });

  app.get('/api/v2/samples/:filename', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const filename = req.params.filename;
    if (
      !filename ||
      filename.includes('..') ||
      filename.includes('/') ||
      filename.includes('\\') ||
      /[\x00-\x1f]/.test(filename) ||
      path.basename(filename) !== filename
    ) {
      res.status(400).json({ message: 'Invalid sample filename' });
      return;
    }
    const datasetDir = path.resolve(rootDir, 'validation', 'dataset');
    const target = path.resolve(datasetDir, filename);
    const ext = path.extname(target).toLowerCase();
    if (
      !target.startsWith(datasetDir + path.sep) ||
      path.dirname(target) !== datasetDir ||
      (ext !== '.step' && ext !== '.stp') ||
      !fs.existsSync(target)
    ) {
      res.status(404).json({ message: 'Sample not found' });
      return;
    }
    const data = fs.readFileSync(target);
    res.json({
      format: 'STEP',
      filename,
      data_base64: data.toString('base64'),
    });
  });

  app.post('/api/v2/jobs', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({ message: 'Request must be an object' });
      return;
    }
    if (body.api_version !== 'v2') {
      res.status(400).json({ api_version: 'v2', code: 'INVALID_VERSION', message: 'api_version must be v2' });
      return;
    }
    const cad = body.cad ?? {};
    if (typeof cad !== 'object' || cad === null || Array.isArray(cad)) {
      res.status(400).json({ message: 'CAD must be an object' });
      return;
    }

    // Q21: Pre-decode validation of base64 length, format, and filename before Buffer allocation
    if (typeof cad.data_base64 === 'string' && cad.data_base64.length > MAX_BASE64_BYTES) {
      res.status(413).json({
        api_version: 'v2',
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Encoded STEP payload exceeds 90 MiB limit',
      });
      return;
    }
    try {
      validateStepPayload(cad as Record<string, unknown>);
    } catch (err) {
      if (err instanceof ApiV2Error) {
        res.status(err.status).json(err.toWire());
        return;
      }
      res.status(400).json({ message: err instanceof Error ? err.message : 'Invalid CAD payload' });
      return;
    }

    const sessionOwner = getCallerSession(req);
    const stepHash = crypto.createHash('sha256').update(String(cad.data_base64)).digest('hex');
    const sessionKey = `${sessionOwner ?? 'public'}::${stepHash}`;
    const session = getSession(sessionKey);

    const id = crypto.randomUUID().replace(/-/g, '');
    const abortController = new AbortController();
    const record: JobRecord = {
      id,
      sessionOwner,
      status: 'running',
      message: 'Avvio motore CAD',
      cancelled: false,
      abortController,
      exports: new Map(),
    };
    jobs.set(id, record);

    if (jobs.size > 4) {
      const keys = Array.from(jobs.keys());
      for (let i = 0; i < keys.length - 4; i++) {
        const old = jobs.get(keys[i]);
        if (old?.result && old.status === 'complete') {
          old.result.mesh = undefined;
          old.result.section_mesh = undefined;
          old.result.box = undefined;
        }
      }
    }
    while (jobs.size > 64) {
      let evictKey: string | undefined;
      for (const [k, v] of jobs.entries()) {
        if (k !== id && !v.result?.views) {
          evictKey = k;
          break;
        }
      }
      if (!evictKey) {
        const oldest = jobs.keys().next().value;
        if (oldest && oldest !== id) evictKey = oldest;
      }
      if (evictKey) jobs.delete(evictKey);
      else break;
    }

    setImmediate(async () => {
      try {
        const result = await executeCadJob(
          body,
          rootDir,
          (msg) => {
            if (!record.cancelled) record.message = msg;
          },
          session,
          () => record.cancelled,
          record.abortController.signal
        );
        if (record.cancelled || record.abortController.signal.aborted) return;
        record.result = result;
        record.status = 'complete';
        record.message = 'Elaborazione completata';
      } catch (err) {
        if (record.cancelled || record.abortController.signal.aborted) return;
        const wire =
          err instanceof ApiV2Error
            ? err.toWire()
            : {
                api_version: 'v2' as const,
                code: 'INTERNAL_ERROR',
                message: err instanceof Error ? err.message : String(err),
              };
        record.status = 'failed';
        record.error = wire;
      }
    });

    res.status(202).json({ job_id: id });
  });

  app.get('/api/v2/jobs/:id', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const job = jobs.get(req.params.id);
    if (!assertJobAccess(job, req, res)) return;
    if (job.cancelled) {
      res.json({ status: 'cancelled' });
      return;
    }
    if (job.status === 'failed') {
      res.json({ status: 'failed', error: job.error });
      return;
    }
    res.json({ status: job.status, message: job.message });
  });

  app.get('/api/v2/jobs/:id/result', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const job = jobs.get(req.params.id);
    if (!assertJobAccess(job, req, res)) return;
    if (job.cancelled) {
      res.json({ status: 'cancelled' });
      return;
    }
    if (!job.result) {
      res.status(404).json({ message: 'Result not ready' });
      return;
    }
    res.json(job.result);
  });

  app.delete('/api/v2/jobs/:id', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const job = jobs.get(req.params.id);
    if (!assertJobAccess(job, req, res)) return;
    job.cancelled = true;
    job.status = 'cancelled';
    job.abortController.abort();
    res.json({ status: 'cancelled' });
  });

  app.post('/api/v2/jobs/:id/export', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const job = jobs.get(req.params.id);
    if (!assertJobAccess(job, req, res)) return;
    try {
      if (job.cancelled) throw new Error('Elaborazione annullata');
      if (!job.result?.views) throw new Error('Confirm Exact HLR before exporting');

      const format = req.body?.format;
      if (format !== 'svg' && format !== 'pdf') {
        throw new Error('Formato di esportazione non supportato');
      }
      const options = (req.body?.options ?? {}) as SheetOptions;
      if (typeof options !== 'object' || options === null || Array.isArray(options)) {
        throw new Error('Opzioni tavola non valide');
      }

      const sheet = exportSheet(job.result.views, { ...options, artifacts: [format] }, job.result.filename);
      const data =
        format === 'svg' ? Buffer.from(sheet.svg, 'utf8') : Buffer.from(sheet.pdf_base64, 'base64');
      const exportId = `${crypto.createHash('sha256').update(data).digest('hex')}.${format}`;

      if (!job.exports.has(exportId)) {
        if (job.exports.size >= 32) {
          throw new Error('Limite esportazioni raggiunto per questo lavoro; genera un nuovo lavoro.');
        }
        const stem = path.basename(job.result.filename, path.extname(job.result.filename)).slice(0, 100);
        job.exports.set(exportId, {
          filename: `${stem}.${format}`,
          type: format === 'svg' ? 'image/svg+xml' : 'application/pdf',
          data,
        });
      }
      const info = job.exports.get(exportId)!;
      res.json({
        url: `/api/v2/jobs/${job.id}/exports/${exportId}`,
        filename: info.filename,
      });
    } catch (err) {
      res.status(400).json({ message: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/v2/jobs/:id/exports/:exportId', (req, res) => {
    const job = jobs.get(req.params.id);
    if (!assertJobAccess(job, req, res)) return;
    const info = job.exports.get(req.params.exportId);
    if (!info) {
      res.status(404).json({ message: 'Esportazione non trovata' });
      return;
    }
    const ext = req.params.exportId.split('.').pop() ?? 'bin';
    res.setHeader('Content-Type', info.type);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="OrthoLearn.${ext}"; filename*=UTF-8''${encodeURIComponent(info.filename)}`
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(info.data);
  });

  app.post('/api/v2/jobs/:id/box', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const job = jobs.get(req.params.id);
    if (!assertJobAccess(job, req, res)) return;
    try {
      if (!job.result) throw new Error('Unknown job');
      res.json(exportBox(job.result.bounds as Bounds6, req.body ?? {}));
    } catch (err) {
      res.status(400).json({ message: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/v2/jobs/:id/sheet', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const job = jobs.get(req.params.id);
    if (!assertJobAccess(job, req, res)) return;
    try {
      if (!job.result?.views) throw new Error('Confirm Exact HLR before exporting');
      res.json(exportSheet(job.result.views, (req.body ?? {}) as SheetOptions, job.result.filename));
    } catch (err) {
      res.status(400).json({ message: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/v2/benchmarks', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      categories: ['CAT1_BASE', 'CAT2_TANGENCIES', 'CAT3_FLANGES', 'CAT4_INDUSTRIAL'],
      catalog: INDUSTRIAL_BENCHMARK_CATALOG,
    });
  });

  app.post('/api/v2/benchmarks/run', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const categories = Array.isArray(req.body?.categories)
        ? (req.body.categories as BenchmarkCategory[])
        : undefined;
      const limit = typeof req.body?.limit === 'number' ? req.body.limit : undefined;
      const datasetDir = path.join(rootDir, 'validation', 'dataset');
      const report = await runIndustrialBenchmarkSuite({ datasetDir, categories, limit });
      res.json(report);
    } catch (err) {
      res.status(500).json({ message: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/v2/corpus', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      categories: CORPUS_CATEGORIES,
      corpus: DRAWING_CORPUS,
    });
  });

  app.post('/api/v2/regression/run', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const categories = Array.isArray(req.body?.categories)
        ? (req.body.categories as CorpusCategory[])
        : undefined;
      const limit = typeof req.body?.limit === 'number' ? req.body.limit : undefined;
      const includeExports = req.body?.includeExports !== false;
      const datasetDir = path.join(rootDir, 'validation', 'dataset');
      const engine = new DrawingRegressionEngine();
      const report = await engine.runRegression({
        datasetDir,
        categories,
        limit,
        includeExports,
      });
      res.json(report);
    } catch (err) {
      res.status(500).json({ message: err instanceof Error ? err.message : String(err) });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ message: 'Unknown endpoint' });
  });

  return app;
}

async function startServer() {
  const app = createOrthoLearnApp(ROOT);

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(ROOT, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const httpServer = app.listen(PORT, HOST, () => {
    console.log(`OrthoLearn server listening on http://${HOST}:${PORT}`);
  });
  httpServer.keepAliveTimeout = 120_000;
  httpServer.headersTimeout = 125_000;
  httpServer.requestTimeout = 300_000;

  const gracefulShutdown = async () => {
    httpServer.close();
    await shutdownCadBackends();
    process.exit(0);
  };
  process.on('SIGINT', () => void gracefulShutdown());
  process.on('SIGTERM', () => void gracefulShutdown());
}

if (process.env.ORTHOLEARN_NO_AUTOSTART !== '1') {
  startServer().catch((err) => {
    console.error('Failed to start OrthoLearn server:', err);
    process.exit(1);
  });
}
