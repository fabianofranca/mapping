import { t } from '../../i18n';
import type { Proposal, ProposalPerson } from '../../model';
import { decidersOf, type ProposalDecider } from '../../model/proposalView';
import { locale } from '../../store/settings';
import { Avatar } from '../people/Avatar';
import { useAuthorFace, useAuthorFaces } from '../people/AuthorAvatar';

// The faces of whoever decided in the review (stage #4168, decisions 13 to 19): a row of up to
// three faces and "+N" (the Proposals row and "Reviewed by"), one face with its name (the change
// popover) and one face named by what it did (What changes). The face of a `by` comes from the
// people directory by the email (`useAuthorFace`); without a profile, the stored name and initials.

/** How many faces show before "+N". */
export const DECIDER_FACES_MAX = 3;

// Display only: the face lookup takes a conversation author's shape; nothing here signs as anyone.
const HUMAN = 'human' as const;

const human = (by: ProposalPerson) => ({
  kind: HUMAN,
  name: by.name,
  email: by.email,
});

/** Up to three faces, then "+N". Its tooltip lists each person with the count; its name lists the people. */
export function DeciderFaces({
  deciders,
}: {
  readonly deciders: readonly ProposalDecider[];
}) {
  const faces = useAuthorFaces(deciders.map((d) => human(d.person)));
  if (deciders.length === 0) return null;
  const shown = faces.slice(0, DECIDER_FACES_MAX);
  const more = deciders.length - shown.length;
  const names = new Intl.ListFormat(locale.value, { type: 'conjunction' }).format(
    faces.map((f) => f.face.name),
  );
  const tip = faces
    .map((f, i) =>
      t('review.deciders.person', {
        name: f.face.name,
        count: (deciders[i] as ProposalDecider).count,
      }),
    )
    .join(', ');
  return (
    <span
      class="decider-faces"
      role="img"
      aria-label={t('review.deciders.label', { names })}
      title={tip}
    >
      {shown.map((f, i) => (
        <Avatar
          key={(deciders[i] as ProposalDecider).person.email}
          name={f.face.name}
          initials={f.face.initials}
          color={f.face.color}
          photoUrl={f.photoUrl}
          size="sm"
        />
      ))}
      {more > 0 && (
        <span class="decider-faces-more">
          {t('review.deciders.more', { count: more })}
        </span>
      )}
    </span>
  );
}

/** "Reviewed by" and the faces, at the proposal level; nothing when no decision has a `by`. */
export function ReviewedBy({ proposal }: { readonly proposal: Proposal }) {
  const deciders = decidersOf(proposal);
  if (deciders.length === 0) return null;
  return (
    <p class="review-reviewed-by">
      <span class="muted">{t('review.deciders.reviewedBy')}</span>
      <DeciderFaces deciders={deciders} />
    </p>
  );
}

/** The current name of a `by` (a profile's, or the stored one); `null` when there is no `by`. */
export function usePersonName(by: ProposalPerson | undefined): string | null {
  const { face } = useAuthorFace(human(by ?? { name: '', email: '' }));
  return by ? face.name : null;
}

/** A face and the person's name, side by side. */
export function PersonTag({ by }: { readonly by: ProposalPerson }) {
  const { face, photoUrl } = useAuthorFace(human(by));
  return (
    <span class="person-tag">
      <Avatar
        name={face.name}
        initials={face.initials}
        color={face.color}
        photoUrl={photoUrl}
        size="sm"
      />
      <b>{face.name}</b>
    </span>
  );
}

/** The face next to a decision, named by what it did: "Accepted by Ana Costa · <date>". */
export function DecisionFace({
  state,
  by,
  date,
}: {
  readonly state: 'accepted' | 'rejected';
  readonly by: ProposalPerson;
  readonly date: string;
}) {
  const { face, photoUrl } = useAuthorFace(human(by));
  const label = t(`review.decidedBy.${state}`, { name: face.name, date });
  return (
    <span class="decider-face" role="img" aria-label={label} title={label}>
      <Avatar
        name={face.name}
        initials={face.initials}
        color={face.color}
        photoUrl={photoUrl}
        size="sm"
      />
    </span>
  );
}
