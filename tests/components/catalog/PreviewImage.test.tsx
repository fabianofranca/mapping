import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { PreviewImage, dialogSizeFor } from '../../../src/ui/catalog/PreviewImage';

// CP5 (decision 15): the image takes its logical width, capped by the frame; the View at 100%
// button exists only while the image is shown below 100 %; the dialog shows it whole.

const SRC = 'data:image/png;base64,AAAA';

/** jsdom has no layout: the width the browser would give the image is set by the test. */
function shownWidth(px: number): void {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this instanceof HTMLImageElement ? px : 0;
  });
}

function show(width = 412, height = 64) {
  return render(
    <PreviewImage url={SRC} width={width} height={height} title="Medium top app bar" />,
  );
}

beforeEach(() => {
  vi.stubGlobal('innerWidth', 1280);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('PreviewImage: the frame background (CP6)', () => {
  it('is the surface of the drawn mode', () => {
    const { container } = render(
      <PreviewImage url={SRC} width={40} height={20} title="Text" surface="#141218" />,
    );
    const frame = container.querySelector<HTMLElement>('.catalog-image-frame')!;
    expect(frame.style.backgroundColor).toBe('rgb(20, 18, 24)');
  });

  it('is the fixed preview surface when the library has none', () => {
    const { container } = show();
    const frame = container.querySelector<HTMLElement>('.catalog-image-frame')!;
    expect(frame.style.backgroundColor).toBe('var(--color-preview-surface)');
  });

  it('is the same one in the View at 100% dialog', async () => {
    shownWidth(100);
    render(
      <PreviewImage url={SRC} width={412} height={64} title="Text" surface="#141218" />,
    );
    await userEvent.click(
      screen.getByRole('button', { name: t('catalog.preview.viewFull') }),
    );
    const dialog = screen.getByRole('dialog');
    const full = dialog.querySelector<HTMLElement>('.catalog-image-frame-full')!;
    expect(full.style.backgroundColor).toBe('rgb(20, 18, 24)');
  });
});

describe('PreviewImage (CP5)', () => {
  it('the image width is its logical width, capped by the frame', () => {
    show(412, 64);
    const img = screen.getByRole('img', { name: 'Medium top app bar' });
    expect(img.getAttribute('src')).toBe(SRC);
    expect(img.style.width).toBe('412px');
    expect(img.className).toContain('catalog-image');
  });

  it('the frame is the one of the Catalog image', () => {
    const { container } = show();
    expect(container.querySelector('.catalog-image-frame')).not.toBeNull();
  });

  it('shows the View at 100% button only when the image is shown below 100 %', () => {
    shownWidth(300);
    show(412);
    expect(
      screen.getByRole('button', { name: t('catalog.preview.viewFull') }),
    ).toBeTruthy();
  });

  it('has no button when the image fits at its real size', () => {
    shownWidth(412);
    show(412);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('has no button before the image is measured (no layout)', () => {
    show(412);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('the button is keyboard-reachable (a real button, in the tab order)', async () => {
    shownWidth(200);
    show(412);
    await userEvent.tab();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: t('catalog.preview.viewFull') }),
    );
  });

  it('opens a dialog titled with the example name, with the image at 100 %', async () => {
    shownWidth(300);
    show(412);
    await userEvent.click(
      screen.getByRole('button', { name: t('catalog.preview.viewFull') }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Medium top app bar' });
    const full = within(dialog).getByRole('img', { name: 'Medium top app bar' });
    expect(full.style.width).toBe('412px');
    expect(full.style.maxWidth).toBe('none');
    // 412 fits the smallest size.
    expect(dialog.className).not.toContain('dialog-md');
    expect(dialog.className).not.toContain('dialog-lg');
  });

  it('Esc closes the dialog and the focus goes back to the button', async () => {
    shownWidth(300);
    show(412);
    const button = screen.getByRole('button', { name: t('catalog.preview.viewFull') });
    await userEvent.click(button);
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(button));
  });
});

describe('dialogSizeFor', () => {
  it('picks the smallest of sm, md and lg whose body fits the image', () => {
    // body = dialog width − 2 × 16 (body padding) − 2 × 8 − 2 (frame padding and border)
    expect(dialogSizeFor(412, 1280)).toBe('sm');
    expect(dialogSizeFor(430, 1280)).toBe('sm');
    expect(dialogSizeFor(431, 1280)).toBe('md');
    expect(dialogSizeFor(510, 1280)).toBe('md');
    expect(dialogSizeFor(511, 1280)).toBe('lg');
    expect(dialogSizeFor(770, 1280)).toBe('lg');
  });

  it('else lg, which scrolls', () => {
    expect(dialogSizeFor(2000, 1280)).toBe('lg');
  });

  it('counts a window narrower than the dialog (900 px: the dialog keeps 16 px of margin)', () => {
    // At 360 px every size is 360 − 32 = 328 wide: a 300 image does not fit any body.
    expect(dialogSizeFor(300, 360)).toBe('lg');
    expect(dialogSizeFor(300, 900)).toBe('sm');
  });
});
