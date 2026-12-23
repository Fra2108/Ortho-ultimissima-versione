import type { CurveData, FeatureRecord, Vec2 } from '../types.ts';
import type {
  VisibilityCluster,
  VisibilityConflict,
  VisibilityGraphReport,
  VisibilityInterval,
  VisibilityNode,
} from './types.ts';
import { classifyBrepCurve, isImpossibleProjectedArc } from './semanticClassifier.ts';
import type { FeatureOwnershipGraph } from './FeatureOwnershipGraph.ts';

export interface VisibilityGraphOutput {
  curves: CurveData[];
  nodes: VisibilityNode[];
  intervals: VisibilityInterval[];
  clusters: VisibilityCluster[];
  report: VisibilityGraphReport;
}

export interface VisibilityResolverOptions {
  features?: FeatureRecord[];
  ownershipGraph?: FeatureOwnershipGraph;
  envelopeMarginMm?: number;
  collinearTolMm?: number;
  minSegmentLenMm?: number;
}

function dist2D(a: Vec2, b: Vec2): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function curveLength(pts: Vec2[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += dist2D(pts[i - 1], pts[i]);
  return s;
}

function segIntersect2D(
  a: Vec2,
  b: Vec2,
  c: Vec2,
  d: Vec2,
  eps = 1e-4
): { t: number; u: number; pt: Vec2 } | null {
  const rX = b[0] - a[0];
  const rY = b[1] - a[1];
  const sX = d[0] - c[0];
  const sY = d[1] - c[1];
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) <= 1e-9) return null;
  const qpX = c[0] - a[0];
  const qpY = c[1] - a[1];
  const t = (qpX * sY - qpY * sX) / denom;
  const u = (qpX * rY - qpY * rX) / denom;
  if (t > eps && t < 1 - eps && u > eps && u < 1 - eps) {
    return { t, u, pt: [a[0] + t * rX, a[1] + t * rY] };
  }
  return null;
}

function mergeNumberIntervals(arr: Array<[number, number]>, tol = 1e-3): Array<[number, number]> {
  if (arr.length === 0) return [];
  const sorted = [...arr].sort((a, b) => a[0] - b[0]);
  const out: Array<[number, number]> = [[sorted[0][0], sorted[0][1]]];
  for (let i = 1; i < sorted.length; i++) {
    const last = out[out.length - 1];
    if (sorted[i][0] <= last[1] + tol) {
      if (sorted[i][1] > last[1]) last[1] = sorted[i][1];
    } else {
      out.push([sorted[i][0], sorted[i][1]]);
    }
  }
  return out;
}

/**
 * Explicit VisibilityGraph container storing structural nodes, carrier-backed intervals,
 * cluster groupings, and resolved/flagged conflicts.
 */
export class VisibilityGraph {
  readonly nodes: VisibilityNode[];
  readonly intervals: VisibilityInterval[];
  readonly clusters: VisibilityCluster[];
  readonly conflicts: VisibilityConflict[];
  readonly splitCount: number;
  readonly trimmedHiddenCount: number;
  readonly suppressedImpossibleArcs: number;
  readonly unresolvedOverlapsCount: number;

  constructor(params: {
    nodes: VisibilityNode[];
    intervals: VisibilityInterval[];
    clusters: VisibilityCluster[];
    conflicts: VisibilityConflict[];
    splitCount: number;
    trimmedHiddenCount: number;
    suppressedImpossibleArcs: number;
    unresolvedOverlapsCount: number;
  }) {
    this.nodes = params.nodes;
    this.intervals = params.intervals;
    this.clusters = params.clusters;
    this.conflicts = params.conflicts;
    this.splitCount = params.splitCount;
    this.trimmedHiddenCount = params.trimmedHiddenCount;
    this.suppressedImpossibleArcs = params.suppressedImpossibleArcs;
    this.unresolvedOverlapsCount = params.unresolvedOverlapsCount;
  }

  getIntervalsForEdge(edgeId: string): VisibilityInterval[] {
    return this.intervals.filter((iv) => iv.sourceEdgeId === edgeId);
  }

  getIntervalsForFeature(featureId: string): VisibilityInterval[] {
    return this.intervals.filter((iv) => iv.featureIds?.includes(featureId));
  }

  toReport(): VisibilityGraphReport {
    return {
      nodeCount: this.nodes.length,
      intervalCount: this.intervals.length,
      clusterCount: this.clusters.length,
      conflicts: this.conflicts,
      splitCount: this.splitCount,
      trimmedHiddenCount: this.trimmedHiddenCount,
      suppressedImpossibleArcs: this.suppressedImpossibleArcs,
      unresolvedOverlapsCount: this.unresolvedOverlapsCount,
    };
  }
}

/**
 * Post-HLR VisibilityResolver:
 * Operates strictly between Raw HLR / relevance filtering and Coincidence/Drafting:
 * 1) Filters impossible unbacked self-crossing/degenerate arcs
 * 2) Computes visible solid outer boundary envelope & clips dangling hidden tails
 * 3) Subtracts collinear visible segments & coincident visible circular/arc carriers from hidden curves
 * 4) Resolves same-carrier hidden overlap fragments & constructs the explicit VisibilityGraph.
 */
export class VisibilityResolver {
  private readonly options: VisibilityResolverOptions;

  constructor(options: VisibilityResolverOptions = {}) {
    this.options = options;
  }

  resolve(curves: CurveData[]): VisibilityGraphOutput & { graph: VisibilityGraph } {
    const features = this.options.features ?? [];
    const envelopeMargin = this.options.envelopeMarginMm ?? 0.35;
    const collinearTol = this.options.collinearTolMm ?? 0.08;
    const minSegLen = this.options.minSegmentLenMm ?? 0.25;

    const conflicts: VisibilityConflict[] = [];
    let suppressedImpossibleArcs = 0;
    let trimmedHiddenCount = 0;
    let splitCount = 0;

    // Step 1: Reject impossible unbacked arcs & compute outer visible bounds + blockers
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    const visibleStraightSegs: Array<{ a: Vec2; b: Vec2; ux: number; uy: number; len: number }> = [];
    const visibleCircles: Array<{ cx: number; cy: number; r: number }> = [];
    const stage1: CurveData[] = [];

    for (let i = 0; i < curves.length; i++) {
      const c = curves[i];
      if (c.points.length < 2) continue;
      if (isImpossibleProjectedArc(c)) {
        suppressedImpossibleArcs++;
        conflicts.push({
          id: `conflict_arc_${i}`,
          kind: 'IMPOSSIBLE_ARC',
          intervalIds: [c.provenance?.curveId ?? `c_${i}`],
          resolution: 'SUPPRESS',
          detail: 'Arco impossibile o auto-intersecante rimosso dal Visibility Graph',
        });
        continue;
      }

      if (c.visibility === 'VISIBLE') {
        for (let k = 0; k < c.points.length; k++) {
          const [x, y] = c.points[k];
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
          if (k > 0) {
            const a = c.points[k - 1];
            const b = c.points[k];
            const len = dist2D(a, b);
            if (len >= minSegLen) {
              visibleStraightSegs.push({
                a,
                b,
                ux: (b[0] - a[0]) / len,
                uy: (b[1] - a[1]) / len,
                len,
              });
            }
          }
        }
        if (c.primitive?.type === 'circle') {
          const [cx, cy] = c.primitive.center;
          const r = c.primitive.radius;
          if (cx - r < minX) minX = cx - r;
          if (cx + r > maxX) maxX = cx + r;
          if (cy - r < minY) minY = cy - r;
          if (cy + r > maxY) maxY = cy + r;
          visibleCircles.push({ cx, cy, r });
        }
      }
      stage1.push(c);
    }

    const hasEnvelope = Number.isFinite(minX) && Number.isFinite(maxX);

    // Step 2: Trim hidden lines against solid outer envelope, collinear visible edges, and coincident visible circles
    const processedCurves: CurveData[] = [];

    for (let i = 0; i < stage1.length; i++) {
      const c = stage1[i];

      // Suppress hidden circle/arc occluded identically by a visible full circle at the same center & radius
      if (
        c.visibility === 'HIDDEN' &&
        (c.primitive?.type === 'circle' || c.primitive?.type === 'arc') &&
        visibleCircles.length > 0 &&
        !c.tangentMeta?.isSilhouette &&
        c.tangentMeta?.visibility !== 'UNCERTAIN' &&
        c.tangentMeta?.classificationCertified !== false
      ) {
        const pr = c.primitive;
        const coveredByCircle = visibleCircles.some(
          (vc) =>
            Math.hypot(vc.cx - pr.center[0], vc.cy - pr.center[1]) <= collinearTol &&
            Math.abs(vc.r - pr.radius) <= collinearTol
        );
        if (coveredByCircle) {
          trimmedHiddenCount++;
          conflicts.push({
            id: `conflict_circle_vis_${i}`,
            kind: 'HIDDEN_UNDER_VISIBLE',
            intervalIds: [c.provenance?.curveId ?? `hc_${i}`],
            resolution: 'SUPPRESS',
            detail: 'Cerchio/arco nascosto completamente coperto da circonferenza visibile coincidente',
          });
          continue;
        }
      }

      if (
        c.visibility !== 'HIDDEN' ||
        c.primitive ||
        c.points.length !== 2 ||
        c.tangentMeta?.isSilhouette ||
        c.tangentMeta?.visibility === 'UNCERTAIN' ||
        c.tangentMeta?.classificationCertified === false
      ) {
        processedCurves.push(c);
        continue;
      }

      const [a0, b0] = c.points;
      const dx = b0[0] - a0[0];
      const dy = b0[1] - a0[1];
      const totalLen = Math.hypot(dx, dy);
      if (totalLen < minSegLen) continue;
      const ux = dx / totalLen;
      const uy = dy / totalLen;

      let validIntervals: Array<[number, number]> = [[0, 1]];

      // (a) Clip hidden straight line to visible outer bounding envelope
      if (hasEnvelope) {
        const eMinX = minX - envelopeMargin;
        const eMaxX = maxX + envelopeMargin;
        const eMinY = minY - envelopeMargin;
        const eMaxY = maxY + envelopeMargin;
        let tEnter = 0;
        let tLeave = 1;
        let clippedToBox = true;

        const clipAxis = (p0: number, delta: number, lo: number, hi: number): boolean => {
          if (Math.abs(delta) <= 1e-9) {
            return p0 >= lo && p0 <= hi;
          }
          let t1 = (lo - p0) / delta;
          let t2 = (hi - p0) / delta;
          if (t1 > t2) [t1, t2] = [t2, t1];
          tEnter = Math.max(tEnter, t1);
          tLeave = Math.min(tLeave, t2);
          return tEnter <= tLeave;
        };

        if (!clipAxis(a0[0], dx, eMinX, eMaxX) || !clipAxis(a0[1], dy, eMinY, eMaxY)) {
          clippedToBox = false;
        }
        if (!clippedToBox || tLeave - tEnter < minSegLen / totalLen) {
          trimmedHiddenCount++;
          conflicts.push({
            id: `conflict_env_${i}`,
            kind: 'HIDDEN_OUTSIDE_ENVELOPE',
            intervalIds: [c.provenance?.curveId ?? `h_${i}`],
            resolution: 'SUPPRESS',
            detail: 'Linea nascosta completamente esterna all’ingombro visibile del solido',
          });
          continue;
        }
        if (tEnter > 0.002 || tLeave < 0.998) {
          validIntervals = [[tEnter, tLeave]];
          trimmedHiddenCount++;
          conflicts.push({
            id: `conflict_tail_${i}`,
            kind: 'DANGLING_HIDDEN_TAIL',
            intervalIds: [c.provenance?.curveId ?? `h_${i}`],
            resolution: 'TRIM',
            detail: 'Estremità di linea nascosta tagliata sul contorno esterno visibile',
          });
        }
      }

      // (b) Subtract collinear visible segments
      const visBlockers: Array<[number, number]> = [];
      for (const vs of visibleStraightSegs) {
        const dot = Math.abs(ux * vs.ux + uy * vs.uy);
        if (dot < 0.997) continue;
        const perpA = Math.abs((vs.a[0] - a0[0]) * (-uy) + (vs.a[1] - a0[1]) * ux);
        const perpB = Math.abs((vs.b[0] - a0[0]) * (-uy) + (vs.b[1] - a0[1]) * ux);
        if (perpA <= collinearTol && perpB <= collinearTol) {
          const projA = ((vs.a[0] - a0[0]) * ux + (vs.a[1] - a0[1]) * uy) / totalLen;
          const projB = ((vs.b[0] - a0[0]) * ux + (vs.b[1] - a0[1]) * uy) / totalLen;
          const t0 = Math.max(0, Math.min(1, Math.min(projA, projB)));
          const t1 = Math.max(0, Math.min(1, Math.max(projA, projB)));
          if (t1 - t0 > 1e-4) visBlockers.push([t0, t1]);
        }
      }

      if (visBlockers.length > 0) {
        const mergedBlockers = mergeNumberIntervals(visBlockers, 0.015);
        const subtracted: Array<[number, number]> = [];
        for (const [s0, s1] of validIntervals) {
          let cur = s0;
          for (const [b0t, b1t] of mergedBlockers) {
            if (b1t <= cur + 1e-4 || b0t >= s1 - 1e-4) continue;
            if (b0t - cur > minSegLen / totalLen) {
              subtracted.push([cur, b0t]);
            }
            cur = Math.max(cur, b1t);
          }
          if (s1 - cur > minSegLen / totalLen) {
            subtracted.push([cur, s1]);
          }
        }
        if (
          subtracted.length !== validIntervals.length ||
          subtracted.some(
            (s, k) => Math.abs(s[1] - s[0] - (validIntervals[k]?.[1] - validIntervals[k]?.[0])) > 1e-3
          )
        ) {
          if (subtracted.length > validIntervals.length) splitCount++;
          conflicts.push({
            id: `conflict_collinear_${i}`,
            kind: 'HIDDEN_UNDER_VISIBLE',
            intervalIds: [c.provenance?.curveId ?? `h_${i}`],
            resolution: subtracted.length === 0 ? 'SUPPRESS' : subtracted.length > 1 ? 'SPLIT' : 'TRIM',
            detail: 'Sovrapposizione tra linea nascosta e spigolo visibile risolta per intervalli parametrici',
          });
        }
        validIntervals = subtracted;
      }

      for (let k = 0; k < validIntervals.length; k++) {
        const [t0, t1] = validIntervals[k];
        if ((t1 - t0) * totalLen < minSegLen) continue;
        const pStart: Vec2 = [a0[0] + t0 * dx, a0[1] + t0 * dy];
        const pEnd: Vec2 = [a0[0] + t1 * dx, a0[1] + t1 * dy];
        processedCurves.push({
          ...c,
          points: [pStart, pEnd],
          provenance: c.provenance
            ? {
                ...c.provenance,
                curveId: validIntervals.length > 1 ? `${c.provenance.curveId}_vg${k}` : c.provenance.curveId,
                coincidenceState: validIntervals.length > 1 ? 'split_resolved' : c.provenance.coincidenceState,
              }
            : undefined,
        });
      }
    }

    // Step 3: Build explicit VisibilityNode, VisibilityInterval, and VisibilityCluster graph
    const nodesMap = new Map<string, VisibilityNode>();
    const nodeKey = (p: Vec2) => `${Math.round(p[0] * 20)}_${Math.round(p[1] * 20)}`;
    const ensureNode = (pt: Vec2, intervalId: string): string => {
      const k = nodeKey(pt);
      let node = nodesMap.get(k);
      if (!node) {
        node = {
          id: `vn_${k}`,
          point: [Number(pt[0].toFixed(4)), Number(pt[1].toFixed(4))],
          degree: 0,
          intervalIds: [],
        };
        nodesMap.set(k, node);
      }
      node.degree++;
      node.intervalIds.push(intervalId);
      return node.id;
    };

    const intervals: VisibilityInterval[] = [];
    const clustersMap = new Map<string, VisibilityCluster>();

    const straightHiddenCount = processedCurves.filter((c) => c.visibility === 'HIDDEN' && c.points.length === 2).length;
    if (straightHiddenCount > 0 && visibleStraightSegs.length > 0 && straightHiddenCount <= 120) {
      for (const c of processedCurves) {
        if (c.visibility !== 'HIDDEN' || c.points.length !== 2) continue;
        const [a, b] = c.points;
        for (let vsIdx = 0; vsIdx < Math.min(visibleStraightSegs.length, 80); vsIdx++) {
          const hit = segIntersect2D(a, b, visibleStraightSegs[vsIdx].a, visibleStraightSegs[vsIdx].b);
          if (hit) {
            ensureNode(hit.pt, c.provenance?.curveId ?? 'hidden_x');
          }
        }
      }
    }

    let unresolvedOverlapsCount = 0;
    for (let i = 0; i < processedCurves.length; i++) {
      const c = processedCurves[i];
      const cls = classifyBrepCurve({ curve: c, features });
      const intervalId = c.provenance?.curveId ?? `vi_${i}`;
      const startPt = c.points[0];
      const endPt = c.points[c.points.length - 1];
      const startNodeId = ensureNode(startPt, intervalId);
      const endNodeId = ensureNode(endPt, intervalId);
      const lenMm = curveLength(c.points);

      const featureIds =
        c.provenance?.featureIds ??
        (c.provenance?.featureId ? [c.provenance.featureId] : undefined) ??
        (c.provenance?.sourceFaceIds?.length && this.options.ownershipGraph
          ? this.options.ownershipGraph.getFeatureIdsForFaces(c.provenance.sourceFaceIds)
          : undefined);

      const interval: VisibilityInterval = {
        id: intervalId,
        sourceEdgeId: c.provenance?.sourceEdgeId !== undefined ? String(c.provenance.sourceEdgeId) : undefined,
        sourceFaceIds: (c.provenance?.sourceFaceIds ?? []).map(String),
        ...(featureIds && featureIds.length > 0 ? { featureIds } : {}),
        semanticClass: cls.semanticClass,
        visibility: c.visibility,
        carrier: cls.carrier,
        tStart: 0,
        tEnd: 1,
        startPoint: startPt,
        endPoint: endPt,
        points: c.points,
        lengthMm: lenMm,
        startNodeId,
        endNodeId,
      };
      intervals.push(interval);

      const clusterKey = `${cls.carrier}:${interval.sourceEdgeId ?? intervalId}`;
      const existingCluster = clustersMap.get(clusterKey);
      if (existingCluster) {
        existingCluster.intervalIds.push(intervalId);
        // Same edgeId & carrier split into multiple unmerged intervals can indicate potential overlap if coincident
      } else {
        clustersMap.set(clusterKey, {
          id: `vc_${clusterKey}`,
          carrier: cls.carrier,
          intervalIds: [intervalId],
          winnerIntervalId: intervalId,
          semanticClass: cls.semanticClass,
          conflictResolved: false,
        });
      }
    }

    // Count collinear same-visibility exact overlaps remaining prior to CoincidenceResolverV2
    const straightItems = intervals.filter((iv) => iv.carrier === 'LINE' && iv.points.length === 2 && iv.lengthMm > minSegLen);
    if (straightItems.length <= 220) {
      for (let i = 0; i < straightItems.length; i++) {
        const a = straightItems[i];
        const [a0, a1] = a.points;
        const ux = (a1[0] - a0[0]) / a.lengthMm;
        const uy = (a1[1] - a0[1]) / a.lengthMm;
        for (let j = i + 1; j < straightItems.length; j++) {
          const b = straightItems[j];
          if (a.visibility !== b.visibility) continue;
          const [b0, b1] = b.points;
          const bx = (b1[0] - b0[0]) / b.lengthMm;
          const by = (b1[1] - b0[1]) / b.lengthMm;
          if (Math.abs(ux * bx + uy * by) < 0.998) continue;
          const pA = Math.abs((b0[0] - a0[0]) * (-uy) + (b0[1] - a0[1]) * ux);
          const pB = Math.abs((b1[0] - a0[0]) * (-uy) + (b1[1] - a0[1]) * ux);
          if (pA <= collinearTol && pB <= collinearTol) {
            const proj0 = (b0[0] - a0[0]) * ux + (b0[1] - a0[1]) * uy;
            const proj1 = (b1[0] - a0[0]) * ux + (b1[1] - a0[1]) * uy;
            const ov = Math.min(a.lengthMm, Math.max(proj0, proj1)) - Math.max(0, Math.min(proj0, proj1));
            if (ov > Math.min(a.lengthMm, b.lengthMm) * 0.7) {
              unresolvedOverlapsCount++;
              conflicts.push({
                id: `conflict_ov_${a.id}_${b.id}`,
                kind: 'OVERLAP_DUPLICATE',
                intervalIds: [a.id, b.id],
                resolution: 'MERGE',
                detail: 'Intervalli collineari sovrapposti rilevati dal Visibility Graph',
              });
            }
          }
        }
      }
    }

    const nodes = Array.from(nodesMap.values());
    const clusters = Array.from(clustersMap.values());
    const graph = new VisibilityGraph({
      nodes,
      intervals,
      clusters,
      conflicts,
      splitCount,
      trimmedHiddenCount,
      suppressedImpossibleArcs,
      unresolvedOverlapsCount,
    });

    return {
      curves: processedCurves,
      nodes,
      intervals,
      clusters,
      report: graph.toReport(),
      graph,
    };
  }
}

export function buildAndResolveVisibilityGraph(
  curves: CurveData[],
  options: VisibilityResolverOptions = {}
): VisibilityGraphOutput {
  const { graph: _graph, ...rest } = new VisibilityResolver(options).resolve(curves);
  return rest;
}
