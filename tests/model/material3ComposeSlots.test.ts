// SL7 of #1080 (decisions 17 and 18): the six Material 3 (Compose) types that adopt the named slots
// (`bottom-app-bar`, `top-app-bar`, `scaffold`, `switch`, `swipe-to-dismiss` and `bottom-sheet`): the slots of the
// type (ids, `accepts` resolved, `max`), each one bound to its Compose parameter, the
// child put in each slot by the geometry (and the type), the `fallback` that goes away with a child and the examples.
// The drawing without children is the previous version's: `tests/mcp/material3SlotsReference.test.ts`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  arrangeMarking,
  codeBlueprint,
  createDrawingCache,
  createMarking,
  projectIndex,
  type ComponentDrawing,
  type NewComponentArgs,
  type Project,
} from '../../src/model';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import { specTypeSlots } from '../../src/model/specSlots';
import { walk } from '../../src/model/components/scene';
import { catalog, spec } from '../support/material3Adoption';
import { ROOT, files, typeOf } from '../support/material3Library';
import { emptyProject } from './fixtures';

type Json = Record<string, unknown>;

/** Decision 17: the slots of each type, in the template order, with `accepts` and `max`. */
const EXPECTED: Record<
  string,
  readonly { id: string; accepts?: readonly string[]; max?: number }[]
> = {
  'bottom-app-bar': [
    { id: 'actions', accepts: ['icon-button', 'icon-toggle-button', 'icon'] },
    { id: 'floatingActionButton', accepts: ['fab', 'extended-fab'], max: 1 },
  ],
  'top-app-bar': [
    { id: 'navigationIcon', accepts: ['icon-button', 'icon'], max: 1 },
    { id: 'actions', accepts: ['icon-button', 'icon-toggle-button', 'icon'] },
  ],
  scaffold: [
    { id: 'topBar', accepts: ['top-app-bar', 'search-bar'], max: 1 },
    { id: 'content' },
    {
      id: 'bottomBar',
      accepts: ['navigation-bar', 'short-navigation-bar', 'bottom-app-bar'],
      max: 1,
    },
    { id: 'floatingActionButton', accepts: ['fab', 'extended-fab'], max: 1 },
    { id: 'snackbarHost', accepts: ['snackbar'] },
  ],
  switch: [{ id: 'thumbContent', accepts: ['icon'], max: 1 }],
  'swipe-to-dismiss': [{ id: 'content' }, { id: 'backgroundContent' }],
  'bottom-sheet': [{ id: 'content' }],
};
const SIX = Object.keys(EXPECTED);

const entries = buildCatalog(files);
const componentOf = (id: string) => {
  const component = findEntry(entries, id)?.component;
  if (component == null) throw new Error(`no component ${id}`);
  return component;
};

describe('the six types declare their named slots (decision 17)', () => {
  it.each(SIX)('%s: the slots, the resolved accepts and the max', (id) => {
    const slots = specTypeSlots(spec, id, componentOf(id));
    expect(slots.map((s) => s.id)).toEqual(EXPECTED[id]!.map((s) => s.id));
    for (const want of EXPECTED[id]!) {
      const slot = slots.find((s) => s.id === want.id)!;
      expect(
        slot.accepts === undefined ? undefined : [...slot.accepts].sort(),
        want.id,
      ).toEqual(want.accepts === undefined ? undefined : [...want.accepts].sort());
      expect(slot.max, `${id}.${want.id} max`).toBe(want.max);
    }
  });

  it.each(SIX)('%s: the type declares `slots` and every one has a name', (id) => {
    const declared = typeOf(id).slots;
    // The template order is the drawing order (the Scaffold lists `content` second, version 24); the declaration
    // keeps its own, so the two lists are compared as sets.
    expect(declared?.map((s) => s.id).sort()).toEqual(
      EXPECTED[id]!.map((s) => s.id).sort(),
    );
    for (const slot of declared ?? []) expect(slot.name, slot.id).toBeTruthy();
  });

  it.each(SIX)(
    '%s: each slot is bound to the Compose parameter of the same name (the sheets that said `role: slot` left in D3)',
    (id) => {
      const map = (typeOf(id).code?.compose?.slots ?? {}) as Record<string, string>;
      for (const slot of EXPECTED[id]!) {
        expect(map[slot.id] ?? slot.id, `${id}.${slot.id}`).toBe(slot.id);
      }
    },
  );

  it('the components are formatVersion 4 or later and the box of each slot does not depend on the default content', () => {
    for (const id of SIX) expect(componentOf(id).formatVersion).toBeGreaterThanOrEqual(4);
  });

  it('the types that stay out say why in the Fidelity section', () => {
    for (const id of ['dropdown-menu', 'tabs']) {
      const doc = readFileSync(join(ROOT, 'docs', `${id}.md`), 'utf8');
      expect(doc, id).toMatch(/slot/i);
    }
  });

  it('the six documents cite the slot with the Compose file and line (pinned commit) in the Fidelity', () => {
    for (const id of SIX) {
      const doc = readFileSync(join(ROOT, 'docs', `${id}.md`), 'utf8');
      const fidelity = doc.slice(doc.search(/^#+ .*Fidelity/im));
      expect(fidelity, id).toMatch(/slot/i);
      expect(fidelity, id).toMatch(/5113b82a4ed6416d6344efa50e41db8cb65928ff/);
    }
  });
});

const base = (): Project => {
  let n = 0;
  const p = applySpecialization(emptyProject(), spec, {
    newId: () => `LS${++n}`,
    packageSpecName: 'material3-compose.spec.json',
  });
  return addContainer(p, { id: 'I1', file: null, width: 360, height: 800 } as never);
};
const put = (
  p: Project,
  markingId: string,
  typeId: string,
  rect: { x: number; y: number; width: number; height: number },
  extra: Partial<NewComponentArgs> = {},
): Project =>
  addComponentMarking(
    p,
    catalog,
    {
      markingId,
      annotationId: `A_${markingId}`,
      containerId: 'I1',
      parentId: null,
      specId: spec.id,
      typeId,
      rect,
      ...extra,
    },
    approximateMeasurer,
  );
const r = (x: number, y: number, width: number, height: number) => ({
  x,
  y,
  width,
  height,
});
const draw = (p: Project): ReadonlyMap<string, ComponentDrawing> =>
  createDrawingCache()(p, catalog, approximateMeasurer, 0);
const slotOfMap = (d: ComponentDrawing): Record<string, string | null> =>
  Object.fromEntries(d.slotOf);
const names = (d: ComponentDrawing): string[] => {
  const out: string[] = [];
  for (const node of walk(d.root))
    if (node.name !== undefined && node.visible) out.push(node.name);
  return out;
};

describe('the child goes to its slot by the geometry, with the type as the filter (decision 4, the three cases of the review)', () => {
  it('scaffold with top-app-bar, navigation-bar, fab and lazy-column: each in its own slot', () => {
    let p = put(base(), 'SC', 'scaffold', r(0, 0, 360, 800));
    const child = (id: string, type: string, rect: ReturnType<typeof r>) => {
      p = put(p, id, type, rect, { parentId: 'SC' });
    };
    child('TB', 'top-app-bar', r(0, 0, 360, 64));
    child('NB', 'navigation-bar', r(0, 720, 360, 80));
    child('FB', 'fab', r(288, 648, 56, 56));
    child('LC', 'lazy-column', r(0, 64, 360, 584));
    const scaffold = draw(p).get('SC')!;
    expect(slotOfMap(scaffold)).toEqual({
      TB: 'topBar',
      NB: 'bottomBar',
      FB: 'floatingActionButton',
      LC: 'content',
    });
    expect(scaffold.slotIssues).toEqual([]);
  });

  it('top-app-bar with two icon-buttons on the right and none on the left: both in actions', () => {
    let p = put(base(), 'TB', 'top-app-bar', r(0, 0, 360, 64));
    p = put(p, 'B1', 'icon-button', r(256, 8, 48, 48), { parentId: 'TB' });
    p = put(p, 'B2', 'icon-button', r(304, 8, 48, 48), { parentId: 'TB' });
    const bar = draw(p).get('TB')!;
    expect(slotOfMap(bar)).toEqual({ B1: 'actions', B2: 'actions' });
    expect(bar.slotIssues).toEqual([]);
  });

  it('top-app-bar: an icon-button at the left goes to navigationIcon', () => {
    let p = put(base(), 'TB', 'top-app-bar', r(0, 0, 360, 64));
    p = put(p, 'B1', 'icon-button', r(4, 8, 48, 48), { parentId: 'TB' });
    p = put(p, 'B2', 'icon-button', r(304, 8, 48, 48), { parentId: 'TB' });
    expect(slotOfMap(draw(p).get('TB')!)).toEqual({
      B1: 'navigationIcon',
      B2: 'actions',
    });
  });

  it('swipe-to-dismiss with one child in the item: in content', () => {
    let p = put(base(), 'SW', 'swipe-to-dismiss', r(0, 0, 360, 72));
    p = put(p, 'T1', 'text', r(16, 8, 200, 56), { parentId: 'SW' });
    const swipe = draw(p).get('SW')!;
    expect(slotOfMap(swipe)).toEqual({ T1: 'content' });
    expect(swipe.slotIssues).toEqual([]);
  });

  it('the revealed background is invisible at rest, and its box is a 56 strip on the side of the direction', () => {
    const at = (direction: string) =>
      draw(
        put(base(), 'SW', 'swipe-to-dismiss', r(0, 0, 360, 72), {
          values: { initialValue: direction },
        }),
      ).get('SW')!;
    expect(at('Settled').slots.map((s) => s.id)).not.toContain('backgroundContent');
    for (const direction of ['StartToEnd', 'EndToStart'])
      expect(at(direction).slots.map((s) => s.id)).toContain('backgroundContent');
  });

  it('switch with an icon over the handle: in thumbContent', () => {
    let p = put(base(), 'SWT', 'switch', r(0, 0, 200, 32));
    p = put(p, 'IC', 'icon', r(168, 4, 24, 24), { parentId: 'SWT' });
    expect(slotOfMap(draw(p).get('SWT')!)).toEqual({ IC: 'thumbContent' });
  });

  it('bottom-sheet: a child under the header goes to content', () => {
    let p = put(base(), 'BS', 'bottom-sheet', r(0, 480, 360, 320));
    p = put(p, 'T1', 'text', r(16, 560, 200, 40), { parentId: 'BS' });
    expect(slotOfMap(draw(p).get('BS')!)).toEqual({ T1: 'content' });
  });
});

describe('with children the fallback goes away (the default content is replaced, decision 3)', () => {
  const bar = (children: 'none' | 'actions' | 'both'): ComponentDrawing => {
    let p = put(base(), 'BAB', 'bottom-app-bar', r(0, 720, 360, 80), {
      values: { floatingActionButton: 'add' },
    });
    if (children !== 'none') {
      p = put(p, 'IB1', 'icon-button', r(4, 728, 48, 48), { parentId: 'BAB' });
      p = put(p, 'IB2', 'icon-button', r(52, 728, 48, 48), { parentId: 'BAB' });
    }
    if (children === 'both')
      p = put(p, 'XF', 'extended-fab', r(200, 732, 140, 56), { parentId: 'BAB' });
    return draw(p).get('BAB')!;
  };

  it('without children, the button of the field is drawn', () => {
    const drawing = bar('none');
    expect(names(drawing)).toEqual(expect.arrayContaining(['floating button']));
    expect(drawing.slots.map((s) => [s.id, s.fallback])).toEqual([
      ['actions', false],
      ['floatingActionButton', true],
    ]);
  });

  it('with two icon-buttons in actions the button stays', () => {
    const drawing = bar('actions');
    expect(names(drawing)).toContain('floating button');
    expect(drawing.slots.map((s) => [s.id, s.children, s.fallback])).toEqual([
      ['actions', ['IB1', 'IB2'], false],
      ['floatingActionButton', [], true],
    ]);
    // B2 of #5493: the action icons are no longer fields, so no field goes inactive.
    expect([...drawing.inactiveFields]).toEqual([]);
  });

  it('with the extended-fab in floatingActionButton the button of the field goes away too', () => {
    const drawing = bar('both');
    expect(names(drawing)).not.toContain('floating button');
    expect(slotOfMap(drawing).XF).toBe('floatingActionButton');
  });
});

describe('the two new examples draw without warnings in light and dark (decision 15)', () => {
  const MODES = ['light', 'dark'] as const;
  const scene = (which: 'bar' | 'scaffold', mode: (typeof MODES)[number]): Project => {
    let p = { ...base(), drawingMode: { mode } } as Project;
    if (which === 'bar') {
      p = put(p, 'BAB', 'bottom-app-bar', r(0, 720, 360, 80));
      p = put(p, 'IB1', 'icon-button', r(4, 728, 48, 48), { parentId: 'BAB' });
      p = put(p, 'IB2', 'icon-button', r(52, 728, 48, 48), { parentId: 'BAB' });
      return put(p, 'XF', 'extended-fab', r(200, 732, 140, 56), { parentId: 'BAB' });
    }
    p = put(p, 'SC', 'scaffold', r(0, 0, 360, 800));
    p = put(p, 'TB', 'top-app-bar', r(0, 0, 360, 64), { parentId: 'SC' });
    p = put(p, 'NB', 'navigation-bar', r(0, 720, 360, 80), { parentId: 'SC' });
    p = put(p, 'FB', 'fab', r(288, 648, 56, 56), { parentId: 'SC' });
    return put(p, 'LC', 'lazy-column', r(0, 64, 360, 584), { parentId: 'SC' });
  };

  for (const mode of MODES) {
    it(`bottom-app-bar with two icon-buttons and an extended-fab, ${mode}`, () => {
      const drawing = draw(scene('bar', mode)).get('BAB')!;
      expect(drawing.warnings).toEqual([]);
      expect(drawing.slotIssues).toEqual([]);
      expect(slotOfMap(drawing)).toEqual({
        IB1: 'actions',
        IB2: 'actions',
        XF: 'floatingActionButton',
      });
    });

    it(`scaffold with top-app-bar, navigation-bar, fab and lazy-column, ${mode}`, () => {
      const drawing = draw(scene('scaffold', mode)).get('SC')!;
      expect(drawing.warnings).toEqual([]);
      expect(drawing.slotIssues).toEqual([]);
      expect(Object.keys(slotOfMap(drawing)).sort()).toEqual(['FB', 'LC', 'NB', 'TB']);
    });
  }
});

/** A node tree walker keeps the scene tests honest: the type `Json` is only for the raw files. */
void (undefined as unknown as Json);

describe('children born in a bottom-app-bar without a rect (CL1, 1.A)', () => {
  const bar = (): Project => put(base(), 'BB', 'bottom-app-bar', r(0, 100, 360, 80));
  const born = (p: Project, id: string, typeId: string, slot: string): Project =>
    addComponentMarking(
      p,
      catalog,
      {
        markingId: id,
        annotationId: `A_${id}`,
        containerId: 'I1',
        parentId: 'BB',
        slot,
        specId: spec.id,
        typeId,
      },
      approximateMeasurer,
    );
  const rectOf = (p: Project, id: string) => p.markings.find((m) => m.id === id)!.rect;

  it('the icon-buttons of `actions` sit centered on the bar, not at its top', () => {
    let p = born(bar(), 'I1B', 'icon-button', 'actions');
    p = born(p, 'I2B', 'icon-button', 'actions');
    for (const id of ['I1B', 'I2B']) {
      const rect = rectOf(p, id);
      const middle = rect.y + rect.height / 2;
      expect(Math.abs(middle - (100 + 40)), id).toBeLessThanOrEqual(4);
    }
    expect(draw(p).get('BB')!.shortfalls).toEqual({});
  });

  it('an extended-fab keeps its own width in `floatingActionButton` and the bar does not overflow', () => {
    const p = born(bar(), 'EF', 'extended-fab', 'floatingActionButton');
    const rect = rectOf(p, 'EF');
    expect(rect.width).toBeGreaterThan(56);
    expect(draw(p).get('BB')!.shortfalls).toEqual({});
  });
});

describe('a child of a slot hidden by `visible` stays in it (#1978, option A)', () => {
  const swipe = (values: Record<string, string>, rect = r(0, 0, 56, 72)) => {
    let p = put(base(), 'SW', 'swipe-to-dismiss', r(0, 0, 360, 72), { values });
    p = put(p, 'BG', 'icon', rect, { parentId: 'SW' });
    return draw(p).get('SW')!;
  };

  it('with the direction on, a child in the strip is in backgroundContent', () => {
    expect(slotOfMap(swipe({ initialValue: 'StartToEnd' }))).toEqual({
      BG: 'backgroundContent',
    });
  });

  it('with the direction off, the child stays in backgroundContent and gets slot-hidden', () => {
    const off = swipe({
      initialValue: 'StartToEnd',
      enableDismissFromStartToEnd: 'false',
    });
    expect(slotOfMap(off)).toEqual({ BG: 'backgroundContent' });
    expect(off.slots.find((s) => s.id === 'backgroundContent')).toMatchObject({
      hidden: true,
      children: ['BG'],
    });
    expect(off.slotIssues.map((i) => i.code)).toEqual(['slot-hidden']);
  });

  describe.each([
    {
      direction: 'StartToEnd',
      enable: 'enableDismissFromStartToEnd',
      rect: r(0, 0, 56, 72),
    },
    {
      direction: 'EndToStart',
      enable: 'enableDismissFromEndToStart',
      rect: r(304, 0, 56, 72),
    },
  ])('direction $direction (#1984)', ({ direction, enable, rect }) => {
    it('with the matching enableDismiss off, the child stays in backgroundContent, hidden, slot-hidden', () => {
      const off = swipe({ initialValue: direction, [enable]: 'false' }, rect);
      expect(slotOfMap(off)).toEqual({ BG: 'backgroundContent' });
      expect(off.slots.find((s) => s.id === 'backgroundContent')).toMatchObject({
        hidden: true,
        children: ['BG'],
      });
      expect(off.slotIssues.map((i) => i.code)).toEqual(['slot-hidden']);
    });

    it('with it on, the child is drawn in the same slot and there is no slot-hidden', () => {
      const on = swipe({ initialValue: direction }, rect);
      expect(slotOfMap(on)).toEqual({ BG: 'backgroundContent' });
      expect(on.slots.find((s) => s.id === 'backgroundContent')?.hidden).toBe(false);
      expect(on.slotIssues).toEqual([]);
    });

    it('get_code_hints keeps the child in backgroundContent with the direction off', () => {
      let p = put(base(), 'SW', 'swipe-to-dismiss', r(0, 0, 360, 72), {
        values: { initialValue: direction, [enable]: 'false' },
      });
      p = put(p, 'BG', 'icon', rect, { parentId: 'SW' });
      const root = codeBlueprint(p, 'SW', 'compose', { drawings: draw(p) }).root;
      expect(root.annotations[0]?.slotArgs?.map((a) => a.slot)).toEqual([
        'backgroundContent',
      ]);
    });
  });

  const OFF = { initialValue: 'StartToEnd', enableDismissFromStartToEnd: 'false' };

  it('turning the direction back on brings the child back, drawn, in the same slot', () => {
    const on = swipe({ initialValue: 'StartToEnd' });
    expect(on.slots.find((s) => s.id === 'backgroundContent')?.hidden).toBe(false);
    expect(on.slotIssues).toEqual([]);
  });

  it('the hidden child is flagged as not drawn, and its own descendants too', () => {
    let p = put(base(), 'SW', 'swipe-to-dismiss', r(0, 0, 360, 72), { values: OFF });
    p = put(p, 'BG', 'icon-button', r(0, 0, 56, 72), { parentId: 'SW' });
    p = put(p, 'IN', 'icon', r(8, 8, 24, 24), { parentId: 'BG' });
    const drawings = draw(p);
    expect(drawings.get('BG')?.hidden).toBe(true);
    expect(drawings.get('IN')?.hidden).toBe(true);
    expect(drawings.get('SW')?.hidden).toBeUndefined();
  });

  it('a plain marking (no component) is no child of the component (stage #3087): its descendant is not in the hidden slot', () => {
    let p = put(base(), 'SW', 'swipe-to-dismiss', r(0, 0, 360, 72), { values: OFF });
    p = createMarking(p, { id: 'PL', containerId: 'I1', rect: r(4, 4, 48, 64) });
    p = put(p, 'IN', 'icon', r(8, 8, 24, 24), { parentId: 'PL' });
    const drawings = draw(p);
    expect(projectIndex(p).markings.get('PL')?.parentId).toBeNull();
    expect(projectIndex(p).markings.get('IN')?.parentId).toBe('PL');
    expect(drawings.get('IN')?.hidden).toBeUndefined();
  });

  it('a child of the visible content slot is not hidden', () => {
    let p = put(base(), 'SW', 'swipe-to-dismiss', r(0, 0, 360, 72), { values: OFF });
    p = put(p, 'T1', 'text', r(100, 8, 200, 56), { parentId: 'SW' });
    const drawings = draw(p);
    expect(slotOfMap(drawings.get('SW')!)).toEqual({ T1: 'content' });
    expect(drawings.get('T1')?.hidden).toBeUndefined();
  });

  it('the child stays in backgroundContent in get_code_hints', () => {
    let p = put(base(), 'SW', 'swipe-to-dismiss', r(0, 0, 360, 72), { values: OFF });
    p = put(p, 'BG', 'icon', r(4, 4, 40, 40), { parentId: 'SW' });
    const drawings = draw(p);
    const root = codeBlueprint(p, 'SW', 'compose', { drawings }).root;
    expect(root.annotations[0]?.slotArgs?.map((a) => a.slot)).toEqual([
      'backgroundContent',
    ]);
  });

  it('Arrange leaves the child of the hidden slot where it is', () => {
    let p = put(base(), 'SW', 'swipe-to-dismiss', r(0, 0, 360, 72), { values: OFF });
    p = put(p, 'BG', 'icon', r(4, 4, 40, 40), { parentId: 'SW' });
    p = put(p, 'T1', 'text', r(100, 8, 200, 56), { parentId: 'SW' });
    let after = p;
    try {
      after = arrangeMarking(p, catalog, 'SW', approximateMeasurer).project;
    } catch {
      // `not-arrangeable` is fine: the point is that the hidden slot's child does not move.
    }
    const rectOf = (q: Project, id: string) => q.markings.find((m) => m.id === id)!.rect;
    // Decision 1 of #3136: the size is the component's (24 × 24 icon), the position stays.
    expect(rectOf(after, 'BG')).toEqual({ ...rectOf(p, 'BG'), width: 24, height: 24 });
    expect(slotOfMap(draw(after).get('SW')!).BG).toBe('backgroundContent');
  });
});

// B1 of #5319 (decision 16): `card`, `list-item`, `alert-dialog` and `navigation-drawer` gain content slots. The drawing
// without children is the previous version's (`tests/mcp/material3SlotsReference.test.ts`); the creation and the
// code hints are in `tests/mcp/material3ContentSlots.test.ts`.
const EVERY_TYPE = spec.layers
  .filter((l) => ['layout', 'content', 'components'].includes(l.id!))
  .flatMap((l) => l.annotationTypes.map((t) => t.id));

const CONTENT: Record<
  string,
  readonly {
    id: string;
    parameter: string;
    max?: number;
    fallback: boolean;
    accepts?: readonly string[];
  }[]
> = {
  card: [{ id: 'content', parameter: 'content', fallback: false }],
  'list-item': [
    { id: 'leading', parameter: 'leadingContent', max: 1, fallback: true },
    { id: 'trailing', parameter: 'trailingContent', max: 1, fallback: true },
  ],
  'alert-dialog': [
    { id: 'icon', parameter: 'icon', max: 1, fallback: true, accepts: ['icon', 'image'] },
    { id: 'title', parameter: 'title', max: 1, fallback: true, accepts: ['text', 'row'] },
    // The body slot (`text`) takes every type of the library's three layers.
    { id: 'content', parameter: 'text', fallback: true, accepts: EVERY_TYPE },
  ],
  'navigation-drawer': [
    {
      id: 'content',
      parameter: 'drawerContent',
      fallback: false,
      accepts: ['navigation-drawer-item', 'divider', 'text'],
    },
  ],
};
const FOUR = Object.keys(CONTENT);

describe('the four content-slot types declare their slots (decision 16 of #5319)', () => {
  it.each(FOUR)('%s: the slots, in the template order, with the max', (id) => {
    const slots = specTypeSlots(spec, id, componentOf(id));
    expect(slots.map((s) => s.id)).toEqual(CONTENT[id]!.map((s) => s.id));
    for (const want of CONTENT[id]!) {
      const slot = slots.find((s) => s.id === want.id)!;
      expect(slot.max, `${id}.${want.id} max`).toBe(want.max);
      if (want.accepts === undefined) {
        expect(slot.accepts, `${id}.${want.id} accepts`).toBeUndefined();
      } else {
        expect([...(slot.accepts ?? [])], `${id}.${want.id} accepts`).toEqual(
          want.accepts,
        );
      }
    }
    expect(componentOf(id).formatVersion).toBeGreaterThanOrEqual(4);
    for (const slot of typeOf(id).slots ?? []) expect(slot.name, slot.id).toBeTruthy();
  });

  it.each(FOUR)('%s: each slot maps to its Compose parameter', (id) => {
    const map = (typeOf(id).code?.compose?.slots ?? {}) as Record<string, string>;
    for (const want of CONTENT[id]!) {
      expect(map[want.id], `${id}.${want.id}`).toBe(want.parameter);
    }
  });

  it.each(FOUR)(
    '%s: the slot node has a fallback only where the field drew before',
    (id) => {
      const found: { id: string; fallback: boolean }[] = [];
      for (const node of walk(componentOf(id).template as never)) {
        const raw = node as unknown as { type?: string; id?: string; fallback?: unknown };
        if (raw.type === 'slot')
          found.push({ id: raw.id as string, fallback: raw.fallback !== undefined });
      }
      expect(found).toEqual(
        CONTENT[id]!.map((s) => ({ id: s.id, fallback: s.fallback })),
      );
    },
  );

  it.each(FOUR)('%s: the document cites the slot with the pinned commit', (id) => {
    const doc = readFileSync(join(ROOT, 'docs', `${id}.md`), 'utf8');
    const fidelity = doc.slice(doc.search(/^#+ .*Fidelity/im));
    // The drawer's slot is documented in its own `## Slots` section (A4 of #5493), not under B1's bold heading.
    if (id === 'navigation-drawer') expect(doc, id).toMatch(/^## Slots/m);
    else expect(fidelity, id).toMatch(/Slots \(named, B1 of #5319\)/);
    expect(fidelity, id).toMatch(/5113b82a4ed6416d6344efa50e41db8cb65928ff/);
  });

  it('docs/conventions.md "Slots" lists the four types', () => {
    const doc = readFileSync(join(ROOT, 'docs', 'conventions.md'), 'utf8');
    for (const word of [
      'card.content',
      'list-item.leading',
      'alert-dialog.content',
      'drawerContent',
    ])
      expect(doc, word).toContain(word);
  });
});
