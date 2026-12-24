// What the reads say of a mirror container (stage #5513 MI5, decision 19): the `mirrorOf` and `mirrors` rows, and
// the container a mirror shows (its original: file, background and the original's markings).

import { mirrorSource, mirrorsOf, projectIndex } from '../src/model';
import type { Project, ProjectContainer } from '../src/model';
import type { Refs } from './items';
import { findContainer, listMarkings, type MarkingFilters } from './markingList';

type Json = Record<string, unknown>;

/** The container whose file and background `container` shows: the original of a mirror, else itself. */
export function shownContainer(
  p: Project,
  container: ProjectContainer,
): ProjectContainer {
  return mirrorSource(p, container.id) ?? container;
}

/** `{ ref, name, page: { id, name } }` of a container. */
function containerRow(refs: Refs, container: ProjectContainer): Json {
  const page = refs.project.pages.find((p) => p.id === container.pageId)!;
  return {
    ref: refs.ref('i', container.id),
    name: container.name,
    page: { id: page.id, name: page.name },
  };
}

/** `{ mirrorOf }` of a mirror, `{}` of any other container (and of no container at all). */
export function mirrorOfField(refs: Refs, containerId: string | null): Json {
  if (containerId === null) return {};
  const original = mirrorSource(refs.project, containerId);
  return original === null ? {} : { mirrorOf: containerRow(refs, original) };
}

/** `get_container`: `mirrorOf` of a mirror; `mirrors` (empty when none) of any other container. */
export function mirrorFields(refs: Refs, container: ProjectContainer): Json {
  if (mirrorSource(refs.project, container.id) !== null) {
    return mirrorOfField(refs, container.id);
  }
  return {
    mirrors: mirrorsOf(refs.project, container.id).map((m) => containerRow(refs, m)),
  };
}

/** The container of a marking, `null` on the canvas. */
export function containerOfMarking(refs: Refs, markingId: string): string | null {
  return projectIndex(refs.project).markings.get(markingId)?.containerId ?? null;
}

/** `list_markings` with `mirrorOf` at the top when its container filter names a mirror (own markings only). */
export function listMarkingsWithMirror(refs: Refs, filters: MarkingFilters): Json {
  const list = listMarkings(refs, filters);
  const query = filters.container ?? filters.image;
  if (query === undefined) return list;
  return { ...mirrorOfField(refs, findContainer(refs, query).id), ...list };
}
