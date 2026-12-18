import type { Catalog, CatalogEntry } from '../../catalog';
import {
  catalogSurface,
  clampPlaygroundSize,
  entryHugAxes,
  fittedSize,
} from '../../catalog';
import type { ComponentCatalog } from '../../componentCatalog';
import { createDrawingCache } from '../../componentDrawings';
import type { ComponentFile } from '../../components/componentFormat';
import type { TextMeasurer } from '../../components/instantiate';
import {
  MODE_AXIS,
  tokenAxes,
  tokenKind,
  type TokenSelection,
} from '../../components/tokens';
import { setProjectDrawingMode } from '../../drawingMode';
import { createProject } from '../../project';
import type { Spec } from '../../spec';
import { applySpecialization } from '../../specializations';
import type { Size } from '../../geometry';
import type { Annotation, Marking, Project, ProjectContainer } from '../../types';
import { auditContainer } from './index';
import { STOCK_BACKGROUND } from './stock';
import type { DesignFinding } from './types';
import type { DesignSeverity } from '../rules';

// The library's own design audit (stage #5441, phase C2, decision 27): each type with a component is drawn alone on the
// stock surface, in the first ready-made container size of the library (360 × 800 without one), in each drawing mode
// the library declares and in these cases: its `preview` values; each named example's values; each option of its code
// `variants` field, with the `preview` values otherwise. The container checks of `audit_container` run on each drawing
// and a cause found in several cases or modes is one finding that lists them. Pure, no browser API: the caller gives
// the text measurer. It informs and never blocks.

const DEFAULT_SIZE = { width: 360, height: 800 } as const;
const AUDIT_DATE = '1970-01-01T00:00:00.000Z';
const AUDIT_PAGE = 'library-page';

/**
 * The checks a type drawn alone can fail: what the drawing itself gives. What comes from placing and combining
 * (spacing, alignment, overlap, margins, proximity, the primary action count) belongs to the screen that places it.
 */
const LIBRARY_CHECKS = [
  'contrast-low',
  'contrast-parts-low',
  'text-too-small',
  'type-scale',
  'touch-target-small',
  'accessible-label-missing',
] as const;

/** One cause found in the drawing of a library type, with every case and mode that has it. */
export interface LibraryDesignFinding {
  /** The type's id in the library. */
  readonly type: string;
  /** Where it shows: `preview`, `example:<name>` or `variant:<option>`, in the order of the cases. */
  readonly cases: readonly string[];
  /** The drawing modes it shows in (`<entry>` of the `mode` axis, `<axis>=<entry>` of another); empty without modes. */
  readonly modes: readonly string[];
  readonly check: string;
  readonly rule: string;
  readonly severity: DesignSeverity;
  readonly measured: Readonly<Record<string, unknown>>;
  readonly expected: Readonly<Record<string, unknown>>;
  readonly hint: string;
}

export interface LibraryDesign {
  /** How many types were drawn and audited. */
  readonly types: number;
  readonly findings: readonly LibraryDesignFinding[];
}

export interface LibraryAuditArgs {
  readonly catalog: Catalog;
  readonly measure: TextMeasurer;
}

interface DrawCase {
  /** Every case that draws these values (one drawing stands for all of them). */
  readonly names: readonly string[];
  readonly values: Readonly<Record<string, unknown>>;
}

interface Pass {
  /** The label the findings cite; empty for the single pass of a library without modes. */
  readonly label: string;
  readonly selection: TokenSelection | null;
}

/**
 * The cases of a type, one drawing per distinct values: its preview, its named examples and the options of its code
 * `variants` field (`preview` values otherwise). Cases with the same values are drawn once and keep every name.
 */
function casesOf(entry: CatalogEntry): DrawCase[] {
  const byValues = new Map<string, { names: string[]; values: DrawCase['values'] }>();
  const seen = new Set<string>();
  for (const { name, values } of namedCases(entry)) {
    if (seen.has(name)) continue;
    seen.add(name);
    const key = JSON.stringify(values);
    const known = byValues.get(key);
    if (known === undefined) byValues.set(key, { names: [name], values });
    else known.names.push(name);
  }
  return [...byValues.values()];
}

interface NamedCase {
  readonly name: string;
  readonly values: DrawCase['values'];
}

/** The named cases of a type, in order: the preview, each example with values and each option of a `variants` field. */
function namedCases(entry: CatalogEntry): NamedCase[] {
  const preview = entry.previewValues ?? {};
  const found: NamedCase[] = [{ name: 'preview', values: preview }];
  for (const example of entry.examples) {
    if (example.mode === 'values' && example.values !== undefined)
      found.push({ name: `example:${example.name}`, values: example.values });
  }
  for (const { variants } of entry.code) {
    for (const option of variants?.cases ?? [])
      found.push({
        name: `variant:${option.value}`,
        values: { ...preview, [variants!.field]: option.value },
      });
  }
  return found;
}

/** One pass per entry of each token axis (the other axes at their default); a single pass without axes. */
function passesOf(spec: Spec): Pass[] {
  const passes = [...tokenAxes(spec.tokens)].flatMap(([axis, entries]) =>
    entries.map((entry) => ({
      label: axis === MODE_AXIS ? entry : `${axis}=${entry}`,
      selection: { [axis]: entry } as TokenSelection,
    })),
  );
  return passes.length === 0 ? [{ label: '', selection: null }] : passes;
}

/** The components of the catalog's entries, as a component catalog built by hand (it reads no file). */
function componentCatalogOf(
  spec: Spec,
  entries: readonly CatalogEntry[],
): ComponentCatalog {
  const byType = new Map<string, ComponentFile>();
  for (const entry of entries)
    if (entry.component !== null) byType.set(entry.type.id, entry.component);
  return new Map([
    [
      spec.id,
      {
        specId: spec.id,
        version: spec.version,
        byType,
        problems: [],
        problemMessages: [],
      },
    ],
  ]);
}

interface Drawn {
  readonly case: DrawCase;
  readonly containerId: string;
  readonly markingId: string;
}

/** One pass's project: the library applied, the drawing mode set, and the layer and surface the instances use. */
interface PassBase {
  readonly project: Project;
  readonly layers: ReadonlyMap<string, string>;
  readonly surface: string;
}

function passBase(catalog: Catalog, spec: Spec, pass: Pass): PassBase {
  let n = 0;
  const empty = createProject({
    id: 'library-audit',
    name: 'library-audit',
    now: AUDIT_DATE,
    firstPage: { id: AUDIT_PAGE, name: AUDIT_PAGE },
  });
  const applied = applySpecialization(empty, spec, { newId: () => `audit-${++n}` });
  const project = setProjectDrawingMode(applied, pass.selection);
  return {
    project,
    layers: layerIdsOf(project, spec),
    // The surface the library paints in the mode (its `surface` or `background` token), else the stock one.
    surface: catalogSurface(catalog, pass.selection ?? undefined) ?? STOCK_BACKGROUND,
  };
}

/**
 * What a hugging size can depend on in the pass's tokens: every token that is not a color (a color never moves a box), so
 * the light and the dark mode of a library share one fit.
 */
function sizeTokensKey(
  component: ComponentFile,
  selection: TokenSelection | null,
): string {
  const table = selection === null ? undefined : component.tokenTables?.get(selection);
  if (table === undefined) return '';
  return JSON.stringify(
    Object.entries(table).filter(([, v]) => tokenKind(v) !== 'color'),
  );
}

/** The pass's project with, per case of the entry, a container of the audit size holding one instance. */
function entryProject(
  base: PassBase,
  spec: Spec,
  entry: CatalogEntry,
  cases: readonly DrawCase[],
  pass: Pass,
  measure: TextMeasurer,
  fits: Map<string, Size>,
): { project: Project; drawn: Drawn[] } {
  const preset = spec.containers?.[0];
  const size = preset === undefined ? DEFAULT_SIZE : preset;
  const containers: ProjectContainer[] = [];
  const markings: Marking[] = [];
  const annotations: Annotation[] = [];
  const drawn: Drawn[] = [];
  cases.forEach((drawCase, i) => {
    const containerId = `audit-c${i}`;
    const mode = pass.selection === null ? {} : { mode: pass.selection };
    const values = drawCase.values as never;
    // Only a component that hugs its content needs the (costly) fit; the others take their own size.
    const hugs = entryHugAxes(entry, values, pass.selection ?? undefined);
    const component = entry.component as ComponentFile;
    const fitKey = `${entry.type.id}|${JSON.stringify(drawCase.values)}|${sizeTokensKey(component, pass.selection)}`;
    let fitted = fits.get(fitKey);
    if (fitted === undefined) {
      fitted =
        hugs.width || hugs.height
          ? fittedSize(entry, values, measure, mode)
          : clampPlaygroundSize(component, component.size);
      fits.set(fitKey, fitted);
    }
    const rect = {
      x: 0,
      y: 0,
      width: Math.min(Math.max(1, Math.round(fitted.width)), size.width),
      height: Math.min(Math.max(1, Math.round(fitted.height)), size.height),
    };
    containers.push({
      id: containerId,
      name: null,
      file: null,
      width: size.width,
      height: size.height,
      placement: { x: 0, y: 0, scale: 1 },
      parentId: null,
      pageId: AUDIT_PAGE,
      markingColor: null,
      locked: false,
      source: null,
      background: base.surface,
      ...(preset?.classes === undefined ? {} : { classes: preset.classes }),
    });
    markings.push({
      id: `audit-m${i}`,
      containerId,
      parentId: null,
      pageId: null,
      name: null,
      rect,
      needsReview: false,
      locked: false,
      floating: false,
      decorative: false,
      source: null,
    });
    annotations.push({
      id: `audit-a${i}`,
      markingId: `audit-m${i}`,
      layerId: base.layers.get(entry.type.id) as string,
      name: null,
      parentAnnotationId: null,
      parentRole: null,
      type: { specId: spec.id, typeId: entry.type.id },
      values: { ...entry.previewValues, ...drawCase.values } as never,
      entries: [],
    });
    drawn.push({ case: drawCase, containerId, markingId: `audit-m${i}` });
  });
  const { project } = base;
  return {
    project: {
      ...project,
      containers: [...project.containers, ...containers],
      markings: [...project.markings, ...markings],
      annotations: [...project.annotations, ...annotations],
    },
    drawn,
  };
}

/** What a finding says apart from the text it quotes: two findings that agree on it are the same cause. */
function causeKey(type: string, f: DesignFinding): string {
  const { sample, ...measured } = f.measured as Record<string, unknown>;
  void sample;
  return JSON.stringify([type, f.check, f.rule, measured, f.expected]);
}

interface Cause {
  readonly finding: DesignFinding;
  readonly type: string;
  readonly cases: Set<string>;
  readonly modes: Set<string>;
}

/** The project layer id of each type of the specialization. */
function layerIdsOf(project: Project, spec: Spec): Map<string, string> {
  const out = new Map<string, string>();
  for (const layer of spec.layers) {
    const placed = project.layers.find(
      (l) => l.spec?.specId === spec.id && l.spec.layerId === layer.id,
    );
    if (placed === undefined) continue;
    for (const type of layer.annotationTypes) out.set(type.id, placed.id);
  }
  return out;
}

/** The library's design audit as steps (one per drawing mode and type), so a host can run it in slices. */
export interface LibraryDesignSteps {
  /** How many `next()` calls give `true`. */
  readonly total: number;
  /** Runs the next step; `false` when none is left. */
  next(): boolean;
  /** What the steps run so far found; the whole audit once drained. */
  result(): LibraryDesign;
}

/**
 * The design audit of a library as steps: its types drawn alone in their cases and modes, the causes found, once
 * each. A library without a specialization, or whose types draw nothing, has none.
 */
export function libraryDesignSteps(args: LibraryAuditArgs): LibraryDesignSteps {
  const { catalog, measure } = args;
  const spec = catalog.spec;
  const entries =
    spec === null
      ? []
      : catalog.layers
          .flatMap((layer) => layer.entries)
          .filter((entry) => entry.component !== null);
  const passes = spec === null ? [] : passesOf(spec);
  const steps = passes.flatMap((pass) => entries.map((entry) => ({ pass, entry })));
  const components = spec === null ? new Map() : componentCatalogOf(spec, entries);
  const bases = new Map<Pass, PassBase>();
  const fits = new Map<string, Size>();
  const causes = new Map<string, Cause>();
  const audited = new Set<string>();
  let done = 0;
  const run = ({ pass, entry }: (typeof steps)[number]): void => {
    if (spec === null) return;
    let base = bases.get(pass);
    if (base === undefined) bases.set(pass, (base = passBase(catalog, spec, pass)));
    const built = entryProject(base, spec, entry, casesOf(entry), pass, measure, fits);
    const drawings = createDrawingCache()(built.project, components, measure, 0);
    for (const item of built.drawn) {
      if (!drawings.has(item.markingId)) continue;
      audited.add(entry.type.id);
      const audit = auditContainer(built.project, item.containerId, {
        drawings,
        catalog: components,
        checks: LIBRARY_CHECKS,
      });
      for (const finding of audit.findings) {
        const key = causeKey(entry.type.id, finding);
        const known = causes.get(key) ?? {
          finding,
          type: entry.type.id,
          cases: new Set<string>(),
          modes: new Set<string>(),
        };
        for (const name of item.case.names) known.cases.add(name);
        if (pass.label !== '') known.modes.add(pass.label);
        causes.set(key, known);
      }
    }
  };
  return {
    total: steps.length,
    next() {
      const step = steps[done];
      if (step === undefined) return false;
      done += 1;
      run(step);
      return true;
    },
    result: () => ({
      types: audited.size,
      findings: [...causes.values()].map(({ finding, type, cases, modes }) => ({
        type,
        cases: [...cases],
        modes: [...modes],
        check: finding.check,
        rule: finding.rule,
        severity: finding.severity,
        measured: finding.measured,
        expected: finding.expected,
        hint: finding.hint,
      })),
    }),
  };
}

/** The design audit of a library, all at once (see `libraryDesignSteps`). */
export function auditLibrary(args: LibraryAuditArgs): LibraryDesign {
  const steps = libraryDesignSteps(args);
  while (steps.next());
  return steps.result();
}
