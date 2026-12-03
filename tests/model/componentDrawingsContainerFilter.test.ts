import { describe, expect, it, vi } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  createDrawingCache,
  loadSpecComponents,
  parseSpec,
  setFieldValue,
  type ComponentCatalog,
  type NewComponentArgs,
  type Project,
  type TextMeasurer,
} from '../../src/model';
import { emptyProject } from './fixtures';

// Stage #3560, decision 10 (BL3): `createDrawingCache` takes an optional container. Its traversal and its entries stop at
// that container's markings, the project stays whole, and the drawings equal the ones of the whole-project call. (The
// CX4 cases of the container context are in `componentDrawingsContainer.test.ts`.)

const SPEC_FILE = 'specs/pf/pf.spec.json';
const SPEC_ID = 'pf';

type Json = Record<string, unknown>;

const anchors = { left: 0, right: 0, top: 0, bottom: 0 };

const COMPONENTS: Record<string, Json> = {
  // Two slots: `main` provides `ink` (the field, or blue); `spare` is hidden (nothing sets `spareOn`).
  panel: {
    format: 'mapping-component',
    formatVersion: 4,
    id: 'panel',
    name: 'panel',
    size: { width: 300, height: 200 },
    template: {
      type: 'frame',
      layout: { type: 'column', gap: 4, padding: 0 },
      children: [
        {
          type: 'slot',
          id: 'main',
          name: 'main',
          width: 'fill',
          height: 80,
          layout: { type: 'row', gap: 4, padding: 0 },
          provide: { ink: { $field: 'ink', default: '#0000ff' } },
        },
        {
          type: 'slot',
          id: 'spare',
          name: 'spare',
          width: 'fill',
          height: 80,
          layout: { type: 'row', gap: 4, padding: 0 },
          visible: { $has: 'spareOn' },
        },
      ],
    },
  },
  // The text is the `target` reference (resolved one level), the color is the inherited `ink`.
  tag: {
    format: 'mapping-component',
    formatVersion: 4,
    id: 'tag',
    name: 'tag',
    size: { width: 100, height: 40 },
    template: {
      type: 'frame',
      layout: { type: 'none' },
      children: [
        {
          type: 'text',
          name: 'lbl',
          text: { $field: 'target', default: 'none' },
          color: { $provided: 'ink', default: '#999999' },
          anchors,
        },
      ],
    },
  },
};

const SPEC_JSON = {
  format: 'mapping-spec',
  formatVersion: 21,
  id: SPEC_ID,
  name: 'Per container',
  version: 1,
  layers: [
    {
      id: 'components',
      name: 'Components',
      color: '#6750A4',
      annotationTypes: [
        {
          id: 'panel',
          name: 'panel',
          component: 'components/panel.json',
          fields: [{ key: 'ink', type: 'string' }],
          slots: [
            { id: 'main', name: 'Main', accepts: ['tag'] },
            { id: 'spare', name: 'Spare', accepts: ['tag'] },
          ],
        },
        {
          id: 'tag',
          name: 'tag',
          component: 'components/tag.json',
          fields: [
            { key: 'label', type: 'string', default: 'Hello', tags: ['name'] },
            { key: 'target', type: 'ref', accepts: { tags: ['name'], free: true } },
          ],
        },
      ],
    },
  ],
};

function catalog(): ComponentCatalog {
  const parsed = parseSpec(SPEC_JSON);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const texts = new Map(
    Object.entries(COMPONENTS).map(([id, c]) => [
      `specs/pf/components/${id}.json`,
      JSON.stringify(c),
    ]),
  );
  const loaded = loadSpecComponents(parsed.spec, SPEC_FILE, 1, (path) => texts.get(path));
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  return new Map([[SPEC_ID, loaded]]);
}

const cat = catalog();

function add(
  p: Project,
  id: string,
  typeId: string,
  containerId: string,
  extra: Partial<NewComponentArgs> = {},
): Project {
  return addComponentMarking(
    p,
    cat,
    {
      markingId: id,
      annotationId: `A_${id}`,
      containerId,
      parentId: null,
      specId: SPEC_ID,
      typeId,
      rect: { x: 20, y: 20, width: 300, height: 200 },
      ...extra,
    },
    approximateMeasurer,
  );
}

/**
 * Two containers. `I1`: a panel with a tag in its `main` slot (it inherits the panel's `ink` and cites a tag of `I2`) and
 * a tag in its hidden `spare` slot. `I2`: its own panel, a tag in it and the cited tag.
 */
function twoContainers(): Project {
  const parsed = parseSpec(SPEC_JSON);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let n = 0;
  let p = applySpecialization(emptyProject(), parsed.spec, {
    newId: () => `LS${++n}`,
    packageSpecName: 'pf.spec.json',
  });
  p = addContainer(p, { id: 'I1', file: 'images/a.png', width: 1000, height: 800 });
  p = addContainer(p, { id: 'I2', file: 'images/b.png', width: 1000, height: 800 });
  p = add(p, 'cited', 'tag', 'I2', { rect: { x: 500, y: 500, width: 100, height: 40 } });
  p = setFieldValue(p, 'A_cited', 'label', 'Elsewhere');
  p = add(p, 'P1', 'panel', 'I1');
  p = setFieldValue(p, 'A_P1', 'ink', '#ff0000');
  p = add(p, 'T1', 'tag', 'I1', { parentId: 'P1', slot: 'main' });
  p = setFieldValue(p, 'A_T1', 'target', { annotationId: 'A_cited', key: 'label' });
  p = add(p, 'T1h', 'tag', 'I1', { parentId: 'P1', slot: 'spare' });
  p = add(p, 'P2', 'panel', 'I2', { rect: { x: 700, y: 20, width: 300, height: 200 } });
  p = add(p, 'T2', 'tag', 'I2', { parentId: 'P2', slot: 'main' });
  return p;
}

const drawingsOf = (p: Project, containerId?: string) =>
  createDrawingCache()(p, cat, approximateMeasurer, 0, undefined, containerId);

describe('createDrawingCache with a container', () => {
  const p = twoContainers();
  const whole = drawingsOf(p);

  it('fixture sanity: the whole call draws both containers, with what the parity must preserve', () => {
    expect(new Set([...whole.values()].map((d) => d.containerId))).toEqual(
      new Set(['I1', 'I2']),
    );
    // The value that cites a tag of the other container resolved.
    expect(JSON.stringify(whole.get('T1')?.root)).toContain('Elsewhere');
    // The panel's `provide` reaches the child: the ink of the panel, not the default.
    expect(JSON.stringify(whole.get('T1')?.root)).toContain('#ff0000');
    // The tag in the hidden slot is hidden.
    expect(whole.get('T1h')?.hidden).toBe(true);
  });

  it.each(['I1', 'I2'])(
    'the drawings of %s equal the whole-project call (same order, same content)',
    (containerId) => {
      const only = drawingsOf(p, containerId);
      const expected = [...whole].filter(([, d]) => d.containerId === containerId);
      expect([...only.keys()]).toEqual(expected.map(([id]) => id));
      for (const [id, drawing] of expected) {
        expect(only.get(id), id).toEqual(drawing);
      }
    },
  );

  it('keeps the value that cites an item of another container, the inherited provide and the hidden slot', () => {
    const only = drawingsOf(p, 'I1');
    expect([...only.keys()].sort()).toEqual(['P1', 'T1', 'T1h']);
    expect(JSON.stringify(only.get('T1')?.root)).toContain('Elsewhere');
    expect(JSON.stringify(only.get('T1')?.root)).toContain('#ff0000');
    expect(only.get('T1h')?.hidden).toBe(true);
  });

  it('a container with no component marking has no drawings', () => {
    expect(drawingsOf(p, 'nowhere').size).toBe(0);
  });

  it('the memo key includes the container: the same inputs return the same map, another container another one', () => {
    const cache = createDrawingCache();
    const call = (containerId?: string) =>
      cache(p, cat, approximateMeasurer, 0, undefined, containerId);
    const i1 = call('I1');
    expect(call('I1')).toBe(i1);
    const i2 = call('I2');
    expect(i2).not.toBe(i1);
    expect([...i2.keys()].sort()).toEqual(['P2', 'T2', 'cited']);
    const all = call();
    expect(all).not.toBe(i2);
    expect(all.size).toBe(6);
    expect(call()).toBe(all);
  });

  it('a filtered call reuses the drawing objects of the container when nothing changed', () => {
    const cache = createDrawingCache();
    const first = cache(p, cat, approximateMeasurer, 0, undefined, 'I1');
    // A change outside I1 (the other container's tag) rebuilds nothing of I1's drawings.
    const edited = setFieldValue(p, 'A_T2', 'label', 'Changed');
    const second = cache(edited, cat, approximateMeasurer, 0, undefined, 'I1');
    for (const [id, drawing] of first) expect(second.get(id) === drawing, id).toBe(true);
  });

  it("drawing one container keeps the other container's entries: I1, then I2, then I1 again redraws nothing", () => {
    const measure = vi.fn<TextMeasurer>(approximateMeasurer);
    const cache = createDrawingCache();
    // A project parsed again on each call (as the MCP does) is another object with the same content.
    const again = () => structuredClone(p);
    const first = cache(again(), cat, measure, 0, undefined, 'I1');
    cache(again(), cat, measure, 0, undefined, 'I2');
    measure.mockClear();
    const back = cache(again(), cat, measure, 0, undefined, 'I1');
    expect(measure).not.toHaveBeenCalled();
    for (const [id, drawing] of first) expect(back.get(id) === drawing, id).toBe(true);
  });

  it("only the drawn container is built: the other containers' text is never measured", () => {
    const measure = vi.fn<TextMeasurer>(approximateMeasurer);
    createDrawingCache()(p, cat, measure, 0, undefined, 'I2');
    const filtered = measure.mock.calls.length;
    measure.mockClear();
    createDrawingCache()(p, cat, measure, 0);
    const everything = measure.mock.calls.length;
    expect(filtered).toBeGreaterThan(0);
    expect(filtered).toBeLessThan(everything);
  });
});
