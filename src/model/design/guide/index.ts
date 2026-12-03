import type { DesignTopicId } from '../topics';
import { SPACING_GUIDE } from './spacing';
import { ALIGNMENT_GUIDE } from './alignment';
import { HIERARCHY_GUIDE } from './hierarchy';
import { TYPOGRAPHY_GUIDE } from './typography';
import { COLOR_GUIDE } from './color';
import { LAYOUT_GUIDE } from './layout';
import { COMPONENTS_GUIDE } from './components';
import { FORMS_GUIDE } from './forms';
import { STATES_GUIDE } from './states';
import { NAVIGATION_GUIDE } from './navigation';
import { CONTENT_GUIDE } from './content';
import { ACCESSIBILITY_GUIDE } from './accessibility';

/**
 * The long text of the design guide (stage #3585, DG4, decisions 2, 7 and 8): per rule id, why it
 * matters, how to check it in Mapping terms, a good and a bad example and, on a `must` rule, the
 * WCAG 2.2 success criterion; per topic, a summary. One file per topic. The ids, sentences,
 * severities and parameters live in the index (`../rules.ts`); this folder only explains them.
 *
 * Out of the app's bundle on purpose: `src/model/index.ts` and `../index.ts` do not export it.
 * Only `mcp/` and the tests import it, by path (`tests/tooling/designGuideImports.test.ts`).
 */
export type RuleGuide = {
  /** What goes wrong for the person who uses the screen when the rule is broken. */
  readonly why: string;
  /** How to verify the rule in Mapping terms. */
  readonly check: string;
  /** A short text outline (two-space indented, types written `ui/<type>`) that follows the rule. */
  readonly good: string;
  /** The same outline broken in the one way that this rule forbids. */
  readonly bad: string;
  /** The WCAG 2.2 success criterion; only on a `must` rule. */
  readonly reference?: string;
};

export type TopicGuide = {
  readonly summary: string;
  readonly rules: Readonly<Record<string, RuleGuide>>;
};

export const DESIGN_GUIDE: Readonly<Record<DesignTopicId, TopicGuide>> = {
  spacing: SPACING_GUIDE,
  alignment: ALIGNMENT_GUIDE,
  hierarchy: HIERARCHY_GUIDE,
  typography: TYPOGRAPHY_GUIDE,
  color: COLOR_GUIDE,
  layout: LAYOUT_GUIDE,
  components: COMPONENTS_GUIDE,
  forms: FORMS_GUIDE,
  states: STATES_GUIDE,
  navigation: NAVIGATION_GUIDE,
  content: CONTENT_GUIDE,
  accessibility: ACCESSIBILITY_GUIDE,
};

const RULE_GUIDES: ReadonlyMap<string, RuleGuide> = new Map(
  Object.values(DESIGN_GUIDE).flatMap((topic) => Object.entries(topic.rules)),
);

/** The long text of one rule, or `undefined` for an id with none. */
export function ruleGuide(id: string): RuleGuide | undefined {
  return RULE_GUIDES.get(id);
}
