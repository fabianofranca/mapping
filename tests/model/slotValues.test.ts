// A2 of #5493: `$slot.<name>` (component format 7): a slot's `provide` offers every value (number, text, color) to its
// child markings; the child reads `{ "$field": "$slot.<name>" }` in any position.
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  createDrawingCache,
  loadSpecComponents,
  arrangeMarking,
  parseSpec,
  setFieldValue,
  type ComponentCatalog,
  type Project,
} from '../../src/model';
import {
  markingComponent,
  type MarkingComponent,
} from '../../src/model/componentCatalog';
import { slotOffersFor } from '../../src/model/componentValues';
import {
  COMPONENT_FORMAT_VERSION_SLOT_VALUES,
  COMPONENT_FORMAT_VERSIONS,
} from '../../src/model/components/componentFormat';
import { parseComponentText } from '../../src/model/components/parseComponent';
import type { SceneNode } from '../../src/model/components/scene';
import { emptyProject } from './fixtures';

const SPEC_ID = 'slotv';
const V = COMPONENT_FORMAT_VERSION_SLOT_VALUES;

const slot = (provide?: Record<string, unknown>) => ({
  type: 'slot',
  anchors: { left: 0, right: 0, top: 0, bottom: 0 },
  layout: { type: 'row', gap: 0, padding: 0 },
  ...(provide === undefined ? {} : { provide }),
});

function component(
  id: string,
  children: unknown[],
  extra: Record<string, unknown> = {},
  size = { width: 300, height: 100 },
) {
  return {
    format: 'mapping-component',
    formatVersion: V,
    id,
    name: id,
    size,
    template: { type: 'frame', layout: { type: 'none' }, children },
    ...extra,
  };
}

const COMPONENTS: Record<string, unknown> = {
  // Offers a number, a text and a color to its children.
  box: component('box', [
    slot({
      width: { $field: 'w', default: 60 },
      word: { $field: 'word', default: 'hi' },
      ink: '#ff0000',
    }),
  ]),
  shell: component('shell', [slot()]),
  inner: component('inner', [slot({ width: 25 })]),
  // Sized by the offered width; reads the text and the color too.
  kid: component(
    'kid',
    [
      {
        type: 'rect',
        name: 'bar',
        width: { $field: '$slot.width', default: 10 },
        height: 8,
        fill: '#123456',
      },
      { type: 'text', name: 'lbl', text: { $field: '$slot.word', default: 'none' } },
    ],
    { sizing: { width: { $field: '$slot.width', default: 40 }, height: 30 } },
    { width: 40, height: 30 },
  ),
  // Does not read `$slot.*`.
  plain: component(
    'plain',
    [{ type: 'rect', name: 'r', fill: '#abcdef' }],
    {},
    {
      width: 20,
      height: 20,
    },
  ),
};

const FIELDS: Record<string, unknown[]> = {
  box: [
    { key: 'w', type: 'number' },
    { key: 'word', type: 'string' },
  ],
};

const SPEC_JSON = {
  format: 'mapping-spec',
  formatVersion: 4,
  id: SPEC_ID,
  name: 'Slot values',
  version: 1,
  layers: [
    {
      id: 'comp',
      name: 'Comp',
      color: '#6750A4',
      annotationTypes: Object.keys(COMPONENTS).map((id) => ({
        id,
        name: id,
        component: `components/${id}.json`,
        fields: FIELDS[id] ?? [{ key: 'note', type: 'string' }],
      })),
    },
  ],
};

function catalog(): ComponentCatalog {
  const parsed = parseSpec(SPEC_JSON);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const texts = new Map(
    Object.entries(COMPONENTS).map(([id, c]) => [
      `specs/slotv/components/${id}.json`,
      JSON.stringify(c),
    ]),
  );
  const loaded = loadSpecComponents(
    parsed.spec,
    'specs/slotv/slotv.spec.json',
    1,
    (path) => texts.get(path),
  );
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  return new Map([[SPEC_ID, loaded]]);
}
const cat = catalog();

function base(): Project {
  const parsed = parseSpec(SPEC_JSON);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let n = 0;
  const p = applySpecialization(emptyProject(), parsed.spec, {
    newId: () => `LS${++n}`,
    packageSpecName: 'slotv.spec.json',
  });
  return addContainer(p, { id: 'I1', file: 'images/s.png', width: 1000, height: 800 });
}

function add(p: Project, id: string, typeId: string, parentId: string | null = null) {
  return addComponentMarking(
    p,
    cat,
    {
      markingId: id,
      annotationId: `A_${id}`,
      containerId: 'I1',
      parentId,
      specId: SPEC_ID,
      typeId,
      rect: { x: 100, y: 100, width: 300, height: 100 },
    },
    approximateMeasurer,
  );
}

const find = (root: SceneNode, name: string): SceneNode | undefined => {
  if (root.name === name) return root;
  if ('children' in root)
    for (const c of root.children) {
      const hit = find(c, name);
      if (hit) return hit;
    }
  return undefined;
};
const draw = (p: Project) => createDrawingCache()(p, cat, approximateMeasurer, 0);
const widthOf = (p: Project, id: string, name: string) =>
  (find(draw(p).get(id)!.root, name) as { width: number }).width;
const textOf = (p: Project, id: string) =>
  (find(draw(p).get(id)!.root, 'lbl') as { text?: string; characters?: string })
    .characters ?? (find(draw(p).get(id)!.root, 'lbl') as { text?: string }).text;

describe('$slot.*: validation', () => {
  it('is accepted at the slot-values version and refused below it, at the key path', () => {
    expect(COMPONENT_FORMAT_VERSIONS).toContain(V);
    const make = (version: number) =>
      JSON.stringify({ ...(COMPONENTS.kid as object), formatVersion: version });
    const ok = parseComponentText(make(V));
    expect(ok.ok).toBe(true);
    const old = parseComponentText(make(5));
    expect(old.ok).toBe(false);
    expect(JSON.stringify(old)).toContain(`only allowed with formatVersion ${V}`);
  });
});

describe('$slot.*: the child reads what the parent offers', () => {
  it('draws at the offered number and text; the nearest ancestor wins per name', () => {
    let p = add(base(), 'P', 'box');
    p = add(p, 'K', 'kid', 'P');
    expect(widthOf(p, 'K', 'bar')).toBe(60);
    expect(textOf(p, 'K')).toBe('hi');
    // A middle marking that offers only `width` wins for it, and the grandparent's `word` still reaches.
    let q = add(base(), 'P', 'box');
    q = add(q, 'M', 'inner', 'P');
    q = add(q, 'K', 'kid', 'M');
    expect(widthOf(q, 'K', 'bar')).toBe(25);
    expect(textOf(q, 'K')).toBe('hi');
  });

  it('takes the default at the top level, and through a parent that offers nothing', () => {
    expect(widthOf(add(base(), 'K', 'kid'), 'K', 'bar')).toBe(10);
    let p = add(base(), 'S', 'shell');
    p = add(p, 'K', 'kid', 'S');
    expect(widthOf(p, 'K', 'bar')).toBe(10);
    expect(textOf(p, 'K')).toBe('none');
  });

  it('changing the parent field redraws the child that reads it and only that one', () => {
    let p = add(base(), 'P', 'box');
    p = add(p, 'K', 'kid', 'P');
    p = add(p, 'D', 'plain', 'P');
    const cache = createDrawingCache();
    const first = cache(p, cat, approximateMeasurer, 0);
    p = setFieldValue(p, 'A_P', 'w', 90);
    const next = cache(p, cat, approximateMeasurer, 0);
    expect((find(next.get('K')!.root, 'bar') as { width: number }).width).toBe(90);
    expect(next.get('K')).not.toBe(first.get('K'));
    expect(next.get('D')).toBe(first.get('D'));
  });
});

describe('$slot.*: arrange and the measure read it too', () => {
  const widthAfterArrange = (p: Project) => {
    const q = arrangeMarking(p, cat, 'P', approximateMeasurer).project;
    return q.markings.find((m) => m.id === 'K')!.rect.width;
  };

  it('the child is laid out at the width its parent offers, and follows the parent field', () => {
    let p = add(base(), 'P', 'box');
    p = add(p, 'K', 'kid', 'P');
    expect(widthAfterArrange(p)).toBe(60);
    p = setFieldValue(p, 'A_P', 'w', 90);
    expect(widthAfterArrange(p)).toBe(90);
  });
});

describe('$slot.*: a `$token` in `provide`', () => {
  it('reaches the child resolved, as the drawing resolves it', () => {
    let p = add(base(), 'P', 'box');
    p = add(p, 'K', 'kid', 'P');
    const box = markingComponent(p, cat, 'P') as MarkingComponent;
    const kid = markingComponent(p, cat, 'K') as MarkingComponent;
    const parsed = parseComponentText(
      JSON.stringify(component('box', [slot({ ink: { $token: 'primary' } })])),
    );
    if (!parsed.ok) throw new Error(JSON.stringify(parsed));
    const tinted: MarkingComponent = {
      ...box,
      component: { ...parsed.component, resolvedTokens: { primary: '#112233' } },
    };
    const reading = {
      ...kid,
      component: {
        ...kid.component,
        template: {
          ...kid.component.template,
          fill: { $field: '$slot.ink' },
        },
      } as typeof kid.component,
    };
    const offers = slotOffersFor(
      p,
      (id) => (id === 'P' ? tinted : reading),
      'K',
      reading.component,
      () => undefined,
    );
    expect(offers.ink).toBe('#112233');
  });
});
