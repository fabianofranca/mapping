import { containerBackgroundColor } from './containerBackground';
import { fail } from './errors';
import type { SpecFileFormat } from './fileFormats';
import type { FileFormatScope } from './fileFormatScope';
import {
  FORMAT_PLUGIN_CONTRACT,
  type FormatInput,
  type FormatInputAnchor,
  type FormatInputAnnotation,
  type FormatInputArrow,
  type FormatInputContainer,
  type FormatInputMarking,
  type FormatInputRow,
  type FormatInputSlot,
  type FormatInputTarget,
} from './formatPlugin';
import {
  formatRef,
  normalizeId,
  shortCode,
  shortCodesFor,
  type ItemKind,
} from './itemRef';
import { projectIndex } from './projectIndex';
import { formatAnyRef, type RowPathStep } from './refGrammar';
import { rowAddress, rowCodesOf, tableShapeOfField } from './rowAddress';
import { isRecord, parseRefValue, tableRows } from './refs';
import { findSpecType } from './specLookup';
import { resolvedPlain, resolvedValues } from './styleResolve';
import type { Spec, SpecColumn, SpecField, SpecTableColumn } from './spec';
import type {
  Annotation,
  Arrow,
  JsonValue,
  Marking,
  MarkingAnchor,
  Project,
  ProjectContainer,
  RefValue,
  TableRow,
} from './types';

// The projection a format plugin receives (stage #1923, decision 13): a stable, versioned view of
// the project in the shape of the MCP answers, not the raw `mapping.json`. Pure and deterministic:
// the same project gives the same JSON, in the order of the project. Only what belongs to the
// format's own specialization enters. No browser APIs.

/**
 * The drawings the caller already has (`ComponentDrawings` fits): per marking, its slots and the
 * slot each child sits in. Without them no marking has a `slot`.
 */
export type FormatSlotDrawings = ReadonlyMap<
  string,
  {
    readonly slots: readonly FormatInputSlot[];
    readonly slotOf: ReadonlyMap<string, string | null>;
  }
>;

export interface FormatInputOptions {
  /** Name of the project's folder: the project segment of every reference. */
  readonly projectName: string;
  /** Scope `container`: id of the container the call is about. Scopes `project` and `marking` ignore it. */
  readonly target?: string;
  /**
   * Scope `marking` (`formatVersion` 37): id of the marking the call is about; the projection is that marking and
   * its descendants. Scopes `project` and `container` ignore it.
   */
  readonly marking?: string;
  /**
   * Scope `container` without a `target`, or scope `marking` without a `marking`: the projection is the whole
   * project's, with `target` null (a `parse` that creates what it reads, as the SDUI screen does). `generate`
   * never asks.
   */
  readonly targetOptional?: boolean;
  readonly drawings?: FormatSlotDrawings;
}

interface FoundFormat {
  readonly spec: Spec;
  readonly format: SpecFileFormat;
}

/** The declared format `<specId>/<formatId>` of an applied specialization; `not-found` otherwise. */
function findFileFormat(project: Project, ref: string): FoundFormat {
  const cut = ref.indexOf('/');
  const specId = cut < 0 ? '' : ref.slice(0, cut);
  const formatId = cut < 0 ? '' : ref.slice(cut + 1);
  const spec = projectIndex(project).specializations.get(specId)?.spec ?? null;
  const format = spec?.fileFormats?.find((f) => f.id === formatId);
  if (!spec || !format) return fail('not-found', `file format ${ref}`);
  return { spec, format };
}

/** The container of the scope `container` call: required and existing. */
function requireTarget(project: Project, target: string | undefined): string {
  if (target === undefined) {
    return fail('invalid-value', 'the format has scope container: it needs a container');
  }
  return projectIndex(project).containers.has(target)
    ? target
    : fail('not-found', `container ${target}`);
}

/** The marking of the scope `marking` call: required and existing (an arrow is not one). */
function requireMarking(project: Project, marking: string | undefined): Marking {
  if (marking === undefined) {
    return fail('invalid-value', 'the format has scope marking: it needs a marking');
  }
  return (
    projectIndex(project).markings.get(marking) ?? fail('not-found', `marking ${marking}`)
  );
}

/** The marking and all its descendants (ids), walked iteratively and bounded by the number of markings. */
function subtreeOf(project: Project, root: string): ReadonlySet<string> {
  const { children, markings } = projectIndex(project);
  const found = new Set<string>([root]);
  const queue = [root];
  for (let at = 0; at < queue.length && found.size <= markings.size; at++) {
    for (const child of children.get(queue[at]!) ?? []) {
      if (found.has(child.id)) continue;
      found.add(child.id);
      queue.push(child.id);
    }
  }
  return found;
}

/** Does the host (a marking, or an arrow that lives where it starts) belong to the subtree? */
function hostInSubtree(
  project: Project,
  subtree: ReadonlySet<string>,
  host: string,
): boolean {
  if (subtree.has(host)) return true;
  const arrow = projectIndex(project).arrows.get(host);
  return arrow !== undefined && subtree.has(arrow.from);
}

/** What a call sees: its annotations, the containers it lists (`null`: those of its markings) and its target. */
interface Selection {
  readonly annotations: readonly Annotation[];
  readonly containers: ReadonlySet<string | null> | null;
  readonly target:
    | { readonly container: string; readonly marking?: undefined }
    | { readonly container: string | null; readonly marking: string }
    | null;
}

function containerSelection(
  project: Project,
  specId: string,
  options: FormatInputOptions,
): Selection {
  const needsTarget = options.target !== undefined || options.targetOptional !== true;
  const container = needsTarget ? requireTarget(project, options.target) : null;
  return {
    annotations: includedAnnotations(project, specId, container),
    containers: container === null ? null : new Set([container]),
    target: container === null ? null : { container },
  };
}

function markingSelection(
  project: Project,
  specId: string,
  options: FormatInputOptions,
): Selection {
  const optional = options.marking === undefined && options.targetOptional === true;
  if (optional)
    return {
      annotations: includedAnnotations(project, specId, null),
      containers: null,
      target: null,
    };
  const root = requireMarking(project, options.marking);
  const subtree = subtreeOf(project, root.id);
  return {
    annotations: project.annotations.filter(
      (a) => a.type?.specId === specId && hostInSubtree(project, subtree, a.markingId),
    ),
    containers: new Set([root.containerId]),
    target: { container: root.containerId, marking: root.id },
  };
}

/** The annotations, containers and target of the call, by the format's scope. */
function selectionOf(
  project: Project,
  specId: string,
  scope: FileFormatScope,
  options: FormatInputOptions,
): Selection {
  if (scope === 'container') return containerSelection(project, specId, options);
  if (scope === 'marking') return markingSelection(project, specId, options);
  return {
    annotations: includedAnnotations(project, specId, null),
    containers: null,
    target: null,
  };
}

/** The `target` of the projection, with the references of the ids a call was made on. */
function targetOf(ctx: Context, target: Selection['target']): FormatInputTarget | null {
  if (target === null) return null;
  const container = target.container === null ? null : refOf(ctx, 'i', target.container);
  return target.marking === undefined
    ? { container: container! }
    : { container, marking: refOf(ctx, 'm', target.marking) };
}

/** The context of one projection: the project, how it names itself and the ids that enter. */
interface Context {
  readonly project: Project;
  readonly name: string;
  readonly drawings: FormatSlotDrawings | undefined;
  /** Ids of the markings and arrows that hold an included annotation. */
  readonly hosts: ReadonlySet<string>;
}

/** The meaning of the annotation's fields (a linked field that follows a style carries the style's value). */
function resolvedOf(ctx: Context, annotation: Annotation): Record<string, JsonValue> {
  const type = annotation.type
    ? findSpecType(ctx.project, annotation.type)?.type
    : undefined;
  return type ? resolvedPlain(ctx.project, annotation, type) : (annotation.values ?? {});
}

function refOf(ctx: Context, kind: ItemKind, id: string): string {
  const known = projectIndex(ctx.project);
  const exists =
    kind === 'i'
      ? known.containers.has(id)
      : kind === 'a'
        ? known.annotations.has(id)
        : known.markings.has(id) || known.arrows.has(id);
  const code = exists ? shortCode(ctx.project, kind, id) : normalizeId(id);
  return formatRef({ project: ctx.name, kind, code });
}

/** The container a marking or arrow lives in (an arrow lives where it starts). */
function containerOfHost(project: Project, hostId: string): string | null {
  const index = projectIndex(project);
  const marking = index.markings.get(hostId);
  if (marking) return marking.containerId;
  const arrow = index.arrows.get(hostId);
  return arrow ? (index.markings.get(arrow.from)?.containerId ?? null) : null;
}

/** The typed annotations of the format's specialization that the call sees. */
function includedAnnotations(
  project: Project,
  specId: string,
  target: string | null,
): readonly Annotation[] {
  return project.annotations.filter(
    (a) =>
      a.type?.specId === specId &&
      (target === null || containerOfHost(project, a.markingId) === target),
  );
}

// ----------------------------------------------------------------------- references in values

/** A row of `owner`'s table `key` (at any level), by the address its codes give. */
function rowRefText(ctx: Context, ref: Extract<RefValue, { rowId: string }>): string {
  const owner = projectIndex(ctx.project).annotations.get(ref.annotationId)!;
  const annotation = shortCode(ctx.project, 'a', owner.id);
  const table = tableShapeOfField(ctx.project, owner, ref.key);
  const address = rowAddress(owner, annotation, ref.key, table, ref.rowId);
  if (address) return formatAnyRef(ctx.name, address);
  const codes = rowCodesOf(resolvedOf(ctx, owner)[ref.key]);
  const row = codes.get(ref.rowId) ?? normalizeId(ref.rowId).slice(0, 8);
  return formatAnyRef(ctx.name, { type: 'row', annotation, key: ref.key, row });
}

function entryRefText(ctx: Context, ref: Extract<RefValue, { entryId: string }>): string {
  const owner = projectIndex(ctx.project).annotations.get(ref.annotationId)!;
  const codes = shortCodesFor(owner.entries.map((e) => e.id));
  const entry = codes.get(ref.entryId) ?? normalizeId(ref.entryId).slice(0, 8);
  const annotation = shortCode(ctx.project, 'a', owner.id);
  return formatAnyRef(ctx.name, { type: 'entry', annotation, entry });
}

/** The reference text of a stored `ref` value; `null` when it is empty, malformed or dangling. */
function refValueText(ctx: Context, value: JsonValue | undefined): string | null {
  const ref = parseRefValue(value);
  if (ref === null || !projectIndex(ctx.project).annotations.has(ref.annotationId)) {
    return null;
  }
  if ('rowId' in ref) return rowRefText(ctx, ref);
  if ('entryId' in ref) return entryRefText(ctx, ref);
  if ('key' in ref) {
    const annotation = shortCode(ctx.project, 'a', ref.annotationId);
    return formatAnyRef(ctx.name, { type: 'field', annotation, key: ref.key });
  }
  return refOf(ctx, 'a', ref.annotationId);
}

/** One subfield (or cell) of an object: a `ref` as its reference text, an object and a table by the same rule. */
function innerValue(
  ctx: Context,
  field: SpecColumn,
  value: JsonValue | undefined,
  site: TableSite,
): JsonValue {
  if (field.type === 'table') {
    return plainRows(ctx, field, value, site) as unknown as JsonValue;
  }
  return cellValue(ctx, field, value, site);
}

/** An object as nested values: each declared subfield (a missing one as `null`), then the keys it does not declare. */
function objectValue(
  ctx: Context,
  fields: readonly SpecColumn[],
  value: Readonly<Record<string, JsonValue>>,
  site: TableSite,
): JsonValue {
  const declared = fields.map((f): [string, JsonValue] => [
    f.key,
    innerValue(ctx, f, value[f.key], site),
  ]);
  const known = new Set(fields.map((f) => f.key));
  const rest = Object.entries(value).filter(([key]) => !known.has(key));
  return Object.fromEntries([...declared, ...rest]);
}

/**
 * The rows of a table inside an object, each with its address (`null` for a row of a style or one the address cannot
 * reach) and its values (a `ref` as text, a nested table as rows).
 */
function plainRows(
  ctx: Context,
  table: SpecTableColumn,
  list: JsonValue | undefined,
  site: TableSite,
): FormatInputRow[] {
  return tableRows(list).map((row) => ({
    ref: objectRowRef(ctx, site, row),
    values: Object.fromEntries(
      table.columns.map((c) => [c.key, innerValue(ctx, c, row[c.key], site)]),
    ),
  }));
}

/** The address of a row that sits below an object, by the annotation's stored tree; `null` for a style's row. */
function objectRowRef(ctx: Context, site: TableSite, row: TableRow): string | null {
  if (site.fromStyle) return null;
  const table = tableShapeOfField(ctx.project, site.annotation, site.key);
  const address = rowAddress(site.annotation, site.code, site.key, table, row._id);
  return address ? formatAnyRef(ctx.name, address) : null;
}

function cellValue(
  ctx: Context,
  column: SpecColumn,
  value: JsonValue | undefined,
  site: TableSite | null,
): JsonValue {
  if (column.type === 'ref') return refValueText(ctx, value);
  if (column.type === 'object' && isRecord(value) && site !== null) {
    return objectValue(ctx, column.fields, value, site);
  }
  return value ?? null;
}

/** What a table's rows share: the annotation's code, the field's key and whether the rows come from a style. */
interface TableSite {
  readonly annotation: Annotation;
  readonly code: string;
  readonly key: string;
  readonly fromStyle: boolean;
}

/** The address of a row, read top-down: its code among the field's rows and the levels below it. */
interface RowWhere {
  readonly row: string;
  readonly path: readonly RowPathStep[];
}

/**
 * The rows of one table (the field's own, or a nested `table` cell), each with its address and its values. The address
 * is built top-down from the codes among each table's rows, so a row costs the size of its own table, not the field's.
 */
function tableRowsAt(
  ctx: Context,
  site: TableSite,
  columns: readonly SpecColumn[],
  list: JsonValue | undefined,
  parent: { readonly at: RowWhere; readonly column: string } | null,
): FormatInputRow[] {
  const codes = rowCodesOf(list);
  return tableRows(list).map((row) => {
    const code = codes.get(row._id) ?? normalizeId(row._id).slice(0, 8);
    const at: RowWhere =
      parent === null
        ? { row: code, path: [] }
        : {
            row: parent.at.row,
            path: [...parent.at.path, { column: parent.column, row: code }],
          };
    return rowAt(ctx, site, columns, row, at);
  });
}

/** One row of a table at any level: its address and its values, a nested `table` cell as a list of such rows. */
function rowAt(
  ctx: Context,
  site: TableSite,
  columns: readonly SpecColumn[],
  row: TableRow,
  at: RowWhere,
): FormatInputRow {
  return {
    // A row of a style is the style's, shared by every annotation that follows it: no reference can find it.
    ref: site.fromStyle
      ? null
      : formatAnyRef(ctx.name, {
          type: 'row',
          annotation: site.code,
          key: site.key,
          row: at.row,
          ...(at.path.length > 0 ? { path: at.path } : {}),
        }),
    values: Object.fromEntries(
      columns.map((c) => [
        c.key,
        c.type === 'table'
          ? // FormatInputRow is plain JSON: the interface just has no index signature.
            (tableRowsAt(ctx, site, c.columns, row[c.key], {
              at,
              column: c.key,
            }) as unknown as JsonValue)
          : cellValue(ctx, c, row[c.key], site),
      ]),
    ),
  };
}

/** Whether the table's rows come from the annotation's style: they are not stored in the annotation. */
function rowsFromStyle(ctx: Context, annotation: Annotation, key: string): boolean {
  const type = annotation.type
    ? findSpecType(ctx.project, annotation.type)?.type
    : undefined;
  return (
    type !== undefined &&
    resolvedValues(ctx.project, annotation, type)[key]?.from === 'style'
  );
}

function siteOf(ctx: Context, annotation: Annotation, key: string): TableSite {
  return {
    annotation,
    code: shortCode(ctx.project, 'a', annotation.id),
    key,
    fromStyle: rowsFromStyle(ctx, annotation, key),
  };
}

function rowsOf(
  ctx: Context,
  annotation: Annotation,
  field: Extract<SpecField, { type: 'table' }>,
): FormatInputRow[] {
  const site = siteOf(ctx, annotation, field.key);
  return tableRowsAt(
    ctx,
    site,
    field.columns,
    resolvedOf(ctx, annotation)[field.key],
    null,
  );
}

// ----------------------------------------------------------------------------- the items

/** The fields of an annotation split as the contract says: the table fields apart from the rest. */
function fieldsOf(
  ctx: Context,
  annotation: Annotation,
): Pick<FormatInputAnnotation, 'values' | 'rows'> {
  const fields = annotation.type
    ? (findSpecType(ctx.project, annotation.type)?.type.fields ?? [])
    : [];
  const values: Record<string, JsonValue> = {};
  const rows: Record<string, FormatInputRow[]> = {};
  const resolved = resolvedOf(ctx, annotation);
  for (const field of fields) {
    if (field.type === 'table') rows[field.key] = rowsOf(ctx, annotation, field);
    else {
      const site = field.type === 'object' ? siteOf(ctx, annotation, field.key) : null;
      values[field.key] = cellValue(ctx, field, resolved[field.key], site);
    }
  }
  return { values, rows };
}

function annotationOf(ctx: Context, annotation: Annotation): FormatInputAnnotation {
  const layer = projectIndex(ctx.project).layers.get(annotation.layerId);
  const owner = annotation.parentAnnotationId;
  return {
    ref: refOf(ctx, 'a', annotation.id),
    code: shortCode(ctx.project, 'a', annotation.id),
    host: refOf(ctx, 'm', annotation.markingId),
    type: annotation.type!.typeId,
    layer: layer?.spec?.layerId ?? annotation.layerId,
    name: annotation.name,
    owner: owner === null ? null : refOf(ctx, 'a', owner),
    role: annotation.parentRole,
    ...fieldsOf(ctx, annotation),
  };
}

/** The nearest ancestor of the marking that is in the projection, or `null`. */
function includedParent(ctx: Context, marking: Marking): string | null {
  const markings = projectIndex(ctx.project).markings;
  let id = marking.parentId;
  for (let hops = 0; id !== null && hops <= markings.size; hops++) {
    if (ctx.hosts.has(id)) return refOf(ctx, 'm', id);
    id = markings.get(id)?.parentId ?? null;
  }
  return null;
}

/** The slot of the mother that holds the marking; `null` when it holds it in none (or one with no id). */
function slotOf(ctx: Context, marking: Marking): FormatInputSlot | null {
  const drawing =
    marking.parentId === null ? undefined : ctx.drawings?.get(marking.parentId);
  const id = drawing?.slotOf.get(marking.id) ?? '';
  const slot = id === '' ? undefined : drawing?.slots.find((s) => s.id === id);
  return slot ? { id: slot.id, name: slot.name } : null;
}

function anchorOf(
  ctx: Context,
  anchor: MarkingAnchor | null | undefined,
): FormatInputAnchor | null {
  if (!anchor || !projectIndex(ctx.project).markings.has(anchor.to)) return null;
  return {
    to: refOf(ctx, 'm', anchor.to),
    ...(anchor.side === undefined ? {} : { side: anchor.side }),
    ...(anchor.align === undefined ? {} : { align: anchor.align }),
    ...(anchor.offset === undefined ? {} : { offset: anchor.offset }),
  };
}

function markingOf(ctx: Context, marking: Marking): FormatInputMarking {
  return {
    ref: refOf(ctx, 'm', marking.id),
    code: shortCode(ctx.project, 'm', marking.id),
    container: marking.containerId === null ? null : refOf(ctx, 'i', marking.containerId),
    parent: includedParent(ctx, marking),
    rect: marking.rect,
    name: marking.name,
    slot: slotOf(ctx, marking),
    anchor: anchorOf(ctx, marking.anchor),
    source: marking.source,
  };
}

function arrowOf(ctx: Context, arrow: Arrow): FormatInputArrow {
  return {
    ref: refOf(ctx, 'm', arrow.id),
    code: shortCode(ctx.project, 'm', arrow.id),
    from: refOf(ctx, 'm', arrow.from),
    to: refOf(ctx, 'm', arrow.to),
    name: arrow.name,
  };
}

function containerOf(ctx: Context, container: ProjectContainer): FormatInputContainer {
  const page = ctx.project.pages.find((g) => g.id === container.pageId);
  return {
    ref: refOf(ctx, 'i', container.id),
    code: shortCode(ctx.project, 'i', container.id),
    name: container.name,
    page: page?.name ?? null,
    width: container.width,
    height: container.height,
    background: containerBackgroundColor(ctx.project, container.id),
    source: container.source,
  };
}

/**
 * The projection of `project` for the format `formatCite` (`<specId>/<formatId>`): the typed
 * annotations of the format's own specialization (the others and the free layers are left out), the
 * markings and arrows that hold them and the containers of those markings. With scope `container`
 * only the target container and what it holds; with scope `marking` only the target marking, its descendants and the
 * arrows that start in them. Fails with `not-found` for a format, a container or a marking the project does not
 * have and with `invalid-value` for scope `container` without a target or scope `marking` without a marking
 * (unless `targetOptional`).
 */
export function buildFormatInput(
  project: Project,
  formatCite: string,
  options: FormatInputOptions,
): FormatInput {
  const { spec, format } = findFileFormat(project, formatCite);
  const scope = format.scope ?? 'project';
  const selection = selectionOf(project, spec.id, scope, options);
  const { annotations } = selection;
  const hosts = new Set(annotations.map((a) => a.markingId));
  const ctx: Context = {
    project,
    name: options.projectName,
    drawings: options.drawings,
    hosts,
  };
  const markings = project.markings.filter((m) => hosts.has(m.id));
  const containerIds =
    selection.containers ?? new Set<string | null>(markings.map((m) => m.containerId));
  return {
    contract: FORMAT_PLUGIN_CONTRACT,
    format: {
      ref: `${spec.id}/${format.id}`,
      id: format.id,
      specId: spec.id,
      name: format.name,
      extension: format.extension,
      scope,
    },
    specialization: spec,
    project: { name: options.projectName },
    target: targetOf(ctx, selection.target),
    containers: project.containers
      .filter((c) => containerIds.has(c.id))
      .map((c) => containerOf(ctx, c)),
    markings: markings.map((m) => markingOf(ctx, m)),
    annotations: annotations.map((a) => annotationOf(ctx, a)),
    arrows: project.arrows.filter((r) => hosts.has(r.id)).map((r) => arrowOf(ctx, r)),
  };
}

/**
 * The name of the file a `marking` export writes (without the extension): the first that exists of the marking's
 * trimmed `name`, the `name` of its first typed annotation (in project order), that annotation's type `name` and the
 * marking's short code. The MCP and the app sanitize it before adding the extension.
 */
export function markingExportName(project: Project, markingId: string): string {
  const typed = project.annotations.find((a) => a.markingId === markingId && a.type);
  const candidates = [
    projectIndex(project).markings.get(markingId)?.name,
    typed?.name,
    typed?.type ? findSpecType(project, typed.type)?.type.name : undefined,
  ];
  for (const candidate of candidates) {
    const text = candidate?.trim();
    if (text) return text;
  }
  return shortCode(project, 'm', markingId);
}
