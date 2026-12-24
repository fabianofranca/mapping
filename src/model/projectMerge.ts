import type { Change, ChangeEntity, ProposalMergeKept } from './proposal';
import { validateProject, type InvariantIssue } from './invariants';
import { computeChanges } from './proposalChanges';
import { patchProject } from './proposalApply';
import { dependentChanges, requiredChanges } from './proposalReview';
import {
  currentValue,
  entityKey,
  fromSideRefs,
  jsonEqual,
  toJson,
  toSideRefs,
} from './proposalValues';
import type { AuthorStamp, Authored } from './authorship';
import { natureOf } from './nature';
import { changeImageFile } from './proposalView';
import { projectIndex } from './projectIndex';
import type { Arrival, Arrow, JsonValue, Perspective, Project } from './types';

// Three-way merge of two versions of a project (stage #3220, MG1). Pure, without I/O: it runs in
// Node (the git merge driver) and in the browser. The units are the proposal's changes: what each
// side did to the base is `computeChanges(base, side)`, keyed by `(entity, entityId, field)`.
// What does not conflict is applied to ours with `patchProject`; what conflicts becomes the changes
// of a merge proposal (theirs' changes as computed from the base, `from` = base), and the project
// stays with ours at those points. What `computeChanges` does not compare (perspectives, arrival
// marks, the project name, the own fields of an arrow) is merged whole per entity, three-way.

/** What a merge keeps as ours without review: an entity (or a field of one) the proposal cannot carry. */
export interface MergeKept {
  readonly entity: ProposalMergeKept['entity'];
  readonly id: string;
  readonly field: string | null;
}

export interface MergeResult {
  /** The merged project, valid; `revision` and `updatedAt` are already those of the merge. */
  readonly project: Project;
  /** Theirs' changes that conflict: the changes of the merge proposal (ids `c1`…). */
  readonly conflicts: readonly Change[];
  /** What stays as ours, with no review. */
  readonly kept: readonly MergeKept[];
  /** How many of theirs' changes are in the result (applied, or already there). */
  readonly merged: number;
  /**
   * The automatic merge broke an invariant ours did not already break: the project is ours and
   * every change of theirs goes to the proposal.
   */
  readonly fallback: boolean;
}

export interface MergeRefused {
  readonly refused: 'different-projects';
}

type Verdict = 'merge' | 'already' | 'conflict' | 'kept';

// ---------------------------------------------------------------------------
// What ours did, indexed

interface OursIndex {
  /** Ours' changes by `entity:entityId`. */
  readonly byEntity: ReadonlyMap<string, readonly Change[]>;
  /** Entities ours removed (`entityKey`: an arrow shares the marking's key). */
  readonly removed: ReadonlySet<string>;
  /** Entities ours started to cite with a strong reference (`entityKey`). */
  readonly cited: ReadonlySet<string>;
  /** Lists and groups of siblings ours reordered (`positionGroup`). */
  readonly reordered: ReadonlySet<string>;
}

const ownKey = (c: Pick<Change, 'entity' | 'entityId'>): string =>
  `${c.entity}:${c.entityId}`;

/** The list or group of siblings a `position` change belongs to, in the project the change comes from. */
function positionGroup(c: Change, p: Project): string {
  if (c.entity !== 'marking') return c.entity;
  const index = projectIndex(p);
  const m = index.markings.get(c.entityId);
  if (!m) return `marking:${c.entityId}`;
  const page = m.containerId === null ? (index.pageOf.get(m.id) ?? '') : '';
  return `marking|${m.containerId ?? ''}|${m.parentId ?? ''}|${page}`;
}

/** The strong references the change adds: cited after, not before. */
function newlyCited(c: Change): string[] {
  const before = new Set(fromSideRefs(c).map((r) => r.key));
  return toSideRefs(c)
    .filter((r) => r.strong && !before.has(r.key))
    .map((r) => r.key);
}

/** Arrows whose own fields ours changed: `computeChanges` does not compare them, so a removal must still see them. */
function editedArrows(base: Project, ours: Project): string[] {
  const before = projectIndex(base).arrows;
  return ours.arrows
    .filter((a) => {
      const was = before.get(a.id);
      return was !== undefined && ARROW_FIELDS.some((f) => !sameJson(was[f], a[f]));
    })
    .map((a) => entityKey('arrow', a.id));
}

function indexOurs(changes: readonly Change[], base: Project, ours: Project): OursIndex {
  const byEntity = new Map<string, Change[]>();
  const removed = new Set<string>();
  const cited = new Set<string>();
  const reordered = new Set<string>();
  for (const key of editedArrows(base, ours)) cited.add(key);
  for (const c of changes) {
    const list = byEntity.get(ownKey(c));
    if (list) list.push(c);
    else byEntity.set(ownKey(c), [c]);
    if (c.kind === 'remove') removed.add(entityKey(c.entity, c.entityId));
    else for (const key of newlyCited(c)) cited.add(key);
    if (c.kind === 'update' && c.field === 'position') {
      reordered.add(positionGroup(c, ours));
    }
  }
  return { byEntity, removed, cited, reordered };
}

// ---------------------------------------------------------------------------
// Classifying theirs' changes (decisions 2 and 5)

/**
 * A change whose files the proposal does not carry unless the driver copies theirs': a specialization's
 * content, a container's image, the file of a created icon pack (`icons/<id>.json`). A repository
 * (`platformRepo`, `docRepo`) carries only `{ localPath }`: no file; an `icons.<name>` update of a pack
 * carries the icon whole, so it needs none.
 */
function needsFiles(c: Change): boolean {
  if (c.entity === 'specialization') return true;
  if (c.entity === 'iconPack') return c.kind === 'create';
  return c.entity === 'image' && (c.field === 'file' || c.field === 'size');
}

/** What the proposal cannot carry in this merge: what needs files when `files` is off. */
const unreviewable = (c: Change, files: boolean): boolean => !files && needsFiles(c);

function removalVerdict(t: Change, own: readonly Change[], ours: OursIndex): Verdict {
  if (own.some((c) => c.kind === 'remove')) return 'already';
  // Ours changed the entity, or started to cite it (a child, an annotation): theirs' removal is a decision.
  return own.length > 0 || ours.cited.has(entityKey(t.entity, t.entityId))
    ? 'conflict'
    : 'merge';
}

function creationVerdict(t: Change, own: readonly Change[]): Verdict {
  const created = own.find((c) => c.kind === 'create');
  if (!created) return 'merge';
  // The same new id on both sides: equal is already there; different cannot be accepted (`entity-exists`).
  return jsonEqual(created.to, t.to) ? 'already' : 'kept';
}

function updateVerdict(
  t: Change,
  own: readonly Change[],
  ours: OursIndex,
  theirs: Project,
): Verdict {
  if (own.some((c) => c.kind === 'remove')) return 'conflict';
  const same = own.find((c) => c.kind === 'update' && c.field === t.field);
  if (same) return jsonEqual(same.to, t.to) ? 'already' : 'conflict';
  if (t.field === 'position' && ours.reordered.has(positionGroup(t, theirs))) {
    return 'conflict';
  }
  return 'merge';
}

/**
 * The `parentId` a marking creation carries when it is derived, so the settle gives it again when it is gone:
 * only an observation marking's. A materialized marking's `parentId` (and `slot`) is stored, a strong reference.
 */
function derivedParentKey(c: Change, theirs: Project): string | null {
  if (c.kind !== 'create' || c.entity !== 'marking') return null;
  if (natureOf(theirs, c.entityId) === 'materialized') return null;
  const parent =
    c.to !== null && typeof c.to === 'object'
      ? (c.to as { parentId?: unknown }).parentId
      : null;
  return typeof parent === 'string' ? `marking:${parent}` : null;
}

/** Theirs cites an entity ours removed: a dependency conflict (a specialization cannot be put back: kept). */
function dependencyVerdict(t: Change, ours: OursIndex, theirs: Project): Verdict {
  if (t.kind === 'remove') return 'merge';
  const parent = derivedParentKey(t, theirs);
  const cited = toSideRefs(t).filter(
    (r) => r.strong && r.key !== parent && ours.removed.has(r.key),
  );
  if (cited.length === 0) return 'merge';
  return cited.some((r) => r.key.startsWith('specialization:')) ? 'kept' : 'conflict';
}

function classify(t: Change, ours: OursIndex, theirs: Project, files: boolean): Verdict {
  const own = ours.byEntity.get(ownKey(t)) ?? [];
  let verdict: Verdict;
  if (t.kind === 'remove') verdict = removalVerdict(t, own, ours);
  else if (t.kind === 'create') verdict = creationVerdict(t, own);
  else verdict = updateVerdict(t, own, ours, theirs);
  if (verdict === 'merge') verdict = dependencyVerdict(t, ours, theirs);
  return verdict === 'conflict' && unreviewable(t, files) ? 'kept' : verdict;
}

/**
 * A change that depends on one that conflicts (or is kept) conflicts too, and so does what a
 * conflicting removal takes with it (the cascade): the person decides the whole, not half of it.
 */
function propagate(changes: readonly Change[], verdicts: Map<string, Verdict>): void {
  const index = { changes };
  const verdictOf = (id: string): Verdict => verdicts.get(id) ?? 'merge';
  for (;;) {
    const blocked = new Set(
      changes
        .filter((c) => ['conflict', 'kept'].includes(verdictOf(c.id)))
        .map((c) => c.id),
    );
    // A kept removal (a specialization the proposal cannot carry) blocks its cascade like a conflicting one.
    const removals = changes
      .filter((c) => c.kind === 'remove' && blocked.has(c.id))
      .map((c) => c.id);
    const pulled = [
      ...dependentChanges(index, [...blocked]),
      ...requiredChanges(index, removals),
    ].filter((id) => verdictOf(id) === 'merge');
    if (pulled.length === 0) return;
    for (const id of pulled) verdicts.set(id, 'conflict');
  }
}

interface Plan {
  readonly merging: Change[];
  readonly conflicting: Change[];
  readonly kept: MergeKept[];
  readonly already: number;
}

const keptKey = (k: MergeKept): string => `${k.entity}|${k.id}|${k.field ?? ''}`;

function keptOf(c: Change): MergeKept {
  return { entity: c.entity, id: c.entityId, field: c.field };
}

function planChanges(
  theirsChanges: readonly Change[],
  ours: OursIndex,
  theirs: Project,
  files: boolean,
): Plan {
  const verdicts = new Map(
    theirsChanges.map((t) => [t.id, classify(t, ours, theirs, files)] as const),
  );
  propagate(theirsChanges, verdicts);
  const plan: Plan = { merging: [], conflicting: [], kept: [], already: 0 };
  let already = 0;
  for (const t of theirsChanges) {
    const verdict = verdicts.get(t.id);
    if (verdict === 'merge') plan.merging.push(t);
    else if (verdict === 'conflict') plan.conflicting.push(t);
    else if (verdict === 'kept') plan.kept.push(keptOf(t));
    else already++;
  }
  return { ...plan, already };
}

// ---------------------------------------------------------------------------
// The rewrites of decision 6: what ours removed and theirs still needs comes back whole

interface Ref {
  readonly entity: ChangeEntity;
  readonly id: string;
}

const refKey = (r: Ref): string => `${r.entity}:${r.id}`;

/** The entity a reference key (`entityKey`) names in theirs, if there is one. */
function resolveRef(
  key: string,
  theirs: Project,
  pageIds: ReadonlySet<string>,
): Ref | null {
  const sep = key.indexOf(':');
  const kind = key.slice(0, sep);
  const id = key.slice(sep + 1);
  const index = projectIndex(theirs);
  if (kind === 'marking') {
    if (index.markings.has(id)) return { entity: 'marking', id };
    return index.arrows.has(id) ? { entity: 'arrow', id } : null;
  }
  const known: Record<string, boolean> = {
    image: index.containers.has(id),
    layer: index.layers.has(id),
    annotation: index.annotations.has(id),
    page: pageIds.has(id),
    style: index.styles.has(id),
    iconPack: (theirs.iconPacks ?? []).some((x) => x.id === id),
  };
  return known[kind] === true ? { entity: kind as ChangeEntity, id } : null;
}

/** What ours removed that the conflicting changes need: the entity itself, or what a change cites. */
function neededRoots(
  conflicting: readonly Change[],
  ours: OursIndex,
  theirs: Project,
  pageIds: ReadonlySet<string>,
): Ref[] {
  const out: Ref[] = [];
  const add = (key: string) => {
    const ref = ours.removed.has(key) ? resolveRef(key, theirs, pageIds) : null;
    if (ref) out.push(ref);
  };
  for (const t of conflicting) {
    if (t.kind === 'remove') continue;
    if (t.kind === 'update') add(entityKey(t.entity, t.entityId));
    for (const r of toSideRefs(t)) if (r.strong) add(r.key);
  }
  return out;
}

/** The annotations of theirs on a marking or arrow that ours lacks and theirs did not create. */
function lostAnnotations(
  owner: Ref,
  ours: Project,
  theirs: Project,
  created: ReadonlySet<string>,
): Ref[] {
  if (owner.entity !== 'marking' && owner.entity !== 'arrow') return [];
  const have = projectIndex(ours).annotations;
  return (projectIndex(theirs).annotationsByMarking.get(owner.id) ?? [])
    .filter((a) => !have.has(a.id) && !created.has(`annotation:${a.id}`))
    .map((a) => ({ entity: 'annotation' as const, id: a.id }));
}

/** `theirs` without the entities of `set`: the base that makes their creations come out of `computeChanges`. */
function withoutRefs(theirs: Project, set: ReadonlyMap<string, Ref>): Project {
  const has = (entity: ChangeEntity, id: string) => set.has(`${entity}:${id}`);
  return {
    ...theirs,
    ...(theirs.styles === undefined
      ? {}
      : { styles: theirs.styles.filter((s) => !has('style', s.id)) }),
    ...(theirs.iconPacks === undefined
      ? {}
      : { iconPacks: theirs.iconPacks.filter((x) => !has('iconPack', x.id)) }),
    pages: theirs.pages.filter((g) => !has('page', g.id)),
    layers: theirs.layers.filter((l) => !has('layer', l.id)),
    containers: theirs.containers.filter((c) => !has('image', c.id)),
    markings: theirs.markings.filter((m) => !has('marking', m.id)),
    arrows: theirs.arrows.filter((a) => !has('arrow', a.id)),
    annotations: theirs.annotations.filter((a) => !has('annotation', a.id)),
  };
}

/** The creations of theirs' whole entities in `set`, as `computeChanges` writes a creation. */
function creationsOf(theirs: Project, set: ReadonlyMap<string, Ref>): Change[] {
  return computeChanges(withoutRefs(theirs, set), theirs).filter(
    (c) => c.kind === 'create' && set.has(ownKey(c)),
  );
}

/** What a creation cites that ours removed (the marking's parent is derived: the settle gives it again). */
function citedRemoved(
  c: Change,
  ours: OursIndex,
  theirs: Project,
  pageIds: ReadonlySet<string>,
): Ref[] {
  const parent = derivedParentKey(c, theirs);
  return toSideRefs(c)
    .filter((r) => r.strong && ours.removed.has(r.key))
    .filter((r) => r.key !== parent)
    .map((r) => resolveRef(r.key, theirs, pageIds))
    .filter((r): r is Ref => r !== null);
}

function resurrection(
  conflicting: readonly Change[],
  ours: OursIndex,
  oursProject: Project,
  theirs: Project,
  theirsChanges: readonly Change[],
): { creations: Change[]; replaced: ReadonlySet<string> } {
  const created = new Set(
    theirsChanges.filter((c) => c.kind === 'create').map((c) => ownKey(c)),
  );
  const set = new Map<string, Ref>();
  const pageIds: ReadonlySet<string> = new Set(theirs.pages.map((g) => g.id));
  let queue = neededRoots(conflicting, ours, theirs, pageIds);
  while (queue.length > 0) {
    const fresh = queue.filter((r) => !set.has(refKey(r)));
    for (const r of fresh) set.set(refKey(r), r);
    const more = fresh.flatMap((r) => lostAnnotations(r, oursProject, theirs, created));
    const cited = creationsOf(theirs, set).flatMap((c) =>
      citedRemoved(c, ours, theirs, pageIds),
    );
    queue = [...more, ...cited].filter((r) => !set.has(refKey(r)));
  }
  const replaced = new Set(set.keys());
  return { creations: set.size === 0 ? [] : creationsOf(theirs, set), replaced };
}

/** The conflicts as the proposal's changes, after the resurrection: the whole creations first, then what they do not replace. */
function withResurrection(
  conflicting: readonly Change[],
  ours: OursIndex,
  oursProject: Project,
  theirs: Project,
  theirsChanges: readonly Change[],
): Change[] {
  const back = resurrection(conflicting, ours, oursProject, theirs, theirsChanges);
  const rest = conflicting.filter(
    (c) => !(c.kind === 'update' && back.replaced.has(ownKey(c))),
  );
  return numbered(back.creations, rest);
}

/**
 * Without the driver's files, what the proposal would need a file for (a container creation the
 * resurrection brings back with its image, a library) is kept as ours, with what depends on it:
 * accepting a creation without its image would fail (`image-missing`).
 */
function withoutFileChanges(
  conflicts: readonly Change[],
  files: boolean,
): { conflicts: Change[]; kept: MergeKept[] } {
  const needing = files
    ? []
    : conflicts.filter(
        (c) =>
          changeImageFile(c) !== null ||
          (c.entity === 'specialization' && c.kind !== 'remove') ||
          (c.entity === 'iconPack' && c.kind === 'create'),
      );
  if (needing.length === 0) return { conflicts: [...conflicts], kept: [] };
  const out = new Set([
    ...needing.map((c) => c.id),
    ...dependentChanges(
      { changes: conflicts },
      needing.map((c) => c.id),
    ),
  ]);
  return {
    conflicts: numbered(
      [],
      conflicts.filter((c) => !out.has(c.id)),
    ),
    kept: conflicts.filter((c) => out.has(c.id)).map(keptOf),
  };
}

// Packs first (a style's value can cite an icon of one), then styles (an annotation cites one).
const CREATION_ORDER: readonly ChangeEntity[] = [
  'iconPack',
  'style',
  'page',
  'layer',
  'image',
  'marking',
  'arrow',
  'annotation',
];

/** The conflicts as the proposal's changes: the creations first, then the rest in theirs' order, ids `c1`…. */
function numbered(creations: readonly Change[], rest: readonly Change[]): Change[] {
  const rank = (c: Change) => CREATION_ORDER.indexOf(c.entity);
  const ordered = [...creations].sort((a, b) => rank(a) - rank(b));
  return [...ordered, ...rest].map((c, i) => ({ ...c, id: `c${i + 1}` }));
}

// ---------------------------------------------------------------------------
// What computeChanges does not compare (decision 4): three-way per whole entity

type Side = 'ours' | 'theirs' | 'kept';

function sameJson(a: unknown, b: unknown): boolean {
  const json = (x: unknown): JsonValue | undefined =>
    x === undefined ? undefined : toJson(x);
  return jsonEqual(json(a), json(b));
}

/** An item changed on one side takes that side; changed on both, differently, stays as ours and is kept. */
function threeWay(base: unknown, ours: unknown, theirs: unknown): Side {
  if (sameJson(ours, theirs)) return 'ours';
  if (sameJson(base, ours)) return 'theirs';
  return sameJson(base, theirs) ? 'ours' : 'kept';
}

interface Whole {
  readonly project: Project;
  /** Changed on both sides: stays as ours. */
  readonly kept: MergeKept[];
  /** Theirs' changes taken into the project (not applied when the merge falls back). */
  readonly taken: MergeKept[];
}

function mergeList<T>(
  patched: readonly T[],
  oursList: readonly T[],
  baseList: readonly T[],
  theirsList: readonly T[],
  idOf: (item: T) => string,
): { list: T[]; kept: string[]; taken: string[] } {
  const byId = (list: readonly T[]) => new Map(list.map((x) => [idOf(x), x] as const));
  const [inBase, inOurs, inTheirs, inPatched] = [
    baseList,
    oursList,
    theirsList,
    patched,
  ].map(byId) as [Map<string, T>, Map<string, T>, Map<string, T>, Map<string, T>];
  const ids = [...new Set([...patched, ...theirsList, ...baseList].map(idOf))];
  const chosen = new Map<string, T | undefined>();
  const kept: string[] = [];
  const taken: string[] = [];
  for (const id of ids) {
    const side = threeWay(inBase.get(id), inOurs.get(id), inTheirs.get(id));
    if (side === 'theirs') {
      chosen.set(id, inTheirs.get(id));
      taken.push(id);
    } else {
      chosen.set(id, inPatched.get(id));
      if (side === 'kept') kept.push(id);
    }
  }
  const order = [
    ...patched.map(idOf),
    ...theirsList.map(idOf).filter((id) => !inPatched.has(id)),
  ];
  const list = [...new Set(order)]
    .map((id) => chosen.get(id))
    .filter((x): x is T => x !== undefined);
  return { list, kept, taken };
}

const ARROW_FIELDS = [
  'from',
  'to',
  'fromSide',
  'toSide',
  'points',
  'style',
  'name',
  'locked',
] as const;

/** The own fields of an arrow that the three versions keep: theirs where only theirs changed. */
function mergeArrow(
  patched: Arrow,
  base: Arrow,
  ours: Arrow,
  theirs: Arrow,
  out: { kept: MergeKept[]; taken: MergeKept[] },
): Arrow {
  let next = patched;
  for (const field of ARROW_FIELDS) {
    const side = threeWay(base[field], ours[field], theirs[field]);
    const item: MergeKept = { entity: 'arrow', id: patched.id, field };
    if (side === 'theirs') {
      next = { ...next, [field]: theirs[field] };
      out.taken.push(item);
    } else if (side === 'kept') out.kept.push(item);
  }
  return next;
}

function mergeArrows(
  patched: Project,
  base: Project,
  ours: Project,
  theirs: Project,
  out: { kept: MergeKept[]; taken: MergeKept[] },
): Arrow[] {
  const [b, o, t] = [base, ours, theirs].map((p) => projectIndex(p).arrows);
  for (const [id, ab] of b ?? []) {
    const at = t?.get(id);
    if (o?.has(id) || !at) continue;
    for (const field of ARROW_FIELDS) {
      if (!sameJson(ab[field], at[field])) out.kept.push({ entity: 'arrow', id, field });
    }
  }
  return patched.arrows.map((a) => {
    const [ab, ao, at] = [b?.get(a.id), o?.get(a.id), t?.get(a.id)];
    return ab && ao && at ? mergeArrow(a, ab, ao, at, out) : a;
  });
}

/** The side's authorship: `created` from ours, else from theirs. */
function mergedCreated(ours: Authored | undefined, theirs: Authored | undefined) {
  return ours?.created ?? theirs?.created;
}

/** The later of two stamps (ours on a tie); a missing one loses. */
function laterStamp(
  ours: AuthorStamp | undefined,
  theirs: AuthorStamp | undefined,
): AuthorStamp | undefined {
  if (ours === undefined || theirs === undefined) return ours ?? theirs;
  return Date.parse(theirs.at) > Date.parse(ours.at) ? theirs : ours;
}

/** `edited` three-way; changed on both sides (differently), the later `at` wins, ours on a tie. */
function mergedEdited(
  base: Authored | undefined,
  ours: Authored | undefined,
  theirs: Authored | undefined,
): AuthorStamp | undefined {
  const side = threeWay(base?.edited, ours?.edited, theirs?.edited);
  if (side === 'theirs') return theirs?.edited;
  return side === 'ours' ? ours?.edited : laterStamp(ours?.edited, theirs?.edited);
}

/** `item` with `created` and `edited` set to the merged values; a key with no value is absent. */
function withAuthorship<T extends Authored>(
  item: T,
  created: AuthorStamp | undefined,
  edited: AuthorStamp | undefined,
): T {
  if (sameJson(item.created, created) && sameJson(item.edited, edited)) return item;
  const { created: _created, edited: _edited, ...rest } = item;
  void _created;
  void _edited;
  return {
    ...rest,
    ...(created === undefined ? {} : { created }),
    ...(edited === undefined ? {} : { edited }),
  } as T;
}

/**
 * The authorship pass (stage #4196, decision 15): each marking and arrow of the result takes `created` from ours, else
 * theirs, and `edited` three-way. It never conflicts and never reaches the merge proposal. Lists with nothing to change
 * keep their array.
 */
function mergeAuthorship<T extends Authored & { readonly id: string }>(
  list: readonly T[],
  indexOf: (p: Project) => ReadonlyMap<string, T> | undefined,
  versions: { base: Project; ours: Project; theirs: Project },
): readonly T[] {
  const [b, o, t] = [versions.base, versions.ours, versions.theirs].map(indexOf);
  let out: T[] | null = null;
  list.forEach((item, i) => {
    const [base, ours, theirs] = [b?.get(item.id), o?.get(item.id), t?.get(item.id)];
    const next = withAuthorship(
      item,
      mergedCreated(ours, theirs),
      mergedEdited(base, ours, theirs),
    );
    if (next === item) return;
    out ??= list.slice();
    out[i] = next;
  });
  return out ?? list;
}

/**
 * A container's `mirrorOf` (schema v36) is not among the compared fields: it is merged three-way here, like the
 * other container fields (a creation carries it in its value).
 */
function mergeMirrorLinks(
  containers: Project['containers'],
  versions: { base: Project; ours: Project; theirs: Project },
  out: { kept: MergeKept[]; taken: MergeKept[] },
): Project['containers'] {
  const [b, o, t] = [versions.base, versions.ours, versions.theirs].map(
    (p) => projectIndex(p).containers,
  );
  return containers.map((c) => {
    const [base, ours, theirs] = [b?.get(c.id), o?.get(c.id), t?.get(c.id)];
    if (!base || !ours || !theirs) return c;
    const side = threeWay(base.mirrorOf, ours.mirrorOf, theirs.mirrorOf);
    const item: MergeKept = { entity: 'image', id: c.id, field: 'mirrorOf' };
    if (side === 'kept') out.kept.push(item);
    if (side !== 'theirs') return c;
    out.taken.push(item);
    const { mirrorOf: _dropped, ...rest } = c;
    void _dropped;
    return theirs.mirrorOf === undefined ? rest : { ...rest, mirrorOf: theirs.mirrorOf };
  });
}

function mergeWhole(
  patched: Project,
  base: Project,
  ours: Project,
  theirs: Project,
): Whole {
  const kept: MergeKept[] = [];
  const taken: MergeKept[] = [];
  const asItem = (entity: MergeKept['entity'], id: string): MergeKept => ({
    entity,
    id,
    field: null,
  });
  const perspectives = mergeList<Perspective>(
    patched.perspectives,
    ours.perspectives,
    base.perspectives,
    theirs.perspectives,
    (x) => x.id,
  );
  const arrivals = mergeList<Arrival>(
    patched.arrivals,
    ours.arrivals,
    base.arrivals,
    theirs.arrivals,
    (x) => x.root,
  );
  kept.push(...perspectives.kept.map((id) => asItem('perspective', id)));
  taken.push(...perspectives.taken.map((id) => asItem('perspective', id)));
  kept.push(...arrivals.kept.map((id) => asItem('arrival', id)));
  taken.push(...arrivals.taken.map((id) => asItem('arrival', id)));
  const name = threeWay(base.project.name, ours.project.name, theirs.project.name);
  const nameItem: MergeKept = { entity: 'projectInfo', id: 'project', field: 'name' };
  if (name === 'kept') kept.push(nameItem);
  if (name === 'theirs') taken.push(nameItem);
  const arrows = mergeArrows(patched, base, ours, theirs, { kept, taken });
  const versions = { base, ours, theirs };
  const containers = mergeMirrorLinks(patched.containers, versions, { kept, taken });
  return {
    project: {
      ...patched,
      containers,
      markings: mergeAuthorship(
        patched.markings,
        (p) => projectIndex(p).markings,
        versions,
      ),
      project: {
        ...patched.project,
        name: name === 'theirs' ? theirs.project.name : patched.project.name,
      },
      perspectives: perspectives.list,
      arrivals: arrivals.list,
      arrows: mergeAuthorship(arrows, (p) => projectIndex(p).arrows, versions),
    },
    kept,
    taken,
  };
}

// ---------------------------------------------------------------------------
// Validity and fallback (decision 7)

const issueKey = (i: InvariantIssue): string =>
  `${i.code}|${i.entity}|${i.id}|${i.otherId ?? ''}`;

/** The merged project has an issue that ours does not already have. */
function breaksInvariants(merged: Project, ours: Project): boolean {
  const had = new Set(validateProject(ours).map(issueKey));
  return validateProject(merged).some((i) => !had.has(issueKey(i)));
}

/** Ours already has what the change proposes (the fallback does not carry it). */
function oursHas(ours: Project, c: Change): boolean {
  const current = currentValue(ours, c);
  if (c.kind === 'remove') return current === undefined;
  return current !== undefined && jsonEqual(current, c.to);
}

/** The merge revision and date (decision 11): the larger revision plus one, the later `updatedAt`. */
function stamped(p: Project, ours: Project, theirs: Project): Project {
  const later =
    Date.parse(theirs.project.updatedAt) > Date.parse(ours.project.updatedAt)
      ? theirs.project.updatedAt
      : ours.project.updatedAt;
  return {
    ...p,
    revision: Math.max(ours.revision, theirs.revision) + 1,
    project: { ...p.project, updatedAt: later },
  };
}

function uniqueKept(items: readonly MergeKept[]): MergeKept[] {
  const seen = new Set<string>();
  return items.filter((k) => {
    const key = keptKey(k);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * The fallback: the project is ours; every change of theirs that ours does not already have goes to
 * the proposal, as computed from the base. What the proposal cannot carry stays in `kept`.
 */
function fallbackResult(
  ours: Project,
  theirs: Project,
  theirsChanges: readonly Change[],
  plan: Plan,
  whole: Whole,
  index: OursIndex,
  files: boolean,
): MergeResult {
  const pending = theirsChanges.filter((c) => !oursHas(ours, c));
  const reviewable = pending.filter((c) => !unreviewable(c, files));
  const blocked = pending.filter((c) => unreviewable(c, files)).map(keptOf);
  const already = theirsChanges.length - pending.length;
  const keptKeys = new Set(plan.kept.map(keptKey));
  const conflicts = reviewable.filter((c) => !keptKeys.has(keptKey(keptOf(c))));
  const settled = withoutFileChanges(
    withResurrection(conflicts, index, ours, theirs, theirsChanges),
    files,
  );
  return {
    project: stamped(ours, ours, theirs),
    conflicts: settled.conflicts,
    kept: uniqueKept([
      ...plan.kept,
      ...blocked,
      ...settled.kept,
      ...whole.kept,
      ...whole.taken,
    ]),
    merged: already,
    fallback: true,
  };
}

// ---------------------------------------------------------------------------
// The merge

/**
 * What a side did to the base, as the merge units: the perspectives are not among them (a proposal compares
 * them from formatVersion 17, but the merge keeps them whole per entity, `mergeWhole`).
 */
function mergedChanges(base: Project, side: Project): Change[] {
  return computeChanges(base, side).filter((c) => c.entity !== 'perspective');
}

/**
 * Merges `ours` and `theirs`, two versions of the project that left `base`. All three must be the
 * same project (`project.id`); otherwise it is refused. See the file's header and decisions 1 to 9
 * of stage #3220.
 *
 * `options.files` (default `false`, stage #3231 decision 9): the caller can bring theirs' files
 * (the images and library files the proposal would need) into the proposal's folder. With it, a
 * conflicting container image and a library change are changes of the proposal; without it they,
 * and what depends on them, stay in `kept`.
 */
export function mergeProjects(
  base: Project,
  ours: Project,
  theirs: Project,
  options: { readonly files?: boolean } = {},
): MergeResult | MergeRefused {
  const files = options.files === true;
  if (base.project.id !== ours.project.id || ours.project.id !== theirs.project.id) {
    return { refused: 'different-projects' };
  }
  const oursChanges = mergedChanges(base, ours);
  const theirsChanges = mergedChanges(base, theirs);
  const index = indexOurs(oursChanges, base, ours);
  const plan = planChanges(theirsChanges, index, theirs, files);
  const patched = patchProject(ours, plan.merging);
  const whole = mergeWhole(patched.project, base, ours, theirs);
  const candidate = stamped(whole.project, ours, theirs);
  if (patched.problems.length > 0 || breaksInvariants(candidate, ours)) {
    return fallbackResult(ours, theirs, theirsChanges, plan, whole, index, files);
  }
  const settled = withoutFileChanges(
    withResurrection(plan.conflicting, index, ours, theirs, theirsChanges),
    files,
  );
  return {
    project: candidate,
    conflicts: settled.conflicts,
    kept: uniqueKept([...plan.kept, ...settled.kept, ...whole.kept]),
    // What `mergeWhole` took from theirs (a rename of the project, a perspective, an arrow field) counts too.
    merged: plan.merging.length + plan.already + whole.taken.length,
    fallback: false,
  };
}
