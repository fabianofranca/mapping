import { describe, expect, it } from 'vitest';
import {
  CATALOG_LINT_MAX_WARNINGS,
  lintCatalogMarkdown,
  parseCatalogMarkdown,
} from '../../src/model';

const at = (text: string) =>
  lintCatalogMarkdown(text).map((w) => [w.line, w.code] as const);

describe('lintCatalogMarkdown: the rows of decision 14', () => {
  it('front matter with no closing --- within 40 lines', () => {
    const text = [
      '---',
      'tags: [a]',
      ...Array.from({ length: 40 }, () => 'x'),
      '---',
    ].join('\n');
    expect(lintCatalogMarkdown(text)).toEqual([
      { line: 1, code: 'library.mdFrontUnclosed', params: {} },
    ]);
  });

  it('a closing --- on the 40th line after the opening one is still front matter', () => {
    const text = ['---', ...Array.from({ length: 39 }, () => 'status: ok'), '---'].join(
      '\n',
    );
    expect(at(text)).toEqual([]);
  });

  it('an unknown front matter key, at its line', () => {
    const [w] = lintCatalogMarkdown('---\nstatus: beta\nowner: me\n---\n# T');
    expect(w).toEqual({
      line: 3,
      code: 'library.mdFrontKey',
      params: { key: 'owner', keys: 'tags, status, updated' },
    });
  });

  it('more than 12 tags, or a tag over 40 characters', () => {
    const many = Array.from({ length: 13 }, (_, i) => `t${i}`).join(', ');
    expect(at(`---\ntags: [${many}]\n---\n`)).toEqual([[2, 'library.mdFrontTags']]);
    expect(at(`---\ntags: ${'a'.repeat(41)}\n---\n`)).toEqual([
      [2, 'library.mdFrontTags'],
    ]);
    expect(at('---\ntags: a, b\n---\n')).toEqual([]);
  });

  it('a status or updated value over 40 characters', () => {
    expect(at(`---\nstatus: ${'a'.repeat(41)}\n---\n`)).toEqual([
      [2, 'library.mdFrontLength'],
    ]);
    expect(at(`---\nupdated: ${'1'.repeat(41)}\n---\n`)).toEqual([
      [2, 'library.mdFrontLength'],
    ]);
  });

  it("an unknown callout kind, with the marker as written: [!DON'T] on line 7", () => {
    const text = "# T\n\ntext\n\ntext\n\n> [!DON'T]\n> body\n";
    expect(lintCatalogMarkdown(text)).toEqual([
      {
        line: 7,
        code: 'library.mdCallout',
        params: {
          kind: "[!DON'T]",
          kinds: 'NOTE, TIP, IMPORTANT, WARNING, CAUTION, DO, DONT',
        },
      },
    ]);
  });

  it('known kinds in any case, and a marker past the first line, give nothing', () => {
    expect(at('> [!note]\n> a\n\n> [!Dont] x\n')).toEqual([]);
    expect(at('> intro\n> [!BOGUS]\n')).toEqual([]);
  });

  it('a marker glued to the text warns, mirroring the reader (it renders a plain quote)', () => {
    for (const text of [
      '> [!WARNING]Do not use this.',
      '> [!note]**bold** text',
      '> [!TIP]\\\n> x',
    ]) {
      expect(at(text), text).toEqual([[1, 'library.mdCalloutSpace']]);
      expect(parseCatalogMarkdown(text).blocks[0]?.type, text).toBe('quote');
    }
    const [w] = lintCatalogMarkdown('x\n\n> [!WARNING]Do not');
    expect(w).toEqual({
      line: 3,
      code: 'library.mdCalloutSpace',
      params: { kind: '[!WARNING]' },
    });
    // A marker alone on its line, or followed by a space, is a callout and warns nothing.
    for (const text of [
      '> [!WARNING]',
      '> [!WARNING]\n> text',
      '> [!WARNING] text',
      '> [!WARNING]\t text',
    ]) {
      expect(at(text), text).toEqual([]);
      expect(parseCatalogMarkdown(text).blocks[0]?.type, text).toBe('callout');
    }
  });

  it('a YAML-style tags list warns: the reader drops it and wants [a, b]', () => {
    const text = '---\ntags:\n  - a\n  - b\nstatus: beta\n---\nx';
    expect(lintCatalogMarkdown(text)).toEqual([
      { line: 2, code: 'library.mdFrontTagsList', params: {} },
    ]);
    expect(parseCatalogMarkdown(text).front?.tags).toEqual([]);
    expect(at('---\ntags:\n- a\n---\nx')).toEqual([[2, 'library.mdFrontTagsList']]);
    expect(at('---\ntags: [a, b]\nstatus: beta\n---\nx')).toEqual([]);
    expect(at('---\ntags:\nstatus: beta\n---\nx')).toEqual([]);
  });

  it('a facts line with 1 or 4 cells, or an empty label or value', () => {
    const text = '```facts\nonly\nA | 1\n | v\nl | \na | b | c | d\nok | 2 | hint\n```';
    expect(at(text)).toEqual([
      [2, 'library.mdFactsLine'],
      [4, 'library.mdFactsLine'],
      [5, 'library.mdFactsLine'],
      [6, 'library.mdFactsLine'],
    ]);
  });

  it('a facts block with more than 24 lines warns at the opening fence', () => {
    const lines = Array.from({ length: 25 }, (_, i) => `k${i} | v`);
    const text = ['text', '```facts', ...lines, '```'].join('\n');
    expect(lintCatalogMarkdown(text)).toEqual([
      { line: 2, code: 'library.mdFactsMax', params: { max: 24 } },
    ]);
    expect(at(['```facts', ...lines.slice(0, 24), '```'].join('\n'))).toEqual([]);
  });
});

describe('lintCatalogMarkdown: what is not a block', () => {
  it('a [!NOTE] inside a fenced md block gives nothing', () => {
    expect(at('```md\n> [!BOGUS]\n---\nfoo: bar\n```\n')).toEqual([]);
    expect(at('~~~\n> [!BOGUS]\n~~~\n')).toEqual([]);
  });

  it('two --- lines around a paragraph are no front matter and warn nothing', () => {
    expect(at('---\nImportant intro paragraph\n---\nRest')).toEqual([]);
    expect(at('---\n> [!BOGUS]\n---\n')).toEqual([[2, 'library.mdCallout']]);
  });

  it('a ---x first line is no front matter', () => {
    expect(at('---x\nowner: me\n---\n')).toEqual([]);
  });

  it('a text with no block gives nothing', () => {
    expect(at('# Title\n\nSome *text*.\n\n- a\n- b\n')).toEqual([]);
    expect(at('')).toEqual([]);
  });

  it('reads CRLF text and a BOM like the reader', () => {
    expect(at('\uFEFF---\r\nowner: x\r\n---\r\n')).toEqual([[2, 'library.mdFrontKey']]);
  });
});

describe('lintCatalogMarkdown: the cap', () => {
  it('25 malformed facts lines give 20 warnings and "… and <k> more"', () => {
    const lines = Array.from({ length: 25 }, (_, i) => `bad${i}`);
    const out = lintCatalogMarkdown(['```facts', ...lines, '```'].join('\n'));
    // 1 (more than 24 facts) + 25 malformed lines = 26 findings
    expect(out).toHaveLength(CATALOG_LINT_MAX_WARNINGS + 1);
    expect(out.slice(0, 20).every((w) => w.line > 0)).toBe(true);
    expect(out[20]).toEqual({ line: 0, code: 'library.mdMore', params: { count: 6 } });
  });
});

describe('lintCatalogMarkdown agrees with parseCatalogMarkdown', () => {
  const fallback = (text: string) => {
    const { blocks } = parseCatalogMarkdown(text);
    return blocks[0]?.type === 'quote' || blocks[0]?.type === 'code';
  };

  it('every text that warns renders the fallback (a plain quote or code)', () => {
    for (const text of [
      '> [!BOGUS]\n> body',
      '```facts\nonly\n```',
      '```facts\na | b | c | d\n```',
      '```facts\n | v\n```',
      `\`\`\`facts\n${Array.from({ length: 25 }, (_, i) => `k${i} | v`).join('\n')}\n\`\`\``,
    ]) {
      expect(lintCatalogMarkdown(text).length, text).toBeGreaterThan(0);
      expect(fallback(text), text).toBe(true);
    }
    const unclosed = ['---', 'tags: a', ...Array.from({ length: 40 }, () => 'x')].join(
      '\n',
    );
    expect(lintCatalogMarkdown(unclosed)).toHaveLength(1);
    expect(parseCatalogMarkdown(unclosed).front).toBeNull();
  });

  it('every block the reader accepts gives no warning', () => {
    for (const text of [
      '> [!NOTE]\n> body',
      '> [!dont] x',
      '```facts\nA | 1\nB | 2 | hint\n```',
      '---\ntags: [a, b]\nstatus: beta\nupdated: 2026-01-01\n---\n# T',
    ]) {
      expect(lintCatalogMarkdown(text), text).toEqual([]);
      const { front, blocks } = parseCatalogMarkdown(text);
      expect(front !== null || blocks[0]?.type !== 'quote', text).toBe(true);
    }
  });
});
