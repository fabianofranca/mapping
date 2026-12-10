/**
 * The `markdown` run item (`formatVersion` 4): restricted markdown turned into the runs a library
 * would write by hand. `expandRepeats` calls it where it expands the runs tables, so the engine, the
 * canvas, the MCP image, the viewer and the measurement only ever see literal runs.
 *
 * It reads the text with `parseMarkdown(text, { lineBreaks: true })` and writes:
 * - paragraphs (and every other block) separated by one empty line (`\n\n`), a single line break kept;
 * - a list item as one line prefixed `• ` (unordered) or `<n>. ` (ordered), two non-breaking spaces of indent
 *   per nested level and no hanging indent;
 * - headings, quotes and tables as plain lines of their inline text (a table row is one line, its cells
 *   joined with ` | `), a fenced code block as one `code` run per line;
 * - a link as its label with the `link` style (not clickable), raw HTML as text.
 *
 * Bold, italic, code and a link label take the style of `strong`, `em`, `code` and `link`; nested
 * marks merge, the inner one over the outer one. Pure: no DOM and no new dependency.
 */
import {
  parseMarkdown,
  type MarkdownBlock,
  type MarkdownInline,
  type MarkdownListItem,
} from '../markdown';
import type { MarkdownRunTemplate, TextRunText } from './componentFormat';
import { MENTION_RE } from '../mentionGrammar';
import { isEmailAddress } from '../personValue';
import type { MentionFace } from '../mentions';
import { nameInitials, normalizeEmail } from '../threadUsers';

/** The style objects of a `markdown` item: any text-run key but `text`, each literal or an expression. */
export type MarkdownRunStyles = Pick<
  MarkdownRunTemplate,
  'strong' | 'em' | 'code' | 'link'
>;

type Style = Readonly<Record<string, unknown>>;

/** The four styles with the defaults of the format under what the item declares. */
interface ResolvedStyles {
  readonly strong: Style;
  readonly em: Style;
  readonly code: Style;
  readonly link: Style;
}

function resolveStyles(
  given: MarkdownRunStyles,
  codeFamily: TextRunText['family'],
): ResolvedStyles {
  return {
    strong: { weight: 700, ...given.strong },
    em: { italic: true, ...given.em },
    code: { family: codeFamily, ...given.code },
    link: { decoration: 'underline', ...given.link },
  };
}

/** Collects the runs, joining neighbors that have the same style (the engine lays them out as one text). */
/**
 * One level of list indent: two NO-BREAK spaces. The layout drops the ordinary spaces at the start
 * of a line (as CSS does), so an indent made of them would never show; a no-break space is a letter
 * to the breaker and keeps its width.
 */
const INDENT = '\u00a0\u00a0';

/** A code line's leading spaces (a tab is four) as no-break spaces, for the same reason. */
const keepIndent = (line: string): string =>
  line.replace(/^[ \t]+/, (lead) => lead.replace(/\t/g, '    ').replace(/ /g, '\u00a0'));

/** The faces of a note's mentions by normalized email (the rows of the reserved `$mentionFaces` values). */
export type MentionFaces = ReadonlyMap<string, MentionFace>;

// A mention is cut out of the text before the inline parse, so its email never starts emphasis: it becomes
// a placeholder of private-use characters around its index, and goes back to `@[email]` inside code.
const OPEN = '\uE000';
const CLOSE = '\uE001';
const PLACEHOLDER = new RegExp(`${OPEN}(\\d+)${CLOSE}`, 'g');

/**
 * The mention grammar, also after the opening mark of emphasis or a link label (`**@[a@b.c]**`), where the markdown
 * reader would give the mention its own text node. Not after a parenthesis: there the reader keeps one text node,
 * `extractMessageMentions` finds no mention, and `$mentionFaces` would lack its face.
 */
const HIDE_RE = new RegExp(
  MENTION_RE.source.replace('(?<![^\\s])', '(?<![^\\s*_\\[])'),
  'g',
);

/** The text with each mention swapped for a placeholder, and the mentions' emails and source text by index. */
function hideMentions(text: string): {
  text: string;
  emails: string[];
  sources: string[];
} {
  const clean = text.replace(/[\uE000\uE001]/g, '');
  const emails: string[] = [];
  const sources: string[] = [];
  let out = '';
  let at = 0;
  for (const match of clean.matchAll(HIDE_RE)) {
    const email = match[1] ?? '';
    if (!isEmailAddress(email)) continue;
    out += `${clean.slice(at, match.index)}${OPEN}${emails.length}${CLOSE}`;
    emails.push(email);
    sources.push(match[0]);
    at = match.index + match[0].length;
  }
  return { text: out + clean.slice(at), emails, sources };
}

/** The face of an email `$mentionFaces` lacks (it never does: the drawing values list every mention). */
const missingFace = (email: string): MentionFace => ({
  email,
  name: email,
  initials: nameInitials(email),
  color: 'blue',
  person: '',
  photo: '',
});

class RunWriter {
  readonly runs: TextRunText[] = [];
  private lastStyle = '';

  push(text: string, style: Style): void {
    if (text === '') return;
    const key = JSON.stringify(style);
    const last = this.runs[this.runs.length - 1];
    if (last !== undefined && key === this.lastStyle && typeof last.text === 'string') {
      this.runs[this.runs.length - 1] = { ...last, text: last.text + text };
      return;
    }
    // `text` goes last: a style can never replace the words.
    this.runs.push({ ...style, text } as unknown as TextRunText);
    this.lastStyle = key;
  }

  /** A mention chip: always a run of its own, never joined to a neighbor. */
  chip(name: string, style: Style): void {
    this.runs.push({ ...style, text: name } as unknown as TextRunText);
    this.lastStyle = '';
  }
}

const NONE: Style = {};

class MarkdownWriter {
  constructor(
    private readonly out: RunWriter,
    private readonly styles: ResolvedStyles,
    private readonly mentions?: {
      emails: string[];
      sources: string[];
      faces: MentionFaces;
    },
  ) {}

  /** Code is text as written: the placeholders go back to `@[email]`. */
  private restore(text: string): string {
    const m = this.mentions;
    return m === undefined
      ? text
      : text.replace(PLACEHOLDER, (_, i: string) => m.sources[Number(i)] ?? '');
  }

  /** A text node: the words, and one chip run for each placeholder. */
  private text(text: string, style: Style): void {
    const m = this.mentions;
    if (m === undefined) return this.out.push(text, style);
    let at = 0;
    for (const match of text.matchAll(PLACEHOLDER)) {
      this.out.push(text.slice(at, match.index), style);
      at = match.index + match[0].length;
      this.chip(m.emails[Number(match[1])] ?? '', m.faces, style);
    }
    this.out.push(text.slice(at), style);
  }

  private chip(email: string, faces: MentionFaces, style: Style): void {
    const face = faces.get(normalizeEmail(email)) ?? missingFace(email);
    const { initials, color, person, photo } = face;
    this.out.chip(face.name, { ...style, mention: { initials, color, person, photo } });
  }

  inlines(nodes: readonly MarkdownInline[], style: Style): void {
    for (const node of nodes) this.inline(node, style);
  }

  private inline(node: MarkdownInline, style: Style): void {
    switch (node.type) {
      case 'text':
        return this.text(node.text, style);
      case 'code':
        return this.out.push(this.restore(node.text), { ...style, ...this.styles.code });
      case 'break':
        return this.out.push('\n', NONE);
      case 'strong':
        return this.inlines(node.children, { ...style, ...this.styles.strong });
      case 'em':
        return this.inlines(node.children, { ...style, ...this.styles.em });
      case 'link':
        return this.inlines(node.children, { ...style, ...this.styles.link });
    }
  }

  /** The blocks of a document or of a quote: one empty line between them. */
  blocks(blocks: readonly MarkdownBlock[], depth: number): void {
    blocks.forEach((block, i) => {
      if (i > 0) this.out.push('\n\n', NONE);
      this.block(block, depth);
    });
  }

  private block(block: MarkdownBlock, depth: number): void {
    switch (block.type) {
      case 'paragraph':
      case 'heading':
        return this.inlines(block.inlines, NONE);
      case 'quote':
        return this.blocks(block.children, depth);
      case 'list':
        return this.list(block, depth);
      case 'code':
        return this.codeBlock(block.text);
      case 'table':
        return this.table(block);
    }
  }

  private list(list: Extract<MarkdownBlock, { type: 'list' }>, depth: number): void {
    list.items.forEach((item, i) => {
      if (i > 0) this.out.push('\n', NONE);
      this.item(item, list.ordered ? `${i + 1}. ` : '• ', depth);
    });
  }

  private item(item: MarkdownListItem, marker: string, depth: number): void {
    this.out.push(`${INDENT.repeat(depth)}${marker}`, NONE);
    this.inlines(item.inlines, NONE);
    for (const child of item.children) {
      this.out.push('\n', NONE);
      this.block(child, child.type === 'list' ? depth + 1 : depth);
    }
  }

  private codeBlock(text: string): void {
    text.split('\n').forEach((line, i) => {
      if (i > 0) this.out.push('\n', NONE);
      this.out.push(keepIndent(this.restore(line)), this.styles.code);
    });
  }

  private table(table: Extract<MarkdownBlock, { type: 'table' }>): void {
    [table.header, ...table.rows].forEach((row, r) => {
      if (r > 0) this.out.push('\n', NONE);
      row.forEach((cell, c) => {
        if (c > 0) this.out.push(' | ', NONE);
        this.inlines(cell, NONE);
      });
    });
  }
}

/**
 * The runs of a markdown text. `styles` are the item's `strong`, `em`, `code` and `link` objects and
 * `codeFamily` the family of the `code` default (the `font-mono` token). An empty text gives no run.
 * With `faces` (a note's `$mentionFaces`), each `@[email]` outside code becomes one chip run (`mention` set, the
 * person's name as its `text`, the style around it kept); without them a mention stays the text as written.
 */
export function markdownRuns(
  text: string,
  styles: MarkdownRunStyles,
  codeFamily: TextRunText['family'],
  faces?: MentionFaces,
): TextRunText[] {
  const out = new RunWriter();
  const hidden = faces === undefined ? undefined : hideMentions(text);
  new MarkdownWriter(
    out,
    resolveStyles(styles, codeFamily),
    hidden && faces
      ? { emails: hidden.emails, sources: hidden.sources, faces }
      : undefined,
  ).blocks(parseMarkdown(hidden?.text ?? text, { lineBreaks: true }), 0);
  return out.runs;
}
