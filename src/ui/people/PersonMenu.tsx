import { t } from '../../i18n';
import { nameInitials, peopleDirectory, personColorFor, personFor } from '../../model';
import { Button, IconButton } from '../controls';
import { useEditor } from '../EditorContext';
import { Popover } from '../Popover';
import { Avatar, PersonAvatar } from './Avatar';

// The person button of the main bar and its menu (stage #4146, PE5, decision 15): who signs in
// this project, switch person, edit my profile and the People dialog. Opening a dialog is the
// host's job (`onOpen`), like the other main bar buttons.

/** What the menu asks the host to open. `personId: null` creates the signed-in person's profile. */
export type PersonMenuDialog =
  | { readonly kind: 'people' }
  | { readonly kind: 'profile'; readonly personId: string | null };

interface PersonMenuProps {
  readonly onOpen: (dialog: PersonMenuDialog) => void;
}

interface MenuItemProps {
  readonly label: string;
  readonly onSelect: () => void;
}

function Item({
  label,
  onSelect,
  close,
}: MenuItemProps & { readonly close: () => void }) {
  return (
    <button
      type="button"
      role="menuitem"
      class="action-menu-item"
      onClick={() => {
        close();
        onSelect();
      }}
    >
      {label}
    </button>
  );
}

export function PersonMenu({ onOpen }: PersonMenuProps) {
  const { session, store } = useEditor();
  const who = session.who;
  const people = session.people.list.value;
  const directory = peopleDirectory(people, session.threads.list.value);
  const me = who.effective.value;
  const profile = me === null ? null : personFor(directory, me.email);
  const hasPeople = people.length > 0;
  const writable = !store.readOnly.value;

  const detail = profile
    ? (profile.role ?? profile.email)
    : hasPeople
      ? t('who.noProfile')
      : t('person.thisDevice');

  return (
    <Popover
      class="person-menu"
      role="menu"
      label={t('person.who')}
      align="end"
      trigger={({ open, toggle }) =>
        me === null ? (
          <IconButton
            icon="person"
            size="sm"
            label={t('person.who')}
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={toggle}
          />
        ) : (
          <Button
            variant="ghost"
            size="sm"
            class="person-button"
            aria-label={t('person.signedAs', { name: me.name })}
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={toggle}
          >
            {profile ? (
              <PersonAvatar person={profile} size="sm" />
            ) : (
              <Avatar
                name={me.name}
                initials={nameInitials(me.name)}
                color={personColorFor(me.email)}
                size="sm"
              />
            )}
          </Button>
        )
      }
    >
      {(close) => (
        <>
          {me !== null && (
            <div class="person-menu-header" role="presentation">
              <span class="person-menu-name">{me.name}</span>
              <span class="person-menu-detail muted">{detail}</span>
            </div>
          )}
          {hasPeople && (
            <Item
              close={close}
              label={t('person.menu.switch')}
              onSelect={() => who.ask()}
            />
          )}
          {profile && writable && (
            <Item
              close={close}
              label={t('person.menu.edit')}
              onSelect={() => onOpen({ kind: 'profile', personId: profile.id })}
            />
          )}
          {!hasPeople && writable && (
            <Item
              close={close}
              label={t('person.menu.create')}
              onSelect={() => onOpen({ kind: 'profile', personId: null })}
            />
          )}
          <Item
            close={close}
            label={t('person.menu.people')}
            onSelect={() => onOpen({ kind: 'people' })}
          />
        </>
      )}
    </Popover>
  );
}
