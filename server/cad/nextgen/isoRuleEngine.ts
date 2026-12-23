import type { ConeFeature, CylinderFeature } from '../stepLoader.ts';
import type {
  CurveData,
  CuttingAnnotation,
  DraftEntityData,
  RuleDiagnosticRecord,
  ViewFrame,
} from '../types.ts';
import { IsoAxisRules } from './iso/IsoAxisRules.ts';
import { IsoDimensionRules } from './iso/IsoDimensionRules.ts';
import { IsoHiddenLineRules } from './iso/IsoHiddenLineRules.ts';
import { IsoSectionRules } from './iso/IsoSectionRules.ts';

export interface IsoRuleEngineContext {
  viewName: string;
  vf: ViewFrame;
  curves: CurveData[];
  drafting: DraftEntityData[];
  annotations?: CuttingAnnotation[];
  cylinders?: CylinderFeature[];
  cones?: ConeFeature[];
  axisOvershootMm?: number;
  section?: boolean;
  sectionLabel?: string;
}

export interface IsoRuleEngineResult {
  curves: CurveData[];
  drafting: DraftEntityData[];
  diagnostics: RuleDiagnosticRecord[];
  normalizedAxesCount: number;
  removedObliqueCrossesCount: number;
  removedPcdDiagonalsCount: number;
  enforcedTangencyCount: number;
  removedHiddenMicroCount: number;
  removedHiddenCollinearCount: number;
  strippedSectionHiddenCount: number;
  deduplicatedDraftCount: number;
}

/**
 * Part 4 & 7 — Modular ISO Rule Engine:
 * Orchestrates specialized ISO 128 / 129 rule modules cleanly separated from B-Rep geometry:
 * 1) IsoSectionRules (ISO 128-40 / 128-50): tangency preservation, section cutting plane checks, hidden strip in section
 * 2) IsoHiddenLineRules (ISO 128-24): sub-0.25mm hidden fragment removal, collinear hidden-under-visible check
 * 3) IsoAxisRules (ISO 128-20): 2mm axis overshoot normalization, normal-view crosshair check, PCD radial diagonal removal
 * 4) IsoDimensionRules (ISO 129): continuous unclipped PITCH_CIRCLE enforcement & reference deduplication
 */
export class IsoRuleEngine {
  readonly axisOvershootMm: number;
  readonly axisRules: IsoAxisRules;
  readonly sectionRules: IsoSectionRules;
  readonly hiddenLineRules: IsoHiddenLineRules;
  readonly dimensionRules: IsoDimensionRules;

  constructor(axisOvershootMm = 2.0) {
    this.axisOvershootMm = axisOvershootMm;
    this.axisRules = new IsoAxisRules(axisOvershootMm);
    this.sectionRules = new IsoSectionRules();
    this.hiddenLineRules = new IsoHiddenLineRules(0.25, 0.08);
    this.dimensionRules = new IsoDimensionRules();
  }

  evaluate(ctx: IsoRuleEngineContext): IsoRuleEngineResult {
    const targetOvershoot = ctx.axisOvershootMm ?? this.axisOvershootMm;

    // 1. Section & tangency smoothness rules
    const secRes = this.sectionRules.apply({
      viewName: ctx.viewName,
      curves: ctx.curves,
      drafting: ctx.drafting,
      annotations: ctx.annotations,
      section: ctx.section,
      sectionLabel: ctx.sectionLabel,
    });

    // 2. Hidden line hygiene rules
    const hidRes = this.hiddenLineRules.apply({
      viewName: ctx.viewName,
      curves: secRes.curves,
    });

    // 3. Axis & centermark normalization rules
    const axRes = this.axisRules.apply({
      viewName: ctx.viewName,
      vf: ctx.vf,
      curves: hidRes.curves,
      drafting: ctx.drafting,
      cylinders: ctx.cylinders,
      cones: ctx.cones,
      axisOvershootMm: targetOvershoot,
    });

    // 4. Dimension & PCD continuity rules
    const dimRes = this.dimensionRules.apply({
      viewName: ctx.viewName,
      drafting: axRes.drafting,
    });

    const diagnostics: RuleDiagnosticRecord[] = [
      ...secRes.diagnostics,
      ...hidRes.diagnostics,
      ...axRes.diagnostics,
      ...dimRes.diagnostics,
      {
        ruleId: 'ISO_RULE_ENGINE',
        view: ctx.viewName,
        targetId: `${dimRes.drafting.length}_entities`,
        operation: 'iso_rule_normalization',
        residualOrTolerance: `overshoot=${targetOvershoot.toFixed(1)}mm, norm=${axRes.normalizedAxesCount}, obliqueRemoved=${axRes.removedObliqueCrossesCount}, pcdDiagRemoved=${axRes.removedPcdDiagonalsCount}, tangency=${secRes.enforcedTangencyCount}, hidMicro=${hidRes.removedMicroHiddenCount}`,
        outcome: 'OK',
        reason: `IsoRuleEngine modulare applicato alla vista ${ctx.viewName}`,
      },
    ];

    return {
      curves: hidRes.curves,
      drafting: dimRes.drafting,
      diagnostics,
      normalizedAxesCount: axRes.normalizedAxesCount,
      removedObliqueCrossesCount: axRes.removedObliqueCrossesCount,
      removedPcdDiagonalsCount: axRes.removedPcdDiagonalsCount,
      enforcedTangencyCount: secRes.enforcedTangencyCount,
      removedHiddenMicroCount: hidRes.removedMicroHiddenCount,
      removedHiddenCollinearCount: hidRes.removedCollinearHiddenCount,
      strippedSectionHiddenCount: secRes.strippedSectionHiddenCount,
      deduplicatedDraftCount: dimRes.deduplicatedDraftCount,
    };
  }
}

export const defaultIsoRuleEngine = new IsoRuleEngine(2.0);
