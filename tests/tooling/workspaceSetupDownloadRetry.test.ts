// @vitest-environment node
// Stage #877 (SD1): the release download shows the reason for the failure, retries and, when
// GitHub answers 5xx or does not answer, uses the assets API. These are the cases that wait on `curl`'s real retries.
// Split off `workspaceSetup.test.ts` (stage #4717, phase A2).
import { afterEach, describe, expect, it } from 'vitest';
import {
  cleanupTmp,
  setup,
  run,
  executions,
  snapshot,
  leftovers,
  SLOW,
  REPO_PATH,
  startMock,
  runMock,
  apiCalls,
} from '../support/workspaceSetup';
afterEach(cleanupTmp);

describe('release download (stage #877)', () => {
  it('the download message names the local base (MAPPING_RELEASE_BASE) and, otherwise, the release', async () => {
    const local = setup();
    const withBase = run(local, ['--no-self-update']);
    expect(withBase.status, withBase.all).toBe(0);
    expect(withBase.out).toContain(`Downloading from file://${local.release}...`);
    expect(withBase.out).not.toContain('Downloading from release');

    const env = setup();
    const mock = await startMock(env, {});
    try {
      const result = await runMock(env, mock.base, ['--no-self-update']);
      expect(result.out).toContain('Downloading from release latest...');
    } finally {
      await mock.close();
    }
  });

  it(
    '504 on both paths: error with the HTTP code, what to do, both codes, and the folder stays the same',
    async () => {
      const env = setup();
      const mock = await startMock(env, { direct: () => 504, api: 504 });
      try {
        const before = snapshot(env.ws);
        const result = await runMock(env, mock.base);
        expect(result.status).not.toBe(0);
        expect(result.err).toContain('GitHub did not respond (HTTP 504)');
        expect(result.err).toContain('mapping-mcp.js');
        expect(result.err).toContain('Try again in a few minutes');
        expect(result.err).toContain('assets API');
        expect(snapshot(env.ws)).toEqual(before);
        expect(executions(env)).toBe(1);
      } finally {
        await mock.close();
      }
    },
    SLOW,
  );

  it(
    '404 on both paths: says the release does not include the file, without calling the API, folder the same',
    async () => {
      const env = setup({ omit: ['mapping-mcp.js'] });
      const mock = await startMock(env);
      try {
        const before = snapshot(env.ws);
        const result = await runMock(env, mock.base);
        expect(result.status).not.toBe(0);
        expect(result.err).toContain('does not include mapping-mcp.js (HTTP 404)');
        expect(result.err).toContain('https://github.com/fabianofranca/mapping/releases');
        expect(apiCalls(mock)).toEqual([]);
        expect(snapshot(env.ws)).toEqual(before);
      } finally {
        await mock.close();
      }
    },
    SLOW,
  );

  it(
    'network failure (closed port): names the host and the curl reason, with no successful second path',
    async () => {
      const env = setup();
      const closed = await startMock(env);
      const base = closed.base;
      await closed.close();
      const before = snapshot(env.ws);
      const result = await runMock(env, base);
      expect(result.status).not.toBe(0);
      expect(result.err).toContain('no response from 127.0.0.1');
      expect(result.err).toContain('curl: (7)');
      expect(result.err).toContain('Check the network');
      expect(snapshot(env.ws)).toEqual(before);
    },
    SLOW,
  );

  it(
    'temporary failure: 503 on the first attempt and 200 on the second installs without the second path',
    async () => {
      const env = setup();
      const mock = await startMock(env, { direct: (_file, n) => (n === 1 ? 503 : 200) });
      try {
        const result = await runMock(env, mock.base, ['--no-self-update']);
        expect(result.status, result.all).toBe(0);
        expect(result.err).not.toContain('assets API');
        expect(apiCalls(mock)).toEqual([]);
        expect(result.out).toContain('Server: 0.0.0-test');
      } finally {
        await mock.close();
      }
    },
    SLOW,
  );

  it(
    'mismatching sha256 on the second path: "does not match" error and the folder stays the same',
    async () => {
      const env = setup();
      const mock = await startMock(env, {
        direct: () => 504,
        tamper: ['mapping-mcp.js'],
      });
      try {
        const before = snapshot(env.ws);
        const result = await runMock(env, mock.base);
        expect(result.status).not.toBe(0);
        expect(result.err).toContain('does not match');
        expect(snapshot(env.ws)).toEqual(before);
        expect(leftovers(env)).toEqual([]);
        expect(executions(env)).toBe(1);
      } finally {
        await mock.close();
      }
    },
    SLOW,
  );

  it(
    'MAPPING_RELEASE_BASE set: 5xx does not trigger the second path',
    async () => {
      const env = setup();
      const mock = await startMock(env, { direct: () => 504 });
      try {
        const before = snapshot(env.ws);
        const result = await runMock(env, mock.base, [], {
          MAPPING_RELEASE_BASE: `${mock.base}${REPO_PATH}/releases/latest/download`,
        });
        expect(result.status).not.toBe(0);
        expect(result.err).toContain('HTTP 504');
        expect(apiCalls(mock)).toEqual([]);
        expect(snapshot(env.ws)).toEqual(before);
      } finally {
        await mock.close();
      }
    },
    SLOW,
  );

  it(
    'missing optional (404 of setup.sh): only warns "old release", now with the HTTP code',
    async () => {
      const env = setup({ omit: ['setup.sh'] });
      const mock = await startMock(env);
      try {
        const result = await runMock(env, mock.base);
        expect(result.status, result.all).toBe(0);
        expect(result.err).toContain('does not include setup.sh');
        expect(result.err).toContain('old release');
        expect(result.err).toContain('HTTP 404');
        expect(apiCalls(mock)).toEqual([]);
      } finally {
        await mock.close();
      }
    },
    SLOW,
  );

  it(
    "release SKILL.md down (5xx on both): error, without falling back to main's skill",
    async () => {
      const env = setup();
      const mock = await startMock(env, {
        direct: (file) => (file.startsWith('SKILL.md') ? 503 : 200),
        asset: 504,
      });
      try {
        const before = snapshot(env.ws);
        const result = await runMock(env, mock.base);
        expect(result.status).not.toBe(0);
        expect(result.err).toContain('SKILL.md');
        expect(result.err).toContain('HTTP 50');
        expect(result.err).not.toContain('using the skill from main');
        expect(snapshot(env.ws)).toEqual(before);
      } finally {
        await mock.close();
      }
    },
    SLOW,
  );

  it('missing file on file://: the message also carries HTTP 404', () => {
    const env = setup({ omit: ['mapping-mcp.js'] });
    const result = run(env);
    expect(result.status).not.toBe(0);
    expect(result.err).toContain('does not include mapping-mcp.js (HTTP 404)');
  });
});
