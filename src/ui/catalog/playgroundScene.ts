import {
  type CatalogDrawing,
  type CatalogEntry,
  type CatalogMode,
  type FieldValues,
  type InstanceOptions,
  type ModelMessage,
  type PeopleLookup,
  type Project,
  type TextMeasurer,
  componentForDrawing,
  drawEntry,
  drawOptions,
  drawingValues,
  findSpecType,
  projectIndex,
} from '../../model';

// What the Playground draws from its scratch project (decision 47 of #5789): the values, the component and the
// engine's inputs the canvas uses for a loose marking.

export interface PlaygroundScene {
  /** The entry with the component as the space draws it. */
  readonly entry: CatalogEntry;
  readonly values: FieldValues;
  readonly instance: InstanceOptions;
  readonly warnings: readonly ModelMessage[];
}

export interface SceneOptions {
  readonly people: PeopleLookup;
  /** The page's drawing mode (absent = the default entry of every axis). */
  readonly mode?: CatalogMode;
}

/** The project drawing in the page's mode instead of its own. */
function inMode(p: Project, mode: CatalogMode | undefined): Project {
  const selection = typeof mode === 'string' ? { mode } : (mode ?? {});
  return { ...p, drawingMode: selection };
}

export function playgroundScene(
  project: Project,
  annotationId: string,
  entry: CatalogEntry,
  { people, mode }: SceneOptions,
): PlaygroundScene | null {
  const annotation = projectIndex(project).annotations.get(annotationId);
  if (annotation === undefined || annotation.type === null || entry.component === null) {
    return null;
  }
  const type = findSpecType(project, annotation.type)?.type ?? entry.type;
  const { values, warnings } = drawingValues(
    project,
    annotation,
    type,
    undefined,
    people,
    { placeholders: true, component: entry.component },
  );
  const drawn = componentForDrawing(
    inMode(project, mode),
    entry.component,
    null,
    annotation.type.specId,
    annotation,
  );
  return {
    entry: { ...entry, component: drawn.component },
    values,
    instance: drawOptions(drawn),
    warnings,
  };
}

/** The scene drawn at `size`, with the values' warnings before the engine's. */
export function drawScene(
  scene: PlaygroundScene,
  measure: TextMeasurer,
  size: { readonly width: number; readonly height: number },
): CatalogDrawing | null {
  const drawing = drawEntry(scene.entry, scene.values, measure, size, undefined, {
    instance: scene.instance,
  });
  return drawing && { ...drawing, warnings: [...scene.warnings, ...drawing.warnings] };
}
