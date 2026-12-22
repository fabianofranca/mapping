// Phase C2 of #5493: the `diverges` notices of the Material 3 (Compose) layout types. Each case draws what the notice
// claimed (so the notice can go) and pins that the notice is gone or cites the decision that keeps it.
import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  codeBlueprint,
  createDrawingCache,
  layoutAfterOperation,
  setChildLayout,
  setFieldValue,
  setMarkingRect,
  type Project,
  type Rect,
} from '../../src/model';
import type { SceneNode, TextNode } from '../../src/model/components/scene';
import { absoluteBoxes, walk } from '../../src/model/components/scene';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import { at, base, catalog, put } from '../support/material3Adoption';
import { drawIn, files, spec, text, typeOf } from '../support/material3Library';

const library = buildCatalog(files);
type Values = Record<string, unknown>;
type Kid = [typeId: string, values: Values, slot?: string];

const lay = (prev: Project, next: Project) =>
  layoutAfterOperation(prev, next, catalog, approximateMeasurer).project;

/** The marking `C` of `typeId` with `kids` as its children `K0`, `K1`..., laid out as the app does. */
function compose(
  typeId: string,
  values: Values,
  kids: Kid[] = [],
  rect: Rect = { x: 0, y: 0, width: 360, height: 400 },
): Project {
  const empty = base(600);
  let p = put(empty, { markingId: 'C', typeId, rect, values: values as never });
  kids.forEach(([type, v, slot], i) => {
    p = put(p, {
      markingId: `K${i}`,
      typeId: type,
      parentId: 'C',
      rect: { x: rect.x + 1, y: rect.y + 1, width: 100, height: 56 },
      values: v as never,
      ...(slot === undefined ? {} : { slot }),
    });
  });
  return lay(empty, p);
}

const drawing = (p: Project, id = 'C') =>
  createDrawingCache()(p, catalog, approximateMeasurer, 0).get(id)!;

function nodes(root: SceneNode): SceneNode[] {
  return [...walk(root)];
}
const textOf = (root: SceneNode, name: string): TextNode =>
  nodes(root).find((n): n is TextNode => n.type === 'text' && n.name === name)!;
const named = (root: SceneNode, name: string): SceneNode[] =>
  nodes(root).filter((n) => n.name === name && n.visible);
/** The absolute `x` of each visible node of this name. */
const lefts = (root: SceneNode, name: string): number[] => {
  const boxes = absoluteBoxes(root);
  return named(root, name).map((n) => boxes.get(n.id)!.x);
};
const lineCount = (n: TextNode) => Math.round(n.height / n.style.lineHeight!);

/** A component drawn alone in a box of `size` (its declared size without one). */
function alone(id: string, values: Values, size?: { width: number; height: number }) {
  const entry = findEntry(library, id)!;
  return drawIn(library, entry, values as never, 'light', size).root;
}

interface Notice {
  kind: string;
  message: string;
  ref: string;
}
const noticesOf = (typeId: string, field?: string): Notice[] => {
  const type = typeOf(typeId) as unknown as {
    notices?: Notice[];
    fields: { key: string; notices?: Notice[] }[];
  };
  return field === undefined
    ? (type.notices ?? [])
    : (type.fields.find((f) => f.key === field)?.notices ?? []);
};
const fieldKeys = (typeId: string) => typeOf(typeId).fields.map((f) => f.key);
const codeNotes = (typeId: string): string =>
  (typeOf(typeId) as unknown as { code: { compose: { notes: string } } }).code.compose
    .notes;
const paramsOf = (p: Project) =>
  codeBlueprint(p, 'C', 'compose', {
    drawings: createDrawingCache()(p, catalog, approximateMeasurer, 0),
  }).root.annotations[0]!.params;

const LONG = 'A very long label that goes on and on and does not fit';

describe('notices that were out of date: the drawing behaves as Compose', () => {
  it('scaffold: the bars and the FAB are drawn in their slots', () => {
    const screenRect = { x: 0, y: 0, width: 600, height: 800 };
    const empty = base(600);
    let p = put(empty, {
      markingId: 'C',
      typeId: 'scaffold',
      rect: screenRect,
      values: { floatingActionButtonPosition: 'End' } as never,
    });
    // Each child is born where its slot is (a plain `none` slot keeps the offset it is given).
    const kids: [string, string, Rect][] = [
      ['top-app-bar', 'topBar', { x: 0, y: 0, width: 600, height: 64 }],
      ['navigation-bar', 'bottomBar', { x: 0, y: 720, width: 600, height: 80 }],
      ['fab', 'floatingActionButton', { x: 528, y: 648, width: 56, height: 56 }],
    ];
    kids.forEach(([typeId, slot, rect], i) => {
      p = put(p, { markingId: `K${i}`, typeId, parentId: 'C', slot, rect });
    });
    p = lay(empty, p);
    const screen = at(p, 'C');
    expect(at(p, 'K0').y).toBe(screen.y);
    expect(at(p, 'K1').y + at(p, 'K1').height).toBe(screen.y + screen.height);
    expect(at(p, 'K2')).toEqual(kids[2]![2]);
    expect(noticesOf('scaffold')).toEqual([]);
  });

  it('box: every operation puts a hand-moved child back by contentAlignment', () => {
    const p = compose(
      'box',
      {
        contentAlignment: 'Center',
        width: 'fixed',
        height: 'fixed',
        fixedWidth: 200,
        fixedHeight: 160,
      },
      [['button', { contentText: 'Ok' }]],
    );
    const moved = setMarkingRect(p, 'K0', { ...at(p, 'K0'), x: 0, y: 0 });
    expect(at(lay(p, moved), 'K0')).toEqual(at(p, 'K0'));
    expect(noticesOf('box', 'contentAlignment')).toEqual([]);
  });

  it("box: a child's own `align` and `justify` are drawn and written as Modifier.align", () => {
    const p = compose(
      'box',
      { width: 'fixed', height: 'fixed', fixedWidth: 200, fixedHeight: 160 },
      [['button', { contentText: 'Ok' }]],
    );
    const own = lay(p, setChildLayout(p, 'K0', { align: 'end', justify: 'end' }));
    const child = at(own, 'K0');
    expect([child.x + child.width, child.y + child.height]).toEqual([200, 160]);
    const platform = spec.platforms!.find((x) => x.id === 'compose') as unknown as {
      layout: { none: { align: string } };
    };
    expect(platform.layout.none.align).toBe('Modifier.align(Alignment.{place})');
    expect(noticesOf('box')).toEqual([]);
  });

  it('top-app-bar: changing `composable` resizes the marking', () => {
    const p = compose('top-app-bar', { title: 'Home' });
    const large = lay(p, setFieldValue(p, 'A_C', 'composable', 'LargeTopAppBar'));
    expect([at(p, 'C').height, at(large, 'C').height]).toEqual([64, 152]);
    expect(noticesOf('top-app-bar')).toEqual([]);
  });

  it.each([
    ['button', { contentText: LONG }, 'label'],
    ['extended-fab', { text: LONG, icon: 'add' }, 'text'],
    ['chip', { label: LONG }, 'label'],
  ])('%s: a long label widens the marking and stays on one line', (id, values, name) => {
    const p = compose(id, values);
    const label = textOf(drawing(p).root, name);
    expect(lineCount(label)).toBe(1);
    expect(at(p, 'C').width).toBeGreaterThan(label.width);
    expect(noticesOf(id)).toEqual([]);
    expect(noticesOf(id, name)).toEqual([]);
  });

  it('checkbox: 48 x 48 alone and only as wide as its label, not as the container', () => {
    const alone48 = at(compose('checkbox', { label: '' }), 'C');
    expect([alone48.width, alone48.height]).toEqual([48, 48]);
    const labeled = at(compose('checkbox', { label: 'Remember me' }), 'C');
    expect(labeled.height).toBe(48);
    expect(labeled.width).toBeGreaterThan(48);
    expect(labeled.width).toBeLessThan(200);
    expect(noticesOf('checkbox')).toEqual([]);
  });

  it('chip: the avatar applies to the input chip only and replaces the leading icon', () => {
    const values = {
      avatar: 'https://example.com/a.png',
      leadingIcon: 'add',
      label: 'Ana',
    };
    const input = drawing(compose('chip', { ...values, composable: 'InputChip' })).root;
    expect(named(input, 'avatar image')).toHaveLength(1);
    expect(named(input, 'add')).toHaveLength(0);
    const assist = drawing(compose('chip', { ...values, composable: 'AssistChip' })).root;
    expect(named(assist, 'avatar image')).toHaveLength(0);
    expect(named(assist, 'add')).toHaveLength(1);
    expect(noticesOf('chip', 'avatar')).toEqual([]);
  });

  it('card: a child marking is drawn in the content slot', () => {
    const p = compose('card', { title: 'Title' }, [['button', { contentText: 'Go' }]]);
    expect(at(p, 'K0').x).toBe(at(p, 'C').x + 16);
    expect(noticesOf('card')).toEqual([]);
  });

  it('slider: the marking measures the 48 high area by itself', () => {
    const p = compose('slider', {}, [], { x: 0, y: 0, width: 300, height: 30 });
    expect(at(p, 'C').height).toBe(48);
    expect(noticesOf('slider')).toEqual([]);
  });

  it('column: a child that does not fit is shrunk to the space left, as Compose does', () => {
    const p = compose(
      'column',
      {
        width: 'fixed',
        height: 'fixed',
        fixedWidth: 300,
        fixedHeight: 90,
        verticalArrangementSpacedBy: 0,
      },
      [
        ['button', { contentText: 'a' }],
        ['button', { contentText: 'b' }],
      ],
    );
    expect([at(p, 'K0').height, at(p, 'K1').height]).toEqual([48, 42]);
    expect(noticesOf('column')).toEqual([]);
  });

  it('divider: the padding fields are a usage hint kept in the code notes', () => {
    expect(codeNotes('divider')).toContain('Modifier.padding(horizontal =');
    expect(codeNotes('divider')).toContain('Modifier.padding(start =');
    expect(noticesOf('divider')).toEqual([]);
  });
});

describe('fixed in the library', () => {
  const GRID = { width: 'fixed', height: 'fixed', fixedWidth: 360, fixedHeight: 400 };
  const buttons = (n: number): Kid[] =>
    Array.from({ length: n }, (_, i) => ['button', { contentText: `${i}` }] as Kid);

  it('lazy-vertical-grid: each child takes the cell width', () => {
    const p = compose('lazy-vertical-grid', GRID, buttons(3));
    // (360 - 2 x 16 - 8) / 2
    expect([at(p, 'K0').width, at(p, 'K1').width, at(p, 'K2').width]).toEqual([
      160, 160, 160,
    ]);
    expect(noticesOf('lazy-vertical-grid')).toEqual([]);
  });

  it('lazy-vertical-grid: `columnWidth` gives fixed-size cells and a child `span` covers tracks', () => {
    const p = compose('lazy-vertical-grid', { ...GRID, columnWidth: 100 }, buttons(3));
    expect([at(p, 'K0').width, at(p, 'K1').x - at(p, 'K0').x]).toEqual([100, 108]);
    const wide = lay(p, setChildLayout(p, 'K0', { span: 2 }));
    expect(at(wide, 'K0').width).toBe(208);
    expect(codeNotes('lazy-vertical-grid')).toContain('GridCells.FixedSize');
  });

  it('lazy-vertical-grid: `reverseLayout` draws the lines in reverse order', () => {
    const p = compose('lazy-vertical-grid', { reverseLayout: 'true' }, buttons(3));
    expect(at(p, 'K2').y).toBeLessThan(at(p, 'K0').y);
    expect(at(p, 'K0').x).toBeLessThan(at(p, 'K1').x);
    const field = typeOf('lazy-vertical-grid').fields.find(
      (f) => f.key === 'reverseLayout',
    )!;
    expect((field as { codeOnly?: boolean }).codeOnly).toBeUndefined();
  });

  it('horizontal-pager: each page takes the pager width, so only one shows', () => {
    const p = compose(
      'horizontal-pager',
      {
        width: 'fixed',
        height: 'fixed',
        fixedWidth: 360,
        fixedHeight: 240,
        contentPadding: 16,
      },
      [
        ['card', { title: 'a' }],
        ['button', { contentText: 'b' }],
      ],
    );
    expect([at(p, 'K0').width, at(p, 'K1').width]).toEqual([328, 328]);
    expect(at(p, 'K1').x).toBeGreaterThanOrEqual(360 - 16);
    const slot = nodes(drawing(p).root).find(
      (n) => (n as { sourceType?: string }).sourceType === 'slot',
    ) as { clipChildren?: boolean };
    expect(slot.clipChildren).toBe(true);
    expect(noticesOf('horizontal-pager')).toEqual([]);
  });

  it('fab: the `content` slot takes other content in place of the icon', () => {
    const plain = drawing(compose('fab', { content: 'add' })).root;
    expect(named(plain, 'add')).toHaveLength(1);
    const p = compose('fab', { content: 'add' }, [['text', { text: 'A' }]]);
    expect(named(drawing(p).root, 'add')).toHaveLength(0);
    const [fab, child] = [at(p, 'C'), at(p, 'K0')];
    expect(Math.abs(child.x + child.width / 2 - (fab.x + fab.width / 2))).toBeLessThan(1);
    expect(noticesOf('fab')).toEqual([]);
  });

  it('list-item: the three texts wrap and the item grows', () => {
    const p = compose('list-item', {
      headlineContent: 'Headline '.repeat(20),
      overlineContent: 'Overline '.repeat(30),
      supportingContent: 'Supporting '.repeat(30),
    });
    const root = drawing(p).root;
    expect(lineCount(textOf(root, 'overline'))).toBeGreaterThan(1);
    expect(lineCount(textOf(root, 'title'))).toBeGreaterThan(1);
    expect(lineCount(textOf(root, 'supporting'))).toBeGreaterThan(2);
    expect(at(p, 'C').height).toBeGreaterThan(88);
    expect(noticesOf('list-item')).toEqual([]);
  });

  describe('slider', () => {
    const WIDTH = 300;
    const handles = (values: Values) =>
      lefts(alone('slider', values, { width: WIDTH, height: 48 }), 'handle');

    it('the range handles at 0 and 1 sit at the ends of the track, with steps', () => {
      const range = {
        composable: 'RangeSlider',
        steps: 4,
        valueStart: 0,
        valueEndInclusive: 1,
      };
      expect(handles(range)).toEqual([0, WIDTH - 4]);
      expect(noticesOf('slider', 'valueEndInclusive')).toEqual([]);
    });

    it('an end below the start is drawn at the start', () => {
      const range = {
        composable: 'RangeSlider',
        valueStart: 0.6,
        valueEndInclusive: 0.2,
      };
      const [start, end] = handles(range);
      expect(end).toBe(start);
    });

    it('many steps: the ticks overlap inside the track and nothing overflows', () => {
      const p = compose('slider', { steps: 100, value: 0.5 }, [], {
        x: 0,
        y: 0,
        width: 328,
        height: 48,
      });
      const { root, warnings } = drawing(p);
      expect(warnings ?? []).toEqual([]);
      const ticks = lefts(root, 'position');
      expect(ticks).toHaveLength(102);
      expect(ticks[ticks.length - 1]! + 4).toBeLessThanOrEqual(at(p, 'C').width);
      expect(noticesOf('slider', 'steps')).toEqual([]);
    });
  });

  it.each([
    ['TopAppBar', 'title', 64],
    ['CenterAlignedTopAppBar', 'centered title', 64],
    ['MediumTopAppBar', 'large title', 112],
    ['LargeTopAppBar', 'large title', 152],
  ])('%s: the title wraps like a Text', (composable, name, height) => {
    const root = alone(
      'top-app-bar',
      { title: LONG, composable },
      { width: 240, height },
    );
    const title = nodes(root).find(
      (n): n is TextNode => n.type === 'text' && n.visible && n.name === name,
    )!;
    expect([title.style.wrap, title.style.maxLines, title.style.ellipsis]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('top-app-bar: the code notes say how to truncate the title', () => {
    expect(codeNotes('top-app-bar')).toContain('TextOverflow.Ellipsis');
    expect(noticesOf('top-app-bar', 'title')).toEqual([]);
  });

  it('top-app-bar: `subtitle` and `subtitleContentColor` are removed, with a migration step', () => {
    for (const key of ['subtitle', 'subtitleContentColor']) {
      expect(fieldKeys('top-app-bar')).not.toContain(key);
    }
    const to27 = spec.migrations!.filter((m) => m.to === 27);
    expect(to27.length).toBeGreaterThan(0);
    for (const migration of to27) {
      expect(migration.steps).toEqual(
        expect.arrayContaining([
          { op: 'remove-field', type: 'top-app-bar', field: 'subtitle' },
          { op: 'remove-field', type: 'top-app-bar', field: 'subtitleContentColor' },
        ]),
      );
    }
    expect(
      named(alone('top-app-bar', { title: 'a', subtitle: 'b' }), 'subtitle'),
    ).toEqual([]);
  });

  it('switch: the code passes the Close icon for the off state', () => {
    const p = compose('switch', { checked: 'false', thumbContent: 'true' });
    const passed = paramsOf(p).find((a) => a.name === 'thumbContent')?.value;
    expect(passed).toContain('Icons.Filled.Check else Icons.Filled.Close');
    const without = paramsOf(compose('switch', { thumbContent: 'false' }));
    expect(without.map((a) => a.name)).not.toContain('thumbContent');
    expect(noticesOf('switch', 'thumbContent')).toEqual([]);
  });

  it('switch: that the Switch has no label is said in the code notes', () => {
    expect(codeNotes('switch')).toContain('The Switch has no label');
    expect(noticesOf('switch', 'label')).toEqual([]);
  });
});

describe('review findings of #5569', () => {
  it('switch: a filled `thumbContent` slot is the only `thumbContent` argument', () => {
    const p = compose('switch', { thumbContent: 'true' }, [
      ['icon', { imageVector: 'add' }, 'thumbContent'],
    ]);
    const [annotation] = codeBlueprint(p, 'C', 'compose', {
      drawings: createDrawingCache()(p, catalog, approximateMeasurer, 0),
    }).root.annotations;
    expect(annotation!.slotArgs!.map((a) => a.name)).toEqual(['thumbContent']);
    expect(annotation!.params.map((a) => a.name)).not.toContain('thumbContent');
  });

  it('horizontal-pager: by default it takes the available width, as tall as its pages', () => {
    const p = compose('horizontal-pager', {}, [
      ['card', { title: 'a' }],
      ['button', { contentText: 'b' }],
    ]);
    const { warnings } = drawing(p);
    expect(warnings ?? []).toEqual([]);
    const pager = at(p, 'C');
    expect(pager.width).toBe(600); // the container width
    expect([at(p, 'K0').width, at(p, 'K1').width]).toEqual([600, 600]);
    expect(at(p, 'K1').x).toBeGreaterThanOrEqual(pager.x + pager.width);
    expect(pager.height).toBe(Math.max(at(p, 'K0').height, at(p, 'K1').height));
  });

  it.each([
    ['MediumTopAppBar', 112],
    ['LargeTopAppBar', 152],
  ])('%s: the large title is clipped below the 64 top row', (composable, height) => {
    const root = alone(
      'top-app-bar',
      { title: `${LONG} ${LONG}`, composable, navigationIcon: 'menu' },
      { width: 240, height },
    );
    const boxes = absoluteBoxes(root);
    const title = named(root, 'large title').find((n) => n.type === 'text')!;
    const clips = nodes(root).filter(
      (n) =>
        (n as { clip?: boolean }).clip === true && nodes(n).includes(title) && n !== root,
    );
    expect(clips.map((n) => [boxes.get(n.id)!.y, boxes.get(n.id)!.height])).toEqual([
      [64, height - 64],
    ]);
  });

  it('lazy-vertical-grid: a child with a set width also takes the cell width', () => {
    const p = compose(
      'lazy-vertical-grid',
      { width: 'fixed', height: 'fixed', fixedWidth: 360, fixedHeight: 400 },
      [['card', { width: 'fixed', fixedWidth: 80 }]],
    );
    expect(at(p, 'K0').width).toBe(160);
  });
});

describe('notices that stay cite the decision', () => {
  it.each([
    ['lazy-column', undefined, '#1078'],
    ['icon', 'imageVector', '#833'],
    ['icon', 'imageVector', '#5319'],
    ['image', undefined, '#1903'],
  ])('%s %s: %s', (type, field, decision) => {
    const [notice] = noticesOf(type as string, field as string | undefined);
    // A `ref` of this library is the type's document (checked by the library tests): the document names the decision.
    expect(notice!.ref).toBe(`docs/${type}.md`);
    expect(text(notice!.ref)).toContain(decision);
  });
});

/** The code params of the marking `C`, by name. */
const codeOf = (p: Project) => Object.fromEntries(paramsOf(p).map((a) => [a.name, a]));
const emitted = (typeId: string, values: Values) =>
  codeOf(compose(typeId, values, [], { x: 0, y: 0, width: 200, height: 48 }));
const fieldOf = (typeId: string, key: string) =>
  typeOf(typeId).fields.find((f) => f.key === key) as unknown as {
    codeOnly?: boolean;
    default?: unknown;
  };

describe('parameters the library was missing', () => {
  describe('lazy-vertical-grid: `columns` and the arrangements reach the code', () => {
    it.each([
      [{ columns: 3 }, 'GridCells.Fixed(3)'],
      [{ columns: 3, minSize: 120 }, 'GridCells.Adaptive(120.dp)'],
      [{ columns: 3, columnWidth: 100 }, 'GridCells.FixedSize(100.dp)'],
      [{ minSize: 120, columnWidth: 100 }, 'GridCells.Adaptive(120.dp)'],
    ])('%o gives columns = %s', (values, columns) => {
      const params = paramsOf(compose('lazy-vertical-grid', values));
      expect(params.filter((a) => a.name === 'columns').map((a) => a.value)).toEqual([
        columns,
      ]);
    });

    it('spacedBy in both arrangements', () => {
      const params = emitted('lazy-vertical-grid', {
        verticalArrangementSpacedBy: 8,
        horizontalArrangementSpacedBy: 12,
      });
      expect(params.verticalArrangement!.value).toBe('Arrangement.spacedBy(8.dp)');
      expect(params.horizontalArrangement!.value).toBe('Arrangement.spacedBy(12.dp)');
    });
  });

  it('horizontal-pager: `snapPosition` is a code-only field', () => {
    expect(fieldOf('horizontal-pager', 'snapPosition').codeOnly).toBe(true);
    expect(fieldOf('horizontal-pager', 'snapPosition').default).toBeUndefined();
    expect(
      emitted('horizontal-pager', { snapPosition: 'Center' }).snapPosition!.value,
    ).toBe('SnapPosition.Center');
    expect(emitted('horizontal-pager', {}).snapPosition?.value ?? null).toBeNull();
  });

  describe('text', () => {
    const NEW = [
      'fontStyle',
      'fontWeight',
      'fontFamily',
      'textDecoration',
      'overflow',
      'autoSize',
    ];
    const styleOf = (values: Values, size = { width: 200, height: 48 }) =>
      textOf(alone('text', { text: 'Hi', ...values }, size), 'text').style;

    it('the new fields have no default, draw nothing new and emit nothing', () => {
      const plain = styleOf({});
      expect(plain).toMatchObject({ italic: false, fontWeight: 400, fontSize: 16 });
      expect(plain.decoration).toBeUndefined();
      expect(plain.ellipsis).toBeUndefined();
      const params = emitted('text', { text: 'Hi' });
      for (const key of NEW) {
        expect(fieldOf('text', key)).toBeDefined();
        expect(fieldOf('text', key).default).toBeUndefined();
        expect(fieldOf('text', key).codeOnly).toBeUndefined();
        expect(params[key]?.value ?? null).toBeNull();
      }
    });

    it.each([
      ['fontStyle', 'Italic', { italic: true }, 'FontStyle.Italic'],
      ['fontWeight', 'Bold', { fontWeight: 700 }, 'FontWeight.Bold'],
      ['fontWeight', 'Thin', { fontWeight: 100 }, 'FontWeight.Thin'],
      ['fontFamily', 'Serif', { fontFamily: 'serif' }, 'FontFamily.Serif'],
      [
        'fontFamily',
        'Monospace',
        { fontFamily: expect.stringContaining('monospace') as string },
        'FontFamily.Monospace',
      ],
      [
        'textDecoration',
        'Underline',
        { decoration: 'underline' },
        'TextDecoration.Underline',
      ],
      [
        'textDecoration',
        'LineThrough',
        { decoration: 'line-through' },
        'TextDecoration.LineThrough',
      ],
      ['overflow', 'Ellipsis', { ellipsis: true }, 'TextOverflow.Ellipsis'],
    ])('%s = %s is drawn and written', (key, value, style, code) => {
      expect(styleOf({ [key]: value })).toMatchObject(style);
      expect(emitted('text', { text: 'Hi', [key]: value })[key]!.value).toBe(code);
    });

    it('`fontFamily` names tokens only, never a literal family', () => {
      const raw = JSON.parse(text('components/text.json')) as {
        template: { children: { font: { family?: { cases: object } } }[] };
      };
      const cases = Object.values(raw.template.children[0]!.font.family!.cases);
      expect(cases).toHaveLength(4);
      for (const value of cases) expect(value).toHaveProperty('$token');
    });

    it('`overflow` with `maxLines` ends the last line in an ellipsis; `Clip` does not', () => {
      expect(styleOf({ maxLines: 1, overflow: 'Ellipsis' })).toMatchObject({
        maxLines: 1,
        ellipsis: true,
      });
      expect(styleOf({ maxLines: 1, overflow: 'Clip' }).ellipsis).toBeUndefined();
    });

    it('`autoSize` shrinks the text to fit, not below 12 sp', () => {
      const drawn = (values: Values) => {
        const entry = findEntry(library, 'text')!;
        const scene = drawIn(library, entry, values as never, 'light', {
          width: 100,
          height: 48,
        });
        expect((scene.warnings ?? []).join()).not.toContain('fitSizes');
        return textOf(scene.root, 'text').style.fontSize;
      };
      const values = {
        text: 'A headline that is long',
        style: 'headlineLarge',
        width: 'fixed',
        fixedWidth: 100,
        maxLines: 1,
      };
      expect(drawn(values)).toBe(32);
      expect(drawn({ ...values, autoSize: 'true' })).toBe(12);
      expect(drawn({ ...values, text: 'Hi', autoSize: 'true' })).toBe(32);
      expect(drawn({ ...values, style: 'labelSmall', autoSize: 'true' })).toBe(11);
      expect(emitted('text', { text: 'Hi', autoSize: 'true' }).autoSize!.value).toBe(
        'TextAutoSize.StepBased()',
      );
      expect(
        emitted('text', { text: 'Hi', autoSize: 'false' }).autoSize?.value ?? null,
      ).toBeNull();
    });
  });

  it.each([
    ['AssistChip', 'AssistChipDefaults.assistChipElevation'],
    ['ElevatedAssistChip', 'AssistChipDefaults.elevatedAssistChipElevation'],
    ['FilterChip', 'FilterChipDefaults.filterChipElevation'],
    ['ElevatedFilterChip', 'FilterChipDefaults.elevatedFilterChipElevation'],
    ['InputChip', 'InputChipDefaults.inputChipElevation'],
    ['SuggestionChip', 'SuggestionChipDefaults.suggestionChipElevation'],
    ['ElevatedSuggestionChip', 'SuggestionChipDefaults.elevatedSuggestionChipElevation'],
  ])('%s: the elevations are written inside the factory', (composable, factory) => {
    const values = { composable, label: 'Ana', elevation: 2, pressedElevation: 4 };
    const { elevation, pressedElevation } = emitted('chip', values);
    expect(pressedElevation).toBeUndefined();
    expect(elevation!.call).toBe(`androidx.compose.material3.${factory}`);
    expect(elevation!.args!.map((a) => [a.name, a.value])).toEqual([
      ['elevation', '2.dp'],
      ['pressedElevation', '4.dp'],
    ]);
  });
});
