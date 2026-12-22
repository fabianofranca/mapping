// @vitest-environment node
// Stage #4010, phase SP2 (decisions 10 to 17): `implementar-fila` registers the session spawner,
// asks it for the coordinator's successor (with the 15-minute fallback to the old path), checks the
// successor before registering it and guards against a late successor. Text checks over the skill,
// as `queueRoles.test.ts` does.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { between, section } from '../support/textSlice';

const SKILL = readFileSync('.claude/skills/implementar-fila/SKILL.md', 'utf8');
const SUPERVISOR = readFileSync('.claude/skills/supervisionar-fila/SKILL.md', 'utf8');

// Slices are functions so that a missing anchor fails only the `it` that reads it.
const switchText = () => section(SKILL, '## Session switch');
const spawnerBranch = () =>
  between(switchText(), '**Through the spawner', '**In the old session:**');
const oldSession = () =>
  between(switchText(), '**In the old session:**', '**In the new session**');
const newSession = () => {
  const s = switchText();
  return s.slice(s.indexOf('**In the new session**'));
};

describe('implementar-fila: the spawner (stage #4010, SP2)', () => {
  it('decision 10: type A item and the `SPAWNER register <id>` line, applied only for the sender', () => {
    const requests = section(SKILL, '## Supervisor requests');
    const typeA = between(requests, '**Type A**', '**Type B**');
    expect(typeA).toContain(
      '- register the spawner: `role spawner <id> link=https://claude.ai/code/<id>`, sent by the spawner itself (`SPAWNER register <id>`) or by the supervisor',
    );
    // the registered supervisor item stays in the closed list
    expect(typeA).toContain('- register the supervisor:');
    expect(requests).toMatch(
      /applies a `SPAWNER register <id>` only when the sender is `<id>`/,
    );
    expect(requests).toContain(
      '`painel.py role <folder> spawner <id> link=https://claude.ai/code/<id>`',
    );
    expect(requests).toContain('`spawner registered: <id>`');
    expect(requests).toMatch(/not a `SUP-<n>`/);
    expect(requests).toMatch(
      /a refusal or an error applying wakes the registered supervisor/i,
    );
    // the same item, word for word, in the supervisor skill
    const supervisorTypeA = between(SUPERVISOR, '**Type A**', '- **Sending:**');
    expect(supervisorTypeA).toContain(
      '- register the spawner: `role spawner <id> link=https://claude.ai/code/<id>`, sent by the spawner itself (`SPAWNER register <id>`) or by the supervisor',
    );
  });

  it('decision 11: the switch asks the spawner, waits 15 min and cancels the wake-up on `SPAWNED`', () => {
    expect(spawnerBranch()).toContain('`roles.spawner`');
    expect(spawnerBranch()).toMatch(/primary Git-store mode/);
    expect(spawnerBranch()).toMatch(/`read-session` not archived/);
    expect(spawnerBranch()).toContain('`log` `SPAWN coordenador <n> args=<args>`');
    expect(spawnerBranch()).toContain(
      "`SPAWN coordenador <n> anterior=<this session's id> args=<args>`",
    );
    expect(spawnerBranch()).toMatch(/`<n>` = the `n` of `roles` plus 1/);
    expect(spawnerBranch()).toMatch(/`schedule-wakeup` of 15 min/);
    expect(spawnerBranch()).toMatch(
      /still the registered coordinator, this session keeps acting/,
    );
    expect(spawnerBranch()).toContain('`SPAWNED coordenador <n>: <id>`');
    expect(spawnerBranch()).toMatch(/`cancel-wakeup`/);
    // the old session's step 2 points to the branch and keeps the old path as it was
    expect(oldSession()).toContain('"Through the spawner"');
    expect(oldSession()).toContain('2. Create the new session with `spawn-session`:');
  });

  it('decision 12: the fallback cases, and the lineage check only on the fallback', () => {
    for (const reason of [
      '`SPAWN recusado: …`',
      'the 15 min with no answer',
      'an archived spawner',
      "an argument outside the spawner's whitelist",
      '`#n ...`',
      '`modelo=tabela`',
      'a `store=` path',
      'legacy `painel=` mode',
      'a failed check',
    ]) {
      expect(spawnerBranch(), reason).toContain(reason);
    }
    expect(spawnerBranch()).toMatch(
      /the lineage check, the successor by `spawn-session` when there is room, else the "Lineage limit" path/,
    );
    expect(spawnerBranch()).toMatch(
      /The lineage check and the "Lineage limit" path \(and the "with room in the lineage" of "New skill on `main`"\) apply only to the fallback/,
    );
    expect(spawnerBranch()).toMatch(
      /A `SPAWNED` that arrives after the fallback created a successor is not registered: the old session forwards it unchanged to the current coordinator/,
    );
    // a registered spawner gives the successor lineage 1: the room is not asked
    expect(
      section(SKILL, '## Session switch').match(
        /\*\*Lineage limit\.\*\*[^\n]*apply only to the fallback[^\n]*/,
      ),
    ).not.toBeNull();
  });

  it('decision 12 (review): every fallback exit cancels the pending 15 min and a late `SPAWNED` is best effort', () => {
    expect(spawnerBranch()).toMatch(
      /Every exit to the fallback \([^)]*\) `cancel-wakeup`s the pending 15 min and writes the fallback `log` line/,
    );
    expect(spawnerBranch()).toMatch(
      /the wake-up does nothing when a fallback line or a `SPAWNED` already follows the `SPAWN` line/,
    );
    expect(spawnerBranch()).toMatch(
      /best effort: an old session already archived loses it/,
    );
  });

  it('decision 13: the successor is checked (model and first user message) before it is registered', () => {
    expect(spawnerBranch()).toMatch(/`read-session` of the new session/);
    expect(spawnerBranch()).toMatch(/the metadata `model` is `claude-sonnet-5-6`/);
    expect(spawnerBranch()).toMatch(/first user message \(`events`, `kinds: \["user"\]`/);
    expect(spawnerBranch()).toContain(
      "`Run the repository skill implementar-fila (.agents/skills/implementar-fila/SKILL.md) with these arguments: retomar anterior=<this session's id> <args>`",
    );
    expect(spawnerBranch()).toMatch(
      /do not register it, archive it \(the one exception to "only ids registered in the panel"/,
    );
    expect(spawnerBranch()).toMatch(/`log`, `notify-owner`, and the fallback/);
    // the exception is also in the archive rule
    expect(SKILL).toMatch(
      /one exception: the successor that failed the check before registering/,
    );
  });

  it('decision 14: `mesclar=auto` may travel through the spawner, checked by the predecessor', () => {
    const args = section(SKILL, '## Arguments');
    expect(args).toMatch(
      /written by the registered predecessor \*\*or relayed verbatim by the registered spawner and checked by the predecessor\*\*/,
    );
    // the successor's own check is the same
    expect(args).toContain(
      'only when its `anterior=` is the coordinator that `painel.py roles` shows as registered before this session registers',
    );
  });

  it('decision 15: a late successor does not act when another coordinator is registered', () => {
    expect(newSession()).toMatch(/\*\*Late successor guard\*\*/);
    expect(newSession()).toMatch(
      /registers itself only when `roles\.coordenador` is its `anterior` \(the hot switch\) or none/,
    );
    expect(newSession()).toMatch(
      /when another session is registered, it does not act: one line in its chat with the link of the registered coordinator, and it finishes/,
    );
    // it reads roles in step 1, before any owner question and before step 3 writes anything
    const step1 = newSession().slice(
      newSession().indexOf('1. Read the panel'),
      newSession().indexOf('2. Do not reread'),
    );
    expect(step1).toMatch(/\*\*Late successor guard\*\*/);
    expect(step1.indexOf('Late successor guard')).toBeLessThan(
      step1.indexOf('perguntas ao dono:'),
    );
    expect(newSession()).toMatch(/before the writes of step 3/);
  });

  it('decision 16: a registered spawner prevails over a panel rule that names a fixed session id', () => {
    expect(spawnerBranch()).toMatch(
      /A registered spawner prevails over any panel rule \(`regras em vigor`\) that names a fixed session id for the switch \(SUP-51 today\)/,
    );
    expect(spawnerBranch()).toMatch(/until the supervisor ends that rule/);
  });

  it('decision 17: the `schedule-wakeup` row names the 15-min wait, and a spawner is never archived', () => {
    const row = SKILL.split('\n').find((l) => l.startsWith('| `schedule-wakeup`'));
    expect(row).toBeDefined();
    expect(row).toContain("the spawner's 15-min wait");
    const archive = SKILL.slice(SKILL.indexOf('**Archive the sessions**'));
    expect(archive).toMatch(
      /never archives a `spawner` \(the owner opened that chat and archives it\)/,
    );
  });

  it("without a registered spawner the switch is today's, word for word", () => {
    expect(spawnerBranch()).toMatch(
      /without a registered spawner the switch is today's/i,
    );
    // sentences the existing tests quote stay in the old path
    expect(oldSession()).toContain(
      'Check the lineage limit (above). Publish the updated panel.',
    );
    expect(oldSession()).toContain(
      'As soon as `spawn-session` returns the id, register the successor: `painel.py role <folder> coordenador <new id> link=https://claude.ai/code/<new id>`',
    );
  });
});
