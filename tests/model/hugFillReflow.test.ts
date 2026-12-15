// A1 (#5133, delivery #5128, decisions 14 to 17): a `fill × hug` child inside a `hug` parent is measured again at the
// width it gets, so a multi-line text is as tall as its lines and the parent and the siblings follow, in one call.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { approximateMeasurer, layoutAfterOperation, layoutTrees } from '../../src/model';
import type { Project, Rect } from '../../src/model';
import { layoutScreen, type LayoutNode } from '../../src/model/components/layout';
import { loadLibrary } from '../../src/model/components/library';
import {
  addSized,
  libraryWith,
  rectOf,
  type SizeLibrary,
} from '../support/materializedSizeLibrary';

type Json = Record<string, unknown>;

const LONG =
  'The quick brown fox jumps over the lazy dog while the sun sets behind the hills and the river runs quietly past the old stone bridge near the village market square today';
const SHORT = 'Short';

const column = (component: Json): Json => {
  const template = component.template as Json;
  const slot = (template.children as Json[])[0] as Json;
  return {
    ...component,
    template: {
      ...template,
      children: [{ ...slot, layout: { type: 'column', gap: 0, padding: 0 } }],
    },
  };
};
const fillHug = (component: Json): Json => ({
  ...component,
  sizing: { width: 'fill', height: 'hug' },
});
const fixedWidth = (width: number) => (component: Json) => ({
  ...component,
  sizing: { width, height: 'hug' },
});

const lib = (box: (c: Json) => Json = column): SizeLibrary =>
  libraryWith({ box, label: fillHug }, { container: { width: 393, height: 852 } });

const label = (l: SizeLibrary, p: Project, id: string, parent: string, text: string) =>
  addSized(
    l,
    p,
    id,
    'label',
    { x: 0, y: 0, width: 80, height: 24 },
    {
      parentId: parent,
      values: { text },
    },
  );

function tree(l: SizeLibrary, wrapInOuter = false): Project {
  let p = l.base;
  const host = 'B';
  if (wrapInOuter) {
    p = addSized(l, p, 'O', 'box', { x: 0, y: 0, width: 120, height: 60 });
    p = addSized(
      l,
      p,
      'B',
      'box',
      { x: 0, y: 0, width: 120, height: 60 },
      { parentId: 'O' },
    );
  } else {
    p = addSized(l, p, 'B', 'box', { x: 0, y: 0, width: 120, height: 60 });
  }
  p = label(l, p, 'LONG', host, LONG);
  p = label(l, p, 'SHORT', host, SHORT);
  return p;
}

const laid = (l: SizeLibrary, p: Project) =>
  layoutTrees(p, l.catalog, approximateMeasurer).project;

/** The same labels in a `box` fixed at 393 px: what the long label measures at that width. */
function control(): { long: number; short: number } {
  const l = lib((c) => fixedWidth(393)(column(c)));
  const p = laid(l, tree(l));
  return { long: rectOf(p, 'LONG').height, short: rectOf(p, 'SHORT').height };
}

describe('a `fill × hug` label in a `hug` column', () => {
  const ctl = control();

  it('the control (a box fixed at 393) wraps the long label to several lines', () => {
    expect(ctl.long).toBeGreaterThan(ctl.short * 2);
  });

  it('is as tall as its lines at the width it gets, the sibling right under, the box as tall as both', () => {
    const l = lib();
    const p = laid(l, tree(l));
    expect(rectOf(p, 'LONG')).toMatchObject({ width: 393, height: ctl.long });
    expect(rectOf(p, 'SHORT').y).toBe(rectOf(p, 'LONG').y + ctl.long);
    expect(rectOf(p, 'SHORT').height).toBe(ctl.short);
    expect(rectOf(p, 'B').height).toBe(ctl.long + ctl.short);
  });

  it('gives the same heights with the box nested in another `hug` box', () => {
    const l = lib();
    const p = laid(l, tree(l, true));
    expect(rectOf(p, 'LONG').height).toBe(ctl.long);
    expect(rectOf(p, 'SHORT').y).toBe(rectOf(p, 'LONG').y + ctl.long);
    expect(rectOf(p, 'B').height).toBe(ctl.long + ctl.short);
    expect(rectOf(p, 'O').height).toBe(ctl.long + ctl.short);
  });

  it('shrinks back, in one `layoutAfterOperation` call, after the text is edited to one line', () => {
    const l = lib();
    const before = laid(l, tree(l));
    const annotationId = 'A_LONG';
    const after: Project = {
      ...before,
      annotations: before.annotations.map((a) =>
        a.id === annotationId ? { ...a, values: { ...a.values, text: SHORT } } : a,
      ),
    };
    const next = layoutAfterOperation(
      before,
      after,
      l.catalog,
      approximateMeasurer,
    ).project;
    expect(rectOf(next, 'LONG').height).toBe(ctl.short);
    expect(rectOf(next, 'SHORT').y).toBe(rectOf(next, 'LONG').y + ctl.short);
    expect(rectOf(next, 'B').height).toBe(2 * ctl.short);
  });
});

describe('the same tree through `layoutScreen` (a screen without geometry)', () => {
  const DIR = 'tests/fixtures/materialized-size';
  const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');
  const files = ['label', 'box', 'bar', 'sized'].map((id) => {
    const raw = JSON.parse(read(`components/${id}.json`)) as Json;
    const edited = id === 'box' ? column(raw) : id === 'label' ? fillHug(raw) : raw;
    return { path: `components/${id}.json`, text: JSON.stringify(edited) };
  });
  const library = loadLibrary([
    { path: 'materialized-size.spec.json', text: read('materialized-size.spec.json') },
    ...files,
  ]);
  const node = (id: string, typeId: string, values: Json, children: LayoutNode[] = []) =>
    ({ id, typeId, values, children }) as LayoutNode;
  const run = (width: number, box: LayoutNode) =>
    layoutScreen(
      {
        id: 's',
        name: 'Screen',
        width,
        height: 852,
        background: '#FFF',
        roots: [{ node: box }],
      },
      library,
      approximateMeasurer,
    );
  const boxOf = (result: ReturnType<typeof run>, id: string) =>
    (result.screen.instances.find((i) => i.id === id) as { box: Rect }).box;
  const kids = () => [
    node('LONG', 'label', { text: LONG }),
    node('SHORT', 'label', { text: SHORT }),
  ];

  it('loads without problems', () => {
    expect(library.problems).toEqual([]);
  });

  it('gives the long label its lines, the sibling right under, the box as tall as both', () => {
    const ctl = control().long;
    const result = run(393, node('B', 'box', {}, kids()));
    expect(boxOf(result, 'LONG')).toMatchObject({ width: 393, height: ctl });
    expect(boxOf(result, 'SHORT').y).toBe(boxOf(result, 'LONG').y + ctl);
    expect(boxOf(result, 'B').height).toBe(ctl + boxOf(result, 'SHORT').height);
  });
});
