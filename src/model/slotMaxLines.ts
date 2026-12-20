// `layout.maxLines` of a slot (decision 23 of #5491): the child markings past the last line are not drawn, keep their
// rectangle and do not count in the measure; the warning is `<n> children outside maxLines: <slot>`. Pure: the drawing
// asks which children of each drawn slot are outside.
import {
  resolveSlotLayout,
  tokenizedComponent,
  type ResolvedSlotLayout,
} from './components/arrange';
import type { ComponentFile, FieldValues } from './components/componentFormat';
import { componentSlots, slotKey } from './components/slots';
import { breakLines } from './components/wrapLines';
import type { Rect } from './types';
import { modelMessage, type ModelMessage } from './modelMessage';

/** The slot of a drawing, as much as this needs of it. */
export interface MaxLinesSlot {
  readonly id: string;
  readonly name: string;
  readonly box: Rect;
  readonly children: readonly string[];
  readonly hidden: boolean;
}

export interface OutsideMaxLines {
  /** The ids of the child markings past the last line. */
  readonly hidden: ReadonlySet<string>;
  readonly warnings: readonly ModelMessage[];
}

const NONE: OutsideMaxLines = { hidden: new Set(), warnings: [] };

/**
 * Which children of each slot with `wrap` and `maxLines` lie past the last line. The lines break on the children's
 * stored sizes in the slot's content (the sizes the arrangement left them), as `breakLines` breaks them there.
 * `rectOf` is in image pixels and `density` the pixels per component unit.
 */
export function childrenOutsideMaxLines(
  component: ComponentFile,
  values: FieldValues,
  slots: readonly MaxLinesSlot[],
  rectOf: ReadonlyMap<string, Rect>,
  density: number,
): OutsideMaxLines {
  if (!slots.some((slot) => slot.children.length > 1 && !slot.hidden)) return NONE;
  const templates = new Map(
    componentSlots(tokenizedComponent(component)).map((s) => [slotKey(s), s]),
  );
  const hidden = new Set<string>();
  const warnings: ModelMessage[] = [];
  for (const slot of slots) {
    const template = templates.get(slot.id);
    if (template === undefined || slot.hidden) continue;
    const layout = resolveSlotLayout(template, values, component.formatVersion);
    const outside = outsideOf(slot, layout, rectOf, density);
    if (outside.length === 0) continue;
    outside.forEach((id) => hidden.add(id));
    warnings.push(
      modelMessage(
        'engine.childrenOutsideMaxLines',
        { count: outside.length, name: slot.name },
        `${outside.length} children outside maxLines: ${slot.name}`,
      ),
    );
  }
  return hidden.size === 0 ? NONE : { hidden, warnings };
}

/** The children of one slot past its last line (none unless it is a `row`/`column` with `wrap` and `maxLines`). */
function outsideOf(
  slot: MaxLinesSlot,
  layout: ResolvedSlotLayout,
  rectOf: ReadonlyMap<string, Rect>,
  density: number,
): readonly string[] {
  const flows = layout.type === 'row' || layout.type === 'column';
  if (!flows || layout.wrap === 'none' || layout.maxLines === undefined) return [];
  const row = layout.type === 'row';
  const pad = layout.padding;
  const content =
    (row ? slot.box.width : slot.box.height) / density -
    (row ? pad.left + pad.right : pad.top + pad.bottom);
  const mains = slot.children.map((id) => {
    const rect = rectOf.get(id);
    return rect === undefined ? 0 : (row ? rect.width : rect.height) / density;
  });
  const kept = new Set(
    breakLines(mains, content, {
      gap: layout.gap,
      maxPerLine: layout.maxPerLine,
      maxLines: layout.maxLines,
    }).lines.flat(),
  );
  return slot.children.filter((_, i) => !kept.has(i));
}
