import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import {
  layoutAfterOperation,
  matchShortCode,
  packageDirOf,
  parseRef,
  prepareRevision,
  projectIndex,
  proposalImagePath,
  type ComponentCatalog,
  type PeopleLookup,
  type ItemKind,
  type Project,
  type ProjectContainer,
  type Proposal,
  type ReviseError,
} from '../src/model';
import type { BatchResult } from './batch';
import { checkpoint } from './cancel';
import { locatedLayoutWarnings, prepareBatch, type PrepareOptions } from './changes';
import { ToolError } from './errors';
import { assertFileSize } from './image/codecs';
import { builtinFontBook, measurerFor, missingGlyphText } from './image/textMeasurer';
import type { ImageResult, ImageSource, ImagesResult } from './imageTools';
import {
  ACCEPTED_FORMATS,
  INVALID_REF_HINT,
  KIND_NOT_FOUND,
  KIND_WITH_ARTICLE,
  Refs,
} from './items';
import { resolveOptionalOperations } from './operationsFile';
import type { Operation } from './operations';
import { resolveProjectFile, type Roots } from './paths';
import {
  MAX_FONT_BYTES,
  fileStamp,
  findProject,
  loadCatalog,
  loadProject,
  packageImageResolver,
  type LoadedProject,
  type PackageImageLocator,
  type ProjectLocation,
} from './projects';
import {
  broughtFontSpecs,
  buildPreviewFonts,
  carriedPackageDirs,
  inCarriedPackage,
  type FontReader,
} from './previewFonts';
import { revisionReserve, toToolError } from './proposalRevise';
import { componentPath } from './proposalPackage';
import { newProposalReserveAt } from './proposalStore';
import { parseProposalRef, resolveProposal, type ResolvedProposal } from './proposalRefs';
import {
  renderContainer,
  renderContainers,
  renderMarking,
  type RenderedEntry,
  type RenderOptions,
} from './renderImage';
import type { ImageServer } from './imageServer';

// The preview of `render_container` and `render_marking` (stage #2090, decisions 5 to 10): they draw
// the container or marking as it would be after a batch (`operations`/`operationsFile`), after an open
// proposal (its whole proposed state) or after a batch over that state, without writing anything. The
// previewed project is computed per call (no memo): the cost of a `plan_changes`.

export interface PreviewArgs {
  readonly ref: string;
  readonly project?: string | undefined;
  readonly proposal?: string | undefined;
  readonly operations?: readonly unknown[] | undefined;
  readonly operationsFile?: string | undefined;
}

/** What `openPreview` needs: the preview arguments, with the item `ref` when the call has one (`get_perspective` has none). */
export type OpenArgs = Omit<PreviewArgs, 'ref'> & { readonly ref?: string | undefined };

/** Does the call carry a preview argument? (An empty inline list counts as absent, as in `revise_proposal`.) */
export function hasPreview(args: Omit<PreviewArgs, 'ref'>): boolean {
  return (
    args.proposal !== undefined ||
    (args.operations?.length ?? 0) > 0 ||
    args.operationsFile !== undefined
  );
}

type Aliases = BatchResult['aliases'];

/** What the preview draws: the previewed project and what the drawing needs to read from it. */
export interface Previewed {
  readonly refs: Refs;
  /** The project the batch started from (disk, or the proposal's whole proposed state): what is not here is provisional. */
  readonly before: Project;
  readonly aliases: Aliases;
  /** The project on disk, before the proposal or the batch (where a deleted item is still found). */
  readonly onDisk: Project;
  readonly source: ImageSource;
  readonly operations: number | undefined;
  readonly proposal: string | undefined;
  readonly warning: string | undefined;
  /** The batch's layout and missing-glyph warnings with their `code`, `op` and `node` (CL2, T1). */
  readonly warnings?: readonly Record<string, unknown>[];
  /** Revision of the `mapping.json` that was read. */
  readonly revision: number;
}

/** The preview refusals of a proposal that cannot be drawn (decision 6), with the hint of each. */
const PREVIEW_HINTS: Partial<Record<ReviseError['code'], string>> = {
  'not-open':
    'only an open proposal can be drawn: draw without `proposal` (what was applied is in the project) or use the proposal that replaced it',
  'proposal-applied':
    'some change was already applied, so it is already in the project: draw without `proposal`',
  'proposal-not-applicable':
    'the project changed after the proposal was written and it no longer applies: draw without `proposal`, or send a new proposal with `supersedes`',
};

const projectOfRef = (ref: string | undefined): string | undefined =>
  ref === undefined ? undefined : (parseRef(ref)?.project ?? undefined);

/** The project the preview names: `project`, or the one the reference carries; the two must agree. */
async function projectNameOf(roots: Roots, args: OpenArgs): Promise<string | undefined> {
  const fromRef = projectOfRef(args.ref);
  if (fromRef !== undefined && args.project !== undefined) {
    const [byRef, byArg] = [
      await findProject(roots, fromRef),
      await findProject(roots, args.project),
    ];
    if (byRef.dir !== byArg.dir) {
      throw new ToolError(
        'project-mismatch',
        `the reference is from project "${byRef.name}", but \`project\` indicates "${byArg.name}"`,
      );
    }
  }
  return args.project ?? fromRef;
}

/** The project of a preview without a proposal. */
async function locationOf(
  roots: Roots,
  args: OpenArgs,
  name: string | undefined,
): Promise<ProjectLocation> {
  if (name === undefined) {
    throw new ToolError(
      'invalid-arguments',
      args.ref?.startsWith('$')
        ? 'give `project`: a `$alias` does not carry the project'
        : 'give `project`: a batch is applied to one project',
    );
  }
  return findProject(roots, name);
}

/** Image bytes of the preview: the batch's new images, then `proposals/<id>/images/`; else the project folder. */
function imageSourceOf(
  roots: Roots,
  location: ProjectLocation,
  proposalId: string | undefined,
  batchFiles: ReadonlyMap<string, Uint8Array>,
): ImageSource {
  return async (file) => {
    const given = batchFiles.get(file);
    if (given !== undefined) return given;
    if (proposalId === undefined) return null;
    const real = await resolveProjectFile(
      roots,
      location.dir,
      proposalImagePath(proposalId, file),
    );
    if (real === null) return null;
    assertFileSize((await stat(real)).size);
    return new Uint8Array(await readFile(real));
  };
}

/** Where a font file is read: the batch's package files, the proposal folder, then the project copy (decision 2). */
function fontReaderOf(
  roots: Roots,
  location: ProjectLocation,
  packageFiles: ReadonlyMap<string, Uint8Array>,
  mapped: ((path: string) => string) | undefined,
): FontReader {
  const carried = carriedPackageDirs(packageFiles.keys());
  return async (path) => {
    const given = packageFiles.get(path);
    if (given !== undefined) return given.byteLength > MAX_FONT_BYTES ? null : given;
    // A package the batch carries is read only from the batch: a font its new version dropped is not there.
    if (inCarriedPackage(carried, path)) return null;
    for (const candidate of mapped === undefined ? [path] : [mapped(path), path]) {
      const real = await resolveProjectFile(roots, location.dir, candidate);
      if (real === null) continue;
      try {
        if ((await stat(real)).size > MAX_FONT_BYTES) return null;
        return new Uint8Array(await readFile(real));
      } catch {
        // Unreadable: the next place, then the embedded font.
      }
    }
    return null;
  };
}

/**
 * Where a package image is found by the preview (stage #2966, decision 8), in this order: the batch's package
 * files (in memory, by the final path), the proposal folder for the packages the proposal brings (`mapped`),
 * then the project copy; the same order as the fonts (`fontReaderOf`).
 */
export function packageImageLocatorOf(
  roots: Roots,
  location: ProjectLocation,
  packageFiles: ReadonlyMap<string, Uint8Array>,
  mapped: ((path: string) => string) | undefined,
): PackageImageLocator {
  const brought = new Set<string>();
  for (const path of packageFiles.keys()) {
    const dir = packageDirOf(path);
    if (dir !== null) brought.add(dir);
  }
  return async (path) => {
    const given = packageFiles.get(path);
    if (given !== undefined) {
      return {
        key: `mem:${location.dir}:${path}`,
        size: given.byteLength,
        stamp: memoryStamp(given),
        bytes: given,
      };
    }
    // A package the batch carries is read only from the batch: an image its new version dropped is not there.
    const dir = packageDirOf(path);
    if (dir !== null && brought.has(dir)) return null;
    const inProposal = mapped?.(path);
    // The same for a package the proposal brings: only its folder.
    if (inProposal !== undefined && inProposal !== path) {
      return fileStamp(roots, location.dir, inProposal);
    }
    return fileStamp(roots, location.dir, path);
  };
}

const memoryStamps = new WeakMap<Uint8Array, string>();

/** `mem:<SHA-256>` of the bytes, computed once per buffer (a preview asks again on every drawing). */
function memoryStamp(bytes: Uint8Array): string {
  let stamp = memoryStamps.get(bytes);
  if (stamp === undefined) {
    stamp = `mem:${createHash('sha256').update(bytes).digest('hex')}`;
    memoryStamps.set(bytes, stamp);
  }
  return stamp;
}

/** `loaded` with the package images of the preview: the locator over the batch, the proposal and the project copy. */
function withPreviewImages(
  roots: Roots,
  base: LoadedProject,
  locate: PackageImageLocator,
): LoadedProject {
  return { ...base, packageImages: packageImageResolver(roots, base, locate) };
}

/**
 * The loaded project the preview draws with: the font book of the previewed project (its libraries' `fonts`,
 * read through `read`) when a brought specialization declares fonts; otherwise `loaded` as it is (decision 2).
 */
async function withPreviewFonts(
  base: LoadedProject,
  disk: Project,
  previewed: Project,
  read: FontReader,
): Promise<{ loaded: LoadedProject; warning: string | undefined }> {
  const brought = broughtFontSpecs(disk, previewed);
  if (brought.length === 0) return { loaded: base, warning: undefined };
  const { book, warnings } = await buildPreviewFonts(previewed, read, brought);
  return {
    loaded: { ...base, fonts: book },
    warning: warnings.length === 0 ? undefined : warnings.join('; '),
  };
}

function invalidBatch(result: BatchResult): ToolError {
  return new ToolError('invalid-batch', 'the batch has errors: nothing was drawn', {
    ...(result.errors.length > 0 ? { errors: result.errors } : {}),
    ...(result.invariantIssues.length > 0
      ? { invariantIssues: result.invariantIssues }
      : {}),
    hint: 'fix the batch with plan_changes and draw again',
  });
}

/** The whole proposed state of the proposal, refused with the codes of `revise_proposal` (decision 6). */
function proposedState(
  project: Project,
  proposal: Proposal,
  catalog: ComponentCatalog,
  people: PeopleLookup | undefined,
): Project {
  const prep = prepareRevision(project, proposal, [], {
    catalog,
    ...(people && { people }),
  });
  if (!prep.ok) throw toToolError(prep.error, PREVIEW_HINTS);
  return prep.proposed;
}

/** `proposal` alone: the proposal's whole proposed state, with the proposal's package components. */
async function previewProposal(
  roots: Roots,
  resolved: ResolvedProposal,
): Promise<Previewed> {
  const { location, stored } = resolved;
  const loaded = await loadProject(roots, location);
  const proposed = proposedState(
    loaded.project,
    stored.proposal,
    loaded.catalog,
    loaded.people,
  );
  const catalog = await loadCatalog(
    roots,
    location.dir,
    proposed,
    componentPath(stored.proposal),
  );
  const read = fontReaderOf(roots, location, new Map(), componentPath(stored.proposal));
  const drawn = await withPreviewFonts(
    { ...loaded, project: proposed, catalog },
    loaded.project,
    proposed,
    read,
  );
  const locate = packageImageLocatorOf(
    roots,
    location,
    new Map(),
    componentPath(stored.proposal),
  );
  // The proposal's tree at its materialization, as the app's Proposed view shows it (decision 10 of #3136).
  const laid = layoutAfterOperation(
    loaded.project,
    proposed,
    catalog,
    measurerFor(drawn.loaded.fonts ?? builtinFontBook()),
    true,
    undefined,
    drawn.loaded.people,
  ).project;
  return {
    refs: new Refs(withPreviewImages(roots, { ...drawn.loaded, project: laid }, locate)),
    before: laid,
    aliases: new Map(),
    onDisk: loaded.project,
    source: imageSourceOf(roots, location, stored.id, new Map()),
    operations: undefined,
    proposal: resolved.refs.ref(stored.id),
    warning: drawn.warning,
    revision: loaded.project.revision,
  };
}

/**
 * What the batch is prepared with. Over a proposal: its reserve, its whole proposed state and its
 * package components. Without one: the reserve of a new proposal, as `propose_changes` would have.
 */
export async function batchOptions(
  roots: Roots,
  now: () => number,
  location: ProjectLocation,
  resolved: ResolvedProposal | undefined,
  signal: AbortSignal | undefined,
): Promise<PrepareOptions> {
  const proposal = resolved?.stored.proposal;
  if (resolved === undefined || proposal === undefined) {
    return { now, signal, ...(await newProposalReserveAt(roots, location)) };
  }
  return {
    now,
    signal,
    ...(await revisionReserve(roots, location, resolved.stored.id)),
    startFrom: (
      project: Project,
      catalog: ComponentCatalog,
      people: PeopleLookup | undefined,
    ) => proposedState(project, proposal, catalog, people),
    catalogFor: (base: Project) =>
      loadCatalog(roots, location.dir, base, componentPath(proposal)),
    packagePath: componentPath(proposal),
  };
}

/** A batch, over the project or (with `resolved`) over the proposal's whole proposed state. */
async function previewBatch(
  roots: Roots,
  now: () => number,
  location: ProjectLocation,
  batch: readonly Operation[],
  resolved: ResolvedProposal | undefined,
  signal: AbortSignal | undefined,
): Promise<Previewed> {
  const prepared = await prepareBatch(
    roots,
    location,
    batch,
    await batchOptions(roots, now, location, resolved, signal),
  );
  await checkpoint(signal);
  if (!prepared.valid) throw invalidBatch(prepared.result);
  const { result } = prepared;
  const read = fontReaderOf(
    roots,
    location,
    result.packageFiles,
    resolved === undefined ? undefined : componentPath(resolved.stored.proposal),
  );
  const drawn = await withPreviewFonts(
    prepared.refs.loaded,
    prepared.loaded.project,
    result.project,
    read,
  );
  const locate = packageImageLocatorOf(
    roots,
    location,
    result.packageFiles,
    resolved === undefined ? undefined : componentPath(resolved.stored.proposal),
  );
  return {
    refs: new Refs(withPreviewImages(roots, drawn.loaded, locate)),
    before: result.before,
    aliases: result.aliases,
    onDisk: prepared.loaded.project,
    source: imageSourceOf(roots, location, resolved?.stored.id, result.imageFiles),
    operations: batch.length,
    proposal: resolved?.refs.ref(resolved.stored.id),
    warning:
      [
        drawn.warning,
        ...result.layoutWarnings,
        ...result.missingGlyphs.map((g) => `missing-glyph: ${missingGlyphText(g)}`),
      ]
        .filter((w): w is string => w !== undefined)
        .join('; ') || undefined,
    warnings: locatedLayoutWarnings(result),
    revision: prepared.loaded.project.revision,
  };
}

/**
 * The project the proposal's search starts from: the `project` the caller sent or, for a proposal code with no
 * project of its own, the one of `ref` (so a code is not searched in every project). A proposal reference that
 * names a project is checked against `ref` afterwards, and the mismatch is blamed on `ref`.
 */
function proposalProjectArg(args: OpenArgs): string | undefined {
  if (args.project !== undefined) return args.project;
  const own =
    args.proposal === undefined ? null : parseProposalRef(args.proposal)?.project;
  return own === null || own === undefined ? projectOfRef(args.ref) : undefined;
}

/** The item `ref` and the proposal must be in the same project (`project` was not sent, or it agrees with both). */
async function checkProposalProject(
  roots: Roots,
  resolved: ResolvedProposal,
  ref: string | undefined,
): Promise<void> {
  const fromRef = projectOfRef(ref);
  if (fromRef === undefined) return;
  const byRef = await findProject(roots, fromRef);
  if (byRef.dir === resolved.location.dir) return;
  throw new ToolError(
    'project-mismatch',
    `the proposal is from project "${resolved.location.name}", but \`ref\` is from project "${byRef.name}"`,
  );
}

export async function openPreview(
  roots: Roots,
  now: () => number,
  args: OpenArgs,
  signal?: AbortSignal,
): Promise<Previewed> {
  const batch = await resolveOptionalOperations(roots, args);
  const name = await projectNameOf(roots, args);
  const resolved =
    args.proposal === undefined
      ? undefined
      : await resolveProposal(roots, args.proposal, proposalProjectArg(args));
  if (resolved !== undefined) await checkProposalProject(roots, resolved, args.ref);
  if (resolved !== undefined && batch === undefined) {
    return previewProposal(roots, resolved);
  }
  const location = resolved?.location ?? (await locationOf(roots, args, name));
  return previewBatch(roots, now, location, batch ?? [], resolved, signal);
}

/** The item a `$alias` names in the batch (the wrong kind and an unknown alias are refused). */
function aliasTarget(aliases: Aliases, alias: string, kind: ItemKind): string {
  const target = aliases.get(alias);
  if (target === undefined) {
    throw new ToolError(
      'unknown-alias',
      `unknown alias: ${alias} (an alias names an item that the batch creates with "as"; a proposal's items are cited by their final reference)`,
      { alias },
    );
  }
  if (target.kind !== kind) {
    throw new ToolError(
      'wrong-kind',
      `the alias ${alias} is not ${KIND_WITH_ARTICLE[kind]}`,
    );
  }
  return target.id;
}

/** A short note on how the previewed project got rid of an item: who deleted it, and the project it was in. */
function deletion(
  preview: Previewed,
  kind: ItemKind,
  code: string,
): { by: 'batch' | 'proposal'; from: Project; id: string } | undefined {
  const starts: [Project, 'batch' | 'proposal'][] = [[preview.before, 'batch']];
  if (preview.onDisk !== preview.before) starts.push([preview.onDisk, 'proposal']);
  for (const [from, by] of starts) {
    const found = matchShortCode(from, kind, code);
    if (found.length === 1) return { by, from, id: found[0]!.id };
  }
  return undefined;
}

/** How the preview cites a container it creates: its `$alias`, or the final reference of a proposal's. */
function citationOf(preview: Previewed, id: string, before: Project): string | undefined {
  for (const [alias, target] of preview.aliases) {
    if ('id' in target && target.id === id) return alias;
  }
  return projectIndex(before).containers.has(id) ? preview.refs.ref('i', id) : undefined;
}

/** The containers the preview creates in place of the deleted one: same name, else the same page. */
function replacements(preview: Previewed, from: Project, deleted: string): string[] {
  const gone = projectIndex(from).containers.get(deleted);
  if (gone === undefined) return [];
  const known = projectIndex(from).containers;
  const created = preview.refs.project.containers.filter((c) => !known.has(c.id));
  const named = created.filter((c) => c.name !== null && c.name === gone.name);
  const chosen =
    named.length > 0 ? named : created.filter((c) => c.pageId === gone.pageId);
  return chosen
    .map((c) => citationOf(preview, c.id, preview.before))
    .filter((c): c is string => c !== undefined);
}

/** The `not-found` of a reference the preview no longer has: names who deleted it and what replaces it. */
function notFound(
  preview: Previewed,
  ref: string,
  kind: ItemKind,
  code: string,
): ToolError {
  const base = `${KIND_NOT_FOUND[kind]}: ${ref}`;
  const gone = deletion(preview, kind, code);
  if (gone === undefined) return new ToolError('not-found', base, { ref });
  const by = gone.by;
  const message = `${kind === 'i' ? 'container' : 'marking'} deleted by the ${by}: ${ref}`;
  if (kind !== 'i') {
    return new ToolError('not-found', message, { ref, deletedBy: by });
  }
  const replacedBy = replacements(preview, gone.from, gone.id);
  const hint =
    replacedBy.length > 0
      ? `cite the container created in its place (${replacedBy.join(', ')}); to change only the image and keep the container and its code, use \`replace_container\` (it keeps the size)`
      : 'the container the batch creates in its place has no `as`: give it an `as` and cite its `$alias`; to change only the image and keep the container and its code, use `replace_container` (it keeps the size)';
  return new ToolError('not-found', message, {
    ref,
    deletedBy: by,
    ...(replacedBy.length > 0 ? { replacedBy } : {}),
    hint,
  });
}

/** The item a reference cites in the previewed project (an existing item's or a proposal's final reference). */
function citedItem(preview: Previewed, ref: string, kind: ItemKind): string {
  const parsed = parseRef(ref);
  if (parsed === null) {
    throw new ToolError('invalid-ref', `invalid reference: ${ref}`, {
      accepted: ACCEPTED_FORMATS,
      hint: INVALID_REF_HINT,
    });
  }
  if (parsed.kind !== null && parsed.kind !== kind) {
    throw new ToolError(
      'wrong-kind',
      `the reference is to ${KIND_WITH_ARTICLE[parsed.kind]}, not ${KIND_WITH_ARTICLE[kind]}`,
      { kind: parsed.kind },
    );
  }
  const found = matchShortCode(preview.refs.project, kind, parsed.code);
  if (found.length === 0) throw notFound(preview, ref, kind, parsed.code);
  if (found.length > 1) {
    throw new ToolError(
      'ambiguous-ref',
      `${found.length} items start with that code: use the full reference of one of them`,
      { ref },
    );
  }
  return found[0]!.id;
}

export interface Target {
  readonly id: string;
  /** Set when the reference was a `$alias`. */
  readonly alias: string | undefined;
}

function targetOf(preview: Previewed, ref: string, kind: ItemKind): Target {
  return ref.startsWith('$')
    ? { id: aliasTarget(preview.aliases, ref, kind), alias: ref }
    : { id: citedItem(preview, ref, kind), alias: undefined };
}

/**
 * The container or marking a preview call (`get_tree`) names, by reference or `$alias`: an alias knows its kind, a
 * reference carries it, and a bare code is a container when one has it and a marking otherwise.
 */
export function containerOrMarkingOf(
  preview: Previewed,
  ref: string,
): { readonly kind: 'i' | 'm'; readonly target: Target } {
  const parsed = ref.startsWith('$') ? null : parseRef(ref);
  const kind: 'i' | 'm' = ref.startsWith('$')
    ? preview.aliases.get(ref)?.kind === 'i'
      ? 'i'
      : 'm'
    : parsed?.kind === 'i' ||
        (parsed?.kind === null &&
          matchShortCode(preview.refs.project, 'i', parsed.code).length > 0)
      ? 'i'
      : 'm';
  return { kind, target: targetOf(preview, ref, kind) };
}

/** The `alias`, `provisional` and `preview` fields of a previewed item, as the response carries them. */
export function previewFields(
  preview: Previewed,
  target: Target,
  kind: ItemKind,
): Record<string, unknown> {
  const known = projectIndex(preview.before);
  const exists = (kind === 'i' ? known.containers : known.markings).has(target.id);
  return {
    ...(target.alias === undefined ? {} : { alias: target.alias }),
    ...(exists ? {} : { provisional: true }),
    ...previewedBlock(preview),
  };
}

/** The `preview` of an answer over a batch or a proposal: what it drew and the revision it started from. */
export function previewedBlock(preview: Previewed): { preview: Record<string, unknown> } {
  return {
    preview: {
      ...(preview.proposal === undefined ? {} : { proposal: preview.proposal }),
      ...(preview.operations === undefined ? {} : { operations: preview.operations }),
      revision: preview.revision,
    },
  };
}

/** The located `warnings` of a previewed batch, when it has any. */
function warningsField(preview: Previewed): {
  warnings?: readonly Record<string, unknown>[];
} {
  const { warnings } = preview;
  return warnings === undefined || warnings.length === 0 ? {} : { warnings };
}

/** The `preview` of the response, with the item's `alias` and `provisional` when the batch creates it. */
function withPreview(
  preview: Previewed,
  target: Target,
  kind: ItemKind,
  result: ImageResult,
): ImageResult {
  // The batch and the drawing both find a missing glyph: each text once (CL1, P3).
  const warning = [
    ...new Set(
      [result.json.warning, preview.warning]
        .filter((w): w is string => typeof w === 'string')
        .flatMap((w) => w.split('; ')),
    ),
  ].join('; ');
  const { alias, provisional, preview: previewed } = previewFields(preview, target, kind);
  return {
    ...result,
    json: {
      ...result.json,
      ...(alias === undefined ? {} : { alias }),
      ...(provisional === undefined ? {} : { provisional }),
      ...(warning === '' ? {} : { warning }),
      ...warningsField(preview),
      preview: previewed,
    },
  };
}

/** One side of a container preview: the previewed project, the container the reference names in it, and what it carries. */
export interface ContainerSide {
  readonly preview: Previewed;
  readonly target: Target;
  readonly container: ProjectContainer;
}

/** Opens the preview of `args` and finds the container its `ref` names, without drawing (the compare draws two sides). */
export async function openContainerSide(
  roots: Roots,
  now: () => number,
  args: PreviewArgs,
  signal?: AbortSignal,
): Promise<ContainerSide> {
  const preview = await openPreview(roots, now, args, signal);
  const target = targetOf(preview, args.ref, 'i');
  const container = projectIndex(preview.refs.project).containers.get(target.id);
  if (!container) throw new ToolError('not-found', `container not found: ${args.ref}`);
  return { preview, target, container };
}

/** `render_container` with `proposal`, `operations` or `operationsFile`. */
export async function previewContainer(
  roots: Roots,
  now: () => number,
  args: PreviewArgs,
  options: RenderOptions,
  images: ImageServer | null,
): Promise<ImageResult> {
  const { preview, target, container } = await openContainerSide(
    roots,
    now,
    args,
    options.signal,
  );
  const result = await renderContainer(
    roots,
    preview.refs,
    container,
    options,
    images,
    preview.source,
  );
  return withPreview(preview, target, 'i', result);
}

/**
 * The project of a `refs` preview: `project`, or the one the references carry. Every reference that names a project
 * must name the same one, and the same as `project` (another one is `project-mismatch`).
 */
async function projectOfRefs(
  roots: Roots,
  refs: readonly string[],
  project: string | undefined,
): Promise<string | undefined> {
  let chosen = project;
  for (const ref of refs) {
    const named = projectOfRef(ref);
    if (named === undefined) continue;
    if (chosen === undefined) {
      chosen = named;
      continue;
    }
    const [byRef, byChosen] = [
      await findProject(roots, named),
      await findProject(roots, chosen),
    ];
    if (byRef.dir !== byChosen.dir) {
      throw new ToolError(
        'project-mismatch',
        `the reference is from project "${byRef.name}", but the preview is of project "${byChosen.name}"`,
      );
    }
  }
  return chosen;
}

/**
 * `render_container` with `refs` and `proposal`, `operations` or `operationsFile`: the batch is prepared once
 * and every cited container is drawn from the same preview.
 */
export async function previewContainers(
  roots: Roots,
  now: () => number,
  args: Omit<PreviewArgs, 'ref'> & { readonly refs: readonly string[] },
  options: RenderOptions,
  images: ImageServer | null,
): Promise<ImagesResult> {
  const project = await projectOfRefs(roots, args.refs, args.project);
  const preview = await openPreview(roots, now, { ...args, project }, options.signal);
  const known = projectIndex(preview.before);
  const entries: RenderedEntry[] = args.refs.map((ref) => {
    const target = targetOf(preview, ref, 'i');
    const container = projectIndex(preview.refs.project).containers.get(target.id);
    if (!container) throw new ToolError('not-found', `container not found: ${ref}`);
    return {
      container,
      alias: target.alias,
      provisional: known.containers.has(target.id) ? undefined : true,
    };
  });
  const result = await renderContainers(
    roots,
    preview.refs,
    entries,
    options,
    images,
    preview.source,
  );
  return {
    ...result,
    json: {
      ...result.json,
      ...(preview.warning === undefined ? {} : { warning: preview.warning }),
      ...warningsField(preview),
      ...previewedBlock(preview),
    },
  };
}

/** `render_marking` with `proposal`, `operations` or `operationsFile`. */
export async function previewMarking(
  roots: Roots,
  now: () => number,
  args: PreviewArgs,
  options: RenderOptions,
  images: ImageServer | null,
): Promise<ImageResult> {
  const preview = await openPreview(roots, now, args, options.signal);
  const target = targetOf(preview, args.ref, 'm');
  const marking = drawableMarking(preview.refs, target.id, args.ref);
  const result = await renderMarking(
    roots,
    preview.refs,
    marking,
    options,
    images,
    preview.source,
  );
  return withPreview(preview, target, 'm', result);
}

/**
 * The marking a render draws: an arrow has no drawing and a canvas marking has no container (the
 * same refusals as `get_marking_image`).
 */
export function drawableMarking(refs: Refs, id: string, ref: string) {
  if (projectIndex(refs.project).arrows.has(id)) {
    throw new ToolError(
      'arrow',
      'an arrow has no drawing of its own: it is a line between two markings',
      {
        hint: 'get_marking_image of the arrow returns its crop and both ends when they are in one container; render_container draws the arrows whose two ends are in it',
      },
    );
  }
  const marking = projectIndex(refs.project).markings.get(id);
  if (!marking) throw new ToolError('not-found', `marking not found: ${ref}`);
  if (marking.containerId === null) {
    throw new ToolError(
      'canvas-marking',
      'a canvas marking has no image: it does not belong to a container',
      {
        hint: 'use get_container_file of the containers under it (`members` of get_marking), or get_marking_image of a marking inside a container',
      },
    );
  }
  return marking;
}
