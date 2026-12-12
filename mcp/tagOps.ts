import {
  createTag,
  deleteTag,
  recolorTag,
  renameTag,
  setTagDescription,
  setTagIcon,
  tagUsage,
  type Project,
  type Tag,
} from '../src/model';
import { ToolError } from './errors';
import type { Operation } from './operations';

// The three tag operations of the batch (stage #5100, C2, decision 33): `create_tag`, `update_tag` and `delete_tag`.
// Each one is a pure function over the batch's copy of the project and applies the model's operation
// (`src/model/tags.ts`), so a rename to a name the set already has merges, as in the app.

/** What the batch resolves for these operations. */
export interface TagContext {
  /** The alias `$name` of a `create_tag` earlier in the batch: the id it created. */
  readonly alias: (name: string) => string;
}

export interface TagStep {
  readonly project: Project;
  readonly description: string;
  readonly created?: readonly { readonly kind: 'tag'; readonly id: string }[];
}

type TagOp = Extract<Operation, { op: 'create_tag' | 'update_tag' | 'delete_tag' }>;

/** Names of the operations this module applies. */
export const TAG_OPS: ReadonlySet<string> = new Set([
  'create_tag',
  'update_tag',
  'delete_tag',
]);

const quoted = (name: string) => `"${name}"`;

/**
 * The tag a text cites: an alias `$name` goes to the batch, an id of the project's tags is itself, and `set/name`
 * (the name without case) is the tag of that set; `unknown-tag` otherwise.
 */
export function resolveTag(p: Project, text: string, cx: TagContext): Tag {
  const key = text.trim();
  const tags = p.tags ?? [];
  const id = key.startsWith('$') ? cx.alias(key) : key;
  const byId = tags.find((t) => t.id === id);
  if (byId) return byId;
  const slash = key.indexOf('/');
  if (slash > 0) {
    const set = key.slice(0, slash);
    const name = key
      .slice(slash + 1)
      .trim()
      .toLowerCase();
    const named = tags.find((t) => t.set === set && t.name.toLowerCase() === name);
    if (named) return named;
  }
  throw new ToolError('unknown-tag', `the project has no tag ${quoted(text)}`, {
    tag: text,
    hint: 'see `tags` in get_project; a tag is cited by its id, as `set/name`, or by the alias of a `create_tag` earlier in the batch',
  });
}

function create(op: Extract<TagOp, { op: 'create_tag' }>, p: Project): TagStep {
  const id = crypto.randomUUID();
  const project = createTag(p, {
    id,
    set: op.set,
    name: op.name,
    ...(op.color === undefined ? {} : { color: op.color }),
    ...(op.icon === undefined ? {} : { icon: op.icon }),
    ...(op.description === undefined ? {} : { description: op.description }),
  });
  const made = (project.tags ?? []).find((t) => t.id === id)!;
  return {
    project,
    description: `Create the tag ${quoted(made.name)} in the set ${made.set}`,
    created: [{ kind: 'tag', id }],
  };
}

/** The look and description patch of `update_tag`, applied before a rename (a rename that merges drops the tag). */
function withLook(
  p: Project,
  tag: Tag,
  op: Extract<TagOp, { op: 'update_tag' }>,
): Project {
  let next = p;
  if (op.color !== undefined) next = recolorTag(next, tag.id, op.color);
  if (op.icon !== undefined) next = setTagIcon(next, tag.id, op.icon);
  if (op.description !== undefined)
    next = setTagDescription(next, tag.id, op.description);
  return next;
}

function update(
  op: Extract<TagOp, { op: 'update_tag' }>,
  p: Project,
  cx: TagContext,
): TagStep {
  const tag = resolveTag(p, op.tag, cx);
  const styled = withLook(p, tag, op);
  const project = op.name === undefined ? styled : renameTag(styled, tag.id, op.name);
  const merged =
    op.name !== undefined && !(project.tags ?? []).some((t) => t.id === tag.id);
  const changes = [
    ...(op.name === undefined
      ? []
      : [
          merged
            ? `merged into ${quoted(op.name.trim())}`
            : `name ${quoted(op.name.trim())}`,
        ]),
    ...(op.color === undefined ? [] : ['color']),
    ...(op.icon === undefined ? [] : ['icon']),
    ...(op.description === undefined ? [] : ['description']),
  ];
  return {
    project,
    description: `Change the tag ${quoted(tag.name)}: ${changes.join(', ') || 'nothing'}`,
  };
}

function remove(
  op: Extract<TagOp, { op: 'delete_tag' }>,
  p: Project,
  cx: TagContext,
): TagStep {
  const tag = resolveTag(p, op.tag, cx);
  const users = tagUsage(p, tag.id);
  return {
    project: deleteTag(p, tag.id),
    description: `Delete the tag ${quoted(tag.name)}${
      users === 0 ? '' : ` (removed from ${users} annotation${users === 1 ? '' : 's'})`
    }`,
  };
}

/** Applies one tag operation to the batch's project. */
export function applyTagOp(op: TagOp, p: Project, cx: TagContext): TagStep {
  switch (op.op) {
    case 'create_tag':
      return create(op, p);
    case 'update_tag':
      return update(op, p, cx);
    case 'delete_tag':
      return remove(op, p, cx);
  }
}
