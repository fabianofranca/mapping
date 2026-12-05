import { describe, expect, it } from 'vitest';
import { typeProfile } from '../../src/model';
import {
  SCREEN_LIBRARIES,
  loadScreenLibrary,
  type ScreenLibrary,
} from '../support/screenLibraries';

// `typeProfile` on the two shared libraries of #3584 (stage #3588, FC2, decision 22): every type of `ui`
// (rich: declares everything) and of `blocks` (bare: only the types) has a profile, and the whole table is pinned.

type Profile = ReturnType<typeof typeProfile>;

/** One line per profile: `role:<id>(<source>) kind:<id> emphasis:<…>`, `-` when it has none. */
function line(profile: Profile): string {
  const { role, kind, emphasis } = profile;
  const parts = [
    role === undefined ? '' : `role:${role.id}(${role.source})`,
    kind === undefined ? '' : `kind:${kind.id}`,
    emphasis === undefined
      ? ''
      : 'level' in emphasis
        ? `emphasis:${emphasis.level}(${emphasis.source})`
        : `emphasis:${emphasis.field}{high:${emphasis.high.join('|')};medium:${emphasis.medium.join('|')};low:${emphasis.low.join('|')}}(${emphasis.source})`,
  ].filter((part) => part !== '');
  return parts.length === 0 ? '-' : parts.join(' ');
}

function tableOf(lib: ScreenLibrary): Record<string, string> {
  const { spec } = loadScreenLibrary(lib);
  const table: Record<string, string> = {};
  for (const layer of spec.layers) {
    for (const type of layer.annotationTypes) table[type.id] = line(typeProfile(type));
  }
  return table;
}

const TABLES: Record<string, Record<string, string>> = {
  ui: {
    screen: 'kind:screen',
    column: 'kind:column',
    row: 'kind:row',
    section: 'kind:section',
    card: 'kind:card',
    list: 'kind:list',
    divider: 'kind:divider',
    text: 'kind:text',
    icon: 'kind:icon',
    image: 'role:image(declared)',
    avatar: 'role:image(declared)',
    'list-item': 'role:button(declared) kind:list-item',
    banner: 'kind:banner',
    progress: 'role:progressbar(declared)',
    skeleton: 'kind:skeleton',
    'empty-state': 'kind:empty-state',
    'app-bar': 'role:heading(declared) kind:app-bar',
    'nav-bar': 'role:navigation(declared)',
    button:
      'role:button(declared) emphasis:variant{high:primary;medium:secondary;low:ghost}(declared)',
    'icon-button': 'role:button(declared) emphasis:low(declared)',
    'floating-action': 'role:button(declared) emphasis:high(declared)',
    link: 'role:link(declared) emphasis:low(declared)',
    'text-field': 'role:textbox(declared)',
    'search-field': 'role:searchbox(declared)',
    checkbox: 'role:checkbox(declared)',
    switch: 'role:switch(declared)',
    chip: 'role:option(declared) kind:chip',
  },
  blocks: {
    pane: '-',
    stack: 'kind:column',
    strip: '-',
    tile: 'kind:card',
    header: 'kind:app-bar',
    copy: 'kind:text',
    action:
      'role:button(inferred) emphasis:tone{high:solid;medium:outline;low:plain}(inferred)',
    input: 'role:textbox(inferred)',
    toggle: 'role:switch(inferred)',
    entry: 'kind:list-item',
    rule: 'kind:divider',
    tag: 'kind:chip',
    alert: 'kind:banner',
    loader: 'role:progressbar(inferred)',
  },
};

describe.each(SCREEN_LIBRARIES)('typeProfile on $id', (lib) => {
  it('gives every type a profile with no error', () => {
    const { spec } = loadScreenLibrary(lib);
    for (const layer of spec.layers) {
      for (const type of layer.annotationTypes) {
        expect(() => typeProfile(type), type.id).not.toThrow();
      }
    }
  });

  it('pins the whole table', () => {
    expect(tableOf(lib)).toEqual(TABLES[lib.id]);
  });
});

describe('typeProfile on blocks', () => {
  it('declares nothing', () => {
    const lib = SCREEN_LIBRARIES.find((l) => l.id === 'blocks') as ScreenLibrary;
    expect(Object.values(tableOf(lib)).join(' ')).not.toContain('declared');
  });
});

describe('typeProfile on ui', () => {
  it('has the declared role wherever the fixture declares one', () => {
    const lib = SCREEN_LIBRARIES.find((l) => l.id === 'ui') as ScreenLibrary;
    const { spec } = loadScreenLibrary(lib);
    for (const layer of spec.layers) {
      for (const type of layer.annotationTypes) {
        const declared = type.accessibility?.role;
        const role = typeProfile(type).role;
        if (declared === undefined || declared === 'none') continue;
        expect(role, type.id).toEqual({ id: declared, source: 'declared' });
      }
    }
  });
});
