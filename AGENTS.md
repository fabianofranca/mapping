# AGENTS.md

## Project

**Purpose.** Mapping gives the agent the same visual reference the human has. That reference is what the result of whatever gets built later is compared against and measured by.

Specializations specialize that purpose: each one brings the specific tools for one kind of result, for example the data to generate code or the data to generate a cartoon. The core stays generic.

**Principles.**

- **The tool informs, it does not lock.** It gives the agent the resources and their documentation; findings and rules never block.
- **The strategy belongs to the agent with the user.** The tool prescribes no workflow, default step or preferred path; what to build and how is agreed between the two.
- **The agent only proposes; the person applies.** Every change by an agent arrives as a proposal the person reviews in the app.

Mapping: a web app to mark rectangular areas on images, organize them into layers and annotate them with key-value pairs, saving everything in a `mapping.json` next to the images.

**Before any task of a stage, read its GitHub issue and [`docs/PROCESS.md`](docs/PROCESS.md)** (label `ready` or `in-progress`, with the phase sub-issues and comments). Work on **one phase at a time**, in order, and tick the finished checkboxes in the phase sub-issue. The reference is in `docs/` (`MODEL.md`, `ARCHITECTURE.md`, `FORMAT.md`, `SPEC-FORMAT.md`, `COMMENT-FORMAT.md`, `MCP.md`, `AGENT-GUIDE.md`, `DESIGN-SYSTEM.md`); the plan of finished stages is in the closed `in-progress` issues. Manual test scripts: `docs/TESTING.md`; the cloud tester's prompt: `docs/TESTING-NUVEM.md`.

Repository skills live in `.agents/skills/` (multi-harness layout and symlinks in [`docs/HARNESSES.md`](docs/HARNESSES.md)): **`spec-author`** writes and validates specializations (`docs/SPEC-FORMAT.md`; its prompt gives the origin, `id`, `formatVersion` and platforms, template at the end). **`detalhar-backlog`** coordinates Opus subagents that detail as `ready` stages every `roadmap` and `bug` not `ready` yet: first it proposes merging issues into one epic, and questions reach the owner through the question picker (`docs/FLOW.md`). **`implementar-fila`** coordinates sequential implementation of `ready` stages (ordered by `**Depende de:**`), with phases, tester, fixes until the ❌ are zero and the "Fila de desenvolvimento" panel; each epic's merge waits for the owner unless `mesclar=auto` is written by them (`docs/FLOW.md`). To use `spec-author` in a mapped repository, copy the folder to its skills folder or your user skills folder. `examples/workspace/` is the skeleton of a central folder of mappings (server, roots, skill and `AGENTS.md` for any MCP client). The **interactive guide** (`public/guide/`, generated) and the **example project** (`examples/full-example/` and the zip) come from one source; see `docs/GUIDE.md`. `viewer/` is the embeddable viewer (package `mapping-viewer`), with the React demo in `viewer/demo/`; structure and commands in `viewer/README.md`.

## Stack

- Vite + TypeScript (strict) + Preact + @preact/signals
- Konva.js (canvas), JSZip (zip), zod (schema validation), idb (IndexedDB)
- vite-plugin-singlefile: the build produces **one self-contained `dist/index.html`**
- Vitest for tests
- Deploy: GitHub Pages via GitHub Actions

## Commands

```bash
npm run dev       # development server
npm run build     # generates dist/index.html
npm test          # vitest
npm run test:coverage # vitest with a coverage report
npm run test:durations # regenerates tests/support/durations.json (balances the CI shards)
npm run test:queue # only the queue tooling tests (CI: `queue-tests` job)
npm run test:perf # only the performance budgets (own CI step)
npm run test:scale # growth tests (n and 4n markings, ratio < 6×); outside npm test, CI after test:perf
npm run perf:canvas # canvas in real Chromium on dist/index.html (2,000 and 5,000 markings)
npm run perf:app # like perf:canvas, on a 14 MB project; needs `build`, `build:mcp`
npm run perf:mcp # like perf:app, MCP over stdio; needs `build:mcp`
npm run perf:batch # like perf:mcp, R75.13's batch
npm run perf:catalog # like perf:app; needs `build`
npm run test:e2e  # Playwright on dist/index.html; runs in CI (locally: build, PLAYWRIGHT_CHROMIUM_EXECUTABLE=<chrome>)
npm run build:mcp # generates dist-mcp/mapping-mcp.js (MCP server)
npm run dev:viewer # demo of the embeddable viewer in a React host
npm run build:viewer # generates dist-viewer/ (mapping-viewer.js, mapping-viewer-react.js, types/)
npm run build:example # generates examples/full-example.zip and examples/full-example/specs/
npm run build:guide # generates public/guide/index.html (the guide; `npm run build` runs it; a test checks it)
npm run lint      # eslint + prettier --check
npm run lint:ci   # the same lint with a cache in .cache/ (only CI uses it)
npm run typecheck # tsc --noEmit (app and mcp/); types are only checked here: `build` and `build:mcp` do not run `tsc`
```

Before finishing any task: `npm run lint && npm run typecheck && npm test && npm run build` must pass (queue: item 5 of "For the phase session", `docs/FLOW.md`).

## Architecture rules

- `src/model/` holds only pure, immutable functions, without DOM. All business rules live here and are tested.
- **`src/model/` must not depend on browser APIs** (DOM, `window`, `document`, IndexedDB, File System Access, `createImageBitmap`, `Image`, canvas, `localStorage`). The MCP server in Node reuses it. Everything browser-dependent (image dimensions, EXIF, bitmaps) lives in `src/storage/` or `src/canvas/` and hands ready data to `model/`. Enforced by ESLint (`no-restricted-globals`/`no-restricted-imports` in `src/model/**`) and the `model` Vitest project (`environment: 'node'`).
- Every project mutation goes through a store action. Never change the state directly in a component.
- The project state (JSON + undo) is separate from the UI state (selection, visibility, mode, viewport).
- Lookups by id and groupings of the project use `projectIndex(p)` (`src/model/projectIndex.ts`, memoized by project version), never `find`/`filter` inside loops. The derived editor state (indicators, visibility, pending items, list) lives in `src/store/derived.ts` and is read by canvas, panel and list, without recomputing.
- **Spaces, containment and arrows:** a marking lives in the container's space (its pixels) or in the canvas's (`containerId` null; one per page); who contains whom is decided by `settleHierarchy`: by geometry for an **observation** marking (among observation ones), by the stored `parentId`/`slot` for a **materialized** one (type with a `component`, `src/model/nature.ts`; only an invalid parent is dropped), never a geometric parent. It runs at the end of every model operation that changes geometry (previews use `settle: false`; the gesture ends by repeating the operation with `settle: true`, in one undo entry). `settleFrom` (clipped) equals the full settle. The parent of an observation marking is never chosen by hand; no intersection is computed outside the model. The arrow (`arrows`) is a marking that points, outside the containment tree; the floating one (`floating`) too; a decorative one is a child, never a parent.
- **Resolved values (type styles):** read an annotation's meaning through `resolvedValues(p, annotation, type)` (`src/model/styleResolve.ts`), not from `annotation.values` (a linked field stored empty follows its style); `freeVersionOf` uses it, the other readers follow in #4147; stored `values` stay as `mapping.json` holds them.
- **Materialized layout:** a materialized marking's rect is laid out only by `layoutAfterOperation` (`src/model/materializedLayout.ts`), after each operation, in the store hook, the MCP batch and the previews; model operations never lay out.
- **Authorship:** `created`/`edited` are written only by the store's stamp (`stampAuthorship`); the model, MCP and proposals never write them, the merge only merges them.
- A free layer lives only while it has annotations: `dropEmptiedLayers` runs in `store.apply` and at the end of the MCP batch, never on load, undo or redo.
- **A specialization's code only runs isolated:** format plugins in QuickJS (`mcp/pluginRunner.ts`) or, in the app and the viewer, in a sandbox iframe and Worker (`src/app/formatRunner.ts`, `viewer/formatSandbox.ts`); never `eval`, `new Function` or `node:vm` on it.
- `mapping.json` is only written by the session (`src/store/session.ts`): it checks the file (`revision`, content) and writes `revision + 1`; nothing else writes the project storage. `people/` too (`src/store/people.ts`), with `shared.json` and the shared `people/` (`store/sharedFolder.ts`). The exceptions: the git merge driver (`mcp/mergeDriver.ts`) and, with the session suspended, the branch switch and Discard merge (`src/store/gitSwitch.ts`, `gitMerge.ts`). External changes (MCP, editor) become a reload or the "Project changed outside the app" dialog.
- The canvas draws at most once per frame (`requestAnimationFrame`); pan and zoom do not recompute data that depends only on the project.
- A gesture (drag/resize) produces **one** undo history entry.
- Konva is isolated in `src/canvas/` (imperative `CanvasController`). Preact components do not import Konva, except `CanvasHost`. Do not use `react-konva`.
- The coordinates of the markings are **always** in pixels of the original image. Screen/canvas conversions live only in `src/canvas/`.
- No hardcoded UI string: everything goes through `t()` with keys in `src/i18n/pt-BR.ts` and `src/i18n/en-US.ts`.
- No fixed design value (color, spacing, radius, font, opacity, duration, z-index) outside the tokens: use `var(--…)` from the tokens of `src/theme/tokens.ts`. A control border uses `--color-border-control`; `--color-border` is only a divider. The canvas reads the theme's tokens. A test (`tests/theme/tokenLiterals.test.ts`) looks for literals in the CSS.
- Form controls and buttons come from `src/ui/controls/` (`Button`, `IconButton`, `TextField`, `Select`, `Choice`, `Segmented`, `Tabs`, `Tooltip`) and icons from `<Icon name="…" />` (`src/ui/icons.tsx`); do not create a loose button, field or icon. Height, radius and icon come from the `--control-*` roles (28px/16px).

## Runtime environment restrictions

- The `index.html` must work on **`file://` in desktop Chrome/Edge** and hosted on **GitHub Pages**:
  - no external module imports at runtime and no network requests;
  - the service worker is only registered when `location.protocol === 'https:'`;
  - detect features at runtime (`showDirectoryPicker`, IndexedDB, `navigator.canShare`) and degrade gracefully;
  - the `dist/index.html` carries a **CSP** in a `<meta>` generated at build time (`pwa/csp.ts`; hashes of the embedded blocks, no `'unsafe-inline'`/`'unsafe-eval'`, `connect-src 'none'`). Hence: no `style=""` or inline handlers in the HTML, no `eval`/`new Function`, no `setAttribute('style')`, no `fetch`/XHR/WebSocket. The app's CSP also allows `https:`/`http:` in `img-src`, `worker-src blob:` and the sandbox bootstrap hash (generated), and requires Trusted Types: no `innerHTML`/`outerHTML`/`insertAdjacentHTML`/`dangerouslySetInnerHTML` with content and no `script.src` (build the DOM with JSX or `textContent`), and an image by URL only through the loader in `src/canvas/components/` (or `src/storage/` for `blob:`; lint rule). The guide uses `static` (no remote image or Trusted Types); the viewer demo, `viewer` (`static` + sandbox). Never write the CSP by hand (`docs/ARCHITECTURE.md`).
- **Desktop only**: minimum window of 900×720 px, mouse and keyboard, plus a finger on a Windows touch screen (Chrome or Edge, all gestures). Below 900 px wide or 720 px tall the app shows the "Open in a larger window" notice in place of the screen, without unmounting anything. There is no phone layout. An Android tablet (900×720+) works without guarantee; the iPad is out.
- Wrap every `localStorage`/IndexedDB access in try/catch.

## Code

- **Language:** everything in the repository and on GitHub is in **English**: identifiers, file names, comments, docs, tests, error and MCP messages, commit messages, and issues, PRs and agent comments on GitHub. Brazilian Portuguese (pt-BR) stays only where decision 2 of #741 allows: `src/i18n/pt-BR.ts` and the `pt-BR` parts of the bilingual modules of `src/i18n/`, the pt-BR strings of the interactive guide, the locale tests that check pt-BR text, the declared fixtures, the protocol terms (`PROTOCOL_TERMS`, only inside backticks or quotes) and `mappings-workspace/`. The app UI stays bilingual (same keys); chats with the owner stay in Portuguese.
  - **Guard:** `tests/tooling/portugueseGuard.test.ts` fails, with file and line, on Portuguese characters or common Portuguese words outside the exception list in `tests/tooling/portugueseAllowlist.ts` (each with a reason). New Portuguese gets translated; a new exception needs a reason that fits the cases above, a new frozen term a script, skill or test that matches it.
- **Design-tool names:** write "a design tool" or `design-tool`, never a tool's name; `tests/tooling/designToolGuard.test.ts` fails on one outside `tests/tooling/designToolAllowlist.ts` (only the example sheet of `docs/SIGNATURE-FORMAT.md`, until it leaves).
- **Spelling:** American English (`color`, `behavior`, `center`, `canceled`); external values stay as they come.
- TypeScript strict, no `any` (use `unknown` + validation).
- Small, functional components; logic outside them.
- No dependencies beyond the stack above without a PR justification.
- **Complexity per function:** a new or changed function stays at cyclomatic complexity up to 10 (ESLint `complexity`, an error in `src/**` and `mcp/**`); legacy above that is in `eslint-suppressions.json`, where the per-file count can only go down.
  - Whoever reduces a suppressed function below the limit runs `npx eslint --prune-suppressions` in the same PR.
  - `eslint-disable` is not used for `complexity`: the exception lives in the suppressions file.
  - A suppressed function the phase had to touch need not be reduced (just add no other one above the limit in the file); big debt becomes a `roadmap` issue.

## Workflow (summary)

- The owner uses Claude Code **from a phone** and runs nothing locally.
- **Session start:** the session works directly in the repository folder (no worktree unless asked), on the branch in use. Before any new task, go to an up-to-date `main` (`git switch main && git pull --ff-only`) and create the epic branch from there; if there is an uncommitted change or the branch in use is not merged, ask the owner before switching.
- Nothing is implemented without a `ready` issue (or `in-progress`, when resuming), and everything reaches `main` through an epic (`epic/<name>`, with a PR to `main`); each phase is a short branch with a PR to the epic. The exception is the fast track: a small process tweak goes in a one-PR epic, with no `ready` or phases, through the `/via-rapida` skill (`.agents/skills/via-rapida/SKILL.md`; "except the fast track").
- **Before opening an issue, branch, PR or session, read [`docs/PROCESS.md`](docs/PROCESS.md)** (the sections that apply to the task): planning in issues, labels, bugs, automated flow, code review, test scripts, PR description, model use and stages. The ready-made messages are in [`docs/FLOW.md`](docs/FLOW.md).

## Mapping workspace

`mappings-workspace/` holds the Mapping projects that design this app (screens, flows and components as markings and annotations). Isolated from the app code: ignored by eslint and prettier, in no build, exempt from the Portuguese guard (except `setup.sh`, `watch-comments.mjs` and the managed block of `AGENTS.md`). Read `mappings-workspace/AGENTS.md` first. The `mapping` MCP server is in `.mcp.json`. Never edit `mapping.json`, `specs/` or `proposals/` by hand: use the MCP.
