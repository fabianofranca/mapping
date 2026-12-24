import type { FrameNode, SceneNode } from '../../src/model/components/scene';

type Rec = Record<string, unknown>;

/** Whether the node puts something on screen: text, a path, or a frame with paint or effects. */
const paints = (n: Rec): boolean =>
  n.type === 'text' ||
  n.type === 'path' ||
  ['fills', 'effects'].some((k) => ((n[k] as unknown[] | undefined)?.length ?? 0) > 0) ||
  n.stroke !== undefined;

/**
 * The painted nodes of a scene in paint order, with absolute positions, without ids and children: two drawings that only
 * differ in layout wrappers (the slot frames of C4 of #5493) give the same list.
 */
export function paintedNodes(root: FrameNode): Rec[] {
  const out: Rec[] = [];
  const visit = (node: SceneNode, x: number, y: number): void => {
    const { id: _id, children, ...rest } = node as unknown as Rec;
    void _id;
    if (rest.visible === false || rest.opacity === 0) return;
    const own = node as { x?: number; y?: number };
    const at = { x: x + (own.x ?? 0), y: y + (own.y ?? 0) };
    if (node === root || paints(rest)) out.push({ ...rest, ...at });
    for (const child of (children as SceneNode[] | undefined) ?? [])
      visit(child, at.x, at.y);
  };
  visit(root, 0, 0);
  return out;
}
