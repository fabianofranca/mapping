import {
  createMirror,
  placementBeside,
  placementNear,
  projectIndex,
  renameContainer,
  setImageSource,
  type ExternalSource,
  type Placement,
  type Project,
} from '../src/model';
import { ToolError } from './errors';

// `mirrorOf` of `add_container` (stage #5513, decision 12): a mirror takes its image, size and settings from
// its original, so the operation refuses any of its own and `update_container` never changes the link.

const OWN_CONTENT = [
  'file',
  'base64',
  'fileName',
  'background',
  'width',
  'height',
  'drawingMode',
  'density',
  'direction',
  'classes',
  'variantOf',
] as const;

export function refuseMirrorContent(op: Readonly<Record<string, unknown>>): void {
  const given = OWN_CONTENT.filter((key) => op[key] !== undefined);
  if (given.length === 0) return;
  throw new ToolError(
    'invalid-arguments',
    `mirrorOf: a mirror takes its image, size and settings from the original: drop ${given.map((key) => `\`${key}\``).join(', ')}`,
    { fields: given },
  );
}

/** What a deletion summary says about the mirrors that go along; nothing without mirrors. */
export function mirrorsGone(count: {
  readonly mirrors: number;
  readonly mirrorMarkings: number;
}): string {
  return count.mirrors === 0
    ? ''
    : `, ${count.mirrors} mirror(s) with ${count.mirrorMarkings} marking(s)`;
}

/** `mirrorOf` never changes: a mirror is deleted and another one added. */
export function refuseMirrorChange(op: { readonly mirrorOf?: unknown }): void {
  if (op.mirrorOf === undefined) return;
  throw new ToolError(
    'invalid-arguments',
    'mirrorOf: only `add_container` sets it; a mirror cannot be turned into another container (delete it and add one)',
  );
}

export interface AddMirrorArgs {
  readonly id: string;
  /** The container named in `mirrorOf`; a mirror stands for its original. */
  readonly of: string;
  readonly pageId?: string;
  readonly beside?: string;
  readonly center?: { readonly x: number; readonly y: number };
  readonly name?: string;
  readonly source?: ExternalSource | null;
}

/** Where `beside` or `center` puts the mirror (with neither, the model's default: right of the original). */
function askedPlacement(p: Project, args: AddMirrorArgs): Placement | undefined {
  const containers = projectIndex(p).containers;
  const asked = containers.get(args.of)!;
  const original = containers.get(asked.mirrorOf ?? asked.id)!;
  if (args.beside !== undefined) return placementBeside(p, original, args.beside, true);
  if (args.center === undefined) return undefined;
  return placementNear(
    p,
    original,
    original.placement.scale,
    args.center,
    undefined,
    args.pageId ?? original.pageId,
    true,
  );
}

export function addMirror(p: Project, args: AddMirrorArgs): Project {
  const placement = askedPlacement(p, args);
  let next = createMirror(p, args.of, {
    id: args.id,
    ...(args.pageId === undefined ? {} : { pageId: args.pageId }),
    ...(placement === undefined ? {} : { placement }),
  });
  if (args.name !== undefined) next = renameContainer(next, args.id, args.name);
  if (args.source !== undefined) next = setImageSource(next, args.id, args.source);
  return next;
}
