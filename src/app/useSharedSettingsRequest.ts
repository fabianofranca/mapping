import { useEffect } from 'preact/hooks';
import { sharedSettingsRequest } from '../store/sharedInvite';
import type { EditorDialogs } from './useEditorDialogs';

/**
 * Opens Settings at the Shared folder section when something outside the dialogs asks for it
 * (the invite whose folder is no longer there, stage #4378, decision 34). Only the editor in view
 * answers, so the hidden one behind the History view does not open a second dialog.
 */
export function useSharedSettingsRequest(dialogs: EditorDialogs, active: boolean): void {
  useEffect(() => {
    if (!active) return;
    return sharedSettingsRequest.subscribe((count) => {
      if (count === 0) return;
      sharedSettingsRequest.value = 0;
      dialogs.show({ kind: 'settings', section: 'shared' });
    });
  }, [dialogs, active]);
}
