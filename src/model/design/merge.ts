import type { Spec } from '../spec';
import {
  ruleHasParam,
  type SpecDesign,
  type SpecDesignChange,
  type SpecDesignOwnRule,
} from '../specDesign';
import { designRule, type DesignRule, type DesignSeverity } from './rules';

// A library's own rules and its changes to the generic ones (stage #3585, decisions 6, 12 and 13).
// Pure, no browser API. The library wins, with a reason: a change can touch any rule, `must` ones
// included, and nothing here refuses it. `get_design_guidance` shows the generic rule as it is next
// to what the library changed; #3587 reads `effectiveParams` and `audited`.

/** A rule of the library itself (`lib.<name>`), with the default severity filled in. */
export interface LibraryOwnRule {
  readonly id: string;
  readonly topic: string;
  readonly text: string;
  readonly severity: DesignSeverity;
  readonly why?: string;
}

/** What a library does to one generic rule. */
export interface LibraryRuleChange {
  readonly reason: string;
  /** The library turns the rule off. */
  readonly off?: true;
  /** The library's numbers, by parameter name; only the rule's own parameters. */
  readonly params?: Readonly<Record<string, number>>;
  /** `check: false`: the rule stays as guidance and the library asks the design audit not to check it. */
  readonly audited?: false;
}

export interface LibraryRules {
  /** In file order. */
  readonly own: readonly LibraryOwnRule[];
  /** Generic rule id → its change. */
  readonly changes: Readonly<Record<string, LibraryRuleChange>>;
}

const isChange = (
  entry: NonNullable<SpecDesign['rules']>[number],
): entry is SpecDesignChange => 'overrides' in entry;

function ownRule(entry: SpecDesignOwnRule): LibraryOwnRule {
  return {
    id: entry.id,
    topic: entry.topic,
    text: entry.text,
    severity: entry.severity ?? 'should',
    ...(entry.why === undefined ? {} : { why: entry.why }),
  };
}

/** The parameters of a change that the rule has; an unknown name is dropped. */
function knownParams(change: SpecDesignChange): Record<string, number> {
  return Object.fromEntries(
    Object.entries(change.params ?? {}).filter(([name]) =>
      ruleHasParam(change.overrides, name),
    ),
  );
}

/**
 * The change an entry makes, or `undefined` when the rule is unknown or nothing is left of it: an entry
 * with an unknown rule id is left out, an unknown parameter name is dropped, and an entry that only
 * had unknown parameters is left out.
 */
function changeOf(entry: SpecDesignChange): LibraryRuleChange | undefined {
  if (designRule(entry.overrides) === undefined) return undefined;
  const params = knownParams(entry);
  const hasParams = Object.keys(params).length > 0;
  const onlyUnknownParams =
    entry.params !== undefined &&
    !hasParams &&
    entry.off !== true &&
    entry.check !== false;
  if (onlyUnknownParams) return undefined;
  return {
    reason: entry.reason,
    ...(entry.off === true ? { off: true as const } : {}),
    ...(hasParams ? { params } : {}),
    ...(entry.check === false ? { audited: false as const } : {}),
  };
}

/** A library's own rules and its changes to the generic ones, from the `design` section as written. */
export function libraryRules(spec: Pick<Spec, 'design'>): LibraryRules {
  const own: LibraryOwnRule[] = [];
  const changes: Record<string, LibraryRuleChange> = {};
  for (const entry of spec.design?.rules ?? []) {
    if (!isChange(entry)) {
      own.push(ownRule(entry));
      continue;
    }
    const change = changeOf(entry);
    if (change !== undefined && !Object.hasOwn(changes, entry.overrides)) {
      changes[entry.overrides] = change;
    }
  }
  return { own, changes };
}

/**
 * The parameters of a rule with the library's numbers on top of the defaults (#3587 calls it). A
 * parameter the rule does not have is ignored; the rule itself is never changed.
 */
export function effectiveParams(
  rule: DesignRule,
  change?: LibraryRuleChange,
): Record<string, number> {
  const out: Record<string, number> = { ...rule.params };
  for (const [name, value] of Object.entries(change?.params ?? {})) {
    if (Object.hasOwn(rule.params, name)) out[name] = value;
  }
  return out;
}
