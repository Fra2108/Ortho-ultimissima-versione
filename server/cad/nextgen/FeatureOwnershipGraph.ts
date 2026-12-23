import type {
  AxialGroupRecord,
  CurveData,
  DraftEntityData,
  FeatureRecord,
  PatternRecord,
  ProjectedPiece,
  Vec2,
  Vec3,
  ViewFrame,
  WireView,
} from '../types.ts';
import type { BrepAnalysisResult } from '../brepAnalysis.ts';
import type { RawMesh } from '../stepLoader.ts';
import type { SourceEdgeDescriptor } from '../backend/projectionBackend.ts';
import { add3, dot3, mul3, sub3 } from '../frames.ts';
import { classifyBrepCurve, inferCarrierKind } from './semanticClassifier.ts';
import type {
  CurveCarrierKind,
  FeatureOwnershipGraphSummary,
  SemanticCurveClass,
} from './types.ts';

export interface FeatureGraphNode {
  feature: FeatureRecord;
  faceIds: Set<number>;
  edgeIds: Set<number>;
  curveIds: Set<string>;
  draftEntityIds: Set<string>;
}

export interface CurveGraphNode {
  curveId: string;
  view: string;
  edgeId?: number;
  faceIds: number[];
  featureIds: string[];
  featureKinds: string[];
  semanticClass: SemanticCurveClass;
  carrier: CurveCarrierKind;
  visibility: 'VISIBLE' | 'HIDDEN';
  lengthMm: number;
  ownershipConfidence: number;
  certified: boolean;
  draftEntityIds: Set<string>;
}

export interface DraftGraphNode {
  draftId: string;
  view: string;
  kind: DraftEntityData['kind'];
  featureIds: string[];
  curveIds: string[];
  axialGroupId?: string;
}

export interface StepTraceabilityRecord {
  entityId: string;
  entityType: 'CURVE' | 'DRAFTING';
  view: string;
  sourceEdgeId?: string;
  sourceFaceIds: string[];
  featureIds: string[];
  featureKinds: string[];
  semanticClass: SemanticCurveClass;
  carrierKind: CurveCarrierKind;
  provenanceComplete: boolean;
}

function proj2D(p: Vec3, vf: ViewFrame): Vec2 {
  const d = sub3(p, vf.origin);
  return [dot3(d, vf.right), dot3(d, vf.up)];
}

function pointToSegDist2D(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  if (l2 <= 1e-12) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function parseNumericId(raw?: string): number | undefined {
  if (!raw) return undefined;
  const idx = raw.lastIndexOf(':');
  const tail = idx >= 0 ? raw.slice(idx + 1) : raw;
  const n = Number(tail);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Bidirectional B-Rep Feature Ownership Graph:
 * Feature -> Faces -> Edges -> Curves -> Drawing Entities
 * and inverse lookup back to STEP face/edge/feature entities.
 */
export class FeatureOwnershipGraph {
  readonly modelId: string;
  private readonly features = new Map<string, FeatureGraphNode>();
  private readonly faceToFeatureIds = new Map<number, Set<string>>();
  private readonly faceToEdgeIds = new Map<number, Set<number>>();
  private readonly edgeToFaceIds = new Map<number, Set<number>>();
  private readonly edgeToFeatureIds = new Map<number, Set<string>>();
  private readonly edgeToCurveIds = new Map<number, Set<string>>();
  private readonly curves = new Map<string, CurveGraphNode>();
  private readonly drafting = new Map<string, DraftGraphNode>();
  private readonly patterns: PatternRecord[] = [];
  private readonly edgeDescriptors: SourceEdgeDescriptor[] = [];

  constructor(modelId = 'model:default') {
    this.modelId = modelId;
  }

  registerFeatures(features: FeatureRecord[]): void {
    for (const feat of features) {
      let node = this.features.get(feat.id);
      if (!node) {
        node = {
          feature: feat,
          faceIds: new Set(feat.faceIds),
          edgeIds: new Set<number>(),
          curveIds: new Set<string>(),
          draftEntityIds: new Set<string>(),
        };
        this.features.set(feat.id, node);
      } else {
        for (const fid of feat.faceIds) node.faceIds.add(fid);
      }
      for (const fid of feat.faceIds) {
        let fset = this.faceToFeatureIds.get(fid);
        if (!fset) {
          fset = new Set<string>();
          this.faceToFeatureIds.set(fid, fset);
        }
        fset.add(feat.id);
      }
    }
  }

  registerEdgeIndex(edges: SourceEdgeDescriptor[]): void {
    for (const e of edges) {
      this.edgeDescriptors.push(e);
      let eFaces = this.edgeToFaceIds.get(e.edgeId);
      if (!eFaces) {
        eFaces = new Set<number>();
        this.edgeToFaceIds.set(e.edgeId, eFaces);
      }
      let eFeats = this.edgeToFeatureIds.get(e.edgeId);
      if (!eFeats) {
        eFeats = new Set<string>();
        this.edgeToFeatureIds.set(e.edgeId, eFeats);
      }
      for (const fid of e.faceIds) {
        eFaces.add(fid);
        let fEdges = this.faceToEdgeIds.get(fid);
        if (!fEdges) {
          fEdges = new Set<number>();
          this.faceToEdgeIds.set(fid, fEdges);
        }
        fEdges.add(e.edgeId);
        const ownerFeats = this.faceToFeatureIds.get(fid);
        if (ownerFeats) {
          for (const featId of ownerFeats) {
            eFeats.add(featId);
            this.features.get(featId)?.edgeIds.add(e.edgeId);
          }
        }
      }
    }
  }

  registerPatterns(patterns: PatternRecord[]): void {
    for (const pat of patterns) {
      if (!this.patterns.some((p) => p.id === pat.id)) {
        this.patterns.push(pat);
      }
    }
  }

  getFeatureIdsForFaces(faceIds: number[]): string[] {
    const out = new Set<string>();
    for (const fid of faceIds) {
      const fset = this.faceToFeatureIds.get(fid);
      if (fset) {
        for (const id of fset) out.add(id);
      }
    }
    return Array.from(out);
  }

  getFeatureIdsForEdge(edgeId: number): string[] {
    return Array.from(this.edgeToFeatureIds.get(edgeId) ?? []);
  }

  /**
   * Direct B-Rep feature attribution on HLR ProjectedPiece items BEFORE downstream classification/filtering.
   * Links edges via faceIds -> featureIds and matches apparent silhouettes onto 3D cylindrical/conical/fillet features.
   */
  enrichPiecesWithBrepFeatures(
    pieces: ProjectedPiece[],
    brep: BrepAnalysisResult,
    rawMesh: RawMesh | undefined,
    vf: ViewFrame
  ): ProjectedPiece[] {
    this.registerFeatures(brep.features);

    const featureCylData = brep.features
      .filter((f) => (f.kind === 'cylinder' || f.kind === 'cone' || f.kind === 'fillet') && f.axisPoint && f.axisDir && (f.radius ?? 0) > 0.1)
      .map((f) => {
        const pt = f.axisPoint!;
        const dir = f.axisDir!;
        const r = f.radius!;
        const cosAx = Math.abs(dot3(dir, vf.view_direction));
        const p2 = proj2D(pt, vf);
        const s0 = f.sMin ?? -25;
        const s1 = f.sMax ?? 25;
        const endA = proj2D(add3(pt, mul3(dir, s0)), vf);
        const endB = proj2D(add3(pt, mul3(dir, s1)), vf);
        return { feature: f, cosAx, p2, r, endA, endB };
      });

    const planarBoxes = brep.planarFaces.map((pf) => {
      let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
      for (const v of pf.vertices) {
        const p2 = proj2D(v, vf);
        if (p2[0] < minU) minU = p2[0];
        if (p2[0] > maxU) maxU = p2[0];
        if (p2[1] < minV) minV = p2[1];
        if (p2[1] > maxV) maxV = p2[1];
      }
      const c2 = proj2D(pf.centroid, vf);
      return { pf, minU, maxU, minV, maxV, c2 };
    });

    return pieces.map((piece) => {
      const existingFeats = new Set<string>(piece.source.featureIds ?? []);
      const numericFaces = (piece.source.faceIds ?? [])
        .map((f) => parseNumericId(f))
        .filter((n): n is number => n !== undefined);
      const edgeNum = parseNumericId(piece.source.edgeId);

      // 1) Direct face -> feature lookup
      for (const fid of numericFaces) {
        const fset = this.faceToFeatureIds.get(fid);
        if (fset) {
          for (const id of fset) existingFeats.add(id);
        }
      }

      // 2) Edge -> feature lookup
      if (edgeNum !== undefined) {
        const eFeats = this.edgeToFeatureIds.get(edgeNum);
        if (eFeats) {
          for (const id of eFeats) existingFeats.add(id);
        }
        const eFaces = this.edgeToFaceIds.get(edgeNum);
        if (eFaces && numericFaces.length === 0) {
          for (const fid of eFaces) {
            numericFaces.push(fid);
            const fset = this.faceToFeatureIds.get(fid);
            if (fset) {
              for (const id of fset) existingFeats.add(id);
            }
          }
        }
      }

      // Helper to extract linear span [a, b] when curve is LINE or nearly-collinear POLYLINE / BSPLINE (e.g. edge-on circle chord)
      const extractLinearSpan = (): [Vec2, Vec2] | null => {
        if (!g) return null;
        if (g.kind === 'LINE') return [g.a, g.b];
        const pts = g.kind === 'POLYLINE' ? g.points : g.kind === 'BSPLINE' ? g.control : null;
        if (!pts || pts.length < 2) return null;
        const pStart = pts[0];
        const pEnd = pts[pts.length - 1];
        const chordLen = Math.hypot(pEnd[0] - pStart[0], pEnd[1] - pStart[1]);
        if (chordLen < 0.2) return null;
        for (let k = 1; k + 1 < pts.length; k++) {
          if (pointToSegDist2D(pts[k], pStart, pEnd) > 0.25) return null;
        }
        return [pStart, pEnd];
      };

      // 3) For unmatched edges or apparent HLR silhouettes/edge-on chords, recover generating B-Rep feature & edge
      const g = piece.geometry[0];
      let resolvedEdgeId = piece.source.edgeId;
      const linearSpan = extractLinearSpan();

      const extractCurvedEndpoints = (): { sa: Vec2; sb: Vec2; mid: Vec2 } | null => {
        if (!g) return null;
        if (g.kind === 'LINE') {
          return { sa: g.a, sb: g.b, mid: [(g.a[0] + g.b[0]) * 0.5, (g.a[1] + g.b[1]) * 0.5] };
        }
        const pts = g.kind === 'POLYLINE' ? g.points : g.kind === 'BSPLINE' ? g.control : null;
        if (pts && pts.length >= 2) {
          return { sa: pts[0], sb: pts[pts.length - 1], mid: pts[Math.floor(pts.length / 2)] };
        }
        if (g.kind === 'ARC') {
          const a0 = g.start;
          const a1 = g.start + g.sweep;
          const am = g.start + g.sweep * 0.5;
          const sa: Vec2 = [g.center[0] + g.radius * Math.cos(a0), g.center[1] + g.radius * Math.sin(a0)];
          const sb: Vec2 = [g.center[0] + g.radius * Math.cos(a1), g.center[1] + g.radius * Math.sin(a1)];
          const mid: Vec2 = [g.center[0] + g.radius * Math.cos(am), g.center[1] + g.radius * Math.sin(am)];
          return { sa, sb, mid };
        }
        if (g.kind === 'ELLIPTIC_ARC') {
          const evalEl = (t: number): Vec2 => [
            g.center[0] + g.a[0] * Math.cos(t) + g.b[0] * Math.sin(t),
            g.center[1] + g.a[1] * Math.cos(t) + g.b[1] * Math.sin(t),
          ];
          const a0 = g.start;
          const a1 = g.start + g.sweep;
          return { sa: evalEl(a0), sb: evalEl(a1), mid: evalEl((a0 + a1) * 0.5) };
        }
        return null;
      };

      const curvedSpan = extractCurvedEndpoints();

      if ((existingFeats.size === 0 || numericFaces.length === 0) && g) {
        if ((g.kind === 'CIRCLE' || g.kind === 'ARC') && featureCylData.length > 0) {
          for (const fc of featureCylData) {
            if (fc.cosAx < 0.85) continue;
            const dCenter = Math.hypot(g.center[0] - fc.p2[0], g.center[1] - fc.p2[1]);
            const dRad = Math.abs(g.radius - fc.r);
            if (dCenter <= Math.max(0.45, fc.r * 0.08) && dRad <= Math.max(0.45, fc.r * 0.08)) {
              existingFeats.add(fc.feature.id);
              for (const fid of fc.feature.faceIds) {
                if (!numericFaces.includes(fid)) numericFaces.push(fid);
              }
            }
          }
        } else if (g.kind === 'ELLIPTIC_ARC') {
          const majorR = Math.max(Math.hypot(g.a[0], g.a[1]), Math.hypot(g.b[0], g.b[1]));
          for (const fc of featureCylData) {
            if (fc.cosAx < 0.12) continue;
            const dCenter = Math.hypot(g.center[0] - fc.p2[0], g.center[1] - fc.p2[1]);
            const dRad = Math.abs(majorR - fc.r);
            if (dCenter <= Math.max(0.9, majorR * 0.14) && dRad <= Math.max(0.9, fc.r * 0.14)) {
              existingFeats.add(fc.feature.id);
              for (const fid of fc.feature.faceIds) {
                if (!numericFaces.includes(fid)) numericFaces.push(fid);
              }
            }
          }
          // Also match projected ellipse center against B-Rep circular/elliptical edges
          if ((existingFeats.size === 0 || numericFaces.length === 0) && this.edgeDescriptors.length > 0 && this.edgeDescriptors.length <= 2000) {
            let bestDist = Infinity;
            let bestEd: SourceEdgeDescriptor | null = null;
            for (const ed of this.edgeDescriptors) {
              if (ed.curveType !== 'CIRCLE' && ed.curveType !== 'ELLIPSE' && ed.curveType !== 'BSPLINE') continue;
              const qm = proj2D(ed.pMid, vf);
              const q0 = proj2D(ed.p0, vf);
              const c2: Vec2 = ed.curveType === 'CIRCLE'
                ? [(q0[0] + qm[0]) * 0.5, (q0[1] + qm[1]) * 0.5]
                : qm;
              const distCenter = Math.hypot(g.center[0] - c2[0], g.center[1] - c2[1]);
              if (distCenter < bestDist && distCenter <= Math.max(2.0, majorR * 0.45)) {
                bestDist = distCenter;
                bestEd = ed;
              }
            }
            if (bestEd) {
              resolvedEdgeId = resolvedEdgeId ?? `edge:${bestEd.edgeId}`;
              for (const fid of bestEd.faceIds) {
                if (!numericFaces.includes(fid)) numericFaces.push(fid);
              }
              const eFeats = this.edgeToFeatureIds.get(bestEd.edgeId);
              if (eFeats) {
                for (const id of eFeats) existingFeats.add(id);
              }
            }
          }
        } else if (linearSpan) {
          const [sa, sb] = linearSpan;
          const mid: Vec2 = [(sa[0] + sb[0]) * 0.5, (sa[1] + sb[1]) * 0.5];
          const len = Math.hypot(sb[0] - sa[0], sb[1] - sa[1]);
          if (len > 0.2) {
            const ux = (sb[0] - sa[0]) / len;
            const uy = (sb[1] - sa[1]) / len;

            for (const fc of featureCylData) {
              if (fc.cosAx >= 0.92) continue;
              const axDx = fc.endB[0] - fc.endA[0];
              const axDy = fc.endB[1] - fc.endA[1];
              const axLen = Math.hypot(axDx, axDy);
              if (axLen < 0.2) continue;
              const axUx = axDx / axLen;
              const axUy = axDy / axLen;
              const cosPar = Math.abs(ux * axUx + uy * axUy);

              // (a) Longitudinal silhouette generatrix parallel to projected cylinder axis
              if (cosPar >= 0.96) {
                const perpDist = pointToSegDist2D(mid, fc.endA, fc.endB);
                if (Math.abs(perpDist - fc.r) <= Math.max(0.55, fc.r * 0.12)) {
                  existingFeats.add(fc.feature.id);
                  for (const fid of fc.feature.faceIds) {
                    if (!numericFaces.includes(fid)) numericFaces.push(fid);
                  }
                }
              }

              // (a2) Tapered cone / chamfer silhouette flank line
              if (fc.feature.kind === 'cone' && cosPar >= 0.2 && cosPar <= 0.995) {
                const perpMid = pointToSegDist2D(mid, fc.endA, fc.endB);
                const perpA = pointToSegDist2D(sa, fc.endA, fc.endB);
                const perpB = pointToSegDist2D(sb, fc.endA, fc.endB);
                if (
                  perpMid <= fc.r * 1.15 + 0.5 &&
                  perpA <= fc.r * 1.15 + 0.5 &&
                  perpB <= fc.r * 1.15 + 0.5
                ) {
                  existingFeats.add(fc.feature.id);
                  for (const fid of fc.feature.faceIds) {
                    if (!numericFaces.includes(fid)) numericFaces.push(fid);
                  }
                }
              }

              // (b) Side-view edge-on circular cap chord perpendicular to projected cylinder axis
              if (cosPar <= 0.25 && len <= fc.r * 2.15) {
                const dEndA = Math.hypot(mid[0] - fc.endA[0], mid[1] - fc.endA[1]);
                const dEndB = Math.hypot(mid[0] - fc.endB[0], mid[1] - fc.endB[1]);
                const sProjA = Math.abs((mid[0] - fc.endA[0]) * axUx + (mid[1] - fc.endA[1]) * axUy);
                const sProjB = Math.abs((mid[0] - fc.endB[0]) * axUx + (mid[1] - fc.endB[1]) * axUy);
                const atCapA = sProjA <= 0.55 && dEndA <= fc.r * 1.15;
                const atCapB = sProjB <= 0.55 && dEndB <= fc.r * 1.15;
                if (atCapA || atCapB) {
                  existingFeats.add(fc.feature.id);
                  for (const fid of fc.feature.faceIds) {
                    if (!numericFaces.includes(fid)) numericFaces.push(fid);
                  }
                }
              }
            }

            // (c) Direct 3D SourceEdgeDescriptor span matching for split HLR segments lacking edgeId
            if (resolvedEdgeId === undefined && this.edgeDescriptors.length > 0 && this.edgeDescriptors.length <= 1500) {
              let bestCircleEdge: { ed: SourceEdgeDescriptor; score: number } | null = null;
              for (const ed of this.edgeDescriptors) {
                if (ed.curveType === 'LINE') {
                  const q0 = proj2D(ed.p0, vf);
                  const q1 = proj2D(ed.p1, vf);
                  if (Math.hypot(q1[0] - q0[0], q1[1] - q0[1]) < 0.2) continue;
                  if (pointToSegDist2D(sa, q0, q1) <= 0.2 && pointToSegDist2D(sb, q0, q1) <= 0.2) {
                    resolvedEdgeId = `edge:${ed.edgeId}`;
                    for (const fid of ed.faceIds) {
                      if (!numericFaces.includes(fid)) numericFaces.push(fid);
                    }
                    const eFeats = this.edgeToFeatureIds.get(ed.edgeId);
                    if (eFeats) {
                      for (const id of eFeats) existingFeats.add(id);
                    }
                    break;
                  }
                } else if (ed.curveType === 'CIRCLE') {
                  const c3: Vec3 = [
                    (ed.p0[0] + ed.pMid[0]) * 0.5,
                    (ed.p0[1] + ed.pMid[1]) * 0.5,
                    (ed.p0[2] + ed.pMid[2]) * 0.5,
                  ];
                  const r3 = Math.hypot(
                    ed.pMid[0] - ed.p0[0],
                    ed.pMid[1] - ed.p0[1],
                    ed.pMid[2] - ed.p0[2]
                  ) * 0.5;
                  if (r3 < 0.2) continue;
                  const c2 = proj2D(c3, vf);
                  if (pointToSegDist2D(c2, sa, sb) > 0.25) continue;
                  const dA = Math.hypot(sa[0] - c2[0], sa[1] - c2[1]);
                  const dB = Math.hypot(sb[0] - c2[0], sb[1] - c2[1]);
                  const maxEndR = Math.max(dA, dB);
                  if (maxEndR > r3 + 0.3) continue;
                  // Prefer tightest radius fit + face match
                  const faceBonus = ed.faceIds.some((fid) => numericFaces.includes(fid)) ? 0 : 1;
                  const score = faceBonus * 100 + Math.abs(r3 - maxEndR) + pointToSegDist2D(c2, sa, sb);
                  if (!bestCircleEdge || score < bestCircleEdge.score) {
                    bestCircleEdge = { ed, score };
                  }
                }
              }
              if (resolvedEdgeId === undefined && bestCircleEdge) {
                const ed = bestCircleEdge.ed;
                resolvedEdgeId = `edge:${ed.edgeId}`;
                for (const fid of ed.faceIds) {
                  if (!numericFaces.includes(fid)) numericFaces.push(fid);
                }
                const eFeats = this.edgeToFeatureIds.get(ed.edgeId);
                if (eFeats) {
                  for (const id of eFeats) existingFeats.add(id);
                }
              }
            }
          }
        }

        // General edge/silhouette spatial fallback for curved BSPLINE/POLYLINE/ELLIPTIC_ARC pieces lacking ownership
        if ((existingFeats.size === 0 || numericFaces.length === 0) && curvedSpan && this.edgeDescriptors.length > 0 && this.edgeDescriptors.length <= 2000) {
          let bestEd: SourceEdgeDescriptor | null = null;
          let bestErr = Infinity;
          for (const ed of this.edgeDescriptors) {
            const q0 = proj2D(ed.p0, vf);
            const q1 = proj2D(ed.p1, vf);
            const qm = proj2D(ed.pMid, vf);
            const dMid = Math.min(
              Math.hypot(curvedSpan.mid[0] - qm[0], curvedSpan.mid[1] - qm[1]),
              pointToSegDist2D(curvedSpan.mid, q0, q1)
            );
            const dEndFwd = Math.hypot(curvedSpan.sa[0] - q0[0], curvedSpan.sa[1] - q0[1]) + Math.hypot(curvedSpan.sb[0] - q1[0], curvedSpan.sb[1] - q1[1]);
            const dEndRev = Math.hypot(curvedSpan.sa[0] - q1[0], curvedSpan.sa[1] - q1[1]) + Math.hypot(curvedSpan.sb[0] - q0[0], curvedSpan.sb[1] - q0[1]);
            const err = Math.min(dEndFwd, dEndRev) * 0.5 + dMid;
            if (err < bestErr && (dMid <= 0.65 || Math.min(dEndFwd, dEndRev) <= 1.2)) {
              bestErr = err;
              bestEd = ed;
            }
          }
          if (bestEd) {
            resolvedEdgeId = resolvedEdgeId ?? `edge:${bestEd.edgeId}`;
            for (const fid of bestEd.faceIds) {
              if (!numericFaces.includes(fid)) numericFaces.push(fid);
            }
            const eFeats = this.edgeToFeatureIds.get(bestEd.edgeId);
            if (eFeats) {
              for (const id of eFeats) existingFeats.add(id);
            }
          }
        }
      }

      // Also match rawMesh cylinders if brep features lacked axis attributes (fallback safeguard)
      if (existingFeats.size === 0 && rawMesh && g && (g.kind === 'CIRCLE' || g.kind === 'ARC' || g.kind === 'ELLIPTIC_ARC')) {
        const gRad =
          g.kind === 'ELLIPTIC_ARC'
            ? Math.max(Math.hypot(g.a[0], g.a[1]), Math.hypot(g.b[0], g.b[1]))
            : g.radius;
        for (let ci = 0; ci < rawMesh.cylinders.length; ci++) {
          const cyl = rawMesh.cylinders[ci];
          if (g.kind !== 'ELLIPTIC_ARC' && Math.abs(dot3(cyl.axisDir, vf.view_direction)) < 0.9) continue;
          const p2 = proj2D(cyl.axisPoint, vf);
          if (
            Math.hypot(g.center[0] - p2[0], g.center[1] - p2[1]) <= Math.max(0.6, cyl.radius * 0.12) &&
            Math.abs(gRad - cyl.radius) <= Math.max(0.6, cyl.radius * 0.12)
          ) {
            existingFeats.add(cyl.id ?? `cyl:${ci}`);
          }
        }
      }

      // 4) Planar face fallback for unowned linear/curved boundaries so every B-Rep piece owns a FeatureRecord
      if ((existingFeats.size === 0 || numericFaces.length === 0) && planarBoxes.length > 0 && curvedSpan) {
        const mid = curvedSpan.mid;
        for (const pb of planarBoxes) {
          if (
            mid[0] >= pb.minU - 0.5 &&
            mid[0] <= pb.maxU + 0.5 &&
            mid[1] >= pb.minV - 0.5 &&
            mid[1] <= pb.maxV + 0.5
          ) {
            if (!numericFaces.includes(pb.pf.faceId)) numericFaces.push(pb.pf.faceId);
            const fset = this.faceToFeatureIds.get(pb.pf.faceId);
            if (fset) {
              for (const id of fset) existingFeats.add(id);
            }
            if (existingFeats.size > 0) break;
          }
        }
      }

      // If feature exists without edgeId yet, link via faceToEdgeIds when unambiguous
      if (resolvedEdgeId === undefined && numericFaces.length > 0) {
        for (const fid of numericFaces) {
          const fEdges = this.faceToEdgeIds.get(fid);
          if (fEdges && fEdges.size === 1) {
            resolvedEdgeId = `edge:${Array.from(fEdges)[0]}`;
            break;
          }
        }
      }

      const featureIds = Array.from(existingFeats);
      const faceIdsStr = numericFaces.map((n) => `face:${n}`);
      if (
        featureIds.length === piece.source.featureIds.length &&
        faceIdsStr.length === piece.source.faceIds.length &&
        resolvedEdgeId === piece.source.edgeId
      ) {
        return piece;
      }

      return {
        ...piece,
        source: {
          ...piece.source,
          ...(resolvedEdgeId !== undefined ? { edgeId: resolvedEdgeId } : {}),
          faceIds: faceIdsStr.length > 0 ? faceIdsStr : piece.source.faceIds,
          featureIds,
        },
      };
    });
  }

  /**
   * Registers a projected view's curves & drafting entities into the persistent bidirectional graph,
   * propagating ownership both into curves and into the graph indices.
   */
  linkView(
    view: WireView,
    features: FeatureRecord[] = view.features ?? [],
    axialGroups: AxialGroupRecord[] = view.axial_groups ?? [],
    patterns: PatternRecord[] = view.patterns ?? []
  ): void {
    this.registerFeatures(features);
    this.registerPatterns(patterns);

    const cylAxialCenters: Array<{ featId: string; center: Vec2; r: number }> = [];
    for (const f of features) {
      if ((f.kind === 'cylinder' || f.kind === 'cone') && f.axisPoint && f.axisDir && f.radius) {
        if (Math.abs(dot3(f.axisDir, view.frame.view_direction)) >= 0.9) {
          cylAxialCenters.push({
            featId: f.id,
            center: proj2D(f.axisPoint, view.frame),
            r: f.radius,
          });
        }
      }
    }

    for (let i = 0; i < view.curves.length; i++) {
      const c = view.curves[i];
      const curveId = c.provenance?.curveId ?? `${view.name}_c_${i}`;
      let edgeId = c.provenance?.sourceEdgeId;
      const faceIds = [...(c.provenance?.sourceFaceIds ?? [])];
      const featSet = new Set<string>(
        c.provenance?.featureIds ?? (c.provenance?.featureId ? [c.provenance.featureId] : [])
      );

      for (const fid of faceIds) {
        const fFeats = this.faceToFeatureIds.get(fid);
        if (fFeats) {
          for (const id of fFeats) featSet.add(id);
        }
      }
      if (edgeId !== undefined) {
        const eFeats = this.edgeToFeatureIds.get(edgeId);
        if (eFeats) {
          for (const id of eFeats) featSet.add(id);
        }
        const eFaces = this.edgeToFaceIds.get(edgeId);
        if (eFaces && faceIds.length === 0) {
          for (const fid of eFaces) {
            if (!faceIds.includes(fid)) faceIds.push(fid);
            const fFeats = this.faceToFeatureIds.get(fid);
            if (fFeats) {
              for (const id of fFeats) featSet.add(id);
            }
          }
        }
      }
      if (featSet.size === 0 && (c.primitive?.type === 'circle' || c.primitive?.type === 'arc')) {
        const pr = c.primitive;
        for (const ac of cylAxialCenters) {
          if (
            Math.hypot(pr.center[0] - ac.center[0], pr.center[1] - ac.center[1]) <= Math.max(0.5, ac.r * 0.1) &&
            Math.abs(pr.radius - ac.r) <= Math.max(0.5, ac.r * 0.1)
          ) {
            featSet.add(ac.featId);
          }
        }
      }

      // Recover B-Rep edge/face/feature for ellipses (projected circles on inclined planes) and split segments
      if ((featSet.size === 0 || faceIds.length === 0) && this.edgeDescriptors.length > 0 && this.edgeDescriptors.length <= 2000) {
        if (c.primitive?.type === 'ellipse') {
          const el = c.primitive;
          const majorR = Math.max(el.rx, el.ry);
          let bestEd: SourceEdgeDescriptor | null = null;
          let bestScore = Infinity;
          for (const ed of this.edgeDescriptors) {
            if (ed.curveType !== 'CIRCLE' && ed.curveType !== 'ELLIPSE' && ed.curveType !== 'BSPLINE') continue;
            const q0 = proj2D(ed.p0, view.frame);
            const q1 = proj2D(ed.p1, view.frame);
            const qm = proj2D(ed.pMid, view.frame);
            // Compute 3D/2D center: midpoint of p0-p1 for semicircle/arc or midpoint of p0-pMid for full circle
            let c2: Vec2;
            const d01 = Math.hypot(ed.p1[0] - ed.p0[0], ed.p1[1] - ed.p0[1], ed.p1[2] - ed.p0[2]);
            if (d01 < 1e-3) {
              c2 = [(q0[0] + qm[0]) * 0.5, (q0[1] + qm[1]) * 0.5];
            } else {
              // 3-point circumcenter in 3D when non-collinear, fallback to chord midpoint
              const ax = ed.p0[0] - ed.pMid[0], ay = ed.p0[1] - ed.pMid[1], az = ed.p0[2] - ed.pMid[2];
              const bx = ed.p1[0] - ed.pMid[0], by = ed.p1[1] - ed.pMid[1], bz = ed.p1[2] - ed.pMid[2];
              const cx = ay * bz - az * by;
              const cy = az * bx - ax * bz;
              const cz = ax * by - ay * bx;
              const denom = 2 * (cx * cx + cy * cy + cz * cz);
              if (denom > 1e-6) {
                const a2 = ax * ax + ay * ay + az * az;
                const b2 = bx * bx + by * by + bz * bz;
                const abx = a2 * bx - b2 * ax;
                const aby = a2 * by - b2 * ay;
                const abz = a2 * bz - b2 * az;
                const ox = (aby * cz - abz * cy) / denom;
                const oy = (abz * cx - abx * cz) / denom;
                const oz = (abx * cy - aby * cx) / denom;
                c2 = proj2D([ed.pMid[0] + ox, ed.pMid[1] + oy, ed.pMid[2] + oz], view.frame);
              } else {
                c2 = [(q0[0] + q1[0]) * 0.5, (q0[1] + q1[1]) * 0.5];
              }
            }
            const distC = Math.hypot(el.center[0] - c2[0], el.center[1] - c2[1]);
            if (distC < bestScore && distC <= Math.max(1.2, majorR * 0.2)) {
              bestScore = distC;
              bestEd = ed;
            }
          }
          if (bestEd) {
            edgeId = edgeId ?? bestEd.edgeId;
            for (const fid of bestEd.faceIds) {
              if (!faceIds.includes(fid)) faceIds.push(fid);
              const fFeats = this.faceToFeatureIds.get(fid);
              if (fFeats) {
                for (const id of fFeats) featSet.add(id);
              }
            }
            const eFeats = this.edgeToFeatureIds.get(bestEd.edgeId);
            if (eFeats) {
              for (const id of eFeats) featSet.add(id);
            }
          }
        } else if (c.points.length >= 2) {
          const sa = c.points[0];
          const sb = c.points[c.points.length - 1];
          const mid = c.points[Math.floor(c.points.length / 2)];
          let bestEd: SourceEdgeDescriptor | null = null;
          let bestErr = Infinity;
          for (const ed of this.edgeDescriptors) {
            const q0 = proj2D(ed.p0, view.frame);
            const q1 = proj2D(ed.p1, view.frame);
            const qm = proj2D(ed.pMid, view.frame);
            const dMid = Math.min(
              Math.hypot(mid[0] - qm[0], mid[1] - qm[1]),
              pointToSegDist2D(mid, q0, q1)
            );
            const dEnds = Math.min(
              Math.hypot(sa[0] - q0[0], sa[1] - q0[1]) + Math.hypot(sb[0] - q1[0], sb[1] - q1[1]),
              Math.hypot(sa[0] - q1[0], sa[1] - q1[1]) + Math.hypot(sb[0] - q0[0], sb[1] - q0[1]),
              Math.hypot(sa[0] - q0[0], sa[1] - q0[1]) + Math.hypot(sb[0] - qm[0], sb[1] - qm[1]),
              Math.hypot(sa[0] - qm[0], sa[1] - qm[1]) + Math.hypot(sb[0] - q1[0], sb[1] - q1[1])
            );
            const err = dMid + dEnds * 0.5;
            if (err < bestErr && (dMid <= 0.6 || dEnds <= 1.2)) {
              bestErr = err;
              bestEd = ed;
            }
          }
          if (bestEd) {
            edgeId = edgeId ?? bestEd.edgeId;
            for (const fid of bestEd.faceIds) {
              if (!faceIds.includes(fid)) faceIds.push(fid);
              const fFeats = this.faceToFeatureIds.get(fid);
              if (fFeats) {
                for (const id of fFeats) featSet.add(id);
              }
            }
            const eFeats = this.edgeToFeatureIds.get(bestEd.edgeId);
            if (eFeats) {
              for (const id of eFeats) featSet.add(id);
            }
          }
        }
      }

      // If curve still lacks faces despite having a feature, inherit from the feature node
      if (faceIds.length === 0 && featSet.size > 0) {
        for (const fid of featSet) {
          const fn = this.features.get(fid);
          if (fn) {
            for (const f of fn.faceIds) {
              if (!faceIds.includes(f)) faceIds.push(f);
            }
          }
        }
      }

      const featureIds = Array.from(featSet);
      const featureKinds = Array.from(
        new Set(
          featureIds
            .map((id) => this.features.get(id)?.feature.kind)
            .filter((k): k is FeatureRecord['kind'] => Boolean(k))
        )
      );
      const hasEdge = edgeId !== undefined;
      const hasFace = faceIds.length > 0;
      const hasFeat = featureIds.length > 0;
      const requireFeat = this.features.size > 0;
      const certified = requireFeat
        ? hasFeat && (hasFace || hasEdge)
        : hasFeat || hasFace || hasEdge;
      const ownershipConfidence =
        hasFeat && hasFace && hasEdge
          ? 1.0
          : hasFeat && (hasFace || hasEdge)
            ? 0.92
            : hasFace && hasEdge
              ? 0.85
              : hasEdge || hasFace || hasFeat
                ? 0.65
                : 0;

      if (c.provenance) {
        if (edgeId !== undefined && c.provenance.sourceEdgeId === undefined) {
          c.provenance.sourceEdgeId = edgeId;
        }
        if (featureIds.length > 0 && (!c.provenance.featureId || !c.provenance.featureIds?.length)) {
          c.provenance.featureId = featureIds[0];
          c.provenance.featureIds = featureIds;
        }
        if (faceIds.length > 0 && c.provenance.sourceFaceIds.length === 0) {
          c.provenance.sourceFaceIds = faceIds;
        }
        if (featureKinds.length > 0) c.provenance.featureKind = featureKinds[0];
        c.provenance.ownershipConfidence = ownershipConfidence;
        c.provenance.certifiedOwnership = certified;
      }

      const cls = classifyBrepCurve({ curve: c, features });
      const semanticClass = c.provenance?.nextGenSemantic ?? cls.semanticClass;
      const carrier = c.provenance?.carrierKind ?? inferCarrierKind(c);
      let lengthMm = c.provenance?.arcLengthMm ?? 0;
      if (lengthMm <= 0 && c.points.length >= 2) {
        for (let k = 1; k < c.points.length; k++) {
          lengthMm += Math.hypot(c.points[k][0] - c.points[k - 1][0], c.points[k][1] - c.points[k - 1][1]);
        }
      }

      const cNode: CurveGraphNode = {
        curveId,
        view: view.name,
        edgeId,
        faceIds,
        featureIds,
        featureKinds,
        semanticClass,
        carrier,
        visibility: c.visibility,
        lengthMm,
        ownershipConfidence,
        certified,
        draftEntityIds: new Set<string>(),
      };
      this.curves.set(curveId, cNode);

      if (edgeId !== undefined) {
        let eCurves = this.edgeToCurveIds.get(edgeId);
        if (!eCurves) {
          eCurves = new Set<string>();
          this.edgeToCurveIds.set(edgeId, eCurves);
        }
        eCurves.add(curveId);
      }

      for (const fid of featureIds) {
        const fNode = this.features.get(fid);
        if (fNode) {
          fNode.curveIds.add(curveId);
          for (const faceId of faceIds) fNode.faceIds.add(faceId);
          if (edgeId !== undefined) fNode.edgeIds.add(edgeId);
        }
      }
    }

    const axMap = new Map<string, AxialGroupRecord>();
    for (const grp of axialGroups) axMap.set(grp.id, grp);

    for (let i = 0; i < view.drafting.length; i++) {
      const d = view.drafting[i];
      const draftId = `${view.name}_draft_${i}`;
      const featSet = new Set<string>();
      const linkedCurveIds: string[] = [];

      if (d.axialGroupId && axMap.has(d.axialGroupId)) {
        for (const fid of axMap.get(d.axialGroupId)!.featureIds) featSet.add(fid);
      }
      if (d.points.length >= 2) {
        const mid: Vec2 = [
          (d.points[0][0] + d.points[d.points.length - 1][0]) * 0.5,
          (d.points[0][1] + d.points[d.points.length - 1][1]) * 0.5,
        ];
        for (const ac of cylAxialCenters) {
          if (Math.hypot(mid[0] - ac.center[0], mid[1] - ac.center[1]) <= Math.max(0.8, ac.r * 0.2)) {
            featSet.add(ac.featId);
          }
        }
      }
      for (const fid of featSet) {
        const fNode = this.features.get(fid);
        if (fNode) {
          fNode.draftEntityIds.add(draftId);
          for (const cid of fNode.curveIds) {
            const cNode = this.curves.get(cid);
            if (cNode?.view === view.name) {
              linkedCurveIds.push(cid);
              cNode.draftEntityIds.add(draftId);
            }
          }
        }
      }

      this.drafting.set(draftId, {
        draftId,
        view: view.name,
        kind: d.kind,
        featureIds: Array.from(featSet),
        curveIds: linkedCurveIds,
        axialGroupId: d.axialGroupId,
      });
    }
  }

  getFeatureOwnership(featureId: string): {
    feature: FeatureRecord;
    faceIds: number[];
    edgeIds: number[];
    curveIds: string[];
    draftEntityIds: string[];
  } | null {
    const fNode = this.features.get(featureId);
    if (!fNode) return null;
    return {
      feature: fNode.feature,
      faceIds: Array.from(fNode.faceIds),
      edgeIds: Array.from(fNode.edgeIds),
      curveIds: Array.from(fNode.curveIds),
      draftEntityIds: Array.from(fNode.draftEntityIds),
    };
  }

  traceEntityToStep(entityId: string): StepTraceabilityRecord | null {
    const cNode = this.curves.get(entityId);
    if (cNode) {
      const featureKinds = cNode.featureIds
        .map((id) => this.features.get(id)?.feature.kind)
        .filter((k): k is FeatureRecord['kind'] => Boolean(k));
      return {
        entityId,
        entityType: 'CURVE',
        view: cNode.view,
        ...(cNode.edgeId !== undefined ? { sourceEdgeId: `EDGE #${cNode.edgeId}` } : {}),
        sourceFaceIds: cNode.faceIds.map((f) => `FACE #${f}`),
        featureIds: cNode.featureIds,
        featureKinds,
        semanticClass: cNode.semanticClass,
        carrierKind: cNode.carrier,
        provenanceComplete: cNode.edgeId !== undefined || cNode.faceIds.length > 0 || cNode.featureIds.length > 0,
      };
    }

    const dNode = this.drafting.get(entityId);
    if (dNode) {
      const featureKinds = dNode.featureIds
        .map((id) => this.features.get(id)?.feature.kind)
        .filter((k): k is FeatureRecord['kind'] => Boolean(k));
      return {
        entityId,
        entityType: 'DRAFTING',
        view: dNode.view,
        sourceFaceIds: [],
        featureIds: dNode.featureIds,
        featureKinds,
        semanticClass: dNode.kind === 'CENTERMARK' ? 'CENTERMARK' : 'AXIS',
        carrierKind: dNode.kind === 'PITCH_CIRCLE' ? 'CIRCLE' : 'LINE',
        provenanceComplete: dNode.featureIds.length > 0 || Boolean(dNode.axialGroupId),
      };
    }

    return null;
  }

  hasCertifiedOwnership(curveId: string): boolean {
    return this.curves.get(curveId)?.certified === true;
  }

  hasCertifiedEvidenceForFeature(
    featureId: string,
    faceIds: number[],
    edgeIds: number[],
    memberFeatureIds: string[] = []
  ): boolean {
    if (this.curves.size === 0) return true;

    const candidateFeatIds = new Set<string>([
      featureId,
      ...memberFeatureIds,
      ...this.getFeatureIdsForFaces(faceIds),
    ]);
    for (const eid of edgeIds) {
      for (const id of this.getFeatureIdsForEdge(eid)) candidateFeatIds.add(id);
      const eCurves = this.edgeToCurveIds.get(eid);
      if (eCurves) {
        for (const cid of eCurves) {
          if (this.hasCertifiedOwnership(cid)) return true;
        }
      }
    }

    let matchedRegisteredFeature = false;
    let hasLinkedCurves = false;
    for (const fid of candidateFeatIds) {
      const fNode = this.features.get(fid);
      if (!fNode) continue;
      matchedRegisteredFeature = true;
      if (fNode.curveIds.size > 0) {
        hasLinkedCurves = true;
        for (const cid of fNode.curveIds) {
          if (this.hasCertifiedOwnership(cid)) return true;
        }
      }
    }

    if (hasLinkedCurves) return false;
    // Allow registered B-Rep features whose micro-edges were simplified only when backed by real face + edge IDs
    return matchedRegisteredFeature && faceIds.length > 0 && edgeIds.length > 0;
  }

  getCertifiedCurveIds(viewName?: string): Set<string> {
    const out = new Set<string>();
    for (const cNode of this.curves.values()) {
      if (viewName && cNode.view !== viewName) continue;
      if (cNode.certified) out.add(cNode.curveId);
    }
    return out;
  }

  getViewOwnershipStats(viewName: string): {
    totalCurves: number;
    ownedCurves: number;
    certifiedCurves: number;
    missingOwnershipCount: number;
    uncertifiedCurveCount: number;
    ownershipCoverageRatio: number;
    certifiedOwnershipCoverage: number;
  } {
    let totalCurves = 0;
    let ownedCurves = 0;
    let certifiedCurves = 0;
    for (const cNode of this.curves.values()) {
      if (cNode.view !== viewName) continue;
      totalCurves++;
      if (cNode.edgeId !== undefined || cNode.faceIds.length > 0 || cNode.featureIds.length > 0) {
        ownedCurves++;
      }
      if (cNode.certified) certifiedCurves++;
    }
    const missingOwnershipCount = totalCurves - ownedCurves;
    const uncertifiedCurveCount = totalCurves - certifiedCurves;
    const ownershipCoverageRatio = totalCurves > 0 ? Number((ownedCurves / totalCurves).toFixed(4)) : 1;
    const certifiedOwnershipCoverage = totalCurves > 0 ? Number((certifiedCurves / totalCurves).toFixed(4)) : 1;
    return {
      totalCurves,
      ownedCurves,
      certifiedCurves,
      missingOwnershipCount,
      uncertifiedCurveCount,
      ownershipCoverageRatio,
      certifiedOwnershipCoverage,
    };
  }

  getStats(): FeatureOwnershipGraphSummary {
    let linkedFeatures = 0;
    for (const fNode of this.features.values()) {
      if (fNode.curveIds.size > 0 || fNode.draftEntityIds.size > 0) linkedFeatures++;
    }
    let ownedCurves = 0;
    let certifiedCurves = 0;
    for (const cNode of this.curves.values()) {
      if (cNode.edgeId !== undefined || cNode.faceIds.length > 0 || cNode.featureIds.length > 0) {
        ownedCurves++;
      }
      if (cNode.certified) certifiedCurves++;
    }
    let linkedDrawingEntities = 0;
    for (const dNode of this.drafting.values()) {
      if (dNode.featureIds.length > 0 || dNode.curveIds.length > 0) linkedDrawingEntities++;
    }
    const totalCurves = this.curves.size;
    const unownedCurves = totalCurves - ownedCurves;
    const uncertifiedCurveCount = totalCurves - certifiedCurves;
    return {
      modelId: this.modelId,
      totalFeatures: this.features.size,
      linkedFeatures,
      totalFaces: this.faceToFeatureIds.size,
      totalEdges: this.edgeToFaceIds.size,
      totalCurves,
      ownedCurves,
      unownedCurves,
      ownershipCoverageRatio: totalCurves > 0 ? Number((ownedCurves / totalCurves).toFixed(4)) : 1,
      certifiedOwnershipCoverage: totalCurves > 0 ? Number((certifiedCurves / totalCurves).toFixed(4)) : 1,
      uncertifiedCurveCount,
      totalDrawingEntities: this.drafting.size,
      linkedDrawingEntities,
    };
  }
}
