/**
 * The `action: { open }` node key (RN4 of #4150, decisions 11 to 13): a node that opens an address when the person
 * clicks it on the canvas or in the viewer. Pure functions, no DOM: the engine reads the address with `linkOf`, the
 * scene node carries it as `href`, and `linkBoxesOf` lists the boxes of an instance (the geometry every surface shares).
 * Opening a tab and navigating live in `src/canvas/` and the app.
 */
import { linkKind } from '../markdown';
import type { Box } from './box';
import {
  IDENTITY,
  hasChildren,
  multiply,
  nodeMatrix,
  type Matrix,
  type SceneNode,
} from './scene';

/** A clickable box of an instance (component units, in the root's space) and the address it opens. */
export interface LinkBox {
  readonly box: Box;
  readonly href: string;
}

/** The text of an `open` that is live: an absolute `http(s)://` address or a `mapping://` reference. */
export function isLiveLink(text: string): boolean {
  const kind = linkKind(text);
  return kind === 'external' || kind === 'mapping';
}

/**
 * Reads the evaluated `open` value: `href` when it is a live link, `{}` when it is empty (no link and no warning) and
 * `invalid` (the text, for the warning) for anything else.
 */
export function linkOf(value: unknown): { href?: string; invalid?: string } {
  if (value === undefined || value === null || value === '') return {};
  const text = String(value);
  const trimmed = text.trim();
  if (trimmed === '') return {};
  return isLiveLink(trimmed) ? { href: trimmed } : { invalid: text };
}

/** The bounding box of the node's box (`width` × `height`) through the matrix, normalized (a mirror flips the sign). */
function boxThrough(m: Matrix, width: number, height: number): Box {
  const xs = [0, width].flatMap((x) =>
    [0, height].map((y) => m[0] * x + m[2] * y + m[4]),
  );
  const ys = [0, width].flatMap((x) =>
    [0, height].map((y) => m[1] * x + m[3] * y + m[5]),
  );
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

function intersect(a: Box, b: Box | undefined): Box {
  if (b === undefined) return a;
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
  };
}

/**
 * The link boxes of a scene, in the root's space, in tree order: where each node is **drawn** (its matrix with the
 * `rotation` and the `scale`, a `path`'s viewBox scale and a mirror included, as the bounding box), cut by the
 * `clip` of the ancestor frames (their `clipBox` when they have one). A box cut to nothing is left out. A hidden
 * node never reaches the scene, so it has none. An empty list when the scene has no link.
 */
export function linkBoxesOf(root: SceneNode): LinkBox[] {
  const out: LinkBox[] = [];
  const visit = (node: SceneNode, parent: Matrix, clip: Box | undefined): void => {
    const matrix = multiply(parent, nodeMatrix(node));
    if (node.href !== undefined) {
      const box = intersect(boxThrough(matrix, node.width, node.height), clip);
      if (box.width > 0 && box.height > 0) out.push({ box, href: node.href });
    }
    if (!hasChildren(node)) return;
    const own =
      node.type === 'frame' && node.clip
        ? boxThrough(matrix, node.width, node.height)
        : undefined;
    const next = own === undefined ? clip : intersect(own, clip);
    for (const child of node.children) visit(child, matrix, next);
  };
  visit(root, IDENTITY, undefined);
  return out;
}
