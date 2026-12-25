import { cpSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildR25Library, makeR25Root } from '../support/r25Libraries';
import { acceptAllAndApply, hashOf, propose, readProject } from './proposalSupport';
import {
  root,
  call,
  connection,
  validate,
  readJson,
  snapshot,
  count,
  decodeReply,
  probe,
  startR25Server,
  stopR25Server,
  type Doc,
  type ToolReply,
  type Issue,
} from './r25ScriptSupport';
import { SCHEMA_VERSION } from '../../src/model/types';
import { withoutFieldOnlyInCode } from '../support/fieldOnlyInCode';

// The NODE steps of the manual script R25 (docs/TESTING.md, R25.1 to R25.60; stage #4525, phase AT6): the
// ones that need only the shell (the libraries `r25Libraries.ts` builds the way the setup does), the MCP
// tools (called in process through a real server) and the files, with no app. The steps that read pixels
// of the app, or run the browser (R25.59 and R25.60, whose input is the page R25.59 measures), stay manual.

beforeAll(startR25Server, 60_000);

afterAll(stopR25Server);

describe('R25.1 to R25.2: the material3-compose test library (fiel.mjs)', () => {
  it('R25.1 — the library builds and validates', async () => {
    const dir = buildR25Library(root, 'm3-fiel');
    const { data, errors } = await validate('m3-fiel');
    expect(data['valid']).toBe(true);
    expect(errors).toEqual([]);
    expect(withoutFieldOnlyInCode(data['warnings'])).toEqual([]);
    expect(data['summary']).toMatchObject({ types: 62, components: 61 });
    const components = readdirSync(join(dir, 'components')).filter((f) =>
      f.endsWith('.json'),
    );
    expect(components).toHaveLength(61);
    for (const file of components) {
      // Version 27 (formatVersion 49): the components that use `fillMaxWidth` and the like are at formatVersion 5.
      // A4 of #5493: the navigation item components are at formatVersion 7.
      expect([4, 5, 6, 7, 8]).toContain(
        readJson(join(dir, 'components', file))['formatVersion'],
      );
    }
  });

  it('R25.2 — the previous version refuses the format 4 keys', async () => {
    buildR25Library(root, 'm3-fiel');
    const dir = buildR25Library(root, 'm3-fiel-v3');
    const before = snapshot(dir);
    const { data, errors } = await validate('m3-fiel-v3');
    expect(data['valid']).toBe(false);
    expect(errors).toHaveLength(15);
    expect(errors.every((e) => e.message === 'only allowed with formatVersion 4')).toBe(
      true,
    );
    expect(errors.map((e) => `${e.file} ${e.path}`).sort()).toEqual(
      [
        ['chip', 'template.children[1].runs'],
        ['chip', 'template.children[2].runs'],
        ['text', 'template.children[1].font.wrap'],
        ['text', 'template.children[1].font.ellipsis'],
        ['text', 'template.children[2].font.ellipsis'],
        ['text', 'template.children[2].font.maxLines'],
        ['divider', 'template.children[0].stroke.cap'],
        ['divider', 'template.children[1].stroke.cap'],
        ['divider', 'template.children[2].stroke.cap'],
        ['divider', 'template.children[3].stroke.join'],
        ['divider', 'template.children[4].stroke.join'],
        ['divider', 'template.children[5].stroke.join'],
        ['text-field', 'template.children[0].stroke.sides'],
        ['navigation-bar', 'template.children[0].distribute'],
        ['checkbox', 'template.children[0].maxWidth'],
      ]
        .map(([file, path]) => `components/${file}.json ${path}`)
        .sort(),
    );
    // card.json and list-item.json have no format 4 key.
    expect(errors.some((e) => /card\.json|list-item\.json/.test(e.file ?? ''))).toBe(
      false,
    );
    expect(withoutFieldOnlyInCode(data['warnings'])).toEqual([]);
    expect(snapshot(dir)).toEqual(before);
  });
});

describe('R25.22 to R25.23: tokens (CF5)', () => {
  it('R25.22 — the library with tokens builds and validates', async () => {
    const dir = buildR25Library(root, 'm3-tokens');
    const { data, errors } = await validate('m3-tokens');
    expect(data['valid']).toBe(true);
    expect(errors).toEqual([]);
    expect(withoutFieldOnlyInCode(data['warnings'])).toEqual([]);
    expect(data['summary']).toMatchObject({ types: 62, components: 61 });
    const spec = readJson(join(dir, 'material3-compose.spec.json'));
    expect(spec['formatVersion']).toBe(49);
    expect(spec['tokens'].modes).toEqual(['light', 'dark']);
    expect(spec['tokens'].values.primary).toMatchObject({
      light: '#6750A4',
      dark: '#D0BCFF',
    });
    expect(spec['tokens'].values['radius-md']).toBe(12);
    const card = readJson(join(dir, 'components/card.json'));
    expect(card['formatVersion']).toBe(4);
    expect(card['template'].fill).toEqual({ $token: 'primary' });
    const others = readdirSync(join(dir, 'components')).filter((f) => f !== 'card.json');
    expect(others).toHaveLength(60);
  });

  it('R25.23 — validation refuses a missing token, a wrong-type one and tokens in an old version', async () => {
    buildR25Library(root, 'm3-tokens-error');
    const bad = await validate('m3-tokens-error');
    expect(bad.data['valid']).toBe(false);
    expect(bad.errors).toHaveLength(2);
    expect(bad.errors.every((e) => e.file === 'components/card.json')).toBe(true);
    expect(bad.errors.map((e) => `${e.path}: ${e.message}`).sort()).toEqual(
      [
        'template.children[0].fill: the token "missing" does not exist in the specialization tokens',
        'template.children[1].cornerRadius: the token "primary" is a color, but a number is expected here',
      ].sort(),
    );
    expect(withoutFieldOnlyInCode(bad.data['warnings'] as unknown[])).toHaveLength(10);

    const dir = buildR25Library(root, 'm3-tokens-v14');
    const before = snapshot(dir);
    const old = await validate('m3-tokens-v14');
    expect(old.data['valid']).toBe(false);
    expect(old.errors.every((e) => e.file === 'material3-compose.spec.json')).toBe(true);
    const by = (version: number) =>
      count(old.errors, `only allowed with formatVersion ${version}`);
    // The list is capped at 100, so the `usage` errors (C1 of #5319, `formatVersion` 30) and the
    // 35 `icon` field errors (A3 of #5319, `formatVersion` 43) push the `icons` (15), `patterns` (32)
    // and most older errors out of the visible part.
    expect(by(15)).toBe(0);
    expect(by(17)).toBe(0);
    expect(by(18)).toBe(0);
    expect(by(21)).toBe(0);
    expect(by(23)).toBe(0);
    // F1 (#5529): the 34 (41 after F2, 42 after F3, 51 after F4, 63 after F5, 60 before B2 of #5564 renamed fields, 57 after; one less since D1 of #5608 draws `actionIconContentColor`) `codeOnly` fields of Material 3 are errors below `formatVersion` 24.
    expect(by(24)).toBe(63);
    expect(by(26)).toBe(0);
    expect(by(29)).toBe(0);
    expect(by(30)).toBe(0);
    expect(by(32)).toBe(0);
    // (the 63 `codeOnly` errors of F1 to F5 take 63 of the 100 places: 45 became 0)
    expect(by(43)).toBe(0);
    // The list is capped at 100: the rest are the `moreErrors`.
    expect(old.errors).toHaveLength(100);
    // 362 errors before D1 and C1, plus the 3 of D1, one `usage` error for each of the library's 50 types (C1 and C2)
    // the 71 of A3's `icon` fields and the 44 of A4's free colors (the `color` fields, the `null` values and the `{hex}` formats).
    expect(old.errors.length + (old.data['moreErrors'] as number)).toBe(
      // B4 (#5347): one more `usage` error (the Transition type) and one for its `arrows` look.
      // D3 (#5527): the library has no sheet (98 `signature` and 98 `ignore` keys fewer) and carries 60 `null`s (45).
      // F1 (#5529): the 34 (41 after F2, 42 after F3, 51 after F4, 63 after F5) `codeOnly` fields of Material 3 are errors below `formatVersion` 24.
      // A6 (#5565): 9 more for the `carousel-item` type and the sheet and carousel children.
      // D1 (#5608): one `codeOnly` field less (`actionIconContentColor` is drawn now).
      // C3 (#5570): the new code of the input types (params, values and formats) adds 19 version errors.
      // The pickers (input mode, field colors, `layoutType`) add 7 more.
      // Review: the outlined cases of the text fields `null` their 4 indicator params each, 8 more.
      // C4 (overlays): the slots, the `offset`/`caretShape` code and their `null`s add 9 more.
      // C4 (components): the `colors` code of the icon buttons and `arrangement` of the rail add 6 more.
      // MI7 (#5556): the `scrim` type adds 5 version errors.
      5 +
        6 +
        9 +
        8 +
        7 +
        19 +
        // C2 (#5569): net one version error more (the `false` code values of `autoSize` and `thumbContent`).
        1 +
        -1 +
        9 +
        362 +
        3 +
        50 +
        6 +
        71 +
        44 +
        4 +
        1 +
        1 -
        196 +
        60 +
        60 +
        1 +
        1 +
        64 +
        21 -
        3 +
        49 +
        39 +
        6, // B3 of #5566: 6 more (renamed keys and the top app bar action icons moved to slot children). A5 of #5493: the 4 new item types (usage, codeOnly, format 16 keys) add 39. A4 of #5493: the 5 new types add 49 errors (5 `usage`, 5 `codeOnly`, 39 of the new `icon`/color fields). C1 (#5619): the card `enabled` is no longer `codeOnly` (3 fewer), and its `true` value (43) is 1 more.  B2 (#5511): the button's `filled` case, 1 more (no sheet to absorb it); version 27: 64 more errors of the renamed fields and the 21 `field-to-marking` steps of the migration from 26; B2 (#5564): 3 fewer `codeOnly` errors (renamed or removed fields)
    );
    expect(snapshot(dir)).toEqual(before);
  });
});

describe('R25.37 to R25.39: icons (CF7)', () => {
  it('R25.37 — the library with icons builds and validates', async () => {
    const dir = buildR25Library(root, 'icones');
    const before = snapshot(dir);
    const { data, errors } = await validate('icones');
    expect(data['valid']).toBe(true);
    expect(errors).toEqual([]);
    expect(withoutFieldOnlyInCode(data['warnings'])).toEqual([]);
    expect(data['summary']).toMatchObject({ types: 1, components: 1 });
    expect(data['spec']).toMatchObject({ icons: 'icons/set.json' });
    expect(readJson(join(dir, 'icons/set.json'))['format']).toBe('mapping-icons');
    expect(snapshot(dir)).toEqual(before);
  });

  it('R25.38 — validation refuses a literal icon name outside the set', async () => {
    buildR25Library(root, 'icones-erro');
    const { data, errors } = await validate('icones-erro');
    expect(data['valid']).toBe(false);
    expect(errors).toEqual([
      expect.objectContaining({
        file: 'components/badge.json',
        path: 'template.children[0].name',
        message: 'the icon "nuvem" does not exist in the icon set (icons/set.json)',
      }),
    ]);
    const messages = ((data['warnings'] ?? []) as Issue[])
      .map((w) => w.message)
      .join('\n');
    expect(messages).toContain('unknown icon: nuvem');
    expect(
      readJson(join(buildR25Library(root, 'icones'), 'components/badge.json'))['template']
        .children[0].name,
    ).not.toBe('nuvem');
  });

  it('R25.39 — validation refuses a missing icons file and icons in an old version', async () => {
    buildR25Library(root, 'icones-sem');
    const missing = await validate('icones-sem');
    expect(missing.data['valid']).toBe(false);
    expect(missing.errors).toEqual([
      expect.objectContaining({
        file: 'icons.spec.json',
        path: 'icons',
        message: 'file not found: icons/set.json',
      }),
    ]);
    buildR25Library(root, 'icones-v14');
    const old = await validate('icones-v14');
    expect(old.data['valid']).toBe(false);
    expect(old.errors).toEqual([
      expect.objectContaining({
        file: 'icons.spec.json',
        path: 'icons',
        message: 'only allowed with formatVersion 15',
      }),
    ]);
    expect(existsSync(join(buildR25Library(root, 'icones'), 'icons/set.json'))).toBe(
      true,
    );
  });
});

describe('R25.43 to R25.44: screen, stroke.scale and structural (CF8)', () => {
  it('R25.43 — screen and stroke.scale validate in version 4 and refuse in version 3', async () => {
    buildR25Library(root, 'm3-tela');
    const ok = await validate('m3-tela');
    expect(ok.data['valid']).toBe(true);
    expect(ok.errors).toEqual([]);
    expect(withoutFieldOnlyInCode(ok.data['warnings'])).toEqual([]);
    buildR25Library(root, 'm3-tela-v3');
    const old = await validate('m3-tela-v3');
    expect(old.data['valid']).toBe(false);
    expect(old.errors).toHaveLength(46);
    expect(old.errors.every((e) => e.file === 'components/divider.json')).toBe(true);
    expect(
      old.errors.every((e) => e.message === 'only allowed with formatVersion 4'),
    ).toBe(true);
    const paths = old.errors.map((e) => e.path);
    expect(paths).toEqual(
      expect.arrayContaining([
        'screen',
        'template.children[0].stroke.scale',
        'template.children[0].layout.type',
        'template.children[0].children[1].fill.default',
      ]),
    );
    for (const i of [0, 1, 2]) {
      expect(paths).toContain(`template.children[0].children[${i}].width`);
      expect(paths).toContain(`template.children[0].children[${i}].height`);
    }
    expect(
      paths.filter((p) => p.startsWith('template.children[0].children[1].fill.cases.')),
    ).toHaveLength(36);
    // Two library builds and validations: under CI coverage it nears the project's 30 s.
  }, 90_000);

  it('R25.44 — the structural type in validation', async () => {
    const tela = buildR25Library(root, 'm3-tela');
    const beforeTela = snapshot(tela);
    buildR25Library(root, 'm3-tela-st');
    const st = await validate('m3-tela-st');
    expect(st.data['valid']).toBe(false);
    expect(st.errors).toEqual([
      expect.objectContaining({
        file: 'material3-compose.spec.json',
        path: 'layers[2].annotationTypes[27].structural',
        message: 'a structural type does not draw: it cannot have a component',
      }),
    ]);
    buildR25Library(root, 'm3-tela-st9');
    const old = await validate('m3-tela-st9');
    expect(old.data['valid']).toBe(false);
    expect(old.errors.every((e) => e.file === 'material3-compose.spec.json')).toBe(true);
    const by = (version: number) =>
      count(old.errors, `only allowed with formatVersion ${version}`);
    const at15 = old.errors.filter(
      (e) => e.message === 'only allowed with formatVersion 15',
    );
    // The cap of 100 pushes `icons` and `tokens` out of the visible part (the `usage` errors of C1
    // and the `icon` field errors of A3 come first).
    expect(at15.map((e) => e.path).sort()).toEqual(
      ['layers[2].annotationTypes[27].structural'].sort(),
    );
    expect(by(17)).toBe(0);
    expect(by(18)).toBe(0);
    expect(by(21)).toBe(0);
    expect(by(23)).toBe(0);
    expect(by(26)).toBe(0);
    // D1 (#5351): `design` and the `topics` of the two documents.
    expect(by(29)).toBe(0);
    expect(by(30)).toBe(0);
    expect(by(32)).toBe(0);
    // A3 (#5319): each `icon` field is also an error of its `imageVector` mapping (31) and of 43.
    // A4 (#5319): the `<key>Custom` color fields (31) and the `null` values of the free colors (43) come before them.
    expect(by(31)).toBe(36);
    // (the `codeOnly` errors of F1 to F5 take 63 of the 100 places: 43 became 0)
    expect(by(43)).toBe(0);
    // The cap of 100 hides the rest: every visible error is one of the listed versions.
    const known = [15, 17, 18, 21, 23, 24, 26, 29, 30, 31, 32, 41, 43].reduce(
      (sum, v) => sum + by(v),
      0,
    );
    expect(
      known +
        by(16) +
        old.errors.filter((e) =>
          e.message.includes('"imageVector" must be an enum field'),
        ).length,
    ).toBe(old.errors.length);
    // 363 errors before D1 and C1, plus the 3 of D1, one `usage` error for each of the library's 50 types (C1 and C2)
    // the 71 of A3's `icon` fields and the 44 of A4's free colors.
    expect(old.errors.length + (old.data['moreErrors'] as number)).toBe(
      // B4 (#5347): one more `usage` error (the Transition type) and one for its `arrows` look.
      // D3 (#5527): 196 sheet keys fewer and 60 `null`s (45).
      // F1 (#5529): the 34 (41 after F2, 42 after F3, 51 after F4, 63 after F5) `codeOnly` fields of Material 3 are errors below `formatVersion` 24.
      // A6 (#5565): 9 more for the `carousel-item` type and the sheet and carousel children.
      // D1 (#5608): one `codeOnly` field less (`actionIconContentColor` is drawn now).
      // C3 (#5570): the new code of the input types (params, values and formats) adds 19 version errors.
      // The pickers (input mode, field colors, `layoutType`) add 7 more.
      // Review: the outlined cases of the text fields `null` their 4 indicator params each, 8 more.
      // C4 (overlays): the slots, the `offset`/`caretShape` code and their `null`s add 9 more.
      // C4 (components): the `colors` code of the icon buttons and `arrangement` of the rail add 6 more.
      // MI7 (#5556): the `scrim` type adds 5 version errors.
      5 +
        6 +
        9 +
        8 +
        7 +
        19 +
        // C2 (#5569): net one version error more (the `false` code values of `autoSize` and `thumbContent`).
        1 +
        -1 +
        9 +
        363 +
        3 +
        50 +
        8 +
        71 +
        44 +
        4 +
        1 +
        1 -
        196 +
        60 +
        60 +
        1 +
        1 +
        64 +
        21 -
        3 +
        49 +
        39 +
        6, // B3 of #5566: 6 more (renamed keys and the top app bar action icons moved to slot children). A5 of #5493: the 4 new item types (usage, codeOnly, format 16 keys) add 39. A4 of #5493: the 5 new types add 49 errors (5 `usage`, 5 `codeOnly`, 39 of the new `icon`/color fields). C1 (#5619): the card `enabled` is no longer `codeOnly` (3 fewer), and its `true` value (43) is 1 more.  B2 (#5511): the button's `filled` case, 1 more (no sheet to absorb it); version 27: 64 more errors of the renamed fields and the 21 `field-to-marking` steps of the migration from 26; B2 (#5564): 3 fewer `codeOnly` errors (renamed or removed fields)
    );
    expect(snapshot(tela)).toEqual(beforeTela);
  });
});

describe('R25.49: the button library (CF9)', () => {
  it('R25.49 — the button with ring, shadow and text builds and validates', async () => {
    const dir = buildR25Library(root, 'm3-img');
    const { data, errors } = await validate('m3-img');
    expect(data['valid']).toBe(true);
    expect(errors).toEqual([]);
    expect(withoutFieldOnlyInCode(data['warnings'])).toEqual([]);
    const card = readJson(join(dir, 'components/card.json'));
    expect(card['formatVersion']).toBe(4);
    expect(card['template'].fill).toEqual({ $token: 'primary' });
    expect(card['template'].stroke).toMatchObject({ align: 'outside' });
    expect(card['template'].shadow).toBeDefined();
    const tokens = buildR25Library(root, 'm3-tokens');
    for (const file of readdirSync(join(tokens, 'components')).filter(
      (f) => f !== 'card.json',
    )) {
      expect(readFileSync(join(dir, 'components', file), 'utf8'), file).toBe(
        readFileSync(join(tokens, 'components', file), 'utf8'),
      );
    }
  });
});

describe('R25.58: the measured library (CF11)', () => {
  it('R25.58 — the measured library validates and the previous version refuses kind', async () => {
    buildR25Library(root, 'measured');
    const ok = await validate('measured');
    expect(ok.data['valid']).toBe(true);
    expect(ok.errors).toEqual([]);
    expect(withoutFieldOnlyInCode(ok.data['warnings'])).toEqual([]);
    expect(ok.data['summary']).toMatchObject({ types: 2, components: 2 });
    buildR25Library(root, 'measured-v14');
    const old = await validate('measured-v14');
    expect(old.data['valid']).toBe(false);
    expect(old.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: 'origins[0].kind',
          message: 'only allowed with formatVersion 15',
        }),
      ]),
    );
  });
});

/** A summary without the short code the created marking's name carries (`Card 2609f934`). */
const unCode = (summary: unknown): string[] =>
  (summary as string[]).map((line) => line.replace(/ [0-9a-f]{8}\b/g, ' <code>'));

const IGNORED_30x16 =
  "the `rect` gave only the position: its width and height (30×16) were ignored, the size of a materialized marking is its materialization's (160×48); none of its axes is resizable";

describe('R25.45: a rect is only a position (CF8)', () => {
  it('R25.45 — a 3 px rect is only a position, through the MCP', async () => {
    buildR25Library(root, 'm3-tela');
    const created = await call('create_project', { path: 'fiel-min', name: 'fiel-min' });
    expect(created.isError).toBe(false);
    const before = snapshot(join(root, 'fiel-min'));
    const marking = (x: number, width: number) => ({
      op: 'create_marking',
      container: 'Screens',
      annotation: { type: 'material3-compose/divider' },
      rect: { x, y: 10, width, height: 3 },
    });
    const reply = await call('plan_changes', {
      project: 'fiel-min',
      operations: [
        { op: 'apply_specialization', file: 'm3-tela' },
        {
          op: 'add_container',
          name: 'Screens',
          width: 200,
          height: 120,
          background: '#DDEEFF',
        },
        marking(10, 3),
        marking(30, 0),
      ],
    });
    expect(reply.isError).toBe(false);
    expect(reply.data['valid']).toBe(true);
    expect(reply.data['errors'] ?? []).toEqual([]);
    const summary = (reply.data['summary'] as string[]).join('\n');
    expect(summary).toContain('x 10, y 10, 190×1');
    expect(summary).toContain('x 30, y 10, 170×1');
    // The plan keeps a few of the library's warnings and sums up the rest in one `library-warning`: the visual
    // fields only the code uses (F1 of #5492) are not what this step checks.
    const warnings = withoutFieldOnlyInCode(
      reply.data['warnings'] as {
        code: string;
        op: number;
        message: string;
      }[],
    ).filter((w) => w.code !== 'library-warning');
    expect(warnings.filter((w) => w.code === 'ignored-argument')).toHaveLength(2);
    expect(warnings).toEqual([
      expect.objectContaining({
        code: 'ignored-argument',
        op: 2,
        message: expect.stringContaining('its width and height (3×3) were ignored'),
      }),
      expect.objectContaining({
        code: 'ignored-argument',
        op: 3,
        message: expect.stringContaining('its width and height (0×3) were ignored'),
      }),
    ]);
    expect(warnings[0]!.message).toContain(
      "materialization's (190×1); none of its axes is resizable",
    );
    expect(warnings[1]!.message).toContain(
      "materialization's (170×1); none of its axes is resizable",
    );
    expect(readJson(join(root, 'fiel-min/mapping.json'))['revision']).toBe(0);
    expect(snapshot(join(root, 'fiel-min'))).toEqual(before);
  });
});

// The `fiel-img` project of R25.50 (the app's step, built here through a proposal the way the app applies it).
let imgRef = '';

let screensRef = '';

let imgDir = '';

async function buildFielImg(): Promise<void> {
  buildR25Library(root, 'm3-img');
  expect(
    (await call('create_project', { path: 'fiel-img', name: 'fiel-img' })).isError,
  ).toBe(false);
  imgDir = join(root, 'fiel-img');
  const proposed = await propose(connection, 'fiel-img', [
    { op: 'apply_specialization', file: 'm3-img' },
    {
      op: 'add_container',
      name: 'Screens',
      width: 400,
      height: 240,
      background: '#FFFFFF',
    },
    {
      op: 'create_marking',
      container: 'Screens',
      rect: { x: 40, y: 40, width: 160, height: 48 },
      annotation: { type: 'material3-compose/card' },
    },
  ]);
  acceptAllAndApply(imgDir, proposed.proposal.id);
  // The app writes the package into `specs/`; the proposal carries it.
  cpSync(
    join(imgDir, 'proposals', proposed.proposal.id, 'specs'),
    join(imgDir, 'specs'),
    {
      recursive: true,
      force: false,
    },
  );
  const markings = await call('list_markings', { project: 'fiel-img' });
  imgRef = markings.data['markings'][0].ref as string;
  const project = await call('get_project', { project: 'fiel-img' });
  screensRef = project.data['containers'][0].ref as string;
}

describe('R25.51 to R25.57: the fiel-img project through the MCP (CF9, CF10)', () => {
  beforeAll(buildFielImg, 120_000);

  const plan = async (operations: unknown[], extra: Record<string, unknown> = {}) =>
    call('plan_changes', { project: 'fiel-img', operations, ...extra });
  const createCard = (rect: Doc) => ({
    op: 'create_marking',
    container: screensRef,
    rect,
    annotation: { type: 'material3-compose/card' },
  });
  /** The codes of `issues.new`, whose entries are `{ annotation, issues: [{ code, key }] }`. */
  const issueCodes = (reply: ToolReply): string[] =>
    ((reply.data['issues']?.new ?? []) as { issues: { code: string }[] }[]).flatMap((n) =>
      n.issues.map((i) => i.code),
    );
  /** `issues.new` without the annotation's reference (the one thing a repeated plan changes). */
  const issueItems = (reply: ToolReply) =>
    ((reply.data['issues']?.new ?? []) as Doc[]).map((item) => ({
      ...item,
      annotation: undefined,
    }));
  const proposalsOf = () => readdirSync(join(imgDir, 'proposals')).sort();
  const revisionOf = () => readJson(join(imgDir, 'mapping.json'))['revision'] as number;

  it('the fiel-img project built here matches what R25.50 leaves on disk', () => {
    const project = readProject(imgDir);
    expect(project.schemaVersion).toBe(SCHEMA_VERSION);
    expect(project.markings).toHaveLength(1);
    expect(project.markings[0]!.rect).toEqual({ x: 40, y: 40, width: 160, height: 48 });
    expect(imgRef).toMatch(/^mapping:\/\/fiel-img\/m\//);
    expect(screensRef).toMatch(/^mapping:\/\/fiel-img\/i\//);
  });

  it('R25.51 — render_marking draws the outside ring, the shadow and the real text', async () => {
    const hash = hashOf(join(imgDir, 'mapping.json'));
    const reply = await call('render_marking', {
      project: 'fiel-img',
      ref: imgRef,
      padding: 8,
      zoom: 1,
    });
    expect(reply.isError).toBe(false);
    expect(reply.data).toMatchObject({
      width: 176,
      height: 64,
      zoom: 1,
      background: 'image',
      drawings: 1,
      format: 'png',
    });
    const png = await decodeReply(reply);
    expect([png.width, png.height]).toEqual([176, 64]);
    for (const [u, v] of [
      [-4, 24],
      [80, -2],
      [80, 50],
    ] as const) {
      expect(probe(png, 8, 1, u, v).hex, `ring at ${u},${v}`).toBe('1B5E20');
    }
    expect(probe(png, 8, 1, 22, 24).hex).toBe('6750A4');
    const shadow = probe(png, 8, 1, 80, 54);
    expect(shadow.r).toBe(shadow.g);
    expect(shadow.g).toBe(shadow.b);
    expect(shadow.r).toBeGreaterThanOrEqual(0xb0);
    expect(shadow.r).toBeLessThanOrEqual(0xf0);
    // The label's white fraction in the 60 × 24 crop at (58, 20): letters, not bars (~0.38).
    let white = 0;
    for (let y = 20; y < 44; y++)
      for (let x = 58; x < 118; x++) {
        const i = (y * png.width + x) * 4;
        const d = [0, 1, 2].map((k) => 255 - png.data[i + k]!);
        if (Math.hypot(...d) <= 0.3 * 255) white++;
      }
    expect(white / (60 * 24)).toBeGreaterThanOrEqual(0.08);
    expect(white / (60 * 24)).toBeLessThanOrEqual(0.25);
    expect(hashOf(join(imgDir, 'mapping.json'))).toBe(hash);
  });

  it('R25.52 — drawingMode, zoom and background; a nonexistent mode', async () => {
    const hash = hashOf(join(imgDir, 'mapping.json'));
    const dark = await call('render_marking', {
      project: 'fiel-img',
      ref: imgRef,
      padding: 8,
      zoom: 2,
      drawingMode: 'dark',
    });
    expect(dark.data).toMatchObject({ width: 352, height: 128 });
    const r2 = await decodeReply(dark);
    expect(probe(r2, 16, 2, 22, 24).hex).toBe('D0BCFF');
    expect(probe(r2, 16, 2, -4, 24).hex).toBe('1B5E20');

    const none = await call('render_container', {
      project: 'fiel-img',
      ref: screensRef,
      zoom: 2,
      background: 'none',
    });
    expect(none.data['background']).toBe('none');
    const r3 = await decodeReply(none);
    expect([r3.width, r3.height]).toEqual([800, 480]);
    expect(probe(r3, 0, 2, 0, 0)).toMatchObject({ a: 0, r: 0, g: 0, b: 0 });
    expect(probe(r3, 0, 2, 62, 64).hex).toBe('6750A4');

    const image = await call('render_container', {
      project: 'fiel-img',
      ref: screensRef,
      zoom: 1,
    });
    expect(image.data['background']).toBe('image');
    const r4 = await decodeReply(image);
    expect([r4.width, r4.height]).toEqual([400, 240]);
    expect(probe(r4, 0, 1, 5, 5).hex).toBe('FFFFFF');

    const sepia = await call('render_marking', {
      project: 'fiel-img',
      ref: imgRef,
      padding: 8,
      zoom: 1,
      drawingMode: 'sepia',
    });
    expect(sepia.isError).toBe(true);
    expect(sepia.data['error']).toMatchObject({
      code: 'invalid-arguments',
      message: expect.stringContaining('sepia'),
      drawingAxes: { mode: ['light', 'dark'] },
    });
    expect(sepia.data['error']).not.toHaveProperty('details');
    expect(sepia.content.some((c) => c.type === 'image')).toBe(false);
    expect(hashOf(join(imgDir, 'mapping.json'))).toBe(hash);
  });

  it('R25.53 — get_marking_image of a container with no file equals render_container', async () => {
    const hash = hashOf(join(imgDir, 'mapping.json'));
    const crop = await call('get_marking_image', {
      project: 'fiel-img',
      ref: imgRef,
      mode: 'crop',
      padding: 0,
    });
    expect(crop.isError, JSON.stringify(crop.data)).toBe(false);
    expect(crop.data['drawing']).toBe('rendered');
    expect(String(crop.data['drawingNote'])).toMatch(/text/i);
    const gm = await decodeReply(crop);
    expect([gm.width, gm.height]).toEqual([160, 48]);
    const container = await decodeReply(
      await call('render_container', { project: 'fiel-img', ref: screensRef, zoom: 1 }),
    );
    let differing = 0;
    for (let y = 0; y < 48; y++)
      for (let x = 0; x < 160; x++) {
        const a = (y * gm.width + x) * 4;
        const b = ((y + 40) * container.width + x + 40) * 4;
        for (let k = 0; k < 4; k++)
          if (gm.data[a + k] !== container.data[b + k]) {
            differing++;
            break;
          }
      }
    expect(differing).toBe(0);
    expect(hashOf(join(imgDir, 'mapping.json'))).toBe(hash);
  });

  it('R25.54 — plan_changes and a rect that is not the size', async () => {
    const hash = hashOf(join(imgDir, 'mapping.json'));
    const revision = revisionOf();
    const proposals = proposalsOf();
    const cardRef = imgRef;
    const issuesOf = issueCodes;
    const warningsOf = (reply: ToolReply) =>
      (reply.data['warnings'] ?? []) as { code: string; message: string }[];

    const a = await plan([createCard({ x: 200, y: 150, width: 30, height: 16 })]);
    expect(a.data['valid']).toBe(true);
    expect(issuesOf(a)).not.toContain('component-overflow');
    expect(issuesOf(a)).toContain('required-empty');
    expect((a.data['summary'] as string[]).join('\n')).toContain('x 200, y 150, 160×48');
    expect(warningsOf(a)).toEqual([
      expect.objectContaining({ code: 'ignored-argument', message: IGNORED_30x16 }),
    ]);

    const b = await plan([createCard({ x: 200, y: 150, width: 160, height: 48 })]);
    expect(b.data['valid']).toBe(true);
    expect((b.data['summary'] as string[]).join('\n')).toContain('x 200, y 150, 160×48');
    expect(warningsOf(b)).toEqual([]);
    expect(issuesOf(b)).not.toContain('component-overflow');

    const c = await plan([{ op: 'update_marking', marking: cardRef, name: 'Renamed' }]);
    expect(c.data['valid']).toBe(true);
    expect(issuesOf(c)).not.toContain('component-overflow');
    expect(warningsOf(c)).toEqual([]);

    const d = await plan([
      {
        op: 'update_marking',
        marking: cardRef,
        rect: { x: 40, y: 40, width: 30, height: 16 },
      },
    ]);
    expect(d.data['valid']).toBe(true);
    expect((d.data['summary'] as string[]).join('\n')).toContain('x 40, y 40, 160×48');
    expect(warningsOf(d)).toEqual([
      expect.objectContaining({ code: 'ignored-argument', message: IGNORED_30x16 }),
    ]);
    expect(issuesOf(d)).not.toContain('component-overflow');

    const e = await plan([
      {
        op: 'update_marking',
        marking: cardRef,
        rect: { x: 60, y: 50, width: 160, height: 48 },
      },
    ]);
    expect(e.data['valid']).toBe(true);
    expect((e.data['summary'] as string[]).join('\n')).toContain('x 60, y 50, 160×48');
    expect(warningsOf(e)).toEqual([]);

    expect(revisionOf()).toBe(revision);
    expect(hashOf(join(imgDir, 'mapping.json'))).toBe(hash);
    expect(proposalsOf()).toEqual(proposals);
  });

  it('R25.55 — propose_changes returns the same items and writes the proposal', async () => {
    const hash = hashOf(join(imgDir, 'mapping.json'));
    const batch = [createCard({ x: 200, y: 150, width: 30, height: 16 })];
    const planned = await plan(batch);
    const reply = await call('propose_changes', {
      project: 'fiel-img',
      title: 'Prova',
      operations: batch,
    });
    expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
    expect(reply.data['valid']).toBe(true);
    const codes = issueCodes;
    expect(issueItems(reply)).toEqual(issueItems(planned));
    expect(codes(reply)).toContain('required-empty');
    expect(codes(reply)).not.toContain('component-overflow');
    expect(reply.data['warnings']).toEqual([
      expect.objectContaining({ code: 'ignored-argument', message: IGNORED_30x16 }),
    ]);
    expect(reply.data['proposal'].ref).toMatch(/^mapping:\/\/fiel-img\/p\//);
    expect(
      existsSync(join(imgDir, 'proposals', reply.data['proposal'].id, 'proposal.json')),
    ).toBe(true);
    expect(hashOf(join(imgDir, 'mapping.json'))).toBe(hash);
  });

  it('R25.56 — operationsFile applies a batch saved in a file', async () => {
    const hash = hashOf(join(imgDir, 'mapping.json'));
    const batch = [createCard({ x: 200, y: 150, width: 30, height: 16 })];
    writeFileSync(join(root, 'lote.json'), JSON.stringify(batch));
    const inline = await plan(batch);
    const relative = await plan([], {
      operations: undefined,
      operationsFile: 'lote.json',
    });
    const absolute = await plan([], {
      operations: undefined,
      operationsFile: join(root, 'lote.json'),
    });
    for (const reply of [relative, absolute]) {
      expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
      expect(reply.data['valid']).toBe(true);
      expect(unCode(reply.data['summary'])).toEqual(unCode(inline.data['summary']));
      expect(reply.data['changes']).toEqual(inline.data['changes']);
      expect(issueItems(reply)).toEqual(issueItems(inline));
    }
    expect(hashOf(join(imgDir, 'mapping.json'))).toBe(hash);
  });

  it('R25.57 — the operationsFile refusals', async () => {
    const hash = hashOf(join(imgDir, 'mapping.json'));
    const batch = [createCard({ x: 200, y: 150, width: 30, height: 16 })];
    writeFileSync(join(root, 'lote.json'), JSON.stringify(batch));
    const outside = join(makeR25Root(), 'lote-fora.json');
    writeFileSync(outside, JSON.stringify(batch));
    writeFileSync(join(root, 'quebrado.json'), '[{"op":"add_container",,}]');
    const run = (args: Record<string, unknown>) =>
      call('plan_changes', { project: 'fiel-img', ...args });

    const both = await run({ operations: batch, operationsFile: 'lote.json' });
    expect(both.isError).toBe(true);
    expect(both.data['error'].code).toBe('invalid-arguments');
    expect(both.data['error'].message).toMatch(
      /provide `operations` or `operationsFile`, not both/,
    );

    const out = await run({ operationsFile: outside });
    expect(out.isError).toBe(true);
    expect(out.data['error'].code).toBe('outside-roots');

    const broken = await run({ operationsFile: 'quebrado.json' });
    expect(broken.isError).toBe(true);
    expect(broken.data['error'].code).toBe('invalid-arguments');
    expect(broken.data['error'].message).toContain('quebrado.json');
    expect(broken.data['error'].message).toMatch(/position|line \d+ column \d+/);

    const neither = await run({});
    expect(neither.isError).toBe(true);
    expect(neither.data['error'].code).toBe('invalid-arguments');
    expect(hashOf(join(imgDir, 'mapping.json'))).toBe(hash);
  });
});

// AT7-BEGIN g1
// R25.61 to R25.66 (CF11, measured import) and R25.67, R25.69, R25.73 (FX2, FX3 and FX4 in the MCP's PNG).
