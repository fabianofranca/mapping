import {
  assignSlots,
  componentSlots,
  slotKey,
  type SlotAssignment,
} from './components/slots';
import { withContainer } from './components/container';
import { approximateMeasurer, instantiate } from './components/instantiate';
import type { TextMeasurer } from './components/instantiate';
import { slotInputsOf } from './componentSlotInputs';
import { typeSlots } from './specSlots';
import type { ComponentFile, FieldValues } from './components/componentFormat';
import type { ProvidedValues } from './components/provided';
import { parseIconsText, type IconSet } from './components/icons';
import {
  drawingResources,
  readInlineFormats,
  resolvePathChecked,
} from './components/library';
import { attachResolvedComponents, resolvedFields } from './components/nesting';
import { parseComponentText } from './components/parseComponent';
import { createTokenTables, type HostFonts } from './components/tokens';
import { drawingValues, slotOffersFor, type SlotOfChild } from './componentValues';
import { DEFAULT_LABEL_TEXTS } from './refs';
import type { PeopleLookup } from './mentions';
import { resolveSizing, resolveWeightLimits } from './components/sizingResolve';
import { effectiveDensity, unitsToPixels, unitSpaceOf } from './density';
import { componentForDrawing, drawOptions, measuringAnchor } from './drawingMode';
import { MIN_STORED_MARKING_SIZE } from './geometry';
import {
  issueParts,
  modelMessage,
  type IssueLike,
  type ModelMessage,
} from './modelMessage';
import { projectIndex } from './projectIndex';
import type { Spec, SpecAnnotationType } from './spec';
import { findSpecType } from './specLookup';
import type { Annotation, AnnotationTypeRef, Project } from './types';

// Component catalog (Library stage, B3): the components of the applied specializations
// (package `specs/<id>/`, `formatVersion` 4), read once and kept in memory. `mapping.json` never
// stores the drawing: the catalog is built by whoever reads the files (session, MCP) and handed
// to the model's pure functions. No DOM, no disk reads.

export interface SpecComponents {
  readonly specId: string;
  /** Version of the specialization the components were read from. */
  readonly version: number;
  /** Type id → valid component. */
  readonly byType: ReadonlyMap<string, ComponentFile>;
  /** `"type: reason"` of the components that did not load (pt-BR text; the MCP reads this one). */
  readonly problems: readonly string[];
  /** The same problems, with a code and parameters for the interface: same size and order. */
  readonly problemMessages: readonly ModelMessage[];
  /**
   * Type id → the text of its component file as read, for each type with a `component` whose file was read, valid or
   * not (stage #3883, decision 4). `layoutDelta` compares it between two versions of a library to tell which types
   * changed. Absent on an entry built by hand (it does not read files), which counts as a whole-library change.
   */
  readonly componentTexts?: ReadonlyMap<string, string>;
  /** The text of the icon set, when the library declares `icons` and the file was read (same use as `componentTexts`). */
  readonly iconsText?: string;
}

/** By specialization id. */
export type ComponentCatalog = ReadonlyMap<string, SpecComponents>;

export const EMPTY_CATALOG: ComponentCatalog = new Map();

/** Types of the specialization that cite a component, in the order of the layers and types. */
function typesWithComponent(
  spec: Spec,
): readonly { readonly id: string; readonly component: string }[] {
  const types: { id: string; component: string }[] = [];
  for (const layer of spec.layers) {
    for (const type of layer.annotationTypes) {
      if (type.component !== undefined) {
        types.push({ id: type.id, component: type.component });
      }
    }
  }
  return types;
}

/**
 * Paths (relative to the project root) of the component files cited by the specialization,
 * without repeats, in the order of the types. `specFile` is the specialization file
 * (`specs/material3/material3.spec.json`): the type's `component` is relative to it.
 */
export function componentPaths(spec: Spec, specFile: string): string[] {
  const paths = new Set<string>();
  for (const type of typesWithComponent(spec)) {
    const path = resolvePathChecked(specFile, type.component);
    if (path !== undefined) paths.add(path);
  }
  // The icon set (`icons`) is read along with them: the components depend on it to draw.
  const icons =
    spec.icons === undefined ? undefined : resolvePathChecked(specFile, spec.icons);
  if (icons !== undefined) paths.add(icons);
  return [...paths];
}

/** The load problems: the pt-BR text and the message with a code, always pushed together. */
export interface LoadProblems {
  readonly texts: string[];
  readonly messages: ModelMessage[];
}

/** The only place that records a problem (keeps `problems` and `problemMessages` paired). */
export function pushProblem(problems: LoadProblems, message: ModelMessage): void {
  problems.texts.push(message.text);
  problems.messages.push(message);
}

/** The component that failed to parse: the error comes from the parser (text); with no error, the default. */
function invalidComponent(typeId: string, issue: IssueLike | undefined): ModelMessage {
  if (issue === undefined) {
    return modelMessage(
      'components.invalidFallback',
      { typeId },
      `${typeId}: invalid component`,
    );
  }
  const { at, reason, reasonParam, detail } = issueParts(issue);
  return modelMessage(
    'components.invalid',
    { typeId, at, ...reasonParam },
    `${typeId}: ${at}${reason}`,
    detail,
  );
}

/** The specialization's icon set and the text it was read from (when the file was read, valid or not). */
interface LoadedIcons {
  readonly set?: IconSet;
  readonly text?: string;
}

/** The specialization's icon set; a missing or invalid file becomes an `icons: …` problem. */
function loadIcons(
  spec: Spec,
  specFile: string,
  readText: (projectPath: string) => string | undefined,
  problems: LoadProblems,
): LoadedIcons {
  if (spec.icons === undefined) return {};
  const path = resolvePathChecked(specFile, spec.icons);
  if (path === undefined) {
    pushProblem(
      problems,
      modelMessage(
        'icons.outsideLibrary',
        { path: spec.icons },
        `icons: caminho fora da biblioteca: ${spec.icons}`,
      ),
    );
    return {};
  }
  const text = readText(path);
  if (text === undefined) {
    pushProblem(
      problems,
      modelMessage('icons.fileMissing', { path }, `icons: missing file (${path})`),
    );
    return {};
  }
  const parsed = parseIconsText(text);
  if (parsed.ok) return { set: parsed.set, text };
  const issue = parsed.issues[0];
  if (issue === undefined) {
    pushProblem(
      problems,
      modelMessage('icons.invalidFallback', {}, 'icons: invalid icon set'),
    );
    return { text };
  }
  const { at, reason, reasonParam, detail } = issueParts(issue);
  pushProblem(
    problems,
    modelMessage(
      'icons.invalid',
      { at, ...reasonParam },
      `icons: ${at}${reason}`,
      detail,
    ),
  );
  return { text };
}

/** What comes from outside the model on load: the host font and the drawing mode. */
export interface LoadOptions {
  /** The theme's `--font-sans`/`--font-mono` stack (or what the host uses); absent = generic. */
  readonly fonts?: HostFonts;
  /** Mode of the specialization's `tokens`; absent or undeclared = the first. */
  readonly mode?: string;
}

/**
 * Reads and validates the specialization's components. `readText` returns the text of a path
 * from the project root, or `undefined` if the file does not exist. A bad component becomes a
 * `"<type>: <reason>"` problem and the type is left with no component (its markings stay
 * ordinary). A v1 to v3 specialization, or one without `component`, gives an empty `byType`.
 */
export function loadSpecComponents(
  spec: Spec,
  specFile: string,
  version: number,
  readText: (projectPath: string) => string | undefined,
  options: LoadOptions = {},
): SpecComponents {
  const byType = new Map<string, ComponentFile>();
  const componentTexts = new Map<string, string>();
  const problems: LoadProblems = { texts: [], messages: [] };
  let iconsText: string | undefined;
  const fonts = options.fonts ?? {};
  const tokenTables = createTokenTables(spec.tokens, fonts);
  const resolvedTokens = tokenTables.get(options.mode);
  if (spec.formatVersion >= 4) {
    const icons = loadIcons(spec, specFile, readText, problems);
    const resolvedIcons = icons.set;
    const resolvedInlineFormats = readInlineFormats(spec.inlineFormats);
    iconsText = icons.text;
    for (const type of typesWithComponent(spec)) {
      const path = resolvePathChecked(specFile, type.component);
      if (path === undefined) {
        pushProblem(
          problems,
          modelMessage(
            'components.outsideLibrary',
            { typeId: type.id, path: type.component },
            `${type.id}: caminho fora da biblioteca: ${type.component}`,
          ),
        );
        continue;
      }
      const text = readText(path);
      if (text === undefined) {
        pushProblem(
          problems,
          modelMessage(
            'components.fileMissing',
            { typeId: type.id, path },
            `${type.id}: missing file (${path})`,
          ),
        );
        continue;
      }
      componentTexts.set(type.id, text);
      const parsed = parseComponentText(text);
      if (!parsed.ok) {
        pushProblem(problems, invalidComponent(type.id, parsed.issues[0]));
        continue;
      }
      byType.set(type.id, {
        ...parsed.component,
        resolvedTokens,
        tokenTables,
        ...drawingResources(resolvedIcons, resolvedInlineFormats),
      });
    }
    nestComponents(spec, byType);
  }
  return {
    specId: spec.id,
    version,
    byType,
    problems: problems.texts,
    problemMessages: problems.messages,
    componentTexts,
    ...(iconsText === undefined ? {} : { iconsText }),
  };
}

/**
 * Attaches to each component the inner components its `component` nodes draw (`resolvedComponents`,
 * decision 8 of #2093), each with its tokens and icons. Every file of the specialization is read in
 * one go, so a change in an inner file gives the outer component a new identity.
 */
function nestComponents(spec: Spec, byType: Map<string, ComponentFile>): void {
  const fields = new Map(
    spec.layers.flatMap((layer) =>
      layer.annotationTypes.map(
        (type) => [type.id, resolvedFields(type.fields)] as const,
      ),
    ),
  );
  for (const [id, component] of attachResolvedComponents(byType, (id) => fields.get(id)))
    byType.set(id, component);
}

export interface MarkingComponent {
  /** The typed annotation that draws the marking. */
  readonly annotation: Annotation;
  readonly specId: string;
  readonly typeId: string;
  readonly type: SpecAnnotationType;
  readonly component: ComponentFile;
}

/**
 * The annotation that draws the marking, or `null`: the **first** typed annotation owned by the
 * marking (in the order of `annotations`) whose type has a component in the catalog, with the
 * catalog version equal to the applied specialization's. Inherited ones do not draw (they are the
 * "template"). Without a component the marking is ordinary.
 */
export function markingComponent(
  p: Project,
  catalog: ComponentCatalog,
  markingId: string,
): MarkingComponent | null {
  if (catalog.size === 0) return null;
  const index = projectIndex(p);
  for (const annotation of index.annotationsByMarking.get(markingId) ?? []) {
    if (annotation.type === null || annotation.values === null) continue;
    const { specId, typeId } = annotation.type;
    const components = catalog.get(specId);
    if (components === undefined) continue;
    if (index.specializations.get(specId)?.version !== components.version) continue;
    const component = components.byType.get(typeId);
    if (component === undefined) continue;
    const resolved = findSpecType(p, annotation.type);
    if (resolved === null) continue;
    return { annotation, specId, typeId, type: resolved.type, component };
  }
  return null;
}

/**
 * The assignment of the marking's children to its slots, as the drawing does it (`planSlots`): the stored slot,
 * else the geometry over the boxes of the scene drawn with the slots empty; the type's `accepts` decide too.
 */
export function markingSlotAssignment(
  p: Project,
  catalog: ComponentCatalog,
  mc: MarkingComponent,
  values: FieldValues,
  measure: TextMeasurer,
): { assignment: SlotAssignment; revealed: ReadonlyMap<string, unknown> } | null {
  const marking = projectIndex(p).markings.get(mc.annotation.markingId);
  if (marking === undefined) return null;
  const drawn = {
    ...componentForDrawing(
      p,
      mc.component,
      marking.containerId,
      mc.specId,
      mc.annotation,
    ),
    anchor: measuringAnchor(p, marking, mc.component),
  };
  const space = unitSpaceOf(marking.rect, effectiveDensity(p, marking.containerId));
  const options = { measure, idPrefix: marking.id, ...drawOptions(drawn) };
  const { root } = instantiate(drawn.component, values, space.box, options);
  const { inputs, revealed } = slotInputsOf({
    component: drawn.component,
    values,
    target: space.box,
    options,
    probe: root,
    space,
    defs: new Map(
      typeSlots(p, mc.specId, mc.typeId, mc.component).map((def) => [def.id, def]),
    ),
    hasKids: true,
  });
  const assignment = assignSlots(
    inputs,
    (projectIndex(p).children.get(marking.id) ?? []).map((kid) => ({
      id: kid.id,
      rect: kid.rect,
      typeId: markingComponent(p, catalog, kid.id)?.type.id,
      slot: kid.slot,
    })),
  );
  return { assignment, revealed };
}

/** The slot of a child outside the drawing cache (`SlotOfChild`), with the same assignment as the drawing. */
function assignedSlotOf(p: Project, catalog: ComponentCatalog): SlotOfChild {
  return (mc, values, childId) => {
    // Like the drawing: a `screen` component assigns no slot.
    if (mc.component.screen !== undefined) return undefined;
    const slots = componentSlots(mc.component);
    const only = slots[0];
    if (slots.length === 1 && only !== undefined) return slotKey(only);
    const containerId =
      projectIndex(p).markings.get(mc.annotation.markingId)?.containerId ?? null;
    const container = componentForDrawing(
      p,
      mc.component,
      containerId,
      mc.specId,
      mc.annotation,
    ).container;
    const assigned = markingSlotAssignment(
      p,
      catalog,
      mc,
      withContainer(values, container),
      approximateMeasurer,
    );
    return assigned?.assignment.slotOf.get(childId);
  };
}

/**
 * What the ancestor markings' slots offer to the marking (`$slot.*`, A2 of #5493), for `drawingValues`' `slotOffers`
 * (see `slotOffersFor`): the layout, the measure and the creation read the child with it, like the drawing.
 */
export function markingSlotOffers(
  p: Project,
  catalog: ComponentCatalog,
  markingId: string,
  mc: MarkingComponent,
  people?: PeopleLookup,
): ProvidedValues {
  return slotOffersFor(
    p,
    (id) => markingComponent(p, catalog, id),
    markingId,
    mc.component,
    assignedSlotOf(p, catalog),
    DEFAULT_LABEL_TEXTS,
    people,
  );
}

/**
 * Name of the type the marking draws: that of the first own annotation whose type declares a
 * component, or `null`. It does not use the component catalog (deliberately): the label of an
 * unnamed instance works anywhere that has the project, without reading files.
 */
export function markingTypeName(p: Project, markingId: string): string | null {
  for (const annotation of projectIndex(p).annotationsByMarking.get(markingId) ?? []) {
    if (annotation.type === null || annotation.values === null) continue;
    const name = componentTypeName(p, annotation.type);
    if (name !== null) return name;
  }
  return null;
}

/**
 * Name of the annotation type `ref` when it declares a component, or `null`. Like `markingTypeName`
 * it does not use the component catalog: the name of an unnamed instance is the same wherever the
 * project is, even when the type's component file or version is missing.
 */
export function componentTypeName(p: Project, ref: AnnotationTypeRef): string | null {
  const resolved = findSpecType(p, ref);
  return resolved !== null && resolved.type.component !== undefined
    ? resolved.type.name
    : null;
}

/** Component with a slot: the component has a slot that receives child markings. */
export function hasSlotComponent(component: ComponentFile): boolean {
  return componentSlots(component).length > 0;
}

/**
 * The floor of a marking that draws a component, in image pixels (decision 11 of #3136): the larger of its
 * `minSize` and the root's `minWidth`/`minHeight` (evaluated with the marking's values), in units × the
 * container density, rounded up, and never below 1×1 (a marking with a component accepts from 1 px); `null`
 * on an ordinary marking (the 8 px minimum of the gestures applies). `density` replaces the container's (the
 * density a replaced image is about to store).
 */
export function componentMinSize(
  p: Project,
  catalog: ComponentCatalog,
  markingId: string,
  density?: number,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): { width: number; height: number } | null {
  const drawn = markingComponent(p, catalog, markingId);
  if (drawn === null) return null;
  const marking = projectIndex(p).markings.get(markingId);
  const containerId = marking?.containerId ?? null;
  const scale = density ?? effectiveDensity(p, containerId);
  const { values } = drawingValues(
    p,
    drawn.annotation,
    drawn.type,
    DEFAULT_LABEL_TEXTS,
    people,
    {
      component: drawn.component,
      slotOffers: slotOffersFor(
        p,
        (id) => markingComponent(p, catalog, id),
        markingId,
        drawn.component,
        assignedSlotOf(p, catalog),
        DEFAULT_LABEL_TEXTS,
        people,
      ),
    },
  );
  // The same tokens (drawing mode) and reserved values (`$anchor`, direction, `$container`) the layout reads.
  const space = componentForDrawing(
    p,
    drawn.component,
    containerId,
    drawn.specId,
    drawn.annotation,
  );
  const reserved = {
    anchor:
      marking === undefined ? undefined : measuringAnchor(p, marking, drawn.component),
    direction: space.direction,
    container: space.container,
  };
  const floor = (axis: 'width' | 'height'): number =>
    Math.max(
      unitsToPixels(
        resolveWeightLimits(drawn.component, values, axis, space.tokens, reserved).min,
        scale,
      ),
      MIN_STORED_MARKING_SIZE,
    );
  return { width: floor('width'), height: floor('height') };
}

/**
 * The axes on which the marking's `sizing` is `hug` (stage #3248, decision 12), evaluated with its values and the same
 * reserved values the layout reads: a size that follows the content (text) and so depends on the text measurer. A
 * fixed, field, `fill` or intrinsic axis is not. `null` on a marking that draws no component.
 */
export function markingHugAxes(
  p: Project,
  catalog: ComponentCatalog,
  markingId: string,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): { width: boolean; height: boolean } | null {
  const drawn = markingComponent(p, catalog, markingId);
  if (drawn === null) return null;
  const marking = projectIndex(p).markings.get(markingId);
  const { values } = drawingValues(
    p,
    drawn.annotation,
    drawn.type,
    DEFAULT_LABEL_TEXTS,
    people,
    { component: drawn.component },
  );
  const space = componentForDrawing(
    p,
    drawn.component,
    marking?.containerId ?? null,
    drawn.specId,
    drawn.annotation,
  );
  const sizing = resolveSizing(drawn.component, values, space.tokens, {
    anchor:
      marking === undefined ? undefined : measuringAnchor(p, marking, drawn.component),
    direction: space.direction,
    container: space.container,
  });
  return { width: sizing.width.spec === 'hug', height: sizing.height.spec === 'hug' };
}

/** The minimum size of an instance of the component: its `minSize` or the smallest storable. */
export function componentFileMinSize(
  component: ComponentFile,
  density = 1,
): {
  width: number;
  height: number;
} {
  const { minSize } = component;
  return {
    width: minSize ? unitsToPixels(minSize.width, density) : MIN_STORED_MARKING_SIZE,
    height: minSize ? unitsToPixels(minSize.height, density) : MIN_STORED_MARKING_SIZE,
  };
}
