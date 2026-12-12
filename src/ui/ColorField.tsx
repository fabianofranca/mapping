import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n';
import { LAYER_PALETTE } from '../model';
import { isColorValue } from '../model/specStyles';
import type { ActionResult } from '../store/history';

/** Dots per row of the grid (decision 11 of #5100). */
const DOT_COLUMNS = 6;

interface ColorDotsProps {
  /** Accessible name of the group. */
  readonly label: string;
  /** The palette: `#RRGGBB` values, upper case. */
  readonly colors: readonly string[];
  /** The stored `#RRGGBB` (or empty). */
  readonly value: string | null;
  readonly id?: string;
  readonly disabled?: boolean;
  /** Pending item in the value: invalid state. */
  readonly invalid?: boolean;
  readonly title?: string;
  /** A palette dot was chosen. */
  readonly onPick: (color: string) => void;
  /** The native picker (the "+") gave a color; defaults to `onPick`. */
  readonly onPickCustom?: (color: string) => void;
}

/** The value as a valid upper-case color, else `null`. */
function validColor(value: string | null): string | null {
  return value !== null && isColorValue(value) ? value.toUpperCase() : null;
}

/**
 * The one color control: 24px dots in a 6-column grid (the chosen one with a dark ring) and a "+" last.
 * The "+" is dashed while the value is in the palette or empty; a value outside the palette paints it
 * and marks it as chosen. It opens the native color picker.
 */
export function ColorDots({
  label,
  colors,
  value,
  id,
  disabled = false,
  invalid = false,
  title,
  onPick,
  onPickCustom = onPick,
}: ColorDotsProps) {
  const native = useRef<HTMLInputElement>(null);
  const current = validColor(value);
  const outside = current !== null && !colors.includes(current);
  return (
    <div
      id={id}
      class="color-dots"
      role="group"
      aria-label={label}
      aria-invalid={invalid ? true : undefined}
      title={title}
      data-columns={DOT_COLUMNS}
    >
      {colors.map((color) => (
        <button
          key={color}
          type="button"
          class="color-dot"
          style={{ background: color }}
          aria-label={color}
          aria-pressed={current === color}
          disabled={disabled}
          onClick={() => onPick(color)}
        />
      ))}
      <button
        type="button"
        class="color-dot color-dot-plus"
        data-testid="color-dots-plus"
        data-custom={outside}
        style={outside ? { background: current } : undefined}
        aria-label={t('typed.colorPick', { name: label })}
        aria-pressed={outside}
        disabled={disabled}
        onClick={() => native.current?.click()}
      >
        {outside ? null : '+'}
      </button>
      <input
        ref={native}
        type="color"
        class="color-dots-native"
        data-testid="color-dots-native"
        tabIndex={-1}
        aria-hidden="true"
        disabled={disabled}
        value={(current ?? '#000000').toLowerCase()}
        onChange={(e) => onPickCustom(e.currentTarget.value.toUpperCase())}
      />
    </div>
  );
}

interface ColorFieldProps {
  /** Accessible name of the control. */
  readonly label: string;
  readonly id?: string;
  /** The stored `#RRGGBB` (or empty). */
  readonly value: string | null;
  /** The field's `swatches` (decision 5 of #5100); without them, the app's palette. */
  readonly swatches?: readonly string[];
  readonly required: boolean;
  readonly readOnly: boolean;
  /** Pending item in the value: invalid state. */
  readonly invalid?: boolean;
  readonly title?: string;
  /** Saves the value (`null` clears). */
  readonly onSet: (value: string | null) => ActionResult;
}

/**
 * Editor of a `color` field: the dot grid and the "+". The palette suggests and never limits; the value
 * is always `#RRGGBB`, written in upper case. Clearing stays in the field's ⋮ menu.
 */
export function ColorField({
  label,
  id,
  value,
  swatches,
  readOnly,
  invalid = false,
  title,
  onSet,
}: ColorFieldProps) {
  const [error, setError] = useState<string | null>(null);
  // A value that changes from outside (undo, redo, a proposal, a reload) ends the old error.
  useEffect(() => setError(null), [value]);
  const save = (next: string): void => {
    const result = onSet(next.toUpperCase());
    setError(result.ok ? null : t('typed.invalidValue'));
  };
  const palette = swatches?.map((c) => c.toUpperCase()) ?? LAYER_PALETTE;
  return (
    <div class="color-input">
      <ColorDots
        id={id}
        label={label}
        colors={palette}
        value={value}
        disabled={readOnly}
        invalid={invalid || error !== null}
        title={title}
        onPick={save}
      />
      {error !== null && (
        <p class="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
