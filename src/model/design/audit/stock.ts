import type { ComponentDrawings } from '../../componentDrawings';
import { projectIndex } from '../../projectIndex';
import { typeOfAnnotation } from '../../specLookup';
import type { SpecField } from '../../spec';
import type {
  Annotation,
  ContainerBackground,
  Marking,
  Project,
  TypedValues,
} from '../../types';
import { colorTokenNames } from '../../containerBackground';
import { tokenKind } from '../../components/tokens';
import { tokenTablesOf } from '../../projectTokens';
import { TOLERANCE, round1, type DesignLibrary } from './scope';
import { drawnTexts } from './texts';
import type { DesignFinding } from './types';

// The instance drawn alone (stage #5441, phase C1, decision 24): an instance a finding names is drawn again, alone
// at top level on a neutral surface, with its own values except the `color` fields, and the same checks run on it.
// What the copy also has is the library's, not the screen's. Pure, no browser API: the caller draws the project
// this builds (`DesignAuditContext.drawStock`).

/** The id prefix of the stock markings (a real id never has it). */
export const STOCK_PREFIX = 'stock:';

/** One audited type: the stock marking that draws it with default values and the instances that use it. */
export interface StockType {
  readonly key: string;
  readonly spec: string;
  readonly type: string;
  readonly name: string;
  readonly stockId: string;
  readonly instances: readonly string[];
}

/** The project the stock drawings are made from, and what it stands for. */
export interface StockSetup {
  readonly project: Project;
  readonly containerId: string;
  readonly types: readonly StockType[];
  /** The type of each audited instance. */
  readonly typeOf: ReadonlyMap<string, StockType>;
}

const GAP = 1000;

/**
 * The surface a type is drawn on when the library has none: neutral white, not the screen's. A finding that the
 * container's own background causes (text of the background's color) is the screen's, so the copy must not inherit it.
 */
export const STOCK_BACKGROUND = '#ffffff';

/** The tokens the library paints its surface with, the first that is a color wins (as `catalogSurface` reads them). */
const SURFACE_TOKENS = ['surface', 'background'] as const;

/** A surface color: a color that paints something (`none` and `transparent` do not, as `catalogSurface` reads it). */
const isSurfaceColor = (value: string): boolean =>
  tokenKind(value) === 'color' && !/^(none|transparent)$/i.test(value.trim());

/**
 * The background of the alone copy (stage #5492, decision 20): the library's `surface` token, else `background`, as a
 * token reference, so each drawing mode resolves it to its own color (Material 3: `#FEF7FF` light, `#141218` dark);
 * white when the library declares neither as a color or the container has no library. Like a screen's own token
 * background, the token is read in the first applied specialization that declares it (`resolveBackground`).
 */
export function copyBackground(library: DesignLibrary | null): ContainerBackground {
  const table = tokenTablesOf(library?.spec.tokens)?.get(undefined);
  if (table === undefined) return STOCK_BACKGROUND;
  for (const name of SURFACE_TOKENS) {
    const value = table[name];
    if (typeof value === 'string' && isSurfaceColor(value)) return { $token: name };
  }
  return STOCK_BACKGROUND;
}

/** The first typed annotation of a marking, which is the one that makes it a component. */
function typedOf(project: Project, marking: Marking): Annotation | undefined {
  return (projectIndex(project).annotationsByMarking.get(marking.id) ?? []).find(
    (a) => a.type !== null,
  );
}

type Fielded = {
  readonly key: string;
  readonly type: string;
  readonly options?: readonly string[];
  readonly columns?: readonly Fielded[];
  readonly fields?: readonly Fielded[];
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** A token or option name compared by letters only: `on-primary` and `onPrimary` are the same color. */
const colorName = (name: string): string => name.replace(/[-_]/g, '').toLowerCase();

/**
 * Is the field a color the agent picks? A `color` field, or an enum named `color` whose options (but `custom`) are the
 * library's color tokens (Material 3's: `primary`, `onPrimary`, `scrim`, …, spelled in camel case where the tokens are
 * kebab case): both leave the type's default drawing out of the copy. An enum `color` of anything else stays.
 */
function isColorField(field: Fielded, tokens: ReadonlySet<string>): boolean {
  if (field.type === 'color') return true;
  if (field.type !== 'enum' || field.key !== 'color') return false;
  const options = (field.options ?? []).filter((o) => o !== 'custom');
  return options.length > 0 && options.every((o) => tokens.has(colorName(o)));
}

function stripField(
  field: Fielded,
  value: unknown,
  tokens: ReadonlySet<string>,
): unknown {
  if (field.type === 'table' && Array.isArray(value))
    return value.map((row) =>
      isRecord(row) ? valuesWithoutColors(field.columns ?? [], row, tokens) : row,
    );
  if (field.type === 'object' && isRecord(value))
    return valuesWithoutColors(field.fields ?? [], value, tokens);
  return value;
}

/**
 * The values with every color field (top level, table columns, object fields) left out: the type's default shows.
 * `tokens` are the library's color token names, `colorName`-normalized (see `libraryColorNames`); none = `color` fields only.
 */
export function valuesWithoutColors(
  fields: readonly SpecField[] | readonly Fielded[],
  values: Readonly<Record<string, unknown>>,
  tokens: ReadonlySet<string> = new Set(),
): Record<string, unknown> {
  const declared = fields as readonly Fielded[];
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    const field = declared.find((f) => f.key === key);
    if (field !== undefined && isColorField(field, tokens)) continue;
    out[key] = field === undefined ? value : stripField(field, value, tokens);
  }
  return out;
}

interface Group {
  first: Marking;
  annotation: Annotation;
  values: TypedValues;
  ids: string[];
}

/** The named instances grouped by (type, values without color), in the order they first appear. */
/** The color token names of the applied libraries, normalized. */
export const libraryColorNames = (project: Project): ReadonlySet<string> =>
  new Set(colorTokenNames(project).map(colorName));

function groupAlone(project: Project, subjects: readonly Marking[]): Map<string, Group> {
  const tokens = libraryColorNames(project);
  const byKey = new Map<string, Group>();
  for (const marking of subjects) {
    const annotation = typedOf(project, marking);
    if (annotation?.type == null) continue;
    const fields = typeOfAnnotation(project, annotation)?.type.fields ?? [];
    const values = valuesWithoutColors(
      fields,
      annotation.values ?? {},
      tokens,
    ) as TypedValues;
    const key = `${annotation.type.specId}/${annotation.type.typeId}#${JSON.stringify(values, (k, v) => (k === '_id' ? undefined : v))}`;
    const known = byKey.get(key);
    if (known === undefined)
      byKey.set(key, { first: marking, annotation, values, ids: [marking.id] });
    else known.ids.push(marking.id);
  }
  return byKey;
}

/** The stock marking of a type: the first instance's size at `y`, top level, with nothing that anchors or floats it. */
function stockMarking(first: Marking, id: string, container: string, y: number): Marking {
  const { slot: _slot, ...rest } = first;
  void _slot;
  return {
    ...rest,
    id,
    containerId: container,
    parentId: null,
    pageId: null,
    name: null,
    rect: { x: 0, y, width: first.rect.width, height: first.rect.height },
    floating: false,
    decorative: false,
    anchor: null,
  };
}

/** The annotation of a copy: the instance's type, layer and values, with the color fields left to the type's default. */
function stockAnnotation(
  annotation: Annotation,
  values: TypedValues,
  key: string,
  markingId: string,
): Annotation {
  return {
    ...annotation,
    id: `${STOCK_PREFIX}a:${key}`,
    markingId,
    name: null,
    parentAnnotationId: null,
    parentRole: null,
    values,
  };
}

/**
 * The alone project of a container: a copy of it (same size, classes, density and mode, on the given background: the library's surface, white by default)
 * holding one top level marking per (type, values without color), with the size of the first instance. `null` when no subject
 * is a typed instance.
 */
export function stockProject(
  project: Project,
  containerId: string,
  subjects: readonly Marking[],
  background: ContainerBackground = STOCK_BACKGROUND,
): StockSetup | null {
  const container = projectIndex(project).containers.get(containerId);
  const byKey = groupAlone(project, subjects);
  if (container === undefined || byKey.size === 0) return null;
  const stockContainer = `${STOCK_PREFIX}${containerId}`;
  const markings: Marking[] = [];
  const annotations: Annotation[] = [];
  const types: StockType[] = [];
  let y = 0;
  for (const [key, { first, annotation, values, ids }] of byKey) {
    const stockId = `${STOCK_PREFIX}${key}`;
    markings.push(stockMarking(first, stockId, stockContainer, y));
    annotations.push(stockAnnotation(annotation, values, key, stockId));
    y += first.rect.height + GAP;
    const { specId, typeId } = annotation.type!;
    types.push({
      key,
      spec: specId,
      type: typeId,
      name: typeOfAnnotation(project, annotation)?.type.name ?? typeId,
      stockId,
      instances: ids,
    });
  }
  const typeOf = new Map<string, StockType>();
  for (const type of types) for (const id of type.instances) typeOf.set(id, type);
  return {
    project: {
      ...project,
      containers: [
        ...project.containers,
        { ...container, id: stockContainer, background },
      ],
      markings: [...project.markings, ...markings],
      annotations: [...project.annotations, ...annotations],
    },
    containerId: stockContainer,
    types,
    typeOf,
  };
}

/**
 * What the caller draws: the stock project with only the stock markings. The screen's own markings are drawn once by
 * the caller already, so drawing them again would make the audit cost twice the project's.
 */
export function stockDrawingProject(setup: StockSetup): Project {
  return {
    ...setup.project,
    markings: setup.project.markings.filter((m) => m.id.startsWith(STOCK_PREFIX)),
    annotations: setup.project.annotations.filter((a) => a.id.startsWith(STOCK_PREFIX)),
  };
}

/** The text sizes (one decimal, ascending) each stock marking draws. */
export function stockSizes(
  setup: StockSetup,
  drawings: ComponentDrawings,
): ReadonlyMap<string, readonly number[]> {
  const out = new Map<string, readonly number[]>();
  for (const type of setup.types) {
    const drawing = drawings.get(type.stockId);
    if (drawing === undefined) continue;
    const sizes = new Set<number>();
    for (const text of drawnTexts(drawing))
      for (const s of text.sizes) sizes.add(round1(s));
    out.set(
      type.stockId,
      [...sizes].sort((a, b) => a - b),
    );
  }
  return out;
}

/** The text sizes of the default drawing of each instance's type, by instance id. */
export function stockSizesByInstance(
  setup: StockSetup,
  drawings: ComponentDrawings,
): ReadonlyMap<string, readonly number[]> {
  const byStock = stockSizes(setup, drawings);
  const out = new Map<string, readonly number[]>();
  for (const [id, type] of setup.typeOf) {
    const sizes = byStock.get(type.stockId);
    if (sizes !== undefined && sizes.length > 0) out.set(id, sizes);
  }
  return out;
}

/** Is `size` one of `sizes`? */
export const isStockSize = (
  size: number,
  sizes: readonly number[] | undefined,
): boolean => sizes?.some((s) => Math.abs(s - size) <= TOLERANCE) === true;

/** What a finding says apart from the text it quotes: two findings that agree on it are the same cause. */
function causeOf(f: DesignFinding): string {
  const { sample, ...measured } = f.measured as Record<string, unknown>;
  void sample;
  return JSON.stringify([f.check, f.rule, measured]);
}

/** The causes the alone copies have, by copy marking. */
function aloneCauses(alone: readonly DesignFinding[]): Map<string, Set<string>> {
  const own = new Map<string, Set<string>>();
  for (const f of alone) {
    if (f.markings.length !== 1) continue;
    const causes = own.get(f.markings[0]!) ?? new Set<string>();
    causes.add(causeOf(f));
    own.set(f.markings[0]!, causes);
  }
  return own;
}

/**
 * Drops from the screen's findings the ones about a single instance that the same instance drawn alone also has
 * (same check, rule and measure, the quoted text aside): they are the library's. The rest stay.
 */
export function withoutAloneFindings(
  setup: StockSetup,
  screen: readonly DesignFinding[],
  alone: readonly DesignFinding[],
): DesignFinding[] {
  const own = aloneCauses(alone);
  return screen.filter((f) => {
    const type = f.markings.length === 1 ? setup.typeOf.get(f.markings[0]!) : undefined;
    return type === undefined || own.get(type.stockId)?.has(causeOf(f)) !== true;
  });
}
