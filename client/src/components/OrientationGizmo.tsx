import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { CameraPreset, MeshData, Vec3 } from '../types';

export interface OrientationGizmoBasis {
  right: Vec3;
  up: Vec3;
  back: Vec3; // points from target toward camera
}

interface OrientationGizmoProps {
  basis: OrientationGizmoBasis;
  activePreset: CameraPreset | null;
  mesh?: MeshData | null;
  onSelectPreset: (preset: CameraPreset) => void;
}

interface CubeFaceConfig {
  preset: CameraPreset;
  label: string;
  ariaLabel: string;
  normal: Vec3;
  pos: Vec3;
  rot: Vec3;
}

const CUBE_SIZE = 1.24;
const HALF = CUBE_SIZE / 2;

const CUBE_FACES: CubeFaceConfig[] = [
  { preset: 'front', label: 'FRONTE', ariaLabel: 'Vista frontale (+Z)', normal: [0, 0, 1], pos: [0, 0, HALF], rot: [0, 0, 0] },
  { preset: 'rear', label: 'RETRO', ariaLabel: 'Vista posteriore (-Z)', normal: [0, 0, -1], pos: [0, 0, -HALF], rot: [0, Math.PI, 0] },
  { preset: 'right', label: 'DX', ariaLabel: 'Vista destra (+X)', normal: [1, 0, 0], pos: [HALF, 0, 0], rot: [0, Math.PI / 2, 0] },
  { preset: 'left', label: 'SX', ariaLabel: 'Vista sinistra (-X)', normal: [-1, 0, 0], pos: [-HALF, 0, 0], rot: [0, -Math.PI / 2, 0] },
  { preset: 'top', label: 'ALTO', ariaLabel: 'Vista dall’alto (+Y)', normal: [0, 1, 0], pos: [0, HALF, 0], rot: [-Math.PI / 2, 0, 0] },
  { preset: 'bottom', label: 'BASSO', ariaLabel: 'Vista dal basso (-Y)', normal: [0, -1, 0], pos: [0, -HALF, 0], rot: [Math.PI / 2, 0, 0] },
];

const GIZMO_PX = 116;

function createFaceLabelTexture(label: string, hovered: boolean, active: boolean): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    if (hovered) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
    } else if (active) {
      ctx.fillStyle = 'rgba(14, 165, 233, 0.14)';
    } else {
      ctx.fillStyle = 'rgba(241, 245, 249, 0.14)';
    }
    ctx.fillRect(0, 0, size, size);

    // Subtle inner border
    ctx.strokeStyle = hovered
      ? 'rgba(2, 132, 199, 0.85)'
      : active
        ? 'rgba(2, 132, 199, 0.45)'
        : 'rgba(100, 116, 139, 0.25)';
    ctx.lineWidth = hovered ? 8 : 3;
    ctx.strokeRect(4, 4, size - 8, size - 8);

    // Crisp face label
    ctx.font = '700 42px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = hovered
      ? 'rgba(3, 105, 161, 0.96)'
      : active
        ? 'rgba(15, 23, 42, 0.82)'
        : 'rgba(51, 65, 85, 0.56)';
    ctx.fillText(label, size / 2, size - 44);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function disposeGroup(group: THREE.Group) {
  while (group.children.length > 0) {
    const child = group.children.pop()!;
    child.traverse((obj) => {
      if ((obj as THREE.Mesh).geometry) {
        (obj as THREE.Mesh).geometry.dispose();
      }
      const mat = (obj as THREE.Mesh).material;
      if (Array.isArray(mat)) {
        mat.forEach((m) => {
          const map = (m as THREE.MeshBasicMaterial).map;
          if (map) map.dispose();
          m.dispose();
        });
      } else if (mat) {
        const map = (mat as THREE.MeshBasicMaterial).map;
        if (map) map.dispose();
        mat.dispose();
      }
    });
  }
}

interface GizmoContext {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  modelGroup: THREE.Group;
  facesGroup: THREE.Group;
  faceMeshes: Map<CameraPreset, THREE.Mesh>;
  raycaster: THREE.Raycaster;
  pointer: THREE.Vector2;
  renderNow: () => void;
  faceTextures: Map<string, THREE.CanvasTexture>;
}

/**
 * Top-right miniature 3D orientation gizmo:
 * displays a normalized miniature copy of the imported CAD part wrapped inside
 * a transparent cube. Hovering a face softly illuminates it; clicking moves
 * the main camera to that face preset.
 */
export function OrientationGizmo({
  basis,
  activePreset,
  mesh = null,
  onSelectPreset,
}: OrientationGizmoProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const ctxRef = useRef<GizmoContext | null>(null);
  const [hoveredPreset, setHoveredPreset] = useState<CameraPreset | null>(null);
  const hoveredRef = useRef<CameraPreset | null>(null);
  const activeRef = useRef<CameraPreset | null>(activePreset);

  hoveredRef.current = hoveredPreset;
  activeRef.current = activePreset;

  const updateFaceStyle = (ctx: GizmoContext, hovered: CameraPreset | null, active: CameraPreset | null) => {
    for (const cfg of CUBE_FACES) {
      const faceMesh = ctx.faceMeshes.get(cfg.preset);
      if (!faceMesh) continue;
      const isHov = hovered === cfg.preset;
      const isAct = active === cfg.preset;
      const key = `${cfg.preset}:${isHov ? 1 : 0}:${isAct ? 1 : 0}`;
      let tex = ctx.faceTextures.get(key);
      if (!tex) {
        tex = createFaceLabelTexture(cfg.label, isHov, isAct);
        ctx.faceTextures.set(key, tex);
      }
      const mat = faceMesh.material as THREE.MeshBasicMaterial;
      if (mat.map !== tex) {
        mat.map = tex;
        mat.needsUpdate = true;
      }
    }
  };

  // Initialize lightweight Three.js WebGL canvas once
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'low-power',
      });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(GIZMO_PX, GIZMO_PX);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = `${GIZMO_PX}px`;
    renderer.domElement.style.height = `${GIZMO_PX}px`;
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    // Soft studio lighting for miniature part readability
    const hemi = new THREE.HemisphereLight(0xffffff, 0x94a3b8, 1.35);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 1.25);
    key.position.set(3, 4, 5);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xcbd5e1, 0.55);
    rim.position.set(-4, -2, -3);
    scene.add(rim);

    const halfView = 1.24;
    const camera = new THREE.OrthographicCamera(-halfView, halfView, halfView, -halfView, 0.1, 20);
    camera.position.set(3, 2.2, 3);
    camera.lookAt(0, 0, 0);

    const modelGroup = new THREE.Group();
    scene.add(modelGroup);

    const facesGroup = new THREE.Group();
    scene.add(facesGroup);

    // Crisp outer cube wireframe
    const boxEdgeGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(CUBE_SIZE, CUBE_SIZE, CUBE_SIZE));
    const boxEdgeMat = new THREE.LineBasicMaterial({
      color: 0x475569,
      transparent: true,
      opacity: 0.42,
    });
    const boxEdges = new THREE.LineSegments(boxEdgeGeo, boxEdgeMat);
    boxEdges.renderOrder = 2;
    scene.add(boxEdges);

    const faceTextures = new Map<string, THREE.CanvasTexture>();
    const faceMeshes = new Map<CameraPreset, THREE.Mesh>();
    const faceGeo = new THREE.PlaneGeometry(CUBE_SIZE, CUBE_SIZE);

    for (const cfg of CUBE_FACES) {
      const tex = createFaceLabelTexture(cfg.label, false, false);
      faceTextures.set(`${cfg.preset}:0:0`, tex);
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        side: THREE.FrontSide,
      });
      const m = new THREE.Mesh(faceGeo, mat);
      m.position.set(...cfg.pos);
      m.rotation.set(...cfg.rot);
      m.userData.preset = cfg.preset;
      m.renderOrder = 3;
      facesGroup.add(m);
      faceMeshes.set(cfg.preset, m);
    }

    const renderNow = () => {
      renderer.render(scene, camera);
    };

    const ctx: GizmoContext = {
      renderer,
      scene,
      camera,
      modelGroup,
      facesGroup,
      faceMeshes,
      raycaster: new THREE.Raycaster(),
      pointer: new THREE.Vector2(),
      renderNow,
      faceTextures,
    };
    ctxRef.current = ctx;

    // Set initial camera orientation
    const back = new THREE.Vector3(...basis.back).normalize();
    const up = new THREE.Vector3(...basis.up).normalize();
    camera.position.copy(back.multiplyScalar(4));
    camera.up.copy(up);
    camera.lookAt(0, 0, 0);
    updateFaceStyle(ctx, hoveredRef.current, activeRef.current);
    renderNow();

    return () => {
      ctxRef.current = null;
      disposeGroup(modelGroup);
      faceGeo.dispose();
      boxEdgeGeo.dispose();
      boxEdgeMat.dispose();
      for (const m of faceMeshes.values()) {
        (m.material as THREE.Material).dispose();
      }
      for (const tex of faceTextures.values()) {
        tex.dispose();
      }
      faceTextures.clear();
      renderer.dispose();
      if (renderer.domElement.parentElement === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Rebuild normalized miniature part whenever mesh changes
  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    disposeGroup(ctx.modelGroup);

    if (mesh && mesh.positions.length >= 9 && mesh.indices.length >= 3) {
      const geo = new THREE.BufferGeometry();
      const posAttr = new THREE.BufferAttribute(new Float32Array(mesh.positions), 3);
      geo.setAttribute('position', posAttr);
      geo.setIndex(new THREE.BufferAttribute(new Uint32Array(mesh.indices), 1));
      geo.computeVertexNormals();
      geo.computeBoundingBox();

      const bb = geo.boundingBox!;
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      bb.getCenter(center);
      bb.getSize(size);
      const maxDim = Math.max(size.x, size.y, size.z, 1e-4);
      const targetSpan = CUBE_SIZE * 0.68;
      const scale = targetSpan / maxDim;

      const mat = new THREE.MeshStandardMaterial({
        color: 0xb8cde0,
        roughness: 0.48,
        metalness: 0.12,
        side: THREE.DoubleSide,
      });
      const part = new THREE.Mesh(geo, mat);
      part.scale.setScalar(scale);
      part.position.copy(center).multiplyScalar(-scale);
      part.renderOrder = 1;
      ctx.modelGroup.add(part);

      // Add subtle feature edges for crisp miniature legibility
      const edgeGeo = new THREE.EdgesGeometry(geo, 32);
      const edgeMat = new THREE.LineBasicMaterial({
        color: 0x1e293b,
        transparent: true,
        opacity: 0.55,
      });
      const edgeLines = new THREE.LineSegments(edgeGeo, edgeMat);
      edgeLines.scale.setScalar(scale);
      edgeLines.position.copy(center).multiplyScalar(-scale);
      edgeLines.renderOrder = 1;
      ctx.modelGroup.add(edgeLines);
    } else {
      // Subtle translucent placeholder cube core when no mesh is loaded yet
      const coreGeo = new THREE.BoxGeometry(0.46, 0.46, 0.46);
      const coreMat = new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        roughness: 0.5,
        metalness: 0.1,
      });
      ctx.modelGroup.add(new THREE.Mesh(coreGeo, coreMat));
    }

    ctx.renderNow();
  }, [mesh]);

  // Sync gizmo camera strictly to main viewport camera basis
  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    ctx.camera.position.set(basis.back[0] * 4, basis.back[1] * 4, basis.back[2] * 4);
    ctx.camera.up.set(basis.up[0], basis.up[1], basis.up[2]);
    ctx.camera.lookAt(0, 0, 0);
    ctx.camera.updateMatrixWorld();
    ctx.renderNow();
  }, [basis]);

  // Update hovered / active face highlight
  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    updateFaceStyle(ctx, hoveredPreset, activePreset);
    ctx.renderNow();
  }, [hoveredPreset, activePreset]);

  const pickFaceAtEvent = (e: React.PointerEvent | React.MouseEvent): CameraPreset | null => {
    const ctx = ctxRef.current;
    const host = hostRef.current;
    if (!ctx || !host) return null;
    const rect = host.getBoundingClientRect();
    ctx.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    ctx.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    ctx.raycaster.setFromCamera(ctx.pointer, ctx.camera);
    const hits = ctx.raycaster.intersectObjects(ctx.facesGroup.children, false);
    if (hits.length === 0) return null;
    return (hits[0].object.userData.preset as CameraPreset) ?? null;
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    e.stopPropagation();
    const hit = pickFaceAtEvent(e);
    if (hit !== hoveredRef.current) {
      setHoveredPreset(hit);
    }
  };

  const handlePointerLeave = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (hoveredRef.current !== null) {
      setHoveredPreset(null);
    }
  };

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    const hit = pickFaceAtEvent(e);
    if (hit) {
      onSelectPreset(hit);
    }
  };

  const stopBubble = (e: React.PointerEvent | React.WheelEvent) => {
    e.stopPropagation();
  };

  return (
    <div
      ref={hostRef}
      className={`pointer-events-auto relative h-[116px] w-[116px] select-none bg-transparent ${
        hoveredPreset ? 'cursor-pointer' : 'cursor-default'
      }`}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onPointerDown={stopBubble}
      onPointerUp={stopBubble}
      onWheel={stopBubble}
      onClick={handleClick}
      role="region"
      aria-label="Cubo di orientamento con modello in miniatura"
      data-testid="orientation-gizmo"
      data-hovered-face={hoveredPreset ?? ''}
      data-active-preset={activePreset ?? ''}
      title={hoveredPreset ? `Vai alla vista ${CUBE_FACES.find((f) => f.preset === hoveredPreset)?.label ?? hoveredPreset}` : 'Passa su una faccia e clicca per orientare'}
    >
      {/* Accessible keyboard buttons (sr-only so visual cube stays completely clean) */}
      <div className="sr-only">
        {CUBE_FACES.map((f) => (
          <button
            key={f.preset}
            type="button"
            aria-label={f.ariaLabel}
            aria-pressed={activePreset === f.preset}
            data-testid={`gizmo-face-${f.preset}`}
            onClick={(e) => {
              e.stopPropagation();
              onSelectPreset(f.preset);
            }}
          >
            {f.label}
          </button>
        ))}
      </div>
    </div>
  );
}
