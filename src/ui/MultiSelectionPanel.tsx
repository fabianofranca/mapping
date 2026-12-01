import { editOnlyTitle } from './editOnly';
import { t } from '../i18n';
import {
  canDeleteItems,
  canWrapItems,
  projectIndex,
  type ItemRef,
  type Project,
} from '../model';
import { SHORTCUT_LABELS, ariaKeys } from '../app/shortcuts';
import { wrapItemsNow } from '../app/wrapSelection';
import { useEditor } from './EditorContext';
import { Button } from './controls';
import { Icon } from './icons';

interface MultiSelectionPanelProps {
  readonly project: Project;
  /** The selected items that exist in the project (two or more). */
  readonly items: readonly ItemRef[];
  readonly readOnly: boolean;
  /** View: wrap, lock and delete are Edit-only (stage #3181). */
  readonly editOnly?: boolean;
  /** Opens the confirmation to delete the whole selection. */
  readonly onDelete: (items: readonly ItemRef[]) => void;
}

/** Details with more than one item selected: only the summary and the actions of the whole selection. */
export function MultiSelectionPanel({
  project,
  items,
  readOnly,
  editOnly = false,
  onDelete,
}: MultiSelectionPanelProps) {
  const editor = useEditor();
  const { actions } = editor;
  const containers = items.filter((i) => i.kind === 'image').length;
  const arrows = items.filter((i) => i.kind === 'arrow').length;
  const markings = items.length - containers - arrows;
  const index = projectIndex(project);
  const locked = items.filter((i) => {
    const target =
      i.kind === 'image'
        ? index.containers.get(i.id)
        : (index.markings.get(i.id) ?? index.arrows.get(i.id));
    return target?.locked === true;
  }).length;
  const deletable = canDeleteItems(project, items);
  const wrappable = canWrapItems(project, items);
  const blocked = readOnly || editOnly;
  const viewHint = editOnlyTitle(editOnly, readOnly);
  const wrapBlockedHint = viewHint ?? (!readOnly ? t('multi.wrapBlocked') : undefined);
  return (
    <div
      class="details-empty"
      role="group"
      aria-label={t('multi.title', { count: items.length })}
    >
      <Icon name="info" />
      <strong>{t('multi.title', { count: items.length })}</strong>
      {markings > 0 && <span>{t('multi.markings', { count: markings })}</span>}
      {containers > 0 && <span>{t('multi.containers', { count: containers })}</span>}
      {arrows > 0 && <span>{t('multi.arrows', { count: arrows })}</span>}
      <div class="multi-actions">
        <Button
          disabled={blocked || !wrappable}
          title={
            wrappable && !blocked
              ? `${t('multi.wrap')} (${SHORTCUT_LABELS.wrap})`
              : wrapBlockedHint
          }
          aria-keyshortcuts={ariaKeys(SHORTCUT_LABELS.wrap)}
          onClick={() => wrapItemsNow(editor, items)}
        >
          {t('multi.wrap')}
        </Button>
        <Button
          disabled={blocked || locked === items.length}
          title={viewHint}
          onClick={() => actions.setItemsLocked(items, true)}
        >
          {t('multi.lock')}
        </Button>
        <Button
          disabled={blocked || locked === 0}
          title={viewHint}
          onClick={() => actions.setItemsLocked(items, false)}
        >
          {t('multi.unlock')}
        </Button>
        <Button
          variant="danger"
          disabled={blocked || !deletable}
          title={
            viewHint ?? (!readOnly && !deletable ? t('multi.deleteBlocked') : undefined)
          }
          onClick={() => onDelete(items)}
        >
          {t('multi.delete')}
        </Button>
      </div>
    </div>
  );
}
