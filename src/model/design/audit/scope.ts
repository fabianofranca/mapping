import type { ComponentDrawing, ComponentDrawings } from '../../componentDrawings';
import { effectiveDensity, rectToUnits } from '../../density';
import { natureOf } from '../../nature';
import { projectIndex } from '../../projectIndex';
import type { Spec } from '../../spec';
import type { Marking, Project, Rect } from '../../types';
import { effectiveParams, libraryRules, type LibraryRules } from '../merge';
import type { DesignRule } from '../rules';
import type { FindingChange } from './types';

// What the design audit looks at (stage #3587, decisions 3, 4 and 5): the library of a container and the state of
// each rule in it, the markings that are audited, and the stored rectangle in component units. Pure, no browser
// API.

/** Two values in units are the same when they differ by at most this (decision 4). */
export const TOLERANCE = 0.5;

/** One decimal, the rounding of every value that leaves the model (safe for negatives). */
export const round1 = (n: number): number => {
  const rounded = Math.round(n * 10) / 10;
  return rounded === 0 ? 0 : rounded;
};

/** The library the audit reads for a container: its specialization and the changes it makes to the rules. */
export interface DesignLibrary {
  readonly id: string;
  readonly spec: Spec;
  readonly rules: LibraryRules;
}

/** What a library does to a rule in the audit (decision 5). */
export type RuleState =
  | { readonly state: 'off'; readonly spec: string; readonly reason: string }
  | { readonly state: 'not-audited'; readonly spec: string; readonly reason: string }
  | {
      readonly state: 'active';
      readonly rule: DesignRule;
      /** The rule's parameters with the library's numbers on top. */
      readonly params: Readonly<Record<string, number>>;
      /** Present when the library changed a parameter of the rule. */
      readonly changed?: FindingChange;
    };

export type ActiveRule = Extract<RuleState, { state: 'active' }>;

/** The ids of the types of a specialization that declare a component. */
function componentTypeIds(spec: Spec): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const layer of spec.layers) {
    for (const type of layer.annotationTypes) {
      if (type.component !== undefined) ids.add(type.id);
    }
  }
  return ids;
}

/** The component types of every applied specialization that has a spec, by specialization id. */
function componentTypesBySpec(
  project: Project,
): ReadonlyMap<string, ReadonlySet<string>> {
  const out = new Map<string, ReadonlySet<string>>();
  for (const s of project.specializations) {
    if (s.spec !== null) out.set(s.id, componentTypeIds(s.spec));
  }
  return out;
}

/** The component annotations whose marking is in the container, counted by specialization id. */
function componentCounts(
  project: Project,
  containerId: string,
  types: ReadonlyMap<string, ReadonlySet<string>>,
): ReadonlyMap<string, number> {
  const { markings } = projectIndex(project);
  const counts = new Map<string, number>();
  for (const a of project.annotations) {
    if (a.type === null || a.values === null) continue;
    if (types.get(a.type.specId)?.has(a.type.typeId) !== true) continue;
    if (markings.get(a.markingId)?.containerId !== containerId) continue;
    counts.set(a.type.specId, (counts.get(a.type.specId) ?? 0) + 1);
  }
  return counts;
}

/**
 * The library of a container (decision 5): the applied specialization with the most component annotations whose
 * marking is in the container; a tie goes to the first in the project's order; `null` with none.
 */
export function libraryOf(project: Project, containerId: string): DesignLibrary | null {
  const types = componentTypesBySpec(project);
  if (types.size === 0) return null;
  const counts = componentCounts(project, containerId, types);
  let best: { id: string; spec: Spec } | null = null;
  let bestCount = 0;
  for (const s of project.specializations) {
    const count = counts.get(s.id) ?? 0;
    if (s.spec !== null && count > bestCount) {
      best = { id: s.id, spec: s.spec };
      bestCount = count;
    }
  }
  return best === null ? null : { ...best, rules: libraryRules(best.spec) };
}

/**
 * What the library does to a rule: `off` and `not-audited` (off wins) with the library's reason, else active with
 * the rule's parameters and, when the library changed a parameter, `changed`. No library: the defaults.
 */
export function ruleState(library: DesignLibrary | null, rule: DesignRule): RuleState {
  const change = library?.rules.changes[rule.id];
  if (library === null || change === undefined) {
    return { state: 'active', rule, params: effectiveParams(rule) };
  }
  if (change.off === true) {
    return { state: 'off', spec: library.id, reason: change.reason };
  }
  if (change.audited === false) {
    return { state: 'not-audited', spec: library.id, reason: change.reason };
  }
  return {
    state: 'active',
    rule,
    params: effectiveParams(rule, change),
    ...(change.params === undefined
      ? {}
      : { changed: { spec: library.id, reason: change.reason } }),
  };
}

/** The drawing or the marking says it is not a subject of the geometry checks (its descendants follow it). */
function leftOut(marking: Marking, drawing: ComponentDrawing): boolean {
  return (
    marking.anchor != null ||
    marking.decorative === true ||
    drawing.screen !== undefined ||
    drawing.hidden === true
  );
}

/** The ids of `roots` and of every descendant (children by `parentId`). */
function withDescendants(project: Project, roots: readonly string[]): Set<string> {
  const { children } = projectIndex(project);
  const out = new Set<string>();
  const pending = [...roots];
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    if (out.has(id)) continue;
    out.add(id);
    for (const child of children.get(id) ?? []) pending.push(child.id);
  }
  return out;
}

/**
 * The subjects of the geometry checks (decision 3): the materialized markings of the container that have a drawing,
 * in the drawings' order, without an anchored, a decorative, a `screen` or a hidden marking and without their
 * descendants.
 */
export function auditedMarkings(
  project: Project,
  containerId: string,
  drawings: ComponentDrawings,
): readonly Marking[] {
  const { markings } = projectIndex(project);
  const inScope: Marking[] = [];
  const out: string[] = [];
  for (const [id, drawing] of drawings) {
    const marking = markings.get(id);
    if (marking === undefined || marking.containerId !== containerId) continue;
    if (natureOf(project, id) !== 'materialized') continue;
    inScope.push(marking);
    if (leftOut(marking, drawing)) out.push(id);
  }
  const excluded = withDescendants(project, out);
  return inScope.filter((m) => !excluded.has(m.id));
}

/**
 * The stored rectangle of a marking in the units of its space (pixels divided by the container's effective
 * density), not rounded.
 */
export function unitBox(project: Project, marking: Marking): Rect {
  return rectToUnits(marking.rect, effectiveDensity(project, marking.containerId));
}
