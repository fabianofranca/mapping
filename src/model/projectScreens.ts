import { effectiveContainerClasses } from './containerClasses';
import { treeMembers, treeRoots } from './materializedTrees';
import { projectIndex } from './projectIndex';
import { findSpecType } from './specLookup';
import type { Project } from './types';

// The screens of a project (stage #3591, SP3, decision 18): the containers that hold at least one materialized
// tree (`treeRoots`), each with how many trees and nodes it has, the types of the roots, the other containers
// of its variant group and the classes that apply to it. `list_patterns` lists them next to the library
// patterns and `get_tree` reads one. Pure: lookups through `projectIndex`, `treeRoots` and `treeMembers`.

export interface ProjectScreen {
  readonly containerId: string;
  /** How many trees the container holds. */
  readonly trees: number;
  /** The members of those trees. */
  readonly nodes: number;
  /** `<specId>/<typeId>` of the root of each tree, in the order of the markings; `null`. */
  readonly roots: readonly string[];
  /** The ids of the other containers of its variant group, in the order of the project. */
  readonly variants: readonly string[];
  readonly effectiveClasses: Readonly<Record<string, string>>;
}

export interface ProjectScreensOptions {
  /** Only the screens with an instance of this library. */
  readonly specId?: string | undefined;
}

interface Tally {
  trees: number;
  nodes: number;
  roots: string[];
  specs: Set<string>;
}

/** The type of the marking's own materialized annotation, as `<specId>/<typeId>`, with its library id. */
function typeOf(p: Project, markingId: string): { key: string; specId: string } | null {
  for (const annotation of projectIndex(p).annotationsByMarking.get(markingId) ?? []) {
    if (annotation.type === null || annotation.values === null) continue;
    const { specId, typeId } = annotation.type;
    if (findSpecType(p, annotation.type)?.type.component !== undefined)
      return { key: `${specId}/${typeId}`, specId };
  }
  return null;
}

/** The tally of each container: the trees it holds, from the roots of the project. */
function tallies(p: Project): Map<string, Tally> {
  const { markings } = projectIndex(p);
  const byContainer = new Map<string, Tally>();
  for (const rootId of treeRoots(p)) {
    const containerId = markings.get(rootId)?.containerId ?? null;
    if (containerId === null) continue;
    let tally = byContainer.get(containerId);
    if (tally === undefined) {
      tally = { trees: 0, nodes: 0, roots: [], specs: new Set() };
      byContainer.set(containerId, tally);
    }
    const members = treeMembers(p, rootId);
    tally.trees += 1;
    tally.nodes += members.length;
    const root = typeOf(p, rootId);
    if (root !== null) tally.roots.push(root.key);
    for (const member of members) {
      const type = typeOf(p, member);
      if (type !== null) tally.specs.add(type.specId);
    }
  }
  return byContainer;
}

/**
 * The containers that hold a materialized tree, in the order of the project. A container with only
 * observation markings, or empty, is not a screen. With `specId`, only those with an instance of that library.
 */
export function projectScreens(
  p: Project,
  options: ProjectScreensOptions = {},
): ProjectScreen[] {
  const byContainer = tallies(p);
  const { variantsOf } = projectIndex(p);
  const out: ProjectScreen[] = [];
  for (const container of p.containers) {
    const tally = byContainer.get(container.id);
    if (tally === undefined) continue;
    if (options.specId !== undefined && !tally.specs.has(options.specId)) continue;
    out.push({
      containerId: container.id,
      trees: tally.trees,
      nodes: tally.nodes,
      roots: tally.roots,
      variants: (variantsOf.get(container.id) ?? []).map((v) => v.id),
      effectiveClasses: effectiveContainerClasses(p, container.id),
    });
  }
  return out;
}
