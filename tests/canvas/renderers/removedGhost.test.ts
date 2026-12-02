import Konva from 'konva/lib/Core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ComponentLayerRenderer } from '../../../src/canvas/components/componentLayer';
import { RemovedGhostRenderer } from '../../../src/canvas/renderers/removedGhost';
import { sampleProject } from '../../model/fixtures';
import { editorFor, frameOf, installFakeCanvas, TOKENS } from '../harness';

beforeAll(installFakeCanvas);
afterAll(() => vi.restoreAllMocks());

// The faded group of what leaves (stage #3206, RV2): born on demand, with the palette of the frame.

function fakeDrawings() {
  const render = vi.fn<(...args: unknown[]) => boolean>(() => true);
  const layer = {
    render,
    destroy: vi.fn(),
    reveal: vi.fn(() => false),
    refreshImages: vi.fn(() => false),
    refreshPackageImages: vi.fn(() => false),
    size: 0,
  };
  return {
    layer: layer as unknown as ComponentLayerRenderer,
    render,
    destroy: layer.destroy,
  };
}

describe('RemovedGhostRenderer', () => {
  const ghost = () => ({
    project: { ...sampleProject(), markings: [], containers: [] },
    drawings: new Map(),
  });

  it('builds its drawings only when something leaves, so the controller palette is known by then', () => {
    const editor = editorFor();
    const parent = new Konva.Layer();
    const made = vi.fn(() => fakeDrawings().layer);
    const renderer = new RemovedGhostRenderer(new Konva.Layer(), parent, made);
    // Nothing leaves: nothing is built and the layer's children are untouched.
    expect(made).not.toHaveBeenCalled();
    expect(renderer.render(frameOf(editor, { removedGhost: null }), new Map())).toBe(
      false,
    );
    expect(parent.getChildren()).toHaveLength(0);
    renderer.render(frameOf(editor, { removedGhost: ghost() }), new Map());
    expect(made).toHaveBeenCalledTimes(1);
    expect(parent.findOne('.review-removed')?.opacity()).toBe(TOKENS.opacity.ancestor);
  });

  it('the faded images sit at the bottom of the images layer, under the images that stay', () => {
    const editor = editorFor();
    const imageLayer = new Konva.Layer();
    const stays = new Konva.Group({ name: 'stays' });
    imageLayer.add(stays);
    const renderer = new RemovedGhostRenderer(
      imageLayer,
      new Konva.Layer(),
      () => fakeDrawings().layer,
    );
    renderer.render(frameOf(editor, { removedGhost: ghost() }), new Map());
    const names = imageLayer.getChildren().map((c) => c.name());
    expect(names).toEqual(['review-removed-images', 'stays']);
    expect(imageLayer.findOne('.review-removed-images')?.opacity()).toBe(
      TOKENS.opacity.ancestor,
    );
  });

  it('a new theme (another component palette) builds new drawings', () => {
    const editor = editorFor();
    const first = fakeDrawings();
    const second = fakeDrawings();
    const made = vi
      .fn()
      .mockReturnValueOnce(first.layer)
      .mockReturnValueOnce(second.layer);
    const renderer = new RemovedGhostRenderer(new Konva.Layer(), new Konva.Layer(), made);
    renderer.render(frameOf(editor, { removedGhost: ghost() }), new Map());
    const dark = { ...TOKENS, component: { ...TOKENS.component } };
    renderer.render(frameOf(editor, { removedGhost: ghost(), tokens: dark }), new Map());
    expect(made).toHaveBeenCalledTimes(2);
    expect(first.destroy).toHaveBeenCalled();
    expect(second.render).toHaveBeenCalled();
  });

  it('with no removed container, the drawn placements are handed over as they are (no copy)', () => {
    const editor = editorFor();
    const drawings = fakeDrawings();
    const renderer = new RemovedGhostRenderer(
      new Konva.Layer(),
      new Konva.Layer(),
      () => drawings.layer,
    );
    const placements = new Map([['I1', { x: 0, y: 0, scale: 1 }]]);
    renderer.render(frameOf(editor, { removedGhost: ghost() }), placements);
    expect(drawings.render.mock.calls[0]?.[2]).toBe(placements);
  });
});
