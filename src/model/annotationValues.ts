import { resolvedPlain } from './styleResolve';
import { typeOfAnnotation } from './specLookup';
import type { Annotation, JsonValue, Project } from './types';

/**
 * The values of an annotation as its readers mean them: for a typed annotation whose type is known, the resolved
 * values (`resolvedPlain`: a linked field stored empty follows its type style); for a free annotation or a type that
 * is gone, what the annotation stores. `null` when the annotation has no values. A reader that asks what a field
 * says (a notice, a label, a search, a case) uses this; the writers keep reading the stored values.
 */
export function meaningValues(
  p: Project,
  a: Annotation,
): Readonly<Record<string, JsonValue>> | null {
  if (a.values === null) return null;
  const type = typeOfAnnotation(p, a)?.type;
  return type === undefined ? a.values : resolvedPlain(p, a, type);
}
