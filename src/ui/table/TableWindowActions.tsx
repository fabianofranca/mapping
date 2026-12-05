import { t } from '../../i18n';
import { follow, setFollow, setTableView, tableView } from '../../store/tableWindow';
import { toggleTableMaximized, tableMaximized } from '../../store/toolWindows';
import { IconButton, Segmented } from '../controls';

/** Header actions of the Table window: follow selection, the view switch and maximize. */
export function TableWindowActions({ showView }: { readonly showView: boolean }) {
  const maximized = tableMaximized.value;
  return (
    <>
      {showView && (
        <Segmented
          label={t('tableWindow.view')}
          value={tableView.value}
          onSelect={setTableView}
          items={[
            { id: 'two', label: t('tableWindow.viewTwo'), showLabel: true },
            { id: 'columns', label: t('tableWindow.viewColumns'), showLabel: true },
          ]}
        />
      )}
      <IconButton
        icon="locate"
        label={t('tableWindow.follow')}
        pressed={follow.value}
        onClick={() => setFollow(!follow.value)}
      />
      <IconButton
        icon={maximized ? 'minimize' : 'maximize'}
        label={maximized ? t('tableWindow.restore') : t('tableWindow.maximize')}
        onClick={toggleTableMaximized}
      />
    </>
  );
}
