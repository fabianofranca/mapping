// The long text of the design guide (stage #3585, DG4, decisions 2, 3, 5, 7 and 8): why, how to
// check, a good and a bad example per rule, a summary per topic, the WCAG reference of the eight
// `must` rules, and the rendered markdown that the MCP resource serves.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DESIGN_RULES, DESIGN_TOPICS, rulesOfTopic } from '../../../src/model/design';
import { DESIGN_CHECKS } from '../../../src/model/design/audit';
import { DESIGN_GUIDE, ruleGuide } from '../../../src/model/design/guide';
import { READING_CHAPTER } from '../../../src/model/design/guide/reading';
import {
  MUST_SHOULD_SENTENCE,
  renderDesignGuide,
} from '../../../src/model/design/guideText';

const REFERENCES: Record<string, string> = {
  'color.text-contrast': 'WCAG 2.2 — 1.4.3 Contrast (Minimum), AA',
  'color.non-text-contrast': 'WCAG 2.2 — 1.4.11 Non-text Contrast, AA',
  'color.not-only-signal': 'WCAG 2.2 — 1.4.1 Use of Color, A',
  'layout.touch-target': 'WCAG 2.2 — 2.5.8 Target Size (Minimum), AA',
  'forms.visible-label': 'WCAG 2.2 — 3.3.2 Labels or Instructions, A',
  'forms.error-identified': 'WCAG 2.2 — 3.3.1 Error Identification, A',
  'accessibility.reading-order':
    'WCAG 2.2 — 1.3.2 Meaningful Sequence, A, and 2.4.3 Focus Order, A',
  'accessibility.accessible-name':
    'WCAG 2.2 — 4.1.2 Name, Role, Value, A, and 1.1.1 Non-text Content, A',
};

const allRuleGuides = DESIGN_RULES.map((rule) => ({ rule, guide: ruleGuide(rule.id) }));

/** Every text of the guide, the way a reader meets it: the long text per rule and per topic. */
function guideStrings(): string[] {
  const out: string[] = [];
  for (const topic of Object.values(DESIGN_GUIDE)) {
    out.push(topic.summary);
    for (const g of Object.values(topic.rules)) {
      out.push(g.why, g.check, g.good, g.bad);
      if (g.reference) out.push(g.reference);
    }
  }
  return out;
}

function sentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+/).filter((s) => s.trim() !== '');
}

describe('the guide has the text of every rule', () => {
  it.each(allRuleGuides)('$rule.id has why, check, good and bad', ({ rule, guide }) => {
    expect(guide, rule.id).toBeDefined();
    for (const field of ['why', 'check', 'good', 'bad'] as const) {
      expect(guide?.[field].trim().length, `${rule.id} ${field}`).toBeGreaterThan(0);
    }
  });

  it('every topic has a summary and keeps only rules of its own topic', () => {
    expect(Object.keys(DESIGN_GUIDE)).toEqual(DESIGN_TOPICS.map((t) => t.id));
    for (const topic of DESIGN_TOPICS) {
      const guide = DESIGN_GUIDE[topic.id];
      expect(guide.summary.trim().length, `${topic.id} summary`).toBeGreaterThan(0);
      expect(Object.keys(guide.rules).sort(), topic.id).toEqual(
        rulesOfTopic(topic.id)
          .map((r) => r.id)
          .sort(),
      );
    }
  });

  it('has no key that is not a rule id', () => {
    const ids = new Set(DESIGN_RULES.map((r) => r.id));
    for (const topic of Object.values(DESIGN_GUIDE)) {
      for (const key of Object.keys(topic.rules)) expect(ids.has(key), key).toBe(true);
    }
    expect(ruleGuide('lib.anything')).toBeUndefined();
  });
});

describe('why', () => {
  it.each(allRuleGuides)('$rule.id: two to four sentences', ({ rule, guide }) => {
    const count = sentences(guide?.why ?? '').length;
    expect(count, `${rule.id}: ${count} sentences`).toBeGreaterThanOrEqual(2);
    expect(count, `${rule.id}: ${count} sentences`).toBeLessThanOrEqual(4);
  });
});

describe('reference', () => {
  it('only the eight must rules carry one, word for word', () => {
    const withReference = allRuleGuides.filter((r) => r.guide?.reference !== undefined);
    expect(withReference.map((r) => r.rule.id).sort()).toEqual(
      Object.keys(REFERENCES).sort(),
    );
    for (const { rule, guide } of withReference) {
      expect(rule.severity, rule.id).toBe('must');
      expect(guide?.reference, rule.id).toBe(REFERENCES[rule.id]);
      expect(guide?.reference?.startsWith('WCAG 2.2 — ')).toBe(true);
    }
  });

  it('the thresholds of the text agree with the criteria', () => {
    const text = (id: string) => `${ruleGuide(id)?.why}\n${ruleGuide(id)?.check}`;
    const contrast = text('color.text-contrast');
    for (const needle of ['4.5:1', '3:1', '24', '18.66'])
      expect(contrast).toContain(needle);
    expect(text('color.non-text-contrast')).toContain('3:1');
    expect(text('layout.touch-target')).toContain('24 by 24');
  });

  it('layout.touch-target says the library declares its own minimum in accessibility.touchTarget', () => {
    expect(ruleGuide('layout.touch-target')?.check).toContain(
      'accessibility.touchTarget',
    );
  });
});

describe('check', () => {
  it('a rule that reads a library value says what to do when it is unknown or the neutral default', () => {
    for (const rule of DESIGN_RULES.filter((r) => r.inputs.length > 0)) {
      const check = ruleGuide(rule.id)?.check ?? '';
      expect(check, `${rule.id} says "unknown"`).toContain('unknown');
      expect(check, `${rule.id} says "default"`).toContain('default');
    }
  });

  // Stage #3587, decision 25: a rule that gained a check of the design audit says that the server checks it, with the
  // code and the tool. The accessibility codes keep their own wording (decision 17).
  it('a rule with a design check says the server checks it, with the code and audit_container', () => {
    const own = DESIGN_CHECKS.map((c) => c.code).slice(0, 9);
    for (const rule of DESIGN_RULES) {
      for (const code of rule.audit.filter((c) => own.includes(c))) {
        const check = ruleGuide(rule.id)?.check ?? '';
        expect(check, `${rule.id} names audit_container`).toContain('`audit_container`');
        expect(check, `${rule.id} names ${code}`).toContain(`\`${code}\``);
      }
    }
  });
});

// The types of the shared test library `ui` (stage #3584), the only types an outline may use.
const UI_TYPES: ReadonlySet<string> = (() => {
  const spec = JSON.parse(
    readFileSync('tests/fixtures/screen-libraries/ui/ui.spec.json', 'utf8'),
  ) as { layers: { annotationTypes: { id: string }[] }[] };
  return new Set(spec.layers.flatMap((l) => l.annotationTypes.map((t) => t.id)));
})();

describe('examples (decision 7)', () => {
  const outlines = allRuleGuides.flatMap(({ rule, guide }) => [
    { rule, kind: 'good', text: guide?.good ?? '' },
    { rule, kind: 'bad', text: guide?.bad ?? '' },
  ]);

  it.each(outlines)('$rule.id $kind: an outline of ui types, two-space indented', (o) => {
    const lines = o.text.split('\n');
    expect(lines.length, `${o.rule.id} ${o.kind}`).toBeGreaterThanOrEqual(2);
    expect(lines.length, `${o.rule.id} ${o.kind}`).toBeLessThanOrEqual(14);
    for (const line of lines) {
      expect(line.trim(), `${o.rule.id} ${o.kind}: empty line`).not.toBe('');
      const indent = line.length - line.trimStart().length;
      expect(indent % 2, `${o.rule.id} ${o.kind}: "${line}"`).toBe(0);
      const type = /^\s*(ui\/[a-z0-9-]+)/.exec(line);
      expect(
        type,
        `${o.rule.id} ${o.kind}: "${line}" starts with ui/<type>`,
      ).not.toBeNull();
      expect(UI_TYPES.has(type![1]!.slice(3)), `${type![1]} is a type of ui`).toBe(true);
    }
    expect(lines[0], `${o.rule.id} ${o.kind}: the root is not indented`).toMatch(/^ui\//);
  });

  it('a bad example differs from its good one', () => {
    for (const { rule, guide } of allRuleGuides) {
      expect(guide?.bad, rule.id).not.toBe(guide?.good);
    }
  });

  it('shows no case of the screen-quality benchmark', () => {
    const cases = JSON.parse(
      readFileSync('scripts/testing/screen-bench/cases.json', 'utf8'),
    ) as { request?: string; reference?: { name?: string } }[];
    const forbidden = cases
      .flatMap((c) => [c.request, c.reference?.name])
      .filter((s): s is string => typeof s === 'string')
      .map((s) => s.toLowerCase());
    expect(forbidden.length).toBeGreaterThan(0);
    const all = [...guideStrings(), renderDesignGuide()].join('\n').toLowerCase();
    for (const phrase of forbidden) expect(all, phrase).not.toContain(phrase);
  });
});

describe('neutral text (decision 7)', () => {
  // A design system, a design tool, a platform, an operating system, a brand or a library.
  const NAMED = [
    'material design',
    'material you',
    'android',
    'ios',
    'iphone',
    'ipad',
    'apple',
    'google',
    'microsoft',
    'macos',
    'linux',
    'fluent ui',
    'carbon design',
    'ant design',
    'bootstrap',
    'tailwind',
    'chakra',
    'radix',
    'shadcn',
    'figma',
    'adobe',
    'react native',
    'reactjs',
    'preact',
    'vue\\.js',
    'angular',
    'svelte',
    'flutter',
    'swiftui',
    'jetpack compose',
    'kotlin',
    'konva',
  ];

  it('names none', () => {
    const all = [...guideStrings(), renderDesignGuide()].join('\n').toLowerCase();
    for (const name of NAMED) {
      const found = new RegExp(`(^|[^a-z])${name}([^a-z]|$)`).test(all);
      expect(found, `names "${name}"`).toBe(false);
    }
  });
});

describe('renderDesignGuide', () => {
  const md = renderDesignGuide();

  it('is the same on two calls', () => {
    expect(renderDesignGuide()).toBe(md);
  });

  it('has the title, twelve topics, 53 rules and eight must', () => {
    expect(md.startsWith('# Design guide\n')).toBe(true);
    const lines = md.split('\n');
    expect(lines.filter((l) => l.startsWith('# '))).toHaveLength(1);
    expect(lines.filter((l) => l.startsWith('## '))).toEqual([
      ...DESIGN_TOPICS.map((t) => `## ${t.name}`),
      `## ${READING_CHAPTER.title}`,
    ]);
    const rules = lines.filter((l) => l.startsWith('### '));
    expect(rules).toHaveLength(53);
    expect(rules.filter((l) => l.endsWith('— must'))).toHaveLength(8);
    expect(rules.filter((l) => l.endsWith('— should'))).toHaveLength(45);
  });

  it('lists the rules in the order of the index, each under its topic', () => {
    const headings = md
      .split('\n')
      .filter((l) => l.startsWith('### '))
      .map((l) => /^### `([^`]+)`/.exec(l)![1]);
    expect(headings).toEqual(
      DESIGN_TOPICS.flatMap((t) => rulesOfTopic(t.id).map((r) => r.id)),
    );
  });

  it('carries, per rule, its sentence, its text, its parameters, its audit codes and its reference', () => {
    for (const { rule, guide } of allRuleGuides) {
      const start = md.indexOf(`### \`${rule.id}\` — ${rule.severity}`);
      expect(start, rule.id).toBeGreaterThan(-1);
      const end = md.indexOf('\n### ', start + 1);
      const section = md.slice(start, end === -1 ? undefined : end);
      const next = section.indexOf('\n## ');
      const body = next === -1 ? section : section.slice(0, next);
      expect(body, rule.id).toContain(rule.text);
      expect(body, rule.id).toContain(`**Why.** ${guide?.why}`);
      expect(body, rule.id).toContain(`**How to check.** ${guide?.check}`);
      expect(body, rule.id).toContain(`**Good**\n\n\`\`\`text\n${guide?.good}\n\`\`\``);
      expect(body, rule.id).toContain(`**Bad**\n\n\`\`\`text\n${guide?.bad}\n\`\`\``);
      for (const [name, value] of Object.entries(rule.params)) {
        expect(body, rule.id).toContain(`\`${name}\` = ${value}`);
      }
      for (const code of rule.audit) expect(body, rule.id).toContain(`\`${code}\``);
      if (guide?.reference)
        expect(body, rule.id).toContain(`**Reference:** ${guide.reference}`);
      else expect(body, rule.id).not.toContain('**Reference:**');
    }
  });

  it('opens with the sentence of decision 5, the library change, the four values and the six sources', () => {
    const intro = md.slice(0, md.indexOf('\n## '));
    expect(intro).toContain(
      '`must`: fix it, or explain in the rationale why you kept it. `should`: fix it or explain it when it matters. Neither blocks a proposal.',
    );
    expect(MUST_SHOULD_SENTENCE).toContain('Neither blocks a proposal.');
    expect(intro).toContain('reason');
    for (const value of [
      'spacing.scale',
      'spacing.screenMargin',
      'typography.roles',
      'actions.primary',
    ]) {
      expect(intro, value).toContain(`\`${value}\``);
    }
    for (const source of [
      'declared',
      'tokens',
      'components',
      'types',
      'default',
      'unknown',
    ]) {
      expect(intro, source).toContain(`\`${source}\``);
    }
  });

  it('writes the topic summary under each topic heading', () => {
    for (const topic of DESIGN_TOPICS) {
      expect(md).toContain(`## ${topic.name}\n\n${DESIGN_GUIDE[topic.id].summary}\n`);
    }
  });
});

describe('the reading chapter "Beyond correctness" (stage #4002, F1, decision 38)', () => {
  const md = renderDesignGuide();
  const chapter = md.slice(md.indexOf(`## ${READING_CHAPTER.title}`));

  it('has four sections: identity, emphasis, data visualization and journeys', () => {
    expect(READING_CHAPTER.title).toBe('Beyond correctness');
    expect(READING_CHAPTER.sections.map((s) => s.title)).toEqual([
      'Visual identity',
      'Emphasis',
      'Data visualization',
      'Journeys across screens',
    ]);
    for (const section of READING_CHAPTER.sections) {
      expect(chapter, section.title).toContain(`**${section.title}.**`);
      expect(section.text.trim().length, section.title).toBeGreaterThan(200);
    }
  });

  it('comes after the twelve topics and is the end of the guide', () => {
    const last = DESIGN_TOPICS[DESIGN_TOPICS.length - 1]!;
    expect(md.indexOf(`## ${last.name}`)).toBeLessThan(md.indexOf(chapter));
    expect(md.indexOf('\n## ', md.indexOf(chapter) + 1)).toBe(-1);
  });

  it('"Data visualization" has no sentence that offers a piece of the project\'s own (decision 23)', () => {
    const paragraph = READING_CHAPTER.sections.find(
      (s) => s.title === 'Data visualization',
    )!.text;
    expect(paragraph).not.toMatch(/piece of your own|agent guide|free annotation/i);
    expect(paragraph).toMatch(/not a blank space\.$/);
  });

  it('is reading, never a rule: no id, no severity, no heading of a rule', () => {
    expect(chapter).not.toMatch(/^### /m);
    expect(chapter).not.toMatch(/`[a-z]+\.[a-z-]+`/);
    expect(chapter).not.toMatch(/\b(must|should)\b/i);
    expect(chapter).toMatch(/not a rule|never a rule|no rule/i);
  });

  it('adds no topic, no rule and no must to the index', () => {
    expect(DESIGN_TOPICS).toHaveLength(12);
    expect(DESIGN_RULES).toHaveLength(53);
    expect(DESIGN_RULES.filter((r) => r.severity === 'must')).toHaveLength(8);
  });
});
