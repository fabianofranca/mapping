// Importing `?raw` returns the file's text: Vite does this in the tests and the esbuild
// plugin (mcp/build.mjs) does it in the build. In the app, the type comes from `vite/client`.
declare module '*?raw' {
  const text: string;
  export default text;
}

// The reference libraries embedded in the server (stage #2861): a gzip archive that the esbuild plugin
// (mcp/buildPlugins.mjs) and the Vite one (tests/support/mcpVitePlugins.ts) build from the sources, through
// `buildReferenceArchive` (mcp/referenceLibraryFiles.mjs).
declare module 'reference:archive' {
  const bytes: Uint8Array;
  export default bytes;
}
