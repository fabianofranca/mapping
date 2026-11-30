import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n';
import { tokenValue } from '../../theme/tokens';
import { Button, IconButton } from '../controls';
import { Dialog, type DialogSize } from '../Dialog';

// CP5 (decision 15 of #3300): an image of the Catalog (Gallery, Playground, File formats) on its
// frame. It takes its logical width, capped by the frame (`max-width: 100%`, `height: auto`), and
// the frame does not scroll. While it is shown below 100 %, a button opens it whole in a dialog.

const px = (token: string): number => parseFloat(tokenValue(token, 'light'));

/** The dialog widths by size (tokens `size-dialog*`), smallest first. */
const SIZES: readonly (readonly [DialogSize, string])[] = [
  ['sm', 'size-dialog'],
  ['md', 'size-dialog-md'],
  ['lg', 'size-dialog-lg'],
];

/**
 * The smallest dialog size whose body holds the image at 100 % inside its frame, in a window
 * `viewport` px wide (the dialog keeps `space-4` of margin on each side); `lg` when none does
 * (the body scrolls).
 */
export function dialogSizeFor(imageWidth: number, viewport: number): DialogSize {
  // Body padding on each side, plus the frame's padding and its 1px border.
  const around = 2 * px('space-4') + 2 * px('space-2') + 2;
  for (const [size, token] of SIZES) {
    const dialog = Math.min(px(token), viewport - 2 * px('space-4'));
    if (dialog - around >= imageWidth) return size;
  }
  return 'lg';
}

/**
 * The frame's background: the library's surface in the drawn mode, else the fixed light neutral
 * (`color-preview-surface`). Preact's `style` object, never `style=""` (CSP).
 */
export function previewFrameStyle(surface: string | undefined): {
  readonly backgroundColor: string;
} {
  return { backgroundColor: surface ?? 'var(--color-preview-surface)' };
}

/** Below 100 %: the browser draws the image narrower than its logical width. */
function isShrunk(img: HTMLImageElement | null, width: number): boolean {
  const shown = img?.clientWidth ?? 0;
  return shown > 0 && shown < width - 0.5;
}

interface PreviewImageProps {
  readonly url: string;
  /** The logical size, in units: the image's own size (the PNG has it times the pixel ratio). */
  readonly width: number;
  readonly height: number;
  /** The example's name: the dialog's title and, without `alt`, the image's name. */
  readonly title: string;
  readonly alt?: string;
  /** The library's surface in the drawn mode (`catalogSurface`); absent = the fixed preview surface. */
  readonly surface?: string | undefined;
}

export function PreviewImage({
  url,
  width,
  height,
  title,
  alt = title,
  surface,
}: PreviewImageProps) {
  const imageRef = useRef<HTMLImageElement>(null);
  const [shrunk, setShrunk] = useState(false);
  const [open, setOpen] = useState(false);

  // The frame's width decides how much the image is shrunk: measured after layout and again
  // whenever the frame (or the window) changes.
  useEffect(() => {
    const img = imageRef.current;
    const measure = () => setShrunk(isShrunk(imageRef.current, width));
    measure();
    const frame = img?.parentElement;
    if (!frame || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [url, width]);

  return (
    <div class="catalog-image-frame" style={previewFrameStyle(surface)}>
      <img
        ref={imageRef}
        class="catalog-image"
        src={url}
        alt={alt}
        style={{ width: `${width}px`, aspectRatio: `${width} / ${height}` }}
      />
      {shrunk && (
        <div class="catalog-image-expand">
          <IconButton
            icon="maximize"
            label={t('catalog.preview.viewFull')}
            size="sm"
            onClick={() => setOpen(true)}
          />
        </div>
      )}
      {open && (
        <Dialog
          title={title}
          size={dialogSizeFor(width, window.innerWidth)}
          onCancel={() => setOpen(false)}
          actions={<Button onClick={() => setOpen(false)}>{t('common.close')}</Button>}
        >
          <div
            class="catalog-image-frame catalog-image-frame-full"
            style={previewFrameStyle(surface)}
          >
            <img
              class="catalog-image"
              src={url}
              alt={alt}
              style={{ width: `${width}px`, maxWidth: 'none' }}
            />
          </div>
        </Dialog>
      )}
    </div>
  );
}
