import { useEffect } from 'preact/hooks';
import { installFileDropGuard } from './fileDropGuard';
import { PreviewBanner } from '../ui/PreviewBanner';
import { UpdateBanner } from '../ui/UpdateBanner';
import { ProjectNoticeBanner } from '../ui/ProjectNoticeBanner';
import { SharedFolderNotice } from '../ui/SharedFolderNotice';
import { openLibrary, openProject, type OpenProject } from './controller';
import { setChangesAvailable, setHistoryAvailable } from '../store/toolWindows';
import { historyView, projectHistory } from './historyView';
import { CatalogScreen } from './CatalogScreen';
import { Editor } from './Editor';
import { Home } from './Home';
import { watchStash } from './itemClipboard';

/** The not-connected notice or the invite of the open project (stage #4378, SF5). */
function OpenSharedNotice({ open }: { readonly open: OpenProject }) {
  const { session } = open;
  // The project id never changes while it is open: `peek` keeps this off every edit.
  const projectId = session.store.committed.peek()?.project.id ?? '';
  return (
    <SharedFolderNotice
      shared={session.shared}
      people={session.people}
      kind={open.kind}
      readOnly={session.store.readOnly.value}
      projectId={projectId}
    />
  );
}

export function App() {
  useEffect(() => installFileDropGuard(), []);
  useEffect(() => watchStash(), []);
  const open = openProject.value;
  const history = historyView.value;
  // The History window exists only for a folder project in a browser that can read git (decision 14).
  // Set during render, before the windows read it, so a persisted History tab does not flash empty.
  setHistoryAvailable(open !== null && projectHistory(open) !== null);
  // The Changes window exists only while a History view is shown (stage #4338, decision 18).
  setChangesAvailable(history !== null);
  if (open) {
    return (
      <div class="app app-editor" data-focus-root>
        <PreviewBanner />
        <UpdateBanner />
        <ProjectNoticeBanner />
        <OpenSharedNotice open={open} />
        {/* Behind the History view the open project stays mounted (and saving), only hidden. */}
        <Editor open={open} hidden={history !== null} />
        {history && <Editor key={history.session.storage.copyId} open={history} />}
      </div>
    );
  }
  const library = openLibrary.value;
  if (library) {
    return (
      <div class="app app-catalog" data-focus-root>
        <PreviewBanner />
        <UpdateBanner />
        <ProjectNoticeBanner />
        <CatalogScreen library={library} />
      </div>
    );
  }
  return (
    <div class="app" data-focus-root>
      <PreviewBanner />
      <UpdateBanner />
      <ProjectNoticeBanner />
      <Home />
    </div>
  );
}
