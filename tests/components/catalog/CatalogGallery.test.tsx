import { cleanup, render, screen, within } from '@testing-library/preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { approximateMeasurer, buildCatalog } from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { CatalogPage } from '../../../src/ui/catalog/CatalogPage';
import { createCatalogRenderer } from '../../../src/ui/catalog/renderer';
import { files as m3Files } from '../../support/material3Library';

// CK2 (stage #4339): the Gallery draws one image per frame; cached images show at once.

const catalog = buildCatalog(m3Files);
const entry = catalog.layers.flatMap((l) => l.entries).find((e) => e.type.id === 'text');
if (!entry) throw new Error('text missing from the fixture');
const ITEMS = (entry.component === null ? 0 : 1) + entry.examples.length;

let counter = 0;
const rasterize = vi.fn(() => `data:image/png;base64,fake${counter++}`);

/** A renderer whose frames run only when the test says so. */
function manualRenderer() {
  const renderer = createCatalogRenderer(approximateMeasurer, rasterize);
  const queue = new Map<number, () => void>();
  let next = 0;
  const frame = (callback: () => void) => {
    const id = next++;
    queue.set(id, callback);
    return () => {
      queue.delete(id);
    };
  };
  const step = () => {
    const first = queue.entries().next();
    if (first.done) return false;
    const [id, callback] = first.value;
    queue.delete(id);
    act(() => callback());
    return true;
  };
  return { renderer: { ...renderer, frame }, step, pending: () => queue.size };
}

type Renderer = ReturnType<typeof manualRenderer>['renderer'];

function page(renderer: Renderer, mode?: string) {
  // The drawing mode is a token selection; a `modes` library has the one axis `mode`.
  return (
    <CatalogPage
      catalog={catalog}
      entry={entry!}
      specId="m3"
      version={1}
      renderer={renderer}
      {...(mode === undefined ? {} : { mode: { mode } })}
    />
  );
}

const gallery = () => screen.getByRole('region', { name: t('catalog.gallery.title') });
const drawn = () => within(gallery()).queryAllByRole('img').length;
const placeholders = () =>
  gallery().querySelectorAll('.catalog-image-frame-empty[aria-busy="true"]');

beforeEach(() => {
  locale.value = 'en-US';
  rasterize.mockClear();
});
afterEach(cleanup);

describe('progressive gallery', () => {
  it('first render: placeholders for the uncached items, nothing rasterized yet', () => {
    const { renderer, pending } = manualRenderer();
    render(page(renderer));
    expect(ITEMS).toBeGreaterThan(1);
    expect(drawn()).toBe(0);
    expect(placeholders()).toHaveLength(ITEMS);
    expect(within(gallery()).getAllByText(t('catalog.gallery.drawing'))).toHaveLength(
      ITEMS,
    );
    expect(rasterize).not.toHaveBeenCalled();
    expect(pending()).toBe(1);
  });

  it('each frame draws exactly one item, in order', () => {
    const { renderer, step } = manualRenderer();
    render(page(renderer));
    for (let i = 1; i <= ITEMS; i += 1) {
      expect(step()).toBe(true);
      expect(rasterize).toHaveBeenCalledTimes(i);
      expect(drawn()).toBe(i);
      expect(placeholders()).toHaveLength(ITEMS - i);
    }
    // The first items are the first ones drawn: the preview comes first.
    const images = within(gallery()).getAllByRole('img');
    expect(images[0]?.getAttribute('alt')).toBe(t('catalog.gallery.preview'));
    expect(step()).toBe(false);
  });

  it('a revisited entry shows its cached images at once, with no frame', () => {
    const { renderer, step, pending } = manualRenderer();
    const first = render(page(renderer));
    while (step());
    first.unmount();
    rasterize.mockClear();
    render(page(renderer));
    expect(drawn()).toBe(ITEMS);
    expect(placeholders()).toHaveLength(0);
    expect(rasterize).not.toHaveBeenCalled();
    expect(pending()).toBe(0);
  });

  it('a change of mode cancels the pending frames and starts over, cached items at once', () => {
    const { renderer, step, pending } = manualRenderer();
    const view = render(page(renderer, 'light'));
    step();
    step();
    expect(drawn()).toBe(2);
    view.rerender(page(renderer, 'dark'));
    // Another mode is another scene: nothing cached, a single pending frame (the old one canceled).
    expect(drawn()).toBe(0);
    expect(placeholders()).toHaveLength(ITEMS);
    expect(pending()).toBe(1);
    step();
    expect(drawn()).toBe(1);
    // Back to the first mode: its two drawn items are cached and show at once.
    view.rerender(page(renderer, 'light'));
    expect(drawn()).toBe(2);
    expect(placeholders()).toHaveLength(ITEMS - 2);
    expect(pending()).toBe(1);
  });

  it('a change of entry cancels the pending frames', () => {
    const { renderer, step, pending } = manualRenderer();
    const other = catalog.layers.flatMap((l) => l.entries).find((e) => e !== entry);
    if (!other) throw new Error('second entry missing');
    const view = render(page(renderer));
    step();
    view.rerender(
      <CatalogPage
        catalog={catalog}
        entry={other}
        specId="m3"
        version={1}
        renderer={renderer}
      />,
    );
    expect(pending()).toBeLessThanOrEqual(1);
    while (step());
    expect(pending()).toBe(0);
  });
});
