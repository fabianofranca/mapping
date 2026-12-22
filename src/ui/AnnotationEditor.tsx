import type { DisplayFieldLike, DisplayItem } from '../model/specFieldDisplay';
import { Fragment, type ComponentProps } from 'preact';
import { useEffect, useId, useState } from 'preact/hooks';
import { t } from '../i18n';
import {
  annotationDeletionImpact,
  projectIndex,
  rawValueLines,
  refsBrokenBy,
  removeEntry,
  typeOfAnnotation,
  validAnnotationOwners,
  type Annotation,
  type ChildType,
  type Layer,
  type Project,
} from '../model';
import { pathText, toPath } from '../model/objectPath';
import { styleOf } from '../model/styleResolve';
import {
  annotationSizeFields,
  detailsFieldDisplay,
  hiddenSizeFields,
  onlyFields,
} from './detailsFields';
import {
  expandSections,
  isSectionCollapsed,
  toggleSection,
  type AnnotationLocation,
} from '../store/ui';
import { IssueBadge } from './AnnotationSummary';
import { CodeDefinitions } from './CodeDefinitions';
import { CommitInput } from './CommitInput';
import { CopyButtons, ItemMenu } from './CopyActions';
import {
  drawnValue,
  hasContent,
  OnlyChanged,
  useChangedOnly,
  useDetailsExtension,
} from './DetailsExtension';
import { useSplitHeader } from './useSplitHeader';
import { Dialog } from './Dialog';
import { LinkedRow } from './LinkedAnnotations';
import { ReferencedByRow } from './ReferencedBy';
import { OwnerRoleField } from './OwnerRoleField';
import { useEditor } from './EditorContext';
import { Button, HelpTip, IconButton, Select } from './controls';
import { FieldDisplayItems, HiddenFieldsLine } from './FieldGroups';
import { KeyValueGrid } from './KeyValueGrid';
import { annotationLabel } from './labels';
import { Property, PropertyGrid } from './PropertyGrid';
import { StyleField } from './StyleField';
import { TypedField } from './TypedFields';
import {
  annotationDisplayName,
  annotationSummary,
  issueReason,
  labelTexts,
} from './typedText';
import { useIssuesOf } from './useIssues';

interface AnnotationEditorProps {
  readonly project: Project;
  readonly annotation: Annotation;
  readonly onGoToAnnotation: (annotation: AnnotationLocation) => void;
  readonly readOnly: boolean;
}

/** Confirmation of a deletion that breaks references (annotation or tuple). */
type PendingDelete =
  | { readonly kind: 'annotation'; readonly brokenRefs: number; readonly linked: number }
  | {
      readonly kind: 'entry';
      readonly entryId: string;
      readonly key: string;
      readonly brokenRefs: number;
    };

/**
 * A "go to" link to a field inside a collapsed group (or a collapsed object section: the focus key of a subfield is its
 * dotted path) opens them, so the field is in the DOM.
 */
function useExpandFocusedGroup(project: Project, annotation: Annotation): void {
  const { ui } = useEditor();
  const focusedField =
    ui.focusAnnotation.value === annotation.id ? ui.focusField.value : null;
  const resolved = typeOfAnnotation(project, annotation);
  const path = focusedField === null ? [] : toPath(focusedField);
  const group = resolved?.type.fields.find((f) => f.key === path[0])?.group;
  const base = resolved ? `${resolved.spec.id}/${resolved.type.id}` : null;
  // The sections above the field: its group and every object it is inside of.
  const sectionIds =
    base === null
      ? []
      : [
          ...(group === undefined ? [] : [`${base}/${group}`]),
          ...path
            .slice(0, -1)
            .map((_, i) => `${base}/object:${pathText(path.slice(0, i + 1))}`),
        ];
  const sectionsKey = sectionIds.join('\n');
  useEffect(() => {
    if (sectionsKey === '') return;
    expandSections(
      ui,
      sectionsKey.split('\n').map((id) => ({ kind: 'fieldGroup', id }) as const),
    );
  }, [ui, sectionsKey, focusedField]);
}

/** "Only changed" in a review keeps the changed fields and drops the hidden-fields line. */
function reviewFieldItems<F extends DisplayFieldLike>(
  items: readonly DisplayItem<F>[],
  hiddenCount: number,
  only: ReturnType<typeof useChangedOnly>,
  annotationId: string,
) {
  if (!only.on) return { items, hiddenCount };
  return {
    items: onlyFields(items, (f: F & { key: string }) =>
      only.field(annotationId, `values.${f.key}`),
    ),
    hiddenCount: 0,
  };
}

/** Fields of the typed annotation; nonexistent type: read-only values and "Convert". */
function TypedBody({
  project,
  annotation,
  readOnly,
  onGoToAnnotation,
}: {
  readonly project: Project;
  readonly annotation: Annotation;
  readonly readOnly: boolean;
  readonly onGoToAnnotation: (annotation: AnnotationLocation) => void;
}) {
  const { actions, review, ui, configureStyles: request, derived } = useEditor();
  // "Configure styles…" of the Style row opens the configuration window on the annotation's type (stage #4147, TS8).
  const configureStyles = () => {
    request.value = annotation.type;
  };
  const ext = useDetailsExtension();
  const only = useChangedOnly();
  const issues = useIssuesOf(annotation.id);
  // "Show" lists every hidden field until the selection changes (local state, per annotation).
  // The id it applies to is kept, so a new selection never renders one frame with it on.
  const [showAllFor, setShowAllFor] = useState<string | null>(null);
  const showAll = showAllFor === annotation.id;
  const resolved = typeOfAnnotation(project, annotation);
  useExpandFocusedGroup(project, annotation);
  // The fields resolve references on every page (stage #883, CL1): a target on another page is
  // not broken. Only when `project` is the one in view (a given project stays as it is).
  const across = review.derived.shownAcrossPages.value;
  const fieldProject =
    across && project === review.derived.shownProject.value ? across : project;
  if (!resolved) {
    return (
      <>
        <p class="notice">
          {t('typed.unknownType', { type: annotation.type?.typeId ?? '' })}
        </p>
        <ul class="raw-values">
          {rawValueLines(annotation).map((line) => (
            <li key={line.key}>
              <strong>{line.key}:</strong> {line.text}
            </li>
          ))}
        </ul>
        <div class="row">
          <Button
            disabled={readOnly}
            onClick={() => actions.convertAnnotationToFree(annotation.id, labelTexts())}
          >
            {t('typed.convertToFree')}
          </Button>
        </div>
      </>
    );
  }
  const ctx = { project: fieldProject, annotation, readOnly, onGoToAnnotation };
  const { type } = resolved;
  // A hidden field still shows with a pending item of its own (a `table` field also with one on
  // a row, #3086; an `object` field also with one on a subfield), a review mark or text below it.
  const keep = new Set(
    type.fields
      .filter(
        (f) =>
          issues.some((i) => i.key === f.key || i.key?.startsWith(`${f.key}.`)) ||
          hasContent(ext?.mark(annotation.id, `values.${f.key}`)) ||
          hasContent(ext?.below(annotation.id, `values.${f.key}`)),
      )
      .map((f) => f.key),
  );
  // A size field the component's `sizing` reads is edited in Marking › Size, not listed (decision 10 of #5100); a `$style`
  // condition reads whether the annotation has a project style (decision 4).
  const sizeFields = hiddenSizeFields(
    annotationSizeFields(project, derived.catalog.value, annotation, type),
    keep,
  );
  const hasStyle = styleOf(project, annotation) !== undefined;
  const values = annotation.values ?? {};
  const base = detailsFieldDisplay(type, values, keep, hasStyle, sizeFields);
  const display = showAll
    ? detailsFieldDisplay(
        type,
        values,
        new Set(type.fields.map((f) => f.key)),
        hasStyle,
        sizeFields,
      )
    : base;
  // "Only changed" (stage #5229, RV4, D5): in a review, only the fields with a change; the hidden line goes too.
  const { items, hiddenCount } = reviewFieldItems(
    display.items,
    base.hidden.length,
    only,
    annotation.id,
  );
  const groupSection = (groupId: string) =>
    ({ kind: 'fieldGroup', id: `${resolved.spec.id}/${type.id}/${groupId}` }) as const;
  return (
    <>
      <PropertyGrid>
        <OnlyChanged entityId={annotation.id} fields={['style']}>
          <StyleField
            project={project}
            annotation={annotation}
            readOnly={readOnly}
            onConfigure={configureStyles}
          />
        </OnlyChanged>
        <FieldDisplayItems
          items={items}
          isCollapsed={(id) => isSectionCollapsed(ui, groupSection(id))}
          onToggle={(id) => toggleSection(ui, groupSection(id))}
          renderField={(field) => <TypedField key={field.key} field={field} {...ctx} />}
        />
        {hiddenCount > 0 && (
          <HiddenFieldsLine
            count={hiddenCount}
            shown={showAll}
            onToggle={() =>
              setShowAllFor((id) => (id === annotation.id ? null : annotation.id))
            }
          />
        )}
        <OnlyChanged entityId={annotation.id} fields={['']}>
          <CodeDefinitions
            project={project}
            specId={resolved.spec.id}
            type={resolved.type}
            values={annotation.values}
          />
        </OnlyChanged>
      </PropertyGrid>
    </>
  );
}

/** The fields of the header have no row below them: what a merge conflict needs there goes here. */
function HeaderRows({ annotationId }: { readonly annotationId: string }) {
  const ext = useDetailsExtension();
  if (!ext) return null;
  return (
    <>
      {['name', 'type', 'layerId', 'markingId'].map((field) => (
        <Fragment key={field}>{ext.row(annotationId, field)}</Fragment>
      ))}
    </>
  );
}

/** The role field; a merge conflict on it shows the value that will be used in its place (decision 67). */
function RoleRow(props: ComponentProps<typeof OwnerRoleField>) {
  const ext = useDetailsExtension();
  const id = props.annotation.id;
  const value = ext?.value(id, 'parentRole');
  if (!ext || !value) return <OwnerRoleField {...props} />;
  return (
    <Property
      label={t('typed.roleDefaultLabel')}
      mark={ext.mark(id, 'parentRole')}
      below={ext.below(id, 'parentRole')}
    >
      {value}
    </Property>
  );
}

/**
 * An annotation inside the LayerGroup: collapsible header (type, label or name,
 * delete) and the body, free (KeyValueGrid) or typed (fields in the
 * properties grid), with inheritance, owner and linked ones.
 */
export function AnnotationEditor({
  project,
  annotation,
  onGoToAnnotation,
  readOnly,
}: AnnotationEditorProps) {
  const { actions, ui } = useEditor();
  const ext = useDetailsExtension();
  const only = useChangedOnly();
  const ownerId = useId();
  const header = useSplitHeader();
  const [pending, setPending] = useState<PendingDelete | null>(null);
  const typed = annotation.type !== null;
  const resolved = typeOfAnnotation(project, annotation);
  const section = { kind: 'annotation', id: annotation.id } as const;
  const collapsed = isSectionCollapsed(ui, section);
  const index = projectIndex(project);

  const layerOf = (id: string): Layer | undefined => index.layers.get(id);
  const owner = annotation.parentAnnotationId
    ? index.annotations.get(annotation.parentAnnotationId)
    : undefined;
  const ownerRequired = resolved?.type.requiresOwner === true;
  const owners = validAnnotationOwners(project, annotation.id);
  /** No owner and nobody who could be one: the list would only have "None". */
  const noOwnerOptions = owners.length === 0 && annotation.parentAnnotationId === null;
  const name = (a: Annotation) => annotationDisplayName(project, a);
  // A stored owner that stopped being valid stays in the select (like the drawing mode of the
  // container): the person sees the real value and can change it.
  const storedOwnerInvalid =
    annotation.parentAnnotationId !== null &&
    !owners.some((a) => a.id === annotation.parentAnnotationId);
  const ownerIssue = useIssuesOf(annotation.id).find(
    (i) => i.code === 'missing-owner' || i.code === 'owner-not-allowed',
  );
  // The whole chosen value: the narrow column cuts the text, and the candidates start the same.
  const ownerTitle = owner
    ? t('annotation.ownerOption', {
        layer: layerOf(owner.layerId)?.name ?? '',
        name: name(owner),
      })
    : undefined;
  const ownerMark = ext?.mark(annotation.id, 'parentAnnotationId');
  const ownerBelow = ext?.below(annotation.id, 'parentAnnotationId');
  /** The field only appears when it has something to offer or to explain. */
  const showOwner =
    owners.length > 0 ||
    annotation.parentAnnotationId !== null ||
    ownerRequired ||
    ownerIssue !== undefined ||
    hasContent(ownerMark) ||
    hasContent(ownerBelow) ||
    hasContent(ext?.mark(annotation.id, 'parentRole')) ||
    hasContent(ext?.below(annotation.id, 'parentRole'));

  const requestDelete = () => {
    const impact = annotationDeletionImpact(project, annotation.id);
    if (impact.brokenRefs > 0) {
      setPending({
        kind: 'annotation',
        brokenRefs: impact.brokenRefs,
        linked: impact.annotations - 1,
      });
    } else {
      actions.removeAnnotation(annotation.id);
    }
  };

  const requestRemoveEntry = (entryId: string) => {
    const brokenRefs = refsBrokenBy(project, (p) =>
      removeEntry(p, annotation.id, entryId),
    );
    if (brokenRefs > 0) {
      const key = annotation.entries.find((e) => e.id === entryId)?.key ?? '';
      setPending({ kind: 'entry', entryId, key, brokenRefs });
    } else {
      actions.removeEntry(annotation.id, entryId);
    }
  };

  const confirmDelete = () => {
    if (!pending) return;
    setPending(null);
    if (pending.kind === 'annotation') actions.removeAnnotation(annotation.id);
    else actions.removeEntry(annotation.id, pending.entryId);
  };

  const addChild = (child: ChildType, roleId: string | null) => {
    if (!child.layer) return;
    const result = actions.addTypedAnnotation(
      annotation.markingId,
      child.layer.id,
      child.type,
      annotation.id,
      roleId,
    );
    if (!result.ok) return;
    onGoToAnnotation({
      id: result.value,
      markingId: annotation.markingId,
      layerId: child.layer.id,
    });
  };

  return (
    <div
      class={typed ? 'annotation annotation-typed' : 'annotation'}
      data-annotation={annotation.id}
    >
      <div
        ref={header.ref}
        class={header.split ? 'annotation-header is-split' : 'annotation-header'}
      >
        <IconButton
          icon={collapsed ? 'chevronRight' : 'chevronDown'}
          label={t(collapsed ? 'annotation.expand' : 'annotation.collapse', {
            name: name(annotation),
          })}
          aria-expanded={!collapsed}
          onClick={() => toggleSection(ui, section)}
        />
        {ext?.mark(annotation.id, '')}
        {/* A conflicting type has its value box even while the annotation in view is free. */}
        {drawnValue(
          ext,
          annotation.id,
          'type',
          typed && (
            <span class="type">{resolved?.type.name ?? annotation.type?.typeId}</span>
          ),
        )}
        {resolved?.type.description && (
          <HelpTip name={resolved.type.name} text={resolved.type.description} />
        )}
        {ext?.mark(annotation.id, 'type')}
        <IssueBadge project={project} annotation={annotation} />
        {/* An empty instance label is no identity: it leaves with "Only changed" unless the name changed. */}
        {(annotation.name || only.field(annotation.id, 'name')) && (
          <>
            {drawnValue(
              ext,
              annotation.id,
              'name',
              <CommitInput
                class="input input-sm annotation-name"
                aria-label={typed ? t('typed.instanceName') : t('annotation.name')}
                placeholder={
                  typed
                    ? t('typed.instanceName')
                    : annotationLabel({ name: null, entries: annotation.entries })
                }
                value={annotation.name ?? ''}
                disabled={readOnly}
                onCommit={(text) => {
                  if ((text.trim() || null) === annotation.name) return false;
                  return actions.renameAnnotation(annotation.id, text).ok;
                }}
              />,
            )}
          </>
        )}
        {ext?.mark(annotation.id, 'name')}
        {ext?.value(annotation.id, 'layerId')}
        {ext?.mark(annotation.id, 'layerId')}
        {ext?.value(annotation.id, 'markingId')}
        {ext?.mark(annotation.id, 'markingId')}
        {ext?.decision(annotation.id)}
        <span class="annotation-header-actions">
          <CopyButtons target={{ kind: 'a', id: annotation.id }} />
          <ItemMenu target={{ kind: 'a', id: annotation.id }} name={name(annotation)} />
          <IconButton
            icon="trash"
            label={t('annotation.delete')}
            variant="danger"
            disabled={readOnly}
            onClick={requestDelete}
          />
        </span>
      </div>

      <HeaderRows annotationId={annotation.id} />

      {collapsed ? (
        <p class="annotation-summary">{annotationSummary(project, annotation)}</p>
      ) : (
        <>
          {owner && only.field(annotation.id, 'parentAnnotationId') && (
            <p class="annotation-linked muted">
              {t('annotation.linkedTo', { name: name(owner) })}
            </p>
          )}

          {typed ? (
            <TypedBody
              project={project}
              annotation={annotation}
              readOnly={readOnly}
              onGoToAnnotation={onGoToAnnotation}
            />
          ) : (
            <KeyValueGrid
              project={project}
              annotation={annotation}
              readOnly={readOnly}
              onGoToAnnotation={onGoToAnnotation}
              onRemoveEntry={requestRemoveEntry}
            />
          )}

          {showOwner && only.field(annotation.id, 'parentAnnotationId', 'parentRole') && (
            <PropertyGrid>
              <OnlyChanged entityId={annotation.id} fields={['parentAnnotationId']}>
                <Property
                  label={t('annotation.owner')}
                  for={ownerId}
                  focusKey="owner"
                  hint={t('annotation.ownerHelp')}
                  mark={ownerMark}
                  below={ownerBelow}
                  status={noOwnerOptions ? t('annotation.ownerEmpty') : null}
                  issue={ownerIssue ? issueReason(project, annotation, ownerIssue) : null}
                >
                  {drawnValue(
                    ext,
                    annotation.id,
                    'parentAnnotationId',
                    <Select
                      id={ownerId}
                      size="sm"
                      title={ownerTitle}
                      invalid={ownerIssue !== undefined}
                      value={annotation.parentAnnotationId ?? ''}
                      disabled={readOnly || noOwnerOptions}
                      onChange={(e) => {
                        const value = e.currentTarget.value;
                        actions.setAnnotationParent(
                          annotation.id,
                          value === '' ? null : value,
                        );
                      }}
                    >
                      {(!ownerRequired || annotation.parentAnnotationId === null) && (
                        <option value="">{t('annotation.noOwner')}</option>
                      )}
                      {owners.map((a) => (
                        <option key={a.id} value={a.id}>
                          {t('annotation.ownerOption', {
                            layer: layerOf(a.layerId)?.name ?? '',
                            name: name(a),
                          })}
                        </option>
                      ))}
                      {storedOwnerInvalid && (
                        <option value={annotation.parentAnnotationId ?? ''}>
                          {t('annotation.ownerOptionInvalid', {
                            layer: owner ? (layerOf(owner.layerId)?.name ?? '') : '',
                            name: owner
                              ? name(owner)
                              : (annotation.parentAnnotationId ?? ''),
                          })}
                        </option>
                      )}
                    </Select>,
                  )}
                </Property>
              </OnlyChanged>
              <OnlyChanged entityId={annotation.id} fields={['parentRole']}>
                <RoleRow
                  project={project}
                  annotation={annotation}
                  owner={owner}
                  readOnly={readOnly}
                />
              </OnlyChanged>
            </PropertyGrid>
          )}

          <OnlyChanged entityId={annotation.id} fields={['']}>
            <LinkedRow
              project={project}
              annotation={annotation}
              readOnly={readOnly}
              onGoToAnnotation={onGoToAnnotation}
              onAddChild={addChild}
            />
            <ReferencedByRow
              project={project}
              annotation={annotation}
              onGoToAnnotation={onGoToAnnotation}
            />
          </OnlyChanged>
        </>
      )}

      {pending && (
        <Dialog
          title={t('ref.deleteTitle')}
          alert
          onCancel={() => setPending(null)}
          actions={
            <>
              <Button onClick={() => setPending(null)}>{t('common.cancel')}</Button>
              <Button variant="danger" onClick={confirmDelete}>
                {t('common.delete')}
              </Button>
            </>
          }
        >
          {pending.kind === 'annotation' ? (
            <>
              <p>
                {t('ref.deleteAnnotation', {
                  name: name(annotation),
                  count: pending.brokenRefs,
                })}
              </p>
              {pending.linked > 0 && (
                <p>{t('ref.deleteLinked', { count: pending.linked })}</p>
              )}
            </>
          ) : (
            <p>
              {t('ref.deleteEntry', { name: pending.key, count: pending.brokenRefs })}
            </p>
          )}
        </Dialog>
      )}
    </div>
  );
}
