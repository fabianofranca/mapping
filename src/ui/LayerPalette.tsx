import { t } from '../i18n';
import { LAYER_PALETTE } from '../model';

interface LayerPaletteProps {
  /** The color now in use (`#RRGGBB`). */
  readonly color: string;
  /** Accessible name of the group. */
  readonly label: string;
  /** A color was chosen (a swatch or the free color field). */
  readonly onPick: (color: string) => void;
  /** Called after a swatch is chosen (the free field keeps the popover open). */
  readonly onDone?: () => void;
}

/** The default palette plus a free color: the content of a layer's color popover and of the "New layer…" form. */
export function LayerPalette({ color, label, onPick, onDone }: LayerPaletteProps) {
  return (
    <div class="palette" role="group" aria-label={label}>
      {LAYER_PALETTE.map((swatch) => (
        <button
          key={swatch}
          type="button"
          class="palette-color"
          style={{ background: swatch }}
          aria-label={swatch}
          aria-pressed={color.toUpperCase() === swatch}
          onClick={() => {
            onPick(swatch);
            onDone?.();
          }}
        />
      ))}
      <label class="palette-custom">
        <span>{t('layer.customColor')}</span>
        <input
          type="color"
          value={color.toLowerCase()}
          onChange={(e) => onPick(e.currentTarget.value.toUpperCase())}
        />
      </label>
    </div>
  );
}
