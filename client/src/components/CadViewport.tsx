import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { OrientationGizmo, type OrientationGizmoBasis } from './OrientationGizmo';
import type {
  Bounds6,
  BoxAnimation,
  CameraPreset,
  CameraProjectionMode,
  ConcurrentSectionDefinitionV2,
  DisplayGeometryReport,
  FaceProjection,
  MeshData,
  ParametricSectionDefinition,
  ReferenceAxis3D,
  SectionCutSurfaceStyle,
  SectionPanelTab,
  SelectedFacePreview,
  UnfoldingAnimState,
  Vec3,
  ViewKind,
  ViewportDisplayMode,
} from '../types';
import {
  buildConcurrentHalfPlanesOverlay,
  buildGhostRemovedMeshGroup,
  buildSingleSectionOverlay,
  buildTwoPassAxisGroup,
  pickReferenceAxesScreenSpace,
  type PlaneRotatorHandleMeta,
} from '../utils/sectionViewport3d';
import { cross3, dot3, norm3, sub3 } from '../utils/sectionMath';
import {
  CAD_EDGE_COLORS,
  buildDiagnosticPositionsAndColors,
  buildSegmentsPositionsFromEdges,
  buildSilhouetteIndex,
  evaluateMeshSilhouetteSegments,
  splitDisplayEdges,
  type SilhouetteIndex,
} from '../utils/cadEdges3d';
import {
  buildAxisTriadGroup,
  buildBoundingAndDimensionsGroup,
  buildChainLineSegments3D,
  buildHiddenDashedSegments3D,
  buildTechnicalFloorGroup,
  computeBoundsMetrics,
  computePlanarCapUVs,
  computePresetPose,
  createCapHatchTexture,
  createCrispLabelSprite,
} from '../utils/viewport3d';

interface CadViewportProps {
  mode: 'model3d' | 'box';
  modelId: string | null;
  mesh: MeshData | null;
  sectionMesh: MeshData | null;
  showSectionMesh: boolean;
  box: BoxAnimation | null;
  faceProjections: Record<string, FaceProjection> | null;
  boxProgress: number; // 0..1
  boxFaceOpacity?: number; // 0..0.9
  showProjectionRays?: boolean;
  boxShowHidden?: boolean;
  boxShowCenters?: boolean;
  boxShowTangents?: boolean;
  projectionReady: boolean;
  showGrid: boolean;
  showAxes: boolean;
  showDimensions?: boolean;
  showPlanes: boolean;
  showObject: boolean;
  showSectionPlane?: boolean;
  sectionViewKind?: ViewKind;
  sectionOffsetMm?: number;
  auxiliaryPlanePreview?: {
    parentViewId: ViewKind;
    tiltAngleDeg: number;
    normal?: Vec3;
    inverted: boolean;
    origin?: Vec3;
    showRelation?: boolean;
    displayMode?: 'FULL' | 'PARTIAL';
  } | null;
  cameraMode?: CameraProjectionMode;
  cameraPresetSignal?: { preset: CameraPreset; seq: number } | null;
  resetSignal: number;
  displayMode?: ViewportDisplayMode;
  onDisplayReport?: (report: DisplayGeometryReport | null) => void;
  onSelectCameraPreset?: (preset: CameraPreset) => void;
  onHomeCamera?: () => void;
  onResetCamera?: () => void;
  facePickMode?: boolean;
  selectedFacePreview?: SelectedFacePreview | null;
  onPickPlanarFace?: (normal: Vec3) => void;
  onPickFace?: (face: Omit<SelectedFacePreview, 'rotationDeg' | 'inverted'>) => void;
  // Interactive axis-based & concurrent sectioning props
  sectionToolOpen?: boolean;
  sectionTab?: SectionPanelTab;
  referenceAxes?: ReferenceAxis3D[];
  showPrimaryAxes?: boolean;
  showFunctionalAxes?: boolean;
  showAuxiliaryAxes?: boolean;
  selectedFirstAxisId?: string | null;
  selectedSecondAxisId?: string | null;
  selectedThirdAxisId?: string | null;
  hoveredAxisId?: string | null;
  incompatibleAxisId?: string | null;
  onHoverAxis?: (axisId: string | null) => void;
  onSelectAxis?: (axis: ReferenceAxis3D) => void;
  parametricSection?: ParametricSectionDefinition | null;
  previewParametricSection?: ParametricSectionDefinition | null;
  concurrentSection?: ConcurrentSectionDefinitionV2 | null;
  showInteractivePlane?: boolean;
  showIntersectionTrace?: boolean;
  showObservationArrow?: boolean;
  enableLiveClipping?: boolean;
  showRemovedPart?: boolean;
  removedSectionMesh?: MeshData | null;
  cutSurfaceStyle?: SectionCutSurfaceStyle;
  snap15Deg?: boolean;
  onRotateSectionAngle?: (angleDeg: number) => void;
  unfoldingAnim?: UnfoldingAnimState | null;
}

interface CameraTransitionState {
  active: boolean;
  goalPos: THREE.Vector3;
  goalTarget: THREE.Vector3;
  goalUp: THREE.Vector3;
  goalOrthoHalfH: number;
}

interface PickTarget {
  mesh: THREE.Mesh;
  triToFaceIndex: Int32Array | null;
}

// Module-scope reusable temporaries (zero per-frame GC)
const _tmpPos = new THREE.Vector3();
const _tmpTarget = new THREE.Vector3();
const _tmpPrevCamPos = new THREE.Vector3();
const _tmpPrevTarget = new THREE.Vector3();
const _tmpBasisR = new THREE.Vector3();
const _tmpBasisU = new THREE.Vector3();
const _tmpBasisN = new THREE.Vector3();
const _tmpBasisC = new THREE.Vector3();
const _tmpCamDir = new THREE.Vector3();
const _tmpGizmoX = new THREE.Vector3();
const _tmpGizmoY = new THREE.Vector3();
const _tmpGizmoZ = new THREE.Vector3();

function detectClosestPreset(back: Vec3): CameraPreset | null {
  const dirs: Array<{ preset: CameraPreset; dir: Vec3 }> = [
    { preset: 'front', dir: [0, 0, 1] },
    { preset: 'rear', dir: [0, 0, -1] },
    { preset: 'right', dir: [1, 0, 0] },
    { preset: 'left', dir: [-1, 0, 0] },
    { preset: 'top', dir: [0, 1, 0] },
    { preset: 'bottom', dir: [0, -1, 0] },
  ];
  for (const d of dirs) {
    const dot = back[0] * d.dir[0] + back[1] * d.dir[1] + back[2] * d.dir[2];
    if (dot > 0.992) return d.preset;
  }
  const isoLen = Math.hypot(0.76, 0.56, 0.84);
  const isoDot =
    (back[0] * 0.76 + back[1] * 0.56 + back[2] * 0.84) / isoLen;
  if (isoDot > 0.985) return 'isometric';
  return null;
}

function makeFatLineSegments(
  positions: Float32Array,
  color: number,
  linewidth: number,
  resolution: THREE.Vector2,
  opacity = 1
): LineSegments2 | null {
  if (positions.length < 6) return null;
  const geo = new LineSegmentsGeometry();
  geo.setPositions(positions);
  const mat = new LineMaterial({
    color,
    linewidth,
    worldUnits: false,
    transparent: opacity < 0.999,
    opacity,
    resolution: resolution.clone(),
    depthTest: true,
    depthWrite: false,
  });
  const segs = new LineSegments2(geo, mat);
  segs.computeLineDistances();
  return segs;
}

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    probe.width = 1;
    probe.height = 1;
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return false;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? '') : '';
    const isSoft = /SwiftShader|llvmpipe|Software/i.test(rendererStr);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return isSoft;
  } catch {
    return false;
  }
}

function disposeGroupChildren(group: THREE.Group) {
  while (group.children.length > 0) {
    const child = group.children.pop()!;
    group.remove(child);
    child.traverse((obj) => {
      const anyObj = obj as THREE.Object3D & {
        geometry?: THREE.BufferGeometry;
        material?: THREE.Material | THREE.Material[];
      };
      if (anyObj.geometry) {
        anyObj.geometry.dispose();
      }
      if (anyObj.material) {
        const mats = Array.isArray(anyObj.material) ? anyObj.material : [anyObj.material];
        for (const m of mats) {
          const texMat = m as THREE.Material & { map?: THREE.Texture | null };
          if (texMat.map) texMat.map.dispose();
          m.dispose();
        }
      }
    });
  }
}

function viewDirInTeaching(viewKind: ViewKind): THREE.Vector3 {
  switch (viewKind) {
    case 'FRONT':
      return new THREE.Vector3(0, 0, -1);
    case 'REAR':
      return new THREE.Vector3(0, 0, 1);
    case 'RIGHT':
      return new THREE.Vector3(-1, 0, 0);
    case 'LEFT':
      return new THREE.Vector3(1, 0, 0);
    case 'TOP':
      return new THREE.Vector3(0, -1, 0);
    case 'BOTTOM':
      return new THREE.Vector3(0, 1, 0);
  }
}

function viewBasisInTeaching(viewKind: ViewKind): { right: THREE.Vector3; up: THREE.Vector3; dir: THREE.Vector3 } {
  switch (viewKind) {
    case 'FRONT':
      return { right: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 1, 0), dir: new THREE.Vector3(0, 0, -1) };
    case 'REAR':
      return { right: new THREE.Vector3(-1, 0, 0), up: new THREE.Vector3(0, 1, 0), dir: new THREE.Vector3(0, 0, 1) };
    case 'RIGHT':
      return { right: new THREE.Vector3(0, 0, -1), up: new THREE.Vector3(0, 1, 0), dir: new THREE.Vector3(-1, 0, 0) };
    case 'LEFT':
      return { right: new THREE.Vector3(0, 0, 1), up: new THREE.Vector3(0, 1, 0), dir: new THREE.Vector3(1, 0, 0) };
    case 'TOP':
      return { right: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 0, -1), dir: new THREE.Vector3(0, -1, 0) };
    case 'BOTTOM':
      return { right: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 0, 1), dir: new THREE.Vector3(0, 1, 0) };
  }
}

function buildFaceOverlayMesh(
  meshData: MeshData,
  faceIdx: number,
  color: number,
  opacity: number
): THREE.Mesh | null {
  const f = meshData.faces[faceIdx];
  if (!f || f.triangle_count <= 0) return null;
  const start = f.first_triangle * 3;
  const end = (f.first_triangle + f.triangle_count) * 3;
  const subIndices: number[] = [];
  for (let i = start; i < end; i++) {
    subIndices.push(meshData.indices[i]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(meshData.positions, 3));
  geo.setIndex(subIndices);
  geo.computeVertexNormals();
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  return new THREE.Mesh(geo, mat);
}

export function CadViewport({
  mode,
  modelId,
  mesh,
  sectionMesh,
  showSectionMesh,
  box,
  faceProjections,
  boxProgress,
  boxFaceOpacity = 0.22,
  showProjectionRays = true,
  boxShowHidden = true,
  boxShowCenters = true,
  boxShowTangents = true,
  projectionReady,
  showGrid,
  showAxes,
  showDimensions = true,
  showPlanes,
  showObject,
  showSectionPlane = false,
  sectionViewKind = 'FRONT',
  sectionOffsetMm = 0,
  auxiliaryPlanePreview = null,
  cameraMode = 'perspective',
  cameraPresetSignal = null,
  resetSignal,
  displayMode = 'shaded_edges',
  onDisplayReport,
  onSelectCameraPreset,
  onHomeCamera,
  onResetCamera,
  facePickMode = false,
  selectedFacePreview = null,
  onPickPlanarFace,
  onPickFace,
  sectionToolOpen = false,
  sectionTab = 'single',
  referenceAxes = [],
  showPrimaryAxes = true,
  showFunctionalAxes = true,
  showAuxiliaryAxes = false,
  selectedFirstAxisId = null,
  selectedSecondAxisId = null,
  selectedThirdAxisId = null,
  hoveredAxisId = null,
  incompatibleAxisId = null,
  onHoverAxis,
  onSelectAxis,
  parametricSection = null,
  previewParametricSection = null,
  concurrentSection = null,
  showInteractivePlane = true,
  showIntersectionTrace = true,
  showObservationArrow = true,
  enableLiveClipping = false,
  showRemovedPart = false,
  removedSectionMesh = null,
  cutSurfaceStyle = 'COLORED_HATCHED',
  snap15Deg = false,
  onRotateSectionAngle,
  unfoldingAnim = null,
}: CadViewportProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [gizmoState, setGizmoState] = useState<{
    basis: OrientationGizmoBasis;
    activePreset: CameraPreset | null;
  }>({
    basis: { right: [0.74, 0, -0.67], up: [-0.29, 0.9, -0.32], back: [0.6, 0.44, 0.67] },
    activePreset: 'isometric',
  });
  const [axisTooltip, setAxisTooltip] = useState<{
    axis: ReferenceAxis3D;
    x: number;
    y: number;
  } | null>(null);
  const [overlapMenu, setOverlapMenu] = useState<{
    candidates: ReferenceAxis3D[];
    x: number;
    y: number;
  } | null>(null);

  const sceneRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    perspCam: THREE.PerspectiveCamera;
    orthoCam: THREE.OrthographicCamera;
    activeCam: THREE.PerspectiveCamera | THREE.OrthographicCamera;
    controls: OrbitControls;
    keyLight: THREE.DirectionalLight;
    fillLight: THREE.DirectionalLight;
    rimLight: THREE.DirectionalLight;
    cadGroup: THREE.Group;
    cadSurfaceGroup: THREE.Group;
    cadSharpEdgesGroup: THREE.Group;
    cadTangentEdgesGroup: THREE.Group;
    cadSectionEdgesGroup: THREE.Group;
    cadDiagEdgesGroup: THREE.Group;
    cadSilhouetteGroup: THREE.Group;
    cadFallbackEdgesGroup: THREE.Group;
    lineMaterials: LineMaterial[];
    overlayLineMaterials: LineMaterial[];
    silhouetteIndex: SilhouetteIndex | null;
    silhouetteLine: THREE.LineSegments | null;
    lastSilhouetteCount: number;
    baseDisplayReport: DisplayGeometryReport | null;
    floorGroup: THREE.Group;
    axesGroup: THREE.Group;
    dimsGroup: THREE.Group;
    planesGroup: THREE.Group;
    sectionPlaneGroup: THREE.Group;
    refAxesGroup: THREE.Group;
    interactiveSectionGroup: THREE.Group;
    previewSectionGroup: THREE.Group;
    removedGhostGroup: THREE.Group;
    rotatorHandle: PlaneRotatorHandleMeta | null;
    faceHoverGroup: THREE.Group;
    faceSelectGroup: THREE.Group;
    boxGroup: THREE.Group;
    boxFaceGroups: Map<string, THREE.Group>;
    boxGlassMats: THREE.MeshBasicMaterial[];
    boxRayLines: THREE.LineSegments | null;
    pickTargets: PickTarget[];
    activeMeshData: MeshData | null;
    hoveredFaceId: number | null;
    activeBounds: Bounds6;
    fitCenter: THREE.Vector3;
    fitDist: number;
    orthoHalfHeight: number;
    isSoftwareGl: boolean;
    maxAnisotropy: number;
    transition: CameraTransitionState;
    lastGizmoHash: string;
    lastReportEmitAt: number;
    viewportSize: THREE.Vector2;
    requestRender: () => void;
    updateOrthoFrustum: (w: number, h: number, halfH: number) => void;
    applyCameraImmediate: (pos: Vec3, target: Vec3, up: Vec3, orthoHalfH: number) => void;
    refreshSilhouettes: () => void;
  } | null>(null);

  const onPickRef = useRef(onPickPlanarFace);
  onPickRef.current = onPickPlanarFace;
  const onPickFaceRef = useRef(onPickFace);
  onPickFaceRef.current = onPickFace;
  const facePickModeRef = useRef(facePickMode);
  facePickModeRef.current = facePickMode;
  const displayModeRef = useRef<ViewportDisplayMode>(displayMode);
  displayModeRef.current = displayMode;
  const onDisplayReportRef = useRef(onDisplayReport);
  onDisplayReportRef.current = onDisplayReport;
  const sectionToolOpenRef = useRef(sectionToolOpen);
  sectionToolOpenRef.current = sectionToolOpen;
  const visibleAxesRef = useRef<ReferenceAxis3D[]>([]);
  const onHoverAxisRef = useRef(onHoverAxis);
  onHoverAxisRef.current = onHoverAxis;
  const onSelectAxisRef = useRef(onSelectAxis);
  onSelectAxisRef.current = onSelectAxis;
  const onRotateAngleRef = useRef(onRotateSectionAngle);
  onRotateAngleRef.current = onRotateSectionAngle;
  const snap15Ref = useRef(snap15Deg);
  snap15Ref.current = snap15Deg;
  const localHoverAxisRef = useRef<string | null>(null);
  const draggingRotatorRef = useRef(false);
  const cutStyleRef = useRef<SectionCutSurfaceStyle>(cutSurfaceStyle);
  cutStyleRef.current = cutSurfaceStyle;

  // Initialize Three.js once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.03;
    renderer.shadowMap.enabled = false;
    renderer.localClippingEnabled = true;

    const initW = el.clientWidth || 800;
    const initH = el.clientHeight || 600;
    renderer.setSize(initW, initH);
    renderer.setClearColor(0xedf3f9, 1);
    el.innerHTML = '';
    el.appendChild(renderer.domElement);

    const maxAnisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy() || 1);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xe7eef5);

    const perspCam = new THREE.PerspectiveCamera(36, initW / initH, 0.5, 12000);
    perspCam.position.set(170, 125, 190);

    const orthoCam = new THREE.OrthographicCamera(-100, 100, 75, -75, 0.1, 12000);
    orthoCam.position.copy(perspCam.position);

    const updateOrthoFrustum = (w: number, h: number, halfH: number) => {
      const aspect = Math.max(0.1, w / Math.max(1, h));
      const safeHalfH = Math.max(8, halfH);
      const halfW = safeHalfH * aspect;
      orthoCam.left = -halfW;
      orthoCam.right = halfW;
      orthoCam.top = safeHalfH;
      orthoCam.bottom = -safeHalfH;
      orthoCam.updateProjectionMatrix();
    };
    updateOrthoFrustum(initW, initH, 95);

    const controls = new OrbitControls(perspCam, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.14;
    controls.rotateSpeed = 0.85;
    controls.zoomSpeed = 0.95;
    controls.panSpeed = 0.85;
    controls.target.set(0, 0, 0);
    controls.update();

    // Lightweight, zero-IBL calibrated studio lighting for sharp planar contrast at 60fps
    const hemiLight = new THREE.HemisphereLight(0xf8fbff, 0x7da7d1, 0.98);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfffdf8, 1.44);
    keyLight.position.set(220, 340, 200);
    scene.add(keyLight);
    scene.add(keyLight.target);

    const fillLight = new THREE.DirectionalLight(0xc2dcf7, 0.46);
    fillLight.position.set(-240, 90, -180);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xeef6ff, 0.36);
    rimLight.position.set(-90, 220, -280);
    scene.add(rimLight);

    const cadGroup = new THREE.Group();
    const cadSurfaceGroup = new THREE.Group();
    const cadSharpEdgesGroup = new THREE.Group();
    const cadTangentEdgesGroup = new THREE.Group();
    const cadSectionEdgesGroup = new THREE.Group();
    const cadDiagEdgesGroup = new THREE.Group();
    const cadSilhouetteGroup = new THREE.Group();
    const cadFallbackEdgesGroup = new THREE.Group();
    cadGroup.add(cadSurfaceGroup);
    cadGroup.add(cadSharpEdgesGroup);
    cadGroup.add(cadTangentEdgesGroup);
    cadGroup.add(cadSectionEdgesGroup);
    cadGroup.add(cadSilhouetteGroup);
    cadGroup.add(cadFallbackEdgesGroup);
    cadGroup.add(cadDiagEdgesGroup);

    const floorGroup = new THREE.Group();
    const axesGroup = new THREE.Group();
    const dimsGroup = new THREE.Group();
    const planesGroup = new THREE.Group();
    const sectionPlaneGroup = new THREE.Group();
    const refAxesGroup = new THREE.Group();
    const interactiveSectionGroup = new THREE.Group();
    const previewSectionGroup = new THREE.Group();
    const removedGhostGroup = new THREE.Group();
    const faceHoverGroup = new THREE.Group();
    const faceSelectGroup = new THREE.Group();
    const boxGroup = new THREE.Group();

    scene.add(floorGroup);
    scene.add(cadGroup);
    scene.add(removedGhostGroup);
    scene.add(axesGroup);
    scene.add(dimsGroup);
    scene.add(planesGroup);
    scene.add(sectionPlaneGroup);
    scene.add(refAxesGroup);
    scene.add(previewSectionGroup);
    scene.add(interactiveSectionGroup);
    scene.add(faceHoverGroup);
    scene.add(faceSelectGroup);
    scene.add(boxGroup);

    const transition: CameraTransitionState = {
      active: false,
      goalPos: new THREE.Vector3(),
      goalTarget: new THREE.Vector3(),
      goalUp: new THREE.Vector3(0, 1, 0),
      goalOrthoHalfH: 95,
    };

    let rafId = 0;
    let pacingTimeoutId = 0;
    let disposed = false;
    let isUpdatingControls = false;
    let lastTime = performance.now();
    let slowFramesStreak = 0;

    const scheduleNext = (fn: () => void) => {
      if (disposed || rafId || pacingTimeoutId) return;
      if (isSoftwareGl) {
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          if (!disposed) {
            pacingTimeoutId = window.setTimeout(fn, 0);
          }
        });
      } else {
        rafId = requestAnimationFrame(fn);
      }
    };

    const drawLoop = () => {
      rafId = 0;
      pacingTimeoutId = 0;
      if (disposed) return;

      const ctx = sceneRef.current;
      if (!ctx) return;

      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      let needsMoreFrames = false;

      if (ctx.transition.active) {
        const lambda = 15;
        ctx.activeCam.position.x = THREE.MathUtils.damp(ctx.activeCam.position.x, ctx.transition.goalPos.x, lambda, dt);
        ctx.activeCam.position.y = THREE.MathUtils.damp(ctx.activeCam.position.y, ctx.transition.goalPos.y, lambda, dt);
        ctx.activeCam.position.z = THREE.MathUtils.damp(ctx.activeCam.position.z, ctx.transition.goalPos.z, lambda, dt);

        ctx.controls.target.x = THREE.MathUtils.damp(ctx.controls.target.x, ctx.transition.goalTarget.x, lambda, dt);
        ctx.controls.target.y = THREE.MathUtils.damp(ctx.controls.target.y, ctx.transition.goalTarget.y, lambda, dt);
        ctx.controls.target.z = THREE.MathUtils.damp(ctx.controls.target.z, ctx.transition.goalTarget.z, lambda, dt);

        ctx.activeCam.up.x = THREE.MathUtils.damp(ctx.activeCam.up.x, ctx.transition.goalUp.x, lambda, dt);
        ctx.activeCam.up.y = THREE.MathUtils.damp(ctx.activeCam.up.y, ctx.transition.goalUp.y, lambda, dt);
        ctx.activeCam.up.z = THREE.MathUtils.damp(ctx.activeCam.up.z, ctx.transition.goalUp.z, lambda, dt);
        ctx.activeCam.up.normalize();

        ctx.orthoHalfHeight = THREE.MathUtils.damp(ctx.orthoHalfHeight, ctx.transition.goalOrthoHalfH, lambda, dt);
        if (ctx.activeCam === ctx.orthoCam) {
          const w = el.clientWidth || 800;
          const h = el.clientHeight || 600;
          ctx.updateOrthoFrustum(w, h, ctx.orthoHalfHeight);
        }

        const posErr = ctx.activeCam.position.distanceTo(ctx.transition.goalPos);
        const tgtErr = ctx.controls.target.distanceTo(ctx.transition.goalTarget);
        const upErr = ctx.activeCam.up.distanceTo(ctx.transition.goalUp);

        if (posErr < 0.08 && tgtErr < 0.08 && upErr < 0.002) {
          ctx.activeCam.position.copy(ctx.transition.goalPos);
          ctx.controls.target.copy(ctx.transition.goalTarget);
          ctx.activeCam.up.copy(ctx.transition.goalUp);
          ctx.orthoHalfHeight = ctx.transition.goalOrthoHalfH;
          ctx.transition.active = false;
        } else {
          needsMoreFrames = true;
        }

        const otherCam = ctx.activeCam === ctx.perspCam ? ctx.orthoCam : ctx.perspCam;
        otherCam.position.copy(ctx.activeCam.position);
        otherCam.up.copy(ctx.activeCam.up);
        isUpdatingControls = true;
        ctx.controls.update();
        isUpdatingControls = false;
      } else if (ctx.controls.enableDamping) {
        _tmpPrevCamPos.copy(ctx.activeCam.position);
        _tmpPrevTarget.copy(ctx.controls.target);
        isUpdatingControls = true;
        ctx.controls.update();
        isUpdatingControls = false;
        const moved =
          _tmpPrevCamPos.distanceToSquared(ctx.activeCam.position) +
          _tmpPrevTarget.distanceToSquared(ctx.controls.target);
        if (moved > 1e-5) {
          needsMoreFrames = true;
        }
      }

      const ctxSil = sceneRef.current;
      if (ctxSil) {
        ctxSil.activeCam.updateMatrixWorld();
        ctxSil.activeCam.matrixWorld.extractBasis(_tmpGizmoX, _tmpGizmoY, _tmpGizmoZ);
        const r: Vec3 = [
          Math.round(_tmpGizmoX.x * 100) / 100,
          Math.round(_tmpGizmoX.y * 100) / 100,
          Math.round(_tmpGizmoX.z * 100) / 100,
        ];
        const u: Vec3 = [
          Math.round(_tmpGizmoY.x * 100) / 100,
          Math.round(_tmpGizmoY.y * 100) / 100,
          Math.round(_tmpGizmoY.z * 100) / 100,
        ];
        const bk: Vec3 = [
          Math.round(_tmpGizmoZ.x * 100) / 100,
          Math.round(_tmpGizmoZ.y * 100) / 100,
          Math.round(_tmpGizmoZ.z * 100) / 100,
        ];
        const hash = `${r[0]},${r[1]},${r[2]}|${u[0]},${u[1]},${u[2]}|${bk[0]},${bk[1]},${bk[2]}`;
        if (hash !== ctxSil.lastGizmoHash) {
          ctxSil.lastGizmoHash = hash;
          setGizmoState({
            basis: { right: r, up: u, back: bk },
            activePreset: detectClosestPreset(bk),
          });
        }
        if (ctxSil.cadSilhouetteGroup.visible) {
          ctxSil.refreshSilhouettes();
        }
      }

      const t0 = performance.now();
      renderer.render(scene, ctx.activeCam);
      const frameMs = performance.now() - t0;

      // Auto-adapt pixel ratio & damping if GPU struggles (>28ms/frame)
      if (!isSoftwareGl && frameMs > 28) {
        slowFramesStreak++;
        if (slowFramesStreak >= 2) {
          if (renderer.getPixelRatio() > 1) {
            renderer.setPixelRatio(1);
          }
          if (ctx.controls.enableDamping) {
            ctx.controls.enableDamping = false;
          }
          slowFramesStreak = 0;
        }
      } else {
        slowFramesStreak = 0;
      }

      if (needsMoreFrames) {
        scheduleNext(drawLoop);
      }
    };

    const refreshSilhouettes = () => {
      const ctx = sceneRef.current;
      if (!ctx || !ctx.silhouetteIndex || !ctx.silhouetteLine) return;
      ctx.activeCam.getWorldDirection(_tmpCamDir);
      const isOrtho = ctx.activeCam === ctx.orthoCam;
      const segs = evaluateMeshSilhouetteSegments(
        ctx.silhouetteIndex,
        ctx.activeCam.position,
        _tmpCamDir,
        isOrtho
      );
      const geo = ctx.silhouetteLine.geometry;
      const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
      posAttr.needsUpdate = true;
      geo.setDrawRange(0, segs * 2);

      if (segs !== ctx.lastSilhouetteCount) {
        ctx.lastSilhouetteCount = segs;
        const now = performance.now();
        if (
          ctx.baseDisplayReport &&
          onDisplayReportRef.current &&
          now - ctx.lastReportEmitAt > 250
        ) {
          ctx.lastReportEmitAt = now;
          onDisplayReportRef.current({
            ...ctx.baseDisplayReport,
            silhouetteSegmentCount: segs,
          });
        }
      }
    };

    const requestRender = () => {
      if (disposed) return;
      if (!rafId && !pacingTimeoutId) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(drawLoop);
      }
    };

    const applyCameraImmediate = (pos: Vec3, target: Vec3, up: Vec3, orthoHalfH: number) => {
      const ctx = sceneRef.current;
      if (!ctx) return;
      ctx.transition.active = false;
      ctx.controls.target.set(target[0], target[1], target[2]);
      ctx.perspCam.position.set(pos[0], pos[1], pos[2]);
      ctx.perspCam.up.set(up[0], up[1], up[2]);
      ctx.orthoCam.position.set(pos[0], pos[1], pos[2]);
      ctx.orthoCam.up.set(up[0], up[1], up[2]);
      ctx.orthoCam.zoom = 1;
      ctx.orthoHalfHeight = orthoHalfH;
      const w = el.clientWidth || 800;
      const h = el.clientHeight || 600;
      ctx.updateOrthoFrustum(w, h, orthoHalfH);
      isUpdatingControls = true;
      ctx.controls.update();
      isUpdatingControls = false;
      requestRender();
    };

    const onControlsStart = () => {
      transition.active = false;
      requestRender();
    };
    const onControlsChange = () => {
      if (!isUpdatingControls && !transition.active) {
        requestRender();
      }
    };
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('change', onControlsChange);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (pacingTimeoutId) {
        clearTimeout(pacingTimeoutId);
        pacingTimeoutId = 0;
      }
    };
    const onContextRestored = () => {
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const ro = new ResizeObserver(() => {
      const w = el.clientWidth || 800;
      const h = el.clientHeight || 600;
      perspCam.aspect = w / h;
      perspCam.updateProjectionMatrix();
      const ctx = sceneRef.current;
      const halfH = ctx ? ctx.orthoHalfHeight : 95;
      updateOrthoFrustum(w, h, halfH);
      renderer.setSize(w, h);
      if (ctx) {
        ctx.viewportSize.set(w, h);
        for (const lm of ctx.lineMaterials) {
          lm.resolution.set(w, h);
        }
        for (const lm of ctx.overlayLineMaterials) {
          lm.resolution.set(w, h);
        }
      }
      requestRender();
    });
    ro.observe(el);

    // Interactive face hover & picking (planar + curved)
    let downPos: { x: number; y: number } | null = null;
    const raycaster = new THREE.Raycaster();

    const resolveHitFace = (ev: PointerEvent) => {
      const ctx = sceneRef.current;
      if (!ctx || ctx.pickTargets.length === 0 || !ctx.activeMeshData) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((ev.clientX - rect.left) / rect.width) * 2 - 1,
        -((ev.clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, ctx.activeCam);
      const meshes = ctx.pickTargets.map((p) => p.mesh);
      const hits = raycaster.intersectObjects(meshes, false);
      if (hits.length === 0 || typeof hits[0].faceIndex !== 'number') return null;
      const hit = hits[0];
      const targetInfo = ctx.pickTargets.find((p) => p.mesh === hit.object);
      if (!targetInfo) return null;
      let faceIdx = -1;
      if (targetInfo.triToFaceIndex) {
        faceIdx = targetInfo.triToFaceIndex[hit.faceIndex!] ?? -1;
      } else {
        const triIdx = hit.faceIndex!;
        faceIdx = ctx.activeMeshData.faces.findIndex(
          (f) => triIdx >= f.first_triangle && triIdx < f.first_triangle + f.triangle_count
        );
      }
      if (faceIdx < 0) return null;
      const face = ctx.activeMeshData.faces[faceIdx];
      if (!face) return null;
      return { hit, face, faceIdx, meshData: ctx.activeMeshData };
    };

    const projectPointerToRotatorAngle = (ev: PointerEvent, handle: PlaneRotatorHandleMeta): number | null => {
      const ctx = sceneRef.current;
      if (!ctx) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((ev.clientX - rect.left) / rect.width) * 2 - 1,
        -((ev.clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, ctx.activeCam);
      const axisOriginV = new THREE.Vector3(...handle.axisOrigin);
      const axisDirV = new THREE.Vector3(...handle.axisDirection).normalize();
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(axisDirV, axisOriginV);
      const hitPt = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(plane, hitPt)) return null;
      const vec: Vec3 = sub3([hitPt.x, hitPt.y, hitPt.z], handle.axisOrigin);
      const u0 = norm3(handle.refNormal0);
      const v0 = norm3(cross3(handle.axisDirection, u0));
      let deg = (Math.atan2(dot3(vec, v0), dot3(vec, u0)) * 180) / Math.PI;
      if (deg < 0) deg += 360;
      if (deg > 180) deg -= 360;
      if (snap15Ref.current) {
        deg = Math.round(deg / 15) * 15;
      }
      return Math.round(deg * 10) / 10;
    };

    const handlePointerMove = (ev: PointerEvent) => {
      const ctx = sceneRef.current;
      if (!ctx) return;

      // Active drag of 3D circular plane rotator knob
      if (draggingRotatorRef.current && ctx.rotatorHandle) {
        const nextDeg = projectPointerToRotatorAngle(ev, ctx.rotatorHandle);
        if (nextDeg !== null) {
          onRotateAngleRef.current?.(nextDeg);
        }
        return;
      }

      // Hover detection on circular rotator knob
      if (ctx.rotatorHandle && sectionToolOpenRef.current) {
        const rect = renderer.domElement.getBoundingClientRect();
        const ndc = new THREE.Vector2(
          ((ev.clientX - rect.left) / rect.width) * 2 - 1,
          -((ev.clientY - rect.top) / rect.height) * 2 + 1
        );
        raycaster.setFromCamera(ndc, ctx.activeCam);
        const hitsKnob = raycaster.intersectObject(ctx.rotatorHandle.knobMesh, false);
        if (hitsKnob.length > 0) {
          renderer.domElement.style.cursor = 'grab';
          setAxisTooltip(null);
          return;
        }
      }

      // Interactive 3D reference axis hover (8–9px constant screen-space tolerance)
      if (sectionToolOpenRef.current && !facePickModeRef.current && visibleAxesRef.current.length > 0) {
        const rect = renderer.domElement.getBoundingClientRect();
        const hits = pickReferenceAxesScreenSpace(
          visibleAxesRef.current,
          ev.clientX,
          ev.clientY,
          rect,
          ctx.activeCam,
          9
        );
        if (hits.length > 0) {
          const top = hits[0].axis;
          renderer.domElement.style.cursor = 'pointer';
          if (localHoverAxisRef.current !== top.id) {
            localHoverAxisRef.current = top.id;
            onHoverAxisRef.current?.(top.id);
          }
          setAxisTooltip({
            axis: top,
            x: ev.clientX - rect.left,
            y: ev.clientY - rect.top,
          });
          return;
        } else {
          renderer.domElement.style.cursor = '';
          if (localHoverAxisRef.current !== null) {
            localHoverAxisRef.current = null;
            onHoverAxisRef.current?.(null);
            setAxisTooltip(null);
          }
        }
      } else if (localHoverAxisRef.current !== null) {
        localHoverAxisRef.current = null;
        renderer.domElement.style.cursor = '';
        setAxisTooltip(null);
      }

      if (!facePickModeRef.current) {
        if (ctx.hoveredFaceId !== null) {
          ctx.hoveredFaceId = null;
          disposeGroupChildren(ctx.faceHoverGroup);
          ctx.requestRender();
        }
        return;
      }
      const res = resolveHitFace(ev);
      if (!res) {
        if (ctx.hoveredFaceId !== null) {
          ctx.hoveredFaceId = null;
          disposeGroupChildren(ctx.faceHoverGroup);
          ctx.requestRender();
        }
        return;
      }
      if (ctx.hoveredFaceId !== res.face.id) {
        ctx.hoveredFaceId = res.face.id;
        disposeGroupChildren(ctx.faceHoverGroup);
        const overlay = buildFaceOverlayMesh(res.meshData, res.faceIdx, 0x0284c7, 0.28);
        if (overlay) ctx.faceHoverGroup.add(overlay);
        ctx.requestRender();
      }
    };

    const handlePointerDown = (ev: PointerEvent) => {
      const ctx = sceneRef.current;
      downPos = { x: ev.clientX, y: ev.clientY };
      if (ctx && ctx.rotatorHandle && sectionToolOpenRef.current) {
        const rect = renderer.domElement.getBoundingClientRect();
        const ndc = new THREE.Vector2(
          ((ev.clientX - rect.left) / rect.width) * 2 - 1,
          -((ev.clientY - rect.top) / rect.height) * 2 + 1
        );
        raycaster.setFromCamera(ndc, ctx.activeCam);
        const hitsKnob = raycaster.intersectObject(ctx.rotatorHandle.knobMesh, false);
        if (hitsKnob.length > 0) {
          draggingRotatorRef.current = true;
          ctx.controls.enabled = false;
          renderer.domElement.style.cursor = 'grabbing';
          ev.stopPropagation();
        }
      }
    };
    const handlePointerUp = (ev: PointerEvent) => {
      const ctx = sceneRef.current;
      if (draggingRotatorRef.current) {
        draggingRotatorRef.current = false;
        if (ctx) ctx.controls.enabled = true;
        renderer.domElement.style.cursor = '';
        downPos = null;
        return;
      }
      if (!downPos) return;
      const moved = Math.hypot(ev.clientX - downPos.x, ev.clientY - downPos.y);
      downPos = null;
      if (moved > 5) return;

      // Priority 1: Reference axis picking when section panel is open
      if (ctx && sectionToolOpenRef.current && !facePickModeRef.current && visibleAxesRef.current.length > 0) {
        const rect = renderer.domElement.getBoundingClientRect();
        const hits = pickReferenceAxesScreenSpace(
          visibleAxesRef.current,
          ev.clientX,
          ev.clientY,
          rect,
          ctx.activeCam,
          9
        );
        if (hits.length === 1) {
          setOverlapMenu(null);
          onSelectAxisRef.current?.(hits[0].axis);
          return;
        }
        if (hits.length >= 2) {
          // Only show disambiguation popup if top two are genuinely close on screen
          if (hits[1].distPx - hits[0].distPx <= 4.5) {
            setOverlapMenu({
              candidates: hits.slice(0, 5).map((h) => h.axis),
              x: Math.min(rect.width - 210, Math.max(12, ev.clientX - rect.left)),
              y: Math.min(rect.height - 160, Math.max(12, ev.clientY - rect.top)),
            });
          } else {
            setOverlapMenu(null);
            onSelectAxisRef.current?.(hits[0].axis);
          }
          return;
        }
        setOverlapMenu(null);
      }

      const res = resolveHitFace(ev);
      if (!res) return;
      const { hit, face } = res;

      if (facePickModeRef.current && onPickFaceRef.current) {
        let localNormal: Vec3;
        let isCurved = !face.planar_normal;
        if (face.planar_normal) {
          const n = new THREE.Vector3(...face.planar_normal).normalize();
          localNormal = [n.x, n.y, n.z];
          isCurved = Boolean(face.surface_type && face.surface_type.toLowerCase() !== 'plane');
        } else if (hit.face) {
          const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize();
          localNormal = [n.x, n.y, n.z];
          isCurved = true;
        } else {
          localNormal = [0, 0, 1];
          isCurved = true;
        }
        const pt: Vec3 = [hit.point.x, hit.point.y, hit.point.z];
        const surfaceType = face.surface_type ?? (face.planar_normal ? 'plane' : 'other');
        onPickFaceRef.current({
          faceId: face.id,
          surfaceType,
          point: pt,
          normal: localNormal,
          isCurved,
          isUnstable: Boolean(face.face_normal_unstable || isCurved),
        });
        return;
      }

      if (onPickRef.current && face.planar_normal) {
        onPickRef.current(face.planar_normal);
      }
    };

    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);

    sceneRef.current = {
      renderer,
      scene,
      perspCam,
      orthoCam,
      activeCam: perspCam,
      controls,
      keyLight,
      fillLight,
      rimLight,
      cadGroup,
      cadSurfaceGroup,
      cadSharpEdgesGroup,
      cadTangentEdgesGroup,
      cadSectionEdgesGroup,
      cadDiagEdgesGroup,
      cadSilhouetteGroup,
      cadFallbackEdgesGroup,
      lineMaterials: [],
      overlayLineMaterials: [],
      silhouetteIndex: null,
      silhouetteLine: null,
      lastSilhouetteCount: -1,
      baseDisplayReport: null,
      floorGroup,
      axesGroup,
      dimsGroup,
      planesGroup,
      sectionPlaneGroup,
      refAxesGroup,
      interactiveSectionGroup,
      previewSectionGroup,
      removedGhostGroup,
      rotatorHandle: null,
      faceHoverGroup,
      faceSelectGroup,
      boxGroup,
      boxFaceGroups: new Map(),
      boxGlassMats: [],
      boxRayLines: null,
      pickTargets: [],
      activeMeshData: null,
      hoveredFaceId: null,
      activeBounds: [-50, -50, -50, 50, 50, 50],
      fitCenter: new THREE.Vector3(0, 0, 0),
      fitDist: 180,
      orthoHalfHeight: 95,
      isSoftwareGl,
      maxAnisotropy,
      transition,
      lastGizmoHash: '',
      lastReportEmitAt: 0,
      viewportSize: new THREE.Vector2(initW, initH),
      requestRender,
      updateOrthoFrustum,
      applyCameraImmediate,
      refreshSilhouettes,
    };

    requestRender();

    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (pacingTimeoutId) clearTimeout(pacingTimeoutId);
      ro.disconnect();
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('change', onControlsChange);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      disposeGroupChildren(cadSurfaceGroup);
      disposeGroupChildren(cadSharpEdgesGroup);
      disposeGroupChildren(cadTangentEdgesGroup);
      disposeGroupChildren(cadSectionEdgesGroup);
      disposeGroupChildren(cadDiagEdgesGroup);
      disposeGroupChildren(cadSilhouetteGroup);
      disposeGroupChildren(cadFallbackEdgesGroup);
      disposeGroupChildren(floorGroup);
      disposeGroupChildren(axesGroup);
      disposeGroupChildren(dimsGroup);
      disposeGroupChildren(planesGroup);
      disposeGroupChildren(sectionPlaneGroup);
      disposeGroupChildren(refAxesGroup);
      disposeGroupChildren(interactiveSectionGroup);
      disposeGroupChildren(previewSectionGroup);
      disposeGroupChildren(removedGhostGroup);
      disposeGroupChildren(faceHoverGroup);
      disposeGroupChildren(faceSelectGroup);
      disposeGroupChildren(boxGroup);
      controls.dispose();
      renderer.dispose();
      sceneRef.current = null;
    };
  }, []);

  // Switch between Perspective and Orthographic camera seamlessly
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;
    const prevCam = ctx.activeCam;
    const targetCam = cameraMode === 'orthographic' ? ctx.orthoCam : ctx.perspCam;
    if (prevCam === targetCam) return;

    targetCam.position.copy(prevCam.position);
    targetCam.quaternion.copy(prevCam.quaternion);
    targetCam.up.copy(prevCam.up);

    const el = containerRef.current;
    const w = el?.clientWidth || 800;
    const h = el?.clientHeight || 600;
    const dist = Math.max(10, prevCam.position.distanceTo(ctx.controls.target));
    if (cameraMode === 'orthographic') {
      const halfH = Math.max(8, dist * Math.tan(THREE.MathUtils.degToRad(36 / 2)));
      ctx.orthoHalfHeight = halfH;
      ctx.updateOrthoFrustum(w, h, halfH);
      ctx.orthoCam.zoom = 1;
      ctx.orthoCam.updateProjectionMatrix();
    } else {
      ctx.perspCam.aspect = w / h;
      ctx.perspCam.updateProjectionMatrix();
    }

    ctx.activeCam = targetCam;
    ctx.controls.object = targetCam;
    ctx.controls.update();
    ctx.requestRender();
  }, [cameraMode]);

  // 1) Build CAD solid geometry, real OCCT B-Rep display edges & silhouette index ONLY when active mesh changes
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;

    disposeGroupChildren(ctx.cadSurfaceGroup);
    disposeGroupChildren(ctx.cadSharpEdgesGroup);
    disposeGroupChildren(ctx.cadTangentEdgesGroup);
    disposeGroupChildren(ctx.cadSectionEdgesGroup);
    disposeGroupChildren(ctx.cadDiagEdgesGroup);
    disposeGroupChildren(ctx.cadSilhouetteGroup);
    disposeGroupChildren(ctx.cadFallbackEdgesGroup);
    disposeGroupChildren(ctx.floorGroup);
    disposeGroupChildren(ctx.axesGroup);
    disposeGroupChildren(ctx.dimsGroup);
    disposeGroupChildren(ctx.planesGroup);
    ctx.lineMaterials = [];
    ctx.silhouetteIndex = null;
    ctx.silhouetteLine = null;
    ctx.lastSilhouetteCount = -1;
    ctx.baseDisplayReport = null;
    ctx.pickTargets = [];

    const usingSection = Boolean(showSectionMesh && sectionMesh);
    const active = usingSection ? sectionMesh : mesh;
    ctx.activeMeshData = active;

    if (active && active.positions.length > 0 && active.indices.length > 0) {
      const hasCap = usingSection && active.faces.some((f) => f.is_cap && f.triangle_count > 0);
      const hasBRepEdges = Boolean(active.display_edges && active.display_edges.length > 0);

      // Lightweight Phong CAD finish: crisp planar/cylindrical contrast
      const bodyMaterial = new THREE.MeshPhongMaterial({
        color: 0xcce2fa,
        specular: 0x355d86,
        shininess: 16,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      });

      const registerFatLines = (segs: LineSegments2 | null, group: THREE.Group) => {
        if (!segs) return;
        group.add(segs);
        ctx.lineMaterials.push(segs.material as LineMaterial);
      };

      if (hasCap) {
        const bodyIndices: number[] = [];
        const bodyTriToFace: number[] = [];
        const capIndices: number[] = [];
        const capTriToFace: number[] = [];
        let firstCapTri = -1;
        let capTriCount = 0;

        for (let fi = 0; fi < active.faces.length; fi++) {
          const f = active.faces[fi];
          if (f.triangle_count <= 0) continue;
          const start = f.first_triangle * 3;
          const end = (f.first_triangle + f.triangle_count) * 3;
          if (f.is_cap) {
            if (firstCapTri < 0) firstCapTri = f.first_triangle;
            capTriCount += f.triangle_count;
            for (let k = start; k < end; k++) capIndices.push(active.indices[k]);
            for (let t = 0; t < f.triangle_count; t++) capTriToFace.push(fi);
          } else {
            for (let k = start; k < end; k++) bodyIndices.push(active.indices[k]);
            for (let t = 0; t < f.triangle_count; t++) bodyTriToFace.push(fi);
          }
        }

        if (bodyIndices.length > 0) {
          const bodyGeo = new THREE.BufferGeometry();
          bodyGeo.setAttribute('position', new THREE.Float32BufferAttribute(active.positions, 3));
          bodyGeo.setIndex(bodyIndices);
          bodyGeo.computeVertexNormals();

          const bodyMesh = new THREE.Mesh(bodyGeo, bodyMaterial);
          ctx.cadSurfaceGroup.add(bodyMesh);
          ctx.pickTargets.push({ mesh: bodyMesh, triToFaceIndex: new Int32Array(bodyTriToFace) });

          if (!hasBRepEdges) {
            const bodyEdges = new THREE.EdgesGeometry(bodyGeo, 22);
            ctx.cadFallbackEdgesGroup.add(
              new THREE.LineSegments(
                bodyEdges,
                new THREE.LineBasicMaterial({ color: CAD_EDGE_COLORS.SHARP, transparent: true, opacity: 0.9 })
              )
            );
          }
        }

        if (capIndices.length > 0) {
          const capGeo = new THREE.BufferGeometry();
          capGeo.setAttribute('position', new THREE.Float32BufferAttribute(active.positions, 3));
          capGeo.setIndex(capIndices);
          const uvs = computePlanarCapUVs(active.positions, active.indices, firstCapTri, capTriCount);
          capGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
          capGeo.computeVertexNormals();

          const style = cutStyleRef.current;
          const capTex = style !== 'COLORED' ? createCapHatchTexture() : null;
          if (capTex) capTex.anisotropy = ctx.maxAnisotropy;
          const capMat = new THREE.MeshPhongMaterial({
            map: capTex ?? undefined,
            color: style === 'COLORED' ? 0xfbbf24 : style === 'COLORED_HATCHED' ? 0xfef3c7 : 0xffffff,
            specular: 0x1d3f63,
            shininess: 8,
            side: THREE.DoubleSide,
            polygonOffset: true,
            polygonOffsetFactor: 0.5,
            polygonOffsetUnits: 0.5,
          });
          capMat.userData.isCapMaterial = true;
          const capMesh = new THREE.Mesh(capGeo, capMat);
          ctx.cadSurfaceGroup.add(capMesh);
          ctx.pickTargets.push({ mesh: capMesh, triToFaceIndex: new Int32Array(capTriToFace) });

          if (!hasBRepEdges) {
            const capEdges = new THREE.EdgesGeometry(capGeo, 8);
            ctx.cadFallbackEdgesGroup.add(
              new THREE.LineSegments(
                capEdges,
                new THREE.LineBasicMaterial({ color: CAD_EDGE_COLORS.SECTION, transparent: true, opacity: 0.95 })
              )
            );
          }
        }
      } else {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(active.positions, 3));
        geo.setIndex(active.indices);
        geo.computeVertexNormals();

        const solidMesh = new THREE.Mesh(geo, bodyMaterial);
        ctx.cadSurfaceGroup.add(solidMesh);
        ctx.pickTargets.push({ mesh: solidMesh, triToFaceIndex: null });

        if (!hasBRepEdges) {
          const edgesGeo = new THREE.EdgesGeometry(geo, 22);
          ctx.cadFallbackEdgesGroup.add(
            new THREE.LineSegments(
              edgesGeo,
              new THREE.LineBasicMaterial({ color: CAD_EDGE_COLORS.SHARP, transparent: true, opacity: 0.9 })
            )
          );
        }
      }

      if (hasBRepEdges && active.display_edges) {
        const split = splitDisplayEdges(active.display_edges);
        const sharpPos = buildSegmentsPositionsFromEdges(split.sharp);
        const tanPos = buildSegmentsPositionsFromEdges(split.tangents);
        const secPos = buildSegmentsPositionsFromEdges(split.section);

        registerFatLines(
          makeFatLineSegments(sharpPos, CAD_EDGE_COLORS.SHARP, 1.2, ctx.viewportSize, 0.96),
          ctx.cadSharpEdgesGroup
        );
        registerFatLines(
          makeFatLineSegments(tanPos, CAD_EDGE_COLORS.TANGENT, 0.85, ctx.viewportSize, 0.72),
          ctx.cadTangentEdgesGroup
        );
        registerFatLines(
          makeFatLineSegments(secPos, CAD_EDGE_COLORS.SECTION, 1.5, ctx.viewportSize, 0.98),
          ctx.cadSectionEdgesGroup
        );

        const diag = buildDiagnosticPositionsAndColors(split.allValid);
        if (diag.positions.length >= 6) {
          const dGeo = new THREE.BufferGeometry();
          dGeo.setAttribute('position', new THREE.BufferAttribute(diag.positions, 3));
          dGeo.setAttribute('color', new THREE.BufferAttribute(diag.colors, 3));
          const dMat = new THREE.LineBasicMaterial({ vertexColors: true });
          ctx.cadDiagEdgesGroup.add(new THREE.LineSegments(dGeo, dMat));
        }

        const baseReport: DisplayGeometryReport = active.display_geometry_report
          ? { ...active.display_geometry_report }
          : {
              backend: 'OCCT_BREP',
              topologicalEdgeCount: active.display_edges.length,
              countsByKind: {
                SHARP_UNCLASSIFIED: split.sharp.length,
                TANGENT_G1: split.tangents.length,
                SECTION_BOUNDARY: split.section.length,
              },
              displayedStaticEdgeCount: split.sharp.length + split.section.length,
              silhouetteSegmentCount: 0,
              extractMs: 0,
              classifyMs: 0,
              discretizeMs: 0,
              warnings: [],
              fallbackReasons: [],
            };
        ctx.baseDisplayReport = baseReport;
        onDisplayReportRef.current?.(baseReport);
      } else {
        const fallbackReport: DisplayGeometryReport = {
          backend: 'MESH_FALLBACK',
          topologicalEdgeCount: 0,
          countsByKind: {},
          displayedStaticEdgeCount: 0,
          silhouetteSegmentCount: 0,
          extractMs: 0,
          classifyMs: 0,
          discretizeMs: 0,
          warnings: ['Modalità fallback mesh attiva'],
          fallbackReasons: ['Spigoli B-Rep OCCT non disponibili; uso fallback su mesh (EdgesGeometry).'],
        };
        ctx.baseDisplayReport = fallbackReport;
        onDisplayReportRef.current?.(fallbackReport);
      }

      // Dynamic camera-dependent silhouette index (zero HTTP calls per frame)
      const silIndex = buildSilhouetteIndex(active);
      ctx.silhouetteIndex = silIndex;
      if (silIndex.entries.length > 0) {
        const silGeo = new THREE.BufferGeometry();
        const silAttr = new THREE.BufferAttribute(silIndex.buffer, 3);
        silAttr.setUsage(THREE.DynamicDrawUsage);
        silGeo.setAttribute('position', silAttr);
        silGeo.setDrawRange(0, 0);
        const silLine = new THREE.LineSegments(
          silGeo,
          new THREE.LineBasicMaterial({
            color: CAD_EDGE_COLORS.SILHOUETTE,
            transparent: true,
            opacity: 0.92,
          })
        );
        silLine.frustumCulled = false;
        ctx.silhouetteLine = silLine;
        ctx.cadSilhouetteGroup.add(silLine);
      }

      ctx.activeBounds = active.bounds;
      const metrics = computeBoundsMetrics(active.bounds);
      ctx.fitCenter.set(metrics.center[0], metrics.center[1], metrics.center[2]);
      ctx.fitDist = metrics.diag * 1.65;

      const lightSpan = Math.max(80, metrics.maxExtent * 1.9);
      ctx.keyLight.position.set(
        metrics.center[0] + lightSpan * 1.1,
        metrics.center[1] + lightSpan * 1.6,
        metrics.center[2] + lightSpan * 1.25
      );
      ctx.keyLight.target.position.copy(ctx.fitCenter);
      ctx.keyLight.target.updateMatrixWorld();
      ctx.fillLight.position.set(
        metrics.center[0] - lightSpan * 1.4,
        metrics.center[1] + lightSpan * 0.55,
        metrics.center[2] - lightSpan * 1.1
      );
      ctx.rimLight.position.set(
        metrics.center[0] - lightSpan * 0.5,
        metrics.center[1] + lightSpan * 1.2,
        metrics.center[2] - lightSpan * 1.6
      );
    } else {
      onDisplayReportRef.current?.(null);
    }

    // Build static bounds helpers once per geometry change
    const b = ctx.activeBounds;
    const metrics = computeBoundsMetrics(b);
    ctx.floorGroup.add(buildTechnicalFloorGroup(b, ctx.maxAnisotropy));
    ctx.axesGroup.add(buildAxisTriadGroup(b, ctx.maxAnisotropy));
    if (active) {
      ctx.dimsGroup.add(
        buildBoundingAndDimensionsGroup(b, ctx.maxAnisotropy, {
          showBounds: true,
          showDimensions: true,
        })
      );
    }

    const planeSize = Math.max(80, metrics.maxExtent * 1.5);
    const planeConfigs: Array<{ rot: [number, number, number]; color: number }> = [
      { rot: [0, 0, 0], color: 0x2563eb },
      { rot: [Math.PI / 2, 0, 0], color: 0x16a34a },
      { rot: [0, Math.PI / 2, 0], color: 0xd97706 },
    ];
    for (const cfg of planeConfigs) {
      const pg = new THREE.PlaneGeometry(planeSize, planeSize);
      const pm = new THREE.MeshBasicMaterial({
        color: cfg.color,
        transparent: true,
        opacity: 0.065,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const pmMesh = new THREE.Mesh(pg, pm);
      pmMesh.rotation.set(...cfg.rot);
      pmMesh.position.copy(ctx.fitCenter);
      ctx.planesGroup.add(pmMesh);

      const edgeGeo = new THREE.EdgesGeometry(pg);
      const edgeLine = new THREE.LineSegments(
        edgeGeo,
        new THREE.LineBasicMaterial({ color: cfg.color, transparent: true, opacity: 0.35 })
      );
      edgeLine.rotation.set(...cfg.rot);
      edgeLine.position.copy(ctx.fitCenter);
      ctx.planesGroup.add(edgeLine);
    }

    // Apply current displayMode visibility right after rebuilding
    const dm = displayModeRef.current;
    const hasBRep = Boolean(ctx.baseDisplayReport && ctx.baseDisplayReport.backend !== 'MESH_FALLBACK');
    ctx.cadSurfaceGroup.visible = dm !== 'wireframe_cad';
    ctx.cadSharpEdgesGroup.visible =
      hasBRep && (dm === 'shaded_edges' || dm === 'shaded_edges_tangents' || dm === 'wireframe_cad');
    ctx.cadSectionEdgesGroup.visible =
      hasBRep && (dm === 'shaded_edges' || dm === 'shaded_edges_tangents' || dm === 'wireframe_cad');
    ctx.cadTangentEdgesGroup.visible =
      hasBRep && (dm === 'shaded_edges_tangents' || dm === 'wireframe_cad');
    ctx.cadSilhouetteGroup.visible =
      dm === 'shaded_edges' || dm === 'shaded_edges_tangents' || dm === 'wireframe_cad';
    ctx.cadDiagEdgesGroup.visible = hasBRep && dm === 'diagnostics';
    ctx.cadFallbackEdgesGroup.visible = !hasBRep && dm !== 'shaded';

    ctx.refreshSilhouettes();
    ctx.requestRender();
  }, [mesh, sectionMesh, showSectionMesh, cutSurfaceStyle]);

  // 2) O(1) Visibility toggles & ViewportDisplayMode switch without touching BufferGeometry
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;
    ctx.cadGroup.visible = showObject;
    const hasBRep = Boolean(ctx.baseDisplayReport && ctx.baseDisplayReport.backend !== 'MESH_FALLBACK');
    ctx.cadSurfaceGroup.visible = displayMode !== 'wireframe_cad';
    ctx.cadSharpEdgesGroup.visible =
      hasBRep && (displayMode === 'shaded_edges' || displayMode === 'shaded_edges_tangents' || displayMode === 'wireframe_cad');
    ctx.cadSectionEdgesGroup.visible =
      hasBRep && (displayMode === 'shaded_edges' || displayMode === 'shaded_edges_tangents' || displayMode === 'wireframe_cad');
    ctx.cadTangentEdgesGroup.visible =
      hasBRep && (displayMode === 'shaded_edges_tangents' || displayMode === 'wireframe_cad');
    ctx.cadSilhouetteGroup.visible =
      displayMode === 'shaded_edges' || displayMode === 'shaded_edges_tangents' || displayMode === 'wireframe_cad';
    ctx.cadDiagEdgesGroup.visible = hasBRep && displayMode === 'diagnostics';
    ctx.cadFallbackEdgesGroup.visible = !hasBRep && displayMode !== 'shaded';

    ctx.floorGroup.visible = showGrid;
    ctx.axesGroup.visible = showAxes;
    ctx.dimsGroup.visible = mode === 'model3d' && showDimensions;
    ctx.planesGroup.visible = showPlanes;
    if (ctx.cadSilhouetteGroup.visible) ctx.refreshSilhouettes();
    ctx.requestRender();
  }, [mode, showObject, showGrid, showAxes, showDimensions, showPlanes, displayMode]);

  // 2b) Selected face highlight & 3D normal ArrowHelper preview
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;
    disposeGroupChildren(ctx.faceSelectGroup);
    if (!facePickMode) {
      ctx.hoveredFaceId = null;
      disposeGroupChildren(ctx.faceHoverGroup);
    }

    const active = ctx.activeMeshData;
    if (mode === 'model3d' && selectedFacePreview && active) {
      const fIdx = active.faces.findIndex((f) => f.id === selectedFacePreview.faceId);
      if (fIdx >= 0) {
        const overlay = buildFaceOverlayMesh(active, fIdx, 0xf59e0b, 0.36);
        if (overlay) ctx.faceSelectGroup.add(overlay);
      }

      const metrics = computeBoundsMetrics(active.bounds);
      const arrowLen = Math.max(16, metrics.diag * 0.28);
      const rawDir = new THREE.Vector3(...selectedFacePreview.normal).normalize();
      if (selectedFacePreview.inverted) rawDir.negate();
      const origin = new THREE.Vector3(...selectedFacePreview.point);
      const arrowColor = selectedFacePreview.isUnstable ? 0xd97706 : 0x0284c7;
      const arrow = new THREE.ArrowHelper(
        rawDir,
        origin,
        arrowLen,
        arrowColor,
        arrowLen * 0.24,
        arrowLen * 0.14
      );
      ctx.faceSelectGroup.add(arrow);

      const dotGeo = new THREE.SphereGeometry(Math.max(0.8, arrowLen * 0.055), 12, 12);
      const dotMat = new THREE.MeshBasicMaterial({ color: arrowColor });
      const dot = new THREE.Mesh(dotGeo, dotMat);
      dot.position.copy(origin);
      ctx.faceSelectGroup.add(dot);
    }

    ctx.requestRender();
  }, [mode, mesh, sectionMesh, showSectionMesh, facePickMode, selectedFacePreview]);

  // 3) Single-plane section preview & concurrent-plane auxiliary projection preview (+ common intersection line)
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;
    disposeGroupChildren(ctx.sectionPlaneGroup);

    const active = showSectionMesh && sectionMesh ? sectionMesh : mesh;
    if (mode !== 'model3d' || !active || (!showSectionPlane && !auxiliaryPlanePreview)) {
      ctx.requestRender();
      return;
    }

    const metrics = computeBoundsMetrics(active.bounds);
    const center = new THREE.Vector3(metrics.center[0], metrics.center[1], metrics.center[2]);

    if (showSectionPlane) {
      const planeSpan = Math.max(48, metrics.diag * 1.12);
      const dir = viewDirInTeaching(sectionViewKind).normalize();
      const centerPos = center.clone().addScaledVector(dir, sectionOffsetMm);

      const secPlaneGeo = new THREE.PlaneGeometry(planeSpan, planeSpan);
      const secPlaneMat = new THREE.MeshBasicMaterial({
        color: 0x0284c7,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const secPlaneMesh = new THREE.Mesh(secPlaneGeo, secPlaneMat);
      secPlaneMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
      secPlaneMesh.position.copy(centerPos);
      ctx.sectionPlaneGroup.add(secPlaneMesh);

      const borderGeo = new THREE.EdgesGeometry(secPlaneGeo);
      const borderLine = new THREE.LineSegments(
        borderGeo,
        new THREE.LineBasicMaterial({ color: 0x0369a1, transparent: true, opacity: 0.92 })
      );
      borderLine.quaternion.copy(secPlaneMesh.quaternion);
      borderLine.position.copy(centerPos);
      ctx.sectionPlaneGroup.add(borderLine);
    }

    if (auxiliaryPlanePreview) {
      const span = Math.max(42, metrics.diag * 0.96);
      const parentBasis = viewBasisInTeaching(auxiliaryPlanePreview.parentViewId);
      const parentN = parentBasis.dir.clone().normalize();

      // Parent reference plane (subtle slate/sky)
      const refGeo = new THREE.PlaneGeometry(span, span);
      const refMesh = new THREE.Mesh(
        refGeo,
        new THREE.MeshBasicMaterial({
          color: 0x0ea5e9,
          transparent: true,
          opacity: 0.08,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      refMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), parentN);
      refMesh.position.copy(center);
      ctx.sectionPlaneGroup.add(refMesh);
      const refBorder = new THREE.LineSegments(
        new THREE.EdgesGeometry(refGeo),
        new THREE.LineBasicMaterial({ color: 0x0284c7, transparent: true, opacity: 0.55 })
      );
      refBorder.quaternion.copy(refMesh.quaternion);
      refBorder.position.copy(center);
      ctx.sectionPlaneGroup.add(refBorder);

      // Compute auxiliary normal & intersection axis d = normalize(n1 × n2)
      let auxN: THREE.Vector3;
      let hingeDir: THREE.Vector3;
      if (auxiliaryPlanePreview.normal) {
        auxN = new THREE.Vector3(
          auxiliaryPlanePreview.normal[0],
          auxiliaryPlanePreview.normal[1],
          auxiliaryPlanePreview.normal[2]
        ).normalize();
        if (auxiliaryPlanePreview.inverted) auxN.negate();
        const cr = new THREE.Vector3().crossVectors(parentN, auxN);
        hingeDir = cr.length() > 1e-4 ? cr.normalize() : parentBasis.right.clone().normalize();
        if (Math.abs(auxiliaryPlanePreview.tiltAngleDeg) > 1e-4) {
          auxN.applyAxisAngle(hingeDir, (auxiliaryPlanePreview.tiltAngleDeg * Math.PI) / 180).normalize();
        }
      } else {
        hingeDir = parentBasis.right.clone().normalize();
        auxN = parentN
          .clone()
          .applyAxisAngle(hingeDir, (auxiliaryPlanePreview.tiltAngleDeg * Math.PI) / 180)
          .normalize();
        if (auxiliaryPlanePreview.inverted) auxN.negate();
      }

      const auxCenter = auxiliaryPlanePreview.origin
        ? new THREE.Vector3(
            auxiliaryPlanePreview.origin[0],
            auxiliaryPlanePreview.origin[1],
            auxiliaryPlanePreview.origin[2]
          )
        : center.clone();

      const showRelation = auxiliaryPlanePreview.showRelation !== false;
      const isPartial = auxiliaryPlanePreview.displayMode === 'PARTIAL';

      // Auxiliary plane (indigo translucent; compact domain for PARTIAL mode)
      const auxSpan = isPartial ? Math.max(28, span * 0.62) : span;
      const auxGeo = new THREE.PlaneGeometry(auxSpan, auxSpan);
      const auxMesh = new THREE.Mesh(
        auxGeo,
        new THREE.MeshBasicMaterial({
          color: 0x6366f1,
          transparent: true,
          opacity: isPartial ? 0.24 : 0.18,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      auxMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), auxN);
      auxMesh.position.copy(auxCenter);
      ctx.sectionPlaneGroup.add(auxMesh);

      const auxBorder = new THREE.LineSegments(
        new THREE.EdgesGeometry(auxGeo),
        new THREE.LineBasicMaterial({ color: 0x4338ca, transparent: true, opacity: 0.95 })
      );
      auxBorder.quaternion.copy(auxMesh.quaternion);
      auxBorder.position.copy(auxCenter);
      ctx.sectionPlaneGroup.add(auxBorder);

      // Common intersection axis line between the two concurrent planes (bold amber, always visible through solid)
      const axisAnchor = center.clone();
      const axisLen = span * 1.38;
      const axisRadius = Math.max(0.28, metrics.diag * 0.0055);
      const axisGeo = new THREE.CylinderGeometry(axisRadius, axisRadius, axisLen, 12);
      const axisMat = new THREE.MeshBasicMaterial({
        color: 0xd97706,
        transparent: true,
        opacity: 0.95,
        depthTest: false,
        depthWrite: false,
      });
      const axisTube = new THREE.Mesh(axisGeo, axisMat);
      axisTube.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), hingeDir);
      axisTube.position.copy(axisAnchor);
      axisTube.renderOrder = 20;
      ctx.sectionPlaneGroup.add(axisTube);

      const axisPts = [
        axisAnchor.clone().addScaledVector(hingeDir, -axisLen * 0.56),
        axisAnchor.clone().addScaledVector(hingeDir, axisLen * 0.56),
      ];
      const axisLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(axisPts),
        new THREE.LineBasicMaterial({ color: 0xb45309, transparent: true, opacity: 1, depthTest: false })
      );
      axisLine.renderOrder = 21;
      ctx.sectionPlaneGroup.add(axisLine);

      // Observer viewing direction arrow pointing along line of sight (-auxN) toward the face
      const arrowLen = Math.max(14, metrics.diag * 0.26);
      const sightDir = auxN.clone().negate();
      const arrowStart = auxCenter.clone().addScaledVector(auxN, arrowLen * 1.15);
      const arrow = new THREE.ArrowHelper(
        sightDir,
        arrowStart,
        arrowLen,
        0x4338ca,
        arrowLen * 0.26,
        arrowLen * 0.16
      );
      arrow.renderOrder = 22;
      ctx.sectionPlaneGroup.add(arrow);

      if (showRelation) {
        // Highlight picked reference point on inclined face
        const spotGeo = new THREE.SphereGeometry(Math.max(0.8, metrics.diag * 0.014), 14, 14);
        const spotMesh = new THREE.Mesh(
          spotGeo,
          new THREE.MeshBasicMaterial({
            color: 0x4f46e5,
            transparent: true,
            opacity: 0.9,
            depthTest: false,
            depthWrite: false,
          })
        );
        spotMesh.position.copy(auxCenter);
        spotMesh.renderOrder = 23;
        ctx.sectionPlaneGroup.add(spotMesh);

        // Subtle parent-to-auxiliary dihedral guide connecting parent origin, intersection axis foot, and face center
        const delta = auxCenter.clone().sub(axisAnchor);
        const axisFoot = axisAnchor.clone().addScaledVector(hingeDir, delta.dot(hingeDir));
        const guideGeo = new THREE.BufferGeometry().setFromPoints([
          center,
          axisFoot,
          auxCenter,
        ]);
        const guideMat = new THREE.LineDashedMaterial({
          color: 0x0284c7,
          dashSize: Math.max(1.5, metrics.diag * 0.025),
          gapSize: Math.max(1.0, metrics.diag * 0.018),
          transparent: true,
          opacity: 0.85,
          depthTest: false,
        });
        const guideLine = new THREE.Line(guideGeo, guideMat);
        guideLine.computeLineDistances();
        guideLine.renderOrder = 19;
        ctx.sectionPlaneGroup.add(guideLine);

        // Subtle footprint marker on parent plane along parent viewing direction
        const parentArrowLen = Math.max(10, metrics.diag * 0.18);
        const parentSightDir = parentN.clone().negate();
        const pArrow = new THREE.ArrowHelper(
          parentSightDir,
          center.clone().addScaledVector(parentN, span * 0.35 + parentArrowLen),
          parentArrowLen,
          0x0284c7,
          parentArrowLen * 0.25,
          parentArrowLen * 0.14
        );
        ctx.sectionPlaneGroup.add(pArrow);
      }
    }

    ctx.requestRender();
  }, [
    mode,
    mesh,
    sectionMesh,
    showSectionMesh,
    showSectionPlane,
    sectionViewKind,
    sectionOffsetMm,
    auxiliaryPlanePreview,
  ]);

  // 3b) Interactive 3D reference axes, single-plane manipulator, concurrent radial half-planes, live clipping & removed ghost
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;

    disposeGroupChildren(ctx.refAxesGroup);
    disposeGroupChildren(ctx.interactiveSectionGroup);
    disposeGroupChildren(ctx.previewSectionGroup);
    disposeGroupChildren(ctx.removedGhostGroup);
    ctx.overlayLineMaterials = [];
    ctx.rotatorHandle = null;

    const applyClipPlanes = (planes: THREE.Plane[]) => {
      const targetGroups = [
        ctx.cadSurfaceGroup,
        ctx.cadSharpEdgesGroup,
        ctx.cadTangentEdgesGroup,
        ctx.cadSectionEdgesGroup,
        ctx.cadSilhouetteGroup,
        ctx.cadFallbackEdgesGroup,
      ];
      for (const g of targetGroups) {
        g.traverse((obj) => {
          const mat = (obj as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
          if (!mat) return;
          const mats = Array.isArray(mat) ? mat : [mat];
          for (const m of mats) {
            if ((m as THREE.Material & { clippingPlanes?: THREE.Plane[] }).clippingPlanes !== undefined) {
              (m as THREE.Material & { clippingPlanes: THREE.Plane[] }).clippingPlanes = planes;
              m.needsUpdate = true;
            }
          }
        });
      }
    };

    if (mode !== 'model3d' || !mesh || !sectionToolOpen) {
      visibleAxesRef.current = [];
      applyClipPlanes([]);
      ctx.requestRender();
      return;
    }

    const filteredAxes = referenceAxes.filter((ax) => {
      if (ax.priority === 'PRIMARY') return showPrimaryAxes;
      if (ax.priority === 'FUNCTIONAL') return showFunctionalAxes;
      return showAuxiliaryAxes;
    });
    visibleAxesRef.current = filteredAxes;

    if (filteredAxes.length > 0) {
      const axesGroup = buildTwoPassAxisGroup(
        filteredAxes,
        mesh.bounds,
        ctx.viewportSize,
        {
          selectedFirstId: selectedFirstAxisId,
          selectedSecondId: selectedSecondAxisId,
          selectedThirdId: selectedThirdAxisId,
          hoveredId: hoveredAxisId,
          incompatibleId: incompatibleAxisId,
          sectionTab,
        },
        ctx.overlayLineMaterials
      );
      ctx.refAxesGroup.add(axesGroup);
    }

    let liveClipPlane: THREE.Plane | null = null;
    let ghostOppositeClipPlane: THREE.Plane | null = null;

    if (sectionTab === 'concurrent' && concurrentSection && concurrentSection.valid) {
      const concGroup = buildConcurrentHalfPlanesOverlay({
        def: concurrentSection,
        mesh,
        bounds: mesh.bounds,
        viewportSize: ctx.viewportSize,
        showPlanes: showInteractivePlane,
        showTrace: showIntersectionTrace,
        showArrows: showObservationArrow,
        unfoldingAnim,
        lineMaterialsOut: ctx.overlayLineMaterials,
      });
      ctx.interactiveSectionGroup.add(concGroup);
    } else if (sectionTab !== 'concurrent') {
      if (previewParametricSection && previewParametricSection.valid) {
        const prevBuilt = buildSingleSectionOverlay({
          def: previewParametricSection,
          mesh,
          bounds: mesh.bounds,
          viewportSize: ctx.viewportSize,
          showPlane: showInteractivePlane,
          showTrace: showIntersectionTrace,
          showArrow: false,
          isPreview: true,
          enableRotator: false,
          lineMaterialsOut: ctx.overlayLineMaterials,
        });
        ctx.previewSectionGroup.add(prevBuilt.group);
      }

      if (parametricSection && parametricSection.valid) {
        const rotatorAxis =
          parametricSection.mode === 'AXIS_ANGLE' && parametricSection.firstAxisId
            ? referenceAxes.find((a) => a.id === parametricSection.firstAxisId) ?? null
            : null;
        const built = buildSingleSectionOverlay({
          def: parametricSection,
          mesh,
          bounds: mesh.bounds,
          viewportSize: ctx.viewportSize,
          showPlane: showInteractivePlane,
          showTrace: showIntersectionTrace,
          showArrow: showObservationArrow,
          enableRotator: true,
          rotatorAxis,
          lineMaterialsOut: ctx.overlayLineMaterials,
        });
        ctx.interactiveSectionGroup.add(built.group);
        ctx.rotatorHandle = built.rotatorHandle;

        // Compute fast local Three.js clipping plane (keeps retained side visible)
        const nVec = new THREE.Vector3(...parametricSection.planeNormal).normalize();
        const oVec = new THREE.Vector3(...parametricSection.planeOrigin);
        // Three.js keeps points where normal·p + constant >= 0
        const keepNormal =
          parametricSection.retainedSide === 'POSITIVE' ? nVec.clone() : nVec.clone().negate();
        liveClipPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(keepNormal, oVec);
        ghostOppositeClipPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(
          keepNormal.clone().negate(),
          oVec
        );
      }
    }

    if (enableLiveClipping && !showSectionMesh && liveClipPlane) {
      applyClipPlanes([liveClipPlane]);
    } else {
      applyClipPlanes([]);
    }

    if (showRemovedPart && (removedSectionMesh || (ghostOppositeClipPlane && showSectionMesh))) {
      const ghost = buildGhostRemovedMeshGroup(
        removedSectionMesh,
        mesh,
        removedSectionMesh ? null : ghostOppositeClipPlane
      );
      ctx.removedGhostGroup.add(ghost);
    }

    ctx.requestRender();
  }, [
    mode,
    mesh,
    sectionToolOpen,
    sectionTab,
    referenceAxes,
    showPrimaryAxes,
    showFunctionalAxes,
    showAuxiliaryAxes,
    selectedFirstAxisId,
    selectedSecondAxisId,
    selectedThirdAxisId,
    hoveredAxisId,
    incompatibleAxisId,
    parametricSection,
    previewParametricSection,
    concurrentSection,
    showInteractivePlane,
    showIntersectionTrace,
    showObservationArrow,
    enableLiveClipping,
    showSectionMesh,
    showRemovedPart,
    removedSectionMesh,
    unfoldingAnim,
  ]);

  // 4) Fit camera cleanly on modelId, resetSignal, or mode changes
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;
    const el = containerRef.current;
    const aspect = (el?.clientWidth || 800) / Math.max(1, el?.clientHeight || 600);
    const pose = computePresetPose(mode === 'box' ? 'box' : 'isometric', ctx.activeBounds, aspect, 36);

    if (resetSignal === 0 || ctx.isSoftwareGl) {
      ctx.applyCameraImmediate(pose.position, pose.target, pose.up, pose.orthoHalfHeight);
    } else {
      ctx.transition.goalPos.set(...pose.position);
      ctx.transition.goalTarget.set(...pose.target);
      ctx.transition.goalUp.set(...pose.up);
      ctx.transition.goalOrthoHalfH = pose.orthoHalfHeight;
      ctx.transition.active = true;
      ctx.requestRender();
    }
  }, [modelId, resetSignal, mode]);

  // 5) Smooth camera preset transitions (ISO, FRONTE, ALTO, DESTRA, SINISTRA)
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx || !cameraPresetSignal) return;
    const el = containerRef.current;
    const aspect = (el?.clientWidth || 800) / Math.max(1, el?.clientHeight || 600);
    const pose = computePresetPose(cameraPresetSignal.preset, ctx.activeBounds, aspect, 36);

    if (ctx.isSoftwareGl) {
      ctx.applyCameraImmediate(pose.position, pose.target, pose.up, pose.orthoHalfHeight);
    } else {
      ctx.transition.goalPos.set(...pose.position);
      ctx.transition.goalTarget.set(...pose.target);
      ctx.transition.goalUp.set(...pose.up);
      ctx.transition.goalOrthoHalfH = pose.orthoHalfHeight;
      ctx.transition.active = true;
      ctx.requestRender();
    }
  }, [cameraPresetSignal]);

  // 6) Build Projection Cube faces ONCE per model/projection change (zero rebuild during unfold animation!)
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;

    disposeGroupChildren(ctx.boxGroup);
    ctx.boxFaceGroups.clear();
    ctx.boxGlassMats = [];
    ctx.boxRayLines = null;

    if (mode !== 'box' || !box || !box.frames.length) {
      ctx.boxGroup.visible = false;
      ctx.requestRender();
      return;
    }

    ctx.boxGroup.visible = true;
    const baseFrame = box.frames[0];
    const metrics = computeBoundsMetrics(ctx.activeBounds);
    const badgeHeight = Math.max(5.5, Math.min(12, metrics.diag * 0.06));

    for (const [name, pose] of Object.entries(baseFrame)) {
      const faceGroup = new THREE.Group();
      faceGroup.matrixAutoUpdate = false;
      const hw = pose.width / 2;
      const hh = pose.height / 2;
      const isFront = name === 'FRONT';

      const planeGeo = new THREE.PlaneGeometry(pose.width, pose.height);
      const planeMat = new THREE.MeshBasicMaterial({
        color: isFront ? 0xdbeafe : 0xf1f5f9,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      ctx.boxGlassMats.push(planeMat);
      faceGroup.add(new THREE.Mesh(planeGeo, planeMat));

      const borderPts = [
        new THREE.Vector3(-hw, -hh, 0),
        new THREE.Vector3(hw, -hh, 0),
        new THREE.Vector3(hw, hh, 0),
        new THREE.Vector3(-hw, hh, 0),
        new THREE.Vector3(-hw, -hh, 0),
      ];
      const borderGeo = new THREE.BufferGeometry().setFromPoints(borderPts);
      const borderMat = new THREE.LineBasicMaterial({
        color: isFront ? 0x0284c7 : 0x64748b,
        transparent: true,
        opacity: isFront ? 0.95 : 0.72,
      });
      faceGroup.add(new THREE.Line(borderGeo, borderMat));

      const labelSprite = createCrispLabelSprite(name, {
        color: isFront ? '#0369a1' : '#0f172a',
        fontPx: 40,
        worldHeight: badgeHeight,
        maxAnisotropy: ctx.maxAnisotropy,
        bgFill: 'rgba(255, 255, 255, 0.95)',
        borderColor: isFront ? '#0284c7' : '#64748b',
      });
      labelSprite.position.set(0, hh - badgeHeight * 0.72, 0.6);
      faceGroup.add(labelSprite);

      const proj = faceProjections?.[name];
      if (proj) {
        const visibleVerts: number[] = [];
        const hiddenVerts: number[] = [];
        const centerVerts: number[] = [];
        const tangentVerts: number[] = [];

        for (const s of proj.strokes) {
          if (s.points.length < 2) continue;
          const isCenter =
            s.kind === 'CENTERLINE' ||
            s.kind === 'CENTERMARK' ||
            s.kind === 'PITCH_CIRCLE' ||
            s.kind === 'SYMMETRY_AXIS';
          const isTangent =
            s.kind === 'TANGENT_FILLET' ||
            s.geometryRole === 'TANGENT_EDGE' ||
            s.geometryRole === 'SEAM_EDGE';
          if (isCenter) {
            const segs = buildChainLineSegments3D(s.points, {
              zOffset: 0.25,
              diag: metrics.diag,
              kind: s.kind,
            });
            for (let i = 0; i < segs.length; i++) centerVerts.push(segs[i]);
          } else if (s.visibility === 'HIDDEN') {
            const segs = buildHiddenDashedSegments3D(s.points, {
              zOffset: 0.25,
              diag: metrics.diag,
            });
            for (let i = 0; i < segs.length; i++) hiddenVerts.push(segs[i]);
          } else if (isTangent) {
            for (let i = 0; i < s.points.length - 1; i++) {
              const [x0, y0] = s.points[i];
              const [x1, y1] = s.points[i + 1];
              tangentVerts.push(x0, y0, 0.25, x1, y1, 0.25);
            }
          } else {
            for (let i = 0; i < s.points.length - 1; i++) {
              const [x0, y0] = s.points[i];
              const [x1, y1] = s.points[i + 1];
              visibleVerts.push(x0, y0, 0.25, x1, y1, 0.25);
            }
          }
        }

        if (visibleVerts.length > 0) {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(visibleVerts, 3));
          const ln = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x0f172a }));
          ln.userData.lineCategory = 'visible';
          faceGroup.add(ln);
        }
        if (tangentVerts.length > 0) {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(tangentVerts, 3));
          const ln = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x637c93 }));
          ln.userData.lineCategory = 'tangent';
          ln.visible = boxShowTangents;
          faceGroup.add(ln);
        }
        if (hiddenVerts.length > 0) {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(hiddenVerts, 3));
          const ln = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x475569 }));
          ln.userData.lineCategory = 'hidden';
          ln.visible = boxShowHidden;
          faceGroup.add(ln);
        }
        if (centerVerts.length > 0) {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(centerVerts, 3));
          const ln = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x0284c7 }));
          ln.userData.lineCategory = 'center';
          ln.visible = boxShowCenters;
          faceGroup.add(ln);
        }
      }

      ctx.boxFaceGroups.set(name, faceGroup);
      ctx.boxGroup.add(faceGroup);
    }

    if (mesh) {
      const b = mesh.bounds;
      const corners: THREE.Vector3[] = [
        new THREE.Vector3(b[0], b[1], b[2]),
        new THREE.Vector3(b[3], b[1], b[2]),
        new THREE.Vector3(b[3], b[4], b[2]),
        new THREE.Vector3(b[0], b[4], b[2]),
        new THREE.Vector3(b[0], b[1], b[5]),
        new THREE.Vector3(b[3], b[1], b[5]),
        new THREE.Vector3(b[3], b[4], b[5]),
        new THREE.Vector3(b[0], b[4], b[5]),
      ];

      const rayVerts: number[] = [];
      for (const pose of Object.values(baseFrame)) {
        const fc = new THREE.Vector3(...pose.center);
        const fn = new THREE.Vector3(...pose.normal);
        for (const pt of corners) {
          const dist = _tmpPos.copy(pt).sub(fc).dot(fn);
          const onPlane = _tmpTarget.copy(pt).addScaledVector(fn, -dist);
          rayVerts.push(pt.x, pt.y, pt.z, onPlane.x, onPlane.y, onPlane.z);
        }
      }

      if (rayVerts.length > 0) {
        const rayGeo = new THREE.BufferGeometry();
        rayGeo.setAttribute('position', new THREE.Float32BufferAttribute(rayVerts, 3));
        const rayMat = new THREE.LineDashedMaterial({
          color: 0x0284c7,
          dashSize: 2.2,
          gapSize: 2.2,
          transparent: true,
          opacity: 0.42,
        });
        const rayLines = new THREE.LineSegments(rayGeo, rayMat);
        rayLines.computeLineDistances();
        ctx.boxRayLines = rayLines;
        ctx.boxGroup.add(rayLines);
      }
    }

    ctx.requestRender();
  }, [mode, box, faceProjections, mesh]);

  // 7) O(1) Zero-Allocation Projection Cube animation & slider updates
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx || mode !== 'box' || !box || !box.frames.length) return;

    const idx = Math.max(0, Math.min(box.frames.length - 1, Math.round(boxProgress * (box.frames.length - 1))));
    const frame = box.frames[idx];
    const clampedOpacity = Math.max(0.02, Math.min(0.92, boxFaceOpacity));

    for (const [name, pose] of Object.entries(frame)) {
      const faceGroup = ctx.boxFaceGroups.get(name);
      if (!faceGroup) continue;
      _tmpBasisR.set(...pose.right);
      _tmpBasisU.set(...pose.up);
      _tmpBasisN.set(...pose.normal);
      _tmpBasisC.set(...pose.center);
      faceGroup.matrix.makeBasis(_tmpBasisR, _tmpBasisU, _tmpBasisN);
      faceGroup.matrix.setPosition(_tmpBasisC);
      faceGroup.matrixWorldNeedsUpdate = true;
    }

    for (const mat of ctx.boxGlassMats) {
      mat.opacity = clampedOpacity;
    }

    if (ctx.boxRayLines) {
      const visibleRays = showProjectionRays && boxProgress < 0.25;
      ctx.boxRayLines.visible = visibleRays;
      if (visibleRays) {
        (ctx.boxRayLines.material as THREE.LineDashedMaterial).opacity = 0.42 * (1 - boxProgress * 4);
      }
    }

    for (const [, faceGroup] of ctx.boxFaceGroups) {
      for (const child of faceGroup.children) {
        const cat = child.userData.lineCategory as string | undefined;
        if (cat === 'hidden') child.visible = boxShowHidden;
        else if (cat === 'center') child.visible = boxShowCenters;
        else if (cat === 'tangent') child.visible = boxShowTangents;
      }
    }

    ctx.requestRender();
  }, [mode, box, boxProgress, boxFaceOpacity, showProjectionRays, boxShowHidden, boxShowCenters, boxShowTangents]);

  return (
    <div className="relative h-full w-full overflow-hidden select-none">
      <div
        ref={containerRef}
        data-testid="cad-viewport"
        data-model-id={modelId ?? ''}
        data-display-mode={displayMode}
        data-projection-ready={String(projectionReady)}
        data-box-ready={String(mode === 'box' && Boolean(box && box.frames.length > 0))}
        data-face-pick-mode={String(facePickMode)}
        className={`h-full w-full ${facePickMode ? 'cursor-crosshair' : ''}`}
      />
      {onSelectCameraPreset && (
        <div
          className={`pointer-events-none absolute top-3 z-20 transition-[right] duration-200 ${
            sectionToolOpen ? 'right-[356px]' : 'right-3'
          }`}
        >
          <OrientationGizmo
            basis={gizmoState.basis}
            activePreset={gizmoState.activePreset}
            mesh={showSectionMesh && sectionMesh ? sectionMesh : mesh}
            onSelectPreset={(preset) => onSelectCameraPreset(preset)}
          />
        </div>
      )}
      {axisTooltip && !overlapMenu && sectionToolOpen && (
        <div
          className="pointer-events-none absolute z-30 rounded-lg border border-slate-300 bg-white/95 px-2.5 py-1.5 text-[11px] leading-snug text-slate-800 shadow-lg"
          style={{
            left: Math.min(axisTooltip.x + 14, (containerRef.current?.clientWidth || 800) - 210),
            top: Math.max(12, axisTooltip.y - 12),
          }}
        >
          <div className="font-semibold text-slate-900">{axisTooltip.axis.label}</div>
          {axisTooltip.axis.radius !== undefined && (
            <div className="text-slate-600">
              Ø {(axisTooltip.axis.radius * 2).toFixed(1)} mm
              {axisTooltip.axis.radii && axisTooltip.axis.radii.length > 1
                ? ` (${axisTooltip.axis.radii.map((r) => `Ø${(r * 2).toFixed(0)}`).join(', ')})`
                : ''}
            </div>
          )}
          {axisTooltip.axis.detailLabel && (
            <div className="text-slate-500">{axisTooltip.axis.detailLabel}</div>
          )}
          <div className="mt-0.5 text-[10px] font-medium text-sky-700">Clicca per selezionare</div>
        </div>
      )}
      {overlapMenu && sectionToolOpen && (
        <div
          className="absolute z-40 min-w-[196px] rounded-lg border border-slate-300 bg-white/95 p-1.5 shadow-xl"
          style={{ left: overlapMenu.x, top: overlapMenu.y }}
          data-testid="axis-overlap-picker"
        >
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Scegli asse sovrapposto
          </div>
          {overlapMenu.candidates.map((cand) => (
            <button
              key={cand.id}
              type="button"
              onClick={() => {
                setOverlapMenu(null);
                onSelectAxis?.(cand);
              }}
              className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-[11px] text-slate-800 hover:bg-sky-50 hover:text-sky-900"
            >
              <span className="truncate font-medium">{cand.label}</span>
              {cand.radius !== undefined && (
                <span className="ml-2 shrink-0 text-[10px] text-slate-500">
                  Ø{(cand.radius * 2).toFixed(0)}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
