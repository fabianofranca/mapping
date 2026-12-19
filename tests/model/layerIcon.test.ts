// The layer icon resolver (stage #5127, LM1, decision 20): `layerIconRef` and `layerIconSources`.
import { describe, expect, it } from 'vitest';
import {
  EMPTY_CATALOG,
  addLayer,
  layerIconRef,
  layerIconSources,
  setLayerIcon,
  type ComponentCatalog,
  type Layer,
  type Project,
} from '../../src/model';
import { emptyProject } from './fixtures';

const SET = JSON.stringify({
  format: 'mapping-icons',
  formatVersion: 4,
  viewBox: [24, 24],
  icons: {
    bolt: { paths: [{ d: 'M0 0h24v24H0z' }] },
    star: { paths: [{ d: 'M1 1h2' }] },
  },
});

const SPEC = {
  format: 'mapping-spec',
  formatVersion: 44,
  id: 'marks',
  name: 'Marks',
  version: 1,
  icons: 'icons/icons.json',
  layers: [
    {
      id: 'events',
      name: 'Events',
      color: '#FB8C00',
      icon: 'bolt',
      annotationTypes: [{ id: 'event', name: 'Event', fields: [] }],
    },
  ],
};

function catalogOf(iconsText: string | undefined): ComponentCatalog {
  return new Map([
    [
      'marks',
      {
        specId: 'marks',
        version: 1,
        byType: new Map(),
        problems: [],
        problemMessages: [],
        ...(iconsText === undefined ? {} : { iconsText }),
      },
    ],
  ]);
}

function base(): Project {
  const p = addLayer(emptyProject(), { id: 'F1', name: 'Free', color: '#1E88E5' });
  return {
    ...p,
    layers: [
      ...p.layers,
      {
        id: 'SL',
        name: 'Events',
        color: '#FB8C00',
        spec: { specId: 'marks', layerId: 'events' },
      },
    ],
    specializations: [
      {
        id: 'marks',
        version: 1,
        file: 'specs/marks/marks.spec.json',
        spec: SPEC as never,
      },
    ],
    iconPacks: [
      {
        id: 'brand',
        name: 'Brand',
        file: 'icons/brand.json',
        icons: JSON.parse(SET) as never,
      },
    ],
  } as unknown as Project;
}

const layer = (p: Project, id: string): Layer =>
  p.layers.find((l) => l.id === id) as Layer;

describe('layerIconRef', () => {
  it('a free layer resolves from an applied specialization set and from a pack', () => {
    let p = setLayerIcon(base(), 'F1', { spec: 'marks', name: 'star' });
    expect(layerIconRef(p, catalogOf(SET), layer(p, 'F1'))).toEqual({
      spec: 'marks',
      name: 'star',
    });
    p = setLayerIcon(p, 'F1', { pack: 'brand', name: 'bolt' });
    expect(layerIconRef(p, EMPTY_CATALOG, layer(p, 'F1'))).toEqual({
      pack: 'brand',
      name: 'bolt',
    });
  });

  it('a specialization layer resolves from its specialization', () => {
    const p = base();
    expect(layerIconRef(p, catalogOf(SET), layer(p, 'SL'))).toEqual({
      spec: 'marks',
      name: 'bolt',
    });
  });

  it('a removed source or a missing name gives null and the stored reference stays', () => {
    let p = setLayerIcon(base(), 'F1', { spec: 'marks', name: 'star' });
    expect(layerIconRef(p, catalogOf(undefined), layer(p, 'F1'))).toBeNull();
    p = setLayerIcon(p, 'F1', { spec: 'gone', name: 'star' });
    expect(layerIconRef(p, catalogOf(SET), layer(p, 'F1'))).toBeNull();
    p = setLayerIcon(p, 'F1', { pack: 'brand', name: 'nope' });
    expect(layerIconRef(p, catalogOf(SET), layer(p, 'F1'))).toBeNull();
    expect(layer(p, 'F1').icon).toEqual({ pack: 'brand', name: 'nope' });
  });

  it('a layer with no icon is null', () => {
    const p = base();
    expect(layerIconRef(p, catalogOf(SET), layer(p, 'F1'))).toBeNull();
  });
});

describe('layerIconSources', () => {
  it('lists the applied specializations with a usable set, then the usable packs', () => {
    const p = base();
    const sources = layerIconSources(p, catalogOf(SET));
    expect(
      sources.map((s) => ('spec' in s ? `spec:${s.spec}` : `pack:${s.pack}`)),
    ).toEqual(['spec:marks', 'pack:brand']);
    expect(Object.keys(sources[0]?.set.icons ?? {})).toEqual(['bolt', 'star']);
  });

  it('leaves out a specialization with no set and a pack with no content', () => {
    const p = {
      ...base(),
      iconPacks: [{ id: 'brand', name: 'Brand', file: 'icons/brand.json', icons: null }],
    } as unknown as Project;
    expect(layerIconSources(p, catalogOf(undefined))).toEqual([]);
  });
});

describe('removing a specialization', () => {
  it('convert leaves the converted free layers with no icon', async () => {
    const { removeSpecialization } = await import('../../src/model');
    const p = removeSpecialization(base(), 'marks', 'convert');
    const converted = p.layers.find((l) => l.id === 'SL') as Layer;
    expect(converted.spec).toBeNull();
    expect(Object.hasOwn(converted, 'icon')).toBe(false);
  });
});
