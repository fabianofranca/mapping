import {
  applySpecialization,
  approximateMeasurer,
  createBatchMarking,
  createDrawingCache,
  setMarkingRect,
  type AnchorArgs,
  type ComponentCatalog,
  type ComponentDrawings,
  type CreateMarkingArgs,
  type Project,
  type Rect,
  type Spec,
} from '../../../../src/model';
import type { JsonValue } from '../../../../src/model/types';
import { harness } from '../../../support/treeHarness';
import { loadScreenLibrary, type ScreenLibrary } from '../../../support/screenLibraries';

// A project for the unit tests of the design audit (stage #3587): a shared test library applied, component
// instances (materialized markings) at the rectangles a test gives, and the project's component drawings.
//
//   const { project, drawings, ids } = buildScreen(lib, [
//     { key: 'root', type: 'ui/screen', rect: { x: 0, y: 0, width: 1280, height: 800 } },
//     { key: 'a', type: 'ui/button', parent: 'root', rect: { x: 16, y: 16, width: 100, height: 40 } },
//   ]);
//   ids.a;                       // the id of the marking `a`
//   drawings.get(ids.a);         // its drawing
//
// How it is built (the batch's own model functions, so the project is a real one):
// - every instance is created through `createBatchMarking`, in the order of the list (a `parent` and an `anchor`
//   target must come BEFORE the instance that names them);
// - then each rectangle is written exactly as given with `setMarkingRect`, WITHOUT a layout afterwards
//   (`layoutAfterOperation` would put the rectangles back where the library's layout wants them). So the stored
//   rectangle is the one the test asked for, which is what the audit reads (decision 4: geometry reads the stored
//   rectangle). The drawings are instantiated from those stored rectangles;
// - rectangles are in the container's PIXELS (the audit divides by the container's density);
// - `opts.also` applies other libraries after `lib` (`project.specializations` order: `lib` first); the type of an
//   instance names its library (`ui/button`, `blocks/action`). `lib` gives the container `I1`.
// - `opts.density` sets the density of every container.

export interface InstanceSpec {
  /** A name of the test for this instance (not stored); the id of the marking is `ids[key]`. */
  readonly key: string;
  /** The type reference, `<library>/<type>` (`ui/button`). */
  readonly type: string;
  /** The stored rectangle, in pixels of the container. */
  readonly rect: Rect;
  /** Field values of the annotation. */
  readonly values?: Readonly<Record<string, JsonValue>>;
  /** The `key` of another instance that holds this one (an earlier one). */
  readonly parent?: string;
  /** The slot of the parent that takes the instance. */
  readonly slot?: string;
  /** The container id; default `I1`. */
  readonly container?: string;
  /** Created as a decorative marking. */
  readonly decorative?: boolean;
  /** Anchors the instance to the instance with this `key` (an earlier one). */
  readonly anchor?: { readonly to: string } & Omit<AnchorArgs, 'to'>;
}

export interface BuildOptions {
  /** The density of the container (component units are pixels / density); default 1. */
  readonly density?: number;
  /** Other libraries applied after `lib`, in this order (`project.specializations` order). */
  readonly also?: readonly ScreenLibrary[];
}

export interface Built {
  readonly project: Project;
  readonly drawings: ComponentDrawings;
  /** `InstanceSpec.key` -> marking id. */
  readonly ids: Readonly<Record<string, string>>;
  /** The catalog of every library applied. */
  readonly catalog: ComponentCatalog;
  /** The specialization of the first library. */
  readonly spec: Spec;
  /** The container instances went to by default (`I1`). */
  readonly containerId: string;
}

/**
 * The project with the library applied (and the `also` ones after it, in that order) and no instance: a
 * container `I1` of 1280 x 800.
 */
export function libraryOnly(
  lib: ScreenLibrary,
  opts: Pick<BuildOptions, 'density' | 'also'> = {},
): Omit<Built, 'ids'> {
  const loaded = loadScreenLibrary(lib);
  let project = loaded.base;
  const catalog = new Map(loaded.catalog);
  let n = 0;
  for (const other of opts.also ?? []) {
    const more = loadScreenLibrary(other);
    project = applySpecialization(project, more.spec, {
      newId: () => `LX${++n}`,
      packageSpecName: other.specFile,
    });
    for (const [id, entry] of more.catalog) catalog.set(id, entry);
  }
  if (opts.density !== undefined && opts.density !== 1) {
    project = {
      ...project,
      containers: project.containers.map((c) => ({ ...c, density: opts.density! })),
    };
  }
  const drawings = createDrawingCache()(project, catalog, approximateMeasurer, 0);
  return { project, drawings, catalog, spec: loaded.spec, containerId: 'I1' };
}

function createArgs(
  spec: InstanceSpec,
  ids: Readonly<Record<string, string>>,
): CreateMarkingArgs {
  const idOf = (key: string): string => {
    const id = ids[key];
    if (id === undefined) {
      throw new Error(`instance "${spec.key}": "${key}" must come earlier in the list`);
    }
    return id;
  };
  const place: Partial<CreateMarkingArgs> =
    spec.parent !== undefined
      ? {
          inside: idOf(spec.parent),
          ...(spec.slot === undefined ? {} : { slot: spec.slot }),
        }
      : { container: spec.container ?? 'I1', at: { x: spec.rect.x, y: spec.rect.y } };
  return {
    ...place,
    ...(spec.anchor === undefined
      ? {}
      : { anchor: { ...spec.anchor, to: idOf(spec.anchor.to) } }),
    ...(spec.decorative === undefined ? {} : { decorative: spec.decorative }),
    annotation: {
      type: spec.type,
      ...(spec.values === undefined ? {} : { values: spec.values }),
    },
  };
}

/**
 * A project with the library applied and the instances created, each at its stored rectangle, plus the drawings
 * of its components (instantiated with `approximateMeasurer`).
 */
export function buildScreen(
  lib: ScreenLibrary,
  instances: readonly InstanceSpec[],
  opts: BuildOptions = {},
): Built {
  const base = libraryOnly(lib, opts);
  const { ctx } = harness(base.catalog, base.project);
  let project = base.project;
  const ids: Record<string, string> = {};
  for (const spec of instances) {
    const made = createBatchMarking(ctx, project, createArgs(spec, ids));
    project = made.project;
    ids[spec.key] = made.markingId;
  }
  for (const spec of instances) {
    project = setMarkingRect(project, ids[spec.key]!, spec.rect);
  }
  const drawings = createDrawingCache()(project, base.catalog, approximateMeasurer, 0);
  return { ...base, project, drawings, ids };
}
