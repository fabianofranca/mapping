// F3 (stage #5492, decisions 45 to 48): the visual fields of Material 3's `chip` change the drawing like Compose's
// `AssistChip`, `FilterChip`, `InputChip` and `SuggestionChip` (and their elevated versions), and an empty field draws
// exactly what the chip drew before.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import type { SceneNode } from '../../src/model/components/scene';
import { drawIn, files, solid } from '../support/material3Library';
import { resolveTokens } from '../../src/model/components/tokens';

const catalog = buildCatalog(files);
type Mode = 'light' | 'dark';
type Values = Record<string, unknown>;

const entry = findEntry(catalog, 'chip')!;
const draw = (values: Values, mode: Mode = 'light') =>
  drawIn(catalog, entry, values as never, mode);
const tokens = (mode: Mode = 'light') => resolveTokens(catalog.library!.tokens, {}, mode);
const surfaceDraw = (values: Values) =>
  drawIn(catalog, findEntry(catalog, 'surface')!, values as never, 'light');
const roleToken = (role: string) => role.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const roleColor = (role: string, mode: Mode = 'light') => tokens(mode)[roleToken(role)];

const STYLES = [
  'AssistChip',
  'ElevatedAssistChip',
  'FilterChip',
  'ElevatedFilterChip',
  'InputChip',
  'SuggestionChip',
  'ElevatedSuggestionChip',
] as const;
const INTERACTIONS = ['none', 'hovered', 'focused', 'pressed', 'dragged'] as const;
const icons: Values = { label: 'Chip', leadingIcon: 'home', trailingIcon: 'close' };

function all(node: SceneNode, out: SceneNode[] = []): SceneNode[] {
  out.push(node);
  if ('children' in node) for (const c of node.children) all(c, out);
  return out;
}
const named = (root: SceneNode, name: string) => all(root).filter((n) => n.name === name);
const first = (root: SceneNode, name: string) => named(root, name)[0]!;
const fillOf = (n: SceneNode) => solid((n as unknown as { fills: never[] }).fills);
const radius = (n: SceneNode) => (n as { cornerRadius: unknown }).cornerRadius;
const strokeOf = (n: SceneNode) =>
  (n as unknown as { stroke?: { paints: never[]; width: number } }).stroke;
/** The color a library icon is drawn in (the fill of its path). */
const iconColor = (root: SceneNode, name: string) => {
  const node = first(root, name) as unknown as { children: SceneNode[] };
  return fillOf(node.children[0]!);
};
const iconOpacity = (root: SceneNode, name: string) => first(root, name).opacity;
const labelOf = (root: SceneNode) => first(root, 'label');
const hash = (root: SceneNode) =>
  createHash('sha1')
    .update(JSON.stringify(root, (k, v) => (k === 'id' ? undefined : v)))
    .digest('hex')
    .slice(0, 10);

/** The corner nodes: every node that repeats the chip's radius (not the avatar, which is a circle). */
const cornerNodes = (root: SceneNode) =>
  all(root).filter((n) =>
    /^(visible|level \d shadow|disabled container|disabled outline|state|focus ring|state shadow level \d)$/.test(
      n.name,
    ),
  );

/** The shadows that really draw (a visible node whose effect color is not transparent). */
function shadows(root: SceneNode) {
  const out: { name: string; blur: number; y: number }[] = [];
  for (const n of all(root)) {
    if (!n.visible) continue;
    for (const e of (
      n as unknown as {
        effects?: { color: string; blur: number; offset: { y: number } }[];
      }
    ).effects ?? [])
      if (
        !/^(none|transparent|#0000|#00000000)$/.test(e.color) &&
        !/^rgba\(.*,\s*0\)$/.test(e.color)
      )
        out.push({ name: n.name, blur: e.blur, y: e.offset.y });
  }
  return out;
}
const levelOf = (dp: number) => shadows(surfaceDraw({ shadowElevation: dp }).root);
const onlyBlurs = (s: { blur: number; y: number }[]) => s.map((x) => [x.blur, x.y]);

describe('an empty field draws exactly what the chip drew before', () => {
  // The scenes of the chip as it was before F3 (ids left out: the new shadow nodes shift them), hashed in the order
  // of the loops below: light mode (icons, plain, avatar), then dark mode (icons).
  const HASHES: string[] = [
    'c3a120a2c1',
    '6cd7321fba',
    'defb830a57',
    'ffd01d2a8a',
    '7852dc6db8',
    '4cb13d56f0',
    '4cb13d56f0',
    '4cb13d56f0',
    '4cb13d56f0',
    '4cb13d56f0',
    'c3a120a2c1',
    '6cd7321fba',
    'defb830a57',
    'ffd01d2a8a',
    '7852dc6db8',
    '4cb13d56f0',
    '4cb13d56f0',
    '4cb13d56f0',
    '4cb13d56f0',
    '4cb13d56f0',
    '823b8a1487',
    'b7af818bfa',
    '7c1db488a8',
    '034147e36f',
    'cf35a31d23',
    '0e13aac74d',
    '0e13aac74d',
    '0e13aac74d',
    '0e13aac74d',
    '0e13aac74d',
    '823b8a1487',
    'b7af818bfa',
    '7c1db488a8',
    '034147e36f',
    'cf35a31d23',
    '0e13aac74d',
    '0e13aac74d',
    '0e13aac74d',
    '0e13aac74d',
    '0e13aac74d',
    '3121c70010',
    '412ef104ab',
    '1dfe3364c5',
    '4ad61d612f',
    'f6c09805e2',
    '4cb13d56f0',
    '4cb13d56f0',
    '4cb13d56f0',
    '4cb13d56f0',
    '4cb13d56f0',
    '044bbb6ba8',
    'a1052b4185',
    '2a343d4e62',
    '7f537bc4a0',
    'e6c5cd5017',
    '0e13aac74d',
    '0e13aac74d',
    '0e13aac74d',
    '0e13aac74d',
    '0e13aac74d',
    '2b0860a2c3',
    '7229102068',
    '324b12c546',
    '24b19d22e8',
    'aea6366f51',
    '0e13aac74d',
    '0e13aac74d',
    '0e13aac74d',
    '0e13aac74d',
    '0e13aac74d',
    '5297259a39',
    'cfc8db94dd',
    'e34d3375df',
    'e07a25bf22',
    'e6c5cd5017',
    '0e13aac74d',
    '0e13aac74d',
    '0e13aac74d',
    '0e13aac74d',
    '0e13aac74d',
    '2bece26004',
    'f219a47ac9',
    '8b77e2851a',
    '0dbc77b640',
    'e8818284de',
    '4cb13d56f0',
    '4cb13d56f0',
    '4cb13d56f0',
    '4cb13d56f0',
    '4cb13d56f0',
    '92238dad33',
    'd97ec998e5',
    '63d052d96a',
    'e491b88bc9',
    '4b96d7a811',
    '0e13aac74d',
    '0e13aac74d',
    '0e13aac74d',
    '0e13aac74d',
    '0e13aac74d',
    'c3903188e2',
    '097b1fdafa',
    '5d99d37523',
    '39d8b39fae',
    '1acfbe8588',
    '36b79adbde',
    '36b79adbde',
    '36b79adbde',
    '36b79adbde',
    '36b79adbde',
    'c3903188e2',
    '097b1fdafa',
    '5d99d37523',
    '39d8b39fae',
    '1acfbe8588',
    '36b79adbde',
    '36b79adbde',
    '36b79adbde',
    '36b79adbde',
    '36b79adbde',
    'd729bda0ca',
    'ddc6fa2a56',
    'e2c4bc80c5',
    '061acdf8d8',
    '6516d9efb0',
    'a6577de955',
    'a6577de955',
    'a6577de955',
    'a6577de955',
    'a6577de955',
    'd729bda0ca',
    'ddc6fa2a56',
    'e2c4bc80c5',
    '061acdf8d8',
    '6516d9efb0',
    'a6577de955',
    'a6577de955',
    'a6577de955',
    'a6577de955',
    'a6577de955',
    '1664531b90',
    '0a09210cea',
    '2142869c66',
    '06983f7365',
    'e310e01781',
    '8acafa091e',
    '8acafa091e',
    '8acafa091e',
    '8acafa091e',
    '8acafa091e',
    '1664531b90',
    '0a09210cea',
    '2142869c66',
    '06983f7365',
    'e310e01781',
    '8acafa091e',
    '8acafa091e',
    '8acafa091e',
    '8acafa091e',
    '8acafa091e',
    'e7c7fef479',
    'f317a1ace3',
    'ffa1438639',
    '4667525431',
    '14d7fc2aa4',
    '0f20c3ad8b',
    '0f20c3ad8b',
    '0f20c3ad8b',
    '0f20c3ad8b',
    '0f20c3ad8b',
    'e7c7fef479',
    'f317a1ace3',
    'ffa1438639',
    '4667525431',
    '14d7fc2aa4',
    '0f20c3ad8b',
    '0f20c3ad8b',
    '0f20c3ad8b',
    '0f20c3ad8b',
    '0f20c3ad8b',
    'c57174df7d',
    '6af975879c',
    '85b0aef513',
    '69489cd14b',
    '932298896e',
    '8acafa091e',
    '8acafa091e',
    '8acafa091e',
    '8acafa091e',
    '8acafa091e',
    '03eff11e6d',
    '74a91e8c93',
    'bd0c4c007b',
    'dcf7fa3666',
    'ce9b75c295',
    '6999b9ffdf',
    '6999b9ffdf',
    '6999b9ffdf',
    '6999b9ffdf',
    '6999b9ffdf',
    '9a8ca179e8',
    '5db9b64658',
    'bcdad50406',
    '98e3940d37',
    '10d8e9386e',
    '0f20c3ad8b',
    '0f20c3ad8b',
    '0f20c3ad8b',
    '0f20c3ad8b',
    '0f20c3ad8b',
    '2141835e16',
    'a8173d9c34',
    'a38dcf79fa',
    'b9204911e8',
    'ce9b75c295',
    '6999b9ffdf',
    '6999b9ffdf',
    '6999b9ffdf',
    '6999b9ffdf',
    '6999b9ffdf',
    '639eb3c43c',
    'c94dd09b90',
    '500aa1f005',
    '3535477fef',
    '3e47588fa4',
    '61acc9915b',
    '61acc9915b',
    '61acc9915b',
    '61acc9915b',
    '61acc9915b',
    '8d1c6d2e71',
    '7dbc7d0a61',
    '73620bb662',
    '096ac600b8',
    '64a429155d',
    'c308c61241',
    'c308c61241',
    'c308c61241',
    'c308c61241',
    'c308c61241',
    'c57174df7d',
    '6af975879c',
    '85b0aef513',
    '69489cd14b',
    '932298896e',
    '8acafa091e',
    '8acafa091e',
    '8acafa091e',
    '8acafa091e',
    '8acafa091e',
    'c57174df7d',
    '6af975879c',
    '85b0aef513',
    '69489cd14b',
    '932298896e',
    '8acafa091e',
    '8acafa091e',
    '8acafa091e',
    '8acafa091e',
    '8acafa091e',
    '9a8ca179e8',
    '5db9b64658',
    'bcdad50406',
    '98e3940d37',
    '10d8e9386e',
    '0f20c3ad8b',
    '0f20c3ad8b',
    '0f20c3ad8b',
    '0f20c3ad8b',
    '0f20c3ad8b',
    '9a8ca179e8',
    '5db9b64658',
    'bcdad50406',
    '98e3940d37',
    '10d8e9386e',
    '0f20c3ad8b',
    '0f20c3ad8b',
    '0f20c3ad8b',
    '0f20c3ad8b',
    '0f20c3ad8b',
    '61592bae6c',
    '48bd5ae55e',
    '35434bae60',
    'a1fbe9d1a0',
    '0bde32ba19',
    'aff41cf424',
    'aff41cf424',
    'aff41cf424',
    'aff41cf424',
    'aff41cf424',
    '205624ec3b',
    '54289476a3',
    '3d2a09ae0d',
    '1cb1241146',
    '772440572a',
    '6ec9f5fc7e',
    '6ec9f5fc7e',
    '6ec9f5fc7e',
    '6ec9f5fc7e',
    '6ec9f5fc7e',
    '585dda6c56',
    '405fc1413e',
    'a4fa404905',
    '328a1a86f2',
    'a1ab4f9786',
    '2460de8f6d',
    '2460de8f6d',
    '2460de8f6d',
    '2460de8f6d',
    '2460de8f6d',
    '585dda6c56',
    '405fc1413e',
    'a4fa404905',
    '328a1a86f2',
    'a1ab4f9786',
    '2460de8f6d',
    '2460de8f6d',
    '2460de8f6d',
    '2460de8f6d',
    '2460de8f6d',
    '87d9228f7b',
    '236f3f8f96',
    '381696b8bb',
    '22074b6746',
    '050c80ab5c',
    'bff591b212',
    'bff591b212',
    'bff591b212',
    'bff591b212',
    'bff591b212',
    '87d9228f7b',
    '236f3f8f96',
    '381696b8bb',
    '22074b6746',
    '050c80ab5c',
    'bff591b212',
    'bff591b212',
    'bff591b212',
    'bff591b212',
    'bff591b212',
    '491eae5348',
    'ea5714bf31',
    'a13b256d68',
    '539517e6f8',
    '24fcf4716f',
    '2460de8f6d',
    '2460de8f6d',
    '2460de8f6d',
    '2460de8f6d',
    '2460de8f6d',
    '0d2c71edfd',
    '17dbe55fb6',
    '8386a1a423',
    'ff024f246f',
    '8eb7458aab',
    'bff591b212',
    'bff591b212',
    'bff591b212',
    'bff591b212',
    'bff591b212',
    '8a4b6ae836',
    'bd47dfaf1b',
    '32a8633f14',
    '1564bae860',
    '9f7e20361f',
    'bff591b212',
    'bff591b212',
    'bff591b212',
    'bff591b212',
    'bff591b212',
    '556ea38103',
    '1833310f9c',
    '837c433722',
    '75fc5b7769',
    '8eb7458aab',
    'bff591b212',
    'bff591b212',
    'bff591b212',
    'bff591b212',
    'bff591b212',
    'a7e9ccd13c',
    '8d4816317e',
    'd05acd3a85',
    '04417f594d',
    '273723d947',
    '2460de8f6d',
    '2460de8f6d',
    '2460de8f6d',
    '2460de8f6d',
    '2460de8f6d',
    'fb8bdc0e76',
    '3ecfd8b01d',
    '5dcabe5fab',
    'e72fdc7830',
    '59a2c31023',
    'bff591b212',
    'bff591b212',
    'bff591b212',
    'bff591b212',
    'bff591b212',
    '72175bec38',
    'dc4d716cd6',
    'b0e0df7b8d',
    '7bef278746',
    '10ee7a52d5',
    'c11c4b9397',
    'c11c4b9397',
    'c11c4b9397',
    'c11c4b9397',
    'c11c4b9397',
    '72175bec38',
    'dc4d716cd6',
    'b0e0df7b8d',
    '7bef278746',
    '10ee7a52d5',
    'c11c4b9397',
    'c11c4b9397',
    'c11c4b9397',
    'c11c4b9397',
    'c11c4b9397',
    'fa39a20e2a',
    'd4cd2ed2ad',
    '1cda31ca6b',
    '743bd12d47',
    'cfe0cd4bff',
    'b64f0b36b6',
    'b64f0b36b6',
    'b64f0b36b6',
    'b64f0b36b6',
    'b64f0b36b6',
    'fa39a20e2a',
    'd4cd2ed2ad',
    '1cda31ca6b',
    '743bd12d47',
    'cfe0cd4bff',
    'b64f0b36b6',
    'b64f0b36b6',
    'b64f0b36b6',
    'b64f0b36b6',
    'b64f0b36b6',
  ];
  let at = 0;
  for (const mode of ['light', 'dark'] as const)
    for (const set of ['icons', 'plain', 'avatar'] as const)
      for (const style of STYLES)
        for (const selected of ['false', 'true'])
          for (const enabled of ['true', 'false'])
            for (const interaction of INTERACTIONS) {
              if (set === 'avatar' && style !== 'InputChip') continue;
              if (mode === 'dark' && set !== 'icons') continue;
              const expected = HASHES[at++]!;
              it(`${mode} ${set} ${style} selected ${selected} enabled ${enabled} ${interaction}`, () => {
                const values: Values = {
                  label: 'Chip',
                  composable: style,
                  selected,
                  enabled,
                  interaction,
                };
                if (set === 'icons') {
                  values.leadingIcon = 'home';
                  values.trailingIcon = 'close';
                }
                if (set === 'avatar') {
                  values.avatar = 'https://example.com/a.png';
                  values.trailingIcon = 'close';
                }
                expect(hash(draw(values, mode).root)).toBe(expected);
              });
            }
  it('the whole grid was checked', () => {
    expect(at).toBe(HASHES.length);
  });
});

describe('chip shape', () => {
  const cases: [string, string][] = [
    ['none', 'corner-none'],
    ['extraSmall', 'corner-extra-small'],
    ['small', 'corner-small'],
    ['medium', 'corner-medium'],
    ['large', 'corner-large'],
    ['extraLarge', 'corner-extra-large'],
  ];
  /** Draws that between them show every node that repeats the radius. */
  const draws = (extra: Values) => [
    draw({ ...icons, composable: 'ElevatedAssistChip', interaction: 'focused', ...extra })
      .root,
    draw({ ...icons, composable: 'ElevatedAssistChip', interaction: 'hovered', ...extra })
      .root,
    draw({ ...icons, composable: 'ElevatedAssistChip', interaction: 'dragged', ...extra })
      .root,
    draw({ ...icons, composable: 'ElevatedAssistChip', enabled: 'false', ...extra }).root,
    draw({ ...icons, composable: 'AssistChip', enabled: 'false', ...extra }).root,
    draw({
      ...icons,
      interaction: 'pressed',
      elevation: 3,
      pressedElevation: 12,
      ...extra,
    }).root,
    draw({ ...icons, interaction: 'none', elevation: 5, ...extra }).root,
  ];
  for (const [shape, token] of cases) {
    it(`${shape} sets the corner of every node to ${token}`, () => {
      const expected = Number(tokens()[token]);
      const names = new Set<string>();
      for (const root of draws({ shape })) {
        for (const n of cornerNodes(root)) {
          expect(radius(n), n.name).toBe(expected);
          names.add(n.name);
        }
      }
      for (const name of [
        'visible',
        'level 2 shadow',
        'level 4 shadow',
        'disabled container',
        'disabled outline',
        'state',
        'focus ring',
      ])
        expect(names.has(name), name).toBe(true);
    });
  }
  it('the state shadow nodes follow the shape', () => {
    const root = draw({ ...icons, elevation: 5, shape: 'extraLarge' }).root;
    const rects = all(root).filter((n) => /^state shadow level/.test(n.name));
    expect(rects.length).toBeGreaterThan(0);
    for (const r of rects) expect(radius(r)).toBe(Number(tokens()['corner-extra-large']));
  });
  it('empty keeps corner-small', () => {
    const expected = Number(tokens()['corner-small']);
    for (const root of draws({}))
      for (const n of cornerNodes(root)) expect(radius(n)).toBe(expected);
  });
});

describe('chip container color', () => {
  const visibleFill = (values: Values, mode: Mode = 'light') =>
    fillOf(first(draw({ label: 'Chip', ...values }, mode).root, 'visible'));
  for (const mode of ['light', 'dark'] as const) {
    it(`containerColor fills the enabled flat and elevated chips (${mode})`, () => {
      for (const style of [
        'AssistChip',
        'ElevatedAssistChip',
        'SuggestionChip',
        'FilterChip',
        'InputChip',
      ])
        expect(
          visibleFill({ composable: style, containerColor: 'primaryContainer' }, mode),
          style,
        ).toBe(roleColor('primaryContainer', mode));
    });
    it(`selectedContainerColor fills the selected filter and input (${mode})`, () => {
      for (const style of ['FilterChip', 'ElevatedFilterChip', 'InputChip'])
        expect(
          visibleFill(
            { composable: style, selected: 'true', selectedContainerColor: 'tertiary' },
            mode,
          ),
          style,
        ).toBe(roleColor('tertiary', mode));
    });
  }
  it('every role is read', () => {
    for (const role of [
      'primary',
      'onSurface',
      'surfaceContainerHighest',
      'inversePrimary',
      'scrim',
    ])
      expect(visibleFill({ composable: 'AssistChip', containerColor: role })).toBe(
        roleColor(role),
      );
  });
  it('containerColor does not apply to a selected filter or input (Compose uses the selected color)', () => {
    for (const style of ['FilterChip', 'ElevatedFilterChip', 'InputChip'])
      expect(
        visibleFill({ composable: style, selected: 'true', containerColor: 'error' }),
        style,
      ).toBe(tokens()['secondary-container']);
  });
  it('selectedContainerColor does not apply to an unselected chip or to assist and suggestion', () => {
    expect(
      visibleFill({ composable: 'FilterChip', selectedContainerColor: 'error' }),
    ).toBeUndefined();
    expect(
      visibleFill({
        composable: 'AssistChip',
        selected: 'true',
        selectedContainerColor: 'error',
      }),
    ).toBeUndefined();
    expect(
      visibleFill({
        composable: 'SuggestionChip',
        selected: 'true',
        selectedContainerColor: 'error',
      }),
    ).toBeUndefined();
  });
  it('every node that repeats the fill follows (hover and drag shadow nodes, state shadow nodes)', () => {
    const hovered = draw({
      label: 'Chip',
      composable: 'ElevatedAssistChip',
      interaction: 'hovered',
      containerColor: 'tertiary',
    }).root;
    expect(fillOf(first(hovered, 'level 2 shadow'))).toBe(tokens()['tertiary']);
    const dragged = draw({
      label: 'Chip',
      composable: 'FilterChip',
      selected: 'true',
      interaction: 'dragged',
      selectedContainerColor: 'error',
    }).root;
    expect(fillOf(first(dragged, 'level 4 shadow'))).toBe(tokens()['error']);
    const stated = draw({
      label: 'Chip',
      composable: 'AssistChip',
      containerColor: 'primary',
      elevation: 6,
    }).root;
    expect(fillOf(first(stated, 'state shadow level 3'))).toBe(tokens()['primary']);
  });
  describe('disabled', () => {
    const container = (values: Values, mode: Mode = 'light') =>
      named(
        draw({ label: 'Chip', enabled: 'false', ...values }, mode).root,
        'disabled container',
      )[0];
    for (const mode of ['light', 'dark'] as const)
      it(`disabledContainerColor replaces the 12% on-surface, at full opacity (${mode})`, () => {
        for (const style of [
          'AssistChip',
          'ElevatedAssistChip',
          'FilterChip',
          'InputChip',
          'ElevatedSuggestionChip',
        ]) {
          const node = container(
            { composable: style, disabledContainerColor: 'secondary' },
            mode,
          )!;
          expect(node, style).toBeDefined();
          expect(fillOf(node), style).toBe(roleColor('secondary', mode));
          expect(node.opacity, style).toBe(1);
        }
      });
    it('disabledSelectedContainerColor colors the selected filter and input', () => {
      for (const style of ['FilterChip', 'ElevatedFilterChip', 'InputChip']) {
        const node = container({
          composable: style,
          selected: 'true',
          disabledSelectedContainerColor: 'error',
        })!;
        expect(fillOf(node), style).toBe(tokens()['error']);
        expect(node.opacity, style).toBe(1);
      }
    });
    it('disabledContainerColor does not apply when selected (filter, input) and the selected one not when unselected', () => {
      const selected = container({
        composable: 'FilterChip',
        selected: 'true',
        disabledContainerColor: 'error',
      })!;
      expect(fillOf(selected)).toBe(tokens()['on-surface']);
      expect(selected.opacity).toBe(Number(tokens()['state-disabled-container']));
      expect(
        container({ composable: 'FilterChip', disabledSelectedContainerColor: 'error' }),
      ).toBeUndefined();
      expect(
        container({
          composable: 'AssistChip',
          selected: 'true',
          disabledSelectedContainerColor: 'error',
        }),
      ).toBeUndefined();
    });
    it('the enabled color does not apply when disabled', () => {
      expect(
        container({ composable: 'AssistChip', containerColor: 'error' }),
      ).toBeUndefined();
      const node = container({
        composable: 'ElevatedAssistChip',
        containerColor: 'error',
      })!;
      expect(fillOf(node)).toBe(tokens()['on-surface']);
    });
    it('a flat chip keeps its outline next to the filled container', () => {
      const root = draw({
        label: 'Chip',
        composable: 'AssistChip',
        enabled: 'false',
        disabledContainerColor: 'error',
      }).root;
      expect(named(root, 'disabled outline').length).toBe(1);
    });
  });
});

describe('chip label color', () => {
  const label = (values: Values, mode: Mode = 'light') =>
    labelOf(draw({ label: 'Chip', ...values }, mode).root);
  for (const mode of ['light', 'dark'] as const) {
    it(`labelColor colors the enabled label in every style (${mode})`, () => {
      for (const style of STYLES)
        expect(
          fillOf(label({ composable: style, labelColor: 'error' }, mode)),
          style,
        ).toBe(roleColor('error', mode));
    });
    it(`selectedLabelColor colors the selected filter and input label (${mode})`, () => {
      for (const style of ['FilterChip', 'ElevatedFilterChip', 'InputChip'])
        expect(
          fillOf(
            label(
              { composable: style, selected: 'true', selectedLabelColor: 'tertiary' },
              mode,
            ),
          ),
          style,
        ).toBe(roleColor('tertiary', mode));
    });
    it(`disabledLabelColor colors the disabled label at full opacity (${mode})`, () => {
      for (const style of STYLES) {
        const node = label(
          { composable: style, enabled: 'false', disabledLabelColor: 'primary' },
          mode,
        );
        expect(fillOf(node), style).toBe(roleColor('primary', mode));
        expect(node.opacity, style).toBe(1);
      }
    });
  }
  it('labelColor does not apply when selected (filter, input) or disabled', () => {
    expect(
      fillOf(label({ composable: 'FilterChip', selected: 'true', labelColor: 'error' })),
    ).toBe(tokens()['on-secondary-container']);
    const off = label({
      composable: 'AssistChip',
      enabled: 'false',
      labelColor: 'error',
    });
    expect(fillOf(off)).toBe(tokens()['on-surface']);
    expect(off.opacity).toBe(Number(tokens()['state-disabled-content']));
  });
  it('selectedLabelColor does not apply when unselected, disabled or in assist and suggestion', () => {
    expect(fillOf(label({ composable: 'FilterChip', selectedLabelColor: 'error' }))).toBe(
      tokens()['on-surface-variant'],
    );
    expect(
      fillOf(
        label({
          composable: 'AssistChip',
          selected: 'true',
          selectedLabelColor: 'error',
        }),
      ),
    ).toBe(tokens()['on-surface']);
    expect(
      fillOf(
        label({
          composable: 'FilterChip',
          selected: 'true',
          enabled: 'false',
          selectedLabelColor: 'error',
        }),
      ),
    ).toBe(tokens()['on-surface']);
  });
  it('disabledLabelColor does not apply when enabled', () => {
    expect(fillOf(label({ composable: 'AssistChip', disabledLabelColor: 'error' }))).toBe(
      tokens()['on-surface'],
    );
  });
  it('empty keeps the style label color', () => {
    expect(fillOf(label({ composable: 'AssistChip' }))).toBe(tokens()['on-surface']);
    expect(fillOf(label({ composable: 'SuggestionChip' }))).toBe(
      tokens()['on-surface-variant'],
    );
    const off = label({ composable: 'AssistChip', enabled: 'false' });
    expect(off.opacity).toBe(Number(tokens()['state-disabled-content']));
  });
});

describe('chip icon colors', () => {
  type Row = {
    field: string;
    styles: string[];
    selected: boolean;
    enabled: boolean;
    icon: 'lead' | 'trail';
  };
  const name = { lead: 'home', trail: 'close' } as const;
  const ASSIST = ['AssistChip', 'ElevatedAssistChip'];
  const FILTER = ['FilterChip', 'ElevatedFilterChip'];
  const rows: Row[] = [
    // ChipColors (assist): the two icons have their own parameters.
    {
      field: 'leadingIconContentColor',
      styles: ASSIST,
      selected: false,
      enabled: true,
      icon: 'lead',
    },
    {
      field: 'trailingIconContentColor',
      styles: ASSIST,
      selected: false,
      enabled: true,
      icon: 'trail',
    },
    {
      field: 'disabledLeadingIconContentColor',
      styles: ASSIST,
      selected: false,
      enabled: false,
      icon: 'lead',
    },
    {
      field: 'disabledTrailingIconContentColor',
      styles: ASSIST,
      selected: false,
      enabled: false,
      icon: 'trail',
    },
    // SelectableChipColors (filter): one iconColor for both icons, the selected and disabled ones per icon.
    { field: 'iconColor', styles: FILTER, selected: false, enabled: true, icon: 'lead' },
    { field: 'iconColor', styles: FILTER, selected: false, enabled: true, icon: 'trail' },
    {
      field: 'selectedLeadingIconColor',
      styles: [...FILTER, 'InputChip'],
      selected: true,
      enabled: true,
      icon: 'lead',
    },
    {
      field: 'selectedTrailingIconColor',
      styles: [...FILTER, 'InputChip'],
      selected: true,
      enabled: true,
      icon: 'trail',
    },
    {
      field: 'disabledLeadingIconColor',
      styles: [...FILTER, 'InputChip'],
      selected: false,
      enabled: false,
      icon: 'lead',
    },
    {
      field: 'disabledLeadingIconColor',
      styles: [...FILTER, 'InputChip'],
      selected: true,
      enabled: false,
      icon: 'lead',
    },
    {
      field: 'disabledTrailingIconColor',
      styles: [...FILTER, 'InputChip'],
      selected: false,
      enabled: false,
      icon: 'trail',
    },
    {
      field: 'disabledTrailingIconColor',
      styles: [...FILTER, 'InputChip'],
      selected: true,
      enabled: false,
      icon: 'trail',
    },
    // InputChipColors: the two icons have their own parameters.
    {
      field: 'leadingIconColor',
      styles: ['InputChip'],
      selected: false,
      enabled: true,
      icon: 'lead',
    },
    {
      field: 'trailingIconColor',
      styles: ['InputChip'],
      selected: false,
      enabled: true,
      icon: 'trail',
    },
    // SuggestionChip: a single icon.
    {
      field: 'iconContentColor',
      styles: ['SuggestionChip', 'ElevatedSuggestionChip'],
      selected: false,
      enabled: true,
      icon: 'lead',
    },
    {
      field: 'disabledIconContentColor',
      styles: ['SuggestionChip', 'ElevatedSuggestionChip'],
      selected: false,
      enabled: false,
      icon: 'lead',
    },
  ];
  const valuesOf = (style: string, row: Row, extra: Values = {}): Values => ({
    ...icons,
    composable: style,
    selected: row.selected ? 'true' : 'false',
    enabled: row.enabled ? 'true' : 'false',
    ...extra,
  });
  for (const row of rows)
    for (const style of row.styles)
      for (const mode of ['light', 'dark'] as const)
        it(`${row.field} colors the ${row.icon === 'lead' ? 'leading' : 'trailing'} icon of ${style}${row.selected ? ' selected' : ''}${row.enabled ? '' : ' disabled'} (${mode})`, () => {
          const root = draw(valuesOf(style, row, { [row.field]: 'error' }), mode).root;
          expect(iconColor(root, name[row.icon])).toBe(roleColor('error', mode));
          if (!row.enabled) expect(iconOpacity(root, name[row.icon])).toBe(1);
          // The other icon keeps its color when the field is for one icon only.
          const other = row.icon === 'lead' ? 'trail' : 'lead';
          const base = draw(valuesOf(style, row), mode).root;
          const sharedIcon = row.field === 'iconColor';
          const hasOther = !(other === 'trail' && style.includes('Suggestion'));
          if (!sharedIcon && hasOther)
            expect(iconColor(root, name[other])).toBe(iconColor(base, name[other]));
        });
  it('a field that does not belong to the style or the state changes nothing', () => {
    const none: [Values, string][] = [
      [
        { composable: 'FilterChip', leadingIconContentColor: 'error' },
        'filter has no leadingIconContentColor',
      ],
      [
        { composable: 'FilterChip', trailingIconContentColor: 'error' },
        'filter has no trailingIconContentColor',
      ],
      [
        { composable: 'InputChip', iconColor: 'error' },
        'input has leadingIconColor and trailingIconColor',
      ],
      [{ composable: 'AssistChip', iconColor: 'error' }, 'assist has no iconColor'],
      [
        { composable: 'AssistChip', leadingIconColor: 'error' },
        'assist has no leadingIconColor',
      ],
      [
        { composable: 'SuggestionChip', leadingIconContentColor: 'error' },
        'suggestion has iconContentColor',
      ],
      [
        { composable: 'SuggestionChip', iconColor: 'error' },
        'suggestion has no iconColor',
      ],
      [
        { composable: 'AssistChip', selected: 'true', selectedLeadingIconColor: 'error' },
        'assist is not selectable',
      ],
      [{ composable: 'FilterChip', selectedLeadingIconColor: 'error' }, 'unselected'],
      [
        { composable: 'FilterChip', selected: 'true', iconColor: 'error' },
        'selected uses the selected colors',
      ],
      [
        { composable: 'InputChip', selected: 'true', leadingIconColor: 'error' },
        'selected uses the selected colors',
      ],
      [
        { composable: 'AssistChip', disabledLeadingIconColor: 'error', enabled: 'false' },
        'assist uses disabledLeadingIconContentColor',
      ],
      [
        {
          composable: 'FilterChip',
          disabledLeadingIconContentColor: 'error',
          enabled: 'false',
        },
        'filter uses disabledLeadingIconColor',
      ],
      [
        {
          composable: 'SuggestionChip',
          disabledLeadingIconColor: 'error',
          enabled: 'false',
        },
        'suggestion uses disabledIconContentColor',
      ],
      [{ composable: 'AssistChip', disabledLeadingIconContentColor: 'error' }, 'enabled'],
      [{ composable: 'FilterChip', disabledLeadingIconColor: 'error' }, 'enabled'],
      [
        { composable: 'AssistChip', leadingIconContentColor: 'error', enabled: 'false' },
        'disabled uses the disabled colors',
      ],
      [
        { composable: 'FilterChip', iconColor: 'error', enabled: 'false' },
        'disabled uses the disabled colors',
      ],
      [
        { composable: 'SuggestionChip', iconContentColor: 'error', enabled: 'false' },
        'disabled uses the disabled colors',
      ],
    ];
    for (const [extra, why] of none) {
      const base = hash(
        draw({
          ...icons,
          ...extra,
          [Object.keys(extra).find((k) => k.toLowerCase().includes('icon'))!]: '',
        }).root,
      );
      expect(hash(draw({ ...icons, ...extra }).root), why).toBe(base);
    }
  });
  it('the suggestion has no trailing icon, so trailingIconContentColor draws nothing', () => {
    expect(
      named(
        draw({
          ...icons,
          composable: 'SuggestionChip',
          trailingIconContentColor: 'error',
        }).root,
        'close',
      ),
    ).toEqual([]);
  });
  it('the check of a selected filter without leadingIcon is its leading icon', () => {
    const root = draw({
      label: 'Chip',
      composable: 'FilterChip',
      selected: 'true',
      selectedLeadingIconColor: 'error',
    }).root;
    expect(iconColor(root, 'done')).toBe(tokens()['error']);
  });
  it('the disabled icon keeps 38% when its disabled field is empty', () => {
    const root = draw({ ...icons, composable: 'AssistChip', enabled: 'false' }).root;
    expect(iconOpacity(root, 'home')).toBe(Number(tokens()['state-disabled-content']));
    expect(iconColor(root, 'home')).toBe(tokens()['on-surface']);
  });
});

describe('chip elevation by state', () => {
  const field: Record<string, string> = {
    none: 'elevation',
    pressed: 'pressedElevation',
    focused: 'focusedElevation',
    hovered: 'hoveredElevation',
    dragged: 'draggedElevation',
  };
  const base: Values = { label: 'Chip' };
  for (const style of STYLES) {
    for (const [interaction, key] of Object.entries(field)) {
      for (const dp of [1, 3, 5, 8, 12]) {
        it(`${style} ${interaction}: ${key} ${dp} draws the level of ${dp} dp`, () => {
          const got = shadows(
            draw({ ...base, composable: style, interaction, [key]: dp }).root,
          );
          expect(onlyBlurs(got)).toEqual(onlyBlurs(levelOf(dp)));
        });
      }
      it(`${style} ${interaction}: ${key} 0 draws no shadow`, () => {
        expect(
          shadows(draw({ ...base, composable: style, interaction, [key]: 0 }).root),
        ).toEqual([]);
      });
    }
    for (const dp of [1, 3, 5, 8, 12])
      it(`${style} disabled: disabledElevation ${dp} draws the level of ${dp} dp`, () => {
        const got = shadows(
          draw({ ...base, composable: style, enabled: 'false', disabledElevation: dp })
            .root,
        );
        expect(onlyBlurs(got)).toEqual(onlyBlurs(levelOf(dp)));
      });
    it(`${style} disabled: disabledElevation 0 draws no shadow`, () => {
      expect(
        shadows(
          draw({ ...base, composable: style, enabled: 'false', disabledElevation: 0 })
            .root,
        ),
      ).toEqual([]);
    });
  }
  it('the level thresholds are the surface ones (0 to 2, 2 to 4, 4 to 7, 7 to 10, 10 or more)', () => {
    for (const dp of [0.5, 1.9, 2, 3.9, 4, 6.9, 7, 9.9, 10, 20])
      expect(
        onlyBlurs(shadows(draw({ ...base, elevation: dp }).root)),
        `${dp} dp`,
      ).toEqual(onlyBlurs(levelOf(dp)));
  });
  it('another state field does not apply: today stays', () => {
    const today = shadows(draw({ ...base, composable: 'ElevatedAssistChip' }).root);
    for (const key of [
      'pressedElevation',
      'focusedElevation',
      'hoveredElevation',
      'draggedElevation',
      'disabledElevation',
    ])
      expect(
        shadows(draw({ ...base, composable: 'ElevatedAssistChip', [key]: 12 }).root),
        key,
      ).toEqual(today);
    expect(
      shadows(
        draw({
          ...base,
          composable: 'ElevatedAssistChip',
          interaction: 'hovered',
          elevation: 12,
        }).root,
      ),
    ).toEqual(
      shadows(
        draw({ ...base, composable: 'ElevatedAssistChip', interaction: 'hovered' }).root,
      ),
    );
  });
  it('disabled ignores the interaction fields and an enabled chip ignores disabledElevation', () => {
    expect(
      shadows(
        draw({
          ...base,
          composable: 'AssistChip',
          enabled: 'false',
          interaction: 'hovered',
          hoveredElevation: 8,
        }).root,
      ),
    ).toEqual([]);
    expect(
      shadows(draw({ ...base, composable: 'AssistChip', disabledElevation: 8 }).root),
    ).toEqual([]);
  });
  it('a filled field replaces the built-in elevation of the style (elevated chip hovered, filled 8)', () => {
    expect(
      onlyBlurs(
        shadows(
          draw({
            ...base,
            composable: 'ElevatedAssistChip',
            interaction: 'hovered',
            hoveredElevation: 8,
          }).root,
        ),
      ),
    ).toEqual(onlyBlurs(levelOf(8)));
  });
  it('the shadow follows the shape', () => {
    const { root } = draw({ ...base, elevation: 3, shape: 'extraLarge' });
    const rects = all(root).filter(
      (n) => n.visible && n.type === 'rect' && /shadow/.test(n.name),
    );
    expect(rects.length).toBeGreaterThan(0);
    for (const r of rects) expect(radius(r)).toBe(Number(tokens()['corner-extra-large']));
  });
  it('the shadow comes in light and dark', () => {
    for (const mode of ['light', 'dark'] as const) {
      const got = shadows(draw({ ...base, elevation: 3 }, mode).root);
      expect(got.length).toBe(2);
    }
  });
});

describe('chip border', () => {
  const visible = (values: Values) =>
    first(draw({ label: 'Chip', ...values }).root, 'visible');
  const stroke = (values: Values) => strokeOf(visible(values));
  const colorOf = (s: ReturnType<typeof stroke>) =>
    s === undefined ? undefined : solid(s.paints);
  const drawn = (s: ReturnType<typeof stroke>) =>
    s !== undefined && s.width > 0 && colorOf(s) !== undefined;
  it('width replaces the 1 dp stroke of the unselected flat chips', () => {
    for (const style of ['AssistChip', 'FilterChip', 'InputChip', 'SuggestionChip']) {
      expect(stroke({ composable: style, borderWidth: 3 })?.width, style).toBe(3);
      expect(colorOf(stroke({ composable: style, borderWidth: 3 })), style).toBe(
        tokens()['outline-variant'],
      );
    }
  });
  it('width draws a border on the elevated and selected chips too, outline-variant by default', () => {
    for (const style of [
      'ElevatedAssistChip',
      'ElevatedFilterChip',
      'ElevatedSuggestionChip',
    ]) {
      expect(stroke({ composable: style, borderWidth: 2 })?.width, style).toBe(2);
      expect(colorOf(stroke({ composable: style, borderWidth: 2 })), style).toBe(
        tokens()['outline-variant'],
      );
    }
    for (const style of ['FilterChip', 'InputChip']) {
      expect(
        stroke({ composable: style, selected: 'true', borderWidth: 2 })?.width,
        style,
      ).toBe(2);
      expect(
        colorOf(stroke({ composable: style, selected: 'true', borderWidth: 2 })),
        style,
      ).toBe(tokens()['outline-variant']);
    }
  });
  it('color sets the border color', () => {
    expect(colorOf(stroke({ composable: 'AssistChip', borderColor: 'primary' }))).toBe(
      tokens()['primary'],
    );
    expect(
      colorOf(
        stroke({
          composable: 'ElevatedAssistChip',
          borderWidth: 2,
          borderColor: 'error',
        }),
      ),
    ).toBe(tokens()['error']);
    expect(
      colorOf(
        stroke({
          composable: 'InputChip',
          selected: 'true',
          borderWidth: 2,
          borderColor: 'tertiary',
        }),
      ),
    ).toBe(tokens()['tertiary']);
  });
  it('color wins over the focus color, and in dark mode follows the mode', () => {
    expect(
      colorOf(
        stroke({
          composable: 'AssistChip',
          interaction: 'focused',
          borderColor: 'error',
        }),
      ),
    ).toBe(tokens()['error']);
    const dark = first(
      draw({ label: 'Chip', composable: 'AssistChip', borderColor: 'primary' }, 'dark')
        .root,
      'visible',
    );
    expect(colorOf(strokeOf(dark))).toBe(tokens('dark')['primary']);
  });
  it('color alone does not draw a border where the style has none (it needs width, like the card)', () => {
    expect(
      drawn(stroke({ composable: 'ElevatedAssistChip', borderColor: 'error' })),
    ).toBe(false);
    expect(
      drawn(stroke({ composable: 'FilterChip', selected: 'true', borderColor: 'error' })),
    ).toBe(false);
  });
  it('width 0 draws no border', () => {
    expect(drawn(stroke({ composable: 'AssistChip', borderWidth: 0 }))).toBe(false);
  });
  it('the dragged shadow node keeps the border width and color', () => {
    const root = draw({
      label: 'Chip',
      composable: 'AssistChip',
      interaction: 'dragged',
      borderWidth: 4,
      borderColor: 'error',
    }).root;
    const rect = first(root, 'level 4 shadow');
    expect(strokeOf(rect)?.width).toBe(4);
    expect(colorOf(strokeOf(rect))).toBe(tokens()['error']);
  });
  it('the state shadow nodes keep the border width and color', () => {
    const root = draw({
      label: 'Chip',
      composable: 'AssistChip',
      elevation: 3,
      borderWidth: 4,
      borderColor: 'error',
    }).root;
    const rect = first(root, 'state shadow level 2');
    expect(strokeOf(rect)?.width).toBe(4);
    expect(colorOf(strokeOf(rect))).toBe(tokens()['error']);
  });
  it('width sizes the disabled outline too', () => {
    const root = draw({
      label: 'Chip',
      composable: 'AssistChip',
      enabled: 'false',
      borderWidth: 3,
    }).root;
    expect(strokeOf(first(root, 'disabled outline'))?.width).toBe(3);
    const elevated = draw({
      label: 'Chip',
      composable: 'ElevatedAssistChip',
      enabled: 'false',
      borderWidth: 3,
    }).root;
    expect(strokeOf(first(elevated, 'disabled outline'))?.width).toBe(3);
  });
  it('empty keeps today (flat 1 dp outline-variant, none on elevated and selected)', () => {
    expect(stroke({ composable: 'AssistChip' })?.width).toBe(1);
    expect(colorOf(stroke({ composable: 'AssistChip' }))).toBe(
      tokens()['outline-variant'],
    );
    expect(drawn(stroke({ composable: 'ElevatedAssistChip' }))).toBe(false);
    expect(drawn(stroke({ composable: 'FilterChip', selected: 'true' }))).toBe(false);
  });
});
