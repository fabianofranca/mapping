// @vitest-environment node
// Phase SP4 (stage #4010, decisions 1 to 8, 21 and 23): the `session-spawner` skill, the formats it
// shares with `implementar-fila` and `supervisionar-fila` (a cross-file check, so the three never
// drift) and the owner's paragraph of `docs/FLOW.md`.
import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { section } from '../support/textSlice';

const SKILL = readFileSync('.agents/skills/session-spawner/SKILL.md', 'utf8');
const QUEUE = readFileSync('.agents/skills/implementar-fila/SKILL.md', 'utf8');
const SUPERVISOR = readFileSync('.agents/skills/supervisionar-fila/SKILL.md', 'utf8');
const FLOW = readFileSync('docs/FLOW.md', 'utf8');
const skillMd = (n: string) => readFileSync(`.agents/skills/${n}/SKILL.md`, 'utf8');
/** The plain sentence every spawn message opens with (`create_session` refuses a prompt that starts with `/`). */
const plain = (n: string) =>
  `Run the repository skill ${n} (.agents/skills/${n}/SKILL.md) with these arguments:`;

/** The requester writes its own id as `<this session's id>`; the spawner reads it as `anterior=<id>`. */
function normalized(text: string): string {
  return text.replaceAll("<this session's id>", '<id>').replaceAll('<anterior>', '<id>');
}

const COORDINATOR_REQUEST = 'SPAWN coordenador <n> anterior=<id> args=<args>';
const SUPERVISOR_REQUEST = 'SPAWN supervisor <n> anterior=<id>';
const COORDINATOR_ANSWER = 'SPAWNED coordenador <n>: <id>';
const SUPERVISOR_ANSWER = 'SPAWNED supervisor <n>: <id>';
const CONTEXT_NOTICE =
  'Spawner <id> above its context limit (<k> thousand): open a new chat (Haiku, effort low) and run /session-spawner.';
const WHITELIST = [
  'store=fabianofranca/mapping-queue',
  'fila=<key>',
  'paralelo=<1-20>',
  'phase-slots=<1-4>',
  'sem-confirmar',
  'mesclar=auto',
  'testador=actions',
];

describe('the coordinator is always Sonnet at effort medium (#5226)', () => {
  const coordinatorItem = () => {
    const creation = section(SKILL, '## Creation');
    const start = creation.indexOf('- coordinator:');
    const end = creation.indexOf('- supervisor:');
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    return creation.slice(start, end);
  };

  it('the spawner creates the coordinator with the exact model id and effort medium', () => {
    const item = coordinatorItem();
    expect(item).toContain('model `claude-sonnet-5-6`');
    expect(item).toContain('(the exact id, not the alias');
    expect(item).toContain('effort `medium`');
    expect(item).not.toMatch(/model `sonnet`/);
  });

  it('the fallback switch of implementar-fila creates it the same way, not "the same model"', () => {
    const old = section(QUEUE, '## Session switch');
    const step = old.slice(
      old.indexOf('2. Create the new session with `spawn-session`:'),
    );
    const stop = step.indexOf("- the repository's `source_url`");
    expect(stop).toBeGreaterThan(0);
    const bullets = step.slice(0, stop);
    expect(bullets).toContain('`model` `claude-sonnet-5-6` (the exact id, not the alias');
    expect(bullets).toContain('`effort` `medium`');
    expect(bullets).not.toContain('- the same `model`;');
  });

  it('both creation paths carry the same model id and effort', () => {
    const spawner = coordinatorItem();
    const old = section(QUEUE, '## Session switch');
    for (const text of [spawner, old]) {
      expect(text).toContain('claude-sonnet-5-6');
      expect(text).toContain('`medium`');
    }
  });

  it('the check before registering also verifies the effort, and a mismatch is handled as before', () => {
    const queue = section(QUEUE, '## Session switch');
    const check = queue.slice(
      queue.indexOf('3. **Check before registering**'),
      queue.indexOf('4. **Fallback:**'),
    );
    expect(check).toMatch(
      /the metadata `model` is `claude-sonnet-5-6` and its `effort_level` is `medium`/,
    );
    expect(check).toContain('a missing or different `effort_level` is a mismatch');
    expect(check).toMatch(/do not register it, archive it/);
  });

  it('docs/FLOW.md states the successor model and effort next to the spawner', () => {
    const text = section(FLOW, '## Queue supervision');
    expect(text).toContain('`claude-sonnet-5-6` at effort `medium`');
  });
});

describe('skill session-spawner: frontmatter and layout (decision 1)', () => {
  it('has name, a description and the compatibility note', () => {
    const m = SKILL.match(
      /^---\nname: session-spawner\ndescription: (.+)\ncompatibility: (.+)\n---\n/,
    );
    expect(m).not.toBeNull();
    expect(m![1]!.length).toBeGreaterThan(40);
    expect(m![2]!.length).toBeLessThanOrEqual(500);
    expect(m![2]).toContain(
      'A harness without session actions or scheduled wake-ups can run a stage pinned to it, but cannot coordinate the queue.',
    );
  });

  it('is a relative symlink under .claude/skills', () => {
    expect(lstatSync('.claude/skills/session-spawner').isSymbolicLink()).toBe(true);
    expect(readlinkSync('.claude/skills/session-spawner')).toBe(
      '../../.agents/skills/session-spawner',
    );
  });

  it('maps only the seven actions it uses', () => {
    const mapping = section(SKILL, '### Harness mapping');
    const actions = [...mapping.matchAll(/^\| `([a-z-]+)`/gm)].map((m) => m[1]);
    expect(actions.sort()).toEqual(
      [
        'load-tool',
        'message-session',
        'name-session',
        'notify-owner',
        'read-session',
        'schedule-wakeup',
        'spawn-session',
      ].sort(),
    );
  });

  it('has no Agent tool and no subagent (decision 7)', () => {
    expect(SKILL).not.toContain('spawn-subagent');
    expect(SKILL).not.toContain('`Agent`');
    expect(SKILL).toMatch(/no subagents/);
  });
});

describe('skill session-spawner: start and registration (decisions 2 and 3)', () => {
  it('names the chat and registers only at depth 0', () => {
    expect(SKILL).toContain('`Queue — spawner · lineage <depth>/<limit>`');
    expect(SKILL).toMatch(/`lineage\.depth > 0`/);
    expect(SKILL).toMatch(/does not register/);
    expect(SKILL).toContain('open it from the app');
  });

  it('registers with the queue coordinator by SPAWNER register and never writes the store', () => {
    expect(SKILL).toContain('`SPAWNER register <id>`');
    expect(SKILL).toContain('`roles.coordenador`');
    expect(SKILL).toContain('painel.py roles');
    expect(SKILL).toContain('`Spawner ready: <id> at <depth>/<limit> for queue <key>`');
    expect(SKILL).toContain('never writes the store');
    expect(SKILL).toContain('no queue coordinator to register with');
  });

  it('the registration line is the one implementar-fila applies', () => {
    expect(QUEUE).toContain('`SPAWNER register <id>`');
    expect(SUPERVISOR).toContain('`SPAWNER register <id>`');
  });
});

describe('skill session-spawner: serves the queue it registered with (#5144)', () => {
  const registration = section(SKILL, '## Registration');

  it('the description and the owner paragraph show `/session-spawner fila=<key>`', () => {
    expect(SKILL.split('\n')[2]).toContain('/session-spawner [fila=<key>]');
    expect(section(FLOW, '## Queue supervision')).toContain(
      '`/session-spawner fila=<key>`',
    );
  });

  it('registration resolves the key as the whitelist does and reads `roles` on that queue folder', () => {
    expect(registration).toContain('`fila=<key>`');
    expect(registration).toContain('Run the repository skill session-spawner');
    expect(registration).toContain('with these arguments: fila=<key>');
    expect(registration).toContain("a word of the owner's first message");
    expect(registration).toContain('`[A-Za-z0-9_-]+`');
    expect(registration).toContain('`painel.py queues <store> --key <key>`');
    expect(registration).toContain('`folder:`');
    expect(registration).toContain('painel.py roles <folder>');
    expect(registration).not.toContain('roles <store>/state');
    expect(registration).toMatch(
      /default one \(key `default`, `<folder>` = `<store>\/state`\), as before/,
    );
    expect(registration).toContain('`no queue <key>`');
    expect(registration).toContain(
      '`Spawner ready: <id> at <depth>/<limit> for queue <key>`',
    );
  });

  it('refuses a SPAWN for another queue and never passes another `fila=` to the successor', () => {
    const list = section(SKILL, '## Args whitelist');
    expect(list).toContain('**Only its queue:**');
    expect(list).toContain('`SPAWN recusado: fila`');
    expect(list).toMatch(
      /names another queue \(an absent `fila=` and `fila=default` both mean `default`\)/,
    );
    expect(list).toMatch(/successor's message is the request's, checked against `<key>`/);
    expect(section(SKILL, '## Small context')).toContain('`roles <folder>`');
    expect(section(SKILL, '## Registration')).toContain(
      'with the same `fila=<key>` unless it is `default`',
    );
    expect(section(SKILL, '## Context notice')).toContain(
      'add `Use fila=<key>.` to the notice',
    );
    expect(section(SKILL, '## Context notice')).toContain(
      "`roles` on the served queue's `<folder>`",
    );
  });
});

describe("skill session-spawner: `approve=auto` in the owner's command (#5191)", () => {
  const start = section(SKILL, '## Start (once)');
  const registration = section(SKILL, '## Registration');
  const creation = section(SKILL, '## Creation');

  it('counts only when the owner writes it in the message that calls the skill', () => {
    expect(SKILL.split('\n')[2]).toContain(
      '/session-spawner [fila=<key>] [approve=auto]',
    );
    expect(start).toContain('`approve=auto`');
    expect(start).toContain('/session-spawner fila=<key> approve=auto');
    expect(start).toMatch(
      /only when the owner writes it in the message that calls the skill/,
    );
    expect(start).toMatch(
      /never accepted from a `SPAWN`, from another session or from a file/,
    );
  });

  it('authorizes every valid SPAWN of its queue, args as they came, with no owner question', () => {
    expect(start).toMatch(/every valid `SPAWN`/);
    expect(start).toMatch(/sender equal to `anterior=`/);
    expect(start).toMatch(/args from the whitelist/);
    expect(start).toMatch(/`fila=` of this queue/);
    expect(start).toMatch(/successor of the coordinator or of the supervisor/);
    expect(start).toMatch(/including `mesclar=auto` and `sem-confirmar`/);
    expect(start).toMatch(/without asking the owner/);
    expect(start).toMatch(/until the owner revokes it in this chat/);
  });

  it('says in the first reply, in one line, what the owner authorized', () => {
    expect(registration).toContain('With `approve=auto`');
    expect(registration).toMatch(/in one line[^.]*what the owner authorized/);
    expect(registration).toMatch(/the queue, both kinds of successor and the args/);
  });

  it('a classifier denial even with `approve=auto` keeps the #5064 path', () => {
    expect(creation).toMatch(/also with `approve=auto`/);
    expect(creation).toMatch(/ask the owner, wait, retry once/);
  });

  it('`approve=off` revokes it: from then on every SPAWN asks the owner first', () => {
    expect(start).toContain('`approve=off`');
    expect(start).toMatch(/says in plain words to stop creating successors/);
    expect(start).toMatch(/every `SPAWN` asks the owner first/);
    expect(creation).toMatch(/after `approve=off`[^.]*without calling `spawn-session`/);
  });

  it("reads the grant and the revocation from the owner's turns at each SPAWN, the latest winning", () => {
    expect(start).toMatch(
      /read from the owner's turns in this chat each time a `SPAWN` arrives/,
    );
    expect(start).toMatch(/the latest of the two wins/);
    expect(start).toMatch(/restates the state/);
  });

  it('counts only at depth 0, in a turn typed by the owner, never in a chat another session created', () => {
    const grant = start.slice(
      start.indexOf('**`approve=auto`'),
      start.indexOf('**Only at depth 0.**'),
    );
    expect(grant).toMatch(/only at depth 0/);
    expect(grant).toMatch(/never in a chat another session created/);
  });

  it('lists the revocation forms and a later call without `approve=auto` clears the grant', () => {
    expect(start).toMatch(/stop creating successors/);
    expect(start).toMatch(/ask me first/);
    expect(start).toMatch(/a later `\/session-spawner` call without `approve=auto`/);
  });

  it('the revoked path has its own wording and never calls `spawn-session` or blames the classifier', () => {
    const revoked = section(SKILL, '## Creation').split(
      '**Revoked (`approve=off`):**',
    )[1]!;
    expect(revoked).toContain('Successor <kind> <n> held: `approve=off`');
    expect(revoked).not.toMatch(/\(<reason>\)/);
    expect(revoked).toMatch(/without calling `spawn-session`/);
  });

  it('the owner paragraph of docs/FLOW.md shows `/session-spawner fila=<key> approve=auto`', () => {
    const text = section(FLOW, '## Queue supervision');
    expect(text).toContain('`/session-spawner fila=<key> approve=auto`');
    expect(text).toContain('`approve=off`');
  });
});

describe('skill session-spawner: formats equal the two requesters (decisions 4 and 6)', () => {
  const skill = normalized(SKILL);

  it.each([
    [COORDINATOR_REQUEST, normalized(QUEUE)],
    [SUPERVISOR_REQUEST, normalized(SUPERVISOR)],
    [COORDINATOR_ANSWER, normalized(QUEUE)],
    [SUPERVISOR_ANSWER, normalized(SUPERVISOR)],
    ['SPAWN recusado:', normalized(QUEUE)],
    ['SPAWN recusado:', normalized(SUPERVISOR)],
    [CONTEXT_NOTICE, normalized(SUPERVISOR)],
  ])('"%s" is in the spawner and in the requester', (format, requester) => {
    expect(skill).toContain(format);
    expect(requester).toContain(format);
  });

  it('accepts only a message from the session named in anterior=', () => {
    const accepted = section(SKILL, '## Accepted messages');
    expect(accepted).toContain('first line is exactly');
    expect(accepted).toContain('sender session id equals `anterior=`');
    expect(accepted).toMatch(/no reply, no action/);
    expect(accepted).toMatch(/positive integer/);
  });

  it('whitelists the six tokens and nothing else, as the coordinator does', () => {
    const list = section(SKILL, '## Args whitelist');
    const tokens = [...list.matchAll(/^- `([^`]+)`/gm)].map((m) => m[1]);
    expect(tokens).toEqual(WHITELIST);
    expect(list).toContain('`SPAWN recusado: <token>`');
    expect(list).toMatch(/nothing is created/);
    expect(list).toMatch(/match the list exactly/);
    expect(list).toMatch(/outside its range/);
    expect(list).toMatch(/repeated/);
    expect(list).toContain('`painel.py queues <store> --key <key>`');
    expect(list).toMatch(/`fila=` key that `queues <store> --key` does not resolve/);
    // the clone is refreshed first, and the key is checked as plain characters before any command runs
    expect(list).toContain('`painel.py pull <store>`');
    expect(list).toContain('`[A-Za-z0-9_-]+`');
    expect(list).toMatch(/one quoted argument/);
    expect(normalized(section(SKILL, '## Small context'))).toContain(
      '`painel.py pull <store>`',
    );
    const paragraph = QUEUE.split('\n').find((l) =>
      l.startsWith('**Through the spawner**'),
    )!;
    for (const token of WHITELIST) expect(paragraph).toContain(`\`${token}\``);
  });

  it('a late successor with `fila=` stops on the lock held by a live session other than `anterior`', () => {
    const creation = normalized(section(SKILL, '## Creation'));
    expect(creation).toMatch(
      /late `SPAWNED`\)[^.]*`fila=<key>`[^.]*lock held by a live session other than `anterior`[^.]*`locked:`[^.]*`roles.coordenador`[^.]*without acting/,
    );
  });

  it('creates the coordinator and the supervisor with the old path messages', () => {
    const creation = section(SKILL, '## Creation');
    expect(creation).toContain('https://github.com/fabianofranca/mapping');
    expect(creation).toContain('`source_revision` `main`');
    expect(creation).toContain(
      `\`${plain('implementar-fila')} retomar anterior=<anterior> <args>\``,
    );
    expect(creation).toContain(
      `\`${plain('supervisionar-fila')} retomar anterior=<anterior>\``,
    );
    expect(creation).toContain('`Fila — coordenador <n> · linhagem <depth + 1>/<limit>`');
    expect(creation).toContain('` · último da linhagem`');
    expect(creation).toContain('`depth + 1 + 2 > limit`');
    expect(creation).toContain('`claude-opus-5-6`');
    expect(creation).toContain('`high`');
    expect(creation).toContain('`Supervisor <n>`');
    // the old path's messages (the requesters' own checks)
    expect(normalized(QUEUE)).toContain(
      `${plain('implementar-fila')} retomar anterior=<id> <args>`,
    );
    expect(normalized(SUPERVISOR)).toContain(
      `${plain('supervisionar-fila')} retomar anterior=<id>`,
    );
    expect(QUEUE).toContain('"Fila — coordenador <n> · linhagem <d>/<limit>"');
    expect(QUEUE).toContain('" · último da linhagem"');
    expect(SUPERVISOR).toContain('title "Supervisor <n>"');
  });

  it('is idempotent by kind and n, and refuses with the reason when creation fails', () => {
    const creation = section(SKILL, '## Creation');
    expect(creation).toMatch(/at most one session per request/i);
    expect(creation).toMatch(/repeated kind and `<n>`/);
    expect(creation).toContain('the id already created');
    expect(creation).toContain('`SPAWN recusado: create_session <short reason>`');
  });

  it('#5064: a spawn message opens with words, and the receiving skills accept that form', () => {
    for (const n of ['implementar-fila', 'supervisionar-fila', 'detalhar-backlog']) {
      expect(section(skillMd(n), '## Arguments'), n).toContain(plain(n));
    }
    expect(section(skillMd('via-rapida'), '## Arguments, model and mode')).toContain(
      plain('via-rapida'),
    );
    for (const text of [SKILL, QUEUE, SUPERVISOR]) {
      expect(text).not.toMatch(
        /\b(?:message|the message|message only|prompt) (?:\*\*only\*\* )?`\/[a-z-]+/,
      );
    }
  });

  it('#5064: a classifier denial asks the owner in the chat, retries once, never rewords', () => {
    const creation = section(SKILL, '## Creation');
    expect(creation).toContain('**Denied by the Auto mode classifier:**');
    expect(creation).toContain(
      'Sucessor <kind> <n> negado pelo modo Auto (<reason>). Responda "aprovo SPAWN <kind> <n>" aqui para eu tentar de novo.',
    );
    expect(creation).toContain(
      '`SPAWN recusado: spawn-session negado pelo modo Auto (<reason>)`',
    );
    for (const text of [QUEUE, SUPERVISOR]) expect(text).toContain('"aprovo SPAWN ');
    for (const text of [SKILL, QUEUE, SUPERVISOR])
      expect(text).toContain('`SPAWN pending: owner approval`');
  });
});

describe('skill session-spawner: small context and the notice (decisions 7 and 8)', () => {
  it('keeps the context small', () => {
    const small = section(SKILL, '## Small context');
    expect(small).toMatch(/no file reads/i);
    expect(small).toMatch(/no subagents/);
  });

  it('notifies once above min(300000, threshold − 80000)', () => {
    const notice = section(SKILL, '## Context notice');
    expect(notice).toContain('`min(300000, threshold − 80000)`');
    expect(notice).toContain('`autocompact_state.threshold`');
    expect(notice).toContain('**once**');
    expect(notice).toContain(CONTEXT_NOTICE);
    expect(notice).toContain('`roles.supervisor`');
    expect(notice).toMatch(/keeps serving/);
  });
});

describe('docs/FLOW.md owner paragraph (decision 21)', () => {
  it('"Queue supervision" tells the owner how to open the spawner', () => {
    const text = section(FLOW, '## Queue supervision');
    expect(text).toContain('/session-spawner');
    expect(text).toContain('Haiku');
    expect(text).toContain('effort low');
    expect(text).toContain('Auto');
    expect(text).toContain('`SPAWN`');
    expect(text).toMatch(/context notice/);
  });
});
