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

  it('has the `icon`, `title` and `text` slots and no notice', () => {
    expect(slotIds('alert-dialog')).toEqual(['icon', 'title', 'text']);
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
    ['text', 'text', 'text'],
  ])('a child in the `%s` slot replaces the field', (slot, _node, argument) => {
    const p = dialog(values, [['button', { contentText: 'Go' }, slot]]);
    const root = drawing(p);
    if (slot === 'icon') expect(named(root, 'delete')).toEqual([]);
    else expect(textOf(root, slot)).toBeUndefined();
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

  it('keeps only the notice of the scroll, which the doc ties to #1078', () => {
    expect(noticesOf('dropdown-menu').map((n) => [n.message, n.ref])).toEqual([
      ['compose: a long menu does not scroll', 'docs/dropdown-menu.md'],
    ]);
    expect(text('docs/dropdown-menu.md')).toContain('#1078');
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
