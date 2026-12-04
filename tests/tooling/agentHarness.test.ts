// @vitest-environment node
// Stage #3442 (H2, decision 11): parity between .agents/skills/ and .claude/skills/ symlinks,
// Agent Skills frontmatter validation, and CLAUDE.md -> AGENTS.md root link.
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const AGENTS_SKILLS_DIR = '.agents/skills';
const CLAUDE_SKILLS_DIR = '.claude/skills';
const SKILL_NAME_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const AGENT_SKILLS_KEYS = new Set([
  'name',
  'description',
  'license',
  'compatibility',
  'metadata',
  'allowed-tools',
]);

/** Harness-only frontmatter keys allowed with an explicit reason (empty today). */
const HARNESS_ONLY_KEYS: Readonly<Record<string, string>> = {};

function parseFrontmatter(text: string): Record<string, string> {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  const block = m?.[1];
  if (block === undefined) throw new Error('Missing YAML frontmatter');
  const out: Record<string, string> = {};
  for (const line of block.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim();
    const rawValue = line.slice(colon + 1).trim();
    let value: string;
    if (rawValue.startsWith('"')) {
      if (!rawValue.endsWith('"') || rawValue.length < 2) {
        throw new Error(`Unclosed double-quoted YAML frontmatter value for "${key}"`);
      }
      value = JSON.parse(rawValue) as string;
    } else if (rawValue.startsWith("'")) {
      if (!/^'(?:[^']|'')*'$/.test(rawValue)) {
        throw new Error(`Malformed single-quoted YAML frontmatter value for "${key}"`);
      }
      value = rawValue.slice(1, -1).replaceAll("''", "'");
    } else {
      if (/(^|\s)#/.test(rawValue)) {
        throw new Error(
          `Unquoted YAML frontmatter value for "${key}" contains " #", which starts a YAML comment`,
        );
      }
      value = rawValue;
    }
    out[key] = value;
  }
  return out;
}

describe('multi-harness layout and Agent Skills frontmatter (#3442, H2)', () => {
  it('CLAUDE.md is a relative symlink to AGENTS.md', () => {
    expect(lstatSync('CLAUDE.md').isSymbolicLink()).toBe(true);
    expect(readlinkSync('CLAUDE.md')).toBe('AGENTS.md');
    expect(readFileSync('CLAUDE.md', 'utf8')).toBe(readFileSync('AGENTS.md', 'utf8'));
  });

  it('every folder in .agents/skills/ has SKILL.md and exact symlink parity with .claude/skills/', () => {
    expect(existsSync(AGENTS_SKILLS_DIR)).toBe(true);
    const agentEntries = readdirSync(AGENTS_SKILLS_DIR).sort();
    const claudeEntries = readdirSync(CLAUDE_SKILLS_DIR).sort();
    expect(agentEntries.length).toBeGreaterThan(0);
    expect(claudeEntries).toEqual(agentEntries);

    for (const name of agentEntries) {
      const agentDir = join(AGENTS_SKILLS_DIR, name);
      const claudeLink = join(CLAUDE_SKILLS_DIR, name);
      expect(lstatSync(agentDir).isDirectory(), agentDir).toBe(true);
      expect(existsSync(join(agentDir, 'SKILL.md')), `${agentDir}/SKILL.md`).toBe(true);
      expect(lstatSync(claudeLink).isSymbolicLink(), claudeLink).toBe(true);
      expect(readlinkSync(claudeLink), claudeLink).toBe(`../../.agents/skills/${name}`);
    }
  });

  it('every SKILL.md has valid Agent Skills frontmatter (name, description, allowed keys)', () => {
    const skillDirs = [AGENTS_SKILLS_DIR, 'examples/workspace/.agents/skills'];
    for (const baseDir of skillDirs) {
      const entries = readdirSync(baseDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort();
      expect(entries.length, baseDir).toBeGreaterThan(0);
      for (const dirName of entries) {
        const skillPath = join(baseDir, dirName, 'SKILL.md');
        const fm = parseFrontmatter(readFileSync(skillPath, 'utf8'));
        const name = fm.name ?? '';
        const description = fm.description ?? '';
        expect(name, skillPath).toBe(dirName);
        expect(name, skillPath).toMatch(SKILL_NAME_RE);
        expect(name.length, skillPath).toBeLessThanOrEqual(64);
        expect(description.length, skillPath).toBeGreaterThan(0);
        expect(description.length, skillPath).toBeLessThanOrEqual(1024);
        for (const key of Object.keys(fm)) {
          const allowed = AGENT_SKILLS_KEYS.has(key) || key in HARNESS_ONLY_KEYS;
          expect(allowed, `${skillPath}: unexpected frontmatter key "${key}"`).toBe(true);
        }
      }
    }
  });

  it('frontmatter parser rejects unquoted YAML comments and malformed quotes while accepting quoted # values', () => {
    expect(() =>
      parseFrontmatter('---\nname: x\ndescription: run /cmd #<n>\n---\n'),
    ).toThrow(/YAML comment/);
    expect(() =>
      parseFrontmatter('---\nname: x\ndescription: run /cmd\t#<n>\n---\n'),
    ).toThrow(/YAML comment/);
    expect(() => parseFrontmatter('---\nname: x\ndescription: #leading\n---\n')).toThrow(
      /YAML comment/,
    );
    expect(() => parseFrontmatter('---\nname: x\ndescription: "unclosed\n---\n')).toThrow(
      /Unclosed/,
    );
    expect(() =>
      parseFrontmatter("---\nname: x\ndescription: 'don't #1'\n---\n"),
    ).toThrow(/Malformed/);
    expect(
      parseFrontmatter("---\nname: x\ndescription: 'run /cmd #<n>'\n---\n").description,
    ).toBe('run /cmd #<n>');
    expect(
      parseFrontmatter('---\nname: x\ndescription: "run /cmd #<n>"\n---\n').description,
    ).toBe('run /cmd #<n>');
  });
});

/** Claude Code & GitHub MCP tool identifiers that must not appear outside `### Harness mapping`. */
const HARNESS_TOOL_PATTERNS: ReadonlyArray<{ name: string; re: RegExp }> = [
  { name: 'AskUserQuestion', re: /\bAskUserQuestion\b/ },
  { name: 'PushNotification', re: /\bPushNotification\b/ },
  { name: 'ToolSearch', re: /\bToolSearch\b/ },
  { name: 'SendMessage', re: /\bSendMessage\b/ },
  { name: '`Agent`', re: /`Agent`/ },
  { name: 'create_session', re: /\bcreate_session\b/ },
  { name: 'send_message', re: /\bsend_message\b/ },
  { name: 'get_session', re: /\bget_session\b/ },
  { name: 'list_sessions', re: /\blist_sessions\b/ },
  { name: 'list_events', re: /\blist_events\b/ },
  { name: 'list_environments', re: /\blist_environments\b/ },
  { name: 'set_session_title', re: /\bset_session_title\b/ },
  { name: 'archive_session', re: /\barchive_session\b/ },
  { name: 'send_later', re: /\bsend_later\b/ },
  { name: 'create_trigger', re: /\bcreate_trigger\b/ },
  { name: 'delete_trigger', re: /\bdelete_trigger\b/ },
  { name: 'get_trigger', re: /\bget_trigger\b/ },
  { name: 'list_triggers', re: /\blist_triggers\b/ },
  { name: 'update_trigger', re: /\bupdate_trigger\b/ },
  { name: 'ArtifactData', re: /\bArtifactData\b/ },
  { name: '`Artifact`', re: /`Artifact`/ },
  { name: 'list_issues', re: /\blist_issues\b/ },
  { name: 'issue_read', re: /\bissue_read\b/ },
  { name: 'issue_write', re: /\bissue_write\b/ },
  { name: 'sub_issue_write', re: /\bsub_issue_write\b/ },
  { name: 'get_sub_issues', re: /\bget_sub_issues\b/ },
  { name: 'add_issue_comment', re: /\badd_issue_comment\b/ },
  { name: 'create_pull_request', re: /\bcreate_pull_request\b/ },
  { name: 'update_pull_request', re: /\bupdate_pull_request\b/ },
  { name: 'merge_pull_request', re: /\bmerge_pull_request\b/ },
  { name: 'pull_request_read', re: /\bpull_request_read\b/ },
  { name: 'actions_list', re: /\bactions_list\b/ },
  { name: 'actions_run_trigger', re: /\bactions_run_trigger\b/ },
  { name: 'get_release_by_tag', re: /\bget_release_by_tag\b/ },
  { name: 'mcp__github__', re: /\bmcp__github__/ },
  { name: 'mcp__claude-code-remote__', re: /\bmcp__claude-code-remote__/ },
];

function extractPortableVocabulary(): Set<string> {
  const doc = readFileSync('docs/HARNESSES.md', 'utf8');
  const start = doc.indexOf('## Portable actions');
  if (start < 0) return new Set();
  const rest = doc.slice(start + '## Portable actions'.length);
  const next = rest.indexOf('\n## ');
  const sec = next < 0 ? rest : rest.slice(0, next);
  const actions = new Set<string>();
  for (const line of sec.split('\n')) {
    const m = line.match(/^\|\s*`([a-z][a-z0-9-]+)`\s*\|/);
    if (m?.[1]) actions.add(m[1]);
  }
  return actions;
}

function splitMapping(skillText: string): {
  mapping: string;
  outsideMapping: string;
  actions: string[];
} {
  const firstH2 = skillText.indexOf('\n## ');
  const head = firstH2 < 0 ? skillText : skillText.slice(0, firstH2);
  const mapStart = head.indexOf('### Harness mapping');
  if (mapStart < 0) {
    return { mapping: '', outsideMapping: skillText, actions: [] };
  }
  const mapEnd = firstH2 < 0 ? skillText.length : firstH2;
  const mapping = skillText.slice(mapStart, mapEnd);
  const outsideMapping = skillText.slice(0, mapStart) + skillText.slice(mapEnd);
  const actions: string[] = [];
  for (const line of mapping.split('\n')) {
    const m = line.match(/^\|\s*`([a-z][a-z0-9-]+)`\s*\|/);
    if (m?.[1]) actions.push(m[1]);
  }
  return { mapping, outsideMapping, actions };
}

function findLeakedTools(text: string): string[] {
  const sanitized = text
    .replaceAll('--fonte get_session', '--fonte <source>')
    .replaceAll(
      'SPAWN recusado: create_session <short reason>',
      'SPAWN recusado: <source> <short reason>',
    )
    .replaceAll(
      'medida de contexto divergente (aviso <n> mil, get_session <ctx> mil)',
      'medida de contexto divergente (aviso <n> mil, <source> <ctx> mil)',
    );
  return HARNESS_TOOL_PATTERNS.filter((p) => p.re.test(sanitized)).map((p) => p.name);
}

describe('portable actions vocabulary and skill mappings (#3442, H3)', () => {
  it('docs/HARNESSES.md defines the portable actions vocabulary', () => {
    const vocab = extractPortableVocabulary();
    for (const action of [
      'ask-owner',
      'notify-owner',
      'spawn-subagent',
      'message-subagent',
      'spawn-session',
      'message-session',
      'read-session',
      'name-session',
      'stop-session',
      'archive-session',
      'schedule-wakeup',
      'cancel-wakeup',
      'schedule-recurring',
      'publish-page',
      'load-tool',
      'watch-pr',
    ]) {
      expect(vocab.has(action), `missing action "${action}" in docs/HARNESSES.md`).toBe(
        true,
      );
    }
  });

  it('spec-author names no harness tool at all', () => {
    const text = readFileSync('.agents/skills/spec-author/SKILL.md', 'utf8');
    expect(findLeakedTools(text)).toEqual([]);
  });

  it('detalhar-backlog has compatibility (<= 500 chars), a valid Harness mapping, and no harness tool outside it', () => {
    const text = readFileSync('.agents/skills/detalhar-backlog/SKILL.md', 'utf8');
    const fm = parseFrontmatter(text);
    const compat = fm.compatibility ?? '';
    expect(compat.length).toBeGreaterThan(0);
    expect(compat.length).toBeLessThanOrEqual(500);

    const vocab = extractPortableVocabulary();
    const { mapping, outsideMapping, actions } = splitMapping(text);
    expect(mapping).toContain('### Harness mapping');
    expect(actions.length).toBeGreaterThan(0);
    for (const action of actions) {
      expect(vocab.has(action), `unknown action "${action}" in detalhar-backlog`).toBe(
        true,
      );
    }
    expect(findLeakedTools(outsideMapping)).toEqual([]);

    // Exact Claude Code parameters preserved in the mapping
    expect(mapping).toContain('`Agent`');
    expect(mapping).toContain('subagent_type: general-purpose');
    expect(mapping).toContain('model: opus');
    expect(mapping).toContain('run_in_background: true');
    expect(mapping).toContain('effort');
    expect(mapping).toContain('`AskUserQuestion`');
    expect(mapping).toContain('`ToolSearch`');
    expect(mapping).toContain('`SendMessage`');
    expect(mapping).toContain('`PushNotification`');
    expect(mapping).toContain('`send_later`');
    expect(mapping).toContain('`delete_trigger`');
    expect(mapping).toContain('`archive_session`');
    expect(text).toContain('state_reason=duplicate');
    expect(text).toContain('Duplicate of #<a>');
  });

  it.each([
    {
      skillName: 'via-rapida',
      claudeTools: [
        '`AskUserQuestion`',
        '`PushNotification`',
        '`ToolSearch`',
        '`create_session`',
        '`get_session`',
        '`send_message`',
        '`Artifact`',
        '`ArtifactData`',
      ],
    },
    {
      skillName: 'session-spawner',
      claudeTools: [
        '`get_session`',
        '`set_session_title`',
        '`create_session`',
        '`send_message`',
        '`PushNotification`',
        '`ToolSearch`',
      ],
    },
    {
      skillName: 'supervisionar-fila',
      claudeTools: [
        '`get_session`',
        '`list_events`',
        '`list_sessions`',
        '`create_session`',
        '`send_message`',
        '`archive_session`',
        '`PushNotification`',
        '`Agent`',
        '`send_later`',
        '`delete_trigger`',
        '`create_trigger`',
        '`get_trigger`',
        '`update_trigger`',
        '`Artifact`',
        '`ArtifactData`',
      ],
    },
  ])(
    '$skillName has compatibility (<= 500 chars, with A9 note), a valid Harness mapping, and no harness tool outside it',
    ({ skillName, claudeTools }) => {
      const text = readFileSync(join(AGENTS_SKILLS_DIR, skillName, 'SKILL.md'), 'utf8');
      const fm = parseFrontmatter(text);
      const compat = fm.compatibility ?? '';
      expect(compat.length, skillName).toBeGreaterThan(0);
      expect(compat.length, skillName).toBeLessThanOrEqual(500);
      expect(compat, skillName).toContain(
        'A harness without session actions or scheduled wake-ups can run a stage pinned to it, but cannot coordinate the queue.',
      );

      const vocab = extractPortableVocabulary();
      const { mapping, outsideMapping, actions } = splitMapping(text);
      expect(mapping, skillName).toContain('### Harness mapping');
      expect(actions.length, skillName).toBeGreaterThan(0);
      const mapped = new Set(actions);
      for (const action of actions) {
        expect(vocab.has(action), `unknown action "${action}" in ${skillName}`).toBe(
          true,
        );
      }
      for (const action of vocab) {
        if (outsideMapping.includes(`\`${action}\``)) {
          expect(
            mapped.has(action),
            `action "${action}" used in ${skillName} body is missing from ### Harness mapping`,
          ).toBe(true);
        }
      }
      expect(findLeakedTools(outsideMapping), skillName).toEqual([]);
      for (const tool of claudeTools) {
        expect(mapping, `${skillName} mapping missing ${tool}`).toContain(tool);
      }
    },
  );

  it('queue-runner has compatibility (<= 500 chars), a Harness mapping of only the runner actions, and no harness tool outside it', () => {
    const text = readFileSync(
      join(AGENTS_SKILLS_DIR, 'queue-runner', 'SKILL.md'),
      'utf8',
    );
    const fm = parseFrontmatter(text);
    expect(fm.name).toBe('queue-runner');
    const compat = fm.compatibility ?? '';
    expect(compat.length).toBeGreaterThan(0);
    expect(compat.length).toBeLessThanOrEqual(500);
    for (const need of ['git', 'gh', 'Node', 'private script']) {
      expect(compat, `compatibility names ${need}`).toContain(need);
    }

    const vocab = extractPortableVocabulary();
    const { mapping, outsideMapping, actions } = splitMapping(text);
    expect(mapping).toContain('### Harness mapping');
    expect([...actions].sort()).toEqual(
      ['message-session', 'read-session', 'schedule-wakeup', 'spawn-subagent'].sort(),
    );
    for (const action of actions) {
      expect(vocab.has(action), `unknown action "${action}" in queue-runner`).toBe(true);
    }
    for (const action of vocab) {
      if (outsideMapping.includes(`\`${action}\``)) {
        expect(
          actions.includes(action),
          `action "${action}" used in queue-runner body is missing from ### Harness mapping`,
        ).toBe(true);
      }
    }
    expect(findLeakedTools(outsideMapping)).toEqual([]);
    for (const tool of ['`Agent`', '`get_session`', '`send_message`', '`send_later`']) {
      expect(mapping, `queue-runner mapping missing ${tool}`).toContain(tool);
    }
    expect(text).toContain('docs/WORKER-PROTOCOL.md');
    for (const re of [
      /gemini/i,
      /antigravity/i,
      /openai/i,
      /codex/i,
      /gpt-?\d/i,
      /\bgrok\b/i,
    ]) {
      expect(text).not.toMatch(re);
    }
  });

  it('implementar-fila has compatibility (<= 500 chars, with A9 note), a valid Harness mapping, and no harness tool outside it', () => {
    const text = readFileSync('.agents/skills/implementar-fila/SKILL.md', 'utf8');
    const fm = parseFrontmatter(text);
    const compat = fm.compatibility ?? '';
    expect(compat.length).toBeGreaterThan(0);
    expect(compat.length).toBeLessThanOrEqual(500);
    expect(compat).toContain(
      'A harness without session actions or scheduled wake-ups can run a stage pinned to it, but cannot coordinate the queue.',
    );

    const vocab = extractPortableVocabulary();
    const { mapping, outsideMapping, actions } = splitMapping(text);
    expect(mapping).toContain('### Harness mapping');
    expect(actions.length).toBeGreaterThan(0);
    const mapped = new Set(actions);
    for (const action of actions) {
      expect(vocab.has(action), `unknown action "${action}" in implementar-fila`).toBe(
        true,
      );
    }

    for (const action of vocab) {
      if (outsideMapping.includes(`\`${action}\``)) {
        expect(
          mapped.has(action),
          `action "${action}" used in implementar-fila body is missing from ### Harness mapping`,
        ).toBe(true);
      }
    }
    expect(findLeakedTools(outsideMapping)).toEqual([]);

    for (const tool of [
      '`AskUserQuestion`',
      '`PushNotification`',
      '`ToolSearch`',
      '`Agent`',
      '`create_session`',
      '`send_message`',
      '`get_session`',
      '`list_sessions`',
      '`list_events`',
      '`list_environments`',
      '`set_session_title`',
      '`archive_session`',
      '`send_later`',
      '`create_trigger`',
      '`delete_trigger`',
      '`Artifact`',
      '`ArtifactData`',
    ]) {
      expect(mapping, `implementar-fila mapping missing ${tool}`).toContain(tool);
    }
  });
});

/** Every action a document uses in backticks, among the portable vocabulary. */
function usedActions(text: string, vocab: Set<string>): string[] {
  return [...vocab].filter((action) => text.includes(`\`${action}\``));
}

describe('docs/FLOW.md and docs/PROCESS.md name portable actions (#3365, PA2)', () => {
  const flowText = readFileSync('docs/FLOW.md', 'utf8');
  const processText = readFileSync('docs/PROCESS.md', 'utf8');
  const { mapping, outsideMapping, actions } = splitMapping(flowText);

  it('docs/FLOW.md has a valid Harness mapping in its intro, linked to the vocabulary', () => {
    const vocab = extractPortableVocabulary();
    expect(mapping).toContain('### Harness mapping');
    expect(mapping).toContain('docs/HARNESSES.md');
    expect(mapping).toContain('#portable-actions');
    expect(mapping).toContain('| Action ');
    expect(mapping).toContain('| Claude Code ');
    expect(mapping).toContain('| Fallback ');
    expect(actions.length).toBeGreaterThan(0);
    for (const action of actions) {
      expect(vocab.has(action), `unknown action "${action}" in docs/FLOW.md`).toBe(true);
    }
    const mapped = new Set(actions);
    for (const action of usedActions(outsideMapping, vocab)) {
      expect(
        mapped.has(action),
        `action "${action}" used in docs/FLOW.md is missing from ### Harness mapping`,
      ).toBe(true);
    }
  });

  it('docs/FLOW.md maps exactly the actions of decision 5 and names GitHub calls as gh api REST', () => {
    expect([...actions].sort()).toEqual(
      [
        'ask-owner',
        'notify-owner',
        'load-tool',
        'spawn-subagent',
        'message-subagent',
        'spawn-session',
        'message-session',
        'read-session',
        'archive-session',
        'schedule-wakeup',
        'schedule-recurring',
        'watch-pr',
      ].sort(),
    );
    expect(mapping).toContain('`gh api`');
    expect(mapping).toContain('no GraphQL');
  });

  it('docs/FLOW.md keeps the exact Claude Code names and parameters in the mapping only', () => {
    for (const tool of [
      '`AskUserQuestion`',
      '`ToolSearch`',
      '`PushNotification`',
      '`Agent`',
      '`model`',
      '`run_in_background`',
      '`SendMessage`',
      '`create_session`',
      '`source_url`',
      '`source_revision`',
      '`effort`',
      '`environment_id`',
      '`permission_mode: plan`',
      '`send_message`',
      '`claude-code-remote`',
      '`session_id`',
      'never `SendMessage`',
      '`get_session`',
      '`session_context.model`',
      '`list_events`',
      '`list_environments`',
      '`archive_session`',
      '`send_later`',
      '`create_trigger`',
      '`initiation`',
      '`get_trigger`',
      '`update_trigger`',
      '`subscribe_pr_activity`',
    ]) {
      expect(mapping, `docs/FLOW.md mapping missing ${tool}`).toContain(tool);
    }
    expect(findLeakedTools(outsideMapping)).toEqual([]);
    expect(outsideMapping).not.toMatch(/\bsubscribe_pr_activity\b/);
  });

  it('docs/PROCESS.md names no harness tool and uses only actions that docs/FLOW.md maps', () => {
    const vocab = extractPortableVocabulary();
    expect(findLeakedTools(processText)).toEqual([]);
    expect(processText).not.toMatch(/\bsubscribe_pr_activity\b/);
    const mapped = new Set(actions);
    for (const action of usedActions(processText, vocab)) {
      expect(
        mapped.has(action),
        `action "${action}" used in docs/PROCESS.md is missing from docs/FLOW.md's Harness mapping`,
      ).toBe(true);
    }
    expect(processText).toContain('Harness mapping');
    expect(processText).toContain('FLOW.md');
  });

  it('docs/HARNESSES.md defines watch-pr and names the workflow documents in the gh api sentence', () => {
    const doc = readFileSync('docs/HARNESSES.md', 'utf8');
    expect(doc).toMatch(/\|\s*`watch-pr`\s*\|/);
    expect(doc).toContain('Subscribe the current session to a pull request');
    expect(doc).toMatch(
      /GitHub operations in workflow skills and in `docs\/FLOW\.md` and `docs\/PROCESS\.md` always use `gh api` REST/,
    );
  });
});
