import type {
  ComponentFile,
  ComponentNodeTemplate,
  ResolvedComponentField,
} from './components/componentFormat';
import {
  componentNodeIds,
  componentNodes,
  exprCandidates,
  findComponentCycles,
  resolvedFields,
  tableChain,
} from './components/nesting';
import { tokenAxes } from './components/tokens';
import { componentSlots } from './components/slots';
import type { LibraryIssue } from './library';
import { libraryIssue } from './libraryIssue';
import { memberAt } from './libraryRows';
import type { Spec, SpecAnnotationType, SpecField } from './spec';

// Level 2 of the `component` node (formatVersion 4, `components/nesting.ts`): the inner type
// exists and has a component that can be drawn from a node, `values` match the inner type's
// fields and the nodes do not draw each other in a cycle. Pure; `library.ts` calls it per type.
//
// Where each problem is (inside the component file that holds the node, `<node>` being the node's
// path): problems of the type and the cycles at `<node>.id`; those of one key at
// `<node>.values.<key>`; the missing required field at `<node>.values` (where it should be given).

/** What the check needs from the package: the types, their valid components and the cycles. */
export interface NestingEnv {
  readonly types: ReadonlyMap<string, SpecAnnotationType>;
  /** The valid parsed component of a type, if it has one. */
  readonly componentOf: (typeId: string) => ComponentFile | undefined;
  /** The cycles of the nesting graph (`findComponentCycles`), each starting at its smallest id. */
  readonly cycles: readonly (readonly string[])[];
  /** The axes of the specialization's `tokens` (`axes`, or `modes` as the axis `mode`) and their entries. */
  readonly axes: ReadonlyMap<string, readonly string[]>;
}

/** The nesting environment of a specialization: its types and the cycles between their components. */
export function nestingEnv(
  spec: Spec,
  validComponent: (type: SpecAnnotationType) => ComponentFile | undefined,
): NestingEnv {
  const types = new Map<string, SpecAnnotationType>();
  for (const layer of spec.layers)
    for (const type of layer.annotationTypes) types.set(type.id, type);
  const componentOf = (typeId: string): ComponentFile | undefined => {
    const type = types.get(typeId);
    return type === undefined ? undefined : validComponent(type);
  };
  const graph = new Map<string, string[]>();
  for (const [id, type] of types) {
    const component = componentOf(id);
    if (component === undefined) continue;
    const fields = resolvedFields(type.fields);
    graph.set(
      id,
      componentNodes(component.template).flatMap(
        (ref) => componentNodeIds(ref.node, fields, ref.tables).ids,
      ),
    );
  }
  return {
    types,
    componentOf,
    cycles: findComponentCycles(graph),
    axes: tokenAxes(spec.tokens),
  };
}

/** The level 2 problems of every `component` node of `component` (the component of the type `type`, in `file`). */
export function componentNodeIssues(
  env: NestingEnv,
  type: SpecAnnotationType,
  file: string,
  component: ComponentFile,
): LibraryIssue[] {
  const out: LibraryIssue[] = [];
  const nodes = componentNodes(component.template);
  const fields = resolvedFields(type.fields);
  for (const { path, node, tables } of nodes) {
    const { ids, open } = componentNodeIds(node, fields, tables);
    if (open)
      out.push(libraryIssue('error', file, `${path}.id`, 'library.componentNodeIdOpen'));
    out.push(...candidateIssues(env, type, file, path, node, ids, tables));
    out.push(...drawingModeIssues(env, fields, file, path, node, tables));
  }
  out.push(...cycleIssues(env, file, type.id, fields, nodes));
  return out;
}

/**
 * Every candidate of a node gets the errors a literal `id` gets (decision 2 of #3132); `values` is
 * checked against the ones that can be drawn (decision 3).
 */
function candidateIssues(
  env: NestingEnv,
  type: SpecAnnotationType,
  file: string,
  path: string,
  node: ComponentNodeTemplate,
  ids: readonly string[],
  tables: readonly string[],
): LibraryIssue[] {
  const out: LibraryIssue[] = [];
  const drawable: SpecAnnotationType[] = [];
  let unknown = false;
  for (const id of ids) {
    const inner = env.types.get(id);
    if (inner === undefined) {
      unknown = true;
      out.push(
        libraryIssue('error', file, `${path}.id`, 'library.componentNodeTypeMissing', {
          typeId: id,
        }),
      );
      continue;
    }
    const rootCause = innerTypeIssues(env, inner, file, path);
    out.push(...rootCause);
    // A type that cannot be drawn is the whole problem: its fields would only add noise.
    if (rootCause.length === 0) drawable.push(inner);
    else unknown = true;
  }
  const known = ids.flatMap((id) => env.types.get(id) ?? []);
  const scope = { file, path, several: ids.length > 1, unknown };
  out.push(...valuesIssues(feedsOf(type, tables), known, drawable, node, scope));
  return out;
}

/**
 * The three errors of a `drawingMode` (decision 4 of #3438), at `<node>.drawingMode.<axis>`: an axis the
 * tokens do not declare (a library without `tokens` declares none), an entry the axis does not have (once per
 * candidate) and a value that is not a closed list of entries (the form of the instance swap `id`).
 */
function drawingModeIssues(
  env: NestingEnv,
  fields: readonly ResolvedComponentField[],
  file: string,
  path: string,
  node: ComponentNodeTemplate,
  tables: readonly string[],
): LibraryIssue[] {
  const out: LibraryIssue[] = [];
  for (const [axis, expr] of Object.entries(node.drawingMode ?? {})) {
    const at = `${path}.drawingMode.${axis}`;
    const entries = env.axes.get(axis);
    if (entries === undefined) {
      out.push(libraryIssue('error', file, at, 'library.drawingModeAxis', { axis }));
      continue;
    }
    const { ids, open } = exprCandidates(expr, fields, tables);
    if (open) out.push(libraryIssue('error', file, at, 'library.drawingModeOpen'));
    for (const entry of ids)
      if (!entries.includes(entry))
        out.push(
          libraryIssue('error', file, at, 'library.drawingModeEntry', { axis, entry }),
        );
  }
  return out;
}

/** The inner type has a component and it is one a node can draw (no slot, no `screen`). */
function innerTypeIssues(
  env: NestingEnv,
  inner: SpecAnnotationType,
  file: string,
  path: string,
): LibraryIssue[] {
  const at = `${path}.id`;
  const params = { typeId: inner.id };
  if (inner.component === undefined)
    return [libraryIssue('error', file, at, 'library.componentNodeNoComponent', params)];
  const drawn = env.componentOf(inner.id);
  // A component that is missing or invalid is already a level 1 problem of its own file.
  if (drawn === undefined) return [];
  if (componentSlots(drawn).length > 0)
    return [libraryIssue('error', file, at, 'library.componentNodeSlot', params)];
  if (drawn.screen !== undefined)
    return [libraryIssue('error', file, at, 'library.componentNodeScreen', params)];
  return [];
}

/** Where a node's `values` are checked, and what is known about its candidates. */
interface ValuesScope {
  readonly file: string;
  readonly path: string;
  /** More than one candidate: the messages that name the type. */
  readonly several: boolean;
  /** A candidate is missing or cannot be drawn: its fields are unknown. */
  readonly unknown: boolean;
}

/**
 * `values` against the candidates' fields: known keys (a key is a field of at least one candidate),
 * the required ones of each drawable candidate, enum options, `table` and `ref`. `known` are the
 * candidates that exist; `drawable` the ones that can be drawn (the only ones whose values and
 * required fields are checked). Each problem of a key is reported once, with the first candidate
 * in document order that has it.
 */
function valuesIssues(
  feeds: Feeds,
  known: readonly SpecAnnotationType[],
  drawable: readonly SpecAnnotationType[],
  node: ComponentNodeTemplate,
  scope: ValuesScope,
): LibraryIssue[] {
  const out: LibraryIssue[] = [];
  const values = node.values ?? {};
  for (const [key, value] of Object.entries(values)) {
    const at = `${scope.path}.values.${key}`;
    const owners = known.filter((inner) => inner.fields.some((f) => f.key === key));
    if (owners.length === 0) {
      if (!scope.unknown && known.length > 0)
        out.push(noFieldIssue(known, key, scope.file, at));
      continue;
    }
    const problem = firstValueIssue(feeds, drawable, owners, key, value, scope.file, at);
    if (problem !== undefined) out.push(problem);
  }
  for (const inner of drawable) out.push(...requiredIssues(inner, values, scope));
  return out;
}

/** The key is a field of no candidate: today's message for one candidate, the "no type" one for several. */
function noFieldIssue(
  known: readonly SpecAnnotationType[],
  key: string,
  file: string,
  at: string,
): LibraryIssue {
  const [only] = known;
  return known.length === 1 && only !== undefined
    ? libraryIssue('error', file, at, 'library.componentNodeNoField', {
        typeId: only.id,
        key,
      })
    : libraryIssue('error', file, at, 'library.componentNodeNoFieldAny', { key });
}

/** The first problem of `value` for the key among the drawable candidates that have it. */
function firstValueIssue(
  feeds: Feeds,
  drawable: readonly SpecAnnotationType[],
  owners: readonly SpecAnnotationType[],
  key: string,
  value: unknown,
  file: string,
  at: string,
): LibraryIssue | undefined {
  for (const inner of owners) {
    if (!drawable.includes(inner)) continue;
    const field = inner.fields.find((f) => f.key === key) as SpecField;
    const problem = valueIssue(feeds, field, value, file, at);
    if (problem !== undefined) return problem;
  }
  return undefined;
}

/** The required fields of a candidate that `values` does not give (a `ref` field cannot be given, so it is not required). */
function requiredIssues(
  inner: SpecAnnotationType,
  values: Readonly<Record<string, unknown>>,
  scope: ValuesScope,
): LibraryIssue[] {
  return inner.fields
    .filter(
      (field) =>
        field.required === true &&
        field.type !== 'ref' &&
        !Object.hasOwn(values, field.key),
    )
    .map((field) =>
      scope.several
        ? libraryIssue(
            'error',
            scope.file,
            `${scope.path}.values`,
            'library.componentNodeRequiredOf',
            {
              typeId: inner.id,
              key: field.key,
            },
          )
        : libraryIssue(
            'error',
            scope.file,
            `${scope.path}.values`,
            'library.componentNodeRequired',
            {
              key: field.key,
            },
          ),
    );
}

/** The problem of one value for its field, if any. */
function valueIssue(
  feeds: Feeds,
  field: SpecField,
  value: unknown,
  file: string,
  at: string,
): LibraryIssue | undefined {
  if (field.type === 'ref')
    return libraryIssue('error', file, at, 'library.componentNodeRef', {
      key: field.key,
    });
  if (field.type === 'table')
    return fieldRefOk(feeds.table, value)
      ? undefined
      : libraryIssue('error', file, at, 'library.componentNodeTable', { key: field.key });
  if (field.type === 'object')
    return fieldRefOk(feeds.object, value)
      ? undefined
      : libraryIssue('error', file, at, 'library.componentNodeObject', {
          key: field.key,
        });
  if (field.type === 'enum' && isLiteral(value) && !field.options.includes(String(value)))
    return libraryIssue('error', file, at, 'library.componentNodeNotOption', {
      value: String(value),
      key: field.key,
    });
  return undefined;
}

function isLiteral(value: unknown): value is string | number | boolean {
  return (
    typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
  );
}

/** What a `table` or an `object` field of the inner component can be fed from: does the name give one of that kind? */
interface Feeds {
  readonly table: (name: string) => boolean;
  readonly object: (name: string) => boolean;
}

/** A row column of that kind: a table has `columns`, an object has `fields` (set by `resolvedColumns` only for these). */
function columnGives(
  column: { readonly columns?: unknown; readonly fields?: unknown },
  type: 'table' | 'object',
): boolean {
  return type === 'table' ? column.columns !== undefined : column.fields !== undefined;
}

/**
 * What a `table` field of the inner component can be fed from (decision 21 of #4119): a `table` field of the outer
 * type or, inside a `repeat`, a `table` column of the nearest enclosing row that has a column of that name. An `object`
 * field is fed the same way (decision 23 of #4557), by a (dotted) path to an `object` of the outer type; a path may
 * also reach a table inside an object. A path that starts at a column of an enclosing row cannot be followed (the
 * columns carry no inner fields), so it is accepted.
 */
function feedsOf(outer: SpecAnnotationType, tables: readonly string[]): Feeds {
  const chain = tableChain(resolvedFields(outer.fields), tables);
  const of = (type: 'table' | 'object') => (name: string) => {
    const [root = '', ...rest] = name.split('.');
    for (const columns of [...chain].reverse()) {
      const column = columns.find((candidate) => candidate.key === root);
      if (column !== undefined) return rest.length > 0 || columnGives(column, type);
    }
    const start = outer.fields.find((field) => field.key === root);
    return start !== undefined && memberAt(start, rest)?.type === type;
  };
  return { table: of('table'), object: of('object') };
}

/** A `table` or `object` field takes exactly `{ "$field": "<a name that gives one of that kind>" }`. */
function fieldRefOk(feeds: (name: string) => boolean, value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  const ref = (value as Record<string, unknown>).$field;
  return keys.length === 1 && typeof ref === 'string' && feeds(ref);
}

/** The cycles that start at this type, each once, at the node that draws the cycle's next type. */
function cycleIssues(
  env: NestingEnv,
  file: string,
  typeId: string,
  fields: readonly ResolvedComponentField[],
  nodes: readonly {
    path: string;
    node: ComponentNodeTemplate;
    tables: readonly string[];
  }[],
): LibraryIssue[] {
  const out: LibraryIssue[] = [];
  for (const cycle of env.cycles) {
    if (cycle[0] !== typeId) continue;
    const next = cycle[1];
    if (next === undefined) continue;
    const at = nodes.find((ref) =>
      componentNodeIds(ref.node, fields, ref.tables).ids.includes(next),
    );
    if (at === undefined) continue;
    out.push(
      libraryIssue('error', file, `${at.path}.id`, 'library.componentNodeCycle', {
        cycle: cycle.join(' → '),
      }),
    );
  }
  return out;
}
