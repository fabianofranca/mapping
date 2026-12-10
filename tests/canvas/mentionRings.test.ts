import Konva from 'konva/lib/Core';
import { beforeAll, describe, expect, it } from 'vitest';
import { mentionRingMarkings } from '../../src/canvas/mentionRings';
import { MentionRingRenderer } from '../../src/canvas/renderers/mentionRings';
import { canvasProject, editorFor, frameOf, installFakeCanvas, TOKENS } from './harness';

// The rings of the markings that mention or assign the current person (stage #4149, MN7, decision 24): which markings
// get one and how the renderer draws it.

const ALL_FULL = new Map([
  ['M1', 'full' as const],
  ['M2', 'full' as const],
  ['M3', 'full' as const],
]);

describe('mentionRingMarkings', () => {
  const project = canvasProject();

  it('keeps the markings of the drawn project that the inbox lists, in project order', () => {
    expect(mentionRingMarkings(project, new Set(['M3', 'M1']), ALL_FULL, false)).toEqual([
      'M1',
      'M3',
    ]);
  });

  it('drops a hidden marking, an id the project does not draw (another page) and an arrow', () => {
    const visibility = new Map([...ALL_FULL, ['M1', 'hidden' as const]]);
    expect(
      mentionRingMarkings(
        project,
        new Set(['M1', 'M2', 'other-page', 'AR1']),
        visibility,
        false,
      ),
    ).toEqual(['M2']);
  });

  it('draws none in the Proposed view or without a project', () => {
    expect(mentionRingMarkings(project, new Set(['M1']), ALL_FULL, true)).toEqual([]);
    expect(mentionRingMarkings(null, new Set(['M1']), ALL_FULL, false)).toEqual([]);
  });

  it('is the same empty list for no marking, so the frame compares equal', () => {
    expect(mentionRingMarkings(project, new Set(), ALL_FULL, false)).toBe(
      mentionRingMarkings(project, new Set(), ALL_FULL, false),
    );
  });
});

describe('MentionRingRenderer', () => {
  beforeAll(() => installFakeCanvas());

  function draw(markings: readonly string[], scale = 1) {
    const editor = editorFor(canvasProject());
    const group = new Konva.Group();
    const renderer = new MentionRingRenderer(group);
    const frame = frameOf(editor, {
      mentionRings: { markings, color: 'teal' },
      viewport: { x: 0, y: 0, scale },
    });
    const placements = new Map(
      editor.store.project.peek()!.containers.map((c) => [c.id, c.placement!]),
    );
    renderer.render(frame, placements);
    return { renderer, group };
  }

  it('draws one ring per marking, outside its box, in the color of the person and the token width', () => {
    const { renderer } = draw(['M1']);
    expect(renderer.size).toBe(1);
    const ring = renderer.node('M1');
    const w = TOKENS.mentionRing.width;
    // M1 is at (100, 100, 600, 500) in the canvas: the stroke is centered half a width outside the edge.
    expect(ring?.stroke()).toBe(TOKENS.mentionRing.colors.teal);
    expect(ring?.strokeWidth()).toBeCloseTo(w);
    expect(ring?.x()).toBeCloseTo(100 - w / 2);
    expect(ring?.width()).toBeCloseTo(600 + w);
    expect(ring?.listening()).toBe(false);
  });

  it('keeps the width on the screen when zoomed', () => {
    const { renderer } = draw(['M1'], 2);
    expect(renderer.node('M1')?.strokeWidth()).toBeCloseTo(TOKENS.mentionRing.width / 2);
  });

  it('destroys the ring of a marking that left the list, and counts what it draws', () => {
    const { renderer, group } = draw(['M1', 'M2']);
    expect(renderer.size).toBe(2);
    const editor = editorFor(canvasProject());
    const placements = new Map(
      editor.store.project.peek()!.containers.map((c) => [c.id, c.placement!]),
    );
    renderer.render(
      frameOf(editor, { mentionRings: { markings: ['M2'], color: 'teal' } }),
      placements,
    );
    expect(renderer.size).toBe(1);
    expect(renderer.node('M1')).toBeUndefined();
    renderer.render(frameOf(editor, { mentionRings: null }), placements);
    expect(renderer.size).toBe(0);
    expect(group.children).toHaveLength(0);
  });
});
