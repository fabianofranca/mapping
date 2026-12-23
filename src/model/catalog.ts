import { hasSlotComponent } from './componentCatalog';
import {
  issueParts,
  modelMessage,
  type IssueLike,
  type ModelMessage,
} from './modelMessage';
import { readPatternFile, type PatternFile } from './patternFile';
import type { SpecPattern } from './specPatterns';
import type {
  ComponentFile,
  FieldValues,
  ResolvedComponentField,
} from './components/componentFormat';
import { attachResolvedComponents, resolvedFields } from './components/nesting';
import {
  type InstantiateOptions,
  type TextMeasurer,
  instantiate,
} from './components/instantiate';
import {
  type Library,
  drawingResourcesOf,
  loadLibrary,
  resolvePath,
} from './components/library';
import { screenFromSource } from './components/origin';
import { parseComponentText } from './components/parseComponent';
import { type FrameNode, baseNode, translate } from './components/scene';
import { renderOrder } from './components/screen';
import { addSampleBlocks, structureContent } from './catalogStructure';
import { fitComponentSize, followedAxes, resolveSizing } from './components/sizing';
import {
  createTokenTables,
  tokenAxes,
  tokenKind,
  MODE_AXIS,
  type TokenSelection,
} from './components/tokens';
import type { FileFormatScope } from './fileFormatScope';
import type { Size } from './geometry';
import { type LibraryFile, type LibraryReport, validateLibrary } from './library';
import {
  defaultValues,
  nodeProbeLibrary,
  withoutNodePrefixMessage,
} from './libraryDrawing';
import { resolveCode } from './codeVariants';
import { repoLink } from './codeLocations';
import { packageSpecNameOf } from './libraryPackage';
import {
  type FieldType,
  type Spec,
  type SpecAnnotationType,
  type SpecDocRef,
  type SpecColumn,
  type SpecField,
  type SpecNotice,
  type SpecRefAccepts,
  type SpecTypeSource,
} from './spec';

// Library catalog (Library stage, B5): the specialization of a package read into memory,
// reorganized for the interface to show (layers, types, property table, code per platform,
// sources, examples) and to draw a type or an example. Pure: it receives the files already read
// (the same format as the validator) and never reads disk or network. Never throws: a broken
// package returns the `report` and whatever could be built.

/** A field ready for the property table. */
export interface CatalogField {
  readonly key: string;
  /** The field's `label` or, without it, the `key`. */
  readonly label: string;
  readonly type: FieldType | 'object';
  readonly required: boolean;
  /** The `enum`'s options. */
  readonly options?: readonly string[];
  readonly default?: string | number;
  readonly description?: string;
  /** The field's or column's notices (v10), in file order; absent without any. */
  readonly notices?: readonly SpecNotice[];
  /** Columns of a `table` field. */
  readonly columns?: readonly CatalogField[];
  /** Inner fields of an `object` field or column (`formatVersion` 35), nested under it. */
  readonly fields?: readonly CatalogField[];
  readonly rowLabel?: string;
  /** What a `ref` field accepts. */
  readonly accepts?: SpecRefAccepts;
}

/** A `variants` case already resolved over the base: the value's symbol (and file). */
export interface CatalogCodeVariantCase {
  /** Value of the variant's field (one of the `options`). */
  readonly value: string;
  readonly symbol: string;
  readonly path?: string;
}

/** The `code`'s `variants` for the interface: the field and the value → symbol table, in `options` order. */
export interface CatalogCodeVariants {
  readonly field: string;
  /** The field's `label` or, without it, the `key`. */
  readonly fieldLabel: string;
  readonly cases: readonly CatalogCodeVariantCase[];
}

/** The type's `code` on one platform. The UI builds the links with the specialization's `repo` (`codeLink`). */
export interface CatalogCode {
  readonly platform: {
    readonly id: string;
    readonly name: string;
    readonly language?: string;
  };
  readonly symbol: string;
  readonly path?: string;
  readonly params?: Readonly<Record<string, string>>;
  readonly values?: Readonly<Record<string, Readonly<Record<string, string | null>>>>;
  readonly notes?: string;
  /** Present with `variants` in the specialization: the rest is the base. */
  readonly variants?: CatalogCodeVariants;
}

/** Elements of an external system that the type corresponds to. */
export interface CatalogSourceGroup {
  readonly system: string;
  readonly items: readonly SpecTypeSource[];
}

/**
 * An example of a type. `values` mode: `values` directly. `system` mode: the node's JSON (`json`,
 * `undefined` if the file was missing or is not JSON) goes through the `origins` declaration.
 */
export interface CatalogExample {
  readonly name: string;
  readonly description?: string;
  readonly mode: 'values' | 'system';
  /** The example's values; for a `table` field, the rows, with `_id` like those of the `preview`. */
  readonly values?: FieldValues;
  readonly system?: string;
  readonly file?: string;
  readonly json?: unknown;
}

/** Document of a type that lives in a repository declared in `docRepos` (nothing is read here). */
export interface CatalogDocExternal {
  /** Id of the `docRepos` entry cited by `doc.repo`. */
  readonly repo: string;
  readonly path: string;
  /** `url` of the declared repository; `null` if the id does not exist in the specialization. */
  readonly repoUrl: string | null;
  /** Link to the file via the repository's `urlTemplate`; `null` without a repository or a valid template. */
  readonly url: string | null;
}

export interface CatalogEntry {
  readonly type: SpecAnnotationType;
  readonly layerId: string;
  readonly component: ComponentFile | null;
  /** Why there is no component (missing or invalid file); absent if the type does not declare `component`. */
  readonly componentProblem?: ModelMessage;
  readonly container: boolean;
  /** Text of the type's `.md`; `null` without `doc` or with the file missing. */
  readonly docText: string | null;
  /** Text of the type's `notes` `.md` (the free section, v38); `null` without `notes` or with the file missing. */
  readonly notesText: string | null;
  /** Object `doc` (v11): the `.md` lives in a `docRepos` repository; `null` in the other cases. */
  readonly docExternal: CatalogDocExternal | null;
  readonly fields: readonly CatalogField[];
  readonly code: readonly CatalogCode[];
  readonly sources: readonly CatalogSourceGroup[];
  readonly examples: readonly CatalogExample[];
  /** The component's `preview` values over the fields' defaults; `null` without a component. */
  readonly previewValues: FieldValues | null;
}

/** A general document of the library (`documents`, v21): the text read from the package or the external reference. */
export interface CatalogDocument {
  readonly id: string;
  readonly name: string;
  /** Text of the package's `.md`; `null` for an external document or with the file missing. */
  readonly docText: string | null;
  /** `{ repo, path }` document: the `.md` lives in a `docRepos` repository; `null` for a package file. */
  readonly docExternal: CatalogDocExternal | null;
  /** The design topics the document speaks about (`formatVersion` 29 and up, decision 13 of #3637); empty without any. */
  readonly topics: readonly string[];
}

/** An example of a file format: its text (`parse` reads it) and the projection that feeds `generate`. */
export interface CatalogFormatExample {
  readonly name: string;
  /** Package path of the example's text. */
  readonly file: string;
  /** Text of the file; `null` when the package does not have it. */
  readonly text: string | null;
  /** Package path of the `.json` projection (an example of a plugin that only has `generate`). */
  readonly input?: string;
  readonly inputText?: string | null;
}

/**
 * A file format the specialization declares (`fileFormats`, v20), with the plugin's text read
 * from the package (`null` when the file is missing). Nothing here runs the plugin.
 */
export interface CatalogFormat {
  readonly id: string;
  readonly name: string;
  readonly extension: string;
  readonly scope: FileFormatScope;
  readonly description?: string;
  /** Package path of the plugin. */
  readonly plugin: string;
  readonly pluginText: string | null;
  readonly examples: readonly CatalogFormatExample[];
}

export interface CatalogLayer {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly entries: readonly CatalogEntry[];
}

/**
 * A screen pattern of the library (stage #3658, decision 13): the entry as written, the pattern file read, the
 * first problem when it does not load and the document's text.
 */
export interface CatalogPattern {
  readonly pattern: SpecPattern;
  /** The pattern file, `null` when it is missing or has a problem (see `problem`). */
  readonly file: PatternFile | null;
  /** The first problem of the file when it does not load; shown on the page. Absent when it loads. */
  readonly problem?: ModelMessage;
  /** The text of the pattern's `doc`; `null` without `doc` or when the cited file is missing from the package. */
  readonly docText: string | null;
}

export interface Catalog {
  readonly spec: Spec | null;
  readonly report: LibraryReport;
  readonly layers: readonly CatalogLayer[];
  /** The library's general documents, in the order of the specialization (v21); empty without any. */
  readonly documents: readonly CatalogDocument[];
  /** The file formats the specialization declares, each with its plugin's and examples' texts; empty without any (before v20). */
  readonly formats: readonly CatalogFormat[];
  /** The screen patterns the specialization lists, in its order; empty without any. */
  readonly patterns: readonly CatalogPattern[];
  /** The engine's library (origins for external-system examples); `null` if it was not built. */
  readonly library: Library | null;
}

/**
 * The rows of a table's `preview` get an `_id` (the playground form edits rows by `_id`); the
 * drawing ignores the `_id`.
 */
function withRowIds(values: FieldValues): FieldValues {
  const out: Record<string, FieldValues[string]> = {};
  for (const [key, value] of Object.entries(values)) {
    out[key] = Array.isArray(value)
      ? value.map((row, i) => ({ _id: `preview-${i + 1}`, ...row }))
      : value;
  }
  return out;
}

/** The `notices` key of a catalog field: absent without any notice. */
function noticesOf(notices: readonly SpecNotice[] | undefined) {
  return notices === undefined || notices.length === 0 ? {} : { notices };
}

function fieldOf(field: SpecField | SpecColumn): CatalogField {
  const base = {
    key: field.key,
    label: field.label ?? field.key,
    type: field.type,
    required: field.required === true,
    ...(field.description === undefined ? {} : { description: field.description }),
    ...noticesOf(field.notices),
  };
  switch (field.type) {
    case 'enum':
      return {
        ...base,
        options: field.options,
        ...(field.default === undefined ? {} : { default: field.default }),
      };
    case 'table':
      return {
        ...base,
        columns: field.columns.map(fieldOf),
        ...(field.rowLabel === undefined ? {} : { rowLabel: field.rowLabel }),
      };
    case 'object':
      return { ...base, fields: field.fields.map(fieldOf) };
    case 'ref':
      return { ...base, accepts: field.accepts };
    default:
      return {
        ...base,
        ...(field.default === undefined ? {} : { default: field.default }),
      };
  }
}

/** The `code`'s `variants` for the Catalog table; `undefined` without `variants` or without an `enum` field. */
function variantsOf(
  type: SpecAnnotationType,
  code: NonNullable<SpecAnnotationType['code']>[string],
): CatalogCodeVariants | undefined {
  const { variants } = code;
  if (variants === undefined) return undefined;
  const field = type.fields.find((f) => f.key === variants.field);
  if (field?.type !== 'enum') return undefined;
  const cases = field.options.flatMap((value) => {
    if (!Object.hasOwn(variants.cases, value)) return [];
    const resolved = resolveCode(code, { [field.key]: value }, type.fields);
    return [
      {
        value,
        symbol: resolved.symbol,
        ...(resolved.path === undefined ? {} : { path: resolved.path }),
      },
    ];
  });
  return { field: field.key, fieldLabel: field.label ?? field.key, cases };
}

function codeOf(spec: Spec, type: SpecAnnotationType): CatalogCode[] {
  const platforms = new Map((spec.platforms ?? []).map((p) => [p.id, p]));
  const out: CatalogCode[] = [];
  for (const [id, code] of Object.entries(type.code ?? {})) {
    const platform = platforms.get(id);
    const variants = variantsOf(type, code);
    out.push({
      platform: {
        id,
        name: platform?.name ?? id,
        ...(platform?.language === undefined ? {} : { language: platform.language }),
      },
      symbol: code.symbol,
      ...(code.path === undefined ? {} : { path: code.path }),
      ...(code.params === undefined ? {} : { params: code.params }),
      ...(code.values === undefined ? {} : { values: code.values }),
      ...(code.notes === undefined ? {} : { notes: code.notes }),
      ...(variants === undefined ? {} : { variants }),
    });
  }
  return out;
}

function docExternalOf(
  spec: Spec,
  doc: string | SpecDocRef | undefined,
): CatalogDocExternal | null {
  if (doc === undefined || typeof doc === 'string') return null;
  const repo = spec.docRepos?.find((r) => r.id === doc.repo);
  return {
    repo: doc.repo,
    path: doc.path,
    repoUrl: repo?.url ?? null,
    url: repoLink(repo, doc.path),
  };
}

function sourcesOf(type: SpecAnnotationType): CatalogSourceGroup[] {
  const groups = new Map<string, SpecTypeSource[]>();
  for (const source of type.sources ?? []) {
    const list = groups.get(source.system) ?? [];
    list.push(source);
    groups.set(source.system, list);
  }
  return [...groups].map(([system, items]) => ({ system, items }));
}

function parseJsonOrUndefined(text: string | undefined): unknown {
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Path of the specialization file inside the package. */
function locateSpecPath(texts: ReadonlyMap<string, unknown>, spec: Spec): string {
  const root = packageSpecNameOf(texts, spec.id);
  if (texts.has(root)) return root;
  for (const [path, text] of texts) {
    if (!path.toLowerCase().endsWith('.json') || typeof text !== 'string') continue;
    const json = parseJsonOrUndefined(text);
    if (typeof json !== 'object' || json === null) continue;
    if (
      Reflect.get(json, 'id') === spec.id &&
      /^mapp(ing|eador)-spec$/.test(String(Reflect.get(json, 'format')))
    ) {
      return path;
    }
  }
  return root;
}

/** What `buildCatalog` can be asked. */
export interface BuildCatalogOptions {
  /**
   * Run the level-3 drawing proofs (the default). With `false` the build validates up to level 2
   * (`report.summary.level` 2) and builds everything else as usual: the proofs, the bulk of the
   * cost on a library with many examples, run afterwards through `libraryProofSteps`.
   */
  readonly proofs?: boolean;
}

/**
 * Builds the package catalog (validation at all three levels included, unless `proofs: false`).
 * Never throws.
 */
export function buildCatalog(
  files: readonly LibraryFile[],
  options: BuildCatalogOptions = {},
): Catalog {
  const report = validateLibrary({ files, level: options.proofs === false ? 2 : 3 });
  const spec = report.spec ?? null;
  if (spec === null)
    return {
      spec: null,
      report,
      layers: [],
      documents: [],
      formats: [],
      patterns: [],
      library: null,
    };

  const texts = new Map<string, string>();
  for (const file of files) if (file.text !== undefined) texts.set(file.path, file.text);
  const specPath = locateSpecPath(texts, spec);
  const resolve = (ref: string): string => resolvePath(specPath, ref);

  const library = ((): Library | null => {
    try {
      const textFiles = [...texts]
        .filter(([path]) => path.toLowerCase().endsWith('.json'))
        .sort(([a], [b]) => Number(b === specPath) - Number(a === specPath))
        .map(([path, text]) => ({ path, text }));
      return loadLibrary(textFiles);
    } catch {
      return null;
    }
  })();

  // Gallery and Playground draw with the tokens (default mode) and the specialization's icons,
  // like the canvas; without this the text comes out black on gray and every icon is unknown.
  const tokenTables = createTokenTables(library?.tokens, {});
  const resolvedTokens = tokenTables.get(undefined);
  const resources = drawingResourcesOf(library);
  const themed = (parsed: ComponentFile): ComponentFile => ({
    ...parsed,
    resolvedTokens,
    tokenTables,
    ...resources,
  });

  const built: CatalogLayer[] = spec.layers.map((layer) => ({
    id: layer.id,
    name: layer.name,
    color: layer.color,
    entries: layer.annotationTypes.map((type): CatalogEntry => {
      let component: ComponentFile | null = null;
      let componentProblem: ModelMessage | undefined;
      if (type.component !== undefined) {
        const path = resolve(type.component);
        const text = texts.get(path);
        if (text === undefined) {
          componentProblem = modelMessage(
            'catalog.fileMissing',
            { path },
            `missing file (${path})`,
          );
        } else {
          const parsed = parseComponentText(text);
          if (parsed.ok) component = themed(parsed.component);
          else componentProblem = parseProblem(parsed.issues[0]);
        }
      }
      const examples = (type.examples ?? []).map((example): CatalogExample => {
        const base = {
          name: example.name,
          ...(example.description === undefined
            ? {}
            : { description: example.description }),
        };
        if (example.system !== undefined) {
          return {
            ...base,
            mode: 'system',
            system: example.system,
            ...(example.file === undefined
              ? {}
              : {
                  file: example.file,
                  json: parseJsonOrUndefined(texts.get(resolve(example.file))),
                }),
          };
        }
        return { ...base, mode: 'values', values: withRowIds(example.values ?? {}) };
      });
      return {
        type,
        layerId: layer.id,
        component,
        ...(componentProblem === undefined ? {} : { componentProblem }),
        container: component !== null && hasSlotComponent(component),
        docText:
          typeof type.doc === 'string' ? (texts.get(resolve(type.doc)) ?? null) : null,
        notesText:
          type.notes === undefined ? null : (texts.get(resolve(type.notes)) ?? null),
        docExternal: docExternalOf(spec, type.doc),
        fields: type.fields.map(fieldOf),
        code: codeOf(spec, type),
        sources: sourcesOf(type),
        examples,
        previewValues:
          component === null
            ? null
            : withRowIds({ ...defaultValues(type), ...(component.preview ?? {}) }),
      };
    }),
  }));
  const documents = (spec.documents ?? []).map((document): CatalogDocument => ({
    id: document.id,
    name: document.name,
    docText:
      typeof document.doc === 'string'
        ? (texts.get(resolve(document.doc)) ?? null)
        : null,
    docExternal: docExternalOf(spec, document.doc),
    topics: document.topics ?? [],
  }));
  const formats = formatsOf(spec, texts, resolve);
  return {
    spec,
    report,
    layers: withResolvedComponents(built),
    documents,
    formats,
    patterns: patternsOf(spec, texts, resolve),
    library,
  };
}

/** One pattern: its file read (or the first problem) and its document's text. */
function patternOf(
  pattern: SpecPattern,
  texts: ReadonlyMap<string, string>,
  resolve: (ref: string) => string,
): CatalogPattern {
  const path = resolve(pattern.file);
  const text = texts.get(path);
  const docText =
    pattern.doc === undefined ? null : (texts.get(resolve(pattern.doc)) ?? null);
  if (text === undefined) {
    const problem = modelMessage(
      'catalog.fileMissing',
      { path },
      `missing file (${path})`,
    );
    return { pattern, file: null, problem, docText };
  }
  const read = readPatternFile(text);
  if (read.file !== null) return { pattern, file: read.file, docText };
  return { pattern, file: null, problem: parseProblem(read.problems[0]), docText };
}

/** The specialization's patterns, in its order; a broken file never hides the others. */
function patternsOf(
  spec: Spec,
  texts: ReadonlyMap<string, string>,
  resolve: (ref: string) => string,
): CatalogPattern[] {
  return (spec.patterns ?? []).map((pattern) => patternOf(pattern, texts, resolve));
}

/** The declared file formats with the texts of their plugin and examples, read from the package files. */
function formatsOf(
  spec: Spec,
  texts: ReadonlyMap<string, string>,
  resolve: (ref: string) => string,
): CatalogFormat[] {
  return (spec.fileFormats ?? []).map((format): CatalogFormat => ({
    id: format.id,
    name: format.name,
    extension: format.extension,
    scope: format.scope ?? 'project',
    ...(format.description === undefined ? {} : { description: format.description }),
    plugin: resolve(format.plugin),
    pluginText: texts.get(resolve(format.plugin)) ?? null,
    examples: (format.examples ?? []).map((example): CatalogFormatExample => ({
      name: example.name,
      file: resolve(example.file),
      text: texts.get(resolve(example.file)) ?? null,
      ...(example.input === undefined
        ? {}
        : {
            input: resolve(example.input),
            inputText: texts.get(resolve(example.input)) ?? null,
          }),
    })),
  }));
}

/**
 * The layers with each component carrying the inner components its `component` nodes draw
 * (`resolvedComponents`, decision 8 of #2093); the Gallery and the Playground draw composed components.
 */
function withResolvedComponents(layers: CatalogLayer[]): CatalogLayer[] {
  const components = new Map<string, ComponentFile>();
  const fields = new Map<string, ResolvedComponentField[]>();
  for (const layer of layers)
    for (const entry of layer.entries) {
      if (entry.component === null) continue;
      components.set(entry.type.id, entry.component);
      fields.set(entry.type.id, resolvedFields(entry.type.fields));
    }
  const attached = attachResolvedComponents(components, (id) => fields.get(id));
  return layers.map((layer) => ({
    ...layer,
    entries: layer.entries.map((entry) =>
      entry.component === null
        ? entry
        : { ...entry, component: attached.get(entry.type.id) ?? entry.component },
    ),
  }));
}

/** The entry of type `typeId` (in any layer), or `undefined`. */
export function findEntry(catalog: Catalog, typeId: string): CatalogEntry | undefined {
  let byId = entryIndexes.get(catalog);
  if (byId === undefined) {
    byId = new Map();
    for (const layer of catalog.layers) {
      for (const entry of layer.entries) {
        if (!byId.has(entry.type.id)) byId.set(entry.type.id, entry);
      }
    }
    entryIndexes.set(catalog, byId);
  }
  return byId.get(typeId);
}

/** The problem of a component that failed to parse: the parser's first error, with a translatable reason. */
function parseProblem(issue: IssueLike | undefined): ModelMessage {
  if (issue === undefined) {
    return modelMessage('catalog.invalidComponent', {}, 'invalid component');
  }
  const { at, reason, reasonParam, detail } = issueParts(issue);
  return modelMessage(
    'catalog.invalidProblem',
    { at, ...reasonParam },
    `${at}${reason}`,
    detail,
  );
}

/** Entries by type id, once per catalog (the catalog is immutable). */
const entryIndexes = new WeakMap<Catalog, Map<string, CatalogEntry>>();

// ---------------------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------------------

export interface CatalogDrawing {
  readonly root: FrameNode;
  readonly warnings: readonly ModelMessage[];
}

/**
 * Playground range: from `minSize` (or 1×1) to `maxScale` times the `size` (2 by default: the Gallery, the style
 * previews and the library audit; the Playground passes 4, decision 52 of #5789).
 */
export function playgroundSizeRange(
  component: ComponentFile,
  maxScale = 2,
): {
  min: Size;
  max: Size;
} {
  const min = {
    width: component.minSize?.width ?? 1,
    height: component.minSize?.height ?? 1,
  };
  return {
    min,
    max: {
      width: Math.max(min.width, component.size.width * maxScale),
      height: Math.max(min.height, component.size.height * maxScale),
    },
  };
}

/** Clamps `size` (rounded) to the playground range. */
export function clampPlaygroundSize(
  component: ComponentFile,
  size: Size,
  maxScale?: number,
): Size {
  const { min, max } = playgroundSizeRange(component, maxScale);
  const clamp = (v: number, lo: number, hi: number): number =>
    Math.min(hi, Math.max(lo, Math.round(Number.isFinite(v) ? v : lo)));
  return {
    width: clamp(size.width, min.width, max.width),
    height: clamp(size.height, min.height, max.height),
  };
}

/** The engine's inputs that come from a space, as `drawOptions` gives them. */
export type InstanceOptions = Omit<InstantiateOptions, 'measure' | 'slotContent'>;

export interface Axes {
  readonly width: boolean;
  readonly height: boolean;
}

/**
 * Axes on which the component's `sizing` follows the content: `hug` (literal, or what the
 * expression evaluated with `values` says) or px given by an expression. Without `values`, only
 * the literal counts.
 */
export function hugAxes(component: ComponentFile, values: FieldValues = {}): Axes {
  const followed = followedAxes(resolveSizing(component, values));
  return { width: followed.width, height: followed.height };
}

/** Like `hugAxes`, for the catalog entry: the type's default values under the `values`. */
export function entryHugAxes(
  entry: CatalogEntry,
  values: FieldValues,
  mode?: CatalogMode,
): Axes {
  if (entry.component === null) return { width: false, height: false };
  return hugAxes(componentInMode(entry.component, mode), {
    ...defaultValues(entry.type),
    ...values,
  });
}

/**
 * Drawing size that respects the `sizing`: on the `auto` axes (default: those where the
 * `sizing` evaluated with `values` says `hug` or px by expression) the size is the content's,
 * measured with `values`, or the expression's px; on the others the `base` stays (default: the
 * `size`). All clamped to the playground range. Without a component: 1×1.
 */
export function fittedSize(
  entry: CatalogEntry,
  values: FieldValues,
  measure: TextMeasurer,
  options: {
    readonly base?: Size;
    readonly auto?: Partial<Axes>;
    /** The library's drawing mode (absent = its default); the tokens can change the content's size. */
    readonly mode?: CatalogMode;
    /** The top of the range, as a multiple of the component's size (`playgroundSizeRange`). */
    readonly maxScale?: number;
    /** What the space gives the engine besides the values (`drawOptions`). */
    readonly instance?: InstanceOptions;
  } = {},
): Size {
  if (entry.component === null) return { width: 1, height: 1 };
  const component = componentInMode(entry.component, options.mode);
  const base = options.base ?? component.size;
  const all = { ...defaultValues(entry.type), ...values };
  const clamp = (size: Size) => clampPlaygroundSize(component, size, options.maxScale);
  try {
    const fitOptions = {
      base,
      ...(options.auto === undefined ? {} : { auto: options.auto }),
    };
    // The sample blocks of an empty layout container enlarge what hugs it.
    const content = structureContent(
      component,
      all,
      { x: 0, y: 0, ...base },
      measure,
      options.auto,
    );
    const fit = fitComponentSize(
      component,
      all,
      {
        ...options.instance,
        measure,
        ...(content === undefined ? {} : { slotContent: content }),
      },
      fitOptions,
    );
    return clamp(fit ?? base);
  } catch {
    return clamp(base);
  }
}

// ---------------------------------------------------------------------------------------
// The drawing mode (decision 16 of stage #3300)
// ---------------------------------------------------------------------------------------

/** The entries of the library's `mode` token axis, the default (first) one first; empty without one. */
export function catalogModes(catalog: Catalog): readonly string[] {
  return tokenAxes(catalog.library?.tokens).get(MODE_AXIS) ?? [];
}

const surfaceTables = new WeakMap<Catalog, ReturnType<typeof createTokenTables>>();

/**
 * The color the library paints its surface with in `mode` (the default mode when absent): the
 * resolved `surface` token, else `background`; nothing when the library has neither as a color.
 * The Catalog frames use it, so a preview never sits on the app theme's background.
 */
export function catalogSurface(
  catalog: Catalog,
  mode: CatalogMode | undefined,
): string | undefined {
  const tokens = catalog.library?.tokens;
  if (tokens === undefined) return undefined;
  let tables = surfaceTables.get(catalog);
  if (tables === undefined) {
    tables = createTokenTables(tokens, {});
    surfaceTables.set(catalog, tables);
  }
  const table = tables.get(selectionOfMode(mode));
  for (const name of ['surface', 'background']) {
    const value = table[name];
    if (typeof value !== 'string') continue;
    const color = value.trim();
    if (tokenKind(color) === 'color' && !/^(none|transparent)$/i.test(color))
      return color;
  }
  return undefined;
}

/**
 * The drawing mode the Catalog's functions take: an entry of the `mode` axis (a string, as the app passes it) or
 * a selection `{ <axis>: <entry> }` over any token axis of the library (decision 19 of stage #3588).
 */
export type CatalogMode = string | TokenSelection;

/** The token selection a drawing mode stands for; `undefined` = the default entry of every axis. */
function selectionOfMode(mode: CatalogMode | undefined): TokenSelection | undefined {
  return typeof mode === 'string' ? { [MODE_AXIS]: mode } : mode;
}

/** A key of a selection, the same whatever the order of its axes. */
function selectionKeyOf(selection: TokenSelection): string {
  return Object.entries(selection)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([axis, entry]) => `${axis}\0${entry}`)
    .join('\n');
}

const modeComponents = new WeakMap<ComponentFile, Map<string, ComponentFile>>();

/** The component with the tokens of `mode`; the same object while the selection is the same. */
function componentInMode(
  component: ComponentFile,
  mode: CatalogMode | undefined,
): ComponentFile {
  const tables = component.tokenTables;
  const selection = selectionOfMode(mode);
  if (selection === undefined || tables === undefined) return component;
  let byMode = modeComponents.get(component);
  if (byMode === undefined) {
    byMode = new Map();
    modeComponents.set(component, byMode);
  }
  const key = selectionKeyOf(selection);
  let themed = byMode.get(key);
  if (themed === undefined) {
    themed = { ...component, resolvedTokens: tables.get(selection) };
    byMode.set(key, themed);
  }
  return themed;
}

/**
 * Draws the entry's component with `values` at the given size (default: the component's `size`),
 * in the library's `mode` (absent = its default mode). `null` without a component. With
 * `structure: false` an empty layout container gets no sample blocks (the caller draws its real
 * children, as an example from an external system does).
 */
export function drawEntry(
  entry: CatalogEntry,
  values: FieldValues,
  measure: TextMeasurer,
  size?: Size,
  mode?: CatalogMode,
  options: {
    readonly structure?: boolean;
    readonly instance?: InstanceOptions;
  } = {},
): CatalogDrawing | null {
  if (entry.component === null) return null;
  const component = componentInMode(entry.component, mode);
  const box = { x: 0, y: 0, ...(size ?? component.size) };
  const all = { ...defaultValues(entry.type), ...values };
  const content =
    options.structure === false
      ? undefined
      : structureContent(component, all, box, measure);
  const drawn = instantiate(component, all, box, {
    ...options.instance,
    measure,
    ...(content === undefined ? {} : { slotContent: content }),
  });
  const root =
    content === undefined
      ? drawn.root
      : addSampleBlocks(drawn.root, component, all, content);
  return { root, warnings: drawn.messages };
}

/**
 * Draws an example of the entry (`example` absent = the component's `preview`). `values` mode:
 * instantiates the component; `system` mode: passes the node's JSON through the `origins`
 * declaration and draws the resulting tree (the `size` does not apply: the size comes from the
 * node). `null` when there is nothing to draw (component, file or origin missing); never throws.
 */
export function exampleDrawing(
  catalog: Catalog,
  entry: CatalogEntry,
  example: CatalogExample | undefined,
  measure: TextMeasurer,
  size?: Size,
  mode?: CatalogMode,
): CatalogDrawing | null {
  try {
    if (example === undefined) {
      const values = entry.previewValues ?? {};
      return drawEntry(
        entry,
        values,
        measure,
        size ?? fittedSize(entry, values, measure, mode === undefined ? {} : { mode }),
        mode,
      );
    }
    if (example.mode === 'values') {
      const values = example.values ?? {};
      return drawEntry(
        entry,
        values,
        measure,
        size ?? fittedSize(entry, values, measure, mode === undefined ? {} : { mode }),
        mode,
      );
    }
    return systemDrawing(catalog, example, measure, mode);
  } catch {
    return null;
  }
}

function systemDrawing(
  catalog: Catalog,
  example: CatalogExample,
  measure: TextMeasurer,
  mode?: CatalogMode,
): CatalogDrawing | null {
  const origin = catalog.library?.origins.find((o) => o.system === example.system);
  if (catalog.library === null || origin === undefined || example.json === undefined) {
    return null;
  }
  const result = screenFromSource(
    nodeProbeLibrary(catalog.library, origin),
    { node: example.json },
    { system: origin.system, measure, container: 'none' },
  );
  const warnings: ModelMessage[] = result.messages.map(withoutNodePrefixMessage);
  if (result.error !== undefined) {
    return null;
  }
  const instances = result.screen === undefined ? [] : renderOrder(result.screen);
  const first = instances.find((i) => i.parentId === undefined);
  if (first === undefined) return null;
  const children: FrameNode[] = [];
  for (const instance of instances) {
    const entry = findEntry(catalog, instance.typeId);
    if (entry === undefined) {
      warnings.push(
        modelMessage(
          'catalog.typeOutside',
          { typeId: instance.typeId },
          `type "${instance.typeId}" is outside the specialization`,
        ),
      );
      continue;
    }
    const drawn = drawEntry(
      entry,
      instance.values,
      measure,
      { width: instance.box.width, height: instance.box.height },
      mode,
      { structure: false },
    );
    if (drawn === null) {
      warnings.push(
        modelMessage(
          'catalog.typeNoComponent',
          { typeId: instance.typeId },
          `type "${instance.typeId}" has no component`,
        ),
      );
      continue;
    }
    warnings.push(...drawn.warnings);
    children.push({
      ...drawn.root,
      transform: translate(instance.box.x - first.box.x, instance.box.y - first.box.y),
    });
  }
  const root: FrameNode = {
    ...baseNode({
      id: 'example',
      name: example.name,
      width: first.box.width,
      height: first.box.height,
    }),
    type: 'frame',
    clip: false,
    cornerRadius: 0,
    children,
  };
  return { root, warnings };
}
