import { effect } from '@preact/signals';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import { createDrawingCache, type Project, type Rect } from '../model';
import { t } from '../i18n';
import { locale } from '../store/settings';
import { memoizedTextMeasurer, textMeasurer } from '../store/textMeasure';
import { withViewDrawingMode } from '../store/viewDrawingMode';
import { IconButton } from '../ui/controls';
import { useEditor } from '../ui/EditorContext';
import { personPhotosOf } from '../storage/personPhotos';
import { PreviewController, type PreviewOutline } from './PreviewController';
import { previewMirrors, type PreviewMirrors } from './previewMirrors';

const NO_OUTLINES: readonly PreviewOutline[] = [];

/**
 * Mounts a read-only `PreviewController` in a <div> (cross-page reference preview). It keeps its own
 * drawing cache, so the main canvas' cache is never touched, and the shared `display` bitmaps.
 * Together with `CanvasHost`, the only component that knows Konva.
 */
export function PreviewHost(props: {
  readonly project: Project;
  readonly itemId: string;
  /** A canvas rectangle to fit instead of the item: Before and After share one (same scale). */
  readonly frame?: Rect;
  /** Rectangles outlined over the preview: what comes solid, what leaves dashed. */
  readonly outlines?: readonly PreviewOutline[];
  /**
   * Wheel and buttons zoom, drag pans, a double click refits (stage #5229, RV5, D26). Off: the
   * reference preview of the cross-page window stays static.
   */
  readonly interactive?: boolean;
}) {
  const { display, review, ui, session, store } = useEditor();
  const { components } = review;
  // The preview follows the drawing mode the person sees (stage #4347, decision 15): the project it
  // draws is `props.project` with the person's view over it, the same object without a view.
  const mode = ui.viewDrawingMode.value;
  const project = withViewDrawingMode(props.project, mode);
  // A mirror's original is outside the cut: it is read from the committed or the proposed project.
  const found = useMemo(
    () =>
      previewMirrors(props.project, props.itemId, () => [
        store.committed.value,
        review.derived.preview.value?.project,
      ]),
    // The sources are read when the cut changes: each cut is memoized by its own source.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.project, props.itemId],
  );
  const mirrored: PreviewMirrors | null = useMemo(
    () => found && { ...found, project: withViewDrawingMode(found.project, mode) },
    [found, mode],
  );
  const ref = useRef<HTMLDivElement>(null);
  const controller = useRef<PreviewController | null>(null);
  const cache = useRef(createDrawingCache());
  const latest = useRef(props);
  latest.current = { ...props, project };
  const latestMirrored = useRef(mirrored);
  latestMirrored.current = mirrored;

  /** The project the drawings are instantiated from. */
  const paintedProject = () => latestMirrored.current?.project ?? latest.current.project;

  const drawingsOf = (project: Project) => {
    const catalog = components.catalog.peek();
    const epoch = components.fontsEpoch.peek();
    return cache.current(
      project,
      catalog,
      memoizedTextMeasurer(textMeasurer.peek(), epoch),
      epoch,
      t('annotation.untitled'),
      undefined,
      components.people?.peek(),
    );
  };

  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    const preview = new PreviewController({
      container,
      project: latest.current.project,
      itemId: latest.current.itemId,
      mirrored: latestMirrored.current,
      display,
      drawings: drawingsOf(paintedProject()),
      ...(latest.current.frame ? { frame: latest.current.frame } : {}),
      ...(latest.current.outlines ? { outlines: latest.current.outlines } : {}),
      ...(latest.current.interactive ? { interactive: true } : {}),
      ...(components.images ? { packageImages: components.images } : {}),
      personPhotos: personPhotosOf(session.people),
    });
    controller.current = preview;
    // The drawings depend on the catalog, the fonts and the UI locale (`annotation.untitled`): the
    // host rebuilds them, with its own cache, when any of them changes after mounting.
    let first = true;
    const stop = effect(() => {
      void components.catalog.value;
      void components.fontsEpoch.value;
      void components.people?.value;
      void locale.value;
      if (first) {
        first = false;
        return;
      }
      preview.update({ drawings: drawingsOf(paintedProject()) });
    });
    return () => {
      stop();
      controller.current = null;
      preview.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [display, components, session]);

  useEffect(() => {
    controller.current?.update({
      project,
      itemId: props.itemId,
      mirrored,
      drawings: drawingsOf(paintedProject()),
      // Always sent: a host reused for an item without them must not keep the last one's.
      frame: props.frame ?? null,
      outlines: props.outlines ?? NO_OUTLINES,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, mirrored, props.itemId, props.frame, props.outlines]);

  if (!props.interactive) return <div ref={ref} class="preview-host" />;
  return (
    <>
      <div ref={ref} class="preview-host preview-host-interactive" />
      <div class="preview-host-controls">
        <IconButton
          icon="zoomOut"
          size="sm"
          label={t('review.preview.zoomOut')}
          onClick={() => controller.current?.zoomOut()}
        />
        <IconButton
          icon="zoomIn"
          size="sm"
          label={t('review.preview.zoomIn')}
          onClick={() => controller.current?.zoomIn()}
        />
        <IconButton
          icon="fit"
          size="sm"
          label={t('review.preview.fit')}
          onClick={() => controller.current?.fit()}
        />
      </div>
    </>
  );
}
