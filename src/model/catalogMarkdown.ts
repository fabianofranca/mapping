import {
  inlinesToText,
  parseInlines,
  parseMarkdown,
  type MarkdownBlock,
  type MarkdownInline,
  type MarkdownListItem,
} from './markdown';

// The reader of the Catalog documents (the type's document, the free section and the library
// documents): `parseMarkdown` plus a front matter, GitHub callouts, do and don't pairs, key
// numbers (a ```facts block), a read-only checklist and link cards. Pure: no browser API, no
// dependency, never throws. `parseMarkdown` stays as it is for its other readers; this module
// reads the front matter itself and then post-processes the blocks it returns.

// ------------------------------------------------------------------ kinds and limits
// Exported so that the `validate_library` lint (`catalogMarkdownLint.ts`) reads the same
// kinds and limits and never disagrees with the reader.

/** The callout kinds, in the order of the page; the marker is `[!KIND]` in any case. */
export const CALLOUT_KINDS = [
  'note',
  'tip',
  'important',
  'warning',
  'caution',
  'do',
  'dont',
] as const;
export type CalloutKind = (typeof CALLOUT_KINDS)[number];

/** The front matter keys the page reads; any other key is ignored. */
export const FRONT_MATTER_KEYS = ['tags', 'status', 'updated'] as const;
/** The closing `---` is at most this many lines after the opening one. */
export const FRONT_MATTER_MAX_LINES = 40;
export const FRONT_MATTER_MAX_TAGS = 12;
/** Length of one tag, of the status and of the date. */
export const FRONT_MATTER_MAX_LENGTH = 40;

/** The language of the code block that holds the key numbers. */
export const FACTS_LANG = 'facts';
/** More cards than this and the block stays a code block. */
export const FACTS_MAX_ITEMS = 24;

// ------------------------------------------------------------------------------ types

export interface CatalogFrontMatter {
  readonly tags: readonly string[];
  readonly status: string | null;
  /** The date, as written. */
  readonly updated: string | null;
}

export interface CatalogCallout {
  readonly type: 'callout';
  readonly kind: CalloutKind;
  readonly children: readonly MarkdownBlock[];
}

export interface CatalogCalloutPair {
  readonly type: 'calloutPair';
  /** A `do` and a `dont` callout, in the order written. */
  readonly items: readonly [CatalogCallout, CatalogCallout];
}

export interface CatalogFact {
  readonly label: readonly MarkdownInline[];
  readonly value: readonly MarkdownInline[];
  readonly hint?: readonly MarkdownInline[];
}

export interface CatalogFacts {
  readonly type: 'facts';
  readonly items: readonly CatalogFact[];
}

export interface CatalogLinkCard {
  readonly href: string;
  readonly kind: 'mapping' | 'external';
  readonly label: string;
  /** The host of an `external` link. */
  readonly host?: string;
}

export interface CatalogLinkCards {
  readonly type: 'linkCards';
  readonly items: readonly CatalogLinkCard[];
}

export type CatalogBlock =
  MarkdownBlock | CatalogCallout | CatalogCalloutPair | CatalogFacts | CatalogLinkCards;

export interface CatalogMarkdown {
  readonly front: CatalogFrontMatter | null;
  readonly blocks: readonly CatalogBlock[];
}

// ------------------------------------------------------------------------ front matter

interface FrontSplit {
  readonly front: CatalogFrontMatter | null;
  readonly rest: string;
}

/** A `key: value` line of the front matter. */
export const FRONT_PAIR = /^([^:\s][^:]*):(.*)$/;

/**
 * Whether the lines between two `---` markers are front matter: at least one is a `key: value`
 * line, or all are blank. Anything else (`---`, a paragraph, `---`) is a thematic break around
 * text and stays in the body. Shared with the lint so the two never disagree.
 */
export function looksLikeFrontMatter(lines: readonly string[]): boolean {
  let blank = true;
  for (const line of lines) {
    if (FRONT_PAIR.test(line)) return true;
    if (line.trim() !== '') blank = false;
  }
  return blank;
}

/**
 * The lines between the markers and the text after the closing one, or `null` when there is
 * no front matter: the first line is not exactly `---`, no other line that is exactly `---`
 * comes within the next `FRONT_MATTER_MAX_LINES` lines, or the lines between them hold text but
 * no `key: value` line. Reads only those lines.
 */
function frontMatterLines(text: string): { lines: string[]; rest: string } | null {
  if (!text.startsWith('---\n')) return null;
  const lines: string[] = [];
  let pos = 4;
  for (let n = 1; n <= FRONT_MATTER_MAX_LINES; n++) {
    const nl = text.indexOf('\n', pos);
    const line = text.slice(pos, nl < 0 ? text.length : nl);
    if (line === '---') {
      if (!looksLikeFrontMatter(lines)) return null;
      return { lines, rest: nl < 0 ? '' : text.slice(nl + 1) };
    }
    if (nl < 0) return null;
    lines.push(line);
    pos = nl + 1;
  }
  return null;
}

function fitsLength(value: string): boolean {
  return value !== '' && value.length <= FRONT_MATTER_MAX_LENGTH;
}

/** `[a, b]` or `a, b`: the distinct non-empty tags that fit, at most `FRONT_MATTER_MAX_TAGS`. */
function readTags(value: string): string[] {
  const inner = value.startsWith('[') && value.endsWith(']') ? value.slice(1, -1) : value;
  const tags: string[] = [];
  for (const part of inner.split(',')) {
    const tag = part.trim();
    if (!fitsLength(tag) || tags.includes(tag)) continue;
    tags.push(tag);
    if (tags.length === FRONT_MATTER_MAX_TAGS) break;
  }
  return tags;
}

/** One text of up to `FRONT_MATTER_MAX_LENGTH` characters, or `null`. */
function readText(value: string): string | null {
  return fitsLength(value) ? value : null;
}

function readFront(lines: readonly string[]): CatalogFrontMatter | null {
  let tags: string[] = [];
  let status: string | null = null;
  let updated: string | null = null;
  for (const line of lines) {
    const pair = FRONT_PAIR.exec(line);
    if (!pair) continue;
    const key = (pair[1] as string).trim();
    const value = (pair[2] as string).trim();
    if (key === 'tags') tags = readTags(value);
    else if (key === 'status') status = readText(value);
    else if (key === 'updated') updated = readText(value);
  }
  return tags.length === 0 && status === null && updated === null
    ? null
    : { tags, status, updated };
}

function splitFrontMatter(text: string): FrontSplit {
  const found = frontMatterLines(text);
  if (!found) return { front: null, rest: text };
  return { front: readFront(found.lines), rest: found.rest };
}

// ---------------------------------------------------------------------------- callouts

const CALLOUT_MARKER = /^\[!([A-Za-z]+)\]/;

function calloutKind(word: string): CalloutKind | null {
  const kind = word.toLowerCase();
  return (CALLOUT_KINDS as readonly string[]).includes(kind)
    ? (kind as CalloutKind)
    : null;
}

/**
 * The kind and the inlines left once the marker leaves the first paragraph. The marker counts
 * only when it is followed by the end of the paragraph or by a space.
 */
function readMarker(
  inlines: readonly MarkdownInline[],
): { kind: CalloutKind; rest: MarkdownInline[] } | null {
  const first = inlines[0];
  if (first?.type !== 'text') return null;
  const marker = CALLOUT_MARKER.exec(first.text);
  const kind = marker ? calloutKind(marker[1] as string) : null;
  if (!marker || !kind) return null;
  const after = first.text.slice(marker[0].length);
  const endsHere = after === '' && inlines.length === 1;
  if (!endsHere && !/^\s/.test(after)) return null;
  const text = after.trimStart();
  const tail = inlines.slice(1);
  return { kind, rest: text === '' ? tail : [{ type: 'text', text }, ...tail] };
}

/** A top-level quote whose first paragraph starts with a known `[!KIND]` marker. */
function readCallout(quote: {
  readonly children: readonly MarkdownBlock[];
}): CatalogCallout | null {
  const [head, ...others] = quote.children;
  if (head?.type !== 'paragraph') return null;
  const read = readMarker(head.inlines);
  if (!read) return null;
  const first: MarkdownBlock[] =
    read.rest.length > 0 ? [{ type: 'paragraph', inlines: read.rest }] : [];
  return {
    type: 'callout',
    kind: read.kind,
    children: markChecklist([...first, ...others]),
  };
}

function isCallout(block: CatalogBlock | undefined): block is CatalogCallout {
  return block?.type === 'callout';
}

/** A `do` callout right before a `dont` one, or the other way round, becomes one pair. */
function pairCallouts(blocks: readonly CatalogBlock[]): CatalogBlock[] {
  const out: CatalogBlock[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const a = blocks[i];
    const b = blocks[i + 1];
    const opposed =
      isCallout(a) &&
      isCallout(b) &&
      (a.kind === 'do' || a.kind === 'dont') &&
      (b.kind === 'do' || b.kind === 'dont') &&
      a.kind !== b.kind;
    if (opposed) {
      out.push({ type: 'calloutPair', items: [a, b] });
      i++;
    } else out.push(a as CatalogBlock);
  }
  return out;
}

// -------------------------------------------------------------------------- checklist

const TASK_MARKER = /^\[( |x|X)\](?:\s+|$)/;

/** `[ ] `, `[x] ` or `[X] ` at the start of the item: its state and the inlines left. */
function readTask(
  inlines: readonly MarkdownInline[],
): { checked: boolean; inlines: MarkdownInline[] } | null {
  const first = inlines[0];
  if (first?.type !== 'text') return null;
  const marker = TASK_MARKER.exec(first.text);
  if (!marker) return null;
  const text = first.text.slice(marker[0].length);
  const tail = inlines.slice(1);
  return {
    checked: marker[1] !== ' ',
    inlines: text === '' ? tail : [{ type: 'text', text }, ...tail],
  };
}

function markItem(item: MarkdownListItem): MarkdownListItem {
  const children = markChecklist(item.children);
  const task = readTask(item.inlines);
  return task
    ? { inlines: task.inlines, children, checked: task.checked }
    : { inlines: item.inlines, children };
}

function markBlock(block: MarkdownBlock): MarkdownBlock {
  if (block.type === 'quote')
    return { ...block, children: markChecklist(block.children) };
  if (block.type === 'list') return { ...block, items: block.items.map(markItem) };
  return block;
}

/** The checklist of the lists at every depth, inside quotes and callouts too. */
function markChecklist(blocks: readonly MarkdownBlock[]): MarkdownBlock[] {
  return blocks.map(markBlock);
}

// ------------------------------------------------------------------------------ facts

/** The cells of a facts line, split on `|` (`\|` is a literal `|`) and trimmed. */
export function splitFactsCells(line: string): string[] {
  const cells: string[] = [];
  let cell = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i] as string;
    if (c === '\\' && line[i + 1] === '|') {
      cell += '|';
      i++;
    } else if (c === '|') {
      cells.push(cell.trim());
      cell = '';
    } else cell += c;
  }
  cells.push(cell.trim());
  return cells;
}

function readFact(line: string): CatalogFact | null {
  const cells = splitFactsCells(line);
  if (cells.length < 2 || cells.length > 3) return null;
  const [label, value, hint] = cells as [string, string, string | undefined];
  if (label === '' || value === '') return null;
  const fact = { label: parseInlines(label), value: parseInlines(value) };
  return hint ? { ...fact, hint: parseInlines(hint) } : fact;
}

/** A ```facts code block, or `null` (it stays a code block, so the mistake shows). */
function readFacts(code: {
  readonly lang: string;
  readonly text: string;
}): CatalogFacts | null {
  if (code.lang.toLowerCase() !== FACTS_LANG) return null;
  const lines = code.text.split('\n').filter((line) => line.trim() !== '');
  if (lines.length === 0 || lines.length > FACTS_MAX_ITEMS) return null;
  const items: CatalogFact[] = [];
  for (const line of lines) {
    const fact = readFact(line);
    if (!fact) return null;
    items.push(fact);
  }
  return { type: 'facts', items };
}

// ------------------------------------------------------------------------- link cards

/** The host of an `https://` link, with no user info and no port. */
function hostOf(href: string): string | undefined {
  const authority = /^https?:\/\/([^/?#]*)/.exec(href)?.[1] ?? '';
  const host = authority.slice(authority.lastIndexOf('@') + 1);
  const bare = host.replace(/^(\[[^\]]*\]|[^:]*):\d*$/, '$1');
  return bare === '' ? undefined : bare;
}

/**
 * An item that is exactly one `mapping://` or `https://` link, with white space around. A task
 * item (`[x] [a](url)`) never matches: its marker text is still there when this runs.
 */
function readLinkCard(item: MarkdownListItem): CatalogLinkCard | null {
  if (item.children.length > 0) return null;
  const parts = item.inlines.filter((n) => n.type !== 'text' || n.text.trim() !== '');
  const link = parts.length === 1 ? parts[0] : undefined;
  if (link?.type !== 'link' || link.kind === 'anchor') return null;
  const label = inlinesToText(link.children).trim();
  if (label === '') return null;
  if (link.kind === 'mapping') return { href: link.href, kind: 'mapping', label };
  const host = hostOf(link.href);
  return host === undefined
    ? { href: link.href, kind: 'external', label }
    : { href: link.href, kind: 'external', label, host };
}

/** A list whose every item is one link, or `null` (it stays a list). */
function readLinkCards(list: {
  readonly items: readonly MarkdownListItem[];
}): CatalogLinkCards | null {
  const items: CatalogLinkCard[] = [];
  for (const item of list.items) {
    const card = readLinkCard(item);
    if (!card) return null;
    items.push(card);
  }
  return items.length > 0 ? { type: 'linkCards', items } : null;
}

// ----------------------------------------------------------------------------- entry

/** A top-level block: the blocks of decisions 8, 9 and 11 apply here and nowhere deeper. */
function readTopBlock(block: MarkdownBlock): CatalogBlock {
  switch (block.type) {
    case 'quote':
      return readCallout(block) ?? markBlock(block);
    case 'code':
      return readFacts(block) ?? block;
    case 'list':
      return readLinkCards(block) ?? markBlock(block);
    default:
      return block;
  }
}

/**
 * Reads a Catalog document: the optional front matter and the blocks, with the callouts, the
 * do and don't pairs, the key numbers, the checklist and the link cards. Never throws.
 */
export function parseCatalogMarkdown(text: string): CatalogMarkdown {
  const source = String(text)
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n');
  try {
    const { front, rest } = splitFrontMatter(source);
    return { front, blocks: pairCallouts(parseMarkdown(rest).map(readTopBlock)) };
  } catch {
    return { front: null, blocks: parseMarkdown(source) };
  }
}
