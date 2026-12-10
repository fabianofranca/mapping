import { describe, expect, it } from 'vitest';
import {
  MARKING_SCOPE_VERSION,
  approximateMeasurer,
  formatCheckIssues,
  reportWithFormatChecks,
  type Spec,
} from '../../src/model';
import type { LibraryReport } from '../../src/model/library';
import {
  FORMAT_LIB_SPEC_FILE,
  NOTES,
  NOTES_EXAMPLE,
  NOTES_PLUGIN,
  behaviorsOf,
  fail,
  notesParse,
  notesSpecOf,
  ok,
  runnerOf,
  type Behavior,
} from '../support/notesFormat';

// The format checks of the model (stage #2035, AF5): levels 2 and 3 of the formats with an injected
// runner. The fake runner stands in for the plugin of `tests/fixtures/format-library/` (the `notes`
// format, a line per item); the same cases run against QuickJS in `tests/mcp/formatPlugins.test.ts`.

const FILES: Record<string, string> = {
  [NOTES_PLUGIN]: 'NOTES',
  'examples/notes.txt': NOTES_EXAMPLE,
};
const specOf = notesSpecOf;
const PLUGIN = NOTES_PLUGIN;

function reader(files: Record<string, string>) {
  return (path: string): Promise<string | null> => Promise.resolve(files[path] ?? null);
}

async function issuesOf(options: {
  behavior?: Behavior;
  files?: Record<string, string>;
  spec?: Spec;
  level?: 2 | 3;
}) {
  const files = options.files ?? FILES;
  return formatCheckIssues(
    { spec: options.spec ?? specOf(), specPath: FORMAT_LIB_SPEC_FILE },
    reader(files),
    options.level ?? 3,
    {
      run: runnerOf({ ...behaviorsOf(files), NOTES: options.behavior ?? NOTES }),
      measure: approximateMeasurer,
    },
  );
}

describe('formatCheckIssues', () => {
  it('a valid format runs its example in both directions and gives no problem', async () => {
    expect(await issuesOf({})).toEqual([]);
  });

  it('a package with no format has nothing to check', async () => {
    const spec = specOf((s) => {
      delete s['fileFormats'];
    });
    expect(await issuesOf({ spec })).toEqual([]);
  });

  it('a plugin that fails while loading is an error at fileFormats[0], also at level 2', async () => {
    const files = { ...FILES, [PLUGIN]: 'THROWS-ON-LOAD' };
    const issues = await issuesOf({ files, level: 2 });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      file: 'format-library.spec.json',
      path: 'fileFormats[0]',
      severity: 'error',
    });
    expect(issues[0]!.message).toMatch(/boom/);
  });

  it('a plugin that loads without functions defines neither generate nor parse', async () => {
    const issues = await issuesOf({ files: { ...FILES, [PLUGIN]: 'EMPTY' }, level: 2 });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ path: 'fileFormats[0]' });
    expect(issues[0]!.message).toBe(
      'the plugin plugins/notes.js defines neither generate nor parse',
    );
  });

  it('an example that does not round-trip cites the first differing line, and level 2 does not run it', async () => {
    const files = { ...FILES, 'examples/notes.txt': 'Alpha\n\n  color=red\nBeta\n' };
    const issues = await issuesOf({ files });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      file: 'format-library.spec.json',
      path: 'fileFormats[0].examples[0]',
      severity: 'error',
    });
    expect(issues[0]!.message).toMatch(
      /^example "basic": it does not round-trip: line 2/,
    );
    expect(await issuesOf({ files, level: 2 })).toEqual([]);
  });

  it('a function that throws makes the example fail with the failure code and message', async () => {
    const throwing: Behavior = (fn) =>
      fn === 'generate' ? fail('Error: nope') : ok({ operations: [] });
    const issues = await issuesOf({ behavior: throwing });
    expect(issues[0]).toMatchObject({ path: 'fileFormats[0].examples[0]' });
    expect(issues[0]!.message).toMatch(/nope/);
  });

  it('a parse-only format only has to apply its example; an operation the model refuses fails it', async () => {
    const parseOnly: Behavior = (fn, args) =>
      fn === 'parse'
        ? ok(notesParse(args[0] as string))
        : fail('the plugin does not define generate');
    expect(await issuesOf({ behavior: parseOnly })).toEqual([]);

    const refused: Behavior = (fn) =>
      fn === 'parse'
        ? ok({
            operations: [
              {
                op: 'create_marking',
                container: '$missing',
                rect: { x: 0, y: 0, width: 10, height: 10 },
              },
            ],
          })
        : fail('the plugin does not define generate');
    const issues = await issuesOf({ behavior: refused });
    expect(issues).toHaveLength(1);
    expect(issues[0]!.path).toBe('fileFormats[0].examples[0]');
    expect(issues[0]!.message).toMatch(/^example "basic": parse: /);
  });

  it('a generate-only format compares generate(input) with the file, and needs `input`', async () => {
    const generateOnly: Behavior = (fn) =>
      fn === 'generate'
        ? ok('Alpha\n  color=red\n  size=2\nBeta\n')
        : fail('the plugin does not define parse');
    const spec = specOf((s) => {
      (s['fileFormats'] as { examples: unknown[] }[])[0]!.examples = [
        { name: 'one', input: 'examples/input.json', file: 'examples/notes.txt' },
      ];
    });
    const files = { ...FILES, 'examples/input.json': '{}' };
    expect(await issuesOf({ behavior: generateOnly, spec, files })).toEqual([]);

    const noInput = await issuesOf({ behavior: generateOnly });
    expect(noInput[0]!.message).toMatch(/only generates needs `input`/);
  });

  it('a plugin that goes past the time limit is run once, not once per function (R44.4: about 6 s, not 10)', async () => {
    const calls: string[] = [];
    const timesOut: Behavior = (fn) => {
      calls.push(fn);
      return {
        ok: false,
        failure: { code: 'plugin-timeout', message: 'went past the time limit of 5 s' },
      };
    };
    const issues = await issuesOf({ behavior: timesOut, level: 2 });
    expect(calls).toEqual(['generate']);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.message).toMatch(/plugin-timeout/);
    expect(issues[0]!.message).toMatch(/time limit of 5 s/);
  });

  it('a plugin that throws gives the plugin path and line:column (R44.6, as the MCP server words it)', async () => {
    const throwing: Behavior = () => ({
      ok: false,
      failure: { code: 'plugin-failed', message: 'Error: boom', line: 1, column: 100 },
    });
    const issues = await issuesOf({ behavior: throwing });
    expect(issues[0]!.message).toMatch(/plugin-failed/);
    expect(issues[0]!.message).toMatch(/Error: boom/);
    expect(issues[0]!.message).toContain(`${PLUGIN}:1:100`);
  });
});

// The round trip of a `marking` format (stage #4555, MX1, decision 6): `parse` runs on the empty
// project with no target, then `generate` gets the first root marking that holds an annotation of the
// format's specialization, with `target.marking`.
describe('formatCheckIssues: a marking format', () => {
  const ONE = 'Alpha\n  color=red\n';
  const markingSpecOf = () =>
    specOf((s) => {
      s['formatVersion'] = MARKING_SCOPE_VERSION;
      const format = (s['fileFormats'] as Record<string, unknown>[])[0]!;
      format['scope'] = 'marking';
      format['examples'] = [{ name: 'one', file: 'examples/one.txt' }];
    });
  const files = { ...FILES, 'examples/one.txt': ONE };

  it('round-trips on the first root marking', async () => {
    const seen: unknown[] = [];
    const behavior: Behavior = (fn, args) => {
      if (fn === 'generate') seen.push((args[0] as { target: unknown }).target);
      // A parse into a target matches what is there: nothing to change (the re-read of decision 25).
      if (fn === 'parse' && (args[1] as { target: unknown }).target !== null) {
        return ok({ operations: [] });
      }
      return NOTES(fn, args);
    };
    expect(await issuesOf({ spec: markingSpecOf(), files, behavior })).toEqual([]);
    const targets = seen.filter((t) => t !== null);
    expect(targets).toHaveLength(1);
    expect(targets[0]).toMatchObject({
      marking: expect.stringMatching(/^mapping:\/\/.*\/m\//),
    });
  });

  it('gives the example back as the text of that marking only', async () => {
    // The example holds two items: the second root marking is not part of the first one's subtree.
    const two = { ...FILES, 'examples/one.txt': NOTES_EXAMPLE };
    const issues = await issuesOf({ spec: markingSpecOf(), files: two });
    expect(issues).toHaveLength(1);
    expect(issues[0]!.message).toMatch(/^example "one": it does not round-trip: line 4/);
  });

  it('a parse that creates no root marking cannot be generated from', async () => {
    const noMarking: Behavior = (fn, args) =>
      fn === 'generate'
        ? NOTES(fn, args)
        : ok({
            operations: [
              {
                op: 'add_container',
                name: 'Empty',
                width: 100,
                height: 100,
                background: '#FFFFFF',
              },
            ],
          });
    const issues = await issuesOf({
      spec: markingSpecOf(),
      files,
      behavior: noMarking,
    });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ path: 'fileFormats[0].examples[0]' });
    expect(issues[0]!.message).toContain(
      'plugin-output-invalid: parse created no marking to generate from',
    );
  });
});

// The re-read of a `marking` format's example (stage #3609, B2, decision 25) with the fake runner; the
// fixture `marking-import` on QuickJS is in `tests/mcp/formatCheckReread.test.ts` (the `model` project
// has no QuickJS).
describe('formatCheckIssues: the re-read of a marking format', () => {
  const markingSpec = (scope: string) =>
    specOf((s) => {
      s['formatVersion'] = MARKING_SCOPE_VERSION;
      const format = (s['fileFormats'] as Record<string, unknown>[])[0]!;
      format['scope'] = scope;
      format['examples'] = [{ name: 'one', file: 'examples/one.txt' }];
    });
  const files = { ...FILES, 'examples/one.txt': 'Alpha\n  color=red\n' };
  const targeted = (args: readonly unknown[]) =>
    (args[1] as { target: unknown }).target !== null;

  it('a parse that ignores input.target is one warning at the example, with the change count', async () => {
    // NOTES creates a new container and card every time: the re-read changes the project.
    const issues = await issuesOf({ spec: markingSpec('marking'), files });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      path: 'fileFormats[0].examples[0]',
      severity: 'warning',
    });
    expect(issues[0]!.message).toMatch(
      /^example "one": re-reading it into its own marking changes the project \(\d+ change\(s\)\): parse does not match the items of input\.target$/,
    );
  });

  it('a parse that matches its target gives no warning', async () => {
    const matching: Behavior = (fn, args) =>
      fn === 'parse' && targeted(args) ? ok({ operations: [] }) : NOTES(fn, args);
    expect(
      await issuesOf({ spec: markingSpec('marking'), files, behavior: matching }),
    ).toEqual([]);
  });

  it('a parse that throws only with a target is a warning with its text', async () => {
    const throwing: Behavior = (fn, args) =>
      fn === 'parse' && targeted(args) ? fail('no target here') : NOTES(fn, args);
    const issues = await issuesOf({
      spec: markingSpec('marking'),
      files,
      behavior: throwing,
    });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ severity: 'warning' });
    expect(issues[0]!.message).toContain('no target here');
  });

  it('a result the model refuses on the second parse is a warning too', async () => {
    const refused: Behavior = (fn, args) =>
      fn === 'parse' && targeted(args)
        ? ok({ operations: [{ op: 'delete_marking', marking: 'm/aaaaaaaa' }] })
        : NOTES(fn, args);
    const issues = await issuesOf({
      spec: markingSpec('marking'),
      files,
      behavior: refused,
    });
    expect(issues.map((i) => i.severity)).toEqual(['warning']);
  });

  it('a round trip that already fails is an error, with no re-read', async () => {
    const seen: boolean[] = [];
    const spy: Behavior = (fn, args) => {
      if (fn === 'parse') seen.push(targeted(args));
      return NOTES(fn, args);
    };
    const bad = { ...FILES, 'examples/one.txt': NOTES_EXAMPLE };
    const issues = await issuesOf({
      spec: markingSpec('marking'),
      files: bad,
      behavior: spy,
    });
    expect(issues.map((i) => i.severity)).toEqual(['error']);
    expect(seen.includes(true)).toBe(false);
  });

  it.each(['container', 'project'])(
    'a %s format is checked as before, with no re-read',
    async (scope) => {
      const seen: boolean[] = [];
      const spy: Behavior = (fn, args) => {
        if (fn === 'parse') seen.push(targeted(args));
        return NOTES(fn, args);
      };
      expect(await issuesOf({ spec: markingSpec(scope), files, behavior: spy })).toEqual(
        [],
      );
      expect(seen.includes(true)).toBe(false);
    },
  );

  it('a marking format with only generate or only parse runs no re-read', async () => {
    const seen: boolean[] = [];
    const only =
      (missing: 'generate' | 'parse'): Behavior =>
      (fn, args) => {
        if (fn === 'parse') seen.push(targeted(args));
        return fn === missing
          ? fail(`the plugin does not define ${fn}`)
          : NOTES(fn, args);
      };
    const parseOnly = await issuesOf({
      spec: markingSpec('marking'),
      files,
      behavior: only('generate'),
    });
    expect(parseOnly).toEqual([]);
    const generateOnly = await issuesOf({
      spec: markingSpec('marking'),
      files,
      behavior: only('parse'),
    });
    expect(generateOnly.map((i) => i.severity)).toEqual(['error']); // as before: it needs an `input`
    expect(seen.includes(true)).toBe(false);
  });
});

describe('reportWithFormatChecks: a warning keeps the report ok', () => {
  const base = (): LibraryReport => ({
    ok: true,
    issues: [],
    errors: [],
    warnings: [],
    spec: specOf(),
    summary: {
      level: 3,
      types: 1,
      components: 0,
      docs: 0,
      examples: 0,
      fonts: 0,
      images: 0,
    },
  });
  const warning = {
    file: FORMAT_LIB_SPEC_FILE,
    path: 'fileFormats[0].examples[0]',
    message: 'w',
    severity: 'warning' as const,
  };
  const error = { ...warning, message: 'e', severity: 'error' as const };

  it('puts a warning in `warnings` and leaves `ok` alone', async () => {
    const report = await reportWithFormatChecks(
      base(),
      FORMAT_LIB_SPEC_FILE,
      () => Promise.resolve(null),
      () => Promise.resolve([warning]),
    );
    expect(report.ok).toBe(true);
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([warning]);
    expect(report.issues).toEqual([warning]);
  });

  it('an error among them still turns `ok` false', async () => {
    const report = await reportWithFormatChecks(
      base(),
      FORMAT_LIB_SPEC_FILE,
      () => Promise.resolve(null),
      () => Promise.resolve([warning, error]),
    );
    expect(report.ok).toBe(false);
    expect(report.errors).toEqual([error]);
    expect(report.warnings).toEqual([warning]);
  });
});
