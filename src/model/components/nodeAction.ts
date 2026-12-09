/**
 * The `action: { open }` node key (RN4 of #4150, decisions 11 to 13): a node that opens an address when the person
 * clicks it on the canvas or in the viewer. Pure functions, no DOM: the engine reads the address with `linkOf`, the
 * scene node carries it as `href`, and `linkBoxesOf` lists the boxes of an instance (the geometry every surface shares).
 * Opening a tab and navigating live in `src/canvas/` and the app.
 */
import { linkKind } from '../markdown';
import type { Box } from './box';
import { hasChildren, type SceneNode } from './scene';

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
  return isLiveLink(text) ? { href: text } : { invalid: text };
}

/**
 * The link boxes of a scene, in the root's space (translations only, like `absoluteBoxes`), in tree order. A hidden
 * node never reaches the scene, so it has none. An empty list when the scene has no link.
 */
export function linkBoxesOf(root: SceneNode): LinkBox[] {
  const out: LinkBox[] = [];
  const visit = (node: SceneNode, ox: number, oy: number): void => {
    const x = ox + node.transform[4];
    const y = oy + node.transform[5];
    if (node.href !== undefined)
      out.push({
        box: { x, y, width: node.width, height: node.height },
        href: node.href,
      });
    if (hasChildren(node)) for (const child of node.children) visit(child, x, y);
  };
  visit(root, 0, 0);
  return out;
}
