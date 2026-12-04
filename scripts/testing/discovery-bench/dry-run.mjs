// The scripted agent, the scripted reviewer and the Mapping stand-in of `bench.mjs --dry-run` (stage #3088, decision
// 34). They let `npm test` run the whole pipeline (`prepare`, `run`, `collect`, `review`, `report` and `compare`)
// with no model and without the built server. The design stand-in is the real `design-server.mjs`. Node only.
//
//   node dry-run.mjs server --root <dir> [--root <dir> ...]   a Mapping stand-in over stdio
//   node dry-run.mjs agent --mcp-config <file>                a scripted agent: the prompt on stdin, the servers of the file
//   node dry-run.mjs reviewer                                 a scripted reviewer: the prompt on stdin, JSON on stdout
//
// The agent behaves per case, so a run covers every outcome: `tag` is the clean one (the model page first, one valid
// round), `list-row` stalls three rounds on the same path and ends with a warning, `toolbar` writes no library and
// `chip-group` fails (exit 1). The environment variable `DRY_RUN_FORCE` (`hang`) overrides it for the timeout test.
import { spawn } from 'node:child_process';
import {
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** A 1 x 1 PNG: the stand-in's only drawing. */
export const STAND_IN_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const hash = (text) => [...String(text)].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
const textResult = (value) => ({
  content: [{ type: 'text', text: JSON.stringify(value) }],
});

// --------------------------------------------------------------------------------------------------
// The Mapping stand-in.

const DEFECT = {
  file: 'key.spec.json',
  path: '$.tokens.values',
  code: 'component.unknownKeyUse',
  message: 'unknown key "gap"; this format uses "spacing"',
};

function jsonText(dir) {
  return readdirSync(dir)
    .flatMap((name) => {
      const file = path.join(dir, name);
      if (statSync(file).isDirectory()) return [jsonText(file)];
      return name.endsWith('.json') ? [readFileSync(file, 'utf8')] : [];
    })
    .join('\n');
}

function standInValidation(roots, target) {
  const dir = roots.map((r) => path.resolve(r, target)).find((d) => existsSync(d));
  if (!dir || !statSync(dir).isDirectory())
    return {
      valid: false,
      errors: [
        {
          file: String(target),
          path: '',
          code: 'library.notFound',
          message: `no library at "${target}"`,
          severity: 'error',
        },
      ],
      warnings: [],
    };
  const text = jsonText(dir);
  if (text.includes('"__defect"'))
    return { valid: false, errors: [{ ...DEFECT, severity: 'error' }], warnings: [] };
  const warnings = text.includes('"__warn"')
    ? [
        {
          file: 'key.spec.json',
          path: '$',
          message: 'a scripted warning',
          severity: 'warning',
        },
      ]
    : [];
  return { valid: true, errors: [], warnings, summary: { types: 4, components: 4 } };
}

function standInTool(roots, name, args) {
  switch (name) {
    case 'create_project':
      return textResult({ created: true, name: args.name, path: args.path, revision: 0 });
    case 'validate_library':
      return textResult(standInValidation(roots, args.path));
    case 'render_container':
      return {
        content: [
          { type: 'text', text: JSON.stringify({ ref: args.ref, drawing: 'rendered' }) },
          { type: 'image', mimeType: 'image/png', data: STAND_IN_PNG },
        ],
      };
    default:
      return textResult({});
  }
}

function runServer(argv) {
  const roots = argv.flatMap((a, i) => (a === '--root' ? [argv[i + 1]] : []));
  createInterface({ input: process.stdin }).on('line', (line) => {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.id === undefined) return;
    const reply = (result) =>
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\n');
    if (msg.method === 'initialize')
      reply({
        protocolVersion: '2024-11-05',
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: 'stand-in', version: '0' },
        instructions: 'Mapping stand-in of the discovery measurement.',
      });
    else if (msg.method === 'tools/call')
      reply(standInTool(roots, msg.params?.name, msg.params?.arguments ?? {}));
    else if (msg.method === 'resources/read')
      reply({
        contents: [
          {
            uri: msg.params?.uri,
            mimeType: 'text/markdown',
            text: '# A stand-in page\n',
          },
        ],
      });
    else reply({});
  });
}

// --------------------------------------------------------------------------------------------------
// The scripted agent.

async function readStdin() {
  let text = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) text += chunk;
  return text;
}

class Session {
  constructor(spec, cwd) {
    this.child = spawn(spec.command, spec.args ?? [], {
      cwd,
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    this.nextId = 1;
    this.waiting = new Map();
    createInterface({ input: this.child.stdout }).on('line', (line) => {
      try {
        const msg = JSON.parse(line);
        this.waiting.get(msg.id)?.(msg);
      } catch {
        // not JSON
      }
    });
  }

  request(method, params) {
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.child.stdin.write(
        JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n',
      );
    });
  }

  async init() {
    await this.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'scripted-agent', version: '0' },
    });
    this.child.stdin.write(
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n',
    );
  }

  async call(name, args) {
    return (await this.request('tools/call', { name, arguments: args })).result;
  }

  async read(uri) {
    return (await this.request('resources/read', { uri })).result;
  }

  close() {
    this.child.stdin.end();
  }
}

const VARIANTS = {
  tag: 'normal',
  'list-row': 'stuck',
  toolbar: 'none',
  'chip-group': 'error',
};

/** Writes the answer key as the agent's library; `edit` changes the specialization's text. */
function writeLibrary(edit) {
  cpSync(path.join(HERE, 'answer-key'), 'library', { recursive: true });
  const file = path.join('library', 'key.spec.json');
  writeFileSync(file, edit(readFileSync(file, 'utf8')));
}

const mark = (key) => (text) => text.replace(/^\{/, `{\n  "${key}": true,`);

async function runAgent(argv) {
  const configAt = argv.indexOf('--mcp-config');
  const config = JSON.parse(readFileSync(argv[configAt + 1], 'utf8'));
  const prompt = await readStdin();
  const node = /component `([^`]+)`/.exec(prompt)?.[1] ?? '';
  const typeId = /id `([^`]+)`/.exec(prompt)?.[1] ?? '';
  const variant = process.env.DRY_RUN_FORCE ?? VARIANTS[typeId] ?? 'normal';
  if (variant === 'hang') {
    setInterval(() => {}, 1000); // alive until the runner's limit kills it
    await new Promise(() => {});
  }
  if (variant === 'error') {
    console.error('scripted agent: simulated failure');
    process.exit(1);
  }
  const mapping = new Session(config.mcpServers.mapping, process.cwd());
  const design = new Session(config.mcpServers.design, process.cwd());
  await Promise.all([mapping.init(), design.init()]);
  if (variant === 'stuck') await mapping.read('mapping-docs://GUIDE.md');
  await mapping.read('mapping-docs://MODEL.md');
  await design.call('get_node_tree', { node });
  await design.call('get_variables', { mode: 'light' });
  await design.call('get_variables', { mode: 'dark' });
  await design.call('get_node_image', { node });
  if (variant === 'stuck') {
    writeLibrary(mark('__defect'));
    for (let round = 0; round < 3; round++)
      await mapping.call('validate_library', { path: 'library' });
    writeLibrary(mark('__warn'));
    await mapping.call('validate_library', { path: 'library' });
  } else if (variant !== 'none') {
    writeLibrary((text) => text);
    await mapping.call('validate_library', { path: 'library' });
  }
  mapping.close();
  design.close();
  const reply = { type: 'result', is_error: false, duration_ms: 5, result: 'done' };
  if (variant !== 'no-cost') reply.total_cost_usd = 0.0125;
  console.log(JSON.stringify(reply));
}

// --------------------------------------------------------------------------------------------------
// The scripted reviewer.

async function runReviewer() {
  const prompt = await readStdin();
  const criteria = (/each 0, 1 or 2: ([^.]+)\./.exec(prompt)?.[1] ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  // The review folder is the working directory: the first answer for the case "Tag" is not JSON, to exercise the retry.
  const attemptFile = '.dry-run-attempt';
  if (
    process.env.DRY_RUN_REVIEW_FLAKY === '1' &&
    /The component: Tag\./.test(prompt) &&
    !existsSync(attemptFile)
  ) {
    writeFileSync(attemptFile, '1');
    console.log(
      JSON.stringify({
        type: 'result',
        is_error: false,
        result: 'I am not sure how to score this.',
        total_cost_usd: 0.01,
      }),
    );
    return;
  }
  const scores = Object.fromEntries(
    criteria.map((id) => [
      id,
      { score: hash(`${prompt}${id}`) % 3, reason: `scripted reason for ${id}` },
    ]),
  );
  console.log(
    JSON.stringify({
      type: 'result',
      is_error: false,
      result: '```json\n' + JSON.stringify({ scores }) + '\n```',
      total_cost_usd: 0.02,
    }),
  );
}

const [, , mode, ...rest] = process.argv;
if (mode === 'server') runServer(rest);
else if (mode === 'agent') await runAgent(rest);
else if (mode === 'reviewer') await runReviewer();
else if (mode !== undefined || process.argv[1]?.endsWith('dry-run.mjs')) {
  console.error('Usage: node dry-run.mjs <server|agent|reviewer>');
  process.exit(2);
}
