import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n';
import {
  photoObjectUrl,
  revokePhotoUrl,
  type PhotoSquare,
} from '../../storage/personPhoto';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  ZOOM_STEP,
  clampZoom,
  initialSquare,
  moveSquare,
  zoomOf,
  zoomSquare,
  type ImageSize,
} from './cropGeometry';

interface PhotoCropProps {
  /** The chosen image file. */
  readonly photo: Blob;
  /** The square to keep, in pixels of the decoded image: called once decoded and on every change. */
  readonly onChange: (square: PhotoSquare) => void;
  /** The browser could not decode the file: the host drops the choice and says so. */
  readonly onError?: () => void;
}

interface Loaded {
  readonly url: string;
  readonly image: ImageSize;
  readonly square: PhotoSquare;
}

/** Arrow key → direction of the frame, in units of `KEY_STEP` of its side. */
const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
const KEY_STEP = 0.05;
const ZOOM_KEYS: Readonly<Record<string, number>> = {
  '+': ZOOM_STEP,
  '=': ZOOM_STEP,
  '-': -ZOOM_STEP,
  _: -ZOOM_STEP,
};

/** Decodes the file to read its size and makes the `blob:` URL that shows it; both released on change. */
function useDecoded(
  photo: Blob,
  onChange: (s: PhotoSquare) => void,
  onError: (() => void) | undefined,
) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const report = useRef(onChange);
  report.current = onChange;
  const fail = useRef(onError);
  fail.current = onError;
  useEffect(() => {
    let live = true;
    const url = photoObjectUrl(photo);
    setLoaded(null);
    createImageBitmap(photo, { imageOrientation: 'from-image' })
      .then((bitmap) => {
        const image = { width: bitmap.width, height: bitmap.height };
        bitmap.close();
        if (!live) return;
        const square = initialSquare(image);
        setLoaded({ url, image, square });
        report.current(square);
      })
      .catch(() => {
        if (live) fail.current?.();
      });
    return () => {
      live = false;
      revokePhotoUrl(url);
    };
  }, [photo]);
  return [loaded, setLoaded] as const;
}

function percent(value: number, total: number): string {
  return `${(value / total) * 100}%`;
}

/**
 * Square crop of a photo (profile form): the frame over the picture moves by dragging or with the
 * arrow keys, and zooms with the slider or `+`/`-`. The frame is always inside the picture; at 1×
 * it is the shorter side.
 */
export function PhotoCrop({ photo, onChange, onError }: PhotoCropProps) {
  const [loaded, setLoaded] = useDecoded(photo, onChange, onError);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const hintId = useId();
  const zoomId = useId();
  if (!loaded) return <div class="crop crop-loading" aria-busy="true" />;
  const { image, square, url } = loaded;

  const apply = (next: PhotoSquare) => {
    setLoaded({ ...loaded, square: next });
    onChange(next);
  };
  // Pixels of the image per pixel on the screen; 1 when the box has no layout yet.
  const scale = () => {
    const width = box.current?.getBoundingClientRect().width ?? 0;
    return width > 0 ? image.width / width : 1;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const arrow = ARROWS[e.key];
    const zoom = ZOOM_KEYS[e.key];
    if (arrow) {
      const step = square.size * KEY_STEP * (e.shiftKey ? 4 : 1);
      apply(moveSquare(square, arrow[0] * step, arrow[1] * step, image));
    } else if (zoom !== undefined) {
      apply(zoomSquare(square, zoomOf(square, image) + zoom, image));
    } else return;
    e.preventDefault();
  };
  const onPointerMove = (e: PointerEvent) => {
    const from = drag.current;
    if (!from) return;
    const k = scale();
    drag.current = { x: e.clientX, y: e.clientY };
    apply(moveSquare(square, (e.clientX - from.x) * k, (e.clientY - from.y) * k, image));
  };
  const wide = image.width >= image.height;
  return (
    <div class="crop">
      <div class="crop-stage">
        <div
          ref={box}
          class="crop-image"
          style={{
            aspectRatio: `${image.width} / ${image.height}`,
            width: wide ? '100%' : 'auto',
            height: wide ? 'auto' : '100%',
          }}
        >
          <img class="crop-picture" src={url} alt="" draggable={false} />
          <div
            class="crop-frame"
            role="group"
            tabIndex={0}
            aria-label={t('crop.frame')}
            aria-describedby={hintId}
            style={{
              left: percent(square.x, image.width),
              top: percent(square.y, image.height),
              width: percent(square.size, image.width),
              height: percent(square.size, image.height),
            }}
            onKeyDown={onKeyDown}
            onPointerDown={(e) => {
              drag.current = { x: e.clientX, y: e.clientY };
              e.currentTarget.setPointerCapture?.(e.pointerId);
            }}
            onPointerMove={onPointerMove}
            onPointerUp={() => (drag.current = null)}
            onPointerCancel={() => (drag.current = null)}
          />
        </div>
      </div>
      <p id={hintId} class="muted crop-hint">
        {t('crop.hint')}
      </p>
      <label class="crop-zoom" for={zoomId}>
        {t('crop.zoom')}
        <input
          id={zoomId}
          class="crop-slider"
          type="range"
          min={MIN_ZOOM}
          max={MAX_ZOOM}
          step="0.01"
          value={zoomOf(square, image)}
          onInput={(e) =>
            apply(zoomSquare(square, clampZoom(Number(e.currentTarget.value)), image))
          }
        />
      </label>
    </div>
  );
}
