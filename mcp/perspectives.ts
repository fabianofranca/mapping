import {
  arrowShownIn,
  perspectiveArrowOf,
  perspectiveRootSet,
  projectIndex,
  type Perspective,
  type Project,
} from '../src/model';
import { ToolError } from './errors';
import { findPage, pageEntry, pageView } from './pages';
import type { Refs } from './items';

// Perspectives (v16, stage #659): reading them; the batch writes them through `perspectiveOps.ts` (stage #2802). The Main one is the project itself and does not appear in
// `perspectives` (it always exists, shows everything). The "Only me" perspectives stay in the browser and do not
// exist here. Nothing in this file writes `mapping.json`.

type Json = Record<string, unknown>;

/** Reference of the root: container (`i`) or marking (`m`). */
function rootRef(refs: Refs, root: string): string {
  const isContainer = projectIndex(refs.project).containers.has(root);
  return refs.ref(isContainer ? 'i' : 'm', root);
}

function hiddenLayersView(p: Project, perspective: Perspective): Json[] {
  const names = new Map(p.layers.map((l) => [l.id, l.name]));
  return perspective.hiddenLayers.map((id) => ({ id, name: names.get(id) ?? null }));
}

function countRoots(p: Project, perspective: Perspective): number {
  const index = projectIndex(p);
  let count = 0;
  for (const root of perspectiveRootSet(perspective)) {
    if (index.rootOf.get(root) === root) count++;
  }
  return count;
}

/** `perspectives` of `get_project`: id, name, how many roots and the hidden layers. */
export function perspectiveSummaries(refs: Refs): Json[] {
  const p = refs.project;
  return p.perspectives.map((perspective) => ({
    id: perspective.id,
    name: perspective.name,
    roots: countRoots(p, perspective),
    hiddenLayers: hiddenLayersView(p, perspective),
  }));
}

/** `arrivals` of `get_project`: the "Came from…" marks that the Main one still shows. */
export function arrivalsView(refs: Refs): Json[] {
  const p = refs.project;
  const index = projectIndex(p);
  return p.arrivals.map((arrival) => {
    const marking = index.markings.get(arrival.root);
    const container = index.containers.get(arrival.root);
    return {
      root: rootRef(refs, arrival.root),
      name: marking?.name ?? container?.name ?? null,
      from: arrival.from,
      fromName: arrival.fromName,
      perspectiveExists: p.perspectives.some((x) => x.id === arrival.from),
    };
  });
}

/** `perspective-not-found`: names the project's perspectives (`id`, `name`) so the agent can pick one. */
export function perspectiveNotFound(p: Project, query: string): ToolError {
  return new ToolError('perspective-not-found', `perspective not found: ${query}`, {
    perspectives: p.perspectives.map((x) => ({ id: x.id, name: x.name })),
    hint: 'see `perspectives` in get_project; the Main perspective is not a saved perspective (it is the project itself) and the "Only me" ones stay in the browser',
  });
}

/** Finds the perspective by id or, failing that, by name (case-insensitive). */
export function findPerspective(p: Project, query: string): Perspective {
  const lower = query.trim().toLocaleLowerCase();
  const found =
    p.perspectives.find((x) => x.id === query) ??
    p.perspectives.find((x) => x.name.toLocaleLowerCase() === lower);
  if (found) return found;
  throw perspectiveNotFound(p, query);
}

/**
 * The perspective a batch operation cites: id, name or the `$alias` of an `add_perspective` earlier in the
 * batch (`aliasId` turns the alias into the id, or throws the batch's alias errors).
 */
export function resolvePerspective(
  p: Project,
  text: string,
  aliasId: (alias: string) => string,
): Perspective {
  const wanted = text.trim();
  if (!wanted.startsWith('$')) return findPerspective(p, text);
  const id = aliasId(wanted);
  const found = p.perspectives.find((x) => x.id === id);
  if (found) return found;
  throw perspectiveNotFound(p, wanted);
}

/** A root of a perspective: reference, kind, name, position and page. */
function rootView(refs: Refs, item: Perspective['items'][number]): Json {
  const index = projectIndex(refs.project);
  const container = index.containers.get(item.root);
  const marking = index.markings.get(item.root);
  return {
    ref: rootRef(refs, item.root),
    kind: container ? 'container' : 'marking',
    name: container?.name ?? marking?.name ?? null,
    x: item.x,
    y: item.y,
    ...pageEntry(refs.project, item.root),
  };
}

/** `get_perspective`: the roots with their position and page (those of `pageQuery` only, when given) and the hidden layers. */
export function perspectiveDetail(
  refs: Refs,
  perspective: Perspective,
  pageQuery?: string,
): Json {
  const p = refs.project;
  const index = projectIndex(p);
  const page = pageQuery === undefined ? null : findPage(p, pageQuery);
  const missing = perspective.items
    .filter((item) => index.rootOf.get(item.root) !== item.root)
    .map((item) => item.root);
  const missingSet = new Set(missing);
  const roots = perspective.items
    .filter((item) => !missingSet.has(item.root))
    .filter((item) => page === null || index.pageOf.get(item.root) === page.id)
    .map((item) => rootView(refs, item));
  return {
    id: perspective.id,
    name: perspective.name,
    ...(page === null ? {} : { page: pageView(page) }),
    hiddenLayers: hiddenLayersView(p, perspective),
    roots,
    ...(missing.length > 0 ? { missing } : {}),
  };
}

/** In which perspectives the root appears, with its position in each one. */
export function perspectivesOfRoot(p: Project, root: string): Json[] {
  return p.perspectives.flatMap((perspective) => {
    const item = perspective.items.find((x) => x.root === root);
    return item
      ? [{ id: perspective.id, name: perspective.name, x: item.x, y: item.y }]
      : [];
  });
}

/**
 * In which perspectives the arrow appears (both ends in the view), with the `style` it shows there (the perspective's
 * own, or Full's) and whether the perspective has its own layout of it (`ownLayout`, stage #2798).
 */
export function perspectivesOfArrow(p: Project, arrowId: string): Json[] {
  const arrow = projectIndex(p).arrows.get(arrowId);
  return p.perspectives
    .filter((perspective) => arrowShownIn(p, perspective, arrowId))
    .map((perspective) => {
      const own = perspectiveArrowOf(perspective, arrowId);
      return {
        id: perspective.id,
        name: perspective.name,
        style: own?.style ?? arrow?.style,
        ownLayout: own !== undefined,
      };
    });
}

/** `root` (reference) and `perspectives` of an item (container or marking). */
export function rootInfo(refs: Refs, itemId: string): Json {
  const p = refs.project;
  const root = projectIndex(p).rootOf.get(itemId);
  if (root === undefined) return { root: null, perspectives: [] };
  return { root: rootRef(refs, root), perspectives: perspectivesOfRoot(p, root) };
}
