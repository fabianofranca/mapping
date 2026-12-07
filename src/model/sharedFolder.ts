import { z } from 'zod';
import { normalizeIsoDate } from './schema';
import { formatSpecPath, type SpecIssue } from './spec';

// The shared folder (stage #4378, decisions 11 to 14): a folder outside the projects, marked by a
// small file with its id, whose `people/` holds the team's profiles. A project declares it in
// `shared.json`, next to `mapping.json` and `people/`. The zod schemas here are the source of truth;
// reading returns the errors with the exact path (`path: message`), as `parsePersonText` does.
// Pure: no DOM or Node. Whoever writes (the app session) stays outside the model.

/** The project's declaration, at the root of the project folder. */
export const SHARED_LINK_FILE = 'shared.json';
/** The marker of a shared folder, at the root of the shared folder. */
export const SHARED_MARKER_FILE = 'mapping-shared.json';
export const SHARED_LINK_FORMAT = 'mapping-shared-link';
export const SHARED_MARKER_FORMAT = 'mapping-shared';
/** Both formats start at version 1. */
export const SHARED_FORMAT_VERSION = 1;

/** Shared folder id: `[A-Za-z0-9._-]`, not starting with a dot, at most 64 characters. */
export const SHARED_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** The layout of `examples/workspace/`: `projects/<name>/` next to `shared/`. */
export const DEFAULT_SHARED_PATH = '../../shared';

const SHARED_PATH_MAX = 1024;

export interface SharedLink {
  readonly format: typeof SHARED_LINK_FORMAT;
  readonly formatVersion: typeof SHARED_FORMAT_VERSION;
  /** The id of the shared folder's marker. */
  readonly id: string;
  /** Relative path from the project folder to the shared folder (`isValidSharedPath`), normalized. */
  readonly path: string;
}

export interface SharedMarker {
  readonly format: typeof SHARED_MARKER_FORMAT;
  readonly formatVersion: typeof SHARED_FORMAT_VERSION;
  readonly id: string;
  /** ISO 8601 in UTC. */
  readonly createdAt: string;
}

// ---------------------------------------------------------------------------
// The path rule

function hasForbiddenChar(path: string): boolean {
  for (let i = 0; i < path.length; i++) {
    const code = path.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
    if (path[i] === '\\' || path[i] === ':') return true;
  }
  return false;
}

/** Drops one trailing `/`. */
export function normalizeSharedPath(path: string): string {
  return path.endsWith('/') ? path.slice(0, -1) : path;
}

/**
 * A relative path with `/` separators that leaves the project: one or more leading `..` and then at
 * least one name segment (`../shared`, `../../team/shared`). No `.`, no `..` after a name, no empty
 * segment (one trailing `/` is accepted and dropped by `normalizeSharedPath`), no `\`, no `:`, no
 * control character, at most 1024 characters.
 */
export function isValidSharedPath(path: string): boolean {
  if (path.length > SHARED_PATH_MAX || hasForbiddenChar(path)) return false;
  const segments = normalizeSharedPath(path).split('/');
  let up = 0;
  while (segments[up] === '..') up++;
  const names = segments.slice(up);
  if (up === 0 || names.length === 0) return false;
  return names.every((s) => s !== '' && s !== '.' && s !== '..');
}

// ---------------------------------------------------------------------------
// Validation (zod)

const sharedId = /* @__PURE__ */ z
  .string()
  .regex(SHARED_ID_RE, 'invalid id; use [A-Za-z0-9._-], not starting with a dot');

const sharedPath = /* @__PURE__ */ z
  .string({
    error: 'invalid path; use a relative path that leaves the project, like ../../shared',
  })
  .refine(isValidSharedPath, {
    error: 'invalid path; use a relative path that leaves the project, like ../../shared',
  })
  .transform(normalizeSharedPath);

const isoDate = /* @__PURE__ */ z.iso
  .datetime({ offset: true, error: 'invalid date; use ISO 8601 (UTC)' })
  .transform(normalizeIsoDate);

const versionLiteral = /* @__PURE__ */ z.literal(SHARED_FORMAT_VERSION, {
  error: `must be ${SHARED_FORMAT_VERSION}`,
});

export const sharedLinkSchema = /* @__PURE__ */ z.object({
  format: z.literal(SHARED_LINK_FORMAT, { error: `must be "${SHARED_LINK_FORMAT}"` }),
  formatVersion: versionLiteral,
  id: sharedId,
  path: sharedPath,
});

export const sharedMarkerSchema = /* @__PURE__ */ z.object({
  format: z.literal(SHARED_MARKER_FORMAT, { error: `must be "${SHARED_MARKER_FORMAT}"` }),
  formatVersion: versionLiteral,
  id: sharedId,
  createdAt: isoDate,
});

interface Failure {
  readonly ok: false;
  readonly issues: SpecIssue[];
  readonly errors: string[];
}

export type SharedLinkParseResult =
  { readonly ok: true; readonly link: SharedLink } | Failure;

export type SharedMarkerParseResult =
  { readonly ok: true; readonly marker: SharedMarker } | Failure;

function failure(issues: SpecIssue[]): Failure {
  return {
    ok: false,
    issues,
    errors: issues.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message)),
  };
}

function jsonFailure(e: unknown): Failure {
  const message = `invalid JSON: ${e instanceof Error ? e.message : String(e)}`;
  return failure([{ path: '', message }]);
}

function issuesOf(error: z.ZodError): SpecIssue[] {
  return error.issues.map((i) => ({ path: formatSpecPath(i.path), message: i.message }));
}

/** Validates an already parsed JSON; errors in the format `path: message`. */
export function parseSharedLink(data: unknown): SharedLinkParseResult {
  const result = sharedLinkSchema.safeParse(data);
  if (result.success) return { ok: true, link: result.data as SharedLink };
  return failure(issuesOf(result.error));
}

/** Validates an already parsed JSON; errors in the format `path: message`. */
export function parseSharedMarker(data: unknown): SharedMarkerParseResult {
  const result = sharedMarkerSchema.safeParse(data);
  if (result.success) return { ok: true, marker: result.data as SharedMarker };
  return failure(issuesOf(result.error));
}

/** Reads the text of `shared.json`. */
export function parseSharedLinkText(text: string): SharedLinkParseResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return jsonFailure(e);
  }
  return parseSharedLink(data);
}

/** Reads the text of `mapping-shared.json`. */
export function parseSharedMarkerText(text: string): SharedMarkerParseResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return jsonFailure(e);
  }
  return parseSharedMarker(data);
}

// ---------------------------------------------------------------------------
// Writing

/** Text of `shared.json`: keys always in the same order, 2-space indentation and a line break at the end. */
export function serializeSharedLink(link: SharedLink): string {
  const canonical = {
    format: link.format,
    formatVersion: link.formatVersion,
    id: link.id,
    path: normalizeSharedPath(link.path),
  };
  return `${JSON.stringify(canonical, null, 2)}\n`;
}

/** Text of `mapping-shared.json`, in the same canonical form. */
export function serializeSharedMarker(marker: SharedMarker): string {
  const canonical = {
    format: marker.format,
    formatVersion: marker.formatVersion,
    id: marker.id,
    createdAt: marker.createdAt,
  };
  return `${JSON.stringify(canonical, null, 2)}\n`;
}

export interface CreateSharedMarkerArgs {
  /** The id of the new shared folder (a UUID the app makes). */
  readonly id: string;
  /** Creation time, ISO 8601. */
  readonly at: string;
}

/** The marker of a folder that becomes shared; throws `Error` with the errors of the format when `id` or `at` is invalid. */
export function createSharedMarker(args: CreateSharedMarkerArgs): SharedMarker {
  const result = parseSharedMarker({
    format: SHARED_MARKER_FORMAT,
    formatVersion: SHARED_FORMAT_VERSION,
    id: args.id,
    createdAt: args.at,
  });
  if (!result.ok) throw new Error(result.errors.join('; '));
  return result.marker;
}
