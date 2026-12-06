# Shared screen libraries

Two libraries of different natures that every stage of the roadmap "Screens from a request or a reference
image" (stage #3584 and the stages after it) tests on. They are **fixtures**, not distributed examples: they
are not in `examples/`, in the example zip, in the interactive guide or in `examples/README.md`.

| Library  | Folder    | Nature | Root type | Phase |
| -------- | --------- | ------ | --------- | ----- |
| `ui`     | `ui/`     | rich   | `screen`  | SB1   |
| `blocks` | `blocks/` | bare   | `pane`    | SB2   |

The two are of different natures on purpose, so that nothing can pass by matching a name: `ui` is **rich**
(it declares everything a library can today) and `blocks` is **bare** (only the types). Everything under "`ui`" and
"`blocks`" below describes one of them; the rest holds for both.

## Who reads them

- The tests, through `tests/support/screenLibraries.ts` (`SCREEN_LIBRARIES`, `loadScreenLibrary`, `readOperations`).
- The screen-quality benchmark and the manual script of the stage, which copy a folder into a workspace's `specializations/`.

Never read the files by hand in a test: add the library to `SCREEN_LIBRARIES` and use the helper, so a new
library is one entry.

## The reuse contract

1. **`ui` is at specialization `formatVersion` 32 and `version` 4, and `blocks` at `formatVersion` 28 and `version` 1**
   (a library of an older version must keep working), one package folder each, and every
   component and document file carries the library prefix (`components/ui-button.json`, `docs/ui-button.md`), so a
   phase can cite a file by its prefix.
2. **Ids, field keys, options and slot ids are the contract.** The tables are in
   `tests/model/screenLibraries.test.ts`; a test of a later stage can rely on them. Sizes, drawings and token
   values are not part of the contract.
3. **`ui` is the library that declares the roadmap's new optional metadata** (`design` and `topics` on its documents, `usage`, patterns), each
   added by the stage that creates it. `ui` declares `usage` on every one of its types (`formatVersion` 30) and two screen patterns, `team-list` and `team-list-wide` (`formatVersion` 32; the pattern files and the document are in `ui/patterns/`; `team-list` is the Team screen of `screens/ui-team.operations.json`, with its three states). **`blocks` never declares any of it**, `usage` and `patterns` included, and stays at its older `formatVersion`: it is the proof that every tool
   works on a library as it is today (its deny list is in `tests/model/screenLibraries.test.ts`).
4. **Extending `ui`:** raise its `version`, keep every existing id and key, add the new metadata, and update the
   tests in the same PR. Nothing in a name, a description or a document may cite a real library, design system or
   platform (a test checks it).
5. **Team is the only subject of examples.** The skill, the guide and these fixtures never show a benchmark case:
   an example that teaches the test would spoil the measurement.

## The two natures

|                | `ui` (rich)                                          | `blocks` (bare)                                              |
| -------------- | ---------------------------------------------------- | ------------------------------------------------------------ |
| Audience       | A touch-first product                                | Dense panels, pointer-first                                  |
| Layers         | `layout`, `content`, `controls`                      | `parts` only                                                 |
| Types          | 27, with documents and examples                      | 14, nothing but the type, its fields and its slots           |
| Look           | Design tokens with a `theme` axis (`light`, `dark`)  | Literal colors and sizes inside the component files          |
| Metadata       | Descriptions, documents, accessibility, icons, more  | None: the deny list in `tests/model/screenLibraries.test.ts` |
| Container size | The three ready-made containers (`Phone` and others) | None: the fixture screen gives 1280 × 800 and a color        |

**The rule:** `ui` declares the new optional metadata of the roadmap, `blocks` never does. `blocks` is the proof
that every tool works on a library as it is today. The deny list (`description`, `doc`, `documents`, `examples`,
`tokens`, `accessibility`, `containers`, `containerClasses`, `appliesIn`, `icons`, `fonts` and the future keys
`topics`, `design`, `usage` and `patterns`) is walked over every level of `blocks.spec.json`; a later stage that names its
key differently adds it to the list in the same PR.

**No shared vocabulary.** No type id, field key, slot id or option of `blocks` is the same as one of `ui` for the
same job (`action`/`caption`/`tone` against `button`/`label`/`variant`, `input` against `text-field`, `entry`
against `list-item`, `pane` against `screen`, and so on for the fourteen types). A pair list in the test checks it.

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

## `blocks`

One layer, `parts`, and fourteen types. The ids, the field keys with their options and the slot ids are the
contract (the table is in `tests/model/screenLibraries.test.ts`):

| Type     | Fields                                          | Slots               |
| -------- | ----------------------------------------------- | ------------------- |
| `pane`   | none                                            | `body` (the root)   |
| `stack`  | none                                            | `parts`, vertical   |
| `strip`  | none                                            | `parts`, horizontal |
| `tile`   | none                                            | `body`              |
| `header` | `heading`                                       | none                |
| `copy`   | `words`, `scale` (`big`, `normal`, `small`)     | none                |
| `action` | `caption`, `tone` (`solid`, `outline`, `plain`) | none                |
| `input`  | `caption`, `content`, `hint`, `problem`         | none                |
| `toggle` | `caption`, `on` (`no`, `yes`)                   | none                |
| `entry`  | `main`, `detail`                                | none                |
| `rule`   | none                                            | none                |
| `tag`    | `caption`                                       | none                |
| `alert`  | `words`, `kind` (`note`, `problem`)             | none                |
| `loader` | none                                            | none                |

The `pane` is the root of a screen and covers the container. The slots declare no `accepts`: any part goes
anywhere. The components are small (24 high controls, 10 to 15 point text) with literal colors in the component
files. Like in `ui`, a container type that hugs its content has a `minSize` floor, so the first child does not
warn `did not fit in the slot` on a good screen. It has no documents, so `get_library_document` answers
`not-found` with nothing available, and no drawing axis, so `render_container` is called without a
`drawingMode`.

## The fixture screens

Each file in `screens/` is an `operations` array (what `operationsFile` takes) for a project where the library
is **already applied**. Whoever starts from an empty project puts `apply_specialization` first, with `file` set to
the library's folder in the workspace (`tests/mcp/screenLibraries.test.ts` shows it).

| File                                           | What it is                                                                                                     |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `screens/ui-team.operations.json`              | The screen **Team** (a title bar, a search field, three members, one main action) and its three states, below. |
| `screens/ui-team-overflow.operations.json`     | Team with one value changed, so that `plan_changes` gives exactly one `component-overflow`.                    |
| `screens/ui-team-finding.operations.json`      | The known finding: two `link`s in a `column` with `gap` `none`.                                                |
| `screens/ui-team-design.operations.json`       | The design batch: one finding of each of the six geometry checks and one contrast finding (below).             |
| `screens/blocks-team.operations.json`          | The same Team screen in the `blocks` vocabulary, and its three states.                                         |
| `screens/blocks-team-design.operations.json`   | The design batch of `blocks`: the same six findings with its own values, a contrast and a text-size finding.   |
| `screens/blocks-team-overflow.operations.json` | `blocks` Team with one value changed, so that `plan_changes` gives exactly one `component-overflow`.           |

**Team and its states.** The main container has the alias `$team` (`Team`, 360 × 800, background token
`surface`); the three states, `Team — empty`, `Team — loading` and `Team — error`, are containers created with
`variantOf: "$team"`, so the four share one `variantGroup`. The empty state shows an `empty-state` with its
action, the loading state a `skeleton` and the error state an error `banner` with a secondary button. A
variant is the same screen in another state, and a `missingTypes` hint between states is expected.

**The overflow.** The only change from `ui-team.operations.json` is the `label` of the button `$t_invite` (the
main action): a label of about ninety characters, which a button that hugs its label cannot hold in a 360-unit
screen. The result is exactly one `component-overflow` (the `button`, `kind` `content`) and nothing else.

**Team in `blocks`.** The same screen: a `header`, an `input` (the search), a `stack` of three `entry` parts with
`rule`s between them and one `action`, "Invite member". The container is 1280 × 800 with the literal background
`#F2F3F5` (the library declares no container), the states are created with `variantOf: "$team"` as in `ui`:
`Team — empty` (a `copy` and the `action`), `Team — loading` (the search and a `loader`) and `Team — error` (an
`alert` of kind `problem` and an outlined `action`).

**The overflow in `blocks`.** The only change from `blocks-team.operations.json` is the `caption` of the `action`
`$t_invite`: a sentence of about 270 characters. An `action` hugs its caption and a 1280-unit pane is wide, so
only a very long caption can overflow it (about 120 characters still fits). The result is exactly one
`component-overflow` (the `action`, `kind` `content`) and nothing else.

**The known finding.** Two `link`s (`Read the terms`, `Get help`) in a `column` with `gap` `none` are 20 units
high with no space between them, so the touch target audit gives two `touch-target-small` warnings with a
`spacing` entry (each link is too close to the other). `propose_changes` still writes the proposal: a finding
informs, it never blocks. `blocks` declares no accessibility, so it has no finding to give and no `blocks` finding screen. No change to the fixture was needed; if a later edit to `link` or to the root
`touchTarget` stops the finding from coming out, change the fixture (a smaller gap or a taller link), never the
library's `touchTarget`, and say how here.

**The design batch (design audit, stage #3587).** `ui-team-design.operations.json` and
`blocks-team-design.operations.json` are one container, `Team — spacing`, with six plain frames (observation
markings) whose children are placed by `rect`, so every gap is `placed` and decided by the fixture, not by a slot.
Each frame holds exactly one finding of one check; `tests/mcp/designAuditFixtures.test.ts` pins the six, their
markings and their `measured` and `expected`. Both libraries allow all six checks (neither turns a rule off).

| Frame      | Check                  | `ui` (scale 4, 8, 12, 16, 24, 32; margin 16)                             | `blocks` (scale 2, 6, 8; margin 24)                                      |
| ---------- | ---------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| `$s_off`   | `spacing-off-scale`    | two buttons 10 apart (between `space-8` and `space-12`)                  | two actions 4 apart (between 2 and 6)                                    |
| `$s_mix`   | `spacing-inconsistent` | three buttons, gaps 12 and 16                                            | three actions, gaps 6 and 8                                              |
| `$s_grp`   | `spacing-proximity`    | a `column` with `gap` `medium` (16 inside), then 16 out                  | a `stack` (6 inside), then 8 outside (ratio 1.33)                        |
| `$s_edge`  | `edge-crowded`         | one button at x = 8, margin 16                                           | one action at x = 8, margin 24                                           |
| `$s_align` | `alignment-near-miss`  | three buttons, 8 apart, the second starting at x = 18 on the line x = 16 | three actions, 8 apart, the second starting at x = 26 on the line x = 24 |
| `$s_pa`    | `primary-action-count` | two buttons with `variant` `primary` (`declared`)                        | two actions with `tone` `solid` (`types`, inferred)                      |

The buttons of the other frames are `secondary` in `ui` and `outline` in `blocks`, so only the two buttons of `$s_pa`
are primary actions (the default `variant` of a `ui` button is `primary`, and the default `tone` of a `blocks`
action is `solid`). The `ui` container is 1100 units tall to hold the six frames.

Two details to keep when editing them. A gap above the largest step of the scale is never `spacing-off-scale`
(8 in `blocks`, 32 in `ui`), so the off-scale gap of `blocks` is 4, not 10. And a `column` with the default `gap`
has 8 inside, so the `ui` group sets `gap` `medium` to leave the ratio below 1.5.

**The text checks in the design batch (stage #3587, DA4).** Each batch gains containers of its own for the text
checks, so a text finding never lands on the spacing frames. Neither library allows all three checks to fire, and the
batches do not force them:

| Container (`Team — …`) | Check            | `ui`                                                                        | `blocks`                                                                |
| ---------------------- | ---------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `text`                 | `contrast-low`   | a `text` whose color (`on-surface`) is the container's background (ratio 1) | a `copy` in `#20242B` on a `#20242B` background (ratio 1)               |
| `size`                 | `text-too-small` | none: the smallest role (`caption`) is 12 units, the minimum                | a `copy` with `scale` `small` (10 units) on `#FFFFFF`                   |
| (none)                 | `type-scale`     | none: the five sizes are the five roles, and the library allows five        | none: it draws four sizes (10, 12, 15 and 16), and the rule allows four |

So `ui` gives one finding of the three (the contrast one) and `blocks` two. The `type-scale` count and the size of a
text outside the roles are pinned in `tests/model/design/audit/typography.test.ts`, where the texts are built by
hand. The `blocks` spacing frames sit on `#FFFFFF` (the Team screen keeps `#F2F3F5`): the library's literal blue
(`#2D6CDF`) on that gray is 4.38:1, so the outlined actions of the six frames would each give a contrast finding. The
fixture screen was the wrong party there: the check is right and the white background removes a finding the batch
does not want to pin.

**Team and the nine checks.** The clean Team of `ui` gives no finding of the nine checks, in the `light` and
the `dark` drawing mode (geometry and text sizes do not change with the mode; the contrast is read in both drawings in
one audit, as `audit_container` reads it); its one main action is the only primary action of the screen. The Team of `blocks` gives no `alignment-near-miss` and no `primary-action-count`. The Team of `blocks` is
pinned as it comes out and each finding was read and found right: its components carry a literal 8-unit padding
inside a 1280-unit pane, where the default screen margin is 24, so every part that spans the pane is
`edge-crowded` on both sides (the `action`, which hugs its caption, on the left only), and the `stack` of entries
has 6 inside and 8 outside (1.33, below 1.5), so `spacing-proximity` holds once on the main screen. Neither is a
defect of the check or of the fixture: they are what `blocks`, a library that declares nothing, deserves.

The text checks give it findings too, each one read and judged right. Its secondary text (the `input` caption, the
`entry` detail and the `tag`) is drawn at 10 units in a literal gray (`#6b7280`): below the 12 units of the guide
(`text-too-small`) and at 4.35:1 on the screen's `#f2f3f5`, below 4.5 (`contrast-low`). That is four texts on the main
screen (the search caption and the three details) and the search caption on the loading state. The outlined `action`
of the error state, "Try again", is the literal blue `#2d6cdf` on the same gray, 4.38:1 (`contrast-low`). The empty
state has none. The sizes it draws are four, so `type-scale` counts nothing and its role part is skipped with
`unknown-input`, because the library declares no type roles.

## The helper

`tests/support/screenLibraries.ts` exports:

- `SCREEN_LIBRARIES`, for `describe.each` (the entries are `ui` and `blocks`): per library the `id`, the `dir`, the
  `specFile`, the `nature` (`rich` or `bare`), the `rootType` and the `screens` (`team`, `overflow`, `design` and, for
  `ui`, `finding`);
- `packagePaths(lib)`, `libraryFiles(lib)` and `readSpecJson(lib)`: the files of the package, as the validator reads
  them;
- `readOperations(path)`: a fixture screen;
- `loadScreenLibrary(lib)`: the specialization, its components as a catalog and a project with the library applied
  and one container, like `tests/support/materializedSizeLibrary.ts`.

## Adding or extending a library

- **A new library** is one entry in `SCREEN_LIBRARIES`, a package folder with the prefix on every file, its Team
  and overflow screens, and a row in the table at the top. The tests that are not about one library's own metadata
  run over the whole list, so they cover it with no new test.
- **Extending `ui`:** raise its `version`, keep every existing id and key, add the new metadata and update
  `tests/model/screenLibraries.test.ts` in the same PR.
- **Never extend `blocks`'s metadata.** Add a type only to test a new case that both libraries need, with its row in
  the table, and keep the pair list of "no shared vocabulary" complete.
