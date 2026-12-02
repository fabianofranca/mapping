import { afterEach, describe, expect, it } from 'vitest';
import { place } from '../../src/ui/Popover';

// `place` with a limit (stage #676, AR1, decision 5): the panel never invades the area above
// the limit (the review bar); without a limit, the position is the usual one.

const VIEW = { width: 1000, height: 700 };

function setup(anchorTop: number, panelHeight: number) {
  Object.defineProperty(globalThis, 'innerWidth', {
    value: VIEW.width,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'innerHeight', {
    value: VIEW.height,
    configurable: true,
  });
  const host = document.createElement('span');
  host.getBoundingClientRect = () =>
    ({ top: anchorTop, bottom: anchorTop + 18, left: 100, right: 118 }) as DOMRect;
  const panel = document.createElement('div');
  Object.defineProperty(panel, 'offsetWidth', { value: 300 });
  Object.defineProperty(panel, 'offsetHeight', {
    value: panelHeight,
    configurable: true,
  });
  return { host, panel };
}
const top = (el: HTMLElement) => Number.parseFloat(el.style.top);
afterEach(() => undefined);

describe('place', () => {
  it('without a limit, opens below and, when it does not fit, above, as usual', () => {
    const a = setup(100, 200);
    place(a.host, a.panel, 'start');
    expect(top(a.panel)).toBe(122);
    const b = setup(600, 300);
    place(b.host, b.panel, 'start');
    expect(top(b.panel)).toBe(600 - 4 - 300);
    expect(b.panel.style.maxHeight).toBe('');
  });

  it('with a limit and the trigger near the top, does not invade the bar', () => {
    // It does not fit below (422 + 450 > 692) and above the panel would rise to the window edge.
    const { host, panel } = setup(400, 450);
    place(host, panel, 'start', { top: 60 });
    expect(top(panel)).toBeGreaterThanOrEqual(60);
  });

  it('with no room below or above, opens on the side with more room, with a maximum height and scrolling', () => {
    const { host, panel } = setup(400, 900);
    place(host, panel, 'start', { top: 60 });
    expect(panel.style.overflowY).toBe('auto');
    const max = Number.parseFloat(panel.style.maxHeight);
    // below: 700 - 8 - 422 = 270; above: 400 - 4 - 64 = 332 (limit 60 + margin 4).
    expect(max).toBeGreaterThan(0);
    expect(top(panel)).toBeGreaterThanOrEqual(60);
    expect(top(panel) + max).toBeLessThanOrEqual(VIEW.height - 8);
    expect(top(panel) + max).toBeLessThanOrEqual(400);
  });

  it('with a limit and room below, opens below', () => {
    const { host, panel } = setup(100, 200);
    place(host, panel, 'start', { top: 60 });
    expect(top(panel)).toBe(122);
  });

  it('without a limit, a panel taller than both sides opens with a maximum height and scrolling', () => {
    // Anchor at 60: below 700 - 8 - 82 = 610; above 60 - 4 - 8 = 48.
    const { host, panel } = setup(60, 900);
    place(host, panel, 'start');
    expect(panel.style.maxHeight).toBe('610px');
    expect(panel.style.overflowY).toBe('auto');
    expect(top(panel)).toBe(82);
    expect(top(panel) + Number.parseFloat(panel.style.maxHeight)).toBeLessThanOrEqual(
      692,
    );
  });

  it('a second place() of the same panel clears the maximum height and the scrolling', () => {
    const { host, panel } = setup(60, 900);
    panel.style.maxHeight = '610px';
    panel.style.overflowY = 'auto';
    Object.defineProperty(panel, 'offsetHeight', { value: 200, configurable: true });
    place(host, panel, 'start');
    expect(panel.style.maxHeight).toBe('');
    expect(panel.style.overflowY).toBe('');
    expect(top(panel)).toBe(82);
  });
});

describe('place — width measured without the previous left', () => {
  // A fixed panel's width shrinks to the room right of its `left`: a panel placed at the right
  // edge and then grown (the "New layer…" form replacing the menu) must be measured from 0.
  for (const viewport of [1591, 1600]) {
    it(`a panel that grows after being placed stays inside a ${viewport}px window`, () => {
      Object.defineProperty(globalThis, 'innerWidth', {
        value: viewport,
        configurable: true,
      });
      Object.defineProperty(globalThis, 'innerHeight', {
        value: 700,
        configurable: true,
      });
      const host = document.createElement('span');
      host.getBoundingClientRect = () =>
        ({ top: 100, bottom: 118, left: viewport - 30, right: viewport - 12 }) as DOMRect;
      const panel = document.createElement('div');
      let wanted = 120;
      Object.defineProperty(panel, 'offsetWidth', {
        get: () =>
          Math.min(wanted, viewport - (Number.parseFloat(panel.style.left) || 0)),
      });
      Object.defineProperty(panel, 'offsetHeight', { value: 100 });
      place(host, panel, 'end');
      wanted = 345;
      place(host, panel, 'end');
      const left = Number.parseFloat(panel.style.left);
      expect(left + 345).toBeLessThanOrEqual(viewport - 8);
    });
  }
});
