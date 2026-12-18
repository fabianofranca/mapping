import { parseComponent } from '../src/model/components/parseComponent';
import type { ComponentFile } from '../src/model/components/componentFormat';
import {
  getSpec,
  getSpecialization,
  repoLink,
  typeAccessibility,
  type Spec,
  type SpecColumn,
  type SpecAnnotationType,
} from '../src/model';
import { ToolError } from './errors';
import { referencePackage } from './referenceLibraries';
import {
  MAX_EXAMPLE_JSON_BYTES,
  packageByPath,
  packageOfProject,
  type PackageSource,
} from './library';
import { LocalFileChecker } from './codeFiles';
import {
  MAX_DOC_BYTES,
  docLocalPath,
  readExternalDoc,
  type ExternalDoc,
} from './docFiles';
import { packageCodeView } from './codeViews';
import { packageSignatureReader } from './signatureFiles';
import { Refs } from './items';
import { typeSlotsView } from './slotViews';
import { parseSelect, pickSelected } from './select';
import { findProject, loadProject, type LoadedProject } from './projects';
import type { Roots } from './paths';

// `list_components` and `get_component` (Library stage, B2): what an agent needs to know about
// a library component (document, fields, examples, `code`, `sources`) without opening the
// package files. Read-only. The package comes from the copy applied to the project
// (`project` + `specId`, reading `specs/<folder>/`) or from any folder (`path`).

type Json = Record<string, unknown>;

export interface ComponentArgs {
  project?: string | undefined;
  specId?: string | undefined;
  path?: string | undefined;
  /** A reference library embedded in the server (`list_reference_libraries`). */
  reference?: string | undefined;
}

export interface ListComponentsArgs extends ComponentArgs {
  /** The field sheet: each component also carries its `fields` and `slots` (decision 18 of #4002). */
  fields?: boolean | undefined;
}

interface OpenedPackage {
  readonly source: PackageSource;
  /** Project that applies the package (`project` + `specId`); `null` when reading by `path`. */
  readonly loaded: LoadedProject | null;
}

/** Exactly one of `project` + `specId`, `path` or `reference`; `specId` only goes with `project`. */
function assertOneSelector(args: ComponentArgs): void {
  const given = [args.reference, args.path, args.project].filter(
    (value) => value !== undefined,
  ).length;
  if (given === 1) return;
  throw new ToolError(
    'invalid-arguments',
    'provide exactly one of `project` + `specId` (the applied copy), `path` (the package folder or the specialization file) or `reference` (a reference library, see list_reference_libraries)',
  );
}

export async function openPackage(
  roots: Roots,
  args: ComponentArgs,
): Promise<OpenedPackage> {
  assertOneSelector(args);
  if (args.reference !== undefined) {
    return { source: referencePackage(args.reference), loaded: null };
  }
  if (args.path !== undefined) {
    return { source: await packageByPath(roots, args.path), loaded: null };
  }
  if (args.specId === undefined) {
    throw new ToolError('invalid-arguments', 'provide `specId` (see get_project)');
  }
  const location = await findProject(roots, args.project!);
  const loaded = await loadProject(roots, location);
  const applied = getSpecialization(loaded.project, args.specId);
  if (!applied) {
    throw new ToolError('not-found', `specialization not applied: ${args.specId}`, {
      applied: loaded.project.specializations.map((s) => s.id),
    });
  }
  const spec = getSpec(loaded.project, args.specId);
  if (!spec) {
    throw new ToolError(
      'spec-unavailable',
      `the specialization copy is missing or invalid: ${applied.file}`,
      { specId: args.specId, file: applied.file },
    );
  }
  return {
    source: await packageOfProject(roots, location.dir, applied.file, spec),
    loaded,
  };
}

interface LoadedComponent {
  readonly path: string;
  readonly json?: unknown;
  readonly component?: ComponentFile;
  /** Why it did not load. */
  readonly problem?: string;
}

export async function loadComponent(
  source: PackageSource,
  type: SpecAnnotationType,
): Promise<LoadedComponent | null> {
  if (type.component === undefined) return null;
  const path = source.resolve(type.component);
  const text = await source.read(path);
  if (text === null) return { path, problem: 'component file missing from the package' };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { path, problem: 'the component file is not valid JSON' };
  }
  const parsed = parseComponent(json);
  if (!parsed.ok) {
    return {
      path,
      json,
      problem: `invalid component: ${parsed.errors.slice(0, 3).join('; ')}`,
    };
  }
  return { path, json, component: parsed.component };
}

const sizeView = (size: { width: number; height: number } | undefined) =>
  size === undefined ? null : { width: size.width, height: size.height };

export interface TypeEntry {
  readonly layerId: string;
  readonly layerName: string;
  readonly type: SpecAnnotationType;
}

function typeEntries(spec: Spec): TypeEntry[] {
  return spec.layers.flatMap((layer) =>
    layer.annotationTypes.map((type) => ({
      layerId: layer.id,
      layerName: layer.name,
      type,
    })),
  );
}

/** `list_components`: one item per type with a component. */
export async function listComponents(
  roots: Roots,
  args: ListComponentsArgs,
): Promise<Json> {
  const { source } = await openPackage(roots, args);
  const sheets: { type: string; fields: Json[]; owner: Json }[] = [];
  const entries = typeEntries(source.spec);
  const withComponent = entries.filter((e) => e.type.component !== undefined);
  const components: Json[] = [];
  for (const { layerId, layerName, type } of withComponent) {
    const loaded = await loadComponent(source, type);
    components.push({
      type: type.id,
      name: type.name,
      layer: layerId,
      layerName,
      component: loaded!.path,
      ...(loaded!.component
        ? {
            size: sizeView(loaded!.component.size),
            minSize: sizeView(loaded!.component.minSize),
          }
        : { problem: loaded!.problem }),
      hasDoc: type.doc !== undefined,
      examples: (type.examples ?? []).length,
    });
    if (args.fields === true) {
      const sheet = sheetView(source.spec, type, loaded!.component);
      const owner = components[components.length - 1]!;
      Object.assign(owner, sheet);
      sheets.push({ type: type.id, fields: sheet.fields, owner });
    }
  }
  const optionSets = shareSheetOptions(sheets);
  for (const sheet of sheets) sheet.owner.fields = sheet.fields.map(compactField);
  const without = entries.length - withComponent.length;
  return {
    spec: { id: source.spec.id, name: source.spec.name, version: source.spec.version },
    count: components.length,
    components,
    ...(Object.keys(optionSets).length === 0 ? {} : { optionSets }),
    typesWithoutComponent: without,
    ...(components.length === 0
      ? {
          hint:
            source.spec.formatVersion < 4
              ? 'the specialization predates formatVersion 4: it has no components (use get_specialization for the types)'
              : 'no type declares `component`',
        }
      : {}),
  };
}

/** An `enum` list with at least this many options that two or more fields share moves to `optionSets`. */
const OPTION_SET_MIN_OPTIONS = 20;

type SpecField = SpecAnnotationType['fields'][number];

/**
 * The `enum` fields and columns of the type, in `fields` order (a column or an inner field of an object as
 * `<parent>.<key>`, at every level).
 */
function enumLists(fields: readonly SpecField[], prefix: string): [string, string[]][] {
  const lists: [string, string[]][] = [];
  for (const field of fields) {
    const key = prefix + field.key;
    if (field.type === 'enum') lists.push([key, field.options]);
    else if (field.type === 'table') lists.push(...enumLists(field.columns, `${key}.`));
    else if (field.type === 'object') lists.push(...enumLists(field.fields, `${key}.`));
  }
  return lists;
}

/**
 * The long lists of `enum` options that two or more fields (or `table` columns) of the type
 * repeat (decision 23 of #4074): list text → the key of the first field that has it.
 */
function sharedOptionSets(fields: readonly SpecField[]): Map<string, string> {
  const first = new Map<string, string>();
  const shared = new Map<string, string>();
  for (const [key, options] of enumLists(fields, '')) {
    if (options.length < OPTION_SET_MIN_OPTIONS) continue;
    const signature = JSON.stringify(options);
    const holder = first.get(signature);
    if (holder === undefined) first.set(signature, key);
    else shared.set(signature, holder);
  }
  return shared;
}

/** What every field view carries: the key, the label, the type, the description and where it comes from in a source. */
function baseView(field: SpecField | SpecColumn, nested: boolean): Json {
  return {
    key: field.key,
    label: field.label ?? field.key,
    type: field.type,
    required: field.required === true,
    ...(field.description === undefined ? {} : { description: field.description }),
    // The inner fields of objects and tables carry their `sources` (an inner field's `path` is relative to its
    // object's); a top-level field outside an object keeps the shorter answer it always had.
    ...(!(nested || field.type === 'object') || (field.sources ?? []).length === 0
      ? {}
      : { sources: field.sources }),
  };
}

function fieldView(
  field: SpecField | SpecColumn,
  shared: ReadonlyMap<string, string>,
  sets: Record<string, string[]>,
  nested = false,
): Json {
  const base = baseView(field, nested);
  if (field.type === 'enum') {
    const holder = shared.get(JSON.stringify(field.options));
    if (holder === undefined) base.options = field.options;
    else {
      sets[holder] = field.options;
      base.optionSet = holder;
      base.optionCount = field.options.length;
    }
    if (field.default !== undefined) base.default = field.default;
  } else if (field.type === 'table') {
    base.columns = field.columns.map((c) => fieldView(c, shared, sets, true));
  } else if (field.type === 'object') {
    // `formatVersion` 35: the inner fields nest under the object, as a table's columns do under it.
    base.fields = field.fields.map((f) => fieldView(f, shared, sets, true));
  } else if (field.type === 'ref') {
    base.accepts = field.accepts;
  } else if (field.default !== undefined) {
    base.default = field.default;
  }
  return base;
}

/** The fields of the type and the `optionSets` its long shared lists moved to (absent when none). */
function fieldsView(fields: readonly SpecField[]): { fields: Json[]; optionSets?: Json } {
  const shared = sharedOptionSets(fields);
  const sets: Record<string, string[]> = {};
  const views = fields.map((f) => fieldView(f, shared, sets));
  return Object.keys(sets).length === 0
    ? { fields: views }
    : { fields: views, optionSets: sets };
}

/** The external example's JSON, when small; otherwise only the notice. */
async function externalExample(source: PackageSource, file: string): Promise<Json> {
  const path = source.resolve(file);
  const text = await source.read(path);
  if (text === null) return { file: path, missing: true };
  if (Buffer.byteLength(text, 'utf8') > MAX_EXAMPLE_JSON_BYTES) {
    return { file: path, json: null, omitted: 'too large; read the package file' };
  }
  try {
    return { file: path, json: JSON.parse(text) as unknown };
  } catch {
    return { file: path, json: null, omitted: 'invalid JSON' };
  }
}

interface ExternalDocument {
  readonly text: string | null;
  readonly view: Json;
  readonly hint?: string;
}

/**
 * The `doc` object (v11): the `.md` lives in a `docRepos` repository. With the project's clone
 * (`docRepos[<id>].localPath`) and the file inside the working directory, it returns the text;
 * without them, the link (`url`, from the `urlTemplate`) and the hint of what to do.
 */
async function externalDocument(
  roots: Roots,
  spec: Spec,
  project: LoadedProject | null,
  doc: { readonly repo: string; readonly path: string },
): Promise<ExternalDocument> {
  const repo = spec.docRepos?.find((r) => r.id === doc.repo);
  const url = repoLink(repo, doc.path);
  const found =
    project === null
      ? null
      : await readExternalDoc(
          new LocalFileChecker(roots.workDir),
          roots.workDir,
          project.location.dir,
          docLocalPath(project.project, doc.repo, doc.path),
        );
  const view = externalDocView(doc, url, found);
  if (found?.text != null) return { text: found.text, view };
  return {
    text: null,
    view,
    hint: externalDocHint(doc, found, url),
  };
}

function externalDocView(
  doc: { readonly repo: string; readonly path: string },
  url: string | null,
  found: ExternalDoc | null,
): Json {
  return {
    repo: doc.repo,
    path: doc.path,
    url,
    localFile: found?.localFile ?? null,
    exists: found?.exists ?? null,
    ...(found?.problem ? { localFileProblem: found.problem } : {}),
    ...(found?.tooLarge ? { tooLarge: true } : {}),
  };
}

/** What to do when the external document did not come: set up the clone or open the link (if there is one). */
function externalDocHint(
  doc: { readonly repo: string; readonly path: string },
  found: ExternalDoc | null,
  url: string | null,
): string {
  // Without a urlTemplate there is no link: the hint only says the path in the repository.
  const orLink =
    url === null
      ? `; the document is at ${doc.path}, in the repository ${doc.repo}`
      : `, or open the link: ${url}`;
  const orLinkAfter = url === null ? '' : ` or the link: ${url}`;
  if (found === null) {
    return `the document ${doc.path} is in the repository ${doc.repo}, outside the package; read it through a project (\`project\` + \`specId\`) with the clone configured (set_doc_repo)${url === null ? '' : ` or open the link: ${url}`}`;
  }
  if (found.tooLarge) {
    return `the document ${doc.path} exceeds ${MAX_DOC_BYTES} bytes and was not read; open the file in the clone${orLinkAfter}`;
  }
  if (found.exists === null) {
    return `the project does not configure the clone of the repository ${doc.repo} (or the path leaves the working directory): provide \`localPath\` with set_doc_repo${orLink}`;
  }
  return `the document ${doc.path} is not in the clone of ${doc.repo} (${found.localFile}); check the clone's ref${orLink}`;
}

/** `slots` of the type (decision 12 of #1080): only when its component has a slot with an `id`. */
function slotsField(
  spec: Spec,
  type: SpecAnnotationType,
  component: ComponentFile | undefined,
): Json {
  const slots = typeSlotsView(spec, type, component);
  return slots === null ? {} : { slots };
}

const SHEET_SPECIAL = /[|()=@!:]/;

/**
 * A sheet field with nothing but what the one-line form says is that line: `key:type`, `!` after
 * it when required, `key:enum(a|b)` or `key:enum@<optionSet>` for an enum, `=<default>` at the end.
 * The others (a `table`, an `object`, a `ref` with `accepts`, a value with a special character)
 * stay objects.
 */
function compactField(field: Json): Json | string {
  for (const nested of ['columns', 'fields'] as const) {
    if (Array.isArray(field[nested]))
      field[nested] = (field[nested] as Json[]).map(compactField);
  }
  return fieldLine(field) ?? field;
}

const LINE_KEYS = ['key', 'type', 'required', 'options', 'optionSet', 'default'];

/** Whether the field's texts can sit in the one-line form (no separator character, a plain default). */
function lineSafe(field: Json): boolean {
  const def = field.default;
  const texts = [String(field.key), ...((field.options as string[] | undefined) ?? [])];
  if (def !== undefined) {
    if (!['string', 'number', 'boolean'].includes(typeof def)) return false;
    texts.push(String(def));
  }
  return !texts.some((t) => SHEET_SPECIAL.test(t));
}

/** The one-line form of `compactField`, or `null` when the field does not fit it. */
function fieldLine(field: Json): string | null {
  if (Object.keys(field).some((k) => !LINE_KEYS.includes(k)) || !lineSafe(field))
    return null;
  const options = field.options as string[] | undefined;
  let list = '';
  if (options !== undefined) list = `(${options.join('|')})`;
  else if (typeof field.optionSet === 'string') list = `@${field.optionSet}`;
  if (field.type !== 'enum' && list !== '') return null;
  const def = field.default === undefined ? '' : `=${String(field.default)}`;
  return `${String(field.key)}:${String(field.type)}${list}${field.required === true ? '!' : ''}${def}`;
}

/**
 * The field sheet of a type for `list_components` (decision 18 of #4002): its `fields` and `slots`.
 * The option lists stay inline here; `shareSheetOptions` moves the repeated ones to `optionSets`.
 */
function sheetView(
  spec: Spec,
  type: SpecAnnotationType,
  component: ComponentFile | undefined,
): { fields: Json[]; slots?: unknown } {
  const strip = (fields: Json[]): Json[] => {
    for (const f of fields) {
      // The sheet keeps what a tree needs; `get_component` has the label, description and sources.
      delete f.label;
      delete f.description;
      delete f.sources;
      if (f.required === false) delete f.required;
      for (const nested of ['columns', 'fields'] as const) {
        if (Array.isArray(f[nested])) f[nested] = strip(f[nested] as Json[]);
      }
    }
    return fields;
  };
  const fields = strip(type.fields.map((f) => fieldView(f, new Map(), {})));
  return { fields, ...slotsField(spec, type, component) };
}

/**
 * Moves each `enum` list that the library's sheet repeats to `optionSets` once, when that is shorter
 * (key: the field's key, or `<type>.<field>` of the first field that has it when that key is taken).
 */
function shareSheetOptions(
  sheets: { type: string; fields: Json[] }[],
): Record<string, string[]> {
  const uses = new Map<string, { key: string; list: string[]; holders: Json[] }>();
  const visit = (type: string, fields: Json[], prefix: string): void => {
    for (const f of fields) {
      if (typeof f === 'string') continue;
      const key = `${prefix}${f.key as string}`;
      if (Array.isArray(f.options)) {
        const sig = JSON.stringify(f.options);
        const use = uses.get(sig) ?? {
          key: `${type}.${key}`,
          list: f.options as string[],
          holders: [],
        };
        use.holders.push(f);
        uses.set(sig, use);
      }
      for (const nested of [f.columns, f.fields]) {
        if (Array.isArray(nested)) visit(type, nested as Json[], `${key}.`);
      }
    }
  };
  for (const sheet of sheets) visit(sheet.type, sheet.fields, '');
  const sets: Record<string, string[]> = {};
  const nameOf = (use: { key: string }): string => {
    const short = use.key.slice(use.key.lastIndexOf('.') + 1);
    return short in sets ? use.key : short;
  };
  for (const [sig, use] of uses) {
    const saved =
      (use.holders.length - 1) * (sig.length - use.key.length - 15) -
      (use.key.length + sig.length);
    if (use.holders.length < 2 || saved <= 0) continue;
    const name = nameOf(use);
    sets[name] = use.list;
    for (const f of use.holders) {
      delete f.options;
      f.optionSet = name;
    }
  }
  return sets;
}

/** `accessibility` of the type resolved (role, label, touch target, parts and variants), only when it declares one. */
function accessibilityField(spec: Spec, type: SpecAnnotationType): Json {
  const accessibility = typeAccessibility(spec, type);
  return accessibility === null ? {} : { accessibility };
}

/** The type of the specialization by id (or, failing that, by name): `unknown-type` / `ambiguous-type`. */
export function findTypeEntry(spec: Spec, wantedType: string): TypeEntry {
  const entries = typeEntries(spec);
  const wanted = wantedType.trim();
  let matches = entries.filter((e) => e.type.id === wanted);
  if (matches.length === 0) {
    const folded = wanted.toLowerCase();
    matches = entries.filter((e) => e.type.name.toLowerCase() === folded);
  }
  if (matches.length === 0) {
    throw new ToolError('unknown-type', `type not found: ${wantedType}`, {
      type: wantedType,
      available: entries.slice(0, 50).map((e) => e.type.id),
    });
  }
  if (matches.length > 1) {
    throw new ToolError(
      'ambiguous-type',
      `more than one type named "${wantedType}": use the id`,
      {
        candidates: matches.map((e) => e.type.id),
      },
    );
  }
  return matches[0]!;
}

/**
 * `get_library_document` (stage #1901, decision 22): a general document of the library (`documents`,
 * formatVersion 21). A package `.md` comes from the package (up to `MAX_DOC_BYTES`); a `{ repo, path }`
 * one is read like the `doc` object of `get_component`: through the project's clone, or only the link
 * and the `hint`. An unknown id is `not-found`, with the ids of the library in `details`.
 */
export async function getLibraryDocument(
  roots: Roots,
  args: ComponentArgs & { document: string },
): Promise<Json> {
  const { source, loaded: project } = await openPackage(roots, args);
  const documents = source.spec.documents ?? [];
  const entry = documents.find((d) => d.id === args.document.trim());
  if (entry === undefined) {
    throw new ToolError('not-found', `document not found: ${args.document}`, {
      document: args.document,
      available: documents.map((d) => d.id),
    });
  }
  const head = {
    spec: { id: source.spec.id, name: source.spec.name, version: source.spec.version },
    id: entry.id,
    name: entry.name,
  };
  if (typeof entry.doc !== 'string') {
    const external = await externalDocument(roots, source.spec, project, entry.doc);
    return {
      ...head,
      doc: external.text,
      ...external.view,
      ...(external.hint === undefined ? {} : { hint: external.hint }),
    };
  }
  const path = source.resolve(entry.doc);
  const text = await source.read(path);
  const tooLarge = text !== null && Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES;
  const hint = packageDocumentHint(text === null, tooLarge, path);
  return {
    ...head,
    doc: tooLarge ? null : text,
    path,
    ...(tooLarge ? { tooLarge: true } : {}),
    ...(hint === undefined ? {} : { hint }),
  };
}

function packageDocumentHint(missing: boolean, tooLarge: boolean, path: string) {
  if (missing) return 'the document is missing from the package; run validate_library';
  if (tooLarge)
    return `the document ${path} exceeds ${MAX_DOC_BYTES} bytes and was not read; open the file in the package`;
  return undefined;
}

/** The parts of `get_component` that `include` brings back (decision 21 of #4074). */
export const COMPONENT_PARTS = ['component', 'code', 'examples'] as const;
export type ComponentPart = (typeof COMPONENT_PARTS)[number];

function includedParts(
  include: readonly string[] | undefined,
): ReadonlySet<ComponentPart> {
  const parts = new Set<ComponentPart>();
  for (const part of include ?? []) {
    if (!(COMPONENT_PARTS as readonly string[]).includes(part)) {
      throw new ToolError(
        'invalid-arguments',
        `include: unknown part "${part}"; use ${COMPONENT_PARTS.join(', ')}`,
        { include, allowed: [...COMPONENT_PARTS] },
      );
    }
    if (parts.has(part as ComponentPart)) {
      throw new ToolError('invalid-arguments', `include: "${part}" is repeated`, {
        include,
      });
    }
    parts.add(part as ComponentPart);
  }
  return parts;
}

/** The examples with the external files' JSON (`full`), or the same entries without it. */
async function examplesView(
  source: PackageSource,
  type: SpecAnnotationType,
  full: boolean,
): Promise<Json[]> {
  const examples: Json[] = [];
  for (const example of type.examples ?? []) {
    const file =
      example.file === undefined
        ? {}
        : full
          ? await externalExample(source, example.file)
          : { file: source.resolve(example.file) };
    examples.push({
      name: example.name,
      ...(example.description === undefined ? {} : { description: example.description }),
      ...(example.values === undefined ? {} : { values: example.values }),
      ...(example.system === undefined ? {} : { system: example.system }),
      ...file,
    });
  }
  return examples;
}

const jsonBytes = (value: unknown): number =>
  Buffer.byteLength(JSON.stringify(value), 'utf8');

/**
 * The type's `notes` (formatVersion 38): the free section's package `.md`. `notes` is `null` when
 * the file is missing or exceeds `MAX_DOC_BYTES` (then `notesTooLarge`), like a library document.
 */
async function readNotes(
  source: PackageSource,
  type: SpecAnnotationType,
): Promise<{ notesPath: string | null; notes: string | null; notesTooLarge: boolean }> {
  if (type.notes === undefined)
    return { notesPath: null, notes: null, notesTooLarge: false };
  const notesPath = source.resolve(type.notes);
  const text = await source.read(notesPath);
  const notesTooLarge = text !== null && Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES;
  return { notesPath, notes: notesTooLarge ? null : text, notesTooLarge };
}

interface HintParts {
  readonly type: SpecAnnotationType;
  readonly loaded: Awaited<ReturnType<typeof loadComponent>>;
  readonly doc: string | null;
  readonly docPath: string | null;
  readonly notesPath: string | null;
  readonly notes: string | null;
  readonly notesTooLarge: boolean;
}

/** The hint about the notes file: too large or missing from the package. */
function notesHint(parts: HintParts): string | undefined {
  if (parts.notesTooLarge) {
    return `the notes file ${parts.notesPath} exceeds ${MAX_DOC_BYTES} bytes and was not read; open the file in the package`;
  }
  return parts.notesPath !== null && parts.notes === null
    ? "the type's notes file is missing from the package; run validate_library"
    : undefined;
}

/** What `get_component` tells when the type is missing a part or a part did not load. */
function componentHint(parts: HintParts): string | undefined {
  const { type, loaded, doc, docPath } = parts;
  const bare = type.doc === undefined && type.notes === undefined;
  if (loaded === null && doc === null && bare) {
    return 'the type has no component or document in the library (fields only); it does not draw in the app';
  }
  if (loaded?.problem !== undefined) {
    return `the component did not load: ${loaded.problem}; run validate_library on the package`;
  }
  if (docPath !== null && doc === null) {
    return "the type's document is missing from the package; run validate_library";
  }
  return notesHint(parts);
}

/** The top-level keys of the answer of `get_component`: what `select` may name (stage #5441, decision 31). */
export const COMPONENT_KEYS: readonly string[] = [
  'spec',
  'type',
  'name',
  'layer',
  'layerName',
  'description',
  'usage',
  'hasComponent',
  'componentPath',
  'component',
  'size',
  'minSize',
  'problem',
  'docPath',
  'doc',
  'docRef',
  'docExternal',
  'notesPath',
  'notes',
  'notesTooLarge',
  'fields',
  'optionSets',
  'slots',
  'accessibility',
  'examples',
  'code',
  'sources',
  'omitted',
  'hint',
];

/**
 * `get_component`: everything about a library type. It is compact by default: the component JSON,
 * the `code` view and the external examples' JSON come with `include` (`omitted` says what was left
 * out and how many bytes it would add), and a long option list that several fields share comes once
 * in `optionSets` (decisions 21 to 23 of #4074).
 */
export async function getComponent(
  roots: Roots,
  args: ComponentArgs & {
    type: string;
    include?: readonly string[] | undefined;
    /** `false` leaves the document out (it is listed in `omitted`). */
    doc?: boolean | undefined;
    /** What the answer keeps, shaped like the answer (`mcp/select.ts`). */
    select?: unknown;
  },
): Promise<Json> {
  // A bad selection is refused before any file is read.
  const selection =
    args.select === undefined ? undefined : parseSelect(args.select, COMPONENT_KEYS);
  return pickSelected(await componentAnswer(roots, args), selection);
}

async function componentAnswer(
  roots: Roots,
  args: ComponentArgs & {
    type: string;
    include?: readonly string[] | undefined;
    doc?: boolean | undefined;
  },
): Promise<Json> {
  const include = includedParts(args.include);
  const { source, loaded: project } = await openPackage(roots, args);
  const { layerId, layerName, type } = findTypeEntry(source.spec, args.type);
  const loaded = await loadComponent(source, type);
  // `doc` object: the document lives in another repository, with no text in the package.
  const docPath = typeof type.doc === 'string' ? source.resolve(type.doc) : null;
  const packageDoc = docPath === null ? null : await source.read(docPath);
  const external =
    typeof type.doc === 'object'
      ? await externalDocument(roots, source.spec, project, type.doc)
      : null;
  const doc = external ? external.text : packageDoc;
  const { notesPath, notes, notesTooLarge } = await readNotes(source, type);
  const hasExternalExample = (type.examples ?? []).some((e) => e.file !== undefined);
  const examples = await examplesView(source, type, include.has('examples'));
  const code =
    type.code === undefined
      ? undefined
      : await packageCodeView(
          source.spec,
          type.code,
          project === null
            ? null
            : { refs: new Refs(project), files: new LocalFileChecker(roots.workDir) },
          packageSignatureReader(source),
        );
  const hint =
    external?.hint ??
    componentHint({ type, loaded, doc, docPath, notesPath, notes, notesTooLarge });
  const omitted: { part: ComponentPart | 'doc'; bytes: number }[] = [];
  if (args.doc === false && doc !== null)
    omitted.push({ part: 'doc', bytes: jsonBytes(doc) });
  if (loaded?.json !== undefined && !include.has('component'))
    omitted.push({ part: 'component', bytes: jsonBytes(loaded.json) });
  if (code !== undefined && !include.has('code'))
    omitted.push({ part: 'code', bytes: jsonBytes(code) });
  if (hasExternalExample && !include.has('examples')) {
    const withJson = await examplesView(source, type, true);
    omitted.push({ part: 'examples', bytes: jsonBytes(withJson) - jsonBytes(examples) });
  }
  return {
    spec: { id: source.spec.id, name: source.spec.name, version: source.spec.version },
    type: type.id,
    name: type.name,
    layer: layerId,
    layerName,
    ...(type.description === undefined ? {} : { description: type.description }),
    ...(type.usage === undefined ? {} : { usage: type.usage }),
    hasComponent: loaded?.component !== undefined,
    ...(loaded === null
      ? { componentPath: null, ...(include.has('component') ? { component: null } : {}) }
      : {
          componentPath: loaded.path,
          ...(loaded.component
            ? {
                size: sizeView(loaded.component.size),
                minSize: sizeView(loaded.component.minSize),
              }
            : { problem: loaded.problem }),
          ...(include.has('component') ? { component: loaded.json ?? null } : {}),
        }),
    docPath,
    ...(args.doc === false ? {} : { doc }),
    ...(typeof type.doc === 'object' ? { docRef: { ...type.doc } } : {}),
    ...(external ? { docExternal: external.view } : {}),
    ...(notesPath === null
      ? {}
      : { notesPath, notes, ...(notesTooLarge ? { notesTooLarge: true } : {}) }),
    ...fieldsView(type.fields),
    ...slotsField(source.spec, type, loaded?.component),
    ...accessibilityField(source.spec, type),
    examples,
    ...(code === undefined || !include.has('code') ? {} : { code }),
    sources: type.sources ?? [],
    ...(omitted.length === 0 ? {} : { omitted }),
    ...(hint === undefined ? {} : { hint }),
  };
}
