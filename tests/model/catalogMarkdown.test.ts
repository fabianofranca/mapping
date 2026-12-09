import { describe, expect, it } from 'vitest';
import {
  CALLOUT_KINDS,
  FACTS_MAX_ITEMS,
  FRONT_MATTER_MAX_LENGTH,
  FRONT_MATTER_MAX_LINES,
  FRONT_MATTER_MAX_TAGS,
  inlinesToText,
  parseCatalogMarkdown,
  parseMarkdown,
  type CatalogBlock,
  type MarkdownBlock,
  type MarkdownInline,
} from '../../src/model';

function blocksOf(text: string): readonly CatalogBlock[] {
  return parseCatalogMarkdown(text).blocks;
}

function types(text: string): string[] {
  return blocksOf(text).map((b) => b.type);
}

function frontOf(text: string) {
  return parseCatalogMarkdown(text).front;
}

function calloutOf(text: string) {
  const b = blocksOf(text)[0];
  if (b?.type !== 'callout') throw new Error(`not a callout: ${b?.type}`);
  return b;
}

function textOf(blocks: readonly MarkdownBlock[]): string {
  return blocks
    .map((b) => (b.type === 'paragraph' ? inlinesToText(b.inlines) : `<${b.type}>`))
    .join('|');
}

describe('constants', () => {
  it('exports the kinds and limits that the lint reads', () => {
    expect(CALLOUT_KINDS).toEqual([
      'note',
      'tip',
      'important',
      'warning',
      'caution',
      'do',
      'dont',
    ]);
    expect(FRONT_MATTER_MAX_LINES).toBe(40);
    expect(FRONT_MATTER_MAX_TAGS).toBe(12);
    expect(FRONT_MATTER_MAX_LENGTH).toBe(40);
    expect(FACTS_MAX_ITEMS).toBe(24);
  });
});

describe('front matter', () => {
  it('reads tags as [a, b] and as a, b, plus status and updated', () => {
    const a = frontOf(
      '---\ntags: [a, b]\nstatus: beta\nupdated: 2026-12-05\n---\n\nText',
    );
    expect(a).toEqual({ tags: ['a', 'b'], status: 'beta', updated: '2026-12-05' });
    const b = frontOf('---\ntags: a, b , c\n---\nText');
    expect(b).toEqual({ tags: ['a', 'b', 'c'], status: null, updated: null });
  });

  it('removes the front matter lines from the text', () => {
    const r = parseCatalogMarkdown('---\nstatus: stable\n---\n\nHello');
    expect(textOf(r.blocks as MarkdownBlock[])).toBe('Hello');
  });

  it('accepts a BOM and CRLF line ends', () => {
    const r = parseCatalogMarkdown('\uFEFF---\r\nstatus: stable\r\n---\r\n\r\nHi');
    expect(r.front?.status).toBe('stable');
    expect(textOf(r.blocks as MarkdownBlock[])).toBe('Hi');
  });

  it('keeps at most 12 distinct tags of up to 40 characters', () => {
    const many = Array.from({ length: 15 }, (_, i) => `t${i}`).join(', ');
    expect(frontOf(`---\ntags: ${many}\n---\nx`)?.tags).toEqual(
      Array.from({ length: 12 }, (_, i) => `t${i}`),
    );
    const long = 'x'.repeat(41);
    expect(frontOf(`---\ntags: a, ${long}, b\n---\nx`)?.tags).toEqual(['a', 'b']);
    const exact = 'y'.repeat(40);
    expect(frontOf(`---\ntags: ${exact}\n---\nx`)?.tags).toEqual([exact]);
    expect(frontOf('---\ntags: a, b, a, a\n---\nx')?.tags).toEqual(['a', 'b']);
    expect(frontOf('---\ntags: a, , b,\n---\nx')?.tags).toEqual(['a', 'b']);
  });

  it('drops a status or updated over 40 characters', () => {
    const long = 'z'.repeat(41);
    const f = frontOf(`---\ntags: a\nstatus: ${long}\nupdated: ${long}\n---\nx`);
    expect(f).toEqual({ tags: ['a'], status: null, updated: null });
  });

  it('ignores an unknown key and keeps the known ones', () => {
    const f = frontOf('---\nauthor: me\nstatus: beta\nnot a pair\n---\nx');
    expect(f).toEqual({ tags: [], status: 'beta', updated: null });
  });

  it('reads no front matter without a closing --- within 40 lines', () => {
    const body = Array.from({ length: 45 }, (_, i) => `k${i}: v`).join('\n');
    const text = `---\nstatus: beta\n${body}\n---\nafter`;
    const r = parseCatalogMarkdown(text);
    expect(r.front).toBeNull();
    // The text reads as today: the same blocks `parseMarkdown` gives.
    expect(r.blocks).toEqual(parseMarkdown(text));
  });

  it('closes at the 40th line after the opening and not at the 41st', () => {
    const filler = (n: number): string =>
      Array.from({ length: n }, (_, i) => `k${i}: v`).join('\n');
    // opening at line 0, closing at line 40: 39 lines between.
    expect(frontOf(`---\nstatus: beta\n${filler(38)}\n---\nx`)?.status).toBe('beta');
    // closing at line 41: out of reach.
    expect(frontOf(`---\nstatus: beta\n${filler(39)}\n---\nx`)).toBeNull();
  });

  it('is no front matter when the first line is ---x or has other text before', () => {
    const a = parseCatalogMarkdown('---x\nstatus: beta\n---\nx');
    expect(a.front).toBeNull();
    expect(a.blocks).toEqual(parseMarkdown('---x\nstatus: beta\n---\nx'));
    const b = parseCatalogMarkdown('\n---\nstatus: beta\n---\nx');
    expect(b.front).toBeNull();
    const c = parseCatalogMarkdown('--- \nstatus: beta\n---\nx');
    expect(c.front).toBeNull();
  });

  it('gives front null but still removes the lines when no known key is left', () => {
    const r = parseCatalogMarkdown('---\nauthor: me\nfoo: bar\n---\n\nBody');
    expect(r.front).toBeNull();
    expect(textOf(r.blocks as MarkdownBlock[])).toBe('Body');
    expect(parseCatalogMarkdown('---\n---\nBody').front).toBeNull();
    expect(textOf(parseCatalogMarkdown('---\n---\nBody').blocks as MarkdownBlock[])).toBe(
      'Body',
    );
  });

  it('keeps a paragraph between two --- lines: it is no front matter without a key: value line', () => {
    const text = '---\nImportant intro paragraph\n---\nRest';
    const r = parseCatalogMarkdown(text);
    expect(r.front).toBeNull();
    expect(r.blocks).toEqual(parseMarkdown(text));
    expect(textOf(r.blocks as MarkdownBlock[])).toContain('Important intro paragraph');
  });

  it('shows every value as plain text, never markdown', () => {
    const f = frontOf('---\nstatus: **beta**\ntags: [a](https://x.y)\n---\nx');
    expect(f?.status).toBe('**beta**');
    expect(f?.tags).toEqual(['[a](https://x.y)']);
  });
});

describe('callouts', () => {
  it('reads each of the seven kinds, in any case', () => {
    const markers: [string, string][] = [
      ['NOTE', 'note'],
      ['tip', 'tip'],
      ['Important', 'important'],
      ['WARNING', 'warning'],
      ['caution', 'caution'],
      ['DO', 'do'],
      ['DoNt', 'dont'],
    ];
    for (const [marker, kind] of markers) {
      const c = calloutOf(`> [!${marker}]\n> Some text`);
      expect(c.kind).toBe(kind);
      expect(textOf(c.children)).toBe('Some text');
    }
  });

  it('reads the marker alone on the first line and followed by text', () => {
    const alone = calloutOf('> [!NOTE]\n> Text\n>\n> Second');
    expect(textOf(alone.children)).toBe('Text|Second');
    const inline = calloutOf('> [!NOTE] Text on the same line');
    expect(textOf(inline.children)).toBe('Text on the same line');
  });

  it('removes the marker and drops an emptied paragraph', () => {
    const c = calloutOf('> [!TIP]\n>\n> After');
    expect(c.children).toHaveLength(1);
    expect(textOf(c.children)).toBe('After');
    const empty = calloutOf('> [!TIP]');
    expect(empty.children).toEqual([]);
  });

  it('keeps inline markup that follows the marker', () => {
    const c = calloutOf('> [!NOTE] **bold** text');
    const p = c.children[0];
    if (p?.type !== 'paragraph') throw new Error('no paragraph');
    expect((p.inlines as MarkdownInline[])[0]?.type).toBe('strong');
  });

  it('keeps an unknown kind and a broken marker as a plain quote', () => {
    expect(types('> [!FOO]\n> text')).toEqual(['quote']);
    expect(types('> [!NOTE\n> text')).toEqual(['quote']);
    expect(types('> [!NOTEX] text')).toEqual(['quote']);
    expect(types('> [!NOTE]text')).toEqual(['quote']);
    expect(types('> [!NOTE]`code`')).toEqual(['quote']);
    expect(types('> plain quote')).toEqual(['quote']);
    expect(types('> # Heading\n> [!NOTE]')).toEqual(['quote']);
  });

  it('keeps a callout inside a list or inside another quote as it is', () => {
    expect(types('- item\n  > [!NOTE]\n  > text')).toEqual(['list']);
    const nested = blocksOf('> > [!NOTE]\n> > text')[0];
    expect(nested?.type).toBe('quote');
  });

  it('reads a block after the callout normally', () => {
    expect(types('> [!NOTE]\n> a\n\nParagraph\n\n> [!TIP]\n> b')).toEqual([
      'callout',
      'paragraph',
      'callout',
    ]);
  });
});

describe('do and don’t pairs', () => {
  const doBlock = '> [!DO]\n> good';
  const dontBlock = '> [!DONT]\n> bad';

  function pair(text: string) {
    const b = blocksOf(text)[0];
    if (b?.type !== 'calloutPair') throw new Error(`not a pair: ${b?.type}`);
    return b;
  }

  it('pairs DO then DONT, in the order written', () => {
    const p = pair(`${doBlock}\n\n${dontBlock}`);
    expect(p.items.map((i) => i.kind)).toEqual(['do', 'dont']);
    expect(types(`${doBlock}\n\n${dontBlock}`)).toEqual(['calloutPair']);
  });

  it('pairs DONT then DO, in the order written', () => {
    const p = pair(`${dontBlock}\n\n\n${doBlock}`);
    expect(p.items.map((i) => i.kind)).toEqual(['dont', 'do']);
  });

  it('makes a pair and a single callout of three in a row', () => {
    const text = `${doBlock}\n\n${dontBlock}\n\n${doBlock}`;
    expect(types(text)).toEqual(['calloutPair', 'callout']);
    const text2 = `${dontBlock}\n\n${doBlock}\n\n${dontBlock}`;
    expect(types(text2)).toEqual(['calloutPair', 'callout']);
  });

  it('keeps apart two of the same kind and a paragraph between them', () => {
    expect(types(`${doBlock}\n\n${doBlock}`)).toEqual(['callout', 'callout']);
    expect(types(`${doBlock}\n\nBetween\n\n${dontBlock}`)).toEqual([
      'callout',
      'paragraph',
      'callout',
    ]);
    expect(types(`${doBlock}\n\n> [!NOTE]\n> n\n\n${dontBlock}`)).toEqual([
      'callout',
      'callout',
      'callout',
    ]);
  });

  it('does not pair other kinds', () => {
    expect(types('> [!NOTE]\n> a\n\n> [!TIP]\n> b')).toEqual(['callout', 'callout']);
  });
});

describe('checklist', () => {
  function items(text: string) {
    const b = blocksOf(text)[0];
    if (b?.type !== 'list') throw new Error(`not a list: ${b?.type}`);
    return b.items;
  }

  it('reads [ ], [x] and [X] and removes the marker', () => {
    const it = items('- [ ] todo\n- [x] done\n- [X] done too\n- plain');
    expect(it.map((i) => i.checked)).toEqual([false, true, true, undefined]);
    expect(it.map((i) => inlinesToText(i.inlines))).toEqual([
      'todo',
      'done',
      'done too',
      'plain',
    ]);
  });

  it('works at depth 1 and 3', () => {
    const it = items('- [x] one\n  - [ ] two\n    - [x] three');
    expect(it[0]?.checked).toBe(true);
    const two = it[0]?.children[0];
    if (two?.type !== 'list') throw new Error('no nested list');
    expect(two.items[0]?.checked).toBe(false);
    const three = two.items[0]?.children[0];
    if (three?.type !== 'list') throw new Error('no depth 3');
    expect(three.items[0]?.checked).toBe(true);
    expect(inlinesToText(three.items[0]?.inlines ?? [])).toBe('three');
  });

  it('works inside a callout and inside a plain quote', () => {
    const c = calloutOf('> [!TIP]\n> - [x] a\n> - [ ] b');
    const list = c.children[0];
    if (list?.type !== 'list') throw new Error('no list in the callout');
    expect(list.items.map((i) => i.checked)).toEqual([true, false]);
    const q = blocksOf('> - [x] a')[0];
    if (q?.type !== 'quote') throw new Error('no quote');
    const l = q.children[0];
    if (l?.type !== 'list') throw new Error('no list in the quote');
    expect(l.items[0]?.checked).toBe(true);
  });

  it('works inside each side of a pair', () => {
    const b = blocksOf('> [!DO]\n> - [x] a\n\n> [!DONT]\n> - [ ] b')[0];
    if (b?.type !== 'calloutPair') throw new Error('no pair');
    const l = b.items[1]?.children[0];
    if (l?.type !== 'list') throw new Error('no list');
    expect(l.items[0]?.checked).toBe(false);
  });

  it('gives empty inlines to an item that is only the marker', () => {
    const it = items('- [ ]');
    expect(it).toHaveLength(1);
    expect(it[0]?.checked).toBe(false);
    expect(it[0]?.inlines).toEqual([]);
    expect(items('- [x]')[0]?.checked).toBe(true);
  });

  it('keeps [x](url) as a link item and ignores close look-alikes', () => {
    const it = items('- [x](https://a.b)\n- plain');
    expect(it[0]?.checked).toBeUndefined();
    expect(it[0]?.inlines[0]?.type).toBe('link');
    const odd = items('- [x]text\n- [] none\n- [y] other\n- x [x] mid');
    expect(odd.map((i) => i.checked)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('works for an ordered list too', () => {
    const b = blocksOf('1. [x] first\n2. [ ] second')[0];
    if (b?.type !== 'list') throw new Error('no list');
    expect(b.ordered).toBe(true);
    expect(b.items.map((i) => i.checked)).toEqual([true, false]);
  });
});

describe('facts', () => {
  function facts(text: string) {
    const b = blocksOf(text)[0];
    if (b?.type !== 'facts') throw new Error(`not facts: ${b?.type}`);
    return b;
  }
  const fence = (body: string): string => '```facts\n' + body + '\n```';

  it('reads 2 and 3 cells', () => {
    const f = facts(fence('Height | 40dp\nWidth | 64dp | at least'));
    expect(f.items).toHaveLength(2);
    expect(inlinesToText(f.items[0]?.label ?? [])).toBe('Height');
    expect(inlinesToText(f.items[0]?.value ?? [])).toBe('40dp');
    expect(f.items[0]?.hint).toBeUndefined();
    expect(inlinesToText(f.items[1]?.hint ?? [])).toBe('at least');
  });

  it('reads \\| as a literal and inline code in a value', () => {
    const f = facts(fence('Pipe | a \\| b\nToken | `--space-2` | `8px`'));
    expect(inlinesToText(f.items[0]?.value ?? [])).toBe('a | b');
    expect(f.items[1]?.value[0]?.type).toBe('code');
    expect(f.items[1]?.hint?.[0]?.type).toBe('code');
  });

  it('skips blank lines and an empty hint', () => {
    const f = facts(fence('A | 1\n\n   \nB | 2 |'));
    expect(f.items).toHaveLength(2);
    expect(f.items[1]?.hint).toBeUndefined();
  });

  it('stays a code block with a line of 1 or 4 cells, or an empty label or value', () => {
    for (const body of [
      'Only one',
      'A | 1 | h | extra',
      ' | 1',
      'A | ',
      'Fine | 1\nBroken',
    ]) {
      expect(types(fence(body))).toEqual(['code']);
    }
  });

  it('stays a code block with more than 24 lines and when empty', () => {
    const ok = Array.from({ length: FACTS_MAX_ITEMS }, (_, i) => `L${i} | ${i}`).join(
      '\n',
    );
    expect(facts(fence(ok)).items).toHaveLength(FACTS_MAX_ITEMS);
    expect(types(fence(`${ok}\nL25 | 25`))).toEqual(['code']);
    expect(types('```facts\n```')).toEqual(['code']);
    expect(types(fence('\n  \n'))).toEqual(['code']);
  });

  it('is read only at the top level', () => {
    const c = calloutOf('> [!NOTE]\n> ```facts\n> A | 1\n> ```');
    expect(c.children[0]?.type).toBe('code');
    expect(types('- item\n\n```facts\nA | 1\n```')).toEqual(['list', 'facts']);
  });

  it('leaves other code blocks alone', () => {
    const b = blocksOf('```ts\nA | 1\n```')[0];
    expect(b).toEqual({ type: 'code', lang: 'ts', text: 'A | 1' });
  });
});

describe('link cards', () => {
  function cards(text: string) {
    const b = blocksOf(text)[0];
    if (b?.type !== 'linkCards') throw new Error(`not link cards: ${b?.type}`);
    return b;
  }

  it('reads a list of mapping:// and https:// links', () => {
    const c = cards('- [Chip](mapping://chip)\n- [Material](https://m3.material.io/x)');
    expect(c.items).toEqual([
      { href: 'mapping://chip', kind: 'mapping', label: 'Chip' },
      {
        href: 'https://m3.material.io/x',
        kind: 'external',
        label: 'Material',
        host: 'm3.material.io',
      },
    ]);
  });

  it('reads an ordered list and the host without port, path or user info', () => {
    const c = cards(
      '1. [A](https://user@a.example.com:8080/p?q#h)\n2. [B](http://b.test)',
    );
    expect(c.items.map((i) => i.host)).toEqual(['a.example.com', 'b.test']);
  });

  it('reads the host of a bracketed IPv6 address without the port', () => {
    const c = cards('- [A](https://[::1]:80/x)\n- [B](https://[::1]/y)');
    expect(c.items.map((i) => i.host)).toEqual(['[::1]', '[::1]']);
  });

  it('uses the link text as plain text for the label', () => {
    const c = cards('- [**Bold** `code`](mapping://x)');
    expect(c.items[0]?.label).toBe('Bold code');
  });

  it('stays a list with one plain item, an anchor, extra text or a nested list', () => {
    expect(types('- [A](mapping://a)\n- plain')).toEqual(['list']);
    expect(types('- [A](mapping://a)\n- [B](#anchor)')).toEqual(['list']);
    expect(types('- [A](mapping://a) and more')).toEqual(['list']);
    expect(types('- see [A](mapping://a)')).toEqual(['list']);
    expect(types('- [A](mapping://a)\n  - [B](mapping://b)')).toEqual(['list']);
    expect(types('- [A](mapping://a) [B](mapping://b)')).toEqual(['list']);
    expect(types('- [x] done\n- [ ] todo')).toEqual(['list']);
    expect(types('- [x] [A](mapping://a)\n- [ ] [B](mapping://b)')).toEqual(['list']);
    expect(types('- [A](javascript:alert(1))')).toEqual(['list']);
  });

  it('is read only at the top level', () => {
    const c = calloutOf('> [!NOTE]\n> - [A](mapping://a)');
    expect(c.children[0]?.type).toBe('list');
  });
});

describe('hostile input', () => {
  /** The best of three runs: a cold start or a busy shard must not fail a linear check. */
  function timed(fn: () => unknown): number {
    let best = Infinity;
    for (let run = 0; run < 3; run++) {
      const start = performance.now();
      fn();
      best = Math.min(best, performance.now() - start);
    }
    return best;
  }

  /**
   * Under 200 ms, or within 3 times what `parseMarkdown` takes on the same text, whichever
   * is larger: the coverage run slows every parser alike, and the check is that this layer
   * adds no superlinear work, not how fast the runner is.
   */
  function expectFast(text: string): void {
    const base = timed(() => parseMarkdown(text));
    expect(timed(() => parseCatalogMarkdown(text))).toBeLessThan(Math.max(200, 3 * base));
  }

  /** Every link that is live anywhere in the result. */
  function liveLinks(blocks: readonly CatalogBlock[]): string[] {
    const out: string[] = [];
    const inl = (list: readonly MarkdownInline[]): void => {
      for (const n of list) {
        if (n.type === 'link') {
          out.push(n.href);
          inl(n.children);
        } else if (n.type === 'strong' || n.type === 'em') inl(n.children);
      }
    };
    const walk = (list: readonly CatalogBlock[]): void => {
      for (const b of list) {
        switch (b.type) {
          case 'paragraph':
          case 'heading':
            inl(b.inlines);
            break;
          case 'quote':
          case 'callout':
            walk(b.children);
            break;
          case 'calloutPair':
            for (const i of b.items) walk(i.children);
            break;
          case 'list':
            for (const it of b.items) {
              inl(it.inlines);
              walk(it.children);
            }
            break;
          case 'table':
            for (const c of b.header) inl(c);
            for (const r of b.rows) for (const c of r) inl(c);
            break;
          case 'facts':
            for (const f of b.items) {
              inl(f.label);
              inl(f.value);
              if (f.hint) inl(f.hint);
            }
            break;
          case 'linkCards':
            for (const c of b.items) out.push(c.href);
            break;
          default:
            break;
        }
      }
    };
    walk(blocks);
    return out;
  }

  it('reads a 1 MB document of front-matter-looking lines in under 200 ms', () => {
    const text = '---\n' + 'key: value\n'.repeat(90_000);
    expect(text.length).toBeGreaterThan(900_000);
    expectFast(text);
    const closed = '---\n' + '---\n'.repeat(250_000);
    expectFast(closed);
    const tags = '---\ntags: ' + 'a,'.repeat(400_000) + '\n---\nx';
    expectFast(tags);
    expect(parseCatalogMarkdown(tags).front?.tags.length).toBeLessThanOrEqual(12);
  });

  it('reads 10,000 callout quotes in under 200 ms', () => {
    const text = Array.from({ length: 10_000 }, () => '> [!NOTE]\n> text').join('\n\n');
    expectFast(text);
    expect(blocksOf(text)).toHaveLength(10_000);
    const alternating = Array.from(
      { length: 10_000 },
      (_, i) => `> [!${i % 2 ? 'DO' : 'DONT'}]\n> t`,
    ).join('\n\n');
    expectFast(alternating);
    const joined = '> [!NOTE]\n'.repeat(10_000);
    expectFast(joined);
  });

  it('reads a facts block of 10,000 lines in under 200 ms, as a code block', () => {
    const text = '```facts\n' + 'Label | value | hint\n'.repeat(10_000) + '```';
    expectFast(text);
    expect(types(text)).toEqual(['code']);
  });

  it('keeps javascript:, data: and control-character links as text', () => {
    const text = [
      '[a](javascript:alert(1))',
      '[b](data:text/html,<script>alert(1)</script>)',
      '[c](https://ex.com/\u0001x)',
      '[d](mapping://x\u0007y)',
      '- [e](javascript:alert(2))',
      '- [f](data:image/png;base64,AAAA)',
      '```facts\n[g](javascript:alert(3)) | [h](data:x)\n```',
      '> [!NOTE]\n> [i](javascript:alert(4))',
      '| [j](javascript:alert(5)) |\n| --- |\n| x |',
    ].join('\n\n');
    expect(liveLinks(blocksOf(text))).toEqual([]);
    const rendered = JSON.stringify(blocksOf(text));
    expect(rendered).not.toContain('"kind":"link"');
  });

  it('keeps <script> and <img onerror> as text', () => {
    const text = [
      '<script>alert(1)</script>',
      '<img src=x onerror=alert(1)>',
      '> [!WARNING]\n> <script>alert(2)</script>',
      '```facts\n<img onerror=x> | <script>\n```',
    ].join('\n\n');
    const blocks = blocksOf(text);
    expect(liveLinks(blocks)).toEqual([]);
    const p = blocks[0];
    if (p?.type !== 'paragraph') throw new Error('no paragraph');
    expect(inlinesToText(p.inlines)).toBe('<script>alert(1)</script>');
    const facts = blocks[3];
    if (facts?.type !== 'facts') throw new Error('no facts');
    expect(inlinesToText(facts.items[0]?.label ?? [])).toBe('<img onerror=x>');
  });

  it('never throws on arbitrary text', () => {
    const noise = ['\u0000', '---', '> [!', '```facts', '- [', '|', '\\', '[!NOTE]'];
    let text = '';
    for (let i = 0; i < 2000; i++)
      text += noise[(i * 7 + (i >> 3)) % noise.length] + '\n';
    expect(() => parseCatalogMarkdown(text)).not.toThrow();
    expect(() => parseCatalogMarkdown(undefined as unknown as string)).not.toThrow();
  });
});

describe('the order of the blocks', () => {
  it('reads front, callout, pair, facts, task list and link cards in order', () => {
    const text = [
      '---',
      'tags: [button]',
      'status: stable',
      '---',
      '',
      '> [!WARNING]',
      '> Mind the touch target.',
      '',
      '> [!DO]',
      '> Use one per screen.',
      '',
      '> [!DONT]',
      '> Stack two.',
      '',
      '```facts',
      'Height | 40dp | default',
      '```',
      '',
      '- [x] done',
      '- [ ] todo',
      '',
      'Related:',
      '',
      '- [Chip](mapping://chip)',
      '- [Docs](https://m3.material.io/x)',
    ].join('\n');
    const r = parseCatalogMarkdown(text);
    expect(r.front).toEqual({ tags: ['button'], status: 'stable', updated: null });
    expect(r.blocks.map((b) => b.type)).toEqual([
      'callout',
      'calloutPair',
      'facts',
      'list',
      'paragraph',
      'linkCards',
    ]);
  });
});

describe('parseMarkdown stays as it was', () => {
  const samples = [
    '# Title\n\nParagraph with **bold** and [link](mapping://x).',
    '> [!NOTE]\n> a callout stays a quote for the other readers',
    '- [ ] open\n- [x] done\n- [X] done',
    '```facts\nA | 1\n```',
    '- [A](mapping://a)\n- [B](https://b.test)',
    '---\nstatus: beta\n---\n\nText',
    '| a | b |\n| --- | --- |\n| 1 | 2 |',
    '1. one\n   - nested\n2. two',
  ];

  it('gives no checked and no new block type anywhere', () => {
    for (const s of samples) {
      const json = JSON.stringify(parseMarkdown(s));
      expect(json).not.toContain('checked');
      expect(json).not.toMatch(/"type":"(callout|calloutPair|facts|linkCards)"/);
    }
  });

  it('keeps the text of the markers in the other readers', () => {
    const q = parseMarkdown('> [!NOTE]\n> text')[0];
    if (q?.type !== 'quote') throw new Error('no quote');
    const p = q.children[0];
    if (p?.type !== 'paragraph') throw new Error('no paragraph');
    expect(inlinesToText(p.inlines)).toBe('[!NOTE] text');
    const l = parseMarkdown('- [x] done')[0];
    if (l?.type !== 'list') throw new Error('no list');
    expect(inlinesToText(l.items[0]?.inlines ?? [])).toBe('[x] done');
  });

  it('is what parseCatalogMarkdown reads for a text with no block of its own', () => {
    const plain = [
      '# Title',
      '',
      'Paragraph with **bold** and `code`.',
      '',
      '| a | b |',
      '| --- | --- |',
      '| 1 | 2 |',
      '',
      '- one',
      '- two',
      '',
      '```ts',
      'const a = 1;',
      '```',
    ].join('\n');
    expect(parseCatalogMarkdown(plain)).toEqual({
      front: null,
      blocks: parseMarkdown(plain),
    });
  });
});
