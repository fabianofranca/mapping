import { afterEach, describe, expect, it } from 'vitest';
import {
  projectIssues,
  removeTableRow,
  setFieldValue,
  type Project,
} from '../../src/model';
import { locale } from '../../src/store/settings';
import { parseNumberInput } from '../../src/ui/parseNumberInput';
import {
  annotationDisplayName,
  annotationSourceLabel,
  annotationSummary,
  displayLines,
  issueMessage,
  ownerTypeNames,
} from '../../src/ui/typedText';
import { objectProject } from '../model/objectFixtures';
import { cadastroProject } from '../model/specFixtures';
import { setFieldValues } from '../../src/model';
import { cardProject } from '../support/peopleCard';

/** The model's pending items of one annotation (the components read the same ones from `derived.issues`). */
const issuesOf = (p: Project, id: string) => projectIssues(p).get(id) ?? [];

function annotation(p: Project, id: string) {
  const a = p.annotations.find((x) => x.id === id);
  if (!a) throw new Error(id);
  return a;
}

describe('typed annotation texts', () => {
  afterEach(() => {
    locale.value = 'en-US';
  });

  it('displayed name and source label', () => {
    const p = cadastroProject();
    // pt-BR kept: shared fixture data asserted by tests/model (cadastroProject names)
    expect(annotationDisplayName(p, annotation(p, 'AC'))).toBe('Class · Contato');
    expect(annotationDisplayName(p, annotation(p, 'AU'))).toBe('User');
    expect(annotationSourceLabel(p, annotation(p, 'AIN'))).toBe('Input input_nome');
  });

  it('reasons of the pending items with the field label', () => {
    locale.value = 'en-US';
    let p = cadastroProject();
    const text = annotation(p, 'AT');
    expect(issuesOf(p, 'AT').map((i) => issueMessage(p, text, i))).toEqual([
      'id — required and empty',
    ]);
    p = removeTableRow(p, 'AC', 'attributes', 'R1');
    expect(
      issuesOf(p, 'AIE').map((i) => issueMessage(p, annotation(p, 'AIE'), i)),
    ).toEqual(['dado — broken reference']);
  });

  it('a pending subfield of an object is named by its label, not by its dotted path', () => {
    locale.value = 'en-US';
    let p = objectProject((raw) => {
      raw.layers[0].annotationTypes[0].fields[1].fields[3].label = 'Image';
    });
    p = setFieldValue(p, 'A', ['variant', 'kind'], 'photo');
    const issue = issuesOf(p, 'A').find((i) => i.key === 'variant.url');
    expect(issue).toBeDefined();
    expect(issueMessage(p, annotation(p, 'A'), issue!)).toBe(
      'Image — required and empty',
    );
  });

  it('pending items computed once per project version', () => {
    const p = cadastroProject();
    expect(projectIssues(p)).toBe(projectIssues(p));
    expect([...projectIssues(p).keys()]).toEqual(['AT']);
  });

  it('possible owners by name, e.g. "Button or Image"', () => {
    const p = cadastroProject();
    expect(ownerTypeNames(p, annotation(p, 'AOC'))).toBe('Button or Image');
  });

  it('a typed number accepts a comma and rejects text', () => {
    expect(parseNumberInput(' 1,5 ')).toBe(1.5);
    expect(parseNumberInput('')).toBeNull();
    expect(parseNumberInput('abc')).toBeUndefined();
  });
});

describe('people in the texts of an annotation (stage #4149, MN4, decision 18)', () => {
  const people = new Map([
    ['ana@example.com', 'Ana Souza'],
    ['bruno@example.com', 'Bruno Lima'],
  ]);
  /** The `review-card` annotation with `summary` as its label field and the given values. */
  function card(values: Record<string, unknown>): Project {
    const p = cardProject((spec) => {
      const type = spec.layers[0]?.annotationTypes[0] as Record<string, unknown>;
      type['labelField'] = 'summary';
    });
    return setFieldValues(p, 'AC', values as never);
  }

  it('the title shows a mention of the label field as @Name, and the email of someone unknown', () => {
    const p = card({ summary: 'Ping @[ana@example.com] and @[carla@example.com]' });
    expect(annotationDisplayName(p, annotation(p, 'AC'), people)).toBe(
      'Review card · Ping @Ana Souza and @carla@example.com',
    );
  });

  it('the short label (breadcrumbs, references) follows', () => {
    const p = card({ summary: '@[bruno@example.com] review' });
    expect(annotationSourceLabel(p, annotation(p, 'AC'), people)).toBe(
      'Review card @Bruno Lima review',
    );
  });

  it('the value lines show a person field by its names and a mention as @Name', () => {
    const p = card({
      summary: 'Hi @[ana@example.com]',
      owner: 'bruno@example.com',
      watchers: ['ana@example.com', 'carla@example.com'],
    });
    const lines = displayLines(p, annotation(p, 'AC'), 'full', people);
    const text = (key: string) => lines.find((l) => l.key === key && l.kind === 'value');
    expect(text('summary')).toMatchObject({ text: 'Hi @Ana Souza' });
    expect(text('owner')).toMatchObject({ text: 'Bruno Lima' });
    expect(text('watchers')).toMatchObject({ text: 'Ana Souza, carla@example.com' });
  });

  it('the summary line of the card uses the names too', () => {
    const p = card({ summary: '@[ana@example.com] first', owner: 'bruno@example.com' });
    const summary = annotationSummary(p, annotation(p, 'AC'), people);
    expect(summary).toContain('@Ana Souza first');
    expect(summary).not.toContain('@[ana@example.com]');
  });

  it('with no people the stored email shows; a field without mentions keeps its text', () => {
    const p = card({ summary: '@[ana@example.com]', body: '@[ana@example.com]' });
    expect(annotationDisplayName(p, annotation(p, 'AC'), new Map())).toBe(
      'Review card · @ana@example.com',
    );
    const body = displayLines(p, annotation(p, 'AC'), 'full', people).find(
      (l) => l.key === 'body',
    );
    expect(body).toMatchObject({ text: '@[ana@example.com]' });
  });
});
