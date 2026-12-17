import {
  DESIGN_CHECKS,
  type DesignFinding,
  type DesignSkip,
  type LibraryEntry,
} from '../src/model/design/audit';
import { MUST_SHOULD_SENTENCE } from '../src/model/design/guideText';
import type { DrawingModeMap } from '../src/model';
import { effectiveModeMap } from './drawingModeInput';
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

/** The operation (and the `create_tree` node, when it has one) of the batch that created a marking, by id. */
export type MarkingOrigins = ReadonlyMap<
  string,
  { readonly op: number; readonly node?: string }
>;

/** `{ ref, name }` of a marking, plus `alias` and `provisional` in a preview, and `op` and `node` in a batch. */
function markingView(
  refs: Refs,
  names: MarkingNames | undefined,
  id: string,
  origins?: MarkingOrigins,
): Json {
  const alias = names?.alias.get(id);
  const origin = origins?.get(id);
  return {
    ref: refs.ref('m', id),
    name: refs.markingName(id),
    ...(alias === undefined ? {} : { alias }),
    ...(names?.created.has(id) === true ? { provisional: true } : {}),
    ...(origin === undefined ? {} : { op: origin.op }),
    ...(origin?.node === undefined ? {} : { node: origin.node }),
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
  origins?: MarkingOrigins,
): Json {
  return {
    check: f.check,
    rule: f.rule,
    severity: f.severity,
    markings: f.markings.map((id) => markingView(refs, names, id, origins)),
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

/**
 * The library's own findings apart (decisions 5 and 30 of #4002): `{ entries }` with one entry per type (`ref` of its
 * specialization and type id, `name`, the instances of the screen it holds, its findings without a marking, and the
 * text sizes only its default drawing brings), or nothing when there are none.
 */
export function libraryEntriesView(
  refs: Refs,
  effective: Readonly<Record<string, string>>,
  entries: readonly LibraryEntry[] | undefined,
): Json {
  if (entries === undefined || entries.length === 0) return {};
  return {
    entries: entries.map((e) => ({
      spec: e.spec,
      type: e.type,
      name: e.name,
      instances: e.instances,
      findings: e.findings.map((f) => findingView(refs, undefined, effective, f)),
      ...(e.sizes.length === 0
        ? {}
        : { sizes: e.sizes, message: e.sizesText?.text ?? '' }),
    })),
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
  /** The library's own findings the batch brings, once per type, by container. */
  readonly library?: readonly {
    readonly containerId: string;
    readonly entries: readonly LibraryEntry[];
  }[];
}

/** The findings of one container that say the same thing (check, rule and message), in the order they came in. */
interface FindingGroup {
  readonly first: NewFinding;
  readonly markings: string[];
  count: number;
}

/** Groups equal findings of one container (decision 28 of #4002); the order of the first of each group is kept. */
function groupFindings(fresh: readonly NewFinding[]): FindingGroup[] {
  const groups = new Map<string, FindingGroup>();
  for (const n of fresh) {
    const { check, rule, message } = n.finding;
    const key = [n.containerId, check, rule, message].join('\u0000');
    const group = groups.get(key) ?? { first: n, markings: [], count: 0 };
    for (const id of n.finding.markings) {
      if (!group.markings.includes(id)) group.markings.push(id);
    }
    group.count += 1;
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** One group as an item: the first finding's shape with every marking of the group, and `count` over one. */
function groupView(refs: Refs, origins: MarkingOrigins, g: FindingGroup): Json {
  const view = findingView(refs, undefined, g.first.effective, g.first.finding, origins);
  // A single finding that marks several items counts them too (CL1, P7).
  if (g.count === 1 && g.markings.length <= 1) return view;
  return {
    ...view,
    markings: g.markings.map((id) => markingView(refs, undefined, id, origins)),
    count: Math.max(g.count, g.markings.length),
  };
}

/** What a `design` key can say besides the findings: where the markings came from and whether the batch failed. */
export interface DesignContext {
  readonly origins?: MarkingOrigins;
  /** The batch had invalid operations: the key covers only the ones that succeeded. */
  readonly partial?: boolean;
}

/** The plan's `library` group: the entries of each container that has some, with the container's reference. */
function libraryOfPlan(refs: Refs, totals: DesignTotals): Json {
  const groups = totals.library ?? [];
  if (groups.length === 0) return {};
  return {
    library: groups.map(({ containerId, entries }) => ({
      container: refs.ref('i', containerId),
      ...libraryEntriesView(refs, effectiveModeMap(refs.project, containerId), entries),
    })),
  };
}

/**
 * The `design` key of `plan_changes`, `propose_changes` and `revise_proposal` (stage #3587, decision 20): the counts of
 * the new findings (`must`, `should` and per check), the first `DESIGN_ITEMS` items in the order they come in (the shape of
 * `audit_container`; equal findings of a container are one item with `count`, decision 28 of #4002), what was left out
 * (`more`, in items), the findings the containers already had, the containers with a new one, the skips and the hint.
 * `fresh` is already in the order of decision 6. With `partial` (an invalid batch, decision 29) the key says so.
 */
export function designView(
  refs: Refs,
  fresh: readonly NewFinding[],
  totals: DesignTotals,
  context: DesignContext = {},
): Json {
  const counts = countsView(fresh.map((n) => n.finding));
  const groups = groupFindings(fresh);
  const items = groups.slice(0, DESIGN_ITEMS);
  const origins = context.origins ?? new Map();
  const hint = `${MUST_SHOULD_SENTENCE} \`audit_container\` gives the full list and what was skipped.`;
  return {
    must: counts.must,
    should: counts.should,
    checks: counts.checks,
    items: items.map((g) => groupView(refs, origins, g)),
    ...libraryOfPlan(refs, totals),
    more: groups.length - items.length,
    existing: totals.existing,
    containers: totals.containers,
    skipped: totals.skipped,
    ...(context.partial === true ? { partial: true } : {}),
    hint:
      context.partial === true
        ? `Partial: some operations failed, so this covers only the containers changed by the operations that succeeded; fix the errors and plan again for the full list. ${hint}`
        : hint,
  };
}

/**
 * What the descriptions of `plan_changes`, `propose_changes` and `revise_proposal` say about the `design` key (stage
 * #3587, decision 20): one text, so the three cannot differ.
 */
export const DESIGN_KEY_TEXT =
  'The top-level `design` key lists the NEW design findings of the containers the batch changed (`must`, `should` and `checks` count them; `items` shows the first 5, `must` first, in the shape of audit_container, a marking the batch created with its `op` and `node`, and equal findings of a container as one item with `count`; `more` counts the rest of the items; `existing` counts the findings those containers already had, which are not repeated even when the batch made one worse (same markings, same rule) or the proposal being revised brought it; `containers` names where the new ones are): it never blocks, it is absent when the batch brings none, it is also answered for a batch with invalid operations (`partial: true`, over what the valid ones changed), `library`, when there is one, lists per container the findings and text sizes that the default drawing of a library type brings, once per type with the instances that carry them (they are not in `items`), and audit_container gives the full list and what was skipped. `warnings` carries the same entries as before, and the two touch codes (`touch-target-small`, `touch-target-overlap`) also say their `rule` and `severity`.';
