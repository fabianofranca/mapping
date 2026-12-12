import {
  matchShortCode,
  meaningValues,
  parseRef,
  projectIndex,
  typeOfAnnotation,
  type Annotation,
  type JsonValue,
  type Marking,
  type Project,
  type ProjectContainer,
} from '../src/model';
import { projectIssuesWithDrawings } from './drawings';
import { ToolError } from './errors';
import { findPage } from './pages';
import { CONTAINER_LABEL, type Refs } from './items';
import { markingRow } from './views';

export interface MarkingFilters {
  /** Page: id or name; keeps the markings on it. */
  readonly page?: string;
  /** Container: reference, id, name or file name. */
  readonly container?: string;
  /** Old: use `container` (accepted with a warning). */
  readonly image?: string;
  /** Only canvas markings (no container); does not combine with `container`. */
  readonly canvas?: boolean;
  /** Only floating ones (`true`) or only non-floating ones (`false`). */
  readonly floating?: boolean;
  /** Only decorative ones (`true`) or only non-decorative ones (`false`). */
  readonly decorative?: boolean;
  /** Layer: id or name. */
  readonly layer?: string;
  /** Annotation type: `typeId`, `specId/typeId` or the type's name. */
  readonly annotationType?: string;
  /** Only markings with an incomplete annotation (with pending items). */
  readonly incomplete?: boolean;
  /** Tag: a name (any set) or `set/name`, or an id; keeps the markings with an annotation whose `tagSet` value holds it. */
  readonly tag?: string;
  /** Free text: marking name, and the names, keys and values of the annotations. */
  readonly text?: string;
  readonly limit?: number;
  readonly offset?: number;
}

export const DEFAULT_LIMIT = 100;
export const MAX_LIMIT = 500;

/** Lowercase and without diacritics (accent-insensitive search). */
function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function collectText(value: JsonValue | undefined, out: string[]): void {
  if (value === undefined || value === null) return;
  if (typeof value === 'string') out.push(value);
  else if (typeof value === 'number' || typeof value === 'boolean')
    out.push(String(value));
  else if (Array.isArray(value)) for (const item of value) collectText(item, out);
  else {
    for (const [key, item] of Object.entries(value)) {
      // `_id` of table rows is internal; reference keys tell the reader nothing.
      if (key !== '_id') collectText(item, out);
    }
  }
}

function annotationTexts(p: Project, a: Annotation): string[] {
  const out: string[] = [];
  if (a.name) out.push(a.name);
  for (const entry of a.entries) out.push(entry.key, entry.value);
  if (a.type) {
    out.push(a.type.typeId);
    const resolved = typeOfAnnotation(p, a);
    if (resolved) out.push(resolved.type.name);
    collectText(meaningValues(p, a) ?? undefined, out);
  }
  return out;
}

/** Containers whose name or file is `query` (ignoring accents and case). */
export function containersNamed(p: Project, query: string): ProjectContainer[] {
  const folded = fold(query);
  return p.containers.filter(
    (i) =>
      (i.name !== null && fold(i.name) === folded) ||
      (i.file !== null &&
        (fold(i.file) === folded || fold(i.file.split('/').pop() ?? '') === folded)),
  );
}

/** Short code or full reference (`mapping://project/i/code`); one from another project does not match. */
function matchContainerCode(refs: Refs, query: string) {
  const parsed = parseRef(query);
  if (parsed?.kind !== 'i')
    return matchShortCode(refs.project, 'i', query.replace(/^i\//, ''));
  if (parsed.project !== null && fold(parsed.project) !== fold(refs.projectName))
    return [];
  return matchShortCode(refs.project, 'i', parsed.code);
}

export function findContainer(refs: Refs, query: string): ProjectContainer {
  const p = refs.project;
  const index = projectIndex(p);
  const direct = index.containers.get(query);
  if (direct) return direct;
  const byName = containersNamed(p, query);
  if (byName.length === 1) return byName[0]!;
  const coded = matchContainerCode(refs, query);
  if (coded.length === 1) return index.containers.get(coded[0]!.id)!;
  throw new ToolError(
    byName.length > 1 || coded.length > 1 ? 'ambiguous-image' : 'not-found',
    `container not found or ambiguous: ${query}`,
    { containers: p.containers.map((i) => i.name ?? i.file ?? CONTAINER_LABEL) },
  );
}

/** Markings (arrows excluded) whose name is `query` (ignoring accents and case). */
function markingsNamed(p: Project, query: string): readonly string[] {
  const folded = fold(query);
  return p.markings
    .filter((m) => m.name !== null && fold(m.name) === folded)
    .map((m) => m.id);
}

/** Ids a reference (`mapping://project/m/code`, `m/code`) or a short code matches; one from another project matches none. */
function matchMarkingCode(refs: Refs, query: string): readonly string[] {
  const parsed = parseRef(query);
  if (parsed === null) return [];
  if (parsed.kind !== null && parsed.kind !== 'm') {
    throw new ToolError(
      'wrong-kind',
      `the reference is to a ${parsed.kind}, not a marking`,
      {
        kind: parsed.kind,
      },
    );
  }
  if (parsed.project !== null && fold(parsed.project) !== fold(refs.projectName))
    return [];
  return matchShortCode(refs.project, 'm', parsed.code).map((c) => c.id);
}

/**
 * The marking a reference, short code, id or unique name points to (scope `marking` of `export_format`). A code
 * or name shared by several is `ambiguous-ref` with their references; an arrow is `wrong-kind`.
 */
export function findMarking(refs: Refs, query: string): Marking {
  const index = projectIndex(refs.project);
  const found = new Set<string>();
  if (index.markings.has(query) || index.arrows.has(query)) found.add(query);
  else {
    // A name only one marking has wins (as for a container); the code and the reference are tried when the name
    // gives none or several, together with those.
    const named = markingsNamed(refs.project, query);
    if (named.length === 1) found.add(named[0]!);
    else {
      named.forEach((id) => found.add(id));
      matchMarkingCode(refs, query).forEach((id) => found.add(id));
    }
  }
  if (found.size === 0) {
    throw new ToolError('not-found', `marking not found: ${query}`, { marking: query });
  }
  if (found.size > 1) {
    throw new ToolError(
      'ambiguous-ref',
      `${found.size} markings match ${query}: use the full reference of one of them`,
      { ref: query, candidates: [...found].slice(0, 20).map((id) => refs.ref('m', id)) },
    );
  }
  const id = [...found][0]!;
  const marking = index.markings.get(id);
  if (marking) return marking;
  throw new ToolError(
    'wrong-kind',
    `${query} is an arrow, not a marking: pass the marking an arrow points to`,
    { ref: refs.ref('m', id) },
  );
}

function matchesType(p: Project, a: Annotation, query: string): boolean {
  if (!a.type) return false;
  const wanted = fold(query);
  const resolved = typeOfAnnotation(p, a);
  return (
    fold(a.type.typeId) === wanted ||
    fold(`${a.type.specId}/${a.type.typeId}`) === wanted ||
    (resolved !== null && fold(resolved.type.name) === wanted)
  );
}

/** The ids of the tags a `tag` filter names: an id, `set/name`, or a name in any set (without case or accents). */
function tagIdsNamed(p: Project, query: string): ReadonlySet<string> {
  const tags = p.tags ?? [];
  const byId = tags.filter((t) => t.id === query);
  if (byId.length > 0) return new Set(byId.map((t) => t.id));
  const slash = query.indexOf('/');
  const set = slash > 0 ? query.slice(0, slash) : null;
  const wanted = fold(slash > 0 ? query.slice(slash + 1).trim() : query.trim());
  const found = tags.filter(
    (t) => (set === null || t.set === set) && fold(t.name) === wanted,
  );
  if (found.length === 0) {
    throw new ToolError('unknown-tag', `the project has no tag ${query}`, {
      tag: query,
      hint: 'see `tags` in get_project; a name, `set/name` or an id',
    });
  }
  return new Set(found.map((t) => t.id));
}

/** Does a `tagSet` field of the annotation hold one of the tags? */
function holdsTag(p: Project, a: Annotation, ids: ReadonlySet<string>): boolean {
  const type = typeOfAnnotation(p, a)?.type;
  if (!type || a.values === null) return false;
  return type.fields.some((f) => {
    const value = f.type === 'tagSet' ? a.values?.[f.key] : undefined;
    return (
      Array.isArray(value) && value.some((id) => typeof id === 'string' && ids.has(id))
    );
  });
}

/** Markings depth-first (the parent before its children), container by container. */
function inDisplayOrder(
  p: Project,
  only: ProjectContainer | null,
  canvas: boolean,
): Marking[] {
  const children = projectIndex(p).children;
  const result: Marking[] = [];
  const visit = (marking: Marking) => {
    result.push(marking);
    for (const child of children.get(marking.id) ?? []) visit(child);
  };
  if (canvas) {
    for (const root of projectIndex(p).canvasRoots) visit(root);
    return result;
  }
  const containers = only ? [only] : p.containers;
  for (const container of containers) {
    for (const root of children.get(null) ?? []) {
      if (root.containerId === container.id) visit(root);
    }
  }
  return result;
}

/** The `floating` and `decorative` filters: `undefined` keeps both kinds. */
function matchesFlags(marking: Marking, filters: MarkingFilters): boolean {
  return (
    (filters.floating === undefined || marking.floating === filters.floating) &&
    (filters.decorative === undefined || marking.decorative === filters.decorative)
  );
}

export function listMarkings(
  refs: Refs,
  filters: MarkingFilters,
): Record<string, unknown> {
  const p = refs.project;
  const index = projectIndex(p);
  const issues = projectIssuesWithDrawings(refs.loaded);

  if (filters.container !== undefined && filters.image !== undefined) {
    throw new ToolError(
      'invalid-arguments',
      'provide `container` (the old `image` is also accepted), not both',
    );
  }
  const containerQuery = filters.container ?? filters.image;
  if (filters.canvas === true && containerQuery !== undefined) {
    throw new ToolError(
      'invalid-arguments',
      '`canvas` does not combine with `container` (nor with the old `image`): choose one of the two',
    );
  }
  const container =
    containerQuery !== undefined ? findContainer(refs, containerQuery) : null;
  let layerId: string | null = null;
  if (filters.layer !== undefined) {
    const wanted = fold(filters.layer);
    const layer = p.layers.find(
      (l) =>
        l.id === filters.layer || fold(l.name) === wanted || l.spec?.layerId === wanted,
    );
    if (!layer) {
      throw new ToolError('not-found', `layer not found: ${filters.layer}`, {
        layers: p.layers.map((l) => ({ id: l.id, name: l.name })),
      });
    }
    layerId = layer.id;
  }
  const pageId = filters.page !== undefined ? findPage(p, filters.page).id : null;
  const text = filters.text !== undefined ? fold(filters.text.trim()) : '';
  const tagIds = filters.tag !== undefined ? tagIdsNamed(p, filters.tag) : null;
  const byAnnotation =
    layerId !== null ||
    filters.annotationType !== undefined ||
    filters.incomplete === true ||
    tagIds !== null;

  // Floating ones live on the canvas: asking only for floating ones, with no container, looks at the canvas.
  const canvasSpace =
    filters.canvas === true || (filters.floating === true && container === null);
  const inScope = inDisplayOrder(p, container, canvasSpace).filter(
    (marking) => pageId === null || index.pageOf.get(marking.id) === pageId,
  );
  const matching = inScope.filter((marking) => {
    if (!matchesFlags(marking, filters)) return false;
    let candidates = index.annotationsByMarking.get(marking.id) ?? [];
    if (byAnnotation) {
      candidates = candidates.filter(
        (a) =>
          (layerId === null || a.layerId === layerId) &&
          (filters.annotationType === undefined ||
            matchesType(p, a, filters.annotationType)) &&
          (filters.incomplete !== true || issues.has(a.id)) &&
          (tagIds === null || holdsTag(p, a, tagIds)),
      );
      if (candidates.length === 0) return false;
    }
    if (text === '') return true;
    if (fold(marking.name ?? '').includes(text)) return true;
    return candidates.some((a) =>
      annotationTexts(p, a).some((value) => fold(value).includes(text)),
    );
  });

  const limit = Math.min(
    Math.max(Math.trunc(filters.limit ?? DEFAULT_LIMIT), 1),
    MAX_LIMIT,
  );
  const offset = Math.max(Math.trunc(filters.offset ?? 0), 0);
  const page = matching.slice(offset, offset + limit);
  return {
    project: refs.projectName,
    total: matching.length,
    offset,
    returned: page.length,
    ...(offset + page.length < matching.length
      ? { truncated: true, nextOffset: offset + page.length }
      : {}),
    markings: page.map((m) => markingRow(refs, m)),
    ...(filters.image !== undefined
      ? {
          warnings: [
            {
              code: 'deprecated-argument',
              message: 'the `image` filter of list_markings is old: use `container`',
            },
          ],
        }
      : {}),
  };
}
