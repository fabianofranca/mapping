import {
  codeBlueprint,
  codeLocalPath,
  type CaseSheets,
  effectiveDirection,
  markingAnchorDefaults,
  findPlatform,
  findSpecType,
  placedTypeNotices,
  compareNotices,
  repoLink,
  resolveCode,
  resolvedPlain,
  specPlatformRepo,
  projectIndex,
  projectPlatforms,
  renderChildLayoutCode,
  PLATFORM_LAYOUT_TYPES,
  type PlatformLayoutType,
  type SpecPlatformLayout,
  typeOfAnnotation,
  type Annotation,
  type Marking,
  type BlueprintAnnotation,
  type BlueprintNode,
  type BlueprintTarget,
  type Spec,
  type SpecAnnotationType,
  type SpecCode,
  type SpecRepo,
  type BlueprintParam,
  type BlueprintSlotArg,
  type Signature,
  unmappedParams,
} from '../src/model';
import type { LocalFile, LocalFileChecker } from './codeFiles';
import { slotTemplateOf } from '../src/model/design/audit/siblings';
import { ToolError } from './errors';
import { projectDrawings } from './drawings';
import type { Refs } from './items';
import { parseSelect, pickSelected, wantedKeys } from './select';
import type { SignatureReader } from './signatureFiles';

// JSON views of the specializations' instantiation code (stage 3b.4; stage 9; stage
// Instantiation code): the `code` of each type's platforms (`symbol`, what you call, and
// `definition`, the file that defines it, with the URL and the `ref` of the specialization's `repo` and
// the local path of the project's overlay) and the `get_code_hints` calls. The server only builds paths and checks existence
// (`codeFiles.ts`): no code file is read.

type Json = Record<string, unknown>;

/**
 * What a type's `code` is, repeated in the responses that show platforms
 * (`get_specialization`, `get_project`) so the concept reaches the agent by any path.
 */
export const CODE_HINT =
  "The `code` of a type is the instantiation code: `symbol` is what you call to create an instance of the type on that platform, `path` is the file that defines the `symbol` (read the signature before writing the call), `params` and `values` say how to pass the fields, `rows` (when present) what creates each row of a table field, `notes` guides. The library's repository is in the specialization's `platforms[].repo`; the local clone, in the project's `platformRepos`. The mapping stores nothing about the solution.";

/** What the views need to resolve a type's `path`. */
export interface CodeContext {
  readonly refs: Refs;
  readonly files: LocalFileChecker;
  /** Reads the signature sheet of the applied package (for `unmapped`); without it, the `code` carries no `unmapped`. */
  readonly signatures?: SignatureReader;
}

/** Platform requested in `platform`: it must be declared by some applied specialization. */
export function assertPlatform(refs: Refs, platformId: string): void {
  const p = refs.project;
  if (findPlatform(p, platformId)) return;
  throw new ToolError(
    'unknown-platform',
    `platform not declared by the applied specializations: ${platformId}`,
    { platform: platformId, platforms: projectPlatforms(refs.project).map((x) => x.id) },
  );
}

/** Where the file is in the client's local clone (`null`s without a configured `localPath`). */
const NO_LOCAL: LocalFile = { localFile: null, exists: null };

/**
 * `definition` of a `code` entry: the file that defines the `symbol`, with the `url` and the
 * `ref` of the specialization's `repo` and `localFile`/`exists` from the project's local overlay.
 * `null` without `path`.
 */
function definitionJson(
  path: string | null | undefined,
  repo: SpecRepo | null,
  local: LocalFile,
): Json | null {
  if (path === null || path === undefined) return null;
  return {
    path,
    url: repoLink(repo, path),
    ref: repo?.ref ?? null,
    localFile: local.localFile,
    exists: local.exists,
    ...(local.problem ? { localFileProblem: local.problem } : {}),
  };
}

async function resolveDefinition(
  ctx: CodeContext,
  specId: string,
  platform: string,
  path: string | null | undefined,
): Promise<Json | null> {
  if (path === null || path === undefined) return null;
  const local = await ctx.files.check(
    ctx.refs.loaded.location.dir,
    codeLocalPath(ctx.refs.project, { specId, platform, path }),
  );
  return definitionJson(path, specPlatformRepo(ctx.refs.project, specId, platform), {
    localFile: local.localFile,
    exists: local.exists,
    problem: local.problem,
  });
}

/**
 * `rows` of a `code` entry in the single shape (`SPEC_ROWS_ICONS_FORMAT_VERSION`): a constructor row carries `symbol`,
 * `definition` (the file that defines it, from its `path`) and its `params`, `values` and `formats`; a `map` row its
 * `map`. `null` without `rows`.
 */
async function rowsJson(
  rows: SpecCode['rows'],
  definition: (path: string | undefined) => Promise<Json | null>,
): Promise<Json | null> {
  if (rows === undefined) return null;
  const out: Record<string, Json> = {};
  for (const [key, row] of Object.entries(rows)) {
    const { path, symbol, ...rest } = row;
    out[key] =
      symbol === undefined
        ? rest
        : { symbol, definition: await definition(path), ...rest };
  }
  return out;
}

/** `rowsJson` for a type read from a project: each row's `definition` goes through the local overlay of the platform. */
function projectRows(
  ctx: CodeContext,
  specId: string,
  platform: string,
  entry: SpecCode,
): Promise<Json | null> {
  return rowsJson(entry.rows, (path) => resolveDefinition(ctx, specId, platform, path));
}

/** Single shape of a `code` entry: `symbol`, `definition` (or `null`) and the rest (`params`, `values`, `rows`, `notes`). */
function codeEntryJson(
  entry: SpecCode,
  definition: Json | null,
  signature: Signature | null = null,
  rows: Json | null = null,
): Json {
  const { symbol, ...rest } = entry;
  delete (rest as { path?: string }).path;
  delete (rest as { rows?: unknown }).rows;
  return {
    symbol,
    definition,
    ...rest,
    ...(rows === null ? {} : { rows }),
    ...(signature === null ? {} : { unmapped: unmappedParams(signature, entry) }),
  };
}

/** The signature sheet of the `code` entry (for `unmapped`); `null` without a sheet or without a way to read it. */
async function signatureOf(
  ctx: CodeContext | null,
  specId: string,
  entry: SpecCode,
): Promise<Signature | null> {
  if (ctx?.signatures === undefined || entry.signature === undefined) return null;
  return ctx.signatures(specId, entry.signature);
}

const sheetKey = (specId: string, ref: string): string => `${specId}\n${ref}`;

/**
 * The signature sheets of the `variants` cases of the given `code` entries (a case with its own `signature`), read once
 * each (the reader caches per call), by `specId` and `ref`. What it cannot read is left out: the case then behaves as before.
 */
async function readCaseSheets(
  ctx: CodeContext,
  wanted: Iterable<{ specId: string; entry: SpecCode }>,
): Promise<Map<string, Signature>> {
  const reads = new Map<string, Promise<Signature | null>>();
  const reader = ctx.signatures;
  if (reader !== undefined) {
    for (const { specId, entry } of wanted) {
      for (const kase of Object.values(entry.variants?.cases ?? {})) {
        if (kase.signature === undefined) continue;
        const key = sheetKey(specId, kase.signature);
        if (!reads.has(key)) reads.set(key, reader(specId, kase.signature));
      }
    }
  }
  const read = await Promise.all(
    [...reads].map(async ([key, job]) => [key, await job] as const),
  );
  const found = new Map<string, Signature>();
  for (const [key, sheet] of read) if (sheet !== null) found.set(key, sheet);
  return found;
}

/** What `resolveCode` takes to leave out the inherited `params` that a case's own sheet lacks; none without sheets. */
function caseSheetsOf(
  found: ReadonlyMap<string, Signature>,
  spec: Spec,
  platformId: string,
): CaseSheets | undefined {
  if (found.size === 0) return undefined;
  return {
    read: (ref) => found.get(sheetKey(spec.id, ref)) ?? null,
    models: spec.fieldModels?.[platformId],
  };
}

/**
 * `code` of the annotation's type per platform (`symbol`, `definition`, `params`, `values`,
 * `notes`), already resolved by the annotation's values (the `variants` case applied; the output
 * does not carry `variants`). With `platform`, only that one. `null` if the type has no `code` (for that
 * platform).
 */
export async function annotationCode(
  ctx: CodeContext,
  annotation: Annotation,
  platform?: string,
): Promise<Json | null> {
  const resolved = typeOfAnnotation(ctx.refs.project, annotation);
  const code = resolved?.type.code;
  if (!resolved || !code) return null;
  const { fields } = resolved.type;
  const { spec } = resolved;
  const entries = Object.entries(code)
    .filter(([id]) => platform === undefined || id === platform)
    .map(([id, entry]) => ({ id, specId: spec.id, entry }));
  const found = await readCaseSheets(ctx, entries);
  const platformOf = new Map(entries.map((e) => [e.entry, e.id]));
  return typeCodeView(ctx, spec.id, code, platform, (entry) =>
    resolveCode(
      entry,
      resolvedPlain(ctx.refs.project, annotation, resolved.type),
      fields,
      caseSheetsOf(found, spec, platformOf.get(entry) ?? ''),
    ),
  );
}

/**
 * `code` of a type (or only the platforms in `only`) in the single shape, with the `definition`
 * resolved; `null` if no platform is left. `get_marking`, `get_annotation` and
 * `find_by_code` use the same one. `resolveEntry` replaces each entry beforehand (the annotation's
 * resolved code); without it, the type's raw `code` (with `variants`).
 */
export async function typeCodeView(
  ctx: CodeContext,
  specId: string,
  code: Readonly<Record<string, SpecCode>>,
  only?: string | ReadonlySet<string>,
  resolveEntry?: (entry: SpecCode) => SpecCode,
): Promise<Json | null> {
  const wanted = (id: string) =>
    only === undefined || (typeof only === 'string' ? id === only : only.has(id));
  const entries = await Promise.all(
    Object.entries(code)
      .filter(([id]) => wanted(id))
      .map(async ([id, raw]): Promise<[string, Json]> => {
        const entry = resolveEntry ? resolveEntry(raw) : raw;
        return [
          id,
          codeEntryJson(
            entry,
            await resolveDefinition(ctx, specId, id, entry.path),
            await signatureOf(ctx, specId, entry),
            await projectRows(ctx, specId, id, entry),
          ),
        ];
      }),
  );
  return entries.length > 0 ? Object.fromEntries(entries) : null;
}

/**
 * `code` of a type read from a package (`get_component`): the `repo` comes from the package's
 * specialization and, with `ctx` (a package applied to a project), so does the local overlay.
 */
export async function packageCodeView(
  spec: Spec,
  code: Readonly<Record<string, SpecCode>>,
  ctx: CodeContext | null,
  readSignature?: (ref: string) => Promise<Signature | null>,
): Promise<Json> {
  const entries = await Promise.all(
    Object.entries(code).map(async ([id, entry]): Promise<[string, Json]> => {
      const repo = spec.platforms?.find((x) => x.id === id)?.repo ?? null;
      let local = NO_LOCAL;
      if (ctx && entry.path) {
        const checked = await ctx.files.check(
          ctx.refs.loaded.location.dir,
          codeLocalPath(ctx.refs.project, {
            specId: spec.id,
            platform: id,
            path: entry.path,
          }),
        );
        local = {
          localFile: checked.localFile,
          exists: checked.exists,
          problem: checked.problem,
        };
      }
      const signature =
        readSignature === undefined || entry.signature === undefined
          ? null
          : await readSignature(entry.signature);
      const rows = await rowsJson(entry.rows, async (path) => {
        const rowLocal =
          ctx && path
            ? await ctx.files.check(
                ctx.refs.loaded.location.dir,
                codeLocalPath(ctx.refs.project, { specId: spec.id, platform: id, path }),
              )
            : null;
        return definitionJson(
          path,
          repo,
          rowLocal === null
            ? NO_LOCAL
            : {
                localFile: rowLocal.localFile,
                exists: rowLocal.exists,
                problem: rowLocal.problem,
              },
        );
      });
      return [
        id,
        codeEntryJson(entry, definitionJson(entry.path, repo, local), signature, rows),
      ];
    }),
  );
  return Object.fromEntries(entries);
}

// ---------------------------------------------------------------------------
// get_code_hints

/**
 * What the tree needs besides the blueprint: the annotation's resolved `code` (type with `variants`) and, for
 * the annotation with slot arguments, the last parameter of its signature sheet (`trailing`).
 */
interface HintData {
  readonly codes: ReadonlyMap<string, Json>;
  readonly lastParam: ReadonlyMap<string, string>;
  /** The drawings of the project's materialized markings (the slot of a child is read from its parent's). */
  readonly drawings: ReturnType<typeof projectDrawings>;
  /** The platform's `layout` (the first applied specialization that declares it), for the code of a child's keys. */
  readonly layout: SpecPlatformLayout | undefined;
}

/** The slot's layout type of a child's parent (`none` without a `layout` in the template); `undefined` without a laid-out parent. */
function parentLayoutType(
  refs: Refs,
  data: HintData,
  marking: Marking,
): PlatformLayoutType | undefined {
  if (marking.parentId === null || marking.parentId === undefined) return undefined;
  const slot = slotTemplateOf(
    refs.project,
    { parentId: marking.parentId, slot: marking.slot ?? null },
    data.drawings,
    refs.loaded.catalog,
  );
  if (slot === undefined) return undefined;
  const type: unknown = slot.layout?.type;
  return PLATFORM_LAYOUT_TYPES.find((t) => t === type) ?? 'none';
}

/**
 * The child's own layout (stage #5491, A6, decision 26): the parent's slot layout type, the keys the marking sets and
 * `code`, the lines of the platform's `layout` for them. Absent on a marking whose parent lays nothing out.
 */
function hintLayout(
  refs: Refs,
  data: HintData,
  marking: Marking | undefined,
): Json | undefined {
  if (marking === undefined) return undefined;
  const parent = parentLayoutType(refs, data, marking);
  if (parent === undefined) return undefined;
  const own = {
    ...(marking.align === undefined ? {} : { align: marking.align }),
    ...(marking.justify === undefined ? {} : { justify: marking.justify }),
    ...(marking.weight === undefined ? {} : { weight: marking.weight }),
    ...(marking.span === undefined ? {} : { span: marking.span }),
  };
  const code = renderChildLayoutCode(data.layout, parent, own);
  return { parent, ...own, ...(code.length > 0 ? { code } : {}) };
}

/** Target of a `ref` for the whole annotation: the position, the label and the expanded target. */
function hintTarget(target: BlueprintTarget, refs: Refs, data: HintData): Json {
  const base = {
    field: target.field,
    row: target.row,
    column: target.column,
    label: target.label,
  };
  if (target.annotation === null) return { ...base, repeated: true };
  const children = target.children.map((c) => hintNode(c, refs, data));
  return {
    ...base,
    annotation: hintAnnotation(target.annotation, refs, data),
    ...(children.length > 0 ? { children } : {}),
  };
}

/**
 * An argument of the call: `{ field, name, value }`; the positional one (`#n`, formatVersion 16) carries
 * `position` in place of `name`; a factory's (`calls`) is `{ name, call, args }`, with only the
 * filled-in fields.
 */
function argJson(param: BlueprintParam): Json {
  if (param.call !== undefined) {
    return {
      name: param.name,
      call: param.call,
      args: (param.args ?? []).map((arg) => argJson(arg)),
    };
  }
  if (param.position !== undefined) {
    return { field: param.key, position: param.position, value: param.value };
  }
  return { field: param.key, name: param.name, value: param.value };
}

/**
 * The argument of a slot: `{ name, slot, trailing?, children }`. `trailing` says the parameter is the last one
 * of the signature sheet (the final lambda of Kotlin and Swift); without the sheet it never comes.
 */
function slotArgJson(
  arg: BlueprintSlotArg,
  refs: Refs,
  data: HintData,
  lastParam: string | undefined,
): Json {
  return {
    name: arg.name,
    slot: arg.slot,
    ...(lastParam === arg.name ? { trailing: true } : {}),
    children: arg.children.map((c) => hintNode(c, refs, data)),
  };
}

function hintAnnotation(
  annotation: BlueprintAnnotation,
  refs: Refs,
  data: HintData,
): Json {
  const { codes } = data;
  const linked = annotation.linked.map((a) => hintAnnotation(a, refs, data));
  const targets = annotation.targets.map((t) => hintTarget(t, refs, data));
  const lastParam = data.lastParam.get(annotation.annotationId);
  const slotArgs = (annotation.slotArgs ?? []).map((arg) =>
    slotArgJson(arg, refs, data, lastParam),
  );
  const args = [...annotation.params.map((param) => argJson(param)), ...slotArgs];
  const code = codes.get(annotation.annotationId);
  const parentRole = projectIndex(refs.project).annotations.get(
    annotation.annotationId,
  )?.parentRole;
  return {
    ref: refs.ref('a', annotation.annotationId),
    type: `${annotation.specId}/${annotation.typeId}`,
    label: annotation.label,
    layer: annotation.layer,
    ...(parentRole ? { parentRole } : {}),
    ...(code === undefined ? {} : { code }),
    ...(args.length > 0 ? { args } : {}),
    ...(Object.keys(annotation.values).length > 0 ? { values: annotation.values } : {}),
    ...(annotation.accessibility === undefined
      ? {}
      : { accessibility: annotation.accessibility }),
    ...(linked.length > 0 ? { linked } : {}),
    ...(targets.length > 0 ? { targets } : {}),
  };
}

/**
 * The marking's anchor for whoever writes the code: the target marking and the effective side and alignment
 * (the ones declared on the marking or, failing that, the component's: `top` and `center` without them).
 * `null` without an anchor.
 */
function hintAnchor(refs: Refs, markingId: string): Json | null {
  const marking = projectIndex(refs.project).markings.get(markingId);
  if (marking?.anchor == null) return null;
  const defaults = markingAnchorDefaults(refs.project, refs.loaded.catalog)(marking);
  return {
    marking: refs.ref('m', marking.anchor.to),
    side: marking.anchor.side ?? defaults?.side ?? 'top',
    align: marking.anchor.align ?? defaults?.align ?? 'center',
  };
}

function hintNode(node: BlueprintNode, refs: Refs, data: HintData): Json {
  const annotations = node.annotations.map((a) => hintAnnotation(a, refs, data));
  const children = node.children.map((c) => hintNode(c, refs, data));
  const marking = projectIndex(refs.project).markings.get(node.markingId);
  const anchor = hintAnchor(refs, node.markingId);
  const layout = hintLayout(refs, data, marking);
  return {
    ref: refs.ref('m', node.markingId),
    name: node.name,
    rect: node.rect,
    // Effective reading direction of the marking's space (its container, otherwise the project's).
    direction: effectiveDirection(refs.project, marking?.containerId ?? null),
    // The place among its siblings, as `$sibling.*` reads it (absent on a marking with no parent).
    ...(node.position === undefined ? {} : { position: node.position }),
    ...(layout === undefined ? {} : { layout }),
    ...(anchor === null ? {} : { anchor }),
    ...(annotations.length > 0 ? { annotations } : {}),
    ...(children.length > 0 ? { children } : {}),
  };
}

/** Annotations of the tree, with the linked ones and those of the expanded targets (and of their children). */
function allAnnotations(node: BlueprintNode): BlueprintAnnotation[] {
  const out: BlueprintAnnotation[] = [];
  const visitAnnotation = (a: BlueprintAnnotation) => {
    out.push(a);
    a.linked.forEach(visitAnnotation);
    for (const arg of a.slotArgs ?? []) arg.children.forEach(visit);
    for (const target of a.targets) {
      if (target.annotation) visitAnnotation(target.annotation);
      target.children.forEach(visit);
    }
  };
  function visit(n: BlueprintNode): void {
    n.annotations.forEach(visitAnnotation);
    n.children.forEach(visit);
  }
  visit(node);
  return out;
}

/**
 * `notices` of the type for `get_code_hints`: the notices of the type, fields and columns, by
 * severity, each with its place (`key`, `column`). Empty (without the key) if there is no notice; it does not
 * filter by platform (the guide says to ignore another platform's prefix).
 */
function noticesJson(type: SpecAnnotationType): Json {
  const placed = placedTypeNotices(type);
  if (placed.length === 0) return {};
  const sorted = [...placed].sort((a, b) => compareNotices(a.notice, b.notice));
  return {
    notices: sorted.map(({ notice, key, column }) => ({
      kind: notice.kind,
      message: notice.message,
      ...(notice.since === undefined ? {} : { since: notice.since }),
      ...(notice.ref === undefined ? {} : { ref: notice.ref }),
      ...(key === undefined ? {} : { key }),
      ...(column === undefined ? {} : { column }),
    })),
  };
}

/** The last parameter of the sheet when it is a slot (the final lambda); `undefined` without a sheet. */
function lastSlotParam(signature: Signature | null): string | undefined {
  const last = signature?.params.at(-1);
  return last?.role === 'slot' ? last.name : undefined;
}

/** The `layout` of the platform in the first applied specialization that declares one. */
function platformLayoutOf(
  project: Refs['project'],
  platformId: string,
): SpecPlatformLayout | undefined {
  for (const s of project.specializations) {
    const layout = s.spec?.platforms?.find((x) => x.id === platformId)?.layout;
    if (layout !== undefined) return layout;
  }
  return undefined;
}

/** The top-level keys of the answer of `get_code_hints`: what `select` may name (stage #5441, decision 31). */
export const CODE_HINTS_KEYS: readonly string[] = [
  'marking',
  'platform',
  'repos',
  'direction',
  'anchor',
  'types',
  'unmappedTypes',
  'hint',
  'tree',
];

/**
 * `get_code_hints`: the calls to write on the platform, from the marking and its
 * descendants. `types` carries, per `specId/typeId`, the type's instantiation code (only
 * once); the tree carries, per annotation, only what belongs to the instance (`args`, `values`, `linked`).
 */
export async function codeHintsView(
  ctx: CodeContext,
  markingId: string,
  platformId: string,
  select?: unknown,
): Promise<Json> {
  // A bad selection is refused before the blueprint is built; `types` and `repos` are built only when selected.
  const selection =
    select === undefined ? undefined : parseSelect(select, CODE_HINTS_KEYS);
  const wanted = wantedKeys(selection);
  // The loop below feeds `types` and the tree's per-annotation code: with neither selected, nothing is read.
  const needsLoop = wanted('types') || wanted('tree');
  const { refs } = ctx;
  assertPlatform(refs, platformId);
  const drawings = projectDrawings(refs.loaded);
  let blueprint = codeBlueprint(refs.project, markingId, platformId, { drawings });
  // The sheets of the `variants` cases of the types this tree uses: the blueprint, which is pure, reads them
  // through a lookup, so they are read before and it is built again only if there is one.
  const used = new Map<string, { specId: string; entry: SpecCode }>();
  for (const a of allAnnotations(blueprint.root)) {
    const entry = findSpecType(refs.project, a)?.type.code?.[platformId];
    if (entry?.variants !== undefined)
      used.set(`${a.specId}/${a.typeId}`, { specId: a.specId, entry });
  }
  const sheets = await readCaseSheets(ctx, used.values());
  if (sheets.size > 0) {
    blueprint = codeBlueprint(refs.project, markingId, platformId, {
      drawings,
      signatures: (specId, ref) => sheets.get(sheetKey(specId, ref)) ?? null,
    });
  }
  const annotations = allAnnotations(blueprint.root);
  const unmapped = [
    ...new Set(
      annotations.filter((a) => a.symbol === null).map((a) => `${a.specId}/${a.typeId}`),
    ),
  ];
  const types: Record<string, Json> = {};
  // Type with `variants`: each annotation's resolved code goes in the tree (`code`), because
  // the `symbol`, `path`, `params` and `notes` in `types` are the base's.
  const codes = new Map<string, Json>();
  // The last parameter of the signature sheet of each annotation that has slot arguments (`trailing`).
  const lastParam = new Map<string, string>();
  for (const a of needsLoop ? annotations : []) {
    if (a.symbol === null) continue;
    const key = `${a.specId}/${a.typeId}`;
    const resolvedType = findSpecType(refs.project, {
      specId: a.specId,
      typeId: a.typeId,
    });
    const type = resolvedType?.type;
    const entry = type?.code?.[platformId];
    if (!resolvedType || !type || !entry) continue;
    const caseSheets = caseSheetsOf(sheets, resolvedType.spec, platformId);
    if (wanted('types') && !Object.hasOwn(types, key)) {
      types[key] = {
        name: a.type,
        ...codeEntryJson(
          entry,
          await resolveDefinition(ctx, a.specId, platformId, entry.path),
          await signatureOf(ctx, a.specId, entry),
          await projectRows(ctx, a.specId, platformId, entry),
        ),
        ...noticesJson(type),
      };
    }
    if ((a.slotArgs ?? []).length > 0) {
      const last = lastSlotParam(
        await signatureOf(
          ctx,
          a.specId,
          resolveCode(entry, a.values, type.fields, caseSheets),
        ),
      );
      if (last !== undefined) lastParam.set(a.annotationId, last);
    }
    if (entry.variants !== undefined) {
      const resolved = resolveCode(entry, a.values, type.fields, caseSheets);
      codes.set(
        a.annotationId,
        codeEntryJson(
          resolved,
          await resolveDefinition(ctx, a.specId, platformId, resolved.path),
          await signatureOf(ctx, a.specId, resolved),
          await projectRows(ctx, a.specId, platformId, resolved),
        ),
      );
    }
  }
  const rootAnchor = hintAnchor(refs, markingId);
  const answer = {
    marking: refs.ref('m', markingId),
    platform: {
      id: blueprint.platform.id,
      name: blueprint.platform.name,
      language: blueprint.platform.language,
    },
    repos:
      !wanted('repos') || blueprint.repo === null ? {} : { [platformId]: blueprint.repo },
    // The requested marking's effective reading direction: the platform applies it in the wrapper.
    direction: effectiveDirection(
      refs.project,
      projectIndex(refs.project).markings.get(markingId)?.containerId ?? null,
    ),
    ...(rootAnchor === null ? {} : { anchor: rootAnchor }),
    types,
    ...(unmapped.length > 0
      ? {
          unmappedTypes: unmapped,
          hint: 'types in `unmappedTypes` have no `code` on this platform in the specialization: there is no instantiation code mapped for them',
        }
      : {}),
    tree: wanted('tree')
      ? hintNode(blueprint.root, refs, {
          codes,
          lastParam,
          drawings,
          layout: platformLayoutOf(refs.project, platformId),
        })
      : {},
  };
  return pickSelected(answer, selection);
}
