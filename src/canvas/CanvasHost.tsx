import { useEffect, useRef } from 'preact/hooks';
import { useEditor } from '../ui/EditorContext';
import { CanvasController } from './CanvasController';

/**
 * Mounts the `CanvasController` in a <div> and publishes it in the context's `canvas.current`
 * (commands such as "fit"). The only component that knows Konva.
 */
export function CanvasHost() {
  const {
    store,
    actions,
    display,
    ui,
    derived,
    canvas,
    view,
    review,
    quick,
    session,
    mentions,
  } = useEditor();
  const { perspective, page } = session;
  const ref = useRef<HTMLDivElement>(null);

  // The controller lives while the project is open.
  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    const controller = new CanvasController({
      container,
      store,
      actions,
      display,
      ui,
      derived,
      view,
      review,
      quick,
      perspective,
      page,
      packageImages: session.components.images,
      // The profiles and their photos: the pins of a conversation opened by a person with a photo show it.
      people: session.people,
      // The rings of the markings that mention or assign the current person, until seen.
      mentions,
    });
    canvas.current = controller;
    return () => {
      canvas.current = null;
      controller.destroy();
    };
  }, [
    store,
    actions,
    display,
    ui,
    derived,
    canvas,
    view,
    review,
    quick,
    perspective,
    page,
    session,
    mentions,
  ]);

  return <div ref={ref} class="canvas-host" />;
}
