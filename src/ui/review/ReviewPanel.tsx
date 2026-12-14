import type { Signal } from '@preact/signals';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n';
import { projectIndex, proposalIndex } from '../../model';
import {
  collapseSections,
  expandSections,
  resolveSelection,
  type AnnotationLocation,
  type Selection,
} from '../../store/ui';
import { Button } from '../controls';
import { Icon } from '../icons';
import { DetailsExtensionContext } from '../DetailsExtension';
import { useEditor } from '../EditorContext';
import { ArrowPanel } from '../ArrowPanel';
import { MarkingPanel } from '../MarkingPanel';
import { Notice } from '../Notice';
import { SelectionPanel } from '../SelectionPanel';
import { OpenMarkContext } from './ChangeMark';
import { reviewKey } from './mergeText';
import { ReviewDetails } from './ReviewDetails';
import { sectionsFor, sectionsForChange } from './reviewExtension';
import { useReviewItemExtension, useShownReviewItem, type ShownItem } from './reviewItem';
import { ReplacementCard } from './ReplacementCard';
import { decideEachOf, setDecideEach } from './replacementUi';
import { ReviewSummary } from './ReviewSummary';
import { useReviewOrigin } from './useReview';
import { formFieldCount } from './whatChangesRows';

// Details in review (phases 9.5 and 9.6, HANDOFF-REVIEW-DETAILS 5.1): an image and an item show
// the normal panel (`MarkingPanel`/`SelectionPanel` with the annotations), read-only, over
// the project in view (`review.derived.shownProject`), with a marker on each changed field
// and the decision header right below the identity, through the Details extension point.
// The proposal, the Project group and changes without an item have their own panel (`ReviewDetails`).
// The change selected in the Proposals window opens whatever hides it, scrolls to the field and
// highlights it; a click or Enter in the list moves focus to the marker and opens the popover.

interface ReviewPanelProps {
  readonly onGoToAnnotation: (annotation: AnnotationLocation) => void;
}

/** Details in review: chooses between the item panel and the level panel. */
export function ReviewPanel({ onGoToAnnotation }: ReviewPanelProps) {
  const item = useShownReviewItem();
  const host = useRef<HTMLDivElement>(null);
  const hadFocus = useRef(false);
  const itemKey = item ? `${item.kind}:${item.id}` : '';

  // Selecting another change of the same item (focusing a marker, the arrows of the Proposals window)
  // must not rebuild the whole panel: the item is only "another" if what the panel shows changed, and
  // the panel element is only rebuilt with it.
  const last = useRef<ShownItem | null>(null);
  const same =
    item !== null &&
    last.current !== null &&
    last.current.kind === item.kind &&
    last.current.id === item.id &&
    last.current.arrow === item.arrow &&
    last.current.project === item.project &&
    last.current.away === item.away;
  const stable = same ? last.current : item;
  last.current = stable;
  const panel = useMemo(
    () =>
      stable ? (
        <ReviewItemPanel
          key={`${stable.kind}:${stable.id}`}
          item={stable}
          onGoToAnnotation={onGoToAnnotation}
        />
      ) : null,
    [stable, onGoToAnnotation],
  );

  // Switching items unmounts the panel: if focus was in it (a marker, the popover), it stays
  // on the container, never on `body` (HANDOFF-REVIEW-DETAILS 12).
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (hadFocus.current && (active === null || active === document.body)) {
      host.current?.focus();
    }
  }, [itemKey]);

  return (
    <div
      class="review-host"
      ref={host}
      tabIndex={-1}
      onFocusIn={() => (hadFocus.current = true)}
      onFocusOut={(e) => {
        const next = e.relatedTarget;
        if (next instanceof Node) {
          if (!host.current?.contains(next)) hadFocus.current = false;
          return;
        }
        // Without `relatedTarget` focus went nowhere: a click on the background (the element stays on
        // the page) or the focused element itself was removed by the item switch (then focus returns
        // to the container). Only the first case resets; the difference shows up after the removal.
        const from = e.target;
        queueMicrotask(() => {
          if (
            from instanceof Node &&
            from.isConnected &&
            !host.current?.contains(document.activeElement)
          ) {
            hadFocus.current = false;
          }
        });
      }}
    >
      {panel ?? <ReviewDetails />}
    </div>
  );
}

/**
 * Follows the change selected in the Proposals window (HANDOFF-REVIEW-DETAILS 6): opens whatever
 * hides it (the section, the layer and the annotation), leaves
 * the annotation in view beyond the "show more". Scrolling to the marker and moving focus to it belongs to
 * the marker itself (`ChangeMark`), in the commit that draws it. It is a separate component so that
 * changing the selection (or focusing a marker) rebuilds only it, not the panel.
 */
function FollowTarget({
  item,
  reveal,
}: {
  readonly item: ShownItem;
  readonly reveal: Signal<string | null>;
}) {
  const { review, ui, store } = useEditor();
  const { kind, id, project } = item;
  const selected = review.selected.value;
  const targetId = selected?.level === 'change' ? selected.id : null;
  const proposal = review.derived.proposal.peek();
  const change =
    targetId !== null && proposal
      ? (proposalIndex(proposal).changes.get(targetId) ?? null)
      : null;
  const current = store.committed.peek();
  useLayoutEffect(() => {
    reveal.value = change?.entity === 'annotation' ? change.entityId : null;
    if (!current || !change) return;
    const args = { kind, id, project, current };
    expandSections(ui, sectionsForChange(change, args));
    // Only when the selected change changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetId]);

  return null;
}

function ReviewItemPanel({
  item,
  onGoToAnnotation,
}: ReviewPanelProps & { readonly item: ShownItem }) {
  const { review, ui, store, display } = useEditor();
  const d = review.derived;
  const merge = useReviewOrigin();
  const current = store.committed.value;
  const { kind, id, project } = item;
  const index = d.fieldIndex.value;
  // The full form stays closed every time an item is reached (the panel is keyed by the item).
  const [formOpen, setFormOpen] = useState(false);
  // A marking in a replacement pair shows the Replacement card in place of its summary, until the
  // person chooses to decide each side (stage #3206, RV7).
  const pair = kind === 'marking' ? d.replacements.value.of.get(id) : undefined;
  const eachSide = pair !== undefined && decideEachOf(review).value.has(pair.removed);
  const { ext, reveal, hasNode, openMark } = useReviewItemExtension(item);

  // When showing the item, the sections with changes open (the others stay as the person left them).
  const proposalId = review.proposalId.value;
  useLayoutEffect(() => {
    if (!current) return;
    const { open, close } = sectionsFor({ kind, id, project, current, index });
    expandSections(ui, open);
    collapseSections(ui, close);
    // Only on arriving at the item (or switching proposals): afterwards, the person opens and closes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proposalId, kind, id]);

  if (!current || !ext) return null;

  const resolved = resolveSelection(project, {
    kind: item.arrow ? 'arrow' : kind,
    id,
  } as NonNullable<Selection>);
  const away =
    item.away === 'after' ? (
      <Notice
        tone="info"
        size="sm"
        actions={
          <Button size="sm" onClick={() => review.setView('before')}>
            {t(reviewKey(merge, 'panel.seeBefore'))}
          </Button>
        }
      >
        <span>{t(reviewKey(merge, 'panel.notInView.after'))}</span>
      </Notice>
    ) : item.away === 'before' ? (
      <Notice
        tone="info"
        size="sm"
        actions={
          <Button size="sm" onClick={() => review.setView('after')}>
            {t(reviewKey(merge, 'panel.seeAfter'))}
          </Button>
        }
      >
        <span>{t(reviewKey(merge, 'panel.notInView.before'))}</span>
      </Notice>
    ) : item.away === 'rejected' ? (
      <Notice tone="info" size="sm">
        <span>{t('review.panel.rejectedCreation')}</span>
      </Notice>
    ) : null;

  const image = resolved?.kind === 'image' ? resolved.image : null;
  const itemId = item.id;
  const fieldCount = formFieldCount(project, kind, itemId, item.arrow);
  const sameFile =
    image !== null && projectIndex(current).containers.get(image.id)?.file === image.file;

  return (
    <div class="review-details review-details-panel">
      <DetailsExtensionContext.Provider value={ext}>
        <OpenMarkContext.Provider value={openMark}>
          {away}
          {hasNode && pair && !eachSide && <ReplacementCard pair={pair} />}
          {hasNode && pair && eachSide && (
            <Button
              size="sm"
              class="review-replacement-back"
              onClick={() => setDecideEach(review, pair.removed, false)}
            >
              <Icon name="chevronLeft" />
              {t('review.replacement.back')}
            </Button>
          )}
          {hasNode && (!pair || eachSide) && (
            <ReviewSummary kind={kind} id={itemId} formOpen={formOpen} />
          )}
          {hasNode && (
            <Button
              size="sm"
              class="review-show-fields"
              aria-expanded={formOpen}
              onClick={() => setFormOpen(!formOpen)}
            >
              <Icon name={formOpen ? 'chevronDown' : 'chevronRight'} />
              {formOpen
                ? t('review.hideAllFields')
                : t('review.showAllFields', { count: fieldCount })}
            </Button>
          )}
          {(formOpen || !hasNode) && (
            <div class="review-panel">
              {resolved?.kind === 'arrow' ? (
                <ArrowPanel
                  project={project}
                  arrow={resolved.arrow}
                  readOnly
                  onDelete={noop}
                  onGoToAnnotation={onGoToAnnotation}
                />
              ) : resolved?.kind === 'marking' ? (
                <MarkingPanel
                  project={project}
                  marking={resolved.marking}
                  image={resolved.image}
                  readOnly
                  onDelete={noop}
                  onGoToAnnotation={onGoToAnnotation}
                />
              ) : (
                <SelectionPanel
                  image={image}
                  project={project}
                  display={
                    image?.file && sameFile
                      ? display.images.value.get(image.file)
                      : undefined
                  }
                  readOnly
                  busy={false}
                  onReplace={noop}
                  onDelete={noop}
                />
              )}
            </div>
          )}
          <FollowTarget item={item} reveal={reveal} />
        </OpenMarkContext.Provider>
      </DetailsExtensionContext.Provider>
    </div>
  );
}

/** Editing actions that the read-only panel does not use. */
const noop = () => undefined;
