import type { z } from 'zod';
import { checkAppliesInValue, CONTAINER_CLASS_ID_RE } from './containerClasses';
import { fold } from './fold';
import { packagePathError } from './packagePaths';
import { addSpecIssue, packagePathMsg, specMsg, type SpecMsg } from './specIssueCode';

// `patterns` at the root of the specialization (`formatVersion` 32, stage #3591, SP1): the screen
// patterns of a library, each one a file of the package (a tree of the library's own types with example
// values, read by SP2). It is kept as written and is outside the version contract (`diffSpecs` ignores
// it), and a library without it is never an error and never a warning. The shape and the checks live
// here; `spec.ts` only gives the key, the version gate and the call; the package checks (the files
// exist) live in `libraryPatterns.ts`. No browser APIs: reusable by the MCP server.

/** First `formatVersion` of `patterns`. */
export const PATTERNS_VERSION = 32;
/** Most entries of `patterns`. */
export const MAX_PATTERNS = 50;
/** Longest `when` and `whenNot`, in characters. */
export const MAX_PATTERN_TEXT = 400;
/** Longest alias, in characters. */
export const MAX_PATTERN_ALIAS = 48;
/** Most aliases of a pattern. */
export const MAX_PATTERN_ALIASES = 16;

/** One entry of `patterns`, as written in the file. */
export interface SpecPattern {
  id: string;
  name: string;
  description?: string;
  when?: string;
  whenNot?: string;
  aliases?: string[];
  file: string;
  doc?: string;
  appliesIn?: Record<string, string[]>;
}

type Path = (string | number)[];
type Obj = Readonly<Record<string, unknown>>;

const isObject = (value: unknown): value is Obj =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const PATTERN_KEYS = new Set([
  'id',
  'name',
  'description',
  'when',
  'whenNot',
  'aliases',
  'file',
  'doc',
  'appliesIn',
]);

/** The specialization as `checkPatterns` reads it. */
export interface PatternsHost {
  readonly formatVersion: number;
  readonly patterns?: unknown;
  readonly containerClasses?: unknown;
}

interface Env {
  readonly ctx: z.RefinementCtx;
  readonly containerClasses: unknown;
}

function add(env: Env, path: Path, message: string | SpecMsg): void {
  addSpecIssue(env.ctx, path, message);
}

/** A text that is not empty after trimming, of at most `max` characters when given; reports and returns whether it is fine. */
function checkText(
  env: Env,
  value: unknown,
  path: Path,
  max: number | undefined,
): value is string {
  if (typeof value !== 'string') {
    add(env, path, specMsg('spec.mustBeText'));
    return false;
  }
  const text = value.trim();
  if (text === '') {
    add(env, path, specMsg('spec.notEmpty'));
    return false;
  }
  if (max !== undefined && text.length > max) {
    add(env, path, specMsg('spec.designTextMax', { max }));
    return false;
  }
  return true;
}

function checkKeys(env: Env, entry: Obj, path: Path): void {
  const unknown = Object.keys(entry).filter((key) => !PATTERN_KEYS.has(key));
  if (unknown.length === 0) return;
  const keys = unknown.map((key) => `"${key}"`).join(', ');
  add(env, path, specMsg('spec.unknownKeys', { keys }));
}

/** `id`: required, `[a-z0-9-]+` and unique in the list (the repeat is reported at the second entry). */
function checkId(env: Env, entry: Obj, path: Path, seen: Set<string>): void {
  const at = [...path, 'id'];
  if (entry.id === undefined) return add(env, at, specMsg('spec.required'));
  if (typeof entry.id !== 'string') return add(env, at, specMsg('spec.mustBeText'));
  if (!CONTAINER_CLASS_ID_RE.test(entry.id)) {
    return add(env, at, specMsg('spec.containerClassIdInvalid'));
  }
  if (seen.has(entry.id)) add(env, at, specMsg('spec.idRepeated', { id: entry.id }));
  seen.add(entry.id);
}

function checkName(env: Env, entry: Obj, path: Path): void {
  if (entry.name === undefined) add(env, [...path, 'name'], specMsg('spec.required'));
  else checkText(env, entry.name, [...path, 'name'], undefined);
}

/** `description`, `when` and `whenNot`: texts that are not empty (the last two up to 400 characters). */
function checkTexts(env: Env, entry: Obj, path: Path): void {
  const limits: [string, number | undefined][] = [
    ['description', undefined],
    ['when', MAX_PATTERN_TEXT],
    ['whenNot', MAX_PATTERN_TEXT],
  ];
  for (const [key, max] of limits) {
    if (entry[key] !== undefined) checkText(env, entry[key], [...path, key], max);
  }
}

/** `aliases`: the rules of `usage.aliases` (1 to 16 texts of 1 to 48 characters, no repeat). */
function checkAliases(env: Env, value: unknown, path: Path): void {
  if (!Array.isArray(value)) {
    return add(env, path, specMsg('spec.usageAliasesShape'));
  }
  if (value.length === 0) {
    return add(env, path, specMsg('spec.acceptsAnnotationsEmpty'));
  }
  if (value.length > MAX_PATTERN_ALIASES) {
    add(env, path, specMsg('spec.usageAliasesMax', { max: MAX_PATTERN_ALIASES }));
  }
  const seen = new Set<string>();
  value.forEach((alias: unknown, i) => {
    if (!checkText(env, alias, [...path, i], MAX_PATTERN_ALIAS)) return;
    const text = alias.trim();
    const key = fold(text);
    if (seen.has(key)) {
      add(env, [...path, i], specMsg('spec.usageAliasRepeated', { alias: text }));
    }
    seen.add(key);
  });
}

/** A package path with the extension: text, inside the package. */
function checkPackagePath(
  env: Env,
  value: unknown,
  path: Path,
  ext: string,
): value is string {
  if (typeof value !== 'string') {
    add(env, path, specMsg('spec.mustBeText'));
    return false;
  }
  const error = packagePathError(value, ext);
  if (error !== undefined) add(env, path, packagePathMsg(error));
  return error === undefined;
}

/** `file`: required, a `.json` package path; two entries cannot name the same file. */
function checkFile(env: Env, entry: Obj, path: Path, files: Map<string, string>): void {
  const at = [...path, 'file'];
  if (entry.file === undefined) return add(env, at, specMsg('spec.required'));
  if (!checkPackagePath(env, entry.file, at, '.json')) return;
  const owner = files.get(entry.file);
  if (owner !== undefined) {
    add(env, at, specMsg('spec.patternFileRepeated', { path: entry.file, id: owner }));
    return;
  }
  if (typeof entry.id === 'string') files.set(entry.file, entry.id);
}

function checkEntry(
  env: Env,
  entry: unknown,
  path: Path,
  seen: { ids: Set<string>; files: Map<string, string> },
): void {
  if (!isObject(entry)) return add(env, path, specMsg('spec.mustBeObject'));
  checkKeys(env, entry, path);
  checkId(env, entry, path, seen.ids);
  checkName(env, entry, path);
  checkTexts(env, entry, path);
  if (entry.aliases !== undefined) checkAliases(env, entry.aliases, [...path, 'aliases']);
  checkFile(env, entry, path, seen.files);
  if (entry.doc !== undefined) checkPackagePath(env, entry.doc, [...path, 'doc'], '.md');
  if (entry.appliesIn !== undefined) {
    checkAppliesInValue(
      env.containerClasses,
      entry.appliesIn,
      [...path, 'appliesIn'],
      (at, message) => add(env, at, message),
    );
  }
}

/**
 * `patterns` of the specialization (`formatVersion` 32 only): the gate, the list and each entry.
 * Below 32 the key is `only allowed with formatVersion 32`, at `patterns`.
 */
export function checkPatterns(spec: PatternsHost, ctx: z.RefinementCtx): void {
  if (spec.patterns === undefined) return;
  if (spec.formatVersion < PATTERNS_VERSION) {
    addSpecIssue(
      ctx,
      ['patterns'],
      specMsg('spec.onlyFormat', { version: String(PATTERNS_VERSION) }),
    );
    return;
  }
  const env: Env = { ctx, containerClasses: spec.containerClasses };
  const list = spec.patterns;
  if (!Array.isArray(list)) return add(env, ['patterns'], specMsg('spec.patternsShape'));
  if (list.length === 0) {
    return add(env, ['patterns'], specMsg('spec.acceptsAnnotationsEmpty'));
  }
  if (list.length > MAX_PATTERNS) {
    add(env, ['patterns'], specMsg('spec.patternsMax', { max: MAX_PATTERNS }));
  }
  const seen = { ids: new Set<string>(), files: new Map<string, string>() };
  list.forEach((entry: unknown, i) => checkEntry(env, entry, ['patterns', i], seen));
}
