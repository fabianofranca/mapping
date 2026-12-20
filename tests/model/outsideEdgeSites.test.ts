// D2 (#5548, delivery #5491, workstream D #5498, decision 33): the drawing of a container is clipped at the container's
// edge, and the edge sites of the model (multi-selection, paste, free placement, anchor placement, structure and the
// markings operations) neither refuse nor push a marking that `mayLieOutside` lets lie past it.
import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  createDrawingCache,
  layoutTrees,
  moveItems,
  setMarkingRect,
  type Project,
  type Rect,
} from '../../src/model';
import { hitChain } from '../../src/canvas/input/intents';
import { mayLieOutside } from '../../src/model/edgeRule';
import { addSized, libraryWith, rectOf } from '../support/materializedSizeLibrary';

type Json = Record<string, unknown>;

const KIDS = 20;
const KID_HEIGHT = 80;
const EDGE: Rect = { x: 0, y: 0, width: 1000, height: 800 };

const column = (component: Json): Json => {
  const template = component.template as Json;
  const slot = (template.children as Json[])[0] as Json;
  return {
    ...component,
    sizing: { width: 300, height: 400 },
    template: {
      ...template,
      children: [
        { ...slot, layout: { type: 'column', gap: 0, padding: 0, scroll: true } },
      ],
    },
  };
};

const lib = libraryWith({ box: column }, { container: { width: 1000, height: 800 } });

const laid = (): Project => {
  let p = addSized(lib, lib.base, 'B', 'box', { x: 0, y: 0, width: 300, height: 400 });
  for (let i = 0; i < KIDS; i++) {
    p = addSized(
      lib,
      p,
      `K${i}`,
      'sized',
      { x: 0, y: 0, width: 100, height: KID_HEIGHT },
      { parentId: 'B', values: { w: 100, h: KID_HEIGHT } },
    );
  }
  return layoutTrees(p, lib.catalog, approximateMeasurer).project;
};

const within = (inner: Rect, outer: Rect): boolean =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height;

describe('the drawing is clipped at the container edge (D2)', () => {
  it('gives the drawing of a child past the edge a clip inside the container', () => {
    const p = laid();
    const drawings = createDrawingCache()(p, lib.catalog, approximateMeasurer, 0);
    const last = drawings.get('K19');
    expect(last).toBeDefined();
    expect(last?.clip).toBeDefined();
    expect(within(last!.clip!, EDGE)).toBe(true);
  });

  it('keeps the clip identity between runs and leaves a root that stays inside unclipped', () => {
    const p = laid();
    const cache = createDrawingCache();
    const first = cache(p, lib.catalog, approximateMeasurer, 0);
    expect(first.get('B')?.clip).toBeUndefined();
    const again = cache(structuredClone(p), lib.catalog, approximateMeasurer, 0);
    expect(again.get('K19')?.clip).toBe(first.get('K19')?.clip);
  });
});

describe('the other edge sites follow mayLieOutside (D2)', () => {
  it('reports the last child as outside the container in the model', () => {
    const p = laid();
    const last = p.markings.find((m) => m.id === 'K19')!;
    expect(within(last.rect, EDGE)).toBe(false);
    expect(mayLieOutside(p, last)).toBe(true);
  });

  it('moves a selection that holds a laid-out member without refusing or pushing it', () => {
    const p = laid();
    const moved = moveItems(p, [{ kind: 'marking', id: 'K19' }], 0, 0);
    expect(moved === null ? null : rectOf(moved, 'K19').y).toBe(rectOf(p, 'K19').y);
  });
});

describe('the edge sites accept what lies outside (D2)', () => {
  it('sets the rectangle of a laid-out member past the edge without refusing it', () => {
    const p = laid();
    const last = rectOf(p, 'K19');
    const next = setMarkingRect(p, 'K19', { ...last, width: last.width + 1 });
    expect(rectOf(next, 'K19').width).toBe(last.width + 1);
  });

  it('refuses the same rectangle for a marking that may not lie outside', () => {
    const p = laid();
    expect(() =>
      setMarkingRect(p, 'B', { x: 900, y: 700, width: 300, height: 400 }),
    ).toThrow();
  });

  it('does not hit a marking outside the container with a click past its edge', () => {
    const p = laid();
    const below = { x: 50, y: 1520 + 10 };
    expect(hitChain(p, new Map(), below).some((i) => i.id === 'K19')).toBe(false);
  });
});
