/**
 * The `markup` run item (`formatVersion` 4; delivery #4300, workstream B, stage #4558): a marked-up text read through
 * an inline format (`inlineFormats` at the specialization root) and turned into the runs a library would write by
 * hand. `expandRepeats` calls it where it expands the runs tables and the `markdown` item, so the engine, the
 * canvas, the MCP image, the viewer and the measurement only ever see literal runs.
 *
 * The syntax (with the format's delimiters, shown here as `<` and `>`): an opening tag `<name attrs>`, a closing tag
 * `</name>` and a self-closing tag `<name attrs/>`; attributes `key="v"`, `key='v'`, `key=v` and a bare `key` (value
 * `"true"`); the BBCode form `[name=v]` gives the attribute `value`. A delimiter sequence that is not a tag is
 * literal text.
 *
 * Styles cascade (the node's base, then each open tag from the outermost to the innermost, the inner winning per key).
 * A closing tag closes the innermost open tag of its name and every tag opened inside it; a closing tag with no match
 * is dropped and the tags still open at the end close there. An unknown tag draws its content in the outer style.
 * Pure: no DOM and no new dependency.
 */
import type { SpecInlineFormat, SpecInlineTag } from '../inlineFormats';
import type { TextRunText, TextRunTemplate } from './componentFormat';

/** The most pieces (text stretches and tags) one item reads; the rest is dropped (`REPEAT_COUNT_LIMIT`). */
export const MARKUP_PIECE_LIMIT = 1000;

/** The most tags open at once; a deeper tag is ignored and its content drawn. */
export const MARKUP_OPEN_TAG_LIMIT = 32;

/** How far a tag may reach from its opening delimiter; a longer one is literal text, without a warning (keeps the reader linear). */
const MAX_TAG_LENGTH = 4096;

type Style = Readonly<Record<string, unknown>>;

/** The parts of a tag that read its attributes: what `ScopeTag` renames. */
export type TagParts = Partial<
  Pick<SpecInlineTag, 'style' | 'before' | 'after' | 'icon'>
>;

/**
 * Gives one tag occurrence its own attribute scope: the parts with their `$field` reads renamed to the occurrence's
 * extra fields (the same scoped copy as a runs-table row), the attribute values registered by the caller.
 */
export type ScopeTag = (
  parts: TagParts,
  attributes: Readonly<Record<string, string>>,
) => TagParts;

/** What the item expands to. */
export interface MarkupResult {
  readonly runs: TextRunTemplate[];
  /** The unknown tag names, in order of appearance, once each. */
  readonly unknownTags: readonly string[];
  /** A limit cut the item (too many pieces, or a tag beyond the open-tag limit). */
  readonly limited: boolean;
}

// ---------------------------------------------------------------------------------------
// The tokenizer
// ---------------------------------------------------------------------------------------

type Token =
  | { readonly kind: 'text'; readonly text: string }
  | {
      readonly kind: 'open';
      readonly name: string;
      readonly attributes: Readonly<Record<string, string>>;
      readonly selfClosing: boolean;
    }
  | { readonly kind: 'close'; readonly name: string };

const NAME_START = /[A-Za-z]/;
const NAME_CHAR = /[A-Za-z0-9_-]/;
const SPACE = /\s/;

const ENTITY = /&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|(amp|lt|gt|quot|apos|nbsp));/g;
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function fromCodePoint(code: number, original: string): string {
  const valid = code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff);
  return valid ? String.fromCodePoint(code) : original;
}

/** Decodes `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;`, `&nbsp;`, `&#<n>;` and `&#x<h>;`; any other `&…;` stays. */
function decodeEntities(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(
    ENTITY,
    (
      whole: string,
      dec: string | undefined,
      hex: string | undefined,
      name: string | undefined,
    ) => {
      if (name !== undefined) return NAMED_ENTITIES[name] ?? whole;
      if (dec !== undefined) return fromCodePoint(Number(dec), whole);
      return fromCodePoint(parseInt(hex ?? '', 16), whole);
    },
  );
}

/** A reader of one tag from its opening delimiter: the position moves as it reads; `undefined` means "not a tag". */
class TagReader {
  at: number;

  constructor(
    private readonly text: string,
    start: number,
    private readonly close: string,
    private readonly limit: number,
  ) {
    this.at = start;
  }

  private skipSpaces(): void {
    while (this.at < this.limit && SPACE.test(this.text.charAt(this.at))) this.at += 1;
  }

  private atClose(): boolean {
    return this.text.startsWith(this.close, this.at);
  }

  private peek(): string {
    return this.at < this.limit ? this.text.charAt(this.at) : '';
  }

  name(): string | undefined {
    if (!NAME_START.test(this.peek())) return undefined;
    const from = this.at;
    while (this.at < this.limit && NAME_CHAR.test(this.text.charAt(this.at)))
      this.at += 1;
    return this.text.slice(from, this.at);
  }

  /** `/` right here (the closing-tag mark) is consumed. */
  slash(): boolean {
    if (this.peek() !== '/') return false;
    this.at += 1;
    return true;
  }

  /** The closing delimiter after optional spaces, consumed; `false` when something else is there. */
  end(): boolean {
    this.skipSpaces();
    if (!this.atClose()) return false;
    this.at += this.close.length;
    return true;
  }

  /** A value after `=`: quoted with `"` or `'`, or bare up to whitespace or the closing delimiter. */
  value(): string | undefined {
    const quote = this.peek();
    if (quote === '"' || quote === "'") {
      const stop = this.text.indexOf(quote, this.at + 1);
      if (stop < 0 || stop >= this.limit) return undefined;
      const value = this.text.slice(this.at + 1, stop);
      this.at = stop + 1;
      return value;
    }
    const from = this.at;
    while (
      this.at < this.limit &&
      !SPACE.test(this.text.charAt(this.at)) &&
      !this.atClose()
    )
      this.at += 1;
    return this.text.slice(from, this.at);
  }

  /** The BBCode form `[name=value]`: the value right after the name, as the attribute `value`. */
  bbcodeValue(): string | undefined | null {
    if (this.peek() !== '=') return null;
    this.at += 1;
    return this.value();
  }

  /** One `key`, `key=value` or bare `key`; `null` at the end of the attributes; `undefined` when it is not a tag. */
  attribute(): [string, string] | null | undefined {
    this.skipSpaces();
    if (this.atClose() || this.peek() === '/') return null;
    const key = this.name();
    if (key === undefined) return undefined;
    this.skipSpaces();
    if (this.peek() !== '=') return [key.toLowerCase(), 'true'];
    this.at += 1;
    this.skipSpaces();
    const value = this.value();
    return value === undefined ? undefined : [key.toLowerCase(), value];
  }
}

/** The attributes of an opening tag up to its closing delimiter; `selfClosing` for `/` before it. */
function readAttributes(
  reader: TagReader,
  attributes: Record<string, string>,
  entities: boolean,
): { selfClosing: boolean } | undefined {
  for (;;) {
    const pair = reader.attribute();
    if (pair === undefined) return undefined;
    if (pair === null) break;
    const [key, value] = pair;
    if (!(key in attributes)) attributes[key] = entities ? decodeEntities(value) : value;
  }
  const selfClosing = reader.slash();
  return reader.end() ? { selfClosing } : undefined;
}

/** The tag that starts at `start` (an opening delimiter) and the position after it, or `undefined` for literal text. */
function readTag(
  text: string,
  start: number,
  open: string,
  close: string,
  entities: boolean,
): { token: Token; next: number } | undefined {
  const reader = new TagReader(
    text,
    start + open.length,
    close,
    Math.min(text.length, start + MAX_TAG_LENGTH),
  );
  const closing = reader.slash();
  const name = reader.name();
  if (name === undefined) return undefined;
  const lower = name.toLowerCase();
  if (closing) {
    return reader.end()
      ? { token: { kind: 'close', name: lower }, next: reader.at }
      : undefined;
  }
  // No prototype: an attribute named `constructor` or `toString` is an attribute, not an inherited member.
  const attributes: Record<string, string> = Object.create(null) as Record<
    string,
    string
  >;
  const bb = reader.bbcodeValue();
  if (bb === undefined) return undefined;
  if (bb !== null) attributes.value = entities ? decodeEntities(bb) : bb;
  const read = readAttributes(reader, attributes, entities);
  if (read === undefined) return undefined;
  return {
    token: { kind: 'open', name: lower, attributes, selfClosing: read.selfClosing },
    next: reader.at,
  };
}

/** The text and tag pieces of the markup, at most `MARKUP_PIECE_LIMIT`; `limited` when the rest was dropped. */
function tokenize(
  text: string,
  format: SpecInlineFormat,
): { tokens: Token[]; limited: boolean } {
  const [open, close] = format.delimiters ?? ['<', '>'];
  const entities = format.entities === true;
  const tokens: Token[] = [];
  let literalFrom = 0;
  let at = 0;
  const flush = (to: number): void => {
    if (to > literalFrom) {
      const raw = text.slice(literalFrom, to);
      tokens.push({ kind: 'text', text: entities ? decodeEntities(raw) : raw });
    }
  };
  while (at < text.length && tokens.length <= MARKUP_PIECE_LIMIT) {
    const next = text.indexOf(open, at);
    if (next < 0) break;
    const tag = readTag(text, next, open, close, entities);
    if (tag === undefined) {
      at = next + open.length;
      continue;
    }
    flush(next);
    tokens.push(tag.token);
    at = tag.next;
    literalFrom = at;
  }
  if (tokens.length <= MARKUP_PIECE_LIMIT) flush(text.length);
  return capPieces(tokens);
}

function capPieces(tokens: Token[]): { tokens: Token[]; limited: boolean } {
  return tokens.length > MARKUP_PIECE_LIMIT
    ? { tokens: tokens.slice(0, MARKUP_PIECE_LIMIT), limited: true }
    : { tokens, limited: false };
}

// ---------------------------------------------------------------------------------------
// The runs
// ---------------------------------------------------------------------------------------

/** Collects the runs, joining neighbors that have the same style and a literal text (the layout reads them as one). */
class RunWriter {
  readonly runs: TextRunTemplate[] = [];
  private lastKey: string | undefined;

  text(text: unknown, style: Style): void {
    if (text === '' || text === undefined || text === null) return;
    const last = this.runs[this.runs.length - 1] as TextRunText | undefined;
    const key = JSON.stringify(style);
    if (
      last !== undefined &&
      typeof text === 'string' &&
      typeof last.text === 'string' &&
      key === this.lastKey
    ) {
      this.runs[this.runs.length - 1] = {
        ...last,
        text: last.text + text,
      } as TextRunText;
      return;
    }
    // `text` goes last: a style can never replace the words.
    this.runs.push({ ...style, text } as unknown as TextRunText);
    this.lastKey = typeof text === 'string' ? key : undefined;
  }

  icon(icon: Record<string, unknown>): void {
    this.runs.push({ ...icon } as unknown as TextRunTemplate);
    this.lastKey = undefined;
  }
}

/** A tag open at this point: what it adds to the cascade and what its closing draws. */
interface OpenTag {
  readonly name: string;
  /** The cascade inside the tag. */
  readonly style: Style;
  /** The text drawn when the tag closes, in the tag's style. */
  readonly after: unknown;
  readonly hide: boolean;
  /** Counts toward `MARKUP_OPEN_TAG_LIMIT` (an ignored tag does not). */
  readonly counted: boolean;
}

const NO_STYLE: Style = {};

function tagParts(tag: SpecInlineTag): TagParts {
  const parts: Record<string, unknown> = {};
  for (const key of ['style', 'before', 'after', 'icon'] as const)
    if (tag[key] !== undefined) parts[key] = tag[key];
  return parts as TagParts;
}

class MarkupWriter {
  readonly out = new RunWriter();
  readonly unknown: string[] = [];
  limited = false;
  private readonly stack: OpenTag[] = [];
  private hidden = 0;
  private counted = 0;

  constructor(
    private readonly format: SpecInlineFormat,
    private readonly scopeTag: ScopeTag,
  ) {}

  private get style(): Style {
    return this.stack[this.stack.length - 1]?.style ?? NO_STYLE;
  }

  private noteUnknown(name: string): void {
    if (this.hidden === 0 && !this.unknown.includes(name)) this.unknown.push(name);
  }

  private push(tag: OpenTag): void {
    this.stack.push(tag);
    if (tag.hide) this.hidden += 1;
    if (tag.counted) this.counted += 1;
  }

  /** Pops the innermost tag, drawing its `after` text in its own style. */
  private pop(): void {
    const tag = this.stack.pop();
    if (tag === undefined) return;
    if (tag.hide) this.hidden -= 1;
    if (tag.counted) this.counted -= 1;
    if (tag.after !== undefined) this.out.text(tag.after, tag.style);
  }

  text(text: string): void {
    if (this.hidden === 0) this.out.text(text, this.style);
  }

  close(name: string): void {
    let at = this.stack.length - 1;
    while (at >= 0 && this.stack[at]?.name !== name) at -= 1;
    if (at < 0) return;
    while (this.stack.length > at) this.pop();
  }

  finish(): void {
    while (this.stack.length > 0) this.pop();
  }

  open(token: Extract<Token, { kind: 'open' }>): void {
    const tag = Object.hasOwn(this.format.tags, token.name)
      ? this.format.tags[token.name]
      : undefined;
    if (tag === undefined) return this.openUnknown(token);
    if (this.hidden > 0) return this.openInert(token);
    if (!token.selfClosing && this.counted >= MARKUP_OPEN_TAG_LIMIT) {
      this.limited = true;
      return this.push({
        name: token.name,
        style: this.style,
        after: undefined,
        hide: false,
        counted: false,
      });
    }
    const parts = this.scopeTag(tagParts(tag), token.attributes);
    if (parts.icon !== undefined) return this.openIcon(token, parts.icon);
    this.openStyled(token, tag, parts);
  }

  /** A tag read inside a hidden one: it matches its closing tag and draws nothing. */
  private openInert(token: Extract<Token, { kind: 'open' }>): void {
    if (token.selfClosing) return;
    this.push({
      name: token.name,
      style: this.style,
      after: undefined,
      hide: false,
      counted: false,
    });
  }

  private openUnknown(token: Extract<Token, { kind: 'open' }>): void {
    this.noteUnknown(token.name);
    if (token.selfClosing) return;
    const counted = this.counted < MARKUP_OPEN_TAG_LIMIT;
    if (!counted) this.limited = true;
    this.push({
      name: token.name,
      style: this.style,
      after: undefined,
      hide: false,
      counted,
    });
  }

  /** An icon tag: the icon run in place of the tag, then (when it has content) the content in the outer style. */
  private openIcon(
    token: Extract<Token, { kind: 'open' }>,
    icon: Record<string, unknown>,
  ): void {
    this.out.icon(icon);
    if (token.selfClosing) return;
    this.push({
      name: token.name,
      style: this.style,
      after: undefined,
      hide: false,
      counted: true,
    });
  }

  private openStyled(
    token: Extract<Token, { kind: 'open' }>,
    tag: SpecInlineTag,
    parts: TagParts,
  ): void {
    const style: Style = { ...this.style, ...parts.style };
    const hide = tag.hide === true;
    if (!hide) this.out.text(parts.before, style);
    if (token.selfClosing) {
      if (!hide) this.out.text(parts.after, style);
      return;
    }
    this.push({
      name: token.name,
      style,
      after: hide ? undefined : parts.after,
      hide,
      counted: true,
    });
  }
}

/**
 * The runs of a marked-up text in `format`. `scopeTag` gives each tag occurrence its attribute scope. An empty text
 * gives no run.
 */
export function markupRuns(
  text: string,
  format: SpecInlineFormat,
  scopeTag: ScopeTag,
): MarkupResult {
  const { tokens, limited } = tokenize(text, format);
  const writer = new MarkupWriter(format, scopeTag);
  for (const token of tokens) {
    if (token.kind === 'text') writer.text(token.text);
    else if (token.kind === 'close') writer.close(token.name);
    else writer.open(token);
  }
  writer.finish();
  return {
    runs: writer.out.runs,
    unknownTags: writer.unknown,
    limited: limited || writer.limited,
  };
}
