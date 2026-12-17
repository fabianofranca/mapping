import { checkpoint } from './cancel';
import { missingGlyphText } from './image/textMeasurer';
import { createHash } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import { basename, isAbsolute, join } from 'node:path';
import {
  IMAGES_DIR,
  MAPPING_FILE,
  computeChanges,
  imageCanvasRect,
  projectIndex,
  type Change,
  type ComponentCatalog,
  type PeopleLookup,
  type Project,
  type ProjectContainer,
  firstPageId,
} from '../src/model';
import {
  changeCounts,
  issueChanges,
  noticeChanges,
  runBatch,
  type BatchIo,
  type BatchResult,
  type OperationError,
} from './batch';
import { aliasesOf } from './batchAnswer';
import { batchDesign } from './designAudit';
import type { MarkingOrigins } from './designAuditViews';
import { batchAudits, touchWarnings, withDrawingIssues } from './drawingProof';
import { ToolError } from './errors';
import { Refs } from './items';
import { membershipView, placeView } from './membership';
import type { Operation } from './operations';
import { Roots, resolveProjectFile } from './paths';
import { buildPreviewFonts, readProjectBytes, type FontReader } from './previewFonts';
import {
  newProposalReserveAt,
  placeHolder,
  standInOwner,
  type DeletedSpace,
  type ReservedCreation,
} from './proposalStore';
import { MAX_WRITE_TREE_NODES, treeHint } from './treeOps';
import { convertSvgInput } from './iconImport';
import { readSpecInput } from './library';
import {
  loadProject,
  readText,
  type LoadedProject,
  type ProjectLocation,
} from './projects';

// Batch operations on a copy of the project (stage 3a.5), now read-only: `plan_changes`
// validates and summarizes without writing anything, and `propose_changes` (proposals.ts)
// computes the proposal's changes. No server path writes `mapping.json`.

/** An image or specialization read by the batch that is larger than this is refused. */
const MAX_SOURCE_BYTES = 64 * 1024 * 1024;

export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

/** Reads `mapping.json` as it is on disk (for the check before writing the proposal). */
export async function readMapping(roots: Roots, dir: string): Promise<string | null> {
  // With the size limit of the project's other reads (`loadProject`).
  return readText(roots, dir, MAPPING_FILE);
}

/**
 * Reads an image cited in an operation: relative to the project folder, to a root or to a scratch
 * folder (roots first), or absolute inside a root or a scratch folder.
 */
export async function readSource(
  roots: Roots,
  projectDir: string | undefined,
  path: string,
): Promise<{ bytes: Uint8Array; name: string }> {
  let real: string | null = null;
  if (projectDir !== undefined && !isAbsolute(path))
    real = await resolveProjectFile(roots, projectDir, path);
  if (real === null) real = (await roots.resolveInputFile(path)).real;
  const info = await stat(real);
  if (!info.isFile()) {
    throw new ToolError('not-a-file', `not a file: ${path}`, { path });
  }
  if (info.size > MAX_SOURCE_BYTES) {
    throw new ToolError('file-too-large', `file too large: ${path}`, { path });
  }
  return { bytes: new Uint8Array(await readFile(real)), name: basename(real) };
}

/**
 * What a specialization operation points to (file or package folder): relative to the project
 * folder, to a root, or absolute, like the batch's other sources.
 */
async function readSpec(roots: Roots, projectDir: string, path: string) {
  let real: string | null = null;
  if (!isAbsolute(path)) real = await resolveProjectFile(roots, projectDir, path);
  if (real === null) real = (await roots.resolveExisting(path)).real;
  return readSpecInput(roots, path, real);
}

async function takenImageFiles(dir: string): Promise<Set<string>> {
  try {
    const names = await readdir(join(dir, IMAGES_DIR));
    return new Set(names.map((name) => `${IMAGES_DIR}/${name}`));
  } catch {
    return new Set();
  }
}

/** The final place of a created marking (`parent`, `container`) or container (`parent`); nothing for an annotation. */
function createdPlace(
  refs: Refs,
  index: ReturnType<typeof projectIndex>,
  kind: 'm' | 'i' | 'a',
  id: string,
): object {
  if (kind === 'm') {
    const marking = index.markings.get(id);
    if (!marking) return {};
    return placeView(refs, {
      parentId: marking.parentId,
      containerId: marking.containerId,
    });
  }
  if (kind === 'i') {
    const container = index.containers.get(id);
    return container ? placeView(refs, { parentId: container.parentId }) : {};
  }
  return {};
}

const NAMED_KINDS = ['layer', 'page', 'perspective', 'style', 'iconPack', 'tag'] as const;

/** A created kind that has no reference: it is known by its id and name. */
const isNamedKind = (kind: string): kind is (typeof NAMED_KINDS)[number] =>
  (NAMED_KINDS as readonly string[]).includes(kind);

/** References of the created items, with the alias of each one and the place of markings and containers. */
export function createdRefs(refs: Refs, result: BatchResult): Record<string, unknown>[] {
  const index = projectIndex(refs.project);
  const byKind = {
    layer: index.layers,
    i: index.containers,
    m: index.markings,
    a: index.annotations,
    page: new Map(refs.project.pages.map((g) => [g.id, g])),
    perspective: new Map(refs.project.perspectives.map((x) => [x.id, x])),
    style: new Map((refs.project.styles ?? []).map((x) => [x.id, x])),
    iconPack: new Map((refs.project.iconPacks ?? []).map((x) => [x.id, x])),
    tag: new Map((refs.project.tags ?? []).map((x) => [x.id, x])),
  };
  return result.created
    .filter(
      (item) =>
        byKind[item.kind].has(item.id) ||
        (item.kind === 'm' && index.arrows.has(item.id)),
    )
    .map((item) => {
      const base = {
        op: item.index,
        ...(item.alias ? { alias: item.alias } : {}),
        ...(item.node === undefined ? {} : { node: item.node }),
      };
      if (isNamedKind(item.kind)) {
        // Layers, pages, perspectives, styles and icon packs: the id and the name, no reference.
        const named = byKind[item.kind].get(item.id)!;
        return { ...base, kind: item.kind, id: named.id, name: named.name };
      }
      const kind = item.kind;
      const isArrow = index.arrows.has(item.id);
      return {
        ...base,
        kind: isArrow ? 'arrow' : { m: 'marking', i: 'container', a: 'annotation' }[kind],
        ref: refs.ref(kind, item.id),
        ...(isArrow ? {} : createdPlace(refs, index, item.kind, item.id)),
      };
    });
}

/** The batch applied to a copy of the project read from the folder. */
export interface PreparedBatch {
  readonly location: ProjectLocation;
  readonly loaded: LoadedProject;
  /** Hash of the `mapping.json` that was read: if it changes before the proposal is written, the computation is stale. */
  readonly baseHash: string;
  readonly result: BatchResult;
  readonly operations: readonly Operation[];
  /** References of the project after the batch (the final ones of the created items). */
  readonly refs: Refs;
  /** The batch's changes (the proposal review's), computed only once. */
  readonly changes: () => readonly Change[];
  readonly valid: boolean;
}

export interface PrepareOptions {
  readonly now: () => number;
  /** Files in `images/` already reserved by other proposals not yet applied. */
  readonly reservedImages?: ReadonlySet<string>;
  /**
   * Project the batch starts from, given the one read from the folder (the proposal review starts
   * from the whole proposed project). It may refuse by throwing a `ToolError`. Without it, the batch starts from the project.
   */
  readonly startFrom?: (
    project: Project,
    catalog: ComponentCatalog,
    people: PeopleLookup | undefined,
  ) => Project;
  /**
   * Component catalog the batch starts from, given the project it starts from (a render preview over a
   * proposal that brings a library package reads that package's components from the proposal folder).
   * Without it, the catalog read with the project.
   */
  readonly catalogFor?: (base: Project) => Promise<ComponentCatalog>;
  /**
   * Containers that open proposals still bring (`reservedContainers`): they take space on the
   * canvas during the batch, so a new container does not get their place, and leave the result. Each
   * one is carved against the project the batch starts from (`withReserved`).
   */
  readonly reservedContainers?: readonly ReservedCreation[];
  /**
   * The request's signal (stage #3560, decision 11): the batch checks it before each operation and between the trees of
   * a layout flush, and stops with `Cancelled` when it is aborted.
   */
  readonly signal?: AbortSignal | undefined;
  /**
   * The most nodes the trees of the batch have together (`create_tree`, stage #3590, decision 12). Absent = the
   * read-only tools' limit; `propose_changes` and `revise_proposal` pass `MAX_WRITE_TREE_NODES`.
   */
  readonly treeNodeLimit?: number | undefined;
  /**
   * Where a package path (`specs/<id>/…`) is read first when the batch starts from a proposal that brings packages
   * (stage #2966, decision 7): the proposal folder, then the project copy. With it the batch's start font book is the
   * project's at that start, so a batch over a proposal that brings a font library measures with those fonts.
   */
  readonly packagePath?: ((path: string) => string) | undefined;
}

/** Reads a library file as bytes: `packagePath`'s place first (a proposal folder), then the project copy. */
function packageBytesReader(
  roots: Roots,
  dir: string,
  packagePath: PrepareOptions['packagePath'],
): FontReader {
  return async (path) => {
    for (const candidate of packagePath === undefined
      ? [path]
      : [packagePath(path), path]) {
      const bytes = await readProjectBytes(roots, dir, candidate);
      if (bytes !== null) return bytes;
    }
    return null;
  };
}

/**
 * Reads the project and applies the batch (without writing anything). A project with an old
 * schema is migrated in memory only; a `mapping.json` of a newer version is refused (`read-only`).
 */
export async function prepareBatch(
  roots: Roots,
  location: ProjectLocation,
  operations: readonly Operation[],
  options: PrepareOptions,
): Promise<PreparedBatch> {
  const baseText = await readMapping(roots, location.dir);
  if (baseText === null) {
    throw new ToolError('invalid-project', `could not read ${MAPPING_FILE}`);
  }
  // A single read: the hash and the project come from the same text, even if the file changes in between.
  const loaded = await loadProject(roots, location, baseText);
  if (loaded.readOnly) {
    throw new ToolError(
      'read-only',
      'the mapping.json is from a newer version than this server understands: update mapping-mcp.js',
    );
  }
  const taken = await takenImageFiles(location.dir);
  for (const file of options.reservedImages ?? []) taken.add(file);
  const io: BatchIo = {
    readSource: (path) => readSource(roots, location.dir, path),
    readSpecInput: (path) => readSpec(roots, location.dir, path),
    readProjectText: (path) => readText(roots, location.dir, path),
    iconPacks: {
      convertSvg: (args) => convertSvgInput(roots, args),
      readText: async (path) =>
        new TextDecoder().decode((await readSource(roots, location.dir, path)).bytes),
    },
    readPackageBytes: packageBytesReader(roots, location.dir, options.packagePath),
    takenImageFiles: taken,
    diskProject: loaded.project,
    now: () => new Date(options.now()),
    signal: options.signal,
    maxTreeNodes: options.treeNodeLimit,
  };
  const base =
    options.startFrom?.(loaded.project, loaded.catalog, loaded.people) ?? loaded.project;
  const { start, held } = withReserved(base, options.reservedContainers ?? []);
  const startLoaded = await loadedAt(loaded, start, base, options, io);
  const heldContainers = new Set(held.map((c) => c.id));
  const ran = await runBatch(startLoaded, operations, { ...io, heldContainers });
  await checkpoint(options.signal);
  const result = held.length === 0 ? ran : withoutContainers(ran, held);
  let changes: readonly Change[] | undefined;
  return {
    location,
    loaded,
    baseHash: sha256(baseText),
    result,
    operations,
    refs: refsOf(startLoaded, result),
    changes: () =>
      (changes ??= computeChanges(result.before, result.project, {
        catalog: loaded.catalog,
        ...(loaded.people && { people: loaded.people }),
      })),
    valid: result.errors.length === 0 && result.invariantIssues.length === 0,
  };
}

/**
 * The references of the project after the batch: the loaded project with the batch's final project and catalog, and the
 * font book the batch ended with (stage #2966, decision 7), so the drawing proof and the audits measure as it fitted.
 */
function refsOf(startLoaded: LoadedProject, result: BatchResult): Refs {
  return new Refs({
    ...startLoaded,
    project: result.project,
    catalog: result.catalog,
    ...(result.fonts === undefined ? {} : { fonts: result.fonts }),
  });
}

/**
 * The project the batch starts from, with the catalog that `catalogFor` gives (or the one read with it) and, over a
 * proposal that brings packages (`packagePath`), the font book of that project read from the proposal folder.
 */
async function loadedAt(
  loaded: LoadedProject,
  start: Project,
  base: Project,
  options: PrepareOptions,
  io: BatchIo,
): Promise<LoadedProject> {
  const { catalogFor, packagePath } = options;
  const catalog = catalogFor === undefined ? loaded.catalog : await catalogFor(base);
  if (packagePath === undefined || io.readPackageBytes === undefined) {
    return { ...loaded, project: start, catalog };
  }
  const { book } = await buildPreviewFonts(base, io.readPackageBytes);
  return { ...loaded, project: start, catalog, fonts: book };
}

/**
 * The project plus the reserved containers, and the ones added. A creation that is already a
 * container of the base holds nothing (its own id would repeat, and its pieces would overlap it). A
 * creation that replaces containers holds its rectangle minus the **current** canvas rectangle,
 * on its page, of each deleted container that is still on the base; one that is gone carves nothing
 * (stage #3283, decision 6). Exported for the tests of the reserve (`tests/mcp/changesReserve.test.ts`).
 */
export function withReserved(
  base: Project,
  reserved: readonly ReservedCreation[],
): { start: Project; held: ProjectContainer[] } {
  const first = firstPageId(base);
  const pages = new Set(base.pages.map((page) => page.id));
  const onDisk = projectIndex(base).containers;
  // A stand-in on a page the base does not have yet (the open proposal creates the page too, #3004)
  // holds no space of any container of the base, and would raise `page-missing` in every batch.
  const held = reserved
    .filter(({ standIn }) => !onDisk.has(standIn.id))
    .filter(({ standIn }) => standIn.pageId === '' || pages.has(standIn.pageId))
    .flatMap(({ standIn, deletes }) =>
      placeHolder(
        standIn.pageId === '' ? { ...standIn, pageId: first } : standIn,
        deletedSpaceIn(base, deletes),
      ),
    );
  const start =
    held.length === 0 ? base : { ...base, containers: [...base.containers, ...held] };
  return { start, held };
}

/** The canvas rectangle, on its page, of each of the containers `ids` that the base still holds. */
function deletedSpaceIn(base: Project, ids: readonly string[]): DeletedSpace[] {
  const containers = projectIndex(base).containers;
  return ids.flatMap((id) => {
    const c = containers.get(id);
    return c === undefined
      ? []
      : [{ pageId: c.pageId, rect: imageCanvasRect(c, c.placement) }];
  });
}

/**
 * The batch result without the containers that only held space (`PrepareOptions.reservedContainers`).
 * What the result says about them names the creation they stand for, never a piece `<id>~<n>`
 * (`standInOwner`): the invariant issues (`<code>: <id>`, each once) and the text of the errors.
 * Exported for the tests of the reserve (`tests/mcp/changesReserve.test.ts`).
 */
export function withoutContainers(
  result: BatchResult,
  held: readonly ProjectContainer[],
): BatchResult {
  const ids = new Set(held.map((c) => c.id));
  const strip = (p: Project): Project => ({
    ...p,
    containers: p.containers.filter((c) => !ids.has(c.id)),
  });
  const pieces = held.filter((c) => standInOwner(c.id) !== c.id);
  return {
    ...result,
    project: strip(result.project),
    before: strip(result.before),
    invariantIssues: namedByOwner(result.invariantIssues, ids),
    errors:
      pieces.length === 0 ? result.errors : result.errors.map(errorNamingOwners(pieces)),
  };
}

/** `<code>: <id>` lines, each id that is a held piece replaced by its creation, without repeats. */
function namedByOwner(issues: readonly string[], held: ReadonlySet<string>): string[] {
  const named = issues.map((issue) => {
    const at = issue.indexOf(': ');
    const id = issue.slice(at + 2);
    return at < 0 || !held.has(id) ? issue : `${issue.slice(0, at)}: ${standInOwner(id)}`;
  });
  return [...new Set(named)];
}

/**
 * An error whose text names a piece (`<id>~<n>`, or `<id without dashes>~<n>` in a reference)
 * names the creation, in the form the text had.
 */
function errorNamingOwners(
  pieces: readonly ProjectContainer[],
): (error: OperationError) => OperationError {
  const owners = new Set(
    pieces.flatMap((c) => [standInOwner(c.id), standInOwner(c.id).replaceAll('-', '')]),
  );
  const pattern = new RegExp(`(${[...owners].map(escapeRegExp).join('|')})~\\d+`, 'g');
  return (error) =>
    Object.fromEntries(
      Object.entries(error).map(([key, value]) => [
        key,
        typeof value === 'string' ? value.replace(pattern, '$1') : value,
      ]),
    ) as OperationError;
}

const escapeRegExp = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Warnings from the validation of the library packages (`apply_specialization`/`update_specialization`). */
const MAX_LIBRARY_WARNINGS = 20;

function libraryWarningViews(result: BatchResult): Record<string, unknown>[] {
  const views = result.libraryWarnings.slice(0, MAX_LIBRARY_WARNINGS).map((w) => ({
    code: 'library-warning',
    op: w.index,
    specId: w.specId,
    file: w.file,
    path: w.path,
    message: w.message,
  }));
  const more = result.libraryWarnings.length - views.length;
  return more > 0
    ? [
        ...views,
        {
          code: 'library-warning',
          message: `${more} more warning(s) from the library validation (run validate_library for the full list)`,
        },
      ]
    : views;
}

/**
 * What each `import_format` step did: the references it created and the ones it updated, and the
 * warnings of its plugin (they are also in `warnings`, with the code `format-warning`).
 */
function formatImportViews(
  refs: Refs,
  result: BatchResult,
  created: readonly Record<string, unknown>[],
): Record<string, unknown>[] {
  return result.formatImports.map((step) => ({
    op: step.index,
    format: step.format,
    ...(step.marking === undefined ? {} : { marking: refs.ref('m', step.marking) }),
    created: created.filter((c) => c.op === step.index).map((c) => c.ref ?? c.id),
    updated: step.updated
      .filter((item) => item.kind === 'm' || item.kind === 'a' || item.kind === 'i')
      .map((item) => refs.ref(item.kind as 'm' | 'a' | 'i', item.id)),
    warnings: step.warnings,
  }));
}

/**
 * What each `update_tree` did (decision 17 of #3609): per operation, the instances a node updated with what changed in them,
 * the topmost members it removed (with what went with each) and how many stayed as they were. A removed member is cited
 * by the project as it was before the batch.
 */
function treeUpdateViews(
  refs: Refs,
  before: Refs,
  result: BatchResult,
): Record<string, unknown>[] {
  const typeOf = (type: { specId: string; typeId: string } | null) =>
    type === null ? null : `${type.specId}/${type.typeId}`;
  // An instance a later operation deleted, or one the batch itself created and the update removed, is cited by the
  // project that still has it, and by its id when neither does (the other report builders skip such items).
  const cite = (id: string): string =>
    projectIndex(refs.project).markings.has(id)
      ? refs.ref('m', id)
      : projectIndex(before.project).markings.has(id)
        ? before.ref('m', id)
        : id;
  return result.treeUpdates.map((step) => ({
    op: step.index,
    root: cite(step.root),
    updated: step.updated.map((u) => ({
      ref: cite(u.markingId),
      node: u.node,
      changed: u.changed,
    })),
    removed: step.removed.map((r) => ({
      ref: cite(r.markingId),
      name: r.name,
      type: typeOf(r.typeRef),
      descendants: r.descendants,
      omitted: r.omitted,
    })),
    unchanged: step.unchanged,
  }));
}

/** The operation and node that created each annotation of a tree: `issues.new` names them (stage #3590, decision 13). */
function withTreeOrigins(
  issues: Record<string, unknown>,
  refs: Refs,
  result: BatchResult,
): Record<string, unknown> {
  const origins = new Map<string, { op: number; node: string }>();
  const { annotations } = projectIndex(refs.project);
  for (const item of result.created) {
    // An annotation the batch created and later removed (an `update_tree` that drops its node) has no reference.
    if (item.kind === 'a' && item.node !== undefined && annotations.has(item.id)) {
      origins.set(refs.ref('a', item.id), { op: item.index, node: item.node });
    }
  }
  if (origins.size === 0) return issues;
  const entries = (issues.new as { annotation: string }[] | undefined) ?? [];
  return {
    ...issues,
    new: entries.map((entry) => ({ ...entry, ...origins.get(entry.annotation) })),
  };
}

/** The operation and node that created each marking of the batch (decision 28 of #4002), by id. */
function markingOrigins(result: BatchResult): MarkingOrigins {
  const origins = new Map<string, { op: number; node?: string }>();
  for (const item of result.created) {
    if (item.kind !== 'm') continue;
    origins.set(item.id, {
      op: item.index,
      ...(item.node === undefined ? {} : { node: item.node }),
    });
  }
  return origins;
}

/**
 * `empty-page` (decision 32 of #4002): a page with no roots after the batch, while the batch created roots on
 * another page. The usual cause is the project's first page left empty by a build that went to a new one.
 */
export function emptyPageWarnings(
  before: Project,
  after: Project,
): Record<string, unknown>[] {
  const rootsAfter = projectIndex(after).rootsByPage;
  if (rootsAfter.size < 2) return [];
  const had = new Set([...projectIndex(before).rootsByPage.values()].flat());
  const created = [...rootsAfter.values()].some((ids) => ids.some((id) => !had.has(id)));
  if (!created) return [];
  return after.pages
    .filter((page) => (rootsAfter.get(page.id) ?? []).length === 0)
    .map((page) => ({
      code: 'empty-page',
      page: page.id,
      name: page.name,
      message: `The page "${page.name}" has no containers or markings while the batch created some on another page`,
      hint: 'Rename it with update_page and use it, or remove it with delete_page',
    }));
}

/**
 * The layout and missing-glyph warnings of a batch, each with its `code` and the `op` and `node` of what caused it
 * (decisions 23 and 27 of #4002): the shape `plan_changes` answers and the preview of `render_container` shares (CL2, T1).
 */
export function locatedLayoutWarnings(
  result: Pick<BatchResult, 'layoutWarnings' | 'layoutPlaces' | 'missingGlyphs'>,
): Record<string, unknown>[] {
  return [
    ...result.layoutWarnings.map((message) => ({
      code: 'layout-warning',
      ...result.layoutPlaces.get(message),
      message,
    })),
    ...result.missingGlyphs.map((g) => ({
      code: 'missing-glyph',
      ...(g.op === undefined ? {} : { op: g.op }),
      ...(g.node === undefined ? {} : { node: g.node }),
      char: g.char,
      codepoint: g.codepoint,
      font: g.font,
      message: missingGlyphText(g),
    })),
  ];
}

/**
 * Common part of the `plan_changes`, `propose_changes` and `revise_proposal` responses: the batch result. The `design`
 * key (stage #3587, decision 20) is also answered for an invalid batch, over what the operations that succeeded built,
 * with `partial: true` (decision 29 of #4002).
 */
export async function batchReport(
  prepared: PreparedBatch,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const { result, location, loaded, refs } = prepared;
  const audits = batchAudits(refs, result.before);
  const design = await batchDesign(refs, result.before, audits, signal, {
    origins: markingOrigins(result),
    ...(prepared.valid ? {} : { partial: true }),
  });
  // Warnings (they block nothing): the library's.
  const warnings: unknown[] = [
    ...libraryWarningViews(result),
    ...locatedLayoutWarnings(result),
    ...result.deprecations.map((d) => ({
      code: d.code ?? 'deprecated-op',
      op: d.index,
      ...(d.node === undefined ? {} : { node: d.node }),
      message: d.message,
    })),
    ...result.rolesCleared.map((c) => ({
      code: 'role-cleared',
      op: c.index,
      annotation: refs.ref('a', c.annotationId),
      role: c.role,
      roleName: c.roleName,
      message: c.message,
    })),
    ...touchWarnings(refs, result.before, audits),
    ...emptyPageWarnings(result.before, result.project),
  ];
  const created = createdRefs(refs, result);
  const membership = membershipView(
    result.before,
    new Refs({ ...loaded, project: result.before }),
    refs,
  );
  return {
    valid: prepared.valid,
    project: { name: location.name, path: location.path },
    revision: loaded.project.revision,
    operations: prepared.operations.length,
    ...(result.errors.length > 0 ? { errors: result.errors } : {}),
    ...(result.invariantIssues.length > 0
      ? { invariantIssues: result.invariantIssues }
      : {}),
    summary: result.steps.map((s) => `${s.index}. ${s.description}`),
    changes: changeCounts(result.before, result.project),
    issues: withTreeOrigins(
      withDrawingIssues(issueChanges(refs, result.before), refs, result.before, audits),
      refs,
      result,
    ),
    notices: noticeChanges(refs, prepared.changes()),
    membership,
    ...(warnings.length > 0 ? { warnings } : {}),
    ...(design === undefined ? {} : { design }),
    created,
    aliases: aliasesOf(created),
    ...(result.formatImports.length > 0
      ? { imports: formatImportViews(refs, result, created) }
      : {}),
    ...(result.treeUpdates.length > 0
      ? {
          treeUpdates: treeUpdateViews(
            refs,
            new Refs({ ...loaded, project: result.before }),
            result,
          ),
        }
      : {}),
  };
}

/** The `hint` of a valid plan; a batch of more than 1,000 operations (a file) cannot be proposed whole. */
function planHint(changes: number, operations: number, treeNodes: number): string {
  if (changes === 0) {
    return 'the operations change nothing in the project: there is nothing to propose';
  }
  const sent =
    'nothing was written; for the user to review and apply it, send the same batch with propose_changes';
  if (operations > 1000) {
    return `${sent}, which takes at most 1,000 operations (this batch has ${operations.toLocaleString('en-US')}): split the batch and propose each part on its own`;
  }
  return treeNodes > MAX_WRITE_TREE_NODES ? `${sent}; ${treeHint(treeNodes)}` : sent;
}

/** A `plan_changes` over an open proposal: the reference to echo and the batch options of the preview over it. */
export interface OverProposal {
  readonly ref: string;
  readonly options: PrepareOptions;
}

/** The `hint` of a valid plan over a proposal: the batch goes into it with `revise_proposal` (1,000 operations per call). */
function planOverHint(changes: number, operations: number, treeNodes: number): string {
  if (changes === 0) {
    return 'the operations change nothing in the proposal: there is nothing to add';
  }
  const sent =
    'nothing was written; to add it to the proposal, send the same batch with revise_proposal';
  if (operations > 1000) {
    return `${sent}, which takes at most 1,000 operations per call (this batch has ${operations.toLocaleString('en-US')}): split it into parts, plan each part over the proposal before it and send them one after the other`;
  }
  return treeNodes > MAX_WRITE_TREE_NODES ? `${sent}; ${treeHint(treeNodes)}` : sent;
}

/** `plan_changes`: validates and summarizes the batch without writing anything (not even a proposal). */
export async function planChanges(
  roots: Roots,
  location: ProjectLocation,
  operations: readonly Operation[],
  now: () => number,
  signal?: AbortSignal,
  over?: OverProposal,
): Promise<Record<string, unknown>> {
  // As a `propose_changes` without `supersedes` would: the names and the space of the open proposals are taken.
  // Over a proposal (decision 36 of #4002): the options are the preview's, over the proposal's whole proposed state.
  const prepared = await prepareBatch(
    roots,
    location,
    operations,
    over?.options ?? {
      now,
      signal,
      ...(await newProposalReserveAt(roots, location)),
    },
  );
  await checkpoint(signal);
  const report = await batchReport(prepared, signal);
  if (!prepared.valid) {
    return {
      ...report,
      hint: 'nothing was stored: fix the operations with errors and call plan_changes again with the whole batch',
    };
  }
  await checkpoint(signal);
  const proposed = prepared.changes();
  return {
    ...report,
    reviewChanges: proposed.length,
    ...(over === undefined ? {} : { proposal: over.ref }),
    hint:
      over === undefined
        ? planHint(proposed.length, operations.length, prepared.result.treeNodes)
        : planOverHint(proposed.length, operations.length, prepared.result.treeNodes),
  };
}
