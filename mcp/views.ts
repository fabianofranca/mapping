import { drawingAxesJson, effectiveModeMap } from './drawingModeInput';
import { tokenIndex } from '../src/model/tokenIndex';
import type { AuthorStamp } from '../src/model/authorship';
import { writtenSpec } from '../src/model/serialization';
import {
  containerBackgroundColor,
  effectiveContainerClasses,
  effectiveDirection,
  arrowsOf,
  markingComponent,
  siblingPosition,
  natureOf,
  annotationShortLabel,
  getBacklinks,
  type AnnotationRef,
  getLinkedAnnotations,
  linkedByRole,
  roleLabelOf,
  projectDocRepos,
  docRepoOf,
  getSpec,
  isMarkingGeometryLocked,
  markingLockStates,
  projectIndex,
  platformRepoOf,
  projectPlatforms,
  refLabel,
  refPathText,
  refsOf,
  resolveRef,
  specLayerOf,
  layerIconRef,
  typeOfAnnotation,
  type ResolvedType,
  ancestorsOf,
  type Annotation,
  type Arrow,
  type AnnotationIssue,
  typeAccessibility,
  type Layer,
  type Marking,
  type Project,
  type Page,
  type ProjectContainer,
  type ResolvedRef,
  sizeFieldsOf,
  tableColumnsOf,
  tagUsageCounts,
  tagsOfSet,
} from '../src/model';
import { memoByProject } from '../src/model/projectIndex';
import {
  resolvedValues,
  styleOf,
  styleOverrides,
  styleState,
} from '../src/model/styleResolve';
import { findSpecType } from '../src/model/specLookup';
import type { ComponentCatalog } from '../src/model/componentCatalog';
import type { SpecAnnotationType } from '../src/model/spec';
import { annotationCode, assertPlatform, CODE_HINT, type CodeContext } from './codeViews';
import { auditView } from './auditViews';
import { projectAudit, projectIssuesWithDrawings } from './drawings';
import { childSlotView, markingSlotsView, typeSlotsView } from './slotViews';
import { ToolError } from './errors';
import { Refs } from './items';
import { mirrorFields, mirrorOfField } from './mirrorViews';
import { missingTypeRows, variantRefs, variantRows } from './variantViews';
import {
  arrivalsView,
  perspectivesOfArrow,
  perspectiveSummaries,
  rootInfo,
} from './perspectives';
import { pageSummaries, pageView, findPage, hasSeveralPages } from './pages';
import { resolveProjectFile, type Roots } from './paths';
import type { LoadedProject } from './projects';

// JSON views of the read tools. Everything they return carries the `mapping://` references
// of the items, so the agent can pass from one tool to another without knowing ids.

type Json = Record<string, unknown>;

/** Maximum number of pending items and children listed per response (the total always comes). */
const LIST_LIMIT = 50;

function rectOf(m: Marking): Json {
  const { x, y, width, height } = m.rect;
  return { x, y, width, height };
}

function layerView(project: Project, layer: Layer, catalog: ComponentCatalog): Json {
  const specLayer = specLayerOf(project, layer);
  return {
    id: layer.id,
    name: layer.name,
    color: layer.color,
    // The effective icon (stage #5127, decision 23): a free layer's `{ spec | pack, name }`, a specialization layer's
    // as `{ spec, name }`, `null` when there is none or its source is gone.
    icon: layerIconRef(project, catalog, layer),
    spec: layer.spec
      ? {
          specId: layer.spec.specId,
          layerId: layer.spec.layerId,
          found: specLayer !== null,
        }
      : null,
  };
}

/**
 * When the marking draws a component (first own typed annotation with a component
 * in the catalog): `component` (`specId/typeId`), `minSize` (the floor of the layout) and, with `withSizeFields` (`get_marking`), `sizeFields`.
 */
function componentInfo(refs: Refs, marking: Marking, withSizeFields = false): Json {
  const drawn = markingComponent(refs.project, refs.loaded.catalog, marking.id);
  if (drawn === null) return {};
  const { minSize } = drawn.component;
  // The axes that read a number field (decision 23 of #3136): resizing is editing that field.
  const sizeFields = withSizeFields
    ? sizeFieldsOf(refs.project, refs.loaded.catalog, marking.id, refs.loaded.people)
    : {};
  return {
    component: `${drawn.specId}/${drawn.typeId}`,
    ...(minSize ? { minSize: { width: minSize.width, height: minSize.height } } : {}),
    ...(sizeFields.width === undefined && sizeFields.height === undefined
      ? {}
      : { sizeFields }),
  };
}

/**
 * Drawing mode that applies in a space (`containerId` null = the canvas), as a map with every axis the applied
 * specializations declare: the container's entry, else the project's, else the first entry of the axis.
 */
export function effectiveModeOf(
  p: Project,
  containerId: string | null,
): Record<string, string> {
  return effectiveModeMap(p, containerId);
}

/**
 * Position of each marking among its siblings (same parent and same space, in array order),
 * built once per project version: a list with hundreds of rows does not scan the siblings
 * for each one.
 */
const siblingIndexes = memoByProject((p: Project): ReadonlyMap<string, number> => {
  const counters = new Map<string, number>();
  const indexes = new Map<string, number>();
  for (const m of p.markings) {
    const key = `${m.parentId ?? ''}|${m.containerId ?? ''}`;
    const next = counters.get(key) ?? 0;
    indexes.set(m.id, next);
    counters.set(key, next + 1);
  }
  return indexes;
});

/** How many audit warnings the annotations of a marking have; the compact row carries the count, `get_marking` the warnings. */
function markingWarnings(refs: Refs, annotations: readonly Annotation[]): number {
  const audit = projectAudit(refs.loaded);
  return annotations.reduce((n, a) => n + (audit.get(a.id)?.findings.length ?? 0), 0);
}

/** Marking in a compact row (lists and children). */
export function markingRow(refs: Refs, marking: Marking): Json {
  const index = projectIndex(refs.project);
  const own = index.annotationsByMarking.get(marking.id) ?? [];
  const issues = projectIssuesWithDrawings(refs.loaded);
  const incomplete = own.filter((a) => issues.has(a.id)).length;
  const warnings = markingWarnings(refs, own);
  return {
    ref: refs.ref('m', marking.id),
    name: marking.name,
    container: refs.imageLabel(marking.containerId),
    space: marking.containerId === null ? 'canvas' : 'container',
    effectiveDrawingMode: effectiveModeOf(refs.project, marking.containerId),
    floating: marking.floating,
    decorative: marking.decorative,
    ...ownLayoutOf(marking),
    parent: marking.parentId === null ? null : refs.ref('m', marking.parentId),
    rect: rectOf(marking),
    // Position among the siblings (0 = first, drawn at the bottom).
    order: siblingIndexes(refs.project).get(marking.id) ?? 0,
    ...componentInfo(refs, marking),
    locked: marking.locked,
    needsReview: marking.needsReview,
    annotations: own.length,
    ...(incomplete > 0 ? { incomplete } : {}),
    ...(warnings > 0 ? { warnings } : {}),
  };
}

/** The `set`, `class` and `allowed` of an `outside-container-class` item (empty for any other). */
export function containerClassIssueView(issue: AnnotationIssue): Json {
  return {
    ...(issue.set !== undefined
      ? { set: { id: issue.set.id, name: issue.set.name } }
      : {}),
    ...(issue.class !== undefined
      ? { class: { id: issue.class.id, name: issue.class.name } }
      : {}),
    ...(issue.allowed !== undefined
      ? { allowed: issue.allowed.map((c) => ({ id: c.id, name: c.name })) }
      : {}),
  };
}

export function issueView(issue: AnnotationIssue): Json {
  return {
    code: issue.code,
    ...(issue.key !== undefined ? { key: issue.key } : {}),
    ...(issue.rowId !== undefined ? { rowId: issue.rowId } : {}),
    ...(issue.column !== undefined ? { column: issue.column } : {}),
    ...(issue.part !== undefined
      ? { part: { id: issue.part.id, name: issue.part.name } }
      : {}),
    ...(issue.slot !== undefined
      ? { slot: { id: issue.slot.id, name: issue.slot.name } }
      : {}),
    ...(issue.owner !== undefined ? { owner: issue.owner } : {}),
    ...(issue.max !== undefined ? { max: issue.max } : {}),
    ...containerClassIssueView(issue),
  };
}

function refTarget(refs: Refs, target: ResolvedRef): Json {
  const base = {
    annotation: refs.ref('a', target.annotation.id),
    marking: refs.ref('m', target.annotation.markingId),
  };
  switch (target.kind) {
    case 'annotation':
      return { ...base, kind: 'annotation' };
    case 'entry':
      return { ...base, kind: 'entry', entryId: target.entry.id, key: target.entry.key };
    case 'row':
      return { ...base, kind: 'row', key: target.key, rowId: target.row._id };
    case 'field':
      return { ...base, kind: 'field', key: target.key };
  }
}

/** `row` (0-based) and `column` of a reference; `null` in both when it is in a field and not in a cell. */
function refCell(link: Pick<AnnotationRef, 'rowIndex' | 'column'>): {
  row: number | null;
  column: string | null;
} {
  return { row: link.rowIndex ?? null, column: link.column ?? null };
}

/** What points to the annotation: one entry per source (in project order), with the `fields` that point. */
function backlinksView(refs: Refs, annotation: Annotation): Json[] {
  const p = refs.project;
  const bySource = new Map<string, { source: Annotation; fields: Json[] }>();
  for (const link of getBacklinks(p, annotation.id)) {
    const field = {
      field: refPathText(link),
      ...refCell(link),
      to: refLabel(p, link.ref),
    };
    const entry = bySource.get(link.source.id);
    if (entry) entry.fields.push(field);
    else bySource.set(link.source.id, { source: link.source, fields: [field] });
  }
  return [...bySource.values()].map(({ source, fields }) => ({
    from: refs.ref('a', source.id),
    fromLabel: annotationShortLabel(p, source),
    fromMarking: refs.ref('m', source.markingId),
    fields,
  }));
}

/** `slots` of the annotation's type (decision 12 of #1080), when its component has slots with an `id`. */
function typeSlotsField(refs: Refs, resolved: ResolvedType | null): Json {
  if (resolved === null) return {};
  const component = refs.loaded.catalog
    .get(resolved.spec.id)
    ?.byType.get(resolved.type.id);
  const slots = typeSlotsView(resolved.spec, resolved.type, component);
  return slots === null ? {} : { slots };
}

/** `accessibility` of the annotation's type, resolved (role, label, touch target, parts and variants), when it declares one. */
function typeAccessibilityField(resolved: ResolvedType | null): Json {
  const accessibility =
    resolved === null ? null : typeAccessibility(resolved.spec, resolved.type);
  return accessibility === null ? {} : { accessibility };
}

/**
 * `typeAccessibility` of `get_marking`: the resolved `accessibility` of each distinct type the annotations carry, keyed
 * `<specId>/<typeId>` (what `get_component` gives for the type). The key is absent when no type declares it, so a type
 * that many annotations share is sent once instead of once per annotation.
 */
function typeAccessibilityMap(refs: Refs, annotations: readonly Annotation[]): Json {
  const map: Record<string, Json> = {};
  for (const annotation of annotations) {
    const type = annotation.type;
    if (!type) continue;
    const key = `${type.specId}/${type.typeId}`;
    if (key in map) continue;
    const resolved = typeOfAnnotation(refs.project, annotation);
    const accessibility =
      resolved === null ? null : typeAccessibility(resolved.spec, resolved.type);
    if (accessibility !== null) map[key] = accessibility as unknown as Json;
  }
  return Object.keys(map).length === 0 ? {} : { typeAccessibility: map };
}

/**
 * The type styles of an annotation (decision 27): `style` (`{ id, name }` or `null`), `overrides` (the linked fields it
 * stores itself; `[]` without a style) and, for a typed annotation only, `resolved` (`{ <key>: { value, from } }`: what
 * each field means once the style is read).
 */
function styleFields(
  p: Project,
  annotation: Annotation,
  type: SpecAnnotationType | null,
): Json {
  const style = styleOf(p, annotation);
  return {
    style: style === undefined ? null : { id: style.id, name: style.name },
    overrides: styleOverrides(p, annotation, type ?? undefined),
    ...(type === null
      ? {}
      : { resolved: resolvedValues(p, annotation, type) as unknown as Json }),
  };
}

/**
 * `columns` of a typed annotation (stage #5100, decision 24): for each `customColumns` table field, the columns it
 * resolves to (`id`, `name`, `type`, `fixed`, `required`, in order) and where they come from (`from`: `annotation` for
 * its own list, `style` or `spec` for the declared ones). Absent when the type has no such field.
 */
function columnsFields(
  p: Project,
  annotation: Annotation,
  type: SpecAnnotationType | null,
): Json {
  if (type === null) return {};
  const out: Record<string, Json> = {};
  for (const field of type.fields) {
    if (field.type !== 'table' || field.customColumns !== true) continue;
    const resolved = tableColumnsOf(p, annotation, field.key);
    out[field.key] = {
      from: resolved.from,
      columns: resolved.columns.map((c) => ({
        id: c.id,
        name: c.name,
        type: c.type,
        fixed: c.fixed,
        required: c.required,
      })),
    };
  }
  return Object.keys(out).length === 0 ? {} : { columns: out };
}

/**
 * `tags` of a typed annotation (stage #5100, decision 33): for each `tagSet` field with a value, the tags it holds by
 * name, in the order of the value (`id`, `name`, `color`, `icon`); an id that is no tag of the set is listed as
 * `{ id, unknown: true }` (it stays stored). The stored ids stay in `values`. Absent when no `tagSet` field has a value.
 */
function tagsFields(
  p: Project,
  annotation: Annotation,
  type: SpecAnnotationType | null,
): Json {
  if (type === null) return {};
  const out: Record<string, Json[]> = {};
  for (const field of type.fields) {
    if (field.type !== 'tagSet') continue;
    const ids = annotation.values?.[field.key];
    if (!Array.isArray(ids) || ids.length === 0) continue;
    const byId = new Map(tagsOfSet(p, field.set).map((t) => [t.id, t]));
    out[field.key] = ids.map((id): Json => {
      const tag = typeof id === 'string' ? byId.get(id) : undefined;
      if (tag === undefined) return { id: String(id), unknown: true };
      return {
        id: tag.id,
        name: tag.name,
        color: tag.color,
        ...(tag.icon === undefined ? {} : { icon: tag.icon }),
      };
    });
  }
  return Object.keys(out).length === 0 ? {} : { tags: out };
}

/** The sets the applied specializations cite with a `tagSet` field. */
function citedTagSets(p: Project): readonly string[] {
  const sets = new Set<string>();
  for (const applied of p.specializations)
    for (const layer of applied.spec?.layers ?? [])
      for (const type of layer.annotationTypes)
        for (const field of type.fields) if (field.type === 'tagSet') sets.add(field.set);
  return [...sets];
}

/**
 * The project's tags by set (stage #5100, decision 33): `{ set, tags: [{ id, name, color, icon?, description?, usage }] }`
 * in the order of the project's list, where `usage` is the number of annotations whose value holds the tag. A set a
 * field cites appears even with no tag (`[]` when there is no set at all).
 */
function tagSummaries(p: Project): Json[] {
  const sets = [
    ...new Set([...(p.tags ?? []).map((t) => t.set), ...citedTagSets(p)]),
  ].sort();
  return sets.map((set) => {
    const usage = tagUsageCounts(p, set);
    return {
      set,
      tags: tagsOfSet(p, set).map((t) => ({
        id: t.id,
        name: t.name,
        color: t.color,
        ...(t.icon === undefined ? {} : { icon: t.icon }),
        ...(t.description === undefined ? {} : { description: t.description }),
        usage: usage[t.id] ?? 0,
      })),
    };
  });
}

/** The annotation with everything that describes it: content, links, outgoing references, backlinks and pending items. */
export function annotationView(
  refs: Refs,
  annotation: Annotation,
  options: {
    readonly withMarking?: boolean;
    /**
     * Carries the type's `accessibility` (default: yes). `get_marking` turns it off and sends it once per type in
     * `typeAccessibility`; `get_annotation` keeps it.
     */
    readonly withTypeAccessibility?: boolean;
    /** `code` of the type (`annotationCode`, with the `path` already resolved); without it, the annotation carries no `code`. */
    readonly code?: Json | null;
  } = {},
): Json {
  const p = refs.project;
  const layer = projectIndex(p).layers.get(annotation.layerId);
  const resolvedType = typeOfAnnotation(p, annotation);
  const issues = projectIssuesWithDrawings(refs.loaded).get(annotation.id) ?? [];
  const audit = auditView(
    refs,
    projectAudit(refs.loaded).get(annotation.id)?.findings ?? [],
  );

  const outgoing = refsOf(p, annotation).map((link) => {
    const { ref } = link;
    // In a cell of a `ref` column, the field is `table[2].column`.
    const field = refPathText(link);
    const target = resolveRef(p, ref);
    const cell = refCell(link);
    return target
      ? { field, ...cell, to: refLabel(p, ref), target: refTarget(refs, target) }
      : { field, ...cell, broken: true, ref };
  });
  const backlinks = backlinksView(refs, annotation);
  const linked = getLinkedAnnotations(p, annotation.id).map((a) => refs.ref('a', a.id));
  const byRole = linkedByRoleView(refs, annotation);
  const roleName = roleLabelOf(p, annotation);
  const code = annotation.type ? (options.code ?? null) : null;

  return {
    ref: refs.ref('a', annotation.id),
    kind: annotation.type ? 'typed' : 'free',
    name: annotation.name,
    title: annotationShortLabel(p, annotation),
    layer: layer ? { id: layer.id, name: layer.name } : { id: annotation.layerId },
    ...(options.withMarking ? { marking: refs.ref('m', annotation.markingId) } : {}),
    owner:
      annotation.parentAnnotationId === null
        ? null
        : refs.ref('a', annotation.parentAnnotationId),
    ...(annotation.parentRole === null
      ? {}
      : { parentRole: annotation.parentRole, roleName }),
    ...(linked.length > 0 ? { linked } : {}),
    ...(byRole ? { linkedByRole: byRole } : {}),
    ...(annotation.type
      ? {
          type: {
            specId: annotation.type.specId,
            typeId: annotation.type.typeId,
            name: resolvedType?.type.name ?? null,
            ...typeSlotsField(refs, resolvedType),
            ...(options.withTypeAccessibility === false
              ? {}
              : typeAccessibilityField(resolvedType)),
          },
          values: annotation.values,
          ...(code ? { code } : {}),
        }
      : { entries: annotation.entries }),
    ...styleFields(p, annotation, resolvedType?.type ?? null),
    ...columnsFields(p, annotation, resolvedType?.type ?? null),
    ...tagsFields(p, annotation, resolvedType?.type ?? null),
    ...(outgoing.length > 0 ? { refs: outgoing } : {}),
    ...(backlinks.length > 0 ? { backlinks } : {}),
    ...(issues.length > 0 ? { issues: issues.map(issueView) } : {}),
    ...(audit.length > 0 ? { audit } : {}),
  };
}

/**
 * The children of an owner with `childRoles` grouped by role (in role order), plus those that
 * have no role or a role the owner does not offer (`unassigned`). `null` for an owner without
 * roles: there the agent reads `linked`. It is the model's resolver, not a raw list.
 */
function linkedByRoleView(refs: Refs, owner: Annotation): Json | null {
  const grouped = linkedByRole(refs.project, owner);
  if (!grouped) return null;
  const refsOf = (items: readonly Annotation[]) => items.map((a) => refs.ref('a', a.id));
  return {
    label: grouped.label,
    roles: grouped.rows.map((row) => ({
      id: row.role.id,
      name: row.role.name,
      linked: refsOf(row.items),
    })),
    unassigned: refsOf(grouped.unassigned),
  };
}

interface LinkNode {
  readonly ref: string;
  readonly title: string;
  readonly layer: string;
  readonly parentRole?: string;
  readonly linked?: LinkNode[];
}

/** Link tree of the marking's annotations: owner -> linked (from the same layer or others). */
function linkTree(refs: Refs, own: readonly Annotation[]): LinkNode[] | null {
  const p = refs.project;
  const index = projectIndex(p);
  if (!own.some((a) => a.parentAnnotationId !== null)) return null;
  const seen = new Set<string>();
  const node = (a: Annotation): LinkNode => {
    seen.add(a.id);
    const children = (index.annotationsByOwner.get(a.id) ?? [])
      .filter((c) => !seen.has(c.id))
      .map(node);
    return {
      ref: refs.ref('a', a.id),
      title: annotationShortLabel(p, a),
      layer: index.layers.get(a.layerId)?.name ?? a.layerId,
      ...(a.parentRole === null ? {} : { parentRole: a.parentRole }),
      ...(children.length > 0 ? { linked: children } : {}),
    };
  };
  return own.filter((a) => a.parentAnnotationId === null).map(node);
}

/** The marking's anchor with `to` as a reference (the fields it does not state are absent); `null` without an anchor. */
function anchorView(refs: Refs, marking: Marking): Json | null {
  const { anchor } = marking;
  if (anchor == null) return null;
  return {
    to: refs.ref('m', anchor.to),
    ...(anchor.side === undefined ? {} : { side: anchor.side }),
    ...(anchor.align === undefined ? {} : { align: anchor.align }),
    ...(anchor.offset === undefined ? {} : { offset: anchor.offset }),
  };
}

/** The authorship stamps as stored (decision 17, stage #4196): each key only when present, `by` only when known. */
function authorshipView(item: Pick<Marking | Arrow, 'created' | 'edited'>): Json {
  const stamp = (s: AuthorStamp): Json => ({
    ...(s.by === undefined ? {} : { by: { name: s.by.name, email: s.by.email } }),
    at: s.at,
  });
  return {
    ...(item.created === undefined ? {} : { created: stamp(item.created) }),
    ...(item.edited === undefined ? {} : { edited: stamp(item.edited) }),
  };
}

/** Everything about the marking (`get_marking`). With `platform`, `code` shows only that platform. */
export async function markingView(
  ctx: CodeContext,
  marking: Marking,
  platform?: string,
): Promise<Json> {
  const { refs } = ctx;
  if (platform !== undefined) assertPlatform(refs, platform);
  const p = refs.project;
  const index = projectIndex(p);
  const image =
    marking.containerId === null ? null : index.containers.get(marking.containerId);
  const own = index.annotationsByMarking.get(marking.id) ?? [];
  const ancestors = ancestorsOf(p, marking.id).reverse();
  const lockState = markingLockStates(p).get(marking.id) ?? null;

  const codes = new Map<string, Json | null>(
    await Promise.all(
      own.map(async (a) => [a.id, await annotationCode(ctx, a, platform)] as const),
    ),
  );
  const view = (a: Annotation) =>
    annotationView(refs, a, {
      code: codes.get(a.id) ?? null,
      withTypeAccessibility: false,
    });
  const layers = p.layers.flatMap((layer) => {
    const mine = own.filter((a) => a.layerId === layer.id);
    if (mine.length === 0) return [];
    return [{ layer: { id: layer.id, name: layer.name }, annotations: mine.map(view) }];
  });

  const issues = projectIssuesWithDrawings(refs.loaded);
  const tree = linkTree(refs, own);
  const children = index.children.get(marking.id) ?? [];
  const childRows = children.slice(0, LIST_LIMIT).map((c) => ({
    ref: refs.ref('m', c.id),
    name: c.name,
    rect: rectOf(c),
  }));
  const memberContainers = index.containersByParent.get(marking.id) ?? [];
  const attachedArrows = arrowsOf(p, marking.id);
  return {
    ref: refs.ref('m', marking.id),
    id: marking.id,
    name: marking.name,
    path: [
      image
        ? { ref: refs.ref('i', image.id), name: refs.imageLabel(image.id) }
        : // Canvas marking: the space segment is "Canvas", with no reference.
          { ref: null, name: refs.imageLabel(null) },
      ...[...ancestors, marking].map((m) => ({
        ref: refs.ref('m', m.id),
        name: refs.markingName(m.id),
      })),
    ],
    container: image ? containerSummary(refs, image) : null,
    space: marking.containerId === null ? 'canvas' : 'container',
    // The nature (stage #3087): a materialized marking's parent is stored; an observation marking's comes from the geometry.
    nature: natureOf(p, marking.id),
    floating: marking.floating,
    decorative: marking.decorative,
    ...ownLayoutOf(marking),
    ...rootInfo(refs, marking.id),
    rect: rectOf(marking),
    // Position among the siblings (same parent and same space) and how many there are: `index` 0 = the first,
    // drawn at the bottom.
    order: siblingPosition(p, marking.id),
    ...componentInfo(refs, marking, true),
    ...markingSlotsView(refs, marking),
    ...childSlotView(refs, marking),
    lock: {
      locked: marking.locked,
      geometryLocked: isMarkingGeometryLocked(p, marking.id),
      source: lockState,
    },
    needsReview: marking.needsReview,
    ...authorshipView(marking),
    parent: marking.parentId === null ? null : refs.ref('m', marking.parentId),
    // Anchor (v20): the marking this one is attached to and those attached to it.
    anchor: anchorView(refs, marking),
    anchoredBy: (index.anchoredBy.get(marking.id) ?? []).map((m) => refs.ref('m', m.id)),
    children: childRows,
    ...(children.length > LIST_LIMIT ? { childrenTotal: children.length } : {}),
    // Who has this marking as parent (stored for a materialized child, derived from the geometry for an
    // observation one): markings in the same space and, on a canvas marking, the containers it contains.
    members: {
      markings: childRows,
      containers: memberContainers.slice(0, LIST_LIMIT).map((c) => ({
        ref: refs.ref('i', c.id),
        name: c.name,
      })),
      ...(children.length > LIST_LIMIT ? { markingsTotal: children.length } : {}),
      ...(memberContainers.length > LIST_LIMIT
        ? { containersTotal: memberContainers.length }
        : {}),
    },
    ...(platform !== undefined ? { platform } : {}),
    layers,
    ...typeAccessibilityMap(refs, own),
    ...(attachedArrows.outgoing.length + attachedArrows.incoming.length > 0
      ? {
          arrows: {
            outgoing: attachedArrows.outgoing.map((a) => arrowRow(refs, a, 'to')),
            incoming: attachedArrows.incoming.map((a) => arrowRow(refs, a, 'from')),
          },
        }
      : {}),
    ...(tree ? { linkTree: tree } : {}),
    incompleteAnnotations: own.filter((a) => issues.has(a.id)).length,
  };
}

/** The other end of an arrow: reference, name and readable path. */
function arrowEnd(refs: Refs, markingId: string): Json {
  const exists = projectIndex(refs.project).markings.has(markingId);
  return {
    ref: refs.ref('m', markingId),
    name: exists ? refs.markingName(markingId) : null,
    path: exists ? refs.markingPath(markingId) : [],
  };
}

/** Arrow in a row, seen from one of its ends: `other` says which is the other (`to` on outgoing ones). */
function arrowRow(refs: Refs, arrow: Arrow, other: 'from' | 'to'): Json {
  return {
    ref: refs.ref('m', arrow.id),
    id: arrow.id,
    [other]: arrowEnd(refs, arrow[other]),
    name: arrow.name,
    style: arrow.style,
    locked: arrow.locked,
  };
}

/**
 * Everything about the arrow (`get_marking` with its id): `kind: "arrow"`, the two ends, style,
 * lock and the annotations by layer, as on a marking. It does not carry `points` (the route is the person's).
 */
export async function arrowView(
  ctx: CodeContext,
  arrow: Arrow,
  platform?: string,
): Promise<Json> {
  const { refs } = ctx;
  if (platform !== undefined) assertPlatform(refs, platform);
  const p = refs.project;
  const index = projectIndex(p);
  const own = index.annotationsByMarking.get(arrow.id) ?? [];
  const codes = new Map<string, Json | null>(
    await Promise.all(
      own.map(async (a) => [a.id, await annotationCode(ctx, a, platform)] as const),
    ),
  );
  const layers = p.layers.flatMap((layer) => {
    const mine = own.filter((a) => a.layerId === layer.id);
    if (mine.length === 0) return [];
    return [
      {
        layer: { id: layer.id, name: layer.name },
        annotations: mine.map((a) =>
          annotationView(refs, a, {
            code: codes.get(a.id) ?? null,
            withTypeAccessibility: false,
          }),
        ),
      },
    ];
  });
  const issues = projectIssuesWithDrawings(refs.loaded);
  const tree = linkTree(refs, own);
  return {
    kind: 'arrow',
    ref: refs.ref('m', arrow.id),
    id: arrow.id,
    name: arrow.name,
    path: [{ ref: refs.ref('m', arrow.id), name: refs.arrowName(arrow.id) }],
    from: arrowEnd(refs, arrow.from),
    to: arrowEnd(refs, arrow.to),
    style: arrow.style,
    lock: { locked: arrow.locked },
    ...authorshipView(arrow),
    perspectives: perspectivesOfArrow(p, arrow.id),
    ...(platform !== undefined ? { platform } : {}),
    layers,
    ...typeAccessibilityMap(refs, own),
    ...(tree ? { linkTree: tree } : {}),
    incompleteAnnotations: own.filter((a) => issues.has(a.id)).length,
  };
}

function containerSummary(refs: Refs, image: ProjectContainer): Json {
  return {
    ref: refs.ref('i', image.id),
    name: image.name,
    file: image.file,
    // Container with only a background: `file` is `null` and `background` carries the color.
    background: image.background,
    // The color it resolves to in the container's effective drawing mode (`#RRGGBB`; `null` with a file).
    resolvedBackground: containerBackgroundColor(refs.project, image.id),
    width: image.width,
    height: image.height,
    locked: image.locked,
    // Drawing mode the container fixes (`null` = follows the project) and the one that applies in it.
    drawingMode: image.drawingMode ?? null,
    effectiveDrawingMode: effectiveModeOf(refs.project, image.id),
    // Reading direction the container fixes (`null` = follows the project) and the one that applies in it.
    direction: image.direction ?? null,
    effectiveDirection: effectiveDirection(refs.project, image.id),
    // Image pixels per component unit (1 = the default, also when absent).
    density: image.density ?? 1,
    // Chosen container classes (set → class; `null` = none stored) and the ones the container has
    // (computed sets from its size ÷ density, chosen sets from the stored choice).
    classes: image.classes ?? null,
    effectiveClasses: effectiveContainerClasses(refs.project, image.id),
    // Canvas marking that contains the container (derived from the geometry), or `null`.
    parent: image.parentId === null ? null : refs.ref('m', image.parentId),
  };
}

/** Container data (`get_container`); checks that the file exists inside the roots. */
export async function containerView(
  roots: Roots,
  refs: Refs,
  image: ProjectContainer,
): Promise<Json> {
  const p = refs.project;
  const index = projectIndex(p);
  const absolute =
    image.file === null
      ? null
      : await resolveProjectFile(roots, refs.loaded.location.dir, image.file);
  const topLevel = (index.children.get(null) ?? []).filter(
    (m) => m.containerId === image.id,
  );
  return {
    ...containerSummary(refs, image),
    ...mirrorFields(refs, image),
    // A container without a file has no file: nothing to check.
    exists: image.file === null ? true : absolute !== null,
    path: absolute,
    placement: image.placement,
    ...rootInfo(refs, image.id),
    // The same screen in other sizes (empty without a link) and the types they map that this one does not.
    variants: variantRows(refs, image),
    missingTypes: missingTypeRows(refs, image),
    markingColor: image.markingColor,
    markings: p.markings.filter((m) => m.containerId === image.id).length,
    topLevelMarkings: topLevel.slice(0, LIST_LIMIT).map((m) => markingRow(refs, m)),
    ...(topLevel.length > LIST_LIMIT ? { topLevelMarkingsTotal: topLevel.length } : {}),
  };
}

/** Annotation data (`get_annotation`). */
export async function annotationDetail(
  ctx: CodeContext,
  annotation: Annotation,
): Promise<Json> {
  return annotationView(ctx.refs, annotation, {
    withMarking: true,
    code: await annotationCode(ctx, annotation),
  });
}

/** Row of `list_projects`. */
export function projectSummary(loaded: LoadedProject): Json {
  const { location, project } = loaded;
  return {
    name: location.name,
    path: location.path,
    dir: location.dir,
    root: location.root,
    projectName: project.project.name,
    schemaVersion: project.schemaVersion,
    revision: project.revision,
    ...(loaded.readOnly ? { readOnly: true } : {}),
    updatedAt: project.project.updatedAt,
    counts: {
      containers: project.containers.length,
      markings: project.markings.length,
      canvasMarkings: project.markings.filter((m) => m.containerId === null).length,
      floatingMarkings: project.markings.filter((m) => m.floating).length,
      arrows: project.arrows.length,
      annotations: project.annotations.length,
      layers: project.layers.length,
    },
    specializations: project.specializations.map((s) => ({
      id: s.id,
      version: s.version,
    })),
  };
}

/**
 * The containers `get_project` lists: all of them in a single-page project, those of `page` when it is
 * given, and none (with a `hint`) when there are several pages and no `page`.
 */
function listedContainers(
  p: Project,
  pageQuery: string | undefined,
): { containers: readonly ProjectContainer[]; page?: Page; hint?: string } {
  if (pageQuery !== undefined) {
    const page = findPage(p, pageQuery);
    return { containers: p.containers.filter((c) => c.pageId === page.id), page };
  }
  if (!hasSeveralPages(p)) return { containers: p.containers };
  return {
    containers: [],
    hint: `the project has ${p.pages.length} pages: pass \`page\` (id or name; see \`pages\`) to list the containers of one`,
  };
}

/** Project summary (`get_project`). */
/** The project's type styles: the stored values, how many annotations use each and what the type no longer accepts. */
function styleSummaries(refs: Refs): Json[] {
  const p = refs.project;
  const users = projectIndex(p).usersByStyle;
  return (p.styles ?? []).map((style) => {
    const state = styleState(p, style);
    const resolved = findSpecType(p, style.type);
    return {
      id: style.id,
      name: style.name,
      type: {
        specId: style.type.specId,
        typeId: style.type.typeId,
        name: resolved?.type.name ?? null,
      },
      values: style.values as unknown as Json,
      users: users.get(style.id)?.length ?? 0,
      orphan: state.orphan,
      invalidValues: [...state.invalidValues],
    };
  });
}

/** The project's icon packs with their icon names; a pack whose file is missing or invalid has none and `missing`. */
function iconPackSummaries(p: Project): Json[] {
  return (p.iconPacks ?? []).map((pack) => ({
    id: pack.id,
    name: pack.name,
    file: pack.file,
    icons: pack.icons === null ? [] : Object.keys(pack.icons.icons),
    ...(pack.icons === null ? { missing: true } : {}),
  }));
}

/**
 * The people an email in a mention or a `person` value can name (stage #4149, MN3): the profiles and the authors who
 * appear only in conversations (`role: null`), by name, never the photo. `[]` when the load did not read them.
 */
function peopleView(loaded: LoadedProject): Json[] {
  const directory = loaded.peopleDirectory;
  if (directory === undefined) return [];
  return [
    ...directory.profiles.map((p) => ({ name: p.name, email: p.email, role: p.role })),
    ...directory.authors.map((a) => ({ name: a.name, email: a.email, role: null })),
  ].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || (a.email < b.email ? -1 : 1));
}

export function projectDetail(refs: Refs, pageQuery?: string): Json {
  const loaded = refs.loaded;
  const p = refs.project;
  const listed = listedContainers(p, pageQuery);
  const issues = projectIssuesWithDrawings(refs.loaded);

  const byCode: Record<string, number> = {};
  for (const list of issues.values()) {
    for (const issue of list) byCode[issue.code] = (byCode[issue.code] ?? 0) + 1;
  }
  const incomplete = p.annotations
    .filter((a) => issues.has(a.id))
    .slice(0, LIST_LIMIT)
    .map((a) => ({
      annotation: refs.ref('a', a.id),
      marking: refs.ref('m', a.markingId),
      issues: (issues.get(a.id) ?? []).map(issueView),
    }));

  const annotationsByLayer = new Map<string, number>();
  for (const a of p.annotations) {
    annotationsByLayer.set(a.layerId, (annotationsByLayer.get(a.layerId) ?? 0) + 1);
  }
  const annotationsBySpec = new Map<string, number>();
  for (const a of p.annotations) {
    if (a.type) {
      annotationsBySpec.set(
        a.type.specId,
        (annotationsBySpec.get(a.type.specId) ?? 0) + 1,
      );
    }
  }
  const markingsByContainer = new Map<string, number>();
  for (const m of p.markings) {
    if (m.containerId === null) continue;
    markingsByContainer.set(
      m.containerId,
      (markingsByContainer.get(m.containerId) ?? 0) + 1,
    );
  }
  const warnings = new Map(loaded.specWarnings.map((w) => [w.specId, w]));

  const fileFormats = listFileFormats(p);
  const platforms = projectPlatforms(p).map((platform) => ({
    id: platform.id,
    name: platform.name,
    language: platform.language,
    specs: platform.specIds,
    repos: platform.repos.map((r) => ({ specId: r.specId, ...r.repo })),
    localPath: platformRepoOf(p, platform.id)?.localPath ?? null,
  }));

  return {
    ...projectSummary(loaded),
    createdAt: p.project.createdAt,
    // The project's drawing mode, a map axis -> entry (`null` = the first entry of each axis), and the axes the
    // applied specializations declare (axis -> entries, the first being the default).
    drawingMode: p.drawingMode ?? null,
    drawingAxes: drawingAxesJson(p),
    // The project's reading direction: `ltr` when none is saved (it is what applies).
    direction: p.direction ?? 'ltr',
    ...(loaded.migratedFrom !== null ? { migratedFrom: loaded.migratedFrom } : {}),
    pages: pageSummaries(p),
    ...(listed.page ? { page: pageView(listed.page) } : {}),
    ...(listed.hint ? { hint: listed.hint } : {}),
    containers: listed.containers.map((image) => ({
      ...containerSummary(refs, image),
      ...mirrorOfField(refs, image.id),
      ...variantRefs(refs, image),
      markings: markingsByContainer.get(image.id) ?? 0,
    })),
    layers: p.layers.map((layer) => ({
      ...layerView(p, layer, loaded.catalog),
      annotations: annotationsByLayer.get(layer.id) ?? 0,
    })),
    specializations: p.specializations.map((s) => {
      const warning = warnings.get(s.id);
      return {
        id: s.id,
        name: s.spec?.name ?? null,
        version: s.version,
        file: s.file,
        available: s.spec !== null,
        ...(warning ? { problem: warning.problem } : {}),
        annotations: annotationsBySpec.get(s.id) ?? 0,
      };
    }),
    platforms,
    ...(platforms.length > 0 ? { codeHint: CODE_HINT } : {}),
    people: peopleView(loaded),
    platformRepos: p.platformRepos,
    docRepos: projectDocRepos(p).map((r) => ({
      id: r.id,
      specs: r.specIds,
      repos: r.repos.map((x) => ({ specId: x.specId, ...x.repo })),
      localPath: docRepoOf(p, r.id)?.localPath ?? null,
    })),
    ...(fileFormats.length > 0 ? { fileFormats } : {}),
    // Always lists (`[]` when empty), like `perspectives` and `pages`.
    styles: styleSummaries(refs),
    iconPacks: iconPackSummaries(p),
    tags: tagSummaries(p),
    perspectives: perspectiveSummaries(refs),
    arrivals: arrivalsView(refs),
    lockedMarkings: p.markings.filter((m) => m.locked).length,
    needsReview: p.markings.filter((m) => m.needsReview).length,
    issues: {
      total: issues.size,
      byCode,
      annotations: incomplete,
      ...(issues.size > LIST_LIMIT ? { truncated: true } : {}),
    },
  };
}

/** `{ format, name, extension, scope }` per declared format of the applied specializations. */
export function listFileFormats(project: Project): Json[] {
  return project.specializations.flatMap((applied) =>
    (applied.spec?.fileFormats ?? []).map((format) => ({
      format: `${applied.id}/${format.id}`,
      name: format.name,
      extension: format.extension,
      scope: format.scope ?? 'project',
    })),
  );
}

/** An applied specialization, with the full content (`get_specialization`). */
export function specializationView(refs: Refs, specId: string): Json {
  const p = refs.project;
  const applied = projectIndex(p).specializations.get(specId);
  if (!applied) {
    throw new ToolError('not-found', `specialization not applied: ${specId}`, {
      applied: p.specializations.map((s) => s.id),
    });
  }
  const spec = getSpec(p, specId);
  const warning = refs.loaded.specWarnings.find((w) => w.specId === specId);
  if (!spec) {
    throw new ToolError(
      'spec-unavailable',
      `the specialization copy is ${warning?.problem === 'missing' ? 'missing' : 'invalid'}: ${applied.file}`,
      { specId, file: applied.file, ...(warning ? { warning } : {}) },
    );
  }
  return {
    id: applied.id,
    version: applied.version,
    file: applied.file,
    ...(warning ? { warning } : {}),
    projectLayers: p.layers
      .filter((l) => l.spec?.specId === specId)
      .map((l) => ({ id: l.id, name: l.name, specLayerId: l.spec?.layerId })),
    ...(spec.platforms && spec.platforms.length > 0 ? { codeHint: CODE_HINT } : {}),
    ...(spec.tokens === undefined ? {} : { tokens: tokenIndex(spec.tokens) }),
    spec: writtenSpec(spec),
  };
}

/** The marking's own layout keys (stage #5491): only the ones set, so a marking without them reads as before. */
function ownLayoutOf(
  marking: Marking,
): Partial<Pick<Marking, 'align' | 'justify' | 'weight' | 'weightFill' | 'span'>> {
  return {
    ...(marking.align === undefined ? {} : { align: marking.align }),
    ...(marking.justify === undefined ? {} : { justify: marking.justify }),
    ...(marking.weight === undefined ? {} : { weight: marking.weight }),
    ...(marking.weightFill === undefined ? {} : { weightFill: marking.weightFill }),
    ...(marking.span === undefined ? {} : { span: marking.span }),
  };
}
