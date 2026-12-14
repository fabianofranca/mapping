import type { ComponentChildren } from 'preact';
import { t } from '../../i18n';
import type { ChangeType, LevelState } from '../../model';
import { classes } from '../controls/classes';
import { Icon } from '../icons';
import { ChangeBadge, badgeKindOf } from './ChangeBadge';
import { DecisionControl, type DecisionValue } from './DecisionControl';
import { useDecidable } from './useReview';
import { DecisionMark, type DecisionCounts } from './DecisionMark';
import { badgeText, RevisedFlag, type RevisedBadge } from './RevisedFlag';
import { rowDomId, type RowPosition } from './levelRows';

// Row of the review levels (HANDOFF-PROPOSALS 2.1, ReviewRow): a three-column TreeRow
// — name (chevron, decision, type, label and flags), summary (counts or
// "before → after") and the DecisionControl. 28px tall.

export interface ReviewRowProps {
  readonly rowKey: string;
  /** Depth (0 = proposal). */
  readonly depth: number;
  readonly label: string;
  /** The page the changed item is on (stage #883, PG4); `null`/absent when the review does not tell pages. */
  readonly page?: string | null;
  /** The perspective a perspective change is about (stage #2802, decision 16). */
  readonly perspective?: string | null;
  readonly state: LevelState;
  readonly counts?: DecisionCounts;
  readonly type?: ChangeType | null;
  readonly expandable: boolean;
  readonly expanded: boolean;
  readonly selected: boolean;
  /** Position among siblings (`aria-posinset`/`aria-setsize`). */
  readonly position?: RowPosition;
  /** Part of the set that blocks "Apply" (`is-invalid`). */
  readonly invalid?: boolean;
  /** Flags after the label (Flag, lock, note…). */
  readonly flags?: ComponentChildren;
  /** Shows the "Reviewed" mark (stage #644): the badge after the label and its accessible name. */
  readonly revised?: RevisedBadge | null;
  readonly summary: ComponentChildren;
  readonly decision: DecisionValue;
  readonly decisionDisabled?: boolean;
  readonly disabledReason?: string;
  readonly conflict?: boolean;
  readonly onSelect: () => void;
  readonly onToggle: () => void;
  readonly onDecide: (state: DecisionValue) => void;
  /** A mouse press on the chevron or the decision cell: the focus goes to the tree, not the button (#2160). */
  readonly onPointerFocus: () => void;
}

/** ARIA attributes of the `treeitem` (position and total among siblings, for the virtualized list). */
function treeitemAttrs(
  r: Pick<
    ReviewRowProps,
    | 'rowKey'
    | 'depth'
    | 'expandable'
    | 'expanded'
    | 'selected'
    | 'label'
    | 'page'
    | 'perspective'
    | 'revised'
    | 'position'
  >,
) {
  return {
    id: rowDomId(r.rowKey),
    role: 'treeitem' as const,
    'aria-level': r.depth + 1,
    'aria-setsize': r.position?.setsize,
    'aria-posinset': r.position?.posinset,
    'aria-expanded': r.expandable ? r.expanded : undefined,
    'aria-selected': r.selected,
    'aria-label': [
      r.label,
      r.page ? t('review.row.page', { name: r.page }) : null,
      r.perspective ? t('review.row.perspective', { name: r.perspective }) : null,
      r.revised ? badgeText(r.revised) : null,
    ]
      .filter(Boolean)
      .join(', '),
  };
}

function rowClass(
  selected: boolean,
  invalid: boolean | undefined,
  perspective: string | null | undefined,
): string {
  return classes(
    'review-row',
    selected && 'review-row-selected',
    invalid && 'is-invalid',
    perspective && 'review-row-with-perspective',
  );
}

export function ReviewRow({
  rowKey,
  depth,
  label,
  page,
  perspective,
  state,
  counts,
  type,
  expandable,
  expanded,
  selected,
  position,
  invalid,
  flags,
  revised,
  summary,
  decision,
  decisionDisabled,
  disabledReason,
  conflict,
  onSelect,
  onToggle,
  onDecide,
  onPointerFocus,
}: ReviewRowProps) {
  const decidable = useDecidable();
  // The button never takes the focus on a mouse press; the click still happens (#2160).
  const keepFocusOnTree = (e: MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    onPointerFocus();
  };
  return (
    <div
      class={rowClass(selected, invalid, perspective)}
      {...treeitemAttrs({
        rowKey,
        depth,
        expandable,
        expanded,
        selected,
        label,
        page,
        perspective,
        revised,
        position,
      })}
      data-row={rowKey}
      style={{ '--depth': depth }}
      onClick={(e) => {
        // The row's buttons (chevron and decision) handle their own click.
        if ((e.target as Element).closest('button')) return;
        onSelect();
      }}
    >
      <span class="review-row-name">
        {expandable ? (
          <button
            type="button"
            class="review-row-toggle"
            tabIndex={-1}
            aria-label={t(expanded ? 'tree.collapse' : 'tree.expand', { name: label })}
            onMouseDown={keepFocusOnTree}
            onClick={onToggle}
          >
            <Icon name={expanded ? 'chevronDown' : 'chevronRight'} />
          </button>
        ) : (
          <span class="review-row-toggle" aria-hidden="true" />
        )}
        {decidable && <DecisionMark state={state} counts={counts} />}
        {type && <ChangeBadge kind={badgeKindOf(type)} />}
        <span class="review-row-label" title={label}>
          {label}
        </span>
        {page && (
          <span class="review-row-page" title={t('review.row.page', { name: page })}>
            {page}
          </span>
        )}
        {perspective && (
          <span
            class="review-row-page review-row-perspective"
            title={t('review.row.perspective', { name: perspective })}
          >
            {t('review.row.perspective', { name: perspective })}
          </span>
        )}
        {revised && <RevisedFlag badge={revised} />}
        {flags}
      </span>
      <span class="review-row-summary">{summary}</span>
      {decidable && (
        <span class="review-row-decision" onMouseDown={keepFocusOnTree}>
          <DecisionControl
            value={decision}
            name={label}
            conflict={conflict}
            disabled={decisionDisabled}
            disabledReason={disabledReason}
            onDecide={onDecide}
          />
        </span>
      )}
    </div>
  );
}
