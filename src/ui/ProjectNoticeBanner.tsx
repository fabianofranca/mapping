import { openProject } from '../app/controller';
import { projectHistory } from '../app/historyView';
import { t } from '../i18n';
import { dismissProjectNotice, projectNotice } from '../store/banners';
import { Banner } from './Banner';
import { BranchNotice } from './history/BranchNotice';

/**
 * Notice of an opening (e.g. a folder that already had a project) and of a branch switch (stage #5063,
 * decision 24): stays at the top, on the home screen and in the editor, until dismissed. The branch
 * notice's **Back** needs the open project's History: on the start screen there is none and it hides.
 */
export function ProjectNoticeBanner() {
  const key = projectNotice.value;
  const open = openProject.value;
  return (
    <>
      {key && (
        <Banner tone="info" role="status" onDismiss={dismissProjectNotice}>
          {t(key)}
        </Banner>
      )}
      <BranchNotice history={open ? projectHistory(open) : null} />
    </>
  );
}
