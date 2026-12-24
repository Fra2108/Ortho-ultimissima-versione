import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Download,
  Eye,
  FileSpreadsheet,
  Layers,
  Loader2,
  Maximize2,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  cancelJob,
  fetchAuthorizedExportBlob,
  fetchSampleStep,
  fetchSamples,
  generateBox,
  generateSheet,
  requestExportArtifact,
  startJob,
  triggerBlobDownload,
  waitForJobResult,
} from './api';
import { AnimatedCheckbox } from './components/AnimatedCheckbox';
import { CadViewport } from './components/CadViewport';
import { ExportModal } from './components/ExportModal';
import { FrontPreviewPanel } from './components/FrontPreviewPanel';
import { SectionControlPanel } from './components/sectioning/SectionControlPanel';
import { ConcurrentUnfoldingAnimation } from './components/sectioning/ConcurrentUnfoldingAnimation';
import { Section2DPickerOverlay, type Picked2DPoint } from './components/sectioning/Section2DPickerOverlay';
import { DEFAULT_SNAP_FILTERS, type SnapFilterState } from '../../shared/snapEngine';
import {
  deriveSectionTolerances,
  resolveConcurrentPlanes,
  v3Dot,
  viewPointToWorld,
  type SimpleViewFrame,
} from '../../shared/sectionCore';
import { SheetPreview } from './components/SheetPreview';
import { StepImportScreen } from './components/StepImportScreen';
import {
  buildConcurrentSectionFromAxes,
  buildPlaneFromAxisAndAngle,
  buildPlaneFromTwoAxes,
  classifyAxisRelationship,
  nextSectionLabel,
} from './utils/sectionMath';
import type {
  AppMode,
  AuxiliaryBreakLineStyle,
  AuxiliaryDisplayMode,
  AuxiliaryPlacementMode,
  AuxiliaryPlaneSpec,
  CadPayload,
  CameraPreset,
  CameraProjectionMode,
  ConcurrentSectionDefinitionV2,
  CustomProjectionFrame,
  JobResult,
  OrientationCandidate,
  OrientationState,
  ParametricSectionDefinition,
  ReferenceAxis3D,
  RenderProfile,
  SampleModel,
  SectionCutSurfaceStyle,
  SectionPanelTab,
  SelectedFacePreview,
  SheetMetadata,
  TangentDisplayMode,
  UnfoldingAnimState,
  Vec2,
  Vec3,
  ViewKind,
  ViewportDisplayMode,
  WireView,
} from './types';

const VIEW_LABELS: Record<string, string> = {
  FRONT: 'Fronte (Principale)',
  TOP: "Sopra (Dall'alto)",
  LEFT: 'Sinistra',
  RIGHT: 'Destra',
  BOTTOM: 'Sotto (Dal basso)',
  REAR: 'Dietro (Posteriore)',
};

const ALL_VIEW_ORDER: ViewKind[] = ['FRONT', 'TOP', 'LEFT', 'RIGHT', 'BOTTOM', 'REAR'];

const VIEWPORT_DISPLAY_MODES: Array<{ id: ViewportDisplayMode; label: string }> = [
  { id: 'shaded_edges', label: 'Ombreggiato con spigoli' },
  { id: 'wireframe_cad', label: 'Fil di ferro CAD' },
];

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function norm3(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function rotateAroundAxis(v: Vec3, axis: Vec3, deg: number): Vec3 {
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const k = norm3(axis);
  const kxv = cross3(k, v);
  const kdv = dot3(k, v);
  return [
    v[0] * c + kxv[0] * s + k[0] * kdv * (1 - c),
    v[1] * c + kxv[1] * s + k[1] * kdv * (1 - c),
    v[2] * c + kxv[2] * s + k[2] * kdv * (1 - c),
  ];
}

function buildCustomFrameFromPick(
  pick: SelectedFacePreview,
  tf: { origin: Vec3; x_axis: Vec3; y_axis: Vec3; z_axis: Vec3 }
): CustomProjectionFrame {
  // Convert normal & point from teaching frame into world frame
  const toWorldVec = (v: Vec3): Vec3 =>
    norm3([
      v[0] * tf.x_axis[0] + v[1] * tf.y_axis[0] + v[2] * tf.z_axis[0],
      v[0] * tf.x_axis[1] + v[1] * tf.y_axis[1] + v[2] * tf.z_axis[1],
      v[0] * tf.x_axis[2] + v[1] * tf.y_axis[2] + v[2] * tf.z_axis[2],
    ]);
  const baseZ = toWorldVec(pick.normal);
  const zAxis: Vec3 = pick.inverted ? [-baseZ[0], -baseZ[1], -baseZ[2]] : baseZ;
  const refUp: Vec3 = Math.abs(dot3(zAxis, [0, 1, 0])) > 0.92 ? [1, 0, 0] : [0, 1, 0];
  const x0 = norm3(cross3(refUp, zAxis));
  const xAxis = norm3(rotateAroundAxis(x0, zAxis, pick.rotationDeg));
  const yAxis = norm3(cross3(zAxis, xAxis));
  const origin: Vec3 = [
    tf.origin[0] + pick.point[0] * tf.x_axis[0] + pick.point[1] * tf.y_axis[0] + pick.point[2] * tf.z_axis[0],
    tf.origin[1] + pick.point[0] * tf.x_axis[1] + pick.point[1] * tf.y_axis[1] + pick.point[2] * tf.z_axis[1],
    tf.origin[2] + pick.point[0] * tf.x_axis[2] + pick.point[1] * tf.y_axis[2] + pick.point[2] * tf.z_axis[2],
  ];
  return {
    sourceFaceId: pick.faceId,
    surfaceType: pick.surfaceType,
    origin,
    normal: zAxis,
    xAxis,
    yAxis,
    zAxis,
    rotationDeg: pick.rotationDeg,
    inverted: pick.inverted,
    unstableNormal: pick.isUnstable,
  };
}

function customFrameStorageKey(filename: string): string {
  return `ortholearn_custom_frame_v1:${filename}`;
}

interface AddedSectionSpec {
  swing_deg?: number;
  view: ViewKind;
  offset_mm: number;
  label: string;
  parametric?: ParametricSectionDefinition;
  concurrent?: ConcurrentSectionDefinitionV2;
  kindLabel?: string;
}

function formatScaleRatio(scale: number | null): string {
  if (!scale || !Number.isFinite(scale) || scale <= 0) return '—';
  return scale >= 1 ? `${Number(scale.toPrecision(3))}:1` : `1:${Number((1 / scale).toPrecision(3))}`;
}

function formatExportErrorMessage(raw: string): string {
  if (/does not fit/i.test(raw)) {
    return 'La scala selezionata non entra nel formato foglio scelto. Riduci la scala o scegli "Adatta al foglio" / formato A3.';
  }
  if (/Confirm Exact HLR/i.test(raw)) {
    return 'Conferma le proiezioni esatte (FRONT) prima di esportare.';
  }
  return raw;
}

export default function App() {
  const [samples, setSamples] = useState<SampleModel[]>([]);
  const [samplesLoading, setSamplesLoading] = useState(true);
  const [samplesError, setSamplesError] = useState<string | null>(null);
  const [maxUploadBytes, setMaxUploadBytes] = useState<number | null>(null);
  const [activeSampleId, setActiveSampleId] = useState<string>('');
  const [cadPayload, setCadPayload] = useState<CadPayload | null>(null);

  const [mode, setMode] = useState<Exclude<AppMode, 'export'>>('model3d');
  const [importOpen, setImportOpen] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const exportButtonRef = useRef<HTMLButtonElement>(null);
  const loadSeqRef = useRef(0);

  const [orientation, setOrientation] = useState<OrientationState>({ rotations: [] });
  const [candidates, setCandidates] = useState<OrientationCandidate[]>([]);
  const [activeCandidateIdx, setActiveCandidateIdx] = useState<number>(0);
  const [customFacePicked, setCustomFacePicked] = useState(false);
  const [facePickMode, setFacePickMode] = useState(false);
  const [pendingFacePick, setPendingFacePick] = useState<SelectedFacePreview | null>(null);
  const [activeCustomFrame, setActiveCustomFrame] = useState<CustomProjectionFrame | null>(null);

  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [exactJobId, setExactJobId] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [result, setResult] = useState<JobResult | null>(null);
  const [previewView, setPreviewView] = useState<WireView | null>(null);

  // 3D Viewport scene, CAD edge display mode & camera controls
  const [showGrid, setShowGrid] = useState(true);
  const [showAxes, setShowAxes] = useState(true);
  const [showPlanes, setShowPlanes] = useState(false);
  const [showObject, setShowObject] = useState(true);
  const [displayMode, setDisplayMode] = useState<ViewportDisplayMode>('shaded_edges');
  const [cameraMode, setCameraMode] = useState<CameraProjectionMode>('perspective');
  const [cameraPresetSignal, setCameraPresetSignal] = useState<{ preset: CameraPreset; seq: number } | null>(null);
  const [resetSignal, setResetSignal] = useState(0);

  // Floating inspector panel states
  const [frontProposalOpen, setFrontProposalOpen] = useState(false);
  const [displayMenuOpen, setDisplayMenuOpen] = useState(false);
  const [boxInspectorOpen, setBoxInspectorOpen] = useState(true);
  const [boxLineVisOpen, setBoxLineVisOpen] = useState(false);
  const [sheetInspectorOpen, setSheetInspectorOpen] = useState(true);

  // Concurrent-plane auxiliary projections state
  const [auxiliaryOpen, setAuxiliaryOpen] = useState(false);
  const [auxPickMode, setAuxPickMode] = useState(false);
  const [auxParentView, setAuxParentView] = useState<ViewKind | 'AUTO'>('AUTO');
  const [auxAngleDeg, setAuxAngleDeg] = useState(45);
  const [auxInverted, setAuxInverted] = useState(false);
  const [auxPickedFace, setAuxPickedFace] = useState<SelectedFacePreview | null>(null);
  const [auxPreviewVisible, setAuxPreviewVisible] = useState(false);
  const [auxDisplayMode, setAuxDisplayMode] = useState<AuxiliaryDisplayMode>('PARTIAL');
  const [auxPlacementMode, setAuxPlacementMode] = useState<AuxiliaryPlacementMode>('ALIGNED');
  const [auxShowArrow, setAuxShowArrow] = useState(true);
  const [auxShowHidden, setAuxShowHidden] = useState(false);
  const [auxBreakLineStyle, setAuxBreakLineStyle] = useState<AuxiliaryBreakLineStyle>('FREEHAND');
  const [auxMarginMm, setAuxMarginMm] = useState(10);
  const [auxShowRelation, setAuxShowRelation] = useState(true);
  const [auxShowOrientTools, setAuxShowOrientTools] = useState(false);
  const [auxOverrides, setAuxOverrides] = useState<
    Record<string, { placementMode?: AuxiliaryPlacementMode; freeOffsetMm?: Vec2; graphicRotationDeg?: number }>
  >({});
  const [appliedAuxPlanes, setAppliedAuxPlanes] = useState<AuxiliaryPlaneSpec[]>([]);

  // Interactive axis-based & concurrent sectioning state
  const [sectionExplorerOpen, setSectionExplorerOpen] = useState(false);
  const [sectionTab, setSectionTab] = useState<SectionPanelTab>('single');
  const [pickSlot, setPickSlot] = useState<1 | 2 | 3>(1);
  const [firstAxisId, setFirstAxisId] = useState<string | null>(null);
  const [secondAxisId, setSecondAxisId] = useState<string | null>(null);
  const [thirdAxisId, setThirdAxisId] = useState<string | null>(null);
  const [hoveredAxisId, setHoveredAxisId] = useState<string | null>(null);
  const [sectionAngleDeg, setSectionAngleDeg] = useState(0);
  const [snap15Deg, setSnap15Deg] = useState(false);
  const [retainedSide, setRetainedSide] = useState<'POSITIVE' | 'NEGATIVE'>('POSITIVE');
  const [useManualOrientation, setUseManualOrientation] = useState(false);
  const [sectionEnvironment, setSectionEnvironment] = useState<'3d' | '2d'>('3d');
  const [pickerParentViewId, setPickerParentViewId] = useState<ViewKind>('TOP');
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [snapFilters, setSnapFilters] = useState<SnapFilterState>(() => ({ ...DEFAULT_SNAP_FILTERS }));
  const [single2DPts, setSingle2DPts] = useState<{ a: Picked2DPoint | null; b: Picked2DPoint | null }>({ a: null, b: null });
  const [single2DFlipped, setSingle2DFlipped] = useState(false);
  const [concurrent2DPts, setConcurrent2DPts] = useState<{ c: Picked2DPoint | null; p1: Picked2DPoint | null; p2: Picked2DPoint | null }>({ c: null, p1: null, p2: null });
  const [fixedPlane, setFixedPlane] = useState<'AUTO' | 'FIRST' | 'SECOND'>('FIRST');
  const [removedSector, setRemovedSector] = useState<'MINOR' | 'MAJOR'>('MINOR');
  const [showSectionPlane, setShowSectionPlane] = useState(true);
  const [showPrimaryAxes, setShowPrimaryAxes] = useState(true);
  const [showFunctionalAxes, setShowFunctionalAxes] = useState(true);
  const [showAuxiliaryAxes, setShowAuxiliaryAxes] = useState(false);
  const [showIntersectionTrace, setShowIntersectionTrace] = useState(true);
  const [showObservationArrow, setShowObservationArrow] = useState(true);
  const [enableLiveClipping, setEnableLiveClipping] = useState(true);
  const [showRemovedPart, setShowRemovedPart] = useState(false);
  const [cutSurfaceStyle, setCutSurfaceStyle] = useState<SectionCutSurfaceStyle>('COLORED_HATCHED');
  const [sectionLabel, setSectionLabel] = useState('A-A');
  const [viewRotation2DDeg, setViewRotation2DDeg] = useState<0 | 90 | 180 | 270>(0);
  const [hatchAngleDeg, setHatchAngleDeg] = useState(45);
  const [hatchSpacingMm, setHatchSpacingMm] = useState(3);
  const [showHiddenEdges2D, setShowHiddenEdges2D] = useState(false);
  const [sectionViewKind, setSectionViewKind] = useState<ViewKind>('FRONT');
  const [sectionOffsetMm, setSectionOffsetMm] = useState(0);
  const [sectionMesh, setSectionMesh] = useState<JobResult['section_mesh'] | null>(null);
  const [removedSectionMesh, setRemovedSectionMesh] = useState<JobResult['removed_section_mesh'] | null>(null);
  const [sectionPreview, setSectionPreview] = useState<WireView | null>(null);
  const [showSectionMesh, setShowSectionMesh] = useState(false);
  const [addedSection, setAddedSection] = useState<AddedSectionSpec | null>(null);
  const [addedSections, setAddedSections] = useState<AddedSectionSpec[]>([]);
  const [unfoldingAnim, setUnfoldingAnim] = useState<UnfoldingAnimState>({
    active: false,
    playing: false,
    phase: 1,
    progress: 0,
    speed: 1,
    currentUnfoldDeg: 0,
  });

  // Projection Cube state
  const [boxProgress, setBoxProgress] = useState(0);
  const [boxPlaying, setBoxPlaying] = useState(false);
  const [rearParent, setRearParent] = useState<'LEFT' | 'RIGHT'>('LEFT');
  const [boxFaceOpacity, setBoxFaceOpacity] = useState(0.22);
  const [showProjectionRays, setShowProjectionRays] = useState(true);

  // Drawing Sheet & Export state (sheetZoom stays strictly invariant across view/scale toggles!)
  const [sheetFormat, setSheetFormat] = useState<'A3' | 'A4'>('A3');
  const [sheetScale, setSheetScale] = useState<'fit' | number>('fit');
  const [selectedViews, setSelectedViews] = useState<string[]>(['FRONT', 'TOP', 'LEFT', 'RIGHT']);
  const [showHidden, setShowHidden] = useState(true);
  const [showCenters, setShowCenters] = useState(true);
  const [showHatch, setShowHatch] = useState(true);
  const [tangentMode, setTangentMode] = useState<TangentDisplayMode>('REMOVED');
  const [renderProfile] = useState<RenderProfile>('technical');
  const [hiddenByView, setHiddenByView] = useState<Record<string, boolean>>({});
  const [replaceSourceWithSection, setReplaceSourceWithSection] = useState(false);
  // Exactly 4 expandable Tavola sections (initial: 1 open, 2-4 closed)
  const [secViewsOpen, setSecViewsOpen] = useState(true);
  const [secSheetParamsOpen, setSecSheetParamsOpen] = useState(false);
  const [secHiddenPerViewOpen, setSecHiddenPerViewOpen] = useState(false);
  const [secLineVisOpen, setSecLineVisOpen] = useState(false);

  const [exportFormat, setExportFormat] = useState<'svg' | 'pdf'>('svg');
  const [exportError, setExportError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [readyExport, setReadyExport] = useState<{
    format: 'svg' | 'pdf';
    url: string;
    filename: string;
    svgText?: string;
  } | null>(null);
  const readyExportUrlRef = useRef<string | null>(null);
  const [sheetZoom, setSheetZoom] = useState(1);

  const [metadata, setMetadata] = useState<SheetMetadata>({
    title: '',
    drawingNumber: 'ORTHO-01',
    studentName: 'Studente Corso CAD',
    institution: 'Laboratorio di Disegno Tecnico Industriale',
    date: new Date().toISOString().slice(0, 10),
    status: 'BOZZA',
  });

  const [liveSheetSvg, setLiveSheetSvg] = useState('');
  const [liveSheetScale, setLiveSheetScale] = useState<number | null>(null);
  const [liveSheetSyncedKey, setLiveSheetSyncedKey] = useState('');

  const updateReadyExport = useCallback(
    (next: { format: 'svg' | 'pdf'; url: string; filename: string; svgText?: string } | null) => {
      if (readyExportUrlRef.current && readyExportUrlRef.current !== next?.url) {
        URL.revokeObjectURL(readyExportUrlRef.current);
      }
      readyExportUrlRef.current = next?.url ?? null;
      setReadyExport(next);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (readyExportUrlRef.current) {
        URL.revokeObjectURL(readyExportUrlRef.current);
        readyExportUrlRef.current = null;
      }
    };
  }, []);

  const runJob = useCallback(
    async (payload: Record<string, unknown>, onDone: (res: JobResult, jobId: string) => void) => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;
      setIsBusy(true);
      setErrorMsg(null);
      setProgressMsg('Avvio motore CAD');

      try {
        const jobId = await startJob(payload);
        setActiveJobId(jobId);
        const res = await waitForJobResult(jobId, setProgressMsg, controller.signal);
        if (!controller.signal.aborted) {
          onDone(res, jobId);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg !== 'Elaborazione annullata') {
          setErrorMsg(msg);
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setIsBusy(false);
          setActiveJobId(null);
        }
      }
    },
    []
  );

  const handleCancelJob = useCallback(async () => {
    if (abortRef.current) {
      abortRef.current.abort();
    }
    if (activeJobId) {
      await cancelJob(activeJobId).catch(() => {});
    }
    setIsBusy(false);
    setActiveJobId(null);
    setProgressMsg('');
  }, [activeJobId]);

  const requestOrientationPreview = useCallback(
    (cad: CadPayload, nextOrient: OrientationState, withMesh = true) => {
      runJob(
        {
          api_version: 'v2',
          operation: 'preview',
          cad,
          orientation: nextOrient,
          rear_parent: rearParent,
          outputs: { mesh: withMesh, box_animation: withMesh, sheet: false },
        },
        (prevRes) => {
          setResult((prev) => ({
            ...(prev ?? prevRes),
            ...prevRes,
            reference_axes: prevRes.reference_axes ?? prev?.reference_axes,
            reference_points: prevRes.reference_points ?? prev?.reference_points,
            orientation_candidates: prev?.orientation_candidates ?? prevRes.orientation_candidates,
          }));
          if (prevRes.preview) setPreviewView(prevRes.preview);
        }
      );
    },
    [rearParent, runJob]
  );

  const loadModel = useCallback(
    async (
      cad: CadPayload,
      initOrientation: OrientationState | null,
      displayLabel: string,
      sampleDefaults?: SampleModel
    ): Promise<boolean> => {
      const seq = ++loadSeqRef.current;
      setImportError(null);
      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;
      setIsBusy(true);
      setErrorMsg(null);
      setProgressMsg('Importazione geometria STEP');

      try {
        const jobId = await startJob({
          api_version: 'v2',
          operation: 'import',
          cad,
          orientation: initOrientation ?? { rotations: [] },
          rear_parent: rearParent,
        });
        setActiveJobId(jobId);
        const res = await waitForJobResult(jobId, setProgressMsg, controller.signal);
        if (controller.signal.aborted || seq !== loadSeqRef.current) return false;

        // Only replace current model state AFTER import succeeded!
        setCadPayload(cad);
        setActiveSampleId(displayLabel);
        setFacePickMode(false);
        setPendingFacePick(null);
        let restoredFrame: CustomProjectionFrame | null = null;
        try {
          const raw = window.localStorage.getItem(customFrameStorageKey(cad.filename));
          if (raw) {
            const parsed = JSON.parse(raw) as CustomProjectionFrame;
            if (parsed && Array.isArray(parsed.normal) && Array.isArray(parsed.xAxis) && Array.isArray(parsed.yAxis)) {
              restoredFrame = parsed;
            }
          }
        } catch {
          // ignore invalid localStorage entry
        }
        setActiveCustomFrame(restoredFrame);
        const advised = res.orientation_candidates ?? [];
        setCandidates(advised);

        let chosenIdx = 0;
        let activeOrient: OrientationState = restoredFrame
          ? {
              front: restoredFrame.zAxis,
              up: restoredFrame.yAxis,
              origin: restoredFrame.origin,
              custom_frame: restoredFrame,
              rotations: [],
            }
          : initOrientation ?? { rotations: [] };

        if (!restoredFrame && !initOrientation && advised.length > 0) {
          activeOrient = {
            front: advised[0].front,
            up: advised[0].up,
            origin: advised[0].origin,
            rotations: [],
          };
        } else if (!restoredFrame && initOrientation?.front && advised.length > 0) {
          const matchIdx = advised.findIndex((c) => dot3(c.front, initOrientation.front!) > 0.985);
          if (matchIdx >= 0) chosenIdx = matchIdx;
        }

        setActiveCandidateIdx(chosenIdx);
        setOrientation(activeOrient);
        setCustomFacePicked(Boolean(restoredFrame));
        setSectionMesh(null);
        setSectionPreview(null);
        setShowSectionMesh(false);
        setShowSectionPlane(false);
        const defSec = sampleDefaults?.sections?.[0];
        if (defSec) {
          setSectionViewKind(defSec.view);
          setSectionOffsetMm(defSec.offset_mm ?? 0);
          if (sampleDefaults.id === 'Componente valvola 1') {
            setAddedSection({
              view: defSec.view,
              offset_mm: defSec.offset_mm ?? 0,
              label: defSec.label ?? 'A-A',
            });
            setReplaceSourceWithSection(true);
          } else {
            setAddedSection(null);
            setReplaceSourceWithSection(false);
          }
        } else {
          setAddedSection(null);
          setReplaceSourceWithSection(false);
        }
        setAppliedAuxPlanes([]);
        setAuxPickedFace(null);
        setAuxPreviewVisible(false);
        setAuxPickMode(false);
        setHiddenByView({});
        setExactJobId(null);
        setLiveSheetSvg('');
        setLiveSheetScale(null);
        setLiveSheetSyncedKey('');
        setPreviewView(null);
        setExportError(null);
        updateReadyExport(null);
        setMetadata((m) => ({
          ...m,
          title: displayLabel.toUpperCase(),
          drawingNumber: cad.filename,
        }));
        if (sampleDefaults?.views && sampleDefaults.views.length > 0) {
          setSelectedViews(sampleDefaults.views);
        } else {
          setSelectedViews(['FRONT', 'TOP', 'LEFT', 'RIGHT']);
        }
        setResult(res);
        setFirstAxisId(null);
        setSecondAxisId(null);
        setThirdAxisId(null);
        setHoveredAxisId(null);
        setAddedSections([]);
        setAddedSection(null);
        setSectionLabel('A-A');
        setSectionMesh(null);
        setRemovedSectionMesh(null);
        setShowSectionMesh(false);
        setSectionPreview(null);
        setUnfoldingAnim((u) => ({ ...u, active: false, playing: false, progress: 0, phase: 1, currentUnfoldDeg: 0 }));
        setMode('model3d');
        setImportOpen(false);
        setResetSignal((s) => s + 1);
        requestOrientationPreview(cad, activeOrient, !initOrientation && advised.length > 0);
        return true;
      } catch (err) {
        if (seq !== loadSeqRef.current) return false;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg !== 'Elaborazione annullata') {
          setImportError(msg);
          setErrorMsg(msg);
        }
        return false;
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setIsBusy(false);
          setActiveJobId(null);
        }
      }
    },
    [rearParent, requestOrientationPreview, updateReadyExport]
  );

  const selectSample = useCallback(
    async (sample: SampleModel) => {
      setImportError(null);
      try {
        const cad = await fetchSampleStep(sample.filename);
        await loadModel(
          cad,
          {
            front: sample.orientation.front,
            up: sample.orientation.up,
            origin: sample.orientation.origin,
            rotations: [],
          },
          sample.id,
          sample
        );
      } catch (err) {
        setImportError(err instanceof Error ? err.message : String(err));
      }
    },
    [loadModel]
  );

  const loadCatalog = useCallback(async () => {
    setSamplesLoading(true);
    setSamplesError(null);
    try {
      const [healthRes, samplesList] = await Promise.all([
        fetch('/api/v2/health')
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        fetchSamples(),
      ]);
      if (healthRes && typeof healthRes.max_upload_bytes === 'number') {
        setMaxUploadBytes(healthRes.max_upload_bytes);
      }
      setSamples(samplesList);
    } catch {
      setSamplesError('Impossibile caricare il catalogo dei modelli di esempio. Puoi comunque caricare un file locale.');
    } finally {
      setSamplesLoading(false);
    }
  }, []);

  // Boot: load catalog & upload limit ONLY (do NOT auto-load Cilindro+ per Consegna 02 §1)
  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  // Apply candidate view from intelligent 3D analyzer
  const handleSelectCandidate = useCallback(
    (idx: number) => {
      if (!cadPayload || candidates.length === 0) return;
      const wrapped = ((idx % candidates.length) + candidates.length) % candidates.length;
      const cand = candidates[wrapped];
      const nextOrient: OrientationState = {
        front: cand.front,
        up: cand.up,
        origin: cand.origin,
        rotations: [],
      };
      setActiveCandidateIdx(wrapped);
      setCustomFacePicked(false);
      setActiveCustomFrame(null);
      setPendingFacePick(null);
      setFacePickMode(false);
      setOrientation(nextOrient);
      setExactJobId(null);
      setSectionMesh(null);
      setShowSectionMesh(false);
      requestOrientationPreview(cadPayload, nextOrient, true);
    },
    [cadPayload, candidates, requestOrientationPreview]
  );

  // Interactive manual face pick (primary face OR concurrent auxiliary plane)
  const handlePickFace = useCallback(
    (face: Omit<SelectedFacePreview, 'rotationDeg' | 'inverted'>) => {
      if (auxPickMode) {
        setAuxPickedFace({
          ...face,
          rotationDeg: 0,
          inverted: auxInverted,
        });
        setAuxPickMode(false);
        setAuxPreviewVisible(true);
        setAuxiliaryOpen(true);
        setFrontProposalOpen(true);
        return;
      }
      setPendingFacePick({
        ...face,
        rotationDeg: 0,
        inverted: false,
      });
      setFrontProposalOpen(true);
    },
    [auxInverted, auxPickMode]
  );

  // Legacy quick planar click handler (only when not in explicit facePickMode)
  const handlePickPlanarFace = useCallback(
    (normalInTeaching: Vec3) => {
      if (!cadPayload || !result) return;
      const tf = result.teaching_frame;
      const worldNormal: Vec3 = [
        normalInTeaching[0] * tf.x_axis[0] + normalInTeaching[1] * tf.y_axis[0] + normalInTeaching[2] * tf.z_axis[0],
        normalInTeaching[0] * tf.x_axis[1] + normalInTeaching[1] * tf.y_axis[1] + normalInTeaching[2] * tf.z_axis[1],
        normalInTeaching[0] * tf.x_axis[2] + normalInTeaching[1] * tf.y_axis[2] + normalInTeaching[2] * tf.z_axis[2],
      ];
      const next: OrientationState = {
        front: worldNormal,
        up: tf.y_axis,
        origin: tf.origin,
        rotations: [],
      };
      setCustomFacePicked(true);
      setOrientation(next);
      setExactJobId(null);
      requestOrientationPreview(cadPayload, next, true);
    },
    [cadPayload, requestOrientationPreview, result]
  );

  // Generate 6 Exact HLR Views + optional single-plane Section + optional Concurrent Auxiliary Views
  const runProject = useCallback(
    async (
      nextOrientation: OrientationState,
      sectionToInclude: AddedSectionSpec | null,
      auxPlanesOverride?: AuxiliaryPlaneSpec[]
    ) => {
      if (!cadPayload) return;
      const sections = sectionToInclude
        ? [sectionToInclude]
        : addedSections.length > 0
          ? addedSections
          : [];
      const auxList = auxPlanesOverride ?? appliedAuxPlanes;
      await runJob(
        {
          api_version: 'v2',
          operation: 'project',
          cad: cadPayload,
          orientation: nextOrientation,
          rear_parent: rearParent,
          sections,
          ...(auxList.length > 0 ? { auxiliary_planes: auxList } : {}),
          outputs: { mesh: true, box_animation: true, sheet: false },
        },
        (res, jobId) => {
          setResult((prev) => ({
            ...res,
            reference_axes: res.reference_axes ?? prev?.reference_axes,
            reference_points: res.reference_points ?? prev?.reference_points,
            orientation_candidates: prev?.orientation_candidates ?? res.orientation_candidates,
          }));
          setExactJobId(jobId);
          const front = res.views?.find((v) => v.name === 'FRONT') ?? null;
          if (front) setPreviewView(front);
          const toSelect: string[] = [];
          for (const s of sections) toSelect.push(s.label);
          for (const a of auxList) toSelect.push(a.id);
          if (toSelect.length > 0) {
            setSelectedViews((prev) => Array.from(new Set([...prev, ...toSelect])));
          }
        }
      );
    },
    [addedSections, appliedAuxPlanes, cadPayload, rearParent, runJob]
  );

  const handleApplyFacePick = useCallback(async () => {
    if (!cadPayload || !result || !pendingFacePick) return;
    const cf = buildCustomFrameFromPick(pendingFacePick, result.teaching_frame);
    const nextOrient: OrientationState = {
      front: cf.zAxis,
      up: cf.yAxis,
      origin: cf.origin,
      custom_frame: cf,
      rotations: [],
    };
    try {
      window.localStorage.setItem(customFrameStorageKey(cadPayload.filename), JSON.stringify(cf));
    } catch {
      // ignore storage quota errors
    }
    setActiveCustomFrame(cf);
    setCustomFacePicked(true);
    setFacePickMode(false);
    setPendingFacePick(null);
    setOrientation(nextOrient);
    setExactJobId(null);
    setSectionMesh(null);
    setShowSectionMesh(false);
    await runProject(nextOrient, addedSection);
  }, [addedSection, cadPayload, pendingFacePick, result, runProject]);

  const handleCancelFacePick = useCallback(() => {
    setFacePickMode(false);
    setPendingFacePick(null);
  }, []);

  const handleResetAutoOrientation = useCallback(async () => {
    if (!cadPayload) return;
    try {
      window.localStorage.removeItem(customFrameStorageKey(cadPayload.filename));
    } catch {
      // ignore
    }
    setActiveCustomFrame(null);
    setCustomFacePicked(false);
    setFacePickMode(false);
    setPendingFacePick(null);
    const sample = samples.find((s) => s.id === activeSampleId);
    const fallbackOrient: OrientationState = sample
      ? {
          front: sample.orientation.front,
          up: sample.orientation.up,
          origin: sample.orientation.origin,
          rotations: [],
        }
      : candidates[0]
        ? { front: candidates[0].front, up: candidates[0].up, origin: candidates[0].origin, rotations: [] }
        : { rotations: [] };
    setOrientation(fallbackOrient);
    setExactJobId(null);
    setSectionMesh(null);
    setShowSectionMesh(false);
    await runProject(fallbackOrient, addedSection);
  }, [activeSampleId, addedSection, cadPayload, candidates, runProject, samples]);

  const handleConfirmProject = useCallback(() => {
    runProject(orientation, addedSection);
  }, [orientation, addedSection, runProject]);

  const referenceAxes = result?.reference_axes ?? [];

  const firstAxisObj = useMemo(
    () => referenceAxes.find((a) => a.id === firstAxisId) ?? null,
    [referenceAxes, firstAxisId]
  );
  const secondAxisObj = useMemo(
    () => referenceAxes.find((a) => a.id === secondAxisId) ?? null,
    [referenceAxes, secondAxisId]
  );
  const thirdAxisObj = useMemo(
    () => referenceAxes.find((a) => a.id === thirdAxisId) ?? null,
    [referenceAxes, thirdAxisId]
  );
  const hoveredAxisObj = useMemo(
    () => referenceAxes.find((a) => a.id === hoveredAxisId) ?? null,
    [referenceAxes, hoveredAxisId]
  );

  const axisRelationship = useMemo(() => {
    if (!result || !firstAxisObj || !secondAxisObj || sectionTab !== 'single') return null;
    return classifyAxisRelationship(firstAxisObj, secondAxisObj, result.bounds);
  }, [result, firstAxisObj, secondAxisObj, sectionTab]);

  const incompatibleAxisId = useMemo(() => {
    if (axisRelationship && axisRelationship.kind === 'SKEW' && secondAxisObj) {
      return secondAxisObj.id;
    }
    return null;
  }, [axisRelationship, secondAxisObj]);

  const parametricSection = useMemo<ParametricSectionDefinition | null>(() => {
    if (!result || sectionTab === 'concurrent') return null;

    // 2D Picker construction path for Piano singolo (A, B on parent view)
    if (sectionEnvironment === '2d' && single2DPts.a && single2DPts.b) {
      const parentView = (result.views ?? []).find((v) => v.name === pickerParentViewId) ?? (result.views ?? [])[0];
      if (parentView) {
        const tf = parentView.frame as unknown as SimpleViewFrame;
        const aW = viewPointToWorld(single2DPts.a.viewPt, tf);
        const bW = viewPointToWorld(single2DPts.b.viewPt, tf);
        const ab: Vec3 = [bW[0] - aW[0], bW[1] - aW[1], bW[2] - aW[2]];
        const abLen = Math.hypot(ab[0], ab[1], ab[2]);
        if (abLen > 1e-4) {
          const u: Vec3 = [ab[0] / abLen, ab[1] / abLen, ab[2] / abLen];
          const vDir: Vec3 = [-tf.view_direction[0], -tf.view_direction[1], -tf.view_direction[2]];
          const nRaw: Vec3 = [
            u[1] * vDir[2] - u[2] * vDir[1],
            u[2] * vDir[0] - u[0] * vDir[2],
            u[0] * vDir[1] - u[1] * vDir[0],
          ];
          const nLen = Math.hypot(nRaw[0], nRaw[1], nRaw[2]) || 1;
          const nUnit: Vec3 = [nRaw[0] / nLen, nRaw[1] / nLen, nRaw[2] / nLen];
          const flip = single2DFlipped || retainedSide === 'NEGATIVE';
          const obsDir: Vec3 = flip ? [-nUnit[0], -nUnit[1], -nUnit[2]] : nUnit;
          const origin: Vec3 = [
            (aW[0] + bW[0]) * 0.5 + nUnit[0] * sectionOffsetMm,
            (aW[1] + bW[1]) * 0.5 + nUnit[1] * sectionOffsetMm,
            (aW[2] + bW[2]) * 0.5 + nUnit[2] * sectionOffsetMm,
          ];
          return {
            id: `SEC_${sectionLabel || 'A-A'}`,
            label: sectionLabel || 'A-A',
            mode: 'TWO_PARALLEL_AXES',
            planeOrigin: origin,
            planeNormal: nUnit,
            localU: u,
            localV: vDir,
            retainedSide: flip ? 'NEGATIVE' : 'POSITIVE',
            observationDirection: obsDir,
            parentViewId: parentView.name as ViewKind,
            showCuttingTrace: true,
            showArrows: true,
            hatchAngleDeg,
            hatchSpacingMm,
            showHiddenEdges: showHiddenEdges2D,
            viewRotation2DDeg,
            offsetMm: sectionOffsetMm !== 0 ? sectionOffsetMm : undefined,
            valid: true,
          };
        }
      }
    }

    if (sectionTab === 'single' && !useManualOrientation) {
      if (!firstAxisObj) return null;
      if (secondAxisObj) {
        const built = buildPlaneFromTwoAxes({
          id: `SEC_${sectionLabel || 'A-A'}`,
          label: sectionLabel || 'A-A',
          firstAxis: firstAxisObj,
          secondAxis: secondAxisObj,
          bounds: result.bounds,
          retainedSide,
          hatchAngleDeg,
          hatchSpacingMm,
          showHiddenEdges: showHiddenEdges2D,
          viewRotation2DDeg,
        });
        if (built.definition) return built.definition;
        // Coincident falls back to single-axis rotation; skew keeps single-axis plane valid while warning
      }
      return buildPlaneFromAxisAndAngle({
        id: `SEC_${sectionLabel || 'A-A'}`,
        label: sectionLabel || 'A-A',
        axis: firstAxisObj,
        angleDeg: sectionAngleDeg,
        retainedSide,
        hatchAngleDeg,
        hatchSpacingMm,
        showHiddenEdges: showHiddenEdges2D,
        viewRotation2DDeg,
        offsetMm: sectionOffsetMm,
      });
    }
    return null;
  }, [
    result,
    sectionTab,
    sectionEnvironment,
    single2DPts,
    single2DFlipped,
    pickerParentViewId,
    sectionOffsetMm,
    useManualOrientation,
    firstAxisObj,
    secondAxisObj,
    sectionLabel,
    retainedSide,
    hatchAngleDeg,
    hatchSpacingMm,
    showHiddenEdges2D,
    viewRotation2DDeg,
    sectionAngleDeg,
  ]);

  // Smart hover preview when picking the 2nd axis in single-plane mode
  const previewParametricSection = useMemo<ParametricSectionDefinition | null>(() => {
    if (!result || sectionTab !== 'single' || useManualOrientation) return null;
    if (!firstAxisObj || secondAxisObj || !hoveredAxisObj || hoveredAxisObj.id === firstAxisObj.id) {
      return null;
    }
    const built = buildPlaneFromTwoAxes({
      id: 'SEC_PREVIEW',
      label: sectionLabel || 'A-A',
      firstAxis: firstAxisObj,
      secondAxis: hoveredAxisObj,
      bounds: result.bounds,
      retainedSide,
      hatchAngleDeg,
      hatchSpacingMm,
    });
    return built.definition;
  }, [
    result,
    sectionTab,
    useManualOrientation,
    firstAxisObj,
    secondAxisObj,
    hoveredAxisObj,
    sectionLabel,
    retainedSide,
    hatchAngleDeg,
    hatchSpacingMm,
  ]);

  const concurrentBuild = useMemo(() => {
    if (!result || sectionTab !== 'concurrent') {
      return { definition: null, error: null };
    }

    // 2D Picker construction path (shared core, works identically on holeless prismatic parts!)
    if (sectionEnvironment === '2d' && concurrent2DPts.c && concurrent2DPts.p1 && concurrent2DPts.p2) {
      const parentView = (result.views ?? []).find((v) => v.name === pickerParentViewId) ?? (result.views ?? [])[0];
      if (parentView) {
        const tf = parentView.frame as unknown as SimpleViewFrame;
        const cW = viewPointToWorld(concurrent2DPts.c.viewPt, tf);
        const p1W = viewPointToWorld(concurrent2DPts.p1.viewPt, tf);
        const p2W = viewPointToWorld(concurrent2DPts.p2.viewPt, tf);
        // Common axis normal to parent view (positive out of view plane)
        const k: Vec3 = [-tf.view_direction[0], -tf.view_direction[1], -tf.view_direction[2]];
        const tol = deriveSectionTolerances(result.bounds);
        const allViews = (result.views ?? [])
          .filter((v) => !v.section)
          .map((v) => ({ id: v.name as ViewKind, frame: v.frame as unknown as SimpleViewFrame }));
        const res = resolveConcurrentPlanes({
          origin: cW,
          axisDir: k,
          p1: { kind: 'POINT', xyz: p1W },
          p2: { kind: 'POINT', xyz: p2W },
          fixed: fixedPlane,
          sector: removedSector,
          tolerances: tol,
          parentView: { id: parentView.name, frame: tf },
          allViews,
        });
        if (!res.valid) {
          return { definition: null, error: res.error ?? 'Costruzione concorrente 2D non valida.' };
        }
        const def: ConcurrentSectionDefinitionV2 = {
          id: `CONC_${sectionLabel || 'A-A'}`,
          label: sectionLabel || 'A-A',
          type: 'CONCURRENT_PLANES',
          referenceAxisId: 'axis_2d_c',
          firstReferenceId: 'pt_2d_p1',
          secondReferenceId: 'pt_2d_p2',
          axisOrigin: res.origin,
          axisDirection: res.axisDir,
          firstPlane: {
            id: `CONC_${sectionLabel || 'A-A'}_P1`,
            origin: res.origin,
            axisDirection: res.axisDir,
            radialDirection: res.u1,
            normal: res.n1,
            inwardSectorNormal: res.h1,
            observationDirection: res.obs1,
            referencePoint: p1W,
            referenceAxisId: 'pt_2d_p1',
            retainedSide: v3Dot(res.obs1, res.n1) >= 0 ? 'POSITIVE' : 'NEGATIVE',
            outputSide: res.outputSide1,
            sheetSign: res.sheetSign1,
            radialDistanceMm: Number(res.r1Mm.toFixed(4)),
          },
          secondPlane: {
            id: `CONC_${sectionLabel || 'A-A'}_P2`,
            origin: res.origin,
            axisDirection: res.axisDir,
            radialDirection: res.u2,
            normal: res.n2,
            inwardSectorNormal: res.h2,
            observationDirection: res.obs2,
            referencePoint: p2W,
            referenceAxisId: 'pt_2d_p2',
            retainedSide: v3Dot(res.obs2, res.n2) >= 0 ? 'POSITIVE' : 'NEGATIVE',
            outputSide: res.outputSide2,
            sheetSign: res.sheetSign2,
            radialDistanceMm: Number(res.r2Mm.toFixed(4)),
          },
          includedAngleDeg: res.includedAngleDeg,
          minorAngleDeg: res.minorAngleDeg,
          unfoldingAngleDeg: res.unfoldingAngleDeg,
          fixedPlane,
          fixedId: res.fixedId,
          movingId: res.movingId,
          removedSector,
          parentViewId: parentView.name as ViewKind,
          parentViewCompatible: res.parentViewCompatible,
          compatibleParentViews: res.compatibleParentViews as ViewKind[],
          requiresAuxiliaryView: res.requiresAuxiliaryView,
          showTrace: true,
          showArrows: true,
          showHiddenEdges: showHiddenEdges2D,
          hatchAngleDeg,
          hatchSpacingMm,
          valid: true,
          isEquivalentToSinglePlane: res.equivalentToSinglePlane,
          validationMessage: res.equivalentToSinglePlane
            ? 'I due semiraggi risultano opposti (180°): equivalenza con sezione a piano singolo.'
            : res.warning,
        };
        return { definition: def, error: null };
      }
    }

    if (!firstAxisObj || !secondAxisObj || !thirdAxisObj) {
      return { definition: null, error: null };
    }
    const res = buildConcurrentSectionFromAxes({
      id: `CONC_${sectionLabel || 'A-A'}`,
      label: sectionLabel || 'A-A',
      commonAxis: firstAxisObj,
      firstRef: secondAxisObj,
      secondRef: thirdAxisObj,
      bounds: result.bounds,
      fixedPlane,
      removedSector,
      hatchAngleDeg,
      hatchSpacingMm,
      showHiddenEdges: showHiddenEdges2D,
    });
    return { definition: res.definition, error: res.error ?? null };
  }, [
    result,
    sectionTab,
    sectionEnvironment,
    concurrent2DPts,
    pickerParentViewId,
    firstAxisObj,
    secondAxisObj,
    thirdAxisObj,
    sectionLabel,
    fixedPlane,
    removedSector,
    hatchAngleDeg,
    hatchSpacingMm,
    showHiddenEdges2D,
  ]);

  const concurrentSection = concurrentBuild.definition;
  const concurrentError = concurrentBuild.error;

  const handleSelectAxis3D = useCallback(
    (axis: ReferenceAxis3D) => {
      setUseManualOrientation(false);
      if (sectionTab === 'concurrent') {
        if (pickSlot === 1) {
          setFirstAxisId(axis.id);
          setPickSlot(2);
        } else if (pickSlot === 2) {
          setSecondAxisId(axis.id);
          setPickSlot(3);
        } else {
          setThirdAxisId(axis.id);
        }
        return;
      }
      if (pickSlot === 1 || !firstAxisId) {
        setFirstAxisId(axis.id);
        setPickSlot(2);
      } else {
        setSecondAxisId(axis.id);
      }
    },
    [firstAxisId, pickSlot, sectionTab]
  );

  const handleSelectAxisFromList = useCallback((slot: 1 | 2 | 3, axisId: string | null) => {
    if (slot === 1) setFirstAxisId(axisId);
    else if (slot === 2) setSecondAxisId(axisId);
    else setThirdAxisId(axisId);
  }, []);

  const handleResetSectionReferences = useCallback(() => {
    setFirstAxisId(null);
    setSecondAxisId(null);
    setThirdAxisId(null);
    setPickSlot(1);
    setSectionAngleDeg(0);
    setSectionOffsetMm(0);
    setSectionMesh(null);
    setRemovedSectionMesh(null);
    setShowSectionMesh(false);
    setSectionPreview(null);
    setUnfoldingAnim((u) => ({ ...u, active: false, playing: false, progress: 0, phase: 1, currentUnfoldDeg: 0 }));
  }, []);

  // Unfolding 8-phase animation driver
  useEffect(() => {
    if (!unfoldingAnim.active || !unfoldingAnim.playing || !concurrentSection) return;
    let raf = 0;
    let prev = performance.now();
    const targetDeg = concurrentSection.unfoldingAngleDeg;
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      setUnfoldingAnim((curr) => {
        if (!curr.playing) return curr;
        const nextProg = Math.min(1, curr.progress + (dt * curr.speed) / 7.5);
        const phase = Math.min(8, Math.max(1, Math.floor(nextProg * 8) + 1)) as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
        // Rotate smoothly across phases 5..7 (progress 0.50 -> 0.875)
        const rotT = Math.max(0, Math.min(1, (nextProg - 0.5) / 0.375));
        const eased = rotT * rotT * (3 - 2 * rotT);
        const currentUnfoldDeg =
          curr.phase >= 7 || nextProg >= 0.875 ? targetDeg : targetDeg * eased;
        return {
          ...curr,
          progress: nextProg,
          phase,
          currentUnfoldDeg,
          playing: nextProg < 1,
        };
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [unfoldingAnim.active, unfoldingAnim.playing, concurrentSection]);

  const handleGenerateSection3D = useCallback(async () => {
    if (!cadPayload) return;
    const reqSection: Record<string, unknown> = {
      view: sectionViewKind,
      offset_mm: sectionOffsetMm,
      include_2d: true,
      include_removed_mesh: showRemovedPart,
    };
    if (sectionTab === 'concurrent' && concurrentSection?.valid) {
      reqSection.concurrent = concurrentSection;
    } else if (sectionTab === 'single' && !useManualOrientation && parametricSection?.valid) {
      reqSection.definition = parametricSection;
    }
    await runJob(
      {
        api_version: 'v2',
        operation: 'section',
        cad: cadPayload,
        orientation,
        section: reqSection,
      },
      (res) => {
        if (res.section_mesh) {
          setSectionMesh(res.section_mesh);
          setShowSectionMesh(true);
        }
        if (res.removed_section_mesh) {
          setRemovedSectionMesh(res.removed_section_mesh);
        }
        if (res.section_preview) {
          setSectionPreview(res.section_preview);
        }
      }
    );
  }, [
    cadPayload,
    concurrentSection,
    orientation,
    parametricSection,
    runJob,
    sectionOffsetMm,
    sectionTab,
    sectionViewKind,
    showRemovedPart,
    useManualOrientation,
  ]);

  const handleCancelSection = useCallback(() => {
    void handleCancelJob();
    setSectionMesh(null);
    setRemovedSectionMesh(null);
    setSectionPreview(null);
    setShowSectionMesh(false);
    setShowSectionPlane(false);
    setUnfoldingAnim((u) => ({ ...u, active: false, playing: false }));
  }, [handleCancelJob]);

  const handleAddSection2D = useCallback(async () => {
    const label = (sectionLabel || 'A-A').trim().toUpperCase();
    let spec: AddedSectionSpec;
    if (sectionTab === 'concurrent' && concurrentSection?.valid) {
      spec = {
        view: concurrentSection.parentViewId,
        offset_mm: 0,
        label,
        concurrent: { ...concurrentSection, label },
        kindLabel: 'Piani concorrenti',
      };
    } else if (sectionTab === 'single' && !useManualOrientation && parametricSection?.valid) {
      spec = {
        view: parametricSection.parentViewId ?? sectionViewKind,
        offset_mm: 0,
        label,
        parametric: { ...parametricSection, label },
        kindLabel: 'Piano per assi',
      };
    } else {
      spec = {
        view: sectionViewKind,
        offset_mm: sectionOffsetMm,
        label,
        kindLabel: 'Manuale',
      };
    }
    const nextList = [...addedSections.filter((s) => s.label !== label), spec];
    setAddedSections(nextList);
    setAddedSection(spec);
    if (spec.concurrent) {
      // Keep the parent view (e.g. TOP) visible so the bent two-ray cutting trace stays on the sheet
      setReplaceSourceWithSection(false);
    }
    setSectionLabel(nextSectionLabel(nextList.map((s) => s.label)));
    await runProject(orientation, spec);
  }, [
    addedSections,
    concurrentSection,
    orientation,
    parametricSection,
    runProject,
    sectionLabel,
    sectionOffsetMm,
    sectionTab,
    sectionViewKind,
    useManualOrientation,
  ]);

  const handleDeleteSection = useCallback(
    async (label: string) => {
      const nextList = addedSections.filter((s) => s.label !== label);
      setAddedSections(nextList);
      setSelectedViews((prev) => prev.filter((v) => v !== label));
      const nextSingle = nextList[nextList.length - 1] ?? null;
      setAddedSection(nextSingle);
      setSectionLabel(nextSectionLabel(nextList.map((s) => s.label)));
      await runProject(orientation, nextSingle);
    },
    [addedSections, orientation, runProject]
  );

  const handleApplyAuxiliaryPlane = useCallback(async () => {
    if (!cadPayload || !result) return;
    let nextIdx = 0;
    while (appliedAuxPlanes.some((p) => p.id === 'AUX_' + String.fromCharCode(65 + nextIdx))) nextIdx++;
    const letter = String.fromCharCode(65 + nextIdx);
    const id = `AUX_${letter}`;
    const displayLabel = `VISTA ${letter}`;
    const tf = result.teaching_frame;
    const worldNormal: Vec3 | undefined = auxPickedFace
      ? [
          auxPickedFace.normal[0] * tf.x_axis[0] +
            auxPickedFace.normal[1] * tf.y_axis[0] +
            auxPickedFace.normal[2] * tf.z_axis[0],
          auxPickedFace.normal[0] * tf.x_axis[1] +
            auxPickedFace.normal[1] * tf.y_axis[1] +
            auxPickedFace.normal[2] * tf.z_axis[1],
          auxPickedFace.normal[0] * tf.x_axis[2] +
            auxPickedFace.normal[1] * tf.y_axis[2] +
            auxPickedFace.normal[2] * tf.z_axis[2],
        ]
      : undefined;
    const spec: AuxiliaryPlaneSpec = {
      id,
      parent_view_id: auxParentView,
      tilt_angle_deg: auxPickedFace ? 0 : auxAngleDeg,
      ...(worldNormal ? { normal: worldNormal } : {}),
      inverted: auxInverted,
      display_label: displayLabel,
      display_mode: auxDisplayMode,
      placement_mode: auxPlacementMode,
      show_direction_arrow: auxShowArrow,
      show_hidden_edges: auxShowHidden,
      break_line_style: auxBreakLineStyle,
      partial_region: {
        marginMm: Math.max(2, Math.min(40, auxMarginMm)),
      },
      ...(auxPickedFace ? { source_face_id: String(auxPickedFace.faceId) } : {}),
    };
    const nextList = [...appliedAuxPlanes, spec];
    setAppliedAuxPlanes(nextList);
    setAuxPreviewVisible(true);
    setAuxPickMode(false);
    await runProject(orientation, addedSection, nextList);
  }, [
    addedSection,
    appliedAuxPlanes,
    auxAngleDeg,
    auxBreakLineStyle,
    auxDisplayMode,
    auxInverted,
    auxMarginMm,
    auxParentView,
    auxPickedFace,
    auxPlacementMode,
    auxShowArrow,
    auxShowHidden,
    cadPayload,
    orientation,
    result,
    runProject,
  ]);

  const handleCancelAuxiliaryPlane = useCallback(() => {
    setAuxPickMode(false);
    setAuxPickedFace(null);
    setAuxPreviewVisible(false);
  }, []);

  const auxDisplayLabelById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of appliedAuxPlanes) {
      map[p.id] = p.display_label ?? `VISTA ${p.id.replace(/^AUX_/, '')}`;
    }
    for (const v of result?.views ?? []) {
      if (v.classification === 'AUXILIARY_VIEW' && v.auxiliary_metadata?.displayLabel) {
        map[v.name] = v.auxiliary_metadata.displayLabel;
      }
    }
    return map;
  }, [appliedAuxPlanes, result?.views]);

  // Animate projection box when playing
  useEffect(() => {
    if (!boxPlaying || mode !== 'box') return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setBoxProgress((p) => {
        const next = p + dt * 0.35;
        if (next >= 1) {
          setBoxPlaying(false);
          return 1;
        }
        return next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [boxPlaying, mode]);

  // Recompute box animation on rear_parent change
  const handleRearParentChange = useCallback(
    async (rp: 'LEFT' | 'RIGHT') => {
      setRearParent(rp);
      if (exactJobId) {
        try {
          const box = await generateBox(exactJobId, { rear_parent: rp });
          setResult((prev) => (prev ? { ...prev, box } : prev));
        } catch {
          // ignore
        }
      }
    },
    [exactJobId]
  );

  const sheetOptions = useMemo(() => {
    const viewsToInclude = [...selectedViews];
    const replacements: Record<string, string> = {};
    if (addedSection) {
      const secViewObj = result?.views?.find((v) => v.name === addedSection.label);
      if (secViewObj) {
        if (!viewsToInclude.includes(addedSection.label)) {
          viewsToInclude.push(addedSection.label);
        }
        const validSource = secViewObj.source_view;
        if (replaceSourceWithSection && validSource && validSource === addedSection.view) {
          const idx = viewsToInclude.indexOf(validSource);
          if (idx >= 0) viewsToInclude.splice(idx, 1);
          replacements[addedSection.label] = validSource;
        }
      }
    }
    return {
      artifacts: ['svg' as const],
      views: viewsToInclude,
      format: sheetFormat,
      scale: sheetScale,
      fit_candidates: [5, 2, 1, 0.5, 0.25, 0.2, 0.1, 0.05],
      show_hidden: showHidden,
      show_centers: showCenters,
      show_hatch: showHatch,
      tangent_mode: tangentMode,
      render_profile: renderProfile,
      hidden_by_view: hiddenByView,
      section_replacements: replacements,
      ...(Object.keys(auxOverrides).length > 0 ? { auxiliary_overrides: auxOverrides } : {}),
      metadata,
    };
  }, [
    addedSection,
    auxOverrides,
    hiddenByView,
    metadata,
    renderProfile,
    replaceSourceWithSection,
    result?.views,
    selectedViews,
    sheetFormat,
    sheetScale,
    showCenters,
    showHatch,
    showHidden,
    tangentMode,
  ]);

  const sheetOptionsKey = useMemo(
    () => `${exactJobId ?? ''}::${JSON.stringify(sheetOptions)}`,
    [exactJobId, sheetOptions]
  );

  // Refresh sheet SVG whenever exactJobId or sheetOptions change (NEVER modifies sheetZoom!)
  useEffect(() => {
    if (!exactJobId || !result?.views) return;
    let active = true;
    generateSheet(exactJobId, sheetOptions)
      .then((res) => {
        if (!active) return;
        setLiveSheetSvg(res.svg);
        setLiveSheetScale(res.scale);
        setLiveSheetSyncedKey(sheetOptionsKey);
        setExportError(null);
      })
      .catch((err) => {
        if (active) {
          setLiveSheetSyncedKey('');
          setExportError(formatExportErrorMessage(err instanceof Error ? err.message : String(err)));
        }
      });
    return () => {
      active = false;
    };
  }, [exactJobId, result?.views, sheetOptions, sheetOptionsKey]);

  const handleExportDownload = useCallback(
    async (format: 'svg' | 'pdf', customFilename?: string) => {
      if (!exactJobId) {
        setExportError('Conferma le proiezioni esatte (FRONT) prima di esportare.');
        return;
      }
      if (isExporting) return;
      setExportError(null);

      const rawName = cadPayload?.filename || activeSampleId || 'OrthoLearn';
      const stem = rawName.replace(/\.(step|stp)$/i, '').replace(/[^\w.-]+/g, '_').slice(0, 100) || 'OrthoLearn';
      const filename = customFilename
        ? customFilename.toLowerCase().endsWith(`.${format}`)
          ? customFilename
          : `${customFilename}.${format}`
        : `${stem}.${format}`;

      // Synchronous SVG download when current liveSheetSvg is already in sync (preserves iframe user gesture!)
      if (
        format === 'svg' &&
        liveSheetSvg &&
        liveSheetSyncedKey === sheetOptionsKey
      ) {
        try {
          const blob = new Blob([liveSheetSvg], { type: 'image/svg+xml;charset=utf-8' });
          const { objectUrl } = triggerBlobDownload(blob, filename);
          updateReadyExport({ format: 'svg', url: objectUrl, filename, svgText: liveSheetSvg });
          setExportModalOpen(false);
          return;
        } catch {
          // Fall through to authorized server export fallback
        }
      }

      setIsExporting(true);
      try {
        const artifact = await requestExportArtifact(exactJobId, format, {
          ...sheetOptions,
          artifacts: [format],
        });
        const blob = await fetchAuthorizedExportBlob(artifact.url);
        const { objectUrl } = triggerBlobDownload(blob, filename || artifact.filename);
        const svgText = format === 'svg' ? await blob.text() : undefined;
        updateReadyExport({ format, url: objectUrl, filename: filename || artifact.filename, svgText });
        setExportModalOpen(false);
      } catch (err) {
        setExportError(formatExportErrorMessage(err instanceof Error ? err.message : String(err)));
      } finally {
        setIsExporting(false);
      }
    },
    [
      activeSampleId,
      cadPayload?.filename,
      exactJobId,
      isExporting,
      liveSheetSvg,
      liveSheetSyncedKey,
      sheetOptions,
      sheetOptionsKey,
      updateReadyExport,
    ]
  );

  const handleLocalFileUpload = useCallback(
    (file: File | undefined) => {
      if (!file || isBusy) return;
      setImportError(null);
      const reader = new FileReader();
      reader.onerror = () => {
        setImportError('Impossibile leggere il file selezionato. Riprova.');
      };
      reader.onload = async () => {
        try {
          const buf = reader.result as ArrayBuffer;
          const bytes = new Uint8Array(buf);
          let binary = '';
          const chunk = 0x8000;
          for (let i = 0; i < bytes.length; i += chunk) {
            binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
          }
          const b64 = btoa(binary);
          await loadModel(
            { format: 'STEP', filename: file.name, data_base64: b64 },
            null,
            file.name.replace(/\.(step|stp)$/i, '')
          );
        } catch {
          setImportError('Errore durante la lettura del file STEP.');
        }
      };
      reader.readAsArrayBuffer(file);
    },
    [isBusy, loadModel]
  );

  const toggleViewSelection = (v: string) => {
    if (addedSection && replaceSourceWithSection) {
      if (v === addedSection.label) {
        setReplaceSourceWithSection(false);
        setSelectedViews((prev) => {
          const next = prev.filter((x) => x !== addedSection.label);
          return next.length > 0 ? next : [addedSection.view];
        });
        return;
      }
      if (v === addedSection.view) {
        setReplaceSourceWithSection(false);
        setSelectedViews((prev) => {
          const withView = prev.includes(v) ? prev : [...prev, v];
          return withView.includes(addedSection.label) ? withView : [...withView, addedSection.label];
        });
        return;
      }
    }
    setSelectedViews((prev) => {
      if (prev.includes(v)) {
        if (prev.length === 1) return prev;
        return prev.filter((x) => x !== v);
      }
      return [...prev, v];
    });
  };

  const projectionReady = Boolean(exactJobId && result?.views && result.views.length >= 6);
  const availableViewNames = useMemo(() => {
    const names = [...ALL_VIEW_ORDER] as string[];
    if (addedSection && !names.includes(addedSection.label)) {
      names.push(addedSection.label);
    }
    for (const plane of appliedAuxPlanes) if (!names.includes(plane.id)) names.push(plane.id);
    return names;
  }, [addedSection, appliedAuxPlanes]);

  const activeCandidate = candidates[activeCandidateIdx] ?? null;
  const hasModel = Boolean(cadPayload && result);

  const triggerCameraPreset = (preset: CameraPreset) => {
    setCameraPresetSignal((prev) => ({ preset, seq: (prev?.seq ?? 0) + 1 }));
  };

  // Tri-state link between 3.3 (hiddenByView) and 3.4 (Spigoli nascosti)
  const hiddenViewStates = availableViewNames.map((v) => hiddenByView[v] ?? showHidden);
  const allHiddenOn = hiddenViewStates.length > 0 && hiddenViewStates.every(Boolean);
  const someHiddenOn = hiddenViewStates.some(Boolean);
  const hiddenMixed = someHiddenOn && !allHiddenOn;

  const toggleGlobalHidden = (next: boolean) => {
    setShowHidden(next);
    setHiddenByView({});
  };

  const defaultExportBaseName = (cadPayload?.filename || activeSampleId || 'tavola_ortholearn')
    .replace(/\.(step|stp)$/i, '');

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#edf3f9] text-slate-900">
      {/* Symmetric 3-column Top Navigation Header (Consegna 02 §2) */}
      <header className="z-30 grid grid-cols-[1fr_auto_1fr] items-center gap-3 border-b border-slate-200/80 bg-white px-4 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        {/* Left: Brand + truncated model name + single Cambia modello */}
        <div className="flex min-w-0 items-center gap-2.5 justify-self-start">
          <div className="flex shrink-0 items-center gap-2.5">
            <div className="h-8 w-8 shrink-0 overflow-hidden rounded-[9px] bg-[#0b101a] shadow-[0_2px_6px_rgba(15,23,42,0.18)]">
              <img
                src="/assets/aistudio/Gemini_Generated_Image_981d63e29145296d_3c3f7765.jpeg"
                alt="OrthoLearn"
                className="h-full w-full scale-[1.22] object-cover"
              />
            </div>
            <span className="whitespace-nowrap text-[15px] font-bold tracking-tight text-slate-900">
              OrthoLearn
            </span>
          </div>

          {hasModel && (
            <>
              <span className="hidden h-5 w-px shrink-0 bg-slate-200 sm:block" aria-hidden="true" />
              <button
                type="button"
                title={`Cambia modello (${activeSampleId})`}
                aria-label={`Cambia modello: ${activeSampleId}`}
                data-testid="change-model-btn"
                onClick={() => {
                  setImportError(null);
                  setImportOpen(true);
                }}
                className="flex h-8 max-w-[220px] min-w-0 items-center gap-1.5 rounded-lg border border-transparent px-2 text-xs font-semibold text-slate-700 transition-colors hover:border-sky-200 hover:bg-sky-50 hover:text-[#0284c7] focus-visible:outline-2 focus-visible:outline-[#0284c7]"
              >
                <span className="truncate" data-testid="active-model-name">
                  {activeSampleId}
                </span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
              </button>
            </>
          )}
        </div>

        {/* Center: Always dead-center mode switcher + Esporta action button */}
        <nav
          aria-label="Modalità di lavoro"
          data-testid="top-mode-nav"
          className="flex shrink-0 items-center gap-0.5 justify-self-center rounded-xl border border-slate-200/80 bg-[#f4f7fb] p-0.5"
        >
          {(
            [
              ['model3d', 'Modello 3D', Box],
              ['box', 'Cubo Proiezioni', Layers],
              ['sheet', 'Tavola', FileSpreadsheet],
            ] as const
          ).map(([id, label, Icon]) => {
            const active = hasModel && mode === id;
            return (
              <button
                key={id}
                type="button"
                disabled={!hasModel}
                data-testid={`nav-${id}`}
                onClick={() => {
                  setMode(id);
                  setDisplayMenuOpen(false);
                }}
                className={`flex items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 py-1.5 text-xs font-medium transition-all disabled:cursor-not-allowed disabled:opacity-45 ${
                  active
                    ? 'bg-white font-semibold text-slate-900 shadow-[0_1px_3px_rgba(15,23,42,0.08)] ring-1 ring-slate-200/70'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#0284c7]' : 'text-slate-500'}`} />
                <span>{label}</span>
              </button>
            );
          })}
          <button
            ref={exportButtonRef}
            type="button"
            disabled={!hasModel}
            data-testid="nav-export"
            onClick={() => {
              setExportError(null);
              setExportModalOpen(true);
            }}
            className="flex items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 py-1.5 text-xs font-medium text-slate-600 transition-all hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Download className="h-3.5 w-3.5 text-slate-500" />
            <span>Esporta</span>
          </button>
        </nav>

        {/* Right: Primary Reset Action */}
        <div className="flex shrink-0 items-center gap-2 justify-self-end">
          {hasModel && (mode === 'model3d' || mode === 'box') && (
            <button
              type="button"
              title="Ripristina orientamento camera"
              onClick={() => setResetSignal((s) => s + 1)}
              className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <RotateCcw className="h-3.5 w-3.5 text-slate-500" />
              <span className="hidden sm:inline">Ripristina vista</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Workspace */}
      <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {!hasModel ? (
          <StepImportScreen
            samples={samples}
            samplesLoading={samplesLoading}
            samplesError={samplesError}
            maxUploadBytes={maxUploadBytes}
            loading={isBusy}
            loadingLabel={progressMsg}
            error={importError}
            canCancel={false}
            onCancel={() => {}}
            onSelectFile={handleLocalFileUpload}
            onSelectSample={selectSample}
            onRetrySamples={loadCatalog}
          />
        ) : mode === 'model3d' || mode === 'box' ? (
          <div className="relative h-full w-full flex-1 bg-[#edf3f9]">
            {/* Full-Bleed WebGL Canvas with real B-Rep edges + integrated OrientationGizmo */}
            <CadViewport
              mode={mode}
              modelId={result?.model_id ?? null}
              mesh={result?.mesh ?? null}
              sectionMesh={sectionMesh ?? null}
              showSectionMesh={showSectionMesh}
              box={result?.box ?? null}
              faceProjections={result?.face_projections ?? null}
              boxProgress={boxProgress}
              boxFaceOpacity={boxFaceOpacity}
              showProjectionRays={showProjectionRays}
              boxShowHidden={allHiddenOn}
              boxShowCenters={showCenters}
              boxShowTangents={tangentMode !== 'REMOVED'}
              projectionReady={projectionReady}
              showGrid={showGrid}
              showAxes={showAxes}
              showDimensions={false}
              showPlanes={showPlanes}
              showObject={showObject}
              showSectionPlane={showSectionPlane && useManualOrientation}
              sectionViewKind={sectionViewKind}
              sectionOffsetMm={sectionOffsetMm}
              auxiliaryPlanePreview={
                mode === 'model3d' && auxPreviewVisible
                  ? {
                      parentViewId: auxParentView === 'AUTO' ? 'FRONT' : auxParentView,
                      tiltAngleDeg: auxPickedFace ? 0 : auxAngleDeg,
                      normal: auxPickedFace?.normal,
                      inverted: auxInverted,
                      origin: auxPickedFace?.point,
                      showRelation: auxShowRelation,
                      displayMode: auxDisplayMode,
                    }
                  : null
              }
              cameraMode={cameraMode}
              cameraPresetSignal={cameraPresetSignal}
              resetSignal={resetSignal}
              displayMode={displayMode}
              onSelectCameraPreset={triggerCameraPreset}
              onHomeCamera={() => triggerCameraPreset('isometric')}
              onResetCamera={() => setResetSignal((s) => s + 1)}
              facePickMode={mode === 'model3d' && !sectionExplorerOpen && (facePickMode || auxPickMode)}
              selectedFacePreview={mode === 'model3d' ? (auxPickMode ? auxPickedFace : pendingFacePick) : null}
              onPickFace={mode === 'model3d' ? handlePickFace : undefined}
              onPickPlanarFace={mode === 'model3d' && !facePickMode && !auxPickMode && !sectionExplorerOpen ? handlePickPlanarFace : undefined}
              sectionToolOpen={mode === 'model3d' && sectionExplorerOpen}
              sectionTab={sectionTab}
              referenceAxes={referenceAxes}
              showPrimaryAxes={showPrimaryAxes}
              showFunctionalAxes={showFunctionalAxes}
              showAuxiliaryAxes={showAuxiliaryAxes}
              selectedFirstAxisId={firstAxisId}
              selectedSecondAxisId={secondAxisId}
              selectedThirdAxisId={thirdAxisId}
              hoveredAxisId={hoveredAxisId}
              incompatibleAxisId={incompatibleAxisId}
              onHoverAxis={setHoveredAxisId}
              onSelectAxis={handleSelectAxis3D}
              parametricSection={parametricSection}
              previewParametricSection={previewParametricSection}
              concurrentSection={concurrentSection}
              showInteractivePlane={showSectionPlane}
              showIntersectionTrace={showIntersectionTrace}
              showObservationArrow={showObservationArrow}
              enableLiveClipping={enableLiveClipping}
              showRemovedPart={showRemovedPart}
              removedSectionMesh={removedSectionMesh ?? null}
              cutSurfaceStyle={cutSurfaceStyle}
              snap15Deg={snap15Deg}
              onRotateSectionAngle={setSectionAngleDeg}
              unfoldingAnim={unfoldingAnim}
            />

            {/* Floating Top Viewport Bar (offset right so OrientationGizmo stays completely unobstructed) */}
            <div className="pointer-events-none absolute top-3.5 right-[136px] left-4 z-20 flex items-center justify-between gap-3">
              {/* Left Zone: Collapsed Ispettore FRONT trigger (model3d only) */}
              <div className="flex min-w-0 items-center justify-start">
                {mode === 'model3d' && (
                  <button
                    type="button"
                    onClick={() => setFrontProposalOpen((o) => !o)}
                    aria-expanded={frontProposalOpen}
                    className={`cad-floating-pill pointer-events-auto flex items-center gap-1.5 whitespace-nowrap rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      frontProposalOpen
                        ? 'border-sky-400 bg-sky-50/90 text-[#0284c7]'
                        : 'border-slate-200/70 text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <span>Ispettore FRONT</span>
                    <ChevronRight
                      className={`h-3.5 w-3.5 text-[#0284c7] transition-transform ${
                        frontProposalOpen ? 'rotate-90' : ''
                      }`}
                    />
                  </button>
                )}
              </div>

              {/* Right Zone: Prosp/Orto Toggle + Visualizza Menu (with 5 CAD edge modes) + Proprietà / Collapse */}
              <div className="flex min-w-0 items-center justify-end gap-2">
                <div className="cad-floating-pill pointer-events-auto flex items-center rounded-2xl border border-slate-200/70 p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setCameraMode('perspective')}
                    className={`whitespace-nowrap rounded-xl px-3 py-1 font-semibold transition-colors ${
                      cameraMode === 'perspective'
                        ? 'bg-[#0284c7] text-white shadow-[0_1px_4px_rgba(2,132,199,0.28)]'
                        : 'text-slate-700 hover:text-slate-900'
                    }`}
                  >
                    Prosp.
                  </button>
                  <button
                    type="button"
                    onClick={() => setCameraMode('orthographic')}
                    className={`whitespace-nowrap rounded-xl px-3 py-1 font-semibold transition-colors ${
                      cameraMode === 'orthographic'
                        ? 'bg-[#0284c7] text-white shadow-[0_1px_4px_rgba(2,132,199,0.28)]'
                        : 'text-slate-700 hover:text-slate-900'
                    }`}
                  >
                    Orto.
                  </button>
                </div>

                <div className="relative pointer-events-auto">
                  <button
                    type="button"
                    aria-expanded={displayMenuOpen}
                    data-testid="visualizza-menu-btn"
                    onClick={() => {
                      setDisplayMenuOpen((o) => !o);
                    }}
                    className={`cad-floating-pill flex items-center gap-1.5 whitespace-nowrap rounded-2xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      displayMenuOpen
                        ? 'border-sky-400 bg-sky-50/90 text-[#0284c7]'
                        : 'border-slate-200/70 text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <Eye className="h-3.5 w-3.5 text-[#0284c7]" />
                    <span>Visualizza</span>
                  </button>

                  {displayMenuOpen && (
                    <div
                      data-testid="visualizza-menu"
                      className="cad-floating-card absolute top-11 right-0 z-30 w-64 rounded-2xl border border-slate-200/70 p-3 text-xs"
                    >
                      <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2">
                        <span className="font-bold text-slate-900">Visualizzazione</span>
                        <button
                          type="button"
                          aria-label="Chiudi menu Visualizza"
                          onClick={() => setDisplayMenuOpen(false)}
                          className="rounded-lg p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="mb-2 border-b border-slate-100 pb-2">
                        <div className="mb-1 px-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                          Stile modello 3D
                        </div>
                        <div className="space-y-0.5" role="radiogroup" aria-label="Stile di visualizzazione 3D">
                          {VIEWPORT_DISPLAY_MODES.map((dm) => {
                            const active = displayMode === dm.id;
                            return (
                              <button
                                key={dm.id}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                data-testid={`display-mode-${dm.id}`}
                                onClick={() => setDisplayMode(dm.id)}
                                className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] font-medium transition-colors ${
                                  active
                                    ? 'bg-sky-50 font-semibold text-[#0284c7]'
                                    : 'text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <span
                                  className={`h-2 w-2 shrink-0 rounded-full border ${
                                    active ? 'border-[#0284c7] bg-[#0284c7]' : 'border-slate-300 bg-white'
                                  }`}
                                />
                                <span>{dm.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="space-y-1">
                        {[
                          ['Griglia', showGrid, setShowGrid],
                          ['Assi', showAxes, setShowAxes],
                          ['Piani', showPlanes, setShowPlanes],
                          ['Oggetto', showObject, setShowObject],
                        ].map(([label, val, setter]) => (
                          <div
                            key={label as string}
                            className="flex items-center rounded-lg px-2 py-1 text-slate-700 transition-colors hover:bg-slate-50"
                          >
                            <AnimatedCheckbox
                              checked={val as boolean}
                              onChange={setter as (v: boolean) => void}
                              label={<span className="font-medium">{label as string}</span>}
                              className="w-full"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {mode === 'box' && (
                  <button
                    type="button"
                    title={boxInspectorOpen ? 'Comprimi pannello' : 'Espandi pannello'}
                    aria-label={boxInspectorOpen ? 'Comprimi pannello Cubo di Proiezione' : 'Espandi pannello Cubo di Proiezione'}
                    onClick={() => {
                      setBoxInspectorOpen((o) => !o);
                      setDisplayMenuOpen(false);
                    }}
                    className="cad-floating-pill pointer-events-auto flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200/70 text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
                  >
                    {boxInspectorOpen ? (
                      <PanelRightClose className="h-4 w-4" />
                    ) : (
                      <PanelRightOpen className="h-4 w-4" />
                    )}
                  </button>
                )}
              </div>
            </div>

            {/* Busy / Error HUD Notice */}
            {(isBusy || errorMsg) && (
              <div className="cad-floating-pill pointer-events-auto absolute top-16 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-sky-200 px-3.5 py-1.5 text-xs">
                {isBusy && (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0284c7]" />
                    <span className="font-semibold text-slate-800">{progressMsg || 'Elaborazione...'}</span>
                    <button
                      type="button"
                      onClick={handleCancelJob}
                      className="ml-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-600 hover:bg-rose-100"
                    >
                      Annulla
                    </button>
                  </>
                )}
                {!isBusy && errorMsg && (
                  <>
                    <span className="font-medium text-rose-700">{errorMsg}</span>
                    <button
                      type="button"
                      onClick={() => setErrorMsg(null)}
                      className="text-slate-400 hover:text-slate-600"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
            )}

            {/* 3D MODEL MODE OVERLAYS */}
            {mode === 'model3d' && (
              <>
                {/* Floating Left: Collapsible Intelligent FRONT Proposal Card */}
                {frontProposalOpen && (
                  <div className="pointer-events-none absolute top-16 left-4 bottom-4 z-20 flex flex-col">
                    <div className="cad-floating-card pointer-events-auto max-h-full w-[280px] overflow-y-auto rounded-2xl border border-slate-200/70 p-3.5">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <Sparkles className="h-3.5 w-3.5 text-[#0284c7]" />
                          <span className="text-xs font-bold text-slate-900">FRONT · Vista Proposta</span>
                        </div>
                        <div className="flex items-center gap-1">
                          {customFacePicked ? (
                            <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-amber-200">
                              3D
                            </span>
                          ) : activeCandidate ? (
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${
                                activeCandidate.isCanonical
                                  ? 'bg-sky-50 text-sky-700 ring-sky-200'
                                  : 'bg-indigo-50 text-indigo-700 ring-indigo-200'
                              }`}
                            >
                              {activeCandidateIdx + 1}/{candidates.length}
                            </span>
                          ) : null}
                          <button
                            type="button"
                            title="Riduci pannello FRONT"
                            onClick={() => setFrontProposalOpen(false)}
                            className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <FrontPreviewPanel view={previewView} compact />

                      <div className="mt-2 min-h-[32px]">
                        <div className="text-xs font-semibold text-slate-800">
                          {customFacePicked
                            ? 'Faccia piana selezionata sul modello'
                            : activeCandidate?.label ?? 'Analisi geometrica in corso...'}
                        </div>
                        <div className="mt-0.5 text-[11px] leading-snug text-slate-500">
                          {customFacePicked
                            ? 'Orientamento impostato dalla normale cliccata in 3D.'
                            : activeCandidate?.rationale ?? 'Valutazione di simmetrie, fori e profili.'}
                        </div>
                      </div>

                      {candidates.length > 0 && (
                        <div className="mt-2 flex items-center justify-between gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleSelectCandidate(activeCandidateIdx - 1)}
                            className="flex shrink-0 items-center gap-0.5 rounded-md bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100 disabled:opacity-50"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                            <span>Precedente</span>
                          </button>

                          <div className="flex min-w-0 flex-1 items-center justify-center gap-1 overflow-hidden px-1">
                            {candidates.map((c, idx) => (
                              <button
                                key={c.id}
                                type="button"
                                title={`${idx + 1}. ${c.label}`}
                                onClick={() => handleSelectCandidate(idx)}
                                className={`h-2 shrink-0 rounded-full transition-all ${
                                  !customFacePicked && idx === activeCandidateIdx
                                    ? 'w-3.5 bg-[#0284c7]'
                                    : c.isCanonical
                                      ? 'w-2 bg-slate-300 hover:bg-slate-400'
                                      : 'w-2 bg-indigo-300 hover:bg-indigo-400'
                                }`}
                              />
                            ))}
                          </div>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleSelectCandidate(activeCandidateIdx + 1)}
                            className="flex shrink-0 items-center gap-0.5 rounded-md bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100 disabled:opacity-50"
                          >
                            <span>Successiva</span>
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={!cadPayload || isBusy}
                        onClick={handleConfirmProject}
                        className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#0f172a] px-3 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-slate-800 disabled:opacity-50"
                      >
                        {projectionReady && <Check className="h-3.5 w-3.5 text-emerald-400" />}
                        <span>Conferma FRONT e genera proiezioni</span>
                      </button>

                      {/* Manual Primary Face Selection */}
                      <div className="mt-2.5 border-t border-slate-100 pt-2.5">
                        <button
                          type="button"
                          data-testid="pick-primary-face-btn"
                          disabled={!cadPayload || !result}
                          onClick={() => {
                            setFacePickMode((prev) => {
                              const next = !prev;
                              if (!next) setPendingFacePick(null);
                              return next;
                            });
                          }}
                          className={`flex w-full items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                            facePickMode
                              ? 'border-sky-400 bg-sky-50 text-[#0284c7]'
                              : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                          }`}
                        >
                          <Crosshair className="h-3.5 w-3.5" />
                          <span>Scegli faccia principale</span>
                        </button>

                        {(facePickMode || pendingFacePick) && (
                          <div className="mt-2 space-y-2 rounded-xl border border-amber-200 bg-amber-50/60 p-2.5 text-[11px]">
                            <div className="font-semibold text-slate-800">
                              {pendingFacePick
                                ? pendingFacePick.isCurved
                                  ? `Faccia curva (${pendingFacePick.surfaceType}) — avviso stabilità normale`
                                  : `Faccia piana #${pendingFacePick.faceId}`
                                : 'Clicca una faccia sul modello 3D...'}
                            </div>
                            {pendingFacePick && (
                              <>
                                <div className="font-mono text-[10px] text-slate-600">
                                  Rotazione: {pendingFacePick.rotationDeg}° ·{' '}
                                  {pendingFacePick.inverted ? 'Normale invertita' : 'Normale uscente'}
                                </div>
                                <div className="grid grid-cols-2 gap-1.5">
                                  <button
                                    type="button"
                                    data-testid="face-rotate-90-btn"
                                    onClick={() =>
                                      setPendingFacePick((p) =>
                                        p ? { ...p, rotationDeg: (p.rotationDeg + 90) % 360 } : p
                                      )
                                    }
                                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                                  >
                                    Ruota di 90°
                                  </button>
                                  <button
                                    type="button"
                                    data-testid="face-invert-btn"
                                    onClick={() =>
                                      setPendingFacePick((p) => (p ? { ...p, inverted: !p.inverted } : p))
                                    }
                                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                                  >
                                    Inverti direzione
                                  </button>
                                </div>
                                <div className="grid grid-cols-2 gap-1.5">
                                  <button
                                    type="button"
                                    data-testid="face-apply-btn"
                                    disabled={isBusy}
                                    onClick={() => void handleApplyFacePick()}
                                    className="rounded-lg bg-[#0284c7] px-2 py-1 font-semibold text-white hover:bg-[#0369a1] disabled:opacity-50"
                                  >
                                    Vista ausiliaria
                                  </button>
                                  <button
                                    type="button"
                                    data-testid="face-cancel-btn"
                                    onClick={handleCancelFacePick}
                                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                                  >
                                    Annulla
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        )}

                        {activeCustomFrame && !pendingFacePick && (
                          <button
                            type="button"
                            data-testid="reset-auto-orient-btn"
                            disabled={isBusy}
                            onClick={() => void handleResetAutoOrientation()}
                            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Ripristina orientamento automatico</span>
                          </button>
                        )}
                      </div>

                      {/* Concurrent-Plane Auxiliary Projections */}
                      <div className="mt-2.5 border-t border-slate-100 pt-2.5">
                        <button
                          type="button"
                          data-testid="concurrent-planes-toggle"
                          disabled={!cadPayload || !result}
                          onClick={() => setAuxiliaryOpen((o) => !o)}
                          aria-expanded={auxiliaryOpen}
                          className={`flex w-full items-center justify-between gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                            auxiliaryOpen
                              ? 'border-indigo-400 bg-indigo-50 text-indigo-800'
                              : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                          }`}
                        >
                          <span>Proiezioni a piani concorrenti</span>
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform ${auxiliaryOpen ? 'rotate-180' : ''}`}
                          />
                        </button>

                        {auxiliaryOpen && (
                          <div className="mt-2 space-y-2 rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-2.5 text-[11px]">
                            <label className="flex flex-col gap-1">
                              <span className="text-[10px] font-semibold text-slate-600">Vista madre / Piano di riferimento</span>
                              <select
                                aria-label="Piano di riferimento"
                                value={auxParentView}
                                onChange={(e) => setAuxParentView(e.target.value as ViewKind | 'AUTO')}
                                className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-900"
                              >
                                <option value="AUTO">Automatica (da geometria faccia)</option>
                                {ALL_VIEW_ORDER.map((v) => (
                                  <option key={v} value={v}>
                                    {v}
                                  </option>
                                ))}
                              </select>
                            </label>

                            <div className="space-y-1">
                              <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                                Tipo di vista
                              </span>
                              <div className="grid grid-cols-2 gap-1 rounded-lg bg-white/80 p-0.5 ring-1 ring-slate-200">
                                <button
                                  type="button"
                                  data-testid="aux-mode-partial-btn"
                                  onClick={() => setAuxDisplayMode('PARTIAL')}
                                  className={`rounded-md px-2 py-1 text-[10px] font-semibold transition-colors ${
                                    auxDisplayMode === 'PARTIAL'
                                      ? 'bg-indigo-600 text-white'
                                      : 'text-slate-600 hover:bg-slate-100'
                                  }`}
                                >
                                  Parziale
                                </button>
                                <button
                                  type="button"
                                  data-testid="aux-mode-full-btn"
                                  onClick={() => setAuxDisplayMode('FULL')}
                                  className={`rounded-md px-2 py-1 text-[10px] font-semibold transition-colors ${
                                    auxDisplayMode === 'FULL'
                                      ? 'bg-indigo-600 text-white'
                                      : 'text-slate-600 hover:bg-slate-100'
                                  }`}
                                >
                                  Completa
                                </button>
                              </div>
                            </div>

                            <div className="space-y-1">
                              <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                                Posizionamento
                              </span>
                              <div className="grid grid-cols-2 gap-1 rounded-lg bg-white/80 p-0.5 ring-1 ring-slate-200">
                                <button
                                  type="button"
                                  data-testid="aux-place-aligned-btn"
                                  onClick={() => setAuxPlacementMode('ALIGNED')}
                                  className={`rounded-md px-2 py-1 text-[10px] font-semibold transition-colors ${
                                    auxPlacementMode === 'ALIGNED'
                                      ? 'bg-indigo-600 text-white'
                                      : 'text-slate-600 hover:bg-slate-100'
                                  }`}
                                >
                                  Allineata
                                </button>
                                <button
                                  type="button"
                                  data-testid="aux-place-free-btn"
                                  onClick={() => setAuxPlacementMode('FREE')}
                                  className={`rounded-md px-2 py-1 text-[10px] font-semibold transition-colors ${
                                    auxPlacementMode === 'FREE'
                                      ? 'bg-indigo-600 text-white'
                                      : 'text-slate-600 hover:bg-slate-100'
                                  }`}
                                >
                                  Libera
                                </button>
                              </div>
                            </div>

                            {auxDisplayMode === 'PARTIAL' && (
                              <div className="grid grid-cols-2 gap-1.5">
                                <label className="flex flex-col gap-0.5">
                                  <span className="text-[9.5px] font-semibold text-slate-600">Interruzione</span>
                                  <select
                                    aria-label="Stile linea di interruzione"
                                    value={auxBreakLineStyle}
                                    onChange={(e) => setAuxBreakLineStyle(e.target.value as AuxiliaryBreakLineStyle)}
                                    className="h-7 rounded-md border border-slate-200 bg-white px-1.5 text-[10px] text-slate-900"
                                  >
                                    <option value="FREEHAND">Mano libera</option>
                                    <option value="ZIGZAG">Zigzag</option>
                                  </select>
                                </label>
                                <label className="flex flex-col gap-0.5">
                                  <span className="text-[9.5px] font-semibold text-slate-600">Margine (mm)</span>
                                  <input
                                    type="number"
                                    min={2}
                                    max={40}
                                    step={1}
                                    aria-label="Margine vista parziale"
                                    value={auxMarginMm}
                                    onChange={(e) => setAuxMarginMm(Math.max(2, Math.min(40, Number(e.target.value) || 10)))}
                                    className="h-7 rounded-md border border-slate-200 bg-white px-1.5 text-[10px] font-mono text-slate-900"
                                  />
                                </label>
                              </div>
                            )}

                            <button
                              type="button"
                              data-testid="aux-pick-face-btn"
                              onClick={() => {
                                setFacePickMode(false);
                                setAuxPickMode((p) => !p);
                              }}
                              className={`flex w-full items-center justify-center gap-1.5 rounded-lg border px-2 py-1 font-semibold ${
                                auxPickMode
                                  ? 'border-indigo-500 bg-indigo-100 text-indigo-900'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <Crosshair className="h-3 w-3" />
                              <span>{auxPickMode ? 'Clicca faccia nel 3D...' : 'Scegli faccia'}</span>
                            </button>

                            {auxPickedFace && (
                              <div className="flex items-center justify-between rounded-lg bg-white/90 px-2 py-1 text-[10px] font-medium text-indigo-900 ring-1 ring-indigo-200">
                                <span>
                                  Faccia #{auxPickedFace.faceId} ({auxPickedFace.surfaceType})
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setAuxPickedFace(null)}
                                  className="text-slate-400 hover:text-rose-600"
                                  title="Rimuovi faccia selezionata"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </div>
                            )}

                            <div className="grid grid-cols-2 gap-1.5">
                              <button
                                type="button"
                                data-testid="aux-invert-btn"
                                onClick={() => setAuxInverted((inv) => !inv)}
                                className={`rounded-lg border px-2 py-1 text-[10px] font-semibold ${
                                  auxInverted
                                    ? 'border-indigo-400 bg-indigo-100 text-indigo-900'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                Inverti direzione
                              </button>
                              <button
                                type="button"
                                data-testid="aux-orient-btn"
                                onClick={() => setAuxShowOrientTools((v) => !v)}
                                className={`rounded-lg border px-2 py-1 text-[10px] font-semibold ${
                                  auxShowOrientTools
                                    ? 'border-indigo-400 bg-indigo-100 text-indigo-900'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                Regola orientamento
                              </button>
                            </div>

                            {(auxShowOrientTools || !auxPickedFace) && (
                              <div className="space-y-1.5 rounded-lg bg-white/80 p-2 ring-1 ring-slate-200/80">
                                {!auxPickedFace && (
                                  <div className="space-y-1">
                                    <div className="flex items-center justify-between text-[10px]">
                                      <span className="font-semibold text-slate-600">Angolo di ribaltamento</span>
                                      <span className="font-mono font-bold text-indigo-700">{auxAngleDeg}°</span>
                                    </div>
                                    <input
                                      type="range"
                                      min={-90}
                                      max={90}
                                      step={1}
                                      aria-label="Angolo piano ausiliario"
                                      value={auxAngleDeg}
                                      onChange={(e) => {
                                        const val = Number(e.target.value);
                                        setAuxAngleDeg(val === 0 ? (auxAngleDeg > 0 ? -1 : 1) : val);
                                      }}
                                      className="h-1.5 w-full cursor-pointer accent-indigo-600"
                                    />
                                  </div>
                                )}
                                <AnimatedCheckbox
                                  checked={auxShowHidden}
                                  onChange={setAuxShowHidden}
                                  label={<span className="text-[10px] text-slate-700">Spigoli nascosti nella vista</span>}
                                  className="w-full"
                                />
                              </div>
                            )}

                            <div className="space-y-1.5 rounded-lg bg-white/75 px-2 py-1.5 ring-1 ring-slate-200/80">
                              <AnimatedCheckbox
                                checked={auxShowArrow}
                                onChange={setAuxShowArrow}
                                testId="aux-show-arrow-checkbox"
                                label={<span className="text-[10px] font-medium text-slate-700">Mostra freccia direzione</span>}
                                className="w-full"
                              />
                              <AnimatedCheckbox
                                checked={auxShowRelation}
                                onChange={(checked) => {
                                  setAuxShowRelation(checked);
                                  if (checked) setAuxPreviewVisible(true);
                                }}
                                testId="aux-show-relation-checkbox"
                                label={<span className="text-[10px] font-medium text-slate-700">Mostra relazione geometrica</span>}
                                className="w-full"
                              />
                            </div>

                            <div className="grid grid-cols-2 gap-1.5">
                              <button
                                type="button"
                                data-testid="aux-preview-btn"
                                onClick={() => setAuxPreviewVisible((v) => !v)}
                                className={`rounded-lg border px-2 py-1 font-semibold ${
                                  auxPreviewVisible
                                    ? 'border-indigo-400 bg-indigo-100 text-indigo-900'
                                    : 'border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-50'
                                }`}
                              >
                                Anteprima
                              </button>
                              <button
                                type="button"
                                data-testid="aux-apply-btn"
                                disabled={isBusy}
                                onClick={() => void handleApplyAuxiliaryPlane()}
                                className="rounded-lg bg-indigo-600 px-2 py-1 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                              >
                                Genera vista
                              </button>
                            </div>

                            <button
                              type="button"
                              data-testid="aux-cancel-btn"
                              onClick={handleCancelAuxiliaryPlane}
                              className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-50"
                            >
                              Annulla anteprima
                            </button>

                            {appliedAuxPlanes.length > 0 && (
                              <div className="space-y-1.5 border-t border-indigo-200/70 pt-1.5">
                                <div className="text-[10px] font-semibold text-slate-600">Viste ausiliarie attive</div>
                                {appliedAuxPlanes.map((p) => {
                                  const wv = result?.views?.find((v) => v.name === p.id);
                                  const diag = wv?.auxiliary_metadata?.diagnostics;
                                  const displayLabel =
                                    wv?.auxiliary_metadata?.displayLabel ??
                                    p.display_label ??
                                    `VISTA ${p.id.replace(/^AUX_/, '')}`;
                                  const ov = auxOverrides[p.id] ?? {};
                                  const effPlacement =
                                    ov.placementMode ??
                                    wv?.auxiliary_metadata?.placementMode ??
                                    p.placement_mode ??
                                    'ALIGNED';
                                  const effOff = ov.freeOffsetMm ?? [0, 0];
                                  const effRot = ov.graphicRotationDeg ?? 0;

                                  return (
                                    <div
                                      key={p.id}
                                      className="space-y-1.5 rounded-lg bg-white p-2 text-[10px] ring-1 ring-slate-200"
                                    >
                                      <div className="flex items-center justify-between gap-1">
                                        <span className="font-semibold text-indigo-800">
                                          {displayLabel}{' '}
                                          <span className="font-normal text-slate-500">
                                            ({diag?.parentViewId ?? p.parent_view_id} · {(diag?.displayMode ?? p.display_mode) === 'FULL' ? 'Completa' : 'Parziale'})
                                          </span>
                                        </span>
                                        <button
                                          type="button"
                                          title="Rimuovi vista ausiliaria"
                                          onClick={() => {
                                            const nextList = appliedAuxPlanes.filter((x) => x.id !== p.id);
                                            setAppliedAuxPlanes(nextList);
                                            setSelectedViews((prev) => prev.filter((v) => v !== p.id));
                                            setAuxOverrides((prev) => {
                                              const copy = { ...prev };
                                              delete copy[p.id];
                                              return copy;
                                            });
                                            void runProject(orientation, addedSection, nextList);
                                          }}
                                          className="text-rose-500 hover:text-rose-700"
                                        >
                                          <X className="h-3 w-3" />
                                        </button>
                                      </div>

                                      {diag && (
                                        <div className="space-y-0.5 rounded bg-slate-50 px-1.5 py-1 text-[9.5px] text-slate-600">
                                          <div className="flex items-center justify-between">
                                            <span>
                                              Pieg. {diag.foldAngleDeg.toFixed(1)}° · Scala 1:{Math.round(1 / Math.max(0.01, diag.projectionScale))}
                                            </span>
                                            <span
                                              className={`font-semibold ${
                                                diag.auditStatus === 'PASS'
                                                  ? 'text-emerald-700'
                                                  : diag.auditStatus === 'WARN'
                                                    ? 'text-amber-700'
                                                    : 'text-rose-700'
                                              }`}
                                            >
                                              {diag.auditStatus}
                                            </span>
                                          </div>
                                          <div>
                                            V:{diag.visibleCurves} H:{diag.hiddenCurves} S:{diag.suppressedCurves} U:{diag.uncertainCurves} ·{' '}
                                            {diag.trueSizeValidation.verified ? 'Vera grandezza OK' : 'Verifica vera gr.'}
                                          </div>
                                          {diag.edgeOnError !== undefined && (
                                            <div className="text-slate-500">
                                              Vista madre: {diag.parentViewId} · err. taglio: {diag.edgeOnError.toFixed(3)}
                                            </div>
                                          )}
                                          {diag.protectedFeatures && diag.protectedFeatures.length > 0 && (
                                            <div className="text-slate-500">
                                              Feature protette: {diag.protectedFeatures.filter((f) => f.status !== 'CUT_WARNING').length}/{diag.protectedFeatures.length}
                                            </div>
                                          )}
                                          {diag.sourceFaceId && (
                                            <div className="text-slate-500">Faccia: #{diag.sourceFaceId}</div>
                                          )}
                                        </div>
                                      )}

                                      <div className="grid grid-cols-2 gap-1">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setAuxOverrides((prev) => ({
                                              ...prev,
                                              [p.id]: { ...prev[p.id], placementMode: 'ALIGNED' },
                                            }))
                                          }
                                          className={`rounded border px-1.5 py-0.5 text-[9.5px] font-semibold ${
                                            effPlacement === 'ALIGNED'
                                              ? 'border-indigo-400 bg-indigo-50 text-indigo-800'
                                              : 'border-slate-200 bg-white text-slate-600'
                                          }`}
                                        >
                                          Allineata
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setAuxOverrides((prev) => ({
                                              ...prev,
                                              [p.id]: {
                                                ...prev[p.id],
                                                placementMode: 'FREE',
                                                freeOffsetMm: prev[p.id]?.freeOffsetMm ?? [0, 75],
                                              },
                                            }))
                                          }
                                          className={`rounded border px-1.5 py-0.5 text-[9.5px] font-semibold ${
                                            effPlacement === 'FREE'
                                              ? 'border-indigo-400 bg-indigo-50 text-indigo-800'
                                              : 'border-slate-200 bg-white text-slate-600'
                                          }`}
                                        >
                                          Libera
                                        </button>
                                      </div>

                                      {effPlacement === 'FREE' && (
                                        <div className="grid grid-cols-3 gap-1 pt-0.5">
                                          <label className="flex flex-col text-[9px] text-slate-500">
                                            ΔX mm
                                            <input
                                              type="number"
                                              step={5}
                                              value={effOff[0]}
                                              onChange={(e) =>
                                                setAuxOverrides((prev) => ({
                                                  ...prev,
                                                  [p.id]: {
                                                    ...prev[p.id],
                                                    placementMode: 'FREE',
                                                    freeOffsetMm: [Number(e.target.value) || 0, effOff[1]],
                                                  },
                                                }))
                                              }
                                              className="h-6 rounded border border-slate-200 px-1 font-mono text-[9.5px] text-slate-900"
                                            />
                                          </label>
                                          <label className="flex flex-col text-[9px] text-slate-500">
                                            ΔY mm
                                            <input
                                              type="number"
                                              step={5}
                                              value={effOff[1]}
                                              onChange={(e) =>
                                                setAuxOverrides((prev) => ({
                                                  ...prev,
                                                  [p.id]: {
                                                    ...prev[p.id],
                                                    placementMode: 'FREE',
                                                    freeOffsetMm: [effOff[0], Number(e.target.value) || 0],
                                                  },
                                                }))
                                              }
                                              className="h-6 rounded border border-slate-200 px-1 font-mono text-[9.5px] text-slate-900"
                                            />
                                          </label>
                                          <label className="flex flex-col text-[9px] text-slate-500">
                                            Rot°
                                            <input
                                              type="number"
                                              step={5}
                                              min={-180}
                                              max={180}
                                              value={effRot}
                                              onChange={(e) =>
                                                setAuxOverrides((prev) => ({
                                                  ...prev,
                                                  [p.id]: {
                                                    ...prev[p.id],
                                                    placementMode: 'FREE',
                                                    graphicRotationDeg: Number(e.target.value) || 0,
                                                  },
                                                }))
                                              }
                                              className="h-6 rounded border border-slate-200 px-1 font-mono text-[9.5px] text-slate-900"
                                            />
                                          </label>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Interactive Vista 2D Snap Picker Overlay */}
                {sectionExplorerOpen && sectionEnvironment === '2d' && (
                  result && (result.views ?? []).length > 0 ? (
                    <Section2DPickerOverlay
                      open={sectionExplorerOpen && sectionEnvironment === '2d'}
                      tab={sectionTab}
                      parentViewId={pickerParentViewId}
                      parentViews={(result.views ?? []).filter((v) => !v.section)}
                      onChangeParentViewId={setPickerParentViewId}
                      snapEnabled={snapEnabled}
                      snapFilters={snapFilters}
                      singlePts={single2DPts}
                      onChangeSinglePts={setSingle2DPts}
                      singleFlipped={single2DFlipped}
                      onToggleSingleFlipped={() => setSingle2DFlipped((f) => !f)}
                      singleOffsetMm={sectionOffsetMm}
                      concurrentPts={concurrent2DPts}
                      onChangeConcurrentPts={setConcurrent2DPts}
                      removedSector={removedSector}
                      fixedId={concurrentSection?.fixedId ?? (fixedPlane === 'SECOND' ? 'SECOND' : 'FIRST')}
                      unfoldingAngleDeg={concurrentSection?.unfoldingAngleDeg ?? null}
                      onConvertOppositeToSingle={(a, b) => {
                        setSingle2DPts({ a, b });
                        setSectionTab('single');
                      }}
                      onClose={() => setSectionEnvironment('3d')}
                    />
                  ) : (
                    <div
                      data-testid="section-2d-picker-loading"
                      className="pointer-events-auto absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-[#f8fafc]/95 px-6 text-center backdrop-blur-xs lg:pr-[348px]"
                    >
                      <div className="max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-lg">
                        <p className="text-sm font-bold text-slate-900">Costruzione su Vista 2D</p>
                        <p className="mt-1.5 text-xs text-slate-600">
                          {isBusy
                            ? 'Generazione delle viste ortogonali di riferimento in corso…'
                            : 'Per agganciare punti e tracciare la sezione sulla vista madre è necessario prima generare le proiezioni ortogonali.'}
                        </p>
                        <div className="mt-4 flex items-center justify-center gap-2">
                          {!isBusy && (
                            <button
                              type="button"
                              onClick={handleConfirmProject}
                              disabled={!cadPayload}
                              className="rounded-xl bg-[#0284c7] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0369a1] disabled:opacity-50"
                            >
                              Genera viste 2D
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSectionEnvironment('3d')}
                            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Torna al 3D
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                )}

                {/* Bottom-Center 8-Phase Concurrent Unfolding Animation Bar */}
                {unfoldingAnim.active && concurrentSection && (
                  <ConcurrentUnfoldingAnimation
                    anim={unfoldingAnim}
                    targetUnfoldDeg={concurrentSection.unfoldingAngleDeg}
                    fixedLabel={`Fisso ${concurrentSection.fixedId === 'SECOND' ? '2 (arancio)' : '1 (azzurro)'}`}
                    onTogglePlay={() =>
                      setUnfoldingAnim((u) => {
                        if (u.progress >= 1) {
                          return { ...u, playing: true, progress: 0, phase: 1, currentUnfoldDeg: 0 };
                        }
                        return { ...u, playing: !u.playing };
                      })
                    }
                    onReset={() =>
                      setUnfoldingAnim((u) => ({
                        ...u,
                        playing: false,
                        progress: 0,
                        phase: 1,
                        currentUnfoldDeg: 0,
                      }))
                    }
                    onStepPhase={(delta) =>
                      setUnfoldingAnim((u) => {
                        const nextPhase = Math.max(1, Math.min(8, u.phase + delta)) as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
                        const prog = (nextPhase - 1) / 7;
                        const rotT = Math.max(0, Math.min(1, (prog - 0.5) / 0.375));
                        const eased = rotT * rotT * (3 - 2 * rotT);
                        return {
                          ...u,
                          playing: false,
                          phase: nextPhase,
                          progress: prog,
                          currentUnfoldDeg: nextPhase >= 7 ? concurrentSection.unfoldingAngleDeg : concurrentSection.unfoldingAngleDeg * eased,
                        };
                      })
                    }
                    onScrub={(progress) =>
                      setUnfoldingAnim((u) => {
                        const p = Math.max(0, Math.min(1, progress));
                        const phase = Math.min(8, Math.max(1, Math.floor(p * 8) + 1)) as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
                        const rotT = Math.max(0, Math.min(1, (p - 0.5) / 0.375));
                        const eased = rotT * rotT * (3 - 2 * rotT);
                        return {
                          ...u,
                          playing: false,
                          progress: p,
                          phase,
                          currentUnfoldDeg: phase >= 7 || p >= 0.875 ? concurrentSection.unfoldingAngleDeg : concurrentSection.unfoldingAngleDeg * eased,
                        };
                      })
                    }
                    onChangeSpeed={(speed) => setUnfoldingAnim((u) => ({ ...u, speed }))}
                    onClose={() =>
                      setUnfoldingAnim((u) => ({
                        ...u,
                        active: false,
                        playing: false,
                        progress: 0,
                        phase: 1,
                        currentUnfoldDeg: 0,
                      }))
                    }
                  />
                )}

                {/* Bottom-Right Redesigned 2-Tab Sezione CAD Dock */}
                <SectionControlPanel
                  open={sectionExplorerOpen}
                  onToggleOpen={() =>
                    setSectionExplorerOpen((o) => {
                      const next = !o;
                      if (next) {
                        setShowSectionPlane(true);
                        setFacePickMode(false);
                        setAuxPickMode(false);
                      }
                      return next;
                    })
                  }
                  disabled={!cadPayload || isBusy}
                  bounds={result?.bounds}
                  tab={sectionTab}
                  onChangeTab={(nextTab) => {
                    setSectionTab(nextTab);
                    setPickSlot(1);
                    setUnfoldingAnim((u) => ({ ...u, active: false, playing: false }));
                    if (nextTab === 'concurrent') {
                      setShowSectionMesh(false);
                    }
                  }}
                  environment={sectionEnvironment}
                  onChangeEnvironment={(nextEnv) => {
                    setSectionEnvironment(nextEnv);
                    if (nextEnv === '2d' && cadPayload && (!result || (result.views ?? []).length === 0) && !isBusy) {
                      void handleConfirmProject();
                    }
                  }}
                  snapEnabled={snapEnabled}
                  onChangeSnapEnabled={setSnapEnabled}
                  snapFilters={snapFilters}
                  onChangeSnapFilters={setSnapFilters}
                  onResetSnapFilters={() => setSnapFilters({ ...DEFAULT_SNAP_FILTERS })}
                  referenceAxes={referenceAxes}
                  firstAxisId={firstAxisId}
                  secondAxisId={secondAxisId}
                  thirdAxisId={thirdAxisId}
                  onSelectAxisFromList={handleSelectAxisFromList}
                  onHoverAxisFromList={setHoveredAxisId}
                  activePickSlot={pickSlot}
                  onChangePickSlot={setPickSlot}
                  axisRelationship={axisRelationship}
                  angleDeg={sectionAngleDeg}
                  onChangeAngleDeg={setSectionAngleDeg}
                  snap15Deg={snap15Deg}
                  onChangeSnap15Deg={setSnap15Deg}
                  offsetMm={sectionOffsetMm}
                  onChangeOffsetMm={setSectionOffsetMm}
                  manualViewKind={sectionViewKind}
                  onChangeManualViewKind={setSectionViewKind}
                  useManualOrientation={useManualOrientation}
                  onChangeUseManualOrientation={setUseManualOrientation}
                  concurrentSection={concurrentSection}
                  concurrentError={concurrentError}
                  fixedPlane={fixedPlane}
                  onChangeFixedPlane={setFixedPlane}
                  removedSector={removedSector}
                  onChangeRemovedSector={setRemovedSector}
                  onConvertOppositeToSingle={() => {
                    if (concurrent2DPts.p1 && concurrent2DPts.p2) {
                      setSingle2DPts({ a: concurrent2DPts.p1, b: concurrent2DPts.p2 });
                    }
                    setSectionTab('single');
                  }}
                  onOpenUnfoldingAnim={() =>
                    setUnfoldingAnim({
                      active: true,
                      playing: true,
                      phase: 1,
                      progress: 0,
                      speed: 1,
                      currentUnfoldDeg: 0,
                    })
                  }
                  retainedSide={retainedSide}
                  onInvertObservation={() =>
                    setRetainedSide((s) => (s === 'POSITIVE' ? 'NEGATIVE' : 'POSITIVE'))
                  }
                  onAlignCameraToPlane={() => triggerCameraPreset('front')}
                  showPrimaryAxes={showPrimaryAxes}
                  onChangeShowPrimaryAxes={setShowPrimaryAxes}
                  showFunctionalAxes={showFunctionalAxes}
                  onChangeShowFunctionalAxes={setShowFunctionalAxes}
                  showAuxiliaryAxes={showAuxiliaryAxes}
                  onChangeShowAuxiliaryAxes={setShowAuxiliaryAxes}
                  showInteractivePlane={showSectionPlane}
                  onChangeShowInteractivePlane={setShowSectionPlane}
                  showIntersectionTrace={showIntersectionTrace}
                  onChangeShowIntersectionTrace={setShowIntersectionTrace}
                  showObservationArrow={showObservationArrow}
                  onChangeShowObservationArrow={setShowObservationArrow}
                  enableLiveClipping={enableLiveClipping}
                  onChangeEnableLiveClipping={setEnableLiveClipping}
                  showRemovedPart={showRemovedPart}
                  onChangeShowRemovedPart={setShowRemovedPart}
                  cutSurfaceStyle={cutSurfaceStyle}
                  onChangeCutSurfaceStyle={setCutSurfaceStyle}
                  sectionLabel={sectionLabel}
                  onChangeSectionLabel={setSectionLabel}
                  viewRotation2DDeg={viewRotation2DDeg}
                  onChangeViewRotation2DDeg={setViewRotation2DDeg}
                  hatchAngleDeg={hatchAngleDeg}
                  onChangeHatchAngleDeg={setHatchAngleDeg}
                  hatchSpacingMm={hatchSpacingMm}
                  onChangeHatchSpacingMm={setHatchSpacingMm}
                  showHiddenEdges2D={showHiddenEdges2D}
                  onChangeShowHiddenEdges2D={setShowHiddenEdges2D}
                  parametricSection={parametricSection}
                  sectionMesh={sectionMesh ?? null}
                  showSectionMesh={showSectionMesh}
                  onToggleShowSectionMesh={() => setShowSectionMesh((s) => !s)}
                  sectionPreview={sectionPreview}
                  onPreviewSection={handleGenerateSection3D}
                  onConfirmSection={handleAddSection2D}
                  onResetReferences={handleResetSectionReferences}
                  onCancelSection={handleCancelSection}
                  existingSections={addedSections.map((s) => ({
                    label: s.label,
                    kind: s.kindLabel ?? (s.concurrent ? 'Piani concorrenti' : s.parametric ? 'Piano per assi' : 'Manuale'),
                  }))}
                  onDeleteSection={handleDeleteSection}
                />
              </>
            )}

            {/* PROJECTION CUBE MODE OVERLAYS */}
            {mode === 'box' && (
              <>
                {/* Bottom-Left Compact Axis Legend Pill (matches screenshot) */}
                <div className="pointer-events-none absolute bottom-4 left-4 z-20 flex items-center">
                  <div className="cad-floating-pill pointer-events-auto flex items-center gap-3 rounded-xl border border-slate-200/70 px-3.5 py-2 text-[11px] font-semibold text-slate-500">
                    <span className="tracking-wider uppercase">Assi</span>
                    <span className="flex items-center gap-1.5 text-slate-800">
                      <span className="inline-block h-[2px] w-2.5 rounded-full bg-red-600" /> X
                    </span>
                    <span className="flex items-center gap-1.5 text-slate-800">
                      <span className="inline-block h-[2px] w-2.5 rounded-full bg-green-600" /> Y
                    </span>
                    <span className="flex items-center gap-1.5 text-slate-800">
                      <span className="inline-block h-[2px] w-2.5 rounded-full bg-blue-600" /> Z
                    </span>
                  </div>
                </div>

                {/* Collapsible Projection Cube Inspector Card (matches screenshot) */}
                {boxInspectorOpen && (
                  <div className="cad-floating-card pointer-events-auto absolute top-16 right-[140px] z-20 w-[280px] rounded-2xl border border-slate-200/70 p-4">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <div className="flex items-center gap-2">
                        <Layers className="h-4 w-4 text-[#0284c7]" />
                        <h2 className="text-[13px] font-bold text-slate-900">Cubo di Proiezione</h2>
                      </div>
                      <span className="text-[10px] font-bold tracking-wider text-[#0284c7] uppercase">
                        Primo Diedro
                      </span>
                    </div>

                    {!projectionReady && (
                      <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-800">
                        Genera le proiezioni esatte per proiettare le viste sulle 6 facce.
                        <button
                          type="button"
                          disabled={!cadPayload || isBusy}
                          onClick={handleConfirmProject}
                          className="mt-2 w-full rounded-lg bg-amber-600 py-1.5 font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                        >
                          Genera proiezioni esatte
                        </button>
                      </div>
                    )}

                    <div className="mt-3 space-y-3.5 rounded-xl border border-slate-200/75 bg-[#f8fafc]/80 p-3">
                      {/* Apertura scatola */}
                      <div>
                        <div className="mb-1.5 flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-700">Apertura scatola</span>
                          <span className="font-mono font-semibold text-[#0284c7] tabular-nums">
                            {Math.round(boxProgress * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.01}
                          aria-label="Apertura scatola"
                          value={boxProgress}
                          onChange={(e) => {
                            setBoxPlaying(false);
                            setBoxProgress(Number(e.target.value));
                          }}
                          className="w-full cursor-pointer accent-[#0284c7]"
                        />
                        <div className="mt-2 grid grid-cols-3 gap-1.5">
                          {[
                            [0, 'Chiuso'],
                            [0.5, '50%'],
                            [1, 'Aperto'],
                          ].map(([val, lbl]) => {
                            const active = Math.abs(boxProgress - (val as number)) < 0.02;
                            return (
                              <button
                                key={lbl as string}
                                type="button"
                                onClick={() => {
                                  setBoxPlaying(false);
                                  setBoxProgress(val as number);
                                }}
                                className={`whitespace-nowrap rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                                  active
                                    ? 'border-[#0284c7] bg-[#0284c7] text-white shadow-[0_1px_4px_rgba(2,132,199,0.24)]'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                {lbl as string}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Opacità facce */}
                      <div>
                        <div className="mb-1.5 flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-700">Opacità facce</span>
                          <span className="font-mono font-semibold text-slate-800 tabular-nums">
                            {Math.round(boxFaceOpacity * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.05}
                          max={0.85}
                          step={0.01}
                          aria-label="Opacità facce"
                          value={boxFaceOpacity}
                          onChange={(e) => setBoxFaceOpacity(Number(e.target.value))}
                          className="w-full cursor-pointer accent-slate-600"
                        />
                      </div>

                      {/* Raggi di proiezione */}
                      <AnimatedCheckbox
                        checked={showProjectionRays}
                        onChange={setShowProjectionRays}
                        testId="box-projection-rays-checkbox"
                        label={<span className="text-xs font-medium text-slate-700">Raggi di proiezione</span>}
                        className="w-full"
                      />

                      {/* Animation + REAR Hinge Controls */}
                      <div className="flex items-center justify-between gap-2 border-t border-slate-200/80 pt-3">
                        <button
                          type="button"
                          onClick={() => {
                            if (boxProgress >= 0.99) setBoxProgress(0);
                            setBoxPlaying((p) => !p);
                          }}
                          className="flex items-center gap-1.5 rounded-xl bg-[#0b1320] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800"
                        >
                          {boxPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                          <span>{boxPlaying ? 'Pausa' : 'Anima'}</span>
                        </button>

                        <div className="flex items-center gap-1 text-[10px] font-semibold text-slate-500">
                          <span>REAR:</span>
                          {(['LEFT', 'RIGHT'] as const).map((rp) => (
                            <button
                              key={rp}
                              type="button"
                              onClick={() => handleRearParentChange(rp)}
                              className={`rounded-lg border px-2 py-1 transition-colors ${
                                rearParent === rp
                                  ? 'border-sky-400 bg-sky-50 text-[#0284c7]'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              {rp}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Visibilità delle linee (mirroring Tavola accordion) */}
                    <section className="mt-2.5 overflow-hidden rounded-xl border border-slate-200 bg-white">
                      <button
                        type="button"
                        aria-expanded={boxLineVisOpen}
                        aria-controls="box-line-vis-body"
                        data-testid="box-accordion-lines-btn"
                        onClick={() => setBoxLineVisOpen((o) => !o)}
                        className="flex w-full items-center justify-between px-3 py-2.5 text-left text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50"
                      >
                        <span className="flex items-center gap-2">
                          <ChevronDown
                            className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                              boxLineVisOpen ? 'rotate-0' : '-rotate-90'
                            }`}
                          />
                          <span>Visibilità delle linee</span>
                        </span>
                      </button>

                      {boxLineVisOpen && (
                        <div
                          id="box-line-vis-body"
                          className="space-y-2 border-t border-slate-100 px-3 py-2.5 text-xs"
                        >
                          <AnimatedCheckbox
                            checked={allHiddenOn}
                            indeterminate={hiddenMixed}
                            onChange={toggleGlobalHidden}
                            testId="box-hidden-checkbox"
                            label={
                              <span className="flex items-center justify-between gap-2 text-slate-700">
                                <span>Spigoli nascosti</span>
                                <svg width="26" height="6" viewBox="0 0 26 6" aria-hidden="true">
                                  <line x1="0" y1="3" x2="26" y2="3" stroke="#475569" strokeWidth="1.5" strokeDasharray="4 3" />
                                </svg>
                              </span>
                            }
                            className="w-full py-0.5"
                          />
                          <AnimatedCheckbox
                            checked={showCenters}
                            onChange={setShowCenters}
                            testId="box-centers-checkbox"
                            label={
                              <span className="flex items-center justify-between gap-2 text-slate-700">
                                <span>Assi di simmetria</span>
                                <svg width="26" height="6" viewBox="0 0 26 6" aria-hidden="true">
                                  <line x1="0" y1="3" x2="26" y2="3" stroke="#0284c7" strokeWidth="1.2" strokeDasharray="7 2 2 2" />
                                </svg>
                              </span>
                            }
                            className="w-full py-0.5"
                          />
                          <AnimatedCheckbox
                            checked={tangentMode !== 'REMOVED'}
                            onChange={(checked) => setTangentMode(checked ? 'VISIBLE' : 'REMOVED')}
                            testId="box-tangents-checkbox"
                            label={
                              <span className="flex items-center justify-between gap-2 text-slate-700">
                                <span>Linee di tangenza</span>
                                <svg width="26" height="6" viewBox="0 0 26 6" aria-hidden="true">
                                  <line x1="0" y1="3" x2="26" y2="3" stroke="#637C93" strokeWidth="1" />
                                </svg>
                              </span>
                            }
                            className="w-full py-0.5"
                          />
                        </div>
                      )}
                    </section>
                  </div>
                )}
              </>
            )}
          </div>
        ) : (
          /* DRAWING SHEET WORKSPACE — Consegna 02 §3: zero top bar, single right panel with EXACTLY 4 accordion sections */
          <div className="engineering-grid relative flex min-h-0 flex-1 overflow-hidden">
            {/* Sheet Preview Area */}
            <div className="relative min-h-0 min-w-0 flex-1 overflow-auto">
              {!projectionReady ? (
                <div className="flex h-full items-start justify-center p-10">
                  <div className="mt-6 flex flex-col items-center gap-3 rounded-xl border border-slate-200 bg-white px-8 py-6 text-center shadow-sm">
                    <p className="text-sm text-slate-600">
                      Scegli il riferimento nella vista 3D e conferma FRONT per generare le proiezioni esatte.
                    </p>
                    <button
                      type="button"
                      disabled={!cadPayload || isBusy}
                      onClick={handleConfirmProject}
                      className="rounded-lg bg-[#0f172a] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      Conferma FRONT e genera proiezioni
                    </button>
                  </div>
                </div>
              ) : (
                <SheetPreview svg={liveSheetSvg} zoom={sheetZoom} />
              )}
            </div>

            {/* Single Right Panel: Tavola di disegno */}
            <div className="pointer-events-none z-20 flex shrink-0 items-start gap-2 p-3 pl-0">
              {sheetInspectorOpen && (
                <aside
                  aria-label="Tavola di disegno"
                  data-testid="sheet-right-panel"
                  className="pointer-events-auto max-h-full w-80 overflow-y-auto rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-md"
                >
                  {/* Panel Title */}
                  <div className="flex items-center gap-2">
                    <SlidersHorizontal className="h-4 w-4 text-[#0284c7]" />
                    <h2 className="text-[13px] font-bold text-slate-900">Tavola di disegno</h2>
                  </div>

                  {/* Compact zoom controls directly below title */}
                  <div
                    data-testid="sheet-zoom-controls"
                    className="mt-2.5 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs"
                  >
                    <span className="text-[11px] font-medium text-slate-500">Zoom tavola</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label="Riduci zoom tavola"
                        onClick={() =>
                          setSheetZoom((z) => Math.max(0.5, Number((z - (z > 1.75 ? 0.5 : 0.15)).toFixed(2))))
                        }
                        className="rounded-lg p-1 text-slate-600 transition-colors hover:bg-white hover:text-slate-900"
                      >
                        <ZoomOut className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-11 text-center font-mono text-[11px] font-semibold text-slate-800 tabular-nums">
                        {Math.round(sheetZoom * 100)}%
                      </span>
                      <button
                        type="button"
                        aria-label="Aumenta zoom tavola"
                        onClick={() =>
                          setSheetZoom((z) => Math.min(6, Number((z + (z >= 1.75 ? 0.5 : 0.15)).toFixed(2))))
                        }
                        className="rounded-lg p-1 text-slate-600 transition-colors hover:bg-white hover:text-slate-900"
                      >
                        <ZoomIn className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Ripristina zoom 100%"
                        onClick={() => setSheetZoom(1)}
                        className="ml-0.5 rounded-lg px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 transition-colors hover:bg-white hover:text-slate-900"
                        title="Ripristina 100%"
                      >
                        <Maximize2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {/* EXACTLY 4 Expandable Accordion Sections */}
                  <div className="mt-3 space-y-2" data-testid="sheet-accordions">
                    {/* 3.1 Facce rappresentate (initial: OPEN) */}
                    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                      <button
                        type="button"
                        aria-expanded={secViewsOpen}
                        aria-controls="sec-views-body"
                        data-testid="accordion-views-btn"
                        onClick={() => setSecViewsOpen((o) => !o)}
                        className="flex w-full items-center justify-between px-3 py-2.5 text-left text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50"
                      >
                        <span className="flex items-center gap-2">
                          <ChevronDown
                            className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                              secViewsOpen ? 'rotate-0' : '-rotate-90'
                            }`}
                          />
                          <span>Facce rappresentate</span>
                        </span>
                        <span
                          data-testid="accordion-views-count"
                          className="rounded-md bg-sky-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#0284c7] tabular-nums"
                        >
                          {selectedViews.length}/{availableViewNames.length}
                        </span>
                      </button>

                      {secViewsOpen && (
                        <div id="sec-views-body" className="space-y-1.5 border-t border-slate-100 px-3 py-2.5 text-xs">
                          <div className="mb-1 text-[10px] font-semibold tracking-wider text-sky-600 uppercase">
                            Metodo del primo diedro
                          </div>
                          {availableViewNames.map((v) => (
                            <AnimatedCheckbox
                              key={v}
                              checked={selectedViews.includes(v)}
                              onChange={() => toggleViewSelection(v)}
                              testId={`view-checkbox-${v}`}
                              label={
                                <span className="text-slate-700">
                                  {v === 'A-A' ? 'Sezione A-A' : auxDisplayLabelById[v] ?? VIEW_LABELS[v] ?? v}
                                </span>
                              }
                              className="w-full py-0.5"
                            />
                          ))}
                          {addedSection && (
                            <div className="mt-2 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-2">
                              <AnimatedCheckbox
                                checked={replaceSourceWithSection}
                                onChange={setReplaceSourceWithSection}
                                label={
                                  <span className="text-[11px] font-medium text-sky-900">
                                    Sostituisci {addedSection.view} con {addedSection.label}
                                  </span>
                                }
                                className="w-full"
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </section>

                    {/* 3.2 Parametri foglio da disegno (includes inline Cartiglio, initial: CLOSED) */}
                    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                      <button
                        type="button"
                        aria-expanded={secSheetParamsOpen}
                        aria-controls="sec-sheet-params-body"
                        data-testid="accordion-params-btn"
                        onClick={() => setSecSheetParamsOpen((o) => !o)}
                        className="flex w-full items-center justify-between px-3 py-2.5 text-left text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50"
                      >
                        <span className="flex items-center gap-2">
                          <ChevronDown
                            className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                              secSheetParamsOpen ? 'rotate-0' : '-rotate-90'
                            }`}
                          />
                          <span>Parametri foglio da disegno</span>
                        </span>
                        <span className="font-mono text-[10px] font-semibold text-slate-500">
                          {sheetFormat}
                        </span>
                      </button>

                      {secSheetParamsOpen && (
                        <div id="sec-sheet-params-body" className="space-y-3 border-t border-slate-100 px-3 py-2.5 text-xs">
                          <div className="grid grid-cols-2 gap-2">
                            <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                              <span>Formato</span>
                              <select
                                aria-label="Formato foglio"
                                value={sheetFormat}
                                onChange={(e) => setSheetFormat(e.target.value as 'A3' | 'A4')}
                                className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-800"
                              >
                                <option value="A3">A3</option>
                                <option value="A4">A4</option>
                              </select>
                            </label>
                            <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                              <span>Scala</span>
                              <select
                                aria-label="Scala tavola"
                                value={String(sheetScale)}
                                onChange={(e) =>
                                  setSheetScale(e.target.value === 'fit' ? 'fit' : Number(e.target.value))
                                }
                                className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-800"
                              >
                                <option value="fit">Adatta al foglio</option>
                                <option value="5">5:1</option>
                                <option value="2">2:1</option>
                                <option value="1">1:1</option>
                                <option value="0.5">1:2</option>
                                <option value="0.25">1:4</option>
                                <option value="0.2">1:5</option>
                                <option value="0.1">1:10</option>
                                <option value="0.05">1:20</option>
                              </select>
                            </label>
                          </div>

                          <div className="flex items-center justify-between text-[11px] text-slate-500">
                            <span>
                              Scala effettiva:{' '}
                              <strong className="font-mono text-slate-900 tabular-nums">
                                {formatScaleRatio(liveSheetScale)}
                              </strong>
                            </span>
                            <span className="text-[10px] text-slate-400">Layout adattivo</span>
                          </div>

                          {/* Inline Cartiglio subtitle & fields (NOT a 5th accordion) */}
                          <div className="space-y-2 border-t border-slate-100 pt-2.5">
                            <div className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                              Cartiglio
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-500">Titolo</label>
                              <input
                                type="text"
                                maxLength={80}
                                value={metadata.title}
                                onChange={(e) => setMetadata((m) => ({ ...m, title: e.target.value }))}
                                className="mt-0.5 h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-500">Numero disegno</label>
                              <input
                                type="text"
                                maxLength={45}
                                value={metadata.drawingNumber}
                                onChange={(e) => setMetadata((m) => ({ ...m, drawingNumber: e.target.value }))}
                                className="mt-0.5 h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-500">Studente</label>
                              <input
                                type="text"
                                maxLength={60}
                                value={metadata.studentName}
                                onChange={(e) => setMetadata((m) => ({ ...m, studentName: e.target.value }))}
                                className="mt-0.5 h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-500">Istituto</label>
                              <input
                                type="text"
                                maxLength={80}
                                value={metadata.institution}
                                onChange={(e) => setMetadata((m) => ({ ...m, institution: e.target.value }))}
                                className="mt-0.5 h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs"
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[11px] font-medium text-slate-500">Data</label>
                                <input
                                  type="date"
                                  value={metadata.date}
                                  onChange={(e) => setMetadata((m) => ({ ...m, date: e.target.value }))}
                                  className="mt-0.5 h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-[11px]"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-medium text-slate-500">Stato</label>
                                <input
                                  type="text"
                                  maxLength={20}
                                  value={metadata.status}
                                  onChange={(e) => setMetadata((m) => ({ ...m, status: e.target.value }))}
                                  className="mt-0.5 h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs"
                                />
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </section>

                    {/* 3.3 Linee nascoste per vista (linked to 3.4 tri-state, initial: CLOSED) */}
                    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                      <button
                        type="button"
                        aria-expanded={secHiddenPerViewOpen}
                        aria-controls="sec-hidden-per-view-body"
                        data-testid="accordion-hidden-btn"
                        onClick={() => setSecHiddenPerViewOpen((o) => !o)}
                        className="flex w-full items-center justify-between px-3 py-2.5 text-left text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50"
                      >
                        <span className="flex items-center gap-2">
                          <ChevronDown
                            className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                              secHiddenPerViewOpen ? 'rotate-0' : '-rotate-90'
                            }`}
                          />
                          <span>Linee nascoste per vista</span>
                        </span>
                      </button>

                      {secHiddenPerViewOpen && (
                        <div
                          id="sec-hidden-per-view-body"
                          className="space-y-1.5 border-t border-slate-100 px-3 py-2.5 text-xs"
                        >
                          {availableViewNames.map((v) => {
                            const hiddenOn = hiddenByView[v] ?? showHidden;
                            const inSheet = selectedViews.includes(v);
                            const labelText =
                              v === 'A-A' ? 'Sezione A-A' : auxDisplayLabelById[v] ?? VIEW_LABELS[v] ?? v;
                            return (
                              <AnimatedCheckbox
                                key={v}
                                checked={hiddenOn}
                                testId={`hidden-view-checkbox-${v}`}
                                onChange={(checked) =>
                                  setHiddenByView((prev) => ({ ...prev, [v]: checked }))
                                }
                                label={
                                  <span className="flex items-center justify-between gap-1">
                                    <span className={inSheet ? 'text-slate-700' : 'text-slate-400'}>
                                      {labelText}
                                    </span>
                                    {!inSheet && (
                                      <span className="text-[10px] text-slate-400">(esclusa)</span>
                                    )}
                                  </span>
                                }
                                className="w-full py-0.5"
                              />
                            );
                          })}
                        </div>
                      )}
                    </section>

                    {/* 3.4 Visibilità delle linee (initial: CLOSED) */}
                    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                      <button
                        type="button"
                        aria-expanded={secLineVisOpen}
                        aria-controls="sec-line-vis-body"
                        data-testid="accordion-lines-btn"
                        onClick={() => setSecLineVisOpen((o) => !o)}
                        className="flex w-full items-center justify-between px-3 py-2.5 text-left text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50"
                      >
                        <span className="flex items-center gap-2">
                          <ChevronDown
                            className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                              secLineVisOpen ? 'rotate-0' : '-rotate-90'
                            }`}
                          />
                          <span>Visibilità delle linee</span>
                        </span>
                      </button>

                      {secLineVisOpen && (
                        <div
                          id="sec-line-vis-body"
                          className="space-y-2 border-t border-slate-100 px-3 py-2.5 text-xs"
                        >
                          <AnimatedCheckbox
                            checked={allHiddenOn}
                            indeterminate={hiddenMixed}
                            onChange={toggleGlobalHidden}
                            testId="global-hidden-checkbox"
                            label={
                              <span className="flex items-center justify-between gap-2 text-slate-700">
                                <span>Spigoli nascosti</span>
                                <svg width="26" height="6" viewBox="0 0 26 6" aria-hidden="true">
                                  <line x1="0" y1="3" x2="26" y2="3" stroke="#475569" strokeWidth="1.5" strokeDasharray="4 3" />
                                </svg>
                              </span>
                            }
                            className="w-full py-0.5"
                          />
                          <AnimatedCheckbox
                            checked={showCenters}
                            onChange={setShowCenters}
                            testId="global-centers-checkbox"
                            label={
                              <span className="flex items-center justify-between gap-2 text-slate-700">
                                <span>Assi di simmetria</span>
                                <svg width="26" height="6" viewBox="0 0 26 6" aria-hidden="true">
                                  <line x1="0" y1="3" x2="26" y2="3" stroke="#0284c7" strokeWidth="1.2" strokeDasharray="7 2 2 2" />
                                </svg>
                              </span>
                            }
                            className="w-full py-0.5"
                          />
                          <AnimatedCheckbox
                            checked={tangentMode !== 'REMOVED'}
                            onChange={(checked) => setTangentMode(checked ? 'VISIBLE' : 'REMOVED')}
                            testId="global-tangents-checkbox"
                            label={
                              <span className="flex items-center justify-between gap-2 text-slate-700">
                                <span>Linee di tangenza</span>
                                <svg width="26" height="6" viewBox="0 0 26 6" aria-hidden="true">
                                  <line x1="0" y1="3" x2="26" y2="3" stroke="#637C93" strokeWidth="1" />
                                </svg>
                              </span>
                            }
                            className="w-full py-0.5"
                          />
                          {addedSection && (
                            <AnimatedCheckbox
                              checked={showHatch}
                              onChange={setShowHatch}
                              testId="global-hatch-checkbox"
                              label={
                                <span className="flex items-center justify-between gap-2 text-slate-700">
                                  <span>Tratteggio di sezione a 45°</span>
                                  <svg width="26" height="10" viewBox="0 0 26 10" aria-hidden="true">
                                    <path d="M2 10 L10 0 M8 10 L16 0 M14 10 L22 0" stroke="#0f172a" strokeWidth="1.1" />
                                  </svg>
                                </span>
                              }
                              className="w-full py-0.5"
                            />
                          )}
                        </div>
                      )}
                    </section>
                  </div>
                </aside>
              )}

              <button
                type="button"
                title={sheetInspectorOpen ? 'Comprimi pannello' : 'Espandi pannello'}
                onClick={() => setSheetInspectorOpen((o) => !o)}
                className="pointer-events-auto rounded-lg border border-slate-200 bg-white p-2 text-slate-600 shadow-sm hover:bg-slate-50 hover:text-slate-900"
              >
                {sheetInspectorOpen ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Replace-model overlay (reuses exact same StepImportScreen with Annulla / Escape) */}
      {hasModel && importOpen && (
        <StepImportScreen
          samples={samples}
          samplesLoading={samplesLoading}
          samplesError={samplesError}
          maxUploadBytes={maxUploadBytes}
          loading={isBusy}
          loadingLabel={progressMsg}
          error={importError}
          canCancel
          onCancel={() => {
            setImportError(null);
            setImportOpen(false);
          }}
          onSelectFile={handleLocalFileUpload}
          onSelectSample={selectSample}
          onRetrySamples={loadCatalog}
        />
      )}

      {/* Compact Export Modal (Consegna 02 §5) */}
      <ExportModal
        open={exportModalOpen}
        defaultBaseName={defaultExportBaseName}
        format={exportFormat}
        onChangeFormat={setExportFormat}
        canExport={projectionReady}
        missingReason="Conferma prima le proiezioni esatte (FRONT) nella vista 3D oppure apri Tavola per generarle."
        exporting={isExporting}
        error={exportError}
        onExport={(filename, fmt) => handleExportDownload(fmt, filename)}
        onClose={() => {
          setExportError(null);
          setExportModalOpen(false);
        }}
        returnFocusRef={exportButtonRef}
      />

      {/* Compact download-ready toast when export succeeded */}
      {readyExport && !exportModalOpen && (
        <div
          data-testid="export-ready-toast"
          className="fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-emerald-200 bg-white px-4 py-2 text-xs shadow-lg"
        >
          <Check className="h-4 w-4 text-emerald-600" />
          <span className="font-semibold text-slate-800">{readyExport.filename}</span>
          <a
            href={readyExport.url}
            download={readyExport.filename}
            className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
          >
            Scarica
          </a>
          <button
            type="button"
            aria-label="Chiudi avviso esportazione"
            onClick={() => updateReadyExport(null)}
            className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
