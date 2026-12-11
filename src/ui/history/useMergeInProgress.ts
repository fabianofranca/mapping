import { projectHistory } from '../../app/historyView';
import type { GitHistory, MergeInProgressState } from '../../store/gitHistory';
import { useEditor } from '../EditorContext';

// The open project's repository: its History state and the merge it has in progress (stage #4763,
// GW5, decisions 28 and 30). `null` when the project has no History (not a folder project, or no
// browser support) or no merge is in progress. A History view's own editor has none.

/** The open project's History state; `null` when it has none. */
export function useProjectHistory(): GitHistory | null {
  const { open } = useEditor();
  return projectHistory(open);
}

/** The merge in progress of the open project's repository; `null` with none. */
export function useMergeInProgress(): MergeInProgressState | null {
  return useProjectHistory()?.mergeInProgress.value ?? null;
}
