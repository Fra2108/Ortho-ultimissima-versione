import crypto from 'node:crypto';
import type {
  Curve2D,
  Interval,
  ProjectedPiece,
  StageEvent,
  StageName,
  StageSnapshot,
  Vec2,
} from '../types.ts';
import { circularDomainToIntervals02Pi, curve2DLength, totalCircularSpan } from './exactCurve.ts';

export function deterministicId(prefix: string, parts: Array<string | number>): string {
  const hash = crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 12);
  return `${prefix}:${hash}`;
}

export class StageTraceCollector {
  private readonly snapshots: StageSnapshot[] = [];

  record(
    stage: StageName,
    pieces: ProjectedPiece[],
    events: StageEvent[] = [],
    trackAngularCoverage = false
  ): StageSnapshot {
    let totalLengthMm = 0;
    for (const p of pieces) totalLengthMm += p.lengthMm;

    let angularCoverageByFeature: Record<string, number> | undefined;
    if (trackAngularCoverage) {
      const byFeat = new Map<string, Interval[]>();
      for (const p of pieces) {
        const fKey = p.source.featureIds[0] || p.source.edgeId || p.trackId;
        for (const g of p.geometry) {
          if (g.kind === 'CIRCLE') {
            (byFeat.get(fKey) ?? byFeat.set(fKey, []).get(fKey)!).push([0, Math.PI * 2]);
          } else if (g.kind === 'ARC') {
            const ivs = circularDomainToIntervals02Pi(g.start, g.sweep);
            const arr = byFeat.get(fKey) ?? byFeat.set(fKey, []).get(fKey)!;
            arr.push(...ivs);
          }
        }
      }
      angularCoverageByFeature = {};
      for (const [k, ivs] of byFeat.entries()) {
        angularCoverageByFeature[k] = Number(totalCircularSpan(ivs).toFixed(4));
      }
    }

    const snap: StageSnapshot = {
      stage,
      curveCount: pieces.reduce((acc, p) => acc + p.geometry.length, 0),
      pieceCount: pieces.length,
      totalLengthMm: Number(totalLengthMm.toFixed(4)),
      events: events.slice(0, 200),
      ...(angularCoverageByFeature ? { angularCoverageByFeature } : {}),
    };
    this.snapshots.push(snap);
    return snap;
  }

  getSnapshots(): StageSnapshot[] {
    return this.snapshots;
  }

  findFirstLossStage(featureKey: string, minSpanRad = Math.PI * 1.95): StageName | null {
    let wasCovered = false;
    for (const snap of this.snapshots) {
      const span = snap.angularCoverageByFeature?.[featureKey];
      if (span !== undefined && span >= minSpanRad) {
        wasCovered = true;
      } else if (wasCovered && (span === undefined || span < minSpanRad)) {
        return snap.stage;
      }
    }
    return null;
  }
}

export function computePieceLength(geom: Curve2D[], fallbackPts?: Vec2[]): number {
  if (geom.length > 0) {
    let sum = 0;
    for (const g of geom) sum += curve2DLength(g);
    return sum;
  }
  if (!fallbackPts || fallbackPts.length < 2) return 0;
  let len = 0;
  for (let i = 1; i < fallbackPts.length; i++) {
    len += Math.hypot(fallbackPts[i][0] - fallbackPts[i - 1][0], fallbackPts[i][1] - fallbackPts[i - 1][1]);
  }
  return len;
}
