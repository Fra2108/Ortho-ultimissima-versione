import type { DraftEntityData, RuleDiagnosticRecord } from '../../types.ts';

export interface IsoDimensionRulesContext {
  viewName: string;
  drafting: DraftEntityData[];
}

export interface IsoDimensionRulesResult {
  drafting: DraftEntityData[];
  diagnostics: RuleDiagnosticRecord[];
  enforcedPcdCount: number;
  deduplicatedDraftCount: number;
}

/**
 * ISO 129 Dimension & Bolt-Circle Reference Rules:
 * - Ensures PITCH_CIRCLE (PCD) primitives remain continuous unclipped circumferences (`clipped: false`).
 * - Deduplicates coincident PITCH_CIRCLE annotations within 0.25mm radius/center tolerance.
 */
export class IsoDimensionRules {
  apply(ctx: IsoDimensionRulesContext): IsoDimensionRulesResult {
    const diagnostics: RuleDiagnosticRecord[] = [];
    const seenPcds: Array<{ cx: number; cy: number; r: number }> = [];
    const out: DraftEntityData[] = [];
    let enforcedPcdCount = 0;
    let deduplicatedDraftCount = 0;

    for (const d of ctx.drafting) {
      if (d.kind === 'PITCH_CIRCLE' && d.primitive?.type === 'circle') {
        const { center, radius } = d.primitive;
        const dup = seenPcds.some(
          (p) => Math.hypot(p.cx - center[0], p.cy - center[1]) <= 0.25 && Math.abs(p.r - radius) <= 0.25
        );
        if (dup) {
          deduplicatedDraftCount++;
          continue;
        }
        seenPcds.push({ cx: center[0], cy: center[1], r: radius });
        if (d.clipped) enforcedPcdCount++;
        out.push({
          ...d,
          clipped: false,
        });
        continue;
      }
      out.push(d);
    }

    if (enforcedPcdCount > 0 || deduplicatedDraftCount > 0) {
      diagnostics.push({
        ruleId: 'ISO_DIMENSION_PCD',
        view: ctx.viewName,
        targetId: `${seenPcds.length}_pcds`,
        operation: 'pcd_continuity_and_dedup',
        residualOrTolerance: `unclipped=${enforcedPcdCount}, dedup=${deduplicatedDraftCount}`,
        outcome: 'OK',
        reason: 'Continuità PCD ISO 129 verificata',
      });
    }

    return {
      drafting: out,
      diagnostics,
      enforcedPcdCount,
      deduplicatedDraftCount,
    };
  }
}
