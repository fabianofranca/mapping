import {
  MAX_TREE_DEPTH,
  MAX_TREE_NODES,
  projectIndex,
  readTrees,
  type IntentNode,
  type TreeEntry,
} from '../src/model';
import { ToolError } from './errors';
import { builtinFontBook, measurerFor } from './image/textMeasurer';
import { resolveItem, type Refs } from './items';
import type { Roots } from './paths';
import {
  containerOrMarkingOf,
  drawableMarking,
  hasPreview,
  openPreview,
  previewFields,
  type OpenArgs,
} from './renderPreview';
import { mirrorOfField } from './mirrorViews';

// `get_tree` (stage #3590, phase IT3; `docs/TREE-FORMAT.md`, "Reading a tree"): the trees of a container, of a
// materialized marking or of an observation marking, each as the `create_tree` entry that creates it again, with
// what the tree does not carry. The reading is the model's (`readTrees`); this file picks the target (with the
// preview rules of `get_perspective`) and writes the response.

export interface TreeArgs extends OpenArgs {
  readonly ref: string;
  /** Each node path's marking reference, in every entry. */
  readonly refs?: boolean | undefined;
  /** Each node of `tree` carries `ref`, the marking reference `update_tree` takes. */
  readonly nodeRefs?: boolean | undefined;
}

/** What stops the entry from being created again as one tree: more nodes or more levels than a tree holds. */
function limitWarning(entry: TreeEntry): string | null {
  const warnings: string[] = [];
  if (entry.nodes > MAX_TREE_NODES) {
    warnings.push(
      `the tree has ${entry.nodes} nodes: split it into trees of at most ${MAX_TREE_NODES.toLocaleString('en-US')} nodes to create it again`,
    );
  }
  if (entry.levels > MAX_TREE_DEPTH) {
    warnings.push(
      `the tree has ${entry.levels} levels: a tree has at most ${MAX_TREE_DEPTH}, so split it into trees of its own (each with \`inside\`) to create it again`,
    );
  }
  return warnings.length === 0 ? null : warnings.join('; ');
}

/** The tree with `ref` on each node, from the entry's node paths (`tree`, `tree.children[0]`, ...). */
function treeWithRefs(refs: Refs, entry: TreeEntry): IntentNode {
  const walk = (node: IntentNode, path: string): IntentNode => ({
    ...node,
    ref: refs.ref('m', entry.paths[path]!),
    ...(node.children === undefined
      ? {}
      : { children: node.children.map((c, i) => walk(c, `${path}.children[${i}]`)) }),
  });
  return walk(entry.tree, 'tree');
}

function entryView(refs: Refs, entry: TreeEntry, withRefs: boolean, nodeRefs: boolean) {
  const omitted = entry.omitted.map((o) => ({
    reason: o.reason,
    ref: refs.ref('m', o.markingId),
    ...(o.node === undefined ? {} : { node: o.node }),
    ...(o.keys === undefined ? {} : { keys: o.keys }),
  }));
  return {
    root: refs.ref('m', entry.rootId),
    container: refs.ref('i', entry.containerId),
    ...(entry.at === undefined ? {} : { at: entry.at }),
    ...(entry.inside === undefined ? {} : { inside: refs.ref('m', entry.inside) }),
    nodes: entry.nodes,
    tree: nodeRefs ? treeWithRefs(refs, entry) : entry.tree,
    omitted,
    ...(entry.omittedMore > 0 ? { omittedMore: entry.omittedMore } : {}),
    ...(withRefs
      ? {
          refs: Object.fromEntries(
            Object.entries(entry.paths).map(([path, id]) => [path, refs.ref('m', id)]),
          ),
        }
      : {}),
    ...(limitWarning(entry) === null ? {} : { warning: limitWarning(entry) }),
  };
}

/** The `ref` of a read that names a container or a marking: its kind, id and the preview fields of the response. */
async function openTarget(
  roots: Roots,
  now: () => number,
  args: TreeArgs,
): Promise<{
  refs: Refs;
  kind: 'i' | 'm';
  id: string;
  extra: Record<string, unknown>;
}> {
  if (hasPreview(args)) {
    const preview = await openPreview(roots, now, args);
    const { kind, target } = containerOrMarkingOf(preview, args.ref);
    return {
      refs: preview.refs,
      kind,
      id: target.id,
      extra: {
        ...previewFields(preview, target, kind),
        ...(preview.warning === undefined ? {} : { warning: preview.warning }),
      },
    };
  }
  const item = await resolveItem(roots, args.ref, args.project);
  if (item.kind !== 'i' && item.kind !== 'm') {
    throw new ToolError(
      'wrong-kind',
      'the reference is not to a container or a marking: a tree lives in a container',
      { kind: item.kind },
    );
  }
  return { refs: item.refs, kind: item.kind, id: item.id, extra: {} };
}

export async function treeResponse(
  roots: Roots,
  now: () => number,
  args: TreeArgs,
): Promise<Record<string, unknown>> {
  const { refs, kind, id, extra } = await openTarget(roots, now, args);
  const project = refs.project;
  const containerId =
    kind === 'i' ? id : drawableMarking(refs, id, args.ref).containerId!;
  if (kind === 'i' && !projectIndex(project).containers.has(id)) {
    throw new ToolError('not-found', `container not found: ${args.ref}`);
  }
  const entries = readTrees(
    project,
    {
      catalog: refs.loaded.catalog,
      measurer: measurerFor(refs.loaded.fonts ?? builtinFontBook()),
      annotationRef: (annotationId) => refs.ref('a', annotationId),
      people: refs.loaded.people,
    },
    { kind: kind === 'i' ? 'container' : 'marking', id },
  );
  return {
    ...mirrorOfField(refs, containerId),
    container: refs.ref('i', containerId),
    trees: entries.map((entry) =>
      entryView(refs, entry, args.refs === true, args.nodeRefs === true),
    ),
    ...extra,
  };
}
