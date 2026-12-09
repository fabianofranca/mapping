// RN4 (#4200, decision 13 of #4150): `ViewerOptions.onLink`. A click on a link box of an instance calls it with the
// address, and `onClick` is still called; without it nothing opens, and a click elsewhere on the instance is only `onClick`.
import Konva from 'konva';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installFakeCanvas } from '../canvas/harness';
import { approximateMeasurer } from '../../src/model/components/instantiate';
import { linkedLibrary, linkedScreen } from '../support/linkedViewerLibrary';
import { type Viewer, type ViewerOptions, createViewer } from '../../viewer';

beforeAll(() => installFakeCanvas());

const library = linkedLibrary;
const screen = linkedScreen;

const mounted: Viewer[] = [];

function container(): HTMLDivElement {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: 800, configurable: true });
  Object.defineProperty(el, 'clientHeight', { value: 600, configurable: true });
  document.body.appendChild(el);
  return el;
}

function make(el: HTMLElement, options: ViewerOptions): Viewer {
  const viewer = createViewer(el, { measure: approximateMeasurer, library, ...options });
  mounted.push(viewer);
  return viewer;
}

function stageOf(el: HTMLElement): Konva.Stage {
  const stage = Konva.stages.find((s) => s.container() === el);
  if (!stage) throw new Error('stage not found');
  return stage;
}

afterEach(() => {
  for (const viewer of mounted.splice(0)) viewer.dispose();
  document.body.replaceChildren();
});

/** A click at a screen point of the drawing (design px), on the instance's hit area. */
function clickAt(el: HTMLElement, viewer: Viewer, x: number, y: number): void {
  const stage = stageOf(el);
  const target = stage.findOne<Konva.Group>(
    (n: Konva.Node) => n.getAttr('instanceId') === 'i-link',
  );
  const scale = viewer.scale();
  stage.fire('click', {
    target: target?.findOne('.hit'),
    evt: new MouseEvent('click', {
      button: 0,
      clientX: stage.x() + x * scale,
      clientY: stage.y() + y * scale,
    }),
  });
}

describe('viewer: onLink', () => {
  // The link box is at (10, 5) of the instance, 40×20, so at (60, 65) to (100, 85) on the screen.
  it('a click on the link box calls onLink with the address, and onClick too', () => {
    const el = container();
    const onLink = vi.fn();
    const onClick = vi.fn();
    const viewer = make(el, { screen: screen('https://example.com'), onLink, onClick });
    clickAt(el, viewer, 80, 75);
    expect(onLink).toHaveBeenCalledExactlyOnceWith('https://example.com');
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick.mock.calls[0]?.[0]).toBe('i-link');
  });

  it('a mapping:// reference goes to onLink as it is', () => {
    const el = container();
    const onLink = vi.fn();
    const viewer = make(el, { screen: screen('mapping://p/m/ab'), onLink });
    clickAt(el, viewer, 80, 75);
    expect(onLink).toHaveBeenCalledExactlyOnceWith('mapping://p/m/ab');
  });

  it('a click elsewhere on the instance is only onClick', () => {
    const el = container();
    const onLink = vi.fn();
    const onClick = vi.fn();
    const viewer = make(el, { screen: screen('https://example.com'), onLink, onClick });
    clickAt(el, viewer, 170, 100);
    expect(onLink).not.toHaveBeenCalled();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('a value that is not a link has no box', () => {
    const el = container();
    const onLink = vi.fn();
    const viewer = make(el, { screen: screen('plain text'), onLink });
    clickAt(el, viewer, 80, 75);
    expect(onLink).not.toHaveBeenCalled();
  });

  it('without onLink nothing opens and onClick still reports', () => {
    const el = container();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const onClick = vi.fn();
    const viewer = make(el, { screen: screen('https://example.com'), onClick });
    clickAt(el, viewer, 80, 75);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it('interactive: false ignores the click, links included', () => {
    const el = container();
    const onLink = vi.fn();
    const viewer = make(el, {
      screen: screen('https://example.com'),
      onLink,
      interactive: false,
    });
    clickAt(el, viewer, 80, 75);
    expect(onLink).not.toHaveBeenCalled();
  });

  it('follows the screen when it is updated', () => {
    const el = container();
    const onLink = vi.fn();
    const viewer = make(el, { screen: screen('plain text'), onLink });
    viewer.update({ screen: screen('https://later.example') });
    clickAt(el, viewer, 80, 75);
    expect(onLink).toHaveBeenCalledExactlyOnceWith('https://later.example');
  });
});
