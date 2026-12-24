// Mirror containers (schema v36, stage #5513, decisions 8 to 12): the creation. The lookups and the follow are in
// `mirrorIndex.ts`; the other operations (delete, resize, copy, variants) are in their own modules.
import {
  checkPlacement,
  overlappingContainer,
  placementAtRight,
  placementBeside,
} from './containers';
import { fail } from './errors';
import { snapPlacement } from './geometry';
import { settleFrom, type SettleOptions } from './hierarchySettle';
import { withSettings } from './mirrorInvariants';
import { requirePage } from './pages';
import { findById } from './project';
import { idInUse } from './projectIndex';
import type { Placement, Project, ProjectContainer } from './types';

export { followOriginals, hasMirrors, mirrorSource, mirrorsOf } from './mirrorIndex';

export interface CreateMirrorArgs {
  readonly id: string;
  /** Page of the mirror (default: the original's). */
  readonly pageId?: string;
  /** Position and scale (default: right of the original, with its scale, at the nearest free spot). */
  readonly placement?: Placement;
}

/** Where the mirror is born: as asked (on a free spot), beside the original, or right of all on another page. */
function mirrorPlacement(
  p: Project,
  original: ProjectContainer,
  pageId: string,
  asked: Placement | undefined,
): Placement {
  if (asked === undefined) {
    return pageId === original.pageId
      ? placementBeside(p, original, original.id, true)
      : placementAtRight(p, original.placement.scale, undefined, pageId);
  }
  checkPlacement(asked);
  return snapPlacement(asked);
}

/**
 * A mirror of `originalId` (of its original, when that one is a mirror: never a chain), with no file and no
 * background, the original's size and settings, and a name, lock and color of its own.
 */
export function createMirror(
  p: Project,
  originalId: string,
  args: CreateMirrorArgs,
  options?: SettleOptions,
): Project {
  if (idInUse(p, args.id)) fail('duplicate-id', args.id);
  const asked = findById(p.containers, originalId);
  const original =
    asked.mirrorOf == null ? asked : findById(p.containers, asked.mirrorOf);
  const pageId = args.pageId ?? original.pageId;
  requirePage(p, pageId);
  const bare: ProjectContainer = {
    id: args.id,
    name: null,
    parentId: null,
    pageId,
    markingColor: null,
    locked: false,
    source: null,
    file: null,
    background: null,
    width: original.width,
    height: original.height,
    placement: mirrorPlacement(p, original, pageId, args.placement),
  };
  const mirror = { ...withSettings(bare, original), mirrorOf: original.id };
  const next = { ...p, containers: [...p.containers, mirror] };
  if (args.placement !== undefined) {
    const overlap = overlappingContainer(next, mirror.id, mirror.placement);
    if (overlap) fail('image-overlap', undefined, { containerId: overlap.id });
  }
  return settleFrom(p, next, options);
}
