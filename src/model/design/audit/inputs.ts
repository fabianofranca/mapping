import type { Marking } from '../../types';
import { resolveDesign } from '../resolve';
import type { DesignComponents, DesignSpec, ResolvedDesign } from '../resolveTypes';
import type { CheckInput } from './checks';
import type { DesignLibrary } from './scope';
import { siblingSets, type SiblingSet } from './siblings';

// What the geometry checks read of a `CheckInput` besides the project (stage #3587): the library values of the
// container (`resolveDesign`, each with its `source`) and its sibling sets. Both are computed once per audit and
// shared by the checks (the audit hands every runner the same `library` and `subjects`), so four runners do not
// resolve or group the same container four times. Pure, no browser API.

const NO_COMPONENTS: DesignComponents = new Map();
const NO_LIBRARY: DesignSpec = { layers: [] };

const resolvedByLibrary = new WeakMap<DesignLibrary, ResolvedDesign>();
const setsBySubjects = new WeakMap<readonly Marking[], readonly SiblingSet[]>();
let neutral: ResolvedDesign | undefined;

/**
 * The four library values of the container (decision 5): `resolveDesign` over the picked library and the component
 * files of the catalog; with no library, the neutral defaults of the guide.
 */
export function resolvedDesignOf(input: CheckInput): ResolvedDesign {
  const { library } = input;
  if (library === null) return (neutral ??= resolveDesign(NO_LIBRARY));
  const known = resolvedByLibrary.get(library);
  if (known !== undefined) return known;
  const components = input.context.catalog?.get(library.id)?.byType ?? NO_COMPONENTS;
  const resolved = resolveDesign(library.spec, components);
  resolvedByLibrary.set(library, resolved);
  return resolved;
}

/** The sibling sets of the audited markings (decision 7), grouped once per audit. */
export function siblingSetsOf(input: CheckInput): readonly SiblingSet[] {
  const known = setsBySubjects.get(input.subjects);
  if (known !== undefined) return known;
  const sets = siblingSets(
    input.project,
    input.containerId,
    input.subjects,
    input.context.drawings,
    input.context.catalog,
  );
  setsBySubjects.set(input.subjects, sets);
  return sets;
}
