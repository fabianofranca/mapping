// B2 of #4300 (workstream B, #4558): the `markup` run item. `markupRuns` reads a marked-up text through an inline
// format (the tag table B1 declared at the specialization root) and `expandRepeats` puts the resulting runs where the
// runs tables and the `markdown` item expand, so the engine, the canvas, the MCP image, the viewer and the
// measurement only see literal runs. The formats are set directly on the component (`resolvedInlineFormats`), as the
// catalog does in B3.
import { describe, expect, it } from 'vitest';
import type {
  ComponentFile,
  FieldValues,
} from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
  measureComponent,
} from '../../../src/model/components/instantiate';
import {
  MARKUP_OPEN_TAG_LIMIT,
  MARKUP_PIECE_LIMIT,
} from '../../../src/model/components/markupRuns';
import {
  parseComponent,
  validateComponent,
} from '../../../src/model/components/parseComponent';
import { expandRepeats } from '../../../src/model/components/repeat';
import { walk, type TextNode } from '../../../src/model/components/scene';
import { applyTokens } from '../../../src/model/components/tokens';
import type { SpecInlineFormat } from '../../../src/model/inlineFormats';

type Raw = Record<string, unknown>;

/** The HTML-like format of the acceptance: bold, italic, a colored `font`, line breaks, a list item, an icon, a hidden tag. */
const HTML: SpecInlineFormat = {
  id: 'html',
  entities: true,
  tags: {
    b: { style: { weight: 700 } },
    i: { style: { italic: true } },
    u: { style: { decoration: 'underline' } },
    font: { style: { color: { $field: 'color' } } },
    br: { before: '\n' },
    li: { before: '• ', after: '\n' },
    img: { icon: { icon: { $field: 'name' }, size: 16 } },
    script: { hide: true },
    big: { style: { size: { $field: 'px' }, weight: 800 } },
    nothing: {},
  },
};

/** A BBCode-like format: `[b]`, `[color=red]` (the attribute `value`). */
const BBCODE: SpecInlineFormat = {
  id: 'bbcode',
  delimiters: ['[', ']'],
  tags: {
    b: { style: { weight: 700 } },
    color: { style: { color: { $field: 'value' } } },
  },
};

const FORMATS = [HTML, BBCODE];

const textNode = (runs: unknown, extra: Raw = {}): Raw => ({
  type: 'text',
  anchors: { left: 0, top: 0 },
  width: 100,
  height: 'hug',
  runs,
  font: { size: 14, lineHeight: 16.8 },
  ...extra,
});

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

const asFile = (
  raw: Raw,
  formats: readonly SpecInlineFormat[] = FORMATS,
): ComponentFile =>
  ({ ...raw, resolvedInlineFormats: formats }) as unknown as ComponentFile;

/** Replaces each `{ $field: "$m…:<attr>" }` a tag scope left with the extra value the expansion registered. */
function resolveScopes(value: unknown, values: FieldValues): unknown {
  if (Array.isArray(value)) return value.map((item) => resolveScopes(item, values));
  if (typeof value !== 'object' || value === null) return value;
  const record = value as Record<string, unknown>;
  if (typeof record.$field === 'string' && /^\$[mr]\d/.test(record.$field))
    return values[record.$field] ?? null;
  return Object.fromEntries(
    Object.entries(record).map(([k, v]) => [k, resolveScopes(v, values)]),
  );
}

interface Expanded {
  readonly runs: Record<string, unknown>[];
  readonly warnings: readonly string[];
  readonly values: FieldValues;
}

function expand(
  runs: unknown,
  values: FieldValues = {},
  formats: readonly SpecInlineFormat[] = FORMATS,
): Expanded {
  const out = expandRepeats(asFile(component(runs), formats), values);
  const frame = out.component.template as unknown as { children: Raw[] };
  const raw = frame.children[0]!.runs as Record<string, unknown>[];
  return {
    runs: resolveScopes(raw, out.values) as Record<string, unknown>[],
    warnings: out.warnings,
    values: out.values,
  };
}

/** The runs of a literal marked-up text in `format`, as `[text|icon, style]` pairs. */
function pairs(
  markup: string,
  format = 'html',
  formats: readonly SpecInlineFormat[] = FORMATS,
): [unknown, Record<string, unknown>][] {
  return expand([{ markup, format }], {}, formats).runs.map((run) => {
    const { text, icon, ...style } = run;
    return [icon === undefined ? text : { icon }, style];
  });
}

const warningsOf = (markup: string, format = 'html'): readonly string[] =>
  expand([{ markup, format }]).warnings;

describe('markup: tags and styles', () => {
  it('plain text is one run with no style', () => {
    expect(pairs('hello world')).toEqual([['hello world', {}]]);
  });

  it('a tag styles its content', () => {
    expect(pairs('a <b>bold</b> c')).toEqual([
      ['a ', {}],
      ['bold', { weight: 700 }],
      [' c', {}],
    ]);
  });

  it('a tag name is matched case-insensitively', () => {
    expect(pairs('<B>x</b>')).toEqual([['x', { weight: 700 }]]);
  });

  it('an attribute read through $field, quoted with double quotes', () => {
    expect(pairs('<font color="red">x</font>')).toEqual([['x', { color: 'red' }]]);
  });

  it('an attribute quoted with single quotes', () => {
    expect(pairs("<font color='#ff0000'>x</font>")).toEqual([
      ['x', { color: '#ff0000' }],
    ]);
  });

  it('an unquoted attribute ends at whitespace or the closing delimiter', () => {
    expect(pairs('<font color=red size=3>x</font>')).toEqual([['x', { color: 'red' }]]);
    expect(pairs('<font color=blue>x</font>')).toEqual([['x', { color: 'blue' }]]);
  });

  it('a bare attribute has the value "true"', () => {
    expect(pairs('<font color>x</font>')).toEqual([['x', { color: 'true' }]]);
  });

  it('an attribute name is lowercased', () => {
    expect(pairs('<font COLOR="red">x</font>')).toEqual([['x', { color: 'red' }]]);
  });

  it('an attribute the tag does not carry is empty', () => {
    expect(pairs('<font>x</font>')).toEqual([['x', { color: null }]]);
  });

  it('every occurrence of a tag has its own attribute scope', () => {
    expect(pairs('<font color=red>a</font><font color=blue>b</font>')).toEqual([
      ['a', { color: 'red' }],
      ['b', { color: 'blue' }],
    ]);
  });

  it('a tag reads only its own attributes, never the fields of the type', () => {
    const out = expand([{ markup: '<font>x</font>', format: 'html' }], {
      color: 'green',
    });
    expect(out.runs).toEqual([{ text: 'x', color: null }]);
  });

  it('the tag with an empty entry is known and has no effect', () => {
    expect(pairs('a <nothing>b</nothing>')).toEqual([['a b', {}]]);
    expect(warningsOf('a <nothing>b</nothing>')).toEqual([]);
  });
});

describe('markup: before, after, br and li', () => {
  it('a self-closing br draws its before text', () => {
    expect(pairs('a<br/>b')).toEqual([['a\nb', {}]]);
    expect(pairs('a<br />b')).toEqual([['a\nb', {}]]);
  });

  it('an open br with no closing tag does the same', () => {
    expect(pairs('a<br>b')).toEqual([['a\nb', {}]]);
  });

  it('li draws before and after around its content', () => {
    expect(pairs('<li>one</li><li>two</li>')).toEqual([['• one\n• two\n', {}]]);
  });

  it('before and after take the style of the tag', () => {
    const format: SpecInlineFormat = {
      id: 'f',
      tags: { tip: { style: { weight: 700 }, before: '[', after: ']' } },
    };
    expect(pairs('a <tip>b</tip>', 'f', [format])).toEqual([
      ['a ', {}],
      ['[b]', { weight: 700 }],
    ]);
  });
});

describe('markup: icons', () => {
  it('a self-closing icon tag draws the icon run', () => {
    expect(pairs('a <img name="check"/> b')).toEqual([
      ['a ', {}],
      [{ icon: 'check' }, { size: 16 }],
      [' b', {}],
    ]);
  });

  it('an icon tag with content draws the icon and then the content in the outer style', () => {
    expect(pairs('<b><img name="x">text</img></b>')).toEqual([
      [{ icon: 'x' }, { size: 16 }],
      ['text', { weight: 700 }],
    ]);
  });
});

describe('markup: hide', () => {
  it('a hidden tag draws nothing, nested tags included', () => {
    expect(pairs('a<script>x <b>y</b> <br/> z</script>b')).toEqual([['ab', {}]]);
  });

  it('text after the hidden tag is drawn again, in the outer style', () => {
    expect(pairs('<b>x<script>y</script>z</b>')).toEqual([['xz', { weight: 700 }]]);
  });
});

describe('markup: the cascade', () => {
  it('the inner tag wins per key and the outer one stays for the others', () => {
    expect(pairs('<font color=red><font color=blue>a</font>b</font>')).toEqual([
      ['a', { color: 'blue' }],
      ['b', { color: 'red' }],
    ]);
    expect(pairs('<b><i>x</i></b>')).toEqual([['x', { weight: 700, italic: true }]]);
  });

  it('the outer style is kept for the keys the inner one does not say', () => {
    expect(pairs('<big px=20><b>x</b></big>')).toEqual([
      ['x', { size: '20', weight: 700 }],
    ]);
  });
});

describe('markup: entities', () => {
  it('with entities on, the text and the attribute values are decoded', () => {
    expect(pairs('a &amp; b &lt;c&gt; &quot;d&quot; &apos;e&apos; f&nbsp;g')).toEqual([
      ['a & b <c> "d" \'e\' f g', {}],
    ]);
    expect(pairs('&#65;&#x42;')).toEqual([['AB', {}]]);
    expect(pairs('<font color="a&amp;b">x</font>')).toEqual([['x', { color: 'a&b' }]]);
  });

  it('a decoded delimiter does not start a tag', () => {
    expect(pairs('&lt;b&gt;x&lt;/b&gt;')).toEqual([['<b>x</b>', {}]]);
  });

  it('another &…; stays as written', () => {
    expect(pairs('&copy; &foo;')).toEqual([['&copy; &foo;', {}]]);
  });

  it('with entities off (the default) nothing is decoded', () => {
    expect(pairs('a &amp; b', 'bbcode')).toEqual([['a &amp; b', {}]]);
  });
});

describe('markup: BBCode delimiters', () => {
  it('[b] and [color=red] read the attribute "value"', () => {
    expect(pairs('a [b]x[/b] [color=red]y[/color]', 'bbcode')).toEqual([
      ['a ', {}],
      ['x', { weight: 700 }],
      [' ', {}],
      ['y', { color: 'red' }],
    ]);
  });

  it('a quoted BBCode value', () => {
    expect(pairs('[color="dark red"]y[/color]', 'bbcode')).toEqual([
      ['y', { color: 'dark red' }],
    ]);
  });

  it('the angle brackets are plain text in a BBCode format', () => {
    expect(pairs('<b>x</b>', 'bbcode')).toEqual([['<b>x</b>', {}]]);
  });
});

describe('markup: text that is not a tag', () => {
  it('a delimiter that does not start a tag is literal text', () => {
    expect(pairs('a < b')).toEqual([['a < b', {}]]);
    expect(pairs('1<2 and 3>2')).toEqual([['1<2 and 3>2', {}]]);
    expect(pairs('a <')).toEqual([['a <', {}]]);
    expect(pairs('a <b')).toEqual([['a <b', {}]]);
    expect(pairs('<>')).toEqual([['<>', {}]]);
    expect(pairs('</>')).toEqual([['</>', {}]]);
  });

  it('a tag that never ends its attributes is literal text', () => {
    expect(pairs('<font color="red')).toEqual([['<font color="red', {}]]);
  });

  it('draws no warning for text that is not a tag', () => {
    expect(warningsOf('a < b and c > d')).toEqual([]);
  });
});

describe('markup: broken nesting', () => {
  it('a closing tag with no open match is dropped, with no warning', () => {
    expect(pairs('a</b>b')).toEqual([['ab', {}]]);
    expect(warningsOf('a</b>b')).toEqual([]);
  });

  it('tags still open at the end close there (their after text is drawn)', () => {
    expect(pairs('<li>one')).toEqual([['• one\n', {}]]);
    expect(pairs('<b>x')).toEqual([['x', { weight: 700 }]]);
  });

  it('a mismatched closing tag closes the innermost of its name and every tag opened inside', () => {
    expect(pairs('<b><i>x</b>y')).toEqual([
      ['x', { weight: 700, italic: true }],
      ['y', {}],
    ]);
  });

  it('closes the innermost open tag of that name', () => {
    expect(pairs('<b>a<b>b</b>c</b>d')).toEqual([
      ['abc', { weight: 700 }],
      ['d', {}],
    ]);
  });

  it('the after text of every closed tag is drawn, innermost first', () => {
    const format: SpecInlineFormat = {
      id: 'f',
      tags: { a: { after: 'A' }, b: { after: 'B' } },
    };
    expect(pairs('<a><b>x</a>', 'f', [format])).toEqual([['xBA', {}]]);
  });
});

describe('markup: unknown tag, format and empty text', () => {
  it('an unknown tag draws its content in the outer style, with one warning', () => {
    expect(pairs('<blink>oi</blink>')).toEqual([['oi', {}]]);
    expect(warningsOf('<blink>oi</blink>')).toEqual(['unknown tag: blink']);
  });

  it('the warning comes once per name', () => {
    expect(warningsOf('<blink>a</blink> <blink>b</blink> <marquee>c</marquee>')).toEqual([
      'unknown tag: blink',
      'unknown tag: marquee',
    ]);
  });

  it('an unknown tag inside a known one keeps the outer style', () => {
    expect(pairs('<b>a <blink>b</blink></b>')).toEqual([['a b', { weight: 700 }]]);
  });

  it('an unknown closing tag is dropped', () => {
    expect(pairs('a</blink>b')).toEqual([['ab', {}]]);
    expect(warningsOf('a</blink>b')).toEqual([]);
  });

  it('an unknown format draws the raw text as one plain run, with a warning', () => {
    const out = expand([{ markup: 'a <b>x</b>', format: 'nope' }]);
    expect(out.runs).toEqual([{ text: 'a <b>x</b>' }]);
    expect(out.warnings).toEqual(['unknown inline format: nope']);
  });

  it('a component read without formats draws the raw text with the warning', () => {
    const out = expandRepeats(
      component([{ markup: 'a <b>x</b>', format: 'html' }]) as never,
      {},
    );
    const frame = out.component.template as unknown as { children: Raw[] };
    expect(frame.children[0]!.runs).toEqual([{ text: 'a <b>x</b>' }]);
    expect(out.warnings).toEqual(['unknown inline format: html']);
  });

  it('an empty text gives no runs', () => {
    expect(expand([{ text: 'a' }, { markup: '', format: 'html' }]).runs).toEqual([
      { text: 'a' },
    ]);
    expect(
      expand([{ text: 'a' }, { markup: { $field: 'missing' }, format: 'html' }]).runs,
    ).toEqual([{ text: 'a' }]);
  });

  it('a number becomes text', () => {
    expect(pairs('x').length).toBe(1);
    expect(expand([{ markup: 12, format: 'html' }]).runs).toEqual([{ text: '12' }]);
  });
});

describe('markup: limits', () => {
  it('draws at most the piece limit and warns once', () => {
    const text = 'a<br/>'.repeat(MARKUP_PIECE_LIMIT);
    const out = expand([{ markup: text, format: 'html' }]);
    const drawn = out.runs.map((r) => r.text as string).join('');
    expect(drawn.length).toBeLessThan(text.length);
    expect(out.warnings).toHaveLength(1);
    expect(out.warnings[0]).toContain('markup limited');
  });

  it('a text within the limit draws whole and does not warn', () => {
    const out = expand([{ markup: 'a<br/>'.repeat(100), format: 'html' }]);
    expect(out.runs.map((r) => r.text as string).join('')).toBe('a\n'.repeat(100));
    expect(out.warnings).toEqual([]);
  });

  it('the tags beyond the open-tag limit are ignored and their content drawn', () => {
    const depth = MARKUP_OPEN_TAG_LIMIT + 5;
    const text = '<b>'.repeat(depth) + 'x' + '</b>'.repeat(depth) + 'y';
    const out = expand([{ markup: text, format: 'html' }]);
    expect(out.runs.map((r) => r.text)).toEqual(['x', 'y']);
    expect(out.runs[0]).toEqual({ text: 'x', weight: 700 });
    expect(out.warnings).toHaveLength(1);
    expect(out.warnings[0]).toContain('markup limited');
  });

  it('exactly the open-tag limit does not warn', () => {
    const text = '<b>'.repeat(MARKUP_OPEN_TAG_LIMIT) + 'x';
    expect(expand([{ markup: text, format: 'html' }]).warnings).toEqual([]);
  });

  it('hostile input does not throw', () => {
    expect(() =>
      expand([{ markup: '<'.repeat(5000) + '&'.repeat(5000), format: 'html' }]),
    ).not.toThrow();
    expect(() =>
      expand([{ markup: '<a b="'.repeat(3000), format: 'html' }]),
    ).not.toThrow();
  });
});

describe('markup: tokens in a tag style', () => {
  it('applyTokens resolves the $token of the attached formats', () => {
    const format: SpecInlineFormat = {
      id: 'f',
      tags: { hot: { style: { color: { $token: 'ink-hot' } } } },
    };
    const file = asFile(component([{ markup: '<hot>x</hot>', format: 'f' }]), [format]);
    const resolved = applyTokens(file, { 'ink-hot': '#ff0000' });
    expect(resolved.resolvedInlineFormats?.[0]?.tags.hot?.style).toEqual({
      color: '#ff0000',
    });
    const out = expandRepeats(resolved, {});
    const frame = out.component.template as unknown as { children: Raw[] };
    expect(frame.children[0]!.runs).toEqual([{ text: 'x', color: '#ff0000' }]);
  });

  it('a component with no $token and no formats is returned as it is', () => {
    const file = asFile(component([{ text: 'a' }]), []);
    expect(applyTokens(file, {})).toBe(file);
  });
});

describe('markup: where the item stands', () => {
  it('sits between fixed runs', () => {
    expect(
      expand([{ text: 'A ' }, { markup: '<b>b</b>', format: 'html' }, { text: ' Z' }])
        .runs,
    ).toEqual([{ text: 'A ' }, { text: 'b', weight: 700 }, { text: ' Z' }]);
  });

  it('mixes with a runs table and a markdown item', () => {
    const out = expand(
      [
        { markup: '<b>a</b>', format: 'html' },
        { field: 'pieces', template: { text: { $field: 'text' } } },
        { markdown: '**c**' },
        { markup: 'd', format: 'html' },
      ],
      { pieces: [{ text: 'p1' }, { text: 'p2' }] },
    );
    expect(out.runs.map((r) => r.text)).toEqual(['a', 'p1', 'p2', 'c', 'd']);
    expect(out.runs[0]).toEqual({ text: 'a', weight: 700 });
    expect(out.runs[3]).toEqual({ text: 'c', weight: 700 });
  });

  it('inside a repeat it reads the row scope', () => {
    const out = expandRepeats(
      asFile(repeated([{ markup: { $field: 'text' }, format: 'html' }])),
      {
        rows: [{ text: '<b>one</b>' }, { text: 'a <font color=red>two</font>' }],
      },
    );
    const frame = out.component.template as unknown as {
      children: { children: { children: { runs: unknown[] }[] }[] }[];
    };
    const rows = frame.children[0]!.children;
    const first = resolveScopes(rows[0]!.children[0]!.runs, out.values);
    const second = resolveScopes(rows[1]!.children[0]!.runs, out.values);
    expect(first).toEqual([{ text: 'one', weight: 700 }]);
    expect(second).toEqual([{ text: 'a ' }, { text: 'two', color: 'red' }]);
  });

  it('a tag scope never collides with the scope of another item or row', () => {
    const out = expandRepeats(
      asFile(
        repeated([
          { markup: '<font color=a>1</font>', format: 'html' },
          { markup: '<font color=b>2</font>', format: 'html' },
        ]),
      ),
      { rows: [{}, {}] },
    );
    const scopes = Object.keys(out.values).filter((k) => k.startsWith('$m'));
    expect(new Set(scopes).size).toBe(scopes.length);
    expect(scopes.length).toBeGreaterThanOrEqual(4);
  });
});

describe('markup: layout', () => {
  const textNodes = (raw: Raw, values: FieldValues, width: number): TextNode[] => {
    const file = asFile(raw);
    const options = { measure: approximateMeasurer };
    const { height } = measureComponent(file, values, { width, height: null }, options);
    const { root } = instantiate(file, values, { x: 0, y: 0, width, height }, options);
    return [...walk(root)].filter((n): n is TextNode => n.type === 'text');
  };

  it('draws "Read ", "the " bold, "terms" bold italic and the break before "now"', () => {
    const node = textNodes(
      component([{ markup: { $field: 'text' }, format: 'html' }]),
      { text: 'Read <b>the <i>terms</i></b><br/>now' },
      200,
    )[0]!;
    const runs = (node.runs ?? []).filter((r) => r.text !== '');
    expect(runs.map((r) => r.text)).toEqual(['Read ', 'the ', 'terms', '\nnow']);
    expect(runs[0]!.fontWeight).not.toBe(700);
    expect(runs[1]!.fontWeight).toBe(700);
    expect(runs[2]!.fontWeight).toBe(700);
    expect(runs[2]!.italic).toBe(true);
  });

  it('hug height and lines equal those of the same text written as runs by hand', () => {
    const viaMarkup = textNodes(
      component([{ markup: { $field: 'text' }, format: 'html' }]),
      { text: 'alpha <b>beta</b> gamma delta epsilon <i>zeta</i><br/>one two three' },
      100,
    )[0]!;
    const byHand = textNodes(
      component([
        { text: 'alpha ' },
        { text: 'beta', weight: 700 },
        { text: ' gamma delta epsilon ' },
        { text: 'zeta', italic: true },
        { text: '\n' },
        { text: 'one two three' },
      ]),
      {},
      100,
    )[0]!;
    const lines = (n: TextNode): string[] =>
      (n.runLayout?.lines ?? []).map((l) => l.pieces.map((p) => p.text).join(''));
    expect(lines(viaMarkup)).toEqual(lines(byHand));
    expect(viaMarkup.runLayout?.lines.length).toBeGreaterThan(2);
    expect(viaMarkup.height).toBe(byHand.height);
    expect(viaMarkup.width).toBe(byHand.width);
  });

  it('the hug width equals the one of the same text written by hand', () => {
    const hug = (runs: unknown, values: FieldValues): number => {
      const raw = component(runs, 4, { width: 'hug' });
      return measureComponent(
        asFile(raw),
        values,
        { width: null, height: null },
        { measure: approximateMeasurer },
      ).width;
    };
    const viaMarkup = hug([{ markup: { $field: 'text' }, format: 'html' }], {
      text: 'Read <b>the <i>terms</i></b><br/>now',
    });
    const byHand = hug(
      [
        { text: 'Read ' },
        { text: 'the ', weight: 700 },
        { text: 'terms', weight: 700, italic: true },
        { text: '\n' },
        { text: 'now' },
      ],
      {},
    );
    expect(viaMarkup).toBe(byHand);
  });

  it('<blink>oi</blink> draws "oi" with the warning', () => {
    const file = asFile(component([{ markup: '<blink>oi</blink>', format: 'html' }]));
    const result = instantiate(
      file,
      {},
      { x: 0, y: 0, width: 100, height: 60 },
      { measure: approximateMeasurer },
    );
    const text = [...walk(result.root)].filter((n): n is TextNode => n.type === 'text');
    expect((text[0]!.runs ?? []).map((r) => r.text).join('')).toBe('oi');
    expect(result.warnings).toContain('unknown tag: blink');
  });
});

describe('parse of a markup item', () => {
  const AT = 'template.children[0].runs[0]';
  const errors = (runs: unknown, version = 4): string[] =>
    validateComponent(component(runs, version));

  it('{ markup, format } with a text, a number or an expression is valid', () => {
    expect(errors([{ markup: 'a <b>b</b>', format: 'html' }])).toEqual([]);
    expect(errors([{ markup: { $field: 'text' }, format: 'html' }])).toEqual([]);
    expect(errors([{ markup: 12, format: 'bb-code' }])).toEqual([]);
    expect(
      parseComponent(component([{ markup: { $field: 'text' }, format: 'html' }])).ok,
    ).toBe(true);
  });

  it('mixes with fixed runs, a runs table and a markdown item', () => {
    const table = { field: 'pieces', template: { text: { $field: 'text' } } };
    expect(
      errors([
        { text: 'a ' },
        { markup: 'x', format: 'html' },
        table,
        { markdown: 'c' },
        { markup: 'y', format: 'html' },
      ]),
    ).toEqual([]);
  });

  it('format is required', () => {
    expect(errors([{ markup: 'x' }])).toEqual([`${AT}.format: required field`]);
  });

  it('format is a literal id: an expression, a number or a bad id is refused', () => {
    expect(errors([{ markup: 'x', format: { $field: 'f' } }])).toHaveLength(1);
    expect(errors([{ markup: 'x', format: 3 }])).toHaveLength(1);
    expect(errors([{ markup: 'x', format: 'Bad Id' }])).toHaveLength(1);
    expect(errors([{ markup: 'x', format: '' }])).toHaveLength(1);
    expect(errors([{ markup: 'x', format: { $field: 'f' } }])[0]).toContain(
      `${AT}.format`,
    );
  });

  it('markup must be a text, a number or an expression', () => {
    expect(errors([{ markup: ['x'], format: 'html' }])).toHaveLength(1);
    expect(errors([{ markup: ['x'], format: 'html' }])[0]).toContain(`${AT}.markup`);
  });

  it('any other key at the item is an unknown key at its path', () => {
    expect(errors([{ markup: 'x', format: 'html', text: 'y' }])).toEqual([
      `${AT}.text: unknown key: text`,
    ]);
    expect(errors([{ markup: 'x', format: 'html', weight: 700 }])).toEqual([
      `${AT}.weight: unknown key: weight`,
    ]);
  });

  it('is valid inside the template of a repeat', () => {
    expect(
      validateComponent(repeated([{ markup: { $field: 'text' }, format: 'html' }])),
    ).toEqual([]);
  });

  it('before formatVersion 4 the runs are refused with the version message', () => {
    expect(errors([{ markup: 'x', format: 'html' }], 3)).toEqual([
      'template.children[0].runs: only allowed with formatVersion 4',
    ]);
  });

  it('as the template of a runs table (or a branch of it) it is not a run', () => {
    const table = (template: unknown) => ({ field: 'pieces', template });
    expect(errors([table({ markup: 'x', format: 'html' })])).toEqual([
      `${AT}.template: markup is not a run: use it in runs`,
    ]);
    expect(
      errors([
        table({
          $switch: 'kind',
          cases: { a: { markup: 'x', format: 'html' }, b: { text: 'y' } },
        }),
      ]),
    ).toEqual([`${AT}.template.cases.a: markup is not a run: use it in runs`]);
  });

  it('resolvedInlineFormats is refused in the file', () => {
    const raw = { ...component([{ text: 'a' }]), resolvedInlineFormats: [HTML] };
    const parsed = parseComponent(raw);
    expect(parsed.ok).toBe(false);
    expect(validateComponent(raw)).toEqual([
      'resolvedInlineFormats: unknown key: resolvedInlineFormats',
    ]);
  });

  it('a field the item cites counts as used', () => {
    const parsed = parseComponent(
      component([{ markup: { $field: 'text' }, format: 'html' }]),
    );
    expect(parsed.ok).toBe(true);
  });
});

describe('markup: attribute edge cases', () => {
  const format: SpecInlineFormat = {
    id: 'f',
    tags: {
      a: { style: { color: { $field: 'constructor' }, size: { $field: 'dataId' } } },
    },
  };
  it('an attribute named like an inherited member is an attribute', () => {
    expect(pairs('<a constructor=x>y</a>', 'f', [format])).toEqual([
      ['y', { color: 'x', size: null }],
    ]);
    expect(pairs('<a>y</a>', 'f', [format])).toEqual([
      ['y', { color: null, size: null }],
    ]);
  });

  it('a cited name is matched against the lowercased attribute names', () => {
    expect(pairs('<a dataId=7>y</a>', 'f', [format])[0]![1]).toMatchObject({ size: '7' });
  });

  it('spaces around = are allowed', () => {
    expect(pairs('<font color = "red">x</font>')).toEqual([['x', { color: 'red' }]]);
  });
});
