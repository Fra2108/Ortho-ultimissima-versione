import type {
  CurveData,
  CuttingAnnotation,
  DraftEntityData,
  RuleDiagnosticRecord,
} from '../../types.ts';

export interface IsoSectionRulesContext {
  viewName: string;
  curves: CurveData[];
  drafting: DraftEntityData[];
  annotations?: CuttingAnnotation[];
  section?: boolean;
  sectionLabel?: string;
}

export interface IsoSectionRulesResult {
  curves: CurveData[];
  diagnostics: RuleDiagnosticRecord[];
  enforcedTangencyCount: number;
  strippedSectionHiddenCount: number;
}

/**
 * ISO 128-40 / 128-50 Section & Smoothness Rules:
 * - Enforces tangent fillets / tangent edges remain thin smooth lines rather than sharp contours.
 * - Validates section cutting-plane annotations (`CUTTING_PLANE`) have valid 2-point segments.
 * - Strips residual HIDDEN dashed lines inside section views per ISO 128-40.
 */
export class IsoSectionRules {
  apply(ctx: IsoSectionRulesContext): IsoSectionRulesResult {
    const diagnostics: RuleDiagnosticRecord[] = [];
    let enforcedTangencyCount = 0;
    let strippedSectionHiddenCount = 0;

    const outCurves: CurveData[] = [];
    for (const c of ctx.curves) {
      if (ctx.section && c.visibility === 'HIDDEN') {
        strippedSectionHiddenCount++;
        continue;
      }

      if (
        (c.kind === 'TANGENT_FILLET' || c.provenance?.semanticCategory === 'TANGENT_FILLET') &&
        c.provenance?.nextGenSemantic !== 'TANGENT_FILLET'
      ) {
        enforcedTangencyCount++;
        outCurves.push({
          ...c,
          kind: 'TANGENT_FILLET',
          provenance: c.provenance
            ? {
                ...c.provenance,
                semanticCategory: 'TANGENT_FILLET',
                nextGenSemantic: 'TANGENT_FILLET',
              }
            : undefined,
        });
        continue;
      }

      outCurves.push(c);
    }

    if (ctx.section) {
      const cutPlanes = [
        ...(ctx.annotations ?? []),
        ...ctx.drafting.filter((d) => (d.kind as string) === 'CUTTING_PLANE'),
      ];
      for (const cp of cutPlanes) {
        if (cp.points.length < 2) {
          diagnostics.push({
            ruleId: 'ISO_SECTION_LINE',
            view: ctx.viewName,
            targetId: ctx.sectionLabel ?? 'A-A',
            operation: 'validate_cutting_plane',
            residualOrTolerance: `pts=${cp.points.length}`,
            outcome: 'DA_VERIFICARE',
            reason: 'Linea piano di sezione incompleta (meno di 2 punti)',
          });
        }
      }
      if (strippedSectionHiddenCount > 0) {
        diagnostics.push({
          ruleId: 'ISO_SECTION_HIDDEN_STRIP',
          view: ctx.viewName,
          targetId: `${strippedSectionHiddenCount}_hidden`,
          operation: 'strip_hidden_in_section',
          residualOrTolerance: `stripped=${strippedSectionHiddenCount}`,
          outcome: 'OK',
          reason: 'Rimosse linee nascoste residue dalla vista in sezione (UNI EN ISO 128-40)',
        });
      }
    }

    return {
      curves: outCurves,
      diagnostics,
      enforcedTangencyCount,
      strippedSectionHiddenCount,
    };
  }
}
