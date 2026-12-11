// Reads the git attributes the app cares about (decision 6 of stage #4763): `filter`,
// `working-tree-encoding` and `merge`, from the `.gitattributes` files between the repository root
// and the path's folder plus `.git/info/attributes`, with git's own pattern rules. An operation
// refuses to write or stage a path that has a `filter` (Git LFS included) or a
// `working-tree-encoding`: the app writes and hashes the bytes as they are. `eol`, `text` and
// `core.autocrlf` change nothing for it. Pure: text in, data out.

/** `true` set, `false` unset (`-attr`), a string (`attr=value`), `null` unspecified. */
export type AttrValue = string | true | false | null;

export interface AttrAssign {
  readonly name: string;
  readonly value: AttrValue;
}

export type AttrRule =
  | {
      readonly kind: 'pattern';
      /** The folder of the `.gitattributes` file (`''`: the root). */
      readonly baseDir: string;
      readonly pattern: string;
      /** No slash in the pattern: it matches the basename at any depth. */
      readonly basenameOnly: boolean;
      readonly regex: RegExp;
      readonly attrs: readonly AttrAssign[];
    }
  | {
      readonly kind: 'macro';
      readonly name: string;
      readonly attrs: readonly AttrAssign[];
    };

export interface AttrSource {
  /** The folder of the file (`''`: the root; `.git/info/attributes` is `''` too, and comes last). */
  readonly dir: string;
  readonly rules: readonly AttrRule[];
  /**
   * Whether the file's `[attr]` macro definitions count. git takes them only from the root
   * `.gitattributes` and `.git/info/attributes`; a deeper file's are ignored. Defaults to
   * `dir === ''`.
   */
  readonly macros?: boolean;
}

export interface PathAttributes {
  readonly filter: AttrValue;
  readonly workingTreeEncoding: AttrValue;
  readonly merge: AttrValue;
  /** The line-ending attributes (`text`, `eol`, the legacy `crlf`) and `ident`. */
  readonly text: AttrValue;
  readonly eol: AttrValue;
  readonly crlf: AttrValue;
  readonly ident: AttrValue;
}

const BUILTIN_MACROS: ReadonlyMap<string, readonly AttrAssign[]> = new Map([
  [
    'binary',
    [
      { name: 'diff', value: false },
      { name: 'merge', value: false },
      { name: 'text', value: false },
    ],
  ],
]);

const POSIX_CLASSES: Record<string, string> = {
  alpha: 'a-zA-Z',
  digit: '0-9',
  alnum: 'a-zA-Z0-9',
  upper: 'A-Z',
  lower: 'a-z',
  space: ' \\t\\n\\r\\f\\v',
  blank: ' \\t',
  punct: '!-\\/:-@\\[-`{-~',
  xdigit: '0-9A-Fa-f',
  cntrl: '\\x00-\\x1f\\x7f',
  graph: '!-~',
  print: ' -~',
};

function escapeRegex(c: string): string {
  return c.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&');
}

interface Piece {
  readonly source: string;
  readonly next: number;
}

/** A `[...]` class from the `[` at `from`; `null` when it never closes (nothing matches then). */
function translateClass(p: string, from: number): Piece | null {
  let i = from + 1;
  const negate = p.charAt(i) === '!' || p.charAt(i) === '^';
  if (negate) i++;
  let body = '';
  let first = true;
  while (i < p.length && (first || p.charAt(i) !== ']')) {
    first = false;
    const item = classItem(p, i);
    if (item === null) return null;
    body += item.source;
    i = item.next;
  }
  if (i >= p.length || body === '') return null;
  return { source: `(?!/)[${negate ? '^' : ''}${body}]`, next: i + 1 };
}

/** A character of a class, with its backslash escape. */
function classChar(p: string, i: number): Piece {
  if (p.charAt(i) === '\\' && i + 1 < p.length)
    return { source: p.charAt(i + 1), next: i + 2 };
  return { source: p.charAt(i), next: i + 1 };
}

/** One member of a class: a `[:name:]`, a range or a character. */
function classItem(p: string, i: number): Piece | null {
  if (p.startsWith('[:', i)) {
    const end = p.indexOf(':]', i + 2);
    const named = end === -1 ? undefined : POSIX_CLASSES[p.slice(i + 2, end)];
    return named === undefined ? null : { source: named, next: end + 2 };
  }
  const low = classChar(p, i);
  const isRange =
    p.charAt(low.next) === '-' &&
    low.next + 1 < p.length &&
    p.charAt(low.next + 1) !== ']';
  if (!isRange) return { source: escapeRegex(low.source), next: low.next };
  const high = classChar(p, low.next + 1);
  return {
    source: `${escapeRegex(low.source)}-${escapeRegex(high.source)}`,
    next: high.next,
  };
}

/** `*` and `**` at `i`, in a pattern whose slashes matter. */
function translateStar(p: string, i: number): Piece {
  let end = i;
  while (p.charAt(end) === '*') end++;
  const atStart = i === 0 || p.charAt(i - 1) === '/';
  if (end - i >= 2 && atStart) {
    if (p.charAt(end) === '/') return { source: '(?:.*/)?', next: end + 1 };
    if (end === p.length) return { source: '.*', next: end };
  }
  return { source: '[^/]*', next: end };
}

/** git's `wildmatch` with `WM_PATHNAME` as a regular expression; `null` never matches. */
export function globToRegex(pattern: string): RegExp | null {
  let source = '';
  let i = 0;
  while (i < pattern.length) {
    const c = pattern.charAt(i);
    let piece: Piece | null;
    if (c === '*') piece = translateStar(pattern, i);
    else if (c === '[') piece = translateClass(pattern, i);
    else if (c === '?') piece = { source: '[^/]', next: i + 1 };
    else if (c === '\\' && i + 1 < pattern.length) {
      piece = { source: escapeRegex(pattern.charAt(i + 1)), next: i + 2 };
    } else piece = { source: escapeRegex(c), next: i + 1 };
    if (piece === null) return null;
    source += piece.source;
    i = piece.next;
  }
  return new RegExp(`^${source}$`, 's');
}

const C_ESCAPES: Record<string, number> = {
  n: 10,
  t: 9,
  r: 13,
  a: 7,
  b: 8,
  f: 12,
  v: 11,
};

/** The quoted pattern at `from` (a `"`); `null` when unterminated or malformed. */
function unquote(line: string, from: number): Piece | null {
  const bytes: number[] = [];
  let i = from + 1;
  while (i < line.length) {
    const c = line.charAt(i++);
    if (c === '"') {
      return { source: new TextDecoder().decode(new Uint8Array(bytes)), next: i };
    }
    if (c !== '\\') {
      bytes.push(...new TextEncoder().encode(c));
      continue;
    }
    const escaped = line.charAt(i);
    const octal = /^[0-3][0-7]{2}/.exec(line.slice(i, i + 3));
    if (octal) {
      bytes.push(parseInt(octal[0], 8));
      i += 3;
    } else if (escaped === '\\' || escaped === '"') {
      bytes.push(escaped.charCodeAt(0));
      i++;
    } else if (C_ESCAPES[escaped] !== undefined) {
      bytes.push(C_ESCAPES[escaped] ?? 0);
      i++;
    } else return null;
  }
  return null;
}

/** One `name`, `-name`, `!name` or `name=value`; `null` when the name is not valid. */
function parseAssign(token: string): AttrAssign | null {
  const prefix = token.charAt(0);
  const body = prefix === '-' || prefix === '!' ? token.slice(1) : token;
  const eq = prefix === '-' || prefix === '!' ? -1 : body.indexOf('=');
  const name = eq === -1 ? body : body.slice(0, eq);
  if (!/^[A-Za-z0-9_.][A-Za-z0-9_.-]*$/.test(name)) return null;
  if (prefix === '-') return { name, value: false };
  if (prefix === '!') return { name, value: null };
  return { name, value: eq === -1 ? true : body.slice(eq + 1) };
}

function parseAssigns(tokens: readonly string[]): AttrAssign[] | null {
  const attrs: AttrAssign[] = [];
  for (const token of tokens) {
    const assign = parseAssign(token);
    if (!assign) return null;
    attrs.push(assign);
  }
  return attrs;
}

const WHITESPACE = /[ \t\r\f\v]+/;

function parsePatternRule(
  pattern: string,
  tokens: readonly string[],
  baseDir: string,
): AttrRule | null {
  // Negative patterns are ignored; a pattern for folders only never matches a file.
  if (pattern.startsWith('!') || pattern.endsWith('/')) return null;
  const attrs = parseAssigns(tokens);
  const basenameOnly = !pattern.includes('/');
  const regex = globToRegex(pattern.startsWith('/') ? pattern.slice(1) : pattern);
  if (!attrs || !regex) return null;
  return { kind: 'pattern', baseDir, pattern, basenameOnly, regex, attrs };
}

function parseLine(raw: string, baseDir: string): AttrRule | null {
  const line = raw.replace(/^[ \t\r\f\v]+/, '');
  if (line === '' || line.startsWith('#')) return null;
  let pattern: string;
  let rest: string;
  if (line.startsWith('"')) {
    const quoted = unquote(line, 0);
    if (!quoted) return null;
    pattern = quoted.source;
    rest = line.slice(quoted.next);
  } else {
    const end = line.search(WHITESPACE);
    pattern = end === -1 ? line : line.slice(0, end);
    rest = end === -1 ? '' : line.slice(end);
  }
  const tokens = rest.split(WHITESPACE).filter((t) => t !== '');
  if (pattern.startsWith('[attr]')) {
    const attrs = parseAssigns(tokens);
    const name = pattern.slice('[attr]'.length);
    return attrs && name ? { kind: 'macro', name, attrs } : null;
  }
  return parsePatternRule(pattern, tokens, baseDir);
}

/** Parses a `.gitattributes` file (or `.git/info/attributes`, with `baseDir` `''`). */
export function parseAttributes(text: string, baseDir: string): AttrRule[] {
  const rules: AttrRule[] = [];
  for (const line of text.split('\n')) {
    const rule = parseLine(line, baseDir);
    if (rule) rules.push(rule);
  }
  return rules;
}

function matches(rule: AttrRule & { kind: 'pattern' }, path: string): boolean {
  const prefix = rule.baseDir === '' ? '' : `${rule.baseDir}/`;
  if (!path.startsWith(prefix)) return false;
  const relative = path.slice(prefix.length);
  if (rule.basenameOnly)
    return rule.regex.test(relative.slice(relative.lastIndexOf('/') + 1));
  return rule.regex.test(relative);
}

/** git's `fill_one`: from the last assignment back, the first one to name an attribute wins. */
function fill(
  assigns: readonly AttrAssign[],
  macros: ReadonlyMap<string, readonly AttrAssign[]>,
  filled: Map<string, AttrValue>,
  depth: number,
): void {
  for (let i = assigns.length - 1; i >= 0; i--) {
    const assign = assigns[i];
    if (!assign || filled.has(assign.name)) continue;
    filled.set(assign.name, assign.value);
    const macro =
      assign.value === true && depth < 8 ? macros.get(assign.name) : undefined;
    if (macro) fill(macro, macros, filled, depth + 1);
  }
}

/**
 * The attributes of `path` (relative to the repository root, `/`-separated). `sources` go from the
 * root to the deepest folder, then `.git/info/attributes`, which wins over all; later lines win.
 */
export function attributesFor(
  path: string,
  sources: readonly AttrSource[],
): PathAttributes {
  const macros = new Map(BUILTIN_MACROS);
  const assigns: AttrAssign[] = [];
  for (const source of sources) {
    const defines = source.macros ?? source.dir === '';
    for (const rule of source.rules) {
      if (rule.kind === 'macro') {
        if (defines) macros.set(rule.name, rule.attrs);
      } else if (matches(rule, path)) assigns.push(...rule.attrs);
    }
  }
  const filled = new Map<string, AttrValue>();
  fill(assigns, macros, filled, 0);
  const get = (name: string): AttrValue => filled.get(name) ?? null;
  return {
    filter: get('filter'),
    workingTreeEncoding: get('working-tree-encoding'),
    merge: get('merge'),
    text: get('text'),
    eol: get('eol'),
    crlf: get('crlf'),
    ident: get('ident'),
  };
}

/** The attribute that makes the app refuse to write or stage the path, if any. */
export function refusedAttribute(
  attrs: PathAttributes,
): 'filter' | 'working-tree-encoding' | null {
  if (attrs.filter !== null && attrs.filter !== false) return 'filter';
  if (attrs.workingTreeEncoding !== null && attrs.workingTreeEncoding !== false) {
    return 'working-tree-encoding';
  }
  return null;
}
