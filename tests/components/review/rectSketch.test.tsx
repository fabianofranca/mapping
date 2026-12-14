import { cleanup, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  setMarkingRect,
  setMarkingSpace,
  type Change,
  type Project,
  type Rect,
} from '../../../src/model';
import { changeSketch } from '../../../src/ui/review/RectSketch';
import { locale } from '../../../src/store/settings';
import { RectSketch } from '../../../src/ui/review/RectSketch';
import { propose } from '../../model/proposalFixtures';
import { r, raw, structureProject } from '../../support/structureFixtures';
import { rv3OpenField, showReviewPanel } from './reviewHarness';

// The position sketch (stage #3206, RV6, decision 10): a small inline SVG with the container's box
// at the sketch width, the old rectangle dashed and the new one solid; a canvas marking frames the
// union of both rectangles. Strokes come from CSS classes (no `style` attribute).

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

const attrs = (el: Element | null) => ({
  x: Number(el?.getAttribute('x')),
  y: Number(el?.getAttribute('y')),
  width: Number(el?.getAttribute('width')),
  height: Number(el?.getAttribute('height')),
});

describe('RectSketch', () => {
  it('draws the old rectangle dashed and the new one solid, scaled to the container box', () => {
    const before = r(100, 100, 200, 80);
    const after = r(150, 120, 320, 140);
    render(
      <RectSketch box={{ width: 1000, height: 800 }} before={before} after={after} />,
    );
    const svg = screen.getByRole('img', { name: /dashed/ });
    expect(svg.getAttribute('viewBox')).toBe('0 0 1000 800');
    expect(svg.querySelector('.rect-sketch-box')).not.toBeNull();
    const old = svg.querySelector('.rect-sketch-old');
    const fresh = svg.querySelector('.rect-sketch-new');
    expect(attrs(old)).toEqual(before);
    expect(attrs(fresh)).toEqual(after);
    // The look is a class with tokens: no `style` attribute and no stroke attribute.
    for (const el of svg.querySelectorAll('*')) {
      expect(el.hasAttribute('style')).toBe(false);
      expect(el.hasAttribute('stroke')).toBe(false);
    }
  });

  it('a canvas marking has no box and frames the union of both rectangles', () => {
    const before = r(5000, 5000, 100, 100);
    const after = r(5400, 5200, 100, 100);
    render(<RectSketch box={null} before={before} after={after} />);
    const svg = screen.getByRole('img');
    expect(svg.querySelector('.rect-sketch-box')).toBeNull();
    const [x, y, w, h] = (svg.getAttribute('viewBox') ?? '').split(' ').map(Number) as [
      number,
      number,
      number,
      number,
    ];
    const inside = (rect: Rect) =>
      x <= rect.x &&
      y <= rect.y &&
      x + w >= rect.x + rect.width &&
      y + h >= rect.y + rect.height;
    expect(inside(before)).toBe(true);
    expect(inside(after)).toBe(true);
    // Framed on the two, not on the whole canvas.
    expect(w).toBeLessThan(2000);
  });

  it('a creation has only the solid rectangle and a removal only the dashed one', () => {
    const rect = r(10, 10, 50, 50);
    const { container, rerender } = render(
      <RectSketch box={{ width: 200, height: 200 }} before={null} after={rect} />,
    );
    expect(container.querySelector('.rect-sketch-old')).toBeNull();
    expect(container.querySelector('.rect-sketch-new')).not.toBeNull();
    rerender(<RectSketch box={{ width: 200, height: 200 }} before={rect} after={null} />);
    expect(container.querySelector('.rect-sketch-old')).not.toBeNull();
    expect(container.querySelector('.rect-sketch-new')).toBeNull();
  });
});

function show(before: Project, after: Project, id: string) {
  return showReviewPanel(
    { project: before, proposals: [propose(before, after)] },
    { level: 'item', id },
    { form: false },
  );
}

describe('the sketch in the panel of the Position field', () => {
  it('sits on the position and size row, scaled to the container box', async () => {
    const before = structureProject([raw('P', r(600, 100, 100, 100), { name: 'Plain' })]);
    const after = setMarkingRect(before, 'P', r(650, 120, 150, 100));
    await show(before, after, 'P');
    const svg = rv3OpenField(0).querySelector('svg.rect-sketch');
    expect(svg).not.toBeNull();
    // The fixture container I1 is 1000 × 800.
    expect(svg?.getAttribute('viewBox')).toBe('0 0 1000 800');
    expect(attrs(svg?.querySelector('.rect-sketch-old') ?? null)).toEqual(
      r(600, 100, 100, 100),
    );
    expect(attrs(svg?.querySelector('.rect-sketch-new') ?? null)).toEqual(
      r(650, 120, 150, 100),
    );
  });

  it('a canvas marking is framed on the union of both rectangles', async () => {
    const before = structureProject([
      raw('C', r(5000, 5000, 100, 100), { container: null, name: 'Free' }),
    ]);
    const after = setMarkingRect(before, 'C', r(5300, 5100, 100, 100));
    await show(before, after, 'C');
    const svg = rv3OpenField(0).querySelector('svg.rect-sketch');
    expect(svg).not.toBeNull();
    expect(svg?.querySelector('.rect-sketch-box')).toBeNull();
    const [x, , w] = (svg?.getAttribute('viewBox') ?? '').split(' ').map(Number) as [
      number,
      number,
      number,
    ];
    expect(x).toBeLessThanOrEqual(5000);
    expect(x + (w ?? 0)).toBeGreaterThanOrEqual(5400);
  });

  it('a row that is not a position has no sketch', async () => {
    const before = structureProject([raw('P', r(600, 100, 100, 100), { name: 'Plain' })]);
    const after = {
      ...before,
      markings: before.markings.map((m) => ({ ...m, name: 'New' })),
    };
    await show(before, after, 'P');
    const panel = rv3OpenField(0);
    expect(panel.querySelector('.field-change-before')).not.toBeNull();
    expect(document.querySelector('svg.rect-sketch')).toBeNull();
  });
});

describe('changeSketch', () => {
  it('a rect change of a marking that also changes container has no sketch (two spaces, one box)', () => {
    const current = structureProject([raw('P', r(600, 100, 100, 100))]);
    const preview = setMarkingSpace(current, 'P', null, r(1200, 100, 100, 100));
    const change = {
      id: 'c1',
      entity: 'marking',
      entityId: 'P',
      kind: 'update',
      field: 'rect',
      from: r(600, 100, 100, 100),
      to: r(1200, 100, 100, 100),
    } as unknown as Change;
    const names = { current, preview, proposal: {} as never };
    expect(changeSketch(names, change)).toBeNull();
    // Same container on both sides: the sketch stays.
    expect(changeSketch({ ...names, preview: current }, change)).not.toBeNull();
  });
});
