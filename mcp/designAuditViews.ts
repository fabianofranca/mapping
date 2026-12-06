import {
  DESIGN_CHECKS,
  type DesignFinding,
  type DesignSkip,
} from '../src/model/design/audit';
import { MUST_SHOULD_SENTENCE } from '../src/model/design/guideText';
import type { DrawingModeMap } from '../src/model';
import type { Refs } from './items';

// The JSON of `audit_container` (stage #3587, DA5, decision 18): a finding, a skip, the counts and the answer. The
// model's values go through as the checks rounded them (one decimal; the contrast ratio keeps two, so a ratio under its
// minimum never shows as the minimum). Pure over the model's audit, no I/O.

type Json = Record<string, unknown>;

/** What a finding names its markings by in a preview: the alias the batch gave and whether the batch creates it. */
export interface MarkingNames {
  /** The marking ids the previewed batch or proposal creates. */
  readonly created: ReadonlySet<string>;
  /** The `$alias` of a created marking, by id. */
  readonly alias: ReadonlyMap<string, string>;
}

/** `{ ref, name }` of a marking, plus `alias` and `provisional` in a preview. */
function markingView(refs: Refs, names: MarkingNames | undefined, id: string): Json {
  const alias = names?.alias.get(id);
  return {
    ref: refs.ref('m', id),
    name: refs.markingName(id),
    ...(alias === undefined ? {} : { alias }),
    ...(names?.created.has(id) === true ? { provisional: true } : {}),
  };
}

/** A mode of a finding as a map over every declared axis (the check's `{}` is the container's effective mode). */
const fullMode = (
  base: Readonly<Record<string, string>>,
  mode: DrawingModeMap,
): Json => ({
  ...base,
  ...mode,
});

/** One finding as the tool shows it. `effective` completes the modes a finding lists. */
export function findingView(
  refs: Refs,
  names: MarkingNames | undefined,
  effective: Readonly<Record<string, string>>,
  f: DesignFinding,
): Json {
  return {
    check: f.check,
    rule: f.rule,
    severity: f.severity,
    markings: f.markings.map((id) => markingView(refs, names, id)),
    ...(f.annotation === undefined ? {} : { annotation: refs.ref('a', f.annotation) }),
    measured: f.measured,
    expected: f.expected,
    ...(f.basis === undefined ? {} : { basis: f.basis }),
    ...(f.changed === undefined ? {} : { changed: f.changed }),
    ...(f.drawingModes === undefined
      ? {}
      : { drawingModes: f.drawingModes.map((m) => fullMode(effective, m)) }),
    ...(f.origin === undefined ? {} : { origin: f.origin }),
    message: f.message,
    hint: f.hint,
  };
}

/** One skip as the tool shows it (the model's shape: the reason code, and the library's own reason apart). */
export function skipView(s: DesignSkip): Json {
  return {
    check: s.check,
    rule: s.rule,
    reason: s.reason,
    ...(s.inputs === undefined ? {} : { inputs: s.inputs }),
    ...(s.spec === undefined ? {} : { spec: s.spec }),
    ...(s.libraryReason === undefined ? {} : { libraryReason: s.libraryReason }),
    ...(s.count === undefined ? {} : { count: s.count }),
    message: s.message,
  };
}

/** `counts`: the findings by severity and by check (in the order of the checks), over every finding. */
export function countsView(findings: readonly DesignFinding[]): Json {
  const byCheck = new Map<string, number>();
  for (const f of findings) byCheck.set(f.check, (byCheck.get(f.check) ?? 0) + 1);
  const checks: Record<string, number> = {};
  for (const { code } of DESIGN_CHECKS) {
    const n = byCheck.get(code);
    if (n !== undefined) checks[code] = n;
  }
  return {
    must: findings.filter((f) => f.severity === 'must').length,
    should: findings.filter((f) => f.severity === 'should').length,
    checks,
  };
}

/** A finding of the plan's `design` key, with the container it is about and that container's effective drawing mode. */
export interface NewFinding {
  readonly containerId: string;
  readonly effective: Readonly<Record<string, string>>;
  readonly finding: DesignFinding;
}

/** The items the plan's `design` key lists (stage #3587, decision 20). */
export const DESIGN_ITEMS = 5;

/** What the plan's `design` key counts besides the new findings themselves. */
export interface DesignTotals {
  /** The findings the audited containers already had before the batch (not listed). */
  readonly existing: number;
  /** The references of the containers with a new finding. */
  readonly containers: readonly string[];
  /** The skip entries of the audited containers (a container with no instance has none to count). */
  readonly skipped: number;
}

/**
 * The `design` key of `plan_changes`, `propose_changes` and `revise_proposal` (stage #3587, decision 20): the counts of
 * the new findings (`must`, `should` and per check), the first `DESIGN_ITEMS` in the order they come in (the shape of
 * `audit_container`), what was left out, the findings the containers already had, the containers with a new one, the
 * skips and the hint. `fresh` is already in the order of decision 6.
 */
export function designView(
  refs: Refs,
  fresh: readonly NewFinding[],
  totals: DesignTotals,
): Json {
  const counts = countsView(fresh.map((n) => n.finding));
  const items = fresh.slice(0, DESIGN_ITEMS);
  return {
    must: counts.must,
    should: counts.should,
    checks: counts.checks,
    items: items.map((n) => findingView(refs, undefined, n.effective, n.finding)),
    more: fresh.length - items.length,
    existing: totals.existing,
    containers: totals.containers,
    skipped: totals.skipped,
    hint: `${MUST_SHOULD_SENTENCE} \`audit_container\` gives the full list and what was skipped.`,
  };
}

/**
 * What the descriptions of `plan_changes`, `propose_changes` and `revise_proposal` say about the `design` key (stage
 * #3587, decision 20): one text, so the three cannot differ.
 */
export const DESIGN_KEY_TEXT =
  'The top-level `design` key lists the NEW design findings of the containers the batch changed (`must`, `should` and `checks` count them; `items` shows the first 5, `must` first, in the shape of audit_container; `more` counts the rest; `existing` counts the findings those containers already had, which are not repeated even when the batch made one worse (same markings, same rule) or the proposal being revised brought it; `containers` names where the new ones are): it never blocks, it is absent when the batch brings none, and audit_container gives the full list and what was skipped. `warnings` carries the same entries as before, and the two touch codes (`touch-target-small`, `touch-target-overlap`) also say their `rule` and `severity`.';
