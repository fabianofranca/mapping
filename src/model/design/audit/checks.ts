import type { Marking, Project } from '../../types';
import { DESIGN_RULES, type DesignSeverity } from '../rules';
import { primaryActionCount, primaryActionsSkip } from './actions';
import { alignmentNearMiss } from './alignment';
import { contrastLow } from './contrast';
import { edgeCrowded } from './margin';
import { overlap } from './overlap';
import { contrastPartsLow } from './partsContrast';
import type { ActiveRule, DesignLibrary } from './scope';
import { spacingInconsistent, spacingOffScale, spacingProximity } from './spacing';
import { textTooSmall, typeScale } from './typography';
import {
  findingKey,
  type DesignAuditContext,
  type DesignFinding,
  type DesignSkip,
} from './types';

// The check list (stage #3587, decision 2): one code per check, in a fixed order, each with the rule ids it
// enforces. A code is append-only, like a rule id. The `audit` lists of `DESIGN_RULES` carry the same codes (a
// test compares the two both ways). The runners are registered per code, apart: a check with no runner gives
// nothing, so each phase fills its own checks without touching this list.

export interface DesignCheck {
  readonly code: string;
  /** The rule ids the check enforces (one, except `type-scale`). */
  readonly rules: readonly string[];
}

export const DESIGN_CHECKS: readonly DesignCheck[] = [
  { code: 'spacing-off-scale', rules: ['spacing.scale'] },
  { code: 'spacing-inconsistent', rules: ['spacing.consistent'] },
  { code: 'spacing-proximity', rules: ['spacing.proximity'] },
  { code: 'edge-crowded', rules: ['spacing.screen-margin'] },
  { code: 'alignment-near-miss', rules: ['alignment.near-miss'] },
  { code: 'primary-action-count', rules: ['hierarchy.one-primary-action'] },
  { code: 'contrast-low', rules: ['color.text-contrast'] },
  { code: 'text-too-small', rules: ['typography.min-size'] },
  { code: 'type-scale', rules: ['typography.max-sizes', 'typography.roles-only'] },
  { code: 'touch-target-small', rules: ['layout.touch-target'] },
  { code: 'touch-target-overlap', rules: ['layout.touch-target'] },
  { code: 'accessible-label-missing', rules: ['accessibility.accessible-name'] },
  { code: 'overlap', rules: ['layout.no-overlap'] },
  { code: 'contrast-parts-low', rules: ['color.non-text-contrast'] },
];

/** The check of a code, or `undefined`. */
export function designCheck(code: string): DesignCheck | undefined {
  return DESIGN_CHECKS.find((c) => c.code === code);
}

/** What a runner reads: the container, its library and the rules it enforces with the library's numbers on top. */
export interface CheckInput {
  readonly project: Project;
  readonly containerId: string;
  readonly context: DesignAuditContext;
  /** The library picked for the container; `null` with none (the neutral defaults apply). */
  readonly library: DesignLibrary | null;
  /** The audited markings of the container (`auditedMarkings`), in drawing order. */
  readonly subjects: readonly Marking[];
  /** The rules of the check by id, each with its effective parameters and `changed`. */
  readonly rules: Readonly<Record<string, ActiveRule>>;
  /** The text sizes of the default drawing of each instance's type, by marking (the stock run; see `stock.ts`). */
  readonly stockSizes?: ReadonlyMap<string, readonly number[]>;
}

/** What a check gives: its findings and the skips it found while running (a part of it that could not run). */
export interface CheckRun {
  readonly findings: readonly DesignFinding[];
  readonly skipped: readonly DesignSkip[];
}

/**
 * A runner gives the findings of one check (it may give none), or a `CheckRun` when the check also ran on less than
 * everything: `contrast-low` counts the texts over an unknown backdrop and `type-scale` skips its role part.
 */
export type CheckRunner = (input: CheckInput) => readonly DesignFinding[] | CheckRun;

/** The runner's answer as a `CheckRun`. */
export function runOf(result: readonly DesignFinding[] | CheckRun): CheckRun {
  return Array.isArray(result)
    ? { findings: result as readonly DesignFinding[], skipped: [] }
    : (result as CheckRun);
}

/**
 * The registered runners, by check code: the four spacing checks of DA2, the alignment and primary-action checks of
 * DA3, the contrast, text-size and type-scale checks of DA4 and the overlap check of C1 and the parts-contrast check of C2. The accessibility ones run
 * through the adapter of `accessibility.ts`, not here.
 */
export const CHECK_RUNNERS: Map<string, CheckRunner> = new Map<string, CheckRunner>([
  ['spacing-off-scale', spacingOffScale],
  ['spacing-inconsistent', spacingInconsistent],
  ['spacing-proximity', spacingProximity],
  ['edge-crowded', edgeCrowded],
  ['alignment-near-miss', alignmentNearMiss],
  ['primary-action-count', primaryActionCount],
  ['contrast-low', contrastLow],
  ['text-too-small', textTooSmall],
  ['type-scale', typeScale],
  ['overlap', overlap],
  ['contrast-parts-low', contrastPartsLow],
]);

/** A check's reading of the library values it needs: the skip when one is `unknown`, `undefined` when it can run. */
export type InputSkip = (input: CheckInput) => DesignSkip | undefined;

/** The input checks, by check code: a check with none always runs (the audit asks it before the runner). */
export const INPUT_SKIPS: Map<string, InputSkip> = new Map([
  ['primary-action-count', primaryActionsSkip],
]);

/** The runner of a code, or `undefined` (the check then gives nothing). */
export function runnerOf(code: string): CheckRunner | undefined {
  return CHECK_RUNNERS.get(code);
}

const SEVERITY_RANK: Readonly<Record<DesignSeverity, number>> = { must: 0, should: 1 };
const CHECK_ORDER: ReadonlyMap<string, number> = new Map(
  DESIGN_CHECKS.map((c, i) => [c.code, i]),
);

/**
 * The order of decision 6: `must` before `should`, then the order of `DESIGN_CHECKS`, then the drawing order
 * of the first marking (`drawings` iterates in drawing order; a marking it does not know goes last), then the
 * key. A new array: the input is not changed.
 */
export function orderFindings(
  findings: readonly DesignFinding[],
  drawings: ReadonlyMap<string, unknown>,
): DesignFinding[] {
  const position = new Map<string, number>();
  let i = 0;
  for (const id of drawings.keys()) position.set(id, i++);
  const at = (f: DesignFinding): number =>
    f.markings.length === 0
      ? Number.MAX_SAFE_INTEGER
      : (position.get(f.markings[0]!) ?? Number.MAX_SAFE_INTEGER);
  return [...findings].sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      (CHECK_ORDER.get(a.check) ?? Number.MAX_SAFE_INTEGER) -
        (CHECK_ORDER.get(b.check) ?? Number.MAX_SAFE_INTEGER) ||
      at(a) - at(b) ||
      findingKey(a).localeCompare(findingKey(b)),
  );
}

/** The rule ids that cite a code in their `audit` list, in index order. */
export function rulesAuditing(code: string): string[] {
  return DESIGN_RULES.filter((r) => r.audit.includes(code)).map((r) => r.id);
}
