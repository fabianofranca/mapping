// A stdio pass-through put in front of an MCP server (stage #3584, phase SB3). The benchmark's workspace
// `.mcp.json` points the client at this script, which starts the real server, hands the client's bytes to
// it and the server's bytes back, and writes every JSON-RPC message to a log, one line each. It changes
// nothing: the bytes are forwarded as they arrive, before and independent of the logging. Works with any MCP
// client over stdio.
//
// Usage: node recorder.mjs <log> -- <server command> [server arguments]
//
// Log: JSON lines `{ "t": "<ISO time>", "dir": "c2s" | "s2c", "msg": <the JSON-RPC message> }`; a line that
// is not JSON is kept as `{ "t", "dir", "raw": "<text>" }`. `c2s` is client to server, `s2c` server to client.
// The server's stderr goes to this process's stderr; the exit code is the server's.
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const argv = process.argv.slice(2);
const sep = argv.indexOf('--');
const logFile = argv[0];
const command = sep < 0 ? [] : argv.slice(sep + 1);
if (!logFile || logFile === '--' || command.length === 0) {
  console.error('Usage: node recorder.mjs <log> -- <server command>');
  process.exit(2);
}
mkdirSync(path.dirname(path.resolve(logFile)), { recursive: true });

/** Splits a byte stream into lines on 0x0a, so a multibyte character cut across chunks is decoded whole. */
function lineSplitter(onLine) {
  let rest = Buffer.alloc(0);
  return (chunk) => {
    rest = Buffer.concat([rest, chunk]);
    let at;
    while ((at = rest.indexOf(0x0a)) >= 0) {
      const line = rest.subarray(0, at).toString('utf8').replace(/\r$/, '');
      rest = rest.subarray(at + 1);
      if (line.trim() !== '') onLine(line);
    }
  };
}

function record(dir, line) {
  let entry;
  try {
    entry = { t: new Date().toISOString(), dir, msg: JSON.parse(line) };
  } catch {
    entry = { t: new Date().toISOString(), dir, raw: line };
  }
  try {
    appendFileSync(logFile, JSON.stringify(entry) + '\n');
  } catch (error) {
    console.error(`[recorder] cannot write ${logFile}: ${error.message}`);
  }
}

const child = spawn(command[0], command.slice(1), { stdio: ['pipe', 'pipe', 'inherit'] });
child.on('error', (error) => {
  console.error(`[recorder] cannot start the server: ${error.message}`);
  process.exit(127);
});

const fromClient = lineSplitter((line) => record('c2s', line));
const fromServer = lineSplitter((line) => record('s2c', line));

process.stdin.on('data', (chunk) => {
  child.stdin.write(chunk);
  fromClient(chunk);
});
process.stdin.on('end', () => child.stdin.end());
child.stdin.on('error', () => {});
child.stdout.on('data', (chunk) => {
  process.stdout.write(chunk);
  fromServer(chunk);
});
child.on('close', (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
  process.exit();
});
