import { describe, expect, it } from 'vitest';
import { enUS } from '../../src/i18n/en-US';
import { ptBR } from '../../src/i18n/pt-BR';
import { catalogEnUS, catalogPtBR } from '../../src/i18n/catalog';
import { modelMessagesEnUS, modelMessagesPtBR } from '../../src/i18n/modelMessages';
import { pagesEnUS, pagesPtBR } from '../../src/i18n/pages';
import { perspectivesEnUS, perspectivesPtBR } from '../../src/i18n/perspectives';
import { reviewEnUS, reviewPtBR } from '../../src/i18n/review';
import type { AppErrorCode } from '../../src/app/appResult';

/**
 * Stage 8 (8.4): every opening error code has a text (`Home` shows `t('error.<code>')`).
 * A `Record` with all the codes: a new code without an entry here breaks the typecheck.
 */
const APP_ERROR_CODES: Record<AppErrorCode, true> = {
  'invalid-json': true,
  'invalid-schema': true,
  'unsupported-version': true,
  'missing-migration': true,
  'invariant-violation': true,
  'invalid-zip': true,
  'missing-mapping': true,
  'not-found': true,
  'storage-failed': true,
};

const placeholders = (text: string) =>
  [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const entries = Object.entries(enUS) as [keyof typeof enUS, string][];

/**
 * The modules that feed the dictionaries (`catalog`, `review`, `perspectives`, `modelMessages`)
 * are checked one by one, not only after the spread into the full dictionaries: a key missing in
 * one language of a module shows up under the module's name.
 */
const MODULES: readonly (readonly [
  string,
  Record<string, string>,
  Record<string, string>,
])[] = [
  ['catalog', catalogEnUS, catalogPtBR],
  ['review', reviewEnUS, reviewPtBR],
  ['perspectives', perspectivesEnUS, perspectivesPtBR],
  ['pages', pagesEnUS, pagesPtBR],
  ['modelMessages', modelMessagesEnUS, modelMessagesPtBR],
];

describe('bilingual modules', () => {
  it.each(MODULES)('%s: same keys in en-US and pt-BR', (_name, en, pt) => {
    expect(Object.keys(pt).sort()).toEqual(Object.keys(en).sort());
  });

  it.each(MODULES)('%s: same {parameters} in en-US and pt-BR', (_name, en, pt) => {
    const mismatched = Object.entries(en)
      .filter(([key, text]) => {
        const other = pt[key];
        return (
          other === undefined || placeholders(other).join() !== placeholders(text).join()
        );
      })
      .map(([key]) => key);
    expect(mismatched).toEqual([]);
  });
});

describe('dictionaries', () => {
  it('have exactly the same keys', () => {
    expect(Object.keys(enUS).sort()).toEqual(Object.keys(ptBR).sort());
  });

  it.each(entries)('%s: no empty text and the same {parameters}', (key, en) => {
    const pt = ptBR[key];
    expect(pt.trim()).not.toBe('');
    expect(en.trim()).not.toBe('');
    expect(placeholders(en)).toEqual(placeholders(pt));
  });

  it.each(entries)(
    '%s: no backtick (markdown is not interpreted in the interface)',
    (key, en) => {
      // The `model.versions.*` notices carry the backtick of a format term (`code`, `path`, `repo`,
      // `doc`) in pt-BR because it is the same as the model's text (decision 3 of stage #1263).
      if (key.startsWith('model.versions.')) return;
      expect(en).not.toContain('`');
      expect(ptBR[key]).not.toContain('`');
    },
  );

  it.each(Object.keys(APP_ERROR_CODES))(
    'error.%s exists in both dictionaries',
    (code) => {
      expect(Reflect.get(ptBR, `error.${code}`)).toEqual(expect.any(String));
      expect(Reflect.get(enUS, `error.${code}`)).toEqual(expect.any(String));
    },
  );

  it('en-US has no Portuguese text left (copied without translating)', () => {
    // Equal in both languages only because they are proper names, units or identical words.
    const allowed = new Set<string>([
      'language.pt-BR',
      'perspective.count.containers',
      'perspective.count.containersOne',
      // Pages: "1 item" and "{from} → {to}" are the same in both languages.
      'page.count.itemsOne',
      'page.move.refusedArrow',
      'language.en-US',
      // "Design" is the same word in both languages (the Catalog page's section of the library audit).
      'catalog.libraryDesign.title',
      // An instance's name, "{type} · {label}": only parameters and a separator.
      'marking.instanceLabel',
      // Where a merge row's change is, "{page} › {container}": only parameters and a separator.
      'history.changes.place',
      // "Tag" is the same word in both languages.
      'inconsistent.entity.tag',
      'review.entity.tag',
      // The row title is only the name now (stage #5229, D2: the badge says created / changed / removed).
      'review.title.created',
      'review.title.removed',
      'review.title.updated',
      'review.titleMasc.created',
      'review.titleMasc.removed',
      'review.titleMasc.updated',
      // The branch dialog: "Commit" is the same word in both languages; the commit line is only
      // {parameters}; the name placeholder is a literal.
      'history.newBranch.commit',
      'history.newBranch.namePlaceholder',
      'history.newBranch.currentCommit',
      // The branch picker's counts are only {parameters} and arrows.
      'history.picker.counts',
      // The hex format hint of the color field is the same text in both languages.
      'typed.colorPlaceholder',
      // Container classes: "Classes" is the same word in both languages.
      'review.field.classes',
      // The Replacement card: "{name} · {type}" and "{type} · {field}" are only {parameters}.
      // The review's Design group: "Design" is the same word, and the rule line is only {parameters}.
      'review.design.title',
      'review.design.rule',
      'review.replacement.side',
      'review.replacement.row.field',
      'image.dimensions',
      // Only {parameters}: the text comes from the parser.
      'model.catalog.invalidProblem',
      'model.components.invalid',
      'model.icons.invalid',
      'marking.pathSeparator',
      'arrow.label',
      // "Layout" is the same word in both languages.
      'arrow.layout',
      'marking.x',
      'marking.y',
      'layer.deleteCount',
      'spec.impact.lossTarget',
      'spec.impact.lossMore',
      'annotation.ownerOption',
      'typed.ownerRoleOption',
      'help.specs.downloads',
      'zoom.value',
      'status.empty',
      'view.containers',
      // Export in a format (AF3): "Container" is the same word in both languages; the option is only {parameters}.
      'format.export.container',
      'format.import.containers',
      'format.export.option',
      // CM5-B: "Container" is the same word in both languages.
      'citation.group.container',
      'status.schema',
      'pwa.previewBadge',
      'shortcuts.group.view',
      'marking.rectSummary',
      'details.summary',
      'details.summarySeparator',
      'issue.item',
      'inconsistent.item',
      'inconsistent.named',
      'inconsistent.other',
      'ref.fieldValue',
      'ref.fieldValueLayer',
      'repos.platform',
      'spec.platformItem',
      'spec.platformItemLanguage',
      // Only parameters and punctuation (the marker and the popover of the Details in the review).
      'review.mark.label',
      'review.pop.title',
      // Only parameters and the arrow ("{from} → {to}", the label of an unnamed arrow in the review).
      'review.arrow.label',
      // Position axes in the proposal review.
      'review.rect.x',
      'review.rect.y',
      'review.placement.x',
      'review.placement.y',
      // "Canvas" is the same in both languages (the Canvas group of the review).
      'review.level.canvas',
      'review.filter.canvas',
      // The canvas name and the "Container" label are the same in both languages.
      'canvas.name',
      'crumbs.canvas',
      'multi.containers',
      // Words that are the same in both languages (component library, B3).
      'library.container',
      'library.typeSize',
      'image.containerUntitled',
      'diagnostics.fontStyle.normal',
      // "<text>: <target>" formats that are the same in both languages (accessible name, SA1).
      'review.decide.named',
      'library.addType',
      // Words and formats that are the same in both languages (Comments window).
      'comments.col.messages',
      'comments.col.status',
      'comments.filter.status',
      'comments.filter.userOption',
      // Key labels and markers that are the same in both languages (reference picker and table).
      'ref.keyUp',
      'ref.keyDown',
      'ref.keyEnter',
      'ref.keyCtrlEnter',
      'ref.keyEsc',
      'typed.rowNumber',
      'typed.requiredMark',
      // "{value}x": only a parameter and the scale symbol (3x), the same in both languages (density).
      'density.value',
      // The arrow between the parameter and the code value is a symbol, the same in both languages.
      'catalog.page.codeParamsArrow',
      // The text of the sheet problem comes from the sheet reader and enters whole as a parameter.
      'model.library.signatureInvalid',
      // The names of the plugin functions (`generate`, `parse`) are the contract's, the same in both languages.
      'catalog.formats.generate',
      'catalog.formats.parse',
      // "token {name}": the word and a parameter, the same in both languages (background token, NV4).
      'container.backgroundToken',
      'review.value.backgroundToken',
      // "{set}: {class}": two parameters and a colon, the same in both languages (variants section, #2034).
      'variants.classEntry',
      // "{place}: {words}": two parameters and a colon, the same in both languages (the reason line of a Catalog search result, B2 of #3658).
      'catalog.view.why',
      // "{name} · {slot}": two parameters and a separator, the same in both languages (stored parent, MS5 of #3087).
      'review.value.parent',
      // "{a} → {b}": two parameters and an arrow, the same in both languages (the History view's synthetic proposal title, #3219).
      'history.proposal.title',
      'history.changes.pair',
      // "Commits" is the git term in both languages, and "…" is a symbol (the History window, #3219).
      'history.listLabel',
      'history.summary.pending',
      // "Base" (the common ancestor of a git merge) is the same word in both languages (the review of a merge proposal, #3231).
      'review.merge.diff.before',
      'review.merge.what.base',
      'review.merge.edit.base',
      // "{type} · {style}" and "{label}: {name} · {style}": only parameters and separators, the same in both languages (Type · Style entries, #4147 TS7).
      'typed.typeStyle',
      'library.styleAdd',
      // "{file}: {message}": two parameters and a colon, the same in both languages (icon import errors, #4147 TS8).
      'iconWin.errorLine',
      // "{name} ({count})" and "+{count}": only parameters and symbols, the same in both languages (deciders' faces, #4168 DB4).
      'review.deciders.person',
      'review.deciders.more',
      // "§" is a symbol, the same in both languages (the mark of a section row, A4 of #5100).
      'typed.sectionMark',
      // "Tags" is the same word in both languages (the List's Tags menu, C3 of #5100).
      'list.tags',
      // "Tags" and "Tag {n}" are the same in both languages (the Tags tab, C4 of #5100).
      'styleWin.tabTags',
      'tagsPane.newName',
      // The product name is "Mapping" in both languages.
      'app.title',
      'editor.appName',
    ]);
    const same = entries.filter(([key, en]) => ptBR[key] === en && !allowed.has(key));
    expect(same.map(([key]) => key)).toEqual([]);
  });
});
