import type { ComponentChildren } from 'preact';
import { useId } from 'preact/hooks';
import { t } from '../i18n';
import { MARKING_COLOR_PALETTE, type ProjectContainer } from '../model';
import { ColorDots } from './ColorField';
import { useEditor } from './EditorContext';

interface MarkingColorFieldProps {
  readonly image: ProjectContainer;
  readonly disabled: boolean;
  /** Piece after the label (the review marker). */
  readonly mark?: ComponentChildren;
  /** Line below the field (the change note, in the review). */
  readonly below?: ComponentChildren;
}

/**
 * Border color of the image's markings: radio group (the theme's neutral and the palette,
 * 24px targets) and a free color.
 */
export function MarkingColorField({
  image,
  disabled,
  mark,
  below,
}: MarkingColorFieldProps) {
  const { actions } = useEditor();
  const labelId = useId();
  const current = image.markingColor?.toUpperCase() ?? null;
  const set = (color: string | null) => actions.setContainerMarkingColor(image.id, color);
  const name = `marking-color-${image.id}`;
  return (
    <div class="color-field">
      {mark ? (
        <div class="color-field-head">
          <span id={labelId} class="props-label">
            {t('image.markingColor')}
          </span>
          {mark}
        </div>
      ) : (
        <span id={labelId} class="props-label">
          {t('image.markingColor')}
        </span>
      )}
      <div class="swatches" role="group" aria-labelledby={labelId}>
        <label class="swatch-theme">
          <input
            type="radio"
            name={name}
            checked={current === null}
            disabled={disabled}
            onChange={() => set(null)}
          />
          <span>{t('image.markingColorTheme')}</span>
        </label>
        <ColorDots
          label={t('image.markingColor')}
          colors={MARKING_COLOR_PALETTE}
          value={current}
          disabled={disabled}
          onPick={set}
        />
      </div>
      <small class="muted">{t('image.markingColorHint')}</small>
      {below}
    </div>
  );
}
