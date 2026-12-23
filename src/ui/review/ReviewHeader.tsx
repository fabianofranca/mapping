import { useContext, useId, useState } from 'preact/hooks';
import { t, type TranslationKey } from '../../i18n';
import {
  changeLayerId,
  fieldLabel,
  fieldOf,
  projectIndex,
  renamedInChange,
  renamedType,
  reviewKey,
  summarizeDecisions,
  type Change,
  type Proposal,
  type ProposalIssue,
  type RenamedName,
  type ReviewTarget,
} from '../../model';
import { locale } from '../../store/settings';
import { Button, IconButton } from '../controls';
import { useEditor } from '../EditorContext';
import { Icon } from '../icons';
import { Notice } from '../Notice';
import {
  changeTitle,
  entityKindOf,
  entityLabel,
  entityName,
  markingName,
  targetName,
  type ReviewNames,
} from './changeText';
import { OpenMarkContext } from './ChangeMark';
import { DecisionControl, type DecisionValue } from './DecisionControl';
import { DecisionMark } from './DecisionMark';
import { Flag } from './Flag';
import { HeaderKind } from './HeaderKind';
import { MergeSide } from './MergeSide';
import { useMergeEnd } from './mergeEnd';
import { isMergeProposal, mergeCounts, mergeCountsText, proposalKey } from './mergeText';
import { removalFlag, removalListShown } from './removalState';
import { formatFullDate } from './format';
import { NoteField, useHasNote, useNotesAllowed } from './NoteField';
import { OpenNewer } from './ReviewLevels';
import { RevisionLine } from './RevisedFlag';
import {
  useDecidable,
  useDecide,
  useDecideSides,
  useReviewNames,
  useReviewOrigin,
} from './useReview';

// Header for what is selected in the review Details (HANDOFF-REVIEW-DETAILS 5.4, 5.5
// and 5.7, phase 9.6): what it is (changed, created or removed marking; image; proposal; the
// Project group), the three-state decision with the counts, whole-entity creation or removal,
// the invalid set with its two exits, the locked item, the "together" notice with Undo, the
// item note and the proposal status (applied or superseded). Nothing here computes a rule:
// everything comes from `review.derived`.

/** How many changes are listed in full in the short lists ("and N more"). */
const LIST_MAX = 4;

/** How many markings (or arrows) the "Accept also removes" list shows before "and N more". */
const REMOVAL_MAX = LIST_MAX * 3;

/** The "and N more" line of the marking and arrow lists truncated at `REMOVAL_MAX`. */
function MoreItem({ total }: { readonly total: number }) {
  if (total <= REMOVAL_MAX) return null;
  return <li class="muted">{t('review.panel.more', { count: total - REMOVAL_MAX })}</li>;
}

/** How many dependency names appear in the "together" notice. */
const TOGETHER_NAMES = 4;

// ---------------------------------------------------------------------------
// Texts per kind of item

/**
 * The header variant: changed, created or removed marking or image (the creation or
 * removal of the whole entity comes from the per-field index), the proposal or the Project group.
 * Each variant has its own label key (they are not built by interpolation: "Accept
 * marking" and "Accept removal" do not compose the same way in both languages).
 */
export type HeaderVariant =
  | 'marking'
  | 'markingCreate'
  | 'markingRemove'
  | 'image'
  | 'container'
  | 'imageCreate'
  | 'imageRemove'
  | 'proposal'
  | 'project'
  | 'canvas'
  | 'change';

const GROUP_VARIANTS: Partial<Record<ReviewTarget['level'], HeaderVariant>> = {
  proposal: 'proposal',
  project: 'project',
  canvas: 'canvas',
  change: 'change',
};

export function headerVariant(
  target: ReviewTarget,
  whole: Change | null | undefined,
  changes: readonly Change[] = [],
): HeaderVariant {
  const group = GROUP_VARIANTS[target.level];
  if (group !== undefined) return group;
  const base = target.level === 'image' ? 'image' : 'marking';
  if (whole?.kind === 'create') return `${base}Create`;
  if (whole?.kind === 'remove') return `${base}Remove`;
  // "Image changed" only when the proposal replaces the container's file or dimensions.
  if (base === 'image' && !changes.some(replacesImage)) return 'container';
  return base;
}

/** The change replaces the container's image (file, or size for one without a file). */
const replacesImage = (c: Change): boolean =>
  c.entity === 'image' && (c.field === 'file' || c.field === 'size');

/** Variant of the Accept/Reject labels (created and changed both decide "the marking"). */
function actionVariant(
  variant: HeaderVariant,
): Exclude<HeaderVariant, 'markingCreate' | 'imageCreate'> {
  if (variant === 'markingCreate') return 'marking';
  if (variant === 'imageCreate') return 'image';
  return variant;
}

// ---------------------------------------------------------------------------
// Problems of the accepted set

/** The entity's kind in lower case ("layer"), for the problem text. */
const kindText = (kind: Parameters<typeof entityLabel>[0]) =>
  entityLabel(kind).toLocaleLowerCase();

/**
 * What a change that writes an old name says (stage #5789, decision 25): the current label of the field
 * or type and, outside a merge review (which speaks of Ours and Theirs), what to do.
 */
export function renamedText(names: ReviewNames, renamed: RenamedName): string {
  const type = renamedType(names.current, renamed);
  const field = type && renamed.kind === 'field' ? fieldOf(type, renamed.to) : undefined;
  const to = field ? fieldLabel(field) : (type?.name ?? renamed.to);
  const sentence = t(`review.renamed.${renamed.kind}`, { from: renamed.from, to });
  return isMergeProposal(names.proposal)
    ? sentence
    : `${sentence} ${t('review.renamed.redo')}`;
}

/**
 * Text of a problem in the accepted set. It cites the entity by name (marking, image,
 * layer, annotation, specialization), never by id; with no name anywhere, by kind.
 */
export function issueText(names: ReviewNames, issue: ProposalIssue): string {
  if (issue.renamed) return renamedText(names, issue.renamed);
  const name = (id: string | undefined) => {
    if (id === undefined) return '';
    const found = entityName(names, id);
    if (found !== null) return found;
    const kind = entityKindOf(names, id);
    // Specialization and repository have a readable id (`sdui`, `android`): it is the name itself.
    if (
      kind === null ||
      kind === 'specialization' ||
      kind === 'platformRepo' ||
      kind === 'docRepo'
    )
      return id;
    return kindText(kind);
  };
  // The change cites a target that no longer exists (neither in the project nor in the proposal).
  if (issue.code === 'entity-missing' && entityName(names, issue.id) === null) {
    const kind = entityKindOf(names, issue.id);
    if (kind !== null) return t('review.issue.gone', { entity: kindText(kind) });
  }
  const params = { name: name(issue.id), other: name(issue.otherId) };
  switch (issue.code) {
    case 'rect-outside-parent':
      return t('review.issue.outsideParent', params);
    case 'rect-out-of-image':
      return t('review.issue.outOfImage', params);
    case 'images-overlap':
      return t('review.issue.imagesOverlap', params);
    case 'missing-specialization':
      return t('review.issue.missingSpecialization', params);
    case 'entity-missing':
    case 'entity-exists':
    case 'field-mismatch':
      return t('review.issue.doesNotFit', params);
    case 'proposal-closed':
      return t(proposalKey(names.proposal, 'issue.closed'));
    case 'missing-image':
      return t('review.issue.missingImage', params);
    case 'arrow-cross-page':
      return t(proposalKey(names.proposal, 'issue.crossPage'), params);
    case 'page-anchor-crossing':
      return t('review.issue.anchorCrossPage', params);
    case 'page-parent-mismatch':
      return t(proposalKey(names.proposal, 'issue.pageParent'), params);
    case 'style-missing':
      // A style that exists nowhere has no name: say "style", never its id.
      return t(proposalKey(names.proposal, 'issue.styleMissing'), {
        ...params,
        other: entityName(names, issue.otherId ?? '') ?? kindText('style'),
      });
    case 'style-type-mismatch':
      return t('review.issue.styleTypeMismatch', params);
    case 'style-on-free':
      return t('review.issue.styleOnFree', params);
    default:
      return t(proposalKey(names.proposal, 'issue.generic'), {
        ...params,
        code: issue.code,
      });
  }
}

/** "Accept the missing one(s)" / "Reject the causing one(s)": concrete form if only one. */
function exitLabel(
  names: ReviewNames,
  ids: readonly string[],
  many: TranslationKey,
  one: TranslationKey,
): string {
  const only =
    ids.length === 1 ? names.proposal.changes.find((c) => c.id === ids[0]) : null;
  return only
    ? t(one, { title: changeTitle(names, only) })
    : t(many, { count: ids.length });
}

/** The two exits of a problem, in the words of the review's origin. */
const ISSUE_EXITS = {
  agent: {
    acceptMany: 'review.issue.acceptMissing',
    acceptOne: 'review.issue.acceptOne',
    acceptIcon: 'check',
    rejectMany: 'review.issue.rejectCause',
    rejectOne: 'review.issue.rejectOne',
    rejectIcon: 'close',
  },
  merge: {
    acceptMany: 'review.merge.issue.theirsMissing',
    acceptOne: 'review.merge.issue.theirsOne',
    acceptIcon: 'merge',
    rejectMany: 'review.merge.issue.oursCause',
    rejectOne: 'review.merge.issue.oursOne',
    rejectIcon: 'merge',
  },
} as const;

export function IssueNotices({
  target,
  ids,
  open,
}: {
  readonly target: ReviewTarget;
  readonly ids: readonly string[];
  readonly open: boolean;
}) {
  const { review } = useEditor();
  const names = useReviewNames();
  const decideSides = useDecideSides();
  const decidable = useDecidable();
  if (!names) return null;
  const words = ISSUE_EXITS[isMergeProposal(names.proposal) ? 'merge' : 'agent'];
  const inLevel = new Set(ids);
  const issues = (review.derived.validation.value?.issues ?? []).filter(
    (issue) =>
      target.level === 'proposal' ||
      issue.changeIds.some((id) => inLevel.has(id)) ||
      issue.related.some((id) => inLevel.has(id)),
  );
  return (
    <>
      {issues.map((issue) => (
        <Notice
          key={`${issue.code}:${issue.id}:${issue.otherId ?? ''}:${issue.changeIds.join()}`}
          tone="error"
          size="sm"
          title={t('review.issue.title')}
          actions={
            decidable && (
              <>
                {issue.related.length > 0 && (
                  <Button
                    size="sm"
                    disabled={!open}
                    onClick={() => decideSides(issue.related, 'accepted')}
                  >
                    <Icon name={words.acceptIcon} />
                    {exitLabel(names, issue.related, words.acceptMany, words.acceptOne)}
                  </Button>
                )}
                {issue.changeIds.length > 0 && (
                  <Button
                    size="sm"
                    disabled={!open}
                    onClick={() => decideSides(issue.changeIds, 'rejected')}
                  >
                    <Icon name={words.rejectIcon} />
                    {exitLabel(names, issue.changeIds, words.rejectMany, words.rejectOne)}
                  </Button>
                )}
              </>
            )
          }
        >
          <span>{issueText(names, issue)}</span>
        </Notice>
      ))}
    </>
  );
}

/** The levels whose header lists the old names of its changes: the ones that hold annotations and styles. */
const RENAMED_LEVELS: ReadonlySet<ReviewTarget['level']> = new Set([
  'project',
  'item',
  'change',
]);

/**
 * The old names the changes of the level write, while not accepted: once accepted, the problem of the
 * accepted set (`IssueNotices`) says the same sentence.
 */
function RenamedNotices({
  target,
  ids,
}: {
  readonly target: ReviewTarget;
  readonly ids: readonly string[];
}) {
  const { review } = useEditor();
  const names = useReviewNames();
  const situation = review.derived.situation.value;
  if (!names || !RENAMED_LEVELS.has(target.level)) return null;
  const reported = new Set(
    (review.derived.validation.value?.issues ?? []).flatMap((issue) =>
      issue.renamed ? issue.changeIds : [],
    ),
  );
  const inLevel = new Set(ids);
  const { changes } = names.proposal;
  const sentences = changes.flatMap((c) => {
    if (!inLevel.has(c.id) || reported.has(c.id) || !situation.get(c.id)?.conflict) {
      return [];
    }
    const renamed = renamedInChange(names.current, changes, c);
    return renamed ? [renamedText(names, renamed)] : [];
  });
  return (
    <>
      {[...new Set(sentences)].map((text) => (
        <Notice key={text} tone="warning" size="sm" title={t('review.flag.conflict')}>
          <span>{text}</span>
        </Notice>
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------
// Whole creation and removal

/** "+ N annotations created" and the help text: the creation is a single change. */
function CreationInfo({
  names,
  target,
  ids,
}: {
  readonly names: ReviewNames;
  readonly target: ReviewTarget;
  readonly ids: readonly string[];
}) {
  const inLevel = new Set(ids);
  let annotations = 0;
  let markings = 0;
  let arrows = 0;
  for (const c of names.proposal.changes) {
    if (c.kind !== 'create' || !inLevel.has(c.id)) continue;
    if (target.level === 'image' && c.entity === 'arrow') arrows++;
    if (
      target.level === 'item' &&
      c.entity === 'annotation' &&
      c.markingId === target.id
    ) {
      annotations++;
    } else if (target.level === 'image' && c.entity === 'marking') {
      markings++;
    }
  }
  return (
    <div class="review-header-info">
      {annotations > 0 && <b>{t('review.panel.createdCount', { count: annotations })}</b>}
      {markings > 0 && <b>{t('review.panel.createdMarkings', { count: markings })}</b>}
      {arrows > 0 && <b>{t('review.panel.createdArrows', { count: arrows })}</b>}
      <span class="muted">{t('review.panel.createHint')}</span>
    </div>
  );
}

/** What goes along with a removed marking or image: children (with a link) and annotations. */
function RemovalList({
  names,
  target,
  ids,
}: {
  readonly names: ReviewNames;
  readonly target: ReviewTarget;
  readonly ids: readonly string[];
}) {
  const { review } = useEditor();
  const inLevel = new Set(ids);
  const markings: string[] = [];
  const arrows: string[] = [];
  const byLayer = new Map<string, string[]>();
  for (const c of names.proposal.changes) {
    if (c.kind !== 'remove' || !inLevel.has(c.id)) continue;
    if (c.entity === 'marking' && c.entityId !== target.id) markings.push(c.entityId);
    else if (c.entity === 'arrow' && c.entityId !== target.id) arrows.push(c.entityId);
    else if (c.entity === 'annotation') {
      const layer = changeLayerId(c, names.current) ?? '';
      const list = byLayer.get(layer);
      const name = entityName(names, c.entityId) ?? t('annotation.unnamed');
      if (list) list.push(name);
      else byLayer.set(layer, [name]);
    }
  }
  if (markings.length === 0 && arrows.length === 0 && byLayer.size === 0) return null;
  const layerName = (id: string) =>
    projectIndex(names.current).layers.get(id)?.name ?? t('review.level.project');
  return (
    <div class="review-header-info">
      <b>{t(proposalKey(names.proposal, 'panel.removesWith'))}</b>
      <ul class="review-removal-list">
        {markings.slice(0, REMOVAL_MAX).map((id) => (
          <li key={id}>
            <Icon name="marking" />
            <Button
              size="sm"
              class="button-link"
              onClick={() => review.select({ level: 'item', id })}
            >
              {markingName(names, id)}
            </Button>
          </li>
        ))}
        <MoreItem total={markings.length} />
        {arrows.slice(0, REMOVAL_MAX).map((id) => (
          <li key={id}>
            <Icon name="arrow" />
            <Button
              size="sm"
              class="button-link"
              onClick={() => review.select({ level: 'item', id })}
            >
              {markingName(names, id)}
            </Button>
          </li>
        ))}
        <MoreItem total={arrows.length} />
        {[...byLayer].map(([layer, list]) => (
          <li key={layer}>
            <Icon name="layers" />
            <span>
              <b>{layerName(layer)}</b>
              {': '}
              {list.slice(0, LIST_MAX).join(', ')}
              {list.length > LIST_MAX
                ? ` ${t('review.panel.more', { count: list.length - LIST_MAX })}`
                : ''}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Together and proposal status

const TOGETHER_KEYS = {
  agent: {
    accepted: 'review.panel.together.accepted',
    rejected: 'review.panel.together.rejected',
    cleared: 'review.panel.together.cleared',
  },
  merge: {
    accepted: 'review.merge.together.theirs',
    rejected: 'review.merge.together.ours',
    cleared: 'review.merge.together.cleared',
  },
} as const;

/** "N changes rejected together: …" with Undo (the batch notice, here on the item). */
function TogetherNotice({
  names,
  ids,
}: {
  readonly names: ReviewNames;
  readonly ids: readonly string[];
}) {
  const { review } = useEditor();
  const undo = review.undoable.value;
  if (!undo || undo.cascaded.length === 0) return null;
  const inLevel = new Set(ids);
  const here = undo.cascaded.filter((id) => inLevel.has(id));
  if (here.length === 0) return null;
  const byId = new Map(names.proposal.changes.map((c) => [c.id, c]));
  const titles = here
    .slice(0, TOGETHER_NAMES)
    .map((id) => byId.get(id))
    .filter((c): c is Change => c !== undefined)
    .map((c) => changeTitle(names, c));
  const rest = here.length - titles.length;
  const words = TOGETHER_KEYS[isMergeProposal(names.proposal) ? 'merge' : 'agent'];
  const key = words[undo.state ?? 'cleared'];
  return (
    <Notice
      tone="info"
      size="sm"
      icon="link"
      actions={
        <Button size="sm" onClick={() => void review.undoLastDecision()}>
          {t('review.undo')}
        </Button>
      }
    >
      <span>
        {t(key, {
          count: here.length,
          names:
            titles.join(', ') +
            (rest > 0 ? ` ${t('review.panel.more', { count: rest })}` : ''),
        })}
      </span>
    </Notice>
  );
}

/** The end of a merge proposal (decision 24): how to finish the git merge, after Apply or after rejecting all. */
function MergeEnd({ proposal }: { readonly proposal: Proposal }) {
  const end = useMergeEnd(proposal);
  if (!isMergeProposal(proposal) || end === 'concluded') return null;
  const key =
    end === 'in-progress' ? 'review.merge.endNoticeApp' : 'review.merge.endNotice';
  return <span class="review-merge-end"> {t(key)}</span>;
}

/** Applied or rejected proposal (view only) or superseded (with "Open the new one"). */
function ProposalStatusNotice({ names }: { readonly names: ReviewNames }) {
  const { review } = useEditor();
  const p = names.proposal;
  const end = useMergeEnd(p);
  if (p.status === 'applied') {
    const at = Object.values(p.applied)
      .map((a) => a.at)
      .sort()
      .at(-1);
    return (
      <Notice tone="info" size="sm">
        <span>
          {t('review.panel.closedNotice', {
            date: at ? formatFullDate(at, locale.value) : '',
          })}
        </span>
        <MergeEnd proposal={p} />
      </Notice>
    );
  }
  if (p.status === 'rejected') {
    return (
      <Notice tone="info" size="sm">
        <span>{t(proposalKey(names.proposal, 'panel.rejectedNotice'))}</span>
        <MergeEnd proposal={p} />
      </Notice>
    );
  }
  if (p.status === 'open' && end === 'concluded') {
    return (
      <Notice tone="warning" size="sm">
        <span>{t('review.merge.concluded')}</span>
      </Notice>
    );
  }
  if (p.status !== 'superseded') return null;
  const by = review.derived.supersession.value?.by ?? null;
  return (
    <Notice
      tone="warning"
      size="sm"
      title={t('review.superseded.title')}
      actions={by && <OpenNewer id={by.id} title={by.title} />}
    >
      <span>{t('review.superseded.text')}</span>
    </Notice>
  );
}

// ---------------------------------------------------------------------------
// Identity badges and the decision of a whole change

/** Badges under the item name: created, will be removed, locked and blocks applying. */
export function IdentityFlags({
  target,
  whole = null,
}: {
  readonly target: ReviewTarget;
  readonly whole?: Change | null;
}) {
  const { review } = useEditor();
  const d = review.derived;
  const ids = d.tree.value?.changeIdsOf(target) ?? [];
  const situation = d.situation.value;
  const invalid = d.invalid.value;
  const locked = ids.some((id) => situation.get(id)?.locked === true);
  const blocks = ids.some((id) => invalid.changeIds.has(id) || invalid.related.has(id));
  const removal = removalFlag(whole, d.proposal.value, d.situation.value);
  return (
    <>
      {whole?.kind === 'create' && <Flag tone="ok">{t('review.badge.new')}</Flag>}
      {removal !== null && removal !== undefined && (
        <Flag tone="danger">{t('review.badge.removed')}</Flag>
      )}
      {locked && (
        <Flag icon="lock" title={t(proposalKey(d.proposal.value, 'lockedItem'))}>
          {t('review.flag.locked')}
        </Flag>
      )}
      {blocks && (
        <Flag tone="danger" icon="blocked">
          {t('review.panel.blocksApply')}
        </Flag>
      )}
    </>
  );
}

/** The side every change of the level shares, or `null` while they differ, one has none or one is edited. */
function sharedSide(
  p: Pick<Proposal, 'decisions'>,
  ids: readonly string[],
): DecisionValue {
  const first = p.decisions[ids[0] ?? '']?.state;
  if (first !== 'accepted' && first !== 'rejected') return null;
  const shared = ids.every(
    (id) => p.decisions[id]?.state === first && p.decisions[id]?.value === undefined,
  );
  return shared ? first : null;
}

/**
 * Ours | Theirs in the header of a merge level: decides every change below it, in one decision. A level with a
 * conflict also holds what goes with it (the annotations of a removed marking), which is no conflict by itself.
 */
function MergeHeaderSide({
  ids,
  name,
  disabled,
}: {
  readonly ids: readonly string[];
  readonly name: string;
  readonly disabled: boolean;
}) {
  const decideSides = useDecideSides();
  const names = useReviewNames();
  if (!names) return null;
  return (
    <MergeSide
      value={sharedSide(names.proposal, ids)}
      name={name}
      disabled={disabled}
      onDecide={(next) => decideSides(ids, next)}
    />
  );
}

/** ✓ ✕ of the creation or removal of a whole entity (an annotation), in its header. */
export function WholeDecision({ change }: { readonly change: Change }) {
  const { review } = useEditor();
  const openMark = useContext(OpenMarkContext);
  const names = useReviewNames();
  const decide = useDecide();
  const decidable = useDecidable();
  if (!names || !decidable) return null;
  const p = names.proposal;
  const applied = review.derived.situation.value.get(change.id)?.applied === true;
  return (
    <DecisionControl
      value={p.decisions[change.id]?.state ?? null}
      name={changeTitle(names, change)}
      disabled={p.status !== 'open' || applied}
      disabledReason={applied ? t('review.appliedReason') : t('review.closedReason')}
      onDecide={(state) => decide({ level: 'change', id: change.id }, state)}
      onDecidedByKeyboard={(control) =>
        review.requestControlFocus(change.id, 'card', control)
      }
      takeFocus={() => review.takeControlFocus(change.id, 'card')}
      onRejectedByMouse={() => {
        // The suggested note lives in the change popover: the request goes to the store and
        // the popover opens (the card may be swapped by the rejection; the new one fulfils it
        // on mount).
        review.requestNote(change.id);
        if (openMark) openMark.value = `${change.id}|`;
      }}
    />
  );
}

// ---------------------------------------------------------------------------
// The header

interface ReviewHeaderProps {
  /** The level decided by the header: the proposal, the Project group, an image or an item. */
  readonly target: ReviewTarget;
  /** Creation or removal of the whole entity (from the per-field index), if any. */
  readonly whole?: Change | null;
}

/** "N changes", except where the History title already says it (the proposal level of a History view). */
function ChangesCount({
  variant,
  count,
}: {
  readonly variant: HeaderVariant;
  readonly count: number;
}) {
  const origin = useReviewOrigin();
  if (variant === 'proposal' && origin === 'history') return null;
  return <span class="muted">{t('review.panel.changes', { count })}</span>;
}

/**
 * The card of a history session (a read-only synthetic proposal): what is selected and how many
 * changes it holds, with no decision, count of decisions, note or exit.
 */
function ReadOnlyHeader({ target, whole = null }: ReviewHeaderProps) {
  const { review } = useEditor();
  const names = useReviewNames();
  const d = review.derived;
  const tree = d.tree.value;
  const p = d.proposal.value;
  if (!names || !tree || !p) return null;
  const ids = tree.changeIdsOf(target);
  const inLevel = new Set(ids);
  const variant = headerVariant(
    target,
    whole,
    names.proposal.changes.filter((c) => inLevel.has(c.id)),
  );
  return (
    <div class="review-header">
      <div class="review-header-state">
        <b>
          <HeaderKind variant={variant} count={ids.length} />
        </b>
        <ChangesCount variant={variant} count={ids.length} />
      </div>
      {whole?.kind === 'create' && target.level !== 'proposal' && (
        <CreationInfo names={names} target={target} ids={ids} />
      )}
      {removalListShown(whole, p, d.situation.value) && (
        <RemovalList names={names} target={target} ids={ids} />
      )}
      <IssueNotices target={target} ids={ids} open={false} />
    </div>
  );
}

/** The decision card of the Details: the read-only one in a history session. */
export function ReviewHeader(props: ReviewHeaderProps) {
  const decidable = useDecidable();
  return decidable ? <DecisionHeader {...props} /> : <ReadOnlyHeader {...props} />;
}

/** What a level holds, written by the mark: in a merge, only the sides that exist. */
function HeaderSummary({
  proposal,
  ids,
  summary,
}: {
  readonly proposal: Proposal;
  readonly ids: readonly string[];
  readonly summary: {
    readonly accepted: number;
    readonly rejected: number;
    readonly undecided: number;
  };
}) {
  const { accepted, rejected, undecided } = summary;
  return (
    <span class="muted">
      {isMergeProposal(proposal)
        ? mergeCountsText(mergeCounts(proposal, ids))
        : t('proposals.progressLabel', { accepted, rejected, undecided })}
    </span>
  );
}

function DecisionHeader({ target, whole = null }: ReviewHeaderProps) {
  const { review } = useEditor();
  const names = useReviewNames();
  const decide = useDecide();
  const origin = useReviewOrigin();
  const [noteShown, setNoteShown] = useState(false);
  const [noteFocus, setNoteFocus] = useState(0);
  const reasonId = useId();
  const hasNote = useHasNote(target);
  const notesAllowed = useNotesAllowed();
  const d = review.derived;
  const tree = d.tree.value;
  const p = d.proposal.value;
  if (!names || !tree || !p) return null;

  const key = reviewKey(target);
  const ids = tree.changeIdsOf(target);
  const summary =
    target.level === 'change' ? summarizeDecisions(p, ids) : d.levels.value.get(key);
  const open = p.status === 'open';
  const state = summary?.state ?? 'undecided';
  const value: DecisionValue =
    state === 'accepted' || state === 'rejected' ? state : null;
  const locked = ids.some((id) => d.situation.value.get(id)?.locked === true);
  const inLevel = new Set(ids);
  const variant = headerVariant(
    target,
    whole,
    names.proposal.changes.filter((c) => inLevel.has(c.id)),
  );
  const action = actionVariant(variant);
  const name = targetName(names, target);
  const disabled = !open || (summary != null && summary.applied === summary.total);
  // In a merge the rejected side is Ours: nothing to explain, so no note is suggested.
  const rejected = origin !== 'merge' && (summary?.rejected ?? 0) > 0;
  const reason = !open ? t('review.closedReason') : t('review.appliedReason');
  const conflicted = ids.some((id) => d.conflictIds.value.has(id));

  return (
    <section class="review-header" aria-label={t('review.details.decision')}>
      <ProposalStatusNotice names={names} />
      <RevisionLine
        summary={target.level === 'proposal' ? d.revisionSummary.value : null}
      />
      <div class="review-header-state">
        <DecisionMark
          state={state}
          counts={summary ?? undefined}
          tone={origin === 'merge' ? 'merge' : undefined}
        />
        <b>
          <HeaderKind variant={variant} count={ids.length} />
        </b>
        {summary && <HeaderSummary proposal={p} ids={ids} summary={summary} />}
      </div>
      <div class="review-header-actions">
        {origin === 'merge' && conflicted ? (
          <MergeHeaderSide ids={ids} name={name} disabled={disabled} />
        ) : (
          <DecisionControl
            variant="text"
            value={value}
            name={name}
            acceptText={t(`review.header.accept.${action}`)}
            rejectText={t(`review.header.reject.${action}`)}
            disabled={disabled}
            disabledReason={reason}
            describedBy={reasonId}
            onDecide={(next) => decide(target, next)}
          />
        )}
        {open && notesAllowed && (
          <IconButton
            icon="note"
            size="sm"
            label={t('review.note.add')}
            pressed={noteShown || hasNote}
            onClick={() => {
              setNoteShown(true);
              setNoteFocus((n) => n + 1);
            }}
          />
        )}
        {rejected && open && notesAllowed && (
          <span class="review-note-hint muted">{t('review.note.suggested')}</span>
        )}
      </div>
      {disabled && (
        <p class="review-hint muted" id={reasonId}>
          {reason}
        </p>
      )}
      {whole?.kind === 'create' && target.level !== 'proposal' && (
        <CreationInfo names={names} target={target} ids={ids} />
      )}
      {removalListShown(whole, p, d.situation.value) && (
        <RemovalList names={names} target={target} ids={ids} />
      )}
      <NoteField
        target={target}
        show={noteShown}
        focusSeq={noteFocus}
        rejected={rejected}
        onHide={() => setNoteShown(false)}
      />
      {ids.length > 1 && (
        <p class="review-hint muted">
          {t(proposalKey(names.proposal, 'details.decideHint'), { count: ids.length })}
        </p>
      )}
      <RenamedNotices target={target} ids={ids} />
      <IssueNotices target={target} ids={ids} open={open} />
      {locked && (
        <Notice tone="warning" size="sm" icon="lock" title={t('review.locked.title')}>
          <span>{t(proposalKey(names.proposal, 'locked.text'))}</span>
        </Notice>
      )}
      <TogetherNotice names={names} ids={ids} />
    </section>
  );
}
