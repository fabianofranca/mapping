import { arrowsOf, projectIndex, type Marking, type Project } from '../model';
import { treeKey } from '../store/ui';

// The rows of the Marking tree as one flat list, in the order the nested tree draws them (stage
// #4083, LP2). Flat rows let the tree draw only the ones in view (`useTreeWindow`) and let each row
// say its level and position for screen readers. Pure: no DOM, no layout.

/** What a Tree row stands for. */
export type TreeRowKind = 'canvas' | 'image' | 'marking' | 'arrow';

export interface TreeRow {
  /** `treeKey(kind, id)`: also the key of the collapsed set and of the row in the list. */
  readonly key: string;
  readonly kind: TreeRowKind;
  /** Id of the container, marking or arrow (empty for the Canvas node). */
  readonly id: string;
  /** Nesting level, 0 at the top (the Canvas node and the top-level containers). */
  readonly depth: number;
  /** The row has children to show or hide (a chevron). */
  readonly expandable: boolean;
  /** The review's Both view draws it struck: the proposal removes it. */
  readonly removed: boolean;
  /** 1-based position among its siblings (`aria-posinset`). */
  readonly posinset: number;
  /** Number of siblings, itself included (`aria-setsize`). */
  readonly setsize: number;
}

/** A row before its position among the siblings is known. */
type Draft = Omit<TreeRow, 'posinset' | 'setsize'>;

/** The siblings of one parent, kept in the order the tree draws them. */
interface Collector {
  readonly project: Project;
  readonly collapsed: ReadonlySet<string>;
  readonly removed: ReadonlySet<string>;
  /** Root markings of each container (key `null`: the canvas), grouped once per call. */
  readonly roots: ReadonlyMap<string | null, readonly Marking[]>;
  readonly rows: TreeRow[];
}

/** Pushes `drafts` as siblings (the position among them) and, for each, its subtree. */
function pushSiblings(
  into: Collector,
  drafts: readonly Draft[],
  subtree: (draft: Draft) => void,
): void {
  drafts.forEach((draft, i) => {
    into.rows.push({ ...draft, posinset: i + 1, setsize: drafts.length });
    if (draft.expandable && !into.collapsed.has(draft.key)) subtree(draft);
  });
}

function markingDraft(into: Collector, m: Marking, depth: number): Draft {
  const index = projectIndex(into.project);
  const hasMembers = !m.floating && (index.containersByParent.get(m.id)?.length ?? 0) > 0;
  const expandable =
    (index.children.get(m.id)?.length ?? 0) > 0 ||
    hasMembers ||
    arrowsOf(into.project, m.id).outgoing.length > 0;
  return {
    key: treeKey('marking', m.id),
    kind: 'marking',
    id: m.id,
    depth,
    expandable,
    removed: into.removed.has(`marking:${m.id}`),
  };
}

/** What lives under a marking: its children, then its member containers, then its outgoing arrows. */
function pushMarkingSubtree(into: Collector, m: Marking, depth: number): void {
  const index = projectIndex(into.project);
  const children = index.children.get(m.id) ?? [];
  const members = m.floating ? [] : (index.containersByParent.get(m.id) ?? []);
  const arrows = arrowsOf(into.project, m.id).outgoing;
  const drafts: Draft[] = [
    ...children.map((c) => markingDraft(into, c, depth)),
    ...members.map((c) => containerDraft(into, c.id, depth)),
    ...arrows.map((a): Draft => ({
      key: treeKey('arrow', a.id),
      kind: 'arrow',
      id: a.id,
      depth,
      expandable: false,
      removed: false,
    })),
  ];
  pushSiblings(into, drafts, (draft) => pushDraftSubtree(into, draft));
}

/** The root markings of each container (and of the canvas, key `null`), in project order. */
function groupRoots(project: Project): Map<string | null, Marking[]> {
  const roots = new Map<string | null, Marking[]>();
  for (const m of projectIndex(project).children.get(null) ?? []) {
    const siblings = roots.get(m.containerId);
    if (siblings) siblings.push(m);
    else roots.set(m.containerId, [m]);
  }
  return roots;
}

function containerDraft(into: Collector, id: string, depth: number): Draft {
  return {
    key: treeKey('image', id),
    kind: 'image',
    id,
    depth,
    expandable: (into.roots.get(id)?.length ?? 0) > 0,
    removed: into.removed.has(`image:${id}`),
  };
}

function pushRoots(into: Collector, containerId: string | null, depth: number): void {
  const roots = into.roots.get(containerId) ?? [];
  pushSiblings(
    into,
    roots.map((m) => markingDraft(into, m, depth)),
    (draft) => pushDraftSubtree(into, draft),
  );
}

/** The rows under an expanded row: what the nested tree draws inside its `li`. */
function pushDraftSubtree(into: Collector, draft: Draft): void {
  if (draft.kind === 'image') pushRoots(into, draft.id, draft.depth + 1);
  else if (draft.kind === 'marking') {
    const m = projectIndex(into.project).markings.get(draft.id);
    if (m) pushMarkingSubtree(into, m, draft.depth + 1);
  }
}

/**
 * The rows of the Tree, in order: the Canvas node first (when the canvas has markings) with its root
 * markings, then each top-level container with its root markings. Under a marking: its child
 * markings, then its member containers, then its outgoing arrows. A collapsed node leaves out its
 * subtree. `removed` holds the `marking:<id>` and `image:<id>` rows the review's Both view draws struck.
 */
export function treeRows(
  project: Project,
  collapsed: ReadonlySet<string>,
  removed: ReadonlySet<string>,
): TreeRow[] {
  const roots = groupRoots(project);
  const into: Collector = { project, collapsed, removed, roots, rows: [] };
  const index = projectIndex(project);
  const canvasRoots = roots.get(null) ?? [];
  const top: Draft[] = [];
  if (canvasRoots.length > 0) {
    top.push({
      key: treeKey('canvas', ''),
      kind: 'canvas',
      id: '',
      depth: 0,
      expandable: true,
      removed: false,
    });
  }
  for (const image of index.containersByParent.get(null) ?? []) {
    top.push(containerDraft(into, image.id, 0));
  }
  pushSiblings(into, top, (draft) => {
    if (draft.kind === 'canvas') pushRoots(into, null, 1);
    else pushDraftSubtree(into, draft);
  });
  return into.rows;
}

/** A piece of the drawn list: a row (by index in the rows) or the empty space of the rows left out. */
export type TreeSegment =
  { readonly row: number } | { readonly spacer: number; readonly id: number };

/**
 * What the windowed tree draws, top to bottom: rows `start` to `end` (exclusive) and, when focus is
 * in a row outside them, that row at its own offset, with spacers holding the height of every row
 * left out. `offsets[i]` is where row `i` starts (`rowOffsets`). Spacers of zero height are omitted.
 */
export function treeSegments(
  offsets: readonly number[],
  start: number,
  end: number,
  focused: number,
): TreeSegment[] {
  const count = offsets.length - 1;
  const at = (i: number) => offsets[i] ?? 0;
  const outside = focused >= 0 && focused < count && (focused < start || focused >= end);
  // The drawn pieces in order: [first, last) ranges of rows.
  const ranges: [number, number][] = [[start, end]];
  if (outside) ranges.push([focused, focused + 1]);
  ranges.sort((a, b) => a[0] - b[0]);
  const out: TreeSegment[] = [];
  let next = 0;
  let id = 0;
  for (const [from, to] of ranges) {
    if (at(from) - at(next) > 0) out.push({ spacer: at(from) - at(next), id: id++ });
    for (let i = from; i < to; i++) out.push({ row: i });
    next = to;
  }
  if (at(count) - at(next) > 0) out.push({ spacer: at(count) - at(next), id });
  return out;
}
