// A3 of #5493 (decisions 7 and 16): the component root's `anchor.flip` makes the snap use the opposite side
// when the rectangle on the declared side would pass the container's edge on that axis and the opposite
// side has room. `$anchor.side` reads the side used; the stored `anchor.side` is untouched.
import { describe, expect, it } from 'vitest';
import {
  addContainer,
  anchoredRect,
  createMarking,
  moveMarking,
  setMarkingAnchor,
  snapToAnchor,
  type Project,
  type Rect,
} from '../../src/model';
import { instanceAnchorOf, measuringAnchor } from '../../src/model/drawingMode';
import { placedAnchorSide, usedAnchorSide } from '../../src/model/anchorPlacement';
import {
  COMPONENT_FORMAT,
  type ComponentFile,
} from '../../src/model/components/componentFormat';
import { fileAnchorDefaults } from '../../src/model/components/anchor';
import { parseComponent } from '../../src/model/components/parseComponent';
import { emptyProject, marking } from './fixtures';

const MENU = { width: 200, height: 150 };
const FLIP = { side: 'bottom', align: 'start', offset: { main: 0, cross: 0 } } as const;

const field = (y: number): Rect => ({ x: 100, y, width: 200, height: 40 });

function project(height: number, fieldY: number): Project {
  let p = emptyProject();
  p = addContainer(p, { id: 'I1', file: 'a.png', width: 1000, height });
  p = createMarking(p, { id: 'F', containerId: 'I1', rect: field(fieldY) });
  p = createMarking(p, {
    id: 'M',
    containerId: 'I1',
    rect: { x: 0, y: 0, ...MENU },
  });
  return setMarkingAnchor(p, 'M', { to: 'F', side: 'bottom', align: 'start' });
}

const snapped = (p: Project, defaults: object): Rect =>
  marking(snapToAnchor(p, 'M', { defaults }).project, 'M').rect;

describe('anchor.flip in the snap', () => {
  it('opens above the field when the declared bottom would pass the container', () => {
    const p = project(800, 700);
    expect(snapped(p, { flip: true }).y).toBe(700 - MENU.height);
  });

  it('opens below again when the field moves up', () => {
    const p = project(800, 700);
    const above = snapToAnchor(p, 'M', { defaults: { flip: true } }).project;
    const moved = moveMarking(above, 'F', 0, -400);
    expect(
      marking(snapToAnchor(moved, 'M', { defaults: { flip: true } }).project, 'M').rect.y,
    ).toBe(300 + 40);
  });

  it('keeps the declared side when neither side has room', () => {
    const p = project(200, 80);
    // Declared bottom (120 to 270) passes the 200 px container; top (-70 to 80) does too: bottom stays, clamped.
    expect(snapped(p, { flip: true }).y).toBe(200 - MENU.height);
    expect(
      usedAnchorSide(field(80), MENU, { ...FLIP, flip: true }, 'ltr', {
        x: 0,
        y: 0,
        width: 1000,
        height: 200,
      }),
    ).toBe('bottom');
  });

  it('flips only for the edge the declared side pushes toward', () => {
    // Bottom with offset.main -250: the rectangle starts above the top edge but ends inside: no flip.
    const anchor = { ...FLIP, offset: { main: -250, cross: 0 }, flip: true };
    const bounds = { x: 0, y: 0, width: 1000, height: 800 };
    expect(usedAnchorSide(field(100), MENU, anchor, 'ltr', bounds)).toBe('bottom');
  });

  it('without flip the snap behaves as before (clamped)', () => {
    const p = project(800, 700);
    expect(snapped(p, {}).y).toBe(800 - MENU.height);
  });

  it('the stored anchor.side is untouched', () => {
    const p = project(800, 700);
    const next = snapToAnchor(p, 'M', { defaults: { flip: true } }).project;
    expect(marking(next, 'M').anchor?.side).toBe('bottom');
  });

  it('flips start/end on the horizontal axis, mirrored in rtl', () => {
    const target: Rect = { x: 900, y: 100, width: 80, height: 40 };
    const bounds: Rect = { x: 0, y: 0, width: 1000, height: 800 };
    const anchor = {
      side: 'end',
      align: 'start',
      offset: { main: 0, cross: 0 },
      flip: true,
    } as const;
    expect(usedAnchorSide(target, MENU, anchor, 'ltr', bounds)).toBe('start');
    expect(usedAnchorSide(target, MENU, anchor, 'rtl', bounds)).toBe('end');
    expect(anchoredRect(target, MENU, anchor, 'ltr', bounds).x).toBe(900 - MENU.width);
  });
});

describe('$anchor.side reads the side used', () => {
  const file = (flip: boolean): ComponentFile => {
    const parsed = parseComponent({
      format: COMPONENT_FORMAT,
      formatVersion: 7,
      id: 'menu',
      name: 'Menu',
      size: MENU,
      anchor: { side: 'bottom', flip },
      template: { type: 'frame', layout: { type: 'none' }, children: [] },
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed));
    return parsed.component;
  };

  it('the engine value is the side the marking sits on (flipped), or the declared one without flip', () => {
    const rect: Rect = { x: 100, y: 550, ...MENU };
    const input = {
      rect,
      anchorRect: field(700),
      side: 'bottom',
      component: file(true),
      density: 1,
    } as const;
    expect(instanceAnchorOf(input).side).toBe('top');
    expect(instanceAnchorOf({ ...input, component: file(false) }).side).toBe('bottom');
  });

  it('measuringAnchor reads the side the snapped marking sits on', () => {
    const p = snapToAnchor(project(800, 700), 'M', { defaults: { flip: true } }).project;
    expect(measuringAnchor(p, marking(p, 'M'), file(true))?.side).toBe('top');
  });
});

describe('the format', () => {
  const root = (version: number, anchor: unknown): unknown => ({
    format: COMPONENT_FORMAT,
    formatVersion: version,
    id: 'menu',
    name: 'Menu',
    size: MENU,
    anchor,
    template: { type: 'frame', layout: { type: 'none' }, children: [] },
  });

  it('accepts a boolean flip in version 7 and reads it as a default', () => {
    const parsed = parseComponent(root(7, { side: 'bottom', flip: true }));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(fileAnchorDefaults(parsed.component)?.flip).toBe(true);
  });

  it('refuses it before version 7 and refuses a non-boolean', () => {
    const early = parseComponent(root(5, { flip: true }));
    expect(early.ok).toBe(false);
    if (!early.ok)
      expect(JSON.stringify(early)).toContain('only allowed with formatVersion 7');
    expect(parseComponent(root(7, { flip: 'yes' })).ok).toBe(false);
  });

  it('a component without flip declares none', () => {
    const parsed = parseComponent(root(7, { side: 'bottom' }));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(fileAnchorDefaults(parsed.component)?.flip).toBeUndefined();
  });
});

describe('$anchor.side when neither side has room', () => {
  it('a rectangle clamped over its anchor keeps the declared side', () => {
    // Bottom does not fit and top does not either: the snap stays on `bottom` and is pushed up over the field.
    const rect: Rect = { x: 100, y: 50, ...MENU };
    expect(placedAnchorSide(rect, field(150), { side: 'bottom', flip: true })).toBe(
      'bottom',
    );
  });
});
