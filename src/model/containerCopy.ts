import { fail } from './errors';
import { snapPlacement } from './geometry';
import type { ProjectContainer } from './types';

// The copy of a container (stage #3249, decision 10): a new id, a new unique file name from the caller's map (the
// model never reads a file), the fields a copy keeps and none of the ones that tie it to the original. Its markings
// and annotations are copied by the paste, with their new ids. Pure.

export interface ContainerCopyArgs {
  /** The copy's id. */
  readonly id: string;
  /** The page the copy lives on: the open page. */
  readonly pageId: string;
  /** Each original file's new name (`login.png` to `login-2.png`: the caller's `uniqueImageFile`). */
  readonly files: ReadonlyMap<string, string>;
  /** The canvas shift of the block the copy belongs to, in canvas units. */
  readonly dx: number;
  readonly dy: number;
}

/** The new file name of the original's file: `null` for a container with no file, `invalid-arguments` when the map lacks it. */
function copiedFile(
  c: ProjectContainer,
  files: ReadonlyMap<string, string>,
): string | null {
  if (c.file === null) return null;
  return files.get(c.file) ?? fail('invalid-arguments', `no new file name for ${c.file}`);
}

/**
 * The copy of a container: kept `name`, `width`, `height`, `placement.scale`, `markingColor`, `locked`, `background`,
 * `drawingMode`, `density`, `direction` and `classes`; dropped `source` and `variantGroup`; `parentId` null (the settle
 * gives it) and the placement shifted by the block's `dx` and `dy`.
 */
export function copiedContainer(
  c: ProjectContainer,
  args: ContainerCopyArgs,
): ProjectContainer {
  const { variantGroup, ...kept } = c;
  void variantGroup;
  return {
    ...kept,
    id: args.id,
    file: copiedFile(c, args.files),
    pageId: args.pageId,
    parentId: null,
    source: null,
    placement: snapPlacement({
      x: c.placement.x + args.dx,
      y: c.placement.y + args.dy,
      scale: c.placement.scale,
    }),
  };
}
