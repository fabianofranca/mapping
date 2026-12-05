# Test automation survey of the manual test scripts (docs/TESTING.md, section 8)

Read-only survey. Nothing in the code or docs was changed, no issue or PR was opened. Date: 2026-12-05. Classification was done by six Sonnet subagents, one per range of the file, and consolidated here.

## 1. Summary

The survey classified **1608 steps** in 88 scripts (R0 to R95, the on-demand scripts excluded; see section 7).

| class | steps | % |
|---|---:|---:|
| COVERED | 380 | 23.6% |
| E2E | 684 | 42.5% |
| NODE | 333 | 20.7% |
| PARTIAL | 174 | 10.8% |
| AGENT | 37 | 2.3% |
| **Total** | **1608** | 100% |

Reading of the classes:

- **COVERED** (380): a test already checks the same result. The agent repeats work CI already does.
- **E2E + NODE** (1017): would need a new spec or Vitest test, often on top of a shared helper (section 4).
- **PARTIAL** (174): a part is automatable, the rest stays with the agent. A new test would shorten these steps, not remove them.
- **AGENT** (37): needs eyes, real hardware or the real world.

**Estimated saving (a ceiling, not a forecast).**

| scope | steps | × US$ 0.14 |
|---|---:|---:|
| COVERED only (removable from the scripts with no new code) | 380 | US$ 53.20 |
| E2E + NODE (needs new tests) | 1017 | US$ 142.38 |
| **COVERED + E2E + NODE** | **1397** | **US$ 195.58** (86.9% of the steps) |

This is a ceiling for one run of every script. Not every script runs in every round (directed rounds run a subset, and the on-demand scripts run only on request), so the real saving per round is lower. The PARTIAL steps would also save part of their cost, which is not counted. The E2E and NODE counts are an upper bound as well: the subagents judged feasibility from the existing specs and helpers but did not write or run the new tests, and several E2E steps depend on a shared helper that does not exist yet. At the 21% of weekly usage quoted for the tester, the same proportion of steps (86.9%) would be an upper bound of the share that could be freed, if cost scales with steps.

## 2. Top candidates

The 15 scripts with the most E2E + NODE steps. "Effort" separates a new helper from a plain spec.

| # | script | title | E2E | NODE | E2E+NODE | COVERED | effort |
|---|---|---|---:|---:|---:|---:|---|
| 1 | R25 | Faithful components | 68 | 45 | 113 | 22 | New helpers: a Playwright canvas pixel-probe (partly in `r25Sequence.spec.ts`) for the 68 E2E steps, and a Node helper for the "Setup node -e" library builds for the NODE steps. Then specs only. |
| 2 | R12 | Canvas marking, containment, MCP space, anchor, text, units | 42 | 9 | 51 | 24 | Spec only, plus the shared OPFS folder helper; the MCP steps are already well covered. |
| 3 | R17 | Material 3 library (Compose) | 7 | 38 | 45 | 6 | One new Vitest pixel-probe helper over `render_marking` PNGs (pattern: `mcp/material3Mc6Raster.test.ts`); then 38 short tests. |
| 4 | R19 | Roles in the link | 20 | 17 | 37 | 11 | Spec only (roles tests already cover the MCP half), plus the shared OPFS helper for the accept steps. |
| 5 | R1 | Main script, project in a folder | 29 | 4 | 33 | 4 | Shared OPFS folder helper (open, seed, read disk); specs only after that. |
| 6 | R9 | Containers with components | 23 | 8 | 31 | 7 | Shared OPFS helper; `density.spec.ts` and `m3ScriptNumbers.test.ts` already show the pattern. |
| 7 | R23 | Perspectives | 24 | 0 | 24 | 1 | Spec only (`perspectives.spec.ts` is one broad flow to split into per-step checks); shared OPFS helper. |
| 8 | R22 | Comments: threads anchored to the mapping | 19 | 2 | 21 | 1 | Spec only plus proposal seeding in OPFS (`proposalFixture.ts`). |
| 9 | R30 | Pages | 18 | 3 | 21 | 0 | New helper: a v20 project fixture with pages (Page picker, Manage pages, Move to page); no pages e2e exists. |
| 10 | R3 | Specialization code | 17 | 3 | 20 | 6 | Spec only (`codeDefinitions.spec.ts` ports R3.1 to R3.5); helper to seed v8 to v13 folders. |
| 11 | R20 | Document in an external repository | 10 | 6 | 16 | 8 | Spec only plus the MCP-to-app bridge (proposal written into OPFS). |
| 12 | R31 | Named values | 10 | 6 | 16 | 1 | Canvas pixel-probe plus the MCP-to-app bridge; specs after that. |
| 13 | R44 | Format plugins in the app | 13 | 3 | 16 | 2 | Spec only, plus the shared OPFS helper. |
| 14 | R49 | Notes v6 and drawing font | 10 | 6 | 16 | 0 | Shared OPFS helper plus a Node `render_marking` probe helper. |
| 15 | R95 | Project people | 14 | 1 | 15 | 1 | Spec only (`people.spec.ts` and `gitFixture.ts` exist); a git fixture variant for people files. |

These 15 scripts hold 475 of the 1017 E2E and NODE steps (47%).

## 3. Already covered

Steps the tester repeats although a test already checks the same result. They can leave the scripts without writing any test. Caveat: the subagents confirmed the test by name, file header or key strings; for some steps they did not read the test body (listed in section 7). Review the cited test before deleting the step.

Total: **380 steps (23.6%), US$ 53.20 per run at US$ 0.14.**

| script | covered | steps | tests cited (steps citing it) |
|---|---:|---|---|
| R1 | 4 | 5, 6b, 21d, 26 | `components/SpecsDialog.test.tsx` (1), `canvasMarkings.spec` (1), `drawHint.spec` (1), `viewKeepCenter.spec` (1), `folder.spec` (1) |
| R2 | 2 | 3, 7 | `flows.spec` (1), `folder.spec` (1) |
| R3 | 6 | 1, 2, 3, 4, 5, 9 | `codeDefinitions.spec` (6) |
| R4 | 8 | 5, 14, 16, 17, 18, 19, 20, 21 | `components/review/togetherNotices.test.tsx` (1), `e2e/reviewLegendMinimap.spec.ts` (1), `components/review/imageCompare.test.tsx` (1), `components/review/treeKeyboard.test.tsx` (1), `treeKeyboard.test.tsx` (1), `components/review/batchNotice.test.tsx` (1) |
| R5 | 1 | 6 | `components/review/applyHold.test.tsx` (1) |
| R6 | 11 | 3, 3b, 4, 5, 8b, 9, 10, 11, 12, 13, 14 | `store/session.test.ts` (3), `store/externalChanges.test` (2), `app/controller.test.ts` (2), `folder.spec` (1), `app/externalChange.test` (1), `model/repair.test` (1) |
| R7 | 1 | 1 | `components/DiagnosticsView.test.tsx` (1), `utils/report.test.ts` (1) |
| R8 | 2 | 3, 4 | `components/catalog/CatalogView.test.tsx` (1), `i18n/libraryMessages.test.ts` (1) |
| R9 | 7 | 15, 24, 26, 27, 29, 31, 34 | `mcp/m3ScriptNumbers.test.ts` (3), `e2e/density.spec.ts` (2), `mcp/membership.test.ts` (1), `model/material3SlotCheioR926.test.ts` (1), `Container.test` (1), `anchorSection.spec` (1) |
| R10 | 1 | 5 | `catalog.spec` (1) |
| R11 | 5 | 1, 2, 3, 14, 15 | `guide.spec` (5) |
| R12 | 24 | 10d, 11a, 12a, 12b, 13a, 17, 17a, 18, 23, 24, 26, 28, 31c, 35, 36, 37, 38, 39, 42, 43, 44, 57, 58, 60 | `mcp/anchor.test.ts` (5), `arrows.spec` (3), `mcp/spatial.test.ts` (3), `mcp/settleUnits.test.ts` (3), `container.spec` (2), `mcp/slotCreate.test.ts` (2) |
| R14 | 6 | 3, 14, 15, 16, 17, 18 | `LinkedRef.test.tsx` (4), `Suggestions.test.tsx` (1), `tests/components/LinkedRef.test.tsx` (1) |
| R15 | 2 | 6, 10 | `remoteImages.spec.ts` (2) |
| R16 | 4 | 1, 2, 5, 7 | `variants.test.ts` (3), `mcp/variants.test.ts` (1), `material3Compose.test.ts` (1) |
| R17 | 6 | 1, 6, 7, 8, 32, 33 | `material3Compose.test.ts` (3), `examples/material3ComposeZip.test.ts` (1), `mcp/material3Mc6Raster.test.ts` (1), `material3Mc6Raster.test.ts` (1) |
| R18 | 4 | 1, 2, 5, 12 | `notices.test.ts` (2), `mcp/notices.test.ts` (1), `mcp/codeNotices.test.ts` (1) |
| R19 | 11 | 17, 18, 19, 20, 20b, 23, 24, 25, 27, 28, 35 | `roleMigrations.test.ts` (5), `roles.test.ts` (3), `mcp/sameLayerChain.test.ts` (1), `sameLayerChain.test.ts` (1), `libraryUpdate.test.ts` (1) |
| R20 | 8 | 2, 4, 5, 16, 16a, 17, 18, 20 | `docExternal.test.ts` (4), `roles.test.ts` (2), `libraryUpdate.test.ts` (1), `mcp/libraryDocument.test.ts` (1) |
| R21 | 3 | 9, 10, 11 | `workspaceSetup.test.ts` (3) |
| R22 | 1 | 22 | `mcp/threadsWait.test.ts` (1) |
| R23 | 1 | 24 | `mcp/perspectives.test.ts` (1) |
| R25 | 22 | 1, 22, 23, 37, 38, 43, 44, 71, 75, 77, 79, 81, 83, 84, 85, 86, 87, 89, 121, 122, 131, 133 | `tooling/testingGuideR25.test.ts` (4), `tooling/fielWarnings.test.ts` (2), `mcp/libraryIcons.test.ts` (2), `mcp/rotScript.test.ts` (2), `mcp/sombrasScript.test.ts` (2), `mcp/herdadaScript.test.ts` (2) |
| R26 | 8 | 2, 3, 4, 5, 7, 9, 11, 20 | `mcp/planSignatureImport.test.ts` (5), `tests/signature/cli.test.ts` (2), `kotlinReal.test.ts` (2), `planSignatureImport.test.ts` (1) |
| R28 | 2 | 17, 18 | `mcp/slotViews.test.ts` (1), `mcp/codeSlots.test.ts` (1) |
| R29 | 3 | 7, 8, 14 | `mcp/a11yRead.test.ts` (1), `mcp/a11yPlan.test.ts` (1), `a11yCode.test.ts` (1), `mcp/accessibilityVariants.test.ts` (1) |
| R31 | 1 | 1 | `examples/namedValuesLibrary.test.ts` (1) |
| R32 | 4 | 1, 9, 10, 11 | `examples/dataModelLibrary.test.ts` (4), `sduiBackendLibrary.test.ts` (1) |
| R37 | 32 | 1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 16, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37 | `renderPreview.test.ts` (7), `paths.test.ts` (4), `arrangeMarking.test.ts` (4), `scratchRoot.test.ts` (3), `planReserve.test.ts` (3), `operationsFileLimit.test.ts` (3) |
| R38 | 2 | 1, 7 | `tests/examples/compositionLibrary.test.ts` (1), `tests/e2e/anchorSection.spec.ts` (1) |
| R39 | 9 | 1, 2, 3, 15, 16, 17, 18, 20, 21 | `iconImport.test.ts` (3), `tests/mcp/iconImport.test.ts` (1), `drawingKeysLibrary.test.ts` (1), `mcp/measureComponent.test.ts` (1), `tests/mcp/iconImportPaint.test.ts` (1), `iconImportPaint.test.ts` (1) |
| R40 | 4 | 1, 3, 4, 6 | `watchComments.test.ts` (2), `tests/tooling/workspaceSetup.test.ts` (1), `tests/examples/watchComments.test.ts` (1) |
| R41 | 1 | 1 | `tests/examples/sduiBackendLibrary.test.ts` (1) |
| R42 | 2 | 1, 3 | `tests/examples/drawingExtrasLibrary.test.ts` (1), `drawingExtrasLibrary.test.ts` (1) |
| R43 | 1 | 8 | `reviewExitFocus.spec.ts` (1), `e2e/conversationReview.spec.ts` (1) |
| R44 | 2 | 3, 15 | `e2e/formatPackagesBroken.spec.ts` (1), `e2e/formatPlugins.spec.ts` (1) |
| R45 | 1 | 9 | `e2e/quickReview.spec.ts` (1) |
| R46 | 3 | 7, 10, 11 | `clipboardImage.spec.ts` (2), `e2e/clipboardImage.spec.ts` (1) |
| R47 | 3 | 3, 7, 8 | `viewerFormats.spec.ts` (2), `e2e/viewerFormats.spec.ts` (1) |
| R48 | 4 | 1, 4, 5, 8 | `libraryGapsLibrary.test.ts` (3), `tests/examples/libraryGapsLibrary.test.ts` (1) |
| R54 | 1 | 1 | `tests/examples/touchTargetsLibrary.test.ts` (1) |
| R55 | 5 | 4, 6, 7, 8, 10 | `drawingFidelityParity.spec.ts` (4), `e2e/drawingFidelityParity.spec.ts` (1), `sceneRasterBackdrop.test.ts` (1) |
| R56 | 2 | 8, 16 | `mcp/r56ScriptNumbers.test.ts` (1), `model/specTouchSpacing.test.ts` (1) |
| R57 | 3 | 4, 11, 12 | `mcp/structure.test.ts` (2), `canvas/input/pointerStructure.test.ts` (1) |
| R58 | 3 | 7, 11, 13 | `store/materializedLayout.test.ts` (1), `mcp/materializedSize.test.ts` (1), `model/materializedSizeFixture.test.ts` (1) |
| R65 | 12 | 1, 2, 3, 4, 5, 7, 11, 12, 13, 14, 17, 18 | `mergeRepoScript.test.ts` (7), `tooling/mergeRepoScript.test.ts` (2), `mcp/mergeDriver.test.ts` (2), `mergeGit.test.ts` (2), `tooling/workspaceSetup.test.ts` (1), `workspaceSetup.test.ts` (1) |
| R66 | 2 | 1, 5 | `model/decorationStyleFixture.test.ts` (1), `mcp/decorationRaster.test.ts` (1), `e2e/decorationStyleParity.spec.ts` (1) |
| R64 | 5 | 1, 2, 3, 6, 7 | `model/completionFixture.test.ts` (2), `model/specCompletion.test.ts` (2), `completionFixture.test.ts` (1) |
| R68 | 1 | 1 | `model/textExpressionsFixture.test.ts` (1) |
| R69 | 6 | 4, 5, 6, 7, 8, 10 | `catalogPreview.spec.ts` (4), `e2e/catalogPreview.spec.ts` (2) |
| R60 | 1 | 1 | `model/instanceSwap.test.ts` (1) |
| R71 | 1 | 7 | `model/material3SlotFill.test.ts` (1) |
| R62 | 3 | 1, 3, 14 | `editingDefault.spec.ts` (2), `e2e/editingDefault.spec.ts` (1) |
| R63 | 6 | 5, 6, 7, 8, 9, 11 | `reviewRemovedSelect.spec.ts` (2), `replacementCard.test.tsx` (2), `components/review/replacementCard.test.tsx` (1), `e2e/reviewRemovedSelect.spec.ts` (1), `e2e/proposals.spec.ts` (1) |
| R59 | 1 | 1 | `model/formatBlendRunsGapFixture.test.ts` (1) |
| R73 | 2 | 5, 14 | `components/detailsLayerMenu.test.tsx` (1), `mcp/layerLifecycle.test.ts` (1) |
| R67 | 5 | 1, 9, 11, 12, 13 | `provideInheritFixture.test.ts` (3), `model/provideInheritFixture.test.ts` (1), `e2e/catalogPlaygroundState.spec.ts` (1) |
| R76 | 6 | 1, 4, 5, 6, 7, 9 | `clipPathChartParity.spec.ts` (4), `model/clipPathChartFixture.test.ts` (1), `e2e/clipPathChartParity.spec.ts` (1), `mcp/sceneRasterClipPath.test.ts` (1) |
| R74 | 1 | 1 | `model/material3ComposeLibrary.test.ts` (1), `kotlinLibrary.test.ts` (1) |
| R75 | 2 | 6, 8 | `mcp/cancel.test.ts` (1), `mcp/batchPerf.test.ts` (1) |
| R79 | 6 | 1, 2, 3, 5, 6, 9 | `tests/mcp/screenLibraries.test.ts` (4), `workspaceAssets.test.ts` (1), `tests/tooling/workspaceSetup.test.ts` (1), `tests/tooling/screenBuilderSkill.test.ts` (1) |
| R80 | 12 | 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13 | `tests/mcp/auditContainer.test.ts` (7), `tests/mcp/designPlan.test.ts` (5), `tests/mcp/designAuditFixtures.test.ts` (5) |
| R78 | 11 | 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11 | `tests/mcp/designGuidance.test.ts` (9), `tests/mcp/read.test.ts` (1), `tests/model/design/search.test.ts` (1), `tests/model/design/resolveFixtures.test.ts` (1), `tests/model/specDesign.test.ts` (1) |
| R84 | 5 | 4, 6, 7, 8, 21 | `tests/e2e/history.spec.ts` (5) |
| R86 | 3 | 1, 2, 9 | `tests/model/pinnedModeFixture.test.ts` (1), `tests/model/components/drawingModeParse.test.ts` (1), `tests/mcp/drawingMode.test.ts` (1) |
| R77 | 6 | 1, 2, 3, 4, 5, 9 | `tests/mcp/createTree.test.ts` (1), `tests/mcp/createTreeProblems.test.ts` (1), `tests/mcp/createTreeParity.test.ts` (1), `tests/mcp/getTree.test.ts` (1) |
| R87 | 8 | 3, 4, 6, 7, 8, 10, 11, 12 | `tests/e2e/history.spec.ts` (5), `projectAt.test.ts` (2), `store/historyRestore.test.ts` (1), `historyRestore.test.ts` (1), `tests/mcp/projectAt.test.ts` (1) |
| R88 | 12 | 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13 | `tokenTools.test.ts` (5), `foreignKeyHints.test.ts` (3), `tests/mcp/read.test.ts` (1), `tests/model/components/foreignKeyHints.test.ts` (1), `tests/mcp/tokenTools.test.ts` (1), `tests/model/dtcg/importTokens.test.ts` (1) |
| R81 | 6 | 1, 2, 3, 4, 6, 7 | `searchComponents.test.ts` (3), `tests/mcp/screenLibraries.test.ts` (2), `tests/mcp/searchComponents.test.ts` (1) |
| R89 | 3 | 2, 4, 12 | `tests/e2e/copyPaste.spec.ts` (3) |
| R90 | 7 | 1, 2, 3, 4, 5, 6, 10 | `tests/mcp/referenceLibraries.test.ts` (6), `workspaceSetup.test.ts` (1) |
| R91 | 1 | 1 | `tests/e2e/drawnExport.spec.ts` (1) |
| R92 | 3 | 3, 4, 5 | `largeTree.spec.ts` (2), `tests/e2e/largeTree.spec.ts` (1) |
| R93 | 6 | 1, 2, 6, 9, 12, 13 | `tests/e2e/tableWindow.spec.ts` (6) |
| R95 | 1 | 7 | `tests/e2e/people.spec.ts` (1) |

Step numbers above are the part after `R<n>.`. The full evidence per step is in section 6.

## 4. Recurring blockers

Infrastructure that would unlock the most steps, ordered by steps unlocked. The counts are the sum of the per-range estimates by the subagents, so they overlap (one step can need two helpers) and they are not additive. "Unlock" means: the step is classified E2E, NODE or PARTIAL on the assumption that the helper exists.

| # | infrastructure | steps unlocked | notes |
|---|---|---|---|
| 1 | Shared Playwright OPFS folder helper (open a folder project through the `showDirectoryPicker` stub, seed files from a fixture or zip, read `mapping.json` and `specs/` back, simulate an external edit) | ≈455 | `folder.spec.ts`, `detailsFolderIdentity.spec.ts`, `gitFixture.ts` and `people.spec.ts` each carry a private copy. This is the cheapest and largest win: the native folder dialog is not a blocker, because the specs already replace it with OPFS. (R0 to R12 ≈120, R13 to R24 ≈120, R37 to R54 ≈95, R55 to R75 ≈120.) |
| 2 | Playwright canvas pixel-probe helper (select a marking, Shift+2 zoom, `data-selection-box`, clip screenshot, hex within tolerance), replacing the ImageMagick shell probes | ≈183 | R25 ≈70, R55 to R75 ≈55, R37 to R54 ≈35, R79 to R95 13 (R86, R91), R0 to R12 10. Partly present in `r25Sequence.spec.ts`, `herdadaApp.spec.ts` and `drawnExport.spec.ts` (`readPixel`). |
| 3 | MCP-to-app bridge: write a proposal built by the model into the OPFS project (extend `proposalFixture.ts`), or serve one folder to both the app and the Node MCP server | ≈92 | Replaces "propose via Claude Code, accept in the app". R0 to R12 ≈40 (via a stdio client driven from Vitest, `mcp/workspace.ts connect`), R37 to R54 ≈20, R25 to R32 ≈17, R13 to R24 ≈15. |
| 4 | Vitest pixel-probe helper over `render_marking` PNGs (pngjs), with the script's expected hex values | ≈53 | R17 38 steps, plus ≈15 in R39, R42, R49, R51, R54. Pattern: `mcp/material3Mc6Raster.test.ts`. |
| 5 | Node helper for the "Setup `node -e`" library builds (CF12, CF13, CF14, anchor, rtl) | ≈25 | R25 to R32, as plain Vitest tests. |
| 6 | Pages e2e fixture (v20 project, Page picker, Manage pages, Move to page) | ≈17 | R30.1 to R30.12, R30.15, R30.16, R30.18 to R30.20, R30.24. No pages e2e exists today. |
| 7 | Git fixture variants over `gitFixture.ts` (shallow clone, LFS pointer, people files, pt-BR) | ≈16 | R84.2, .5, .9, .10, .12 to .15, .18 to .20; R87.2, .5, .9, .13; R95.13. |
| 8 | Spec on `suggestionsKotlinFixture.ts` (fixture exists, no spec imports it) | 14 | R14.1 to R14.13 and R14.19. |
| 9 | `showSaveFilePicker` stub and clipboard permission in the Playwright context | ≈8 | R46.3 to R46.6, .8, .9, .13, .15. `drawnExport.spec.ts` already stubs the save picker. |
| 10 | One Vitest helper to run `validate_library` on edited copies of a library fixture | 8 | R55.2, R59.2, R60.2, R64.x, R66.2, R67.2, R68.2, R76.2. |
| 11 | Extra assertions on the stdio MCP client for scripts not yet pinned | 8 | R77.7, R77.10, R79.7, R80.10, R81.5, R81.13, R88.2, R88.14. |
| 12 | Release-workflow job that runs `workspaceSetup.test.ts` against the real tag | 7 | R21.1 to R21.7. The fake release server already exists. |
| 13 | Remote-image assertions (Diagnostics, focus, Privacy/About) in `remoteImages.spec.ts` | 6 | R15.3, R15.4, R15.7 to R15.9, R15.11. |
| 14 | Committed v19 Material 3 package fixture instead of `git fetch` of a pinned commit | ≈6 | R74.2 to R74.5, the notes part of R58.12, R3.19, R12.54, R12.56. |
| 15 | Test of `setup.sh` with the real library installer instead of the stub | 5 | R90.7 to R90.9, R90.11, R90.12. |
| 16 | Fake persisted directory handle (OPFS handles never enter Recents) | 5 | R0.3, R0.4a, R0.7, R1.20c, R12.22: reopening from Recents with the Folder badge. |
| 17 | Large-project fixture (14 MB, 12,100 markings; `scenarioProject` goes up to 6,000 rows) | 2 | R92.8, R92.10. |

## 5. What must stay with the agent

### 5.1 AGENT steps (37)

| reason | steps | which |
|---|---:|---|
| Visual pass or judgment of the look (themes, 1280×720 and 900×720, clipping, contrast) | 30 | R8.1a, R8.1b, R23.12, R23.13, R24.14, R24.15, R30.21, R30.22, R41.16, R45.13, R45.14, R46.14, R49.17, R50.12, R52.12, R56.6, R56.14, R58.15, R64.16, R68.11, R71.11, R72.12, R59.13, R76.13, R89.16, R91.12, R92.11, R93.16, R93.17, R95.17 |
| Real OS or browser permission and persisted handle | 2 | R0.4a, R20.11 |
| Real local server and its cleanup | 2 | R15.1, R15.13 |
| Real git remote | 1 | R74.2 |
| Behavior of a client or agent tool (harness Monitor) | 1 | R40.5 |
| Performance on real hardware | 1 | R92.7 |

No step needs the native folder or save dialog, AT-SPI or OS windows: the specs already replace the dialogs with OPFS and stubs. R74.2 would become NODE with a committed fixture (blocker 14).

### 5.2 What the PARTIAL steps leave to the agent (174 steps)

Approximate: each step is placed in the first bucket whose keywords appear in the evidence text written by the subagent, so treat the counts as an order of magnitude. "Other" is large because many evidence lines name the automatable part (app plus MCP combinations, disk checks) without naming what remains; read those rows in section 6.

| remaining part | steps |
|---|---:|
| Visual look or screenshot/image reading | 53 |
| Timing, performance or hardware | 10 |
| Real external step (git, release, network, folder permission) | 12 |
| Claude Code, MCP client or LLM behavior | 7 |
| Other | 92 |

## 6. Per script and per step

### Per script

Scripts appear in the order of the file (R64 comes after R66, R76 after R59, and so on). Counts are recomputed from the per-step table below.

| script | title | steps | COVERED | E2E | NODE | PARTIAL | AGENT | note |
|---|---|---:|---:|---:|---:|---:|---:|---|
| R0 | Setup and smoke test | 6 | 0 | 3 | 0 | 2 | 1 | folder via OPFS fake picker; real handle/permission stays AGENT |
| R1 | Main script, project in a folder | 40 | 4 | 29 | 4 | 3 | 0 | largest script; mostly E2E with OPFS helper |
| R2 | Project on this device and zip | 7 | 2 | 5 | 0 | 0 | 0 | flows.spec covers export/narrow |
| R3 | Specialization code | 30 | 6 | 17 | 3 | 4 | 0 | codeDefinitions.spec is a direct port of R3.1-3.5/3.9 |
| R4 | Proposals without an agent | 22 | 8 | 13 | 0 | 1 | 0 | review component tests cover many keyboard/notice steps |
| R5 | Proposals with an agent | 15 | 1 | 5 | 6 | 3 | 0 | MCP side NODE; app review E2E with proposalFixture |
| R6 | Data-loss scenarios | 15 | 11 | 2 | 2 | 0 | 0 | store/app tests simulate write refusal, no chattr needed |
| R7 | Diagnostics | 3 | 1 | 2 | 0 | 0 | 0 |  |
| R8 | Theme and language | 9 | 2 | 1 | 3 | 1 | 2 | dark-theme legibility is the visual pass |
| R9 | Containers with components | 41 | 7 | 23 | 8 | 3 | 0 | M3 numbers via m3ScriptNumbers; density/anchor e2e exist |
| R10 | Catalog | 17 | 1 | 12 | 1 | 3 | 0 | catalog.spec partial; visual gallery steps PARTIAL |
| R11 | Guide and example project | 15 | 5 | 10 | 0 | 0 | 0 | guide.spec covers guide steps; app steps E2E |
| R12 | Canvas marking, containment, MCP space, anchor, text, units | 85 | 24 | 42 | 9 | 10 | 0 | MCP steps well covered (anchor, slots, spatial, settleUnits) |
| R13 | Proposed with components | 14 | 0 | 5 | 0 | 9 | 0 | canvas look stays visual |
| R14 | Text-field suggestions and mapped targets | 19 | 6 | 13 | 0 | 0 | 0 | LinkedRef.test.tsx covers mapped-target half; fixture suggestionsKotlinFixture.ts has no spec |
| R15 | Remote images | 13 | 2 | 3 | 0 | 6 | 2 | remoteImages.spec.ts mocks servers via page.route |
| R16 | Variants in code | 12 | 4 | 3 | 4 | 1 | 0 | MCP half covered by variants.test.ts |
| R17 | Material 3 library (Compose) | 60 | 6 | 7 | 38 | 9 | 0 | most are render_marking pixel probes: Node |
| R18 | Specialization warnings | 14 | 4 | 7 | 1 | 2 | 0 | avisosFixture.ts e2e fixture exists |
| R19 | Roles in the link | 48 | 11 | 20 | 17 | 0 | 0 | MCP half covered by roles/roleMigrations tests |
| R20 | Document in an external repository | 27 | 8 | 10 | 6 | 2 | 1 | docExternal/libraryDocument tests cover MCP half |
| R21 | Workspace updated by the release | 11 | 3 | 0 | 1 | 7 | 0 | logic in workspaceSetup.test.ts with fake release |
| R22 | Comments: threads anchored to the mapping | 25 | 1 | 19 | 2 | 3 | 0 | comments.spec.ts partial; MCP threads covered |
| R23 | Perspectives | 28 | 1 | 24 | 0 | 1 | 2 | perspectives.spec.ts one broad flow |
| R24 | Content outside the image | 15 | 0 | 7 | 5 | 1 | 2 | visual passes stay with agent |
| R25 | Faithful components | 138 | 22 | 68 | 45 | 3 | 0 | MCP/script steps mostly NODE or COVERED; app crops E2E |
| R26 | Import the signature | 21 | 8 | 0 | 13 | 0 | 0 | CLI and MCP only, no app |
| R27 | Reading direction (RTL) | 12 | 0 | 3 | 7 | 2 | 0 | app steps 4,5,9,11,12 |
| R28 | Named slots | 19 | 2 | 4 | 9 | 4 | 0 | proposal then app review |
| R29 | Accessibility | 14 | 3 | 8 | 2 | 1 | 0 | Notices/Incomplete in app |
| R30 | Pages | 25 | 0 | 18 | 3 | 2 | 2 | no pages e2e exists; visual 21,22 |
| R31 | Named values | 20 | 1 | 10 | 6 | 3 | 0 | app Settings axes + MCP |
| R32 | File formats | 19 | 4 | 1 | 12 | 2 | 0 | mostly MCP/plugins |
| R37 | Preview of a batch and a proposal, scratch folder | 37 | 32 | 0 | 5 | 0 | 0 |  |
| R38 | Composed components and corner anchor | 13 | 2 | 7 | 2 | 2 | 0 |  |
| R39 | Icon fill rule, SVG import, drawing keys | 21 | 9 | 8 | 2 | 2 | 0 |  |
| R40 | Watch conversations in the same chat | 6 | 4 | 0 | 1 | 0 | 1 |  |
| R41 | Container classes | 17 | 1 | 8 | 3 | 4 | 1 |  |
| R42 | Component drawing extras | 14 | 2 | 8 | 4 | 0 | 0 |  |
| R43 | Conversation during review | 10 | 1 | 5 | 1 | 3 | 0 |  |
| R44 | Format plugins in the app | 18 | 2 | 13 | 3 | 0 | 0 |  |
| R45 | Quick review on the canvas | 14 | 1 | 5 | 1 | 5 | 2 |  |
| R46 | Replace from clipboard, export image | 15 | 3 | 10 | 0 | 1 | 1 |  |
| R47 | Viewer runs a format plugin | 10 | 3 | 5 | 1 | 1 | 0 |  |
| R48 | Library format gaps | 12 | 4 | 3 | 4 | 1 | 0 |  |
| R49 | Notes v6 and drawing font | 17 | 0 | 10 | 6 | 0 | 1 |  |
| R50 | Decorative markings | 13 | 0 | 6 | 3 | 3 | 1 |  |
| R51 | Rich text, inline icons, baseline shift | 11 | 0 | 1 | 7 | 3 | 0 |  |
| R52 | Slot except, field groups, conditional display | 12 | 0 | 5 | 4 | 2 | 1 |  |
| R53 | Variants of a screen | 13 | 0 | 7 | 2 | 4 | 0 |  |
| R54 | Intended overflow and absolute children | 10 | 1 | 1 | 4 | 4 | 0 |  |
| R55 | Drawing fidelity | 14 | 5 | 4 | 2 | 3 | 0 | R55.14 expects schema 25 vs 29 in R55.3 (doc inconsistency) |
| R56 | Touch area overlap and spacing | 16 | 2 | 2 | 6 | 4 | 2 | r56ScriptNumbers.test.ts covers R56.8 only |
| R57 | Stored structure | 15 | 3 | 6 | 2 | 4 | 0 | structure.test.ts and pointerStructure.test.ts cover much |
| R58 | Materialized size | 16 | 3 | 6 | 1 | 5 | 1 |  |
| R65 | Merge of mapping.json by entity | 18 | 12 | 1 | 2 | 3 | 0 | mergeRepoScript.test.ts mirrors the shell steps |
| R66 | Text decoration style | 8 | 2 | 2 | 2 | 2 | 0 |  |
| R64 | Completion rules in text fields | 16 | 5 | 6 | 0 | 4 | 1 |  |
| R68 | Text operations in expressions | 11 | 1 | 7 | 2 | 0 | 1 |  |
| R69 | Catalog preview | 13 | 6 | 3 | 1 | 3 | 0 |  |
| R70 | Proposals over perspectives | 8 | 0 | 5 | 2 | 1 | 0 |  |
| R60 | Instance swap | 9 | 1 | 6 | 2 | 0 | 0 |  |
| R71 | Fill in a slot and drawing order | 11 | 1 | 2 | 7 | 0 | 1 |  |
| R72 | Arrow layout per perspective | 12 | 0 | 7 | 4 | 0 | 1 |  |
| R62 | View and Edit | 16 | 3 | 13 | 0 | 0 | 0 | no MCP, no folder: cheapest to automate |
| R63 | Review: what goes and what comes | 15 | 6 | 8 | 0 | 1 | 0 |  |
| R59 | Blend modes, runs, negative gap | 13 | 1 | 9 | 2 | 0 | 1 |  |
| R73 | Layers in Details | 14 | 2 | 9 | 3 | 0 | 0 |  |
| R67 | Provided values and inherited fields | 13 | 5 | 6 | 2 | 0 | 0 |  |
| R76 | Clip path, polyline charts, $join | 13 | 6 | 5 | 1 | 0 | 1 |  |
| R74 | Real libraries adopt format features | 12 | 1 | 6 | 4 | 0 | 1 | R74.2 needs real git fetch |
| R75 | Large batches, render, cancellation | 13 | 2 | 0 | 11 | 0 | 0 | perf steps via budgets; #4157 blocks 11, 13 |
| R79 | Building a screen: playbook on the two shared libraries | 9 | 6 | 0 | 1 | 2 | 0 | MCP over stdio; nothing needs the app |
| R80 | Design audit: design key of the plan and audit_container | 13 | 12 | 0 | 1 | 0 | 0 | all steps pinned by tests the doc itself names |
| R78 | Design guidance | 12 | 11 | 0 | 0 | 1 | 0 |  |
| R84 | Project history from git | 22 | 5 | 11 | 1 | 5 | 0 |  |
| R85 | Review of a large proposal with components | 6 | 0 | 2 | 0 | 4 | 0 | timing budgets stay with perf scripts |
| R86 | Pinned drawing mode | 11 | 3 | 8 | 0 | 0 | 0 |  |
| R77 | A screen from an intent tree | 10 | 6 | 1 | 2 | 1 | 0 |  |
| R87 | Restore a version from git | 14 | 8 | 3 | 2 | 1 | 0 |  |
| R88 | Bringing a design system in: equivalents, DTCG | 14 | 12 | 0 | 2 | 0 | 0 |  |
| R81 | Finding a component: search and catalog sheet | 14 | 6 | 1 | 2 | 5 | 0 |  |
| R89 | Copy, paste and duplicate | 16 | 3 | 12 | 0 | 0 | 1 |  |
| R90 | Reference libraries in the workspace | 12 | 7 | 0 | 5 | 0 | 0 |  |
| R91 | Export the drawn image of components and containers | 12 | 1 | 10 | 0 | 0 | 1 |  |
| R92 | Large project: Tree window, page switches, review, save | 11 | 3 | 4 | 0 | 2 | 2 | perf budgets are real-hardware |
| R93 | The Table window | 17 | 6 | 9 | 0 | 0 | 2 |  |
| R95 | Project people | 17 | 1 | 14 | 1 | 0 | 1 |  |
| **Total** | | **1608** | **380** | **684** | **333** | **174** | **37** | |

### Per step

Columns: `step_id<TAB>class<TAB>evidence`. Evidence is a test file, a helper or the reason, as written by the subagent (some lines exceed the 15-word limit).

#### Range 1: R0 to R12

```tsv
R0.1	E2E	flows.spec home test, diagnostics.spec build id; DOM order and Esc focus checkable
R0.2	E2E	OPFS stubFolderPicker as folder.spec.ts; read mapping.json/.gitignore/specs from OPFS
R0.3	PARTIAL	image, draw, disk E2E; recents Folder badge needs real handle (OPFS never enters recents, folder.spec
R0.4a	AGENT	real persisted directory handle, permission prompt, Chrome crash check; OPFS handles crash Chromium
R0.4b	E2E	flows.spec narrow-window notice test; add Delete key and marking assertions
R0.7	PARTIAL	Locate-folder notice in folder.spec; real rename plus native picker stay with agent
R1.1	E2E	OPFS folder project plus addImage helper; dimensions read from mapping.json
R1.2	E2E	flows.spec 'no Layers window' test; add shortcut presses and layers disk check
R1.3	E2E	helpers.applySpecialization with examples/specs; check layer order on disk
R1.4	NODE	model applySpecialization colors equal spec file colors
R1.5	COVERED	components/SpecsDialog.test.tsx 'Nothing to do' dialog on same-version update
R1.6	E2E	drawMarking helper, drawHint.spec; disk parentId/rect via OPFS
R1.6a	E2E	clamped drag wrap and undo; canvasMarkings.spec pattern
R1.6b	COVERED	canvasMarkings.spec min-8px notice and click-no-notice; drawHint.spec foot position
R1.7	E2E	detailsLayerMenu.test, newLayerPopoverBounds.spec partial; add menu groups and disk
R1.8	E2E	tableWindow.spec covers table window; add Class fields, date and collapsed summary
R1.8a	E2E	HelpTip.test.tsx jsdom only; real hover/aria-describedby/Esc needs Playwright
R1.9	E2E	refAnnotation.spec and TypedFields.test picker; assert only three targets listed
R1.9a	E2E	accessible names via getByRole in Playwright
R1.10	E2E	flows.spec SDUI Input data test nearby; assert values.data in braces on disk
R1.11	E2E	SDUI Button defaults visible in Details
R1.12	PARTIAL	text, counts and Incomplete window automatable; icon glyph and red color are visual
R1.13	E2E	Details link click selects Name; DOM only
R1.14	NODE	model key rename keeps reference (typedDisplay/refAnnotation tests)
R1.15	E2E	AnnotationEditor.test has dialog text; add undo and Incomplete check in browser
R1.16	E2E	Link… dialog, roles and disk parentRole via OPFS
R1.17	E2E	owner message dialog text untested; DOM check
R1.18	E2E	Endpoint annotation values on disk
R1.4a	E2E	no test for 'More actions for layer'; menu keyboard and color change on disk
R1.19	E2E	canvas data attributes plus Details cards and zero-count locators
R1.19a	E2E	Details follows selection; zero-count locators
R1.20	PARTIAL	Details content automatable; name drawn at corner at 180x100 needs a canvas crop judgment
R1.20a	PARTIAL	canvasFilter.spec covers panel/dot; borders at rest versus selected need pixel crop
R1.20b	E2E	canvasFilter.spec covers Edit only; add View mode, data-arrows, data-components
R1.20c	E2E	canvasFilter.spec reopen persistence; arrows.spec deletion; add View default and vista-nova
R1.20d	E2E	dialog lists and focus after Esc via activeElement
R1.21	E2E	List window Incomplete only filter
R1.21a	E2E	toolWindowFocus.spec covers Tree only; extend to Details, Catalog, tabs, Proposals, library
R1.21b	E2E	activeElement checks per closing path
R1.21c	E2E	activeElement role/name after Link to… and Esc; disk arrows count
R1.21d	COVERED	viewKeepCenter.spec opening/closing Tree and Details keeps scale and center
R1.22	E2E	helpers.exportZip; compare counts in zip mapping.json
R1.23	NODE	SpecsDialog.test and model convert-to-free; check pairs after conversion and undo
R1.24	NODE	SpecsDialog.test delete-data counts; model removal and undo
R1.25	E2E	tooltipMenu.spec pattern; aria-haspopup, arrows, Esc focus
R1.26	COVERED	folder.spec 'image file replaced from outside is redrawn' (same name, restored)
R2.1	E2E	flows.spec Unexported changes text; createProject helper
R2.2	E2E	helpers drawMarking and annotation fixtures
R2.3	COVERED	flows.spec Export cancel keeps Unexported changes; Save-as writes zip and clears notice
R2.4	E2E	Open zip via file chooser; aria-describedby per row via Playwright
R2.5	E2E	exportZip twice and JSON compare in test
R2.6	E2E	Delete project dialog and focus after removal
R2.7	COVERED	folder.spec 'at 900 px the table does not wrap badge and buttons'
R3.1	COVERED	codeDefinitions.spec step 1 (SDUI platforms, Screens layer); Notes v8 row not asserted
R3.2	COVERED	codeDefinitions.spec step 2 repo read-only, local path only editable
R3.3	COVERED	codeDefinitions.spec step 3 Screen without code field
R3.4	COVERED	codeDefinitions.spec step 3 Definition row, Open in repository, Copy path
R3.5	COVERED	codeDefinitions.spec step 5 local clone edited from outside
R3.6	PARTIAL	get_code_hints/find_by_code/propose NODE and review E2E; Claude Code interpretation is LLM
R3.7	E2E	exportZip then check platformRepos and schemaVersion
R3.8	E2E	seed v8 folder in OPFS; strip, backups on disk; migration prep in model/testingGuideMigrationPrep.test
R3.8b	E2E	seed v10 folder in OPFS; Diagnostics open.migration entry and backup
R3.8c	E2E	seed v11 folder in OPFS; backups and schema on disk
R3.8d	E2E	seed v12 folder in OPFS; model/schemaV12.test covers migration only
R3.8e	E2E	seed v13 folder in OPFS; parentRole null and docRepos on disk
R3.9	COVERED	codeDefinitions.spec step 4 old spec with codeRef applied with warning
R3.10	E2E	applyPackageZip helper; folder variant needs fake directory picker with package copy
R3.11	E2E	catalogDiagnosticsCount.spec nearby; assert no Library section after reopen
R3.12	E2E	applyPackageZip with examples/material3-compose.zip and root-folder zip
R3.13	E2E	helpers.reviewPackageZip with broken zip; message strings
R3.14	E2E	mat-vN copies built as testingGuideM3Version.test runs evolve.py; Update from folder
R3.15	E2E	migration window, undo single entry, disk spec version
R3.16	E2E	remove-field loss notice and undo
R3.17	E2E	contract errors, Update disabled, 4 orphan warnings
R3.18	E2E	mat-v5 chain and slider migration; value 0.5 on disk
R3.19	PARTIAL	update logic automatable with a committed old-package fixture; fetch of old SHA from origin is
R3.20	E2E	Add annotation Button, disk values; copy folder trivial
R3.21	NODE	mcp read/code tests for get_code_hints colors; buttonColors not found in mcp tests
R3.22	E2E	Bottom app bar and slot children with drag; disk parentId and slot
R3.23	NODE	mcp slotCreate/material3Compose tests; actions slot children in get_code_hints
R3.24	PARTIAL	get_code_hints accessibility NODE (a11yCode.test) plus app edit E2E in sequence
R3.25	PARTIAL	a11yRead.test covers parts; Top app bar sizing and Incomplete list E2E
R3.26	NODE	a11yRead/accessibilityVariants slider role without label
R4.1	E2E	proposalFixture plus Open zip; status bar text
R4.2	E2E	review mode; Conflict popover hover with Playwright; badge icons visual
R4.2a	E2E	reviewExitFocus.spec nearby; activeElement after closing Details in review
R4.3	PARTIAL	data-review-view and data-review-removed assertable; outline colors and dash need crop
R4.4	E2E	tooltips and aria-pressed lock via getByRole
R4.5	COVERED	components/review/togetherNotices.test.tsx (R4.5) rejects creation with dependent notices
R4.6	E2E	noteFieldTab.test covers note; add Conflict values, partial marker, Apply accepted · 4
R4.7	E2E	apply accepted and Exit review; store/review.test partial
R4.8	E2E	Undo/Redo after apply in one entry
R4.9	E2E	resume.test.tsx covers resume; add close/reopen and Exit review reminder
R4.10	E2E	exportZip with proposals and reopen via Open zip
R4.11	E2E	OPFS folder from proposal-example.zip; decisions on disk
R4.12	E2E	proposalList.test covers delete notice; check proposal folder removed on disk
R4.13	E2E	OPFS: images pruned after undo
R4.14	COVERED	e2e/reviewLegendMinimap.spec.ts (R4.14) 900x720 footer and rows
R4.15	E2E	no test for Bulk menu or accessible names; Playwright locators
R4.16	COVERED	components/review/imageCompare.test.tsx Home/End and aria-valuetext; clip-path geometry not asserted
R4.17	COVERED	components/review/treeKeyboard.test.tsx Enter on check button keeps selection and focus
R4.18	COVERED	treeKeyboard.test.tsx aria-activedescendant, posinset, setsize, focus after click
R4.19	COVERED	components/review/batchNotice.test.tsx Accept the N missing and Undo to pending
R4.20	COVERED	components/review/concludeReview.test.tsx all-rejected Conclude review, Rejected badge
R4.21	COVERED	concludeReview.test.tsx 'after a partial application, concluding says applied'
R6.3	COVERED	folder.spec 'editing the file from outside reloads by itself' with notice
R6.3b	COVERED	store/externalChanges.test 'persistent empty ... Keep mine writes over it'; app/externalChange.test dialog
R6.4	COVERED	app/controller.test.ts inconsistent-data dialog; model/repair.test duplicate entry id
R6.5	COVERED	store/session.test.ts and model/backups.test.ts backup on first save after repair
R6.6	NODE	model/repair.test covers repair; rect clipped case not confirmed
R6.7	NODE	export with missing image; 'The zip is missing' text untested; Missing image on canvas E2E
R6.8a	E2E	review accept all with OPFS folder from proposal zip
R6.8b	COVERED	store/externalChanges.test 'applying accepted with write refused' (simulated, no chattr)
R6.9	COVERED	store/externalChanges and editorShell.test Save failed / Close anyway; permission simulated
R6.9b	E2E	Export dialog notice with failed save; stub createWritable failure
R6.10	COVERED	app/externalChange.test.tsx (R6.9/R6.10) dialog without X, Esc, outside click
R6.11	COVERED	store/externalChanges.test.ts (R6.11) Keep mine writes over after permission returns
R6.12	COVERED	store/session.test.ts 'R6.12/R6.13 sequence' name reserved, undo restores
R6.13	COVERED	store/session.test.ts 'R6.12/R6.13 sequence' case-only name takes next suffix
R6.14	COVERED	app/controller.test.ts 'already has a project' opened instead of overwritten
R7.1	COVERED	components/DiagnosticsView.test.tsx and utils/report.test.ts (folder: open, no measurements)
R7.2	E2E	duplicate id repair to Diagnostics log; OPFS folder copy and backups on disk
R7.3	E2E	Settings About Copy; clipboard permission in Playwright
R5.1	PARTIAL	copyPaste.spec Ctrl+C reference and mcp resolve NODE; Claude Code wording is LLM
R5.1a	NODE	mcp stdio client urlCheck; mcp/read.test and images.test cover crop and file
R5.1b	NODE	mcp invalid-ref with hint (mcp/read.test)
R5.2	E2E	proposalFixture in OPFS folder; create_project and propose NODE; Claude Code not needed
R5.2b	E2E	Tree selection and path text
R5.3	E2E	proposals.spec partial review; fieldDecision.test; add counts 20/3/2 and Undo/Redo images
R5.4a	PARTIAL	mcp/reviseProposal/proposals tests cover supersede; app review sequence E2E; agent read is LLM
R5.4b	NODE	mcp/proposals.test superseded-incomplete; app View label in resume/closedProposal tests
R5.4c	PARTIAL	get_proposal_review NODE; decisions and Exit anyway E2E
R5.4d	NODE	mcp/reviseProposal.test change-frozen, formatVersion 5, revisions
R5.4e	E2E	revisedMark/revisedBefore tests jsdom; 900x720 popover vs review-bar needs browser
R5.4f	NODE	mcp/proposals.test supersede counts same/different/missing (regression #3396)
R5.5	E2E	conflict values after rename; New notice not returning
R5.6	COVERED	components/review/applyHold.test.tsx (R5.6) locked item accept and apply
R5.7	NODE	mcp/proposals no-changes re-export; locked rect equal not a change
R8.1a	AGENT	dark theme legibility is a visual pass; Undo and links assertable
R8.1b	AGENT	dark theme review legibility, lock, outlines visual
R8.2	PARTIAL	Portuguese-text scan automatable by DOM; judging data versus UI text needs eyes
R8.3	COVERED	components/catalog/CatalogView.test.tsx (R8.3) missing file notice en and pt
R8.4	COVERED	i18n/libraryMessages.test.ts (R8.4) empty document and not referenced warnings
R8.5a	NODE	scripts r85-prep (tooling/r85Prep.test); loose spec zod messages en/pt in i18n tests
R8.5b	NODE	update refusal remove-type message; i18n/libraryMessages tests
R8.5c	NODE	drawing warning content larger than box; i18n message test
R8.6	E2E	locale switch and home/status/titles strings; guide.spec pt-BR
R9.1	E2E	applyPackageZip/folder fake picker; disk specs/material3-compose
R9.2	E2E	Container.test jsdom for Selection size; Playwright for presets, tokens, Window line
R9.3	E2E	catalog.spec 'inside a project: apply package, open Catalog and add'; counts per layer
R9.4	E2E	container.spec Palette add; store/componentActions.test (R9.4) sizes and Y
R9.5	E2E	layout sizes 79x40/166x40 deterministic with package Roboto; mcp/m3ScriptNumbers.test analogous
R9.6	E2E	spacing edit, undo/redo single entry, no Arrange item
R9.7	E2E	Order Move forward/backward; Tree order
R9.8	E2E	label change width 162x40 and undo
R9.9	E2E	read-only Width/Height, drag corner no change, label L floor 58x40
R9.10	E2E	Show components over photos setting; flows.spec only layout of checkbox
R9.11	E2E	read-only size fields; Diagnostics Components section absent
R9.12	E2E	reopen folder; disk keys and float noise via OPFS
R9.12a	E2E	canvasFilter.spec pattern; Containers and outlines; View and Edit
R9.13	NODE	mcp/materializedSize.test ignored-argument; rect width/height ignored; exact message unverified
R9.14	E2E	proposedComponents.spec draws proposed components in review views
R9.15	COVERED	mcp/membership.test.ts (R9.15) membership entries and move_marking summary
R9.16	E2E	New container Custom dialog error text and 600x400 on disk
R9.17	E2E	Container.test Selection size; disk placement precision
R9.18	NODE	mcp/containerOps.test add_container and deprecated-op for add_blank_image
R9.19	NODE	mcp/containerOps and images tests container-without-file, get_container_file
R9.20	NODE	mcp/containerOps.test old ops accepted with deprecated-op warning
R9.21	PARTIAL	font stack height measurement by crop automatable; the visual pass of three side by side
R9.22	NODE	model/library validation font family warning; testingGuideR922.test; validate_library
R9.23	NODE	mcp plan_changes with update_specialization and preview values
R9.24	COVERED	mcp/m3ScriptNumbers.test.ts 'R9.24: three buttons stacked'
R9.25	NODE	inside plus rect ignored; createTreeParity/materializedSize; not in m3ScriptNumbers
R9.26	COVERED	mcp/m3ScriptNumbers.test.ts R9.26 and model/material3SlotCheioR926.test.ts
R9.27	COVERED	mcp/m3ScriptNumbers.test.ts R9.27 invalid-parent messages
R9.28	NODE	mcp invalid-arguments/invalid-ref/not-found per structure.test and read.test
R9.29	COVERED	e2e/density.spec.ts '3x capture: suggestion, Apply, undo in one entry'
R9.30	PARTIAL	3x button sizes E2E; stem ratio from PNG crop is image measurement, ok but visual
R9.31	COVERED	e2e/density.spec.ts 'New container saves the chosen density'; Custom errors in Container.test
R9.32	E2E	anchorSection.spec covers section and snap; add list contents and undo
R9.33	E2E	anchorSection.spec saves side and alignment; offsets and error text
R9.34	COVERED	anchorSection.spec 'Snap moves and undoes in one entry'
R9.35	E2E	drag anchor with anchored one; model/anchorRelease.test partial
R9.36	PARTIAL	link line pixel fraction via crop and ImageMagick; dashed look is visual
R9.37	E2E	tests/fixtures/slots library via fake folder picker; Add inside slot
R9.38	E2E	Add twice more, Ctrl+Z per Pin; Details notes
R9.39	E2E	pending text in Details after drag to slot
R9.40	E2E	tests/fixtures/accessibility; Incomplete count and message
R10.1	E2E	catalog.spec Open library via zip (openLibraryZip); folder via fake picker
R10.2	E2E	search filter and arrow keys in catalog list
R10.3	PARTIAL	sections and 22 rows automatable; gallery frame look and no cut-off are visual
R10.4	PARTIAL	playground size clamps and mode via DOM; dark redraw colors need crop
R10.5	COVERED	catalog.spec 'link goes back to the top and the notice stays in view'
R10.6	E2E	recents unchanged and git status of package folder
R10.7	E2E	Catalog add to container, container out of view; disk counts
R10.7a	E2E	zoom container out of view then Add
R10.8	E2E	new project, remove Notes with Delete data, empty state text
R10.9	E2E	New container Custom with no library presets
R10.10	E2E	open examples/libraries/sdui-backend; Sources, Gallery, File formats
R10.11	NODE	mcp validate_library on examples/libraries/sdui-backend
R10.12	E2E	container icon accessible name and tooltip in catalog
R10.13	PARTIAL	frame scrollWidth and View at 100% automatable; crops of states are visual
R10.14	E2E	Esc and focus in Catalog via activeElement
R10.15	E2E	examples/libraries/analytics; Documents group and search
R10.16	E2E	apply analytics folder then Catalog tabs; specs on disk
R11.1	COVERED	guide.spec 'home screen: Interactive guide link opens another tab'; follows theme
R11.2	COVERED	guide.spec Next walks 14 steps and marking click; layer chips legend
R11.3	COVERED	guide.spec 'Help: first section is the guide, link in another tab'
R11.4	E2E	guide.spec Open zip example; add status bar counts, Tree, Diagnostics, Incomplete
R11.5	E2E	two pages (guide and app); compare annotation cards
R11.6	E2E	proposals.spec pattern on full-example proposal; Apply accepted · 8
R11.7	E2E	Row spacing and chip X positions; undo in one entry
R11.8	E2E	home list after Delete; no permission prompt
R11.9	E2E	guide kbd table rows via locator
R11.10	E2E	toolWindowFocus.spec and helpShortcutsLine.spec; add Diagnostics focus cycle
R11.11	E2E	narrowLayout.spec pattern; badge ellipsis and scrollWidth at 900x720
R11.12	E2E	refAnnotation.spec and arrowLinksNarrow.spec cite R11.12; review layout at 900
R11.13	E2E	perspectives.spec; arrivals, Dismiss, per perspective Tree
R11.14	COVERED	guide.spec 'step 14 opens in first perspective, picker switches tabs'
R11.15	COVERED	guide.spec 'opens in pt-BR when mapping.locale = pt-BR'
R12.1	E2E	canvasMarkings.spec draws canvas marking around containers; Tree and Details path
R12.2	E2E	canvasMarkings.spec reads disk parentId/containerId/floating; scale 5
R12.3	E2E	container drag out and in with disk placement; Playwright drag
R12.4	E2E	marking drag across containers (canvasMarkings.spec) then canvas drop and undo
R12.5	E2E	resize Group to absorb C; disk parentId; undo in R12.6
R12.6	E2E	Ctrl+Z single entry then Redo
R12.7	E2E	delete confirmation text and disk
R12.8	PARTIAL	multiSelect.spec covers Ctrl+click; Shift+click, Tree modifiers and Esc steps E2E
R12.9	E2E	double-click select with contents and context menu
R12.10	E2E	store/itemsActions.test (R12.10) drag touching; E2E drag set with lock and Undo
R12.10a	E2E	arrow nudges per-gesture undo; model/nudgeItems.test partial
R12.10b	E2E	locked nudge, focus in Tree
R12.10c	E2E	multiSelect.spec Shift+drag Navigate/Draw and Esc; add 4-item case, Esc with Shift held
R12.10d	COVERED	fitSelection.spec Fit selection with one item; viewport and disk unchanged
R12.10e	E2E	fitSelection.spec partial; two items, no selection, Delete and Undo of Point
R12.10f	E2E	fitSelection.spec Shift+1 and in-field; arrow stroke box needs crop measurement
R12.11	E2E	multi-delete confirmation counts and disk
R12.11a	COVERED	wrap.spec 'Wrap creates the parent marking ... undo reverts everything' (canvas, 8 margin)
R12.11b	E2E	wrap.spec covers one container only; add two items, one item, text-field case
R12.11c	E2E	wrap.spec covers right-button menu; add Tree row menus, wrapMenus.test jsdom
R12.11d	E2E	model settle tests; browser order and parent on disk
R12.12	E2E	container.spec Palette Add; labels Add inside Box; model paletteFullBox.test
R12.12a	COVERED	model/paletteFullBox.test.ts plus container.spec drag from Palette; toast text untested
R12.12b	COVERED	container.spec and LibraryPalette.test palette-drag-ghost and setDragImage
R12.13	E2E	container.spec 'new project brings notes library: Add Note'; fields and disk
R12.13a	COVERED	wrapMenus.test.tsx disabled Wrap for notes; wrapShortcut.test
R12.13b	E2E	textarea cursor position and Ctrl+Z in field
R12.14	E2E	drag note and photo; disk floating and placement
R12.15	PARTIAL	create_project notes:false NODE; strip, upgrade and Palette E2E with seeded folder
R12.16	E2E	remove Notes then reopen; model layerLifecycle tests partial
R12.17	COVERED	arrows.spec 'Link to… in Details creates the curved arrow' with disk check
R12.17a	COVERED	arrows.spec link handle drag creates arrow; dropping outside cancels
R12.18	COVERED	arrows.spec 'stroke menu switches style one entry each'
R12.18a	E2E	arrows.spec waypoint drag covered; Ctrl+Z single entry not asserted
R12.18b	E2E	elbow segment drag and double-click reset; fine drag via page.mouse
R12.19	E2E	apply analytics folder; Transition on arrow
R12.20	PARTIAL	propose via MCP stdio NODE (mcp/spatial.test) and review E2E; Claude Code LLM not needed
R12.20a	PARTIAL	mcp/wrapItems.test NODE; review, Ctrl+Z and badges E2E (store/review.test R12.20b)
R12.20b	PARTIAL	mcp/membership.test and store/review.test (R12.20b); app undo sequence E2E
R12.20c	PARTIAL	wrapItems/membership NODE; app apply and undo sequence E2E
R12.20d	E2E	components/arrowLinks.test.tsx jsdom; Linked by arrow rows in browser
R12.21	E2E	delete note confirmation with arrow; undo restores same ids
R12.22	E2E	exportZip, filter Arrows, reopen; recents stale-row note is by design
R12.23	COVERED	mcp/spatial.test.ts get_marking space/members/arrows, list_markings canvas filter, counts
R12.24	COVERED	mcp/spatial.test.ts container switch needs rect, canvas to container, ignored parent
R12.25	NODE	mcp/arrows.test.ts type-not-applicable; create_arrow and annotation on arrow
R12.26	COVERED	mcp/spatial.test.ts canvas-marking and arrow refusals with hint
R12.27	NODE	create_project notes true/false (firstLayerDefault, layerLifecycle tests); Palette check E2E
R12.28	COVERED	mcp/planErrors.test.ts rect-too-small; image-overlap tests (planReserve, changesReserve)
R12.29	E2E	tooling/largeProject.test generates project; open in OPFS and read data-drawn-markings
R12.30	PARTIAL	data-drawn-markings automatable; level-of-detail look (no halo, no heads) is a crop judgment
R12.31	E2E	Tree click keeps viewport; selection box and crop of small marking
R12.31b	E2E	viewKeepCenter.spec nearby; Tree clicks and Alt+arrows keep scale
R12.31c	COVERED	wheelNavigation.spec wheel pans, Ctrl+wheel zooms, option brings wheel zoom
R12.32	E2E	drag at 100% in 2000-marking project; revision bump by one gesture
R12.33	PARTIAL	Ctrl+Z checks E2E; perf:canvas table is hardware measurement stays outside CI
R12.34	NODE	stdio client create_project and propose; apply by model or review E2E
R12.35	COVERED	mcp/anchor.test.ts 'without rect born snapped above anchor' and formatVersion 9 review
R12.36	COVERED	mcp/anchor.test.ts get_marking anchoredBy and get_code_hints anchor
R12.37	COVERED	mcp/anchor.test.ts snap_to_anchor nothing to change and layout-continuous cases
R12.38	COVERED	mcp/anchor.test.ts 'moving the anchor carries the tooltip; resizing snaps' and review
R12.39	COVERED	mcp/anchor.test.ts errors anchor-self/cycle/other-space/not-anchored/locked; m3ScriptNumbers R12.39
R12.40	NODE	model/anchor.test anchor-missing; MCP invalid-project in list_projects not confirmed
R12.41	NODE	stdio client project setup with tests/fixtures/slots library
R12.42	COVERED	mcp/slotCreate.test.ts inside+slot placement and slot-not-accepted
R12.43	COVERED	mcp/slotCreate.test.ts invalid-arguments with slots detail and invalid-parent
R12.44	COVERED	mcp/a11yRead.test.ts button 108x120 at 3x audit vs 132x132 none
R12.45	E2E	Palette Add Text on canvas; Text fields in Details; size 26x17
R12.46	E2E	Add to container Home label and disk
R12.47	E2E	size/weight/color edits and undo; sizes depend on Mapping Sans
R12.48	E2E	multi-line text with Shift+Enter and Tab
R12.49	E2E	fixed width wrapping box heights
R12.50	E2E	drag canvas text into Detail; rect scaling; model/settleUnits tests
R12.51	E2E	drag Detail keeps text rect exactly
R12.52	E2E	Floating on and off toggle and disk
R12.53	PARTIAL	propose via MCP NODE (mcp/planReserve, createTreeParity); app review E2E
R12.54	NODE	git show of old SHA from origin, shell setup; plan_library_update test libraryUpdate.test
R12.55	E2E	seeded v4 notas folder opened in OPFS; model migration rename notas to notes
R12.56	NODE	mcp/libraryUpdate.test builtin notes update and unknown builtin errors
R12.56a	PARTIAL	proposal with conflicts and Apply accepted · 2 E2E; setup via MCP NODE
R12.57	COVERED	mcp/settleUnits.test.ts canvas Text into density-2 container doubles size
R12.58	COVERED	mcp/settleUnits.test.ts moved out of container halves size
R12.59	NODE	plain marking keeps size; model settleUnits tests; drag in E2E optional
R12.60	COVERED	mcp/settleUnits.test.ts 'moved out of container: area halves with its Text'
R12.61	NODE	model settle on read; mcp get_marking parent derived; opening does not save
```

#### Range 2: R13 to R24

```tsv
R13.1	E2E	importFixture pattern (proposedComponents.spec.ts) with examples/proposal-components.zip; canvas look by eye
R13.2	E2E	data-components 6/1/6; proposedComponents.spec.ts asserts only 2/0/2 on another fixture
R13.3	PARTIAL	Details card via E2E; green outline and + badge are canvas drawing, visual
R13.4	PARTIAL	decision marks via E2E; same-drawing comparison is visual
R13.5	PARTIAL	legend focus/Esc/size E2E (reviewLegendMinimap.spec.ts); dotted ghost is visual
R13.6	PARTIAL	Before/After switching E2E; absence of ghost on canvas is visual
R13.7	PARTIAL	Apply-blocked tooltip E2E; red dashed line and badge visual
R13.8	PARTIAL	What changes rows E2E; double line and badge visual
R13.9	PARTIAL	Incomplete list covered in store (examples/proposalComponents.test.ts); drawn default text visual
R13.10	E2E	Specializations list and Before view; specsListName.spec.ts only checks list name
R13.11	E2E	needs helper unzipping into OPFS folder plus picker stub (folder.spec.ts); sha256 in page
R13.12	E2E	locale switch and legend text; reviewToolbarLocale.spec.ts pattern
R13.13	PARTIAL	propose_changes/fit_marking in Node (model/componentArrange.test.ts); review UI needs E2E
R13.14	PARTIAL	anchor propose in Node (mcp/anchor.test.ts); review UI and disk need E2E
R14.1	E2E	open zip examples/suggestions-kotlin.zip; suggestionsKotlinFixture.ts exists, no spec uses it
R14.2	E2E	25 options and 8 visible need real layout (clientHeight); jsdom cannot
R14.3	COVERED	Suggestions.test.tsx 'Esc closes without changing anything and the next Esc reverts'
R14.4	E2E	Enter saves one undo entry in table; jsdom test lacks Undo button
R14.5	E2E	two undo entries via Ctrl+Z; store test lacks table flow
R14.6	E2E	word replacement exists in Suggestions.test.tsx; undo entry needs real table
R14.7	E2E	aria-selected moves partly in Suggestions.test.tsx; Int/UInt order in real table
R14.8	E2E	Tab case in Suggestions.test.tsx; save and Undo in Table window not
R14.9	E2E	Incomplete and Diagnostics unchanged; needs full app
R14.10	E2E	Functions tab, add row, 24 options without Address
R14.11	E2E	Supertypes combobox with one option; plain Name field
R14.12	E2E	Address list in Table window, Home plus Ctrl+Space
R14.13	E2E	English labels, accessible list label
R14.14	COVERED	tests/components/LinkedRef.test.tsx '(a) list shows targets before the fixed ones'
R14.15	COVERED	LinkedRef.test.tsx '(b) Enter on the single suggestion saves text and ref together'
R14.16	COVERED	LinkedRef.test.tsx '(c) the label in the middle of a longer text'
R14.17	COVERED	LinkedRef.test.tsx '(d) Esc discards the text and the choice'
R14.18	COVERED	LinkedRef.test.tsx '(e) typing the name by hand does not touch the ref'
R14.19	E2E	User never offered in own list; closing on clear in real table
R15.1	AGENT	real local Node server started in Explorer, local network permission prompt
R15.2	E2E	folder project via OPFS picker stub, applySpecialization helper, Settings Privacy
R15.3	PARTIAL	banner/no request covered (remoteImages.spec.ts); Diagnostics line and focus not
R15.4	PARTIAL	Allow these covered; focus return, Privacy/About text, Diagnostics not
R15.5	E2E	reopen from Recent, disk grep via OPFS, exportZip helper
R15.6	COVERED	remoteImages.spec.ts 'Revoke (Settings › Privacy) removes the origin...'
R15.7	PARTIAL	no-request cases covered (private-host, http); Diagnostics reasons not
R15.8	PARTIAL	switch-on strip covered; Diagnostics 'origin not allowed' not asserted
R15.9	PARTIAL	single request covered; Diagnostics 'failed to load' and #d9480f pixel not
R15.10	COVERED	remoteImages.spec.ts 'without CORS and with the switch on it shows, in two attempts'
R15.11	PARTIAL	LAN consent covered; Not now focus return and Privacy list not
R15.12	E2E	Catalog remote image warnings; remoteImages.spec.ts Catalog describe adjacent
R15.13	AGENT	stops real local server via browser tab; real-world cleanup
R16.1	COVERED	mcp/variants.test.ts 'a valid 9 is accepted by all three'
R16.2	COVERED	variants.test.ts 'invalid variants give the same errors'/'variants in an 8...'
R16.3	NODE	create_project and propose_changes on disk; mcp/write.test.ts style
R16.4	E2E	accept proposal in app via proposalFixture.ts; disk via OPFS
R16.5	COVERED	variants.test.ts 'annotation code is the resolved one'; material3Compose.test.ts
R16.6	NODE	get_annotation/get_marking resolved symbol; extend variants.test.ts
R16.7	COVERED	variants.test.ts 'by the base symbol, only the base; by a case symbol'
R16.8	NODE	get_specialization raw variants in variants.test.ts style
R16.9	E2E	Definition row tooltip; codeDefinitions.spec.ts pattern
R16.10	E2E	Open library folder via picker stub; CatalogView.test.tsx covers table in jsdom only
R16.11	NODE	validate_library on fixture copy; model/librarySlots.test.ts, mcp/codeSlots.test.ts adjacent
R16.12	PARTIAL	get_code_hints slots covered (codeSlots.test.ts); app accept step E2E
R17.1	COVERED	examples/material3ComposeZip.test.ts content equals folder and valid
R17.2	NODE	create_project response and disk
R17.3	E2E	applyPackageZip helper in helpers.ts; SpecsDialog.test.tsx adjacent
R17.4	NODE	propose_changes batch; mcp/material3Compose.test.ts harness
R17.5	PARTIAL	accept in app E2E; components drawn with Material 3 judged by eye
R17.6	COVERED	material3Compose.test.ts 'get_code_hints returns the screen tree with the right composables'
R17.7	COVERED	material3Compose.test.ts 'outlined Button resolves to OutlinedButton'
R17.8	COVERED	material3Compose.test.ts 'find_by_code finds the outlined button by the variant symbol'
R17.9	E2E	Definition tooltip (codeDefinitions.spec.ts) and Catalog variants table
R17.10	PARTIAL	MCP update_project Node; app review accept E2E
R17.11	NODE	render_container light/dark pixel at (286,728)
R17.12	NODE	render_marking icon vs placeholder pixel checks
R17.13	NODE	plan_changes component-overflow and height 84
R17.14	NODE	propose ten states; sizes via mcp harness
R17.15	NODE	render pairs light/dark pixel comparison
R17.16	NODE	focus ring render pixel probes
R17.17	NODE	label centering by capital in render PNG
R17.18	NODE	pickers container proposal
R17.19	NODE	slider/calendar PNG measurements
R17.20	NODE	pointer 10:37 pixel probes
R17.21	E2E	canvas crop and pixel probe; drawingFidelityParity.spec.ts and png.ts pattern
R17.22	NODE	Faithful propose; anchorTableSize.test.ts adjacent
R17.23	NODE	render_marking PNGs light/dark
R17.24	NODE	pixel probes on tf PNGs
R17.25	NODE	pixel probes shadows
R17.26	NODE	pixel probes disabled switch
R17.27	NODE	pixel probes time-picker
R17.28	NODE	pixel probes date-picker today
R17.29	NODE	inherited text color pixel probes
R17.30	E2E	app canvas crop pixel probe
R17.31	NODE	anchorTableSize.test.ts alert-dialog R17.31 only partly; Lines piece propose
R17.32	COVERED	mcp/material3Mc6Raster.test.ts snackbar 48/68/81
R17.33	COVERED	material3Mc6Raster.test.ts alert-dialog buttons on two lines
R17.34	PARTIAL	numbers in model/material3Mc6.test.ts 'step R17.34'; app Details and PNG not
R17.35	NODE	Layout piece propose and sizes
R17.36	PARTIAL	get_marking/render Node; app Details reading E2E
R17.37	PARTIAL	grids numbers Node; app Details reading E2E
R17.38	NODE	segmented-button width by widest
R17.39	NODE	density 3 render equals 1x zoom 3
R17.40	NODE	plan_changes component-overflow and container-density
R17.41	NODE	centered-hero carousel PNG
R17.42	E2E	app canvas crop proportion probe
R17.43	PARTIAL	MCP strips Node; app proportion E2E
R17.44	NODE	button S5 shape/colors render
R17.45	NODE	divider color render
R17.46	NODE	top-app-bar subtitle render
R17.47	PARTIAL	PNG contrast Node; app proportion E2E
R17.48	NODE	plan_changes and propose anchors; mcp/anchor.test.ts adjacent
R17.49	E2E	accept in app, jq on disk via OPFS
R17.50	NODE	tooltip caret PNG probes
R17.51	NODE	badge PNG probes
R17.52	NODE	render_container and get_code_hints anchors
R17.53	PARTIAL	rtl propose Node; accept in app E2E
R17.54	NODE	render_container direction ltr/rtl; mcp/directionRender.test.ts adjacent
R17.55	NODE	scripts/testing/slots.mjs propose; tooling/slotsGenerator.test.ts covers generator only
R17.56	E2E	accept in app, Tree shows 12 roots
R17.57	NODE	24 render_marking calls; generator tested
R17.58	NODE	byte-for-byte render equality; mcp/accessibilityVariants.test.ts adjacent
R17.59	PARTIAL	get_code_hints Node; Details and Notices window E2E
R17.60	NODE	variants case inheritance; mcp/codeSlots.test.ts adjacent
R18.1	COVERED	mcp/notices.test.ts 'accepts notices in v10'
R18.2	COVERED	notices.test.ts 'refuses notices in v9 with the exact path'
R18.3	NODE	propose with notices; notices.test.ts 'proposal stays written' adjacent
R18.4	E2E	avisosFixture.ts (detailsHeader.spec.ts) review change popover
R18.5	COVERED	mcp/codeNotices.test.ts notices of type, fields and columns by severity
R18.6	E2E	type picker badges; avisosFixture.ts
R18.7	E2E	Details without notice block
R18.8	E2E	Open library via picker stub; Catalog badges
R18.9	E2E	Notices window shortcut; noticesNarrow.spec.ts pattern
R18.10	E2E	no filter controls count 0
R18.11	E2E	status bar and tab count
R18.12	COVERED	notices.test.ts plan/propose notices key and untouched batch
R18.13	PARTIAL	update notices Node (libraryUpdate.test.ts); picker/Catalog UI E2E
R18.14	PARTIAL	pending notices counted in model/material3ComposeSignatures.test.ts; app view E2E
R19.1	NODE	validate_specialization v11; model spec validation tests
R19.2	NODE	only allowed with formatVersion 11 at nine paths
R19.3	NODE	six validate_specialization error calls
R19.3a	NODE	more validate_specialization error calls
R19.4	NODE	roles errors validation
R19.5	NODE	create_project and propose; mcp/roles.test.ts harness
R19.5a	NODE	propose summary and issues.new
R19.6	E2E	accept in app, Incomplete window
R19.7	E2E	type picker search/groups
R19.8	E2E	layer without groups no headings
R19.9	E2E	Linked row; components/AnnotationEditor.test.tsx jsdom only
R19.10	E2E	Link to dialog owner without roles
R19.11	E2E	link by role, Undo/Redo
R19.12	E2E	owner step with and without roles
R19.13	E2E	role Select and pending item
R19.14	E2E	changing owner clears role
R19.15	E2E	List window annotation column
R19.16	NODE	mcp/roles.test.ts 'proposed and applied batch writes the parentRole'
R19.16a	E2E	review change marker and apply
R19.17	COVERED	roles.test.ts 'get_annotation of the child shows the parentRole'
R19.18	COVERED	roles.test.ts unknown-role and role-without-owner
R19.19	COVERED	roles.test.ts valid role, absent role, null clears
R19.20	COVERED	roleMigrations.test.ts 'a role break with no step is refused'
R19.20b	COVERED	roleMigrations.test.ts 'remove-role with clear: report'
R19.20a	E2E	Update version dialog refusal; SpecsDialog.test.tsx jsdom only
R19.20c	E2E	Update with clear in app, List before/after
R19.21	NODE	roles-required refusal; roleMigrations.test.ts adjacent
R19.21a	E2E	Update with unlink in app
R19.22	NODE	create_project and propose juntar
R19.22a	E2E	accept in app
R19.23	COVERED	roleMigrations.test.ts 'rename-role: counts the child and nothing is lost'
R19.23a	E2E	apply merge in app, Incomplete window
R19.24	COVERED	roleMigrations.test.ts 'set-role: the step with childType'
R19.24a	E2E	pending item and cards in app
R19.25	COVERED	roleMigrations.test.ts 'a role step in a v11 gives only allowed with formatVersion 12'
R19.26	NODE	formatVersion 13/12 same-layer validation
R19.27	COVERED	mcp/sameLayerChain.test.ts 'the guide batch ... writes the chain'
R19.27a	E2E	apply in app, Linked row
R19.27b	E2E	Linked to and Link to in same layer; SameLayerLink.test.tsx jsdom only
R19.28	COVERED	sameLayerChain.test.ts 'a cycle in the batch fails with invalid-annotation-parent'
R19.29	NODE	get_code_hints chain
R19.30	NODE	copy-field validation
R19.31	NODE	copy-field refused before formatVersion 19
R19.32	NODE	create_project and propose
R19.33	NODE	plan_library_update copy-field; libraryUpdate.test.ts adjacent
R19.34	E2E	update in app, values on disk, Undo
R19.35	COVERED	libraryUpdate.test.ts 'update_specialization with a copy-field step goes in a proposal'
R19.36	NODE	remove/rename-field leave no empty key; libraryUpdate.test.ts #3160 adjacent
R20.1	NODE	shell builds git clone and package; no real remote
R20.2	COVERED	docExternal.test.ts 'validates the file and returns the PD1 errors'
R20.3	NODE	validate_specialization refusals at paths
R20.3a	NODE	more doc path refusals
R20.4	COVERED	docExternal.test.ts 'summary.docs counts the package documents'
R20.5	COVERED	docExternal.test.ts docClones warnings and 'a clone outside the roots is refused'
R20.6	E2E	Open library via picker stub; components/catalog/ExternalDoc.test.tsx jsdom
R20.7	E2E	Document section link href/target/rel
R20.8	E2E	Connect folder via picker stub, file found
R20.9	E2E	page.reload, folder handle stays in IndexedDB
R20.10	E2E	missing file and Change folder
R20.11	AGENT	browser folder permission re-prompt after real Chrome restart
R20.12	E2E	addInitScript removes showDirectoryPicker
R20.12a	E2E	Popover and Badge without picker
R20.13	NODE	create_project and propose
R20.14	E2E	accept in app, project Catalog
R20.15	E2E	Settings Repositories section
R20.15a	E2E	Local path edit and Enter
R20.16	COVERED	roles.test.ts 'project summary lists the docRepos with the localPath'
R20.16a	COVERED	docExternal.test.ts get_component with and without clone
R20.17	COVERED	libraryUpdate.test.ts 'version that did not grow'
R20.18	COVERED	roles.test.ts 'plan counts the docRepos change, applied proposal writes the localPath'
R20.18a	PARTIAL	apply in app E2E; get_project readback Node
R20.19	NODE	shell writes package with library documents
R20.20	COVERED	mcp/libraryDocument.test.ts by package path, unknown id
R20.21	NODE	project without clone; libraryDocument.test.ts adjacent
R20.22	PARTIAL	set_doc_repo propose Node; app review E2E
R21.1	PARTIAL	logic covered (tooling/workspaceSetup.test.ts) with fake release; real release assets not
R21.2	PARTIAL	migration covered with fake release; real tag download not
R21.3	PARTIAL	workspaceSetup.test.ts 'replaces setup.sh, warns and runs again once only'; real tag not
R21.4	PARTIAL	workspaceSetup.test.ts 'running again with nothing new changes no file'; real tag not
R21.5	PARTIAL	workspaceSetup.test.ts '.claude/skills as a copy is copied again'; real tag not
R21.6	PARTIAL	workspaceSetup.test.ts '--no-self-update does not replace'; real tag not
R21.7	PARTIAL	workspaceSetup.test.ts 'mismatching sha256 changes nothing'; real tag not
R21.8	NODE	workspace server list_projects over stdio; mcp/rootsCall.test.ts adjacent
R21.9	COVERED	workspaceSetup.test.ts '504 on the direct download and 200 on the API'
R21.10	COVERED	workspaceSetup.test.ts 'does not include mapping-mcp.js (HTTP 404)'
R21.11	COVERED	workspaceSetup.test.ts '504 on both paths: error with the HTTP code'
R22.1	E2E	open folder, data-pins attrs; comments.spec.ts helpers
R22.2	E2E	no identity, Conversations row
R22.3	E2E	identity form and grep on disk via OPFS
R22.4	E2E	Comments window filters; components/CommentsWindow.test.tsx jsdom
R22.5	E2E	pins toggle data-pins
R22.6	E2E	Comment tool loose point
R22.6a	E2E	Comment on marking
R22.7	E2E	composer bold, replies
R22.8	NODE	list_threads three filters; mcp/threads.test.ts
R22.9	NODE	open_thread anchored to field; threads.test.ts
R22.10	PARTIAL	post_message stale-thread Node; app reply E2E
R22.11	PARTIAL	propose_changes thread link Node (threadsPropose.test.ts); card in app E2E
R22.12	E2E	conversationReview.spec.ts covers card Review and Exit; pins counts not
R22.13	E2E	Resolve/Reopen in Conversation window
R22.14	E2E	chip typing partly in comments.spec.ts; list contents, paste, disk not
R22.15	E2E	chip live partly in comments.spec.ts; orphan conversation and disk not
R22.16	E2E	cite conversation subject via @
R22.17	E2E	exportZip helper, unzip listing
R22.18	E2E	row delete menu; CommentsWindow.test.tsx jsdom
R22.19	E2E	Delete conversations dialog and disk listing
R22.20	E2E	open exported zip, reply on device
R22.21	E2E	external append to comment file picked up by app
R22.22	COVERED	mcp/threadsWait.test.ts 'at the deadline with nothing new returns { changed: false }'
R22.23	PARTIAL	comments.spec.ts no-identity focus test covers (1)-(3); step (4) not
R22.24	E2E	Ctrl+, from text field focus, CDP
R23.1	E2E	open v15 folder, picker button, data attrs
R23.2	E2E	first write and backup on disk
R23.3	E2E	picker list
R23.4	E2E	New perspective; perspectives.spec.ts covers flow loosely
R23.4b	E2E	backdrop drag via mouse events
R23.5	E2E	move root inside perspective; perspectives.spec.ts adjacent
R23.6	E2E	empty perspective
R23.7	E2E	Send to perspective menu; perspectives.spec.ts adjacent
R23.8	E2E	inside Analytics, Linked by arrow
R23.8b	E2E	empty page notice
R23.9	E2E	Remove from perspective
R23.10	E2E	create screens inside perspective; canvas/arrivals.test.ts adjacent
R23.11	E2E	arrival marks in Full
R23.11b	E2E	reload keeps arrivals
R23.12	AGENT	visual pass screenshots, judgment
R23.13	AGENT	visual pass 900x720 screenshots, judgment
R23.14	E2E	Dismiss marks
R23.15	E2E	no layer control in Details
R23.15b	E2E	lists count every layer
R23.16	E2E	Only me stored in IndexedDB
R23.17	E2E	reload and Only me persistence
R23.18	E2E	Only me to Everyone
R23.19	E2E	Everyone to Only me
R23.20	E2E	Full only restrictions
R23.21	PARTIAL	propose Node; review opens Full E2E
R23.22	E2E	delete perspective; perspectives.spec.ts adjacent
R23.23	E2E	Undo after delete
R23.24	COVERED	mcp/perspectives.test.ts get_perspective by name/id and read-only
R24.1	NODE	validate_specialization fora-demo
R24.2	NODE	only allowed with formatVersion 14
R24.3	NODE	create_project and guide batch propose
R24.4	E2E	accept in app
R24.5	PARTIAL	data-images/arrows E2E; layout capture judged by eye
R24.6	E2E	event Details and plugins table
R24.7	E2E	Referenced by row; refAnnotation.spec.ts checks layout only
R24.8	E2E	cell picker in Table window
R24.9	E2E	filter targets tabs
R24.10	NODE	get_annotation and get_marking read-back
R24.11	NODE	get_code_hints linked targets
R24.12	E2E	delete target, broken reference, Incomplete
R24.13	E2E	Undo restores target
R24.14	AGENT	visual pass 1280x720, judgment
R24.15	AGENT	visual pass 900x720, judgment
```

#### Range 3: R25 to R32

```tsv
R25.1	COVERED	tooling/fielWarnings.test.ts m3-fiel: no error or warning
R25.2	NODE	fiel.mjs v3 plus validate_library in Node (fielArgs.test.ts only args)
R25.3	E2E	r25Sequence.spec.ts R25.3 partly; add package window and Catalog line checks
R25.4	E2E	r25Sequence.spec.ts R25.4-12 checks rects; add pixel ratio probes via png.ts
R25.5	E2E	r25Sequence.spec.ts R25.4-12 checks rects; add pixel ratio probes via png.ts
R25.6	E2E	r25Sequence.spec.ts R25.4-12 checks rects; add pixel ratio probes via png.ts
R25.7	E2E	r25Sequence.spec.ts R25.4-12 checks rects; add pixel ratio probes via png.ts
R25.8	E2E	r25Sequence.spec.ts R25.4-12 checks rects; add pixel ratio probes via png.ts
R25.9	E2E	r25Sequence.spec.ts R25.4-12 checks rects; add pixel ratio probes via png.ts
R25.10	E2E	r25Sequence.spec.ts R25.4-12 checks rects; add pixel ratio probes via png.ts
R25.11	E2E	r25Sequence.spec.ts R25.4-12 checks rects; add pixel ratio probes via png.ts
R25.12	E2E	r25Sequence.spec.ts R25.4-12 checks rects; add pixel ratio probes via png.ts
R25.13	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.14	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.15	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.16	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.17	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.18	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.19	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.20	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.21	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.22	COVERED	tooling/testingGuideR25.test.ts m3-tokens valid, 50 types
R25.23	COVERED	tooling/testingGuideR25.test.ts m3-tokens-error exactly two errors
R25.24	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read; fonts differ by system
R25.25	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read; fonts differ by system
R25.26	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read; fonts differ by system
R25.27	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read; fonts differ by system
R25.28	E2E	Settings/Details drawing mode via UI, OPFS mapping.json read, png.ts probes
R25.29	E2E	Settings/Details drawing mode via UI, OPFS mapping.json read, png.ts probes
R25.30	E2E	Settings/Details drawing mode via UI, OPFS mapping.json read, png.ts probes
R25.31	E2E	Settings/Details drawing mode via UI, OPFS mapping.json read, png.ts probes
R25.32	E2E	Settings/Details drawing mode via UI, OPFS mapping.json read, png.ts probes
R25.33	E2E	Settings/Details drawing mode via UI, OPFS mapping.json read, png.ts probes
R25.34	E2E	Settings/Details drawing mode via UI, OPFS mapping.json read, png.ts probes
R25.35	NODE	mcp/drawingMode.test.ts update_project and get_project drawingMode
R25.36	E2E	proposalFixture.ts review and apply in app (proposals.spec.ts pattern)
R25.37	COVERED	mcp/libraryIcons.test.ts approves the test package, summarizes icons
R25.38	COVERED	mcp/libraryIcons.test.ts refuses a literal name outside the set
R25.39	NODE	libraryIcons.test.ts covers wrong icons file; v14 case not verified
R25.40	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.41	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.42	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.43	COVERED	tooling/testingGuideR25.test.ts m3-tela, m3-tela-v3, m3-tela-st
R25.44	COVERED	tooling/testingGuideR25.test.ts m3-tela, m3-tela-v3, m3-tela-st
R25.45	NODE	mcp create_project plus plan_changes; ignoredSizeDivider.test.ts only close
R25.46	E2E	app at 26% and 381% zoom, png.ts size probe; Details read-only fields
R25.47	E2E	app at 26% and 381% zoom, png.ts size probe; Details read-only fields
R25.48	E2E	app at 26% and 381% zoom, png.ts size probe; Details read-only fields
R25.49	NODE	build library then validate_library in Node
R25.50	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.51	NODE	mcp render_marking/render_container PNG probes (mcp/render*.test.ts style)
R25.52	NODE	mcp render_marking/render_container PNG probes (mcp/render*.test.ts style)
R25.53	NODE	mcp render_marking/render_container PNG probes (mcp/render*.test.ts style)
R25.54	NODE	plan_changes/propose_changes/operationsFile; operationsFileLimit.test.ts partial
R25.55	NODE	plan_changes/propose_changes/operationsFile; operationsFileLimit.test.ts partial
R25.56	NODE	plan_changes/propose_changes/operationsFile; operationsFileLimit.test.ts partial
R25.57	NODE	plan_changes/propose_changes/operationsFile; operationsFileLimit.test.ts partial
R25.58	NODE	measuredLibrary.test.ts validates; previous-version kind refusal not verified
R25.59	E2E	Playwright page.evaluate of guide snippet on local HTML, no native dialog
R25.60	NODE	node script rewriting JSON file, then plain assertion
R25.61	NODE	mcp/importMeasured.test.ts creates markings via import_measured proposal
R25.62	E2E	proposalFixture.ts review and apply, read OPFS mapping.json
R25.63	NODE	importMeasured.test.ts offset/scale and membership by geometry; exact rects unverified
R25.64	E2E	canvas pixel probes via png.ts at Fit all zoom
R25.65	NODE	mcp/importMeasured.test.ts requires tree or file, outside-roots, drawing proof
R25.66	NODE	mcp/importMeasured.test.ts requires tree or file, outside-roots, drawing proof
R25.67	NODE	cap-middle library build and MCP PNG probes (capMiddleRaster tests nearby)
R25.68	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.69	NODE	cap-middle library build and MCP PNG probes (capMiddleRaster tests nearby)
R25.70	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.71	COVERED	tooling/fielWarnings.test.ts m3-fx valid, no warnings
R25.72	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.73	NODE	mcp/sceneRasterFx4.test.ts style raster probes; exact points unverified
R25.74	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.75	COVERED	mcp/rotScript.test.ts rot.mjs library valid
R25.76	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.77	COVERED	mcp/rotScript.test.ts bar half width, rectangle rotates
R25.78	E2E	rotation.spec.ts mounts Konva only; real app crop needs r25Sequence pattern
R25.79	COVERED	mcp/sombrasScript.test.ts builds sombras library, valid, v3 errors
R25.80	E2E	app crop; sombrasScript.test.ts R25.82 simulates scale only in Node
R25.81	COVERED	mcp/sombrasScript.test.ts ring, ambient shadow and gap probes
R25.82	E2E	app crop; sombrasScript.test.ts R25.82 simulates scale only in Node
R25.83	COVERED	mcp/herdadaScript.test.ts valid library, v3 errors
R25.84	COVERED	e2e/herdadaApp.spec.ts R25.84 to R25.86
R25.85	COVERED	mcp/herdadaScript.test.ts render_container colors and propose ink
R25.86	COVERED	e2e/herdadaApp.spec.ts disk stores no drawing, child turns red
R25.87	COVERED	mcp/justificadoScript.test.ts built library valid, v3 refuses
R25.88	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.89	COVERED	mcp/justificadoScript.test.ts justified paragraph and opaque veil scene
R25.90	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.91	E2E	app crop probes; Catalog Palette add, png.ts
R25.92	NODE	material3CapMiddleRaster / render_container raster probes in Node
R25.93	E2E	app crop probes; Catalog Palette add, png.ts
R25.94	NODE	material3CapMiddleRaster / render_container raster probes in Node
R25.95	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.96	PARTIAL	fielWarnings.test.ts top-app-bar covers MCP heights; app comparison needs E2E
R25.97	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.97a	NODE	mcp/fitMarking.test.ts, arrangeMarking.test.ts plan_changes fit_marking
R25.98	PARTIAL	fielWarnings.test.ts flow-row covers MCP boxes; app within 1 unit needs E2E
R25.99	NODE	library Setup build, validate_library and render_container raster probes in Node
R25.100	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.101	NODE	library Setup build, validate_library and render_container raster probes in Node
R25.102	E2E	app crop probes after Shift+2 zoom, png.ts
R25.103	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.104	NODE	library Setup build, validate_library and render_container raster probes in Node
R25.105	E2E	app crop probes after Shift+2 zoom, png.ts
R25.106	NODE	library Setup build, validate_library and render_container raster probes in Node
R25.106a	NODE	library Setup build, validate_library and render_container raster probes in Node
R25.107	NODE	library Setup build, validate_library and render_container raster probes in Node
R25.108	NODE	library Setup build, validate_library and render_container raster probes in Node
R25.109	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.110	NODE	library Setup build, validate_library and render_container raster probes in Node
R25.111	NODE	library Setup build, validate_library and render_container raster probes in Node
R25.112	NODE	library Setup build, validate_library and render_container raster probes in Node
R25.113	NODE	library Setup build, validate_library and render_container raster probes in Node
R25.114	E2E	app crop probes after Shift+2 zoom, png.ts
R25.115	NODE	library Setup build, validate_library and render_container raster probes in Node
R25.116	NODE	library Setup build, validate_library and render_container raster probes in Node
R25.117	NODE	library Setup build, validate_library and render_container raster probes in Node
R25.118	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.119	NODE	library Setup build, validate_library and render_container raster probes in Node
R25.120	E2E	app crop probes after Shift+2 zoom, png.ts
R25.121	COVERED	mcp/componentLet.test.ts validate_library and get_component with let
R25.122	COVERED	mcp/componentLet.test.ts it.each variable errors and v3
R25.123	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R25.124	NODE	componentLet.test.ts render_marking $index probes; exact points unverified
R25.125	E2E	app crop probes after Shift+2 zoom, png.ts
R25.126	NODE	anchor library via node -e, validate_library, render_container probes
R25.127	NODE	anchor library via node -e, validate_library, render_container probes
R25.128	NODE	anchor library via node -e, validate_library, render_container probes
R25.129	E2E	app crop probes of four tooltip sides, png.ts
R25.130	NODE	anchor library via node -e, validate_library, render_container probes
R25.131	COVERED	mcp/componentHugFill.test.ts m3-hug and m3-hug2 valid
R25.132	E2E	app typed labels, saved rect widths and undo; OPFS read
R25.132a	E2E	app typed labels, saved rect widths and undo; OPFS read
R25.133	COVERED	mcp/componentHugFill.test.ts creation without rect and fit_marking
R25.134	NODE	componentHugFill.test.ts render_container frame width; label ink probe unverified
R25.135	PARTIAL	componentHugFill.test.ts two-label plan covered; app typed widths need E2E
R26.1	NODE	signature CLI/MCP tool in Node; related tests exist but not identical
R26.2	COVERED	mcp/planSignatureImport.test.ts Compose sheet, rewrite, changed sheet, SwiftUI/Figma
R26.3	COVERED	mcp/planSignatureImport.test.ts Compose sheet, rewrite, changed sheet, SwiftUI/Figma
R26.4	COVERED	mcp/planSignatureImport.test.ts Compose sheet, rewrite, changed sheet, SwiftUI/Figma
R26.5	COVERED	mcp/planSignatureImport.test.ts Compose sheet, rewrite, changed sheet, SwiftUI/Figma
R26.6	NODE	signature CLI/MCP tool in Node; related tests exist but not identical
R26.7	COVERED	mcp/planSignatureImport.test.ts Compose sheet, rewrite, changed sheet, SwiftUI/Figma
R26.8	NODE	signature CLI/MCP tool in Node; related tests exist but not identical
R26.9	COVERED	tests/signature/cli.test.ts and kotlinReal.test.ts byte-exact, determinism, overload
R26.10	NODE	signature CLI/MCP tool in Node; related tests exist but not identical
R26.11	COVERED	tests/signature/cli.test.ts and kotlinReal.test.ts byte-exact, determinism, overload
R26.12	NODE	signature CLI/MCP tool in Node; related tests exist but not identical
R26.13	NODE	signature CLI/MCP tool in Node; related tests exist but not identical
R26.14	NODE	signature CLI/MCP tool in Node; related tests exist but not identical
R26.15	NODE	signature CLI/MCP tool in Node; related tests exist but not identical
R26.16	NODE	signature CLI/MCP tool in Node; related tests exist but not identical
R26.17	NODE	signature CLI/MCP tool in Node; related tests exist but not identical
R26.18	NODE	signature CLI/MCP tool in Node; related tests exist but not identical
R26.19	NODE	signature CLI/MCP tool in Node; related tests exist but not identical
R26.20	COVERED	planSignatureImport.test.ts ignore next to the design sheet (#1926)
R26.21	NODE	signature CLI/MCP tool in Node; related tests exist but not identical
R27.1	NODE	validate_library on rtl library built by node -e
R27.2	NODE	validate_library on rtl library built by node -e
R27.3	NODE	validate_library on rtl library built by node -e
R27.4	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R27.5	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R27.6	NODE	mcp/directionRender.test.ts, directionRaster.test.ts rtl row, mirror, ltr subtree
R27.7	NODE	mcp/directionRender.test.ts, directionRaster.test.ts rtl row, mirror, ltr subtree
R27.8	NODE	mcp/directionRender.test.ts, directionRaster.test.ts rtl row, mirror, ltr subtree
R27.9	E2E	directionParity.spec.ts mounts Konva only; app crop needs r25Sequence pattern
R27.10	NODE	mcp reads leave mapping.json byte-equal; direction.test.ts nearby
R27.11	PARTIAL	MCP part NODE; app Direction list and review need E2E
R27.12	PARTIAL	MCP part NODE; app Direction list and review need E2E
R28.1	NODE	validate_library/create_project of slots fixtures in Node (slotViews tests nearby)
R28.2	NODE	validate_library/create_project of slots fixtures in Node (slotViews tests nearby)
R28.3	NODE	validate_library/create_project of slots fixtures in Node (slotViews tests nearby)
R28.4	NODE	validate_library/create_project of slots fixtures in Node (slotViews tests nearby)
R28.5	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read
R28.6	PARTIAL	MCP proposal NODE; app review and Tree check need E2E
R28.7	NODE	render_container probes of slots; hiddenSlotRender/slotsWorkspace style
R28.8	PARTIAL	MCP proposal NODE; app review and Tree check need E2E
R28.9	PARTIAL	MCP proposal NODE; app review and Tree check need E2E
R28.10	E2E	app Incomplete/Details/crop checks on applied proposal
R28.11	NODE	mcp/slotCreate.test.ts slot-not-accepted, first slot with room
R28.12	PARTIAL	MCP proposal NODE; app review and Tree check need E2E
R28.13	E2E	app Incomplete/Details/crop checks on applied proposal
R28.14	NODE	mcp/slotCreate.test.ts slot-not-accepted, first slot with room
R28.15	NODE	validate_library/create_project of slots fixtures in Node (slotViews tests nearby)
R28.16	NODE	validate_library/create_project of slots fixtures in Node (slotViews tests nearby)
R28.17	COVERED	mcp/slotViews.test.ts get_marking slots, children refs, get_component
R28.18	COVERED	mcp/codeSlots.test.ts get_code_hints slot arguments in template order
R28.19	E2E	app Incomplete/Details/crop checks on applied proposal
R29.1	E2E	accessibilityFixture.ts (noticesNarrow.spec.ts) pattern: Notices, Details, Incomplete
R29.2	E2E	accessibilityFixture.ts (noticesNarrow.spec.ts) pattern: Notices, Details, Incomplete
R29.3	E2E	accessibilityFixture.ts (noticesNarrow.spec.ts) pattern: Notices, Details, Incomplete
R29.4	E2E	accessibilityFixture.ts (noticesNarrow.spec.ts) pattern: Notices, Details, Incomplete
R29.5	E2E	accessibilityFixture.ts (noticesNarrow.spec.ts) pattern: Notices, Details, Incomplete
R29.6	PARTIAL	set size and screenshot automatable; reading the Notices crop needs eyes
R29.7	COVERED	mcp/a11yRead.test.ts get_marking audit with size, min, minPx, density
R29.8	COVERED	mcp/a11yPlan.test.ts touch-target-small in plan_changes warnings
R29.9	NODE	mcp/specValidation.test.ts exact-path errors; accessibility role case unverified
R29.10	E2E	accessibilityFixture.ts (noticesNarrow.spec.ts) pattern: Notices, Details, Incomplete
R29.11	E2E	accessibilityFixture.ts (noticesNarrow.spec.ts) pattern: Notices, Details, Incomplete
R29.12	E2E	accessibilityFixture.ts (noticesNarrow.spec.ts) pattern: Notices, Details, Incomplete
R29.13	NODE	validate_library of accessibility-code copy in Node
R29.14	COVERED	mcp/accessibilityVariants.test.ts and a11yCode.test.ts per-case role
R30.1	E2E	no pages e2e today; store/page*.test.ts and ManagePagesDialog.test.tsx are unit only
R30.2	E2E	no pages e2e today; store/page*.test.ts and ManagePagesDialog.test.tsx are unit only
R30.3	E2E	no pages e2e today; store/page*.test.ts and ManagePagesDialog.test.tsx are unit only
R30.4	E2E	no pages e2e today; store/page*.test.ts and ManagePagesDialog.test.tsx are unit only
R30.5	E2E	no pages e2e today; store/page*.test.ts and ManagePagesDialog.test.tsx are unit only
R30.6	E2E	no pages e2e today; store/page*.test.ts and ManagePagesDialog.test.tsx are unit only
R30.7	E2E	no pages e2e today; store/page*.test.ts and ManagePagesDialog.test.tsx are unit only
R30.8	E2E	no pages e2e today; store/page*.test.ts and ManagePagesDialog.test.tsx are unit only
R30.9	E2E	no pages e2e today; store/page*.test.ts and ManagePagesDialog.test.tsx are unit only
R30.10	E2E	no pages e2e today; store/page*.test.ts and ManagePagesDialog.test.tsx are unit only
R30.11	E2E	no pages e2e today; store/page*.test.ts and ManagePagesDialog.test.tsx are unit only
R30.12	E2E	no pages e2e today; store/page*.test.ts and ManagePagesDialog.test.tsx are unit only
R30.13	NODE	mcp/pagesRead.test.ts get_project/list_markings page; snap unchanged
R30.14	NODE	propose_changes pages; pagesWrite.test.ts, proposalPages.test.ts nearby
R30.15	E2E	proposalFixture.ts review across two pages, perspective switch
R30.16	E2E	no pages e2e today; store/page*.test.ts and ManagePagesDialog.test.tsx are unit only
R30.17	NODE	propose_changes pages; pagesWrite.test.ts, proposalPages.test.ts nearby
R30.18	E2E	no pages e2e today; store/page*.test.ts and ManagePagesDialog.test.tsx are unit only
R30.19	E2E	no pages e2e today; store/page*.test.ts and ManagePagesDialog.test.tsx are unit only
R30.20	E2E	no pages e2e today; store/page*.test.ts and ManagePagesDialog.test.tsx are unit only
R30.21	AGENT	visual pass at 1280x720 and 900x720: clipping and overlap judgment
R30.22	AGENT	visual pass at 1280x720 and 900x720: clipping and overlap judgment
R30.23	PARTIAL	MCP proposal NODE; app move refusal and review page opening need E2E
R30.24	E2E	no pages e2e today; store/page*.test.ts and ManagePagesDialog.test.tsx are unit only
R30.25	PARTIAL	MCP proposal NODE; app move refusal and review page opening need E2E
R31.1	COVERED	examples/namedValuesLibrary.test.ts validates with no error or warning
R31.2	NODE	mcp validate/get_project/render with drawingMode maps; namedValues model tests nearby
R31.3	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read; Settings and Details lists
R31.4	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read; Settings and Details lists
R31.5	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read; Settings and Details lists
R31.6	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read; Settings and Details lists
R31.7	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read; Settings and Details lists
R31.8	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read; Settings and Details lists
R31.9	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read; Settings and Details lists
R31.10	NODE	mcp validate/get_project/render with drawingMode maps; namedValues model tests nearby
R31.11	NODE	mcp validate/get_project/render with drawingMode maps; namedValues model tests nearby
R31.12	NODE	mcp validate/get_project/render with drawingMode maps; namedValues model tests nearby
R31.13	PARTIAL	MCP proposal NODE; app review, canvas probes need E2E
R31.14	NODE	mcp validate/get_project/render with drawingMode maps; namedValues model tests nearby
R31.15	PARTIAL	MCP proposal NODE; app review, canvas probes need E2E
R31.16	PARTIAL	MCP proposal NODE; app review, canvas probes need E2E
R31.17	NODE	mcp validate/get_project/render with drawingMode maps; namedValues model tests nearby
R31.18	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read; Settings and Details lists
R31.19	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read; Settings and Details lists
R31.20	E2E	r25Sequence.spec.ts pattern: stubbed OPFS picker, zip apply, png.ts pixel read; Settings and Details lists
R32.1	COVERED	examples/dataModelLibrary.test.ts and sduiBackendLibrary.test.ts validate_library
R32.2	NODE	pluginRunner.test.ts, formatExampleParity.test.ts; exact error paths unverified
R32.3	NODE	pluginRunner.test.ts, formatExampleParity.test.ts; exact error paths unverified
R32.4	NODE	pluginRunner.test.ts, formatExampleParity.test.ts; exact error paths unverified
R32.5	NODE	pluginRunner.test.ts, formatExampleParity.test.ts; exact error paths unverified
R32.6	NODE	pluginRunner.test.ts, formatExampleParity.test.ts; exact error paths unverified
R32.7	PARTIAL	MCP propose NODE; app review apply needs E2E
R32.8	NODE	dataModelLibrary.test.ts and formatPlugins.test.ts import_format plan, proposal
R32.9	COVERED	examples/dataModelLibrary.test.ts exports same text, CSV, edited copy updates
R32.10	COVERED	examples/dataModelLibrary.test.ts exports same text, CSV, edited copy updates
R32.11	COVERED	examples/dataModelLibrary.test.ts exports same text, CSV, edited copy updates
R32.12	NODE	formatPlugins.test.ts, sduiBackendLibrary.test.ts import/export/render in Node
R32.13	PARTIAL	MCP propose NODE; app review apply needs E2E
R32.14	NODE	formatPlugins.test.ts, sduiBackendLibrary.test.ts import/export/render in Node
R32.15	NODE	formatPlugins.test.ts, sduiBackendLibrary.test.ts import/export/render in Node
R32.16	NODE	formatPlugins.test.ts, sduiBackendLibrary.test.ts import/export/render in Node
R32.17	NODE	formatPlugins.test.ts, sduiBackendLibrary.test.ts import/export/render in Node
R32.18	E2E	open both projects, Diagnostics and Notices empty; e2e/formatPlugins.spec.ts nearby
R32.19	NODE	formatPlugins.test.ts, sduiBackendLibrary.test.ts import/export/render in Node
```

#### Range 4: R37 to R54

```tsv
R37.1	COVERED	tests/mcp/scratchRoot.test.ts 'shows scratch and missingScratch, and finds no project there'
R37.2	COVERED	scratchRoot.test.ts 'plan_changes reads a relative and an absolute path'; paths.test.ts
R37.3	COVERED	renderPreview.test.ts 'draws the container and the marking that the batch creates, writing nothing'
R37.4	NODE	render_marking with operations at zoom 2: only previewPackageImages touches it; extend renderTools.test.ts
R37.5	COVERED	renderPreview.test.ts 'draws the same bytes as the batch, from the final reference of the proposal'
R37.6	COVERED	renderPreview.test.ts 'applies the batch over the proposal: the drawing changes and proposal.json does not'
R37.7	COVERED	renderPreview.test.ts invalid-batch, unknown-alias; scratchRoot.test.ts outside-roots
R37.8	COVERED	renderPreview.test.ts 'a withdrawn proposal is not-open'
R37.9	COVERED	paths.test.ts 'a relative path through a root link into the scratch folder resolves like its absolute path'
R37.10	COVERED	scratchRoot.test.ts 'a scratch folder that overlaps a root is refused at startup' (exit 2, usage)
R37.11	COVERED	tests/mcp/planReserve.test.ts 'names the file that propose_changes writes, and the freed name returns'
R37.12	COVERED	paths.test.ts '`scratch/<file>` is the file in the scratch folder'; path-not-found
R37.13	COVERED	planReserve.test.ts 'other batches plan and propose normally while it is open'
R37.14	NODE	arrangeMarking.test.ts / batchLayoutParity.test.ts; assert created parent/container/membership
R37.15	COVERED	arrangeMarking.test.ts 'propose_changes, accept all and apply give the rectangles of the plan'
R37.16	COVERED	arrangeMarking.test.ts 'plan_changes is valid and summarizes the arrange; repeating says nothing changes'
R37.17	NODE	batchLayoutParity.test.ts / materializedLayout.test.ts; assert column rectangles with weighted child
R37.18	NODE	same family as R37.17; assert spread row coordinates
R37.19	NODE	same family as R37.17; assert aligned box child
R37.20	COVERED	arrangeMarking.test.ts 'render_container of the batch paints the chip at its arranged place'
R37.21	COVERED	arrangeMarking.test.ts 'an unknown alias and an unknown id are errors of the step'
R37.22	COVERED	operationsFileLimit.test.ts 'plan_changes plans 1,500 operations from a file, with the hint'
R37.23	COVERED	operationsFileLimit.test.ts 'two files joined in order plan as one batch; the second alone fails'
R37.24	COVERED	operationsFileLimit.test.ts '5,001 refused' and 'inline batch of 1,001 refused by the schema'
R37.25	COVERED	tests/mcp/previewFonts.test.ts (a) and (d) font present/missing warning
R37.26	COVERED	measureComponent.test.ts 'not-found for a specialization that is not applied'; invalid-arguments
R37.27	COVERED	renderRegion.test.ts 'clips a region partly outside, with a warning'; 'refuses a region that does not touch'
R37.28	COVERED	renderPreview.test.ts 'a batch that deletes and recreates names the alias and replace_container'
R37.29	COVERED	renderCompare.test.ts 'counts the different pixels, boxes them inside the component'
R37.30	COVERED	renderCompare.test.ts 'compares two operationsFile batches'; 'with compare.ref ... size changed'
R37.31	COVERED	tests/mcp/batchFonts.test.ts (a) and (b) fit with the package fonts
R37.32	COVERED	tests/mcp/previewPackageImages.test.ts 'a batch that applies the library draws logo.png'
R37.33	COVERED	previewPackageImages.test.ts 'the same through an open proposal'
R37.34	COVERED	planReserve.test.ts 'an operation that lands on a piece names the creation, never <id>~<n>'
R37.35	COVERED	planReserve.test.ts 'A moved away from B: its old spot is B again' (disk read)
R37.36	COVERED	paths.test.ts 'that both hold the file are ambiguous-path, with both absolute paths'
R37.37	COVERED	renderPreview.test.ts 'a ref and a proposal of different projects ... blames ref and names both'
R38.1	COVERED	tests/examples/compositionLibrary.test.ts 'validates without errors on the three levels'
R38.2	NODE	four broken copies via validate_library; no test names these errors found
R38.3	E2E	OPFS folder stub + applyPackageZip helper; read schemaVersion and specs/ from OPFS
R38.4	E2E	canvas pixel probes in app crop; MCP half is covered by compositionRender.test.ts
R38.5	PARTIAL	MCP PNG covered (mcp/compositionRender.test.ts); accept proposal in app needs proposalFixture e2e
R38.6	E2E	external write into OPFS + 'Project changed outside the app' reload; pixel probe
R38.7	COVERED	tests/e2e/anchorSection.spec.ts 'On the corner writes corner-end and Snap puts the center on the corner'
R38.8	E2E	re-snap on text growth plus single undo entry; extend anchorSection.spec.ts
R38.9	PARTIAL	create_marking anchor without rect, formatVersion 9: NODE; accept in app: E2E proposalFixture
R38.9b	NODE	get_code_hints corner-end; create_project and apply proposal in Node (tests/mcp helpers)
R38.10	E2E	rtl direction pin, Snap, two undos; extend anchorSection.spec.ts
R38.11	E2E	jq/grep on mapping.json: assert OPFS file at end of the flow
R38.12	E2E	schema 21 project in OPFS; status bar, strip and backups/ read via OPFS
R39.1	COVERED	tests/mcp/iconImport.test.ts 'returns the same response, written false, and leaves the file byte for byte'
R39.2	COVERED	iconImport.test.ts 'skips a name that exists with icon-exists; with replace'; drawingKeysLibrary.test.ts
R39.3	COVERED	iconImport.test.ts icons-not-declared (l.463) and library-in-project (l.545)
R39.4	NODE	fillRule in version 2 icons file; model/components/componentSchema.test.ts nearby, add validate_library case
R39.5	E2E	OPFS folder, apply package, palette adds, Details fields; read disk
R39.6	E2E	app crop probes; raster half in drawingKeysLibrary.test.ts
R39.7	E2E	app crop probes after Color change
R39.8	PARTIAL	measure_component NODE (measureComponent.test.ts); app Width after edit E2E
R39.9	E2E	app crop probes; parity in e2e/formatGapsParity.spec.ts does not assert these colors
R39.10	E2E	app crop gray probes; raster half in drawingKeysLibrary.test.ts 'disabled Flag draws gray'
R39.11	E2E	app crop probes; raster half in drawingKeysLibrary.test.ts 'Spinner draws an arc of 216 degrees'
R39.12	NODE	render_marking PNG probes; drawingKeysLibrary.test.ts raster tests cover most, add icon ones
R39.13	E2E	field changes redraw in app; crop probes
R39.14	E2E	reopen from Recent projects (IndexedDB), grep OPFS mapping.json
R39.15	COVERED	iconImport.test.ts 'drops the transparent rect: one path with fill true'
R39.16	COVERED	mcp/measureComponent.test.ts approximate true for Inter stack, false for library font
R39.17	COVERED	tests/mcp/iconImportPaint.test.ts 'adds the four good icons, skips brand and names the two refused files'
R39.18	COVERED	iconImportPaint.test.ts 'writes the two gradients and the clip'; validate_library valid
R39.19	PARTIAL	MCP raster covered (iconImportPaint.test.ts); app crop probes need e2e (libraryGapsParity.spec.ts nearby)
R39.20	COVERED	tests/mcp/iconImportInputs.test.ts svg from scratch folder, never written there
R39.21	COVERED	iconImportInputs.test.ts ignoreFilters warning 'dropped in SVG: g filter'
R40.1	COVERED	tests/tooling/workspaceSetup.test.ts 'new workspace: installs it in .agents/skills/ and links .claude/skills/'
R40.2	NODE	old projetos/ workspace warning and list_projects with --root projetos; extend workspaceSetup.test.ts
R40.3	COVERED	tests/examples/watchComments.test.ts 'prints exactly one MAPPING_WAKE line per batch on stdout'
R40.4	COVERED	watchComments.test.ts describe '--state' (restart repeats nothing)
R40.5	AGENT	real Monitor tool of the harness wakes this chat: behavior of an MCP/agent client
R40.6	COVERED	watchComments.test.ts '--emit together with a command ... exits with 2 and the usage'
R41.1	COVERED	tests/examples/sduiBackendLibrary.test.ts 'validate_library is valid on the three levels and counts one file format'
R41.2	PARTIAL	create_project/propose_changes NODE; apply in app needs proposalFixture e2e
R41.3	NODE	plan_changes invalid-arguments chosenSets; no test found by grep
R41.4	NODE	plan_changes with classes preview; sduiBackendLibrary.test.ts covers declared sets only
R41.5	E2E	review entries in app with proposalFixture; read Details Platform
R41.6	E2E	Details Platform selector and Window line; OPFS project
R41.7	E2E	choose/clear/choose, undo entries, classes key absent on disk
R41.8	E2E	Incomplete list text 'Not meant for' (no UI test found)
R41.9	E2E	change Platform then Ctrl+Z; Incomplete counts
R41.10	E2E	New container dialog presets; extend container.spec.ts
R41.11	NODE	get_project/get_container effectiveClasses in tests/mcp
R41.12	PARTIAL	padding computed in sduiBackendLibrary.test.ts; app Details position e2e; PNG sizes NODE
R41.13	PARTIAL	update_container density via proposal (NODE) plus app apply and Details (E2E)
R41.14	E2E	hand-edited undeclared classes in OPFS; Diagnostics, file stays untouched
R41.15	E2E	schema 22 project in OPFS; status bar, then disk after edit
R41.16	AGENT	visual crops, light and dark themes, clipped text judgment
R41.17	PARTIAL	two specs declaring window: proposals NODE, card read in app E2E
R42.1	COVERED	tests/examples/drawingExtrasLibrary.test.ts 'validates without errors and without warnings'
R42.2	NODE	image over 2048 px error: add case to drawingExtrasLibrary.test.ts (only missing/wrong format tested)
R42.3	COVERED	drawingExtrasLibrary.test.ts 'reports a cited image that is missing or whose content is of another format'
R42.4	NODE	$switch with URL result error; add case to drawingExtrasLibrary.test.ts
R42.5	E2E	OPFS folder, apply folder, palette adds, name/position fields
R42.6	E2E	app crop gradient probes; raster half in drawingExtrasLibrary.test.ts 'draws the three gradient types'
R42.7	E2E	app crop inner shadow probes
R42.8	E2E	app crop package image probes (PNG, JPEG, WebP)
R42.9	E2E	app crop grid column probes
R42.10	E2E	field switches redraw; crop probes
R42.11	E2E	no remote-image strip, Diagnostics clean, grep OPFS mapping.json for urls
R42.12	NODE	render_marking PNG probes; drawingExtrasLibrary.test.ts raster tests partly cover
R42.13	NODE	render_marking Logo and get_marking_image probes in tests/mcp
R42.14	E2E	reopen, crops, grep OPFS mapping.json and schemaVersion
R43.1	E2E	conversationWindow.spec.ts nearby; Comments row opens Save conversation, layout heights
R43.2	NODE	propose_changes with thread, plan_changes valid; tests/mcp thread tests
R43.3	PARTIAL	conversationReview.spec.ts covers card Review; pins count and linked line need extra asserts
R43.4	PARTIAL	conversationReview.spec.ts 'write during the review'; hash of mapping.json/proposal.json unchecked
R43.5	E2E	@ mention list omits preview-only item; no existing spec
R43.6	PARTIAL	revise_proposal and post_message NODE; app refresh E2E (conversationReview.spec.ts agent revision)
R43.7	E2E	Resolve/Reopen; conversationReview.spec.ts only checks Resolve visible
R43.8	COVERED	e2e/conversationReview.spec.ts 'Exit: focus in the composer and the notice'; reviewExitFocus.spec.ts
R43.9	E2E	Proposals Review reopens Conversation window
R43.10	E2E	loose comment point in review; pin click; Tree selection
R44.1	NODE	shell ls/sed/node on copies; trivial fixture check
R44.2	E2E	Open library catalog from OPFS folder; File formats page text
R44.3	COVERED	e2e/formatPackagesBroken.spec.ts 'an OpenAPI .yaml example that no longer round-trips is an error'
R44.4	E2E	catalog with infinite-loop plugin; formatPlugins.spec.ts has loop on export only
R44.5	E2E	apply data-model package with formats, notice; MCP create_project part NODE
R44.6	E2E	apply refused with plugin-failed and line:column; formatPlugins.spec.ts throws on export
R44.7	NODE	origins refused in formatVersion 22; validate_specialization case
R44.8	E2E	import OpenAPI through dialog; formatPlugins.spec.ts does import for notes plugin
R44.9	E2E	export OpenAPI and diff; download via Playwright download event
R44.10	E2E	attributes CSV export edit and preview counts
R44.11	E2E	SDUI import without target; canvas crop
R44.12	E2E	SDUI export equals file; sduiBackendLibrary.test.ts covers plugin in Node
R44.13	E2E	measured import, scaled json, two containers
R44.14	NODE	tests/mcp/formatPlugins.test.ts, importMeasured.test.ts import_format plan_changes
R44.15	COVERED	e2e/formatPlugins.spec.ts 'escape-browser: no request leaves the page and the globals are absent'
R44.16	E2E	open dist/index.html via file:// in Playwright, export and diff
R44.17	E2E	reopen three projects, Diagnostics clean, ls proposals
R44.18	E2E	Help page text; version number may be stale
R45.1	E2E	Comment tool on canvas; quickReview.spec.ts seeds conversation
R45.2	NODE	plan_changes/propose_changes with thread; tests/mcp
R45.3	PARTIAL	quickReview.spec.ts hover/focus peek covered; click ghost selects and Tab focus extra
R45.4	PARTIAL	quickReview.spec.ts Esc rejects, focus composer covered; Show on canvas, disk hashes extra
R45.5	PARTIAL	revise_proposal NODE; app bar update E2E
R45.6	E2E	lock container then bar state; no existing assert
R45.7	PARTIAL	supersedes proposal NODE; bar and ghost in app E2E
R45.8	PARTIAL	quickReview.spec.ts Accept, toast text; Tree/Details and disk reads extra
R45.9	COVERED	e2e/quickReview.spec.ts 'ghost, peek ..., Esc rejects, Accept and undo/redo' (Ctrl+Z ghost back, Ctrl+Y)
R45.10	E2E	Review… from bar opens full review, Exit review back to bar
R45.11	E2E	removal proposal shows no bar; MCP propose NODE half
R45.12	E2E	rename proposal after closing Conversation
R45.13	AGENT	visual pass at 1280x720, light and dark, judgment of look
R45.14	AGENT	visual pass at 900x720
R46.1	E2E	OPFS folder, add image twice via file input, container creation; tests/e2e/helpers.ts addImage
R46.2	E2E	draw markings in several containers; drawMarking helper
R46.3	E2E	Export image: stub showSaveFilePicker and read PNG bytes; clipboardImage.spec.ts covers download path
R46.4	E2E	multi-selection export union crop; PNG size check
R46.5	E2E	disabled Export image states and tooltips
R46.6	E2E	Tree row menu export; stub save picker
R46.7	COVERED	e2e/clipboardImage.spec.ts '"Export image..." without a picker downloads <image>-<code>.png with the marking size'
R46.8	E2E	locked items export; estado/revision from OPFS
R46.9	E2E	Ctrl+V with nothing selected adds container; clipboard permission via context
R46.10	COVERED	clipboardImage.spec.ts 'Ctrl+V with an image selected asks; Add as new' and 'Ctrl+V and Cancel paste nothing'
R46.11	COVERED	clipboardImage.spec.ts 'Ctrl+V then Replace the selected image keeps the markings'
R46.12	PARTIAL	clipboardImage.spec.ts 'canvas menu replaces the image'; aspect-ratio dialog and Replace anyway unchecked
R46.13	E2E	2560x1200 clipboard image, copy crop limit versus export
R46.14	AGENT	visual pass of dialogs and menus, light/dark, 1280x720
R46.15	E2E	unfocused page via second tab; document.hasFocus false; stub clipboard read
R47.1	NODE	demo build and HTTP codes, CSP hash grep; tests/viewer/packageReadme.test.ts nearby
R47.2	E2E	meta CSP checks of the demo in Playwright; viewerFormats.spec.ts nearby
R47.3	COVERED	e2e/viewerFormats.spec.ts 'a host with the full CSP and Trusted Types gets the screen of home.sdui.json'
R47.4	E2E	edit label in textarea redraws tree, selection kept; no existing spec
R47.5	E2E	broken JSON gives plugin-failed line:column, tree keeps rows
R47.6	E2E	unknown type warning text, five rows
R47.7	COVERED	viewerFormats.spec.ts refusal table: sandbox-unavailable, host screen still draws (no hash)
R47.8	COVERED	viewerFormats.spec.ts refusal table: sandbox-unavailable (no blob: in worker-src)
R47.9	E2E	open dist-viewer-demo/index.html over file://
R47.10	PARTIAL	viewerFormats.spec.ts 'escape-network ... gets no network'; whole demo request log extra
R48.1	COVERED	tests/examples/libraryGapsLibrary.test.ts 'validates with no error and no warning'
R48.2	NODE	unknown color warning in a copy; add validate_library case
R48.3	NODE	gradient/clip in icons file version 3 refused; model icon tests nearby
R48.4	COVERED	libraryGapsLibrary.test.ts 'without codeOnly the two fieldUnused warnings come back'
R48.5	COVERED	libraryGapsLibrary.test.ts 'without the add-field step the remove-field of tint is the error spec.fieldStillExists'
R48.6	E2E	OPFS folder, apply package, palette adds
R48.7	PARTIAL	e2e/libraryGapsParity.spec.ts Konva vs raster agree; absolute probe colors unchecked
R48.8	COVERED	libraryGapsLibrary.test.ts 'the MCP raster of the swatch paints its three hsl() colors' and brand badge raster
R48.9	E2E	Row weights in Details, set weight 2
R48.10	NODE	fit_marking on weight-2 item; materializedLayout tests nearby
R48.11	NODE	plan_library_update version 2 to 3; libraryGapsLibrary.test.ts has migration steps
R48.12	E2E	reopen, crops, grep OPFS disk
R49.1	NODE	create_project with notes library, get_project, validate_library
R49.2	NODE	measure_component approximate and sizes of default font text; measureComponent.test.ts nearby
R49.3	NODE	plan_changes/propose_changes of big batch from generated JSON
R49.4	E2E	open folder, review accept apply via proposalFixture, Fit all
R49.5	E2E	Catalog Palette lists Note and Text, no Table
R49.6	E2E	document.fonts of the four Mapping faces; e2e/drawingFont.spec.ts nearby
R49.7	E2E	Details Width/Height of auto-sized texts, Incomplete
R49.8	E2E	six note colors by crop probes
R49.9	E2E	Color field options, choose green, PNG refused
R49.10	E2E	table in a note; Details fields and crop
R49.11	E2E	text colors in light and dark containers, crop probes
R49.12	NODE	render_marking PNG color probes; drawingFontParity.test.ts nearby
R49.13	NODE	render_marking family/align ink measures
R49.14	E2E	reopen, crops, grep OPFS disk
R49.15	NODE	create_project plus python-written v5 notas copy; shell/Node setup
R49.16	E2E	open old notas v5 copy, library updated on open, table becomes note
R49.17	AGENT	visual pass of whole canvas, framing, light/dark
R50.1	PARTIAL	create_project/propose NODE; accept and apply in app E2E
R50.2	E2E	click sample vs empty frame area; Tree selection
R50.3	PARTIAL	propose_changes card NODE; review in app E2E; model/proposalDecorative.test.ts nearby
R50.4	E2E	uncheck Decorative, markings regroup, Ctrl+Z; components/markingPanelDecorative.test.tsx nearby
R50.5	E2E	Palette adds Bracket and Line decorative at back
R50.6	NODE	list_markings decorative and canvas filters in tests/mcp
R50.7	NODE	plan_changes decorative errors with locked marking
R50.8	PARTIAL	render_container/render_marking PNG probes NODE; app crop E2E
R50.9	E2E	hand-edited inconsistencies and Repair and open; model/pagesInvariants.test.ts covers model part
R50.10	NODE	validate_specialization on edited notes spec
R50.11	E2E	schema 24 project opens migrated; status bar
R50.12	AGENT	visual pass, themes, two window sizes
R50.13	E2E	drag east edge handle of a frame; read fields and disk
R51.1	NODE	validate_library on rich-runs package
R51.2	NODE	four edited copies refused by validator
R51.3	NODE	MCP batch creating project and ten markings
R51.4	E2E	open folder, review and apply via proposalFixture, Tree
R51.5	NODE	measure_component money-value 41/32/29; model/richRunsFixture.test.ts nearby
R51.6	NODE	render_marking Deco PNG probes (blue, baselines); richRunsFixture.test.ts nearby
R51.7	PARTIAL	Edit table +Row in app E2E; PNG redraw NODE
R51.8	NODE	sub/sup shift drawing not measure; model/components/runBaselineShift.test.ts nearby
R51.9	NODE	inline icon and narrow box PNG probes; runIcon.test.ts nearby
R51.10	PARTIAL	unknown icon warning in render (NODE) and empty box in app (E2E)
R51.11	PARTIAL	reopen and crops E2E; visual pass stays with the agent
R52.1	NODE	validate_library of tests/fixtures/field-display; model/fieldDisplayFixture.test.ts nearby
R52.2	NODE	keys refused below version 26
R52.3	NODE	errors of slot except/groups/when keys
R52.4	E2E	open folder, apply package, read slot
R52.5	NODE	plan_changes: only the direct child refused (slot except)
R52.6	PARTIAL	propose NODE; review and apply in app E2E
R52.7	E2E	draw marking, add annotation of a type with no component; Details fields
R52.8	E2E	variant htmlTagged shows pieces, nested condition
R52.9	E2E	Collapse state per session, no undo
R52.10	E2E	hidden field value kept; disk read; Show button
R52.11	PARTIAL	propose update_annotation NODE; review shows hidden field in app E2E
R52.12	AGENT	visual pass, themes, two sizes
R53.1	PARTIAL	create_project/propose NODE; apply in app E2E
R53.2	PARTIAL	propose with link NODE; review accept in app E2E
R53.3	E2E	Variants section of Compact; components/ContainerVariantsSection.test.tsx covers component
R53.4	E2E	Variants section of Expanded and Incomplete
R53.5	E2E	Move to page; data read; no existing spec
R53.6	E2E	Unlink, undo, link again; disk reads
R53.7	NODE	get_project/get_container variants; tests/mcp/containerVariants.test.ts
R53.8	NODE	plan_changes variantOf null and refusals; tests/mcp/containerVariants.test.ts
R53.9	E2E	delete one of two variants, undo
R53.10	E2E	schema 25 project migration
R53.11	PARTIAL	e2e/variantsLayout.spec.ts fits Details at both sizes; visual judgment of crops stays
R53.12	E2E	hand-edited group of one container; Node repair half in model/containerVariants.test.ts
R53.13	PARTIAL	propose NODE; partial accept in app E2E
R54.1	COVERED	tests/examples/touchTargetsLibrary.test.ts 'validates without errors; the only warnings are the intended overflows'
R54.2	NODE	five edited copies refused; model/components/intendedOverflowParse.test.ts nearby
R54.3	PARTIAL	propose NODE; apply in app and no pending item E2E
R54.4	E2E	Update from folder with tt-strict, pending item appears
R54.5	NODE	plan_changes with and without the flag
R54.6	NODE	render_marking Bar probes; touchTargetsLibrary.test.ts nearby
R54.7	NODE	measure_component list-item; touchTargetsLibrary.test.ts 'hugs the padded body'
R54.8	PARTIAL	touchTargetsLibrary.test.ts 'a 48 child in the 40 high slot raises no component-overflow'; app read-only fields E2E
R54.9	PARTIAL	render_marking rtl NODE; app rtl container E2E
R54.10	PARTIAL	reopen, Incomplete, crops E2E; visual part stays with agent
```

#### Range 5: R55 to R76 (file order)

```tsv
R55.1	NODE	validate_library of fixture copy; referenceLibraries.test.ts only lists the id, no counts
R55.2	NODE	messages pinned in overlay/innerShadow parse tests; whole-fixture edit not tested
R55.3	E2E	folder.spec.ts showDirectoryPicker stub, applyPackageZip helper; sizes and disk read in page
R55.4	COVERED	e2e/drawingFidelityParity.spec.ts "Corner card's corners follow the fields" (Konva vs PNG, not UI)
R55.5	E2E	packageImageParity.spec.ts covers package image; contain/cover probes need a new case
R55.6	COVERED	drawingFidelityParity.spec.ts "Signal's shadows follow the size... inner shadow darkens"
R55.7	COVERED	drawingFidelityParity.spec.ts "Divider's bottom stroke follows the arcs"
R55.8	COVERED	drawingFidelityParity.spec.ts "Link's focus ring has its own inner radius"
R55.9	PARTIAL	scrollbar probes covered (drawingFidelityParity, overlayRaster.test.ts); click-through selection of B1 then Scroll not tested; automatable E2E
R55.10	COVERED	drawingFidelityParity.spec.ts "Header's bar blurs blocks under it"; sceneRasterBackdrop.test.ts
R55.11	PARTIAL	raster probes in parity spec; render_marking sizes/probes via MCP not tested; automatable NODE
R55.12	PARTIAL	scrollbar in overlayRaster.test.ts render_container; blur/size probes of container PNG not pinned; automatable NODE
R55.13	E2E	catalogPreview.spec.ts pattern; crop preview of Scroll and probe pixels
R55.14	E2E	fake FS reopen plus grep of stored file; doc says schemaVersion 25 but R55.3 says 29 (doc inconsistency)
R56.1	E2E	applyPackageZip helper; check container and spec version in stored file
R56.2	PARTIAL	text in ui/accessibilityText.test.ts, store/derivedAccessibility.test.ts; Details/status bar/Notices flow needs E2E; no agent part
R56.3	NODE	store/derivedAccessibility.test.ts style test: move apart clears, undo restores; not verified same
R56.4	PARTIAL	mcp/r56ScriptNumbers.test.ts R56.4 (48x4, width 280 not 388) only via plan_changes; app rows/Notices count E2E
R56.5	NODE	model/accessibility.test.ts-style test: child of container gives no overlap; not verified
R56.6	AGENT	light/dark capture and visual contrast of Notices rows
R56.7	NODE	get_marking audit/typeAccessibility; mcp/a11yRead.test.ts exists, not verified same
R56.8	COVERED	mcp/r56ScriptNumbers.test.ts "R56.8: plan_changes next to Icon B" (a) one entry (b) none
R56.9	PARTIAL	get_code_hints parts NODE; Incomplete list with 3 items in app E2E
R56.10	E2E	copy fixture + node edit + apply folder via stub; check spec stored with formatVersion 27
R56.11	NODE	spacing circles clear gives no warning; model/accessibility.test.ts + specTouchSpacing; not verified
R56.12	PARTIAL	"too close to" text in ui/accessibilityText.test.ts; Details/Notices/undo flow needs E2E
R56.13	NODE	full-size neighbor spacing warning on Icon A only; model-level test to add
R56.14	AGENT	light/dark capture of Notices row and Details
R56.15	NODE	get_marking spacing + plan_changes warning; mcp/a11yPlan.test.ts not verified same
R56.16	COVERED	model/specTouchSpacing.test.ts SQUARE and VISUAL_ONLY messages, formatVersion 27 describe
R57.1	PARTIAL	mcp/structure.test.ts "plan_changes valid and propose+accept+apply store same structure"; app Review path E2E
R57.2	E2E	handle drag on Area then undo; drag helpers in e2e/helpers.ts
R57.3	PARTIAL	canvas/input/pointerStructure.test.ts "lights up slot with insertion line"; screenshot of lit slot and Ctrl+Z at E2E level
R57.4	COVERED	canvas/input/pointerStructure.test.ts "releases a tile dragged out of its slot over empty space as loose" (undo not checked)
R57.5	E2E	Palette Add inside then drag; read stored subtree from fake FS
R57.6	E2E	draw bare marking over slot; stored parent Area; Tree child check
R57.7	NODE	store test: typing a bare marking as Tile applies creation rule once
R57.8	NODE	store test: removing annotation returns to geometry rule; one undo
R57.9	E2E	Ctrl+G Wrap and error toast on a materialized marking
R57.10	PARTIAL	mcp/structure.test.ts warns for 3rd/4th tile; x 24/108/192/276, clipped drawing and Incomplete item need E2E
R57.11	COVERED	mcp/structure.test.ts "sets stored parent and slot, parent null loose" and move_marking test
R57.12	COVERED	mcp/structure.test.ts parent-by-geometry, slot-missing, invalid-parent test
R57.13	PARTIAL	slot-missing in store/derivedSlotIssues.test.ts, repair.test.ts; dialog Repair and open flow E2E
R57.14	E2E	fake FS schema 26 open, backup mapping.v26 file, status bar schema v29
R57.15	E2E	pointer nudge near strip edge; pointerStructure.test.ts nearby but not same
R58.1	PARTIAL	mcp/materializedSize.test.ts, batchLayoutParity.test.ts cover layout; app Review/Incomplete empty E2E
R58.2	PARTIAL	store/materializedLayout.test.ts one-undo value edit; widths 150/186/222 depend on browser font
R58.3	E2E	edge/corner handles on Sized, drag east edge writes w; one undo
R58.4	E2E	density 2 field-in-units drag; no test found
R58.5	E2E	drag past minSize/maxWidth and typed Width 5; model clamp may be unit tested
R58.6	E2E	no handles on Label/Bar, read-only fields in Details; components/Details.test.tsx nearby
R58.7	COVERED	store/materializedLayout.test.ts "typing X for a fill bar ... width follows the room, in one entry"
R58.8	E2E	context menu, Details and Alt+Shift+A absent; Help shortcuts rows
R58.9	E2E	fake FS old project; Incomplete items, Fit/Fit all notices; exampleMaterialized.test.ts only lists issue
R58.10	PARTIAL	Fit button and undo E2E; fit_marking plan 123x77 NODE (mcp/materializedSize.test.ts fit_marking)
R58.11	COVERED	mcp/materializedSize.test.ts rect position-only, arrange_marking no-op warn, fit_marking, sizeFields
R58.12	PARTIAL	Frame handles E2E; notas 7 conversion needs git fetch of old commit (real remote) or committed fixture
R58.13	COVERED	model/materializedSizeFixture.test.ts "validates with no error (level 3), four types"
R58.14	PARTIAL	plan/propose counts NODE; app Apply vs MCP within 1 px (browser font vs font files) E2E
R58.15	AGENT	visual pass of handles and hugging box in both themes and sizes
R58.16	NODE	size-differs 5% hug and 1px field tolerance; derived/store test to add
R65.1	COVERED	tooling/workspaceSetup.test.ts "merge driver (stage #3220)" install + tooling/mergeRepoScript.test.ts build repo
R65.2	COVERED	workspaceSetup.test.ts second run "no change", outside git "skipped", new git init "installed"
R65.3	COVERED	tooling/mergeRepoScript.test.ts "git merge clean exits 0" no proposal, Clean mirror
R65.4	COVERED	mergeRepoScript.test.ts "git merge theirs exits 1 with a merge proposal"; mcp/mergeDriver.test.ts stderr line
R65.5	COVERED	mergeRepoScript.test.ts: M6, Glass (theirs), Clean mirror, revision theirs+1
R65.6	PARTIAL	mcp/mergeProposalRead.test.ts uses synthetic proposal with 1 conflict; six real changes via mergeRepoScript arrayContaining
R65.7	COVERED	mcp/mergeProposalRead.test.ts revise/supersedes merge-proposal, review hint, folder git add
R65.8	PARTIAL	components/review/mergeReview.test.tsx; E2E review of fixture feasible; captures need eyes
R65.9	E2E	Take theirs/Keep ours/Apply accepted then disk values; mergeReview.test.tsx covers buttons only
R65.10	NODE	git add project folder + commit; script-level shell test, not in mergeRepoScript
R65.11	COVERED	mergeRepoScript.test.ts "newer side leaves ours untouched"; mergeDriver.test.ts line 231
R65.12	COVERED	mergeRepoScript.test.ts "git rebase theirs ... stops with a merge proposal"; mergeGit.test.ts rebase
R65.13	COVERED	mergeRepoScript.test.ts "files-slot merges alone, exit 0, one line"
R65.14	COVERED	mergeRepoScript.test.ts "files-theirs: exit 1 ... proposal with image and library"
R65.15	PARTIAL	mergeReview.test.tsx covers Take theirs; image compare, Used by 3 markings and captures not pinned
R65.16	NODE	git add + commit then project reads theirs image and library; mergeGit.test.ts applyAccepted nearby
R65.17	COVERED	mergeRepoScript.test.ts "merge-tree ... image stays kept"; mergeGit.test.ts merge-tree
R65.18	COVERED	mcp/mergeDriver.test.ts "no common base" add/add case
R66.1	COVERED	model/decorationStyleFixture.test.ts "parses as formatVersion 24 with two types", "validates zero errors"
R66.2	NODE	decorationStyle/Parse tests pin messages; whole-fixture edited copies not tested
R66.3	NODE	create_project + propose_changes batch of six markings via MCP harness
R66.4	E2E	fake FS apply proposal; grep counts of decorationStyle in stored file
R66.5	COVERED	e2e/decorationStyleParity.spec.ts dotted/dashed centers app vs PNG; mcp/decorationRaster.test.ts
R66.6	PARTIAL	strikethrough/none/runs in decorationStyleFixture.test.ts scene; per-piece ink run counts in Konva/PNG E2E
R66.7	E2E	Details segmented style change, undo, redraw pattern
R66.8	PARTIAL	reopen and run counts E2E; visual pass (round dots, square dashes) stays with agent
R64.1	COVERED	model/completionFixture.test.ts "validates ... one type", formatVersion test
R64.2	COVERED	model/specCompletion.test.ts "previous version gives only allowed with formatVersion 28 at completion"
R64.3	COVERED	model/specCompletion.test.ts: 32 rules, backreference/lookahead, itemsBy, capture group, $0, line break, field type
R64.4	E2E	apply folder, draw marking, add Html block annotation; Details fields combobox
R64.5	PARTIAL	lists and pick text/cursor in completionFixture.test.ts, Suggestions.test.tsx; Undo state and revision unchanged E2E
R64.6	COVERED	model/completionFixture.test.ts "gives the lists of R64" (attributes order)
R64.7	COVERED	completionFixture.test.ts "texts and cursor positions after each pick", "lists classes again after class"
R64.8	PARTIAL	closed-tag fallback pinned; no-list for <zz and <TO and draft-commit behaviour not verified
R64.9	E2E	Enter twice saves once, one undo entry, disk value; store+UI
R64.10	PARTIAL	components/MultilineCompletion.test.tsx covers editor; full keystroke sequence incl Tab focus not verified
R64.11	E2E	Table window cell completion list and Esc
R64.12	E2E	catalog open library via stub; Playground message and Properties rows
R64.13	E2E	review read-only field: no listbox, no aria-autocomplete
R64.14	PARTIAL	engine result "ok" in completionFixture.test.ts; <50 ms timing in a real page E2E (timing flaky)
R64.15	E2E	reopen from fake FS, read stored spec tokens text
R64.16	AGENT	visual pass of lists in light/dark at two sizes
R68.1	COVERED	model/textExpressionsFixture.test.ts "validates with no error and no warning, four types"
R68.2	NODE	textOpsParse.test.ts pins messages; six edited copies via validate_library not tested
R68.3	E2E	apply folder, add four markings, insertText of grapheme string, od of stored text
R68.4	E2E	scene colors pinned in textExpressionsFixture.test.ts; Konva pixel probes need parity spec
R68.5	NODE	render_marking PNG probes of PIN; mcp raster test with fixture
R68.6	E2E	Details edits Code/Hidden/Cells; measure_component NODE half; box width follows
R68.7	E2E	avatar text A/@ana pinned in scene test; pixels and dom color in crop need E2E
R68.8	E2E	grapheme count 2/2 gray and 3/2 red pinned in scene test; crop pixels E2E
R68.9	E2E	mask text/color scene only; crops E2E
R68.10	E2E	reopen and grep stored file for $length/$charAt
R68.11	AGENT	visual pass comparing crops and PNGs
R69.1	E2E	Open library via stub on repo library; list shows 50 components (catalogPreview.spec.ts pattern)
R69.2	E2E	page scroll check with wheel; catalogPreview.spec.ts has fit tests but not page scroll
R69.3	E2E	badge counts 41 (36 Diverges, 5 Pending) in list; not found in tests
R69.4	COVERED	e2e/catalogPreview.spec.ts "Properties table gives Description at least 45 % of its width"
R69.5	COVERED	e2e/catalogPreview.spec.ts "Top app bar: no frame scrolls and each image fits" at both sizes
R69.6	COVERED	catalogPreview.spec.ts "View at 100% opens image..., Esc closes" and Checkbox has none
R69.7	COVERED	catalogPreview.spec.ts "FAB image larger than 56x56" and "Badged button badge whole"
R69.8	COVERED	catalogPreview.spec.ts "Material 3 Text on dark app: light frame" and no-modes white frame
R69.9	PARTIAL	Mode Dark flip covered; Button keeps Dark and reset to Light after reopen not verified; automatable E2E
R69.10	COVERED	catalogPreview.spec.ts "structure preview shows three sample blocks", "Row Playground Spacing"
R69.11	NODE	plan_signature_import of four types; mcp/material3ComposeSignatures tests nearby, not verified
R69.12	PARTIAL	get_code_hints NODE; apply swipe-to-dismiss via proposal in app E2E
R69.13	PARTIAL	catalogPreview.spec.ts "View at 100% reads as chip"; exact rgb colors E2E; crop visual pass for agent
R70.1	E2E	create perspectives via picker; Only me stays in browser; get_project via MCP
R70.2	PARTIAL	version 17 and counts in model/proposalPerspectives.test.ts; get_perspective preview with proposal NODE
R70.3	E2E	review opens on Full, picker tags, disabled New perspective; data-container-boxes
R70.4	E2E	rows text, partial apply rejecting one entry, disk persp check
R70.5	E2E	Changed/New/Deleted tags, filter, accept all; disk persp
R70.6	NODE	plan_changes errors locked/root-not-in-perspective (mcp/perspectivesWrite.test.ts)/perspective-not-found; lock set via stored fixture
R70.7	E2E	duplicate name vs Only me perspective in IndexedDB blocks Apply; no test for message
R70.8	NODE	get_proposal invalid-proposal for formatVersion 16 file; proposalPerspectives.test.ts pins model message
R60.1	COVERED	model/instanceSwap.test.ts "validates with no error and no warning, four types"
R60.2	NODE	libraryComponentNode.test.ts pins id messages; four whole-fixture copies not tested
R60.3	E2E	apply folder, add List item, crop probe; disk fields
R60.4	E2E	avatar scene pinned (instanceSwap.test.ts); crop pixel probes E2E
R60.5	E2E	badge draws; stored initial remains after choice change
R60.6	E2E	none draws nothing, title at 12, no pending item
R60.7	E2E	Catalog Playground redraw per Leading; e2e/catalogPlaygroundState.spec.ts pattern
R60.8	NODE	render_marking avatar/badge via MCP harness, plan batch draws; get_marking no issue
R60.9	E2E	edit candidate file in fake FS, reload project, probe violet
R71.1	NODE	model/slotFill.test.ts and mcp/batchLayoutParity.test.ts likely; sizes 384x40 not verified
R71.2	NODE	store test: Align edit keeps fill widths, one undo entry
R71.3	NODE	grid cells 188 and 123 wide; model slotFill test to add
R71.4	NODE	hug parent measures fill child; model slotFill
R71.5	NODE	row main axis fill is size 120; model
R71.6	NODE	none slots 150 and 200 wide; model
R71.7	COVERED	model/material3SlotFill.test.ts "every card is 522 wide (±1)... 1090 wide at x 46"
R71.8	E2E	old project Incomplete two items, Fit all one undo
R71.9	NODE	render_container order colors 1565C0/B3261E; mcp raster test with move_marking
R71.10	E2E	canvas pixel and click at dot, Order 2 of 2, Move backward
R71.11	AGENT	visual pass at two themes and sizes
R72.1	E2E	open v27 from fake FS, strip "Project upgraded", backup file; no test found
R72.2	E2E	Layout line "Follows Full" and menu without Use Full's layout
R72.3	E2E	right-click Elbow copies layout into perspective; model/perspectiveArrows.test.ts for logic
R72.4	E2E	drag middle handle with real mouse; 14 px handle grab may be fiddly
R72.5	NODE	model/perspectiveArrows.test.ts style: Full edits leave perspective entry
R72.6	NODE	duplicate perspective copies arrows; Start from Full has none
R72.7	E2E	locked arrow disables menu items and Details button
R72.8	E2E	Use Full's layout, undo, redo, menu item presence
R72.9	NODE	remove/send root, delete arrow cascades to perspectives (arrowsCascade.test.ts nearby)
R72.10	E2E	Only me perspective in IndexedDB; Playwright reads mapping-perspectivas directly
R72.11	NODE	get_marking style/ownLayout (mcp/perspectives.test.ts ownLayout) and update_arrow preview-only no-changes
R72.12	AGENT	visual pass of Details and menu in themes and sizes
R62.1	COVERED	e2e/editingDefault.spec.ts main bar View pressed, labels, no overflow (zip open not checked)
R62.2	E2E	select Save in View: outline only, no handles, data-arrow-handles absent
R62.3	COVERED	editingDefault.spec.ts "a drag in View pans and does not move the marking"
R62.4	E2E	Delete/arrow/Ctrl+G do nothing in View
R62.5	E2E	Details edits content only in View; disabled fields and hints
R62.6	E2E	context menu of zip project in View has no Delete
R62.7	E2E	Palette Add disabled with hint in View
R62.8	E2E	Edit shows handles; drag 10px and one undo
R62.9	E2E	reopen closed-in-Edit project opens in View
R62.10	E2E	canvasFilter.spec.ts covers outline+dot; panel contents and selected border keep not verified
R62.11	E2E	Drawings toggle data-components and persistence per project; canvasFilter.spec.ts partial
R62.12	E2E	canvasFilter.spec.ts covers arrows toggle and no Show arrows (line 182); link creation and undo not
R62.13	E2E	review read-only: Edit disabled with tooltip
R62.14	COVERED	editingDefault.spec.ts "main bar at 900x720: icons only, with tooltips, no overflow"
R62.15	E2E	Add to container Settings label, no word screen in Catalog
R62.16	E2E	stored project has no filter/mode keys; check via fake FS
R63.1	E2E	MCP propose seeded then app apply; revision +1
R63.2	E2E	review opens on Both, data-review-removed 2 (proposalFixture helpers)
R63.3	PARTIAL	pixel probe neutral center E2E; faded/dashed red/green outline and badge placement need eyes
R63.4	E2E	P toggles Before/After, data-review-removed 0, probe; history.spec.ts uses data-review-view
R63.5	COVERED	e2e/reviewRemovedSelect.spec.ts click removed marking selects it; components/review/replacementCard.test.tsx
R63.6	COVERED	reviewRemovedSelect.spec.ts "second click inside the banner reaches it"
R63.7	COVERED	reviewRemovedSelect.spec.ts "Tree in Both lists Hero card struck; After does not list it"
R63.8	COVERED	replacementCard.test.tsx "Keep rejects every change of both sides in one Undo"
R63.9	COVERED	replacementCard.test.tsx "accepted creation with rejected removal warns, decided separately"
R63.10	E2E	"Apply with a warning?" dialog, Back, Apply anyway, parentId on disk
R63.11	COVERED	e2e/proposals.spec.ts "rejected removal does not say Will be removed, also after Apply (#3204)"
R63.12	E2E	Details header, What changes (3), struck red/green values, Show all fields
R63.13	E2E	reject row, note hint sentence, note then get_proposal_review via MCP
R63.14	E2E	Continue resumes Before after reload
R63.15	E2E	switch language to pt-BR and read toggle and hint text
R59.1	COVERED	model/formatBlendRunsGapFixture.test.ts "validates with zero errors and zero warnings"
R59.2	NODE	six edited copies via validate_library; parse tests only per feature
R59.3	E2E	apply folder, add seven components, fill Pieces table, sizes
R59.4	E2E	scene colors pinned (formatBlendRunsGapFixture.test.ts); e2e/blendParity.spec.ts other fixture
R59.5	E2E	sticker over card multiply 804000 vs own color; crop probes
R59.6	NODE	render_container/render_marking PNG probes; mcp/sceneRasterBlend.test.ts nearby
R59.7	E2E	icon/text order via gx/near on app crop and PNG
R59.8	E2E	Pieces kind edit redraws without reload
R59.9	E2E	measure 104x32 covered in fixture test; circle overlap pixels in crop
R59.10	E2E	bleed 240x96 pinned in fixture test; header probes in crop and PNG
R59.11	E2E	propose three tiles via MCP, apply, overlap order pixels; offsets 8/36/64 in fixture test
R59.12	E2E	reopen from fake FS and grep for blendMode/ignorePadding
R59.13	AGENT	visual pass comparing crops with PNGs in themes and sizes
R73.1	E2E	create_project via MCP plus no Layers button/shortcut/window; Help rows
R73.2	E2E	components/detailsLayerMenu.test.tsx covers "No annotation." line; Marking rows not verified
R73.3	E2E	New layer form, color dot data-color, stored layer; detailsLayerMenu.test.tsx covers Create disabled only
R73.4	NODE	store test: layer plus annotation in one undo entry; layerLifecycle.test.ts is MCP only
R73.5	COVERED	components/detailsLayerMenu.test.tsx "lists Free first... has N" and "a free layer creates a free annotation"
R73.6	E2E	card menu Rename/Color/Comment
R73.7	NODE	dropEmptiedLayers on last annotation delete, undo restores; store test
R73.8	NODE	delete marking drops free layer in same save; one undo
R73.9	E2E	apply sdui, + menu groups, Convert to free layers
R73.10	E2E	materialized Details sections order and collapsed Marking/Anchor memory
R73.11	E2E	new perspective dialog has no layer text; MCP get_perspective no hiddenLayers
R73.12	E2E	fake FS v28 project upgraded, dropped empty layer, backup file
R73.13	E2E	count of checkboxes/texts equals 0 in open windows
R73.14	COVERED	mcp/layerLifecycle.test.ts layer-without-annotation, create with alias, deprecated move, delete_layer
R67.1	COVERED	model/provideInheritFixture.test.ts "validates with zero errors and zero warnings"
R67.2	NODE	providedParse.test.ts pins "unknown key: provide"; four edited copies not tested
R67.3	E2E	create project via MCP, open, review/apply; rects by position
R67.4	E2E	scene probes in provideInheritFixture.test.ts "enabled"; Konva crop pixels need E2E
R67.5	E2E	disabled: nearest provider wins; scene test exists, crop E2E
R67.6	E2E	skeleton shapes and title 16 earlier; crop E2E
R67.7	E2E	child marking not reached; scene test pins; crop E2E
R67.8	NODE	render_marking via MCP of A/B and batch; scene-level probes in node
R67.9	COVERED	e2e/catalogPlaygroundState.spec.ts "List item and Radio: Playground redraws with each State"
R67.10	E2E	stored values keys only, no inherit/provide in mapping.json; tooling/testingScriptRows.test.ts checks grep only
R67.11	COVERED	provideInheritFixture.test.ts "pi-sate: an inherit name no provide offers is the one warning"
R67.12	COVERED	provideInheritFixture.test.ts "pi-enum: value outside enum warns and radio-b draws default"
R67.13	COVERED	provideInheritFixture.test.ts "pi-color: text under a color name is no warning"
R76.1	COVERED	model/clipPathChartFixture.test.ts "validates with zero errors and zero warnings, six types"
R76.2	NODE	joinParse/polylineParse tests pin messages; seven edited fixture copies not tested
R76.3	E2E	apply folder, add five markings, type table rows in Table window
R76.4	COVERED	e2e/clipPathChartParity.spec.ts "Ticket: child cut to path with hole, gray fill whole"
R76.5	COVERED	clipPathChartParity.spec.ts "Cutout" mirrored tail and "Cutout with Tile: drawn whole"
R76.6	COVERED	mcp/sceneRasterClipPath.test.ts and clipPathChartParity.spec.ts compare PNG raster
R76.7	COVERED	clipPathChartParity.spec.ts "Line chart: revenue line and area and plain cost line"
R76.8	E2E	edit table row in Details redraws without reload; parity spec static only
R76.9	COVERED	clipPathChartParity.spec.ts "Sparkline: smooth curve, no overshoot, a gap"
R76.10	E2E	Join chart pixels at hand-scaled vertices; clipPathChartFixture.test.ts pins path equality only
R76.11	E2E	Catalog Components preview crops; catalogPreview.spec.ts pattern
R76.12	E2E	reopen then probes; grep clipPath absent from mapping.json
R76.13	AGENT	visual pass side by side of canvas and PNG in themes and sizes
R74.1	COVERED	model/material3ComposeLibrary.test.ts validates, 50 types, formatVersion 26 version 21; kotlinLibrary.test.ts
R74.2	AGENT	git fetch of a pinned commit from origin (real remote); a committed v19 fixture would make it NODE
R74.3	E2E	build v19 project: apply folder, MCP propose, app Apply; needs R74.2 package
R74.4	E2E	plan_library_update additive and Update window text "From version 19 to 21"; mcp/libraryUpdate.test.ts nearby
R74.5	NODE	compare PNG before/after for four types; t2 narrower, c2 fixedWidth kept
R74.6	NODE	get_specialization tokens composite, containerClasses; material3ComposeLibrary.test.ts nearby
R74.7	NODE	get_code_hints accessibility.role checkbox vs button; material3ComposeAccessibility.test.ts nearby
R74.8	E2E	New container preset fills Background color; Window line in Details
R74.9	E2E	edge handles on c2, Width 200, drag, undo; t2 no handles
R74.10	E2E	Open library Catalog Documents group, Foundations page; get_library_document NODE half
R74.11	E2E	numbers 96/96/192 pinned by model/material3Weight.test.ts; Diverges badge absence and app apply need E2E
R74.12	NODE	model/material3LazyOverflow.test.ts pins cut spacers; get_marking no overflow issue to assert
R75.1	NODE	mcp/batchPerf.test.ts:705 times 4,000 creations in 80 Boxes; 4042-op summary lines not pinned
R75.2	NODE	fit_marking sees laid-out tree (219x36); mcp materializedSize/batchLayoutParity nearby
R75.3	NODE	render_container from operationsFile with two containers; batchPerf.test.ts render_container describe nearby
R75.4	NODE	render_marking same; image compare AE 0
R75.5	NODE	mcp/cancel.test.ts covers server stop at checkpoint; stdio client timeoutMs cancelled line not tested
R75.6	COVERED	mcp/cancel.test.ts "the server exits with code 0 when stdin ends"; propose cancelled leaves no folder
R75.7	NODE	sha256 of mapping.json/scratch unchanged after plans and renders
R75.8	COVERED	mcp/batchPerf.test.ts "library update changing no used component costs under 2.5x plain batch" (cap 1.6x here)
R75.9	NODE	update_specialization ms-v3 marks 4000 updated; batchPerf.test.ts update_specialization nearby
R75.10	NODE	sha256 of biblio unchanged after plan
R75.11	NODE	growth ratio vs 10k project; scale/mcp/mcpGrowth.scale.ts; blocked by #4157
R75.12	NODE	box800 under 6x box200; scale/mcp growth test nearby
R75.13	NODE	4040 creations in 10k project under 90 s; blocked by #4157 (140 s)
```

#### Range 6: R79 to R95

```tsv
R79.1	COVERED	tests/tooling/workspaceSetup.test.ts "Screen skill: installed" + link; workspaceAssets.test.ts
R79.2	COVERED	tests/mcp/screenLibraries.test.ts validate_library / list_components+get_component / get_library_document
R79.3	COVERED	tests/mcp/screenLibraries.test.ts "Team, planned from an empty project"
R79.4	PARTIAL	render_container image covered in tests/mcp/screenLibraries.test.ts; looking at the two images stays AGENT
R79.5	COVERED	tests/mcp/screenLibraries.test.ts "overflow batch gives exactly one component-overflow"
R79.6	COVERED	tests/mcp/screenLibraries.test.ts "Team is proposed with its four containers in one variantGroup"
R79.7	NODE	screenLibraries finding batch test; open_thread + proposals/comments disk check is a new node test
R79.8	PARTIAL	blocks numbers node-testable (screenLibraries); image judgment AGENT
R79.9	COVERED	tests/tooling/screenBuilderSkill.test.ts six sections, eight steps, guide section
R80.1	COVERED	tests/mcp/designPlan.test.ts "clean Team gives no key on the rich library"
R80.2	COVERED	tests/mcp/designPlan.test.ts "design batch gives the key: must first, five items"
R80.3	COVERED	tests/mcp/designAuditFixtures.test.ts "exactly one finding of each of the six checks"; tests/mcp/auditContainer.test.ts
R80.4	COVERED	tests/mcp/designAuditFixtures.test.ts "dark drawings too"; tests/mcp/auditContainer.test.ts "reads a pinned mode alone"
R80.5	COVERED	tests/mcp/auditContainer.test.ts "narrows with checks" / "cuts the findings at limit"
R80.6	COVERED	tests/mcp/designAuditFixtures.test.ts bare blocks findings; tests/mcp/designPlan.test.ts bare library case
R80.7	COVERED	tests/mcp/designAuditFixtures.test.ts "skips the role part only where roles are not declared"
R80.8	COVERED	tests/mcp/auditContainer.test.ts "skip of a library that turned a rule off, with its reason"
R80.9	COVERED	tests/mcp/designPlan.test.ts "propose_changes returns the key and writes the proposal"; tests/mcp/auditContainer.test.ts open proposal
R80.10	NODE	tests/mcp/designPlan.test.ts revise_proposal covered; applied-project.mjs chain is a new node test
R80.11	COVERED	tests/mcp/designAuditFixtures.test.ts "touch-target-small ... severity must"
R80.12	COVERED	tests/mcp/auditContainer.test.ts "refuses a marking reference" / "no-instances skip"
R80.13	COVERED	tests/mcp/designPlan.test.ts "project of observation markings never gets the key"; tests/mcp/auditContainer.test.ts no-instances
R78.1	COVERED	tests/mcp/designGuidance.test.ts / tests/mcp/read.test.ts DESIGN-GUIDE resource counts
R78.2	COVERED	tests/mcp/designGuidance.test.ts "gives the twelve topics with their counts"
R78.3	COVERED	tests/mcp/designGuidance.test.ts topic, full generic rule, unknown rule not-found
R78.4	COVERED	tests/model/design/search.test.ts; tests/mcp/designGuidance.test.ts question queries
R78.5	COVERED	tests/mcp/designGuidance.test.ts "by path gives the values the inference pins"
R78.6	COVERED	tests/mcp/designGuidance.test.ts "blocks has no design, no tokens and bare components"
R78.7	COVERED	tests/model/design/resolveFixtures.test.ts "takes the scale from the tokens"
R78.8	COVERED	tests/mcp/designGuidance.test.ts draft: true; resolveFixtures "accepts its own draft"
R78.9	COVERED	tests/model/specDesign.test.ts error messages (token, type, option, reason, off+params)
R78.10	COVERED	tests/mcp/designGuidance.test.ts "a must rule a library turned off still comes, with the change"
R78.11	COVERED	tests/mcp/designGuidance.test.ts library rule first + documents with topics
R78.12	PARTIAL	apply folder in app = E2E (helpers.applySpecialization); get_design_guidance on disk copy is NODE
R84.1	NODE	tests/e2e/gitFixture.ts buildGitFixture builds the repo; shell asserts are git calls
R84.2	E2E	gitFixture + edit helpers; rename/delete then commit
R84.3	PARTIAL	tests/e2e/history.spec.ts "lists the commits ... Uncommitted changes on top"; screenshot visual pass stays AGENT
R84.4	COVERED	tests/e2e/history.spec.ts "a commit opens read-only, and Back to the project leaves mapping.json untouched"
R84.5	E2E	perspective switch around History; no spec found, needs gitFixture
R84.6	COVERED	tests/e2e/history.spec.ts "two commits compare at Both with no decision control"
R84.7	COVERED	tests/e2e/history.spec.ts "Changes in this commit and Uncommitted changes open a comparison"
R84.8	COVERED	tests/e2e/history.spec.ts same test as step 7
R84.9	E2E	press A/R/Backspace/N in compare view; diskMapping helper in history.spec
R84.10	E2E	rename after Back to the project, diskMapping revision check
R84.11	PARTIAL	reload/Recent reopen E2E; browser dropping folder permission is real Chrome behavior
R84.12	PARTIAL	git clone --depth 2 into OPFS feasible; screenshot visual pass AGENT
R84.13	E2E	LFS pointer written in fixture; unit side in tests/storage/gitSnapshot.test.ts
R84.14	E2E	language switch in Settings, read History texts; no pt-BR history spec found
R84.15	E2E	gitFixture.buildPagesFixtureWithLater
R84.16	PARTIAL	tests/e2e/history.spec.ts "a plain tap keeps the page, zoom and selection"; screenshot visual pass AGENT
R84.17	PARTIAL	tests/e2e/history.spec.ts same test (fallback, next tap comes back); screenshot visual pass AGENT
R84.18	E2E	comparison keeps page and Canvas view; extend history.spec pages fixture
R84.19	E2E	viewport center vs History view; pages fixture
R84.20	E2E	new commit + window focus event; replaceGitFolder helper
R84.21	COVERED	tests/e2e/history.spec.ts "Refresh lists a new commit after a repack and keeps the open snapshot"
R84.22	E2E	tests/e2e/history.spec.ts "focus is never on the body after Refresh fails..." touches the error state only
R85.1	E2E	proposalFixture.ts + review apply; 500 markings via MCP in node
R85.2	PARTIAL	open large proposal in e2e; the under-3-s budget is perf on real hardware
R85.3	PARTIAL	click accept in e2e; median under 1 s is timing on real hardware
R85.4	PARTIAL	reject/accept e2e; timing budgets AGENT
R85.5	PARTIAL	tests/components/review/applyHold.test.tsx disabled+tooltip; page freeze timing AGENT
R85.6	E2E	tests/components/review/exitAfterApply.test.tsx jsdom only; real flow needs e2e
R86.1	COVERED	tests/model/pinnedModeFixture.test.ts validateLibrary of pinned-mode fixture
R86.2	COVERED	tests/model/components/drawingModeParse.test.ts five refusals
R86.3	E2E	applySpecialization helper + catalog add; pinned-mode fixture exists
R86.4	E2E	canvas pixel probe helper like drawnExport.spec readPixel; model draw in tests/model/pinnedModeFixture.test.ts
R86.5	E2E	set field then pixel probe; MCP twin in tests/mcp/drawingMode.test.ts
R86.6	E2E	Settings drawing mode contrast then pixel probe
R86.7	E2E	container drawing mode + disk jq
R86.8	E2E	slot provide inside pinned frame, pixel probe
R86.9	COVERED	tests/mcp/drawingMode.test.ts render of Carousel light/dark/contrast high
R86.10	E2E	tests/e2e/catalogPlaygroundState.spec.ts style, plus pixel probe
R86.11	E2E	close/reopen project, disk jq/grep
R77.1	COVERED	tests/mcp/createTree.test.ts "applied project has the tree" / summary
R77.2	COVERED	tests/mcp/createTreeProblems.test.ts "every problem comes at once, by node"
R77.3	COVERED	createTreeProblems "slot-full" and named slot cases
R77.4	COVERED	createTreeProblems limits 1,000 nodes, 32 levels, 5,000 in five trees, propose
R77.5	COVERED	tests/mcp/createTreeParity.test.ts tree equals list
R77.6	PARTIAL	plan numbers node-testable; reading the two drawings AGENT
R77.7	NODE	sha256 unchanged after plans/renders; new node test (cf. auditContainer writes nothing)
R77.8	E2E	propose in node, then review/apply in app (proposalFixture), disk read
R77.9	COVERED	tests/mcp/getTree.test.ts reads tree, refs:true, batch by $alias
R77.10	NODE	getTree batch preview covers read; edit + variantOf create is a new node test
R87.1	NODE	gitFixture.ts builds the repo from the example
R87.2	E2E	gitFixture + edit helpers
R87.3	COVERED	tests/e2e/history.spec.ts "the row menu restores a commit, and Uncommitted changes has no restore"
R87.4	COVERED	tests/e2e/history.spec.ts "restores an older commit: the review opens at Both..."; store/historyRestore.test.ts
R87.5	E2E	What changes of Login/Heading in the restore review; same fixture as step 4
R87.6	COVERED	tests/e2e/history.spec.ts same test (accept all and apply bring the disk back); historyRestore.test.ts
R87.7	COVERED	tests/e2e/history.spec.ts "restoring HEAD from a clean project says it is the same"
R87.8	COVERED	tests/e2e/history.spec.ts "restoring a comparison takes its Before side; Uncommitted changes restores HEAD"
R87.9	E2E	LFS pointer in fixture; unit side historyRestore.test.ts LFS case
R87.10	COVERED	tests/mcp/projectAt.test.ts "gives the get_project summary ... with the commit"
R87.11	COVERED	projectAt.test.ts "compares with another commit"
R87.12	COVERED	projectAt.test.ts commit-not-found, shallow hint, invalid-arguments
R87.13	PARTIAL	pt-BR text E2E; screenshot visual pass AGENT
R87.14	NODE	git fsck/log after app use; node test over a temp repo (projectAt writes-nothing test only for MCP)
R88.1	COVERED	tests/mcp/read.test.ts "lists the core model page first"; instructions pointer
R88.2	NODE	every mapping-docs URI in MODEL.md resolves; no test found, easy node check
R88.3	COVERED	tests/model/components/foreignKeyHints.test.ts justifyContent
R88.4	COVERED	foreignKeyHints.test.ts fontSize, rowGap, clipContent
R88.5	COVERED	foreignKeyHints.test.ts flex-start, wrap_content, horizontal
R88.6	COVERED	foreignKeyHints.test.ts "a plain unknown key keeps its text exactly"
R88.7	COVERED	tests/mcp/tokenTools.test.ts "imports the three fixtures as one call"
R88.8	COVERED	tokenTools.test.ts three documents with axis/entry; tests/model/dtcg/importTokens.test.ts
R88.9	COVERED	tokenTools.test.ts dtcg-invalid cases, formatVersion refusal, non-.json
R88.10	COVERED	tokenTools.test.ts "written spec validates"
R88.11	COVERED	tests/model/dtcg/tokensHint.test.ts
R88.12	COVERED	tokenTools.test.ts export by path with axis
R88.13	COVERED	tokenTools.test.ts "import back as the same tokens"; model/dtcg/roundTrip.test.ts
R88.14	NODE	tests/tooling/discoveryBench.test.ts covers harness pieces; dry-run chain exit codes new
R81.1	COVERED	tests/mcp/screenLibraries.test.ts "validate_library counts the types that declare usage"
R81.2	COVERED	tests/mcp/screenLibraries.test.ts "get_component shows usage as written"
R81.3	COVERED	tests/mcp/searchComponents.test.ts "ui: the first answer is the type to use"
R81.4	COVERED	searchComponents.test.ts "blocks: a bare library answers"
R81.5	NODE	synonym queries (toggle, tag, loading) exist at model level only; add mcp assertions
R81.6	COVERED	searchComponents.test.ts "the filters narrow a query" + role/kind/emphasis
R81.7	COVERED	searchComponents.test.ts "nothing that matches is not an error"
R81.8	PARTIAL	search by project covered in searchComponents.test.ts; app apply of both libraries is E2E
R81.9	PARTIAL	searchComponents "passes unchanged to render_catalog"; looking at the sheet AGENT
R81.10	PARTIAL	tests/mcp/renderCatalog.test.ts cells/pages; looking at the image AGENT
R81.11	PARTIAL	renderCatalog.test.ts vary variant/tone cells; image look AGENT
R81.12	PARTIAL	renderCatalog.test.ts dark background; image look AGENT
R81.13	NODE	usage format validation errors; node test on edited copies
R81.14	E2E	applySpecialization helper, check mapping.json keeps usage key
R89.1	E2E	copyPaste.spec.ts helpers; clipboard text read + disk estado
R89.2	COVERED	tests/e2e/copyPaste.spec.ts "Ctrl+C and Ctrl+V paste beside the marking, as its sibling, in one undo entry"
R89.3	E2E	tests/e2e/copyPaste.spec.ts "pastes inside" covers container; refusal toast and Register case new
R89.4	COVERED	tests/e2e/copyPaste.spec.ts "Ctrl+V with nothing selected pastes on the canvas, beside the screen"
R89.5	E2E	paste into observation marking; rules in tests/model/pasteTargets.test.ts
R89.6	E2E	Material 3 list item slot paste; needs material3 fixture
R89.7	E2E	floating note paste
R89.8	E2E	container copy with new image file; tests/model/containerCopy.test.ts
R89.9	E2E	frame copy; model containerCopy test
R89.10	E2E	multi-selection paste; model pasteGroups.test.ts
R89.11	E2E	snapshot copy; model copySnapshot.test.ts
R89.12	COVERED	tests/e2e/copyPaste.spec.ts "Ctrl+D duplicates the marking and leaves the clipboard alone"
R89.13	E2E	View mode toasts + context menu
R89.14	E2E	tests/e2e/copyPaste.spec.ts covers empty-place Paste and Tree Duplicate; marking-menu Copy new
R89.15	E2E	paste with copy from another project/tab
R89.16	AGENT	visual pass of menus at two sizes and two themes
R90.1	COVERED	tests/mcp/referenceLibraries.test.ts "lists the 15 references, the official first"
R90.2	COVERED	tests/mcp/referenceLibraries.test.ts "with an id adds the files"; font as binary
R90.3	COVERED	tests/mcp/referenceLibraries.test.ts "pages the 1.5 MB specialization"; "puts the pages back together"
R90.4	COVERED	tests/mcp/referenceLibraries.test.ts "refuses a path that leaves the library"; not-found
R90.5	COVERED	tests/mcp/referenceLibraries.test.ts list_components with reference; sdui count 0
R90.6	COVERED	tests/mcp/referenceLibraries.test.ts get_library_document with reference; refuses reference with path
R90.7	NODE	workspaceSetup.test.ts uses a stub installer; real bundle + setup.sh chain new (libraryInstall.test.ts)
R90.8	NODE	repeat/edited file = kept-modified in workspaceSetup.test.ts with stub; real chain new
R90.9	NODE	--libraries-replace backup; stub in workspaceSetup.test.ts, libraryInstall.test.ts
R90.10	COVERED	workspaceSetup.test.ts "an old workspace with only especializacoes/ installs there"
R90.11	NODE	unknown id warning; real bundle chain, no matching test found
R90.12	NODE	validate_library on installed material3-compose; node test over tmp workspace
R91.1	COVERED	tests/e2e/drawnExport.spec.ts "exports a container without a file with its component drawn"
R91.2	E2E	drawnExportFixture + save-picker stub + pixel read as in drawnExport.spec
R91.3	E2E	same helpers, plain marking vs component
R91.4	E2E	catalog add then export, pixel read
R91.5	E2E	region over file, canvas crop compare
R91.6	E2E	component made in app on canvas, export
R91.7	E2E	tests/e2e/drawnExport.spec.ts "disabled on a plain canvas marking" covers part; note case new
R91.8	E2E	disabled tooltip for different-images selection
R91.9	E2E	View mode export, __saves spy
R91.10	E2E	proposalFixture review then export
R91.11	E2E	Playwright download event with showSaveFilePicker deleted
R91.12	AGENT	visual pass of drawn images
R92.1	PARTIAL	tests/e2e/largeTree.spec.ts uses 6,000-row project; 14 MB project is scripts/perf/app.mjs, outside CI
R92.2	E2E	largeTree.spec.ts scroll/endsFlush style; mid.png capture AGENT
R92.3	COVERED	tests/e2e/largeTree.spec.ts "...Tab, the List and Locate work"
R92.4	COVERED	largeTree.spec.ts same test (List selection scrolls Tree)
R92.5	COVERED	largeTree.spec.ts same test (Locate)
R92.6	E2E	Collapse all, chevron; extend largeTree.spec
R92.7	AGENT	page-switch time under 400 ms on real hardware; perf:app is outside CI
R92.8	E2E	rename + save on large project; disk jq
R92.9	PARTIAL	review on large project e2e; longest-task timing AGENT
R92.10	E2E	accept all, apply, disk jq on large project
R92.11	AGENT	visual look at mid.png and both.png
R93.1	COVERED	tests/e2e/tableWindow.spec.ts "Details shows only the summary; a row name opens the window at that row"
R93.2	COVERED	tests/e2e/tableWindow.spec.ts "a cell edit redraws the canvas"
R93.3	E2E	drag column separator with page.mouse; helper in tableWindow.spec
R93.4	E2E	double-click fit
R93.5	E2E	keyboard width on separator
R93.6	COVERED	tests/e2e/tableWindow.spec.ts "a resized column keeps its width across a reload, outside the project"
R93.7	E2E	cleared widths, content-based start
R93.8	E2E	Follow selection toggle
R93.9	COVERED	tests/e2e/tableWindow.spec.ts "Details shows only the summary; a row name opens the window at that row"
R93.10	E2E	Alt+Enter new row, row drag, undo
R93.11	E2E	row menu with clipboard permissions granted
R93.12	COVERED	tests/e2e/tableWindow.spec.ts "a pending-cell link opens the window at the cell and focuses it"
R93.13	COVERED	tests/e2e/tableWindow.spec.ts "maximize gives the window the center and restore gives it back"
R93.14	E2E	suggestionsKotlinFixture.ts tabs
R93.15	E2E	View mode and read-only copy
R93.16	AGENT	visual pass 1280x720 light/dark
R93.17	AGENT	visual pass 900x720 light/dark
R95.1	NODE	shell setup of repo with people files; tests/store/people.test.ts
R95.2	E2E	project without people, person button; people.spec.ts helpers
R95.3	E2E	tests/e2e/people.spec.ts "I'm new here" photo path covers a sibling flow; menu entry new
R95.4	E2E	conversationFixture + reply with photo
R95.5	E2E	data-pin-faces read; conversationFixture
R95.6	E2E	tests/e2e/people.spec.ts "person menu opens the People dialog, edits a profile and removes it" near
R95.7	COVERED	tests/e2e/people.spec.ts "a folder with a profile asks who you are, and the remembered choice survives a reload"
R95.8	E2E	tests/e2e/people.spec.ts "Just read for now" covers dialog only; edit-in-view rest new
R95.9	E2E	external file edit then dialog refresh
R95.10	E2E	rename profile, check composer line
R95.11	E2E	two profiles same email; copy file in fixture
R95.12	E2E	unreadable person file shown in Diagnostics
R95.13	E2E	faces in History; gitFixture + people
R95.14	E2E	Export zip with people/, save-picker stub
R95.15	E2E	Open zip then person list
R95.16	E2E	pt-BR texts of the people dialogs
R95.17	AGENT	visual pass of dialogs at two sizes and themes
```

## 7. Method and limits

**Method.**

- Ranges were recomputed from the `### R` headings and the table rows `| R<n>.<m>` of `docs/TESTING.md` (7,565 lines) and split by line: R0 to R12 (876 to 1458), R13 to R24 (1459 to 2939), R25 to R32 (2940 to 3503), R37 to R54 (3504 to 4529), R55 to R75 (4530 to 5534; R76 sits in the middle of this block, so it is included), R79 to R95 (5535 to 6966).
- One Sonnet subagent per range read only its lines and, for each step, searched the existing automation (Vitest `tests/**`, Playwright `tests/e2e/*.spec.ts` with its helpers and fixtures, MCP tests `tests/mcp/**`) with keywords of the step, opened tests and assigned one class. Doubts went to the more conservative class.
- The consolidation checked that every step id of the file appears exactly once in the TSV (1,608 of 1,608, no duplicate, none missing, none extra) and that all 276 distinct test file names cited in the evidence exist under `tests/`. Per-script counts here are recomputed from the TSV.

**Limits.**

- Nothing was executed: no test, no e2e, no script. "COVERED" means a test was found whose name, header or key strings match the expected result. The subagents say they did not read every test body: part 2 lists the COVERED rows checked only by title or header (R16.5, R16.7, R18.5, R19.17 to R19.28, R19.35, R20.2 to R20.5, R20.16 to R20.18, R20.20, R22.22, R23.24, R21.9 to R21.11); in R0 to R12 and R37 to R54 many COVERED and NODE/E2E calls rest on matching topics. Treat COVERED as "same topic, test cited" and check before removing a step.
- E2E and NODE are upper bounds: feasibility was judged from existing helpers, not by writing the tests. Fonts in Chromium on Linux make some measurements approximate (R25).
- The on-demand scripts RP (5 steps), RF (1), RA (1), RB (1), RT (5) and RQ (1) are not classified, 14 steps in total.
- Step count: the file now has 1,608 classified steps (88 `### R` headings), against the 1,591 and about 87 in the request; the file has changed since. Numbers R33 to R36, R61, R82, R83 and R94 have no script. The "Round report" tables near the end also contain `R0.1`-style rows that are not steps and were not counted.
- Stale or inconsistent expectations noticed in the doc: R39.14 expects schemaVersion 27, R38.11 says 28, R55.3 says 29 and R55.14 says 25, while other rows say 29. Check before automating.
- The cost figures use the single value of US$ 0.14 per step given in the request; per-step cost varies with the step.
- Open item recorded by a subagent: #4157 blocks the timing steps R75.11 and R75.13.
