// A `repeat` inside a `repeat` (stage #4119, NT6): validation, the row scopes (innermost first), `$index`, `$rows`, the
// total cap of drawn instances and the sizes (`hug`/`fill`) of the outer and the inner repeat.
import { describe, expect, it } from 'vitest';
import type {
  ComponentFile,
  FieldValues,
} from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
  measureComponent,
  type Box,
} from '../../../src/model/components/instantiate';
import { parseComponent } from '../../../src/model/components/parseComponent';
import { REPEAT_TOTAL_LIMIT, expandRepeats } from '../../../src/model/components/repeat';
import type { FrameNode, SceneNode } from '../../../src/model/components/scene';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const text = (field: string, extra: Raw = {}): Raw => ({
  type: 'text',
  text: { $field: field },
  font: { size: 10, lineHeight: 12 },
  ...extra,
});

const frame = (children: Raw[], extra: Raw = {}): Raw => ({
  type: 'frame',
  layout: { type: 'row', gap: 4 },
  children,
  ...extra,
});

/** The issue's `variations` payload: sections, each with its options. `state` is a field of the type and a column of both tables. */
function raw(inner: Raw = {}, outer: Raw = {}, version = 4): Raw {
  return {
    format: 'mapping-component',
    formatVersion: version,
    id: 'variations',
    name: 'Variations',
    size: { width: 200, height: 100 },
    template: {
      type: 'frame',
      layout: { type: 'column', gap: 6, padding: 8 },
      children: [
        text('state', { name: 'top' }),
        {
          type: 'repeat',
          field: 'variations',
          gap: 2,
          template: frame([
            text('section'),
            {
              type: 'repeat',
              field: 'options',
              direction: 'row',
              gap: 2,
              template: frame([text('value'), text('state')]),
              ...inner,
            },
          ]),
          ...outer,
        },
      ],
    },
  };
}

const VARIATIONS = [
  {
    section: 'Color:',
    state: 'section-state',
    options: [
      { value: 'Black', state: 'selected' },
      { value: 'White', state: 'available' },
    ],
  },
  {
    section: 'Size:',
    state: 'size-state',
    options: [
      { value: 'S', state: 'available' },
      { value: 'M', state: 'selected' },
      { value: 'L', state: 'available' },
    ],
  },
];

function component(input: Raw): ComponentFile {
  const parsed = parseComponent(input);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.component;
}

function errorsOf(input: unknown): string[] {
  const parsed = parseComponent(input);
  if (parsed.ok) throw new Error('was expected to fail');
  return parsed.errors;
}

const BOX: Box = { x: 0, y: 0, width: 200, height: 100 };

function draw(c: ComponentFile, values: FieldValues, box: Box = BOX) {
  return instantiate(c, values, box, { measure: approximateMeasurer });
}

function texts(root: FrameNode): { text: string; x: number; y: number }[] {
  const out: { text: string; x: number; y: number }[] = [];
  const visit = (node: SceneNode, ox: number, oy: number): void => {
    const x = ox + node.transform[4];
    const y = oy + node.transform[5];
    if (node.type === 'text') out.push({ text: node.text, x, y });
    if (node.type === 'frame') for (const child of node.children) visit(child, x, y);
  };
  visit(root, 0, 0);
  return out;
}

describe('a repeat inside a repeat: validation', () => {
  it('is accepted in formatVersion 4 (the issue payload)', () => {
    expect(parseComponent(raw()).ok).toBe(true);
  });

  it('a nested repeat by count is accepted too', () => {
    const parsed = parseComponent(
      raw({ field: undefined, count: { $rows: 'options' } } as Raw),
    );
    expect(parsed.ok).toBe(true);
  });

  it('slot and polyline stay refused inside a nested repeat', () => {
    const errors = errorsOf(
      raw({
        template: frame([{ type: 'slot' }, { type: 'polyline', field: 'p', y: 'v' }]),
      }),
    );
    const base = 'template.children[1].template.children[1].template';
    expect(errors).toContain(
      `${base}.children[0].type: slot is not allowed inside a repeat`,
    );
    expect(errors).toContain(
      `${base}.children[1].type: polyline is not allowed inside a repeat`,
    );
  });

  it('a runs table stays refused inside a nested repeat', () => {
    const errors = errorsOf(
      raw({
        template: frame([
          {
            type: 'text',
            runs: [{ field: 'options', template: { text: { $field: 'value' } } }],
          },
        ]),
      }),
    );
    expect(errors.some((e) => e.endsWith('a runs table cannot be inside a repeat'))).toBe(
      true,
    );
  });

  it('nests at most 4 levels: the fifth repeat is refused at its path', () => {
    const level = (depth: number): Raw => ({
      type: 'repeat',
      field: `f${depth}`,
      template: frame(depth < 5 ? [level(depth + 1)] : [text('leaf')]),
    });
    const input = raw();
    input.template = frame([level(1)], { layout: { type: 'column' } });
    const errors = errorsOf(input);
    expect(errors.filter((e) => e.includes('repeat nests at most 4 levels'))).toEqual([
      'template.children[0].template.children[0].template.children[0].template.children[0].template.children[0]: repeat nests at most 4 levels',
    ]);
  });

  it('four levels are accepted', () => {
    const level = (depth: number): Raw => ({
      type: 'repeat',
      field: `f${depth}`,
      template: frame(depth < 4 ? [level(depth + 1)] : [text('leaf')]),
    });
    const input = raw();
    input.template = frame([level(1)], { layout: { type: 'column' } });
    expect(parseComponent(input).ok).toBe(true);
  });

  it('a version 2 component with a nested repeat keeps the old refusal', () => {
    const errors = errorsOf(raw({}, {}, 2));
    expect(errors).toContain(
      'template.children[1].template.children[1].type: repeat is not allowed inside a repeat',
    );
  });
});

describe('a repeat inside a repeat: the engine', () => {
  const c = (): ComponentFile => component(raw());

  it('expands each section with its own options', () => {
    const drawn = draw(
      c(),
      { state: 'top-state', variations: VARIATIONS },
      { x: 0, y: 0, width: 400, height: 400 },
    );
    expect(texts(drawn.root).map((t) => t.text)).toEqual([
      'top-state',
      'Color:',
      'Black',
      'selected',
      'White',
      'available',
      'Size:',
      'S',
      'available',
      'M',
      'selected',
      'L',
      'available',
    ]);
    expect(drawn.warnings).toEqual([]);
  });

  it('the inner column shadows the outer column, which shadows the type field', () => {
    const input = raw(
      {
        template: frame([text('value'), text('state'), text('section')]),
      },
      {},
    );
    const drawn = draw(component(input), { state: 'top', variations: VARIATIONS });
    const shown = texts(drawn.root).map((t) => t.text);
    // Section 1, option 1: `state` is the option's, `section` is the outer row's.
    expect(shown.slice(2, 5)).toEqual(['Black', 'selected', 'Color:']);
    // The outer row's `state` is read where the inner row has no such column.
    const noInnerState = raw({ template: frame([text('value'), text('state')]) }, {});
    const rows = [{ section: 'A', state: 'outer', options: [{ value: 'x' }] }];
    const second = draw(component(noInnerState), { state: 'top', variations: rows });
    expect(texts(second.root).map((t) => t.text)).toEqual(['top', 'A', 'x', 'outer']);
  });

  it('a name no row has reads the type field', () => {
    const input = raw({ template: frame([text('value'), text('state')]) });
    const rows = [{ section: 'A', options: [{ value: 'x' }] }];
    const drawn = draw(component(input), { state: 'top', variations: rows });
    expect(texts(drawn.root).map((t) => t.text)).toEqual(['top', 'A', 'x', 'top']);
  });

  it('$index is the innermost repeat’s', () => {
    const input = raw({
      template: frame([text('$index', { name: 'n' }), text('value')]),
    });
    const outer = raw(
      {
        template: frame([text('$index'), text('value')]),
      },
      {
        template: frame([
          text('$index'),
          {
            type: 'repeat',
            field: 'options',
            template: frame([text('$index'), text('value')]),
          },
        ]),
      },
    );
    const drawn = draw(component(outer), { state: 'top', variations: VARIATIONS });
    expect(texts(drawn.root).map((t) => t.text)).toEqual([
      'top',
      '0',
      '0',
      'Black',
      '1',
      'White',
      '1',
      '0',
      'S',
      '1',
      'M',
      '2',
      'L',
    ]);
    // The same engine is the one that draws a single level.
    expect(parseComponent(input).ok).toBe(true);
  });

  it('$rows of a row’s column counts that row’s sub-table', () => {
    const input = raw(
      {},
      {
        template: frame([
          {
            ...text('section'),
            text: { $concat: [{ $field: 'section' }, ' ', { $rows: 'options' }] },
          },
          {
            type: 'repeat',
            field: 'options',
            template: frame([text('value')]),
          },
        ]),
      },
    );
    const drawn = draw(component(input), { state: 'top', variations: VARIATIONS });
    const shown = texts(drawn.root).map((t) => t.text);
    expect(shown).toContain('Color: 2');
    expect(shown).toContain('Size: 3');
  });

  it('an inner field that is not a column of the row reads a top-level table', () => {
    const input = raw({ field: 'extras' });
    const drawn = draw(component(input), {
      state: 'top',
      variations: [{ section: 'A', options: [{ value: 'x' }] }],
      extras: [{ value: 'e1' }, { value: 'e2' }],
    });
    expect(texts(drawn.root).map((t) => t.text)).toEqual([
      'top',
      'A',
      'e1',
      'top',
      'e2',
      'top',
    ]);
  });

  it('a section with no rows draws nothing for its options', () => {
    const drawn = draw(component(raw()), {
      state: 'top',
      variations: [{ section: 'A', options: [] }],
    });
    expect(texts(drawn.root).map((t) => t.text)).toEqual(['top', 'A']);
    expect(drawn.warnings).toEqual([]);
  });
});

describe('the total cap of drawn instances', () => {
  const byCount = (outer: number, inner: number): ComponentFile =>
    component({
      format: 'mapping-component',
      formatVersion: 4,
      id: 'grid',
      name: 'Grid',
      size: { width: 200, height: 100 },
      template: frame(
        [
          {
            type: 'repeat',
            name: 'outer',
            count: outer,
            template: frame([
              {
                type: 'repeat',
                name: 'inner',
                count: inner,
                template: frame([text('$index')]),
              },
            ]),
          },
        ],
        { layout: { type: 'column' } },
      ),
    });

  it('is 2000', () => {
    expect(REPEAT_TOTAL_LIMIT).toBe(2000);
  });

  it('under the cap there is no warning', () => {
    const out = expandRepeats(byCount(10, 10), {});
    expect(out.warnings).toEqual([]);
    expect(out.messages).toEqual([]);
  });

  it('past it the rest is not drawn and the drawing warns once, naming the first repeat cut', () => {
    const out = expandRepeats(byCount(100, 30), {});
    expect(out.messages.map((m) => m.code)).toEqual(['engine.repeatTotalLimited']);
    expect(out.warnings).toEqual(['repeats limited to 2000 rows in all: inner']);
  });

  it('counts the instances of every level together', () => {
    const out = expandRepeats(byCount(100, 30), {});
    const count = (node: unknown): number => {
      const record = node as { type: string; children?: unknown[] };
      if (record.type !== 'frame') return 0;
      return (
        (record.children ?? []).reduce<number>((sum, child) => sum + count(child), 0) + 1
      );
    };
    // Frames: the root, the two generated wrappers' rows. Each template instance is a frame with a `text` child.
    const leaves = (node: unknown): number => {
      const record = node as { type: string; children?: { type: string }[] };
      if (record.type !== 'frame') return 0;
      const own = (record.children ?? []).some((child) => child.type === 'text') ? 1 : 0;
      return (
        own +
        (record.children ?? []).reduce<number>((sum, child) => sum + leaves(child), 0)
      );
    };
    expect(count(out.component.template)).toBeGreaterThan(0);
    // 2000 instances in all: some outer rows (1 each) and the inner rows (1 each) that fit in what is left.
    const inner = leaves(out.component.template);
    expect(inner).toBeLessThanOrEqual(2000);
    expect(inner).toBeGreaterThan(1900);
  });

  it('the 1000 per repeat limit stays', () => {
    const out = expandRepeats(byCount(1500, 0), {});
    expect(out.messages.map((m) => m.code)).toEqual(['engine.repeatLimited']);
  });
});

describe('hug and fill in the inner and the outer repeat', () => {
  it('the outer column hugs its inner rows: more options make it taller', () => {
    const c = component(raw());
    const one = measureComponent(
      c,
      { state: 'x', variations: [{ section: 'A', options: [{ value: 'a' }] }] },
      { width: 200, height: null },
      { measure: approximateMeasurer },
    );
    const two = measureComponent(
      c,
      {
        state: 'x',
        variations: [
          { section: 'A', options: [{ value: 'a' }] },
          { section: 'B', options: [{ value: 'b' }] },
        ],
      },
      { width: 200, height: null },
      { measure: approximateMeasurer },
    );
    expect(two.height).toBeGreaterThan(one.height);
  });

  it('a fill inner repeat shares the width among its rows', () => {
    const input = raw({
      distribute: 'fill',
      template: frame([text('value')]),
    });
    const drawn = draw(component(input), {
      state: 'x',
      variations: [{ section: 'A', options: [{ value: 'a' }, { value: 'b' }] }],
    });
    const xs = texts(drawn.root)
      .filter((t) => t.text === 'a' || t.text === 'b')
      .map((t) => t.x);
    expect((xs[1] ?? 0) - (xs[0] ?? 0)).toBeGreaterThan(50);
  });
});
