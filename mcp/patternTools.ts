import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  DEFAULT_PATTERN_LIMIT,
  MAX_PATTERN_LIMIT,
  NO_PATTERNS_HINT,
  projectIndex,
  projectScreens,
  qualifiedType,
  qualifyTree,
  rankPatterns,
  readPatternFile,
  summarizePattern,
  type PatternCandidate,
  type PatternFacts,
  type PatternFailure,
  type PatternRead,
  type Ranked,
  type ScreenCandidate,
  type SpecPattern,
} from '../src/model';
import {
  checkQuery,
  checkScope,
  componentsOf,
  packagesInScope,
  type ScopeArgs,
} from './componentSearch';
import { checkPatternNodes } from '../src/model/libraryPatterns';
import { MAX_DOC_BYTES } from './docFiles';
import { ToolError } from './errors';
import { Refs } from './items';
import type { PackageSource } from './library';
import type { Roots } from './paths';

// `list_patterns` and `get_pattern` (stage #3591, SP3, decisions 16 to 19): what the libraries in scope say
// about screens and what the project already has. Read-only. The ranking lives in `src/model/patternSearch.ts`
// and the project's screens in `src/model/projectScreens.ts`; this file opens the libraries in scope (the helper
// `search_components` uses), reads the pattern files and the documents and builds the JSON.

type Json = Record<string, unknown>;

export interface PatternToolDeps {
  readonly roots: Roots;
  readonly respond: (produce: () => Promise<Json>) => Promise<CallToolResult>;
}

export interface ListPatternsArgs extends ScopeArgs {
  query?: string | undefined;
  containerClasses?: Record<string, string> | undefined;
  limit?: number | undefined;
}

export interface GetPatternArgs extends ScopeArgs {
  id: string;
}

const invalid = (message: string, details?: Record<string, unknown>) =>
  new ToolError('invalid-arguments', message, details);

// ---------------------------------------------------------------------------------------
// The patterns of a library
// ---------------------------------------------------------------------------------------

/** A pattern of a library in scope with what was read of its files. */
interface Loaded {
  readonly candidate: PatternCandidate;
  readonly source: PackageSource;
  /** The package path of the pattern file. */
  readonly target: string;
  readonly text: string | null;
}

const qualifiedId = (specId: string, pattern: SpecPattern): string =>
  `${specId}/${pattern.id}`;

async function documentOf(
  source: PackageSource,
  pattern: SpecPattern,
): Promise<string | undefined> {
  if (pattern.doc === undefined) return undefined;
  const text = await source.read(source.resolve(pattern.doc));
  return text !== null && Buffer.byteLength(text, 'utf8') <= MAX_DOC_BYTES
    ? text
    : undefined;
}

/** Every pattern of the packages, in the applied order and the file order, with its file and document read. */
async function loadPatterns(sources: readonly PackageSource[]): Promise<Loaded[]> {
  const out: Loaded[] = [];
  for (const source of sources) {
    for (const pattern of source.spec.patterns ?? []) {
      const target = source.resolve(pattern.file);
      out.push({
        candidate: {
          specId: source.spec.id,
          pattern,
          document: await documentOf(source, pattern),
        },
        source,
        target,
        text: await source.read(target),
      });
    }
  }
  return out;
}

function factsOf(loaded: Loaded): PatternFacts | PatternFailure {
  if (loaded.text === null)
    return { error: `the pattern file is not in the package: ${loaded.target}` };
  return summarizePattern(loaded.text, loaded.candidate.specId);
}

/** The entry of a pattern, as `list_patterns` writes it (`score` and `why` only with a question). */
function entryOf(ranked: Ranked<PatternCandidate>, loaded: Loaded, asking: boolean): Json {
  const { specId, pattern } = ranked.item;
  return {
    id: qualifiedId(specId, pattern),
    name: pattern.name,
    ...(pattern.description === undefined ? {} : { description: pattern.description }),
    ...(pattern.when === undefined ? {} : { when: pattern.when }),
    ...(pattern.whenNot === undefined ? {} : { whenNot: pattern.whenNot }),
    ...(pattern.aliases === undefined ? {} : { aliases: pattern.aliases }),
    ...(pattern.appliesIn === undefined ? {} : { appliesIn: pattern.appliesIn }),
    ...factsOf(loaded),
    hasDoc: pattern.doc !== undefined,
    ...(asking ? { score: ranked.score, why: ranked.why } : {}),
  };
}

function librariesView(sources: readonly PackageSource[]): Json[] {
  return sources.map((source) => {
    const count = (source.spec.patterns ?? []).length;
    return {
      spec: source.spec.id,
      name: source.spec.name,
      patterns: count,
      ...(count === 0 ? { hint: NO_PATTERNS_HINT } : {}),
    };
  });
}

// ---------------------------------------------------------------------------------------
// The project's screens
// ---------------------------------------------------------------------------------------

interface ScreenView extends ScreenCandidate {
  readonly json: Json;
}

function screensOf(refs: Refs, specId: string | undefined): ScreenView[] {
  const p = refs.project;
  const { containers, pages } = projectIndex(p);
  return projectScreens(p, { specId }).map((screen) => {
    const container = containers.get(screen.containerId)!;
    const page = pages.get(container.pageId);
    const name = refs.imageLabel(container.id);
    return {
      name,
      effectiveClasses: screen.effectiveClasses,
      json: {
        ref: refs.ref('i', container.id),
        name,
        page: page === undefined ? null : { id: page.id, name: page.name },
        width: container.width,
        height: container.height,
        effectiveClasses: screen.effectiveClasses,
        trees: screen.trees,
        nodes: screen.nodes,
        roots: screen.roots,
        ...(screen.variants.length === 0
          ? {}
          : { variants: screen.variants.map((id) => refs.ref('i', id)) }),
      },
    };
  });
}

// ---------------------------------------------------------------------------------------
// list_patterns
// ---------------------------------------------------------------------------------------

function checkListArguments(args: ListPatternsArgs): void {
  checkScope(args);
  checkQuery(args.query);
  const { limit } = args;
  if (
    limit !== undefined &&
    !(Number.isInteger(limit) && limit >= 1 && limit <= MAX_PATTERN_LIMIT)
  )
    throw invalid(`\`limit\` is a whole number from 1 to ${MAX_PATTERN_LIMIT}`);
}

/** The tool: validates the arguments, opens the libraries in scope, ranks and builds the answer. */
export async function listPatterns(roots: Roots, args: ListPatternsArgs): Promise<Json> {
  checkListArguments(args);
  const { sources, project } = await packagesInScope(roots, args);
  const loaded = await loadPatterns(sources);
  const screens = project === undefined ? [] : screensOf(new Refs(project.loaded), args.specId);
  const ranking = rankPatterns(
    loaded.map((l) => l.candidate),
    screens,
    { query: args.query, containerClasses: args.containerClasses, limit: args.limit },
  );
  const byCandidate = new Map(loaded.map((l) => [l.candidate, l]));
  const { asking } = ranking;
  return {
    ...(args.query === undefined
      ? {}
      : {
          query: args.query,
          interpreted: ranking.interpreted,
          unmatched: ranking.unmatched,
        }),
    patterns: ranking.patterns.map((r) => entryOf(r, byCandidate.get(r.item)!, asking)),
    ...(project === undefined
      ? {}
      : {
          screens: ranking.screens.map((r) => ({
            ...r.item.json,
            ...(asking ? { score: r.score, why: r.why } : {}),
          })),
        }),
    more: ranking.more,
    libraries: librariesView(sources),
    ...(ranking.hint === undefined ? {} : { hint: ranking.hint }),
  };
}

// ---------------------------------------------------------------------------------------
// get_pattern
// ---------------------------------------------------------------------------------------

/** The pattern an id names: `<specId>/<patternId>`, or the bare id when only one library in scope has it. */
function findPattern(loaded: readonly Loaded[], id: string): Loaded {
  const available = loaded.map((l) => qualifiedId(l.candidate.specId, l.candidate.pattern));
  const slash = id.indexOf('/');
  const matches = loaded.filter((l) => {
    const { specId, pattern } = l.candidate;
    return slash < 0
      ? pattern.id === id
      : specId === id.slice(0, slash) && pattern.id === id.slice(slash + 1);
  });
  if (matches.length === 0)
    throw new ToolError('not-found', `no pattern ${id} in the libraries in scope`, {
      available,
    });
  if (matches.length > 1)
    throw invalid(`the id ${id} is in more than one library: write <specId>/<patternId>`, {
      matches: matches.map((l) => qualifiedId(l.candidate.specId, l.candidate.pattern)),
    });
  return matches[0]!;
}

interface Problem {
  readonly file: string;
  readonly path: string;
  readonly message: string;
}

const MAX_PROBLEMS = 20;

/** The problems of a pattern file: the shape, then the nodes against the types of the library. */
async function problemsOf(loaded: Loaded, read: PatternRead): Promise<Problem[]> {
  const file = loaded.target;
  const shape = read.problems.map((p) => ({ file, path: p.path, message: p.message }));
  if (shape.length > 0) return shape;
  const { spec } = loaded.source;
  const components = await componentsOf(loaded.source);
  const types = new Map(
    spec.layers.flatMap((layer) => layer.annotationTypes.map((t) => [t.id, t] as const)),
  );
  return checkPatternNodes(read, {
    spec,
    types,
    componentOf: (typeId) => components.get(typeId),
  })
    .filter((issue) => issue.severity === 'error')
    .map((issue) => ({ file, path: issue.path, message: issue.message }));
}

function invalidLibrary(id: string, problems: readonly Problem[]): ToolError {
  const first = problems[0]!;
  return new ToolError(
    'invalid-library',
    `the pattern ${id} has ${problems.length} ${problems.length === 1 ? 'error' : 'errors'} and cannot be read: ${first.path === '' ? '' : `${first.path} `}${first.message}`,
    { errors: problems.slice(0, MAX_PROBLEMS) },
  );
}

/** The tool: finds the pattern, checks its file and returns its tree and states in the form `create_tree` takes. */
export async function getPattern(roots: Roots, args: GetPatternArgs): Promise<Json> {
  checkScope(args);
  if (args.id.trim() === '') throw invalid('`id` is the pattern id, `<specId>/<patternId>`');
  const { sources } = await packagesInScope(roots, args);
  const found = findPattern(await loadPatterns(sources), args.id);
  const { specId, pattern } = found.candidate;
  const id = qualifiedId(specId, pattern);
  if (found.text === null)
    throw invalidLibrary(id, [
      { file: found.target, path: '', message: 'the pattern file is not in the package' },
    ]);
  const read = readPatternFile(found.text);
  const problems = await problemsOf(found, read);
  if (problems.length > 0 || read.file === null) throw invalidLibrary(id, problems);
  const { file } = read;
  const counts = read.trees.map((tree) => tree.nodes.length);
  return {
    id,
    name: pattern.name,
    ...(pattern.description === undefined ? {} : { description: pattern.description }),
    ...(pattern.when === undefined ? {} : { when: pattern.when }),
    ...(pattern.whenNot === undefined ? {} : { whenNot: pattern.whenNot }),
    ...(pattern.aliases === undefined ? {} : { aliases: pattern.aliases }),
    ...(pattern.appliesIn === undefined ? {} : { appliesIn: pattern.appliesIn }),
    file: pattern.file,
    ...(found.candidate.document === undefined ? {} : { doc: found.candidate.document }),
    root: qualifiedType(specId, file.tree.type),
    nodes: counts[0] ?? 0,
    tree: qualifyTree(file.tree, specId),
    states: file.states.map((state, i) => ({
      id: state.id,
      ...(state.name === undefined ? {} : { name: state.name }),
      tree: qualifyTree(state.tree, specId),
      nodes: counts[i + 1] ?? 0,
    })),
  };
}

// ---------------------------------------------------------------------------------------
// The registration
// ---------------------------------------------------------------------------------------

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

export const LIST_PATTERNS_DESCRIPTION =
  "Lists the screen patterns of the libraries in scope and, with `project`, the screens the project already has, and ranks them by a question. A pattern is the library's example of a screen, not a rule: each entry says what the library wrote about it (`name`, `description`, `when`, `whenNot`, `aliases`, `appliesIn`, `hasDoc`) and what its file holds (`root`, the type of the root; `nodes`, the number of nodes; `states`, the ids of its other states); a pattern whose file does not load keeps its entry with `error` in place of those three. It returns no tree: `get_pattern` returns one. " +
  'With `project`, `screens` lists the containers that hold at least one materialized tree: `ref`, `name`, `page`, `width`, `height`, `effectiveClasses`, `trees`, `nodes`, `roots` (the type of each root) and `variants` (the other containers of its variant group, as in get_project); with `specId`, only those with an instance of that library. A project screen is read with `get_tree` and its `ref`, in the form `create_tree` takes; the entry carries no tree. ' +
  'Libraries in scope: `project` (every applied specialization, in the applied order), `project` + `specId` (one), or `path` (a package folder or a specialization file inside the roots, for a library not applied yet; the answer has no `screens`). `libraries` lists each library in scope with its number of patterns and, for one that declares none, a `hint`: a library with no pattern is not an error and gets no warning. ' +
  'A `query` (1 to 200 characters) ranks the entries: a pattern by its id or name (weight 6), an alias (5), `when` (4), its description (3) and the headings and opening paragraph of its document (2); a screen by the name of its container (6). Each ranked entry carries `score` and `why` (`words`, `in`, `weight`); `whenNot` is returned and never read; an entry that matched nothing is left out, and `unmatched` lists the words nothing matched. `containerClasses` (`{ "<set>": "<class>" }`, as `effectiveClasses` of get_container) leaves out a pattern whose `appliesIn` names the set without the class and a screen whose effective classes have the set with another class. Without a `query` the patterns come in library and file order and the screens in the order of the project. `limit` is 1 to 50, default 20, on each list; `more` counts what it left out of each. ' +
  'Read-only: it writes nothing, and it does not choose a screen, convert a pattern or create one. Errors: `invalid-arguments` (the scope, a `query` or `limit` out of range), `not-found` for a `specId` that is not applied.';

export const GET_PATTERN_DESCRIPTION =
  "Reads one screen pattern of a library: the entry as the library wrote it (`name`, `description`, `when`, `whenNot`, `aliases`, `appliesIn`, `file`), the text of its document in `doc` (when it has one), `root`, `nodes`, the `tree` and each state (`states`: `id`, `name`, `tree`, `nodes`). A pattern is the library's example of a screen, not a rule. Every node `type` is written `<specId>/<typeId>`, also when the file wrote it bare, so `tree` and the tree of each state are input of `create_tree` in a project where the library is applied. " +
  "`id` is `<specId>/<patternId>` (as `list_patterns` writes it) or the bare pattern id when only one library in scope has it. Libraries in scope: `project` (every applied specialization), `project` + `specId` (one) or `path` (a package folder or a specialization file inside the roots). Read-only: it writes nothing and it does not create the screen. Errors: `invalid-arguments` (the scope; the bare id of two libraries, with their ids in `matches`), `not-found` (an id nobody has, with the ids that exist in `available`; a `specId` that is not applied) and `invalid-library` when the pattern file has an error (the issues, with `file`, `path` and `message`).";

export function registerPatternTools(server: McpServer, deps: PatternToolDeps): void {
  const { roots, respond } = deps;
  const scope = {
    project: z
      .string()
      .optional()
      .describe(
        'Project (name or folder): every applied specialization is in scope, or one with `specId`.',
      ),
    specId: z
      .string()
      .optional()
      .describe('Id of one applied specialization (needs `project`), see get_project.'),
    path: z
      .string()
      .optional()
      .describe(
        'A package folder or a specialization file inside the roots, for a library not applied yet. Not with `project` or `specId`.',
      ),
  };

  server.registerTool(
    'list_patterns',
    {
      description: LIST_PATTERNS_DESCRIPTION,
      inputSchema: {
        ...scope,
        query: z
          .string()
          .optional()
          .describe(
            'What the screen is, in words (1 to 200 characters): "a list of people with a search field".',
          ),
        containerClasses: z
          .record(z.string(), z.string())
          .optional()
          .describe(
            'The classes of the container the screen goes in, set id → class id (as `effectiveClasses` of get_container).',
          ),
        limit: z
          .number()
          .optional()
          .describe(
            `Most entries of each list: a whole number from 1 to ${MAX_PATTERN_LIMIT} (default ${DEFAULT_PATTERN_LIMIT}).`,
          ),
      },
      annotations: READ_ONLY,
    },
    (args) => respond(() => listPatterns(roots, args)),
  );

  server.registerTool(
    'get_pattern',
    {
      description: GET_PATTERN_DESCRIPTION,
      inputSchema: {
        id: z
          .string()
          .describe(
            '`<specId>/<patternId>`, or the bare pattern id when only one library in scope has it.',
          ),
        ...scope,
      },
      annotations: READ_ONLY,
    },
    (args) => respond(() => getPattern(roots, args)),
  );
}
