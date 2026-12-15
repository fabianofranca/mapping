/**
 * Component engine (Library stage): the library, read from files. The specialization
 * (`mapping-spec`) points, in each annotation type, to the component file (`component`, path
 * relative to the specialization file); each component is validated by `parseComponent`.
 *
 * The sources of the files (embedded examples, `<input type="file" multiple>`, folder via
 * `showDirectoryPicker`) become the same `{ path, text }` list before reaching here.
 */
import type { ComponentFile, FieldValue, InlineFormat } from './componentFormat';
import { attachResolvedComponents, resolvedFields } from './nesting';
import { componentSlots } from './slots';
import {
  type FieldSource,
  type Origin,
  type OriginProblem,
  type TypeSource,
  originProblemText,
  parseFieldSources,
  parseOrigins,
  parsePath,
  parseTypeSources,
} from './origin';
import type { FileFormatScope } from '../fileFormatScope';
import { parseIconsFile, type IconSet } from './icons';
import { parseComponent } from './parseComponent';
import {
  createTokenTables,
  type HostFonts,
  type SpecTokens,
  type TokenSelection,
} from './tokens';
import type { ContainerClassSet } from './container';
import { isRecord } from '../isRecord';
import { isIconValue } from '../specStyles';
import { fieldDefaults } from '../fieldDefaults';

import { isImagePath } from './imagePath';

export { IMAGE_EXTENSIONS, isImagePath } from './imagePath';

export interface TextFile {
  /** Path relative to the chosen root, with `/`. */
  readonly path: string;
  /** Content of the `.json` files and of the `.js` plugins (absent in binary files). */
  readonly text?: string;
  /**
   * Bytes of the font files (`.ttf`, `.otf`, `.woff`, `.woff2`) and of the image files (`.png`,
   * `.jpg`, `.jpeg`, `.webp`; `Library.images`).
   */
  readonly bytes?: ArrayBuffer | Uint8Array;
}

/** Extensions read as bytes (design system fonts). */
export const FONT_EXTENSIONS = ['.ttf', '.otf', '.woff', '.woff2'] as const;

export function isFontPath(path: string): boolean {
  const lower = path.toLowerCase();
  return FONT_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** Font declared in the specialization (`fonts`), with the bytes when the file came along. */
export interface LoadedFont {
  readonly family: string;
  /** CSS weight: `"400"`, `"500"` or a variable-font range, `"100 900"`. */
  readonly weight: string;
  readonly style: 'normal' | 'italic';
  /** Resolved path, relative to the root. */
  readonly path: string;
  readonly bytes?: ArrayBuffer;
}

export type FieldType =
  | 'string'
  | 'number'
  | 'date'
  | 'enum'
  | 'color'
  | 'icon'
  | 'person'
  | 'tagSet'
  | 'table'
  | 'ref'
  | 'object';

export interface FieldDef {
  readonly key: string;
  readonly label: string;
  readonly type: FieldType;
  readonly required: boolean;
  readonly options?: readonly string[];
  readonly default?: FieldValue;
  /** The inner fields of an `object` field. */
  readonly fields?: readonly FieldDef[];
  readonly description?: string;
  /** A `string` field whose text holds mentions (stage #4149, `mentions: true`). */
  readonly mentions?: true;
  /** Origins of the field (`sources`); in an executable origin the `path` is the path inside `props`. */
  readonly sources: readonly FieldSource[];
}

export interface TypeDef {
  readonly id: string;
  readonly name: string;
  readonly layerId: string;
  readonly layerName: string;
  readonly layerColor: string;
  readonly labelField?: string;
  readonly fields: readonly FieldDef[];
  /** Path of the component file, as it is in the specialization. */
  readonly componentPath?: string;
  /** The loaded component (absent when the file was missing or invalid). */
  readonly component?: ComponentFile;
  /** Elements of external systems the type corresponds to (`sources`). */
  readonly sources: readonly TypeSource[];
}

/** A file format the specialization declares (`fileFormats`), read without validating (stage #2059, VF1). */
export interface LibraryFileFormat {
  readonly id: string;
  readonly name: string;
  readonly extension: string;
  readonly scope: FileFormatScope;
  /** Path of the plugin resolved in the package (relative to the root). */
  readonly plugin: string;
  /**
   * The plugin's `.js` text, or `null` when the file did not come with the library: only a loader that passes the
   * `.js` files (`loadLibraryFromUrl`) fills it.
   */
  readonly pluginText: string | null;
}

export interface Library {
  readonly specId: string;
  readonly specName: string;
  readonly specPath: string;
  readonly types: readonly TypeDef[];
  /** Fonts declared by the specialization (`fonts`), with bytes when the file exists. */
  readonly fonts: readonly LoadedFont[];
  /** Package image files that came with their bytes, by path relative to the root (no decoding here). */
  readonly images?: ReadonlyMap<string, Uint8Array>;
  /** Declared executable origins (`origins`): how to read an external JSON as a screen. */
  readonly origins: readonly Origin[];
  /** The file formats of the specialization (`fileFormats`) with the plugin text, read without validating. */
  readonly fileFormats: readonly LibraryFileFormat[];
  /**
   * The container class sets of the specialization (`containerClasses`), read leniently: a malformed set is skipped
   * (the library validator reports it). `layoutScreen` resolves a screen's classes against these.
   */
  readonly containerClasses?: readonly ContainerClassSet[];
  /** The specialization's JSON as read (the model validates it with `parseSpec` when it needs the `Spec`). */
  readonly specJson: unknown;
  /** `tokens` of the specialization (read without validating; the library validator checks them). */
  readonly tokens?: SpecTokens;
  /** The specialization's icon set (`icons`), when the file exists and is valid. */
  readonly icons?: IconSet;
  /** The specialization's inline text formats (`inlineFormats`), read leniently; the `markup` run items read them. */
  readonly inlineFormats?: readonly InlineFormat[];
  /** What did not load: missing file, invalid component, type without a component. */
  readonly problems: readonly string[];
}

function parseJson(file: TextFile): unknown {
  try {
    return JSON.parse(file.text ?? '');
  } catch (error) {
    throw new Error(
      `${file.path}: invalid JSON (${error instanceof Error ? error.message : String(error)})`,
      { cause: error },
    );
  }
}

/**
 * Resolves `ref` relative to the directory of `from` (`a/b/spec.json` + `components/x.json` →
 * `a/b/components/x.json`). Returns `undefined` when a `..` leaves the library root.
 */
export function resolvePathChecked(from: string, ref: string): string | undefined {
  const dir = from.includes('/') ? from.slice(0, from.lastIndexOf('/') + 1) : '';
  const parts: string[] = [];
  for (const part of `${dir}${ref}`.split('/')) {
    if (part === '' || part === '.') continue;
    if (part !== '..') parts.push(part);
    else if (parts.pop() === undefined) return undefined;
  }
  return parts.join('/');
}

/**
 * Like `resolvePathChecked`, but a `..` that leaves the root is discarded. Whoever validates the
 * library (`loadLibrary`) uses the checked version and records the problem.
 */
export function resolvePath(from: string, ref: string): string {
  const dir = from.includes('/') ? from.slice(0, from.lastIndexOf('/') + 1) : '';
  const parts: string[] = [];
  for (const part of `${dir}${ref}`.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

type PathResolver = (from: string, ref: string) => string | undefined;

/** Options of `loadLibrary`. */
export interface LoadLibraryOptions {
  /**
   * A `..` that leaves the root is discarded instead of becoming a problem (`resolvePath`). Only for
   * whoever loads by URL, where `../` is relative to the specialization's URL and not the library's.
   */
  readonly allowOutside?: boolean;
}

const outsideLibrary = (ref: string): string => `path outside the library: ${ref}`;

/** The inner fields of an `object` field. */
function readInnerFields(
  raw: unknown,
  path: string,
  problems: string[],
  systems: ReadonlySet<string>,
): FieldDef[] {
  const list = Array.isArray(raw) ? raw : [];
  return list
    .map((f, fi) => readField(f, `${path}.fields[${fi}]`, problems, systems))
    .filter((f): f is FieldDef => f !== undefined);
}

/** `mentions: true` of a `string` field (the other types ignore it; the spec validator reports it). */
function mentionsOf(raw: Record<string, unknown>, type: FieldType): { mentions?: true } {
  return type === 'string' && raw.mentions === true ? { mentions: true } : {};
}

/** The problems of a source's `values`: an `enum` targets its options, an `icon` icon names; no other type has them. */
function sourceValueProblems(
  at: string,
  field: { readonly type: FieldType; readonly options: readonly string[] | undefined },
  values: Readonly<Record<string, string>>,
): string[] {
  if (field.type !== 'enum' && field.type !== 'icon') {
    return [`${at}.values: only valid on an enum field`];
  }
  return Object.entries(values).flatMap(([from, to]) => {
    if (field.type === 'icon') {
      return isIconValue(to)
        ? []
        : [`${at}.values.${from}: target is not an icon name: ${to}`];
    }
    return field.options?.includes(to)
      ? []
      : [`${at}.values.${from}: target outside options: ${to}`];
  });
}

function readField(
  raw: unknown,
  path: string,
  problems: string[],
  systems: ReadonlySet<string>,
): FieldDef | undefined {
  if (!isRecord(raw) || typeof raw.key !== 'string' || typeof raw.type !== 'string') {
    problems.push(`${path}: field without key/type`);
    return undefined;
  }
  const type = raw.type as FieldType;
  const def = raw.default;
  const options = Array.isArray(raw.options)
    ? raw.options.filter((o): o is string => typeof o === 'string')
    : undefined;
  const sourceProblems: OriginProblem[] = [];
  const sources = parseFieldSources(raw.sources, `${path}.sources`, sourceProblems);
  problems.push(...sourceProblems.map(originProblemText));
  sources.forEach((source, index) => {
    const at = `${path}.sources[${index}]`;
    if (source.values) {
      problems.push(...sourceValueProblems(at, { type, options }, source.values));
    }
    // In an executable origin the `path` is the path inside `props` (without `[*]`) and is required.
    if (systems.has(source.system)) {
      if (source.path === undefined) {
        problems.push(`${at}.path: required in a system declared in origins`);
      } else {
        const parsed = parsePath(source.path);
        if (!parsed.ok || parsed.segments.includes(null)) {
          problems.push(`${at}.path: invalid path "${source.path}"`);
        }
      }
    }
  });
  return {
    key: raw.key,
    label: typeof raw.label === 'string' ? raw.label : raw.key,
    type,
    required: raw.required === true,
    options,
    default: typeof def === 'string' || typeof def === 'number' ? def : undefined,
    fields:
      type === 'object'
        ? readInnerFields(raw.fields, path, problems, systems)
        : undefined,
    description: typeof raw.description === 'string' ? raw.description : undefined,
    ...mentionsOf(raw, type),
    sources,
  };
}

/** Checks the `slot` of the type's origins against the component's slot. */
function checkTypeSources(
  id: string,
  sources: readonly TypeSource[],
  component: ComponentFile | undefined,
  problems: string[],
): void {
  if (!component) return;
  const slots = componentSlots(component);
  sources.forEach((source, index) => {
    if (source.slot === undefined) return;
    const at = `${id}.sources[${index}].slot`;
    if (slots.length === 0) problems.push(`${at}: the component has no slot`);
    else if (!slots.some((slot) => slot.name === source.slot)) {
      const names = slots.map((slot) => `"${slot.name ?? ''}"`).join(', ');
      problems.push(`${at}: the component's slot is ${names}, not "${source.slot}"`);
    }
  });
}

/** The type's component: a file outside the library, missing or invalid becomes a problem. */
function loadComponent(
  typeId: string,
  componentPath: string,
  specPath: string,
  parsed: ReadonlyMap<string, unknown>,
  problems: string[],
  resolve: PathResolver,
): ComponentFile | undefined {
  const full = resolve(specPath, componentPath);
  if (full === undefined) {
    problems.push(`${typeId}: ${outsideLibrary(componentPath)}`);
    return undefined;
  }
  const json = parsed.get(full);
  if (json === undefined) {
    problems.push(`${typeId}: component file not found: ${full}`);
    return undefined;
  }
  const result = parseComponent(json);
  if (result.ok) return result.component;
  for (const issue of result.issues)
    problems.push(`${full}: ${issue.path ? `${issue.path}: ` : ''}${issue.message}`);
  return undefined;
}

/** The `scrim` of each screen root must be a type of the library. */
function checkScrims(
  origins: readonly Origin[],
  typeIds: ReadonlySet<string>,
  problems: string[],
): void {
  origins.forEach((origin, oi) => {
    origin.screen.roots.forEach((root, ri) => {
      if (root.scrim !== undefined && !typeIds.has(root.scrim)) {
        problems.push(
          `origins[${oi}].screen.roots[${ri}].scrim: nonexistent type: ${root.scrim}`,
        );
      }
    });
  });
}

/**
 * Builds the library from the files. Finds the specialization (the file with
 * `"format": "mapping-spec"`; if there is more than one, uses the first and warns) and loads each
 * referenced component. Throws only when there is no specialization.
 */
export function loadLibrary(
  files: readonly TextFile[],
  options: LoadLibraryOptions = {},
): Library {
  const resolve = options.allowOutside ? resolvePath : resolvePathChecked;
  const problems: string[] = [];
  const parsed = new Map<string, unknown>();
  for (const file of files) {
    if (!file.path.toLowerCase().endsWith('.json')) continue;
    try {
      parsed.set(file.path, parseJson(file));
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
    }
  }
  const specs = [...parsed].filter(
    ([, json]) => isRecord(json) && json.format === 'mapping-spec',
  );
  const first = specs[0];
  if (!first) {
    throw new Error(
      'No specialization found: the folder needs a file with "format": "mapping-spec".',
    );
  }
  if (specs.length > 1) {
    problems.push(`there are ${specs.length} specializations; using ${first[0]}`);
  }
  const [specPath, specJson] = first;
  const spec = specJson as Record<string, unknown>;
  const parsedOrigins = parseOrigins(spec.origins);
  problems.push(...parsedOrigins.problems.map(originProblemText));
  const origins = parsedOrigins.origins;
  const systems = new Set(origins.map((o) => o.system));
  const types: TypeDef[] = [];
  const layers = Array.isArray(spec.layers) ? spec.layers : [];
  layers.forEach((layer, li) => {
    if (!isRecord(layer)) return;
    const layerId = typeof layer.id === 'string' ? layer.id : `layer-${li}`;
    const layerName = typeof layer.name === 'string' ? layer.name : layerId;
    const layerColor = typeof layer.color === 'string' ? layer.color : '#1E88E5';
    const annotationTypes = Array.isArray(layer.annotationTypes)
      ? layer.annotationTypes
      : [];
    annotationTypes.forEach((type, ti) => {
      if (!isRecord(type) || typeof type.id !== 'string') {
        problems.push(`layers[${li}].annotationTypes[${ti}]: type without id`);
        return;
      }
      const fieldsRaw = Array.isArray(type.fields) ? type.fields : [];
      const fields = fieldsRaw
        .map((f, fi) => readField(f, `${type.id}.fields[${fi}]`, problems, systems))
        .filter((f): f is FieldDef => f !== undefined);
      const componentPath =
        typeof type.component === 'string' ? type.component : undefined;
      const component = componentPath
        ? loadComponent(type.id, componentPath, specPath, parsed, problems, resolve)
        : undefined;
      const sourceProblems: OriginProblem[] = [];
      const sources = parseTypeSources(
        type.sources,
        `${type.id}.sources`,
        sourceProblems,
      );
      problems.push(...sourceProblems.map(originProblemText));
      checkTypeSources(type.id, sources, component, problems);
      types.push({
        id: type.id,
        name: typeof type.name === 'string' ? type.name : type.id,
        layerId,
        layerName,
        layerColor,
        labelField: typeof type.labelField === 'string' ? type.labelField : undefined,
        fields,
        componentPath,
        component,
        sources,
      });
    });
  });
  checkScrims(origins, new Set(types.map((t) => t.id)), problems);
  const fonts = readFonts(spec.fonts, specPath, files, problems, resolve);
  return withHostTokens(
    {
      specId: typeof spec.id === 'string' ? spec.id : 'spec',
      specName: typeof spec.name === 'string' ? spec.name : 'Specialization',
      specPath,
      types,
      fonts,
      images: readImages(files),
      origins,
      fileFormats: readFileFormats(spec.fileFormats, specPath, files, problems, resolve),
      specJson,
      containerClasses: readContainerClasses(spec.containerClasses),
      tokens: readTokens(spec.tokens),
      icons: readIcons(spec.icons, specPath, parsed, problems, resolve),
      inlineFormats: readInlineFormats(spec.inlineFormats),
      problems,
    },
    {},
  );
}

/** What the catalog attaches to a loaded component beside the tokens: the icon set and the inline formats, when any. */
export function drawingResources(
  resolvedIcons: IconSet | undefined,
  resolvedInlineFormats: readonly InlineFormat[] | undefined,
): Pick<ComponentFile, 'resolvedIcons' | 'resolvedInlineFormats'> {
  return {
    ...(resolvedIcons === undefined ? {} : { resolvedIcons }),
    ...(resolvedInlineFormats === undefined ? {} : { resolvedInlineFormats }),
  };
}

/** `drawingResources` of a loaded library (none without one). */
export function drawingResourcesOf(
  library: Pick<Library, 'icons' | 'inlineFormats'> | null | undefined,
): ReturnType<typeof drawingResources> {
  return drawingResources(library?.icons, library?.inlineFormats);
}

/**
 * The inline formats of the specialization as the drawing reads them (`resolvedInlineFormats`): the entries with a
 * string `id` and a `tags` object, in order; the validator reports the malformed ones. `undefined` without any.
 */
export function readInlineFormats(raw: unknown): InlineFormat[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const formats = raw.flatMap((item): InlineFormat[] => {
    if (!isRecord(item) || typeof item.id !== 'string' || !isRecord(item.tags)) return [];
    const { id, delimiters, entities, tags } = item;
    return [
      {
        id,
        ...(Array.isArray(delimiters) && delimiters.length === 2
          ? { delimiters: delimiters as [string, string] }
          : {}),
        ...(typeof entities === 'boolean' ? { entities } : {}),
        tags: tags as InlineFormat['tags'],
      },
    ];
  });
  return formats.length === 0 ? undefined : formats;
}

/** One class of a container set: a string `id` and an optional numeric `below` (anything else skips the class). */
function readContainerClass(
  raw: unknown,
): ContainerClassSet['classes'][number] | undefined {
  if (!isRecord(raw) || typeof raw.id !== 'string') return undefined;
  return {
    id: raw.id,
    name: typeof raw.name === 'string' ? raw.name : raw.id,
    ...(typeof raw.below === 'number' ? { below: raw.below } : {}),
  };
}

/** `containerClasses` read without validating: a set needs a string `id`; `by` is `width` or `height`. */
function readContainerClasses(raw: unknown): ContainerClassSet[] {
  if (!Array.isArray(raw)) return [];
  const sets: ContainerClassSet[] = [];
  for (const item of raw as unknown[]) {
    if (!isRecord(item) || typeof item.id !== 'string') continue;
    const classes = Array.isArray(item.classes)
      ? (item.classes as unknown[])
          .map(readContainerClass)
          .filter((c): c is ContainerClassSet['classes'][number] => c !== undefined)
      : [];
    sets.push({
      id: item.id,
      name: typeof item.name === 'string' ? item.name : item.id,
      ...(item.by === 'width' || item.by === 'height' ? { by: item.by } : {}),
      classes,
    });
  }
  return sets;
}

/** The text of the file at `path`, or `null` when it did not come. */
function textOf(files: readonly TextFile[], path: string): string | null {
  return files.find((file) => file.path === path)?.text ?? null;
}

/** One `fileFormats` entry read without validating; `undefined` when it lacks what the model needs. */
function readFileFormat(
  raw: unknown,
  at: string,
  specPath: string,
  files: readonly TextFile[],
  problems: string[],
  resolve: PathResolver,
): LibraryFileFormat | undefined {
  if (!isRecord(raw)) return undefined;
  const { id, name, extension, plugin, scope } = raw;
  if (typeof id !== 'string' || typeof plugin !== 'string') return undefined;
  const path = resolve(specPath, plugin);
  if (path === undefined) {
    problems.push(`${at}.plugin: ${outsideLibrary(plugin)}`);
    return undefined;
  }
  return {
    id,
    name: typeof name === 'string' ? name : id,
    extension: typeof extension === 'string' ? extension : '',
    scope: scope === 'container' || scope === 'marking' ? scope : 'project',
    plugin: path,
    pluginText: textOf(files, path),
  };
}

/** The `fileFormats` of the specialization with their plugin texts (decision 8 of #2059). */
function readFileFormats(
  raw: unknown,
  specPath: string,
  files: readonly TextFile[],
  problems: string[],
  resolve: PathResolver,
): LibraryFileFormat[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry, index) => {
    const format = readFileFormat(
      entry,
      `fileFormats[${index}]`,
      specPath,
      files,
      problems,
      resolve,
    );
    return format === undefined ? [] : [format];
  });
}

/** The set of icons pointed to by `icons` (a missing or invalid file becomes a problem). */
function readIcons(
  raw: unknown,
  specPath: string,
  parsed: ReadonlyMap<string, unknown>,
  problems: string[],
  resolve: PathResolver,
): IconSet | undefined {
  if (typeof raw !== 'string') return undefined;
  const path = resolve(specPath, raw);
  if (path === undefined) {
    problems.push(`icons: ${outsideLibrary(raw)}`);
    return undefined;
  }
  const json = parsed.get(path);
  if (json === undefined) {
    problems.push(`icon file not found: ${path}`);
    return undefined;
  }
  const result = parseIconsFile(json);
  if (result.ok) return result.set;
  for (const issue of result.issues)
    problems.push(`${path}: ${issue.path ? `${issue.path}: ` : ''}${issue.message}`);
  return undefined;
}

/** `tokens` of the specialization JSON, in the minimal form (`modes` and/or `axes`, and the raw `values`). */
function readTokens(raw: unknown): SpecTokens | undefined {
  if (!isRecord(raw) || !isRecord(raw.values)) return undefined;
  const modes = Array.isArray(raw.modes)
    ? raw.modes.filter((m): m is string => typeof m === 'string')
    : undefined;
  if (modes?.length === 0) return undefined;
  const axes = isRecord(raw.axes) ? (raw.axes as SpecTokens['axes']) : undefined;
  const values = raw.values as SpecTokens['values'];
  return {
    ...(modes === undefined ? {} : { modes }),
    ...(axes === undefined ? {} : { axes }),
    values,
  };
}

/**
 * The library with the components carrying the mode's tokens (`resolvedTokens`): `font-sans` and
 * `font-mono` take the host's font, unless the specialization redefines them.
 */
export function withHostTokens(
  library: Library,
  fonts: HostFonts,
  mode?: string | TokenSelection,
): Library {
  const tokenTables = createTokenTables(library.tokens, fonts);
  const resolvedTokens = tokenTables.get(mode);
  const resolvedIcons = library.icons;
  const resolvedInlineFormats = library.inlineFormats;
  const themed = (type: TypeDef): TypeDef =>
    type.component === undefined
      ? type
      : {
          ...type,
          component: {
            ...type.component,
            resolvedTokens,
            tokenTables,
            ...drawingResources(resolvedIcons, resolvedInlineFormats),
          },
        };
  const types = library.types.map(themed);
  // The inner components of the `component` nodes carry the same tokens and icons (decision 8 of #2093).
  const components = new Map(
    types.flatMap((type) =>
      type.component === undefined ? [] : [[type.id, type.component] as const],
    ),
  );
  const fieldsOf = new Map(types.map((type) => [type.id, resolvedFields(type.fields)]));
  const attached = attachResolvedComponents(components, (id) => fieldsOf.get(id));
  return {
    ...library,
    types: types.map((type) => {
      const component = attached.get(type.id);
      return component === undefined ? type : { ...type, component };
    }),
  };
}

/**
 * `fonts` of the specialization: `[{ "family": "Roboto", "file": "fonts/Roboto-Regular.ttf",
 * "weight": 400, "style": "normal" }]`. `weight` accepts a number or a range (`"100 900"`, variable
 * font). A missing file is not a library problem: it shows up in the font status.
 */
function readFonts(
  raw: unknown,
  specPath: string,
  files: readonly TextFile[],
  problems: string[],
  resolve: PathResolver,
): LoadedFont[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    problems.push('fonts: expected a list');
    return [];
  }
  const withBytes = files.filter((f) => f.bytes);
  const byPath = new Map(withBytes.map((f) => [f.path, arrayBufferOf(f.bytes)]));
  // Files chosen loose ("Open files…") arrive with only the name: the file name counts.
  const byName = new Map(
    withBytes.map((f) => [
      f.path.slice(f.path.lastIndexOf('/') + 1),
      arrayBufferOf(f.bytes),
    ]),
  );
  const out: LoadedFont[] = [];
  raw.forEach((entry, index) => {
    if (
      !isRecord(entry) ||
      typeof entry.family !== 'string' ||
      typeof entry.file !== 'string'
    ) {
      problems.push(`fonts[${index}]: needs family and file`);
      return;
    }
    const weight =
      typeof entry.weight === 'number'
        ? String(entry.weight)
        : typeof entry.weight === 'string' && entry.weight.trim() !== ''
          ? entry.weight.trim()
          : '400';
    const style = entry.style === 'italic' ? 'italic' : 'normal';
    const path = resolve(specPath, entry.file);
    if (path === undefined) {
      problems.push(`fonts[${index}]: ${outsideLibrary(entry.file)}`);
      return;
    }
    const bytes = byPath.get(path) ?? byName.get(path.slice(path.lastIndexOf('/') + 1));
    out.push({ family: entry.family, weight, style, path, bytes });
  });
  return out;
}

/** The bytes as an `ArrayBuffer` (a view over part of a buffer is copied). */
function arrayBufferOf(
  bytes: ArrayBuffer | Uint8Array | undefined,
): ArrayBuffer | undefined {
  if (bytes === undefined) return undefined;
  // `ArrayBuffer.isView` also holds across realms (`instanceof` does not).
  if (!ArrayBuffer.isView(bytes)) return bytes;
  return bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
    ? bytes.buffer
    : bytes.slice().buffer;
}

/** The image files that came with bytes (only image extensions), by path. */
function readImages(files: readonly TextFile[]): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  for (const file of files) {
    if (file.bytes === undefined || !isImagePath(file.path)) continue;
    out.set(
      file.path,
      file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(file.bytes),
    );
  }
  return out;
}

/** Initial values of a new instance: the component's `preview`, otherwise the field's `default`. */
export function initialValues(type: TypeDef): Record<string, FieldValue> {
  const values: Record<string, FieldValue> = {};
  const defaults = fieldDefaults(type.fields);
  for (const field of type.fields) {
    const preview = type.component?.preview?.[field.key];
    values[field.key] = preview !== undefined ? preview : (defaults[field.key] ?? null);
  }
  return values;
}

/** Label of an instance: filled `labelField`, otherwise the type's name. */
export function instanceLabel(
  type: TypeDef,
  values: Readonly<Record<string, FieldValue>>,
): string {
  const key = type.labelField;
  const value = key ? values[key] : undefined;
  // Only text and number enter the label; a table value (list) counts as empty.
  const text =
    typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  return text.trim() === '' ? type.name : text;
}
