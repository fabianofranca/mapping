// D2 (#5548, delivery #5491, decision 33): the PNG of a container has no pixel of what lies past the container's edge.
// The raster here is taller than the container, so a drawing that is not clipped at the edge would show below it.
import { describe, expect, it } from 'vitest';
import { approximateMeasurer, layoutTrees, type Project } from '../../src/model';
import { paintContainerDrawings } from '../../mcp/image/containerDrawing';
import { createRaster } from '../../mcp/image/raster';
import { addSized, libraryWith } from '../support/materializedSizeLibrary';

type Json = Record<string, unknown>;

const column = (component: Json): Json => {
  const template = component.template as Json;
  const slot = (template.children as Json[])[0] as Json;
  return {
    ...component,
    sizing: { width: 300, height: 400 },
    template: {
      ...template,
      children: [
        { ...slot, layout: { type: 'column', gap: 0, padding: 0, scroll: true } },
      ],
    },
  };
};

const lib = libraryWith({ box: column }, { container: { width: 1000, height: 800 } });

const laid = (): Project => {
  let p = addSized(lib, lib.base, 'B', 'box', { x: 0, y: 0, width: 300, height: 400 });
  for (let i = 0; i < 20; i++) {
    p = addSized(
      lib,
      p,
      `K${i}`,
      'sized',
      { x: 0, y: 0, width: 100, height: 80 },
      { parentId: 'B', values: { w: 100, h: 80 } },
    );
  }
  return layoutTrees(p, lib.catalog, approximateMeasurer).project;
};

describe('render_container clips at the container edge (D2)', () => {
  it('paints nothing below the edge of a column that runs past it', () => {
    const raster = createRaster(1000, 1700);
    raster.data.fill(255);
    paintContainerDrawings(raster, { project: laid(), catalog: lib.catalog }, 'I1', {
      scaleX: 1,
      scaleY: 1,
      clip: { x: 0, y: 0, width: 1000, height: 1700 },
    });
    let painted = 0;
    for (let y = 800; y < 1700; y++)
      for (let x = 0; x < 1000; x++)
        if (raster.data[(y * 1000 + x) * 4] !== 255) painted++;
    expect(painted).toBe(0);
  });
});
