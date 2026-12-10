// @vitest-environment node
// Stage #877 (SD1): the release download shows the reason for the failure, retries and, when
// GitHub answers 5xx or does not answer, uses the assets API. These are the cases of the second path.
// Split off `workspaceSetup.test.ts` (stage #4717, phase A2).
import { afterEach, describe, expect, it } from 'vitest';
import {
  cleanupTmp,
  RELEASE_SKILL,
  setup,
  read,
  leftovers,
  SLOW,
  REPO_PATH,
  API_PATH,
  startMock,
  runMock,
  releaseJsonCalls,
} from '../support/workspaceSetup';
afterEach(cleanupTmp);

describe('release download (stage #877)', () => {
  it(
    '504 on the direct download and 200 on the API: installs through the second path, with the warning and sha256 checked',
    async () => {
      const env = setup();
      const mock = await startMock(env, { direct: () => 504 });
      try {
        const result = await runMock(env, mock.base, ['--no-self-update']);
        expect(result.status, result.all).toBe(0);
        expect(result.err).toContain(
          'direct download failed (HTTP 504); using the GitHub assets API',
        );
        expect(result.out).toContain('Server: 0.0.0-test');
        expect(result.out).toContain('Skill: release');
        expect(result.out).toContain('AGENTS.md:');
        expect(read(env, 'tools/mapping-mcp.js')).toContain('0.0.0-test');
        expect(read(env, '.agents/skills/spec-author/SKILL.md')).toBe(RELEASE_SKILL);
        // The release JSON is read once per run, not once per file.
        expect(releaseJsonCalls(mock)).toHaveLength(1);
        expect(leftovers(env)).toEqual([]);
      } finally {
        await mock.close();
      }
    },
    SLOW,
  );

  it(
    'with a tag, the second path reads releases/tags/<tag>',
    async () => {
      const env = setup();
      const mock = await startMock(env, { direct: () => 504 });
      try {
        const result = await runMock(env, mock.base, ['mcp-v9.9.9', '--no-self-update']);
        expect(result.status, result.all).toBe(0);
        expect(mock.calls).toContain(`GET ${API_PATH}/releases/tags/mcp-v9.9.9`);
        expect(mock.calls.some((c) => c.endsWith('/releases/latest'))).toBe(false);
        expect(
          mock.calls.some((c) =>
            c.startsWith(`GET ${REPO_PATH}/releases/download/mcp-v9.9.9/`),
          ),
        ).toBe(true);
      } finally {
        await mock.close();
      }
    },
    SLOW,
  );
});
