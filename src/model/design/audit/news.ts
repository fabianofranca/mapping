import { effectiveDensity } from '../../density';
import { effectiveDirection } from '../../direction';
import { effectiveDrawingMode, sameDrawingMode } from '../../drawingMode';
import { projectIndex } from '../../projectIndex';
import type { Project } from '../../types';
import { ACCESSIBILITY_CHECKS } from './accessibility';
import { DESIGN_CHECKS } from './checks';
import {
  findingKey,
  type DesignAudit,
  type DesignFinding,
  type LibraryEntry,
} from './types';

// The new findings of a change (stage #3587, DA6, decision 20; moved to the model in stage #3637, phase A2): which
// containers a change touched and which findings each has now that it did not have before. Pure, no browser API. The
// MCP batch (`mcp/designAudit.ts`) runs the audits (it owns their memo and its cancellation points) and hands them here.

const json = (value: unknown) => JSON.stringify(value);

/** Equality by reference first: the most common case is the object not having changed, and `stringify` is expensive. */
const differs = (a: unknown, b: unknown): boolean => a !== b && json(a) !== json(b);

/** The space changed what applies in it for the drawing: effective mode, density or reading direction. */
function spaceChanged(
  before: Project,
  after: Project,
  containerId: string | null,
): boolean {
  return (
    !sameDrawingMode(
      effectiveDrawingMode(before, containerId),
      effectiveDrawingMode(after, containerId),
    ) ||
    effectiveDensity(before, containerId) !== effectiveDensity(after, containerId) ||
    effectiveDirection(before, containerId) !== effectiveDirection(after, containerId)
  );
}

type Annotations = ReturnType<typeof projectIndex>['annotations'];

function annotationsChanged(
  old: Annotations,
  byMarking: ReturnType<typeof projectIndex>['annotationsByMarking'],
  markingId: string,
): boolean {
  return (byMarking.get(markingId) ?? []).some((a) => differs(old.get(a.id), a));
}

/** Markings the batch created or changed (rectangle, annotation, mode, density, direction). */
export function changedMarkings(before: Project, after: Project): Set<string> {
  const old = projectIndex(before);
  const next = projectIndex(after);
  const touched = new Set<string>();
  for (const marking of after.markings) {
    const previous = old.markings.get(marking.id);
    const changed =
      previous === undefined ||
      differs(previous, marking) ||
      spaceChanged(before, after, marking.containerId) ||
      annotationsChanged(old.annotations, next.annotationsByMarking, marking.id);
    if (changed) touched.add(marking.id);
  }
  return touched;
}

/**
 * The containers the design audit reads after a batch (stage #3587, decision 20): the ones that hold a marking the batch
 * created, changed (`changed`, the same set the touch warnings read) or deleted, and the ones the batch itself changed
 * (size, container classes, background, density, direction or drawing mode). Only containers that still exist, in the
 * project's order.
 */
export function changedContainers(
  before: Project,
  after: Project,
  changed: ReadonlySet<string>,
): readonly string[] {
  const next = projectIndex(after);
  const old = projectIndex(before);
  const held = new Set<string>();
  for (const id of changed) {
    const container = next.markings.get(id)?.containerId;
    if (container != null) held.add(container);
    // A marking that moved out of a container changes that container too (its sets, gaps and actions).
    const left = old.markings.get(id)?.containerId;
    if (left != null) held.add(left);
  }
  for (const [id, marking] of old.markings) {
    if (!next.markings.has(id) && marking.containerId != null) {
      held.add(marking.containerId);
    }
  }
  return after.containers
    .filter((c) => {
      if (held.has(c.id)) return true;
      const previous = old.containers.get(c.id);
      return (
        previous === undefined ||
        differs(previous, c) ||
        spaceChanged(before, after, c.id)
      );
    })
    .map((c) => c.id);
}

/** The checks of the plan: every one but the three accessibility codes (they stay in their own places, decision 17). */
export const PLAN_DESIGN_CHECKS: readonly string[] = DESIGN_CHECKS.map(
  (c) => c.code,
).filter((code) => !ACCESSIBILITY_CHECKS.has(code));

const CHECK_RANK: ReadonlyMap<string, number> = new Map(
  DESIGN_CHECKS.map((c, i) => [c.code, i] as const),
);

/** `must` before `should`, then the order of the checks; stable, so the container's own order stays inside a check. */
export function inPlanOrder<T extends { readonly finding: DesignFinding }>(
  found: readonly T[],
): T[] {
  const rank = (n: T): number =>
    (n.finding.severity === 'must' ? 0 : 1) * 1000 +
    (CHECK_RANK.get(n.finding.check) ?? DESIGN_CHECKS.length);
  return found
    .map((n, i) => [n, i] as const)
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1])
    .map(([n]) => n);
}

export interface ContainerNews {
  readonly fresh: readonly DesignFinding[];
  /** The library's own findings (once per type) the container did not have before. */
  readonly library: readonly LibraryEntry[];
  readonly existing: number;
  readonly skipped: number;
}

/** The key of one library entry's finding (type, check, rule): what tells it apart from the others. */
const entryKeys = (e: LibraryEntry): string[] => [
  ...(e.sizes.length > 0 ? [`${e.spec}/${e.type}|sizes`] : []),
  ...e.findings.map((f) => `${e.spec}/${e.type}|${f.check}|${f.rule}`),
];

/** The entries of `after` with something the entries of `before` did not have. */
function newEntries(
  after: readonly LibraryEntry[],
  before: readonly LibraryEntry[],
): LibraryEntry[] {
  const had = new Set(before.flatMap(entryKeys));
  return after.flatMap((e) => {
    const findings = e.findings.filter(
      (f) => !had.has(`${e.spec}/${e.type}|${f.check}|${f.rule}`),
    );
    const sizes = e.sizes.length > 0 && !had.has(`${e.spec}/${e.type}|sizes`);
    if (findings.length === 0 && !sizes) return [];
    const { sizesText, ...rest } = e;
    return [
      {
        ...rest,
        findings,
        sizes: sizes ? e.sizes : [],
        ...(sizes && sizesText !== undefined ? { sizesText } : {}),
      },
    ];
  });
}

/**
 * The new findings of one container: those of the audit `after` the batch whose key the audit before did not have, and
 * the library entries it did not have. `before` runs only for a container that has a finding or an entry after the
 * batch and existed before it.
 */
export function containerNews(
  beforeProject: Project,
  containerId: string,
  after: DesignAudit,
  before: () => DesignAudit,
): ContainerNews {
  const skipped = after.skipped.filter((s) => s.reason !== 'no-instances').length;
  const entries = after.library.entries ?? [];
  if (after.findings.length === 0 && entries.length === 0) {
    return { fresh: [], library: [], existing: 0, skipped };
  }
  const prior = projectIndex(beforeProject).containers.has(containerId)
    ? before()
    : undefined;
  const had = new Set((prior?.findings ?? []).map(findingKey));
  const fresh = after.findings.filter((f) => !had.has(findingKey(f)));
  const library = newEntries(entries, prior?.library.entries ?? []);
  return { fresh, library, existing: after.findings.length - fresh.length, skipped };
}
