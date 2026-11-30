// The `completion` fixture (stage #3166, CP5, decision 18): the library that script R64 copies.
// It validates with no error and no warning, sits at the current specialization formatVersion and
// pins the lists, the texts after each pick and the cursor positions that R64 expects.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateLibrary } from '../../src/model/library';
import { completionContext, type SpecCompletion } from '../../src/model/specCompletion';
import { SPEC_FORMAT_VERSION } from '../../src/model/spec';
import { applyCompletion, filterSuggestions, toItems } from '../../src/ui/suggestions';

const FILE = join('tests/fixtures/completion', 'completion.spec.json');
const text = readFileSync(FILE, 'utf8');
const report = validateLibrary({ files: [{ path: 'completion.spec.json', text }] });

interface Field {
  readonly key: string;
  readonly completion?: SpecCompletion;
  readonly columns?: readonly { key: string; completion?: SpecCompletion }[];
}
const type = report.spec!.layers[0]!.annotationTypes[0]!;
const fields = (type as unknown as { fields: readonly Field[] }).fields;
const markup = fields.find((field) => field.key === 'markup')!.completion!;

/** The labels the list shows for `typed` with the caret at its end. */
function listFor(typed: string): string[] | undefined {
  const context = completionContext(markup, typed, typed.length);
  if (context === undefined) return undefined;
  return filterSuggestions(toItems(context.items), context.prefix).map((i) => i.label);
}

/** The text and the caret after picking `label` with the caret at the end of `typed`. */
function pick(typed: string, label: string): { text: string; cursor: number } {
  const context = completionContext(markup, typed, typed.length)!;
  return applyCompletion(typed, typed.length, context.prefixStart, context.insert, label);
}

describe('the completion fixture', () => {
  it('validates with no error and no warning, one type', () => {
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.summary.types).toBe(1);
  });

  it('is at the current specialization formatVersion', () => {
    expect(JSON.parse(text).formatVersion).toBe(SPEC_FORMAT_VERSION);
  });

  it('has the same completion on the markup field and on the snippets column', () => {
    const snippets = fields.find((field) => field.key === 'snippets')!;
    expect(snippets.columns![0]!.completion).toEqual(markup);
    expect(markup.rules).toHaveLength(4);
  });

  it('gives the lists of R64', () => {
    expect(listFor('<')).toEqual(['div', 'a', 'span', 'p']);
    expect(listFor('<d')).toEqual(['div']);
    expect(listFor('<a ')).toEqual(['href', 'target', 'class', 'id']);
    expect(listFor('<span ')).toEqual(['class', 'id']);
    expect(listFor('<p class="')).toEqual(['btn', 'card']);
    expect(listFor('<zz')).toEqual([]);
  });

  it('gives no rule after a closed tag, so the suggestions answer', () => {
    expect(completionContext(markup, '<div>TO', 7)).toBeUndefined();
    expect(completionContext(markup, '<div>', 5)).toBeUndefined();
  });

  it('gives the texts and the cursor positions after each pick of R64', () => {
    expect(pick('<d', 'div')).toEqual({ text: '<div></div>', cursor: 5 });
    expect(pick('<', 'a')).toEqual({ text: '<a></a>', cursor: 3 });
    expect(pick('<a ', 'class')).toEqual({ text: '<a class=""', cursor: 10 });
    expect(pick('<a class="', 'btn')).toEqual({ text: '<a class="btn', cursor: 13 });
  });

  it('lists the classes again after picking class', () => {
    const after = pick('<p ', 'class');
    expect(after).toEqual({ text: '<p class=""', cursor: 10 });
    expect(listFor(after.text.slice(0, after.cursor))).toEqual(['btn', 'card']);
  });

  it('never lists the deprecated token', () => {
    expect(listFor('<p class="')).not.toContain('legacy');
    expect(listFor('<p class="')).not.toContain('old');
  });

  it('answers the catastrophic rule with the list `ok` after `#`', () => {
    expect(listFor(`${'a'.repeat(500)}#`)).toEqual(['ok']);
  });
});
