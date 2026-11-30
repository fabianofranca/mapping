import { useComputed } from '@preact/signals';
import type { EditorDialogs } from '../app/useEditorDialogs';
import { t } from '../i18n';
import { Button } from './controls';
import { useEditor } from './EditorContext';
import { Icon } from './icons';
import { PickerList, PickerOption } from './PickerList';
import { Popover } from './Popover';
import { perspectiveContentText } from './perspectiveContentText';

// Perspective picker of the main bar (stage #659, PE3): the button shows the open one and
// who sees it; the list has the "For everyone" group (Main first) and "Only mine".

const STOPS = '[role="option"], .perspective-action';

interface RowProps {
  readonly name: string;
  readonly note: string;
  /** Items the perspective shows on the open page (stage #883, decision 7). */
  readonly pageCount: number;
  readonly selected: boolean;
  /** "New / Changed / Deleted in this proposal" (the review's Proposed view). */
  readonly tag?: Tag | null;
  readonly onPick: () => void;
}

type Tag = 'created' | 'changed' | 'deleted';

/** "N items on this page", "1 item on this page" or "nothing on this page". */
const pageCountText = (count: number): string =>
  count === 0
    ? t('page.perspectiveCount.none')
    : count === 1
      ? t('page.perspectiveCount.one')
      : t('page.perspectiveCount.many', { count });

function Row({ name, note, pageCount, selected, tag = null, onPick }: RowProps) {
  return (
    <PickerOption
      rowClass="perspective-row"
      name={name}
      selected={selected}
      disabled={tag === 'deleted'}
      onPick={onPick}
    >
      <span class="perspective-row-trail">
        <span class="perspective-row-page">{pageCountText(pageCount)}</span>
      </span>
      <span class="perspective-row-sub">
        {tag !== null && (
          <span class="perspective-row-tag">{t(`perspective.picker.${tag}`)}</span>
        )}
        <span class="perspective-row-note">{note}</span>
      </span>
    </PickerOption>
  );
}

interface ListProps {
  readonly dialogs: EditorDialogs;
  readonly close: () => void;
}

function PerspectiveList({ dialogs, close }: ListProps) {
  const { session, store, review } = useEditor();
  const project = store.committed.value;
  // The review's Proposed view lists the preview's perspectives (and the deleted ones, after them).
  const shownProject = review.derived.proposedProject.value ?? project;
  const inReview = review.proposalId.value !== null;
  const created = session.perspective.createdByProposal.value;
  const changed = session.perspective.changedByProposal.value;
  const deleted = session.perspective.deletedByProposal.value;
  const tagOf = (id: string): Tag | null =>
    created.has(id)
      ? 'created'
      : changed.has(id)
        ? 'changed'
        : deleted.has(id)
          ? 'deleted'
          : null;
  const openId = session.perspective.id.value;
  const localIds = session.perspective.localIds.value;
  const openPage = session.page.id.value;
  const pageCounts = session.page.perspectiveCounts.value;
  const completeCount = session.page.rootCounts.value.get(openPage) ?? 0;

  if (project === null) return null;
  const listed = session.perspective.perspectives.value;
  const shared = listed.filter((p) => !localIds.has(p.id));
  const mine = listed.filter((p) => localIds.has(p.id));
  /** The project that has the perspective: the preview's, or the committed one for a deleted one. */
  const homeOf = (id: string) =>
    shownProject?.perspectives.some((x) => x.id === id) ? shownProject : project;
  const pick = (id: string | null) => {
    close();
    session.perspective.open(id);
  };
  const run = (kind: 'newPerspective' | 'managePerspectives') => {
    close();
    dialogs.show({ kind });
  };

  return (
    <PickerList
      class="perspective-list"
      label={t('perspective.picker.list')}
      stops={STOPS}
      actionsClass="perspective-actions"
      actions={
        <>
          <Button
            class="perspective-action"
            disabled={inReview}
            onClick={() => run('newPerspective')}
          >
            {t('perspective.picker.new')}
          </Button>
          <Button
            class="perspective-action"
            disabled={inReview}
            onClick={() => run('managePerspectives')}
          >
            {t('perspective.picker.manage')}
          </Button>
        </>
      }
    >
      <div role="group" aria-label={t('perspective.picker.shared')}>
        <div class="perspective-group" aria-hidden="true">
          {t('perspective.picker.shared')}
        </div>
        <Row
          name={t('perspective.principal')}
          note={t('perspective.principalNote')}
          pageCount={completeCount}
          selected={openId === null}
          onPick={() => pick(null)}
        />
        {shared.map((p) => (
          <Row
            key={p.id}
            name={p.name}
            note={perspectiveContentText(homeOf(p.id), p)}
            pageCount={pageCounts.get(p.id) ?? 0}
            selected={openId === p.id}
            tag={tagOf(p.id)}
            onPick={() => pick(p.id)}
          />
        ))}
      </div>
      {mine.length > 0 && (
        <div role="group" aria-label={t('perspective.picker.mine')}>
          <div class="perspective-group" aria-hidden="true">
            {t('perspective.picker.mine')}
          </div>
          {mine.map((p) => (
            <Row
              key={p.id}
              name={p.name}
              note={t('perspective.noteMine', {
                content: perspectiveContentText(homeOf(p.id), p),
              })}
              pageCount={pageCounts.get(p.id) ?? 0}
              selected={openId === p.id}
              tag={tagOf(p.id)}
              onPick={() => pick(p.id)}
            />
          ))}
        </div>
      )}
    </PickerList>
  );
}

export function PerspectivePicker({ dialogs }: { readonly dialogs: EditorDialogs }) {
  const { session } = useEditor();
  const shown = useComputed(() => {
    const id = session.perspective.id.value;
    const name =
      id === null
        ? t('perspective.principal')
        : (session.perspective.perspectives.value.find((p) => p.id === id)?.name ??
          t('perspective.principal'));
    const who =
      id === null
        ? t('perspective.whoAll')
        : session.perspective.localIds.value.has(id)
          ? t('perspective.whoMine')
          : t('perspective.whoShared');
    return { name, who };
  });
  const { name, who } = shown.value;
  return (
    <Popover
      class="perspective-picker"
      label={t('perspective.picker.list')}
      trigger={({ open, toggle }) => {
        return (
          /* Exception to Button: select-like trigger (menu-trigger) (docs/DESIGN-SYSTEM.md, "Loose buttons") */
          <button
            type="button"
            class="menu-trigger perspective-trigger"
            aria-label={t('perspective.picker.label', { name, who })}
            aria-haspopup="listbox"
            aria-expanded={open}
            onClick={toggle}
          >
            <Icon name="perspective" />
            <span class="perspective-trigger-name">{name}</span>
            <span class="perspective-trigger-who">{who}</span>
            <Icon name="chevronDown" />
          </button>
        );
      }}
    >
      {(close) => <PerspectiveList dialogs={dialogs} close={close} />}
    </Popover>
  );
}
