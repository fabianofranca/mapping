// PI2 (decisions 5, 6 and 8 of #3286): `inherit` — the inner field of a `component` node takes what the outer
// drawing offers (the in-drawing scope: the frames' and nodes' `provide`), in the order `values`, `inherit`,
// the type's `default`, empty. A slot's or an ancestor marking's offer never reaches it.
import { describe, expect, it } from 'vitest';
import type {
  ComponentFile,
  FieldValues,
  ResolvedComponent,
  ResolvedComponentField,
} from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
  type InstantiateOptions,
} from '../../../src/model/components/instantiate';
import { walk, type SceneNode } from '../../../src/model/components/scene';

type Json = Record<string, unknown>;

const file = (id: string, template: Json, extra: Json = {}): ComponentFile =>
  ({
    format: 'mapping-component',
    formatVersion: 4,
    id,
    name: id,
    size: { width: 60, height: 24 },
    ...extra,
    template,
  }) as unknown as ComponentFile;

const field = (
  key: string,
  type: ResolvedComponentField['type'] = 'string',
  extra: Partial<ResolvedComponentField> = {},
): ResolvedComponentField => ({ key, type, required: false, ...extra });

/** The inner `dot`: it reads `tone` (a color), `kind` (a condition, a switch) and `n` (a text). */
const dotFields = [
  field('tone'),
  field('kind', 'enum', { default: 'off', options: ['on', 'off'] }),
  field('n', 'number'),
];

const dotInherit = { tone: 'ink', kind: 'state', n: 'count' };

const dot = (extra: Json = {}): ComponentFile =>
  file(
    'dot',
    {
      type: 'frame',
      layout: { type: 'none' },
      children: [
        { type: 'rect', name: 'tint', fill: { $field: 'tone', default: '#abcdef' } },
        { type: 'rect', name: 'gate', visible: { $eq: ['kind', 'on'] } },
        {
          type: 'rect',
          name: 'sw',
          fill: { $switch: 'kind', cases: { on: '#00ff00' }, default: '#999999' },
        },
        {
          type: 'rect',
          name: 'iff',
          fill: { $if: { $has: 'tone' }, then: '#010101', else: '#020202' },
        },
        { type: 'text', name: 'num', text: { $field: 'n', default: '-' } },
      ],
    },
    { inherit: dotInherit, ...extra },
  );

const entry = (
  component: ComponentFile,
  fields: readonly ResolvedComponentField[] = dotFields,
): ResolvedComponent => ({ component, fields });

const node = (extra: Json = {}): Json => ({
  type: 'component',
  id: 'dot',
  width: 60,
  height: 24,
  ...extra,
});

const frame = (children: Json[], extra: Json = {}): Json => ({
  type: 'frame',
  layout: { type: 'row' },
  clip: false,
  children,
  ...extra,
});

const host = (
  template: Json,
  inner: ResolvedComponent = entry(dot()),
  resolved: Record<string, ResolvedComponent> = {},
): ComponentFile => ({
  ...file('host', template, { size: { width: 300, height: 100 } }),
  resolvedComponents: { dot: inner, ...resolved },
});

const box = { x: 0, y: 0, width: 300, height: 100 };
const base: InstantiateOptions = { measure: approximateMeasurer, idPrefix: 'o' };
const run = (
  component: ComponentFile,
  values: FieldValues = {},
  options: Partial<InstantiateOptions> = {},
) => instantiate(component, values, box, { ...base, ...options });

const named = (root: SceneNode, name: string): SceneNode[] =>
  [...walk(root)].filter((n) => n.name === name);

const color = (root: SceneNode, name: string): (string | undefined)[] =>
  named(root, name).map((n) => {
    const fill = n.fills[0];
    return fill?.type === 'solid' ? fill.color : undefined;
  });

const texts = (root: SceneNode): string[] =>
  named(root, 'num').map((n) => (n.type === 'text' ? n.text : ''));

const offers = { ink: '#0000ff', state: 'on', count: 7 };

describe('inherit: where the value comes from', () => {
  it('a mapped field takes what the enclosing frame offers (text and number as they are)', () => {
    const outer = host(frame([node()], { provide: offers }));
    const root = run(outer).root;
    expect(color(root, 'tint')).toEqual(['#0000ff']);
    expect(color(root, 'sw')).toEqual(['#00ff00']);
    expect(texts(root)).toEqual(['7']);
  });

  it('the key in `values` wins, even when it evaluates empty', () => {
    const given = host(
      frame([node({ values: { tone: '#123456' } })], { provide: offers }),
    );
    expect(color(run(given).root, 'tint')).toEqual(['#123456']);
    const empty = host(
      frame([node({ values: { tone: { $field: 'missing' } } })], { provide: offers }),
    );
    // empty, not the inherited blue: the inner expression falls back to its own default
    expect(color(run(empty).root, 'tint')).toEqual(['#abcdef']);
    const nulled = host(frame([node({ values: { tone: null } })], { provide: offers }));
    expect(color(run(nulled).root, 'tint')).toEqual(['#abcdef']);
  });

  it("the node's own `provide` wins over the enclosing frame's", () => {
    const outer = host(
      frame([node({ provide: { ink: '#ff0000' } })], { provide: offers }),
    );
    const root = run(outer).root;
    expect(color(root, 'tint')).toEqual(['#ff0000']);
    // the names the node does not offer still come from the frame
    expect(color(root, 'sw')).toEqual(['#00ff00']);
  });

  it('the nearest frame wins, name by name', () => {
    const outer = host(
      frame([frame([node()], { provide: { ink: '#00ff00' } })], { provide: offers }),
    );
    const root = run(outer).root;
    expect(color(root, 'tint')).toEqual(['#00ff00']);
    expect(texts(root)).toEqual(['7']);
  });

  it('a field that is not in `inherit` never takes the offer', () => {
    const closed = entry(dot({ inherit: { kind: 'state' } }));
    const root = run(host(frame([node()], { provide: offers }), closed)).root;
    expect(color(root, 'tint')).toEqual(['#abcdef']);
    expect(color(root, 'sw')).toEqual(['#00ff00']);
  });

  it('without the name in scope, the type default; without a default, empty', () => {
    const outer = host(frame([node()], { provide: { ink: '#0000ff' } }));
    const root = run(outer).root;
    expect(color(root, 'sw')).toEqual(['#999999']); // `kind` default `off`
    expect(texts(root)).toEqual(['-']); // `n` has no default
  });

  it('a value that is neither text nor a finite number is not offered', () => {
    const outer = host(
      frame([node()], { provide: { ink: '  ', state: { $field: 'missing' }, count: 7 } }),
    );
    const root = run(outer).root;
    expect(color(root, 'tint')).toEqual(['#abcdef']);
    expect(color(root, 'sw')).toEqual(['#999999']);
    expect(texts(root)).toEqual(['7']);
  });

  it('an `enum` value outside the options is not taken: the type default, and the drawing warns', () => {
    const outer = host(frame([node()], { provide: { state: 'weird' } }));
    const drawn = run(outer);
    expect(color(drawn.root, 'sw')).toEqual(['#999999']);
    expect(named(drawn.root, 'gate')).toHaveLength(0);
    expect(drawn.warnings).toEqual([
      'inherited value does not fit the field "kind" (enum) of "dot": weird',
    ]);
  });
});

describe('inherit: the inherited value fits the field (decisions 7 and 8 of #2405)', () => {
  /** The inherited-value warnings only (a field the node does not give also warns "field not provided"). */
  const misfits = (drawn: { warnings: readonly string[] }): string[] =>
    drawn.warnings.filter((w) => w.startsWith('inherited value'));
  const numberOf = (offered: string | number) =>
    run(host(frame([node()], { provide: { count: offered } })));

  it('a `number` field takes a number and a numeric text (as a number)', () => {
    expect(texts(numberOf(12).root)).toEqual(['12']);
    expect(texts(numberOf('12').root)).toEqual(['12']);
    expect(texts(numberOf(' 12.5 ').root)).toEqual(['12.5']);
    expect(misfits(numberOf(12))).toEqual([]);
    expect(misfits(numberOf('12'))).toEqual([]);
  });

  it('a `number` field refuses a text that is not a number: no default, empty, one warning', () => {
    const drawn = numberOf('enabled');
    expect(texts(drawn.root)).toEqual(['-']);
    expect(misfits(drawn)).toEqual([
      'inherited value does not fit the field "n" (number) of "dot": enabled',
    ]);
  });

  it('a `number` field falls to its default when the value does not fit', () => {
    const withDefault = entry(dot(), [
      field('tone'),
      field('kind', 'enum', { default: 'off', options: ['on', 'off'] }),
      field('n', 'number', { default: 3 }),
    ]);
    const drawn = run(host(frame([node()], { provide: { count: 'many' } }), withDefault));
    expect(texts(drawn.root)).toEqual(['3']);
    expect(misfits(drawn)).toHaveLength(1);
  });

  it('an `enum` field takes an option, and a number whose text is an option', () => {
    const levels = entry(dot({ inherit: { kind: 'state' } }), [
      field('kind', 'enum', { default: '1', options: ['1', '2'] }),
    ]);
    const kindOf = (state: string | number) =>
      run(host(frame([node()], { provide: { state } }), levels));
    expect(misfits(kindOf('2'))).toEqual([]);
    expect(misfits(kindOf(2))).toEqual([]);
    const outside = kindOf(5);
    expect(misfits(outside)).toEqual([
      'inherited value does not fit the field "kind" (enum) of "dot": 5',
    ]);
  });

  it('a `string` and a `date` field take a text, and a number becomes its text', () => {
    const labelled = entry(dot({ inherit: { tone: 'ink', n: 'count' } }), [
      field('tone', 'date'),
      field('n', 'string'),
    ]);
    const drawn = run(
      host(frame([node()], { provide: { ink: '2026-12-03', count: 7 } }), labelled),
    );
    expect(texts(drawn.root)).toEqual(['7']);
    expect(misfits(drawn)).toEqual([]);
  });

  it('the engine does not repeat the warning: two nodes with the same field, type and value warn once', () => {
    const drawn = run(
      host(frame([node(), node()], { provide: { count: 'many', state: 'weird' } })),
    );
    expect(misfits(drawn)).toEqual([
      'inherited value does not fit the field "kind" (enum) of "dot": weird',
      'inherited value does not fit the field "n" (number) of "dot": many',
    ]);
  });
});

describe('inherit: a text offer never changes a `$provided` color (decision 9 of #2405)', () => {
  /** The inner `glyph`: `ink` reads the color `content-color`; `label` shows the field mapped to the same name. */
  const glyph = (): ComponentFile =>
    file(
      'glyph',
      {
        type: 'frame',
        layout: { type: 'none' },
        children: [
          {
            type: 'rect',
            name: 'ink',
            fill: { $provided: 'content-color', default: '#111111' },
          },
          { type: 'text', name: 'num', text: { $field: 'shown', default: '-' } },
        ],
      },
      { inherit: { shown: 'content-color' } },
    );
  const shownFields = [field('shown')];
  const withGlyph = (offer: Json, provided?: Record<string, string>) =>
    run(
      host(
        frame([{ type: 'component', id: 'glyph', width: 24, height: 24 }], {
          provide: offer,
        }),
        entry(dot()),
        { glyph: entry(glyph(), shownFields) },
      ),
      {},
      provided === undefined ? {} : { provided },
    ).root;

  it('a frame offering a text leaves `$provided` with its default, and `inherit` still gets the text', () => {
    const root = withGlyph({ 'content-color': 'enabled' });
    expect(color(root, 'ink')).toEqual(['#111111']);
    expect(texts(root)).toEqual(['enabled']);
  });

  it("a text offer leaves the outer instance's color (an outer slot) in place", () => {
    const root = withGlyph(
      { 'content-color': 'enabled' },
      { 'content-color': '#DC2626' },
    );
    expect(color(root, 'ink')).toEqual(['#DC2626']);
    expect(texts(root)).toEqual(['enabled']);
  });

  it('a number offered by a frame reaches no `$provided`', () => {
    const root = withGlyph({ 'content-color': 12 });
    expect(color(root, 'ink')).toEqual(['#111111']);
    expect(texts(root)).toEqual(['12']);
  });

  it('a color offered by a frame still reaches both scopes', () => {
    const root = withGlyph({ 'content-color': '#0000ff' });
    expect(color(root, 'ink')).toEqual(['#0000ff']);
    expect(texts(root)).toEqual(['#0000ff']);
  });

  it("a node's own `provide` is filtered the same way", () => {
    const own = (offer: unknown) =>
      run(
        host(
          frame([
            {
              type: 'component',
              id: 'glyph',
              width: 24,
              height: 24,
              provide: { 'content-color': offer },
            },
          ]),
          entry(dot()),
          { glyph: entry(glyph(), shownFields) },
        ),
      ).root;
    expect(color(own('enabled'), 'ink')).toEqual(['#111111']);
    expect(color(own('rgb(1, 2, 3)'), 'ink')).not.toEqual(['#111111']);
  });
});

describe('inherit: the inherited field reads like any field', () => {
  it('`visible`, `$switch`, `$eq` and `$has` read it', () => {
    const on = run(host(frame([node()], { provide: offers }))).root;
    expect(named(on, 'gate')).toHaveLength(1);
    expect(color(on, 'sw')).toEqual(['#00ff00']);
    expect(color(on, 'iff')).toEqual(['#010101']);
    const off = run(host(frame([node()], { provide: { state: 'off' } }))).root;
    expect(named(off, 'gate')).toHaveLength(0);
    expect(color(off, 'iff')).toEqual(['#020202']);
  });

  it("the outer frame's offer is resolved in the outer scope (fields, then the row's columns)", () => {
    const outer = host(frame([node()], { provide: { state: { $field: 'mode' } } }));
    expect(color(run(outer, { mode: 'on' }).root, 'sw')).toEqual(['#00ff00']);
    expect(color(run(outer, { mode: 'off' }).root, 'sw')).toEqual(['#999999']);
  });

  it('a size and the inner `sizing` read it, and the outer box measures what is drawn', () => {
    const sized = dot({
      sizing: {
        width: { $switch: 'kind', cases: { skeleton: 24 }, default: 40 },
        height: 24,
      },
    });
    const widthOf = (state: string): number => {
      const outer = host(
        frame([{ type: 'component', id: 'dot' }], { provide: { state } }),
        entry(sized, [
          field('tone'),
          field('kind', 'enum', { default: 'off', options: ['on', 'off', 'skeleton'] }),
          field('n', 'number'),
        ]),
      );
      const drawn = run(outer).root;
      return (drawn.children[0] as { width: number }).width;
    };
    expect(widthOf('skeleton')).toBe(24);
    expect(widthOf('on')).toBe(40);
  });
});

describe('inherit: nesting and scope', () => {
  const mid = (): ComponentFile =>
    file(
      'mid',
      {
        type: 'frame',
        layout: { type: 'row' },
        children: [
          { type: 'component', id: 'dot', width: 60, height: 24 },
          {
            type: 'component',
            id: 'dot',
            width: 60,
            height: 24,
            provide: { ink: '#ff00ff' },
          },
        ],
      },
      { inherit: { kind: 'state' }, resolvedComponents: { dot: entry(dot()) } },
    );
  const midFields = [field('kind', 'enum', { default: 'off', options: ['on', 'off'] })];

  it('a nested `component` node inherits through an inner component that offers nothing', () => {
    const outer = host(
      frame([{ type: 'component', id: 'mid', width: 120, height: 24 }], {
        provide: offers,
      }),
      entry(dot()),
      {
        mid: entry(mid(), midFields),
      },
    );
    const root = run(outer).root;
    expect(color(root, 'tint')).toEqual(['#0000ff', '#ff00ff']);
    expect(color(root, 'sw')).toEqual(['#00ff00', '#00ff00']);
  });

  it('what a slot or an ancestor marking offers never reaches `inherit`', () => {
    const outer = host(frame([node()]));
    const root = run(outer, {}, { provided: offers }).root;
    expect(color(root, 'tint')).toEqual(['#abcdef']);
    expect(color(root, 'sw')).toEqual(['#999999']);
    expect(texts(root)).toEqual(['-']);
  });

  it('the inner component drawn on its own (a marking, the Catalog) ignores `inherit`', () => {
    const own = instantiate(dot(), { tone: '#123456' }, box, {
      ...base,
      provided: offers,
    }).root;
    expect(color(own, 'tint')).toEqual(['#123456']);
    expect(color(own, 'sw')).toEqual(['#999999']); // `kind` is not in values: empty, no `default` at the root
  });

  it('a library with no `inherit` draws exactly as before', () => {
    const plain = entry(dot({ inherit: undefined }));
    const withOffer = run(host(frame([node()], { provide: offers }), plain)).root;
    expect(color(withOffer, 'tint')).toEqual(['#abcdef']);
    expect(texts(withOffer)).toEqual(['-']);
  });
});
