// B4 (#5108, decision 11 of #5100): one color control, the dot grid with a "+" for every `color` field.
import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { h } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LAYER_PALETTE } from '../../src/model';
import { locale } from '../../src/store/settings';
import { ColorDots, ColorField } from '../../src/ui/ColorField';
import { LayerPalette } from '../../src/ui/LayerPalette';

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

const ok = () => ({ ok: true as const, value: undefined });

function field(value: string | null, swatches?: readonly string[]) {
  const onSet = vi.fn(ok);
  render(
    h(ColorField, {
      label: 'tint',
      value,
      swatches,
      required: false,
      readOnly: false,
      onSet,
    }),
  );
  return onSet;
}

const dots = () => screen.getAllByRole('button', { name: /^#[0-9A-F]{6}$/ });
const plus = () => screen.getByTestId('color-dots-plus') as HTMLElement;
const native = () => screen.getByTestId('color-dots-native') as HTMLInputElement;

describe('ColorDots palette', () => {
  it('uses LAYER_PALETTE without swatches and the swatches when given', () => {
    field(null);
    expect(dots().map((d) => d.getAttribute('aria-label'))).toEqual([...LAYER_PALETTE]);
    cleanup();
    field(null, ['#112233', '#445566']);
    expect(dots().map((d) => d.getAttribute('aria-label'))).toEqual([
      '#112233',
      '#445566',
    ]);
  });

  it('lays the dots out in 6 columns', () => {
    field(null);
    const grid = screen.getByRole('group', { name: 'tint' });
    expect(grid.getAttribute('data-columns')).toBe('6');
  });

  it('marks the chosen dot with aria-pressed and the plus is not chosen', () => {
    field('#1e88e5');
    const pressed = dots().filter((d) => d.getAttribute('aria-pressed') === 'true');
    expect(pressed.map((d) => d.getAttribute('aria-label'))).toEqual(['#1E88E5']);
    expect(plus().getAttribute('aria-pressed')).toBe('false');
  });

  it('clicking a dot saves its color', () => {
    const onSet = field(null);
    fireEvent.click(dots()[2] as HTMLElement);
    expect(onSet).toHaveBeenCalledWith(LAYER_PALETTE[2]);
  });
});

describe('ColorDots plus', () => {
  it('a value outside the palette paints the plus and marks it chosen', () => {
    field('#123456');
    expect(dots().every((d) => d.getAttribute('aria-pressed') === 'false')).toBe(true);
    expect(plus().getAttribute('aria-pressed')).toBe('true');
    expect(plus().getAttribute('data-custom')).toBe('true');
    expect((plus().style as CSSStyleDeclaration).background).toContain('rgb(18, 52, 86)');
  });

  it('an empty value keeps the plus dashed and unchosen', () => {
    field(null);
    expect(plus().getAttribute('aria-pressed')).toBe('false');
    expect(plus().getAttribute('data-custom')).toBe('false');
  });

  it('the plus opens the native picker and its change writes #RRGGBB in upper case', () => {
    const onSet = field(null);
    const click = vi.spyOn(native(), 'click').mockImplementation(() => {});
    fireEvent.click(plus());
    expect(click).toHaveBeenCalledTimes(1);
    expect(native().type).toBe('color');
    fireEvent.change(native(), { target: { value: '#12abef' } });
    expect(onSet).toHaveBeenCalledWith('#12ABEF');
  });
});

describe('ColorDots read-only and layer popover', () => {
  it('a read-only field disables every dot and the plus', () => {
    render(
      h(ColorField, {
        label: 'tint',
        value: null,
        required: false,
        readOnly: true,
        onSet: vi.fn(ok),
      }),
    );
    expect(dots().every((d) => (d as HTMLButtonElement).disabled)).toBe(true);
    expect((plus() as HTMLButtonElement).disabled).toBe(true);
  });

  it('LayerPalette renders through the dots: a dot picks and closes, the plus picks and stays open', () => {
    const onPick = vi.fn();
    const onDone = vi.fn();
    render(h(LayerPalette, { color: '#1E88E5', label: 'Layer color', onPick, onDone }));
    fireEvent.click(dots()[3] as HTMLElement);
    expect(onPick).toHaveBeenLastCalledWith(LAYER_PALETTE[3]);
    expect(onDone).toHaveBeenCalledTimes(1);
    fireEvent.change(native(), { target: { value: '#abcdef' } });
    expect(onPick).toHaveBeenLastCalledWith('#ABCDEF');
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('ColorDots alone takes any palette', () => {
    const onPick = vi.fn();
    render(h(ColorDots, { label: 'x', colors: ['#000000'], value: null, onPick }));
    fireEvent.click(dots()[0] as HTMLElement);
    expect(onPick).toHaveBeenCalledWith('#000000');
  });
});
