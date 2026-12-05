import { cleanup, render, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { locale } from '../../src/store/settings';
import { ColorField } from '../../src/ui/ColorField';

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

function setup(value: string | null = null, extra: { required?: boolean } = {}) {
  const onSet = vi.fn(() => ({ ok: true as const, value: undefined }));
  render(
    <ColorField
      label="tint"
      value={value}
      required={extra.required === true}
      readOnly={false}
      onSet={onSet}
    />,
  );
  return { onSet, user: userEvent.setup() };
}

describe('ColorField', () => {
  it('shows the swatch and the hex text of the value', () => {
    setup('#12abef');
    expect(screen.getByLabelText('tint')).toHaveProperty('value', '#12abef');
    expect(screen.getByTestId('color-swatch')).toBeTruthy();
  });

  it('commits a valid color in upper case', async () => {
    const { onSet, user } = setup();
    await user.type(screen.getByLabelText('tint'), '#12abef{Enter}');
    expect(onSet).toHaveBeenCalledTimes(1);
    expect(onSet).toHaveBeenCalledWith('#12ABEF');
  });

  it('rejects an invalid color: invalid state, message and no commit', async () => {
    const { onSet, user } = setup();
    const input = screen.getByLabelText('tint');
    await user.type(input, 'blue{Enter}');
    expect(onSet).not.toHaveBeenCalled();
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toContain('#RRGGBB');
  });

  it('an empty field commits null', async () => {
    const { onSet, user } = setup('#112233');
    await user.clear(screen.getByLabelText('tint'));
    await user.keyboard('{Enter}');
    expect(onSet).toHaveBeenCalledWith(null);
  });

  it('clears the error when the stored value changes from outside', async () => {
    const onSet = vi.fn(() => ({ ok: true as const, value: undefined }));
    const view = render(
      <ColorField
        label="tint"
        value={null}
        required={false}
        readOnly={false}
        onSet={onSet}
      />,
    );
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('tint'), 'blue{Enter}');
    expect(screen.getByRole('alert')).toBeTruthy();
    view.rerender(
      <ColorField
        label="tint"
        value="#12ABEF"
        required={false}
        readOnly={false}
        onSet={onSet}
      />,
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('ColorField placeholder and native picker (CL1 TS3-e)', () => {
  it('the placeholder comes from the locale, not from a literal', () => {
    setup(null);
    expect(screen.getByLabelText('tint').getAttribute('placeholder')).toBe(
      t('typed.colorPlaceholder'),
    );
    expect(t('typed.colorPlaceholder')).not.toBe('typed.colorPlaceholder');
  });

  it('the native picker follows a valid value and is not marked empty', () => {
    setup('#12abef');
    const native = screen.getByLabelText('Pick a color for tint') as HTMLInputElement;
    expect(native.value).toBe('#12abef');
  });
});
