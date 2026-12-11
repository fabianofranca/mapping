# Embeddable viewer (`viewer/`)

A Mapping tool for those who develop `mapping-viewer`: a **read-only viewer**, framework-free, that a host site embeds (React included) to draw a screen from a component library and a screen description, updating in real time. It is not consumed by the app; it uses the engine that already lives in `src/`. The usage guide for those who install the package is [`PACKAGE-README.md`](PACKAGE-README.md).

## Structure

- Core, at the root of the folder:
  - `index.ts`: public entry of the core (`createViewer` and the engine re-exports).
  - `viewer.ts`: `createViewer`, `Viewer`, `ViewerOptions`; applies Konva's pixel ratio cap (2) when the first viewer is created. Its stage has three layers, bottom to top: the background (the screen's `artboard`), the content (the `ScreenRenderer`'s drawings) and the overlay (hover and selection, `listening: false`). The background has a layer of its own because a component's `blendMode` mixes only with the drawings of the content layer, never with the screen background.
  - `react.tsx`: `<MappingViewer/>` wrapper, a `<div>` that hosts a `createViewer`.
  - `tree.ts`: `screenTree` and `flattenTree` (tree of instances, pure).
  - `formats.ts`: the `mapping-viewer/formats` entry (stage #2059): `screenFromFormat` reads a file through the specialization's format plugin (`formatVersion` 22), `disposeFormatSandbox` and `FORMAT_SANDBOX_CSP`. Its own bundle, because it carries the plugin path (about twice the core).
  - `formatSandbox.ts`: the viewer's frame for that plugin: the app's sandbox iframe and `blob:` Worker (`src/app/formatRunner.ts`), with `srcdoc` set through a Trusted Types policy named `mapping-viewer`, one iframe per page, and every refusal of the host page reported as `sandbox-unavailable`.
  - `host.ts`: `loadLibraryFromUrl` and `registerLibraryFonts`, host functions (network and fonts); the core does neither.
  - `remoteImages.ts`: remote images, off by default and always `pixelSafe`.
  - `build.mjs`, `packageManifest.mjs` and `tsconfig.json`: the package build, its manifest (version and dependencies; the declarations test reads it) and the type declarations.
- `demo/`: demo page in real React 19 (no `preact/compat`), with its own CSS (`--demo-*`, without the app's tokens). It is a copyable example of a host. It has four datasets: "Examples" and "Material 3" (a screen as JSON), "Material 3 (SDUI)" (an SDUI JSON translated by the specialization's `origins`, through `source`) and "File format (SDUI)" (the `examples/libraries/sdui-backend/` package, loaded by Vite imports, whose `home.sdui.json` sits in an editable text area: each edit calls `screenFromFormat` of `mapping-viewer/formats`, the last call wins, the plugin's warnings and error (code, message and `line:column`) go in the panel and an error keeps the last screen).
- `samples/`: bundled examples (`samples.ts`, `samplesMaterial3.ts`, `settings.sdui.json`), used by the demo and by the model and canvas tests.
- The tests live in `tests/viewer/`. The drawing itself is the `ScreenRenderer` of `src/canvas/components/`.

## Commands

```bash
npm run dev:viewer    # React demo in development (vite.viewer.config.ts)
npm run build:viewer  # generates dist-viewer/ (tsc runs first and checks the types)
cd dist-viewer && npm pack   # generates mapping-viewer-<version>.tgz to install in the host
```

The demo is not part of `npm run build` or of the deploy. `npm run build:viewer` generates `mapping-viewer.js` (core), `mapping-viewer-react.js` (wrapper) and `mapping-viewer-formats.js` (the `./formats` entry, without Konva), minified ESM, with external maps and Konva bundled, plus `package.json`, `types/` and the package's `README.md`. At the end it checks that every file pointed to by `exports` exists. The package version is the `VIEWER_VERSION` constant of `packageManifest.mjs` and goes up with API changes.

## API summary

- `createViewer(container, { library, screen, source, sourceSystem, onSource, drawingMode, direction, classes, arrows, onHover, onClick, onLink, onWarnings, measure, fonts, fit, padding, interactive, selectionColor, hoverColor, remoteImages, allowOrigin })` returns `{ update, redraw, setSelection, setHover, setInteractive, fit, scale, boxOf, instanceAt, clientToScreen, warnings, screen, toDataURL, dispose }`. `source` (external JSON) wins over `screen`, `sourceSystem` chooses the specialization's origin, `onSource` receives each computed screen, `fonts` sets the default font of the texts and `screen()` returns the drawn screen.
- The container may have padding and a border: the stage takes the usable area and `clientToScreen` discounts them. Resizing is applied on the next frame, once, however many `ResizeObserver` notices arrive.
- `update` diffs by identity (`===`): only new instances or instances with a new object are re-instantiated. Drawing runs in `requestAnimationFrame`, at most once per frame.
- `direction` (`ltr`, the default, or `rtl`) is the reading direction of the screen computed from `source`: it goes to `layoutScreen` (mirrors the in-flow roots, the logical anchors and the slots) and to the component engine; it wins over the origin's `screen.direction`. It changes through `update({ direction })` (or the wrapper's prop) and recomputes the screen. The computed screen carries the direction in `Screen.direction` (only `rtl`; without the key it is `ltr`), and the inside of each component follows it, including in a ready-made `screen` (without `source`), which already carries the boxes and is not recomputed; the `direction` option, if given, wins over the screen's.
- `classes` (set id → class id) chooses the container classes of the screen computed from `source` (`$container.<set>`, stage #2473): a chosen set of the specialization's `containerClasses` takes its class from here, a computed set (`by`) from the screen's size, and a class the set does not declare is dropped. It is compared by content: `update({ classes })` (or the wrapper's prop) with the same entries does nothing, with others recomputes the screen. The computed screen carries them in `Screen.classes`; a ready-made `screen` (without `source`) ignores the option and is drawn with its own `Screen.classes`. The renderer re-instantiates only the instances whose component reads the changed part of the container.
- `drawingMode` chooses the entries of the specialization's `tokens`. It is a string (`light`, `dark`…), which sets that entry on every axis that declares it (the axes that lack it keep their first entry), or a map axis → entry (`{ theme: 'dark', density: 'compact' }`), where an axis left out uses its first entry. Without it (or with an entry the axis does not declare) the first entry of each axis applies. The viewer has no project or container: the selection is only the option's. Changing it at runtime (`update({ drawingMode })`, or the wrapper's `drawingMode` prop) redraws without reloading the library or the screen (the library with the selection's tokens is kept per canonical selection: an equal map, in another key order or with a default entry spelled out, does not redraw). With `source`, the same selection resolves an origin's `screen.background` that is a `{ "$token": "<name>" }` (formatVersion 23): the screen background follows `drawingMode` (a color string in the `Screen`, composited over white; a missing or non-color token gives `#FFFFFF`). The built-in `font-sans` and `font-mono` tokens are worth the built-in Mapping Sans/Mono (or the `fonts` option) in any mode, unless the specialization redefines them.
- `arrows` (`readonly ViewerArrow[]`, `{ from, to, name?, style?, typeId?, values? }` by instance id; stage #4306) draws arrows between instances in a layer between the drawings and the highlights, with the canvas's route (`style` defaults to `curve`) and the look the library type `typeId` declares (`lookOfType`, with the case `values` picks, the color in the `drawingMode`); the default palette follows the screen `background`. Image only: `instanceAt`, `onHover` and `onClick` ignore them and `toDataURL()` includes them; an arrow whose end is not an instance of the screen is skipped. It changes through `update({ arrows })` (identity) or the wrapper's `arrows` prop; the `Screen` format is unchanged. The code is in `arrows.ts`.
- `<MappingViewer library screen selection hover interactive ... />` reads the callbacks by ref and survives `<StrictMode>`.
- Package images (an `image` node citing a `.png`/`.jpg`/`.jpeg`/`.webp` file of the library) are drawn from the bytes handed to `loadLibrary` (`TextFile.bytes`): no option, no network, no CSP change; limits of 1 MB and 2048 px per image; they are decoded with `createImageBitmap` through `src/storage/packageImages.ts`. Without bytes (`loadLibraryFromUrl` does not fetch image files), or on a decode failure, the placeholder. See `PACKAGE-README.md`.
- The library comes from `loadLibrary(files)` (or `loadLibraryFromUrl`); the screen, from `parseScreen(json)`, from an object or from a source JSON (`source`) translated by the specialization's declaration. `source` reads the `origins` of specializations up to `formatVersion` 21; from 22 a specialization has no `origins` (the plugin of a file format replaces it), so a file in an external format is read with `screenFromFormat` of `mapping-viewer/formats` (the plugin runs in a sandbox of the host page, with a CSP of its own; the host's CSP needs three entries, see `PACKAGE-README.md`) and the resulting `screen` goes to `createViewer` (#2059).
- `screenFromFormat(library, text, { format, measure })` of `mapping-viewer/formats` returns `{ screens, screen?, warnings, error? }` and never rejects; `error.code` is `sandbox-unavailable` when the host page's CSP or Trusted Types refuse the sandbox (the exact values are `FORMAT_SANDBOX_CSP`). `disposeFormatSandbox()` removes the page's iframe.
- The default `fonts` are the model's built-in Mapping Sans/Mono, embedded in the bundle (about 100 KB larger); the viewer registers them on the first `createViewer` (and `screenFromFormat` before measuring) and redraws when they load, so the host passes nothing. The `fonts` option still overrides. Library fonts stay the host's: it registers them and calls `redraw()` (or changes `fontsVersion` in the wrapper).

The details of each option and each export are in `PACKAGE-README.md`.

## What is left out, on purpose

- **Dragging and resizing**: that is editing. The core gives click selection, hover and the no-interaction mode (`interactive: false`); `boxOf`, `scale` and `clientToScreen` let the host draw its own DOM handles. Whoever needs dragging wires the gesture into the groups via `ScreenRenderer` (exported).
- Network and fonts in the core: they stay in `host.ts`, for the site that installs the package.
- Tokens and i18n of the app: the demo does not use them. The package uses only `tokenValue` (`src/theme/tokens.ts`, light theme) for the default highlight colors (`color-accent` and `opacity-viewer-hover`) and for the default font stack; it uses neither `t()` nor CSS.

## Open points

- `toDataURL` captures only what fits in the `Stage`: with a numeric `fit` larger than the container, the screen comes out cropped.
- The two bundles duplicate Konva: whoever uses both on the same site loads two copies; the way out would be a single bundle with the wrapper inside.
- Test with the real JSON of an SDUI backend (the `settings.sdui.json` example passes without warnings).

## Folder rules

TypeScript strict, no `any`, no network requests; React is a development dependency only and only of the demo; the demo uses the `viewer` profile CSP (`static` plus `worker-src 'self' blob:` and the sandbox bootstrap hash that the format plugin needs, with no Trusted Types) only in the demo build (`vite build --config vite.viewer.config.ts`, output in `dist-viewer-demo/`, which also works over `file://`); in `npm run dev:viewer` the Vite server does not apply that CSP. Image by URL only through the loader of `src/canvas/components/` (the lint rule also applies in `viewer/**`).
