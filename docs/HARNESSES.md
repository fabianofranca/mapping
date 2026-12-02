# Multi-harness instructions and skills

Repository instructions and skills live in tool-neutral locations from a single source of truth, with relative symlinks for Claude Code compatibility.

## Layout

- **Root instructions:** `AGENTS.md` is the physical file; `CLAUDE.md` is a relative symlink (`CLAUDE.md -> AGENTS.md`, git mode `120000`).
- **Skills:** every skill lives physically in `.agents/skills/<name>/` (following the Agent Skills layout with `SKILL.md` and any helper scripts or assets). Each `.claude/skills/<name>` is a relative symlink (`../../.agents/skills/<name>`, git mode `120000`). `.claude/` keeps Claude-specific settings and hooks (`settings.json`, `hooks/`).
- **Guard:** `tests/tooling/agentHarness.test.ts` enforces the root symlink, two-way parity between `.agents/skills/` and `.claude/skills/`, and valid Agent Skills frontmatter (`name`, `description`, allowed keys).

## Discovery

| Harness kind                                                                                   | Root instructions                  | Skills                                                                      | Notes                                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------------- | ---------------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code                                                                                    | `CLAUDE.md` symlink to `AGENTS.md` | `.claude/skills/<name>` symlinks to `.agents/skills/<name>`                 | Automatic discovery through the symlinks.                                                                                                                                                            |
| Harnesses that read repository instructions and skills                                         | `AGENTS.md`                        | `.agents/skills/<name>/SKILL.md`                                            | Automatic discovery from the neutral paths.                                                                                                                                                          |
| Harnesses that load skills only from a user-level folder and inject no repository instructions | Read `AGENTS.md` explicitly        | Read `.agents/skills/<name>/SKILL.md` explicitly (or sync outside the repo) | Needs a user-level sync/setting outside the repository, never a commit. Any task given to such a harness must explicitly instruct it to read `AGENTS.md` and `.agents/skills/<name>/SKILL.md` first. |

No test may assume automatic discovery outside Claude Code.

## Adding, renaming or removing a skill

Every change to the skill folders updates `.agents/skills/<name>/` and its `.claude/skills/<name>` symlink in the same PR:

- **Add:** create `.agents/skills/<name>/SKILL.md` (with valid Agent Skills frontmatter) and add `ln -s ../../.agents/skills/<name> .claude/skills/<name>`.
- **Rename:** `git mv .agents/skills/<old> .agents/skills/<new>`, remove `.claude/skills/<old>`, and create `ln -s ../../.agents/skills/<new> .claude/skills/<new>`.
- **Remove:** remove both `.agents/skills/<name>` and `.claude/skills/<name>`.

`tests/tooling/agentHarness.test.ts` fails if either side has an extra or missing entry or a wrong link target.

## Citations in plans and fichas

- New plans and fichas cite `AGENTS.md#<slug>` and `.agents/skills/<name>/SKILL.md#<slug>`.
- `painel.py` aliases `CLAUDE.md` → `AGENTS.md` and `.claude/skills/` → `.agents/skills/` before validating and comparing, so open stages that cite the old paths keep validating and conflicting identically.
- `git show <ref>:<path>` and git-diff path matches always use `.agents/skills/`, because git does not follow symlinks.

## Checkout requirement

This layout requires symlink support (`core.symlinks=true`). CI and cloud sessions run on Linux, and the owner runs nothing locally; checkouts without symlink support (such as Windows with `core.symlinks=false`) are out of scope.

## Portable actions

_Populated in phase H3._
