import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildR25Library } from '../support/r25Libraries';
import {
  root,
  call,
  readJson,
  snapshot,
  decodeReply,
  probe,
  g6Build,
  g6bRead,
  g6bOthers,
  startR25Server,
  stopR25Server,
  type Doc,
  type Issue,
} from './r25ScriptSupport';
import { withoutFieldOnlyInCode } from '../support/fieldOnlyInCode';

// R25.121 to R25.124 of the manual script R25 as tests: VL1.
// Split from r25Script.test.ts (stage #4717); the shared helpers live in r25ScriptSupport.ts.

beforeAll(startR25Server, 60_000);

afterAll(stopR25Server);

describe('R25.124: the variables in the MCP PNG (VL1)', () => {
  it('R25.124 — the variables in the MCPs PNG', async () => {
    buildR25Library(root, 'm3-let');
    const { dir } = await g6Build('fiel-let', 'm3-let', [
      {
        op: 'add_container',
        name: 'Screens',
        width: 340,
        height: 160,
        background: '#FFFFFF',
      },
      {
        op: 'create_marking',
        container: 'Screens',
        rect: { x: 20, y: 20, width: 300, height: 120 },
        annotation: { type: 'material3-compose/card' },
      },
    ]);
    const before = snapshot(dir);
    const listed = await call('list_markings', { project: 'fiel-let' });
    expect(listed.data['markings']).toHaveLength(1);
    const ref = listed.data['markings'][0].ref as string;
    const reply = await call('render_marking', {
      project: 'fiel-let',
      ref,
      padding: 0,
      zoom: 1,
    });
    expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
    expect(reply.data).toMatchObject({ width: 300, height: 120 });
    const png = await decodeReply(reply);
    expect([png.width, png.height]).toEqual([300, 120]);
    const at = (u: number, v: number) => probe(png, 0, 1, u, v).hex;
    expect(at(30, 30)).toBe('D32F2F'); // row 0
    expect(at(60, 30)).toBe('D32F2F'); // row 1
    expect(at(90, 30)).toBe('1976D2'); // row 2
    expect(at(120, 30)).toBe('1976D2'); // row 3
    expect(at(45, 30)).toBe('FFFFFF'); // the gap of 10
    expect(at(200, 40)).toBe('2E7D32'); // the inner frame's tone hides the root's
    expect(at(260, 40)).toBe('FF9800'); // the outer rectangle sees the root's tone
    expect(at(100, 105)).toBe('6A1B9A'); // the bar
    expect(at(160, 105)).toBe('FFFFFF'); // the bar ends at half of 300
    expect(snapshot(dir)).toEqual(before);
  });
});

describe('R25.121 and R25.122: the library with variables and its errors (VL1)', () => {
  it('R25.121 — build and validate the library with variables', async () => {
    const tokens = buildR25Library(root, 'm3-tokens');
    const dir = buildR25Library(root, 'm3-let');
    const reply = await call('validate_library', { path: 'm3-let' });
    expect(reply.isError, JSON.stringify(reply.data)).toBe(false);
    // Response: valid, no error, no warning, level 3 (the `light` and `dark` modes)
    expect(reply.data['valid']).toBe(true);
    expect(reply.data['errors']).toEqual([]);
    expect(withoutFieldOnlyInCode(reply.data['warnings'])).toEqual([]);
    expect(reply.data['summary']).toMatchObject({ level: 3, types: 51, components: 50 });
    const spec = readJson(join(dir, 'material3-compose.spec.json'));
    expect(spec['tokens'].modes).toEqual(['light', 'dark']);
    // get_component brings the file as it is
    const got = await call('get_component', {
      path: 'm3-let',
      type: 'card',
      include: ['component'],
    });
    expect(got.isError, JSON.stringify(got.data)).toBe(false);
    const component = got.data['component'] as Doc;
    const template = component['template'] as Doc;
    expect(Object.keys(template['let'])).toEqual(['gap', 'tone', 'dot', 'half']);
    const text = JSON.stringify(component);
    for (const name of ['gap', 'dot', 'half', 'tone', 'side'])
      expect(text).toContain(`{"$var":"${name}"}`);
    expect(text).not.toContain('"#FF9800"}'); // the value is not substituted at read time
    // Disk
    const card = g6bRead(dir, 'card.json');
    expect(card['formatVersion']).toBe(4);
    expect(Object.keys(card['template'].let)).toEqual(['gap', 'tone', 'dot', 'half']);
    expect(card['template'].children[1].let).toEqual({ tone: '#2E7D32' });
    expect(card['template'].children[0].children[0].template.let).toEqual({ side: 20 });
    expect(Object.keys(card['template'].let)).toContain('tone');
    expect(g6bOthers(dir, 'card.json')).toEqual(g6bOthers(tokens, 'card.json'));
    expect(Object.keys(g6bOthers(dir, 'card.json'))).toHaveLength(49);
  });

  it('R25.122 — the variable errors, with name and path', async () => {
    buildR25Library(root, 'm3-let');
    const letDir = join(root, 'm3-let');
    const before = snapshot(letDir);
    const cases = {
      undefined: [['template.children[0].children[0].gap', 'undefined variable: space']],
      cycle: [['template.let.a', 'variable cycle: a → b → a']],
      type: [
        ['template.children[0].children[0].gap.$var(gap).$mul[0]', 'must be a number'],
      ],
      name: [['template.let.Gap', 'expected a variable name ([a-z][a-zA-Z0-9]*)']],
    } as const;
    for (const [kind, expected] of Object.entries(cases)) {
      buildR25Library(root, `m3-let-${kind}` as 'm3-let-undefined');
      const reply = await call('validate_library', { path: `m3-let-${kind}` });
      expect(reply.isError, kind).toBe(false);
      expect(reply.data['valid'], kind).toBe(false);
      expect(reply.data['errors'], kind).toEqual(
        expected.map(([path, message]) => ({
          file: 'components/card.json',
          path,
          message,
          severity: 'error',
        })),
      );
    }
    // v3: every error is the formatVersion one, 16 in total, with the listed paths
    buildR25Library(root, 'm3-let-v3');
    const v3 = await call('validate_library', { path: 'm3-let-v3' });
    expect(v3.data['valid']).toBe(false);
    const errors = v3.data['errors'] as Issue[];
    expect(errors).toHaveLength(16);
    for (const e of errors) {
      expect(e.message).toBe('only allowed with formatVersion 4');
      expect(e.file).toBe('components/card.json');
    }
    const paths = errors.map((e) => e.path);
    for (const path of [
      'template.let',
      'template.children[0].children[0].template.let',
      'template.children[1].let',
      'template.children[0].children[0].gap',
    ])
      expect(paths).toContain(path);
    // m3-let does not change, and is still valid
    expect(snapshot(letDir)).toEqual(before);
    const again = await call('validate_library', { path: 'm3-let' });
    expect(again.data['valid']).toBe(true);
    expect(again.data['errors']).toEqual([]);
    // Seven validations of a 50-component library: slow on a loaded CI shard.
  }, 120_000);
});
