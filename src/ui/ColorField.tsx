import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n';
import { isColorValue } from '../model/specStyles';
import type { ActionResult } from '../store/history';
import { TextField } from './controls';

interface ColorFieldProps {
  /** Accessible name of the text control. */
  readonly label: string;
  readonly id?: string;
  /** The stored `#RRGGBB` (or empty). */
  readonly value: string | null;
  readonly required: boolean;
  readonly readOnly: boolean;
  /** Pending item in the value: invalid state. */
  readonly invalid?: boolean;
  readonly title?: string;
  /** Saves the value (`null` clears). */
  readonly onSet: (value: string | null) => ActionResult;
}

/** The swatch color of a value: the value itself when valid, else an empty swatch. */
function swatchBackground(value: string | null): string | undefined {
  return value !== null && isColorValue(value) ? value : undefined;
}

/**
 * Editor of a `color` field: a swatch, a hex text field (`#RRGGBB`, written in upper case) and the
 * native color picker. An invalid text is not saved; an empty one clears the field.
 */
export function ColorField({
  label,
  id,
  value,
  required,
  readOnly,
  invalid = false,
  title,
  onSet,
}: ColorFieldProps) {
  const [error, setError] = useState<string | null>(null);
  // A value that changes from outside (undo, redo, a proposal, a reload) ends the old error.
  useEffect(() => setError(null), [value]);
  const save = (next: string | null): boolean => {
    const result = onSet(next);
    setError(result.ok ? null : t('typed.invalidValue'));
    return result.ok;
  };
  const commitText = (typed: string): boolean => {
    const text = typed.trim();
    if (text === '') return save(null);
    if (!isColorValue(text)) {
      setError(t('typed.invalidColor'));
      return false;
    }
    return save(text.toUpperCase());
  };
  const background = swatchBackground(value);
  return (
    <div class="color-input">
      <label class="color-input-swatch" data-testid="color-swatch">
        <span
          class="color-input-chip"
          style={background === undefined ? undefined : { background }}
          aria-hidden="true"
        />
        <input
          type="color"
          class="color-input-native"
          aria-label={t('typed.colorPick', { name: label })}
          disabled={readOnly}
          value={(background ?? '#000000').toLowerCase()}
          onChange={(e) => save(e.currentTarget.value.toUpperCase())}
        />
      </label>
      <TextField
        id={id}
        size="sm"
        invalid={invalid || error !== null}
        title={title}
        aria-label={label}
        aria-required={required}
        placeholder={t('typed.colorPlaceholder')}
        disabled={readOnly}
        value={value ?? ''}
        onCommit={commitText}
      />
      {error !== null && (
        <p class="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
