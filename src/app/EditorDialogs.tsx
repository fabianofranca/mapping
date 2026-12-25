import { Fragment, type ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';
import { t } from '../i18n';
import {
  arrowDeletionImpact,
  containerDeletionImpact,
  itemsDeletionImpact,
  markingDeletionImpact,
  projectIndex,
} from '../model';
import { ContainerDialog } from '../ui/ContainerDialog';
import { DeletePerspectiveDialog } from '../ui/DeletePerspectiveDialog';
import { DeletePageDialog } from '../ui/DeletePageDialog';
import { ManagePagesDialog } from '../ui/ManagePagesDialog';
import { goToAnchorEnd, goToArrow } from '../ui/movePage';
import { MovePageRefusedDialog } from '../ui/MovePageRefusedDialog';
import { ManagePerspectivesDialog } from '../ui/ManagePerspectivesDialog';
import { NewPerspectiveDialog } from '../ui/NewPerspectiveDialog';
import { Dialog } from '../ui/Dialog';
import { DialogSlotContext } from '../ui/focus';
import { useEditor, type EditorContextValue } from '../ui/EditorContext';
import { arrowText, imageLabel, markingLabel } from '../ui/labels';
import { HELP_SHORTCUTS, HelpDialog } from '../ui/HelpDialog';
import { SettingsDialog } from '../ui/SettingsDialog';
import { NOTES_LIBRARY } from '../../libraries/notes';
import { SpecConfigWindow } from '../ui/SpecConfigWindow';
import { SpecsDialog } from '../ui/SpecsDialog';
import { selectItems } from '../store/ui';
import { closeProject } from './controller';
import { ExportDialog } from './ExportDialog';
import { FormatExportDialog } from './FormatExportDialog';
import { FormatImportDialog } from './FormatImportDialog';
import { runFormat } from './formatRunner';
import {
  useMentionsOpener,
  useWhoAreYouOpener,
  type EditorDialog,
  type EditorDialogs as Dialogs,
} from './useEditorDialogs';
import { PeopleDialog, ProfileDialog } from '../ui/people/PeopleDialog';
import { MentionsDialog } from '../ui/MentionsDialog';
import { WhoAreYouDialog } from '../ui/people/WhoAreYouDialog';
import { Button } from '../ui/controls';
import { ExitReviewDialog } from '../ui/review/ExitReviewDialog';

interface EditorDialogsProps {
  readonly dialogs: Dialogs;
}

const formatSize = (s: { width: number; height: number }) =>
  t('image.dimensions', { width: s.width, height: s.height });

/** The mirrors that go away with the originals, and the markings over them (stage #5513, decision 18). */
function MirrorsGoAway({
  impact,
}: {
  readonly impact: { readonly mirrors: number; readonly mirrorMarkings: number };
}) {
  if (impact.mirrors === 0) return null;
  return (
    <p>
      {t('mirror.deleteAlso', {
        mirrors: impact.mirrors,
        markings: impact.mirrorMarkings,
      })}
    </p>
  );
}

/** Confirmation dialog: Cancel + one action (destructive or primary). */
function ConfirmDialog({
  title,
  confirmLabel,
  tone,
  onCancel,
  onConfirm,
  children,
}: {
  readonly title: string;
  readonly confirmLabel: string;
  readonly tone: 'danger' | 'primary';
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
  readonly children: ComponentChildren;
}) {
  return (
    <Dialog
      title={title}
      // Destructive (delete, close without saving): announced as an alert.
      alert={tone === 'danger'}
      onCancel={onCancel}
      actions={
        <>
          <Button onClick={onCancel}>{t('common.cancel')}</Button>
          <Button variant={tone} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}

function renderDialog(
  dialog: EditorDialog,
  { dialogs }: EditorDialogsProps,
  ctx: EditorContextValue,
) {
  const { store, actions, ui } = ctx;
  const project = store.committed.value;
  if (!project) return null;
  const readOnly = store.locked.value;
  const { close } = dialogs;

  switch (dialog.kind) {
    case 'specs':
      return (
        <SpecsDialog
          project={project}
          readOnly={readOnly}
          bundled={[NOTES_LIBRARY]}
          formatRunner={runFormat}
          onConfigure={(specId) => dialogs.show({ kind: 'specConfig', specId })}
          onClose={close}
        />
      );
    case 'specConfig':
      return (
        <SpecConfigWindow
          key={`${dialog.specId}:${dialog.tagSet ?? ''}`}
          project={project}
          specId={dialog.specId}
          {...(dialog.typeId === undefined ? {} : { typeId: dialog.typeId })}
          {...(dialog.tagSet === undefined ? {} : { tab: 'tags', tagSet: dialog.tagSet })}
          readOnly={readOnly}
          onClose={close}
        />
      );
    case 'container':
      return <ContainerDialog onClose={close} />;
    case 'settings':
      return (
        <SettingsDialog
          onClose={close}
          project={project}
          readOnly={readOnly}
          // The shared folder exists only for an open folder project that is not read-only.
          {...(ctx.open.kind === 'folder' && !readOnly
            ? { shared: ctx.session.shared, people: ctx.session.people }
            : {})}
          {...(dialog.section === undefined ? {} : { section: dialog.section })}
          onShowShortcuts={() => dialogs.show({ kind: 'help', section: HELP_SHORTCUTS })}
        />
      );
    case 'whoAreYou':
      return <WhoAreYouDialog onClose={close} />;
    case 'mentions':
      return <MentionsDialog onClose={close} />;
    case 'people':
      return (
        <PeopleDialog
          onClose={close}
          onOpenSettings={() => dialogs.show({ kind: 'settings', section: 'shared' })}
        />
      );
    case 'profile':
      return <ProfileDialog personId={dialog.personId} onClose={close} />;
    case 'help':
      return <HelpDialog onClose={close} section={dialog.section} />;
    case 'deleteImage': {
      const { image } = dialog;
      const impact = containerDeletionImpact(project, image.id);
      return (
        <ConfirmDialog
          title={t('image.deleteTitle')}
          confirmLabel={t('common.delete')}
          tone="danger"
          onCancel={close}
          onConfirm={() => {
            close();
            if (actions.removeContainer(image.id).ok) ui.selection.value = null;
          }}
        >
          <p>
            {t('image.deleteMessage', {
              file: image.file ?? imageLabel(image),
              ...impact,
            })}
          </p>
          {impact.arrows > 0 && (
            <p>{t('image.deleteArrows', { arrows: impact.arrows })}</p>
          )}
          <MirrorsGoAway impact={impact} />
          {impact.lockedMarkings > 0 && (
            <p role="alert">
              <strong>
                {t('lock.deleteWarning', { locked: impact.lockedMarkings })}
              </strong>
            </p>
          )}
        </ConfirmDialog>
      );
    }
    case 'deleteMarking': {
      const { marking } = dialog;
      const impact = markingDeletionImpact(project, marking.id);
      return (
        <ConfirmDialog
          title={t('marking.deleteTitle')}
          confirmLabel={t('common.delete')}
          tone="danger"
          onCancel={close}
          onConfirm={() => {
            close();
            if (actions.removeMarking(marking.id).ok) ui.selection.value = null;
          }}
        >
          <p>
            {t('marking.deleteMessage', {
              name: markingLabel(project, marking),
              ...impact,
            })}
          </p>
          {impact.containers > 0 && (
            <p>{t('marking.deleteContainersStay', { containers: impact.containers })}</p>
          )}
          {impact.arrows > 0 && (
            <p>{t('marking.deleteArrows', { arrows: impact.arrows })}</p>
          )}
          {impact.brokenRefs > 0 && (
            <p>{t('ref.deleteMarking', { count: impact.brokenRefs })}</p>
          )}
          {impact.lockedDescendants > 0 && (
            <p role="alert">
              <strong>
                {t('lock.deleteWarning', { locked: impact.lockedDescendants })}
              </strong>
            </p>
          )}
        </ConfirmDialog>
      );
    }
    case 'deleteArrow': {
      const { arrow } = dialog;
      const impact = arrowDeletionImpact(project, arrow.id);
      return (
        <ConfirmDialog
          title={t('arrow.deleteTitle')}
          confirmLabel={t('common.delete')}
          tone="danger"
          onCancel={close}
          onConfirm={() => {
            close();
            if (actions.removeArrow(arrow.id).ok) ui.selection.value = null;
          }}
        >
          <p>
            {t('arrow.deleteMessage', {
              name: arrowText(project, arrow),
              annotations: impact.annotations,
            })}
          </p>
        </ConfirmDialog>
      );
    }
    case 'deleteItems': {
      const { items } = dialog;
      const impact = itemsDeletionImpact(project, items);
      return (
        <ConfirmDialog
          title={t('multi.deleteTitle', { count: items.length })}
          confirmLabel={t('common.delete')}
          tone="danger"
          onCancel={close}
          onConfirm={() => {
            close();
            if (actions.removeItems(items).ok) selectItems(ui, []);
          }}
        >
          <p>{t('multi.deleteMessage', { ...impact })}</p>
          {impact.arrows > 0 && (
            <p>{t('multi.deleteArrows', { arrows: impact.arrows })}</p>
          )}
          <MirrorsGoAway impact={impact} />
          {impact.containersStay > 0 && (
            <p>
              {t('marking.deleteContainersStay', { containers: impact.containersStay })}
            </p>
          )}
          {impact.lockedMarkings > 0 && (
            <p role="alert">
              <strong>
                {t('lock.deleteWarning', { locked: impact.lockedMarkings })}
              </strong>
            </p>
          )}
        </ConfirmDialog>
      );
    }
    case 'aspect': {
      const answer = (confirmed: boolean) => {
        dialog.resolve(confirmed);
        close();
      };
      return (
        <ConfirmDialog
          title={t('image.aspectTitle')}
          confirmLabel={t('image.aspectConfirm')}
          tone="primary"
          onCancel={() => answer(false)}
          onConfirm={() => answer(true)}
        >
          <p>
            {t('image.aspectMessage', {
              from: formatSize(dialog.change.from),
              to: formatSize(dialog.change.to),
            })}
          </p>
        </ConfirmDialog>
      );
    }
    case 'pasteImage': {
      const container = projectIndex(project).containers.get(dialog.containerId);
      const answer = (choice: 'replace' | 'add' | null) => {
        dialog.resolve(choice);
        close();
      };
      return (
        <Dialog
          title={t('image.pasteTitle')}
          onCancel={() => answer(null)}
          actions={
            <>
              <Button onClick={() => answer(null)}>{t('common.cancel')}</Button>
              <Button onClick={() => answer('add')}>{t('image.pasteAdd')}</Button>
              <Button variant="primary" autofocus onClick={() => answer('replace')}>
                {t('image.pasteReplace')}
              </Button>
            </>
          }
        >
          <p>
            {t('image.pasteMessage', { name: container ? imageLabel(container) : '' })}
          </p>
        </Dialog>
      );
    }
    case 'export':
      return (
        <ExportDialog
          file={dialog.file}
          saved={dialog.saved}
          {...(dialog.format === undefined ? {} : { format: dialog.format })}
          onDone={close}
          returnFocus={() => dialogs.exportButton.current}
        />
      );
    case 'exportFormat':
      return (
        <FormatExportDialog
          onClose={close}
          onGenerated={(file) =>
            dialogs.show({ kind: 'export', file, saved: true, format: true })
          }
        />
      );
    case 'importFormat':
      return <FormatImportDialog onClose={close} />;
    case 'exitReview':
      return <ExitReviewDialog onClose={close} />;
    case 'newPerspective':
      return <NewPerspectiveDialog onClose={close} />;
    case 'managePerspectives':
      return (
        <ManagePerspectivesDialog
          onClose={close}
          focus={dialog.focus}
          onNew={() => dialogs.show({ kind: 'newPerspective' })}
          onDelete={(id) => dialogs.show({ kind: 'deletePerspective', id })}
        />
      );
    case 'deletePerspective':
      // Opened from Manage (the only origin): on closing, it goes back to it (stage #764, decision 1).
      return (
        <DeletePerspectiveDialog
          id={dialog.id}
          onClose={() =>
            dialogs.show({
              kind: 'managePerspectives',
              focus: { kind: 'delete', id: dialog.id },
            })
          }
          onDeleted={(next) =>
            dialogs.show({
              kind: 'managePerspectives',
              focus: next === null ? { kind: 'close' } : { kind: 'delete', id: next },
            })
          }
        />
      );
    case 'managePages':
      return (
        <ManagePagesDialog
          onClose={close}
          focus={dialog.focus}
          onDelete={(id) => dialogs.show({ kind: 'deletePage', id })}
        />
      );
    case 'deletePage':
      // Opened from Manage (the only origin): on closing, it goes back to it, like the perspectives.
      return (
        <DeletePageDialog
          id={dialog.id}
          onClose={() =>
            dialogs.show({
              kind: 'managePages',
              focus: { kind: 'delete', id: dialog.id },
            })
          }
          onDeleted={() =>
            dialogs.show({ kind: 'managePages', focus: { kind: 'close' } })
          }
        />
      );
    case 'movePageRefused':
      return (
        <MovePageRefusedDialog
          arrows={dialog.arrows}
          anchors={dialog.anchors}
          onGoToArrow={dialog.onGoToArrow}
          onGoToMarking={dialog.onGoToMarking}
          onClose={close}
        />
      );
    case 'confirmClose':
      return (
        <ConfirmDialog
          title={t('editor.closeUnsavedTitle')}
          confirmLabel={t('editor.closeAnyway')}
          tone="danger"
          onCancel={close}
          onConfirm={() => void closeProject()}
        >
          <p>{t('editor.closeUnsavedMessage')}</p>
        </ConfirmDialog>
      );
  }
}

/**
 * "Project changed outside the app": `mapping.json` changed outside while there were
 * local changes not yet written (the write was refused, or was in error and the check
 * noticed). No close button: a choice is required (Esc and a tap outside do nothing).
 */
function ExternalChangeDialog() {
  const { session } = useEditor();
  const conflict = session.conflict.value;
  if (!conflict) return null;
  return (
    <Dialog
      title={t('external.title')}
      closable={false}
      actions={
        <>
          <Button onClick={() => void session.resolveConflict('reload')}>
            {t('external.reload')}
          </Button>
          <Button variant="primary" onClick={() => void session.resolveConflict('keep')}>
            {t('external.keep')}
          </Button>
        </>
      }
    >
      <p>{t('external.message')}</p>
      {conflict.reloadFailed && (
        <p role="alert">
          <strong>{t('external.reloadFailed')}</strong>
        </p>
      )}
    </Dialog>
  );
}

/** The dialog open in the editor (`dialogs.current`), if any. */
export function EditorDialogs(props: EditorDialogsProps) {
  const ctx = useEditor();
  const { current, show } = props.dialogs;
  // A "Move to page" that cut arrows or anchors (right-click menu, Details): the dialog lists them.
  const refusal = ctx.moveRefusal.value;
  useWhoAreYouOpener(props.dialogs);
  useMentionsOpener(props.dialogs);
  useEffect(() => {
    if (refusal === null) return;
    ctx.moveRefusal.value = null;
    show({
      kind: 'movePageRefused',
      arrows: refusal.arrows,
      anchors: refusal.anchors,
      onGoToArrow: (arrowId) => goToArrow(ctx, arrowId),
      onGoToMarking: (anchor) => goToAnchorEnd(ctx, anchor, refusal.roots),
    });
  }, [refusal, ctx, show]);
  // "Configure styles…" in Details (stage #4147, TS8): the window opens on the annotation's type.
  const configure = ctx.configureStyles.value;
  useEffect(() => {
    if (configure === null) return;
    ctx.configureStyles.value = null;
    show({ kind: 'specConfig', specId: configure.specId, typeId: configure.typeId });
  }, [configure, ctx, show]);
  // "Configure tags…" in a Tags field (stage #5100, C4): the window opens on the Tags tab, on the field's set.
  const configureTags = ctx.ui.configureTags.value;
  useEffect(() => {
    if (configureTags === null) return;
    ctx.ui.configureTags.value = null;
    show({
      kind: 'specConfig',
      specId: configureTags.type.specId,
      typeId: configureTags.type.typeId,
      tagSet: configureTags.set,
    });
  }, [configureTags, ctx, show]);
  return (
    <>
      {current && (
        <DialogSlotContext.Provider value={props.dialogs.slot}>
          <Fragment key={current.kind}>{renderDialog(current, props, ctx)}</Fragment>
        </DialogSlotContext.Provider>
      )}
      <ExternalChangeDialog />
    </>
  );
}
