import { projectIndex, type Project } from '../src/model';
import { ToolError } from './errors';
import { findPerspective, perspectiveDetail } from './perspectives';
import type { Previewed } from './renderPreview';

// `get_perspective` over a batch or an open proposal (stage #2802, decision 9): the perspective as the
// previewed project would leave it. What the batch creates is cited by its `$alias` and comes back with
// `alias` and `provisional: true`; nothing is written.

type Json = Record<string, unknown>;

/** The id a `$alias` of the batch names, which must be a perspective. */
function perspectiveOfAlias(preview: Previewed, alias: string): string {
  const target = preview.aliases.get(alias);
  if (target === undefined) {
    throw new ToolError(
      'unknown-alias',
      `unknown alias: ${alias} (an alias names an item that the batch creates with "as"; the perspectives of a proposal are cited by id or name)`,
      { alias },
    );
  }
  if (target.kind !== 'perspective' || !('id' in target)) {
    throw new ToolError('wrong-kind', `the alias ${alias} is not a perspective`);
  }
  return target.id;
}

/** The alias the batch gave to a container or marking it creates, by id. */
function aliasOfRoot(preview: Previewed, id: string): string | undefined {
  for (const [alias, target] of preview.aliases) {
    if ('id' in target && target.id === id) return alias;
  }
  return undefined;
}

function aliasOfPerspective(preview: Previewed, id: string): string | undefined {
  for (const [alias, target] of preview.aliases) {
    if (target.kind === 'perspective' && 'id' in target && target.id === id) return alias;
  }
  return undefined;
}

/** The ids of the roots of the previewed project, by their reference in the response. */
function rootIdByRef(refs: Previewed['refs'], project: Project): Map<string, string> {
  const index = projectIndex(project);
  const found = new Map<string, string>();
  for (const id of index.containers.keys()) found.set(refs.ref('i', id), id);
  for (const id of index.markings.keys()) found.set(refs.ref('m', id), id);
  return found;
}

/** Marks the roots the batch creates: their `alias` and `provisional: true`. */
function markedRoots(preview: Previewed, roots: readonly Json[]): Json[] {
  const known = projectIndex(preview.before);
  const ids = rootIdByRef(preview.refs, preview.refs.project);
  return roots.map((root) => {
    const id = ids.get(String(root.ref));
    if (id === undefined) return root;
    const created = !known.containers.has(id) && !known.markings.has(id);
    const alias = created ? aliasOfRoot(preview, id) : undefined;
    return {
      ...root,
      ...(alias === undefined ? {} : { alias }),
      ...(created ? { provisional: true } : {}),
    };
  });
}

/** `get_perspective` of the previewed project: the perspective cited by id, name or `$alias`. */
export function previewedPerspective(
  preview: Previewed,
  query: string,
  page: string | undefined,
): Json {
  const wanted = query.trim();
  const project = preview.refs.project;
  const perspective = wanted.startsWith('$')
    ? findPerspective(project, perspectiveOfAlias(preview, wanted))
    : findPerspective(project, query);
  const detail = perspectiveDetail(preview.refs, perspective, page);
  const created = !preview.before.perspectives.some((x) => x.id === perspective.id);
  const alias = created ? aliasOfPerspective(preview, perspective.id) : undefined;
  return {
    ...detail,
    ...(alias === undefined ? {} : { alias }),
    ...(created ? { provisional: true } : {}),
    roots: markedRoots(preview, detail.roots as Json[]),
    preview: {
      ...(preview.proposal === undefined ? {} : { proposal: preview.proposal }),
      ...(preview.operations === undefined ? {} : { operations: preview.operations }),
      revision: preview.revision,
    },
  };
}
