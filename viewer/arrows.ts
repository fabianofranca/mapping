import type { Group } from 'konva/lib/Group';
import { DEFAULT_ARROW_LOOK, lookOfType, type ArrowLook } from '../src/model/arrowLook';
import { paletteFor } from '../src/model/arrowPalette';
import { arrowScene } from '../src/model/arrowScene';
import type { SpaceArrow } from '../src/model/arrowSpace';
import { routeBetween } from '../src/model/arrows';
import type { FieldValues } from '../src/model/components/componentFormat';
import type { TextMeasurer } from '../src/model/components/instantiate';
import type { Library } from '../src/model/components/library';
import type { Box } from '../src/model/components/screen';
import { baseNode } from '../src/model/components/scene';
import { parseSpec, type Spec, type SpecAnnotationType } from '../src/model/spec';
import { renderScene } from '../src/canvas/components/renderScene';

// The viewer's arrows (stage #4306, MV3): the host passes arrows between instance ids and the viewer draws them with
// the canvas's geometry and the look the library's type declares. Image only: the layer never listens to the pointer.

/** The drawing mode as an axis → entry map (`ModeMap`, spelled out: the package declarations stay light). */
type ModeMap = Readonly<Record<string, string>>;

/** An arrow the host asks the viewer to draw between two instances of the screen. */
export interface ViewerArrow {
  /** Id of the instance the arrow leaves. */
  readonly from: string;
  /** Id of the instance the arrow arrives at. */
  readonly to: string;
  /** The label chip's text. */
  readonly name?: string;
  /** The route: `curve` (the default), `straight` or `elbow`. */
  readonly style?: 'straight' | 'curve' | 'elbow';
  /** The library type whose `arrows` give the look; an unknown type, or one that declares none, gives today's look. */
  readonly typeId?: string;
  /** The type's field values: they pick the `variants` case. */
  readonly values?: FieldValues;
}

/** The specialization of a library with its annotation types by id (parsed once per library). */
interface SpecTypes {
  readonly spec: Spec;
  readonly types: ReadonlyMap<string, SpecAnnotationType>;
}

const specsOfLibrary = new WeakMap<Library, SpecTypes | null>();

function specTypesOf(library: Library): SpecTypes | undefined {
  const known = specsOfLibrary.get(library);
  if (known !== undefined) return known ?? undefined;
  const parsed = parseSpec(library.specJson);
  if (!parsed.ok) {
    specsOfLibrary.set(library, null);
    return undefined;
  }
  const types = new Map<string, SpecAnnotationType>();
  for (const layer of parsed.spec.layers) {
    for (const type of layer.annotationTypes) types.set(type.id, type);
  }
  const found = { spec: parsed.spec, types };
  specsOfLibrary.set(library, found);
  return found;
}

/** The look of an arrow: its type's `arrows` in the drawing mode, else today's look. */
function lookOf(
  arrow: ViewerArrow,
  library: Library | undefined,
  selection: ModeMap | undefined,
): ArrowLook {
  if (arrow.typeId === undefined || library === undefined) return DEFAULT_ARROW_LOOK;
  const found = specTypesOf(library);
  const type = found?.types.get(arrow.typeId);
  if (found === undefined || type === undefined) return DEFAULT_ARROW_LOOK;
  return lookOfType(found.spec, type, arrow.values ?? {}, selection);
}

/** The arrows as the model draws them: each route on the two instances' boxes; an unknown end is skipped. */
function spaceArrowsOfViewer(
  arrows: readonly ViewerArrow[],
  boxOf: (id: string) => Box | undefined,
  library: Library | undefined,
  selection: ModeMap | undefined,
): readonly SpaceArrow[] {
  const result: SpaceArrow[] = [];
  arrows.forEach((arrow, index) => {
    const from = boxOf(arrow.from);
    const to = boxOf(arrow.to);
    if (from === undefined || to === undefined) return;
    const style = arrow.style ?? 'curve';
    result.push({
      id: `viewer-arrow-${index}`,
      from: arrow.from,
      to: arrow.to,
      name: arrow.name ?? null,
      style,
      route: routeBetween(from, to, style, null, null, []),
      look: lookOf(arrow, library, selection),
    });
  });
  return result;
}

export interface ArrowLayerInput {
  readonly arrows: readonly ViewerArrow[];
  readonly boxOf: (id: string) => Box | undefined;
  readonly library: Library | undefined;
  /** The drawing mode as an axis → entry map. */
  readonly selection: ModeMap | undefined;
  /** The screen's background (it picks the palette). */
  readonly background: string | undefined;
  /** The stage's scale: the arrows keep their on-screen sizes at any scale. */
  readonly scale: number;
  readonly measure: TextMeasurer;
}

/**
 * The arrows as a Konva group in screen coordinates (to sit in a layer of the stage), or `undefined` with nothing to
 * draw. The scene is built in output pixels at the stage's scale and the group takes the scale back, so the strokes,
 * markers and chips keep their canvas sizes while the positions follow the screen.
 */
export function buildArrowGroup(input: ArrowLayerInput): Group | undefined {
  const drawn = spaceArrowsOfViewer(
    input.arrows,
    input.boxOf,
    input.library,
    input.selection,
  );
  if (drawn.length === 0) return undefined;
  const nodes = arrowScene(
    drawn,
    paletteFor(input.background),
    input.scale,
    input.measure,
  );
  const { root } = renderScene({
    root: {
      ...baseNode({ id: 'arrows', name: 'arrows' }),
      type: 'group',
      children: nodes,
    },
    warnings: [],
  });
  root.listening(false);
  root.scale({ x: 1 / input.scale, y: 1 / input.scale });
  return root;
}
