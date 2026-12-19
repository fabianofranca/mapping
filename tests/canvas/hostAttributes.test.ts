import { describe, expect, it } from 'vitest';
import { arrowHandles, arrowShape } from '../../src/canvas/arrowGeometry';
import type { LayerMarkerPlace } from '../../src/canvas/layerMarkers';
import {
  formatArrowHandles,
  formatArrowMarkers,
  formatContainerBoxes,
  formatLayerMarkerBoxes,
  formatNotices,
  formatQuickReview,
  formatSelection,
} from '../../src/canvas/hostAttributes';
import { setArrowRoute, setArrowStyle, type Placement } from '../../src/model';
import { resolveSelection } from '../../src/store/ui';
import { arrowProject, withArrow } from '../model/arrowFixtures';
import { withRel, withRelSpec } from '../model/arrowLookFixtures';
import { visibleArrowShapes } from '../../src/canvas/arrowGeometry';

// Text of the test attributes of `.canvas-host` (stage #1076): `data-selection`,
// `data-arrow-handles` and `data-container-boxes`. Pure functions, without Konva.

const view = { x: 10, y: 20, scale: 0.5 };
const r2 = (n: number) => String(Math.round(n * 100) / 100);

function shapeOf(project = arrowProject()) {
  const arrow = project.arrows.find((a) => a.id === 'r1');
  const shape = arrow && arrowShape(project, arrow);
  if (!shape) throw new Error('forma');
  return shape;
}

describe('formatSelection', () => {
  const project = arrowProject();

  it('"<type> <id>" of each selection type', () => {
    expect(formatSelection(project, { kind: 'marking', id: 'a1' })).toBe('marking a1');
    expect(formatSelection(project, { kind: 'image', id: 'B' })).toBe('image B');
    expect(formatSelection(project, { kind: 'arrow', id: 'r1' })).toBe('arrow r1');
  });

  it('null without selection and with an item outside the project', () => {
    expect(formatSelection(project, null)).toBeNull();
    expect(formatSelection(null, { kind: 'marking', id: 'a1' })).toBeNull();
    expect(
      formatSelection(project, { kind: 'marking', id: 'does-not-exist' }),
    ).toBeNull();
    expect(formatSelection(project, { kind: 'arrow', id: 'does-not-exist' })).toBeNull();
    expect(resolveSelection(project, { kind: 'image', id: 'does-not-exist' })).toBeNull();
    expect(formatSelection(project, { kind: 'image', id: 'does-not-exist' })).toBeNull();
  });
});

describe('formatArrowHandles', () => {
  it('curve with one waypoint: center, from, to, point0, mid0 and mid1', () => {
    const project = setArrowStyle(
      setArrowRoute(arrowProject(), 'r1', [{ x: 400, y: 800 }]),
      'r1',
      'curve',
    );
    const shape = shapeOf(project);
    const handles = arrowHandles(shape, view.scale);
    const text = formatArrowHandles(shape, view);
    const names = text.split(';').map((entry) => entry.split(' ')[0]);
    expect(names).toEqual(['center', 'from', 'to', 'point0', 'mid0', 'mid1']);
    const at = (p: { x: number; y: number }) =>
      `${r2(p.x * view.scale + view.x)} ${r2(p.y * view.scale + view.y)}`;
    const entries = text.split(';');
    expect(entries[0]).toBe(`center ${at(shape.label)}`);
    expect(entries[1]).toBe(`from ${at(handles[0]!.at)}`);
    expect(entries[2]).toBe(`to ${at(handles[1]!.at)}`);
    expect(entries[3]).toBe(`point0 ${at({ x: 400, y: 800 })}`);
    expect(entries[4]).toBe(`mid0 ${at(handles[3]!.at)}`);
    expect(entries[5]).toBe(`mid1 ${at(handles[4]!.at)}`);
  });

  it('elbow: center, from, to and segment<i>', () => {
    const shape = shapeOf(setArrowStyle(arrowProject(), 'r1', 'elbow'));
    const text = formatArrowHandles(shape, { x: 0, y: 0, scale: 1 });
    const names = text.split(';').map((entry) => entry.split(' ')[0]);
    expect(names).toEqual(['center', 'from', 'to', 'segment0']);
    const segment = arrowHandles(shape, 1).find((h) => h.kind === 'segment');
    expect(text.split(';')[3]).toBe(`segment0 ${r2(segment!.at.x)} ${r2(segment!.at.y)}`);
  });

  it('the handles depend on the scale (short midpoints disappear)', () => {
    const shape = shapeOf();
    const near = formatArrowHandles(shape, { x: 0, y: 0, scale: 1 });
    const far = formatArrowHandles(shape, { x: 0, y: 0, scale: 0.001 });
    expect(far.split(';').length).toBeLessThan(near.split(';').length);
  });
});

describe('formatContainerBoxes', () => {
  const project = arrowProject();
  const placements = new Map<string, Placement>([
    ['A', { x: 0, y: 0, scale: 1 }],
    ['B', { x: 2000, y: 0, scale: 2 }],
  ]);

  it('one entry per placed container, in project order', () => {
    const text = formatContainerBoxes(project.containers, placements);
    expect(text).toBe('A 0 0 1000 1000 1;B 2000 0 1000 1000 2');
  });

  it('container without placement is left out; none placed gives null', () => {
    const only = new Map([['B', { x: 2000, y: 0, scale: 2 }]]);
    expect(formatContainerBoxes(project.containers, only)).toBe('B 2000 0 1000 1000 2');
    expect(formatContainerBoxes(project.containers, new Map())).toBeNull();
  });
});

describe('formatArrowMarkers', () => {
  const shapes = (kinds: string[]) => {
    let p = withRelSpec(arrowProject());
    kinds.forEach((kind, i) => {
      const id = i === 0 ? 'r1' : `r${i + 1}`;
      if (i > 0) p = withArrow(p, id, 'a3', 'b2');
      p = withRel(p, id, 'rel', kind);
    });
    return visibleArrowShapes(p, new Map());
  };

  it('counts the start and end markers other than none, sorted and joined by commas', () => {
    expect(formatArrowMarkers(shapes(['composition', 'dependency']))).toBe(
      'diamond:1,dot:1,open-arrow:2',
    );
  });

  it('is empty without arrows or with only bare ones', () => {
    expect(formatArrowMarkers([])).toBe('');
  });

  it('counts the default end as arrow', () => {
    expect(formatArrowMarkers(visibleArrowShapes(arrowProject(), new Map()))).toBe(
      'arrow:1',
    );
  });
});

describe('formatQuickReview', () => {
  it('"<proposalId>:<mode>:<items>"', () => {
    expect(formatQuickReview('P1', 'ghost', 3)).toBe('P1:ghost:3');
    expect(formatQuickReview('P7', 'peek', 0)).toBe('P7:peek:0');
  });
});

describe('formatLayerMarkerBoxes', () => {
  const place = {
    markingId: 'M1',
    entries: [{ layerId: 'A' }, { layerId: 'B' }],
    box: { x: 10, y: 20, width: 30, height: 4 },
  } as unknown as LayerMarkerPlace;

  it('lists marking, layer ids and the box in CSS px relative to the host', () => {
    expect(formatLayerMarkerBoxes([place], { x: 5, y: 7, scale: 2 })).toBe(
      'M1 A+B 25 47 60 8',
    );
  });

  it('is null without a pill', () => {
    expect(formatLayerMarkerBoxes([], { x: 0, y: 0, scale: 1 })).toBeNull();
  });
});

describe('formatNotices', () => {
  const place = {
    notice: { kind: 'arrival', targetId: 'I2' },
    box: { x: 10, y: 20, width: 30, height: 4 },
  } as unknown as Parameters<typeof formatNotices>[0][number];

  it('lists kind, target and the box in CSS px relative to the host', () => {
    expect(formatNotices([place, place], { x: 5, y: 7, scale: 2 })).toBe(
      'arrival I2 25 47 60 8;arrival I2 25 47 60 8',
    );
  });

  it('is null without a pill', () => {
    expect(formatNotices([], { x: 0, y: 0, scale: 1 })).toBeNull();
  });
});
