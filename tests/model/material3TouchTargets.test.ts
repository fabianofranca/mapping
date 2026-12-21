import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  createDrawingCache,
  layoutTrees,
  type NewComponentArgs,
} from '../../src/model';
import type { SceneNode } from '../../src/model/components/scene';
import { at, base, catalog, put } from '../support/material3Adoption';

// Decision 15 of #5441 (A2): a control with a minimum touch target lays out at least 48 on the axes of the table, as
// Compose's `minimumInteractiveComponentSize`, and its visible drawing keeps today's size, centered in that frame.

interface Case {
  readonly typeId: string;
  readonly values?: Record<string, unknown>;
  /** The laid-out size on the axes the table gives (the others are not asserted). */
  readonly width?: number;
  readonly height?: number;
  /** The node that is the visible drawing, and its size (it is centered vertically in the laid-out box). */
  readonly node: string;
  readonly visible: { readonly width?: number; readonly height: number };
}

const CASES: readonly Case[] = [
  {
    typeId: 'button',
    values: { contentText: 'Save' },
    height: 48,
    node: 'visible',
    visible: { height: 40 },
  },
  {
    typeId: 'icon-button',
    width: 48,
    height: 48,
    node: 'visible',
    visible: { width: 40, height: 40 },
  },
  {
    typeId: 'icon-toggle-button',
    width: 48,
    height: 48,
    node: 'visible',
    visible: { width: 40, height: 40 },
  },
  { typeId: 'checkbox', height: 48, node: 'mark', visible: { width: 20, height: 20 } },
  { typeId: 'switch', height: 48, node: 'switch', visible: { width: 52, height: 32 } },
  {
    typeId: 'radio-button',
    height: 48,
    node: 'ring',
    visible: { width: 20, height: 20 },
  },
  {
    typeId: 'chip',
    values: { label: 'Chip' },
    height: 48,
    node: 'visible',
    visible: { height: 32 },
  },
  { typeId: 'segmented-button', height: 48, node: 'visible', visible: { height: 40 } },
];

/** A node named `name` under `parent` and its top edge in the root's box (frames are only translated, never rotated). */
const find = (
  parent: SceneNode,
  name: string,
  top = 0,
): { node: SceneNode; top: number } | undefined => {
  if (parent.type !== 'frame') return undefined;
  for (const child of parent.children) {
    const y = top + child.transform[5];
    if (child.name === name) return { node: child, top: y };
    const hit = find(child, name, y);
    if (hit) return hit;
  }
  return undefined;
};

const laid = (c: Case) => {
  const p = put(base(), {
    markingId: 'M',
    typeId: c.typeId,
    rect: { x: 0, y: 0, width: 120, height: 120 },
    values: { ...c.values } as NewComponentArgs['values'],
  });
  return layoutTrees(p, catalog, approximateMeasurer).project;
};

describe('the controls with a minimum touch target occupy 48', () => {
  for (const c of CASES) {
    it(`${c.typeId} lays out at the table's size`, () => {
      const r = at(laid(c), 'M');
      if (c.height !== undefined) expect(r.height).toBe(c.height);
      if (c.width !== undefined) expect(r.width).toBe(c.width);
    });

    it(`${c.typeId} draws its visible size centered in the 48 frame`, () => {
      const project = laid(c);
      const drawing = createDrawingCache()(project, catalog, approximateMeasurer, 0).get(
        'M',
      )!;
      expect(drawing.overflow).toBe(false);
      const hit = find(drawing.root, c.node);
      expect(hit).toBeDefined();
      expect(hit!.node.height).toBe(c.visible.height);
      if (c.visible.width !== undefined) expect(hit!.node.width).toBe(c.visible.width);
      // Centered: the room above the drawing equals the room below it, inside the laid-out box.
      expect(hit!.top * 2 + hit!.node.height).toBe(drawing.root.height);
    });
  }
});

// Decision 14 of #5511 (A3): the chip paints its 32 frame (`visible`), not the 48 root that only lays out.
describe('the chip paints its 32 frame inside its 48', () => {
  const drawn = (values: Record<string, unknown>) => {
    const p = put(base(), {
      markingId: 'M',
      typeId: 'chip',
      rect: { x: 0, y: 0, width: 120, height: 120 },
      values: values as NewComponentArgs['values'],
    });
    const laidOut = layoutTrees(p, catalog, approximateMeasurer).project;
    return createDrawingCache()(laidOut, catalog, approximateMeasurer, 0).get('M')!.root;
  };

  for (const values of [
    { label: 'Chip', composable: 'FilterChip', selected: 'true' },
    { label: 'Chip', composable: 'ElevatedAssistChip' },
    { label: 'Chip', composable: 'AssistChip' },
  ]) {
    it(`${String(values.composable)}: the node with the fill is 32 high and centered, the root paints nothing`, () => {
      const root = drawn(values);
      expect(root.height).toBe(48);
      expect(root.fills).toEqual([]);
      expect(root.stroke).toBeUndefined();
      expect(root.effects).toEqual([]);
      const visible = find(root, 'visible')!;
      expect(visible.node.height).toBe(32);
      // The flat chip paints its outline, the selected and elevated ones their fill: all on this node.
      expect(visible.node.fills.length > 0 || visible.node.stroke !== undefined).toBe(
        true,
      );
      expect(visible.top).toBe(8);
    });
  }

  it('the elevated chip carries its shadow on the 32 frame', () => {
    const visible = find(
      drawn({ label: 'Chip', composable: 'ElevatedAssistChip' }),
      'visible',
    )!;
    expect(visible.node.effects.length).toBeGreaterThan(0);
  });
});
