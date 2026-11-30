import { describe, expect, it, vi } from 'vitest';
import {
  EMPTY_CATALOG,
  NO_DRAWINGS,
  addComponentMarking,
  approximateMeasurer,
  createDrawingCache,
  createMarking,
  moveMarking,
  removeMarking,
  renameMarking,
  reorderMarking,
  setFieldValue,
  setMarkingParent,
  setMarkingRect,
  type ComponentCatalog,
  type NewComponentArgs,
  type Project,
  type TextMeasurer,
} from '../../src/model';
import { validateLibrary } from '../../src/model/library';
import { COMPONENTS, SPEC_ID, componentProject, testCatalog } from './componentFixtures';

const catalog = testCatalog();

function add(
  p: Project,
  id: string,
  typeId: string,
  extra: Partial<NewComponentArgs> = {},
): Project {
  return addComponentMarking(
    p,
    catalog,
    {
      markingId: id,
      annotationId: `A_${id}`,
      containerId: 'I1',
      parentId: null,
      specId: SPEC_ID,
      typeId,
      ...extra,
    },
    approximateMeasurer,
  );
}

/** C (row) with T1 and T2, plus a text T3 outside it and a plain marking P. */
function screen(): Project {
  let p = componentProject();
  p = add(p, 'C', 'row', { rect: { x: 100, y: 100, width: 300, height: 100 } });
  p = add(p, 'T3', 'text', { center: { x: 700, y: 500 } });
  p = createMarking(p, {
    id: 'P',
    containerId: 'I1',
    rect: { x: 600, y: 600, width: 50, height: 50 },
  });
  p = add(p, 'T1', 'text', { parentId: 'C' });
  p = add(p, 'T2', 'text', { parentId: 'C' });
  return p;
}

describe('createDrawingCache: what it draws and in which order', () => {
  it('each drawing carries the id of the specialization its component belongs to', () => {
    const drawings = createDrawingCache()(screen(), catalog, approximateMeasurer, 0);
    expect([...drawings.values()].map((d) => d.specId)).toEqual([
      SPEC_ID,
      SPEC_ID,
      SPEC_ID,
      SPEC_ID,
    ]);
    expect(catalog.get(SPEC_ID)?.specId).toBe(SPEC_ID);
  });

  it('one drawing per marking with a component, each root's tree whole, parents before children, in array order', () => {
    const p = screen();
    const drawings = createDrawingCache()(p, catalog, approximateMeasurer, 0);
    // Each root's tree whole, in array order: C with its children (T1, T2), then T3 (the plain P draws nothing).
    expect([...drawings.keys()]).toEqual(['C', 'T1', 'T2', 'T3']);
    const c = drawings.get('C')!;
    expect(c).toMatchObject({
      markingId: 'C',
      containerId: 'I1',
      annotationId: 'A_C',
      overflow: false,
      warnings: [],
    });
    // The scene takes the marking rectangle, in image pixels.
    expect(c.root).toMatchObject({ width: 300, height: 100 });
    expect(c.root.transform.slice(4)).toEqual([100, 100]);
    expect(drawings.get('T1')?.root.width).toBe(100);
  });

  it('null project or without components: no drawing', () => {
    const cache = createDrawingCache();
    expect(cache(null, catalog, approximateMeasurer, 0)).toBe(NO_DRAWINGS);
    expect(cache(screen(), EMPTY_CATALOG, approximateMeasurer, 0).size).toBe(0);
    expect(cache(componentProject(), catalog, approximateMeasurer, 0)).toBe(NO_DRAWINGS);
  });

  it('the drawing uses the annotation values', () => {
    let p = add(componentProject(), 'T1', 'text');
    p = setFieldValue(p, 'A_T1', 'label', 'Another text');
    const root = createDrawingCache()(p, catalog, approximateMeasurer, 0).get('T1')!.root;
    const texts = JSON.stringify(root);
    expect(texts).toContain('Another text');
  });

  it('the reference warnings go into the drawing warnings', () => {
    let p = add(componentProject(), 'T1', 'text');
    p = {
      ...p,
      annotations: p.annotations.map((a) => ({
        ...a,
        values: { ...a.values, target: { annotationId: 'ZZ', key: 'label' } },
      })),
    };
    const drawing = createDrawingCache()(p, catalog, approximateMeasurer, 0).get('T1')!;
    expect(drawing.warnings.map((w) => w.text)).toEqual(['broken reference: target']);
    expect(drawing.warnings[0]?.code).toBe('value.refBroken');
    expect(drawing.overflow).toBe(false);
  });
});

describe('createDrawingCache: memoization', () => {
  it('same project, catalog, measurer and epoch: the same Map', () => {
    const cache = createDrawingCache();
    const p = screen();
    const first = cache(p, catalog, approximateMeasurer, 0);
    expect(cache(p, catalog, approximateMeasurer, 0)).toBe(first);
  });

  it('only the edited marking is re-instantiated; the others keep the same object', () => {
    const cache = createDrawingCache();
    const measure = vi.fn<TextMeasurer>(approximateMeasurer);
    const p = screen();
    const before = cache(p, catalog, measure, 0);
    const calls = measure.mock.calls.length;
    expect(calls).toBeGreaterThan(0);

    const edited = setFieldValue(p, 'A_T3', 'label', 'Edited');
    const after = cache(edited, catalog, measure, 0);
    expect(after).not.toBe(before);
    expect(after.get('T3')).not.toBe(before.get('T3'));
    for (const id of ['C', 'T1', 'T2']) expect(after.get(id)).toBe(before.get(id));
    // A text instance measures the text once (T3's).
    const perText = measure.mock.calls.length - calls;
    expect(perText).toBeGreaterThan(0);
    expect(perText).toBeLessThan(calls);
    expect([...after.keys()]).toEqual([...before.keys()]);
  });

  it('touching what is not a drawing (name, plain marking) returns the same Map', () => {
    const cache = createDrawingCache();
    const p = screen();
    const before = cache(p, catalog, approximateMeasurer, 0);
    expect(
      cache(renameMarking(p, 'T1', 'New name'), catalog, approximateMeasurer, 0),
    ).toBe(before);
    expect(cache(moveMarking(p, 'P', 10, 10), catalog, approximateMeasurer, 0)).toBe(
      before,
    );
  });

  it('moving or resizing the marking re-instantiates only it', () => {
    const cache = createDrawingCache();
    const p = screen();
    const before = cache(p, catalog, approximateMeasurer, 0);
    const moved = cache(moveMarking(p, 'T3', 20, 0), catalog, approximateMeasurer, 0);
    expect(moved.get('T3')).not.toBe(before.get('T3'));
    expect(moved.get('T3')?.root.transform[4]).toBe(
      (before.get('T3')?.root.transform[4] ?? 0) + 20,
    );
    expect(moved.get('C')).toBe(before.get('C'));
    const r = p.markings.find((m) => m.id === 'T3')!.rect;
    const resized = cache(
      setMarkingRect(p, 'T3', { ...r, width: r.width + 10 }),
      catalog,
      approximateMeasurer,
      0,
    );
    expect(resized.get('T3')?.root.width).toBe(110);
  });

  it('touching the children of a container re-instantiates the container (and only it and the child)', () => {
    const cache = createDrawingCache();
    const p = screen();
    const before = cache(p, catalog, approximateMeasurer, 0);
    const moved = cache(moveMarking(p, 'T2', 0, 10), catalog, approximateMeasurer, 0);
    expect(moved.get('T2')).not.toBe(before.get('T2'));
    expect(moved.get('C')).not.toBe(before.get('C'));
    expect(moved.get('T1')).toBe(before.get('T1'));
    expect(moved.get('T3')).toBe(before.get('T3'));
  });

  it('a new measurer or a new epoch re-instantiates everything', () => {
    const cache = createDrawingCache();
    const p = screen();
    const before = cache(p, catalog, approximateMeasurer, 0);
    const other: TextMeasurer = (text, font, maxWidth) =>
      approximateMeasurer(text, font, maxWidth);
    const withOther = cache(p, catalog, other, 0);
    expect(withOther).not.toBe(before);
    for (const id of before.keys()) expect(withOther.get(id)).not.toBe(before.get(id));
    const withEpoch = cache(p, catalog, other, 1);
    for (const id of withOther.keys())
      expect(withEpoch.get(id)).not.toBe(withOther.get(id));
  });

  it('a new component in the catalog re-instantiates its markings', () => {
    const cache = createDrawingCache();
    const p = screen();
    const before = cache(p, catalog, approximateMeasurer, 0);
    const spec = catalog.get(SPEC_ID)!;
    const byType = new Map(spec.byType);
    byType.set('text', { ...spec.byType.get('text')!, size: { width: 120, height: 40 } });
    const newer: ComponentCatalog = new Map([[SPEC_ID, { ...spec, byType }]]);
    const after = cache(p, newer, approximateMeasurer, 0);
    expect(after.get('T1')).not.toBe(before.get('T1'));
    expect(after.get('T3')).not.toBe(before.get('T3'));
    expect(after.get('C')).toBe(before.get('C'));
  });

  it('a marking that disappeared leaves the cache and, when it comes back, is drawn again', () => {
    const cache = createDrawingCache();
    const p = screen();
    const before = cache(p, catalog, approximateMeasurer, 0);
    const without = cache(removeMarking(p, 'T1'), catalog, approximateMeasurer, 0);
    expect([...without.keys()]).toEqual(['C', 'T3', 'T2']);
    const back = cache(p, catalog, approximateMeasurer, 0);
    expect(back.get('T1')).not.toBe(before.get('T1'));
    expect(back.get('T1')?.root.width).toBe(100);
  });

  it('a value resolved by reference that changes redraws whoever uses it', () => {
    const cache = createDrawingCache();
    let p = add(componentProject(), 'T1', 'text');
    p = add(p, 'T2', 'text', { center: { x: 200, y: 200 } });
    p = setFieldValue(p, 'A_T1', 'target', { annotationId: 'A_T2', key: 'label' });
    const before = cache(p, catalog, approximateMeasurer, 0);
    const edited = setFieldValue(p, 'A_T2', 'label', 'Changed');
    const after = cache(edited, catalog, approximateMeasurer, 0);
    expect(after.get('T1')).not.toBe(before.get('T1'));
    expect(after.get('T2')).not.toBe(before.get('T2'));
  });
});

describe('overflow', () => {
  it('the "text larger than the box" warning also marks overflow (the "does not fit" pending item)', () => {
    const tall = testCatalog({
      ...COMPONENTS,
      text: {
        format: 'mapping-component',
        formatVersion: 1,
        id: 'text',
        name: 'text',
        size: { width: 100, height: 40 },
        template: {
          type: 'frame',
          layout: { type: 'none' },
          children: [
            {
              type: 'text',
              name: 'label',
              text: 'aaaa bbbb cccc dddd',
              width: 30,
              height: 12,
              font: { size: 10, lineHeight: 12 },
            },
          ],
        },
      },
    });
    const p = addComponentMarking(
      componentProject(),
      tall,
      {
        markingId: 'T1',
        annotationId: 'A_T1',
        containerId: 'I1',
        parentId: null,
        specId: SPEC_ID,
        typeId: 'text',
      },
      approximateMeasurer,
    );
    const drawing = createDrawingCache()(p, tall, approximateMeasurer, 0).get('T1')!;
    expect(drawing.warnings.map((w) => w.text)).toContain(
      'text larger than the box: label',
    );
    // Engine warning: with a code (MB5), the UI translates it.
    expect(drawing.warnings.find((w) => w.text.startsWith('text larger'))).toMatchObject({
      code: 'engine.textTooBig',
      params: { name: 'label' },
    });
    expect(drawing.overflow).toBe(true);
  });

  it('a word wider than the text box also marks overflow (#1631)', () => {
    const word = testCatalog({
      ...COMPONENTS,
      text: {
        format: 'mapping-component',
        formatVersion: 1,
        id: 'text',
        name: 'text',
        size: { width: 100, height: 40 },
        template: {
          type: 'frame',
          layout: { type: 'none' },
          children: [
            {
              type: 'text',
              name: 'label',
              text: 'Confirm',
              width: 30,
              height: 40,
              font: { size: 10, lineHeight: 12 },
            },
          ],
        },
      },
    });
    const p = addComponentMarking(
      componentProject(),
      word,
      {
        markingId: 'T1',
        annotationId: 'A_T1',
        containerId: 'I1',
        parentId: null,
        specId: SPEC_ID,
        typeId: 'text',
      },
      approximateMeasurer,
    );
    const drawing = createDrawingCache()(p, word, approximateMeasurer, 0).get('T1')!;
    expect(drawing.warnings).toMatchObject([
      { code: 'engine.textTooBig', params: { name: 'label' } },
    ]);
    expect(drawing.overflow).toBe(true);
  });

  it('a leaf that fits does not overflow; the engine warning marks overflow', () => {
    let p = add(componentProject(), 'T1', 'text');
    p = add(p, 'W', 'wide', { center: { x: 600, y: 600 } });
    const drawings = createDrawingCache()(p, catalog, approximateMeasurer, 0);
    expect(drawings.get('T1')?.overflow).toBe(false);
    const wide = drawings.get('W')!;
    expect(wide.overflow).toBe(true);
    expect(
      wide.warnings.some((w) => w.text.startsWith('content larger than the box')),
    ).toBe(true);
  });

  it('container: a child with its rectangle outside the slot box overflows', () => {
    // The `inset` slot sits 20 px inside the container.
    let p = add(componentProject(), 'C', 'inset', {
      rect: { x: 100, y: 100, width: 300, height: 200 },
    });
    // Inside the slot (120..380 × 120..280): it fits.
    p = add(p, 'T1', 'text', { parentId: 'C' });
    const cache = createDrawingCache();
    const fits = cache(p, catalog, approximateMeasurer, 0);
    expect(fits.get('C')?.overflow).toBe(false);
    expect(fits.get('C')?.warnings).toEqual([]);

    // Touching the container edge, outside the slot.
    const moved = moveMarking(p, 'T1', -20, -20);
    const out = cache(moved, catalog, approximateMeasurer, 0);
    expect(out.get('C')?.overflow).toBe(true);
    expect(out.get('T1')?.overflow).toBe(false);

    // Going back inside, the container drawing is redone and stops overflowing.
    const back = cache(p, catalog, approximateMeasurer, 0);
    expect(back.get('C')?.overflow).toBe(false);
  });

  it('the 1 px rounding tolerance does not count as an overflow', () => {
    let p = add(componentProject(), 'C', 'inset', {
      rect: { x: 100, y: 100, width: 300, height: 200 },
    });
    p = add(p, 'T1', 'text', {
      parentId: 'C',
      rect: { x: 119, y: 119, width: 100, height: 40 },
    });
    expect(
      createDrawingCache()(p, catalog, approximateMeasurer, 0).get('C')?.overflow,
    ).toBe(false);
    p = moveMarking(p, 'T1', -1, 0);
    expect(
      createDrawingCache()(p, catalog, approximateMeasurer, 0).get('C')?.overflow,
    ).toBe(true);
  });
});

describe('createDrawingCache: slot clip (L2)', () => {
  /** The `inset` container (slot 20 px from the edges) with `clip: true` on the slot (format 4). */
  function clippedCatalog(clip: unknown = true): ComponentCatalog {
    const base = COMPONENTS.inset as unknown as {
      template: { children: Record<string, unknown>[] };
    };
    const slot = { ...(base.template.children[0] as object), clip };
    const inset = {
      ...base,
      formatVersion: 4,
      template: { ...base.template, children: [slot] },
    };
    return testCatalog({ ...COMPONENTS, inset } as never);
  }

  function inScreen(cat: ComponentCatalog): Project {
    let p = componentProject();
    const put = (id: string, typeId: string, extra: Partial<NewComponentArgs> = {}) => {
      p = addComponentMarking(
        p,
        cat,
        {
          markingId: id,
          annotationId: `A_${id}`,
          containerId: 'I1',
          parentId: null,
          specId: SPEC_ID,
          typeId,
          ...extra,
        },
        approximateMeasurer,
      );
    };
    put('C', 'inset', { rect: { x: 100, y: 100, width: 300, height: 200 } });
    put('T1', 'text', { parentId: 'C' });
    put('T2', 'text', { parentId: 'C' });
    return p;
  }

  it('the child of a slot with clip carries the box of its parent slot', () => {
    const cat = clippedCatalog();
    const drawings = createDrawingCache()(inScreen(cat), cat, approximateMeasurer, 0);
    const slot = { x: 120, y: 120, width: 260, height: 160 };
    expect(drawings.get('T1')?.clip).toEqual(slot);
    expect(drawings.get('T2')?.clip).toEqual(slot);
    expect(drawings.get('C')?.clip).toBeUndefined();
  });

  it('a loose component later in the order is listed after the tree it overlaps; reordering it first lists it before (stage #3350)', () => {
    const cat = clippedCatalog();
    // The `LazyColumn`-like tree (C with a slot and two children), then a loose component over T1.
    let p = inScreen(cat);
    p = addComponentMarking(
      p,
      cat,
      {
        markingId: 'L',
        annotationId: 'A_L',
        containerId: 'I1',
        parentId: null,
        specId: SPEC_ID,
        typeId: 'text',
        rect: { x: 130, y: 130, width: 60, height: 30 },
      },
      approximateMeasurer,
    );
    // The creation rule adopts a component created over a slot: the agent's recipe lets it go (decision 11).
    p = setMarkingParent(p, cat, approximateMeasurer, 'L', null);
    expect(p.markings.find((m) => m.id === 'L')?.parentId).toBeNull();
    const draw = createDrawingCache();
    const later = draw(p, cat, approximateMeasurer, 0);
    expect([...later.keys()]).toEqual(['C', 'T1', 'T2', 'L']);
    const first = draw(reorderMarking(p, 'L', 0), cat, approximateMeasurer, 0);
    expect([...first.keys()]).toEqual(['L', 'C', 'T1', 'T2']);
    // The inherited color and the slot clip of the children do not depend on the order.
    for (const id of ['C', 'T1', 'T2']) {
      expect(first.get(id)).toEqual(later.get(id));
    }
    expect(later.get('T1')?.clip).toEqual({ x: 120, y: 120, width: 260, height: 160 });
  });

  it("a slot without clip (or with clip false): the child carries no clip and the drawing is today's", () => {
    const plain = createDrawingCache()(
      inScreen(catalog),
      catalog,
      approximateMeasurer,
      0,
    );
    expect('clip' in (plain.get('T1') as object)).toBe(false);
    const off = clippedCatalog(false);
    const drawings = createDrawingCache()(inScreen(off), off, approximateMeasurer, 0);
    expect('clip' in (drawings.get('T1') as object)).toBe(false);
  });

  it('moving or resizing the parent updates the child clip', () => {
    const cat = clippedCatalog();
    const cache = createDrawingCache();
    const p = inScreen(cat);
    const before = cache(p, cat, approximateMeasurer, 0);
    const moved = cache(moveMarking(p, 'C', 50, 0), cat, approximateMeasurer, 0);
    expect(moved.get('T1')?.clip).toEqual({ x: 170, y: 120, width: 260, height: 160 });
    expect(moved.get('T1')?.clip).not.toBe(before.get('T1')?.clip);
    const r = p.markings.find((m) => m.id === 'C')!.rect;
    const resized = cache(
      setMarkingRect(p, 'C', { ...r, width: 400 }),
      cat,
      approximateMeasurer,
      0,
    );
    expect(resized.get('T1')?.clip).toEqual({ x: 120, y: 120, width: 360, height: 160 });
  });

  it('without a change, the clip is the same object; touching a sibling or another marking does not replace it', () => {
    const cat = clippedCatalog();
    const cache = createDrawingCache();
    const p = inScreen(cat);
    const before = cache(p, cat, approximateMeasurer, 0);
    expect(cache(p, cat, approximateMeasurer, 0)).toBe(before);
    const sibling = cache(moveMarking(p, 'T2', 0, 5), cat, approximateMeasurer, 0);
    expect(sibling.get('T1')).toBe(before.get('T1'));
    expect(sibling.get('T1')?.clip).toBe(before.get('T1')?.clip);
    expect(sibling.get('T2')?.clip).toBe(before.get('T1')?.clip);
  });

  /** C (inset with clip) with D (box) half outside its slot and the text T inside D. */
  function nested(cat: ComponentCatalog): Project {
    let p = componentProject();
    const put = (id: string, typeId: string, extra: Partial<NewComponentArgs> = {}) => {
      p = addComponentMarking(
        p,
        cat,
        {
          markingId: id,
          annotationId: `A_${id}`,
          containerId: 'I1',
          parentId: null,
          specId: SPEC_ID,
          typeId,
          ...extra,
        },
        approximateMeasurer,
      );
    };
    put('C', 'inset', { rect: { x: 100, y: 100, width: 300, height: 200 } });
    put('D', 'box', { parentId: 'C', rect: { x: 300, y: 150, width: 90, height: 80 } });
    put('T', 'text', { parentId: 'D', center: { x: 345, y: 190 } });
    return p;
  }

  it('the slot clip reaches the grandchildren: a child without a clip passes the clipping on', () => {
    const cat = clippedCatalog();
    const p = nested(cat);
    expect(p.markings.find((m) => m.id === 'T')?.parentId).toBe('D');
    const drawings = createDrawingCache()(p, cat, approximateMeasurer, 0);
    const slot = { x: 120, y: 120, width: 260, height: 160 };
    expect(drawings.get('D')?.clip).toEqual(slot);
    expect(drawings.get('T')?.clip).toEqual(slot);
  });

  it('a clip slot inside another: the grandchild carries the intersection of both', () => {
    const withClip = (component: unknown) => {
      const c = component as { template: { children: object[] } };
      return {
        ...c,
        formatVersion: 4,
        template: {
          ...c.template,
          children: [{ ...c.template.children[0], clip: true }],
        },
      };
    };
    const cat = testCatalog({
      ...COMPONENTS,
      inset: withClip(COMPONENTS.inset),
      box: withClip(COMPONENTS.box),
    } as never);
    const drawings = createDrawingCache()(nested(cat), cat, approximateMeasurer, 0);
    // Slot of C: 120..380 × 120..280; slot of D (the whole box): 300..390 × 150..230.
    expect(drawings.get('T')?.clip).toEqual({ x: 300, y: 150, width: 80, height: 80 });
  });

  it('parent with screen (scene at the origin, in screen pixels): the child does not carry the clip near 0,0', () => {
    const base = COMPONENTS.inset as unknown as {
      template: { children: Record<string, unknown>[] };
    };
    const inset = {
      ...base,
      formatVersion: 4,
      screen: { anchor: 'top-left' },
      template: {
        ...base.template,
        children: [{ ...(base.template.children[0] as object), clip: true }],
      },
    };
    const cat = testCatalog({ ...COMPONENTS, inset } as never);
    const drawings = createDrawingCache()(inScreen(cat), cat, approximateMeasurer, 0);
    expect(drawings.get('C')?.screen).toBeDefined();
    expect(drawings.get('T1')?.clip).toBeUndefined();
  });

  it('the clip changes the child even if the child itself has not changed', () => {
    const cat = clippedCatalog();
    const cache = createDrawingCache();
    const p = inScreen(cat);
    const before = cache(p, cat, approximateMeasurer, 0);
    const r = p.markings.find((m) => m.id === 'C')!.rect;
    const after = cache(
      setMarkingRect(p, 'C', { ...r, height: 150 }),
      cat,
      approximateMeasurer,
      0,
    );
    expect(after.get('T1')).not.toBe(before.get('T1'));
    expect(after.get('T1')?.root).toEqual(before.get('T1')?.root);
    expect(after.get('T1')?.clip?.height).toBe(110);
  });
});

describe('none warning: the app and the drawing proof give the same (#1093)', () => {
  // `none` root with a `hug` frame with padding 24 on the sides and a bar of 39: 87 of content.
  const chip = (id: string) => ({
    format: 'mapping-component',
    formatVersion: 4,
    id,
    name: 'Chip',
    size: { width: 58, height: 40 },
    template: {
      type: 'frame',
      name: 'chip',
      layout: { type: 'none' },
      children: [
        {
          type: 'frame',
          name: 'core',
          width: 'hug',
          height: 'hug',
          layout: { type: 'row', padding: [0, 24] },
          children: [{ type: 'rect', name: 'bar', width: 39, height: 36 }],
        },
      ],
    },
  });
  const TOO_BIG = 'content larger than the box: chip';

  it('the same instance through the app (componentDrawings) and through the proof (libraryDrawing) warns the same', () => {
    const cat = testCatalog({ ...COMPONENTS, text: chip('text') } as never);
    const marked = addComponentMarking(
      componentProject(),
      cat,
      {
        markingId: 'T1',
        annotationId: 'A_T1',
        containerId: 'I1',
        parentId: null,
        specId: SPEC_ID,
        typeId: 'text',
        rect: { x: 0, y: 0, width: 58, height: 40 },
      },
      approximateMeasurer,
    );
    const drawing = createDrawingCache()(marked, cat, approximateMeasurer, 0).get('T1')!;
    expect(drawing.overflow).toBe(true);
    expect(drawing.shortfalls).toEqual({ [TOO_BIG]: 29 });

    const spec = {
      format: 'mapping-spec',
      formatVersion: 15,
      id: 'm',
      name: 'M',
      version: 1,
      layers: [
        {
          id: 'l',
          name: 'L',
          color: '#112233',
          annotationTypes: [
            { id: 't', name: 'T', component: 'components/chip.json', fields: [] },
          ],
        },
      ],
    };
    const report = validateLibrary({
      specPath: 'm.spec.json',
      level: 3,
      files: [
        { path: 'm.spec.json', text: JSON.stringify(spec) },
        { path: 'components/chip.json', text: JSON.stringify(chip('chip')) },
      ],
    });
    expect(report.warnings.map((w) => w.message)).toEqual([
      `type "t", the default values, initial size 58×40: ${TOO_BIG} (approximate)`,
    ]);
  });
});
