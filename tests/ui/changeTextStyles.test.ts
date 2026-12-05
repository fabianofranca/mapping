import { beforeEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import { locale } from '../../src/store/settings';
import type { Change, Project, Proposal } from '../../src/model';
import {
  changeSummary,
  changeTitle,
  entityLabel,
  entityName,
  valueParts,
} from '../../src/ui/review/changeText';
import { issueText } from '../../src/ui/review/ReviewHeader';
import { addChip, addStyle, chipProject, chipSpec } from '../model/styleFixtures';

// Stage #4147 (TS5): how the review tells the style, icon pack and annotation style changes (decision 25: they sit
// in the review's Project group, with the same row as every other project-level change).

const proposalOf = (changes: readonly Change[]) => ({ changes }) as unknown as Proposal;

/** The base: one chip annotation `A1` using the style `S0` ("Base"), a second style `S2` ("Spare"). */
function base(): Project {
  let p = chipProject(
    chipSpec((spec) => {
      spec.layers[0].annotationTypes[0].fields[0].label = 'Tint';
    }),
  );
  p = addStyle(p, 'S0', { tint: '#ff0000' }, 'Base');
  p = addStyle(p, 'S2', { tint: '#00ff00' }, 'Spare');
  return addChip(p, 'A1', { style: 'S0' });
}

const change = (over: Partial<Change>): Change => ({
  id: 'C1',
  kind: 'update',
  entity: 'style',
  entityId: 'S0',
  imageId: null,
  markingId: null,
  field: null,
  from: null,
  to: null,
  ...over,
});

const line = (project: Project, c: Change): string => {
  const names = { current: project, preview: null, proposal: proposalOf([c]) };
  return [changeTitle(names, c), changeSummary(names, c)].filter(Boolean).join(' | ');
};

const type = { specId: 'styles', typeId: 'chip' };
const circle = { paths: [{ d: 'M0 0h24v24H0z' }] };

type Case = readonly [string, Partial<Change>, string, string];

// portuguese-guard:begin the object of the test is the pt-BR rendering of the review texts
const cases: readonly Case[] = [
  [
    'style created',
    {
      kind: 'create',
      entityId: 'N',
      to: { id: 'N', name: 'Warm', type, values: { tint: '#ff8800' } },
    },
    'Style “Warm”: created',
    'Estilo “Warm”: criado',
  ],
  [
    'style removed',
    {
      kind: 'remove',
      entityId: 'GONE',
      from: { id: 'GONE', name: 'Old', type, values: {} },
    },
    'Style “Old”: deleted',
    'Estilo “Old”: excluído',
  ],
  [
    'style renamed',
    { field: 'name', from: 'Base', to: 'Primary' },
    'Style “Base”: renamed to “Primary”',
    'Estilo “Base”: renomeado para “Primary”',
  ],
  [
    'style value changed (field label from the type)',
    { field: 'values.tint', from: '#ff0000', to: '#0000ff' },
    'Style “Base”: Tint changed | #ff0000 → #0000ff',
    'Estilo “Base”: Tint alterado | #ff0000 → #0000ff',
  ],
  [
    'style value of an unknown key (the key)',
    { field: 'values.nope', from: null, to: 'x' },
    'Style “Base”: nope changed | (empty) → x',
    'Estilo “Base”: nope alterado | (vazio) → x',
  ],
  [
    'pack created',
    {
      entity: 'iconPack',
      kind: 'create',
      entityId: 'brand',
      to: { id: 'brand', name: 'Brand', file: 'icons/brand.json', icons: null },
    },
    'Icon pack “Brand”: created',
    'Pacote de ícones “Brand”: criado',
  ],
  [
    'pack removed',
    {
      entity: 'iconPack',
      kind: 'remove',
      entityId: 'brand',
      from: { id: 'brand', name: 'Brand', file: 'icons/brand.json', icons: null },
    },
    'Icon pack “Brand”: deleted',
    'Pacote de ícones “Brand”: excluído',
  ],
  [
    'pack renamed',
    { entity: 'iconPack', entityId: 'brand', field: 'name', from: 'Brand', to: 'Logos' },
    'Icon pack “Brand”: renamed to “Logos”',
    'Pacote de ícones “Brand”: renomeado para “Logos”',
  ],
  [
    'pack icon added',
    {
      entity: 'iconPack',
      entityId: 'brand',
      field: 'icons.logo',
      from: null,
      to: circle,
    },
    'Icon pack “brand”: icon “logo” added',
    'Pacote de ícones “brand”: ícone “logo” adicionado',
  ],
  [
    'pack icon removed',
    {
      entity: 'iconPack',
      entityId: 'brand',
      field: 'icons.logo',
      from: circle,
      to: null,
    },
    'Icon pack “brand”: icon “logo” removed',
    'Pacote de ícones “brand”: ícone “logo” removido',
  ],
  [
    'pack icon changed',
    {
      entity: 'iconPack',
      entityId: 'brand',
      field: 'icons.logo',
      from: circle,
      to: { paths: [{ d: 'M1 1h2v2z' }] },
    },
    'Icon pack “brand”: icon “logo” changed',
    'Pacote de ícones “brand”: ícone “logo” alterado',
  ],
  [
    'annotation style set',
    { entity: 'annotation', entityId: 'A1', field: 'style', from: null, to: 'S2' },
    'Style set to “Spare”',
    'Estilo definido como “Spare”',
  ],
  [
    'annotation style removed',
    { entity: 'annotation', entityId: 'A1', field: 'style', from: 'S0', to: null },
    'Style removed (“Base”)',
    'Estilo removido (“Base”)',
  ],
  [
    'annotation style changed',
    { entity: 'annotation', entityId: 'A1', field: 'style', from: 'S0', to: 'S2' },
    'Style changed from “Base” to “Spare”',
    'Estilo alterado de “Base” para “Spare”',
  ],
];

describe('style, icon pack and annotation style changes', () => {
  beforeEach(() => {
    locale.value = 'en-US';
  });

  it.each(cases)('%s reads right (en-US)', (_n, over, en) => {
    expect(line(base(), change(over))).toBe(en);
  });

  it.each(cases)('%s reads right (pt-BR)', (_n, over, _en, pt) => {
    locale.value = 'pt-BR';
    expect(line(base(), change(over))).toBe(pt);
  });

  it('a style that exists nowhere is named by its id', () => {
    const c = change({ entityId: 'ZZ', field: 'values.tint', from: 'a', to: 'b' });
    expect(line(base(), c)).toBe('Style “ZZ”: tint changed | a → b');
  });

  it('an annotation style that a creation carries is named by the creation', () => {
    const made = change({
      kind: 'create',
      entityId: 'N',
      to: { id: 'N', name: 'Warm', type, values: {} },
    });
    const c = change({
      entity: 'annotation',
      entityId: 'A1',
      field: 'style',
      from: 'S0',
      to: 'N',
    });
    const names = { current: base(), preview: null, proposal: proposalOf([made, c]) };
    expect(changeTitle(names, c)).toBe('Style changed from “Base” to “Warm”');
    expect(entityName(names, 'N')).toBe('Warm');
  });

  it('the entity labels and the style value text exist in both languages', () => {
    expect(entityLabel('style')).toBe('Style');
    expect(entityLabel('iconPack')).toBe('Icon pack');
    locale.value = 'pt-BR';
    expect(entityLabel('style')).toBe('Estilo');
    expect(entityLabel('iconPack')).toBe('Pacote de ícones');
    expect(t('review.field.style')).toBe('Estilo');
  });

  it('the style field of an annotation shows the style by name in the panel value', () => {
    const c = change({
      entity: 'annotation',
      entityId: 'A1',
      field: 'style',
      from: 'S0',
      to: 'S2',
    });
    const names = { current: base(), preview: null, proposal: proposalOf([c]) };
    expect(valueParts(names, c, 'S2', 'S0')).toEqual([{ text: 'Spare' }]);
    expect(valueParts(names, c, null, 'S0')).toEqual([{ text: t('review.value.empty') }]);
  });

  it('the Project group names the style and the pack in its problems and its names', () => {
    const names = { current: base(), preview: null, proposal: proposalOf([]) };
    expect(entityName(names, 'S0')).toBe('Base');
    expect(
      issueText(names, {
        code: 'style-missing',
        id: 'A1',
        otherId: 'S0',
        changeIds: [],
        related: [],
      } as never),
    ).toContain('would use the style “Base”, which would not exist');
    // A style that exists nowhere is named by its kind, never by its internal id.
    const text = issueText(names, {
      code: 'style-missing',
      id: 'A1',
      otherId: 'st_1a2b3c',
      changeIds: [],
      related: [],
    } as never);
    expect(text).not.toContain('st_1a2b3c');
    expect(text).toContain('would use the style “style”');
  });
});
// portuguese-guard:end
