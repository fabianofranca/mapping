// RN4 (#4200, decision 12 of #4150): the link under the pointer, only on the single selected marking.
import { describe, expect, it } from 'vitest';
import { linkUnder, selectedLinkCount } from '../../../src/canvas/input/links';
import type { ComponentDrawing, ComponentDrawings } from '../../../src/model';
import { canvasProject } from '../harness';

const project = canvasProject(); // M1 in I1 at (100,100,600,500), placement (0,0) scale 1; M3 in I2 at (1100,0).

function drawingWith(
  markingId: string,
  links: ComponentDrawing['links'],
  extra: Partial<ComponentDrawing> = {},
): ComponentDrawings {
  const drawing = { markingId, links, ...extra } as unknown as ComponentDrawing;
  return new Map([[markingId, drawing]]);
}

const LINKS = [
  { rect: { x: 110, y: 120, width: 80, height: 20 }, href: 'https://example.com' },
  { rect: { x: 110, y: 160, width: 80, height: 20 }, href: 'mapping://p/m/ab' },
];
const M1 = [{ kind: 'marking', id: 'M1' }] as const;

describe('linkUnder', () => {
  const drawings = drawingWith('M1', LINKS);

  it('returns the address of the box under the point, on the selected marking', () => {
    expect(linkUnder(project, drawings, M1, { x: 150, y: 130 })).toBe(
      'https://example.com',
    );
    expect(linkUnder(project, drawings, M1, { x: 150, y: 170 })).toBe('mapping://p/m/ab');
    expect(linkUnder(project, drawings, M1, { x: 150, y: 150 })).toBeNull();
    expect(linkUnder(project, drawings, M1, { x: 500, y: 500 })).toBeNull();
  });

  it('works only with a single selected marking', () => {
    const point = { x: 150, y: 130 };
    expect(linkUnder(project, drawings, [], point)).toBeNull();
    expect(
      linkUnder(project, drawings, [{ kind: 'marking', id: 'M2' }], point),
    ).toBeNull();
    expect(linkUnder(project, drawings, [{ kind: 'image', id: 'I1' }], point)).toBeNull();
    expect(
      linkUnder(
        project,
        drawings,
        [
          { kind: 'marking', id: 'M2' },
          { kind: 'marking', id: 'M1' },
        ],
        point,
      ),
    ).toBeNull();
    expect(linkUnder(null, drawings, M1, point)).toBeNull();
  });

  it('takes the point to the marking space: a placed container moves and scales it', () => {
    // M3 is in I2, placed at (1100, 0): its pixel (60, 60) is the canvas point (1160, 60).
    const other = drawingWith('M3', [
      { rect: { x: 50, y: 50, width: 40, height: 20 }, href: 'https://far.example' },
    ]);
    const items = [{ kind: 'marking', id: 'M3' }] as const;
    expect(linkUnder(project, other, items, { x: 1160, y: 60 })).toBe(
      'https://far.example',
    );
    expect(linkUnder(project, other, items, { x: 60, y: 60 })).toBeNull();
  });

  it('a hidden drawing has no link, and a slot clip cuts the box', () => {
    const point = { x: 150, y: 130 };
    expect(
      linkUnder(project, drawingWith('M1', LINKS, { hidden: true }), M1, point),
    ).toBeNull();
    const clipped = drawingWith('M1', LINKS, {
      clip: { x: 0, y: 0, width: 120, height: 125 },
    });
    expect(linkUnder(project, clipped, M1, point)).toBeNull();
    expect(linkUnder(project, clipped, M1, { x: 115, y: 122 })).toBe(
      'https://example.com',
    );
  });

  it('the box drawn last wins where two overlap', () => {
    const stacked = drawingWith('M1', [
      { rect: { x: 100, y: 100, width: 100, height: 100 }, href: 'https://under.test' },
      { rect: { x: 120, y: 120, width: 20, height: 20 }, href: 'https://over.test' },
    ]);
    expect(linkUnder(project, stacked, M1, { x: 130, y: 130 })).toBe('https://over.test');
    expect(linkUnder(project, stacked, M1, { x: 110, y: 110 })).toBe(
      'https://under.test',
    );
  });

  it('a marking with no drawing or no link has none', () => {
    expect(linkUnder(project, new Map(), M1, { x: 150, y: 130 })).toBeNull();
    expect(
      linkUnder(project, drawingWith('M1', undefined), M1, { x: 150, y: 130 }),
    ).toBeNull();
  });
});

describe('selectedLinkCount', () => {
  it('counts the boxes of the single selected marking, else 0', () => {
    const drawings = drawingWith('M1', LINKS);
    expect(selectedLinkCount(project, drawings, M1)).toBe(2);
    expect(selectedLinkCount(project, drawings, [])).toBe(0);
    expect(selectedLinkCount(project, drawings, [{ kind: 'marking', id: 'M2' }])).toBe(0);
    expect(selectedLinkCount(null, drawings, M1)).toBe(0);
  });
});
