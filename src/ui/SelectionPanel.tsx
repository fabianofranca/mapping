import { editOnlyTitle } from './editOnly';
import { useId, useState } from 'preact/hooks';
import { SHORTCUT_LABELS } from '../app/shortcuts';
import { t } from '../i18n';
import {
  canDeleteImage,
  isBackgroundToken,
  projectIndex,
  type BackgroundContainerChanges,
  type Project,
  type ProjectContainer,
} from '../model';
import { containerErrorMessage, imageLabel, markingLabel } from './labels';
import { parseContainerColor, parseContainerSide } from './containerForm';
import type { DisplayImage } from '../store/displayImages';
import { useEditor } from './EditorContext';
import { Button, HelpTip, IconButton, TextField } from './controls';
import { CopyButtons } from './CopyActions';
import {
  drawnValue,
  OnlyChanged,
  useChangedOnly,
  useDetailsExtension,
} from './DetailsExtension';
import { DetailsIdentity } from './DetailsIdentity';
import { ThreadsSection } from './comments/ThreadsSection';
import { ArrivalNotice } from './ArrivalNotice';
import { MovePageControl } from './MovePageControl';
import { PerspectivesSection, usePrincipalOnly } from './PerspectivesSection';
import { Section } from './DetailsSection';
import { Icon } from './icons';
import { ContainerClassField } from './ContainerClassField';
import { ContainerDensityField } from './ContainerDensityField';
import { ContainerDirectionField } from './ContainerDirectionField';
import { ContainerMirrorSection } from './ContainerMirrorSection';
import { ContainerDesignSection } from './ContainerDesignSection';
import { ContainerVariantsSection } from './ContainerVariantsSection';
import { ContainerDrawingModeField } from './ContainerDrawingModeField';
import { ContainerBackgroundToken } from './ContainerBackgroundToken';
import { MarkingColorField } from './MarkingColorField';
import { Property, PropertyGrid } from './PropertyGrid';

interface SelectionPanelProps {
  readonly image: ProjectContainer | null;
  /**
   * Project the image came from (its markings, the lock). Default: the project in view
   * (`review.derived.shownProject`, which outside the review is the committed one).
   */
  readonly project?: Project | null;
  readonly display: DisplayImage<unknown> | undefined;
  readonly readOnly: boolean;
  /** View: the structural controls are disabled (stage #3181). */
  readonly editOnly?: boolean;
  readonly busy: boolean;
  readonly onReplace: (image: ProjectContainer) => void;
  readonly onDelete: (image: ProjectContainer) => void;
  /** Opens Settings (the warning about a thread without identity leads there). */
  readonly onOpenSettings?: () => void;
}

/** Details of the selected image (or the empty state, with no selection). */
export function SelectionPanel({
  image,
  project: given,
  display,
  readOnly,
  editOnly = false,
  busy,
  onReplace,
  onDelete,
  onOpenSettings,
}: SelectionPanelProps) {
  const { actions, review } = useEditor();
  const shown = review.derived.shownProject.value;
  const project = given === undefined ? shown : given;
  // A mirror and its original may be on different pages: the project in view is cut to the open one.
  const across = review.derived.shownAcrossPages.value;
  const mirrorProject = across && project === shown ? across : project;
  const ext = useDetailsExtension();
  const deleteBlocked = usePrincipalOnly('delete', image ? [image.id] : []);
  const nameId = useId();
  const widthId = useId();
  const heightId = useId();
  const backgroundId = useId();
  if (!image) {
    return (
      <div class="details-empty">
        <Icon name="info" />
        <strong>{t('panel.nothingSelected')}</strong>
        <span>{t('panel.empty')}</span>
      </div>
    );
  }
  const bare = image.file === null;
  const missing = !bare && display?.status === 'missing';
  const broken = missing || (!bare && display?.status === 'error');
  // The name is content; everything else here is structure, which View blocks.
  const nameDisabled = readOnly || busy;
  const disabled = nameDisabled || editOnly;
  const viewHint = editOnlyTitle(editOnly, readOnly || busy);
  const structural = readOnly || editOnly;
  const dimensions = t('image.dimensions', { width: image.width, height: image.height });
  // Lock: the image's and its markings' ("lock all" becomes "unlock all").
  const own = project?.markings.filter((m) => m.containerId === image.id) ?? [];
  const allMarkingsLocked = own.length > 0 && own.every((m) => m.locked);
  const deletable = project ? canDeleteImage(project, image.id) : true;
  const identity = ext?.identity(image.id) ?? null;
  // Membership resolved by geometry (read only): the canvas marking that contains it.
  const parent =
    project && image.parentId !== null
      ? projectIndex(project).markings.get(image.parentId)
      : undefined;
  const parentName = parent && project ? markingLabel(project, parent) : null;

  return (
    <div class="panel-details">
      <DetailsIdentity
        icon="image"
        name={imageLabel(image)}
        sub={bare ? dimensions : `${image.file} · ${dimensions}`}
        id={image.id}
        flags={identity?.flags}
        struck={identity?.struck}
        actions={
          <>
            <CopyButtons target={{ kind: 'i', id: image.id }} />
            <span class="identity-lock">
              {image.locked && (
                <HelpTip name={t('lock.helpName')} text={t('lock.imageNotice')} />
              )}
              <IconButton
                icon={image.locked ? 'lock' : 'unlock'}
                label={t('lock.imageLock')}
                shortcut={SHORTCUT_LABELS.toggleLock}
                pressed={image.locked}
                disabled={structural}
                onClick={() => actions.setImageLocked(image.id, !image.locked)}
              />
            </span>
          </>
        }
      />
      {ext?.header(image.id)}
      <ArrivalNotice itemId={image.id} />
      {broken && (
        <div class="notice" role="status">
          <strong>{t(missing ? 'image.missingTitle' : 'canvas.imageError')}</strong>
          <p>
            {missing
              ? t('image.missingMessage', { file: image.file ?? '' })
              : t('image.errorMessage')}
          </p>
          <Button variant="primary" disabled={disabled} onClick={() => onReplace(image)}>
            {t(missing ? 'image.repoint' : 'image.replace')}
          </Button>
        </div>
      )}
      <Section
        section={{ kind: 'image' }}
        title={t('image.section')}
        summary={dimensions}
      >
        <PropertyGrid>
          <OnlyChanged entityId={image.id} fields={['name']}>
            <Property
              label={t('image.name')}
              for={nameId}
              mark={ext?.mark(image.id, 'name')}
              below={ext?.below(image.id, 'name')}
            >
              {drawnValue(
                ext,
                image.id,
                'name',
                <TextField
                  id={nameId}
                  size="sm"
                  value={image.name ?? ''}
                  placeholder={image.file ?? t('image.containerUntitled')}
                  disabled={nameDisabled}
                  onCommit={(text) => {
                    // Surrounding spaces do not count as a change.
                    if ((text.trim() || null) === image.name) return false;
                    return actions.renameContainer(image.id, text).ok;
                  }}
                />,
              )}
            </Property>
          </OnlyChanged>
          <OnlyChanged entityId={image.id} fields={['']}>
            <Property label={t('marking.parent')}>
              <span class="props-text">{parentName ?? t('marking.noParent')}</span>
            </Property>
          </OnlyChanged>
          <OnlyChanged entityId={image.id} fields={['file']}>
            {image.file !== null && (
              <Property
                label={t('image.file')}
                mark={ext?.mark(image.id, 'file')}
                below={ext?.below(image.id, 'file')}
              >
                {drawnValue(
                  ext,
                  image.id,
                  'file',
                  <code class="props-text">{image.file}</code>,
                )}
              </Property>
            )}
          </OnlyChanged>
          {image.file === null && image.background !== null ? (
            <ContainerFields
              key={image.id}
              image={image}
              ids={{ width: widthId, height: heightId, background: backgroundId }}
              disabled={disabled}
            />
          ) : (
            // A mirror has the original's size: nothing of its own to show (decision 13 of #5513).
            image.mirrorOf === undefined && (
              <OnlyChanged entityId={image.id} fields={['size']}>
                <Property label={t('image.size')}>
                  <span class="props-text">{dimensions}</span>
                </Property>
              </OnlyChanged>
            )
          )}
          <OnlyChanged entityId={image.id} fields={['drawingMode']}>
            <ContainerDrawingModeField image={image} disabled={disabled} />
          </OnlyChanged>
          <OnlyChanged entityId={image.id} fields={['direction']}>
            <ContainerDirectionField image={image} disabled={disabled} />
          </OnlyChanged>
          <OnlyChanged entityId={image.id} fields={['classes']}>
            <ContainerClassField image={image} disabled={disabled} />
          </OnlyChanged>
          <OnlyChanged entityId={image.id} fields={['density']}>
            {ext?.value(image.id, 'density') ? (
              <Property
                label={t('density.label')}
                mark={ext.mark(image.id, 'density')}
                below={ext.below(image.id, 'density')}
              >
                {ext.value(image.id, 'density')}
              </Property>
            ) : (
              <ContainerDensityField
                key={image.id}
                image={image}
                disabled={disabled}
                mark={ext?.mark(image.id, 'density')}
                below={ext?.below(image.id, 'density')}
              />
            )}
          </OnlyChanged>
        </PropertyGrid>
        <OnlyChanged entityId={image.id} fields={['markingColor']}>
          {ext?.value(image.id, 'markingColor') ? (
            <PropertyGrid>
              <Property
                label={t('image.markingColor')}
                mark={ext.mark(image.id, 'markingColor')}
                below={ext.below(image.id, 'markingColor')}
              >
                {ext.value(image.id, 'markingColor')}
              </Property>
            </PropertyGrid>
          ) : (
            <MarkingColorField
              image={image}
              disabled={disabled}
              mark={ext?.mark(image.id, 'markingColor')}
              below={ext?.below(image.id, 'markingColor')}
            />
          )}
        </OnlyChanged>
      </Section>
      <ThreadsSection
        itemId={image.id}
        anchor={{ kind: 'container', id: image.id }}
        onOpenSettings={onOpenSettings}
      />
      {mirrorProject && <ContainerMirrorSection project={mirrorProject} image={image} />}
      <ContainerDesignSection image={image} />
      <ContainerVariantsSection image={image} readOnly={structural} />
      <PerspectivesSection itemId={image.id} readOnly={structural} />
      <MovePageControl itemId={image.id} readOnly={structural} />
      {ext?.others(image.id)}
      {own.length > 0 && (
        <div class="row">
          <Button
            disabled={structural}
            onClick={() => actions.setImageMarkingsLocked(image.id, !allMarkingsLocked)}
          >
            {t(allMarkingsLocked ? 'lock.unlockAll' : 'lock.lockAll')}
          </Button>
        </div>
      )}
      <div class="row">
        {!broken && !bare && (
          <Button disabled={disabled} title={viewHint} onClick={() => onReplace(image)}>
            {t('image.replace')}
          </Button>
        )}
        <Button
          variant="danger"
          disabled={disabled || !deletable || deleteBlocked}
          title={
            viewHint ??
            (deleteBlocked
              ? t('perspective.principalOnly')
              : deletable
                ? undefined
                : t('lock.deleteBlocked'))
          }
          onClick={() => onDelete(image)}
        >
          {t('image.delete')}
        </Button>
      </div>
    </div>
  );
}

interface ContainerFieldsProps {
  readonly image: ProjectContainer;
  readonly ids: {
    readonly width: string;
    readonly height: string;
    readonly background: string;
  };
  readonly disabled: boolean;
}

type ContainerField = 'width' | 'height' | 'background';

/** Width, height and background color of a container without a file (in place of File and Size). */
function ContainerFields({ image, ids, disabled }: ContainerFieldsProps) {
  const { actions } = useEditor();
  // One error per field, under the field itself; the container's `key` resets everything on a switch.
  const [errors, setErrors] = useState<Partial<Record<ContainerField, string | null>>>(
    {},
  );
  const only = useChangedOnly();
  const setError = (field: ContainerField, message: string | null) =>
    setErrors((prev) => ({ ...prev, [field]: message }));
  const commit = (field: ContainerField, patch: BackgroundContainerChanges): boolean => {
    const result = actions.setBackgroundContainer(image.id, patch);
    setError(field, result.ok ? null : containerErrorMessage(result.error));
    return result.ok;
  };
  const side = (key: 'width' | 'height', id: string) => (
    <Property
      label={t(key === 'width' ? 'container.width' : 'container.height')}
      for={id}
      error={errors[key]}
    >
      <TextField
        id={id}
        size="sm"
        type="number"
        inputMode="numeric"
        min={1}
        step={1}
        value={String(image[key])}
        disabled={disabled}
        onCommit={(text) => {
          const value = parseContainerSide(text);
          if (value === image[key]) return false;
          if (value === null) {
            setError(key, containerErrorMessage('invalid-dimensions'));
            return false;
          }
          return commit(key, key === 'width' ? { width: value } : { height: value });
        }}
      />
    </Property>
  );
  return (
    <>
      {only.field(image.id, 'size') && (
        <>
          {side('width', ids.width)}
          {side('height', ids.height)}
        </>
      )}
      <OnlyChanged entityId={image.id} fields={['background']}>
        <Property
          label={t('container.background')}
          for={isBackgroundToken(image.background) ? undefined : ids.background}
          error={errors.background}
        >
          {isBackgroundToken(image.background) ? (
            <ContainerBackgroundToken
              image={image}
              token={image.background}
              disabled={disabled}
              onError={(code) =>
                setError('background', code === null ? null : containerErrorMessage(code))
              }
            />
          ) : (
            <TextField
              id={ids.background}
              size="sm"
              value={typeof image.background === 'string' ? image.background : ''}
              disabled={disabled}
              onCommit={(text) => {
                const color = parseContainerColor(text);
                if (color === image.background) return false;
                if (color === null) {
                  setError('background', containerErrorMessage('invalid-color'));
                  return false;
                }
                return commit('background', { background: color });
              }}
            />
          )}
        </Property>
      </OnlyChanged>
    </>
  );
}
