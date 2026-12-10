// Type of the Palette item being dragged (the Palette drag lives in `paletteDrag.ts`). It is set when the
// pointer drag starts and cleared when it ends, however it ends.

export interface DraggedComponent {
  readonly specId: string;
  readonly typeId: string;
}

let dragged: DraggedComponent | null = null;

export function setDraggedComponent(next: DraggedComponent | null): void {
  dragged = next;
}

export function draggedComponent(): DraggedComponent | null {
  return dragged;
}
