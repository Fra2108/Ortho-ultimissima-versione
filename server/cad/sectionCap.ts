import type { Vec2 } from './types.ts';

export interface CapSegment2D {
  a: Vec2;
  b: Vec2;
}

export interface PolygonWithHoles2D {
  outer: Vec2[]; // CCW
  holes: Vec2[][]; // each CW
}

const EPS = 1e-7;

export function signedArea2D(ring: Vec2[]): number {
  let area2 = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % n];
    area2 += p[0] * q[1] - q[0] * p[1];
  }
  return area2 * 0.5;
}

function cross2D(o: Vec2, a: Vec2, b: Vec2): number {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

function dist2Sq(a: Vec2, b: Vec2): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return dx * dx + dy * dy;
}

export function pointInPolygon2D(pt: Vec2, ring: Vec2[]): boolean {
  let inside = false;
  const x = pt[0];
  const y = pt[1];
  const n = ring.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if ((yi > y) !== (yj > y)) {
      const xHit = xi + ((y - yi) * (xj - xi)) / (yj - yi);
      if (x < xHit) inside = !inside;
    }
  }
  return inside;
}

function interiorSamplePoint(ring: Vec2[]): Vec2 {
  // Prefer midpoint of an interior ear/edge perturbation so test point lies strictly inside
  const n = ring.length;
  const area = signedArea2D(ring);
  const sign = area >= 0 ? 1 : -1;

  for (let i = 0; i < n; i++) {
    const prev = ring[(i - 1 + n) % n];
    const curr = ring[i];
    const next = ring[(i + 1) % n];
    const cr = cross2D(prev, curr, next) * sign;
    if (cr > 1e-8) {
      const cand: Vec2 = [
        (prev[0] + curr[0] + next[0]) / 3,
        (prev[1] + curr[1] + next[1]) / 3,
      ];
      if (pointInPolygon2D(cand, ring)) return cand;
    }
  }
  // Fallback: centroid or first vertex
  let sx = 0;
  let sy = 0;
  for (const p of ring) {
    sx += p[0];
    sy += p[1];
  }
  return [sx / Math.max(1, n), sy / Math.max(1, n)];
}

function simplifyCollinearRing(ring: Vec2[]): Vec2[] {
  if (ring.length <= 3) return ring;
  let cur = ring.slice();
  let changed = true;
  while (changed && cur.length > 3) {
    changed = false;
    const next: Vec2[] = [];
    const n = cur.length;
    for (let i = 0; i < n; i++) {
      const p0 = cur[(i - 1 + n) % n];
      const p1 = cur[i];
      const p2 = cur[(i + 1) % n];
      const l1 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      const l2 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      if (l1 < 1e-6 || l2 < 1e-6) {
        changed = true;
        continue;
      }
      const cr = Math.abs(cross2D(p0, p1, p2)) / (l1 * l2);
      const dt = ((p1[0] - p0[0]) * (p2[0] - p1[0]) + (p1[1] - p0[1]) * (p2[1] - p1[1])) / (l1 * l2);
      if (cr < 1e-4 && dt > 0.999) {
        changed = true;
        continue;
      }
      next.push(p1);
    }
    if (next.length >= 3) cur = next;
    else break;
  }
  return cur;
}

/**
 * Weld near-coincident segment endpoints, trace closed loops (even with shared junctions
 * or slight floating-point tears), and classify outer solid islands vs inner holes/cavities.
 */
export function reconstructClosedLoops2D(segments: CapSegment2D[], weldTolMm = 2e-3): PolygonWithHoles2D[] {
  if (segments.length < 3) return [];

  // 1. Spatial clustering / endpoint welding
  const nodes: Vec2[] = [];
  const nodeCounts: number[] = [];
  const grid = new Map<string, number[]>();
  const cellSize = Math.max(weldTolMm * 2, 1e-3);
  const tolSq = weldTolMm * weldTolMm;

  const getOrCreateNode = (pt: Vec2): number => {
    const gx = Math.floor(pt[0] / cellSize);
    const gy = Math.floor(pt[1] / cellSize);
    let bestId = -1;
    let bestD2 = tolSq;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = grid.get(`${gx + dx},${gy + dy}`);
        if (!bucket) continue;
        for (const id of bucket) {
          const d2 = dist2Sq(nodes[id], pt);
          if (d2 <= bestD2) {
            bestD2 = d2;
            bestId = id;
          }
        }
      }
    }
    if (bestId >= 0) {
      const c = nodeCounts[bestId];
      nodes[bestId] = [
        (nodes[bestId][0] * c + pt[0]) / (c + 1),
        (nodes[bestId][1] * c + pt[1]) / (c + 1),
      ];
      nodeCounts[bestId] = c + 1;
      return bestId;
    }
    const id = nodes.length;
    nodes.push([pt[0], pt[1]]);
    nodeCounts.push(1);
    const key = `${gx},${gy}`;
    const list = grid.get(key);
    if (list) list.push(id);
    else grid.set(key, [id]);
    return id;
  };

  const edgeSet = new Map<string, [number, number]>();
  for (const s of segments) {
    const u = getOrCreateNode(s.a);
    const v = getOrCreateNode(s.b);
    if (u === v) continue;
    const key = u < v ? `${u}:${v}` : `${v}:${u}`;
    if (!edgeSet.has(key)) {
      edgeSet.set(key, u < v ? [u, v] : [v, u]);
    }
  }

  // Repair tiny open-chain gaps (from numerical clipping misses at sharp grazing corners)
  const edges = Array.from(edgeSet.values());
  const degree = new Int32Array(nodes.length);
  for (const [u, v] of edges) {
    degree[u]++;
    degree[v]++;
  }

  const oddNodes: number[] = [];
  for (let i = 0; i < nodes.length; i++) {
    if (degree[i] % 2 === 1) oddNodes.push(i);
  }
  if (oddNodes.length >= 2) {
    const usedOdd = new Set<number>();
    const pairs: Array<{ a: number; b: number; d2: number }> = [];
    for (let i = 0; i < oddNodes.length; i++) {
      for (let j = i + 1; j < oddNodes.length; j++) {
        const a = oddNodes[i];
        const b = oddNodes[j];
        const d2 = dist2Sq(nodes[a], nodes[b]);
        if (d2 <= 0.25) {
          pairs.push({ a, b, d2 });
        }
      }
    }
    pairs.sort((p, q) => p.d2 - q.d2);
    for (const p of pairs) {
      if (usedOdd.has(p.a) || usedOdd.has(p.b)) continue;
      const key = p.a < p.b ? `${p.a}:${p.b}` : `${p.b}:${p.a}`;
      if (!edgeSet.has(key)) {
        edgeSet.set(key, p.a < p.b ? [p.a, p.b] : [p.b, p.a]);
        edges.push(p.a < p.b ? [p.a, p.b] : [p.b, p.a]);
      }
      usedOdd.add(p.a);
      usedOdd.add(p.b);
    }
  }

  // Build adjacency with edge indices
  const adj: Array<Array<{ to: number; eid: number }>> = Array.from({ length: nodes.length }, () => []);
  for (let eid = 0; eid < edges.length; eid++) {
    const [u, v] = edges[eid];
    adj[u].push({ to: v, eid });
    adj[v].push({ to: u, eid });
  }

  const usedEdge = new Uint8Array(edges.length);
  const rawRings: Vec2[][] = [];

  for (let startEid = 0; startEid < edges.length; startEid++) {
    if (usedEdge[startEid]) continue;
    const [u0, v0] = edges[startEid];
    usedEdge[startEid] = 1;
    const pathNodes = [u0, v0];
    let prev = u0;
    let curr = v0;
    let guard = edges.length + 5;

    while (curr !== u0 && guard-- > 0) {
      const options = adj[curr].filter((o) => !usedEdge[o.eid]);
      if (options.length === 0) break;
      let chosen = options[0];
      if (options.length > 1) {
        // Choose sharpest left/minimal-turn continuation to keep disjoint touching loops separate
        const pPrev = nodes[prev];
        const pCurr = nodes[curr];
        const inAng = Math.atan2(pCurr[1] - pPrev[1], pCurr[0] - pPrev[0]);
        let bestScore = Infinity;
        for (const opt of options) {
          const pNext = nodes[opt.to];
          const outAng = Math.atan2(pNext[1] - pCurr[1], pNext[0] - pCurr[0]);
          let turn = (outAng - inAng + Math.PI * 3) % (Math.PI * 2);
          if (turn < 1e-6) turn = Math.PI * 2;
          if (turn < bestScore) {
            bestScore = turn;
            chosen = opt;
          }
        }
      }
      usedEdge[chosen.eid] = 1;
      prev = curr;
      curr = chosen.to;
      if (curr === u0) break;
      // Check if curr already exists inside pathNodes (pinched figure-8 junction) -> extract subloop cleanly
      const dupIdx = pathNodes.indexOf(curr);
      if (dupIdx >= 0) {
        const sub = pathNodes.slice(dupIdx).map((nid) => nodes[nid]);
        const cleaned = simplifyCollinearRing(sub);
        if (cleaned.length >= 3 && Math.abs(signedArea2D(cleaned)) > 1e-4) {
          rawRings.push(cleaned);
        }
        pathNodes.length = dupIdx + 1;
      } else {
        pathNodes.push(curr);
      }
    }

    if (curr === u0 && pathNodes.length >= 3) {
      const ring = simplifyCollinearRing(pathNodes.map((nid) => nodes[nid]));
      if (ring.length >= 3 && Math.abs(signedArea2D(ring)) > 1e-4) {
        rawRings.push(ring);
      }
    }
  }

  if (rawRings.length === 0) return [];

  // 3. Sort rings by |area| descending and build containment hierarchy (outer solid vs holes)
  const items = rawRings
    .map((ring) => ({
      ring,
      areaAbs: Math.abs(signedArea2D(ring)),
      sample: interiorSamplePoint(ring),
      parent: -1,
      depth: 0,
    }))
    .sort((a, b) => b.areaAbs - a.areaAbs);

  for (let i = 0; i < items.length; i++) {
    for (let j = i - 1; j >= 0; j--) {
      if (pointInPolygon2D(items[i].sample, items[j].ring)) {
        items[i].parent = j;
        items[i].depth = items[j].depth + 1;
        break;
      }
    }
  }

  const resultMap = new Map<number, PolygonWithHoles2D>();
  for (let i = 0; i < items.length; i++) {
    if (items[i].depth % 2 === 0) {
      const ccw = signedArea2D(items[i].ring) >= 0 ? items[i].ring : items[i].ring.slice().reverse();
      resultMap.set(i, { outer: ccw, holes: [] });
    }
  }
  for (let i = 0; i < items.length; i++) {
    if (items[i].depth % 2 === 1 && items[i].parent >= 0) {
      const cw = signedArea2D(items[i].ring) <= 0 ? items[i].ring : items[i].ring.slice().reverse();
      resultMap.get(items[i].parent)?.holes.push(cw);
    }
  }

  return Array.from(resultMap.values());
}

/**
 * Bridge all CW holes into the CCW outer polygon using Eberly's rightmost-vertex visibility scan,
 * producing one simple CCW polygon suitable for exact ear-clipping triangulation.
 */
function bridgeHolesToOuter(outerCCW: Vec2[], holesCW: Vec2[][]): Vec2[] {
  let poly = outerCCW.slice();
  if (holesCW.length === 0) return poly;

  const holesSorted = holesCW
    .map((hole) => {
      let maxIdx = 0;
      for (let i = 1; i < hole.length; i++) {
        if (hole[i][0] > hole[maxIdx][0] || (hole[i][0] === hole[maxIdx][0] && hole[i][1] > hole[maxIdx][1])) {
          maxIdx = i;
        }
      }
      return { hole, maxIdx, maxX: hole[maxIdx][0] };
    })
    .sort((a, b) => b.maxX - a.maxX);

  for (const { hole, maxIdx } of holesSorted) {
    const M = hole[maxIdx];
    const n = poly.length;

    // Cast +X horizontal ray from M to find closest intersection I on polygon edge
    let bestT = Infinity;
    let hitEdgeIdx = -1;
    let ix = Infinity;
    let iy = M[1];

    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      const ay = a[1];
      const by = b[1];
      if ((ay <= M[1] && by >= M[1]) || (by <= M[1] && ay >= M[1])) {
        if (Math.abs(by - ay) < 1e-12) {
          if (Math.abs(ay - M[1]) < 1e-9) {
            const minX = Math.min(a[0], b[0]);
            const maxX = Math.max(a[0], b[0]);
            if (maxX >= M[0] - 1e-9) {
              const t = Math.max(0, minX - M[0]);
              if (t < bestT) {
                bestT = t;
                hitEdgeIdx = i;
                ix = M[0] + t;
                iy = M[1];
              }
            }
          }
          continue;
        }
        const s = (M[1] - ay) / (by - ay);
        const hx = a[0] + s * (b[0] - a[0]);
        const t = hx - M[0];
        if (t >= -1e-9 && t < bestT) {
          bestT = t;
          hitEdgeIdx = i;
          ix = hx;
          iy = M[1];
        }
      }
    }

    if (hitEdgeIdx < 0) continue;

    const eA = poly[hitEdgeIdx];
    const eB = poly[(hitEdgeIdx + 1) % n];
    const candIdx = eA[0] >= eB[0] ? hitEdgeIdx : (hitEdgeIdx + 1) % n;
    let P = poly[candIdx];
    let pIdx = candIdx;

    // Check if any reflex vertex of poly lies strictly inside triangle (M, I, P)
    const I: Vec2 = [ix, iy];
    if (Math.abs(cross2D(M, I, P)) > 1e-9) {
      let bestCos = -Infinity;
      let bestDist2 = Infinity;
      const triArea = cross2D(M, I, P);
      for (let i = 0; i < n; i++) {
        if (i === candIdx) continue;
        const R = poly[i];
        if (R[0] < M[0] - 1e-9) continue;
        // Check point R in triangle M, I, P
        const c1 = cross2D(M, I, R) * Math.sign(triArea);
        const c2 = cross2D(I, P, R) * Math.sign(triArea);
        const c3 = cross2D(P, M, R) * Math.sign(triArea);
        if (c1 >= -1e-9 && c2 >= -1e-9 && c3 >= -1e-9) {
          const dx = R[0] - M[0];
          const dy = R[1] - M[1];
          const d2 = dx * dx + dy * dy;
          const cosAng = d2 > 1e-12 ? dx / Math.sqrt(d2) : 1;
          if (cosAng > bestCos + 1e-9 || (Math.abs(cosAng - bestCos) <= 1e-9 && d2 < bestDist2)) {
            bestCos = cosAng;
            bestDist2 = d2;
            pIdx = i;
            P = R;
          }
        }
      }
    }

    // Splice hole into outer polygon: ... poly[pIdx], hole[maxIdx..maxIdx], hole[maxIdx], poly[pIdx] ...
    const orderedHole: Vec2[] = [];
    for (let k = 0; k < hole.length; k++) {
      orderedHole.push(hole[(maxIdx + k) % hole.length]);
    }
    const merged: Vec2[] = [
      ...poly.slice(0, pIdx + 1),
      ...orderedHole,
      orderedHole[0],
      poly[pIdx],
      ...poly.slice(pIdx + 1),
    ];
    poly = merged;
  }

  return poly;
}

function pointInTriangleStrict(p: Vec2, a: Vec2, b: Vec2, c: Vec2): boolean {
  const c1 = cross2D(a, b, p);
  const c2 = cross2D(b, c, p);
  const c3 = cross2D(c, a, p);
  return c1 >= -EPS && c2 >= -EPS && c3 >= -EPS;
}

/**
 * Triangulate a single CCW polygon with CW holes via hole-bridging + ear-clipping.
 * Returns CCW triangles in 2D (u, v) coordinates.
 */
export function triangulatePolygonWithHoles2D(poly: PolygonWithHoles2D): Array<[Vec2, Vec2, Vec2]> {
  const merged = bridgeHolesToOuter(poly.outer, poly.holes);
  if (merged.length < 3) return [];

  // Deduplicate immediate consecutive identical vertices created only by zero-length bridges
  const ring: Vec2[] = [];
  for (let i = 0; i < merged.length; i++) {
    const prev = ring[ring.length - 1];
    if (!prev || dist2Sq(prev, merged[i]) > 1e-14) {
      ring.push(merged[i]);
    }
  }
  while (ring.length >= 2 && dist2Sq(ring[0], ring[ring.length - 1]) <= 1e-14) {
    ring.pop();
  }
  if (ring.length < 3) return [];

  if (signedArea2D(ring) < 0) ring.reverse();

  const idxList = ring.map((_, i) => i);
  const tris: Array<[Vec2, Vec2, Vec2]> = [];
  let guard = idxList.length * idxList.length + 20;
  let i = 0;

  while (idxList.length > 3 && guard-- > 0) {
    const m = idxList.length;
    const prevIdx = idxList[(i - 1 + m) % m];
    const currIdx = idxList[i % m];
    const nextIdx = idxList[(i + 1) % m];
    const a = ring[prevIdx];
    const b = ring[currIdx];
    const c = ring[nextIdx];

    const area2 = cross2D(a, b, c);
    if (area2 > 1e-10) {
      let empty = true;
      for (let j = 0; j < m; j++) {
        const vj = idxList[j];
        if (vj === prevIdx || vj === currIdx || vj === nextIdx) continue;
        const p = ring[vj];
        // Skip vertices coincident with bridge duplicate vertices
        if (dist2Sq(p, a) < 1e-12 || dist2Sq(p, b) < 1e-12 || dist2Sq(p, c) < 1e-12) continue;
        if (pointInTriangleStrict(p, a, b, c)) {
          empty = false;
          break;
        }
      }
      if (empty) {
        tris.push([a, b, c]);
        idxList.splice(i % m, 1);
        i = i % idxList.length;
        continue;
      }
    }
    i = (i + 1) % m;
  }

  if (idxList.length === 3) {
    const a = ring[idxList[0]];
    const b = ring[idxList[1]];
    const c = ring[idxList[2]];
    if (cross2D(a, b, c) > 1e-10) {
      tris.push([a, b, c]);
    } else if (cross2D(a, b, c) < -1e-10) {
      tris.push([a, c, b]);
    }
  }

  return tris;
}
