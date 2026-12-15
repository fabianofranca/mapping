/**
 * The structure preview of the Catalog (decision 17 of stage #3300): a layout container drawn with
 * its slot empty is a 1-unit line, so the Catalog gives each such slot three sample blocks, laid
 * out by the slot's own layout (row, column, grid or flow, with the gap, alignment and padding from
 * the fields). Their extent goes to the engine as `slotContent`, so a hugging container grows to
 * hold them; the blocks are drawn as `unknown` nodes of type `slot` (the dashed outline the
 * renderer gives a slot). Only the Catalog uses it: a marking on the canvas has no blocks. Pure, no DOM.
 */
import type {
  ComponentFile,
  FieldValues,
  SlotTemplate,
} from './components/componentFormat';
import {
  type ResolvedSlotLayout,
  contentExtent,
  layoutChildren,
  resolveSlotLayout,
  slotMainHugs,
  slotsOfScene,
} from './components/arrange';
import {
  type Box,
  type SlotSize,
  type TextMeasurer,
  instantiate,
} from './components/instantiate';
import { type FrameNode, type SceneNode, baseNode, translate } from './components/scene';
import { fitComponentSize } from './components/sizing';
import { componentSlots, slotKey } from './components/slots';

/** The number and the size of the sample blocks in an empty slot. */
export const SAMPLE_COUNT = 3;
export const SAMPLE_SIZE: SlotSize = { width: 48, height: 32 };
/** A slot smaller than this on an axis counts as empty (a line). */
const EMPTY_BELOW = 8;
/** The gap of the blocks in a slot that declares no layout. */
const PLAIN_GAP = 8;

const SAMPLES = Array.from({ length: SAMPLE_COUNT }, () => ({
  box: { x: 0, y: 0, ...SAMPLE_SIZE },
}));

/** A `none` slot lays the blocks out in a row; the others use their own layout. */
function layoutOf(
  slot: SlotTemplate,
  values: FieldValues,
  formatVersion: number,
): ResolvedSlotLayout {
  const layout = resolveSlotLayout(slot, values, formatVersion);
  return layout.type === 'none' ? { ...layout, type: 'row', gap: PLAIN_GAP } : layout;
}

function isEmptyLine(box: Box): boolean {
  return box.width < EMPTY_BELOW || box.height < EMPTY_BELOW;
}

/** The slot sizes (padding included) that hold the blocks, by slot key: only the empty slots with no default content. */
export function structureContent(
  component: ComponentFile,
  values: FieldValues,
  box: Box,
  measure: TextMeasurer,
  auto?: { readonly width?: boolean; readonly height?: boolean },
): ReadonlyMap<string, SlotSize> | undefined {
  const slots = componentSlots(component).filter((s) => s.fallback === undefined);
  if (slots.length === 0) return undefined;
  // The container as it hugs when empty: the slot of a hugging container is a line only there.
  const empty = fitComponentSize(
    component,
    values,
    { measure },
    {
      base: box,
      ...(auto === undefined ? {} : { auto }),
    },
  );
  const { root } = instantiate(
    component,
    values,
    { ...box, ...(empty ?? {}) },
    { measure },
  );
  const found = slotsOfScene(root);
  const out = new Map<string, SlotSize>();
  for (const slot of slots) {
    const placed = found.get(slotKey(slot));
    if (placed === undefined || !isEmptyLine(placed.box)) continue;
    const layout = layoutOf(slot, values, component.formatVersion);
    const { padding } = layout;
    const available = Math.max(0, placed.box.width - padding.left - padding.right);
    const extent = contentExtent(layout, SAMPLES, available);
    out.set(slotKey(slot), {
      width: extent.width + padding.left + padding.right,
      height: extent.height + padding.top + padding.bottom,
    });
  }
  return out.size === 0 ? undefined : out;
}

/** The scene with the sample blocks added inside each slot of `content`. */
export function addSampleBlocks(
  root: FrameNode,
  component: ComponentFile,
  values: FieldValues,
  content: ReadonlyMap<string, SlotSize>,
): FrameNode {
  const placed = slotsOfScene(root);
  const blocks = new Map<string, SceneNode[]>();
  for (const slot of componentSlots(component)) {
    const key = slotKey(slot);
    const box = placed.get(key)?.box;
    if (!content.has(key) || box === undefined) continue;
    blocks.set(
      key,
      sampleNodes(component, slot, values, box, `${root.id}/sample-${key}`),
    );
  }
  return withBlocks(root, 0, 0, blocks);
}

function sampleNodes(
  component: ComponentFile,
  slot: SlotTemplate,
  values: FieldValues,
  box: Box,
  idPrefix: string,
): SceneNode[] {
  const layout = layoutOf(slot, values, component.formatVersion);
  const mainHug = slotMainHugs(component, slot, values, layout.type === 'row');
  const boxes = layoutChildren(box, layout, SAMPLES, 'ltr', mainHug);
  return boxes.map((b, i) => ({
    ...baseNode({
      id: `${idPrefix}/${i}`,
      name: 'sample',
      width: b.width,
      height: b.height,
    }),
    type: 'unknown',
    sourceType: 'slot',
    // Absolute for now: `withBlocks` makes it relative to the frame that holds the slot.
    transform: translate(b.x, b.y),
  }));
}

/** Adds each slot's blocks to the frame that holds the slot (their `transform` becomes relative to it). */
function withBlocks(
  node: FrameNode,
  ox: number,
  oy: number,
  blocks: ReadonlyMap<string, SceneNode[]>,
): FrameNode {
  const x = ox + node.transform[4];
  const y = oy + node.transform[5];
  const extra: SceneNode[] = [];
  const children = node.children.map((child) => {
    if (child.type === 'unknown' && child.sourceType === 'slot') {
      const own = blocks.get(child.slotId ?? '');
      if (own !== undefined)
        extra.push(
          ...own.map((b) => ({
            ...b,
            transform: translate(b.transform[4] - x, b.transform[5] - y),
          })),
        );
      return child;
    }
    return child.type === 'frame' ? withBlocks(child, x, y, blocks) : child;
  });
  return extra.length === 0 && children.every((c, i) => c === node.children[i])
    ? node
    : { ...node, children: [...children, ...extra] };
}
