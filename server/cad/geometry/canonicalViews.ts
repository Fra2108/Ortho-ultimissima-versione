import type { ViewFrame } from '../types.ts';
import type { Point2D } from './projectionEvidence.ts';

export type ProjectionConvention = 'FIRST_ANGLE' | 'THIRD_ANGLE';
export type StandardViewId = 'FRONT' | 'REAR' | 'LEFT' | 'RIGHT' | 'TOP' | 'BOTTOM';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface CanonicalViewDefinition {
  viewId: StandardViewId | string;
  origin: Vec3;
  /** Normale al piano di proiezione (versore uscente verso l'osservatore) */
  viewDirection: Vec3;
  /** Asse X sul foglio espresso nel WCS */
  sheetAxisX: Vec3;
  /** Asse Y sul foglio espresso nel WCS */
  sheetAxisY: Vec3;
  convention: ProjectionConvention;
  /** Scala fisica applicata SOLO nel Livello 3 (rendering/layout), mai alla geometria base */
  physicalScale: number;
  parentViewId?: string;
}

export const CANONICAL_STANDARD_VIEWS: Record<
  StandardViewId,
  Omit<CanonicalViewDefinition, 'convention' | 'physicalScale'>
> = {
  FRONT:  { viewId: 'FRONT',  origin: { x: 0, y: 0, z: 0 }, viewDirection: { x: 0, y: -1, z: 0 }, sheetAxisX: { x: 1, y: 0, z: 0 },  sheetAxisY: { x: 0, y: 0, z: 1 } },
  REAR:   { viewId: 'REAR',   origin: { x: 0, y: 0, z: 0 }, viewDirection: { x: 0, y: 1, z: 0 },  sheetAxisX: { x: -1, y: 0, z: 0 }, sheetAxisY: { x: 0, y: 0, z: 1 } },
  LEFT:   { viewId: 'LEFT',   origin: { x: 0, y: 0, z: 0 }, viewDirection: { x: -1, y: 0, z: 0 }, sheetAxisX: { x: 0, y: 1, z: 0 },  sheetAxisY: { x: 0, y: 0, z: 1 } },
  RIGHT:  { viewId: 'RIGHT',  origin: { x: 0, y: 0, z: 0 }, viewDirection: { x: 1, y: 0, z: 0 },  sheetAxisX: { x: 0, y: -1, z: 0 }, sheetAxisY: { x: 0, y: 0, z: 1 } },
  TOP:    { viewId: 'TOP',    origin: { x: 0, y: 0, z: 0 }, viewDirection: { x: 0, y: 0, z: -1 }, sheetAxisX: { x: 1, y: 0, z: 0 },  sheetAxisY: { x: 0, y: 1, z: 0 } },
  BOTTOM: { viewId: 'BOTTOM', origin: { x: 0, y: 0, z: 0 }, viewDirection: { x: 0, y: 0, z: 1 },  sheetAxisX: { x: 1, y: 0, z: 0 },  sheetAxisY: { x: 0, y: -1, z: 0 } },
};

export function resolveCanonicalViewDefinition(
  viewId: StandardViewId,
  convention: ProjectionConvention = 'FIRST_ANGLE',
  physicalScale = 1.0,
  parentViewId?: string
): CanonicalViewDefinition {
  const base = CANONICAL_STANDARD_VIEWS[viewId];
  return {
    viewId: base.viewId,
    origin: { ...base.origin },
    viewDirection: { ...base.viewDirection },
    sheetAxisX: { ...base.sheetAxisX },
    sheetAxisY: { ...base.sheetAxisY },
    convention,
    physicalScale: Number.isFinite(physicalScale) && physicalScale > 0 ? physicalScale : 1.0,
    ...(parentViewId ? { parentViewId } : {}),
  };
}

/**
 * Converts an OrthoLab2 ViewFrame (already expressed in WCS) into a spec-compliant
 * CanonicalViewDefinition where projection scale is kept strictly at Level 3 (`physicalScale`).
 */
export function toCanonicalViewDefinitionFromFrame(
  viewId: string,
  vf: ViewFrame,
  convention: ProjectionConvention = 'FIRST_ANGLE',
  physicalScale = 1.0,
  parentViewId?: string
): CanonicalViewDefinition {
  return {
    viewId,
    origin: { x: vf.origin[0], y: vf.origin[1], z: vf.origin[2] },
    viewDirection: { x: vf.view_direction[0], y: vf.view_direction[1], z: vf.view_direction[2] },
    sheetAxisX: { x: vf.right[0], y: vf.right[1], z: vf.right[2] },
    sheetAxisY: { x: vf.up[0], y: vf.up[1], z: vf.up[2] },
    convention,
    physicalScale: Number.isFinite(physicalScale) && physicalScale > 0 ? physicalScale : 1.0,
    ...(parentViewId ? { parentViewId } : {}),
  };
}

/**
 * Validates that a view basis (sheetAxisX, sheetAxisY, viewDirection) is orthonormal.
 */
export function isCanonicalFrameOrthonormal(def: CanonicalViewDefinition, tol = 1e-6): boolean {
  const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
  const len = (a: Vec3) => Math.hypot(a.x, a.y, a.z);
  return (
    Math.abs(len(def.sheetAxisX) - 1) <= tol &&
    Math.abs(len(def.sheetAxisY) - 1) <= tol &&
    Math.abs(len(def.viewDirection) - 1) <= tol &&
    Math.abs(dot(def.sheetAxisX, def.sheetAxisY)) <= tol &&
    Math.abs(dot(def.sheetAxisX, def.viewDirection)) <= tol &&
    Math.abs(dot(def.sheetAxisY, def.viewDirection)) <= tol
  );
}

/**
 * Projects a 3D WCS point into Level 1/2 2D view coordinates strictly at scale 1:1 (never scaled!).
 */
export function projectPointCanonical1to1(p: Vec3, def: CanonicalViewDefinition): Point2D {
  const dx = p.x - def.origin.x;
  const dy = p.y - def.origin.y;
  const dz = p.z - def.origin.z;
  return {
    x: dx * def.sheetAxisX.x + dy * def.sheetAxisX.y + dz * def.sheetAxisX.z,
    y: dx * def.sheetAxisY.x + dy * def.sheetAxisY.y + dz * def.sheetAxisY.z,
  };
}

/**
 * Applies physical paper scale strictly at Level 3 (sheet layout & rendering).
 */
export function applyPhysicalScale2D(pt: Point2D, def: CanonicalViewDefinition): Point2D {
  return {
    x: pt.x * def.physicalScale,
    y: pt.y * def.physicalScale,
  };
}
