import { screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { typeOfAnnotation, type Project } from '../../src/model';
import { cardProject } from '../support/peopleCard';
import { TypedField } from '../../src/ui/TypedFields';
import { annotationOf, createHarness, renderLive, type Harness } from './harness';

// The `review-card` type of the `people-mentions` fixture (stage #4149) as a plain typed annotation `AC`, rendered
// through `TypedField` with two profiles in the project (MN4: the `person` editor and `@` in a `mentions` field).

export { cardProject };
export const ANA = { name: 'Ana Souza', email: 'ana@example.com', role: 'Designer' };
export const BRUNO = { name: 'Bruno Lima', email: 'bruno@example.com', role: null };

export async function addProfile(
  harness: Harness,
  profile: { name: string; email: string; role: string | null },
) {
  const created = await harness.context.session.people.create(profile);
  if (!created.ok) throw new Error(created.error);
  return created.person;
}

export interface Setup {
  readonly harness: Harness;
  readonly user: ReturnType<typeof userEvent.setup>;
  readonly valueOf: (key: string) => unknown;
}

/** Renders field `fieldKey` of `AC` with the given profiles in the project (none by default). */
export async function setupField(
  fieldKey: string,
  options: {
    readonly people?: readonly { name: string; email: string; role: string | null }[];
    readonly readOnly?: boolean;
    readonly project?: Project;
    readonly values?: Readonly<Record<string, unknown>>;
  } = {},
): Promise<Setup> {
  const harness = createHarness(options.project ?? cardProject());
  for (const profile of options.people ?? [ANA, BRUNO]) {
    await addProfile(harness, profile);
  }
  for (const [key, value] of Object.entries(options.values ?? {})) {
    const result = harness.actions.setFieldValue('AC', key, value as never);
    if (!result.ok) throw new Error(`setFieldValue ${key}: ${result.error}`);
  }
  const onGoToAnnotation = vi.fn();
  renderLive(harness, (p) => {
    const annotation = annotationOf(p, 'AC');
    const field = typeOfAnnotation(p, annotation)?.type.fields.find(
      (f) => f.key === fieldKey,
    );
    if (!field) throw new Error(`field ${fieldKey} does not exist`);
    return (
      <TypedField
        field={field}
        project={p}
        annotation={annotation}
        readOnly={options.readOnly ?? false}
        onGoToAnnotation={onGoToAnnotation}
      />
    );
  });
  return {
    harness,
    user: userEvent.setup(),
    valueOf: (key) => annotationOf(harness.project(), 'AC').values?.[key],
  };
}

export const options = () => screen.queryAllByRole('option');
