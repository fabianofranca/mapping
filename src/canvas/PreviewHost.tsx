import { effect } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { createDrawingCache, type Project, type Rect } from '../model';
import { t } from '../i18n';
import { locale } from '../store/settings';
import { memoizedTextMeasurer, textMeasurer } from '../store/textMeasure';
import { withViewDrawingMode } from '../store/viewDrawingMode';
import { useEditor } from '../ui/EditorContext';
import { personPhotosOf } from '../storage/personPhotos';
import { PreviewController, type PreviewOutline } from './PreviewController';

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
}) {
  const { display, review, ui, session } = useEditor();
  const { components } = review;
  // The preview follows the drawing mode the person sees (stage #4347, decision 15): the project it
  // draws is `props.project` with the person's view over it, the same object without a view.
  const project = withViewDrawingMode(props.project, ui.viewDrawingMode.value);
  const ref = useRef<HTMLDivElement>(null);
  const controller = useRef<PreviewController | null>(null);
  const cache = useRef(createDrawingCache());
  const latest = useRef(props);
  latest.current = { ...props, project };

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
      display,
      drawings: drawingsOf(latest.current.project),
      ...(latest.current.frame ? { frame: latest.current.frame } : {}),
      ...(latest.current.outlines ? { outlines: latest.current.outlines } : {}),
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
      preview.update({ drawings: drawingsOf(latest.current.project) });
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
      drawings: drawingsOf(project),
      // Always sent: a host reused for an item without them must not keep the last one's.
      frame: props.frame ?? null,
      outlines: props.outlines ?? NO_OUTLINES,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, props.itemId, props.frame, props.outlines]);

  return <div ref={ref} class="preview-host" />;
}
