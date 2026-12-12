import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { locale } from '../../src/store/settings';
import { ColorField } from '../../src/ui/ColorField';

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

describe('ColorField errors', () => {
  it('shows the message when the store refuses the value and clears it when the value changes from outside', () => {
    const refuse = vi.fn(() => ({ ok: false as const, error: 'no' }) as never);
    const view = render(
      <ColorField
        label="tint"
        value={null}
        required={false}
        readOnly={false}
        onSet={refuse}
      />,
    );
    fireEvent.click(
      screen.getAllByRole('button', { name: /^#[0-9A-F]{6}$/ })[0] as HTMLElement,
    );
    expect(screen.getByRole('alert')).toBeTruthy();
    view.rerender(
      <ColorField
        label="tint"
        value="#12ABEF"
        required={false}
        readOnly={false}
        onSet={refuse}
      />,
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
