import Konva from 'konva/lib/Core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { arrivalMarks } from '../../../src/canvas/arrivals';
import { ArrivalRenderer } from '../../../src/canvas/renderers/arrivals';
import { t } from '../../../src/i18n';
import type { Arrival, Project } from '../../../src/model';
import { canvasProject, editorFor, frameOf, installFakeCanvas, TOKENS } from '../harness';

beforeAll(installFakeCanvas);
afterAll(() => vi.restoreAllMocks());

// The "Arrival area" band (PE3, decision 8; the badge became a notice in LM7): size in screen px
// (inverse of the zoom scale), colors only from the theme tokens.

const withArrival = (p: Project, root: string, fromName: string): Project => ({
  ...p,
  arrivals: [...p.arrivals, { root, from: 'V', fromName } satisfies Arrival],
});

function setup(project: Project = withArrival(canvasProject(), 'I2', 'Front')) {
  const editor = editorFor(project);
  const layer = new Konva.Group();
  const renderer = new ArrivalRenderer(layer);
  const frame = (zoom = 1, marks = arrivalMarks(project)) =>
    frameOf(editor, {
      project,
      arrivals: marks,
      viewport: { x: 0, y: 0, scale: zoom },
    });
  return { renderer, frame, layer, project };
}

describe('ArrivalRenderer', () => {
  it('without marks it draws nothing', () => {
    const { renderer, frame } = setup(canvasProject());
    renderer.render(frame());
    expect(renderer.bandVisible).toBe(false);
  });

  it('the band is dashed, has the title and the subtitle, and disappears with the mark', () => {
    const { renderer, frame } = setup();
    renderer.render(frame());
    expect(renderer.bandVisible).toBe(true);
    expect(renderer.band.box.dash().length).toBeGreaterThan(0);
    expect(renderer.band.title.text()).toBe(t('perspective.canvas.arrivalArea'));
    expect(renderer.band.hint.text()).toBe(t('perspective.canvas.arrivalAreaHint'));
    expect(renderer.band.box.stroke()).toBe(TOKENS.selectSecondary);
    renderer.render(frame(1, null));
    expect(renderer.bandVisible).toBe(false);
  });

  it('no band when the mark is in the middle of the content (only the badge)', () => {
    const project = withArrival(canvasProject(), 'I1', 'Front');
    const { renderer, frame } = setup(project);
    renderer.render(frame());
    expect(renderer.bandVisible).toBe(false);
  });
});
