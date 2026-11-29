// The `text-expressions` fixture (stage #3288, TX2): the package that script R68 copies. It
// validates with no error and no warning and pins the values R68 expects: the PIN cells (texts
// and stroke colors), its width, the initials avatar, the counter in grapheme clusters and the
// mask.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type {
  ComponentFile,
  FieldValues,
} from '../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
  measureComponent,
} from '../../src/model/components/instantiate';
import { parseComponent } from '../../src/model/components/parseComponent';
import { walk, type Paint, type SceneNode } from '../../src/model/components/scene';
import { validateLibrary, type LibraryFile } from '../../src/model/library';
import { SPEC_FORMAT_VERSION } from '../../src/model/spec';

const DIR = 'tests/fixtures/text-expressions';
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');

function pkg(): LibraryFile[] {
  const components = readdirSync(join(DIR, 'components')).map((name) => ({
    path: `components/${name}`,
    text: read(`components/${name}`),
  }));
  return [
    { path: 'text-expressions.spec.json', text: read('text-expressions.spec.json') },
    ...components,
  ];
}

function comp(id: string): ComponentFile {
  const parsed = parseComponent(JSON.parse(read(`components/${id}.json`)));
  if (!parsed.ok) throw new Error(`${id}: ${JSON.stringify(parsed.errors)}`);
  return parsed.component;
}

const OPTIONS = { measure: approximateMeasurer, idPrefix: 'o' };

function draw(id: string, values: FieldValues, hugWidth = false) {
  const component = comp(id);
  const { height } = component.size;
  // A `hug` component is drawn in the width the engine measures, as the app does.
  const width = hugWidth
    ? measureComponent(component, values, { width: null, height }, OPTIONS).width
    : component.size.width;
  const result = instantiate(component, values, { x: 0, y: 0, width, height }, OPTIONS);
  expect(result.warnings).toEqual([]);
  return result.root;
}

const named = (root: SceneNode, name: string): SceneNode[] =>
  [...walk(root)].filter((node) => node.name === name);

/** The PIN cells as `[digit text, stroke color]`, in order. */
function pinCells(values: FieldValues): [string, string][] {
  const pin = draw(
    'pin-input',
    { code: null, cells: null, hidden: null, ...values },
    true,
  );
  return named(pin, 'cell').map((cell) => {
    const digit = [...walk(cell)].find((n) => n.type === 'text');
    const text = digit !== undefined && digit.type === 'text' ? digit.text : '?';
    return [text, paintColor(cell.stroke?.paints[0])];
  });
}

const paintColor = (paint: Paint | undefined): string =>
  paint?.type === 'solid' ? paint.color.toLowerCase() : '?';

const BLUE = '#2563eb';
const GRAY = '#cbd5e1';

const textOf = (root: SceneNode, name: string): { text: string; color: string } => {
  const node = named(root, name)[0];
  if (node === undefined || node.type !== 'text') throw new Error(`no text ${name}`);
  return { text: node.text, color: paintColor(node.fills[0]) };
};

describe('the text-expressions fixture', () => {
  const report = validateLibrary({ files: pkg() });

  it('validates with no error and no warning, four types', () => {
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.summary.types).toBe(4);
  });

  it('is at the current specialization formatVersion and the components at 4', () => {
    expect(JSON.parse(read('text-expressions.spec.json')).formatVersion).toBe(
      SPEC_FORMAT_VERSION,
    );
    for (const id of ['pin-input', 'initials-avatar', 'char-counter', 'masked-number']) {
      expect(comp(id).formatVersion).toBe(4);
    }
  });

  it('the PIN with code 12 fills cells 0 and 1 and leaves 2 and 3 gray', () => {
    expect(pinCells({ code: '12' })).toEqual([
      ['1', BLUE],
      ['2', BLUE],
      ['', GRAY],
      ['', GRAY],
    ]);
  });

  it('the PIN with code 1234 is blue in all four cells', () => {
    expect(pinCells({ code: '1234' })).toEqual([
      ['1', BLUE],
      ['2', BLUE],
      ['3', BLUE],
      ['4', BLUE],
    ]);
  });

  it('hidden shows a dot in every cell', () => {
    expect(pinCells({ code: '12', hidden: 'sim' }).map(([text]) => text)).toEqual([
      '•',
      '•',
      '•',
      '•',
    ]);
  });

  it('cells 6 gives six cells, the last two gray', () => {
    const cells = pinCells({ code: '1234', cells: 6 });
    expect(cells).toHaveLength(6);
    expect(cells.map(([, color]) => color)).toEqual([BLUE, BLUE, BLUE, BLUE, GRAY, GRAY]);
  });

  it('the PIN is 184 wide with 4 cells and 280 with 6', () => {
    const width = (cells: number | null) =>
      measureComponent(
        comp('pin-input'),
        { code: '12', cells, hidden: null },
        { width: null, height: 48 },
        OPTIONS,
      ).width;
    expect(width(null)).toBe(184);
    expect(width(4)).toBe(184);
    expect(width(6)).toBe(280);
  });

  it('the avatar shows A and @ana for "  ana"', () => {
    const avatar = draw('initials-avatar', { name: '  ana' });
    expect(textOf(avatar, 'initial').text).toBe('A');
    expect(textOf(avatar, 'handle').text).toBe('@ana');
  });

  it('the counter counts grapheme clusters: e + U+0301 and a thumbs-up is 2/2, gray', () => {
    const counter = draw('char-counter', { text: 'é👍', max: 2 });
    expect(textOf(counter, 'count')).toEqual({ text: '2/2', color: '#475569' });
  });

  it('the counter over the maximum is red: "abc" is 3/2', () => {
    const counter = draw('char-counter', { text: 'abc', max: 2 });
    expect(textOf(counter, 'count')).toEqual({ text: '3/2', color: '#dc2626' });
  });

  it('the mask keeps the last four characters', () => {
    expect(
      textOf(draw('masked-number', { number: '1234567812345678' }), 'mask').text,
    ).toBe('•••• 5678');
    expect(textOf(draw('masked-number', { number: '12' }), 'mask').text).toBe('•••• 12');
  });
});
