import { useState } from 'preact/hooks';
import { t } from '../../i18n';
import { isMergeEditable, type Change, type JsonValue } from '../../model';
import { Button, TextField } from '../controls';

// "Edit" of a merge conflict (stage #5229, RV7, D29; stage #5731, decision 18): the Edit line of the list of options
// opens the Properties editor, prefilled with the saved edit or with Ours. Only a text field (a name, a
// `values.<key>` or the value of an `entries.<id>` pair): the editor's validation is that a name cannot be empty. The
// saved value goes in the decision (`decisions[<id>].value`, formatVersion 21) and replaces the change's `to`.

/** How the edited text becomes the change's value; `null` when the change has no text editor. */
export interface EditShape {
  /** The text of a value in the shape of `from`/`to`. */
  readonly textOf: (value: JsonValue) => string;
  /** The value to store for the typed text. */
  readonly build: (text: string) => JsonValue;
  /** The text is acceptable (a name cannot be empty). */
  readonly valid: (text: string) => boolean;
}

const isRecord = (v: JsonValue): v is { readonly [key: string]: JsonValue } =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The editor shape of a change, or `null` (the field cannot be edited: pick a side). */
export function editShape(change: Change): EditShape | null {
  if (!isMergeEditable(change)) return null;
  const isName = change.field === 'name';
  if (typeof change.to === 'string') {
    return {
      textOf: (v) => (typeof v === 'string' ? v : ''),
      build: (text) => text,
      valid: (text) => !isName || text.trim() !== '',
    };
  }
  if (isRecord(change.to) && typeof change.to.value === 'string') {
    const to = change.to;
    return {
      textOf: (v) => (isRecord(v) && typeof v.value === 'string' ? v.value : ''),
      build: (text) => ({ ...to, value: text }),
      valid: () => true,
    };
  }
  return null;
}

export function MergeEdit({
  shape,
  ours,
  initial,
  onSave,
  onCancel,
}: {
  readonly shape: EditShape;
  /** Ours: the current value, in the shape of `from`/`to` (`undefined` when it is gone). */
  readonly ours: JsonValue | undefined;
  /** The text already saved as an edit, to reopen it. */
  readonly initial?: string;
  readonly onSave: (value: JsonValue) => void;
  readonly onCancel: () => void;
}) {
  const [text, setText] = useState(
    initial ?? (ours === undefined ? '' : shape.textOf(ours)),
  );
  const valid = shape.valid(text);
  return (
    <div class="merge-edit" data-merge-edit="">
      <TextField
        label={t('review.merge.edit.field')}
        value={text}
        invalid={!valid}
        onInput={(e) => setText(e.currentTarget.value)}
      />
      <div class="merge-edit-actions">
        <Button
          variant="primary"
          size="sm"
          disabled={!valid}
          onClick={() => onSave(shape.build(text))}
        >
          {t('review.merge.edit.save')}
        </Button>
        <Button size="sm" onClick={onCancel}>
          {t('review.merge.edit.cancel')}
        </Button>
      </div>
    </div>
  );
}
