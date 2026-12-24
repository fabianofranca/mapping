import { describe, expect, it } from 'vitest';
import { approximateMeasurer, createDrawingCache, layoutTrees } from '../../src/model';
import type { SceneNode } from '../../src/model/components/scene';
import { absoluteBoxes, walk } from '../../src/model/components/scene';
import { at, base, catalog, put } from '../support/material3Adoption';
import { drawComposed } from '../support/material3Composed';

// Decisions 16 to 18 of #5511 (B1): the progress indicator, the collapsed search bar and the segmented button
// have Compose's sizes.

/** A 328 wide `column` holding one `type` marking; the laid-out project and the child's rect. */
const inColumn = (typeId: string, values: Record<string, unknown>) => {
  let p = put(base(), {
    markingId: 'C',
    typeId: 'column',
    rect: { x: 10, y: 10, width: 328, height: 300 },
    values: { width: 'fixed', fixedWidth: 328 } as never,
  });
  p = put(p, {
    markingId: 'K',
    typeId,
    parentId: 'C',
    rect: { x: 10, y: 10, width: 100, height: 40 },
    values: values as never,
  });
  const laid = layoutTrees(p, catalog, approximateMeasurer).project;
  return { project: laid, rect: at(laid, 'K') };
};

const named = (root: SceneNode, name: string): SceneNode[] =>
  [...walk(root)].filter((n) => n.name === name);

describe('progress indicator sizes (decision 16)', () => {
  it('a linear one in a 328 column lays out 328 × 4', () => {
    const { rect } = inColumn('progress-indicator', {
      composable: 'LinearProgressIndicator',
      progress: 0.5,
    });
    expect(rect.width).toBe(328);
    expect(rect.height).toBe(4);
  });

  it('a circular one lays out 40 × 40', () => {
    const { rect } = inColumn('progress-indicator', {
      composable: 'CircularProgressIndicator',
      progress: 0.5,
    });
    expect(rect.width).toBe(40);
    expect(rect.height).toBe(40);
  });
});

describe('search bar height (decision 17)', () => {
  const drawn = (values: Record<string, unknown>) => {
    let p = put(base(), {
      markingId: 'S',
      typeId: 'search-bar',
      rect: { x: 0, y: 0, width: 360, height: 100 },
      values: values as never,
    });
    p = layoutTrees(p, catalog, approximateMeasurer).project;
    const drawing = createDrawingCache()(p, catalog, approximateMeasurer, 0).get('S')!;
    return { rect: at(p, 'S'), drawing };
  };
  /** The visible nodes that paint something (a fill or a stroke), as [name, top, height] from the root's box. */
  const painted = (root: SceneNode): Array<{ name: string; top: number; h: number }> => {
    const boxes = absoluteBoxes(root);
    return [...walk(root)]
      .filter(
        (n) =>
          n.visible &&
          n.type === 'frame' &&
          (n.fills.length > 0 || n.stroke !== undefined),
      )
      .map((n) => ({
        name: n.name ?? '',
        top: boxes.get(n.id)!.y,
        h: boxes.get(n.id)!.height,
      }));
  };

  it('the collapsed bar is 64 high with the 56 field at y 8 and nothing painted above it', () => {
    const { rect, drawing } = drawn({ composable: 'SearchBar', expanded: 'false' });
    expect(rect.height).toBe(64);
    const field = named(drawing.root, 'field');
    expect(field).toHaveLength(1);
    const boxes = absoluteBoxes(drawing.root);
    expect(boxes.get(field[0]!.id)!.y).toBe(8);
    expect(boxes.get(field[0]!.id)!.height).toBe(56);
    expect(drawing.root.type === 'frame' && drawing.root.fills).toEqual([]);
    // Nothing visible paints above the field (y 0..8).
    expect(painted(drawing.root).filter((n) => n.top < 8 && n.h > 0)).toEqual([]);
  });

  it('the docked bar stays 56 high', () => {
    expect(drawn({ composable: 'DockedSearchBar', expanded: 'false' }).rect.height).toBe(
      56,
    );
  });

  it('the expanded bar keeps its field at y 8 and the divider at 72', () => {
    const { drawing } = drawn({
      composable: 'SearchBar',
      expanded: 'true',
      height: 'fixed',
      fixedHeight: 200,
    });
    const boxes = absoluteBoxes(drawing.root);
    const row = named(drawing.root, 'row')[0]!;
    expect(boxes.get(row.id)!.y).toBe(8);
    const divider = named(drawing.root, 'divider (bar)')[0]!;
    expect(boxes.get(divider.id)!.y).toBe(72);
  });
});

describe('segmented button width (decision 18)', () => {
  const VALUES = {
    options: [
      { label: 'Physical', icon: null, selected: 'true' },
      { label: 'Digital', icon: null, selected: 'false' },
      { label: 'Audio', icon: null, selected: 'false' },
    ],
  };

  it('every segment reserves the check icon room: three equal segments of the content width', () => {
    const { parent, kids } = drawComposed('segmented-button', VALUES, 'light', {
      width: 1000,
      height: 100,
    });
    const widths = kids.map((k) => k.width);
    expect(widths).toHaveLength(3);
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
    // The width the approximate measurer gives; the plan's figure (about 271, with Portuguese labels) is the real-font one.
    expect(parent.width).toBe(MEASURED_WIDTH);
  });
});

// Three segments of the widest one ("Physical", 62.4 + 50 = 112.4), overlapping by 1. Since A5 of #5493 each segment
// is a child marking, so its content width rounds up to a whole pixel (113) before the row multiplies it.
const MEASURED_WIDTH = 337;
