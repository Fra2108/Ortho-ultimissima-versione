import * as THREE from 'three';
import type { Bounds6, CameraPreset, Vec3 } from '../types';

export interface BoundsMetrics {
  min: Vec3;
  max: Vec3;
  center: Vec3;
  size: Vec3;
  diag: number;
  maxExtent: number;
}

export interface CameraFitPose {
  position: Vec3;
  target: Vec3;
  up: Vec3;
  dist: number;
  orthoHalfHeight: number;
}

export interface DimensionCallout3D {
  axis: 'X' | 'Y' | 'Z';
  valueMm: number;
  label: string;
  p0: Vec3;
  p1: Vec3;
  extDir: Vec3;
  offsetMm: number;
  dimStart: Vec3;
  dimEnd: Vec3;
  labelPos: Vec3;
}

export function computeBoundsMetrics(bounds: Bounds6): BoundsMetrics {
  const min: Vec3 = [bounds[0], bounds[1], bounds[2]];
  const max: Vec3 = [bounds[3], bounds[4], bounds[5]];
  const dx = Math.max(0, max[0] - min[0]);
  const dy = Math.max(0, max[1] - min[1]);
  const dz = Math.max(0, max[2] - min[2]);
  const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const diag = Math.max(10, Math.hypot(dx, dy, dz));
  const maxExtent = Math.max(10, dx, dy, dz);
  return {
    min,
    max,
    center,
    size: [dx, dy, dz],
    diag,
    maxExtent,
  };
}

export function formatDimensionMm(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0 mm';
  const rounded = Math.round(value);
  if (Math.abs(value - rounded) < 0.05) {
    return `${rounded} mm`;
  }
  return `${Number(value.toFixed(1))} mm`;
}

export function chooseGridStep(maxExtent: number): number {
  const safe = Math.max(10, maxExtent);
  const raw = safe / 8;
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500];
  for (const s of steps) {
    if (s >= raw) return s;
  }
  return 500;
}

/**
 * Computes camera distance so a bounding box fits cleanly inside ~68% of the viewport
 * across both wide and tall aspect ratios without clipping or feeling tiny.
 */
export function computeTightCameraFit(
  size: Vec3,
  aspect: number,
  fovDeg: number,
  fillRatio = 0.68
): { dist: number; orthoHalfHeight: number } {
  const safeAspect = Math.max(0.25, aspect);
  const halfFovRad = THREE.MathUtils.degToRad(fovDeg * 0.5);
  const tanHalfV = Math.max(0.1, Math.tan(halfFovRad));
  const tanHalfH = tanHalfV * safeAspect;

  const diag = Math.max(10, Math.hypot(size[0], size[1], size[2]));
  const radius = diag * 0.5;
  const distV = radius / (tanHalfV * fillRatio);
  const distH = radius / (tanHalfH * fillRatio);
  const dist = Math.max(distV, distH, 35);
  const orthoHalfHeight = Math.max(radius / fillRatio, (diag * 0.5) / (safeAspect * fillRatio));

  return { dist, orthoHalfHeight };
}

export function computePresetPose(
  preset: CameraPreset | 'reset' | 'box',
  bounds: Bounds6,
  aspect: number,
  fovDeg = 36
): CameraFitPose {
  const metrics = computeBoundsMetrics(bounds);
  const [cx, cy, cz] = metrics.center;
  const [dx, dy, dz] = metrics.size;

  let dir: Vec3 = [0.76, 0.56, 0.84];
  let up: Vec3 = [0, 1, 0];
  let projW = metrics.diag;
  let projH = metrics.diag;

  switch (preset) {
    case 'isometric':
    case 'reset':
      dir = [0.76, 0.56, 0.84];
      projW = Math.hypot(dx, dz) * 0.92;
      projH = dy * 0.82 + Math.hypot(dx, dz) * 0.44;
      break;
    case 'box':
      dir = [0.58, 0.44, 1.05];
      projW = Math.hypot(dx, dz) * 1.45;
      projH = (dy + Math.max(dx, dz)) * 1.05;
      break;
    case 'front':
      dir = [0, 0, 1];
      projW = dx;
      projH = dy;
      break;
    case 'rear':
      dir = [0, 0, -1];
      projW = dx;
      projH = dy;
      break;
    case 'top':
      dir = [0, 1, 0.0001];
      up = [0, 0, -1];
      projW = dx;
      projH = dz;
      break;
    case 'bottom':
      dir = [0, -1, 0.0001];
      up = [0, 0, 1];
      projW = dx;
      projH = dz;
      break;
    case 'right':
      dir = [1, 0, 0];
      projW = dz;
      projH = dy;
      break;
    case 'left':
      dir = [-1, 0, 0];
      projW = dz;
      projH = dy;
      break;
  }

  const dirLen = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  const nx = dir[0] / dirLen;
  const ny = dir[1] / dirLen;
  const nz = dir[2] / dirLen;

  const safeAspect = Math.max(0.25, aspect);
  const halfFovRad = THREE.MathUtils.degToRad(fovDeg * 0.5);
  const tanHalfV = Math.max(0.1, Math.tan(halfFovRad));
  const tanHalfH = tanHalfV * safeAspect;
  const fill = preset === 'box' ? 0.50 : preset === 'isometric' || preset === 'reset' ? 0.56 : 0.62;

  const effH = Math.max(10, projH);
  const effW = Math.max(10, projW);
  const distV = (effH * 0.5) / (tanHalfV * fill);
  const distH = (effW * 0.5) / (tanHalfH * fill);
  const dist = Math.max(distV, distH, metrics.diag * 1.32);

  const orthoHalfHeight = Math.max(
    (effH * 0.5) / fill,
    (effW * 0.5) / (safeAspect * fill),
    metrics.diag * 0.48
  );

  return {
    position: [cx + nx * dist, cy + ny * dist, cz + nz * dist],
    target: [cx, cy, cz],
    up,
    dist,
    orthoHalfHeight,
  };
}

/**
 * Computes non-overlapping 3D overall bounding-box dimension callouts (X, Y, Z)
 * along outer edges facing the default isometric camera.
 */
export function computeDimensionCallouts(bounds: Bounds6): DimensionCallout3D[] {
  const m = computeBoundsMetrics(bounds);
  const [minX, minY, minZ] = m.min;
  const [maxX, maxY, maxZ] = m.max;
  const [dx, dy, dz] = m.size;
  const offsetMm = Math.max(6, Math.min(20, m.maxExtent * 0.10));

  const callouts: DimensionCallout3D[] = [];

  if (dx > 0.05) {
    const dimStart: Vec3 = [minX, minY, maxZ + offsetMm];
    const dimEnd: Vec3 = [maxX, minY, maxZ + offsetMm];
    callouts.push({
      axis: 'X',
      valueMm: dx,
      label: formatDimensionMm(dx),
      p0: [minX, minY, maxZ],
      p1: [maxX, minY, maxZ],
      extDir: [0, 0, 1],
      offsetMm,
      dimStart,
      dimEnd,
      labelPos: [(dimStart[0] + dimEnd[0]) / 2, minY, maxZ + offsetMm * 1.18],
    });
  }

  if (dz > 0.05) {
    const dimStart: Vec3 = [maxX + offsetMm, minY, maxZ];
    const dimEnd: Vec3 = [maxX + offsetMm, minY, minZ];
    callouts.push({
      axis: 'Z',
      valueMm: dz,
      label: formatDimensionMm(dz),
      p0: [maxX, minY, maxZ],
      p1: [maxX, minY, minZ],
      extDir: [1, 0, 0],
      offsetMm,
      dimStart,
      dimEnd,
      labelPos: [maxX + offsetMm * 1.18, minY, (dimStart[2] + dimEnd[2]) / 2],
    });
  }

  if (dy > 0.05) {
    const dimStart: Vec3 = [minX - offsetMm, minY, maxZ];
    const dimEnd: Vec3 = [minX - offsetMm, maxY, maxZ];
    callouts.push({
      axis: 'Y',
      valueMm: dy,
      label: formatDimensionMm(dy),
      p0: [minX, minY, maxZ],
      p1: [minX, maxY, maxZ],
      extDir: [-1, 0, 0],
      offsetMm,
      dimStart,
      dimEnd,
      labelPos: [minX - offsetMm * 1.28, (dimStart[1] + dimEnd[1]) / 2, maxZ],
    });
  }

  return callouts;
}

export function createStudioBackdropTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(256, 210, 40, 256, 256, 440);
    grad.addColorStop(0, '#f4f8fc');
    grad.addColorStop(0.55, '#edf3f9');
    grad.addColorStop(1, '#e5edf6');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 256);
    const grad = ctx.createRadialGradient(128, 128, 18, 128, 128, 124);
    grad.addColorStop(0, 'rgba(20, 44, 72, 0.20)');
    grad.addColorStop(0.45, 'rgba(20, 44, 72, 0.10)');
    grad.addColorStop(0.8, 'rgba(20, 44, 72, 0.02)');
    grad.addColorStop(1, 'rgba(20, 44, 72, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createCapHatchTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#c4e1fa';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = 'rgba(15, 48, 84, 0.34)';
    ctx.lineWidth = 3.5;
    for (let offset = -128; offset <= 256; offset += 24) {
      ctx.beginPath();
      ctx.moveTo(offset, 0);
      ctx.lineTo(offset + 128, 128);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function computePlanarCapUVs(
  positions: number[],
  indices: number[],
  firstTri: number,
  triCount: number
): Float32Array {
  const count = positions.length / 3;
  const uvs = new Float32Array(count * 2);
  if (triCount <= 0) return uvs;

  const i0 = indices[firstTri * 3];
  const i1 = indices[firstTri * 3 + 1];
  const i2 = indices[firstTri * 3 + 2];
  const ax = positions[i0 * 3];
  const ay = positions[i0 * 3 + 1];
  const az = positions[i0 * 3 + 2];
  const e1x = positions[i1 * 3] - ax;
  const e1y = positions[i1 * 3 + 1] - ay;
  const e1z = positions[i1 * 3 + 2] - az;
  const e2x = positions[i2 * 3] - ax;
  const e2y = positions[i2 * 3 + 1] - ay;
  const e2z = positions[i2 * 3 + 2] - az;

  let nx = e1y * e2z - e1z * e2y;
  let ny = e1z * e2x - e1x * e2z;
  let nz = e1x * e2y - e1y * e2x;
  const nLen = Math.hypot(nx, ny, nz) || 1;
  nx /= nLen;
  ny /= nLen;
  nz /= nLen;

  // Pick stable tangent basis on cap plane scaled by 14mm hatch period
  const refX = Math.abs(ny) < 0.9 ? 0 : 1;
  const refY = Math.abs(ny) < 0.9 ? 1 : 0;
  const refZ = 0;

  let tx = refY * nz - refZ * ny;
  let ty = refZ * nx - refX * nz;
  let tz = refX * ny - refY * nx;
  const tLen = Math.hypot(tx, ty, tz) || 1;
  tx /= tLen;
  ty /= tLen;
  tz /= tLen;

  const bx = ny * tz - nz * ty;
  const by = nz * tx - nx * tz;
  const bz = nx * ty - ny * tx;

  const scale = 1 / 14;
  for (let v = 0; v < count; v++) {
    const px = positions[v * 3];
    const py = positions[v * 3 + 1];
    const pz = positions[v * 3 + 2];
    uvs[v * 2] = (px * tx + py * ty + pz * tz) * scale;
    uvs[v * 2 + 1] = (px * bx + py * by + pz * bz) * scale;
  }
  return uvs;
}

export function createCrispLabelSprite(
  text: string,
  options: {
    color?: string;
    fontPx?: number;
    worldHeight?: number;
    maxAnisotropy?: number;
    haloColor?: string;
    bgFill?: string;
    borderColor?: string;
  } = {}
): THREE.Sprite {
  const {
    color = '#16456b',
    fontPx = 42,
    worldHeight = 7,
    maxAnisotropy = 4,
    haloColor = 'rgba(235, 242, 249, 0.94)',
    bgFill,
    borderColor,
  } = options;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = `800 ${fontPx}px "Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (bgFill) {
      const metrics = ctx.measureText(text);
      const pillW = Math.min(488, Math.max(120, metrics.width + 52));
      const pillH = 74;
      const rx = (512 - pillW) / 2;
      const ry = (128 - pillH) / 2;
      ctx.fillStyle = bgFill;
      ctx.beginPath();
      ctx.roundRect(rx, ry, pillW, pillH, 14);
      ctx.fill();
      if (borderColor) {
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    } else {
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.strokeStyle = haloColor;
      ctx.lineWidth = 11;
      ctx.strokeText(text, 256, 66);
    }

    ctx.fillStyle = color;
    ctx.fillText(text, 256, 66);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  tex.needsUpdate = true;

  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(worldHeight * 4, worldHeight, 1);
  sprite.renderOrder = 20;
  return sprite;
}

export function buildTechnicalFloorGroup(
  bounds: Bounds6,
  maxAnisotropy: number
): THREE.Group {
  const group = new THREE.Group();
  const m = computeBoundsMetrics(bounds);
  const step = chooseGridStep(m.maxExtent);
  const targetHalf = Math.max(m.maxExtent * 0.92, step * 5);
  const cellsPerHalf = Math.max(4, Math.ceil(targetHalf / step));
  const halfSize = cellsPerHalf * step;

  const floorY = m.min[1] - 0.18;
  const cx = m.center[0];
  const cz = m.center[2];

  // Soft contact grounding shadow under the part footprint (single lightweight quad)
  const shadowW = Math.max(20, m.size[0] * 1.48);
  const shadowD = Math.max(20, m.size[2] * 1.48);
  const shadowGeo = new THREE.PlaneGeometry(shadowW, shadowD);
  const shadowTex = createContactShadowTexture();
  shadowTex.anisotropy = Math.min(4, maxAnisotropy);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
  });
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.set(cx, floorY - 0.02, cz);
  group.add(shadowMesh);

  // Crisp minor/major grid lines
  const minorVerts: number[] = [];
  const majorVerts: number[] = [];
  const majorEvery = 4;

  for (let i = -cellsPerHalf; i <= cellsPerHalf; i++) {
    const offset = i * step;
    const isMajor = i === -cellsPerHalf || i === cellsPerHalf || i % majorEvery === 0;
    const target = isMajor ? majorVerts : minorVerts;

    target.push(cx + offset, floorY, cz - halfSize, cx + offset, floorY, cz + halfSize);
    target.push(cx - halfSize, floorY, cz + offset, cx + halfSize, floorY, cz + offset);
  }

  if (minorVerts.length > 0) {
    const gMinor = new THREE.BufferGeometry();
    gMinor.setAttribute('position', new THREE.Float32BufferAttribute(minorVerts, 3));
    group.add(
      new THREE.LineSegments(
        gMinor,
        new THREE.LineBasicMaterial({ color: 0xcbd8e6, transparent: true, opacity: 0.72 })
      )
    );
  }

  if (majorVerts.length > 0) {
    const gMajor = new THREE.BufferGeometry();
    gMajor.setAttribute('position', new THREE.Float32BufferAttribute(majorVerts, 3));
    group.add(
      new THREE.LineSegments(
        gMajor,
        new THREE.LineBasicMaterial({ color: 0xaabdd1, transparent: true, opacity: 0.9 })
      )
    );
  }

  return group;
}

export function buildAxisTriadGroup(
  bounds: Bounds6,
  maxAnisotropy: number
): THREE.Group {
  const group = new THREE.Group();
  const m = computeBoundsMetrics(bounds);
  const [cx, cy, cz] = m.center;
  const pad = Math.max(10, Math.min(24, m.maxExtent * 0.16));
  const lenX = m.size[0] * 0.5 + pad;
  const lenY = m.size[1] * 0.5 + pad * 0.85;
  const lenZ = m.size[2] * 0.5 + pad;
  const coneRadius = Math.max(1.1, Math.min(2.6, m.maxExtent * 0.017));
  const coneHeight = coneRadius * 3.0;
  const shaftRadius = coneRadius * 0.24;

  const axisDefs: Array<{
    label: string;
    color: number;
    textColor: string;
    dir: THREE.Vector3;
    len: number;
  }> = [
    { label: 'x', color: 0xdc2626, textColor: '#b91c1c', dir: new THREE.Vector3(1, 0, 0), len: lenX },
    { label: 'y', color: 0x16a34a, textColor: '#15803d', dir: new THREE.Vector3(0, 1, 0), len: lenY },
    { label: 'z', color: 0x2563eb, textColor: '#1d4ed8', dir: new THREE.Vector3(0, 0, 1), len: lenZ },
  ];

  // Thin crisp guide lines from center + compact solid arrow tips outside part body
  const upAxis = new THREE.Vector3(0, 1, 0);
  const labelHeight = Math.max(4.8, Math.min(12, m.maxExtent * 0.068));

  for (const ax of axisDefs) {
    const mat = new THREE.MeshBasicMaterial({ color: ax.color });

    // Thin center shaft line
    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(cx, cy, cz),
      new THREE.Vector3(cx + ax.dir.x * (ax.len - coneHeight), cy + ax.dir.y * (ax.len - coneHeight), cz + ax.dir.z * (ax.len - coneHeight)),
    ]);
    group.add(
      new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: ax.color, transparent: true, opacity: 0.65 }))
    );

    // Subtle solid stem segment right behind arrowhead
    const stemLen = Math.min(ax.len * 0.18, coneHeight * 1.4);
    const stemGeo = new THREE.CylinderGeometry(shaftRadius, shaftRadius, stemLen, 10);
    const stem = new THREE.Mesh(stemGeo, mat);
    stem.quaternion.setFromUnitVectors(upAxis, ax.dir);
    stem.position
      .set(cx, cy, cz)
      .addScaledVector(ax.dir, ax.len - coneHeight - stemLen * 0.5);
    group.add(stem);

    // Arrow cone tip
    const coneGeo = new THREE.ConeGeometry(coneRadius, coneHeight, 14);
    const cone = new THREE.Mesh(coneGeo, mat);
    cone.quaternion.setFromUnitVectors(upAxis, ax.dir);
    cone.position
      .set(cx, cy, cz)
      .addScaledVector(ax.dir, ax.len - coneHeight * 0.5);
    group.add(cone);

    // Crisp axis label past tip
    const labelSprite = createCrispLabelSprite(ax.label, {
      color: ax.textColor,
      fontPx: 44,
      worldHeight: labelHeight,
      maxAnisotropy,
    });
    labelSprite.position
      .set(cx, cy, cz)
      .addScaledVector(ax.dir, ax.len + coneHeight * 0.9);
    group.add(labelSprite);
  }

  return group;
}

export function buildBoundingAndDimensionsGroup(
  bounds: Bounds6,
  maxAnisotropy: number,
  options: { showBounds: boolean; showDimensions: boolean }
): THREE.Group {
  const group = new THREE.Group();
  const m = computeBoundsMetrics(bounds);
  const [minX, minY, minZ] = m.min;
  const [maxX, maxY, maxZ] = m.max;

  if (options.showBounds) {
    const boxW = Math.max(0.1, m.size[0]);
    const boxH = Math.max(0.1, m.size[1]);
    const boxD = Math.max(0.1, m.size[2]);
    const boxGeo = new THREE.BoxGeometry(boxW, boxH, boxD);
    const boxEdges = new THREE.EdgesGeometry(boxGeo);
    boxGeo.dispose();

    const boxWire = new THREE.LineSegments(
      boxEdges,
      new THREE.LineBasicMaterial({
        color: 0x1d78b5,
        transparent: true,
        opacity: 0.62,
      })
    );
    boxWire.position.set(m.center[0], m.center[1], m.center[2]);
    group.add(boxWire);
  }

  if (options.showDimensions) {
    const callouts = computeDimensionCallouts(bounds);
    const extVerts: number[] = [];
    const dimVerts: number[] = [];
    const tickHalf = Math.max(1.2, Math.min(3.5, m.maxExtent * 0.02));
    const worldHeight = Math.max(6.2, Math.min(20, m.maxExtent * 0.095));

    for (const c of callouts) {
      const overshoot = c.offsetMm * 1.15;
      extVerts.push(
        c.p0[0], c.p0[1], c.p0[2],
        c.p0[0] + c.extDir[0] * overshoot, c.p0[1] + c.extDir[1] * overshoot, c.p0[2] + c.extDir[2] * overshoot,
        c.p1[0], c.p1[1], c.p1[2],
        c.p1[0] + c.extDir[0] * overshoot, c.p1[1] + c.extDir[1] * overshoot, c.p1[2] + c.extDir[2] * overshoot
      );

      dimVerts.push(
        c.dimStart[0], c.dimStart[1], c.dimStart[2],
        c.dimEnd[0], c.dimEnd[1], c.dimEnd[2]
      );

      // End tick cross-marks for clean engineering callout reading
      if (c.axis === 'Y') {
        dimVerts.push(
          c.dimStart[0] - tickHalf, c.dimStart[1], c.dimStart[2],
          c.dimStart[0] + tickHalf, c.dimStart[1], c.dimStart[2],
          c.dimEnd[0] - tickHalf, c.dimEnd[1], c.dimEnd[2],
          c.dimEnd[0] + tickHalf, c.dimEnd[1], c.dimEnd[2]
        );
      } else {
        dimVerts.push(
          c.dimStart[0], c.dimStart[1] - tickHalf, c.dimStart[2],
          c.dimStart[0], c.dimStart[1] + tickHalf, c.dimStart[2],
          c.dimEnd[0], c.dimEnd[1] - tickHalf, c.dimEnd[2],
          c.dimEnd[0], c.dimEnd[1] + tickHalf, c.dimEnd[2]
        );
      }

      const sprite = createCrispLabelSprite(c.label, {
        color: '#123e64',
        fontPx: 38,
        worldHeight,
        maxAnisotropy,
      });
      sprite.position.set(c.labelPos[0], c.labelPos[1], c.labelPos[2]);
      group.add(sprite);
    }

    if (extVerts.length > 0) {
      const gExt = new THREE.BufferGeometry();
      gExt.setAttribute('position', new THREE.Float32BufferAttribute(extVerts, 3));
      group.add(
        new THREE.LineSegments(
          gExt,
          new THREE.LineBasicMaterial({ color: 0x2c7cb5, transparent: true, opacity: 0.65 })
        )
      );
    }

    if (dimVerts.length > 0) {
      const gDim = new THREE.BufferGeometry();
      gDim.setAttribute('position', new THREE.Float32BufferAttribute(dimVerts, 3));
      group.add(
        new THREE.LineSegments(
          gDim,
          new THREE.LineBasicMaterial({ color: 0x0f5f94, transparent: true, opacity: 0.92 })
        )
      );
    }

    // Subtle anchor dots at bounding origin corner to ground callout origin
    void minX;
    void minY;
    void minZ;
    void maxX;
    void maxY;
    void maxZ;
  }

  return group;
}

function polylineLength2D(points: ReadonlyArray<readonly [number, number]>): { totalLen: number; closed: boolean } {
  let totalLen = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    totalLen += Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
  }
  const closed =
    points.length >= 3 &&
    Math.hypot(points[0][0] - points[points.length - 1][0], points[0][1] - points[points.length - 1][1]) <= 1e-2;
  return { totalLen, closed };
}

export function buildDashedPolylineSegments3D(
  points: ReadonlyArray<readonly [number, number]>,
  pattern: readonly number[],
  zOffset = 0.25
): number[] {
  if (points.length < 2) return [];
  const validPattern = pattern.filter((v) => Number.isFinite(v) && v > 1e-5);
  if (validPattern.length < 2 || validPattern.length % 2 !== 0) {
    const solid: number[] = [];
    for (let i = 0; i + 1 < points.length; i++) {
      solid.push(points[i][0], points[i][1], zOffset, points[i + 1][0], points[i + 1][1], zOffset);
    }
    return solid;
  }

  const out: number[] = [];
  let patIdx = 0;
  let patRem = validPattern[0];

  for (let i = 0; i + 1 < points.length; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    const dx = x1 - x0;
    const dy = y1 - y0;
    const segLen = Math.hypot(dx, dy);
    if (segLen <= 1e-6) continue;

    let s = 0;
    while (s < segLen - 1e-7) {
      const step = Math.min(patRem, segLen - s);
      if (patIdx % 2 === 0 && step > 1e-5) {
        const t0 = s / segLen;
        const t1 = (s + step) / segLen;
        out.push(x0 + dx * t0, y0 + dy * t0, zOffset, x0 + dx * t1, y0 + dy * t1, zOffset);
      }
      s += step;
      patRem -= step;
      if (patRem <= 1e-7) {
        patIdx = (patIdx + 1) % validPattern.length;
        patRem = validPattern[patIdx];
      }
    }
  }
  return out;
}

export function buildHiddenDashedSegments3D(
  points: ReadonlyArray<readonly [number, number]>,
  options: { zOffset?: number; diag?: number } = {}
): number[] {
  const zOffset = options.zOffset ?? 0.25;
  const { totalLen, closed } = polylineLength2D(points);
  if (totalLen <= 1e-4) return [];

  const scaleFactor = Math.max(0.65, Math.min(1.25, (options.diag ?? 120) / 120));
  const baseDash = 1.25 * scaleFactor;
  const baseGap = 0.68 * scaleFactor;

  if (closed) {
    const n = Math.max(6, Math.round(totalLen / (baseDash + baseGap)));
    const period = totalLen / n;
    return buildDashedPolylineSegments3D(points, [period * 0.64, period * 0.36], zOffset);
  }
  if (totalLen < 0.8 * scaleFactor) {
    return buildDashedPolylineSegments3D(points, [], zOffset);
  }
  if (totalLen < 2.2 * scaleFactor) {
    const gap = Math.max(0.22, totalLen * 0.22);
    const dash = Math.max(0.25, (totalLen - gap) / 2);
    return buildDashedPolylineSegments3D(points, [dash, gap], zOffset);
  }

  const n = Math.max(2, Math.round((totalLen + baseGap) / (baseDash + baseGap)));
  const gap = Math.min(baseGap, totalLen / (n * 3.0));
  const dash = Math.max(0.25, (totalLen - (n - 1) * gap) / n);
  return buildDashedPolylineSegments3D(points, [dash, gap], zOffset);
}

export function buildChainLineSegments3D(
  points: ReadonlyArray<readonly [number, number]>,
  options: { zOffset?: number; diag?: number; kind?: string } = {}
): number[] {
  const zOffset = options.zOffset ?? 0.25;
  const { totalLen, closed } = polylineLength2D(points);
  if (totalLen <= 1e-4) return [];

  const scaleFactor = Math.max(0.55, Math.min(2.2, (options.diag ?? 120) / 120));
  const baseLong = 7.5 * scaleFactor;
  const baseGap = 1.35 * scaleFactor;
  const baseShort = 1.45 * scaleFactor;
  const targetPeriod = baseLong + 2 * baseGap + baseShort;

  if (closed) {
    const k = Math.max(6, Math.round(totalLen / targetPeriod));
    const period = totalLen / k;
    return buildDashedPolylineSegments3D(
      points,
      [period * 0.62, period * 0.125, period * 0.13, period * 0.125],
      zOffset
    );
  }

  if (totalLen < 2.2 * scaleFactor) {
    return buildDashedPolylineSegments3D(points, [], zOffset);
  }

  if (totalLen < 2.3 * baseLong + 2 * baseGap + baseShort) {
    const gap = Math.min(baseGap, totalLen * 0.095);
    const shortDash = Math.min(baseShort, totalLen * 0.105);
    const longDash = Math.max(0.5, (totalLen - (shortDash + 2 * gap)) / 2);
    return buildDashedPolylineSegments3D(points, [longDash, gap, shortDash, gap], zOffset);
  }

  const k = Math.max(2, Math.round((totalLen - baseLong) / targetPeriod));
  const longDash = Math.max(1.2, (totalLen - k * (baseShort + 2 * baseGap)) / (k + 1));
  return buildDashedPolylineSegments3D(points, [longDash, baseGap, baseShort, baseGap], zOffset);
}

