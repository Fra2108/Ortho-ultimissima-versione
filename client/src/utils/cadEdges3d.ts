import * as THREE from 'three';
import type { CadDisplayEdge3D, CadDisplayEdgeKind, MeshData } from '../types';

export const CAD_EDGE_COLORS = {
  SHARP: 0x1b3654,       // #1B3654
  SILHOUETTE: 0x162d47,  // #162D47
  TANGENT: 0x637c93,     // #637C93
  SECTION: 0x102a43,     // #102A43
  SELECTION: 0xf59e0b,   // #F59E0B
} as const;

export const DIAGNOSTIC_EDGE_META: Array<{
  kind: CadDisplayEdgeKind;
  label: string;
  hex: string;
  color: number;
}> = [
  { kind: 'SHARP_CONVEX', label: 'Spigolo convesso', hex: '#1B3654', color: 0x1b3654 },
  { kind: 'SHARP_CONCAVE', label: 'Spigolo concavo', hex: '#DC2626', color: 0xdc2626 },
  { kind: 'SHARP_UNCLASSIFIED', label: 'Spigolo vivo', hex: '#0F172A', color: 0x0f172a },
  { kind: 'FREE_BOUNDARY', label: 'Bordo libero', hex: '#059669', color: 0x059669 },
  { kind: 'TANGENT_G1', label: 'Tangente G1', hex: '#0284C7', color: 0x0284c7 },
  { kind: 'SMOOTH_G2', label: 'Curvatura G2', hex: '#94A3B8', color: 0x94a3b8 },
  { kind: 'PERIODIC_SEAM', label: 'Cucitura periodica', hex: '#7C3AED', color: 0x7c3aed },
  { kind: 'INTERNAL_SPLIT', label: 'Divisione interna', hex: '#CBD5E1', color: 0xcbd5e1 },
  { kind: 'SECTION_BOUNDARY', label: 'Bordo sezione', hex: '#0E7490', color: 0x0e7490 },
  { kind: 'NON_MANIFOLD', label: 'Non-manifold', hex: '#EA580C', color: 0xea580c },
  { kind: 'UNKNOWN', label: 'Incerto', hex: '#D97706', color: 0xd97706 },
  { kind: 'DEGENERATE', label: 'Degenere', hex: '#EC4899', color: 0xec4899 },
];

export const DIAGNOSTIC_COLOR_MAP: Record<CadDisplayEdgeKind, number> = DIAGNOSTIC_EDGE_META.reduce(
  (acc, item) => {
    acc[item.kind] = item.color;
    return acc;
  },
  { SILHOUETTE: CAD_EDGE_COLORS.SILHOUETTE } as Record<CadDisplayEdgeKind, number>
);

export function buildSegmentsPositionsFromEdges(edges: CadDisplayEdge3D[]): Float32Array {
  let segCount = 0;
  for (const e of edges) {
    if (e.points.length >= 2) {
      segCount += e.points.length - 1 + (e.closed ? 1 : 0);
    }
  }
  const out = new Float32Array(segCount * 6);
  let k = 0;
  for (const e of edges) {
    const pts = e.points;
    if (pts.length < 2) continue;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      out[k++] = a[0]; out[k++] = a[1]; out[k++] = a[2];
      out[k++] = b[0]; out[k++] = b[1]; out[k++] = b[2];
    }
    if (e.closed) {
      const last = pts[pts.length - 1];
      const first = pts[0];
      if (
        Math.abs(last[0] - first[0]) > 1e-4 ||
        Math.abs(last[1] - first[1]) > 1e-4 ||
        Math.abs(last[2] - first[2]) > 1e-4
      ) {
        out[k++] = last[0]; out[k++] = last[1]; out[k++] = last[2];
        out[k++] = first[0]; out[k++] = first[1]; out[k++] = first[2];
      }
    }
  }
  return k === out.length ? out : out.subarray(0, k);
}

export function buildDiagnosticPositionsAndColors(edges: CadDisplayEdge3D[]): {
  positions: Float32Array;
  colors: Float32Array;
} {
  let segCount = 0;
  for (const e of edges) {
    if (e.points.length >= 2) segCount += e.points.length - 1;
  }
  const positions = new Float32Array(segCount * 6);
  const colors = new Float32Array(segCount * 6);
  const tmpColor = new THREE.Color();
  let k = 0;
  for (const e of edges) {
    if (e.points.length < 2) continue;
    tmpColor.setHex(DIAGNOSTIC_COLOR_MAP[e.kind] ?? 0xd97706);
    for (let i = 0; i + 1 < e.points.length; i++) {
      const a = e.points[i];
      const b = e.points[i + 1];
      positions[k] = a[0]; positions[k + 1] = a[1]; positions[k + 2] = a[2];
      positions[k + 3] = b[0]; positions[k + 4] = b[1]; positions[k + 5] = b[2];
      colors[k] = tmpColor.r; colors[k + 1] = tmpColor.g; colors[k + 2] = tmpColor.b;
      colors[k + 3] = tmpColor.r; colors[k + 4] = tmpColor.g; colors[k + 5] = tmpColor.b;
      k += 6;
    }
  }
  return { positions, colors };
}

export function splitDisplayEdges(edges: CadDisplayEdge3D[]) {
  const sharp: CadDisplayEdge3D[] = [];
  const tangents: CadDisplayEdge3D[] = [];
  const section: CadDisplayEdge3D[] = [];
  const allValid: CadDisplayEdge3D[] = [];

  for (const e of edges) {
    if (e.points.length < 2) continue;
    allValid.push(e);
    if (e.kind === 'SECTION_BOUNDARY') {
      section.push(e);
    } else if (e.kind === 'TANGENT_G1') {
      tangents.push(e);
    } else if (
      e.kind === 'SHARP_CONVEX' ||
      e.kind === 'SHARP_CONCAVE' ||
      e.kind === 'SHARP_UNCLASSIFIED' ||
      e.kind === 'FREE_BOUNDARY' ||
      e.kind === 'NON_MANIFOLD' ||
      e.kind === 'UNKNOWN'
    ) {
      sharp.push(e);
    }
  }

  return { sharp, tangents, section, allValid };
}

/**
 * Welded mesh adjacency index for dynamic, camera-dependent silhouette extraction
 * strictly on smooth curved regions (dot(n0, n1) > cos(28°)), zero HTTP overhead.
 */
export interface SilhouetteEdgeEntry {
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
  mx: number; my: number; mz: number;
  n0x: number; n0y: number; n0z: number;
  n1x: number; n1y: number; n1z: number;
}

export interface SilhouetteIndex {
  entries: SilhouetteEdgeEntry[];
  buffer: Float32Array;
}

export function buildSilhouetteIndex(mesh: MeshData): SilhouetteIndex {
  const pos = mesh.positions;
  const idx = mesh.indices;
  const capTris = new Set<number>();
  // Only build silhouettes on smooth non-cap triangles
  const capFaceSet = new Set(mesh.faces.filter((f) => f.is_cap).map((f) => f.id));
  if (capFaceSet.size > 0) {
    for (const f of mesh.faces) {
      if (f.is_cap) {
        for (let t = f.first_triangle; t < f.first_triangle + f.triangle_count; t++) {
          capTris.add(t);
        }
      }
    }
  }

  const quant = (v: number) => Math.round(v * 200);
  const vKey = (vi: number) => {
    const k = vi * 3;
    return `${quant(pos[k])},${quant(pos[k + 1])},${quant(pos[k + 2])}`;
  };

  // Precompute vertex hash keys once
  const vCount = pos.length / 3;
  const keyByIdx = new Array<string>(vCount);
  for (let i = 0; i < vCount; i++) keyByIdx[i] = vKey(i);

  interface EdgeAdj {
    ax: number; ay: number; az: number;
    bx: number; by: number; bz: number;
    n0x: number; n0y: number; n0z: number;
    n1x?: number; n1y?: number; n1z?: number;
    count: number;
  }
  const edgeMap = new Map<string, EdgeAdj>();
  const triCount = idx.length / 3;
  for (let t = 0; t < triCount; t++) {
    if (capTris.has(t)) continue;
    const i0 = idx[t * 3];
    const i1 = idx[t * 3 + 1];
    const i2 = idx[t * 3 + 2];
    const p0x = pos[i0 * 3], p0y = pos[i0 * 3 + 1], p0z = pos[i0 * 3 + 2];
    const p1x = pos[i1 * 3], p1y = pos[i1 * 3 + 1], p1z = pos[i1 * 3 + 2];
    const p2x = pos[i2 * 3], p2y = pos[i2 * 3 + 1], p2z = pos[i2 * 3 + 2];
    const e1x = p1x - p0x, e1y = p1y - p0y, e1z = p1z - p0z;
    const e2x = p2x - p0x, e2y = p2y - p0y, e2z = p2z - p0z;
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const nl = Math.hypot(nx, ny, nz);
    if (nl < 1e-8) continue;
    nx /= nl; ny /= nl; nz /= nl;

    const verts: Array<[number, number, number, number, string]> = [
      [i0, p0x, p0y, p0z, keyByIdx[i0]],
      [i1, p1x, p1y, p1z, keyByIdx[i1]],
      [i2, p2x, p2y, p2z, keyByIdx[i2]],
    ];
    for (let e = 0; e < 3; e++) {
      const a = verts[e];
      const b = verts[(e + 1) % 3];
      if (a[4] === b[4]) continue;
      const k = a[4] < b[4] ? `${a[4]}|${b[4]}` : `${b[4]}|${a[4]}`;
      const existing = edgeMap.get(k);
      if (!existing) {
        edgeMap.set(k, {
          ax: a[1], ay: a[2], az: a[3],
          bx: b[1], by: b[2], bz: b[3],
          n0x: nx, n0y: ny, n0z: nz,
          count: 1,
        });
      } else if (existing.count === 1) {
        existing.n1x = nx; existing.n1y = ny; existing.n1z = nz;
        existing.count = 2;
      } else {
        existing.count++;
      }
    }
  }

  // Keep smooth curved edges only (cos(28°) ≈ 0.883): real sharp creases are already rendered by OCCT B-Rep!
  const entries: SilhouetteEdgeEntry[] = [];
  for (const e of edgeMap.values()) {
    if (e.count !== 2 || e.n1x === undefined || e.n1y === undefined || e.n1z === undefined) continue;
    const d = e.n0x * e.n1x + e.n0y * e.n1y + e.n0z * e.n1z;
    if (d < 0.883 || d > 0.99998) continue;
    entries.push({
      ax: e.ax, ay: e.ay, az: e.az,
      bx: e.bx, by: e.by, bz: e.bz,
      mx: 0.5 * (e.ax + e.bx),
      my: 0.5 * (e.ay + e.by),
      mz: 0.5 * (e.az + e.bz),
      n0x: e.n0x, n0y: e.n0y, n0z: e.n0z,
      n1x: e.n1x, n1y: e.n1y, n1z: e.n1z,
    });
  }

  return {
    entries,
    buffer: new Float32Array(Math.max(6, entries.length * 6)),
  };
}

/**
 * Evaluates view-dependent silhouette segments (n0·v and n1·v have opposite signs).
 * Returns the number of silhouette segments written into index.buffer.
 */
export function evaluateMeshSilhouetteSegments(
  index: SilhouetteIndex,
  camPos: THREE.Vector3,
  camViewDirToScene: THREE.Vector3,
  isOrtho: boolean
): number {
  const { entries, buffer } = index;
  const cx = camPos.x, cy = camPos.y, cz = camPos.z;
  const odx = -camViewDirToScene.x;
  const ody = -camViewDirToScene.y;
  const odz = -camViewDirToScene.z;

  let k = 0;
  let segs = 0;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    let vx: number, vy: number, vz: number;
    if (isOrtho) {
      vx = odx; vy = ody; vz = odz;
    } else {
      vx = cx - e.mx; vy = cy - e.my; vz = cz - e.mz;
    }
    const f0 = e.n0x * vx + e.n0y * vy + e.n0z * vz;
    const f1 = e.n1x * vx + e.n1y * vy + e.n1z * vz;
    if ((f0 >= 0 && f1 <= 0) || (f0 <= 0 && f1 >= 0)) {
      if (Math.abs(f0) + Math.abs(f1) < 1e-8) continue;
      buffer[k++] = e.ax; buffer[k++] = e.ay; buffer[k++] = e.az;
      buffer[k++] = e.bx; buffer[k++] = e.by; buffer[k++] = e.bz;
      segs++;
    }
  }
  return segs;
}
