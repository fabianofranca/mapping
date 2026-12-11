import {
  arrowScene,
  arrowsOfSpace,
  projectIndex,
  type ArrowPaletteEntry,
  type Project,
  type SpaceArrow,
} from '../../src/model';
import type { TextMeasurer } from '../../src/model/components/instantiate';
import type { SceneDrawing } from './sceneRaster';

// The arrows of one container as one `paintScene` drawing (stage #4306, MV2, decision 10): painted after every
// component drawing, as the canvas's arrow layer sits between the drawings and the markings. There is no raster
// primitive of its own: `arrowScene` gives scene nodes and the scene painter draws them.

/** What picks the arrows a drawing shows. */
export interface ArrowFilter {
  /** Only the arrows whose two ends are in this set (`render_marking`'s subtree); absent = every arrow of the container. */
  readonly markingIds?: ReadonlySet<string> | undefined;
  /** The markings whose drawing is hidden (a slot hidden by `visible`, or under one): an arrow on one is not drawn. */
  readonly hiddenIds: ReadonlySet<string>;
}

/** Is the marking hidden, or under a hidden one? A plain marking has no drawing, so its ancestors are asked. */
function isHidden(project: Project, id: string, hiddenIds: ReadonlySet<string>): boolean {
  if (hiddenIds.size === 0) return false;
  const markings = projectIndex(project).markings;
  const seen = new Set<string>();
  let at: string | null = id;
  while (at !== null && !seen.has(at)) {
    if (hiddenIds.has(at)) return true;
    seen.add(at);
    at = markings.get(at)?.parentId ?? null;
  }
  return false;
}

/** The arrows of `containerId` that `filter` lets through, in project order (decision 1). */
export function arrowsToDraw(
  project: Project,
  containerId: string,
  filter: ArrowFilter,
): readonly SpaceArrow[] {
  const { markingIds, hiddenIds } = filter;
  return arrowsOfSpace(project, containerId).filter(
    (arrow) =>
      (markingIds === undefined ||
        (markingIds.has(arrow.from) && markingIds.has(arrow.to))) &&
      !isHidden(project, arrow.from, hiddenIds) &&
      !isHidden(project, arrow.to, hiddenIds),
  );
}

/** The arrows drawn: the scene drawings (in output pixels, `scale` = output pixels per container pixel) and how many. */
export interface ArrowDrawing {
  readonly drawings: readonly SceneDrawing[];
  readonly count: number;
}

/**
 * The drawing of `arrows`: each scene node of `arrowScene` as its own drawing, in order (the label chips last).
 * `scale` is the render's zoom, so the sizes stay the same at any zoom.
 */
export function arrowDrawing(
  arrows: readonly SpaceArrow[],
  palette: ArrowPaletteEntry,
  scale: number,
  measure: TextMeasurer,
): ArrowDrawing {
  if (arrows.length === 0) return { drawings: [], count: 0 };
  const nodes = arrowScene(arrows, palette, scale, measure);
  return { drawings: nodes.map((root) => ({ root })), count: arrows.length };
}
