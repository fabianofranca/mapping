// The `mirror` icon before the name of a named mirror's title (stage #5513, decision 13): the glyph
// in the name's color over its surface halo, as tall as the title's line. Only a mirror gets a node.
import Konva from 'konva/lib/Core';
import { Path as KonvaPath } from 'konva/lib/shapes/Path';
import { MIRROR_PATHS } from '../mirrorGlyph';
import type { CanvasTokens } from '../theme';
import { HALO_WIDTH } from './metrics';

/** The glyph's grid and stroke (the interface icon's, `ui/icons.tsx`). */
const GLYPH_GRID = 16;
const GLYPH_STROKE = 1.25;

/** Screen px between the icon and the name. */
const MARK_GAP = 4;

/** How far the name of a title starts after its icon, in canvas units. */
export function mirrorMarkOffset(tokens: CanvasTokens, zoom: number): number {
  return (tokens.type.image.line + MARK_GAP) / zoom;
}

export function createMirrorMark(): Konva.Group {
  const mark = new Konva.Group({ name: 'container-title-mirror' });
  // All the halos below all the strokes, so no halo covers a neighbor stroke.
  for (const layer of ['halo', 'ink']) {
    mark.add(
      ...MIRROR_PATHS.map(
        (data) =>
          new KonvaPath({ data, name: layer, lineCap: 'round', lineJoin: 'round' }),
      ),
    );
  }
  return mark;
}

/** Places the icon at `y`, `side` canvas units tall. */
export function updateMirrorMark(
  mark: Konva.Group,
  y: number,
  side: number,
  zoom: number,
  tokens: CanvasTokens,
): void {
  const scale = side / GLYPH_GRID;
  mark.setAttrs({ visible: true, x: 0, y, scaleX: scale, scaleY: scale });
  // The halo's width is in screen px, as the title's: taken back to the glyph's grid.
  const halo = GLYPH_STROKE + (2 * HALO_WIDTH) / zoom / scale;
  for (const path of mark.getChildren()) {
    const under = path.name() === 'halo';
    path.setAttrs({
      stroke: under ? tokens.surface : tokens.text,
      strokeWidth: under ? halo : GLYPH_STROKE,
    });
  }
}
