import { HistoryWindow } from '../ui/history/HistoryWindow';
import { useEditor } from '../ui/EditorContext';
import { openProject } from './controller';
import { historyView, projectHistory } from './historyView';

/**
 * The History window's body in an editor. The open project's History state is the one every view
 * reads; while the History view is up, the open project's editor is only hidden, so just the
 * visible editor (the view's, or the project's) mounts the window: one `data-history-commits`.
 */
export function HistoryPane() {
  const history = useVisibleHistory();
  return history ? <HistoryWindow history={history} /> : null;
}

function useVisibleHistory() {
  const editor = useEditor().open;
  const base = openProject.value;
  const view = historyView.value;
  const visible = view === null ? editor === base : editor === view;
  return base && visible ? projectHistory(base) : null;
}
