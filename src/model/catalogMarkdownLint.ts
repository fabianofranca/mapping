import {
  CALLOUT_KINDS,
  FACTS_LANG,
  FACTS_MAX_ITEMS,
  FRONT_MATTER_KEYS,
  FRONT_MATTER_MAX_LENGTH,
  FRONT_MATTER_MAX_LINES,
  FRONT_MATTER_MAX_TAGS,
  FRONT_PAIR,
  looksLikeFrontMatter,
  splitFactsCells,
} from './catalogMarkdown';

// The line scan behind the `validate_library` warnings for malformed Catalog blocks (decisions
// 13 and 14 of #4355). It reads the kinds and limits `catalogMarkdown.ts` exports, so the lint
// and the reader never disagree: every text that warns renders the fallback (a plain quote or a
// code block), and every block the reader accepts warns nothing. Pure: no browser API, never
// throws. It does not render anything, so it only looks at the lines the reader would read as
// a block: the front matter, a top-level quote's first line and a `facts` fence.

/** A warning of the lint: the 1-based line, the message code (without `model.`) and its parameters. */
export interface CatalogLintWarning {
  readonly line: number;
  readonly code:
    | 'library.mdFrontUnclosed'
    | 'library.mdFrontKey'
    | 'library.mdFrontTags'
    | 'library.mdFrontLength'
    | 'library.mdFrontTagsList'
    | 'library.mdCallout'
    | 'library.mdCalloutSpace'
    | 'library.mdFactsLine'
    | 'library.mdFactsMax'
    | 'library.mdMore';
  readonly params: Readonly<Record<string, string | number>>;
}

/** A file gives at most this many warnings; the next entry says how many more there are. */
export const CATALOG_LINT_MAX_WARNINGS = 20;

type Warn = (
  line: number,
  code: CatalogLintWarning['code'],
  params?: CatalogLintWarning['params'],
) => void;

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)/;
const QUOTE = /^ {0,3}>[ \t]?(.*)$/;
const CALLOUT_ANY = /^\[!([^\]]*)\]/;

// ------------------------------------------------------------------------ front matter

/** The index of the closing `---`, or -1 when none comes within the limit. */
function frontClose(lines: readonly string[]): number {
  for (let n = 1; n <= FRONT_MATTER_MAX_LINES && n < lines.length; n++) {
    if (lines[n] === '---') return n;
  }
  return -1;
}

function lintTags(value: string, line: number, warn: Warn): void {
  const inner = value.startsWith('[') && value.endsWith(']') ? value.slice(1, -1) : value;
  const tags = new Set<string>();
  let tooLong = false;
  for (const part of inner.split(',')) {
    const tag = part.trim();
    if (tag === '') continue;
    if (tag.length > FRONT_MATTER_MAX_LENGTH) tooLong = true;
    tags.add(tag);
  }
  if (tooLong || tags.size > FRONT_MATTER_MAX_TAGS) {
    warn(line, 'library.mdFrontTags', {
      max: FRONT_MATTER_MAX_TAGS,
      length: FRONT_MATTER_MAX_LENGTH,
    });
  }
}

/** A YAML list item (`  - a`): the reader does not read it as a value of the key above. */
const YAML_ITEM = /^\s*-(\s|$)/;

function lintFrontLine(
  text: string,
  next: string | undefined,
  line: number,
  warn: Warn,
): void {
  const pair = FRONT_PAIR.exec(text);
  if (!pair) return;
  const key = (pair[1] as string).trim();
  const value = (pair[2] as string).trim();
  if (key === 'tags' && value === '' && next !== undefined && YAML_ITEM.test(next)) {
    warn(line, 'library.mdFrontTagsList');
  } else if (key === 'tags') lintTags(value, line, warn);
  else if (key === 'status' || key === 'updated') {
    if (value.length > FRONT_MATTER_MAX_LENGTH) {
      warn(line, 'library.mdFrontLength', { length: FRONT_MATTER_MAX_LENGTH });
    }
  } else {
    warn(line, 'library.mdFrontKey', { key, keys: FRONT_MATTER_KEYS.join(', ') });
  }
}

/**
 * Lints the front matter and returns the index of the first body line. Only a first line that is
 * exactly `---` (followed by a line break) opens one; with no closing line it is not front matter
 * and the reader sees the whole text as the body.
 */
function lintFront(lines: readonly string[], warn: Warn): number {
  if (lines[0] !== '---' || lines.length < 2) return 0;
  const close = frontClose(lines);
  if (close < 0) {
    warn(1, 'library.mdFrontUnclosed');
    return 0;
  }
  if (!looksLikeFrontMatter(lines.slice(1, close))) return 0;
  for (let i = 1; i < close; i++) {
    lintFrontLine(
      lines[i] as string,
      i + 1 < close ? lines[i + 1] : undefined,
      i + 1,
      warn,
    );
  }
  return close + 1;
}

// -------------------------------------------------------------------------------- fences

/** The index after the fence that opens at `start`, and the lines inside it. */
function takeFence(
  lines: readonly string[],
  start: number,
  marker: string,
): { body: { text: string; line: number }[]; next: number } {
  const body: { text: string; line: number }[] = [];
  let i = start + 1;
  while (i < lines.length) {
    const t = (lines[i] as string).trim();
    if (t.startsWith(marker) && /^(.)\1*$/.test(t) && t[0] === marker[0]) {
      i++;
      break;
    }
    body.push({ text: lines[i] as string, line: i + 1 });
    i++;
  }
  return { body, next: i };
}

function lintFacts(
  open: number,
  body: readonly { text: string; line: number }[],
  warn: Warn,
): void {
  const facts = body.filter((l) => l.text.trim() !== '');
  if (facts.length > FACTS_MAX_ITEMS) {
    warn(open, 'library.mdFactsMax', { max: FACTS_MAX_ITEMS });
  }
  for (const fact of facts) {
    const cells = splitFactsCells(fact.text);
    const ok =
      cells.length >= 2 && cells.length <= 3 && cells[0] !== '' && cells[1] !== '';
    if (!ok) warn(fact.line, 'library.mdFactsLine');
  }
}

// ------------------------------------------------------------------------------ callouts

function lintCallout(first: string, line: number, warn: Warn): void {
  const marker = CALLOUT_ANY.exec(first);
  if (!marker) return;
  const word = marker[1] as string;
  if ((CALLOUT_KINDS as readonly string[]).includes(word.toLowerCase())) {
    // The reader counts the marker only at the end of the paragraph or before a space.
    const after = first.slice(marker[0].length);
    if (after !== '' && !/^\s/.test(after)) {
      warn(line, 'library.mdCalloutSpace', { kind: `[!${word}]` });
    }
    return;
  }
  warn(line, 'library.mdCallout', {
    kind: `[!${word}]`,
    kinds: CALLOUT_KINDS.map((k) => k.toUpperCase()).join(', '),
  });
}

// ------------------------------------------------------------------------------- entry

function lintBody(lines: readonly string[], from: number, warn: Warn): void {
  let inQuote = false;
  let i = from;
  while (i < lines.length) {
    const text = lines[i] as string;
    const fence = FENCE.exec(text);
    if (fence) {
      const { body, next } = takeFence(lines, i, fence[1] as string);
      if ((fence[2] as string).toLowerCase() === FACTS_LANG) lintFacts(i + 1, body, warn);
      inQuote = false;
      i = next;
      continue;
    }
    const quote = QUOTE.exec(text);
    if (quote && !inQuote) lintCallout(quote[1] as string, i + 1, warn);
    inQuote = quote !== null;
    i++;
  }
}

/**
 * The malformed blocks of a Catalog markdown text, in line order: at most
 * `CATALOG_LINT_MAX_WARNINGS`, then one `library.mdMore` with the count of the rest (line 0).
 */
export function lintCatalogMarkdown(text: string): CatalogLintWarning[] {
  const found: CatalogLintWarning[] = [];
  const warn: Warn = (line, code, params = {}) => {
    found.push({ line, code, params });
  };
  try {
    const source = String(text)
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n');
    const lines = source.split('\n');
    lintBody(lines, lintFront(lines, warn), warn);
  } catch {
    return [];
  }
  found.sort((a, b) => a.line - b.line);
  if (found.length <= CATALOG_LINT_MAX_WARNINGS) return found;
  return [
    ...found.slice(0, CATALOG_LINT_MAX_WARNINGS),
    {
      line: 0,
      code: 'library.mdMore',
      params: { count: found.length - CATALOG_LINT_MAX_WARNINGS },
    },
  ];
}
