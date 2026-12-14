import type {
  ComponentFile,
  Direction,
  FieldValue,
  FieldValues,
  ResolvedComponentField,
} from './components/componentFormat';
import { attachResolvedComponents, resolvedFields } from './components/nesting';
import { type Box, approximateMeasurer, instantiate } from './components/instantiate';
import { readPath } from './components/expressions';
import { isDirectionSensitive } from './components/direction';
import { containerReads, type InstanceContainer } from './components/container';
import type { SpecContainerClassSet } from './containerClasses';
import {
  type Library,
  type TextFile,
  drawingResources,
  loadLibrary,
  readInlineFormats,
} from './components/library';
import { type Origin, screenFromSource } from './components/origin';
import type { IconSet } from './components/icons';
import { fitComponentSize, resolveSizing, resolveWeight } from './components/sizing';
import {
  MODE_AXIS,
  createTokenTables,
  tokenAxes,
  type ResolvedTokens,
} from './components/tokens';
import type { LibraryIssue } from './library';
import { isRecord } from './isRecord';
import { fieldDefaults } from './fieldDefaults';
import { imageFieldRefs } from './libraryImages';
import { isPackageImagePath } from './components/imagePath';
import { libraryIssue } from './libraryIssue';
import { modelMessage, rawMessage, type ModelMessage } from './modelMessage';
import {
  MODEL_MESSAGE_TEMPLATES,
  fillTemplate,
  isModelMessageTemplateCode,
  templateMessage,
  type ModelMessageTemplateCode,
} from './messages';
import type { Spec, SpecAnnotationType } from './spec';

// Level 3 of the library validator: the drawing proof. It instantiates each component with the
// values of the `preview` and of each values example, at the size its materialization gives (decision 22 of
// #3136: the `hug` axes measured by the values, a field axis at its value, the others at `size`), and passes each
// external-system example through the declaration (`origins`). Pure: receives everything already
// read (`library.ts` builds the context) and never reads disk or network.
//
// Order of the issues (fixed, the tests depend on it): types in the specialization's order
// (layers and types in order); in each type with a valid component, first the `preview` (or the
// default values, when the component has no `preview`), then each values example, always at the
// materialized size (the `minSize` is not drawn: the warning about content larger than the box at it only
// serves whoever writes the component, not whoever views the preview); then the type's
// external-system examples; finally the example screens of each origin, in the order of
// `origins`.
//
// Text measurement is the approximate one (`approximateMeasurer`): whoever really draws uses the
// browser's, so the drawing engine's warnings carry `(approximate)` at the end.

/**
 * Size of the frame that receives the node of an external-system example (a component, not a
 * screen).
 */
const NODE_SCREEN = 1000;

/** Suffix of the warnings that depend on the text measurement. */
export const APPROXIMATE_SUFFIX = ' (approximate)';

export interface DrawingContext {
  readonly spec: Spec;
  readonly specPath: string;
  /** Path of a file cited by the specialization, relative to the package root. */
  readonly resolve: (ref: string) => string;
  /** Valid components, by resolved path. */
  readonly components: ReadonlyMap<string, ComponentFile>;
  /**
   * JSON already read from a file (external example), by resolved path; missing or invalid =
   * `undefined`.
   */
  readonly jsonOf: (path: string) => unknown;
  /** The package's `.json` files with text, the specialization first (feeds `loadLibrary`). */
  readonly textFiles: readonly TextFile[];
  /** The specialization's icon set (`icons`), when the file is valid. */
  readonly icons?: IconSet;
  /** Is the file (resolved path) in the package? Without it, no package image is reported missing. */
  readonly hasFile?: (path: string) => boolean;
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * The engine's "field not provided" for a field the type does not even declare: level 2 already
 * gave the error.
 */
const NOT_INFORMED_CODE: ModelMessageTemplateCode = 'engine.fieldMissing';

/**
 * The engine warning with the approximate-measure suffix (the warning goes in `detail`, which the
 * interface translates).
 */
const approximate = (message: ModelMessage): ModelMessage => {
  const params = { reason: message.text };
  const text = fillTemplate(MODEL_MESSAGE_TEMPLATES['engine.approximate'], params);
  return modelMessage('engine.approximate', params, text, message);
};

export function defaultValues(type: SpecAnnotationType): Record<string, FieldValue> {
  return fieldDefaults(type.fields);
}

/**
 * The warning that only appears in `rtl`: the engine's with the "in rtl" prefix (the warning goes
 * in `detail`, which the interface translates).
 */
const inRtl = (message: ModelMessage): ModelMessage => {
  const params = { reason: message.text };
  const text = fillTemplate(MODEL_MESSAGE_TEMPLATES['engine.inRtl'], params);
  return modelMessage('engine.inRtl', params, text, message);
};

/**
 * The warning that only a container class gives, with its prefix ("in container window=expanded: ..."): the
 * author sees which class to fix. The `container` is `<set>=<class>`.
 */
const inContainer = (message: ModelMessage, container: string): ModelMessage => {
  const params = { container, reason: message.text };
  const text = fillTemplate(MODEL_MESSAGE_TEMPLATES['engine.inContainer'], params);
  return modelMessage('engine.inContainer', params, text, message);
};

/** The case proved: one proof code per case and per whether there is a mode (see `drawCode`). */
type DrawKind = 'defaults' | 'preview' | 'example';

interface DrawCase {
  readonly kind: DrawKind;
  /** Name of the example (only in the `example` case). */
  readonly name?: string;
  readonly values: FieldValues;
  readonly file: string;
  readonly path: string;
}

function drawCases(
  type: SpecAnnotationType,
  component: ComponentFile,
  componentPath: string,
  specPath: string,
  basePath: string,
): DrawCase[] {
  const defaults = defaultValues(type);
  const cases: DrawCase[] = [
    component.preview === undefined
      ? { kind: 'defaults', values: defaults, file: componentPath, path: '' }
      : {
          kind: 'preview',
          values: { ...defaults, ...component.preview },
          file: componentPath,
          path: 'preview',
        },
  ];
  (type.examples ?? []).forEach((example, index) => {
    if (example.values === undefined) return;
    cases.push({
      kind: 'example',
      name: example.name,
      values: { ...defaults, ...example.values },
      file: specPath,
      path: `${basePath}.examples[${index}]`,
    });
  });
  return cases;
}

const DRAW_CODES = {
  defaults: ['library.draw.defaults', 'library.draw.defaultsMode'],
  preview: ['library.draw.preview', 'library.draw.previewMode'],
  example: ['library.draw.example', 'library.draw.exampleMode'],
} as const satisfies Record<
  DrawKind,
  readonly [ModelMessageTemplateCode, ModelMessageTemplateCode]
>;

/**
 * The case's message code, with or without a mode (one code per variant, whole text in the
 * catalog).
 */
function drawCode(kind: DrawKind, withMode: boolean): ModelMessageTemplateCode {
  return DRAW_CODES[kind][withMode ? 1 : 0];
}

/**
 * The passes in which the proof runs: one per entry of each axis of `tokens` (`modes` as the axis `mode`),
 * the other axes at their default (the sum of the entries, not the product), each with its resolved table
 * (through the same per-selection tables the drawing uses). The message cites the entry of the axis `mode`
 * as is and any other as `axis=entry`; without axes, a single pass, no mode in the message.
 */
function drawingModes(spec: Spec): DrawingMode[] {
  const tokens = spec.tokens;
  const tables = createTokenTables(tokens, {});
  const passes = [...tokenAxes(tokens)].flatMap(([axis, entries]) =>
    entries.map((entry) => ({
      mode: axis === MODE_AXIS ? entry : `${axis}=${entry}`,
      tokens: tables.get({ [axis]: entry }),
    })),
  );
  return passes.length === 0 ? [{}] : passes;
}

type DrawingMode = { mode?: string; tokens?: ResolvedTokens };

const sameBox = (a: Box, b: Box): boolean => a.width === b.width && a.height === b.height;

/**
 * The size the case's marking has once materialized (decision 22 of #3136): the `hug` axes measured by the
 * case's values (the root's limits apply, with the tokens of the given mode), a field axis at the case's
 * field value, and the fixed and `fill` axes at `size`. A component whose axes are all fixed or `fill` is
 * drawn at `size`, and so is one the fit cannot measure (its drawing then reports the failure).
 */
function materializedBox(
  component: ComponentFile,
  values: FieldValues,
  mode: DrawingMode | undefined,
): Box {
  const box: Box = { x: 0, y: 0, ...component.size };
  try {
    const tokens = mode?.tokens;
    const fit = fitComponentSize(component, values, {
      measure: approximateMeasurer,
      ...(tokens === undefined ? {} : { tokens }),
    });
    return fit === undefined ? box : { x: 0, y: 0, width: fit.width, height: fit.height };
  } catch {
    return box;
  }
}

/** The result of proving a case in a mode: the engine's warnings or the error of an exception. */
interface ModeResult {
  readonly mode: string | undefined;
  readonly box: Box;
  readonly texts: ModelMessage[];
  readonly error: string | undefined;
}

/**
 * Proves a case in each mode, at one size per mode, in `ltr` and then in `rtl`: the warning that
 * holds in every mode is reported once; an `rtl` one that the `ltr` of the same mode already gave
 * is not repeated, and what only `rtl` gives is reported with the "in rtl" prefix (a component
 * that overflows only in `rtl` is a problem of its own).
 */
function proveCase(
  type: SpecAnnotationType,
  component: ComponentFile,
  drawCase: DrawCase,
  modes: readonly DrawingMode[],
  boxes: readonly Box[],
  sets: readonly SpecContainerClassSet[],
  out: LibraryIssue[],
): void {
  const keys = new Set(type.fields.map((f) => f.key));
  const issue = (
    mode: string | undefined,
    box: Box,
    detail: ModelMessage,
    severity: 'warning' | 'error',
  ) =>
    libraryIssue(
      severity,
      drawCase.file,
      drawCase.path,
      drawCode(drawCase.kind, mode !== undefined),
      {
        typeId: type.id,
        ...(drawCase.name === undefined ? {} : { name: drawCase.name }),
        ...(mode === undefined ? {} : { mode }),
        size: `${box.width}×${box.height}`,
      },
      detail,
    );
  const run = (direction: Direction, container?: InstanceContainer): ModeResult[] =>
    modes.map(({ mode, tokens }, i): ModeResult => {
      try {
        const { messages } = instantiate(component, drawCase.values, boxes[i] as Box, {
          measure: approximateMeasurer,
          // The proof is the only reader of an intended overflow (decision 5 of #2913).
          reportIntended: true,
          ...(tokens === undefined ? {} : { tokens }),
          ...(direction === 'rtl' ? { direction } : {}),
          ...(container === undefined ? {} : { container }),
        });
        // The `sizing` warning does not depend on the text measurement or the direction: it is
        // reported without the `(approximate)` suffix and only in the `ltr` pass.
        const rootOptions = container === undefined ? {} : { container };
        const sizing =
          direction === 'rtl'
            ? []
            : [
                ...resolveSizing(component, drawCase.values, tokens, rootOptions)
                  .messages,
                ...resolveWeight(component, drawCase.values, tokens, rootOptions)
                  .messages,
              ];
        return {
          mode,
          box: boxes[i] as Box,
          texts: [
            ...messages
              .filter((m) => {
                const key = String(m.params.key ?? '');
                return m.code !== NOT_INFORMED_CODE || key === '' || keys.has(key);
              })
              .map(approximate),
            ...sizing,
          ],
          error: undefined,
        };
      } catch (error) {
        return { mode, box: boxes[i] as Box, texts: [], error: messageOf(error) };
      }
    });
  // The warning that holds in every mode is reported once, without a mode; what depends on the mode
  // cites the mode.
  const emit = (perMode: readonly ModeResult[]): void => {
    const first = boxes[0] as Box;
    const common =
      modes.length > 1 && boxes.every((b) => sameBox(b, first))
        ? (perMode[0]?.texts ?? []).filter((t) =>
            perMode.every(
              (m) => m.error === undefined && m.texts.some((x) => x.text === t.text),
            ),
          )
        : [];
    for (const message of common) out.push(issue(undefined, first, message, 'warning'));
    for (const { mode, box, texts, error } of perMode) {
      if (error !== undefined) {
        out.push(
          issue(mode, box, templateMessage('library.drawFailed', { error }), 'error'),
        );
        continue;
      }
      for (const message of texts) {
        if (!common.some((c) => c.text === message.text))
          out.push(issue(mode, box, message, 'warning'));
      }
    }
  };
  const ltr = run('ltr');
  emit(ltr);
  // The `rtl` pass only runs on the direction-sensitive component (`isDirectionSensitive`): on
  // the others it would cost double to repeat, mirrored, the same warnings as `ltr`.
  if (isDirectionSensitive(component)) emit(beyond(ltr, run('rtl'), inRtl));
  // A component that reads the container is proved once per class of each set it reads (the sum, not the
  // product) beside the pass without a container; only what a class gives beyond that pass is reported.
  for (const pass of containerPasses(component, sets))
    emit(
      beyond(ltr, run('ltr', pass.container), (message) =>
        inContainer(message, pass.label),
      ),
    );
}

interface ContainerPass {
  /** `<set>=<class>`, what the message cites. */
  readonly label: string;
  readonly container: InstanceContainer;
}

/** One pass per class of each set (declared by the specialization) that the component reads. */
function containerPasses(
  component: ComponentFile,
  sets: readonly SpecContainerClassSet[],
): ContainerPass[] {
  const reads = containerReads(component);
  return sets
    .filter((set) => reads.has(set.id))
    .flatMap((set) =>
      set.classes.map((cls) => ({
        label: `${set.id}=${cls.id}`,
        container: { classes: { [set.id]: cls.id } },
      })),
    );
}

/**
 * What another pass (`rtl`, a container class) gives beyond the `ltr` pass of the same mode: new warnings with
 * the pass's prefix (`wrap`); an error only that pass throws likewise.
 */
function beyond(
  base: readonly ModeResult[],
  other: readonly ModeResult[],
  wrap: (message: ModelMessage) => ModelMessage,
): ModeResult[] {
  return other.map((r, i) => {
    const first = base[i] as ModeResult;
    if (r.error !== undefined) {
      return {
        ...r,
        error: undefined,
        texts:
          first.error === undefined
            ? [wrap(templateMessage('library.drawFailed', { error: r.error }))]
            : [],
      };
    }
    const seen = new Set(first.texts.map((t) => t.text));
    return { ...r, texts: r.texts.filter((t) => !seen.has(t.text)).map(wrap) };
  });
}

/**
 * The keys of the `{ "$field": key }` leaves a `sizing` axis can land on: the expression itself, or a branch of a
 * `$switch` (each case and the `default`) or of an `$if` (`then` and `else`). A `$field` inside a computation
 * (`$mul`…) or a condition does not make the axis resizable.
 */
function landingKeys(expr: unknown): string[] {
  if (typeof expr !== 'object' || expr === null || Array.isArray(expr)) return [];
  const e = expr as Record<string, unknown>;
  if (typeof e.$field === 'string') return [e.$field];
  if ('$if' in e) return [...landingKeys(e.then), ...landingKeys(e.else)];
  if ('$switch' in e) {
    const cases = isRecord(e.cases) ? Object.values(e.cases) : [];
    return [...cases, e.default].flatMap(landingKeys);
  }
  return [];
}

/**
 * The warning for a `sizing` axis that reads a declared field that is not a `number` one: the axis falls back to
 * `size` and cannot be resized by a field (decision 22 of #3136). A field the type does not declare is the level 2
 * error and is not repeated here.
 */
function sizingFieldIssues(
  type: SpecAnnotationType,
  component: ComponentFile,
  componentPath: string,
  out: LibraryIssue[],
): void {
  for (const axis of ['width', 'height'] as const) {
    const seen = new Set<string>();
    for (const key of landingKeys(component.sizing?.[axis])) {
      const field = type.fields.find((f) => f.key === key);
      if (field === undefined || field.type === 'number' || seen.has(key)) continue;
      seen.add(key);
      out.push(
        libraryIssue('warning', componentPath, `sizing.${axis}`, 'library.sizingField', {
          typeId: type.id,
          axis,
          key,
        }),
      );
    }
  }
}

/**
 * Engine library to prove the external examples; `undefined` (and the reason) if it cannot be
 * built.
 */
function buildLibrary(ctx: DrawingContext): { library?: Library; reason?: string } {
  try {
    return { library: loadLibrary(ctx.textFiles) };
  } catch (error) {
    return { reason: messageOf(error) };
  }
}

/**
 * Library with the origin replaced by a synthetic one that reads the JSON `{ node }` as the sole
 * root of a large frame: only the node's drawing matters, not the declared origin's `screen`.
 */
export function nodeProbeLibrary(lib: Library, origin: Origin): Library {
  return {
    ...lib,
    origins: [
      {
        ...origin,
        screen: { width: NODE_SCREEN, height: NODE_SCREEN, roots: [{ path: 'node' }] },
      },
    ],
  };
}

/** Removes the `node.` that the synthetic frame puts in front of an origin warning's path. */
export const withoutNodePrefix = (message: string): string =>
  message.replace(/^node\.?/, '');

/** The translation error as `detail`: with a code, or the raw text (an engine exception). */
function errorDetail(
  result: { readonly error?: string; readonly errorMessage?: ModelMessage },
  strip: (text: string) => string = (text) => text,
): ModelMessage {
  return result.errorMessage ?? rawMessage(strip(result.error ?? ''));
}

/**
 * The origin warning without the `node.` that the synthetic frame puts in front of the path: the
 * parameter's `path` loses the prefix and the text is rebuilt (equal to `withoutNodePrefix(text)`).
 */
export function withoutNodePrefixMessage(message: ModelMessage): ModelMessage {
  const path = message.params.path;
  if (typeof path === 'string' && isModelMessageTemplateCode(message.code))
    return templateMessage(message.code, {
      ...message.params,
      path: withoutNodePrefix(path),
    });
  // Without `path` (or without translation): the text loses the prefix, as before, and no longer
  // has a code.
  const text = withoutNodePrefix(message.text);
  return text === message.text ? message : rawMessage(text);
}

/** The component with the icon set and the inline formats of the specialization (a `markup` item needs its format). */
function withDrawingResources(
  ctx: DrawingContext,
  component: ComponentFile,
): ComponentFile {
  const resources = drawingResources(
    ctx.icons,
    readInlineFormats(ctx.spec.inlineFormats),
  );
  return Object.keys(resources).length === 0 ? component : { ...component, ...resources };
}

/**
 * The valid components with the inner ones their `component` nodes draw (`resolvedComponents`,
 * decision 8 of #2093), by resolved path: level 3 draws a composed component as the app does.
 */
function nestedComponents(ctx: DrawingContext): ReadonlyMap<string, ComponentFile> {
  const byType = new Map<string, ComponentFile>();
  const paths = new Map<string, string>();
  const fields = new Map<string, ResolvedComponentField[]>();
  for (const layer of ctx.spec.layers)
    for (const type of layer.annotationTypes) {
      if (type.component === undefined) continue;
      const path = ctx.resolve(type.component);
      const component = ctx.components.get(path);
      if (component === undefined) continue;
      // The drawing resources go on every component before the inner ones are attached (decision 27 of #5128).
      byType.set(type.id, withDrawingResources(ctx, component));
      paths.set(type.id, path);
      fields.set(type.id, resolvedFields(type.fields));
    }
  const attached = attachResolvedComponents(byType, (id) => fields.get(id));
  const out = new Map(ctx.components);
  for (const [id, component] of attached) out.set(paths.get(id) as string, component);
  return out;
}

/** A string that names a package image, from a value of the case (trimmed like the engine does). */
const imagePathOf = (value: unknown): string | undefined =>
  typeof value === 'string' && isPackageImagePath(value.trim())
    ? value.trim()
    : undefined;

/** A record of the case's values (the values themselves, or a row) and where it sits. */
interface ValueScope {
  readonly record: Readonly<Record<string, unknown>>;
  readonly path: string;
}

/** A value by name: a key of the record, else a dotted path walking the objects (as the engine reads it). */
function valueAt(record: Readonly<Record<string, unknown>>, name: string): unknown {
  return readPath(record as FieldValues, name);
}

/**
 * The rows the `repeat`s around an image read, one level per table: the rows of `values[table]` and, at each
 * deeper level, the table of each row above (a column) or, when the row has none, the type's own table.
 */
function rowsAlong(
  values: Readonly<Record<string, unknown>>,
  tables: readonly string[],
  prefix: string,
): ValueScope[] {
  let level: ValueScope[] = [{ record: values, path: prefix }];
  for (const table of tables) {
    const next: ValueScope[] = [];
    for (const scope of level) {
      const own = valueAt(scope.record, table);
      const rows = Array.isArray(own) ? own : valueAt(values, table);
      if (!Array.isArray(rows)) continue;
      rows.forEach((row: unknown, index) => {
        if (isRecord(row))
          next.push({ record: row, path: `${scope.path}.${table}[${index}]` });
      });
    }
    level = next;
  }
  return level;
}

/** The texts a field value offers to an image `src` bound to `ref`: its own, or a column of the rows of the tables around it. */
function imageValueTexts(
  values: Readonly<Record<string, unknown>>,
  ref: { readonly key: string; readonly tables: readonly string[] },
  prefix: string,
): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  const own = imagePathOf(valueAt(values, ref.key));
  if (own !== undefined) out.push({ path: `${prefix}.${ref.key}`, text: own });
  if (ref.tables.length === 0) return out;
  for (const row of rowsAlong(values, ref.tables, prefix)) {
    const text = imagePathOf(valueAt(row.record, ref.key));
    if (text !== undefined) out.push({ path: `${row.path}.${ref.key}`, text });
  }
  return out;
}

/**
 * Warning for each value of a case (`preview` or an example) that an image `src` reads, names a
 * package image and is not in the package: the drawing shows the placeholder.
 */
function missingImageValues(
  ctx: DrawingContext,
  component: ComponentFile,
  values: Readonly<Record<string, unknown>> | undefined,
  at: { readonly file: string; readonly prefix: string },
): LibraryIssue[] {
  const { hasFile } = ctx;
  if (hasFile === undefined || values === undefined) return [];
  const out: LibraryIssue[] = [];
  const seen = new Set<string>();
  for (const ref of imageFieldRefs(component.template)) {
    for (const { path, text } of imageValueTexts(values, ref, at.prefix)) {
      const target = ctx.resolve(text);
      if (hasFile(target) || seen.has(path)) continue;
      seen.add(path);
      out.push(
        libraryIssue('warning', at.file, path, 'library.imageValueMissing', {
          path: target,
        }),
      );
    }
  }
  return out;
}

/**
 * What the steps share, built by the first one (the context work): the components with the inner
 * ones their `component` nodes draw, the passes of the proof and the engine library of the
 * external examples (built once, when one needs it).
 */
interface DrawingRun {
  readonly nested: ReadonlyMap<string, ComponentFile>;
  readonly modes: readonly DrawingMode[];
  /** The type's component as the proof draws it, once per path (caches keyed by identity stay warm). */
  readonly drawn: Map<string, ComponentFile>;
  /** The engine library; when it cannot be built, warns once (into `out`) and gives `undefined`. */
  readonly libraryOrWarn: (path: string, out: LibraryIssue[]) => Library | undefined;
}

/** One unit of the level-3 work: gives the issues of one drawing case (or one example). */
type DrawingStep = (run: DrawingRun) => LibraryIssue[];

/** The level-3 drawing proof as steps (see `drawingIssueSteps`). */
export interface DrawingSteps {
  /** How many steps there are; exact from the start (it counts the types and examples, not the work). */
  readonly total: number;
  /**
   * Runs the next step and gives its issues; `undefined` when none is left. A step that throws is
   * not skipped (`done` does not advance): the next call runs the same step again, so a failure
   * stays visible to a host that keeps stepping instead of ending as a finished proof.
   */
  next(): readonly LibraryIssue[] | undefined;
}

function createRun(ctx: DrawingContext): DrawingRun {
  let built: { library?: Library; reason?: string } | undefined;
  let warned = false;
  const libraryOrWarn = (path: string, out: LibraryIssue[]): Library | undefined => {
    built ??= buildLibrary(ctx);
    const { library: lib, reason } = built;
    if (lib === undefined && !warned) {
      warned = true;
      out.push(
        reason === undefined
          ? libraryIssue('warning', ctx.specPath, path, 'library.buildFailedUnknown')
          : libraryIssue('warning', ctx.specPath, path, 'library.buildFailed', {
              reason,
            }),
      );
    }
    return lib;
  };
  return {
    nested: nestedComponents(ctx),
    modes: drawingModes(ctx.spec),
    drawn: new Map(),
    libraryOrWarn,
  };
}

/** The type's component as the proof draws it: composed, with the icon set and the inline formats of the specialization. */
function drawnComponent(
  ctx: DrawingContext,
  run: DrawingRun,
  componentPath: string,
): ComponentFile {
  const cached = run.drawn.get(componentPath);
  if (cached !== undefined) return cached;
  const loaded = run.nested.get(componentPath) as ComponentFile;
  const drawn = withDrawingResources(ctx, loaded);
  run.drawn.set(componentPath, drawn);
  return drawn;
}

/** Where a type with a loaded component is, for its steps. */
interface TypeAt {
  readonly type: SpecAnnotationType;
  readonly basePath: string;
  readonly componentPath: string;
}

/** The type's external-system examples go through the declaration (`origins`): one proof each. */
function systemExampleIssues(
  ctx: DrawingContext,
  run: DrawingRun,
  at: TypeAt,
  out: LibraryIssue[],
): void {
  const { type, basePath } = at;
  const { specPath } = ctx;
  (type.examples ?? []).forEach((example, index) => {
    if (example.system === undefined || example.file === undefined) return;
    const path = `${basePath}.examples[${index}].file`;
    const json = ctx.jsonOf(ctx.resolve(example.file));
    if (json === undefined) return;
    const lib = run.libraryOrWarn(path, out);
    const origin = lib?.origins.find((o) => o.system === example.system);
    if (lib === undefined || origin === undefined) return;
    // The example's node goes to a synthetic origin that reads it as the sole root of a large
    // frame: only the node's drawing matters, not the declared origin's `screen`.
    const probe = nodeProbeLibrary(lib, origin);
    const result = screenFromSource(
      probe,
      { node: json },
      { system: origin.system, measure: approximateMeasurer, container: 'none' },
    );
    const params = { name: example.name, system: origin.system };
    const systemIssue = (severity: 'error' | 'warning', detail: ModelMessage) =>
      libraryIssue(severity, specPath, path, 'library.systemExample', params, detail);
    if (result.error !== undefined) {
      out.push(systemIssue('error', errorDetail(result, withoutNodePrefix)));
      return;
    }
    for (const message of result.messages)
      out.push(systemIssue('warning', withoutNodePrefixMessage(message)));
    const root = result.screen?.instances.find((i) => i.parentId === undefined);
    if (root !== undefined && root.typeId !== type.id) {
      out.push(
        libraryIssue('warning', specPath, path, 'library.systemExampleType', {
          ...params,
          found: root.typeId,
          typeId: type.id,
        }),
      );
    }
  });
}

/** The type's image values (the `preview` and each values example) and its system examples. */
function extrasStep(ctx: DrawingContext, at: TypeAt): DrawingStep {
  return (run) => {
    const { type, basePath, componentPath } = at;
    const component = drawnComponent(ctx, run, componentPath);
    const out = missingImageValues(ctx, component, component.preview, {
      file: componentPath,
      prefix: 'preview',
    });
    (type.examples ?? []).forEach((example, index) => {
      out.push(
        ...missingImageValues(ctx, component, example.values, {
          file: ctx.specPath,
          prefix: `${basePath}.examples[${index}].values`,
        }),
      );
    });
    systemExampleIssues(ctx, run, at, out);
    return out;
  };
}

/**
 * The step of one drawing case of the type, in every mode, at the size the marking has once
 * materialized; each mode measures with its own tokens (a `padding` or a `sizing` from a token
 * changes the size). The sizing-field check goes with the first case.
 */
function caseStep(
  ctx: DrawingContext,
  at: TypeAt,
  casesOf: () => readonly DrawCase[],
  index: number,
): DrawingStep {
  return (run) => {
    const { type, componentPath } = at;
    const component = drawnComponent(ctx, run, componentPath);
    const out: LibraryIssue[] = [];
    if (index === 0) sizingFieldIssues(type, component, componentPath, out);
    const drawCase = casesOf()[index];
    // `typeSteps` counts the cases on its own: a step past the list proves nothing.
    if (drawCase === undefined) return out;
    const { modes } = run;
    const boxes = modes.map((mode) => materializedBox(component, drawCase.values, mode));
    proveCase(
      type,
      component,
      drawCase,
      modes,
      boxes,
      ctx.spec.containerClasses ?? [],
      out,
    );
    return out;
  };
}

/** The steps of a type with a loaded component: each drawing case, then the image values and system examples. */
function typeSteps(ctx: DrawingContext, at: TypeAt): DrawingStep[] {
  const { type, basePath, componentPath } = at;
  let cases: readonly DrawCase[] | undefined;
  const casesOf = (): readonly DrawCase[] => {
    // The component here is only read for its `preview`, which the nesting leaves as it is.
    cases ??= drawCases(
      type,
      ctx.components.get(componentPath) as ComponentFile,
      componentPath,
      ctx.specPath,
      basePath,
    );
    return cases;
  };
  const count = 1 + (type.examples ?? []).filter((e) => e.values !== undefined).length;
  const steps: DrawingStep[] = [];
  for (let index = 0; index < count; index++)
    steps.push(caseStep(ctx, at, casesOf, index));
  steps.push(extrasStep(ctx, at));
  return steps;
}

/** The step of an origin's example screen. */
function originStep(
  ctx: DrawingContext,
  origin: NonNullable<Spec['origins']>[number],
  indexes: readonly [number, number],
): DrawingStep {
  return (run) => {
    const [oi, ei] = indexes;
    const example = (origin.examples ?? [])[ei];
    const out: LibraryIssue[] = [];
    if (example === undefined) return out;
    const path = `origins[${oi}].examples[${ei}].file`;
    const json = ctx.jsonOf(ctx.resolve(example.file));
    if (json === undefined) return out;
    const lib = run.libraryOrWarn(path, out);
    if (lib === undefined) return out;
    const result = screenFromSource(lib, json, {
      system: origin.system,
      measure: approximateMeasurer,
      container: 'none',
    });
    const params = { name: example.name, system: origin.system };
    const screenIssue = (severity: 'error' | 'warning', detail: ModelMessage) =>
      libraryIssue(severity, ctx.specPath, path, 'library.originScreen', params, detail);
    if (result.error !== undefined) {
      out.push(screenIssue('error', errorDetail(result)));
      return out;
    }
    for (const message of result.messages) out.push(screenIssue('warning', message));
    return out;
  };
}

/** Every step, in the order the issues come out (types in order, then the origins' screens). */
function drawingStepList(ctx: DrawingContext): DrawingStep[] {
  const steps: DrawingStep[] = [];
  ctx.spec.layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      if (type.component === undefined) return;
      const componentPath = ctx.resolve(type.component);
      if (!ctx.components.has(componentPath)) return;
      const basePath = `layers[${li}].annotationTypes[${ti}]`;
      steps.push(...typeSteps(ctx, { type, basePath, componentPath }));
    });
  });
  (ctx.spec.origins ?? []).forEach((origin, oi) => {
    (origin.examples ?? []).forEach((_, ei) =>
      steps.push(originStep(ctx, origin, [oi, ei])),
    );
  });
  return steps;
}

/**
 * The level-3 drawing work as steps (stage #4339): one step proves **one drawing case of one
 * type** (the preview or the defaults, or one example with `values`) in every mode, the type's
 * sizing-field check goes with its first case, another step holds the type's image values and
 * external-system examples, and one more each example screen of an origin. The context work
 * (`nestedComponents`, `drawingModes`) runs in the first step. Plain object, no module state: two
 * libraries can be stepped interleaved. Draining it gives `drawingIssues`, in the same order.
 */
export function drawingIssueSteps(ctx: DrawingContext): DrawingSteps {
  const steps = drawingStepList(ctx);
  let run: DrawingRun | undefined;
  let done = 0;
  return {
    total: steps.length,
    next() {
      const step = steps[done];
      if (step === undefined) return undefined;
      run ??= createRun(ctx);
      const issues = step(run);
      done += 1;
      return issues;
    },
  };
}

export function drawingIssues(ctx: DrawingContext): LibraryIssue[] {
  const steps = drawingIssueSteps(ctx);
  const out: LibraryIssue[] = [];
  for (let issues = steps.next(); issues !== undefined; issues = steps.next())
    for (const issue of issues) out.push(issue);
  return out;
}
