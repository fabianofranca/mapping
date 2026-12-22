// D1 (#5608): a slot with `provideTo: "slot"` offers its `provide` only to the child markings in that slot.
import { describe, expect, it } from 'vitest';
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
} from '../../src/model';
import { parseComponentText } from '../../src/model/components/parseComponent';
import type { SceneNode } from '../../src/model/components/scene';
import { instancesOf } from '../../src/model/formatScreen';
import { markingSlotOffers, markingComponent } from '../../src/model/componentCatalog';
import { emptyProject } from './fixtures';

const full = { top: 0, bottom: 0 };
const slotA = (extra: Record<string, unknown> = {}) => ({
  type: 'slot',
  id: 'a',
  anchors: { left: 0, ...full },
  width: 150,
  layout: { type: 'none' },
  provideTo: 'slot',
  provide: { ink: '#ff0000', tag: { $field: 'tag', default: 'A' } },
  ...extra,
});
const slotB = {
  type: 'slot',
  id: 'b',
  anchors: { right: 0, ...full },
  width: 150,
  layout: { type: 'none' },
  provide: { ink: '#0000ff', tag: 'B' },
};

function component(
  id: string,
  children: unknown[],
  size = { width: 300, height: 100 },
  formatVersion = 7,
) {
  return {
    format: 'mapping-component',
    formatVersion,
    id,
    name: id,
    size,
    template: { type: 'frame', layout: { type: 'none' }, children },
  };
}

const text = (extra: Record<string, unknown>) => ({
  type: 'text',
  name: 'lbl',
  text: 'x',
  ...extra,
});
const small = { width: 60, height: 20 };
const COMPONENTS: Record<string, unknown> = {
  duo: component('duo', [slotA(), slotB]),
  // The same without `provideTo`: today's marking-wide offer (the first slot with `provide`).
  plain: component('plain', [slotA({ provideTo: undefined }), slotB]),
  // Slot `a` is hidden while empty, so only `b` (scoped) is drawn; the same on a `screen` component.
  half: component('half', [
    slotA({ visible: false, provideTo: undefined, provide: undefined }),
    { ...slotB, provideTo: 'slot' },
  ]),
  pinned: { ...component('pinned', [slotA()]), screen: { anchor: 'center' } },
  box: component('box', [{ type: 'slot', anchors: { left: 0, right: 0, ...full } }], {
    width: 100,
    height: 40,
  }),
  label: component(
    'label',
    [text({ color: { $provided: 'ink', default: '#999999' } })],
    small,
  ),
  reader: component(
    'reader',
    [text({ text: { $field: '$slot.tag', default: 'none' } })],
    small,
  ),
};

const SPEC_JSON = {
  format: 'mapping-spec',
  formatVersion: 4,
  id: 'sc',
  name: 'Scoped',
  version: 1,
  layers: [
    {
      id: 'c',
      name: 'C',
      color: '#6750A4',
      annotationTypes: Object.keys(COMPONENTS).map((id) => ({
        id,
        name: id,
        component: `components/${id}.json`,
        fields: [
          { key: id === 'duo' || id === 'plain' ? 'tag' : 'note', type: 'string' },
        ],
      })),
    },
  ],
};

function parsedSpec() {
  const parsed = parseSpec(SPEC_JSON);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

function catalog(): ComponentCatalog {
  const texts = new Map(
    Object.entries(COMPONENTS).map(([id, c]) => [
      `specs/sc/components/${id}.json`,
      JSON.stringify(c),
    ]),
  );
  const loaded = loadSpecComponents(parsedSpec(), 'specs/sc/sc.spec.json', 1, (path) =>
    texts.get(path),
  );
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  return new Map([['sc', loaded]]);
}

const cat = catalog();

function base(): Project {
  let n = 0;
  const p = applySpecialization(emptyProject(), parsedSpec(), {
    newId: () => `LS${++n}`,
    packageSpecName: 'sc.spec.json',
  });
  return addContainer(p, { id: 'I1', file: 'images/a.png', width: 1000, height: 800 });
}

function add(
  p: Project,
  id: string,
  typeId: string,
  extra: Partial<NewComponentArgs>,
): Project {
  return addComponentMarking(
    p,
    cat,
    {
      markingId: id,
      annotationId: `A_${id}`,
      containerId: 'I1',
      parentId: null,
      specId: 'sc',
      typeId,
      ...extra,
    },
    approximateMeasurer,
  );
}

const rect = (x: number, y = 110) => ({ x, y, width: 60, height: 20 });

/** A parent with a `label` in slot a, one in slot b, and a grandchild under a `box` in slot a. */
function tree(parent: 'duo' | 'plain'): Project {
  let p = add(base(), 'P', parent, { rect: { x: 100, y: 100, width: 300, height: 100 } });
  p = add(p, 'LA', 'label', { parentId: 'P', rect: rect(110) });
  p = add(p, 'LB', 'label', { parentId: 'P', rect: rect(260) });
  p = add(p, 'BX', 'box', {
    parentId: 'P',
    rect: { x: 110, y: 140, width: 100, height: 40 },
  });
  return add(p, 'G', 'label', { parentId: 'BX', rect: rect(120, 150) });
}

function find(node: SceneNode, name: string): SceneNode | undefined {
  if (node.name === name) return node;
  if (!('children' in node)) return undefined;
  for (const child of node.children) {
    const found = find(child, name);
    if (found) return found;
  }
  return undefined;
}

type Draw = ReturnType<ReturnType<typeof createDrawingCache>>;
const draw = (p: Project): Draw => createDrawingCache()(p, cat, approximateMeasurer, 0);
const color = (d: Draw, id: string): string | undefined => {
  const node = find(d.get(id)!.root, 'lbl');
  return node && 'fills' in node
    ? (node.fills?.[0] as { color?: string } | undefined)?.color
    : undefined;
};

describe('provideTo: "slot" in the drawing', () => {
  it('each child gets its slot scope; the grandchild under the scoped child inherits it', () => {
    const d = draw(tree('duo'));
    expect(color(d, 'LA')).toBe('#ff0000');
    expect(color(d, 'LB')).toBe('#0000ff');
    expect(color(d, 'G')).toBe('#ff0000');
  });

  it('without provideTo the first slot provides to every child, as before', () => {
    const d = draw(tree('plain'));
    expect(color(d, 'LA')).toBe('#ff0000');
    expect(color(d, 'LB')).toBe('#ff0000');
  });

  it('a change in a scoped offer redraws only the children of that slot that read it', () => {
    let p = add(base(), 'P', 'duo', {
      rect: { x: 100, y: 100, width: 300, height: 100 },
    });
    p = add(p, 'RA', 'reader', { parentId: 'P', rect: rect(110) });
    p = add(p, 'RB', 'reader', { parentId: 'P', rect: rect(260) });
    const cache = createDrawingCache();
    const before = cache(p, cat, approximateMeasurer, 0);
    const after = cache(setFieldValue(p, 'A_P', 'tag', 'Z'), cat, approximateMeasurer, 0);
    expect(after.get('RA')).not.toBe(before.get('RA'));
    expect(after.get('RB')).toBe(before.get('RB'));
  });

  it('$slot.* reads the slot scope on top of the marking-wide offer, in the measure too', () => {
    let p = add(base(), 'P', 'duo', {
      rect: { x: 100, y: 100, width: 300, height: 100 },
    });
    p = add(p, 'RA', 'reader', { parentId: 'P', rect: rect(110) });
    p = add(p, 'RB', 'reader', { parentId: 'P', rect: rect(260) });
    const offers = (id: string) =>
      markingSlotOffers(p, cat, id, markingComponent(p, cat, id)!);
    expect(offers('RA')).toMatchObject({ tag: 'A', ink: '#ff0000' });
    expect(offers('RB')).toMatchObject({ tag: 'B', ink: '#0000ff' });
  });
});

describe('provideTo where the slots are not all drawn', () => {
  const parentAndChild = (parent: string): Project => {
    const p = add(base(), 'P', parent, {
      rect: { x: 100, y: 100, width: 300, height: 100 },
    });
    return add(p, 'C', 'reader', { parentId: 'P', slot: 'b', rect: rect(260) });
  };

  it('the screen output names the slot of a child even when it is the only slot drawn', () => {
    const p = parentAndChild('half');
    const drawings = draw(p);
    const { instances } = instancesOf(p, p.markings, drawings, 1);
    expect(instances.find((i) => i.parentId !== undefined)?.slot).toBe('b');
  });

  it('a screen component assigns no slot: only the marking-wide offer', () => {
    let p = add(base(), 'P', 'pinned', {
      rect: { x: 100, y: 100, width: 300, height: 100 },
    });
    p = add(p, 'C', 'reader', { parentId: 'P', rect: rect(110) });
    const offers = markingSlotOffers(p, cat, 'C', markingComponent(p, cat, 'C')!);
    expect(offers.tag).toBeUndefined();
  });
});

describe('provideTo: parser', () => {
  const errors = (children: unknown[], formatVersion = 7): string => {
    const result = parseComponentText(
      JSON.stringify(component('x', children, undefined, formatVersion)),
    );
    return result.ok ? '' : result.errors.join('\n');
  };

  it('accepts "slot" next to provide', () => {
    expect(errors([slotA()])).toBe('');
  });

  it('refuses another value, a missing provide, another node and an old version', () => {
    expect(errors([slotA({ provideTo: 'all' })])).toContain('provideTo: expected "slot"');
    expect(errors([slotA({ provide: undefined })])).toContain(
      'provideTo is only valid with provide',
    );
    expect(errors([{ type: 'rect', provideTo: 'slot' }])).toContain(
      'unknown key: provideTo',
    );
    expect(errors([slotA()], 4)).toMatch(/provideTo: only allowed with formatVersion 7/);
  });
});
