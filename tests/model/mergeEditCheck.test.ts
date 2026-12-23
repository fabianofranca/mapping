// The check of the merge review's edited value (stage #5731, D1, decision 57).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addAnnotation,
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  createTag,
  mergeEditProblem,
  parseSpecText,
  type Change,
  type JsonValue,
  type Project,
} from '../../src/model';
import { emptyProject } from './fixtures';

const SPEC = 'tests/fixtures/merge-fields/merge-fields.spec.json';

function project(): Project {
  const parsed = parseSpecText(readFileSync(SPEC, 'utf8'));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let p = applySpecialization(emptyProject(), parsed.spec, { newId: () => 'LUI' });
  for (const id of ['M1', 'M2']) {
    p = createMarking(p, {
      id,
      containerId: null,
      rect: { x: 0, y: 0, width: 100, height: 50 },
    });
  }
  p = createTag(p, { id: 'T1', set: 'topics', name: 'one', color: '#1E88E5' });
  p = addTypedAnnotation(p, {
    id: 'A1',
    markingId: 'M1',
    layerId: 'LUI',
    type: { specId: 'merge-fields', typeId: 'all' },
  });
  return addAnnotation(p, {
    id: 'F1',
    markingId: 'M2',
    layerId: p.layers.find((l) => !l.spec)?.id ?? 'L1',
    name: 'Free',
    entries: [{ id: 'FE1', key: 'k', value: 'v' }],
  });
}

const change = (
  entity: 'marking' | 'annotation',
  entityId: string,
  field: string,
): Change => ({
  id: 'c1',
  kind: 'update',
  entity,
  entityId,
  imageId: null,
  markingId: null,
  field,
  from: null,
  to: null,
});

const check = (key: string, value: JsonValue) =>
  mergeEditProblem(project(), change('annotation', 'A1', `values.${key}`), value);

describe('mergeEditProblem', () => {
  it.each<[string, JsonValue]>([
    ['text', 'hello'],
    ['count', 3],
    ['due', '2026-12-21'],
    ['size', 'big'],
    ['tint', '#112233'],
    ['glyph', 'check'],
    ['owner', 'ana@example.com'],
    ['topics', ['T1']],
    ['link', { annotationId: 'F1', entryId: 'FE1' }],
    ['rows', [{ _id: 'R1', name: 'a', amount: 1 }]],
    ['box', { width: 2 }],
  ])('accepts a valid value of %s', (key, value) => {
    expect(check(key, value)).toBeNull();
  });

  it.each<[string, JsonValue, string]>([
    ['tint', 'azul', 'invalid-value'],
    ['count', 'abc', 'invalid-value'],
    ['size', 'huge', 'unknown-option'],
    ['due', '2026-13-45', 'invalid-value'],
    ['rows', [{ _id: 'R1', name: 'a', amount: 'abc' }], 'invalid-value'],
    ['box', { width: 'abc' }, 'invalid-value'],
    ['link', { annotationId: 'GONE' }, 'broken-ref'],
    ['link', { annotationId: 'F1' }, 'ref-not-accepted'],
    ['topics', ['NOPE'], 'unknown-tag'],
  ])('refuses %s = %j', (key, value, problem) => {
    expect(check(key, value)).toBe(problem);
  });

  it.each<[string, JsonValue]>([
    ['text', ''],
    ['count', null],
    ['topics', []],
    ['rows', []],
  ])('accepts an empty %s, required or not', (key, value) => {
    expect(check(key, value)).toBeNull();
  });

  it('refuses a blank name and accepts a filled one', () => {
    for (const entity of ['marking', 'annotation'] as const) {
      const c = change(entity, entity === 'marking' ? 'M1' : 'F1', 'name');
      expect(mergeEditProblem(project(), c, '  ')).toBe('empty-name');
      expect(mergeEditProblem(project(), c, 'Door')).toBeNull();
    }
  });

  it('checks the shape of a free pair', () => {
    const c = change('annotation', 'F1', 'entries.E1');
    expect(mergeEditProblem(project(), c, { key: 'k', value: 'v' })).toBeNull();
    expect(mergeEditProblem(project(), c, 'v')).toBe('invalid-value');
  });

  it('refuses a value of an annotation that is not in the project', () => {
    const c = change('annotation', 'GONE', 'values.text');
    expect(mergeEditProblem(project(), c, 'x')).toBe('invalid-value');
  });
});
