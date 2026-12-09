import type { ComponentCatalog } from '../model/componentCatalog';
import type { Project } from '../model/types';
import type { PeopleLookup } from '../model/mentions';
import type { TextMeasurer } from '../model/components/instantiate';
import { layoutAfterOperation } from '../model/materializedLayout';
import type { ProjectLayout } from './history';

// The store's hook of the continuous layout (stage #3136, decision 10): after each operation and each gesture
// preview, the materialized trees whose inputs changed are laid out again, with the live catalog and the text
// measurer of the session. `layoutChanged` finds those trees by identity, so an edit that touches no
// materialized marking costs a comparison of the collections and nothing else.

export interface LayoutHookDeps {
  /** The live catalog (read at the time of use) for the project the operation gave. */
  readonly catalog: (after: Project) => ComponentCatalog;
  /** The text measurer the drawings use (read at the time of use). */
  readonly measure: () => TextMeasurer;
  /** The people's names the drawings use (`session.peopleLookup`, read at the time of use); none = the emails. */
  readonly people?: () => PeopleLookup | undefined;
}

export function createLayoutHook(deps: LayoutHookDeps): ProjectLayout {
  return (before, after, { settle }) =>
    layoutAfterOperation(
      before,
      after,
      deps.catalog(after),
      deps.measure(),
      settle,
      undefined,
      deps.people?.(),
    ).project;
}
