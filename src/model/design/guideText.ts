import { DESIGN_GUIDE, type RuleGuide } from './guide';
import { READING_CHAPTER } from './guide/reading';
import { designRule, rulesOfTopic, type DesignRule } from './rules';
import { DESIGN_TOPICS } from './topics';

/**
 * The design guide as markdown (stage #3585, DG4, decision 8): the resource
 * `mapping-docs://DESIGN-GUIDE.md`. Rendered from the index (`rules.ts`) and the long text
 * (`guide/`), so the ids, sentences, severities and parameters of the guide, the tool and the
 * audit cannot differ. Pure and deterministic: the same text on every call.
 *
 * Not exported by `src/model/index.ts`: the app never imports it (decision 8).
 */

/** The sentence of decision 5, word for word. The tool's description carries it too. */
export const MUST_SHOULD_SENTENCE =
  '`must`: fix it, or explain in the rationale why you kept it. `should`: fix it or explain it when it matters. Neither blocks a proposal.';

const INTRO = [
  'These are the generic rules for the design of a screen. They hold for any library and name none: each one is a sentence, the reason it matters, a way to check it in Mapping terms and a short example of a screen that follows it and one that breaks it. The ids (`<topic>.<name>`) are stable: a rule is never renamed or removed, so a proposal, an audit finding or a note can cite one for good.',
  '**What `must` and `should` mean.** ' + MUST_SHOULD_SENTENCE,
  'A `must` rule is one that WCAG 2.2 level A or AA asks for, and it carries the success criterion it comes from. Every other rule is `should`. The guide is the information an agent needs to do its best work: it informs, it does not lock.',
  '**How a library changes a rule.** A library can add rules of its own (their ids start with `lib.`) and, for any generic rule, `must` ones included, change its parameters, turn it off, or ask the audit not to check it. Every change carries a reason. `get_design_guidance` always shows the generic rule as written here, plus the change and its reason, so the agent can see the original, what the library did to it and why, decide, and cite it in the rationale of the proposal. When the library and the guide disagree, the library wins: it knows its own product.',
  '**What a library gives a rule.** A rule can read four library values: `spacing.scale` (the steps a gap, a padding or a margin may take), `spacing.screenMargin` (the margin between the screen edge and its content), `typography.roles` (the text roles and their sizes) and `actions.primary` (which types, and which field values, are the primary action). Each value comes with a `source`, one of six words: `declared` (the library wrote it in its `design` section), `tokens` (inferred from the library tokens), `components` (inferred from its component files), `types` (inferred from its types and fields), `default` (the neutral default of this guide) and `unknown` (nothing was found and the guide has no default). A rule that reads one of them says what to do with it, and what to do when it is `unknown`.',
  '**Units.** Sizes and distances are in component units, the same unit as the accessibility audit.',
  '**The examples.** Every example is about one screen, the Team screen: its list of members, its search, the "Invite member" action and its form, and its empty, loading and error states. An example is a text outline, two spaces per level, with the types of a made-up library `ui` (written `ui/<type>`) and values in parentheses. It is not a file format.',
  '**Sources.** The `must` rules come from WCAG 2.2, and each one cites its success criterion. The rest comes from the guide itself.',
].join('\n\n');

function fence(outline: string): string {
  return ['```text', outline, '```'].join('\n');
}

function paramsLine(rule: DesignRule): string {
  const entries = Object.entries(rule.params);
  if (entries.length === 0) return 'none.';
  return entries.map(([name, value]) => `\`${name}\` = ${value}`).join(', ') + '.';
}

function codes(list: readonly string[]): string {
  return list.map((c) => `\`${c}\``).join(', ');
}

function renderRule(rule: DesignRule, text: RuleGuide | undefined): string {
  if (!text) throw new Error(`the design guide has no text for the rule "${rule.id}"`);
  const lines = [`### \`${rule.id}\` — ${rule.severity}`, '', rule.text, ''];
  lines.push(`**Why.** ${text.why}`, '', `**How to check.** ${text.check}`, '');
  lines.push('**Good**', '', fence(text.good), '', '**Bad**', '', fence(text.bad), '');
  lines.push(`**Parameters:** ${paramsLine(rule)}`);
  if (rule.inputs.length > 0)
    lines.push('', `**Library values it reads:** ${codes(rule.inputs)}.`);
  if (rule.audit.length > 0) lines.push('', `**Audit codes:** ${codes(rule.audit)}.`);
  if (text?.reference) lines.push('', `**Reference:** ${text.reference}`);
  return lines.join('\n');
}

function renderTopic(id: (typeof DESIGN_TOPICS)[number]['id'], name: string): string {
  const topic = DESIGN_GUIDE[id];
  for (const key of Object.keys(topic.rules)) {
    if (designRule(key)?.topic !== id) {
      throw new Error(
        `the design guide text of "${id}" has the key "${key}", which is not its rule`,
      );
    }
  }
  const rules = rulesOfTopic(id).map((rule) => renderRule(rule, topic.rules[rule.id]));
  return [`## ${name}`, '', topic.summary, '', rules.join('\n\n')].join('\n');
}

/** The reading chapter (decision 38): bold-led paragraphs, no heading of a rule, no id. */
function renderReadingChapter(): string {
  const sections = READING_CHAPTER.sections.map((s) => `**${s.title}.** ${s.text}`);
  return [
    `## ${READING_CHAPTER.title}`,
    '',
    READING_CHAPTER.intro,
    '',
    sections.join('\n\n'),
  ].join('\n');
}

/** The whole guide as markdown: the introduction, the twelve topics and their rules, and the reading chapter. */
export function renderDesignGuide(): string {
  const topics = DESIGN_TOPICS.map((t) => renderTopic(t.id, t.name));
  return [
    '# Design guide',
    '',
    INTRO,
    '',
    topics.join('\n\n'),
    '',
    renderReadingChapter(),
    '',
  ].join('\n');
}
