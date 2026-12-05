// The scripted builder, the scripted reviewer and the server stand-in of `bench.mjs --dry-run` (stage #3584,
// phase SB3). They let `npm test` run the whole pipeline (`prepare`, `run`, `collect`, `review`, `report` and
// `compare`) with no model and without the built server. Node only.
//
//   node dry-run.mjs server [--root <dir> ...]      an MCP server over stdio that answers like the real one
//   node dry-run.mjs builder --mcp-config <file>    a scripted agent: reads the prompt on stdin, drives the server
//   node dry-run.mjs reviewer                       a scripted reviewer: reads the prompt on stdin, answers JSON
//
// The builder behaves differently per project so a run covers every outcome: by the sum of the characters of
// the project name modulo 6, `proposed` (normal), `proposed` with an overflow, `no-proposal`, a builder error
// (exit 1), `proposed` after a second planning round and `proposed` with a reply that carries no cost. The
// environment variable `DRY_RUN_FORCE` (`hang`, `error`, `none`) overrides it for the timeout and error tests.
import { spawn } from 'node:child_process';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import process from 'node:process';

/** A 1 x 1 PNG: the stand-in's only drawing. */
export const STAND_IN_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const hash = (text) => [...String(text)].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
const hex8 = (text) =>
  ((hash(text) * 2654435761) >>> 0).toString(16).padStart(8, '0').slice(0, 8);
const textResult = (value) => ({
  content: [{ type: 'text', text: JSON.stringify(value) }],
});

// --------------------------------------------------------------------------------------------------
// The server stand-in.

function overflowing(operations) {
  return (operations ?? []).filter((op) =>
    Object.values(op?.annotation?.values ?? {}).some(
      (v) => typeof v === 'string' && v.length > 80,
    ),
  ).length;
}

function standInPlan(args) {
  const operations = Array.isArray(args.operations) ? args.operations : [];
  if (operations.some((op) => op?.op === 'bogus' || op?.container === 'nonexistent')) {
    return {
      valid: false,
      project: { name: args.project },
      errors: [
        {
          index: 0,
          op: 'create_marking',
          code: 'not-found',
          message: 'container not found',
        },
      ],
      issues: { before: 0, after: 0, resolved: 0, new: [] },
    };
  }
  const count = overflowing(operations);
  const issues = Array.from({ length: count }, (_, i) => ({
    annotation: `mapping://${args.project}/a/${hex8(`overflow-${i}`)}`,
    issues: [
      {
        code: 'component-overflow',
        kind: 'content',
        missing: 12.5,
        message: 'content larger than the box',
      },
    ],
  }));
  return {
    valid: true,
    project: { name: args.project },
    operations: operations.length,
    issues: { before: 0, after: count, resolved: 0, new: issues },
    notices: { new: [] },
    created: operations
      .filter((op) => op?.op === 'add_container')
      .map((op, i) => ({
        op: i,
        alias: op.as,
        kind: 'container',
        ref: `mapping://${args.project}/i/${hex8(`${op.name}`)}`,
        parent: null,
      })),
  };
}

function standInTool(name, args) {
  switch (name) {
    case 'create_project':
      return textResult({ created: true, name: args.name, path: args.path, revision: 0 });
    case 'plan_changes':
      return textResult(standInPlan(args));
    case 'propose_changes': {
      const plan = standInPlan(args);
      if (!plan.valid)
        return textResult({ error: { code: 'invalid-batch', errors: plan.errors } });
      const id = hex8(`${args.project}${args.title}`);
      return textResult({
        ...plan,
        proposed: true,
        proposal: {
          ref: `mapping://${args.project}/p/${id}`,
          id,
          title: args.title,
          status: 'open',
        },
      });
    }
    case 'render_container':
      return {
        content: [
          { type: 'text', text: JSON.stringify({ ref: args.ref, drawing: 'rendered' }) },
          { type: 'image', mimeType: 'image/png', data: STAND_IN_PNG },
        ],
      };
    case 'audit_container':
      return textResult({
        ref: args.ref,
        findings: [],
        more: 0,
        counts: {
          must: 1,
          should: 2,
          checks: { 'contrast-low': 1, 'spacing-off-scale': 2 },
        },
        skipped: [],
      });
    case 'list_components':
      return textResult({
        spec: { id: args.path ?? args.specId },
        count: 2,
        components: [
          { type: 'screen', name: 'Screen', layer: 'layout' },
          { type: 'button', name: 'Button', layer: 'controls' },
        ],
      });
    default:
      return textResult({});
  }
}

function runServer() {
  const lines = createInterface({ input: process.stdin });
  lines.on('line', (line) => {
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
        capabilities: { tools: {} },
        serverInfo: { name: 'stand-in', version: '0' },
        instructions: 'Server stand-in of the screen benchmark.',
      });
    else if (msg.method === 'tools/call')
      reply(standInTool(msg.params?.name, msg.params?.arguments ?? {}));
    else reply({});
  });
}

// --------------------------------------------------------------------------------------------------
// The scripted builder.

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
      clientInfo: { name: 'scripted-builder', version: '0' },
    });
    this.child.stdin.write(
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n',
    );
  }

  async call(name, args) {
    const answer = await this.request('tools/call', { name, arguments: args });
    return answer.result;
  }

  close() {
    this.child.stdin.end();
  }
}

function screenOperations(library, long) {
  const label = long ? 'x'.repeat(95) : 'Continue';
  return [
    { op: 'apply_specialization', file: library },
    {
      op: 'add_container',
      as: '$screen',
      name: 'Screen',
      width: 360,
      height: 800,
      background: '#FFFFFF',
    },
    {
      op: 'create_marking',
      as: '$root',
      container: '$screen',
      annotation: { type: `${library}/screen` },
    },
    {
      op: 'create_marking',
      as: '$action',
      annotation: { type: `${library}/button`, values: { label } },
      inside: '$root',
      slot: 'content',
    },
  ];
}

async function runBuilder(argv) {
  const configAt = argv.indexOf('--mcp-config');
  const config = JSON.parse(readFileSync(argv[configAt + 1], 'utf8'));
  const spec = Object.values(config.mcpServers)[0];
  const prompt = await readStdin();
  const project = /bench-[a-z0-9]+-[a-z]+/.exec(prompt)?.[0] ?? 'bench-unknown';
  const library = project.split('-')[2];
  const variant =
    process.env.DRY_RUN_FORCE ??
    ['normal', 'overflow', 'none', 'error', 'two-rounds', 'no-cost'][hash(project) % 6];
  if (variant === 'hang') {
    setInterval(() => {}, 1000); // keeps the process alive until the runner's limit kills it
    await new Promise(() => {});
  }
  if (variant === 'error') {
    console.error('scripted builder: simulated failure');
    process.exit(1);
  }
  const session = new Session(spec, process.cwd());
  await session.init();
  if (variant === 'two-rounds') {
    await session.call('list_components', { path: library });
    await session.call('plan_changes', { project, operations: [{ op: 'bogus' }] });
  }
  const operations = screenOperations(library, variant === 'overflow');
  await session.call('plan_changes', { project, operations });
  if (variant !== 'none') {
    await session.call('render_container', { project, ref: '$screen', operations });
    await session.call('propose_changes', {
      project,
      operations,
      title: `Screen for ${project}`,
      description: `Built ${variant}; assumes a single primary action.`,
    });
  }
  session.close();
  const reply = { type: 'result', is_error: false, duration_ms: 5, result: 'done' };
  if (variant !== 'no-cost') reply.total_cost_usd = 0.0125;
  console.log(JSON.stringify(reply));
}

// --------------------------------------------------------------------------------------------------
// The scripted reviewer.

const REVIEWED = [
  'component',
  'hierarchy',
  'spacing',
  'alignment',
  'contrast',
  'states',
  'content',
  'rationale',
];

async function runReviewer(argv) {
  const prompt = await readStdin();
  const states = !/No state is expected/i.test(prompt);
  // The review folder is the working directory: the first answer of a flaky pair is not JSON, to exercise the retry.
  const attemptFile = '.dry-run-attempt';
  const retry = existsSync(attemptFile);
  if (process.env.DRY_RUN_REVIEW_FLAKY === '1' && hash(prompt) % 4 === 0 && !retry) {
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
  const scores = {};
  for (const id of REVIEWED) {
    if (id === 'states' && !states) continue;
    scores[id] = {
      score: hash(`${prompt}${id}`) % 3,
      reason: `scripted reason for ${id}`,
    };
  }
  console.log(
    JSON.stringify({
      type: 'result',
      is_error: false,
      result: '```json\n' + JSON.stringify({ scores }) + '\n```',
      total_cost_usd: 0.02,
    }),
  );
  void argv;
}

const [, , mode, ...rest] = process.argv;
if (mode === 'server') runServer();
else if (mode === 'builder') await runBuilder(rest);
else if (mode === 'reviewer') await runReviewer(rest);
else if (mode !== undefined || process.argv[1]?.endsWith('dry-run.mjs')) {
  console.error('Usage: node dry-run.mjs <server|builder|reviewer>');
  process.exit(2);
}
