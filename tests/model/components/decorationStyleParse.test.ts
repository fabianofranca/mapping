// DS1 of #3287: `font.decorationStyle` and a text run's `decorationStyle` (`solid`, `dotted`,
// `dashed`), literal or by expression, formatVersion 4 only; validation and `docs/component.schema.json`.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkSchema } from '../../support/jsonSchema';
import { COMPONENT_FORMAT } from '../../../src/model/components/componentFormat';
import { validateComponent } from '../../../src/model/components/parseComponent';

const V4 = 'only allowed with formatVersion 4';
const EXPECTED = 'expected one of: solid, dotted, dashed';

function withText(text: Record<string, unknown>, version = 4): unknown {
  const node: Record<string, unknown> = { type: 'text', text: 'x', ...text };
  if (node.text === undefined) delete node.text;
  return {
    format: COMPONENT_FORMAT,
    formatVersion: version,
    id: 'c',
    name: 'C',
    size: { width: 100, height: 40 },
    template: {
      type: 'frame',
      layout: { type: 'none' },
      children: [node],
    },
  };
}

const styledFont = (decorationStyle: unknown, version = 4) =>
  withText({ font: { size: 12, decoration: 'underline', decorationStyle } }, version);
const styledRun = (decorationStyle: unknown, version = 4) =>
  withText({ text: undefined, runs: [{ text: 'x', decorationStyle }] }, version);

describe('parse of font.decorationStyle', () => {
  it.each([['solid'], ['dotted'], ['dashed']])('accepts the literal %s', (value) => {
    expect(validateComponent(styledFont(value))).toEqual([]);
  });

  it.each([
    [{ $field: 'style' }],
    [{ $switch: 'kind', cases: { a: 'dotted', b: 'dashed' }, default: 'solid' }],
  ])('accepts the expression %j', (value) => {
    expect(validateComponent(styledFont(value))).toEqual([]);
  });

  it('"wavy" is not one of the three', () => {
    expect(validateComponent(styledFont('wavy'))).toEqual([
      `template.children[0].font.decorationStyle: ${EXPECTED}`,
    ]);
  });

  it('in formatVersion 3 it is only allowed with formatVersion 4, with no unknown key', () => {
    const errors = validateComponent(styledFont('dotted', 3));
    expect(errors).toContain(`template.children[0].font.decorationStyle: ${V4}`);
    expect(errors.join('\n')).not.toContain('unknown key');
  });
});

describe('parse of runs[i].decorationStyle', () => {
  it.each([['solid'], ['dotted'], ['dashed']])('accepts the literal %s', (value) => {
    expect(validateComponent(styledRun(value))).toEqual([]);
  });

  it.each([
    [{ $field: 'style' }],
    [{ $switch: 'kind', cases: { a: 'dotted', b: 'dashed' }, default: 'solid' }],
  ])('accepts the expression %j', (value) => {
    expect(validateComponent(styledRun(value))).toEqual([]);
  });

  it('"wavy" is not one of the three', () => {
    expect(validateComponent(styledRun('wavy'))).toEqual([
      `template.children[0].runs[0].decorationStyle: ${EXPECTED}`,
    ]);
  });

  it('an icon run refuses it as an unknown key', () => {
    const errors = validateComponent(
      withText({
        text: undefined,
        runs: [{ icon: 'star', decorationStyle: 'dotted' }],
      }),
    );
    expect(errors).toEqual([
      'template.children[0].runs[0].decorationStyle: unknown key: decorationStyle',
    ]);
  });
});

describe('docs/component.schema.json and decorationStyle', () => {
  const schema: Record<string, unknown> = JSON.parse(
    readFileSync(new URL('../../../docs/component.schema.json', import.meta.url), 'utf8'),
  );

  it('accepts the valid forms on font and on a run', () => {
    for (const value of ['solid', 'dotted', 'dashed', { $field: 'style' }]) {
      expect(checkSchema(schema, styledFont(value))).toEqual([]);
      expect(checkSchema(schema, styledRun(value))).toEqual([]);
    }
  });

  it('refuses "wavy" on font and on a run', () => {
    expect(checkSchema(schema, styledFont('wavy'))).not.toEqual([]);
    expect(checkSchema(schema, styledRun('wavy'))).not.toEqual([]);
  });
});
