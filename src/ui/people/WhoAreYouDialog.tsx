import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { t } from '../../i18n';
import {
  nameInitials,
  normalizeEmail,
  peopleDirectory,
  personColorFor,
  type DirectoryAuthor,
  type Person,
} from '../../model';
import { identity } from '../../store/identity';
import { Button, Choice } from '../controls';
import { Dialog } from '../Dialog';
import { useEditor } from '../EditorContext';
import { Avatar, PersonAvatar } from './Avatar';
import { ProfileForm } from './ProfileForm';

// "Who are you?" (stage #4146, PE4, decision 13): on opening a project that has people, pick a
// profile, "I'm new here…" (create one) or "Just read for now". Not a login: anyone may pick any
// profile; the choice only signs what the person writes.

interface WhoAreYouDialogProps {
  /** Closes the dialog (after choosing, creating or dismissing). */
  readonly onClose: () => void;
}

/** The profile with the Settings email comes first (it is the likeliest "me"), the rest keep the directory order. */
function orderedProfiles(
  profiles: readonly Person[],
  settingsEmail: string | undefined,
): readonly Person[] {
  const mine = normalizeEmail(settingsEmail);
  if (mine === '') return profiles;
  const first = profiles.filter((p) => normalizeEmail(p.email) === mine);
  return [...first, ...profiles.filter((p) => normalizeEmail(p.email) !== mine)];
}

interface RowProps {
  readonly onChoose: () => void;
  readonly first?: boolean;
  readonly avatar: ComponentChildren;
  readonly name: string;
  readonly detail: string | null;
  readonly email: string;
}

/** One choice: avatar, name, role (or "No profile") and email, all inside one button. */
function ChoiceRow({ onChoose, first, avatar, name, detail, email }: RowProps) {
  return (
    <li>
      <Button variant="ghost" class="who-row" autofocus={first} onClick={onChoose}>
        {avatar}
        <span class="who-row-text">
          <span class="who-row-name">{name}</span>
          {detail !== null && <span class="who-row-detail muted">{detail}</span>}
          <span class="who-row-email muted">{email}</span>
        </span>
      </Button>
    </li>
  );
}

function AuthorRow({
  author,
  onChoose,
}: {
  readonly author: DirectoryAuthor;
  readonly onChoose: () => void;
}) {
  return (
    <ChoiceRow
      onChoose={onChoose}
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
    />
  );
}

export function WhoAreYouDialog({ onClose }: WhoAreYouDialogProps) {
  const { session } = useEditor();
  const who = session.who;
  const [mode, setMode] = useState<'list' | 'new'>('list');
  const [remember, setRemember] = useState(true);
  const directory = peopleDirectory(
    session.people.list.value,
    session.threads.list.value,
  );
  const settings = identity.value;
  const profiles = orderedProfiles(directory.profiles, settings?.email);

  // Esc and the close button: with nobody signed it is "Just read for now"; while someone is signed
  // (the dialog was opened to switch) it only closes and keeps who signs. The "Just read for now"
  // button always leaves no identity.
  const dismiss = () => {
    if (who.effective.peek() === null) who.readOnlyForNow();
    onClose();
  };
  const pick = (action: () => void) => {
    action();
    onClose();
  };

  if (mode === 'new') {
    return (
      <Dialog
        title={t('who.newTitle')}
        size="md"
        onCancel={() => setMode('list')}
        actions={<Button onClick={() => setMode('list')}>{t('who.back')}</Button>}
      >
        <ProfileForm
          prefill={settings ?? undefined}
          submitLabel={t('who.create')}
          autoFocusName
          onCancel={() => setMode('list')}
          onSaved={(person) => pick(() => who.choosePerson(person, remember))}
        />
      </Dialog>
    );
  }

  return (
    <Dialog
      title={t('who.title')}
      size="md"
      onCancel={dismiss}
      actions={
        <>
          <Choice
            label={t('who.remember')}
            checked={remember}
            onChange={(e) => setRemember(e.currentTarget.checked)}
          />
          <Button onClick={() => pick(() => who.readOnlyForNow())}>
            {t('who.readOnly')}
          </Button>
          <Button variant="primary" onClick={() => setMode('new')}>
            {t('who.new')}
          </Button>
        </>
      }
    >
      <p class="muted">{t('who.intro')}</p>
      <ul class="who-list" aria-label={t('who.profiles')}>
        {profiles.map((person, index) => (
          <ChoiceRow
            key={person.id}
            first={index === 0}
            onChoose={() => pick(() => who.choosePerson(person, remember))}
            avatar={<PersonAvatar person={person} />}
            name={person.name}
            detail={person.role}
            email={person.email}
          />
        ))}
      </ul>
      {directory.authors.length > 0 && (
        <>
          <h3 class="who-heading">{t('who.fromConversations')}</h3>
          <ul class="who-list" aria-label={t('who.fromConversations')}>
            {directory.authors.map((author) => (
              <AuthorRow
                key={author.email}
                author={author}
                onChoose={() =>
                  pick(() =>
                    who.chooseAuthor(
                      { name: author.name, email: author.email },
                      remember,
                    ),
                  )
                }
              />
            ))}
          </ul>
        </>
      )}
    </Dialog>
  );
}
