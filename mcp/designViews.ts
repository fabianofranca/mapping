import {
  DEFAULT_SCREEN_MARGIN_BREAKPOINT,
  DEFAULT_SCREEN_MARGIN_NARROW,
  DEFAULT_SCREEN_MARGIN_WIDE,
  DESIGN_TOPICS,
  draftDesign,
  libraryRules,
  resolveDesign,
  rulesOfTopic,
  searchDesignRules,
  type DesignComponents,
  type DesignDraft,
  type DesignRule,
  type DesignSearchEntry,
  type DesignTopicId,
  type DesignValueKey,
  type LibraryRuleChange,
  type LibraryRules,
  type ResolvedDesign,
  type Spec,
} from '../src/model';
import { DESIGN_GUIDE, ruleGuide } from '../src/model/design/guide';

// The JSON of each mode of `get_design_guidance` (stage #3585, DG5, decisions 6, 15, 17, 19 and 20). It only
// builds JSON from the model's functions: the rules, the inference, the draft and the search live in
// `src/model/design/`.

type Json = Record<string, unknown>;

/** A library in scope: its specialization and the parsed component file of each type that has one. */
export interface ScopedLibrary {
  readonly spec: Spec;
  readonly components: DesignComponents;
}

/** What the views read of a library, computed once. */
export interface AnalysedLibrary {
  readonly spec: Spec;
  readonly resolved: ResolvedDesign;
  readonly draft: DesignDraft;
  readonly rules: LibraryRules;
}

export const GUIDE_URI = 'mapping-docs://DESIGN-GUIDE.md';

const VALUE_KEYS: readonly DesignValueKey[] = [
  'spacing.scale',
  'spacing.screenMargin',
  'typography.roles',
  'actions.primary',
];

export function analyse(library: ScopedLibrary): AnalysedLibrary {
  return {
    spec: library.spec,
    resolved: resolveDesign(library.spec, library.components),
    draft: draftDesign(library.spec, library.components),
    rules: libraryRules(library.spec),
  };
}

// ---- A rule ----------------------------------------------------------------------------------------

function changeView(spec: string, change: LibraryRuleChange): Json {
  return {
    spec,
    reason: change.reason,
    ...(change.off === true ? { off: true } : {}),
    ...(change.params === undefined ? {} : { params: change.params }),
    ...(change.audited === false ? { audited: false } : {}),
  };
}

/** The rule as it is, plus the change each library makes to it and the source of the values it reads. */
export function ruleView(rule: DesignRule, libraries: readonly AnalysedLibrary[]): Json {
  const changes = libraries.flatMap((lib) => {
    const change = lib.rules.changes[rule.id];
    return change === undefined ? [] : [changeView(lib.spec.id, change)];
  });
  const inputs: Record<string, Record<string, string>> = {};
  const unknown: Record<string, string[]> = {};
  for (const lib of libraries) {
    if (rule.inputs.length === 0) break;
    const sources = Object.fromEntries(
      rule.inputs.map((key) => [key, lib.draft.sources[key as DesignValueKey]]),
    ) as Record<string, string>;
    inputs[lib.spec.id] = sources;
    const missing = Object.keys(sources).filter((key) => sources[key] === 'unknown');
    if (missing.length > 0) unknown[lib.spec.id] = missing;
  }
  return {
    id: rule.id,
    severity: rule.severity,
    text: rule.text,
    ...(Object.keys(rule.params).length > 0 ? { params: rule.params } : {}),
    ...(rule.audit.length > 0 ? { audit: rule.audit } : {}),
    ...(Object.keys(inputs).length === 0 ? {} : { inputs }),
    ...(Object.keys(unknown).length === 0 ? {} : { unknown }),
    ...(changes.length > 0 ? { changes } : {}),
  };
}

/** A library's own rule, with the specialization it comes from. */
function ownRuleView(spec: string, rule: LibraryRules['own'][number]): Json {
  return {
    id: rule.id,
    spec,
    topic: rule.topic,
    severity: rule.severity,
    text: rule.text,
    ...(rule.why === undefined ? {} : { why: rule.why }),
  };
}

const withoutTopic = (view: Json): Json =>
  Object.fromEntries(Object.entries(view).filter(([key]) => key !== 'topic'));

// ---- A library -------------------------------------------------------------------------------------

function scaleView(resolved: ResolvedDesign): Json {
  const { steps, base, source } = resolved.spacing.scale;
  const tokens = steps.flatMap((step) => step.token ?? []);
  return {
    values: steps.map((step) => step.value),
    ...(tokens.length > 0 ? { tokens } : {}),
    ...(base === undefined ? {} : { base }),
    source,
  };
}

function marginView(resolved: ResolvedDesign): Json {
  const { source, value, by, values } = resolved.spacing.screenMargin;
  return {
    source,
    ...(value === undefined ? {} : { value }),
    ...(by === undefined ? {} : { by }),
    ...(values === undefined ? {} : { values }),
    ...(source === 'default' && value === undefined && values === undefined
      ? {
          byWidth: {
            breakpoint: DEFAULT_SCREEN_MARGIN_BREAKPOINT,
            narrow: DEFAULT_SCREEN_MARGIN_NARROW,
            wide: DEFAULT_SCREEN_MARGIN_WIDE,
          },
        }
      : {}),
  };
}

function valueViews(resolved: ResolvedDesign, keys: ReadonlySet<DesignValueKey>): Json {
  const out: Json = {};
  const spacing: Json = {};
  if (keys.has('spacing.scale')) spacing.scale = scaleView(resolved);
  if (keys.has('spacing.screenMargin')) spacing.screenMargin = marginView(resolved);
  if (Object.keys(spacing).length > 0) out.spacing = spacing;
  if (keys.has('typography.roles')) {
    out.typography = {
      roles: resolved.typography.roles,
      sizes: resolved.typography.sizes,
      source: resolved.typography.source,
    };
  }
  if (keys.has('actions.primary')) {
    out.actions = { primary: resolved.actions.primary, source: resolved.actions.source };
  }
  return out;
}

const MISSING_HINT =
  'the library can declare these in "design" (get_design_guidance with draft: true writes a first version)';

export interface LibraryFilter {
  /** Only these values (default: the four). */
  readonly values?: ReadonlySet<DesignValueKey>;
  /** Only the documents that speak about this topic (default: every document with `topics`). */
  readonly topic?: DesignTopicId;
  /** Leave out the library's own rules and changes (a topic and a rule list them itself). */
  readonly withoutRules?: true;
}

/** The compact library of decision 19. */
export function libraryView(lib: AnalysedLibrary, filter: LibraryFilter = {}): Json {
  const keys = filter.values ?? new Set(VALUE_KEYS);
  const documents = (lib.spec.documents ?? [])
    .filter((d) => d.topics !== undefined && d.topics.length > 0)
    .filter((d) => filter.topic === undefined || d.topics?.includes(filter.topic))
    .map((d) => ({ id: d.id, name: d.name, topics: d.topics }));
  const missing = VALUE_KEYS.filter(
    (key) => keys.has(key) && lib.draft.sources[key] !== 'declared',
  );
  return {
    spec: lib.spec.id,
    name: lib.spec.name,
    declared: lib.spec.design !== undefined,
    ...valueViews(lib.resolved, keys),
    ...(filter.withoutRules === true
      ? {}
      : {
          rules: {
            own: lib.rules.own.map((rule) =>
              withoutTopic(ownRuleView(lib.spec.id, rule)),
            ),
            changes: Object.fromEntries(
              Object.entries(lib.rules.changes).map(([id, change]) => [
                id,
                changeView(lib.spec.id, change),
              ]),
            ),
          },
        }),
    documents,
    ...(missing.length > 0 ? { missing, hint: MISSING_HINT } : {}),
  };
}

// ---- The modes -------------------------------------------------------------------------------------

/** No selector: the twelve topics, the libraries, the guide and a hint. */
export function overviewView(libraries: readonly AnalysedLibrary[]): Json {
  return {
    topics: DESIGN_TOPICS.map((topic) => {
      const rules = rulesOfTopic(topic.id);
      return {
        id: topic.id,
        name: topic.name,
        rules: rules.length,
        must: rules.filter((r) => r.severity === 'must').length,
      };
    }),
    libraries: libraries.map((lib) => libraryView(lib)),
    guide: GUIDE_URI,
    hint:
      'read a topic with `topic`, one rule with `ruleId`, ask a question with `query`; the whole guide is the resource ' +
      GUIDE_URI,
  };
}

const valuesOf = (rules: readonly DesignRule[]): ReadonlySet<DesignValueKey> =>
  new Set(
    rules.flatMap((rule) =>
      rule.inputs.filter((key): key is DesignValueKey =>
        (VALUE_KEYS as readonly string[]).includes(key),
      ),
    ),
  );

/** `topic`: the libraries' own rules of the topic first, then the generic ones in the order of the index. */
export function topicView(
  id: DesignTopicId,
  libraries: readonly AnalysedLibrary[],
): Json {
  const topic = DESIGN_TOPICS.find((t) => t.id === id)!;
  const rules = rulesOfTopic(id);
  const own = libraries.flatMap((lib) =>
    lib.rules.own
      .filter((rule) => rule.topic === id)
      .map((rule) => withoutTopic(ownRuleView(lib.spec.id, rule))),
  );
  return {
    topic: { id: topic.id, name: topic.name, summary: DESIGN_GUIDE[id].summary },
    rules: [...own, ...rules.map((rule) => ruleView(rule, libraries))],
    libraries: libraries.map((lib) =>
      libraryView(lib, { values: valuesOf(rules), topic: id, withoutRules: true }),
    ),
  };
}

/** `ruleId` of a generic rule: the compact rule plus the long text. */
export function genericRuleView(
  rule: DesignRule,
  libraries: readonly AnalysedLibrary[],
): Json {
  const guide = ruleGuide(rule.id);
  return {
    rule: {
      ...ruleView(rule, libraries),
      topic: rule.topic,
      ...(guide === undefined
        ? {}
        : {
            why: guide.why,
            check: guide.check,
            good: guide.good,
            bad: guide.bad,
            ...(guide.reference === undefined ? {} : { reference: guide.reference }),
          }),
    },
    libraries: libraries.map((lib) =>
      libraryView(lib, {
        values: valuesOf([rule]),
        topic: rule.topic,
        withoutRules: true,
      }),
    ),
  };
}

/** `ruleId` of a library's own rule. */
export function ownRuleResult(
  spec: string,
  rule: LibraryRules['own'][number],
  libraries: readonly AnalysedLibrary[],
): Json {
  return {
    rule: ownRuleView(spec, rule),
    libraries: libraries.map((lib) =>
      libraryView(lib, {
        values: new Set(),
        topic: rule.topic as DesignTopicId,
        withoutRules: true,
      }),
    ),
  };
}

/** The ids of the topic a `ruleId` names before the first `.`, else the twelve topic ids. */
export function availableRuleIds(ruleId: string): string[] {
  const topic = ruleId.slice(0, Math.max(0, ruleId.indexOf('.')));
  const known = DESIGN_TOPICS.find((t) => t.id === topic);
  return known === undefined
    ? DESIGN_TOPICS.map((t) => t.id)
    : rulesOfTopic(known.id).map((r) => r.id);
}

interface SearchEntry extends DesignSearchEntry {
  readonly spec?: string;
  readonly view: Json;
}

function searchEntries(libraries: readonly AnalysedLibrary[]): SearchEntry[] {
  const topicName = (id: string): string =>
    DESIGN_TOPICS.find((t) => t.id === id)?.name ?? id;
  const own = libraries.flatMap((lib) =>
    lib.rules.own.map((rule): SearchEntry => {
      const view = ownRuleView(lib.spec.id, rule);
      return {
        id: rule.id,
        topic: rule.topic,
        topicName: topicName(rule.topic),
        text: rule.text,
        ...(rule.why === undefined ? {} : { why: rule.why }),
        own: true,
        spec: lib.spec.id,
        view,
      };
    }),
  );
  const generic = DESIGN_TOPICS.flatMap((topic) =>
    rulesOfTopic(topic.id).map((rule): SearchEntry => {
      const guide = ruleGuide(rule.id);
      return {
        id: rule.id,
        topic: rule.topic,
        topicName: topic.name,
        text: rule.text,
        ...(guide === undefined ? {} : { why: guide.why, check: guide.check }),
        view: { ...ruleView(rule, libraries), topic: rule.topic, why: guide?.why },
      };
    }),
  );
  return [...own, ...generic];
}

/** `query`: the best `limit` rules, with the score and why. */
export function queryView(
  query: string,
  limit: number,
  libraries: readonly AnalysedLibrary[],
): Json {
  const matches = searchDesignRules(searchEntries(libraries), query, limit);
  return {
    query,
    matches: matches.map(({ entry, score }) => ({ ...entry.view, score })),
    libraries: libraries.map((lib) => libraryView(lib, { withoutRules: true })),
    ...(matches.length === 0
      ? {
          hint: 'nothing matches: list the topics (call with no selector) and read one with `topic`',
        }
      : {}),
  };
}

/** `draft: true`: the section for the author to confirm. */
export function draftView(lib: AnalysedLibrary): Json {
  return {
    spec: lib.spec.id,
    design: lib.draft.design,
    sources: lib.draft.sources,
    missing: lib.draft.missing,
    hint: "review the draft against the design system's documentation, paste `design` at the root of the specialization and run validate_specialization (validate_library for a package); the values in `missing` stay for the author to declare",
  };
}
