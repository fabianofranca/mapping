import { createContext } from 'preact';
import { useContext, useId, useLayoutEffect } from 'preact/hooks';
import type { AnnotationIssue, Project } from '../model';
import type { EditDraft } from '../store/editDraft';
import type { ProjectActions } from '../store/project';
import { useEditor } from './EditorContext';
import { useIssuesOf } from './useIssues';

// Where the field editors write (stage #5731, decision 76): inside the merge review's Edit, on its draft; elsewhere,
// on the project of the editor.

export const DraftContext = createContext<EditDraft | null>(null);

/** The draft the control sits in; `null` outside Edit. */
export function useDraft(): EditDraft | null {
  return useContext(DraftContext);
}

export function useFieldActions(): ProjectActions {
  const editor = useEditor();
  return useDraft()?.actions ?? editor.actions;
}

/** The project the control's choices come from (the tags of a set, for one). */
export function useFieldProject(): Project | null {
  const { review } = useEditor();
  const draft = useDraft();
  return draft ? draft.project.value : review.derived.shownProject.value;
}

const NO_ISSUES: readonly AnnotationIssue[] = [];

/** The pending items of the annotation; none in a draft, where the check of the edit says what is wrong. */
export function useFieldIssues(annotationId: string): readonly AnnotationIssue[] {
  const issues = useIssuesOf(annotationId);
  return useDraft() ? NO_ISSUES : issues;
}

/**
 * The message a control draws under itself. In a draft it goes to the Edit line instead (which shows it and keeps
 * Save disabled), and nothing is drawn here.
 */
export function useControlError(error: string | null): string | null {
  const draft = useDraft();
  const id = useId();
  useLayoutEffect(() => {
    draft?.report(id, error);
  }, [draft, id, error]);
  useLayoutEffect(() => () => draft?.report(id, null), [draft, id]);
  return draft ? null : error;
}
