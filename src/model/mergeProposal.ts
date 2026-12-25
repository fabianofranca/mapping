import { packageDirOf } from './libraryPackage';
import type { Project } from './types';
import type { MergeKept, MergeResult } from './projectMerge';
import {
  PROPOSAL_FORMAT,
  PROPOSAL_MERGE_FORMAT_VERSION,
  PROPOSAL_COLUMNS_TAGS_FORMAT_VERSION,
  PROPOSAL_FORMAT_VERSIONS,
  PROPOSAL_CHILD_LAYOUT_FORMAT_VERSION,
  PROPOSAL_WEIGHT_FILL_FORMAT_VERSION,
  PROPOSAL_MIRRORS_FORMAT_VERSION,
  PROPOSAL_LAYER_ICONS_FORMAT_VERSION,
  PROPOSAL_STYLES_FORMAT_VERSION,
  usesChildLayout,
  usesMirrors,
  usesWeightFill,
  type Change,
  type Proposal,
} from './proposal';
import { usesColumns } from './proposalColumns';
import { usesLayerIcons } from './proposalLayerIcons';
import { usesStyles } from './proposalStyles';
import { usesTags } from './proposalTags';

// The merge proposal (stage #3220, MG2, decisions 14 and 15): the proposal that the git merge
// driver writes with the conflicts of `mergeProjects`. Pure, without I/O: it runs in Node (the
// driver) and in the browser. It is an ordinary proposal plus the `merge` marker, written in the
// proposal `formatVersion` that carries it: 16, or 18 when a change carries a style, an icon pack or an
// annotation's `style` (18 includes the merge marker).

export interface MergeProposalArgs {
  /** Id of the proposal (folder name in `proposals/`). */
  readonly id: string;
  /** ISO 8601 creation date. */
  readonly createdAt: string;
}

/** What a kept item says in the description: the entity, its id and the field the merge left as ours. */
function keptLine(k: MergeKept): string {
  const entity = k.entity === 'projectInfo' ? 'project info' : k.entity;
  const field = k.field === null ? '' : ` (field ${k.field})`;
  return `Kept as ours, not reviewable here: ${entity} ${k.id}${field}`;
}

/** 25 with a mirror container, 24 with a weight fill, 23 with a child's own layout, 22 with a layer icon (it includes the earlier ones), 20 with custom columns or tags, 18 with styles, else 16: the least version that can carry the conflicts. */
function mergeVersionFor(
  conflicts: readonly Change[],
): (typeof PROPOSAL_FORMAT_VERSIONS)[number] {
  if (usesMirrors(conflicts)) return PROPOSAL_MIRRORS_FORMAT_VERSION;
  if (usesWeightFill(conflicts)) return PROPOSAL_WEIGHT_FILL_FORMAT_VERSION;
  if (usesChildLayout(conflicts)) return PROPOSAL_CHILD_LAYOUT_FORMAT_VERSION;
  if (usesLayerIcons(conflicts)) return PROPOSAL_LAYER_ICONS_FORMAT_VERSION;
  if (usesColumns(conflicts) || usesTags(conflicts))
    return PROPOSAL_COLUMNS_TAGS_FORMAT_VERSION;
  return usesStyles(conflicts)
    ? PROPOSAL_STYLES_FORMAT_VERSION
    : PROPOSAL_MERGE_FORMAT_VERSION;
}

/**
 * The merge proposal of a merge with conflicts: `baseRevision` is the merged project's revision, the changes
 * are the conflicts (ids `c1`…), `operations` is empty and `merge.kept` lists what stayed as ours. The
 * description lists the kept items in plain English, one per line (`null` with none).
 */
export function buildMergeProposal(
  result: Pick<MergeResult, 'project' | 'conflicts' | 'kept'>,
  args: MergeProposalArgs,
): Proposal {
  const lines = result.kept.map(keptLine);
  return {
    format: PROPOSAL_FORMAT,
    formatVersion: mergeVersionFor(result.conflicts),
    id: args.id,
    title: `Merge of mapping.json: ${result.conflicts.length} conflicting changes`,
    description: lines.length === 0 ? null : lines.join('\n'),
    origin: 'git merge',
    author: null,
    createdAt: args.createdAt,
    baseRevision: result.project.revision,
    supersedes: null,
    status: 'open',
    revision: 0,
    operations: [],
    changes: result.conflicts,
    decisions: {},
    notes: [],
    applied: {},
    merge: {
      kept: result.kept.map((k) => ({ entity: k.entity, id: k.id, field: k.field })),
    },
  };
}

/** The three versions git hands a merge, as projects. */
export type MergeSides = Record<'base' | 'ours' | 'theirs', Project>;

/** `merge-<yyyyMMdd-HHmmss>-<suffix>` (UTC): with a 4-hex suffix it matches `PROPOSAL_ID_RE`. */
export function mergeProposalId(now: Date, suffix: string): string {
  const stamp = now.toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
  return `merge-${stamp}-${suffix}`;
}

/** `images/<stem>-<id>.<ext>`: the name theirs' image has inside the proposal (and, once accepted, in the project). */
export function copiedImageName(file: string, containerId: string): string {
  const trimmed = file.replace(/\/+$/, '');
  const base = trimmed.slice(trimmed.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  // A leading dot (`.hidden`) is not an extension; neither is `..`.
  const ext = dot > 0 && base !== '..' ? base.slice(dot) : '';
  return `images/${base.slice(0, base.length - ext.length)}-${containerId}${ext}`;
}

/** The package folders (`specs/<folder>`) of the library changes that carry files. */
export function packageFoldersOf(conflicts: readonly Change[]): string[] {
  const folders = new Set<string>();
  for (const c of conflicts) {
    if (c.entity !== 'specialization' || c.kind === 'remove') continue;
    const file = (c.to as { file?: unknown } | null)?.file;
    const folder = typeof file === 'string' ? packageDirOf(file) : null;
    if (folder !== null) folders.add(folder);
  }
  return [...folders];
}

/** Does the merge keep something a proposal could carry if theirs' files came with it? */
export const wantsFiles = (result: Pick<MergeResult, 'kept'>): boolean =>
  result.kept.some(
    (k) =>
      k.entity === 'specialization' || k.entity === 'image' || k.entity === 'iconPack',
  );

/**
 * A pack whose file one side could not give is unknown on every side: with content on the others it would show as
 * "every icon removed" on that one, a bogus change (and a bogus conflict) the merge must not make.
 */
export function withAgreedPacks(sides: MergeSides): MergeSides {
  const unknown = new Set<string>();
  for (const project of Object.values(sides)) {
    for (const pack of project.iconPacks ?? [])
      if (pack.icons === null) unknown.add(pack.id);
  }
  if (unknown.size === 0) return sides;
  const blank = (project: Project): Project => ({
    ...project,
    iconPacks: project.iconPacks?.map((pack) =>
      unknown.has(pack.id) ? { ...pack, icons: null } : pack,
    ),
  });
  return {
    base: blank(sides.base),
    ours: blank(sides.ours),
    theirs: blank(sides.theirs),
  };
}
