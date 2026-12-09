import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { approximateMeasurer, formatCheckIssues, parseSpecText } from '../../src/model';
import { quickJsRunner } from '../../mcp/pluginRunner';

// The fixture of stage #4555 (MX1, decision 8): two formats over one plugin (`tree-screen`, scope
// container, and `tree-node`, scope marking), run by the real plugin runner (QuickJS, as in the MCP).
// `tree-node` is generate-only, with an `input` that carries `target.marking`.
const DIR = 'tests/fixtures/marking-export';
const read = (path: string): Promise<string | null> => {
  try {
    return Promise.resolve(readFileSync(`${DIR}/${path}`, 'utf8'));
  } catch {
    return Promise.resolve(null);
  }
};

describe('formatCheckIssues: the marking-export fixture', () => {
  it('its tree-node example passes at level 3 with the real plugin', async () => {
    const parsed = parseSpecText(readFileSync(`${DIR}/marking-export.spec.json`, 'utf8'));
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
    const { spec } = parsed;
    expect(spec.fileFormats?.map((f) => [f.id, f.scope])).toEqual([
      ['tree-screen', 'container'],
      ['tree-node', 'marking'],
    ]);
    const issues = await formatCheckIssues(
      { spec, specPath: 'marking-export.spec.json' },
      read,
      3,
      { run: quickJsRunner, measure: approximateMeasurer },
    );
    expect(issues).toEqual([]);
  });
});
