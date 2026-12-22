import { useId, useRef, useState } from 'preact/hooks';
import { SHORTCUT_LABELS, ariaKeys } from '../app/shortcuts';
import { t } from '../i18n';
import {
  fieldLabel,
  getBacklinks,
  parseRefValue,
  projectIndex,
  refPathLabel,
  resolveRef,
  resolvedValues,
  typeOfAnnotation,
  type JsonValue,
  type SpecField,
} from '../model';
import { getIn, pathText } from '../model/objectPath';
import {
  BacklinkList,
  SimpleEditor,
  StringEditor,
  type FieldContext,
} from './FieldEditors';
import { ActionMenu } from './ActionMenu';
import { useCiteMenuItems } from './CiteMenuItems';
import { IconButton, Tooltip } from './controls';
import { classes } from './controls/classes';
import { drawnValue, useDetailsExtension } from './DetailsExtension';
import { useEditor } from './EditorContext';
import { Icon } from './icons';
import { linkedFieldTargets } from './linkedRef';
import { InnerTableSummary, ObjectField } from './ObjectField';
import { PersonField } from './PersonField';
import { Property } from './PropertyGrid';
import { RefPicker, type RefFieldDef } from './RefPicker';
import { TableField } from './TableField';
import { issueReason, labelTexts, refButtonName } from './typedText';
import { useIssuesOf } from './useIssues';
import { useIconSetOf } from './IconPickerField';
import { FieldStyleNote } from './StyleField';
import { useFollowRef } from './useFollowRef';

export type { FieldContext } from './FieldEditors';

/**
 * A field of the typed annotation, in a row of the properties grid (the table takes
 * the full width). Pending item on the field: invalid state and the reason below. `path` is the keys from the
 * top-level field down through objects to this field (its own key last; the default is the field's own key): an inner
 * field of an object (decision 25 of #4557) reads and writes its value at that path, and its pending item, citation
 * and review mark are those of the dotted key (`variant.url`).
 */
export function TypedField({
  field,
  path = [field.key],
  ...ctx
}: FieldContext & { readonly field: SpecField; readonly path?: readonly string[] }) {
  const editor = useEditor();
  const { actions } = editor;
  const ext = useDetailsExtension();
  const id = useId();
  const citeItems = useCiteMenuItems();
  const { project, annotation, readOnly } = ctx;
  const issues = useIssuesOf(annotation.id);
  const iconSet = useIconSetOf(annotation.type?.specId);

  const [head = field.key, ...inside] = path;
  const key = pathText(path);
  const topLevel = inside.length === 0;
  if (field.type === 'table') {
    return topLevel ? (
      <TableField field={field} {...ctx} />
    ) : (
      <InnerTableSummary field={field} path={path} {...ctx} />
    );
  }
  if (field.type === 'object') {
    return (
      <ObjectField
        field={field}
        path={path}
        renderInner={(inner, innerPath) => (
          <TypedField key={innerPath.join('.')} field={inner} path={innerPath} {...ctx} />
        )}
        {...ctx}
      />
    );
  }

  const resolvedType = typeOfAnnotation(project, annotation)?.type;
  // A linked field that follows the annotation's style shows the style's value (decision 15).
  const resolved =
    resolvedType === undefined
      ? undefined
      : resolvedValues(project, annotation, resolvedType)[head];
  const top = resolved?.from === 'style' ? resolved.value : annotation.values?.[head];
  const value = getIn(top, inside);
  const backlinks = getBacklinks(project, annotation.id).filter(
    (b) => 'key' in b.ref && !('rowId' in b.ref) && b.ref.key === key,
  );
  const issue = issues.find(
    (i) => i.key === key && i.rowId === undefined && i.code !== 'unknown-field',
  );
  // A default-content field of a slot that has children: it neither draws nor goes into the code now.
  const filledSlot = topLevel
    ? editor.derived.inactiveFields.value.get(annotation.id)?.get(field.key)
    : undefined;
  const label = fieldLabel(field);
  // Free text: the annotation field accepts several lines; the table cell does not.
  const Editor = field.type === 'string' ? StringEditor : SimpleEditor;
  // `linkedRef`: targets of the sibling `ref` in the list, saved together with the text.
  const linkedKey = field.type === 'string' && topLevel ? field.linkedRef : undefined;
  const targets =
    linkedKey === undefined ? null : linkedFieldTargets(project, annotation, linkedKey);
  const linked =
    targets && linkedKey !== undefined
      ? {
          items: targets.items,
          onSetLinked: (text: JsonValue, itemId: string) => {
            const ref = targets.find(itemId);
            return ref
              ? actions.setFieldValues(annotation.id, {
                  [field.key]: text,
                  [linkedKey]: { ...ref },
                })
              : actions.setFieldValue(annotation.id, field.key, text);
          },
        }
      : undefined;

  return (
    <Property
      label={label}
      for={id}
      required={field.required}
      hint={field.description}
      focusKey={key}
      fieldKey={key}
      menu={
        // In the review the label column belongs to the change marker: no menu.
        ext ? undefined : (
          <ActionMenu
            label={t('cite.fieldActions', { name: label })}
            items={citeItems(
              { kind: 'field', annotationId: annotation.id, key },
              { kind: 'field', annotationId: annotation.id, key },
            )}
          />
        )
      }
      issue={issue ? issueReason(project, annotation, issue) : null}
      status={
        filledSlot === undefined
          ? undefined
          : t('typed.slotFilledNote', { slot: filledSlot })
      }
      mark={ext?.mark(annotation.id, `values.${key}`)}
      below={ext?.below(annotation.id, `values.${key}`)}
    >
      {drawnValue(
        ext,
        annotation.id,
        `values.${key}`,
        field.type === 'ref' ? (
          <RefField
            id={id}
            field={field}
            path={path}
            invalid={issue !== undefined}
            {...ctx}
          />
        ) : field.type === 'person' ? (
          <PersonField
            id={id}
            label={label}
            value={value}
            multiple={field.multiple === true}
            readOnly={readOnly}
            invalid={issue !== undefined}
            onSet={(next) => actions.setFieldValue(annotation.id, path, next)}
          />
        ) : (
          <Editor
            id={id}
            field={field}
            value={value}
            label={label}
            readOnly={readOnly}
            invalid={issue !== undefined}
            linked={linked}
            annotationId={annotation.id}
            iconSet={iconSet}
            iconPacks={project.iconPacks}
            onSet={(next) => actions.setFieldValue(annotation.id, path, next)}
          />
        ),
      )}
      {resolvedType && topLevel && (
        <FieldStyleNote
          project={project}
          annotation={annotation}
          type={resolvedType}
          fieldKey={field.key}
          fieldLabel={label}
          readOnly={readOnly}
        />
      )}
      <BacklinkList
        project={project}
        backlinks={backlinks}
        onGoToAnnotation={ctx.onGoToAnnotation}
      />
    </Property>
  );
}

/** Ctrl+B (Cmd+B on macOS): choose the target of the focused reference. */
function isPickKey(e: KeyboardEvent): boolean {
  return (
    e.key.toLowerCase() === 'b' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey
  );
}

/**
 * DS 2.0 ReferenceField: the button shows the target (or "Choose…", or the broken
 * reference) and opens the picker (also with Ctrl+B); Ctrl+click or ↗ goes to the target;
 * ✕ clears.
 */
function RefField({
  id,
  field,
  path,
  invalid,
  ...ctx
}: FieldContext & {
  readonly id: string;
  readonly field: RefFieldDef;
  /** The keys down to the field through objects (the field's own key last). */
  readonly path: readonly string[];
  readonly invalid: boolean;
}) {
  const { actions } = useEditor();
  const { project, annotation, readOnly } = ctx;
  const followRef = useFollowRef(ctx.onGoToAnnotation);
  const [picking, setPicking] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const stored = getIn(annotation.values?.[path[0] ?? field.key], path.slice(1));
  const ref = parseRefValue(stored);
  const target = ref ? resolveRef(project, ref) : null;
  const hasValue = stored != null;
  const broken = hasValue && !target;
  const text = !hasValue
    ? t('ref.choosePlaceholder')
    : ref && target
      ? refPathLabel(project, ref, labelTexts())
      : t('ref.broken');
  const layer = target
    ? projectIndex(project).layers.get(target.annotation.layerId)
    : undefined;
  // The arrow icon already marks the reference in the field; the text arrow stays only in the
  // tooltip (O2).
  const tip = hasValue && !broken ? `→ ${text}` : text;

  const goTo = () => {
    if (target) followRef(target.annotation);
  };
  const open = () => {
    if (!readOnly) setPicking(true);
  };

  return (
    <div
      class="ref-field"
      onKeyDown={(e) => {
        if (!isPickKey(e)) return;
        e.preventDefault();
        open();
      }}
    >
      {/* The value may be cut off in the field ("→ User.no…"): the full text goes in the Tooltip. */}
      <Tooltip
        label={`${tip}${layer ? ` (${layer.name})` : ''} · ${t('ref.choose')}  ${SHORTCUT_LABELS.pickRef}`}
      >
        {/* Exception to Button: reference field (looks like a select) (docs/DESIGN-SYSTEM.md, "Loose buttons") */}
        <button
          ref={button}
          id={id}
          type="button"
          class={classes(
            'ref-control',
            !hasValue && 'is-empty',
            broken && 'is-broken',
            invalid && !broken && 'input-invalid',
          )}
          aria-haspopup="dialog"
          aria-expanded={picking}
          aria-invalid={invalid || undefined}
          aria-label={refButtonName(
            fieldLabel(field),
            !hasValue
              ? { kind: 'empty' }
              : broken || !target
                ? { kind: 'broken' }
                : { kind: 'value', value: text, layer: layer?.name },
          )}
          aria-keyshortcuts={ariaKeys(SHORTCUT_LABELS.pickRef)}
          disabled={readOnly}
          onClick={(e) => {
            if ((e.ctrlKey || e.metaKey) && target) goTo();
            else open();
          }}
        >
          <Icon name={!hasValue ? 'search' : broken ? 'warning' : 'arrowRight'} />
          <span class="ref-control-text">{text}</span>
          {layer && <span class="ref-control-layer">{layer.name}</span>}
        </button>
      </Tooltip>
      <IconButton
        icon="externalLink"
        label={t('ref.goTo')}
        shortcut={t('ref.goToShortcut')}
        disabled={!target}
        onClick={goTo}
      />
      <IconButton
        icon="close"
        label={t('ref.clear')}
        disabled={readOnly || !hasValue}
        onClick={() => actions.setFieldValue(annotation.id, path, null)}
      />
      {picking && (
        <RefPicker
          project={project}
          annotation={annotation}
          // The picker reads the field by its dotted path (a `ref` inside an object).
          field={{ ...field, key: pathText(path) }}
          // The picker returns the focus to the field on close (while it is open, the field is
          // inert).
          returnFocus={() => button.current}
          onClose={() => setPicking(false)}
          onPick={(picked, andGo) => {
            setPicking(false);
            actions.setFieldValue(annotation.id, path, { ...picked.ref });
            if (andGo) followRef(picked.annotation);
          }}
        />
      )}
    </div>
  );
}
