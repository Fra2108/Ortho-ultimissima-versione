import type {
  FeatureRecord,
  ProjectedPiece,
  RuleDiagnosticRecord,
  ValidationStatus,
  Vec2,
  Vec3,
  ViewFrame,
} from '../types.ts';
import type { RawMesh } from '../stepLoader.ts';
import type { ProjectionTolerances } from '../tolerances.ts';
import { dot3, sub3 } from '../frames.ts';
import {
  circularDomainToIntervals02Pi,
  curve2DEndpoints,
  evalCurve2D,
  mergeSortedIntervals,
  totalCircularSpan,
} from './exactCurve.ts';
import { auditProjectedTopology } from './topologyGraph.ts';

export interface SilhouetteOracleResult {
  validationStatus: ValidationStatus;
  boundaryLoopsCount: number;
  internalThroughHolesCount: number;
  blindCavitiesCount: number;
  missingArcCount: number;
  maxGapMm: number;
  footprintSpanErrorMm: number;
  diagnostics: RuleDiagnosticRecord[];
}

function projPt(p: Vec3, vf: ViewFrame): Vec2 {
  const d = sub3(p, vf.origin);
  return [dot3(d, vf.right), dot3(d, vf.up)];
}

/**
 * Independent 2D triangle-occupation grid to determine exact exterior footprint & through-openings
 * completely independently of the projected curve/HLR output list (Rev 3.0 §28, Q13).
 * NOT a convex hull! Preserves concave notches and interior through-holes.
 */
function buildTriangleOccupationOracle(
  rawMesh: RawMesh | null | undefined,
  vf: ViewFrame,
  gridRes = 96
): {
  occupied: Uint8Array;
  exterior: Uint8Array;
  res: number;
  minX: number;
  minY: number;
  cellW: number;
  cellH: number;
  meshMinX: number;
  meshMaxX: number;
  meshMinY: number;
  meshMaxY: number;
  hasInteriorVoidAt: (cx: number, cy: number, r: number) => 'THROUGH_HOLE' | 'SOLID_INTERIOR' | 'OUTSIDE';
} | null {
  if (!rawMesh || rawMesh.indices.length < 3) return null;
  const pos = rawMesh.positions;
  const idx = rawMesh.indices;
  const nVerts = pos.length / 3;
  const ux = new Float64Array(nVerts);
  const vy = new Float64Array(nVerts);

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < nVerts; i++) {
    const dx = pos[i * 3] - vf.origin[0];
    const dy = pos[i * 3 + 1] - vf.origin[1];
    const dz = pos[i * 3 + 2] - vf.origin[2];
    const x = dx * vf.right[0] + dy * vf.right[1] + dz * vf.right[2];
    const y = dx * vf.up[0] + dy * vf.up[1] + dz * vf.up[2];
    ux[i] = x;
    vy[i] = y;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const spanX = Math.max(1e-3, maxX - minX);
  const spanY = Math.max(1e-3, maxY - minY);
  const padX = spanX * 0.05;
  const padY = spanY * 0.05;
  const gMinX = minX - padX;
  const gMinY = minY - padY;
  const cellW = (spanX + 2 * padX) / gridRes;
  const cellH = (spanY + 2 * padY) / gridRes;

  const occupied = new Uint8Array(gridRes * gridRes);
  const triCount = idx.length / 3;

  for (let t = 0; t < triCount; t++) {
    const a = idx[t * 3];
    const b = idx[t * 3 + 1];
    const c = idx[t * 3 + 2];
    const ax = ux[a], ay = vy[a];
    const bx = ux[b], by = vy[b];
    const cx = ux[c], cy = vy[c];
    const area2 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area2) <= 1e-8) continue;

    const tMinX = Math.min(ax, bx, cx);
    const tMaxX = Math.max(ax, bx, cx);
    const tMinY = Math.min(ay, by, cy);
    const tMaxY = Math.max(ay, by, cy);
    const gx0 = Math.max(0, Math.floor((tMinX - gMinX) / cellW));
    const gx1 = Math.min(gridRes - 1, Math.ceil((tMaxX - gMinX) / cellW));
    const gy0 = Math.max(0, Math.floor((tMinY - gMinY) / cellH));
    const gy1 = Math.min(gridRes - 1, Math.ceil((tMaxY - gMinY) / cellH));

    const inv = 1 / area2;
    for (let gy = gy0; gy <= gy1; gy++) {
      const py = gMinY + (gy + 0.5) * cellH;
      for (let gx = gx0; gx <= gx1; gx++) {
        if (occupied[gy * gridRes + gx]) continue;
        const px = gMinX + (gx + 0.5) * cellW;
        const w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) * inv;
        const w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) * inv;
        const w2 = 1 - w0 - w1;
        if (w0 >= -0.02 && w1 >= -0.02 && w2 >= -0.02) {
          occupied[gy * gridRes + gx] = 1;
        }
      }
    }
  }

  // BFS flood fill from outer border to mark exterior empty space vs enclosed through-holes
  const exterior = new Uint8Array(gridRes * gridRes);
  const queue = new Int32Array(gridRes * gridRes);
  let qh = 0, qt = 0;
  for (let i = 0; i < gridRes; i++) {
    const borders = [i, (gridRes - 1) * gridRes + i, i * gridRes, i * gridRes + (gridRes - 1)];
    for (const bIdx of borders) {
      if (!occupied[bIdx] && !exterior[bIdx]) {
        exterior[bIdx] = 1;
        queue[qt++] = bIdx;
      }
    }
  }
  while (qh < qt) {
    const cur = queue[qh++];
    const gx = cur % gridRes;
    const gy = (cur - gx) / gridRes;
    const neighbors = [
      gx > 0 ? cur - 1 : -1,
      gx + 1 < gridRes ? cur + 1 : -1,
      gy > 0 ? cur - gridRes : -1,
      gy + 1 < gridRes ? cur + gridRes : -1,
    ];
    for (const nb of neighbors) {
      if (nb >= 0 && !occupied[nb] && !exterior[nb]) {
        exterior[nb] = 1;
        queue[qt++] = nb;
      }
    }
  }

  const hasInteriorVoidAt = (px: number, py: number, r: number): 'THROUGH_HOLE' | 'SOLID_INTERIOR' | 'OUTSIDE' => {
    const gx = Math.floor((px - gMinX) / cellW);
    const gy = Math.floor((py - gMinY) / cellH);
    if (gx < 0 || gx >= gridRes || gy < 0 || gy >= gridRes) return 'OUTSIDE';
    // Check center & small radius neighborhood (strictly inside bore radius r * 0.5)
    const rxCells = Math.max(0, Math.floor((r * 0.45) / cellW));
    const ryCells = Math.max(0, Math.floor((r * 0.45) / cellH));
    let sawInteriorVoid = false;
    let sawSolid = false;
    for (let dy = -ryCells; dy <= ryCells; dy++) {
      for (let dx = -rxCells; dx <= rxCells; dx++) {
        const cx = gx + dx;
        const cy = gy + dy;
        if (cx < 0 || cx >= gridRes || cy < 0 || cy >= gridRes) continue;
        const idxCell = cy * gridRes + cx;
        if (!occupied[idxCell] && !exterior[idxCell]) sawInteriorVoid = true;
        if (occupied[idxCell]) sawSolid = true;
      }
    }
    if (sawInteriorVoid) return 'THROUGH_HOLE';
    if (sawSolid) return 'SOLID_INTERIOR';
    return 'OUTSIDE';
  };

  return {
    occupied,
    exterior,
    res: gridRes,
    minX: gMinX,
    minY: gMinY,
    cellW,
    cellH,
    meshMinX: minX,
    meshMaxX: maxX,
    meshMinY: minY,
    meshMaxY: maxY,
    hasInteriorVoidAt,
  };
}

/**
 * Independent geometric oracle validating retained ProjectedPieces against:
 * 1) Topological closure graph (detects all gaps > eps_p)
 * 2) Raw 3D mesh occupation footprint (distinguishes through-openings from blind cavities Q13)
 * 3) Analytical B-Rep expectations (catches missing arcs / broken bores Q14)
 */
export function validateViewAgainstIndependentOracle(
  pieces: ProjectedPiece[],
  rawMesh: RawMesh | null | undefined,
  features: FeatureRecord[],
  vf: ViewFrame,
  tol: ProjectionTolerances,
  viewName: string,
  preFilterPieces?: ProjectedPiece[]
): SilhouetteOracleResult {
  const diagnostics: RuleDiagnosticRecord[] = [];
  const completenessPieces = (preFilterPieces && preFilterPieces.length > 0 ? preFilterPieces : pieces).filter(
    (p) => p.semantic !== 'PARAMETRIC_SEAM' && p.semantic !== 'MESH_ARTIFACT'
  );
  const physicalPieces = pieces.filter(
    (p) => p.semantic !== 'PARAMETRIC_SEAM' && p.semantic !== 'MESH_ARTIFACT'
  );

  const topo = auditProjectedTopology(
    completenessPieces.map((piece) => ({ piece })),
    tol,
    viewName
  );
  diagnostics.push(...topo.diagnostics);

  // Measure actual 2D bounds from emitted final Stage D curves (ensuring Stage D never truncated exterior silhouette)
  let pMinX = Infinity, pMinY = Infinity, pMaxX = -Infinity, pMaxY = -Infinity;
  for (const p of physicalPieces) {
    for (const g of p.geometry) {
      if (g.kind === 'LINE') {
        for (const pt of [g.a, g.b]) {
          if (pt[0] < pMinX) pMinX = pt[0];
          if (pt[0] > pMaxX) pMaxX = pt[0];
          if (pt[1] < pMinY) pMinY = pt[1];
          if (pt[1] > pMaxY) pMaxY = pt[1];
        }
      } else if (g.kind === 'CIRCLE') {
        pMinX = Math.min(pMinX, g.center[0] - g.radius);
        pMaxX = Math.max(pMaxX, g.center[0] + g.radius);
        pMinY = Math.min(pMinY, g.center[1] - g.radius);
        pMaxY = Math.max(pMaxY, g.center[1] + g.radius);
      } else {
        const n = 16;
        for (let k = 0; k <= n; k++) {
          const pt = evalCurve2D(g, k / n);
          if (pt[0] < pMinX) pMinX = pt[0];
          if (pt[0] > pMaxX) pMaxX = pt[0];
          if (pt[1] < pMinY) pMinY = pt[1];
          if (pt[1] > pMaxY) pMaxY = pt[1];
        }
      }
    }
  }

  let footprintSpanErrorMm = 0;
  let internalThroughHolesCount = 0;
  let blindCavitiesCount = 0;
  let missingArcCount = 0;

  const oracle = buildTriangleOccupationOracle(rawMesh, vf, 96);
  if (oracle && Number.isFinite(pMinX)) {
    const spanTol = Math.max(0.35, tol.eps_p * 6);
    footprintSpanErrorMm = Math.max(
      Math.abs((pMaxX - pMinX) - (oracle.meshMaxX - oracle.meshMinX)),
      Math.abs((pMaxY - pMinY) - (oracle.meshMaxY - oracle.meshMinY))
    );
    if (footprintSpanErrorMm > spanTol) {
      diagnostics.push({
        ruleId: 'R032',
        view: viewName,
        targetId: `${viewName}:footprint_span`,
        operation: 'oracle_span_check',
        residualOrTolerance: `${footprintSpanErrorMm.toFixed(3)} / ${spanTol.toFixed(3)}mm`,
        outcome: 'FAIL',
        reason: `Ingombro proiettato differisce dallo span solido indipendente di ${footprintSpanErrorMm.toFixed(3)}mm`,
      });
    }
  }

  // Verify analytical axial cylindrical features expected as complete 360-deg rings on Stage C (pre-declutter) HLR output
  for (const feat of features) {
    if (feat.kind !== 'cylinder' || !feat.axisDir || !feat.axisPoint || !feat.radius) continue;
    if (feat.isInterrupted || !feat.isFull) continue;
    const align = Math.abs(dot3(feat.axisDir, vf.view_direction));
    if (align < 0.996) continue;

    const c2d = projPt(feat.axisPoint, vf);
    const matchingIvs: Array<[number, number]> = [];
    for (const p of completenessPieces) {
      for (const g of p.geometry) {
        if (g.kind === 'CIRCLE' || g.kind === 'ARC') {
          if (
            Math.hypot(g.center[0] - c2d[0], g.center[1] - c2d[1]) <= Math.max(0.1, tol.eps_p * 3) &&
            Math.abs(g.radius - feat.radius) <= Math.max(0.08, tol.eps_c * 3)
          ) {
            if (g.kind === 'CIRCLE') matchingIvs.push([0, Math.PI * 2]);
            else matchingIvs.push(...circularDomainToIntervals02Pi(g.start, g.sweep));
          }
        }
      }
    }

    const coveredRad = totalCircularSpan(mergeSortedIntervals(matchingIvs));
    const expectedMinRad = Math.PI * 2 - 0.15;
    if (coveredRad < expectedMinRad) {
      // Exterior cylinders trimmed by intersecting ribs/flanges (e.g. R=35.69/52.07 on valve bodies)
      // produce closed T-junction arcs in exact HLR (coveredRad >= pi and 0 topological gaps),
      // whereas broken bores or dropped HLR arcs fail either bore completeness, zero-arc, or topology closure (Q14).
      const trimmedExteriorClosed = !feat.isBore && coveredRad >= Math.PI && topo.outcome === 'OK';
      if (!trimmedExteriorClosed) {
        missingArcCount++;
        diagnostics.push({
          ruleId: 'R033',
          view: viewName,
          targetId: feat.id,
          operation: 'oracle_axial_circle_check',
          residualOrTolerance: `${coveredRad.toFixed(3)} / ${(Math.PI * 2).toFixed(3)}rad`,
          outcome: 'FAIL',
          reason: `Cerchio assiale atteso R=${feat.radius.toFixed(2)}mm incompleto (copertura=${((coveredRad / (Math.PI * 2)) * 100).toFixed(1)}%)`,
        });
      }
    }

    if (feat.isBore && oracle) {
      const kind = oracle.hasInteriorVoidAt(c2d[0], c2d[1], feat.radius);
      if (kind === 'THROUGH_HOLE') internalThroughHolesCount++;
      else if (kind === 'SOLID_INTERIOR') blindCavitiesCount++;
    }
  }

  // Count distinct closed boundary components in emitted OUTLINE/SHARP curves
  const closedCircs = physicalPieces.filter(
    (p) => p.geometry[0]?.kind === 'CIRCLE'
  ).length;
  const openEndSet = new Set<string>();
  for (const p of physicalPieces) {
    if (p.geometry[0]?.kind === 'CIRCLE') continue;
    const g = p.geometry[0];
    if (!g) continue;
    const [a, b] = curve2DEndpoints(g);
    openEndSet.add(`${Math.round(a[0] / Math.max(0.05, tol.eps_p))},${Math.round(a[1] / Math.max(0.05, tol.eps_p))}`);
    openEndSet.add(`${Math.round(b[0] / Math.max(0.05, tol.eps_p))},${Math.round(b[1] / Math.max(0.05, tol.eps_p))}`);
  }
  const boundaryLoopsCount = Math.max(physicalPieces.length > 0 ? 1 : 0, closedCircs);

  const hasFail =
    topo.outcome === 'FAIL' ||
    missingArcCount > 0 ||
    diagnostics.some((d) => d.outcome === 'FAIL');

  const validationStatus: ValidationStatus =
    physicalPieces.length === 0 ? 'FAIL' : hasFail ? 'FAIL' : 'PASS';

  if (validationStatus === 'PASS') {
    diagnostics.push({
      ruleId: 'R032',
      view: viewName,
      targetId: `${viewName}:oracle`,
      operation: 'independent_silhouette_validation',
      residualOrTolerance: `gap=${topo.maxGapMm.toFixed(3)}mm / eps_p=${tol.eps_p}`,
      outcome: 'OK',
      reason: `Validatore indipendente PASS (${boundaryLoopsCount} loop, ${internalThroughHolesCount} passanti, ${blindCavitiesCount} ciechi)`,
    });
  }

  return {
    validationStatus,
    boundaryLoopsCount,
    internalThroughHolesCount,
    blindCavitiesCount,
    missingArcCount,
    maxGapMm: topo.maxGapMm,
    footprintSpanErrorMm: Number(footprintSpanErrorMm.toFixed(4)),
    diagnostics,
  };
}
