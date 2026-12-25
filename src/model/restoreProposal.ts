import { followOriginals } from './mirrorIndex';
import { fileNameKey, uniqueImageFile } from './containers';
import { isRecord } from './isRecord';
import { packageDirOf } from './libraryPackage';
import {
  type Proposal,
  proposalIconPackPath,
  proposalImagePath,
  proposalPackageDir,
} from './proposal';
import { createdIconPackFile } from './proposalStyles';
import type { CatalogOptions } from './proposalApply';
import { buildProposal } from './proposalChanges';
import { changeImageFile } from './proposalView';
import { updateSpecialization } from './specializations';
import type { Layer, Project, ProjectContainer, ProjectSpecialization } from './types';

// The restore proposal (stage #3229, GR1, decision 4): the proposal whose changes take the open
// project (`current`) back to the project at a commit (`snapshot`). Pure: the app's glue
// (`src/store/proposalActions.ts`, `src/store/historyRestore.ts`) reads the commit and writes the
// files; this builds the proposal and says which files to copy into `proposals/<id>/`.
//
// Five steps, in order: libraries (never rolled back, decision 3), images (the same path is the
// same file; a taken name is renamed; an unreadable file keeps the current one), the name and the
// arrivals (not restored), the diff, the copies.

/** The commit a restore comes from. */
export interface RestoreCommit {
  /** The full hash (40 hex digits). */
  readonly hash: string;
  readonly subject: string;
  readonly author: string | null;
  /** ISO 8601: when the commit was authored. */
  readonly date: string;
}

/** A file to copy into the proposal: its path in the commit and where it goes in the project. */
export interface RestoreCopy {
  /** The path from the project folder's root, in the commit (`images/a.webp`, `specs/m3/m3.spec.json`). */
  readonly from: string;
  /** `proposals/<id>/<path>`: the path inside the proposal, already renamed when a name was taken. */
  readonly to: string;
}

export interface RestoreInput extends CatalogOptions {
  /** The open project as committed (the base of the proposal). */
  readonly current: Project;
  /** The project at the commit (`loadProject` over the git snapshot, with every schema migration). */
  readonly snapshot: Project;
  readonly commit: RestoreCommit;
  /** Paths in `images/` (`images/a.webp`) that the folder or the session holds now, cited or not. */
  readonly taken: ReadonlySet<string>;
  /** Paths of the commit's images that cannot be read (a Git LFS pointer without its object, a missing blob). */
  readonly unreadable: ReadonlySet<string>;
  /** Every file of the commit under `specs/`, as paths from the project folder's root. */
  readonly specFiles: readonly string[];
  /** `restore-<7-hex>` or a free variant of it. */
  readonly id: string;
  readonly author: string | null;
  /** ISO 8601: `createdAt`. */
  readonly now: string;
  /** The proposal's title (`Restore <7-hex> · <subject>`, written in the language of the app). */
  readonly title: string;
  /** The description, given the unreadable images it lists (written in the language of the app). */
  readonly describe: (unreadable: readonly string[]) => string;
}

export type RestoreBuild =
  /** The commit equals the open project: nothing to restore. */
  | { readonly kind: 'empty' }
  | {
      readonly kind: 'proposal';
      readonly proposal: Proposal;
      readonly copies: readonly RestoreCopy[];
      /** The images the description lists. */
      readonly unreadable: readonly string[];
    };

/** The short hash that names the proposal (`restore-<7-hex>`, `git <7-hex>`). */
export function restoreShortHash(hash: string): string {
  return hash.slice(0, 7);
}

/** The layers of `snapshot` that come from `specId`, renamed to the ids the current project gave them. */
function matchLayerIds(snapshot: Project, current: Project, specId: string): Project {
  const key = (l: Layer) =>
    l.spec?.specId === specId ? `${l.spec.specId}\u0000${l.spec.layerId}` : null;
  const nowByKey = new Map<string, Layer>();
  for (const layer of current.layers) {
    const k = key(layer);
    if (k !== null) nowByKey.set(k, layer);
  }
  const ids = new Set(snapshot.layers.map((l) => l.id));
  const renames = new Map<string, string>();
  for (const layer of snapshot.layers) {
    const k = key(layer);
    const target = k === null ? undefined : nowByKey.get(k);
    if (target === undefined || target.id === layer.id) continue;
    // An id another layer of the snapshot holds would merge two layers: leave that one alone.
    if (ids.has(target.id)) continue;
    renames.set(layer.id, target.id);
  }
  if (renames.size === 0) return snapshot;
  return {
    ...snapshot,
    layers: snapshot.layers.map((l) =>
      renames.has(l.id) ? { ...l, id: renames.get(l.id) as string } : l,
    ),
    annotations: snapshot.annotations.map((a) =>
      renames.has(a.layerId) ? { ...a, layerId: renames.get(a.layerId) as string } : a,
    ),
  };
}

/** Raises the snapshot's older copy of a library to the current one (the migrations the library declares). */
function raiseLibrary(
  snapshot: Project,
  current: Project,
  now: ProjectSpecialization,
): Project {
  let raised = snapshot;
  if (now.spec !== null) {
    try {
      raised = updateSpecialization(snapshot, now.spec);
    } catch {
      // `spec-missing-migrations` (a break without a declared migration): the entry is replaced
      // below and the annotations stay as they were; what no longer fits shows as pending items.
      raised = snapshot;
    }
  }
  const replaced: Project = {
    ...raised,
    specializations: raised.specializations.map((s) => (s.id === now.id ? now : s)),
  };
  return matchLayerIds(replaced, current, now.id);
}

/**
 * Step 1 (decision 3): a library present in both with an older version at the commit is migrated
 * to the current one and never rolled back. The other cases (only in the commit, only now, a newer
 * one at the commit) are the diff's: a create, a remove, an update.
 */
function alignLibraries(current: Project, snapshot: Project): Project {
  const now = new Map(current.specializations.map((s) => [s.id, s]));
  let next = snapshot;
  for (const entry of snapshot.specializations) {
    const found = now.get(entry.id);
    if (found === undefined || entry.version >= found.version) continue;
    next = raiseLibrary(next, current, found);
  }
  return next;
}

interface ImagePlan {
  readonly project: Project;
  /** Renamed file (`images/a-2.webp`) → its path in the commit (`images/a.webp`). */
  readonly renamed: ReadonlyMap<string, string>;
  /** The unreadable images the proposal lists, in container order. */
  readonly listed: readonly string[];
}

const IMAGES_PREFIX = 'images/';

/** Step 2: what each container of the snapshot cites, as the current project can take it. */
function alignImages(
  current: Project,
  snapshot: Project,
  input: RestoreInput,
): ImagePlan {
  const cited = new Set<string>();
  for (const c of current.containers) if (c.file !== null) cited.add(fileNameKey(c.file));
  const takenKeys = new Set([...input.taken].map(fileNameKey));
  const currentById = new Map(current.containers.map((c) => [c.id, c]));
  // Names a rename must not pick: what is taken, and every name the commit itself uses.
  const reserved = new Set(input.taken);
  for (const c of snapshot.containers) if (c.file !== null) reserved.add(c.file);
  const renamed = new Map<string, string>();
  const listed: string[] = [];

  const resolve = (c: ProjectContainer): ProjectContainer => {
    const file = c.file;
    if (file === null) return c;
    const key = fileNameKey(file);
    // The same path cited now and at the commit is the same file: no comparison of content.
    if (cited.has(key)) return c;
    if (input.unreadable.has(file)) {
      listed.push(file);
      // The container keeps the current image whole: its file and the size that file has.
      const now = currentById.get(c.id);
      return now === undefined
        ? { ...c, file: null }
        : { ...c, file: now.file, width: now.width, height: now.height };
    }
    if (!takenKeys.has(key)) return c;
    const free = uniqueImageFile(
      current,
      file.startsWith(IMAGES_PREFIX) ? file.slice(IMAGES_PREFIX.length) : file,
      reserved,
    );
    reserved.add(free);
    renamed.set(free, file);
    return { ...c, file: free };
  };

  return {
    // An original that keeps its current size carries its mirrors (v36).
    project: followOriginals({
      ...snapshot,
      containers: snapshot.containers.map(resolve),
    }),
    renamed,
    listed,
  };
}

/** `specs/<folder>` of the specialization that a change creates or updates, when it is a package. */
function packageDirOfChange(change: Proposal['changes'][number]): string | null {
  if (change.entity !== 'specialization' || change.kind === 'remove') return null;
  const file = isRecord(change.to) ? change.to.file : undefined;
  return typeof file === 'string' ? packageDirOf(file) : null;
}

/**
 * `icons/<id>.json` of an icon pack the change creates, when the commit has the file (the pack came with its
 * icons: a file the commit could not read leaves `icons: null` and nothing to copy).
 */
function packFileOfChange(change: Proposal['changes'][number]): string | null {
  if (!isRecord(change.to) || !isRecord(change.to.icons)) return null;
  return createdIconPackFile(change);
}

/** The files one change needs next to the proposal: its image, the files of its package, the file of its icon pack. */
function copiesOfChange(
  proposal: Proposal,
  change: Proposal['changes'][number],
  cited: ReadonlySet<string>,
  plan: ImagePlan,
  specFiles: readonly string[],
): RestoreCopy[] {
  const copies: RestoreCopy[] = [];
  const file = changeImageFile(change);
  if (file !== null && !cited.has(fileNameKey(file))) {
    copies.push({
      from: plan.renamed.get(file) ?? file,
      to: proposalImagePath(proposal.id, file),
    });
  }
  const pack = packFileOfChange(change);
  if (pack !== null)
    copies.push({ from: pack, to: proposalIconPackPath(proposal.id, pack) });
  const dir = packageDirOfChange(change);
  if (dir === null) return copies;
  const prefix = `${dir}/`;
  for (const path of specFiles) {
    if (!path.startsWith(prefix)) continue;
    copies.push({
      from: path,
      to: `${proposalPackageDir(proposal.id, dir)}/${path.slice(prefix.length)}`,
    });
  }
  return copies;
}

/** Step 5: the files the proposal needs next to it. */
function copiesOf(
  proposal: Proposal,
  current: Project,
  plan: ImagePlan,
  specFiles: readonly string[],
): RestoreCopy[] {
  const cited = new Set<string>();
  for (const c of current.containers) if (c.file !== null) cited.add(fileNameKey(c.file));
  const copies = new Map<string, RestoreCopy>();
  for (const change of proposal.changes) {
    for (const copy of copiesOfChange(proposal, change, cited, plan, specFiles)) {
      if (!copies.has(copy.to)) copies.set(copy.to, copy);
    }
  }
  return [...copies.values()];
}

/**
 * The proposal that takes `current` back to `snapshot`, with the files to copy, or `empty` when
 * they are the same. The project name and the arrivals are not restored (decision 4, step 3): they
 * take the current values, so they never show up as a change.
 */
export function buildRestoreProposal(input: RestoreInput): RestoreBuild {
  const { current, commit } = input;
  const catalog: CatalogOptions =
    input.catalog === undefined
      ? {}
      : { catalog: input.catalog, ...(input.people && { people: input.people }) };
  const libraries = alignLibraries(current, input.snapshot);
  const plan = alignImages(current, libraries, input);
  const prepared: Project = {
    ...plan.project,
    project: { ...plan.project.project, name: current.project.name },
    arrivals: current.arrivals,
  };
  const proposal = buildProposal(
    current,
    prepared,
    {
      id: input.id,
      title: input.title,
      description: input.describe(plan.listed),
      origin: `git ${restoreShortHash(commit.hash)}`,
      author: input.author,
      createdAt: input.now,
    },
    catalog,
  );
  if (proposal.changes.length === 0) return { kind: 'empty' };
  return {
    kind: 'proposal',
    proposal,
    copies: copiesOf(proposal, current, plan, input.specFiles),
    unreadable: plan.listed,
  };
}
