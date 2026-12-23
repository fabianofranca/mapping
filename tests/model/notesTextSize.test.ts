// The Text's Size of the notes library: the list and the default 14 (stage #5789, B2; decision 36).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NOTES_FILES, NOTES_SPEC_FILE } from '../../libraries/notes';
import {
  addComponentMarking,
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  parseSpecText,
  setFieldValue,
  updateSpecialization,
  type Spec,
  type Project,
  type SpecAnnotationType,
} from '../../src/model';
import { approximateMeasurer, instantiate } from '../../src/model/components/instantiate';
import { drawingValues } from '../../src/model/componentValues';
import { defaultValues } from '../../src/model/libraryDrawing';
import { resolvedPlain } from '../../src/model/styleResolve';
import { applyStyle, createStyle } from '../../src/model/styles';
import { emptyProject } from './fixtures';
import { notesCatalog, notesProject, NOTES_SPEC_ID } from './notesFixtures';

function load(text: string): Spec {
  const parsed = parseSpecText(text);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}
const current = (): Spec => load(NOTES_FILES.get(NOTES_SPEC_FILE)!);
const textType = (): SpecAnnotationType =>
  current()
    .layers.flatMap((l) => l.annotationTypes)
    .find((t) => t.id === 'text')!;

const withText = (values: Record<string, string | number>): Project =>
  addComponentMarking(
    notesProject(),
    notesCatalog(),
    {
      markingId: 'X1',
      annotationId: 'AX1',
      containerId: null,
      parentId: null,
      specId: NOTES_SPEC_ID,
      typeId: 'text',
      rect: { x: 0, y: 0, width: 200, height: 40 },
      values,
    },
    approximateMeasurer,
  );

const sizeOf = (p: Project) => p.annotations.find((a) => a.id === 'AX1')!.values?.size;

describe('the Text size of the notes library', () => {
  it('declares the nine numbers and default 14', () => {
    const field = textType().fields.find((f) => f.key === 'size');
    expect(field).toMatchObject({
      type: 'number',
      suggestions: [10, 12, 14, 16, 20, 24, 32, 48, 64],
      default: 14,
    });
  });

  it('a new Text stores 14', () => {
    expect(defaultValues(textType()).size).toBe(14);
  });

  it('an empty size draws 14 and stays empty after the library update', () => {
    const v13 = load(
      readFileSync(join(__dirname, 'fixtures', 'notes-v13.spec.json'), 'utf8'),
    );
    let p = applySpecialization(emptyProject(), v13, { newId: () => 'LN' });
    p = createMarking(p, {
      id: 'X1',
      containerId: null,
      rect: { x: 0, y: 0, width: 200, height: 40 },
    });
    p = addTypedAnnotation(p, {
      id: 'AX1',
      markingId: 'X1',
      layerId: 'LN',
      type: { specId: NOTES_SPEC_ID, typeId: 'text' },
    });
    p = setFieldValue(setFieldValue(p, 'AX1', 'text', 'T'), 'AX1', 'size', null);
    const updated = updateSpecialization(p, current());
    expect(sizeOf(updated) ?? null).toBeNull();

    const component = notesCatalog().get(NOTES_SPEC_ID)!.byType.get('text')!;
    const drawn = drawingValues(updated, updated.annotations[0]!, textType()).values;
    const { root } = instantiate(
      component,
      drawn,
      { x: 0, y: 0, width: 200, height: 40 },
      { measure: approximateMeasurer },
    );
    expect(JSON.stringify(root)).toContain('"fontSize":14');
  });

  it("a style's size wins over a stored 14", () => {
    const styled = createStyle(withText({ text: 'T', size: 14 }), {
      id: 'S1',
      type: { specId: NOTES_SPEC_ID, typeId: 'text' },
      name: 'Big',
      values: { size: 32 },
    });
    const used = applyStyle(styled, 'AX1', 'S1');
    const annotation = used.annotations.find((a) => a.id === 'AX1')!;
    expect(resolvedPlain(used, annotation, textType()).size).toBe(32);
  });
});
