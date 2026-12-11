import { t } from '../i18n';
import type { AuthorStamp } from '../model';
import { locale } from '../store/settings';
import { AuthorAvatar, useAuthorFace } from './people/AuthorAvatar';
import { formatFullDate, formatWhen } from './review/format';

// The authorship lines of Details (stage #4196, decision 19): who created the marking or arrow and,
// when it exists, who last edited it, each with the face, the name and the date.

interface AuthorshipLineProps {
  readonly created?: AuthorStamp;
  readonly edited?: AuthorStamp;
}

type Kind = 'created' | 'edited';

interface RowProps {
  readonly kind: Kind;
  readonly stamp: AuthorStamp;
}

/** A stamp with an identified person: the face, the current name and the date. */
function SignedRow({ kind, stamp }: RowProps) {
  const lang = locale.value;
  const by = stamp.by!;
  const author = { kind: 'human' as const, name: by.name, email: by.email };
  const { face } = useAuthorFace(author);
  const full = formatFullDate(stamp.at, lang);
  const label = t(
    kind === 'created' ? 'authorship.createdByName' : 'authorship.editedByName',
    {
      name: face.name,
      date: full,
    },
  );
  return (
    <div class="authorship-row" role="group" aria-label={label}>
      <span class="authorship-label">
        {t(kind === 'created' ? 'authorship.createdBy' : 'authorship.editedBy')}
      </span>
      <AuthorAvatar author={author} size="sm" />
      <span class="authorship-name">{face.name}</span>
      <span class="authorship-sep" aria-hidden="true">
        ·
      </span>
      <span class="authorship-when" title={full}>
        {formatWhen(stamp.at, new Date(), lang)}
      </span>
    </div>
  );
}

/** A stamp nobody signed: only "Created <when>" or "Edited <when>", with no face. */
function AnonymousRow({ kind, stamp }: RowProps) {
  const lang = locale.value;
  const full = formatFullDate(stamp.at, lang);
  const when = formatWhen(stamp.at, new Date(), lang);
  return (
    <div
      class="authorship-row"
      role="group"
      aria-label={t(`authorship.${kind}At`, { date: full })}
    >
      <span class="authorship-when" title={full}>
        {t(`authorship.${kind}`, { when })}
      </span>
    </div>
  );
}

function AuthorshipRow({ kind, stamp }: RowProps) {
  return stamp.by ? (
    <SignedRow kind={kind} stamp={stamp} />
  ) : (
    <AnonymousRow kind={kind} stamp={stamp} />
  );
}

/** The "Created by …" line and, when the item was edited, the "Edited by …" line; nothing without stamps. */
export function AuthorshipLine({ created, edited }: AuthorshipLineProps) {
  if (!created && !edited) return null;
  return (
    <div class="authorship">
      {created && <AuthorshipRow kind="created" stamp={created} />}
      {edited && <AuthorshipRow kind="edited" stamp={edited} />}
    </div>
  );
}
