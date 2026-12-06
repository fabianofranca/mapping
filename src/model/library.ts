import type { ComponentFile } from './components/componentFormat';
import { isRowsNode, isRunsKey, rowScopeKeys } from './components/componentFormat';
import { componentSlots, slotKey } from './components/slots';
import { resolvePath, type TextFile } from './components/library';
import {
  CONTAINER_PREFIX,
  isContainerFieldShape,
  isReservedFieldName,
} from './components/expressions';
import { citedContainerNames } from './components/container';
import {
  collectFieldKeys,
  parseComponent,
  type TokenRef,
} from './components/parseComponent';
import {
  iconNodes,
  parseIconsText,
  type IconNodeRef,
  type IconSet,
} from './components/icons';
import { pinnedFrames } from './components/nesting';
import {
  knownTokenKinds,
  tokenAxes,
  tokenNotices,
  WHOLE_FIELD_KINDS,
  type NamedTokenKind,
  type SpecTokens,
  type TokenKind,
  type WholeObject,
} from './components/tokens';
import { iconFieldIssues, iconLiteralIssues, iconOptionIssues } from './libraryIcons';
import {
  parseSpecText,
  type Spec,
  type SpecAnnotationType,
  type SpecField,
  type SpecIssue,
  type SpecMigrationStep,
} from './spec';
import { specWarnings } from './specWarnings';
import { missingMigrations } from './specVersions';
import {
  drawingIssueSteps,
  type DrawingContext,
  type DrawingSteps,
} from './libraryDrawing';
import {
  componentNodeIssues,
  nestingEnv,
  type NestingEnv,
} from './libraryComponentNodes';
import { libraryIssue } from './libraryIssue';
import {
  MAX_IMAGES_TOTAL_BYTES,
  citedImages,
  imageNodes,
  imageProblems,
  imageSize,
} from './libraryImages';
import { checkSignatures } from './librarySignature';
import { checkPatternFiles, checkPatternNodes } from './libraryPatterns';
import type { PatternRead } from './patternFile';
import { FILE_FORMATS_VERSION } from './fileFormats';
import { MAX_PLUGIN_BYTES } from './formatPlugin';
import type { ModelMessageTemplateCode } from './messages';
import type { ModelMessage } from './modelMessage';

// Library validator in three levels (Library stage, phase B1). Pure: it receives the package
// files ALREADY READ (text of the `.json` and `.md`, presence of the binaries) and returns the
// list of problems; it never reads disk or network. The three gateways (app, MCP server and
// skill) call this same function.
//
// An error prevents use, a warning allows it. `ok` means "no `error`".
//
// Levels (each one only runs if `level` includes it and if the previous one left what it needs):
//   1. each file in isolation, strict: the specialization (`parseSpec` + `specWarnings`), each
//      component (`parseComponent`), the `.md` documents, and which files the package cites or
//      leaves unused;
//   2. coherence between the files: slot, template fields, files of the external examples,
//      fonts, the origins' `scrim` and the version contract (`previous`);
//   3. drawing proof (`libraryDrawing.ts`): instantiates each component and runs the external
//      examples through the declaration.
// Without a readable specialization there is no level 2 or 3; an invalid or missing component
// does not stop the others from going through levels 2 and 3.
//
// Order of `issues` (fixed, the tests depend on it): all of level 1, then those of 2, then those
// of 3. Within each level, the order of the specialization:
//   level 1: specialization errors (in `parseSpec` order), its warnings (`specWarnings`); then,
//            type by type (layers and types in order): the `component` file (missing or its
//            errors; a file cited by two types is read once) and the `doc` one; finally the
//            unreferenced files, in the order of the `files` list;
//   level 2: type by type: repeated component, `slot`, template fields (error), `preview` fields
//            and type fields the template does not use (warning), files of the type's external
//            examples; then the fonts, the origins (`scrim`, example screens) and, last, the
//            version contract (id, `version`, breaks without a migration, steps that cite what
//            did not exist);
//   level 3: see `libraryDrawing.ts`.

export interface LibraryFile {
  /** Path relative to the package root, with `/`. */
  readonly path: string;
  /** Content of the `.json` and `.md` files. */
  readonly text?: string;
  /** `true` for a present binary (font, image); the content is not read here (see `bytes`). */
  readonly binary?: boolean;
  /**
   * Content of a package image (an image extension: PNG, JPEG, WebP). Without it the validator
   * only checks that the file exists (and `size`, when given).
   */
  readonly bytes?: Uint8Array;
  /** Byte length of an image read without content (an image over 1 MB is not read, only measured). */
  readonly size?: number;
}

export interface LibraryIssue {
  /** File where the problem is (`""` when it belongs to the package). */
  readonly file: string;
  /** Path inside the file (`layers[0].annotationTypes[2].component`), `""` if there is none. */
  readonly path: string;
  readonly message: string;
  readonly severity: 'error' | 'warning';
  /**
   * Stable code of problems that the interface shows translated (`src/model/messages/`);
   * `message` keeps the text in Portuguese (MCP and tests).
   */
  readonly code?: ModelMessageTemplateCode;
  /** Translation data (`{key}`, `{path}`…). */
  readonly params?: Readonly<Record<string, string | number>>;
  /** Message from another module that the interface translates and puts in the `{reason}` of the outer text. */
  readonly detail?: ModelMessage;
}

export interface LibraryInput {
  readonly files: readonly LibraryFile[];
  /** Path of the specialization file; without it, looks for the only `"format": "mapping-spec"`. */
  readonly specPath?: string;
  /** Previous version of the package: turns on the version contract at level 2. */
  readonly previous?: Spec;
  /** How far to go (default 3). */
  readonly level?: 1 | 2 | 3;
}

export interface LibraryReport {
  /** With no `error`. */
  readonly ok: boolean;
  /** In order: level 1, then 2, then 3 (see the file header). */
  readonly issues: readonly LibraryIssue[];
  readonly errors: readonly LibraryIssue[];
  readonly warnings: readonly LibraryIssue[];
  /** The specialization read (absent when level 1 could not read it). */
  readonly spec?: Spec;
  readonly summary: {
    /** The highest level that ran (lower than requested when there was no readable specialization). */
    readonly level: 1 | 2 | 3;
    /** Annotation types of the specialization. */
    readonly types: number;
    /** Distinct component files cited by the types. */
    readonly components: number;
    /** Distinct document files cited by the types. */
    readonly docs: number;
    /** The types' examples plus the origins' example screens. */
    readonly examples: number;
    /** Declared fonts. */
    readonly fonts: number;
    /** Distinct package images cited by the components' `image` nodes. */
    readonly images: number;
  };
}

const SPEC_FORMATS: readonly unknown[] = ['mapping-spec', 'mapeador-spec'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Walks the types in the specialization's order, with each one's path. */
function eachType(
  spec: Spec,
  visit: (type: SpecAnnotationType, path: string) => void,
): void {
  spec.layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      visit(type, `layers[${li}].annotationTypes[${ti}]`);
    });
  });
}

/** The type's fields by key; `table` columns come in as `table.column`. */
function fieldKeys(type: SpecAnnotationType): Map<string, SpecField> {
  const keys = new Map<string, SpecField>();
  for (const field of type.fields) {
    keys.set(field.key, field);
    if (field.type === 'table') {
      for (const column of field.columns) keys.set(`${field.key}.${column.key}`, column);
    }
  }
  return keys;
}

/**
 * Where each field key is cited in the template's JSON (first place of each), with the path
 * inside the file. Mirrors `referencedFields` (`$field`, `$has`, `$switch` and the first item of
 * `$eq`), which only returns the keys.
 */
function fieldReferences(
  node: unknown,
  path: string,
  out: Map<string, string> = new Map(),
  runsItem = false,
): Map<string, string> {
  if (Array.isArray(node)) {
    node.forEach((item, i) => fieldReferences(item, `${path}[${i}]`, out, runsItem));
    return out;
  }
  if (!isRecord(node)) return out;
  const isRepeat = isRowsNode(node, runsItem);
  const rowKeys = isRepeat ? rowScopeKeys(node) : [];
  for (const [key, value] of Object.entries(node)) {
    const at = `${path}.${key}`;
    // `repeat` and `polyline`: the `template` (or the `x` and `y`) reads columns of the row (see `repeatChecks`), not fields of the type.
    if (rowKeys.includes(key)) continue;
    if (isRepeat && key === 'field' && typeof value === 'string') {
      if (!out.has(value)) out.set(value, at);
    } else if (
      (key === '$field' || key === '$has' || key === '$switch' || key === '$rows') &&
      typeof value === 'string'
    ) {
      // `$index` is the row index of a `repeat`, `$anchor.*` come from the anchor and `$container.*` from the
      // container: they are not fields of the type.
      if (!out.has(value) && (key === '$rows' || !isReservedFieldName(value)))
        out.set(value, at);
    } else if (key === '$eq' && Array.isArray(value) && typeof value[0] === 'string') {
      if (!out.has(value[0]) && !isReservedFieldName(value[0]))
        out.set(value[0], `${at}[0]`);
    } else {
      fieldReferences(value, at, out, isRunsKey(node, key));
    }
  }
  return out;
}

/**
 * `$container.<name>` in the template and in the `sizing`: a name that is neither `width`, `height` nor a
 * set of the component's specialization (`containerClasses`) is `field does not exist` (stage #1901,
 * decision 4). The name is not a field of the type, so it never reaches `library.fieldUndeclared`.
 */
function containerNameChecks(
  pkg: Package,
  type: SpecAnnotationType,
  path: string,
  raw: unknown,
  out: Collector,
): void {
  if (!isRecord(raw)) return;
  const sets = new Set((pkg.spec.containerClasses ?? []).map((set) => set.id));
  for (const where of ['template', 'sizing', 'weight'] as const) {
    for (const name of citedContainerNames(raw[where])) {
      // A name that cannot be `width`, `height` or a set id was already refused by the parser, at its own path.
      if (name === 'width' || name === 'height' || sets.has(name)) continue;
      if (!isContainerFieldShape(`${CONTAINER_PREFIX}${name}`)) continue;
      out.error(path, where, 'library.containerFieldUnknown', { name, typeId: type.id });
    }
  }
}

/** Where the template's JSON uses `$rows` (the field's key and its path). */
function rowsReferences(
  node: unknown,
  path: string,
  out: { key: string; path: string }[] = [],
): { key: string; path: string }[] {
  if (Array.isArray(node)) {
    node.forEach((item, i) => rowsReferences(item, `${path}[${i}]`, out));
    return out;
  }
  if (!isRecord(node)) return out;
  for (const [key, value] of Object.entries(node)) {
    if (key === '$rows' && typeof value === 'string')
      out.push({ key: value, path: `${path}.${key}` });
    else rowsReferences(value, `${path}.${key}`, out);
  }
  return out;
}

/** The `repeat` nodes (and the `runs` table items, `{ field, template }`) of the template's JSON, with each one's path (nested ones do not exist). */
function repeatNodes(
  node: unknown,
  path: string,
  out: { path: string; node: Record<string, unknown> }[] = [],
  runsItem = false,
): { path: string; node: Record<string, unknown> }[] {
  if (Array.isArray(node)) {
    node.forEach((item, i) => repeatNodes(item, `${path}[${i}]`, out, runsItem));
    return out;
  }
  if (!isRecord(node)) return out;
  if (isRowsNode(node, runsItem)) {
    out.push({ path, node });
    return out;
  }
  for (const [key, value] of Object.entries(node))
    repeatNodes(value, `${path}.${key}`, out, isRunsKey(node, key));
  return out;
}

/**
 * The `image` nodes with `src: { "$field": … }` of the template's JSON, with the `src` path and
 * the `repeat` that wraps them (`undefined` outside a `repeat`). A literal `src` of invalid shape
 * is a level 1 error (the parser).
 */
function imageFieldNodes(
  node: unknown,
  path: string,
  repeat: Record<string, unknown> | undefined,
): { srcPath: string; key: string; repeat: Record<string, unknown> | undefined }[] {
  const out: {
    srcPath: string;
    key: string;
    repeat: Record<string, unknown> | undefined;
  }[] = [];
  for (const image of imageNodes(node, path, repeat)) {
    const src = image.src;
    if (isRecord(src) && typeof src.$field === 'string') {
      out.push({
        srcPath: `${image.path}.src.$field`,
        key: src.$field,
        repeat: image.repeat,
      });
    }
  }
  return out;
}

/** The code and parameters that a parser (warnings, version contract) already brings. */
interface Coding {
  readonly messageCode?: ModelMessageTemplateCode | undefined;
  readonly messageParams?: Readonly<Record<string, string | number>> | undefined;
}

/** The code and parameters that the component or icons parser put in the problem. */
function codingOf(issue: {
  readonly code?: ModelMessageTemplateCode | undefined;
  readonly params?: Readonly<Record<string, string | number>> | undefined;
}): Coding {
  return { messageCode: issue.code, messageParams: issue.params };
}

function codeOf(coding: Coding | undefined): Pick<LibraryIssue, 'code' | 'params'> {
  if (coding?.messageCode === undefined) return {};
  return {
    code: coding.messageCode,
    ...(coding.messageParams === undefined ? {} : { params: coding.messageParams }),
  };
}

class Collector {
  readonly issues: LibraryIssue[] = [];
  /** Error built by the message catalog. */
  error(
    file: string,
    path: string,
    code: ModelMessageTemplateCode,
    params?: Readonly<Record<string, string | number>>,
  ): void {
    this.issues.push(libraryIssue('error', file, path, code, params));
  }
  /** Error passed on from a parser (with the code it already brings, when there is one). */
  passError(file: string, path: string, message: string, coding?: Coding): void {
    this.issues.push({ file, path, message, severity: 'error', ...codeOf(coding) });
  }
  /** Warning passed on from a parser (with the code it already brings, when there is one). */
  passWarning(file: string, path: string, message: string, coding?: Coding): void {
    this.issues.push({ file, path, message, severity: 'warning', ...codeOf(coding) });
  }
  /** Problem from `parseSpec`, with the code and parameters that the interface translates. */
  specIssue(file: string, issue: SpecIssue): void {
    this.issues.push({
      file,
      path: issue.path,
      message: issue.message,
      severity: 'error',
      ...(issue.code === undefined ? {} : { code: issue.code }),
      ...(issue.params === undefined ? {} : { params: issue.params }),
    });
  }
  /** Cited file that is not in the package. */
  fileNotFound(file: string, path: string, target: string): void {
    this.error(file, path, 'library.fileNotFound', { path: target });
  }
  warning(
    file: string,
    path: string,
    code: ModelMessageTemplateCode,
    params?: Readonly<Record<string, string | number>>,
  ): void {
    this.issues.push(libraryIssue('warning', file, path, code, params));
  }
}

function locateSpec(
  files: readonly LibraryFile[],
  byPath: ReadonlyMap<string, LibraryFile>,
  specPath: string | undefined,
): { path: string } | { issue: LibraryIssue } {
  if (specPath !== undefined) {
    return byPath.has(specPath)
      ? { path: specPath }
      : {
          issue: libraryIssue('error', specPath, '', 'library.specFileNotFound', {
            path: specPath,
          }),
        };
  }
  const found: string[] = [];
  for (const file of files) {
    if (!file.path.toLowerCase().endsWith('.json') || file.text === undefined) continue;
    try {
      const json: unknown = JSON.parse(file.text);
      if (isRecord(json) && SPEC_FORMATS.includes(json.format)) found.push(file.path);
    } catch {
      // Invalid JSON is not a candidate: without a readable `format` there is no telling what it is.
    }
  }
  if (found.length === 1 && found[0] !== undefined) return { path: found[0] };
  const issue =
    found.length === 0
      ? libraryIssue('error', '', '', 'library.specNotFound')
      : libraryIssue('error', '', '', 'library.specAmbiguous', {
          count: found.length,
          files: found.join(', '),
        });
  return { issue };
}

/** Levels 1 and 2 share what 1 read from the files. */
interface Package {
  readonly spec: Spec;
  readonly specPath: string;
  readonly resolve: (ref: string) => string;
  readonly byPath: ReadonlyMap<string, LibraryFile>;
  /** Valid components by resolved path. */
  readonly components: Map<string, ComponentFile>;
  /** Component JSON by resolved path (to locate the field citations). */
  readonly componentJson: Map<string, unknown>;
  /** Per component file: takes a path in the read component to that in the written file (`$var(<name>)`). */
  readonly componentRewrite: Map<string, (path: string) => string>;
  /** The `$token`s of each valid component, by resolved path. */
  readonly tokenRefs: Map<string, readonly TokenRef[]>;
  /** Resolved paths of the distinct package images cited by the components (present or not). */
  readonly citedImages: Set<string>;
  /** What level 1 read from each pattern file (`patterns`), by resolved path. */
  readonly patternReads: Map<string, PatternRead>;
  /** The icon set (`icons`), when the file exists and is valid. */
  icons?: IconSet;
  /** Resolved path of the declared icons file (`icons`). */
  iconsPath?: string;
}

// ---------------------------------------------------------------------------------------
// Level 1
// ---------------------------------------------------------------------------------------

function level1(
  files: readonly LibraryFile[],
  byPath: ReadonlyMap<string, LibraryFile>,
  specPath: string,
  out: Collector,
): Package | undefined {
  const specFile = byPath.get(specPath);
  if (specFile?.text === undefined) {
    out.error(specPath, '', 'library.notRead');
    return undefined;
  }
  const parsed = parseSpecText(specFile.text);
  if (!parsed.ok) {
    for (const issue of parsed.issues) out.specIssue(specPath, issue);
    return undefined;
  }
  const { spec, ignored } = parsed;
  for (const warning of specWarnings(spec, ignored)) {
    out.passWarning(specPath, warning.path, warning.message, warning);
  }

  const resolve = (ref: string): string => resolvePath(specPath, ref);
  const pkg: Package = {
    spec,
    specPath,
    resolve,
    byPath,
    components: new Map(),
    componentJson: new Map(),
    componentRewrite: new Map(),
    tokenRefs: new Map(),
    citedImages: new Set(),
    patternReads: new Map(),
  };
  const referenced = new Set<string>([specPath]);
  const readComponents = new Set<string>();

  eachType(spec, (type, base) => {
    if (type.component !== undefined) {
      const path = resolve(type.component);
      referenced.add(path);
      const file = byPath.get(path);
      if (file === undefined) {
        out.fileNotFound(specPath, `${base}.component`, path);
      } else if (!readComponents.has(path)) {
        readComponents.add(path);
        readComponent(file, pkg, out);
      }
    }
    // A `doc` in an external repository (object) is not a package file: level 1 does not check it.
    if (typeof type.doc === 'string') {
      const path = resolve(type.doc);
      referenced.add(path);
      const file = byPath.get(path);
      if (file === undefined) {
        out.fileNotFound(specPath, `${base}.doc`, path);
      } else if ((file.text ?? '').trim() === '') {
        out.warning(path, '', 'library.emptyDoc');
      }
    }
    (type.examples ?? []).forEach((example) => {
      if (example.file !== undefined) referenced.add(resolve(example.file));
    });
  });
  for (const origin of spec.origins ?? []) {
    for (const example of origin.examples ?? []) referenced.add(resolve(example.file));
  }
  if (spec.icons !== undefined) {
    pkg.iconsPath = resolve(spec.icons);
    referenced.add(pkg.iconsPath);
    readIcons(pkg, out);
  }
  signatureChecks(pkg, referenced, out);
  fileFormatChecks(pkg, referenced, out);
  packageImageChecks(pkg, referenced, out);
  documentChecks(pkg, referenced, out);
  patternChecks(pkg, referenced, out);

  for (const file of files) {
    const lower = file.path.toLowerCase();
    if (referenced.has(file.path)) continue;
    // A `.js` is a plugin candidate only where `fileFormats` exists (v20); before it, it is ignored as before.
    const plugin =
      lower.endsWith('.js') && pkg.spec.formatVersion >= FILE_FORMATS_VERSION;
    if (lower.endsWith('.json') || lower.endsWith('.md') || plugin) {
      out.warning(file.path, '', 'library.notReferenced');
    }
  }
  return pkg;
}

/**
 * Level 1: the package images the components cite (`image` nodes with a literal package path, or
 * a `$switch`/`$if` of them) exist and, with their bytes, match the extension's format and the
 * limits (1 MB and 2048 px each); the distinct cited images fit in 8 MB all together. Each
 * problem is on the component file, at the path of the literal; the total is the package's.
 */
function packageImageChecks(pkg: Package, referenced: Set<string>, out: Collector): void {
  const sizes = new Map<string, number>();
  for (const [componentPath, json] of pkg.componentJson) {
    const template = isRecord(json) ? json.template : undefined;
    for (const cited of citedImages(template)) {
      const target = pkg.resolve(cited.ref);
      referenced.add(target);
      pkg.citedImages.add(target);
      const file = pkg.byPath.get(target);
      if (file === undefined) {
        out.fileNotFound(componentPath, cited.path, target);
        continue;
      }
      for (const problem of imageProblems(target, file))
        out.error(componentPath, cited.path, problem.code, problem.params);
      const size = imageSize(file);
      if (size !== undefined) sizes.set(target, size);
    }
  }
  let total = 0;
  for (const size of sizes.values()) total += size;
  if (total > MAX_IMAGES_TOTAL_BYTES) out.error('', '', 'library.imagesTooHeavy');
}

/**
 * Level 1 (formatVersion 21): a text document of `documents` is a cited package file (it exists, is
 * not empty, is not "unreferenced"); a `{ repo, path }` one is not a package file and is not read.
 */
function documentChecks(pkg: Package, referenced: Set<string>, out: Collector): void {
  (pkg.spec.documents ?? []).forEach((document, i) => {
    if (typeof document.doc !== 'string') return;
    const path = pkg.resolve(document.doc);
    referenced.add(path);
    const file = pkg.byPath.get(path);
    if (file === undefined) {
      out.fileNotFound(pkg.specPath, `documents[${i}].doc`, path);
    } else if ((file.text ?? '').trim() === '') {
      out.warning(path, '', 'library.emptyDoc');
    }
  });
}

/** Level 1 (formatVersion 32): the files and documents of `patterns` are cited package files (see `libraryPatterns.ts`). */
function patternChecks(pkg: Package, referenced: Set<string>, out: Collector): void {
  const {
    problems,
    referenced: cited,
    reads,
  } = checkPatternFiles(pkg.spec, pkg.resolve, pkg.byPath);
  for (const path of cited) referenced.add(path);
  for (const [path, read] of reads) pkg.patternReads.set(path, read);
  for (const problem of problems) {
    if (problem.kind === 'missing') {
      out.fileNotFound(pkg.specPath, problem.path, problem.target);
    } else if (problem.kind === 'notRead') {
      out.error(problem.file, '', 'library.notRead');
    } else if (problem.kind === 'content') {
      out.passError(
        problem.file,
        problem.issue.path,
        problem.issue.message,
        codingOf(problem.issue),
      );
    } else {
      out.warning(pkg.specPath, problem.path, 'library.emptyDoc');
    }
  }
}

/** Level 2 (formatVersion 32): the nodes of each pattern file against the types, fields and slots. */
function patternNodeChecks(pkg: Package, nest: NestingEnv, out: Collector): void {
  const env = { spec: pkg.spec, types: nest.types, componentOf: nest.componentOf };
  for (const [file, read] of pkg.patternReads) {
    for (const issue of checkPatternNodes(read, env)) {
      if (issue.severity === 'warning')
        out.passWarning(file, issue.path, issue.message, codingOf(issue));
      else out.passError(file, issue.path, issue.message, codingOf(issue));
    }
  }
}

/** Level 1 (formatVersion 16): the cited signature sheets exist, are valid and are those of the same code. */
function signatureChecks(pkg: Package, referenced: Set<string>, out: Collector): void {
  const { problems, referenced: cited } = checkSignatures(pkg.spec, pkg);
  for (const file of cited) referenced.add(file);
  for (const problem of problems) {
    if (problem.missing !== undefined) {
      out.fileNotFound(problem.file, problem.path, problem.missing);
    } else {
      const coding = { messageCode: problem.code, messageParams: problem.params };
      if (problem.severity === 'error')
        out.passError(problem.file, problem.path, problem.message, coding);
      else out.passWarning(problem.file, problem.path, problem.message, coding);
    }
  }
}

/** Bytes of the UTF-8 text (what the plugin file weighs on disk). */
const utf8Bytes = (text: string): number => new TextEncoder().encode(text).length;

/** The plugin was read (`library.notRead` otherwise) and has at most `MAX_PLUGIN_BYTES`. */
function checkPluginText(
  plugin: LibraryFile,
  path: string,
  specPath: string,
  out: Collector,
): void {
  if (plugin.text === undefined)
    return void out.error(plugin.path, '', 'library.notRead');
  const size = utf8Bytes(plugin.text);
  if (size > MAX_PLUGIN_BYTES) {
    out.error(specPath, path, 'library.pluginTooLarge', { max: MAX_PLUGIN_BYTES, size });
  }
}

/**
 * Level 1 (formatVersion 20): each declared format has its plugin in the package (at most
 * `MAX_PLUGIN_BYTES`) and each example its `file` and `input`. Running them is level 2 and 3 (MCP).
 */
function fileFormatChecks(pkg: Package, referenced: Set<string>, out: Collector): void {
  (pkg.spec.fileFormats ?? []).forEach((format, fi) => {
    const base = `fileFormats[${fi}]`;
    const cite = (ref: string, path: string): LibraryFile | undefined => {
      const target = pkg.resolve(ref);
      referenced.add(target);
      const file = pkg.byPath.get(target);
      if (file === undefined) out.fileNotFound(pkg.specPath, path, target);
      return file;
    };
    const plugin = cite(format.plugin, `${base}.plugin`);
    if (plugin !== undefined)
      checkPluginText(plugin, `${base}.plugin`, pkg.specPath, out);
    (format.examples ?? []).forEach((example, ei) => {
      const path = `${base}.examples[${ei}]`;
      cite(example.file, `${path}.file`);
      if (example.input !== undefined) cite(example.input, `${path}.input`);
    });
  });
}

/** Level 1: the `icons` file exists and is a valid `mapping-icons`. */

function readIcons(pkg: Package, out: Collector): void {
  const path = pkg.iconsPath;
  if (path === undefined) return;
  const file = pkg.byPath.get(path);
  if (file === undefined) {
    out.fileNotFound(pkg.specPath, 'icons', path);
    return;
  }
  if (file.text === undefined) return void out.error(path, '', 'library.notRead');
  const parsed = parseIconsText(file.text);
  if (!parsed.ok) {
    for (const issue of parsed.issues)
      out.passError(path, issue.path, issue.message, codingOf(issue));
    return;
  }
  for (const warning of parsed.warnings)
    out.passWarning(path, warning.path, warning.message, codingOf(warning));
  pkg.icons = parsed.set;
}

function readComponent(file: LibraryFile, pkg: Package, out: Collector): void {
  if (file.text === undefined) {
    out.error(file.path, '', 'library.notRead');
    return;
  }
  let json: unknown;
  try {
    json = JSON.parse(file.text);
  } catch (error) {
    out.error(file.path, '', 'library.invalidJson', { detail: messageOf(error) });
    return;
  }
  const parsed = parseComponent(json);
  if (!parsed.ok) {
    for (const issue of parsed.issues)
      out.passError(file.path, issue.path, issue.message, codingOf(issue));
    return;
  }
  for (const warning of parsed.warnings)
    out.passWarning(file.path, warning.path, warning.message, codingOf(warning));
  pkg.components.set(file.path, parsed.component);
  // The component as read (with the `$var`s replaced; it is the `json` itself when there are no
  // variables): the field-citation checks look at the drawing the engine uses, not the written `let`.
  pkg.componentJson.set(file.path, parsed.component);
  pkg.componentRewrite.set(file.path, parsed.rewrite);
  pkg.tokenRefs.set(file.path, parsed.tokenRefs);
}

// ---------------------------------------------------------------------------------------
// Level 2
// ---------------------------------------------------------------------------------------

/** Checks a cited JSON file (exists and is JSON) and stores the content read in `cache`; a file's error comes out once. */
function readJsonFile(
  pkg: Package,
  ref: string,
  path: string,
  cache: Map<string, unknown>,
  out: Collector,
  seen: Set<string>,
): void {
  const full = pkg.resolve(ref);
  const file = pkg.byPath.get(full);
  if (file === undefined) {
    out.fileNotFound(pkg.specPath, path, full);
    return;
  }
  if (seen.has(full)) return;
  seen.add(full);
  if (file.text === undefined) {
    out.error(full, '', 'library.notRead');
    return;
  }
  try {
    cache.set(full, JSON.parse(file.text));
  } catch (error) {
    out.error(full, '', 'library.invalidJson', { detail: messageOf(error) });
  }
}

/** The code of the pair (token kind, kind expected at the position): one per pair of `TOKEN_KIND_NAMES`. */
function wrongKindCode(found: TokenKind, expected: TokenKind): ModelMessageTemplateCode {
  return `library.tokenWrongKind.${found}.${expected}` as ModelMessageTemplateCode;
}

type KnownKinds = ReadonlyMap<string, NamedTokenKind>;

/** The reference `x` or `x.y` split at the first dot (the token and the composite field read). */
function splitReference(name: string): { base: string; field: string | undefined } {
  const dot = name.indexOf('.');
  return dot < 0
    ? { base: name, field: undefined }
    : { base: name.slice(0, dot), field: name.slice(dot + 1) };
}

/** The error of reading `x` or `x.y` where a scalar goes, if there is one (the code and its parameters). */
function scalarReadProblem(
  known: KnownKinds,
  ref: TokenRef,
): [ModelMessageTemplateCode, Record<string, string>] | undefined {
  const { base, field } = splitReference(ref.name);
  const baseKind = known.get(base);
  if (baseKind === undefined) return ['library.tokenMissing', { name: base }];
  if (field === undefined)
    return baseKind === 'composite'
      ? ['library.tokenIsComposite', { name: base }]
      : undefined;
  return baseKind === 'composite' && known.has(ref.name)
    ? undefined
    : ['library.tokenNoField', { name: base, field }];
}

/** A scalar position reads the token `x` (a scalar) or `x.y` (a field of a composite) of the kind it expects. */
function scalarReadCheck(
  known: KnownKinds,
  ref: TokenRef,
  path: string,
  out: Collector,
): void {
  const problem = scalarReadProblem(known, ref);
  if (problem !== undefined) return out.error(path, ref.path, problem[0], problem[1]);
  const kind = known.get(ref.name);
  if (ref.anyKind !== true && kind !== ref.kind && kind !== 'composite' && kind)
    out.error(path, ref.path, wrongKindCode(kind, ref.kind), { name: ref.name });
}

/** The fields of the composite `name`, as `known` lists them (each `name.field` with its kind). */
function compositeFields(
  known: KnownKinds,
  name: string,
): [field: string, kind: NamedTokenKind][] {
  const prefix = `${name}.`;
  return [...known]
    .filter(([key]) => key.startsWith(prefix))
    .map(([key, kind]) => [key.slice(prefix.length), kind]);
}

/** A `font` or a shadow reads the composite `x`: each of its fields is a key of that object, with the key's kind. */
function wholeReadCheck(
  known: KnownKinds,
  ref: TokenRef & { whole: WholeObject },
  path: string,
  out: Collector,
): void {
  const baseKind = known.get(ref.name);
  if (baseKind === undefined)
    return out.error(path, ref.path, 'library.tokenMissing', { name: ref.name });
  if (baseKind !== 'composite')
    return out.error(path, ref.path, 'library.tokenNotComposite', { name: ref.name });
  const code = `library.tokenFieldNotKey.${ref.whole}` as const;
  for (const [field, found] of compositeFields(known, ref.name)) {
    const expected = WHOLE_FIELD_KINDS[ref.whole][field];
    if (expected === undefined)
      out.error(path, ref.path, code, { name: ref.name, field });
    else if (found !== expected && found !== 'composite')
      out.error(path, ref.path, wrongKindCode(found, expected), {
        name: `${ref.name}.${field}`,
      });
  }
}

/** A `deprecated` or `removed` notice of a token that a component reads: a warning, at the node. */
function noticeWarnings(
  tokens: SpecTokens | undefined,
  base: string,
  at: string,
  path: string,
  out: Collector,
): void {
  for (const notice of tokenNotices(tokens, base)) {
    if (notice.kind === 'deprecated')
      out.warning(path, at, 'library.tokenDeprecated', {
        name: base,
        note: notice.message,
      });
    else if (notice.kind === 'removed')
      out.warning(path, at, 'library.tokenRemoved', { name: base, note: notice.message });
  }
}

/**
 * Each `$token` of the component exists in the specialization's `tokens` (or is built in) and has the
 * position's kind: a scalar, a field of a composite (`x.y`), or the whole composite of a `font` or a
 * shadow. Reading a token with a `deprecated` or `removed` notice is a warning.
 */
function tokenChecks(pkg: Package, path: string, out: Collector): void {
  const known = knownTokenKinds(pkg.spec.tokens);
  for (const ref of pkg.tokenRefs.get(path) ?? []) {
    if (ref.whole === undefined) scalarReadCheck(known, ref, path, out);
    else wholeReadCheck(known, { ...ref, whole: ref.whole }, path, out);
    noticeWarnings(pkg.spec.tokens, splitReference(ref.name).base, ref.path, path, out);
  }
}

/**
 * Each `frame` that pins a `drawingMode` (the root, a child, a `repeat`'s `template` and a slot's `fallback`)
 * names an axis the specialization's `tokens` declare and an entry that axis has (decision 4 of #3438), at
 * `<node>.drawingMode.<axis>`: `library.drawingModeAxis` and `library.drawingModeEntry`. A frame pins a literal
 * only (level 1 refuses an expression), so each entry is one candidate.
 */
function framePinChecks(
  pkg: Package,
  path: string,
  component: ComponentFile,
  out: Collector,
): void {
  const axes = tokenAxes(pkg.spec.tokens);
  for (const frame of pinnedFrames(component.template)) {
    for (const [axis, entry] of Object.entries(frame.drawingMode)) {
      const at = `${frame.path}.drawingMode.${axis}`;
      const entries = axes.get(axis);
      if (entries === undefined) out.error(path, at, 'library.drawingModeAxis', { axis });
      else if (typeof entry === 'string' && !entries.includes(entry))
        out.error(path, at, 'library.drawingModeEntry', { axis, entry });
    }
  }
}

/**
 * The type's `slots` (`formatVersion` 17) and the `code.<platform>.slots` keys (and those of the `variants`
 * cases) name slots that the component has; a component whose slots have no `id` takes none.
 */
function slotCoherence(
  pkg: Package,
  type: SpecAnnotationType,
  base: string,
  slots: readonly { readonly id?: string | undefined }[],
  out: Collector,
): void {
  const ids = new Set(slots.map(slotKey).filter((id) => id !== ''));
  const check = (id: string, at: string): void => {
    if (ids.has(id)) return;
    if (ids.size === 0) out.error(pkg.specPath, at, 'library.componentNoSlotIds');
    else out.error(pkg.specPath, at, 'library.slotNotInComponent', { id });
  };
  (type.slots ?? []).forEach((slot, index) =>
    check(slot.id, `${base}.slots[${index}].id`),
  );
  for (const [platform, entry] of Object.entries(type.code ?? {})) {
    codeSlotEntries(entry, `${base}.code.${platform}`).forEach(([id, at]) =>
      check(id, at),
    );
    parameterClashes(pkg, entry, `${base}.code.${platform}`, [...ids], out);
  }
}

/**
 * Two slots of the component that the platform's `code.slots` maps to the same parameter (a slot with no
 * entry keeps its `id` as the parameter) would generate the same argument twice: the entry, and each
 * case of its `variants`, is checked as the sheet is read (the case's `slots` on top of the entry's).
 */
function parameterClashes(
  pkg: Package,
  entry: NonNullable<SpecAnnotationType['code']>[string],
  at: string,
  ids: readonly string[],
  out: Collector,
): void {
  const clash = (map: Readonly<Record<string, string>>, where: string): void => {
    const seen = new Map<string, string>();
    for (const id of ids) {
      const parameter = map[id] ?? id;
      const first = seen.get(parameter);
      if (first !== undefined)
        out.error(pkg.specPath, `${where}.slots.${id}`, 'library.slotParameterRepeated', {
          parameter,
          first,
          second: id,
        });
      else seen.set(parameter, id);
    }
  };
  clash(entry.slots ?? {}, at);
  for (const [value, kase] of Object.entries(entry.variants?.cases ?? {}))
    clash({ ...entry.slots, ...kase.slots }, `${at}.variants.cases.${value}`);
}

/** The slot ids of a `code` entry (and of its `variants` cases) with the path of each one. */
function codeSlotEntries(
  entry: NonNullable<SpecAnnotationType['code']>[string],
  at: string,
): [string, string][] {
  const found = Object.keys(entry.slots ?? {}).map((id): [string, string] => [
    id,
    `${at}.slots.${id}`,
  ]);
  for (const [value, kase] of Object.entries(entry.variants?.cases ?? {})) {
    for (const id of Object.keys(kase.slots ?? {}))
      found.push([id, `${at}.variants.cases.${value}.slots.${id}`]);
  }
  return found;
}

function typeCoherence(
  pkg: Package,
  type: SpecAnnotationType,
  base: string,
  out: Collector,
  used: Map<string, string>,
  nest: NestingEnv,
): void {
  if (type.component === undefined) return;
  const path = pkg.resolve(type.component);
  const other = used.get(path);
  if (other !== undefined) {
    out.warning(pkg.specPath, `${base}.component`, 'library.componentAlreadyUsed', {
      path,
      typeId: other,
    });
  } else {
    used.set(path, type.id);
  }
  const component = pkg.components.get(path);
  if (component === undefined) return;

  // The origin's `slot` names one of the component's slots (by their `name`).
  const slots = componentSlots(component);
  (type.sources ?? []).forEach((source, index) => {
    if (source.slot === undefined) return;
    const at = `${base}.sources[${index}].slot`;
    if (slots.length === 0) {
      out.error(pkg.specPath, at, 'library.noSlot', { path });
    } else if (!slots.some((slot) => slot.name === source.slot)) {
      out.error(pkg.specPath, at, 'library.slotMismatch', {
        path,
        slot: slots.map((slot) => slot.name ?? '').join(', '),
        expected: source.slot,
      });
    }
  });

  slotCoherence(pkg, type, base, slots, out);

  const keys = new Set(type.fields.map((f) => f.key));
  const raw = pkg.componentJson.get(path);
  const rawTemplate = isRecord(raw) ? raw.template : undefined;
  const where = fieldReferences(rawTemplate, 'template');
  // The root `weight` and `sizing` cite fields too (LG6, #2921): their citations point at them, not at the template.
  if (isRecord(raw))
    for (const root of ['weight', 'sizing'] as const)
      for (const [key, at] of fieldReferences(raw[root], root))
        if (!where.has(key)) where.set(key, at);
  const used2 = collectFieldKeys(component);
  let from = out.issues.length;
  for (const key of used2) {
    if (keys.has(key)) continue;
    out.error(path, where.get(key) ?? 'template', 'library.fieldUndeclared', {
      key,
      typeId: type.id,
    });
  }
  remapIssues(pkg, path, out.issues, from);
  containerNameChecks(pkg, type, path, raw, out);
  // The `tokenRefs` already come with the written file's path (`parseComponent`).
  tokenChecks(pkg, path, out);
  framePinChecks(pkg, path, component, out);
  from = out.issues.length;
  const innerUsed = repeatChecks(type, path, rawTemplate, out);
  rowsChecks(type, path, rawTemplate, out);
  imageChecks(type, path, rawTemplate, out);
  remapIssues(pkg, path, out.issues, from);
  from = out.issues.length;
  out.issues.push(...componentNodeIssues(nest, type, path, component));
  remapIssues(pkg, path, out.issues, from);
  for (const [key, value] of Object.entries(component.preview ?? {})) {
    const field = type.fields.find((f) => f.key === key);
    if (field === undefined) {
      out.warning(path, `preview.${key}`, 'library.previewNoField', {
        typeId: type.id,
        key,
      });
    } else if (field.type === 'table') {
      previewRows(type, field, key, value, path, out);
    } else if (Array.isArray(value)) {
      out.warning(path, `preview.${key}`, 'library.previewNotTable', {
        key,
        typeId: type.id,
      });
    }
  }
  inheritChecks(type, path, component.inherit, out, offeredNames(pkg));
  const drawn = new Set([...used2, ...innerUsed]);
  const coded = fieldsUsedByCode(type);
  type.fields.forEach((field, index) => {
    const at = `${base}.fields[${index}]`;
    const params = { key: field.key, typeId: type.id, path };
    // `codeOnly` (v24): a deliberately non-visual field. It is not "forgotten", and drawing it is the odd case.
    if (field.codeOnly === true) {
      if (drawn.has(field.key))
        out.warning(pkg.specPath, at, 'library.codeOnlyDrawn', params);
      return;
    }
    // A field the drawing does not use but the `code` does (modifiers, accessibility description)
    // is not a forgotten field: it exists for the code.
    if (drawn.has(field.key) || coded.has(field.key)) return;
    out.warning(pkg.specPath, at, 'library.fieldUnused', params);
  });
}

/**
 * The paths that the citation checks (field, `repeat`, `$rows`, image, icon) give in the component
 * as read, with the variables replaced, become those of the written file (`$var(<name>)` in place
 * of the use). Applies only to the problems of `file` after `from`.
 */
function remapIssues(
  pkg: Package,
  file: string,
  issues: LibraryIssue[],
  from: number,
): void {
  const rewrite = pkg.componentRewrite.get(file);
  if (rewrite === undefined) return;
  for (let i = from; i < issues.length; i++) {
    const issue = issues[i] as LibraryIssue;
    if (issue.file === file) issues[i] = { ...issue, path: rewrite(issue.path) };
  }
}

/**
 * Fields of the type that the `code` (of any platform, with the `variants` cases) uses: key of
 * `params` or of `values`, the `field` of `variants` or a whole word of the `notes`. The `notes`
 * are where the `code` explains how a field becomes a modifier or an argument.
 */
function fieldsUsedByCode(type: SpecAnnotationType): Set<string> {
  const used = new Set<string>();
  const notes: string[] = [];
  const take = (entry: {
    params?: Record<string, string>;
    values?: Record<string, unknown>;
    notes?: string;
  }): void => {
    for (const key of Object.keys(entry.params ?? {})) used.add(key);
    for (const key of Object.keys(entry.values ?? {})) used.add(key);
    if (entry.notes !== undefined) notes.push(entry.notes);
  };
  for (const entry of Object.values(type.code ?? {})) {
    take(entry);
    if (entry.variants === undefined) continue;
    used.add(entry.variants.field);
    for (const kase of Object.values(entry.variants.cases)) take(kase);
  }
  const text = notes.join('\n');
  for (const field of type.fields) {
    const escaped = field.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(?<![\\w$])${escaped}(?![\\w$])`).test(text)) used.add(field.key);
  }
  return used;
}

const offeredCache = new WeakMap<Package, ReadonlySet<string>>();

/** Collects the `provide` names of every `frame` and `component` node under `node` (a slot's own `provide` does not count). */
function collectOffered(node: unknown, into: Set<string>): void {
  if (Array.isArray(node)) {
    for (const item of node) collectOffered(item, into);
    return;
  }
  if (!isRecord(node)) return;
  if ((node.type === 'frame' || node.type === 'component') && isRecord(node.provide))
    for (const name of Object.keys(node.provide)) into.add(name);
  for (const value of Object.values(node)) collectOffered(value, into);
}

/**
 * The names that the frames and `component` nodes of the whole package offer (decision 11 of #2405): every
 * template, `repeat` templates and slot fallbacks included. A slot's `provide` never reaches `inherit`.
 */
function offeredNames(pkg: Package): ReadonlySet<string> {
  const cached = offeredCache.get(pkg);
  if (cached !== undefined) return cached;
  const names = new Set<string>();
  for (const json of pkg.componentJson.values())
    if (isRecord(json)) collectOffered(json.template, names);
  offeredCache.set(pkg, names);
  return names;
}

/**
 * The `inherit` of the component file (decision 4 of #3286): each key is a field of the type, and not a `table`
 * or `ref` one. At `inherit.<key>` of the file. It does not relax `required`: that is the node's `values` check.
 * A name that no frame or `component` node of the package offers is a warning (decision 11 of #2405).
 */
function inheritChecks(
  type: SpecAnnotationType,
  path: string,
  inherit: Readonly<Record<string, string>> | undefined,
  out: Collector,
  offered: ReadonlySet<string>,
): void {
  for (const [key, name] of Object.entries(inherit ?? {})) {
    const field = type.fields.find((f) => f.key === key);
    if (field === undefined)
      out.error(path, `inherit.${key}`, 'library.inheritNoField', {
        typeId: type.id,
        key,
      });
    else if (field.type === 'table' || field.type === 'ref')
      out.error(path, `inherit.${key}`, 'library.inheritFieldKind', { key });
    else if (!offered.has(name))
      out.warning(path, `inherit.${key}`, 'library.inheritNotOffered', { name });
  }
}

/** The `preview` of a `table` field is a list of rows, and the rows' columns exist. */
function previewRows(
  type: SpecAnnotationType,
  field: Extract<SpecField, { type: 'table' }>,
  key: string,
  value: unknown,
  path: string,
  out: Collector,
): void {
  if (value === null) return;
  if (!Array.isArray(value)) {
    out.warning(path, `preview.${key}`, 'library.previewTableNotList', {
      key,
      typeId: type.id,
    });
    return;
  }
  const columns = new Set(field.columns.map((c) => c.key));
  value.forEach((row: unknown, i) => {
    if (!isRecord(row)) return;
    for (const column of Object.keys(row)) {
      if (column === '_id' || columns.has(column)) continue;
      out.warning(
        path,
        `preview.${key}[${i}].${column}`,
        'library.previewColumnUnknown',
        {
          column,
          key,
          typeId: type.id,
        },
      );
    }
  });
}

/** The error code of a rows node whose field is not a table: the `polyline`, a `$join` (its body is at `….$join`) or a `repeat`. */
function notTableCode(
  node: Record<string, unknown>,
  at: string,
): 'library.polylineNotTable' | 'library.joinNotTable' | 'library.repeatNotTable' {
  if (node.type === 'polyline') return 'library.polylineNotTable';
  return at.endsWith('.$join') ? 'library.joinNotTable' : 'library.repeatNotTable';
}

/**
 * The drawing's `repeat`s, `polyline`s and `$join`s: the cited field is a `table` of the type (error if it exists
 * and is not) and the row's expressions (the `template` of a `repeat` or a `$join`, the `x` and `y` of a `polyline`)
 * only read columns of that table or fields of the type (error on the others). Returns the type's
 * field keys (that are not columns) read in them, for the unused-field warning.
 */
function repeatChecks(
  type: SpecAnnotationType,
  path: string,
  rawTemplate: unknown,
  out: Collector,
): Set<string> {
  const fields = new Map(type.fields.map((f) => [f.key, f]));
  const innerUsed = new Set<string>();
  for (const { path: at, node } of repeatNodes(rawTemplate, 'template')) {
    const key = typeof node.field === 'string' ? node.field : undefined;
    const table = key === undefined ? undefined : fields.get(key);
    // A nonexistent field was already pointed out ("the drawing uses the field ..., which the type does not declare").
    if (table !== undefined && table.type !== 'table') {
      out.error(path, `${at}.field`, notTableCode(node, at), {
        key: key ?? '',
        fieldType: table.type,
        typeId: type.id,
      });
    }
    const columns = new Set(
      table?.type === 'table' ? table.columns.map((c) => c.key) : [],
    );
    const inner = new Map<string, string>();
    for (const rowKey of rowScopeKeys(node))
      fieldReferences(node[rowKey], `${at}.${rowKey}`, inner);
    for (const [name, where] of inner) {
      if (columns.has(name)) continue;
      const own = fields.get(name);
      if (own === undefined) {
        if (table?.type === 'table') {
          out.error(path, where, 'library.repeatRowUnknownColumn', {
            name,
            key: key ?? '',
            typeId: type.id,
          });
        } else {
          out.error(path, where, 'library.repeatRowUnknown', { name, typeId: type.id });
        }
      } else {
        innerUsed.add(name);
      }
    }
  }
  return innerUsed;
}

/** `$rows` counts the rows of a `table` of the type (a field of another kind is an error; a nonexistent one was already pointed out). */
function rowsChecks(
  type: SpecAnnotationType,
  path: string,
  rawTemplate: unknown,
  out: Collector,
): void {
  const fields = new Map(type.fields.map((f) => [f.key, f]));
  for (const { key, path: at } of rowsReferences(rawTemplate, 'template')) {
    const field = fields.get(key);
    if (field !== undefined && field.type !== 'table')
      out.error(path, at, 'library.rowsNotTable', {
        key,
        fieldType: field.type,
        typeId: type.id,
      });
  }
}

/**
 * The `src` of an `image` node bound to a field (`{ "$field": k }`) reads a text: outside a
 * `repeat`, `k` is a `string` field of the type; inside, it is a `string` column of the `repeat`'s
 * `table` (which shadows the type's field) or, if not a column, a `string` field of the type. A
 * nonexistent key is already pointed out by the other checks; no origin is declared.
 */
function imageChecks(
  type: SpecAnnotationType,
  path: string,
  rawTemplate: unknown,
  out: Collector,
): void {
  const fields = new Map(type.fields.map((f) => [f.key, f]));
  for (const { srcPath, key, repeat } of imageFieldNodes(
    rawTemplate,
    'template',
    undefined,
  )) {
    const table = repeat === undefined ? undefined : fields.get(String(repeat.field));
    const column =
      table?.type === 'table' ? table.columns.find((c) => c.key === key) : undefined;
    if (column !== undefined) {
      if (column.type !== 'string') {
        out.error(path, srcPath, 'library.imageColumnNotString', {
          key,
          table: table?.key ?? '',
          typeId: type.id,
          fieldType: column.type,
        });
      }
      continue;
    }
    const own = fields.get(key);
    if (own !== undefined && own.type !== 'string') {
      out.error(path, srcPath, 'library.imageFieldNotString', {
        key,
        fieldType: own.type,
        typeId: type.id,
      });
    }
  }
}

/** What the role-step check reads from the previous version. */
interface RoleReferences {
  readonly version: number;
  /** type id (in the previous version) → role ids. */
  readonly before: ReadonlyMap<string, ReadonlySet<string>>;
  /** new type id → old id, from the migration's `rename-type`s. */
  readonly renamedFrom: ReadonlyMap<string, string>;
  readonly warn: (
    path: string,
    code: ModelMessageTemplateCode,
    params: Readonly<Record<string, string | number>>,
  ) => void;
}

/**
 * `rename-role.from` and `remove-role.role` that were not roles of the owner type in the previous
 * version (warning). The owner is read by the id it had before a `rename-type`; an owner that did
 * not exist becomes a warning on the type. The other steps do not cite an old role.
 */
function roleReference(step: SpecMigrationStep, at: string, refs: RoleReferences): void {
  if (step.op !== 'rename-role' && step.op !== 'remove-role') return;
  const role = step.op === 'rename-role' ? step.from : step.role;
  const roles = refs.before.get(refs.renamedFrom.get(step.type) ?? step.type);
  if (roles === undefined) {
    refs.warn(`${at}.type`, 'library.typeNotInVersion', {
      typeId: step.type,
      version: refs.version,
    });
  } else if (!roles.has(role)) {
    refs.warn(
      step.op === 'rename-role' ? `${at}.from` : `${at}.role`,
      'library.roleNotInVersion',
      { role, typeId: step.type, version: refs.version },
    );
  }
}

/**
 * `add-field` of a field that the previous version already has, with no `remove-field` (or `rename-field`
 * away from it) before it in the same migration: nothing enters, so the step is probably misplaced (warning).
 */
function addFieldReference(
  steps: readonly SpecMigrationStep[],
  index: number,
  fields: ReadonlyMap<string, SpecField> | undefined,
  warn: (
    code: 'library.fieldAlreadyInVersion',
    params: Record<string, string | number>,
  ) => void,
  version: number,
): void {
  const step = steps[index];
  if (step?.op !== 'add-field' || !fields?.has(step.field)) return;
  const cleared = steps
    .slice(0, index)
    .some(
      (s) =>
        (s.op === 'remove-field' && s.type === step.type && s.field === step.field) ||
        (s.op === 'rename-field' && s.type === step.type && s.from === step.field),
    );
  if (!cleared)
    warn('library.fieldAlreadyInVersion', {
      key: step.field,
      typeId: step.type,
      version,
    });
}

/** Steps of the migration leaving the previous version that cite what did not exist in it (warning). */
function migrationReferences(
  previous: Spec,
  spec: Spec,
  out: Collector,
  specPath: string,
): void {
  const index = (spec.migrations ?? []).findIndex((m) => m.from === previous.version);
  const migration = spec.migrations?.[index];
  if (migration === undefined) return;
  const before = new Map<string, Map<string, SpecField>>();
  eachType(previous, (type) => before.set(type.id, fieldKeys(type)));
  const renamedFrom = new Map<string, string>();
  for (const step of migration.steps) {
    if (step.op === 'rename-type') renamedFrom.set(step.to, step.from);
  }
  const rolesBefore = new Map<string, Set<string>>();
  eachType(previous, (type) =>
    rolesBefore.set(type.id, new Set((type.childRoles ?? []).map((r) => r.id))),
  );
  const roleRefs: RoleReferences = {
    version: previous.version,
    before: rolesBefore,
    renamedFrom,
    warn: (path, code, params) => out.warning(specPath, path, code, params),
  };
  const missingType = (id: string, at: string): void =>
    out.warning(specPath, at, 'library.typeNotInVersion', {
      typeId: id,
      version: previous.version,
    });
  const oldType = (step: Extract<SpecMigrationStep, { type: string }>, at: string) => {
    const fields = before.get(renamedFrom.get(step.type) ?? step.type);
    if (fields === undefined) missingType(step.type, `${at}.type`);
    return fields;
  };

  migration.steps.forEach((step, si) => {
    const at = `migrations[${index}].steps[${si}]`;
    if (step.op === 'rename-type') {
      if (!before.has(step.from)) missingType(step.from, `${at}.from`);
    } else if (step.op === 'remove-type') {
      if (!before.has(step.type)) missingType(step.type, `${at}.type`);
    } else if (
      step.op === 'rename-field' ||
      step.op === 'remove-field' ||
      step.op === 'copy-field'
    ) {
      const fields = oldType(step, at);
      const key = step.op === 'remove-field' ? step.field : step.from;
      const keyPath = step.op === 'remove-field' ? `${at}.field` : `${at}.from`;
      if (fields !== undefined && !fields.has(key)) {
        out.warning(specPath, keyPath, 'library.fieldNotInVersion', {
          key,
          typeId: step.type,
          version: previous.version,
        });
      }
    } else if (step.op === 'add-field') {
      const fields = before.get(renamedFrom.get(step.type) ?? step.type);
      addFieldReference(
        migration.steps,
        si,
        fields,
        (code, params) => out.warning(specPath, `${at}.field`, code, params),
        previous.version,
      );
    } else if (step.op === 'map-values') {
      const fields = oldType(step, at);
      if (fields === undefined) return;
      const field = fields.get(step.field);
      if (field === undefined) {
        out.warning(specPath, `${at}.field`, 'library.fieldNotInVersion', {
          key: step.field,
          typeId: step.type,
          version: previous.version,
        });
        return;
      }
      const options = field.type === 'enum' ? field.options : [];
      for (const value of Object.keys(step.values)) {
        if (!options.includes(value)) {
          out.warning(specPath, `${at}.values.${value}`, 'library.optionNotInVersion', {
            value,
            field: step.field,
            version: previous.version,
          });
        }
      }
    } else {
      roleReference(step, at, roleRefs);
    }
  });
}

function versionContract(
  previous: Spec,
  spec: Spec,
  specPath: string,
  out: Collector,
): void {
  if (previous.id !== spec.id) {
    out.error(specPath, 'id', 'library.versionOtherSpec', {
      previous: previous.id,
      id: spec.id,
    });
    return;
  }
  if (spec.version <= previous.version) {
    out.error(specPath, 'version', 'library.versionNotGrown', {
      previous: previous.version,
      version: spec.version,
    });
  }
  for (const change of missingMigrations(previous, spec)) {
    out.passError(specPath, change.path, change.message, change);
  }
  migrationReferences(previous, spec, out, specPath);
}

function level2(
  pkg: Package,
  previous: Spec | undefined,
  out: Collector,
): Map<string, unknown> {
  const { spec, specPath } = pkg;
  const used = new Map<string, string>();
  const jsons = new Map<string, unknown>();
  const seen = new Set<string>();
  const nest = nestingEnv(spec, (type) =>
    type.component === undefined
      ? undefined
      : pkg.components.get(pkg.resolve(type.component)),
  );
  patternNodeChecks(pkg, nest, out);
  eachType(spec, (type, base) => {
    typeCoherence(pkg, type, base, out, used, nest);
    (type.examples ?? []).forEach((example, index) => {
      if (example.file === undefined) return;
      readJsonFile(
        pkg,
        example.file,
        `${base}.examples[${index}].file`,
        jsons,
        out,
        seen,
      );
    });
  });

  for (const [path, json] of pkg.componentJson) {
    const template = isRecord(json) ? json.template : undefined;
    const from = out.issues.length;
    out.issues.push(
      ...iconLiteralIssues(path, iconNodes(template), pkg.icons, pkg.iconsPath),
    );
    remapIssues(pkg, path, out.issues, from);
  }

  (spec.fonts ?? []).forEach((font, index) => {
    const path = pkg.resolve(font.file);
    if (pkg.byPath.has(path)) return;
    out.warning(specPath, `fonts[${index}].file`, 'library.fontMissing', {
      family: font.family,
      path,
    });
  });

  const typeIds = new Set<string>();
  eachType(spec, (type) => typeIds.add(type.id));
  (spec.origins ?? []).forEach((origin, oi) => {
    (origin.screen?.roots ?? []).forEach((root, ri) => {
      if (root.scrim !== undefined && !typeIds.has(root.scrim)) {
        out.error(
          specPath,
          `origins[${oi}].screen.roots[${ri}].scrim`,
          'library.scrimMissing',
          { typeId: root.scrim },
        );
      }
    });
    (origin.examples ?? []).forEach((example, ei) => {
      readJsonFile(
        pkg,
        example.file,
        `origins[${oi}].examples[${ei}].file`,
        jsons,
        out,
        seen,
      );
    });
  });

  if (previous !== undefined) versionContract(previous, spec, specPath, out);
  return jsons;
}

// ---------------------------------------------------------------------------------------
// Level 3: enum options outside the icon set
// ---------------------------------------------------------------------------------------

function iconOptionChecks(pkg: Package): LibraryIssue[] {
  const out: LibraryIssue[] = [];
  eachType(pkg.spec, (type, base) => {
    out.push(...iconFieldIssues(pkg.specPath, type, base, pkg.icons));
    if (type.component === undefined) return;
    const json = pkg.componentJson.get(pkg.resolve(type.component));
    const nodes: IconNodeRef[] = iconNodes(isRecord(json) ? json.template : undefined);
    out.push(...iconOptionIssues(pkg.specPath, type, base, nodes, pkg.icons));
  });
  return out;
}

// ---------------------------------------------------------------------------------------
// Entry
// ---------------------------------------------------------------------------------------

/** The library documents (`documents`) enter the count of distinct documents. */
function addLibraryDocuments(spec: Spec, pkg: Package, docs: Set<string>): void {
  for (const { doc } of spec.documents ?? []) {
    docs.add(typeof doc === 'string' ? pkg.resolve(doc) : `${doc.repo}\u0000${doc.path}`);
  }
}

function summarize(
  spec: Spec | undefined,
  pkg: Package | undefined,
  level: 1 | 2 | 3,
): LibraryReport['summary'] {
  if (spec === undefined || pkg === undefined) {
    return { level, types: 0, components: 0, docs: 0, examples: 0, fonts: 0, images: 0 };
  }
  const components = new Set<string>();
  const docs = new Set<string>();
  let types = 0;
  let examples = 0;
  eachType(spec, (type) => {
    types += 1;
    if (type.component !== undefined) components.add(pkg.resolve(type.component));
    if (typeof type.doc === 'string') docs.add(pkg.resolve(type.doc));
    // Document in an external repository (docRepos): counts too, by repository and path.
    else if (type.doc !== undefined) docs.add(`${type.doc.repo}\u0000${type.doc.path}`);
    examples += type.examples?.length ?? 0;
  });
  for (const origin of spec.origins ?? []) examples += origin.examples?.length ?? 0;
  addLibraryDocuments(spec, pkg, docs);
  return {
    level,
    types,
    components: components.size,
    docs: docs.size,
    examples,
    fonts: spec.fonts?.length ?? 0,
    images: pkg.citedImages.size,
  };
}

function report(
  issues: readonly LibraryIssue[],
  spec: Spec | undefined,
  summary: LibraryReport['summary'],
): LibraryReport {
  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');
  return {
    ok: errors.length === 0,
    issues,
    errors,
    warnings,
    ...(spec === undefined ? {} : { spec }),
    summary,
  };
}

/** What levels 1 and 2 leave for the proofs of level 3 (or for the report, when level 3 is not asked). */
interface Structure {
  readonly pkg: Package;
  readonly byPath: ReadonlyMap<string, LibraryFile>;
  readonly level1: readonly LibraryIssue[];
  /** Empty when only level 1 was asked. */
  readonly level2: readonly LibraryIssue[];
  /** The JSON of each file level 2 read (external examples), by resolved path. */
  readonly jsons: ReadonlyMap<string, unknown>;
  readonly reached: 1 | 2;
}

/** Levels 1 and 2 (`wanted`): the report when there is no readable specialization, else what they found. */
function structure(
  input: LibraryInput,
  wanted: 1 | 2,
): { readonly report: LibraryReport } | { readonly structure: Structure } {
  const byPath = new Map<string, LibraryFile>();
  for (const file of input.files) if (!byPath.has(file.path)) byPath.set(file.path, file);

  const located = locateSpec(input.files, byPath, input.specPath);
  if ('issue' in located) {
    return {
      report: report([located.issue], undefined, summarize(undefined, undefined, 1)),
    };
  }
  const level1Out = new Collector();
  const pkg = level1(input.files, byPath, located.path, level1Out);
  if (pkg === undefined) {
    return {
      report: report(level1Out.issues, undefined, summarize(undefined, undefined, 1)),
    };
  }
  const level2Out = new Collector();
  const jsons = wanted >= 2 ? level2(pkg, input.previous, level2Out) : new Map();
  return {
    structure: {
      pkg,
      byPath,
      level1: level1Out.issues,
      level2: level2Out.issues,
      jsons,
      reached: wanted,
    },
  };
}

/** The report of the issues so far, with the highest level that ran. */
function structureReport(
  s: Structure,
  level3: readonly LibraryIssue[],
  reached: 1 | 2 | 3,
): LibraryReport {
  return report(
    [...s.level1, ...s.level2, ...level3],
    s.pkg.spec,
    summarize(s.pkg.spec, s.pkg, reached),
  );
}

/** The context the drawing proof receives (`drawingIssues` never reads disk or network). */
function drawingContext(input: LibraryInput, s: Structure): DrawingContext {
  const { pkg, byPath, jsons } = s;
  const specFile = byPath.get(pkg.specPath);
  const textFiles: TextFile[] = [];
  if (specFile?.text !== undefined) {
    textFiles.push({ path: specFile.path, text: specFile.text });
  }
  for (const file of input.files) {
    if (file.path === pkg.specPath || file.text === undefined) continue;
    if (file.path.toLowerCase().endsWith('.json')) {
      textFiles.push({ path: file.path, text: file.text });
    }
  }
  return {
    spec: pkg.spec,
    specPath: pkg.specPath,
    resolve: pkg.resolve,
    components: pkg.components,
    jsonOf: (path) => jsons.get(path),
    textFiles,
    icons: pkg.icons,
    hasFile: (path) => byPath.has(path),
  };
}

/**
 * The proofs of level 3 as steps (stage #4339): the first `next()` runs levels 1 and 2, then each
 * `next()` runs one step of the drawing proof (`drawingIssueSteps`: one drawing case of one type
 * in every mode) and `iconOptionChecks` is the last. `next()` gives `false` when none is left;
 * `report()` is the report of the issues known so far (`summary.level` 2 until the proofs end) and,
 * drained, deep-equals `validateLibrary(input)`. A plain object with no module state: two
 * libraries can be stepped interleaved.
 */
export interface LibraryProofSteps {
  /**
   * How many `next()` calls give `true`. Exact once the first one has run (levels 1 and 2 decide
   * what there is to prove); until then it counts only that one.
   */
  readonly total: number;
  /** Runs the next step; `false` when none is left. */
  next(): boolean;
  /**
   * The report so far; the full one once drained. Before the first `next()` it is empty at level 1:
   * that is "not started", never a verdict that the package is valid.
   */
  report(): LibraryReport;
}

export function libraryProofSteps(input: LibraryInput): LibraryProofSteps {
  let started = false;
  let found: Structure | undefined;
  let early: LibraryReport | undefined;
  let drawing: DrawingSteps | undefined;
  let iconsDone = false;
  let total = 1;
  const level3: LibraryIssue[] = [];

  // The report of the issues so far, rebuilt only after a step changed them (the host asks after
  // every slice).
  let cached: LibraryReport | undefined;

  const begin = (): void => {
    const result = structure(input, 2);
    if ('report' in result) {
      early = result.report;
      started = true;
      return;
    }
    const structureFound = result.structure;
    const steps = drawingIssueSteps(drawingContext(input, structureFound));
    // Set only after everything that can throw: a throw leaves the proof not started, so the next
    // call runs this step again (and throws again if it must), never ends as a valid proof.
    found = structureFound;
    drawing = steps;
    total = 1 + steps.total + 1;
    started = true;
    cached = undefined;
  };
  const advance = (): boolean => {
    if (found === undefined) return false;
    const issues = drawing?.next();
    if (issues !== undefined) {
      if (issues.length > 0) {
        level3.push(...issues);
        cached = undefined;
      }
      return true;
    }
    if (iconsDone) return false;
    // Marked done only after the checks returned: a throw leaves the proof unfinished, not "level 3".
    level3.push(...iconOptionChecks(found.pkg));
    iconsDone = true;
    cached = undefined;
    return true;
  };
  return {
    get total() {
      return total;
    },
    next() {
      if (!started) {
        begin();
        return true;
      }
      // A step that throws is not skipped: the same step runs (and throws) again on the next call.
      return advance();
    },
    report() {
      if (early !== undefined) return early;
      if (found === undefined) {
        return report([], undefined, summarize(undefined, undefined, 1));
      }
      cached ??= structureReport(found, level3, iconsDone ? 3 : 2);
      return cached;
    },
  };
}

/** Validates the package (the specialization's folder) already read; see the file header. */
export function validateLibrary(input: LibraryInput): LibraryReport {
  const wanted = input.level ?? 3;
  if (wanted === 3) {
    const steps = libraryProofSteps(input);
    for (let more = steps.next(); more; more = steps.next());
    return steps.report();
  }
  const result = structure(input, wanted);
  return 'report' in result
    ? result.report
    : structureReport(result.structure, [], result.structure.reached);
}
