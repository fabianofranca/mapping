import { resolveSlotLayout } from './components/arrange';
import { withContainer } from './components/container';
import { componentSlots, slotKey } from './components/slots';
import { markingComponent, type ComponentCatalog } from './componentCatalog';
import { drawingValues } from './componentValues';
import { DEFAULT_LABEL_TEXTS } from './refs';
import type { PeopleLookup } from './mentions';
import { componentForDrawing } from './drawingMode';
import { projectIndex } from './projectIndex';
import type { Project } from './types';

// How the children of a slot are laid out, as the interaction needs it (stage #3087, MS4, decision 12): the axis a
// dropped marking is placed along. Pure; read from the same layout the drawing and Arrange resolve.

/**
 * The flow of a slot: `row` and `column` run along x and y, `grid` (and a wrapping row or column) in reading order,
 * `none` has no order (a child is added last). `reverse` runs it from the end; `rtl` mirrors a row, a grid and a
 * wrapping line horizontally (the reading direction of the marking's space).
 */
export interface SlotFlow {
  readonly type: 'none' | 'row' | 'column' | 'grid';
  readonly reverse: boolean;
  readonly rtl: boolean;
  /** `grid` only: `vertical` fills rows (reading order), `horizontal` fills columns. */
  readonly orientation: 'vertical' | 'horizontal';
}

/** The flow of each slot (by `slotKey`) of the component a marking draws; empty when it draws none. */
export function slotFlows(
  p: Project,
  catalog: ComponentCatalog,
  markingId: string,
  /** The names the drawing reads (`drawingValues`). */
  people?: PeopleLookup,
): ReadonlyMap<string, SlotFlow> {
  const mc = markingComponent(p, catalog, markingId);
  const marking = projectIndex(p).markings.get(markingId);
  if (mc === null || marking === undefined) return new Map();
  const drawn = componentForDrawing(
    p,
    mc.component,
    marking.containerId,
    mc.specId,
    mc.annotation,
  );
  const values = withContainer(
    drawingValues(p, mc.annotation, mc.type, DEFAULT_LABEL_TEXTS, people, {
      component: mc.component,
    }).values,
    drawn.container,
  );
  return new Map(
    componentSlots(drawn.component).map((slot) => {
      const layout = resolveSlotLayout(slot, values, drawn.component.formatVersion);
      const wraps = layout.wrap !== 'none' && layout.type !== 'grid';
      const flow: SlotFlow = {
        type: wraps ? 'grid' : layout.type,
        reverse: layout.reverse,
        rtl: drawn.direction === 'rtl',
        orientation:
          layout.grid?.orientation ??
          (wraps && layout.type === 'column' ? 'horizontal' : 'vertical'),
      };
      return [slotKey(slot), flow] as const;
    }),
  );
}
