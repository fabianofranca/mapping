import type { Catalog, CatalogPattern } from './catalog';
import type { ComponentCatalog, SpecComponents } from './componentCatalog';
import { createDrawingCache } from './componentDrawings';
import {
  type SpecContainerClassSet,
  computedClassOf,
  isComputedSet,
} from './containerClasses';
import { resolveBackground } from './containerBackground';
import type { ComponentFile } from './components/componentFormat';
import type { TextMeasurer } from './components/instantiate';
import { type FrameNode, baseNode } from './components/scene';
import { applySpecialization } from './specializations';
import { setProjectDrawingMode } from './drawingMode';
import { appliesInAllows } from './componentSearch/search';
import { createPatternScreen } from './patternApply';
import { createProject } from './project';
import type { PatternFile } from './patternFile';
import type { TokenSelection } from './components/tokens';
import type { Spec } from './spec';
import type { ContainerBackground, Project } from './types';

// The drawing of a pattern (stage #3658, phase A2, decision 15): an in-memory project holding the library's
// specialization, the pattern's tree created in a container of the preview size by `createPatternScreen`, and the
// drawings of that container composed into one scene per tree. Pure: no DOM, no I/O, nothing is read or written; the
// Catalog's renderer rasterizes the scenes (`src/ui/catalog/patternImages.ts`).

/** The preview size when the library has no ready-made size (the New container default). */
const DEFAULT_SIZE = { width: 360, height: 800 } as const;
const DEFAULT_BACKGROUND = '#FFFFFF';
const PREVIEW_DATE = '1970-01-01T00:00:00.000Z';
const PREVIEW_PAGE = 'preview-page';

export interface PatternPreviewSize {
  readonly width: number;
  readonly height: number;
  /** The container background, resolved to a color in the drawing mode. */
  readonly background: string;
}

/** The drawing of one tree of the pattern: its scene, or the problem that kept it from being created. */
export interface PatternTreePreview {
  /** `null` for the main tree, else the id of the state. */
  readonly stateId: string | null;
  /** The state's name, else its id; `null` for the main tree. */
  readonly name: string | null;
  /** The composed scene (one frame of the preview size), `null` when the tree did not create. */
  readonly scene: FrameNode | null;
  /** The first problem of the tree, `null` when it drew. */
  readonly problem: string | null;
}

export type PatternPreview =
  | {
      readonly ok: true;
      readonly size: PatternPreviewSize;
      /** The main tree first, then each state in the file's order. */
      readonly trees: readonly PatternTreePreview[];
    }
  | { readonly ok: false; readonly problem: string };

export interface PatternPreviewArgs {
  readonly catalog: Catalog;
  readonly pattern: CatalogPattern;
  readonly measure: TextMeasurer;
  /** The Catalog's drawing mode (absent = the default entry of every axis). */
  readonly mode?: TokenSelection | undefined;
}

/** The components of the catalog's entries, as a component catalog built by hand (it reads no file). */
function componentCatalogOf(spec: Spec, catalog: Catalog): ComponentCatalog {
  const types = new Map<string, ComponentFile>();
  for (const layer of catalog.layers) {
    for (const entry of layer.entries) {
      if (entry.component !== null) types.set(entry.type.id, entry.component);
    }
  }
  const components: SpecComponents = {
    specId: spec.id,
    version: spec.version,
    byType: types,
    problems: [],
    problemMessages: [],
  };
  return new Map([[spec.id, components]]);
}

/** The classes a ready-made size has: a computed set by its size, a chosen set by the size's own choice. */
function presetClasses(
  sets: readonly SpecContainerClassSet[],
  preset: NonNullable<Spec['containers']>[number],
): Record<string, string> {
  const classes: Record<string, string> = {};
  for (const set of sets) {
    const found = isComputedSet(set)
      ? computedClassOf(set, set.by === 'height' ? preset.height : preset.width)?.id
      : preset.classes?.[set.id];
    if (found !== undefined) classes[set.id] = found;
  }
  return classes;
}

/** The ready-made size: the first whose classes the pattern applies in, else the first, else 360 × 800. */
function previewPreset(spec: Spec, pattern: CatalogPattern) {
  const presets = spec.containers ?? [];
  const sets = spec.containerClasses ?? [];
  return (
    presets.find((preset) =>
      appliesInAllows(pattern.pattern.appliesIn, presetClasses(sets, preset)),
    ) ?? presets[0]
  );
}

interface PreviewBase {
  readonly project: Project;
  readonly size: { readonly width: number; readonly height: number };
  readonly background: ContainerBackground;
  readonly classes: Readonly<Record<string, string>> | null;
}

/** The empty project with the specialization applied and the drawing mode set; the container comes per tree. */
function previewBase(
  spec: Spec,
  pattern: CatalogPattern,
  mode: TokenSelection | undefined,
) {
  let n = 0;
  const empty = createProject({
    id: 'preview',
    name: 'preview',
    now: PREVIEW_DATE,
    firstPage: { id: PREVIEW_PAGE, name: 'preview' },
  });
  const applied = applySpecialization(empty, spec, { newId: () => `preview-${++n}` });
  const project = setProjectDrawingMode(applied, mode ?? null);
  const preset = previewPreset(spec, pattern);
  const classes = preset?.classes;
  return {
    project,
    size:
      preset === undefined
        ? DEFAULT_SIZE
        : { width: preset.width, height: preset.height },
    background: preset?.background ?? DEFAULT_BACKGROUND,
    classes: classes === undefined ? null : classes,
  } satisfies PreviewBase;
}

/** The drawings of the container composed into one frame; each drawing's root already carries its laid-out rect. */
function composeScene(
  p: Project,
  catalog: ComponentCatalog,
  measure: TextMeasurer,
  containerId: string,
  size: { readonly width: number; readonly height: number },
): FrameNode {
  const drawings = createDrawingCache()(p, catalog, measure, 0, undefined, containerId);
  const children: FrameNode[] = [];
  for (const drawing of drawings.values()) {
    if (drawing.containerId === containerId && drawing.hidden !== true) {
      children.push(drawing.root);
    }
  }
  return {
    ...baseNode({ id: 'pattern', name: 'pattern', ...size }),
    type: 'frame',
    clip: false,
    cornerRadius: 0,
    children,
  };
}

/** The tree `tree` of the pattern created alone in a container of the preview size, then drawn. */
function drawTree(
  base: PreviewBase,
  pattern: CatalogPattern,
  catalog: ComponentCatalog,
  measure: TextMeasurer,
  tree: PatternFile,
): { readonly scene: FrameNode } | { readonly problem: string } {
  let n = 0;
  const single: CatalogPattern = { ...pattern, file: tree };
  const outcome = createPatternScreen(
    base.project,
    {
      pattern: single,
      ...base.size,
      background: base.background,
      classes: base.classes,
      states: false,
    },
    { catalog, measure, newId: () => `preview-c${++n}` },
  );
  if (!outcome.ok) {
    return { problem: outcome.problems[0]?.message ?? 'the tree could not be created' };
  }
  const id = outcome.containerIds[0] as string;
  return { scene: composeScene(outcome.project, catalog, measure, id, base.size) };
}

/**
 * The drawing of a pattern: the preview size and, for the main tree and each state, its scene or its problem.
 * `{ ok: false }` when the pattern's file did not load or the catalog has no specialization.
 */
export function patternPreview(args: PatternPreviewArgs): PatternPreview {
  const { catalog, pattern, measure, mode } = args;
  const { spec } = catalog;
  if (spec === null) return { ok: false, problem: 'the library has no specialization' };
  const { file } = pattern;
  if (file === null) {
    return {
      ok: false,
      problem: pattern.problem?.text ?? 'the pattern has no readable file',
    };
  }
  const base = previewBase(spec, pattern, mode);
  const components = componentCatalogOf(spec, catalog);
  const trees: PatternTreePreview[] = [
    { stateId: null, name: null, tree: file.tree },
    ...file.states.map((state) => ({
      stateId: state.id,
      name: state.name ?? state.id,
      tree: state.tree,
    })),
  ].map(({ tree, ...meta }) => {
    const drawn = drawTree(base, pattern, components, measure, { tree, states: [] });
    return 'scene' in drawn
      ? { ...meta, scene: drawn.scene, problem: null }
      : { ...meta, scene: null, problem: drawn.problem };
  });
  return {
    ok: true,
    size: {
      width: base.size.width,
      height: base.size.height,
      background: resolveBackground(base.project, base.background, mode),
    },
    trees,
  };
}
