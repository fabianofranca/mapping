import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { quickJsRunner } from '../../mcp/pluginRunner';
import {
  approximateMeasurer,
  formatCheckIssues,
  parseSpecText,
  type Spec,
} from '../../src/model';

function reader(files: Record<string, string>) {
  return (path: string): Promise<string | null> => Promise.resolve(files[path] ?? null);
}

// The re-read of a `marking` format's example (stage #3609, B2, decision 25): after a round trip that
// passes, `parse` runs again on the example's text with the projection of the marking it built, and a
// result that changes the project is a warning: the library stays valid.
describe('formatCheckIssues: the re-read of the marking-import fixture', () => {
  const FIXTURE = 'tests/fixtures/marking-import';
  const SPEC_FILE = 'marking-import.spec.json';
  const PLUGIN_FILE = 'plugins/card.js';
  const EXAMPLE_FILE = 'examples/profile.json';
  const fixtureText = (path: string) => readFileSync(`${FIXTURE}/${path}`, 'utf8');
  const fixtureSpec = (): Spec => {
    const parsed = parseSpecText(fixtureText(SPEC_FILE));
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
    return parsed.spec;
  };
  const component = (path: string) => fixtureText(path);
  const fixtureFiles = (plugin: string): Record<string, string> => ({
    [PLUGIN_FILE]: plugin,
    [EXAMPLE_FILE]: fixtureText(EXAMPLE_FILE),
    'components/card.json': component('components/card.json'),
    'components/row.json': component('components/row.json'),
  });
  const run = (files: Record<string, string>, spec: Spec = fixtureSpec()) =>
    formatCheckIssues({ spec, specPath: SPEC_FILE }, reader(files), 3, {
      run: quickJsRunner,
      measure: approximateMeasurer,
    });
  const PLUGIN = fixtureText(PLUGIN_FILE);
  it("B1's fixture marking-import re-reads with no warning", async () => {
    expect(await run(fixtureFiles(PLUGIN))).toEqual([]);
  });

  it('a parse that ignores input.target gives one warning at the example, with the change count', async () => {
    const plugin = PLUGIN.replace(
      /(function parse[\s\S]*?)const target = input\.target && input\.target\.marking;/,
      '$1const target = null;',
    );
    expect(plugin).not.toBe(PLUGIN);
    const issues = await run(fixtureFiles(plugin));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      file: SPEC_FILE,
      path: 'fileFormats[0].examples[0]',
      severity: 'warning',
    });
    expect(issues[0]!.message).toMatch(
      /^example "profile": re-reading it into its own marking changes the project \(\d+ change\(s\)\): parse does not match the items of input\.target$/,
    );
  });

  it('a parse that throws only when it has a target gives a warning with its text, not an error', async () => {
    const plugin = PLUGIN.replace(
      '  const hosted = hostedBy(input);\n  const card = (hosted[target]',
      "  throw new Error('no target here');\n  const hosted = hostedBy(input);\n  const card = (hosted[target]",
    );
    expect(plugin).not.toBe(PLUGIN);
    const issues = await run(fixtureFiles(plugin));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      path: 'fileFormats[0].examples[0]',
      severity: 'warning',
    });
    expect(issues[0]!.message).toContain('no target here');
  });

  it('a round trip that already fails is an error, with no re-read', async () => {
    const files = fixtureFiles(PLUGIN);
    files[EXAMPLE_FILE] = '{"title":"Profile","rows":[{"label":"Name","value":"Ada"}]}';
    const issues = await run(files);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ severity: 'error' });
    expect(issues[0]!.message).toMatch(/it does not round-trip/);
  });
});
