import { computed, type ReadonlySignal } from '@preact/signals';
import {
  applySpecialization,
  createMarking,
  createPage,
  createProject,
  projectIndex,
  projectLayerFor,
  type Annotation,
  type CatalogEntry,
  type JsonValue,
  type Marking,
  type Project,
  type Signer,
  type Spec,
  type SpecColumn,
  type TypedValues,
} from '../model';
import { createProjectStore, type ProjectStore } from './history';
import { createProjectActions, type ProjectActions } from './project';
import { isSample, withoutGoneSamples, withSamples } from './scratchSamples';

// The Catalog Playground's scratch project (stage #5789, decisions 45 to 47): a project store in memory, with no
// session, file or app undo, holding a copy of the open project (or an empty one with the library applied) plus one
// loose marking with one annotation of the type on a page of its own. Nothing here reaches the open project.

export interface ScratchOptions {
  readonly spec: Spec;
  readonly entry: CatalogEntry;
  /** The open project; `null` on the home screen. */
  readonly open: Project | null;
  /** The session's person, the marking's author. */
  readonly author?: () => Signer | null;
  readonly now?: () => string;
}

export interface ScratchProject {
  readonly store: ProjectStore;
  readonly actions: ProjectActions;
  readonly project: ReadonlySignal<Project>;
  readonly annotationId: string;
  /** Writes a whole field value as the form gives it (valid or not, like the form's own state did). */
  write(key: string, value: JsonValue): void;
  /** The open project changed: remakes the copy and keeps what was tried. */
  sync(open: Project | null): void;
  /**
   * Back to the start: the preview values, without the tried tags and styles. `current` is the catalog's entry
   * when it was rebuilt since the scratch was made.
   */
  restore(current?: CatalogEntry): void;
}

/** What was tried: the scratch marking and annotation, and the styles and tags the source does not have. */
interface Tried {
  readonly marking: Marking;
  readonly annotation: Annotation;
  readonly styles: NonNullable<Project['styles']>;
  readonly tags: NonNullable<Project['tags']>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The preview value with an `_id` on every table row, at any depth: the rows are only read with one. */
function withRowIds(field: SpecColumn, value: unknown): unknown {
  if (field.type === 'object' && isRecord(value)) {
    return valuesWithRowIds(field.fields, value);
  }
  if (field.type !== 'table' || !Array.isArray(value)) return value;
  return value.map((row: unknown) =>
    isRecord(row)
      ? { _id: crypto.randomUUID(), ...valuesWithRowIds(field.columns, row) }
      : row,
  );
}

function valuesWithRowIds(
  fields: readonly SpecColumn[],
  values: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...values };
  for (const field of fields) {
    if (field.key in out) out[field.key] = withRowIds(field, out[field.key]);
  }
  return out;
}

/** The component's size as a marking's: whole pixels, at least 1. The drawing keeps the size asked for. */
function markingSize(entry: CatalogEntry): { width: number; height: number } {
  const { width, height } = entry.component?.size ?? { width: 1, height: 1 };
  return { width: Math.ceil(width), height: Math.ceil(height) };
}

/** The copy the marking goes into: the open project with the library applied, plus the scratch page. */
function baseOf(options: ScratchOptions, open: Project | null, pageId: string): Project {
  const { spec, entry } = options;
  const at = options.now?.() ?? new Date().toISOString();
  const from = open ?? createProject({ name: entry.type.name, now: at });
  const applied = from.specializations.some((s) => s.id === spec.id)
    ? from
    : applySpecialization(from, spec);
  const sampled = withSamples(applied, { specId: spec.id, typeId: entry.type.id }, open);
  return createPage(sampled, { id: pageId, name: `scratch-${pageId}` });
}

/** The annotation's layer in this copy. */
function layerIdOf(p: Project, options: ScratchOptions): string {
  const { spec, entry } = options;
  return projectLayerFor(p, spec.id, entry.layerId)?.id ?? entry.layerId;
}

/** What the person added: not the source's, and not a sample (the copy makes those again). */
function addedSince<T extends { readonly id: string }>(
  now: readonly T[] | undefined,
  source: readonly T[] | undefined,
): readonly T[] {
  const known = new Set((source ?? []).map((item) => item.id));
  return (now ?? []).filter((item) => !known.has(item.id) && !isSample(item.id));
}

/** The copy with what was tried back in it; an empty list is never written. */
function withTried(base: Project, tried: Tried, options: ScratchOptions): Project {
  const annotation = { ...tried.annotation, layerId: layerIdOf(base, options) };
  const styles = [...(base.styles ?? []), ...tried.styles];
  const tags = [...(base.tags ?? []), ...tried.tags];
  const made: Project = {
    ...base,
    ...(tried.styles.length > 0 ? { styles } : {}),
    ...(tried.tags.length > 0 ? { tags } : {}),
    markings: [...base.markings, tried.marking],
  };
  return {
    ...made,
    annotations: [...base.annotations, withoutGoneSamples(annotation, made)],
  };
}

export function createScratchProject(options: ScratchOptions): ScratchProject {
  const { spec, entry } = options;
  const store = createProjectStore({
    ...(options.author === undefined ? {} : { author: options.author }),
    ...(options.now === undefined ? {} : { now: options.now }),
  });
  const pageId = crypto.randomUUID();
  const markingId = crypto.randomUUID();
  const annotationId = crypto.randomUUID();
  let source = options.open;

  /** The loose marking and its annotation, made by an operation so the store stamps the author. */
  const mount = (p: Project, current: CatalogEntry): Project => {
    const marked = createMarking(
      p,
      {
        id: markingId,
        containerId: null,
        pageId,
        rect: { x: 0, y: 0, ...markingSize(current) },
      },
      // A divider or a progress bar is thinner than a marking drawn by hand may be.
      { minSize: { width: 1, height: 1 } },
    );
    const values = valuesWithRowIds(current.type.fields, current.previewValues ?? {});
    const annotation: Annotation = {
      id: annotationId,
      markingId,
      layerId: layerIdOf(marked, options),
      name: null,
      parentAnnotationId: null,
      parentRole: null,
      type: { specId: spec.id, typeId: entry.type.id },
      values: values as TypedValues,
      entries: [],
    };
    return { ...marked, annotations: [...marked.annotations, annotation] };
  };
  const restore = (current = entry) => {
    store.load(baseOf(options, source, pageId));
    store.apply((p) => mount(p, current));
  };
  restore();

  const loaded = store.project;
  const project = computed(() => loaded.value!);
  const tried = (): Tried => {
    const p = project.peek();
    const index = projectIndex(p);
    return {
      marking: index.markings.get(markingId)!,
      annotation: index.annotations.get(annotationId)!,
      styles: addedSince(p.styles, source?.styles),
      tags: addedSince(p.tags, source?.tags),
    };
  };
  return {
    store,
    actions: createProjectActions(store),
    project,
    annotationId,
    write(key, value) {
      store.apply((p) => ({
        ...p,
        annotations: p.annotations.map((a) =>
          a.id === annotationId ? { ...a, values: { ...a.values, [key]: value } } : a,
        ),
      }));
    },
    sync(open) {
      if (open === source) return;
      const kept = tried();
      source = open;
      store.load(withTried(baseOf(options, open, pageId), kept, options));
    },
    restore,
  };
}
