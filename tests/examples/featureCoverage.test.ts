import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BASE_KEYS,
  CONDITION_OPS,
  EXPR_OPS,
  EXTRA_KEYS,
  NODE_TYPES,
  REPEAT_BASE_KEYS,
  ROOT_KEYS,
  classify,
  componentFeatureList,
  componentFeaturesUsed,
  listJsonFiles,
  readJson,
  specFeatureList,
  specFeaturesUsed,
} from './featureCoverage';

/**
 * Guard of the examples: every feature of the specialization format (derived from `specSchema`)
 * and of the component format (explicit list) has at least one example in the distributed
 * libraries and examples. Only these roots count (discovered through the folders, so a new
 * package counts by itself): `libraries/*`, `examples/libraries/*` and `examples/specs/*.json`.
 * `tests/fixtures/`, `viewer/`, `examples/full-example/` (copies) and zips are left out.
 */

const ROOT = join(__dirname, '..', '..');

/**
 * Features that no example needs to cover, with the reason. Only legacy keys accepted for
 * compatibility or meaningless in an example go here; never a current feature just to pass.
 */
const EXCEPTIONS: Record<string, string> = {
  'spec:layers[].annotationTypes[].fields[].type=codeRef':
    'type removed in stage 9 (schema v9); the parser accepts it only to ignore it and warn',
  'spec:layers[].annotationTypes[].fields[].platforms':
    'key of the removed codeRef type; rejected in the other types',
  'spec:layers[].annotationTypes[].fields[].columns[].type=codeRef':
    'type removed in stage 9; the parser accepts it only to ignore it and warn',
  'spec:layers[].annotationTypes[].fields[].columns[].codeOnly':
    'the schema declares the column with the shape of the field, but codeOnly is only valid on a top-level field (a column refuses it)',
  'spec:layers[].annotationTypes[].fields[].columns[].appearance':
    'the schema declares the column with the shape of the field, but appearance is only valid on a top-level field (a column refuses it)',
  'spec:layers[].annotationTypes[].accessibility.parts[].touchTarget':
    'a part has no touch target: the key is accepted by the shape only to be rejected at its exact path',
  'spec:layers[].annotationTypes[].fields[].type=person':
    'no distributed library has a person to name yet; covered by tests/fixtures/people-mentions and tests/model/specPerson.test.ts (stage #4149, decision 26)',
  'spec:layers[].annotationTypes[].fields[].multiple':
    'a list of people is only meaningful on a person field, which no distributed library declares yet; covered by tests/fixtures/people-mentions (stage #4149, decision 26)',
  'spec:layers[].annotationTypes[].fields[].columns[].type=person':
    'the schema declares the column with the shape of the field, but person is only valid on a top-level field (a column refuses it with spec.topLevelOnly)',
  'spec:layers[].annotationTypes[].fields[].columns[].multiple':
    'the schema declares the column with the shape of the field, but multiple belongs to a person field, which is top-level only (a column refuses it)',
  'spec:layers[].annotationTypes[].fields[].columns[].mentions':
    'the schema declares the column with the shape of the field, but mentions is only valid on a top-level string field (a column refuses it)',
  'spec:fonts[].style':
    'an example requires a font file in the package (without it the validator warns); owner decision (2026-11-01): the font is fixed in the mobile client, not in SDUI',
  'spec:fonts[].style=italic':
    'same as fonts[].style: no font file in any example library',
  'spec:fonts[].style=normal':
    'same as fonts[].style: no font file in any example library',
};

/**
 * Roots that will be removed in the examples cleanup (folders or files, from the repository
 * root).
 */
const LEAVING: string[] = [];

/**
 * What only the LEAVING roots cover today: it needs an example elsewhere before the removal.
 * Each item leaves here when it gets an example outside LEAVING; with LEAVING empty, this list
 * is empty.
 */
const PENDING_AFTER_REMOVAL: string[] = [];

/** Features with no example today; they get one in this stage. */
/*
 * `notices` (formatVersion 10, stage #486): the guide and the examples get no notices in this stage
 * ('Out' decision of #486); the feature is covered by tests/model/specV10.test.ts and by script R18.
 */
const MISSING_TODAY: string[] = [
  // The notes library v13 (stage #5100, D2) counts data rows with `$sections` and strips no prefix any more, so
  // `$join`, `$length` and `$slice` have no distributed example; covered by tests/model/components/.
  'component:expr.$join',
  'component:expr.$length',
  'component:expr.$slice',
  // `$sum` (stage #5128, C1): no distributed example yet; covered by tests/model/components/sumExpression.test.ts.
  'component:expr.$sum',
  // `code.<platform>.rows`, in the base and in a `variants` case (formatVersion 42, delivery #5128, B2; decisions 22 and 23): no
  // distributed library adopts it in this delivery. Covered by tests/model/codeRows.test.ts and tests/mcp/codeHintsRows.test.ts.
  'spec:layers[].annotationTypes[].code{}.rows',
  'spec:layers[].annotationTypes[].code{}.rows{}.formats',
  'spec:layers[].annotationTypes[].code{}.rows{}.map',
  'spec:layers[].annotationTypes[].code{}.rows{}.map.key',
  'spec:layers[].annotationTypes[].code{}.rows{}.map.value',
  'spec:layers[].annotationTypes[].code{}.rows{}.params',
  'spec:layers[].annotationTypes[].code{}.rows{}.path',
  'spec:layers[].annotationTypes[].code{}.rows{}.symbol',
  'spec:layers[].annotationTypes[].code{}.rows{}.values',
  'spec:layers[].annotationTypes[].code{}.variants.cases{}.rows',
  'spec:layers[].annotationTypes[].code{}.variants.cases{}.rows{}.formats',
  'spec:layers[].annotationTypes[].code{}.variants.cases{}.rows{}.map',
  'spec:layers[].annotationTypes[].code{}.variants.cases{}.rows{}.map.key',
  'spec:layers[].annotationTypes[].code{}.variants.cases{}.rows{}.map.value',
  'spec:layers[].annotationTypes[].code{}.variants.cases{}.rows{}.params',
  'spec:layers[].annotationTypes[].code{}.variants.cases{}.rows{}.path',
  'spec:layers[].annotationTypes[].code{}.variants.cases{}.rows{}.symbol',
  'spec:layers[].annotationTypes[].code{}.variants.cases{}.rows{}.values',
  // `placeholder` and `swatches` on a table column (formatVersion 41, stage #5100, B1): the notes library adopts them on
  // its fields only. Covered by tests/model/specFieldTuning.test.ts and tests/model/specMapValuesColor.test.ts.
  'spec:layers[].annotationTypes[].fields[].columns[].placeholder',
  'spec:layers[].annotationTypes[].fields[].columns[].swatches',
  // `icon` on a layer (formatVersion 44, stage #5127, LM1): no distributed library or example adopts it in this phase.
  // Covered by tests/model/specLayerIcons.test.ts.
  'spec:layers[].icon',
  // `fixed` and the nested forms of `customColumns` and `sections` (formatVersion 41, stage #5100, A1): the notes library
  // adopts `customColumns` and `sections` on its top-level `rows` only. Covered by tests/model/tableColumns.test.ts.
  'spec:layers[].annotationTypes[].fields[].columns[].customColumns',
  'spec:layers[].annotationTypes[].fields[].columns[].sections',
  'spec:layers[].annotationTypes[].fields[].fixed',
  'spec:layers[].annotationTypes[].fields[].columns[].fixed',
  // The `tagSet` field type and its `set` inside a column (formatVersion 41, stage #5100, C1): the notes library adopts
  // them on a top-level field only. Covered by tests/model/tags.test.ts.
  'spec:layers[].annotationTypes[].fields[].columns[].type=tagSet',
  'spec:layers[].annotationTypes[].fields[].columns[].set',
  // `catalogPage` at the root (formatVersion 33, stage #4351, CP2; decision 11): no distributed library or example adopts
  // it in this stage. Covered by tests/fixtures/catalog-page/ (CP3), tests/model/catalogPage.test.ts and script R102.
  'spec:catalogPage',
  // `inlineFormats` at the root (formatVersion 40, delivery #4300, workstream B; #4558's decision 19): no distributed library or
  // example adopts it in this delivery. Covered by tests/model/specInlineFormats.test.ts, the package tests/fixtures/inline-format/ (tests/model/inlineFormatFixture.test.ts) and script R109.
  'spec:inlineFormats',
  // `notes` on a type (formatVersion 38, stage #4355, FN1; decision 23): no distributed library or example adopts it in
  // this stage. Covered by tests/fixtures/catalog-page/, tests/model/specNotes.test.ts and tests/mcp/getComponentNotes.test.ts.
  'spec:layers[].annotationTypes[].notes',
  // `drawingMode` on a `component` node (component formatVersion 4, stage #3438, PM1; decision 14): no example package
  // adopts it in this stage (each one needs its `examples/README.md` section, held by #1905). Covered by
  // tests/model/components/drawingMode*.test.ts, tests/model/libraryDrawingModePin.test.ts, from PM2 by
  // tests/fixtures/pinned-mode/ and, from PM3, by script R86.
  'component:node.component.drawingMode',
  // `drawingMode` on a `frame` (component formatVersion 4, stage #3438, PM2; decision 14): no example package
  // adopts it in this stage (each one needs its `examples/README.md` section, held by #1905). Covered by
  // tests/fixtures/pinned-mode/, the unit tests (tests/model/components/drawingMode*.test.ts) and script R86.
  'component:node.frame.drawingMode',
  // `provide` on a `frame` (component formatVersion 4, stage #3286, PI1; decision 13): no example package adopts it in
  // this stage (each one needs its `examples/README.md` section, held by #1905). Covered by
  // tests/fixtures/provide-inherit/ (PI2), tests/model/components/frameProvide.test.ts and script R67.
  'component:node.frame.provide',
  // `inherit` at the component file root (component formatVersion 4, stage #3286, PI2; decision 13): no example
  // package adopts it in this stage (each one needs its `examples/README.md` section, held by #1905). Covered by
  // tests/fixtures/provide-inherit/ (PI2), tests/model/components/inherit*.test.ts and script R67.
  'component:root.inherit',
  // The `polyline` node (component formatVersion 4, stage #3436, CL3; decision 16): no example package adopts it in
  // this stage (each one needs its `examples/README.md` section, held by #1905). Covered by
  // tests/model/components/polyline*.test.ts, tests/model/polylineLibrary.test.ts and, from CL2, by
  // tests/fixtures/clip-path-chart/ and script R76.
  'component:node.polyline',
  'component:node.polyline.curve',
  'component:node.polyline.field',
  'component:node.polyline.mirror',
  // `range` (stage #4134, decision 8): covered by tests/model/components/rowsInRepeat.test.ts, tests/fixtures/nested-rows/ (A3) and its script.
  'component:node.polyline.range',
  'component:node.polyline.x',
  'component:node.polyline.xMax',
  'component:node.polyline.xMin',
  'component:node.polyline.y',
  'component:node.polyline.yMax',
  'component:node.polyline.yMin',
  // `clipPath` on a frame (component formatVersion 4, stage #3436, CL1; decision 16): no example package adopts it in
  // this stage (each one needs its `examples/README.md` section, held by #1905). Covered by
  // tests/model/components/clipPath*.test.ts, tests/canvas/components/renderSceneClipPath.test.ts and, from CL2, by
  // tests/fixtures/clip-path-chart/ and script R76.
  'component:node.frame.clipPath',
  // `blendMode` (component formatVersion 4, stage #3131, FB1; decision 12): no example package adopts it in this
  // stage (each one needs its `examples/README.md` section, held by #1905). Covered by
  // tests/fixtures/format-blend-runs-gap/ (FB6), tests/model/components/blendMode.test.ts and script R59.
  'component:node.blendMode',
  // `ignorePadding` (component formatVersion 4, stage #3131, FB5; decision 11): no example package adopts it in this
  // stage (each one needs its `examples/README.md` section, held by #1905). Covered by
  // tests/fixtures/format-blend-runs-gap/ (FB6), tests/model/components/ignorePadding*.test.ts and script R59.
  'component:node.ignorePadding',
  // `completion` on a `string` field and column (formatVersion 28, stage #3166, CP2; decision 15): no distributed
  // library or example adopts it in this stage. Covered by tests/fixtures/completion/ (CP5), tests/model/specCompletion.test.ts
  // and tests/model/completionPattern*.test.ts and, for the app, by script R64.
  'spec:layers[].annotationTypes[].fields[].columns[].completion',
  'spec:layers[].annotationTypes[].fields[].columns[].completion.rules',
  'spec:layers[].annotationTypes[].fields[].columns[].completion.rules[].after',
  'spec:layers[].annotationTypes[].fields[].columns[].completion.rules[].insert',
  'spec:layers[].annotationTypes[].fields[].columns[].completion.rules[].items',
  'spec:layers[].annotationTypes[].fields[].columns[].completion.rules[].itemsBy',
  'spec:layers[].annotationTypes[].fields[].columns[].completion.rules[].items[].$tokens',
  'spec:layers[].annotationTypes[].fields[].columns[].completion.rules[].items{}[].$tokens',
  'spec:layers[].annotationTypes[].fields[].completion',
  'spec:layers[].annotationTypes[].fields[].completion.rules',
  'spec:layers[].annotationTypes[].fields[].completion.rules[].after',
  'spec:layers[].annotationTypes[].fields[].completion.rules[].insert',
  'spec:layers[].annotationTypes[].fields[].completion.rules[].items',
  'spec:layers[].annotationTypes[].fields[].completion.rules[].itemsBy',
  'spec:layers[].annotationTypes[].fields[].completion.rules[].items[].$tokens',
  'spec:layers[].annotationTypes[].fields[].completion.rules[].items{}[].$tokens',
  // `decorationStyle` on a font and on a run (component formatVersion 4, stage #3287, DS3; decision 9): the stage
  // adds no example package (each one needs its `examples/README.md` section, held by #1905), so the keys have no
  // example today. Covered by tests/fixtures/decoration-style/, the DS1 and DS2 tests and script R66.
  'component:font.decorationStyle',
  'component:run.decorationStyle',
  // `except` in a slot's `accepts` clause (formatVersion 26, stage #2918, FG1; decision 11): the stage adds no
  // example package (each one needs its `examples/README.md` section, held by #1905), so the key has no example
  // today; #2951 brings a real one. Covered by tests/model/specSlotExcept.test.ts and, for the app, by
  // tests/fixtures/field-display/ and script R52.
  'spec:layers[].annotationTypes[].slots[].accepts[].except',
  // `fieldGroups`, `group` and `visibleWhen` (formatVersion 26, stage #2918, FG2; decision 11): no example package
  // either (each one needs its `examples/README.md` section, held by #1905); #2951 brings a real one. Covered by
  // tests/model/specFieldDisplay.test.ts and tests/model/fieldDisplay.test.ts and, for the app, by
  // tests/fixtures/field-display/ and script R52. The field `visibleWhen` has its example since the notes
  // library 8 (`fixedWidth` of the Text, stage #3136); the groups and the field `group` have theirs since the notes
  // library 9 (the "Look" group of the Note, stage #4150, RN5).
  'spec:layers[].annotationTypes[].fieldGroups[].visibleWhen',
  'spec:layers[].annotationTypes[].fields[].columns[].group',
  'spec:layers[].annotationTypes[].fields[].columns[].visibleWhen',
  // `$tokens` in a table column's `suggestions` (formatVersion 23, stage #1900, NV1): `examples/libraries/analytics`
  // covers `$tokens` on fields (`event.name`, `transition.event`) only; the column case is covered by
  // tests/model/namedValuesSuggestions.test.ts.
  'spec:layers[].annotationTypes[].fields[].columns[].suggestions[].$tokens',
  // `origins` and the type examples in `system` mode (stage #2035, AF7): the specialization `formatVersion` 22
  // refuses them and `measured` and `sdui-backend` moved to file format plugins, so no example package carries
  // them. Versions 1 to 21 keep them; covered by tests/model/components/origin.test.ts, measured.test.ts,
  // sourceScreen.test.ts and by script R25.
  'spec:layers[].annotationTypes[].examples[].file',
  'spec:layers[].annotationTypes[].examples[].system',
  'spec:origins',
  'spec:origins[]',
  'spec:origins[].booleans',
  'spec:origins[].booleans.false',
  'spec:origins[].booleans.true',
  'spec:origins[].examples',
  'spec:origins[].examples[].file',
  'spec:origins[].examples[].name',
  'spec:origins[].kind',
  'spec:origins[].kind=measured',
  'spec:origins[].name',
  'spec:origins[].node',
  'spec:origins[].node.children',
  'spec:origins[].node.props',
  'spec:origins[].node.type',
  'spec:origins[].screen',
  'spec:origins[].screen.background',
  'spec:origins[].screen.height',
  'spec:origins[].screen.id',
  'spec:origins[].screen.name',
  'spec:origins[].screen.roots',
  'spec:origins[].screen.roots[].anchor',
  'spec:origins[].screen.roots[].margin',
  'spec:origins[].screen.roots[].path',
  'spec:origins[].screen.roots[].scrim',
  'spec:origins[].screen.width',
  'spec:origins[].system',
  'spec:origins[].valueSource.default',
  'spec:origins[].valueSource.path',
  'spec:origins[].valueSource.values',
  'spec:origins[].valueSource=literal',
  // The signature sheet keys (formatVersion 16 to 44, stage #1079): from formatVersion 45 (delivery #5492, D2 and D3) no
  // library or example declares `fieldModels`, `signature`, `ignore` (in a `code` entry or a `variants` case) or
  // `sources[].signature`, and no `pending` notice comes from the importer any more; they are still parsed below 45 and
  // covered by tests/model/specV16.test.ts and tests/model/specNoSheets.test.ts.
  'spec:fieldModels',
  'spec:layers[].annotationTypes[].code{}.ignore',
  'spec:layers[].annotationTypes[].code{}.signature',
  'spec:layers[].annotationTypes[].code{}.variants.cases{}.ignore',
  'spec:layers[].annotationTypes[].code{}.variants.cases{}.signature',
  'spec:layers[].annotationTypes[].notices[].kind=pending',
  'spec:layers[].annotationTypes[].sources[].signature',
  // `copy-field` migration step and its `when` (formatVersion 19, stage #2164, CF1): the examples and libraries
  // carry no migrations with it in this stage; covered by tests/model/specCopyField.test.ts.
  'spec:migrations[].steps[].op=copy-field',
  'spec:migrations[].steps[].when',
  // Child layout code (formatVersion 46, stage #5491, A6): `platforms[].layout` and the `field-to-marking` step. The
  // Material 3 library adopts them in #5493 (decision 15); covered by tests/model/platformLayoutCode.test.ts,
  // tests/model/libraryMigrationFieldToMarking.test.ts and tests/mcp/codeHintsLayout.test.ts.
  'spec:platforms[].layout',
  'spec:migrations[].steps[].op=field-to-marking',
  // Steps that create markings (formatVersion 47, delivery #5493, A1): the Material 3 library adopts them in A4 to A6;
  // covered by tests/model/migrationChildren.test.ts.
  'spec:migrations[].steps[].op=rows-to-children',
  'spec:migrations[].steps[].op=fields-to-children',
  'spec:migrations[].steps[].op=fields-to-anchor',
  'spec:migrations[].steps[].anchor',
  'spec:migrations[].steps[].anchor.align',
  'spec:migrations[].steps[].anchor.align=center',
  'spec:migrations[].steps[].anchor.align=corner-end',
  'spec:migrations[].steps[].anchor.align=corner-start',
  'spec:migrations[].steps[].anchor.align=end',
  'spec:migrations[].steps[].anchor.align=start',
  'spec:migrations[].steps[].anchor.side',
  'spec:migrations[].steps[].anchor.side=bottom',
  'spec:migrations[].steps[].anchor.side=end',
  'spec:migrations[].steps[].anchor.side=start',
  'spec:migrations[].steps[].anchor.side=top',
  'spec:migrations[].steps[].fields',
  'spec:migrations[].steps[].groups',
  'spec:migrations[].steps[].parentFields',
  'spec:migrations[].steps[].slot',
  'spec:migrations[].steps[].property',
  'spec:migrations[].steps[].property=align',
  'spec:migrations[].steps[].property=justify',
  'spec:migrations[].steps[].property=span',
  'spec:migrations[].steps[].property=weight',
  // Component layout v4 (stage #747, CF2): the distributed libraries do not migrate to
  // format 4 in this stage ('Out' decision of #747); covered by
  // tests/model/components/layoutFidelity.test.ts, layoutV4Parse.test.ts and by script R25.
  // `font.verticalAlign: "middle"`: Material 3 moved the labels and numbers to `cap-middle` (stage #896,
  // FX6, decision 23); `middle` is still covered by tests/e2e/textMetrics.spec.ts and by script R25.
  'component:font.verticalAlign=middle',
  // Component text v4 (stage #747, CF3): the Material 3 library already uses `font.maxLines` in
  // `text` (stage #833, M1); the rest of the distributed libraries did not migrate. Covered by
  // tests/model/components/textWrap.test.ts, tests/e2e/textMetrics.spec.ts and by script R25.
  // Rich text of component v4 (stage #747, CF4): the distributed libraries do not migrate; covered
  // by tests/model/components/richText.test.ts, tests/e2e/ and by script R25.
  // `span` and `weight` (stage #1078, L3): Material 3 does not adopt them (the grid and
  // `repeat.layout` do, in L5); `span` has an example since the Uneven grid of `drawing-extras` (stage #1903, DX6);
  // covered by tests/model/components/gridInstantiate.test.ts, gridParse.test.ts,
  // gridSlot.test.ts and by script R25.
  // `accessibility` (formatVersion 18, stage #1081): the Material 3 library adopts it in A4 and covers all but
  // these three: the root declares `expanded` (no example of the root `visual`), the types declare `visual` where
  // Compose does not expand (no type-level `expanded` of its own: it is inherited) and none opts out with
  // `touchTarget: false`. Covered by tests/model/specV18.test.ts, tests/model/accessibility.test.ts and the
  // fixture tests/fixtures/accessibility/.
  'spec:accessibility.touchTarget.mode=visual',
  'spec:layers[].annotationTypes[].accessibility.touchTarget.mode=expanded',
  'spec:layers[].annotationTypes[].accessibility.touchTarget=false',
  // `touchTarget.spacing` (formatVersion 27, stage #1998, TA3): no library switches it on (Material 3 is `expanded`,
  // the notes and Kotlin libraries declare no `accessibility`). Covered by tests/model/specTouchSpacing.test.ts.
  'spec:accessibility.touchTarget.spacing',
  'spec:layers[].annotationTypes[].accessibility.touchTarget.spacing',
  'component:node.repeat.maxPerLine',
  'component:node.repeat.maxLines',
  'component:run.weight',
  'component:run.italic',
  'component:run.color',
  'component:run.decoration',
  'component:run.family',
  'component:run.size',
  'component:run.background',
  'component:run.radius',
  'component:run.padding',
  // Rich runs and text that shrinks to fit (stage #2916, RT1 to RT6): `font.fit`, `font.fitSizes`, the icon run
  // (`run.icon`) and `run.baselineShift`. No distributed library adopts them in this stage; covered by
  // `tests/fixtures/rich-runs/`, tests/model/richRunsFixture.test.ts, the RT unit tests and by script R51.
  'component:font.fit',
  'component:font.fitSizes',
  'component:run.icon',
  'component:run.baselineShift',
  // The `markup` run item (component formatVersion 4, delivery #4300, workstream B, B2; decision 19 of #4558): no
  // distributed library adopts it in this stage. Covered by tests/model/components/markupRuns.test.ts, the package
  // tests/fixtures/inline-format/ (tests/model/inlineFormatFixture.test.ts) and script R109.
  'component:run.markup',
  'component:run.format',
  // Tokens (formatVersion 15, stage #747, CF5): the `tokens` root already has an example in the Material 3 library
  // (stage #833, M1); `$token` in the components of the other libraries does not yet. Covered by
  // tests/model/specTokens.test.ts, tests/model/components/tokens.test.ts, libraryTokens.test.ts and
  // by script R25.
  'component:expr.$token',
  // `$tokenNamed` (stage #2825, FN2): a token named by a field value; no distributed library uses it yet. Covered by
  // tests/model/components/tokenNamedParse.test.ts, tokenNamedEngine.test.ts, tests/model/projectTokens.test.ts
  // and tests/mcp/tokenNamed.test.ts.
  'component:expr.$tokenNamed',
  // `$placeholder` and `$inkOn` (stage #5100, B2): no distributed library uses them yet (the notes library adopts them
  // in a later phase). Covered by tests/model/componentPlaceholder.test.ts, tests/model/inkOn.test.ts and
  // tests/store/derivedPlaceholder.test.ts.
  'component:expr.$placeholder',
  // `columns` source of `repeat` and `$columns`, `$sections`, `$column`, `$section` (stage #5100, A3): no distributed
  // library draws a table of chosen columns yet (the notes library adopts them in D). Covered by
  // tests/model/columnsDrawing.test.ts and tests/mcp/tableColumns.test.ts.
  'component:expr.$columns',
  'component:expr.$sections',
  'component:expr.$column',
  'component:expr.$section',
  // `tags` source of `repeat`, `$tags` and `$tag` (stage #5100, C2): no distributed library draws tags yet. Covered by
  // tests/model/tagsDrawing.test.ts and tests/mcp/tags.test.ts.
  'component:expr.$tags',
  'component:expr.$tag',
  'component:expr.$inkOn',
  // The text operations (stage #3288, TX1 and TX2; `$length` and `$slice` are adopted by the note's table since #4150, RN6):
  // the others have no example package, because each package needs its
  // `examples/README.md` section, held by #1905. Covered by the unit tests (tests/model/components/textOps.test.ts,
  // textOpsParse.test.ts, textUnits.test.ts and tests/model/libraryTextOps.test.ts), by the fixture
  // tests/fixtures/text-expressions/ (pinned by tests/model/textExpressionsFixture.test.ts) and, in the app and
  // the MCP, by script R68.
  'component:expr.$charAt',
  'component:expr.$upper',
  'component:expr.$lower',
  'component:expr.$trim',
  // Icons (formatVersion 15, stage #747, CF7): the `icons` root and the `icon` node already have an example in the
  // Material 3 library (stage #833, M1); `icon.name`/`strokeWidth` do not yet. Covered by
  // tests/model/components/icons.test.ts, libraryIcons.test.ts, tests/mcp/libraryIcons.test.ts and
  // by script R25.
  'component:node.icon.name',
  'component:node.icon.strokeWidth',
  // Reading direction (stage #1096, R1): `direction` on the node, the `$direction` condition and the `mirror`
  // of `icon` and `path`. The distributed libraries draw in `ltr` and do not adopt them in this
  // stage; covered by tests/model/components/direction.test.ts, directionParse.test.ts,
  // layoutDirection.test.ts, tests/mcp/directionRaster.test.ts and by script R27.
  'component:node.direction',
  // The logical anchors `start` and `end` already have an example: the arrow of the Material 3 tooltip (stage #1096, R5).
  'component:cond.$direction',
  'component:node.icon.mirror',
  // Anchor (stage #1096, R3 and R5): `anchor` on the component root and the `$anchor.*` already have an example in the tooltip,
  // the badge and the Material 3 menu, and the `mirror` of `path`, in the tooltip arrow (R5).
  // Screen and scaled stroke (CF8, stage #747): `screen` on the root and `stroke.scale` (format 4) and
  // `structural` on the type (formatVersion 15); the distributed libraries do not migrate; covered by
  // tests/model/components/ and by script R25.
  'component:root.screen',
  'component:stroke.scale',
  'spec:layers[].annotationTypes[].structural',
  // `accepts.annotations` (formatVersion 14, stage #679): the examples do not get the feature in this
  // stage (the script uses an inline specialization); covered by tests/model/specAcceptsAnnotations.
  'spec:layers[].annotationTypes[].fields[].accepts.annotations',
  'spec:layers[].annotationTypes[].fields[].columns[].accepts.annotations',
  'spec:layers[].annotationTypes[].notices[].kind=deprecated',
  'spec:layers[].annotationTypes[].notices[].kind=removed',
  'spec:layers[].annotationTypes[].notices[].since',
  'spec:layers[].annotationTypes[].fields[].notices[].kind=deprecated',
  'spec:layers[].annotationTypes[].fields[].notices[].kind=pending',
  'spec:layers[].annotationTypes[].fields[].notices[].kind=removed',
  'spec:layers[].annotationTypes[].fields[].notices[].since',
  'spec:layers[].annotationTypes[].fields[].columns[].notices',
  'spec:layers[].annotationTypes[].fields[].columns[].notices[].kind',
  'spec:layers[].annotationTypes[].fields[].columns[].notices[].kind=deprecated',
  'spec:layers[].annotationTypes[].fields[].columns[].notices[].kind=diverges',
  'spec:layers[].annotationTypes[].fields[].columns[].notices[].kind=pending',
  'spec:layers[].annotationTypes[].fields[].columns[].notices[].kind=removed',
  'spec:layers[].annotationTypes[].fields[].columns[].notices[].message',
  'spec:layers[].annotationTypes[].fields[].columns[].notices[].ref',
  'spec:layers[].annotationTypes[].fields[].columns[].notices[].since',
];

// ---------------------------------------------------------------------------------------

interface ExampleFile {
  /** Path from the repository root. */
  rel: string;
  kind: 'spec' | 'component';
  features: Set<string>;
}

function subdirs(dir: string): string[] {
  const abs = join(ROOT, dir);
  if (!existsSync(abs)) return [];
  return readdirSync(abs)
    .sort()
    .filter((name) => statSync(join(abs, name)).isDirectory())
    .map((name) => `${dir}/${name}`);
}

/** The example roots, discovered through the folders: packages and single files. */
function discoverRoots(): string[] {
  const roots = [...subdirs('libraries'), ...subdirs('examples/libraries')];
  const specsDir = join(ROOT, 'examples/specs');
  if (existsSync(specsDir)) {
    for (const name of readdirSync(specsDir).sort()) {
      if (name.endsWith('.json')) roots.push(`examples/specs/${name}`);
    }
  }
  return roots;
}

function loadRoot(root: string): ExampleFile[] {
  const abs = join(ROOT, root);
  const files = statSync(abs).isDirectory() ? listJsonFiles(abs) : [abs];
  const out: ExampleFile[] = [];
  for (const file of files) {
    const data = readJson(file);
    const kind = classify(data);
    if (kind === 'other') continue;
    const rel = file
      .slice(ROOT.length + 1)
      .split('\\')
      .join('/');
    out.push({
      rel,
      kind,
      features: kind === 'spec' ? specFeaturesUsed(data) : componentFeaturesUsed(data),
    });
  }
  return out;
}

const roots = discoverRoots();
const byRoot = new Map(roots.map((root) => [root, loadRoot(root)]));

const SPEC_FEATURES = specFeatureList().map((f) => `spec:${f}`);
const COMPONENT_FEATURES = componentFeatureList().map((f) => `component:${f}`);
const ALL_FEATURES = [...SPEC_FEATURES, ...COMPONENT_FEATURES];

/** Features (with the format prefix) used by the files of the given roots. */
function coveredBy(selected: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const root of selected) {
    for (const file of byRoot.get(root) ?? []) {
      const prefix = file.kind === 'spec' ? 'spec:' : 'component:';
      for (const feature of file.features) out.add(`${prefix}${feature}`);
    }
  }
  return out;
}

const isLeaving = (root: string): boolean =>
  LEAVING.some((l) => root === l || root.startsWith(`${l}/`));
const leavingRoots = roots.filter(isLeaving);
const remainingRoots = roots.filter((root) => !isLeaving(root));

const covered = coveredBy(roots);
const withoutExceptions = ALL_FEATURES.filter((f) => !(f in EXCEPTIONS));

describe('feature coverage by the examples', () => {
  it('discovers the example roots through the folders', () => {
    expect(roots).toContain('libraries/kotlin');
    expect(roots).toContain('examples/specs/sdui.json');
    expect(roots.some((r) => r.startsWith('examples/libraries/'))).toBe(true);
    for (const root of LEAVING)
      expect(roots, `LEAVING: ${root} does not exist`).toContain(root);
    expect(SPEC_FEATURES.length).toBeGreaterThan(100);
    expect(COMPONENT_FEATURES.length).toBeGreaterThan(80);
  });

  it('the exceptions are features that exist', () => {
    for (const feature of Object.keys(EXCEPTIONS)) {
      expect(ALL_FEATURES, `unknown exception: ${feature}`).toContain(feature);
      expect(EXCEPTIONS[feature]?.length ?? 0).toBeGreaterThan(10);
    }
  });

  it('every feature has at least one example (except the exceptions and the declared gaps)', () => {
    const missing = withoutExceptions.filter((f) => !covered.has(f)).sort();
    expect(
      missing,
      `features with no example in any root:\n${missing.join('\n')}`,
    ).toEqual([...MISSING_TODAY].sort());
  });

  it('what leaves with LEAVING leaves exactly PENDING_AFTER_REMOVAL uncovered', () => {
    const inLeaving = coveredBy(leavingRoots);
    const inRemaining = coveredBy(remainingRoots);
    const onlyLeaving = withoutExceptions
      .filter((f) => inLeaving.has(f) && !inRemaining.has(f))
      .sort();
    expect(
      onlyLeaving,
      `features that only the LEAVING roots cover:\n${onlyLeaving.join('\n')}`,
    ).toEqual([...PENDING_AFTER_REMOVAL].sort());
  });

  it('MISSING_TODAY repeats no covered features nor exceptions', () => {
    for (const feature of MISSING_TODAY) {
      expect(ALL_FEATURES, `unknown: ${feature}`).toContain(feature);
      expect(covered.has(feature), `${feature} already has an example`).toBe(false);
      expect(feature in EXCEPTIONS).toBe(false);
    }
  });
});

describe('the component feature list forgot nothing from the code', () => {
  const source = readFileSync(
    join(ROOT, 'src/model/components/parseComponent.ts'),
    'utf8',
  );

  /** Items of `const NAME = [ 'a', 'b' ]` or of `NAME: … = [ … ]` in the code. */
  function constList(name: string): string[] {
    const match = new RegExp(`const ${name}\\b[^=]*=\\s*\\[([^\\]]*)\\]`).exec(source);
    if (!match) throw new Error(`const ${name} not found in parseComponent.ts`);
    return [...(match[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1] ?? '');
  }

  it('node types, operators and root keys', () => {
    expect([...NODE_TYPES].sort()).toEqual(constList('NODE_TYPES').sort());
    expect([...EXPR_OPS].sort()).toEqual(constList('EXPR_OPS').sort());
    expect([...CONDITION_OPS].sort()).toEqual(constList('CONDITION_OPS').sort());
    expect([...ROOT_KEYS].sort()).toEqual(constList('ROOT_KEYS').sort());
  });

  it('common node keys (with `type`) and the repeat ones', () => {
    expect(['type', ...BASE_KEYS].sort()).toEqual(constList('BASE_KEYS').sort());
    const rejected = [
      ...constList('REPEAT_REJECTED_KEYS'),
      ...constList('REPEAT_REJECTED_BASE_KEYS'),
    ];
    expect([...REPEAT_BASE_KEYS].sort()).toEqual(
      BASE_KEYS.filter((k) => !rejected.includes(k)).sort(),
    );
  });

  it('keys specific to each node type', () => {
    const block = /const extra: Record<string, readonly string\[\]> = \{([^}]*)\}/.exec(
      source,
    );
    if (!block) throw new Error('`extra` map not found in parseComponent.ts');
    const fromCode: Record<string, string[]> = {};
    for (const m of (block[1] ?? '').matchAll(/(\w+):\s*\[([^\]]*)\]/g))
      fromCode[m[1] ?? ''] = [...(m[2] ?? '').matchAll(/'([^']+)'/g)].map(
        (x) => x[1] ?? '',
      );
    for (const type of NODE_TYPES) {
      expect([...EXTRA_KEYS[type]].sort(), `keys of ${type}`).toEqual(
        (fromCode[type] ?? []).sort(),
      );
    }
  });
});
