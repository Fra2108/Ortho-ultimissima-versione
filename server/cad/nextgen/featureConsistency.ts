import type {
  AxialGroupRecord,
  FeatureRecord,
  PatternRecord,
  Vec2,
  WireView,
} from '../types.ts';
import type {
  FeatureConsistencyReport,
  FeatureConsistencyWarning,
} from './types.ts';
import type { FeatureOwnershipGraph } from './FeatureOwnershipGraph.ts';
import { dot3, sub3 } from '../frames.ts';

function projPt(p: [number, number, number], view: WireView): Vec2 {
  const d = sub3(p, view.frame.origin);
  return [dot3(d, view.frame.right), dot3(d, view.frame.up)];
}

/**
 * Pre-projection B-Rep sanity checks:
 * catches degenerate cylinders/cones, orphan face lists, dangling coaxial groups,
 * and malformed patterns before running HLR projections.
 */
export function validatePreProjectionFeatures(
  features: FeatureRecord[],
  axialGroups: AxialGroupRecord[],
  patterns: PatternRecord[] = []
): FeatureConsistencyWarning[] {
  const warnings: FeatureConsistencyWarning[] = [];
  const featIds = new Set(features.map((f) => f.id));

  for (const feat of features) {
    if (feat.faceIds.length === 0) {
      warnings.push({
        code: 'PRE_PROJECTION_INVALID',
        severity: 'warning',
        view: 'PRE_HLR',
        featureId: feat.id,
        featureKind: feat.kind,
        phase: 'pre',
        detail: `Feature B-Rep ${feat.id} (${feat.kind}) priva di faceIds associati`,
      });
    }
    if ((feat.kind === 'cylinder' || feat.kind === 'cone') && feat.radius !== undefined && feat.radius <= 0.05) {
      warnings.push({
        code: 'PRE_PROJECTION_INVALID',
        severity: 'warning',
        view: 'PRE_HLR',
        featureId: feat.id,
        featureKind: feat.kind,
        phase: 'pre',
        detail: `Feature cilindrica/conica ${feat.id} con raggio degenere (${feat.radius.toFixed(4)}mm)`,
      });
    }
  }

  for (const grp of axialGroups) {
    const missing = grp.featureIds.filter((id) => !featIds.has(id));
    if (missing.length > 0) {
      warnings.push({
        code: 'PRE_PROJECTION_INVALID',
        severity: 'warning',
        view: 'PRE_HLR',
        featureId: grp.id,
        featureKind: 'axial_group',
        phase: 'pre',
        detail: `Gruppo coassiale ${grp.id} referenzia feature mancanti: ${missing.join(', ')}`,
      });
    }
  }

  for (const pat of patterns) {
    if (pat.memberCenters.length < 2) {
      warnings.push({
        code: 'PATTERN_MISMATCH',
        severity: 'warning',
        view: 'PRE_HLR',
        featureId: pat.id,
        featureKind: `pattern:${pat.kind}`,
        phase: 'pre',
        detail: `Pattern ${pat.id} ha meno di 2 centri validi`,
      });
    }
    if (pat.kind === 'CIRCULAR' && (pat.radius === undefined || pat.radius <= 0.1)) {
      warnings.push({
        code: 'PATTERN_MISMATCH',
        severity: 'warning',
        view: 'PRE_HLR',
        featureId: pat.id,
        featureKind: 'pattern:CIRCULAR',
        phase: 'pre',
        detail: `Pattern circolare ${pat.id} con PCD raggio nullo/invalido`,
      });
    }
  }

  return warnings;
}

/**
 * Part 5 — Feature Consistency Engine (Pre + Post Projection):
 * Validates holes, bosses/external cylinders, flanges, circular/rectangular patterns,
 * fillets, and coaxial groups across canonical orthographic views.
 */
export function validateFeatureConsistency(
  features: FeatureRecord[],
  axialGroups: AxialGroupRecord[],
  views: WireView[],
  options: {
    patterns?: PatternRecord[];
    ownershipGraph?: FeatureOwnershipGraph;
  } = {}
): FeatureConsistencyReport {
  const patterns = options.patterns ?? views[0]?.patterns ?? [];
  const orthoViews = views.filter((v) => !v.section);

  if (features.length === 0 || orthoViews.length === 0) {
    return {
      consistent: true,
      expectedFeaturesCount: features.length,
      verifiedFeaturesCount: features.length,
      warnings: [],
      coverageRatio: 1,
      preProjectionWarningsCount: 0,
      postProjectionWarningsCount: 0,
      checkedKinds: { holes: 0, cylinders: 0, bosses: 0, flanges: 0, patterns: patterns.length, fillets: 0 },
    };
  }

  const preWarnings = validatePreProjectionFeatures(features, axialGroups, patterns);
  const warnings: FeatureConsistencyWarning[] = [...preWarnings];
  const verifiedFeatures = new Set<string>();

  // Gather featureIds explicitly referenced in view curve provenance (or ownership graph)
  const globalProvFeatures = new Set<string>();
  for (const v of orthoViews) {
    for (const c of v.curves) {
      if (c.provenance?.featureId) globalProvFeatures.add(c.provenance.featureId);
      for (const fid of c.provenance?.featureIds ?? []) globalProvFeatures.add(fid);
    }
  }
  if (options.ownershipGraph) {
    for (const feat of features) {
      const own = options.ownershipGraph.getFeatureOwnership(feat.id);
      if (own && own.curveIds.length > 0) globalProvFeatures.add(feat.id);
    }
  }

  let holesCount = 0;
  let cylindersCount = 0;
  let bossesCount = 0;
  let flangesCount = 0;
  let filletsCount = 0;

  // 1) Holes, external cylinders/bosses, and flanges with cylindrical geometry
  const cylFeatures = features.filter(
    (f) => (f.kind === 'cylinder' || f.kind === 'flange') && (f.radius ?? 0) >= 0.8 && f.axisPoint && f.axisDir
  );

  for (const feat of cylFeatures) {
    const isFlange = feat.kind === 'flange';
    const isHole = Boolean(feat.isBore);
    const isBoss = !isHole && !isFlange && feat.kind === 'cylinder';
    if (isFlange) flangesCount++;
    else if (isHole) holesCount++;
    else {
      cylindersCount++;
      if (isBoss) bossesCount++;
    }

    const pt = feat.axisPoint!;
    const dir = feat.axisDir!;
    const radius = feat.radius!;
    let matchedInAnyView = false;

    for (const v of orthoViews) {
      const cosAx = Math.abs(dot3(dir, v.frame.view_direction));
      const p2 = projPt(pt, v);

      if (cosAx >= 0.992) {
        const hasCircle = v.curves.some((c) => {
          const pr = c.primitive;
          if (!pr || (pr.type !== 'circle' && pr.type !== 'arc')) return false;
          return (
            Math.hypot(pr.center[0] - p2[0], pr.center[1] - p2[1]) <= Math.max(0.8, radius * 0.2) &&
            Math.abs(pr.radius - radius) <= Math.max(0.8, radius * 0.2)
          );
        });
        const hasCross = v.drafting.some((d) => {
          if (d.kind !== 'CENTERMARK' && d.kind !== 'CENTERLINE') return false;
          if (d.points.length !== 2) return false;
          const mx = (d.points[0][0] + d.points[1][0]) * 0.5;
          const my = (d.points[0][1] + d.points[1][1]) * 0.5;
          return Math.hypot(mx - p2[0], my - p2[1]) <= Math.max(1.2, radius * 0.4);
        });

        if (hasCircle || hasCross) {
          matchedInAnyView = true;
        } else if (v.name === 'FRONT' || v.name === 'TOP' || v.name === 'LEFT' || v.name === 'RIGHT') {
          warnings.push({
            code: isFlange ? 'FLANGE_MISMATCH' : isHole ? 'HOLE_MISMATCH' : 'CYLINDER_MISMATCH',
            severity: 'warning',
            view: v.name,
            featureId: feat.id,
            featureKind: isFlange ? 'flange' : isHole ? 'hole' : 'boss',
            phase: 'post',
            detail: `${isFlange ? 'Flangia' : isHole ? 'Foro' : 'Bosso/Cilindro'} R=${radius.toFixed(1)}mm privo di cerchio o croce assiale nella vista ${v.name}`,
          });
        }
      } else {
        const hasNearCurve = v.curves.some((c) =>
          c.points.some((q) => Math.hypot(q[0] - p2[0], q[1] - p2[1]) <= Math.max(radius * 2.2, 6.0))
        );
        if (hasNearCurve) matchedInAnyView = true;
      }
    }

    if (matchedInAnyView || globalProvFeatures.has(feat.id)) {
      verifiedFeatures.add(feat.id);
    } else {
      warnings.push({
        code: 'FEATURE_LOSS',
        severity: 'error',
        view: 'ALL',
        featureId: feat.id,
        featureKind: isFlange ? 'flange' : isHole ? 'hole' : 'cylinder',
        phase: 'post',
        detail: `Feature B-Rep ${feat.id} (R=${radius.toFixed(1)}mm) non rilevata nelle proiezioni`,
      });
    }
  }

  // 2) Flanges without explicit cylinder axis, fillets, cones, slots, ribs
  for (const feat of features) {
    if (cylFeatures.includes(feat)) continue;

    if (feat.kind === 'flange') {
      flangesCount++;
      const hasLinkedOrCurve = globalProvFeatures.has(feat.id) || orthoViews.some((v) => v.curves.length >= 4);
      if (hasLinkedOrCurve) {
        verifiedFeatures.add(feat.id);
      } else {
        warnings.push({
          code: 'FLANGE_MISMATCH',
          severity: 'warning',
          view: 'ALL',
          featureId: feat.id,
          featureKind: 'flange',
          phase: 'post',
          detail: `Flangia ${feat.id} priva di contorni collegati nelle viste`,
        });
      }
      continue;
    }

    if (feat.kind === 'fillet') {
      filletsCount++;
      const hasTangentCurve =
        globalProvFeatures.has(feat.id) ||
        orthoViews.some((v) => v.curves.some((c) => c.kind === 'TANGENT_FILLET' || c.kind === 'OUTLINE'));
      if (hasTangentCurve) {
        verifiedFeatures.add(feat.id);
      } else {
        warnings.push({
          code: 'FILLET_MISMATCH',
          severity: 'warning',
          view: 'ALL',
          featureId: feat.id,
          featureKind: 'fillet',
          phase: 'post',
          detail: `Raccordo B-Rep ${feat.id} privo di curve tangenti/contorno associate`,
        });
      }
      continue;
    }

    if (globalProvFeatures.has(feat.id) || orthoViews.some((v) => v.curves.length > 0)) {
      verifiedFeatures.add(feat.id);
    }
  }

  // 3) Bolt/Hole Pattern cross-view consistency (PCD circular + rectangular patterns)
  for (const pat of patterns) {
    if (pat.memberCenters.length < 2) continue;
    const matchedViews = orthoViews.filter((v) => {
      if (pat.kind === 'CIRCULAR' && pat.radius) {
        const hasPcd = v.drafting.some(
          (d) =>
            d.kind === 'PITCH_CIRCLE' &&
            d.primitive?.type === 'circle' &&
            Math.abs(d.primitive.radius - pat.radius!) <= Math.max(0.8, pat.radius! * 0.08)
        );
        if (hasPcd) return true;
      }
      const centerHits = pat.memberCenters.filter((mc) =>
        v.curves.some(
          (c) =>
            (c.primitive?.type === 'circle' || c.primitive?.type === 'arc') &&
            Math.hypot(c.primitive.center[0] - mc[0], c.primitive.center[1] - mc[1]) <= 1.0
        )
      ).length;
      return centerHits >= Math.min(2, pat.memberCenters.length);
    });

    if (matchedViews.length === 0) {
      warnings.push({
        code: 'PATTERN_MISMATCH',
        severity: 'warning',
        view: 'ALL',
        featureId: pat.id,
        featureKind: `pattern:${pat.kind}`,
        phase: 'post',
        detail: `Pattern ${pat.kind} (${pat.memberCenters.length} elementi) non riscontrato nelle viste ortogonali`,
      });
    }
  }

  // 4) Coaxial group integrity
  for (const grp of axialGroups) {
    if (grp.physicalCount > 0 && orthoViews.every((v) => !v.drafting.some((d) => d.axialGroupId === grp.id))) {
      const hasSig = grp.featureIds.some((fid) => {
        const f = features.find((ff) => ff.id === fid);
        return (f?.radius ?? 0) >= 2.0;
      });
      if (hasSig) {
        warnings.push({
          code: 'CYLINDER_MISMATCH',
          severity: 'warning',
          view: 'ALL',
          featureId: grp.id,
          featureKind: 'axial_group',
          phase: 'post',
          detail: `Gruppo coassiale ${grp.id} (${grp.physicalCount} elementi) senza asse collegato`,
        });
      }
    }
  }

  const expectedCount = features.length;
  const verifiedCount = verifiedFeatures.size;
  const coverageRatio = expectedCount > 0 ? Math.min(1, verifiedCount / expectedCount) : 1;
  const preProjectionWarningsCount = warnings.filter((w) => w.phase === 'pre').length;
  const postProjectionWarningsCount = warnings.length - preProjectionWarningsCount;

  return {
    consistent: !warnings.some((w) => w.severity === 'error'),
    expectedFeaturesCount: expectedCount,
    verifiedFeaturesCount: verifiedCount,
    warnings,
    coverageRatio: Number(coverageRatio.toFixed(4)),
    preProjectionWarningsCount,
    postProjectionWarningsCount,
    checkedKinds: {
      holes: holesCount,
      cylinders: cylindersCount,
      bosses: bossesCount,
      flanges: flangesCount,
      patterns: patterns.length,
      fillets: filletsCount,
    },
  };
}
