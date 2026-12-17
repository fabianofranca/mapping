import {
  createArrow,
  createMarking,
  type ArrowSide,
  type ArrowStyle,
  type Project,
  type ProjectContainer,
  type Rect,
} from '../../src/model';
import { emptyProject } from './fixtures';

// Pure scenes for the router that takes an arrow around the screens (`src/model/arrowAvoid.ts`): containers placed on
// the canvas at scale 1 (a screen is its `rect`), a marking per end and the arrows between them.

export interface ScreenSpec {
  readonly id: string;
  /** The screen on the canvas: its placement and size. */
  readonly rect: Rect;
}

export function screenOf(spec: ScreenSpec, pageId = 'PG1'): ProjectContainer {
  return {
    id: spec.id,
    name: null,
    parentId: null,
    pageId,
    markingColor: null,
    locked: false,
    source: null,
    file: null,
    background: null,
    width: spec.rect.width,
    height: spec.rect.height,
    placement: { x: spec.rect.x, y: spec.rect.y, scale: 1 },
  } as ProjectContainer;
}

/** A project with the screens (all on page `PG1`) and nothing else. */
export function screensProject(screens: readonly ScreenSpec[]): Project {
  const p = emptyProject();
  return { ...p, containers: screens.map((s) => screenOf(s)) };
}

/** A marking inside the screen, `rect` in the screen's own pixels. */
export function withMarking(p: Project, id: string, screen: string, rect: Rect): Project {
  return createMarking(p, { id, containerId: screen, rect });
}

export function withArrowBetween(
  p: Project,
  id: string,
  from: string,
  to: string,
  style: ArrowStyle,
  sides: { fromSide?: ArrowSide; toSide?: ArrowSide } = {},
): Project {
  return createArrow(p, {
    id,
    from,
    to,
    style,
    fromSide: sides.fromSide ?? null,
    toSide: sides.toSide ?? null,
  });
}

/** Three 300×400 screens in a row, 200 apart, a marking in the middle of the first and of the third. */
export function threeInARow(style: ArrowStyle, sides = {}): Project {
  let p = screensProject([
    { id: 'S1', rect: { x: 0, y: 0, width: 300, height: 400 } },
    { id: 'S2', rect: { x: 500, y: 0, width: 300, height: 400 } },
    { id: 'S3', rect: { x: 1000, y: 0, width: 300, height: 400 } },
  ]);
  p = withMarking(p, 'A', 'S1', { x: 100, y: 150, width: 100, height: 100 });
  p = withMarking(p, 'B', 'S3', { x: 100, y: 150, width: 100, height: 100 });
  return withArrowBetween(p, 'r', 'A', 'B', style, sides);
}

/**
 * A page of `rows × 4` screens (300×400, 200 apart) with a marking in each and `arrows` arrows that each cross at least
 * one screen: first the horizontal ones (column 0 → 2, 1 → 3, 0 → 3 of a row), then the vertical ones (a screen to the
 * one two rows below it), in every style in turn.
 */
export function crossingGrid(rows: number, arrows: number): Project {
  const COLUMNS = 4;
  const specs: ScreenSpec[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < COLUMNS; c++) {
      specs.push({
        id: `S${r}_${c}`,
        rect: { x: c * 500, y: r * 600, width: 300, height: 400 },
      });
    }
  }
  let p = screensProject(specs);
  specs.forEach((s, i) => {
    p = withMarking(p, `M${i}`, s.id, { x: 100, y: 150, width: 100, height: 100 });
  });
  const pairs: [number, number][] = [];
  const at = (r: number, c: number) => r * COLUMNS + c;
  for (let r = 0; r < rows; r++) {
    pairs.push([at(r, 0), at(r, 2)], [at(r, 1), at(r, 3)], [at(r, 0), at(r, 3)]);
  }
  for (let r = 0; r + 2 < rows; r++) {
    for (let c = 0; c < COLUMNS; c++) pairs.push([at(r, c), at(r + 2, c)]);
  }
  const styles: readonly ArrowStyle[] = ['elbow', 'curve', 'straight'];
  pairs.slice(0, arrows).forEach(([from, to], i) => {
    p = withArrowBetween(p, `r${i}`, `M${from}`, `M${to}`, styles[i % 3] as ArrowStyle);
  });
  return p;
}
