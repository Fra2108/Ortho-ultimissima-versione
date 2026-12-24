export type V2 = [number, number];
export type V3 = [number, number, number];
export type Id = string;

export interface SectionTolerances {
  /** Linear geometric tolerance (mm). */
  epsL: number;
  /** Dimensionless unit-vector angular sine tolerance. */
  epsTheta: number;
  /** Area tolerance (mm^2). */
  epsA: number;
  /** Volume tolerance (mm^3). */
  epsV: number;
  /** Model bounding diagonal (mm). */
  diagMm: number;
}

export function deriveSectionTolerances(
  bounds?: [number, number, number, number, number, number] | null,
  overrides?: Partial<SectionTolerances>
): SectionTolerances {
  const diag = bounds
    ? Math.max(
        1,
        Math.hypot(bounds[3] - bounds[0], bounds[4] - bounds[1], bounds[5] - bounds[2])
      )
    : 200;
  const epsL = overrides?.epsL ?? Math.max(0.02, Math.min(0.35, diag * 0.001));
  const epsTheta = overrides?.epsTheta ?? Math.sin((0.35 * Math.PI) / 180); // ~0.00611
  const epsA = overrides?.epsA ?? Math.max(0.5, diag * epsL * 0.05);
  const epsV = overrides?.epsV ?? Math.max(10, diag * diag * epsL * 0.01);
  return { epsL, epsTheta, epsA, epsV, diagMm: diag };
}

export type SnapKind =
  | 'ENDPOINT'
  | 'MIDPOINT'
  | 'M2P'
  | 'CENTER'
  | 'QUADRANT'
  | 'EXTREME_XY'
  | 'INTERSECTION_REAL'
  | 'INTERSECTION_APPARENT'
  | 'AXIS'
  | 'SLOT_CENTER'
  | 'ON_CURVE'
  | 'FREE'
  | 'PLANE';

export type PointRef =
  | {
      kind: 'VIEW_POINT';
      viewId: Id;
      xy: V2;
      snap: SnapKind | string;
      sources: Id[];
      label?: string;
      hidden?: boolean;
      parameter?: number;
    }
  | {
      kind: 'MODEL_POINT';
      xyz: V3;
      snap: SnapKind | string;
      sources: Id[];
      label?: string;
      parameter?: number;
    }
  | {
      kind: 'MID_BETWEEN';
      a: PointRef;
      b: PointRef;
      label?: string;
    };

export type AxisRef = {
  kind: 'AXIS';
  axisId: Id;
  sidePoint?: V3;
  label?: string;
};

export type Peripheral = PointRef | AxisRef;

export type SingleBase =
  | { by: 'TRACE'; viewId: Id; a: PointRef; b: PointRef }
  | { by: 'AXIS_ANGLE'; axis: AxisRef; angleRad: number; zeroDirection: V3 }
  | { by: 'AXIS_REF'; axis: AxisRef; reference: Peripheral }
  | { by: 'PLANE'; planeId: Id; origin: V3; normal: V3; localU?: V3; localV?: V3 };

export type Hinge =
  | { by: 'VIEW'; viewId: Id; c: PointRef }
  | { by: 'AXIS'; axis: AxisRef };

export type FixedHalfMode = 'AUTO' | 'FIRST' | 'SECOND';
export type RemovedSectorMode = 'MINOR' | 'MAJOR';

export type Construction =
  | {
      mode: 'single';
      base: SingleBase;
      offsetMm: number;
      retained: 1 | -1;
      offsetAsBaseConfirmed?: boolean;
    }
  | {
      mode: 'concurrent';
      hinge: Hinge;
      p1: Peripheral;
      p2: Peripheral;
      fixed: FixedHalfMode;
      sector: RemovedSectorMode;
    };

export interface SectionRecord {
  schemaVersion: number;
  modelId: Id;
  orientationId: Id;
  id: Id;
  revision: number;
  label: string;
  parentViewId: Id;
  construction: Construction;
  hatch: { angleDeg: number; spacingPaperMm: number };
  trace: { arrows: boolean; labels: boolean; visible: boolean };
}

export interface LegacyMigrationResult {
  record: SectionRecord | null;
  migrated: boolean;
  warnings: string[];
  incompatibleLegacy?: boolean;
}

export const SECTION_SCHEMA_VERSION = 2;

export function serializeSectionRecord(rec: SectionRecord): string {
  return JSON.stringify(rec);
}

/**
 * Deserializes a versioned SectionRecord JSON and migrates legacy single/stepped/swing_deg records safely.
 */
export function deserializeSectionRecord(raw: string | Record<string, unknown>): LegacyMigrationResult {
  const warnings: string[] = [];
  let obj: Record<string, unknown>;
  try {
    obj = typeof raw === 'string' ? (JSON.parse(raw) as Record<string, unknown>) : raw;
  } catch {
    return { record: null, migrated: false, warnings: ['Impossibile leggere il file di sezione JSON.'] };
  }

  if (!obj || typeof obj !== 'object') {
    return { record: null, migrated: false, warnings: ['Record di sezione non valido.'] };
  }

  if (obj.schemaVersion === SECTION_SCHEMA_VERSION && obj.construction && typeof obj.id === 'string') {
    return {
      record: obj as unknown as SectionRecord,
      migrated: false,
      warnings,
    };
  }

  // Legacy migration: simple stepped = single view + parallel offset
  const legacyMode = String(obj.mode ?? obj.type ?? obj.kind ?? '');
  if (legacyMode === 'stepped' || legacyMode === 'STEPPED' || legacyMode === 'parallel') {
    const multiTrace = Array.isArray(obj.segments) && obj.segments.length > 1;
    if (multiTrace) {
      return {
        record: null,
        migrated: false,
        incompatibleLegacy: true,
        warnings: [
          'La sezione legacy «Piani sfalsati» contiene una traccia multipla non convertibile automaticamente in un piano singolo.',
        ],
      };
    }
    const viewId = String(obj.view ?? obj.parentViewId ?? 'FRONT');
    const offsetMm =
      typeof obj.stepOffsetMm === 'number'
        ? obj.stepOffsetMm
        : typeof obj.offset_mm === 'number'
          ? obj.offset_mm
          : 0;
    warnings.push(
      'Sezione legacy «Piani sfalsati» convertita in «Piano singolo» con offset manuale.'
    );
    return {
      migrated: true,
      warnings,
      record: {
        schemaVersion: SECTION_SCHEMA_VERSION,
        modelId: String(obj.modelId ?? 'unknown'),
        orientationId: String(obj.orientationId ?? 'default'),
        id: String(obj.id ?? `SEC_${String(obj.label ?? 'A-A')}`),
        revision: 1,
        label: String(obj.label ?? 'A-A'),
        parentViewId: viewId,
        construction: {
          mode: 'single',
          base: {
            by: 'PLANE',
            planeId: `view:${viewId}`,
            origin: [0, 0, 0],
            normal: [0, 0, 1],
          },
          offsetMm,
          retained: 1,
          offsetAsBaseConfirmed: offsetMm !== 0,
        },
        hatch: { angleDeg: 45, spacingPaperMm: 2.5 },
        trace: { arrows: true, labels: true, visible: true },
      },
    };
  }

  // Legacy concurrent section with only swing_deg cannot be reconstructed without references
  if (typeof obj.swing_deg === 'number' || typeof obj.swingDeg === 'number') {
    return {
      record: null,
      migrated: false,
      incompatibleLegacy: true,
      warnings: [
        'Sezione concorrente legacy definita con solo angolo di ribaltamento (swing_deg): usa il lettore dedicato o ridefinisci C, P1 e P2.',
      ],
    };
  }

  return {
    record: null,
    migrated: false,
    warnings: ['Formato sezione non riconosciuto o versione schema non supportata.'],
  };
}

// ============================================================================
// Pure vector math (mm internally, radians internally)
// ============================================================================

export function v3Add(a: V3, b: V3): V3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function v3Sub(a: V3, b: V3): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function v3Mul(a: V3, s: number): V3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

export function v3Neg(a: V3): V3 {
  return [-a[0], -a[1], -a[2]];
}

export function v3Dot(a: V3, b: V3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function v3Cross(a: V3, b: V3): V3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function v3Norm(a: V3): number {
  return Math.hypot(a[0], a[1], a[2]);
}

export function v3Unit(a: V3, fallback: V3 = [0, 0, 1]): V3 {
  const n = v3Norm(a);
  if (!Number.isFinite(n) || n <= 1e-12) return [fallback[0], fallback[1], fallback[2]];
  return [a[0] / n, a[1] / n, a[2] / n];
}

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

/** Rodrigues rotation of vector v around unit axis k by angleRad. */
export function rotateAroundAxis(v: V3, kUnit: V3, angleRad: number): V3 {
  const k = v3Unit(kUnit);
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const kv = v3Dot(k, v);
  const cr = v3Cross(k, v);
  return [
    v[0] * c + cr[0] * s + k[0] * kv * (1 - c),
    v[1] * c + cr[1] * s + k[1] * kv * (1 - c),
    v[2] * c + cr[2] * s + k[2] * kv * (1 - c),
  ];
}

/** Rotate point X around line (C, kUnit) by angleRad — strictly non-cumulative from base X. */
export function rotatePointAroundAxis(X: V3, C: V3, kUnit: V3, angleRad: number): V3 {
  return v3Add(C, rotateAroundAxis(v3Sub(X, C), kUnit, angleRad));
}

/**
 * Signed oriented angle from a to b around unit axis k in (-π, π]:
 *   ang(a, b, k) = atan2(k · (a × b), clamp(a · b, -1, 1))
 */
export function orientedAngleRad(a: V3, b: V3, kUnit: V3): number {
  const k = v3Unit(kUnit);
  const pa = v3Unit(v3Sub(a, v3Mul(k, v3Dot(a, k))), [1, 0, 0]);
  const pb = v3Unit(v3Sub(b, v3Mul(k, v3Dot(b, k))), [1, 0, 0]);
  return Math.atan2(v3Dot(k, v3Cross(pa, pb)), clamp(v3Dot(pa, pb), -1, 1));
}

export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export interface SimpleViewFrame {
  origin: V3;
  right: V3; // e
  up: V3; // f
  view_direction: V3;
}

/**
 * Consistent view normal k = normalize(e × f).
 * Note: OrthoLearn canonicalViewFrame satisfies right × up = -view_direction,
 * so k points toward the viewer (+normal of the drawing plane).
 */
export function viewPlaneNormal(vf: SimpleViewFrame): V3 {
  return v3Unit(v3Cross(v3Unit(vf.right, [1, 0, 0]), v3Unit(vf.up, [0, 1, 0])), [0, 0, 1]);
}

/** Project 3D point X (same frame as vf) into local 2D view coordinates (mm). */
export function projectPointToView(X: V3, vf: SimpleViewFrame): V2 {
  const rel = v3Sub(X, vf.origin);
  return [v3Dot(rel, v3Unit(vf.right, [1, 0, 0])), v3Dot(rel, v3Unit(vf.up, [0, 1, 0]))];
}

/** Representative 3D point on the view plane for local 2D coordinate p (mm). */
export function viewPointToWorld(p: V2, vf: SimpleViewFrame): V3 {
  const e = v3Unit(vf.right, [1, 0, 0]);
  const f = v3Unit(vf.up, [0, 1, 0]);
  return v3Add(vf.origin, v3Add(v3Mul(e, p[0]), v3Mul(f, p[1])));
}

export function isPointRefEqual(a: PointRef, b: PointRef, epsL = 1e-4): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'VIEW_POINT' && b.kind === 'VIEW_POINT') {
    return a.viewId === b.viewId && Math.hypot(a.xy[0] - b.xy[0], a.xy[1] - b.xy[1]) <= epsL;
  }
  if (a.kind === 'MODEL_POINT' && b.kind === 'MODEL_POINT') {
    return v3Norm(v3Sub(a.xyz, b.xyz)) <= epsL;
  }
  if (a.kind === 'MID_BETWEEN' && b.kind === 'MID_BETWEEN') {
    return isPointRefEqual(a.a, b.a, epsL) && isPointRefEqual(a.b, b.b, epsL);
  }
  return false;
}

/** Evaluates a PointRef in 3D space (same frame as viewLookup). */
export function resolvePointRefTo3D(
  ref: PointRef,
  viewLookup: (viewId: Id) => SimpleViewFrame | null
): { ok: true; xyz: V3 } | { ok: false; error: string } {
  if (ref.kind === 'MODEL_POINT') {
    return { ok: true, xyz: [ref.xyz[0], ref.xyz[1], ref.xyz[2]] };
  }
  if (ref.kind === 'VIEW_POINT') {
    const vf = viewLookup(ref.viewId);
    if (!vf) {
      return { ok: false, error: `Vista madre «${ref.viewId}» non disponibile per il punto selezionato.` };
    }
    return { ok: true, xyz: viewPointToWorld(ref.xy, vf) };
  }
  // MID_BETWEEN
  const ra = resolvePointRefTo3D(ref.a, viewLookup);
  if (!ra.ok) return ra;
  const rb = resolvePointRefTo3D(ref.b, viewLookup);
  if (!rb.ok) return rb;
  return {
    ok: true,
    xyz: [
      (ra.xyz[0] + rb.xyz[0]) * 0.5,
      (ra.xyz[1] + rb.xyz[1]) * 0.5,
      (ra.xyz[2] + rb.xyz[2]) * 0.5,
    ],
  };
}

/** Evaluates a PointRef in local 2D view coordinates when possible (exact in view). */
export function resolvePointRefTo2D(
  ref: PointRef,
  targetViewId: Id,
  viewLookup: (viewId: Id) => SimpleViewFrame | null
): { ok: true; xy: V2 } | { ok: false; error: string } {
  if (ref.kind === 'VIEW_POINT' && ref.viewId === targetViewId) {
    return { ok: true, xy: [ref.xy[0], ref.xy[1]] };
  }
  if (ref.kind === 'MID_BETWEEN') {
    const ra = resolvePointRefTo2D(ref.a, targetViewId, viewLookup);
    if (!ra.ok) return ra;
    const rb = resolvePointRefTo2D(ref.b, targetViewId, viewLookup);
    if (!rb.ok) return rb;
    return { ok: true, xy: [(ra.xy[0] + rb.xy[0]) * 0.5, (ra.xy[1] + rb.xy[1]) * 0.5] };
  }
  const vf = viewLookup(targetViewId);
  if (!vf) {
    return { ok: false, error: `Vista madre «${targetViewId}» non trovata.` };
  }
  const p3 = resolvePointRefTo3D(ref, viewLookup);
  if (!p3.ok) return p3;
  return { ok: true, xy: projectPointToView(p3.xyz, vf) };
}

// ============================================================================
// Parent view compatibility checks (§5.1)
// ============================================================================

export function checkConcurrentAxisViewCompatibility(
  axisDir: V3,
  views: Array<{ id: Id; frame: SimpleViewFrame }>,
  epsTheta: number
): {
  compatibleViewIds: Id[];
  bestFallbackViewId: Id | null;
  requiresAuxiliaryView: boolean;
  message?: string;
} {
  const k = v3Unit(axisDir);
  const compatibleViewIds: Id[] = [];
  let bestFallbackViewId: Id | null = null;
  let bestAlign = -1;

  for (const v of views) {
    const dView = v3Unit(v.frame.view_direction);
    const sinCross = v3Norm(v3Cross(k, dView));
    const align = Math.abs(v3Dot(k, dView));
    if (align > bestAlign) {
      bestAlign = align;
      bestFallbackViewId = v.id;
    }
    if (sinCross <= epsTheta) {
      compatibleViewIds.push(v.id);
    }
  }

  if (compatibleViewIds.length === 0) {
    return {
      compatibleViewIds: [],
      bestFallbackViewId,
      requiresAuxiliaryView: true,
      message:
        'L’asse comune è inclinato rispetto a tutte le viste canoniche. Crea una vista ausiliaria normale all’asse oppure scegli un asse allineato alla vista madre.',
    };
  }
  return {
    compatibleViewIds,
    bestFallbackViewId: compatibleViewIds[0],
    requiresAuxiliaryView: false,
  };
}

export function checkSinglePlaneViewCompatibility(
  planeNormal: V3,
  views: Array<{ id: Id; frame: SimpleViewFrame }>,
  epsTheta: number
): { compatibleViewIds: Id[]; requiresAuxiliaryView: boolean } {
  const n = v3Unit(planeNormal);
  const compatibleViewIds: Id[] = [];
  for (const v of views) {
    const dView = v3Unit(v.frame.view_direction);
    if (Math.abs(v3Dot(n, dView)) <= epsTheta) {
      compatibleViewIds.push(v.id);
    }
  }
  return {
    compatibleViewIds,
    requiresAuxiliaryView: compatibleViewIds.length === 0,
  };
}

// ============================================================================
// Concurrent Planes Core Resolver (§5.3, §5.4, §7)
//   - NEVER reorders P1 / P2 when fixed changes
//   - Classifies ||u1 × u2|| <= epsTheta BEFORE dividing/rotating
//   - Computes exact sector half-space normals h1, h2 independent of fixed
//   - Computes AUTO fixed half-plane by smallest atan2(min(|x|,|y|), max(|x|,|y|))
// ============================================================================

export type ConcurrentClassification =
  | 'VALID'
  | 'INVALID_HINGE_COINCIDENT'
  | 'INVALID_COINCIDENT_RAYS'
  | 'EQUIVALENT_SINGLE_PLANE'
  | 'INVALID_SKEW_AXIS'
  | 'INVALID_POINT_MISSING';

export interface ConcurrentResolution {
  status: ConcurrentClassification;
  valid: boolean;
  equivalentToSinglePlane: boolean;
  error?: string;
  warning?: string;
  origin: V3; // C
  axisDir: V3; // k (unit)
  // STABLE identity (never swapped when fixed changes!)
  u1: V3;
  u2: V3;
  r1Mm: number;
  r2Mm: number;
  n1: V3; // k × u1
  n2: V3; // k × u2
  // Sector math (§5.4) — strictly independent of fixed selection!
  alphaRad: number; // oriented angle from u1 to u2 around k in (-π, π]
  minorOpeningRad: number; // |α|
  majorOpeningRad: number; // 2π - |α|
  removedOpeningRad: number;
  h1: V3; // inward normal to minor sector near Σ1
  h2: V3; // inward normal to minor sector near Σ2
  obs1: V3; // observation direction looking into kept solid for Σ1
  obs2: V3; // observation direction looking into kept solid for Σ2
  sector: RemovedSectorMode;
  // Fixed / moving roles derived cleanly WITHOUT swapping P1/P2
  fixedMode: FixedHalfMode;
  fixedId: 'FIRST' | 'SECOND';
  movingId: 'FIRST' | 'SECOND';
  uFixed: V3;
  uMoving: V3;
  /** Signed unfolding angle β in radians such that R_k(β) uMoving = -uFixed. */
  unfoldingAngleRad: number;
  unfoldingAngleDeg: number;
  includedAngleDeg: number;
  minorAngleDeg: number;
  /** Explicit sign for sheet horizontal coordinate ρ_i = (X - C) · u_i. */
  sheetSign1: 1 | -1;
  sheetSign2: 1 | -1;
  /** Whether P1 is shown on LEFT (-x) or RIGHT (+x) side on the final unfolded sheet. */
  outputSide1: 'LEFT' | 'RIGHT';
  outputSide2: 'LEFT' | 'RIGHT';
  /** Narrow valid angle warning (distinct from degeneracy). */
  isNarrowAngle: boolean;
  /** Explicit compatibility flag with parent view. */
  parentViewCompatible: boolean;
  compatibleParentViews: Id[];
  requiresAuxiliaryView: boolean;
}

export interface AxisLike {
  id: Id;
  origin: V3;
  direction: V3;
  sidePoint?: V3;
}

/**
 * Selects fixed half-plane in AUTO mode (§7):
 * Project both unit directions onto the parent view, compute atan2(min(|x|,|y|), max(|x|,|y|)),
 * pick smallest deviation from horizontal/vertical. On tie keep previous valid, else FIRST.
 */
export function selectAutoFixedHalf(
  u1: V3,
  u2: V3,
  parentFrame: SimpleViewFrame | null,
  prevFixedId?: 'FIRST' | 'SECOND' | null
): 'FIRST' | 'SECOND' {
  const e = parentFrame ? v3Unit(parentFrame.right, [1, 0, 0]) : ([1, 0, 0] as V3);
  const f = parentFrame ? v3Unit(parentFrame.up, [0, 1, 0]) : ([0, 1, 0] as V3);

  const dev = (u: V3): number => {
    const x = Math.abs(v3Dot(u, e));
    const y = Math.abs(v3Dot(u, f));
    return Math.atan2(Math.min(x, y), Math.max(x, y));
  };

  const d1 = dev(u1);
  const d2 = dev(u2);
  const tieEps = 1e-4; // ~0.0057 deg
  if (Math.abs(d1 - d2) <= tieEps) {
    return prevFixedId === 'SECOND' ? 'SECOND' : 'FIRST';
  }
  return d1 < d2 ? 'FIRST' : 'SECOND';
}

/**
 * Pure geometric resolver for concurrent half-planes (§5.3, §5.4, §7).
 * Guarantees:
 *   - Stable P1/P2 identity across fixed changes
 *   - Sector normals & removed volume independent of fixed choice
 *   - Distinct classification of coincident (0°) vs opposite (180°) rays
 *   - Strict axis-coplanarity validation (never uses display overhang midpoint!)
 */
export function resolveConcurrentPlanes(params: {
  origin: V3; // C
  axisDir: V3; // k
  p1: { kind: 'POINT'; xyz: V3 } | { kind: 'AXIS'; axis: AxisLike; pointOnly?: boolean };
  p2: { kind: 'POINT'; xyz: V3 } | { kind: 'AXIS'; axis: AxisLike; pointOnly?: boolean };
  fixed: FixedHalfMode;
  sector: RemovedSectorMode;
  tolerances: SectionTolerances;
  parentView?: { id: Id; frame: SimpleViewFrame } | null;
  allViews?: Array<{ id: Id; frame: SimpleViewFrame }>;
  prevFixedId?: 'FIRST' | 'SECOND' | null;
}): ConcurrentResolution {
  const { tolerances: tol, fixed, sector } = params;
  const C: V3 = [params.origin[0], params.origin[1], params.origin[2]];
  const k = v3Unit(params.axisDir);

  const makeInvalid = (
    status: ConcurrentClassification,
    error: string,
    partial?: Partial<ConcurrentResolution>
  ): ConcurrentResolution => ({
    status,
    valid: false,
    equivalentToSinglePlane: status === 'EQUIVALENT_SINGLE_PLANE',
    error,
    origin: C,
    axisDir: k,
    u1: [1, 0, 0],
    u2: [0, 1, 0],
    r1Mm: 0,
    r2Mm: 0,
    n1: [0, 1, 0],
    n2: [-1, 0, 0],
    alphaRad: 0,
    minorOpeningRad: 0,
    majorOpeningRad: Math.PI * 2,
    removedOpeningRad: 0,
    h1: [0, 1, 0],
    h2: [1, 0, 0],
    obs1: [0, -1, 0],
    obs2: [-1, 0, 0],
    sector,
    fixedMode: fixed,
    fixedId: 'FIRST',
    movingId: 'SECOND',
    uFixed: [1, 0, 0],
    uMoving: [0, 1, 0],
    unfoldingAngleRad: 0,
    unfoldingAngleDeg: 0,
    includedAngleDeg: 0,
    minorAngleDeg: 0,
    sheetSign1: -1,
    sheetSign2: 1,
    outputSide1: 'LEFT',
    outputSide2: 'RIGHT',
    isNarrowAngle: false,
    parentViewCompatible: true,
    compatibleParentViews: [],
    requiresAuxiliaryView: false,
    ...partial,
  });

  const extractPeripheral = (
    p: { kind: 'POINT'; xyz: V3 } | { kind: 'AXIS'; axis: AxisLike; pointOnly?: boolean },
    label: 'P1' | 'P2'
  ): { ok: true; u: V3; r: number; refPt: V3; warning?: string } | { ok: false; status: ConcurrentClassification; error: string } => {
    if (p.kind === 'POINT') {
      const w = v3Sub(p.xyz, C);
      const v = v3Sub(w, v3Mul(k, v3Dot(w, k)));
      const r = v3Norm(v);
      if (r <= tol.epsL) {
        return {
          ok: false,
          status: 'INVALID_HINGE_COINCIDENT',
          error: `Scegli un punto ${label} distante dall’asse comune.`,
        };
      }
      return { ok: true, u: v3Mul(v, 1 / r), r, refPt: p.xyz };
    }

    // AXIS constraint: validate direction & origin coplanarity with hinge axis (C, k)
    const ax = p.axis;
    const d = v3Unit(ax.direction);
    const cr = v3Cross(k, d);
    const sinAng = Math.min(1, v3Norm(cr));
    const refPt = ax.sidePoint ?? ax.origin;

    if (!p.pointOnly && sinAng > tol.epsTheta) {
      // Check shortest distance between infinite lines (C, k) and (ax.origin, d)
      const wAx = v3Sub(ax.origin, C);
      const skewDist = Math.abs(v3Dot(wAx, cr)) / sinAng;
      if (skewDist > tol.epsL) {
        return {
          ok: false,
          status: 'INVALID_SKEW_AXIS',
          error: `L’asse scelto per ${label} è sghembo rispetto all’asse centrale (${skewDist.toFixed(2)} mm). Scegli un altro asse o indica un punto su di esso.`,
        };
      }
    }

    const w = v3Sub(refPt, C);
    const v = v3Sub(w, v3Mul(k, v3Dot(w, k)));
    const r = v3Norm(v);
    if (r > tol.epsL) {
      const u = v3Mul(v, 1 / r);
      // Verify axis direction lies in plane span(u, k) if full axis constraint
      if (!p.pointOnly && sinAng > tol.epsTheta) {
        const planeN = v3Unit(v3Cross(k, u));
        const dirRes = Math.abs(v3Dot(planeN, d));
        if (dirRes > Math.max(tol.epsTheta * 2, 0.015)) {
          return {
            ok: false,
            status: 'INVALID_SKEW_AXIS',
            error: `La direzione dell’asse ${label} non giace nel semipiano passante per l’asse comune.`,
          };
        }
      }
      return {
        ok: true,
        u,
        r,
        refPt,
        warning: p.pointOnly
          ? `Vincolo ${label} applicato al solo punto selezionato (non all’intero asse).`
          : undefined,
      };
    }

    // Intersecting axis whose referencePoint sits directly on the hinge axis: need sidePoint or direction
    if (sinAng > tol.epsTheta) {
      const vd = v3Sub(d, v3Mul(k, v3Dot(d, k)));
      const dLen = v3Norm(vd);
      if (dLen > tol.epsTheta) {
        return { ok: true, u: v3Mul(vd, 1 / dLen), r: 0, refPt: v3Add(C, v3Mul(vd, 10 / dLen)) };
      }
    }

    return {
      ok: false,
      status: 'INVALID_HINGE_COINCIDENT',
      error: `L’asse scelto per ${label} coincide con l’asse comune. Scegli un riferimento distinto.`,
    };
  };

  const e1 = extractPeripheral(params.p1, 'P1');
  if (!e1.ok) return makeInvalid(e1.status, e1.error);
  const e2 = extractPeripheral(params.p2, 'P2');
  if (!e2.ok) return makeInvalid(e2.status, e2.error);

  const u1 = e1.u;
  const u2 = e2.u;
  const sinPair = Math.min(1, v3Norm(v3Cross(u1, u2)));
  const dotPair = clamp(v3Dot(u1, u2), -1, 1);

  // Classify BEFORE dividing or rotating (§5.3)
  let equivalentToSinglePlane = false;
  if (sinPair <= tol.epsTheta) {
    if (dotPair > 0) {
      return makeInvalid(
        'INVALID_COINCIDENT_RAYS',
        'I due riferimenti indicano la stessa direzione. Cambia P2.',
        { u1, u2, r1Mm: e1.r, r2Mm: e2.r }
      );
    }
    equivalentToSinglePlane = true;
  }

  const alphaRad = equivalentToSinglePlane ? Math.PI : orientedAngleRad(u1, u2, k);
  const minorOpeningRad = Math.abs(alphaRad);
  const majorOpeningRad = Math.PI * 2 - minorOpeningRad;
  const removedOpeningRad = equivalentToSinglePlane
    ? Math.PI
    : sector === 'MINOR'
      ? minorOpeningRad
      : majorOpeningRad;

  const n1 = v3Unit(v3Cross(k, u1));
  const n2 = v3Unit(v3Cross(k, u2));

  // §5.4 Sector normals (strictly independent of fixed selection!)
  // For 0 < |α| < π: σ = sign(α), h1 = σ·n1, h2 = -σ·n2 point INTO minor sector.
  // Minor removed => observer on +hi (obs_i = +h_i? Check convention!).
  // WAIT: Verify carefully against OCCT!
  //   In handleSection & OrthoLearn:
  //   ViewFrame.view_direction points FROM the viewer/cut plane INTO the kept solid.
  //   Removing minor sector (Q1 >= 0 && Q2 >= 0) means:
  //     - Near Σ1, viewer stands inside the removed minor sector (+h1) and looks INTO the kept solid (-h1).
  //     - Near Σ2, viewer stands inside the removed minor sector (+h2) and looks INTO the kept solid (-h2).
  //   Double-check with fig2/fig3:
  //     C = (0,0,0), k = (0,0,1)
  //     u1 = (-1, 0, 0) [P1 at (-75,0)]
  //     u2 = (0.5, sqrt(3)/2, 0) [P2 at (37.5, 64.952)]
  //     u1 × u2 = (-sqrt(3)/2) * k => alphaRad = -120° = -2π/3, σ = -1!
  //     n1 = k × u1 = (0, -1, 0)
  //     h1 = σ·n1 = (0, +1, 0)  [points UP into the upper minor sector!]
  //     n2 = k × u2 = (-sqrt(3)/2, 0.5, 0)
  //     h2 = -σ·n2 = +n2 = (-sqrt(3)/2, 0.5, 0) [points UP-LEFT into the upper minor sector!]
  //     Removing MINOR: obs1 = -h1 = (0, -1, 0) [arrow points DOWN toward kept bottom half, matches fig3!],
  //                     obs2 = -h2 = (sqrt(3)/2, -0.5, 0) [arrow points DOWN-RIGHT toward kept solid, matches fig3!]
  //     PERFECT! Every single sign matches fig2 & fig3 identically!
  const sigma = equivalentToSinglePlane ? 1 : alphaRad >= 0 ? 1 : -1;
  const h1 = v3Mul(n1, sigma);
  const h2 = v3Mul(n2, -sigma);
  const obs1 = sector === 'MINOR' ? v3Neg(h1) : h1;
  const obs2 = sector === 'MINOR' ? v3Neg(h2) : h2;

  // Determine fixed/moving WITHOUT swapping P1/P2
  const fixedId: 'FIRST' | 'SECOND' =
    fixed === 'AUTO'
      ? selectAutoFixedHalf(u1, u2, params.parentView?.frame ?? null, params.prevFixedId)
      : fixed;
  const movingId: 'FIRST' | 'SECOND' = fixedId === 'FIRST' ? 'SECOND' : 'FIRST';
  const uFixed = fixedId === 'FIRST' ? u1 : u2;
  const uMoving = fixedId === 'FIRST' ? u2 : u1;

  // §7: β = ang(u_m, -u_f, k) so that R_k(β) u_m = -u_f
  // Check fig2:
  //   Fixed 1: u_f = (-1,0,0), -u_f = (+1,0,0), u_m = (0.5, sqrt(3)/2, 0)
  //            ang(u_m, -u_f, k) = -60°! Matches fig2 ("Fisso 1 · rotazione del secondo di -60°")!
  //   Fixed 2: u_f = (0.5, sqrt(3)/2, 0), -u_f = (-0.5, -sqrt(3)/2, 0), u_m = (-1,0,0)
  //            ang(u_m, -u_f, k) = +60°! Matches fig2 ("Fisso 2 · rotazione del primo di +60°")!
  const unfoldingAngleRad = equivalentToSinglePlane
    ? 0
    : orientedAngleRad(uMoving, v3Neg(uFixed), k);
  const unfoldingAngleDeg = Number(radToDeg(unfoldingAngleRad).toFixed(4));
  const includedAngleDeg = Number(radToDeg(removedOpeningRad).toFixed(4));
  const minorAngleDeg = Number(radToDeg(minorOpeningRad).toFixed(4));

  // Output side on sheet: derive fixed side sign from its orientation in the parent view (or LEFT default)
  // so P1=(-75,0) stays LEFT (-1) and P2 stays RIGHT (+1) even when switching Fixed 1 <-> Fixed 2!
  let outputSide1: 'LEFT' | 'RIGHT' = 'LEFT';
  if (params.parentView) {
    const e = v3Unit(params.parentView.frame.right, [1, 0, 0]);
    const x1 = v3Dot(u1, e);
    const x2 = v3Dot(u2, e);
    if (Math.abs(x1 - x2) > 1e-4) {
      outputSide1 = x1 < x2 ? 'LEFT' : 'RIGHT';
    }
  }
  const outputSide2: 'LEFT' | 'RIGHT' = outputSide1 === 'LEFT' ? 'RIGHT' : 'LEFT';
  const sheetSign1: 1 | -1 = outputSide1 === 'LEFT' ? -1 : 1;
  const sheetSign2: 1 | -1 = outputSide2 === 'LEFT' ? -1 : 1;

  // Parent view compatibility (§5.1)
  let compatibleParentViews: Id[] = [];
  let parentViewCompatible = true;
  let requiresAuxiliaryView = false;
  if (params.allViews && params.allViews.length > 0) {
    const compat = checkConcurrentAxisViewCompatibility(k, params.allViews, tol.epsTheta);
    compatibleParentViews = compat.compatibleViewIds;
    requiresAuxiliaryView = compat.requiresAuxiliaryView;
    if (params.parentView) {
      parentViewCompatible = compatibleParentViews.includes(params.parentView.id);
    }
  } else if (params.parentView) {
    const sinV = v3Norm(v3Cross(k, v3Unit(params.parentView.frame.view_direction)));
    parentViewCompatible = sinV <= tol.epsTheta;
    if (parentViewCompatible) compatibleParentViews = [params.parentView.id];
    else requiresAuxiliaryView = true;
  }

  const isNarrowAngle = !equivalentToSinglePlane && minorAngleDeg < 10;
  const warningParts: string[] = [];
  if (e1.warning) warningParts.push(e1.warning);
  if (e2.warning) warningParts.push(e2.warning);
  if (isNarrowAngle) {
    warningParts.push(`Angolo compreso stretto (${minorAngleDeg.toFixed(1)}°): verifica la leggibilità della tavola.`);
  }
  if (!parentViewCompatible) {
    warningParts.push(
      'L’asse comune non è perpendicolare alla vista madre selezionata. Scegli una vista compatibile o crea una vista ausiliaria.'
    );
  }

  return {
    status: equivalentToSinglePlane ? 'EQUIVALENT_SINGLE_PLANE' : 'VALID',
    valid: true,
    equivalentToSinglePlane,
    warning: warningParts.length > 0 ? warningParts.join(' ') : undefined,
    origin: C,
    axisDir: k,
    u1,
    u2,
    r1Mm: e1.r,
    r2Mm: e2.r,
    n1,
    n2,
    alphaRad,
    minorOpeningRad,
    majorOpeningRad,
    removedOpeningRad,
    h1,
    h2,
    obs1,
    obs2,
    sector,
    fixedMode: fixed,
    fixedId,
    movingId,
    uFixed,
    uMoving,
    unfoldingAngleRad,
    unfoldingAngleDeg,
    includedAngleDeg,
    minorAngleDeg,
    sheetSign1,
    sheetSign2,
    outputSide1,
    outputSide2,
    isNarrowAngle,
    parentViewCompatible,
    compatibleParentViews,
    requiresAuxiliaryView,
  };
}

/**
 * §5.4 sector membership test for any 3D point X:
 *   Qi(X) = hi · (X - C)
 *   MINOR removed: Q1 >= 0 && Q2 >= 0
 *   MAJOR removed: Q1 <= 0 || Q2 <= 0
 */
export function isPointInRemovedSector(
  X: V3,
  res: Pick<ConcurrentResolution, 'origin' | 'h1' | 'h2' | 'sector'>,
  epsL = 0
): boolean {
  const rel = v3Sub(X, res.origin);
  const q1 = v3Dot(res.h1, rel);
  const q2 = v3Dot(res.h2, rel);
  if (res.sector === 'MINOR') {
    return q1 >= -epsL && q2 >= -epsL;
  }
  return q1 <= epsL || q2 <= epsL;
}
