import type { IntentNode } from '../../src/model/intentTree';
import { SCREEN_LIBRARIES, type ScreenLibrary } from './screenLibraries';

// The sample trees of the shared screen libraries (`tests/fixtures/screen-libraries/`, stage #3584): per library,
// the Team screen written as a tree, a deep tree and, when the library has one, a tree that fills a named slot.
// Every sample is in the minimal form `get_tree` writes: no field whose value is the one a creation gives (the
// field's `default`), no alias and no `slot` the placement would pick by itself. Later phases (the way back,
// IT3) compare a tree read from a screen against these as they are.
//
// They use only what the libraries' contract guarantees (`tests/fixtures/screen-libraries/README.md`: the ids,
// the field keys, the options and the slot ids) and never a case of the screen-quality benchmark.

export interface TreeSamples {
  /** A screen with a bar and a column of leaves: the Team screen. */
  readonly team: IntentNode;
  /** A tree of at least four levels. */
  readonly deep: IntentNode;
  /** A tree that fills a slot that is not the root's only one; absent when the library has none. */
  readonly named?: IntentNode;
}

const UI: TreeSamples = {
  team: {
    type: 'ui/screen',
    children: [
      { type: 'ui/app-bar', values: { title: 'Team' } },
      {
        type: 'ui/column',
        children: [
          { type: 'ui/search-field', values: { placeholder: 'Search members' } },
          {
            type: 'ui/list-item',
            values: { title: 'Amara Okafor', subtitle: 'Owner', trailing: 'chevron' },
          },
          {
            type: 'ui/list-item',
            values: { title: 'Jonas Berg', subtitle: 'Designer', trailing: 'chevron' },
          },
          {
            type: 'ui/list-item',
            values: { title: 'Lucia Torres', subtitle: 'Engineer', trailing: 'chevron' },
          },
          { type: 'ui/button', values: { label: 'Invite member' } },
        ],
      },
    ],
  },
  deep: {
    type: 'ui/screen',
    children: [
      {
        type: 'ui/column',
        values: { gap: 'large' },
        children: [
          {
            type: 'ui/card',
            children: [
              {
                type: 'ui/row',
                children: [
                  { type: 'ui/avatar', values: { initials: 'AO' } },
                  { type: 'ui/text', values: { text: 'Amara Okafor', role: 'title' } },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  // The bar's `actions` and the empty state's `action` are slots of their own: the children go there by type.
  named: {
    type: 'ui/screen',
    children: [
      {
        type: 'ui/app-bar',
        values: { title: 'Team' },
        children: [{ type: 'ui/icon-button', values: { icon: 'search' } }],
      },
      {
        type: 'ui/empty-state',
        values: { message: 'Invite people to start working together.' },
        children: [{ type: 'ui/button', values: { label: 'Invite member' } }],
      },
    ],
  },
};

const BLOCKS: TreeSamples = {
  team: {
    type: 'blocks/pane',
    children: [
      { type: 'blocks/header', values: { heading: 'Team' } },
      {
        type: 'blocks/stack',
        children: [
          { type: 'blocks/entry', values: { main: 'Amara Okafor', detail: 'Owner' } },
          { type: 'blocks/entry', values: { main: 'Jonas Berg', detail: 'Designer' } },
          { type: 'blocks/entry', values: { main: 'Lucia Torres', detail: 'Engineer' } },
          { type: 'blocks/action', values: { caption: 'Invite member' } },
        ],
      },
    ],
  },
  deep: {
    type: 'blocks/pane',
    children: [
      {
        type: 'blocks/stack',
        children: [
          {
            type: 'blocks/tile',
            children: [
              {
                type: 'blocks/strip',
                children: [
                  { type: 'blocks/tag', values: { caption: 'Owner' } },
                  {
                    type: 'blocks/copy',
                    values: { words: 'Amara Okafor', scale: 'big' },
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  // `blocks` has no slot besides the one each container type has: no named-slot sample.
};

const SAMPLES: Readonly<Record<string, TreeSamples>> = { ui: UI, blocks: BLOCKS };

/** The sample trees of a shared library (every library of `SCREEN_LIBRARIES` has an entry). */
export function treeSamples(lib: ScreenLibrary): TreeSamples {
  const samples = SAMPLES[lib.id];
  if (samples === undefined) throw new Error(`no tree samples for the library ${lib.id}`);
  return samples;
}

/** The libraries that have a named-slot sample. */
export const NAMED_SLOT_LIBRARIES: readonly ScreenLibrary[] = SCREEN_LIBRARIES.filter(
  (lib) => SAMPLES[lib.id]?.named !== undefined,
);
