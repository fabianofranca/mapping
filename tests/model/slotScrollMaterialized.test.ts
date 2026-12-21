// B2 (#5444, delivery #5441, decisions 21 and 22): a scrolling slot (`layout.scroll`) in the materialized layout and in
// `layoutScreen`: on the scroll axis a `fill` child is its content size, a root `weight` shares nothing, the content may
// pass the box with no overflow warning, `itemSize` still applies; the cross axis is unchanged.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { approximateMeasurer, createDrawingCache, layoutTrees } from '../../src/model';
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
type Kind = 'row' | 'column' | 'grid';

const LONG =
  'The quick brown fox jumps over the lazy dog while the sun sets behind the hills';

const slotLayout = (kind: Kind, scroll: boolean, extra: Json = {}): Json => ({
  ...(kind === 'grid' ? { type: 'grid', columns: 2 } : { type: kind }),
  gap: 8,
  padding: 0,
  ...(scroll ? { scroll: true } : {}),
  ...extra,
});
const box =
  (kind: Kind, scroll: boolean, sizing: Json, extra: Json = {}) =>
  (component: Json): Json => {
    const template = component.template as Json;
    const slot = (template.children as Json[])[0] as Json;
    return {
      ...component,
      sizing,
      template: {
        ...template,
        children: [{ ...slot, layout: slotLayout(kind, scroll, extra) }],
      },
    };
  };
const labelSizing =
  (width: unknown, height: unknown, extra: Json = {}) =>
  (component: Json): Json => ({ ...component, sizing: { width, height }, ...extra });

interface Case {
  readonly kind: Kind;
  readonly scroll: boolean;
  readonly sizing: Json;
  readonly label: (c: Json) => Json;
  readonly extra?: Json;
  readonly texts?: readonly string[];
}
const build = (c: Case): { l: SizeLibrary; p: Project } => {
  const l = libraryWith(
    { box: box(c.kind, c.scroll, c.sizing, c.extra), label: c.label },
    { container: { width: 2000, height: 852 } },
  );
  let p = addSized(l, l.base, 'B', 'box', { x: 0, y: 0, width: 300, height: 100 });
  (c.texts ?? ['Short', 'Other', 'Third']).forEach((text, i) => {
    p = addSized(
      l,
      p,
      `K${i}`,
      'label',
      { x: 0, y: 0, width: 40, height: 24 },
      { parentId: 'B', values: { text } },
    );
  });
  return { l, p };
};
const run = (c: Case) => {
  const { l, p } = build(c);
  const out = layoutTrees(p, l.catalog, approximateMeasurer);
  const kids = (c.texts ?? ['Short', 'Other', 'Third']).map((_, i) =>
    rectOf(out.project, `K${i}`),
  );
  return { ...out, kids, l };
};
const BAD = /does not fit|larger than the container/;

describe('a scrolling row: the width is the scroll axis', () => {
  const fillW = labelSizing('fill', 'hug');
  const hugW = labelSizing('hug', 'hug');
  const SIZING = { width: 300, height: 'hug' };

  it('a `fill` child is its content width (as `hug`), not a share of the slot', () => {
    const control = run({ kind: 'row', scroll: false, sizing: SIZING, label: hugW });
    const scrolled = run({ kind: 'row', scroll: true, sizing: SIZING, label: fillW });
    const shared = run({ kind: 'row', scroll: false, sizing: SIZING, label: fillW });
    expect(scrolled.kids.map((r) => r.width)).toEqual(control.kids.map((r) => r.width));
    expect(shared.kids.map((r) => r.width)).not.toEqual(
      scrolled.kids.map((r) => r.width),
    );
  });

  it('a root `weight` shares nothing', () => {
    const weighted = labelSizing('hug', 'hug', { weight: 1 });
    const control = run({ kind: 'row', scroll: false, sizing: SIZING, label: hugW });
    const scrolled = run({ kind: 'row', scroll: true, sizing: SIZING, label: weighted });
    const shared = run({ kind: 'row', scroll: false, sizing: SIZING, label: weighted });
    expect(scrolled.kids.map((r) => r.width)).toEqual(control.kids.map((r) => r.width));
    expect(shared.kids.map((r) => r.width)).not.toEqual(control.kids.map((r) => r.width));
  });

  it('the content may pass the box with no overflow warning (and none without the key is silent only if it fits)', () => {
    const wide = (scroll: boolean) =>
      run({
        kind: 'row',
        scroll,
        sizing: SIZING,
        label: hugW,
        texts: [LONG, LONG, LONG],
      });
    const scrolled = wide(true);
    expect(scrolled.warnings.map((w) => w.text).filter((t) => BAD.test(t))).toEqual([]);
    expect(
      wide(false)
        .warnings.map((w) => w.text)
        .some((t) => BAD.test(t)),
    ).toBe(true);
    const { l, project } = scrolled;
    expect(
      createDrawingCache()(project, l.catalog, approximateMeasurer, 0).get('B')!.overflow,
    ).toBe(false);
  });

  it('`itemSize` still sets each page', () => {
    const { kids } = run({
      kind: 'row',
      scroll: true,
      sizing: SIZING,
      label: fillW,
      extra: { itemSize: 120 },
    });
    expect(kids.map((r) => r.width)).toEqual([120, 120, 120]);
  });

  it('the cross axis is unchanged', () => {
    const cross = (scroll: boolean) =>
      run({
        kind: 'row',
        scroll,
        sizing: { width: 300, height: 100 },
        label: labelSizing('hug', 'fill'),
      }).kids.map((r) => r.height);
    expect(cross(true)).toEqual(cross(false));
  });
});

describe('a scrolling column: the height is the scroll axis', () => {
  const SIZING = { width: 300, height: 100 };
  // The control has room for every child: a column that is too short now limits them in order (decision 21 of #5491).
  const ROOMY = { width: 300, height: 400 };
  const texts = [LONG, LONG, LONG];

  it('a `fill` child is its content height, not a share of the slot', () => {
    const control = run({
      kind: 'column',
      scroll: false,
      sizing: ROOMY,
      label: labelSizing('fill', 'hug'),
      texts,
    });
    const scrolled = run({
      kind: 'column',
      scroll: true,
      sizing: SIZING,
      label: labelSizing('fill', 'fill'),
      texts,
    });
    const shared = run({
      kind: 'column',
      scroll: false,
      sizing: SIZING,
      label: labelSizing('fill', 'fill'),
      texts,
    });
    expect(scrolled.kids.map((r) => r.height)).toEqual(control.kids.map((r) => r.height));
    expect(shared.kids.map((r) => r.height)).not.toEqual(
      scrolled.kids.map((r) => r.height),
    );
  });

  it('a root `weight` shares nothing', () => {
    const weighted = labelSizing('fill', 'hug', { weight: 1 });
    const control = run({
      kind: 'column',
      scroll: false,
      sizing: ROOMY,
      label: labelSizing('fill', 'hug'),
      texts,
    });
    const scrolled = run({
      kind: 'column',
      scroll: true,
      sizing: SIZING,
      label: weighted,
      texts,
    });
    expect(scrolled.kids.map((r) => r.height)).toEqual(control.kids.map((r) => r.height));
  });

  it('the content passes the box with no overflow warning; the cross axis is the slot width', () => {
    const { warnings, kids } = run({
      kind: 'column',
      scroll: true,
      sizing: SIZING,
      label: labelSizing('fill', 'hug'),
      texts,
    });
    expect(warnings.map((w) => w.text).filter((t) => BAD.test(t))).toEqual([]);
    expect(kids.every((r) => r.width === 300)).toBe(true);
    expect(kids.reduce((s, r) => s + r.height, 0)).toBeGreaterThan(100);
  });

  it('`itemSize` still sets each page', () => {
    const { kids } = run({
      kind: 'column',
      scroll: true,
      sizing: SIZING,
      label: labelSizing('fill', 'fill'),
      extra: { itemSize: 60 },
      texts,
    });
    expect(kids.map((r) => r.height)).toEqual([60, 60, 60]);
  });
});

describe('a scrolling vertical grid: the height (the lines) is the scroll axis', () => {
  const SIZING = { width: 300, height: 100 };
  const texts = [LONG, 'Short', 'Other', 'Third'];

  it('a `fill` height is the child content, not the height of its line', () => {
    const stretched = run({
      kind: 'grid',
      scroll: false,
      sizing: SIZING,
      label: labelSizing('fill', 'fill'),
      texts,
    });
    const scrolled = run({
      kind: 'grid',
      scroll: true,
      sizing: SIZING,
      label: labelSizing('fill', 'fill'),
      texts,
    });
    // Without the key the short sibling of the tall one is as tall as its line; with it, it is its own content.
    expect(stretched.kids[1]!.height).toBe(stretched.kids[0]!.height);
    expect(scrolled.kids[1]!.height).toBeLessThan(scrolled.kids[0]!.height);
  });

  it('the content passes the box with no overflow warning', () => {
    const { warnings } = run({
      kind: 'grid',
      scroll: true,
      sizing: SIZING,
      label: labelSizing('fill', 'hug'),
      texts: [LONG, LONG, LONG, LONG, LONG, LONG],
    });
    expect(warnings.map((w) => w.text).filter((t) => BAD.test(t))).toEqual([]);
  });
});

describe('the same slot through `layoutScreen`', () => {
  const DIR = 'tests/fixtures/materialized-size';
  const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');
  const screen = (
    kind: Kind,
    scroll: boolean,
    label: (c: Json) => Json,
    texts: string[],
  ) => {
    const files = ['label', 'box', 'bar', 'sized'].map((id) => {
      const raw = JSON.parse(read(`components/${id}.json`)) as Json;
      const edited =
        id === 'box'
          ? box(kind, scroll, { width: 300, height: kind === 'row' ? 'hug' : 100 })(raw)
          : id === 'label'
            ? label(raw)
            : raw;
      return { path: `components/${id}.json`, text: JSON.stringify(edited) };
    });
    const library = loadLibrary([
      { path: 'materialized-size.spec.json', text: read('materialized-size.spec.json') },
      ...files,
    ]);
    expect(library.problems).toEqual([]);
    const result = layoutScreen(
      {
        id: 's',
        name: 'Screen',
        width: 400,
        height: 852,
        background: '#FFF',
        roots: [
          {
            node: {
              id: 'B',
              typeId: 'box',
              values: {},
              children: texts.map((text, i) => ({
                id: `K${i}`,
                typeId: 'label',
                values: { text },
                children: [],
              })),
            } as LayoutNode,
          },
        ],
      },
      library,
      approximateMeasurer,
    );
    const boxOf = (id: string) =>
      (result.screen.instances.find((i) => i.id === id) as { box: Rect }).box;
    return { boxOf, result };
  };

  it('row: a `fill` child is its content width, as `hug`', () => {
    const texts = ['Short', 'Other', 'Third'];
    const control = screen('row', false, labelSizing('hug', 'hug'), texts);
    const scrolled = screen('row', true, labelSizing('fill', 'hug'), texts);
    const shared = screen('row', false, labelSizing('fill', 'hug'), texts);
    const widths = (s: typeof control) => texts.map((_, i) => s.boxOf(`K${i}`).width);
    expect(widths(scrolled)).toEqual(widths(control));
    expect(widths(shared)).not.toEqual(widths(control));
  });

  it('row: `weight` shares nothing and `itemSize` still applies', () => {
    const texts = ['Short', 'Other', 'Third'];
    const control = screen('row', false, labelSizing('hug', 'hug'), texts);
    const weighted = screen('row', true, labelSizing('hug', 'hug', { weight: 1 }), texts);
    const widths = (s: typeof control) => texts.map((_, i) => s.boxOf(`K${i}`).width);
    expect(widths(weighted)).toEqual(widths(control));
  });

  it('column: a `fill` child is its content height, with no overflow warning', () => {
    const texts = [LONG, LONG, LONG];
    // The control scrolls too: a `hug` child of a fixed-height column is now cut to the room left (HC2 of #5611).
    const control = screen('column', true, labelSizing('fill', 'hug'), texts);
    const scrolled = screen('column', true, labelSizing('fill', 'fill'), texts);
    const heights = (s: typeof control) => texts.map((_, i) => s.boxOf(`K${i}`).height);
    expect(heights(scrolled)).toEqual(heights(control));
    expect(scrolled.result.warnings.filter((t) => BAD.test(t))).toEqual([]);
  });

  it('grid: a `fill` height is the child content, not its line', () => {
    const texts = [LONG, 'Short'];
    const stretched = screen('grid', false, labelSizing('fill', 'fill'), texts);
    const scrolled = screen('grid', true, labelSizing('fill', 'fill'), texts);
    expect(stretched.boxOf('K1').height).toBe(stretched.boxOf('K0').height);
    expect(scrolled.boxOf('K1').height).toBeLessThan(scrolled.boxOf('K0').height);
  });
});
