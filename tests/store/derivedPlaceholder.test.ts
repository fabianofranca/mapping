// B2 (#5106, decision 7 of #5100): only what the canvas paints carries the placeholder; every other reader of the derived
// drawings (exports, audit, pending items, placement) gets `""`.
import { signal } from '@preact/signals';
import { describe, expect, it } from 'vitest';
import {
  addTypedAnnotation,
  approximateMeasurer,
  createMarking,
  type ComponentDrawings,
  type Project,
} from '../../src/model';
import { walk, type TextNode } from '../../src/model/components/scene';
import { SPEC_FIELD_RESOURCES_FORMAT_VERSION } from '../../src/model/spec';
import { createEditorDerived } from '../../src/store/derived';
import { createProjectStore } from '../../src/store/history';
import { textMeasurer } from '../../src/store/textMeasure';
import { createEditorUi } from '../../src/store/ui';
import {
  COMPONENTS,
  SPEC_ID,
  componentProject,
  testCatalog,
} from '../model/componentFixtures';

const catalog = testCatalog({
  ...COMPONENTS,
  text: {
    ...(COMPONENTS.text as object),
    formatVersion: 4,
    template: {
      type: 'frame',
      layout: { type: 'none' },
      children: [{ type: 'text', name: 'label', text: { $placeholder: 'label' } }],
    },
  },
});

function project(withPlaceholder: boolean): Project {
  let p = componentProject();
  if (withPlaceholder)
    p = {
      ...p,
      specializations: p.specializations.map((s) =>
        s.spec === undefined || s.spec === null
          ? s
          : {
              ...s,
              spec: {
                ...s.spec,
                formatVersion: SPEC_FIELD_RESOURCES_FORMAT_VERSION,
                layers: s.spec.layers.map((layer) => ({
                  ...layer,
                  annotationTypes: layer.annotationTypes.map((type) =>
                    type.id === 'text'
                      ? {
                          ...type,
                          fields: type.fields.map((f) =>
                            f.key === 'label' ? { ...f, placeholder: 'Type here' } : f,
                          ),
                        }
                      : type,
                  ),
                })),
              },
            },
      ),
    };
  p = createMarking(p, {
    id: 'M1',
    containerId: 'I1',
    rect: { x: 0, y: 0, width: 100, height: 40 },
  });
  return addTypedAnnotation(p, {
    id: 'A1',
    markingId: 'M1',
    layerId: 'LS1',
    type: { specId: SPEC_ID, typeId: 'text' },
  });
}

function setup(p: Project) {
  textMeasurer.value = approximateMeasurer;
  const store = createProjectStore({ now: () => '2026-10-01T00:00:00.000Z' });
  store.load(p);
  const derived = createEditorDerived(store, createEditorUi(), undefined, {
    catalog: signal(catalog),
    fontsEpoch: signal(0),
  });
  return { derived, p: store.committed.value as Project };
}

const textOf = (drawings: ComponentDrawings): string[] =>
  [...walk(drawings.get('M1')!.root)]
    .filter((n): n is TextNode => n.type === 'text')
    .map((n) => n.text);

describe('derived: the placeholder is for painting only', () => {
  it('paintDrawingsOf draws it; drawingsOf, viewDrawingsOf and the scenes do not', () => {
    const { derived, p } = setup(project(true));
    expect(textOf(derived.paintDrawingsOf(p))).toEqual(['Type here']);
    expect(textOf(derived.drawingsOf(p))).toEqual(['']);
    expect(textOf(derived.viewDrawingsOf(p))).toEqual(['']);
    expect(textOf(derived.componentScenes.value)).toEqual(['']);
  });

  it('a project that declares no placeholder paints the view drawings themselves', () => {
    const { derived, p } = setup(project(false));
    expect(derived.paintDrawingsOf(p)).toBe(derived.viewDrawingsOf(p));
  });
});
