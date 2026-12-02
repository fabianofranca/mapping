import { createProject, type NewProjectArgs } from '../../src/model/project';
import type { Layer, Project } from '../../src/model/types';

/** Test fixture: `createProject` plus one free layer (a new project has none since stage #3180). */
export function projectWithLayer({
  firstLayer,
  ...args
}: NewProjectArgs & { readonly firstLayer: Omit<Layer, 'spec'> }): Project {
  const p = createProject(args);
  return { ...p, layers: [{ ...firstLayer, spec: null }] };
}
