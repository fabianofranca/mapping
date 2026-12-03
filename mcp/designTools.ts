import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  DESIGN_TOPIC_IDS,
  designRule,
  type DesignComponent,
  type DesignComponents,
  type DesignTopicId,
} from '../src/model';
import { MUST_SHOULD_SENTENCE } from '../src/model/design/guideText';
import { loadComponent } from './componentTools';
import {
  analyse,
  availableRuleIds,
  draftView,
  genericRuleView,
  overviewView,
  ownRuleResult,
  queryView,
  topicView,
  type AnalysedLibrary,
  type ScopedLibrary,
} from './designViews';
import { ToolError } from './errors';
import { packageByPath, type PackageSource } from './library';
import type { Roots } from './paths';
import { findProject, loadProject } from './projects';

// `get_design_guidance` (stage #3585, DG5, decisions 19 to 21): the design guide, what each library in scope
// declares or what the server inferred from it, a rule, a question and the draft of a library's `design`
// section. Read-only, never an error for a library that gives less. The rules, the inference, the draft and
// the search live in `src/model/design/`; `designViews.ts` only builds the JSON.

type Json = Record<string, unknown>;

export interface DesignToolDeps {
  readonly roots: Roots;
  readonly respond: (produce: () => Promise<Json>) => Promise<CallToolResult>;
}

export interface DesignGuidanceArgs {
  project?: string | undefined;
  specId?: string | undefined;
  path?: string | undefined;
  topic?: string | undefined;
  ruleId?: string | undefined;
  query?: string | undefined;
  limit?: number | undefined;
  draft?: boolean | undefined;
}

export const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 20;

const invalid = (message: string) => new ToolError('invalid-arguments', message);

/** The checks that need no library: the combinations of arguments (decision 19). */
function checkArguments(args: DesignGuidanceArgs): void {
  checkLibrarySelectors(args);
  checkModeSelectors(args);
  checkLimit(args);
}

function checkLibrarySelectors(args: DesignGuidanceArgs): void {
  if (
    args.path !== undefined &&
    (args.project !== undefined || args.specId !== undefined)
  )
    throw invalid('`path` cannot go with `project` or `specId`');
  if (args.specId !== undefined && args.project === undefined)
    throw invalid('`specId` needs `project`');
}

function checkModeSelectors(args: DesignGuidanceArgs): void {
  const selectors = [
    args.topic !== undefined,
    args.ruleId !== undefined,
    args.query !== undefined,
    args.draft === true,
  ].filter(Boolean).length;
  if (selectors > 1)
    throw invalid('give at most one of `topic`, `ruleId`, `query` and `draft`');
  if (args.draft === true && args.path === undefined && args.project === undefined)
    throw invalid(DRAFT_NEEDS_ONE);
}

function checkLimit({ limit, query }: DesignGuidanceArgs): void {
  if (limit === undefined) return;
  if (query === undefined) throw invalid('`limit` goes only with `query`');
  if (!(Number.isInteger(limit) && limit >= 1 && limit <= MAX_LIMIT))
    throw invalid(`\`limit\` is a whole number from 1 to ${MAX_LIMIT}`);
}

const DRAFT_NEEDS_ONE =
  '`draft` needs exactly one library: `path`, or `project` and `specId`';

/** The parsed component file of each type of a package that has one; a file that does not load is skipped. */
async function componentsOfPackage(source: PackageSource): Promise<DesignComponents> {
  const found = new Map<string, DesignComponent>();
  for (const layer of source.spec.layers) {
    for (const type of layer.annotationTypes) {
      const loaded = await loadComponent(source, type);
      if (loaded?.component !== undefined) found.set(type.id, loaded.component);
    }
  }
  return found;
}

/** The libraries the request is about: none, every applied one, one by `specId`, or one by `path`. */
async function librariesInScope(
  roots: Roots,
  args: DesignGuidanceArgs,
): Promise<ScopedLibrary[]> {
  if (args.path !== undefined) {
    const source = await packageByPath(roots, args.path);
    return [{ spec: source.spec, components: await componentsOfPackage(source) }];
  }
  if (args.project === undefined) return [];
  const location = await findProject(roots, args.project);
  const loaded = await loadProject(roots, location);
  const applied = loaded.project.specializations.filter(
    (s) => args.specId === undefined || s.id === args.specId,
  );
  if (args.specId !== undefined && applied.length === 0) {
    throw new ToolError('not-found', `specialization not applied: ${args.specId}`, {
      applied: loaded.project.specializations.map((s) => s.id),
    });
  }
  const unreadable = applied.find((s) => s.spec === null);
  if (args.specId !== undefined && unreadable !== undefined) {
    throw new ToolError(
      'not-found',
      `the copy of the specialization is missing or invalid: ${args.specId}`,
      { applied: loaded.project.specializations.map((s) => s.id) },
    );
  }
  // The components come from the package when there is one (the catalog read on load); a copy that is
  // missing or invalid has no spec and is left out.
  return applied.flatMap((s) =>
    s.spec === null
      ? []
      : [
          {
            spec: s.spec,
            components: loaded.catalog.get(s.id)?.byType ?? new Map(),
          },
        ],
  );
}

function ruleIdResult(ruleId: string, libraries: readonly AnalysedLibrary[]): Json {
  if (ruleId.startsWith('lib.')) {
    if (libraries.length === 0)
      throw invalid('a `lib.` rule needs a library in scope: give `project` or `path`');
    const found = libraries.flatMap((lib) => {
      const own = lib.rules.own.find((rule) => rule.id === ruleId);
      return own === undefined ? [] : [{ lib, own }];
    });
    if (found.length > 1)
      throw new ToolError(
        'invalid-arguments',
        `the rule "${ruleId}" is declared by more than one library in scope: give \`specId\``,
        { specs: found.map(({ lib }) => lib.spec.id) },
      );
    if (found[0] !== undefined)
      return ownRuleResult(found[0].lib.spec.id, found[0].own, libraries);
    throw new ToolError('not-found', `no rule "${ruleId}" in the libraries in scope`, {
      available: libraries.flatMap((lib) => lib.rules.own.map((rule) => rule.id)),
    });
  }
  const rule = designRule(ruleId);
  if (rule === undefined) {
    throw new ToolError('not-found', `no design rule "${ruleId}"`, {
      available: availableRuleIds(ruleId),
    });
  }
  return genericRuleView(rule, libraries);
}

function topicResult(topic: string, libraries: readonly AnalysedLibrary[]): Json {
  if (!(DESIGN_TOPIC_IDS as readonly string[]).includes(topic)) {
    throw new ToolError('not-found', `no design topic "${topic}"`, {
      available: [...DESIGN_TOPIC_IDS],
    });
  }
  return topicView(topic as DesignTopicId, libraries);
}

/** The tool: validates the arguments, finds the libraries and builds the mode asked for. */
export async function designGuidance(
  roots: Roots,
  args: DesignGuidanceArgs,
): Promise<Json> {
  checkArguments(args);
  const libraries = (await librariesInScope(roots, args)).map(analyse);
  if (args.draft === true) {
    if (libraries.length !== 1) throw invalid(DRAFT_NEEDS_ONE);
    return draftView(libraries[0]!);
  }
  if (args.topic !== undefined) return topicResult(args.topic, libraries);
  if (args.ruleId !== undefined) return ruleIdResult(args.ruleId, libraries);
  if (args.query !== undefined)
    return queryView(args.query, args.limit ?? DEFAULT_LIMIT, libraries);
  return overviewView(libraries);
}

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

export function registerDesignTools(server: McpServer, deps: DesignToolDeps): void {
  const { roots, respond } = deps;

  server.registerTool(
    'get_design_guidance',
    {
      description:
        `The design guidance for building or reviewing a screen: the generic guide (twelve topics, each rule with an id such as \`spacing.proximity\` that you can cite in a proposal's rationale) plus what each library in scope declares or what the server inferred from it. ${MUST_SHOULD_SENTENCE} ` +
        "A library's values (`spacing.scale`, `spacing.screenMargin`, `typography.roles`, `actions.primary`) come with their `source`: `declared` (its `design` section), `tokens`, `components` or `types` (inferred from the library), `default` (the neutral default of the guide) or `unknown` (nothing found); an inferred value is a guess, say so in the rationale. A library can add rules of its own (`lib.<name>`) and change or turn off a generic one, a `must` one included: the rule always comes as the guide wrote it, with the change and its `reason`, and the library wins. " +
        "Libraries in scope: none (the generic guide), `project` (every applied specialization, in the applied order), `project` + `specId` (one), or `path` (a package folder or a specialization file inside the roots, for a library not applied yet). A library without `design`, tokens or components still gets an answer. At most one of `topic` (the rules of a topic, the libraries' own first), `ruleId` (one rule in full: `why`, `check`, `good`, `bad`, and the WCAG `reference` on a `must` rule), `query` (a question in words, the best `limit` rules, 1 to 20, default 5, with `score`) or `draft: true` (a `design` section for ONE library's author to review and paste at the root of the specialization: `{ spec, design, sources, missing, hint }`). With none of them: the topics with their rule counts, the libraries and the pointer to the guide, the resource `mapping-docs://DESIGN-GUIDE.md`. Read-only. Errors: `invalid-arguments` for a combination that does not hold, `not-found` for an unknown topic, rule or `specId` (the valid ones in `available`).",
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
        topic: z
          .string()
          .optional()
          .describe(
            `One of the twelve topics: ${DESIGN_TOPIC_IDS.join(', ')}. Without it, the call lists them.`,
          ),
        ruleId: z
          .string()
          .optional()
          .describe(
            "One rule in full: a generic id (`spacing.proximity`) or a library's (`lib.<name>`, needs a library in scope).",
          ),
        query: z
          .string()
          .optional()
          .describe(
            'A design question in words ("how much space between cards"); gives the best rules.',
          ),
        limit: z
          .number()
          .optional()
          .describe(
            `Most matches of \`query\`: a whole number from 1 to ${MAX_LIMIT} (default ${DEFAULT_LIMIT}). Only with \`query\`.`,
          ),
        draft: z
          .boolean()
          .optional()
          .describe(
            'true: draft the `design` section of the ONE library in scope (`path`, or `project` + `specId`).',
          ),
      },
      annotations: READ_ONLY,
    },
    (args) => respond(() => designGuidance(roots, args)),
  );
}
