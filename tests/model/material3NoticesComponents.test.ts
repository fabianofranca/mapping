// Phase C4 of #5493: the `diverges` notices and the drawn parameters of the Material 3 (Compose) overlay types
// (snackbar, tooltip, alert dialog, dropdown menu and bottom sheet).
import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  codeBlueprint,
  createDrawingCache,
  layoutAfterOperation,
  markingAnchorDefaults,
  setMarkingAnchor,
  snapToAnchor,
  type Project,
  type Rect,
} from '../../src/model';
import {
  absoluteBoxes,
  type FrameNode,
  type SceneNode,
  type TextNode,
} from '../../src/model/components/scene';
import { slotClipShapes } from '../../src/model/components/arrange';
import { base, catalog, put } from '../support/material3Adoption';
import { typeOf, text } from '../support/material3Library';

type Values = Record<string, unknown>;
type Kid = [typeId: string, values: Values, slot?: string];

/** The marking `C` of `typeId` with `kids` as its children `K0`, `K1`..., laid out as the app does. */
function compose(
  typeId: string,
  values: Values,
  kids: Kid[] = [],
  rect: Rect = { x: 0, y: 0, width: 344, height: 48 },
): Project {
  const empty = base(600);
  let p = put(empty, { markingId: 'C', typeId, rect, values: values as never });
  kids.forEach(([type, v, slot], i) => {
    p = put(p, {
      markingId: `K${i}`,
      typeId: type,
      parentId: 'C',
      rect: { x: rect.x + 1, y: rect.y + 1, width: 100, height: 48 },
      values: v as never,
      ...(slot === undefined ? {} : { slot }),
    });
  });
  return layoutAfterOperation(empty, p, catalog, approximateMeasurer).project;
}

const drawingsOf = (p: Project) =>
  createDrawingCache()(p, catalog, approximateMeasurer, 0);
const drawing = (p: Project, id = 'C') => drawingsOf(p).get(id)!.root;
const rectOf = (p: Project, id = 'C') => p.markings.find((m) => m.id === id)!.rect;

/** The nodes that are drawn: a hidden node hides its whole subtree. */
function visible(node: SceneNode): SceneNode[] {
  if (!node.visible) return [];
  return [node, ...('children' in node ? node.children.flatMap(visible) : [])];
}
const named = (root: SceneNode, name: string) =>
  visible(root).filter((n) => n.name === name);
const textOf = (root: SceneNode, name: string) =>
  named(root, name).find((n): n is TextNode => n.type === 'text');
const boxOf = (root: SceneNode, name: string) =>
  absoluteBoxes(root).get(named(root, name)[0]!.id)!;
const lineCount = (n: TextNode) => Math.round(n.height / n.style.lineHeight!);

const codeOf = (p: Project) =>
  codeBlueprint(p, 'C', 'compose', { drawings: drawingsOf(p) }).root.annotations[0]!;
const paramsOf = (values: Values, typeId: string) =>
  Object.fromEntries(codeOf(compose(typeId, values)).params.map((a) => [a.name, a]));

const noticesOf = (typeId: string) => {
  const type = typeOf(typeId) as unknown as {
    notices?: { message: string; ref: string }[];
    fields: { notices?: { message: string; ref: string }[] }[];
  };
  return [...(type.notices ?? []), ...type.fields.flatMap((f) => f.notices ?? [])];
};
const slotIds = (typeId: string) =>
  (typeOf(typeId) as unknown as { slots?: { id: string }[] }).slots?.map((s) => s.id);
const codeNotes = (typeId: string): string =>
  (typeOf(typeId) as unknown as { code: { compose: { notes: string } } }).code.compose
    .notes;
const LONG = 'A very long label that goes on and on and does not fit';

describe('snackbar: `action` and `dismissAction` are slots', () => {
  const values = { message: 'Saved', actionLabel: 'Undo', dismissAction: 'true' };

  it('has both slots and no notice; the host is said in the code notes', () => {
    expect(slotIds('snackbar')).toEqual(['action', 'dismissAction']);
    expect(noticesOf('snackbar')).toEqual([]);
    expect(codeNotes('snackbar')).toContain('SnackbarHost');
    expect(codeNotes('snackbar')).toContain('12');
  });

  it.each(['false', 'true'])('actionOnNewLine %s: children replace them', (newLine) => {
    const empty = compose('snackbar', { ...values, actionOnNewLine: newLine });
    expect(named(drawing(empty), 'action label')).toHaveLength(1);
    expect(named(drawing(empty), 'close')).toHaveLength(1);
    const p = compose('snackbar', { ...values, actionOnNewLine: newLine }, [
      ['button', { contentText: 'Go' }, 'action'],
      ['icon', { imageVector: 'add' }, 'dismissAction'],
    ]);
    expect(named(drawing(p), 'action label')).toEqual([]);
    expect(named(drawing(p), 'close')).toEqual([]);
    const [action, dismiss] = [rectOf(p, 'K0'), rectOf(p, 'K1')];
    expect(action.x + action.width).toBeLessThanOrEqual(dismiss.x);
    expect(dismiss.x + dismiss.width).toBeLessThanOrEqual(rectOf(p).width);
    expect(codeOf(p).slotArgs!.map((a) => a.name)).toEqual(['action', 'dismissAction']);
  });

  it('empty slots keep the drawing: 48 and 92 high, the close flush right', () => {
    const row = compose('snackbar', values);
    expect(rectOf(row).height).toBe(48);
    const end = rectOf(row).width - 48;
    expect(boxOf(drawing(row), 'dismiss')).toMatchObject({ x: end, width: 48 });
    const two = compose('snackbar', { ...values, actionOnNewLine: 'true' });
    expect(rectOf(two).height).toBe(92);
    expect(boxOf(drawing(two), 'dismiss')).toMatchObject({ x: end, y: 42 });
  });
});

describe('tooltip', () => {
  const rich = {
    composable: 'RichTooltip',
    title: 'Title',
    text: 'Body',
    action: 'Learn',
  };

  it('has no notice left', () => {
    expect(noticesOf('tooltip')).toEqual([]);
  });

  it('the action is laid out 48 high, as the touch target does', () => {
    const p = compose('tooltip', rich);
    expect(boxOf(drawing(p), 'action button').height).toBe(40);
    expect(rectOf(p).height).toBe(134);
  });

  it('a child in the `action` slot replaces the text action', () => {
    expect(slotIds('tooltip')).toEqual(['action']);
    const p = compose('tooltip', rich, [['button', { contentText: 'Go' }, 'action']]);
    expect(named(drawing(p), 'action label')).toEqual([]);
    expect(rectOf(p).height).toBe(134);
    expect(codeOf(p).slotArgs!.map((a) => a.name)).toEqual(['action']);
  });

  it('`caretShape` false draws no caret, and reaches the code when true', () => {
    const anchored = (values: Values) => {
      let p = put(base(600), {
        markingId: 'B',
        typeId: 'button',
        rect: { x: 200, y: 200, width: 80, height: 48 },
      });
      p = put(p, {
        markingId: 'C',
        typeId: 'tooltip',
        rect: { x: 180, y: 160, width: 120, height: 24 },
        values: values as never,
      });
      p = setMarkingAnchor(p, 'C', { to: 'B' });
      return named(drawing(p), 'caret').length;
    };
    expect(anchored({})).toBe(1);
    expect(anchored({ caretShape: 'true' })).toBe(1);
    expect(anchored({ caretShape: 'false' })).toBe(0);
    expect(paramsOf({ caretShape: 'true' }, 'tooltip').caretShape!.value).toBe(
      'TooltipDefaults.caretShape()',
    );
    expect(paramsOf({ caretShape: 'false' }, 'tooltip').caretShape).toBeUndefined();
  });
});

describe('alert-dialog', () => {
  const RECT = { x: 0, y: 0, width: 312, height: 248 };
  const values = { title: 'Title', text: 'Body', confirmButton: 'OK', icon: 'delete' };
  const dialog = (v: Values, kids: Kid[] = []) => compose('alert-dialog', v, kids, RECT);

  it('has the `icon`, `title` and `content` slots and no notice', () => {
    // The body slot keeps the id of version 22: stored children say `slot: "content"`.
    expect(slotIds('alert-dialog')).toEqual(['icon', 'title', 'content']);
    expect(noticesOf('alert-dialog')).toEqual([]);
  });

  it('with an icon, one title line is centered and more lines are left-aligned', () => {
    const one = textOf(drawing(dialog(values)), 'title')!;
    expect([lineCount(one), one.style.align]).toEqual([1, 'center']);
    const many = textOf(drawing(dialog({ ...values, title: LONG })), 'title')!;
    expect(lineCount(many)).toBeGreaterThan(1);
    expect(many.style.align).toBe('left');
  });

  it('the text of the slot fallback still wraps and grows the dialog', () => {
    const short = dialog(values);
    const long = dialog({ ...values, text: `${LONG} ${LONG}` });
    const body = textOf(drawing(long), 'text')!;
    expect(lineCount(body)).toBeGreaterThan(1);
    expect(rectOf(long).height).toBe(rectOf(short).height + body.height - 20);
  });

  it.each([
    ['icon', 'delete', 'icon'],
    ['title', 'title', 'title'],
    ['content', 'text', 'text'],
  ])('a child in the `%s` slot replaces the field', (slot, _node, argument) => {
    const p = dialog(values, [['button', { contentText: 'Go' }, slot]]);
    const root = drawing(p);
    if (slot === 'icon') expect(named(root, 'delete')).toEqual([]);
    else expect(textOf(root, _node)).toBeUndefined();
    const buttons = boxOf(root, 'buttons');
    const child = rectOf(p, 'K0');
    expect(child.y + child.height).toBeLessThanOrEqual(buttons.y);
    const annotation = codeOf(p);
    expect(annotation.slotArgs!.map((a) => a.name)).toEqual([argument]);
    if (slot !== 'icon') {
      expect(annotation.params.map((a) => a.name)).not.toContain(argument);
    }
  });
});

describe('dropdown-menu', () => {
  const menu = (values: Values, item: Values) =>
    compose('dropdown-menu', values, [['dropdown-menu-item', item]], {
      x: 0,
      y: 0,
      width: 200,
      height: 64,
    });

  it('item text past 280 wraps and the menu keeps 280, as Compose does', () => {
    const p = menu({}, { text: `${LONG} ${LONG}` });
    expect([rectOf(p).width, rectOf(p, 'K0').width]).toEqual([280, 280]);
    expect(lineCount(textOf(drawing(p, 'K0'), 'text')!)).toBeGreaterThan(1);
    expect(rectOf(menu({}, { text: 'Edit' })).width).toBe(112);
  });

  it('in an exposed menu narrower than 280 the wrapped item keeps the anchor width', () => {
    let p = put(base(600), {
      markingId: 'B',
      typeId: 'spacer',
      rect: { x: 100, y: 100, width: 200, height: 56 },
    });
    p = put(p, {
      markingId: 'C',
      typeId: 'dropdown-menu',
      rect: { x: 100, y: 156, width: 200, height: 64 },
      values: { composable: 'ExposedDropdownMenu' } as never,
    });
    p = setMarkingAnchor(p, 'C', { to: 'B' });
    p = put(p, {
      markingId: 'K0',
      typeId: 'dropdown-menu-item',
      parentId: 'C',
      rect: { x: 101, y: 165, width: 100, height: 48 },
      values: { text: `${LONG} ${LONG}` } as never,
    });
    p = layoutAfterOperation(base(600), p, catalog, approximateMeasurer).project;
    expect([rectOf(p).width, rectOf(p, 'K0').width]).toEqual([200, 200]);
    // The item draws inside its box too: no floor of 280 past the menu.
    expect((drawing(p, 'K0') as FrameNode).width).toBe(200);
    expect(lineCount(textOf(drawing(p, 'K0'), 'text')!)).toBeGreaterThan(1);
  });

  it('keeps only the notice of the scroll, which cites #1078', () => {
    expect(noticesOf('dropdown-menu').map((n) => [n.message, n.ref])).toEqual([
      ['compose: a long menu does not scroll', '#1078'],
    ]);
  });

  it('`offsetX` and `offsetY` are the `offset` of the code', () => {
    const values = { offsetX: 8, offsetY: 4 };
    const offset = paramsOf(values, 'dropdown-menu').offset!;
    expect(offset.call).toBe('androidx.compose.ui.unit.DpOffset');
    expect(offset.args!.map((a) => [a.name, a.value])).toEqual([
      ['x', '8.dp'],
      ['y', '4.dp'],
    ]);
    expect(paramsOf({}, 'dropdown-menu').offset).toBeUndefined();
  });

  it('`offsetX` and `offsetY` move the anchored menu', () => {
    const place = (values: Values) => {
      let p = put(base(600), {
        markingId: 'B',
        typeId: 'button',
        rect: { x: 100, y: 100, width: 80, height: 48 },
      });
      p = put(p, {
        markingId: 'C',
        typeId: 'dropdown-menu',
        rect: { x: 0, y: 0, width: 112, height: 16 },
        values: values as never,
      });
      p = setMarkingAnchor(p, 'C', { to: 'B' });
      p = snapToAnchor(p, 'C', { defaults: markingAnchorDefaults(p, catalog) }).project;
      return rectOf(p);
    };
    const [plain, moved] = [place({}), place({ offsetX: 8, offsetY: 4 })];
    expect([moved.x - plain.x, moved.y - plain.y]).toEqual([8, 4]);
  });
});

describe('bottom-sheet: the collapsed standard sheet', () => {
  const RECT = { x: 0, y: 0, width: 412, height: 320 };
  const items: Kid[] = [0, 1, 2].map((i) => [
    'list-item',
    { headlineContent: `Item ${i}` },
  ]);
  const sheet = (values: Values) =>
    compose('bottom-sheet', { title: 'Share', ...values }, items, RECT);

  it('shows only `sheetPeekHeight` of the content, with the children whole', () => {
    const p = sheet({ composable: 'BottomSheetScaffold', sheetPeekHeight: 96 });
    expect(rectOf(p).height).toBe(96);
    const drawn = drawingsOf(p).get('C')!;
    expect(drawn.root).toMatchObject({ clip: true });
    // The children are laid out in full, not squeezed into the 96.
    expect(rectOf(p, 'K0').height).toBe(rectOf(sheet({}), 'K0').height);
    expect(rectOf(p, 'K2').height).toBe(rectOf(p, 'K0').height);
    expect(boxOf(drawing(p), 'title').height).toBe(28);
    expect(drawn.warnings).toEqual([]);
    expect(noticesOf('bottom-sheet')).toEqual([]);
  });

  it('clips the children to the collapsed height with square corners too', () => {
    const p = sheet({
      composable: 'BottomSheetScaffold',
      sheetPeekHeight: 96,
      sheetShape: 'none',
    });
    const root = drawingsOf(p).get('C')!.root as FrameNode;
    expect(slotClipShapes(root).map((shape) => shape.box.height)).toEqual([96]);
  });

  it('the modal sheet keeps the whole content', () => {
    expect(rectOf(sheet({})).height).toBeGreaterThan(96 + 100);
  });
});

/** The fills of the first visible node named `name`. */
const fillOf = (p: Project, name: string) =>
  (named(drawing(p), name)[0] as unknown as { fills: unknown[] }).fills;
/** The paint of the icon drawn in `C`. */
const iconPaint = (p: Project) => fillOf(p, 'icon-path');

describe.each(['icon-button', 'icon-toggle-button'])('%s: `colors`', (typeId) => {
  const toggle = typeId === 'icon-toggle-button';
  const BUTTON = { x: 0, y: 0, width: 48, height: 48 };
  const filled = toggle ? 'FilledIconToggleButton' : 'FilledIconButton';
  const outlined = toggle ? 'OutlinedIconToggleButton' : 'OutlinedIconButton';
  const standard = toggle ? 'IconToggleButton' : 'IconButton';
  const button = (v: Values) =>
    compose(
      typeId,
      {
        content: 'add',
        composable: standard,
        ...(toggle ? { checked: 'false' } : {}),
        ...v,
      },
      [],
      BUTTON,
    );
  /** The primary and on-primary paints, from a filled button that is on. */
  const on = () =>
    button(toggle ? { composable: filled, checked: 'true' } : { composable: filled });

  it('the container and the content colors are drawn', () => {
    const p = button({ containerColor: 'primary', contentColor: 'onPrimary' });
    expect(fillOf(p, 'container')).toEqual(fillOf(on(), 'container'));
    expect(iconPaint(p)).toEqual(iconPaint(on()));
  });

  it('a filled button takes `contentColorFor` of its container', () => {
    // The filled toggle keeps its token content unchecked; the tonal one derives it.
    const derived = toggle ? 'FilledTonalIconToggleButton' : filled;
    const p = button({ composable: derived, containerColor: 'primary' });
    expect(iconPaint(p)).toEqual(iconPaint(on()));
  });

  it('the disabled colors are drawn without the disabled opacity', () => {
    const p = button({
      enabled: 'false',
      disabledContainerColor: 'primary',
      disabledContentColor: 'onPrimary',
    });
    expect(fillOf(p, 'container')).toEqual(fillOf(on(), 'container'));
    const [container] = named(drawing(p), 'container') as { opacity?: number }[];
    expect(container!.opacity ?? 1).toBe(1);
    expect(iconPaint(p)).toEqual(iconPaint(on()));
  });

  it('they are the `colors` of the code, with the factory of each composable', () => {
    for (const [composable, factory] of [
      [standard, toggle ? 'iconToggleButtonColors' : 'iconButtonColors'],
      [filled, toggle ? 'filledIconToggleButtonColors' : 'filledIconButtonColors'],
      [outlined, toggle ? 'outlinedIconToggleButtonColors' : 'outlinedIconButtonColors'],
    ]) {
      const colors = paramsOf({ contentColor: 'primary', composable }, typeId).colors!;
      expect(colors.call).toBe(
        `androidx.compose.material3.IconButtonDefaults.${factory}`,
      );
      expect(colors.args!.map((a) => [a.name, a.value])).toEqual([
        ['contentColor', 'MaterialTheme.colorScheme.primary'],
      ]);
    }
    expect(paramsOf({ composable: standard }, typeId).colors).toBeUndefined();
  });
});

describe('icon-toggle-button: the checked colors', () => {
  it('apply only when checked', () => {
    const button = (v: Values) =>
      compose('icon-toggle-button', { content: 'add', checked: 'false', ...v }, [], {
        x: 0,
        y: 0,
        width: 48,
        height: 48,
      });
    const values = { checkedContainerColor: 'tertiary' };
    const off = button(values);
    const checked = button({ ...values, checked: 'true' });
    expect(fillOf(off, 'container')).toEqual(fillOf(button({}), 'container'));
    expect(fillOf(checked, 'container')).not.toEqual(
      fillOf(button({ checked: 'true' }), 'container'),
    );
  });
});

describe('navigation-rail: the wide `arrangement`', () => {
  const RECT = { x: 0, y: 0, width: 220, height: 400 };
  const items: Kid[] = [0, 1].map((i) => [
    'wide-navigation-rail-item',
    { label: `Item ${i}`, icon: 'home' },
  ]);
  const span = (values: Values) => {
    const p = compose(
      'navigation-rail',
      { composable: 'WideNavigationRail', ...values },
      items,
      RECT,
    );
    const [first, last] = [rectOf(p, 'K0'), rectOf(p, 'K1')];
    return { top: first.y, bottom: last.y + last.height };
  };

  it('Top (and empty) starts under the header space, Center and Bottom move', () => {
    expect(span({}).top).toBe(44);
    expect(span({ arrangement: 'Top' })).toEqual(span({}));
    const center = span({ arrangement: 'Center' });
    expect(center.top + center.bottom).toBe(400);
    expect(span({ arrangement: 'Bottom' }).bottom).toBe(400);
  });

  it('reaches the code of the wide rails only', () => {
    const code = (composable: string) =>
      paramsOf({ composable, arrangement: 'Center' }, 'navigation-rail').arrangement;
    expect(code('WideNavigationRail')!.value).toBe('Arrangement.Center');
    expect(code('ModalWideNavigationRail')!.value).toBe('Arrangement.Center');
    expect(code('NavigationRail')).toBeUndefined();
  });
});

describe('required parameters get the default the drawing uses', () => {
  const DEFAULTS = [
    ['carousel', 'preferredItemWidth', 186],
    ['carousel', 'itemWidth', 140],
  ] as const;

  it.each(DEFAULTS)('%s.%s is %d', (typeId, key, value) => {
    expect(typeOf(typeId).fields.find((f) => f.key === key)).toMatchObject({
      default: value,
    });
    const migrations = (
      JSON.parse(text('material3-compose.spec.json')) as {
        migrations: { to: number; steps: Record<string, unknown>[] }[];
      }
    ).migrations.filter((m) => m.to === 30);
    expect(migrations.length).toBeGreaterThan(0);
    for (const m of migrations) {
      expect(m.steps).toContainEqual({
        op: 'fill-field',
        type: typeId,
        field: key,
        default: value,
      });
    }
  });
});

describe('code facts', () => {
  it('the linear progress indicator writes no `strokeWidth`', () => {
    const values = { composable: 'LinearProgressIndicator', strokeWidth: 6 };
    expect(paramsOf(values, 'progress-indicator').strokeWidth).toBeUndefined();
    expect(paramsOf({ strokeWidth: 6 }, 'progress-indicator').strokeWidth).toBeDefined();
  });

  it('the carousel says `maxItemWidth` is of the centered hero', () => {
    expect(codeNotes('carousel')).not.toContain('not mapped');
    expect(codeNotes('carousel')).toContain('maxItemWidth');
    expect(text('docs/carousel.md')).not.toContain('not mapped');
  });

  it('the rail `header` is said in the code notes', () => {
    expect(codeNotes('navigation-rail')).toContain('pass `header`');
  });
});

describe('short-navigation-bar-item: `Start` with a long label', () => {
  const bar = (label: string) => {
    const items: Kid[] = [0, 1, 2, 3].map(() => [
      'short-navigation-bar-item',
      { label, icon: 'home', selected: 'true', iconPosition: 'Start' },
    ]);
    return compose('short-navigation-bar', {}, items, {
      x: 0,
      y: 0,
      width: 412,
      height: 64,
    });
  };

  it('keeps the pill in the item and wraps the label, as Compose does', () => {
    const p = bar('Favorite places');
    const item = rectOf(p, 'K0');
    const root = drawing(p, 'K0');
    const label = textOf(root, 'label')!;
    expect(lineCount(label)).toBeGreaterThan(1);
    expect(label.width).toBeLessThanOrEqual(item.width - 28);
    expect(boxOf(root, 'indicator').width).toBeLessThanOrEqual(item.width);
    expect(drawingsOf(p).get('K0')!.warnings).toEqual([]);
  });

  it('a short label keeps the 40 pill of the label plus 60', () => {
    const root = drawing(bar('Home'), 'K0');
    const label = textOf(root, 'label')!;
    expect(label.width).toBeLessThan(40);
    expect(boxOf(root, 'indicator')).toMatchObject({ height: 40 });
    expect(boxOf(root, 'indicator').width).toBeCloseTo(label.width + 60, 0);
  });
});

describe('navigation-bar: the label wraps', () => {
  it('a long label takes two lines inside its destination', () => {
    const items: Kid[] = [0, 1, 2, 3].map(() => [
      'navigation-bar-item',
      { label: 'A very long destination label', icon: 'home' },
    ]);
    const p = compose('navigation-bar', {}, items, {
      x: 0,
      y: 0,
      width: 412,
      height: 80,
    });
    const label = textOf(drawing(p, 'K0'), 'label')!;
    expect(lineCount(label)).toBeGreaterThan(1);
    expect(label.width).toBeLessThanOrEqual(rectOf(p, 'K0').width);
  });
});

describe('badge: `BadgedBox` is the anchor of the marking', () => {
  it.each([
    ['', -6, 0],
    ['3', -12, -2],
  ])('content "%s" sits %d, %d from the top end corner', (content, main, cross) => {
    let p = put(base(600), {
      markingId: 'B',
      typeId: 'icon',
      rect: { x: 100, y: 100, width: 24, height: 24 },
      values: { imageVector: 'home' } as never,
    });
    p = put(p, {
      markingId: 'C',
      typeId: 'badge',
      rect: { x: 0, y: 0, width: 6, height: 6 },
      values: { content } as never,
    });
    p = setMarkingAnchor(p, 'C', { to: 'B' });
    p = snapToAnchor(p, 'C', { defaults: markingAnchorDefaults(p, catalog) }).project;
    expect(rectOf(p)).toMatchObject({ x: 124 + main, y: 100 + cross });
  });
});

describe('carousel: the resting state of Compose', () => {
  const labels = (n: number): Kid[] =>
    Array.from({ length: n }, (_, i) => ['carousel-item', { label: `Item ${i}` }]);
  /** `[x, width]` of each item drawn. */
  const items = (values: Values, width: number, n = 3) => {
    const p = compose(
      'carousel',
      { width: 'fixed', fixedWidth: width, height: 'fixed', fixedHeight: 205, ...values },
      labels(n),
      { x: 0, y: 0, width, height: 205 },
    );
    return Array.from({ length: n }, (_, i) => i)
      .filter((i) => named(drawing(p, `K${i}`), 'item').length > 0)
      .map((i) => [rectOf(p, `K${i}`).x, rectOf(p, `K${i}`).width]);
  };
  const hero = { composable: 'HorizontalCenteredHeroCarousel' };

  it('centered-hero starts with the large item at the start of the box', () => {
    expect(items(hero, 360)).toEqual([
      [0, 264],
      [272, 40],
      [320, 40],
    ]);
    expect(items(hero, 360, 4)).toHaveLength(3);
    expect(items(hero, 360, 2)).toEqual([
      [0, 312],
      [320, 40],
    ]);
  });

  it('uncontained draws the edge item at its Compose size, cut by the box', () => {
    const at = (width: number) => {
      const p = compose(
        'carousel',
        {
          composable: 'HorizontalUncontainedCarousel',
          itemWidth: 140,
          itemSpacing: 12,
          width: 'fixed',
          fixedWidth: width,
        },
        labels(3),
        { x: 0, y: 0, width, height: 205 },
      );
      const [cut] = named(drawing(p, 'K2'), 'item') as { width: number }[];
      return { marking: rectOf(p, 'K2').width, drawn: cut?.width };
    };
    // 360 - 2 * 152 = 56 left, and the cut item is 1.5 times that.
    expect(at(360)).toEqual({ marking: 56, drawn: 84 });
    // Compose draws any remainder.
    expect(at(320).drawn).toBe(24);
  });

  it.each([
    [187, 139],
    [200, 152],
    [214, 166],
    [234, 186],
  ])('at %d wide the first item is %d and the small one 40', (width, large) => {
    expect(items({}, width)).toEqual([
      [0, large],
      [large + 8, 40],
    ]);
  });

  it('at 200 with one item it takes the whole width', () => {
    expect(items({}, 200, 1)).toEqual([[0, 200]]);
  });
});

describe('the notices that remain', () => {
  it('each `diverges` cites a decision', () => {
    const types = (
      JSON.parse(text('material3-compose.spec.json')) as {
        layers: {
          annotationTypes: {
            id: string;
            notices?: { kind: string; ref: string }[];
            fields: { key: string; notices?: { kind: string; ref: string }[] }[];
          }[];
        }[];
      }
    ).layers.flatMap((l) => l.annotationTypes);
    const left = types.flatMap((t) =>
      [
        ...(t.notices ?? []).map((n) => ({ where: t.id, ...n })),
        ...t.fields.flatMap((f) =>
          (f.notices ?? []).map((n) => ({ where: `${t.id}.${f.key}`, ...n })),
        ),
      ]
        .filter((n) => n.kind === 'diverges')
        .map((n) => [n.where, n.ref]),
    );
    for (const [where, ref] of left) expect(ref, where).toMatch(/^#\d+/);
    expect(left).toEqual([
      ['row', '#5491'],
      ['lazy-column', '#1078'],
      ['flow-row', '#5491'],
      ['icon.imageVector', '#833, #5319'],
      ['image', '#1903'],
      ['search-bar', '#5511'],
      ['dropdown-menu', '#1078'],
      ['navigation-rail', '#5513'],
      ['navigation-drawer', '#5513'],
      ['pull-to-refresh', '#869'],
      ['swipe-to-dismiss', '#869'],
    ]);
  });
});
