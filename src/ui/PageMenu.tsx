import { useRef, useState } from 'preact/hooks';
import type { EditorDialogs } from '../app/useEditorDialogs';
import { t } from '../i18n';
import { Button, TextField } from './controls';
import { useEditor } from './EditorContext';
import { Icon } from './icons';
import { filterPages, isSearchKey } from './pageFilter';
import { pageItemsText } from './pageItemsText';
import { PickerList, PickerOption } from './PickerList';
import { Popover } from './Popover';

// Page menu of the canvas bar (stage #883, PG2, decision 9), beside the perspective picker: the
// button shows the open page and the list has every page, in order, with the count of items of each
// and the open one marked. "New page…" opens Manage pages with the create field focused; "Manage
// pages…" opens it plain. Always visible, even with one page; the review does not lock it. In the
// review's Proposed view it lists the pages of the preview, with the "New in this proposal" tag on a
// page that only the proposal creates (stage #2177, PF3, decision 14).

const STOPS = 'input[type="search"], [role="option"], .page-action';
const LIST_ID = 'page-list-box';

interface RowProps {
  readonly name: string;
  readonly count: number;
  /** The page only the proposal creates (the review's Proposed view). */
  readonly created: boolean;
  readonly selected: boolean;
  /** The row Enter opens from the filter field. */
  readonly firstMatch: boolean;
  readonly onPick: () => void;
}

function Row({ name, count, created, selected, firstMatch, onPick }: RowProps) {
  return (
    <PickerOption
      rowClass="page-row"
      name={name}
      selected={selected}
      firstMatch={firstMatch}
      onPick={onPick}
    >
      <span class="page-row-trail">
        {created && <span class="page-row-tag">{t('page.picker.created')}</span>}
        <span class="page-row-count">{pageItemsText(count)}</span>
      </span>
    </PickerOption>
  );
}

interface ListProps {
  readonly dialogs: EditorDialogs;
  readonly close: () => void;
}

function PageList({ dialogs, close }: ListProps) {
  const { session } = useEditor();
  const [query, setQuery] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const pages = filterPages(session.page.pages.value, query);
  const openId = session.page.id.value;
  const counts = session.page.rootCounts.value;
  const created = session.page.createdByProposal.value;

  const run = (focus?: { readonly kind: 'create' }) => {
    close();
    dialogs.show(focus ? { kind: 'managePages', focus } : { kind: 'managePages' });
  };

  const open = (id: string) => {
    close();
    session.page.open(id);
  };

  // Typing on a row or action goes into the field (decision 2).
  const onKey = (e: KeyboardEvent) => {
    if (e.target === field.current || !isSearchKey(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setQuery((q) => q + e.key);
    field.current?.focus();
  };

  // Enter opens the first match; Esc with text clears it instead of closing the menu (decision 4).
  const onFieldKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && pages[0]) {
      e.preventDefault();
      open(pages[0].id);
    } else if (e.key === 'Escape' && query !== '') {
      e.preventDefault();
      e.stopPropagation();
      setQuery('');
    }
  };

  return (
    <PickerList
      class="page-list"
      onKey={onKey}
      listId={LIST_ID}
      head={
        <TextField
          type="search"
          inputRef={field}
          value={query}
          aria-label={t('page.picker.search')}
          placeholder={t('page.picker.search')}
          aria-controls={LIST_ID}
          autocomplete="off"
          onInput={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={onFieldKey}
        />
      }
      label={t('page.picker.list')}
      stops={STOPS}
      actionsClass="page-actions"
      actions={
        <>
          <Button class="page-action" onClick={() => run({ kind: 'create' })}>
            {t('page.picker.new')}
          </Button>
          <Button class="page-action" onClick={() => run()}>
            {t('page.picker.manage')}
          </Button>
        </>
      }
    >
      {pages.length === 0 && (
        <p class="page-empty" role="status">
          {t('page.picker.noMatch', { query })}
        </p>
      )}
      {pages.map((page, index) => (
        <Row
          key={page.id}
          name={page.name}
          count={counts.get(page.id) ?? 0}
          created={created.has(page.id)}
          selected={page.id === openId}
          firstMatch={index === 0 && query !== ''}
          onPick={() => open(page.id)}
        />
      ))}
    </PickerList>
  );
}

export function PageMenu({ dialogs }: { readonly dialogs: EditorDialogs }) {
  const { session } = useEditor();
  const openId = session.page.id.value;
  const name = session.page.pages.value.find((p) => p.id === openId)?.name ?? '';
  return (
    <Popover
      class="page-picker"
      label={t('page.picker.list')}
      trigger={({ open, toggle }) => (
        /* Exception to Button: select-like trigger (menu-trigger) (docs/DESIGN-SYSTEM.md, "Loose buttons") */
        <button
          type="button"
          class="menu-trigger page-trigger"
          aria-label={t('page.picker.label', { name })}
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={toggle}
        >
          <Icon name="file" />
          <span class="page-trigger-name">{name}</span>
          <Icon name="chevronDown" />
        </button>
      )}
    >
      {(close) => <PageList dialogs={dialogs} close={close} />}
    </Popover>
  );
}
