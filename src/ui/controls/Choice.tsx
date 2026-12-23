import type { ComponentChildren, LooseInputHTMLAttributes } from 'preact';
import { inputAttrs } from './nativeAttrs';

type NativeInput = Omit<
  LooseInputHTMLAttributes<HTMLInputElement>,
  'class' | 'size' | 'type'
>;

interface ChoiceProps extends NativeInput {
  readonly type?: 'checkbox' | 'radio';
  readonly label: ComponentChildren;
  /** The label (and hint) is only for screen readers: the control shows alone. */
  readonly hideLabel?: boolean;
  /** Supporting text, in gray, right after the label. */
  readonly hint?: string;
}

/** Checkbox or radio with the label on the same line (and clickable). */
export function Choice({
  type = 'checkbox',
  label,
  hint,
  hideLabel,
  ...rest
}: ChoiceProps) {
  return (
    <label class="choice">
      <input {...inputAttrs({ ...rest, type, class: 'choice-input' })} />
      <span class={hideLabel ? 'visually-hidden' : 'choice-label'}>
        <span>
          {label}
          {hint && <small class="muted choice-hint">{hint}</small>}
        </span>
      </span>
    </label>
  );
}
