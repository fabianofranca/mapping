import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  ACCESSIBILITY_ROLES,
  DEFAULT_SEARCH_LIMIT,
  MAX_QUERY_CHARS,
  MAX_QUERY_UNITS,
  MAX_SEARCH_LIMIT,
  VOCABULARY,
  hasClasses,
  questionUnits,
  searchComponents,
  type ComponentFile,
  type ComponentMatch,
  type EmphasisLevel,
  type LibraryCoverage,
  type SearchLibrary,
  type SearchRequest,
} from '../src/model';
import { loadComponent } from './componentTools';
import { MAX_DOC_BYTES } from './docFiles';
import { ToolError } from './errors';
import {
  listPackageFiles,
  packageByPath,
  packageOfProject,
  type PackageSource,
} from './library';
import type { Roots } from './paths';
import { findProject, loadProject, type LoadedProject } from './projects';

// `search_components` (stage #3588, FC3, decisions 9, 13 and 14): the candidates of a purpose, ranked, with
// why each matched. Read-only. The ranking, the filters and the answer live in `src/model/componentSearch/`;
// this file only opens the libraries in scope, reads the component files and the package documents and builds
// the JSON. Nothing a library lacks is an error.

type Json = Record<string, unknown>;

export interface ComponentSearchDeps {
  readonly roots: Roots;
  readonly respond: (produce: () => Promise<Json>) => Promise<CallToolResult>;
}

export interface ComponentSearchArgs {
  project?: string | undefined;
  specId?: string | undefined;
  path?: string | undefined;
  query?: string | undefined;
  role?: string | undefined;
  kind?: string | undefined;
  emphasis?: string | undefined;
  containerClasses?: Record<string, string> | undefined;
  layer?: string | undefined;
  limit?: number | undefined;
}

const EMPHASIS_LEVELS: readonly EmphasisLevel[] = ['high', 'medium', 'low'];
const ROLES: readonly string[] = ACCESSIBILITY_ROLES.filter((role) => role !== 'none');
const KINDS: readonly string[] = VOCABULARY.filter((g) => g.kind === 'component').map(
  (g) => g.id,
);

const invalid = (message: string, details?: Record<string, unknown>) =>
  new ToolError('invalid-arguments', message, details);

/** The arguments that choose the libraries in scope (shared with `list_patterns`, `get_pattern` and `translate_roles`). */
export interface ScopeArgs {
  project?: string | undefined;
  specId?: string | undefined;
  path?: string | undefined;
}

export function checkScope(args: ScopeArgs): void {
  if (
    args.path !== undefined &&
    (args.project !== undefined || args.specId !== undefined)
  )
    throw invalid('`path` cannot go with `project` or `specId`');
  if (args.specId !== undefined && args.project === undefined)
    throw invalid('`specId` needs `project`');
  if (args.path === undefined && args.project === undefined)
    throw invalid(
      'give `project` (every applied specialization, or one with `specId`) or `path`',
    );
}

function checkOneOf(
  name: string,
  value: string | undefined,
  available: readonly string[],
) {
  if (value === undefined || available.includes(value)) return;
  throw invalid(`unknown ${name}: ${value}`, { available: [...available] });
}

export function checkQuery(query: string | undefined): void {
  if (query === undefined) return;
  if (query.trim() === '' || query.length > MAX_QUERY_CHARS)
    throw invalid(`\`query\` is 1 to ${MAX_QUERY_CHARS} characters`);
  if (questionUnits(query).length > MAX_QUERY_UNITS)
    throw invalid(`\`query\` has more than ${MAX_QUERY_UNITS} words that carry meaning`);
}

function hasFilter(args: ComponentSearchArgs): boolean {
  return (
    [args.role, args.kind, args.emphasis, args.layer].some(
      (value) => value !== undefined,
    ) || hasClasses(args.containerClasses)
  );
}

function checkArguments(args: ComponentSearchArgs): void {
  checkScope(args);
  if (args.query === undefined && !hasFilter(args))
    throw invalid(
      'give a `query` or at least one filter (`role`, `kind`, `emphasis`, `containerClasses` or `layer`)',
    );
  checkQuery(args.query);
  checkOneOf('role', args.role, ROLES);
  checkOneOf('kind', args.kind, KINDS);
  checkOneOf('emphasis', args.emphasis, EMPHASIS_LEVELS);
  const { limit } = args;
  if (
    limit !== undefined &&
    !(Number.isInteger(limit) && limit >= 1 && limit <= MAX_SEARCH_LIMIT)
  )
    throw invalid(`\`limit\` is a whole number from 1 to ${MAX_SEARCH_LIMIT}`);
}

/** The component file of each type that loads; a file that is missing or does not load is skipped. */
export async function componentsOf(
  source: PackageSource,
): Promise<Map<string, ComponentFile>> {
  const found = new Map<string, ComponentFile>();
  for (const layer of source.spec.layers) {
    for (const type of layer.annotationTypes) {
      const loaded = await loadComponent(source, type);
      if (loaded?.component !== undefined) found.set(type.id, loaded.component);
    }
  }
  return found;
}

/** The package `.md` of each type that has one in the package; an external or missing document is skipped. */
async function documentsOf(source: PackageSource): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (const layer of source.spec.layers) {
    for (const type of layer.annotationTypes) {
      if (type.component === undefined || typeof type.doc !== 'string') continue;
      const text = await source.read(source.resolve(type.doc));
      if (text !== null && Buffer.byteLength(text, 'utf8') <= MAX_DOC_BYTES)
        found.set(type.id, text);
    }
  }
  return found;
}

/** A source whose `read` answers each path once: types that share a component file or a document read it once. */
function memoized(source: PackageSource): PackageSource {
  const reads = new Map<string, Promise<string | null>>();
  return {
    ...source,
    read: (path) => {
      let pending = reads.get(path);
      if (pending === undefined) {
        pending = source.read(path);
        reads.set(path, pending);
      }
      return pending;
    },
  };
}

/** The library as the search reads it; the files of the package are read once per call. */
export async function libraryOf(opened: PackageSource): Promise<SearchLibrary> {
  const source = memoized(opened);
  return {
    spec: source.spec,
    components: await componentsOf(source),
    documents: await documentsOf(source),
  };
}

/** The packages the request is about and, by `project`, the project they were read from. */
export interface PackageScope {
  readonly sources: PackageSource[];
  /** By `project`: the loaded project and the file of the applied copy behind each source. */
  readonly project?: {
    readonly loaded: LoadedProject;
    readonly files: readonly string[];
  };
}

/**
 * The packages the request is about, in order: every applied specialization, one by `specId`, or one by `path`
 * (decision 9 of #3588, decision 16 of #3591). The scope, the `not-found` of a `specId` and the copy that is
 * missing or invalid are the same for every tool that takes these arguments.
 */
export async function packagesInScope(
  roots: Roots,
  args: ScopeArgs,
): Promise<PackageScope> {
  if (args.path !== undefined)
    return { sources: [await packageByPath(roots, args.path)] };
  const location = await findProject(roots, args.project!);
  const loaded = await loadProject(roots, location);
  const all = loaded.project.specializations;
  const applied = all.filter((s) => args.specId === undefined || s.id === args.specId);
  if (args.specId !== undefined && applied.length === 0) {
    throw new ToolError('not-found', `specialization not applied: ${args.specId}`, {
      applied: all.map((s) => s.id),
    });
  }
  if (args.specId !== undefined && applied[0]?.spec === null) {
    throw new ToolError(
      'not-found',
      `the copy of the specialization is missing or invalid: ${args.specId}`,
      { applied: all.map((s) => s.id) },
    );
  }
  const sources: PackageSource[] = [];
  const files: string[] = [];
  for (const s of applied) {
    // A copy that is missing or invalid has no specialization and is left out.
    if (s.spec === null) continue;
    sources.push(packageOfProject(roots, location.dir, s.file, s.spec));
    files.push(s.file);
  }
  return { sources, project: { loaded, files } };
}

/** The libraries in scope and the ids of those a `sheet` can draw (`null`: all, a library by `path`). */
interface Scope {
  readonly libraries: SearchLibrary[];
  readonly sheets: ReadonlySet<string> | null;
}

/** The libraries the request is about, as the search reads them. */
async function librariesInScope(roots: Roots, args: ComponentSearchArgs): Promise<Scope> {
  const { sources, project } = await packagesInScope(roots, args);
  const libraries: SearchLibrary[] = [];
  for (const source of sources) libraries.push(await libraryOf(source));
  if (project === undefined) return { libraries, sheets: null };
  const sheets = new Set<string>();
  for (const [i, source] of sources.entries()) {
    // `render_catalog` draws only a copy that is a package folder: a single file gets no `sheet`.
    if (
      (await listPackageFiles(roots, project.loaded.location.dir, project.files[i]!)) !==
      null
    )
      sheets.add(source.spec.id);
  }
  return { libraries, sheets };
}

function requestOf(args: ComponentSearchArgs): SearchRequest {
  return {
    query: args.query,
    role: args.role,
    kind: args.kind,
    emphasis: args.emphasis as EmphasisLevel | undefined,
    containerClasses: args.containerClasses,
    layer: args.layer,
    limit: args.limit ?? DEFAULT_SEARCH_LIMIT,
  };
}

interface SheetItem {
  readonly type: string;
  readonly values?: Readonly<Record<string, string>>;
}

/** The matches of one library, in rank order, as the `types` of a `render_catalog` call. */
function sheetTypes(matches: readonly ComponentMatch[], spec: string): SheetItem[] {
  const prefix = `${spec}/`;
  return matches
    .filter((match) => match.type.startsWith(prefix))
    .map((match) => ({
      type: match.type.slice(prefix.length),
      ...(match.values === undefined ? {} : { values: match.values }),
    }));
}

/**
 * Each library entry whose matches are not empty gains `sheet` (decision 20 of stage #3588): the arguments of the
 * `render_catalog` call that draws its matches in rank order, so the agent searches, then looks, in two calls.
 */
function withSheets(
  libraries: readonly LibraryCoverage[],
  matches: readonly ComponentMatch[],
  args: ComponentSearchArgs,
  drawable: ReadonlySet<string> | null,
): Json[] {
  return libraries.map((library) => {
    const types = sheetTypes(matches, library.spec);
    if (types.length === 0 || (drawable !== null && !drawable.has(library.spec)))
      return { ...library };
    const scope =
      args.path !== undefined
        ? { path: args.path }
        : { project: args.project, specId: library.spec };
    return { ...library, sheet: { ...scope, types } };
  });
}

/** The tool: validates the arguments, opens the libraries in scope and builds the answer. */
export async function componentSearch(
  roots: Roots,
  args: ComponentSearchArgs,
): Promise<Json> {
  checkArguments(args);
  const { libraries, sheets } = await librariesInScope(roots, args);
  const result = searchComponents(libraries, requestOf(args));
  return {
    ...(args.query === undefined ? {} : { query: args.query }),
    interpreted: result.interpreted,
    unmatched: result.unmatched,
    matches: result.matches,
    more: result.more,
    libraries: withSheets(result.libraries, result.matches, args, sheets),
    ...(result.hint === undefined ? {} : { hint: result.hint }),
  };
}

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

export const SEARCH_COMPONENTS_DESCRIPTION =
  'Finds the library types for a purpose, in one call: ask in words ("the main action of the screen", "a field to type an email") and get the candidates of every library in scope, ranked, each with why it matched (`why`: the words and where they matched, with the weight), when to use it (`when`, `whenNot`, `related`), the field `values` that answer the question, what it needs to be instantiated (`slots`, `required`, `examples`, `hasDoc`) and `appliesIn`. ' +
  "It reads each type's name, its `usage` (when, aliases, emphasis), its role, its description, its fields and options (the columns of a `table` field too), its slots, the headings and first paragraph of its package document and its examples, and a neutral vocabulary for the role (button, switch, textbox…), the kind (list-item, divider, chip…) and the emphasis (main, secondary, quiet…) of a question. Every role, kind and emphasis the server inferred says so in `source` (`declared` or `inferred`): an inferred value is a guess, say so when you rely on it. It never refuses a library: a library with no `usage`, no description, no document or no package only gives poorer answers, and `libraries[].usage` says how many of its types declare `usage` (`declared`, `of`, `missing`) and what to declare. " +
  'Libraries in scope: `project` (every applied specialization, in the applied order), `project` + `specId` (one), or `path` (a package folder or a specialization file inside the roots, for a library not applied yet). At least one of `query` (1 to 200 characters) and the filters `role`, `kind`, `emphasis` (`high`, `medium`, `low`), `containerClasses` (`{ "<set>": "<class>" }`, as `effectiveClasses` of get_container: leaves out a type whose `appliesIn` names the set without the class) and `layer` (a layer id); with filters and no `query` the matches come in library and file order with score 0. `limit` is 1 to 20, default 5; `more` counts what it left out. With no match: `matches: []`, `unmatched` (the words nothing matched) and a `hint`. Each library entry with matches carries `sheet`: the ready arguments of the `render_catalog` call that draws its matches in rank order (`{ path }` or `{ project, specId }`, and `types` as `{ type, values? }`), so you can search, then look, in two calls: pass it to render_catalog unchanged. Only the types with a component are searched. Read-only. Errors: `invalid-arguments` (the scope, no `query` and no filter, an unknown `role`, `kind` or `emphasis` with the valid ones in `available`, a `query` or `limit` out of range), `not-found` for a `specId` that is not applied.';

export function registerComponentSearchTools(
  server: McpServer,
  deps: ComponentSearchDeps,
): void {
  const { roots, respond } = deps;

  server.registerTool(
    'search_components',
    {
      description: SEARCH_COMPONENTS_DESCRIPTION,
      inputSchema: {
        project: z
          .string()
          .optional()
          .describe(
            'Project (name or folder): every applied specialization is in scope, or one with `specId`.',
          ),
        specId: z
          .string()
          .optional()
          .describe(
            'Id of one applied specialization (needs `project`), see get_project.',
          ),
        path: z
          .string()
          .optional()
          .describe(
            'A package folder or a specialization file inside the roots, for a library not applied yet. Not with `project` or `specId`.',
          ),
        query: z
          .string()
          .optional()
          .describe(
            `What you need, in words (1 to ${MAX_QUERY_CHARS} characters): "the main action of the screen", "a field to type an email", "loading indicator".`,
          ),
        role: z
          .string()
          .optional()
          .describe(
            `Keep the types whose role is this one (declared or inferred): ${ROLES.join(', ')}.`,
          ),
        kind: z
          .string()
          .optional()
          .describe(
            `Keep the types of this kind (inferred from the name): ${KINDS.join(', ')}.`,
          ),
        emphasis: z
          .string()
          .optional()
          .describe(
            'Keep the types that have this emphasis level: `high`, `medium` or `low` (the level itself, or an option of the field that carries it).',
          ),
        containerClasses: z
          .record(z.string(), z.string())
          .optional()
          .describe(
            'The classes of the container the type goes in, set id → class id (as `effectiveClasses` of get_container).',
          ),
        layer: z
          .string()
          .optional()
          .describe('Keep the types of the layer with this id.'),
        limit: z
          .number()
          .optional()
          .describe(
            `Most matches: a whole number from 1 to ${MAX_SEARCH_LIMIT} (default ${DEFAULT_SEARCH_LIMIT}).`,
          ),
      },
      annotations: READ_ONLY,
    },
    (args) => respond(() => componentSearch(roots, args)),
  );
}
