import { useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Compass,
  Eye,
  Film,
  Layers,
  Magnet,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type { SnapFilterState } from '../../../../shared/snapEngine';
import { AnimatedCheckbox } from '../AnimatedCheckbox';
import { FrontPreviewPanel } from '../FrontPreviewPanel';
import type {
  AxisRelationshipResult,
  Bounds6,
  ConcurrentSectionDefinitionV2,
  MeshData,
  ParametricSectionDefinition,
  ReferenceAxis3D,
  SectionCutSurfaceStyle,
  SectionPanelTab,
  ViewKind,
  WireView,
} from '../../types';

interface SectionControlPanelProps {
  open: boolean;
  onToggleOpen: () => void;
  disabled: boolean;
  bounds?: Bounds6;
  tab: SectionPanelTab;
  onChangeTab: (tab: SectionPanelTab) => void;
  environment?: '3d' | '2d';
  onChangeEnvironment?: (env: '3d' | '2d') => void;
  snapEnabled?: boolean;
  onChangeSnapEnabled?: (v: boolean) => void;
  snapFilters?: SnapFilterState;
  onChangeSnapFilters?: (next: SnapFilterState) => void;
  onResetSnapFilters?: () => void;
  // Reference axes
  referenceAxes: ReferenceAxis3D[];
  firstAxisId: string | null;
  secondAxisId: string | null;
  thirdAxisId: string | null;
  onSelectAxisFromList: (slot: 1 | 2 | 3, axisId: string | null) => void;
  onHoverAxisFromList: (axisId: string | null) => void;
  activePickSlot: 1 | 2 | 3;
  onChangePickSlot: (slot: 1 | 2 | 3) => void;
  axisRelationship: AxisRelationshipResult | null;
  // Single plane angle controls
  angleDeg: number;
  onChangeAngleDeg: (deg: number) => void;
  snap15Deg: boolean;
  onChangeSnap15Deg: (v: boolean) => void;
  // Single plane parallel offset controls
  offsetMm: number;
  onChangeOffsetMm: (v: number) => void;
  manualViewKind: ViewKind;
  onChangeManualViewKind: (v: ViewKind) => void;
  useManualOrientation: boolean;
  onChangeUseManualOrientation: (v: boolean) => void;
  // Concurrent plane controls
  concurrentSection: ConcurrentSectionDefinitionV2 | null;
  concurrentError: string | null;
  fixedPlane: 'AUTO' | 'FIRST' | 'SECOND';
  onChangeFixedPlane: (v: 'AUTO' | 'FIRST' | 'SECOND') => void;
  removedSector: 'MINOR' | 'MAJOR';
  onChangeRemovedSector: (v: 'MINOR' | 'MAJOR') => void;
  onConvertOppositeToSingle?: () => void;
  onOpenUnfoldingAnim: () => void;
  // Observation & visual options
  retainedSide: 'POSITIVE' | 'NEGATIVE';
  onInvertObservation: () => void;
  onAlignCameraToPlane: () => void;
  showPrimaryAxes: boolean;
  onChangeShowPrimaryAxes: (v: boolean) => void;
  showFunctionalAxes: boolean;
  onChangeShowFunctionalAxes: (v: boolean) => void;
  showAuxiliaryAxes: boolean;
  onChangeShowAuxiliaryAxes: (v: boolean) => void;
  showInteractivePlane: boolean;
  onChangeShowInteractivePlane: (v: boolean) => void;
  showIntersectionTrace: boolean;
  onChangeShowIntersectionTrace: (v: boolean) => void;
  showObservationArrow: boolean;
  onChangeShowObservationArrow: (v: boolean) => void;
  enableLiveClipping: boolean;
  onChangeEnableLiveClipping: (v: boolean) => void;
  showRemovedPart: boolean;
  onChangeShowRemovedPart: (v: boolean) => void;
  cutSurfaceStyle: SectionCutSurfaceStyle;
  onChangeCutSurfaceStyle: (style: SectionCutSurfaceStyle) => void;
  // 2D parameters
  sectionLabel: string;
  onChangeSectionLabel: (v: string) => void;
  viewRotation2DDeg: 0 | 90 | 180 | 270;
  onChangeViewRotation2DDeg: (v: 0 | 90 | 180 | 270) => void;
  hatchAngleDeg: number;
  onChangeHatchAngleDeg: (v: number) => void;
  hatchSpacingMm: number;
  onChangeHatchSpacingMm: (v: number) => void;
  showHiddenEdges2D: boolean;
  onChangeShowHiddenEdges2D: (v: boolean) => void;
  // Live state & actions
  parametricSection: ParametricSectionDefinition | null;
  sectionMesh: MeshData | null;
  showSectionMesh: boolean;
  onToggleShowSectionMesh: () => void;
  sectionPreview: WireView | null;
  onPreviewSection: () => void;
  onConfirmSection: () => void;
  onResetReferences: () => void;
  onCancelSection: () => void;
  // Existing sections list in sheet
  existingSections: Array<{ label: string; kind: string }>;
  onDeleteSection: (label: string) => void;
}

const VIEW_OPTIONS: ViewKind[] = ['FRONT', 'TOP', 'LEFT', 'RIGHT', 'BOTTOM', 'REAR'];
const ANGLE_PRESETS = [0, 30, 45, 60, 90];

function CollapsibleHeader({
  title,
  icon,
  open,
  onToggle,
}: {
  title: string;
  icon: React.ReactNode;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="flex w-full items-center justify-between py-1.5 text-left text-[11px] font-semibold text-slate-700 hover:text-slate-900"
    >
      <span className="flex items-center gap-1.5">
        {icon}
        {title}
      </span>
      {open ? <ChevronUp className="h-3.5 w-3.5 text-slate-400" /> : <ChevronDown className="h-3.5 w-3.5 text-slate-400" />}
    </button>
  );
}

export function SectionControlPanel(props: SectionControlPanelProps) {
  const [secRefsOpen, setSecRefsOpen] = useState(true);
  const [secSnapOpen, setSecSnapOpen] = useState(false);
  const [secObsOpen, setSecObsOpen] = useState(false);
  const [secVisOpen, setSecVisOpen] = useState(false);
  const [sec2DOpen, setSec2DOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  const selectableAxes = props.referenceAxes.filter((ax) => {
    if (ax.priority === 'PRIMARY') return props.showPrimaryAxes;
    if (ax.priority === 'FUNCTIONAL') return props.showFunctionalAxes;
    return props.showAuxiliaryAxes;
  });

  const halfSpan = props.bounds
    ? Math.max(
        15,
        Math.round(
          Math.max(
            props.bounds[3] - props.bounds[0],
            props.bounds[4] - props.bounds[1],
            props.bounds[5] - props.bounds[2]
          ) * 0.55
        )
      )
    : 60;

  const isInvalidSingle =
    props.tab === 'single' &&
    !props.useManualOrientation &&
    Boolean(props.firstAxisId && props.secondAxisId && props.axisRelationship && !props.axisRelationship.canDefinePlane && props.axisRelationship.kind === 'SKEW');

  const isInvalidConcurrent =
    props.tab === 'concurrent' && Boolean(props.concurrentError || !props.concurrentSection?.valid);

  const canConfirm =
    !props.disabled &&
    (props.tab === 'concurrent'
      ? Boolean(props.concurrentSection?.valid && !props.concurrentError)
      : props.useManualOrientation || (Boolean(props.parametricSection?.valid) && !isInvalidSingle));

  const disabledReason = props.disabled
    ? 'Attendi il completamento dell’elaborazione CAD.'
    : props.tab === 'concurrent' && props.concurrentError
      ? props.concurrentError
      : props.tab === 'concurrent' && !props.concurrentSection?.valid
        ? 'Scegli l’asse comune e due riferimenti periferici distinti.'
        : isInvalidSingle
          ? 'Gli assi selezionati sono sghembi: scegli assi paralleli o incidenti.'
          : !canConfirm
            ? 'Completa la definizione del piano di sezione per confermare.'
            : null;

  const formatAxisOption = (ax: ReferenceAxis3D) =>
    ax.radius !== undefined ? `${ax.label} (Ø${(ax.radius * 2).toFixed(0)})` : ax.label;

  return (
    <div className="pointer-events-auto absolute right-4 bottom-4 z-20 flex flex-col items-end gap-2.5">
      {props.open && (
        <section
          aria-label="Sezione CAD"
          data-testid="section-control-panel"
          className="cad-floating-card max-h-[calc(100vh-172px)] w-[328px] overflow-y-auto rounded-2xl border border-slate-200/80 p-3 text-xs shadow-xl"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <div className="flex items-center gap-2 font-bold text-slate-900">
              <Scissors className="h-4 w-4 text-[#0284c7]" />
              <span className="text-[13px]">Sezione CAD</span>
            </div>
            <button
              type="button"
              aria-label="Chiudi Sezione CAD"
              onClick={props.onToggleOpen}
              className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* 2-Tab Switcher (ONLY Single Plane and Concurrent Planes) */}
          <div className="mt-2 grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-0.5">
            {(
              [
                { id: 'single', label: 'Piano singolo' },
                { id: 'concurrent', label: 'Piani concorrenti' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                data-testid={`section-tab-${t.id}`}
                onClick={() => props.onChangeTab(t.id)}
                className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold leading-tight transition-colors ${
                  props.tab === t.id
                    ? 'bg-white text-[#0284c7] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Environment Toggle: Modello 3D | Vista 2D */}
          {props.onChangeEnvironment && (
            <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-50 p-0.5">
              {(
                [
                  { id: '3d', label: 'Modello 3D' },
                  { id: '2d', label: 'Vista 2D' },
                ] as const
              ).map((env) => (
                <button
                  key={env.id}
                  type="button"
                  data-testid={`section-env-${env.id}`}
                  onClick={() => props.onChangeEnvironment?.(env.id)}
                  className={`rounded-lg px-2 py-1 text-[10.5px] font-semibold transition-colors ${
                    (props.environment ?? '3d') === env.id
                      ? 'bg-[#0f172a] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {env.label}
                </button>
              ))}
            </div>
          )}

          {/* Section 1: References & Guided Status */}
          <div className="mt-1.5 border-t border-slate-100 pt-1">
            <CollapsibleHeader
              title={
                props.tab === 'concurrent'
                  ? 'Riferimenti concorrenti (C, P1, P2)'
                  : 'Piano singolo e offset'
              }
              icon={<Compass className="h-3.5 w-3.5 text-[#0284c7]" />}
              open={secRefsOpen}
              onToggle={() => setSecRefsOpen((v) => !v)}
            />
            {secRefsOpen && (
              <div className="mt-1 space-y-1.5 pb-0.5">
                {props.tab === 'single' && (
                  <>
                    {/* Axis slot 1 */}
                    <div
                      onClick={() => {
                        props.onChangeUseManualOrientation(false);
                        props.onChangePickSlot(1);
                      }}
                      className={`rounded-xl border p-2 transition-colors ${
                        !props.useManualOrientation && props.activePickSlot === 1
                          ? 'border-blue-400 bg-blue-50/60'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between text-[10.5px] font-semibold text-blue-800">
                        <span>1° asse (obbligatorio)</span>
                        {props.firstAxisId && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              props.onSelectAxisFromList(1, null);
                            }}
                            className="text-[10px] font-medium text-slate-400 hover:text-slate-700"
                          >
                            Rimuovi
                          </button>
                        )}
                      </div>
                      <select
                        aria-label="Primo asse di riferimento"
                        value={props.firstAxisId ?? ''}
                        onChange={(e) => {
                          props.onChangeUseManualOrientation(false);
                          props.onSelectAxisFromList(1, e.target.value || null);
                        }}
                        className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-[11px] text-slate-800 focus:border-blue-400 focus:outline-none"
                      >
                        <option value="">Clicca un asse nel 3D o scegli qui…</option>
                        {selectableAxes.map((ax) => (
                          <option
                            key={ax.id}
                            value={ax.id}
                            onMouseEnter={() => props.onHoverAxisFromList(ax.id)}
                          >
                            {formatAxisOption(ax)}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Axis slot 2 */}
                    <div
                      onClick={() => {
                        props.onChangeUseManualOrientation(false);
                        props.onChangePickSlot(2);
                      }}
                      className={`rounded-xl border p-2 transition-colors ${
                        !props.useManualOrientation && props.activePickSlot === 2
                          ? 'border-emerald-400 bg-emerald-50/50'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between text-[10.5px] font-semibold text-emerald-800">
                        <span>2° asse (opzionale)</span>
                        {props.secondAxisId && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              props.onSelectAxisFromList(2, null);
                            }}
                            className="text-[10px] font-medium text-slate-400 hover:text-slate-700"
                          >
                            Rimuovi
                          </button>
                        )}
                      </div>
                      <select
                        aria-label="Secondo asse di riferimento"
                        value={props.secondAxisId ?? ''}
                        onChange={(e) => {
                          props.onChangeUseManualOrientation(false);
                          props.onSelectAxisFromList(2, e.target.value || null);
                        }}
                        className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-[11px] text-slate-800 focus:border-emerald-400 focus:outline-none"
                      >
                        <option value="">Nessuno (ruota liberamente attorno al 1° asse)</option>
                        {selectableAxes.map((ax) => (
                          <option key={ax.id} value={ax.id}>
                            {formatAxisOption(ax)}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Relationship feedback message */}
                    {props.axisRelationship && (
                      <div
                        data-testid="axis-relationship-message"
                        className={`flex items-start gap-1.5 rounded-xl border p-2 text-[10.5px] leading-snug ${
                          props.axisRelationship.kind === 'SKEW'
                            ? 'border-red-200 bg-red-50 text-red-800'
                            : props.axisRelationship.kind === 'COINCIDENT'
                              ? 'border-amber-200 bg-amber-50 text-amber-800'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        }`}
                      >
                        {props.axisRelationship.kind === 'SKEW' && (
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
                        )}
                        <span>{props.axisRelationship.message}</span>
                      </div>
                    )}

                    {/* Free angle rotation controls when single axis or coincident */}
                    {props.firstAxisId &&
                      !props.useManualOrientation &&
                      (!props.secondAxisId || props.axisRelationship?.kind === 'COINCIDENT') && (
                        <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/80 p-2.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-medium text-slate-700">Angolo attorno all’asse</span>
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                step={0.1}
                                aria-label="Angolo sezione (gradi)"
                                value={props.angleDeg}
                                onChange={(e) => props.onChangeAngleDeg(Number(e.target.value) || 0)}
                                className="h-6 w-16 rounded border border-slate-300 bg-white px-1.5 text-right font-mono text-[11px] tabular-nums"
                              />
                              <span className="text-slate-500">°</span>
                            </div>
                          </div>
                          <input
                            type="range"
                            min={-180}
                            max={180}
                            step={props.snap15Deg ? 15 : 0.5}
                            value={Math.max(-180, Math.min(180, props.angleDeg))}
                            onChange={(e) => props.onChangeAngleDeg(Number(e.target.value))}
                            className="h-1.5 w-full cursor-pointer accent-[#0284c7]"
                          />
                          <div className="flex flex-wrap items-center gap-1">
                            {ANGLE_PRESETS.map((deg) => (
                              <button
                                key={deg}
                                type="button"
                                onClick={() => props.onChangeAngleDeg(deg)}
                                className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                                  Math.abs(props.angleDeg - deg) < 0.2
                                    ? 'border-sky-400 bg-sky-100 text-sky-800'
                                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                                }`}
                              >
                                {deg}°
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => props.onChangeAngleDeg(0)}
                              title="Ripristina angolo 0°"
                              className="ml-auto rounded-md border border-slate-200 bg-white p-0.5 text-slate-500 hover:bg-slate-100"
                            >
                              <RotateCcw className="h-3 w-3" />
                            </button>
                          </div>
                          <AnimatedCheckbox
                            checked={props.snap15Deg}
                            onChange={props.onChangeSnap15Deg}
                            label="Snap ogni 15°"
                            className="pt-0.5"
                          />
                        </div>
                      )}

                    {/* Single plane parallel offset (manual or explicit translation) */}
                    <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 px-2.5 py-2 space-y-1.5">
                      <AnimatedCheckbox
                        checked={props.useManualOrientation}
                        onChange={props.onChangeUseManualOrientation}
                        label="Usa orientamento manuale (vista + offset)"
                      />
                      <div className="grid grid-cols-2 gap-2 pt-0.5">
                        {props.useManualOrientation ? (
                          <label className="flex flex-col gap-0.5">
                            <span className="text-[10px] text-slate-500">Vista di taglio</span>
                            <select
                              aria-label="Vista manuale"
                              value={props.manualViewKind}
                              onChange={(e) => props.onChangeManualViewKind(e.target.value as ViewKind)}
                              className="h-7 rounded-lg border border-slate-200 bg-white px-2 text-[11px]"
                            >
                              {VIEW_OPTIONS.map((v) => (
                                <option key={v} value={v}>
                                  {v}
                                </option>
                              ))}
                            </select>
                          </label>
                        ) : (
                          <div className="flex flex-col justify-center text-[10px] text-slate-500">
                            Offset parallelo dal piano
                          </div>
                        )}
                        <label className="flex flex-col gap-0.5">
                          <span className="text-[10px] text-slate-500">Offset (mm)</span>
                          <input
                            type="number"
                            step={1}
                            aria-label="Offset parallelo (mm)"
                            value={props.offsetMm}
                            onChange={(e) => props.onChangeOffsetMm(Number(e.target.value) || 0)}
                            className="h-7 rounded-lg border border-slate-200 bg-white px-2 font-mono text-[11px]"
                          />
                        </label>
                      </div>
                      <input
                        type="range"
                        min={-halfSpan}
                        max={halfSpan}
                        step={1}
                        aria-label="Cursore offset parallelo"
                        value={Math.max(-halfSpan, Math.min(halfSpan, props.offsetMm))}
                        onChange={(e) => props.onChangeOffsetMm(Number(e.target.value))}
                        className="h-1.5 w-full cursor-pointer accent-[#0284c7]"
                      />
                    </div>
                  </>
                )}

                {props.tab === 'concurrent' && (
                  <>
                    <p className="text-[10.5px] leading-snug text-slate-500">
                      Seleziona l’asse comune di concorrenza e due fori o assi periferici per generare due semipiani indipendenti ribaltati.
                    </p>

                    {/* Common concurrence axis r0 (blue) */}
                    <div
                      onClick={() => props.onChangePickSlot(1)}
                      className={`rounded-xl border p-1.5 ${
                        props.activePickSlot === 1 ? 'border-blue-400 bg-blue-50/60' : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="mb-0.5 text-[10px] font-semibold text-blue-800">
                        Asse comune di concorrenza
                      </div>
                      <select
                        aria-label="Asse comune di concorrenza"
                        value={props.firstAxisId ?? ''}
                        onChange={(e) => props.onSelectAxisFromList(1, e.target.value || null)}
                        className="h-7 w-full rounded-lg border border-slate-200 bg-white px-2 text-[10.5px]"
                      >
                        <option value="">Scegli asse centrale…</option>
                        {selectableAxes.map((ax) => (
                          <option key={ax.id} value={ax.id}>
                            {formatAxisOption(ax)}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* First peripheral reference r1 (green/sky) */}
                    <div
                      onClick={() => props.onChangePickSlot(2)}
                      className={`rounded-xl border p-1.5 ${
                        props.activePickSlot === 2 ? 'border-emerald-400 bg-emerald-50/50' : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="mb-0.5 text-[10px] font-semibold text-emerald-800">
                        1° riferimento periferico (semipiano azzurro)
                      </div>
                      <select
                        aria-label="Primo riferimento periferico"
                        value={props.secondAxisId ?? ''}
                        onChange={(e) => props.onSelectAxisFromList(2, e.target.value || null)}
                        className="h-7 w-full rounded-lg border border-slate-200 bg-white px-2 text-[10.5px]"
                      >
                        <option value="">Scegli 1° foro o asse periferico…</option>
                        {selectableAxes.map((ax) => (
                          <option key={ax.id} value={ax.id}>
                            {formatAxisOption(ax)}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Second peripheral reference r2 (orange) */}
                    <div
                      onClick={() => props.onChangePickSlot(3)}
                      className={`rounded-xl border p-1.5 ${
                        props.activePickSlot === 3 ? 'border-orange-400 bg-orange-50/50' : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="mb-0.5 text-[10px] font-semibold text-orange-800">
                        2° riferimento periferico (semipiano arancio)
                      </div>
                      <select
                        aria-label="Secondo riferimento periferico"
                        value={props.thirdAxisId ?? ''}
                        onChange={(e) => props.onSelectAxisFromList(3, e.target.value || null)}
                        className="h-7 w-full rounded-lg border border-slate-200 bg-white px-2 text-[10.5px]"
                      >
                        <option value="">Scegli 2° foro o asse periferico…</option>
                        {selectableAxes.map((ax) => (
                          <option key={ax.id} value={ax.id}>
                            {formatAxisOption(ax)}
                          </option>
                        ))}
                      </select>
                    </div>

                    {props.concurrentError && (
                      <div className="flex items-start gap-1.5 rounded-xl border border-red-200 bg-red-50 p-2 text-[10.5px] text-red-800">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
                        <span>{props.concurrentError}</span>
                      </div>
                    )}

                    {props.concurrentSection && props.concurrentSection.valid && (
                      <div className="space-y-1.5 rounded-xl border border-sky-200 bg-sky-50/60 p-2 text-[10.5px]">
                        <div className="flex items-center justify-between text-slate-700">
                          <span>Apertura settore</span>
                          <span className="font-mono font-bold text-sky-900">
                            {props.concurrentSection.includedAngleDeg.toFixed(1)}°
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-slate-700">
                          <span>Settore rimosso</span>
                          <span className="font-semibold text-slate-900">
                            {props.removedSector === 'MINOR' ? 'Minore' : 'Maggiore'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-slate-700">
                          <span>Ribaltamento</span>
                          <span className="font-mono font-bold text-sky-900">
                            {props.concurrentSection.unfoldingAngleDeg >= 0 ? '+' : ''}
                            {props.concurrentSection.unfoldingAngleDeg.toFixed(1)}°
                            {' '}
                            <span className="font-sans font-normal text-slate-500">
                              (fisso {props.concurrentSection.fixedId === 'SECOND' ? '2' : '1'})
                            </span>
                          </span>
                        </div>
                        {props.concurrentSection.validationMessage && (
                          <div className="rounded-lg bg-amber-100/80 px-2 py-1 text-amber-900">
                            {props.concurrentSection.validationMessage}
                          </div>
                        )}
                        {props.concurrentSection.isEquivalentToSinglePlane && props.onConvertOppositeToSingle && (
                          <button
                            type="button"
                            onClick={props.onConvertOppositeToSingle}
                            className="flex h-7 w-full items-center justify-center rounded-lg bg-amber-600 px-2 text-[10px] font-semibold text-white hover:bg-amber-700"
                          >
                            Converti in Piano singolo
                          </button>
                        )}
                        {/* Fixed half-plane selector: AUTO | Fisso 1 | Fisso 2 (never swaps P1/P2!) */}
                        <div className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
                          {(
                            [
                              { id: 'AUTO', label: 'AUTO' },
                              { id: 'FIRST', label: 'Fisso 1' },
                              { id: 'SECOND', label: 'Fisso 2' },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              data-testid={`fixed-plane-${opt.id.toLowerCase()}`}
                              onClick={() => props.onChangeFixedPlane(opt.id)}
                              className={`h-6 rounded-md text-[10px] font-semibold transition-colors ${
                                props.fixedPlane === opt.id
                                  ? 'bg-[#0284c7] text-white'
                                  : 'text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            data-testid="invert-sector-btn"
                            onClick={() =>
                              props.onChangeRemovedSector(
                                props.removedSector === 'MINOR' ? 'MAJOR' : 'MINOR'
                              )
                            }
                            className="flex h-7 items-center justify-center rounded-lg border border-slate-200 bg-white px-2 text-[10px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Inverti settore
                          </button>
                          <button
                            type="button"
                            data-testid="show-unfolding-btn"
                            onClick={props.onOpenUnfoldingAnim}
                            className="flex h-7 items-center justify-center gap-1 rounded-lg bg-[#0284c7] px-2 text-[10px] font-semibold text-white hover:bg-[#0369a1]"
                          >
                            <Film className="h-3 w-3" />
                            <span>Mostra ribaltamento</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Section 1b: Geometric Snap Controls (Vista 2D only) */}
          {props.environment === '2d' && props.snapFilters && props.onChangeSnapFilters && props.onChangeSnapEnabled && (
            <div className="mt-1 border-t border-slate-100 pt-1">
              <CollapsibleHeader
                title="Snap geometrici 2D"
                icon={<Magnet className="h-3.5 w-3.5 text-teal-600" />}
                open={secSnapOpen}
                onToggle={() => setSecSnapOpen((v) => !v)}
              />
              {secSnapOpen && (
                <div className="mt-1 space-y-1.5 pb-1.5">
                  <div className="flex items-center justify-between">
                    <AnimatedCheckbox
                      checked={props.snapEnabled ?? true}
                      onChange={props.onChangeSnapEnabled}
                      label="Snap attivo"
                    />
                    {props.onResetSnapFilters && (
                      <button
                        type="button"
                        onClick={props.onResetSnapFilters}
                        className="text-[10px] font-medium text-sky-700 hover:underline"
                      >
                        Ripristina
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-[10.5px]">
                    <AnimatedCheckbox
                      checked={props.snapFilters.endpoint}
                      onChange={(v) => props.onChangeSnapFilters!({ ...props.snapFilters!, endpoint: v })}
                      label="Estremi"
                    />
                    <AnimatedCheckbox
                      checked={props.snapFilters.midpoint}
                      onChange={(v) => props.onChangeSnapFilters!({ ...props.snapFilters!, midpoint: v })}
                      label="Punti medi"
                    />
                    <AnimatedCheckbox
                      checked={props.snapFilters.center}
                      onChange={(v) => props.onChangeSnapFilters!({ ...props.snapFilters!, center: v })}
                      label="Centri / asole"
                    />
                    <AnimatedCheckbox
                      checked={props.snapFilters.quadrant}
                      onChange={(v) => props.onChangeSnapFilters!({ ...props.snapFilters!, quadrant: v })}
                      label="Quadranti / poli"
                    />
                    <AnimatedCheckbox
                      checked={props.snapFilters.intersection}
                      onChange={(v) => props.onChangeSnapFilters!({ ...props.snapFilters!, intersection: v })}
                      label="Intersezioni"
                    />
                    <AnimatedCheckbox
                      checked={props.snapFilters.axis}
                      onChange={(v) => props.onChangeSnapFilters!({ ...props.snapFilters!, axis: v })}
                      label="Assi"
                    />
                    <AnimatedCheckbox
                      checked={props.snapFilters.onCurve}
                      onChange={(v) => props.onChangeSnapFilters!({ ...props.snapFilters!, onCurve: v })}
                      label="Su curva"
                    />
                    <AnimatedCheckbox
                      checked={props.snapFilters.hidden}
                      onChange={(v) => props.onChangeSnapFilters!({ ...props.snapFilters!, hidden: v })}
                      label="Linee nascoste"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Section 2: Observation direction */}
          <div className="mt-1 border-t border-slate-100 pt-1">
            <CollapsibleHeader
              title="Direzione di osservazione"
              icon={<Eye className="h-3.5 w-3.5 text-slate-500" />}
              open={secObsOpen}
              onToggle={() => setSecObsOpen((v) => !v)}
            />
            {secObsOpen && (
              <div className="mt-1.5 space-y-1.5 pb-1.5">
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={props.onInvertObservation}
                    className="flex h-8 items-center justify-center rounded-lg border border-slate-200 bg-white px-2 text-[10.5px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Inverti verso
                  </button>
                  <button
                    type="button"
                    onClick={props.onAlignCameraToPlane}
                    className="flex h-8 items-center justify-center rounded-lg border border-slate-200 bg-white px-2 text-[10.5px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Orienta normale
                  </button>
                </div>
                <AnimatedCheckbox
                  checked={props.showObservationArrow}
                  onChange={props.onChangeShowObservationArrow}
                  label="Mostra freccia di osservazione"
                />
              </div>
            )}
          </div>

          {/* Section 3: Visualization */}
          <div className="mt-1 border-t border-slate-100 pt-1">
            <CollapsibleHeader
              title="Visualizzazione 3D"
              icon={<Layers className="h-3.5 w-3.5 text-slate-500" />}
              open={secVisOpen}
              onToggle={() => setSecVisOpen((v) => !v)}
            />
            {secVisOpen && (
              <div className="mt-1.5 flex flex-col gap-1.5 pb-1.5">
                <div className="grid grid-cols-3 gap-1">
                  <AnimatedCheckbox
                    checked={props.showPrimaryAxes}
                    onChange={props.onChangeShowPrimaryAxes}
                    label="Principali"
                  />
                  <AnimatedCheckbox
                    checked={props.showFunctionalAxes}
                    onChange={props.onChangeShowFunctionalAxes}
                    label="Funzionali"
                  />
                  <AnimatedCheckbox
                    checked={props.showAuxiliaryAxes}
                    onChange={props.onChangeShowAuxiliaryAxes}
                    label="Ausiliari"
                  />
                </div>
                <AnimatedCheckbox
                  checked={props.showInteractivePlane}
                  onChange={props.onChangeShowInteractivePlane}
                  label={props.tab === 'concurrent' ? 'Mostra semipiani' : 'Mostra piano di sezione'}
                  className="w-full"
                />
                <AnimatedCheckbox
                  checked={props.showIntersectionTrace}
                  onChange={props.onChangeShowIntersectionTrace}
                  label="Mostra traccia sul pezzo"
                  className="w-full"
                />
                <AnimatedCheckbox
                  checked={props.enableLiveClipping}
                  onChange={props.onChangeEnableLiveClipping}
                  label="Anteprima taglio dinamica"
                  className="w-full"
                />
                <AnimatedCheckbox
                  checked={props.showRemovedPart}
                  onChange={props.onChangeShowRemovedPart}
                  label="Mostra parte asportata"
                  className="w-full"
                />
                <label className="flex items-center justify-between gap-2 pt-0.5 text-[11px] text-slate-600">
                  <span>Superficie tagliata</span>
                  <select
                    value={props.cutSurfaceStyle}
                    onChange={(e) =>
                      props.onChangeCutSurfaceStyle(e.target.value as SectionCutSurfaceStyle)
                    }
                    className="h-7 rounded-lg border border-slate-200 bg-white px-2 text-[10.5px] font-medium text-slate-800"
                  >
                    <option value="COLORED_HATCHED">Colorata + campita</option>
                    <option value="HATCHED">Solo campita</option>
                    <option value="COLORED">Solo colorata</option>
                  </select>
                </label>
              </div>
            )}
          </div>

          {/* Section 4: 2D Parameters */}
          <div className="mt-1 border-t border-slate-100 pt-1">
            <CollapsibleHeader
              title="Parametri tavola 2D"
              icon={<SlidersHorizontal className="h-3.5 w-3.5 text-slate-500" />}
              open={sec2DOpen}
              onToggle={() => setSec2DOpen((v) => !v)}
            />
            {sec2DOpen && (
              <div className="mt-1.5 space-y-2 pb-1.5">
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[10px] text-slate-500">Etichetta</span>
                    <input
                      type="text"
                      value={props.sectionLabel}
                      onChange={(e) => props.onChangeSectionLabel(e.target.value.toUpperCase())}
                      className="h-7 rounded-lg border border-slate-200 bg-white px-2 font-mono text-[11px]"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[10px] text-slate-500">Rotazione vista</span>
                    <select
                      value={props.viewRotation2DDeg}
                      onChange={(e) =>
                        props.onChangeViewRotation2DDeg(Number(e.target.value) as 0 | 90 | 180 | 270)
                      }
                      className="h-7 rounded-lg border border-slate-200 bg-white px-2 font-mono text-[11px]"
                    >
                      <option value={0}>0°</option>
                      <option value={90}>90°</option>
                      <option value={180}>180°</option>
                      <option value={270}>270°</option>
                    </select>
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[10px] text-slate-500">Angolo campitura (°)</span>
                    <input
                      type="number"
                      step={5}
                      value={props.hatchAngleDeg}
                      onChange={(e) => props.onChangeHatchAngleDeg(Number(e.target.value) || 45)}
                      className="h-7 rounded-lg border border-slate-200 bg-white px-2 font-mono text-[11px]"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[10px] text-slate-500">Passo campitura (mm)</span>
                    <input
                      type="number"
                      step={0.5}
                      min={1}
                      max={15}
                      value={props.hatchSpacingMm}
                      onChange={(e) =>
                        props.onChangeHatchSpacingMm(Math.max(1, Number(e.target.value) || 3))
                      }
                      className="h-7 rounded-lg border border-slate-200 bg-white px-2 font-mono text-[11px]"
                    />
                  </label>
                </div>
                <AnimatedCheckbox
                  checked={props.showHiddenEdges2D}
                  onChange={props.onChangeShowHiddenEdges2D}
                  label="Mostra spigoli nascosti"
                />
              </div>
            )}
          </div>

          {/* Section 5: Actions */}
          <div className="mt-2 space-y-1.5 border-t border-slate-100 pt-2.5">
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                disabled={props.disabled || isInvalidSingle || isInvalidConcurrent}
                onClick={props.onPreviewSection}
                data-testid="section-preview-btn"
                className="flex h-8 items-center justify-center rounded-xl border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-900 hover:bg-slate-50 disabled:opacity-45"
              >
                Anteprima
              </button>
              <button
                type="button"
                onClick={props.onResetReferences}
                className="flex h-8 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                Azzera
              </button>
              <button
                type="button"
                onClick={props.onCancelSection}
                className="flex h-8 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                Annulla
              </button>
            </div>

            {props.sectionMesh && (
              <button
                type="button"
                onClick={props.onToggleShowSectionMesh}
                className="flex h-8 w-full items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 text-[11px] font-semibold text-sky-800 hover:bg-sky-100"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>{props.showSectionMesh ? 'Mostra modello intero' : 'Mostra modello sezionato'}</span>
              </button>
            )}

            <button
              type="button"
              disabled={!canConfirm}
              title={disabledReason ?? undefined}
              onClick={props.onConfirmSection}
              data-testid="section-confirm-btn"
              className="flex h-9 w-full items-center justify-center rounded-xl bg-[#0284c7] px-3 text-xs font-semibold text-white shadow-[0_2px_8px_rgba(2,132,199,0.22)] transition-colors hover:bg-[#0369a1] disabled:opacity-45"
            >
              Inserisci sezione ({props.sectionLabel || 'A-A'}) in tavola
            </button>
            {disabledReason && (
              <p className="text-[10px] leading-snug text-slate-500">{disabledReason}</p>
            )}
          </div>

          {/* Inserted sections list */}
          {props.existingSections.length > 0 && (
            <div className="mt-2.5 border-t border-slate-100 pt-2">
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Sezioni nella tavola
              </div>
              <div className="space-y-1">
                {props.existingSections.map((sec) => (
                  <div
                    key={sec.label}
                    className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 px-2 py-1 text-[11px]"
                  >
                    <span className="font-medium text-slate-800">
                      <span className="font-mono font-bold text-sky-800">{sec.label}</span>
                      <span className="ml-1.5 text-[10px] text-slate-500">{sec.kind}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => props.onDeleteSection(sec.label)}
                      title={`Elimina sezione ${sec.label}`}
                      className="rounded p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Compact 2D live preview */}
          <div className="mt-2 border-t border-slate-100 pt-1.5">
            <button
              type="button"
              onClick={() => setPreviewOpen((a) => !a)}
              className="flex w-full items-center justify-between text-[11px] font-medium text-slate-500 hover:text-slate-800"
            >
              <span>Anteprima 2D</span>
              {previewOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
            {previewOpen && (
              <div className="mt-2">
                <FrontPreviewPanel view={props.sectionPreview} compact />
              </div>
            )}
          </div>
        </section>
      )}

      <button
        type="button"
        onClick={props.onToggleOpen}
        aria-expanded={props.open}
        data-testid="section-cad-toggle-btn"
        className={`cad-floating-pill flex items-center gap-2 whitespace-nowrap rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
          props.open
            ? 'border-sky-400 bg-sky-50/90 text-[#0284c7]'
            : 'border-slate-200/80 text-slate-800 hover:bg-slate-50'
        }`}
      >
        <Scissors className="h-3.5 w-3.5 text-[#0284c7]" />
        <span>Sezione CAD</span>
      </button>
    </div>
  );
}
