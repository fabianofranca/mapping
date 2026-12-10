import type { DesignTopicId } from './topics';

/**
 * The index of the generic design rules (stage #3585, decisions 2 to 4 and 8). Small on purpose:
 * the format's checks, the design audit and, later, the app read it. The long text of a rule
 * (`why`, `check`, `good`, `bad`, `reference`) lives apart, in the guide.
 *
 * Ids are stable and append-only (decision 2): #3587, the screen playbook and the intent tree cite
 * them. A rule is never renamed or removed; one that stops applying keeps its id with
 * `retired: true` and leaves `rulesOfTopic`. Sizes and distances are in component units.
 */
export type DesignSeverity = 'must' | 'should';

export type DesignRule = {
  /** `<topic>.<name>`, each part `[a-z0-9][a-z0-9-]*`. */
  readonly id: string;
  readonly topic: DesignTopicId;
  readonly severity: DesignSeverity;
  /** The rule in one sentence. */
  readonly text: string;
  /** Named numbers with their defaults. */
  readonly params: Readonly<Record<string, number>>;
  /** The library values the rule reads (for example `spacing.scale`). */
  readonly inputs: readonly string[];
  /** The codes of the checks that enforce the rule today; empty when none does. */
  readonly audit: readonly string[];
  /** The rule stopped applying: it stays in `designRule` and leaves the listings. */
  readonly retired?: true;
};

function rule(
  id: string,
  severity: DesignSeverity,
  text: string,
  params: Record<string, number>,
  inputs: string[],
  audit: string[],
): DesignRule {
  return {
    id,
    topic: id.slice(0, id.indexOf('.')) as DesignTopicId,
    severity,
    text,
    params,
    inputs,
    audit,
  };
}

export const DESIGN_RULES: readonly DesignRule[] = [
  /* @__PURE__ */ rule(
    'spacing.scale',
    'should',
    'Every gap, padding and margin is a value of the spacing scale.',
    {},
    ['spacing.scale'],
    ['spacing-off-scale'],
  ),
  /* @__PURE__ */ rule(
    'spacing.proximity',
    'should',
    'The space inside a group is smaller than the space between groups, by a ratio of at least 1.5.',
    { minRatio: 1.5 },
    [],
    ['spacing-proximity'],
  ),
  /* @__PURE__ */ rule(
    'spacing.consistent',
    'should',
    'Siblings of the same group are the same distance apart.',
    { maxDifference: 4 },
    [],
    ['spacing-inconsistent'],
  ),
  /* @__PURE__ */ rule(
    'spacing.screen-margin',
    'should',
    'Content keeps the screen margin of its container class, the same on both sides.',
    {},
    ['spacing.screenMargin'],
    ['edge-crowded'],
  ),
  /* @__PURE__ */ rule(
    'spacing.padding-contains',
    'should',
    'The padding of a container is at least the gap between its children.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'spacing.edge-clearance',
    'should',
    'Text and controls never touch the edge of the surface that holds them.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'spacing.vertical-rhythm',
    'should',
    'A screen separates its sections with at most three different vertical gaps.',
    { maxGaps: 3 },
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'alignment.one-start-edge',
    'should',
    'The content of a column shares one start edge.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'alignment.near-miss',
    'should',
    'Edges that are 1 to 3 units apart are made equal.',
    { maxOffset: 3, minOffset: 1 },
    [],
    ['alignment-near-miss'],
  ),
  /* @__PURE__ */ rule(
    'alignment.center-short-only',
    'should',
    'Center only short content; text of more than two lines aligns to the start.',
    { maxLines: 2 },
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'alignment.baseline',
    'should',
    'Text in a row aligns by its baseline; icons and controls align by their center.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'hierarchy.one-primary-action',
    'should',
    'A view has one primary action.',
    { max: 1 },
    ['actions.primary'],
    ['primary-action-count'],
  ),
  /* @__PURE__ */ rule(
    'hierarchy.emphasis-order',
    'should',
    'Secondary actions use a lower emphasis than the primary action.',
    {},
    ['actions.primary'],
    [],
  ),
  /* @__PURE__ */ rule(
    'hierarchy.text-levels',
    'should',
    'A screen uses at most three text levels.',
    { max: 3 },
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'hierarchy.size-or-weight',
    'should',
    'Text levels differ in size or weight, never only in color.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'hierarchy.main-content-first',
    'should',
    'The main content comes first in reading order.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'typography.roles-only',
    'should',
    'Text uses only the type roles of the library.',
    {},
    ['typography.roles'],
    ['type-scale'],
  ),
  /* @__PURE__ */ rule(
    'typography.max-sizes',
    'should',
    'A screen uses at most four text sizes.',
    { max: 4 },
    ['typography.roles'],
    ['type-scale'],
  ),
  /* @__PURE__ */ rule(
    'typography.line-length',
    'should',
    'A line of body text holds 45 to 75 characters.',
    { min: 45, max: 75 },
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'typography.min-size',
    'should',
    'Text that people read is at least 12 units.',
    { min: 12 },
    [],
    ['text-too-small'],
  ),
  /* @__PURE__ */ rule(
    'typography.no-long-caps',
    'should',
    'No text of more than three words is set in capitals.',
    { maxWords: 3 },
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'color.text-contrast',
    'must',
    'Text has a contrast of at least 4.5:1 against its background; large text, at least 3:1.',
    { min: 4.5, minLarge: 3, largeSize: 24, largeBoldSize: 18.66 },
    [],
    ['contrast-low'],
  ),
  /* @__PURE__ */ rule(
    'color.non-text-contrast',
    'must',
    'The parts that identify a control or its state, and meaningful graphics, have a contrast of at least 3:1 against what is next to them.',
    { min: 3 },
    [],
    ['contrast-parts-low'],
  ),
  /* @__PURE__ */ rule(
    'color.not-only-signal',
    'must',
    'Color is never the only signal of a meaning: it comes with text, an icon or a shape.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'color.semantic',
    'should',
    'Semantic colors (error, success, warning) are used only for their meaning.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'color.tokens-only',
    'should',
    'Surfaces, text and icons take their color from the tokens of the library, never from a literal.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'layout.per-container-class',
    'should',
    'Each container class has its own layout: a narrow layout is not stretched over a wide container.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'layout.max-content-width',
    'should',
    'On a wide container, text content has a maximum width.',
    { maxWidth: 720 },
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'layout.touch-target',
    'must',
    'A touch target is at least 24 by 24 units, or the minimum the library declares.',
    { min: 24 },
    [],
    ['touch-target-small', 'touch-target-overlap'],
  ),
  /* @__PURE__ */ rule(
    'layout.scroll-and-fixed',
    'should',
    'Bars and the primary action stay in place; the content scrolls.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'layout.no-overlap',
    'should',
    'Sibling components do not overlap, unless one floats over the others on purpose.',
    { tolerance: 1 },
    [],
    ['overlap'],
  ),
  /* @__PURE__ */ rule(
    'components.right-type',
    'should',
    'Each job uses the type made for it: an action, a navigation and a selection are different types, and none is restyled to look like another.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'components.destructive-apart',
    'should',
    'A destructive action is set apart from the others and asks for confirmation.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'components.one-icon-set',
    'should',
    'Icons come from one set, in one style and one size per context.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'components.max-actions-in-bar',
    'should',
    'A bar shows at most three actions; the others go into an overflow.',
    { max: 3 },
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'forms.visible-label',
    'must',
    'Every field has a visible label; a placeholder is not a label.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'forms.error-identified',
    'must',
    'An error is described in text next to its field: what is wrong and how to fix it.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'forms.grouped-ordered',
    'should',
    'Fields are grouped by subject, in the order the person thinks of them.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'forms.required-marked',
    'should',
    'Required and optional fields are marked the same way across the form.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'forms.helper-under-field',
    'should',
    'Helper text sits under its field, where the error text replaces it.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'forms.primary-at-end',
    'should',
    'The primary action of a form comes after its last field.',
    {},
    ['actions.primary'],
    [],
  ),
  /* @__PURE__ */ rule(
    'states.covered',
    'should',
    'A view with data has its empty, loading, error, partial and success states.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'states.next-step',
    'should',
    'An empty state and an error state say what happened and offer the next step.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'states.disabled-vs-hidden',
    'should',
    'What the person cannot do now is disabled; what never applies is hidden.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'navigation.one-way-back',
    'should',
    'Every view has one visible way back.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'navigation.destination-count',
    'should',
    'A navigation bar holds three to five destinations.',
    { min: 3, max: 5 },
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'navigation.current-place',
    'should',
    'The current place is always visible.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'content.verbs-on-actions',
    'should',
    'A button says what it does, with a verb.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'content.sentence-case',
    'should',
    'Titles, labels and buttons use sentence case.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'content.same-term',
    'should',
    'The same thing has the same name everywhere.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'content.formatted-values',
    'should',
    'Numbers, dates and money are formatted for the person, never raw.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'accessibility.reading-order',
    'must',
    'The reading order and the focus order follow the visual order.',
    {},
    [],
    [],
  ),
  /* @__PURE__ */ rule(
    'accessibility.accessible-name',
    'must',
    'Every control and every meaningful image has an accessible name.',
    {},
    [],
    ['accessible-label-missing'],
  ),
];

export type DesignRuleIndex = {
  designRule(id: string): DesignRule | undefined;
  rulesOfTopic(topic: DesignTopicId): readonly DesignRule[];
};

/** Builds the two lookups once for a list of rules (the retired ones only stay in `designRule`). */
export function designRuleIndex(rules: readonly DesignRule[]): DesignRuleIndex {
  const byId = new Map<string, DesignRule>();
  const byTopic = new Map<DesignTopicId, DesignRule[]>();
  for (const r of rules) {
    byId.set(r.id, r);
    if (r.retired) continue;
    const list = byTopic.get(r.topic) ?? [];
    list.push(r);
    byTopic.set(r.topic, list);
  }
  return {
    designRule: (id) => byId.get(id),
    rulesOfTopic: (topic) => byTopic.get(topic) ?? [],
  };
}

let shared: DesignRuleIndex | undefined;

/** The lookups of `DESIGN_RULES`, built on first use and kept: a lookup never scans the list. */
function sharedIndex(): DesignRuleIndex {
  shared ??= designRuleIndex(DESIGN_RULES);
  return shared;
}

/** A rule by id, retired ones included. */
export function designRule(id: string): DesignRule | undefined {
  return sharedIndex().designRule(id);
}

/** The rules of a topic in index order, without the retired ones. */
export function rulesOfTopic(topic: DesignTopicId): readonly DesignRule[] {
  return sharedIndex().rulesOfTopic(topic);
}
