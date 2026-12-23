import type {
  CrossViewCheckItem,
  CrossViewValidationResult,
  FeatureCoherenceRecord,
  FeatureCoherenceState,
  FeatureRecord,
  OppositeViewPairReport,
  RuleDiagnosticRecord,
  TeachingFrame,
  Vec2,
  Vec3,
  ViewKind,
  WireView,
} from './types.ts';
import type { ProjectionTolerances } from './tolerances.ts';
import { deriveTolerances } from './tolerances.ts';
import { cross3, dot3, norm3, sub3 } from './frames.ts';
import {
  validateCrossViewConsistencyV3,
  type Feature3DDescriptor,
  type StandardViewName,
  type ViewProjectionResult,
} from './projectionV3.ts';

interface ViewSpan {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  w: number;
  h: number;
}

export function physicalGeometryBounds(view: WireView): ViewSpan | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let hasPts = false;
  for (const c of view.curves) {
    for (const [x, y] of c.points) {
      hasPts = true;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    if (c.primitive?.type === 'circle') {
      hasPts = true;
      const [cx, cy] = c.primitive.center;
      const r = c.primitive.radius;
      if (cx - r < minX) minX = cx - r;
      if (cx + r > maxX) maxX = cx + r;
      if (cy - r < minY) minY = cy - r;
      if (cy + r > maxY) maxY = cy + r;
    }
  }
  if (!hasPts) return null;
  return {
    minX,
    maxX,
    minY,
    maxY,
    w: maxX - minX,
    h: maxY - minY,
  };
}

function proj2d(p: Vec3, view: WireView): Vec2 {
  const d = sub3(p, view.frame.origin);
  return [dot3(d, view.frame.right), dot3(d, view.frame.up)];
}

/**
 * R030, R031, R048: Validates right-handed view chirality, cross-view dimensional spans,
 * and projected feature alignment consistency across all canonical orthographic views (M23, G20).
 */
export function validateCrossViewConsistency(
  views: WireView[],
  _tf?: TeachingFrame,
  tol: ProjectionTolerances = deriveTolerances('mm', 0.08, 1),
  features: FeatureRecord[] = []
): CrossViewValidationResult {
  const byName = new Map<string, WireView>();
  const spans = new Map<string, ViewSpan>();
  const checks: CrossViewCheckItem[] = [];
  const diagnostics: RuleDiagnosticRecord[] = [];

  for (const v of views) {
    if (v.section) continue;
    byName.set(v.name, v);
    const sp = physicalGeometryBounds(v);
    if (sp) spans.set(v.name, sp);

    // M23 / G20: Check right-handed orthonormal frame basis: dot(cross(right, up), -view_direction) === +1
    const c = cross3(v.frame.right, v.frame.up);
    const chirality = dot3(c, [-v.frame.view_direction[0], -v.frame.view_direction[1], -v.frame.view_direction[2]]);
    const lenR = norm3(v.frame.right);
    const lenU = norm3(v.frame.up);
    const lenD = norm3(v.frame.view_direction);
    const orthoErr = Math.max(
      Math.abs(dot3(v.frame.right, v.frame.up)),
      Math.abs(dot3(v.frame.right, v.frame.view_direction)),
      Math.abs(dot3(v.frame.up, v.frame.view_direction)),
      Math.abs(lenR - 1),
      Math.abs(lenU - 1),
      Math.abs(lenD - 1),
      Math.abs(chirality - 1)
    );
    const framePassed = orthoErr <= 1e-3 && chirality > 0.99;
    checks.push({
      pair: v.name,
      metric: 'right_handed_basis',
      expected: 1,
      actual: Number(chirality.toFixed(4)),
      residual: Number(orthoErr.toFixed(5)),
      tolerance: 1e-3,
      passed: framePassed,
    });
    if (!framePassed) {
      diagnostics.push({
        ruleId: 'R030',
        view: v.name,
        targetId: `${v.name}:frame_chirality`,
        operation: 'right_handed_basis_check',
        residualOrTolerance: `chirality=${chirality.toFixed(4)}, orthoErr=${orthoErr.toFixed(5)}`,
        outcome: 'FAIL',
        reason: `Sistema di vista ${v.name} non destrorso o non ortonormale`,
      });
    }
  }

  const spanTol = Math.max(0.25, tol.eps_p * 4);

  const checkSpan = (aName: string, bName: string, axisLabel: string, getA: (s: ViewSpan) => number, getB: (s: ViewSpan) => number) => {
    const sa = spans.get(aName);
    const sb = spans.get(bName);
    if (!sa || !sb) return;
    const va = getA(sa);
    const vb = getB(sb);
    const residual = Math.abs(va - vb);
    const passed = residual <= spanTol;
    const pair = `${aName}~${bName}`;
    checks.push({
      pair,
      metric: axisLabel,
      expected: Number(va.toFixed(3)),
      actual: Number(vb.toFixed(3)),
      residual: Number(residual.toFixed(4)),
      tolerance: spanTol,
      passed,
    });
    diagnostics.push({
      ruleId: 'R048',
      view: pair,
      targetId: axisLabel,
      operation: 'cross_view_span',
      residualOrTolerance: `${residual.toFixed(3)} / ${spanTol.toFixed(3)}mm`,
      outcome: passed ? 'OK' : 'FAIL',
      reason: passed
        ? `Ingombro ${axisLabel} coerente tra ${aName} e ${bName}`
        : `Disallineamento ingombro ${axisLabel} tra ${aName} (${va.toFixed(2)}) e ${bName} (${vb.toFixed(2)})`,
    });
  };

  // First-angle orthographic invariant spans:
  // FRONT/REAR = Lx x Lz, RIGHT/LEFT = Ly x Lz, TOP/BOTTOM = Lx x Ly
  checkSpan('FRONT', 'REAR', 'width_Lx', (s) => s.w, (s) => s.w);
  checkSpan('FRONT', 'REAR', 'height_Lz', (s) => s.h, (s) => s.h);
  checkSpan('FRONT', 'TOP', 'width_Lx', (s) => s.w, (s) => s.w);
  checkSpan('FRONT', 'BOTTOM', 'width_Lx', (s) => s.w, (s) => s.w);
  checkSpan('FRONT', 'RIGHT', 'height_Lz', (s) => s.h, (s) => s.h);
  checkSpan('FRONT', 'LEFT', 'height_Lz', (s) => s.h, (s) => s.h);
  checkSpan('RIGHT', 'LEFT', 'width_Ly', (s) => s.w, (s) => s.w);
  checkSpan('TOP', 'BOTTOM', 'depth_Ly', (s) => s.h, (s) => s.h);

  // Verify shared center projection alignment across FRONT~TOP, FRONT~BOTTOM, FRONT~LEFT, FRONT~RIGHT
  const frontV = byName.get('FRONT');
  const topV = byName.get('TOP');
  const bottomV = byName.get('BOTTOM');
  const rightV = byName.get('RIGHT');
  const leftV = byName.get('LEFT');

  const checkAxisCenterAlign = (vA: WireView | undefined, vB: WireView | undefined, axis: 'x' | 'y', pair: string) => {
    if (!vA || !vB) return;
    const sA = spans.get(vA.name);
    const sB = spans.get(vB.name);
    if (!sA || !sB) return;
    if (axis === 'x' && Math.abs(dot3(vA.frame.right, vB.frame.right) - 1) < 1e-4) {
      const res = Math.abs((sA.minX + sA.maxX) * 0.5 - (sB.minX + sB.maxX) * 0.5);
      checks.push({
        pair,
        metric: 'center_X_alignment',
        expected: Number(((sA.minX + sA.maxX) * 0.5).toFixed(3)),
        actual: Number(((sB.minX + sB.maxX) * 0.5).toFixed(3)),
        residual: Number(res.toFixed(4)),
        tolerance: spanTol,
        passed: res <= spanTol,
      });
    } else if (axis === 'y' && Math.abs(dot3(vA.frame.up, vB.frame.up) - 1) < 1e-4) {
      const res = Math.abs((sA.minY + sA.maxY) * 0.5 - (sB.minY + sB.maxY) * 0.5);
      checks.push({
        pair,
        metric: 'center_Y_alignment',
        expected: Number(((sA.minY + sA.maxY) * 0.5).toFixed(3)),
        actual: Number(((sB.minY + sB.maxY) * 0.5).toFixed(3)),
        residual: Number(res.toFixed(4)),
        tolerance: spanTol,
        passed: res <= spanTol,
      });
    }
  };

  checkAxisCenterAlign(frontV, topV, 'x', 'FRONT~TOP');
  checkAxisCenterAlign(frontV, bottomV, 'x', 'FRONT~BOTTOM');
  checkAxisCenterAlign(frontV, leftV, 'y', 'FRONT~LEFT');
  checkAxisCenterAlign(frontV, rightV, 'y', 'FRONT~RIGHT');

  for (const feat of features) {
    if (feat.kind !== 'cylinder' || !feat.axisPoint || !feat.axisDir || (feat.radius ?? 0) < 1.5) continue;
    if (!frontV) continue;
    const pF = proj2d(feat.axisPoint, frontV);
    if (topV && Math.abs(dot3(frontV.frame.right, topV.frame.right) - 1) < 1e-4 && Math.abs(dot3(feat.axisDir, frontV.frame.right)) < 0.1) {
      const pT = proj2d(feat.axisPoint, topV);
      const dx = Math.abs(pF[0] - pT[0]);
      checks.push({
        pair: 'FRONT~TOP',
        metric: `feature_${feat.id}_X`,
        expected: Number(pF[0].toFixed(3)),
        actual: Number(pT[0].toFixed(3)),
        residual: Number(dx.toFixed(4)),
        tolerance: spanTol,
        passed: dx <= spanTol,
      });
    }
    if (leftV && Math.abs(dot3(frontV.frame.up, leftV.frame.up) - 1) < 1e-4 && Math.abs(dot3(feat.axisDir, frontV.frame.up)) < 0.1) {
      const pL = proj2d(feat.axisPoint, leftV);
      const dy = Math.abs(pF[1] - pL[1]);
      checks.push({
        pair: 'FRONT~LEFT',
        metric: `feature_${feat.id}_Y`,
        expected: Number(pF[1].toFixed(3)),
        actual: Number(pL[1].toFixed(3)),
        residual: Number(dy.toFixed(4)),
        tolerance: spanTol,
        passed: dy <= spanTol,
      });
    }
  }

  // v3 §6: Verify 3D feature provenance referenced by view curves + opposite-view bbox consistency
  if (features.length > 0) {
    const knownFeatureIds = new Set(features.map((f) => f.id));
    for (const v of views) {
      if (v.section) continue;
      for (const c of v.curves) {
        const refs = c.provenance?.featureIds ?? (c.provenance?.featureId ? [c.provenance.featureId] : []);
        for (const fid of refs) {
          if (!knownFeatureIds.has(fid)) {
            checks.push({
              pair: v.name,
              metric: 'feature_3d_provenance',
              expected: 1,
              actual: 0,
              residual: 1,
              tolerance: 0,
              passed: false,
            });
            diagnostics.push({
              ruleId: 'R031',
              view: v.name,
              targetId: fid,
              operation: 'feature_3d_provenance_check',
              residualOrTolerance: `unknown_feature=${fid}`,
              outcome: 'FAIL',
              reason: `Feature 3D non riconosciuta o assente nel modello in ${v.name}:${fid}`,
            });
          }
        }
      }
    }

    const v3Views: Partial<Record<StandardViewName, ViewProjectionResult>> = {};
    const v3Features: Feature3DDescriptor[] = features.map((f) => ({
      id: f.id,
      kind:
        f.kind === 'cylinder'
          ? f.isBore
            ? 'HOLE'
            : 'CYLINDER'
          : f.kind === 'fillet'
            ? 'FILLET'
            : 'FACE',
      center: f.axisPoint ? { x: f.axisPoint[0], y: f.axisPoint[1], z: f.axisPoint[2] } : { x: 0, y: 0, z: 0 },
      radius: f.radius,
    }));
    for (const [vName, span] of spans.entries()) {
      if (
        vName === 'FRONT' ||
        vName === 'REAR' ||
        vName === 'LEFT' ||
        vName === 'RIGHT' ||
        vName === 'TOP' ||
        vName === 'BOTTOM'
      ) {
        const vw = byName.get(vName)!;
        const projFeatIds = Array.from(
          new Set(
            vw.curves.flatMap(
              (c) => c.provenance?.featureIds ?? (c.provenance?.featureId ? [c.provenance.featureId] : [])
            )
          )
        );
        v3Views[vName] = {
          view: vName,
          backendUsed: vw.quality_report?.backend === 'MESH' ? 'MESH' : 'OCCT',
          curves: [],
          draftEntities: [],
          diagnostics: [],
          featureSet: {
            view: vName,
            bbox2D: { minX: span.minX, minY: span.minY, maxX: span.maxX, maxY: span.maxY },
            projectedFeatureIds: projFeatIds,
            axesCount: vw.drafting.length,
          },
        };
      }
    }
    const v3Check = validateCrossViewConsistencyV3(v3Views, v3Features, Math.max(2.5, spanTol));
    if (!v3Check.consistent) {
      for (const w of v3Check.warnings) {
        diagnostics.push({
          ruleId: 'R048',
          view: 'CROSS_VIEW',
          targetId: 'v3_consistency',
          operation: 'cross_view_consistency_v3',
          residualOrTolerance: `tol=${Math.max(2.5, spanTol).toFixed(2)}mm`,
          outcome: 'FAIL',
          reason: w,
        });
      }
    }
  }

  // Phase 4: Opposite-view correspondence reports (FRONT↔REAR, LEFT↔RIGHT, TOP↔BOTTOM)
  const oppositeViewReports: OppositeViewPairReport[] = [];
  const oppositePairs: Array<[ViewKind, ViewKind]> = [
    ['FRONT', 'REAR'],
    ['LEFT', 'RIGHT'],
    ['TOP', 'BOTTOM'],
  ];
  for (const [vAName, vBName] of oppositePairs) {
    const vA = byName.get(vAName);
    const vB = byName.get(vBName);
    const sA = spans.get(vAName);
    const sB = spans.get(vBName);
    if (!vA || !vB || !sA || !sB) continue;
    const widthRes = Math.abs(sA.w - sB.w);
    const heightRes = Math.abs(sA.h - sB.h);
    const cxA = (sA.minX + sA.maxX) * 0.5;
    const cxB = (sB.minX + sB.maxX) * 0.5;
    const cyA = (sA.minY + sA.maxY) * 0.5;
    const cyB = (sB.minY + sB.maxY) * 0.5;
    // In opposite views, right is inverted (so mirrored X center) while up matches or mirrors
    const mirrorX = Math.abs(dot3(vA.frame.right, vB.frame.right) + 1) < 1e-3;
    const mirrorY = Math.abs(dot3(vA.frame.up, vB.frame.up) + 1) < 1e-3;
    const cxRes = Math.abs(cxA - (mirrorX ? -cxB : cxB));
    const cyRes = Math.abs(cyA - (mirrorY ? -cyB : cyB));
    const centerAligned = cxRes <= spanTol && cyRes <= spanTol;

    const featsA = new Set(
      vA.curves.flatMap((c) => c.provenance?.featureIds ?? (c.provenance?.featureId ? [c.provenance.featureId] : []))
    );
    const featsB = new Set(
      vB.curves.flatMap((c) => c.provenance?.featureIds ?? (c.provenance?.featureId ? [c.provenance.featureId] : []))
    );
    const sharedFeatureIds: string[] = [];
    const asymmetricFeatureIds: string[] = [];
    for (const fid of featsA) {
      if (featsB.has(fid)) sharedFeatureIds.push(fid);
      else asymmetricFeatureIds.push(fid);
    }
    for (const fid of featsB) {
      if (!featsA.has(fid)) asymmetricFeatureIds.push(fid);
    }
    const warnings: string[] = [];
    if (widthRes > spanTol) warnings.push(`Larghezza divergente: ${widthRes.toFixed(3)}mm`);
    if (heightRes > spanTol) warnings.push(`Altezza divergente: ${heightRes.toFixed(3)}mm`);
    if (!centerAligned) warnings.push(`Baricentro disallineato (dx=${cxRes.toFixed(3)}mm, dy=${cyRes.toFixed(3)}mm)`);

    const passed = widthRes <= spanTol && heightRes <= spanTol && centerAligned;
    oppositeViewReports.push({
      pair: `${vAName}↔${vBName}`,
      viewA: vAName,
      viewB: vBName,
      bboxWidthResidualMm: Number(widthRes.toFixed(4)),
      bboxHeightResidualMm: Number(heightRes.toFixed(4)),
      centerAligned,
      curveCountA: vA.curves.length,
      curveCountB: vB.curves.length,
      sharedFeatureIds,
      asymmetricFeatureIds,
      passed,
      warnings,
    });
  }

  // Phase 5: Explicit cross-view feature coherence states
  const featureCoherence: FeatureCoherenceRecord[] = [];
  const canonicalOrder: ViewKind[] = ['FRONT', 'REAR', 'LEFT', 'RIGHT', 'TOP', 'BOTTOM'];
  for (const feat of features) {
    for (const vName of canonicalOrder) {
      const vw = byName.get(vName);
      if (!vw) continue;
      const matched = vw.curves.filter((c) => {
        const refs = c.provenance?.featureIds ?? (c.provenance?.featureId ? [c.provenance.featureId] : []);
        return refs.includes(feat.id) || (feat.faceIds.length > 0 && c.provenance?.sourceFaceIds.some((f) => feat.faceIds.includes(f)));
      });
      let state: FeatureCoherenceState = 'GEOMETRY_NOT_PROJECTED_AS_EDGE';
      let evidence = 'Nessuna curva proiettata riconducibile alla feature in questa vista';
      if (matched.length > 0) {
        const hasVis = matched.some((c) => c.visibility === 'VISIBLE');
        const hasHid = matched.some((c) => c.visibility === 'HIDDEN');
        if (hasVis) {
          state = 'GEOMETRY_VISIBLE';
          evidence = `${matched.filter((c) => c.visibility === 'VISIBLE').length} curve visibili`;
        } else if (hasHid) {
          state = 'GEOMETRY_HIDDEN';
          evidence = `${matched.filter((c) => c.visibility === 'HIDDEN').length} curve nascoste`;
        } else {
          state = 'GEOMETRY_PRESENT';
          evidence = `${matched.length} curve presenti`;
        }
      } else if (feat.axisDir && Math.abs(dot3(feat.axisDir, vw.frame.view_direction)) > 0.99 && feat.kind === 'cylinder') {
        state = 'GEOMETRY_OCCLUDED';
        evidence = 'Asse cilindrico parallelo alla direzione di vista ma non esposto come spigolo visibile/nascosto';
      }
      featureCoherence.push({ featureId: feat.id, view: vName, state, evidence });
    }
  }

  return {
    passed: checks.every((c) => c.passed),
    checks,
    diagnostics,
    oppositeViewReports,
    featureCoherence,
  };
}
