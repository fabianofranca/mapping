import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { t } from '../../i18n';
import {
  nameInitials,
  peopleDirectory,
  personColorFor,
  type DirectoryAuthor,
  type PeopleDirectory,
  type Person,
} from '../../model';
import { identity } from '../../store/identity';
import { ActionMenu, type ActionMenuItem } from '../ActionMenu';
import { Button } from '../controls';
import { Dialog } from '../Dialog';
import { useEditor } from '../EditorContext';
import { useReconnect } from '../useReconnect';
import { Avatar, PersonAvatar } from './Avatar';
import { ProfileForm } from './ProfileForm';

// The People dialog (stage #4146, PE5, decision 16): the project's profiles and the authors who
// have none, each with Avatar, name, role and email; a ⋯ menu to edit any profile, remove one
// (with confirmation) or create a profile for an author. A read-only project only lists.

interface PeopleDialogProps {
  readonly onClose: () => void;
  /** Opens Settings at the Shared folder section (stage #4378, decision 35). */
  readonly onOpenSettings?: () => void;
}

type Mode =
  | { readonly kind: 'list' }
  | { readonly kind: 'edit'; readonly person: Person }
  | {
      readonly kind: 'create';
      readonly prefill: { readonly name: string; readonly email: string };
    }
  | { readonly kind: 'remove'; readonly person: Person };

/** For each profile that shares its email with others, the names of the others ("Same email as …"). */
function duplicateNames(directory: PeopleDirectory): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const group of directory.duplicates) {
    for (const person of group.people) {
      const others = group.people.filter((p) => p.id !== person.id).map((p) => p.name);
      out.set(person.id, others.join(', '));
    }
  }
  return out;
}

interface RowProps {
  readonly avatar: ComponentChildren;
  readonly name: string;
  readonly detail: string | null;
  readonly email: string;
  readonly note?: string | null;
  readonly actions: readonly ActionMenuItem[] | null;
}

/** One person or author: avatar, text and, when allowed, the ⋯ menu. */
function Row({ avatar, name, detail, email, note, actions }: RowProps) {
  return (
    <li class="people-row">
      {avatar}
      <span class="people-row-text">
        <span class="people-row-name">{name}</span>
        {detail !== null && <span class="people-row-detail muted">{detail}</span>}
        <span class="people-row-email muted">{email}</span>
        {note && <span class="people-row-note">{note}</span>}
      </span>
      {actions !== null && (
        <ActionMenu label={t('people.actions', { name })} items={actions} />
      )}
    </li>
  );
}

function AuthorRow({
  author,
  actions,
}: {
  readonly author: DirectoryAuthor;
  readonly actions: readonly ActionMenuItem[] | null;
}) {
  return (
    <Row
      avatar={
        <Avatar
          name={author.name}
          initials={nameInitials(author.name)}
          color={personColorFor(author.email)}
        />
      }
      name={author.name}
      detail={t('who.noProfile')}
      email={author.email}
      actions={actions}
    />
  );
}

function RemoveConfirm({
  person,
  onCancel,
  onRemoved,
}: {
  readonly person: Person;
  readonly onCancel: () => void;
  readonly onRemoved: () => void;
}) {
  const { session } = useEditor();
  const [failed, setFailed] = useState(false);
  const remove = async () => {
    const outcome = await session.people.remove(person.id);
    if (outcome.ok) onRemoved();
    else setFailed(true);
  };
  return (
    <Dialog
      title={t('people.removeTitle', { name: person.name })}
      alert
      onCancel={onCancel}
      actions={
        <>
          <Button autofocus onClick={onCancel}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" onClick={() => void remove()}>
            {t('people.removeConfirm')}
          </Button>
        </>
      }
    >
      <p>{t('people.removeMessage')}</p>
      {failed && (
        <p class="field-error" role="alert">
          {t('people.removeFailed')}
        </p>
      )}
    </Dialog>
  );
}

function ProfileStep({
  mode,
  onBack,
}: {
  readonly mode: Extract<Mode, { kind: 'edit' | 'create' }>;
  readonly onBack: () => void;
}) {
  const { session } = useEditor();
  const editing = mode.kind === 'edit';
  const before = mode.kind === 'edit' ? mode.person : null;
  return (
    <Dialog
      title={t(editing ? 'people.editTitle' : 'people.createTitle')}
      size="md"
      onCancel={onBack}
      actions={null}
    >
      <ProfileForm
        person={editing ? mode.person : undefined}
        prefill={editing ? undefined : mode.prefill}
        submitLabel={t(editing ? 'people.save' : 'people.create')}
        autoFocusName
        onCancel={onBack}
        onSaved={(saved) => {
          if (before) session.who.profileEdited(before, saved);
          onBack();
        }}
      />
    </Dialog>
  );
}

function ProfileRows({
  directory,
  editable,
  setMode,
}: {
  readonly directory: PeopleDirectory;
  readonly editable: boolean;
  readonly setMode: (mode: Mode) => void;
}) {
  const same = duplicateNames(directory);
  return (
    <ul class="people-list" aria-label={t('people.profiles')}>
      {directory.profiles.map((person) => (
        <Row
          key={person.id}
          avatar={<PersonAvatar person={person} />}
          name={person.name}
          detail={person.role}
          email={person.email}
          note={
            same.has(person.id)
              ? t('people.sameEmail', { name: same.get(person.id)! })
              : null
          }
          actions={
            editable
              ? [
                  {
                    label: t('people.edit'),
                    onSelect: () => setMode({ kind: 'edit', person }),
                  },
                  {
                    label: t('people.remove'),
                    danger: true,
                    onSelect: () => setMode({ kind: 'remove', person }),
                  },
                ]
              : null
          }
        />
      ))}
    </ul>
  );
}

/** The rows with the ⋯ menus; a read-only project passes `editable` false and gets no actions. */
function PeopleRows({
  directory,
  editable,
  setMode,
}: {
  readonly directory: PeopleDirectory;
  readonly editable: boolean;
  readonly setMode: (mode: Mode) => void;
}) {
  const authorActions = (author: DirectoryAuthor): readonly ActionMenuItem[] | null =>
    editable
      ? [
          {
            label: t('people.createProfile'),
            onSelect: () =>
              setMode({
                kind: 'create',
                prefill: { name: author.name, email: author.email },
              }),
          },
        ]
      : null;
  return (
    <>
      {directory.profiles.length > 0 && (
        <ProfileRows directory={directory} editable={editable} setMode={setMode} />
      )}
      {directory.authors.length > 0 && (
        <>
          <h3 class="who-heading">{t('who.fromConversations')}</h3>
          <ul class="people-list" aria-label={t('who.fromConversations')}>
            {directory.authors.map((author) => (
              <AuthorRow
                key={author.email}
                author={author}
                actions={authorActions(author)}
              />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

/** The shared-folder statuses in which the project's people cannot be reached. */
const isNotConnected = (status: string): boolean =>
  status === 'no-folder' || status === 'permission' || status === 'wrong-folder';

function NotConnectedLine({
  status,
  path,
}: {
  readonly status: string;
  readonly path: string;
}) {
  const { shared } = useEditor().session;
  const allow = status === 'permission';
  const { wrong, act } = useReconnect(shared, allow);
  return (
    <div class="people-shared">
      <p class="muted">
        {t('people.shared.notConnected', { path })}
        {wrong && <span>{` ${t('shared.wrongPick')}`}</span>}
      </p>
      {(allow || shared.supported()) && (
        <Button onClick={() => void act()}>
          {t(allow ? 'shared.allow' : 'shared.connect')}
        </Button>
      )}
    </div>
  );
}

/**
 * Where the people come from (stage #4378, decision 35): a folder project without a declaration
 * points to Settings; with the shared folder connected it says so; not connected it says that too
 * and offers the same button as the notice.
 */
function SharedLine({
  onOpenSettings,
}: {
  readonly onOpenSettings: (() => void) | undefined;
}) {
  const { session, open, store } = useEditor();
  if (open.kind !== 'folder' || store.readOnly.value) return null;
  const { shared } = session;
  const status = shared.status.value;
  const path = shared.link.value?.path ?? '';
  if (status === 'connected')
    return <p class="muted people-shared">{t('people.shared.connected', { path })}</p>;
  if (isNotConnected(status)) return <NotConnectedLine status={status} path={path} />;
  if (!onOpenSettings) return null;
  return (
    <div class="people-shared">
      <p class="muted">{t('people.shared.invite')}</p>
      <Button onClick={onOpenSettings}>{t('people.shared.openSettings')}</Button>
    </div>
  );
}

export function PeopleDialog({ onClose, onOpenSettings }: PeopleDialogProps) {
  const { session, store } = useEditor();
  const [mode, setMode] = useState<Mode>({ kind: 'list' });
  const directory = peopleDirectory(
    session.people.list.value,
    session.threads.list.value,
  );
  const back = () => setMode({ kind: 'list' });
  const sharedStatus = session.shared.status.value;
  // Not connected, the project has no people to edit and no profile to create (decision 35).
  const notConnected = isNotConnected(sharedStatus);

  if (mode.kind === 'edit' || mode.kind === 'create')
    return <ProfileStep mode={mode} onBack={back} />;
  if (mode.kind === 'remove')
    return <RemoveConfirm person={mode.person} onCancel={back} onRemoved={back} />;

  const empty = directory.profiles.length === 0 && directory.authors.length === 0;
  return (
    <Dialog
      title={t('people.title')}
      size="md"
      onCancel={onClose}
      actions={<Button onClick={onClose}>{t('common.close')}</Button>}
    >
      <p class="muted">{t('people.warning')}</p>
      <SharedLine onOpenSettings={onOpenSettings} />
      {empty && <p>{t('people.empty')}</p>}
      <PeopleRows
        directory={directory}
        editable={!store.readOnly.value && !notConnected}
        setMode={setMode}
      />
    </Dialog>
  );
}

/**
 * One profile in its own dialog (the person menu): `personId` edits that profile; `null` creates
 * the signed-in person's profile, filled in with the Settings identity, and signs as it. A profile
 * that no longer exists (removed on another machine) closes the dialog: it never falls into create mode.
 */
export function ProfileDialog({
  personId,
  onClose,
}: {
  readonly personId: string | null;
  readonly onClose: () => void;
}) {
  const { session } = useEditor();
  const person = personId === null ? undefined : session.people.get(personId);
  const settings = identity.value;
  const who = session.who;
  const gone = personId !== null && !person;
  useEffect(() => {
    if (gone) onClose();
  }, [gone, onClose]);
  if (gone) return null;
  return (
    <Dialog
      title={t(person ? 'people.editTitle' : 'people.createTitle')}
      size="md"
      onCancel={onClose}
      actions={null}
    >
      <ProfileForm
        person={person ?? undefined}
        prefill={person ? undefined : (settings ?? undefined)}
        submitLabel={t(person ? 'people.save' : 'people.create')}
        autoFocusName
        onCancel={onClose}
        onSaved={(saved) => {
          if (person) who.profileEdited(person, saved);
          else who.choosePerson(saved, true);
          onClose();
        }}
      />
    </Dialog>
  );
}
