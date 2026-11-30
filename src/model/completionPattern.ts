/**
 * The pattern engine of the completion rules (stage #3166): a parser for a subset of the
 * JavaScript regex syntax (the `u` flag) and a matcher that is linear in text × pattern.
 *
 * A pattern from a specialization runs on every keystroke, so it must not be able to hang the
 * page: the native `RegExp` backtracks (`(a|aa)+#` over 500 `a` takes forever), this matcher
 * simulates the NFA with one thread per program position (a Pike VM) and never backtracks.
 * It is pure model code (no DOM, nothing browser-only), so the MCP in Node runs the same code.
 *
 * The result is the one a native `RegExp` with the `u` flag gives for `(?:<pattern>)$`: the
 * leftmost match that ends at the end of the text, with the captures of the first path in
 * backtracking order (greedy and lazy quantifiers), and the captures inside a loop body cleared
 * at each iteration, as ECMAScript does. The one exception: the capture of an **empty iteration**
 * of a loop (`(a*)*`, `(a*){0,2}`), where a native `RegExp` rejects the empty iteration and this
 * matcher keeps or drops it by program position (see `docs/ARCHITECTURE.md`, "Performance").
 */

/** Longest `{n}`, `{n,}` or `{n,m}` count. */
export const COMPLETION_PATTERN_MAX_REPEAT = 100;
/** Most instructions a compiled pattern may have (`(?:a{100}){100}` is refused, not expanded). */
export const COMPLETION_PATTERN_MAX_PROGRAM = 5000;

/** What `parseCompletionPattern` returns for a pattern it refuses. `index` is a UTF-16 offset into the pattern. */
export interface CompletionPatternError {
  readonly message: string;
  readonly index: number;
}

/** A half-open span of the text, in UTF-16 code units. */
export interface CompletionSpan {
  readonly start: number;
  readonly end: number;
}

/** The result of a match: `spans[0]` is the whole match and `spans[n]` the capture group `n` (`undefined` if it took no part). */
export interface CompletionMatch {
  readonly start: number;
  readonly end: number;
  readonly spans: readonly (CompletionSpan | undefined)[];
}

export interface CompletionPattern {
  readonly source: string;
  /** The number of capturing groups (`(…)` and `(?<name>…)`), numbered by their opening parenthesis. */
  readonly groupCount: number;
  /** The number of each named group. */
  readonly groupNames: ReadonlyMap<string, number>;
  readonly program: Program;
}

export function isCompletionPatternError(
  result: CompletionPattern | CompletionPatternError,
): result is CompletionPatternError {
  return 'message' in result;
}

// ---------------------------------------------------------------------------------------------
// Character sets

type ClassKind = 'w' | 'd' | 's' | 'prop';

interface ClassItem {
  readonly kind: ClassKind;
  readonly negated: boolean;
  /** `\p{…}`: a native RegExp of that one property, tested on one code point at a time (it cannot backtrack). */
  readonly property?: RegExp;
}

interface CharSet {
  readonly negated: boolean;
  /** Flat pairs `lo, hi` (inclusive) of code points. */
  readonly ranges: readonly number[];
  readonly classes: readonly ClassItem[];
  /** What the matcher has learned about each ASCII code point (see `setMatches`). */
  readonly ascii: Uint8Array;
}

/** An element the code knows is there (the arrays here are indexed within their length). */
function elt<T>(array: ArrayLike<T>, index: number): T {
  return array[index] as T;
}

/** A line terminator: not matched by `.`. */
function isLineTerminator(cp: number): boolean {
  return cp === 0x0a || cp === 0x0d || cp === 0x2028 || cp === 0x2029;
}

function isWordUnit(unit: number): boolean {
  return (
    (unit >= 0x30 && unit <= 0x39) ||
    (unit >= 0x41 && unit <= 0x5a) ||
    unit === 0x5f ||
    (unit >= 0x61 && unit <= 0x7a)
  );
}

const SPACES = new Set([0xa0, 0x1680, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff]);

/** `\s`: the white space and line terminators of ECMAScript (the Unicode `Zs` category, the line terminators and the BOM). */
function isSpace(cp: number): boolean {
  if (cp <= 0x20) return cp === 0x20 || (cp >= 0x09 && cp <= 0x0d);
  return SPACES.has(cp) || (cp >= 0x2000 && cp <= 0x200a);
}

function classMatches(item: ClassItem, cp: number): boolean {
  let hit: boolean;
  if (item.kind === 'w') hit = isWordUnit(cp);
  else if (item.kind === 'd') hit = cp >= 0x30 && cp <= 0x39;
  else if (item.kind === 's') hit = isSpace(cp);
  else hit = item.property?.test(String.fromCodePoint(cp)) === true;
  return hit !== item.negated;
}

function setMatchesSlow(set: CharSet, cp: number): boolean {
  let hit = false;
  for (let i = 0; i < set.ranges.length && !hit; i += 2) {
    hit = cp >= (set.ranges[i] as number) && cp <= (set.ranges[i + 1] as number);
  }
  for (let i = 0; i < set.classes.length && !hit; i++) {
    hit = classMatches(set.classes[i] as ClassItem, cp);
  }
  return hit !== set.negated;
}

/** ASCII is by far the commonest text, so a set remembers its answer for each of the 128 code points (0 unknown, 1 yes, 2 no). */
function setMatches(set: CharSet, cp: number): boolean {
  if (cp >= 128) return setMatchesSlow(set, cp);
  const known = set.ascii[cp] as number;
  if (known !== 0) return known === 1;
  const hit = setMatchesSlow(set, cp);
  set.ascii[cp] = hit ? 1 : 2;
  return hit;
}

// ---------------------------------------------------------------------------------------------
// The syntax tree

type AssertKind = 'start' | 'end' | 'word' | 'notWord';

type Ast =
  | { readonly t: 'empty' }
  | { readonly t: 'char'; readonly cp: number }
  | { readonly t: 'any' }
  | { readonly t: 'set'; readonly set: CharSet }
  | { readonly t: 'cat'; readonly parts: readonly Ast[] }
  | { readonly t: 'alt'; readonly parts: readonly Ast[] }
  | { readonly t: 'group'; readonly n: number; readonly body: Ast }
  | {
      readonly t: 'rep';
      readonly body: Ast;
      readonly min: number;
      readonly max: number;
      readonly lazy: boolean;
      /** The groups inside the body (`first..last`), cleared at each iteration. */
      readonly first: number;
      readonly last: number;
      /** Where the quantifier is, for the "too large" refusal. */
      readonly index: number;
    }
  | { readonly t: 'assert'; readonly kind: AssertKind };

class PatternError {
  constructor(
    readonly message: string,
    readonly index: number,
  ) {}
}

function invalid(reason: string, index: number): PatternError {
  return new PatternError(`invalid pattern: ${reason}`, index);
}

function unsupported(construct: string, index: number): PatternError {
  return new PatternError(`not supported in a completion pattern: ${construct}`, index);
}

// ---------------------------------------------------------------------------------------------
// The parser

const IDENTITY_ESCAPES = new Set([...'\\/.*+?()[]{}|^$']);
const CONTROL_ESCAPES: Record<string, number> = { n: 0x0a, t: 0x09, r: 0x0d };
/** Escapes that exist in JavaScript but are outside the subset. */
const UNSUPPORTED_ESCAPES = new Set([...'fv0xuck']);
const PROPERTY_NAME = /^[A-Za-z0-9_=]+$/;
const GROUP_NAME = /^[\p{ID_Start}$_][\p{ID_Continue}$‌‍]*$/u;
const ASSERTIONS: Record<string, AssertKind> = {
  '^': 'start',
  $: 'end',
};

/** What one escape or class atom stands for. */
type Atom = { readonly cp: number } | { readonly item: ClassItem };

const CLASS_ESCAPES: Record<string, ClassItem> = {
  w: { kind: 'w', negated: false },
  W: { kind: 'w', negated: true },
  d: { kind: 'd', negated: false },
  D: { kind: 'd', negated: true },
  s: { kind: 's', negated: false },
  S: { kind: 's', negated: true },
};

/**
 * The escapes that need no further reading. `\-` is a literal `-` everywhere (JavaScript allows it only in a
 * class with the `u` flag; here the subset of the decision accepts it outside too).
 */
function simpleEscape(ch: string): Atom | undefined {
  if (IDENTITY_ESCAPES.has(ch) || ch === '-') return { cp: ch.codePointAt(0) as number };
  if (ch in CONTROL_ESCAPES) return { cp: CONTROL_ESCAPES[ch] as number };
  if (ch in CLASS_ESCAPES) return { item: CLASS_ESCAPES[ch] as ClassItem };
  return undefined;
}

class Parser {
  private pos = 0;
  groupCount = 0;
  readonly groupNames = new Map<string, number>();

  constructor(private readonly text: string) {}

  parse(): Ast {
    const ast = this.parseAlternation();
    if (this.pos < this.text.length) throw invalid('unmatched )', this.pos);
    return ast;
  }

  private peek(): string | undefined {
    const cp = this.text.codePointAt(this.pos);
    return cp === undefined ? undefined : String.fromCodePoint(cp);
  }

  private next(): string {
    const ch = this.peek();
    if (ch === undefined) throw invalid('unexpected end of pattern', this.pos);
    this.pos += ch.length;
    return ch;
  }

  private eat(ch: string): boolean {
    if (this.text.startsWith(ch, this.pos)) {
      this.pos += ch.length;
      return true;
    }
    return false;
  }

  private parseAlternation(): Ast {
    const branches = [this.parseSequence()];
    while (this.eat('|')) branches.push(this.parseSequence());
    return branches.length === 1 ? (branches[0] as Ast) : { t: 'alt', parts: branches };
  }

  private parseSequence(): Ast {
    const parts: Ast[] = [];
    for (
      let ch = this.peek();
      ch !== undefined && ch !== '|' && ch !== ')';
      ch = this.peek()
    ) {
      parts.push(this.parseTerm());
    }
    if (parts.length === 0) return { t: 'empty' };
    return parts.length === 1 ? elt(parts, 0) : { t: 'cat', parts };
  }

  private parseTerm(): Ast {
    const before = this.groupCount;
    const start = this.pos;
    const atom = this.parseAtom();
    const quantifierAt = this.pos;
    const quantifier = this.parseQuantifier();
    if (quantifier === undefined) return atom;
    // Only a bare `^`, `$`, `\b` or `\B` has nothing to repeat; `(?:^)?` is a valid group.
    if (atom.t === 'assert' && this.text[start] !== '(')
      throw invalid('nothing to repeat', quantifierAt);
    return {
      t: 'rep',
      body: atom,
      min: quantifier.min,
      max: quantifier.max,
      lazy: quantifier.lazy,
      first: before + 1,
      last: this.groupCount,
      index: quantifierAt,
    };
  }

  private parseAtom(): Ast {
    const at = this.pos;
    const ch = this.next();
    if (ch === '(') return this.parseGroup(at);
    if (ch === '[') return { t: 'set', set: this.parseClass(at) };
    if (ch === '\\') return this.parseAtomEscape(at);
    if (ch === '.') return { t: 'any' };
    if (ch === '^' || ch === '$')
      return { t: 'assert', kind: ASSERTIONS[ch] as AssertKind };
    if ('*+?{}]'.includes(ch)) throw this.strayError(ch, at);
    return { t: 'char', cp: ch.codePointAt(0) as number };
  }

  private strayError(ch: string, at: number): PatternError {
    if (ch === '}' || ch === ']') return invalid('lone quantifier brackets', at);
    if (ch === '{' && !this.quantifierAhead())
      return invalid('incomplete quantifier', at);
    return invalid('nothing to repeat', at);
  }

  private quantifierAhead(): boolean {
    return /^\d+(,\d*)?}/.test(this.text.slice(this.pos));
  }

  private parseGroup(open: number): Ast {
    if (this.eat('?')) return this.parseSpecialGroup(open);
    const n = ++this.groupCount;
    return { t: 'group', n, body: this.finishGroup(open) };
  }

  private parseSpecialGroup(open: number): Ast {
    const kind = this.peek();
    if (kind === ':') {
      this.pos++;
      return this.finishGroup(open);
    }
    if (kind === '=' || kind === '!') throw unsupported('lookahead', open);
    if (kind !== '<') throw unsupported(`(?${kind ?? ''}`, open);
    this.pos++;
    const after = this.peek();
    if (after === '=' || after === '!') throw unsupported('lookbehind', open);
    const name = this.parseGroupName(open);
    const n = ++this.groupCount;
    this.groupNames.set(name, n);
    return { t: 'group', n, body: this.finishGroup(open) };
  }

  private parseGroupName(open: number): string {
    const close = this.text.indexOf('>', this.pos);
    const name = close < 0 ? '' : this.text.slice(this.pos, close);
    if (!GROUP_NAME.test(name)) throw invalid('invalid capture group name', open);
    if (this.groupNames.has(name)) throw invalid('duplicate capture group name', open);
    this.pos = close + 1;
    return name;
  }

  private finishGroup(open: number): Ast {
    const body = this.parseAlternation();
    if (!this.eat(')')) throw invalid('unterminated group', open);
    return body;
  }

  private parseQuantifier(): { min: number; max: number; lazy: boolean } | undefined {
    const at = this.pos;
    const ch = this.peek();
    let range: { min: number; max: number };
    if (ch === '*') range = { min: 0, max: Infinity };
    else if (ch === '+') range = { min: 1, max: Infinity };
    else if (ch === '?') range = { min: 0, max: 1 };
    else if (ch === '{') range = this.parseCount(at);
    else return undefined;
    if (ch !== '{') this.pos++;
    const lazy = this.eat('?');
    if (this.quantifierFollows()) throw invalid('nothing to repeat', this.pos);
    return { ...range, lazy };
  }

  private quantifierFollows(): boolean {
    const ch = this.peek();
    if (ch === '*' || ch === '+' || ch === '?') return true;
    return ch === '{' && /^\{\d+(,\d*)?}/.test(this.text.slice(this.pos));
  }

  private parseCount(at: number): { min: number; max: number } {
    const match = /^\{(\d+)(?:(,)(\d*))?}/.exec(this.text.slice(at));
    if (match === null) throw invalid('incomplete quantifier', at);
    this.pos = at + match[0].length;
    const min = this.count(elt(match, 1), at);
    let max = min;
    if (match[2] !== undefined)
      max = elt(match, 3) === '' ? Infinity : this.count(elt(match, 3), at);
    if (min > max) throw invalid('numbers out of order in {} quantifier', at);
    return { min, max };
  }

  private count(digits: string, at: number): number {
    const significant = digits.replace(/^0+(?=\d)/, '');
    const value = significant.length > 3 ? Infinity : Number(significant);
    if (value > COMPLETION_PATTERN_MAX_REPEAT)
      throw new PatternError('repeat count above 100', at);
    return value;
  }

  // -- escapes and classes

  private parseAtomEscape(at: number): Ast {
    const ch = this.peek();
    if (ch === 'b' || ch === 'B') {
      this.pos++;
      return { t: 'assert', kind: ch === 'b' ? 'word' : 'notWord' };
    }
    const atom = this.parseEscape(at, false);
    if ('cp' in atom) return { t: 'char', cp: atom.cp };
    return {
      t: 'set',
      set: {
        negated: false,
        ranges: [],
        classes: [atom.item],
        ascii: new Uint8Array(128),
      },
    };
  }

  /** The escape after a `\` (already read): a code point or a class item. */
  private parseEscape(at: number, inClass: boolean): Atom {
    const ch = this.peek();
    if (ch === undefined) throw invalid('\\ at end of pattern', at);
    this.pos += ch.length;
    const simple = simpleEscape(ch);
    if (simple !== undefined) return simple;
    if (ch === 'p' || ch === 'P') return { item: this.parseProperty(at, ch === 'P') };
    return this.refuseEscape(ch, at, inClass);
  }

  private refuseEscape(ch: string, at: number, inClass: boolean): never {
    if ((ch >= '1' && ch <= '9') || ch === 'k') {
      throw inClass ? invalid('invalid escape', at) : unsupported('backreference', at);
    }
    if (ch === 'b' && inClass) throw unsupported('\\b in a character class', at);
    if (UNSUPPORTED_ESCAPES.has(ch)) throw unsupported(`\\${ch}`, at);
    throw invalid('invalid escape', at);
  }

  private parseProperty(at: number, negated: boolean): ClassItem {
    const open = this.pos;
    const close = this.text.indexOf('}', open);
    const name =
      this.text[open] === '{' && close > open ? this.text.slice(open + 1, close) : '';
    let property: RegExp | undefined;
    if (PROPERTY_NAME.test(name)) {
      try {
        property = new RegExp(`\\p{${name}}`, 'u');
      } catch {
        property = undefined;
      }
    }
    if (property === undefined) throw invalid('invalid property name', at);
    this.pos = close + 1;
    return { kind: 'prop', negated, property };
  }

  private parseClass(open: number): CharSet {
    const negated = this.eat('^');
    const ranges: number[] = [];
    const classes: ClassItem[] = [];
    while (!this.eat(']')) {
      if (this.peek() === undefined) throw invalid('unterminated character class', open);
      const at = this.pos;
      const low = this.classAtom();
      if (this.rangeFollows()) {
        this.pos++;
        this.addRange(ranges, low, this.classAtom(), at);
      } else if ('cp' in low) ranges.push(low.cp, low.cp);
      else classes.push(low.item);
    }
    return { negated, ranges, classes, ascii: new Uint8Array(128) };
  }

  private rangeFollows(): boolean {
    return (
      this.peek() === '-' &&
      this.pos + 1 < this.text.length &&
      this.text[this.pos + 1] !== ']'
    );
  }

  private addRange(ranges: number[], low: Atom, high: Atom, at: number): void {
    if (!('cp' in low) || !('cp' in high)) throw invalid('invalid character class', at);
    if (low.cp > high.cp) throw invalid('range out of order in character class', at);
    ranges.push(low.cp, high.cp);
  }

  private classAtom(): Atom {
    const at = this.pos;
    const ch = this.next();
    if (ch === '\\') return this.parseEscape(at, true);
    return { cp: ch.codePointAt(0) as number };
  }
}

// ---------------------------------------------------------------------------------------------
// The program

const enum Op {
  Char,
  Any,
  Set,
  Split,
  Jump,
  Save,
  Reset,
  Assert,
  Match,
  /** Remembers where an optional iteration starts, in a slot after the groups'. */
  Mark,
  /** Fails the thread if its optional iteration matched nothing (ECMAScript rejects an empty iteration once the minimum is met). */
  Check,
}

const ASSERT_CODES: Record<AssertKind, number> = {
  start: 0,
  end: 1,
  word: 2,
  notWord: 3,
};

/** The compiled NFA, as parallel arrays. `Split` tries `a` before `b`. */
export interface Program {
  readonly op: Uint8Array;
  readonly a: Int32Array;
  readonly b: Int32Array;
  readonly sets: readonly CharSet[];
  /** The capture slots: two per group (and the whole match), then one per optional loop that can iterate over nothing. */
  readonly slotCount: number;
  /**
   * The instructions that can read the first character of a match, when that is known (no assertion
   * and no empty match on the way): the matcher starts a thread at a position only if one of them
   * accepts the character there. `null` when it is not known.
   */
  readonly first: Int32Array | null;
}

/** Whether the node can match without consuming a character. */
function nullable(ast: Ast): boolean {
  switch (ast.t) {
    case 'char':
    case 'any':
    case 'set':
      return false;
    case 'group':
      return nullable(ast.body);
    case 'cat':
      return ast.parts.every(nullable);
    case 'alt':
      return ast.parts.some(nullable);
    case 'rep':
      return ast.min === 0 || nullable(ast.body);
    default:
      return true;
  }
}

/** Where a control instruction goes next (`Split` has two ways, in priority order). */
function successors(op: Uint8Array, a: Int32Array, b: Int32Array, pc: number): number[] {
  const kind = elt(op, pc);
  if (kind === Op.Split) return [elt(a, pc), elt(b, pc)];
  return [kind === Op.Jump ? elt(a, pc) : pc + 1];
}

/** The consumers a match can start with, or `null` if an assertion, a `Check` or an empty match is on the way. */
function firstConsumers(op: Uint8Array, a: Int32Array, b: Int32Array): Int32Array | null {
  const seen = new Set<number>();
  const found: number[] = [];
  const stack = [0];
  while (stack.length > 0) {
    const pc = stack.pop() as number;
    if (seen.has(pc)) continue;
    seen.add(pc);
    const kind = elt(op, pc);
    if (kind === Op.Match || kind === Op.Assert || kind === Op.Check) return null;
    if (kind === Op.Char || kind === Op.Any || kind === Op.Set) found.push(pc);
    else stack.push(...successors(op, a, b, pc));
  }
  return Int32Array.from(found);
}

class Compiler {
  private slots: number;
  private readonly ops: number[] = [];
  private readonly as: number[] = [];
  private readonly bs: number[] = [];
  readonly sets: CharSet[] = [];

  constructor(groupCount: number) {
    this.slots = 2 * groupCount + 2;
  }

  private emit(op: Op, a = 0, b = 0, at = 0): number {
    if (this.ops.length >= COMPLETION_PATTERN_MAX_PROGRAM) {
      throw invalid('pattern too large', at);
    }
    this.ops.push(op);
    this.as.push(a);
    this.bs.push(b);
    return this.ops.length - 1;
  }

  private patch(at: number, a: number, b: number): void {
    this.as[at] = a;
    this.bs[at] = b;
  }

  private get here(): number {
    return this.ops.length;
  }

  compile(ast: Ast): Program {
    this.node(ast, 0);
    this.emit(Op.Match);
    const op = Uint8Array.from(this.ops);
    const a = Int32Array.from(this.as);
    const b = Int32Array.from(this.bs);
    return {
      op,
      a,
      b,
      sets: this.sets,
      slotCount: this.slots,
      first: firstConsumers(op, a, b),
    };
  }

  private node(ast: Ast, at: number): void {
    switch (ast.t) {
      case 'empty':
        return;
      case 'group':
        this.group(ast, at);
        return;
      case 'cat':
        this.sequence(ast.parts, at);
        return;
      case 'alt':
        this.alternation(ast.parts, at);
        return;
      case 'rep':
        this.repetition(ast);
        return;
      default:
        this.leaf(ast, at);
    }
  }

  private leaf(
    ast: Extract<Ast, { t: 'char' | 'any' | 'set' | 'assert' }>,
    at: number,
  ): void {
    if (ast.t === 'char') this.emit(Op.Char, ast.cp, 0, at);
    else if (ast.t === 'any') this.emit(Op.Any, 0, 0, at);
    else if (ast.t === 'set') this.emit(Op.Set, this.sets.push(ast.set) - 1, 0, at);
    else this.emit(Op.Assert, ASSERT_CODES[ast.kind], 0, at);
  }

  private sequence(parts: readonly Ast[], at: number): void {
    for (const part of parts) this.node(part, at);
  }

  private group(ast: Extract<Ast, { t: 'group' }>, at: number): void {
    this.emit(Op.Save, ast.n * 2, 0, at);
    this.node(ast.body, at);
    this.emit(Op.Save, ast.n * 2 + 1, 0, at);
  }

  private alternation(parts: readonly Ast[], at: number): void {
    const jumps: number[] = [];
    for (let i = 0; i < parts.length - 1; i++) {
      const split = this.emit(Op.Split, 0, 0, at);
      this.node(elt(parts, i), at);
      jumps.push(this.emit(Op.Jump, 0, 0, at));
      this.patch(split, split + 1, this.here);
    }
    this.node(elt(parts, parts.length - 1), at);
    for (const jump of jumps) this.patch(jump, this.here, 0);
  }

  /** One pass of the body of a loop; the groups inside are cleared first, as ECMAScript does at each iteration. */
  private iteration(rep: Extract<Ast, { t: 'rep' }>): void {
    if (rep.first <= rep.last)
      this.emit(Op.Reset, rep.first * 2, rep.last * 2 + 1, rep.index);
    this.node(rep.body, rep.index);
  }

  private repetition(rep: Extract<Ast, { t: 'rep' }>): void {
    for (let i = 0; i < rep.min; i++) this.iteration(rep);
    if (rep.max === Infinity) this.star(rep);
    else this.optionals(rep, rep.max - rep.min);
  }

  private star(rep: Extract<Ast, { t: 'rep' }>): void {
    const loop = this.emit(Op.Split, 0, 0, rep.index);
    this.iteration(rep);
    this.emit(Op.Jump, loop, 0, rep.index);
    this.patchSplit(loop, loop + 1, this.here, rep.lazy);
  }

  private optionals(rep: Extract<Ast, { t: 'rep' }>, count: number): void {
    const register = nullable(rep.body) ? this.slots++ : -1;
    const splits: number[] = [];
    for (let i = 0; i < count; i++) {
      splits.push(this.emit(Op.Split, 0, 0, rep.index));
      if (register >= 0) this.emit(Op.Mark, register, 0, rep.index);
      this.iteration(rep);
      if (register >= 0) this.emit(Op.Check, register, 0, rep.index);
    }
    for (const split of splits) this.patchSplit(split, split + 1, this.here, rep.lazy);
  }

  private patchSplit(split: number, body: number, exit: number, lazy: boolean): void {
    this.patch(split, lazy ? exit : body, lazy ? body : exit);
  }
}

// ---------------------------------------------------------------------------------------------
// The public parser

/** Parses a completion pattern: the compiled pattern, or the first refusal (`message`, and the UTF-16 `index` it starts at). */
export function parseCompletionPattern(
  text: string,
): CompletionPattern | CompletionPatternError {
  const parser = new Parser(text);
  try {
    const ast = parser.parse();
    const program = new Compiler(parser.groupCount).compile(ast);
    return {
      source: text,
      groupCount: parser.groupCount,
      groupNames: parser.groupNames,
      program,
    };
  } catch (error) {
    if (error instanceof PatternError)
      return { message: error.message, index: error.index };
    throw error;
  }
}

// ---------------------------------------------------------------------------------------------
// The matcher (a Pike VM)

/** A persistent list of capture writes: a thread shares its tail with the threads it split from. */
interface CapNode {
  /** `slot >= 0`: slot = pos. `slot < 0`: clear the slots `pos..pos2` (a loop iteration starts). */
  readonly slot: number;
  readonly pos: number;
  readonly last: number;
  readonly prev: CapNode | null;
}

/** The threads of one step, in priority order, with where each one's match started and what it captured so far. */
class ThreadList {
  readonly pcs: Int32Array;
  readonly starts: Int32Array;
  readonly caps: (CapNode | null)[];
  size = 0;
  constructor(size: number) {
    this.pcs = new Int32Array(size);
    this.starts = new Int32Array(size);
    this.caps = new Array<CapNode | null>(size).fill(null);
  }
}

/**
 * What a match works on. A pattern runs on every keystroke, so the buffers of a program are made
 * once and reused (a match never runs inside another one).
 */
class MatchContext {
  text = '';
  atStart = false;
  /** The step a position was last taken in: a thread that reaches a taken position is dropped (it has lower priority). */
  generation = 0;
  current: ThreadList;
  following: ThreadList;
  readonly seen: Int32Array;
  readonly stack: Int32Array;
  readonly stackCaps: (CapNode | null)[];
  /** The consumers a `Split` or `Jump` reaches when nothing on the way writes a capture or tests anything (`undefined` until asked, `null` when something does). */
  readonly closures: (Int32Array | null | undefined)[];

  constructor(readonly program: Program) {
    const size = program.op.length;
    this.current = new ThreadList(size);
    this.following = new ThreadList(size);
    this.seen = new Int32Array(size);
    // Every position is pushed at most twice (by a `Split`), plus the one a thread starts at.
    this.stack = new Int32Array(size * 2 + 2);
    this.stackCaps = new Array<CapNode | null>(size * 2 + 2).fill(null);
    this.closures = new Array<Int32Array | null | undefined>(size).fill(undefined);
  }

  /** The next step: positions taken in an earlier one are free again. */
  step(): void {
    if (this.generation >= 0x7ffffff0) {
      this.seen.fill(0);
      this.generation = 0;
    }
    this.generation++;
  }
}

const contexts = new WeakMap<Program, MatchContext>();

function contextOf(program: Program): MatchContext {
  let context = contexts.get(program);
  if (context === undefined) {
    context = new MatchContext(program);
    contexts.set(program, context);
  }
  return context;
}

function assertHolds(code: number, ctx: MatchContext, pos: number): boolean {
  if (code === 0) return ctx.atStart && pos === 0;
  if (code === 1) return pos === ctx.text.length;
  const before = pos > 0 && isWordUnit(ctx.text.charCodeAt(pos - 1));
  const after = pos < ctx.text.length && isWordUnit(ctx.text.charCodeAt(pos));
  return code === 2 ? before !== after : before === after;
}

/** Pushes the continuation of a control instruction and returns the new top of the stack. */
function expand(
  ctx: MatchContext,
  pc: number,
  held: CapNode | null,
  pos: number,
  top: number,
): number {
  const { op, a, b } = ctx.program;
  const { stack, stackCaps } = ctx;
  const arg = elt(a, pc);
  switch (elt(op, pc)) {
    case Op.Jump:
      stack[top] = arg;
      stackCaps[top++] = held;
      return top;
    case Op.Split:
      stack[top] = elt(b, pc);
      stackCaps[top++] = held;
      stack[top] = arg;
      stackCaps[top++] = held;
      return top;
    case Op.Save:
    case Op.Mark:
      held = { slot: arg, pos, last: 0, prev: held };
      break;
    case Op.Reset:
      held = { slot: -1, pos: arg, last: elt(b, pc), prev: held };
      break;
    case Op.Check:
      if (slotValue(held, arg) === pos) return top;
      break;
    default:
      if (!assertHolds(arg, ctx, pos)) return top;
  }
  stack[top] = pc + 1;
  stackCaps[top++] = held;
  return top;
}

/** The last position written to a slot along a thread's path. */
function slotValue(held: CapNode | null, slot: number): number {
  let node = held;
  while (node !== null && node.slot !== slot) node = node.prev;
  return node === null ? -1 : node.pos;
}

function isChoice(kind: number): boolean {
  return kind === Op.Split || kind === Op.Jump;
}

function isConsumer(kind: number): boolean {
  return kind === Op.Char || kind === Op.Any || kind === Op.Set || kind === Op.Match;
}

/** The consumers reachable from `pc` through `Split` and `Jump` only, in priority order, or `null` if anything else is on the way. */
function pureClosure(program: Program, pc: number): Int32Array | null {
  const { op, a, b } = program;
  const visited = new Set<number>();
  const found: number[] = [];
  const stack = [pc];
  while (stack.length > 0) {
    const at = stack.pop() as number;
    if (visited.has(at)) continue;
    visited.add(at);
    const kind = elt(op, at);
    if (isConsumer(kind)) found.push(at);
    else if (kind === Op.Split || kind === Op.Jump)
      stack.push(...successors(op, a, b, at).reverse());
    else return null;
  }
  return Int32Array.from(found);
}

/** Adds the consumers of a `Split` or `Jump` in one go; `false` if its closure is not pure. */
function addPure(
  ctx: MatchContext,
  list: ThreadList,
  pc: number,
  held: CapNode | null,
  from: number,
): boolean {
  let closure = ctx.closures[pc];
  if (closure === undefined) {
    closure = pureClosure(ctx.program, pc);
    ctx.closures[pc] = closure;
  }
  if (closure === null) return false;
  for (let i = 0; i < closure.length; i++) {
    const consumer = elt(closure, i);
    if (elt(ctx.seen, consumer) === ctx.generation) continue;
    ctx.seen[consumer] = ctx.generation;
    list.pcs[list.size] = consumer;
    list.starts[list.size] = from;
    list.caps[list.size++] = held;
  }
  return true;
}

/** Adds the thread at `start` and everything it reaches without consuming a character, in priority order. */
function addThread(
  ctx: MatchContext,
  list: ThreadList,
  start: number,
  caps: CapNode | null,
  pos: number,
  from: number,
): void {
  const { stack, stackCaps, seen } = ctx;
  // The commonest case, a thread that stops at once at the next character to read.
  if (isConsumer(elt(ctx.program.op, start))) {
    if (elt(seen, start) !== ctx.generation) {
      seen[start] = ctx.generation;
      list.pcs[list.size] = start;
      list.starts[list.size] = from;
      list.caps[list.size++] = caps;
    }
    return;
  }
  let top = 1;
  stack[0] = start;
  stackCaps[0] = caps;
  while (top > 0) {
    top--;
    const pc = elt(stack, top);
    const held = elt(stackCaps, top);
    const kind = elt(ctx.program.op, pc);
    // A `Check` depends on the thread, so it is not a position another thread can take over.
    if (kind !== Op.Check) {
      if (elt(seen, pc) === ctx.generation) continue;
      seen[pc] = ctx.generation;
    }
    if (isConsumer(kind)) {
      list.pcs[list.size] = pc;
      list.starts[list.size] = from;
      list.caps[list.size++] = held;
    } else if (!isChoice(kind) || !addPure(ctx, list, pc, held, from)) {
      top = expand(ctx, pc, held, pos, top);
    }
  }
}

function consumes(ctx: MatchContext, pc: number, cp: number): boolean {
  const arg = elt(ctx.program.a, pc);
  switch (elt(ctx.program.op, pc)) {
    case Op.Char:
      return arg === cp;
    case Op.Any:
      return !isLineTerminator(cp);
    case Op.Set:
      return setMatches(elt(ctx.program.sets, arg), cp);
    default:
      return false;
  }
}

function resolveSpans(
  last: CapNode | null,
  whole: CompletionSpan,
  groupCount: number,
  slotCount: number,
): (CompletionSpan | undefined)[] {
  const slots = new Array<number>(slotCount).fill(-1);
  const writes: CapNode[] = [];
  for (let node = last; node !== null; node = node.prev) writes.push(node);
  for (let i = writes.length - 1; i >= 0; i--) {
    const write = elt(writes, i);
    if (write.slot >= 0) slots[write.slot] = write.pos;
    else slots.fill(-1, write.pos, write.last + 1);
  }
  const spans: (CompletionSpan | undefined)[] = [whole];
  for (let n = 1; n <= groupCount; n++) {
    const start = elt(slots, 2 * n);
    const end = elt(slots, 2 * n + 1);
    spans.push(start >= 0 && end >= 0 ? { start, end } : undefined);
  }
  return spans;
}

/** The first thread (the one with the highest priority) that reached the end of the program. */
function winner(ctx: MatchContext): number {
  const { current, program } = ctx;
  for (let i = 0; i < current.size; i++) {
    if (elt(program.op, elt(current.pcs, i)) === Op.Match) return i;
  }
  return -1;
}

/** Whether a match can start at `pos`: always, unless the first character is known and cannot be the one there. */
function startsAt(ctx: MatchContext, pos: number): boolean {
  const { first } = ctx.program;
  if (first === null) return true;
  const cp = ctx.text.codePointAt(pos);
  if (cp === undefined) return false;
  for (let i = 0; i < first.length; i++) {
    if (consumes(ctx, elt(first, i), cp)) return true;
  }
  return false;
}

/** One step: every thread reads the code point at `pos`, and a new one starts at the next position. */
function advance(ctx: MatchContext, pos: number): number {
  const cp = ctx.text.codePointAt(pos) as number;
  const next = pos + (cp > 0xffff ? 2 : 1);
  const { current, following } = ctx;
  ctx.step();
  following.size = 0;
  for (let i = 0; i < current.size; i++) {
    const pc = elt(current.pcs, i);
    if (consumes(ctx, pc, cp)) {
      addThread(
        ctx,
        following,
        pc + 1,
        elt(current.caps, i),
        next,
        elt(current.starts, i),
      );
    }
  }
  if (startsAt(ctx, next)) addThread(ctx, following, 0, null, next, next);
  ctx.current = following;
  ctx.following = current;
  return next;
}

/**
 * The leftmost match that **ends at the end of `text`**, or `undefined`.
 *
 * `atStart` says that `text` begins at the start of the field's text: `^` matches only then, and
 * only at index 0. `\b` and `\B` also treat the start of `text` as a boundary with a non-word character,
 * so a caller that passes a window cut out of a longer text cuts it at a boundary (CP2's resolver does).
 * The cost is linear in `text.length` times the size of the pattern.
 */
export function matchAtEnd(
  pattern: CompletionPattern,
  text: string,
  options: { readonly atStart: boolean },
): CompletionMatch | undefined {
  const ctx = contextOf(pattern.program);
  ctx.text = text;
  ctx.atStart = options.atStart;
  ctx.current.size = 0;
  ctx.step();
  if (startsAt(ctx, 0)) addThread(ctx, ctx.current, 0, null, 0, 0);
  for (let pos = 0; pos < text.length;) pos = advance(ctx, pos);
  const found = winner(ctx);
  if (found < 0) return undefined;
  const start = elt(ctx.current.starts, found);
  const spans = resolveSpans(
    elt(ctx.current.caps, found),
    { start, end: text.length },
    pattern.groupCount,
    pattern.program.slotCount,
  );
  return { start, end: text.length, spans };
}
