import type { BackendKind, Bounds6, Vec3 } from './types.ts';

export interface ToleranceSpecItem {
  symbol: 'eps_p' | 'eps_theta' | 'eps_c' | 'eps_v' | 'eps_t' | 'eps_a' | 'eps_g';
  value: number;
  unit: 'mm' | 'rad' | 'paper_mm';
  origin: string;
  motivation: string;
}

export interface ProjectionTolerances {
  units: 'mm';
  backend: BackendKind;
  kernel_deflection_mm: number;
  scale: number;
  eps_p: number; // Point coincidence & endpoint matching (mm)
  eps_theta: number; // Angular tangency threshold (rad)
  eps_theta_axis: number; // Strict axis coaxiality threshold (rad)
  eps_c: number; // Curve/circle interval coincidence (mm) - strictly << 0.3 mm
  eps_v: number; // HLR visibility Z-buffer tolerance (mm)
  eps_t: number; // Topological edge/face adjacency tolerance (mm)
  eps_a: number; // Curve sampling / analytical fit deviation bound (mm)
  eps_g: number; // Graphic paper-space resolution threshold (paper_mm)
  eps_g_model: number; // Graphic epsilon converted to model mm only for styling/dash spacing
  eps_dash_paper_mm: number; // Paper-space dash phase resolution tolerance
  axis_overshoot_paper_mm: number; // Graphic axis overshoot delta (paper_mm) per R007/R043
  axis_overshoot_model_mm: number; // Model-space overshoot = axis_overshoot_paper_mm / scale
  specs: ToleranceSpecItem[];
}

export interface RecenterTransform {
  offset: Vec3;
  applied: boolean;
}

export function deriveTolerances(
  units: 'mm' = 'mm',
  kernelDeflectionMm = 0.08,
  scale = 1,
  backend: BackendKind = 'MESH',
  modelScaleMm = 100
): ProjectionTolerances {
  const defl = Number.isFinite(kernelDeflectionMm) && kernelDeflectionMm > 0 ? kernelDeflectionMm : 0.08;
  const effScale = Number.isFinite(scale) && scale > 1e-4 ? scale : 1;
  const relPrec = Math.max(1e-5, modelScaleMm * 1e-7);

  const isExactKernel = backend === 'OCCT' || backend === 'SOLIDCORE';

  // Keep eps_p and eps_c strictly << 0.3 mm across all scales so 0.3mm features are NEVER merged (R024/R045)
  const eps_p = isExactKernel
    ? Number(Math.max(0.015, Math.min(0.04, defl * 0.35 + relPrec)).toFixed(5))
    : Number(Math.max(0.025, Math.min(0.08, defl * 0.5)).toFixed(5));
  const eps_theta = isExactKernel ? 0.02 : 0.035; // ~1.15 deg for exact curves vs ~2.0 deg mesh
  const eps_theta_axis = 0.008; // ~0.46 deg for coaxiality (R037)
  const eps_c = isExactKernel
    ? Number(Math.max(0.01, Math.min(0.03, defl * 0.25 + relPrec)).toFixed(5))
    : Number(Math.max(0.025, Math.min(0.05, defl * 0.35)).toFixed(5));
  const eps_v = isExactKernel
    ? Number(Math.max(0.005, Math.min(0.025, defl * 0.2)).toFixed(5))
    : Number(Math.max(0.02, Math.min(0.045, defl * 0.32)).toFixed(5));
  const eps_t = isExactKernel ? 0.002 : 0.005;
  const eps_a = isExactKernel
    ? Number(Math.max(0.015, Math.min(0.06, defl * 0.45)).toFixed(5))
    : Number(Math.max(0.035, Math.min(0.12, defl * 0.65)).toFixed(5));
  const eps_g = 0.12;
  const eps_g_model = Number((eps_g / effScale).toFixed(5));
  const eps_dash_paper_mm = 0.05;
  const axis_overshoot_paper_mm = 2.0;
  // Linear scale invariance without model-mm hard clamp distorting scale ratios (Rev 3.0 §16)
  const axis_overshoot_model_mm = Number((axis_overshoot_paper_mm / effScale).toFixed(5));

  return {
    units,
    backend,
    kernel_deflection_mm: Number(defl.toFixed(5)),
    scale: effScale,
    eps_p,
    eps_theta,
    eps_theta_axis,
    eps_c,
    eps_v,
    eps_t,
    eps_a,
    eps_g,
    eps_g_model,
    eps_dash_paper_mm,
    axis_overshoot_paper_mm,
    axis_overshoot_model_mm,
    specs: [
      {
        symbol: 'eps_p',
        value: eps_p,
        unit: 'mm',
        origin: isExactKernel ? 'OCCT precision + 1e-7*L [0.015, 0.04]' : 'Mesh deflection * 0.5 [0.025, 0.08]',
        motivation: 'Coincidenza vertici, controllo gap topologici (R033/R034) e residuo radiale pattern (R002)',
      },
      {
        symbol: 'eps_theta',
        value: eps_theta,
        unit: 'rad',
        origin: isExactKernel ? 'Limite G1 (~1.15 deg) B-Rep' : 'Limite G1 (~2.0 deg) su mesh tessellata',
        motivation: 'Verifica continuità tangente nella ricomposizione curve (R034) e classificazione G1 (R010/R035)',
      },
      {
        symbol: 'eps_c',
        value: eps_c,
        unit: 'mm',
        origin: isExactKernel ? 'OCCT coincidence strict [0.01, 0.03]' : 'Mesh deflection * 0.35 [0.025, 0.05]',
        motivation: 'Coincidenza geometrica stretta (<< 0.3 mm) per R011/R024: conserva feature distinte a 0.3 mm',
      },
      {
        symbol: 'eps_v',
        value: eps_v,
        unit: 'mm',
        origin: isExactKernel ? 'OCCT B-Rep visibility tolerance [0.005, 0.025]' : 'Mesh HLR ray depth tolerance [0.02, 0.045]',
        motivation: 'Separazione visibilità da auto-occlusione numerica (R025/R041)',
      },
      {
        symbol: 'eps_t',
        value: eps_t,
        unit: 'mm',
        origin: 'Precisione quantizzazione topologica B-Rep',
        motivation: 'Matching adiacenza spigoli/facce B-Rep senza saldare feature distinte',
      },
      {
        symbol: 'eps_a',
        value: eps_a,
        unit: 'mm',
        origin: 'Cordalità e bound approssimazione curve/ellissi/spline',
        motivation: 'Bound esplicito per campionamento curve non analitiche (R046)',
      },
      {
        symbol: 'eps_g',
        value: eps_g,
        unit: 'paper_mm',
        origin: 'Risoluzione tipografica foglio (0.12 mm carta)',
        motivation: 'Solo per stile tratteggio e fase su carta (R004/R009/R023); mai usata per filtrare geometria CAD',
      },
    ],
  };
}

export function computeSafeRecenterOffset(bounds: Bounds6): RecenterTransform {
  const cx = (bounds[0] + bounds[3]) * 0.5;
  const cy = (bounds[1] + bounds[4]) * 0.5;
  const cz = (bounds[2] + bounds[5]) * 0.5;
  const mag = Math.hypot(cx, cy, cz);
  if (mag > 5000) {
    return { offset: [cx, cy, cz], applied: true };
  }
  return { offset: [0, 0, 0], applied: false };
}

export function verifyModelNumericSafety(bounds: Bounds6): { ok: boolean; reason?: string } {
  if (bounds.length !== 6 || !bounds.every((v) => typeof v === 'number' && Number.isFinite(v))) {
    return { ok: false, reason: 'Coordinate non finite nei bounds del modello' };
  }
  const dx = bounds[3] - bounds[0];
  const dy = bounds[4] - bounds[1];
  const dz = bounds[5] - bounds[2];
  if (dx < 0 || dy < 0 || dz < 0 || Math.max(dx, dy, dz) < 1e-6) {
    return { ok: false, reason: 'Bounds degeneri o invertiti' };
  }
  return { ok: true };
}
