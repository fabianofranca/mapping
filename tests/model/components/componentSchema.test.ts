// docs/component.schema.json against the real components and against the parser.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SAMPLE_COMPONENTS } from '../../../viewer/samples/samples';
import { M3_COMPONENTS } from '../../../viewer/samples/samplesMaterial3';
import { parseComponent } from '../../../src/model/components/parseComponent';
import { checkSchema } from '../../support/jsonSchema';

const schema: Record<string, unknown> = JSON.parse(
  readFileSync(new URL('../../../docs/component.schema.json', import.meta.url), 'utf8'),
);

const all = [...M3_COMPONENTS, ...SAMPLE_COMPONENTS];

function clone(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(M3_COMPONENTS[0])) as Record<string, unknown>;
}

describe('component.schema.json', () => {
  it('covers the fifteen Material 3 components and the lab example ones', () => {
    expect(M3_COMPONENTS).toHaveLength(15);
    expect(SAMPLE_COMPONENTS.length).toBeGreaterThan(0);
  });

  it.each(all.map((c) => [c.id, c] as const))('accepts %s', (_id, component) => {
    expect(checkSchema(schema, component)).toEqual([]);
  });

  it('every component accepted by the schema is accepted by parseComponent', () => {
    for (const component of all) {
      if (checkSchema(schema, component).length === 0)
        expect(parseComponent(component).ok, component.id).toBe(true);
    }
  });

  it('rejects an unknown key at the root and in a node', () => {
    const root = { ...clone(), extra: 1 };
    expect(checkSchema(schema, root).join('\n')).toContain('$.extra: unknown key');
    const node = clone();
    (node.template as Record<string, unknown>).bogus = true;
    expect(checkSchema(schema, node).length).toBeGreaterThan(0);
  });

  it('accepts a boolean anchor.flip and rejects another type', () => {
    const base = { ...clone(), formatVersion: 7 };
    expect(
      checkSchema(schema, { ...base, anchor: { side: 'bottom', flip: true } }),
    ).toEqual([]);
    expect(
      checkSchema(schema, { ...base, anchor: { flip: 'yes' } }).length,
    ).toBeGreaterThan(0);
  });

  it('accepts provideTo "slot" on a slot only', () => {
    const at = (node: Record<string, unknown>) => ({
      ...clone(),
      formatVersion: 7,
      template: { type: 'frame', children: [node] },
    });
    const slot = { type: 'slot', provide: { ink: '#ff0000' }, provideTo: 'slot' };
    expect(checkSchema(schema, at(slot))).toEqual([]);
    expect(checkSchema(schema, at({ ...slot, provideTo: 'all' })).length).toBeGreaterThan(
      0,
    );
    expect(
      checkSchema(schema, at({ type: 'rect', provideTo: 'slot' })).length,
    ).toBeGreaterThan(0);
  });

  it('accepts layout.scroll on a grid slot, literal or by condition', () => {
    const at = (scroll: unknown) => ({
      ...clone(),
      formatVersion: 8,
      template: {
        type: 'frame',
        children: [{ type: 'slot', layout: { type: 'grid', columns: 2, scroll } }],
      },
    });
    expect(checkSchema(schema, at(true))).toEqual([]);
    expect(checkSchema(schema, at({ $eq: ['mode', 'scroll'] }))).toEqual([]);
    expect(checkSchema(schema, at('yes')).length).toBeGreaterThan(0);
  });

  it('rejects an invalid node type', () => {
    const c = clone();
    (c.template as { children: Record<string, unknown>[] }).children[0] = {
      type: 'polygon',
    };
    expect(checkSchema(schema, c).length).toBeGreaterThan(0);
  });

  it('rejects a component without size', () => {
    const c = clone();
    delete c.size;
    // (message emitted by tests/support/jsonSchema.ts)
    expect(checkSchema(schema, c)).toContain('$.size: required');
  });

  it('rejects an id outside the pattern', () => {
    expect(checkSchema(schema, { ...clone(), id: 'Ruim' }).length).toBeGreaterThan(0);
  });

  describe('provide on the frame (formatVersion 4)', () => {
    const v4 = (template: Record<string, unknown>): Record<string, unknown> => ({
      format: 'mapping-component',
      formatVersion: 4,
      id: 'list-item',
      name: 'List item',
      size: { width: 280, height: 56 },
      template,
    });
    const provide = { state: { $field: 'state' }, size: 12, tint: '#ff0000' };

    it('accepts it on the root, on a child frame and on a repeat template frame', () => {
      const child = { type: 'frame', provide };
      expect(checkSchema(schema, v4({ type: 'frame', provide }))).toEqual([]);
      expect(checkSchema(schema, v4({ type: 'frame', children: [child] }))).toEqual([]);
      expect(
        checkSchema(
          schema,
          v4({
            type: 'frame',
            children: [{ type: 'repeat', field: 'rows', template: child }],
          }),
        ),
      ).toEqual([]);
    });

    it('rejects a value that is not text, a number or an expression, and a non-object', () => {
      expect(
        checkSchema(schema, v4({ type: 'frame', provide: { state: true } })).length,
      ).toBeGreaterThan(0);
      expect(
        checkSchema(schema, v4({ type: 'frame', provide: 'x' })).length,
      ).toBeGreaterThan(0);
    });

    it('stays unknown on a rect, as in the parser', () => {
      expect(
        checkSchema(schema, v4({ type: 'frame', children: [{ type: 'rect', provide }] }))
          .length,
      ).toBeGreaterThan(0);
    });
  });

  describe('drawingMode on the frame (formatVersion 4, stage #3438)', () => {
    const v4 = (template: Record<string, unknown>): Record<string, unknown> => ({
      format: 'mapping-component',
      formatVersion: 4,
      id: 'card',
      name: 'Card',
      size: { width: 200, height: 80 },
      template,
    });

    it('accepts literal entries per axis on the root, a child frame and a repeat template frame', () => {
      const forms: Record<string, unknown>[] = [
        { mode: 'dark' },
        { theme: 'dark', contrast: 'high' },
      ];
      for (const drawingMode of forms) {
        const child = { type: 'frame', drawingMode };
        const cases = [
          v4(child),
          v4({ type: 'frame', children: [child] }),
          v4({
            type: 'frame',
            children: [{ type: 'repeat', field: 'rows', template: child }],
          }),
        ];
        for (const c of cases) {
          expect(checkSchema(schema, c), JSON.stringify(drawingMode)).toEqual([]);
          expect(parseComponent(c).ok, JSON.stringify(drawingMode)).toBe(true);
        }
      }
    });

    it('rejects expressions, non-objects, bad axis names and bad entry values', () => {
      const bad: unknown[] = [
        'dark',
        3,
        [],
        { Theme: 'dark' },
        { theme: 3 },
        { theme: 'Dark' },
        { theme: '' },
        { theme: null },
        { theme: { $field: 'mode' } },
        { theme: { $switch: 'tone', cases: { a: 'dark' } } },
        { theme: { $if: { $has: 'on' }, then: 'dark', else: 'light' } },
      ];
      for (const drawingMode of bad) {
        const c = v4({ type: 'frame', drawingMode });
        expect(
          checkSchema(schema, c).length,
          JSON.stringify(drawingMode),
        ).toBeGreaterThan(0);
        expect(parseComponent(c).ok, JSON.stringify(drawingMode)).toBe(false);
      }
    });

    it('stays unknown on a rect, as in the parser', () => {
      const c = v4({
        type: 'frame',
        children: [{ type: 'rect', drawingMode: { theme: 'dark' } }],
      });
      expect(checkSchema(schema, c).length).toBeGreaterThan(0);
      expect(parseComponent(c).ok).toBe(false);
    });
  });

  describe('inherit at the root (formatVersion 4)', () => {
    const v4 = (extra: Record<string, unknown>): Record<string, unknown> => ({
      format: 'mapping-component',
      formatVersion: 4,
      id: 'radio',
      name: 'Radio',
      size: { width: 24, height: 24 },
      template: { type: 'frame' },
      ...extra,
    });

    it('accepts a field key to a provided name', () => {
      expect(checkSchema(schema, v4({ inherit: { state: 'state' } }))).toEqual([]);
    });

    it('rejects a non-object, an empty or non-text name', () => {
      for (const inherit of [
        'x',
        3,
        { state: '' },
        { state: '   ' },
        { ' ': 'state' },
        { state: 3 },
        { state: null },
      ])
        expect(checkSchema(schema, v4({ inherit })).length).toBeGreaterThan(0);
    });

    it('stays unknown inside the template, as in the parser', () => {
      expect(
        checkSchema(schema, v4({ template: { type: 'frame', inherit: { a: 'b' } } }))
          .length,
      ).toBeGreaterThan(0);
    });
  });

  describe('component node (formatVersion 4)', () => {
    const v4 = (node: Record<string, unknown>): Record<string, unknown> => ({
      format: 'mapping-component',
      formatVersion: 4,
      id: 'icon-button',
      name: 'Icon button',
      size: { width: 48, height: 48 },
      template: { type: 'frame', children: [node] },
    });
    const node = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
      type: 'component',
      id: 'spinner',
      values: { size: 24, label: { $field: 'title' }, extra: null },
      provide: { tone: 'primary' },
      width: 24,
      height: 'hug',
      ...extra,
    });

    it('accepts a component node with values and provide', () => {
      expect(checkSchema(schema, v4(node()))).toEqual([]);
    });

    it('rejects fill, stroke, shadow, cornerRadius and children on it', () => {
      for (const key of ['fill', 'stroke', 'shadow', 'cornerRadius', 'children'])
        expect(
          checkSchema(schema, v4(node({ [key]: key === 'children' ? [] : 1 }))).length,
          key,
        ).toBeGreaterThan(0);
    });

    it('accepts an id by expression and rejects a result outside the pattern', () => {
      const forms = [
        { $field: 'kind', default: 'chip' },
        { $switch: 'kind', cases: { a: 'chip', b: null, c: '' }, default: 'dot' },
        { $if: { $has: 'kind' }, then: { $field: 'kind' }, else: 'chip' },
      ];
      for (const id of forms) {
        expect(checkSchema(schema, v4(node({ id }))), JSON.stringify(id)).toEqual([]);
        expect(parseComponent(v4(node({ id }))).ok, JSON.stringify(id)).toBe(true);
      }
      expect(
        checkSchema(schema, v4(node({ id: { $switch: 'kind', cases: { a: 'Bad' } } })))
          .length,
      ).toBeGreaterThan(0);
    });

    it('rejects a node without id and an id outside the pattern', () => {
      const bare = node();
      delete bare.id;
      expect(checkSchema(schema, v4(bare)).length).toBeGreaterThan(0);
      expect(checkSchema(schema, v4(node({ id: 'Bad' }))).length).toBeGreaterThan(0);
    });

    it('drawingMode: accepts a literal entry and the forms of the id, per axis (stage #3438)', () => {
      const forms: Record<string, unknown>[] = [
        { mode: 'dark' },
        { theme: 'dark', contrast: 'high' },
        { theme: { $field: 'indicatorMode', default: 'light' } },
        {
          theme: {
            $switch: 'kind',
            cases: { a: 'dark', b: null, c: '' },
            default: 'light',
          },
        },
        { theme: { $if: { $has: 'kind' }, then: 'dark', else: { $field: 'kind' } } },
      ];
      for (const drawingMode of forms) {
        expect(
          checkSchema(schema, v4(node({ drawingMode }))),
          JSON.stringify(drawingMode),
        ).toEqual([]);
        expect(parseComponent(v4(node({ drawingMode }))).ok).toBe(true);
      }
    });

    it('drawingMode: rejects a value that is not an object of axis to entries', () => {
      for (const drawingMode of ['dark', 3, [], { theme: 3 }, { theme: 'Dark' }])
        expect(
          checkSchema(schema, v4(node({ drawingMode }))).length,
          JSON.stringify(drawingMode),
        ).toBeGreaterThan(0);
    });
  });

  describe('format gaps, FG4 (formatVersion 4)', () => {
    const v4 = (
      template: Record<string, unknown>,
      extra: Record<string, unknown> = {},
    ): Record<string, unknown> => ({
      format: 'mapping-component',
      formatVersion: 4,
      id: 'tag',
      name: 'Tag',
      size: { width: 80, height: 24 },
      template: { type: 'frame', children: [], ...template },
      ...extra,
    });
    const token = (name: string) => ({ $token: name });

    it('accepts the letter spacing in percent, also by expression, and rejects other text', () => {
      const text = (letterSpacing: unknown) =>
        v4({ children: [{ type: 'text', text: 'x', font: { letterSpacing } }] });
      for (const ok of [
        '2%',
        '-1.5%',
        1,
        token('tracking'),
        { $switch: 's', cases: { a: '2%' }, default: 0 },
      ]) {
        const c = text(ok);
        expect(checkSchema(schema, c), JSON.stringify(ok)).toEqual([]);
        expect(parseComponent(c).ok).toBe(true);
      }
      for (const bad of ['2px', '%', 'abc'])
        expect(checkSchema(schema, text(bad)).length, bad).toBeGreaterThan(0);
    });

    it('accepts expressions as padding items, in a frame and in a run', () => {
      const frame = v4({
        layout: {
          type: 'row',
          padding: [{ $field: 'pad' }, token('spacing-24'), { $mul: [2, 4] }, 4],
        },
      });
      const run = v4({
        children: [{ type: 'text', runs: [{ text: 'x', padding: [0, token('chip')] }] }],
      });
      for (const c of [frame, run]) {
        expect(checkSchema(schema, c)).toEqual([]);
        expect(parseComponent(c).ok).toBe(true);
      }
      const negative = v4({ layout: { type: 'row', padding: [0, -1] } });
      expect(checkSchema(schema, negative).length).toBeGreaterThan(0);
    });

    it('accepts the markdown run item and agrees with parseComponent on what it refuses', () => {
      const runs = (item: unknown) =>
        v4({ children: [{ type: 'text', runs: [{ text: 'a ' }, item] }] });
      for (const ok of [
        { markdown: 'a **b**' },
        { markdown: { $field: 'body' } },
        {
          markdown: { $field: 'body' },
          strong: { weight: 800, color: token('ink') },
          em: { italic: true },
          code: {
            family: token('font-mono'),
            background: '#eee',
            radius: 3,
            padding: [1, 2],
          },
          link: {
            decoration: 'underline',
            decorationStyle: 'dotted',
            baselineShift: '10%',
          },
        },
      ]) {
        const c = runs(ok);
        expect(checkSchema(schema, c), JSON.stringify(ok)).toEqual([]);
        expect(parseComponent(c).ok, JSON.stringify(ok)).toBe(true);
      }
      for (const bad of [
        { markdown: 'x', text: 'y' },
        { markdown: 'x', weight: 700 },
        { markdown: 'x', strong: { text: 'y' } },
        { markdown: 'x', em: { bold: true } },
        { markdown: 'x', code: { weight: 'heavy' } },
        { markdown: 'x', link: 'underline' },
        { markdown: ['x'] },
      ]) {
        const c = runs(bad);
        expect(checkSchema(schema, c).length, JSON.stringify(bad)).toBeGreaterThan(0);
        expect(parseComponent(c).ok, JSON.stringify(bad)).toBe(false);
      }
    });

    it('accepts the markup run item and agrees with parseComponent on what it refuses', () => {
      const runs = (item: unknown) =>
        v4({ children: [{ type: 'text', runs: [{ text: 'a ' }, item] }] });
      for (const ok of [
        { markup: 'a <b>b</b>', format: 'html' },
        { markup: { $field: 'body' }, format: 'bb-code' },
        { markup: 12, format: 'h1' },
      ]) {
        const c = runs(ok);
        expect(checkSchema(schema, c), JSON.stringify(ok)).toEqual([]);
        expect(parseComponent(c).ok, JSON.stringify(ok)).toBe(true);
      }
      for (const bad of [
        { markup: 'x' },
        { format: 'html' },
        { markup: 'x', format: 'html', text: 'y' },
        { markup: 'x', format: 'html', weight: 700 },
        { markup: 'x', format: { $field: 'f' } },
        { markup: 'x', format: 'Bad Id' },
        { markup: ['x'], format: 'html' },
      ]) {
        const c = runs(bad);
        expect(checkSchema(schema, c).length, JSON.stringify(bad)).toBeGreaterThan(0);
        expect(parseComponent(c).ok, JSON.stringify(bad)).toBe(false);
      }
    });

    it('accepts a number $token in sizing, alone and in a $switch', () => {
      for (const width of [
        token('size-48'),
        { $switch: 'size', cases: { s: token('size-24') }, default: 'hug' },
      ]) {
        const c = v4({}, { sizing: { width } });
        expect(checkSchema(schema, c)).toEqual([]);
        expect(parseComponent(c).ok).toBe(true);
      }
    });
  });

  describe('image node (formatVersion 3)', () => {
    const image = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
      type: 'image',
      src: { $field: 'foto' },
      fit: 'cover',
      width: 40,
      height: 40,
      cornerRadius: 20,
      ...extra,
    });
    const v3 = (children: Record<string, unknown>[]): Record<string, unknown> => ({
      format: 'mapping-component',
      formatVersion: 3,
      id: 'avatar',
      name: 'Avatar',
      size: { width: 200, height: 56 },
      template: { type: 'frame', layout: { type: 'row', gap: 8 }, children },
    });
    const withImage = (node: Record<string, unknown>): Record<string, unknown> =>
      v3([node]);

    it('accepts image with $field and with an https literal, and parseComponent too', () => {
      for (const node of [image(), image({ src: 'https://exemplo.invalid/a.png' })]) {
        const c = withImage(node);
        expect(checkSchema(schema, c)).toEqual([]);
        expect(parseComponent(c).ok).toBe(true);
      }
    });

    it('accepts image inside repeat', () => {
      const c = v3([
        {
          type: 'repeat',
          field: 'pessoas',
          template: { type: 'frame', children: [image({ src: { $field: 'foto' } })] },
        },
      ]);
      expect(checkSchema(schema, c)).toEqual([]);
      expect(parseComponent(c).ok).toBe(true);
    });

    it('accepts a package image path, a $switch and an $if of package paths (formatVersion 4 in parseComponent)', () => {
      for (const src of [
        'images/a.png',
        'deep/er/B.JPEG',
        {
          $switch: 'kind',
          cases: { a: 'img/a.png', b: 'img/b.webp' },
          default: 'img/c.jpg',
        },
        { $if: { $has: 'x' }, then: 'img/a.png', else: 'img/b.png' },
      ]) {
        const c = { ...withImage(image({ src })), formatVersion: 4 };
        expect(checkSchema(schema, c), JSON.stringify(src)).toEqual([]);
        expect(parseComponent(c).ok, JSON.stringify(src)).toBe(true);
      }
    });

    it('rejects a bad package path and a $switch or $if with a URL or expression result', () => {
      for (const src of [
        '../a.png',
        'a/../b.png',
        '/a.png',
        'C:/a.png',
        'file:a.png',
        'a\\b.png',
        { $switch: 'kind', cases: { a: 'https://exemplo.invalid/a.png' } },
        { $switch: 'kind', cases: { a: { $field: 'f' } } },
        { $if: { $has: 'x' }, then: 'a.png', else: { $field: 'f' } },
      ])
        expect(
          checkSchema(schema, withImage(image({ src }))).length,
          JSON.stringify(src),
        ).toBeGreaterThan(0);
    });

    it('rejects image without src', () => {
      const node = image();
      delete node.src;
      expect(checkSchema(schema, withImage(node)).length).toBeGreaterThan(0);
    });

    it('rejects src with $concat, with default and a literal that is not https', () => {
      for (const src of [
        { $concat: ['https://', { $field: 'host' }] },
        { $field: 'foto', default: 'https://exemplo.invalid/a.png' },
        'http://exemplo.invalid/a.png',
        'a.gif',
      ])
        expect(
          checkSchema(schema, withImage(image({ src }))).length,
          JSON.stringify(src),
        ).toBeGreaterThan(0);
    });

    it('rejects invalid fit and hug in width or height', () => {
      expect(
        checkSchema(schema, withImage(image({ fit: 'stretch' }))).length,
      ).toBeGreaterThan(0);
      for (const key of ['width', 'height'])
        expect(
          checkSchema(schema, withImage(image({ [key]: 'hug' }))).length,
          key,
        ).toBeGreaterThan(0);
      expect(
        checkSchema(schema, withImage(image({ width: 'fill', height: '50%' }))),
      ).toEqual([]);
    });
  });

  describe('stroke.cap, join and sides (formatVersion 4)', () => {
    const v4 = (stroke: Record<string, unknown>): Record<string, unknown> => ({
      format: 'mapping-component',
      formatVersion: 4,
      id: 'borda',
      name: 'Borda',
      size: { width: 100, height: 40 },
      template: { type: 'frame', stroke: { color: '#000', ...stroke } },
    });

    it('accepts cap, join and sides, literal or by expression', () => {
      for (const stroke of [
        { cap: 'round', join: 'bevel', sides: ['top', 'bottom'] },
        { cap: { $field: 'ponta', default: 'square' } },
        { sides: { $switch: 'modo', cases: { a: ['left'] }, default: ['top', 'right'] } },
      ]) {
        const c = v4(stroke);
        expect(checkSchema(schema, c), JSON.stringify(stroke)).toEqual([]);
        expect(parseComponent(c).ok, JSON.stringify(stroke)).toBe(true);
      }
    });

    it('rejects invalid values and formatVersion 8', () => {
      for (const stroke of [
        { cap: 'pontudo' },
        { join: 'redondo' },
        { sides: [] },
        { sides: ['meio'] },
      ])
        expect(
          checkSchema(schema, v4(stroke)).length,
          JSON.stringify(stroke),
        ).toBeGreaterThan(0);
      expect(checkSchema(schema, { ...v4({}), formatVersion: 9 }).length).toBeGreaterThan(
        0,
      );
    });
  });

  describe('weightFill (formatVersion 6, WF2 of #5622)', () => {
    const doc = (extra: Record<string, unknown>, node: Record<string, unknown> = {}) => ({
      format: 'mapping-component',
      formatVersion: 6,
      id: 'wf',
      name: 'WF',
      size: { width: 10, height: 10 },
      ...extra,
      template: {
        type: 'frame',
        layout: { type: 'row' },
        children: [{ type: 'rect', width: 'fill', height: 4, ...node }],
      },
    });

    it('accepts a boolean or an expression on a node and at the root', () => {
      expect(
        checkSchema(
          schema,
          doc({ weight: 1, weightFill: false }, { weight: 1, weightFill: false }),
        ),
      ).toEqual([]);
      expect(
        checkSchema(schema, doc({}, { weight: 1, weightFill: { $field: 'f' } })),
      ).toEqual([]);
    });

    it('rejects a text', () => {
      expect(
        checkSchema(schema, doc({}, { weight: 1, weightFill: 'no' })).length,
      ).toBeGreaterThan(0);
      expect(
        checkSchema(schema, doc({ weight: 1, weightFill: 'no' })).length,
      ).toBeGreaterThan(0);
    });
  });

  describe('limits, size expression and layout, distribute (formatVersion 4)', () => {
    const v4 = (template: Record<string, unknown>): Record<string, unknown> => ({
      format: 'mapping-component',
      formatVersion: 4,
      id: 'layout',
      name: 'Layout',
      size: { width: 200, height: 100 },
      template,
    });

    it('accepts the new keys, and parseComponent too', () => {
      for (const template of [
        { type: 'frame', minWidth: 10, maxWidth: { $field: 'm', default: 90 } },
        { type: 'frame', width: { $field: 'w', default: 'fill' }, height: '50%' },
        {
          type: 'frame',
          layout: {
            type: { $switch: 'dir', cases: { h: 'row' }, default: 'none' },
            gap: 4,
            align: { $field: 'a', default: 'center' },
            justify: { $field: 'j', default: 'space-between' },
          },
        },
        {
          type: 'frame',
          children: [
            { type: 'slot', layout: { type: { $field: 'd', default: 'column' } } },
            {
              type: 'repeat',
              field: 'rows',
              distribute: 'fill',
              minHeight: 20,
              template: { type: 'frame' },
            },
            { type: 'image', src: { $field: 'f' }, width: { $field: 'w', default: 8 } },
          ],
        },
      ]) {
        const c = v4(template);
        expect(checkSchema(schema, c), JSON.stringify(template)).toEqual([]);
        expect(parseComponent(c).ok, JSON.stringify(template)).toBe(true);
      }
    });

    it('rejects invalid values', () => {
      for (const template of [
        { type: 'frame', minWidth: -1 },
        { type: 'frame', width: { $field: 'w', default: 'enorme' } },
        {
          type: 'frame',
          layout: { type: 'row', align: { $field: 'a', default: 'meio' } },
        },
        { type: 'frame', layout: { type: 'none', gap: 4 } },
        { type: 'frame', layout: { type: { $field: 'd', default: 'grade' } } },
        { type: 'frame', children: [{ type: 'rect', distribute: 'fill' }] },
        {
          type: 'frame',
          children: [
            { type: 'repeat', field: 'r', distribute: 'x', template: { type: 'frame' } },
          ],
        },
        {
          type: 'frame',
          children: [
            {
              type: 'image',
              src: { $field: 'f' },
              width: { $field: 'w', default: 'hug' },
            },
          ],
        },
      ])
        expect(
          checkSchema(schema, v4(template)).length,
          JSON.stringify(template),
        ).toBeGreaterThan(0);
    });
  });
  describe('wrap and maxLines expressions in $if and $switch (formatVersion 4)', () => {
    const v4 = (font: Record<string, unknown>): Record<string, unknown> => ({
      format: 'mapping-component',
      formatVersion: 4,
      id: 'texto',
      name: 'Texto',
      size: { width: 100, height: 40 },
      template: { type: 'frame', children: [{ type: 'text', text: 'oi', font }] },
    });

    it('accepts $if and $switch with branches of the field type (the parser too)', () => {
      for (const font of [
        { maxLines: { $if: { $field: 'curto' }, then: 2, else: 3 } },
        { maxLines: { $switch: 'modo', cases: { a: 2 }, default: 3 } },
        { wrap: { $if: { $field: 'curto' }, then: 'none', else: 'word' } },
        { wrap: { $switch: 'modo', cases: { a: 'none' }, default: 'word' } },
      ]) {
        const c = v4(font);
        expect(checkSchema(schema, c), JSON.stringify(font)).toEqual([]);
        expect(parseComponent(c).ok, JSON.stringify(font)).toBe(true);
      }
    });

    it('rejects a branch outside the type (maxLines 0 or text, underlined wrap)', () => {
      for (const font of [
        { maxLines: { $if: { $field: 'curto' }, then: 0, else: 3 } },
        { maxLines: { $switch: 'modo', cases: { a: 'underline' }, default: 3 } },
        { wrap: { $if: { $field: 'curto' }, then: 'underline', else: 'word' } },
      ])
        expect(
          checkSchema(schema, v4(font)).length,
          JSON.stringify(font),
        ).toBeGreaterThan(0);
    });
  });

  describe('keys of the "extensions" stage (formatVersion 4)', () => {
    const t = (name: string, extra: object = {}) => ({ $token: name, ...extra });
    const v4 = (child: Record<string, unknown>, layout?: Record<string, unknown>) => ({
      format: 'mapping-component',
      formatVersion: 4,
      id: 'c',
      name: 'C',
      size: { width: 100, height: 40 },
      template: { type: 'frame', ...(layout ? { layout } : {}), children: [child] },
    });

    it('accepts $token in shadow, radii and dashed, alpha, offset, justify and reverse (the parser too)', () => {
      const cases = [
        v4({
          type: 'rect',
          width: 10,
          height: 10,
          shadow: { color: '#000', x: t('a'), y: t('b'), blur: t('c') },
          cornerRadius: [t('r'), 0, 0, t('r')],
          fill: t('scrim', { alpha: 0.32 }),
          stroke: {
            color: t('scrim', { alpha: t('opacity') }),
            dash: [t('on'), 2],
            offset: t('focus-offset'),
          },
        }),
        v4({
          type: 'rect',
          width: 10,
          height: 10,
          stroke: { color: '#000', dash: { $field: 'tracejado' }, offset: 2 },
        }),
        v4(
          { type: 'rect', width: 10, height: 10 },
          { type: 'row', justify: 'space-evenly', reverse: true },
        ),
        v4(
          { type: 'rect', width: 10, height: 10 },
          { type: 'column', justify: 'space-around', reverse: { $field: 'rtl' } },
        ),
      ];
      for (const c of cases) {
        expect(checkSchema(schema, c), JSON.stringify(c)).toEqual([]);
        expect(parseComponent(c).ok, JSON.stringify(c)).toBe(true);
      }
    });

    it('accepts an expression in each cornerRadius item, in image.fit and in the shadow numbers, and rejects a bad literal (the parser too)', () => {
      const pick = (field: string) => ({
        $switch: field,
        cases: { a: 16, b: 0 },
        default: 0,
      });
      const ok = [
        v4({
          type: 'rect',
          width: 10,
          height: 10,
          cornerRadius: [pick('top'), 0, t('r'), { $mul: [2, 4] }],
          shadow: [
            {
              color: '#000',
              x: pick('s'),
              y: pick('s'),
              blur: pick('s'),
              spread: pick('s'),
            },
            { color: '#111', blur: { $field: 'b', default: 2 } },
          ],
        }),
        v4({
          type: 'image',
          src: 'https://cdn.example.com/a.png',
          width: 10,
          height: 10,
          fit: {
            $switch: 'mode',
            cases: { a: 'cover', b: 'fill-width' },
            default: 'none',
          },
        }),
      ];
      for (const c of ok) {
        expect(checkSchema(schema, c), JSON.stringify(c)).toEqual([]);
        expect(parseComponent(c).ok, JSON.stringify(c)).toBe(true);
      }
      const bad = [
        v4({ type: 'rect', width: 10, height: 10, cornerRadius: [-1, 0, 0, 0] }),
        v4({
          type: 'rect',
          width: 10,
          height: 10,
          shadow: { color: '#000', blur: -1 },
        }),
        v4({
          type: 'image',
          src: 'https://cdn.example.com/a.png',
          width: 10,
          height: 10,
          fit: 'bogus',
        }),
      ];
      for (const c of bad) {
        expect(checkSchema(schema, c).length, JSON.stringify(c)).toBeGreaterThan(0);
        expect(parseComponent(c).ok, JSON.stringify(c)).toBe(false);
      }
    });

    it('accepts shadow.inner as a boolean, alone and in a list, and rejects anything else (the parser too)', () => {
      const ok = [
        v4({
          type: 'rect',
          width: 10,
          height: 10,
          shadow: { color: '#000', inner: true },
        }),
        v4({
          type: 'ellipse',
          width: 10,
          height: 10,
          shadow: [
            { color: '#000', blur: 2 },
            { color: '#111', spread: 1, inner: true },
          ],
        }),
      ];
      for (const c of ok) {
        expect(checkSchema(schema, c), JSON.stringify(c)).toEqual([]);
        expect(parseComponent(c).ok, JSON.stringify(c)).toBe(true);
      }
      const bad = v4({
        type: 'rect',
        width: 10,
        height: 10,
        shadow: { color: '#000', inner: 'yes' },
      });
      expect(checkSchema(schema, bad)).not.toEqual([]);
      expect(parseComponent(bad).ok).toBe(false);
    });

    it('rejects alpha outside 0..1, negative offset and unknown justify', () => {
      const bad = [
        v4({ type: 'rect', width: 1, height: 1, fill: t('x', { alpha: 2 }) }),
        v4({ type: 'rect', width: 1, height: 1, stroke: { color: '#000', offset: -1 } }),
        v4({ type: 'rect', width: 1, height: 1 }, { type: 'row', justify: 'spread' }),
      ];
      for (const c of bad)
        expect(checkSchema(schema, c).length, JSON.stringify(c)).toBeGreaterThan(0);
    });
  });
  it('accepts the numeric operations and the comparisons (formatVersion 4) and the parser agrees', () => {
    const c: Record<string, unknown> = { ...clone(), formatVersion: 4 };
    (c.template as Record<string, unknown>).children = [
      {
        type: 'rect',
        width: { $mul: [{ $field: 'p', default: 0.37 }, 200] },
        height: { $clamp: [{ $add: [4, { $sin: 30 }] }, 0, { $abs: -8 }] },
        visible: { $gte: [{ $field: 'p' }, { $round: 0.5 }] },
      },
    ];
    expect(checkSchema(schema, c)).toEqual([]);
    expect(parseComponent(c).ok).toBe(true);
    const logs: Record<string, unknown> = { ...clone(), formatVersion: 4 };
    (logs.template as Record<string, unknown>).children = [
      { type: 'rect', width: { $ln: { $field: 'p' } }, height: { $log: [100, 10] } },
    ];
    expect(checkSchema(schema, logs)).toEqual([]);
    expect(parseComponent(logs).ok).toBe(true);
    for (const width of [{ $ln: [1, 2] }, { $log: [1] }, { $log: [1, 2, 3] }]) {
      const wrong = clone();
      (wrong.template as Record<string, unknown>).children = [{ type: 'rect', width }];
      expect(checkSchema(schema, wrong).length, JSON.stringify(width)).toBeGreaterThan(0);
    }
    const bad = clone();
    (bad.template as Record<string, unknown>).children = [
      { type: 'rect', width: { $sub: [1] }, visible: { $gt: [1, 2, 3] } },
    ];
    expect(checkSchema(schema, bad).length).toBeGreaterThan(0);
  });
});

describe('component.schema.json — text operations (TX1 of #3288)', () => {
  function withChildren(children: unknown[]): Record<string, unknown> {
    const c: Record<string, unknown> = { ...clone(), formatVersion: 4 };
    (c.template as Record<string, unknown>).children = children;
    return c;
  }
  const textNode = (text: unknown) => ({
    type: 'text',
    text,
    font: { size: 10, lineHeight: 12 },
  });

  it('accepts the six operations, nested and inside $concat, and the parser agrees', () => {
    const c = withChildren([
      textNode({ $charAt: [{ $field: 'code' }, { $field: 'i' }] }),
      textNode({ $slice: [{ $field: 'card' }, -4] }),
      textNode({ $slice: [{ $field: 'card' }, 0, 2] }),
      textNode({ $upper: { $charAt: [{ $trim: { $field: 'name' } }, 0] } }),
      textNode({ $lower: { $field: 'name' } }),
      textNode({
        $concat: [{ $length: { $field: 'code' } }, '/', { $upper: { $field: 'n' } }],
      }),
      {
        type: 'rect',
        width: { $length: { $field: 'code' } },
        height: 4,
        visible: { $lt: [{ $field: 'a' }, { $length: { $field: 'code' } }] },
      },
    ]);
    expect(checkSchema(schema, c)).toEqual([]);
    const parsed = parseComponent(c);
    expect(parsed.ok ? [] : parsed.errors).toEqual([]);
  });

  it('rejects a list in a one-operand operation and a wrong operand count', () => {
    for (const bad of [
      { $upper: [{ $field: 't' }] },
      { $length: [{ $field: 't' }, 1] },
      { $charAt: [{ $field: 't' }] },
      { $charAt: [{ $field: 't' }, 0, 1] },
      { $slice: [{ $field: 't' }] },
      { $slice: [{ $field: 't' }, 0, 1, 2] },
    ])
      expect(
        checkSchema(schema, withChildren([textNode(bad)])),
        JSON.stringify(bad),
      ).not.toEqual([]);
  });

  it('rejects a text index and a boolean text operand', () => {
    expect(
      checkSchema(schema, withChildren([textNode({ $charAt: [{ $field: 't' }, 'x'] })])),
    ).not.toEqual([]);
    expect(checkSchema(schema, withChildren([textNode({ $upper: true })]))).not.toEqual(
      [],
    );
  });
});

describe('component.schema.json — scale and filter (FG5)', () => {
  it('accepts scale and filter.grayscale on any node, the root included, and rejects the rest', () => {
    const component = { ...clone(), formatVersion: 4 } as Record<string, unknown>;
    const template = component.template as Record<string, unknown> & {
      children?: Record<string, unknown>[];
    };
    template.scale = 0.96;
    template.filter = { grayscale: { $if: { $field: 'off' }, then: 1, else: 0 } };
    template.children = [
      { type: 'rect', width: 4, height: 4, scale: { $field: 'k', default: 1 } },
      {
        type: 'frame',
        scale: { $token: 'press' },
        filter: { grayscale: 0.5 },
        children: [],
      },
    ];
    expect(checkSchema(schema, component)).toEqual([]);
    template.children = [{ type: 'rect', width: 4, height: 4, scale: 'big' }];
    expect(checkSchema(schema, component)).not.toEqual([]);
    template.children = [{ type: 'rect', width: 4, height: 4, filter: { blur: 2 } }];
    expect(checkSchema(schema, component)).not.toEqual([]);
    template.children = [{ type: 'rect', width: 4, height: 4, filter: 1 }];
    expect(checkSchema(schema, component)).not.toEqual([]);
  });
});

describe('component.schema.json — rotation (EX3)', () => {
  it('accepts rotation, literal or expression, on any node, and rejects what is not a number', () => {
    const component = clone();
    const template = component.template as { children?: Record<string, unknown>[] };
    const turned = { type: 'rect', width: 4, height: 4, rotation: 45 };
    template.children = [
      turned,
      { ...turned, rotation: { $mul: [{ $field: 'a' }, 90] } },
      { type: 'frame', rotation: -30, children: [] },
    ];
    expect(checkSchema(schema, component)).toEqual([]);
    template.children = [{ ...turned, rotation: 'girado' }];
    expect(checkSchema(schema, component)).not.toEqual([]);
  });

  it('accepts $lines and the sizing by expression (MC2), and rejects $lines without a name', () => {
    const c = clone();
    c.formatVersion = 4;
    c.sizing = {
      width: 'fill',
      height: { $switch: 'style', cases: { small: 64, large: 152, tall: 'hug' } },
    };
    (c.template as Record<string, unknown>).minHeight = {
      $if: { $gt: [{ $lines: 'msg' }, 1] },
      then: 68,
      else: 48,
    };
    expect(checkSchema(schema, c)).toEqual([]);
    expect(parseComponent(c).ok).toBe(false); // the `msg` node does not exist in this component
    (c.template as Record<string, unknown>).minHeight = { $lines: '' };
    expect(checkSchema(schema, c).length).toBeGreaterThan(0);
  });

  it('accepts let in the frame and $var where an expression or condition applies (formatVersion 4)', () => {
    const c = clone();
    c.formatVersion = 4;
    const template = c.template as Record<string, unknown>;
    template.let = {
      pad: 8,
      show: { $has: 'label' },
      ink: '#112233',
      big: { $add: [1, 2] },
    };
    template.children = [
      {
        type: 'rect',
        width: { $var: 'big' },
        height: { $add: [{ $var: 'pad' }, 1] },
        visible: { $var: 'show' },
        fill: { $if: { $var: 'show' }, then: { $var: 'ink' }, else: '#ffffff' },
      },
      { type: 'frame', let: { pad: 2 }, children: [] },
    ];
    expect(checkSchema(schema, c)).toEqual([]);
    expect(parseComponent(c).ok).toBe(true);
  });

  it('rejects a variable name outside the pattern, $var with another key and let outside a frame', () => {
    const c = clone();
    c.formatVersion = 4;
    const template = c.template as Record<string, unknown>;
    template.let = { Pad: 8 };
    template.children = [];
    // (message emitted by tests/support/jsonSchema.ts)
    expect(checkSchema(schema, c).join('\n')).toContain('name outside the pattern');
    template.let = { pad: 8 };
    template.children = [{ type: 'rect', width: { $var: 'pad', default: 1 }, height: 4 }];
    expect(checkSchema(schema, c)).not.toEqual([]);
    template.children = [{ type: 'rect', width: { $var: 'Pad' }, height: 4 }];
    expect(checkSchema(schema, c)).not.toEqual([]);
    template.children = [{ type: 'rect', width: 4, height: 4, let: { a: 1 } }];
    expect(checkSchema(schema, c)).not.toEqual([]);
  });
});

describe('component.schema.json — arcs on ellipse (FG6)', () => {
  it('accepts startAngle and sweepAngle on ellipse only', () => {
    const component = { ...clone(), formatVersion: 4 } as Record<string, unknown>;
    const template = component.template as Record<string, unknown> & {
      children?: Record<string, unknown>[];
    };
    template.children = [
      { type: 'ellipse', width: 4, height: 4, startAngle: -90, sweepAngle: 216 },
      {
        type: 'ellipse',
        width: 4,
        height: 4,
        sweepAngle: { $field: 'pct', default: 360 },
        startAngle: { $token: 'start' },
      },
    ];
    expect(checkSchema(schema, component)).toEqual([]);
    template.children = [{ type: 'ellipse', width: 4, height: 4, sweepAngle: 'wide' }];
    expect(checkSchema(schema, component)).not.toEqual([]);
    template.children = [{ type: 'rect', width: 4, height: 4, sweepAngle: 90 }];
    expect(checkSchema(schema, component)).not.toEqual([]);
  });

  describe('radial and angular gradients (formatVersion 4)', () => {
    const stops = [
      { offset: 0, color: '#fff' },
      { offset: 1, color: '#1a73e8' },
    ];
    const withFill = (fill: unknown): Record<string, unknown> => ({
      format: 'mapping-component',
      formatVersion: 4,
      id: 'glow',
      name: 'Glow',
      size: { width: 40, height: 40 },
      template: { type: 'frame', fill, children: [] },
    });

    it('accepts linear, radial and angular, with and without the optional keys', () => {
      for (const fill of [
        { type: 'linear', angle: 90, stops },
        { type: 'radial', stops },
        { type: 'radial', center: [0.25, 1], radius: 12, stops },
        { type: 'angular', stops },
        { type: 'angular', center: [0, 0.5], angle: -90, stops },
        { $if: { $field: 'on' }, then: { type: 'radial', stops }, else: 'none' },
        {
          type: 'angular',
          stops: [
            { offset: 0, color: { $field: 'from', default: '#fff' } },
            { offset: 1, color: { $token: 'brand' } },
          ],
        },
      ]) {
        const c = withFill(fill);
        expect(checkSchema(schema, c), JSON.stringify(fill)).toEqual([]);
        expect(parseComponent(c).ok, JSON.stringify(fill)).toBe(true);
      }
    });

    it('rejects what the parser rejects', () => {
      for (const fill of [
        { type: 'conic', stops },
        { type: 'radial', center: [0.5], stops },
        { type: 'radial', center: [0.5, 2], stops },
        { type: 'radial', radius: 0, stops },
        { type: 'radial', radius: -3, stops },
        { type: 'radial', stops: [stops[0]] },
        { type: 'radial', angle: 90, stops },
        { type: 'angular', radius: 10, stops },
        { type: 'angular', stops: [{ offset: 2, color: '#fff' }, stops[1]] },
      ]) {
        const c = withFill(fill);
        expect(checkSchema(schema, c).length, JSON.stringify(fill)).toBeGreaterThan(0);
        expect(parseComponent(c).ok, JSON.stringify(fill)).toBe(false);
      }
    });
  });

  describe('grid track lists in columns and rows (formatVersion 4, DX6)', () => {
    const withLayout = (layout: unknown): Record<string, unknown> => ({
      format: 'mapping-component',
      formatVersion: 4,
      id: 'list',
      name: 'List',
      size: { width: 200, height: 60 },
      template: { type: 'frame', layout, children: [] },
    });

    it('accepts an integer and a list of px, fr and hug, literal or by expression (the parser too)', () => {
      for (const layout of [
        { type: 'grid', columns: 3 },
        { type: 'grid', columns: [56, '1fr', '2.5fr', 'hug', 0] },
        { type: 'grid', rows: ['hug', '1fr'] },
        { type: 'grid', columns: { $field: 'c', default: [10, '1fr'] } },
        {
          type: 'grid',
          columns: { $if: { $field: 'wide' }, then: [10, '1fr'], else: 2 },
        },
        {
          type: 'grid',
          rows: { $switch: 'k', cases: { a: [10, '1fr'] }, default: ['hug'] },
        },
      ]) {
        const c = withLayout(layout);
        expect(checkSchema(schema, c), JSON.stringify(layout)).toEqual([]);
        expect(parseComponent(c).ok, JSON.stringify(layout)).toBe(true);
      }
    });

    it('rejects what the parser rejects: empty, over 24, "0fr", negative px and "auto"', () => {
      for (const columns of [
        [],
        Array.from({ length: 25 }, () => 10),
        [10, '0fr'],
        [-1],
        [10, 'auto'],
        [true],
      ]) {
        const c = withLayout({ type: 'grid', columns });
        expect(checkSchema(schema, c).length, JSON.stringify(columns)).toBeGreaterThan(0);
        expect(parseComponent(c).ok, JSON.stringify(columns)).toBe(false);
      }
    });
  });
});

describe('component.schema.json — blendMode (FB1 of #3131)', () => {
  function withBlend(value: unknown): Record<string, unknown> {
    const c = clone();
    c.formatVersion = 4;
    (c.template as Record<string, unknown>).blendMode = value;
    return c;
  }

  it('accepts each of the 16 literals and an expression, like the parser', () => {
    for (const value of [
      'normal',
      'multiply',
      'color-dodge',
      'luminosity',
      { $field: 'mode' },
      { $if: { $field: 'dark' }, then: 'screen', else: 'multiply' },
    ]) {
      const c = withBlend(value);
      expect(checkSchema(schema, c), JSON.stringify(value)).toEqual([]);
      expect(parseComponent(c).ok, JSON.stringify(value)).toBe(true);
    }
  });

  it('rejects a literal outside the set, like the parser', () => {
    for (const value of ['plus-lighter', 'Multiply', 3, true]) {
      const c = withBlend(value);
      expect(checkSchema(schema, c).length, JSON.stringify(value)).toBeGreaterThan(0);
      expect(parseComponent(c).ok, JSON.stringify(value)).toBe(false);
    }
  });
});

describe('component.schema.json — a negative gap (FB4 of #3131)', () => {
  const frame = (layout: Record<string, unknown>): Record<string, unknown> => {
    const c = clone();
    c.formatVersion = 4;
    (c.template as Record<string, unknown>).layout = layout;
    return c;
  };
  const repeat = (extra: Record<string, unknown>): Record<string, unknown> => {
    const c = clone();
    c.formatVersion = 4;
    (c.template as Record<string, unknown>).children = [
      {
        type: 'repeat',
        field: 'rows',
        template: { type: 'frame', layout: { type: 'row' }, children: [] },
        ...extra,
      },
    ];
    return c;
  };

  it('accepts a negative gap in a row or column layout, literal or by expression, like the parser', () => {
    for (const gap of [-8, 0, 4, { $field: 'g', default: -8 }]) {
      for (const type of ['row', 'column']) {
        const c = frame({ type, gap });
        expect(checkSchema(schema, c), JSON.stringify(gap)).toEqual([]);
        expect(parseComponent(c).ok, JSON.stringify(gap)).toBe(true);
      }
    }
  });

  it('accepts a negative gap in a repeat, like the parser', () => {
    for (const extra of [
      { direction: 'row', gap: -4 },
      { layout: { type: 'column', gap: -4 } },
    ]) {
      const c = repeat(extra);
      expect(checkSchema(schema, c), JSON.stringify(extra)).toEqual([]);
      expect(parseComponent(c).ok, JSON.stringify(extra)).toBe(true);
    }
  });

  it('rejects a non-number gap, like the parser', () => {
    for (const gap of ['x', true]) {
      const c = frame({ type: 'row', gap });
      expect(checkSchema(schema, c).length, JSON.stringify(gap)).toBeGreaterThan(0);
      expect(parseComponent(c).ok, JSON.stringify(gap)).toBe(false);
    }
  });

  it('keeps a literal grid gap and lineGap at 0 or more, like the parser', () => {
    for (const layout of [
      { type: 'grid', columns: 2, gap: -1 },
      { type: 'grid', columns: 2, lineGap: -1 },
    ]) {
      const c = frame(layout);
      expect(checkSchema(schema, c).length, JSON.stringify(layout)).toBeGreaterThan(0);
      expect(parseComponent(c).ok, JSON.stringify(layout)).toBe(false);
    }
  });
});

describe('component.schema.json — clipPath on a frame (stage #3436, CL1)', () => {
  const withClip = (clipPath: unknown, type = 'frame') => {
    const component = clone();
    component.formatVersion = 4;
    const template = component.template as { children?: Record<string, unknown>[] };
    template.children = [{ type, width: 20, height: 20, clipPath }];
    return component;
  };
  const silhouette = { d: 'M0 0H10V10H0Z', viewBox: [10, 10] };

  it('accepts d (text or expression), viewBox, fillRule and mirror, and the parser agrees', () => {
    for (const clip of [
      silhouette,
      { ...silhouette, fillRule: 'evenodd', mirror: true },
      { ...silhouette, d: { $field: 'shape' }, mirror: { $field: 'flip' } },
    ]) {
      const component = withClip(clip);
      expect(checkSchema(schema, component), JSON.stringify(clip)).toEqual([]);
      expect(parseComponent(component).ok, JSON.stringify(clip)).toBe(true);
    }
  });

  it('rejects a missing d or viewBox, a bad fillRule or viewBox and an unknown key, as the parser does', () => {
    for (const clip of [
      { viewBox: [10, 10] },
      { d: 'M0 0' },
      { ...silhouette, fillRule: 'both' },
      { ...silhouette, viewBox: [0, 10] },
      { ...silhouette, clip: true },
    ]) {
      const component = withClip(clip);
      expect(checkSchema(schema, component).length, JSON.stringify(clip)).toBeGreaterThan(
        0,
      );
      expect(parseComponent(component).ok, JSON.stringify(clip)).toBe(false);
    }
  });

  it('is only valid on a frame', () => {
    const component = withClip(silhouette, 'rect');
    expect(checkSchema(schema, component).length).toBeGreaterThan(0);
    expect(parseComponent(component).ok).toBe(false);
  });
});

describe('component.schema.json — the polyline node (stage #3436, CL3)', () => {
  const withNode = (node: Record<string, unknown>) => {
    const component = clone();
    component.formatVersion = 4;
    const template = component.template as { children?: Record<string, unknown>[] };
    template.children = [{ type: 'polyline', width: 40, height: 20, ...node }];
    return component;
  };

  it('accepts field, y, x, the range, curve, mirror and expressions, and the parser agrees', () => {
    for (const node of [
      { field: 'series', y: { $field: 'v' } },
      { field: 'series', y: { $field: 'v' }, curve: 'smooth' },
      {
        field: 'series',
        x: { $field: 'k' },
        y: { $field: 'v' },
        xMin: 0,
        xMax: 10,
        yMin: { $field: 'lo' },
        yMax: 100,
        curve: 'linear',
        mirror: true,
        stroke: { color: '#000000', width: 1 },
      },
    ]) {
      const component = withNode(node);
      expect(checkSchema(schema, component), JSON.stringify(node)).toEqual([]);
      expect(parseComponent(component).ok, JSON.stringify(node)).toBe(true);
    }
  });

  it('rejects a missing field or y, a bad curve, an unknown key and a corner radius, as the parser does', () => {
    for (const node of [
      { y: { $field: 'v' } },
      { field: 'series' },
      { field: 'series', y: { $field: 'v' }, curve: 'step' },
      { field: 'series', y: { $field: 'v' }, d: 'M0 0' },
      { field: 'series', y: { $field: 'v' }, cornerRadius: 4 },
    ]) {
      const component = withNode(node);
      expect(checkSchema(schema, component).length, JSON.stringify(node)).toBeGreaterThan(
        0,
      );
      expect(parseComponent(component).ok, JSON.stringify(node)).toBe(false);
    }
  });

  it('refuses a hug size, as the parser does', () => {
    const component = withNode({ field: 'series', y: 1, width: 'hug' });
    expect(checkSchema(schema, component).length).toBeGreaterThan(0);
    expect(parseComponent(component).ok).toBe(false);
  });
});

describe('component.schema.json — the $join expression (stage #3436, CL5)', () => {
  const withText = (text: unknown) => {
    const component = clone();
    component.formatVersion = 4;
    const template = component.template as { children?: Record<string, unknown>[] };
    template.children = [{ type: 'text', text, font: { size: 10, lineHeight: 12 } }];
    return component;
  };
  const joined = (extra: Record<string, unknown> = {}) => ({
    $join: { field: 'rows', template: { $field: 'label' }, ...extra },
  });

  it('accepts field, template and separator, in a text, a $concat and a text operation, and the parser agrees', () => {
    for (const text of [
      joined(),
      joined({ separator: ', ' }),
      joined({ template: { $concat: [{ $field: '$index' }, ':', { $field: 'label' }] } }),
      { $concat: ['<', joined(), '>'] },
      { $upper: joined() },
    ]) {
      const component = withText(text);
      expect(checkSchema(schema, component), JSON.stringify(text)).toEqual([]);
      expect(parseComponent(component).ok, JSON.stringify(text)).toBe(true);
    }
  });

  it('rejects a missing field or template, a separator that is not text and an unknown key, as the parser does', () => {
    for (const text of [
      { $join: { template: 'a' } },
      { $join: { field: 'rows' } },
      joined({ separator: 5 }),
      joined({ separator: { $field: 'sep' } }),
      joined({ field: { $field: 'which' } }),
      joined({ gap: 2 }),
    ]) {
      const component = withText(text);
      expect(checkSchema(schema, component).length, JSON.stringify(text)).toBeGreaterThan(
        0,
      );
      expect(parseComponent(component).ok, JSON.stringify(text)).toBe(false);
    }
  });
});
