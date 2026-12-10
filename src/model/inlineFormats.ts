import type { z } from 'zod';
import {
  inlineTagIconIssues,
  inlineTagStyleIssues,
  inlineTagTextIssues,
  type ComponentIssue,
} from './components/parseComponent';
import { isRecord } from './isRecord';
import { ARROW_LOOKS_VERSION } from './specArrows';
import { addSpecIssue, specMsg } from './specIssueCode';

// `inlineFormats` at the root of the specialization (delivery #4300, phase B1; stage #4558's decisions 5 to 9):
// the declarative tables that map the tags of a marked-up text to a run style, an inline icon or literal text,
// with the delimiters and the entity decoding of the syntax (custom HTML, BBCode or an own tag DSL). This module
// holds the key's types and the shape checks; `spec.ts` gives the key and the call. The key is kept as written and
// is outside the version contract (`diffSpecs` ignores it); `specLayoutChanges` marks it `library`, because a changed format changes every tree that uses it. Expanding a text
// through a format is a later phase. No browser APIs: reusable by the MCP server.

/**
 * First `formatVersion` of `inlineFormats`: the delivery's own (an alias of `ARROW_LOOKS_VERSION`, no number of its
 * own: decision 25 of #4300).
 */
export const INLINE_FORMATS_VERSION = ARROW_LOOKS_VERSION;

/** A tag entry: any of these keys, or `icon` alone. */
export interface SpecInlineTag {
  style?: Record<string, unknown>;
  before?: unknown;
  after?: unknown;
  hide?: true;
  icon?: Record<string, unknown>;
}

/** One inline text format as written in the file. */
export interface SpecInlineFormat {
  id: string;
  name?: string;
  /** Two distinct single characters; default `["<", ">"]`. */
  delimiters?: [string, string];
  /** Decode `&amp;`, `&lt;`… in the text and in the attribute values; default `false`. */
  entities?: boolean;
  tags: Record<string, SpecInlineTag>;
}

/** What `checkInlineFormats` reads from a specialization. */
export interface InlineFormatsHost {
  readonly formatVersion: number;
  readonly inlineFormats?: unknown;
}

type Path = (string | number)[];

const ROOT: Path = ['inlineFormats'];
const FORMAT_KEYS = ['id', 'name', 'delimiters', 'entities', 'tags'];
const TAG_KEYS = ['style', 'before', 'after', 'hide', 'icon'];
const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const TAG_NAME_PATTERN = /^[a-z][a-z0-9_-]*$/;
/** A delimiter is a single character that is none of these: letters, digits, `/`, `=`, quotes, whitespace. */
const BAD_DELIMITER = /[\p{L}\p{N}\s/='"]/u;

/** A path of a component-check problem (`a.b[0].c`, relative) as the parts to append to a spec path. */
function relativeParts(path: string): Path {
  const parts: Path = [];
  for (const m of path.matchAll(/([^.[\]]+)|\[(\d+)\]/g)) {
    parts.push(m[2] !== undefined ? Number(m[2]) : (m[1] as string));
  }
  return parts;
}

function addComponentIssues(
  ctx: z.RefinementCtx,
  base: Path,
  issues: readonly ComponentIssue[],
): void {
  for (const issue of issues) {
    addSpecIssue(ctx, [...base, ...relativeParts(issue.path)], issue.message);
  }
}

/** The field name a key cites (`$field`, `$has`, `$switch` or the first item of `$eq`), or `undefined`. */
function citedName(key: string, value: unknown): string | undefined {
  if (key === '$eq') {
    return Array.isArray(value) && typeof value[0] === 'string' ? value[0] : undefined;
  }
  const reads = key === '$field' || key === '$has' || key === '$switch';
  return reads && typeof value === 'string' ? value : undefined;
}

const UNAVAILABLE_NAMES = ['$index', '$var', '$style.name'];
const UNAVAILABLE_PREFIXES = ['$container.', '$anchor.'];

/** The name a tag expression cites that the format cannot read, or `undefined`. */
function unavailableName(key: string, value: unknown): string | undefined {
  if (key === '$lines' || key === '$provided' || key === '$var') return key;
  const cited = citedName(key, value);
  if (cited === undefined) return undefined;
  const bad =
    UNAVAILABLE_NAMES.includes(cited) ||
    UNAVAILABLE_PREFIXES.some((prefix) => cited.startsWith(prefix));
  return bad ? cited : undefined;
}

/**
 * The names an expression reads that an inline format does not have (`$index`, `$lines`, `$var`, `$provided`,
 * `$style.name`, `$container.*`, `$anchor.*`), each at the object that cites it (a tag reads only its own attributes).
 */
function unavailableNames(
  node: unknown,
  at: string,
  out: { path: string; name: string }[],
): void {
  if (Array.isArray(node)) {
    node.forEach((item, i) => unavailableNames(item, `${at}[${i}]`, out));
    return;
  }
  if (!isRecord(node)) return;
  for (const [key, value] of Object.entries(node)) {
    const name = unavailableName(key, value);
    if (name !== undefined && !out.some((o) => o.path === at && o.name === name)) {
      out.push({ path: at, name });
    }
    unavailableNames(value, at === '' ? key : `${at}.${key}`, out);
  }
}

/**
 * Reports what the part reads that a format cannot. With a name reported the shared run checks are skipped for the
 * part (one problem per cause); without one, `shared` runs.
 */
function checkPart(
  value: unknown,
  base: Path,
  ctx: z.RefinementCtx,
  shared: (value: unknown) => readonly ComponentIssue[],
): void {
  const found: { path: string; name: string }[] = [];
  unavailableNames(value, '', found);
  if (found.length === 0) return addComponentIssues(ctx, base, shared(value));
  for (const { path, name } of found) {
    addSpecIssue(
      ctx,
      [...base, ...relativeParts(path)],
      specMsg('spec.inlineNotAvailable', { name }),
    );
  }
}

/** The parts of a tag besides `icon`: `style`, `before`, `after` and `hide`. */
function checkTagParts(
  tag: Record<string, unknown>,
  base: Path,
  ctx: z.RefinementCtx,
): void {
  if (tag.style !== undefined) {
    checkPart(tag.style, [...base, 'style'], ctx, (v) => inlineTagStyleIssues(v, ''));
  }
  for (const key of ['before', 'after'] as const) {
    if (tag[key] !== undefined) {
      checkPart(tag[key], [...base, key], ctx, (v) => inlineTagTextIssues(v, ''));
    }
  }
  if (tag.hide !== undefined && tag.hide !== true) {
    addSpecIssue(ctx, [...base, 'hide'], specMsg('spec.mustBeTrue'));
  }
}

function checkTag(tag: unknown, base: Path, ctx: z.RefinementCtx): void {
  if (!isRecord(tag)) return addSpecIssue(ctx, base, specMsg('spec.mustBeObject'));
  for (const key of Object.keys(tag)) {
    if (!TAG_KEYS.includes(key)) {
      addSpecIssue(ctx, [...base, key], specMsg('spec.inlineKeyUnknown', { key }));
    }
  }
  if (tag.icon === undefined) return checkTagParts(tag, base, ctx);
  if (Object.keys(tag).some((k) => k !== 'icon')) {
    return addSpecIssue(ctx, base, specMsg('spec.inlineIconAlone'));
  }
  checkPart(tag.icon, [...base, 'icon'], ctx, (v) => inlineTagIconIssues(v, ''));
}

function checkTags(tags: unknown, base: Path, ctx: z.RefinementCtx): void {
  if (!isRecord(tags)) return addSpecIssue(ctx, base, specMsg('spec.mustBeObject'));
  const names = Object.keys(tags);
  if (names.length === 0) return addSpecIssue(ctx, base, specMsg('spec.notEmpty'));
  for (const name of names) {
    const at = [...base, name];
    if (!TAG_NAME_PATTERN.test(name)) {
      addSpecIssue(ctx, at, specMsg('spec.inlineTagName'));
    } else {
      checkTag(tags[name], at, ctx);
    }
  }
}

/** Two distinct single characters, neither a letter, a digit, `/`, `=`, a quote nor whitespace. */
function delimitersAreValid(value: unknown): boolean {
  if (!Array.isArray(value) || value.length !== 2) return false;
  const [open, close] = value as unknown[];
  const single = (c: unknown): c is string =>
    typeof c === 'string' && [...c].length === 1 && !BAD_DELIMITER.test(c);
  return single(open) && single(close) && open !== close;
}

/** The id of a format: text, lowercase, unique in the list; a valid one is recorded in `seen`. */
function checkId(id: unknown, base: Path, seen: Set<string>, ctx: z.RefinementCtx): void {
  if (typeof id !== 'string') {
    return addSpecIssue(ctx, base, specMsg('spec.mustBeText'));
  }
  if (!ID_PATTERN.test(id))
    return addSpecIssue(ctx, base, specMsg('spec.inlineIdInvalid'));
  if (seen.has(id))
    return addSpecIssue(ctx, base, specMsg('spec.inlineIdRepeated', { id }));
  seen.add(id);
}

/** The optional scalar keys of a format: `name`, `delimiters` and `entities`. */
function checkFormatOptions(
  format: Record<string, unknown>,
  base: Path,
  ctx: z.RefinementCtx,
): void {
  const { name, delimiters, entities } = format;
  if (name !== undefined && (typeof name !== 'string' || name.trim() === '')) {
    addSpecIssue(ctx, [...base, 'name'], specMsg('spec.mustBeNonEmptyText'));
  }
  if (delimiters !== undefined && !delimitersAreValid(delimiters)) {
    addSpecIssue(ctx, [...base, 'delimiters'], specMsg('spec.inlineDelimiters'));
  }
  if (entities !== undefined && typeof entities !== 'boolean') {
    addSpecIssue(ctx, [...base, 'entities'], specMsg('spec.mustBeBoolean'));
  }
}

function checkFormat(
  format: unknown,
  base: Path,
  seen: Set<string>,
  ctx: z.RefinementCtx,
): void {
  if (!isRecord(format)) return addSpecIssue(ctx, base, specMsg('spec.mustBeObject'));
  for (const key of Object.keys(format)) {
    if (!FORMAT_KEYS.includes(key)) {
      addSpecIssue(ctx, [...base, key], specMsg('spec.inlineKeyUnknown', { key }));
    }
  }
  checkId(format.id, [...base, 'id'], seen, ctx);
  checkFormatOptions(format, base, ctx);
  checkTags(format.tags, [...base, 'tags'], ctx);
}

/** Checks the root key `inlineFormats`: the version, the list, each format and each tag. */
export function checkInlineFormats(spec: InlineFormatsHost, ctx: z.RefinementCtx): void {
  const value = spec.inlineFormats;
  if (value === undefined) return;
  if (spec.formatVersion < INLINE_FORMATS_VERSION) {
    return addSpecIssue(
      ctx,
      ROOT,
      specMsg('spec.onlyFormat', { version: String(INLINE_FORMATS_VERSION) }),
    );
  }
  if (!Array.isArray(value)) {
    return addSpecIssue(ctx, ROOT, specMsg('spec.inlineFormatsShape'));
  }
  if (value.length === 0) return addSpecIssue(ctx, ROOT, specMsg('spec.notEmptyList'));
  const seen = new Set<string>();
  value.forEach((format, i) => checkFormat(format, [...ROOT, i], seen, ctx));
}
