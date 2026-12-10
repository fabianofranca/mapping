// The design rule index (stage #3585, DG1, decisions 1 to 4 and 8).
// Ids are append-only (decision 2): #3587, the playbook and the intent tree cite them. This test
// pins the list in order; a rule is never renamed or removed: a rule that stops applying keeps
// its id with `retired: true`.
import { describe, expect, it } from 'vitest';
import {
  DESIGN_RULES,
  DESIGN_TOPICS,
  designRule,
  designRuleIndex,
  rulesOfTopic,
  type DesignRule,
} from '../../../src/model/design';

const IDS = [
  'spacing.scale',
  'spacing.proximity',
  'spacing.consistent',
  'spacing.screen-margin',
  'spacing.padding-contains',
  'spacing.edge-clearance',
  'spacing.vertical-rhythm',
  'alignment.one-start-edge',
  'alignment.near-miss',
  'alignment.center-short-only',
  'alignment.baseline',
  'hierarchy.one-primary-action',
  'hierarchy.emphasis-order',
  'hierarchy.text-levels',
  'hierarchy.size-or-weight',
  'hierarchy.main-content-first',
  'typography.roles-only',
  'typography.max-sizes',
  'typography.line-length',
  'typography.min-size',
  'typography.no-long-caps',
  'color.text-contrast',
  'color.non-text-contrast',
  'color.not-only-signal',
  'color.semantic',
  'color.tokens-only',
  'layout.per-container-class',
  'layout.max-content-width',
  'layout.touch-target',
  'layout.scroll-and-fixed',
  'layout.no-overlap',
  'components.right-type',
  'components.destructive-apart',
  'components.one-icon-set',
  'components.max-actions-in-bar',
  'forms.visible-label',
  'forms.error-identified',
  'forms.grouped-ordered',
  'forms.required-marked',
  'forms.helper-under-field',
  'forms.primary-at-end',
  'states.covered',
  'states.next-step',
  'states.disabled-vs-hidden',
  'navigation.one-way-back',
  'navigation.destination-count',
  'navigation.current-place',
  'content.verbs-on-actions',
  'content.sentence-case',
  'content.same-term',
  'content.formatted-values',
  'accessibility.reading-order',
  'accessibility.accessible-name',
];

const rule = (id: string): DesignRule => {
  const r = designRule(id);
  if (!r) throw new Error(`no rule ${id}`);
  return r;
};

describe('DESIGN_TOPICS', () => {
  it('has the twelve topics in order, with their names', () => {
    expect(DESIGN_TOPICS.map((t) => [t.id, t.name])).toEqual([
      ['spacing', 'Spacing'],
      ['alignment', 'Alignment'],
      ['hierarchy', 'Hierarchy'],
      ['typography', 'Typography'],
      ['color', 'Color and contrast'],
      ['layout', 'Layout and density'],
      ['components', 'Components'],
      ['forms', 'Forms'],
      ['states', 'States'],
      ['navigation', 'Navigation'],
      ['content', 'Content'],
      ['accessibility', 'Accessibility'],
    ]);
  });
});

describe('DESIGN_RULES', () => {
  it('pins the 53 ids in order', () => {
    expect(DESIGN_RULES.map((r) => r.id)).toEqual(IDS);
    expect(DESIGN_RULES).toHaveLength(53);
  });
  it('shapes the id as <topic>.<name> and starts it with the rule topic', () => {
    for (const r of DESIGN_RULES) {
      expect(r.id).toMatch(/^[a-z0-9][a-z0-9-]*\.[a-z0-9][a-z0-9-]*$/);
      expect(r.id.split('.')[0]).toBe(r.topic);
      expect(DESIGN_TOPICS.some((t) => t.id === r.topic)).toBe(true);
    }
  });
  it('has exactly the eight must rules (decision 4)', () => {
    expect(DESIGN_RULES.filter((r) => r.severity === 'must').map((r) => r.id)).toEqual([
      'color.text-contrast',
      'color.non-text-contrast',
      'color.not-only-signal',
      'layout.touch-target',
      'forms.visible-label',
      'forms.error-identified',
      'accessibility.reading-order',
      'accessibility.accessible-name',
    ]);
    expect(DESIGN_RULES.filter((r) => r.severity === 'should')).toHaveLength(45);
  });
  it('keeps the text word for word', () => {
    expect(rule('spacing.scale').text).toBe(
      'Every gap, padding and margin is a value of the spacing scale.',
    );
    expect(rule('color.text-contrast').text).toBe(
      'Text has a contrast of at least 4.5:1 against its background; large text, at least 3:1.',
    );
    expect(rule('accessibility.accessible-name').text).toBe(
      'Every control and every meaningful image has an accessible name.',
    );
    expect(rule('forms.visible-label').text).toBe(
      'Every field has a visible label; a placeholder is not a label.',
    );
  });
  it('pins every params default', () => {
    const withParams = DESIGN_RULES.filter((r) => Object.keys(r.params).length > 0);
    expect(Object.fromEntries(withParams.map((r) => [r.id, r.params]))).toEqual({
      'spacing.proximity': { minRatio: 1.5 },
      'spacing.consistent': { maxDifference: 4 },
      'spacing.vertical-rhythm': { maxGaps: 3 },
      'alignment.near-miss': { maxOffset: 3, minOffset: 1 },
      'alignment.center-short-only': { maxLines: 2 },
      'hierarchy.one-primary-action': { max: 1 },
      'hierarchy.text-levels': { max: 3 },
      'typography.max-sizes': { max: 4 },
      'typography.line-length': { min: 45, max: 75 },
      'typography.min-size': { min: 12 },
      'typography.no-long-caps': { maxWords: 3 },
      'color.text-contrast': {
        min: 4.5,
        minLarge: 3,
        largeSize: 24,
        largeBoldSize: 18.66,
      },
      'color.non-text-contrast': { min: 3 },
      'layout.max-content-width': { maxWidth: 720 },
      'layout.touch-target': { min: 24 },
      'layout.no-overlap': { tolerance: 1 },
      'components.max-actions-in-bar': { max: 3 },
      'navigation.destination-count': { min: 3, max: 5 },
    });
  });
  it('pins every inputs entry', () => {
    const withInputs = DESIGN_RULES.filter((r) => r.inputs.length > 0);
    expect(Object.fromEntries(withInputs.map((r) => [r.id, r.inputs]))).toEqual({
      'spacing.scale': ['spacing.scale'],
      'spacing.screen-margin': ['spacing.screenMargin'],
      'hierarchy.one-primary-action': ['actions.primary'],
      'hierarchy.emphasis-order': ['actions.primary'],
      'typography.roles-only': ['typography.roles'],
      'typography.max-sizes': ['typography.roles'],
      'forms.primary-at-end': ['actions.primary'],
    });
  });
  it('pins the audit lists of the fourteen checks', () => {
    const withAudit = DESIGN_RULES.filter((r) => r.audit.length > 0);
    expect(Object.fromEntries(withAudit.map((r) => [r.id, r.audit]))).toEqual({
      'spacing.scale': ['spacing-off-scale'],
      'spacing.consistent': ['spacing-inconsistent'],
      'spacing.proximity': ['spacing-proximity'],
      'spacing.screen-margin': ['edge-crowded'],
      'alignment.near-miss': ['alignment-near-miss'],
      'hierarchy.one-primary-action': ['primary-action-count'],
      'color.text-contrast': ['contrast-low'],
      'color.non-text-contrast': ['contrast-parts-low'],
      'typography.min-size': ['text-too-small'],
      'typography.max-sizes': ['type-scale'],
      'typography.roles-only': ['type-scale'],
      'layout.touch-target': ['touch-target-small', 'touch-target-overlap'],
      'layout.no-overlap': ['overlap'],
      'accessibility.accessible-name': ['accessible-label-missing'],
    });
  });
  it('the audit adds two parameters and no id, sentence or severity changes', () => {
    expect(designRule('spacing.consistent')?.params).toEqual({ maxDifference: 4 });
    expect(designRule('alignment.near-miss')?.params).toEqual({
      maxOffset: 3,
      minOffset: 1,
    });
  });
});

describe('lookups', () => {
  it('every topic has at least one rule', () => {
    for (const t of DESIGN_TOPICS) expect(rulesOfTopic(t.id).length).toBeGreaterThan(0);
  });
  it('rulesOfTopic keeps the index order', () => {
    expect(rulesOfTopic('navigation').map((r) => r.id)).toEqual([
      'navigation.one-way-back',
      'navigation.destination-count',
      'navigation.current-place',
    ]);
  });
  it('designRule gives the rule or undefined, and the same object every time', () => {
    expect(designRule('layout.touch-target')).toBe(designRule('layout.touch-target'));
    expect(designRule('nope.nope')).toBeUndefined();
  });
  it('a retired rule leaves rulesOfTopic and stays in designRule', () => {
    const retired: DesignRule = {
      ...DESIGN_RULES[0]!,
      id: 'spacing.gone',
      retired: true,
    };
    const index = designRuleIndex([...DESIGN_RULES, retired]);
    expect(index.designRule('spacing.gone')).toBe(retired);
    expect(index.rulesOfTopic('spacing').some((r) => r.id === 'spacing.gone')).toBe(
      false,
    );
    expect(index.rulesOfTopic('spacing')).toHaveLength(rulesOfTopic('spacing').length);
  });
});
