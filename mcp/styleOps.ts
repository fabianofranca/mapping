import {
  applyStyle,
  createStyle,
  deleteStyle,
  detachStyle,
  ModelError,
  projectIndex,
  requireStyle,
  setColumnsList,
  updateStyle,
  type ColumnInput,
  type AnnotationTypeRef,
  type JsonValue,
  type Project,
  type Style,
  type TypedValues,
} from '../src/model';
import { ToolError } from './errors';
import { describeModelError, modelErrorMessage } from './modelErrors';
import type { Operation } from './operations';

// The three style operations of the batch (stage #4147, TS6, decision 26) and the `style` argument of the annotation
// operations. Each one is a pure function over the batch's copy of the project: the batch resolves what the agent cited
// (a type like the `type` of an annotation; a style by id or by the `as` alias of an earlier operation) and these
// functions apply the model's operation.

/** What the batch resolves for these operations. */
export interface StyleContext {
  /** The annotation type a text cites (`specId/typeId`, `typeId` or the type name). */
  readonly type: (text: string) => AnnotationTypeRef;
  /** The id of the style a text cites (an id, or an alias `$name` of a `create_style` earlier in the batch). */
  readonly style: (text: string) => string;
}

export interface StyleStep {
  readonly project: Project;
  readonly description: string;
  readonly created?: readonly { readonly kind: 'style'; readonly id: string }[];
}

type StyleOp = Extract<
  Operation,
  { op: 'create_style' | 'update_style' | 'delete_style' }
>;

/** Names of the operations this module applies. */
export const STYLE_OPS: ReadonlySet<string> = new Set([
  'create_style',
  'update_style',
  'delete_style',
]);

const quoted = (name: string) => `"${name}"`;

/**
 * The style a text cites: an alias `$name` goes to the batch (`alias`), anything else is a style id of the project;
 * `unknown-style` otherwise.
 */
export function resolveStyle(
  p: Project,
  text: string,
  alias: (name: string) => string,
): string {
  const key = text.trim();
  if (key.startsWith('$')) return alias(key);
  if (projectIndex(p).styles.has(key)) return key;
  throw new ToolError('unknown-style', `the project has no style ${quoted(text)}`, {
    style: text,
    hint: 'see `styles` in get_project, or create it with `create_style` (and `as`) earlier in the batch',
  });
}

/** The model's `style-name-taken` as the server's `duplicate-style-name`, keeping the explanation and the detail. */
function renamed(error: unknown): unknown {
  if (!(error instanceof ModelError) || error.code !== 'style-name-taken') return error;
  return new ToolError('duplicate-style-name', modelErrorMessage(error), {
    ...describeModelError(error),
  });
}

function guarded<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    throw renamed(error);
  }
}

/** The style's `columns` (stage #5100): each field's whole list, or `null` to drop it; a model refusal keeps its code. */
function setStyleColumns(
  p: Project,
  styleId: string,
  columns: Readonly<Record<string, readonly ColumnInput[] | null>> | undefined,
): Project {
  if (columns === undefined) return p;
  return guarded(() => {
    let next = p;
    for (const [key, list] of Object.entries(columns))
      next = setColumnsList(next, { styleId }, key, list);
    return next;
  });
}

function create(
  op: Extract<StyleOp, { op: 'create_style' }>,
  p: Project,
  cx: StyleContext,
): StyleStep {
  const type = cx.type(op.type);
  const id = crypto.randomUUID();
  const project = guarded(() =>
    createStyle(p, { id, type, name: op.name, values: (op.values ?? {}) as TypedValues }),
  );
  const withColumns = setStyleColumns(project, id, op.columns);
  const made = requireStyle(withColumns, id);
  return {
    project: withColumns,
    description: `Create the style ${quoted(made.name)} of type ${type.specId}/${type.typeId}`,
    created: [{ kind: 'style', id }],
  };
}

/** The style's values with the patch applied: a given key replaces or sets, a `null` removes it. */
function patched(
  style: Style,
  patch: Readonly<Record<string, JsonValue>>,
): Record<string, JsonValue> {
  const values: Record<string, JsonValue> = { ...style.values };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete values[key];
    else values[key] = value;
  }
  return values;
}

function update(
  op: Extract<StyleOp, { op: 'update_style' }>,
  p: Project,
  cx: StyleContext,
): StyleStep {
  const id = cx.style(op.style);
  const before = requireStyle(p, id);
  const changed = guarded(() =>
    updateStyle(p, id, {
      ...(op.name === undefined ? {} : { name: op.name }),
      ...(op.values === undefined ? {} : { values: patched(before, op.values) }),
    }),
  );
  const project = setStyleColumns(changed, id, op.columns);
  const changes = [
    ...(op.name === undefined ? [] : [`name ${quoted(op.name.trim())}`]),
    ...(op.values === undefined ? [] : [`fields ${Object.keys(op.values).join(', ')}`]),
    ...(op.columns === undefined
      ? []
      : [`columns ${Object.keys(op.columns).join(', ')}`]),
  ];
  return {
    project,
    description: `Change the style ${quoted(before.name)}: ${changes.join(', ') || 'nothing'}`,
  };
}

function remove(
  op: Extract<StyleOp, { op: 'delete_style' }>,
  p: Project,
  cx: StyleContext,
): StyleStep {
  const id = cx.style(op.style);
  const before = requireStyle(p, id);
  const users = projectIndex(p).usersByStyle.get(id)?.length ?? 0;
  return {
    project: deleteStyle(p, id),
    description: `Delete the style ${quoted(before.name)}${
      users === 0 ? '' : ` (${users} annotation${users === 1 ? '' : 's'} detached)`
    }`,
  };
}

/** Applies one style operation to the batch's project. */
export function applyStyleOp(op: StyleOp, p: Project, cx: StyleContext): StyleStep {
  switch (op.op) {
    case 'create_style':
      return create(op, p, cx);
    case 'update_style':
      return update(op, p, cx);
    case 'delete_style':
      return remove(op, p, cx);
  }
}

/**
 * The `style` argument of an annotation operation, applied after the annotation exists with its values: a style
 * text applies it (the linked fields it sets are cleared, so it wins over a value given in the same step), `null`
 * detaches (the style's linked values are written into the cleared fields), `undefined` changes nothing.
 * `change` is the text for the step's line (empty when nothing changed).
 */
export function withAnnotationStyle(
  p: Project,
  annotationId: string,
  style: string | null | undefined,
  cx: StyleContext,
): { project: Project; change: string } {
  if (style === undefined) return { project: p, change: '' };
  if (style === null)
    return { project: detachStyle(p, annotationId), change: 'no style' };
  const id = cx.style(style);
  return {
    project: applyStyle(p, annotationId, id),
    change: `style ${quoted(requireStyle(p, id).name)}`,
  };
}
