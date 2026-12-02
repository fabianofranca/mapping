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
    const value = line.slice(colon + 1).trim();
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
    const entries = readdirSync(AGENTS_SKILLS_DIR).sort();
    expect(entries.length).toBeGreaterThan(0);
    for (const dirName of entries) {
      const skillPath = join(AGENTS_SKILLS_DIR, dirName, 'SKILL.md');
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
  });
});
