import { t } from '../i18n';
import {
  linkKind,
  parseAnyRef,
  resolveCitation,
  threadSubject,
  type CitationContext,
} from '../model';
import { showToast } from '../store/ui';
import { goToCitation } from './comments/citationNav';
import type { EditorContextValue } from './EditorContext';

// What a click on a link of a drawing does in the app (stage #4150, RN4, decision 12): an external address opens in a
// new tab; a `mapping://` reference is resolved like the conversation citations and the app goes there. Another
// project's reference, or one that resolves to nothing, shows a toast. Never a `fetch`: a link opens by navigation.

/** The citations context of the project in view, read at the moment of the click (no subscription). */
function citationContext(
  editor: EditorContextValue,
): (CitationContext & { readonly projectName: string }) | null {
  const project = editor.review.derived.shownProject.peek();
  if (project === null) return null;
  const { session } = editor;
  return {
    project,
    threads: session.threads.list.peek(),
    proposals: session.proposals.list.peek().map(({ id, title }) => ({ id, title })),
    subjectOf: threadSubject,
    projectName: session.storage.folderName ?? project.project.name,
  };
}

/** Goes to the item of a `mapping://` reference of this project; `false` when it points elsewhere or at nothing. */
function openReference(editor: EditorContextValue, href: string): boolean {
  const context = citationContext(editor);
  const parsed = parseAnyRef(href);
  if (context === null || parsed === null || parsed.project !== context.projectName)
    return false;
  const resolution = resolveCitation(context, parsed.ref);
  if (!resolution.found) return false;
  goToCitation(editor, resolution.target);
  return true;
}

/** Opens the address of a drawing's link (`ViewerOptions.onLink`'s counterpart in the app). */
export function openDrawingLink(editor: EditorContextValue, href: string): void {
  const kind = linkKind(href);
  if (kind === 'external') {
    window.open(href, '_blank', 'noopener,noreferrer');
    return;
  }
  if (kind === 'mapping' && !openReference(editor, href))
    showToast(editor.ui, t('drawingLink.elsewhere'));
}
