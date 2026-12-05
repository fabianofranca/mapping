import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { PhotoCrop } from '../../src/ui/people/PhotoCrop';
import type { PhotoSquare } from '../../src/storage/personPhoto';

const created: string[] = [];
const revoked: string[] = [];

beforeEach(() => {
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(() => Promise.resolve({ width: 400, height: 200, close: vi.fn() })),
  );
  URL.createObjectURL = vi.fn(() => {
    const url = `blob:crop-${created.length}`;
    created.push(url);
    return url;
  });
  URL.revokeObjectURL = vi.fn((url: string) => void revoked.push(url));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  created.length = 0;
  revoked.length = 0;
});

async function mount() {
  const onChange = vi.fn<(s: PhotoSquare) => void>();
  const view = render(
    <PhotoCrop photo={new Blob(['x'], { type: 'image/png' })} onChange={onChange} />,
  );
  await waitFor(() => expect(onChange).toHaveBeenCalled());
  return { onChange, view };
}
const last = (fn: ReturnType<typeof vi.fn>) => fn.mock.calls.at(-1)![0] as PhotoSquare;

describe('PhotoCrop', () => {
  it('reports the centered shorter-side square in decoded pixels at 1x', async () => {
    const { onChange } = await mount();
    expect(last(onChange)).toEqual({ x: 100, y: 0, size: 200 });
  });

  it('the arrow keys move the frame and it stays inside the image', async () => {
    const { onChange } = await mount();
    const frame = screen.getByRole('group', { name: t('crop.frame') });
    fireEvent.keyDown(frame, { key: 'ArrowLeft' });
    expect(last(onChange).x).toBeLessThan(100);
    for (let i = 0; i < 100; i++) fireEvent.keyDown(frame, { key: 'ArrowLeft' });
    expect(last(onChange)).toEqual({ x: 0, y: 0, size: 200 });
  });

  it('+ and - zoom the frame, and the slider does too', async () => {
    const { onChange } = await mount();
    const frame = screen.getByRole('group', { name: t('crop.frame') });
    fireEvent.keyDown(frame, { key: '+' });
    expect(last(onChange).size).toBeLessThan(200);
    fireEvent.keyDown(frame, { key: '-' });
    expect(last(onChange).size).toBe(200);
    const slider = screen.getByLabelText(t('crop.zoom'));
    fireEvent.input(slider, { target: { value: '2' } });
    expect(last(onChange).size).toBe(100);
  });

  it('revokes the blob URL on unmount', async () => {
    const { view } = await mount();
    view.unmount();
    expect(revoked).toEqual(created);
  });

  it('tells the host when the file cannot be decoded', async () => {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(() => Promise.reject(new Error('undecodable'))),
    );
    const onChange = vi.fn();
    const onError = vi.fn();
    render(
      <PhotoCrop
        photo={new Blob(['x'], { type: 'image/png' })}
        onChange={onChange}
        onError={onError}
      />,
    );
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(onChange).not.toHaveBeenCalled();
  });
});
