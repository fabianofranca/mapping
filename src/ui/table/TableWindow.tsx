import type { EditorPanelProps } from '../../app/EditorPanel';
import { ToolWindow } from '../ToolWindow';

// Placeholder of the Table window (TW3): the body is replaced by the table panes.
export function TableWindow({ panel }: { readonly panel: EditorPanelProps }) {
  void panel;
  return (
    <ToolWindow id="table">
      <div class="table-window" />
    </ToolWindow>
  );
}
