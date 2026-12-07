import { useEffect, useMemo, useState } from 'preact/hooks';
import { t } from '../../i18n';
import {
  type Catalog,
  type CatalogEntry,
  type CatalogMode,
  type FieldValues,
  type JsonValue,
  catalogSurface,
  clampPlaygroundSize,
  drawEntry,
  entryHugAxes,
  fittedSize,
  playgroundSizeRange,
  rawMessage,
  type ModelMessage,
} from '../../model';
import { drawnArea } from '../../model/components/drawnArea';
import { messageText } from '../modelMessage';
import { Button, TextField } from '../controls';
import { TypedForm } from '../TypedForm';
import { drawWarningText } from './drawWarnings';
import { PreviewImage } from './PreviewImage';
import {
  type CatalogImages,
  type CatalogRenderer,
  packageImageOptions,
} from './renderer';

// Catalog Playground: the type's fields (TypedForm) next to the drawing, which is redone at
// every change, at most once per frame. The size goes from `minSize` to double the `size`.

interface PlaygroundProps {
  readonly catalog: Catalog;
  readonly entry: CatalogEntry;
  readonly renderer: CatalogRenderer;
  /** Changes when the fonts finish loading: redraws. */
  readonly fontsEpoch?: number;
  /** The specialization and its package images (absent = the placeholder). */
  readonly specId?: string;
  readonly images?: CatalogImages;
  /** The drawing mode, a token selection (absent = the default entry of every axis). */
  readonly mode?: CatalogMode;
}

interface Drawn {
  /** The image and its logical size (the drawn area), or `null` while there is none. */
  readonly image: {
    readonly url: string;
    readonly width: number;
    readonly height: number;
  } | null;
  readonly warnings: readonly ModelMessage[];
}

export function Playground({
  catalog,
  entry,
  renderer,
  fontsEpoch = 0,
  specId = '',
  images,
  mode,
}: PlaygroundProps) {
  const surface = catalogSurface(catalog, mode);
  const component = entry.component;
  // A remote image that finishes loading (or the consent that changes) redraws the preview.
  const imagesEpoch = renderer.imagesEpoch.value + (images?.epoch ?? 0);
  const imageSource = images?.source;
  const initial = entry.previewValues ?? {};
  const [values, setValues] = useState<Readonly<Record<string, unknown>>>(initial);
  // Axes the user pinned by typing; the `hug` ones outside this follow the content.
  const [manual, setManual] = useState<{ width?: number; height?: number }>({});
  const hug = useMemo(
    () => entryHugAxes(entry, values as FieldValues, mode),
    [entry, values, mode],
  );
  const autoWidth = hug.width && manual.width === undefined;
  const autoHeight = hug.height && manual.height === undefined;
  const size = useMemo(
    () =>
      fittedSize(entry, values as FieldValues, renderer.measure, {
        ...(mode === undefined ? {} : { mode }),
        base: {
          width: manual.width ?? component?.size.width ?? 1,
          height: manual.height ?? component?.size.height ?? 1,
        },
        auto: { width: autoWidth, height: autoHeight },
      }),
    // `fontsEpoch`: the loaded fonts change the text measurement.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entry, component, values, manual, autoWidth, autoHeight, renderer, fontsEpoch, mode],
  );
  const [drawn, setDrawn] = useState<Drawn>({ image: null, warnings: [] });

  useEffect(() => {
    if (component === null) return;
    const frame = requestAnimationFrame(() => {
      try {
        const drawing = drawEntry(
          entry,
          values as FieldValues,
          renderer.measure,
          size,
          mode,
        );
        if (drawing === null) {
          setDrawn({ image: null, warnings: [] });
          return;
        }
        const renderWarnings: ModelMessage[] = [];
        const url = renderer.rasterize(drawing.root, {
          ...packageImageOptions(specId, imageSource),
          onWarnings: (found) =>
            renderWarnings.push(...found.map((w) => rawMessage(drawWarningText(w)))),
        });
        const area = drawnArea(drawing.root);
        setDrawn({
          image: {
            url,
            width: Math.max(1, area.width),
            height: Math.max(1, area.height),
          },
          warnings: [...drawing.warnings, ...renderWarnings],
        });
      } catch {
        setDrawn({
          image: null,
          warnings: [rawMessage(t('catalog.playground.drawFailed'))],
        });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [
    entry,
    component,
    values,
    size,
    renderer,
    fontsEpoch,
    imagesEpoch,
    specId,
    imageSource,
    mode,
  ]);

  const range = useMemo(
    () => (component === null ? null : playgroundSizeRange(component)),
    [component],
  );

  // The page mounts the Playground only for a type with a component (`catalogPageLayout`).
  if (component === null || range === null) return null;

  const setDimension = (dimension: 'width' | 'height') => (text: string) => {
    const n = Number(text);
    if (text.trim() === '' || !Number.isFinite(n)) return false;
    const fixed = clampPlaygroundSize(component, { ...size, [dimension]: n })[dimension];
    setManual((current) => ({ ...current, [dimension]: fixed }));
    return true;
  };
  const reset = () => {
    setValues(entry.previewValues ?? {});
    setManual({});
  };

  return (
    <div class="catalog-playground">
      <div class="catalog-playground-form">
        <TypedForm
          fields={entry.type.fields}
          fieldGroups={entry.type.fieldGroups}
          widthKey={{ specId, typeId: entry.type.id }}
          values={values}
          onChange={(key: string, value: JsonValue) =>
            setValues((current) => ({ ...current, [key]: value }))
          }
        />
        <div class="catalog-playground-size">
          <TextField
            type="number"
            label={t('catalog.playground.width')}
            value={String(size.width)}
            min={range.min.width}
            max={range.max.width}
            onCommit={setDimension('width')}
          />
          <TextField
            type="number"
            label={t('catalog.playground.height')}
            value={String(size.height)}
            min={range.min.height}
            max={range.max.height}
            onCommit={setDimension('height')}
          />
        </div>
        {(autoWidth || autoHeight) && (
          <p class="muted catalog-playground-auto">
            {[
              autoWidth ? t('catalog.playground.autoWidth') : null,
              autoHeight ? t('catalog.playground.autoHeight') : null,
            ]
              .filter((text) => text !== null)
              .join(' · ')}
          </p>
        )}
        <p class="muted catalog-playground-range">
          {t('catalog.playground.range', {
            minWidth: range.min.width,
            minHeight: range.min.height,
            maxWidth: range.max.width,
            maxHeight: range.max.height,
          })}
        </p>
        <Button size="sm" onClick={reset}>
          {t('catalog.playground.reset')}
        </Button>
      </div>
      <div class="catalog-playground-stage">
        {drawn.image !== null ? (
          <PreviewImage
            url={drawn.image.url}
            width={drawn.image.width}
            height={drawn.image.height}
            title={entry.type.name}
            alt={t('catalog.playground.alt', { name: entry.type.name })}
            surface={surface}
          />
        ) : (
          <div class="catalog-image-frame catalog-image-frame-empty">
            <span class="muted">{t('catalog.playground.drawing')}</span>
          </div>
        )}
        {drawn.warnings.length > 0 && (
          <ul class="catalog-warnings" aria-label={t('catalog.playground.warnings')}>
            {drawn.warnings.map((warning, i) => (
              <li key={i}>{messageText(warning)}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
