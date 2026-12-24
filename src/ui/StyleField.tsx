import { useId } from 'preact/hooks';
import { t } from '../i18n';
import {
  projectIndex,
  resolvedValues,
  styleOf,
  styleOverrides,
  styleableFields,
  typeOfAnnotation,
  typeKey,
  type Annotation,
  type Project,
  type SpecAnnotationType,
} from '../model';
import { Button, IconButton, Select } from './controls';
import { drawnValue, useDetailsExtension } from './DetailsExtension';
import { useEditor } from './EditorContext';
import { Property } from './PropertyGrid';
import { annotationDisplayName } from './typedText';

// The Style row of Details (stage #4147, TS7, decision 29): a picker with "None", the type's styles and (when the host
// wires it) "Configure styles…"; with a style, "Style: name · n changes" with Reset and Detach. Every change goes
// through a store action, one undo entry each. The marks of each field (from style, override) are `FieldStyleNote`.

/** The value of the picker's "Configure styles…" entry (never a style id: those are UUIDs). */
const CONFIGURE = '__configure__';
const NONE = '';

interface StyleFieldProps {
  readonly project: Project;
  readonly annotation: Annotation;
  readonly readOnly: boolean;
  /** Opens the configuration window (TS8); without it the picker has no "Configure styles…" entry. */
  readonly onConfigure?: (() => void) | undefined;
}

/** The styles of the annotation's own type, in project order. */
function stylesOf(project: Project, annotation: Annotation) {
  if (annotation.type === null) return [];
  const key = typeKey(annotation.type.specId, annotation.type.typeId);
  return projectIndex(project).stylesByType.get(key) ?? [];
}

/** "Style: name · n changes" (one change in the singular). */
export function styleSummary(name: string, changes: number): string {
  return changes === 1
    ? t('style.summaryOne', { name })
    : t('style.summary', { name, count: changes });
}

/** The Style row: the picker and, with a style, its summary, Reset and Detach. */
export function StyleField({
  project,
  annotation,
  readOnly,
  onConfigure,
}: StyleFieldProps) {
  const { actions } = useEditor();
  const ext = useDetailsExtension();
  const id = useId();
  const style = styleOf(project, annotation);
  const type = typeOfAnnotation(project, annotation)?.type;
  const changes = style === undefined ? 0 : styleOverrides(project, annotation).length;
  const choose = (value: string, reset: () => void) => {
    if (value === CONFIGURE) {
      // The picker shows the current style again: the entry is an action, not a choice.
      reset();
      onConfigure?.();
    } else if (value === NONE) actions.detachStyle(annotation.id);
    else actions.applyStyle(annotation.id, value);
  };
  if (type === undefined || styleableFields(type).length === 0) return null;
  return (
    <>
      <Property
        label={t('style.label')}
        for={id}
        fieldKey="$style"
        mark={ext?.mark(annotation.id, 'style')}
        below={ext?.below(annotation.id, 'style')}
      >
        {drawnValue(
          ext,
          annotation.id,
          'style',
          <Select
            id={id}
            size="sm"
            aria-label={t('style.picker', {
              name: annotationDisplayName(project, annotation),
            })}
            disabled={readOnly}
            value={style?.id ?? NONE}
            onChange={(e) => {
              const select = e.currentTarget;
              choose(select.value, () => {
                select.value = style?.id ?? NONE;
              });
            }}
          >
            <option value={NONE}>{t('style.none')}</option>
            {stylesOf(project, annotation).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
            {onConfigure && <option value={CONFIGURE}>{t('style.configure')}</option>}
          </Select>,
        )}
      </Property>
      {/* Under the whole row: the control column is too narrow for the summary and its buttons. */}
      <StyleSummary
        annotationId={annotation.id}
        style={style}
        changes={changes}
        readOnly={readOnly}
      />
    </>
  );
}

interface FieldStyleNoteProps {
  readonly project: Project;
  readonly annotation: Annotation;
  readonly type: SpecAnnotationType;
  readonly fieldKey: string;
  readonly fieldLabel: string;
  readonly readOnly: boolean;
}

/**
 * The mark under a field that reads its style (decision 29): "From style" while the value follows it, or a dot
 * with "Differs from the style" and the field's reset when the annotation overrides it. Nothing otherwise.
 */
export function FieldStyleNote({
  project,
  annotation,
  type,
  fieldKey,
  fieldLabel,
  readOnly,
}: FieldStyleNoteProps) {
  const { actions } = useEditor();
  const style = styleOf(project, annotation);
  if (style === undefined) return null;
  if (styleOverrides(project, annotation, type).includes(fieldKey)) {
    return (
      <div class="style-note style-note-override">
        <span class="style-dot" aria-hidden="true" />
        <span class="muted">{t('style.override')}</span>
        <IconButton
          icon="undo"
          size="sm"
          label={t('style.resetField', { field: fieldLabel })}
          disabled={readOnly}
          onClick={() => actions.resetStyleField(annotation.id, fieldKey)}
        />
      </div>
    );
  }
  if (resolvedValues(project, annotation, type)[fieldKey]?.from !== 'style') return null;
  return (
    <div class="style-note">
      <span class="style-mark" title={t('style.fromStyleTip', { name: style.name })}>
        {t('style.fromStyle')}
      </span>
    </div>
  );
}

/** The current style and how many values differ from it, with Reset and Detach. */
function StyleSummary({
  annotationId,
  style,
  changes,
  readOnly,
}: {
  readonly annotationId: string;
  /** Undefined with no style applied: nothing is drawn. */
  readonly style: { readonly name: string } | undefined;
  readonly changes: number;
  readonly readOnly: boolean;
}) {
  const { actions } = useEditor();
  const ext = useDetailsExtension();
  // In the review the row draws its own before and after instead.
  if (style === undefined || ext?.value(annotationId, 'style') != null) return null;
  return (
    <div class="style-summary props-wide">
      <span class="muted">{styleSummary(style.name, changes)}</span>
      <span class="style-summary-actions">
        <Button
          size="sm"
          disabled={readOnly || changes === 0}
          title={t('style.resetTip')}
          onClick={() => actions.resetStyle(annotationId)}
        >
          {t('style.reset')}
        </Button>
        <Button
          size="sm"
          disabled={readOnly}
          title={t('style.detachTip')}
          onClick={() => actions.detachStyle(annotationId)}
        >
          {t('style.detach')}
        </Button>
      </span>
    </div>
  );
}
