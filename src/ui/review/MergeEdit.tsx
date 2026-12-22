import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n';
import {
  ENTRIES_FIELD_PREFIX,
  fieldLabel,
  isRecord,
  mergeEditProblem,
  projectIndex,
  tableRows,
  type JsonValue,
  type SpecField,
} from '../../model';
import type { EditDraft } from '../../store/editDraft';
import { Button, TextField } from '../controls';
import { DetailsExtensionContext } from '../DetailsExtension';
import { useEditor } from '../EditorContext';
import { DraftContext } from '../fieldActions';
import { countText } from '../TableField';
import { rowCountText } from '../table/ColumnMenu';
import { openTableAt } from '../table/tableFocus';
import { fieldLocation } from '../../store/tableWindow';
import { FieldControl } from '../TypedFields';
import { useReviewNavigate } from './useReview';

// "Edit" of a merge conflict (stage #5229, RV7, D29; stage #5731, decisions 18 to 20 and 75 to 83): the Edit line of
// the list of options opens the field's own control from Details on a draft, with Save and Cancel. The saved value
// goes in the decision (`decisions[<id>].value`, formatVersion 21) and replaces the change's `to`.

const textOfDraft = (value: JsonValue): string => {
  if (typeof value === 'string') return value;
  return isRecord(value) && typeof value.value === 'string' ? value.value : '';
};

/** A name or the value of a pair: one text field, written to the draft as it is typed. */
function TextDraft({ draft }: { readonly draft: EditDraft }) {
  const { change, actions } = draft;
  const [text, setText] = useState(() => textOfDraft(draft.value.peek()));
  const writePair = (next: string) => {
    const entryId = (change.field ?? '').slice(ENTRIES_FIELD_PREFIX.length);
    const entry = projectIndex(draft.project.peek())
      .annotations.get(change.entityId)
      ?.entries.find((e) => e.id === entryId);
    if (entry) {
      actions.updateEntry(change.entityId, entryId, { key: entry.key, value: next });
    }
  };
  const write = (next: string) => {
    if (change.field !== 'name') writePair(next);
    else if (change.entity === 'marking') actions.renameMarking(change.entityId, next);
    else actions.renameAnnotation(change.entityId, next);
  };
  return (
    <TextField
      size="sm"
      aria-label={t('review.merge.edit.field')}
      value={text}
      onInput={(e) => {
        setText(e.currentTarget.value);
        write(e.currentTarget.value);
      }}
    />
  );
}

/** A table: the row count of the draft and the way into the Table window, where it is edited (decision 84). */
function TableDraft({
  draft,
  field,
}: {
  readonly draft: EditDraft;
  readonly field: Extract<SpecField, { type: 'table' }>;
}) {
  const fieldKey = field.key;
  const editor = useEditor();
  const { change } = draft;
  const project = draft.project.value;
  const rows = tableRows(
    projectIndex(project).annotations.get(change.entityId)?.values?.[fieldKey],
  );
  return (
    <div class="table-field-head">
      <span class="table-field-count">
        {field.sections === true ? rowCountText(rows, true) : countText(rows.length)}
      </span>
      <Button
        size="sm"
        class="button-link"
        onClick={() =>
          openTableAt(editor, project, fieldLocation(change.entityId, fieldKey), null)
        }
      >
        {t('tableWindow.open')}
      </Button>
    </div>
  );
}

function DraftControl({
  draft,
  invalid,
}: {
  readonly draft: EditDraft;
  readonly invalid: boolean;
}) {
  const id = useId();
  const navigate = useReviewNavigate();
  const { change, field } = draft;
  if (!field) return <TextDraft draft={draft} />;
  const project = draft.project.value;
  const annotation = projectIndex(project).annotations.get(change.entityId);
  if (!annotation) return null;
  if (field.type === 'table') return <TableDraft draft={draft} field={field} />;
  return (
    <div role="group" aria-label={fieldLabel(field)}>
      <FieldControl
        id={id}
        field={field}
        path={[field.key]}
        invalid={invalid}
        project={project}
        annotation={annotation}
        readOnly={false}
        onGoToAnnotation={(to) => navigate({ level: 'item', id: to.markingId })}
      />
    </div>
  );
}

/** What stops Save: the text a control holds, else the check of the value the draft has. */
function useProblem(draft: EditDraft): string | null {
  const { store } = useEditor();
  const project = store.committed.value;
  const typed = draft.problems.value.values().next().value;
  if (typed !== undefined) return typed;
  if (!project) return null;
  const problem = mergeEditProblem(project, draft.change, draft.value.value);
  if (problem === null) return null;
  return t(
    problem === 'empty-name'
      ? 'review.merge.edit.blankName'
      : 'review.merge.edit.invalid',
  );
}

const CONTROLS = 'input, textarea, select';

/** The focus goes to the control when the draft opens: what takes text first, else its first button. */
function focusControl(root: HTMLElement): void {
  const usable = (selector: string) =>
    root.querySelector<HTMLElement>(
      `:is(${selector}):not([tabindex="-1"]):not(:disabled)`,
    );
  // Never a chip's button: Enter there would remove the person.
  const button = usable('button:not(.mention-chip button)');
  (usable(CONTROLS) ?? usable('[aria-pressed="true"]') ?? button)?.focus();
}

/** Ties the message to the control (decision 78). */
function describe(root: HTMLElement, messageId: string | null): void {
  for (const el of [root, ...root.querySelectorAll(CONTROLS)]) {
    if (messageId === null) el.removeAttribute('aria-describedby');
    else el.setAttribute('aria-describedby', messageId);
  }
}

export function MergeEdit({
  draft,
  onSave,
  onCancel,
}: {
  readonly draft: EditDraft;
  readonly onSave: (value: JsonValue) => void;
  readonly onCancel: () => void;
}) {
  const problem = useProblem(draft);
  const messageId = useId();
  const control = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (draft.takeFocus() && control.current) focusControl(control.current);
  }, [draft]);
  useLayoutEffect(() => {
    if (control.current) describe(control.current, problem === null ? null : messageId);
  });
  const onKeyDown = (e: KeyboardEvent) => {
    // `1`, `2` and Backspace on a control are not the review's: they would choose a side and drop the draft.
    if (!e.ctrlKey && !e.metaKey && !e.altKey) e.stopPropagation();
    // A list or picker that is open took the Esc before it got here, or sits in a dialog of its own.
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    if (e.target instanceof Element && e.target.closest('dialog')) return;
    e.preventDefault();
    e.stopPropagation();
    onCancel();
  };
  return (
    <div class="merge-edit" data-merge-edit="" onKeyDown={onKeyDown}>
      <div class="merge-edit-control" ref={control}>
        <DraftContext.Provider value={draft}>
          {/* The review's marks belong to the fields of Details, not to the draft's. */}
          <DetailsExtensionContext.Provider value={null}>
            <DraftControl draft={draft} invalid={problem !== null} />
          </DetailsExtensionContext.Provider>
        </DraftContext.Provider>
      </div>
      {problem !== null && (
        <p class="field-error" role="alert" id={messageId}>
          {problem}
        </p>
      )}
      <div class="merge-edit-actions">
        <Button
          variant="primary"
          size="sm"
          disabled={problem !== null}
          onClick={() => onSave(draft.value.peek())}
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
