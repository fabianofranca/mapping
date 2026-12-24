import { useEffect, useMemo, useState } from 'preact/hooks';
import { t } from '../i18n';
import {
  drawEntry,
  fittedSize,
  styleValueValid,
  type CatalogEntry,
  type FieldValues,
  type Style,
} from '../model';
import { drawnArea } from '../model/components/drawnArea';
import { PreviewImage } from './catalog/PreviewImage';
import { type CatalogRenderer } from './catalog/renderer';

// The drawing of a style on its type's component, in the configuration window (stage #4147, TS8, decision 31): the
// component's preview values with the style's valid values over them, under the style's name, drawn once per frame
// at most.

interface StylePreviewProps {
  readonly entry: CatalogEntry;
  readonly style: Style;
  readonly renderer: CatalogRenderer;
}

interface Drawn {
  readonly url: string;
  readonly width: number;
  readonly height: number;
}

/** The preview values with the values the style sets (the ones its fields still accept) on top. */
function previewValues(entry: CatalogEntry, style: Style): FieldValues {
  const over: Record<string, unknown> = {};
  for (const field of entry.type.fields) {
    const value = style.values[field.key];
    if (value !== undefined && styleValueValid(field, value)) over[field.key] = value;
  }
  return { ...(entry.previewValues ?? {}), ...over } as FieldValues;
}

export function StylePreview({ entry, style, renderer }: StylePreviewProps) {
  const component = entry.component;
  const values = useMemo(() => previewValues(entry, style), [entry, style]);
  const [drawn, setDrawn] = useState<Drawn | null | 'failed'>(null);
  useEffect(() => {
    if (component === null) return;
    const frame = requestAnimationFrame(() => {
      try {
        // The component reads the style's name from `$style.name` (the note's kind chip).
        const instance = { style: { name: style.name } };
        const size = fittedSize(entry, values, renderer.measure, {
          base: { width: component.size.width, height: component.size.height },
          auto: { width: true, height: true },
          instance,
        });
        const drawing = drawEntry(entry, values, renderer.measure, size, undefined, {
          instance,
        });
        if (drawing === null) return setDrawn(null);
        const url = renderer.rasterize(drawing.root, {});
        const area = drawnArea(drawing.root);
        setDrawn({
          url,
          width: Math.max(1, area.width),
          height: Math.max(1, area.height),
        });
      } catch {
        setDrawn('failed');
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [entry, component, values, renderer, style.name]);

  if (component === null) return null;
  return (
    <section class="style-preview" aria-label={t('styleWin.preview')}>
      <h3 class="style-preview-title">{t('styleWin.preview')}</h3>
      {drawn === 'failed' && <p class="muted">{t('styleWin.previewFailed')}</p>}
      {drawn !== null && drawn !== 'failed' && (
        <PreviewImage
          url={drawn.url}
          width={drawn.width}
          height={drawn.height}
          title={style.name}
          alt={style.name}
        />
      )}
    </section>
  );
}
