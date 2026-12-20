import { DOC_RESOURCES } from './docs';
import { readDoc } from './docSections';
import { isCancelled } from './cancel';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  ModelError,
  containerBackgroundColor,
  projectIndex,
  READING_DIRECTIONS,
} from '../src/model';
import { batchAnswer, detailArg } from './batchAnswer';
import { planChanges } from './changes';
import { LocalFileChecker } from './codeFiles';
import { codeHintsView, type CodeContext } from './codeViews';
import { projectSignatureReader } from './signatureFiles';
import { createProjectFolder } from './createProject';
import { ToolError } from './errors';
import { DEFAULT_MAX_SIZE, MAX_MAX_SIZE, MIN_MAX_SIZE } from './image/compose';
import type { ImageServer } from './imageServer';
import { arrowImage } from './arrowImage';
import {
  imageFile,
  markingImage,
  type ImageResult,
  type ImagesResult,
} from './imageTools';
import { renderCompare } from './renderCompare';
import {
  MAX_RENDER_REFS,
  MAX_ZOOM,
  MIN_RENDER_REFS,
  MIN_ZOOM,
  renderContainer,
  renderContainers,
  renderMarking,
} from './renderImage';
import { findByCodeResult } from './findByCode';
import { Refs, resolveItem } from './items';
import {
  ANNOTATION_KEYS,
  CONTAINER_KEYS,
  MARKING_KEYS,
  MARKING_LIST_KEYS,
  TREE_KEYS,
  selectArg,
  selecting,
} from './select';
import { listMarkings } from './markingList';
import { modelToolError } from './modelErrors';
import { previewedPerspective } from './perspectivePreview';
import { findPerspective, perspectiveDetail } from './perspectives';
import { MAX_REFERENCE_OPS, operationReference } from './operationReference';
import { leanOperationSchema } from './operations';
import {
  MAX_WRITE_OPERATIONS,
  resolveOperations,
  resolveOptionalOperations,
} from './operationsFile';
import { resolveProposal } from './proposalRefs';
import {
  batchOptions,
  drawableMarking,
  hasPreview,
  openPreview,
  previewContainer,
  previewContainers,
  previewMarking,
} from './renderPreview';
import { treeResponse } from './treeViews';
import { Proposals } from './proposals';
import { loadProjectPeople } from './people';
import { Threads, resolveExtended } from './threads';
import { registerCatalogSheetTool } from './catalogSheet';
import { registerPatternTools } from './patternTools';
import { registerDesignAuditTools } from './designAuditTools';
import { registerFlowTools } from './flowTools';
import { DESIGN_KEY_TEXT } from './designAuditViews';
import { registerDesignTools } from './designTools';
import { registerThreadTools } from './threadTools';
import { findBySourceResult, findTypesBySourceResult } from './sourceTools';
import { getComponent, getLibraryDocument, listComponents } from './componentTools';
import { measureComponent } from './measureComponent';
import { MAX_COMPARE_LIMIT, getProjectAt } from './projectAt';
import { importIcons } from './iconImport';
import { listPackageFiles, validateLibraryTool } from './library';
import { exportFormat } from './formatTools';
import {
  DEFAULT_PAGE_LINES,
  MAX_PAGE_LINES,
  getReferenceFile,
  listReferenceLibraries,
} from './referenceLibraries';
import { pluginIssues } from './pluginChecks';
import { planLibraryUpdate } from './libraryUpdate';
import { planSignatureImportTool } from './signatureImport';
import { exportTokensTool, planTokensImportTool } from './tokenTools';
import { summary as specSummary, validateSpecialization } from './specValidation';
import type { Roots } from './paths';
import { discoverProjects, findProject, loadProject } from './projects';
import {
  annotationDetail,
  containerView,
  arrowView,
  markingView,
  projectDetail,
  projectSummary,
  specializationView,
} from './views';

type Json = Record<string, unknown>;

interface ToolResult {
  [key: string]: unknown;
  content: (
    { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
  )[];
  isError?: boolean;
}

/**
 * Response as compact JSON, in the text only: MCP recommends repeating the structured content in
 * the text, and clients that show both would spend twice the agent's context.
 */
async function respondTo(produce: () => Promise<Json>): Promise<ToolResult> {
  try {
    return { content: [{ type: 'text', text: JSON.stringify(await produce()) }] };
  } catch (error) {
    // A cancelled request has nobody to answer: the SDK sends no response for an aborted one.
    if (isCancelled(error)) throw error;
    return failure(error);
  }
}

/** Like `respondTo`, but the tool also returns an image (the text comes first: it describes the image). */
async function respondImageTo(
  produce: () => Promise<ImageResult | ImagesResult>,
): Promise<ToolResult> {
  try {
    const result = await produce();
    const pictures = 'images' in result ? result.images : [result.image];
    return {
      content: [
        { type: 'text', text: JSON.stringify(result.json) },
        ...pictures.map((image) => ({
          type: 'image' as const,
          data: Buffer.from(image.bytes).toString('base64'),
          mimeType: image.mimeType,
        })),
      ],
    };
  } catch (error) {
    if (isCancelled(error)) throw error;
    return failure(error);
  }
}

/** Warning for an old tool (accepted for one version): goes in `warnings`, like the batch's `deprecated-op`. */
function deprecatedTool(tool: string, use: string): Json {
  return {
    code: 'deprecated-tool',
    tool,
    message: `${tool} is deprecated: use ${use} (same arguments)`,
  };
}

/** Adds `warnings` to a response's JSON. */
function withWarnings<T extends { json: Json }>(result: T, warnings: Json[]): T {
  return { ...result, json: { ...result.json, warnings } };
}

/** A tool's error → `isError` response; only the unexpected becomes `internal-error` (with the stack on stderr). */
export function failure(error: unknown): ToolResult {
  if (error instanceof ModelError) return failure(modelToolError(error));
  if (error instanceof ToolError) {
    return { isError: true, content: [{ type: 'text', text: JSON.stringify(error) }] };
  }
  // stdout belongs to the protocol: diagnostics go to stderr.
  process.stderr.write(
    `mapping-mcp: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify({
          error: {
            code: 'internal-error',
            message: error instanceof Error ? error.message : String(error),
          },
        }),
      },
    ],
  };
}

const projectArg = z
  .string()
  .describe(
    'Project: folder name (e.g. "cadastro"), path relative to a root, or absolute path inside the roots. See list_projects.',
  );
const optionalProjectArg = projectArg
  .optional()
  .describe(
    'Project, when the reference does not carry it (`m/3f2a9c1e` or id). Without it, searches all projects in the roots.',
  );
const refArg = z
  .string()
  .describe(
    'Reference copied from the app (`mapping://project/m/3f2a9c1e`, the URL only, with the project encoded), `m/3f2a9c1e` (with `project`) or the full id.',
  );

const proposalRefArg = z
  .string()
  .describe(
    'Proposal reference (`mapping://project/p/3f2a9c1e`, the one propose_changes and list_proposals return), `p/3f2a9c1e` (with `project`) or the full id.',
  );

const operationsArg = z
  .array(leanOperationSchema)
  .min(1)
  .max(1000)
  .describe(
    'Operations, applied in order. Read the shape of the ones you use with `get_operations`; see the AGENT-GUIDE.md resource.',
  );

/**
 * Inline `operations` or `operationsFile` (decision 28): `plan_changes` and `propose_changes` accept
 * one of the two (`revise_proposal` too, with its own `operations`). Each is optional in the schema; `resolveOperations` refuses both together and neither.
 */
const batchOperationsArgs = {
  operations: operationsArg
    .optional()
    .describe(
      'Operations, applied in order (inline). Read the shape of the ones you use with `get_operations`; see the AGENT-GUIDE.md resource. Use `operations` OR `operationsFile`, never both.',
    ),
  operationsFile: z
    .string()
    .optional()
    .describe(
      'Path of a `.json` with the list of operations (the same as `operations`), for batches too large for the call (a measured screen has hundreds); up to 5,000 operations in `plan_changes`, `render_container` and `render_marking`, up to 1,000 in `propose_changes` and `revise_proposal` (the inline `operations` are always at most 1,000: to plan two proposals together, join the two lists in one file, in order, and plan it). Inside a root or the scratch folder (`--scratch`, read-only: the place for temporary batches): relative (roots first, then the scratch folder) or absolute inside one of them; anywhere else it is `outside-roots`, invalid JSON is `invalid-arguments` with the position. Both together, or neither, is `invalid-arguments`.',
    ),
};

const maxSizeArg = z
  .number()
  .int()
  .min(MIN_MAX_SIZE)
  .max(MAX_MAX_SIZE)
  .optional()
  .describe(
    `Longest side of the returned image, in pixels (default ${DEFAULT_MAX_SIZE}; never enlarges). The larger it is, the more context the agent spends.`,
  );
const formatArg = z
  .enum(['png', 'jpeg', 'webp'])
  .optional()
  .describe(
    'Format of the returned image. Default: jpeg if the original file is JPEG, otherwise png (lossless, good for screens and text).',
  );

const platformArg = z
  .string()
  .describe(
    'Id of the code platform (the target you write the solution in) declared by the applied specializations (see `platforms` in get_project).',
  );

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

/** Views that resolve the `path` of `code`: the client's `workDir` limits the check of local files. */
function codeContext(roots: Roots, refs: Refs): CodeContext {
  return {
    refs,
    files: new LocalFileChecker(roots.workDir),
    signatures: projectSignatureReader(roots, refs),
  };
}

/** The checks of `render_container` with `refs`: the count, and nothing that works on a single `ref`. */
function checkManyRefs(
  ref: string | undefined,
  refs: readonly string[],
  compare: unknown,
  region: unknown,
): void {
  const refuse = (message: string) => new ToolError('invalid-arguments', message);
  if (ref !== undefined) throw refuse('give `ref` or `refs`, not both');
  if (refs.length < MIN_RENDER_REFS || refs.length > MAX_RENDER_REFS) {
    throw refuse(
      `\`refs\` takes ${MIN_RENDER_REFS} to ${MAX_RENDER_REFS} containers (got ${refs.length}); a single container goes in \`ref\``,
    );
  }
  if (compare !== undefined || region !== undefined) {
    throw refuse('`compare` and `region` work with a single `ref` only');
  }
}

export function registerTools(
  server: McpServer,
  roots: Roots,
  images: ImageServer | null = null,
): void {
  // Each tool call starts with the roots reset: their `realpath` and the discovery of projects
  // are done once per call (`Roots.beginCall`).
  const respond = (produce: () => Promise<Json>) =>
    respondTo(() => {
      roots.beginCall();
      return produce();
    });
  const respondWithImage = (produce: () => Promise<ImageResult | ImagesResult>) =>
    respondImageTo(() => {
      roots.beginCall();
      return produce();
    });

  server.registerTool(
    'get_operations',
    {
      description:
        'The reference of the batch operations (`operations` of plan_changes, propose_changes, revise_proposal, render_container and the other tools that take a batch), read on demand: the tools list only the op names. With no `ops` it lists every operation with one line; with `ops` (up to ' +
        `${MAX_REFERENCE_OPS} names) it returns the JSON Schema of each one: the keys, their types and what each does. An unknown name is \`invalid-arguments\` with the known ones. Read the schemas of the operations you are about to use before writing the batch. It writes nothing.`,
      inputSchema: {
        ops: z
          .array(z.string())
          .max(MAX_REFERENCE_OPS)
          .optional()
          .describe(
            `Operation names (\`create_marking\`, \`update_tree\`, ...), at most ${MAX_REFERENCE_OPS}. Omit to list every operation with its one-line description.`,
          ),
      },
      annotations: READ_ONLY,
    },
    ({ ops }) => respond(async () => operationReference(ops)),
  );

  server.registerTool(
    'list_projects',
    {
      description:
        'Lists the Mapping projects (folders with mapping.json) found in the configured roots: name, path, counts and applied specializations. Also shows the roots (and the ones that do not exist, `missingRoots`) and the read-only scratch folders (`scratch`, `missingScratch`): the place for the temporary `operationsFile` and image files of a batch, never scanned for projects.',
      annotations: READ_ONLY,
    },
    () =>
      respond(async () => {
        const locations = await discoverProjects(roots);
        const reals = await roots.realRoots();
        const realScratch = await roots.realScratch();
        const projects = await Promise.all(
          locations.map(async (location) => {
            try {
              return projectSummary(
                await loadProject(roots, location, undefined, {
                  fonts: false,
                  catalog: false,
                }),
              );
            } catch (error) {
              if (!(error instanceof ToolError)) throw error;
              // An unreadable project does not hide the others: it shows up with the reason.
              return {
                name: location.name,
                path: location.path,
                dir: location.dir,
                root: location.root,
                error: error.toJSON().error,
              };
            }
          }),
        );
        return {
          roots: roots.roots,
          missingRoots: roots.roots.filter((_, i) => reals[i] === null),
          scratch: roots.scratch,
          missingScratch: roots.scratch.filter((_, i) => realScratch[i] === null),
          projects,
        };
      }),
  );

  server.registerTool(
    'list_people',
    {
      description:
        "The team of a project: the people the app uses there, with `name`, `email`, `role` and `color` (never the photo), sorted by name, read only. `source` is `project` (the project's own `people/`, when it has no `shared.json`) or `shared` (the shared folder the project declares: `shared` says the declared `path`, `status` `found` or `not-found`, `folder` (where it was found, relative to the working directory) and `fallback` (found by the search for a `shared/` with the same id above the project, not at the path); when `not-found`, `reason` is `missing`, `other-id` or `outside-working-directory` (a folder outside the folder the agent works in is never read) with a `hint`, and `people` is empty). `invalid` counts the person files that could not be read; an unreadable `shared.json` adds the `shared-link-invalid` warning and the project's own people are listed. Use it to know who the authors of the conversations are (`get_thread`, `list_threads` and `wait_for_comment` already show each author's current `name` and `role`). It never writes people.",
      inputSchema: { project: projectArg },
      annotations: READ_ONLY,
    },
    ({ project }) =>
      respond(async () => {
        const location = await findProject(roots, project);
        const loaded = await loadProjectPeople(roots, location);
        return {
          project: { name: location.name, path: location.path },
          source: loaded.source,
          shared: loaded.shared,
          people: loaded.people.map((p) => ({
            name: p.name,
            email: p.email,
            role: p.role,
            color: p.color,
          })),
          invalid: loaded.invalid,
          ...(loaded.warnings.length > 0 ? { warnings: loaded.warnings } : {}),
        };
      }),
  );

  server.registerTool(
    'create_project',
    {
      description:
        'Creates an empty Mapping project (mapping.json and .gitignore; images/ is created with the first image applied) in a folder inside a root, already with the notes library applied (the `Notes` layer and specs/notes/; `notes: false` skips it). The folder name becomes the <project> of the references.',
      inputSchema: {
        path: z
          .string()
          .describe(
            'Folder to create: relative to a root (e.g. "cadastro") or absolute inside one.',
          ),
        name: z.string().describe('Name of the project (shown in the app).'),
        root: z
          .string()
          .optional()
          .describe(
            'Root to create in, when there is more than one and `path` is relative: one of the `roots` of list_projects, the path as it is in `--root` (relative to the client\'s working directory, e.g. "design/mapeamentos") or the name of the root folder, if only one root has it. With an absolute `path`, it must be inside this root.',
          ),
        firstLayerName: z
          .string()
          .optional()
          .describe(
            'Accepted and ignored, with an `ignored-argument` warning in `warnings`: a project is born without a free layer (a free layer is created in the same batch as its first annotation).',
          ),
        notes: z
          .boolean()
          .optional()
          .describe(
            'Applies the bundled notes library (floating post-its: the `Notes` layer and the specs/notes/ folder). Default: true; false creates the project without it.',
          ),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    (args) =>
      respond(async () => {
        const created = await createProjectFolder(roots, args);
        const loaded = await loadProject(roots, await findProject(roots, created.dir));
        return {
          created: true,
          ...projectSummary(loaded),
          ...(created.warnings === undefined ? {} : { warnings: created.warnings }),
        };
      }),
  );

  server.registerTool(
    'get_project',
    {
      description:
        'Project summary: containers (with `file`, `background` (as stored: `#RRGGBB`, `{ "$token": "<name>" }` or `null`), `resolvedBackground` (`#RRGGBB` in the effective drawing mode, `null` with a file) and `parent`), layers, specializations (with the state of the copy), code platforms (`platforms`, each with the `repos` the specializations declare and the `localPath` of the local clone; with `codeHint`: the `code` of the types is the instantiation code, not the generated code), the local clone per platform (`platformRepos`), the specializations\' document repositories (`docRepos`: `id`, the `repos` each specialization declares and the `localPath` of the project\'s clone, `null` without a clone), the project\'s drawing mode (`drawingMode`, a map axis → entry or `null` without a mode; `drawingAxes`: the axes the applied specializations declare, axis → entries, the first being the default; each container carries its own pinned `drawingMode`, a map or `null`, and the `effectiveDrawingMode`, a map with every declared axis), the project\'s reading direction (`direction`: `ltr` or `rtl`, `ltr` when none is saved; each container carries its own pinned `direction`, `null` = follows the project, and the `effectiveDirection`; each container also carries its chosen `classes`, `null` when none, and the `effectiveClasses`), counts (`counts`: containers, markings, `canvasMarkings`, `floatingMarkings`, `arrows`, annotations, layers), the pages (`pages`: `id`, `name` and how many `roots`, `containers`, `markings` and `arrows` each holds) and pending items (incomplete annotations); `fileFormats` (absent when none) lists the file formats of the applied specializations (`format` as `<specId>/<formatId>`, `name`, `extension`, `scope`: `project`, `container` or `marking`, the whole project, one container or one marking and its descendants): read one with export_format, write one with `import_format` in plan_changes (`marking`: into one marking). In a project with several pages `containers` comes empty, with a `hint`, unless you pass `page` (id or name, see `pages`): then only the containers of that page are listed and `page` echoes it. A project with one page lists all its containers. A container that is a variant of others also lists `variants` (their references); the others do not carry the key. ' +
        "`styles` lists the type styles (`[]` when none): `id`, `name`, `type` (`specId`, `typeId`, `name`), the stored `values`, `users` (how many annotations use it), `orphan` (no applied specialization declares its type: the style is kept and inert) and `invalidValues` (the keys whose stored value the field now refuses: kept, and ignored when an annotation resolves). `people` lists the people an email can name in a mention (`@[email]`) or in a `person` value: `[{ name, email, role }]` sorted by name, the project's profiles (own or shared) and the authors who appear only in conversations (`role: null`), never a photo, `[]` when there are none; you are never in it. `tags` lists the tags by set (`[{ set, tags: [{ id, name, color, icon?, description?, usage }] }]`, `[]` when there are none; `usage` is the number of annotations that hold the tag; a set a `tagSet` field cites appears even with no tag). `iconPacks` lists the project's icon packs (`[]` when none): `id`, `name`, `file` and the `icons` names, as `<id>:<name>` in an `icon` value; a pack whose file is missing or invalid has `icons: []` and `missing: true`.",
      inputSchema: {
        project: projectArg,
        page: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Only the containers of this page (id or name; see `pages`). Needed to list containers when the project has several pages.',
          ),
      },
      annotations: READ_ONLY,
    },
    ({ project, page }) =>
      respond(async () => {
        const loaded = await loadProject(roots, await findProject(roots, project));
        return projectDetail(new Refs(loaded), page);
      }),
  );

  server.registerTool(
    'get_project_at',
    {
      description:
        'A project as it was at a git commit: the same summary get_project gives (containers, layers, specializations, counts, pages, pending items…), read from the commit with every schema migration, plus `commit` (`hash`, `short`, `subject`, `author`, `date`), `readOnly` (the file at the commit is from a newer schema than this server) and `migratedFrom` (the schema version it was written in, when below the current one). `commit` is any revision git accepts (a hash, a branch, a tag, `HEAD~3`); one that starts with `-` or holds a line break is `invalid-arguments`, one git does not know is `commit-not-found` (in a shallow clone the commit may only be missing: `git fetch --unshallow`). The project must be inside a git work tree (`not-a-repository`) and have a `mapping.json` at that commit (`project-not-in-commit`); one that does not load there is `invalid-project`; a file above 64 MiB is `file-too-large`; no `git` on the server\'s machine (or one that fails or takes more than 10 s) is `git-unavailable`. Every reference in the answer (`mapping://<project>/<m|i|a|l>/<code>`) denotes the item as it is at that commit: the code is the item id\'s first characters, so it names the same item in the working folder when it still exists. With `compare` (`"current"`, the saved project in the working folder, or another revision) the answer also has `compare`: `to` (`"current"` or the commit), `counts` (`total`, `create`, `update`, `remove`), and the `changes` that take the project at `commit` to that one, in the shape get_proposal gives them (`id`, `kind`, `entity`, `target`, `field`, `from`, `to`, `ref`) without a review state, paged by `limit` (default 200, at most 1000) and `offset` (`total`, `returned`, and `truncated` with `nextOffset` when more remain). Libraries are not migrated for the comparison: a library whose version differs shows as it is. The fonts of the libraries are not loaded and an item\'s detail, an image or a package file at a commit are not served: use `git show <commit>:<path>` for those. Nothing is written, to the project or to git.',
      inputSchema: {
        project: projectArg,
        commit: z
          .string()
          .min(1)
          .describe(
            'The commit to read the project at: a hash, a branch, a tag or any revision git resolves to a commit (`HEAD~1`).',
          ),
        page: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Only the containers of this page (id or name; see `pages`), as in get_project.',
          ),
        compare: z
          .string()
          .min(1)
          .optional()
          .describe(
            '`"current"` (the saved project in the working folder) or another revision: lists the changes from the project at `commit` to it.',
          ),
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_COMPARE_LIMIT)
          .optional()
          .describe('Changes per page of `compare` (default 200).'),
        offset: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe('How many changes of `compare` to skip.'),
      },
      annotations: READ_ONLY,
    },
    (args, extra) => respond(() => getProjectAt(roots, args, extra.signal)),
  );

  const previewArgs = {
    proposal: z
      .string()
      .optional()
      .describe(
        "Draws an OPEN proposal (reference `mapping://<project>/p/<code>`, as get_proposal takes it) as it would be, with nothing written: the proposal's whole proposed state (every change, the rejected ones too), the same state revise_proposal starts from. Cite its items by their final reference (the `created` of propose_changes). A proposal that is not open is `not-open`, one with an applied change is `proposal-applied` (draw without `proposal`: what was applied is in the project).",
      ),
    ...batchOperationsArgs,
  };
  server.registerTool(
    'get_perspective',
    {
      description:
        'A perspective of the project (a crop per audience: which roots appear, where they sit on the canvas): `roots` (canvas root = container without a parent, canvas marking or floating one, with `ref`, `kind`, `name` and the top-left `x`/`y` position, in canvas units). `id` accepts the id (see `perspectives` in get_project) or the name; an unknown one is `perspective-not-found`, which lists the perspectives. The server changes the "For everyone" perspectives only through a batch (`add_perspective`, `rename_perspective`, `delete_perspective`, `send_to_perspective`, `remove_from_perspective`, `move_in_perspective`, in plan_changes, propose_changes and revise_proposal), always as a proposal for the user to review. The Main perspective (the whole project) is not a saved perspective, and the "Only me" ones stay in the browser. Every root carries the `page` (`id`, `name`) it is on; with the `page` argument (id or name) only the roots of that page are listed and `page` is echoed at the top. With `operations` or `operationsFile` (the plan_changes batch) it shows the perspective as the batch would leave it; with `proposal` as an open proposal would; with both, the batch applied over the proposal. Nothing is written. A perspective the batch creates is cited by its `$alias` in `id` and comes back with `alias` and `provisional: true`, and so do the roots it creates (`alias`, `provisional: true`); the response carries `preview`. An invalid batch is `invalid-batch`.',
      inputSchema: {
        project: projectArg,
        id: z
          .string()
          .min(1)
          .describe(
            'Id or name of the perspective (or the `$alias` of one the batch creates); see get_project.',
          ),
        page: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Only the roots on this page (id or name; see `pages` in get_project).',
          ),
        ...previewArgs,
      },
      annotations: READ_ONLY,
    },
    ({ project, id, page, proposal, operations, operationsFile }) =>
      respond(async () => {
        const preview = { project, proposal, operations, operationsFile };
        if (hasPreview(preview)) {
          return previewedPerspective(
            await openPreview(roots, Date.now, preview),
            id,
            page,
          );
        }
        const loaded = await loadProject(roots, await findProject(roots, project));
        const refs = new Refs(loaded);
        return perspectiveDetail(refs, findPerspective(refs.project, id), page);
      }),
  );

  server.registerTool(
    'get_tree',
    {
      description:
        "The way back of `create_tree`: the materialized trees of a screen, each as the `create_tree` entry that creates it again. `ref` is a container (every tree in it, in the order of the markings), a materialized marking (the subtree rooted at it, whether or not it is the root of its tree) or an observation marking (the trees whose root is inside it); a marking on the canvas is `canvas-marking` and an arrow is `arrow`. `trees` has one entry per tree: `root` (the root marking), `container`, `at` (the root's top-left corner, for a root with no stored parent or one inside an observation marking), `inside` (the marking that holds a root or subtree whose stored parent is a marking), `nodes`, `tree` (only the keys `create_tree` takes, with no aliases: a node has its `type`, and `name`, `values`, `slot` and `children` only when there is something to say) and `omitted`. With `refs: true` each entry also has `refs`, a map from each node path (`tree`, `tree.children[0]`, ...) to its marking's reference, to change an instance with the other operations; with `nodeRefs: true` each node of `tree` carries `ref` instead (the marking reference), and that tree is `update_tree`'s input (the tree without it stays `create_tree`'s). A node's `values` holds the smallest set that creates the same instance (a field appears only when a creation without it would give another value; a stored empty value that a creation would fill is `null`; a table comes as its rows without `_id`; a reference as `{ annotation: \"mapping://...\", key?, row?, entry? }`); a child carries `slot` unless the placement `create_tree` uses would pick it. What a tree does not carry is never dropped in silence: `omitted` lists `{ reason, ref, node?, keys? }` (at most 50, then `omittedMore` counts the rest) with the reasons `observation` (an observation marking under a member), `outside-slot` (a materialized child that is in no slot of its parent: its rectangle places it, and neither it nor its subtree is in the tree), `position` (a child of a plain `none` slot keeps an offset of its own), `annotations` (other annotations besides the one that draws the marking), `properties` (`keys`: `source`, `anchor`, `locked`, `needsReview`, `decorative`, `annotationName`) and `reference` (`keys`: a field whose reference points at an annotation of this same tree, which a copy would still point at). Arrows and conversations are not listed. For a tree with an empty `omitted`, the `create_tree` of its entry in an empty container of the same size gives every node the same rectangle, and `get_tree` of the result returns the same `tree`: its output is `create_tree`'s input. A tree above 1,000 nodes comes whole, with a `warning` that it must be split to be created. With `operations` or `operationsFile` (the plan_changes batch) the tree is read as the batch would leave it; with `proposal` as an open proposal would; with both, the batch applied over the proposal; `ref` may be the `$alias` of an item the batch creates, the response carries `preview` (and `alias` and `provisional: true`), an invalid batch is `invalid-batch`, and nothing is written. See docs/TREE-FORMAT.md.",
      inputSchema: {
        ref: refArg,
        project: optionalProjectArg,
        refs: z
          .boolean()
          .optional()
          .describe(
            'Adds `refs` to each entry: the marking reference of every node, by node path.',
          ),
        nodeRefs: z
          .boolean()
          .optional()
          .describe(
            "Writes `ref` (the marking reference) on every node of `tree`: the tree with `nodeRefs` is `update_tree`'s input, and without it `create_tree`'s. Default false.",
          ),
        ...previewArgs,
        select: selectArg,
      },
      annotations: READ_ONLY,
    },
    ({ ref, project, refs, nodeRefs, proposal, operations, operationsFile, select }) =>
      respond(() =>
        selecting(select, TREE_KEYS, () =>
          treeResponse(roots, Date.now, {
            ref,
            project,
            refs,
            nodeRefs,
            proposal,
            operations,
            operationsFile,
          }),
        ),
      ),
  );

  server.registerTool(
    'list_markings',
    {
      description:
        "Lists markings in compact rows (reference, path, `space` (`container` or `canvas`), `floating`, `decorative` (a child that is never a parent), rectangle in container pixels (on the canvas, in canvas units), lock, annotations, `effectiveDrawingMode`: the drawing mode that applies in the marking's space, a map with every declared axis). Without `container` or `canvas`, lists the markings of the containers. The filters combine; those for layer, type and incomplete apply to the same own annotation of the marking (inherited ones do not count). `page` (id or name; see `pages` in get_project) keeps only the markings on that page: the canvas ones of the page and those of its containers.",
      inputSchema: {
        project: projectArg,
        page: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Only the markings on this page (id or name; see `pages` in get_project).',
          ),
        container: z
          .string()
          .optional()
          .describe('Only this container: reference, id, name or file name.'),
        image: z
          .string()
          .optional()
          .describe('Old: use `container`. Accepted with a warning.'),
        canvas: z
          .boolean()
          .optional()
          .describe(
            '`true`: only the canvas markings (no container; `space: "canvas"`), in depth. Does not combine with `container`.',
          ),
        floating: z
          .boolean()
          .optional()
          .describe(
            'Only the floating ones (`true`, which live on the canvas) or only the non-floating ones (`false`).',
          ),
        decorative: z
          .boolean()
          .optional()
          .describe(
            'Only the decorative ones (`true`: frames, brackets and dividers, children that are never a parent) or only the non-decorative ones (`false`). Like the other filters it scans the containers; add `canvas: true` to find the decorative markings on the canvas.',
          ),
        layer: z
          .string()
          .optional()
          .describe('Only markings with an annotation in this layer (id or name).'),
        annotationType: z
          .string()
          .optional()
          .describe(
            'Only markings with an annotation of this type: typeId, specId/typeId or type name.',
          ),
        incomplete: z
          .boolean()
          .optional()
          .describe(
            'Only markings with an incomplete annotation (empty required field, broken reference…).',
          ),
        tag: z
          .string()
          .optional()
          .describe(
            'Only markings with an annotation whose `tagSet` value holds this tag: its name (any set, accent- and case-insensitive), `set/name`, or its id (see `tags` in get_project). A tag the project lacks fails with `unknown-tag`.',
          ),
        text: z
          .string()
          .optional()
          .describe(
            'Text in the marking name or in the name, keys and values of the annotations (accent- and case-insensitive).',
          ),
        limit: z
          .number()
          .int()
          .min(1)
          .max(500)
          .optional()
          .describe('Rows per page (default 100).'),
        offset: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe('How many rows to skip (pagination).'),
        select: selectArg,
      },
      annotations: READ_ONLY,
    },
    ({ project, select, ...filters }) =>
      respond(() =>
        selecting(select, MARKING_LIST_KEYS, async () => {
          const loaded = await loadProject(roots, await findProject(roots, project));
          return listMarkings(new Refs(loaded), filters);
        }),
      ),
  );

  server.registerTool(
    'get_marking',
    {
      description:
        'Everything about a marking (or an arrow): path (for a canvas marking it starts with "Canvas"), container (`null` on the canvas), `space` (`container` or `canvas`), `nature` (`materialized`: an instance of a type with a component, whose `parent` and `slot` are stored; `observation`: its parent comes from the geometry), `floating`, `decorative` (a child that is never a parent: it has no members), `slot` and `slotStored` (on a child of a materialized marking: the slot that holds it, and whether it is written in the project or only read from the geometry), rectangle (container pixels; on the canvas, canvas units; the size of a materialized marking is the one its materialization gives, so `rect` in a write is only the position), `component` and `minSize` (on a materialized marking) and `sizeFields` (on a materialized marking whose `sizing` reads a `number` field: the axes it can be resized on, `width` and/or `height`, each with the key of the field to write with `update_annotation`; absent when no axis has a field), lock, children, `members` (the markings and containers that have this marking as their parent: stored for a materialized child, by geometry for an observation one), `arrows` (the arrows attached to it), `anchor` (the marking this one is anchored to, with `to` as a reference, `side`, `align` and `offset` when declared; `null` without an anchor) and `anchoredBy` (the references of the markings anchored to this one), annotations per layer (own and inherited, with the origin), link tree, resolved outgoing references (`refs`, each with a 0-based `row` and the `column` of a cell, or `null` for a field; `field` is the 1-based text to read), backlinks (`backlinks`: one entry per source annotation, with `fields`) and pending items. ' +
        "On typed annotations, `code` carries the type's instantiation code per platform: `symbol` (what you call to create an instance), `definition` (the file that defines the `symbol`, to read the signature: `path`, `url` and `ref` of the specialization's `repo`, `localFile` relative to the client's working directory and `exists` per the project's local clone; `null` without `path`), `params`, `values` and `notes`. The server only checks whether the file exists: it never reads code. " +
        'Every annotation also carries `style` (`{ id, name }` or `null`), `overrides` (the linked fields it stores over its style) and, when typed, `resolved` (`{ <key>: { value, from } }`, `from` being `style` or `marking`): see get_annotation.',
      inputSchema: {
        ref: refArg,
        project: optionalProjectArg,
        platform: platformArg
          .optional()
          .describe(
            'Only the `code` of this platform (e.g. the one you will write the solution in).',
          ),
        select: selectArg,
      },
      annotations: READ_ONLY,
    },
    ({ ref, project, platform, select }) =>
      respond(() =>
        selecting(select, MARKING_KEYS, async () => {
          const item = await resolveItem(roots, ref, project, 'm');
          const arrow = projectIndex(item.refs.project).arrows.get(item.id);
          if (arrow) return arrowView(codeContext(roots, item.refs), arrow, platform);
          const marking = projectIndex(item.refs.project).markings.get(item.id);
          if (!marking) throw new ToolError('not-found', `marking not found: ${ref}`);
          return markingView(codeContext(roots, item.refs), marking, platform);
        }),
      ),
  );

  server.registerTool(
    'get_code_hints',
    {
      description:
        "The calls to write on a platform from a marking, with the instantiation code of each type. `types` carries, per `specId/typeId`, the `symbol` (what you call to create an instance), the `definition` (the file that defines it, to read the signature: `path`, `url` and `ref` of the specialization's `repo`, `localFile` and `exists` per the local clone), `params`, `values` and `notes`. `repos` carries the platform's repository (`url`, `ref`, `localPath`). `anchor` (`marking`, `side`, `align`: only when the marking is anchored, also on the `tree` node) gives the target marking and the effective side and alignment (the declared ones or the component's), to position the anchored element (tooltip, badge, menu) relative to the target on the platform. `direction` (`ltr` or `rtl`) is the effective reading direction of the marking's container (also on each `tree` node): there is no parameter in `code`; write the platform's wrapper (Compose: `CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl)`; web: `dir=\"rtl\"`). The `tree` mirrors the marking and its descendants and, on each typed annotation, carries `type` (the key of `types`), `label`, `layer`, `args` (the call's arguments, with the instance's values already translated), `values` (resolved reference values, e.g. `User.name`) and the linked events under the owner (`linked`), with no file per annotation. " +
        "Specialization 9: `types` carries the base's raw `code` (it may have `variants`) and, on annotations of types with `variants`, the `tree` carries `code` with the variant's resolved code (`symbol`, `definition`, `params`, `values`, `notes`, without `variants`; the `symbol` of an `outlined` Button is that of the `outlined` case): when the annotation has `code`, use it in place of the one in `types`. " +
        'On each type in `types`, `notices` (only when there are any) carries the fidelity notices of the specialization, the type, the fields and the columns, by severity: `kind`, `message`, `since?`, `ref?` (the origin) and the place (`key?`, `column?`). They say where the drawing differs from the real component (`diverges`), which the user may want to know; ignore those whose `message` starts with the id of another platform (there is no per-platform filter). ' +
        'Types in `unmappedTypes` have no instantiation code on this platform and carry no notices (see `get_specialization`).',
      inputSchema: {
        ref: refArg,
        platform: platformArg,
        project: optionalProjectArg,
        select: selectArg,
      },
      annotations: READ_ONLY,
    },
    ({ ref, platform, project, select }) =>
      respond(async () => {
        const item = await resolveItem(roots, ref, project, 'm');
        return codeHintsView(codeContext(roots, item.refs), item.id, platform, select);
      }),
  );

  server.registerTool(
    'find_by_code',
    {
      description:
        "From code to mapping (which types are instantiated with this file or symbol, and where they are marked): the types of the applied specializations whose `code` points to a file (`code.<platform>.path`) and/or symbol (`code.<platform>.symbol`), with the annotations of those types. `path` matches the whole path or the last segments (`DSButton.kt` matches `app/…/DSButton.kt`; `Button.kt` does not); `symbol` matches by equality; with both, the same platform must match both. Without `project`, searches all projects in the roots. In specialization 9 (`variants`), the search compares against each annotation's resolved code: the base symbol only brings the base annotations and a variant's only its own; `path` brings all those that point to the file. Returns the project (`project`, the folder name, and `path`, its path as in list_projects), the type, the raw `code` (`symbol` and `definition`, with `variants`) of the platforms that matched and the `mapping://` references of the annotation, the marking and the container. Does not open code files.",
      inputSchema: {
        project: projectArg
          .optional()
          .describe('Project to search in. Without it, searches all those in the roots.'),
        path: z
          .string()
          .optional()
          .describe(
            'File: whole path (relative to the repository root) or only the end by whole segments (e.g. "DSButton.kt").',
          ),
        symbol: z
          .string()
          .optional()
          .describe("Exact symbol of the type's `code` (class, component or function)."),
      },
      annotations: READ_ONLY,
    },
    (args) => respond(() => findByCodeResult(roots, args)),
  );

  server.registerTool(
    'get_annotation',
    {
      description:
        "An annotation (free-form or typed): content, layer, marking, owner and linked ones, resolved outgoing references (`refs`, with a 0-based `row` and the `column`), backlinks (one entry per source, with `fields`) and pending items. A linked annotation carries the role it holds in the owner (`parentRole` and `roleName`); an owner whose type declares roles carries `linkedByRole` (`label`, `roles` with the children of each role in the type's order and `unassigned`: those without a role or with a role the owner does not offer, which are `missing-role` / `unknown-role` pending items). To find an owner's children read `linkedByRole` (or `linked`), not the raw `allowedChildren` list. " +
        "`style` is the type style the annotation uses (`{ id, name }`, `null` without one); `resolved` (typed annotations only) gives each field's meaning as `{ <key>: { value, from } }`, where `from` is `style` for a linked field the annotation stores empty and `marking` for what it stores; `overrides` lists the linked fields the annotation stores itself over its style (`[]` without a style). `tags` (typed, when a `tagSet` field has a value) names the tags each field holds, in order: `{ <key>: [{ id, name, color, icon? }] }`, `{ id, unknown: true }` for a stored id that is no tag (`values` keeps the ids).",
      inputSchema: { ref: refArg, project: optionalProjectArg, select: selectArg },
      annotations: READ_ONLY,
    },
    ({ ref, project, select }) =>
      respond(() =>
        selecting(select, ANNOTATION_KEYS, async () => {
          const item = await resolveItem(roots, ref, project, 'a');
          const annotation = projectIndex(item.refs.project).annotations.get(item.id);
          if (!annotation)
            throw new ToolError('not-found', `annotation not found: ${ref}`);
          return annotationDetail(codeContext(roots, item.refs), annotation);
        }),
      ),
  );

  const containerOf = async (ref: string, project: string | undefined) => {
    const item = await resolveItem(roots, ref, project, 'i');
    const container = projectIndex(item.refs.project).containers.get(item.id);
    if (!container) throw new ToolError('not-found', `container not found: ${ref}`);
    return { item, container };
  };

  server.registerTool(
    'get_container',
    {
      description:
        'A container of the project (the reference `mapping://<project>/i/<code>`: the letter `i` is the container): `file` (image file, or `null`), `background` (when there is no file: the color `#RRGGBB` or `{ "$token": "<name>" }` as stored, `null` with a file) and `resolvedBackground` (the `#RRGGBB` it resolves to in the effective drawing mode of the container, `null` with a file), absolute path of the file (if it exists), dimensions, position, lock, `drawingMode` (the drawing mode the container pins, a map axis → entry; `null` = follows the project), `effectiveDrawingMode` (the one that applies to it: a map with every declared axis), `direction` (the reading direction the container pins, `ltr` or `rtl`; `null` = follows the project), `effectiveDirection` (the one that applies to it), `classes` (the chosen container classes, a map `set id → class id`, `null` when none) and `effectiveClasses` (every class that applies: the chosen ones an applied specialization declares and the computed ones, from the size ÷ density; a stored choice nobody declares stays in `classes` only), `parent` (the canvas marking that contains the container, or `null`), `variants` (the other containers that are the same screen in another size, `[{ ref, name, page: { id, name }, effectiveClasses }]`, empty without a link; set with `variantOf` in `add_container` and `update_container`), `missingTypes` (the annotation types the variants map and this container does not, `[{ type, name, variants }]`: a hint, not a pending item) and the first-level markings.',
      inputSchema: { ref: refArg, project: optionalProjectArg, select: selectArg },
      annotations: READ_ONLY,
    },
    ({ ref, project, select }) =>
      respond(() =>
        selecting(select, CONTAINER_KEYS, async () => {
          const { item, container } = await containerOf(ref, project);
          return containerView(roots, item.refs, container);
        }),
      ),
  );

  server.registerTool(
    'get_image',
    {
      description:
        'Old (accepted with a warning for one version): use get_container, which returns the same.',
      inputSchema: { ref: refArg, project: optionalProjectArg },
      annotations: READ_ONLY,
    },
    ({ ref, project }) =>
      respond(async () => {
        const { item, container } = await containerOf(ref, project);
        return {
          ...(await containerView(roots, item.refs, container)),
          warnings: [deprecatedTool('get_image', 'get_container')],
        };
      }),
  );

  server.registerTool(
    'resolve',
    {
      description:
        'What a reference designates (marking, container or annotation; the letter `i` of the reference is the container; also layer `…/l/…`, conversation `…/c/…` and, inside an annotation, field `…/a/<code>/f/<field>` (a subfield of an object adds one `/f/<key>` per object level, `…/f/variant/f/category`), entry `…/a/<code>/e/<code>` and row `…/a/<code>/f/<field>/r/<code>[/f/<column>/r/<code>…]`, the `/f/` levels mixing object keys and table columns; a subfield below a row ends it with `/f/<key>…` and resolves to that row, with `cell` and `cellValue`) and returns the reference (URL only), the kind (`marking`, `arrow`, `container`, `annotation`, `layer`, `thread`, `field`, `entry` or `row`) and the identification fields (id, project, name, container or marking/layer, rect; for field, entry and row, `annotation`, `key` and `value`; the `key` of a subfield is the dotted path `variant.category`, that of a row in a table inside an object is the top-level field key), without the readable path (that is get_marking, get_container or get_annotation). Use before get_* when you do not know the kind.',
      inputSchema: { ref: refArg, project: optionalProjectArg },
      annotations: READ_ONLY,
    },
    ({ ref, project }) =>
      respond(async () => {
        const extended = await resolveExtended(roots, ref, project, resolveItem);
        if (extended) return extended;
        const item = await resolveItem(roots, ref, project);
        const index = projectIndex(item.refs.project);
        const { refs } = item;
        const arrow = item.kind === 'm' ? index.arrows.get(item.id) : undefined;
        const base = {
          kind: arrow
            ? 'arrow'
            : { m: 'marking', i: 'container', a: 'annotation' }[item.kind],
          ref: refs.ref(item.kind, item.id),
          id: item.id,
          project: { name: refs.projectName, path: item.loaded.location.path },
        };
        if (arrow) {
          return {
            ...base,
            name: arrow.name,
            from: refs.ref('m', arrow.from),
            to: refs.ref('m', arrow.to),
            style: arrow.style,
          };
        }
        if (item.kind === 'm') {
          const marking = index.markings.get(item.id)!;
          return {
            ...base,
            name: marking.name,
            container:
              marking.containerId === null ? null : refs.ref('i', marking.containerId),
            rect: marking.rect,
          };
        }
        if (item.kind === 'i') {
          const container = index.containers.get(item.id)!;
          return {
            ...base,
            name: container.name,
            file: container.file,
            background: container.background,
            resolvedBackground: containerBackgroundColor(refs.project, container.id),
          };
        }
        const annotation = index.annotations.get(item.id)!;
        return {
          ...base,
          marking: refs.ref('m', annotation.markingId),
          layer: index.layers.get(annotation.layerId)?.name ?? annotation.layerId,
        };
      }),
  );

  server.registerTool(
    'get_specialization',
    {
      description:
        "The full JSON of a specialization applied to the project (layers, types, fields, descriptions and guidance, and the code platforms with each one's `repo`; with platforms, `codeHint` says what the `code` of the types is (the instantiation code: `symbol` is what you call to create an instance, `path` the file that defines it, to read the signature)), to learn the annotation types before reading or writing typed annotations. In formatVersion 4 it also carries `component`, `doc`, `examples`, `fonts`, `origins` and `migrations` and, when the copy is a package, `package: { dir, files }` (see list_components and get_component to read the components). In formatVersion 10 the `table` types, fields and columns may carry `notices` (notices `{ kind, message, since?, ref? }`, with `kind` `removed`, `deprecated`, `diverges` or `pending`): read them before creating an annotation or saving a value; a notice only informs and blocks nothing, but do not use anything `removed` or `deprecated` without telling the user. In formatVersion 11 the JSON comes as it is: `allowedChildren` may mix type ids and CLAUSES `{ layer, groups? }` (the whole layer, or only the types of the listed groups; the types an owner accepts are the union, in order; the server already resolves this for you in the views and in validation, so do not build the list by hand), layers declare `groups` and types say which ones they belong to, `childRoles` (+ `childRolesLabel`) on the owner list the ROLES in which a child links to it (use `role` in create_annotation/update_annotation) and `docRepos` + the `doc` object `{ repo, path }` point to the type's document in an external repository (get_component reads it through the project's clone). In formatVersion 12 `migrations` gains the role steps `rename-role` (`type`, `from`, `to`), `remove-role` (`type`, `role`, `mode`: `clear` or `unlink`) and `set-role` (`type`, `role`, `childType`?): renaming or removing a role from `childRoles`, or giving roles to a type that had none, is a BREAKING change of the version contract and requires the step; a role step in a version before 12 is an error (`only allowed with formatVersion 12`). In formatVersion 20 `fileFormats` (at the root) lists the file formats the specialization handles through a plugin of its package (`id`, `name`, `extension`, `plugin`, `contract`, `scope`, `examples`): the plugin text is in `package.files` (`plugins/*.js`), and export_format and `import_format` run it isolated; read `mapping-docs://PLUGIN-FORMAT.md` for the contract. In formatVersion 21 the JSON may carry `documents` at the root (`[{ id, name, doc }]`, the library's general documents: `doc` is a package `.md` or `{ repo, path }` of `docRepos`; read one with get_library_document) and `containerClasses` at the root (sets `{ id, name, by?, classes: [{ id, name, below? }] }`: computed from the container's size when `by` is `width` or `height`, chosen per container otherwise), `classes` on a ready-made size of `containers` (`{ <chosen set>: <class> }`) and `appliesIn` on a type (`{ <set>: [<class>, …] }`, the classes the type is meant for); a marking in a container outside them is a pending item. The JSON is followed by `tokens` (when the specialization declares `tokens`), the index of its named values in the default selection: per token name `{ kind (color, number, family or composite), value (a scalar) or fields (a composite: field → value), aliasOf (the target name, for an alias), varies (the axes it varies by), description, group, notices }`, so you can pick a `$token` without walking the raw `tokens`. In formatVersion 22 `sources` are plain data: there is no `origins` (the plugin of a file format, `fileFormats`, replaces it) and `path`, `slot` and `ignore` of `sources` stand for any `system`, as data the plugins read. In formatVersion 29 the JSON may carry `design` at the root and `topics` on an entry of `documents`. `design` (formatVersion 29) and `topics` on a library document come as they are in the file; for the design rules, with the values the server inferred and their `source`, use get_design_guidance. In formatVersion 30 a type may carry `usage` (`when`, `whenNot`, `aliases`, `emphasis`, `related`: when to use the type, when not, the other names people ask for it by, its emphasis and the types it is confused with), as written in the file; get_component returns it for one type. A type without `usage` is normal. In formatVersion 33 the JSON may also carry `catalogPage` at the root (`sections` and `header`, which the Catalog's component page follows), returned as written; a section it leaves out stays readable here and in `get_component`. In formatVersion 32 the JSON may carry `patterns` at the root (the screen patterns the library lists: `id`, `name`, `description`, `when`, `whenNot`, `aliases`, `file`, `doc`, `appliesIn`), as written in the file; the tools of this stage read them. A library without `patterns` is normal. In formatVersion 34 a `table` column may be a nested `table` (up to 4 levels); in formatVersion 35 a field may be an `object` with inner `fields` (also as a `table` column), returned as written, up to 4 levels counting tables and objects together. In formatVersion 37 a `fileFormats` entry may carry `scope: \"marking\"`, as written in the file: its plugin exports one marking and its descendants. In formatVersion 38 a type may carry `notes` (a package `.md`, the free section of the Catalog's component page) and `catalogPage` may carry `notesTitle`, both as written in the file; get_component returns the notes text. In formatVersion 40 the root may carry `inlineFormats`, the inline text formats, as written in the file.",
      inputSchema: {
        project: projectArg,
        specId: z
          .string()
          .describe('Id of the specialization (e.g. "sdui"); see get_project.'),
      },
      annotations: READ_ONLY,
    },
    ({ project, specId }) =>
      respond(async () => {
        const loaded = await loadProject(roots, await findProject(roots, project));
        const view = specializationView(new Refs(loaded), specId);
        // Applied v4 package: the list of the files in the `specs/<id>/` folder (the app's copy).
        const pkg = await listPackageFiles(roots, loaded.location.dir, String(view.file));
        return pkg === null ? view : { ...view, package: pkg };
      }),
  );

  server.registerTool(
    'export_format',
    {
      description:
        "Generates the text of a file format of a specialization (`fileFormats`, formatVersion 20) from the project: the specialization's plugin, run isolated (never code from the mapped repository), reads the typed annotations of that specialization and returns `{ text, fileName, warnings }`. `format` is `<specId>/<formatId>` (see `fileFormats` in get_project). With scope `container` the format needs `container` (a container reference, code or name; without it `invalid-arguments`); with scope `marking` it needs `marking` (a marking reference, code, id or a name only one marking has; without it `invalid-arguments`) and exports that marking and its descendants, named `<marking name>.<extension>`; with scope `project` the whole project is exported. An argument the scope does not use is ignored with a warning. A shared code or name is `ambiguous-ref` (`candidates` lists the references) and an arrow is `wrong-kind`. Read-only: the server never writes the file, so save `text` as `fileName` yourself. Errors: `format-not-found` (`formats` lists the available ones), `not-found`, `ambiguous-ref`, `wrong-kind`, `plugin-failed`, `plugin-timeout`, `plugin-limit`, `plugin-output-invalid`. To read a file of the format back into the project, use `import_format` in plan_changes/propose_changes (`marking`: into one marking).",
      inputSchema: {
        project: projectArg,
        format: z
          .string()
          .describe('The format, as `<specId>/<formatId>` (e.g. `data-model/openapi`).'),
        container: z
          .string()
          .optional()
          .describe(
            'Container to export (reference `mapping://project/i/code`, code, id or name). Required with scope `container`; ignored, with a warning, with the other scopes.',
          ),
        marking: z
          .string()
          .optional()
          .describe(
            'Marking to export with its descendants (reference `mapping://project/m/code`, `m/code`, code, id or a name only one marking has). Required with scope `marking`; ignored, with a warning, with the other scopes.',
          ),
      },
      annotations: READ_ONLY,
    },
    (args) => respond(() => exportFormat(roots, args)),
  );

  /** The container marking of an `m` reference (an arrow and a canvas marking have no image). */
  const imageMarkingOf = async (ref: string, project: string | undefined) => {
    const item = await resolveItem(roots, ref, project, 'm');
    return { item, marking: drawableMarking(item.refs, item.id, ref) };
  };
  /** An `m` reference to an arrow: the arrow (`get_marking_image` draws it, `render_marking` refuses). */
  const arrowOf = async (ref: string, project: string | undefined) => {
    const item = await resolveItem(roots, ref, project, 'm');
    const arrow = projectIndex(item.refs.project).arrows.get(item.id);
    return arrow === undefined ? undefined : { item, arrow };
  };

  server.registerTool(
    'get_marking_image',
    {
      description:
        'Returns, as an image, the crop of a container marking (a canvas marking fails with `canvas-marking`; mode "crop", with optional `padding` in container pixels) or the whole container with the marking outlined in magenta (mode "context"). On an ARROW whose two ends are in one container it returns the crop of the box over the arrow and both ends (with `padding`), or the whole container with that box outlined, drawn like render_container (the file underneath, the components, the arrows), with `drawing: "rendered"` and `arrows`; `outlineChildren` is ignored with a warning; an arrow between containers or on the canvas fails with `arrow` (render_container of a container draws the arrows whose two ends are in it). With `outlineChildren`, outlines the direct children in different colors and the response carries the legend color → name → reference. The response text says the region shown, the scale and where the marking ended up in the returned image. In a container without a file (background only), the crop shows the drawing of the components and the arrows between them (`drawing: "rendered"`, the same as render_container: real text, shadow, dashes and icons). The response carries `url` (local HTTP, only on this computer, valid while this server runs) and `markdown`: paste the `markdown` in the reply when the client does not show the `image` content in the chat (e.g. Cursor).',
      inputSchema: {
        ref: refArg,
        project: optionalProjectArg,
        padding: z
          .number()
          .int()
          .min(0)
          .max(4096)
          .optional()
          .describe(
            'Margin around the marking, in container pixels (default 0; limited to its edges). Only in "crop" mode.',
          ),
        mode: z
          .enum(['crop', 'context'])
          .optional()
          .describe(
            '"crop" (default): only the crop. "context": the whole container with the marking highlighted.',
          ),
        outlineChildren: z
          .boolean()
          .optional()
          .describe(
            'Outlines the child markings in different colors and returns the legend as text.',
          ),
        maxSize: maxSizeArg,
        format: formatArg,
      },
      annotations: READ_ONLY,
    },
    ({ ref, project, ...options }) =>
      respondWithImage(async () => {
        const drawn = await arrowOf(ref, project);
        if (drawn !== undefined) {
          return arrowImage(roots, drawn.item.refs, drawn.arrow, options, images);
        }
        const { item, marking } = await imageMarkingOf(ref, project);
        return markingImage(roots, item.refs, marking, options, images);
      }),
  );

  server.registerTool(
    'get_container_file',
    {
      description:
        'Returns the whole image of a container that has a file, scaled down if the longest side exceeds `maxSize`. On a container with only a background (no file) it fails with `container-without-file`: render_container draws such a screen. To see just one marking, use get_marking_image. The response carries `url` (local HTTP, only on this computer, valid while this server runs) and `markdown`: paste the `markdown` in the reply when the client does not show the `image` content in the chat (e.g. Cursor).',
      inputSchema: {
        ref: refArg,
        project: optionalProjectArg,
        maxSize: maxSizeArg,
        format: formatArg,
      },
      annotations: READ_ONLY,
    },
    ({ ref, project, ...options }) =>
      respondWithImage(async () => {
        const { item, container } = await containerOf(ref, project);
        return imageFile(roots, item.refs, container, options, images);
      }),
  );

  const zoomArg = z
    .number()
    .min(MIN_ZOOM)
    .max(MAX_ZOOM)
    .optional()
    .describe(
      `Magnification of the drawing (default 1 = one container pixel per output pixel; from ${MIN_ZOOM} to ${MAX_ZOOM}). Above the image pixel limit the tool fails with \`image-too-large\`, like get_marking_image.`,
    );
  const drawingModeArg = z
    .union([z.string(), z.record(z.string(), z.string())])
    .optional()
    .describe(
      'Drawing mode across the whole drawing: a map axis → entry (`{ "theme": "dark" }`: the listed axes are pinned, the others follow each container\'s effective mode), or a string (an entry of the `tokens` of the applied specializations, such as "light" or "dark": set on every axis that declares it). An axis or entry no applied specialization declares fails with `invalid-arguments` and the declared axes in `drawingAxes`. Default: each container\'s effective mode (the one it pins, otherwise the project\'s, otherwise the first entry of each axis). The result echoes the `drawingMode` given.',
    );
  const directionArg = z
    .enum(READING_DIRECTIONS)
    .optional()
    .describe(
      "Reading direction (`ltr` or `rtl`) across the whole drawing: in `rtl` the rows, grids and `start`/`end` positions mirror, as in the app with the container set to Right to left. Default: each container's effective direction (the one it pins, otherwise the project's, otherwise `ltr`). The result carries the `direction` used (`null` = each container's own).",
    );
  const backgroundArg = z
    .enum(['image', 'none'])
    .optional()
    .describe(
      '"image" (default): paints the container\'s file underneath (without a file, its background color); "none": transparent background, only the drawing of the components (png or webp).',
    );
  const arrowsArg = z
    .boolean()
    .optional()
    .describe(
      "Draws the arrows (default true): each arrow whose two ends are in the drawn space (in `render_marking`, in the drawn subtree), with the canvas's route, markers, line, color and label chip; an arrow whose end is hidden, or that leaves the container, is not drawn. `false` draws none. The response carries `arrows`, how many were drawn (`0` included).",
    );
  const PREVIEW_NOTE =
    'With `operations` or `operationsFile` (the plan_changes batch) it draws the result of the batch; with `proposal` an open proposal as it would be; with both, the batch applied over the proposal (see your fix before revise_proposal). Nothing is written. The items the batch creates are cited by their `$alias` (`as`; with `project`, which a `$alias` does not carry) and come back with `alias` and `provisional: true`; the response carries `preview`. An invalid batch is `invalid-batch` (nothing drawn: fix it with plan_changes). The fonts of a package that the batch or proposal applies or updates measure and draw the text (a declared font the package does not carry is a `warning`), and so do its package images (read from the package files of the batch, then the proposal folder, then the project copy). ';
  const RENDER_NOTE =
    "The drawing is the server's, with real text (bundled free font, or the library's `fonts` when declared), stroke with `align`/`cap`/`join`/`sides`/dashes, blurred shadow, gradients (linear, radial and angular), icons and the images of the library package; the remote image becomes a placeholder. It is not a capture of the app. The response carries `url` (local HTTP, only on this computer, valid while this server runs) and `markdown`: paste the `markdown` in the reply when the client does not show the `image` content in the chat.";

  server.registerTool(
    'render_marking',
    {
      description:
        "Draws, as a PNG image, the component of a container marking and that of its whole subtree (the children), with `zoom`, `drawingMode`, `direction`, `background` and `arrows` (the arrows of the subtree, default on). This is how the agent checks a component's drawing without opening the app. " +
        PREVIEW_NOTE +
        RENDER_NOTE,
      inputSchema: {
        ref: refArg,
        project: optionalProjectArg,
        ...previewArgs,
        zoom: zoomArg,
        drawingMode: drawingModeArg,
        direction: directionArg,
        background: backgroundArg,
        arrows: arrowsArg,
        padding: z
          .number()
          .int()
          .min(0)
          .max(4096)
          .optional()
          .describe('Margin around the marking, in container pixels (default 0).'),
        format: z.enum(['png', 'webp', 'jpeg']).optional().describe('Default png.'),
      },
      annotations: READ_ONLY,
    },
    ({ ref, project, proposal, operations, operationsFile, ...rest }, extra) =>
      respondWithImage(async () => {
        const preview = { ref, project, proposal, operations, operationsFile };
        const options = { ...rest, signal: extra.signal };
        if (hasPreview(preview)) {
          return previewMarking(roots, Date.now, preview, options, images);
        }
        const { item, marking } = await imageMarkingOf(ref, project);
        return renderMarking(roots, item.refs, marking, options, images);
      }),
  );

  server.registerTool(
    'render_container',
    {
      description:
        'Draws, as a PNG image, the components of all the markings of a container (with or without a file), with `zoom`, `drawingMode`, `direction`, `background` and `arrows` (the arrows whose two ends are in the container, drawn after the components, default on; `arrows: false` hides them). On a container without a file it is the same drawing get_marking_image shows. ' +
        PREVIEW_NOTE +
        RENDER_NOTE,
      inputSchema: {
        ref: refArg.optional(),
        refs: z
          .array(z.string())
          .optional()
          .describe(
            `${MIN_RENDER_REFS} to ${MAX_RENDER_REFS} containers instead of \`ref\`: one image each, the batch prepared once (no \`compare\`/\`region\`).`,
          ),
        project: optionalProjectArg,
        ...previewArgs,
        zoom: zoomArg,
        drawingMode: drawingModeArg,
        direction: directionArg,
        background: backgroundArg,
        arrows: arrowsArg,
        region: z
          .object({
            x: z.number(),
            y: z.number(),
            width: z.number().positive(),
            height: z.number().positive(),
          })
          .optional()
          .describe(
            'Draws only this window of the container, in container pixels, at the asked `zoom` (with or without `proposal`/`operations`/`operationsFile`): a tall page is readable at `zoom` 2 or more. A region partly outside is clipped to the container (a `warning`, and the response `region` is the drawn one); one that does not touch the container is `region-outside-container` (the details carry the container size); output above the pixel limit is `image-too-large`.',
          ),
        compare: z
          .object({
            ref: z
              .string()
              .optional()
              .describe(
                'The container on the before side (default: the call\'s `ref`): give it when the call\'s side recreates the container (`ref: "$new"`, `compare: { ref: "<old reference>" }`).',
              ),
            proposal: previewArgs.proposal,
            ...batchOperationsArgs,
          })
          .optional()
          .describe(
            "Compares two drawings: this object describes the BEFORE side and the call's own `ref` and `proposal`/`operations`/`operationsFile` are the AFTER side. `compare: {}` is the project as it is (today); `compare.operations` or `compare.operationsFile` (one of them) a batch and `compare.proposal` an open proposal, with the rules of the preview arguments; both sides are in the same project (another one is `project-mismatch`) and use the call's `zoom`, `region`, `drawingMode`, `direction`, `background`, `arrows` and `format`. The response carries `compare` with `pixels` (the different output pixels, exact: any channel of RGBA, or a pixel that exists on one side only), `ratio`, `regions` (the boxes of the changed regions in container pixels, largest first, at most 20, `regionsOmitted` counts the rest), `sizeChanged` and `before`/`after` (each with `ref`, `alias`/`provisional`/`preview` as the preview returns them, `width`, `height` and, with `url`/`markdown`, that side's whole drawing). The `image` is the side-by-side crop of the regions (before on the left, after on the right, each region outlined in magenta); with no difference it is the after drawing. A crop above the pixel limit is `image-too-large`, with a `fittingZoom` and the box that covers all the changes in `region` (call again with that `zoom` or lower, or with part of that `region`). An invalid batch is `invalid-batch` naming the side. Nothing is written.",
          ),
        format: z.enum(['png', 'webp', 'jpeg']).optional().describe('Default png.'),
      },
      annotations: READ_ONLY,
    },
    (
      { ref, refs, project, proposal, operations, operationsFile, compare, ...rest },
      extra,
    ) =>
      respondWithImage(async () => {
        const options = { ...rest, signal: extra.signal };
        if (refs !== undefined) {
          checkManyRefs(ref, refs, compare, rest.region);
          const many = { refs, project, proposal, operations, operationsFile };
          if (hasPreview(many)) {
            return previewContainers(roots, Date.now, many, options, images);
          }
          const found = [];
          for (const one of refs) found.push(await containerOf(one, project));
          const [first] = found;
          if (
            found.some(
              ({ item }) => item.loaded.location.dir !== first!.item.loaded.location.dir,
            )
          ) {
            throw new ToolError(
              'project-mismatch',
              '`refs` must all be containers of the same project',
            );
          }
          return renderContainers(
            roots,
            first!.item.refs,
            found.map(({ container }) => ({ container })),
            options,
            images,
          );
        }
        if (ref === undefined) {
          throw new ToolError(
            'invalid-arguments',
            'give `ref` (one container) or `refs` (2 to 12)',
          );
        }
        const preview = { ref, project, proposal, operations, operationsFile };
        if (compare !== undefined) {
          const today = async (itemRef: string, name: string | undefined) => {
            const { item, container } = await containerOf(itemRef, name);
            return { refs: item.refs, container };
          };
          return renderCompare(roots, Date.now, today, preview, compare, options, images);
        }
        if (hasPreview(preview)) {
          return previewContainer(roots, Date.now, preview, options, images);
        }
        const { item, container } = await containerOf(ref, project);
        return renderContainer(roots, item.refs, container, options, images);
      }),
  );

  registerFlowTools(server, {
    roots,
    images,
    respond,
    respondWithImage,
    projectArg,
    previewArgs,
    drawingModeArg,
    zoomArg,
    previewNote: PREVIEW_NOTE,
  });

  registerDesignAuditTools(server, {
    roots,
    respond,
    refArg,
    optionalProjectArg,
    previewArgs,
    drawingModeArg,
    previewNote: PREVIEW_NOTE,
    onDisk: async (ref, project) => {
      const { item } = await containerOf(ref, project);
      return { refs: item.refs, id: item.id };
    },
  });

  server.registerTool(
    'get_image_file',
    {
      description:
        'Old (accepted with a warning for one version): use get_container_file, which returns the same.',
      inputSchema: {
        ref: refArg,
        project: optionalProjectArg,
        maxSize: maxSizeArg,
        format: formatArg,
      },
      annotations: READ_ONLY,
    },
    ({ ref, project, ...options }) =>
      respondWithImage(async () => {
        const { item, container } = await containerOf(ref, project);
        return withWarnings(
          await imageFile(roots, item.refs, container, options, images),
          [deprecatedTool('get_image_file', 'get_container_file')],
        );
      }),
  );

  server.registerTool(
    'plan_changes',
    {
      description:
        'Preview of a batch of changes: validates against the Mapping rules and returns whether it is valid, the errors per operation, a readable summary, the counts, the new pending items (`issues`), the new specialization notices and the references of the items that will be created (the default answer is compact: `notices.new` is the number of notices, `aliases` maps each `as` alias to its final reference and `omitted` lists what was left out; pass `detail: "full"` for `notices.new` as one entry per notice, `{ type, kind, message, key?, column?, annotations }` with `annotations` the number of annotations of the batch it affects, and for `created`; a notice blocks nothing), and how many changes the user would have to review. It does NOT write anything (not even a proposal). ' +
        'The operations are applied in order; a created item can be cited in the following ones by its `as` alias (e.g. "$door"). Locked items cannot be moved, resized or deleted. The size of a materialized marking (an instance of a type with a component) is always the one its materialization gives, laid out after every operation, so there is nothing to fit or arrange after a value, a child or a parent changes: the `rect` of `create_marking` and `update_marking` gives only the position (the warning `ignored-argument` names the size it ignored), and to resize an axis write the number field its `sizing` reads (`get_marking.sizeFields` says which). `fit_marking` only corrects a marking whose size differs from its materialization (the pending item `size-differs`; a project that came from outside), `arrange_marking` is accepted and does nothing (it warns). A marking with `anchor` (`create_marking`/`update_marking`) is only linked to the target: to snap it against the target (after anchoring it or changing its size) include `snap_to_anchor`; moving the target already carries the anchored ones along. `op` (in `created` and `warnings`), `index` (in `errors`) and the numbers of `summary` are the 0-based position of the operation in the batch. Each created marking or container comes in `created` with its final place (`parent`, and `container` for a marking), and `membership` is always present (`[]` when nothing that existed changes place). The "For everyone" perspectives are changed in the same batch (`add_perspective`, `rename_perspective`, `delete_perspective`, `send_to_perspective`, `remove_from_perspective`, `move_in_perspective`); a root the batch creates enters no perspective unless it is sent, and `changes.perspectives` counts the perspectives created, changed and deleted. Type styles and project icon packs are changed in the same batch too: `create_style`, `update_style` and `delete_style` (a style is cited by its id or by the `as` alias of a `create_style` earlier in the batch; `delete_style` detaches the annotations that use it), the `style` of the `annotation` of `create_marking`, of `create_annotation` and of `update_annotation` (`null` detaches), and `create_icon_pack`, `update_icon_pack` and `delete_icon_pack` (an icon of a pack is written `<pack>:<name>` in an `icon` field). Tags are changed in the same batch: `create_tag` (`set`, `name`, optional `color`, `icon`, `description`; `as` names it), `update_tag` (a `name` the set already has MERGES the two, as in the app) and `delete_tag` (it leaves every value); a tag is cited by its id, `set/name` or an alias, and a `tagSet` value of `create_annotation`/`update_annotation` is a list of tag names or ids (an unknown name creates the tag in the set, with the next color of the set). `render_marking` and `render_container` draw a batch that creates and applies a style or a pack before any proposal exists. A free layer lives only while it has annotations: the batch checks it once, at its end, so `create_layer` goes with its first `create_annotation` in the same batch (a layer created and left with no annotation is not created, with the warning `layer-without-annotation`; one whose last annotation the batch deletes is removed with it), and `move_layer` is accepted and changes nothing (the order follows the creation order). A whole screen (or any tree of instances) is one `create_tree` operation: the `tree` (inline, or a `file` in the roots or the scratch folder) gives each node its `type`, `values`, `slot`, `name` and `children`, and the server places and lays it out as the same `create_marking` operations in pre-order would (up to 1,000 nodes and 32 levels per tree, 5,000 nodes per batch here and 1,000 in propose_changes). Every problem of the tree comes at once in `errors`, each with its `node` path (`tree.children[2]`) and nothing is created; `created`, `issues.new` and `warnings` carry the `node` of each item, a full or refusing slot is a pending item, never a problem, and a later operation cites a node by its `as` alias (a failed tree defines none: `alias-unavailable`). To change a screen that exists, keeping its instances, one `update_tree` per root takes `marking` and the edited `tree` (or `file`): a node with `ref` updates that instance and keeps its ids, a node without one creates it, a member no node cites is removed with its descendants, and `treeUpdates` in the report lists what each update changed and removed. See docs/TREE-FORMAT.md. To send the change to the user, use propose_changes (the agent never writes the project directly). ' +
        DESIGN_KEY_TEXT,
      inputSchema: {
        project: projectArg,
        proposal: z
          .string()
          .optional()
          .describe(
            "Plans over an OPEN proposal (reference `mapping://<project>/p/<code>`, as get_proposal takes it): the batch starts from the proposal's whole proposed state (every change, the rejected ones too), the same state revise_proposal starts from, and cites the proposal's items by their final reference (the `created` of propose_changes). Use it to plan each part of a proposal built in parts before sending it with revise_proposal. A proposal that is not open is `not-open`, one with an applied change is `proposal-applied`. Nothing is written.",
          ),
        ...batchOperationsArgs,
        detail: detailArg,
      },
      annotations: READ_ONLY,
    },
    ({ project, proposal, detail, ...args }, extra) =>
      respond(async () => {
        const operations = await resolveOperations(roots, args);
        const resolved =
          proposal === undefined
            ? undefined
            : await resolveProposal(roots, proposal, project);
        const location = resolved?.location ?? (await findProject(roots, project));
        return batchAnswer(
          await planChanges(
            roots,
            location,
            operations,
            Date.now,
            extra.signal,
            resolved === undefined
              ? undefined
              : {
                  ref: resolved.refs.ref(resolved.stored.id),
                  options: await batchOptions(
                    roots,
                    Date.now,
                    location,
                    resolved,
                    extra.signal,
                  ),
                },
          ),
          detail,
        );
      }),
  );

  const clientName = () => server.server.getClientVersion()?.name;
  const threads = new Threads(roots, Date.now, clientName);
  const proposals = new Proposals(roots, Date.now, clientName, threads);
  registerThreadTools(server, {
    threads,
    respond,
    projectArg,
    optionalProjectArg,
  });
  registerDesignTools(server, { roots, respond });
  registerPatternTools(server, { roots, respond });
  registerCatalogSheetTool(server, { roots, respondWithImage, images });

  server.registerTool(
    'propose_changes',
    {
      description:
        'Sends a change to the user as a PROPOSAL for review: validates the batch like plan_changes, computes the changes (creations, field-by-field alterations, removals) and writes `proposals/<id>/proposal.json` (new images in `proposals/<id>/images/`). The `mapping.json` is NOT changed: the user reviews in the app, accepts or rejects at any level (proposal, container, item, change), leaves notes and applies what they accepted. ' +
        'Returns the reference `mapping://<project>/p/<code>`, a summary per level and the final references of the created items as `aliases` (the compact default; `detail: "full"` brings `created` and the notices as in plan_changes), with the new pending items (`issues`) and the count of new specialization notices (`notices.new`; a notice does not block the proposal). Then, tell the user and wait for the review to finish (get_proposal: nothing pending or accepted without being applied); read the result with get_proposal_review and, to correct it, use revise_proposal on the same proposal (while nothing has been applied) or, afterwards, send another proposal with `supersedes` containing only the corrections. The proposal carries the rectangles the layout gave (the size of a materialized marking is never the one asked in `rect`). A `create_tree` or `update_tree` operation travels whole: the proposal keeps the tree, the batch takes at most 1,000 nodes in all (plan_changes accepts 5,000; split the trees into several proposals above 1,000). Re-exports: use `source` on containers and markings and find_by_source to propose only what changed. ' +
        DESIGN_KEY_TEXT +
        ' A proposal with a `must` finding is written all the same: fix it, or say in the description why you kept it.',
      inputSchema: {
        project: projectArg,
        title: z
          .string()
          .describe("Title of the proposal (shown in the app's Proposals window)."),
        description: z
          .string()
          .optional()
          .describe('Description: what the proposal does and why.'),
        origin: z
          .string()
          .optional()
          .describe(
            'Where the data came from (free text, e.g. "Design file: Store v3 › Checkout").',
          ),
        author: z
          .string()
          .optional()
          .describe(
            'Who is sending (default: the name of the MCP client, e.g. the agent).',
          ),
        supersedes: z
          .string()
          .optional()
          .describe(
            'Proposal that this one replaces (reference `mapping://project/p/code`, `p/code` or id). The previous one becomes `superseded` (decisions and notes stay saved). If its review had not finished, the response carries a warning. A merge proposal (`merge` in get_proposal) cannot be superseded, whatever its status: the person reviews it (`merge-proposal`).',
          ),
        thread: z
          .string()
          .optional()
          .describe(
            'Conversation to link the proposal to (reference `mapping://project/c/code` from list_threads or open_thread). The tool checks the conversation BEFORE writing (nonexistent or resolved: it refuses and writes nothing) and, once the proposal is written, adds to the conversation a message of its own with the proposal, which the app shows as a card with the Review button. The proposal format does not change.',
          ),
        ...batchOperationsArgs,
        detail: detailArg,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    ({ operations: inline, operationsFile, detail, ...args }, extra) =>
      respond(async () =>
        batchAnswer(
          await proposals.propose(
            {
              ...args,
              operations: await resolveOperations(
                roots,
                { operations: inline, operationsFile },
                MAX_WRITE_OPERATIONS,
              ),
            },
            extra.signal,
          ),
          detail,
        ),
      ),
  );

  server.registerTool(
    'revise_proposal',
    {
      description:
        'Corrects an OPEN proposal in place (same reference), without the user losing what they have already decided. Use it when they rejected changes (and left notes) or when you want to add or remove changes and NOTHING in the proposal has been applied yet (`revisable: true` in get_proposal_review). If any change has already been applied, the proposal was superseded or withdrawn, or the batch carries a library package, use propose_changes with `supersedes`. A merge proposal (`merge` in get_proposal) is never revised: the person reviews it (`merge-proposal`). ' +
        '`drop`: change ids (`c3`, as get_proposal shows) to remove, along with what depends on them (removing the creation of an item removes its annotations and children). `operations` (inline, or `operationsFile`: the path of a `.json` file with the same array, in a root or a scratch folder): the propose_changes vocabulary, applied to the WHOLE PROPOSED STATE (the current project with all the proposal\'s changes, even the rejected ones, after the `drop`); an item the proposal creates is cited by its final reference and can be edited. Each change ends up: untouched (identical, with the decision and notes), replaced (same id, new value, goes back to undecided and gets the "Revised" mark), new (new id, undecided) or removed (it leaves; its note moves up to the proposal). ' +
        'FROZEN: a change the user accepted is neither replaced nor removed; if the batch would hit it, nothing is written (`change-frozen`). `dryRun: true` returns the result without writing. The mapping.json is never changed. Then tell the user and wait for the review to finish. ' +
        DESIGN_KEY_TEXT +
        ' Here it is next to `warnings`, against the project the revision starts from.',
      inputSchema: {
        ref: proposalRefArg,
        project: optionalProjectArg,
        drop: z
          .array(z.string())
          .optional()
          .describe('Ids of the changes to remove (`c3`), as get_proposal shows.'),
        operations: z
          .array(leanOperationSchema)
          .max(1000)
          .optional()
          .describe(
            'Batch applied to the whole proposed state, with propose_changes validation (`$name` aliases work). A new or replaced library package does not fit here. Use `operations` OR `operationsFile`, never both; neither is fine when `drop` is given.',
          ),
        operationsFile: batchOperationsArgs.operationsFile,
        dryRun: z
          .boolean()
          .optional()
          .describe('Only computes and returns the result, without writing.'),
        detail: detailArg,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    ({ ref, project, operations, operationsFile, detail, ...args }, extra) =>
      respond(async () =>
        batchAnswer(
          await proposals.revise(
            ref,
            project,
            {
              ...args,
              operations: await resolveOptionalOperations(
                roots,
                { operations, operationsFile },
                MAX_WRITE_OPERATIONS,
              ),
            },
            extra.signal,
          ),
          detail,
        ),
      ),
  );

  server.registerTool(
    'list_proposals',
    {
      description:
        "Lists the project's proposals (open and closed): reference, title, origin, author, date, status (`open`, `applied`, `superseded`, `withdrawn` or `rejected`), review progress (pending, accepted without being applied, rejected, applied), conflicts and the supersede relation.",
      inputSchema: {
        project: projectArg,
        status: z
          .enum(['open', 'applied', 'superseded', 'withdrawn', 'rejected'])
          .optional()
          .describe(
            'Only the proposals in this status. `rejected`: the user rejected every change and concluded the review (closed, nothing applied; to propose again, send a new proposal with `supersedes`).',
          ),
      },
      annotations: READ_ONLY,
    },
    ({ project, status }) => respond(() => proposals.list(project, status)),
  );

  server.registerTool(
    'get_proposal',
    {
      description:
        'A proposal: review progress (`progress.complete` = nothing pending or accepted without being applied), summary per level (Project and containers), the changes with the state of each one (pending, accepted, rejected, applied), conflicts (the project changed after the proposal), locked-item warning and the notes. Use it to know whether the review has finished. The status `rejected` means the user rejected every change and concluded the review: the proposal is closed and nothing of it was applied (revise_proposal and withdraw_proposal refuse it; send a new proposal with `supersedes`).',
      inputSchema: {
        ref: proposalRefArg,
        project: optionalProjectArg,
        state: z
          .enum(['pending', 'accepted', 'rejected', 'applied', 'conflict'])
          .optional()
          .describe(
            'Only the changes in this state (`conflict` = current value differs from the before).',
          ),
        limit: z
          .number()
          .int()
          .min(1)
          .max(1000)
          .optional()
          .describe('Changes per page (default 200).'),
        offset: z.number().int().min(0).optional().describe('How many changes to skip.'),
      },
      annotations: READ_ONLY,
    },
    ({ ref, project, ...options }) => respond(() => proposals.get(ref, project, options)),
  );

  server.registerTool(
    'get_proposal_review',
    {
      description:
        "The result of the review, only what matters for the next round: the rejected changes (with the target, before/after and the user's notes), the general notes (proposal, project, container, item), the conflicts and whether the review has finished (`ready`). Fix only that: with `revisable: true`, use revise_proposal on the same proposal; otherwise send propose_changes with `supersedes`. `awaitingUser` are the changes you replaced or added that are still waiting for the user (they are not rejected).",
      inputSchema: { ref: proposalRefArg, project: optionalProjectArg },
      annotations: READ_ONLY,
    },
    ({ ref, project }) => respond(() => proposals.review(ref, project)),
  );

  server.registerTool(
    'withdraw_proposal',
    {
      description:
        'Withdraws an open proposal (status `withdrawn`): nothing more from it will be applied; what has already been applied stays in the project. The files stay in proposals/ for history.',
      inputSchema: { ref: proposalRefArg, project: optionalProjectArg },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    ({ ref, project }) => respond(() => proposals.withdraw(ref, project)),
  );

  server.registerTool(
    'find_by_source',
    {
      description:
        'Finds the containers and markings whose origin (`source`) is `system` + `id` (exact comparison), so a re-export can match the elements that already exist instead of duplicating them. Without `project`, searches all projects in the roots. Also lists (`proposed`) the still-open proposals that create an element with that origin.',
      inputSchema: {
        project: projectArg
          .optional()
          .describe('Project to search in. Without it, searches all those in the roots.'),
        system: z.string().describe('Source system (e.g. "design-tool").'),
        id: z.string().describe('Id of the element in the source system.'),
      },
      annotations: READ_ONLY,
    },
    (args) => respond(() => findBySourceResult(roots, args)),
  );

  server.registerTool(
    'find_types_by_source',
    {
      description:
        'From the source element to the annotation type: the types of the specializations applied to the project whose `sources` declares the element (e.g. the design-tool component `DS/Button`), by `id` (stronger) and/or by `name`. Each type comes with the fields that have a source property of the system (and how the values translate), so you can fill in `values` without deducing from the name.',
      inputSchema: {
        project: projectArg,
        system: z.string().describe('Source system (e.g. "design-tool").'),
        id: z
          .string()
          .optional()
          .describe('Id of the element (or of the component) in the source.'),
        name: z
          .string()
          .optional()
          .describe('Name of the element in the source (e.g. "DS/Button").'),
      },
      annotations: READ_ONLY,
    },
    (args) => respond(() => findTypesBySourceResult(roots, args)),
  );

  server.registerTool(
    'validate_specialization',
    {
      description:
        "Validates a specialization file (`path`, inside the roots) or a JSON text (`text`), without applying it to any project (formatVersion 12 accepts the role steps `rename-role`, `remove-role` and `set-role` in `migrations`). Accepts any formatVersion from 1 to 44 (44 adds `icon` on a layer, the name of an icon of the specialization's own set, checked at `layers[i].icon` (before 44 the error `only allowed with formatVersion 44`); 40 adds `arrows` on a type that applies to arrows, with `start`, the markers `open-arrow`, `hollow-triangle`, `diamond` and `hollow-diamond`, `color` (`#RRGGBB` or a color token) and `variants` (an `enum` field of the type picks the look), each checked at its own path (before 40 the error `only allowed with formatVersion 40`), and `inlineFormats` at the root, the inline text formats (delimiters, entities and tags that map to a run style, an icon or literal text; before 40 the same error, at `inlineFormats`); 39 adds the `person` field type and `mentions: true` on a top-level `string` field (before 39 the error `only allowed with formatVersion 39`); 38 adds `notes` on a type, a package `.md` that is the free section of the Catalog's component page, the `notes` id for `catalogPage.sections` and `catalogPage.notesTitle`, each gated with `only allowed with formatVersion 38` at its own path; 37 adds `scope: \"marking\"` on a file format (`fileFormats[i].scope`, before 37 the error `only allowed with formatVersion 37`); 36 adds `arrows` on a type: the look of the arrows that touch its markings, `line` and `end`, checked with the path of each problem; 35 adds the `object` field type with inner `fields`, `visibleWhen` among siblings and required only while visible, under a 4-level cap shared with tables, a deeper one being `spec.nestingTooDeep`; 34 adds a nested `table` column (4 levels at most); 33 adds `catalogPage` at the root, which chooses the sections, their order and the header parts of the Catalog's component page, checked with the path of each problem; 30 adds `usage` on a type: `when`, `whenNot`, `aliases`, `emphasis` and `related`, checked with the path of each problem; its `spec` summary counts, in `usage`, the types with a `component` that declare it, and a type without `usage` is never an error or a warning; 32 adds `patterns` at the root, checked with the path of each problem, and the `spec` summary shows `patterns`, the number of screen patterns the library lists, and a library without patterns is never an error or a warning; 22 makes `sources` plain data and refuses `origins` and the `system` + `file` example with `only allowed up to formatVersion 21`; 21 adds `containerClasses` at the root, `classes` on a ready-made size of `containers`, `appliesIn` on a type and `accessibility.variants` (role and label per case of an enum field), validated with the path of each problem), but validates only the FILE (for the whole package use validate_library). Returns the SAME errors as the app's import, each with the exact path (e.g. `layers[0].annotationTypes[2].fields[1].sources[0].values.Primary: …`), and warnings that do not prevent the import (`unused-platform`: platform declared and not used; `type-without-code`: type without `code`; `path-without-repo`: `path` on a platform without `repo`; `legacy-format`: old `format`; `ignored-field`: field that left the format; `many-children-ids`: `allowedChildren` with many ids in text; `unused-group`: group that no type of the layer uses; `unused-doc-repo`: `docRepos` repository that no `doc` uses; `label-without-role`: `accessibility.label` on a type with no role or with `none`, or the `label` of a case of `accessibility.variants` whose role is absent or `none` (at `…variants.cases.<option>.label`), which has no effect; `design-unknown-rule`: `design.rules[].overrides` names a rule that the design guide does not have; `design-unknown-param`: `design.rules[].params` names a parameter that the rule does not have; in both the entry is ignored by the design guidance; `mentions-completion`: a `completion` rule of a `mentions` field whose `after` matches the `@` of a mention, so the people list is the only list and that rule is never offered). It is the generate, validate, fix cycle.",
      inputSchema: {
        path: z
          .string()
          .optional()
          .describe(
            'Specialization file (JSON), relative to a root or absolute inside them.',
          ),
        text: z.string().optional().describe('The JSON content of the specialization.'),
      },
      annotations: READ_ONLY,
    },
    (args) => respond(() => validateSpecialization(roots, args)),
  );

  server.registerTool(
    'validate_library',
    {
      description:
        'Validates the PACKAGE of a library (formatVersion 4 specialization with `components/`, `docs/`, `examples/` and `fonts/`) with the same three levels as the app and the skill: (1) each file (including the icon set pointed to by `icons`, formatVersion 15, the screen pattern files that `patterns` cites, formatVersion 32, checked node by node against the types, fields and slots of the library itself, and the PNG, JPEG or WebP images that the `image` nodes cite by package path: the file must exist, its content must match the extension, at most 1 MB and 2048 px each and 8 MB in all), (2) the coherence between them (component, slot, fields, examples, fonts, origins, literal icon name outside the set and, with `previous`, the version contract) and (3) the drawing proof (instantiates each component and runs the external-system examples through the declaration; warns about an `enum` field read by the `name` of an `icon` node with an option outside the icon set). `path` is the package folder or the specialization file inside it, inside the roots. Returns `valid`, `errors` and `warnings` (each with `file`, `path`, `message`, `severity`) and a `summary` of counts (`types`, `components`, `docs`, `examples`, `fonts`, `images`: the distinct cited package images) and a `spec` block with the counts of the specialization, among them `usage`, the number of types with a `component` that declare `usage` (formatVersion 30; a type without it is never an error or a warning) and `patterns`, the number of screen patterns the library lists (formatVersion 32; a library without patterns is never an error or a warning): an error prevents use, a warning allows it. At level 3 it also returns `design` (`{ types, findings }`), apart from `errors` and `warnings`: each type with a component drawn alone on the surface of the library, in each drawing mode it declares, in its `preview` values, each named example and each option of its code `variants` field, one finding per cause with `type`, `cases` (`preview`, `example:<name>`, `variant:<option>`), `modes`, `check`, `rule`, `severity`, `measured`, `expected` and `hint`; it never changes `valid` and is absent below level 3 and while the library has errors. Read-only: it applies nothing to any project (to apply or update, use apply_specialization/update_specialization in propose_changes; beforehand, plan_library_update shows the impact). The document of a type in an external repository (`doc` object) is outside the package: with `docClones` (`{ repository: folder inside the roots }`) each document is checked in the clone and a missing one is a WARNING; without the clone of a repository, one warning per repository counts the unchecked documents. A `doc` whose `repo` is not in `docRepos` is a level 1 error. It is the generate, validate, fix cycle.',
      inputSchema: {
        path: z
          .string()
          .describe(
            'Package folder or specialization file inside it, relative to a root or absolute inside them.',
          ),
        previous: z
          .string()
          .optional()
          .describe(
            'File of the previous version of the specialization (enables the version contract: a break without `migrations` is an error, including a removed or renamed role without `rename-role`/`remove-role` and an owner that gains roles without `set-role`).',
          ),
        level: z
          .union([z.literal(1), z.literal(2), z.literal(3)])
          .optional()
          .describe('Up to which level to validate (default 3, the drawing proof).'),
        docClones: z
          .record(z.string(), z.string())
          .optional()
          .describe(
            'Clones of the document repositories (`docRepos` of the specialization): `{ "<repository id>": "<folder inside the roots>" }`. With the clone, each external document (`doc` object) is checked: one that is not there is a WARNING ("document not found in <repo>"). Without the clone of a repository, one warning per repository counts the unchecked documents.',
          ),
      },
      annotations: READ_ONLY,
    },
    (args, extra) =>
      respond(() =>
        validateLibraryTool(roots, args, specSummary, pluginIssues, extra.signal),
      ),
  );

  server.registerTool(
    'import_icons',
    {
      description:
        'Imports SVG files into the ICONS FILE of a library package (the `icons` file the specialization cites, `format: "mapping-icons"`): each file becomes an icon (path data kept as written; `rect`, `circle`, `ellipse`, `line`, `polyline` and `polygon` become path data; `fill-rule="evenodd"` becomes `fillRule`; colors per `colors`). `path` is the package folder or the specialization file inside it; `svg` is one `.svg` file or a folder (only its `.svg` files, not recursive, up to 500, in name order), inside the roots or a scratch folder (`--scratch`, read-only: a relative path is tried in the roots first and then in the scratch folders, an absolute one must be inside one of them; the server never writes there, and `path`, the package, stays inside the roots); any other extension is refused before it is read. The name comes from the file name (lowercase, other characters become `-`); `name` sets it for a single file. `colors`: `auto` (default: with ONE color in the file, every path with it follows the color of the `icon` node; with two or more, each path keeps its literal color) or `keep` (literal colors stay; `currentColor` still follows the node). `mirror: true` marks the imported icons to flip in `rtl`. A name that already exists is skipped (`skipped`, reason `icon-exists`) unless `replace: true`, which replaces it in place. A file with a conversion problem goes into `errors` (file and message) and does not stop the others; unsupported SVG (transform, a gradient on a stroke, a gradient the format cannot say (href, spreadMethod other than pad, a focal point, an elliptical radial one, gradientUnits other than userSpaceOnUse or objectBoundingBox, a path with no width or height under an objectBoundingBox gradient), masks, filters, use, text, image, opacity below 1, dash arrays, a viewBox origin other than 0 0, units other than px) is named, never dropped silently. The one exception you can ask for is `ignoreFilters: true`: every `filter` (the attribute, the `style` property and the `<filter>` elements, an inner shadow written as a `filter`) is dropped and the drawing imports without it, with one entry per distinct element and `filter` value in `warnings` (the shadow itself is NOT converted; masks and the rest stay errors). A `fill="url(#id)"` that points at a linear or radial gradient in `userSpaceOnUse` or `objectBoundingBox` (the default when `gradientUnits` is absent, measured on the exact box of each path; with `gradientTransform`) becomes the gradient `fill` of the icon: `from`/`to` for a linear one, `center`/`radius` for a circle. A `clip-path="url(#id)"` on a `g` or a shape whose `clipPath` holds ONE shape (path, rect, circle, ellipse, polygon or polyline) becomes the `clip` of the icon (`clip-rule="evenodd"` becomes `fillRule`; the full-viewBox clip wrapper that design tools export is dropped); several shapes in one clipPath, a line, objectBoundingBox clip units, a transform on a clipPath or its shape, a clip inside another clip, and a clip over only part of the icon are named in `errors`. The merged file is validated before writing; the tool never writes an invalid file, and writes atomically with 2-space indentation and a final newline. The file goes up to `formatVersion` 4 when an imported icon has a gradient `fill` or a `clip`, to 3 when an imported path has `evenodd`, and to 2 when `mirror` meets a version 1 file; a declared file that does not exist is created (version 1, with the `viewBox` of the first imported icon). `dryRun: true` computes and returns everything and writes nothing. Returns `file` (relative to the package), `formatVersion`, `added`, `replaced`, `skipped`, `errors`, `warnings` (`{ file, message }` per `filter` that `ignoreFilters` dropped, `[]` when none; a file with a warning and no error is imported, or skipped by `icon-exists`, with its warning kept), `written` (false in `dryRun` or with nothing to change) and a `hint`. Errors: `icons-not-declared` (the specialization has no `icons`: declare it, formatVersion 15; the tool never edits the specialization), `library-in-project` (the package is inside a project: only the app writes `specs/`), `outside-roots`, `invalid-library` (the existing icons file is invalid) and `invalid-arguments`. It writes ONLY the icons file: never the specialization, a project, `specs/` or code. Afterwards run validate_library.',
      inputSchema: {
        path: z
          .string()
          .describe(
            'Package folder or specialization file inside it, relative to a root or absolute inside them.',
          ),
        svg: z
          .string()
          .describe(
            'A `.svg` file or a folder of `.svg` files, inside the roots or a scratch folder.',
          ),
        name: z
          .string()
          .optional()
          .describe(
            'The icon name, for a single `.svg` file (default: from the file name).',
          ),
        replace: z
          .boolean()
          .optional()
          .describe(
            'Replace, in place, an icon that already has the name (default: skip it).',
          ),
        colors: z
          .enum(['auto', 'keep'])
          .optional()
          .describe(
            '`auto` (default): one color follows the `icon` node. `keep`: literal colors stay.',
          ),
        mirror: z
          .boolean()
          .optional()
          .describe('Mark the imported icons to flip horizontally in `rtl`.'),
        ignoreFilters: z
          .boolean()
          .optional()
          .describe(
            'Drop every `filter` of the SVG and import the drawing, with a `warnings` entry per dropped `filter` (default: a `filter` is an error of that file).',
          ),
        dryRun: z
          .boolean()
          .optional()
          .describe('Compute and return everything without writing.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    (args) => respond(() => importIcons(roots, args)),
  );

  server.registerTool(
    'plan_library_update',
    {
      description:
        'Preview, WITHOUT writing anything, of bringing a library to a project: returns what `apply_specialization` or `update_specialization` would do. `path` is the folder of the new package (or the specialization file inside it; it also accepts a v1 to v3 file), inside the roots, or `builtin` is the id of a library built into the server (today `notas`; exactly one of the two, otherwise `invalid-arguments` with `detail.builtin` listing the ids): the response then carries `builtin` in place of `path`, and `update_specialization` takes `builtin` too. `project` is the project. Returns `specId`, `from` (applied version, `null` if not applied) and `to`, `decision` (`apply`: not applied yet; `update`: version greater than the applied one; `not-newer`), `validation` (`valid`, `errors`, `warnings`: the same levels as validate_library, with the applied copy as `previous`) and, in `update`: `additive` (only adds, with no break and no `freedLayers`: applies directly; false when some layer becomes free), `refused` (a break without migration that no executed step covers: `update_specialization` would fail with `spec-missing-migrations`) with `missingMigrations`, `skippedVersions` (`[{ from, to }]`: the versions with no `migrations` entry that the route skips, checked against the applied copy; `[]` without a gap), `changes` (the differences between the versions), `steps` (each step of `migrations`, including the role steps `rename-role`, `remove-role` and `set-role`, with the counts of what it does in this project (`unlinked` counts the links undone by `remove-role` with `unlink`) and its losses), `losses` (values the migration erases or overwrites, cleared roles (`cleared-role`) and undone links (`unlinked`), each with the annotation, the marking and, for the role ones, the `role`), `pending` (new pending items the migration leaves), `brokenRefs`, `addedLayers`, `freedLayers` and a `hint` for the next step. Large lists come cut at 100, with the total in `…Total`. Run it before proposing `update_specialization`; if there are losses, confirm with the person.',
      inputSchema: {
        project: projectArg,
        path: z
          .string()
          .optional()
          .describe(
            'Folder of the new package or specialization file inside it, relative to a root or absolute inside them. Exactly one of `path` and `builtin`.',
          ),
        builtin: z
          .string()
          .optional()
          .describe(
            'Id of a library built into the server (today `notes`; `notas`, its former id, is accepted): previews the update to its built-in version. Exactly one of `path` and `builtin`.',
          ),
      },
      annotations: READ_ONLY,
    },
    (args, extra) => respond(() => planLibraryUpdate(roots, args, extra.signal)),
  );

  server.registerTool(
    'plan_signature_import',
    {
      description:
        "Preview, WITHOUT writing anything, of importing the signature of a component (the `mapping-signature` sheet, format in mapping-docs://SIGNATURE-FORMAT.md) as fields of a library type: returns the new fields (`fields`, as ready JSON), the links (`links`: each parameter linked to the field that cites it in `params`, to the one with the same name or to a new field), the platform's `code` (or the system's `sources`), the notices the import writes (`notices`, all with the sheet's `ref` and the `message` starting with the platform), the `unmapped` (the sheet's parameters with no field), `changes` (what came in, left, changed and the probable rename, relative to the sheet saved in the package), `suggestedMigrations` (remove-field, rename-field: only if the person asks, the import never writes `migrations`), `versionBump` (the contract changed: raise the `version`) and `spec`, the whole specialization already imported, ready to write. `path` is the package folder (or the specialization file inside it), inside the roots; `type` is the type id; `platform` (code target: the id declared in `platforms`) or `system` (design target, such as design-tool); `variant` is the value of the `variants` field when the sheet is that of a case. The sheet comes inline in `signature` or in a `.json` inside the roots in `signatureFile` (another extension is refused without being read: the server never reads code; extract the sheet with `mapping-signature.mjs` or write it by hand with `source.extractor: \"agent\"`). Errors: `signature-invalid` (with the path of the problem in the sheet), `type-not-found`, `platform-not-declared`, `signature-mismatch` (the sheet's symbol, file or system differ from the code or the source) and `variant-not-found`. The sheet saved in the package (the code's `signature`) is the previous one of the sync. Afterwards: write the `spec` and the sheet to the package and run validate_library.",
      inputSchema: {
        path: z
          .string()
          .describe(
            'Folder of the library package or specialization file inside it, relative to a root or absolute inside them.',
          ),
        type: z.string().describe('Id of the annotation type that receives the fields.'),
        platform: z
          .string()
          .optional()
          .describe(
            'Code target: the id of the platform (`platforms`). Use this OR `system`.',
          ),
        system: z
          .string()
          .optional()
          .describe(
            "Design target: the system (e.g. design-tool), in the type's `sources`. Use this OR `platform`.",
          ),
        variant: z
          .string()
          .optional()
          .describe(
            "Value of the code's `variants` field when the sheet is that of the case (only with `platform`).",
          ),
        signature: z
          .record(z.string(), z.unknown())
          .optional()
          .describe(
            'The `mapping-signature` sheet, inline. Use this OR `signatureFile`.',
          ),
        signatureFile: z
          .string()
          .optional()
          .describe(
            'The sheet in a `.json` file inside the roots (another extension is refused).',
          ),
      },
      annotations: READ_ONLY,
    },
    (args) => respond(() => planSignatureImportTool(roots, args)),
  );

  server.registerTool(
    'plan_tokens_import',
    {
      description:
        'Preview, WITHOUT writing anything, of importing DTCG (Design Tokens Community Group) documents as the `tokens` of a library: returns `tokens` (the whole merged `tokens` object: the imported tokens added, one with a name the library already has replaced, the others kept), `spec` (the whole specialization with it, only `tokens` changed and every other key as written, ready to write), `report` and `problems` (always empty when the call succeeds: a token the library\'s own check refuses is dropped and reported). The report says `converted` (how many), `renamed` (each `{ path, name }` whose name differs from the token\'s key), `dropped` (each `{ path, reason }` left out: a list of shadows, `inset`, `duration`, `cubicBezier`, `strokeStyle`, `border`, `transition`, `gradient`, an unknown `$type`, a color space with no hex, an alias to a dropped token, a token the check refused), `replaced`, `kept`, `overridden` (a later document or an axis document that won), `ignored` (`$extensions`, `$deprecated` and group descriptions, counted), `axes` (`added` and `rewritten`) and `notes` (a `rem` multiplied by 16). It reads DTCG 2025.10 and the draft forms still common in exports: `color` (the `srgb` object, its `hex` or a draft string), `dimension` (`px`; `rem` x 16), `number`, `fontWeight`, `fontFamily`, `typography` (a composite `font`), a single `shadow`, both alias forms (`{a.b}` and `{ "$ref": "#/a/b" }`), `$root`, `$extends` and an inherited `$type`. `path` is the package folder (or the specialization file inside it), inside the roots, of a specialization of `formatVersion` 23 or more (a lower one is `invalid-spec`; raise it, nothing else changes). `documents` are 1 to 20 items `{ file?, content?, axis?, entry? }`: exactly one of `file` (a `.json` inside the roots; another extension is refused without being read) and `content` (the DTCG object inline, for what another MCP returned); the documents with no `axis` are the base, and the ones with the same `axis` are its entries (`axis` and `entry` go together): a token whose values differ across the entries becomes a `$axis` value, one whose entries agree a plain value, and a token missing from an entry takes the base value. `names`: `"leaf"` (the default: the token\'s own key, and the joined path for a key that repeats) or `"path"` (always the joined path); a name is normalized to the format\'s pattern and the token\'s `$group` is its parent group\'s path. Errors: `dtcg-invalid` (a document that is not a DTCG object, a `file` that is not `.json` or not JSON, or a token with no `$value`; with the `path` of the first problem and the `document`), `invalid-arguments` (no document, more than 20, `file` and `content` together, `axis` without `entry`, an existing axis with other entries, the same `axis` and `entry` twice), `invalid-spec` and the usual reading errors. Afterwards: write the `spec` to the package\'s specialization file and run validate_library.',
      inputSchema: {
        path: z
          .string()
          .describe(
            'Folder of the library package or specialization file inside it, relative to a root or absolute inside them.',
          ),
        documents: z
          .array(
            z.object({
              file: z
                .string()
                .optional()
                .describe('A DTCG `.json` file inside the roots. Use this OR `content`.'),
              content: z
                .record(z.string(), z.unknown())
                .optional()
                .describe('The DTCG document, inline. Use this OR `file`.'),
              axis: z
                .string()
                .optional()
                .describe(
                  'The axis this document is an entry of (e.g. `theme`). With `entry`; without both, the document is the base.',
                ),
              entry: z
                .string()
                .optional()
                .describe(
                  'The entry of the axis this document is (e.g. `dark`). With `axis`.',
                ),
            }),
          )
          .min(1)
          .max(20)
          .describe('The DTCG documents: 1 to 20.'),
        names: z
          .enum(['leaf', 'path'])
          .optional()
          .describe(
            'How a token is named: `leaf` (its own key; the joined path when the key repeats; the default) or `path` (always the joined path).',
          ),
      },
      annotations: READ_ONLY,
    },
    (args) => respond(() => planTokensImportTool(roots, args)),
  );

  const packageArgs = {
    project: z
      .string()
      .optional()
      .describe(
        'Project with the library applied (reads the copy in `specs/<folder>/`); use with `specId`.',
      ),
    specId: z
      .string()
      .optional()
      .describe('Id of the specialization applied to the project (see get_project).'),
    path: z
      .string()
      .optional()
      .describe(
        'Alternative to project + specId: the package folder or the specialization file inside it.',
      ),
    reference: z
      .string()
      .optional()
      .describe(
        'Alternative to project + specId and to path: the id of a reference library embedded in the server (see list_reference_libraries), e.g. `material3-compose`.',
      ),
  };

  server.registerTool(
    'list_reference_libraries',
    {
      description:
        "The reference libraries embedded in the server, to read as examples when you write a specialization (no project, no install, no repository needed): `notes`, `kotlin` and `material3-compose` (`kind` `official`) and the example libraries (`kind` `example`, one feature each; `sdui` is a single-file specialization). Per library: `id`, `kind`, `name`, `version`, `formatVersion`, `description`, `shows` (what it demonstrates), `installable` (only `kotlin` and `material3-compose` can be installed in a workspace by `setup.sh --libraries`), `fileCount` and `bytes`. With `id`, that library with its `files` (`path`, `bytes`, `binary`). Read a file with get_reference_file. They are examples to copy the style from; versions are the release's. Read-only.",
      inputSchema: {
        id: z
          .string()
          .optional()
          .describe(
            'Id of a reference library (e.g. `material3-compose`): answers with its files. Omit it to list them all.',
          ),
      },
      annotations: READ_ONLY,
    },
    (args) => respond(async () => listReferenceLibraries(args)),
  );

  server.registerTool(
    'get_reference_file',
    {
      description:
        'The raw text of a file of a reference library (see list_reference_libraries), in pages of lines: `offset` (line index, default 0) and `limit` (default 400, at most 2000). Answers `id`, `version`, `path`, `bytes`, `totalLines`, `offset`, `lines` (in this page), `text` and `nextOffset` (`null` on the last page; an `offset` past the end gives an empty `text`): the pages put back together are the file, byte for byte. A binary file (a font or an image) is not served: it answers `binary: true`, `mediaType`, `bytes` and `text: null`. A `path` with `..`, a leading `/`, `\\` or NUL is `invalid-arguments`; one that is not in the library is `not-found`. Read-only.',
      inputSchema: {
        id: z
          .string()
          .min(1)
          .describe('Id of the reference library, see list_reference_libraries.'),
        path: z
          .string()
          .min(1)
          .describe(
            'Path of the file inside the library, with `/` (e.g. `material3-compose.spec.json` or `docs/button.md`).',
          ),
        offset: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe('Index of the first line to return (default 0).'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_PAGE_LINES)
          .optional()
          .describe(
            `Lines per page (default ${DEFAULT_PAGE_LINES}, at most ${MAX_PAGE_LINES}).`,
          ),
      },
      annotations: READ_ONLY,
    },
    (args) => respond(async () => getReferenceFile(args)),
  );

  server.registerTool(
    'list_components',
    {
      description:
        'The components of a library (formatVersion 4): per annotation type with a component, `type`, `name`, `layer`, `size` and `minSize` (px), whether it has a document (`hasDoc`) and how many examples. With `fields: true` each component also carries its `fields` (key, label, type, required, `options` or `optionSet` + `optionCount`, default) and its `slots` (`accepts`, `max`), and the long shared option lists come once at the top in `optionSets` (key `<type>.<field>`): the field sheet of the whole library in one call, to write a tree without a `get_component` per type. Provide `project` + `specId` (the applied copy), the package `path` or a `reference` (a reference library, see list_reference_libraries); exactly one. Read-only.',
      inputSchema: {
        ...packageArgs,
        fields: z
          .boolean()
          .optional()
          .describe(
            'true: each component also carries its `fields` and `slots`, with `optionSets` once at the top (the field sheet of the library). Default false.',
          ),
      },
      annotations: READ_ONLY,
    },
    (args) => respond(() => listComponents(roots, args)),
  );

  server.registerTool(
    'get_component',
    {
      description:
        "What to know about a library type to build screens with it: the markdown document (`doc`), the fields (key, label, type, required, options, default, description), the named examples (`values`, or `system` + `file`), `sources`, `usage` (formatVersion 30: when to use the type, when not, its other names, its emphasis and the types it is confused with, as written; the key is absent when the type does not declare it), `notesPath` and `notes` (formatVersion 38: the package path and the text of the type's free section, `notes` is `null` with the file missing or over 1 MiB (`notesTooLarge: true`) and then the `hint` says so; both keys are absent when the type declares no `notes`), `slots`, `accessibility`, `size` and `minSize`. The response is compact by default: it leaves out the component JSON (`component`), the `code` view (the instantiation code per platform: `symbol` and `definition`, with the `url` and `ref` of the specialization's `repo` and, with `project`, the `localFile` from the local clone) and the JSON of the external examples (the `json` of an example with `system` + `file`, when small), and `omitted` lists each part left out with the `bytes` it would add (a part the type does not have is not listed). Ask for them with `include`, an array of `component`, `code` and `examples`: read `component` for the layout detail the fields and `size` do not give (`gap`, `padding`, the sizes of the parts), `code` to write the instantiation, `examples` to copy an external example. A long `enum` option list that two or more fields (or `table` columns) share, 20 options or more, comes once in `optionSets` (key: the first field that has it, a column as `<table>.<column>`), and each field that uses it carries `optionSet` (that key) and `optionCount` in place of `options`. `type` is the id (or the name) of the type. A type without a component or document: response with `hasComponent: false` and `hint`. Provide `project` + `specId`, the package `path` or a `reference` (exactly one; a reference has no project, so no `localFile`). A document in an external repository (`doc` object, formatVersion 11): with `project`, the server reads the `.md` from the repository clone (the project's `docRepos[<id>].localPath`, see set_doc_repo), inside the client's working directory, and returns the text in `doc`; without a clone, without the file or outside the working directory, `doc` is `null` and `docExternal` carries `{ repo, path, url, localFile, exists }` (the `url` comes from the repository's `urlTemplate`, or is `null`) plus a `hint`. Read-only.",
      inputSchema: {
        ...packageArgs,
        type: z
          .string()
          .describe('Id of the annotation type (or the name), see list_components.'),
        doc: z
          .boolean()
          .optional()
          .describe(
            'false: leave the markdown document (`doc`) out; `omitted` lists it with its bytes. Use it when you already read the document. Default true.',
          ),
        include: z
          .array(z.enum(['component', 'code', 'examples']))
          .refine((parts) => new Set(parts).size === parts.length, {
            message: 'each part at most once',
          })
          .optional()
          .describe(
            'The parts the compact default leaves out: `component` (the component JSON), `code` (the instantiation code per platform) and `examples` (the JSON of the external examples). Each at most once; absent or empty, none of them (see `omitted` in the response).',
          ),
        select: selectArg,
      },
      annotations: READ_ONLY,
    },
    (args) => respond(() => getComponent(roots, args)),
  );

  server.registerTool(
    'read_doc',
    {
      description:
        "Reads the documentation the server serves (the `mapping-docs://` resources) by section, instead of the whole resource. With only `doc` (a file name such as `AGENT-GUIDE.md`, or its resource name) it answers the index: every `##` and `###` heading with its `slug`, `title`, `level` and `bytes`. With `section` (a slug or a title from the index) it answers that heading with its subsections as `text`. A section above 60,000 bytes answers `tooLarge: true`, its own text in `intro`, the index of its `subsections` and a `hint`: call again with one of their slugs; when the section's own text is above 60,000 bytes too, `parts` says how many pieces it has and `part` (1 to `parts`) reads one. An unknown document or section is `not-found` with the known ones. Read-only.",
      inputSchema: {
        doc: z
          .string()
          .describe(
            'The document: its file name (`MODEL.md`, `AGENT-GUIDE.md`) or resource name.',
          ),
        section: z
          .string()
          .optional()
          .describe(
            'The slug or the title of a heading from the index. Without it, the index.',
          ),
        part: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe(
            'With a `tooLarge` section whose answer says `parts`: the piece to read, 1 to `parts`.',
          ),
      },
      annotations: READ_ONLY,
    },
    (args) => respond(async () => readDoc(DOC_RESOURCES, args) as Json),
  );

  server.registerTool(
    'get_library_document',
    {
      description:
        "A general document of a library (formatVersion 21: `documents` at the root of the specialization, listed by get_specialization with `id`, `name` and `doc`): conventions, glossary, rules that belong to no single type. Read it before mapping with the library or extending it. `document` is the id. Returns `{ spec, id, name, doc, path }`: a package `.md` comes from the package (`path` is its path); a document in an external repository (`{ repo, path }`) is read, with `project`, from the repository clone (the project's `docRepos[<id>].localPath`, see set_doc_repo) inside the client's working directory, and then `repo`, `url` (from the `urlTemplate`, or `null`), `localFile` and `exists` come too. Without a clone, without the file or outside the working directory `doc` is `null` and the `hint` says what to do; a file above 1 MB is not read (`tooLarge: true`). An unknown id fails with `not-found` and the ids in `details.available`. Provide `project` + `specId` (the applied copy), the package `path` or a `reference` (exactly one). Read-only.",
      inputSchema: {
        ...packageArgs,
        document: z
          .string()
          .describe('Id of the document, as get_specialization lists it in `documents`.'),
      },
      annotations: READ_ONLY,
    },
    (args) => respond(() => getLibraryDocument(roots, args)),
  );

  server.registerTool(
    'export_tokens',
    {
      description:
        'The library\'s `tokens` as DTCG (Design Tokens Community Group) documents, the way back of plan_tokens_import, for a design tool or any system that reads the standard. Returns `files` (each `{ name, axis?, entry?, document }`: with `axis`, one per entry of that axis named `<specId>.<entry>.tokens.json`; without it, one named `<specId>.tokens.json` at the selection) and `report` (`{ exported, resolved, leftOut, notes }`, each item `{ name, reason }`). It writes nothing: save each `document` as JSON yourself. A color is a `color` with the 2025.10 object (`colorSpace` `srgb`, `components`, `alpha` when not 1, `hex`; `rgb()`, `hsl()` and `transparent` converted; `none` is `transparent`, reported), a number is a `number` (never a `dimension`: the library keeps no unit), any other text is a `fontFamily` (a list for a stack), the five `font` fields are a `typography` (`fontSize` and `letterSpacing` in px; a `lineHeight` above 3 is px in this format, so it is divided by the size and reported) and the five `shadow` fields a `shadow`; any other composite becomes a group with one token per field (reported). A token with `$group` goes in the group of that name, keyed by its whole name (so plan_tokens_import of the files gives the same names); `$description` is kept and `$notices` are left out (`leftOut`). A whole-token alias is `{group.name}`; an alias with `alpha` or `over`, an alias to a field of a composite, an alias to a built-in (`font-sans`, `font-mono`) the library does not redefine and an alias to a number inside a composite are written as the value (`resolved`). With `axis`, each file takes that entry\'s branch of every per-axis value; any other axis a token varies on is resolved at `selection` (an axis left out uses its first entry) and reported once (`axis:<name>`). A library with no tokens gives one empty document and says so in `notes`. Errors: `invalid-arguments` (an axis or entry the library does not declare, with the declared ones; `selection` naming the exported `axis`; or `project` + `specId` and `path` together or neither) and the usual reading errors. Round trip: export with the axis, then plan_tokens_import of the files (same axis, `names: "leaf"`) into a library with no `tokens` gives the same `values` and `axes` for literals, whole-token aliases, per-axis values on one axis, `$description` and `$group`; a color comes back as lower-case hex. Provide `project` + `specId` (the applied copy) or the package `path`. Read-only.',
      inputSchema: {
        ...packageArgs,
        axis: z
          .string()
          .optional()
          .describe(
            'The axis to export (e.g. `theme`): one file per entry. Without it, one file at `selection`.',
          ),
        selection: z
          .record(z.string(), z.string())
          .optional()
          .describe(
            'The entry of each other axis, `{ "<axis>": "<entry>" }`; an axis left out uses its first entry.',
          ),
      },
      annotations: READ_ONLY,
    },
    (args) => respond(() => exportTokensTool(roots, args)),
  );

  server.registerTool(
    'measure_component',
    {
      description:
        "The size a component has for given field values, in component units (`units`) and in image pixels (`pixels`, `units` × the container's `density`, rounded up), to know the size a marking will have (the layout gives it; `rect` in `create_marking` is only the position) with no dry-run batch. It creates no marking and plans nothing: it is read-only. The values are the type's defaults plus `values` (the form of `create_marking`'s `annotation.values`), with no `preview`; an unknown field fails with `unknown-field` and a refused value with `invalid-value`. `container` (a reference or an id) gives the density and the drawing mode and direction of a marking in it; without it, density 1 and the canvas's. `size` (`width`/`height`, in units) is the base of the axes that do not follow the content (default: the component's `size`). `follows` says which axes follow the content; with none, `units` is the base and `hint` says so. `pixels` is the size the layout gives with room (no image-edge limit). `approximate` is true when some text it measured fell to the built-in font in place of its family (the family is neither a library font of the project nor the default Mapping Sans or Mapping Mono, which the app draws with the same files, so a text in the default font gives false; a component with no text gives false). A component with a slot and an axis that follows the content also gets a `hint`: `units` and `pixels` are the size with the slots empty, and a new instance is born at the component's `size`, then the layout follows the children. Provide `project` + `specId` (the applied copy); `type` is the id (or the name). To measure a working copy before `update_specialization`, pass `path` (the package folder or its specialization file) + `project` instead of `specId`: it measures with the folder's own components and fonts (the font files it carries, so `approximate` is false when it carries the font its text uses) in place of the project's copy of that library, over the project's containers and other libraries; nothing is applied or written. Read-only.",
      inputSchema: {
        project: z.string().optional().describe('Project (name or folder). Required.'),
        specId: z
          .string()
          .optional()
          .describe(
            'Id of an applied specialization, see get_project. Required without `path`.',
          ),
        path: z
          .string()
          .optional()
          .describe(
            'A package folder (or its specialization file) to measure instead of the applied copy, with `project` and no `specId`.',
          ),
        type: z
          .string()
          .describe('Id of the annotation type (or the name), see list_components.'),
        values: z
          .record(z.string(), z.unknown())
          .optional()
          .describe(
            "Field values over the type's defaults, as in `create_marking`'s `annotation.values`.",
          ),
        container: z
          .string()
          .optional()
          .describe(
            'Container (reference or id) whose density and drawing options apply. Absent: density 1 and the canvas.',
          ),
        size: z
          .object({
            width: z.number().positive().optional(),
            height: z.number().positive().optional(),
          })
          .optional()
          .describe(
            "The base, in units, for the axes that do not follow the content (default: the component's `size`).",
          ),
      },
      annotations: READ_ONLY,
    },
    (args, extra) => respond(() => measureComponent(roots, args, extra.signal)),
  );
}
