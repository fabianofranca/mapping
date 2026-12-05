// Icon pack operations (stage #4147, TS3, decisions 2 and 14): create, rename, add and remove icons, delete, the
// text of the pack files, reading the files back into the model and the `mapping.json` round trip. Every operation is
// pure: inputs are never mutated.
import { describe, expect, it } from 'vitest';
import {
  ModelError,
  addPackIcons,
  createIconPack,
  deleteIconPack,
  deserialize,
  iconPackFiles,
  referencedIconPackFiles,
  referencedIconPackFilesOf,
  removePackIcons,
  renameIconPack,
  requireIconPack,
  serialize,
  serializeIconPack,
  validateProject,
  withIconPacks,
  withPackIcons,
  type Project,
  type ProjectIconPack,
} from '../../src/model';
import {
  ICONS_FORMAT,
  ICONS_FORMAT_VERSION,
  type IconSet,
} from '../../src/model/components/icons';
import { emptyProject } from './fixtures';

function expectCode(fn: () => unknown, code: string): void {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(ModelError);
    expect((e as ModelError).code).toBe(code);
    return;
  }
  throw new Error(`expected the error ${code}`);
}

const square = { paths: [{ d: 'M0 0h24v24H0z' }] };

/** A valid `mapping-icons` set; `viewBox` and the icon names are chosen by the test. */
function set(
  names: readonly string[],
  viewBox: readonly [number, number] = [24, 24],
): IconSet {
  return {
    format: ICONS_FORMAT,
    formatVersion: ICONS_FORMAT_VERSION,
    viewBox,
    icons: Object.fromEntries(names.map((n) => [n, square])),
  } as unknown as IconSet;
}

const iconNames = (pack: ProjectIconPack): string[] =>
  Object.keys(pack.icons?.icons ?? {});

/** Frozen deep, so an operation that mutates its input throws. */
function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) freeze(v);
  }
  return value;
}

function withBrand(): Project {
  return createIconPack(emptyProject(), {
    id: 'brand',
    name: 'Brand',
    icons: set(['home', 'star']),
  });
}

describe('createIconPack', () => {
  it('adds the pack with the file icons/<id>.json, the trimmed name and the set', () => {
    const p = createIconPack(emptyProject(), {
      id: 'brand-2',
      name: '  Brand  ',
      icons: set(['home']),
    });
    expect(p.iconPacks).toHaveLength(1);
    const pack = p.iconPacks![0]!;
    expect(pack.id).toBe('brand-2');
    expect(pack.name).toBe('Brand');
    expect(pack.file).toBe('icons/brand-2.json');
    expect(iconNames(pack)).toEqual(['home']);
  });

  it('keeps the format header, writing it first, even when the input had none', () => {
    const bare = { viewBox: [24, 24], icons: { home: square } } as unknown as IconSet;
    const pack = createIconPack(emptyProject(), {
      id: 'brand',
      name: 'Brand',
      icons: bare,
    }).iconPacks![0]!;
    expect(pack.icons).toMatchObject({
      format: 'mapping-icons',
      formatVersion: ICONS_FORMAT_VERSION,
    });
    expect(Object.keys(pack.icons!).slice(0, 2)).toEqual(['format', 'formatVersion']);
  });

  it('keeps the formatVersion the input carries', () => {
    const old = { ...set(['home']), formatVersion: 2 } as unknown as IconSet;
    const pack = createIconPack(emptyProject(), {
      id: 'brand',
      name: 'Brand',
      icons: old,
    }).iconPacks![0]!;
    expect((pack.icons as unknown as { formatVersion: number }).formatVersion).toBe(2);
  });

  it('appends to the existing packs in order', () => {
    const p = createIconPack(withBrand(), {
      id: 'extra',
      name: 'Extra',
      icons: set(['a']),
    });
    expect(p.iconPacks!.map((k) => k.id)).toEqual(['brand', 'extra']);
  });

  it.each(['Brand', '-brand', 'brand_1', 'brand 1', '', 'marca\u00e7\u00e3o'])(
    'rejects the id %j with invalid-icon-pack',
    (id) => {
      expectCode(
        () => createIconPack(emptyProject(), { id, name: 'N', icons: set(['a']) }),
        'invalid-icon-pack',
      );
    },
  );

  it('rejects a duplicate id with duplicate-id', () => {
    expectCode(
      () =>
        createIconPack(withBrand(), { id: 'brand', name: 'Other', icons: set(['a']) }),
      'duplicate-id',
    );
  });

  it('rejects an empty name with icon-pack-name-empty', () => {
    expectCode(
      () => createIconPack(emptyProject(), { id: 'a', name: '   ', icons: set(['a']) }),
      'icon-pack-name-empty',
    );
  });

  it('rejects a name another pack has, ignoring case and accents', () => {
    const p = createIconPack(emptyProject(), {
      id: 'one',
      name: 'Cora\u00e7\u00e3o',
      icons: set(['a']),
    });
    for (const name of ['cora\u00e7\u00e3o', 'CORACAO', '  Coracao ']) {
      expectCode(
        () => createIconPack(p, { id: 'two', name, icons: set(['b']) }),
        'icon-pack-name-taken',
      );
    }
  });

  it.each([
    ['not an object', null],
    [
      'no icons',
      { format: ICONS_FORMAT, formatVersion: 4, viewBox: [24, 24], icons: {} },
    ],
    ['an invalid icon name', set(['Bad Name'])],
    ['an icon with no paths', { ...set(['a']), icons: { a: {} } }],
    ['no viewBox', { format: ICONS_FORMAT, formatVersion: 4, icons: { a: square } }],
  ])('rejects icons content with %s as invalid-icon-pack', (_label, icons) => {
    expectCode(
      () =>
        createIconPack(emptyProject(), {
          id: 'brand',
          name: 'Brand',
          icons: icons as unknown as IconSet,
        }),
      'invalid-icon-pack',
    );
  });

  it('does not mutate its inputs', () => {
    const base = freeze(emptyProject());
    const icons = freeze(set(['home']));
    const p = createIconPack(base, { id: 'brand', name: 'Brand', icons });
    expect(base.iconPacks).toBeUndefined();
    expect(p).not.toBe(base);
  });
});

describe('requireIconPack', () => {
  it('returns the pack', () => {
    expect(requireIconPack(withBrand(), 'brand').name).toBe('Brand');
  });

  it('fails with unknown-icon-pack for a missing id or a project with no packs', () => {
    expectCode(() => requireIconPack(withBrand(), 'nope'), 'unknown-icon-pack');
    expectCode(() => requireIconPack(emptyProject(), 'brand'), 'unknown-icon-pack');
  });
});

describe('withIconPacks', () => {
  it('replaces the list', () => {
    const pack: ProjectIconPack = {
      id: 'a',
      name: 'A',
      file: 'icons/a.json',
      icons: null,
    };
    expect(withIconPacks(emptyProject(), [pack]).iconPacks).toEqual([pack]);
  });

  it('leaves the key absent when the list is empty', () => {
    const p = withIconPacks(withBrand(), []);
    expect('iconPacks' in p).toBe(false);
  });
});

describe('renameIconPack', () => {
  it('renames with the trimmed name, keeping id, file and icons', () => {
    const before = withBrand();
    const p = renameIconPack(freeze(before), 'brand', '  Logos ');
    const pack = p.iconPacks![0]!;
    expect(pack).toMatchObject({ id: 'brand', name: 'Logos', file: 'icons/brand.json' });
    expect(pack.icons).toBe(before.iconPacks![0]!.icons);
    expect(before.iconPacks![0]!.name).toBe('Brand');
  });

  it('returns the same project object when the name does not change', () => {
    const p = withBrand();
    expect(renameIconPack(p, 'brand', 'Brand')).toBe(p);
    expect(renameIconPack(p, 'brand', '  Brand  ')).toBe(p);
  });

  it('allows changing only the case of its own name', () => {
    expect(renameIconPack(withBrand(), 'brand', 'BRAND').iconPacks![0]!.name).toBe(
      'BRAND',
    );
  });

  it('fails with unknown-icon-pack, icon-pack-name-empty and icon-pack-name-taken', () => {
    const p = createIconPack(withBrand(), {
      id: 'other',
      name: '\u00c9lan',
      icons: set(['a']),
    });
    expectCode(() => renameIconPack(p, 'nope', 'X'), 'unknown-icon-pack');
    expectCode(() => renameIconPack(p, 'brand', ' '), 'icon-pack-name-empty');
    expectCode(() => renameIconPack(p, 'brand', 'elan'), 'icon-pack-name-taken');
  });
});

describe('addPackIcons', () => {
  it('adds new icons and replaces one with the same name', () => {
    const before = withBrand();
    const replaced = {
      format: ICONS_FORMAT,
      formatVersion: 4,
      viewBox: [24, 24],
      icons: { star: { paths: [{ d: 'M1 1h2v2z' }] }, moon: square },
    } as unknown as IconSet;
    const p = addPackIcons(freeze(before), 'brand', freeze(replaced));
    const pack = p.iconPacks![0]!;
    expect(iconNames(pack).sort()).toEqual(['home', 'moon', 'star']);
    expect(pack.icons!.icons.star!.paths[0]!.d).toBe('M1 1h2v2z');
    expect(pack.icons!.icons.home).toBe(before.iconPacks![0]!.icons!.icons.home);
    expect(iconNames(before.iconPacks![0]!)).toEqual(['home', 'star']);
  });

  it('keeps the pack viewBox when the added set has the same one', () => {
    const p = addPackIcons(withBrand(), 'brand', set(['moon']));
    expect(p.iconPacks![0]!.icons!.viewBox).toEqual([24, 24]);
    expect(p.iconPacks![0]!.icons!.icons.moon!.viewBox).toBeUndefined();
  });

  it('carries the added set viewBox into its icons when it differs', () => {
    const own = { paths: [{ d: 'M0 0h8v8z' }], viewBox: [8, 8] } as const;
    const added = {
      ...set(['moon'], [16, 16]),
      icons: { moon: square, sun: own },
    } as unknown as IconSet;
    const pack = addPackIcons(withBrand(), 'brand', added).iconPacks![0]!;
    expect(pack.icons!.viewBox).toEqual([24, 24]);
    expect(pack.icons!.icons.moon!.viewBox).toEqual([16, 16]);
    // An icon that already has its own viewBox keeps it.
    expect(pack.icons!.icons.sun!.viewBox).toEqual([8, 8]);
    expect(pack.icons!.icons.home!.viewBox).toBeUndefined();
  });

  it('starts a pack whose file was missing from the added set', () => {
    const p = withIconPacks(emptyProject(), [
      { id: 'brand', name: 'Brand', file: 'icons/brand.json', icons: null },
    ]);
    const next = addPackIcons(p, 'brand', set(['moon'], [16, 16]));
    expect(iconNames(next.iconPacks![0]!)).toEqual(['moon']);
    expect(next.iconPacks![0]!.icons!.viewBox).toEqual([16, 16]);
  });

  it('rejects an invalid added set and an unknown pack', () => {
    expectCode(
      () => addPackIcons(withBrand(), 'brand', set(['Bad Name'])),
      'invalid-icon-pack',
    );
    expectCode(
      () =>
        addPackIcons(withBrand(), 'brand', {
          viewBox: [24, 24],
          icons: {},
        } as unknown as IconSet),
      'invalid-icon-pack',
    );
    expectCode(() => addPackIcons(withBrand(), 'nope', set(['a'])), 'unknown-icon-pack');
  });

  it('leaves the project unchanged when it fails', () => {
    const p = freeze(withBrand());
    expect(() => addPackIcons(p, 'brand', set(['Bad Name']))).toThrow();
    expect(iconNames(p.iconPacks![0]!)).toEqual(['home', 'star']);
  });
});

describe('removePackIcons', () => {
  it('removes the named icons only', () => {
    const before = withBrand();
    const p = removePackIcons(freeze(before), 'brand', ['star']);
    expect(iconNames(p.iconPacks![0]!)).toEqual(['home']);
    expect(iconNames(before.iconPacks![0]!)).toEqual(['home', 'star']);
    expect(p.iconPacks![0]!.icons).toMatchObject({ format: 'mapping-icons' });
  });

  it('returns the same project for no names', () => {
    const p = withBrand();
    expect(removePackIcons(p, 'brand', [])).toBe(p);
  });

  it('fails with unknown-pack-icon for a name the pack does not have', () => {
    expectCode(
      () => removePackIcons(withBrand(), 'brand', ['nope']),
      'unknown-pack-icon',
    );
    expectCode(
      () => removePackIcons(withBrand(), 'brand', ['home', 'nope']),
      'unknown-pack-icon',
    );
  });

  it('does not treat inherited object keys as icons', () => {
    expectCode(
      () => removePackIcons(withBrand(), 'brand', ['toString']),
      'unknown-pack-icon',
    );
  });

  it('fails with invalid-icon-pack when it would leave the pack with no icon', () => {
    expectCode(
      () => removePackIcons(withBrand(), 'brand', ['home', 'star']),
      'invalid-icon-pack',
    );
  });

  it('fails with unknown-icon-pack', () => {
    expectCode(() => removePackIcons(withBrand(), 'nope', ['home']), 'unknown-icon-pack');
  });
});

describe('deleteIconPack', () => {
  it('removes the pack and keeps the others', () => {
    const two = createIconPack(withBrand(), {
      id: 'two',
      name: 'Two',
      icons: set(['a']),
    });
    const p = deleteIconPack(freeze(two), 'brand');
    expect(p.iconPacks!.map((k) => k.id)).toEqual(['two']);
    expect(two.iconPacks).toHaveLength(2);
  });

  it('drops the iconPacks key when the list empties', () => {
    const p = deleteIconPack(withBrand(), 'brand');
    expect('iconPacks' in p).toBe(false);
  });

  it('fails with unknown-icon-pack', () => {
    expectCode(() => deleteIconPack(withBrand(), 'nope'), 'unknown-icon-pack');
    expectCode(() => deleteIconPack(emptyProject(), 'brand'), 'unknown-icon-pack');
  });
});

describe('serializeIconPack and iconPackFiles', () => {
  it('writes 2-space JSON with a final line break that parses back to the set', () => {
    const icons = set(['home']);
    const text = serializeIconPack(icons);
    expect(text.endsWith('}\n')).toBe(true);
    expect(text).toContain('\n  "formatVersion"');
    expect(JSON.parse(text)).toEqual(icons);
  });

  it('maps each pack file to the text of its set', () => {
    const p = createIconPack(withBrand(), { id: 'two', name: 'Two', icons: set(['a']) });
    const files = iconPackFiles(p);
    expect([...files.keys()]).toEqual(['icons/brand.json', 'icons/two.json']);
    expect(files.get('icons/brand.json')).toBe(
      serializeIconPack(p.iconPacks![0]!.icons!),
    );
  });

  it('skips a pack with no content and a project with no packs', () => {
    const p = withIconPacks(withBrand(), [
      ...withBrand().iconPacks!,
      { id: 'gone', name: 'Gone', file: 'icons/gone.json', icons: null },
    ]);
    expect([...iconPackFiles(p).keys()]).toEqual(['icons/brand.json']);
    expect(iconPackFiles(emptyProject()).size).toBe(0);
  });
});

describe('referencedIconPackFiles', () => {
  it('lists the files the iconPacks cite', () => {
    const text = JSON.stringify({
      iconPacks: [{ id: 'a', name: 'A', file: 'icons/a.json' }, { file: 'icons/b.json' }],
    });
    expect(referencedIconPackFiles(text)).toEqual(['icons/a.json', 'icons/b.json']);
  });

  it('is empty for invalid JSON, no iconPacks or a wrong shape', () => {
    expect(referencedIconPackFiles('{ not json')).toEqual([]);
    expect(referencedIconPackFiles('{}')).toEqual([]);
    expect(referencedIconPackFiles('[]')).toEqual([]);
    expect(referencedIconPackFiles('null')).toEqual([]);
    expect(referencedIconPackFiles('{"iconPacks": {"file": "icons/a.json"}}')).toEqual(
      [],
    );
  });

  it('ignores a pack whose file is not text, and non-object entries', () => {
    const raw = {
      iconPacks: [{ file: 3 }, null, 'icons/a.json', { file: 'icons/c.json' }],
    };
    expect(referencedIconPackFilesOf(raw)).toEqual(['icons/c.json']);
  });
});

describe('withPackIcons', () => {
  const refs: ProjectIconPack[] = [
    { id: 'brand', name: 'Brand', file: 'icons/brand.json', icons: null },
  ];
  const base = (): Project => withIconPacks(emptyProject(), refs);

  it('returns the same project when it has no packs', () => {
    const p = emptyProject();
    expect(withPackIcons(p, new Map())).toBe(p);
  });

  it('fills the icons of a valid file', () => {
    const texts = new Map([
      ['icons/brand.json', serializeIconPack(set(['home', 'star']))],
    ]);
    const problems: string[] = [];
    const p = withPackIcons(base(), texts, (pack, reason) =>
      problems.push(`${pack.id}:${reason}`),
    );
    expect(iconNames(p.iconPacks![0]!)).toEqual(['home', 'star']);
    expect(problems).toEqual([]);
  });

  it('leaves icons null and reports a missing file', () => {
    const problems: [string, string][] = [];
    const p = withPackIcons(base(), new Map(), (pack, reason) =>
      problems.push([pack.id, reason]),
    );
    expect(p.iconPacks![0]!.icons).toBeNull();
    expect(problems).toEqual([['brand', 'missing']]);
  });

  it('leaves icons null and reports a file that is not JSON', () => {
    const problems: [string, string][] = [];
    const p = withPackIcons(
      base(),
      new Map([['icons/brand.json', '{ nope']]),
      (pack, reason) => problems.push([pack.id, reason]),
    );
    expect(p.iconPacks![0]!.icons).toBeNull();
    expect(problems).toHaveLength(1);
    expect(problems[0]![0]).toBe('brand');
    expect(problems[0]![1]).not.toBe('missing');
  });

  it('leaves icons null and reports a file that is not a valid mapping-icons file', () => {
    const problems: [string, string][] = [];
    const text = JSON.stringify({ format: 'mapping-icons', formatVersion: 4, icons: {} });
    const p = withPackIcons(
      base(),
      new Map([['icons/brand.json', text]]),
      (pack, reason) => problems.push([pack.id, reason]),
    );
    expect(p.iconPacks![0]!.icons).toBeNull();
    expect(problems).toHaveLength(1);
  });

  it('works without an onProblem callback and drops stale icons of a failing pack', () => {
    const filled = withBrand();
    const p = withPackIcons(filled, new Map());
    expect(p.iconPacks![0]!.icons).toBeNull();
    expect(filled.iconPacks![0]!.icons).not.toBeNull();
  });

  it('handles each pack on its own', () => {
    const two = withIconPacks(emptyProject(), [
      ...refs,
      { id: 'other', name: 'Other', file: 'icons/other.json', icons: null },
    ]);
    const p = withPackIcons(
      two,
      new Map([['icons/other.json', serializeIconPack(set(['a']))]]),
    );
    expect(p.iconPacks!.map((k) => k.icons !== null)).toEqual([false, true]);
  });
});

describe('mapping.json round trip', () => {
  it('writes only id, name and file, and reads the packs back with icons null', () => {
    const p = withBrand();
    const text = serialize(p);
    const json = JSON.parse(text) as { iconPacks: Record<string, unknown>[] };
    expect(json.iconPacks).toEqual([
      { id: 'brand', name: 'Brand', file: 'icons/brand.json' },
    ]);
    const back = deserialize(text);
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.project.iconPacks).toEqual([
      { id: 'brand', name: 'Brand', file: 'icons/brand.json', icons: null },
    ]);
    // The files are the loader's job: filling them from the text of each file restores the pack.
    const filled = withPackIcons(back.project, iconPackFiles(p));
    expect(filled.iconPacks).toEqual(p.iconPacks);
    expect(serialize(back.project)).toBe(text);
  });

  it('has no iconPacks key once every pack is deleted', () => {
    const text = serialize(deleteIconPack(withBrand(), 'brand'));
    expect(text).not.toContain('iconPacks');
  });

  it('passes validateProject with created packs', () => {
    const p = createIconPack(withBrand(), { id: 'two', name: 'Two', icons: set(['a']) });
    expect(validateProject(p)).toEqual([]);
  });

  it('validateProject reports a pack with a wrong file or a duplicate name', () => {
    const p = withIconPacks(emptyProject(), [
      { id: 'a', name: 'Same', file: 'icons/other.json', icons: null },
      { id: 'b', name: 'same', file: 'icons/b.json', icons: null },
    ]);
    const codes = validateProject(p).map((i) => i.code);
    expect(codes).toContain('icon-pack-file');
    expect(codes).toContain('icon-pack-duplicate-name');
  });
});
