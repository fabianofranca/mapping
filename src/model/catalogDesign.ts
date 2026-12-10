import type { Catalog, CatalogDocument } from './catalog';
import { effectiveParams, libraryRules } from './design/merge';
import type { LibraryOwnRule, LibraryRuleChange } from './design/merge';
import { resolveDesign } from './design/resolve';
import type {
  DesignComponent,
  DesignComponents,
  ResolvedDesign,
} from './design/resolveTypes';
import { type DesignRule, rulesOfTopic } from './design/rules';
import { DESIGN_TOPICS, type DesignTopicId } from './design/topics';

// What the Catalog's "Design rules" page shows (stage #3637, decisions 12 and 13): the library's four values
// with their `source`, its own rules, and the generic rules by topic with the library's changes and reasons.
// Pure, no browser API. The page calls it; `buildCatalog` never does, so its budget does not move.

/** What the library does to a generic rule, in the order the page reads it: off, changed, not audited. */
export type CatalogRuleState = 'default' | 'changed' | 'off' | 'not-audited';

/** One changed parameter, with the default it replaces. */
export interface CatalogParamChange {
  readonly name: string;
  readonly default: number;
  readonly value: number;
}

export interface CatalogGenericRule {
  readonly rule: DesignRule;
  readonly state: CatalogRuleState;
  /** The library's change on the rule, with its reason; `undefined` for a rule it leaves as it is. */
  readonly change?: LibraryRuleChange;
  /** The parameters the library changed, in the rule's order; empty unless `state` is `changed`. */
  readonly params: readonly CatalogParamChange[];
}

export interface CatalogDesignTopic {
  readonly id: DesignTopicId;
  /** The generic rules of the topic in index order, retired ones left out. */
  readonly rules: readonly CatalogGenericRule[];
  /** The library documents that speak about the topic, in the specialization's order. */
  readonly documents: readonly CatalogDocument[];
}

export interface CatalogDesign {
  readonly values: ResolvedDesign;
  readonly own: readonly LibraryOwnRule[];
  /** The twelve topics in index order. */
  readonly topics: readonly CatalogDesignTopic[];
}

function stateOf(change: LibraryRuleChange | undefined): CatalogRuleState {
  if (change === undefined) return 'default';
  if (change.off === true) return 'off';
  if (change.params !== undefined) return 'changed';
  return change.audited === false ? 'not-audited' : 'default';
}

function genericRule(rule: DesignRule, change?: LibraryRuleChange): CatalogGenericRule {
  const state = stateOf(change);
  const effective = effectiveParams(rule, change);
  const params =
    state === 'changed'
      ? Object.keys(rule.params)
          .filter((name) => effective[name] !== rule.params[name])
          .map((name) => ({
            name,
            default: rule.params[name] ?? 0,
            value: effective[name] ?? 0,
          }))
      : [];
  return {
    rule,
    state,
    ...(change === undefined ? {} : { change }),
    params,
  };
}

/** The component of each type of the catalog's entries, by type id. */
function componentsOf(catalog: Catalog): DesignComponents {
  const map = new Map<string, DesignComponent>();
  for (const layer of catalog.layers) {
    for (const entry of layer.entries) {
      if (entry.component !== null) map.set(entry.type.id, entry.component);
    }
  }
  return map;
}

/**
 * The design values, rules and topics of a catalog, or `null` when the specialization did not load.
 * Every library has the four values (declared, inferred or default).
 */
export function catalogDesign(catalog: Catalog): CatalogDesign | null {
  const spec = catalog.spec;
  if (spec === null) return null;
  const { own, changes } = libraryRules(spec);
  return {
    values: resolveDesign(spec, componentsOf(catalog)),
    own,
    topics: DESIGN_TOPICS.map(({ id }) => ({
      id,
      rules: rulesOfTopic(id).map((rule) =>
        genericRule(rule, Object.hasOwn(changes, rule.id) ? changes[rule.id] : undefined),
      ),
      documents: catalog.documents.filter((d) => d.topics.includes(id)),
    })),
  };
}
