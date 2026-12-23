import type {
  CoverageInterval,
  Curve2D,
  Interval,
  ProjectedPiece,
  Semantic,
  StageEvent,
  Vec2,
  Visibility,
} from '../types.ts';
import type { ProjectionTolerances } from '../tolerances.ts';
import {
  circularDomainToIntervals02Pi,
  curve2DLength,
  evalCurve2D,
  intersectIntervalLists,
  mergeSortedIntervals,
  normalizeAngle0to2Pi,
  stitchCircularFamilyG01,
  subtractIntervals,
} from './exactCurve.ts';
import { deterministicId } from './sourceProvenance.ts';

const TWO_PI = Math.PI * 2;

/**
 * R011 explicit display & coverage priority:
 * SECTION_CUT > OUTLINE(VIS) > SHARP(VIS) > FILLET_BOUNDARY(VIS) > SMOOTH_TRANSITION(VIS)
 * > OUTLINE(HID) > SHARP(HID) > FILLET_BOUNDARY(HID) > SMOOTH_TRANSITION(HID)
 * > UNCERTAIN > PARAMETRIC_SEAM > MESH_ARTIFACT
 */
export function piecePriority(p: Pick<ProjectedPiece, 'semantic' | 'visibility'>): number {
  if (p.semantic === 'MESH_ARTIFACT') return 1;
  if (p.semantic === 'PARAMETRIC_SEAM') return 5;
  if (p.visibility === 'UNCERTAIN') return 20;
  const isVis = p.visibility === 'VISIBLE';
  if (p.semantic === 'SECTION_CUT') return 100;
  if (p.semantic === 'OUTLINE') return isVis ? 90 : 48;
  if (p.semantic === 'SHARP') return isVis ? 80 : 42;
  if (p.semantic === 'FILLET_BOUNDARY') return isVis ? 70 : 35;
  if (p.semantic === 'SMOOTH_TRANSITION') return isVis ? 65 : 30;
  return isVis ? 60 : 25;
}

function pointToLineDist(p: Vec2, a: Vec2, ux: number, uy: number): number {
  return Math.abs((p[0] - a[0]) * uy - (p[1] - a[1]) * ux);
}

function ellipseAxesMatch(
  e1: Extract<Curve2D, { kind: 'ELLIPTIC_ARC' }>,
  e2: Extract<Curve2D, { kind: 'ELLIPTIC_ARC' }>,
  epsP: number,
  epsC: number
): boolean {
  if (Math.hypot(e1.center[0] - e2.center[0], e1.center[1] - e2.center[1]) > epsP) return false;
  const rx1 = Math.hypot(e1.a[0], e1.a[1]);
  const ry1 = Math.hypot(e1.b[0], e1.b[1]);
  const rx2 = Math.hypot(e2.a[0], e2.a[1]);
  const ry2 = Math.hypot(e2.b[0], e2.b[1]);
  if (Math.abs(rx1 - rx2) > epsC || Math.abs(ry1 - ry2) > epsC) return false;
  const d1 = [e1.a[0] / Math.max(1e-9, rx1), e1.a[1] / Math.max(1e-9, rx1)];
  const d2 = [e2.a[0] / Math.max(1e-9, rx2), e2.a[1] / Math.max(1e-9, rx2)];
  return Math.abs(d1[0] * d2[0] + d1[1] * d2[1]) > 0.998;
}

function sameSupportPointDistance(c1: Curve2D, c2: Curve2D, epsC: number): number {
  // Compute symmetric max sample distance between two curves along c1 -> c2
  const samples = 11;
  let maxD = 0;
  const pts2: Vec2[] = [];
  for (let j = 0; j <= 24; j++) pts2.push(evalCurve2D(c2, j / 24));
  for (let i = 0; i <= samples; i++) {
    const p = evalCurve2D(c1, i / samples);
    let best = Infinity;
    for (let j = 0; j < pts2.length - 1; j++) {
      const a = pts2[j];
      const b = pts2[j + 1];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const l2 = dx * dx + dy * dy;
      const t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
      const qx = a[0] + t * dx;
      const qy = a[1] + t * dy;
      const d = Math.hypot(p[0] - qx, p[1] - qy);
      if (d < best) best = d;
    }
    if (best > maxD) maxD = best;
    if (maxD > epsC * 2.5) return maxD;
  }
  return maxD;
}

export interface CoverageResolutionResult {
  pieces: ProjectedPiece[];
  suppressedPieces: ProjectedPiece[];
  events: StageEvent[];
}

/**
 * Resolves coincident curve overlaps purely on verified overlapping intervals (R011, M07, M08, G02, G03, G09).
 * NEVER discards disjoint arcs on the same center+radius (G02) and NEVER filters short slivers purely by length (G09).
 */
export function resolvePieceIntervalCoverage(
  inputPieces: ProjectedPiece[],
  tol: ProjectionTolerances
): CoverageResolutionResult {
  const events: StageEvent[] = [];
  const suppressedPieces: ProjectedPiece[] = [];
  const out: ProjectedPiece[] = [];

  // Separate simple analytical families from complex curves so support comparisons are fast and exact
  const lineItems: Array<{ piece: ProjectedPiece; a: Vec2; b: Vec2; ux: number; uy: number; len: number }> = [];
  const circleItems: Array<{ piece: ProjectedPiece; cx: number; cy: number; r: number; intervals: Interval[] }> = [];
  const ellipseItems: Array<{ piece: ProjectedPiece; geom: Extract<Curve2D, { kind: 'ELLIPTIC_ARC' }> }> = [];
  const otherItems: ProjectedPiece[] = [];

  for (const piece of inputPieces) {
    if (piece.geometry.length !== 1) {
      otherItems.push(piece);
      continue;
    }
    const g = piece.geometry[0];
    if (g.kind === 'LINE') {
      const dx = g.b[0] - g.a[0];
      const dy = g.b[1] - g.a[1];
      const len = Math.hypot(dx, dy);
      if (len < 1e-6) continue;
      lineItems.push({ piece, a: g.a, b: g.b, ux: dx / len, uy: dy / len, len });
    } else if (g.kind === 'CIRCLE') {
      if (g.radius < 1e-5) continue;
      circleItems.push({ piece, cx: g.center[0], cy: g.center[1], r: g.radius, intervals: [[0, TWO_PI]] });
    } else if (g.kind === 'ARC') {
      if (g.radius < 1e-5 || Math.abs(g.sweep) < 1e-7) continue;
      circleItems.push({
        piece,
        cx: g.center[0],
        cy: g.center[1],
        r: g.radius,
        intervals: circularDomainToIntervals02Pi(g.start, g.sweep),
      });
    } else if (g.kind === 'ELLIPTIC_ARC') {
      ellipseItems.push({ piece, geom: g });
    } else {
      otherItems.push(piece);
    }
  }

  // 1. Resolve LINE families (1D collinear intervals, keeping sub-0.35mm visible slivers intact)
  const lineGroups: Array<typeof lineItems> = [];
  for (const item of lineItems) {
    let placed = false;
    for (const grp of lineGroups) {
      const ref = grp[0];
      const dotDir = Math.abs(item.ux * ref.ux + item.uy * ref.uy);
      if (dotDir < Math.cos(tol.eps_theta)) continue;
      const d0 = pointToLineDist(item.a, ref.a, ref.ux, ref.uy);
      const d1 = pointToLineDist(item.b, ref.a, ref.ux, ref.uy);
      if (Math.max(d0, d1) <= tol.eps_c) {
        grp.push(item);
        placed = true;
        break;
      }
    }
    if (!placed) lineGroups.push([item]);
  }

  for (const grp of lineGroups) {
    if (grp.length === 1) {
      out.push(grp[0].piece);
      continue;
    }
    const ref = grp[0];
    const ux = ref.ux;
    const uy = ref.uy;
    const ox = ref.a[0];
    const oy = ref.a[1];

    // Project all segments onto canonical line axis (ox, oy) + s * (ux, uy)
    const entries = grp.map((item) => {
      const s0 = (item.a[0] - ox) * ux + (item.a[1] - oy) * uy;
      const s1 = (item.b[0] - ox) * ux + (item.b[1] - oy) * uy;
      const lo = Math.min(s0, s1);
      const hi = Math.max(s0, s1);
      return {
        item,
        lo,
        hi,
        prio: piecePriority(item.piece),
      };
    });

    // Collect split coordinates and snap close endpoints within eps_p
    const coords = entries.flatMap((e) => [e.lo, e.hi]).sort((a, b) => a - b);
    const cuts: number[] = [];
    for (const c of coords) {
      if (cuts.length === 0 || c - cuts[cuts.length - 1] > 1e-6) {
        cuts.push(c);
      }
    }

    // Evaluate winner on every atomic elementary interval [cuts[i], cuts[i+1]]
    const elementaryWinners: Array<{
      lo: number;
      hi: number;
      winner: typeof entries[0];
      losers: typeof entries;
    }> = [];

    for (let i = 0; i < cuts.length - 1; i++) {
      const lo = cuts[i];
      const hi = cuts[i + 1];
      if (hi - lo <= 1e-5) continue;
      const mid = 0.5 * (lo + hi);
      const active = entries.filter((e) => e.lo <= mid + 1e-7 && e.hi >= mid - 1e-7);
      if (active.length === 0) continue;

      active.sort((a, b) => {
        if (b.prio !== a.prio) return b.prio - a.prio;
        return a.item.piece.id < b.item.piece.id ? -1 : 1;
      });

      const winner = active[0];
      const losers = active.slice(1);
      // Merge with previous elementary interval if SAME winning source piece or compatible same-class contiguous
      const prev = elementaryWinners[elementaryWinners.length - 1];
      if (
        prev &&
        Math.abs(prev.hi - lo) <= 1e-5 &&
        prev.winner.item.piece.id === winner.item.piece.id
      ) {
        prev.hi = hi;
      } else {
        elementaryWinners.push({ lo, hi, winner, losers });
      }
    }

    // Track per-piece emitted spans vs covered spans
    const coveredByPiece = new Map<string, Set<string>>();
    for (const ew of elementaryWinners) {
      for (const l of ew.losers) {
        const s = coveredByPiece.get(l.item.piece.id) ?? coveredByPiece.set(l.item.piece.id, new Set()).get(l.item.piece.id)!;
        s.add(ew.winner.item.piece.id);
      }
      const p = ew.winner.item.piece;
      const pA: Vec2 = [ox + ux * ew.lo, oy + uy * ew.lo];
      const pB: Vec2 = [ox + ux * ew.hi, oy + uy * ew.hi];
      const segLen = ew.hi - ew.lo;
      const covState: 'UNIQUE' | 'PARTIAL' =
        ew.losers.length > 0 ? 'PARTIAL' : 'UNIQUE';
      const pieceOut: ProjectedPiece = {
        ...p,
        id: deterministicId('piece', [p.id, ew.lo.toFixed(5), ew.hi.toFixed(5)]),
        geometry: [{ kind: 'LINE', a: pA, b: pB }],
        lengthMm: segLen,
        coverage: {
          state: covState,
          by: ew.losers.map((l) => l.item.piece.id),
        },
        coverageIntervals: [
          {
            span: [ew.lo, ew.hi],
            state: covState,
            by: ew.losers.map((l) => l.item.piece.id),
          },
        ],
      };
      out.push(pieceOut);
    }

    for (const [loserId, winners] of coveredByPiece.entries()) {
      const loser = entries.find((e) => e.item.piece.id === loserId)?.item.piece;
      if (!loser) continue;
      const stillEmitted = out.some((o) => o.trackId === loser.trackId && o.id.startsWith('piece:'));
      if (!stillEmitted) {
        suppressedPieces.push({
          ...loser,
          coverage: { state: 'COVERED', by: [...winners] },
        });
      }
      events.push({
        sourceRefId: loser.source.edgeId ?? loser.id,
        operation: 'SUPPRESS',
        ruleId: 'R011',
        toleranceMm: tol.eps_c,
        evidence: `Coincident collinear overlap resolved in favor of ${[...winners].join(',')}`,
        outcome: 'OK',
      });
    }
  }

  // 2. Resolve CIRCLE / ARC families via EXACT modular intervals on [0, 2*PI) (M08 P0, G02, G03, G04)
  const circleGroups: Array<typeof circleItems> = [];
  for (const item of circleItems) {
    let placed = false;
    for (const grp of circleGroups) {
      const ref = grp[0];
      const dc = Math.hypot(item.cx - ref.cx, item.cy - ref.cy);
      const dr = Math.abs(item.r - ref.r);
      // Strict eps_p & eps_c checks (0.3mm difference MUST remain separate!)
      if (dc <= tol.eps_p && dr <= tol.eps_c) {
        grp.push(item);
        placed = true;
        break;
      }
    }
    if (!placed) circleGroups.push([item]);
  }

  for (const grp of circleGroups) {
    if (grp.length === 1) {
      const only = grp[0];
      const stitchedSingle = stitchCircularFamilyG01(
        only.intervals.map(([s0, s1]) => ({ start: s0, sweep: s1 - s0 })),
        only.r,
        tol.eps_p
      );
      if (stitchedSingle.length === 1 && stitchedSingle[0].kind === 'CIRCLE' && only.piece.geometry[0]?.kind !== 'CIRCLE') {
        const g: Curve2D = { kind: 'CIRCLE', center: [only.cx, only.cy], radius: only.r };
        out.push({
          ...only.piece,
          geometry: [g],
          lengthMm: curve2DLength(g),
        });
      } else {
        out.push(only.piece);
      }
      continue;
    }

    // Sort by descending R011 priority, then deterministic piece id
    const ordered = [...grp].sort((a, b) => {
      const pa = piecePriority(a.piece);
      const pb = piecePriority(b.piece);
      if (pb !== pa) return pb - pa;
      // Same priority: prefer full circle over arc, or longer arc, then canonical id
      const la = a.intervals.reduce((s, [u0, u1]) => s + (u1 - u0), 0);
      const lb = b.intervals.reduce((s, [u0, u1]) => s + (u1 - u0), 0);
      if (Math.abs(lb - la) > 1e-6) return lb - la;
      return a.piece.id < b.piece.id ? -1 : 1;
    });

    let claimedIntervals: Interval[] = [];
    const claimedOwners: Array<{ ivs: Interval[]; id: string }> = [];

    // Bucket uncovered intervals by (visibility, semantic) so adjacent split OCCT edges of the same
    // visual class merge into whole circles/arcs without collapsing across visibility/semantic boundaries.
    const emitBuckets = new Map<
      string,
      Array<{
        piece: ProjectedPiece;
        cx: number;
        cy: number;
        r: number;
        remaining: Interval[];
        hadOverlap: boolean;
        blockers: string[];
      }>
    >();

    for (const item of ordered) {
      const remaining = subtractIntervals(item.intervals, claimedIntervals, 1e-5);
      const overlap = intersectIntervalLists(item.intervals, claimedIntervals, 1e-5);
      const blockers = claimedOwners
        .filter((co) => intersectIntervalLists(item.intervals, co.ivs, 1e-5).length > 0)
        .map((co) => co.id);

      if (remaining.length === 0) {
        suppressedPieces.push({
          ...item.piece,
          coverage: { state: 'COVERED', by: blockers },
        });
        events.push({
          sourceRefId: item.piece.source.edgeId ?? item.piece.id,
          operation: 'SUPPRESS',
          ruleId: 'R011',
          toleranceMm: tol.eps_c,
          evidence: `Arc/circle fully covered on same (cx,cy,r) by ${blockers.join(',')}`,
          outcome: 'OK',
        });
        continue;
      }

      if (overlap.length > 0) {
        events.push({
          sourceRefId: item.piece.source.edgeId ?? item.piece.id,
          operation: 'SPLIT',
          ruleId: 'R011',
          toleranceMm: tol.eps_c,
          evidence: `Partial arc overlap trimmed against ${blockers.join(',')}; uncovered intervals kept`,
          outcome: 'OK',
        });
      }

      const bKey = `${item.piece.visibility}|${item.piece.semantic}`;
      let list = emitBuckets.get(bKey);
      if (!list) {
        list = [];
        emitBuckets.set(bKey, list);
      }
      list.push({
        piece: item.piece,
        cx: item.cx,
        cy: item.cy,
        r: item.r,
        remaining,
        hadOverlap: overlap.length > 0,
        blockers,
      });

      claimedIntervals = mergeSortedIntervals([...claimedIntervals, ...remaining], 1e-7);
      claimedOwners.push({ ivs: remaining, id: item.piece.id });
    }

    for (const entries of emitBuckets.values()) {
      const primary = entries[0];
      const allArcs: Array<{ start: number; sweep: number }> = [];
      const allBlockers = new Set<string>();
      const allFaceIds = new Set<string>();
      const allFeatureIds = new Set<string>();
      const sourceRefs = entries.map((e) => e.piece.source);
      let anyOverlap = false;
      for (const e of entries) {
        for (const [s0, s1] of e.remaining) {
          allArcs.push({ start: s0, sweep: s1 - s0 });
        }
        for (const b of e.blockers) allBlockers.add(b);
        for (const fid of e.piece.source.faceIds) allFaceIds.add(fid);
        for (const feat of e.piece.source.featureIds) allFeatureIds.add(feat);
        if (e.hadOverlap) anyOverlap = true;
      }

      const stitched = stitchCircularFamilyG01(allArcs, primary.r, tol.eps_p);
      const blockerArr = [...allBlockers];
      const mergedSource = {
        ...primary.piece.source,
        faceIds: [...allFaceIds],
        featureIds: [...allFeatureIds],
      };

      for (let k = 0; k < stitched.length; k++) {
        const g = stitched[k];
        const centeredGeom: Curve2D =
          g.kind === 'CIRCLE'
            ? { kind: 'CIRCLE', center: [primary.cx, primary.cy], radius: primary.r }
            : { kind: 'ARC', center: [primary.cx, primary.cy], radius: primary.r, start: g.start, sweep: g.sweep };

        const covState: 'UNIQUE' | 'PARTIAL' = anyOverlap || entries.length > 1 ? 'PARTIAL' : 'UNIQUE';
        const pieceId =
          entries.length === 1 && stitched.length === 1 && !anyOverlap
            ? primary.piece.id
            : deterministicId('piece', [primary.piece.id, k, primary.r.toFixed(4), g.kind]);
        out.push({
          ...primary.piece,
          id: pieceId,
          source: mergedSource,
          ...(sourceRefs.length > 1 ? { sourceRefs } : {}),
          geometry: [centeredGeom],
          lengthMm: curve2DLength(centeredGeom),
          accuracy: { kind: 'ANALYTIC' },
          coverage: { state: covState, by: blockerArr },
          coverageIntervals: entries
            .flatMap((e) => e.remaining)
            .map((span) => ({ span, state: covState, by: blockerArr })),
        });
      }

      if (entries.length > 1) {
        events.push({
          sourceRefId: primary.piece.source.edgeId ?? primary.piece.id,
          operation: 'MERGE',
          ruleId: 'R034',
          toleranceMm: tol.eps_p,
          evidence: `Merged ${entries.length} co-radial pieces into ${stitched.length} continuous circular primitive(s)`,
          outcome: 'OK',
        });
      }
    }
  }

  // 3. Resolve ELLIPTIC_ARC coincidences
  const ellipseGroups: Array<typeof ellipseItems> = [];
  for (const item of ellipseItems) {
    let placed = false;
    for (const grp of ellipseGroups) {
      if (ellipseAxesMatch(item.geom, grp[0].geom, tol.eps_p, tol.eps_c)) {
        grp.push(item);
        placed = true;
        break;
      }
    }
    if (!placed) ellipseGroups.push([item]);
  }

  for (const grp of ellipseGroups) {
    if (grp.length === 1) {
      out.push(grp[0].piece);
      continue;
    }
    const ordered = [...grp].sort((a, b) => {
      const pa = piecePriority(a.piece);
      const pb = piecePriority(b.piece);
      if (pb !== pa) return pb - pa;
      return a.piece.id < b.piece.id ? -1 : 1;
    });
    let claimed: Interval[] = [];
    for (const item of ordered) {
      const ivs = circularDomainToIntervals02Pi(item.geom.start, item.geom.sweep);
      const rem = subtractIntervals(ivs, claimed, 1e-5);
      if (rem.length === 0) {
        suppressedPieces.push({ ...item.piece, coverage: { state: 'COVERED', by: [ordered[0].piece.id] } });
        continue;
      }
      if (rem.length === 1 && Math.abs((rem[0][1] - rem[0][0]) - Math.abs(item.geom.sweep)) < 1e-4) {
        out.push(item.piece);
      } else {
        for (let k = 0; k < rem.length; k++) {
          const [s0, s1] = rem[k];
          const geom: Curve2D = {
            kind: 'ELLIPTIC_ARC',
            center: item.geom.center,
            a: item.geom.a,
            b: item.geom.b,
            start: s0,
            sweep: s1 - s0,
          };
          out.push({
            ...item.piece,
            id: deterministicId('piece', [item.piece.id, k, 'ell']),
            geometry: [geom],
            lengthMm: curve2DLength(geom),
            coverage: { state: 'PARTIAL', by: [ordered[0].piece.id] },
          });
        }
      }
      claimed = mergeSortedIntervals([...claimed, ...rem], 1e-7);
    }
  }

  // 4. Resolve BSPLINE / POLYLINE coincidences only via true curve proximity along support (never AABB!)
  const sortedOther = [...otherItems].sort((a, b) => {
    const pa = piecePriority(a);
    const pb = piecePriority(b);
    if (pb !== pa) return pb - pa;
    return a.id < b.id ? -1 : 1;
  });
  const acceptedOther: ProjectedPiece[] = [];
  for (const cand of sortedOther) {
    if (cand.geometry.length !== 1) {
      acceptedOther.push(cand);
      continue;
    }
    const gCand = cand.geometry[0];
    let coveredBy: ProjectedPiece | null = null;
    for (const acc of acceptedOther) {
      if (acc.geometry.length !== 1) continue;
      if (Math.abs(cand.lengthMm - acc.lengthMm) > Math.max(tol.eps_p * 2, acc.lengthMm * 0.05)) continue;
      const dist = sameSupportPointDistance(gCand, acc.geometry[0], tol.eps_c);
      if (dist <= tol.eps_c) {
        coveredBy = acc;
        break;
      }
    }
    if (coveredBy) {
      suppressedPieces.push({
        ...cand,
        coverage: { state: 'COVERED', by: [coveredBy.id] },
      });
      events.push({
        sourceRefId: cand.source.edgeId ?? cand.id,
        operation: 'SUPPRESS',
        ruleId: 'R011',
        toleranceMm: tol.eps_c,
        evidence: `Coincident freeform/polyline within eps_c=${tol.eps_c}mm suppressed in favor of ${coveredBy.id}`,
        outcome: 'OK',
      });
    } else {
      acceptedOther.push(cand);
    }
  }

  out.push(...acceptedOther);
  return { pieces: out, suppressedPieces, events };
}

/**
 * Helper used across interval boundary checks to build canonical normalized interval metadata.
 */
export function normalizedArcSpan02Pi(start: number, sweep: number): [number, number] {
  const s = normalizeAngle0to2Pi(sweep >= 0 ? start : start + sweep);
  return [s, s + Math.min(TWO_PI, Math.abs(sweep))];
}
