import { act, cleanup, render, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { locale } from '../../src/store/settings';
import { showToolWindow } from '../../src/store/toolWindows';
import { selectItems, toggleTreeNode } from '../../src/store/ui';
import { EditorContext } from '../../src/ui/EditorContext';
import { TreeWindow } from '../../src/ui/TreeWindow';
import { sampleProject } from '../model/fixtures';
import { scenarioProject } from '../model/scenarioProject';
import { createHarness, type Harness } from './harness';

// The Tree window over a large page (stage #4083, LP2): above 300 rows only the ones in view are drawn.
// jsdom has no layout, so the geometry is stubbed: every row is 28px tall, the body is 560px tall
// and `scrollTop` is a plain number. The real browser is covered by tests/e2e/largeTree.spec.ts.

const ROW = 28;
const VIEW = 560;

beforeEach(() => {
  locale.value = 'en-US';
  showToolWindow('tree');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** 30 containers of 100 markings: more than 3,000 rows. */
const bigProject = () => scenarioProject({ size: 3000, arrows: 0, backgrounds: true });

function mount(harness: Harness) {
  const view = render(
    <EditorContext.Provider value={harness.context}>
      <TreeWindow onSelect={() => undefined} />
    </EditorContext.Provider>,
  );
  const list = view.container.querySelector<HTMLElement>('ul.tree')!;
  const scroller = list.closest<HTMLElement>('.tool-window-body')!;
  return { view, list, scroller };
}

/** Gives the body a height and a scroll position, and every row a height, as a browser would. */
function stubLayout(scroller: HTMLElement) {
  let scrollTop = 0;
  Object.defineProperty(scroller, 'scrollTop', {
    configurable: true,
    get: () => scrollTop,
    set: (v: number) => {
      scrollTop = v;
    },
  });
  Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: VIEW });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: Element,
  ) {
    const height = this.tagName === 'LI' ? ROW : 0;
    const top = this.matches('ul.tree') ? -scrollTop : 0;
    return {
      top,
      bottom: top + height,
      left: 0,
      right: 0,
      width: 0,
      height,
      x: 0,
      y: top,
    } as DOMRect;
  });
  return {
    scrollTo: (y: number) => {
      act(() => {
        scrollTop = y;
        scroller.dispatchEvent(new Event('scroll'));
      });
    },
  };
}

const drawn = (list: HTMLElement) => Number(list.dataset.drawn);
const rowsOf = (list: HTMLElement) => Number(list.dataset.rows);
const keysIn = (list: HTMLElement) =>
  [...list.querySelectorAll<HTMLElement>(':scope > li[data-key]')].map(
    (li) => li.dataset.key!,
  );

describe('Tree window: the rows in view', () => {
  it('a small tree draws every row, with no spacer', () => {
    const { list } = mount(createHarness(sampleProject()));
    expect(rowsOf(list)).toBe(6);
    expect(drawn(list)).toBe(6);
    expect(list.querySelector('li.tree-spacer')).toBeNull();
  });

  it('a large tree unmeasured draws its first 80 rows', () => {
    const { list } = mount(createHarness(bigProject()));
    expect(rowsOf(list)).toBeGreaterThan(3000);
    expect(drawn(list)).toBe(80);
    expect(list.querySelectorAll(':scope > li[data-key]')).toHaveLength(80);
  });

  it('measured, it draws the rows in view plus the overscan, between two spacers', async () => {
    const harness = createHarness(bigProject());
    const { list, scroller } = mount(harness);
    const layout = stubLayout(scroller);
    layout.scrollTo(ROW * 1000);
    await waitFor(() => expect(drawn(list)).toBeLessThanOrEqual(80));
    const keys = keysIn(list);
    const rows = rowsOf(list);
    // Far from the top and from the end: a spacer on each side that adds up to the rows left out.
    const spacers = [...list.querySelectorAll<HTMLElement>('li.tree-spacer')];
    expect(spacers).toHaveLength(2);
    expect(spacers.every((s) => s.getAttribute('aria-hidden') === 'true')).toBe(true);
    const heights = spacers.map((s) => parseFloat(s.style.height));
    expect(heights[0]! + heights[1]! + keys.length * ROW).toBe(rows * ROW);
    // The first drawn row is the first one in view minus the overscan of 12.
    expect(heights[0]).toBe((1000 - 12) * ROW);
  });

  it('a scroll that stays inside the same rows does not render again', async () => {
    const harness = createHarness(bigProject());
    const { list, scroller } = mount(harness);
    const layout = stubLayout(scroller);
    layout.scrollTo(ROW * 1000);
    await waitFor(() => expect(list.querySelectorAll('li.tree-spacer')).toHaveLength(2));
    const first = list.querySelector('li[data-key]');
    const html = list.innerHTML;
    layout.scrollTo(ROW * 1000 + 10);
    expect(list.innerHTML).toBe(html);
    expect(list.querySelector('li[data-key]')).toBe(first);
  });

  it('keeps drawing rows when the tree shrinks under a scroll position far down', async () => {
    const harness = createHarness(bigProject());
    const { list, scroller } = mount(harness);
    // A node near the top that holds many rows: collapsing it later shrinks the list.
    const node = list
      .querySelector<HTMLElement>('[aria-expanded="true"]')!
      .closest('li')!;
    const nodeKey = node.dataset.key!;
    const layout = stubLayout(scroller);
    layout.scrollTo(ROW * rowsOf(list));
    await waitFor(() =>
      expect(list.querySelectorAll('li.tree-spacer').length).toBeGreaterThan(0),
    );
    const before = rowsOf(list);
    act(() => toggleTreeNode(harness.ui, nodeKey));
    await waitFor(() => expect(rowsOf(list)).toBeLessThan(before));
    expect(rowsOf(list)).toBeGreaterThan(300);
    expect(keysIn(list).length).toBeGreaterThan(0);
  });

  it('every drawn row carries its level and its position', () => {
    const { list } = mount(createHarness(sampleProject()));
    const first = list.querySelector('li[data-key="image:I1"]')!;
    expect(first.getAttribute('aria-level')).toBe('1');
    expect(first.getAttribute('aria-posinset')).toBe('1');
    expect(first.getAttribute('aria-setsize')).toBe('2');
    const m3 = list.querySelector('li[data-key="marking:M3"]')!;
    expect(m3.getAttribute('aria-level')).toBe('4');
  });
});

describe('Tree window: the focused row', () => {
  it('stays drawn when the window scrolls away, and goes when focus leaves', async () => {
    const harness = createHarness(bigProject());
    const { list, scroller } = mount(harness);
    const layout = stubLayout(scroller);
    layout.scrollTo(0);
    const item = list.querySelector<HTMLElement>('li[data-key] .tree-item')!;
    const key = item.closest('li')!.dataset.key!;
    act(() => item.focus());
    layout.scrollTo(ROW * 2000);
    await waitFor(() =>
      expect(list.querySelectorAll('li.tree-spacer').length).toBeGreaterThan(1),
    );
    expect(keysIn(list)).toContain(key);
    expect(document.activeElement).toBe(item);
    expect(drawn(list)).toBeLessThanOrEqual(81);
    act(() => item.blur());
    await waitFor(() => expect(keysIn(list)).not.toContain(key));
    expect(list.querySelectorAll('li.tree-spacer')).toHaveLength(2);
  });
});

describe('Tree window: a focused row that is removed', () => {
  it('does not come back as focused when its ancestor opens again', async () => {
    const harness = createHarness(bigProject());
    const { list, scroller } = mount(harness);
    const layout = stubLayout(scroller);
    layout.scrollTo(0);
    const node = list
      .querySelector<HTMLElement>('[aria-expanded="true"]')!
      .closest('li')!;
    const nodeKey = node.dataset.key!;
    const child = node.nextElementSibling as HTMLElement;
    const childKey = child.dataset.key!;
    act(() => child.querySelector<HTMLElement>('.tree-item')!.focus());
    const before = rowsOf(list);
    // The collapse removes the focused row from the DOM, which sends no focusout.
    act(() => toggleTreeNode(harness.ui, nodeKey));
    await waitFor(() => expect(rowsOf(list)).toBeLessThan(before));
    layout.scrollTo(ROW * 2000);
    await waitFor(() =>
      expect(list.querySelectorAll('li.tree-spacer').length).toBeGreaterThan(1),
    );
    act(() => toggleTreeNode(harness.ui, nodeKey));
    await waitFor(() => expect(rowsOf(list)).toBe(before));
    expect(keysIn(list)).not.toContain(childKey);
    expect(drawn(list)).toBeLessThanOrEqual(81);
  });
});

describe('Tree window: scroll to the selection', () => {
  it('a selection made from outside brings its row, not drawn before, into view as current', async () => {
    const harness = createHarness(bigProject());
    const { list, scroller } = mount(harness);
    stubLayout(scroller);
    const target = harness.project().markings.at(-1)!;
    expect(list.querySelector(`li[data-key="marking:${target.id}"]`)).toBeNull();
    act(() => selectItems(harness.ui, [{ kind: 'marking', id: target.id }]));
    await waitFor(() => {
      const current = list.querySelector('[aria-current="true"]');
      expect(current?.closest('li')?.dataset.key).toBe(`marking:${target.id}`);
    });
    expect(drawn(list)).toBeLessThanOrEqual(80);
    expect(scroller.scrollTop).toBeGreaterThan(0);
  });
});
