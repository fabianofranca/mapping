import { useId, useRef, useState } from 'preact/hooks';
import { t } from '../i18n';
import {
  ancestorsOf,
  natureOf,
  canDeleteMarking,
  canEditMarkingGeometry,
  placedByLayout,
  siblingPosition,
  type Marking,
  type Project,
  type ProjectContainer,
  type Rect,
} from '../model';
import type { ActionResult } from '../store/history';
import type { AnnotationLocation } from '../store/ui';
import { AnnotationsPanel } from './AnnotationsPanel';
import { ArrivalNotice } from './ArrivalNotice';
import { auditFindingKey, auditFindingText } from './accessibilityText';
import { ArrowLinksSection } from './ArrowLinksSection';
import { SHORTCUT_LABELS } from '../app/shortcuts';
import { Button, Choice, HelpTip, IconButton, TextField } from './controls';
import { ThreadsSection } from './comments/ThreadsSection';
import { CopyButtons } from './CopyActions';
import { drawnValue, OnlyChanged, useDetailsExtension } from './DetailsExtension';
import { AuthorshipLine } from './AuthorshipLine';
import { DetailsIdentity } from './DetailsIdentity';
import { Section } from './DetailsSection';
import { canFitMarking, fitMarking } from './fit';
import { useEditor } from './EditorContext';
import { Notice } from './Notice';
import { keepFocusAfterAction } from './focus';
import { imageLabel, markingErrorMessage, markingLabel } from './labels';
import { MarkingAnchorSection } from './MarkingAnchorSection';
import { MarkingChildLayoutSection } from './MarkingChildLayoutSection';
import { MarkingPicker } from './MarkingPicker';
import { editOnlyTitle } from './editOnly';
import { MovePageControl } from './MovePageControl';
import { PerspectivesSection, usePrincipalOnly } from './PerspectivesSection';
import { Property, PropertyGrid } from './PropertyGrid';

interface MarkingPanelProps {
  readonly project: Project;
  readonly marking: Marking;
  /** Container of the marking; `null` for a canvas marking (v13). */
  readonly image: ProjectContainer | null;
  readonly readOnly: boolean;
  /** View: the structural controls are disabled (stage #3181). */
  readonly editOnly?: boolean;
  readonly onDelete: (marking: Marking) => void;
  readonly onGoToAnnotation: (annotation: AnnotationLocation) => void;
  /** Opens Settings (the notice about a thread without an identity leads there). */
  readonly onOpenSettings?: () => void;
}

/** Summary of the collapsed Marking section: "X 112 · Y 236 · 346 × 84 px". */
export function rectSummary(rect: Rect): string {
  return t('marking.rectSummary', {
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
  });
}

/**
 * Marking details: identity, Marking section (name, parent, position and size),
 * review, annotations per layer and deletion.
 */
export function MarkingPanel({
  project,
  marking,
  image,
  readOnly,
  editOnly = false,
  onDelete,
  onGoToAnnotation,
  onOpenSettings,
}: MarkingPanelProps) {
  // Edit-only controls: blocked by a locked project and by View.
  const structural = readOnly || editOnly;
  const viewHint = editOnlyTitle(editOnly, readOnly);
  const editor = useEditor();
  const { actions, ui, derived } = editor;
  const ext = useDetailsExtension();
  // The Editor recreates the panel (via `key`) when the marking changes, which clears the error.
  const [error, setError] = useState<string | null>(null);
  const nameId = useId();
  // "Link to…": the marking picker; choosing creates the arrow and selects it.
  const [linking, setLinking] = useState(false);
  const linkButton = useRef<HTMLButtonElement>(null);

  const report = (result: ActionResult): boolean => {
    setError(result.ok ? null : markingErrorMessage(result.error));
    return result.ok;
  };

  const commitRect = (key: keyof Rect, text: string): boolean => {
    const value = Number(text.trim());
    if (text.trim() === '' || !Number.isInteger(value)) {
      setError(markingErrorMessage('rect-not-integer'));
      return false;
    }
    // Out of bounds, the value is clamped to the limit; the field shows the saved value.
    report(actions.adjustMarkingRect(marking.id, key, value));
    return false;
  };

  // Lock: its own or inherited from an ancestor (locked descendants block nothing).
  const ancestors = ancestorsOf(project, marking.id);
  const lockedAncestor = ancestors.find((a) => a.locked) ?? null;
  const geometryEditable = canEditMarkingGeometry(project, marking.id);
  const deletable = canDeleteMarking(project, marking.id);
  const lockNotice = marking.locked
    ? t('lock.markingNotice')
    : lockedAncestor
      ? t('lock.inheritedNotice', { parent: markingLabel(project, lockedAncestor) })
      : null;

  // A materialized marking is always the size of its materialization (decision 19 of #3136): Width and Height edit
  // the number field their axis reads, and are read-only on an axis without one; X and Y are the layout's for a child
  // of a slot that arranges. An observation marking (no entry in `resizableAxes`) edits every value.
  const axes = derived.resizableAxes.value.get(marking.id);
  const layoutPlaced = placedByLayout(project, derived.catalog.value, marking.id);
  const fixedHint = (key: keyof Rect): string | undefined => {
    if (key === 'x' || key === 'y')
      return layoutPlaced ? t('marking.placedByLayoutHint') : undefined;
    return axes !== undefined && axes[key] !== true
      ? t('marking.sizeFromComponentHint')
      : undefined;
  };

  const rectField = (key: keyof Rect, short: string, label: string) => {
    const hint = fixedHint(key);
    return (
      <label class="props-pair-item" title={hint ?? viewHint ?? label}>
        <span class="props-pair-label" aria-hidden="true">
          {short}
        </span>
        <TextField
          size="sm"
          type="number"
          inputMode="numeric"
          step={1}
          {...(image ? { min: 0 } : {})}
          aria-label={label}
          disabled={structural || !geometryEditable || hint !== undefined}
          value={String(marking.rect[key])}
          onCommit={(text) => commitRect(key, text)}
        />
      </label>
    );
  };

  const containerName = image ? imageLabel(image) : t('canvas.name');
  const identity = ext?.identity(marking.id) ?? null;
  const order = siblingPosition(project, marking.id);
  const fittable = canFitMarking(editor, marking.id);
  const fitBlocked = usePrincipalOnly('fit');
  const deleteBlocked = usePrincipalOnly('delete', [marking.id]);
  // Position and size are a single change (`rect`): with a marker, the two rows become
  // one, with a two-line label and a bracket (HANDOFF-REVIEW-DETAILS 2.2).
  const spaceHint = t(image ? 'marking.pixelsHint' : 'marking.canvasUnitsHint');
  const rectMark =
    ext?.mark(marking.id, 'rect') || ext?.mark(marking.id, 'space') || null;
  const rectBelow = ext?.below(marking.id, 'rect') ?? ext?.below(marking.id, 'space');
  const position = (
    <div class="props-pair">
      {rectField('x', t('marking.x'), t('marking.x'))}
      {rectField('y', t('marking.y'), t('marking.y'))}
    </div>
  );
  const size = (
    <div class="props-pair">
      {rectField('width', t('marking.widthShort'), t('marking.width'))}
      {rectField('height', t('marking.heightShort'), t('marking.height'))}
    </div>
  );
  const materialized = natureOf(project, marking.id) === 'materialized';
  const where = [
    containerName,
    ...[...ancestors].reverse().map((m) => markingLabel(project, m)),
  ].join(t('marking.pathSeparator'));

  const markingSection = (
    <Section
      section={{ kind: materialized ? 'materializedMarking' : 'marking' }}
      title={t('marking.section')}
      summary={rectSummary(marking.rect)}
    >
      <PropertyGrid>
        <OnlyChanged entityId={marking.id} fields={['name']}>
          <Property
            label={t('marking.name')}
            for={nameId}
            mark={ext?.mark(marking.id, 'name')}
            below={ext?.below(marking.id, 'name')}
          >
            {drawnValue(
              ext,
              marking.id,
              'name',
              <TextField
                id={nameId}
                size="sm"
                value={marking.name ?? ''}
                placeholder={t('marking.namePlaceholder')}
                disabled={readOnly}
                onCommit={(text) => {
                  // Surrounding spaces do not count as a change.
                  if ((text.trim() || null) === marking.name) return false;
                  return report(actions.renameMarking(marking.id, text));
                }}
              />,
            )}
          </Property>
        </OnlyChanged>
        {/* Any marking can become floating: leaves the container, moves to the canvas (decision 10). */}
        <OnlyChanged entityId={marking.id} fields={['floating']}>
          <Property
            label={t('marking.floating')}
            hint={
              marking.decorative
                ? t('marking.floatingDisabledHint')
                : t('marking.floatingHint')
            }
            mark={ext?.mark(marking.id, 'floating')}
            below={ext?.below(marking.id, 'floating')}
          >
            {drawnValue(
              ext,
              marking.id,
              'floating',
              <Choice
                checked={marking.floating}
                label={t('marking.floating')}
                disabled={structural || marking.decorative}
                onChange={(e) =>
                  report(actions.setMarkingFloating(marking.id, e.currentTarget.checked))
                }
              />,
            )}
          </Property>
        </OnlyChanged>
        {/* A decorative marking is a child like any other and never a parent (stage #2826). */}
        <OnlyChanged entityId={marking.id} fields={['decorative']}>
          <Property
            label={t('marking.decorative')}
            hint={
              marking.floating
                ? t('marking.decorativeDisabledHint')
                : t('marking.decorativeHint')
            }
            mark={ext?.mark(marking.id, 'decorative')}
            below={ext?.below(marking.id, 'decorative')}
          >
            {drawnValue(
              ext,
              marking.id,
              'decorative',
              <Choice
                checked={marking.decorative}
                label={t('marking.decorative')}
                disabled={structural || marking.floating}
                onChange={(e) =>
                  report(
                    actions.setMarkingDecorative(marking.id, e.currentTarget.checked),
                  )
                }
              />,
            )}
          </Property>
        </OnlyChanged>
        <OnlyChanged entityId={marking.id} fields={['position']}>
          <Property label={t('marking.order')} hint={t('marking.orderHint')}>
            <div class="order-field">
              <span class="props-text order-field-value">
                {t('marking.orderValue', { index: order.index + 1, count: order.count })}
              </span>
              <IconButton
                icon="arrowDown"
                size="sm"
                label={t('marking.orderBack')}
                disabled={structural || order.index <= 0}
                onClick={() => {
                  keepFocusAfterAction();
                  report(actions.reorderMarking(marking.id, order.index - 1));
                }}
              />
              <IconButton
                icon="arrowUp"
                size="sm"
                label={t('marking.orderFront')}
                disabled={structural || order.index >= order.count - 1}
                onClick={() => {
                  keepFocusAfterAction();
                  report(actions.reorderMarking(marking.id, order.index + 1));
                }}
              />
            </div>
          </Property>
        </OnlyChanged>
        <OnlyChanged entityId={marking.id} fields={['rect', 'space']}>
          {rectMark ? (
            <Property
              label={
                <span class="props-label-rect">
                  <span>{t('marking.position')}</span>
                  <span>{t('marking.size')}</span>
                </span>
              }
              hint={spaceHint}
              hintName={`${t('marking.position')} / ${t('marking.size')}`}
              mark={<span class="props-rect-bracket">{rectMark}</span>}
              below={rectBelow}
            >
              {ext?.value(marking.id, 'rect') ?? ext?.value(marking.id, 'space') ?? (
                <>
                  {position}
                  {size}
                </>
              )}
            </Property>
          ) : (
            <>
              <Property label={t('marking.position')} hint={spaceHint}>
                {position}
              </Property>
              <Property label={t('marking.size')} hint={spaceHint}>
                {size}
              </Property>
            </>
          )}
        </OnlyChanged>
      </PropertyGrid>
    </Section>
  );
  const errorNotice = error && (
    <p class="field-error" role="alert">
      {error}
    </p>
  );
  const anchorSection = (
    <MarkingAnchorSection
      project={project}
      marking={marking}
      readOnly={structural}
      sectionKind={materialized ? 'materializedAnchor' : 'anchor'}
    />
  );
  const childLayoutSection = (
    <MarkingChildLayoutSection
      key={marking.id}
      project={project}
      marking={marking}
      readOnly={structural}
    />
  );
  const annotationsPanel = (
    <AnnotationsPanel
      project={project}
      marking={marking}
      readOnly={readOnly}
      onGoToAnnotation={onGoToAnnotation}
      focusAnnotation={ui.focusAnnotation.value}
      onFocusDone={() => (ui.focusAnnotation.value = null)}
    />
  );

  return (
    <div class="panel-details">
      <DetailsIdentity
        icon="marking"
        name={markingLabel(project, marking)}
        sub={t('marking.inImage', { file: where })}
        id={marking.id}
        flags={identity?.flags}
        struck={identity?.struck}
        actions={
          <>
            <CopyButtons target={{ kind: 'm', id: marking.id }} />
            <span class="identity-lock">
              {lockNotice && <HelpTip name={t('lock.helpName')} text={lockNotice} />}
              <IconButton
                icon={marking.locked ? 'lock' : 'unlock'}
                label={t('lock.markingLock')}
                shortcut={SHORTCUT_LABELS.toggleLock}
                pressed={marking.locked}
                disabled={structural}
                onClick={() =>
                  report(actions.setMarkingLocked(marking.id, !marking.locked))
                }
              />
            </span>
          </>
        }
      />

      <AuthorshipLine created={marking.created} edited={marking.edited} />

      {ext?.header(marking.id)}

      <ArrivalNotice itemId={marking.id} />

      {(derived.auditFindings.value.get(marking.id) ?? []).map((finding) => (
        <Notice key={auditFindingKey(finding)} tone="warning" size="sm">
          {auditFindingText(project, finding)}
        </Notice>
      ))}

      {marking.needsReview && (
        <div class="notice" role="status">
          <strong>⚠ {t('marking.needsReview')}</strong>
          <p>{t('marking.reviewMessage')}</p>
          <Button
            variant="primary"
            disabled={readOnly}
            onClick={() => report(actions.confirmMarkingReview(marking.id))}
          >
            {t('marking.confirmReview')}
          </Button>
        </div>
      )}

      {!materialized && markingSection}

      {materialized ? (
        <>
          {annotationsPanel}
          {markingSection}
          {errorNotice}
          {anchorSection}
          {childLayoutSection}
        </>
      ) : (
        <>
          {errorNotice}
          {anchorSection}
          {annotationsPanel}
        </>
      )}

      <ThreadsSection
        itemId={marking.id}
        anchor={{ kind: 'marking', id: marking.id }}
        onOpenSettings={onOpenSettings}
      />

      <ArrowLinksSection project={project} marking={marking} />

      <PerspectivesSection itemId={marking.id} readOnly={structural} />
      <MovePageControl itemId={marking.id} readOnly={structural} />

      {ext?.others(marking.id)}

      <div class="row">
        {fittable && (
          <IconButton
            icon="fit-layout"
            label={t('fit.action')}
            text={t('fit.action')}
            tooltip={viewHint ?? t(fitBlocked ? 'perspective.principalOnly' : 'fit.hint')}
            disabled={structural || fitBlocked}
            onClick={() => {
              // The button leaves with the item it fixes: keep focus in the panel.
              keepFocusAfterAction();
              fitMarking(editor, marking.id);
            }}
          />
        )}
        <Button
          buttonRef={linkButton}
          title={viewHint ?? t('arrow.linkToHint')}
          disabled={structural}
          onClick={() => setLinking(true)}
        >
          {t('arrow.linkTo')}
        </Button>
        <Button
          variant="danger"
          disabled={structural || !deletable || deleteBlocked}
          title={
            viewHint ??
            (deleteBlocked
              ? t('perspective.principalOnly')
              : deletable
                ? undefined
                : t('lock.deleteBlocked'))
          }
          onClick={() => onDelete(marking)}
        >
          {t('marking.delete')}
        </Button>
      </div>

      {linking && (
        <MarkingPicker
          project={project}
          source={marking}
          returnFocus={() => linkButton.current}
          onClose={() => setLinking(false)}
          onPick={(target) => {
            setLinking(false);
            const result = actions.addArrow(marking.id, target.id);
            if (result.ok) ui.selection.value = { kind: 'arrow', id: result.value };
            else report(result);
          }}
        />
      )}
    </div>
  );
}
