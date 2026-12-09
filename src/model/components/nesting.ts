import type {
  ComponentFile,
  ComponentNodeTemplate,
  ResolvedComponent,
  ResolvedComponentColumn,
  ResolvedComponentField,
  TemplateNode,
} from './componentFormat';

// Nesting of `component` nodes (formatVersion 4): where they are in a template and which types
// end up drawing themselves. Pure; no DOM. The walk and the cycle detection serve the library
// validator (level 2); `attachResolvedComponents` serves the loaders (decision 8 of #2093).

/** A `component` node of a template and its path (`template.children[0]`). */
export interface ComponentNodeRef {
  readonly path: string;
  readonly node: ComponentNodeTemplate;
  /** The `table` fields of the `repeat`s around the node, outermost first (their columns shadow the fields). */
  readonly tables: readonly string[];
}

/**
 * The `component` nodes of a template, in document order, with their paths: through the frames'
 * `children`, the `repeat`'s `template` and a slot's `fallback` (same notation as the rest of the
 * format: `template.children[0]`, `…template`, `…fallback`).
 */
export function componentNodes(
  node: TemplateNode,
  path = 'template',
  out: ComponentNodeRef[] = [],
  tables: readonly string[] = [],
): ComponentNodeRef[] {
  if (node.type === 'component') out.push({ path, node, tables });
  for (const [child, at, inside] of nestedNodes(node, path, tables))
    componentNodes(child, at, out, inside);
  return out;
}

/** A `frame` that pins a drawing mode, with its path (`template`, `template.children[0]`, `…template`, `…fallback`). */
export interface PinnedFrameRef {
  readonly path: string;
  readonly drawingMode: Readonly<Record<string, unknown>>;
}

/** Every `frame` of the tree with a `drawingMode` (the root, a child, a `repeat`'s `template`, a slot's `fallback`). */
export function pinnedFrames(
  node: TemplateNode,
  path = 'template',
  out: PinnedFrameRef[] = [],
): PinnedFrameRef[] {
  if (node.type === 'frame' && node.drawingMode !== undefined)
    out.push({ path, drawingMode: node.drawingMode });
  for (const [child, at] of nestedNodes(node, path, [])) pinnedFrames(child, at, out);
  return out;
}

/** The nodes a node holds, with their paths and the tables of the `repeat`s around them. */
function nestedNodes(
  node: TemplateNode,
  path: string,
  tables: readonly string[],
): [TemplateNode, string, readonly string[]][] {
  if (node.type === 'frame')
    return (node.children ?? []).map((child, i) => [
      child,
      `${path}.children[${i}]`,
      tables,
    ]);
  if (node.type === 'repeat')
    return [
      [
        node.template,
        `${path}.template`,
        node.field === undefined ? tables : [...tables, node.field],
      ],
    ];
  if (node.type === 'slot' && node.fallback !== undefined)
    return [[node.fallback, `${path}.fallback`, tables]];
  return [];
}

/** The types a node's `id` can draw (its literal leaves and the options of the `enum` it cites), and whether the form is a closed list. */
export interface ComponentNodeIds {
  /** The candidates in document order, without repeats. */
  readonly ids: readonly string[];
  /** The `id` is not one of the closed forms (`componentNodeIdOpen` at level 2). */
  readonly open: boolean;
}

type IdExpr = Record<string, unknown>;

const isIdExpr = (value: unknown): value is IdExpr =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The options of the `enum` that `key` names for an `id`: the innermost column of the `repeat`s
 * around the node (it shadows the fields), else a top-level field. `undefined` when it is not an enum.
 */
function enumOptionsOf(
  key: string,
  fields: readonly ResolvedComponentField[],
  tables: readonly string[],
): readonly string[] | undefined {
  const [head = key, ...rest] = key.split('.');
  for (const columns of [...tableChain(fields, tables)].reverse()) {
    const column = columns.find((candidate) => candidate.key === head);
    if (column !== undefined)
      return rest.length === 0 ? column.options : optionsAt(column.fields, rest);
  }
  const field = fields.find((candidate) => candidate.key === head);
  if (field === undefined) return undefined;
  if (rest.length === 0) return field.type === 'enum' ? field.options : undefined;
  return optionsAt(field.fields, rest);
}

/** The options of the `enum` at `path` below an object's inner fields; `undefined` when the path is not one. */
function optionsAt(
  fields: readonly ResolvedComponentField[] | undefined,
  path: readonly string[],
): readonly string[] | undefined {
  const [head, ...rest] = path;
  const field = fields?.find((candidate) => candidate.key === head);
  if (field === undefined) return undefined;
  if (rest.length === 0) return field.type === 'enum' ? field.options : undefined;
  return optionsAt(field.fields, rest);
}

/**
 * The columns of the table a `repeat` names (`items`, or a path through objects: `filters.chips`): the nearest
 * enclosing row's column of the first step (innermost first), else a top-level field; the rest walks the objects.
 */
function tableColumns(
  name: string,
  fields: readonly ResolvedComponentField[],
  chain: readonly (readonly ResolvedComponentColumn[])[],
): readonly ResolvedComponentColumn[] | undefined {
  const [head = name, ...rest] = name.split('.');
  for (const outer of [...chain].reverse()) {
    const column = outer.find((candidate) => candidate.key === head);
    if (column === undefined) continue;
    // A column of that name that is not a table does not stop the search: outer rows and top-level fields follow.
    const found = rest.length === 0 ? column.columns : tableIn(column.fields, rest);
    if (found !== undefined) return found;
  }
  const field = fields.find((candidate) => candidate.key === head);
  if (field === undefined) return undefined;
  return rest.length === 0 && field.type === 'table'
    ? field.columns
    : tableIn(field.fields, rest);
}

/** The columns of the table at `path` below an object's inner fields. */
function tableIn(
  fields: readonly ResolvedComponentField[] | undefined,
  path: readonly string[],
): readonly ResolvedComponentColumn[] | undefined {
  const [head, ...rest] = path;
  const field = fields?.find((candidate) => candidate.key === head);
  if (field === undefined) return undefined;
  if (rest.length === 0) return field.type === 'table' ? field.columns : undefined;
  return tableIn(field.fields, rest);
}

/**
 * The columns of each `repeat` around a node, outermost first. A `repeat`'s `field` is a `table` column of
 * the nearest enclosing row that has it (innermost first), else a top-level `table` field (decision 20 of #4119);
 * one that is neither has no columns.
 */
export function tableChain(
  fields: readonly ResolvedComponentField[],
  tables: readonly string[],
): readonly (readonly ResolvedComponentColumn[])[] {
  const chain: (readonly ResolvedComponentColumn[])[] = [];
  for (const name of tables) {
    chain.push(tableColumns(name, fields, chain) ?? []);
  }
  return chain;
}

/** What an `id` expression is resolved against: the outer fields and the tables around the node. */
interface IdScope {
  readonly fields: readonly ResolvedComponentField[];
  readonly tables: readonly string[];
  readonly out: string[];
}

/** An `id` result that is a literal: a type id (a candidate), or empty (`null`, `""`). `false` for anything else. */
function collectLiteral(expr: unknown, scope: IdScope): boolean {
  if (expr === null || expr === '') return true;
  if (typeof expr !== 'string') return false;
  scope.out.push(expr);
  return true;
}

/** `{ $field }`: the options of the `enum` it names, then the literal `default`. */
function collectField(expr: IdExpr, scope: IdScope): boolean {
  const options =
    typeof expr.$field === 'string'
      ? enumOptionsOf(expr.$field, scope.fields, scope.tables)
      : undefined;
  if (options === undefined) return false;
  scope.out.push(...options);
  return expr.default === undefined || collectIds(expr.default, scope);
}

/** `{ $switch }`: the literal results of its cases and `default`. */
function collectSwitch(expr: IdExpr, scope: IdScope): boolean {
  const cases = isIdExpr(expr.cases) ? Object.values(expr.cases) : [];
  return [...cases, expr.default].every(
    (result) => result === undefined || collectLiteral(result, scope),
  );
}

/** One node of an `id` expression: its candidates go to `scope.out`; `false` when the form is not a closed list. */
function collectIds(expr: unknown, scope: IdScope): boolean {
  if (!isIdExpr(expr)) return collectLiteral(expr, scope);
  const ops = Object.keys(expr).filter((key) => key.startsWith('$'));
  const op = ops.length === 1 ? ops[0] : undefined;
  if (op === '$field') return collectField(expr, scope);
  if (op === '$switch') return collectSwitch(expr, scope);
  if (op === '$if')
    return [expr.then, expr.else].every(
      (result) => result === undefined || collectIds(result, scope),
    );
  return false;
}

/**
 * The candidates of a `component` node (instance swap, decisions 1 and 2 of #3132): the types its
 * `id` can draw, in document order and without repeats. A literal `id` has one. `fields` are the
 * outer type's resolved fields; `tables` are the `table` fields of the `repeat`s around the node.
 */
export function componentNodeIds(
  node: ComponentNodeTemplate,
  fields: readonly ResolvedComponentField[] = [],
  tables: readonly string[] = [],
): ComponentNodeIds {
  return exprCandidates(node.id, fields, tables);
}

/**
 * The literal results an expression can give (the shared collector of the `id` and of a `drawingMode` entry,
 * decision 2 of #3438): a literal, the options of the `enum` a `$field` cites (and its `default`), the results
 * of a `$switch` and of a `$if`. `open` when the expression is not one of those closed forms.
 */
export function exprCandidates(
  expr: unknown,
  fields: readonly ResolvedComponentField[] = [],
  tables: readonly string[] = [],
): ComponentNodeIds {
  const out: string[] = [];
  const closed = collectIds(expr, { fields, tables, out });
  return { ids: [...new Set(out)], open: !closed };
}

/** Most cycles listed by the enumeration, and steps it may take (a dense group must not blow up). */
const MAX_CYCLES = 1000;
const DEFAULT_BUDGET = 100_000;

type Graph = ReadonlyMap<string, readonly string[]>;

/** The distinct successors of `id` that are nodes of the graph, sorted. */
function successors(graph: Graph, id: string): string[] {
  return [...new Set(graph.get(id) ?? [])].sort();
}

/**
 * Strongly connected components (Tarjan, iterative): node id → component number. Only the nodes
 * that are keys of the graph are visited; an id with no entry has no outgoing edges.
 */
function components(graph: Graph): Map<string, number> {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const result = new Map<string, number>();
  let counter = 0;
  let count = 0;
  for (const root of [...graph.keys()].sort()) {
    if (index.has(root)) continue;
    const work: { id: string; next: string[]; at: number }[] = [];
    const open = (id: string): void => {
      index.set(id, counter);
      low.set(id, counter++);
      stack.push(id);
      onStack.add(id);
      work.push({ id, next: successors(graph, id), at: 0 });
    };
    open(root);
    while (work.length > 0) {
      const frame = work[work.length - 1] as (typeof work)[number];
      const to = frame.next[frame.at++];
      if (to !== undefined) {
        if (!index.has(to)) open(to);
        else if (onStack.has(to))
          low.set(
            frame.id,
            Math.min(low.get(frame.id) as number, index.get(to) as number),
          );
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent !== undefined)
        low.set(
          parent.id,
          Math.min(low.get(parent.id) as number, low.get(frame.id) as number),
        );
      if (low.get(frame.id) !== index.get(frame.id)) continue;
      let member: string | undefined;
      do {
        member = stack.pop() as string;
        onStack.delete(member);
        result.set(member, count);
      } while (member !== frame.id);
      count++;
    }
  }
  return result;
}

/** The cycle written starting at its smallest id and closing on it. */
function canonical(nodes: readonly string[]): string[] {
  const first = nodes.reduce(
    (best, id, i) => (id < (nodes[best] as string) ? i : best),
    0,
  );
  const rotated = [...nodes.slice(first), ...nodes.slice(0, first)];
  return [...rotated, rotated[0] as string];
}

/** The shortest cycle through `start` inside its component (breadth first), canonical. */
function shortestCycle(
  graph: Graph,
  start: string,
  inside: (id: string) => boolean,
): string[] {
  const before = new Map<string, string>();
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    const from = queue[head] as string;
    for (const to of successors(graph, from)) {
      if (!inside(to)) continue;
      if (to === start) {
        const path = [from];
        while (path[0] !== start) path.unshift(before.get(path[0] as string) as string);
        return canonical(path);
      }
      if (before.has(to)) continue;
      before.set(to, from);
      queue.push(to);
    }
  }
  return [start, start];
}

/**
 * The cycles of the nesting graph (type id → ids of the types its `component` nodes draw): the
 * simple cycle starts at its smallest id and closes on it (`['a', 'b', 'a']`; a type that nests
 * itself is `['a', 'a']`). Sorted, so the output is deterministic. Only the strongly connected
 * groups with a cycle are searched, so an acyclic graph costs nothing however dense it is. The
 * enumeration of simple cycles has a step `budget`; when it runs out, every node that lies on a
 * cycle still gets one (its shortest), so no cyclic type goes unreported.
 */
export function findComponentCycles(
  graph: Graph,
  budget: number = DEFAULT_BUDGET,
): string[][] {
  const group = components(graph);
  const size = new Map<number, number>();
  for (const g of group.values()) size.set(g, (size.get(g) ?? 0) + 1);
  const cyclic = (id: string): boolean =>
    (size.get(group.get(id) as number) as number) > 1 ||
    successors(graph, id).includes(id);
  const found = new Map<string, string[]>();
  let steps = 0;
  for (const start of [...graph.keys()].sort().filter(cyclic)) {
    const here = group.get(start);
    const path = [start];
    const walk = (from: string): void => {
      for (const to of successors(graph, from)) {
        if (steps++ >= budget || found.size >= MAX_CYCLES) return;
        if (to === start) found.set([...path, start].join('\u0000'), [...path, start]);
        else if (to > start && group.get(to) === here && !path.includes(to)) {
          path.push(to);
          walk(to);
          path.pop();
        }
      }
    };
    walk(start);
  }
  const covered = new Set([...found.values()].flat());
  for (const id of [...graph.keys()].sort().filter(cyclic)) {
    if (covered.has(id)) continue;
    const cycle = shortestCycle(graph, id, (to) => group.get(to) === group.get(id));
    found.set(cycle.join('\u0000'), cycle);
    for (const member of cycle) covered.add(member);
  }
  return [...found.values()].sort(compareCycles);
}

function compareCycles(a: readonly string[], b: readonly string[]): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i] as string;
    const y = b[i] as string;
    if (x !== y) return x < y ? -1 : 1;
  }
  return a.length - b.length;
}

/**
 * The components of a specialization with `resolvedComponents` attached (decision 8 of #2093): for
 * each type that has `component` nodes, the inner components they draw (type id → the inner
 * component, itself resolved, with its type's fields). A type in a nesting cycle gets no entry in
 * anyone's table, so the node that draws it is unavailable (`component not available`); the types
 * outside the cycles resolve normally. A type without nodes keeps its own object; a type with
 * them comes out as a new one, so the drawing caches (which compare components by identity)
 * redraw it when an inner file changes. `fieldsOf` gives a type's fields (`undefined` = unknown type).
 */
export function attachResolvedComponents(
  components: ReadonlyMap<string, ComponentFile>,
  fieldsOf: (typeId: string) => readonly ResolvedComponentField[] | undefined,
): Map<string, ComponentFile> {
  const refs = new Map<string, string[]>();
  for (const [id, component] of components) {
    const fields = fieldsOf(id) ?? [];
    refs.set(id, [
      ...new Set(
        componentNodes(component.template).flatMap(
          (ref) => componentNodeIds(ref.node, fields, ref.tables).ids,
        ),
      ),
    ]);
  }
  const cyclic = new Set(findComponentCycles(refs).flat());
  const resolved = new Map<string, ComponentFile>();
  const resolve = (id: string): ComponentFile => {
    const known = resolved.get(id);
    if (known !== undefined) return known;
    const own = components.get(id) as ComponentFile;
    const table: Record<string, ResolvedComponent> = {};
    for (const ref of refs.get(id) ?? []) {
      const fields = fieldsOf(ref);
      if (!components.has(ref) || cyclic.has(ref) || fields === undefined) continue;
      table[ref] = { component: resolve(ref), fields };
    }
    const done: ComponentFile =
      Object.keys(table).length === 0 ? own : { ...own, resolvedComponents: table };
    resolved.set(id, done);
    return done;
  };
  for (const id of components.keys()) resolve(id);
  return resolved;
}

/** A column as the spec or the library declares it (a `table` column carries its own `columns`). */
interface DeclaredColumn {
  readonly key: string;
  readonly type: string;
  readonly options?: readonly string[];
  readonly columns?: readonly DeclaredColumn[];
  readonly fields?: readonly DeclaredField[];
}

/** An inner field of an `object` as the spec or the library declares it. */
interface DeclaredField extends DeclaredColumn {
  readonly type: ResolvedComponentField['type'];
  readonly required?: boolean;
  readonly default?: unknown;
}

/** The columns of a `table` as a `component` node needs them: the `enum` options and, for a `table` column, its own columns. */
function resolvedColumns(columns: readonly DeclaredColumn[]): ResolvedComponentColumn[] {
  return columns.map((column) => ({
    key: column.key,
    ...(column.type === 'enum' && column.options !== undefined
      ? { options: column.options }
      : {}),
    ...(column.type === 'table' && column.columns !== undefined
      ? { columns: resolvedColumns(column.columns) }
      : {}),
    ...(column.type === 'object' && column.fields !== undefined
      ? { fields: resolvedFields(column.fields) }
      : {}),
  }));
}

/** The fields of an annotation type as a `component` node needs them (`SpecField` and the library's `FieldDef` both fit). */
export function resolvedFields(
  fields: readonly {
    readonly key: string;
    readonly type: ResolvedComponentField['type'];
    readonly required?: boolean;
    readonly default?: unknown;
    readonly options?: readonly string[];
    readonly columns?: readonly DeclaredColumn[];
    readonly fields?: readonly DeclaredField[];
  }[],
): ResolvedComponentField[] {
  return fields.map((field) => ({
    key: field.key,
    type: field.type,
    required: field.required === true,
    ...(typeof field.default === 'string' || typeof field.default === 'number'
      ? { default: field.default }
      : {}),
    ...(field.type === 'enum' && field.options !== undefined
      ? { options: field.options }
      : {}),
    ...(field.type === 'table' && field.columns !== undefined
      ? { columns: resolvedColumns(field.columns) }
      : {}),
    ...(field.type === 'object' && field.fields !== undefined
      ? { fields: resolvedFields(field.fields) }
      : {}),
  }));
}
