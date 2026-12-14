import { useEffect, useMemo, useState } from 'preact/hooks';
import { t } from '../../i18n';
import { projectIndex, proposalImagePath, changeImageFile } from '../../model';
import type { Proposal, Rect, ReviewTarget } from '../../model';
import { PreviewHost } from '../../canvas/PreviewHost';
import { Segmented } from '../controls';
import { useEditor } from '../EditorContext';
import { targetName } from './changeText';
import { ImageCompare } from './ImageCompare';
import {
  markingPreviewPlan,
  type MarkingPreviewPlan,
  type PreviewSide,
} from './previewPlan';
import { replaceChangeOf } from './ReviewCanvasControls';
import { reviewKey } from './mergeText';
import { reviewOrigin } from './reviewOrigin';
import { useReviewOrigin, useReviewNames } from './useReview';

// The preview in the Details of an item in the review (D6 of stage #5229, RV5): one side at a time in
// a mini canvas that zooms and pans, with a Before/After control above it (Ours/Theirs in a merge,
// Current/Restored in a restore); the side the item does not have is disabled. The existing
// `ImageCompare` stays for a container whose file is replaced. An arrow, and a container whose file
// stays, have none.

interface ReviewPreviewProps {
  readonly kind: 'marking' | 'image';
  readonly id: string;
}

interface ThumbProps {
  readonly caption: string;
  readonly name: string;
  readonly itemId: string;
  readonly side: PreviewSide;
  readonly frame: Rect;
}

export function Thumb({ caption, name, itemId, side, frame }: ThumbProps) {
  return (
    <figure class="review-thumb">
      <div class="review-thumb-view" role="img" aria-label={name}>
        <PreviewHost
          project={side.project}
          itemId={itemId}
          frame={frame}
          outlines={side.outlines}
        />
      </div>
      <figcaption class="review-thumb-caption">{caption}</figcaption>
    </figure>
  );
}

/** The files of a replaced image (the committed one and the proposed one), asked of the display. */
function useReplacedFiles(id: string, proposal: Proposal) {
  const { store, display } = useEditor();
  const change = replaceChangeOf(proposal, id);
  const project = store.committed.value;
  const image = project ? projectIndex(project).containers.get(id) : undefined;
  const newFile = change ? changeImageFile(change) : null;
  const afterPath = newFile ? proposalImagePath(proposal.id, newFile) : null;
  useEffect(() => {
    if (image?.file) display.ensure(image.file);
    if (afterPath) display.ensure(afterPath);
  }, [image, afterPath, display]);
  const bitmaps = display.images.value;
  return {
    before: image?.file ? bitmaps.get(image.file) : undefined,
    after: afterPath ? bitmaps.get(afterPath) : undefined,
    beforeName: image?.file ?? '',
    afterName: newFile,
  };
}

/** The image whose file the proposal replaces: the existing Before/After comparison. */
function ReplacedCompare({
  id,
  proposal,
}: {
  readonly id: string;
  readonly proposal: Proposal;
}) {
  const { afterName, ...files } = useReplacedFiles(id, proposal);
  if (afterName === null) return null;
  return (
    <div class="review-preview review-preview-compare">
      <ImageCompare {...files} afterName={afterName} merge={reviewOrigin(proposal)} />
    </div>
  );
}

type Plan = Exclude<MarkingPreviewPlan, { readonly kind: 'none' }>;
type SideId = 'before' | 'after';

/** The side shown: the chosen one when the item has it, else After (Deles in a merge, D25), else Before. */
function shownSide(plan: Plan, chosen: SideId | null): SideId {
  if (chosen && plan[chosen]) return chosen;
  return plan.after ? 'after' : 'before';
}

/** One side of a marking in a zoomable mini canvas, with the Before/After control above it (D6). */
function PlanView({
  plan,
  id,
  name,
}: {
  readonly plan: Plan;
  readonly id: string;
  readonly name: string;
}) {
  const origin = useReviewOrigin();
  const [chosen, choose] = useState<SideId | null>(null);
  const shown = shownSide(plan, chosen);
  const side = plan[shown];
  if (!side) return null;
  return (
    <div class="review-preview review-preview-sides">
      <Segmented
        label={t('review.preview.side')}
        value={shown}
        onSelect={choose}
        items={[
          {
            id: 'before',
            label: t(reviewKey(origin, 'preview.before')),
            disabled: plan.before === null,
          },
          {
            id: 'after',
            label: t(reviewKey(origin, 'preview.after')),
            disabled: plan.after === null,
          },
        ]}
      />
      <div
        class="review-thumb-view"
        role="img"
        aria-label={t(reviewKey(origin, `preview.${shown}Name`), { name })}
      >
        <PreviewHost
          project={side.project}
          itemId={id}
          frame={plan.frame}
          outlines={side.outlines}
          interactive
        />
      </div>
    </div>
  );
}

/** The preview of a marking. */
function MarkingPreview({ id }: { readonly id: string }) {
  const names = useReviewNames();
  const current = names?.current ?? null;
  const preview = names?.preview ?? null;
  const plan = useMemo(
    () => (current ? markingPreviewPlan(current, preview, id) : null),
    [current, preview, id],
  );
  if (!names || !plan || plan.kind === 'none') return null;
  const name = targetName(names, { level: 'item', id } satisfies ReviewTarget);
  return <PlanView key={id} plan={plan} id={id} name={name} />;
}

/** The preview of an item in the Details; nothing when the item has none. */
export function ReviewPreview({ kind, id }: ReviewPreviewProps) {
  const { review } = useEditor();
  const proposal = review.derived.proposal.value;
  if (!proposal) return null;
  if (kind === 'image') return <ReplacedCompare id={id} proposal={proposal} />;
  return <MarkingPreview id={id} />;
}
