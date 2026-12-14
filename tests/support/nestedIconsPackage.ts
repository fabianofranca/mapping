// The `tests/fixtures/icons` package plus a `wrapper` type, for the nested-icons tests (E1, #5138).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LibraryFile } from '../../src/model/library';

const DIR = 'tests/fixtures/icons';
const SPEC = 'icons.spec.json';
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');

/** The `tests/fixtures/icons` package plus a `wrapper` type that draws `badge` with the given icon. */
export function wrapperPackage(icon: string): LibraryFile[] {
  const spec = JSON.parse(read(SPEC)) as {
    layers: { annotationTypes: unknown[] }[];
  };
  spec.layers[0]!.annotationTypes.push({
    id: 'wrapper',
    name: 'Wrapper',
    component: 'components/wrapper.json',
    fields: [],
  });
  const wrapper = {
    format: 'mapping-component',
    formatVersion: 4,
    id: 'wrapper',
    name: 'Wrapper',
    size: { width: 64, height: 64 },
    template: {
      type: 'frame',
      layout: { type: 'none' },
      children: [
        { type: 'component', id: 'badge', width: 48, height: 48, values: { icon } },
      ],
    },
  };
  return [
    { path: SPEC, text: JSON.stringify(spec) },
    { path: 'components/badge.json', text: read('components/badge.json') },
    { path: 'components/wrapper.json', text: JSON.stringify(wrapper) },
    { path: 'icons/set.json', text: read('icons/set.json') },
  ];
}
