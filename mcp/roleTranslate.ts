import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  ROLE_TREE_KINDS,
  ROLE_TREE_ROLES,
  checkRoleTree,
  translateRoles,
  type RoleProblem,
} from '../src/model';
import { readSource } from './changes';
import {
  checkScope,
  libraryOf,
  packagesInScope,
  type ScopeArgs,
} from './componentSearch';
import { ToolError } from './errors';
import { measuredTree } from './importMeasured';
import type { Roots } from './paths';

// `translate_roles` (stage #3591, SP5, decisions 23 and 24): the role tree the caller wrote, translated into the
// types of the libraries in scope. Read-only. The translation lives in `src/model/roleTree/`; this file checks the
// arguments, reads the `file`, opens the libraries in scope (the helper `search_components` uses) and builds the
// answer. The tool knows no kind of screen: what the tree names is what the libraries are asked for.

type Json = Record<string, unknown>;

export interface RoleTranslateDeps {
  readonly roots: Roots;
  readonly respond: (produce: () => Promise<Json>) => Promise<CallToolResult>;
}

export interface TranslateRolesArgs extends ScopeArgs {
  tree?: Record<string, unknown> | undefined;
  file?: string | undefined;
  containerClasses?: Record<string, string> | undefined;
}

/**
 * The lists of roles and kinds, when the problems name an unknown role or kind. With problems left out by the cap
 * the list may hide one, so it comes too.
 */
function availableFor(
  problems: readonly RoleProblem[],
  omitted: number,
): Json | undefined {
  const unknown =
    omitted > 0 ||
    problems.some(
      (p) => p.message.startsWith('unknown role') || p.message.startsWith('unknown kind'),
    );
  return unknown
    ? { roles: [...ROLE_TREE_ROLES], kinds: [...ROLE_TREE_KINDS] }
    : undefined;
}

function shapeFailure(problems: readonly RoleProblem[], omitted: number): ToolError {
  const first = problems[0]!;
  const count = problems.length + omitted;
  const available = availableFor(problems, omitted);
  return new ToolError(
    'invalid-arguments',
    `the role tree has ${count} ${count === 1 ? 'problem' : 'problems'}: ${first.node} ${first.message}`,
    {
      problems: problems.map((p) => ({ node: p.node, message: p.message })),
      ...(omitted > 0 ? { omitted } : {}),
      ...(available === undefined ? {} : { available }),
    },
  );
}

/** The role tree of the arguments (inline, or the `.json` of `file` read like the `file` of `create_tree`), checked. */
async function roleTreeOf(roots: Roots, args: TranslateRolesArgs, projectDir?: string) {
  const input = await measuredTree(
    { tree: args.tree, file: args.file },
    { readSource: (path) => readSource(roots, projectDir, path) },
  );
  const shape = checkRoleTree(input);
  if (!shape.ok) throw shapeFailure(shape.problems, shape.omitted);
  return shape.tree;
}

/** The tool: validates the arguments, opens the libraries in scope, translates and builds the answer. */
export async function translateRolesTool(
  roots: Roots,
  args: TranslateRolesArgs,
): Promise<Json> {
  checkScope(args);
  // An inline tree needs no project: its mistakes come before any library is read.
  const inline = args.file === undefined ? await roleTreeOf(roots, args) : undefined;
  const { sources, project } = await packagesInScope(roots, args);
  const tree = inline ?? (await roleTreeOf(roots, args, project?.loaded.location.dir));
  const libraries = [];
  for (const source of sources) libraries.push(await libraryOf(source));
  const answer = translateRoles(tree, libraries, {
    ...(args.containerClasses === undefined
      ? {}
      : { containerClasses: args.containerClasses }),
  });
  const missing = answer.unmapped.length;
  return {
    ...answer,
    ...(missing === 0
      ? {}
      : {
          hint: `${missing} node(s) had no type: see "unmapped" (candidates, and where their children went)`,
        }),
  };
}

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

export const TRANSLATE_ROLES_DESCRIPTION =
  'Translates a role tree into the types of the libraries in scope and returns the tree ready for `create_tree`. A role tree is a tree of nodes that say what each part is, not which type draws it: a node has a `role` (an accessibility role), a `kind` (a component kind such as `screen`, `list`, `list-item`, `row`), an `emphasis` (`high`, `medium`, `low`), a `query` (words), `otherwise` (up to three alternatives for when no type fits) or, when the caller already chose the type, a `type` (`<specId>/<typeId>`), plus `name` and `children`; any other key is a problem of its node. The format is in mapping-docs://TREE-FORMAT.md, "Role trees". ' +
  "Node by node, from the root down, the first type of the libraries in scope that has the node's role and kind, fits the parent's slots and has a slot when the node has children becomes its type; `emphasis` and `query` order the candidates and never exclude one. " +
  'The answer: `trees` (`[{ tree, nodes, from }]`: each `tree` is input of `create_tree`, `from` the path of its root in your tree), `mapped` (one entry per node kept: `node`, `to`, `type`, `source`, which says whether the type was `declared` by the library, `inferred` from its words, found by `structure` or `given` by you; `emphasis` with `asked` and `applied`; `alternatives`; `substituteFor` when an `otherwise` alternative was used), `unmapped` (a node no type fits: its `reason`, up to three `candidates`, and `childrenTo`, the node in the answer that received its children), `types` (each type used with its fields and slots, to fill the content without reading each type), `counts`, `libraries`, and a `hint` when `unmapped` is not empty. ' +
  'A substitute is used only when the caller declares one with `otherwise`, and the answer marks it. The tool chooses no layout, invents no content (the content is filled in the returned tree, by the caller) and fills no role the library lacks: a role with no type, a library with nothing declared and a `type` nobody has are entries of `unmapped`, never an error. ' +
  'Pass exactly one of `tree` (inline) and `file` (a `.json` inside the roots or the scratch folder whose content is the root node). Libraries in scope: `project` (every applied specialization, in the applied order), `project` + `specId` (one), or `path` (a package folder or a specialization file inside the roots). `containerClasses` (`{ "<set>": "<class>" }`) leaves out the types whose `appliesIn` names the set without the class. ' +
  'Read-only: nothing is written. Errors: `invalid-arguments` (the scope; neither or both of `tree` and `file`; a role tree with mistakes: `details.problems` lists every one with its `node`, and `details.available` lists the roles and kinds when one was unknown), `not-found` for a `specId` that is not applied, and the file errors of `create_tree` for a `file`.';

export function registerRoleTranslateTools(
  server: McpServer,
  deps: RoleTranslateDeps,
): void {
  const { roots, respond } = deps;
  server.registerTool(
    'translate_roles',
    {
      description: TRANSLATE_ROLES_DESCRIPTION,
      inputSchema: {
        tree: z
          .record(z.string(), z.unknown())
          .optional()
          .describe(
            'The role tree, inline: its root node `{ role?, kind?, emphasis?, query?, otherwise?, type?, name?, children? }`. Use `tree` OR `file`, never both.',
          ),
        file: z
          .string()
          .optional()
          .describe(
            'A `.json` whose content is the root node of the role tree, inside the roots or the scratch folder (relative to the project folder or to a root, or absolute). Use `file` OR `tree`.',
          ),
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
        containerClasses: z
          .record(z.string(), z.string())
          .optional()
          .describe(
            'The classes of the container the screen goes in, set id → class id (as `effectiveClasses` of get_container).',
          ),
      },
      annotations: READ_ONLY,
    },
    (args) => respond(() => translateRolesTool(roots, args)),
  );
}
