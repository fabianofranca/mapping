import type { ComponentDrawings } from '../../componentDrawings';
import { projectIndex } from '../../projectIndex';
import { typeOfAnnotation } from '../../specLookup';
import type { Annotation, Marking, Project } from '../../types';
import { TOLERANCE, round1 } from './scope';
import { drawnTexts } from './texts';
import { templateMessage } from '../../messages';
import type { DesignFinding, LibraryEntry } from './types';

// The library's own drawing apart (stage #4002, phase D3, decisions 5 and 30): each audited type is drawn once per
// audit with its default values, on a copy of the container, and the same checks run on it. What an instance shares
// with its type's default drawing is the library's, not the screen's. Pure, no browser API: the caller draws the
// project this builds (`DesignAuditContext.drawStock`).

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
 * The surface a type is drawn on: neutral white, not the screen's. A finding that the container's own background causes
 * (text of the background's color) is the screen's, so the stock copy must not inherit it.
 */
const STOCK_BACKGROUND = '#ffffff';

/** The first typed annotation of a marking, which is the one that makes it a component. */
function typedOf(project: Project, marking: Marking): Annotation | undefined {
  return (projectIndex(project).annotationsByMarking.get(marking.id) ?? []).find(
    (a) => a.type !== null,
  );
}

/** The audited instances grouped by type, in the order the types first appear. */
function groupByType(
  project: Project,
  subjects: readonly Marking[],
): Map<string, { first: Marking; annotation: Annotation; ids: string[] }> {
  const byKey = new Map<
    string,
    { first: Marking; annotation: Annotation; ids: string[] }
  >();
  for (const marking of subjects) {
    const annotation = typedOf(project, marking);
    if (annotation?.type == null) continue;
    const key = `${annotation.type.specId}/${annotation.type.typeId}`;
    const known = byKey.get(key);
    if (known === undefined)
      byKey.set(key, { first: marking, annotation, ids: [marking.id] });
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

/** The annotation of a stock marking: the instance's type and layer, and no values (the type's defaults). */
function stockAnnotation(
  annotation: Annotation,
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
    values: {},
  };
}

/**
 * The stock project of a container: a copy of it (same size, classes, density and mode, on a neutral white surface) holding one top
 * level marking per audited type, with the size of the type's first instance and no values. `null` when no subject
 * is a typed instance.
 */
export function stockProject(
  project: Project,
  containerId: string,
  subjects: readonly Marking[],
): StockSetup | null {
  const container = projectIndex(project).containers.get(containerId);
  const byKey = groupByType(project, subjects);
  if (container === undefined || byKey.size === 0) return null;
  const stockContainer = `${STOCK_PREFIX}${containerId}`;
  const markings: Marking[] = [];
  const annotations: Annotation[] = [];
  const types: StockType[] = [];
  let y = 0;
  for (const [key, { first, annotation, ids }] of byKey) {
    const stockId = `${STOCK_PREFIX}${key}`;
    markings.push(stockMarking(first, stockId, stockContainer, y));
    annotations.push(stockAnnotation(annotation, key, stockId));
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
        { ...container, id: stockContainer, background: STOCK_BACKGROUND },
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

/** The findings of the default drawings by stock marking and cause (the first of each cause stays). */
function ownCauses(
  stock: readonly DesignFinding[],
): Map<string, Map<string, DesignFinding>> {
  const own = new Map<string, Map<string, DesignFinding>>();
  for (const f of stock) {
    if (f.markings.length !== 1) continue;
    const byCause = own.get(f.markings[0]!) ?? new Map<string, DesignFinding>();
    if (!byCause.has(causeOf(f))) byCause.set(causeOf(f), f);
    own.set(f.markings[0]!, byCause);
  }
  return own;
}

/** What the screen's instances hold of a type's default drawing: the finding, and the instances that have it. */
type Held = Map<string, Map<string, { finding: DesignFinding; ids: Set<string> }>>;

/** The finding the default drawing of the finding's marking's type shares with it, and the type; else `undefined`. */
function sharedWith(
  setup: StockSetup,
  own: ReturnType<typeof ownCauses>,
  f: DesignFinding,
): { type: StockType; match: DesignFinding } | undefined {
  const type = f.markings.length === 1 ? setup.typeOf.get(f.markings[0]!) : undefined;
  const match = type === undefined ? undefined : own.get(type.stockId)?.get(causeOf(f));
  return type === undefined || match === undefined ? undefined : { type, match };
}

/** The entry of a type, or `undefined` when it brings nothing. */
function entryOf(
  type: StockType,
  held: Held,
  sizes: ReadonlyMap<string, readonly number[]>,
): LibraryEntry | undefined {
  const mine = [...(held.get(type.key)?.values() ?? [])];
  const typeSizes = sizes.get(type.instances.find((id) => sizes.has(id)) ?? '') ?? [];
  if (mine.length === 0 && typeSizes.length === 0) return undefined;
  const ids = new Set(mine.flatMap((m) => [...m.ids]));
  return {
    spec: type.spec,
    type: type.type,
    name: type.name,
    instances: ids.size > 0 ? ids.size : type.instances.length,
    findings: mine.map((m) => ({ ...m.finding, markings: [] })),
    sizes: [...typeSizes],
    ...(typeSizes.length === 0
      ? {}
      : {
          sizesText: templateMessage('design.library.sizes', {
            name: type.name,
            sizes: typeSizes.join(', '),
          }),
        }),
  };
}

/**
 * Splits the findings of the screen: one that is about a single instance and has the same check, rule and measure as
 * a finding of its type's default drawing goes to that type's entry (once, with the number of instances it holds);
 * the rest stay. `sizes` are the stock text sizes the type-scale count left out.
 */
export function splitLibrary(
  setup: StockSetup,
  screen: readonly DesignFinding[],
  stock: readonly DesignFinding[],
  sizes: ReadonlyMap<string, readonly number[]>,
): { findings: DesignFinding[]; entries: LibraryEntry[] } {
  const own = ownCauses(stock);
  const held: Held = new Map();
  const findings: DesignFinding[] = [];
  for (const f of screen) {
    const shared = sharedWith(setup, own, f);
    if (shared === undefined) {
      findings.push(f);
      continue;
    }
    const byCause = held.get(shared.type.key) ?? new Map();
    const hit = byCause.get(causeOf(f)) ?? {
      finding: shared.match,
      ids: new Set<string>(),
    };
    hit.ids.add(f.markings[0]!);
    byCause.set(causeOf(f), hit);
    held.set(shared.type.key, byCause);
  }
  const entries = setup.types.flatMap((type) => entryOf(type, held, sizes) ?? []);
  return { findings, entries };
}
