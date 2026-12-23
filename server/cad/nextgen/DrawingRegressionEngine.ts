import fs from 'node:fs/promises';
import path from 'node:path';
import type { BackendKind, WireView } from '../types.ts';
import { executeCadJob, exportSheet } from '../facade.ts';
import { ModelSession } from '../session.ts';
import { buildSyntheticCorpusStep, DRAWING_CORPUS } from './DrawingCorpus.ts';
import type {
  CorpusCategory,
  DrawingCorpusEntry,
  DrawingRegressionReport,
  RegressionCaseResult,
} from './types.ts';

export interface DrawingRegressionOptions {
  corpus?: DrawingCorpusEntry[];
  categories?: CorpusCategory[];
  limit?: number;
  includeExports?: boolean;
  datasetDir?: string;
  backend?: BackendKind;
}

async function resolveCorpusStepBytes(
  entry: DrawingCorpusEntry,
  datasetDir: string
): Promise<{ bytes: Uint8Array; filename: string }> {
  if (entry.source === 'dataset' && entry.datasetFile) {
    let resolvedFile = entry.datasetFile;
    const direct = path.join(datasetDir, resolvedFile);
    try {
      return { bytes: new Uint8Array(await fs.readFile(direct)), filename: resolvedFile };
    } catch (err: any) {
      if (err?.code === 'ENOENT') {
        const files = await fs.readdir(datasetDir);
        const match = files.find((f) => f.toLowerCase() === resolvedFile.toLowerCase());
        if (!match) throw err;
        resolvedFile = match;
        return {
          bytes: new Uint8Array(await fs.readFile(path.join(datasetDir, resolvedFile))),
          filename: resolvedFile,
        };
      }
      throw err;
    }
  }
  if (entry.syntheticBuilder || entry.syntheticParams) {
    return {
      bytes: buildSyntheticCorpusStep(entry),
      filename: `${entry.id}.step`,
    };
  }
  return {
    bytes: buildSyntheticCorpusStep('flange_4'),
    filename: `${entry.id}.step`,
  };
}

/**
 * Automated Drawing Regression Engine:
 * Re-runs orthographic projections and SVG/PDF sheet exports against DrawingCorpus entries,
 * measuring curve counts, B-Rep ownership coverage, hidden & silhouette ratios,
 * feature preservation %, and export structure integrity.
 */
export class DrawingRegressionEngine {
  async runRegression(options: DrawingRegressionOptions = {}): Promise<DrawingRegressionReport> {
    const datasetDir = options.datasetDir ?? path.resolve(process.cwd(), 'validation/dataset');
    const includeExports = options.includeExports !== false;
    const session = new ModelSession();

    let entries = options.corpus ?? DRAWING_CORPUS;
    if (options.categories && options.categories.length > 0) {
      const allowed = new Set(options.categories);
      entries = entries.filter((e) => allowed.has(e.category));
    }
    if (options.limit && options.limit > 0) {
      entries = entries.slice(0, options.limit);
    }

    const cases: RegressionCaseResult[] = [];

    for (const entry of entries) {
      const t0 = performance.now();
      const failureReasons: string[] = [];

      try {
        const { bytes, filename } = await resolveCorpusStepBytes(entry, datasetDir);
        const res = await executeCadJob(
          {
            api_version: 'v2',
            operation: 'project',
            backend: options.backend ?? 'OCCT',
            line_policy: 'intelligent',
            cad: {
              format: 'STEP',
              filename,
              data_base64: Buffer.from(bytes).toString('base64'),
            },
            outputs: { mesh: false, box_animation: false, sheet: includeExports },
          },
          process.cwd(),
          () => {},
          session
        );

        const views: WireView[] = res.views ?? [];
        const orthoViews = views.filter((v) => !v.section);
        const allCurves = orthoViews.flatMap((v) => v.curves);
        const curveCount = allCurves.length;
        const hiddenCount = allCurves.filter((c) => c.visibility === 'HIDDEN').length;
        const silhouetteCount = allCurves.filter(
          (c) =>
            c.kind === 'OUTLINE' ||
            c.provenance?.nextGenSemantic === 'VISIBLE_SILHOUETTE' ||
            c.provenance?.nextGenSemantic === 'HIDDEN_SILHOUETTE'
        ).length;

        const hiddenRatio = curveCount > 0 ? Number((hiddenCount / curveCount).toFixed(4)) : 0;
        const silhouetteRatio = curveCount > 0 ? Number((silhouetteCount / curveCount).toFixed(4)) : 0;

        let ownershipRatio = res.ownership_graph?.ownershipCoverageRatio;
        if (ownershipRatio === undefined) {
          const owned = allCurves.filter(
            (c) =>
              c.provenance?.sourceEdgeId !== undefined ||
              (c.provenance?.sourceFaceIds?.length ?? 0) > 0 ||
              Boolean(c.provenance?.featureId)
          ).length;
          ownershipRatio = curveCount > 0 ? Number((owned / curveCount).toFixed(4)) : 1;
        }

        const fc = res.feature_consistency;
        const featurePreservationRatio = fc?.coverageRatio ?? 1;
        const features = orthoViews[0]?.features ?? [];
        const holesCount = features.filter((f) => f.kind === 'cylinder' && f.isBore).length;
        const cylindersCount = features.filter((f) => f.kind === 'cylinder' && !f.isBore).length;

        const sheet = includeExports
          ? res.sheet ?? exportSheet(views, { format: 'A3', artifacts: ['svg', 'pdf'] }, filename)
          : undefined;
        const svgStr = sheet?.svg ?? '';
        const svgValid =
          !includeExports ||
          (svgStr.includes('<svg') &&
            svgStr.includes('</svg>') &&
            entry.expectedSvgSpec.mustContainViews.every((vn) => svgStr.includes(vn)));
        const svgStrokeCount = includeExports
          ? (svgStr.match(/<(line|path|circle|ellipse|polyline)\b/gi) ?? []).length
          : 0;

        const pdfBytes = sheet?.pdf_base64 ? Buffer.from(sheet.pdf_base64, 'base64') : Buffer.alloc(0);
        const pdfValid =
          !includeExports ||
          (pdfBytes.length >= entry.expectedPdfSpec.minBytes &&
            pdfBytes.subarray(0, 5).toString('ascii') === '%PDF-');
        const svgAuditPassed = !includeExports || (sheet?.svg_audit_passed ?? svgValid);
        const pdfAuditPassed = !includeExports || (sheet?.pdf_audit_passed ?? pdfValid);

        // Evaluate expected signatures & compute deltas
        const ecs = entry.expectedCurveSignature;
        const efs = entry.expectedFeatureSignature;
        const curveCountWithinExpected = curveCount >= ecs.minCurves && curveCount <= ecs.maxCurves;

        if (!curveCountWithinExpected) {
          failureReasons.push(`curveCount=${curveCount} fuori range [${ecs.minCurves}, ${ecs.maxCurves}]`);
        }
        if (orthoViews.length < ecs.minViews) {
          failureReasons.push(`viewCount=${orthoViews.length} < ${ecs.minViews}`);
        }
        if (ownershipRatio < ecs.minOwnershipRatio) {
          failureReasons.push(`ownershipRatio=${ownershipRatio.toFixed(3)} < ${ecs.minOwnershipRatio}`);
        }
        if (hiddenRatio > ecs.maxHiddenRatio) {
          failureReasons.push(`hiddenRatio=${hiddenRatio.toFixed(3)} > ${ecs.maxHiddenRatio}`);
        }
        if (silhouetteRatio > ecs.maxSilhouetteRatio) {
          failureReasons.push(`silhouetteRatio=${silhouetteRatio.toFixed(3)} > ${ecs.maxSilhouetteRatio}`);
        }
        if (features.length < efs.minFeatures) {
          failureReasons.push(`features=${features.length} < ${efs.minFeatures}`);
        }
        if (holesCount < efs.minHoles) {
          failureReasons.push(`holes=${holesCount} < ${efs.minHoles}`);
        }
        if (cylindersCount < efs.minCylinders) {
          failureReasons.push(`cylinders=${cylindersCount} < ${efs.minCylinders}`);
        }
        if (featurePreservationRatio < efs.minPreservationRatio) {
          failureReasons.push(`featurePreservation=${featurePreservationRatio.toFixed(3)} < ${efs.minPreservationRatio}`);
        }
        if (includeExports) {
          if (!svgValid || !svgAuditPassed) failureReasons.push('SVG export invalid o audit post-export fallito');
          if (svgStrokeCount < entry.expectedSvgSpec.minStrokes) {
            failureReasons.push(`svgStrokeCount=${svgStrokeCount} < ${entry.expectedSvgSpec.minStrokes}`);
          }
          if (!pdfValid || !pdfAuditPassed) failureReasons.push('PDF export header %PDF- o audit post-export fallito');
        }

        const overallScore = res.quality_scores?.overall ?? 0;
        const certifiedOwnershipRatio = res.ownership_graph?.certifiedOwnershipCoverage ?? ownershipRatio;

        cases.push({
          id: entry.id,
          name: entry.name,
          category: entry.category,
          passed: failureReasons.length === 0,
          metrics: {
            curveCount,
            ownershipRatio,
            certifiedOwnershipRatio,
            hiddenRatio,
            silhouetteRatio,
            featurePreservationRatio,
            viewCount: orthoViews.length,
            svgValid,
            svgAuditPassed,
            svgStrokeCount,
            pdfValid,
            pdfAuditPassed,
            pdfByteLength: pdfBytes.length,
            overallScore,
          },
          deltas: {
            curveCountWithinExpected,
            ownershipDelta: Number((ownershipRatio - ecs.minOwnershipRatio).toFixed(4)),
            hiddenRatioDelta: Number((ecs.maxHiddenRatio - hiddenRatio).toFixed(4)),
            silhouetteRatioDelta: Number((ecs.maxSilhouetteRatio - silhouetteRatio).toFixed(4)),
            featurePreservationDelta: Number((featurePreservationRatio - efs.minPreservationRatio).toFixed(4)),
          },
          failureReasons,
          durationMs: Math.round(performance.now() - t0),
        });
      } catch (err: any) {
        cases.push({
          id: entry.id,
          name: entry.name,
          category: entry.category,
          passed: false,
          metrics: {
            curveCount: 0,
            ownershipRatio: 0,
            hiddenRatio: 0,
            silhouetteRatio: 0,
            featurePreservationRatio: 0,
            viewCount: 0,
            svgValid: false,
            svgStrokeCount: 0,
            pdfValid: false,
            pdfByteLength: 0,
            overallScore: 0,
          },
          deltas: {
            curveCountWithinExpected: false,
            ownershipDelta: -entry.expectedCurveSignature.minOwnershipRatio,
            hiddenRatioDelta: 0,
            silhouetteRatioDelta: 0,
            featurePreservationDelta: -entry.expectedFeatureSignature.minPreservationRatio,
          },
          failureReasons: [err?.message ?? String(err)],
          durationMs: Math.round(performance.now() - t0),
        });
      }
    }

    const totalCases = cases.length;
    const passedCases = cases.filter((c) => c.passed).length;
    const passRate = totalCases > 0 ? Number((passedCases / totalCases).toFixed(4)) : 1;
    const averageOwnershipRatio =
      totalCases > 0
        ? Number((cases.reduce((s, c) => s + c.metrics.ownershipRatio, 0) / totalCases).toFixed(4))
        : 1;
    const averageFeaturePreservationRatio =
      totalCases > 0
        ? Number((cases.reduce((s, c) => s + c.metrics.featurePreservationRatio, 0) / totalCases).toFixed(4))
        : 1;
    const averageScore =
      totalCases > 0
        ? Number((cases.reduce((s, c) => s + c.metrics.overallScore, 0) / totalCases).toFixed(1))
        : 0;

    return {
      executedAt: new Date().toISOString(),
      totalCases,
      passedCases,
      passRate,
      averageOwnershipRatio,
      averageFeaturePreservationRatio,
      averageScore,
      cases,
    };
  }
}
