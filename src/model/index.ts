// Public API of the model: types, pure operations, validation and serialization.
export * from './types';
export * from './errors';
export * from './modelMessage';
export * from './messages';
export * from './geometry';
export * from './hierarchy';
export * from './hierarchySettle';
export * from './projectIndex';
export * from './perspective';
export * from './spaces';
export * from './pages';
export * from './previewProject';
export * from './perspectiveReconcile';
export * from './perspectivePlace';
export * from './perspectiveOps';
export * from './invariants';
export * from './migrations';
export * from './schema';
export * from './serialization';
export * from './repair';
export {
  createProject,
  renameProject,
  touchProject,
  type NewProjectArgs,
} from './project';
export * from './layers';
export * from './layerIcon';
export * from './layerMarkers';
export * from './layerLifecycle';
export * from './containers';
export * from './containerVariants';
export * from './freePlacement';
export * from './density';
export * from './direction';
export * from './drawingMode';
export * from './containerBackground';
export * from './projectTokens';
export * from './imageOptimization';
export * from './exif';
export { detectFormat, readSize, type ImageFormat } from './imageHeader';
export * from './markings';
export * from './childLayout';
export * from './specPlatformLayout';
export * from './arrows';
export * from './arrowAvoid';
export * from './perspectiveArrows';
export * from './anchors';
export * from './anchorPlacement';
export * from './anchorDefaults';
export * from './multiSelection';
// Component engine: only what whoever draws or measures needs through the model index.
export { approximateMeasurer, type TextMeasurer } from './components/instantiate';
export { cachedMeasurer, MEASURE_CACHE_LIMIT } from './components/measureCache';
export type { ComponentFile, FieldValues } from './components/componentFormat';
export { fitComponentSize, resolveSizing } from './components/sizing';
export * from './componentMeasure';
export type { FrameNode, SceneNode } from './components/scene';
export * from './componentCatalog';
export * from './nature';
export * from './creationRule';
export * from './structure';
export * from './slotFlow';
export * from './structural';
export * from './componentValues';
export * from './componentDrawings';
export * from './componentMarkings';
export * from './componentArrange';
export * from './fieldResize';
export * from './materializedLayout';
export * from './layoutDelta';
export * from './locks';
export * from './annotations';
export * from './links';
export * from './linkedByRole';
export * from './listing';
export * from './display';
export * from './spec';
export * from './fileFormats';
export * from './containerClasses';
export * from './specDesign';
export * from './specUsage';
export * from './specPatterns';
export * from './patternFile';
export * from './patternSearch';
export * from './projectScreens';
export * from './specStyles';
export * from './specArrows';
export * from './arrowLook';
export * from './arrowPalette';
export * from './arrowPath';
export * from './arrowScene';
export * from './arrowSpace';
export * from './flowGraph';
export * from './formatPlugin';
export * from './formatInput';
export * from './formatResult';
export * from './formatChecks';
export * from './formatScreen';
export * from './catalogFormats';
export * from './notices';
export * from './noticeList';
export * from './specLookup';
export * from './specSlots';
export * from './renameSpecialization';
export * from './specializations';
export * from './libraryPackage';
export {
  MAX_IMAGE_BYTES,
  MAX_IMAGE_SIDE,
  MAX_IMAGES_TOTAL_BYTES,
  citedImages,
  type CitedImage,
} from './libraryImages';
export * from './bundledLibrary';
export * from './catalog';
export * from './catalogDesign';
export * from './catalogPage';
export * from './catalogSearch';
export * from './catalogUsage';
export * from './catalogSheet';
export * from './specVersions';
export * from './libraryMigrations';
export { isChildStep } from './specMigrationChecks';
export * from './typed';
export * from './styles';
export * from './iconPacks';
export * from './styleResolve';
export * from './annotationValues';
export * from './styleInvariants';
export * from './refs';
export * from './libraryReadiness';
export * from './tableColumns';
export * from './tags';
export * from './tableTree';
export * from './itemRef';
export * from './refGrammar';
export * from './clipboard';
export * from './revision';
export * from './backups';
export * from './issues';
export * from './mergeEditCheck';
export * from './accessibility';
export * from './typedDisplay';
export * from './codeLocations';
export * from './codeBlueprint';
export * from './codeVariants';
export * from './codeParams';
export * from './sources';
export * from './remoteImages';
export * from './mergeProposal';
export * from './proposal';
export * from './proposalChanges';
export * from './proposalRemoved';
export * from './proposalReplacements';
export * from './renamedNames';
export * from './proposalReview';
export * from './proposalApply';
export * from './proposalPerspectives';
export * from './proposalStyles';
export * from './projectMerge';
export * from './proposalOrder';
export * from './membership';
export * from './proposalCompare';
export * from './restoreProposal';
export * from './proposalView';
export * from './proposalRevise';
export * from './quickReview';
export * from './proposalRevisions';
// Anchored threads (mapping-thread 1 format): format and pure operations.
export * from './thread';
export * from './threadOps';
export * from './citations';
export * from './composerDoc';
export * from './citeTargets';
export * from './threadUsers';
export * from './threadView';
export * from './threadFilters';
export * from './threadCites';
export * from './threadPins';
export * from './threadDelete';
// Project people (mapping-person 1 format) and the directory of who appears in the project.
export * from './people';
export * from './peopleDirectory';
// The mention grammar `@[email]` and the readers that show a person's current name.
export * from './mentions';
export * from './mentionInbox';
// Value of a field in the `from`/`to` form (the Details markers in the review).
export { annotationField, imageField, markingField } from './proposalValues';
export * from './specWarnings';
// Markdown subset of the library documents (Catalog).
export * from './markdown';
// The reader of the Catalog documents: front matter, callouts, facts, checklist and link cards.
export * from './catalogMarkdown';
export * from './catalogMarkdownLint';
// Type choice: group by group and filter by the search.
export * from './typeChoice';
// The marking rules of the MCP batch (`add_container` with a background, `create_marking`, `update_marking`).
export * from './batchMarkings';
export * from './batchAnnotations';
export * from './batchRefs';
// The intent tree: the node, its shape check and limits, and its creation (`docs/TREE-FORMAT.md`).
export * from './intentTree';
export * from './intentTreeRead';
export * from './batchTree';
export * from './batchTreeUpdate';
export * from './formatApply';
export * from './formatValues';
export * from './imageExport';
export * from './vocabulary';
export * from './typeProfile';
export * from './design';
export * from './componentSearch';
// Releases the recent-version rings when the app closes or opens a project.
export * from './recentCaches';
// The shared folder (stage #4378): the declaration `shared.json`, the marker and the path rule.
export * from './sharedFolder';
// The move of a project's own people into the shared folder.
export * from './peopleMove';
export * from './inlineFormats';
// Authorship of markings and arrows (schema v31): the stamp and who edited last.
export * from './authorship';
// The screen from a Catalog pattern (stage #3658, A1).
export * from './patternApply';
export * from './patternPreview';
// The entries of a review: one per item, with a Novo / Alterado / Removido kind (stage #5229, D3 and D21).
export * from './reviewEntries';
// Mirror containers (schema v36, stage #5513).
export * from './mirrors';
