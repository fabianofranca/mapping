// RN1 of #4150: the `markdown` run item. `markdownRuns` turns a markdown text into the same runs a
// library would write by hand (decision 8); `expandRepeats` puts them where the runs tables expand,
// so the engine, the canvas, the MCP PNG, the viewer and the measurement only see literal runs.
import { describe, expect, it } from 'vitest';
import type {
  ComponentFile,
  FieldValues,
  TextRunText,
} from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
  measureComponent,
} from '../../../src/model/components/instantiate';
import { markdownRuns } from '../../../src/model/components/markdownRuns';
import {
  parseComponent,
  validateComponent,
} from '../../../src/model/components/parseComponent';
import { expandRepeats, hasRepeat } from '../../../src/model/components/repeat';
import { layoutRuns } from '../../../src/model/components/richText';
import { walk, type TextNode } from '../../../src/model/components/scene';

const MONO = '"Test Mono", monospace';

/** The runs of a markdown text with the default styles, as `[text, style]` pairs. */
function pairs(
  text: string,
  styles: Parameters<typeof markdownRuns>[1] = {},
): [string, Record<string, unknown>][] {
  return markdownRuns(text, styles, MONO).map((run) => {
    const { text: t, ...style } = run;
    return [t as string, style];
  });
}

/** The concatenated text of the runs. */
const flat = (text: string): string =>
  markdownRuns(text, {}, MONO)
    .map((run) => run.text)
    .join('');

describe('markdownRuns: inline styles', () => {
  it('plain text is one run with no style', () => {
    expect(pairs('hello world')).toEqual([['hello world', {}]]);
  });

  it('bold takes the strong default (weight 700)', () => {
    expect(pairs('a **b** c')).toEqual([
      ['a ', {}],
      ['b', { weight: 700 }],
      [' c', {}],
    ]);
  });

  it('italic takes the em default', () => {
    expect(pairs('*b*')).toEqual([['b', { italic: true }]]);
  });

  it('code takes the mono family', () => {
    expect(pairs('x `b` y')).toEqual([
      ['x ', {}],
      ['b', { family: MONO }],
      [' y', {}],
    ]);
  });

  it('a link is its label with the link style (underline), not the address', () => {
    expect(pairs('see [the doc](https://example.com/a) now')).toEqual([
      ['see ', {}],
      ['the doc', { decoration: 'underline' }],
      [' now', {}],
    ]);
  });

  it('nested styles merge, the inner one over the outer one', () => {
    expect(pairs('**a *b* c**')).toEqual([
      ['a ', { weight: 700 }],
      ['b', { weight: 700, italic: true }],
      [' c', { weight: 700 }],
    ]);
  });

  it('given styles override the default keys and add their own', () => {
    const styles = {
      strong: { weight: 800, color: '#112233' },
      link: { color: { $field: 'linkColor' } },
      code: { background: '#eeeeee', radius: 3 },
    };
    expect(pairs('**a** [l](https://x.y) `c`', styles)).toEqual([
      ['a', { weight: 800, color: '#112233' }],
      [' ', {}],
      ['l', { decoration: 'underline', color: { $field: 'linkColor' } }],
      [' ', {}],
      ['c', { family: MONO, background: '#eeeeee', radius: 3 }],
    ]);
  });

  it('adjacent runs with the same style are one run', () => {
    const runs = markdownRuns('one **two** three', {}, MONO);
    expect(runs.map((r) => r.text)).toEqual(['one ', 'two', ' three']);
  });

  it('raw HTML stays text', () => {
    expect(flat('<b>x</b> & <i>y</i>')).toBe('<b>x</b> & <i>y</i>');
    expect(pairs('<b>x</b>')).toEqual([['<b>x</b>', {}]]);
  });

  it('empty text gives no run', () => {
    expect(markdownRuns('', {}, MONO)).toEqual([]);
    expect(
      markdownRuns('   \n\n  ', {}, MONO)
        .map((r) => r.text)
        .join('')
        .trim(),
    ).toBe('');
  });
});

describe('markdownRuns: blocks', () => {
  it('paragraphs are separated by one empty line and a single line break is kept', () => {
    expect(flat('one\ntwo\n\nthree')).toBe('one\ntwo\n\nthree');
  });

  it('an unordered list is one "• " line per item', () => {
    expect(flat('- a\n- b\n- c')).toBe('• a\n• b\n• c');
  });

  it('an ordered list is "<n>. " per item', () => {
    expect(flat('1. a\n2. b\n3. c')).toBe('1. a\n2. b\n3. c');
  });

  it('a list nests with two no-break spaces of indent per level, no hanging indent', () => {
    expect(flat('- a\n  - b\n    - c\n- d')).toBe(
      '• a\n\u00a0\u00a0• b\n\u00a0\u00a0\u00a0\u00a0• c\n• d',
    );
  });

  it('an ordered list inside an unordered one keeps its own numbers', () => {
    expect(flat('- a\n  1. x\n  2. y\n- b')).toBe(
      '• a\n\u00a0\u00a01. x\n\u00a0\u00a02. y\n• b',
    );
  });

  it('a list item keeps its inline styles', () => {
    expect(pairs('- **a** b')).toEqual([
      ['• ', {}],
      ['a', { weight: 700 }],
      [' b', {}],
    ]);
  });

  it('a list is separated from the paragraph before and after by an empty line', () => {
    expect(flat('intro\n\n- a\n- b\n\nend')).toBe('intro\n\n• a\n• b\n\nend');
  });

  it('headings become plain lines of their inline text', () => {
    expect(flat('# Title\n\ntext\n\n### Small')).toBe('Title\n\ntext\n\nSmall');
    expect(pairs('## A **b**')).toEqual([
      ['A ', {}],
      ['b', { weight: 700 }],
    ]);
  });

  it('quotes become plain lines of their inline text', () => {
    expect(flat('> quoted *text*\n\nafter')).toBe('quoted text\n\nafter');
  });

  it('a fenced code block is one code run per line', () => {
    expect(pairs('```js\nx = 1\ny = 2\n```')).toEqual([
      ['x = 1', { family: MONO }],
      ['\n', {}],
      ['y = 2', { family: MONO }],
    ]);
  });

  it('a code line keeps its leading spaces as no-break spaces', () => {
    expect(flat('```\n  x = 1\n```')).toBe('\u00a0\u00a0x = 1');
  });

  it('the indent survives the line breaker: nested items start further right', () => {
    const runs = markdownRuns('- a\n  - b\n    - c', {}, MONO).map((run) => ({
      text: run.text as string,
      font: {
        family: 'Inter',
        size: 14,
        weight: 400,
        italic: false,
        lineHeight: 16.8,
        letterSpacing: 0,
      },
    }));
    const layout = layoutRuns(
      runs,
      { size: 14, lineHeight: 16.8 },
      approximateMeasurer,
      200,
    );
    const lines = layout.lines.map((line) =>
      line.pieces.map((piece) => piece.text).join(''),
    );
    expect(lines).toEqual(['• a', '\u00a0\u00a0• b', '\u00a0\u00a0\u00a0\u00a0• c']);
    const widths = layout.lines.map((line) => line.width);
    expect(widths[1]).toBeGreaterThan(widths[0] ?? 0);
    expect(widths[2]).toBeGreaterThan(widths[1] ?? 0);
  });

  it('a table becomes plain lines, one per row', () => {
    expect(flat('| a | b |\n|---|---|\n| 1 | 2 |')).toBe('a | b\n1 | 2');
  });

  it('hostile input does not throw', () => {
    expect(() =>
      markdownRuns('['.repeat(5000) + '*'.repeat(5000), {}, MONO),
    ).not.toThrow();
  });
});

// ---------------------------------------------------------------------------------------
// The item in a component: parse, expansion and layout
// ---------------------------------------------------------------------------------------

type Raw = Record<string, unknown>;

function component(runs: unknown, version = 4, extra: Raw = {}): Raw {
  return {
    format: 'mapping-component',
    formatVersion: version,
    id: 'c',
    name: 'C',
    size: { width: 100, height: 60 },
    template: {
      type: 'frame',
      layout: { type: 'none' },
      children: [textNode(runs, extra)],
    },
  };
}

const textNode = (runs: unknown, extra: Raw = {}): Raw => ({
  type: 'text',
  anchors: { left: 0, top: 0 },
  width: 100,
  height: 'hug',
  runs,
  font: { size: 14, lineHeight: 16.8 },
  ...extra,
});

/** A component whose only child is a `repeat` of `rows` with the text node in a frame as its template. */
const repeated = (runs: unknown): Raw => ({
  ...component([{ text: 'x' }]),
  template: {
    type: 'frame',
    layout: { type: 'none' },
    children: [
      {
        type: 'repeat',
        field: 'rows',
        template: { type: 'frame', children: [textNode(runs)] },
      },
    ],
  },
});

const asFile = (raw: Raw): ComponentFile => raw as unknown as ComponentFile;
const errors = (runs: unknown, version = 4): string[] =>
  validateComponent(component(runs, version));
const AT = 'template.children[0].runs[0]';

describe('parse of a markdown item', () => {
  it('{ markdown: "text" } and an expression are valid', () => {
    expect(errors([{ markdown: 'a **b**' }])).toEqual([]);
    expect(errors([{ markdown: { $field: 'text' } }])).toEqual([]);
    expect(parseComponent(component([{ markdown: { $field: 'text' } }])).ok).toBe(true);
  });

  it('it mixes with fixed runs and a runs table, before or after them', () => {
    const table = { field: 'pieces', template: { text: { $field: 'text' } } };
    expect(
      errors([{ text: 'a ' }, { markdown: '**b**' }, table, { markdown: 'c' }]),
    ).toEqual([]);
  });

  it('the style objects take the text-run keys, each literal or an expression', () => {
    expect(
      errors([
        {
          markdown: 'x',
          strong: { weight: 800, color: { $field: 'c' } },
          em: { italic: true, size: 12 },
          code: { family: 'monospace', background: '#eee', radius: 3, padding: [1, 2] },
          link: { decoration: 'underline', decorationStyle: 'dotted', baselineShift: 2 },
        },
      ]),
    ).toEqual([]);
  });

  it('the markdown value is required to be text', () => {
    expect(errors([{ markdown: 12 }])).toEqual([]);
    expect(errors([{ markdown: [1] }]).length).toBeGreaterThan(0);
    expect(errors([{ strong: { weight: 700 } }])).toEqual([
      `${AT}.strong: unknown key: strong`,
      `${AT}.text: required field`,
    ]);
  });

  it('text next to markdown is an unknown key at the path', () => {
    expect(errors([{ markdown: 'x', text: 'y' }])).toEqual([
      `${AT}.text: unknown key: text`,
    ]);
  });

  it('any other run key at the item is an unknown key', () => {
    expect(errors([{ markdown: 'x', weight: 700 }])).toEqual([
      `${AT}.weight: unknown key: weight`,
    ]);
  });

  it('a style object takes text-run keys only: no text, no unknown key', () => {
    expect(errors([{ markdown: 'x', strong: { text: 'y' } }])).toEqual([
      `${AT}.strong.text: unknown key: text`,
    ]);
    expect(errors([{ markdown: 'x', em: { bold: true } }])).toEqual([
      `${AT}.em.bold: unknown key: bold`,
    ]);
    expect(errors([{ markdown: 'x', code: { icon: 'check' } }])).toEqual([
      `${AT}.code.icon: unknown key: icon`,
    ]);
  });

  it('a style object must be an object and its values are checked like a run', () => {
    expect(errors([{ markdown: 'x', strong: 5 }])).toEqual([
      `${AT}.strong: expected an object`,
    ]);
    expect(errors([{ markdown: 'x', strong: { weight: 'heavy' } }]).length).toBe(1);
    expect(errors([{ markdown: 'x', link: { decoration: 'wavy' } }]).length).toBe(1);
  });

  it('a style object keeps the colors and families warnings of a run', () => {
    const parsed = parseComponent(
      component([
        { markdown: 'x', link: { color: 'not-a-color' }, code: { family: '"' } },
      ]),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const paths = parsed.warnings.map((w) => w.path);
    expect(paths).toContain(`${AT}.link.color`);
    expect(paths).toContain(`${AT}.code.family`);
  });

  it('a markdown item is valid inside a repeat template', () => {
    expect(validateComponent(repeated([{ markdown: { $field: 'text' } }]))).toEqual([]);
  });

  it('before formatVersion 4 the runs are refused with the version message', () => {
    expect(errors([{ markdown: 'x' }], 3)).toEqual([
      'template.children[0].runs: only allowed with formatVersion 4',
    ]);
  });

  it('an empty text with an empty runs list is still refused', () => {
    expect(errors([])).toEqual([
      'template.children[0].runs: expected a non-empty list of runs',
    ]);
  });
});

describe('expandRepeats: markdown item', () => {
  const expandedRuns = (runs: unknown, values: FieldValues, extra: Raw = {}) => {
    const out = expandRepeats(asFile(component(runs, 4, extra)), values);
    const frame = out.component.template as unknown as { children: Raw[] };
    return frame.children[0]!.runs as TextRunText[];
  };

  it('hasRepeat sees a text node with a markdown item', () => {
    expect(hasRepeat(asFile(component([{ markdown: 'x' }])).template)).toBe(true);
  });

  it('a literal markdown becomes the runs, in place, between fixed runs', () => {
    const runs = expandedRuns(
      [{ text: 'A ' }, { markdown: '**b**' }, { text: ' Z' }],
      {},
    );
    expect(runs).toEqual([{ text: 'A ' }, { text: 'b', weight: 700 }, { text: ' Z' }]);
  });

  it('a field expression is read from the values', () => {
    const runs = expandedRuns([{ markdown: { $field: 'body' } }], {
      body: 'hi `x`',
    });
    expect(runs.map((r) => r.text)).toEqual(['hi ', 'x']);
    expect(runs[1]!.family).toBeTypeOf('string');
  });

  it('an empty or missing field gives no run', () => {
    expect(expandedRuns([{ text: 'a' }, { markdown: { $field: 'body' } }], {})).toEqual([
      { text: 'a' },
    ]);
  });

  it('the style objects of the item are carried to the runs with the defaults under them', () => {
    const runs = expandedRuns(
      [
        {
          markdown: '**b** *i*',
          strong: { color: '#ff0000' },
          em: { italic: true, weight: 300 },
        },
      ],
      {},
    );
    expect(runs[0]).toEqual({ text: 'b', weight: 700, color: '#ff0000' });
    expect(runs[2]).toEqual({ text: 'i', italic: true, weight: 300 });
  });

  it('an expression in a style stays an expression for the engine', () => {
    const runs = expandedRuns(
      [{ markdown: '**b**', strong: { color: { $field: 'accent' } } }],
      { accent: '#00ff00' },
    );
    expect(runs[0]!.color).toEqual({ $field: 'accent' });
  });

  it('inside a repeat the markdown reads the row (the row scope)', () => {
    const raw = repeated([{ markdown: { $field: 'text' } }]);
    const out = expandRepeats(asFile(raw), {
      rows: [{ text: '**one**' }, { text: '- two' }],
    });
    const frame = out.component.template as unknown as {
      children: { children: { children: { runs: TextRunText[] }[] }[] }[];
    };
    const rows = frame.children[0]!.children;
    expect(rows[0]!.children[0]!.runs.map((r) => r.text)).toEqual(['one']);
    expect(rows[0]!.children[0]!.runs[0]!.weight).toBe(700);
    expect(rows[1]!.children[0]!.runs.map((r) => r.text)).toEqual(['• two']);
  });

  it('the code default follows the table the app gives (font-mono)', () => {
    const out = expandRepeats(
      asFile(component([{ markdown: '`c`' }])),
      {},
      {
        'font-mono': MONO,
      },
    );
    const frame = out.component.template as unknown as { children: Raw[] };
    expect((frame.children[0]!.runs as TextRunText[])[0]!.family).toBe(MONO);
  });
});

describe('layout of a markdown item', () => {
  const textNodes = (raw: Raw, values: FieldValues, width: number): TextNode[] => {
    const options = { measure: approximateMeasurer };
    const { height } = measureComponent(
      asFile(raw),
      values,
      { width, height: null },
      options,
    );
    const { root } = instantiate(
      asFile(raw),
      values,
      { x: 0, y: 0, width, height },
      options,
    );
    return [...walk(root)].filter((n): n is TextNode => n.type === 'text');
  };

  it('draws bold, mono and the bullet in the scene runs', () => {
    const node = textNodes(
      component([{ markdown: { $field: 'text' } }]),
      { text: '**a** `b`\n\n- c' },
      200,
    )[0]!;
    const runs = node.runs ?? [];
    const bold = runs.find((r) => r.text === 'a')!;
    const mono = runs.find((r) => r.text === 'b')!;
    expect(bold.fontWeight).toBe(700);
    expect(mono.fontFamily).not.toBe(runs.find((r) => r.text === '\n\n')?.fontFamily);
    expect(runs.map((r) => r.text).join('')).toBe('a b\n\n• c');
  });

  it('hug height and lines equal those of the same text written as runs by hand', () => {
    const viaMarkdown = textNodes(
      component([{ markdown: { $field: 'text' } }]),
      { text: 'alpha **beta** gamma delta epsilon zeta\n\n- one\n- two' },
      100,
    )[0]!;
    const byHand = textNodes(
      component([
        { text: 'alpha ' },
        { text: 'beta', weight: 700 },
        { text: ' gamma delta epsilon zeta' },
        { text: '\n\n' },
        { text: '• one' },
        { text: '\n' },
        { text: '• two' },
      ]),
      {},
      100,
    )[0]!;
    const lines = (n: TextNode): string[] =>
      (n.runLayout?.lines ?? []).map((l) => l.pieces.map((p) => p.text).join(''));
    expect(lines(viaMarkdown)).toEqual(lines(byHand));
    expect(viaMarkdown.runLayout?.lines.length).toBeGreaterThan(3);
    expect(viaMarkdown.height).toBe(byHand.height);
  });
});
