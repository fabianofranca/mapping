# Shared screen libraries

Two libraries of different natures that every stage of the roadmap "Screens from a request or a reference
image" (stage #3584 and the stages after it) tests on. They are **fixtures**, not distributed examples: they
are not in `examples/`, in the example zip, in the interactive guide or in `examples/README.md`.

| Library  | Folder    | Nature | Root type | Phase |
| -------- | --------- | ------ | --------- | ----- |
| `ui`     | `ui/`     | rich   | `screen`  | SB1   |
| `blocks` | `blocks/` | bare   | `pane`    | SB2   |

`blocks` arrives with SB2; this file is completed then. Everything below describes `ui`.

## Who reads them

- The tests, through `tests/support/screenLibraries.ts` (`SCREEN_LIBRARIES`, `loadScreenLibrary`, `readOperations`).
- The screen-quality benchmark and the manual script of the stage, which copy a folder into a workspace's `specializations/`.

Never read the files by hand in a test: add the library to `SCREEN_LIBRARIES` and use the helper, so a new
library is one entry.

## The reuse contract

1. **Both libraries are at specialization `formatVersion` 28 and `version` 1**, one package folder each, and every
   component and document file carries the library prefix (`components/ui-button.json`, `docs/ui-button.md`), so a
   phase can cite a file by its prefix.
2. **Ids, field keys, options and slot ids are the contract.** The tables are in
   `tests/model/screenLibraries.test.ts`; a test of a later stage can rely on them. Sizes, drawings and token
   values are not part of the contract.
3. **`ui` is the library that declares the roadmap's new optional metadata** (`design`, `usage`, patterns), each
   added by the stage that creates it. **`blocks` never declares any of it**: it is the proof that every tool
   works on a library as it is today (its deny list is in `tests/model/screenLibraries.test.ts`).
4. **Extending `ui`:** raise its `version`, keep every existing id and key, add the new metadata, and update the
   tests in the same PR. Nothing in a name, a description or a document may cite a real library, design system or
   platform (a test checks it).
5. **Team is the only subject of examples.** The skill, the guide and these fixtures never show a benchmark case:
   an example that teaches the test would spoil the measurement.

## `ui`

A neutral, touch-first product library with everything a library can declare today: three layers (`layout`,
`content` and `controls`), 27 types with fields, slots, documents and examples, two library documents
(`conventions`, `content`), design tokens with the `theme` axis (`light` and `dark`), three ready-made
containers (`Phone` 360 × 800, `Tablet` 768 × 1024, `Desktop` 1280 × 800), the computed `window` class set,
accessibility (the root `touchTarget` is 24 × 24 with `spacing`) and its own icon set. It declares no fonts, no
platforms, no `code` and no file format.

Two details the tests rely on:

- Every container type that hugs its content has a `minSize` floor (`column`, `row`, `list`) or a slot
  `minHeight` (`screen` bottom, `empty-state` action). The first child of a `hug` parent is checked against the
  parent's box _before_ the parent grows, so without the floor the batch would warn
  `did not fit in the slot … enlarge the component` on a perfectly good screen.
- `link` is 20 units high on purpose (below the 24-unit touch minimum): two links with no gap are the known
  finding below.

## The fixture screens

Each file in `screens/` is an `operations` array (what `operationsFile` takes) for a project where the library
is **already applied**. Whoever starts from an empty project puts `apply_specialization` first, with `file` set to
the library's folder in the workspace (`tests/mcp/screenLibraries.test.ts` shows it).

| File                                       | What it is                                                                                                     |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `screens/ui-team.operations.json`          | The screen **Team** (a title bar, a search field, three members, one main action) and its three states, below. |
| `screens/ui-team-overflow.operations.json` | Team with one value changed, so that `plan_changes` gives exactly one `component-overflow`.                    |
| `screens/ui-team-finding.operations.json`  | The known finding: two `link`s in a `column` with `gap` `none`.                                                |

**Team and its states.** The main container has the alias `$team` (`Team`, 360 × 800, background token
`surface`); the three states, `Team — empty`, `Team — loading` and `Team — error`, are containers created with
`variantOf: "$team"`, so the four share one `variantGroup`. The empty state shows an `empty-state` with its
action, the loading state a `skeleton` and the error state an error `banner` with a secondary button. A
variant is the same screen in another state, and a `missingTypes` hint between states is expected.

**The overflow.** The only change from `ui-team.operations.json` is the `label` of the button `$t_invite` (the
main action): a label of about ninety characters, which a button that hugs its label cannot hold in a 360-unit
screen. The result is exactly one `component-overflow` (the `button`, `kind` `content`) and nothing else.

**The known finding.** Two `link`s (`Read the terms`, `Get help`) in a `column` with `gap` `none` are 20 units
high with no space between them, so the touch target audit gives two `touch-target-small` warnings with a
`spacing` entry (each link is too close to the other). `propose_changes` still writes the proposal: a finding
informs, it never blocks. No change to the fixture was needed; if a later edit to `link` or to the root
`touchTarget` stops the finding from coming out, change the fixture (a smaller gap or a taller link), never the
library's `touchTarget`, and say how here.

## The helper

`tests/support/screenLibraries.ts` exports:

- `SCREEN_LIBRARIES`, for `describe.each`: per library the `id`, the `dir`, the `specFile`, the `nature` (`rich` or
  `bare`), the `rootType` and the `screens` (`team`, `overflow` and, for `ui`, `finding`);
- `packagePaths(lib)`, `libraryFiles(lib)` and `readSpecJson(lib)`: the files of the package, as the validator reads
  them;
- `readOperations(path)`: a fixture screen;
- `loadScreenLibrary(lib)`: the specialization, its components as a catalog and a project with the library applied
  and one container, like `tests/support/materializedSizeLibrary.ts`.
