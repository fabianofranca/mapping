// PM1 (decisions 5 to 7, 9 and 10 of #3438): `drawingMode` on the `component` node — the engine. The inner
// drawing (its `$token`s, root `sizing` and remembered measures) reads the selection of the space with the pin
// on top; the node's own keys read the selection where the node sits; a provided value crosses the pin.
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
import {
  createTokenTables,
  declaredNamedLookup,
  type SpecTokens,
  type TokenSelection,
  type TokenTables,
} from '../../../src/model/components/tokens';

type Json = Record<string, unknown>;

// The tokens of decision 18: two axes, `theme` (light, dark) and `contrast` (standard, high).
const TOKENS: SpecTokens = {
  axes: { theme: ['light', 'dark'], contrast: ['standard', 'high'] },
  values: {
    surface: { $axis: 'theme', light: '#FFFFFF', dark: '#1F2937' },
    'on-surface': { $axis: 'theme', light: '#111827', dark: '#F9FAFB' },
    accent: {
      $axis: 'theme',
      light: { $axis: 'contrast', standard: '#2563EB', high: '#1E3A8A' },
      dark: { $axis: 'contrast', standard: '#93C5FD', high: '#DBEAFE' },
    },
    pad: { $axis: 'theme', light: 4, dark: 12 },
  },
};

const tables = createTokenTables(TOKENS, {});

const file = (
  id: string,
  template: Json,
  extra: Json = {},
  size = { width: 60, height: 24 },
  tokenTables: TokenTables | undefined = tables,
): ComponentFile =>
  ({
    format: 'mapping-component',
    formatVersion: 4,
    id,
    name: id,
    size,
    ...extra,
    template,
    ...(tokenTables === undefined
      ? {}
      : { tokenTables, resolvedTokens: tokenTables.get(undefined) }),
  }) as unknown as ComponentFile;

const field = (
  key: string,
  type: ResolvedComponentField['type'] = 'string',
  extra: Partial<ResolvedComponentField> = {},
): ResolvedComponentField => ({ key, type, required: false, ...extra });

const entry = (
  component: ComponentFile,
  fields: readonly ResolvedComponentField[] = [],
): ResolvedComponent => ({ component, fields });

/** The inner `indicator`: a surface, and three dots that read `accent`, `on-surface` and the provided `dot-color`. */
const indicator = (extra: Json = {}): ComponentFile =>
  file(
    'indicator',
    {
      type: 'frame',
      name: 'bar',
      layout: { type: 'row', gap: 8, padding: 4 },
      fill: { $token: 'surface' },
      children: [
        {
          type: 'ellipse',
          name: 'dot-a',
          width: 8,
          height: 8,
          fill: { $token: 'accent' },
        },
        {
          type: 'ellipse',
          name: 'dot-b',
          width: 8,
          height: 8,
          fill: { $token: 'on-surface' },
        },
        {
          type: 'ellipse',
          name: 'dot-c',
          width: 8,
          height: 8,
          fill: { $provided: 'dot-color', default: { $token: 'on-surface' } },
        },
      ],
    },
    extra,
    { width: 56, height: 16 },
  );

const pinNode = (drawingMode: unknown, extra: Json = {}): Json => ({
  type: 'component',
  id: 'indicator',
  name: 'inner',
  width: 56,
  height: 16,
  drawingMode,
  ...extra,
});

const carousel = (
  children: Json[],
  inner: ResolvedComponent = entry(indicator()),
  extra: Json = {},
): ComponentFile => ({
  ...file(
    'carousel',
    {
      type: 'frame',
      name: 'screen',
      layout: { type: 'none' },
      fill: { $token: 'surface' },
      children,
    },
    extra,
    { width: 240, height: 120 },
  ),
  resolvedComponents: { indicator: inner },
});

const box = { x: 0, y: 0, width: 240, height: 120 };
const base: InstantiateOptions = { measure: approximateMeasurer, idPrefix: 'o' };

/** Draws `component` in the space whose selection is `selection` (the table the callers hand to the engine). */
const draw = (
  component: ComponentFile,
  values: FieldValues = {},
  selection: TokenSelection | undefined = undefined,
  options: Partial<InstantiateOptions> = {},
) =>
  instantiate(component, values, box, {
    ...base,
    tokens: tables.get(selection),
    ...options,
  });

const named = (root: SceneNode, name: string): SceneNode[] =>
  [...walk(root)].filter((n) => n.name === name);

const color = (root: SceneNode, name: string): (string | undefined)[] =>
  named(root, name).map((n) => {
    const fill = n.fills[0];
    return fill?.type === 'solid' ? fill.color : undefined;
  });

const rootColor = (root: SceneNode): string | undefined => {
  const fill = root.fills[0];
  return fill?.type === 'solid' ? fill.color : undefined;
};

const dots = (root: SceneNode): (string | undefined)[] =>
  ['dot-a', 'dot-b', 'dot-c'].map((name) => color(root, name)[0]);

const LIGHT = '#FFFFFF';
const DARK = '#1F2937';

const fieldPin = { theme: { $field: 'indicatorMode' } };
const providedAccent = { 'dot-color': { $token: 'accent' } };

describe('drawingMode on a component node: the inner drawing reads the pin', () => {
  const screen = carousel([
    pinNode(fieldPin, { provide: providedAccent, anchors: { bottom: 8 } }),
  ]);

  it('a field that chooses light leaves the inner drawing as the space draws it', () => {
    const { root } = draw(screen, { indicatorMode: 'light' });
    expect(rootColor(root)).toEqual(LIGHT);
    expect(color(root, 'inner')).toEqual([LIGHT]);
    expect(dots(root)).toEqual(['#2563EB', '#111827', '#2563EB']);
  });

  it('a field that chooses dark draws the inner tokens in dark inside a light space', () => {
    const { root } = draw(screen, { indicatorMode: 'dark' });
    expect(rootColor(root)).toEqual(LIGHT); // the outer drawing stays in its space
    expect(color(root, 'inner')).toEqual([DARK]);
    // `dot-c` reads what was offered where it was offered: the LIGHT accent, not the pinned one
    expect(dots(root)).toEqual(['#93C5FD', '#F9FAFB', '#2563EB']);
  });

  it('the axes the pin does not name follow the space', () => {
    const { root } = draw(screen, { indicatorMode: 'dark' }, { contrast: 'high' });
    expect(dots(root)).toEqual(['#DBEAFE', '#F9FAFB', '#1E3A8A']);
  });

  it('a literal pin wins over the space on that axis, in both directions', () => {
    const dark = carousel([pinNode({ theme: 'dark' }, { provide: providedAccent })]);
    expect(dots(draw(dark, {}, { theme: 'light' }).root)).toEqual([
      '#93C5FD',
      '#F9FAFB',
      '#2563EB',
    ]);
    const lightInDark = carousel([pinNode({ theme: 'light' })]);
    const { root } = draw(lightInDark, {}, { theme: 'dark' });
    expect(rootColor(root)).toEqual(DARK);
    expect(color(root, 'inner')).toEqual([LIGHT]);
  });

  it('a node without drawingMode draws exactly as before', () => {
    const plain = carousel([pinNode(undefined, { drawingMode: undefined })]);
    const { root } = draw(plain, {}, { theme: 'dark' });
    expect(color(root, 'inner')).toEqual([DARK]);
    expect(dots(root)).toEqual(['#93C5FD', '#F9FAFB', '#F9FAFB']);
  });
});

describe('drawingMode: results that pin nothing, and an undeclared entry', () => {
  it('an empty field, an unmatched switch and a false if pin nothing on that axis', () => {
    const forms: unknown[] = [
      { $field: 'missing' },
      { $field: 'missing', default: '' },
      { $switch: 'indicatorMode', cases: { other: 'light' } },
      { $if: { $has: 'missing' }, then: 'light' },
      { $if: { $has: 'missing' }, then: 'light', else: null },
    ];
    for (const theme of forms) {
      const { root } = draw(
        carousel([pinNode({ theme })]),
        { indicatorMode: 'dark' },
        { theme: 'dark' },
      );
      expect(color(root, 'inner')).toEqual([DARK]);
    }
  });

  it('an entry the axis does not declare uses the axis default, without a warning', () => {
    const drawn = draw(carousel([pinNode({ theme: 'sepia' })]), {}, { theme: 'dark' });
    expect(color(drawn.root, 'inner')).toEqual([LIGHT]);
    expect(drawn.messages).toEqual([]);
  });

  it('an axis the library does not declare is ignored', () => {
    const drawn = draw(carousel([pinNode({ shade: 'dark' })]), {}, { theme: 'dark' });
    expect(color(drawn.root, 'inner')).toEqual([DARK]);
  });

  it('a component whose library has no tokens draws as before', () => {
    const inner = file(
      'indicator',
      indicator().template as unknown as Json,
      {},
      undefined,
      undefined,
    );
    const outer = { ...carousel([pinNode({ theme: 'dark' })]), tokenTables: undefined };
    const drawn = instantiate(
      { ...outer, resolvedComponents: { indicator: entry(inner) } } as ComponentFile,
      {},
      box,
      base,
    );
    expect(drawn.messages).toEqual([]);
  });
});

describe('drawingMode: where the pin is evaluated and what it covers', () => {
  it('the instance swap and the pin work together on the same node', () => {
    const other = file(
      'other',
      {
        type: 'frame',
        name: 'bar',
        layout: { type: 'none' },
        fill: { $token: 'on-surface' },
        children: [],
      },
      {},
      { width: 56, height: 16 },
    );
    const outer: ComponentFile = {
      ...carousel([
        pinNode(
          { theme: 'dark' },
          { id: { $switch: 'kind', cases: { a: 'indicator', b: 'other' } } },
        ),
      ]),
      resolvedComponents: { indicator: entry(indicator()), other: entry(other) },
    };
    expect(color(draw(outer, { kind: 'a' }).root, 'inner')).toEqual([DARK]);
    expect(color(draw(outer, { kind: 'b' }).root, 'inner')).toEqual(['#F9FAFB']);
  });

  it('the pin is evaluated in the row scope of a repeat', () => {
    const rows = carousel([
      {
        type: 'repeat',
        field: 'rows',
        layout: { type: 'row' },
        template: pinNode({ theme: { $field: 'mode' } }),
      },
    ]);
    const drawn = draw(rows, {
      rows: [{ mode: 'dark' }, { mode: 'light' }, { mode: 'dark' }],
    });
    expect(color(drawn.root, 'inner')).toEqual([DARK, LIGHT, DARK]);
  });

  it('the node values read the selection where the node sits, not the pin', () => {
    const tinted = file(
      'indicator',
      {
        type: 'frame',
        name: 'bar',
        layout: { type: 'none' },
        children: [{ type: 'rect', name: 'tint', fill: { $field: 'tone' } }],
      },
      {},
      { width: 56, height: 16 },
    );
    const outer: ComponentFile = {
      ...carousel([
        pinNode({ theme: 'dark' }, { values: { tone: { $token: 'accent' } } }),
      ]),
      resolvedComponents: {
        indicator: entry(tinted, [field('tone')]),
      },
    };
    expect(color(draw(outer, {}, { theme: 'light' }).root, 'tint')).toEqual(['#2563EB']);
    expect(color(draw(outer, {}, { theme: 'dark' }).root, 'tint')).toEqual(['#93C5FD']);
  });

  it("the node's own provide is resolved where the node sits, and crosses the pin unchanged", () => {
    const outer = carousel([
      pinNode({ theme: 'dark' }, { provide: { 'dot-color': { $token: 'on-surface' } } }),
    ]);
    expect(dots(draw(outer, {}, { theme: 'light' }).root)[2]).toBe('#111827');
  });

  it('the inner root sizing and the remembered measure read the pin', () => {
    // `pad` is 4 in light and 12 in dark; the inner frame hugs its padding.
    const padded = file(
      'padded',
      {
        type: 'frame',
        name: 'box',
        layout: { type: 'row', padding: { $token: 'pad' } },
        width: 'hug',
        height: 'hug',
        children: [{ type: 'rect', name: 'core', width: 10, height: 10 }],
      },
      {},
      { width: 30, height: 30 },
    );
    const outer = (pin: unknown): ComponentFile => ({
      ...file(
        'host',
        {
          type: 'frame',
          name: 'host',
          layout: { type: 'row' },
          width: 'hug',
          height: 'hug',
          children: [
            {
              type: 'component',
              id: 'padded',
              name: 'inner',
              width: 'hug',
              height: 'hug',
              ...(pin === undefined ? {} : { drawingMode: pin }),
            },
          ],
        },
        {},
        { width: 60, height: 60 },
      ),
      resolvedComponents: { padded: entry(padded) },
    });
    const widthOf = (pin: unknown, selection?: TokenSelection): number | undefined =>
      named(draw(outer(pin), {}, selection).root, 'inner')[0]?.width;
    expect(widthOf(undefined)).toBe(10 + 2 * 4);
    expect(widthOf({ theme: 'dark' })).toBe(10 + 2 * 12);
    expect(widthOf({ theme: 'light' }, { theme: 'dark' })).toBe(10 + 2 * 4);
    expect(widthOf(undefined, { theme: 'dark' })).toBe(10 + 2 * 12);
  });
});

describe('drawingMode: nested pins', () => {
  /** `middle` draws `indicator` with the pin `inner`; the host draws `middle` with the pin `outer`. */
  const nested = (outerPin: unknown, innerPin: unknown): ComponentFile => {
    const middle = file(
      'middle',
      {
        type: 'frame',
        name: 'mid',
        layout: { type: 'none' },
        fill: { $token: 'surface' },
        children: [pinNode(innerPin)],
      },
      {},
      { width: 56, height: 16 },
    );
    return {
      ...carousel([{ ...pinNode(outerPin), id: 'middle', name: 'mid' }]),
      resolvedComponents: {
        middle: {
          ...entry(middle),
          component: { ...middle, resolvedComponents: { indicator: entry(indicator()) } },
        },
      },
    };
  };

  it('the nearest pin wins per axis, and unpinned axes keep the outer entry', () => {
    const drawn = draw(nested({ theme: 'dark' }, { contrast: 'high' }), {});
    expect(color(drawn.root, 'mid')).toEqual([DARK]);
    expect(color(drawn.root, 'inner')).toEqual([DARK]);
    // dark from the outer pin, high from the inner one
    expect(dots(drawn.root).slice(0, 1)).toEqual(['#DBEAFE']);
  });

  it('an inner pin on the same axis overrides the outer one', () => {
    const drawn = draw(nested({ theme: 'dark' }, { theme: 'light' }), {});
    expect(color(drawn.root, 'mid')).toEqual([DARK]);
    expect(color(drawn.root, 'inner')).toEqual([LIGHT]);
  });

  it('an inner pin that pins nothing keeps the outer one', () => {
    const drawn = draw(nested({ theme: 'dark' }, { theme: { $field: 'missing' } }), {});
    expect(color(drawn.root, 'inner')).toEqual([DARK]);
  });
});

describe('drawingMode: $provided and inherit', () => {
  it('a value offered outside the pin reaches the inner drawing unchanged', () => {
    const outer = carousel([pinNode({ theme: 'dark' })], entry(indicator()), {});
    const wrapped: ComponentFile = {
      ...outer,
      template: {
        ...(outer.template as unknown as Json),
        provide: { 'dot-color': { $token: 'accent' } },
      },
    } as unknown as ComponentFile;
    // `accent` in the light space (standard contrast): '#2563EB', although the inner tokens read dark
    expect(dots(draw(wrapped, {}, { theme: 'light' }).root)[2]).toBe('#2563EB');
  });

  it('an inherited field is not affected by the pin', () => {
    const tinted = file(
      'indicator',
      {
        type: 'frame',
        name: 'bar',
        layout: { type: 'none' },
        children: [{ type: 'rect', name: 'tint', fill: { $field: 'tone' } }],
      },
      { inherit: { tone: 'ink' } },
      { width: 56, height: 16 },
    );
    const outer: ComponentFile = {
      ...carousel([pinNode({ theme: 'dark' })]),
      resolvedComponents: { indicator: entry(tinted, [field('tone')]) },
    };
    const offering: ComponentFile = {
      ...outer,
      template: {
        ...(outer.template as unknown as Json),
        provide: { ink: { $token: 'accent' } },
      },
    } as unknown as ComponentFile;
    expect(color(draw(offering, {}, { theme: 'light' }).root, 'tint')).toEqual([
      '#2563EB',
    ]);
  });
});

describe('drawingMode: $tokenNamed with the pin', () => {
  const named$ = (extra: Json = {}): ComponentFile => {
    const inner = file(
      'indicator',
      {
        type: 'frame',
        name: 'bar',
        layout: { type: 'none' },
        children: [
          {
            type: 'rect',
            name: 'tint',
            fill: { $tokenNamed: { $field: 'token' }, default: '#999999' },
          },
        ],
      },
      {},
      { width: 56, height: 16 },
    );
    return {
      ...carousel([
        pinNode({ theme: 'dark' }, { values: { token: 'on-surface' }, ...extra }),
      ]),
      resolvedComponents: { indicator: entry(inner, [field('token')]) },
    };
  };

  it("the component's own library resolves it in the pinned selection", () => {
    expect(color(draw(named$(), {}, { theme: 'light' }).root, 'tint')).toEqual([
      '#F9FAFB',
    ]);
  });

  it("a project lookup (a library in the space's selection) gets the pin on top", () => {
    const lightLookup = declaredNamedLookup(tables.get({ theme: 'light' }), tables);
    const drawn = draw(named$(), {}, { theme: 'light' }, { tokenNamed: lightLookup });
    expect(color(drawn.root, 'tint')).toEqual(['#F9FAFB']);
  });

  it('a $tokenNamed outside any pin keeps the space', () => {
    const lightLookup = declaredNamedLookup(tables.get({ theme: 'light' }), tables);
    const outerNamed: ComponentFile = {
      ...file(
        'host',
        {
          type: 'frame',
          name: 'host',
          layout: { type: 'none' },
          fill: { $tokenNamed: 'on-surface', default: '#999999' },
          children: [],
        },
        {},
        { width: 60, height: 60 },
      ),
    };
    const drawn = draw(outerNamed, {}, { theme: 'light' }, { tokenNamed: lightLookup });
    expect(color(drawn.root, 'host')).toEqual(['#111827']);
  });
});
