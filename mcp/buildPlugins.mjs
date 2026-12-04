// The esbuild plugins that bundle `mcp/` (and what it imports from `src/model/`) into one file: shared by
// `mcp/build.mjs` and the testing generators that bundle the server's code (`scripts/testing/library-update-project.mjs`).
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { transform } from 'esbuild';
import { fontFiles } from './fontFiles.mjs';
import { harfbuzzSourceFilter, patchHarfBuzzSource } from './harfbuzzFiles.mjs';
import { buildReferenceArchive, referenceSourceFiles } from './referenceLibraryFiles.mjs';
import { wasmFiles } from './wasmFiles.mjs';

// `import bytes from 'wasm:<codec>'` embeds the bytes of the image codec's WebAssembly module
// (@jsquash). The packages have a `.d.ts` next to each `.wasm`, so the import goes through this
// virtual name (typed in mcp/image/wasm.d.ts).
const require = createRequire(import.meta.url);
const wasmModules = {
  name: 'wasm-modules',
  setup(esbuild) {
    esbuild.onResolve({ filter: /^wasm:/ }, (args) => {
      const file = wasmFiles[args.path];
      if (!file)
        return { errors: [{ text: `unknown WebAssembly module: ${args.path}` }] };
      return { path: require.resolve(file), namespace: 'wasm-bytes' };
    });
    esbuild.onLoad({ filter: /.*/, namespace: 'wasm-bytes' }, async (args) => ({
      contents: await readFile(args.path),
      loader: 'binary',
      watchFiles: [args.path],
    }));
  },
};

// `import bytes from 'font:sans'` embeds the bytes of the free TTF (mcp/fonts/), like the wasm ones.
const fontModules = {
  name: 'font-modules',
  setup(esbuild) {
    esbuild.onResolve({ filter: /^font:/ }, (args) => {
      const file = fontFiles[args.path];
      if (!file) return { errors: [{ text: `unknown font: ${args.path}` }] };
      return { path: resolve(import.meta.dirname, file), namespace: 'font-bytes' };
    });
    esbuild.onLoad({ filter: /.*/, namespace: 'font-bytes' }, async (args) => ({
      contents: await readFile(args.path),
      loader: 'binary',
      watchFiles: [args.path],
    }));
  },
};

// `import bytes from 'reference:archive'` embeds the gzip archive of the reference libraries (stage #2861,
// `mcp/referenceLibraryFiles.mjs`): the official libraries and the examples, read through `list_reference_libraries`
// and `get_reference_file`. It is built here from the sources of the repository and never stored.
const repositoryRoot = resolve(import.meta.dirname, '..');
const referenceArchive = {
  name: 'reference-archive',
  setup(esbuild) {
    esbuild.onResolve({ filter: /^reference:archive$/ }, (args) => ({
      path: args.path,
      namespace: 'reference-archive',
    }));
    esbuild.onLoad({ filter: /.*/, namespace: 'reference-archive' }, () => ({
      contents: buildReferenceArchive(repositoryRoot),
      loader: 'binary',
      watchFiles: referenceSourceFiles(repositoryRoot),
    }));
  },
};

// QuickJS, the executor of the specialization's format plugins (`mcp/pluginRunner.ts`): esbuild
// resolves an `import` (and the `import()` inside the package) through the `import` condition of the
// package, the `.mjs` files, which find their own folder with `import.meta.url` (empty in a
// CommonJS bundle). The `require` condition, the `.js` and `.cjs` files, works in the bundle; the
// `.wasm` goes in as bytes (`wasm:quickjs`).
const quickJsVariant = {
  name: 'quickjs-variant',
  setup(esbuild) {
    esbuild.onResolve(
      { filter: /^@jitl\/quickjs-wasmfile-release-sync(\/emscripten-module)?$/ },
      (args) => ({ path: require.resolve(args.path) }),
    );
  },
};

// `harfbuzzjs` (the text shaper, WebAssembly): its wrapper ends with a top-level await, which a CommonJS bundle cannot
// hold, and its glue reads `import.meta.url`. `mcp/harfbuzzFiles.mjs` has the patch (and throws if the package no longer
// matches it); the wrapper is minified here, because the server's size is limited.
const harfbuzzModule = {
  name: 'harfbuzz-module',
  setup(esbuild) {
    esbuild.onLoad({ filter: harfbuzzSourceFilter }, async (args) => {
      const patched = patchHarfBuzzSource(args.path, await readFile(args.path, 'utf8'), {
        cjs: true,
      });
      if (patched === null) return null;
      const isWrapper = /index\.mjs$/.test(args.path);
      const contents = isWrapper
        ? (await transform(patched, { loader: 'js', format: 'esm', minify: true })).code
        : patched;
      return { contents, loader: 'js', watchFiles: [args.path] };
    });
  },
};

// `import text from './file.md?raw'` embeds the file's text (the documentation served as a resource).
const rawText = {
  name: 'raw-text',
  setup(esbuild) {
    esbuild.onResolve({ filter: /\?raw$/ }, (args) => ({
      path: resolve(args.resolveDir, args.path.slice(0, -'?raw'.length)),
      namespace: 'raw-text',
    }));
    esbuild.onLoad({ filter: /.*/, namespace: 'raw-text' }, async (args) => ({
      contents: await readFile(args.path, 'utf8'),
      loader: 'text',
      watchFiles: [args.path],
    }));
  },
};

export const mcpPlugins = [
  rawText,
  wasmModules,
  fontModules,
  referenceArchive,
  quickJsVariant,
  harfbuzzModule,
];
