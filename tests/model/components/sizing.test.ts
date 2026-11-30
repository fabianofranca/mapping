// MC2 (decisions 9 and 10 of #898): the evaluated `sizing` (`resolveSizing`) and the measure function of the
// fit to content (`fitComponentSize`), which MC3 uses in `fitMarking`.
import { describe, expect, it } from 'vitest';
import type {
  ComponentFile,
  FrameTemplate,
} from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
  type TextMeasurer,
} from '../../../src/model/components/instantiate';
import { parseComponent } from '../../../src/model/components/parseComponent';
import { FIT_COMPONENTS, LONG_LABEL } from '../fitFixtures';
import {
  fitComponentSize,
  followedAxes,
  resolveSizing,
  resolveSizingFields,
} from '../../../src/model/components/sizing';

const LINE = 'aaaaaaaaaa bbbbbbbbbb cccccccccc dddddddddd';

function component(
  sizing: unknown,
  template: Record<string, unknown> = {},
): ComponentFile {
  return {
    format: 'mapping-component',
    formatVersion: 4,
    id: 'c',
    name: 'C',
    size: { width: 200, height: 50 },
    ...(sizing === undefined ? {} : { sizing }),
    template: {
      type: 'frame',
      layout: { type: 'column' },
      children: [
        {
          type: 'text',
          name: 'msg',
          text: { $field: 'msg' },
          width: 'fill',
          height: 'hug',
          font: { size: 10, lineHeight: 30 },
        },
      ],
      ...template,
    } as unknown as FrameTemplate,
  } as unknown as ComponentFile;
}

const fit = (
  c: ComponentFile,
  values = {},
  auto?: { width?: boolean; height?: boolean },
) => fitComponentSize(c, values, { measure: approximateMeasurer }, auto ? { auto } : {});

describe('resolveSizing', () => {
  it('without sizing each axis is the size, and the literal is as written', () => {
    const r = resolveSizing(component(undefined), {});
    expect([r.width, r.height]).toEqual([
      { spec: 200, source: 'size' },
      { spec: 50, source: 'size' },
    ]);
    const lit = resolveSizing(component({ width: 'fill', height: 20 }), {});
    expect([lit.width, lit.height]).toEqual([
      { spec: 'fill', source: 'literal' },
      { spec: 20, source: 'literal' },
    ]);
  });

  it('the expression is evaluated with the values; numeric text is a number; hug and fill apply', () => {
    const c = component({
      width: { $field: 'w' },
      height: { $switch: 'style', cases: { a: 64, b: 'hug', c: 'fill' } },
    });
    const r = (values: Record<string, unknown>) =>
      resolveSizing(c, values as never).height.spec;
    expect(r({ style: 'a' })).toBe(64);
    expect(r({ style: 'b' })).toBe('hug');
    expect(r({ style: 'c' })).toBe('fill');
    expect(resolveSizing(c, { w: '120' }).width).toEqual({
      spec: 120,
      source: 'expression',
    });
  });

  it('an invalid value (negative, text, percentage) falls back to the size with the warning', () => {
    const c = component({ height: { $field: 'h' } });
    for (const h of [-4, 'banana', '50%']) {
      const r = resolveSizing(c, { h });
      expect(r.height).toEqual({ spec: 50, source: 'size' });
      expect(r.messages.map((m) => m.text)).toEqual([
        `invalid value in sizing.height: ${h}`,
      ]);
    }
  });

  it('a $field axis with no value takes the size with no warning (decision 15 of #3136)', () => {
    const c = component({ height: { $field: 'h' } });
    const r = resolveSizing(c, {});
    expect(r.height).toEqual({ spec: 50, source: 'size' });
    expect(r.messages).toEqual([]);
    // A computation that gives no value is still an invalid value.
    const computed = component({ height: { $mul: [{ $field: 'h' }, 2] } });
    expect(resolveSizing(computed, {}).messages).toHaveLength(1);
  });
});

describe('resolveSizingFields: the numeric field an axis is (decision 15 of #3136)', () => {
  const c = component({
    width: { $switch: 'mode', cases: { fixed: { $field: 'fw' } }, default: 'hug' },
    height: { $if: { $has: 'tall' }, then: { $field: 'h' }, else: 40 },
  });

  it('is the leaf itself, or the branch a $switch or $if picks', () => {
    expect(resolveSizingFields(c, { mode: 'fixed', tall: 'y' } as never)).toEqual({
      width: 'fw',
      height: 'h',
    });
    expect(resolveSizingFields(c, { mode: 'other' } as never)).toEqual({});
  });

  it('is absent for a literal or a computation', () => {
    expect(resolveSizingFields(component({ width: 40, height: 'hug' }), {})).toEqual({});
    expect(
      resolveSizingFields(component({ width: { $mul: [{ $field: 'w' }, 2] } }), {}),
    ).toEqual({});
  });
});

describe('followedAxes', () => {
  it('hug and the px of an expression follow; the literal in px and the fill do not', () => {
    const c = component({ width: 'hug', height: { $field: 'h' } });
    expect(followedAxes(resolveSizing(c, { h: 30 }))).toEqual({
      width: true,
      height: true,
    });
    expect(
      followedAxes(resolveSizing(component({ width: 10, height: 'fill' }), {})),
    ).toEqual({
      width: false,
      height: false,
    });
  });
});

describe('fitComponentSize', () => {
  const snackbar = (extra: Record<string, unknown> = {}) =>
    component(
      { height: 'hug' },
      {
        width: 'fill',
        minHeight: { $if: { $gt: [{ $lines: 'msg' }, 1] }, then: 68, else: 48 },
        ...extra,
      },
    );

  it('the hug axis is measured (48, 68 and the height of the lines) and the other stays at the size', () => {
    expect(fit(snackbar(), { msg: 'Ok' })).toMatchObject({ width: 200, height: 48 });
    expect(fit(snackbar(), { msg: LINE })).toMatchObject({ width: 200, height: 68 });
    expect(fit(snackbar(), { msg: `${LINE} ${LINE}` })).toMatchObject({
      width: 200,
      height: 90,
    });
  });

  it('the root maximum limits the measured axis', () => {
    expect(
      fit(snackbar({ minHeight: 10, maxHeight: 60 }), { msg: `${LINE} ${LINE}` })?.height,
    ).toBe(60);
  });

  it('the px of an expression applies as a size, and hug measures the other axis', () => {
    const c = component({
      width: { $if: { $has: 'msg' }, then: 120, else: 200 },
      height: 'hug',
    });
    expect(fit(c, { msg: 'Ok' })).toMatchObject({ width: 120, height: 30 });
  });

  it('the next integer: 12.5 of line height gives 13', () => {
    const c = component({ height: 'hug' }, { width: 'fill' });
    (c.template.children?.[0] as { font: { lineHeight: number } }).font.lineHeight = 12.5;
    expect(fit(c, { msg: 'Ok' })?.height).toBe(13);
  });

  it('without an axis that depends on content it returns undefined; auto turns an axis on or off', () => {
    expect(fit(component(undefined), { msg: 'Ok' })).toBeUndefined();
    expect(fit(component({ width: 10, height: 'fill' }), { msg: 'Ok' })).toBeUndefined();
    const c = snackbar();
    expect(fit(c, { msg: LINE }, { height: false })).toBeUndefined();
    expect(fit(component({}), { msg: LINE }, { height: true })).toMatchObject({
      width: 200,
    });
  });

  it('an invalid value of the sizing leaves the axis at the size: nothing to adjust (the warning belongs to resolveSizing)', () => {
    const c = component({ height: { $field: 'h' } });
    expect(fit(c, { h: 'banana' })).toBeUndefined();
    expect(fit(c, { h: 30 })).toMatchObject({ width: 200, height: 30 });
  });

  it('the minSize and the 1 px floor apply to the axes measured or given by expression (as in Arrange)', () => {
    const c = {
      ...component({ height: { $field: 'h' } }),
      minSize: { width: 20, height: 48 },
    } as ComponentFile;
    expect(fit(c, { h: 32 })?.height).toBe(48);
    expect(fit(c, { h: 120 })?.height).toBe(120);
    const hug = { ...component({ height: 'hug' }), minSize: { width: 20, height: 48 } };
    expect(fit(hug as ComponentFile, { msg: 'Ok' })?.height).toBe(48);
    expect(fit(component({ height: { $field: 'h' } }), { h: 0 })?.height).toBe(1);
  });
});

describe('fitComponentSize checks the drawing (FM2, decision 5 of #2089)', () => {
  // Measurement and drawing disagree: a line that gets a whole-pixel limit (the drawn box; the fit's own pass
  // measures at the exact width) and ends within 3 units of it wraps in the drawing.
  const disagreeing: TextMeasurer = (text, font, maxWidth) => {
    const base = approximateMeasurer(text, font, maxWidth);
    return maxWidth !== undefined &&
      Number.isInteger(maxWidth) &&
      base.width + 3 > maxWidth
      ? { ...base, height: base.height * 2 }
      : base;
  };
  const button = (extra: Record<string, unknown> = {}): ComponentFile =>
    ({
      format: 'mapping-component',
      formatVersion: 4,
      id: 'b',
      name: 'B',
      size: { width: 100, height: 40 },
      sizing: { width: 'hug', height: 'hug' },
      ...extra,
      template: {
        type: 'frame',
        layout: { type: 'row', padding: [8, 16] },
        children: [
          {
            type: 'text',
            text: { $field: 'label' },
            width: 'fill',
            height: 'hug',
            font: { size: 14, lineHeight: 20 },
          },
        ],
      },
    }) as unknown as ComponentFile;
  const options = { measure: disagreeing };
  const shortfalls = (c: ComponentFile, size: { width: number; height: number }) =>
    Object.keys(
      instantiate(c, { label: 'Confirm' }, { x: 0, y: 0, ...size }, options).shortfalls ??
        {},
    );

  it('the fixture reaches the growth loop: at the free size the disagreement is short', () => {
    const c = button();
    const free = fitComponentSize(
      c,
      { label: 'Confirm' },
      { measure: approximateMeasurer },
      {},
    );
    expect(free).toBeDefined();
    expect(shortfalls(c, free as { width: number; height: number })).not.toEqual([]);
  });

  it('the fitted size has no shortfall and grew by at most ceil of the shortfall', () => {
    const c = button();
    const free = fitComponentSize(
      c,
      { label: 'Confirm' },
      { measure: approximateMeasurer },
      {},
    );
    const fitted = fitComponentSize(c, { label: 'Confirm' }, options, {});
    expect(fitted).toBeDefined();
    expect(shortfalls(c, fitted as { width: number; height: number })).toEqual([]);
    const grew = (fitted?.width ?? 0) - (free?.width ?? 0);
    expect(grew).toBeGreaterThan(0);
    expect(grew).toBeLessThanOrEqual(Math.ceil(20));
    expect(fitted?.height).toBe(free?.height);
  });

  it('never goes past the root maximum nor the fit maxWidth', () => {
    const capped = button();
    (capped.template as { maxWidth?: number }).maxWidth = 101;
    const free = fitComponentSize(
      capped,
      { label: 'Confirm' },
      { measure: approximateMeasurer },
      {},
    );
    const fitted = fitComponentSize(capped, { label: 'Confirm' }, options, {});
    expect(fitted?.width).toBeLessThanOrEqual(101);
    const edge = fitComponentSize(button(), { label: 'Confirm' }, options, {
      maxWidth: free?.width ?? 0,
    });
    expect(edge?.width).toBe(free?.width);
  });

  it('a kept axis does not change', () => {
    const fitted = fitComponentSize(button(), { label: 'Confirm' }, options, {
      auto: { width: false },
    });
    expect(fitted?.width).toBe(100);
  });
});

describe('the menu item: a hug width and a `fill` label (decision 6 of #2164)', () => {
  const parsed = parseComponent(FIT_COMPONENTS['menu-item']);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const menuItem = parsed.component;
  const options = { measure: approximateMeasurer };

  it('resolveSizing: the width is hug and the height is the size', () => {
    const r = resolveSizing(menuItem, {});
    expect([r.width.spec, r.height.spec]).toEqual(['hug', 40]);
  });

  it('a short label gets the minimum, a medium one its content and a long one the maximum', () => {
    const fitted = (label: string) => fitComponentSize(menuItem, { label }, options);
    expect(fitted('Ok')).toMatchObject({ width: 96, height: 40, messages: [] });
    expect(fitted('Settings')).toMatchObject({ width: 118, height: 40, messages: [] });
    expect(fitted(LONG_LABEL)).toMatchObject({ width: 136, height: 40, messages: [] });
  });

  it('the fitted size draws without a "content larger than the box" message', () => {
    for (const label of ['Ok', 'Settings', LONG_LABEL]) {
      const size = fitComponentSize(menuItem, { label }, options)!;
      const drawn = instantiate(menuItem, { label }, { x: 0, y: 0, ...size }, options);
      expect(drawn.messages).toEqual([]);
    }
  });
});

describe('maxWidth { "$size": "width" } on a hug text (#2920)', () => {
  const hugText = (): ComponentFile =>
    ({
      format: 'mapping-component',
      formatVersion: 4,
      id: 'c',
      name: 'C',
      size: { width: 300, height: 40 },
      template: {
        type: 'frame',
        layout: { type: 'column', align: 'start' },
        children: [
          {
            type: 'text',
            text: { $field: 'msg' },
            width: 'hug',
            height: 'hug',
            maxWidth: { $size: 'width' },
            font: { size: 10, lineHeight: 12 },
          },
        ],
      },
    }) as unknown as ComponentFile;
  const textOf = (msg: string, width: number) => {
    const scene = instantiate(
      hugText(),
      { msg },
      { x: 0, y: 0, width, height: 40 },
      { measure: approximateMeasurer },
    );
    return (scene.root as unknown as { children: { width: number; height: number }[] })
      .children[0];
  };

  it('a short text keeps its content width and a long one wraps at the instance width', () => {
    const short = textOf('Ok', 120);
    const long = textOf(`${LINE} ${LINE} ${LINE}`, 120);
    expect(short?.width).toBeLessThan(120);
    expect(long?.width).toBeLessThanOrEqual(120);
    expect(long?.height).toBeGreaterThan(12);
    expect(textOf('Ok', 300)?.width).toBe(short?.width);
  });
});

describe('maxWidth { "$size": "width" } while fitting (#2920)', () => {
  it('on the open (hug) axis being measured, $size does not limit: the limit is absent', () => {
    const c = component(
      { width: 'hug' },
      {
        layout: { type: 'row' },
        children: [
          {
            type: 'text',
            text: { $field: 'msg' },
            width: 'hug',
            height: 'hug',
            maxWidth: { $size: 'width' },
            font: { size: 10, lineHeight: 12 },
          },
        ],
      },
    );
    const long = fit(c, { msg: `${LINE} ${LINE} ${LINE} ${LINE}` });
    const short = fit(c, { msg: 'Ok' });
    expect(long?.width).toBeGreaterThan(200);
    expect(short?.width).toBeLessThan(long?.width ?? 0);
  });
});
