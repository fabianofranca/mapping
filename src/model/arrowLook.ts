import { colorOverWhite } from './components/tokens';
import type { FieldValues } from './components/componentFormat';
import { effectiveDrawingMode, type DrawingModeSelection } from './drawingMode';
import { memoByProject, projectIndex, typeKey, type ProjectIndex } from './projectIndex';
import { tokenTablesOf } from './projectTokens';
import type { Spec, SpecAnnotationType } from './spec';
import { resolvedValues } from './styleResolve';
import type {
  ArrowLine,
  ArrowMarker,
  SpecArrowCase,
  SpecArrowColor,
  SpecArrows,
} from './specArrows';
import type { Annotation, Arrow, Project } from './types';

// The look of an arrow (stage #4150, RN3; decision 15, extended by the delivery of #4300, A1, decision 9): the
// first source that declares `arrows` decides, whole (keys are never merged across annotations): the arrow's own
// annotations in project order, then its `from` marking's, then its `to` marking's; else today's look (a solid line,
// no start marker, a head, no color). The deciding annotation's `variants` case is picked by that annotation's own
// field value (else the field's `default`, else the base). A token color is read in the drawing mode of the arrow's
// points space: its container's when both ends are in it, else the project's. Pure model data: the canvas draws
// it, the project does not store it. No browser APIs: reusable by the MCP server.

/** How an arrow is drawn: the body's stroke, the markers of both ends and the resolved color (`null`: the canvas's). */
export interface ArrowLook {
  readonly line: ArrowLine;
  readonly start: ArrowMarker;
  readonly end: ArrowMarker;
  /** `#RRGGBB` (a literal, or the token's color in the arrow's drawing mode), or `null` for the canvas's own. */
  readonly color: string | null;
}

/** One object per look, so a look is compared by identity (the canvas caches by it). */
const LOOKS = new Map<string, ArrowLook>();

function lookOf(
  line: ArrowLine,
  start: ArrowMarker,
  end: ArrowMarker,
  color: string | null,
): ArrowLook {
  const key = `${line}:${start}:${end}:${color ?? ''}`;
  let look = LOOKS.get(key);
  if (look === undefined) {
    look = Object.freeze({ line, start, end, color });
    LOOKS.set(key, look);
  }
  return look;
}

/** Today's look: a solid line with an arrow head and no start marker. */
export const DEFAULT_ARROW_LOOK: ArrowLook = lookOf('solid', 'none', 'arrow', null);

/** The `arrows` and the look an annotation gives, or `undefined` when its type declares none. */
interface Declared {
  readonly arrows: SpecArrows;
  readonly annotation: Annotation;
}

function declaredBy(index: ProjectIndex, annotation: Annotation): Declared | undefined {
  if (annotation.type === null) return undefined;
  const type = index.types.get(typeKey(annotation.type.specId, annotation.type.typeId));
  return type?.type.arrows === undefined
    ? undefined
    : { arrows: type.type.arrows, annotation };
}

/** The first annotation on the item (a marking or an arrow) whose type declares `arrows`. */
function declaredOn(index: ProjectIndex, itemId: string): Declared | undefined {
  for (const annotation of index.annotationsByMarking.get(itemId) ?? []) {
    const declared = declaredBy(index, annotation);
    if (declared !== undefined) return declared;
  }
  return undefined;
}

/**
 * The value that picks the case: the annotation's meaning of the field (`resolvedValues`: a linked field stored empty
 * follows its style), else the field's `default`.
 */
function variantValue(
  p: Project,
  index: ProjectIndex,
  annotation: Annotation,
  field: string,
): string | undefined {
  if (annotation.type === null) return undefined;
  const type = index.types.get(typeKey(annotation.type.specId, annotation.type.typeId));
  if (type === undefined) return undefined;
  const raw = resolvedValues(p, annotation, type.type)[field]?.value;
  if (typeof raw === 'string' && raw !== '') return raw;
  const declared = type.type.fields.find((f) => f.key === field);
  return declared?.type === 'enum' ? declared.default : undefined;
}

/** The container both ends are in, else `null` (the project's mode): `arrowPointsSpace`'s container. */
function sharedContainer(index: ProjectIndex, arrow: Arrow): string | null {
  const from = index.markings.get(arrow.from);
  const to = index.markings.get(arrow.to);
  if (!from || !to || from.containerId === null) return null;
  return from.containerId === to.containerId ? from.containerId : null;
}

/** `#RRGGBB` of a look color in a drawing mode; a token that does not resolve gives `null`. */
function colorFrom(
  color: SpecArrowColor | undefined,
  spec: Pick<Spec, 'tokens'> | null | undefined,
  selection: DrawingModeSelection | undefined,
): string | null {
  if (color === undefined) return null;
  if (typeof color === 'string') return color.toUpperCase();
  const value = tokenTablesOf(spec?.tokens)?.get(selection)[color.$token];
  return typeof value === 'string' ? (colorOverWhite(value) ?? null) : null;
}

/** The first source that declares `arrows`: the arrow's own annotations, then its `from` and its `to` marking's. */
function deciding(index: ProjectIndex, arrow: Arrow): Declared | undefined {
  return (
    declaredOn(index, arrow.id) ??
    declaredOn(index, arrow.from) ??
    declaredOn(index, arrow.to)
  );
}

function resolveLook(
  p: Project,
  index: ProjectIndex,
  arrow: Arrow,
): ArrowLook | undefined {
  const declared = deciding(index, arrow);
  if (declared === undefined) return undefined;
  const type = declared.annotation.type;
  const typeDef =
    type === null ? undefined : index.types.get(typeKey(type.specId, type.typeId));
  if (type === null || typeDef === undefined) return undefined;
  const field = declared.arrows.variants?.field;
  // The annotation's own meaning of the deciding field (a linked field follows its style) picks the case.
  const values: FieldValues =
    field === undefined
      ? {}
      : { [field]: variantValue(p, index, declared.annotation, field) };
  return lookOfType(
    p.specializations.find((s) => s.id === type.specId)?.spec,
    typeDef.type,
    values,
    effectiveDrawingMode(p, sharedContainer(index, arrow)),
  );
}

/** The `variants` case the values pick: the field's value, else its enum `default`, else none. */
function pickedCase(
  type: SpecAnnotationType,
  arrows: SpecArrows,
  values: FieldValues,
): SpecArrowCase | undefined {
  const variants = arrows.variants;
  if (variants === undefined) return undefined;
  const raw = values[variants.field];
  if (typeof raw === 'string' && raw !== '') return variants.cases[raw];
  const declared = type.fields.find((f) => f.key === variants.field);
  const fallback = declared?.type === 'enum' ? declared.default : undefined;
  return fallback === undefined ? undefined : variants.cases[fallback];
}

/**
 * The look an annotation type's `arrows` gives, with no project (the viewer's): the base, the `variants` case the
 * `values` pick (else the field's `default`, else the base) and the color read from the specialization's tokens in
 * the drawing mode `selection`. A type that declares no `arrows` gives today's look.
 */
export function lookOfType(
  spec: Pick<Spec, 'tokens'> | null | undefined,
  type: SpecAnnotationType,
  values: FieldValues,
  selection: DrawingModeSelection | undefined,
): ArrowLook {
  const arrows = type.arrows;
  if (arrows === undefined) return DEFAULT_ARROW_LOOK;
  const picked = pickedCase(type, arrows, values);
  // The case replaces the keys it declares; the base gives the rest.
  const merged: SpecArrowCase = { ...arrows, ...picked };
  return lookOf(
    merged.line ?? 'solid',
    merged.start ?? 'none',
    merged.end ?? 'arrow',
    colorFrom(merged.color, spec, selection),
  );
}

const NO_LOOKS: ReadonlyMap<string, ArrowLook> = new Map();

/** The arrows that declare a look other than today's, by id; a project whose types declare none costs one pass. */
const looksOf = memoByProject((p: Project): ReadonlyMap<string, ArrowLook> => {
  if (p.arrows.length === 0) return NO_LOOKS;
  const index = projectIndex(p);
  let declares = false;
  for (const { type } of index.types.values()) {
    if (type.arrows !== undefined) {
      declares = true;
      break;
    }
  }
  if (!declares) return NO_LOOKS;
  const looks = new Map<string, ArrowLook>();
  for (const arrow of p.arrows) {
    const look = resolveLook(p, index, arrow);
    if (look !== undefined) looks.set(arrow.id, look);
  }
  return looks;
});

/** The look of `arrow` in the project (memoized by project version). */
export function arrowLook(p: Project, arrow: Arrow): ArrowLook {
  return looksOf(p).get(arrow.id) ?? DEFAULT_ARROW_LOOK;
}
