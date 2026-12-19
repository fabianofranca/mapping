import Konva from 'konva/lib/Core';
import type { Path as KonvaPath } from 'konva/lib/shapes/Path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { arrivalBadgeSpot, arrivalMarks } from '../../../src/canvas/arrivals';
import { canvasNotices } from '../../../src/canvas/notices';
import { ArrivalRenderer } from '../../../src/canvas/renderers/arrivals';
import { NoticeRenderer } from '../../../src/canvas/renderers/notices';
import type { Arrival, Project } from '../../../src/model';
import { t } from '../../../src/i18n';
import { PERSPECTIVE_PATHS } from '../../../src/utils/perspectiveGlyph';
import { canvasProject, editorFor, frameOf, installFakeCanvas, TOKENS } from '../harness';

beforeAll(installFakeCanvas);
afterAll(() => vi.restoreAllMocks());

// The notice pill (stage #5127, LM7, decision 36): white, the perspective glyph and the label, at the arrival badge's place.

const withArrival = (p: Project, root: string, fromName: string): Project => ({
  ...p,
  arrivals: [...p.arrivals, { root, from: 'V', fromName } satisfies Arrival],
});

function setup(project: Project = withArrival(canvasProject(), 'I2', 'Data')) {
  const editor = editorFor(project);
  const layer = new Konva.Group();
  const strip = new ArrivalRenderer(layer);
  const renderer = new NoticeRenderer(layer);
  const draw = (zoom = 1, marks = arrivalMarks(project)) => {
    const frame = frameOf(editor, {
      project,
      arrivals: marks,
      viewport: { x: 0, y: 0, scale: zoom },
    });
    const context = strip.render(frame);
    renderer.render(frame, canvasNotices(marks), context);
    return { frame, context };
  };
  return { renderer, strip, draw, project };
}

describe('NoticeRenderer', () => {
  it('draws nothing without a notice', () => {
    const { renderer, draw } = setup(canvasProject());
    draw();
    expect(renderer.count).toBe(0);
    expect(renderer.places).toEqual([]);
  });

  it('one white pill with the perspective glyph and the label, in the marker tokens', () => {
    const { renderer, draw } = setup();
    draw();
    const node = renderer.node('arrival:I2');
    expect(renderer.count).toBe(1);
    expect(node?.box.fill()).toBe(TOKENS.marker.fill);
    expect(node?.label.text()).toBe(t('perspective.canvas.cameFrom', { name: 'Data' }));
    expect(node?.label.fill()).toBe(TOKENS.marker.text);
    const paths = node?.glyph.getChildren().map((p) => (p as KonvaPath).data());
    expect(paths).toEqual([...PERSPECTIVE_PATHS]);
  });

  it('sits at the place the arrival badge gets and has a fixed size on screen', () => {
    const { renderer, draw, project } = setup();
    const { frame, context } = draw(2);
    const place = renderer.places[0];
    const node = renderer.node('arrival:I2');
    const width = place!.box.width * 2;
    const rect = arrivalMarks(project)!.badges[0]!.rect;
    const at = arrivalBadgeSpot(
      rect,
      2,
      width,
      TOKENS.arrival,
      context.view,
      context.avoid,
      frame.arrivals?.roots,
      'I2',
      context.label ? [context.label] : [],
    );
    expect(place?.box.x).toBeCloseTo(at.x);
    expect(place?.box.y).toBeCloseTo(at.y);
    expect(node?.group.scaleX()).toBeCloseTo(0.5);
    expect(node?.box.height()).toBe(TOKENS.arrival.height);
  });

  it('leaves the strip to the arrivals renderer and destroys a pill when the notice goes', () => {
    const { renderer, strip, draw } = setup();
    draw();
    expect(strip.bandVisible).toBe(true);
    draw(1, null);
    expect(renderer.count).toBe(0);
    expect(strip.bandVisible).toBe(false);
  });
});
