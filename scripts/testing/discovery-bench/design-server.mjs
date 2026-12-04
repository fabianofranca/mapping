#!/usr/bin/env node
// The design stand-in of the discovery measurement (stage #3088, decision 31): a small MCP server over stdio that
// plays the design tool, so the agent holds two servers, as in real life. No dependencies, read-only, generic names.
//
//   node design-server.mjs --export <dir> --images <dir>
//
// `--export` is the folder of the neutral export (`export/`: `case-<n>.json` node trees and
// `variables-<mode>.json` DTCG documents); `--images` holds the references the harness drew at `prepare`
// (`<case>-<mode>.png`, one per case and mode).
//
// Tools:
//   get_node_tree(node)       the node tree of a component, or of one of its nodes, as JSON
//   get_variables(mode)       the variables of a mode (`light` or `dark`) as a DTCG document
//   get_node_image(node, mode?)  the picture of a component, as a PNG
//
// An unknown node or mode is an error result with a code, never a protocol error, so the agent can read it.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import process from 'node:process';

export const MODES = ['light', 'dark'];

export const TOOLS = [
  {
    name: 'get_node_tree',
    description:
      'Returns the tree of a design node as JSON: its type, layout, sizing, fills and strokes (colors are cited by variable name), text and style, and its children. `node` is the id of a component or of any node inside it.',
    inputSchema: {
      type: 'object',
      properties: { node: { type: 'string', description: 'The node id.' } },
      required: ['node'],
    },
  },
  {
    name: 'get_variables',
    description:
      'Returns the design variables of one mode as a DTCG document (colors, dimensions, typography). `mode` is `light` or `dark`.',
    inputSchema: {
      type: 'object',
      properties: { mode: { type: 'string', enum: MODES, description: 'The mode.' } },
      required: ['mode'],
    },
  },
  {
    name: 'get_node_image',
    description:
      'Returns the picture of a component as a PNG, in a mode (`light` by default). `node` is the id of the component.',
    inputSchema: {
      type: 'object',
      properties: {
        node: { type: 'string', description: 'The id of a component.' },
        mode: {
          type: 'string',
          enum: MODES,
          description: 'The mode; `light` by default.',
        },
      },
      required: ['node'],
    },
  },
];

const errorResult = (code, message, extra = {}) => ({
  isError: true,
  content: [
    { type: 'text', text: JSON.stringify({ error: { code, message, ...extra } }) },
  ],
});

const textResult = (value) => ({
  content: [{ type: 'text', text: JSON.stringify(value) }],
});

/** The trees of the export, `{ file, root }` per `case-<n>.json`, in name order. */
function loadTrees(exportDir) {
  return readdirSync(exportDir)
    .filter((f) => /^case-\d+\.json$/.test(f))
    .sort()
    .map((file) => ({
      file,
      root: JSON.parse(readFileSync(path.join(exportDir, file), 'utf8')),
    }));
}

function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of Array.isArray(node?.children) ? node.children : []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

/** The server's state: the trees and the folders; pure over them, so the harness can call `handle` directly. */
export function createDesignServer({ exportDir, imagesDir }) {
  const trees = loadTrees(exportDir);
  const ids = trees.map((t) => t.root.id);

  function nodeTree(args) {
    const id = String(args.node ?? '');
    for (const tree of trees) {
      const found = findNode(tree.root, id);
      if (found) return textResult(found);
    }
    return errorResult('node-not-found', `no node "${id}"`, { components: ids });
  }

  function variables(args) {
    const mode = String(args.mode ?? '');
    const file = path.join(exportDir, `variables-${mode}.json`);
    if (!MODES.includes(mode) || !existsSync(file))
      return errorResult('mode-not-found', `no mode "${mode}"`, { modes: MODES });
    return { content: [{ type: 'text', text: readFileSync(file, 'utf8') }] };
  }

  function nodeImage(args) {
    const id = String(args.node ?? '');
    const mode = args.mode === undefined ? 'light' : String(args.mode);
    if (!MODES.includes(mode))
      return errorResult('mode-not-found', `no mode "${mode}"`, { modes: MODES });
    const tree = trees.find((t) => t.root.id === id);
    if (!tree)
      return errorResult(
        findNodeAnywhere(trees, id) ? 'no-image' : 'node-not-found',
        findNodeAnywhere(trees, id)
          ? `"${id}" has no picture of its own; ask for the component that holds it`
          : `no node "${id}"`,
        { components: ids },
      );
    const name = tree.file.replace(/^case-(\d+)\.json$/, 'c$1');
    const file = path.join(imagesDir, `${name}-${mode}.png`);
    if (!existsSync(file))
      return errorResult('no-image', `the picture of "${id}" is missing`);
    return {
      content: [
        { type: 'text', text: JSON.stringify({ node: id, mode, format: 'png' }) },
        {
          type: 'image',
          mimeType: 'image/png',
          data: readFileSync(file).toString('base64'),
        },
      ],
    };
  }

  function findNodeAnywhere(list, id) {
    return list.some((t) => findNode(t.root, id));
  }

  return {
    handle(method, params) {
      if (method === 'initialize')
        return {
          result: {
            protocolVersion: params?.protocolVersion ?? '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: { name: 'design', version: '1' },
            instructions:
              'Read-only access to a design: the node tree of a component, its variables and its picture.',
          },
        };
      if (method === 'ping') return { result: {} };
      if (method === 'tools/list') return { result: { tools: TOOLS } };
      if (method === 'tools/call') {
        const args = params?.arguments ?? {};
        switch (params?.name) {
          case 'get_node_tree':
            return { result: nodeTree(args) };
          case 'get_variables':
            return { result: variables(args) };
          case 'get_node_image':
            return { result: nodeImage(args) };
          default:
            return { error: { code: -32602, message: `unknown tool ${params?.name}` } };
        }
      }
      if (method === 'resources/list') return { result: { resources: [] } };
      if (method === 'prompts/list') return { result: { prompts: [] } };
      return { error: { code: -32601, message: `method not found: ${method}` } };
    },
  };
}

function option(argv, name) {
  const at = argv.indexOf(name);
  return at < 0 ? undefined : argv[at + 1];
}

function main(argv) {
  const exportDir = option(argv, '--export');
  const imagesDir = option(argv, '--images');
  if (!exportDir || !imagesDir) {
    console.error('Usage: node design-server.mjs --export <dir> --images <dir>');
    process.exit(2);
  }
  const server = createDesignServer({
    exportDir: path.resolve(exportDir),
    imagesDir: path.resolve(imagesDir),
  });
  createInterface({ input: process.stdin }).on('line', (line) => {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.id === undefined || msg.method === undefined) return; // a notification, or not a request
    const answer = server.handle(msg.method, msg.params);
    process.stdout.write(
      JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...answer }) + '\n',
    );
  });
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(import.meta.filename)
)
  main(process.argv.slice(2));
