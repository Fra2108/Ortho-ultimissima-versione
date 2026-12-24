import { Pause, Play, RotateCcw, SkipBack, SkipForward, X } from 'lucide-react';
import type { UnfoldingAnimState } from '../../types';
import { UNFOLDING_PHASES } from '../../utils/sectionMath';

interface ConcurrentUnfoldingAnimationProps {
  anim: UnfoldingAnimState;
  targetUnfoldDeg: number;
  fixedLabel?: string;
  onTogglePlay: () => void;
  onReset: () => void;
  onStepPhase: (delta: -1 | 1) => void;
  onScrub: (progress: number) => void;
  onChangeSpeed: (speed: 0.5 | 1 | 2) => void;
  onClose: () => void;
}

export function ConcurrentUnfoldingAnimation({
  anim,
  targetUnfoldDeg,
  fixedLabel,
  onTogglePlay,
  onReset,
  onStepPhase,
  onScrub,
  onChangeSpeed,
  onClose,
}: ConcurrentUnfoldingAnimationProps) {
  if (!anim.active) return null;

  const info = UNFOLDING_PHASES.find((p) => p.phase === anim.phase) ?? UNFOLDING_PHASES[0];
  const prefersReduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  return (
    <div
      data-testid="unfolding-animation-bar"
      className="cad-floating-card pointer-events-auto absolute bottom-4 left-1/2 z-30 w-[520px] max-w-[calc(100vw-380px)] -translate-x-1/2 rounded-2xl border border-slate-200/80 px-4 py-3 text-xs shadow-xl"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-5 items-center rounded-md bg-sky-100 px-1.5 text-[10px] font-bold text-sky-800">
              Fase {info.phase}/8
            </span>
            <span className="truncate font-semibold text-slate-900">{info.title}</span>
            {fixedLabel && (
              <span className="truncate text-[10px] font-medium text-slate-500">· {fixedLabel}</span>
            )}
          </div>
          <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
            {info.description}
            {prefersReduced ? ' (Movimento ridotto attivo: usa i controlli di fase.)' : ''}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-sky-700 tabular-nums">
            {Math.abs(anim.currentUnfoldDeg).toFixed(1)}° / {Math.abs(targetUnfoldDeg).toFixed(1)}°
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi animazione ribaltamento"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Phase timeline slider */}
      <div className="mt-2.5 flex items-center gap-2">
        <input
          type="range"
          min={0}
          max={1}
          step={0.005}
          aria-label="Avanzamento animazione ribaltamento"
          value={anim.progress}
          onChange={(e) => onScrub(Number(e.target.value))}
          className="h-1.5 flex-1 cursor-pointer accent-[#0284c7]"
        />
        <span className="w-9 text-right font-mono text-[10px] text-slate-500 tabular-nums">
          {Math.round(anim.progress * 100)}%
        </span>
      </div>

      {/* Phase ticks */}
      <div className="mt-1 grid grid-cols-8 gap-1">
        {UNFOLDING_PHASES.map((p) => (
          <button
            key={p.phase}
            type="button"
            title={`${p.phase}. ${p.title}`}
            onClick={() => onScrub((p.phase - 1) / 7)}
            className={`h-1 rounded-full transition-colors ${
              p.phase <= anim.phase ? 'bg-[#0284c7]' : 'bg-slate-200 hover:bg-slate-300'
            }`}
          />
        ))}
      </div>

      {/* Controls */}
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onReset}
            aria-label="Ripristina animazione"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onStepPhase(-1)}
            aria-label="Fase precedente"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          >
            <SkipBack className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            data-testid="unfolding-play-btn"
            className="flex h-7 items-center gap-1 rounded-lg bg-[#0284c7] px-3 text-[11px] font-semibold text-white hover:bg-[#0369a1]"
          >
            {anim.playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{anim.playing ? 'Pausa' : 'Avvia'}</span>
          </button>
          <button
            type="button"
            onClick={() => onStepPhase(1)}
            aria-label="Fase successiva"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          >
            <SkipForward className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          {([0.5, 1, 2] as const).map((spd) => (
            <button
              key={spd}
              type="button"
              onClick={() => onChangeSpeed(spd)}
              className={`h-7 rounded-lg border px-2 text-[10px] font-semibold tabular-nums transition-colors ${
                anim.speed === spd
                  ? 'border-sky-400 bg-sky-50 text-sky-800'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {spd}×
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
