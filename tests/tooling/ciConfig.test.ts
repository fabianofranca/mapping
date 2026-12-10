// @vitest-environment node
// Phase 5.6: what blocks a bad publication is configuration (workflows, lint,
// Playwright, Node). These tests read the files and fail if it regresses.
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it, vi } from 'vitest';

const read = (path: string): string => readFileSync(path, 'utf8');
const ci = read('.github/workflows/ci.yml');
const deploy = read('.github/workflows/deploy.yml');
const setupAction = read('.github/actions/setup-deps/action.yml');

/** Block of a top-level job (`  name:` up to the next job), with the comment lines. */
const jobOf = (yaml: string, name: string): string => {
  const start = yaml.indexOf(`\n  ${name}:\n`);
  expect(start, `job ${name}`).toBeGreaterThan(-1);
  const rest = yaml.slice(start + 1);
  const end = rest.slice(1).search(/\n {2}[a-z0-9-]+:\n/);
  return end < 0 ? rest : rest.slice(0, end + 1);
};

/** Bodies of the file's `run:` entries (one line or a `|` block), to check interpolations. */
const runBodies = (yaml: string): string[] => {
  const lines = yaml.split('\n');
  const bodies: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const match = /^(\s*)(?:- )?run:\s*(.*)$/.exec(lines[i] ?? '');
    if (!match) continue;
    const indent = (match[1] ?? '').length;
    if (match[2] && match[2] !== '|') {
      bodies.push(match[2]);
      continue;
    }
    const body: string[] = [];
    for (let j = i + 1; j < lines.length; j += 1) {
      const line = lines[j] ?? '';
      if (line.trim() !== '' && line.search(/\S/) <= indent) break;
      body.push(line);
    }
    bodies.push(body.join('\n'));
  }
  return bodies;
};

describe('deploy.yml runs the same as ci.yml before publishing', () => {
  it('ci.yml can be called by another workflow, with the ref to validate', () => {
    expect(ci).toMatch(/^ {2}workflow_call:/m);
    expect(ci).toMatch(/ref: \$\{\{ inputs\.ref \}\}/);
  });

  it('ci.yml validates everything: typecheck, tests, perf, build, build:mcp, size and e2e', () => {
    for (const step of [
      'npm run lint',
      'npm run typecheck',
      'vitest run --coverage',
      'npm run test:perf',
      'npm run build',
      'npm run build:mcp',
      'npm run test:e2e',
    ]) {
      expect(ci).toContain(step);
    }
    for (const name of [
      'static',
      'test',
      'coverage',
      'build',
      'queue-paths',
      'queue-tests',
      'check',
      'e2e-shard',
      'e2e',
    ]) {
      expect(ci).toMatch(new RegExp(`^ {2}${name}:`, 'm'));
    }
  });

  it('the deploy calls ci.yml for main and for the preview and only publishes after them', () => {
    const calls = deploy.match(/uses: \.\/\.github\/workflows\/ci\.yml/g) ?? [];
    expect(calls).toHaveLength(2);
    const build = deploy.slice(deploy.indexOf('\n  build:'));
    expect(build).toMatch(/needs: \[.*checks-main.*checks-preview.*\]/);
    expect(build).toContain('upload-pages-artifact');
    // No validation of its own that could diverge from ci.yml.
    expect(deploy).not.toContain('npm run lint');
    expect(deploy).not.toMatch(/npm (run )?test/);
  });

  it('the deploy publishes even without a preview (a skipped checks-preview does not skip it)', () => {
    // Without `if`, the implicit `success()` requires every ancestor to succeed, including the
    // skipped `checks-preview`: from 10/10 to 11/10 every push to main ended green with the
    // `deploy` skipped and Pages stood still. The `if` must look only at the `build`.
    const job = deploy.slice(deploy.indexOf('\n  deploy:'));
    expect(job).toMatch(/^ {4}needs: build$/m);
    expect(job).toMatch(/^ {4}if: .*!cancelled\(\).*needs\.build\.result == 'success'/m);
    expect(job).toContain('deploy-pages');
  });

  it('the dist/index.html budget in a single place, with the size in the job summary', () => {
    // Stage #1614 (decisions 1 and 2): the ceiling lives in `scripts/ci/dist-budget.json`, which
    // `distBudget.mjs raise --write` raises without touching `.github/`. The number is not fixed here.
    const data = JSON.parse(read('scripts/ci/dist-budget.json')) as {
      indexHtmlMaxBytes: number;
      history: string[];
    };
    expect(data.indexHtmlMaxBytes).toBeGreaterThan(0);
    expect(data.indexHtmlMaxBytes % (16 * 1024)).toBe(0);
    expect(data.history.length).toBeGreaterThan(0);
    expect(ci).not.toMatch(/^\s*INDEX_HTML_MAX_BYTES: \d+/m);
    expect(jobOf(ci, 'build')).not.toMatch(/^ {4}env:/m);
    expect(ci).toContain('GITHUB_STEP_SUMMARY');
  });
});

describe('Node pinned in the repository', () => {
  it('.nvmrc with 22 and engines >=22', () => {
    expect(existsSync('.nvmrc') && read('.nvmrc').trim()).toBe('22');
    const pkg = JSON.parse(read('package.json')) as { engines?: { node?: string } };
    expect(pkg.engines?.node).toBe('>=22');
  });

  it('the workflows read the version from .nvmrc', () => {
    for (const workflow of [setupAction, deploy]) {
      expect(workflow).toContain('node-version-file:');
      expect(workflow).not.toMatch(/node-version: \d/);
    }
  });
});

describe('Playwright', () => {
  it('one retry on CI, with trace only on it', async () => {
    vi.stubEnv('CI', 'true');
    vi.resetModules();
    const { default: config } = await import('../../playwright.config');
    vi.unstubAllEnvs();
    expect(config.retries).toBe(1);
    expect(config.use?.trace).toBe('on-first-retry');
  });

  it('addImage waits for the canvas to fit, with no fixed delay', () => {
    const helpers = read('tests/e2e/helpers.ts');
    const addImage = helpers.slice(
      helpers.indexOf('export async function addImage'),
      helpers.indexOf('export async function canvasBox'),
    );
    expect(addImage).not.toContain('waitForTimeout');
    expect(addImage).toContain('data-fits');
  });
});

describe('ESLint', () => {
  const eslint = new ESLint();
  const dirs = ['ui', 'app', 'store', 'storage', 'i18n', 'theme', 'utils'];

  it.each(dirs)('konva is forbidden in src/%s/', async (dir) => {
    const [result] = await eslint.lintText(
      "import Konva from 'konva';\nexport const stage = Konva.Stage;\n",
      { filePath: `src/${dir}/KonvaProbe.ts` },
    );
    expect(result?.messages.map((m) => m.ruleId)).toContain('no-restricted-imports');
  });

  it('konva is still allowed in src/canvas/', async () => {
    const [result] = await eslint.lintText(
      "import Konva from 'konva';\nexport const stage = Konva.Stage;\n",
      { filePath: 'src/canvas/KonvaProbe.ts' },
    );
    expect(result?.messages).toEqual([]);
  });

  it('react-hooks/exhaustive-deps is an error', async () => {
    const config = (await eslint.calculateConfigForFile('src/ui/Probe.tsx')) as {
      rules: Record<string, unknown>;
    };
    const rule = config.rules['react-hooks/exhaustive-deps'];
    expect(Array.isArray(rule) ? rule[0] : rule).toBe(2);
  });
});

describe('Dependabot', () => {
  it('npm and github-actions, weekly, minor and patch grouped', () => {
    expect(existsSync('.github/dependabot.yml')).toBe(true);
    const config = read('.github/dependabot.yml');
    expect(config).toContain('package-ecosystem: npm');
    expect(config).toContain('package-ecosystem: github-actions');
    expect(config.match(/interval: weekly/g)).toHaveLength(2);
    expect(config.match(/update-types: \[minor, patch\]/g)).toHaveLength(2);
  });

  // Stage #294 (Preact 11), decision 8: the migration is done, so Dependabot proposes the major
  // versions of `preact` again; the `typescript` rule stays until #293.
  it('proposes the major versions of preact again; the typescript major stays ignored', () => {
    const config = read('.github/dependabot.yml');
    expect(config).not.toMatch(/dependency-name: ['"]?preact['"]?\s*$/m);
    expect(config).toMatch(
      /dependency-name: typescript\n\s+update-types: \['version-update:semver-major'\]/,
    );
  });
});

describe('mcp-release.yml attaches mapping-mcp.js to the Release', () => {
  const release = read('.github/workflows/mcp-release.yml');

  it('runs the tests without the performance budgets (they fluctuate on the runner and say nothing about the MCP)', () => {
    expect(release).toMatch(/PERF_BUDGETS=off npm test/);
    expect(release).not.toMatch(/^\s+- run: npm test\s*$/m);
  });

  it('attaches to the Release that already exists (created from the GitHub screen) instead of failing', () => {
    expect(release).toMatch(/gh release view/);
    expect(release).toMatch(/gh release upload [^\n]*--clobber/);
  });

  it('can be triggered by hand for a tag that already exists', () => {
    expect(release).toMatch(/^ {2}workflow_dispatch:/m);
    expect(release).toMatch(/refs\/tags\/\{0\}/);
  });

  // Stage #920: the stable release goes out on its own when the epic is merged into main.
  it('triggers on push to main, besides the mcp-v* tag', () => {
    expect(release).toMatch(/^ {4}branches: \[main\]$/m);
    expect(release).toMatch(/^ {4}tags: \['mcp-v\*', '!mcp-v\*-\*'\]$/m);
  });

  it('has the jobs decide (contents: read) and release (contents: write, needs, if)', () => {
    const decide = release.slice(
      release.indexOf('\n  decide:'),
      release.indexOf('\n  release:'),
    );
    const job = release.slice(
      release.indexOf('\n  release:'),
      release.indexOf('\n  cleanup-rcs:'),
    );
    expect(decide).toMatch(/permissions:\n {6}contents: read/);
    expect(decide).toContain('scripts/release/stableRelease.mjs decide');
    expect(job).toMatch(/needs: decide/);
    expect(job).toMatch(/if: needs\.decide\.outputs\.publish == 'true'/);
    expect(job).toMatch(/permissions:\n {6}contents: write/);
    expect(release).toMatch(/^permissions:\n {2}contents: read/m);
  });

  it('creates the tag and the Release together (--target) and does not let two publications of the same tag run in parallel', () => {
    expect(release).toMatch(
      /gh release create[\s\S]*--target "\$\(git rev-parse HEAD\)"/,
    );
    expect(release).toMatch(
      /concurrency:\n {6}group: mcp-release-\$\{\{ needs\.decide\.outputs\.tag \}\}\n {6}cancel-in-progress: false/,
    );
  });

  it('no PR data enters run: by interpolation', () => {
    const runs = release.split('\n').filter((line) => /\$\{\{/.test(line));
    for (const line of runs) {
      expect(line).not.toMatch(/github\.event\.(pull_request|head_commit)/);
    }
  });
});

describe("ci.yml locks the MCP version in the epic's PR to main", () => {
  const job = ci.slice(ci.indexOf('  epic:'), ci.indexOf('  static:'));
  const step = job.slice(job.indexOf('Versão do MCP'));

  it('the epic job checks out with history and tags and calls the script', () => {
    expect(job).toMatch(/fetch-depth: 0/);
    expect(job).toMatch(/fetch-tags: true/);
    expect(step).toContain('node scripts/release/stableRelease.mjs epic');
  });

  it('only runs on epic/* with main as the base', () => {
    expect(job).toMatch(
      /github\.base_ref == 'main' && startsWith\(github\.head_ref, 'epic\/'\)/,
    );
  });
});

describe("ci.yml requires the epic's changelog in epic PRs to main", () => {
  const job = ci.slice(ci.indexOf('  epic:'), ci.indexOf('  static:'));
  const step = job.slice(
    job.indexOf('Changelog updated'),
    job.indexOf('Design system recorded'),
  );

  it("the epic job checks the epic's own changelog/<name>.md file", () => {
    expect(job).toContain('Changelog updated');
    expect(step).toMatch(/pulls\/\$PR\/files/);
    expect(step).toContain('name="${HEAD#epic/}"');
    expect(step).toContain('grep -qxF "$name.md"');
    expect(step).not.toMatch(/grep -qxE/);
    expect(step).not.toMatch(/grep -qx 'CHANGELOG\.md'/);
  });

  it('only continues for epic/* with main as the base', () => {
    expect(step).toMatch(/\[ "\$BASE" != "main" \]/);
    expect(step).toMatch(/epic\/\*\) ;;/);
  });

  it('the error message states the expected path', () => {
    expect(step).toContain('changelog/$name.md');
    expect(step).toContain('changelog/YYYY-MM-DD-$name.md');
  });

  it('docs/PROCESS.md describes the rule and the changelog/ folder exists', () => {
    const claude = read('docs/PROCESS.md');
    expect(claude).toContain('**Changelog per epic:**');
    expect(claude).toContain('`changelog/<name>.md`');
    expect(existsSync('changelog/README.md')).toBe(true);
  });
});

describe("ci.yml requires the epic's DS record in epic PRs to main", () => {
  const job = ci.slice(ci.indexOf('  epic:'), ci.indexOf('  static:'));
  const step = job.slice(job.indexOf('Design system recorded'));

  it("the epic job checks the epic's own docs/design-system/<name>.md file", () => {
    expect(step).toMatch(/pulls\/\$PR\/files/);
    expect(step).toContain('name="${HEAD#epic/}"');
    expect(step).toContain('grep -qxF "$name.md"');
    expect(step).not.toMatch(/grep -qxE/);
    expect(step).not.toContain("grep -qx 'docs/DESIGN-SYSTEM.md'");
  });

  it('only continues for epic/* with main as the base', () => {
    expect(step).toMatch(/\[ "\$BASE" != "main" \]/);
    expect(step).toMatch(/epic\/\*\) ;;/);
  });

  it('the error message states the expected path', () => {
    expect(step).toContain('docs/design-system/$name.md');
    expect(step).toContain('docs/design-system/YYYY-MM-DD-$name.md');
  });

  it('docs/PROCESS.md describes the rule and the folder exists', () => {
    const claude = read('docs/PROCESS.md');
    expect(claude).toContain('`docs/design-system/<name>.md`');
    expect(existsSync('docs/design-system')).toBe(true);
  });
});

// Stage #375, phase CI1: each PR commit is validated once (decisions 1, 2 and 3).
describe('one validation per commit', () => {
  const preview = read('.github/workflows/preview-on-pr.yml');
  const job = (yaml: string, name: string): string => {
    const start = yaml.indexOf(`\n  ${name}:`);
    const next = yaml.slice(start + 1).search(/\n {2}[a-z-]+:\n/);
    return next < 0 ? yaml.slice(start) : yaml.slice(start, start + 1 + next);
  };

  it('ci.yml does not run on push (only pull_request and workflow_call)', () => {
    const on = ci.slice(ci.indexOf('\non:'), ci.indexOf('\npermissions:'));
    expect(on).toMatch(/^ {2}pull_request:/m);
    expect(on).toMatch(/^ {2}workflow_call:/m);
    expect(on).not.toMatch(/^ {2}push:/m);
  });

  // Stage #1466, decisions 5 and 6: editing the PR (title, body or base) does not run the CI.
  describe('CI without `edited` in the trigger (stage #1466)', () => {
    it('pull_request declares opened, synchronize and reopened, without edited', () => {
      const on = ci.slice(ci.indexOf('\non:'), ci.indexOf('\npermissions:'));
      expect(on).toMatch(
        /^ {2}pull_request:\n(?: {4}#.*\n)* {4}types: \[opened, synchronize, reopened\]\n/m,
      );
      expect(on).not.toContain('edited,');
    });

    it.each([
      'epic',
      'static',
      'test',
      'coverage',
      'build',
      'queue-paths',
      'queue-tests',
      'e2e-shard',
      'e2e',
      'check',
    ])('the %s job does not look at github.event.action or changes.base', (name) => {
      const text = job(ci, name);
      expect(text).not.toContain('github.event.action');
      expect(text).not.toContain('changes.base');
    });

    it('the check always runs and the epic only on pull_request', () => {
      expect(job(ci, 'check')).toContain('if: ${{ always() }}');
      expect(job(ci, 'epic')).toMatch(/^ {4}if: github\.event_name == 'pull_request'$/m);
    });

    it('the coverage still skips together with the test', () => {
      expect(job(ci, 'coverage')).toMatch(/needs\.test\.result != 'skipped'/);
    });

    it('the concurrency group has no run_id suffix nor a base-change suffix', () => {
      const concurrency = ci.slice(ci.indexOf('\nconcurrency:'), ci.indexOf('\njobs:'));
      expect(concurrency).not.toContain('github.run_id');
      expect(concurrency).not.toContain('changes.base');
    });

    it('the file no longer keeps the accepted risk of the skipped job', () => {
      expect(ci).not.toMatch(/conta job pulado como sucesso/);
    });
  });

  it('the preview goes out by workflow_run of the CI, only after success on a PR of the repository itself', () => {
    expect(preview).toMatch(
      /^ {2}workflow_run:\n {4}workflows: \[CI\]\n {4}types: \[completed\]/m,
    );
    expect(preview).not.toMatch(/^ {2}pull_request:/m);
    expect(preview).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(preview).toContain("github.event.workflow_run.event == 'pull_request'");
    expect(preview).toContain(
      'github.event.workflow_run.head_repository.full_name == github.repository',
    );
    expect(preview).toMatch(
      /HEAD_BRANCH: \$\{\{ github\.event\.workflow_run\.head_branch \}\}/,
    );
    expect(preview).toMatch(
      /HEAD_SHA: \$\{\{ github\.event\.workflow_run\.head_sha \}\}/,
    );
    expect(preview).toMatch(
      /gh workflow run deploy\.yml [^\n]*--ref main [^\n]*-f branch="\$HEAD_BRANCH" -f sha="\$HEAD_SHA"/,
    );
    expect(preview).toContain('GITHUB_STEP_SUMMARY');
  });

  it('the Deploy accepts the sha and the plan checks its check and e2e check runs', () => {
    expect(deploy).toMatch(/^ {6}sha:\n/m);
    const plan = job(deploy, 'plan');
    expect(plan).toMatch(/commits\/\$SHA\/check-runs/);
    expect(plan).toMatch(/for name in check e2e/);
    expect(plan).toContain('success');
    expect(plan).toMatch(/^ {6}validated: /m);
    expect(plan).toMatch(/^ {6}preview_sha: /m);
  });

  it('the checks-preview only runs without the check-runs validation, on the SHA when there is one', () => {
    const checks = job(deploy, 'checks-preview');
    expect(checks).toMatch(
      /if: needs\.plan\.outputs\.preview != '' && needs\.plan\.outputs\.validated != 'true'/,
    );
    expect(checks).toMatch(
      /ref: \$\{\{ needs\.plan\.outputs\.preview_sha \|\| needs\.plan\.outputs\.preview \}\}/,
    );
  });

  it('the build accepts the checks-preview as success or skipped because already validated, and publishes the SHA', () => {
    const build = job(deploy, 'build');
    expect(build).toContain("needs.checks-preview.result == 'success'");
    expect(build).toMatch(
      /needs\.checks-preview\.result == 'skipped' && needs\.plan\.outputs\.validated == 'true'/,
    );
    expect(build).toMatch(
      /needs\.checks-preview\.result == 'skipped' && needs\.plan\.outputs\.preview == ''/,
    );
    expect(build).toMatch(
      /PREVIEW_REF: \$\{\{ needs\.plan\.outputs\.preview_sha \|\| needs\.plan\.outputs\.preview \}\}/,
    );
    expect(build).toMatch(/ref: \$\{\{ env\.PREVIEW_REF \}\}/);
    expect(build).toContain('previewSha');
  });
});

// Stage #375, phase CI2: the `check` is the aggregator of parallel jobs, with caches.
describe('parallel check job and caches', () => {
  const block = (name: string): string => {
    const start = ci.indexOf(`\n  ${name}:\n`);
    const rest = ci.slice(start + 1);
    const end = rest.slice(1).search(/\n {2}(#|[a-z0-9-]+:)/);
    return end < 0 ? rest : rest.slice(0, end + 1);
  };
  const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };

  it('static, test, coverage and build each have their own checks', () => {
    expect(block('static')).toContain('npm run lint:ci');
    expect(block('static')).toContain('npm run typecheck');
    expect(block('test')).toMatch(
      /vitest run --coverage --project=!queue --shard=\$\{\{ matrix\.shard \}\}\/5 --reporter=blob/,
    );
    expect(block('test')).toMatch(/shard: \[1, 2, 3, 4, 5\]/);
    // Only the `coverage` job generates the report (on the merge); the shards carry the data in the blob.
    expect(block('test')).toContain('COVERAGE_REPORT: off');
    expect(block('coverage')).not.toContain('COVERAGE_REPORT');
    expect(block('coverage')).toContain('vitest run --merge-reports --coverage');
    expect(block('coverage')).toContain('path: .vitest/blob');
    expect(block('coverage')).toContain('GITHUB_STEP_SUMMARY');
    expect(block('coverage')).toMatch(/name: coverage\$\{\{ inputs\.label/);
    for (const step of [
      'npm run test:perf',
      'npm run build\n',
      'scripts/ci/distSize.mjs',
      'npm run build:mcp',
      'npm run build:viewer --if-present',
    ]) {
      expect(block('build')).toContain(step);
    }
  });

  it('the check aggregates the six jobs, always, and fails if any is not success', () => {
    const check = block('check');
    expect(check).toMatch(
      /needs: \[static, test, coverage, build, queue-paths, queue-tests\]/,
    );
    expect(check).toContain('if: ${{ always() }}');
    expect(check).toContain('!= "success"');
    expect(check).toContain('exit 1');
  });

  // Decision 19 of #4717: a skipped `queue-tests` passes only after `queue-paths` `success` with `run` `false`.
  it('the check accepts a skipped queue-tests only with queue-paths success and run=false', () => {
    const check = block('check');
    expect(check).toContain(
      '[ "$QUEUE_TESTS_RESULT" = "skipped" ] && [ "$QUEUE_PATHS_RESULT" = "success" ] && [ "$QUEUE_RUN" = "false" ]',
    );
    expect(check).toContain('QUEUE_RUN: ${{ needs.queue-paths.outputs.run }}');
    // The aggregator loop covers all six results, so anything else that is not success turns it red.
    expect(check).toContain(
      'for r in "$STATIC" "$TEST" "$COVERAGE" "$BUILD" "$QUEUE_PATHS_RESULT" "$QUEUE_TESTS_RESULT"',
    );
  });

  it('the check script behaves as the rule says, over each combination', () => {
    const script = block('check')
      .match(/run: \|\n((?: {10}.*\n|\n)+)/)![1]!
      .replace(/^ {10}/gm, '');
    const result = (env: Record<string, string>): number | null =>
      spawnSync('bash', ['-c', script], {
        env: { PATH: process.env.PATH, ...env },
        encoding: 'utf8',
      }).status;
    const ok = {
      STATIC: 'success',
      TEST: 'success',
      COVERAGE: 'success',
      BUILD: 'success',
      QUEUE_PATHS_RESULT: 'success',
      QUEUE_RUN: 'true',
      QUEUE_TESTS_RESULT: 'success',
    };
    expect(result(ok)).toBe(0);
    expect(result({ ...ok, QUEUE_RUN: 'false', QUEUE_TESTS_RESULT: 'skipped' })).toBe(0);
    expect(result({ ...ok, QUEUE_RUN: 'true', QUEUE_TESTS_RESULT: 'skipped' })).toBe(1);
    expect(result({ ...ok, QUEUE_RUN: '', QUEUE_TESTS_RESULT: 'skipped' })).toBe(1);
    expect(
      result({
        ...ok,
        QUEUE_PATHS_RESULT: 'failure',
        QUEUE_RUN: '',
        QUEUE_TESTS_RESULT: 'skipped',
      }),
    ).toBe(1);
    expect(result({ ...ok, QUEUE_TESTS_RESULT: 'failure' })).toBe(1);
    expect(result({ ...ok, QUEUE_TESTS_RESULT: 'cancelled' })).toBe(1);
    expect(result({ ...ok, TEST: 'cancelled' })).toBe(1);
  });

  it('queue-paths and queue-tests: timeouts, needs, if and the command (decision 19)', () => {
    const paths = block('queue-paths');
    expect(paths).toContain('timeout-minutes: 3');
    expect(paths).not.toContain('setup-deps');
    expect(paths).toContain('GH_TOKEN: ${{ github.token }}');
    expect(paths).toContain('--paginate');
    expect(paths).toContain('node scripts/ci/queuePaths.mjs');
    expect(paths).toContain('$GITHUB_OUTPUT');
    const queue = block('queue-tests');
    expect(queue).toContain('needs: queue-paths');
    expect(queue).toContain("if: needs.queue-paths.outputs.run == 'true'");
    expect(queue).toContain('./.github/actions/setup-deps');
    expect(queue).toContain('run: npm run test:queue');
    expect(queue).not.toContain('--coverage');
    expect(queue).toMatch(/timeout-minutes: \d+/);
    expect(pkg.scripts['test:queue']).toBe('vitest run --project queue');
  });

  it('no PR data is interpolated into a run: of queue-paths or check (it goes through env:)', () => {
    for (const name of ['queue-paths', 'check']) {
      // The job's `outputs: run: ${{ … }}` is not a step; only the `run:` steps are checked.
      for (const body of runBodies(block(name)).filter(
        (text) => !text.startsWith('${{'),
      )) {
        expect(body, name).not.toMatch(/\$\{\{/);
      }
    }
  });

  it('every new job keeps the ref and Node 22 without .nvmrc; artifacts carry shard and label', () => {
    for (const name of ['static', 'test', 'coverage', 'build', 'e2e-shard']) {
      const job = block(name);
      expect(job, name).toContain('ref: ${{ inputs.ref }}');
    }
    expect(setupAction).toContain(
      "node-version: ${{ hashFiles('.nvmrc') == '' && '22' || '' }}",
    );
    const blobs = block('test');
    expect(blobs).toMatch(
      /name: vitest-blob\$\{\{ inputs\.label && format\('-\{0\}', inputs\.label\) \|\| '' \}\}-\$\{\{ matrix\.shard \}\}/,
    );
    expect(block('coverage')).toMatch(/pattern: vitest-blob\$\{\{ inputs\.label/);
  });

  it('build and build:mcp do not repeat tsc (the types stay in typecheck)', () => {
    expect(pkg.scripts.build).not.toContain('tsc');
    expect(pkg.scripts['build:mcp']).not.toContain('tsc');
    expect(pkg.scripts.typecheck).toContain('tsc --noEmit -p mcp/tsconfig.json');
    expect(pkg.scripts.lint).toBe('eslint . && prettier --check .');
    expect(pkg.scripts['lint:ci']).toMatch(
      /eslint \. --cache .*prettier --check \. --cache/,
    );
  });

  it('caches: node_modules (npm ci only without a hit), lint and the Playwright browser', () => {
    for (const name of ['static', 'test', 'coverage', 'build', 'e2e-shard']) {
      expect(block(name), name).toContain('uses: ./.github/actions/setup-deps');
    }
    expect(setupAction).toContain('path: node_modules');
    expect(setupAction).toContain("if: steps.modules.outputs.cache-hit != 'true'");
    expect(block('static')).toContain('path: .cache');
    expect(block('e2e-shard')).toContain('path: ~/.cache/ms-playwright');
    expect(block('e2e-shard')).toContain('playwright install-deps chromium');
    expect(read('.gitignore')).toMatch(/^\.cache$/m);
  });

  it('the e2e uses 3 workers on CI and install-deps only runs if Chromium does not open', () => {
    expect(read('playwright.config.ts')).toContain(
      'workers: process.env.CI ? 3 : undefined',
    );
    const e2e = block('e2e-shard');
    expect(e2e).toContain('id: chromium');
    expect(e2e).toMatch(/--headless/);
    expect(e2e).toMatch(/ldd/);
    expect(e2e).toMatch(
      /- if: steps\.chromium\.outputs\.ok != 'true'\n\s+run: npx playwright install-deps chromium/,
    );
    expect(e2e).not.toMatch(/- run: npx playwright install-deps chromium/);
  });

  it('the deploy still looks only at the result of the called ci.yml', () => {
    expect(deploy).toMatch(/checks-main:/);
    expect(deploy).toMatch(/checks-preview:/);
    expect(deploy).not.toMatch(/needs\.(static|coverage)/);
  });
});

// Stage #971, phase 4 (item 73): the Node and dependencies setup block is a composite action.
describe('setup-deps composite action', () => {
  const jobs = ['static', 'test', 'queue-tests', 'coverage', 'build', 'e2e-shard'];

  it('the six jobs use it after the checkout, and none repeats setup-node or npm ci', () => {
    for (const name of jobs) {
      const job = jobOf(ci, name);
      expect(job, name).toContain('uses: ./.github/actions/setup-deps');
      expect(job.indexOf('actions/checkout'), name).toBeLessThan(
        job.indexOf('uses: ./.github/actions/setup-deps'),
      );
      expect(job, name).not.toContain('actions/setup-node');
      expect(job, name).not.toMatch(/run: npm ci/);
    }
    expect(ci.match(/uses: \.\/\.github\/actions\/setup-deps/g)).toHaveLength(6);
  });

  it('the action is composite, keeps the cache keys and does not restore the npm cache for nothing', () => {
    expect(setupAction).toContain('using: composite');
    expect(setupAction).toContain(
      "key: node-modules-${{ runner.os }}-${{ steps.node.outputs.node-version }}-${{ hashFiles('package-lock.json') }}",
    );
    expect(setupAction).toContain('run: npm ci');
    expect(setupAction).toMatch(/shell: bash/);
    expect(setupAction).not.toMatch(/^\s+cache: npm/m);
    expect(ci).not.toMatch(/^\s+cache: npm/m);
  });

  it('the names of the required checks do not change', () => {
    for (const name of ['check', 'e2e', 'epic']) {
      expect(ci).toMatch(new RegExp(`^ {2}${name}:\\n`, 'm'));
      expect(jobOf(ci, name)).not.toMatch(/^ {4}name:/m);
    }
  });
});

// Stage #971, phase 4 (item 72): the epic name is compared without regex and the API failure shows up.
describe('ci.yml: epic changelog and DS without regex and without masking an API failure', () => {
  const epic = jobOf(ci, 'epic');
  for (const [title, next] of [
    ['Changelog updated', 'Design system recorded'],
    ['Design system recorded', 'The MCP stable release'],
  ] as const) {
    const step = epic.slice(epic.indexOf(title), epic.indexOf(next));

    it(`${title}: uses grep -qxF and fails the step with the gh api message`, () => {
      expect(step).toContain('grep -qxF "$name.md"');
      expect(step).not.toMatch(/grep -qxE/);
      expect(step).toMatch(/if ! files="\$\(gh api /);
      expect(step).toContain('Could not list the files of PR');
      expect(step).toContain('$files');
    });
  }
});

// Stage #971, phase 4 (items 74 and 75, decision 10): per-job permissions and Deploy without cancelling the deploy.
describe('deploy.yml: permissions and concurrency', () => {
  it('the workflow level is only contents: read; pages: write and id-token: write stay in the deploy job', () => {
    const top = deploy.slice(deploy.indexOf('\npermissions:'), deploy.indexOf('\njobs:'));
    expect(top).toMatch(/^permissions:\n {2}contents: read\n/m);
    expect(top).not.toMatch(/^ {2}(pages|id-token):/m);
    const job = jobOf(deploy, 'deploy');
    expect(job).toMatch(
      /permissions:\n {6}contents: read\n {6}pages: write\n {6}id-token: write/,
    );
    for (const name of ['plan', 'build', 'checks-main', 'checks-preview']) {
      expect(jobOf(deploy, name), name).not.toMatch(/pages: write|id-token/);
    }
  });

  it('the deploy job has the pages group without cancel-in-progress; the rest of the pipeline does not use that group', () => {
    const job = jobOf(deploy, 'deploy');
    expect(job).toMatch(/concurrency:\n {6}group: pages\n {6}cancel-in-progress: false/);
    const rest = deploy.replace(job, '');
    expect(rest).not.toMatch(/group: pages\n/);
  });

  it('the plan/build phase still cancels the superseded run, in a group of its own', () => {
    const build = jobOf(deploy, 'build');
    expect(build).toMatch(
      /concurrency:\n {6}group: pages-build\n {6}cancel-in-progress: true/,
    );
    const top = deploy.slice(deploy.indexOf('\npermissions:'), deploy.indexOf('\njobs:'));
    expect(top).not.toContain('concurrency:');
  });
});

// Stage #971, phase 4 (items 76 to 79, decision 11): MCP pre-releases.
describe('mcp-prerelease.yml', () => {
  const pre = read('.github/workflows/mcp-prerelease.yml');

  it('the workflow level is contents: read; only the publishing jobs and the cleanup write', () => {
    const top = pre.slice(pre.indexOf('\npermissions:'), pre.indexOf('\njobs:'));
    expect(top).toMatch(/^permissions:\n {2}contents: read\n/m);
    for (const name of ['snapshot-build', 'rc-build']) {
      expect(jobOf(pre, name), name).toMatch(/permissions:\n {6}contents: read\n/);
      expect(jobOf(pre, name), name).not.toContain('contents: write');
    }
    for (const name of ['snapshot-publish', 'rc-publish', 'cleanup']) {
      expect(jobOf(pre, name), name).toMatch(/permissions:\n {6}contents: write\n/);
    }
  });

  it('the PR code is built without a persisted credential and the publishing job does no checkout', () => {
    for (const name of ['snapshot-build', 'rc-build']) {
      const job = jobOf(pre, name);
      expect(job, name).toContain('persist-credentials: false');
      expect(job, name).toContain('actions/upload-artifact');
      expect(job, name).not.toMatch(/gh release (create|upload|edit|delete)/);
    }
    for (const name of ['snapshot-publish', 'rc-publish']) {
      const job = jobOf(pre, name);
      expect(job, name).not.toContain('actions/checkout');
      expect(job, name).not.toMatch(/npm (ci|run|test)/);
      expect(job, name).toContain('actions/download-artifact');
      expect(job, name).toMatch(/needs: [a-z]+-build/);
    }
  });

  it('the snapshot and the cleanup of the same PR share the group and cancel what is in progress', () => {
    const concurrency = pre.slice(pre.indexOf('\nconcurrency:'), pre.indexOf('\njobs:'));
    expect(concurrency).toContain('mcp-snapshot-pr{0}');
    expect(concurrency).toContain('github.event.pull_request.number');
    expect(concurrency).toMatch(/cancel-in-progress: true/);
    expect(jobOf(pre, 'cleanup')).not.toMatch(/concurrency:/);
  });

  it('the rc uses the same group on the PR and on workflow_dispatch (branch name, without refs/heads/)', () => {
    for (const name of ['rc-build', 'rc-publish']) {
      const job = jobOf(pre, name);
      expect(job, name).toContain(
        'group: mcp-rc-${{ github.event.pull_request.base.ref || github.ref_name }}',
      );
      expect(job, name).toMatch(/cancel-in-progress: false/);
      expect(job, name).not.toMatch(/group: mcp-rc-[^\n]*github\.ref\b/);
    }
  });

  it('the publishing jobs check the exact set of artifact files before publishing', () => {
    for (const name of ['snapshot-publish', 'rc-publish']) {
      const job = jobOf(pre, name);
      expect(job, name).toContain('Check the downloaded files');
      for (const file of [
        'AGENTS.mapping.md',
        'SKILL.md',
        'mapping-mcp.js',
        'mapping-signature.mjs',
        'setup.sh',
        'watch-comments.mjs',
      ]) {
        expect(job, `${name} ${file}`).toContain(`${file} ${file}.sha256`);
      }
      expect(job.indexOf('Check the downloaded files'), name).toBeLessThan(
        job.indexOf('gh release create'),
      );
    }
  });

  it('the list of expected files follows alphabetical order (LC_ALL=C) and the notes cite the extractor', () => {
    for (const name of ['snapshot-publish', 'rc-publish']) {
      const job = jobOf(pre, name);
      const expected = /expected="([^"]+)"/.exec(job)?.[1]?.split(' ') ?? [];
      expect(expected, name).toContain('mapping-signature.mjs.sha256');
      expect([...expected].sort(), name).toEqual(expected);
    }
    expect(pre.match(/mapping-signature\.mjs/g)?.length).toBeGreaterThan(8);
  });

  it('the PR number enters run: only through env:', () => {
    for (const body of runBodies(pre)) expect(body).not.toContain('${{');
  });

  // Issue #2905: a canceled run leaves a draft `mcp-snapshot-pr<N>` with no tag, and the
  // `PATCH git/refs/tags` of the "already exists" branch then fails with 422 on every later push.
  it('the snapshot deletes a draft release with no tag before the "already exists" branch', () => {
    const job = jobOf(pre, 'snapshot-publish');
    // The exact (singular) lookup: `git/refs/tags/<name>` matches by prefix. Only a 404 deletes.
    const tagCheck = job.indexOf('git/ref/tags/${tag}"');
    expect(job).toContain("grep -q 'HTTP 404'");
    const orphanDelete = job.indexOf('gh release delete "$tag"');
    const patch = job.indexOf('-X PATCH');
    expect(tagCheck, 'the tag is looked up').toBeGreaterThan(-1);
    expect(orphanDelete, 'the orphan draft is deleted').toBeGreaterThan(tagCheck);
    expect(patch, 'the tag is only moved after that').toBeGreaterThan(orphanDelete);
    expect(
      job.indexOf('gh release view "$tag"'),
      'the release is looked up',
    ).toBeLessThan(orphanDelete);
  });

  it('workspaceAssets runs once per job and there is no sed of the version', () => {
    for (const name of ['snapshot-build', 'rc-build']) {
      const job = jobOf(pre, name);
      expect(job.match(/workspaceAssets\.mjs/g) ?? [], name).toHaveLength(1);
      expect(job, name).toContain(
        'stableRelease.mjs version --version-file mcp/version.ts',
      );
    }
    expect(pre).not.toContain('sed -n "s/.*SERVER_VERSION');
  });
});

// Stage #971, phase 4 (items 80 to 82): MCP stable release.
describe('mcp-release.yml: rc tags, a tag that shows up midway and one pass per script', () => {
  const release = read('.github/workflows/mcp-release.yml');

  it('the tag push does not match the rcs (mcp-v*-rc.N)', () => {
    expect(release).toMatch(/^ {4}tags: \['mcp-v\*', '!mcp-v\*-\*'\]$/m);
  });

  it('no step only emits ::notice::; a tag that shows up midway only attaches', () => {
    expect(release).not.toContain('::notice::');
    expect(release).not.toContain('appeared during the run; only attaches');
    expect(release).toMatch(/gh release view/);
    expect(release).toMatch(/gh release upload [^\n]*--clobber/);
  });

  it('workspaceAssets runs once and the version comes from readServerVersion (no sed)', () => {
    expect(release.match(/workspaceAssets\.mjs/g)).toHaveLength(1);
    expect(release).toContain('stableRelease.mjs version --version-file mcp/version.ts');
    expect(release).not.toContain('sed -n "s/.*SERVER_VERSION');
  });
});

// Bug #3133: the rc cleanup is its own job, on every push to main, by ancestry and not by version.
describe('mcp-release.yml: the rc cleanup is its own job', () => {
  const release = read('.github/workflows/mcp-release.yml');
  const start = release.indexOf('\n  cleanup-rcs:');
  const releaseJob = release.slice(release.indexOf('\n  release:'), start);
  const cleanup = release.slice(start);

  it('moves out of the release job and runs on every push to main, even when release is skipped', () => {
    expect(start).toBeGreaterThan(0);
    expect(releaseJob).not.toContain('--cleanup-tag');
    expect(cleanup).toContain('needs: [decide, release]');
    expect(cleanup).toContain(
      "if: always() && github.event_name == 'push' && github.ref == 'refs/heads/main' && needs.release.result != 'failure' && needs.release.result != 'cancelled'",
    );
    expect(cleanup).toMatch(/permissions:\n {6}contents: write/);
    expect(cleanup).toMatch(/group: mcp-release-cleanup\n {6}cancel-in-progress: false/);
  });

  it('deletes only the rcs (pattern checked first) whose commit is already in main', () => {
    const pattern = "'^mcp-v[0-9]+\\.[0-9]+\\.[0-9]+-rc\\.[0-9]+$'";
    expect(cleanup).toMatch(/fetch-depth: 0\n\s+fetch-tags: true/);
    expect(cleanup.indexOf(pattern)).toBeGreaterThan(0);
    expect(cleanup.indexOf(pattern)).toBeLessThan(
      cleanup.indexOf('git merge-base --is-ancestor'),
    );
    expect(cleanup.indexOf('git merge-base --is-ancestor')).toBeLessThan(
      cleanup.indexOf('gh release delete "$rc" --cleanup-tag --yes'),
    );
    expect(cleanup).toContain('git push origin --delete "refs/tags/$rc"');
    expect(cleanup).not.toContain('mcp-snapshot');
  });
});

// Stage #971, phase 4 (decision 12 of #920): no PR data enters run: by interpolation.
describe('no workflow interpolates PR, input or event data in run:', () => {
  const files = [
    'ci.yml',
    'deploy.yml',
    'mcp-prerelease.yml',
    'mcp-release.yml',
    'preview-on-pr.yml',
    'ci-rerun.yml',
    'tester-api.yml',
  ];
  it.each(files)('%s', (file) => {
    for (const body of runBodies(read(`.github/workflows/${file}`))) {
      expect(body).not.toMatch(
        /\$\{\{[^}]*(github\.event|github\.head_ref|github\.base_ref|inputs\.)/,
      );
    }
  });
});

// Stage #1325, phase CA1 (decision 2): every ci.yml job has a timeout, close to double the longest
// time measured on 2026-11-09, so the required check finishes instead of staying pending. The test
// job was measured again on 2026-12-01 (shards up to 7.9 min): 15 min, then on 2026-12-09 (shard 1 up
// to 14 min, bug #4767): 25 min, then 17 min on 2026-12-10 (stage #4717: five shards, longest run 8.0 min). The build job: 12 min on 2026-12-03 (stage #3560), 20 min on
// 2026-12-04 (bug #4007); the reasoning is in the ci.yml header.
describe('timeout-minutes on every ci.yml job', () => {
  const table: Record<string, number> = {
    epic: 3,
    static: 4,
    test: 17,
    'queue-paths': 3,
    // Local `npm run test:queue` takes ~85 s and the CI job 1.3 to 1.5 min (stage #4717, decision 5): double, rounded up.
    'queue-tests': 3,
    coverage: 3,
    build: 20,
    check: 2,
    'e2e-shard': 10,
    e2e: 2,
  };
  it.each(Object.entries(table))('%s: %i min', (name, minutes) => {
    expect(jobOf(ci, name)).toMatch(new RegExp(`^ {4}timeout-minutes: ${minutes}$`, 'm'));
  });

  it('the table covers every job in the file', () => {
    const jobsBlock = ci.slice(ci.indexOf('\njobs:\n'));
    const all = [...jobsBlock.matchAll(/^ {2}([a-z0-9-]+):$/gm)].map((m) => m[1]);
    expect(all.sort()).toEqual(Object.keys(table).sort());
  });

  it('the comment records the measurement and the date', () => {
    expect(ci).toMatch(/`timeout-minutes` on every job[\s\S]*2026-11-09/);
    expect(ci).toContain('double the longest time measured');
  });
});

// Stage #4525, phase AT4 (decision 17): the e2e runs in 2 shards (`e2e-shard`) behind an `e2e` aggregator
// that keeps the name the ruleset and the Deploy require.
describe('e2e in shards behind an e2e aggregator (stage #4525)', () => {
  const shard = jobOf(ci, 'e2e-shard');
  const aggregator = jobOf(ci, 'e2e');

  it('e2e-shard is a simple list matrix of 2 shards, without fail-fast', () => {
    expect(shard).toMatch(
      /^ {4}strategy:\n {6}fail-fast: false\n {6}matrix:\n {8}shard: \[1, 2\]\n/m,
    );
  });

  it('e2e-shard keeps the steps of the old e2e job and runs its half of the specs', () => {
    expect(shard).toContain('uses: ./.github/actions/setup-deps');
    expect(shard).toContain('ref: ${{ inputs.ref }}');
    expect(shard).toContain('path: ~/.cache/ms-playwright');
    expect(shard).toContain('id: chromium');
    expect(shard).toMatch(/^ {6}- run: npm run build$/m);
    expect(shard).toMatch(
      /^ {6}- run: npm run test:e2e -- --shard=\$\{\{ matrix\.shard \}\}\/2$/m,
    );
    expect(shard).not.toMatch(/npm run test:e2e$/m);
  });

  it('the report artifact is named per shard (and per label)', () => {
    expect(shard).toMatch(
      /name: playwright-report\$\{\{ inputs\.label && format\('-\{0\}', inputs\.label\) \|\| '' \}\}-\$\{\{ matrix\.shard \}\}/,
    );
    expect(shard).toContain('if: failure()');
  });

  it('the e2e aggregator needs the shards, always runs and fails unless every shard succeeded', () => {
    expect(aggregator).toMatch(/^ {4}needs: \[e2e-shard\]$/m);
    expect(aggregator).toContain('if: ${{ always() }}');
    expect(aggregator).toContain('join(needs.*.result');
    expect(aggregator).toContain('!= "success"');
    expect(aggregator).toContain('exit 1');
    expect(aggregator).not.toContain('npm run');
    expect(aggregator).not.toContain('actions/checkout');
  });

  it('check does not wait for the e2e (they stay parallel; the Deploy requires both)', () => {
    expect(jobOf(ci, 'check')).toMatch(
      /needs: \[static, test, coverage, build, queue-paths, queue-tests\]/,
    );
  });

  it('the header comment records the shards, the measured times and #3259', () => {
    const header = ci.slice(0, ci.indexOf('\njobs:\n'));
    expect(header).toContain('e2e-shard');
    expect(header).toMatch(/e2e-shard[\s\S]*measured/);
    expect(header).not.toMatch(/PLACEHOLDER/);
    expect(header).toMatch(/shard 1 and [\d.]+ min in shard 2/);
    expect(header).toContain('#3259');
    expect(header).toContain('stage #3160');
  });
});

// Stage #4973, phase DM1 (decisions 4 to 6): the `dist/index.html size` step measures and never fails.
describe('step "dist/index.html size"', () => {
  const build = jobOf(ci, 'build');
  const stepAt = build.indexOf('- name: dist/index.html size');
  const step = build.slice(stepAt);

  it('is the last step of the build job', () => {
    expect(stepAt).toBeGreaterThan(-1);
    expect(build.indexOf('npm run build:mcp')).toBeLessThan(stepAt);
    expect(build.indexOf('npm run build:viewer')).toBeLessThan(stepAt);
    expect(step.match(/^ {6}- /gm)).toBeNull();
  });

  it('never fails the job: no exit 1, no ::error and no ceiling (#4975, stage #4973)', () => {
    expect(step).not.toContain('exit 1');
    expect(step).not.toContain('::error');
    expect(step).not.toContain('distBudget.mjs');
    expect(step).not.toContain('dist-budget.json');
  });

  it('measures the base: the PR base sha, a worktree, the lockfile comparison and the script', () => {
    expect(step).toContain('${{ github.event.pull_request.base.sha }}');
    expect(step).toContain('git worktree add --detach');
    expect(step).toContain('git diff --quiet "$BASE_SHA" HEAD -- package-lock.json');
    expect(step).toContain('ln -s "$PWD/node_modules"');
    expect(step).toContain('npm ci');
    expect(step).toMatch(
      /node scripts\/ci\/distSize\.mjs .* \|\| echo "::warning file=dist\/index\.html::distSize\.mjs failed \(exit \$\?\)"/,
    );
  });

  it('cites stage #4973 and says it never fails', () => {
    const above = build.slice(0, stepAt);
    expect(above.slice(above.lastIndexOf('# Last step of the job'))).toContain('#4973');
    expect(above).toContain('never fails the job');
  });
});

// The step's `run:`, extracted from ci.yml and run with `bash` on a temp folder with `git` and `npm` stubs.
describe('step "dist/index.html size": run with bash', () => {
  const build = jobOf(ci, 'build');
  const stepAt = build.indexOf('- name: dist/index.html size');
  const lines = build.slice(stepAt).split('\n');
  const runAt = lines.findIndex((l) => /^ {8}run: \|$/.test(l));
  const body = lines
    .slice(runAt + 1)
    .filter((l, i, all) => l.trim() !== '' || all.slice(i).some((x) => x.trim() !== ''))
    .map((l) => l.replace(/^ {10}/, ''))
    .join('\n');
  const SIZE = 1000;

  const stubs = (baseBytes: number | null, lockSame = true): Record<string, string> => ({
    git: [
      '#!/bin/sh',
      'case "$1" in',
      '  fetch) exit 0 ;;',
      '  worktree) mkdir -p "$4"; exit 0 ;;',
      `  diff) exit ${lockSame ? 0 : 1} ;;`,
      'esac',
      'exit 0',
    ].join('\n'),
    npm: [
      '#!/bin/sh',
      `if [ "$1" = run ] && [ "$2" = build ]; then`,
      baseBytes === null
        ? '  exit 1'
        : `  mkdir -p dist && head -c ${baseBytes} /dev/zero > dist/index.html; exit 0`,
      'fi',
      'echo "npm $*" >> "$STUB_LOG"',
      'exit 0',
    ].join('\n'),
  });

  const runStep = (
    baseSha: string,
    bins: Record<string, string>,
  ): { status: number; out: string; summary: string; log: string } => {
    const dir = mkdtempSync(path.join(tmpdir(), 'dist-step-'));
    try {
      mkdirSync(path.join(dir, 'dist'), { recursive: true });
      mkdirSync(path.join(dir, 'scripts/ci'), { recursive: true });
      mkdirSync(path.join(dir, 'bin'));
      writeFileSync(path.join(dir, 'dist/index.html'), 'x'.repeat(SIZE));
      copyFileSync('scripts/ci/distSize.mjs', path.join(dir, 'scripts/ci/distSize.mjs'));
      for (const [name, text] of Object.entries(bins)) {
        writeFileSync(path.join(dir, 'bin', name), text, { mode: 0o755 });
      }
      const summary = path.join(dir, 'summary.md');
      const log = path.join(dir, 'stub.log');
      writeFileSync(summary, '');
      writeFileSync(log, '');
      writeFileSync(path.join(dir, 'step.sh'), body);
      const r = spawnSync('bash', ['-e', '-o', 'pipefail', 'step.sh'], {
        cwd: dir,
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${path.join(dir, 'bin')}:${process.env.PATH}`,
          GITHUB_STEP_SUMMARY: summary,
          RUNNER_TEMP: dir,
          STUB_LOG: log,
          BASE_SHA: baseSha,
        },
      });
      return {
        status: r.status ?? -1,
        out: r.stdout,
        summary: readFileSync(summary, 'utf8'),
        log: readFileSync(log, 'utf8'),
      };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it('with no base (not a pull request): ends 0 and the summary says it was not measured', () => {
    const r = runStep('', stubs(SIZE));
    expect(r.status).toBe(0);
    expect(r.summary).toContain(`${SIZE} bytes (1.0 KiB).`);
    expect(r.summary).toContain('Base: not measured (not a pull request).');
    expect(r.out).not.toContain('::warning');
  });

  it('with a base build that fails: ends 0, not measured, no warning', () => {
    const r = runStep('abcdef1234567', stubs(null));
    expect(r.status).toBe(0);
    expect(r.summary).toContain('Base: not measured (build of the base failed).');
    expect(r.out).not.toContain('::warning');
  });

  it('with a base bigger than the PR (a shrink): ends 0, negative growth, no warning', () => {
    const r = runStep('abcdef1234567', stubs(SIZE + 200 * 1024));
    expect(r.status).toBe(0);
    expect(r.summary).toContain('Base abcdef1:');
    expect(r.summary).toContain('growth -204800 bytes');
    expect(r.out).not.toContain('::warning');
  });

  it('with a base 200 KiB smaller: ends 0 and the ::warning is in the output', () => {
    // The temp `dist/index.html` is SIZE bytes; a base of 0 bytes gives a growth of SIZE, so the test
    // inflates the file through a `git` stub that runs before the script reads it.
    const bins = stubs(0);
    bins.git = (bins.git ?? '').replace(
      'fetch) exit 0 ;;',
      `fetch) head -c ${200 * 1024} /dev/zero > dist/index.html; exit 0 ;;`,
    );
    const r = runStep('abcdef1234567', bins);
    expect(r.status).toBe(0);
    expect(
      r.out.match(/::warning file=dist\/index\.html::dist\/index\.html grew/g),
    ).toHaveLength(1);
    expect(r.summary).toContain('growth +204800 bytes (+200.0 KiB).');
  });

  it('with a changed package-lock.json: runs `npm ci` in the base worktree', () => {
    const r = runStep('abcdef1234567', stubs(SIZE, false));
    expect(r.status).toBe(0);
    expect(r.log).toContain('npm ci');
  });

  it('with an unchanged package-lock.json: no `npm ci`', () => {
    const r = runStep('abcdef1234567', stubs(SIZE, true));
    expect(r.status).toBe(0);
    expect(r.log).not.toContain('npm ci');
  });
});

// Stage #1325, phase CA1 (decisions 3 and 4): rerun after an abandoned runner.
describe('ci-rerun.yml', () => {
  const rerun = read('.github/workflows/ci-rerun.yml');

  it('triggers by workflow_run of the CI, when completed', () => {
    expect(rerun).toMatch(/^name: 'CI: rerun after an abandoned runner'$/m);
    expect(rerun).toMatch(
      /^ {2}workflow_run:\n {4}workflows: \[CI\]\n {4}types: \[completed\]/m,
    );
  });

  it("the job's if: has the five conditions", () => {
    for (const condition of [
      "github.event.workflow_run.conclusion == 'failure'",
      "github.event.workflow_run.event == 'pull_request'",
      'github.event.workflow_run.head_repository.full_name == github.repository',
      'github.event.workflow_run.run_attempt == 1',
      "github.event.workflow_run.actor.login != 'dependabot[bot]'",
    ]) {
      expect(rerun).toContain(condition);
    }
  });

  it('permissions only on the job, none at the top', () => {
    expect(rerun).not.toMatch(/^permissions:/m);
    expect(rerun).toMatch(/^ {4}permissions:\n {6}contents: read\n {6}actions: write$/m);
  });

  it('checkout of main without PR code, only ci.yml and scripts/ci', () => {
    expect(rerun).toContain('ref: main');
    expect(rerun).toContain('sparse-checkout');
    expect(rerun).toContain('.github/workflows/ci.yml');
    expect(rerun).toContain('scripts/ci');
    expect(rerun).not.toMatch(/head_sha|head_branch|head_ref/);
  });

  it('reads the jobs, decides through the script and reruns only the failed ones', () => {
    expect(rerun).toContain('actions/runs/$RUN_ID/jobs?filter=latest&per_page=100');
    expect(rerun).toContain(
      'node scripts/ci/ciRerun.mjs decide --ci .github/workflows/ci.yml --jobs',
    );
    expect(rerun).toContain('gh run rerun "$RUN_ID" --failed --repo "$REPO"');
    expect(rerun).toContain('reruns: abandoned');
    expect(rerun).toContain('does not rerun:');
  });

  it('the summary always goes out, even when decide fails', () => {
    const summary = rerun.slice(rerun.indexOf('- name: Summary'));
    expect(summary).toMatch(/^ {8}if: always\(\)$/m);
    expect(summary).toContain('OUTCOME: ${{ steps.decide.outcome }}');
  });

  it('3 min timeout and concurrency per run, without cancelling', () => {
    expect(rerun).toMatch(/^ {4}timeout-minutes: 3$/m);
    expect(rerun).toMatch(/group: ci-rerun-\$\{\{ github\.event\.workflow_run\.id \}\}/);
    expect(rerun).toMatch(/cancel-in-progress: false/);
  });
});
