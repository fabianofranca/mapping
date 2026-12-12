// Reads `.git/config` (decision 5 of stage #4763): sections, subsections, quoted values and
// booleans, with git's own syntax. A browser cannot read the global and system config, and the
// `[include]` and `[includeIf]` sections are ignored. Pure: text in, data out.

/** A value: its text, or `null` for a key with no `=` (a boolean true). */
export type ConfigValue = string | null;

export interface GitConfig {
  /** The last value of the key; `undefined` when absent. Sections and keys ignore case, subsections do not. */
  get(section: string, subsection: string | null, key: string): ConfigValue | undefined;
  /** Every value of the key, in file order. */
  getAll(section: string, subsection: string | null, key: string): ConfigValue[];
  has(section: string, subsection: string | null, key: string): boolean;
  /** The last value read as a git boolean; `null` when absent or not a boolean. */
  getBool(section: string, subsection: string | null, key: string): boolean | null;
}

export interface ConfigSettings {
  userName: string | null;
  userEmail: string | null;
  gpgSign: boolean;
  /** `core.filemode`, true when absent. */
  fileMode: boolean;
  /** `core.autocrlf`: `true`, `input` or `false` (absent or not a known value). */
  autocrlf: 'true' | 'input' | 'false';
  /** `core.safecrlf`: `true` makes git refuse a conversion it cannot reverse, `warn` only warns. */
  safecrlf: 'true' | 'warn' | 'false';
  sparseCheckout: boolean;
  bare: boolean;
  logAllRefUpdates: boolean | 'always' | null;
  /** `extensions.refStorage`, `files` when absent. */
  refStorage: string;
  mappingMergeDriver: string | null;
}

const KEY_START = /[A-Za-z]/;
const KEY_CHAR = /[A-Za-z0-9-]/;
const SECTION_CHAR = /[A-Za-z0-9.-]/;
const SPACE = /[ \t\r\f\v]/;
const ESCAPES: Record<string, string> = {
  n: '\n',
  t: '\t',
  b: '\b',
  '\\': '\\',
  '"': '"',
};

interface Parsed<T> {
  readonly value: T;
  readonly next: number;
}

function lineEnd(text: string, from: number): number {
  const end = text.indexOf('\n', from);
  return end === -1 ? text.length : end + 1;
}

function skipBlanks(text: string, from: number): number {
  let i = from;
  while (i < text.length && SPACE.test(text.charAt(i))) i++;
  return i;
}

/** The subsection of a header, from the opening quote on; stops after `]`. */
function parseQuotedSubsection(text: string, from: number): Parsed<string> | null {
  let i = from + 1;
  let out = '';
  while (i < text.length) {
    const c = text.charAt(i++);
    if (c === '\n') return null;
    if (c === '"') {
      i = skipBlanks(text, i);
      return text.charAt(i) === ']' ? { value: out, next: i + 1 } : null;
    }
    if (c === '\\') {
      const escaped = text.charAt(i++);
      if (escaped === '' || escaped === '\n') return null;
      out += escaped;
    } else {
      out += c;
    }
  }
  return null;
}

interface Header {
  readonly section: string;
  readonly subsection: string | null;
}

/** `[section]`, `[section "sub"]` or the deprecated `[section.sub]` (lowercased). `from` is the `[`. */
function parseHeader(text: string, from: number): Parsed<Header> | null {
  let i = from + 1;
  let name = '';
  while (i < text.length && SECTION_CHAR.test(text.charAt(i))) name += text.charAt(i++);
  name = name.toLowerCase();
  if (name === '') return null;
  const dot = name.indexOf('.');
  const section = dot === -1 ? name : name.slice(0, dot);
  const dotted = dot === -1 ? null : name.slice(dot + 1);
  i = skipBlanks(text, i);
  if (text.charAt(i) === ']')
    return { value: { section, subsection: dotted }, next: i + 1 };
  if (text.charAt(i) !== '"' || dotted !== null) return null;
  const sub = parseQuotedSubsection(text, i);
  return sub && { value: { section, subsection: sub.value }, next: sub.next };
}

interface ValueState {
  out: string;
  pendingSpaces: number;
  quote: boolean;
  comment: boolean;
}

/** One character of a value; `false` on an invalid escape. `i` is already past the character. */
function valueEscape(text: string, i: number, state: ValueState): Parsed<null> | null {
  const c = text.charAt(i);
  if (c === '\n') return { value: null, next: i + 1 };
  if (c === '\r' && text.charAt(i + 1) === '\n') return { value: null, next: i + 2 };
  const mapped = ESCAPES[c];
  if (mapped === undefined) return null;
  state.out += mapped;
  return { value: null, next: i + 1 };
}

/** Whitespace outside quotes, a comment and its text: not part of the value (spaces may be kept). */
function skipsValueChar(c: string, state: ValueState): boolean {
  if (state.comment) return true;
  if (state.quote) return false;
  if (SPACE.test(c)) {
    if (state.out !== '') state.pendingSpaces++;
    return true;
  }
  if (c === ';' || c === '#') state.comment = true;
  return state.comment;
}

/** Handles the character `c` that is not a line end; the new index, or `null` on an error. */
function valueStep(text: string, c: string, i: number, state: ValueState): number | null {
  if (skipsValueChar(c, state)) return i;
  state.out += ' '.repeat(state.pendingSpaces);
  state.pendingSpaces = 0;
  if (c === '"') {
    state.quote = !state.quote;
    return i;
  }
  if (c !== '\\') {
    state.out += c;
    return i;
  }
  return valueEscape(text, i, state)?.next ?? null;
}

/** The value after `=`: git's `parse_value`. `null` on an unterminated quote or a bad escape. */
function parseValue(text: string, from: number): Parsed<string> | null {
  const state: ValueState = { out: '', pendingSpaces: 0, quote: false, comment: false };
  let i = from;
  for (;;) {
    const c = text.charAt(i++);
    const crlf = c === '\r' && text.charAt(i) === '\n';
    if (c === '' || c === '\n' || crlf) {
      if (state.quote) return null;
      return { value: state.out, next: crlf ? i + 1 : Math.min(i, text.length) };
    }
    const next = valueStep(text, c, i, state);
    if (next === null) return null;
    i = next;
  }
}

interface Entry {
  readonly key: string;
  readonly value: ConfigValue;
}

/** `key`, `key = value`; `from` is the first character of the key. */
function parseEntry(text: string, from: number): Parsed<Entry> | null {
  if (!KEY_START.test(text.charAt(from))) return null;
  let i = from;
  while (i < text.length && KEY_CHAR.test(text.charAt(i))) i++;
  const key = text.slice(from, i).toLowerCase();
  i = skipBlanks(text, i);
  const c = text.charAt(i);
  if (c === '' || c === '\n') return { value: { key, value: null }, next: i };
  if (c !== '=') return null;
  const value = parseValue(text, i + 1);
  return value && { value: { key, value: value.value }, next: value.next };
}

function storeKey(section: string, subsection: string | null, key: string): string {
  const sub = subsection === null ? 'n' : `s${subsection}`;
  return `${section.toLowerCase()}\0${sub}\0${key.toLowerCase()}`;
}

const IGNORED_SECTIONS = new Set(['include', 'includeif']);

type Values = Map<string, ConfigValue[]>;

/** A header line; a broken one leaves no section, so its keys are skipped. */
function readHeader(text: string, i: number): Parsed<Header | null> {
  const parsed = parseHeader(text, i);
  if (!parsed) return { value: null, next: lineEnd(text, i) };
  return parsed;
}

/** Reads the line at `i` (blanks already skipped); returns the new header and index. */
function readLine(
  text: string,
  i: number,
  header: Header | null,
  values: Values,
): Parsed<Header | null> {
  const c = text.charAt(i);
  if (c === '\n') return { value: header, next: i + 1 };
  if (c === '#' || c === ';') return { value: header, next: lineEnd(text, i) };
  if (c === '[') return readHeader(text, i);
  return { value: header, next: readEntry(text, i, header, values) };
}

/** Reads and stores the `key = value` at `i`; the index after it (the line's end when invalid). */
function readEntry(
  text: string,
  i: number,
  header: Header | null,
  values: Values,
): number {
  if (!header || IGNORED_SECTIONS.has(header.section)) return lineEnd(text, i);
  const entry = parseEntry(text, i);
  if (!entry) return lineEnd(text, i);
  const id = storeKey(header.section, header.subsection, entry.value.key);
  values.set(id, [...(values.get(id) ?? []), entry.value.value]);
  return entry.next;
}

/** Parses the text of a git config file. A line git would refuse is skipped. */
export function parseGitConfig(text: string): GitConfig {
  const values: Values = new Map();
  let header: Header | null = null;
  let i = 0;
  while (i < text.length) {
    const read = readLine(text, skipBlanks(text, i), header, values);
    header = read.value;
    i = read.next;
  }
  const all = (s: string, sub: string | null, k: string): ConfigValue[] =>
    values.get(storeKey(s, sub, k)) ?? [];
  return {
    get: (s, sub, k) => all(s, sub, k).at(-1),
    getAll: all,
    has: (s, sub, k) => all(s, sub, k).length > 0,
    getBool: (s, sub, k) => {
      const list = all(s, sub, k);
      return list.length === 0 ? null : parseBool(list[list.length - 1] ?? null);
    },
  };
}

/** git's `git_parse_maybe_bool`: no value is true, `""` false, words, then integers. */
function parseBool(value: ConfigValue): boolean | null {
  if (value === null) return true;
  const word = value.toLowerCase();
  if (word === '') return false;
  if (word === 'true' || word === 'yes' || word === 'on') return true;
  if (word === 'false' || word === 'no' || word === 'off') return false;
  const integer = /^([+-]?\d+)[kmg]?$/.exec(word);
  return integer ? Number(integer[1]) !== 0 : null;
}

function logAllRefUpdates(config: GitConfig): boolean | 'always' | null {
  const raw = config.get('core', null, 'logAllRefUpdates');
  if (typeof raw === 'string' && raw.toLowerCase() === 'always') return 'always';
  return config.getBool('core', null, 'logAllRefUpdates');
}

function autocrlf(config: GitConfig): 'true' | 'input' | 'false' {
  const raw = config.get('core', null, 'autocrlf');
  if (typeof raw === 'string' && raw.toLowerCase() === 'input') return 'input';
  return config.getBool('core', null, 'autocrlf') === true ? 'true' : 'false';
}

/** git's default is `warn`; an unset value is `warn`, any other boolean is `true` or `false`. */
function safecrlf(config: GitConfig): 'true' | 'warn' | 'false' {
  const raw = config.get('core', null, 'safecrlf');
  if (typeof raw === 'string' && raw.toLowerCase() === 'warn') return 'warn';
  const value = config.getBool('core', null, 'safecrlf');
  if (value === null) return 'warn';
  return value ? 'true' : 'false';
}

/** The keys the app reads, typed, with git's defaults. */
export function readConfigSettings(text: string): ConfigSettings {
  const config = parseGitConfig(text);
  const string = (s: string, sub: string | null, k: string): string | null => {
    const value = config.get(s, sub, k);
    return typeof value === 'string' ? value : null;
  };
  return {
    userName: string('user', null, 'name'),
    userEmail: string('user', null, 'email'),
    gpgSign: config.getBool('commit', null, 'gpgsign') ?? false,
    fileMode: config.getBool('core', null, 'filemode') ?? true,
    autocrlf: autocrlf(config),
    safecrlf: safecrlf(config),
    sparseCheckout: config.getBool('core', null, 'sparseCheckout') ?? false,
    bare: config.getBool('core', null, 'bare') ?? false,
    logAllRefUpdates: logAllRefUpdates(config),
    refStorage: string('extensions', null, 'refStorage') ?? 'files',
    mappingMergeDriver: string('merge', 'mapping', 'driver'),
  };
}

// ---- branch sections (decisions 20 and 21 of stage #5063) --------------------------------------

/** A subsection name as git writes it: `\` and `"` escaped. */
const escapeSubsection = (name: string): string =>
  name.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

/** The lines of `text`, each with its line ending kept. */
function configLines(text: string): string[] {
  return text.split(/(?<=\n)/);
}

const startsSection = (line: string): boolean => line.trimStart().startsWith('[');

/**
 * The line ranges `[from, to)` of every section whose header is exactly `[branch "<name>"]` (the
 * name matched in case, the section word `branch` as git writes it). A section runs to the next
 * header; a value continued with a trailing `\` never starts one.
 */
function branchSectionRanges(lines: readonly string[], name: string): [number, number][] {
  const header = new RegExp(
    `^[ \\t]*\\[[Bb][Rr][Aa][Nn][Cc][Hh] "${escapeSubsection(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\][ \\t]*(?:[#;].*)?$`,
  );
  const ranges: [number, number][] = [];
  let open: number | null = null;
  let continued = false;
  lines.forEach((line, i) => {
    if (!continued && startsSection(line)) {
      if (open !== null) ranges.push([open, i]);
      open = header.test(line.replace(/\r?\n$/, '')) ? i : null;
    }
    continued = /\\\r?\n?$/.test(line) && !/\\\\\r?\n?$/.test(line);
  });
  if (open !== null) ranges.push([open, lines.length]);
  return ranges;
}

/**
 * `text` with every `[branch "<name>"]` section dropped (header, keys and the comments and blanks
 * up to the next header), every other byte kept, and the removed text (`null` when there was none),
 * which Undo of a delete puts back.
 */
export function withoutBranchSection(
  text: string,
  name: string,
): { readonly text: string; readonly removed: string | null } {
  const lines = configLines(text);
  const ranges = branchSectionRanges(lines, name);
  if (ranges.length === 0) return { text, removed: null };
  const drop = new Set<number>();
  for (const [from, to] of ranges) for (let i = from; i < to; i++) drop.add(i);
  return {
    text: lines.filter((_, i) => !drop.has(i)).join(''),
    removed: lines.filter((_, i) => drop.has(i)).join(''),
  };
}

/**
 * `text` with `[branch "<name>"]` (`remote` and `merge`, tab-indented) appended; an earlier section
 * of that exact header is dropped first, so the keys are never doubled. A section with the name in
 * another case, or a subsection of another remote, is not touched.
 */
export function withBranchSection(
  text: string,
  name: string,
  remote: string,
  merge: string,
): string {
  const base = withoutBranchSection(text, name).text;
  const sep = base === '' || base.endsWith('\n') ? '' : '\n';
  return `${base}${sep}[branch "${escapeSubsection(name)}"]\n\tremote = ${remote}\n\tmerge = ${merge}\n`;
}

/**
 * The `merge` value a branch created from `<remote>/<name>` tracks (`refs/heads/<name>`), only when
 * the remote's fetch refspec maps `refs/heads/*` to `refs/remotes/<remote>/*` as git's default does;
 * `null` for any other refspec (the switch refuses with `git switch --track`, decision 20).
 */
export function trackingMerge(
  config: GitConfig,
  remote: string,
  name: string,
): string | null {
  const wanted = `refs/heads/*:refs/remotes/${remote}/*`;
  const specs = config.getAll('remote', remote, 'fetch');
  const mapped = specs.some(
    (spec) => spec !== null && spec.replace(/^\+/, '') === wanted,
  );
  return mapped ? `refs/heads/${name}` : null;
}

/**
 * `.git/config` as text, or `null` when it is not valid UTF-8: the edits below work on text, so a
 * file that would not round-trip is refused instead of having its other bytes replaced.
 */
export function decodeConfig(bytes: Uint8Array | null): string | null {
  if (bytes === null) return '';
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}
