import { useEffect, useMemo } from 'preact/hooks';
import { t } from '../../i18n';
import { projectIndex, proposalImagePath, changeImageFile } from '../../model';
import type { Project, Proposal, Rect, ReviewTarget } from '../../model';
import { PreviewHost } from '../../canvas/PreviewHost';
import type { PreviewOutline } from '../../canvas/PreviewController';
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

// The preview in the Details of an item in the review (decision 10 of stage #3206, RV6): Before and
// After at the same scale (the two thumbnails share one `frame`), one crop with both rectangles for a
// marking with no component drawing, and the existing `ImageCompare` for a container whose file is
// replaced. An arrow, and a container whose file stays, have none.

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

function Crop({
  caption,
  name,
  itemId,
  project,
  frame,
  outlines,
}: {
  readonly caption: string;
  readonly name: string;
  readonly itemId: string;
  readonly project: Project;
  readonly frame: Rect;
  readonly outlines: readonly PreviewOutline[];
}) {
  return (
    <div class="review-preview">
      <figure class="review-thumb">
        <div class="review-thumb-view" role="img" aria-label={name}>
          <PreviewHost
            project={project}
            itemId={itemId}
            frame={frame}
            outlines={outlines}
          />
        </div>
        <figcaption class="review-thumb-caption">{caption}</figcaption>
      </figure>
    </div>
  );
}

type Plan = Exclude<MarkingPreviewPlan, { readonly kind: 'none' }>;

/** The crop, or Before and After, of a marking. */
function PlanView({
  plan,
  id,
  name,
}: {
  readonly plan: Plan;
  readonly id: string;
  readonly name: string;
}) {
  const merge = useReviewOrigin();
  if (plan.kind === 'crop') {
    return (
      <Crop
        caption={t(reviewKey(merge, 'preview.cropCaption'))}
        name={t(reviewKey(merge, 'preview.cropName'), { name })}
        itemId={id}
        project={plan.project}
        frame={plan.frame}
        outlines={plan.outlines}
      />
    );
  }
  const { frame } = plan;
  return (
    <div class="review-preview">
      {plan.before && (
        <Thumb
          caption={t(reviewKey(merge, 'preview.before'))}
          name={t(reviewKey(merge, 'preview.beforeName'), { name })}
          itemId={id}
          side={plan.before}
          frame={frame}
        />
      )}
      {plan.after && (
        <Thumb
          caption={t(reviewKey(merge, 'preview.after'))}
          name={t(reviewKey(merge, 'preview.afterName'), { name })}
          itemId={id}
          side={plan.after}
          frame={frame}
        />
      )}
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
  return <PlanView plan={plan} id={id} name={name} />;
}

/** The preview of an item in the Details; nothing when the item has none. */
export function ReviewPreview({ kind, id }: ReviewPreviewProps) {
  const { review } = useEditor();
  const proposal = review.derived.proposal.value;
  if (!proposal) return null;
  if (kind === 'image') return <ReplacedCompare id={id} proposal={proposal} />;
  return <MarkingPreview id={id} />;
}
