// A minimal MCP client over stdio for the screen-quality benchmark (stage #3584, phase SB3): the runner uses it
// to create the empty projects, draw the references and render the drawings of a proposal. Node only, no
// dependencies, so the benchmark stays self-contained (the same protocol as `scripts/testing/mcp-stdio-client.mjs`).
import { spawn } from 'node:child_process';

const CALL_TIMEOUT_MS = 120_000;

export class McpClient {
  /** @param {string} command @param {string[]} args @param {{ cwd?: string, env?: NodeJS.ProcessEnv }} [options] */
  constructor(command, args, options = {}) {
    this.command = command;
    this.args = args;
    this.options = options;
    this.nextId = 1;
    this.pending = new Map();
    this.exited = null;
    this.buffer = '';
  }

  /** Starts the server and runs the `initialize` handshake; resolves with the server's instructions. */
  async start() {
    this.child = spawn(this.command, this.args, {
      cwd: this.options.cwd,
      env: this.options.env ?? process.env,
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk) => this.onData(chunk));
    this.child.on('error', (error) =>
      this.onExit(`cannot start ${this.command}: ${error.message}`),
    );
    this.child.on('close', (code) => this.onExit(`server ended (code ${code})`));
    const init = await this.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'screen-bench', version: '1' },
    });
    this.notify('notifications/initialized');
    return init?.instructions ?? '';
  }

  onData(chunk) {
    this.buffer += chunk;
    let at;
    while ((at = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, at).trim();
      this.buffer = this.buffer.slice(at + 1);
      if (line === '') continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      const waiting = msg.id === undefined ? undefined : this.pending.get(msg.id);
      if (!waiting) continue;
      this.pending.delete(msg.id);
      clearTimeout(waiting.timer);
      if (msg.error)
        waiting.reject(new Error(`MCP error ${msg.error.code}: ${msg.error.message}`));
      else waiting.resolve(msg.result);
    }
  }

  onExit(reason) {
    this.exited ??= reason;
    for (const waiting of this.pending.values()) {
      clearTimeout(waiting.timer);
      waiting.reject(new Error(this.exited));
    }
    this.pending.clear();
  }

  send(message) {
    if (this.exited) return;
    this.child.stdin.write(JSON.stringify(message) + '\n');
  }

  notify(method, params) {
    this.send({ jsonrpc: '2.0', method, ...(params ? { params } : {}) });
  }

  request(method, params) {
    if (this.exited) return Promise.reject(new Error(this.exited));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method} timed out after ${CALL_TIMEOUT_MS / 1000} s`));
      }, CALL_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      this.send({ jsonrpc: '2.0', id, method, params });
    });
  }

  /** Calls a tool: `{ isError, text, data, images: [{ mimeType, data }] }` (`data` is the JSON of the text, or null). */
  async call(name, args = {}) {
    const result = await this.request('tools/call', { name, arguments: args });
    const content = Array.isArray(result?.content) ? result.content : [];
    const text = content
      .filter((c) => c.type === 'text')
      .map((c) => c.text)
      .join('\n');
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      // plain text answer
    }
    const images = content
      .filter((c) => c.type === 'image')
      .map((c) => ({ mimeType: c.mimeType, data: c.data }));
    const isError =
      result?.isError === true || (data && typeof data === 'object' && 'error' in data);
    return { isError: Boolean(isError), text, data, images };
  }

  close() {
    if (this.exited) return;
    this.child.stdin.end();
    this.child.kill();
  }
}
