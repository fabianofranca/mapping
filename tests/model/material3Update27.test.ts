// INT of the delivery #5493: a required field that a `rename-field` brings is new to the contract check, so every
// migration entry has to fill it, or `plan_library_update` refuses the update of a real project.
import { describe, expect, it } from 'vitest';
import type { Spec } from '../../src/model';
import { missingMigrations } from '../../src/model/specVersions';
import { spec } from '../support/material3Library';

/** The current library with the keys a version `from` project had: each `rename-field` of its entry undone. */
function before(from: number): Spec {
  const previous = structuredClone(spec) as Spec & { version: number };
  previous.version = from;
  const entry = spec.migrations?.find((m) => m.from === from);
  expect(entry, `entry from ${from}`).toBeDefined();
  const types = previous.layers.flatMap((l) => l.annotationTypes);
  for (const step of [...(entry?.steps ?? [])].reverse()) {
    if (step.op !== 'rename-field') continue;
    const field = types
      .find((t) => t.id === step.type)
      ?.fields.find((f) => f.key === step.to);
    if (field) (field as { key: string }).key = step.from;
  }
  return previous;
}

describe('Material 3 (Compose): the update from each released version fulfills the contract', () => {
  it.each([23, 24, 25, 26])('from %i, no renamed required field is left out', (from) => {
    expect(missingMigrations(before(from), spec)).toEqual([]);
  });
});
