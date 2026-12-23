import { t } from '../i18n';
import type { AuthorStamp } from '../model';
import { locale } from '../store/settings';
import { AuthorAvatar, useAuthorFaces } from './people/AuthorAvatar';
import { FaceTip } from './people/FaceTip';
import { formatFullDate, formatWhen } from './review/format';
import { useAuthorshipFit } from './useAuthorshipFit';

// The authorship line of Details (stage #4196, decision 19): who created the marking or arrow and,
// when it exists, who last edited it, each with the face, the name and the date. Both share one
// line; when the names do not fit, only the face and the date stay (stage #5758, decisions 67-71).

interface AuthorshipLineProps {
  readonly created?: AuthorStamp;
  readonly edited?: AuthorStamp;
}

type Kind = 'created' | 'edited';

interface RowProps {
  readonly kind: Kind;
  readonly stamp: AuthorStamp;
}

interface SignedRowProps extends RowProps {
  /** The author's current name (their profile's, when there is one). */
  readonly name: string;
  readonly compact: boolean;
}

function authorOf(stamp: AuthorStamp | undefined) {
  return stamp?.by
    ? { kind: 'human' as const, name: stamp.by.name, email: stamp.by.email }
    : null;
}

/** A stamp with an identified person: the face, the current name and the date. */
function SignedRow({ kind, stamp, name, compact }: SignedRowProps) {
  const lang = locale.value;
  const author = authorOf(stamp)!;
  const full = formatFullDate(stamp.at, lang);
  const label = t(
    kind === 'created' ? 'authorship.createdByName' : 'authorship.editedByName',
    { name, date: full },
  );
  return (
    <div class="authorship-row" role="group" aria-label={label}>
      <span class="authorship-label">
        {t(kind === 'created' ? 'authorship.createdBy' : 'authorship.editedBy')}
      </span>
      <FaceTip name={name} compact={compact}>
        <AuthorAvatar author={author} size="sm" />
      </FaceTip>
      <span class="authorship-name" hidden={compact}>
        {name}
      </span>
      <span class="authorship-sep" aria-hidden="true" hidden={compact}>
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

/** The "Created by …" part and, when the item was edited, the "Edited by …" one; nothing without stamps. */
export function AuthorshipLine({ created, edited }: AuthorshipLineProps) {
  const { ref, compact } = useAuthorshipFit();
  const parts = (
    [
      ['created', created],
      ['edited', edited],
    ] as const
  ).flatMap(([kind, stamp]) => (stamp ? [{ kind, stamp, author: authorOf(stamp) }] : []));
  // Read here, not in each part: a change of name re-renders the line, which measures again.
  const faces = useAuthorFaces(parts.flatMap((p) => p.author ?? []));
  if (parts.length === 0) return null;
  let signed = 0;
  return (
    <div ref={ref} class={compact ? 'authorship is-compact' : 'authorship'}>
      {parts.map(({ kind, stamp, author }) =>
        author ? (
          <SignedRow
            key={kind}
            kind={kind}
            stamp={stamp}
            name={faces[signed++]!.face.name}
            compact={compact}
          />
        ) : (
          <AnonymousRow key={kind} kind={kind} stamp={stamp} />
        ),
      )}
    </div>
  );
}
