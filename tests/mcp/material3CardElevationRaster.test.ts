// CL1.1 (stage #5492): the server raster paints the shadow of an elevated card with `defaultElevation` 12 below the
// card, wider than the plain elevated card's (R138.16 read white there).
import { describe, expect, it } from 'vitest';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import { createRaster } from '../../mcp/image/raster';
import { paintScene } from '../../mcp/image/sceneRaster';
import { createFontBook, measurerFor } from '../../mcp/image/textMeasurer';
import { drawIn, files } from '../support/material3Library';
import type { FrameNode } from '../../src/model/components/scene';

const catalog = buildCatalog(files);
const book = createFontBook();

/** The pixels (r) below the bottom edge of a card drawn on a white 200 × 200 canvas, 20 px in. */
function below(values: Record<string, unknown>): number[] {
  const drawing = drawIn(catalog, findEntry(catalog, 'card')!, values as never, 'light');
  const card = drawing.root as FrameNode;
  const root: FrameNode = {
    ...card,
    width: 200,
    height: 200,
    clip: false,
    fills: [{ type: 'solid', color: '#FFFFFF' }],
    effects: [],
    cornerRadius: 0,
    stroke: undefined,
    transform: [1, 0, 0, 1, 0, 0],
    children: [
      { ...card, width: 160, height: 56, transform: [1, 0, 0, 1, 20, 20] } as never,
    ],
  } as never;
  const raster = createRaster(200, 200);
  paintScene(raster, [{ root }], measurerFor(book), {
    scaleX: 1,
    scaleY: 1,
    clip: { x: 0, y: 0, width: 200, height: 200 },
    fonts: book,
  });
  const out: number[] = [];
  for (let y = 76; y < 110; y++) out.push(raster.data[(y * 200 + 100) * 4]!);
  return out;
}

describe('card shadow in the raster (CL1.1)', () => {
  it('defaultElevation 12 paints a shadow below the card, longer than the plain elevated one', () => {
    const plain = below({ title: 'T', composable: 'ElevatedCard' });
    const high = below({ title: 'T', composable: 'ElevatedCard', defaultElevation: 12 });
    const reach = (px: number[]) => px.filter((v) => v < 250).length;
    expect(reach(plain)).toBeGreaterThan(0);
    expect(high[2]).toBeLessThan(255);
    expect(reach(high)).toBeGreaterThan(reach(plain));
  });
});
