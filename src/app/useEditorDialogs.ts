import {
  canDeleteImage,
  canDeleteItems,
  canDeleteMarking,
  arrowDeletionImpact,
  canEditArrow,
  type Arrow,
  type ItemRef,
  markingDeletionImpact,
  type Marking,
  type PageAnchorCrossing,
  type PageArrowCrossing,
  type ProjectContainer,
} from '../model';
import type { AspectChange } from '../store/session';
import type { RefObject } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { t } from '../i18n';
import { principalOnly } from '../store/perspectiveGestures';
import { showToast } from '../store/ui';
import { useEditor } from '../ui/EditorContext';
import type { ManagePagesFocus } from '../ui/ManagePagesDialog';
import type { ManageFocus } from '../ui/ManagePerspectivesDialog';
import { useDialogSlot, type DialogSlot } from '../ui/focus';

/** The dialog open in the editor (only one at a time), with the data it needs. */
export type EditorDialog =
  /** `section`: id of the section where Help opens (e.g. the shortcuts, from Settings). */
  | { readonly kind: 'help'; readonly section?: string }
  | { readonly kind: 'specs' }
  /** The style and icon configuration window of one specialization (stage #4147, TS8); `typeId` opens it on that type. */
  | {
      readonly kind: 'specConfig';
      readonly specId: string;
      readonly typeId?: string;
      /** The Tags tab, on this set (stage #5100, C4). */
      readonly tagSet?: string;
    }
  /** New container (Library stage, B3). */
  | { readonly kind: 'container' }
  /** `section`: where Settings opens (decision 32 of #4378: the Shared folder section). */
  | { readonly kind: 'settings'; readonly section?: 'shared' }
  /** "Who are you?" (stage #4146): the project has people and nobody is signed, or someone asked to switch. */
  | { readonly kind: 'whoAreYou' }
  /** "Mentions to you" (stage #4149, MN6): once per project opening when there is something new, and from the Comments window. */
  | { readonly kind: 'mentions' }
  /** The People dialog (PE5, decision 16). */
  | { readonly kind: 'people' }
  /** One profile: `personId` edits it, `null` creates the signed-in person's (PE5, decision 15). */
  | { readonly kind: 'profile'; readonly personId: string | null }
  | { readonly kind: 'deleteImage'; readonly image: ProjectContainer }
  | { readonly kind: 'deleteMarking'; readonly marking: Marking }
  | { readonly kind: 'deleteArrow'; readonly arrow: Arrow }
  /** Delete the whole selection (several items). */
  | { readonly kind: 'deleteItems'; readonly items: readonly ItemRef[] }
  | {
      readonly kind: 'aspect';
      readonly change: AspectChange;
      readonly resolve: (confirmed: boolean) => void;
    }
  /** Ctrl+V with one image container selected: replace it or add as new (`null`: cancel). */
  | {
      readonly kind: 'pasteImage';
      readonly containerId: string;
      readonly file: File;
      readonly resolve: (answer: 'replace' | 'add' | null) => void;
    }
  | {
      readonly kind: 'export';
      readonly file: File;
      readonly saved: boolean;
      /** The file is the project in a specialization's format (stage #2035), not the zip. */
      readonly format?: boolean;
    }
  /** Export in a format (stage #2035, AF3). */
  | { readonly kind: 'exportFormat' }
  /** Import from a format (stage #2035, AF4). */
  | { readonly kind: 'importFormat' }
  | { readonly kind: 'confirmClose' }
  /** Leave the review with accepted changes not yet applied (stage 4). */
  | { readonly kind: 'exitReview' }
  /** Perspectives (stage #659, PE3). */
  | { readonly kind: 'newPerspective' }
  | { readonly kind: 'managePerspectives'; readonly focus?: ManageFocus }
  | { readonly kind: 'deletePerspective'; readonly id: string }
  /** Pages (stage #883, PG2): `focus: { kind: 'create' }` is "New page…" (the default focus too). */
  | { readonly kind: 'managePages'; readonly focus?: ManagePagesFocus }
  | { readonly kind: 'deletePage'; readonly id: string }
  /**
   * "Move to page" refused (`page-arrow-crossing` or `page-anchor-crossing`): lists the arrows and
   * the anchors. `onGoToArrow` and `onGoToMarking` are the opener's navigation (select the item,
   * switch to its page, frame it); the dialog closes after calling it.
   */
  | {
      readonly kind: 'movePageRefused';
      readonly arrows: readonly PageArrowCrossing[];
      readonly anchors: readonly PageAnchorCrossing[];
      readonly onGoToArrow: (arrowId: string) => void;
      readonly onGoToMarking: (anchor: PageAnchorCrossing) => void;
    };

export interface EditorDialogs {
  readonly current: EditorDialog | null;
  /** The open dialog's slot (`DialogSlotContext`): who opened it, inherited on a switch. */
  readonly slot: DialogSlot | null;
  /** Opens; with a dialog open, switches to this one (focus returns to whoever opened the first). */
  show(dialog: EditorDialog): void;
  close(): void;
  /**
   * The bar's Export button (which fills it): the focus return of the export dialog,
   * opened after generating the zip with the button disabled.
   */
  readonly exportButton: RefObject<HTMLButtonElement | null>;
  requestDeleteImage(image: ProjectContainer): void;
  /** In cascade asks for confirmation; simple, does not (undo covers it). Locked item: does nothing. */
  requestDeleteMarking(marking: Marking): void;
  /**
   * With annotations asks for confirmation; without, deletes directly (undo covers it). Locked:
   * nothing.
   */
  requestDeleteArrow(arrow: Arrow): void;
  /** Several items: a single confirmation; if any locked one prevents it, does nothing. */
  requestDeleteItems(items: readonly ItemRef[]): void;
}

/**
 * Opens "Who are you?" (stage #4146, decision 13): once a writable project with at least one
 * readable profile has nobody signed (no remembered email that still matches a profile), and when
 * someone asks for it (the composer's button, the person menu). Never in a History view
 * (`session.remember` false) nor in a read-only project; it does not take the place of a dialog
 * that is already open.
 */
export function useWhoAreYouOpener(
  dialogs: Pick<EditorDialogs, 'current' | 'show'>,
): void {
  const { session, store } = useEditor();
  const { current, show } = dialogs;
  const who = session.who;
  const asked = who.asked.value;
  // What the opener already did for this project's identity: the editor is not remounted when
  // another project opens, so the counter and the "already shown" flag belong to `who`.
  const seen = useRef({ who, asked, shown: false });
  const due = who.needsChoice.value && session.remember && !store.readOnly.value;
  const free = current === null;
  useEffect(() => {
    if (seen.current.who !== who) seen.current = { who, asked, shown: false };
    const requested = asked !== seen.current.asked;
    seen.current.asked = asked;
    if (!due) seen.current.shown = false;
    // On its own it shows once per time the choice is due: closing another dialog does not bring it back.
    const automatic = due && free && !seen.current.shown;
    if (automatic) seen.current.shown = true;
    if (requested || automatic) show({ kind: 'whoAreYou' });
    // `show` is stable per render of the host; the triggers are the values below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [who, due, free, asked]);
}

/**
 * Opens "Mentions to you" (stage #4149, MN6, decision 22): once per project opening, at the first moment the current
 * person is known (after "Who are you?" closes with a person) and no other dialog is open, and only when something is
 * new. "Just read for now", a History view (no memory on this device: `mentions.email` is `null`) and a project with
 * nothing new open nothing; items that load after the person is known (thread messages) still open it, once.
 */
export function useMentionsOpener(
  dialogs: Pick<EditorDialogs, 'current' | 'show'>,
): void {
  const { mentions } = useEditor();
  const { current, show } = dialogs;
  const email = mentions.email.value;
  const count = mentions.newCount.value;
  const free = current === null;
  // The editor is not remounted when another project opens: the flag belongs to the project's inbox.
  const done = useRef({ mentions, shown: false });
  useEffect(() => {
    if (done.current.mentions !== mentions) done.current = { mentions, shown: false };
    // The chance is spent only when it opens: thread messages load after the person is known, so an empty inbox waits.
    if (done.current.shown || email === null || !free || count === 0) return;
    done.current.shown = true;
    show({ kind: 'mentions' });
    // `show` is stable per render of the host; the triggers are the values below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mentions, email, free, count]);
}

export function useEditorDialogs(): EditorDialogs {
  const { store, actions, ui, session } = useEditor();
  const dialogs = useDialogSlot<EditorDialog>();
  const exportButton = useRef<HTMLButtonElement>(null);
  const { show } = dialogs;

  return {
    current: dialogs.current,
    slot: dialogs.slot,
    show,
    close: dialogs.close,
    exportButton,
    requestDeleteImage: (image) => {
      const project = store.project.peek();
      // Locked (or with a locked marking): nothing to confirm, the model would refuse.
      if (!project || !canDeleteImage(project, image.id)) return;
      // In a perspective, deleting a root is Full only: say so now instead of confirming a refusal.
      if (principalOnly(project, session.perspective.id.peek(), 'delete', [image.id])) {
        showToast(ui, t('perspective.principalOnly'));
        return;
      }
      show({ kind: 'deleteImage', image });
    },
    requestDeleteMarking: (marking) => {
      const project = store.project.peek();
      if (!project || !canDeleteMarking(project, marking.id)) return;
      const impact = markingDeletionImpact(project, marking.id);
      if (
        impact.descendants > 0 ||
        impact.annotations > 0 ||
        impact.containers > 0 ||
        impact.arrows > 0
      ) {
        show({ kind: 'deleteMarking', marking });
      } else if (actions.removeMarking(marking.id).ok) {
        ui.selection.value = null;
      }
    },
    requestDeleteArrow: (arrow) => {
      const project = store.project.peek();
      if (!project || !canEditArrow(project, arrow.id)) return;
      if (arrowDeletionImpact(project, arrow.id).annotations > 0) {
        show({ kind: 'deleteArrow', arrow });
      } else if (actions.removeArrow(arrow.id).ok) {
        ui.selection.value = null;
      }
    },
    requestDeleteItems: (items) => {
      const project = store.project.peek();
      if (!project || !canDeleteItems(project, items)) return;
      show({ kind: 'deleteItems', items });
    },
  };
}
