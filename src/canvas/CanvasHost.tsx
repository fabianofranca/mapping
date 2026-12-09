import { useEffect, useRef } from 'preact/hooks';
import { openDrawingLink } from '../ui/drawingLinks';
import { useEditor } from '../ui/EditorContext';
import { CanvasController } from './CanvasController';

/**
 * Mounts the `CanvasController` in a <div> and publishes it in the context's `canvas.current`
 * (commands such as "fit"). The only component that knows Konva.
 */
export function CanvasHost() {
  const editor = useEditor();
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
  } = editor;
  const { perspective, page } = session;
  const ref = useRef<HTMLDivElement>(null);
  // The click on a drawing's link reads the editor at that moment: the controller is not recreated for it.
  const editorRef = useRef(editor);
  editorRef.current = editor;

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
      // A link of the selected marking's drawing (stage #4150, RN4): a new tab, or the item it points to.
      onLink: (href) => openDrawingLink(editorRef.current, href),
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
