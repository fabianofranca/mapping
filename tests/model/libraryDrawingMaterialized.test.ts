// The drawing proof at the materialized size (stage #3136, MZ6, decision 22; absorbs #2985): each case
// (the `preview` or the defaults, then each values example) is proved once per mode at the size its
// materialization gives: a `hug` axis measured by the case's values, a field axis at the case's field
// value (else `size`), the fixed and `fill` axes at `size`. There is no second "fitted size" pass.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateLibrary, type LibraryFile } from '../../src/model/library';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const DIR = 'tests/fixtures/materialized-size';
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');

/** The fixture library as files, with `edit` applied to the component of `typeId`. */
function fixture(edit?: { id: string; apply: (component: Raw) => Raw }): LibraryFile[] {
  const components = readdirSync(join(DIR, 'components')).map((name) => {
    const component = JSON.parse(read(`components/${name}`)) as Raw;
    const next =
      edit !== undefined && component.id === edit.id ? edit.apply(component) : component;
    return { path: `components/${name}`, text: JSON.stringify(next) };
  });
  return [
    { path: 'materialized-size.spec.json', text: read('materialized-size.spec.json') },
    ...components,
  ];
}

const messages = (files: LibraryFile[]): string[] =>
  validateLibrary({ files }).warnings.map((w) => w.message);

describe('the drawing proof at the materialized size (#2985)', () => {
  it('a `hug` example taller than `size` gives no "content larger than the box"', () => {
    // The fixture's `label` is `hug` × `hug` at 80 × 24, and its "long" example wraps over several lines.
    const out = messages(fixture());
    expect(out.filter((m) => m.includes('content larger than the box'))).toEqual([]);
    expect(out.some((m) => m.includes('fitted size'))).toBe(false);
  });

  // A column frame with a text of two lines of 30 (the approximate measurer breaks `LONG` into two).
  const LONG = 'aaaaaaaaaa bbbbbbbbbb cccccccccc dddddddddd';
  function textLibrary(
    component: Raw,
    fieldType: 'string' | 'number' = 'string',
    examples: unknown[] = [],
  ): LibraryFile[] {
    const spec = {
      format: 'mapping-spec',
      formatVersion: 27,
      id: 'm',
      name: 'M',
      version: 1,
      layers: [
        {
          id: 'l',
          name: 'L',
          color: '#112233',
          annotationTypes: [
            {
              id: 't',
              name: 'T',
              component: 'components/m.json',
              fields: [
                { key: 'msg', type: 'string', default: LONG },
                {
                  key: 'w',
                  type: fieldType,
                  ...(fieldType === 'number' ? { default: 200 } : {}),
                },
                { key: 'h', type: 'number', default: 50 },
              ],
              examples,
            },
          ],
        },
      ],
    };
    return [
      { path: 'm.spec.json', text: JSON.stringify(spec) },
      {
        path: 'components/m.json',
        text: JSON.stringify({
          format: 'mapping-component',
          formatVersion: 4,
          id: 'm',
          name: 'M',
          size: { width: 200, height: 50 },
          template: {
            type: 'frame',
            width: 'fill',
            height: 'fill',
            layout: { type: 'column' },
            children: [
              {
                type: 'text',
                name: 'msg',
                text: { $field: 'msg' },
                width: 'fill',
                height: 'hug',
                font: { family: 'Roboto', size: 10, weight: 400, lineHeight: 30 },
                color: '#000000',
              },
            ],
          },
          ...component,
        }),
      },
    ];
  }
  // Only the drawing proof's issues (a field the drawing does not use is another warning).
  const textMessages = (...args: Parameters<typeof textLibrary>): string[] =>
    messages(textLibrary(...args)).filter((m) => m.startsWith('type "'));

  it('a fixed axis smaller than the content still warns, with the size in the message', () => {
    expect(textMessages({})).toEqual([
      'type "t", the default values, initial size 200×50: content larger than the box: frame (approximate)',
    ]);
  });

  it('a `hug` axis that the root `maxHeight` holds warns at the materialized size, once', () => {
    // No `maxHeight`: the height hugs the two lines (60) and nothing overflows.
    expect(textMessages({ sizing: { height: 'hug' } })).toEqual([]);
    // `maxHeight` 40 holds the hug: the two lines (60) do not fit, and the message cites 200×40 only.
    const capped = textMessages({
      sizing: { height: 'hug' },
      template: {
        type: 'frame',
        width: 'fill',
        height: 'fill',
        maxHeight: 40,
        layout: { type: 'column' },
        children: [
          {
            type: 'text',
            name: 'msg',
            text: { $field: 'msg' },
            width: 'fill',
            height: 'hug',
            font: { family: 'Roboto', size: 10, weight: 400, lineHeight: 30 },
            color: '#000000',
          },
        ],
      },
    });
    expect(capped).toEqual([
      'type "t", the default values, initial size 200×40: content larger than the box: frame (approximate)',
    ]);
  });

  it("a field axis is proved at the example's value", () => {
    // `h` is the height by field: the default 50 holds one line of 30, the example's 20 does not.
    const out = textMessages({ sizing: { height: { $field: 'h' } } }, 'number', [
      { name: 'short', values: { msg: 'a', h: 20 } },
      { name: 'tall', values: { msg: LONG, h: 80 } },
    ]);
    expect(out).toEqual([
      'type "t", the default values, initial size 200×50: content larger than the box: frame (approximate)',
      'type "t", the example "short", initial size 200×20: content larger than the box: frame (approximate)',
    ]);
  });

  it('the order of the issues does not change: cases in order, then `ltr` before `rtl`', () => {
    const out = textMessages({}, 'string', [
      { name: 'one', values: { msg: LONG } },
      { name: 'two', values: { msg: LONG } },
    ]);
    expect(out.map((m) => m.split(':')[0])).toEqual([
      'type "t", the default values, initial size 200×50',
      'type "t", the example "one", initial size 200×50',
      'type "t", the example "two", initial size 200×50',
    ]);
  });

  it('a `sizing` with an invalid value warns once (without `approximate`) and falls back to `size`', () => {
    const out = textMessages({ sizing: { height: { $field: 'msg' } } });
    expect(out).toContain(
      `type "t", the default values, initial size 200×50: invalid value in sizing.height: ${LONG}`,
    );
    expect(out.filter((m) => m.includes('invalid value in sizing'))).toHaveLength(1);
  });

  it('`library.sizingField`: a `$field` that names a string field cannot resize the axis', () => {
    const report = validateLibrary({
      files: textLibrary({ sizing: { width: { $field: 'msg' } } }, 'number'),
    });
    const issue = report.warnings.find((w) => w.code === 'library.sizingField');
    expect(issue).toBeDefined();
    expect(issue?.params).toMatchObject({ typeId: 't', axis: 'width', key: 'msg' });
    expect(issue?.path).toBe('sizing.width');
    expect(issue?.message).toContain('the axis cannot be resized');
  });

  it('`library.sizingField`: a `number` field, or a branch of `$switch`/`$if`, is fine', () => {
    const codes = (component: Raw) =>
      validateLibrary({ files: textLibrary(component, 'number') }).warnings.map(
        (w) => w.code,
      );
    expect(codes({ sizing: { width: { $field: 'w' } } })).not.toContain(
      'library.sizingField',
    );
    expect(
      codes({
        sizing: {
          width: { $switch: 'msg', cases: { a: { $field: 'w' } }, default: 'hug' },
          height: { $if: { $has: 'msg' }, then: { $field: 'h' }, else: 'hug' },
        },
      }),
    ).not.toContain('library.sizingField');
    // A branch that names a string field warns, once per branch.
    expect(
      codes({
        sizing: {
          width: { $switch: 'msg', cases: { a: { $field: 'msg' } }, default: 'hug' },
        },
      }),
    ).toContain('library.sizingField');
  });
});
