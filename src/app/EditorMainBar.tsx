import { useComputed } from '@preact/signals';
import { declaredFormats } from '../store/formatActions';
import { t } from '../i18n';
import { useEditor } from '../ui/EditorContext';
import { Icon } from '../ui/icons';
import { MenuPopover } from '../ui/MenuPopover';
import { PageMenu } from '../ui/PageMenu';
import { PerspectivePicker } from '../ui/PerspectivePicker';
import { PreviewBadge } from '../ui/PreviewBanner';
import { Button, IconButton } from '../ui/controls';
import {
  AddContainerButton,
  AddImagesButton,
  CommentButton,
  HistoryButtons,
  ModeButtons,
  ViewEditToggle,
} from './EditorTools';
import { DrawingViewButton } from './DrawingViewButton';
import { SHORTCUT_LABELS } from './shortcuts';
import { PersonMenu } from '../ui/people/PersonMenu';
import { Flag } from '../ui/review/Flag';
import type { EditorDialogs } from './useEditorDialogs';
import type { ProjectCommands } from './useProjectCommands';

// Main bar (40px, Layouts section of DS 2.0): icon, project ▾,
// tools, active layer, Specializations, Export, Help and Settings.
// Close moved to the project menu; the save state, to the status bar;
// List became a window and "Text on canvas" moved to the breadcrumbs bar.

interface EditorMainBarProps {
  readonly busy: boolean;
  readonly onAdd: () => void;
  readonly dialogs: EditorDialogs;
  readonly commands: ProjectCommands;
}

export function EditorMainBar({ busy, onAdd, dialogs, commands }: EditorMainBarProps) {
  const { store, review, ui } = useEditor();
  const editing = ui.editing;
  const projectName = useComputed(() => store.committed.value?.project.name ?? '');
  // Decision 6: the item shows when an applied specialization declares a format.
  const hasFormats = useComputed(() => declaredFormats(store.committed.value) > 0);
  const locked = useComputed(() => store.locked.value);
  return (
    <header
      class={editing.value ? 'main-bar main-bar-editing' : 'main-bar'}
      aria-label={t('editor.appName')}
    >
      <span class="main-bar-logo" aria-hidden="true">
        <Icon name="marking" />
      </span>
      <PreviewBadge />
      <MenuPopover
        class="project-menu"
        label={projectName.value}
        buttonLabel={t('editor.projectMenuName', { name: projectName.value })}
      >
        <Button
          role="menuitem"
          disabled={busy}
          onClick={() => void commands.exportProject()}
        >
          {t('editor.export')}
        </Button>
        {hasFormats.value && (
          <Button
            role="menuitem"
            disabled={busy}
            onClick={() => dialogs.show({ kind: 'exportFormat' })}
          >
            {t('format.exportMenu')}
          </Button>
        )}
        {hasFormats.value && (
          <Button
            role="menuitem"
            disabled={busy || locked.value}
            onClick={() => dialogs.show({ kind: 'importFormat' })}
          >
            {t('format.importMenu')}
          </Button>
        )}
        <Button role="menuitem" onClick={() => void commands.closeProject()}>
          {t('editor.closeProject')}
        </Button>
      </MenuPopover>
      <PerspectivePicker dialogs={dialogs} />
      <PageMenu dialogs={dialogs} />

      {review.proposalId.value !== null && (
        <Flag icon="lock" title={t('review.readOnlyTip')}>
          {t('review.readOnlyFlag')}
        </Flag>
      )}

      <div class="toolbar">
        <ViewEditToggle />
        {editing.value && <ModeButtons />}
        {editing.value && <AddImagesButton busy={busy} onAdd={onAdd} />}
        {editing.value && (
          <AddContainerButton onAdd={() => dialogs.show({ kind: 'container' })} />
        )}
        <CommentButton />
        <HistoryButtons />
        <DrawingViewButton />
      </div>

      <div class="toolbar main-bar-end">
        <IconButton
          icon="specialization"
          label={t('spec.menu')}
          text={t('spec.menu')}
          onClick={() => dialogs.show({ kind: 'specs' })}
        />
        <IconButton
          icon="export"
          label={t('editor.export')}
          text={t('editor.export')}
          shortcut={SHORTCUT_LABELS.export}
          disabled={busy}
          buttonRef={dialogs.exportButton}
          onClick={() => void commands.exportProject()}
        />
        <PersonMenu onOpen={dialogs.show} />
        <IconButton
          icon="help"
          label={t('help.open')}
          shortcut={SHORTCUT_LABELS.help}
          onClick={() => dialogs.show({ kind: 'help' })}
        />
        <IconButton
          icon="settings"
          label={t('settings.title')}
          shortcut={SHORTCUT_LABELS.settings}
          onClick={() => dialogs.show({ kind: 'settings' })}
        />
      </div>
    </header>
  );
}
