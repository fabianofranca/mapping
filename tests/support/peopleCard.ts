import {
  addTypedAnnotation,
  createMarking,
  projectLayerFor,
  type Project,
} from '../../src/model';
import { peopleLibrary, SPEC_ID, type SpecJson } from './peopleMentionsLibrary';

// The `review-card` type of the `people-mentions` fixture (stage #4149) as a plain typed annotation `AC` on marking `M1`,
// for the tests of the Details editors and of the app's labels.

/** A project with the fixture's specialization applied and one `review-card` annotation `AC` on marking `M1`. */
export function cardProject(edit?: (spec: SpecJson) => void): Project {
  // `peopleLibrary` applies the specialization over an empty project and adds the container `I1`.
  const base = peopleLibrary(edit ? { spec: edit } : {}).base;
  const layerId = projectLayerFor(base, SPEC_ID, 'ui')?.id ?? '';
  const withMarking = createMarking(base, {
    id: 'M1',
    containerId: 'I1',
    rect: { x: 0, y: 0, width: 100, height: 60 },
    name: 'Card',
  });
  return addTypedAnnotation(withMarking, {
    id: 'AC',
    markingId: 'M1',
    layerId,
    type: { specId: SPEC_ID, typeId: 'review-card' },
    parentAnnotationId: null,
  });
}
