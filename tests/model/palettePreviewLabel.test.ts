import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  approximateMeasurer,
  type PreviewMode,
} from '../../src/model';
import { SPEC_ID, componentProject, testCatalog } from './componentFixtures';

// CL2, F1 of the retest of #4352 (stage #4147): a tag added from the Palette got the label "New" (the
// component's `preview.label`), not "Tag" (the field's `default`). The Palette takes the `preview` over the
// `default`s on purpose (`NewComponentArgs.preview`, `docs/COMPONENT-FORMAT.md`: `preview`); only the MCP
// (`'required'`) keeps the `default`. The test pins both, so R96.14 and R96.16 of `docs/TESTING.md` expect
// the preview's label.

const catalog = testCatalog();

function labelOf(preview?: PreviewMode): unknown {
  const p = addComponentMarking(
    componentProject(),
    catalog,
    {
      markingId: 'M1',
      annotationId: 'A1',
      containerId: 'I1',
      parentId: null,
      specId: SPEC_ID,
      typeId: 'text',
      ...(preview === undefined ? {} : { preview }),
    },
    approximateMeasurer,
  );
  return p.annotations.find((a) => a.id === 'A1')?.values?.label;
}

describe('the label of an instance created from a component with a `preview.label`', () => {
  it('the Palette (preview "all", the default) starts with the preview label, not the field default', () => {
    expect(labelOf()).toBe('Preview');
  });

  it('the MCP (preview "required") keeps the field default', () => {
    expect(labelOf('required')).toBe('Hello');
  });
});
